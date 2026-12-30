//! Bounded, read-only snapshots for agents without a live process registry.
use super::{Session, codex::Question};
use serde_json::Value;
use std::{
    fs::{self, File, OpenOptions},
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom},
    os::unix::fs::{MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
};

const RECENT: i64 = 6 * 3_600_000;
const MAX_FILES: usize = 24;
const WINDOW: u64 = 256 * 1024;
const HEADER: u64 = 64 * 1024;

pub(super) enum Layout {
    Gemini,
    Grok,
}

pub(super) fn recent(at: i64, now: i64) -> bool {
    (-300_000..=RECENT).contains(&now.saturating_sub(at))
}

// Neither format guarantees a terminal event when a process is killed.
pub(super) fn fresh_question(at: i64, now: i64) -> bool {
    (-300_000..1_800_000).contains(&now.saturating_sub(at))
}

fn directory(path: &Path) -> io::Result<bool> {
    match path.symlink_metadata() {
        Ok(m) if m.is_dir() => Ok(true),
        Ok(_) => Err(io::ErrorKind::InvalidInput.into()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

struct Candidates {
    files: Vec<(i64, PathBuf)>,
    budget: usize,
    limited: bool,
}

impl Candidates {
    fn entries(&mut self, dir: &Path, dirs: bool) -> io::Result<Vec<PathBuf>> {
        let mut paths = vec![];
        if directory(dir)? {
            for entry in fs::read_dir(dir)? {
                if self.budget == 0 {
                    self.limited = true;
                    break;
                }
                self.budget -= 1;
                match entry.and_then(|e| Ok((e.path(), e.file_type()?))) {
                    Ok((path, kind)) if (dirs && kind.is_dir()) || (!dirs && kind.is_file()) => {
                        paths.push(path);
                    }
                    Err(_) => self.limited = true,
                    _ => {}
                }
            }
        }
        Ok(paths)
    }

    fn consider(&mut self, path: PathBuf, now: i64) {
        match path.symlink_metadata() {
            Ok(m) if m.is_file() => {
                let at = m
                    .mtime()
                    .saturating_mul(1000)
                    .saturating_add(m.mtime_nsec() / 1_000_000);
                if recent(at, now) {
                    self.files.push((at, path));
                }
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            _ => self.limited = true,
        }
    }
}

pub(super) fn scan(
    root: &Path,
    now: i64,
    layout: Layout,
    read: fn(&Path, i64) -> io::Result<Option<Session>>,
) -> io::Result<(Vec<Session>, bool)> {
    if !directory(root)? {
        return Ok((vec![], false));
    }
    let mut candidates = Candidates {
        files: vec![],
        budget: 8192,
        limited: false,
    };
    let folder = match layout {
        Layout::Gemini => "tmp",
        Layout::Grok => "sessions",
    };
    // Resolve system aliases above the agent root (e.g. /var on macOS).
    let base = root
        .parent()
        .ok_or(io::ErrorKind::InvalidInput)?
        .canonicalize()?
        .join(root.file_name().ok_or(io::ErrorKind::InvalidInput)?)
        .join(folder);
    for project in candidates.entries(&base, true)? {
        if candidates.budget == 0 {
            candidates.limited = true;
            break;
        }
        let children = match layout {
            Layout::Gemini => candidates.entries(&project.join("chats"), false),
            Layout::Grok => candidates.entries(&project, true),
        };
        let Ok(children) = children else {
            candidates.limited = true;
            continue;
        };
        for path in children {
            match layout {
                Layout::Gemini => {
                    let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                        continue;
                    };
                    if name.starts_with("session-")
                        && (name.ends_with(".jsonl")
                            || (name.ends_with(".json")
                                && path
                                    .with_extension("jsonl")
                                    .symlink_metadata()
                                    .is_err_and(|e| e.kind() == io::ErrorKind::NotFound)))
                    {
                        candidates.consider(path, now);
                    }
                }
                Layout::Grok => candidates.consider(path.join("updates.jsonl"), now),
            }
        }
    }
    candidates.files.sort_unstable_by(|a, b| b.cmp(a));
    candidates.limited |= candidates.files.len() > MAX_FILES;
    let mut rows = Vec::<Session>::new();
    for (_, path) in candidates.files.into_iter().take(MAX_FILES) {
        match read(&path, now) {
            Ok(Some(mut row)) if recent(row.updated, now) => {
                if row.state == "running" && now.saturating_sub(row.updated) >= 900_000 {
                    row.state = "waiting".into();
                }
                if row.questions.len() > 16 {
                    row.questions.truncate(16);
                    candidates.limited = true;
                }
                rows.push(row);
            }
            Ok(_) => {}
            Err(_) => candidates.limited = true,
        }
    }
    Ok((rows, candidates.limited))
}

pub(super) fn regular(path: &Path) -> io::Result<File> {
    #[cfg(target_os = "macos")]
    let nofollow = libc::O_NOFOLLOW_ANY;
    #[cfg(not(target_os = "macos"))]
    let nofollow = libc::O_NOFOLLOW;
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(nofollow | libc::O_NONBLOCK)
        .open(path)?;
    let m = file.metadata()?;
    if !m.is_file() || m.nlink() != 1 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(file)
}

pub(super) fn json(path: &Path, max: u64) -> io::Result<Value> {
    let mut buf = vec![];
    regular(path)?.take(max + 1).read_to_end(&mut buf)?;
    if buf.len() > max as usize {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(serde_json::from_slice(&buf)?)
}

// Gemini stores the session identity in the first line. Read it separately
// so a long chat never forces a full transcript read.
pub(super) fn jsonl(path: &Path, header: bool) -> io::Result<(Value, Vec<u8>)> {
    let mut file = regular(path)?;
    let mut buf = vec![];
    let mut start = 0;
    let mut meta = Value::Null;
    if header {
        start = BufReader::new((&mut file).take(HEADER)).read_until(b'\n', &mut buf)? as u64;
        if start == HEADER && !buf.ends_with(b"\n") {
            return Err(io::ErrorKind::InvalidData.into());
        }
        meta = serde_json::from_slice(&buf)?;
        buf.clear();
    }
    let tail = file.metadata()?.len().saturating_sub(WINDOW);
    // Include one boundary byte to distinguish a complete first record
    // exactly on the window edge from a truncated record.
    file.seek(SeekFrom::Start(start.max(tail.saturating_sub(1))))?;
    let limit = WINDOW + u64::from(tail > start);
    file.take(limit + 1).read_to_end(&mut buf)?;
    if buf.len() > limit as usize {
        return Err(io::ErrorKind::InvalidData.into());
    }
    if tail > start {
        let newline = buf
            .iter()
            .position(|b| *b == b'\n')
            .ok_or(io::ErrorKind::InvalidData)?;
        buf.drain(..=newline);
        if buf.is_empty() {
            return Err(io::ErrorKind::InvalidData.into());
        }
    }
    Ok((meta, buf))
}

pub(super) fn records(buf: &[u8]) -> impl Iterator<Item = serde_json::Result<Value>> {
    buf.rsplit(|b| *b == b'\n')
        .filter(|line| !line.iter().all(u8::is_ascii_whitespace))
        .map(serde_json::from_slice)
}

pub(super) fn questions(input: &Value) -> Vec<Question> {
    let Some(items) = input["questions"].as_array() else {
        return vec![];
    };
    if items.len() > 16
        || items
            .iter()
            .chain([input])
            .any(|q| q["isSecret"] == true || q["is_secret"] == true)
    {
        return vec![];
    }
    items
        .iter()
        .filter_map(|q| {
            let question = Question::from_prompt(q, "question")?;
            if q["type"] == "choice" && !(2..=4).contains(&question.options.len()) {
                return None;
            }
            Some(question)
        })
        .collect()
}

#[cfg(test)]
pub(super) struct Fixture {
    pub root: PathBuf,
    pub now: i64,
}

#[cfg(test)]
impl Fixture {
    pub fn new() -> Self {
        use std::sync::atomic::{AtomicUsize, Ordering};
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let now = chrono::Utc::now();
        let root = std::env::temp_dir().canonicalize().unwrap().join(format!(
            "sf-chat-{}-{}-{}",
            std::process::id(),
            now.timestamp_nanos_opt().unwrap(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&root).unwrap();
        Self {
            root,
            now: now.timestamp_millis(),
        }
    }

    pub fn write(&self, name: &str, data: impl ToString) -> PathBuf {
        let path = self.root.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, data.to_string()).unwrap();
        path
    }
}

#[cfg(test)]
impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.root).unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    #[test]
    fn rejects_links_and_oversized_records() {
        let f = Fixture::new();
        let data = f.write("data", "x".repeat(WINDOW as usize + 1));
        assert!(jsonl(&data, false).is_err());
        let link = f.root.join("linked");
        symlink(&data, &link).unwrap();
        assert!(regular(&link).is_err());
        fs::hard_link(&data, f.root.join("duplicate")).unwrap();
        assert!(regular(&data).is_err());
        symlink(&f.root, f.root.join("tmp")).unwrap();
        assert!(super::super::gemini::scan(&f.root, f.now).is_err());
    }

    #[test]
    fn keeps_record_exactly_at_tail_boundary() {
        let f = Fixture::new();
        let line = format!("\"{}\"\n", "q".repeat(WINDOW as usize - 3));
        let path = f.write("log", format!("{{}}\n{{}}\n{line}"));
        let (meta, buf) = jsonl(&path, true).unwrap();
        assert!(meta.is_object());
        assert_eq!(buf, line.as_bytes());
    }
}
