//! Stillflow-only live feed. Session records stay off the network.
mod claude;
mod codex;
use crate::sources::{array, orca, s, time};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value as V;
use std::{
    collections::{HashMap, HashSet},
    io,
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Options {
    claude: bool,
    codex: bool,
    orca: bool,
    agent: bool,
    profile: Option<String>,
    #[serde(default)]
    cursors: Vec<codex::Cursor>,
    #[serde(default)]
    cache: FeedCache,
}
#[derive(Serialize)]
pub(crate) struct Reading {
    #[serde(rename = "waitingEvents")]
    waiting_events: HashMap<String, V>,
    pulse: Pulse,
    cursors: Vec<codex::Cursor>,
    cache: FeedCache,
}

// Only the native SessionFeed retains this state. No worker responses or chat
// content are cached, and switching profiles creates a new empty feed.
#[derive(Default, Serialize, Deserialize)]
struct FeedCache {
    // Lost waits keep an identity only. No questions, titles, or terminal actions.
    #[serde(default)]
    codex_waits: HashSet<String>,
    bindings: HashMap<String, Binding>,
    open: Vec<u64>,
    history_at: i64,
    completed: Vec<LiveRow>,
}
impl FeedCache {
    fn needs_history(&self, open: &[u64], now: i64) -> bool {
        self.history_at == 0
            || !(0..30_000).contains(&(now - self.history_at))
            || self.open.iter().any(|n| !open.contains(n))
    }
}
#[derive(Serialize, Default)]
pub(crate) struct Pulse {
    checked: i64,
    rows: Vec<LiveRow>,
    unavailable: Vec<String>,
    limited: bool,
    #[serde(rename = "orcaLimited")]
    orca_limited: bool,
    #[serde(rename = "codexCoverage", skip_serializing_if = "Option::is_none")]
    codex_coverage: Option<codex::Coverage>,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
struct LiveRow {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    next: Option<i64>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    approval: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    client: Option<String>,
    id: String,
    title: String,
    project: String,
    agents: Vec<String>,
    sources: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    questions: Vec<codex::Question>,
    state: String,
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
fn provider(raw: &str) -> String {
    match raw.to_ascii_lowercase().as_str() {
        "claude" | "claude-code" => "Claude",
        "codex" => "Codex",
        "gemini" => "Gemini",
        _ => claude::safe_title(raw).unwrap_or("Orca"),
    }
    .to_string()
}
fn add_unique(values: &mut Vec<String>, value: &str) {
    if !values.iter().any(|s| s == value) {
        values.push(value.to_owned());
    }
}
fn new_row(session: Session) -> LiveRow {
    LiveRow {
        next: None,
        client: session.client,
        approval: session.approval,
        id: format!("{}:{}", session.provider, session.id),
        title: session.title,
        project: session.project,
        agents: vec![provider(&session.provider)],
        sources: vec![session.provider],
        questions: session.questions,
        state: session.state,
        started: (session.started > 0).then_some(session.started),
        updated: session.updated,
    }
}

// Verify both birth time and executable name. Never inspect command arguments or environment.
fn processes() -> io::Result<(HashMap<u32, String>, HashSet<u32>)> {
    let out = std::process::Command::new("/bin/ps")
        .env("TZ", "UTC")
        .env("LC_ALL", "C")
        .args(["-ax", "-o", "pid=,ppid=,lstart=,comm="])
        .output()?;
    if !out.status.success() {
        return Err(io::Error::other("process list unavailable"));
    }
    let mut parents = HashMap::new();
    let mut running = HashMap::new();
    let mut hosts = HashSet::new();
    for line in String::from_utf8_lossy(&out.stdout).lines() {
        let mut fields = line.split_whitespace();
        let Some(pid) = fields.next().and_then(|n| n.parse::<u32>().ok()) else {
            continue;
        };
        let Some(parent) = fields.next().and_then(|n| n.parse::<u32>().ok()) else {
            continue;
        };
        let date = fields.by_ref().take(5).collect::<Vec<_>>().join(" ");
        let cmd = fields.collect::<Vec<_>>().join(" ");
        parents.insert(pid, parent);
        match Path::new(&cmd).file_name().and_then(|s| s.to_str()) {
            Some("claude") => {
                running.insert(pid, date);
            }
            Some("orca-terminal-host") => {
                hosts.insert(pid);
            }
            _ => {}
        }
    }
    let managed = running
        .keys()
        .copied()
        .filter(|pid| {
            let mut cur = *pid;
            for _ in 0..12 {
                if hosts.contains(&cur) {
                    return true;
                }
                let Some(&parent) = parents.get(&cur) else {
                    break;
                };
                cur = parent
            }
            false
        })
        .collect();
    Ok((running, managed))
}
fn workspace(v: &V) -> String {
    let path = s(&v["worktreeId"])
        .split_once("::")
        .map(|x| x.1)
        .unwrap_or_else(|| s(&v["workspace"]));
    claude::project_name(path)
}
fn brief_name(s: &str, fallback: &str) -> String {
    claude::safe_title(s).unwrap_or(fallback).to_owned()
}
fn orca_row(item: &V, now: i64) -> Option<LiveRow> {
    let sid = s(&item["orcaSessionId"]);
    if !valid_id(sid) {
        return None;
    }
    let state = match s(&item["state"]) {
        "working" => "running",
        "waiting" | "blocked" => "reply",
        "done" => "done",
        _ => return None,
    };
    let agent = provider(s(&item["agent"]));
    let at = time(&item["updatedAt"]).unwrap_or(0);
    if state == "done" && now - at > 6 * 3600000 {
        return None;
    }
    let project = workspace(item);
    let title = brief_name(s(&item["title"]), &project);
    Some(LiveRow {
        next: None,
        client: None,
        approval: false,
        id: format!("orca:{sid}"),
        title,
        project,
        agents: vec![agent],
        sources: vec!["orca".into()],
        questions: vec![],
        state: state.into(),
        started: None,
        updated: at,
    })
}
fn worker_ids(job: &V) -> impl Iterator<Item = &str> {
    array(&job["links"])
        .iter()
        .filter(|v| v["kind"] == "dispatch" && v["state"] == "working")
        .map(|v| s(&v["ref"]))
        .filter(|id| crate::valid_worker(id))
}
fn agent_row(job: &V, now: i64) -> Option<LiveRow> {
    let number = job["number"].as_u64()?;
    let next = crate::sources::scheduled_wake(job, now);
    let updated = time(&job["lastActivityAt"])
        .or_else(|| time(&job["updatedAt"]))
        .unwrap_or(0);
    let state = match s(&job["status"]) {
        _ if next.is_some() => "waiting",
        "needs_you" => "reply",
        _ if worker_ids(job).next().is_some() => "running",
        "in_progress" | "working" => "running",
        "waiting" => "waiting",
        "failed" | "blocked" => "issue",
        "done" | "completed" | "closed" if now - updated <= 6 * 3600000 => "done",
        _ => return None,
    };
    Some(LiveRow {
        next,
        client: None,
        approval: false,
        id: format!("job:{number}"),
        title: brief_name(s(&job["title"]), &format!("agent #{number}")),
        project: String::new(),
        agents: vec!["agent".into()],
        sources: vec!["agent".into()],
        questions: if state == "reply" {
            array(&job["question"]["decisions"])
                .iter()
                .take(12)
                .filter_map(|decision| {
                    let title = crate::sources::question_text(s(&decision["question"]), 2400);
                    if title.is_empty() {
                        return None;
                    }
                    let mut options = vec![];
                    let mut recommended = vec![];
                    for reply in array(&decision["replies"]).iter().take(16) {
                        let label = crate::sources::question_text(s(&reply["label"]), 900);
                        if label.is_empty() {
                            continue;
                        }
                        if reply["recommended"] == true {
                            recommended.push(options.len())
                        }
                        options.push(label);
                    }
                    Some(codex::Question {
                        title,
                        options,
                        recommended,
                    })
                })
                .collect()
        } else {
            vec![]
        },
        state: state.into(),
        started: time(&job["createdAt"]),
        updated,
    })
}
#[derive(Default, Serialize, Deserialize)]
struct Binding {
    at: i64,
    terminal: String,
    pane: String,
    agent: String,
}
impl Binding {
    fn from(id: &str, worker: V) -> Option<Self> {
        if worker["dispatch"]["id"] != id {
            return None;
        }
        Some(Self {
            at: Utc::now().timestamp_millis(),
            terminal: s(&worker["dispatch"]["assigneeHandle"]).to_owned(),
            pane: s(&worker["dispatch"]["assigneePaneKey"]).to_owned(),
            agent: s(&worker["worker"]["startOptions"]["launch"]["effective"]["agent"]).to_owned(),
        })
    }
    fn matches(&self, a: &V) -> bool {
        (!self.terminal.is_empty() && self.terminal == s(&a["terminalHandle"]))
            || (!self.pane.is_empty() && self.pane == s(&a["paneKey"]))
    }
    fn reusable(&self, agents: &[V], now: i64) -> bool {
        (0..30_000).contains(&(now - self.at)) && agents.iter().any(|a| self.matches(a))
    }
}
async fn bindings(
    jobs: &[V],
    agents: &[V],
    mut cached: HashMap<String, Binding>,
    now: i64,
) -> HashMap<String, Binding> {
    let mut map = HashMap::new();
    let mut set = tokio::task::JoinSet::new();
    for id in jobs
        .iter()
        .flat_map(worker_ids)
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .take(8)
    {
        if let Some(previous) = cached.remove(id).filter(|v| v.reusable(agents, now)) {
            map.insert(id.to_owned(), previous);
            continue;
        }
        let id = id.to_owned();
        set.spawn(async move {
            let v = orca(&["orchestration", "worker-show", "--dispatch", &id, "--full"]).await?;
            let evidence = Binding::from(&id, v)?;
            Some((id, evidence))
        });
    }
    while let Some(r) = set.join_next().await {
        if let Ok(Some((id, link))) = r {
            map.insert(id, link);
        }
    }
    map
}
fn merge(pulse: &mut Pulse, agents: &[V], jobs: &[V], links: &HashMap<String, Binding>) {
    let mut accounted = HashSet::new();
    for job in jobs {
        let Some(mut row) = agent_row(job, pulse.checked) else {
            continue;
        };
        for id in worker_ids(job) {
            let Some(link) = links.get(id) else { continue };
            if !link.agent.is_empty() {
                add_unique(&mut row.agents, &provider(&link.agent))
            }
            for a in agents.iter().filter(|a| link.matches(a)) {
                if let Some(worker) = orca_row(a, pulse.checked) {
                    accounted.insert(worker.id);
                    add_unique(&mut row.sources, "orca");
                    for agent in worker.agents {
                        add_unique(&mut row.agents, &agent)
                    }
                    if worker.state == "reply" {
                        row.state = worker.state
                    }
                    row.updated = row.updated.max(worker.updated);
                    if row.project.is_empty() {
                        row.project = worker.project
                    }
                }
            }
        }
        pulse.rows.push(row);
    }
    for a in agents {
        if let Some(row) = orca_row(a, pulse.checked)
            && accounted.insert(row.id.clone())
        {
            pulse.rows.push(row)
        }
    }
}
pub(super) async fn collect(o: Options) -> io::Result<Reading> {
    let home = PathBuf::from(std::env::var_os("HOME").ok_or(io::ErrorKind::NotFound)?);
    let now = Utc::now().timestamp_millis();
    let mut pulse = Pulse {
        checked: now,
        ..Default::default()
    };
    let mut cursors = vec![];
    let mut cache = o.cache;
    let bot = if o.agent {
        crate::bot_profile(o.profile.as_deref()).map(|(_, id)| id)
    } else {
        None
    };
    let (agent_json, job_json) = tokio::join!(
        async {
            if o.orca {
                orca(&["agent", "list"]).await
            } else {
                None
            }
        },
        async {
            // Read the entire open window each time. A recent-history sample alone
            // can miss an older assignment that is still running.
            orca(&[
                "bot",
                "item",
                "list",
                "--bot",
                bot.as_deref()?,
                "--limit",
                "100",
            ])
            .await
        }
    );
    let agents = agent_json.as_ref().and_then(|v| v["agents"].as_array());
    let jobs = job_json.as_ref().and_then(|v| v["items"].as_array());
    if o.orca && agents.is_none() {
        pulse.unavailable.push("orca".into())
    }
    if o.agent && jobs.is_none() {
        pulse.unavailable.push("agent".into())
    }
    pulse.orca_limited = agent_json.as_ref().is_some_and(|v| v["truncated"] == true)
        || job_json
            .as_ref()
            .is_some_and(|v| v["nextCursor"].is_string());
    pulse.limited = pulse.orca_limited;
    let agents = agents.map_or(&[][..], Vec::as_slice);
    let has_jobs = jobs.is_some();
    let jobs = jobs.map_or(&[][..], Vec::as_slice);
    let open: Vec<_> = jobs
        .iter()
        .filter_map(|job| job["number"].as_u64())
        .collect();
    let read_history = has_jobs && cache.needs_history(&open, now);
    let (links, recent) = tokio::join!(
        async {
            if o.orca {
                bindings(jobs, agents, cache.bindings, now).await
            } else {
                HashMap::new()
            }
        },
        async {
            if !read_history {
                return None;
            }
            orca(&[
                "bot",
                "item",
                "list",
                "--bot",
                bot.as_deref()?,
                "--all",
                "--limit",
                "20",
            ])
            .await
        }
    );
    cache.bindings = links;
    merge(&mut pulse, agents, jobs, &cache.bindings);
    if has_jobs {
        if read_history {
            if let Some(changes) = recent.as_ref().and_then(|v| v["items"].as_array()) {
                cache.completed = changes
                    .iter()
                    .take(20)
                    .filter_map(|v| agent_row(v, now))
                    .filter(|r| r.state == "done")
                    .collect();
                cache.history_at = now;
            } else {
                cache.history_at = 0; // Retry immediately on the next read.
            }
        }
        cache.open = open;
        cache.completed.retain(|row| {
            now - row.updated <= 6 * 3_600_000 && !pulse.rows.iter().any(|r| r.id == row.id)
        });
        pulse.rows.extend(cache.completed.iter().cloned());
    }
    if o.claude {
        let root = home.join(".claude");
        let result = processes().and_then(|(processes, hosted)| {
            claude::scan(&root, &processes, now).map(|s| (s, hosted))
        });
        match result {
            Err(_) => pulse.unavailable.push("claude".into()),
            Ok((sessions, hosted)) => {
                // Prefer the native host's roster only when it covers the active processes
                // in that workspace. Never deduplicate standalone CLIs by title or folder.
                let mut coverage: HashMap<(String, bool), usize> = HashMap::new();
                for a in agents
                    .iter()
                    .filter(|v| v["kind"] == "terminal" && v["agent"] == "claude")
                {
                    *coverage
                        .entry((workspace(a), a["state"] == "done"))
                        .or_default() += 1;
                }
                for session in sessions {
                    if session.state == "done" && now - session.updated > 3_600_000 {
                        continue;
                    }
                    let managed = session.pid.is_some_and(|p| hosted.contains(&p));
                    if managed && o.orca && pulse.unavailable.iter().any(|s| s == "orca") {
                        continue;
                    }
                    if managed
                        && let Some(left) =
                            coverage.get_mut(&(session.project.clone(), session.state == "done"))
                        && *left > 0
                    {
                        *left -= 1;
                        continue;
                    }
                    pulse.rows.push(new_row(session))
                }
            }
        }
    }
    if o.codex {
        match codex::scan(&home.join(".codex"), o.cursors, now, &mut cache.codex_waits) {
            Ok((sessions, next, coverage)) => {
                pulse.limited |= coverage.partial();
                pulse.codex_coverage = Some(coverage);
                cursors = next;
                for item in sessions {
                    pulse.rows.push(new_row(item))
                }
            }
            Err(_) => pulse.unavailable.push("codex".into()),
        }
    } else {
        cache.codex_waits.clear();
    }
    for row in &mut pulse.rows {
        if row.sources.iter().any(|v| v == "orca") {
            if o.claude && row.agents.iter().any(|v| v == "Claude") {
                add_unique(&mut row.sources, "claude")
            }
            if o.codex && row.agents.iter().any(|v| v == "Codex") {
                add_unique(&mut row.sources, "codex")
            }
        }
    }
    let mut seen = HashSet::new();
    pulse.rows.sort_by_key(|row| std::cmp::Reverse(row.updated));
    pulse.rows.retain(|r| seen.insert(r.id.clone()));
    pulse.checked = Utc::now().timestamp_millis();
    // Kept on the native side. A reused job number must never inherit a
    // destination from a different question or bot.
    let waiting_events = jobs
        .iter()
        .filter_map(|j| {
            let binding = crate::sources::question_binding(j, now)?;
            if Some(binding.bot) != bot.as_deref() {
                return None;
            }
            Some((
                format!("job:{}", j["number"].as_u64()?),
                serde_json::to_value(binding).ok()?,
            ))
        })
        .collect();
    Ok(Reading {
        waiting_events,
        pulse,
        cursors,
        cache,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn merged_assignment_keeps_orca_siblings_and_discards_text() {
        let agent = json!({"agent":"claude","orcaSessionId":"a","state":"blocked","terminalHandle":"term1","paneKey":"p1","worktreeId":"x::/Users/me/repo","lastAssistantMessage":"secret","title":"Check invoice","updatedAt":101});
        let mut sibling = agent.clone();
        sibling["orcaSessionId"] = json!("b");
        sibling["terminalHandle"] = json!("term2");
        sibling["paneKey"] = json!("p2");
        let job = json!({"number":42,"title":"Store release","status":"in_progress","links":[{"kind":"dispatch","state":"working","ref":"ctx_proof"}],"lastActivityAt":92,"description":"private"});
        let link=Binding::from("ctx_proof", json!({"dispatch":{"id":"ctx_proof","assigneeHandle":"term1"},"worker":{"startOptions":{"launch":{"effective":{"agent":"claude"}}}}})).unwrap();
        let mut p = Pulse::default();
        merge(
            &mut p,
            &[agent, sibling],
            &[job],
            &HashMap::from([("ctx_proof".into(), link)]),
        );
        assert_eq!(p.rows.len(), 2);
        assert_eq!(p.rows[0].id, "job:42");
        assert_eq!(p.rows[0].state, "reply");
        assert_eq!(p.rows[0].agents, ["agent", "Claude"]);
        assert_eq!(p.rows[1].id, "orca:b");
        assert_eq!(p.rows[0].project, "repo");
        let summary = serde_json::to_string(&p).unwrap();
        for raw in ["secret", "private", "/Users/", "term1", "p1"] {
            assert!(!summary.contains(raw))
        }
    }
    #[test]
    fn reuse_links_only_for_a_current_agent_within_the_refresh_window() {
        let link = Binding {
            at: 10,
            pane: "left".into(),
            ..Default::default()
        };
        let agent = [json!({"paneKey":"left"})];
        assert!(link.reusable(&agent, 30_009));
        assert!(!link.reusable(&agent, 30_010));
        assert!(!link.reusable(&agent, 9));
        assert!(!link.reusable(&[json!({"paneKey":"other"})], 11));
        assert!(!Binding::default().reusable(&agent, 11));
    }
    #[test]
    fn completion_is_checked_on_departure_even_when_other_jobs_arrive() {
        let cache = FeedCache {
            open: vec![1, 2],
            history_at: 2000,
            ..Default::default()
        };
        assert!(FeedCache::default().needs_history(&[], 1));
        assert!(!cache.needs_history(&[2, 3, 1], 3000));
        assert!(cache.needs_history(&[2, 3], 3000));
        assert!(cache.needs_history(&[1, 2], 32000));
        assert!(cache.needs_history(&[1, 2], 1999));
    }
    #[test]
    fn scheduled_actions_wake_on_time_without_hiding_questions() {
        let mut job = json!({"number":7,"status":"needs_you","owner":{"botId":"one"},
          "chat":{"id":"original"},"question":{"eventId":"a","asked":{"actor":{"botId":"one","chatId":"other"}}},
          "links":[{"kind":"automation","active":true,"ref":"schedule","wakesAt":90000}]});
        let step = |j: &V, at| agent_row(j, at).unwrap();
        let early = step(&job, 89999);
        assert_eq!((early.state.as_str(), early.next), ("waiting", Some(90000)));
        assert_eq!(step(&job, 90000).state, "reply");
        job["links"][0]["active"] = json!(false);
        assert_eq!(step(&job, 60000).state, "reply");
        job["links"][0]["active"] = json!(true);
        job["question"]["asked"]["actor"]["chatId"] = json!("original");
        assert_eq!(step(&job, 60000).state, "reply");
        job["question"]["asked"]["actor"]["chatId"] = json!("other");
        job["question"]["decisions"] = json!([{"question":"選択"}]);
        assert_eq!(step(&job, 60000).state, "reply");
        job["snoozedUntil"] = json!(88000);
        assert_eq!(step(&job, 80000).state, "waiting");
        assert_eq!(step(&job, 88000).state, "reply");
        job["status"] = json!("done");
        assert_eq!(step(&job, 80000).next, None);
    }
    #[test]
    fn no_alias_for_missing_or_wrong_evidence() {
        assert!(Binding::from("ctx_x", json!({"dispatch":{"id":"ctx_y"}})).is_none());
        assert!(!Binding::default().matches(&json!({})));
        let mut pending = json!({"number":8,"status":"needs_you","question":{"decisions":[{"question":"Continue?", "replies":[{"label":"Wait","recommended":true},{"label":"Go"}]}]}});
        let current = agent_row(&pending, 72000).unwrap();
        assert_eq!(current.questions[0].title, "Continue?");
        assert_eq!(current.questions[0].options, ["Wait", "Go"]);
        assert_eq!(current.questions[0].recommended, [0]);
        pending["status"] = json!("in_progress");
        assert!(agent_row(&pending, 72000).unwrap().questions.is_empty());
        assert!(agent_row(&json!({"number":7,"status":"planned"}), 72000).is_none());
        assert_eq!(
            agent_row(&json!({"number":7,"status":"waiting"}), 72000)
                .unwrap()
                .state,
            "waiting"
        );
        assert_eq!(
            orca_row(&json!({"orcaSessionId":"id","state":"waiting"}), 72000)
                .unwrap()
                .state,
            "reply"
        );
    }
}
