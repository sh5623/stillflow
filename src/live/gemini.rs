//! Gemini CLI stores full messages, then appends replacements with the same
//! message ID as tools finish. Only the latest snapshot can ask for input.
use super::{Session, chat, claude::safe_title, valid_id};
use crate::sources::time;
use serde_json::Value;
use std::{io, path::Path};

pub(super) fn scan(root: &Path, now: i64) -> io::Result<(Vec<Session>, bool)> {
    chat::scan(root, now, chat::Layout::Gemini, read)
}

fn latest(path: &Path) -> io::Result<(Value, Value)> {
    if path.extension().is_some_and(|ext| ext == "json") {
        let mut meta = chat::json(path, 2 * 1024 * 1024)?;
        let message = meta
            .get_mut("messages")
            .and_then(Value::as_array_mut)
            .and_then(Vec::pop)
            .unwrap_or_default();
        return Ok((meta, message));
    }
    let (mut meta, buf) = chat::jsonl(path, true)?;
    let mut summary = None;
    for line in chat::records(&buf) {
        let mut record = line?;
        if let Some(update) = record.get_mut("$set") {
            if !update.is_object() {
                return Err(io::ErrorKind::InvalidData.into());
            }
            if summary.is_none() {
                summary = update.get("summary").cloned();
            }
            if let Some(messages) = update.get_mut("messages").and_then(Value::as_array_mut) {
                return Ok((meta, messages.pop().unwrap_or_default()));
            }
            continue;
        }
        // Rewinds and history patches invalidate earlier pending states.
        if let Some(summary) = summary
            && meta.is_object()
        {
            meta["summary"] = summary;
        }
        return Ok((meta, record));
    }
    Ok((meta, Value::Null))
}

fn read(path: &Path, now: i64) -> io::Result<Option<Session>> {
    let (meta, msg) = latest(path)?;
    let Some(id) = meta["sessionId"].as_str().filter(|s| valid_id(s)) else {
        return Ok(None);
    };
    if meta["kind"] == "subagent" {
        return Ok(None);
    }
    let Some(at) = time(&msg["timestamp"]) else {
        return Ok(None);
    };
    let project = path
        .parent()
        .and_then(Path::parent)
        .and_then(Path::file_name)
        .and_then(|n| n.to_str())
        .and_then(safe_title)
        .unwrap_or("Gemini");
    let mut row = Session {
        id: id.into(),
        provider: "gemini".into(),
        project: project.into(),
        title: meta["summary"]
            .as_str()
            .and_then(safe_title)
            .unwrap_or(project)
            .into(),
        client: Some("terminal".into()),
        pid: None,
        started: time(&meta["startTime"]).filter(|t| *t <= at).unwrap_or(at),
        updated: at,
        state: "running".into(),
        approval: false,
        questions: vec![],
    };
    match msg["type"].as_str() {
        Some("user") => {}
        Some("error") => row.state = "issue".into(),
        Some("gemini") => {
            let calls = msg["toolCalls"]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_default();
            if calls.is_empty() {
                row.state = "done".into();
            }
            for call in calls {
                let called = time(&call["timestamp"]).unwrap_or(at);
                row.updated = row.updated.max(called);
                // GeminiChat writes 'scheduled' before executing ask_user.
                // Other tools can require permission, never a question knot.
                let status = call["status"].as_str();
                if call["name"] == "ask_user" {
                    if matches!(status, Some("scheduled" | "awaiting_approval"))
                        && call["id"].as_str().is_some_and(|id| !id.is_empty())
                        && call["result"].is_null()
                        && call["resultDisplay"].is_null()
                    {
                        let questions = chat::questions(&call["args"]);
                        if chat::fresh_question(called, now) {
                            row.questions.extend(questions);
                        } else if !questions.is_empty() {
                            row.state = "unconfirmed".into();
                        }
                    }
                } else if status == Some("awaiting_approval") {
                    row.approval = true;
                }
            }
            if !row.questions.is_empty() {
                row.state = "reply".into();
                row.approval = false;
            } else if row.approval && row.state != "unconfirmed" {
                row.state = "waiting".into();
            }
        }
        Some("info" | "warning") => row.state = "waiting".into(),
        _ => return Ok(None),
    }
    Ok(Some(row))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const LOG: &str = "tmp/shop/chats/session-2026-11-20T01-10-12345678.jsonl";

    fn question(now: i64) -> Value {
        json!({
            "id":"m1","type":"gemini","timestamp":now,"content":"not a title",
            "toolCalls":[{
                "id":"tool-1","name":"ask_user","status":"scheduled","timestamp":now,
                "args":{"questions":[{"type":"choice","question":"Which view?",
                    "options":[{"label":"List","description":"private"},{"label":"Grid"}]}]}
            }]
        })
    }

    #[test]
    fn scheduled_question_survives_long_history_and_clears_on_replacement() {
        let f = chat::Fixture::new();
        let at = chrono::DateTime::from_timestamp_millis(f.now)
            .unwrap()
            .to_rfc3339();
        let meta = json!({"sessionId":"gem-1","startTime":at,"kind":"main"});
        let prev = json!({"type":"user","timestamp":at,"content":"x".repeat(400_000)});
        let mut ask = question(f.now);
        let log = format!("{meta}\n{prev}\n{ask}\n");
        f.write(LOG, &log);
        let (rows, limited) = scan(&f.root, f.now).unwrap();
        assert!(!limited);
        let row = &rows[0];
        assert_eq!(row.state, "reply");
        assert_eq!(row.title, "shop");
        assert_eq!(row.questions[0].title, "Which view?");
        assert_eq!(row.questions[0].options, ["List", "Grid"]);
        assert!(
            !serde_json::to_string(&row.questions)
                .unwrap()
                .contains("private")
        );
        // Never fall back to an old question during a torn replacement.
        f.write(LOG, format!("{log}{{"));
        let (rows, limited) = scan(&f.root, f.now).unwrap();
        assert!(rows.is_empty() && limited);
        ask["toolCalls"][0]["status"] = json!("success");
        ask["toolCalls"][0]["result"] = json!([{"text":"private answer"}]);
        f.write(LOG, format!("{log}{ask}\n"));
        let row = scan(&f.root, f.now).unwrap().0.pop().unwrap();
        assert!(row.questions.is_empty() && row.state == "running");
        f.write(LOG, format!("{log}{}\n", json!({"$rewindTo":"m1"})));
        assert!(scan(&f.root, f.now).unwrap().0.is_empty());
    }

    #[test]
    fn legacy_history_ignores_prose_permissions_secrets_results_and_expired_calls() {
        let f = chat::Fixture::new();
        let check = |msg: Value| {
            let value = json!({"sessionId":"gem-2","messages":[msg]});
            f.write("tmp/shop/chats/session-old.json", value);
            scan(&f.root, f.now).unwrap().0.pop().unwrap()
        };
        let prose = json!({"type":"gemini","timestamp":f.now,"content":"Do you agree?"});
        assert_eq!(check(prose).state, "done");
        let ask = question(f.now);
        assert_eq!(check(ask.clone()).state, "reply");
        let mut permission = ask.clone();
        permission["toolCalls"][0]["name"] = json!("run_shell_command");
        permission["toolCalls"][0]["status"] = json!("awaiting_approval");
        let row = check(permission);
        assert!(row.state == "waiting" && row.approval && row.questions.is_empty());
        let mut secret = ask.clone();
        secret["toolCalls"][0]["args"]["questions"][0]["isSecret"] = json!(true);
        assert!(check(secret).questions.is_empty());
        let mut answered = ask;
        answered["toolCalls"][0]["result"] = json!([{"text":"answer"}]);
        assert!(check(answered).questions.is_empty());
        let old = check(question(f.now - 30 * 60_000));
        assert_eq!(old.state, "unconfirmed");
        assert!(old.questions.is_empty());
        f.write(
            LOG,
            format!(
                "{}\n{}",
                json!({"sessionId":"s"}),
                question(f.now - 7 * 3_600_000)
            ),
        );
        assert_eq!(scan(&f.root, f.now).unwrap().0.len(), 1);
    }
}
