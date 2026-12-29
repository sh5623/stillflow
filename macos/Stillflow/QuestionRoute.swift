import AppKit
import Darwin

// Resolve the original thread from the selected bot. Preview and delivery
// each verify the pending item. The bot's home chat is never a fallback.
enum QuestionRoute {
  static func questionChat(item: [String: Any], number: Int, expected: String, bot: String) throws
    -> String
  {
    guard number > 0, item["number"] as? Int == number, item["status"] as? String == "needs_you",
      (item["snoozedUntil"] as? Int ?? 0) <= SlackLedger.now,
      let owner = item["owner"] as? [String: Any], owner["botId"] as? String == bot,
      let chat = item["chat"] as? [String: Any], let id = chat["id"] as? String,
      UUID(uuidString: id) != nil, id == expected,
      let question = item["question"] as? [String: Any],
      let asked = question["asked"] as? [String: Any], let actor = asked["actor"] as? [String: Any],
      actor["botId"] as? String == bot, actor["chatId"] as? String == id
    else { throw ContinuityError.stale }
    return id
  }

  // Receipt identity survives a chat move and a fresh app process. Only
  // a digest and state persist, never the reply or Slack coordinates.
  struct Receipt {
    let bot: String
    let number: Int
    let event: String
    var digest: String {
      MemoryAccess.version([bot, String(number), event].joined(separator: "|"))
    }
    var key: String { "answer." + digest }
    var linkedKey: String { "linkedQuestion." + digest }
    func previous(_ defaults: UserDefaults, chat: String) -> String? {
      if let status = defaults.string(forKey: key) { return status }
      let legacy =
        "answer." + MemoryAccess.version([bot, chat, String(number), event].joined(separator: "|"))
      guard let prior = defaults.string(forKey: legacy) else { return nil }
      defaults.set(prior, forKey: key)
      return prior
    }
    func recordLink(_ defaults: UserDefaults, answered: Bool) {
      let value = defaults.string(forKey: linkedKey)
      if value == "answered" { return }
      if answered || value == nil {
        defaults.set(answered ? "answered" : "linked", forKey: linkedKey)
      }
    }
  }

  struct VerifiedJob: Equatable {
    let id: String
    let bot: String
    let event: String
    let version: Int
    let title: String
    let question: String
    var slackRoute: String?
    func key(_ number: Int) -> String {
      Receipt(bot: bot, number: number, event: event).digest
    }
  }

  // agent send addresses a chat, not an item. Two independent pending items
  // in one chat cannot be distinguished by a short answer like "yes".
  static func uniquePending(_ result: [String: Any], number: Int, bot: String, chat: String)
    throws
  {
    guard result["botId"] as? String == bot,
      result["nextCursor"] as? String == nil, result["cursor"] as? String == nil,
      result["truncated"] as? Bool != true, let rows = result["items"] as? [[String: Any]]
    else { throw ContinuityError.stale }
    // A different item's question may have been asked from this chat.
    // Filtering the CLI query by item owner chat alone would miss it.
    var matched = false
    for row in rows {
      guard row["status"] as? String == "needs_you", let n = row["number"] as? Int,
        let owner = (row["chat"] as? [String: Any])?["id"] as? String
      else { throw ContinuityError.stale }
      let q = row["question"] as? [String: Any]
      let asked = q?["asked"] as? [String: Any]
      let actor = asked?["actor"] as? [String: Any]
      let asker = actor?["chatId"] as? String
      if n == number {
        guard !matched, owner == chat, asker == nil || asker == chat else {
          throw ContinuityError.stale
        }
        matched = true
      } else if owner == chat || asker == chat {
        throw ContinuityError.stale
      }
    }
    guard matched else { throw ContinuityError.stale }
  }

  enum NavigationError: String, Error { case unconfirmed, background, multiple }
  @MainActor static func openChat(
    _ id: String, bot: String, current: () -> Bool,
    select: ([String]) async throws -> [String: Any],
    activate: () async throws -> Void
  ) async throws -> Bool {
    guard UUID(uuidString: id) != nil, UUID(uuidString: bot) != nil, current() else {
      throw ContinuityError.stale
    }
    let receipt = try await select(["bot", "chats", "open", id, "--bot", bot, "--focus"])
    guard current() else { throw ContinuityError.stale }
    guard receipt["focused"] as? Bool == true, receipt["chatId"] as? String == id,
      receipt["sessionId"] as? String == id
    else { throw NavigationError.unconfirmed }
    try await activate()
    return true
  }

  // Include minimized windows, but ignore menu strips and overlays. No
  // titles, image capture or Accessibility permission are required.
  struct Windows {
    let all: Set<CGWindowID>
    let visible: Set<CGWindowID>

    init(_ windows: [[String: Any]], pid: Int32) {
      var all = Set<CGWindowID>()
      var visible = Set<CGWindowID>()
      for info in windows {
        guard info[kCGWindowOwnerPID as String] as? Int32 == pid,
          info[kCGWindowLayer as String] as? Int == 0,
          (info[kCGWindowAlpha as String] as? Double ?? 1) > 0,
          let bounds = info[kCGWindowBounds as String] as? [String: Any],
          (bounds["Height"] as? Double ?? 0) >= 120,
          (bounds["Width"] as? Double ?? 0) >= 160,
          let id = info[kCGWindowNumber as String] as? CGWindowID
        else { continue }
        all.insert(id)
        if info[kCGWindowIsOnscreen as String] as? Bool == true { visible.insert(id) }
      }
      self.all = all
      self.visible = visible
    }

    func status(since original: Windows) -> NavigationError? {
      // Allow a reopen attempt even if several windows are minimized.
      guard !visible.isEmpty else { return .background }
      // A newly created window may have missed the original tab request.
      guard !visible.isDisjoint(with: original.all) else { return .unconfirmed }
      guard all.count == 1, original.all.count == 1 else { return .multiple }
      return nil
    }
  }

  // Snapshot the window IDs before asking Orca to select a tab. The CLI's
  // focus flag alone cannot confirm that macOS showed that window.
  @MainActor struct OrcaActivation {
    let target: NSRunningApplication
    let original: Windows
    static func snapshot(_ app: NSRunningApplication) throws -> Windows {
      guard
        let windows = CGWindowListCopyWindowInfo(
          [.optionAll, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
      else { throw NavigationError.unconfirmed }
      return Windows(windows, pid: app.processIdentifier)
    }
    init() throws {
      let matches = NSRunningApplication.runningApplications(
        withBundleIdentifier: "com.stablyai.orca"
      )
      .filter { !$0.isTerminated && $0.activationPolicy == .regular }
      guard matches.count == 1, let app = matches.first else { throw NavigationError.background }
      target = app
      original = try Self.snapshot(app)
    }

    func status() throws -> NavigationError? {
      let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
      // The user may have switched to another app while the CLI was busy.
      guard
        front == target.processIdentifier || front == NSRunningApplication.current.processIdentifier
      else { throw NavigationError.background }
      guard !target.isHidden, !target.isTerminated, front == target.processIdentifier
      else { return .background }
      let result = try Self.snapshot(target).status(since: original)
      if result == .unconfirmed { throw NavigationError.unconfirmed }
      return result
    }
    func focus() async throws {
      guard let url = target.bundleURL else { throw NavigationError.background }
      if try status() == nil { return }
      if target.isHidden { _ = target.unhide() }
      if NSApp.isActive { NSApp.yieldActivation(to: target) }
      _ = target.activate(from: .current, options: [])
      for _ in 0..<5 {
        try await Task.sleep(for: .milliseconds(60))
        if try status() == nil { return }
      }
      if try status() == .multiple { throw NavigationError.multiple }
      guard !target.isTerminated else { throw NavigationError.background }
      let configuration = NSWorkspace.OpenConfiguration()
      configuration.activates = true
      configuration.createsNewApplicationInstance = false
      configuration.addsToRecentItems = false
      configuration.promptsUserIfNeeded = false
      guard
        let opened = try? await NSWorkspace.shared.openApplication(
          at: url, configuration: configuration),
        opened.processIdentifier == target.processIdentifier
      else { throw NavigationError.background }
      for _ in 0..<12 {
        if try status() == nil { return }
        try await Task.sleep(for: .milliseconds(75))
      }
      if let error = try status() { throw error }
    }
  }

  @MainActor static func verifyJob(
    _ defaults: UserDefaults, number: Int, expected: String, forReply: Bool = false
  )
    async throws -> VerifiedJob
  {
    guard Preferences.load(defaults)?.sources.orca == true, number > 0,
      UUID(uuidString: expected) != nil
    else {
      throw ContinuityError.unavailable
    }
    let base = try OrcaLink.base(defaults)
    let link = try await OrcaLink.selected(defaults)
    guard !link.paused else { throw ContinuityError.unavailable }
    let list = try await OrcaLink.command(["bot", "chats", "--bot", link.id])
    guard let chats = list["chats"] as? [[String: Any]],
      chats.filter({ $0["id"] as? String == expected && $0["closed"] as? Bool == false }).count == 1
    else { throw forReply ? ContinuityError.unavailable : ContinuityError.stale }
    if forReply {
      let pending = try await OrcaLink.command([
        "bot", "item", "list", "--bot", link.id, "--status", "needs-you", "--limit", "100",
      ])
      do { try uniquePending(pending, number: number, bot: link.id, chat: expected) } catch {
        throw ContinuityError.unavailable
      }
    }
    // Read the versioned question last, immediately before the local receipt check.
    let result = try await OrcaLink.command(["bot", "item", "show", String(number)])
    guard let item = result["item"] as? [String: Any],
      Preferences.load(defaults)?.sources.orca == true, try OrcaLink.base(defaults) == base,
      try OrcaLink.metadata(base)["id"] as? String == link.id
    else { throw ContinuityError.stale }
    let id = try questionChat(item: item, number: number, expected: expected, bot: link.id)
    let question = item["question"] as? [String: Any]
    return VerifiedJob(
      id: id, bot: link.id, event: question?["eventId"] as? String ?? "",
      version: item["version"] as? Int ?? -1, title: item["title"] as? String ?? "",
      question: question?["text"] as? String ?? "")
  }

  @MainActor static func verifyReply(
    _ defaults: UserDefaults, number: Int, expected: String, stamp: String?, route: String?
  ) async throws -> VerifiedJob {
    var job = try await verifyJob(defaults, number: number, expected: expected, forReply: true)
    let directory = SlackLedger.directory(job.bot)
    let enabled = FileManager.default.fileExists(
      atPath: directory.appendingPathComponent("enabled").path)
    let ledger = enabled ? try SlackLedger.read(directory) : SlackLedger()
    let now = SlackLedger.now
    let identity = Receipt(bot: job.bot, number: number, event: job.event)
    let previousLink = defaults.string(forKey: identity.linkedKey)
    guard previousLink != "answered", previousLink == nil || route != nil else {
      throw ContinuityError.stale
    }
    try checkReply(
      job, number: number, stamp: stamp, route: route, ledger: ledger,
      flags: AnswerFlags.read(defaults, now: now), now: now)
    if route != nil { identity.recordLink(defaults, answered: false) }
    job.slackRoute = route
    return job
  }

  static func checkReply(
    _ job: VerifiedJob, number: Int, stamp: String?, route: String?, ledger: SlackLedger,
    flags: [String: Int], now: Int
  ) throws {
    let id = "job:" + String(number)
    let key = try SlackLedger.key(id, job.event)
    let actual = SlackRouting.jobStamp(job.bot, job.id, id, job.event)
    let receipt = ledger.find(key, now: now)
    // An undo reopens the card for inspection. It does not undo a Slack delivery.
    guard stamp == nil || stamp == actual,
      route == nil || stamp != nil,
      (flags[actual] ?? 0) <= 0, receipt?.answered != true,
      receipt.map({ SlackRouting.token($0.message, stamp: actual) }) == route,
      receipt != nil || !ledger.records.contains(where: { $0.key == key })
    else { throw ContinuityError.stale }
  }
  struct Preview {
    let number: Int
    let job: VerifiedJob
    let text: String
    let token = UUID().uuidString
    let expires = ContinuousClock.now.advanced(by: .seconds(300))
    var key: String { "answer." + job.key(number) }
    func previous(_ defaults: UserDefaults) -> String? {
      Receipt(bot: job.bot, number: number, event: job.event).previous(defaults, chat: job.id)
    }
  }

  @MainActor static func prepare(
    number: Int, expected: String, event: String, text: String,
    verify: () async throws -> VerifiedJob
  ) async throws -> Preview {
    let body = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard number > 0, UUID(uuidString: expected) != nil, !event.isEmpty,
      !body.isEmpty, !body.contains("\0"), body.utf8.count <= 16000
    else { throw ContinuityError.invalid }
    let job = try await verify()
    guard job.id == expected, !job.event.isEmpty, job.version >= 0,
      job.event + "." + String(job.version) == event
    else { throw ContinuityError.stale }
    return Preview(number: number, job: job, text: body)
  }

  @MainActor static func deliver(
    _ preview: Preview, token: String, defaults: UserDefaults,
    verify: () async throws -> VerifiedJob,
    send: ([String]) async throws -> [String: Any]
  ) async throws -> (status: String, request: String?) {
    guard ContinuousClock.now < preview.expires else { throw ContinuityError.expired }
    guard preview.token == token else {
      throw ContinuityError.stale
    }
    if let saved = preview.previous(defaults) { return (saved, nil) }
    guard try await verify() == preview.job else {
      throw ContinuityError.stale
    }
    if let saved = preview.previous(defaults) { return (saved, nil) }
    guard ContinuousClock.now < preview.expires else { throw ContinuityError.expired }
    // Bind the receipt locally. Nothing is appended to what the user reviewed.
    defaults.set("uncertain", forKey: preview.key)
    guard defaults.synchronize() else { return ("uncertain", nil) }
    guard
      let receipt = try? await send([
        "agent", "send", "orca_session_id:" + preview.job.id, "--text", preview.text,
      ]),
      receipt["status"] as? String == "accepted", let data = receipt["receipt"] as? [String: Any],
      data["orcaSessionId"] as? String == preview.job.id,
      let request = data["requestId"] as? String, !request.isEmpty
    else { return ("uncertain", nil) }
    defaults.set("accepted", forKey: preview.key)
    return ("accepted", request)
  }
  static func finished(_ wait: [String: Any], request: String) -> Bool {
    wait["requestId"] as? String == request && wait["status"] as? String == "done"
      && wait["outcome"] as? String == "success" && wait["turn"] as? String == "own"
  }
  // The request carries item and chat IDs only. Resolve a single read-only
  // Markdown attachment under the desktop client's managed storage.
  static func report(_ text: String, under base: URL) throws -> String {
    let prefix = "@\"" + base.path + "/"
    let files = text.components(separatedBy: prefix).dropFirst().compactMap { part -> String? in
      guard let end = part.firstIndex(of: "\"") else { return nil }
      let path = String(part[..<end])
      return path.hasSuffix(".md") ? path : nil
    }
    guard files.count == 1, let path = files.first else { throw ContinuityError.unavailable }
    let parts = path.components(separatedBy: "/")
    guard parts.count == 2, UUID(uuidString: parts[0]) != nil,
      !parts[1].hasPrefix("."), !parts[1].contains(where: { $0.isNewline || $0 == "\0" })
    else { throw ContinuityError.invalid }
    let dir = openDirectory(base.path)
    guard dir >= 0 else { throw ContinuityError.unavailable }
    defer { Darwin.close(dir) }
    let folder = openat(dir, parts[0], O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
    guard folder >= 0 else { throw ContinuityError.unavailable }
    defer { Darwin.close(folder) }
    let fd = openat(folder, parts[1], O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
    guard fd >= 0 else { throw ContinuityError.unavailable }
    let h = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    defer { try? h.close() }
    var st = stat()
    guard fstat(fd, &st) == 0, (st.st_mode & S_IFMT) == S_IFREG, st.st_nlink == 1, st.st_size > 0,
      st.st_size <= 1_000_000,
      let data = try h.read(upToCount: 1_000_001), data.count == st.st_size,
      let body = String(data: data, encoding: .utf8)
    else { throw ContinuityError.unavailable }
    return body
  }
  private static func openDirectory(_ path: String) -> Int32 {
    Darwin.open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
  }
  @MainActor static func readReport(
    _ defaults: UserDefaults, number: Int, expected: String, event: String? = nil
  )
    async throws -> String
  {
    guard number > 0, Preferences.load(defaults)?.sources.orca == true else {
      throw ContinuityError.stale
    }
    let link = try await OrcaLink.selected(defaults)
    let item = try await OrcaLink.command(["bot", "item", "show", String(number)])
    guard !link.paused, let job = item["item"] as? [String: Any],
      let question = job["question"] as? [String: Any], let raw = question["text"] as? String,
      try OrcaLink.metadata(OrcaLink.base(defaults))["id"] as? String == link.id
    else { throw ContinuityError.stale }
    _ = try questionChat(item: job, number: number, expected: expected, bot: link.id)
    if let event {
      guard let key = question["eventId"] as? String, let v = job["version"] as? Int,
        event == key + "." + String(v)
      else { throw ContinuityError.stale }
    }
    let base = URL.applicationSupportDirectory.appendingPathComponent(
      "orca/agent-session-attachments", isDirectory: true)
    return try report(raw, under: base)
  }
  static func activeSession(_ json: String, id: String, project: String) throws -> String {
    let parts = id.split(separator: ":")
    guard parts.count == 2, let prefix = parts.first, ["orca", "codex", "claude"].contains(prefix),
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
  @MainActor static func terminalWindow(
    _ body: [String: Any], sessions: SessionFeed, current: () -> Bool
  ) async throws -> SessionWindow {
    guard let id = body["id"] as? String, id.hasPrefix("codex:") || id.hasPrefix("claude:"),
      let project = body["project"] as? String, let questionKey = body["questionKey"] as? String
    else { throw ContinuityError.invalid }
    let json = try await sessions.read()
    let key = try activeSession(json, id: id, project: project)
    let snapshot = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
    let matches = (snapshot?["rows"] as? [[String: Any]] ?? []).filter { $0["id"] as? String == id }
    guard matches.count == 1, let row = matches.first, row["questionKey"] as? String == questionKey,
      id.hasPrefix("claude:") || row["client"] as? String == "terminal", current()
    else { throw ContinuityError.stale }
    let files = id.hasPrefix("codex:") ? try await sessions.filesForCLI(key) : nil
    let found = try await SessionWindow.locate(session: key, files: files)
    guard current() else { throw ContinuityError.stale }
    return found
  }

  @MainActor static func open(
    _ body: [String: Any], defaults: UserDefaults, sessions: SessionFeed?, current: () -> Bool
  ) async throws -> Bool {
    guard let id = body["id"] as? String else { throw ContinuityError.invalid }
    if id.hasPrefix("job:"), let n = Int(id.dropFirst(4)), let expected = body["chat"] as? String {
      let job = try await verifyJob(defaults, number: n, expected: expected)
      return try await openChat(
        job.id, bot: job.bot, current: current, select: { try await OrcaLink.command($0) },
        activate: OrcaActivation().focus)
    }
    guard let sessions, let project = body["project"] as? String else {
      throw ContinuityError.stale
    }
    if id.hasPrefix("claude:")
      || (id.hasPrefix("codex:") && body["client"] as? String == "terminal")
    {
      let target = try await terminalWindow(body, sessions: sessions, current: current)
      guard target.name == body["host"] as? String else { throw ContinuityError.stale }
      return try await target.focus()
    }
    let json = try await sessions.read()
    let key = try activeSession(json, id: id, project: project)
    guard current() else { throw ContinuityError.stale }
    if id.hasPrefix("codex:") {
      let snapshot = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
      let rows = snapshot?["rows"] as? [[String: Any]] ?? []
      let matches = rows.filter { $0["id"] as? String == id }
      guard matches.count == 1, let row = matches.first,
        let questionKey = body["questionKey"] as? String,
        row["questionKey"] as? String == questionKey
      else { throw ContinuityError.stale }
      let client = row["client"] as? String
      guard client == "codex-app", let url = URL(string: "codex://threads/" + key),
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
    let activation = try OrcaActivation()
    let response = try await OrcaLink.command(["terminal", "switch", "--terminal", term])
    guard current(), (response["focus"] as? [String: Any])?["navigated"] as? Bool == true else {
      return false
    }
    try await activation.focus()
    return true
  }
}
