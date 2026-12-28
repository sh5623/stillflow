import Foundation

// The queue owns each answer. A Slack receipt supplies a destination only.
// Never decide that a batch is done from a single reply to its thread.
enum InterviewBatches {
  struct Member {
    let id: String
    let batch: Int
    let number: Int
    let total: Int
    let question: String
    let pending: Bool
    init?(_ item: [String: Any]) {
      guard item["kind"] as? String == "decision", let id = item["id"] as? String,
        let slot = item["interview"] as? [String: Any], let batch = slot["batch"] as? Int,
        batch > 0,
        let number = slot["number"] as? Int, let total = slot["total"] as? Int,
        (1...50).contains(total), (1...total).contains(number),
        let question = item["question"] as? String, !question.isEmpty
      else { return nil }
      self.id = id
      self.batch = batch
      self.number = number
      self.total = total
      self.question = question
      pending = ["asked", "blocking"].contains(item["status"] as? String ?? "")
    }
    func stamp(owner: String) -> String {
      SlackLedger.digest(
        [owner, id, String(batch), String(number), question].joined(separator: "|"))
    }
  }
  struct Match {
    let chat: String
    let at: Int
    let message: SlackMessage
  }
  static func matches(_ members: [Member], text: String) -> Bool {
    guard let total = members.first?.total, total == members.count,
      Set(members.map(\.number)).count == total,
      members.allSatisfy({ $0.batch == members.first?.batch && $0.total == total }),
      text.utf8.count <= 64000
    else { return false }
    let clean = text.replacingOccurrences(of: "**", with: "")
    let lines = clean.components(separatedBy: .newlines)
    var slots = [Int: String]()
    var current = 0
    for line in lines {
      if let m = line.firstMatch(of: /^\s*(?:❓\s*)?([0-9]{1,2})\s*[-.)·:—]\s+/), let n = Int(m.1) {
        if n == 1 && current == 0 {
          current = n
        } else if n == current + 1 {
          current = n
        } else if current > 0 {
          return false
        }
      }
      if current > 0 { slots[current, default: ""] += line + "\n" }
    }
    guard slots.count == total else { return false }
    return members.allSatisfy { m in
      let q = m.question.replacingOccurrences(of: "**", with: "").trimmingCharacters(
        in: .whitespacesAndNewlines)
      return !q.isEmpty && slots[m.number]?.contains(q) == true
    }
  }

  // A matching clock or title is insufficient. Read at most the last answer
  // of already tracked conversations, under the existing per-bot opt-in.
  @MainActor static func verified(
    _ members: [Member], owner: String, routes: SlackRouting, defaults: UserDefaults
  ) async throws -> Match? {
    guard let batch = members.first?.batch, members.contains(where: \.pending),
      batch > routes.now - SlackLedger.lifetime, batch <= routes.now + 60000,
      !routes.ledger.records.isEmpty, let source = Preferences.load(defaults)?.sources,
      source.ledgers, ThreadQuestions.eligible(source, LiveSources.load(defaults)),
      routes.bot == owner
    else { return nil }
    let raw = try await OrcaLink.command(["bot", "chats", "--bot", owner], timeout: 4)
    let chats = (raw["chats"] as? [[String: Any]] ?? []).compactMap {
      ThreadQuestions.Chat($0, now: routes.now)
    }
    var candidates = [Match]()
    for chat in chats where abs(chat.at - batch) < 1_800_000 {
      guard let key = try? SlackLedger.key("thread:" + chat.id, String(chat.at)),
        let receipt = routes.ledger.find(key, now: routes.now)
      else { continue }
      candidates.append(Match(chat: chat.id, at: chat.at, message: receipt.message))
    }
    guard candidates.count <= 8 else { return nil }
    var result: Match?
    for candidate in candidates {
      let response = try await OrcaLink.command(
        ["agent", "read", "orca_session_id:" + candidate.chat, "--limit", "1"], timeout: 3)
      guard response["orcaSessionId"] as? String == candidate.chat,
        let entries = response["entries"] as? [[String: Any]], entries.count == 1,
        entries[0]["role"] as? String == "assistant", entries[0]["kind"] as? String == "message",
        let text = entries[0]["text"] as? String, matches(members, text: text)
      else { continue }
      guard result == nil else { return nil }
      result = candidate
    }
    return result
  }

  static func owner(_ sources: Sources) throws -> String {
    guard sources.ledgers, let profile = sources.profile, Sources.profiles.contains(profile),
      let id = try OrcaLink.metadata(Sources.bots.appendingPathComponent(profile))["id"] as? String,
      UUID(uuidString: id) != nil
    else { throw ContinuityError.stale }
    return id
  }

  static func decorate(_ data: Data, sources: Sources, defaults: UserDefaults, links: [Int: Match])
    throws -> Data
  {
    guard let id = try? owner(sources),
      var root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      var items = root["entries"] as? [[String: Any]]
    else { return data }
    let flags = AnswerFlags.read(defaults, now: SlackLedger.now)
    var changed = false
    for i in items.indices {
      guard let m = Member(items[i]), m.pending, var slot = items[i]["interview"] as? [String: Any]
      else { continue }
      let stamp = m.stamp(owner: id)
      slot["stamp"] = stamp
      if (flags[stamp] ?? 0) > 0 { slot["handled"] = true }
      if let match = links[m.batch] {
        slot["route"] = SlackRouting.token(match.message, stamp: stamp)
      }
      items[i]["interview"] = slot
      changed = true
    }
    guard changed else { return data }
    root["entries"] = items
    return try JSONSerialization.data(withJSONObject: root)
  }

  @MainActor static func links(_ data: Data, sources: Sources, defaults: UserDefaults) async
    -> [Int: Match]
  {
    guard sources.ledgers, ThreadQuestions.eligible(sources, LiveSources.load(defaults)),
      let routes = SlackRouting.load(sources, now: SlackLedger.now), !routes.ledger.records.isEmpty,
      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let raw = json["entries"] as? [[String: Any]]
    else { return [:] }
    let batches = Dictionary(grouping: raw.compactMap(Member.init), by: \.batch)
    var found = [Int: Match]()
    for batch in batches.keys.sorted(by: >).filter({
      batches[$0]?.contains(where: \.pending) == true
    }).prefix(4) {
      if let result = try? await verified(
        batches[batch]!, owner: routes.bot, routes: routes, defaults: defaults)
      {
        found[batch] = result
      }
    }
    return found
  }

  @MainActor static func handle(
    _ command: String, _ body: [String: Any], monitor: Monitor, defaults: UserDefaults,
    current: () -> Bool
  ) async throws -> Any {
    let data = try await monitor.snapshot()
    let source = monitor.sources
    let owner = try owner(source)
    guard current(), let id = body["id"] as? String, let stamp = body["questionKey"] as? String,
      let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      let raw = json["entries"] as? [[String: Any]]
    else { throw ContinuityError.stale }
    let members = raw.compactMap(Member.init)
    guard
      let member = members.first(where: {
        $0.id == id && $0.pending && $0.stamp(owner: owner) == stamp
      })
    else { throw ContinuityError.stale }
    if command == "markQuestion", let handled = body["handled"] as? Bool {
      AnswerFlags.set(stamp, handled: handled, defaults: defaults, now: SlackLedger.now)
      return true
    }
    let link = try await OrcaLink.selected(defaults)
    guard current(), link.id == owner, !link.paused, link.slack == true,
      let routes = SlackRouting.load(source, now: SlackLedger.now),
      let match = try await verified(
        members.filter { $0.batch == member.batch }, owner: owner, routes: routes,
        defaults: defaults),
      current(), let expected = body["slackRoute"] as? String,
      expected == SlackRouting.token(match.message, stamp: stamp),
      (AnswerFlags.read(defaults, now: SlackLedger.now)[stamp] ?? 0) <= 0
    else { throw ContinuityError.stale }
    return try await SlackBridge.open(match.message)
  }
}
