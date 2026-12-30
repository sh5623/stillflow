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
    for line in chat::records(&buf) {
        let event = line?;
        let params = &event["params"];
        if params["sessionId"] != id {
            continue;
        }
        let update = &params["update"];
        let Some(at) = event["timestamp"]
            .as_i64()
            .and_then(|s| s.checked_mul(1000))
        else {
            return Ok(None);
        };
        match (event["method"].as_str(), update["sessionUpdate"].as_str()) {
            (Some("_x.ai/session/update"), Some("turn_completed")) => {
                if updated.is_none() {
                    updated = Some(at);
                    state = if !update["error_kind"].is_null() || update["stop_reason"] == "error" {
                        "issue"
                    } else {
                        "done"
                    };
                }
                break;
            }
            (
                Some("session/update"),
                Some("user_message_chunk" | "agent_message_chunk" | "agent_thought_chunk"),
            ) => {
                updated.get_or_insert(at);
                break;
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
    Ok(Some(Session {
        id: id.into(),
        provider: "grok".into(),
        project,
        title,
        client: Some("terminal".into()),
        pid: None,
        started: time(&meta["created_at"])
            .filter(|t| *t <= updated)
            .unwrap_or(updated),
        updated,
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
