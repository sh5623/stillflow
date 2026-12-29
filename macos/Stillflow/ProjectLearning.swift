import Darwin
import Foundation

// Private transient input. Only the proposal, a short supporting quote and
// opaque receipts can enter the profile. No result bodies go on disk.
struct WorkResult: Codable, Sendable {
  let profile: String
  let generation: String
  let provider: String
  let session: String
  let text: String
  var sessionKey: String {
    MemoryAccess.version([profile, provider, session].joined(separator: "|"))
  }
  var key: String {
    MemoryAccess.version([profile, provider, session, text].joined(separator: "|"))
  }
  static func suitable(_ text: String) -> Bool {
    !text.isEmpty && text.utf8.count <= 8500 && !text.contains("\0")
      && text.range(
        of:
          #"(?i)-----BEGIN .{0,25}PRIVATE KEY|(?:bearer\s+|sk-[a-z0-9_-]{12}|xox[baprs]-|gh[pousr]_|github_pat_|AKIA[A-Z0-9]{12})|(?:pass(?:word|wd)|token|api[_ -]?key|client[_ -]?secret|authorization)\s*["']?\s*[:=]|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}"#,
        options: .regularExpression) == nil
  }
  static func make(
    _ event: [String: Any], provider: String, book: ContinuityBook
  ) -> Self? {
    guard event["hook_event_name"] as? String == "Stop",
      event["stop_hook_active"] as? Bool != true, (event["agent_id"] as? String ?? "").isEmpty,
      (event["background_tasks"] as? [Any] ?? []).isEmpty,
      (event["session_crons"] as? [Any] ?? []).isEmpty,
      let cwd = event["cwd"] as? String, cwd.hasPrefix("/"),
      let raw = event["last_assistant_message"] as? String,
      let session = event["session_id"] as? String, !session.isEmpty, session.utf8.count <= 160,
      let profile = book.profiles.first(where: {
        $0.root == URL(fileURLWithPath: cwd).resolvingSymlinksInPath().standardizedFileURL.path
      }),
      let config = profile.learning,
      book.mayLearn(profile, provider: provider)
    else { return nil }
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard text.count >= 24, suitable(text) else { return nil }
    return Self(
      profile: profile.id, generation: config.generation, provider: provider,
      session: MemoryAccess.version(session), text: text)
  }
}

struct LearningSettings: Codable, Sendable {
  var generation = UUID().uuidString
  var inputs: [String]
  var priorDelivery: [String]?
  var checked: Double?
  var outcome: String?
}

extension ContinuityBook {
  // This shortcut is only for a board without an assigned manager. Connecting
  // other projects or changing an existing owner goes through the profile UI.
  func canStartFirstProject(_ sources: Sources?) -> Bool {
    guard let sources else { return false }
    return profiles.isEmpty && unreadable == 0 && !sources.orca && !sources.ledgers
  }

  // A saved manager owns its scope even if the bot is offline or hidden.
  // Ambiguous or overlapping roots must never start a second writer.
  func botOwns(_ root: String) -> Bool {
    profiles.contains { p in
      p.external
        && (p.root.isEmpty || p.root == root || root.hasPrefix(p.root + "/")
          || p.root.hasPrefix(root + "/") || p.root == "/" || root == "/")
    }
  }

  func canRun(_ p: ProjectAgent) -> Bool {
    unreadable == 0 && !p.root.isEmpty && ProjectAgent.targets.contains(p.provider)
      && !botOwns(p.root)
  }

  func requireLocal(_ id: String) throws {
    guard let p = profiles.first(where: { $0.id == id }), canRun(p) else {
      throw ContinuityError.busy
    }
  }

  func mayLearn(_ p: ProjectAgent, provider: String) -> Bool {
    canRun(p) && ProjectAgent.targets.contains(provider)
      && p.learning?.inputs.contains(provider) == true && p.enabled.contains(provider)
  }
  func owner(_ result: WorkResult) -> ProjectAgent? {
    guard let p = profiles.first(where: { $0.id == result.profile }),
      mayLearn(p, provider: result.provider),
      p.learning?.generation == result.generation
    else { return nil }
    return p
  }

  // Before separating the former feed switches, preserve any veto they
  // were providing. Never infer a new global manager from an observed feed.
  mutating func migrateInputs(_ sources: Sources?, live: LiveSources) throws {
    guard unreadable == 0 else { throw ContinuityError.unavailable }
    let suppressed = sources.map { ($0.orca || $0.ledgers) && $0.profile != nil } ?? true
    for i in profiles.indices where !profiles[i].external {
      if botOwns(profiles[i].root) {
        profiles[i].pauseSharing()
      } else if suppressed && profiles[i].learning != nil {
        // Only preview builds with project learning blocked these inputs.
        // Delivery-only profiles predate that behavior and stay connected.
        profiles[i].enabled = []
        profiles[i].learning = nil
        profiles[i].sharingPaused = true
      } else if var settings = profiles[i].learning {
        let allowed = settings.inputs.filter { $0 == "claude" ? live.claude : live.codex }
        if allowed != settings.inputs {
          settings.inputs = allowed
          settings.generation = UUID().uuidString
          profiles[i].learning = allowed.isEmpty ? nil : settings
        }
      }
    }
  }
}

struct ReviewOptions: Codable, Sendable, Equatable {
  var model = ""
  var effort = ""
  var valid: Bool {
    (model.isEmpty
      || model.range(
        of: #"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}\z"#,
        options: .regularExpression) != nil)
      && ["", "low", "medium", "high", "xhigh", "max"].contains(effort)
  }
  func summary(en: Bool) -> String {
    let fallback = en ? "isolated CLI default" : "격리 실행 기본값"
    return (en ? "Model" : "모델") + " · " + (model.isEmpty ? fallback : model)
      + "   /   Effort · " + (effort.isEmpty ? fallback : effort)
  }
}

extension ProjectAgent {
  var options: ReviewOptions { ReviewOptions(model: model, effort: effort) }

  mutating func pauseSharing() {
    if learning != nil || !enabled.isEmpty { sharingPaused = true }
    enabled = []
    learning = nil
    visits = nil
    for i in records.indices where ["queued", "bound"].contains(records[i].status) {
      records[i].status = "cancelled"
    }
  }

  mutating func setManager(_ tool: String, externalID identity: String?, options new: ReviewOptions)
    throws
  {
    guard new.valid,
      tool == "orca" ? identity != nil : Self.targets.contains(tool) && identity == nil
    else {
      throw ContinuityError.invalid
    }
    if provider != tool || externalID != identity {
      if !external {
        savedOptions = (savedOptions ?? [:]).merging([provider: options]) { _, value in value }
      }
      pauseSharing()
    } else if options != new, learning != nil {
      learning?.generation = UUID().uuidString
      learning?.checked = nil
      learning?.outcome = nil
    }
    provider = tool
    externalID = identity
    model = external ? "" : new.model
    effort = external ? "" : new.effort
  }
}

struct LearningProposal: Codable, Sendable {
  let kind: String
  let rule: String
  let evidence: String
  let question: String
  let replaces: String
}

extension ProjectAgent {
  // These AI drafts are never active rules. A short negative list lets
  // the reviewer avoid paraphrasing a recent suggestion.
  var previouslyProposed: [String] {
    records.lazy.filter {
      $0.proposedHash != nil && ["candidate", "dismissed", "revoked"].contains($0.status)
        && $0.proposedHash == MemoryAccess.version(Self.normalized($0.text))
        && WorkResult.suitable($0.text)
    }.prefix(8).map(\.text)
  }
  mutating func reserve(_ event: WorkResult, now: Double) -> Bool {
    guard !external, var settings = learning, id == event.profile,
      settings.generation == event.generation,
      settings.inputs.contains(event.provider), enabled.contains(event.provider),
      WorkResult.suitable(event.text)
    else { return false }
    var calls = (recentReviews ?? [:]).filter { $0.value > now - 86400 }
    guard calls[event.sessionKey] == nil, calls.count < 3,
      !records.contains(where: { $0.status == "candidate" && $0.reviewSession == event.sessionKey }
      ),
      records.filter({ $0.status == "candidate" }).count < 5
    else { return false }
    calls[event.sessionKey] = now
    recentReviews = calls
    settings.checked = now
    settings.outcome = "reviewing"
    learning = settings
    return true
  }

  mutating func consider(_ proposal: LearningProposal, result: WorkResult, memory: MemoryAccess?)
    throws -> String
  {
    guard !external, id == result.profile, learning?.generation == result.generation,
      recentReviews?[result.sessionKey] != nil
    else { throw ContinuityError.stale }
    let rule = proposal.rule.trimmingCharacters(in: .whitespacesAndNewlines)
    guard ["suggest", "interview", "revise"].contains(proposal.kind),
      (8...180).contains(proposal.evidence.count), result.text.contains(proposal.evidence),
      rule.count <= 250, WorkResult.suitable(rule), proposal.question.count <= 150,
      proposal.question.isEmpty == (proposal.kind == "suggest"),
      proposal.replaces.isEmpty == (proposal.kind != "revise"),
      !rule.contains("\n"), !proposal.question.contains("\n"),
      proposal.question.isEmpty || WorkResult.suitable(proposal.question)
    else { return "none" }
    let normalized = Self.normalized(rule)
    let fingerprint = MemoryAccess.version(normalized)
    guard
      !records.contains(where: {
        $0.kind == "candidate"
          && (Self.normalized($0.text) == normalized || $0.proposedHash == fingerprint
            || $0.origins.contains(result.key)
            || ($0.status == "candidate" && $0.reviewSession == result.sessionKey)
            || ($0.status == "candidate" && proposal.replaces == $0.replaces && !$0.text.isEmpty
              && !proposal.replaces.isEmpty)
            || ($0.evidence.map { Self.normalized($0) == Self.normalized(proposal.evidence) }
              == true && ["candidate", "dismissed", "revoked"].contains($0.status)))
      }),
      !(memory?.guidelines(self) ?? []).contains(where: { Self.normalized($0) == normalized })
    else { return "duplicate" }
    let prior = records.first(where: { $0.id == proposal.replaces && $0.status == "rule" })
    guard proposal.replaces.isEmpty || prior != nil else { return "none" }
    try save(kind: "candidate", text: rule, target: nil, source: result.key)
    records[0].evidence = proposal.evidence
    records[0].question = proposal.question.isEmpty ? nil : proposal.question
    records[0].replaces = prior?.id
    records[0].priorVersion = prior.map { MemoryAccess.version($0.text) }
    records[0].proposedHash = fingerprint
    records[0].sourceTool = result.provider
    records[0].reviewSession = result.sessionKey
    return "proposed"
  }
}

// Bound to the current user's private Application Support directory. A
// datagram is dropped when the app isn't listening. No transcript or spool.
enum LearningChannel {
  static func address(_ directory: URL) -> sockaddr_un? {
    var addr = sockaddr_un()
    let path = directory.appendingPathComponent("learn.sock").path.utf8CString
    guard path.count <= MemoryLayout.size(ofValue: addr.sun_path) else { return nil }
    addr.sun_family = sa_family_t(AF_UNIX)
    addr.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
    withUnsafeMutableBytes(of: &addr.sun_path) { buffer in
      path.withUnsafeBytes { buffer.copyBytes(from: $0) }
    }
    return addr
  }
  static func send(_ result: WorkResult, directory: URL) {
    guard var addr = address(directory), let data = try? JSONEncoder().encode(result),
      data.count <= 16384
    else { return }
    let fd = socket(AF_UNIX, SOCK_DGRAM, 0)
    guard fd >= 0 else { return }
    defer { close(fd) }
    var size: Int32 = 32768
    _ = setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &size, socklen_t(MemoryLayout.size(ofValue: size)))
    _ = withUnsafePointer(to: &addr) { ptr in
      ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
        data.withUnsafeBytes {
          sendto(
            fd, $0.baseAddress, data.count, MSG_DONTWAIT, sa,
            socklen_t(MemoryLayout<sockaddr_un>.size))
        }
      }
    }
  }
  static func listen(_ directory: URL) throws -> Int32 {
    guard var addr = address(directory) else { throw ContinuityError.unavailable }
    let fd = socket(AF_UNIX, SOCK_DGRAM, 0)
    guard fd >= 0 else { throw ContinuityError.unavailable }
    _ = fcntl(fd, F_SETFD, FD_CLOEXEC)
    var capacity: Int32 = 262144
    guard
      setsockopt(
        fd, SOL_SOCKET, SO_RCVBUF, &capacity, socklen_t(MemoryLayout.size(ofValue: capacity))) == 0
    else {
      close(fd)
      throw ContinuityError.unavailable
    }
    let path = directory.appendingPathComponent("learn.sock").path
    var st = stat()
    if lstat(path, &st) == 0, st.st_mode & S_IFMT == S_IFSOCK, st.st_uid == getuid() {
      _ = unlink(path)
    }
    let rc = withUnsafePointer(to: &addr) { ptr in
      ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        bind(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
      }
    }
    guard rc == 0, chmod(path, 0o600) == 0 else {
      close(fd)
      throw ContinuityError.unavailable
    }
    return fd
  }
  static func receive(_ fd: Int32) -> WorkResult? {
    var data = Data(count: 16385)
    let length = data.withUnsafeMutableBytes { recv(fd, $0.baseAddress, $0.count, MSG_DONTWAIT) }
    guard length > 0, length <= 16384 else { return nil }
    return try? JSONDecoder().decode(WorkResult.self, from: data.prefix(length))
  }
}
