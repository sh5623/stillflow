import Foundation

// Browsed explicitly, never a source of inferred questions, notifications or
// approvals. A result can be answered only in its own unchanged, single-run chat.
struct AutomationResult: Equatable {
  let bot: String
  let run: String
  let chat: String
  let at: Int
  let title: String
  let text: String
  let conversation: String
  let place: String
  var id: String { "automation:" + run }
  static func receiptKey(bot: String, run: String) -> String {
    "answer.automation." + SlackLedger.digest(bot + "|" + run)
  }
  var key: String { Self.receiptKey(bot: bot, run: run) }
  var stamp: String {
    SlackLedger.digest([bot, id, chat, String(at), place, text].joined(separator: "|"))
  }
  var thread: String { "thread:" + chat }
  var subject: String { "Orca · Run " + run }
  var message: SlackMessage?
  var resultEnabled = false
  var token: String? { message.map { SlackRouting.token($0, stamp: stamp) } }
  var delivery: String?
  var threadResult: String?

  // Reconstruct the original report only from Orca's current run history.
  // A later turn changes lastActivityAt, so remember the original clock and
  // opaque proofs, never the report, reply, destination, or chat ID.
  func remember(_ defaults: UserDefaults) {
    defaults.set(["at": at, "stamp": stamp, "route": token ?? ""] as [String: Any],
      forKey: key + ".original")
  }

  static func candidates(
    owner: String, automations: [[String: Any]], runs: [[String: Any]],
    chats: [[String: Any]], items: [[String: Any]], ledger: SlackLedger, now: Int,
    resultEnabled: Bool = false, interviewTimes: [Int] = [], defaults: UserDefaults? = nil
  ) -> [Self] {
    let byChat = Dictionary(grouping: chats) { $0["id"] as? String ?? "" }
    let byID = Dictionary(grouping: automations) { $0["id"] as? String ?? "" }
    let runChats = Dictionary(grouping: runs) { $0["chatSessionId"] as? String ?? "" }
    var registered = Set<String>()
    for item in items {
      if let chat = (item["chat"] as? [String: Any])?["id"] as? String { registered.insert(chat) }
      let question = item["question"] as? [String: Any]
      let asked = question?["asked"] as? [String: Any]
      if let actor = asked?["actor"] as? [String: Any], let chat = actor["chatId"] as? String {
        registered.insert(chat)
      }
    }
    return runs.compactMap { row -> Self? in
      guard row["status"] as? String == "completed", row["sessionKind"] as? String == "chat",
        row["trigger"] as? String == "scheduled",
        let id = row["id"] as? String, UUID(uuidString: id) != nil,
        let automation = row["automationId"] as? String, let parents = byID[automation],
        parents.count == 1, let config = parents[0]["bot"] as? [String: Any],
        config["botId"] as? String == owner, config["runsIn"] as? String == "new",
        let target = config["resultsTo"] as? [String: Any], let place = target["ref"] as? String,
        place.wholeMatch(of: /slack:T[A-Z0-9]{2,31}:D[A-Z0-9]{2,31}/) != nil,
        let chat = row["chatSessionId"] as? String, UUID(uuidString: chat) != nil,
        runChats[chat]?.count == 1,
        let matches = byChat[chat], matches.count == 1, matches[0]["home"] as? Bool == false,
        matches[0]["closed"] as? Bool == false, matches[0]["self"] as? Bool != true,
        let output = row["outputSnapshot"] as? [String: Any],
        output["format"] as? String == "plain_text", output["truncated"] as? Bool == false,
        let at = output["capturedAt"] as? Int, at > now - SlackLedger.lifetime, at <= now + 60000,
        let text = output["content"] as? String, !text.isEmpty, text.utf8.count <= 64000,
        let title = row["title"] as? String
      else { return nil }
      let savedKey = receiptKey(bot: owner, run: id)
      let delivery = defaults.flatMap {
        QuestionRoute.observed($0.string(forKey: savedKey), key: savedKey, defaults: $0)
      }
      let saved = delivery == nil ? nil : defaults?.dictionary(forKey: savedKey + ".original")
      let turn = InterviewBatches.Chat(matches[0], now: now)
      guard let original = saved?["at"] as? Int ?? turn?.at,
        original > now - SlackLedger.lifetime, at >= original, at - original <= 60000,
        delivery != nil || !registered.contains(chat),
        // This is an exclusion only. A potentially overlapping numbered
        // delivery stays with its own queue. Time never supplies a route.
        !interviewTimes.contains(where: {
          $0 >= (row["startedAt"] as? Int ?? original) - 1000 && $0 <= at + 60000
        }),
        let key = try? SlackLedger.key("thread:" + chat, String(original))
      else { return nil }
      var result = Self(
        bot: owner, run: id, chat: chat, at: original, title: title, text: text,
        conversation: matches[0]["title"] as? String ?? title, place: place,
        resultEnabled: resultEnabled, delivery: delivery)
      if let saved, saved["stamp"] as? String != result.stamp { return nil }
      let receipt = ledger.find(key, now: now)
      if delivery == nil {
        guard !ledger.posted(key), ledger.resultState(key) == nil, receipt?.answered != true,
          receipt != nil || !ledger.records.contains(where: { $0.key == key })
        else { return nil }
      }
      if let receipt {
        guard receipt.message.reference.hasPrefix(place + ":") else { return nil }
        result.message = receipt.message
        if let saved, saved["route"] as? String != result.token {
          result.message = nil
        } else {
          result.threadResult = ledger.resultState(key)?.rawValue
        }
      }
      return result
    }
  }

  @MainActor static func registrations(
    bot: String, read: ([String]) async throws -> [String: Any]
  ) async throws -> [[String: Any]] {
    let args = ["bot", "item", "list", "--bot", bot, "--all", "--limit", "100"]
    var jobs = [[String: Any]]()
    var seen = Set<String>()
    var page = args
    while true {
      let result = try await read(page)
      guard result["botId"] as? String == bot, let batch = result["items"] as? [[String: Any]],
        result["truncated"] as? Bool != true, result["cursor"] as? String == nil
      else { throw ContinuityError.stale }
      jobs += batch
      guard let next = result["nextCursor"], !(next is NSNull) else { return jobs }
      guard let cursor = next as? String, !cursor.isEmpty, !cursor.hasPrefix("-"),
        seen.insert(cursor).inserted, seen.count < 20
      else { throw ContinuityError.stale }
      page = args + ["--cursor", cursor]
    }
  }

  static func interviewTimes(_ base: URL) throws -> [Int] {
    let file = base.appendingPathComponent("state/interview-dm.json")
    guard FileManager.default.fileExists(atPath: file.path) else { return [] }
    let data = try AgentPicture.read(file, limit: 1_000_000)
    guard let map = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      let history = map["history"] as? [[String: Any]]
    else { throw ContinuityError.stale }
    let iso = ISO8601DateFormatter()
    let fractional = ISO8601DateFormatter()
    fractional.formatOptions.insert(.withFractionalSeconds)
    return history.compactMap { row in
      if let t = row["postedAt"] as? Int { return t }
      guard let s = row["postedAt"] as? String,
        let date = iso.date(from: s) ?? fractional.date(from: s)
      else { return nil }
      return Int(date.timeIntervalSince1970 * 1000)
    }
  }

  @MainActor static func recent(_ defaults: UserDefaults) async throws -> [Self] {
    guard Preferences.load(defaults)?.sources.orca == true else {
      throw ContinuityError.unavailable
    }
    let base = try OrcaLink.base(defaults)
    let link = try await OrcaLink.selected(defaults)
    guard !link.paused, link.slack == true else { throw ContinuityError.unavailable }
    let automations = try await OrcaLink.command(["automations", "list"])
    let runs = try await OrcaLink.command(["automations", "runs", "--limit", "100"])
    let jobs = try await registrations(bot: link.id) { try await OrcaLink.command($0) }
    let list = try await OrcaLink.command(["bot", "chats", "--bot", link.id])
    guard let config = automations["automations"] as? [[String: Any]],
      let history = runs["runs"] as? [[String: Any]],
      let chats = list["chats"] as? [[String: Any]],
      let sources = Preferences.load(defaults)?.sources,
      try OrcaLink.base(defaults) == base,
      let routes = SlackRouting.load(sources, now: SlackLedger.now),
      routes.bot == link.id, !routes.receiptFailure
    else { throw ContinuityError.stale }
    return candidates(
      owner: link.id, automations: config, runs: history, chats: chats, items: jobs,
      ledger: routes.ledger, now: routes.now,
      resultEnabled: (try? SlackBridge(home: base, id: link.id).supportsResults) == true,
      interviewTimes: sources.ledgers ? try interviewTimes(base) : [], defaults: defaults)
  }

  @MainActor static func verify(
    _ defaults: UserDefaults, id: String, stamp: String?, viewing: Bool = false
  ) async throws
    -> Self
  {
    let matches = try await recent(defaults).filter { $0.id == id && $0.stamp == stamp }
    guard matches.count == 1, let run = matches.first, viewing || run.delivery == nil
    else { throw ContinuityError.stale }
    return run
  }
}
