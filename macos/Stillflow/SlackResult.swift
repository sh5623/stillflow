import Foundation

// The owner grants one result for an exact question. The bot supplies only a
// summary. Neither the caller nor the web view can choose a Slack address.
struct SlackResult: Equatable, Sendable {
  enum State: String, Codable, Sendable {
    case awaitingDM, requested, posting, queued, posted, uncertain
  }
  struct Permit: Codable, Sendable {
    let binding: String
    var state: State
  }
  struct Pending: Codable, Sendable {
    let binding: String
    let created: Int
  }

  let key: String
  let message: SlackMessage?
  let binding: String

  static func fingerprint(chat: String, request: [String], key: String, message: SlackMessage?)
    -> String
  {
    SlackLedger.digest(
      ([chat.lowercased()] + request + [key, message?.reference ?? "owner-dm"]).joined(
        separator: "|"))
  }

  init(key: String, message: SlackMessage?, chat: String, request: [String]) {
    self.key = key
    self.message = message
    binding = Self.fingerprint(chat: chat, request: request, key: key, message: message)
  }

  // Orca marks the calling chat in its own bot's list. A title, home chat,
  // workspace name or a session ID supplied in text cannot stand in for it.
  static func caller(_ result: [String: Any]) throws -> String {
    guard let chats = result["chats"] as? [[String: Any]] else { throw SlackLedger.Failure.invalid }
    let matches = chats.filter { $0["self"] as? Bool == true }
    guard matches.count == 1, matches[0]["closed"] as? Bool == false,
      let chat = matches[0]["id"] as? String, UUID(uuidString: chat) != nil
    else { throw SlackLedger.Failure.invalid }
    return chat
  }

  static func receipt(_ result: [String: Any], for source: SlackMessage, now: Int) -> State {
    if result["queued"] as? Bool == true { return .queued }
    guard let target = result["target"] as? [String: Any],
      let ref = target["ref"] as? String, let sent = SlackMessage(ref),
      sent.isLaterReply(to: source), sent.millis <= now + 60_000
    else { return .uncertain }
    return .posted
  }

  // Only the signed helper running inside the asking bot chat calls post.
  // Reserve under the same file lock as link/answered, release before I/O.
  // No retry, no fallback to a top-level post, even on a crash or timeout.
  static func publish(
    directory: URL, request: [String], input: Data,
    command: ([String], Data) throws -> [String: Any],
    clock: () -> Int = { SlackLedger.now }
  ) throws -> State {
    guard input.count <= 8000, let value = String(data: input, encoding: .utf8),
      request.count == 1 || request.count == 3
    else { throw SlackLedger.Failure.invalid }
    let body = value.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !body.isEmpty, body.count <= 1800, !body.contains("\0"),
      !body.contains("<@"), !body.contains("<!"), !body.contains("slack:T"),
      !body.contains("@channel"), !body.contains("@everyone"), !body.contains("@here")
    else { throw SlackLedger.Failure.invalid }
    if request.count == 3 {
      guard request[0].hasPrefix("job:"), let version = Int(request[2]), version >= 0,
        String(version) == request[2]
      else { throw SlackLedger.Failure.invalid }
      _ = try SlackLedger.key(request[0], request[1])
    } else {
      guard request[0].hasPrefix("run:"), UUID(uuidString: String(request[0].dropFirst(4))) != nil
      else { throw SlackLedger.Failure.invalid }
    }
    let chat = try caller(command(["bot", "chats"], Data()))
    let target = try SlackLedger.transaction(directory) { ledger in
      try ledger.reserveResult(chat: chat, request: request, now: clock())
    }
    guard let origin = target.message else { throw SlackLedger.Failure.invalid }
    let root = ["slack", origin.team, origin.channel, origin.root].joined(separator: ":")
    let state: State
    do {
      let response = try command(["slack", "post", root, "--text-file", "-"], Data(body.utf8))
      state = receipt(response, for: origin, now: clock())
    } catch { state = .uncertain }
    try SlackLedger.transaction(directory) { ledger in
      try ledger.finishResult(target, state: state)
    }
    return state
  }
}
