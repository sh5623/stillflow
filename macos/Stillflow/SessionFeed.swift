import Foundation

// No session paths, commands, profile selectors or read offsets are accepted from web content.
// A new feed is constructed whenever a source is changed.
actor SessionFeed {
  private let options: LiveSources
  private let sources: Sources
  private var state = Data("{}".utf8)
  private var inFlight: Task<(String, Data), Error>?

  func markQuestion(id: String, stamp: String, handled: Bool) async throws {
    let json = try await read()
    let pulse = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
    let list = pulse?[handled ? "rows" : "handled"] as? [[String: Any]] ?? []
    guard id.hasPrefix("job:"),
      list.contains(where: {
        $0["id"] as? String == id && $0[handled ? "questionKey" : "stamp"] as? String == stamp
          && (!handled || $0["state"] as? String == "reply")
      })
    else { throw ContinuityError.stale }
    AnswerFlags.set(stamp, handled: handled, defaults: .standard, now: SlackLedger.now)
  }
  private let tool: URL

  init(
    _ sources: Sources, options: LiveSources,
    tool: URL = Local.directory.appendingPathComponent("collector")
  ) {
    self.sources = sources
    self.options = options
    self.tool = tool
  }

  func read() async throws -> String {
    if let inFlight { return try await inFlight.value.0 }
    let task = Task {
      [state, sources, options, tool] () throws -> (String, Data) in
      var selection: [String: Any] = [
        "claude": options.claude, "codex": options.codex, "orca": options.orcaAgents,
        "agent": sources.orca && sources.profile != nil,
      ]
      if let prior = try JSONSerialization.jsonObject(with: state) as? [String: Any] {
        selection["cursors"] = prior["cursors"]
        selection["cache"] = prior["cache"]
      }
      if let profile = sources.profile { selection["profile"] = profile }
      let data = try JSONSerialization.data(withJSONObject: ["live": selection])
      let raw = try await Local.run(tool, ["desktop"], input: data, timeout: 13)
      guard let result = try JSONSerialization.jsonObject(with: raw) as? [String: Any],
        let cursors = result["cursors"] as? [Any],
        let cache = result["cache"] as? [String: Any],
        var pulse = result["pulse"] as? [String: Any]
      else { throw URLError(.cannotParseResponse) }
      // A bot report is never a second source of decisions. Keep the collector's
      // registered items and the native provider prompts, regardless of wording.
      let failed = (pulse["unavailable"] as? [String] ?? []).contains("agent")
      if var rows = pulse["rows"] as? [[String: Any]] {
        rows.removeAll { ($0["id"] as? String)?.hasPrefix("thread:") == true }
        if !failed, let routes = SlackRouting.load(sources, now: SlackLedger.now) {
          pulse["scope"] = MemoryAccess.version("results/" + routes.bot)
          pulse["answered"] = QuestionRoute.AnswerIndex.summary(
            routes.bot, ledger: routes.ledger, defaults: .standard, now: routes.now)
          pulse["handled"] = routes.decorate(
            rows: &rows, jobs: result["waitingEvents"] as? [String: [String: Any]] ?? [:])
        }
        let sessions = cursors.compactMap { $0 as? [String: Any] }
        for i in rows.indices {
          if let id = rows[i]["id"] as? String, let separator = id.firstIndex(of: ":"),
            ["codex", "claude", "orca"].contains(String(id[..<separator])) {
            let key = String(id[..<separator]) + "/" + String(id[id.index(after: separator)...])
            rows[i]["resultKey"] = MemoryAccess.version(key)
          }
          guard rows[i]["state"] as? String == "reply" else { continue }
          guard let id = rows[i]["id"] as? String, id.hasPrefix("claude:") || id.hasPrefix("codex:")
          else { continue }
          let cursor =
            id.hasPrefix("codex:")
            ? sessions.first(where: { $0["id"] as? String == String(id.dropFirst(6)) }) : nil
          if let pending = cursor?["pending"] as? [[String: Any]], !pending.isEmpty {
            rows[i]["promptIDs"] = pending.compactMap { q -> String? in
              guard let call = q["call"] as? String, let idx = q["index"] as? Int else {
                return nil
              }
              return MemoryAccess.version(call + "." + String(idx))
            }
          }
          rows[i]["questionKey"] = Self.questionKey(
            id: id, updated: rows[i]["updated"] as? Int ?? 0, cursor: cursor)
        }
        pulse["rows"] = rows
      }
      return (
        String(decoding: try JSONSerialization.data(withJSONObject: pulse), as: UTF8.self),
        try JSONSerialization.data(withJSONObject: ["cursors": cursors, "cache": cache])
      )
    }
    inFlight = task
    defer { inFlight = nil }
    let (json, next) = try await task.value
    state = next
    return json
  }

  // Background file activity must not invalidate a still-open asynchronous
  // prompt. Opaque keys keep call identifiers out of the web view.
  static func questionKey(id: String, updated: Int, cursor: [String: Any]?) -> String {
    if let pending = cursor?["pending"] as? [[String: Any]], !pending.isEmpty {
      let keys = pending.compactMap { entry -> String? in
        guard let key = entry["call"] as? String, let idx = entry["index"] as? Int else {
          return nil
        }
        return key + "." + String(idx)
      }
      if keys.count == pending.count {
        return MemoryAccess.version(([id] + keys).joined(separator: "|"))
      }
    }
    return MemoryAccess.version(id + "|" + String(updated))
  }
  func filesForCLI(_ session: String) throws -> (SessionWindow.FileID, Set<SessionWindow.FileID>) {
    let data = try JSONSerialization.jsonObject(with: state) as? [String: Any]
    guard options.codex, let rows = data?["cursors"] as? [[String: Any]] else {
      throw ContinuityError.unavailable
    }
    var targets = [SessionWindow.FileID]()
    var all = Set<SessionWindow.FileID>()
    for row in rows {
      guard let dev = row["device"] as? UInt64, let inode = row["inode"] as? UInt64 else {
        continue
      }
      let file = SessionWindow.FileID(device: dev, inode: inode)
      all.insert(file)
      if row["id"] as? String == session && row["client"] as? String == "terminal" {
        targets.append(file)
      }
    }
    guard targets.count == 1, let requested = targets.first else { throw ContinuityError.stale }
    return (requested, all)
  }

  func hasDestination(_ proof: String, provider: String) async throws -> Bool {
    let json = try await read()
    return Self.hasDestination(proof, provider: provider, json: json)
  }

  static func hasDestination(_ proof: String, provider: String, json: String) -> Bool {
    guard ProjectAgent.targets.contains(provider), !proof.isEmpty,
      let pulse = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any],
      let unavailable = pulse["unavailable"] as? [String], !unavailable.contains(provider),
      let rows = pulse["rows"] as? [[String: Any]] else { return false }
    let matches = rows.filter { $0["resultKey"] as? String == proof }
    guard matches.count == 1, let item = matches.first,
      let id = item["id"] as? String, id.hasPrefix(provider + ":"),
      (item["sources"] as? [String])?.contains(provider) == true,
      item["approval"] as? Bool != true else { return false }
    return MemoryAccess.version(provider + "/" + String(id.dropFirst(provider.count + 1))) == proof
  }
}
