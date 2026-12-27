import Foundation

// Reuse only the selected bot's local home. Never send to an arbitrary
// terminal, channel, session ID or provider supplied by web content.
struct OrcaLink {
  let id: String
  let slack: Bool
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
  @MainActor static func selected(_ defaults: UserDefaults) async throws -> Self {
    guard let saved = Preferences.load(defaults)?.sources, saved.orca || saved.ledgers,
      let key = saved.profile, Sources.profiles.contains(key)
    else { throw ContinuityError.unavailable }
    let config = Sources.bots.appendingPathComponent(key).appendingPathComponent("bot.json")
    guard
      let local = try JSONSerialization.jsonObject(with: Data(contentsOf: config))
        as? [String: Any],
      let id = local["id"] as? String, UUID(uuidString: id) != nil
    else { throw ContinuityError.invalid }
    let result = try await command(["bot", "list"])
    guard let list = result["bots"] as? [[String: Any]],
      let bot = list.first(where: { $0["id"] as? String == id })
    else {
      throw ContinuityError.unavailable
    }
    let linked = bot["linked"] as? [String] ?? []
    return Self(
      id: id, slack: linked.contains { $0.lowercased().hasPrefix("slack") },
      provider: bot["agent"] as? String ?? "", paused: bot["paused"] as? Bool ?? false)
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
