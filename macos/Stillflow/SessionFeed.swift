import Foundation

// No session paths, commands, profile selectors or read offsets are accepted from web content.
// A new feed is constructed whenever a source is changed.
struct LiveSources: Codable, Sendable {
  var claude = false
  var codex = false
  var orcaAgents = false
  var threadChecks: String?

  static func load(_ store: UserDefaults) -> Self {
    guard let saved = store.data(forKey: "liveSources"),
      let selection = try? JSONDecoder().decode(Self.self, from: saved)
    else { return Self() }
    return selection
  }
}

actor SessionFeed {
  private let options: LiveSources
  private let sources: Sources
  private var state = Data("{}".utf8)
  private var inFlight: Task<(String, Data, ThreadQuestions), Error>?
  private var threads = ThreadQuestions()
  private var interviews = [String: Int]()
  func registerInterviews(_ values: [Int: InterviewBatches.Match]) {
    for value in values.values { interviews[value.chat] = value.at }
    interviews = interviews.filter { $0.value > SlackLedger.now - SlackLedger.lifetime }
  }
  func markQuestion(id: String, stamp: String, handled: Bool) async throws {
    let json = try await read()
    let pulse = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
    let list = pulse?[handled ? "rows" : "handled"] as? [[String: Any]] ?? []
    guard id.hasPrefix("thread:") || id.hasPrefix("job:"),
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
      [state, sources, options, tool, threads, interviews] () throws -> (
        String, Data, ThreadQuestions
      )
      in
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
      var nextThreads = threads
      let registered = Set(result["waitingChats"] as? [String] ?? [])
      let failed = (pulse["unavailable"] as? [String] ?? []).contains("agent")
      if options.threadChecks != nil && !failed {
        do {
          nextThreads = try await ThreadQuestions.refresh(
            previous: threads, sources: sources, options: options, excluding: registered,
            now: Int(Date().timeIntervalSince1970 * 1000))
        } catch {
          pulse["unavailable"] = (pulse["unavailable"] as? [String] ?? []) + ["threads"]
        }
      }
      if var rows = pulse["rows"] as? [[String: Any]] {
        if !failed {
          let requests = nextThreads.questions(excluding: registered, hidden: []).filter {
            interviews[$0.chat] != $0.at
          }
          for question in requests {
            let id = "orca:" + question.chat
            if let existing = rows.first(where: { $0["id"] as? String == id }),
              existing["state"] as? String != "done"
            {
              continue
            }
            rows.removeAll { $0["id"] as? String == id }
            rows.append(question.row)
          }
          if var routes = SlackRouting.load(sources, now: SlackLedger.now) {
            pulse["handled"] = routes.decorate(
              rows: &rows, threads: requests,
              jobs: result["waitingEvents"] as? [String: String] ?? [:])
          }
        }
        let sessions = cursors.compactMap { $0 as? [String: Any] }
        for i in rows.indices where rows[i]["state"] as? String == "reply" {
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
        try JSONSerialization.data(withJSONObject: ["cursors": cursors, "cache": cache]),
        nextThreads
      )
    }
    inFlight = task
    defer { inFlight = nil }
    let (json, next, nextThreads) = try await task.value
    threads = nextThreads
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
}
