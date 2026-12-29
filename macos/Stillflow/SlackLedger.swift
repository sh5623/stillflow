import CryptoKit
import Darwin
import Foundation

// A receipt describes one message, including its thread root. Never use a
// free-form URL from the model, the web view or a task description as a route.
struct SlackMessage: Equatable, Sendable {
  let team: String
  let channel: String
  let root: String
  let message: String
  var reference: String { "slack:\(team):\(channel):\(root):\(message)" }
  var millis: Int { Int(message.replacingOccurrences(of: ".", with: ""))! / 1000 }

  init?(_ input: String) {
    let parts = input.components(separatedBy: ":")
    guard parts.count == 4 || parts.count == 5, parts[0] == "slack",
      parts[1].wholeMatch(of: /T[A-Z0-9]{2,31}/) != nil,
      parts[2].wholeMatch(of: /[CDG][A-Z0-9]{2,31}/) != nil,
      parts[3].wholeMatch(of: /[1-9][0-9]{9}\.[0-9]{6}/) != nil,
      let last = parts.last, last.wholeMatch(of: /[1-9][0-9]{9}\.[0-9]{6}/) != nil,
      last >= parts[3]
    else { return nil }
    team = parts[1]
    channel = parts[2]
    root = parts[3]
    message = last
  }
  func isLaterReply(to q: Self) -> Bool {
    team == q.team && channel == q.channel && root == q.root && message > q.message
  }
  var appURL: URL {
    URL(string: "slack://channel?team=\(team)&id=\(channel)&message=\(message)&thread_ts=\(root)")!
  }
  var webURL: URL {
    URL(string: "https://app.slack.com/client/\(team)/\(channel)/thread/\(channel)-\(root)")!
  }
}

struct SlackLedger: Codable, Sendable {
  enum Failure: Error { case invalid, conflict, unavailable }
  struct Record: Codable, Sendable {
    var key: String
    let reference: String
    var answer: String?
  }
  static let lifetime = 86_400_000
  static var now: Int { Int(Date().timeIntervalSince1970 * 1000) }
  static func digest(_ s: String) -> String {
    Data(SHA256.hash(data: Data(s.utf8))).base64EncodedString()
  }
  // One directory per bot. This is local operational state, never knowledge.
  static func directory(_ bot: String) -> URL {
    URL.applicationSupportDirectory.appendingPathComponent("Stillflow/Slack")
      .appendingPathComponent(digest(bot).replacingOccurrences(of: "/", with: "_"))
  }
  static func key(_ id: String, _ event: String) throws -> String {
    if id.hasPrefix("thread:"), UUID(uuidString: String(id.dropFirst(7))) != nil,
      event.wholeMatch(of: /[0-9]{13}/) != nil
    {
      return digest(id.lowercased() + "|" + event)
    }
    guard id.wholeMatch(of: /job:[1-9][0-9]{0,17}/) != nil,
      event.wholeMatch(of: /[a-zA-Z0-9_.:-]{1,128}/) != nil
    else { throw Failure.invalid }
    return digest(id + "|" + event)
  }
  static func offer(chat: String, text: String) -> String {
    "offer."
      + digest(chat.lowercased() + "|" + text.trimmingCharacters(in: .whitespacesAndNewlines))
  }
  private(set) var records: [Record] = []
  func find(_ key: String, now: Int) -> (message: SlackMessage, answered: Bool)? {
    let matches = records.filter { $0.key == key }
    guard matches.count == 1, let r = matches.first, let m = SlackMessage(r.reference),
      records.filter({ SlackMessage($0.reference) == m }).count == 1,
      m.millis <= now + 60_000, m.millis > now - Self.lifetime
    else { return nil }
    guard let answer = r.answer else { return (m, false) }
    guard let reply = SlackMessage(answer), reply.millis <= now + 60_000, reply.isLaterReply(to: m)
    else { return nil }
    return (m, true)
  }
  func sharedThread(_ message: SlackMessage, now: Int) -> Bool {
    records.contains { record in
      guard record.answer == nil, let other = SlackMessage(record.reference),
        other != message, other.millis > now - Self.lifetime
      else { return false }
      return other.team == message.team && other.channel == message.channel
        && other.root == message.root
    }
  }
  mutating func apply(_ args: [String], now: Int) throws {
    guard let op = args.first else { throw Failure.invalid }
    records.removeAll { (SlackMessage($0.reference)?.millis ?? 0) <= now - Self.lifetime }
    switch op {
    case "claim":
      guard args.count == 4, args[1].hasPrefix("offer."),
        args[3].wholeMatch(of: /[0-9]{13}/) != nil, let at = Int(args[3]),
        let i = records.firstIndex(where: { $0.key == args[1] }),
        let m = SlackMessage(records[i].reference), abs(m.millis - at) < 300000
      else { throw Failure.invalid }
      let key = try Self.key(args[2], args[3])
      guard !records.contains(where: { $0.key == key }) else { throw Failure.conflict }
      records[i].key = key
    case "link", "sent":
      guard args.count == 4, let m = SlackMessage(args[3]), m.millis > now - Self.lifetime,
        m.millis <= now + 60_000
      else { throw Failure.invalid }
      let key: String
      if op == "sent" {
        guard UUID(uuidString: args[1]) != nil, !args[2].isEmpty, args[2].utf8.count <= 64000,
          abs(now - m.millis) < 300000
        else { throw Failure.invalid }
        key = Self.offer(chat: args[1], text: args[2])
      } else {
        key = try Self.key(args[1], args[2])
      }
      if let existing = find(key, now: now), existing.message == m { return }
      guard
        !records.contains(where: {
          $0.reference == m.reference || $0.key == key || $0.answer == m.reference
        }), records.count < 256
      else { throw Failure.conflict }
      records.append(Record(key: key, reference: m.reference))
    case "answered":
      guard args.count == 3, let m = SlackMessage(args[1]), let reply = SlackMessage(args[2]),
        reply.isLaterReply(to: m), reply.millis <= now + 60_000,
        let i = records.firstIndex(where: { $0.reference == m.reference })
      else { throw Failure.invalid }
      if records[i].answer == reply.reference { return }
      guard records[i].answer == nil,
        !records.contains(where: { $0.answer == reply.reference || $0.reference == reply.reference }
        )
      else { throw Failure.conflict }
      records[i].answer = reply.reference
    default: throw Failure.invalid
    }
  }

  static func read(_ dir: URL) throws -> Self {
    let file = dir.appendingPathComponent("routes.json")
    guard FileManager.default.fileExists(atPath: file.path) else { return Self() }
    let fd = open(file.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
    guard fd >= 0 else { throw Failure.unavailable }
    let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    defer { try? handle.close() }
    var st = stat()
    guard fstat(fd, &st) == 0, st.st_mode & S_IFMT == S_IFREG, st.st_uid == getuid(),
      let bytes = try handle.read(upToCount: 131073), bytes.count <= 131072
    else { throw Failure.invalid }
    let ledger = try JSONDecoder().decode(Self.self, from: bytes)
    guard ledger.records.count <= 256 else { throw Failure.invalid }
    return ledger
  }
  static func update(_ dir: URL, args: [String], now: Int) throws {
    let fd = open(
      dir.appendingPathComponent("lock").path,
      O_RDWR | O_CREAT | O_EXLOCK | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC, 0o600)
    guard fd >= 0 else { throw Failure.unavailable }
    defer { close(fd) }
    let file = dir.appendingPathComponent("routes.json")
    var ledger = try read(dir)
    if args == ["prune"] {
      let n = ledger.records.count
      ledger.records.removeAll { (SlackMessage($0.reference)?.millis ?? 0) <= now - lifetime }
      if n == ledger.records.count { return }
    } else {
      try ledger.apply(args, now: now)
    }
    try JSONEncoder().encode(ledger).write(to: file, options: .atomic)
    guard chmod(file.path, 0o600) == 0 else { throw Failure.unavailable }
  }
}
