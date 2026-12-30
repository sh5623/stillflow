import Foundation

// Decode only identity and state. No titles, prompts or answers are retained.
struct PendingWork {
  enum Feed: CaseIterable { case manual, claude, codex, orca, agent, interviews }
  struct Item: Decodable, Sendable {
    struct Interview: Decodable, Sendable {
      let batch: Int
      let handled: Bool?
    }
    let interview: Interview?
    let id: String
    let state: String?
    let status: String?
    let kind: String?
    let links: [String]?
    let replyEvent: String?
    let linkedEvent: String?
    let questionRevision: String?
    let delivery: String?
    let promptIDs: [String]?
    let space: String?
    let stage: String?
  }
  struct Source: Decodable, Sendable {
    let entries: [Item]?
    let rows: [Item]?
    let unavailable: [String]
    let limited: Bool?
    let orcaLimited: Bool?
    static let empty = Source(entries: [], rows: [], unavailable: [], limited: false, orcaLimited: false)
  }
  struct Manual: Decodable {
    let tasks: [Item]
    let personal: Bool
  }
  struct Group {
    var pending = [String: String]()
    var reliable = true
    var cleared = Set<String>()
    var receipts = Set<String>()
    var count: Int { Set(pending.keys.map { $0.components(separatedBy: "|").first! }).count }
  }
  var groups = [Feed: Group]()
  let partial: Bool
  init(pulse: Source?, snapshot: Source?, book: Data?, personal: Bool = true) {
    partial = pulse == nil || pulse?.limited == true || pulse?.unavailable.isEmpty == false
      || snapshot == nil || snapshot?.unavailable.isEmpty == false
    // Codex file coverage is not a reason to mute other providers.
    let orcaLimited = pulse?.orcaLimited ?? pulse?.limited ?? false
    for source in Feed.allCases { groups[source] = Group() }
    for (label, feed) in [
      ("claude", Feed.claude), ("codex", .codex), ("orca", .orca), ("agent", .agent),
    ] {
      groups[feed]?.reliable =
        pulse != nil && pulse?.unavailable.contains(label) == false
        && (!orcaLimited || (feed != .agent && feed != .orca))
    }
    groups[.interviews]?.reliable =
      snapshot != nil
      && !(snapshot?.unavailable.contains(where: { $0.contains("interview") || $0 == "실행 장부" })
        ?? true)
    if snapshot == nil || snapshot?.unavailable.contains("에이전트 작업·위임") == true {
      groups[.agent]?.reliable = false
    }
    var waiting = Set<String>()
    var accepted = Set<String>()
    for item in snapshot?.entries ?? [] where item.kind == "job" && item.status == "needs_you" {
      waiting.insert(item.id)
      let event = (item.replyEvent ?? item.linkedEvent)?.split(separator: ".").dropLast().joined(
        separator: ".")
      groups[.agent]?.pending[item.id] = event?.isEmpty == false ? event : "waiting"
    }
    for item in pulse?.rows ?? [] {
      let feed: Feed
      if item.id.hasPrefix("codex:") {
        feed = .codex
      } else if item.id.hasPrefix("claude:") {
        feed = .claude
      } else if item.id.hasPrefix("orca:") {
        feed = .orca
      } else if item.id.hasPrefix("job:") {
        feed = .agent
      } else {
        continue
      }
      if feed == .agent, item.delivery == "accepted" {
        waiting.insert(item.id)
        accepted.insert(item.id)
        groups[feed]?.pending[item.id] = nil
        groups[feed]?.cleared.insert(item.id)
        continue
      }
      if item.state != "reply" {
        groups[feed]?.pending[item.id] = nil
        groups[feed]?.cleared.insert(item.id)
        continue
      }
      // A returned receipt counts for inspection. Only a fresh request
      // should notify, including when it arrives in the same refresh.
      if feed == .agent, item.delivery != nil { groups[feed]?.receipts.insert(item.id) }
      if feed == .agent, let revision = item.questionRevision {
        waiting.insert(item.id)
        groups[feed]?.pending[item.id] = revision.split(separator: ".").dropLast().joined(
          separator: ".")
      } else if feed == .codex, let prompts = item.promptIDs, !prompts.isEmpty {
        // Treat each call/index as one generation; resolving part of a set is silent.
        for key in prompts { groups[feed]?.pending[item.id + "|" + key] = "pending" }
      } else if groups[feed]?.pending[item.id] == nil {
        groups[feed]?.pending[item.id] = "waiting"
      }
    }
    for item in snapshot?.entries ?? []
    where item.kind == "decision" && (item.status == "asked" || item.status == "blocking") {
      let jobs = (item.links ?? []).filter { $0.hasPrefix("job:") }
      if item.status == "blocking", jobs.count == 1, let id = jobs.first, waiting.contains(id),
        groups[.agent]?.pending[id] != nil || accepted.contains(id)
      {
        continue
      }
      if item.interview?.handled == true { continue }
      let key = item.interview.map { "batch:" + String($0.batch) } ?? item.id
      groups[.interviews]?.pending[key] = "waiting"
    }
    if let book {
      if let library = try? JSONDecoder().decode(Manual.self, from: book) {
        for item in library.tasks
        where item.stage == "reply" && (item.space == "work" || (personal && library.personal)) {
          groups[.manual]?.pending[item.id] = "waiting"
        }
      } else {
        groups[.manual]?.reliable = false
      }
    }
  }
}

struct ReminderState {
  // A partially visible window or a second monitor does not mean the user is looking at it.
  static func viewed(active: Bool, key: Bool, visible: Bool, minimized: Bool) -> Bool {
    active && key && visible && !minimized
  }
  private var ledgers = [PendingWork.Feed: AttentionLedger]()
  private var counts = [PendingWork.Feed: Int]()
  // A confirmed return to working re-arms even a short-lived, unnumbered
  // terminal wait. Merely disappearing during a refresh does not.
  private struct Cycle {
    var event: String?
    var generation = UUID().uuidString
    var lastSeen: Date
  }
  private var cycles = [String: Cycle]()
  private mutating func generations(_ group: PendingWork.Group, now: Date) -> [String: String] {
    guard group.reliable else { return [:] }
    for id in group.cleared { cycles[id] = nil }
    var result = group.pending
    for (id, version) in group.pending where !id.contains("|") {
      var cycle = cycles[id] ?? Cycle(lastSeen: now)
      cycle.lastSeen = now
      if version != "waiting" {
        // Live state can arrive before the job's event id. Bind an initial
        // event silently and advance only when an existing one changes.
        if let prior = cycle.event, prior != version { cycle.generation = version }
        cycle.event = version
      }
      cycles[id] = cycle
      result[id] = cycle.generation
    }
    return result
  }
  mutating func update(_ work: PendingWork, now: Date, visible: Bool, botNotices: Bool) -> (
    count: Int, alert: Bool
  ) {
    cycles = cycles.filter { now.timeIntervalSince($0.value.lastSeen) < 3600 }
    var alert = false
    for (source, group) in work.groups {
      var ledger =
        ledgers[source] ?? AttentionLedger(grace: (source == .claude || source == .orca) ? 15 : 0)
      let silent =
        visible
        || (!botNotices && (source == .agent || source == .interviews))
      let changed = ledger.apply(
        generations(group, now: now), now: now, reliable: group.reliable, foreground: silent)
      ledgers[source] = ledger
      if group.reliable { counts[source] = group.count }
      if !silent && changed.contains(where: { !group.receipts.contains($0) }) { alert = true }
    }
    return (counts.values.reduce(0, +), alert)
  }
}
