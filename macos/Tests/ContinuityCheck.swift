import AppKit
import Foundation
import ImageIO
import UniformTypeIdentifiers

@main enum ContinuityCheck {
  static func check(_ ok: Bool, _ label: String) {
    if !ok { fatalError("Failed: " + label) }
    print("OK · " + label)
  }
  @MainActor static func main() async throws {
    func sample(_ width: Int, _ height: Int, _ type: UTType) -> Data {
      let buffer = NSMutableData()
      let pixels = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
      pixels.setFillColor(CGColor(red: 0, green: 0.5, blue: 0, alpha: 1))
      pixels.fill(CGRect(x: 0, y: 0, width: width, height: height))
      let dest = CGImageDestinationCreateWithData(buffer, type.identifier as CFString, 1, nil)!
      CGImageDestinationAddImage(dest, pixels.makeImage()!, nil)
      precondition(CGImageDestinationFinalize(dest))
      return buffer as Data
    }
    for format in [UTType.png, .jpeg] {
      let data = try AgentPicture.png(sample(360, 180, format))
      let source = CGImageSourceCreateWithData(data as CFData, nil)!
      let jpg = CGImageSourceCreateImageAtIndex(source, 0, nil)!
      check(
        jpg.width == 512 && jpg.height == 512 && data.count <= 2 * 1024 * 1024
          && CGImageSourceGetType(source) as String? == UTType.png.identifier,
        "avatar crop and conversion " + format.identifier)
      check(try AgentPicture.preview(data).hasPrefix("data:image/png;base64,"), "safe preview")
    }
    for invalid in [sample(300, 127, .png), Data("<svg/>".utf8), Data(count: 10 * 1024 * 1024 + 1)]
    {
      do {
        _ = try AgentPicture.png(invalid)
        fatalError("Invalid picture accepted")
      } catch ContinuityError.image { check(true, "reject invalid avatar") }
    }
    let link = OrcaLink(id: UUID().uuidString, slack: true, provider: "claude", paused: false)
    let homeID = UUID().uuidString
    do {
      let actor = ["botId": link.id, "chatId": homeID]
      var item: [String: Any] = [
        "number": 4, "status": "needs_you", "owner": ["botId": link.id], "chat": ["id": homeID],
        "question": ["asked": ["actor": actor]],
      ]
      func match(_ expected: String) throws -> String {
        try QuestionRoute.questionChat(item: item, number: 4, expected: expected, bot: link.id)
      }
      check(try match(homeID) == homeID, "verified asking thread")
      check((try? match(UUID().uuidString)) == nil, "reject a different chat")
      item["owner"] = ["botId": UUID().uuidString]
      check((try? match(homeID)) == nil, "reject a different bot")
      item["owner"] = ["botId": link.id]
      item["status"] = "done"
      check((try? match(homeID)) == nil, "reject a resolved question")
      let key = "codex:" + homeID
      func active(_ state: String, _ unavailable: [String], _ project: String) throws -> String {
        let data: [String: Any] = [
          "unavailable": unavailable,
          "rows": [
            ["id": key, "sources": ["codex"], "state": state, "project": "Sample"] as [String: Any]
          ],
        ]
        let json = String(decoding: try JSONSerialization.data(withJSONObject: data), as: UTF8.self)
        return try QuestionRoute.activeSession(json, id: key, project: project)
      }
      check(try active("reply", [], "Sample") == homeID, "verified session")
      check((try? active("reply", ["codex"], "Sample")) == nil, "reject stale session")
      check((try? active("done", [], "Sample")) == nil, "reject resolved session")
      check((try? active("reply", [], "Another")) == nil, "reject another project")
    }
    do {
      let suite = "test.replies." + UUID().uuidString
      let preferences = UserDefaults(suiteName: suite)!
      defer { preferences.removePersistentDomain(forName: suite) }
      var sends = 0
      let original = QuestionRoute.VerifiedJob(
        id: homeID, bot: link.id, event: "ask", version: 4, title: "Sample", question: "Review?")
      let changed = QuestionRoute.VerifiedJob(
        id: homeID, bot: link.id, event: "ask", version: 4, title: "Sample",
        question: "Different request")
      func submit(
        _ number: Int = 1, approved: Bool = true, changedAfter: Bool = false, ack: Bool = true,
        event: String = "ask.4"
      ) async throws -> String {
        var checks = 0
        return try await QuestionRoute.answer(
          number: number, expected: homeID, event: event, text: "Please review.",
          defaults: preferences,
          verify: {
            checks += 1
            return changedAfter && checks > 1 ? changed : original
          }, confirm: { $0 == original && approved },
          send: { args in
            sends += 1
            precondition(
              args[2] == "orca_session_id:" + homeID && args.last!.hasSuffix("Please review."))
            return [
              "status": "accepted",
              "receipt": [
                "orcaSessionId": ack ? homeID : UUID().uuidString, "requestId": "fixture",
              ],
            ]
          })
      }
      let cancel = try await submit(approved: false)
      let stale = try? await submit(changedAfter: true)
      let prior = try? await submit(event: "ask.2")
      check(
        cancel == "cancelled" && stale == nil && prior == nil && sends == 0,
        "cancel and stale questions do not send")
      let first = try await submit()
      let repeatSend = try await submit()
      check(
        first == "accepted" && repeatSend == "accepted" && sends == 1,
        "one receipt per confirmed prompt")
      let uncertain = try await submit(2, ack: false)
      let blocked = try await submit(2)
      check(
        uncertain == "uncertain" && blocked == "uncertain" && sends == 2,
        "wrong receipt never triggers a second send")
    }
    let requestID = UUID().uuidString
    for shared in [false, true] {
      var sent = ""
      var sends = 0
      let result = try await link.message("Sample") { args, _ in
        switch args[1] {
        case "chats": return ["chats": [["home": true, "closed": false, "id": homeID]]]
        case "send":
          sends += 1
          precondition(args[2] == "orca_session_id:" + homeID)
          sent = args.last!
          return [
            "status": "accepted", "receipt": ["requestId": requestID, "orcaSessionId": homeID],
          ]
        case "wait":
          precondition(args[2] == requestID)
          return [
            "status": "done", "turn": shared ? "shared" : "own", "requestId": requestID,
            "outcome": "success",
          ]
        case "read":
          return [
            "orcaSessionId": homeID,
            "entries": [["role": "user", "text": sent], ["role": "assistant", "text": "Answer"]],
          ]
        default: fatalError("unexpected operation")
        }
      }
      check(
        sends == 1
          && (shared ? result["queued"] as? Bool == true : result["text"] as? String == "Answer"),
        "correlated Orca reply with no double send")
    }
    let fm = FileManager.default
    let root = fm.temporaryDirectory.appendingPathComponent("profile-check-" + UUID().uuidString)
    try fm.createDirectory(at: root, withIntermediateDirectories: false)
    defer { try? fm.removeItem(at: root) }
    do {
      let dir = root.appendingPathComponent("fixture")
      try fm.createDirectory(at: dir, withIntermediateDirectories: false)
      let file = dir.appendingPathComponent("bot.json")
      let image = dir.appendingPathComponent("avatar.png")
      func writeBot(_ name: String, avatar: String = "upload", id: String = link.id) throws {
        try JSONSerialization.data(withJSONObject: ["id": id, "name": name, "avatar": avatar])
          .write(to: file)
      }
      var profile = ProjectAgent(
        root: "", name: "agent", icon: "sprout", provider: "orca", purpose: "")
      profile.externalID = link.id
      let prior = try JSONEncoder().encode(profile)
      let legacy = try JSONDecoder().decode(ProjectAgent.self, from: prior)
      check(
        legacy.followsOrca(hasLocalImage: false) && !legacy.followsOrca(hasLocalImage: true),
        "legacy default follows, local photo wins")
      profile.name = "Custom"
      check(!profile.followsOrca(hasLocalImage: false), "local alias wins")
      profile.followOrca = true
      check(profile.followsOrca(hasLocalImage: true), "explicit follow is reversible")
      try writeBot("Sample")
      try sample(360, 180, .png).write(to: image)
      func read(_ bot: OrcaLink) throws -> [String: Any] {
        try bot.presentation(at: dir, boundTo: nil, profiles: [profile])
      }
      let shown = try read(link)
      check(
        shown["picture"] is String && shown["profileName"] as? String == "Sample"
          && shown["linkedProfiles"] as? [String] == [profile.id] && shown["id"] == nil,
        "matched display only")
      let mismatch = try link.presentation(at: dir, boundTo: UUID().uuidString, profiles: [profile])
      check(
        mismatch["bound"] as? Bool == false && mismatch["picture"] == nil
          && mismatch["profileName"] == nil, "no display for another bot")
      try fm.removeItem(at: image)
      try writeBot("Updated")
      let next = try read(link)
      check(
        next["profileName"] as? String == "Updated" && next["picture"] == nil
          && next["imageUnavailable"] as? Bool == true, "refresh name and clear missing upload")
      try fm.createSymbolicLink(at: image, withDestinationURL: file)
      check(try read(link)["picture"] == nil, "ignore redirected upload")
      try writeBot("Updated", avatar: "🌿")
      check(try read(link)["emoji"] as? String == "🌿", "emoji fallback")
      let listing: [String: Any] = ["id": link.id, "linked": ["Slack Workspace"], "paused": false]
      check(try OrcaLink.matched(id: link.id, bots: [listing]).slack == true, "Slack present")
      check(
        try OrcaLink.matched(
          id: link.id, bots: [["id": link.id, "paused": false, "linked": ["Slackish"]]]
        ).slack == false, "no partial connector match")
      let paused = try OrcaLink.matched(id: link.id, bots: [["id": link.id, "paused": true]])
      check(
        try read(paused)["profileName"] == nil && paused.slack == nil,
        "no connection claim when paused or unknown")
      check(
        (try? OrcaLink.matched(id: link.id, bots: [listing, listing])) == nil,
        "ambiguous listing rejected")
      try writeBot("Unrelated", id: UUID().uuidString)
      check((try? read(link)) == nil, "reject switched profile")
    }
    do {
      let folder = root.appendingPathComponent(UUID().uuidString)
      try fm.createDirectory(at: folder, withIntermediateDirectories: false)
      let md = folder.appendingPathComponent("Sample note.md")
      try Data("# Summary".utf8).write(to: md)
      func reference(_ file: URL) -> String {
        "@" + String(UnicodeScalar(34)) + file.path + String(UnicodeScalar(34))
      }
      check(
        try QuestionRoute.report(reference(md), under: root) == "# Summary", "read exact attachment"
      )
      check(
        (try? QuestionRoute.report(reference(md) + reference(md), under: root)) == nil,
        "do not guess between attachments")
      check(
        (try? QuestionRoute.report(reference(md), under: folder)) == nil, "reject non-session path")
      let link = folder.appendingPathComponent("link.md")
      try fm.createSymbolicLink(at: link, withDestinationURL: md)
      check(
        (try? QuestionRoute.report(reference(link), under: root)) == nil,
        "reject attachment symlink")
    }
    let store = ContinuityStore(directory: root)
    let folder = root.appendingPathComponent("demo", isDirectory: true)
    try fm.createDirectory(at: folder, withIntermediateDirectories: false)
    let path = folder.resolvingSymlinksInPath().path
    var p = ProjectAgent(
      root: path, name: "Demo", icon: "cat", provider: "claude", purpose: "Summarize the evidence.")
    p.enabled = ["codex", "claude"]
    try store.change { $0.profiles.append(p) }
    let home = store.home(p.id)
    for f in [
      "SOUL.md", "MEMORY.md", "AGENTS.md", "state/profile.json", "skills/verify/SKILL.md",
      "skills/interview/SKILL.md", "skills/classify/SKILL.md", "skills/handoff/SKILL.md",
    ] {
      check(fm.fileExists(atPath: home.appendingPathComponent(f).path), f)
    }
    let note = "Check the next screen"
    let rule = "Review labels in both languages"
    try Data("Manual change".utf8).write(to: home.appendingPathComponent("MEMORY.md"))
    try store.change { book in
      try book.update(p.id) { profile in
        try profile.save(kind: "handoff", text: note, target: "codex", source: "job:123")
        try profile.save(kind: "candidate", text: rule, target: nil, source: "job:123")
        try profile.save(kind: "candidate", text: rule.lowercased(), target: nil, source: "job:234")
      }
    }
    let loaded = try store.load().profiles[0]
    check(
      loaded.records.count == 2 && loaded.records[0].origins.count == 2,
      "repeat suggestions are grouped")
    let candidate = loaded.records[0].id
    func consume(_ provider: String, _ id: String, _ dir: String, _ source: String = "startup")
      throws -> String?
    {
      try store.change { $0.context(provider: provider, cwd: dir, session: id, source: source) }
    }
    check(try consume("claude", "s1", path) == nil, "pending rules and wrong recipients withheld")
    check(try consume("codex", "s1", path + "-copy") == nil, "sibling isolation")
    check(try consume("codex", "s1", path, "resume") == nil, "resumes do not consume a handoff")
    let first = try consume("codex", "s2", path)
    check(
      first?.contains(note) == true && first?.contains(rule) == false,
      "first delivery carries only the handoff")
    check(try consume("codex", "s3", path) == nil, "one-time delivery")
    try store.change { book in
      try book.update(p.id) { profile in
        try profile.decide(id: candidate, action: "approve", text: nil)
      }
    }
    check(
      try fm.contentsOfDirectory(atPath: home.path).contains(where: {
        $0.hasPrefix("MEMORY.md.saved-")
      }), "manual file backed up")
    check(try consume("codex", "s4", path)?.contains(rule) == true, "approved rule for Codex")
    check(try consume("claude", "s5", path)?.contains(rule) == true, "approved rule for Claude")
    let shown = try store.load().profiles[0]
    check(
      shown.records[0].sessions.count == 2 && shown.records[0].usedAt == nil,
      "delivery is not proof of use")
    check(Playbook.guidance(shown).contains(rule), "manager sees approved rule")
    check(
      try String(contentsOf: home.appendingPathComponent("MEMORY.md"), encoding: .utf8).contains(
        rule), "memory view")
    try store.change { book in
      try book.update(p.id) { profile in
        try profile.decide(id: candidate, action: "confirm", text: nil)
        try profile.decide(id: candidate, action: "revoke", text: nil)
        profile.model = "example"
        profile.effort = "high"
        profile.name = "Changed"
      }
    }
    check(try consume("codex", "s6", path) == nil, "revocation stops delivery")
    let changed = try store.load().profiles[0]
    check(
      changed.model == "example" && changed.records.count == 2 && changed.name == "Changed",
      "edits preserve prior records")
    check(
      try !String(contentsOf: home.appendingPathComponent("MEMORY.md"), encoding: .utf8).contains(
        rule), "revoked rule removed from memory")
    try store.change { book in try book.update(p.id) { $0.provider = "orca" } }
    do {
      try store.change { book in
        try book.update(p.id) {
          try $0.save(kind: "candidate", text: "Untrusted", target: nil, source: nil)
        }
      }
      fatalError("external mode must not add a second writer")
    } catch ContinuityError.invalid { check(true, "external manager remains the only writer") }
    let helper = root.appendingPathComponent("test-helper")
    try Data("sample".utf8).write(to: helper)
    let hooks = ContextHooks(store: store, home: root, source: helper)
    for provider in ProjectAgent.targets {
      let cfg = hooks.location(provider)
      try fm.createDirectory(at: cfg.deletingLastPathComponent(), withIntermediateDirectories: true)
      let original = Data(
        #"{"other":true,"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"original"}]}],"Stop":[]}}"#
          .utf8)
      try original.write(to: cfg)
      try hooks.register(provider, add: true)
      try hooks.register(provider, add: true)
      check(hooks.installed(provider), "registration " + provider)
      let actual = try String(contentsOf: cfg, encoding: .utf8)
      check(
        actual.components(separatedBy: "StillflowContext").count == 2
          && actual.contains("original"), "no duplicate " + provider)
      try hooks.register(provider, add: false)
      let final = try JSONSerialization.jsonObject(with: Data(contentsOf: cfg)) as! NSDictionary
      check(
        final.isEqual(try JSONSerialization.jsonObject(with: original)),
        "other hooks unchanged " + provider)
      try Data("{broken".utf8).write(to: cfg)
      do {
        try hooks.register(provider, add: true)
        fatalError("invalid JSON must survive")
      } catch {
        check(
          try String(contentsOf: cfg, encoding: .utf8) == "{broken", "malformed settings preserved")
      }
    }
    check(try fm.contentsOfDirectory(atPath: path).isEmpty, "no project source writes")
    do {
      let memory = MemoryAccess(root: root.appendingPathComponent("Knowledge"))
      try memory.prepare(en: true)
      try memory.prepare(en: false)
      let paths = try fm.contentsOfDirectory(atPath: memory.root.path)
      check(
        ["README.md", "areas", "loops", "lessons", "evals", "judgment", "inbox", "tools", "kit"]
          .allSatisfy(paths.contains), "ready on first run without a selected folder")
      var user = ProjectAgent(
        root: path, name: "Local", icon: "sun", provider: "claude", purpose: "Review")
      user.enabled = ["claude", "codex"]
      let create: [String: Any] = [
        "op": "capture", "title": "Review", "source": "Example task",
        "text": "Verify the smallest window.",
      ]
      let pending = try memory.handle(create, en: true)["id"]!
      let version = try memory.note(pending)["version"]!
      do {
        try memory.pin(id: pending, version: version, agent: &user)
        fatalError("unreviewed note shared")
      } catch { check(true, "candidate is never shared") }
      let accepted = try memory.handle(
        [
          "op": "review", "id": pending, "action": "lessons", "version": version, "title": "Review",
          "text": "Verify the smallest window.",
        ], en: true)["id"]!
      let original = try memory.note(accepted)["version"]!
      try memory.pin(id: accepted, version: original, agent: &user)
      check(memory.guidelines(user).count == 1, "local manager sees one reviewed note")
      var book = ContinuityBook(profiles: [user])
      check(
        book.context(
          provider: "codex", cwd: path + "-other", session: "try", source: "startup", memory: memory
        ) == nil, "linked note isolated from other projects")
      for target in ProjectAgent.targets {
        let out = book.context(
          provider: target, cwd: path, session: "view", source: "startup", memory: memory)
        check(
          out?.contains("Verify the smallest window.") == true,
          "reviewed knowledge reaches " + target)
      }
      check(
        book.profiles[0].pins![0].offered != nil && book.profiles[0].pins![0].used == nil,
        "offered knowledge still needs user confirmation")
      book.profiles[0].pins![0].paused = true
      check(memory.guidelines(book.profiles[0]).isEmpty, "reported mismatch suspends reuse")
      book.profiles[0] = user
      _ = try memory.handle(
        [
          "op": "review", "id": accepted, "action": "lessons", "version": original,
          "title": "Review", "text": "Changed rule",
        ], en: false)
      check(memory.guidelines(user).isEmpty, "changed content withheld from drafts")
      check(
        book.context(
          provider: "claude", cwd: path, session: "after", source: "startup", memory: memory)
          == nil, "changed content withheld from sessions")
      do {
        _ = try memory.handle(
          [
            "op": "review", "id": accepted, "action": "lessons", "version": original,
            "title": "Review", "text": "Old",
          ], en: true)
        fatalError("stale editor")
      } catch ContinuityError.stale { check(true, "reject stale editor") }
      try memory.pin(id: accepted, version: memory.note(accepted)["version"]!, agent: &user)
      check(memory.guidelines(user) == ["Changed rule"], "relink after verifying a change")
      user.provider = "orca"
      check(memory.guidelines(user).isEmpty, "existing external manager stays separate")
      let outside = MemoryAccess(root: root.appendingPathComponent("Reference"))
      try fm.createDirectory(at: outside.root, withIntermediateDirectories: false)
      let existing = outside.root.appendingPathComponent("README.md")
      try Data("untouched".utf8).write(to: existing)
      var preferences = Preferences(
        sources: Sources(orca: false, ledgers: false, folder: outside.root.path, profile: nil),
        landing: "flow")
      check(MemoryAccess.selected(preferences) == nil, "old source stays read only")
      try outside.enableInPlace()
      preferences.writeFolder = outside.root.path
      check(
        try MemoryAccess.selected(preferences)?.handle(create, en: true)["id"] != nil,
        "explicit in-place opt-in")
      check(
        try String(contentsOf: existing, encoding: .utf8) == "untouched"
          && !fm.fileExists(atPath: outside.root.appendingPathComponent("tools").path),
        "original guide and tools unchanged")
    }
    var copies = ProjectAgent(
      root: path, name: "Example", icon: "cat", provider: "claude", purpose: "Review")
    try copies.save(kind: "handoff", text: "Saved", target: "codex", source: nil)
    try copies.save(kind: "handoff", text: "New", target: "codex", source: nil, copyNow: true)
    check(
      copies.records.map(\.status) == ["copied", "queued"],
      "copying another note preserves the queue")
    let state = home.appendingPathComponent("state/profile.json")
    try Data("{broken".utf8).write(to: state)
    let other = ProjectAgent(
      root: path + "2", name: "Other", icon: "sun", provider: "codex", purpose: "Other")
    try store.change { $0.profiles.append(other) }
    let isolated = try store.load()
    check(
      isolated.profiles.map(\.id) == [other.id] && isolated.unreadable == 1,
      "damaged profile isolated")
    check(
      try String(contentsOf: state, encoding: .utf8) == "{broken", "damaged record not overwritten")
  }
}
