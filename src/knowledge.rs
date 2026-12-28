//! Markdown from the one folder the user chose. Only the folders named here are read, links
//! and hidden entries are skipped, and nothing is written.
use super::{
    Kind, Snapshot,
    sources::{self, Known, date, row},
    valid_worker,
};
use chrono::{DateTime, Utc};
use regex::Regex;
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    fs,
    io::Read,
    os::unix::fs::OpenOptionsExt,
    path::{Path, PathBuf},
    sync::LazyLock,
};

const ACTIVE: [&str; 6] = ["areas", "loops", "judgment", "lessons", "evals", "inbox"];
const INBOX: &str = "inbox";
const TOP: &str = "문서";
/// Templates under this folder are collected apart from the documents in use.
pub(super) const KIT: &str = "kit";
const KIT_DEPTH: usize = 8;
const KIT_FILES: usize = 400;
const FILE_MAX: u64 = 8_000_000;
/// How the chosen folder is named in a warning.
pub(super) const LABEL: &str = "knowledge";
const GUIDE: &str = "README.md";
// Marks that may wrap a path where it is written down.
const QUOTES: [char; 7] = ['`', '"', '\'', '(', ')', '«', '»'];

struct Context<'a> {
    known: &'a Known,
    projects: HashMap<String, Vec<String>>,
}

fn plain_dir(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|m| m.is_dir())
}
// Visible entries of one folder, by name. A link is neither a file nor a folder here.
fn list(dir: &Path) -> Option<Vec<(String, fs::FileType)>> {
    let mut found: Vec<_> = fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter_map(|e| Some((e.file_name().into_string().ok()?, e.file_type().ok()?)))
        .filter(|(name, _)| !name.starts_with('.'))
        .collect();
    found.sort_by(|a, b| a.0.cmp(&b.0));
    Some(found)
}
// The whole text and when it was last saved. The open itself refuses a link.
fn read(path: &Path) -> Option<(String, Option<i64>)> {
    let mut file = fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > FILE_MAX {
        return None;
    }
    let mut raw = String::new();
    file.read_to_string(&mut raw).ok()?;
    let saved = meta.modified().ok();
    Some((
        raw,
        saved.map(|t| DateTime::<Utc>::from(t).timestamp_millis()),
    ))
}
fn page(d: &mut Snapshot, at: &Path, rel: &str, status: &str, ctx: &Context) -> bool {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    let Some((raw, saved)) = read(at) else {
        d.unavailable.push(rel.into());
        return false;
    };
    let stamp = |key: &str| {
        let mut head = raw.lines().take(10);
        head.find_map(|l| l.strip_prefix(key).and_then(|v| date(v.trim())))
    };
    let title = raw.lines().find_map(|l| l.strip_prefix("# "));
    // The guide of the inbox describes the folder. It is not a candidate itself.
    let candidate = status == INBOX && name != GUIDE;
    let mut e = row(
        if candidate { Kind::Inbox } else { Kind::Page },
        format!("page:{rel}"),
        title.unwrap_or(name),
        status,
        stamp("updated:").or(saved),
    );
    e.note(rel);
    e.verified_at = stamp("verified_at:");
    if candidate {
        // "- 작업: #1 · ctx_…" in the inbox template names the job a candidate came from.
        static FROM: LazyLock<Regex> =
            LazyLock::new(|| Regex::new(r"#([0-9]+)|\b(ctx_[0-9A-Za-z_-]+)").unwrap());
        for line in raw
            .lines()
            .filter(|l| l.trim_start().starts_with("- 작업:"))
        {
            let (mut jobs, mut workers) = (vec![], vec![]);
            for found in FROM.captures_iter(line) {
                if let Some(n) = found.get(1).and_then(|n| n.as_str().parse::<u64>().ok()) {
                    jobs.push(format!("job:{n}"))
                } else if let Some(w) = found.get(2).filter(|w| valid_worker(w.as_str())) {
                    workers.push(format!("worker:{}", w.as_str()))
                }
            }
            for id in ctx.known.line(&jobs, &workers) {
                e.link(id)
            }
        }
    }
    // A template's links name other templates, so they stay out of the documents in use.
    if status != KIT {
        for part in raw.split("[[").skip(1) {
            if let Some((name, _)) = part.split_once("]]") {
                let stem = name.split(['|', '#']).next().unwrap_or_default();
                if !stem.is_empty() {
                    e.link(format!("wiki:{stem}"))
                }
            }
        }
    }
    if let Some(stem) = rel
        .strip_prefix("areas/")
        .and_then(|v| v.strip_suffix(".md"))
        && let Some(repos) = ctx.projects.get(stem)
    {
        e.projects = Some(repos.clone())
    }
    e.body = Some(raw);
    d.entries.push(e);
    true
}
// A short name with no path in it.
fn bare(v: &str, ascii: bool) -> bool {
    !v.is_empty()
        && v.len() <= 100
        && !v.starts_with('.')
        && v.chars().all(|c| {
            !c.is_control()
                && !matches!(c, '/' | '\\')
                && (!ascii || c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        })
}
// Which repositories open which map: only the "projects" table of a plain tools/config.json,
// and from it only repository names and the map each one points at.
fn projects(root: &Path) -> HashMap<String, Vec<String>> {
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    let tools = root.join("tools");
    if !plain_dir(&tools) {
        return map;
    }
    let Some(config) = sources::read(&tools.join("config.json")) else {
        return map;
    };
    for (repo, area) in config["projects"].as_object().into_iter().flatten() {
        if let Some(area) = area.as_str()
            && bare(repo, true)
            && bare(area, false)
        {
            map.entry(area.to_owned()).or_default().push(repo.clone())
        }
    }
    for repos in map.values_mut() {
        repos.sort();
        repos.dedup()
    }
    map
}
fn templates(d: &mut Snapshot, root: &Path, ctx: &Context) {
    if !plain_dir(&root.join(KIT)) {
        return;
    }
    let mut pending = vec![(root.join(KIT), KIT.to_string(), 0)];
    let (mut count, mut limited) = (0, false);
    while let Some((dir, rel, depth)) = pending.pop() {
        let Some(names) = list(&dir) else {
            d.unavailable.push(format!("{LABEL}/{rel}"));
            continue;
        };
        for (name, kind) in names {
            let rel = format!("{rel}/{name}");
            if kind.is_dir() {
                if depth < KIT_DEPTH {
                    pending.push((dir.join(&name), rel, depth + 1))
                } else {
                    limited = true
                }
            } else if kind.is_file() && name.ends_with(".md") {
                if count == KIT_FILES {
                    limited = true
                } else if page(d, &dir.join(&name), &rel, KIT, ctx) {
                    count += 1
                }
            }
        }
    }
    if limited {
        d.unavailable.push(format!("{LABEL}/{KIT}"))
    }
}
pub(super) fn collect(d: &mut Snapshot, root: &Path, known: &Known) -> Pages {
    let ctx = Context {
        known,
        projects: projects(root),
    };
    let mut paths = HashSet::new();
    for area in ACTIVE.into_iter().chain([""]) {
        let dir = root.join(area);
        if !area.is_empty() && !plain_dir(&dir) {
            continue;
        }
        let Some(names) = list(&dir) else {
            d.unavailable.push(format!("{LABEL}/{area}"));
            continue;
        };
        for (name, kind) in names {
            if !kind.is_file() || !name.ends_with(".md") {
                continue;
            }
            let (rel, status) = if area.is_empty() {
                (name.clone(), TOP)
            } else {
                (format!("{area}/{name}"), area)
            };
            // A decision is applied to a document in use: never to a candidate or a template.
            if page(d, &dir.join(&name), &rel, status, &ctx) && area != INBOX {
                paths.insert(rel);
            }
        }
    }
    templates(d, root, &ctx);
    Pages::new(root, paths)
}

/// The documents in use that were collected, to tell which file a recorded destination means.
/// Inbox candidates and templates are collected too, but a destination never resolves to them.
pub(super) struct Pages {
    previous: Vec<PathBuf>,
    roots: Vec<PathBuf>,
    paths: HashSet<String>,
    aliases: RefCell<HashMap<String, bool>>,
}
impl Pages {
    fn new(root: &Path, paths: HashSet<String>) -> Self {
        let mut roots = vec![root.to_path_buf()];
        if let Ok(real) = fs::canonicalize(root)
            && real != root
        {
            roots.push(real)
        }
        Self {
            roots,
            previous: vec![],
            paths,
            aliases: RefCell::default(),
        }
    }
    // Resolve historical references without reading from the retired location.
    pub(super) fn after_move(mut self, previous: Option<Vec<PathBuf>>) -> Self {
        self.previous = previous
            .unwrap_or_default()
            .into_iter()
            .filter(|path| path.is_absolute() && path.file_name().is_some())
            .take(16)
            .collect();
        self
    }
    // The chosen folder by its own name, or by a link beside it that leads to it. Only the link
    // of that one name is looked at; the folder it sits in is never listed.
    fn named(&self, name: &str) -> bool {
        if !bare(name, false) {
            return false;
        }
        if self
            .roots
            .iter()
            .any(|r| r.file_name().is_some_and(|n| n == name))
        {
            return true;
        }
        if self
            .previous
            .iter()
            .any(|path| path.file_name().is_some_and(|n| n == name))
        {
            return true;
        }
        if let Some(known) = self.aliases.borrow().get(name) {
            return *known;
        }
        let real = self.roots.last().and_then(|r| fs::canonicalize(r).ok());
        let found = self.roots.iter().filter_map(|r| r.parent()).any(|parent| {
            let link = parent.join(name);
            link.symlink_metadata().is_ok_and(|m| m.is_symlink())
                && fs::canonicalize(&link).ok() == real
        });
        self.aliases.borrow_mut().insert(name.into(), found);
        found
    }
    fn resolve(&self, folder: Option<&str>, path: &str) -> Option<String> {
        if path.contains('\\') || path.split('/').any(|part| part == ".." || part == ".") {
            return None;
        }
        let held = |v: &str| self.paths.contains(v).then(|| v.to_owned());
        if let Some(folder) = folder {
            return self.named(folder).then(|| held(path)).flatten();
        }
        let home = path
            .strip_prefix("~/")
            .and_then(|rest| Some(PathBuf::from(std::env::var_os("HOME")?).join(rest)));
        let path = home.as_deref().and_then(Path::to_str).unwrap_or(path);
        if path.starts_with('/') {
            let inside = self
                .roots
                .iter()
                .chain(self.previous.iter())
                .find_map(|root| {
                    Path::new(path)
                        .strip_prefix(root)
                        .ok()?
                        .to_str()
                        .and_then(held)
                });
            // Otherwise another name for the chosen folder, in the folder that holds it.
            return inside.or_else(|| {
                self.paths.iter().find_map(|page| {
                    let folder = Path::new(path.strip_suffix(page.as_str())?.strip_suffix('/')?);
                    let beside = self.roots.iter().any(|r| r.parent() == folder.parent());
                    (beside && self.named(folder.file_name()?.to_str()?)).then(|| page.clone())
                })
            });
        }
        // A bare file name could as well be a file somewhere else, so it needs a folder.
        if path.contains('/') && self.paths.contains(path) {
            return held(path);
        }
        let (folder, rest) = path.split_once('/')?;
        self.named(folder).then(|| held(rest)).flatten()
    }
    /// Document IDs for a destination as it was written down: several paths separated by "," or
    /// "·", each optionally with a "#section", given from the folder, in full, or by its name.
    /// A path that is not one of the collected documents is never opened and links to nothing.
    pub(super) fn targets(&self, applied: &str) -> Vec<String> {
        let mut out = vec![];
        for part in applied.split([',', '·']) {
            let value = part.split('#').next().unwrap_or_default();
            // Up to the first ".md" that ends a word; notes after it are not part of the path.
            let Some(end) = value.match_indices(".md").map(|(i, _)| i + 3).find(|&i| {
                let next = value[i..].chars().next();
                next.is_none_or(|c| c.is_whitespace() || QUOTES.contains(&c))
            }) else {
                continue;
            };
            let clean = |v: &str| v.trim_matches(QUOTES).to_owned();
            let words: Vec<String> = value[..end].split_whitespace().map(clean).collect();
            let found = match words.as_slice() {
                [path] => self.resolve(None, path),
                [folder, path] => self.resolve(Some(folder), path),
                _ => None,
            };
            if let Some(id) = found.map(|p| format!("page:{p}"))
                && !out.contains(&id)
            {
                out.push(id)
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::{AtomicUsize, Ordering};

    // A folder of made-up documents that is removed when the test ends.
    struct Temp(PathBuf);
    impl Temp {
        fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let dir = std::env::temp_dir().join(format!(
                "stillflow-test-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir_all(dir.join("notes")).unwrap();
            Self(dir)
        }
        fn root(&self) -> PathBuf {
            self.0.join("notes")
        }
        fn file(&self, rel: &str, text: &str) {
            let path = self.root().join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap()
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn gather(t: &Temp, known: &Known) -> (Snapshot, Pages) {
        let mut d = Snapshot::default();
        let pages = collect(&mut d, &t.root(), known);
        (d, pages)
    }
    fn ids(d: &Snapshot) -> Vec<&str> {
        let mut ids: Vec<_> = d.entries.iter().map(|e| e.id.as_str()).collect();
        ids.sort();
        ids
    }
    fn entry<'a>(d: &'a Snapshot, id: &str) -> &'a super::super::Entry {
        d.entries.iter().find(|e| e.id == id).unwrap()
    }

    #[test]
    fn reads_the_known_folders_and_keeps_templates_apart() {
        let t = Temp::new();
        let map = "---\nupdated: 2026-01-05\nverified_at: 2026-01-04\n---\n# Map\nSee [[rules]] and [[lessons/tool|the tool]].\n";
        t.file("areas/map.md", map);
        t.file("judgment/rules.md", "# Rules\n");
        t.file("loops/README.md", "# How the loops run\n");
        t.file("inbox/README.md", "# Inbox\n- 작업: #1\n");
        t.file("inbox/2026-01-05-note.md", "No heading here\n");
        t.file("README.md", "# Guide\n[[map]]\n");
        t.file("DESIGN.md", "# Design\n");
        t.file("kit/brain/areas/map.md", "# {{NAME}}\n[[rules]]\n");
        t.file("kit/README.md", "# Kit\n");
        // Out of scope: other folders, deeper levels, other types, hidden names and links.
        t.file("drafts/idea.md", "# Idea\n");
        t.file("areas/deep/inner.md", "# Inner\n");
        t.file("areas/data.json", "{}");
        t.file("areas/.hidden.md", "# Hidden\n");
        t.file(".private/areas/x.md", "# X\n");
        t.file("kit/.cache/x.md", "# X\n");
        fs::write(t.0.join("outside.md"), "# Outside\n").unwrap();
        std::os::unix::fs::symlink(t.0.join("outside.md"), t.root().join("lessons-link.md"))
            .unwrap();
        fs::create_dir_all(t.root().join("lessons")).unwrap();
        std::os::unix::fs::symlink(t.0.join("outside.md"), t.root().join("lessons/link.md"))
            .unwrap();
        std::os::unix::fs::symlink(t.root().join("drafts"), t.root().join("evals")).unwrap();
        std::os::unix::fs::symlink(t.root().join("drafts"), t.root().join("kit/linked")).unwrap();

        let (d, _) = gather(&t, &Known::default());
        assert_eq!(
            ids(&d),
            [
                "page:DESIGN.md",
                "page:README.md",
                "page:areas/map.md",
                "page:inbox/2026-01-05-note.md",
                "page:inbox/README.md",
                "page:judgment/rules.md",
                "page:kit/README.md",
                "page:kit/brain/areas/map.md",
                "page:loops/README.md",
            ]
        );
        assert!(d.unavailable.is_empty());

        let e = entry(&d, "page:areas/map.md");
        assert_eq!(
            (e.kind, e.status.as_str(), e.title.as_str()),
            (Kind::Page, "areas", "Map")
        );
        assert_eq!(e.info, ["areas/map.md"]);
        assert_eq!(e.body.as_deref(), Some(map));
        assert_eq!(e.at, date("2026-01-05"));
        assert_eq!(e.verified_at, date("2026-01-04"));
        assert_eq!(e.links, ["wiki:rules", "wiki:lessons/tool"]);

        let guide = entry(&d, "page:inbox/README.md");
        assert_eq!((guide.kind, guide.status.as_str()), (Kind::Page, "inbox"));
        assert!(guide.links.is_empty());
        let note = entry(&d, "page:inbox/2026-01-05-note.md");
        assert_eq!(
            (note.kind, note.title.as_str()),
            (Kind::Inbox, "2026-01-05-note.md")
        );
        assert!(note.verified_at.is_none() && note.at.is_some());
        assert_eq!(entry(&d, "page:README.md").status, "문서");
        assert_eq!(entry(&d, "page:README.md").links, ["wiki:map"]);

        let template = entry(&d, "page:kit/brain/areas/map.md");
        assert_eq!((template.kind, template.status.as_str()), (Kind::Page, KIT));
        assert_eq!(template.info, ["kit/brain/areas/map.md"]);
        assert!(template.links.is_empty() && template.projects.is_none());
        assert_eq!(template.body.as_deref(), Some("# {{NAME}}\n[[rules]]\n"));
    }

    #[test]
    fn a_file_that_cannot_be_read_as_text_is_reported_and_left_out() {
        let t = Temp::new();
        t.file("lessons/ok.md", "# Ok\n");
        fs::write(t.root().join("lessons/broken.md"), [0xff, 0xfe, 0x00]).unwrap();
        let (d, _) = gather(&t, &Known::default());
        assert_eq!(ids(&d), ["page:lessons/ok.md"]);
        assert_eq!(d.unavailable, ["lessons/broken.md"]);
    }

    #[test]
    fn registered_repositories_come_only_from_a_plain_config() {
        let t = Temp::new();
        t.file("areas/map.md", "# Map\n");
        t.file("areas/other.md", "# Other\n");
        t.file("lessons/map.md", "# Not a map\n");
        let config = json!({
            "projects": {"repo-b": "map", "repo-a": "map", "tool.kit_2": "other",
                "../escape": "map", "nested/repo": "map", ".hidden": "map", "": "map",
                "bad-area": "../map", "number": 3, "missing": "absent"},
            "privateWords": ["secret-word"],
            "lint": {"bases": ["/somewhere/private"]}
        });
        t.file("tools/config.json", &config.to_string());
        let (d, _) = gather(&t, &Known::default());
        assert_eq!(
            entry(&d, "page:areas/map.md").projects.as_deref().unwrap(),
            ["repo-a", "repo-b"]
        );
        assert_eq!(
            entry(&d, "page:areas/other.md")
                .projects
                .as_deref()
                .unwrap(),
            ["tool.kit_2"]
        );
        assert!(entry(&d, "page:lessons/map.md").projects.is_none());
        let reply = serde_json::to_string(&d).unwrap();
        assert!(!reply.contains("secret-word") && !reply.contains("/somewhere/private"));
        assert!(!reply.contains("escape") && !reply.contains("config.json"));

        // A linked config, or a linked tools folder, is not read at all.
        for linked_folder in [false, true] {
            let t = Temp::new();
            t.file("areas/map.md", "# Map\n");
            t.file("spare/config.json", r#"{"projects":{"repo-a":"map"}}"#);
            if linked_folder {
                std::os::unix::fs::symlink(t.root().join("spare"), t.root().join("tools")).unwrap();
            } else {
                fs::create_dir_all(t.root().join("tools")).unwrap();
                std::os::unix::fs::symlink(
                    t.root().join("spare/config.json"),
                    t.root().join("tools/config.json"),
                )
                .unwrap();
            }
            let (d, _) = gather(&t, &Known::default());
            assert!(entry(&d, "page:areas/map.md").projects.is_none());
        }
        // No config, no field.
        let t = Temp::new();
        t.file("areas/map.md", "# Map\n");
        let (d, _) = gather(&t, &Known::default());
        let plain = serde_json::to_value(entry(&d, "page:areas/map.md")).unwrap();
        assert!(plain.get("projects").is_none());
    }

    #[test]
    fn a_destination_links_only_to_a_collected_document() {
        let t = Temp::new();
        t.file("judgment/rules.md", "# Rules\n");
        t.file("lessons/tool.md", "# Tool\n");
        t.file("DESIGN.md", "# Design\n");
        t.file("kit/bot/NOTES.md", "# Notes\n");
        t.file("kit/brain/judgment/rules.md", "# {{RULES}}\n");
        t.file("inbox/2026-01-05-note.md", "# Note\n");
        t.file("inbox/README.md", "# Inbox\n");
        t.file("tools/config.json", "{}");
        std::os::unix::fs::symlink(t.root(), t.0.join("old-notes")).unwrap();
        fs::create_dir_all(t.0.join("elsewhere/judgment")).unwrap();
        fs::write(t.0.join("elsewhere/judgment/rules.md"), "# Other rules\n").unwrap();
        std::os::unix::fs::symlink(t.0.join("elsewhere"), t.0.join("other-link")).unwrap();
        let (_, pages) = gather(&t, &Known::default());
        let root = t.root();
        let full = |rel: &str| root.join(rel).to_string_lossy().into_owned();
        let beside =
            |name: &str, rel: &str| t.0.join(name).join(rel).to_string_lossy().into_owned();
        let rules = vec!["page:judgment/rules.md".to_string()];

        // From the folder, in full, by the folder's name, and by an older name that links to it.
        for written in [
            "judgment/rules.md".to_string(),
            "judgment/rules.md#Part two".into(),
            "judgment/rules.md §5".into(),
            "`judgment/rules.md`".into(),
            full("judgment/rules.md"),
            format!("{}#Part, with a comma", full("judgment/rules.md")),
            "notes/judgment/rules.md".into(),
            "notes judgment/rules.md".into(),
            "old-notes/judgment/rules.md".into(),
            "old-notes judgment/rules.md".into(),
            beside("old-notes", "judgment/rules.md"),
        ] {
            assert_eq!(pages.targets(&written), rules, "{written}");
        }
        // Several destinations, each on its own, in the order written and without repeats.
        assert_eq!(
            pages.targets(&format!(
                "skills/a/GUIDE.md#3, judgment/rules.md · notes lessons/tool.md · {} , judgment/rules.md",
                full("DESIGN.md")
            )),
            ["page:judgment/rules.md", "page:lessons/tool.md", "page:DESIGN.md"]
        );
        assert_eq!(pages.targets("notes/DESIGN.md"), ["page:DESIGN.md"]);

        // Not a collected document, or not clearly this folder: no link.
        for written in [
            "".to_string(),
            "DESIGN.md".into(),
            "rules.md".into(),
            "kit/bot/NOTES.md".into(),
            "kit/brain/judgment/rules.md".into(),
            "notes/kit/brain/judgment/rules.md".into(),
            full("kit/brain/judgment/rules.md"),
            "inbox/2026-01-05-note.md".into(),
            "inbox/README.md".into(),
            full("inbox/2026-01-05-note.md"),
            "memory/rules.md".into(),
            "judgment/gone.md".into(),
            "judgment/rules.mdx".into(),
            "judgment/../judgment/rules.md".into(),
            "./judgment/rules.md".into(),
            "tools/config.json".into(),
            "other/judgment/rules.md".into(),
            "other judgment/rules.md".into(),
            "see also judgment/rules.md".into(),
            "elsewhere/judgment/rules.md".into(),
            "other-link/judgment/rules.md".into(),
            beside("elsewhere", "judgment/rules.md"),
            beside("other-link", "judgment/rules.md"),
            beside("old-notes/deeper", "judgment/rules.md"),
            "/somewhere/old-notes/judgment/rules.md".into(),
            format!("{}/../notes/judgment/rules.md", t.0.display()),
        ] {
            assert!(pages.targets(&written).is_empty(), "{written}");
        }
    }

    #[test]
    fn a_candidate_links_the_job_it_names_once_that_job_is_known() {
        let mut board = Snapshot::default();
        sources::add_jobs(
            &mut board,
            &[
                json!({"number":4,"title":"Four","status":"done",
                    "links":[{"kind":"dispatch","ref":"ctx_four","state":"done"}]}),
                json!({"number":5,"title":"Five","status":"done","links":[]}),
            ],
        );
        let known = Known::of(&board);
        let t = Temp::new();
        t.file(
            "inbox/a.md",
            "- 종류: 새 사실\n- 작업: #4 · ctx_four\n- 내용: x #5\n",
        );
        t.file("inbox/b.md", "- 작업: ctx_four (#5 follow-up)\n");
        t.file("inbox/c.md", "- 작업: #5 · ctx_unknown · #77\n");
        t.file("inbox/d.md", "- 작업: 없음\n");
        t.file("lessons/e.md", "- 작업: #4\n");
        let (d, _) = gather(&t, &known);
        assert_eq!(
            entry(&d, "page:inbox/a.md").links,
            ["job:4", "worker:ctx_four"]
        );
        assert_eq!(entry(&d, "page:inbox/b.md").links, ["worker:ctx_four"]);
        assert_eq!(entry(&d, "page:inbox/c.md").links, ["job:5"]);
        assert!(entry(&d, "page:inbox/d.md").links.is_empty());
        assert!(entry(&d, "page:lessons/e.md").links.is_empty());

        // Without the jobs there is nothing to check against, so nothing is linked.
        let (d, _) = gather(&t, &Known::default());
        assert!(entry(&d, "page:inbox/a.md").links.is_empty());
        assert!(entry(&d, "page:inbox/a.md").body.is_some());
    }
    #[test]
    fn moves_keep_historical_destinations_without_importing_from_the_old_location() {
        let prior = std::env::temp_dir().join("former-sample-folder");
        let pages = Pages::new(
            &std::env::temp_dir().join("new-folder"),
            HashSet::from(["areas/sample.md".into()]),
        )
        .after_move(Some(vec![
            prior.clone(),
            std::env::temp_dir().join("alias-sample-folder"),
        ]));
        assert_eq!(
            pages.resolve(None, prior.join("areas/sample.md").to_str().unwrap()),
            Some("areas/sample.md".into())
        );
        assert_eq!(
            pages.resolve(None, "former-sample-folder/areas/sample.md"),
            Some("areas/sample.md".into())
        );
        assert!(
            pages
                .resolve(None, prior.join("areas/other.md").to_str().unwrap())
                .is_none()
        );
        assert!(
            pages
                .resolve(None, "former-sample-folder/../areas/sample.md")
                .is_none()
        );
    }
}
