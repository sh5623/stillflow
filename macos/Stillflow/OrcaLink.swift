import Foundation

// Reuse only the selected bot's local home. Never send to an arbitrary
// terminal, channel, session ID or provider supplied by web content.
struct OrcaLink {
  let id: String
  let slack: Bool?
  let provider: String
  let paused: Bool

  @MainActor static func command(_ arguments: [String], timeout: Double = 12) async throws
    -> [String: Any]
  {
    let exec = Sources.bin.split(separator: ":").map {
      URL(fileURLWithPath: String($0)).appendingPathComponent("orca")
    }
    .first { FileManager.default.isExecutableFile(atPath: $0.path) }
    guard let exec else { throw ContinuityError.unavailable }
    let data = try await Local.run(
      exec, arguments + ["--environment", "local", "--json"], input: Data(), timeout: timeout)
    guard let response = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      response["ok"] as? Bool == true, let value = response["result"] as? [String: Any]
    else {
      throw ContinuityError.unavailable
    }
    return value
  }
  // Read only from the selected local profile. Do not use chat titles,
  // session names, or the first available bot to resolve an identity.
  static func metadata(_ base: URL) throws -> [String: Any] {
    let props = try base.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
    guard props.isDirectory == true, props.isSymbolicLink == false else {
      throw ContinuityError.invalid
    }
    let bytes = try AgentPicture.read(base.appendingPathComponent("bot.json"), limit: 1_000_000)
    guard let data = try JSONSerialization.jsonObject(with: bytes) as? [String: Any],
      let id = data["id"] as? String, UUID(uuidString: id) != nil
    else { throw ContinuityError.invalid }
    return data
  }

  static func base(_ defaults: UserDefaults) throws -> URL {
    guard let saved = Preferences.load(defaults)?.sources, saved.orca || saved.ledgers,
      let key = saved.profile, Sources.profiles.contains(key)
    else { throw ContinuityError.unavailable }
    return Sources.bots.appendingPathComponent(key)
  }

  // The bot assigned to a project is independent of the selected activity feed.
  // Resolve by exact identity, including after the directory has been renamed.
  static func home(for id: String) throws -> URL {
    guard UUID(uuidString: id) != nil else { throw ContinuityError.stale }
    let homes = Sources.profiles.map { Sources.bots.appendingPathComponent($0) }
      .filter { (try? metadata($0)["id"] as? String) == id }
    guard homes.count == 1, let home = homes.first else { throw ContinuityError.unavailable }
    return home
  }

  @MainActor static func manager(_ id: String) async throws -> (Self, URL) {
    let home = try self.home(for: id)
    guard let bots = try await command(["bot", "list"])["bots"] as? [[String: Any]],
      try self.home(for: id) == home
    else { throw ContinuityError.stale }
    return (try matched(id: id, bots: bots), home)
  }

  static func matched(id: String, bots: [[String: Any]]) throws -> Self {
    let matches = bots.filter { $0["id"] as? String == id }
    guard matches.count == 1, let bot = matches.first, let paused = bot["paused"] as? Bool else {
      throw ContinuityError.unavailable
    }
    let linked = bot["linked"] as? [String]
    let slack = linked?.contains { service in
      service.split(whereSeparator: { $0.isWhitespace || $0 == ":" }).first?.lowercased() == "slack"
    }
    return Self(id: id, slack: slack, provider: bot["agent"] as? String ?? "", paused: paused)
  }

  @MainActor static func selected(_ defaults: UserDefaults) async throws -> Self {
    let url = try base(defaults)
    guard let id = try metadata(url)["id"] as? String else { throw ContinuityError.invalid }
    let result = try await command(["bot", "list"])
    // The user can switch sources while the CLI is running.
    guard let bots = result["bots"] as? [[String: Any]], try base(defaults) == url,
      try metadata(url)["id"] as? String == id
    else { throw ContinuityError.unavailable }
    return try matched(id: id, bots: bots)
  }

  // Produce a transient, read-only view. Never put the bot name or image in
  // the local profile journal. A missing or replaced upload clears the old one.
  func presentation(at base: URL, boundTo expected: String?, profiles: [ProjectAgent]) throws
    -> [String: Any]
  {
    if let expected, expected != id { return ["ok": true, "bound": false] }
    let local = try Self.metadata(base)
    guard local["id"] as? String == id else { throw ContinuityError.stale }
    var value: [String: Any] = [
      "ok": true, "bound": true, "paused": paused, "provider": provider,
      "linkedProfiles": profiles.filter { $0.external && $0.externalID == id }.map(\.id),
    ]
    if paused { return value }
    if let slack { value["slack"] = slack }
    if let name = (local["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
      !name.isEmpty, !name.contains(where: { $0.isNewline })
    {
      value["profileName"] = String(name.prefix(128))
    }
    let avatar = local["avatar"] as? String ?? ""
    if avatar.hasPrefix("upload") {
      if let data = try? AgentPicture.read(
        base.appendingPathComponent("avatar.png"), limit: AgentPicture.maxUpload),
        let preview = try? AgentPicture.preview(data)
      {
        value["picture"] = preview
      } else {
        value["imageUnavailable"] = true
      }
    } else if avatar.count == 1
      && avatar.contains(where: { $0.unicodeScalars.contains(where: { $0.properties.isEmoji }) })
    {
      value["emoji"] = avatar
    }
    let current = try Self.metadata(base)
    guard current["id"] as? String == id, current["name"] as? String == local["name"] as? String,
      (current["avatar"] as? String ?? "") == avatar
    else {
      throw ContinuityError.stale
    }
    return value
  }

  @MainActor func message(_ input: String) async throws -> [String: Any] {
    try await message(
      input, send: { args, timeout in try await Self.command(args, timeout: timeout) })
  }

  @MainActor func message(
    _ input: String, send: @MainActor ([String], Double) async throws -> [String: Any]
  ) async throws -> [String: Any] {
    guard !paused else { throw ContinuityError.unavailable }
    let result = try await send(["bot", "chats", "--bot", id], 12)
    guard let chats = result["chats"] as? [[String: Any]],
      let chat = chats.first(where: {
        $0["home"] as? Bool == true && $0["closed"] as? Bool == false
      }), let key = chat["id"] as? String, UUID(uuidString: key) != nil
    else { throw ContinuityError.unavailable }
    let destination = "orca_session_id:" + key
    // Include an opaque correlation marker, so a different user's response
    // or a concurrent automation can never be relayed as this answer.
    let marker = "[Stillflow " + UUID().uuidString + "]"
    let message = marker + "\n" + input
    let unknown: [String: Any] = ["ok": false, "error": "uncertain"]
    guard let ack = try? await send(["agent", "send", destination, "--text", message], 12),
      ack["status"] as? String == "accepted",
      let payload = ack["receipt"] as? [String: Any], payload["orcaSessionId"] as? String == key,
      let receipt = payload["requestId"] as? String,
      receipt.range(of: "^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$", options: .regularExpression) != nil
    else { return unknown }
    let queued: [String: Any] = ["ok": true, "queued": true]
    guard
      let wait = try? await send(["agent", "wait", receipt, "--timeout", "40"], 49)
    else { return queued }
    guard wait["status"] as? String == "done", wait["outcome"] as? String == "success" else {
      return ["ok": false, "error": "failed"]
    }
    guard wait["turn"] as? String != "shared", wait["requestId"] as? String == receipt,
      let data = try? await send(["agent", "read", destination, "--limit", "30"], 12),
      data["orcaSessionId"] as? String == key,
      let entries = data["entries"] as? [[String: Any]],
      let idx = entries.lastIndex(where: {
        $0["role"] as? String == "user" && ($0["text"] as? String)?.contains(marker) == true
      })
    else { return queued }
    let tail = entries.dropFirst(idx + 1)
    guard !tail.contains(where: { $0["role"] as? String == "user" }),
      let text = tail.last(where: { $0["role"] as? String == "assistant" })?["text"] as? String,
      !text.isEmpty
    else { return queued }
    return ["ok": true, "text": String(text.prefix(12000)), "candidate": ""]
  }
}
