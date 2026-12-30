import Foundation

@main enum PendingWorkCheck {
  static func check(_ pass: Bool, _ name: String) {
    precondition(pass, name)
    print("OK · " + name)
  }
  static func main() throws {
    check(
      !ReminderState.viewed(active: false, key: false, visible: true, minimized: false),
      "partially visible background window still alerts")
    check(
      !ReminderState.viewed(active: true, key: false, visible: true, minimized: false),
      "non-key window still alerts")
    check(
      !ReminderState.viewed(active: true, key: true, visible: true, minimized: true),
      "minimized window still alerts")
    check(
      ReminderState.viewed(active: true, key: true, visible: true, minimized: false),
      "frontmost task window stays quiet")
    let start = Date()
    func read(
      _ rows: [[String: Any]], _ entries: [[String: Any]] = [], offline: [String] = [],
      book: Data? = nil
    ) throws -> PendingWork {
      func source(_ items: [[String: Any]], _ key: String, _ unavailable: [String]) throws
        -> PendingWork.Source
      {
        let body = try JSONSerialization.data(withJSONObject: [
          key: items, "unavailable": unavailable,
        ])
        return try JSONDecoder().decode(PendingWork.Source.self, from: body)
      }
      return PendingWork(
        pulse: try source(rows, "rows", offline), snapshot: try source(entries, "entries", []),
        book: book)
    }
    var state = ReminderState()
    let empty = try read([])
    func sample(_ work: PendingWork, _ seconds: Double, visible: Bool = false, bots: Bool = true)
      -> (count: Int, alert: Bool)
    {
      state.update(work, now: start.addingTimeInterval(seconds), visible: visible, botNotices: bots)
    }
    check(sample(empty, 0) == (0, false), "startup is quiet")
    let agent: [String: Any] = [
      "id": "job:10", "kind": "job", "status": "needs_you", "replyEvent": "question.1",
    ]
    let block: [String: Any] = [
      "id": "decision:4", "kind": "decision", "status": "blocking", "links": ["job:10"],
    ]
    let live = [["id": "job:10", "state": "reply"]]
    check(
      try sample(read(live, [agent, block]), 4) == (1, true),
      "related blocking decision counted once")
    check(try sample(read(live, [agent, block]), 7) == (1, false), "no duplicate on next refresh")
    for delivery in ["accepted", "responded", "uncertain", "processingFailed", "processingUnknown"] {
      let sent: [[String: Any]] = [
        ["id": "job:10", "state": "reply", "delivery": delivery, "questionRevision": "question.1"]
      ]
      let group = try read(sent, [agent, block]).groups[.agent]!
      let interviews = try read(sent, [agent, block]).groups[.interviews]!
      check(
        group.count == (delivery == "accepted" ? 0 : 1)
          && interviews.count == 0,
        "a still-open question returns for inspection when processing ends or is unknown")
    }
    let asyncQ: [String: Any] = [
      "id": "codex:example", "state": "reply", "promptIDs": ["one", "two"],
    ]
    check(
      try sample(read([asyncQ], [], offline: ["agent"]), 9) == (2, true),
      "working source survives another outage")
    var part = asyncQ
    part["promptIDs"] = ["one"]
    check(try sample(read([part]), 10) == (1, false), "answering one of two questions is quiet")
    var next = agent
    next["replyEvent"] = "other.2"
    check(
      try sample(read(live, [next]), 12, bots: false) == (1, false),
      "mute connected bots, keep count")
    check(try sample(read(live, [next]), 17) == (1, false), "unmuting has no backlog")
    let wait = try read([["id": "claude:helper", "state": "reply"]])
    check(sample(wait, 20) == (1, false), "terminal grace starts silently")
    check(sample(wait, 36) == (1, true), "persistent terminal wait alerts")
    check(sample(empty, 40) == (0, false), "completion clears count")
    let working = try read([["id": "claude:helper", "state": "running"]])
    _ = sample(working, 41)
    _ = sample(wait, 42)
    check(sample(wait, 58) == (1, true), "a new terminal wait after genuine progress alerts")
    let pulseOnly = try read([["id": "job:20", "state": "reply"]])
    check(sample(pulseOnly, 60) == (1, true), "pulse arrives before snapshot")
    let withEvent = try read(
      [["id": "job:20", "state": "reply"]],
      [["id": "job:20", "kind": "job", "status": "needs_you", "replyEvent": "sample.3"]])
    check(sample(withEvent, 63) == (1, false), "late event metadata stays silent")
    do {
      var receipts = ReminderState()
      func observe(_ status: String?, _ event: String, _ seconds: Double) throws -> (Int, Bool) {
        var row = ["id": "job:10", "state": "reply", "questionRevision": event]
        row["delivery"] = status
        return receipts.update(
          try read([row]), now: start.addingTimeInterval(seconds), visible: false, botNotices: true)
      }
      _ = try observe(nil, "ask.1", 0)
      check(try observe("accepted", "ask.1", 3) == (0, false), "active processing is quiet")
      check(try observe("responded", "ask.2", 6) == (1, false),
        "a receipt back for inspection is not a second request")
      check(try observe(nil, "followup.3", 9) == (1, true), "a new event still alerts")
    }
    var clean = ReminderState()
    _ = clean.update(empty, now: start, visible: false, botNotices: true)
    let raw = try JSONSerialization.data(withJSONObject: [
      "unavailable": [], "limited": true, "rows": [asyncQ],
    ])
    let partial = PendingWork(
      pulse: try JSONDecoder().decode(PendingWork.Source.self, from: raw), snapshot: .empty,
      book: nil)
    check(
      clean.update(partial, now: start.addingTimeInterval(9), visible: false, botNotices: true) == (
        1, true
      ), "limited Orca results do not suppress Codex")
    let partialCodex = try JSONSerialization.data(withJSONObject: [
      "unavailable": [], "limited": true, "orcaLimited": false, "rows": [asyncQ],
    ])
    let coverage = PendingWork(
      pulse: try JSONDecoder().decode(PendingWork.Source.self, from: partialCodex),
      snapshot: .empty, book: nil)
    check(coverage.partial && coverage.groups[.orca]?.reliable == true
      && coverage.groups[.codex]?.count == 1, "partial reads keep verified waits and independent feeds")
    check(!empty.partial && partial.partial, "partial menu indicator clears after recovery")
    let manual = try JSONSerialization.data(withJSONObject: [
      "personal": false,
      "tasks": [
        ["id": "sf:personal", "stage": "reply", "space": "personal"],
        ["id": "sf:work", "stage": "reply", "space": "work"],
      ],
    ])
    check(
      try sample(read([], book: manual), 75, visible: true) == (1, false),
      "hidden personal work excluded, foreground quiet")
    let suppressed = try read(
      [],
      [
        ["id": "decision:1", "kind": "decision", "status": "answered"],
        ["id": "hint", "kind": "inbox", "status": "inbox"],
      ])
    check(sample(suppressed, 80) == (0, false), "learning never produces a reply alert")
    let q1: [String: Any] = [
      "id": "decision:one", "kind": "decision", "status": "asked",
      "interview": ["batch": 11, "number": 1, "total": 2],
    ]
    var q2 = q1
    q2["id"] = "decision:two"
    q2["interview"] = ["batch": 11, "number": 2, "total": 2]
    check(try sample(read([], [q1, q2]), 84) == (1, true), "one alert for a numbered interview")
    check(try sample(read([], [q2]), 87) == (1, false), "a partial answer keeps the original count")
    q2["interview"] = ["batch": 11, "number": 2, "total": 2, "handled": true] as [String: Any]
    check(try sample(read([], [q2]), 90) == (0, false), "only the remaining question is marked")
    for text in ["If you like, reply yes.", "답해 주세요.", "결정 필요: 계속할까요?", "続けますか？"] {
      let old: [String: Any] = [
        "id": "thread:one", "state": "reply", "questionKey": "legacy", "title": text,
      ]
      check(
        try sample(read([old]), 100) == (0, false),
        "no badge for inferred text, even from stale input")
    }
    let registered: [String: Any] = [
      "id": "job:88", "kind": "job", "status": "needs_you", "replyEvent": "ask.7", "title": "用途",
    ]
    check(
      try sample(read([], [registered]), 101) == (1, true),
      "native registration is enough without a question mark")
    check(try sample(read([], [registered]), 102) == (1, false), "no duplicate on refresh")
    check(
      try sample(read([["id": "job:88", "state": "done"]], [registered]), 103) == (0, false),
      "completed live work clears the old snapshot")
  }
}
