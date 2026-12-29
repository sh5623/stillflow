//! 로컬 Claude Code 세션 메타데이터(`<root>/sessions/<pid>.json`) 읽기전용 어댑터.
//! `.key`·transcript 는 열지 않고, `Meta` 에 선언한 필드만 보관한다. 시각은 `now` 포함 epoch ms.

use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind, Read};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

use serde::Deserialize;

use super::Session;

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
    waiting_for: Option<serde_json::Value>,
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

pub(super) fn scan(
    root: &Path,
    running: &HashMap<u32, String>,
    now: i64,
) -> io::Result<Vec<Session>> {
    let dir = root.join("sessions");
    match fs::symlink_metadata(&dir) {
        Ok(meta) if meta.is_dir() => {}
        Ok(_) => {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                "sessions is not a directory",
            ));
        }
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    }
    let mut by_id: HashMap<String, Session> = HashMap::new();
    for entry in fs::read_dir(&dir)?.flatten() {
        let Some(pid) = entry.file_name().to_str().and_then(pid_from_name) else {
            continue;
        };
        if !running.contains_key(&pid) {
            continue;
        }
        let Some(session) = read_meta(&entry.path())
            .filter(|meta| meta.pid == pid)
            .and_then(|meta| to_session(meta, &running[&pid], now))
        else {
            continue;
        };
        if by_id
            .get(&session.id)
            .is_none_or(|old| rank(old) < rank(&session))
        {
            by_id.insert(session.id.clone(), session);
        }
    }
    let mut sessions: Vec<Session> = by_id.into_values().collect();
    sessions.sort_by(|a, b| b.updated.cmp(&a.updated).then_with(|| a.id.cmp(&b.id)));
    Ok(sessions)
}

/// 같은 ID 는 살아 있는 PID, 최근 갱신, 최근 시작 순으로 하나만 남긴다.
fn rank(s: &Session) -> (i64, i64, Option<u32>) {
    (s.updated, s.started, s.pid)
}

fn pid_from_name(name: &str) -> Option<u32> {
    let stem = name.strip_suffix(".json")?;
    stem.parse()
        .ok()
        .filter(|pid: &u32| *pid > 1 && pid.to_string() == stem)
}

fn read_meta(path: &Path) -> Option<Meta> {
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .ok()?;
    let info = file.metadata().ok()?;
    if !info.is_file() || info.len() > MAX_BYTES {
        return None;
    }
    let mut buf = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut buf).ok()?;
    if buf.len() as u64 > MAX_BYTES {
        None
    } else {
        serde_json::from_slice(&buf).ok()
    }
}

fn to_session(meta: Meta, process_start: &str, now: i64) -> Option<Session> {
    if let Some(expected) = &meta.proc_start
        && expected
            .split_whitespace()
            .ne(process_start.split_whitespace())
    {
        return None;
    }
    let valid = |t: &i64| (MIN_TIME..=now.saturating_add(MAX_SKEW)).contains(t);
    if !valid(&meta.started_at) || !is_id(&meta.session_id) {
        return None;
    }
    let times = [meta.updated_at, meta.status_updated_at, meta.prompted_at];
    let latest = times.into_iter().flatten().filter(valid).max();
    let project = project_name(&meta.cwd);
    let title = meta
        .name
        .as_deref()
        .filter(|_| meta.name_source.as_deref() == Some("auto"))
        .and_then(safe_title)
        .map_or_else(|| project.clone(), str::to_owned);
    // 상태 시각이 오래돼도 강등하지 않는다. 생존 여부는 PID 로만 판단한다.
    let state = match meta.status.as_deref() {
        Some("busy" | "working" | "running") => "running",
        Some("waiting" | "blocked" | "needs_input") => "reply",
        Some("done" | "idle" | "completed") => "done",
        _ => "waiting",
    };
    Some(Session {
        // Older clients identify input with an exact marker on a waiting
        // session. Never infer a question from arbitrary dialog text.
        approval: state == "reply"
            && meta.status.as_deref() != Some("needs_input")
            && !meta
                .waiting_for
                .as_ref()
                .and_then(|v| v.as_str())
                .is_some_and(|s| s.eq_ignore_ascii_case("Input needed")),
        client: match meta.entrypoint.as_deref() {
            Some("cli") => Some("terminal".into()),
            Some("claude-desktop" | "claude-code-desktop" | "desktop") => Some("claude-app".into()),
            _ => None,
        },
        id: meta.session_id,
        provider: "claude".to_owned(),
        questions: vec![],
        title,
        project,
        state: state.to_owned(),
        started: meta.started_at,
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
            let root = std::env::temp_dir().join(name);
            fs::create_dir_all(root.join("sessions")).unwrap();
            Self(root)
        }
        fn put(&self, file: &str, body: &Value) {
            fs::write(self.0.join("sessions").join(file), body.to_string()).unwrap();
        }
        fn scan(&self, alive: &[u32]) -> Vec<Session> {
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
            let _ = fs::remove_dir_all(&self.0);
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
        assert_eq!(states, ["running", "reply", "done"]);
        assert_eq!((out[0].pid, out[1].pid), (Some(101), Some(103)));
        assert_eq!(
            (out[0].title.as_str(), out[0].project.as_str()),
            ("수집기 구현", "stillflow")
        );
    }

    #[test]
    fn app_and_cli_recognize_explicit_input_without_guessing_from_prose() {
        for (origin, client) in [("claude-desktop", "claude-app"), ("cli", "terminal")] {
            for (status, marker, state, approval) in [
                ("busy", "", "running", false),
                ("needs_input", "続行しますか？", "reply", false),
                ("waiting", "Input needed", "reply", false),
                ("blocked", "Input needed", "reply", false),
                ("blocked", "Permission required", "reply", true),
                ("waiting", "続行しますか？", "reply", true),
                ("waiting", "Input needed for permission", "reply", true),
            ] {
                let mut raw = meta(123, "s-123", status);
                raw["entrypoint"] = json!(origin);
                raw["waitingFor"] = json!(marker);
                let row = to_session(serde_json::from_value(raw).unwrap(), "", NOW).unwrap();
                assert_eq!(row.client.as_deref(), Some(client));
                assert_eq!(row.state, state);
                assert_eq!(row.approval, approval);
                assert!(row.questions.is_empty());
            }
        }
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
        let out = fx.scan(&[401, 402, 403, 404, 405, 406, 1405]);
        assert_eq!(
            (out.len(), out[0].id.as_str(), out[0].updated),
            (1, "s-406", NOW - 5 * HOUR)
        );
    }
}
