import AppKit

// Only a known bundle already running on this Mac can become an app-only row.
// Do not enumerate windows, read screen contents or guess a question from a title.
struct Desktop: Equatable, Sendable {
  let pid: pid_t
  let bundle: String
  let launched: Date?

  @MainActor static func running(_ selected: [Provider]) -> [Provider: [Desktop]] {
    var result = [Provider: [Desktop]]()
    for provider in selected {
      let matches = provider.bundleIDs.flatMap {
        NSRunningApplication.runningApplications(withBundleIdentifier: $0)
      }.filter { !$0.isTerminated && $0.isFinishedLaunching && $0.activationPolicy != .prohibited }
      for app in matches {
        guard let bundle = app.bundleIdentifier,
          provider.identifies(bundle: bundle, file: app.bundleURL?.lastPathComponent)
        else { continue }
        result[provider, default: []].append(
          Desktop(pid: app.processIdentifier, bundle: bundle, launched: app.launchDate))
      }
    }
    return result
  }

  @MainActor func focus() -> Bool {
    guard let app = NSRunningApplication(processIdentifier: pid), !app.isTerminated,
      app.bundleIdentifier == bundle, app.launchDate == launched
    else { return false }
    if app.isActive { return true }
    if app.isHidden { _ = app.unhide() }
    NSApp?.yieldActivation(to: app)
    return app.activate(options: [])
  }
}

enum OpenResult: String, Sendable { case opened, hostOnly, unavailable }

enum Destination: Equatable, Sendable {
  case desktop(Desktop)
  case codexThread(UUID)
  case terminal(SessionWindow.Owner)
}

struct QuestionCount: Equatable, Sendable {
  let confirmed: Int
  let incomplete: Bool
  static let clear = Self(confirmed: 0, incomplete: false)
  static let unknown = Self(confirmed: 0, incomplete: true)
  var indicator: String {
    if confirmed == 0 { return incomplete ? "?" : "" }
    return String(confirmed) + (incomplete ? "+" : "")
  }
}

// The page receives a display snapshot only. Keep collector offsets, file
// identities and process IDs on the native side, in memory for this selection.
struct Frame: Sendable {
  typealias Row = [String: Any]
  let json: String
  let count: QuestionCount
  let state: Data
  let targets: [String: Destination]
  let files: Set<SessionWindow.FileID>
  let summaries: [TaskRecord]

  func liveJSON(history: HistoryUpdate) throws -> String {
    guard var pulse = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? Row,
      var rows = pulse["rows"] as? [Row]
    else { throw SourceError.invalid }
    for index in rows.indices {
      guard let id = rows[index]["id"] as? String else { continue }
      history.timing[id]?.apply(to: &rows[index])
    }
    pulse["rows"] = rows
    pulse["historyRevision"] = history.revision
    return String(decoding: try JSONSerialization.data(withJSONObject: pulse), as: UTF8.self)
  }

  static func assemble(_ raw: Data, selected: [Provider], apps: [Provider: [Desktop]]) throws
    -> Frame
  {
    guard let result = try JSONSerialization.jsonObject(with: raw) as? Row,
      let cursors = result["cursors"] as? [Row],
      var pulse = result["pulse"] as? Row, let rows = pulse["rows"] as? [Row],
      let partial = pulse["partialSources"] as? [String],
      let unavailable = pulse["unavailable"] as? [String], let checked = pulse["checked"] as? Int
    else { throw SourceError.invalid }

    let owners = result["claudeOwners"] as? [String: Row] ?? [:]
    var files = Set<SessionWindow.FileID>()
    var cli = [String: [SessionWindow.FileID]]()
    for cursor in cursors {
      guard let device = cursor["device"] as? UInt64, let inode = cursor["inode"] as? UInt64,
        inode != 0
      else { continue }
      let file = SessionWindow.FileID(device: device, inode: inode)
      files.insert(file)
      if let key = cursor["id"] as? String, cursor["client"] as? String == "terminal" {
        cli[key, default: []].append(file)
      }
    }

    var output = [Row]()
    var targets = [String: Destination]()
    var detailed = Set<Provider>()
    var count = 0
    let grouped = Dictionary(grouping: rows) { $0["id"] as? String ?? "" }
    for var row in rows {
      guard let id = row["id"] as? String, grouped[id]?.count == 1,
        let sources = row["sources"] as? [String], sources.count == 1,
        let provider = Provider(rawValue: sources[0]), selected.contains(provider),
        id.hasPrefix(provider.rawValue + ":"), !unavailable.contains(provider.rawValue)
      else { continue }
      let key = String(id.dropFirst(provider.rawValue.count + 1))
      guard !key.isEmpty else { continue }

      // Some clients expose an explicit input request without the question body.
      // Approvals, errors, idle sessions and plain app presence never count.
      if row["state"] as? String == "reply" {
        if row["approval"] as? Bool == true {
          row["state"] = "waiting"
          row.removeValue(forKey: "questions")
        } else {
          count += 1
        }
      }
      let client = row["client"] as? String
      if client == provider.rawValue + "-app" {
        detailed.insert(provider)
        if provider == .codex, let uuid = UUID(uuidString: key) {
          targets[id] = .codexThread(uuid)
        } else if let matches = apps[provider], matches.count == 1, let app = matches.first {
          targets[id] = .desktop(app)
        }
      } else if provider == .claude, client == "terminal" || client == "hosted" || client == nil,
        let owner = owners[key], let pid = owner["pid"] as? Int, pid > 1,
        let birth = owner["birth"] as? String, !birth.isEmpty
      {
        targets[id] = .terminal(.claude(pid: pid, birth: birth))
      } else if provider == .codex, client == "terminal", let matches = cli[key], matches.count == 1
      {
        targets[id] = .terminal(.codex(matches[0]))
      }
      row["canOpen"] = targets[id] != nil
      output.append(row)
    }

    for provider in selected where !detailed.contains(provider) {
      let name = provider.rawValue
      let id = name + ":app"
      guard let matches = apps[provider], !matches.isEmpty, grouped[id] == nil else { continue }
      let started =
        matches.compactMap(\.launched).min().map { Int($0.timeIntervalSince1970 * 1000) } ?? checked
      output.append([
        "id": id, "title": name.capitalized, "project": "",
        "sources": [name], "state": "waiting", "client": name + "-app",
        "appOnly": true, "canOpen": false, "started": started, "updated": started,
      ])
    }
    pulse["rows"] = output
    let incomplete =
      output.contains { $0["state"] as? String == "unconfirmed" }
      || selected.contains {
        partial.contains($0.rawValue) || unavailable.contains($0.rawValue)
      }
    return Frame(
      json: String(decoding: try JSONSerialization.data(withJSONObject: pulse), as: UTF8.self),
      count: QuestionCount(confirmed: count, incomplete: incomplete),
      state: try JSONSerialization.data(withJSONObject: ["cursors": cursors]),
      targets: targets, files: files, summaries: output.compactMap(TaskRecord.init))
  }
}

@MainActor final class SessionFeed {
  typealias Collect = @Sendable (Data, [Provider]) async throws -> Frame
  private let selected: [Provider]
  private let collect: Collect
  private var state = Data("{}".utf8)
  private var inFlight: Task<Frame, Error>?
  private var active = true

  init(selected: [Provider], collect: @escaping Collect = SessionFeed.collectLocal) {
    self.selected = selected
    self.collect = collect
  }

  func invalidate() {
    active = false
    inFlight?.cancel()
    state = Data()
  }

  static nonisolated func request(_ selected: [Provider], state: Data) throws -> Data {
    guard var live = try JSONSerialization.jsonObject(with: state) as? Frame.Row else {
      throw SourceError.invalid
    }
    for provider in Provider.allCases { live[provider.rawValue] = selected.contains(provider) }
    return try JSONSerialization.data(withJSONObject: ["live": live])
  }

  static nonisolated func collectLocal(_ input: Data, _ selected: [Provider]) async throws -> Frame
  {
    let raw = try await Local.run(
      Local.directory.appendingPathComponent("collector"), ["desktop"], input: input, timeout: 13)
    try Task.checkCancellation()
    let apps = await Desktop.running(selected)
    return try Frame.assemble(raw, selected: selected, apps: apps)
  }

  func read() async throws -> Frame {
    guard active else { throw SourceError.stale }
    if let inFlight {
      let frame = try await inFlight.value
      guard active else { throw SourceError.stale }
      return frame
    }
    let task = Task.detached { [state, selected, collect] in
      try Task.checkCancellation()
      let input = try Self.request(selected, state: state)
      return try await collect(input, selected)
    }
    inFlight = task
    defer { inFlight = nil }
    let frame = try await task.value
    guard active else { throw SourceError.stale }
    state = frame.state
    return frame
  }

  // The bridge accepts only a row ID. Resolve the destination again on click,
  // and recheck terminal ownership after the potentially slow process lookup.
  func open(_ id: String, expected: Destination) async throws -> OpenResult {
    let current = try await read()
    guard active, current.targets[id] == expected else { return .unavailable }
    switch expected {
    case .desktop(let app):
      return app.focus() ? .opened : .unavailable
    case .codexThread(let uuid):
      guard let url = URL(string: "codex://threads/" + uuid.uuidString.lowercased()),
        let app = NSWorkspace.shared.urlForApplication(toOpen: url),
        Bundle(url: app)?.bundleIdentifier == "com.openai.codex"
      else { return .unavailable }
      return NSWorkspace.shared.open(url) ? .opened : .unavailable
    case .terminal(let owner):
      let window = try await SessionWindow.locate(owner: owner, files: current.files)
      guard active else { return .unavailable }
      let terminal = await window.orcaTerminal(id: id)
      guard active, try await read().targets[id] == expected, active else { return .unavailable }
      return try await window.focus(terminal: terminal) { self.active }
    }
  }
}
