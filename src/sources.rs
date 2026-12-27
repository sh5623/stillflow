use super::{Entry, Kind, Snapshot, bot_profile};
use chrono::{DateTime, NaiveDate, Utc};
use regex::Regex;
use serde_json::Value as V;
use std::{fs, path::Path, sync::LazyLock, time::Duration};
use tokio::{process::Command, time::timeout};

pub(super) fn s(value: &V) -> &str {
    value.as_str().unwrap_or_default()
}
pub(super) fn array(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn date(v: &str) -> Option<i64> {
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
pub(super) fn row(kind: Kind, id: String, title: &str, status: &str, at: Option<i64>) -> Entry {
    Entry {
        kind,
        id,
        title: text(title),
        status: status.into(),
        at,
        info: vec![],
        links: vec![],
        slack_urls: None,
        next: None,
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
    fn note(&mut self, v: &str) {
        if !v.trim().is_empty() {
            self.info.push(text(v))
        }
    }
    fn link(&mut self, v: String) {
        if !self.links.contains(&v) {
            self.links.push(v)
        }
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
fn add_jobs(d: &mut Snapshot, items: &[V]) {
    for x in items {
        let id = format!("job:{}", x["number"]);
        let mut job = row(
            Kind::Job,
            id.clone(),
            s(&x["title"]),
            s(&x["status"]),
            time(&x["lastActivityAt"]),
        );
        job.note(s(&x["wait"]["text"]));
        job.note(s(&x["question"]["text"]));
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
                        existing.info = info
                    } else {
                        info.retain(|v| !existing.info.contains(v));
                        existing.info.append(&mut info)
                    }
                } else {
                    d.entries.push(w)
                }
            }
        }
        d.entries.push(job);
    }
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
fn knowledge(d: &mut Snapshot, root: &Path) {
    for area in [
        "areas", "loops", "judgment", "lessons", "evals", "inbox", "",
    ] {
        if !area.is_empty() && !root.join(area).symlink_metadata().is_ok_and(|m| m.is_dir()) {
            continue;
        }
        let Ok(dir) = fs::read_dir(root.join(area)) else {
            d.unavailable.push(format!("work-brain/{area}"));
            continue;
        };
        for file in dir.flatten() {
            let name = file.file_name().to_string_lossy().into_owned();
            if !name.ends_with(".md")
                || name == "README.md"
                || !file.file_type().is_ok_and(|t| t.is_file())
            {
                continue;
            }
            let path = if area.is_empty() {
                name.clone()
            } else {
                format!("{area}/{name}")
            };
            if !file.metadata().is_ok_and(|m| m.len() <= 8_000_000) {
                d.unavailable.push(path);
                continue;
            }
            let Ok(raw) = fs::read_to_string(file.path()) else {
                d.unavailable.push(path);
                continue;
            };
            let title = raw
                .lines()
                .find_map(|l| l.strip_prefix("# "))
                .unwrap_or(&name);
            let at = raw
                .lines()
                .take(10)
                .find_map(|l| l.strip_prefix("updated:").and_then(|s| date(s.trim())))
                .or_else(|| {
                    file.metadata()
                        .ok()?
                        .modified()
                        .ok()
                        .map(|t| DateTime::<Utc>::from(t).timestamp_millis())
                });
            let mut e = row(
                if area == "inbox" {
                    Kind::Inbox
                } else {
                    Kind::Page
                },
                format!("page:{path}"),
                title,
                if area.is_empty() { "문서" } else { area },
                at,
            );
            e.note(&path);
            if area == "inbox" {
                // "- 작업: #1 · ctx_…" in the inbox template names the job a candidate came from.
                static FROM: LazyLock<Regex> =
                    LazyLock::new(|| Regex::new(r"#([0-9]+)|\b(ctx_[0-9A-Za-z_-]+)").unwrap());
                for line in raw
                    .lines()
                    .filter(|l| l.trim_start().starts_with("- 작업:"))
                {
                    for found in FROM.captures_iter(line) {
                        if let Some(n) = found.get(1) {
                            e.link(format!("job:{}", n.as_str()))
                        } else if let Some(w) = found.get(2) {
                            e.link(format!("worker:{}", w.as_str()))
                        }
                    }
                }
            }
            for part in raw.split("[[").skip(1) {
                if let Some((name, _)) = part.split_once("]]") {
                    let stem = name.split(['|', '#']).next().unwrap_or_default();
                    if !stem.is_empty() {
                        e.link(format!("wiki:{stem}"))
                    }
                }
            }

            d.entries.push(e)
        }
    }
}
fn questions(d: &mut Snapshot, queue: &[V]) {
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

        d.entries.push(e);
    }
}
pub async fn snapshot(options: super::Sources) -> Snapshot {
    let mut d = Snapshot::default();
    if options.orca || options.ledgers {
        if let Some((dir, bot)) = bot_profile(options.profile.as_deref()) {
            if options.orca {
                if let Some(data) = items(&bot).await.filter(|v| v["items"].is_array()) {
                    let jobs = array(&data["items"]);
                    add_jobs(&mut d, jobs);
                    for j in jobs {
                        let Some(n) = j["number"].as_u64() else {
                            continue;
                        };
                        let branches:Vec<_>=array(&j["links"]).iter().filter(|v|v["kind"]=="dispatch").map(|v|{
                        serde_json::json!({"worker":format!("worker:{}",s(&v["ref"])),"agent":v["agent"].as_str(),"report":v["report"]["subject"].as_str()})
                    }).collect();
                        d.traces.push(serde_json::json!({"job":format!("job:{n}"),"created":time(&j["createdAt"]),"request":j["request"].as_str(),"goal":j["goal"].as_str(),"branches":branches}));
                    }
                } else {
                    d.unavailable.push("에이전트 작업·위임".into())
                }
            }
            if options.ledgers {
                let state = dir.join("state");
                if state.symlink_metadata().is_ok_and(|m| m.is_dir()) {
                    let queue = rows(&mut d, &state, "interview-queue.json", "items");
                    questions(&mut d, &queue);
                } else {
                    d.unavailable.push("실행 장부".into())
                }
            }
        } else {
            d.unavailable.push("에이전트 작업·위임".into())
        }
    }
    if let Some(root) = options.folder {
        if root.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            knowledge(&mut d, &root)
        } else {
            d.unavailable.push("work-brain".into())
        }
    }
    d.entries
        .sort_by(|a, b| b.at.cmp(&a.at).then(a.id.cmp(&b.id)));
    d.checked = Utc::now().timestamp_millis();
    d
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn questions_only_export_slack_permalinks_without_query_parameters() {
        let mut board = Snapshot::default();
        questions(
            &mut board,
            &[
                json!({"id":"one","topic":"Release","status":"open","blocking":true,"ref":"https://example.slack.com/archives/T1/p22?private=unused"}),
            ],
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
            profile: None,
        })
        .await;
        assert!(
            board.entries.is_empty() && board.traces.is_empty() && board.unavailable.is_empty()
        );
    }
}
