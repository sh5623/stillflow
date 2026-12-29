import Foundation

// This suite uses a synthetic bot and a temporary ledger. No real messages.
@MainActor enum SlackResultCheck {
  static func run() async throws {
    let check = ContinuityCheck.check
    let bot = UUID().uuidString
    let chat = UUID().uuidString
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: root) }
    let marker = root.appendingPathComponent("enabled")
    try Data("v6".utf8).write(to: marker)
    let suite = "test.stillflow.result." + UUID().uuidString
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }
    let now = 1_800_000_030_000
    let address = "slack:T000:D123:1800000000.000001"
    let first = SlackMessage(address + ":1800000001.000002")!
    let second = SlackMessage(address + ":1800000002.000003")!
    let resultRef = address + ":1800000003.000004"
    let title = "Gallery"
    var item = QuestionRoute.VerifiedJob(
      binding: SlackRouting.Binding([
        "bot": bot, "chat": UUID().uuidString, "asker": chat, "event": "ev", "version": 8,
      ])!,
      title: title, question: "Choose", conversation: "Planning")
    let request = ["job:7", "ev", "8"]
    let key = try SlackLedger.key(request[0], request[1])
    let answer = "Private owner answer"
    let summary = "Cover updated"
    var postCalls = 0
    var caller = chat
    var shouldFail = false
    func mock(_ args: [String], _ input: Data) throws -> [String: Any] {
      if args == ["bot", "chats"] {
        return ["chats": [["id": caller, "closed": false, "self": true]]]
      }
      postCalls += 1
      check(
        args == ["slack", "post", address, "--text-file", "-"],
        "only the verified thread root receives a post")
      check(input == Data(summary.utf8), "only the bot result travels through stdin")
      if shouldFail { throw SlackLedger.Failure.unavailable }
      return ["target": ["ref": resultRef]]
    }
    func publish(_ args: [String], body: String = "Cover updated", at: Int = 1_800_000_030_000)
      throws -> SlackResult.State
    {
      try SlackResult.publish(
        directory: root, request: args, input: Data(body.utf8), command: mock, clock: { at })
    }
    try SlackLedger.update(root, args: ["link", request[0], request[1], first.reference], now: now)
    func preview() throws -> QuestionRoute.Preview {
      try .init(target: .item(7, item), text: answer)
    }
    check(try preview().target.threadResult == nil, "Orca-only reply needs no helper")
    item.original = first
    check(
      try preview().target.threadResult == nil,
      "legacy bot instructions never silently enable result posting")
    item.resultEnabled = true
    let review = try preview()
    check(
      review.review["report"] as? String == "dm" && !review.message.contains("slack:"),
      "review shows the original DM without embedding routing addresses")
    check(
      (try? publish(request)) == nil && postCalls == 0, "a Slack link alone never permits a result")
    var orcaCalls = 0
    for _ in 0..<2 {
      let response = try await QuestionRoute.deliver(
        review, token: review.token, defaults: defaults,
        verify: { review.target },
        reserve: { owner, route in
          check(owner == bot, "reservation belongs to this bot")
          try SlackLedger.transaction(root) { try $0.requestResult(route, now: now) }
        },
        send: { args in
          orcaCalls += 1
          check(
            args == [
              "agent", "send", "orca_session_id:" + chat, "--text",
              "Stillflow · Orca #7 · ev · v8\n" + answer,
            ],
            "one reviewed answer goes only to the verified asking chat")
          return ["status": "accepted", "receipt": ["orcaSessionId": chat, "requestId": "ok"]]
        })
      check(response.status == "accepted", "Orca acceptance is separate from a Slack result")
    }
    check(orcaCalls == 1 && postCalls == 0, "repeated confirmation never sends twice")
    let captured = SlackLedger.now
    let recent = QuestionRoute.AnswerIndex.summary(bot, ledger:try SlackLedger.read(root),defaults:defaults,now:captured)
    let reduced = String(decoding:try JSONSerialization.data(withJSONObject: recent),as:UTF8.self)
    check(recent.count == 1 && recent[0]["id"] as? String == "job:7"
      && !reduced.contains(answer) && !reduced.contains(chat) && !reduced.contains(address)
      && QuestionRoute.AnswerIndex.read("unrelated",defaults:defaults,now:captured).isEmpty
      && QuestionRoute.AnswerIndex.read(bot,defaults:defaults,now:captured+31*SlackLedger.lifetime).isEmpty,
      "scoped recent answers contain no plaintext, route or cross-bot data")
    caller = UUID().uuidString
    check((try? publish(request)) == nil, "another chat cannot post the result")
    caller = chat
    for bad in [
      ["job:8", "ev", "8"], ["job:7", "new", "8"], ["job:7", "ev", "9"],
      ["job:7", "ev", "8", address],
    ] {
      check((try? publish(bad)) == nil, "reject other items, revisions and supplied destinations")
    }
    for bad in [
      "", "<!channel>", "<@U123>", "slack:T000:D123", String(repeating: "a", count: 1801),
    ] {
      check((try? publish(request, body: bad)) == nil, "unsafe or oversized result rejected")
    }
    check(
      (try? publish(request, at: now + SlackLedger.lifetime)) == nil && postCalls == 0,
      "expired route cannot be used")
    check(try publish(request) == .posted, "one matching Slack reply confirmed")
    check((try? publish(request)) == nil && postCalls == 1, "result is consumed before posting")
    let storage = try String(
      contentsOf: root.appendingPathComponent("routes.json"), encoding: .utf8)
    check(
      !storage.contains(answer) && !storage.contains(summary) && !storage.contains(chat),
      "no owner text, result text or raw Orca session in the ledger")
    let ledger = try SlackLedger.read(root)
    check(
      ledger.resultState(key) == .posted && ledger.find(key, now: now)?.answered == false,
      "the bot result is never treated as a new owner answer")
    // Reproduce an Orca queue that receives the answer before the DM link.
    var delayedItem = item
    delayedItem.original = nil
    delayedItem.allowLateDM = true
    let offered = try QuestionRoute.Preview(target: .item(12, delayedItem), text: answer)
    let late = offered.confirmingLateDM(true)
    check(
      offered.report == nil && offered.subject.hasPrefix("Orca #")
        && offered.review["lateSubject"] as? String == late.subject && late.report != nil
        && offered.token == late.token,
      "a missing DM defaults to an Orca-only reply and shows the optional header")
    let lateKey = try SlackLedger.key("job:12", "ev")
    let lateArgs = ["job:12", "ev", "8"]
    check(
      late.review["report"] as? String == "awaitingDM" && late.subject.hasPrefix("Stillflow · "),
      "a queued answer requests a report before the receipt arrives")
    delayedItem.previousLink = true
    check(
      QuestionRoute.Destination.item(12, delayedItem).threadResult == nil,
      "no delayed substitution for an expired link")
    let originalRef = address + ":1800000002.000006"
    var lateSends = 0
    _ = try await QuestionRoute.deliver(
      late, token: late.token, defaults: defaults,
      verify: { late.target },
      reserve: { _, route in
        try SlackLedger.transaction(root) { try $0.requestResult(route, now: now) }
      },
      send: { args in
        lateSends += 1
        check(args.last == late.message, "the reviewed question identity reaches the bot once")
        return ["status": "accepted", "receipt": ["orcaSessionId": chat, "requestId": "late"]]
      })
    let waiting = try SlackLedger.read(root)
    check(
      waiting.resultState(lateKey) == .awaitingDM && (try? publish(lateArgs)) == nil,
      "missing receipts produce no Slack post")
    var different = waiting
    try different.apply(
      ["link", "job:12", "ev", originalRef.replacingOccurrences(of: "D123", with: "C123")], now: now
    )
    check(
      (try? different.reserveResult(chat: chat, request: lateArgs, now: now)) == nil,
      "a late receipt must not expand the audience")
    var expired = waiting
    try expired.apply(
      ["link", "job:12", "ev", "slack:T000:D123:1800086431.000009"],
      now: now + SlackLedger.lifetime + 1000)
    check(
      (try? expired.reserveResult(
        chat: chat, request: lateArgs, now: now + SlackLedger.lifetime + 1000)) == nil,
      "expired intent cannot follow a new link")
    try SlackLedger.update(root, args: ["link", "job:12", "ev", originalRef], now: now)
    check(
      try SlackLedger.read(root).resultState(lateKey) == .requested,
      "link received while answer was queued")
    var replaced = try SlackLedger.read(root)
    let later = now + SlackLedger.lifetime - 10_000
    try replaced.apply(
      ["link", "job:12", "ev", "slack:T000:D123:1800086419.000009"], now: later)
    check(
      (try? replaced.reserveResult(chat: chat, request: lateArgs, now: later)) == nil,
      "replacing an expired original cannot inherit the late permission")
    check(
      (try? publish(["job:12", "ev", "9"])) == nil
        && (try? publish(["job:12", "other", "8"])) == nil,
      "no result for an unrelated question generation")
    caller = UUID().uuidString
    check((try? publish(lateArgs)) == nil, "late DM cannot be used by a different chat")
    caller = chat
    check(try publish(lateArgs) == .posted, "delayed DM result posted once in the original thread")
    check(
      (try? publish(lateArgs)) == nil && lateSends == 1 && postCalls == 2,
      "no duplicate after late receipt")
    let reloaded = try SlackLedger.read(root)
    check(reloaded.resultState(lateKey) == .posted, "late delivery status survives restart")
    let run = AutomationResult(
      bot: bot, run: UUID().uuidString, chat: chat, at: now, title: title, text: "Anything",
      conversation: "Scheduled", place: "slack:T000:D123", message: second, resultEnabled: true)
    let automation = try QuestionRoute.Preview(target: .automation(run), text: answer)
    let runRequest = ["run:" + run.run]
    let runRoute = automation.target.threadResult!
    try SlackLedger.update(
      root, args: ["link", run.thread, String(now), second.reference], now: now)
    try SlackLedger.transaction(root) { try $0.requestResult(runRoute, now: now) }
    shouldFail = true
    check(try publish(runRequest) == .uncertain, "a timeout is never success")
    check((try? publish(runRequest)) == nil && postCalls == 3, "a timeout never posts again")
    check(
      SlackResult.receipt(["queued": true, "target": ["ref": resultRef]], for: first, now: now)
        == .queued,
      "queued posts stay unconfirmed")
    check(
      SlackResult.receipt(["target": ["ref": address]], for: first, now: now) == .uncertain
        && SlackResult.receipt(
          ["target": ["ref": resultRef.replacingOccurrences(of: "D123", with: "D999")]], for: first,
          now: now) == .uncertain,
      "wrong thread or earlier ref is not proof of posting")
  }
}
