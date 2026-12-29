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
    started: i64,
    state: String,
    turn: Option<String>,
    project: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pending: Vec<Pending>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Question {
    pub(super) title: String,
    pub(super) options: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) recommended: Vec<usize>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Pending {
    #[serde(default)]
    synchronous: bool,
    call: String,
    index: usize,
    question: Option<Question>,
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
// A queued asynchronous call is acknowledged before it is answered. Match
// the later structured reply by both call and question index. Never retain
// answer text, input messages, tool output or unrelated call arguments.
const ASK: &str = "request_user_input_async";
const SYNC_ASK: &str = "request_user_input";
const REPLY: &str = "<send_user_message_question_reply>";
fn structured_input(c: &mut Cursor, p: &Value) {
    let call = p["call_id"].as_str().unwrap_or_default();
    match p["type"].as_str() {
        Some("function_call") if (p["name"] == ASK || p["name"] == SYNC_ASK) && valid_id(call) => {
            let synchronous = p["name"] == SYNC_ASK;
            let Ok(args) = serde_json::from_str::<Value>(p["arguments"].as_str().unwrap_or(""))
            else {
                return;
            };
            let Some(questions) = args["questions"].as_array() else {
                return;
            };
            // Do not display or cache a secret prompt. A synchronous call is
            // answered by its tool result, unlike an async acknowledgement.
            if questions
                .iter()
                .any(|q| q["isSecret"] == true || q["is_secret"] == true)
            {
                if c.pending.len() < 32 && !c.pending.iter().any(|x| x.call == call) {
                    c.pending.push(Pending {
                        synchronous,
                        call: call.into(),
                        index: 0,
                        question: None,
                    });
                }
                if c.state.is_empty() {
                    c.state = "running".into();
                }
                return;
            }
            for (index, q) in questions.iter().enumerate().take(16) {
                if c.pending.len() >= 32
                    || c.pending.iter().any(|x| x.call == call && x.index == index)
                {
                    continue;
                }
                let Some(title) = q[if synchronous { "question" } else { "title" }]
                    .as_str()
                    .filter(|x| !x.trim().is_empty())
                else {
                    continue;
                };
                let options = q["options"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|v| v.as_str().or_else(|| v["label"].as_str()))
                    .take(12)
                    .map(|x| x.chars().take(300).collect())
                    .collect();
                c.pending.push(Pending {
                    synchronous,
                    call: call.into(),
                    index,
                    question: Some(Question {
                        title: title.chars().take(1200).collect(),
                        options,
                        recommended: vec![],
                    }),
                });
            }
            if c.state.is_empty() {
                c.state = "running".into()
            }
        }
        Some("function_call_output") if c.pending.iter().any(|x| x.call == call) => {
            if c.pending.iter().any(|x| x.call == call && x.synchronous) {
                c.pending.retain(|x| x.call != call);
                if c.state == "reply" && !c.approval {
                    c.state = "running".into();
                }
            } else if let Ok(result) =
                serde_json::from_str::<Value>(p["output"].as_str().unwrap_or(""))
                && (result["accepted"] == false
                    || result.get("error").is_some_and(|e| !e.is_null()))
            {
                c.pending.retain(|x| x.call != call);
            }
        }
        Some("message") if p["role"] == "user" => {
            for part in p["content"].as_array().into_iter().flatten() {
                if part["type"] != "input_text" {
                    continue;
                }
                let Some(data) = part["text"]
                    .as_str()
                    .map(str::trim)
                    .and_then(|s| s.strip_prefix(REPLY))
                    .and_then(|s| s.strip_suffix("</send_user_message_question_reply>"))
                else {
                    continue;
                };
                let Ok(replies) = serde_json::from_str::<Vec<Value>>(data) else {
                    continue;
                };
                for reply in replies {
                    if let Some(raw) = reply["questionItemId"].as_str()
                        && let Ok((name, id, index)) =
                            serde_json::from_str::<(String, String, usize)>(raw)
                        && name == ASK
                    {
                        c.pending
                            .retain(|x| x.synchronous || x.call != id || x.index != index);
                    }
                }
            }
        }
        _ => {}
    }
}
fn record(c: &mut Cursor, line: &[u8], at: i64) {
    if line.len() > RECORD {
        return;
    }
    let Ok(raw) = std::str::from_utf8(line) else {
        return;
    };
    let prefix = &line[..line.len().min(184)];
    if !prefix.windows(11).any(|s| s == br#""event_msg""#) {
        if (raw.contains(SYNC_ASK)
            || (!c.pending.is_empty()
                && (raw.contains(REPLY) || raw.contains(r#""function_call_output""#))))
            && let Ok(v) = serde_json::from_slice::<Value>(line)
            && v["type"] == "response_item"
        {
            structured_input(c, &v["payload"]);
        }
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
            c.approval = false;
            c.pending.clear();
            c.started = time;
            c.state = "running".into()
        }
        _ if c.turn.is_some() && turn.is_some() && c.turn.as_deref() != turn => {}
        "task_complete" | "turn_complete" | "turn_completed" => c.state = "done".into(),
        "turn_aborted" | "task_aborted" | "turn_failed" => c.state = "issue".into(),
        "request_user_input" | "exec_approval_request" | "apply_patch_approval_request" => {
            c.approval = p["type"] != "request_user_input";
            c.state = "reply".into()
        }
        "user_message" | "item_started" | "item_completed"
            if !matches!(c.state.as_str(), "done" | "issue") =>
        {
            c.state = "running".into()
        }
        _ => {}
    }
    if matches!(c.state.as_str(), "done" | "issue") {
        c.approval = false;
        c.pending.clear()
    }
}
fn client(meta: &Value) -> Option<String> {
    let source = meta["source"].as_str()?;
    let origin = meta["originator"].as_str().unwrap_or_default();
    match (source, origin) {
        ("vscode" | "desktop", "Codex Desktop" | "codex-desktop") => Some("codex-app".into()),
        ("cli", _) => Some("terminal".into()),
        _ => None,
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
            device: m.dev(),
            client: client(p),
            approval: false,
            id: id.to_owned(),
            inode: m.ino(),
            offset: 0,
            started: 0,
            updated: at,
            turn: None,
            pending: vec![],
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
            cursor.pending.clear();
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
            let state = if !c.pending.is_empty() {
                "reply"
            } else if c.state == "running" && now - at > 15 * 60_000 {
                "waiting"
            } else {
                &c.state
            };
            out.push(Session {
                client: c.client.clone(),
                approval: (c.approval && c.state == "reply")
                    || c.pending.iter().any(|p| p.question.is_none()),
                id: c.id.clone(),
                provider: "codex".into(),
                questions: c
                    .pending
                    .iter()
                    .filter_map(|p| p.question.clone())
                    .collect(),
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
    fn asynchronous_questions_survive_activity_and_clear_by_call_and_index() {
        let mut cursor = Cursor {
            device: 1,
            client: None,
            approval: false,
            id: "demo".into(),
            inode: 1,
            offset: 0,
            updated: 1,
            started: 1,
            state: "running".into(),
            turn: None,
            project: "shop".into(),
            pending: vec![],
        };
        fn response(c: &mut Cursor, payload: Value) {
            record(
                c,
                json!({"type":"response_item","payload":payload})
                    .to_string()
                    .as_bytes(),
                1,
            );
        }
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
            let (rows, c) = scan(&root, vec![], now).unwrap();
            assert_eq!(rows[0].state, "reply");
            assert_eq!(rows[0].questions[0].options, ["Oui", "Non"]);
            assert_eq!(rows[0].questions.len(), 1);
            fs::write(&file, format!("{events}{}\n", output("call_a"))).unwrap();
            let (rows, c) = scan(&root, c, now + 1000).unwrap();
            assert_eq!(rows[0].state, "running");
            assert!(rows[0].questions.is_empty());
            let mut secret = ask.clone();
            secret["payload"]["arguments"] = json!(
                json!({"questions":[{"question":"private prompt","isSecret":true}]}).to_string()
            );
            fs::write(&file, format!("{head}\n{secret}\n")).unwrap();
            let (restricted, hidden) = scan(&root, vec![], now + 1000).unwrap();
            assert!(restricted[0].approval && restricted[0].questions.is_empty());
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
