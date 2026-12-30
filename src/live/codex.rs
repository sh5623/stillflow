//! Incremental, in-memory cursor for the desktop rollout event stream. No transcript is persisted.
use super::{
    Session,
    chat::{recent, regular},
    claude::{project_name, safe_title, valid_time},
    valid_id,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom},
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
};

const WINDOW: u64 = 4 * 1024 * 1024;
// The first line may include tool declarations and a large instruction set.
const HEADER: u64 = 1024 * 1024;
const RECORD: usize = 128 * 1024;
const MAX_FILES: usize = 48;

#[derive(Default, Debug, Serialize)]
pub(super) struct Coverage {
    inspected: usize,
    excluded: usize,
    unreadable: usize,
    incomplete: usize,
}
impl Coverage {
    pub(super) fn partial(&self) -> bool {
        self.excluded + self.unreadable + self.incomplete > 0
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(super) struct Cursor {
    #[serde(default)]
    client: Option<String>,
    #[serde(default)]
    device: u64,
    #[serde(default)]
    approval: bool,
    id: String,
    inode: u64,
    offset: u64,
    updated: i64,
    #[serde(default)]
    session_started: i64,
    started: i64,
    state: String,
    turn: Option<String>,
    project: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pending: Vec<Pending>,
}
impl Cursor {
    fn has_question(&self) -> bool {
        (self.state == "reply" && !self.approval && self.pending.is_empty())
            || self
                .pending
                .iter()
                .any(|p| p.question.is_some() || p.status_only)
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Question {
    pub(super) title: String,
    pub(super) options: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) recommended: Vec<usize>,
}
impl Question {
    /// Both Claude and Codex provide choice labels. Ignore tool arguments,
    /// descriptions, free-form answers and any other fields in the record.
    pub(super) fn from_prompt(q: &Value, title_key: &str) -> Option<Self> {
        fn label(raw: &str, limit: usize) -> Option<String> {
            let text: String = raw.trim().chars()
                .filter(|&c| (!c.is_control() || c == '\n') &&
                    !matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}'))
                .take(limit).collect();
            (!text.trim().is_empty()).then_some(text)
        }
        if q["isSecret"] == true || q["is_secret"] == true {
            return None;
        }
        let title = label(q[title_key].as_str()?, 1200)?;
        let mut options = Vec::new();
        let mut recommended = Vec::new();
        for option in q["options"].as_array().into_iter().flatten().take(12) {
            if let Some(choice) = option
                .as_str()
                .or_else(|| option["label"].as_str())
                .and_then(|s| label(s, 300))
            {
                if option["recommended"] == true {
                    recommended.push(options.len());
                }
                options.push(choice);
            }
        }
        Some(Self {
            title,
            options,
            recommended,
        })
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Pending {
    #[serde(default)]
    synchronous: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    status_only: bool,
    call: String,
    index: usize,
    question: Option<Question>,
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
    coverage: &mut Coverage,
) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let Ok(entry) = entry else {
            coverage.unreadable += 1;
            continue;
        };
        let Ok(typ) = entry.file_type() else {
            coverage.unreadable += 1;
            continue;
        };
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if depth > 0 {
            if typ.is_dir()
                && name.len() <= 4
                && name.bytes().all(|b| b.is_ascii_digit())
                && collect_files(&entry.path(), depth - 1, now, files, coverage).is_err()
            {
                coverage.unreadable += 1;
            }
        } else if typ.is_file() && name.starts_with("rollout-") && name.ends_with(".jsonl") {
            let Ok(m) = entry.metadata() else {
                coverage.unreadable += 1;
                continue;
            };
            let at = m
                .mtime()
                .saturating_mul(1000)
                .saturating_add(m.mtime_nsec() / 1_000_000);
            if recent(at, now) {
                files.push((at, entry.path()))
            }
        }
    }
    Ok(())
}
// A queued asynchronous call is acknowledged before it is answered. Match
// the later structured reply by both call and question index. Never retain
// answer text, input messages, tool output or unrelated call arguments.
const ASK: &str = "request_user_input_async";
const SYNC_ASK: &str = "request_user_input";
const REPLY: &str = "<send_user_message_question_reply>";
fn ask(c: &mut Cursor, call: &str, synchronous: bool, body: &Value) {
    if !valid_id(call) {
        return;
    }
    let questions = body["questions"].as_array().map_or(&[][..], Vec::as_slice);
    let secret = questions
        .iter()
        .chain([body])
        .any(|q| q["isSecret"] == true || q["is_secret"] == true);
    let status_only = body["type"] == SYNC_ASK && !secret && body.get("questions").is_none();
    // The function call and a mirrored item_completed may describe the same
    // request. Prefer structured data over a bare status and always prefer
    // a secret marker. Never reopen choices that were already answered.
    let previous = c.pending.iter().find(|x| x.call == call);
    if let Some(p) = previous {
        if status_only || (!secret && !p.status_only) {
            return;
        }
        c.pending.retain(|x| x.call != call);
    }
    if c.pending.len() >= 32 {
        return;
    }
    let before = c.pending.len();
    if secret || status_only {
        // Retain only the identifier, never the content of a secret prompt.
        c.pending.push(Pending {
            synchronous,
            status_only,
            call: call.into(),
            index: 0,
            question: None,
        });
    } else {
        let title = if synchronous { "question" } else { "title" };
        for (index, q) in questions.iter().enumerate().take(16.min(32 - before)) {
            if let Some(question) = Question::from_prompt(q, title) {
                c.pending.push(Pending {
                    synchronous,
                    status_only: false,
                    call: call.into(),
                    index,
                    question: Some(question),
                });
            }
        }
    }
    if c.pending.len() > before && (c.state.is_empty() || c.state == "reply") {
        c.state = "running".into();
    }
}

fn result(c: &mut Cursor, call: &str, output: &Value) {
    let Some(request) = c.pending.iter().find(|x| x.call == call) else {
        return;
    };
    if !request.synchronous {
        // An accepted async request is still pending, unlike an ordinary
        // function_call_output that resolves a synchronous request.
        let value = output
            .as_str()
            .and_then(|s| serde_json::from_str::<Value>(s).ok());
        let ack = value.as_ref().unwrap_or(output);
        if ack["accepted"] != false && ack["error"].is_null() {
            return;
        }
    }
    c.pending.retain(|x| x.call != call);
}

fn answered(c: &mut Cursor, text: &str) {
    let text = text.trim();
    let text = if text.starts_with("# Context from my IDE setup:\n") {
        let Some((_, request)) = text.rsplit_once("\n## My request for Codex:\n") else {
            return;
        };
        request.trim()
    } else {
        text
    };
    let Some(data) = text
        .strip_prefix(REPLY)
        .and_then(|s| s.strip_suffix("</send_user_message_question_reply>"))
    else {
        return;
    };
    let Ok(replies) = serde_json::from_str::<Value>(data) else {
        return;
    };
    for reply in replies
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(std::slice::from_ref(&replies))
    {
        let Some(raw) = reply["questionItemId"]
            .as_str()
            .filter(|_| reply["answer"].is_string())
        else {
            continue;
        };
        if let Ok((name, id, index)) = serde_json::from_str::<(String, String, usize)>(raw)
            && name == ASK
        {
            c.pending
                .retain(|x| x.synchronous || x.call != id || x.index != index);
        } else if valid_id(raw) {
            // Older clients identified the whole question group by message id.
            c.pending.retain(|x| x.synchronous || x.call != raw);
        }
    }
}

fn structured_input(c: &mut Cursor, p: &Value) {
    let call = p["call_id"].as_str().unwrap_or_default();
    match p["type"].as_str() {
        Some("function_call")
            if matches!(
                p["name"].as_str(),
                Some(ASK | SYNC_ASK | "message_user.request_user_input_async")
            ) && matches!(
                p["namespace"].as_str(),
                None | Some("functions" | "message_user")
            ) =>
        {
            if let Some(args) = p["arguments"]
                .as_str()
                .and_then(|s| serde_json::from_str::<Value>(s).ok())
            {
                ask(c, call, p["name"] == SYNC_ASK, &args);
            }
        }
        Some("function_call_output") => result(c, call, &p["output"]),
        Some("message") if p["role"] == "user" => {
            for part in p["content"].as_array().into_iter().flatten() {
                if part["type"] == "input_text"
                    && let Some(text) = part["text"].as_str()
                {
                    answered(c, text);
                }
            }
        }
        _ => {}
    }
}

fn completed_item(c: &mut Cursor, item: &Value) {
    let id = item["id"].as_str().unwrap_or_default();
    match item["type"].as_str() {
        Some("AgentMessage") if item["delivery"] == "async" => ask(c, id, false, item),
        Some("FunctionCallOutput") => result(c, id, &item["output"]),
        Some("UserMessage") if !c.pending.is_empty() => {
            for part in item["content"].as_array().into_iter().flatten() {
                if part["type"] == "text"
                    && let Some(text) = part["text"].as_str()
                {
                    answered(c, text);
                }
            }
        }
        _ => {}
    }
}

fn is_start(event: &Value) -> bool {
    event["type"] == "event_msg"
        && matches!(
            event["payload"]["type"].as_str(),
            Some("task_started" | "turn_started")
        )
}

fn work_start(event: &Value, at: i64, session_started: i64) -> Option<i64> {
    // The payload's started_at is in seconds. The envelope timestamp has
    // millisecond precision and can disambiguate a same-second session start.
    let valid = |t: &i64| valid_time(*t, at) && *t >= session_started;
    event["payload"]["started_at"]
        .as_i64()
        .and_then(|seconds| seconds.checked_mul(1000))
        .filter(valid)
        .or_else(|| crate::sources::time(&event["timestamp"]).filter(valid))
}

fn record(c: &mut Cursor, line: &[u8], at: i64) {
    if line.len() > RECORD {
        return;
    }
    let Ok(raw) = std::str::from_utf8(line) else {
        return;
    };
    // Skip large, unrelated response items before deserializing any JSON.
    if !raw.contains(r#""event_msg""#)
        && !raw.contains(SYNC_ASK)
        && (c.pending.is_empty()
            || (!raw.contains(REPLY) && !raw.contains(r#""function_call_output""#)))
    {
        return;
    }
    let Ok(v) = serde_json::from_slice::<Value>(line) else {
        return;
    };
    let p = &v["payload"];
    let turn = p["turn_id"].as_str().filter(|s| valid_id(s));
    let kind = p["type"].as_str().unwrap_or_default();
    if is_start(&v) {
        if turn.is_some() && turn == c.turn.as_deref() {
            return;
        }
        c.turn = turn.map(String::from);
        c.approval = false;
        c.pending.clear();
        c.started = work_start(&v, at, c.session_started).unwrap_or(0);
        if c.session_started == 0 {
            c.session_started = c.started;
        }
        c.state = "running".into();
        return;
    }
    if c.turn.is_some() && turn.is_some() && c.turn.as_deref() != turn {
        return;
    }
    // On a long turn its start may be outside the tail. Bind a later
    // structured request to its turn so an unrelated completion can't clear it.
    if c.turn.is_none()
        && matches!(
            kind,
            "request_user_input" | "item_completed" | "function_call"
        )
        && matches!(v["type"].as_str(), Some("event_msg" | "response_item"))
    {
        c.turn = turn.map(String::from);
    }
    if v["type"] == "response_item" && !matches!(c.state.as_str(), "done" | "issue") {
        structured_input(c, p);
        return;
    }
    // Async questions can outlive the work turn. Keep only their identifiers
    // after completion, so a late reply can clear the uncertainty.
    if c.state == "done" && !c.pending.is_empty() {
        match (v["type"].as_str(), kind) {
            (Some("response_item"), "message" | "function_call_output") => structured_input(c, p),
            (Some("event_msg"), "user_message") => {
                answered(c, p["message"].as_str().unwrap_or_default())
            }
            (Some("event_msg"), "item_completed") if p["item"]["type"] == "UserMessage" => {
                completed_item(c, &p["item"])
            }
            _ => {}
        }
    }
    if v["type"] != "event_msg" {
        return;
    }
    match kind {
        "task_complete" | "turn_complete" | "turn_completed" | "turn_aborted" | "task_aborted"
        | "turn_failed" => {
            c.state = if matches!(kind, "task_complete" | "turn_complete" | "turn_completed") {
                "done"
            } else {
                "issue"
            }
            .into();
            c.approval = false;
            if c.state == "done" {
                c.pending
                    .retain(|p| !p.synchronous && (p.question.is_some() || p.status_only));
                for p in &mut c.pending {
                    p.question = None;
                    p.status_only = true;
                }
            } else {
                c.pending.clear();
            }
        }
        _ if matches!(c.state.as_str(), "done" | "issue") => {}
        "request_user_input" => {
            // A newer structured event can identify a bare legacy status as
            // secret or malformed, even when the client omitted its call id.
            if c.state == "reply" && c.pending.is_empty() {
                c.state = "running".into();
            }
            if let Some(call) = p["call_id"].as_str().filter(|id| valid_id(id)) {
                ask(c, call, true, p);
            } else if p.get("questions").is_none()
                && p.get("call_id").is_none()
                && p["isSecret"] != true
                && p["is_secret"] != true
                && c.pending.is_empty()
            {
                // Legacy events carried only an explicit waiting state.
                c.approval = false;
                c.state = "reply".into();
            }
        }
        "exec_approval_request" | "apply_patch_approval_request" | "request_permissions" => {
            c.approval = true;
            c.state = "waiting".into();
        }
        "user_message" | "item_started" | "item_completed" | "token_count" | "agent_message"
        | "agent_reasoning" | "exec_command_begin" => {
            if kind == "item_completed" {
                completed_item(c, &p["item"]);
            } else if kind == "user_message"
                && let Some(text) = p["message"].as_str()
            {
                answered(c, text);
            }
            // The turn start may already be outside the bounded read window.
            if c.state != "reply" || kind == "user_message" {
                c.approval = false;
                c.state = "running".into();
            }
        }
        _ => {}
    }
}
fn client(meta: &Value) -> Option<String> {
    let source = meta["source"].as_str()?;
    let origin = meta["originator"].as_str().unwrap_or_default();
    match (source, origin) {
        ("vscode", "Codex Desktop" | "codex-desktop") | ("desktop", _) => Some("codex-app".into()),
        ("cli", _) => Some("terminal".into()),
        _ => None,
    }
}
// Internal and delegated work can emit its own rollout as well as activity
// in the parent conversation. Only direct user sessions belong on the board.
fn background(meta: &Value) -> bool {
    let source = &meta["source"];
    source.get("subagent").is_some()
        || source.get("internal").is_some()
        || matches!(source.as_str(), Some("subagent" | "internal"))
        || matches!(
            meta["thread_source"].as_str(),
            Some("subagent" | "guardian_review" | "memory_consolidation")
        )
}
fn read(path: &Path, at: i64, previous: &HashMap<u64, Cursor>) -> io::Result<Option<Cursor>> {
    let mut file = regular(path)?;
    let m = file.metadata()?;
    let mut cursor = if let Some(c) = previous.get(&m.ino()).filter(|c| {
        c.device == m.dev()
            && (c.session_started == 0 || valid_time(c.session_started, at))
            && (c.started == 0
                || (c.session_started > 0
                    && c.started >= c.session_started
                    && valid_time(c.started, at)))
            && (c.offset < m.len() || (c.offset == m.len() && c.updated == at))
            && c.updated <= at
            && path
                .file_stem()
                .is_some_and(|v| v.to_string_lossy().ends_with(&c.id))
    }) {
        if c.offset == m.len() && c.updated == at {
            return Ok(Some(c.clone()));
        }
        c.clone()
    } else {
        let mut first = Vec::new();
        let mut header = BufReader::new(file.by_ref().take(HEADER));
        header.read_until(b'\n', &mut first)?;
        let meta: Value = serde_json::from_slice(&first)?;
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
        if background(p) {
            return Ok(None);
        }
        let mut session_started = [&p["timestamp"], &meta["timestamp"]]
            .into_iter()
            .filter_map(crate::sources::time)
            .find(|t| valid_time(*t, at))
            .unwrap_or(0);
        // For older metadata, recover the first task within the existing
        // header budget even when only the very end of a long log is replayed.
        if session_started == 0 && m.len() > WINDOW {
            first.clear();
            header.read_to_end(&mut first)?;
            session_started = first
                .split_inclusive(|b| *b == b'\n')
                .filter(|line| line.ends_with(b"\n") && line.len() <= RECORD)
                .filter_map(|line| serde_json::from_slice::<Value>(line).ok())
                .filter(is_start)
                .find_map(|event| work_start(&event, at, 0))
                .unwrap_or(0);
        }
        let project = project_name(p["cwd"].as_str().unwrap_or_default());
        Cursor {
            device: m.dev(),
            client: client(p),
            id: id.to_owned(),
            inode: m.ino(),
            updated: at,
            session_started,
            project,
            ..Default::default()
        }
    };
    // Include the preceding delimiter when the first complete line starts
    // exactly at the window boundary.
    let begin = cursor.offset.max(m.len().saturating_sub(WINDOW + 1));
    let gap = begin != cursor.offset;
    if gap {
        // Keep the original session start. A skipped region can change
        // the active turn or resolve a question, never the session identity.
        cursor.turn = None;
        cursor.approval = false;
        cursor.state.clear();
        cursor.pending.clear();
        cursor.started = 0;
    }
    let mut bytes = Vec::new();
    file.seek(SeekFrom::Start(begin))?;
    file.take(m.len() - begin).read_to_end(&mut bytes)?;
    let mut end = begin;
    for (index, line) in bytes.split_inclusive(|&v| v == b'\n').enumerate() {
        if line.last() != Some(&b'\n') {
            break;
        }
        end += line.len() as u64;
        if index == 0 && gap {
            continue;
        }
        record(&mut cursor, line, at);
    }
    cursor.offset = end;
    cursor.updated = at;
    Ok(Some(cursor))
}
pub(super) fn scan(
    root: &Path,
    old: Vec<Cursor>,
    now: i64,
) -> io::Result<(Vec<Session>, Vec<Cursor>, Coverage)> {
    let root = root.canonicalize()?;
    let dir = root.join("sessions");
    if !fs::symlink_metadata(&dir)?.is_dir() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut files = Vec::new();
    let mut coverage = Coverage::default();
    collect_files(&dir, 3, now, &mut files, &mut coverage)?;
    files.sort_by_key(|v| std::cmp::Reverse(v.0));
    let old = old.into_iter().map(|c| (c.inode, c)).collect();
    let names = index(&root);
    let mut out = Vec::new();
    let mut cursors = Vec::new();
    let count = files.len();
    for (i, (at, path)) in files.into_iter().enumerate() {
        // Allow extra header checks for subagents without enlarging the
        // transcript budget or scanning an unbounded set of headers.
        if i >= MAX_FILES * 2 || coverage.inspected >= MAX_FILES {
            coverage.excluded = count - i;
            break;
        }
        let c = match read(&path, at, &old) {
            Ok(Some(c)) => c,
            Ok(None) => continue,
            Err(_) => {
                coverage.unreadable += 1;
                continue;
            }
        };
        coverage.inspected += 1;
        if !c.state.is_empty() {
            let state = if c.has_question()
                && (c.state == "done" || !super::chat::fresh_question(at, now))
            {
                "unconfirmed"
            } else if c.has_question() {
                "reply"
            } else if c.approval
                || !c.pending.is_empty()
                || (c.state == "running" && now - at > 15 * 60_000)
            {
                "waiting"
            } else {
                &c.state
            };
            out.push(Session {
                client: c.client.clone(),
                approval: state != "reply" && c.approval,
                id: c.id.clone(),
                provider: "codex".into(),
                questions: c
                    .pending
                    .iter()
                    .filter(|_| state == "reply")
                    .filter_map(|p| p.question.clone())
                    .collect(),
                project: c.project.clone(),
                title: names
                    .get(&c.id)
                    .cloned()
                    .unwrap_or_else(|| c.project.clone()),
                state: state.into(),
                session_started: c.session_started,
                started: c.started,
                updated: at,
                pid: None,
            })
        }
        if c.state.is_empty() && c.offset > WINDOW {
            // An unreadable tail or a skipped region can hide a transition.
            // Keep this warning tied to the current file, never a retired ID.
            coverage.incomplete += 1;
        }
        cursors.push(c)
    }
    Ok((out, cursors, coverage))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs::{File, OpenOptions};
    #[test]
    fn report_current_limits_and_retire_expired_waits() {
        use std::time::{Duration, SystemTime};
        let root = std::env::temp_dir().join(format!(
            "sf-coverage-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_micros()
        ));
        let dir = root.join("sessions/2026/12/27");
        fs::create_dir_all(&dir).unwrap();
        let make = |id: &str, state: &str, seconds: u64| {
            let f = dir.join(format!("rollout-{id}.jsonl"));
            let head = json!({"type":"session_meta","payload":{"id":id,"source":"cli","cwd":"/demo/orders"}});
            let ev = json!({"type":"event_msg","payload":{"type":state}});
            fs::write(&f, format!("{head}\n{ev}\n")).unwrap();
            File::open(&f)
                .unwrap()
                .set_modified(SystemTime::now() - Duration::from_secs(seconds))
                .unwrap();
            f
        };
        let now = chrono::Utc::now().timestamp_millis();
        let f = make("waiting", "request_user_input", 6 * 3600 + 10);
        let (rows, _, report) = scan(&root, vec![], now).unwrap();
        // Retired files cannot keep the current scan in a degraded state.
        assert!(rows.is_empty() && !report.partial());
        make("waiting", "request_user_input", 300);
        let (_, old, _) = scan(&root, vec![], now).unwrap();
        let (rows, _, report) = scan(&root, old, now + 6 * 3_600_000).unwrap();
        assert!(rows.is_empty() && !report.partial());
        assert_eq!(report.excluded, 0);
        make("waiting", "request_user_input", 300);
        let (rows, old, report) = scan(&root, vec![], now).unwrap();
        assert_eq!(rows[0].state, "reply");
        assert!(!report.partial());
        for n in 0..48 {
            make(&format!("s{n}"), "task_started", 5);
        }
        let (_, old, report) = scan(&root, old, now).unwrap();
        assert_eq!((report.inspected, report.excluded), (48, 1));
        fs::remove_file(f).unwrap();
        let (_, old, report) = scan(&root, old, now).unwrap();
        assert!(!report.partial());
        make("waiting", "task_complete", 0);
        let (rows, _, report) = scan(&root, old, now).unwrap();
        assert_eq!(report.excluded, 1);
        assert!(rows.iter().any(|r| r.id == "waiting" && r.state == "done"));
        fs::write(dir.join("rollout-bad.jsonl"), "broken").unwrap();
        let (_, _, report) = scan(&root, vec![], now).unwrap();
        assert_eq!(report.unreadable, 1);
        fs::remove_dir_all(root).unwrap();
    }
    fn event(c: &mut Cursor, payload: Value) {
        record(
            c,
            json!({"type":"event_msg","payload":payload})
                .to_string()
                .as_bytes(),
            1,
        );
    }

    fn response(c: &mut Cursor, payload: Value) {
        record(
            c,
            json!({"type":"response_item","payload":payload})
                .to_string()
                .as_bytes(),
            1,
        );
    }

    #[test]
    fn input_events_supersede_bare_wait_and_permissions_never_hide_a_real_question() {
        let mut c = Cursor::default();
        let start = json!({"type":"turn_started","turn_id":"a"});
        event(&mut c, start.clone());
        event(&mut c, json!({"type":SYNC_ASK}));
        event(&mut c, json!({"type":"exec_approval_request"}));
        event(&mut c, json!({"type":"apply_patch_approval_request"}));
        assert!(c.approval && !c.has_question());
        event(
            &mut c,
            json!({"type":SYNC_ASK,"turn_id":"a","call_id":"call_a"}),
        );
        assert!(c.has_question());
        event(
            &mut c,
            json!({"type":SYNC_ASK,"turn_id":"a","call_id":"call_a",
            "questions":[{"question":"A or B?", "options":[{"label":"A"},{"label":"B","recommended":true}]}]}),
        );
        event(&mut c, start);
        event(&mut c, json!({"type":"request_permissions"}));
        event(&mut c, json!({"type":"task_complete","turn_id":"other"}));
        let q = c.pending[0].question.as_ref().unwrap();
        assert_eq!(c.pending.len(), 1);
        assert_eq!(q.title, "A or B?");
        assert_eq!(q.options, ["A", "B"]);
        assert_eq!(q.recommended, [1]);
        assert!(c.has_question());
        response(
            &mut c,
            json!({"type":"function_call_output","call_id":"call_a","output":"private"}),
        );
        assert!(!c.has_question());
        event(&mut c, json!({"type":SYNC_ASK,"call_id":"call_b"}));
        event(&mut c, json!({"type":"turn_started","turn_id":"b"}));
        event(
            &mut c,
            json!({"type":SYNC_ASK,"turn_id":"a","call_id":"old"}),
        );
        assert!(!c.has_question());
        assert_eq!(c.state, "running");
    }

    #[test]
    fn secret_wins_even_if_the_same_request_also_emits_a_generic_status() {
        let mut legacy = Cursor::default();
        event(&mut legacy, json!({"type":SYNC_ASK}));
        event(
            &mut legacy,
            json!({"type":SYNC_ASK, "questions":[{"isSecret":true}]}),
        );
        assert!(!legacy.has_question());
        for first in [true, false] {
            let mut c = Cursor::default();
            let status = json!({"type":SYNC_ASK,"call_id":"a"});
            let private = json!({"type":"function_call","name":SYNC_ASK,"call_id":"a",
                "arguments":json!({"questions":[{"question":"private","isSecret":true}]}).to_string()});
            if first {
                event(&mut c, status.clone());
            }
            response(&mut c, private);
            event(&mut c, status);
            event(&mut c, json!({"type":SYNC_ASK}));
            event(&mut c, json!({"type":"item_completed"}));
            assert!(!c.has_question());
            assert!(!serde_json::to_string(&c).unwrap().contains("private"));
            response(
                &mut c,
                json!({"type":"function_call_output","call_id":"a","output":"private"}),
            );
            assert!(c.pending.is_empty() && !c.has_question());
        }
    }

    #[test]
    fn modern_async_items_ignore_prose_and_resolve_only_exact_tagged_user_answers() {
        let mut c = Cursor::default();
        let message = |item: Value| json!({"type":"item_completed","item":item});
        event(
            &mut c,
            message(
                json!({"type":"AgentMessage","id":"a","delivery":"async","content":[{"text":"Question?"}]}),
            ),
        );
        assert!(!c.has_question());
        let ask = message(json!({"type":"AgentMessage","id":"q","delivery":"async",
            "questions":[{"title":"First?"},{"title":"Second?"}]}));
        event(&mut c, ask.clone());
        let reply = |id: String| {
            format!(
                "{}{}{}",
                REPLY,
                json!({"questionItemId":id,"answer":"private reply"}),
                "</send_user_message_question_reply>"
            )
        };
        let first = reply(json!([ASK, "q", 0]).to_string());
        event(
            &mut c,
            json!({"type":"user_message","message":format!("quoted: {first}")}),
        );
        assert_eq!(c.pending.len(), 2);
        event(
            &mut c,
            message(
                json!({"type":"UserMessage","content":[{"type":"text","text":
            format!("# Context from my IDE setup:\n...\n## My request for Codex:\n{first}")}]}),
            ),
        );
        event(&mut c, ask);
        assert_eq!(c.pending.len(), 1);
        assert_eq!(c.pending[0].index, 1);
        event(
            &mut c,
            json!({"type":"user_message","message":reply("q".into())}),
        );
        assert!(!c.has_question());
        assert!(!serde_json::to_string(&c).unwrap().contains("private reply"));
    }

    #[test]
    fn asynchronous_questions_survive_activity_and_clear_by_call_and_index() {
        let mut cursor = Cursor::default();
        let ask = |id: &str| {
            json!({"type":"function_call","call_id":id,"name":ASK,"arguments":json!({
            "questions":[{"title":"Keep settings?","options":["Yes","No"]},{"title":"When?"}]
        }).to_string()})
        };
        let answer = |id: &str, index: usize| {
            json!({"type":"message","role":"user","content":[{"type":"input_text",
            "text":format!("{}\n{}\n</send_user_message_question_reply>",REPLY,json!([{"questionItemId":json!([ASK,id,index]).to_string(),"answer":"private reply"}]))}]})
        };
        response(&mut cursor, ask("call_a"));
        response(&mut cursor, ask("call_a"));
        assert_eq!(cursor.pending.len(), 2);
        response(
            &mut cursor,
            json!({"type":"function_call_output","call_id":"call_a","output":json!({"accepted":true}).to_string()}),
        );
        record(
            &mut cursor,
            json!({"type":"event_msg","payload":{"type":"item_completed"}})
                .to_string()
                .as_bytes(),
            1,
        );
        assert_eq!(cursor.pending.len(), 2);
        assert_eq!(
            cursor.pending[0].question.as_ref().unwrap().options,
            ["Yes", "No"]
        );
        response(&mut cursor, answer("other", 1));
        let mut not_user = answer("call_a", 1);
        not_user["role"] = json!("assistant");
        response(&mut cursor, not_user);
        assert_eq!(cursor.pending.len(), 2);
        response(&mut cursor, answer("call_a", 1));
        assert_eq!(cursor.pending.len(), 1);
        assert!(
            !serde_json::to_string(&cursor)
                .unwrap()
                .contains("private reply")
        );
        response(&mut cursor, answer("call_a", 0));
        assert!(cursor.pending.is_empty());
        response(&mut cursor, ask("call_b"));
        assert_eq!(cursor.pending.len(), 2);
        response(
            &mut cursor,
            json!({"type":"function_call_output","call_id":"call_b","output":json!({"accepted":false}).to_string()}),
        );
        assert!(cursor.pending.is_empty());
        response(&mut cursor, ask("call_c"));
        record(
            &mut cursor,
            json!({"type":"event_msg","payload":{"type":"task_complete"}})
                .to_string()
                .as_bytes(),
            1,
        );
        assert_eq!(cursor.state, "done");
        assert_eq!(cursor.pending.len(), 2);
        assert!(cursor.pending.iter().all(|p| p.question.is_none()));
        response(&mut cursor, answer("call_c", 0));
        response(&mut cursor, answer("call_c", 1));
        assert!(cursor.pending.is_empty());
    }
    #[test]
    fn synchronous_app_and_cli_choices_end_only_with_the_matching_result() {
        let root = std::env::temp_dir().join(format!("sf-sync-{}", std::process::id()));
        let dir = root.join("sessions/2026/12/27");
        fs::create_dir_all(&dir).unwrap();
        let ask = json!({"type":"response_item","payload":{"type":"function_call","name":SYNC_ASK,"call_id":"call_a",
            "arguments":json!({"questions":[{"question":"Choisir une option","options":[{"label":"Oui"},{"label":"Non"}]}]}).to_string()}});
        let output = |id: &str| json!({"type":"response_item","payload":{"type":"function_call_output","call_id":id,"output":"private answer"}});
        let now = chrono::Utc::now().timestamp_millis();
        for source in ["cli", "desktop"] {
            let file = dir.join("rollout-x-safe.jsonl");
            let head = json!({"type":"session_meta","payload":{"id":"safe","source":source,"originator":"Codex Desktop","cwd":"/tmp/project"}});
            let prose = json!({"type":"response_item","payload":{"type":"message","role":"assistant","content":[{"text":"Are you sure? request_user_input"}]}});
            let events = format!("{head}\n{prose}\n{ask}\n{}\n", output("other"));
            fs::write(&file, &events).unwrap();
            let (rows, c, _) = scan(&root, vec![], now).unwrap();
            assert_eq!(rows[0].state, "reply");
            assert_eq!(rows[0].questions[0].options, ["Oui", "Non"]);
            assert_eq!(rows[0].questions.len(), 1);
            fs::write(&file, format!("{events}{}\n", output("call_a"))).unwrap();
            let (rows, c, _) = scan(&root, c, now + 1000).unwrap();
            assert_eq!(rows[0].state, "running");
            assert!(rows[0].questions.is_empty());
            let mut secret = ask.clone();
            secret["payload"]["arguments"] = json!(
                json!({"questions":[{"question":"private prompt","isSecret":true}]}).to_string()
            );
            fs::write(&file, format!("{head}\n{secret}\n")).unwrap();
            let (restricted, hidden, _) = scan(&root, vec![], now + 1000).unwrap();
            // Private input must not masquerade as a permission request.
            assert_eq!(restricted[0].state, "waiting");
            assert!(!restricted[0].approval && restricted[0].questions.is_empty());
            assert!(
                !serde_json::to_string(&hidden)
                    .unwrap()
                    .contains("private prompt")
            );
            assert!(
                !serde_json::to_string(&c)
                    .unwrap()
                    .contains("private answer")
            );
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn session_time_survives_resume_new_tasks_and_cursor_roundtrip() {
        use std::io::Write;
        let f = super::super::chat::Fixture::new();
        let now = f.now;
        let first = now - 86_400_000;
        let second = now - 120_000;
        let iso = chrono::DateTime::from_timestamp_millis(first)
            .unwrap()
            .to_rfc3339();
        let header = |id: &str, payload: Value, envelope: i64| {
            json!({"type":"session_meta","timestamp":envelope,
                "payload":{"source":"cli","id":id,"timestamp":payload}})
        };
        let turn = |id: &str, at: i64| {
            json!({"type":"event_msg","timestamp":at,
                "payload":{"type":"task_started","turn_id":id}})
        };
        let path = f.write(
            "sessions/2026/12/27/rollout-first.jsonl",
            format!(
                "{}\n{}\n",
                header("first", json!(iso), now - 60_000),
                turn("a", first + 2000)
            ),
        );
        // A malformed payload should not obscure the valid header timestamp.
        f.write(
            "sessions/2026/12/27/rollout-second.jsonl",
            format!(
                "{}\n{}\n",
                header("second", json!(i64::MAX), second),
                turn("b", second + 2000)
            ),
        );
        let (mut rows, old, _) = scan(&f.root, vec![], now).unwrap();
        rows.sort_by_key(|s| s.session_started);
        assert_eq!(
            (rows[0].session_started, rows[0].started),
            (first, first + 2000)
        );
        assert_eq!(
            (rows[1].session_started, rows[1].started),
            (second, second + 2000)
        );
        let old = serde_json::from_value(serde_json::to_value(old).unwrap()).unwrap();
        let mut log = OpenOptions::new().append(true).open(path).unwrap();
        writeln!(
            log,
            "{}",
            json!({"type":"event_msg","payload":{"type":"task_complete","turn_id":"a"}})
        )
        .unwrap();
        writeln!(log, "{}", header("first", json!(now - 1000), now)).unwrap();
        writeln!(log, "{}", turn("c", now - 500)).unwrap();
        for cached in [old, vec![]] {
            let (mut resumed, _, _) = scan(&f.root, cached, now + 1000).unwrap();
            resumed.sort_by_key(|s| s.session_started);
            assert_eq!(resumed[0].id, "first");
            assert_eq!(resumed[0].session_started, first);
            assert_eq!(resumed[0].started, now - 500);
            assert_eq!(resumed[1].session_started, second);
        }
    }

    #[test]
    fn unknown_timestamps_do_not_use_file_modification_time_as_a_start() {
        let f = super::super::chat::Fixture::new();
        let header = json!({"type":"session_meta","timestamp":i64::MAX,
            "payload":{"id":"safe","timestamp":i64::MIN}});
        let event = json!({"type":"event_msg","timestamp":-5,
            "payload":{"type":"turn_started","turn_id":"a","started_at":i64::MAX}});
        f.write(
            "sessions/2026/12/27/rollout-safe.jsonl",
            format!("{header}\n{event}\n"),
        );
        let (rows, _, _) = scan(&f.root, vec![], f.now).unwrap();
        assert_eq!((rows[0].session_started, rows[0].started), (0, 0));
    }

    #[test]
    fn long_rollouts_recover_the_current_turn_and_drop_pre_gap_waits() {
        use std::io::Write;
        let root = std::env::temp_dir().join(format!("sf-tail-{}", std::process::id()));
        let dir = root.join("sessions/2026/12/27");
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("rollout-x-safe.jsonl");
        let mut file = File::create(&path).unwrap();
        let head = json!({"type":"session_meta","payload":{"id":"safe","source":"cli",
            "instructions":"x".repeat(RECORD + 1)}});
        let event = |payload: Value| json!({"type":"event_msg","payload":payload}).to_string();
        let created = chrono::Utc::now().timestamp() - 7200;
        let start = event(json!({"type":"turn_started","turn_id":"a","started_at":created}));
        let ask = event(json!({"type":SYNC_ASK,"call_id":"call_a","turn_id":"a",
            "questions":[{"question":"Still open?"}]}));
        let other = event(json!({"type":"turn_aborted","turn_id":"b"}));
        writeln!(
            file,
            "{head}\n{start}\n{}\n{ask}\n{other}",
            "x".repeat(WINDOW as usize)
        )
        .unwrap();
        let now = chrono::Utc::now().timestamp_millis();
        let (rows, old, _) = scan(&root, vec![], now).unwrap();
        assert_eq!(rows[0].state, "reply");
        assert_eq!(
            (rows[0].session_started, rows[0].started),
            (created * 1000, 0)
        );
        assert_eq!(rows[0].questions[0].title, "Still open?");
        assert_eq!(old[0].turn.as_deref(), Some("a"));
        let (rows, old, _) = scan(&root, old, now + 16 * 60_000).unwrap();
        assert_eq!(rows[0].state, "reply");
        let (stale, _, _) = scan(&root, old.clone(), now + 31 * 60_000).unwrap();
        assert_eq!(stale[0].state, "unconfirmed");
        assert!(stale[0].questions.is_empty());
        write!(file, "{}", "x".repeat(WINDOW as usize + 10)).unwrap();
        let (rows, old, report) = scan(&root, old, now).unwrap();
        assert!(rows.is_empty() && report.partial());
        assert!(old[0].pending.is_empty());
        assert_eq!(old[0].session_started, created * 1000);
        writeln!(
            file,
            "\n{}",
            event(json!({"type":"turn_started","turn_id":"c","started_at":created + 3600}))
        )
        .unwrap();
        let (rows, _, report) = scan(&root, old, now + 16 * 60_000).unwrap();
        assert_eq!(rows[0].state, "waiting");
        assert_eq!(
            (rows[0].session_started, rows[0].started),
            (created * 1000, (created + 3600) * 1000)
        );
        assert!(rows[0].questions.is_empty() && !report.partial());
        fs::remove_dir_all(root).unwrap();
    }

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
        let (rows, c, _) = scan(&root, vec![], now).unwrap();
        assert_eq!(rows[0].state, "reply");
        assert_eq!(rows[0].project, "project");
        assert!(!serde_json::to_string(&c).unwrap().contains("private"));
        use std::io::Write;
        let mut f = OpenOptions::new().append(true).open(&file).unwrap();
        writeln!(f, "{}", &event("task_complete", "a")[1..]).unwrap();
        let (rows, c, _) = scan(&root, c, now + 500).unwrap();
        assert_eq!(rows[0].state, "done");
        assert!(c[0].pending.is_empty());
        writeln!(f, "{}", event("task_started", "c")).unwrap();
        let (rows, c, _) = scan(&root, c, now + 1000).unwrap();
        assert_eq!(rows[0].state, "running");
        assert_eq!(c[0].turn.as_deref(), Some("c"));
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn delegated_sessions_do_not_add_knots_or_push_out_the_parent() {
        use std::time::{Duration, SystemTime};
        let f = super::super::chat::Fixture::new();
        let ask = json!({"type":"event_msg","payload":{"type":"request_user_input"}});
        for i in 0..=MAX_FILES + 2 {
            let id = format!("task-{i}");
            let source = match i {
                0 => json!("cli"),
                1 => json!({"internal":"memory_consolidation"}),
                _ => json!({"subagent":{"thread_spawn":{"parent_thread_id":"task-0"}}}),
            };
            let meta =
                json!({"type":"session_meta","payload":{"id":id,"source":source,"cwd":"/shop"}});
            let path = f.write(
                &format!("sessions/2026/10/21/rollout-{id}.jsonl"),
                format!("{meta}\n{ask}\n"),
            );
            if i == 0 {
                File::open(path)
                    .unwrap()
                    .set_modified(SystemTime::now() - Duration::from_secs(5))
                    .unwrap();
            }
        }
        let (rows, cursors, coverage) = scan(&f.root, vec![], f.now).unwrap();
        assert_eq!((rows.len(), cursors.len()), (1, 1));
        assert_eq!(rows[0].id, "task-0");
        assert!(rows[0].state == "reply" && !coverage.partial());
    }

    #[test]
    fn distinguish_terminal_from_desktop_and_other_clients() {
        assert_eq!(
            client(&json!({"source":"cli","originator":"codex-tui"})).as_deref(),
            Some("terminal")
        );
        assert_eq!(
            client(&json!({"source":"vscode","originator":"Codex Desktop"})).as_deref(),
            Some("codex-app")
        );
        assert!(client(&json!({"source":"vscode","originator":"extension"})).is_none());
        assert!(
            client(&json!({"source":{"subagent":"sample"},"originator":"Codex Desktop"})).is_none()
        );
    }
}
