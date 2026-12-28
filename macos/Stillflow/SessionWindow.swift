import AppKit

// The collector has no permission to inject keystrokes. Navigation is opt-in
// and based on the live session, never a window title or project name.
struct SessionWindow: Equatable, Sendable {
  struct ProcessInfo: Equatable, Sendable {
    let pid: Int
    let parent: Int
    let tty: String?
    let foreground: Bool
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
  enum Host: String, Sendable { case terminal, iterm, ghostty, cmux, claude }
  let process: ProcessInfo
  let host: Host
  let hostPID: Int
  let pane: Pane?
  let surface: Surface?
  var name: String { pane != nil ? "tmux" : host.rawValue }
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
        pid: pid, parent: parent, tty: tty(parts[4]), foreground: Int(parts[3]) == group,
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
  static func verifiedClaude(_ info: ProcessInfo, meta: [String: Any], session: String) -> Bool {
    guard info.executable == "claude", meta["pid"] as? Int == info.pid,
      meta["sessionId"] as? String == session,
      ["waiting", "blocked", "needs_input"].contains(meta["status"] as? String ?? ""),
      let born = meta["procStart"] as? String, !born.isEmpty
    else { return false }
    return born.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ") == info.birth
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
    else { throw ContinuityError.unavailable }
    return url
  }
  static func run(_ tool: URL, _ args: [String]) async throws -> String {
    String(decoding: try await Local.run(tool, args, input: Data(), timeout: 4), as: UTF8.self)
  }
  static func matchHost(_ chain: [ProcessInfo]) -> (Host, Int)? {
    let hosts: [(Host, String)] = [
      (.terminal, "Terminal.app"), (.iterm, "iTerm.app"), (.ghostty, "Ghostty.app"),
      (.cmux, "cmux.app"), (.claude, "Claude.app"),
    ]
    for p in chain {
      if let h = hosts.first(where: { p.path.contains("/" + $0.1 + "/Contents/MacOS/") }) {
        return (h.0, p.pid)
      }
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
  static func locate(session: String, files: (FileID, Set<FileID>)?) async throws -> Self {
    let table = try await processTable()
    let active: ProcessInfo
    if let (file, known) = files {
      let listing = try await run(
        URL(fileURLWithPath: "/usr/sbin/lsof"), ["-nP", "-a", "-c", "codex", "-FpiD"])
      guard let pid = fileOwner(listing, requested: file, known: known), let proc = table[pid],
        proc.executable == "codex"
      else { throw ContinuityError.unavailable }
      active = proc
    } else {
      let folder = Sources.home.appendingPathComponent(".claude/sessions")
      let matches = table.values.filter { proc in
        guard proc.executable == "claude",
          let data = try? AgentPicture.read(
            folder.appendingPathComponent(String(proc.pid) + ".json"), limit: 65536),
          let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return false }
        return verifiedClaude(proc, meta: info, session: session)
      }
      guard matches.count == 1, let match = matches.first else { throw ContinuityError.unavailable }
      active = match
    }
    var chain = ancestors(active, table: table)
    if files == nil, let (host, pid) = matchHost(chain), host == .claude {
      return Self(process: active, host: host, hostPID: pid, pane: nil, surface: nil)
    }
    guard let sessionTTY = active.tty, active.foreground else { throw ContinuityError.unavailable }
    var pane: Pane?
    if chain.contains(where: { $0.executable == "tmux" || $0.executable.hasPrefix("tmux:") }) {
      guard
        let bound = try await tmuxPane(
          tool: tool("tmux"), tty: sessionTTY, lineage: Set(chain.map(\.pid))),
        let outer = table[bound.clientPID], outer.tty == bound.client, outer.foreground
      else { throw ContinuityError.unavailable }
      pane = bound
      chain = ancestors(outer, table: table)
    }
    guard let (host, pid) = matchHost(chain), host != .claude else {
      throw ContinuityError.unavailable
    }
    var surface: Surface?
    if host == .cmux {
      let json = try await run(tool("cmux"), ["--id-format", "uuids", "tree", "--all", "--json"])
      surface = try matchSurface(Data(json.utf8), sessionTTY: pane?.client ?? sessionTTY)
      guard surface != nil else { throw ContinuityError.unavailable }
    }
    return Self(process: active, host: host, hostPID: pid, pane: pane, surface: surface)
  }
}

extension SessionWindow {
  // No draft, title, directory or session identifier is interpolated. Only a
  // canonical local tty is admitted. These scripts select, never type or run.
  static func script(host: Host, path: String, foreground: Int) throws -> String {
    guard tty(path) == path, foreground > 1 else { throw ContinuityError.invalid }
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
    default: throw ContinuityError.unavailable
    }
  }
  @MainActor func focus() async throws -> Bool {
    guard let app = NSRunningApplication(processIdentifier: pid_t(hostPID)), !app.isTerminated
    else { throw ContinuityError.unavailable }
    if host == .claude {
      guard app.bundleIdentifier == "com.anthropic.claudefordesktop" else {
        throw ContinuityError.stale
      }
      return app.activate(options: [])
    }
    guard let outerTTY = pane?.client ?? process.tty else { throw ContinuityError.unavailable }
    if let surface {
      _ = try await Self.run(Self.tool("cmux"), surface.arguments)
      _ = app.activate(options: [])
    } else {
      let expected =
        host == .terminal
        ? "com.apple.Terminal" : host == .iterm ? "com.googlecode.iterm2" : "com.mitchellh.ghostty"
      guard app.bundleIdentifier == expected else { throw ContinuityError.stale }
      let script = try Self.script(
        host: host, path: outerTTY, foreground: pane?.clientPID ?? process.pid)
      var error: NSDictionary?
      guard let compiled = NSAppleScript(source: script),
        compiled.executeAndReturnError(&error).booleanValue, error == nil
      else { throw ContinuityError.unavailable }
    }
    if let pane {
      let executable = try Self.tool("tmux")
      guard let tty = process.tty,
        try await Self.tmuxPane(
          tool: executable, tty: tty,
          lineage: Set((try await Self.processChain(for: process)).map(\.pid))) == pane
      else { throw ContinuityError.stale }
      _ = try await Self.run(executable, pane.arguments)
    }
    return true
  }

  private static func processChain(for process: ProcessInfo) async throws -> [ProcessInfo] {
    let table = try await processTable()
    guard table[process.pid] == process else { throw ContinuityError.stale }
    return ancestors(process, table: table)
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
