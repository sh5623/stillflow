//! 로컬 Claude Code 세션 메타데이터(`<root>/sessions/<pid>.json`) 읽기전용 어댑터.
//! 입력 대기 중인 세션만 해당 JSONL의 끝부분에서 미응답 질문을 확인한다.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{self, ErrorKind, Read};
use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::Value;

use super::{Session, chat, codex::Question, valid_id};

const PROFILES: &str = "Library/Application Support/orca/claude-profiles";
const MAX_PROFILE_ENTRIES: usize = 128;
const MAX_PROFILES: usize = 32;
const MAX_LIVE: usize = 128;
const MAX_BYTES: u64 = 64 * 1024;
const MIN_TIME: i64 = 1_577_836_800_000; // 2020-01-01T00:00:00Z
const MAX_SKEW: i64 = 5 * 60 * 1000;
const MAX_LABEL: usize = 60;
const MAX_WORD: usize = 24; // 토큰·키처럼 끊김 없이 긴 문자열 차단
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Meta {
    pid: u32,
    entrypoint: Option<String>,
    waiting_for: Option<Value>,
    session_id: String,
    cwd: String,
    started_at: i64,
    prompted_at: Option<i64>,
    status_updated_at: Option<i64>,
    updated_at: Option<i64>,
    name: Option<String>,
    name_source: Option<String>,
    proc_start: Option<String>,
    status: Option<String>,
}

fn directory(path: &Path, partial: &mut bool) -> bool {
    match path.symlink_metadata() {
        Ok(m) if m.is_dir() => true,
        Err(e) if e.kind() == ErrorKind::NotFound => false,
        _ => {
            *partial = true;
            false
        }
    }
}

// Compare the link text only. Never resolve it, even if it points somewhere
// inside the user's home. Only a known shared folder can use the default root.
fn shared(profile: &Path, default: &Path, folder: &str) -> bool {
    let Ok(target) = fs::read_link(profile.join(folder)) else {
        return false;
    };
    let expected = default.join(folder);
    if target.is_absolute() {
        return target == expected;
    }
    let Some(home) = default.parent() else {
        return false;
    };
    let Ok(relative) = profile.strip_prefix(home) else {
        return false;
    };
    let mut back: PathBuf = relative.components().map(|_| "..").collect();
    back.push(".claude");
    target == back.join(folder)
}

// Orca may keep a separate live registry for each Claude account. Inspect only
// fixed directory components and profile ids, never the account configuration.
fn profiles(home: &Path, partial: &mut bool) -> Vec<PathBuf> {
    let mut dir = home.to_owned();
    for part in Path::new(PROFILES) {
        dir.push(part);
        if !directory(&dir, partial) {
            return vec![];
        }
    }
    let Ok(entries) = fs::read_dir(dir) else {
        *partial = true;
        return vec![];
    };
    let mut roots = vec![];
    for (i, entry) in entries.enumerate() {
        if i == MAX_PROFILE_ENTRIES {
            *partial = true;
            break;
        }
        let Ok(entry) = entry else {
            *partial = true;
            continue;
        };
        if !entry.file_name().to_str().is_some_and(valid_id) {
            continue;
        }
        match entry.file_type() {
            Ok(kind) if kind.is_dir() => {}
            Ok(_) => continue, // Ignore registry files such as "selected" and all aliases.
            Err(_) => {
                *partial = true;
                continue;
            }
        }
        let profile = entry.path().join("home");
        if directory(&profile, partial) {
            if roots.len() == MAX_PROFILES {
                *partial = true;
                break;
            }
            roots.push(profile);
        }
    }
    roots.sort_unstable();
    roots
}

pub(super) fn scan(
    root: &Path,
    running: &HashMap<u32, String>,
    now: i64,
) -> io::Result<(Vec<Session>, bool)> {
    if running.is_empty() {
        return Ok((vec![], false));
    }
    let home = root.parent().ok_or(ErrorKind::InvalidInput)?;
    let mut partial = false;
    let mut roots = vec![];
    if directory(root, &mut partial) {
        roots.push(root.to_owned());
    }
    roots.extend(profiles(home, &mut partial));

    // Query only active process ids, regardless of how many stale files or
    // keys are present. Missing registrations are normal for unrelated CLIs.
    let mut live = running
        .iter()
        .filter(|(pid, _)| **pid > 1)
        .collect::<Vec<_>>();
    live.sort_unstable_by_key(|(pid, _)| **pid);
    partial |= live.len() > MAX_LIVE;
    live.truncate(MAX_LIVE);
    let mut remaining = MAX_LIVE;
    let mut by_id: HashMap<String, Session> = HashMap::new();
    'roots: for config in roots {
        let dir = config.join("sessions");
        if config != root && shared(&config, root, "sessions") {
            continue;
        }
        if !directory(&dir, &mut partial) {
            continue;
        }
        for &(pid, started) in &live {
            let path = dir.join(format!("{pid}.json"));
            if path
                .symlink_metadata()
                .is_err_and(|e| e.kind() == ErrorKind::NotFound)
            {
                continue;
            }
            if remaining == 0 {
                partial = true;
                break 'roots;
            }
            remaining -= 1;
            let Some(session) = read_meta(&path)
                .filter(|meta| meta.pid == *pid)
                .and_then(|meta| to_session(&config, root, meta, started, now))
            else {
                partial = true;
                continue;
            };
            if by_id
                .get(&session.id)
                .is_none_or(|old| rank(old) < rank(&session))
            {
                by_id.insert(session.id.clone(), session);
            }
        }
    }
    let mut sessions: Vec<Session> = by_id.into_values().collect();
    sessions.sort_by(|a, b| b.updated.cmp(&a.updated).then_with(|| a.id.cmp(&b.id)));
    Ok((sessions, partial))
}

/// 같은 ID 는 살아 있는 PID, 최근 갱신, 최근 시작 순으로 하나만 남긴다.
fn rank(s: &Session) -> (i64, i64, Option<u32>) {
    (s.updated, s.session_started, s.pid)
}

pub(super) fn valid_time(t: i64, now: i64) -> bool {
    (MIN_TIME..=now.saturating_add(MAX_SKEW)).contains(&t)
}

fn read_meta(path: &Path) -> Option<Meta> {
    let file = chat::regular(path).ok()?;
    let mut buf = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut buf).ok()?;
    if buf.len() as u64 > MAX_BYTES {
        None
    } else {
        serde_json::from_slice(&buf).ok()
    }
}

/// Some Claude Code builds flush the question only after it has been answered.
/// Missing evidence permits a status-only indicator. Evidence of a completed
/// request, a different tool or an invalid prompt must suppress that fallback.
enum Prompt {
    Open(Vec<Question>),
    Closed,
    Missing,
}

fn transcript_tail(root: &Path, meta: &Meta) -> Option<Vec<u8>> {
    // Never follow a path supplied by a transcript or scan unrelated projects.
    let project: String = meta
        .cwd
        .encode_utf16()
        .map(|c| {
            if c < 128 && (c as u8).is_ascii_alphanumeric() {
                c as u8 as char
            } else {
                '-'
            }
        })
        .collect();
    let projects = root.join("projects");
    let dir = projects.join(&project);
    if project.is_empty()
        || !fs::symlink_metadata(&projects).ok()?.is_dir()
        || !fs::symlink_metadata(&dir).ok()?.is_dir()
    {
        return None;
    }
    let path = dir.join(format!("{}.jsonl", meta.session_id));
    chat::jsonl(&path, false).ok().map(|(_, tail)| tail)
}

fn pending_prompt(root: &Path, meta: &Meta, since: i64) -> Prompt {
    let Some(tail) = transcript_tail(root, meta) else {
        return Prompt::Missing;
    };
    let mut resolved = HashSet::new();
    for record in chat::records(&tail) {
        let Ok(entry) = record else {
            // A partial append may be the answer. Check it on the next poll.
            return Prompt::Closed;
        };
        if entry["isSidechain"] == true
            || entry["sessionId"]
                .as_str()
                .is_some_and(|id| id != meta.session_id)
        {
            continue;
        }
        if crate::sources::time(&entry["timestamp"]).is_some_and(|t| t < since) {
            break;
        }
        let message = &entry["message"];
        let blocks = message["content"].as_array().into_iter().flatten();
        match entry["type"].as_str() {
            Some("user") => {
                let mut is_result = false;
                for block in blocks.filter(|b| b["type"] == "tool_result") {
                    if let Some(id) = block["tool_use_id"].as_str().filter(|id| valid_id(id)) {
                        resolved.insert(id.to_owned());
                        is_result = true;
                    }
                }
                if !is_result {
                    break;
                }
            }
            Some("assistant") => {
                let mut other_tool = false;
                for block in blocks.filter(|b| b["type"] == "tool_use") {
                    let Some(id) = block["id"].as_str().filter(|id| valid_id(id)) else {
                        return Prompt::Closed;
                    };
                    if block["name"] != "AskUserQuestion" {
                        other_tool |= !resolved.contains(id);
                        continue;
                    }
                    if resolved.contains(id)
                        || block["input"]["isSecret"] == true
                        || block["input"]["is_secret"] == true
                        || block["input"]["answers"]
                            .as_object()
                            .is_some_and(|a| !a.is_empty())
                    {
                        return Prompt::Closed;
                    }
                    let Some(questions) = block["input"]["questions"].as_array() else {
                        return Prompt::Closed;
                    };
                    if questions.len() > 4 {
                        return Prompt::Closed;
                    }
                    return match questions
                        .iter()
                        .map(|q| Question::from_prompt(q, "question"))
                        .collect::<Option<Vec<_>>>()
                    {
                        Some(q) if !q.is_empty() => Prompt::Open(q),
                        _ => Prompt::Closed,
                    };
                }
                if other_tool {
                    return Prompt::Closed;
                }
                // Never look past a newer assistant message for an old call.
                break;
            }
            _ => {}
        }
    }
    Prompt::Missing
}

fn to_session(
    root: &Path,
    default: &Path,
    meta: Meta,
    process_start: &str,
    now: i64,
) -> Option<Session> {
    if let Some(expected) = &meta.proc_start
        && expected
            .split_whitespace()
            .ne(process_start.split_whitespace())
    {
        return None;
    }
    let valid = |t: &i64| valid_time(*t, now);
    if !valid(&meta.started_at) || !is_id(&meta.session_id) {
        return None;
    }
    let times = [meta.updated_at, meta.status_updated_at, meta.prompted_at];
    let latest = times.into_iter().flatten().filter(valid).max();
    // A new prompt starts work in the same session. Status transitions,
    // including a tool waiting for input, do not restart its timer.
    let started = meta
        .prompted_at
        .filter(valid)
        .unwrap_or(meta.started_at)
        .max(meta.started_at);
    let project = project_name(&meta.cwd);
    let title = meta
        .name
        .as_deref()
        .filter(|_| meta.name_source.as_deref() == Some("auto"))
        .and_then(safe_title)
        .map_or_else(|| project.clone(), str::to_owned);
    // 상태 시각이 오래돼도 강등하지 않는다. 생존 여부는 PID 로만 판단한다.
    let mut questions = vec![];
    let mut approval = false;
    let state = match meta.status.as_deref() {
        Some("busy" | "working" | "running" | "shell") => "running",
        Some("waiting" | "blocked" | "needs_input") => {
            let marker = meta.waiting_for.as_ref().and_then(Value::as_str);
            let explicit = marker.is_some_and(|s| s.eq_ignore_ascii_case("input needed"))
                || marker == Some("AskUserQuestion")
                || (meta.status.as_deref() == Some("needs_input") && meta.waiting_for.is_none());
            if !explicit && meta.waiting_for.is_some() {
                approval = true;
                "waiting"
            } else {
                let source = if root != default
                    && shared(root, default, "projects")
                    && default.symlink_metadata().is_ok_and(|m| m.is_dir())
                {
                    default
                } else {
                    root
                };
                match pending_prompt(source, &meta, started) {
                    Prompt::Open(q) => {
                        questions = q;
                        "reply"
                    }
                    Prompt::Missing if explicit => "reply",
                    _ => "waiting",
                }
            }
        }
        Some("done" | "idle" | "completed") => "done",
        _ => "waiting",
    };
    Some(Session {
        approval,
        client: match meta.entrypoint.as_deref() {
            Some("claude-desktop" | "claude-desktop-3p" | "claude-code-desktop" | "desktop") => {
                Some("claude-app".into())
            }
            _ if root != default => Some("hosted".into()),
            Some("cli") => Some("terminal".into()),
            _ => None,
        },
        id: meta.session_id,
        provider: "claude".to_owned(),
        questions,
        title,
        project,
        state: state.to_owned(),
        session_started: meta.started_at,
        started,
        updated: latest.map_or(meta.started_at, |t| t.max(meta.started_at)),
        pid: Some(meta.pid),
    })
}

fn is_id(id: &str) -> bool {
    id.len() <= 64
        && id.starts_with(|c: char| c.is_ascii_alphanumeric())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

pub(super) fn safe_title(name: &str) -> Option<&str> {
    let name = name.trim();
    let safe = !name.is_empty()
        && name.chars().count() <= MAX_LABEL
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || " -_.,:()·…+#&'!?".contains(c))
        && name
            .split(|c: char| !c.is_alphanumeric())
            .all(|w| w.chars().count() <= MAX_WORD);
    safe.then_some(name)
}

/// 마지막 폴더 이름만 쓴다. 홈 폴더 자체는 계정명이 드러나므로 `home` 으로 바꾼다.
pub(super) fn project_name(cwd: &str) -> String {
    let path = Path::new(cwd);
    if path.parent() == Some(Path::new("/Users")) {
        return "home".to_owned();
    }
    let hidden = |c: char| {
        c.is_control()
            || matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
    };
    let raw = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    let name: String = raw
        .chars()
        .filter(|c| !hidden(*c))
        .take(MAX_LABEL)
        .collect();
    if name.trim().is_empty() {
        "unknown".to_owned()
    } else {
        name
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    use std::path::PathBuf;

    const NOW: i64 = 1_790_000_000_000;
    const HOUR: i64 = 3_600_000;

    struct Fixture(PathBuf);

    impl Fixture {
        fn new(tag: &str) -> Self {
            let name = format!(
                "stillflow-claude-{}-{tag}-{}",
                std::process::id(),
                chrono::Utc::now().timestamp_nanos_opt().unwrap()
            );
            let root = std::env::temp_dir()
                .canonicalize()
                .unwrap()
                .join(name)
                .join(".claude");
            fs::create_dir_all(root.join("sessions")).unwrap();
            Self(root)
        }
        fn put(&self, file: &str, body: &Value) {
            fs::write(self.0.join("sessions").join(file), body.to_string()).unwrap();
        }
        fn transcript(&self, records: &[&Value]) -> PathBuf {
            let dir = self.0.join("projects/-Users-someone-work-stillflow");
            fs::create_dir_all(&dir).unwrap();
            let file = dir.join("s-123.jsonl");
            let rows = records.iter().map(ToString::to_string).collect::<Vec<_>>();
            fs::write(&file, rows.join("\n") + "\n").unwrap();
            file
        }
        fn profile(&self, id: &str) -> PathBuf {
            let path = self
                .0
                .parent()
                .unwrap()
                .join(PROFILES)
                .join(id)
                .join("home");
            fs::create_dir_all(&path).unwrap();
            path
        }
        fn scan(&self, alive: &[u32]) -> Vec<Session> {
            self.report(alive).0
        }
        fn report(&self, alive: &[u32]) -> (Vec<Session>, bool) {
            scan(
                &self.0,
                &alive.iter().map(|p| (*p, String::new())).collect(),
                NOW,
            )
            .unwrap()
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(self.0.parent().unwrap());
        }
    }

    fn meta(pid: u32, id: &str, status: &str) -> Value {
        json!({"pid": pid, "sessionId": id, "cwd": "/Users/someone/work/stillflow",
            "startedAt": NOW - 9 * HOUR, "statusUpdatedAt": NOW - 5 * HOUR, "updatedAt": NOW - 1000,
            "name": "수집기 구현", "nameSource": "auto", "status": status, "kind": "interactive"})
    }

    #[test]
    fn live_pid_decides_state_even_when_status_is_old() {
        let fx = Fixture::new("state");
        for (pid, status) in [
            (101, "busy"),
            (102, "busy"),
            (103, "blocked"),
            (104, "idle"),
        ] {
            fx.put(
                &format!("{pid}.json"),
                &meta(pid, &format!("s-{pid}"), status),
            );
        }
        let mut out = fx.scan(&[101, 103, 104]);
        out.sort_by(|a, b| a.id.cmp(&b.id));
        let states: Vec<&str> = out.iter().map(|s| s.state.as_str()).collect();
        assert_eq!(states, ["running", "waiting", "done"]);
        assert_eq!((out[0].pid, out[1].pid), (Some(101), Some(103)));
        assert_eq!(
            (out[0].title.as_str(), out[0].project.as_str()),
            ("수집기 구현", "stillflow")
        );
    }

    #[test]
    fn new_prompt_changes_elapsed_work_but_keeps_the_session_start() {
        let fx = Fixture::new("prompt-time");
        let mut older = meta(101, "first", "busy");
        let mut newer = meta(102, "second", "busy");
        newer["startedAt"] = json!(NOW - 4 * HOUR);
        fx.put("102.json", &newer);
        for (status, prompt) in [
            ("busy", NOW - 8 * HOUR),
            ("idle", NOW - 8 * HOUR),
            ("busy", NOW - 2000),
            ("needs_input", NOW - 2000),
        ] {
            older["status"] = json!(status);
            older["promptedAt"] = json!(prompt);
            older["statusUpdatedAt"] = json!(NOW - 100);
            fx.put("101.json", &older);
            let mut rows = fx.scan(&[101, 102]);
            rows.sort_by_key(|r| r.session_started);
            assert_eq!(rows[0].id, "first");
            assert_eq!(rows[0].session_started, NOW - 9 * HOUR);
            assert_eq!(rows[0].started, prompt);
            assert_eq!(rows[1].started, NOW - 4 * HOUR);
        }
    }

    #[test]
    fn invalid_prompt_times_cannot_hide_a_question_or_change_pid_precedence() {
        let fx = Fixture::new("invalid-prompt");
        let mut data = meta(123, "s-123", "waiting");
        let mut event = ask();
        event["timestamp"] = json!(NOW - 500);
        fx.transcript(&[&event]);
        for invalid in [i64::MIN, NOW - 10 * HOUR, NOW + HOUR, i64::MAX] {
            data["promptedAt"] = json!(invalid);
            fx.put("123.json", &data);
            let rows = fx.scan(&[123]);
            assert_eq!(rows[0].started, NOW - 9 * HOUR);
            assert_eq!(rows[0].questions.len(), 2);
        }
        data["promptedAt"] = json!(NOW - 2000);
        fx.put("123.json", &data);
        let mut resumed = meta(124, "s-123", "busy");
        resumed["startedAt"] = json!(NOW - HOUR);
        fx.put("124.json", &resumed);
        // Equal updates still prefer the newer registered process, even when
        // the old process has a later prompt.
        let rows = fx.scan(&[123, 124]);
        assert_eq!(rows[0].pid, Some(124));
        assert_eq!(rows[0].started, NOW - HOUR);
    }

    #[test]
    fn app_and_cli_recognize_explicit_input_without_guessing_from_prose() {
        let fx = Fixture::new("clients");
        for (origin, client) in [("claude-desktop", "claude-app"), ("cli", "terminal")] {
            for (status, marker, state, approval) in [
                ("busy", "", "running", false),
                ("shell", "", "running", false),
                ("needs_input", "", "reply", false),
                ("waiting", "Input needed", "reply", false),
                ("blocked", "input needed", "reply", false),
                ("blocked", "Permission required", "waiting", true),
                ("needs_input", "permission prompt", "waiting", true),
                ("waiting", "続行しますか？", "waiting", true),
                ("waiting", "Input needed for permission", "waiting", true),
            ] {
                let mut raw = meta(123, "s-123", status);
                raw["entrypoint"] = json!(origin);
                if !marker.is_empty() {
                    raw["waitingFor"] = json!(marker);
                }
                let row = to_session(&fx.0, &fx.0, serde_json::from_value(raw).unwrap(), "", NOW)
                    .unwrap();
                assert_eq!(row.client.as_deref(), Some(client));
                assert_eq!(row.state, state);
                assert_eq!(row.approval, approval);
                assert!(row.questions.is_empty());
            }
        }
    }

    fn ask() -> Value {
        json!({"type":"assistant","sessionId":"s-123","message":{"role":"assistant","content":[
            {"type":"text","text":"private assistant text"},
            {"type":"tool_use","id":"toolu_1","name":"AskUserQuestion","input":{"questions":[
                {"question":"어떤 레이아웃을 쓸까요?", "options":[{"label":"그리드","description":"private"}, {"label":"목록"}]},
                {"question":"배포할까요?", "options":[{"label":"예"}, {"label":"아니요"}]}
            ]}}
        ]}})
    }

    #[test]
    fn live_prompt_and_choices_only_until_matching_result() {
        let fx = Fixture::new("open");
        let mut data = meta(123, "s-123", "waiting");
        data["waitingFor"] = json!("input needed");
        fx.put("123.json", &data);
        let result = |id: &str| {
            json!({"type":"user","message":{"content":[
                {"type":"tool_result","tool_use_id":id,"content":"private reply"}
            ]}})
        };
        fx.transcript(&[&ask(), &result("other"), &json!({"type":"progress"})]);
        let out = fx.scan(&[123]);
        assert_eq!(out[0].state, "reply");
        let q = &out[0].questions;
        assert_eq!(q.len(), 2);
        assert_eq!(q[0].title, "어떤 레이아웃을 쓸까요?");
        assert_eq!(q[0].options, ["그리드", "목록"]);
        assert!(!serde_json::to_string(q).unwrap().contains("private"));
        fx.transcript(&[&ask(), &result("toolu_1")]);
        let out = fx.scan(&[123]);
        assert_eq!(out[0].state, "waiting");
        assert!(out[0].questions.is_empty());
    }

    #[test]
    fn ignore_idle_permission_prose_other_tools_and_old_or_hidden_questions() {
        let fx = Fixture::new("closed");
        fx.transcript(&[&ask()]);
        for (status, marker) in [
            ("idle", "input needed"),
            ("busy", "input needed"),
            ("waiting", "permission prompt"),
            ("waiting", "sandbox request"),
            ("blocked", "dialog open"),
        ] {
            let mut data = meta(123, "s-123", status);
            data["waitingFor"] = json!(marker);
            fx.put("123.json", &data);
            let out = fx.scan(&[123]);
            assert_ne!(out[0].state, "reply");
            assert!(out[0].questions.is_empty());
        }
        fx.put("123.json", &meta(123, "s-123", "waiting"));
        let mut other = ask();
        other["message"]["content"][1]["name"] = json!("Bash");
        let mut answered = ask();
        answered["message"]["content"][1]["input"]["answers"] = json!({"title":"private"});
        let mut secret = ask();
        secret["message"]["content"][1]["input"]["questions"][0]["isSecret"] = json!(true);
        let mut old = ask();
        old["timestamp"] = json!(NOW - 10 * HOUR);
        let mut wrong = ask();
        wrong["sessionId"] = json!("other");
        for event in [
            other,
            answered,
            secret,
            old,
            wrong,
            json!({"type":"assistant","message":{"content":[{"type":"text","text":"AskUserQuestion?"}]}}),
        ] {
            fx.transcript(&[&event]);
            let out = fx.scan(&[123]);
            assert_eq!(out[0].state, "waiting");
            assert!(out[0].questions.is_empty());
        }
        let file = fx.transcript(&[&ask()]);
        let real = fx.0.join("foreign.jsonl");
        fs::rename(&file, &real).unwrap();
        std::os::unix::fs::symlink(real, file).unwrap();
        assert!(fx.scan(&[123])[0].questions.is_empty());
    }

    #[test]
    fn reused_pid_is_not_a_session() {
        let fx = Fixture::new("reused");
        let mut data = meta(101, "s-101", "busy");
        data["procStart"] = json!("Wed Dec 23 23:48:15 2026");
        fx.put("101.json", &data);
        assert!(fx.scan(&[101]).is_empty());
    }

    #[test]
    fn duplicate_id_keeps_live_session() {
        let fx = Fixture::new("dedupe");
        fx.put("201.json", &meta(201, "same", "busy"));
        let mut live = meta(202, "same", "busy");
        live["updatedAt"] = json!(NOW - 2 * HOUR);
        fx.put("202.json", &live);
        let out = fx.scan(&[202]);
        assert_eq!((out.len(), out[0].pid), (1, Some(202)));
    }

    #[test]
    fn profile_only_live_pid_and_local_transcript_work_without_default_directory() {
        let fx = Fixture::new("profile");
        fs::remove_dir_all(&fx.0).unwrap();
        let root = fx.profile("account-1");
        fs::write(
            root.parent().unwrap().parent().unwrap().join("selected"),
            "unrelated",
        )
        .unwrap();
        let sessions = root.join("sessions");
        fs::create_dir(&sessions).unwrap();
        let mut data = meta(123, "s-123", "waiting");
        data["entrypoint"] = json!("cli");
        data["waitingFor"] = json!("input needed");
        fs::write(sessions.join("123.json"), data.to_string()).unwrap();
        fs::write(sessions.join("999.json"), "broken").unwrap();
        let project = root.join("projects/-Users-someone-work-stillflow");
        fs::create_dir_all(&project).unwrap();
        fs::write(project.join("s-123.jsonl"), ask().to_string()).unwrap();
        let (rows, partial) = fx.report(&[123, 321]);
        assert!(!partial && rows.len() == 1);
        assert_eq!(rows[0].client.as_deref(), Some("hosted"));
        assert_eq!(rows[0].state, "reply");
        assert_eq!(rows[0].questions.len(), 2);
        data["entrypoint"] = json!("claude-desktop");
        fs::write(sessions.join("123.json"), data.to_string()).unwrap();
        let (rows, partial) = fx.report(&[123, 999]);
        assert!(partial && rows.len() == 1);
        assert_eq!(rows[0].client.as_deref(), Some("claude-app"));
    }

    #[test]
    fn newest_registration_wins_across_profiles_and_known_shared_directories() {
        use std::os::unix::fs::symlink;
        let fx = Fixture::new("shared");
        fx.put("121.json", &meta(121, "s-123", "busy"));
        fx.transcript(&[&ask()]);
        symlink(fx.0.join("sessions"), fx.profile("linked").join("sessions")).unwrap();
        let profile = fx.profile("active");
        fs::create_dir(profile.join("sessions")).unwrap();
        let mut data = meta(123, "s-123", "waiting");
        data["updatedAt"] = json!(NOW - 10);
        data["entrypoint"] = json!("cli");
        fs::write(profile.join("sessions/123.json"), data.to_string()).unwrap();
        for target in [
            fx.0.join("projects"),
            PathBuf::from("../../../../../../.claude/projects"),
        ] {
            symlink(target, profile.join("projects")).unwrap();
            let (rows, partial) = fx.report(&[121, 123]);
            assert!(!partial && rows.len() == 1);
            assert_eq!(rows[0].pid, Some(123));
            assert_eq!(rows[0].client.as_deref(), Some("hosted"));
            assert_eq!(rows[0].questions[0].options, ["그리드", "목록"]);
            fs::remove_file(profile.join("projects")).unwrap();
        }
        let mut newer = meta(121, "s-123", "idle");
        newer["updatedAt"] = json!(NOW);
        fx.put("121.json", &newer);
        let rows = fx.scan(&[121, 123]);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].state, "done");
        assert!(rows[0].questions.is_empty());
    }

    #[test]
    fn unrelated_profile_links_and_invalid_ids_never_expose_a_session_or_shared_prompt() {
        use std::os::unix::fs::symlink;
        let fx = Fixture::new("links");
        let foreign = fx.0.parent().unwrap().join("foreign");
        fs::create_dir_all(foreign.join("home/sessions")).unwrap();
        fs::write(
            foreign.join("home/sessions/121.json"),
            meta(121, "other", "busy").to_string(),
        )
        .unwrap();
        let profile = fx.profile("active");
        let base = profile.parent().unwrap().parent().unwrap();
        symlink(&foreign, base.join("alias")).unwrap();
        symlink(
            foreign.join("home/sessions"),
            fx.profile("wrong").join("sessions"),
        )
        .unwrap();
        fs::create_dir(fx.profile("bad.name").join("sessions")).unwrap();
        fs::write(
            base.join("bad.name/home/sessions/121.json"),
            meta(121, "bad", "busy").to_string(),
        )
        .unwrap();
        fs::create_dir(profile.join("sessions")).unwrap();
        fs::write(
            profile.join("sessions/123.json"),
            meta(123, "s-123", "waiting").to_string(),
        )
        .unwrap();
        fx.transcript(&[&ask()]);
        // An arbitrary projects link must not even unlock a same-id default transcript.
        symlink(&foreign, profile.join("projects")).unwrap();
        let (rows, partial) = fx.report(&[121, 123]);
        assert!(partial && rows.len() == 1);
        assert_eq!(rows[0].pid, Some(123));
        assert_eq!(rows[0].state, "waiting");
        assert!(rows[0].questions.is_empty());
    }

    #[test]
    fn profile_scan_is_bounded_and_does_not_descend_through_aliases() {
        let fx = Fixture::new("bounded");
        for n in 0..=MAX_PROFILES {
            fx.profile(&format!("user-{n}"));
        }
        assert!(fx.report(&[123]).1);
        let home = fx.0.parent().unwrap();
        let profile = fx.profile("user-0");
        fs::create_dir(profile.join("sessions")).unwrap();
        fs::write(
            profile.join("sessions/123.json"),
            meta(123, "s-123", "busy").to_string(),
        )
        .unwrap();
        fs::rename(home.join("Library"), home.join("foreign")).unwrap();
        std::os::unix::fs::symlink(home.join("foreign"), home.join("Library")).unwrap();
        let (rows, partial) = fx.report(&[123]);
        assert!(rows.is_empty() && partial);
    }

    #[test]
    fn sensitive_values_never_reach_output() {
        let fx = Fixture::new("privacy");
        let mut a = meta(301, "s-301", "busy");
        a["cwd"] = json!("/Users/someone");
        a["name"] = json!("someone@corp.example /Users/someone");
        a["prompt"] = json!("SECRET");
        fx.put("301.json", &a);
        let mut b = meta(302, "s-302", "busy");
        b["name"] = json!("SECRET");
        b["nameSource"] = json!("user");
        fx.put("302.json", &b);
        fx.put("303.key", &meta(303, "SECRET-key", "busy"));
        let out = fx.scan(&[301, 302, 303]);
        assert_eq!(out.len(), 2);
        for s in &out {
            let all = [&s.id, &s.provider, &s.title, &s.project, &s.state]
                .map(String::as_str)
                .join("|");
            assert!(
                !["SECRET", "someone", "/Users"]
                    .iter()
                    .any(|word| all.contains(word))
            );
        }
    }

    #[test]
    fn rejects_symlink_oversize_and_invalid_metadata() {
        let fx = Fixture::new("reject");
        let real = fx.0.join("real.json");
        fs::write(&real, meta(401, "s-401", "busy").to_string()).unwrap();
        std::os::unix::fs::symlink(&real, fx.0.join("sessions/401.json")).unwrap();
        for (pid, key, value) in [
            (402, "padding", json!("x".repeat(70_000))),
            (403, "startedAt", json!(NOW + HOUR)),
            (404, "sessionId", json!("../bad id")),
            (405, "pid", json!(1405)),
            (406, "updatedAt", json!(NOW + HOUR)), // 미래 갱신 시각만 버리고 세션은 유지
        ] {
            let mut m = meta(pid, &format!("s-{pid}"), "busy");
            m[key] = value;
            fx.put(&format!("{pid}.json"), &m);
        }
        let (out, partial) = fx.report(&[401, 402, 403, 404, 405, 406, 1405]);
        assert!(partial);
        assert_eq!(
            (out.len(), out[0].id.as_str(), out[0].updated),
            (1, "s-406", NOW - 5 * HOUR)
        );
    }
}
