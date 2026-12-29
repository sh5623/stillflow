//! What each tool is told on its command line, and how its last message is read back.
//!
//! Every option here is listed in the tool's own help. Nothing the user typed is put on the
//! command line, where other programs could read it.
use super::run::{Output, Space};
use super::{Failure, Mode, Provider, Request};
use std::ffi::OsString;
use std::fs;
use std::io::{Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

pub(super) const SCHEMA: &str = r#"{"type":"object","properties":{"text":{"type":"string"},"candidate":{"type":"string"}},"required":["text","candidate"],"additionalProperties":false}"#;
const LEARNING: &str = r#"{"type":"object","properties":{"kind":{"type":"string","enum":["none","suggest","interview","revise"]},"evidence":{"type":"string"},"rule":{"type":"string"},"question":{"type":"string"},"replaces":{"type":"string"}},"required":["kind","evidence","rule","question","replaces"],"additionalProperties":false}"#;
const SHAPE: &str = "schema.json";
const REPLY: &str = "reply.json";
const REPLY_MAX: u64 = 1_000_000;

// No tools, no connected servers, no project or personal instructions, no hooks, plugins or
// skills, nothing saved, and nobody to approve a request for more.
const CLAUDE: [&str; 16] = [
    "--tools",
    "",
    "--strict-mcp-config",
    "--setting-sources",
    "user",
    "--safe-mode",
    "--disable-slash-commands",
    "--no-chrome",
    "--no-session-persistence",
    "--permission-mode",
    "dontAsk",
    "--permission-prompts",
    "none",
    "--output-format",
    "json",
    "--json-schema",
];
// Commands the model starts cannot write or reach the network, the user's configuration with its
// connected servers is not loaded, and nothing is searched, remembered, delegated or saved.
const CODEX: [&str; 25] = [
    "exec",
    "--sandbox",
    "read-only",
    "--skip-git-repo-check",
    "--ephemeral",
    "--ignore-user-config",
    "--ignore-rules",
    "--web-search",
    "disabled",
    "--no-read-memories",
    "--no-subagents",
    "--disable",
    "shell_tool",
    "--disable",
    "unified_exec",
    "--disable",
    "apps",
    "--disable",
    "plugins",
    "--disable",
    "hooks",
    "--disable",
    "computer_use",
    "--color",
    "never",
];

pub(super) fn name(provider: Provider) -> &'static str {
    match provider {
        Provider::Claude => "claude",
        Provider::Codex => "codex",
    }
}

/// What the tool needs from the environment to sign in the way it always does.
pub(super) fn keys(provider: Provider) -> &'static [&'static str] {
    match provider {
        Provider::Claude => &[
            "CLAUDE_CONFIG_DIR",
            "CLAUDE_CODE_OAUTH_TOKEN",
            "ANTHROPIC_API_KEY",
            "ANTHROPIC_AUTH_TOKEN",
            "ANTHROPIC_BASE_URL",
        ],
        Provider::Codex => &["CODEX_HOME", "OPENAI_API_KEY", "OPENAI_BASE_URL"],
    }
}

/// The effort levels the installed tools offer. Both take them with the same option.
pub(super) const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

/// The arguments and the standard input for one question.
pub(super) fn call(
    request: &Request,
    system: &str,
    data: &str,
    space: &Space,
) -> Option<(Vec<OsString>, Vec<u8>)> {
    let mut args: Vec<OsString>;
    let schema = if request.mode == Mode::Learn {
        LEARNING
    } else {
        SCHEMA
    };
    let chosen = [("--model", &request.model), ("--effort", &request.effort)]
        .into_iter()
        .filter_map(|(flag, value)| Some([flag.into(), value.as_ref()?.into()]))
        .flatten();
    match request.provider {
        Provider::Claude => {
            args = ["-p", "--system-prompt", system]
                .iter()
                .chain(&CLAUDE)
                .map(OsString::from)
                .collect();
            args.push(schema.into());
            args.extend(chosen);
            Some((args, data.into()))
        }
        Provider::Codex => {
            let shape = space.run.join(SHAPE);
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&shape)
                .ok()?;
            file.write_all(schema.as_bytes()).ok()?;
            args = CODEX.iter().map(OsString::from).collect();
            args.extend(chosen);
            args.extend([
                "-C".into(),
                space.cwd.clone().into(),
                "--output-schema".into(),
                shape.into(),
                "--output-last-message".into(),
                space.run.join(REPLY).into(),
                "-".into(),
            ]);
            // This tool has no separate place for instructions: they go first, the data after.
            Some((args, format!("{system}\n\n{data}").into_bytes()))
        }
    }
}

/// The tool's last message as it wrote it.
pub(super) fn read(provider: Provider, output: &Output, space: &Space) -> Result<String, Failure> {
    let stderr = String::from_utf8_lossy(&output.stderr);
    let refused = |said: &str| {
        if denied(said) || denied(&stderr) {
            Failure::Auth
        } else {
            Failure::Failed
        }
    };
    match provider {
        Provider::Claude => {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if output.clipped {
                return Err(Failure::Failed);
            }
            let result = match serde_json::from_str::<serde_json::Value>(stdout.trim()) {
                Ok(serde_json::Value::Array(all)) => {
                    all.into_iter().rev().find(|v| v["type"] == "result")
                }
                Ok(one) if one.is_object() => Some(one),
                _ => None,
            };
            let Some(result) = result else {
                return Err(if output.success {
                    Failure::Failed
                } else {
                    refused(&stdout)
                });
            };
            let said = result["result"].as_str().unwrap_or_default();
            if !output.success
                || result["is_error"] == true
                || result["subtype"].as_str().is_some_and(|v| v != "success")
            {
                return Err(refused(said));
            }
            if result["structured_output"].is_object() {
                return Ok(result["structured_output"].to_string());
            }
            Some(said.to_owned())
                .filter(|v| !v.trim().is_empty())
                .ok_or(Failure::Failed)
        }
        Provider::Codex => {
            if !output.success {
                return Err(refused(""));
            }
            small(&space.run.join(REPLY)).ok_or(Failure::Failed)
        }
    }
}

// Only asked after a run has failed, to tell "sign in again" from every other failure.
fn denied(said: &str) -> bool {
    let said = said.to_lowercase();
    [
        "not logged in",
        "/login",
        "codex login",
        "invalid api key",
        "incorrect api key",
        "unauthorized",
        "authentication",
        "token expired",
        "token has expired",
        "sign in",
    ]
    .iter()
    .any(|mark| said.contains(mark))
}

fn small(path: &Path) -> Option<String> {
    let file = fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > REPLY_MAX {
        return None;
    }
    let mut text = String::new();
    file.take(REPLY_MAX).read_to_string(&mut text).ok()?;
    Some(text)
}
