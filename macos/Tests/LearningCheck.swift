import Darwin
import Foundation

@main enum LearningCheck {
  static func check(_ ok: Bool, _ label: String) {
    precondition(ok, label)
    print("OK · " + label)
  }
  @MainActor static func main() async throws {
    let fm = FileManager.default
    let dir = URL(fileURLWithPath: "/private/tmp").appendingPathComponent(
      "learning-" + UUID().uuidString)
    try fm.createDirectory(
      at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
    let suite = "test.learning." + UUID().uuidString
    let defaults = UserDefaults(suiteName: suite)!
    defer {
      try? fm.removeItem(at: dir)
      defaults.removePersistentDomain(forName: suite)
    }
    let store = ContinuityStore(directory: dir)
    let project = dir.appendingPathComponent("gallery")
    try fm.createDirectory(at: project, withIntermediateDirectories: false)
    let path = project.resolvingSymlinksInPath().standardizedFileURL.path
    let live = LiveSources(claude: true, codex: true)
    var sources = Sources(
      orca: false, ledgers: false, folder: nil, previousFolders: nil, profile: nil)
    func persist() throws {
      defaults.set(
        try JSONEncoder().encode(Preferences(sources: sources, landing: "flow")),
        forKey: "dashboard")
      defaults.set(try JSONEncoder().encode(live), forKey: "liveSources")
    }
    try persist()
    var emptyBoard = ContinuityBook(profiles: [])
    check(emptyBoard.canStartFirstProject(sources), "a view-only board can opt into one project")
    var observed = sources
    observed.orca = true
    check(!emptyBoard.canStartFirstProject(observed), "bot feeds keep their own setup path")
    observed.orca = false
    observed.ledgers = true
    check(!emptyBoard.canStartFirstProject(observed), "interviews never opt into a reviewer")
    emptyBoard.unreadable = 1
    check(!emptyBoard.canStartFirstProject(sources), "unknown ownership blocks the shortcut")
    let stub = dir.appendingPathComponent("collector")
    let count = dir.appendingPathComponent("calls")
    let answer = """
      #!/bin/sh
      cat >/dev/null
      echo run >> '\(count.path)'
      printf '%s' '{"ok":true,"review":{"kind":"interview","rule":"Make previews legible.","evidence":"Date was clipped","question":"Check on phones next time?","replaces":""}}'
      """
    try Data(answer.utf8).write(to: stub)
    try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: stub.path)
    let runner = LearningRunner(store: store, defaults: defaults, tool: stub)
    defer { runner.reset() }
    var p = ProjectAgent(
      root: path, name: "Example", icon: "sprout", provider: "claude", purpose: "Review")
    let id = p.id
    let body = "Date was clipped in the narrow preview. Moved it before the title."
    let event: [String: Any] = [
      "hook_event_name": "Stop", "cwd": path, "session_id": "sample",
      "last_assistant_message": body,
    ]
    func make(_ d: [String: Any], _ tool: String = "claude") throws -> WorkResult? {
      WorkResult.make(d, provider: tool, book: try store.load())
    }
    try store.change { $0.profiles.append(p) }
    check(try make(event) == nil, "existing user never opts in by accident")
    p.enabled = ["claude", "codex"]
    p.learning = LearningSettings(inputs: p.enabled)
    try store.change { $0.profiles = [p] }
    for args: [String: Any] in [
      ["cwd": path + "-other"], ["hook_event_name": "StopFailure"], ["agent_id": "nested"],
      ["stop_hook_active": true],
      ["last_assistant_message": "password=secret in a longer final reply"],
      ["background_tasks": ["busy"]],
    ] {
      let e = event.merging(args) { _, right in right }
      check(try make(e) == nil, "ignore out-of-scope, incomplete or sensitive result")
    }
    let input = try make(event, "codex")!
    let instant = Date()
    let fd = try LearningChannel.listen(dir)
    let long = String(repeating: "가", count: 2800)
    for n in 1...5 {
      let event = WorkResult(
        profile: id, generation: input.generation, provider: "codex", session: "long-\(n)",
        text: long)
      LearningChannel.send(event, directory: dir)
    }
    for n in 1...5 {
      let event = LearningChannel.receive(fd)
      check(
        event?.text == long && event?.session == "long-\(n)",
        "receive burst of long results without clipping")
    }
    close(fd)
    runner.synchronize()
    check(runner.listening, "private app channel is available")
    for _ in 0..<10 {
      LearningChannel.send(input, directory: dir)
      runner.tick(now: instant)
    }
    check(
      runner.queued(id) && !fm.fileExists(atPath: count.path), "ten turns, no immediate AI activity"
    )
    runner.tick(now: instant.addingTimeInterval(119))
    check(!fm.fileExists(atPath: count.path), "wait for a quiet session")
    runner.tick(now: instant.addingTimeInterval(121))
    for _ in 0..<70 {
      if (try store.load()).profiles.first?.records.count == 1 { break }
      try await Task.sleep(for: .milliseconds(100))
    }
    func current() throws -> ProjectAgent { try store.load().profiles[0] }
    var manager = try current()
    check(
      manager.records.count == 1 && manager.records[0].question != nil
        && manager.guidelines.isEmpty, "one optional interview, no auto approval")
    let raw = try Data(contentsOf: store.home(id).appendingPathComponent("state/profile.json"))
    check(
      !String(decoding: raw, as: UTF8.self).contains(body), "full session result never persists")
    try awaitRepeat(runner, input, dir)
    await runner.review(input)
    check(
      try String(contentsOf: count, encoding: .utf8) == "run\n",
      "restart receipts suppress duplicate model calls")
    let again = WorkResult(
      profile: id, generation: input.generation, provider: input.provider, session: input.session,
      text: "Later result from the same conversation.")
    check(
      !manager.reserve(again, now: instant.timeIntervalSince1970 + 300),
      "one call per session per day")
    check(
      !manager.reserve(again, now: instant.timeIntervalSince1970 + 87000),
      "a pending question suppresses a second interview")
    let rid = manager.records[0].id
    let first = try store.change {
      $0.context(provider: "claude", cwd: path, session: "one", source: "startup")
    }
    check(first == nil, "interview does not leak into another session")
    try store.change {
      try $0.update(id) {
        try $0.decide(id: rid, action: "approve", text: "Check mobile previews.")
      }
    }
    let out = try store.change {
      $0.context(provider: "claude", cwd: path, session: "two", source: "startup")
    }
    check(out?.contains("Check mobile previews.") == true, "approved edit used in the other tool")
    manager = try current()
    check(manager.records[0].usedAt == nil, "offering a rule is not confirmation")
    let update = WorkResult(
      profile: id, generation: input.generation, provider: "codex", session: "two",
      text: "A tablet also clipped the date on review.")
    check(manager.reserve(update, now: instant.timeIntervalSince1970), "new result gets a review")
    let bad = LearningProposal(
      kind: "suggest", rule: "Invented", evidence: "An invented quote", question: "", replaces: "")
    check(
      try manager.consider(bad, result: update, memory: nil) == "none",
      "unfounded claims are dropped")
    let proposal = LearningProposal(
      kind: "revise", rule: "Check tablet and phone previews.", evidence: "also clipped the date",
      question: "Cover tablets too?", replaces: rid)
    check(
      try manager.consider(proposal, result: update, memory: nil) == "proposed",
      "conflict asks before replacing")
    check(manager.guidelines == ["Check mobile previews."], "old rule remains until approved")
    try manager.decide(id: manager.records[0].id, action: "approve", text: nil)
    check(manager.guidelines == [proposal.rule], "revision replaces rather than appends")
    let declined = WorkResult(
      profile: id, generation: input.generation, provider: "codex", session: "three",
      text: "The photo orientation needs verification.")
    check(
      manager.reserve(declined, now: instant.timeIntervalSince1970), "third result within budget")
    let idea = LearningProposal(
      kind: "suggest", rule: "Review orientation.", evidence: "photo orientation", question: "",
      replaces: "")
    _ = try manager.consider(idea, result: declined, memory: nil)
    try manager.decide(id: manager.records[0].id, action: "skip", text: nil)
    let fourth = WorkResult(
      profile: id, generation: input.generation, provider: "claude", session: "four",
      text: "Review the photo orientation before export.")
    check(!manager.reserve(fourth, now: instant.timeIntervalSince1970), "rolling 24 hour cap")
    let prefs = manager.learning
    manager.learning = nil
    manager.learning = LearningSettings(inputs: manager.enabled)
    let refreshed = WorkResult(
      profile: id, generation: manager.learning!.generation, provider: "claude", session: "other",
      text: body)
    check(
      !manager.reserve(refreshed, now: instant.timeIntervalSince1970 + 900),
      "re-enabling keeps the rolling cap")
    manager.learning = prefs
    check(
      manager.previouslyProposed.contains(idea.rule) && !manager.guidelines.contains(idea.rule),
      "declined drafts are exclusions only")
    check(manager.reserve(fourth, now: instant.timeIntervalSince1970 + 86500), "budget reopens")
    let paraphrase = LearningProposal(
      kind: "suggest", rule: "Look at orientation first.", evidence: idea.evidence, question: "",
      replaces: "")
    check(
      try manager.consider(paraphrase, result: fourth, memory: nil) == "duplicate",
      "same evidence cannot introduce a paraphrase")
    check(
      try manager.consider(idea, result: fourth, memory: nil) == "duplicate",
      "declined idea stays dismissed across sessions")
    try store.change { $0.profiles = [manager] }
    sources.orca = true
    sources.profile = "existing"
    try persist()
    runner.synchronize()
    check(runner.listening, "observing a bot does not reassign a project")
    check(try make(event) != nil, "source-only changes leave local intake unchanged")
    defaults.set(try JSONEncoder().encode(LiveSources()), forKey: "liveSources")
    runner.synchronize()
    check(runner.listening, "hiding a feed leaves approved learning inputs unchanged")
    var released = manager
    released.learning = nil
    try released.save(kind: "handoff", text: "Pending handoff", target: "codex", source: nil)
    var priorRelease = ContinuityBook(profiles: [released])
    try priorRelease.migrateInputs(sources, live: live)
    check(
      priorRelease.profiles[0].enabled == released.enabled
        && priorRelease.profiles[0].records[0].status == "queued",
      "release upgrade retains delivery-only hooks and queued handoffs with a bot feed")
    check(
      priorRelease.context(provider: "codex", cwd: path, session: "delivery", source: "startup")?
        .contains("Pending handoff") == true,
      "confirmed delivery survives upgrade once")
    var legacy = try store.load()
    try legacy.migrateInputs(sources, live: live)
    check(
      legacy.profiles[0].enabled.isEmpty && legacy.profiles[0].learning == nil,
      "migration holds previously suppressed work without inventing a manager")
    check(
      legacy.profiles.count == 1 && legacy.profiles[0].sharingPaused == true,
      "legacy pause is visible")
    let disabled = Sources(orca: false, ledgers: false, folder: nil, profile: nil)
    try legacy.migrateInputs(disabled, live: live)
    check(legacy.owner(input) == nil, "restarting with no bot feed does not resume learning")
    var mixed = try store.load()
    try mixed.migrateInputs(disabled, live: LiveSources(claude: true))
    check(mixed.profiles[0].learning?.inputs == ["claude"], "migration respects disabled tools")
    let scoped = ProjectAgent(
      root: path + "-other", name: "External", icon: "sun", provider: "orca", purpose: "")
    try store.change { $0.profiles.append(scoped) }
    check(try make(event) != nil, "scoped external bot leaves sibling alone")
    let sibling = try store.load()
    check(
      sibling.botOwns(scoped.root + "/nested") && !sibling.botOwns(path), "path segment isolation")
    var uncertain = sibling
    uncertain.unreadable += 1
    check(
      uncertain.owner(input) == nil
        && uncertain.context(provider: "claude", cwd: path, session: "held", source: "startup")
          == nil,
      "no local fallback with unreadable profiles")
    let external = ProjectAgent(
      root: "", name: "agent", icon: "sprout", provider: "orca", purpose: "")
    try store.change { $0.profiles.append(external) }
    check(try !store.load().canStartFirstProject(disabled), "hidden bot still owns the board")
    runner.synchronize()
    check(!runner.listening, "switching to a bot closes intake")
    check(try make(event) == nil, "no bot work enters local review")
    await runner.review(input)
    check(
      try String(contentsOf: count, encoding: .utf8) == "run\n", "no fallback call for existing bot"
    )
    let result = try store.change {
      $0.context(
        provider: "codex", cwd: path, session: "external", source: "startup")
    }
    check(result == nil, "bot-managed project receives no local delivery")
    sources.orca = false
    sources.profile = nil
    try persist()
    check(try make(event) == nil, "an unscoped bot remains exclusive while disconnected")
    try store.change { $0.profiles.removeAll(where: \.external) }
    check(try make(event) == nil, "archiving a manager never resumes an old assignment")
    var editor = manager
    let options = ReviewOptions(model: "review-v1", effort: "high")
    try editor.setManager("claude", externalID: nil, options: options)
    check(
      editor.learning?.generation != input.generation, "changing reviewer invalidates pending input"
    )
    try editor.save(kind: "handoff", text: "Queued memo", target: "codex", source: nil)
    try editor.setManager("orca", externalID: UUID().uuidString, options: options)
    check(
      editor.options == ReviewOptions() && editor.enabled.isEmpty && editor.learning == nil,
      "external manager receives no local options or hooks")
    check(
      editor.savedOptions?["claude"] == options && editor.records[0].status == "cancelled",
      "prior settings preserved without queued delivery")
    try editor.setManager("claude", externalID: nil, options: editor.savedOptions!["claude"]!)
    check(
      editor.options == options && editor.enabled.isEmpty,
      "return to saved local settings requires fresh sharing consent")
    check(
      !ReviewOptions(model: "--arg").valid && !ReviewOptions(effort: "auto").valid,
      "invalid settings rejected")
    runner.reset()
    // Exercise the standalone binary with no board, no listening app and
    // strictly isolated defaults. The release helper has no test overrides.
    let binary = URL(fileURLWithPath: CommandLine.arguments[1])
    let hooks = ContextHooks(store: store, home: dir, source: binary)
    func invoke(_ tool: String, bot: Bool = false, stop: Bool = false) throws -> String {
      let child = Process()
      child.executableURL = hooks.helper
      child.arguments = [tool]
      child.environment = ["TEST_SUITE": suite, "TEST_STORE": dir.path]
      if bot { child.environment?["ORCA_BOT_ID"] = "example" }
      let input = Pipe()
      let output = Pipe()
      child.standardInput = input
      child.standardOutput = output
      try child.run()
      let start = [
        "hook_event_name": "SessionStart", "cwd": path, "session_id": "example",
        "source": "startup",
      ]
      try input.fileHandleForWriting.write(
        contentsOf: JSONSerialization.data(withJSONObject: stop ? event : start))
      try input.fileHandleForWriting.close()
      let data = output.fileHandleForReading.readDataToEndOfFile()
      child.waitUntilExit()
      check(child.terminationStatus == 0, "isolated helper exit")
      return String(decoding: data, as: UTF8.self)
    }
    var connected = p
    try connected.save(kind: "candidate", text: "Approved test rule", target: nil, source: nil)
    try connected.decide(id: connected.records[0].id, action: "approve", text: nil)
    try store.change { $0.profiles = [connected] }
    try Data("older helper".utf8).write(to: hooks.helper)
    sources.orca = true
    sources.profile = "observed"
    try persist()
    try hooks.prepare(defaults)
    defaults.synchronize()
    check(
      try Data(contentsOf: hooks.helper) == Data(contentsOf: binary),
      "replaced older helper on upgrade")
    check(try invoke("claude").isEmpty, "no delivery on legacy source-only upgrade")
    sources.orca = false
    sources.profile = nil
    try persist()
    try hooks.prepare(defaults)
    defaults.synchronize()
    check(try invoke("codex").isEmpty, "source change plus restart cannot reactivate old hooks")
    try store.change { $0.profiles = [connected] }
    check(
      try invoke("claude").contains("Approved test rule"),
      "no bot, helper delivers approved context without app")
    check(try invoke("claude", bot: true).isEmpty, "bot event excluded on a local project")
    check(try invoke("codex", stop: true) == "{}", "no app, no queued result")
    try store.change { $0.profiles.append(scoped) }
    sources.orca = true
    sources.profile = "observed"
    try persist()
    try hooks.prepare(defaults)
    defaults.synchronize()
    check(
      try invoke("codex").contains("Approved test rule"),
      "observed scoped bot, unrelated project still works after restart")
    try store.change { $0.profiles.append(external) }
    check(try invoke("claude").isEmpty, "global assignment overrides local helper")
    sources.orca = false
    try persist()
    try hooks.prepare(defaults)
    defaults.synchronize()
    check(try invoke("codex").isEmpty, "global assignment still holds with hidden source")
    check(
      !fm.fileExists(atPath: dir.appendingPathComponent("learn.sock").path),
      "closed app has no learning listener")
    check(
      try fm.contentsOfDirectory(atPath: path).isEmpty, "no changes to project instruction files")
  }
  @MainActor static func awaitRepeat(
    _ runner: LearningRunner, _ event: WorkResult, _ directory: URL
  ) throws {
    LearningChannel.send(event, directory: directory)
    runner.tick()
    check(!runner.queued(event.profile), "duplicate signal ignored")
  }
}
