import AppKit

// Resolve a question against the active source on each click. Only navigation is
// allowed here. A bot's home chat is never a substitute for the original thread.
enum QuestionRoute {
  static func questionChat(item: [String: Any], number: Int, expected: String, bot: String) throws
    -> String
  {
    guard number > 0, item["number"] as? Int == number, item["status"] as? String == "needs_you",
      let owner = item["owner"] as? [String: Any], owner["botId"] as? String == bot,
      let chat = item["chat"] as? [String: Any], let id = chat["id"] as? String,
      UUID(uuidString: id) != nil, id == expected,
      let question = item["question"] as? [String: Any],
      let asked = question["asked"] as? [String: Any], let actor = asked["actor"] as? [String: Any],
      actor["botId"] as? String == bot, actor["chatId"] as? String == id
    else { throw ContinuityError.stale }
    return id
  }

  @MainActor static func jobDestination(_ defaults: UserDefaults, number: Int, expected: String)
    async throws -> [String]
  {
    guard Preferences.load(defaults)?.sources.orca == true, number > 0 else {
      throw ContinuityError.unavailable
    }
    let base = try OrcaLink.base(defaults)
    let link = try await OrcaLink.selected(defaults)
    guard !link.paused else { throw ContinuityError.unavailable }
    let result = try await OrcaLink.command(["bot", "item", "show", String(number)])
    guard let item = result["item"] as? [String: Any] else { throw ContinuityError.stale }
    let id = try questionChat(item: item, number: number, expected: expected, bot: link.id)
    let list = try await OrcaLink.command(["bot", "chats", "--bot", link.id])
    guard let chats = list["chats"] as? [[String: Any]],
      chats.contains(where: { $0["id"] as? String == id && $0["closed"] as? Bool == false }),
      Preferences.load(defaults)?.sources.orca == true, try OrcaLink.base(defaults) == base,
      try OrcaLink.metadata(base)["id"] as? String == link.id
    else { throw ContinuityError.stale }
    return ["bot", "chats", "open", id, "--bot", link.id, "--focus"]
  }
  static func activeSession(_ json: String, id: String, project: String) throws -> String {
    let parts = id.split(separator: ":")
    guard parts.count == 2, let prefix = parts.first, ["orca", "codex"].contains(prefix),
      let key = parts.last, UUID(uuidString: String(key)) != nil,
      let pulse = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any],
      let unavailable = pulse["unavailable"] as? [String], !unavailable.contains(String(prefix)),
      let rows = pulse["rows"] as? [[String: Any]],
      rows.contains(where: {
        $0["id"] as? String == id && $0["state"] as? String == "reply"
          && $0["project"] as? String == project
          && ($0["sources"] as? [String])?.contains(String(prefix)) == true
      })
    else { throw ContinuityError.stale }
    return String(key)
  }
  @MainActor static func open(
    _ body: [String: Any], defaults: UserDefaults, sessions: SessionFeed?, current: () -> Bool
  ) async throws -> Bool {
    guard let id = body["id"] as? String else { throw ContinuityError.invalid }
    if id.hasPrefix("job:"), let n = Int(id.dropFirst(4)), let expected = body["chat"] as? String {
      let args = try await jobDestination(defaults, number: n, expected: expected)
      guard current() else { throw ContinuityError.stale }
      _ = try await OrcaLink.command(args)
      return true
    }
    guard let sessions, let project = body["project"] as? String else {
      throw ContinuityError.stale
    }
    let json = try await sessions.read()
    let key = try activeSession(json, id: id, project: project)
    guard current() else { throw ContinuityError.stale }
    if id.hasPrefix("codex:") {
      guard let url = URL(string: "codex://threads/" + key),
        let app = NSWorkspace.shared.urlForApplication(toOpen: url),
        Bundle(url: app)?.bundleIdentifier == "com.openai.codex"
      else { throw ContinuityError.unavailable }
      return NSWorkspace.shared.open(url)
    }
    let list = try await OrcaLink.command(["agent", "list"])
    guard current(), let agents = list["agents"] as? [[String: Any]],
      let session = agents.first(where: {
        $0["orcaSessionId"] as? String == key && $0["kind"] as? String == "terminal"
      }),
      ["blocked", "waiting"].contains(session["state"] as? String ?? ""),
      let term = session["terminalHandle"] as? String, term.hasPrefix("term_"),
      UUID(uuidString: String(term.dropFirst(5))) != nil
    else { throw ContinuityError.stale }
    let response = try await OrcaLink.command(["terminal", "switch", "--terminal", term])
    return (response["focus"] as? [String: Any])?["navigated"] as? Bool == true
  }
}
