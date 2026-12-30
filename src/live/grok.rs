//! Grok Build writes ACP tool notifications to updates.jsonl. Its UI-only
//! pending_interaction signal isn't persisted. Match structured calls by ID.
use super::{
    Session, chat,
    claude::{project_name, safe_title},
    valid_id,
};
use crate::sources::time;
use serde_json::Value;
use std::{collections::HashSet, io, path::Path};

pub(super) fn scan(root: &Path, now: i64) -> io::Result<(Vec<Session>, bool)> {
    chat::scan(root, now, chat::Layout::Grok, read)
}

// The summary normally stores created_at as an RFC 3339 DateTime. The
// updates envelope uses Unix seconds. Accept numeric milliseconds too.
fn timestamp(value: &Value) -> Option<i64> {
    let at = time(value)?;
    let millis = if value.is_number() && at < 10_000_000_000 {
        at.checked_mul(1000)?
    } else {
        at
    };
    (millis >= 1_577_836_800_000).then_some(millis)
}

fn asks_user(update: &Value) -> bool {
    let tool = &update["_meta"]["x.ai/tool"];
    if !tool.is_null() {
        return tool["kind"] == "ask_user" && tool["namespace"] != "mcp";
    }
    // Older clients use the wire name on the opening call. A display
    // title like "Ask: ..." or a raw questions field alone isn't proof.
    (update["sessionUpdate"] == "tool_call_update"
        && update["rawInput"]["variant"] == "AskUserQuestion")
        || (update["sessionUpdate"] == "tool_call"
            && matches!(
                update["title"].as_str(),
                Some("AskUserQuestion" | "ask_user_question")
            ))
}

fn read(path: &Path, now: i64) -> io::Result<Option<Session>> {
    let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let meta = chat::json(&dir.join("summary.json"), 256 * 1024)?;
    let Some(id) = meta["info"]["id"].as_str().filter(|s| valid_id(s)) else {
        return Ok(None);
    };
    if dir.file_name().and_then(|s| s.to_str()) != Some(id)
        || meta["hidden"] == true
        || meta["session_kind"]
            .as_str()
            .is_some_and(|s| s.starts_with("subagent"))
    {
        return Ok(None);
    }
    let project = project_name(meta["info"]["cwd"].as_str().unwrap_or_default());
    let title = meta["generated_title"]
        .as_str()
        .and_then(safe_title)
        .filter(|_| meta["title_is_manual"] != true)
        .unwrap_or(&project)
        .to_owned();
    let (_, buf) = chat::jsonl(path, false)?;
    let mut questions = vec![];
    let mut seen = HashSet::new();
    let mut updated = None;
    let mut state = "running";
    let mut seeking_start = false;
    let mut user_run = None;
    for line in chat::records(&buf) {
        let event = match line {
            Ok(event) => event,
            Err(_) if seeking_start => break,
            Err(e) => return Err(e.into()),
        };
        let params = &event["params"];
        if params["sessionId"] != id {
            continue;
        }
        let update = &params["update"];
        let Some(at) = timestamp(&event["timestamp"]) else {
            if updated.is_some() {
                break;
            }
            return Ok(None);
        };
        match (event["method"].as_str(), update["sessionUpdate"].as_str()) {
            (Some("_x.ai/session/update"), Some("rewind_marker" | "compaction_checkpoint")) => {
                break;
            }
            (Some("_x.ai/session/update"), Some("turn_completed")) => {
                if updated.is_some() {
                    break;
                }
                updated = Some(at);
                state = if !update["error_kind"].is_null() || update["stop_reason"] == "error" {
                    "issue"
                } else {
                    "done"
                };
                seeking_start = true;
            }
            (Some("session/update"), Some("user_message_chunk")) => {
                updated.get_or_insert(at);
                seeking_start = true;
                // Attachments can split one prompt into consecutive chunks.
                // Host turns and mid-turn interjections are not new requests.
                let flags = &update["_meta"];
                if flags["hostTurn"] == true {
                    break;
                }
                if flags["interjection"] == true {
                    continue;
                }
                let index = flags["promptIndex"].as_u64();
                if user_run.is_some_and(|(previous, _)| previous != index) {
                    break;
                }
                user_run = Some((index, at));
            }
            _ if user_run.is_some() => break,
            // Once a response or completion has been observed, look back
            // only for its start. Never reopen a prior question.
            _ if seeking_start => continue,
            (Some("session/update"), Some("agent_message_chunk" | "agent_thought_chunk")) => {
                updated.get_or_insert(at);
                seeking_start = true;
            }
            (Some("session/update"), Some("tool_call" | "tool_call_update")) => {
                updated.get_or_insert(at);
                let Some(call) = update["toolCallId"]
                    .as_str()
                    .filter(|s| !s.is_empty() && s.len() <= 256)
                else {
                    continue;
                };
                // Walk newest first: a completed, failed or cancelled call
                // closes only its own prompt, even across concurrent tools.
                if !update["rawOutput"].is_null()
                    || (!update["status"].is_null()
                        && !matches!(update["status"].as_str(), Some("pending" | "in_progress")))
                {
                    seen.insert(call.to_owned());
                } else if asks_user(update)
                    && update["rawInput"].is_object()
                    && seen.insert(call.to_owned())
                {
                    let prompts = chat::questions(&update["rawInput"]);
                    if chat::fresh_question(at, now) {
                        questions.extend(prompts);
                    } else if !prompts.is_empty() {
                        state = "unconfirmed";
                    }
                }
            }
            _ => {}
        }
    }
    let Some(updated) = updated else {
        return Ok(None);
    };
    if !questions.is_empty() {
        state = "reply";
    }
    // Updates can be rounded down to the second of session creation.
    let session_started = timestamp(&meta["created_at"])
        .filter(|t| *t / 1000 <= updated / 1000)
        .unwrap_or_default();
    let started = user_run
        .map(|(_, at)| at)
        .filter(|t| *t / 1000 >= session_started / 1000 && *t <= updated)
        .map(|t| t.max(session_started))
        .unwrap_or_default();
    Ok(Some(Session {
        id: id.into(),
        provider: "grok".into(),
        project,
        title,
        client: Some("terminal".into()),
        pid: None,
        started,
        session_started,
        updated: updated.max(session_started),
        state: state.into(),
        approval: false,
        questions,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const DIR: &str = "sessions/%2Fproject%2Fshop/grok-1";

    fn scan_log(f: &chat::Fixture, events: &[Value]) -> Session {
        f.write(
            &format!("{DIR}/summary.json"),
            json!({
                "info":{"id":"grok-1","cwd":"/project/shop"},
                "session_summary":"private initial prompt","generated_title":"Product cards",
                "created_at":f.now - 100_000
            }),
        );
        let lines = events
            .iter()
            .map(ToString::to_string)
            .collect::<Vec<_>>()
            .join("\n");
        f.write(&format!("{DIR}/updates.jsonl"), lines);
        let (mut rows, limited) = scan(&f.root, f.now).unwrap();
        assert!(!limited && rows.len() == 1);
        rows.pop().unwrap()
    }

    fn event(at: i64, update: Value) -> Value {
        let method = if update["sessionUpdate"] == "turn_completed" {
            "_x.ai/session/update"
        } else {
            "session/update"
        };
        json!({"timestamp":at/1000,"method":method,"params":{"sessionId":"grok-1","update":update}})
    }

    fn ask(at: i64) -> Value {
        event(
            at,
            json!({
                "sessionUpdate":"tool_call","toolCallId":"t1","title":"AskUserQuestion",
                "status":"pending","rawInput":{"questions":[{"question":"Choose a size",
                    "options":[{"label":"Small","description":"private"},{"label":"Large"}]}]}
            }),
        )
    }

    #[test]
    fn acp_matches_question_ids_and_handles_repeated_updates() {
        let f = chat::Fixture::new();
        let mut log = vec![ask(f.now)];
        let row = scan_log(&f, &log);
        assert_eq!(row.state, "reply");
        assert_eq!((row.session_started, row.started), (f.now - 100_000, 0));
        assert_eq!(row.title, "Product cards");
        assert_eq!(row.project, "shop");
        assert_eq!(row.questions[0].options, ["Small", "Large"]);
        let mut display = log[0]["params"]["update"].clone();
        display["sessionUpdate"] = json!("tool_call_update");
        display["title"] = json!("Ask: Choose a size");
        display["_meta"] = json!({"x.ai/tool":{"kind":"ask_user","namespace":"grok_build"}});
        display["rawInput"]["variant"] = json!("AskUserQuestion");
        log.push(event(f.now, display));
        log.push(event(
            f.now,
            json!({"sessionUpdate":"tool_call_update","toolCallId":"t2","status":"completed"}),
        ));
        assert_eq!(scan_log(&f, &log).questions.len(), 1);
        for status in ["completed", "failed"] {
            log.push(event(
                f.now,
                json!({"sessionUpdate":"tool_call_update",
                "toolCallId":"t1","status":status,"rawOutput":"private answer"}),
            ));
            let row = scan_log(&f, &log);
            assert!(row.state == "running" && row.questions.is_empty());
            log.pop();
        }
        log.push(event(
            f.now,
            json!({"sessionUpdate":"turn_completed","stop_reason":"cancelled"}),
        ));
        assert_eq!(scan_log(&f, &log).state, "done");
    }

    #[test]
    fn grok_clock_accepts_summary_dates_seconds_and_milliseconds() {
        let f = chat::Fixture::new();
        let at = f.now / 1000 * 1000;
        let iso = chrono::DateTime::from_timestamp_millis(at + 384)
            .unwrap()
            .to_rfc3339();
        assert_eq!(timestamp(&json!(iso)), Some(at + 384));
        assert_eq!(timestamp(&json!(at / 1000)), Some(at));
        assert_eq!(timestamp(&json!(at)), Some(at));
        assert_eq!(timestamp(&json!(0)), None);
        let mut prompt = event(at, json!({"sessionUpdate":"user_message_chunk"}));
        prompt["timestamp"] = json!(at - 2500);
        let row = scan_log(&f, &[prompt, ask(at)]);
        assert_eq!((row.started, row.updated), (at - 2500, at));
    }

    #[test]
    fn current_turn_survives_tool_updates_and_ends_at_the_previous_turn_boundary() {
        let f = chat::Fixture::new();
        let now = f.now / 1000 * 1000;
        let prompt = |offset, meta: Value| {
            event(
                now - offset,
                json!({"sessionUpdate":"user_message_chunk","_meta":meta}),
            )
        };
        let completed = |offset| event(now - offset, json!({"sessionUpdate":"turn_completed"}));
        let mut log = vec![
            prompt(80_000, json!({"promptIndex":0})),
            completed(77_000),
            prompt(72_000, json!({"promptIndex":1})),
            prompt(60_000, json!({"promptIndex":2})),
            prompt(59_000, json!({"promptIndex":2})),
            event(now - 50_000, json!({"sessionUpdate":"agent_thought_chunk"})),
            prompt(45_000, json!({"interjection":true})),
            ask(now - 10_000),
        ];
        let row = scan_log(&f, &log);
        assert_eq!((row.started, row.updated), (now - 60_000, now - 10_000));
        assert_eq!(row.state, "reply");
        log.push(completed(5000));
        let row = scan_log(&f, &log);
        assert_eq!((row.started, row.updated), (now - 60_000, now - 5000));
        assert!(row.questions.is_empty() && row.state == "done");
        log.push(ask(now));
        assert_eq!(scan_log(&f, &log).started, 0);
        assert_eq!(
            scan_log(&f, &[prompt(4000, json!({"hostTurn":true})), ask(now)]).started,
            0
        );
    }

    #[test]
    fn permissions_untrusted_tools_user_messages_and_turn_end_never_prompt() {
        let f = chat::Fixture::new();
        let mut tool = ask(f.now);
        tool["params"]["update"]["title"] = json!("ExitPlanMode");
        assert!(scan_log(&f, &[tool.clone()]).questions.is_empty());
        tool["params"]["update"]["title"] = json!("AskUserQuestion");
        tool["params"]["update"]["_meta"] =
            json!({"x.ai/tool":{"kind":"ask_user","namespace":"mcp"}});
        assert!(scan_log(&f, &[tool]).questions.is_empty());
        let expired = ask(f.now - 31 * 60_000);
        let stale = scan_log(&f, &[expired]);
        assert_eq!(stale.state, "unconfirmed");
        assert!(stale.questions.is_empty());
        for kind in ["user_message_chunk", "agent_message_chunk"] {
            let message = event(
                f.now,
                json!({"sessionUpdate":kind,"content":{"text":"Which?"}}),
            );
            assert!(scan_log(&f, &[ask(f.now), message]).questions.is_empty());
        }
        let error = event(
            f.now,
            json!({"sessionUpdate":"turn_completed","error_kind":"sampling_error"}),
        );
        assert_eq!(scan_log(&f, &[ask(f.now), error]).state, "issue");
    }
}
