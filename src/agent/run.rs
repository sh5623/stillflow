//! Runs one command with a time limit, bounded output, a bare environment and a private folder,
//! and leaves nothing running or lying around afterwards.
use super::Failure;
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::os::unix::fs::{DirBuilderExt, MetadataExt};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const ROOT: &str = "stillflow-agent";
const WORK: &str = "empty";
const STDOUT_MAX: usize = 2_000_000;
const STDERR_MAX: usize = 64_000;
const TICK: Duration = Duration::from_millis(20);
// How long the output may trail behind the exit when something else still holds the pipe.
const GRACE: Duration = Duration::from_secs(2);

// What any command-line tool needs to start and to reach its service through a proxy.
const SHARED: [&str; 19] = [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "https_proxy",
    "http_proxy",
    "all_proxy",
    "no_proxy",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "NODE_EXTRA_CA_CERTS",
];

/// Only the named variables are passed on. Everything else the host had stays behind.
pub(super) fn environment(
    keys: &[&str],
    get: &dyn Fn(&str) -> Option<OsString>,
) -> Vec<(OsString, OsString)> {
    SHARED
        .iter()
        .chain(keys)
        .filter_map(|key| Some((OsString::from(key), get(key)?)))
        .collect()
}

/// The first program of that name in an absolute folder of the search path.
pub(super) fn find(name: &str, path: &OsStr) -> Option<PathBuf> {
    std::env::split_paths(path)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|file| fs::metadata(file).is_ok_and(|m| m.is_file() && m.mode() & 0o111 != 0))
}

/// A folder for this run only, and an empty folder to run in.
///
/// The empty folder is shared between runs so that a tool which remembers where it ran remembers
/// one place. The run's own folder is removed when the run ends, however it ends.
pub(super) struct Space {
    pub(super) run: PathBuf,
    pub(super) cwd: PathBuf,
}
impl Space {
    pub(super) fn open(base: &Path) -> Option<Self> {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let root = base.join(ROOT);
        private(&root)?;
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_nanos();
        let run = (0..8).find_map(|_| {
            let name = format!(
                "run-{}-{stamp:x}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            );
            let run = root.join(name);
            created(&run).ok().map(|()| run)
        })?;
        let mut space = Self {
            cwd: root.join(WORK),
            run,
        };
        let empty = |dir: &Path| fs::read_dir(dir).is_ok_and(|mut list| list.next().is_none());
        if private(&space.cwd).is_none() || !empty(&space.cwd) {
            space.cwd = space.run.join(WORK);
            created(&space.cwd).ok()?;
        }
        Some(space)
    }
}
impl Drop for Space {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.run);
    }
}
fn created(dir: &Path) -> std::io::Result<()> {
    fs::DirBuilder::new().mode(0o700).create(dir)
}
// Ours alone: made here, or already there as a real folder that only this user can enter.
fn private(dir: &Path) -> Option<()> {
    match created(dir) {
        Ok(()) => Some(()),
        Err(e) if e.kind() == ErrorKind::AlreadyExists => {
            let meta = fs::symlink_metadata(dir).ok()?;
            // SAFETY: geteuid has no preconditions and cannot fail.
            let me = unsafe { libc::geteuid() };
            (meta.is_dir() && meta.uid() == me && meta.mode() & 0o077 == 0).then_some(())
        }
        Err(_) => None,
    }
}

pub(super) struct Job<'a> {
    pub(super) program: &'a Path,
    pub(super) args: Vec<OsString>,
    pub(super) env: Vec<(OsString, OsString)>,
    pub(super) cwd: &'a Path,
    pub(super) stdin: Vec<u8>,
    pub(super) limit: Duration,
    pub(super) stop: &'a AtomicBool,
}
pub(super) struct Output {
    pub(super) success: bool,
    pub(super) stdout: Vec<u8>,
    pub(super) stderr: Vec<u8>,
    /// Standard output was longer than what is kept.
    pub(super) clipped: bool,
}

/// No shell is involved: the program is started directly with these arguments.
pub(super) fn execute(job: Job) -> Result<Output, Failure> {
    let mut child = Command::new(job.program)
        .args(&job.args)
        .env_clear()
        .envs(job.env)
        .current_dir(job.cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Its own group, so that whatever it starts can be stopped together with it.
        .process_group(0)
        .spawn()
        .map_err(|e| match e.kind() {
            ErrorKind::NotFound | ErrorKind::PermissionDenied => Failure::Unavailable,
            _ => Failure::Failed,
        })?;
    let (stdin, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    let text = job.stdin;
    std::thread::spawn(move || {
        if let Some(mut to) = stdin {
            let _ = to.write_all(&text);
        }
    });
    let (send, receive) = mpsc::channel();
    let other = send.clone();
    std::thread::spawn(move || send.send((0, stdout.map(|v| drain(v, STDOUT_MAX)))));
    std::thread::spawn(move || other.send((1, stderr.map(|v| drain(v, STDERR_MAX)))));

    let end = Instant::now() + job.limit;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if job.stop.load(Ordering::Relaxed) => {
                return Err(halt(child, Failure::Failed));
            }
            Ok(None) if Instant::now() >= end => return Err(halt(child, Failure::Timeout)),
            Ok(None) => std::thread::sleep(TICK),
            Err(_) => return Err(halt(child, Failure::Failed)),
        }
    };
    let mut parts = [None, None];
    let until = Instant::now() + GRACE;
    while parts.iter().any(Option::is_none) {
        match receive.recv_timeout(until.saturating_duration_since(Instant::now())) {
            Ok((at, Some(part))) => parts[at] = Some(part),
            _ => return Err(Failure::Failed),
        }
    }
    let [Some((stdout, clipped)), Some((stderr, _))] = parts else {
        return Err(Failure::Failed);
    };
    Ok(Output {
        success: status.success(),
        stdout,
        stderr,
        clipped,
    })
}

fn halt(mut child: Child, why: Failure) -> Failure {
    if let Ok(group) = libc::pid_t::try_from(child.id()) {
        // SAFETY: the child has not been waited for, so its process ID, which is also the ID of
        // the group it was started in, still belongs to it and cannot name anything else.
        unsafe { libc::kill(-group, libc::SIGKILL) };
    }
    let _ = child.kill();
    let _ = child.wait();
    why
}

// Reads to the end so that the program never blocks on a full pipe, and keeps the first part.
fn drain(mut from: impl Read, keep: usize) -> (Vec<u8>, bool) {
    let (mut kept, mut clipped, mut part) = (Vec::new(), false, [0u8; 8192]);
    loop {
        match from.read(&mut part) {
            Ok(0) => break,
            Ok(n) => {
                let room = (keep - kept.len()).min(n);
                kept.extend_from_slice(&part[..room]);
                clipped |= room < n;
            }
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(_) => break,
        }
    }
    (kept, clipped)
}

static STOP: AtomicBool = AtomicBool::new(false);
extern "C" fn note(_: libc::c_int) {
    STOP.store(true, Ordering::Relaxed)
}
/// When the host ends the collector early, the tool it started has to end too.
pub(super) fn watch() -> &'static AtomicBool {
    for signal in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
        // SAFETY: the handler only stores to an atomic, which is allowed inside a signal handler.
        unsafe {
            libc::signal(
                signal,
                note as extern "C" fn(libc::c_int) as libc::sighandler_t,
            )
        };
    }
    &STOP
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    struct Temp(PathBuf);
    impl Temp {
        fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let dir = std::env::temp_dir().join(format!(
                "stillflow-run-test-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().mode() & 0o777
    }

    #[test]
    fn a_run_gets_private_folders_and_takes_its_own_away() {
        let t = Temp::new();
        let (one, two) = (Space::open(&t.0).unwrap(), Space::open(&t.0).unwrap());
        let root = t.0.join(ROOT);
        assert_eq!(
            (mode(&root), mode(&one.run), mode(&one.cwd)),
            (0o700, 0o700, 0o700)
        );
        assert!(one.run != two.run && one.cwd == two.cwd && one.cwd == root.join(WORK));
        let (first, second) = (one.run.clone(), two.run.clone());
        fs::write(first.join("note"), "x").unwrap();
        drop(one);
        assert!(!first.exists() && second.exists() && root.join(WORK).exists());
        // Once something is in the shared folder, the next run brings an empty one of its own.
        fs::write(root.join(WORK).join("left"), "x").unwrap();
        let three = Space::open(&t.0).unwrap();
        assert_eq!(three.cwd, three.run.join(WORK));
        assert!(fs::read_dir(&three.cwd).unwrap().next().is_none());
    }

    #[test]
    fn a_folder_that_others_could_have_prepared_is_not_used() {
        let open = Temp::new();
        fs::create_dir(open.0.join(ROOT)).unwrap();
        fs::set_permissions(open.0.join(ROOT), fs::Permissions::from_mode(0o755)).unwrap();
        assert!(Space::open(&open.0).is_none());

        let linked = Temp::new();
        fs::create_dir(linked.0.join("elsewhere")).unwrap();
        std::os::unix::fs::symlink(linked.0.join("elsewhere"), linked.0.join(ROOT)).unwrap();
        assert!(Space::open(&linked.0).is_none());
        assert!(
            fs::read_dir(linked.0.join("elsewhere"))
                .unwrap()
                .next()
                .is_none()
        );

        assert!(Space::open(&open.0.join("missing")).is_none());
    }

    #[test]
    fn a_program_is_found_only_as_a_runnable_file_in_an_absolute_folder() {
        let t = Temp::new();
        for dir in ["a", "b", "c"] {
            fs::create_dir(t.0.join(dir)).unwrap();
        }
        fs::write(t.0.join("a/tool"), "").unwrap();
        fs::create_dir(t.0.join("b/tool")).unwrap();
        fs::write(t.0.join("c/tool"), "").unwrap();
        fs::set_permissions(t.0.join("c/tool"), fs::Permissions::from_mode(0o755)).unwrap();
        let path = |dirs: &[&str]| std::env::join_paths(dirs.iter().map(|d| t.0.join(d))).unwrap();
        assert_eq!(
            find("tool", &path(&["a", "b", "c"])),
            Some(t.0.join("c/tool"))
        );
        assert_eq!(find("tool", &path(&["a", "b"])), None);
        assert_eq!(find("tool", OsStr::new("c:.:")), None);
    }

    #[test]
    fn only_the_named_variables_are_passed_on() {
        let get = |key: &str| match key {
            "PATH" => Some("/bin".into()),
            "HOME" => Some("/home".into()),
            "TOOL_KEY" => Some("k".into()),
            "OTHER" => Some("o".into()),
            _ => None,
        };
        let env = environment(&["TOOL_KEY", "TOOL_MISSING"], &get);
        let keys: Vec<_> = env.iter().map(|(k, _)| k.to_str().unwrap()).collect();
        assert_eq!(keys, ["PATH", "HOME", "TOOL_KEY"]);
    }

    #[test]
    fn output_is_read_to_the_end_and_only_the_first_part_is_kept() {
        let text = vec![b'a'; 20_000];
        assert_eq!(drain(&text[..], 20_000), (text.clone(), false));
        let (kept, clipped) = drain(&text[..], 9_000);
        assert!(kept.len() == 9_000 && clipped);
        assert_eq!(drain(&b""[..], 10), (vec![], false));
    }
}
