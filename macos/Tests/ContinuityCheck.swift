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
      var routing = SlackRouting(bot: link.id, ledger: ledger, dir: nil, now: now, flags: [:])
      let jobs = [job: link.id + "|" + homeID + "|" + ev]
      let cleared = routing.decorate(rows: &items, threads: [], jobs: jobs)
      check(
        cleared.count == 1 && items.first?["state"] as? String == "waiting",
        "hide the answered question without completing the job")
      items = [active]
      check(
        routing.decorate(rows: &items, threads: [], jobs: [job: link.id + "|" + homeID + "|ask-2"])
          .isEmpty && items.first?["slackRoute"] == nil, "new event stays pending")
      let flag = cleared[0]["stamp"] as! String
      let suite = "test.slack." + UUID().uuidString
      let prefs = UserDefaults(suiteName: suite)!
      defer { prefs.removePersistentDomain(forName: suite) }
      AnswerFlags.set(flag, handled: false, defaults: prefs, now: now)
      var undone = SlackRouting(
        bot: link.id, ledger: ledger, dir: nil, now: now, flags: AnswerFlags.read(prefs, now: now))
      items = [active]
      check(
        undone.decorate(rows: &items, threads: [], jobs: jobs).isEmpty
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
      let original = QuestionRoute.VerifiedJob(
        id: homeID, bot: link.id, event: "ask", version: 4, title: "Sample", question: "Review?")
      let changed = QuestionRoute.VerifiedJob(
        id: homeID, bot: link.id, event: "ask", version: 4, title: "Sample",
        question: "Different request")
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
          verify: { changedAfter ? changed : original },
          send: { args in
            sends += 1
            precondition(
              args == ["agent", "send", "orca_session_id:" + homeID, "--text", "Please review."])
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
        preview, token: "other", defaults: preferences, verify: { original },
        send: { _ in fatalError("wrong token") })
      check(mismatch == nil, "reject wrong preview token")
      var result: [String: Any] = [
        "requestId": "fixture", "turn": "own", "status": "done", "outcome": "success",
      ]
      check(
        QuestionRoute.finished(result, request: "fixture")
          && !QuestionRoute.finished(result, request: "unrelated"), "response matches exact receipt"
      )
      result["turn"] = "shared"
      check(!QuestionRoute.finished(result, request: "fixture"), "shared turn cannot prove a reply")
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
      let lead = String(repeating: "The review has finished. ", count: 22)
      let tail = "두 가지 안을 적용할까요? «예»나 «아니»로 답해 주세요."
      let original = lead + "\n\n" + tail
      var info: [String: Any] = [
        "id": homeID, "title": "Sample approval", "lastActivityAt": at,
        "lastTurn": ["at": at, "state": "settled", "outcome": "success"],
        "lastSaid": String(original.prefix(200)), "closed": false, "self": false,
      ]
      let chat = ThreadQuestions.Chat(info, now: at)!
      func extract(_ speaker: String, _ session: String = homeID, _ msg: String? = nil)
        -> ThreadQuestions.Request?
      {
        ThreadQuestions.extract(
          chat: chat,
          response: [
            "orcaSessionId": session,
            "entries": [["kind": "message", "role": speaker, "text": msg ?? original]],
          ], owner: link.id)
      }
      check(
        ThreadQuestions.actionable(String(original.prefix(200))) == nil,
        "a clipped listing alone cannot prove a question")
      let row = extract("assistant")!
      check(
        row.choices == ["예", "아니"], "preserve only the options explicitly offered in the request")
      check(
        row.question == tail && row.context.hasPrefix("The review")
          && row.row["state"] as? String == "reply",
        "find the explicit request after 200 characters")
      check(
        extract("user") == nil && extract("assistant", UUID().uuidString) == nil,
        "a user reply and a different conversation never qualify")
      check(
        extract("assistant", homeID, "Please reply yes or no.") == nil,
        "reject incompatible listing and response")
      check(ThreadQuestions.Chat(info, now: at + 86_400_001) == nil, "ignore older conversations")
      info["closed"] = true
      check(ThreadQuestions.Chat(info, now: at) == nil, "ignore closed conversations")
      info["closed"] = false
      info["lastActivityAt"] = at + 1
      check(
        ThreadQuestions.Chat(info, now: at + 1) == nil,
        "ignore activity after the last settled turn")
      for sample in [
        "지금 적용할까요?", "1번과 2번 중 하나를 골라 답해 주세요.", "Reply yes to publish or no to wait.",
        "Should I apply the change?",
        "If there is no response, this expires. Reply stop to keep it.",
      ] {
        check(ThreadQuestions.actionable(sample) != nil, "direct decision request")
      }
      for prompt in [
        "작업을 먼저 시작할지, 자료를 더 기다릴지 정해 주세요.",
        "등록 여부를 결정해 주세요.", "둘 중 하나를 골라 주세요.",
        "가이드에 맞춰 고쳤어요. 어느 쪽으로 할지 정해 주세요.",
        "어느 쪽으로 할지 정해 주시면 준비할게요.",
        "«행사 안내»라고 답해 주시면 전달할게요.",
        "«사진 인쇄»라고 답하면 출력해 드릴게요.",
        "출력 여부를 선택해 주세요.\n1. 출력\n2. 보류",
        "확정하려면 «금요일 예약»이라고 답해 주세요.",
        "👉 «초대장 인쇄»라고 답하면 인쇄를 시작해요(표지만이면 «표지 인쇄»).",
        "“사진 교체”라고 답장하시면 변경할게요.",
      ] {
        let body =
          "초대장 일정\n" + String(repeating: "초안 검토 중입니다. ", count: 180) + "\n마감 전 확인\n" + prompt
        let result = ThreadQuestions.actionable(body)
        check(
          result?.question == prompt && result?.context.hasPrefix("초대장 일정") == true
            && result?.context.hasSuffix("마감 전 확인") == true && (result?.context.count ?? 0) <= 1600,
          "decision without punctuation keeps the report context")
      }
      for sample in [
        "예시로 «예약»이라고 답하면 접수됩니다.",
        "도움말에 «예약»이라고 답하면 접수됩니다라는 문구를 써요.",
        "답변은 필요 없어요. «예약»이라고 답하면 접수됩니다.",
        "이미 «예약»이라고 답했습니다.",
        "«책자 인쇄»라고 답하면 어떤 일이 일어나나요?",
        "문장 예시: 진행 여부를 정해 주세요.",
        "홍보팀 담당자님, 제작 여부를 정해 주세요.",
        "> 지금 준비할지 정해 주세요.",
        "제작 여부를 정했습니다.",
        "고객이 «예약»이라고 답하면 확정됩니다.",
        "예시 문구\n여부를 결정해 주세요.",
        "이미지 선택해 주세요.",
        "화면에 «일정 정해 주세요»를 넣었습니다.",
        "일정이 정해지면 «초대장 준비»라고 답해 주세요.",
        "추가 자료가 준비되면 ‘다시 검토’라고 답하시면 됩니다.",
        "보고서를 정리해 주세요.",
        "이 항목은 «초안»이라고 표시됩니다.",
      ] {
        check(
          ThreadQuestions.actionable(sample) == nil,
          "ignore examples and completed or unrelated instructions")
      }
      for sample in [
        "보고서를 보냈습니다.", "어떻게 동작하나요?", "> 지금 적용할까요?", "예시: 지금 적용할까요?",
        "\u{60}\u{60}\u{60}\n지금 적용할까요?\n\u{60}\u{60}\u{60}", "답변이 필요 없습니다. 지금 적용할까요?",
        "안내문에 '예로 답해 주세요'라는 문장을 넣었습니다.", "필요하시면 답변 주세요.", "디자인 담당자님, 어느 쪽으로 진행할까요?",
        "No reply is needed. Should I apply it?", "Want help with anything else?",
      ] {
        check(
          ThreadQuestions.actionable(sample) == nil, "ignore quoted, optional or informational text"
        )
      }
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
