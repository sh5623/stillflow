import AppKit

// The collector has no permission to inject keystrokes. Navigation is opt-in
// and based on the live session, never a window title or project name.
struct SessionWindow: Equatable, Sendable {
  struct ProcessInfo: Equatable, Sendable {
    let pid: Int
    let parent: Int
    let tty: String?
    let foregroundPID: Int
    var foreground: Bool { foregroundPID == group }
    let group: Int
    let birth: String
    let executable: String
    let path: String
  }
  struct FileID: Hashable, Sendable {
    let device: UInt64
    let inode: UInt64
  }
  struct Pane: Equatable, Sendable {
    let id: String
    let session: String
    let client: String
    let clientPID: Int
    var arguments: [String] { ["switch-client", "-c", client, "-t", id] }
  }
  struct Surface: Equatable, Sendable {
    let window: String
    let workspace: String
    let surface: String
    var arguments: [String] {
      ["--window", window, "focus-panel", "--workspace", workspace, "--panel", surface]
    }
  }
  enum Owner: Equatable, Sendable {
    case claude(pid: Int, birth: String)
    case codex(FileID)
  }
  enum Host: String, Sendable { case terminal, iterm, ghostty, cmux, claude, orca, application }
  let process: ProcessInfo
  let host: Host
  let desktop: Desktop
  let pane: Pane?
  let surface: Surface?
  static func tty(_ value: String) -> String? {
    var s = value.hasPrefix("/dev/") ? String(value.dropFirst(5)) : value
    if s.range(of: "^s[0-9]{1,5}$", options: .regularExpression) != nil { s = "tty" + s }
    guard s.range(of: "^ttys[0-9]{1,5}$", options: .regularExpression) != nil else { return nil }
    return "/dev/" + s
  }
  static func parse(_ data: String) -> [Int: ProcessInfo] {
    var found: [Int: ProcessInfo] = [:]
    for line in data.split(separator: "\n") {
      let parts = line.split(whereSeparator: { $0.isWhitespace }).map(String.init)
      guard parts.count >= 11, let pid = Int(parts[0]), let parent = Int(parts[1]),
        let group = Int(parts[2]), group > 0
      else { continue }
      let path = parts.dropFirst(10).joined(separator: " ")
      let command = URL(fileURLWithPath: path).lastPathComponent.lowercased()
      found[pid] = ProcessInfo(
        pid: pid, parent: parent, tty: tty(parts[4]), foregroundPID: Int(parts[3]) ?? -1,
        group: group,
        birth: parts[5...9].joined(separator: " "), executable: command, path: path)
    }
    return found
  }
  static func ancestors(_ process: ProcessInfo, table: [Int: ProcessInfo]) -> [ProcessInfo] {
    var out = [process]
    var next = process.parent
    while out.count < 32, let item = table[next], !out.contains(item) {
      out.append(item)
      next = item.parent
    }
    return out
  }
  static func verifiedClaude(_ info: ProcessInfo, pid: Int, birth: String) -> Bool {
    info.pid == pid && info.executable == "claude" && !birth.isEmpty && info.birth == birth
  }
  static func sameOwner(_ original: ProcessInfo, _ current: ProcessInfo) -> Bool {
    original.pid == current.pid && original.birth == current.birth && original.path == current.path
      && original.tty == current.tty && original.parent == current.parent
  }
  // lsof's device and inode fields only. File names, arguments, environment
  // variables, terminal contents and transcripts are not used for matching.
  static func fileOwner(_ output: String, requested: FileID, known: Set<FileID>) -> Int? {
    var pid: Int?
    var device: UInt64?
    var files: [Int: Set<FileID>] = [:]
    for line in output.split(separator: "\n") {
      switch line.first {
      case "p":
        pid = Int(line.dropFirst())
        device = nil
      case "f": device = nil
      case "D":
        device = UInt64(line.dropFirst().replacingOccurrences(of: "0x", with: ""), radix: 16)
      case "i":
        guard let pid, let device, let inode = UInt64(line.dropFirst()) else { continue }
        let id = FileID(device: device, inode: inode)
        if known.contains(id) { files[pid, default: []].insert(id) }
      default: break
      }
    }
    let matches = files.filter { $0.value.contains(requested) }
    guard matches.count == 1, let match = matches.first, match.value.count == 1 else { return nil }
    return match.key
  }
  static func matchPane(panes: String, clients: String, sessionTTY: String, lineage: Set<Int>)
    -> Pane?
  {
    func lines(_ input: String) -> [[String]] {
      input.components(separatedBy: "\n").map { $0.components(separatedBy: "|") }
    }
    let hits = lines(panes).filter {
      $0.count == 5 && $0[4] == "0" && tty($0[2]) == sessionTTY
        && lineage.contains(Int($0[3]) ?? -1)
    }
    guard hits.count == 1, let p = hits.first,
      p[1].range(of: "^%[0-9]+$", options: .regularExpression) != nil
    else { return nil }
    let viewers = lines(clients)
      .filter { $0.count == 4 && $0[0] == p[0] && $0[3] == "0" }
    guard viewers.count == 1, let client = viewers.first, let path = tty(client[1]),
      let pid = Int(client[2])
    else { return nil }
    return Pane(id: p[1], session: p[0], client: path, clientPID: pid)
  }
  static func matchSurface(_ data: Data, sessionTTY: String) throws -> Surface? {
    typealias Row = [String: Any]
    let json = try JSONSerialization.jsonObject(with: data) as? Row
    var matches: [Surface] = []
    for window in json?["windows"] as? [Row] ?? [] {
      for workspace in window["workspaces"] as? [Row] ?? [] {
        for pane in workspace["panes"] as? [Row] ?? [] {
          for item in pane["surfaces"] as? [Row] ?? [] {
            guard item["type"] as? String == "terminal",
              tty(item["tty"] as? String ?? "") == sessionTTY,
              let w = window["id"] as? String, let group = workspace["id"] as? String,
              let key = item["id"] as? String,
              [w, group, key].allSatisfy({ UUID(uuidString: $0) != nil })
            else { continue }
            matches.append(Surface(window: w, workspace: group, surface: key))
          }
        }
      }
    }
    return matches.count == 1 ? matches.first : nil
  }
  static func tool(_ command: String) throws -> URL {
    var dirs = Sources.bin.components(separatedBy: ":")
    if command == "cmux" { dirs.insert("/Applications/cmux.app/Contents/Resources/bin", at: 0) }
    guard
      let url = dirs.map({ URL(fileURLWithPath: $0).appendingPathComponent(command) }).first(
        where: { FileManager.default.isExecutableFile(atPath: $0.path) })
    else { throw SourceError.unavailable }
    return url
  }
  static func run(_ tool: URL, _ args: [String]) async throws -> String {
    String(decoding: try await Local.run(tool, args, input: Data(), timeout: 4), as: UTF8.self)
  }
  // A detached Orca terminal can be parented by the persistent Orca Agents
  // service rather than by the desktop process which owns its window.
  static func isOrcaHost(_ chain: [ProcessInfo]) -> Bool {
    chain.contains { p in
      p.path.hasSuffix("/Orca Agents.app/Contents/MacOS/orca-terminal-host")
        || p.path.hasSuffix("/Orca Agents.app/Contents/MacOS/Orca Agents")
        || p.path.hasSuffix("/Orca.app/Contents/Resources/bin/orca-terminal-host")
    }
  }

  static func kind(bundle: String) -> Host {
    switch bundle {
    case "com.apple.Terminal": .terminal
    case "com.googlecode.iterm2": .iterm
    case "com.mitchellh.ghostty": .ghostty
    case "com.cmuxterm.app": .cmux
    case "com.anthropic.claudefordesktop": .claude
    case "com.stablyai.orca": .orca
    default: .application
    }
  }

  @MainActor static func resolveHost(_ chain: [ProcessInfo]) -> (Host, Desktop)? {
    func destination(_ app: NSRunningApplication) -> (Host, Desktop)? {
      guard !app.isTerminated, app.activationPolicy == .regular, let bundle = app.bundleIdentifier,
        app.processIdentifier != getpid()
      else { return nil }
      return (
        kind(bundle: bundle),
        Desktop(pid: app.processIdentifier, bundle: bundle, launched: app.launchDate)
      )
    }
    if isOrcaHost(chain) {
      let windows = NSRunningApplication.runningApplications(
        withBundleIdentifier: "com.stablyai.orca"
      )
      .filter { !$0.isTerminated && $0.activationPolicy == .regular }
      guard windows.count == 1, let app = windows.first else { return nil }
      return destination(app)
    }
    // Account for helper processes used by Electron editors and terminal hosts.
    // No matching by project names, window titles, account data or terminal text.
    for p in chain.dropFirst() where p.pid > 1 {
      guard let app = NSRunningApplication(processIdentifier: pid_t(p.pid)),
        let host = destination(app)
      else { continue }
      if chain.first?.tty != nil || host.0 == .claude || host.0 == .orca { return host }
    }
    return nil
  }
  static func tmuxPane(tool: URL, tty: String, lineage: Set<Int>) async throws -> Pane? {
    let panes = try await run(
      tool,
      ["list-panes", "-a", "-F", "#{session_id}|#{pane_id}|#{pane_tty}|#{pane_pid}|#{pane_dead}"])
    let clients = try await run(
      tool, ["list-clients", "-F", "#{session_id}|#{client_tty}|#{client_pid}|#{client_readonly}"])
    return matchPane(panes: panes, clients: clients, sessionTTY: tty, lineage: lineage)
  }
  static func locate(owner: Owner, files: Set<FileID>) async throws -> Self {
    let table = try await processTable()
    let active: ProcessInfo
    switch owner {
    case .codex(let file):
      let listing = try await run(
        URL(fileURLWithPath: "/usr/sbin/lsof"), ["-nP", "-a", "-c", "codex", "-FpiD"])
      guard let pid = fileOwner(listing, requested: file, known: files), let proc = table[pid],
        proc.executable == "codex"
      else { throw SourceError.unavailable }
      active = proc
    case .claude(let pid, let birth):
      guard let proc = table[pid], verifiedClaude(proc, pid: pid, birth: birth) else {
        throw SourceError.stale
      }
      active = proc
    }
    var chain = ancestors(active, table: table)
    var pane: Pane?
    if chain.contains(where: { $0.executable == "tmux" || $0.executable.hasPrefix("tmux:") }) {
      guard let tty = active.tty,
        let bound = try await tmuxPane(
          tool: tool("tmux"), tty: tty, lineage: Set(chain.map(\.pid))),
        let outer = table[bound.clientPID], outer.tty == bound.client, outer.foreground
      else { throw SourceError.unavailable }
      pane = bound
      chain = ancestors(outer, table: table)
    }
    guard let (host, desktop) = await resolveHost(chain) else { throw SourceError.unavailable }
    var surface: Surface?
    if host == .cmux, let tty = pane?.client ?? active.tty,
      let json = try? await run(tool("cmux"), ["--id-format", "uuids", "tree", "--all", "--json"])
    {
      surface = try? matchSurface(Data(json.utf8), sessionTTY: tty)
    }
    return Self(process: active, host: host, desktop: desktop, pane: pane, surface: surface)
  }
}

extension SessionWindow {
  // No title, directory or session identifier is interpolated. Only a
  // canonical local tty is admitted. These scripts select, never type or run.
  static func script(host: Host, path: String, foreground: Int) throws -> String {
    guard tty(path) == path, foreground > 1 else { throw SourceError.invalid }
    switch host {
    case .terminal:
      return """
        tell application id "com.apple.Terminal"
          repeat with w in windows
            repeat with t in tabs of w
              if (tty of t as text) is "\(path)" then
                set selected of t to true
                set index of w to 1
                activate
                return true
              end if
            end repeat
          end repeat
        end tell
        return false
        """
    case .iterm:
      return """
        tell application id "com.googlecode.iterm2"
          repeat with w in windows
            repeat with t in tabs of w
              repeat with s in sessions of t
                if (tty of s as text) is "\(path)" then
                  select w
                  select t
                  select s
                  activate
                  return true
                end if
              end repeat
            end repeat
          end repeat
        end tell
        return false
        """
    case .ghostty:
      return """
        tell application id "com.mitchellh.ghostty"
          repeat with t in terminals
            if (tty of t as text) is "\(path)" and (pid of t) is \(foreground) then
              focus t
              return true
            end if
          end repeat
        end tell
        return false
        """
    default: throw SourceError.unavailable
    }
  }
  @MainActor func orcaTerminal(id: String) async -> OrcaTerminal? {
    guard host == .orca, process.tty != nil,
      let app = NSRunningApplication(processIdentifier: desktop.pid),
      app.launchDate == desktop.launched,
      app.bundleIdentifier == "com.stablyai.orca",
      let tool = app.bundleURL?.appendingPathComponent("Contents/Resources/bin/orca"),
      FileManager.default.isExecutableFile(atPath: tool.path)
    else { return nil }
    return try? await OrcaTerminal.resolve(tool: tool, id: id)
  }
  @MainActor func focus(terminal: OrcaTerminal?, current: () -> Bool) async throws -> OpenResult {
    let table = try await Self.processTable()
    guard current(), let live = table[process.pid], Self.sameOwner(process, live) else {
      throw SourceError.stale
    }
    let originalChain = Self.ancestors(live, table: table)
    var chain = originalChain
    if let pane {
      guard let outer = table[pane.clientPID], outer.tty == pane.client, outer.foreground else {
        throw SourceError.stale
      }
      chain = Self.ancestors(outer, table: table)
    }
    guard let (kind, target) = Self.resolveHost(chain), kind == host, target == desktop else {
      throw SourceError.stale
    }
    let tty = pane?.client ?? live.tty
    // Selecting a tab is optional. If no verified tab can be addressed (or
    // Automation is denied), bring only its verified owning app forward.
    var exact = false
    if host == .orca, let terminal {
      exact = (try? await terminal.focus()) == true
    } else if let surface {
      if let tool = try? Self.tool("cmux") {
        exact = (try? await Self.run(tool, surface.arguments)) != nil
      }
    } else if let tty, [.terminal, .iterm, .ghostty].contains(host) {
      let foreground = pane?.clientPID ?? live.foregroundPID
      if let script = try? Self.script(host: host, path: tty, foreground: foreground),
        let compiled = NSAppleScript(source: script)
      {
        var error: NSDictionary?
        exact = compiled.executeAndReturnError(&error).booleanValue && error == nil
      }
    }
    guard current(), desktop.focus() || exact else { return .unavailable }
    if let pane {
      let executable = try Self.tool("tmux")
      let latest = try await Self.processTable()
      guard current(), let owner = latest[process.pid], Self.sameOwner(process, owner),
        let tty = owner.tty,
        try await Self.tmuxPane(
          tool: executable, tty: tty, lineage: Set(Self.ancestors(owner, table: latest).map(\.pid)))
          == pane,
        current()
      else { throw SourceError.stale }
      _ = try await Self.run(executable, pane.arguments)
    }
    return exact ? .opened : .hostOnly
  }
  static func processTable() async throws -> [Int: ProcessInfo] {
    parse(
      try await run(
        URL(fileURLWithPath: "/usr/bin/env"),
        [
          "TZ=UTC", "LC_ALL=C", "/bin/ps", "-axww", "-o",
          "pid=,ppid=,pgid=,tpgid=,tty=,lstart=,comm=",
        ]))
  }
}
