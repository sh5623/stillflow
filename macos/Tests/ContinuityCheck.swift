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
    try await SlackResultCheck.run()
    do {
      let dir = "/example/orders"
      var book = ContinuityBook()
      let (id, key) = try book.saveLocalDecision(root: dir, text: "Reuse order", source: "a", provider: "codex")
      let (_, second) = try book.saveLocalDecision(root: dir, text: "Reuse order", source: "b", provider: "claude")
      let p = book.profiles[0]
      check(p.enabled.isEmpty && p.learning == nil && p.pins == nil && p.guidelines == ["Reuse order"],
        "local approval enables no session or AI review")
      check(second == key && p.records.first?.origins == ["a","b"], "one decision across explicit reviews")
      check(book.context(provider: "codex", cwd: dir, session: "s", source: "startup") == nil,
        "no local-only decision sent to a hook")
      try book.update(id) { $0.enabled = ["codex"] }
      do {
        _ = try book.saveLocalDecision(root: dir, text: "Changed", source: "c", provider: "codex")
        fatalError("local shortcut changed a shared project")
      } catch ContinuityError.projectTaken {}
      let bot = ProjectAgent(root: "", name: "Test", icon: "bot", provider: "orca", purpose: "")
      book.profiles = [bot]
      do {
        _ = try book.saveLocalDecision(root: dir, text: "Changed", source: "c", provider: "codex")
        fatalError("local shortcut changed a bot scope")
      } catch ContinuityError.unavailable {}
    }
    do {
      var global = ProjectAgent(root: "", name: "First", icon: "bot", provider: "orca", purpose: "")
      global.externalID = UUID().uuidString
      var other = ProjectAgent(root: "/sample/Second", name: "Second", icon: "bot", provider: "orca", purpose: "")
      other.externalID = UUID().uuidString
      let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
      defer { try? FileManager.default.removeItem(at: root) }
      let store = ContinuityStore(directory: root)
      try store.change { $0.profiles.append(global) }
      let initial = try store.load()
      do {
        try initial.checkAssignment("", editing: "", bot: other.externalID)
        fatalError("a second global assignment was accepted")
      } catch ContinuityError.projectRequired {}
      try initial.checkAssignment(other.root, editing: "", bot: other.externalID)
      try store.change { book in
        try book.checkAssignment(other.root, editing: "", bot: other.externalID)
        book.profiles.append(other)
      }
      let book = try store.load()
      try book.checkAssignment(global.root, editing: global.id, bot: global.externalID)
      try book.checkAssignment(other.root, editing: other.id, bot: other.externalID)
      try book.checkAssignment("/another/Second", editing: "", bot: other.externalID)
      do {
        try store.change { try $0.checkAssignment(other.root, editing: "", bot: global.externalID) }
        fatalError("another bot could take a project")
      } catch ContinuityError.projectTaken {}
      let saved = try store.load()
      check(saved.unreadable == 0 && saved.profiles.count == 2
        && saved.profiles.contains { $0.id == global.id && $0.externalID == global.externalID && $0.root.isEmpty }
        && saved.profiles.contains { $0.id == other.id && $0.externalID == other.externalID && $0.root == other.root },
        "adding a project manager preserves the original bot across reloads")
      do {
        try ContinuityBook(profiles: [other]).checkAssignment("", editing: "", bot: other.externalID)
        fatalError("an additional project link became global")
      } catch ContinuityError.projectRequired {}
    }
    let labels = BotLabels(names: ["Demo Bot"])
    check(labels.displayText("Demo Bot의 결과") == "agent의 결과"
      && labels.displayText("Demo Botany") == "Demo Botany", "mask bot aliases in report text")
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
    do {
      func member(_ n: Int, _ q: String) -> InterviewBatches.Member {
        InterviewBatches.Member([
          "id": "decision:" + String(n), "kind": "decision", "status": "asked",
          "interview": ["batch": 10, "number": n, "total": 2], "question": q,
        ])!
      }
      let members = [member(2, "Which day?"), member(1, "Which format?")]
      let correct = "**1 - Print** Which format?\n**2 - Date** Which day?"
      check(
        InterviewBatches.matches(members, text: correct),
        "match explicit ordinals and original questions")
      check(
        !InterviewBatches.matches(members, text: "1 - Which day?\n2 - Which format?"),
        "reject swapped numbers")
      check(
        !InterviewBatches.matches(members, text: correct + "\n3 - Who?"),
        "reject additional questions")
      check(
        !InterviewBatches.matches(members, text: "1 - Which format?"), "reject incomplete round")
    }
    let homeID = UUID().uuidString
    do {
      let temp = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      let fm = FileManager.default
      try fm.createDirectory(at: temp, withIntermediateDirectories: true)
      defer { try? fm.removeItem(at: temp) }
      let original = "Original role\nPreserve this section.\n"
      let role = temp.appendingPathComponent("SOUL.md")
      try Data(original.utf8).write(to: role)
      try JSONEncoder().encode(["id": link.id]).write(to: temp.appendingPathComponent("bot.json"))
      let bridge = try SlackBridge(
        home: temp, id: link.id, root: temp.appendingPathComponent("tools"),
        source: temp.appendingPathComponent("bot.json"))
      try bridge.configure(enable: true, expected: bridge.revision())
      try Data((original + "\n\n" + bridge.v5Instructions + "\n").utf8).write(to: role)
      try Data("v5".utf8).write(to: bridge.marker)
      check(
        bridge.needsUpdate && !bridge.supportsLateDM,
        "legacy policy cannot authorize delayed results")
      try bridge.configure(enable: true, expected: bridge.revision())
      check(bridge.supportsLateDM && !bridge.needsUpdate, "v5 migration enables delayed DM binding")
      try bridge.configure(enable: false, expected: bridge.revision())
      check(
        try String(contentsOf: role, encoding: .utf8) == original,
        "v5 migration preserves the original instructions")
      let v3 = bridge.v4Instructions.replacingOccurrences(
        of: SlackBridge.v4Begin, with: "<!-- Stillflow Slack routing v3 -->"
      ).replacingOccurrences(of: Playbook.registration, with: Playbook.previousRegistration)
        .replacingOccurrences(
          of: "For a numbered interview or an owner-selected automation result",
          with: "For a numbered interview only")
      check(bridge.matchesV3(v3), "shipped policy fingerprint")
      try Data((original + "\n\n" + v3 + "\n").utf8).write(to: role)
      check(bridge.needsUpdate, "offer a review for the previous policy")
      try bridge.configure(enable: true, expected: bridge.revision())
      check(!bridge.needsUpdate && bridge.installed, "upgrade the exact v3 block")
      try bridge.configure(enable: false, expected: bridge.revision())
      check(
        !bridge.matchesV3(
          v3.replacingOccurrences(
            of: "Owner decisions", with: "Personal decisions")), "custom policy is not managed")
      try Data((original + "\n\n" + bridge.v4Instructions + "\n").utf8).write(to: role)
      check(
        bridge.needsUpdate && !bridge.supportsResults,
        "v4 still reads Slack receipts but cannot post results")
      try bridge.configure(enable: true, expected: bridge.revision())
      check(
        bridge.supportsResults && bridge.instructions.contains("NO_REPLY")
          && bridge.instructions.contains("result job:NUMBER EVENT VERSION"),
        "one-use reporting needs the matching policy and helper")
      try bridge.configure(enable: false, expected: bridge.revision())
      check(
        try String(contentsOf: role, encoding: .utf8) == original,
        "v4 migration keeps every unmanaged byte")
      let rev = try bridge.revision()
      try bridge.configure(enable: true, expected: rev)
      check(bridge.installed, "optional receipt helper installed")
      check(
        (try? bridge.configure(enable: false, expected: rev)) == nil,
        "stale setup cannot overwrite another change")
      try bridge.configure(enable: true, expected: bridge.revision())
      try bridge.configure(enable: false, expected: bridge.revision())
      check(
        try String(contentsOf: role, encoding: .utf8) == original,
        "remove just the managed instructions")
      check(!bridge.installed, "disable receipt helper")
      let legacy = original + "\n\n" + bridge.previousInstructions + "\n"
      try Data(legacy.utf8).write(to: role)
      try bridge.configure(enable: true, expected: bridge.revision())
      let upgraded = try String(contentsOf: role, encoding: .utf8)
      check(
        upgraded == original + "\n\n" + bridge.instructions + "\n"
          && bridge.installed && !bridge.needsUpdate, "upgrade only the original managed block")
      let files = Playbook.files()
      check(
        files["skills/slack/SKILL.md"]?.contains(Playbook.registration) == true
          && files["AGENTS.md"]?.contains(Playbook.decisionRule) == true
          && bridge.instructions.contains(Playbook.registration)
          && Playbook.registration.contains(Playbook.decisionRule), "shared owner decision policy")
      try bridge.configure(enable: true, expected: bridge.revision())
      check(
        try String(contentsOf: role, encoding: .utf8) == upgraded,
        "reapply without duplicate policy")
      try bridge.configure(enable: false, expected: bridge.revision())
      check(
        try String(contentsOf: role, encoding: .utf8) == original, "remove upgraded policy exactly")
      let modified = legacy.replacingOccurrences(of: "## Stillflow", with: "## Custom")
      for text in [modified, legacy + legacy] {
        try Data(text.utf8).write(to: role)
        let unchanged = try bridge.revision()
        check(
          (try? bridge.configure(enable: true, expected: unchanged)) == nil,
          "do not overwrite edited or duplicate instructions")
        check(try bridge.revision() == unchanged, "rejected upgrade preserves bytes")
      }
      let now = 1_800_000_020_000
      let ref = "slack:T000:D123:1800000000.000001"
      let owner = ref + ":1800000001.000002"
      let msg = SlackMessage(ref)!
      check(
        msg.appURL.scheme == "slack"
          && msg.appURL.query?.contains("thread_ts=1800000000.000001") == true,
        "native Slack thread")
      check(
        msg.webURL.absoluteString
          == "https://app.slack.com/client/T000/D123/thread/D123-1800000000.000001",
        "canonical fallback")
      for bad in [
        "https://example.org/", ref + "?x", "slack:T000:C123", ref + ":180000000.001", ref + "\n",
        ref + ":1700000001.000002",
      ] {
        check(SlackMessage(bad) == nil, "reject unsafe or incomplete destination")
      }
      var ledger = SlackLedger()
      let job = "job:7"
      let ev = "ask-1"
      try ledger.apply(["link", job, ev, ref], now: now)
      let k = try SlackLedger.key(job, ev)
      check(ledger.find(k, now: now)?.answered == false, "opening never answers")
      for invalid in [
        owner.replacingOccurrences(of: "D123", with: "C123"),
        owner.replacingOccurrences(of: "T000", with: "T002"),
        owner.replacingOccurrences(of: "000001", with: "000007"), ref,
      ] {
        check(
          (try? ledger.apply(["answered", ref, invalid], now: now)) == nil,
          "wrong thread, message or owner workspace cannot clear")
      }
      try ledger.apply(["answered", ref, owner], now: now)
      check(ledger.find(k, now: now)?.answered == true, "a single bound owner receipt")
      check(ledger.find(k, now: now + SlackLedger.lifetime) == nil, "expired link ignored")
      check(
        (try? ledger.apply(["link", job, "ask-2", ref], now: now)) == nil,
        "never recycle a delivery for another question")
      let active: [String: Any] = ["id": job, "title": "Sample", "state": "reply"]
      var items = [active]
      let routing = SlackRouting(bot: link.id, ledger: ledger, dir: nil, now: now, flags: [:])
      func binding(_ event: String, asker: String = homeID) -> [String: [String: Any]] {
        [job: ["bot": link.id, "chat": homeID, "asker": asker, "event": event, "version": 7]]
      }
      let jobs = binding(ev)
      let cleared = routing.decorate(rows: &items, jobs: jobs)
      check(
        cleared.count == 1 && items.first?["state"] as? String == "waiting",
        "hide the answered question without completing the job")
      items = [active]
      check(
        routing.decorate(rows: &items, jobs: binding("ask-2"))
          .isEmpty && items.first?["slackRoute"] == nil, "new event stays pending")
      let other = UUID().uuidString
      let alternate = binding(ev, asker: other)
      var pending = SlackLedger()
      try pending.apply(["link", job, ev, ref], now: now)
      let route = SlackRouting(bot: link.id, ledger: pending, dir: nil, now: now, flags: [:])
      items = [active]
      _ = route.decorate(rows: &items, jobs: alternate)
      let stamp = items[0]["questionKey"] as! String
      let token = items[0]["slackRoute"] as! String
      check(
        items[0]["slackOnly"] == nil && stamp != cleared[0]["stamp"] as? String,
        "both chats bind the Slack receipt independently of direct delivery")
      let payload: [String: Any] = [
        "id": job, "chat": homeID, "questionKey": stamp, "slackRoute": token, "event": ev + ".7",
      ]
      let num = Int(job.dropFirst(4))!
      let question: [String: Any] = [
        "eventId": ev, "asked": ["actor": ["botId": link.id, "chatId": other]],
      ]
      let raw: [String: Any] = [
        "number": num, "version": 7, "owner": ["botId": link.id], "chat": ["id": homeID],
        "status": "needs_you", "question": question,
      ]
      let openChat: [String: Any] = ["id": other, "closed": false, "title": "Review"]
      func resolve(_ chats: [[String: Any]], _ key: String?) throws -> QuestionRoute.VerifiedJob {
        try QuestionRoute.resolve(
          item: raw, chats: chats, number: num, bot: link.id, expected: homeID, stamp: key, now: now
        )
      }
      let cross = try resolve([openChat], stamp)
      check(
        cross.binding.asker == other && cross.id == homeID && cross.conversation == "Review",
        "the verified asker is the destination, never the unrelated owning chat")
      check(
        (try? resolve([openChat], nil)) == nil && (try? resolve([openChat], "forged")) == nil
          && (try? resolve([openChat, openChat], stamp)) == nil
          && (try? resolve([["id": other, "closed": true]], stamp)) == nil
          && (try? resolve([["id": homeID, "closed": false]], stamp)) == nil,
        "no fallback for unknown, changed, closed or duplicate asking chats")
      try QuestionRoute.checkReply(
        cross, number: num, stamp: stamp, route: token, ledger: pending, flags: [:], now: now)
      check(
        (try? QuestionRoute.checkReply(
          cross, number: num, stamp: stamp, route: token, ledger: pending, flags: [stamp: now],
          now: now)) == nil
          && (try? QuestionRoute.checkReply(
            cross, number: num, stamp: stamp, route: token, ledger: ledger, flags: [:], now: now))
            == nil,
        "cross-chat delivery respects local and Slack answers")
      let crossPreview = try await QuestionRoute.prepare(
        number: num, expected: homeID, event: ev + ".7", text: "Oui"
      ) { cross }
      let isolatedName = "test.cross." + UUID().uuidString
      let isolated = UserDefaults(suiteName: isolatedName)!
      defer { isolated.removePersistentDomain(forName: isolatedName) }
      let result = try await QuestionRoute.deliver(
        crossPreview, token: crossPreview.token, defaults: isolated,
        verify: { .item(num, cross) },
        send: { args in
          check(
            args == [
              "agent", "send", "orca_session_id:" + other, "--text", "Orca #7 · ask-1 · v7\nOui",
            ],
            "exact reviewed subject and reply reach only the asking conversation")
          return [
            "status": "accepted", "receipt": ["orcaSessionId": other, "requestId": "sample"],
          ]
        })
      check(result.status == "accepted", "cross-chat receipt accepted")
      let found = try route.verifiedMessage(payload, item: raw)
      check(
        found == SlackMessage(ref)
          && found.appURL.absoluteString.contains("thread_ts=" + found.root),
        "exact Slack message and thread survive an unrelated owning chat")
      check(
        (try? QuestionRoute.questionChat(item: raw, number: num, expected: homeID, bot: link.id))
          == nil,
        "a cross-chat reply does not grant attachment access")
      check(
        (try? QuestionRoute.questionChat(item: raw, number: num, expected: other, bot: link.id))
          == nil,
        "no substitution of asking chat")
      for patch: [String: Any] in [
        ["status": "in_progress"], ["version": 8], ["number": num + 1],
        ["snoozedUntil": now + 10000], ["owner": ["botId": UUID().uuidString]],
        ["chat": ["id": other]],
        ["question": question.merging(["eventId": "new"]) { _, v in v }],
        [
          "question": [
            "eventId": ev, "asked": ["actor": ["chatId": other, "botId": UUID().uuidString]],
          ]
        ],
        [
          "question": [
            "eventId": ev, "asked": ["actor": ["chatId": UUID().uuidString, "botId": link.id]],
          ]
        ],
      ] {
        check(
          (try? route.verifiedMessage(payload, item: raw.merging(patch) { _, v in v })) == nil,
          "recheck changed item, version, chat, bot, snooze or generation before navigation")
      }
      for k in ["chat", "id", "slackRoute", "event", "questionKey"] {
        var forged = payload
        forged[k] = "untrusted"
        check(
          (try? route.verifiedMessage(forged, item: raw)) == nil,
          "never trust a stale or forged " + k)
      }
      let flagged = SlackRouting(
        bot: link.id, ledger: pending, dir: nil, now: now, flags: [stamp: now])
      let expired = SlackRouting(
        bot: link.id, ledger: pending, dir: nil, now: now + SlackLedger.lifetime, flags: [:])
      for source in [flagged, expired, routing] {
        check(
          (try? source.verifiedMessage(payload, item: raw)) == nil,
          "no opening or copying when an answer wins or receipt expires")
      }
      items = [active]
      check(
        routing.decorate(rows: &items, jobs: alternate).count == 1
          && items[0]["state"] as? String == "waiting",
        "owner Slack reply clears only this crossed question")
      items = [["id": job, "state": "waiting", "next": now + 3600]]
      _ = route.decorate(rows: &items, jobs: alternate)
      check(
        items[0]["state"] as? String == "reply" && items[0]["next"] == nil,
        "linked free-form question takes priority over a reminder")
      items = [["id": job, "state": "waiting", "next": now + 3600]]
      _ = route.decorate(rows: &items, jobs: binding("new", asker: other))
      check(items[0]["state"] as? String == "waiting", "a reminder alone does not ask for a reply")
      items = [active]
      var collision = jobs
      collision["job:999"] = [
        "bot": link.id, "chat": other, "event": "other", "asker": homeID, "version": 2,
      ]
      _ = route.decorate(rows: &items, jobs: collision)
      check(
        items[0]["slackOnly"] == nil && items[0]["slackRoute"] != nil,
        "shared chat keeps both reply and Slack actions")
      let flag = cleared[0]["stamp"] as! String
      let suite = "test.slack." + UUID().uuidString
      let prefs = UserDefaults(suiteName: suite)!
      defer { prefs.removePersistentDomain(forName: suite) }
      var persistent = route
      persistent.store = prefs
      var duplicate = payload
      duplicate["copyDraft"] = "Choice"
      var shared = persistent
      try shared.ledger.apply(["link", "job:8", "other", ref + ":1800000002.000003"], now: now)
      items = [active]
      _ = shared.decorate(rows: &items, jobs: alternate)
      check(
        items[0]["sharedThread"] as? Bool == true,
        "two pending messages in one Slack thread require context")
      check(
        (try? shared.verifiedMessage(duplicate, item: raw)) == nil,
        "a newly shared thread invalidates a context-free draft")
      duplicate["sharedThread"] = true
      check(
        try shared.verifiedMessage(duplicate, item: raw) == msg,
        "reviewed shared thread opens at the selected message")
      let memo = QuestionRoute.Receipt(bot: link.id, number: num, event: ev)
      check(QuestionRoute.observed("accepted", key: memo.key, defaults: prefs) == "processingUnknown",
        "interrupted checks cannot hide an open question indefinitely")
      prefs.set(Date(), forKey: memo.key + ".checking")
      for status in ["uncertain", "accepted", "responded"] {
        prefs.set(status, forKey: memo.key)
        items = [active]
        _ = persistent.decorate(rows: &items, jobs: alternate)
        check(
          items[0]["delivery"] as? String == status
            && (try? persistent.verifiedMessage(duplicate, item: raw)) == nil,
          "no Slack copying across a recorded Orca delivery: " + status)
        check(
          try persistent.verifiedMessage(payload, item: raw) == msg,
          "recorded delivery allows viewing the source")
      }
      prefs.removeObject(forKey: memo.key)
      var remembered = routing
      remembered.store = prefs
      items = [active]
      _ = remembered.decorate(rows: &items, jobs: alternate)
      let pruned = SlackRouting(
        bot: link.id, ledger: SlackLedger(), dir: nil, now: now + SlackLedger.lifetime, flags: [:],
        store: prefs)
      items = [active]
      check(
        pruned.decorate(rows: &items, jobs: jobs).count == 1 && items[0]["slackRoute"] == nil,
        "confirmed answers stay suppressed even after chat moves and raw receipt expiry")
      check(
        prefs.string(forKey: memo.linkedKey) == "answered", "only a digest and answer state survive"
      )
      items = [active]
      check(
        pruned.decorate(rows: &items, jobs: binding("different")).isEmpty
          && items[0]["state"] as? String == "reply", "another question on the job remains open")
      AnswerFlags.set(flag, handled: false, defaults: prefs, now: now)
      let undone = SlackRouting(
        bot: link.id, ledger: ledger, dir: nil, now: now, flags: AnswerFlags.read(prefs, now: now))
      items = [active]
      check(
        undone.decorate(rows: &items, jobs: jobs).isEmpty
          && items.first?["slackRoute"] != nil, "undo restores the exact original question")
      check(AnswerFlags.read(prefs, now: now + SlackLedger.lifetime).isEmpty, "manual marks expire")
      var offer = SlackLedger()
      try offer.apply(["sent", homeID, "Please respond.", ref], now: now)
      let staged = SlackLedger.offer(chat: homeID, text: "Please respond.")
      check(offer.find(staged, now: now) != nil, "outgoing text matched by digest")
      try offer.apply(["claim", staged, "thread:" + homeID, String(now)], now: now)
      check(offer.find(staged, now: now) == nil, "delayed receipts bind once")
      check(
        offer.find(try SlackLedger.key("thread:" + homeID, String(now + 1)), now: now) == nil,
        "same thread, later question stays open")
      check(
        !String(decoding: try JSONEncoder().encode(offer), as: UTF8.self).contains(
          "Please respond"), "no message body in receipt file")
    }

    do {
      let receipt: [String: Any] = ["chatId": homeID, "sessionId": homeID, "focused": true]
      var selections = 0
      var activations = 0
      func open(
        _ result: [String: Any], valid: Bool = true, changed: Bool = false, hidden: Bool = false
      ) async throws -> Bool {
        var current = valid
        return try await QuestionRoute.openChat(
          homeID, bot: link.id, current: { current },
          select: { args in
            precondition(args == ["bot", "chats", "open", homeID, "--bot", link.id, "--focus"])
            selections += 1
            current = !changed
            return result
          },
          activate: {
            activations += 1
            if hidden { throw QuestionRoute.NavigationError.background }
          })
      }
      let opened = try await open(receipt)
      check(opened && activations == 1 && selections == 1, "focus the verified conversation once")
      for key in ["chatId", "sessionId", "focused"] {
        var wrong = receipt
        wrong[key] = key == "focused" ? nil : UUID().uuidString
        do {
          _ = try await open(wrong)
          fatalError("Unexpected success")
        } catch QuestionRoute.NavigationError.unconfirmed {
          check(activations == 1, "unconfirmed " + key + " never activates another window")
        }
      }
      for changed in [false, true] {
        let before = selections
        do {
          _ = try await open(receipt, valid: changed, changed: changed)
          fatalError("Unexpected success")
        } catch ContinuityError.stale {
          check(
            selections == before + (changed ? 1 : 0) && activations == 1,
            "respect source changes during navigation")
        }
      }
      do {
        _ = try await open(receipt, hidden: true)
        fatalError("Unexpected success")
      } catch QuestionRoute.NavigationError.background {
        check(activations == 2, "a selected tab alone does not confirm activation")
      }
      func window(_ id: CGWindowID, _ visible: Bool, height: Double = 400, pid: Int32 = 11)
        -> [String: Any]
      {
        [
          kCGWindowNumber as String: id, kCGWindowOwnerPID as String: pid,
          kCGWindowLayer as String: 0,
          kCGWindowBounds as String: ["Width": 600.0, "Height": height],
          kCGWindowIsOnscreen as String: visible,
        ]
      }
      func windows(_ entries: [String: Any]...) -> QuestionRoute.Windows {
        QuestionRoute.Windows(entries, pid: 11)
      }
      let single = windows(window(1, true), window(2, false, height: 30), window(3, true, pid: 12))
      let minimized = windows(window(1, false))
      let both = windows(window(1, false), window(2, false))
      check(single.status(since: single) == nil, "ignore menu strips and other applications")
      check(minimized.status(since: single) == .background, "minimized Orca needs recovery")
      check(single.status(since: minimized) == nil, "restoring the same window confirms activation")
      check(both.status(since: both) == .background, "try recovery with all windows minimized")
      check(
        windows(window(1, true), window(2, false)).status(since: both) == .multiple,
        "a different visible Orca window is ambiguous")
      check(
        single.status(since: windows()) == .unconfirmed,
        "a fresh window cannot confirm an earlier tab request")
      check(
        single.status(since: windows(window(2, true))) == .unconfirmed, "reject replacement windows"
      )
    }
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
      func fixture(_ chat: String, _ event: String, _ version: Int, _ text: String)
        -> QuestionRoute.VerifiedJob
      {
        let binding = SlackRouting.Binding([
          "bot": link.id, "chat": chat, "asker": chat, "event": event, "version": version,
        ])!
        return QuestionRoute.VerifiedJob(
          binding: binding, title: "Sample", question: text, conversation: "Inbox")
      }
      let original = fixture(homeID, "ask", 4, "Review?")
      let changed = fixture(homeID, "ask", 4, "Different request")
      func submit(
        _ number: Int = 1, approved: Bool = true, changedAfter: Bool = false, ack: Bool = true,
        event: String = "ask.4"
      ) async throws -> String {
        let preview = try await QuestionRoute.prepare(
          number: number, expected: homeID, event: event, text: "  Please review.  "
        ) { original }
        guard approved else { return "cancelled" }
        return try await QuestionRoute.deliver(
          preview, token: preview.token, defaults: preferences,
          verify: { .item(number, changedAfter ? changed : original) },
          send: { args in
            sends += 1
            precondition(
              args == [
                "agent", "send", "orca_session_id:" + homeID, "--text",
                "Orca #\(number) · ask · v4\nPlease review.",
              ])
            return [
              "status": "accepted",
              "receipt": [
                "orcaSessionId": ack ? homeID : UUID().uuidString, "requestId": "fixture",
              ],
            ]
          }
        ).status
      }
      let cancel = try await submit(approved: false)
      let stale = try? await submit(changedAfter: true)
      let prior = try? await submit(event: "ask.2")
      check(
        cancel == "cancelled" && stale == nil && prior == nil && sends == 0,
        "cancel and stale questions do not send")
      let preview = try await QuestionRoute.prepare(
        number: 1, expected: homeID, event: "ask.4", text: "Reply only"
      ) { original }
      let mismatch = try? await QuestionRoute.deliver(
        preview, token: "other", defaults: preferences, verify: { .item(1, original) },
        send: { _ in fatalError("wrong token") })
      check(mismatch == nil, "reject wrong preview token")
      var result: [String: Any] = [
        "requestId": "fixture", "turn": "own", "status": "done", "outcome": "success",
      ]
      check(
        QuestionRoute.progress(result, request: "fixture") == "responded"
          && QuestionRoute.progress(result, request: "unrelated") == "processingUnknown",
        "response matches exact receipt"
      )
      result["turn"] = "shared"
      check(QuestionRoute.progress(result, request: "fixture") == "processingUnknown",
        "shared turn cannot prove a reply")
      result["turn"] = "own"
      result["outcome"] = "failed"
      check(QuestionRoute.progress(result, request: "fixture") == "processingFailed",
        "confirmed processing failure needs attention")
      result["status"] = "timed_out"
      check(QuestionRoute.progress(result, request: "fixture") == "processingUnknown"
        && QuestionRoute.progress(nil, request: "fixture") == "processingUnknown",
        "a missing response is not a failed turn")
      let first = try await submit()
      let repeatSend = try await submit()
      check(
        first == "accepted" && repeatSend == "accepted" && sends == 1,
        "one receipt per confirmed prompt")
      let elsewhere = UUID().uuidString
      let moved = fixture(elsewhere, original.event, 5, original.question)
      check(
        moved.key(4) == original.key(4), "deduplication follows the same question across chat moves"
      )
      let oldKey =
        "answer."
        + MemoryAccess.version([link.id, homeID, "70", original.event].joined(separator: "|"))
      preferences.set("uncertain", forKey: oldKey)
      let oldPreview = try QuestionRoute.Preview(target: .item(70, original), text: "Review")
      check(
        oldPreview.previous(preferences) == "uncertain"
          && preferences.string(forKey: oldPreview.key) == "uncertain",
        "preserve uncertain receipts across upgrade")
      let now = 1_800_000_020_000
      let source = "slack:T000:D123:1800000000.000001"
      var ledger = SlackLedger()
      let stamp = SlackRouting.jobStamp(link.id, homeID, "job:4", original.event)
      let route = SlackRouting.token(SlackMessage(source)!, stamp: stamp)
      func checkSource(_ token: String?, mark: Int = 0, key: String? = nil) throws {
        try QuestionRoute.checkReply(
          original, number: 4, stamp: key ?? stamp, route: token,
          ledger: ledger, flags: [stamp: mark], now: now)
      }
      try checkSource(nil)
      try ledger.apply(["link", "job:4", original.event, source], now: now)
      try checkSource(route)
      check(
        (try? checkSource(nil)) == nil && (try? checkSource("wrong")) == nil
          && (try? checkSource(route, key: "old")) == nil,
        "changed or missing Slack binding stops delivery")
      check(
        (try? checkSource(route, mark: now)) == nil,
        "manual acknowledgement blocks a pending review")
      let reviewed = try await QuestionRoute.prepare(
        number: 4, expected: homeID, event: "ask.4", text: "Use the draft"
      ) {
        try checkSource(route)
        return original
      }
      let secondSuite = "test.linked-replies." + UUID().uuidString
      let isolated = UserDefaults(suiteName: secondSuite)!
      defer { isolated.removePersistentDomain(forName: secondSuite) }
      var linkedJob = original
      linkedJob.slackRoute = route
      let linkedPreview = try await QuestionRoute.prepare(
        number: 4, expected: homeID, event: "ask.4", text: "Use the draft"
      ) { linkedJob }
      var attempted = 0
      let linkedDelivery = try await QuestionRoute.deliver(
        linkedPreview, token: linkedPreview.token, defaults: isolated,
        verify: {
          try checkSource(route)
          return .item(4, linkedJob)
        },
        send: { args in
          attempted += 1
          check(
            args == [
              "agent", "send", "orca_session_id:" + homeID, "--text",
              "Orca #4 · ask · v4\nUse the draft",
            ],
            "one linked delivery to the original conversation, no Slack payload")
          let other = try await QuestionRoute.deliver(
            linkedPreview, token: linkedPreview.token, defaults: isolated,
            verify: { .item(4, linkedJob) }, send: { _ in fatalError("parallel duplicate") })
          check(other.status == "uncertain", "in-flight reply reserved before invoking the sender")
          return [
            "status": "accepted",
            "receipt": ["orcaSessionId": homeID, "requestId": "mock-response"],
          ]
        })
      let replay = try await QuestionRoute.deliver(
        linkedPreview, token: linkedPreview.token, defaults: UserDefaults(suiteName: secondSuite)!,
        verify: { .item(4, linkedJob) }, send: { _ in fatalError("repeat after reload") })
      check(
        linkedDelivery.status == "accepted" && replay.status == "accepted" && attempted == 1,
        "linked question delivery deduplicates through a new preferences instance")
      try ledger.apply(["answered", source, source + ":1800000001.000002"], now: now)
      let closed = try? await QuestionRoute.deliver(
        reviewed, token: reviewed.token, defaults: preferences,
        verify: {
          try checkSource(route)
          return .item(4, original)
        },
        send: { _ in fatalError("Slack answered before send") })
      check(
        closed == nil && (try? checkSource(route, mark: -now)) == nil,
        "Slack answer wins even when the card was manually reopened")
      let next = fixture(homeID, "second", 5, "Ready?")
      try QuestionRoute.checkReply(
        next, number: 4, stamp: nil, route: nil, ledger: ledger, flags: [stamp: now], now: now)
      check(next.key(4) != original.key(4), "different event on same job is not blocked")
      let uncertain = try await submit(2, ack: false)
      let blocked = try await submit(2)
      check(
        uncertain == "uncertain" && blocked == "uncertain" && sends == 2,
        "wrong receipt never triggers a second send")
    }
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
      check(SessionWindow.matchHost(lineage)?.0 == .ghostty, "terminal host via ancestors")
      var meta: [String: Any] = [
        "pid": 102, "sessionId": homeID, "procStart": "Mon Jan  5 01:02:03 2026",
        "status": "waiting",
      ]
      check(
        SessionWindow.verifiedClaude(worker, meta: meta, session: homeID),
        "exact live Claude process")
      meta["procStart"] = "Mon Jan 5 01:02:02 2026"
      check(!SessionWindow.verifiedClaude(worker, meta: meta, session: homeID), "reject reused pid")
      meta["procStart"] = nil
      check(
        !SessionWindow.verifiedClaude(worker, meta: meta, session: homeID),
        "reject missing process birth")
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
    do {
      let id = "codex:" + homeID
      var cursor: [String: Any] = ["id": homeID, "client": "terminal", "turn": "one",
        "started": 1000, "ask_epoch": 1, "inode": UInt64(91), "device": UInt64(1)]
      let key = SessionFeed.turnKey(cursor)!
      cursor["ask_epoch"] = 2
      check(SessionFeed.turnKey(cursor) != key, "new wait between refreshes")
      cursor["ask_epoch"] = 1
      cursor["turn"] = "two"
      check(SessionFeed.turnKey(cursor) != key, "new turn in same terminal")
      cursor["client"] = "codex-app"
      check(SessionFeed.turnKey(cursor) == nil, "only identified CLI turns")
      var row: [String: Any] = ["id": id, "turnKey": key, "client": "terminal",
        "sources": ["codex"], "state": "done", "endedAt": 2000]
      func match(_ rows: [[String: Any]], _ unavailable: [String] = []) -> String? {
        let json = try! JSONSerialization.data(withJSONObject: ["rows": rows, "unavailable": unavailable])
        return try? SessionFeed.resultSession(String(decoding: json, as: UTF8.self), id: id, turnKey: key)
      }
      check(match([row]) == homeID, "open only the original result")
      check(match([row, row]) == nil && match([row], ["codex"]) == nil, "no ambiguous or offline result")
      row["state"] = "reply"
      check(match([row]) == nil, "new prompt is not a result")
      row["state"] = "done"
      row["turnKey"] = "other"
      check(match([row]) == nil, "stale result")
    }
    let prompt = SessionFeed.questionKey(
      id: "codex:example", updated: 1, cursor: ["pending": [["call": "sample", "index": 0]]])
    check(
      prompt
        == SessionFeed.questionKey(
          id: "codex:example", updated: 5, cursor: ["pending": [["call": "sample", "index": 0]]]),
      "async answers survive unrelated events")
    check(
      prompt
        != SessionFeed.questionKey(
          id: "codex:example", updated: 5, cursor: ["pending": [["call": "sample", "index": 1]]]),
      "new question invalidates old answers")
    check(
      SessionFeed.questionKey(id: "claude:example", updated: 10, cursor: nil)
        != SessionFeed.questionKey(id: "claude:example", updated: 11, cursor: nil),
      "Claude prompts isolated")
    do {
      let at = 1_800_000_000_000
      var info: [String: Any] = [
        "id": homeID, "lastActivityAt": at,
        "lastTurn": ["at": at, "state": "settled", "outcome": "success"],
        "lastSaid": "Open invitation", "closed": false, "self": false,
      ]
      check(
        InterviewBatches.Chat(info, now: at)?.id == homeID,
        "a settled chat may verify an existing numbered interview")
      check(
        InterviewBatches.Chat(info, now: at + 86_400_001) == nil, "ignore older interview sources")
      info["closed"] = true
      check(InterviewBatches.Chat(info, now: at) == nil, "ignore closed interview sources")
      info["closed"] = false
      info["lastActivityAt"] = at + 1
      check(InterviewBatches.Chat(info, now: at + 1) == nil, "ignore later unrelated activity")
      check(
        Playbook.registration.contains("--ask") && Playbook.registration.contains("Needs you")
          && !Playbook.registration.contains("Decision needed:"),
        "register questions through events without a language convention")
    }
    do {
      let at = 1_800_000_000_000
      let run = UUID().uuidString
      let automation = UUID().uuidString
      let chat = UUID().uuidString
      let owner = link.id
      let definition: [String: Any] = [
        "id": automation,
        "bot": ["botId": owner, "runsIn": "new", "resultsTo": ["ref": "slack:T000:D123"]]
          as [String: Any],
      ]
      let history: [String: Any] = [
        "id": run, "title": "Daily", "automationId": automation, "chatSessionId": chat,
        "trigger": "scheduled", "sessionKind": "chat", "status": "completed",
        "outputSnapshot": [
          "format": "plain_text", "content": "任意の報告", "capturedAt": at + 80, "truncated": false,
        ] as [String: Any],
      ]
      let conversation: [String: Any] = [
        "id": chat, "closed": false, "home": false, "lastActivityAt": at, "lastSaid": "任意の報告",
        "lastTurn": ["at": at, "state": "settled", "outcome": "success"] as [String: Any],
      ]
      func candidates(
        _ patch: [String: Any] = [:], _ jobs: [[String: Any]] = [],
        _ ledger: SlackLedger = SlackLedger(), bot: String? = nil
      ) -> [AutomationResult] {
        AutomationResult.candidates(
          owner: bot ?? owner, automations: [definition],
          runs: [history.merging(patch) { _, value in value }], chats: [conversation], items: jobs,
          ledger: ledger, now: at + 1000)
      }
      let all = try await AutomationResult.registrations(bot: owner) { args in
        if args.last == "page2" { return ["botId": owner, "items": [["chat": ["id": chat]]]] }
        return ["botId": owner, "items": [], "nextCursor": "page2"]
      }
      let truncated = try? await AutomationResult.registrations(bot: owner) { _ in
        ["botId": owner, "items": [], "truncated": true]
      }
      check(
        candidates([:], all).isEmpty && truncated == nil,
        "registered tasks on later pages stay out of manual replies")
      let interviews = AutomationResult.candidates(
        owner: owner, automations: [definition], runs: [history],
        chats: [conversation], items: [], ledger: SlackLedger(), now: at + 1000,
        interviewTimes: [at])
      check(interviews.isEmpty, "numbered delivery stays with its queue")
      let current = candidates()
      check(
        current.count == 1 && current.first?.message == nil,
        "dedicated scheduled result is browsable without classifying any text")
      check(
        candidates(["status": "running"]).isEmpty && candidates(["trigger": "manual"]).isEmpty
          && candidates(["chatSessionId": UUID().uuidString]).isEmpty
          && candidates(bot: UUID().uuidString).isEmpty
          && candidates([:], [["question": ["asked": ["actor": ["chatId": chat]]]]]).isEmpty,
        "ignore other bots, non-final runs and previously registered decisions")
      var ledger = SlackLedger()
      let ref = "slack:T000:D123:1800000000.000001"
      try ledger.apply(["link", "thread:" + chat, String(at), ref], now: at + 1000)
      let linked = candidates([:], [], ledger)[0]
      check(
        linked.message == SlackMessage(ref) && linked.stamp == current[0].stamp,
        "late receipt preserves the draft identity")
      let name = "test.automation." + UUID().uuidString
      let prefs = UserDefaults(suiteName: name)!
      defer { prefs.removePersistentDomain(forName: name) }
      let review = try QuestionRoute.Preview(target: .automation(linked), text: "確認しました")
      let stale = try? await QuestionRoute.deliver(
        review, token: review.token, defaults: prefs,
        verify: { .automation(current[0]) }, send: { _ in fatalError("changed receipt") })
      check(stale == nil, "an automation receipt change invalidates a review")
      var sends = 0
      for _ in 0..<2 {
        _ = try await QuestionRoute.deliver(
          review, token: review.token, defaults: prefs, verify: { .automation(linked) },
          send: { args in
            sends += 1
            check(
              args[2] == "orca_session_id:" + chat && args.last == review.message,
              "run scoped reply")
            return ["status": "accepted", "receipt": ["orcaSessionId": chat, "requestId": "test"]]
          })
      }
      check(sends == 1, "only one send per verified automation result")
      var changed = conversation
      changed["lastActivityAt"] = at + 400
      changed["lastTurn"] = ["at": at + 400, "state": "settled", "outcome": "success"] as [String: Any]
      func reread(_ log: SlackLedger, _ source: [String: Any]) -> [AutomationResult] {
        AutomationResult.candidates(
          owner: owner, automations: [definition], runs: [source], chats: [changed],
          items: [], ledger: log, now: at + 1000, defaults: prefs)
      }
      var issued = ledger
      let exact = try SlackLedger.key(linked.thread, String(at))
      try issued.requestResult(SlackResult(key: exact, message: linked.message, chat: chat,
        request: ["run:" + run]), now: at + 1000)
      prefs.set("uncertain", forKey: linked.key)
      let historyRow = reread(issued, history).first
      check(historyRow?.delivery == "uncertain" && historyRow?.threadResult == "requested"
        && historyRow?.token == linked.token && historyRow?.stamp == linked.stamp,
        "an uncertain send keeps the original thread open for inspection after a new turn")
      let altered = history.merging(["outputSnapshot": [
        "format": "plain_text", "content": "Edited report", "capturedAt": at + 80, "truncated": false,
      ] as [String: Any]]) { _, value in value }
      check(reread(issued, altered).isEmpty, "changed report cannot inherit a receipt")
      current[0].remember(prefs)
      prefs.set("responded", forKey: linked.key)
      let orcaOnly = reread(SlackLedger(), history).first
      check(orcaOnly?.delivery == "responded" && orcaOnly?.message == nil,
        "an Orca-only reply survives the next turn without acquiring a Slack route")
      prefs.removeObject(forKey: linked.key)
      check(reread(issued, history).isEmpty, "a changed chat is never a fresh reply destination")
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
    do {
      for n in 0..<50 {
        var profile = ProjectAgent(root:path, name:"Review", icon:"sprout", provider:"claude", purpose:"")
        profile.enabled = ["claude","codex"]
        var journal = ContinuityBook(profiles:[profile])
        let session = "review-" + String(n)
        let target = MemoryAccess.version("codex/" + session)
        let row: [String: Any] = [
          "id": "codex:" + session, "sources": ["codex"], "resultKey": target,
        ]
        func valid(_ rows: [[String: Any]], unavailable: [String] = []) throws -> Bool {
          let bytes = try JSONSerialization.data(withJSONObject: ["rows": rows, "unavailable": unavailable])
          return SessionFeed.hasDestination(target,provider:"codex",json:String(decoding:bytes,as:UTF8.self))
        }
        check(try valid([row]) && !valid([]) && !valid([row,row]) && !valid([row],unavailable:["codex"])
          && !valid([row.merging(["approval":true]) { _, value in value }]),
          "a stale, ambiguous or restricted target cannot receive a new handoff")
        _ = journal.context(provider:"codex",cwd:path,session:session,source:"startup")
        try journal.profiles[0].save(kind:"handoff",text:"Review PDF",target:"codex",source:"job:7",recipient:target)
        journal = try JSONDecoder().decode(ContinuityBook.self, from: JSONEncoder().encode(journal))
        var paused = journal
        paused.profiles[0].pauseSharing()
        if n == 0 {
          var expired = journal
          expired.profiles[0].records[0].created -= 8 * 86400
          check(expired.context(provider:"codex",cwd:path,session:session,source:"resume") == nil
            && expired.profiles[0].records[0].status == "cancelled", "expired note cannot be delivered")
          try expired.profiles[0].save(kind:"handoff",text:"Replacement",target:"codex",source:"job:8",recipient:target)
          check(expired.context(provider:"codex",cwd:path,session:session,source:"resume")?.contains("Replacement") == true,
            "a new note can replace an expired handoff")
        }
        check(paused.profiles[0].records.first?.status == "cancelled" &&
          journal.context(provider:"codex",cwd:path,session:"other",source:"startup") == nil &&
          journal.context(provider:"claude",cwd:path,session:session,source:"resume") == nil &&
          journal.context(provider:"codex",cwd:path+"-copy",session:session,source:"resume") == nil &&
          journal.context(provider:"codex",cwd:path,session:session,source:"compact") == nil &&
          journal.context(provider:"codex",cwd:path,session:session,source:n%2 == 0 ? "resume" : "startup")?.contains("Review PDF")==true &&
          journal.context(provider:"codex",cwd:path,session:session,source:"resume") == nil,
          "a scoped note survives a restart and only reaches its chosen session once")
      }
    }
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
      let paired =
        #"{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"begin"}]}],"Stop":[{"hooks":[{"type":"command","command":"other"}]}]}}"#
      try Data(paired.utf8).write(to: cfg)
      try hooks.register(provider, add: true, learning: true)
      try hooks.register(provider, add: true, learning: true)
      let combined = try String(contentsOf: cfg, encoding: .utf8)
      check(
        hooks.installed(provider, event: "Stop") && hooks.installed(provider)
          && combined.components(separatedBy: "StillflowContext").count == 3,
        "both learning hooks installed once")
      try hooks.register(provider, add: true, learning: false)
      check(
        !hooks.installed(provider, event: "Stop") && hooks.installed(provider),
        "stop observation without detaching delivery")
      try hooks.register(provider, add: false)
      check(
        (try JSONSerialization.jsonObject(with: Data(contentsOf: cfg)) as! NSDictionary)
          .isEqual(try JSONSerialization.jsonObject(with: Data(paired.utf8))),
        "preserve third-party start and stop hooks")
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
      let memory = try MemoryAccess(root: root.appendingPathComponent("Knowledge")).createNew(
        en: true, book: ContinuityBook())
      try memory.enableInPlace()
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
      check(MemoryAccess.writable(preferences, book: book) == nil, "old source stays read only")
      check(
        (try? MemoryAccess.selected(preferences)?.handle(create, en: true)) == nil,
        "reader cannot capture")
      preferences.writeFolder = outside.root.path
      check(
        MemoryAccess.writable(preferences, book: book) == nil, "legacy path alone is not a grant")
      let confirmed = try outside.authorized(book: book)
      try confirmed.enableInPlace()
      preferences.writeIdentity = confirmed.identity
      check(
        try MemoryAccess.writable(preferences, book: book)?.handle(create, en: true)["id"] != nil,
        "explicit in-place opt-in")
      var global = book
      global.profiles.append(
        ProjectAgent(root: "", name: "agent", icon: "cat", provider: "orca", purpose: ""))
      check(
        MemoryAccess.writable(preferences, book: global) == nil,
        "bot ownership blocks a previous grant")
      check(
        (try? outside.createNew(en: true, book: book)) == nil,
        "never automatically adopt existing memory")
      let fresh = MemoryAccess(root: root.appendingPathComponent("Fresh"))
      let created = try fresh.createNew(en: true, book: book)
      check(
        created.identity != nil
          && fm.fileExists(atPath: fresh.root.appendingPathComponent("lessons").path),
        "fresh knowledge is ready without a bot")
      let alias = root.appendingPathComponent("Alias")
      try fm.createSymbolicLink(at: alias, withDestinationURL: outside.root)
      var other = preferences
      other.sources.folder = alias.path
      other.writeFolder = alias.path
      check(MemoryAccess.writable(other, book: book) == nil, "alias never acquires write access")
      other.sources.folder = memory.root.path
      other.writeFolder = nil
      check(
        (try? MemoryAccess.selected(other)?.note(accepted)) != nil,
        "revoking writes retains reviewed note access")
      try fm.moveItem(at: outside.root, to: root.appendingPathComponent("Moved"))
      try fm.createDirectory(at: outside.root, withIntermediateDirectories: false)
      check(
        MemoryAccess.writable(preferences, book: book) == nil, "same path, replacement directory")
      check((try? confirmed.enableInPlace()) == nil, "stale open descriptor identity refused")
      check(try fm.contentsOfDirectory(atPath: outside.root.path).isEmpty, "replacement untouched")
      try fm.removeItem(at: outside.root)
      try fm.moveItem(at: root.appendingPathComponent("Moved"), to: outside.root)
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
