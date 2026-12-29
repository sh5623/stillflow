use super::{Entry, Kind, Snapshot, bot_profile, knowledge, valid_worker};
use chrono::{DateTime, NaiveDate, Utc};
use regex::Regex;
use serde_json::Value as V;
use std::{
    cmp::Reverse,
    collections::{HashMap, HashSet},
    fs,
    path::Path,
    sync::LazyLock,
    time::Duration,
};
use tokio::{process::Command, time::timeout};

// The native host rejects a reply of 16,000,000 bytes or more. Stay clearly below it.
const OUTPUT_MAX: usize = 15_000_000;
const BODY_TOTAL: usize = 10_000_000;
const BODY_MAX: usize = 1_000_000;
const TRIMMED: &str = "본문 일부 생략";
const OLDER: &str = "이전 작업 (2,000건 초과)";

pub(super) fn s(value: &V) -> &str {
    value.as_str().unwrap_or_default()
}
pub(super) fn array(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
pub(super) fn date(v: &str) -> Option<i64> {
    if let Ok(d) = DateTime::parse_from_rfc3339(v) {
        return Some(d.timestamp_millis());
    }
    let d = NaiveDate::parse_from_str(
        v,
        if v.contains('-') {
            "%Y-%m-%d"
        } else {
            "%Y%m%d"
        },
    )
    .ok()?;
    Some(d.and_hms_opt(0, 0, 0)?.and_utc().timestamp_millis() - 9 * 3_600_000)
}
pub(super) fn time(v: &V) -> Option<i64> {
    v.as_i64().or_else(|| date(s(v)))
}
pub(super) fn text(v: &str) -> String {
    v.trim().chars().take(350).collect()
}
// The source text as written, for the fields that keep an original.
fn full(v: &V) -> Option<String> {
    v.as_str()
        .filter(|t| !t.trim().is_empty())
        .map(str::to_owned)
}
pub(super) fn row(kind: Kind, id: String, title: &str, status: &str, at: Option<i64>) -> Entry {
    Entry {
        interview: None,
        kind,
        id,
        title: text(title),
        status: status.into(),
        at,
        info: vec![],
        links: vec![],
        slack_urls: None,
        reply_event: None,
        linked_event: None,
        next: None,
        body: None,
        verified_at: None,
        applied_to: None,
        context: None,
        projects: None,
        question: None,
        answer: None,
        recommended: None,
        options: None,
    }
}
impl Entry {
    fn slack(&mut self, value: &str) {
        // Only Slack conversation paths. Never export arbitrary query parameters from source text.
        static URL: LazyLock<Regex> = LazyLock::new(|| {
            Regex::new(concat!(
                r"\bhttps://(?:[a-zA-Z0-9-]+\.slack\.com/archives/[A-Z0-9]+/p[0-9]+",
                r"|app\.slack\.com/client/[A-Z0-9]+/[A-Z0-9]+(?:/thread/[A-Z0-9]+-[0-9]+\.[0-9]+|/[0-9]+\.[0-9]+)?)",
                r"\b(?:\?(?:thread_ts=[0-9]+\.[0-9]+|cid=[A-Z0-9]+)(?:&(?:cid=[A-Z0-9]+|thread_ts=[0-9]+\.[0-9]+))?)?",
            )).unwrap()
        });
        for m in URL.find_iter(value) {
            let urls = self.slack_urls.get_or_insert_default();
            if !urls.iter().any(|url| url == m.as_str()) {
                urls.push(m.as_str().to_owned());
            }
        }
    }
    pub(super) fn note(&mut self, v: &str) {
        if !v.trim().is_empty() {
            self.info.push(text(v))
        }
    }
    pub(super) fn link(&mut self, v: String) {
        if !self.links.contains(&v) {
            self.links.push(v)
        }
    }
}
/// The jobs and dispatches this snapshot holds. A recorded ID is linked only when it is one of
/// them, so a link never points at something the board cannot show.
#[derive(Default)]
pub(super) struct Known {
    jobs: HashSet<String>,
    workers: HashMap<String, Vec<String>>,
}
impl Known {
    pub(super) fn of(d: &Snapshot) -> Self {
        let mut known = Self::default();
        for e in &d.entries {
            match e.kind {
                Kind::Job => {
                    known.jobs.insert(e.id.clone());
                }
                Kind::Worker => {
                    let jobs = e.links.iter().filter(|l| l.starts_with("job:"));
                    known.workers.insert(e.id.clone(), jobs.cloned().collect());
                }
                _ => {}
            }
        }
        known
    }
    // One record that names a job, a dispatch or both. A dispatch that belongs to another job
    // contradicts the record, so neither is linked. A dispatch alone never brings in a job: a
    // shared dispatch has several, and picking one would be a guess.
    fn pair(&self, job: Option<String>, worker: Option<String>) -> Vec<String> {
        let held = |j: &String| self.jobs.contains(j);
        match (job, worker) {
            (Some(j), Some(w)) => match self.workers.get(&w) {
                Some(owners) if held(&j) && owners.contains(&j) => vec![j, w],
                Some(_) => vec![],
                // The dispatch is not on the board, so it cannot speak against the job.
                None => Some(j).filter(held).into_iter().collect(),
            },
            (Some(j), None) => Some(j).filter(held).into_iter().collect(),
            (None, Some(w)) if self.workers.contains_key(&w) => vec![w],
            _ => vec![],
        }
    }
    /// A free-text line that mentions jobs and dispatches. A known dispatch is specific; a job
    /// number next to it is kept only when that dispatch belongs to the job.
    pub(super) fn line(&self, jobs: &[String], workers: &[String]) -> Vec<String> {
        let named: Vec<&String> = workers
            .iter()
            .filter(|w| self.workers.contains_key(*w))
            .collect();
        let agreed = jobs
            .iter()
            .filter(|j| self.jobs.contains(*j))
            .filter(|j| named.is_empty() || named.iter().any(|w| self.workers[*w].contains(j)));
        let mut out: Vec<String> = vec![];
        for id in agreed.chain(named.iter().copied()) {
            if !out.contains(id) {
                out.push(id.clone())
            }
        }
        out
    }
}
pub(super) async fn orca(args: &[&str]) -> Option<V> {
    let out = timeout(
        Duration::from_secs(5),
        Command::new("orca")
            .args(args)
            .args(["--environment", "local", "--json"])
            .kill_on_drop(true)
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    let mut json: V = serde_json::from_slice(&out.stdout).ok()?;
    (out.status.success() && json["ok"] == true).then(|| json["result"].take())
}
async fn items(profile: &str) -> Option<V> {
    let args = vec![
        "bot", "item", "list", "--bot", profile, "--all", "--limit", "100",
    ];
    let mut data = orca(&args).await?;
    for _ in 1..20 {
        let Some(cursor) = data["nextCursor"]
            .as_str()
            .or(data["cursor"].as_str())
            .map(String::from)
        else {
            break;
        };
        let mut args = args.clone();
        args.extend(["--cursor", &cursor]);
        let next = orca(&args).await?;
        data["items"]
            .as_array_mut()?
            .extend_from_slice(next["items"].as_array()?);
        data["nextCursor"] = next["nextCursor"].clone();
        data["cursor"] = next["cursor"].clone();
    }
    Some(data)
}
// Twenty pages of a hundred were read and the list still goes on.
fn more(data: &V) -> bool {
    data["nextCursor"].is_string() || data["cursor"].is_string()
}
// The native host resolves a Markdown attachment from a live, revalidated item
// on request. Never expose a filesystem path or accept one back from a view.
pub(super) fn question_text(raw: &str, max: usize) -> String {
    static FILE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"@"/[^"\r\n]*""#).unwrap());
    let cleaned = FILE.replace_all(raw, "");
    let mut chars = cleaned.trim().chars();
    let mut text: String = chars.by_ref().take(max).collect();
    if chars.next().is_some() {
        text.push('…');
    }
    text
}

// The live feed and the slower snapshot must identify the same question.
// Neither title matching nor message text establishes a relationship.
#[derive(serde::Serialize, Debug, PartialEq)]
pub(super) struct QuestionBinding<'a> {
    pub bot: &'a str,
    pub chat: &'a str,
    pub asker: &'a str,
    pub event: &'a str,
    pub version: u64,
}
pub(super) fn question_binding(job: &V, now: i64) -> Option<QuestionBinding<'_>> {
    let q = &job["question"];
    let actor = &q["asked"]["actor"];
    let bot = job["owner"]["botId"].as_str()?;
    let chat = job["chat"]["id"].as_str()?;
    let asker = actor["chatId"].as_str()?;
    let event = q["eventId"].as_str()?;
    if job["status"] != "needs_you"
        || time(&job["snoozedUntil"]).is_some_and(|at| at > now)
        || actor["botId"] != bot
        || [bot, chat, asker, event]
            .iter()
            .any(|v| v.is_empty() || v.len() > 128)
        || !event
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_.:-".contains(&c))
    {
        return None;
    }
    Some(QuestionBinding {
        bot,
        chat,
        asker,
        event,
        version: job["version"].as_u64()?,
    })
}

// A reminder on a real question is not permission to hide that question.
// Only an explicit snooze, or a linked future wake for an owner action
// with no answerable event, may defer an otherwise pending item.
pub(super) fn scheduled_wake(job: &V, now: i64) -> Option<i64> {
    if !matches!(s(&job["status"]), "needs_you" | "waiting") {
        return None;
    }
    if let Some(at) = time(&job["snoozedUntil"]).filter(|at| *at > now) {
        return Some(at);
    }
    let q = &job["question"];
    let actor = &q["asked"]["actor"];
    if s(&job["status"]) == "needs_you"
        && (!array(&q["decisions"]).is_empty()
            || (question_binding(job, now).is_some() && !s(&q["text"]).trim().is_empty())
            || (!s(&q["eventId"]).is_empty()
                && !s(&job["chat"]["id"]).is_empty()
                && actor["botId"] == job["owner"]["botId"]
                && actor["chatId"] == job["chat"]["id"]))
    {
        return None;
    }
    array(&job["links"])
        .iter()
        .filter(|link| {
            link["kind"] == "automation" && link["active"] == true && !s(&link["ref"]).is_empty()
        })
        .filter_map(|link| time(&link["wakesAt"]))
        .filter(|at| *at > now)
        .min()
}

pub(super) fn add_jobs(d: &mut Snapshot, items: &[V]) {
    let now = Utc::now().timestamp_millis();
    for x in items {
        let id = format!("job:{}", x["number"]);
        let mut job = row(
            Kind::Job,
            id.clone(),
            s(&x["title"]),
            s(&x["status"]),
            time(&x["lastActivityAt"]),
        );
        job.next = scheduled_wake(x, now);
        if job.next.is_some() {
            job.status = "waiting".into();
        }
        job.note(s(&x["wait"]["text"]));
        let binding = question_binding(x, now);
        let cross = binding.as_ref().is_some_and(|b| b.chat != b.asker);
        if job.status == "needs_you" || cross {
            let question = &x["question"];
            let raw = s(&question["text"]);
            if let Some(b) = binding {
                let version = format!("{}.{}", b.event, b.version);
                if cross {
                    job.linked_event = Some(version);
                } else {
                    job.reply_event = Some(version);
                }
            }
            let text = question_text(raw, 16_000);
            let gist = question_text(s(&question["gist"]), 2400);
            if !gist.is_empty() {
                job.context = Some(gist);
            }
            if !text.is_empty() {
                job.question = Some(text);
            }
            if raw.contains("/agent-session-attachments/") && raw.contains(".md\"") {
                job.link("attachment:markdown".into());
            }
        } else {
            job.note(&question_text(s(&x["question"]["text"]), 350));
        }
        job.body = full(&x["closeNote"]);
        if job.status == "needs_you" {
            for v in [
                &x["question"]["text"],
                &x["wait"]["text"],
                &x["title"],
                &x["description"],
            ] {
                job.slack(s(v));
            }
        }
        if let Some(chat) = x["chat"]["id"].as_str() {
            job.link(format!("chat:{chat}"))
        }
        for l in array(&x["links"]) {
            let key = s(&l["ref"]);
            // A linked channel or permalink is a reference only. The host
            // resolves the original message independently from its receipt.
            if job.status == "needs_you" && l["kind"] == "url" {
                job.slack(key);
            }
            if s(&l["kind"]) == "dispatch" {
                let title = s(&l["title"]);
                let mut w = row(
                    Kind::Worker,
                    format!("worker:{key}"),
                    if title.is_empty() { &job.title } else { title },
                    s(&l["state"]),
                    time(&l["settledAt"]).or_else(|| time(&l["startedAt"])),
                );
                w.note(s(&l["report"]["subject"]));
                w.body = full(&l["report"]["body"]);
                w.link(id.clone());
                if let Some(existing) = d.entries.iter_mut().find(|a| a.id == w.id) {
                    existing.link(id.clone());
                    // Jobs that share a dispatch can carry it in different states. A dispatch
                    // only moves on from working, so a settled record wins, then the later
                    // time, then the state's name: the same record whatever the jobs' order.
                    let rank = |e: &Entry| {
                        (
                            !e.status.is_empty() && e.status != "working",
                            e.at,
                            e.status.clone(),
                        )
                    };
                    let mut info = w.info.clone();
                    if rank(&w) > rank(existing) {
                        info.retain(|v| !existing.info.contains(v));
                        existing.status = w.status;
                        existing.at = w.at;
                        existing.title = w.title;
                        info.append(&mut existing.info);
                        existing.info = info;
                        existing.body = w.body.or(existing.body.take())
                    } else {
                        info.retain(|v| !existing.info.contains(v));
                        existing.info.append(&mut info);
                        if existing.body.is_none() {
                            existing.body = w.body
                        }
                    }
                } else {
                    d.entries.push(w)
                }
            }
        }
        d.entries.push(job);
    }
}
// What was asked and what counts as done, as the job records them.
fn trace(j: &V) -> Option<V> {
    let n = j["number"].as_u64()?;
    let branches: Vec<_> = array(&j["links"])
        .iter()
        .filter(|v| v["kind"] == "dispatch")
        .map(|v| {
            serde_json::json!({
                "worker": format!("worker:{}", s(&v["ref"])),
                "agent": v["agent"].as_str(),
                "report": v["report"]["subject"].as_str(),
            })
        })
        .collect();
    let own = |first: &str, second: &str| j[first].as_str().or(j[second].as_str());
    Some(serde_json::json!({
        "job": format!("job:{n}"),
        "created": time(&j["createdAt"]),
        "request": own("request", "description"),
        "goal": own("goal", "doneMeans"),
        "branches": branches,
    }))
}
pub(super) fn read(path: &Path) -> Option<V> {
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > 8_000_000 {
        return None;
    }
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}
fn rows(d: &mut Snapshot, base: &Path, file: &str, key: &str) -> Vec<V> {
    if let Some(mut doc) = read(&base.join(file))
        && let V::Array(xs) = doc[key].take()
    {
        return xs;
    }
    d.unavailable.push(file.into());
    vec![]
}
// The item, the "item:N" reference and the dispatch of one record are read together.
fn recorded(src: &V, known: &Known) -> Vec<String> {
    let number = |v: &V| v.as_u64().or_else(|| v.as_str()?.trim().parse().ok());
    let reference = s(&src["ref"]).split('#').next().unwrap_or_default().trim();
    let named = reference
        .strip_prefix("item:")
        .and_then(|v| v.trim().parse::<u64>().ok());
    let job = match (number(&src["item"]), named) {
        (Some(a), Some(b)) if a != b => return vec![],
        (a, b) => a.or(b),
    };
    let dispatch = s(&src["dispatch"]).trim();
    known.pair(
        job.map(|n| format!("job:{n}")),
        valid_worker(dispatch).then(|| format!("worker:{dispatch}")),
    )
}
fn questions(d: &mut Snapshot, queue: &[V], known: &Known, pages: Option<&knowledge::Pages>) {
    for q in queue {
        let mut e = row(
            Kind::Decision,
            format!("decision:{}", s(&q["id"])),
            s(&q["topic"]),
            if q["blocking"] == true && matches!(s(&q["status"]), "asked" | "open") {
                "blocking"
            } else {
                s(&q["status"])
            },
            ["appliedAt", "answeredAt"]
                .iter()
                .find_map(|k| time(&q[k]))
                .or_else(|| array(&q["askedAt"]).last().and_then(time))
                .or_else(|| time(&q["createdAt"])),
        );
        e.note(s(&q["question"]));
        if matches!(e.status.as_str(), "asked" | "blocking") {
            for field in ["ref", "question", "source", "context", "topic"] {
                e.slack(s(&q[field]));
            }
            for origin in array(&q["origins"]) {
                e.slack(s(&origin["ref"]));
            }
        }
        if let Some(v) = q["answer"].as_str() {
            e.note(&format!("답변 · {v}"))
        }
        if !s(&q["source"]).is_empty() {
            e.note(&format!("출처 · {}", s(&q["source"])))
        }
        // The notes above stay short for the list. These keep each part whole and apart.
        e.question = full(&q["question"]);
        e.answer = full(&q["answer"]);
        e.recommended = full(&q["recommended"]);
        let options: Vec<String> = array(&q["options"]).iter().filter_map(full).collect();
        e.options = Some(options).filter(|v| !v.is_empty());
        e.context = full(&q["context"]);
        e.applied_to = match &q["appliedTo"] {
            V::Array(parts) => Some(parts.iter().map(s).collect::<Vec<_>>().join(", "))
                .filter(|v| !v.trim().is_empty()),
            other => full(other),
        };
        // The record itself and each origin stand alone: IDs are not mixed across them.
        for src in std::iter::once(q).chain(array(&q["origins"])) {
            for id in recorded(src, known) {
                e.link(id)
            }
        }
        if let (Some(pages), Some(target)) = (pages, e.applied_to.as_deref()) {
            for id in pages.targets(target) {
                e.link(id)
            }
        }

        d.entries.push(e);
    }
}
// The bot's explicit number -> decision-id map is the only grouping authority.
// The timestamp guards against a later re-ask reusing an old delivery map.
fn attach_interviews(entries: &mut [Entry], history: &[V]) {
    let mut memberships: HashMap<&str, super::InterviewSlot> = HashMap::new();
    let mut stamps = HashMap::new();
    for batch in history {
        if let Some(at) = time(&batch["postedAt"]) {
            *stamps.entry(at).or_insert(0usize) += 1;
        }
    }
    for batch in history {
        let (Some(at), Some(map)) = (time(&batch["postedAt"]), batch["map"].as_object()) else {
            continue;
        };
        if stamps[&at] != 1 || !(1..=50).contains(&map.len()) {
            continue;
        }
        let mut unique = HashSet::new();
        let mut rows = Vec::new();
        for n in 1..=map.len() {
            let Some(id) = map.get(&n.to_string()).and_then(V::as_str) else {
                break;
            };
            if id.trim().is_empty() || id.len() > 160 || !unique.insert(id) {
                break;
            }
            rows.push((id, n));
        }
        if rows.len() != map.len() {
            continue;
        }
        for (id, number) in rows {
            let slot = super::InterviewSlot {
                batch: at,
                number,
                total: map.len(),
            };
            if memberships.get(id).is_none_or(|prior| prior.batch < at) {
                memberships.insert(id, slot);
            }
        }
    }
    for entry in entries
        .iter_mut()
        .filter(|entry| entry.kind == Kind::Decision)
    {
        let Some(id) = entry.id.strip_prefix("decision:") else {
            continue;
        };
        if let Some(slot) = memberships.get(id)
            && let Some(asked) = entry.at
            && (matches!(entry.status.as_str(), "answered" | "applied")
                || (matches!(entry.status.as_str(), "asked" | "blocking")
                    && asked.abs_diff(slot.batch) <= 30 * 60 * 1000))
        {
            entry.interview = Some(slot.clone());
        }
    }
}

pub async fn snapshot(options: super::Sources) -> Snapshot {
    let mut d = Snapshot::default();
    let mut queue = None;
    let mut deliveries = None;
    if options.orca || options.ledgers {
        if let Some((dir, bot)) = bot_profile(options.profile.as_deref()) {
            if options.orca {
                if let Some(data) = items(&bot).await.filter(|v| v["items"].is_array()) {
                    let jobs = array(&data["items"]);
                    add_jobs(&mut d, jobs);
                    d.traces.extend(jobs.iter().filter_map(trace));
                    if more(&data) {
                        d.unavailable.push(OLDER.into())
                    }
                } else {
                    d.unavailable.push("에이전트 작업·위임".into())
                }
            }
            if options.ledgers {
                let state = dir.join("state");
                if state.symlink_metadata().is_ok_and(|m| m.is_dir()) {
                    queue = Some(rows(&mut d, &state, "interview-queue.json", "items"));
                    deliveries = read(&state.join("interview-dm.json"));
                } else {
                    d.unavailable.push("실행 장부".into())
                }
            }
        } else {
            d.unavailable.push("에이전트 작업·위임".into())
        }
    }
    // Documents and decisions come after the jobs: their recorded IDs are checked against them.
    let known = Known::of(&d);
    let mut pages = None;
    if let Some(root) = options.folder {
        if root.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            pages =
                Some(knowledge::collect(&mut d, &root, &known).after_move(options.previous_folders))
        } else {
            d.unavailable.push(knowledge::LABEL.into())
        }
    }
    if let Some(queue) = queue {
        questions(&mut d, &queue, &known, pages.as_ref());
        if let Some(doc) = deliveries {
            attach_interviews(&mut d.entries, array(&doc["history"]));
        }
    }
    d.entries
        .sort_by(|a, b| b.at.cmp(&a.at).then(a.id.cmp(&b.id)));
    d.checked = Utc::now().timestamp_millis();
    d
}
// Which originals go first when the reply would be too large: the documents in use, then
// candidates, then closing notes and reports, then templates.
fn tier(e: &Entry) -> u8 {
    match e.kind {
        Kind::Page if e.status == knowledge::KIT => 3,
        Kind::Page => 0,
        Kind::Inbox => 1,
        _ => 2,
    }
}
// Bytes a string takes inside the reply, counting the escapes of quotes and line breaks.
fn cost(body: &str) -> usize {
    body.len()
        + body
            .bytes()
            .filter(|b| *b < 0x20 || matches!(b, b'"' | b'\\'))
            .count()
}
fn fit(d: &mut Snapshot, total: usize, each: usize, output: usize) -> serde_json::Result<Vec<u8>> {
    let mut order: Vec<usize> = (0..d.entries.len())
        .filter(|&i| d.entries[i].body.is_some())
        .collect();
    order.sort_by_key(|&i| (tier(&d.entries[i]), Reverse(d.entries[i].at)));
    let (mut left, mut trimmed) = (total, false);
    for i in order {
        let size = d.entries[i].body.as_deref().map_or(0, cost);
        if size > each || size > left {
            d.entries[i].body = None;
            trimmed = true
        } else {
            left -= size
        }
    }
    let warn = |d: &mut Snapshot| {
        if !d.unavailable.iter().any(|v| v == TRIMMED) {
            d.unavailable.push(TRIMMED.into())
        }
    };
    if trimmed {
        warn(d)
    }
    let mut out = serde_json::to_vec(d)?;
    // The estimate does not cover titles, notes and traces. Give up whole tiers until it fits.
    for last in (0..=3).rev() {
        if out.len() <= output {
            break;
        }
        let mut cut = false;
        for e in d.entries.iter_mut() {
            if e.body.is_some() && tier(e) == last {
                e.body = None;
                cut = true
            }
        }
        if cut {
            warn(d);
            out = serde_json::to_vec(d)?
        }
    }
    if out.len() > output {
        // Last resort: a job's request and goal go back to the short form.
        for t in &mut d.traces {
            for key in ["request", "goal"] {
                if let Some(v) = t[key].as_str().map(text) {
                    t[key] = V::String(v)
                }
            }
        }
        warn(d);
        out = serde_json::to_vec(d)?
    }
    Ok(out)
}
pub fn encode(mut d: Snapshot) -> serde_json::Result<Vec<u8>> {
    fit(&mut d, BODY_TOTAL, BODY_MAX, OUTPUT_MAX)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn board() -> (Snapshot, Known) {
        let mut d = Snapshot::default();
        add_jobs(
            &mut d,
            &[
                json!({"number":1,"title":"First","status":"done","closeNote":"Closed.\nAs agreed.",
                    "links":[{"kind":"dispatch","ref":"ctx_one","state":"done","report":{"subject":"Report","body":"Line 1\nLine 2"}},
                             {"kind":"dispatch","ref":"ctx_shared","state":"working"}]}),
                json!({"number":2,"title":"Second","status":"open","description":"Please look.","doneMeans":"It works.",
                    "links":[{"kind":"dispatch","ref":"ctx_shared","state":"done","report":{"subject":"Shared","body":"Shared body"}},
                             {"kind":"url","ref":"https://example.com"}]}),
            ],
        );
        let known = Known::of(&d);
        (d, known)
    }
    fn links(d: &Snapshot, id: &str) -> Vec<String> {
        d.entries.iter().find(|e| e.id == id).unwrap().links.clone()
    }

    #[test]
    fn interview_delivery_preserves_order_and_partial_answers() {
        let delivery = json!({"postedAt":1000,"map":{"1":"one","2":"two"}});
        let rows = || {
            vec![
                row(
                    Kind::Decision,
                    "decision:two".into(),
                    "Second",
                    "asked",
                    Some(1002),
                ),
                row(
                    Kind::Decision,
                    "decision:one".into(),
                    "First",
                    "answered",
                    Some(2000),
                ),
                row(
                    Kind::Decision,
                    "decision:other".into(),
                    "Unrelated",
                    "asked",
                    Some(1002),
                ),
            ]
        };
        let mut entries = rows();
        attach_interviews(&mut entries, std::slice::from_ref(&delivery));
        let slot = entries[0].interview.as_ref().unwrap();
        assert_eq!((slot.number, slot.total), (2, 2));
        assert_eq!(entries[1].interview.as_ref().unwrap().number, 1);
        assert!(entries[2].interview.is_none());
        for bad in [
            json!({"postedAt":1000,"map":{"1":"two","2":"two"}}),
            json!({"postedAt":1000,"map":{"2":"two"}}),
            json!({"postedAt":9000000,"map":{"1":"two"}}),
        ] {
            let mut entries = rows();
            attach_interviews(&mut entries, &[bad]);
            assert!(entries[0].interview.is_none());
        }
        let mut entries = rows();
        attach_interviews(&mut entries, &[delivery.clone(), delivery]);
        assert!(entries.iter().all(|row| row.interview.is_none()));
    }
    #[test]
    fn questions_only_export_slack_permalinks_without_query_parameters() {
        let mut board = Snapshot::default();
        questions(
            &mut board,
            &[
                json!({"id":"one","topic":"Release","status":"open","blocking":true,"ref":"https://example.slack.com/archives/T1/p22?private=unused"}),
            ],
            &Known::default(),
            None,
        );
        let entry = &board.entries[0];
        assert_eq!(entry.status, "blocking");
        assert_eq!(
            entry.slack_urls.as_deref().unwrap(),
            ["https://example.slack.com/archives/T1/p22"]
        );
    }

    #[tokio::test]
    async fn no_sources_means_no_automatic_access() {
        let board = snapshot(crate::Sources {
            orca: false,
            ledgers: false,
            folder: None,
            previous_folders: None,
            profile: None,
        })
        .await;
        assert!(
            board.entries.is_empty() && board.traces.is_empty() && board.unavailable.is_empty()
        );
    }

    #[test]
    fn separate_slack_identity_from_permission_to_reply() {
        let mut j = json!({"number":12,"version":8,"status":"needs_you","owner":{"botId":"one"},
          "chat":{"id":"work"},"question":{"eventId":"ask-2","text":"Ready?",
          "asked":{"actor":{"botId":"one","chatId":"report"}}}});
        let snapshot = |j: &V| {
            let mut d = Snapshot::default();
            add_jobs(&mut d, std::slice::from_ref(j));
            d.entries.remove(0)
        };
        let row = snapshot(&j);
        assert_eq!(row.linked_event.as_deref(), Some("ask-2.8"));
        assert!(row.reply_event.is_none());
        assert_eq!(row.links, ["chat:work"]);
        j["links"] =
            json!([{"kind":"url","ref":"https://app.slack.com/client/T012/D987?private=redacted"}]);
        let related = snapshot(&j);
        assert_eq!(
            related.slack_urls.unwrap(),
            ["https://app.slack.com/client/T012/D987"]
        );
        assert!(related.reply_event.is_none());
        j["links"] = json!([{"kind":"automation","active":true,"ref":"remind","wakesAt":4000}]);
        assert_eq!(scheduled_wake(&j, 1), None);
        let binding = question_binding(&j, 1).unwrap();
        assert_eq!((binding.chat, binding.asker), ("work", "report"));
        j["question"]["asked"]["actor"]["botId"] = json!("two");
        assert!(question_binding(&j, 1).is_none());
        assert!(snapshot(&j).linked_event.is_none());
        j["question"]["asked"]["actor"] = json!({"botId":"one","chatId":"work"});
        assert_eq!(snapshot(&j).reply_event.as_deref(), Some("ask-2.8"));
        assert!(snapshot(&j).linked_event.is_none());
        j["snoozedUntil"] = json!(100);
        assert!(question_binding(&j, 99).is_none());
        assert!(question_binding(&j, 101).is_some());
        j["status"] = json!("in_progress");
        assert!(question_binding(&j, 101).is_none());
        j["status"] = json!("needs_you");
        j["question"]["eventId"] = json!("a|b");
        assert!(question_binding(&j, 101).is_none());
    }

    #[test]
    fn jobs_keep_their_closing_note_and_each_report() {
        let (d, _) = board();
        let body = |id: &str| d.entries.iter().find(|e| e.id == id).unwrap().body.clone();
        assert_eq!(body("job:1").as_deref(), Some("Closed.\nAs agreed."));
        assert_eq!(body("job:2"), None);
        assert_eq!(body("worker:ctx_one").as_deref(), Some("Line 1\nLine 2"));
        // The settled record of a shared dispatch wins and brings its report.
        assert_eq!(body("worker:ctx_shared").as_deref(), Some("Shared body"));
        assert_eq!(links(&d, "worker:ctx_shared"), ["job:1", "job:2"]);
    }

    #[test]
    fn a_trace_reads_the_request_and_goal_the_job_records() {
        let made = trace(
            &json!({"number":2,"description":"Please look.","doneMeans":"It works.",
            "links":[{"kind":"dispatch","ref":"ctx_a","report":{"subject":"Done"}}]}),
        )
        .unwrap();
        assert_eq!(made["request"], "Please look.");
        assert_eq!(made["goal"], "It works.");
        assert_eq!(made["branches"][0]["worker"], "worker:ctx_a");
        assert_eq!(made["branches"][0]["report"], "Done");
        let older = trace(&json!({"number":3,"request":"Asked","description":"Other"})).unwrap();
        assert_eq!(older["request"], "Asked");
        assert!(older["goal"].is_null() && trace(&json!({"title":"No number"})).is_none());
    }

    #[test]
    fn a_decision_links_only_ids_that_exist_and_agree() {
        let (mut d, known) = board();
        let queue = [
            json!({"id":"pair","status":"applied","item":1,"dispatch":"ctx_one"}),
            json!({"id":"by-ref","status":"applied","ref":"item:2#note"}),
            json!({"id":"other-job","status":"applied","item":2,"dispatch":"ctx_one"}),
            json!({"id":"shared","status":"applied","dispatch":"ctx_shared"}),
            json!({"id":"shared-pair","status":"applied","item":2,"dispatch":"ctx_shared"}),
            json!({"id":"two-jobs","status":"applied","item":1,"ref":"item:2"}),
            json!({"id":"gone","status":"applied","item":9,"dispatch":"ctx_gone"}),
            json!({"id":"missing-job","status":"applied","item":9,"dispatch":"ctx_one"}),
            json!({"id":"job-only","status":"applied","item":1,"dispatch":"ctx_gone"}),
            json!({"id":"origins","status":"applied","ref":"https://example.com/x",
                "origins":[{"dispatch":"ctx_one"},{"item":2},{"item":1,"dispatch":"ctx_shared"},{"item":9}]}),
            json!({"id":"unsafe","status":"applied","dispatch":"ctx_one/../x"}),
        ];
        questions(&mut d, &queue, &known, None);
        let of = |id: &str| links(&d, &format!("decision:{id}"));
        assert_eq!(of("pair"), ["job:1", "worker:ctx_one"]);
        assert_eq!(of("by-ref"), ["job:2"]);
        assert!(of("other-job").is_empty());
        // A dispatch two jobs share does not choose one of them.
        assert_eq!(of("shared"), ["worker:ctx_shared"]);
        assert_eq!(of("shared-pair"), ["job:2", "worker:ctx_shared"]);
        assert!(of("two-jobs").is_empty() && of("gone").is_empty() && of("unsafe").is_empty());
        assert!(of("missing-job").is_empty());
        assert_eq!(of("job-only"), ["job:1"]);
        assert_eq!(
            of("origins"),
            ["worker:ctx_one", "job:2", "job:1", "worker:ctx_shared"]
        );
    }

    #[test]
    fn a_decision_keeps_its_background_and_destination_as_written() {
        let mut d = Snapshot::default();
        let queue = [
            json!({"id":"a","status":"applied","context":" Why it came up. ","appliedTo":"notes/a.md#Part, other.md"}),
            json!({"id":"b","status":"applied","context":"","appliedTo":["x.md","y.md"]}),
            json!({"id":"c","status":"open"}),
        ];
        questions(&mut d, &queue, &Known::default(), None);
        assert_eq!(d.entries[0].context.as_deref(), Some(" Why it came up. "));
        assert_eq!(
            d.entries[0].applied_to.as_deref(),
            Some("notes/a.md#Part, other.md")
        );
        assert_eq!(d.entries[1].context, None);
        for e in &d.entries {
            let plain = serde_json::to_value(e).unwrap();
            for key in ["question", "answer", "recommended", "options"] {
                assert!(plain.get(key).is_none(), "{key}");
            }
        }
        assert_eq!(d.entries[1].applied_to.as_deref(), Some("x.md, y.md"));
        assert!(d.entries[0].links.is_empty() && d.entries[2].applied_to.is_none());
    }

    #[test]
    fn a_question_keeps_each_part_whole_next_to_the_short_notes() {
        let long = "가".repeat(900);
        let mut d = Snapshot::default();
        let queue = [
            json!({"id":"a","topic":"Topic","status":"answered","source":"review",
                "question":format!("Q {long}"),"answer":format!("A {long}"),"recommended":" Yes ",
                "options":["One","",3,"Two"]}),
            json!({"id":"b","status":"open","question":"","answer":null,"recommended":"  ","options":[]}),
        ];
        questions(&mut d, &queue, &Known::default(), None);
        let e = &d.entries[0];
        assert_eq!(e.question.as_deref(), Some(format!("Q {long}").as_str()));
        assert_eq!(e.answer.as_deref(), Some(format!("A {long}").as_str()));
        assert_eq!(e.recommended.as_deref(), Some(" Yes "));
        assert_eq!(e.options.as_deref().unwrap(), ["One", "Two"]);
        // The notes keep their old shape and length.
        assert_eq!(e.info.len(), 3);
        assert!(e.info[0].starts_with("Q 가") && e.info[0].chars().count() == 350);
        assert!(e.info[1].starts_with("답변 · A 가") && e.info[2] == "출처 · review");
        let empty = &d.entries[1];
        assert!(empty.question.is_none() && empty.answer.is_none());
        assert!(empty.recommended.is_none() && empty.options.is_none());
    }

    #[test]
    fn a_list_that_goes_on_past_the_last_page_is_reported() {
        assert!(more(&json!({"items":[],"nextCursor":"next"})));
        assert!(more(&json!({"items":[],"cursor":"next"})));
        assert!(!more(&json!({"items":[],"nextCursor":null})) && !more(&json!({"items":[]})));
    }

    #[test]
    fn a_line_keeps_a_job_number_only_when_its_dispatch_agrees() {
        let (_, known) = board();
        let ids = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(
            known.line(&ids(&["job:1"]), &ids(&["worker:ctx_one"])),
            ["job:1", "worker:ctx_one"]
        );
        assert_eq!(
            known.line(&ids(&["job:2"]), &ids(&["worker:ctx_one"])),
            ["worker:ctx_one"]
        );
        assert_eq!(
            known.line(&ids(&["job:2", "job:7"]), &ids(&["worker:ctx_gone"])),
            ["job:2"]
        );
        assert!(known.line(&ids(&["job:7"]), &[]).is_empty());
    }

    #[test]
    fn unset_fields_are_left_out_of_the_reply() {
        let mut e = row(Kind::Page, "page:a.md".into(), "A", "areas", None);
        let plain = serde_json::to_value(&e).unwrap();
        for key in [
            "body",
            "verifiedAt",
            "appliedTo",
            "context",
            "projects",
            "slackUrls",
            "question",
            "answer",
            "recommended",
            "options",
        ] {
            assert!(plain.get(key).is_none(), "{key}");
        }
        e.body = Some("# A".into());
        e.verified_at = Some(1);
        e.applied_to = Some("a.md".into());
        e.context = Some("c".into());
        e.projects = Some(vec!["repo".into()]);
        let set = serde_json::to_value(&e).unwrap();
        assert_eq!(set["body"], "# A");
        assert_eq!(set["verifiedAt"], 1);
        assert_eq!(set["appliedTo"], "a.md");
        assert_eq!(set["context"], "c");
        assert_eq!(set["projects"][0], "repo");
    }

    #[test]
    fn originals_are_dropped_in_order_when_the_reply_would_be_too_large() {
        let page = |id: &str, kind: Kind, status: &str, at: i64, size: usize| {
            let mut e = row(kind, id.into(), id, status, Some(at));
            e.body = Some("가\n".repeat(size));
            e
        };
        let build = || Snapshot {
            entries: vec![
                page("page:kit/a.md", Kind::Page, knowledge::KIT, 9, 10),
                page("worker:ctx_a", Kind::Worker, "done", 8, 10),
                page("page:inbox/a.md", Kind::Inbox, "inbox", 7, 10),
                page("page:areas/old.md", Kind::Page, "areas", 1, 10),
                page("page:areas/new.md", Kind::Page, "areas", 2, 10),
                page("page:areas/huge.md", Kind::Page, "areas", 3, 100),
            ],
            ..Snapshot::default()
        };
        let kept = |d: &Snapshot| {
            let with = d.entries.iter().filter(|e| e.body.is_some());
            with.map(|e| e.id.clone()).collect::<Vec<_>>()
        };
        // Each body costs 50 bytes here. One is over the per-document cap, three fit the total.
        let mut d = build();
        let out = fit(&mut d, 150, 60, 1_000_000).unwrap();
        assert_eq!(
            kept(&d),
            ["page:inbox/a.md", "page:areas/old.md", "page:areas/new.md"]
        );
        assert_eq!(d.entries.len(), 6);
        assert_eq!(d.unavailable, [TRIMMED]);
        assert!(serde_json::from_slice::<V>(&out).is_ok());

        // Nothing is trimmed and nothing is reported when everything fits.
        let mut d = build();
        fit(&mut d, 10_000, 10_000, 1_000_000).unwrap();
        assert!(kept(&d).len() == 6 && d.unavailable.is_empty());

        // The reply itself is the last word: whole tiers go, templates first.
        let mut d = build();
        let all = serde_json::to_vec(&d).unwrap().len();
        let out = fit(&mut d, 10_000, 10_000, all - 1).unwrap();
        assert!(out.len() < all && !kept(&d).contains(&"page:kit/a.md".to_string()));
        assert!(kept(&d).contains(&"worker:ctx_a".to_string()));
        assert_eq!(d.unavailable, [TRIMMED]);
    }
    #[test]
    fn pending_jobs_keep_context_without_exporting_attachment_paths() {
        let mut board = Snapshot::default();
        let name = r#"@"/example/agent-session-attachments/fake/example.md""#;
        let body = "A".repeat(480) + name + "\nA final question";
        add_jobs(
            &mut board,
            &[json!({"number":4,"status":"needs_you","question":{"text":body,"gist":"Summary"}})],
        );
        let row = &board.entries[0];
        assert_eq!(row.context.as_deref(), Some("Summary"));
        assert!(
            row.question
                .as_deref()
                .unwrap()
                .ends_with("A final question")
        );
        assert!(!serde_json::to_string(row).unwrap().contains("/example"));
        assert!(row.links.iter().any(|id| id == "attachment:markdown"));
    }
}
