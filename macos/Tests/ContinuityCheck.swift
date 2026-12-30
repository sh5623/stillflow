import Foundation

@main struct ContinuityCheck {
  static func check(_ result: Bool, _ description: String) {
    precondition(result, description)
  }
  @MainActor static func main() async throws {
    try settings()
    try await feed()
    try await history()
    try windows()
    try await orcaCommand()
    print("Native checks passed (picker, feed, badges, navigation)")
  }

  static func windows() throws {
    do {
      let sample = """
        102 99 102 102 ttys009 Mon Jan  5 01:02:03 2026 /usr/local/bin/claude
        99 90 99 102 ttys009 Mon Jan  5 01:02:01 2026 -/bin/zsh
        90 1 90 0 ?? Mon Jan  5 01:01:00 2026 /Applications/Ghostty.app/Contents/MacOS/ghostty
        """
      let procs = SessionWindow.parse(sample)
      let worker = procs[102]!
      let tty = "/dev/ttys009"
      check(worker.tty == tty && worker.foreground, "foreground tty")
      let lineage = SessionWindow.ancestors(worker, table: procs)
      check(
        lineage.last?.executable == "ghostty"
          && SessionWindow.kind(bundle: "com.mitchellh.ghostty") == .ghostty,
        "terminal host via ancestors")
      check(
        SessionWindow.verifiedClaude(worker, pid: 102, birth: "Mon Jan 5 01:02:03 2026"),
        "collector owner identity")
      check(
        !SessionWindow.verifiedClaude(worker, pid: 102, birth: "Mon Jan 5 01:02:02 2026"),
        "reject reused pid")
      check(
        !SessionWindow.verifiedClaude(worker, pid: 102, birth: ""), "reject missing process birth")
      check(
        !SessionWindow.verifiedClaude(worker, pid: 103, birth: worker.birth),
        "reject unrelated process")
      let moved = SessionWindow.parse(sample.replacingOccurrences(of: "ttys009", with: "ttys004"))
      check(!SessionWindow.sameOwner(worker, moved[102]!), "reject changed tty")
      let child = SessionWindow.parse(
        sample.replacingOccurrences(of: "102 102 ttys009", with: "102 120 ttys009"))
      check(
        SessionWindow.sameOwner(worker, child[102]!),
        "running a foreground command does not change session ownership")
      let hosted = SessionWindow.parse(
        sample.replacingOccurrences(
          of: "/Applications/Ghostty.app/Contents/MacOS/ghostty",
          with: "/example/Orca Agents.app/Contents/MacOS/orca-terminal-host"))
      check(
        SessionWindow.isOrcaHost(SessionWindow.ancestors(hosted[102]!, table: hosted)),
        "daemon-hosted Orca session")
      check(!SessionWindow.isOrcaHost(lineage), "a different app is not Orca")
      check(SessionWindow.kind(bundle: "com.stablyai.orca") == (.orca), "Orca app")
      check(SessionWindow.kind(bundle: "com.microsoft.VSCode") == (.application), "editor fallback")
      try orca()
      let requested = SessionWindow.FileID(device: 12, inode: 90)
      func owner(_ output: String) -> Int? {
        SessionWindow.fileOwner(
          output, requested: requested,
          known: [requested, SessionWindow.FileID(device: 12, inode: 91)])
      }
      check(owner("p100\nf1\nD0xc\ni90") == 100, "one CLI owns rollout")
      check(owner("p100\nf1\nD0xc\ni90\np200\nf5\nD0xc\ni90") == nil, "refuse two owners")
      check(
        owner("p100\nf1\nD0xc\ni90\nf7\nD0xc\ni91") == nil,
        "refuse client hosting multiple sessions")
      check(owner("p100\nf1\nD0xb\ni90") == nil, "same inode on different device")
      let panes = "$1|%7|/dev/ttys009|99|0\n$1|%3|/dev/ttys008|122|0"
      let client = "$1|/dev/ttys005|55|0"
      func pane(_ clients: String, _ ancestors: Set<Int> = [99, 102]) -> SessionWindow.Pane? {
        SessionWindow.matchPane(panes: panes, clients: clients, sessionTTY: tty, lineage: ancestors)
      }
      check(
        pane(client)?.arguments == ["switch-client", "-c", "/dev/ttys005", "-t", "%7"],
        "unique local tmux client")
      check(
        pane(client + "\n$1|/dev/ttys003|56|0") == nil && pane("") == nil,
        "ambiguous and detached tmux")
      check(pane(client, [102]) == nil, "unrelated pane owner")
      let win = UUID().uuidString
      let ws = UUID().uuidString
      let sid = UUID().uuidString
      let row = ["id": sid, "type": "terminal", "tty": tty]
      func surface(_ rows: [[String: String]]) throws -> SessionWindow.Surface? {
        let data = try JSONSerialization.data(withJSONObject: [
          "windows": [["id": win, "workspaces": [["id": ws, "panes": [["surfaces": rows]]]]]]
        ])
        return try SessionWindow.matchSurface(data, sessionTTY: tty)
      }
      check(
        try surface([row])?.arguments == [
          "--window", win, "focus-panel", "--workspace", ws, "--panel", sid,
        ], "cmux exact surface and workspace")
      check(try surface([row, row]) == nil, "ambiguous cmux surfaces")
      check(
        try surface([["id": sid, "type": "browser", "tty": tty]]) == nil, "exclude cmux browser")
      for host in [SessionWindow.Host.terminal, .iterm, .ghostty] {
        let script = try SessionWindow.script(host: host, path: tty, foreground: 102)
        check(
          script.contains(tty) && !script.contains("do script") && !script.contains("write text")
            && !script.contains("keystroke"), "navigation only " + host.rawValue)
        check(
          (try? SessionWindow.script(host: host, path: tty + "\n", foreground: 102)) == nil,
          "reject malformed tty " + host.rawValue)
      }
    }
  }

  static func settings() throws {
    let suite = "test.stillflow." + UUID().uuidString
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }
    let first = Settings.load(defaults)
    check(!first.configured && first.selected.isEmpty, "no collection before confirmation")
    check(first.object["sessionOrder"] as? String == "newest", "newest sessions first by default")
    check(first.providers.values.filter { $0 }.count == 4, "four providers preselected")
    let legacy = Data(#"{"claude":false,"codex":true,"extra":true}"#.utf8)
    defaults.set(legacy, forKey: "liveSources")
    let upgrade = Settings.load(defaults)
    check(!upgrade.configured && upgrade.selected.isEmpty, "upgrade requires confirmation too")
    check(
      upgrade.providers == ["claude": false, "codex": true, "gemini": false, "grok": false],
      "preselect previous choices")
    var body = upgrade.object
    body["theme"] = "light"
    body["menu"] = false
    body["language"] = "ko"
    body["sessionOrder"] = "oldest"
    body["questions"] = ["Private content"]
    let settings = try Settings.save(body, to: defaults)
    check(settings.configured && settings.selected == [.codex], "only selected providers")
    check(settings == Settings.load(defaults), "settings round trip")
    check(settings.object["sessionOrder"] as? String == "oldest", "persist oldest-first order")
    check(
      !settings.menu && settings.dock && settings.language == "ko" && settings.theme == "light",
      "preferences")
    check(defaults.data(forKey: "liveSources") == legacy, "preserve old preferences")
    let data = defaults.data(forKey: "flowSettingsV1")!
    check(!String(decoding: data, as: UTF8.self).contains("Private"), "only persist settings")
    body["providers"] = ["codex": true]
    check((try? Settings.save(body, to: defaults)) == nil, "incomplete selection rejected")
    body = settings.object
    body["theme"] = "invalid"
    check((try? Settings.save(body, to: defaults)) == nil, "invalid values rejected")
    body = settings.object
    for order: Any in ["session", "recent", "", true, NSNull()] {
      body["sessionOrder"] = order
      check((try? Settings.save(body, to: defaults)) == nil, "invalid session order rejected")
    }
    check(settings == Settings.load(defaults), "bad data does not modify settings")
    var previous = settings.object
    previous["hideIdle"] = true
    defaults.set(try JSONSerialization.data(withJSONObject: previous), forKey: "flowSettingsV1")
    check(
      Settings.load(defaults) == settings, "ignore the retired filter without losing preferences")
    previous.removeValue(forKey: "sessionOrder")
    defaults.set(try JSONSerialization.data(withJSONObject: previous), forKey: "flowSettingsV1")
    var migrated = settings
    migrated.sessionOrder = "newest"
    check(Settings.load(defaults) == migrated, "legacy selections and theme survive the new default")
    check(try Settings.save(migrated.object, to: defaults) == migrated, "save newest-first order")
    previous["sessionOrder"] = "session"
    defaults.set(try JSONSerialization.data(withJSONObject: previous), forKey: "flowSettingsV1")
    check(Settings.load(defaults) == settings, "migrate legacy fixed order to oldest session first")
    body = settings.object
    body["providers"] = settings.providers.mapValues { _ in false }
    let paused = try Settings.save(body, to: defaults)
    check(paused.selected.isEmpty && paused.configured, "deselect all to pause")
    defaults.set(Data("broken".utf8), forKey: "flowSettingsV1")
    check(!Settings.load(defaults).configured, "corrupt preferences do not enable collection")
  }

  @MainActor static func feed() async throws {
    typealias Row = Frame.Row
    let uuid = UUID().uuidString
    let claude = "claude:" + uuid
    let codex = "codex:" + uuid
    let apps: [Provider: Desktop] = Dictionary(
      uniqueKeysWithValues: Provider.allCases.enumerated().map { index, provider in
        (
          provider,
          Desktop(
            pid: Int32(index + 101), bundle: provider.bundleIDs.first!,
            launched: Date(timeIntervalSince1970: 100))
        )
      })
    let cursor: Row = ["device": 2, "inode": 300, "client": "terminal", "id": uuid]
    let rows: [Row] = [
      ["id": claude, "sources": ["claude"], "state": "reply", "client": "terminal"],
      [
        "id": codex, "sources": ["codex"], "state": "reply", "client": "codex-app",
        "questions": [["title": "A", "options": ["yes", "no"]], ["title": "B", "options": []]],
      ],
      [
        "id": "gemini:two", "sources": ["gemini"], "state": "reply", "approval": true,
        "questions": [["title": "permit?"]],
      ],
      ["id": "grok:ii", "sources": ["grok"], "state": "running"],
      ["id": "codex:issue", "sources": ["codex"], "state": "issue"],
      ["id": "claude:waiting", "sources": ["claude"], "state": "waiting"],
      ["id": "claude:done", "sources": ["claude"], "state": "done"],
      ["id": "codex:other", "sources": ["grok"], "state": "reply"],
    ]
    func sample(
      _ rows: [Row], _ selected: [Provider] = Provider.allCases, unavailable: [String] = [],
      partial: [String] = [], cursors: [Row] = [], proof: Row? = nil
    ) throws -> Frame {
      let native: Row = [
        "pulse": [
          "checked": 200_000, "unavailable": unavailable, "rows": rows, "partialSources": partial,
        ],
        "cursors": cursors,
        "claudeOwners": proof ?? [uuid: ["pid": 102, "birth": "test-start"]],
      ]
      return try Frame.assemble(
        JSONSerialization.data(withJSONObject: native), selected: selected,
        apps: apps.mapValues { [$0] })
    }
    func output(_ frame: Frame) throws -> [Row] {
      let pulse = try JSONSerialization.jsonObject(with: Data(frame.json.utf8)) as! Row
      return pulse["rows"] as! [Row]
    }
    let all = try sample(rows)
    check(
      all.count.indicator == "2", "count each explicit session once, including hidden question text"
    )
    check(!all.json.contains("permit?"), "approval text excluded")
    let shown = try output(all)
    let limited = shown.filter { $0["appOnly"] as? Bool == true }
    check(
      limited.count == 3 && limited.allSatisfy { $0["state"] as? String == "waiting" },
      "no duplicate detailed app or inferred activity")
    check(all.targets[codex] == .codexThread(UUID(uuidString: uuid)!), "validated Codex UUID")
    check(all.targets[claude] == .terminal(.claude(pid: 102, birth: "test-start")), "Claude CLI")
    check(
      !all.json.contains("test-start") && !all.json.contains("claudeOwners"),
      "no process proof exposed")
    let unknownOwner = try sample(rows, proof: [:])
    check(unknownOwner.targets[claude] == nil, "no action without owner proof")
    let staleOwner = SessionFeed(selected: [.claude]) { _, _ in unknownOwner }
    check(
      try await staleOwner.open(claude, expected: all.targets[claude]!) == .unavailable,
      "require same owner on click")
    check(all.targets["grok:app"] == nil, "app presence does not expose a destination")
    var hosted = rows[0]
    hosted["client"] = "hosted"
    let profile = try sample([hosted], [.claude])
    check(
      profile.count.indicator == "1" && profile.targets[claude] == all.targets[claude],
      "hosted request uses the verified process without rescanning the default folder")
    let shared = "com.todesktop.230313mzl4w4u92"
    check(Provider.grok.identifies(bundle: shared, file: "Grok Build.app"), "Grok Build identity")
    check(!Provider.grok.identifies(bundle: shared, file: "Cursor.app"), "exclude Cursor")
    check(
      !Provider.gemini.identifies(bundle: "com.macpaw.site.Gemini2", file: "Gemini.app"),
      "ignore the unrelated Gemini utility")
    let selected = try sample(rows, [.gemini])
    check(
      selected.count.indicator.isEmpty && !selected.json.contains("claude")
        && !selected.json.contains("codex"),
      "remove disabled sources")
    let offline = try sample(rows, [.codex], unavailable: ["codex"])
    check(
      offline.count == .unknown && offline.count.indicator == "?" && offline.targets[codex] == nil,
      "unavailable source never leaves stale badge")
    let incomplete = try sample(rows, [.claude, .codex], unavailable: ["codex"])
    check(incomplete.count.indicator == "1+", "preserve independently confirmed questions")
    let partial = try sample(rows, [.codex], partial: ["codex"])
    check(partial.count.indicator == "1+", "partial reads produce lower bounds")
    let unknown = try sample([], [.codex], partial: ["codex"])
    check(unknown.count.indicator == "?", "partial silence is unknown")
    let stale: Row = ["id": codex, "sources": ["codex"], "state": "unconfirmed"]
    let uncertain = try sample([stale])
    let mixed = try sample([rows[0], stale])
    check(
      uncertain.count.indicator == "?" && mixed.count.indicator == "1+",
      "unconfirmed input is not a knot or silence")
    let duplicate = try sample([rows[1], rows[1]], [.codex])
    check(
      duplicate.count.confirmed == 0 && duplicate.targets[codex] == nil, "ambiguous IDs rejected")
    let terminal: Row = [
      "id": codex, "sources": ["codex"], "state": "running", "client": "terminal",
    ]
    let cli = try sample([terminal], [.codex], cursors: [cursor])
    let remembered = try JSONSerialization.jsonObject(with: cli.state) as! Row
    check(
      Set(remembered.keys) == ["cursors"] && !cli.json.contains("inode"),
      "only cursors retained, private to native code")
    check(
      cli.targets[codex] == .terminal(.codex(.init(device: 2, inode: 300))),
      "verified file identity")
    let ambiguous = try sample([terminal], [.codex], cursors: [cursor, cursor])
    check(ambiguous.targets[codex] == nil, "never guess between cursors")
    let request = try SessionFeed.request([.gemini], state: Data("{}".utf8))
    let live = try JSONSerialization.jsonObject(with: request) as! [String: [String: Bool]]
    check(
      live["live"] == ["claude": false, "codex": false, "gemini": true, "grok": false],
      "isolated selection")
    let feed = SessionFeed(selected: [.codex]) { _, _ in offline }
    check(
      try await feed.open(codex, expected: all.targets[codex]!) == .unavailable,
      "reject a disappeared session")
    let delayed = SessionFeed(selected: [.codex]) { _, _ in
      try? await Task.sleep(for: .seconds(1))
      return cli
    }
    let pending = Task { try? await delayed.read() }
    try await Task.sleep(for: .milliseconds(15))
    delayed.invalidate()
    check(await pending.value == nil, "ignore in-flight samples on source change")
    check((try? await delayed.read()) == nil, "never restart old readers")
  }
}

extension ContinuityCheck {
  // Exercise the exact CLI exit codes and argument shapes without touching
  // the user's terminals. Only the virtual terminal below accepts a switch.
  static func orcaCommand() async throws {
    let manager = FileManager.default
    let dir = manager.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try manager.createDirectory(at: dir, withIntermediateDirectories: false)
    defer { try? manager.removeItem(at: dir) }
    let cli = dir.appendingPathComponent("routing-test")
    let tool = """
      #!/bin/sh
      case "$*" in
        "agent show sample-1 --json")
          echo '{"ok":false,"error":{"code":"agent_provider_id","message":"sample-1 is linked to orca_session_id:sample-addr."}}'
          exit 1;;
        "agent show orca_session_id:sample-addr --json")
          echo '{"ok":true,"result":{"orcaSessionId":"sample-addr","kind":"terminal","places":[{"orcaSessionId":"sample-addr","hostId":"local","kind":"terminal","agent":"claude","terminalHandle":"term_demo"}]}}';;
        "terminal switch --terminal term_demo --json")
          echo '{"ok":true,"result":{"focus":{"navigated":true,"handle":"term_demo"}}}';;
        *) exit 17;;
      esac
      """
    try tool.write(to: cli, atomically: true, encoding: .utf8)
    try manager.setAttributes([.posixPermissions: 0o700], ofItemAtPath: cli.path)
    let route = try await OrcaTerminal.resolve(tool: cli, id: "claude:sample-1")
    check(
      try await route?.focus() == true,
      "select the exact Orca terminal even when lookup uses a diagnostic")
    check(
      try await OrcaTerminal.resolve(tool: cli, id: "codex:sample-1") == nil,
      "reject provider mismatch")
    check(
      try await OrcaTerminal.resolve(tool: cli, id: "claude:--help") == nil,
      "never pass flags as IDs")
  }

  static func orca() throws {
    let session = UUID().uuidString.lowercased()
    let address = UUID().uuidString.lowercased()
    let handle = "term_" + UUID().uuidString.lowercased()
    let tool = URL(fileURLWithPath: "/example/Orca.app/Contents/Resources/bin/orca")
    func lookup(_ list: String) throws -> String? {
      let error: [String: Any] = [
        "ok": false,
        "error": [
          "code": "agent_provider_id",
          "message": session
            + " is the agent's own conversation id, not its Orca session ID. Address it as " + list
            + ".",
        ],
      ]
      return OrcaTerminal.address(
        try JSONSerialization.data(withJSONObject: error), session: session)
    }
    check(try lookup("orca_session_id:" + address) == address, "resolve typed provider diagnostic")
    check(
      try lookup("orca_session_id:" + address + " or orca_session_id:" + session) == nil,
      "never choose between two Orca sessions")
    check(try lookup("orca_session_id:--environment local") == nil, "only canonical IDs")
    func resolve(
      host: String = "local", kind: String = "terminal", agent: String = "claude", n: Int = 1,
      tab: String? = nil
    ) throws -> String? {
      let row = [
        "kind": kind, "agent": agent, "hostId": host, "orcaSessionId": address,
        "terminalHandle": tab ?? handle, "lastAssistantMessage": "not for display",
      ]
      let result: [String: Any] = [
        "ok": true,
        "result": [
          "kind": kind, "orcaSessionId": address, "places": Array(repeating: row, count: n),
        ],
      ]
      return OrcaTerminal.terminal(
        try JSONSerialization.data(withJSONObject: result), address: address, provider: "claude")
    }
    check(try resolve() == handle, "one exact local handle")
    check(try resolve(host: "remote") == nil, "never switch a paired host")
    check(try resolve(kind: "chat") == nil, "no guessed chat destination")
    check(try resolve(agent: "codex") == nil, "no cross-provider match")
    check(try resolve(n: 2) == nil, "multiple places are ambiguous")
    check(try resolve(tab: "other") == nil, "require terminal handle")
    let route = OrcaTerminal(tool: tool, handle: handle)
    for (id, navigated) in [(handle, true), (handle, false), ("term_other", true)] {
      let response: [String: Any] = [
        "ok": true, "result": ["focus": ["navigated": navigated, "handle": id]],
      ]
      check(
        route.confirmed(try JSONSerialization.data(withJSONObject: response))
          == (id == handle && navigated), "confirm exact navigation, not merely command acceptance")
    }
  }
}
