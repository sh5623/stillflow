//! Incremental, in-memory cursor for the desktop rollout event stream. No transcript is persisted.
use super::{
    Session,
    claude::{project_name, safe_title},
    valid_id,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    io::{self, Read, Seek, SeekFrom},
    os::unix::fs::{MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
};

const DAY: i64 = 86_400_000;
const WINDOW: u64 = 4 * 1024 * 1024;
const RECORD: usize = 128 * 1024;
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Cursor {
    id: String,
    inode: u64,
    offset: u64,
    updated: i64,
    started: i64,
    state: String,
    turn: Option<String>,
    project: String,
}
fn regular(path: &Path) -> io::Result<File> {
    let f = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW)
        .open(path)?;
    if !f.metadata()?.is_file() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(f)
}
fn index(root: &Path) -> HashMap<String, String> {
    let mut names = HashMap::new();
    if let Ok(mut file) = regular(&root.join("session_index.jsonl")) {
        let mut tail = Vec::new();
        if let Ok(meta) = file.metadata() {
            let _ = file.seek(SeekFrom::Start(meta.len().saturating_sub(512 * 1024)));
            if file.take(512 * 1024).read_to_end(&mut tail).is_ok() {
                for line in tail.split(|&v| v == b'\n') {
                    if line.len() > 8192 {
                        continue;
                    }
                    if let Ok(record) = serde_json::from_slice::<Value>(line)
                        && let (Some(key), Some(title)) = (
                            record["id"].as_str(),
                            record["thread_name"].as_str().and_then(safe_title),
                        )
                        && valid_id(key)
                    {
                        names.insert(key.to_owned(), title.to_owned());
                    }
                }
            }
        }
    }
    names
}
fn collect_files(
    dir: &Path,
    depth: usize,
    now: i64,
    files: &mut Vec<(i64, PathBuf)>,
) -> io::Result<()> {
    for entry in fs::read_dir(dir)?.flatten() {
        let Ok(typ) = entry.file_type() else { continue };
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if depth > 0 {
            if typ.is_dir() && name.len() <= 4 && name.bytes().all(|b| b.is_ascii_digit()) {
                let _ = collect_files(&entry.path(), depth - 1, now, files);
            }
        } else if typ.is_file()
            && name.starts_with("rollout-")
            && name.ends_with(".jsonl")
            && let Ok(m) = entry.metadata()
        {
            let at = m.mtime() * 1000 + m.mtime_nsec() / 1_000_000;
            if (now - 2 * DAY..=now + 300_000).contains(&at) {
                files.push((at, entry.path()))
            }
        }
    }
    Ok(())
}
fn record(c: &mut Cursor, line: &[u8], at: i64) {
    // Exclude model output, tools, prompts and token usage before decoding any events.
    let prefix = &line[..line.len().min(184)];
    if line.len() > RECORD || !prefix.windows(11).any(|s| s == b"\"event_msg\"") {
        return;
    }
    let Ok(v) = serde_json::from_slice::<Value>(line) else {
        return;
    };
    if v["type"] != "event_msg" {
        return;
    }
    let p = &v["payload"];
    let turn = p["turn_id"].as_str();
    let time = crate::sources::time(&v["timestamp"]).unwrap_or(at).min(at);
    match p["type"].as_str().unwrap_or_default() {
        "task_started" | "turn_started" => {
            c.turn = turn.filter(|x| valid_id(x)).map(String::from);
            c.started = time;
            c.state = "running".into()
        }
        _ if c.turn.is_some() && turn.is_some() && c.turn.as_deref() != turn => {}
        "task_complete" | "turn_complete" | "turn_completed" => c.state = "done".into(),
        "turn_aborted" | "task_aborted" | "turn_failed" => c.state = "issue".into(),
        "request_user_input" | "exec_approval_request" | "apply_patch_approval_request" => {
            c.state = "reply".into()
        }
        "user_message" | "item_started" | "item_completed"
            if !matches!(c.state.as_str(), "done" | "issue") =>
        {
            c.state = "running".into()
        }
        _ => {}
    }
}
fn read(path: &Path, at: i64, previous: &HashMap<u64, Cursor>) -> io::Result<Cursor> {
    let mut file = regular(path)?;
    let m = file.metadata()?;
    let mut cursor = if let Some(c) = previous.get(&m.ino()).filter(|c| {
        c.offset <= m.len()
            && c.updated <= at
            && path
                .file_stem()
                .is_some_and(|v| v.to_string_lossy().ends_with(&c.id))
    }) {
        if c.offset == m.len() && c.updated == at {
            return Ok(c.clone());
        }
        c.clone()
    } else {
        let mut first = Vec::new();
        file.by_ref().take(RECORD as u64).read_to_end(&mut first)?;
        let meta: Value =
            serde_json::from_slice(first.split(|&v| v == b'\n').next().unwrap_or_default())?;
        let p = &meta["payload"];
        let id = p["id"]
            .as_str()
            .or_else(|| p["session_id"].as_str())
            .filter(|s| valid_id(s))
            .ok_or(io::ErrorKind::InvalidData)?;
        if meta["type"] != "session_meta"
            || !path
                .file_stem()
                .is_some_and(|v| v.to_string_lossy().ends_with(id))
        {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let project = project_name(p["cwd"].as_str().unwrap_or_default());
        Cursor {
            id: id.to_owned(),
            inode: m.ino(),
            offset: 0,
            started: 0,
            updated: at,
            turn: None,
            state: String::new(),
            project,
        }
    };
    let begin = cursor.offset.max(m.len().saturating_sub(WINDOW));
    let mut bytes = Vec::new();
    file.seek(SeekFrom::Start(begin))?;
    file.take(m.len() - begin).read_to_end(&mut bytes)?;
    let mut end = begin;
    for (index, line) in bytes.split_inclusive(|&v| v == b'\n').enumerate() {
        if line.last() != Some(&b'\n') {
            break;
        }
        end += line.len() as u64;
        if index == 0 && begin != cursor.offset {
            cursor.turn = None;
            cursor.state.clear();
            cursor.started = 0;
            continue;
        }
        record(&mut cursor, line, at);
    }
    cursor.offset = end;
    cursor.updated = at;
    Ok(cursor)
}
pub(super) fn scan(
    root: &Path,
    old: Vec<Cursor>,
    now: i64,
) -> io::Result<(Vec<Session>, Vec<Cursor>)> {
    let dir = root.join("sessions");
    if !fs::symlink_metadata(&dir)?.is_dir() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut files = Vec::new();
    collect_files(&dir, 3, now, &mut files)?;
    files.sort_by_key(|v| std::cmp::Reverse(v.0));
    let old = old.into_iter().map(|c| (c.inode, c)).collect();
    let names = index(root);
    let mut out = Vec::new();
    let mut cursors = Vec::new();
    for (at, path) in files.into_iter().take(48) {
        let Ok(c) = read(&path, at, &old) else {
            continue;
        };
        if !c.state.is_empty() && now - at <= 6 * 3_600_000 {
            let state = if c.state == "running" && now - at > 15 * 60_000 {
                "waiting"
            } else {
                &c.state
            };
            out.push(Session {
                id: c.id.clone(),
                provider: "codex".into(),
                project: c.project.clone(),
                title: names
                    .get(&c.id)
                    .cloned()
                    .unwrap_or_else(|| c.project.clone()),
                state: state.into(),
                started: c.started,
                updated: at,
                pid: None,
            })
        }
        cursors.push(c)
    }
    Ok((out, cursors))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn lifecycle_and_incomplete_append() {
        let root = std::env::temp_dir().join(format!("sf-codex-{}", std::process::id()));
        let dir = root.join("sessions/2026/12/27");
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("rollout-x-safe.jsonl");
        let event = |kind: &str, turn: &str| {
            json!({"type":"event_msg","payload":{"type":kind,"turn_id":turn,"last_agent_message":"private body"}}).to_string()
        };
        let head=json!({"type":"session_meta","payload":{"id":"safe","cwd":"/Users/hidden/project","instructions":"private"}}).to_string();
        fs::write(
            &file,
            format!(
                "{head}\n{}\n{}\n{}\n{{",
                event("task_started", "a"),
                event("request_user_input", "a"),
                event("task_complete", "b")
            ),
        )
        .unwrap();
        let now = chrono::Utc::now().timestamp_millis();
        let (rows, c) = scan(&root, vec![], now).unwrap();
        assert_eq!(rows[0].state, "reply");
        assert_eq!(rows[0].project, "project");
        assert!(!serde_json::to_string(&c).unwrap().contains("private"));
        use std::io::Write;
        let mut f = OpenOptions::new().append(true).open(&file).unwrap();
        writeln!(f, "{}", &event("task_complete", "a")[1..]).unwrap();
        let (rows, c) = scan(&root, c, now + 500).unwrap();
        assert_eq!(rows[0].state, "done");
        writeln!(f, "{}", event("task_started", "c")).unwrap();
        assert_eq!(scan(&root, c, now + 1000).unwrap().0[0].state, "running");
        fs::remove_dir_all(root).unwrap();
    }
}
