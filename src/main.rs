mod agent;
mod knowledge;
mod live;
mod sources;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Sources {
    orca: bool,
    ledgers: bool,
    folder: Option<PathBuf>,
    #[serde(rename = "previousFolders")]
    previous_folders: Option<Vec<PathBuf>>,
    profile: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Request {
    // Checked by the agent itself, so that a request it cannot take still gets a reply.
    Agent(serde_json::Value),
    Live(live::Options),
    Snapshot(Sources),
}
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Kind {
    Job,
    Worker,
    Decision,
    Page,
    Inbox,
}
#[derive(Debug, Clone, Serialize)]
struct InterviewSlot {
    batch: i64,
    number: usize,
    total: usize,
}
#[derive(Debug, Clone, Serialize)]
struct Entry {
    #[serde(skip_serializing_if = "Option::is_none")]
    interview: Option<InterviewSlot>,
    id: String,
    kind: Kind,
    title: String,
    status: String,
    at: Option<i64>,
    info: Vec<String>,
    links: Vec<String>,
    #[serde(rename = "slackUrls", skip_serializing_if = "Option::is_none")]
    slack_urls: Option<Vec<String>>,
    #[serde(rename = "replyEvent", skip_serializing_if = "Option::is_none")]
    reply_event: Option<String>,
    // Correlates a cross-chat snapshot with a live Slack receipt. It is
    // never authorization to send an answer to either chat.
    #[serde(rename = "linkedEvent", skip_serializing_if = "Option::is_none")]
    linked_event: Option<String>,
    next: Option<i64>,
    // Optional detail. A field that is not set is left out of the output.
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    #[serde(rename = "verifiedAt", skip_serializing_if = "Option::is_none")]
    verified_at: Option<i64>,
    #[serde(rename = "appliedTo", skip_serializing_if = "Option::is_none")]
    applied_to: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    context: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    projects: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    question: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    answer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    recommended: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    options: Option<Vec<String>>,
}

#[derive(Serialize, Default)]
struct Snapshot {
    checked: i64,
    entries: Vec<Entry>,
    traces: Vec<serde_json::Value>,
    flow: Vec<()>,
    unavailable: Vec<String>,
}
fn valid_worker(id: &str) -> bool {
    id.starts_with("ctx_")
        && id.len() <= 96
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

fn bot_profile(key: Option<&str>) -> Option<(PathBuf, String)> {
    let base = PathBuf::from(std::env::var_os("HOME")?).join(".orca/bots");
    let mut profiles = std::fs::read_dir(base).ok()?.flatten().filter_map(|file| {
        if !file.file_type().ok()?.is_dir() || key.is_some_and(|v| file.file_name() != v) {
            return None;
        }
        let data = sources::read(&file.path().join("bot.json"))?;
        let id = data["id"].as_str()?.trim();
        (!id.is_empty() && !id.starts_with('-')).then(|| (file.path(), id.to_owned()))
    });
    let profile = profiles.next()?;
    profiles.next().is_none().then_some(profile)
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    if std::env::args().nth(1).as_deref() != Some("desktop") {
        return Err("Stillflow expects a desktop request".into());
    }
    let req: Request = serde_json::from_reader(std::io::stdin().lock())?;
    match req {
        Request::Agent(o) => serde_json::to_writer(std::io::stdout().lock(), &agent::run(o))?,
        Request::Live(o) => {
            serde_json::to_writer(std::io::stdout().lock(), &live::collect(o).await?)?
        }
        Request::Snapshot(o) => {
            use std::io::Write;
            let out = sources::encode(sources::snapshot(o).await)?;
            std::io::stdout().lock().write_all(&out)?
        }
    }
    Ok(())
}
