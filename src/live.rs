//! Passive, local session feed. Only enabled providers reach a reader.
mod chat;
mod claude;
mod codex;
mod gemini;
mod grok;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs, io,
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Options {
    claude: bool,
    codex: bool,
    gemini: bool,
    grok: bool,
    #[serde(default)]
    cursors: Vec<codex::Cursor>,
}

#[derive(Serialize, Default)]
pub(crate) struct Reading {
    pulse: Pulse,
    cursors: Vec<codex::Cursor>,
    // Ephemeral identities for native focus only. Never part of the WebKit pulse.
    #[serde(rename = "claudeOwners", skip_serializing_if = "HashMap::is_empty")]
    claude_owners: HashMap<String, Owner>,
}

#[derive(Serialize)]
struct Owner {
    pid: u32,
    birth: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Pulse {
    checked: i64,
    rows: Vec<LiveRow>,
    unavailable: Vec<String>,
    partial_sources: Vec<String>,
}

#[derive(Serialize)]
struct LiveRow {
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    approval: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    client: Option<String>,
    id: String,
    title: String,
    project: String,
    sources: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    questions: Vec<codex::Question>,
    state: String,
    #[serde(rename = "sessionStarted")]
    session_started: Option<i64>,
    started: Option<i64>,
    updated: i64,
}
struct Session {
    approval: bool,
    client: Option<String>,
    id: String,
    provider: String,
    questions: Vec<codex::Question>,
    title: String,
    project: String,
    state: String,
    session_started: i64,
    started: i64,
    updated: i64,
    pid: Option<u32>,
}
fn valid_id(v: &str) -> bool {
    !v.is_empty()
        && v.len() <= 128
        && v.bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

impl From<Session> for LiveRow {
    fn from(mut s: Session) -> Self {
        // State is authoritative. Never keep a previous question after a transition.
        if s.approval && s.state == "reply" {
            s.state = "waiting".into();
        }
        if s.state != "reply" {
            s.questions.clear();
        }
        LiveRow {
            client: s.client,
            approval: s.approval,
            id: format!("{}:{}", s.provider, s.id),
            title: s.title,
            project: s.project,
            sources: vec![s.provider],
            questions: s.questions,
            state: s.state,
            session_started: (s.session_started > 0).then_some(s.session_started),
            started: (s.started > 0).then_some(s.started),
            updated: s.updated,
        }
    }
}

// Check Claude PID and birth time without reading command arguments or environment.
fn processes() -> io::Result<HashMap<u32, String>> {
    let out = std::process::Command::new("/bin/ps")
        .env("TZ", "UTC")
        .env("LC_ALL", "C")
        .args(["-axww", "-o", "pid=,lstart=,comm="])
        .output()?;
    if !out.status.success() {
        return Err(io::Error::other("process list unavailable"));
    }
    Ok(claude_processes(&String::from_utf8_lossy(&out.stdout)))
}
fn claude_processes(output: &str) -> HashMap<u32, String> {
    output
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let pid = fields.next()?.parse::<u32>().ok()?;
            let date = fields.by_ref().take(5).collect::<Vec<_>>().join(" ");
            let cmd = fields.collect::<Vec<_>>().join(" ");
            (Path::new(&cmd).file_name()? == "claude").then_some((pid, date))
        })
        .collect()
}

type Scan = io::Result<(Vec<Session>, bool)>;

impl Pulse {
    fn read(&mut self, home: &Path, name: &str, scan: impl FnOnce(&Path, i64) -> Scan) {
        let root = home.join(format!(".{name}"));
        // A missing default directory can still have a live per-profile session.
        let result = match fs::symlink_metadata(&root) {
            Ok(meta) if !meta.is_dir() => Err(io::ErrorKind::InvalidInput.into()),
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => scan(&root, self.checked),
        };
        match result {
            // No previous sessions is normal, including before the first launch of a CLI.
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(_) => self.unavailable.push(name.to_string()),
            Ok((sessions, partial)) => {
                if partial {
                    self.partial_sources.push(name.to_string());
                }
                self.rows.extend(
                    sessions
                        .into_iter()
                        .filter(|s| s.provider == name && valid_id(&s.id))
                        .map(LiveRow::from),
                );
            }
        }
    }
}

pub(super) fn collect(o: Options) -> io::Result<Reading> {
    let home = PathBuf::from(std::env::var_os("HOME").ok_or(io::ErrorKind::NotFound)?);
    Ok(read(&home, o, Utc::now().timestamp_millis(), processes))
}

fn read(
    home: &Path,
    o: Options,
    now: i64,
    processes: impl FnOnce() -> io::Result<HashMap<u32, String>>,
) -> Reading {
    let mut reading = Reading::default();
    let pulse = &mut reading.pulse;
    pulse.checked = now;
    if o.claude {
        pulse.read(home, "claude", |root, now| {
            let running = processes()?;
            let (sessions, partial) = claude::scan(root, &running, now)?;
            for session in &sessions {
                if let Some(pid) = session.pid
                    && let Some(birth) = running.get(&pid)
                {
                    reading.claude_owners.insert(
                        session.id.clone(),
                        Owner {
                            pid,
                            birth: birth.clone(),
                        },
                    );
                }
            }
            Ok((sessions, partial))
        });
    }
    if o.codex {
        pulse.read(home, "codex", |root, now| {
            let (sessions, next, coverage) = codex::scan(root, o.cursors, now)?;
            reading.cursors = next;
            Ok((sessions, coverage.partial()))
        });
    }
    if o.gemini {
        pulse.read(home, "gemini", gemini::scan);
    }
    if o.grok {
        pulse.read(home, "grok", grok::scan);
    }
    // When more than one record names a session, only its newest state counts.
    pulse.rows.sort_by_key(|r| std::cmp::Reverse(r.updated));
    let mut seen = HashSet::new();
    pulse.rows.retain(|r| seen.insert(r.id.clone()));
    reading
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn disabled_sources_are_never_read_or_retained() {
        let home = std::env::temp_dir().join(format!(
            "sf-home-{}-{}",
            std::process::id(),
            Utc::now().timestamp_micros()
        ));
        fs::create_dir(&home).unwrap();
        for name in ["claude", "codex", "gemini", "grok"] {
            std::os::unix::fs::symlink(&home, home.join(format!(".{name}"))).unwrap();
        }
        let options = serde_json::from_value(json!({
            "claude":false,"codex":false,"gemini":true,"grok":false
        }))
        .unwrap();
        let reading = read(&home, options, 10, || panic!("Claude is disabled"));
        fs::remove_dir_all(home).unwrap();
        assert_eq!(reading.pulse.unavailable, ["gemini"]);
        assert!(reading.pulse.rows.is_empty());
        assert!(reading.cursors.is_empty());
    }

    #[test]
    fn four_sources_same_id_pending_then_resolved_without_caching_answers() {
        let f = chat::Fixture::new();
        let now = f.now;
        let providers = json!({"claude":true,"codex":true,"gemini":true,"grok":true});
        let processes = || Ok(HashMap::from([(109, "started".to_owned())]));
        let ask = json!({"questions":[{"question":"Which layout?","options":[{"label":"List"},{"label":"Grid"}]}]});
        let mut claude = json!({"pid":109,"sessionId":"abc","cwd":"/shop","procStart":"started","startedAt":now-5000,"status":"waiting","entrypoint":"cli","waitingFor":"input needed"});
        f.write(".claude/sessions/109.json", &claude);
        f.write(".claude/projects/-shop/abc.jsonl",json!({"type":"assistant","timestamp":now,"message":{"content":[{"type":"tool_use","name":"AskUserQuestion","id":"tool1","input":ask}]}}));

        let codex = ".codex/sessions/2026/11/20/rollout-test-abc.jsonl";
        let meta =
            json!({"type":"session_meta","payload":{"id":"abc","source":"desktop","cwd":"/shop"}});
        let prompt = json!({"type":"response_item","timestamp":now,"payload":{"type":"function_call","name":"request_user_input","call_id":"tool1","arguments":ask.to_string()}});
        let log = format!("{meta}\n{prompt}\n");
        f.write(codex, &log);

        let gemini = ".gemini/tmp/shop/chats/session-abc.jsonl";
        let head = json!({"sessionId":"abc","startTime":now-5000});
        let msg = json!({"type":"gemini","timestamp":now,"toolCalls":[{"id":"tool1","name":"ask_user","args":ask,"status":"scheduled"}]});
        f.write(gemini, format!("{head}\n{msg}\n"));

        f.write(
            ".grok/sessions/shop/abc/summary.json",
            json!({"info":{"id":"abc","cwd":"/shop"}}),
        );
        let grok = ".grok/sessions/shop/abc/updates.jsonl";
        let event = json!({"method":"session/update","timestamp":now/1000,"params":{"sessionId":"abc","update":{"sessionUpdate":"tool_call","toolCallId":"tool1","title":"AskUserQuestion","rawInput":ask}}});
        f.write(grok, &event);

        let first = read(
            &f.root,
            serde_json::from_value(providers.clone()).unwrap(),
            now,
            processes,
        );
        assert_eq!(first.pulse.rows.len(), 4);
        let owner = &first.claude_owners["abc"];
        assert_eq!((owner.pid, owner.birth.as_str()), (109, "started"));
        assert!(!json!(first.pulse).to_string().contains("birth"));
        for row in &first.pulse.rows {
            assert_eq!(row.state, "reply", "{}", row.id);
            assert_eq!(row.questions[0].title, "Which layout?");
            assert_eq!(row.questions[0].options, ["List", "Grid"]);
        }
        let mut request = providers;
        request["cursors"] = json!(first.cursors);
        claude["status"] = json!("busy");
        f.write(".claude/sessions/109.json", claude);
        let output = json!({"type":"response_item","payload":{"type":"function_call_output","call_id":"tool1","output":"private-answer"}});
        f.write(codex, format!("{log}{output}\n"));
        let end = json!({"type":"gemini","timestamp":now,"content":"private-answer"});
        f.write(gemini, format!("{head}\n{msg}\n{end}\n"));
        let complete = json!({"method":"_x.ai/session/update","timestamp":now/1000,"params":{"sessionId":"abc","update":{"sessionUpdate":"turn_completed"}}});
        f.write(grok, format!("{event}\n{complete}\n"));
        let second = read(
            &f.root,
            serde_json::from_value(request).unwrap(),
            now + 2000,
            processes,
        );
        assert_eq!(second.pulse.rows.len(), 4);
        let json = serde_json::to_string(&second).unwrap();
        assert!(!json.contains("Which layout") && !json.contains("private-answer"));
        assert!(
            second
                .pulse
                .rows
                .iter()
                .all(|row| row.state != "reply" && row.questions.is_empty())
        );
    }

    #[test]
    fn approvals_and_old_questions_do_not_make_knots() {
        for (state, approval) in [
            ("reply", true),
            ("waiting", false),
            ("done", false),
            ("issue", false),
            ("running", false),
        ] {
            let row = LiveRow::from(Session {
                state: state.into(),
                approval,
                client: None,
                id: "test-id".into(),
                provider: "codex".into(),
                title: "title".into(),
                project: String::new(),
                session_started: 0,
                started: 0,
                updated: 10,
                pid: None,
                questions: vec![codex::Question {
                    title: "stale".to_string(),
                    options: vec![],
                    recommended: vec![],
                }],
            });
            assert_ne!(row.state, "reply");
            assert!(row.questions.is_empty());
        }
    }

    #[test]
    fn only_exact_claude_processes_match() {
        let procs = claude_processes(
            "  100 Tue Dec  1 11:00:00 2026 /Some Path/claude\n101 Tue Dec 1 11:00:00 2026 /bin/another-claude",
        );
        assert_eq!(
            procs,
            HashMap::from([(100, "Tue Dec 1 11:00:00 2026".to_string())])
        );
    }
}
