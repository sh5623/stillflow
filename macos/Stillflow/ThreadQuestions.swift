import Foundation

// An untracked request has no workflow event ID. Keep it separate from formal
// questions and only navigate to the original conversation. Never send a reply.
struct ThreadQuestions: Sendable {
  struct Chat: Sendable {
    let id: String
    let title: String
    let at: Int
    let preview: String
    init?(_ row: [String: Any], now: Int) {
      guard let id = row["id"] as? String, UUID(uuidString: id) != nil,
        row["closed"] as? Bool == false, row["self"] as? Bool != true,
        let at = row["lastActivityAt"] as? Int, at <= now + 60000, at > 0, now - at <= 86_400_000,
        let turn = row["lastTurn"] as? [String: Any], turn["state"] as? String == "settled",
        turn["outcome"] as? String == "success", turn["at"] as? Int == at,
        let preview = row["lastSaid"] as? String, !preview.isEmpty
      else { return nil }
      self.id = id
      self.at = at
      self.preview = preview
      self.title = String((row["title"] as? String ?? "agent").prefix(140))
    }
  }
  struct Request: Sendable {
    let title: String
    let question: String
    let context: String
    let stamp: String
    let offer: String
    let at: Int
    let chat: String
    var choices: [String] {
      let pattern =
        #"[«“‘"'](예|네|yes)[»”’"']\s*(?:나|또는|아니면|/|or|혹은|,|와|과)\s*[«“‘"'](아니|아니요|아니오|no)[»”’"']"#
      guard let re = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive),
        let found = re.firstMatch(
          in: question, range: NSRange(question.startIndex..., in: question)),
        let a = Range(found.range(at: 1), in: question),
        let b = Range(found.range(at: 2), in: question)
      else { return [] }
      return [String(question[a]), String(question[b])]
    }
    var row: [String: Any] {
      [
        "id": "thread:" + chat, "sources": ["agent"], "agents": ["agent"], "title": title,
        "updated": at, "project": "", "state": "reply", "questionKey": stamp,
        "threadContext": context,
        "questions": [["title": question, "options": choices] as [String: Any]],
      ]
    }
  }
  private struct Observation: Sendable {
    let at: Int
    let request: Request?
  }
  private var cache = [String: Observation]()
  private var registeredTurns: [String: Int] = [:]
  private var nextRead = 0
  private var identity = ""
  static func binding(_ sources: Sources) -> String? {
    guard sources.orca, let profile = sources.profile, Sources.profiles.contains(profile),
      let id = (try? OrcaLink.metadata(Sources.bots.appendingPathComponent(profile)))?["id"]
        as? String
    else { return nil }
    return MemoryAccess.version(id)
  }
  static func eligible(_ sources: Sources, _ options: LiveSources) -> Bool {
    guard let link = options.threadChecks else { return false }
    return binding(sources) == link
  }
  // The final call to action may be an imperative or a conditional. Its
  // quoted text is evidence of a request, never a preselected answer.
  private static func explicitDecision(_ line: String) -> Bool {
    func has(_ text: String, _ pattern: String) -> Bool {
      text.range(of: pattern, options: .regularExpression) != nil
    }
    let choice =
      #"(?:[가-힣]지|여부|어느 쪽|중\s*하나(?:를|로|만)?|둘 중|시점|일정|거나)\s*(?:를|을|중에|먼저|직접|하나만|하나|로)?\s*(?:정해|골라|결정해|선택해)\s*주(?:세요|시면|실래요|시겠어요)"#
    let quoted =
      #"[«“‘"'「『][^«»“”‘’"'「」『』\n]{1,96}[»”’"'」』]\s*(?:이?라고|로|으로)\s*(?:답(?:장|변)?|회신|응답)(?:을|만)?\s*(?:해\s*주(?:세요|시면|시겠어요|실래요)|주세요|해줘|(?:하|하시)면\s*[^.!?？]{1,140}?(?:해요|합니다|게요|겠습니다|드려요|됩니다))(?=[\s.!?？(（,]|$)"#
    let sentences = line.replacingOccurrences(
      of: #"(?<=[.!?？])\s+"#, with: "\n", options: .regularExpression)
    for piece in sentences.split(separator: "\n") {
      let sentence = String(piece)
      guard
        !has(
          sentence,
          #"(?:예를 들|예시로|사용법|작성 예|답했다|답하셨|라고 합니다|경우의 예|가이드에|라고 적|라는 뜻|라는 예|라고 했|라고 말|라고 안내|라고 설명|문구를|문장을|(?:고객|수신자|담당자|상대방|사용자|팀원|참여자|회원)(?:이|가|께서)\s)"#
        )
      else { continue }
      if let match = sentence.range(of: choice, options: .regularExpression) {
        let clause = sentence[match]
        // For a verb followed by 지, require a ㄴ or ㄹ final as in
        // 인지, 할지, 맞는지. Avoid matching nouns such as 이미지.
        if clause.dropFirst().first == "지", let scalar = clause.unicodeScalars.first,
          ![4, 8].contains((Int(scalar.value) - 0xAC00) % 28)
        {
          continue
        }
        if has(String(sentence[..<match.lowerBound]), #"[«“‘"'「『][^»”’"'」』]*$"#) { continue }
        return true
      }
      guard has(sentence, quoted) else { continue }
      // A reminder deferred to a future condition is not due yet.
      if has(sentence, #"(?:정해지면|결정되면|확정되면|준비되면|준비가 되면|필요해지면|나중에|때가 되면)\s*[,.，]?\s*[«“‘"'「『]"#) {
        continue
      }
      return true
    }
    return false
  }

  static func actionable(_ raw: String) -> (question: String, context: String)? {
    guard !raw.isEmpty, raw.utf8.count <= 64000 else { return nil }
    var quoted = false
    var parts = [String]()
    for line in raw.components(separatedBy: .newlines) {
      let t = line.trimmingCharacters(in: .whitespaces)
      if t.hasPrefix("```") || t.hasPrefix("~~~") {
        quoted.toggle()
        continue
      }
      if quoted || t.hasPrefix(">") || t.hasPrefix("@\"/") { continue }
      if !t.isEmpty { parts.append(t.replacingOccurrences(of: "**", with: "")) }
    }
    guard !quoted, !parts.isEmpty else { return nil }
    let end = parts.count - 1
    let start = max(0, end - 3)
    let requestPattern =
      #"(?:답(?:장|변)?|회신|응답|대답|선택|결정|승인|확인)\s*(?:을|를|만|부탁)?\s*(?:해\s*주(?:세요|실래요|시겠어요)|해줘|해주세요|부탁(?:드립니다|합니다|해요)|주세요)|(?:please\s+)?(?:reply|respond|answer)\s+(?:with|yes|no|by choosing|stop to)|please\s+(?:choose|confirm|approve|decide)\b|\b(?:yes\s*(?:or|/)\s*no)\b"#
    let decisionPattern =
      #"(?:진행|적용|시작|변경|배포|추가|처리|반영|수정|전송|예약|실행|계속|취소|할|해도|해드릴|보낼|바꿀|넣을|남길|올릴|옮길|고칠|지울|만들)\s*(?:해도 될|해도 되|해 드릴|할|드릴|될)?(?:까요|나요)[?？]|\b(?:should I|shall I|may I|would you like me to|do you want me to|can I proceed)\b[^?？]{1,360}[?？]"#
    let skip =
      #"(?:답(?:변|장)?|회신|응답|승인)\s*(?:은|이|을|할|하지)?\s*(?:불필요|필요\s*없|안\s*(?:하셔도|해도)|않으셔도|없어도)|no (?:reply|action|response) (?:is )?(?:needed|required)|do not reply"#
    func has(_ text: String, _ pattern: String) -> Bool {
      text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
    }
    let tail = parts[start...].joined(separator: " ")
    guard !has(tail, skip) else { return nil }
    var position: Int?
    for i in (start...end).reversed() {
      let line = parts[i]
      if has(
        line,
        #"(?:라는|라고|냐고)\s*(?:문장|문구|말|물었|묻|요청|보냈|적었|기록)|(?:asked|told) (?:them|me|you) to|as an example|예시[：:]|답변을 받았|답을 받았|라고 답했|anything else|필요하시면|원하시면"#
      ) {
        continue
      }
      if has(line, #"^(?:<@[^>]+>|[^,]{1,25}님)[,，]"#) { continue }
      if has(line, #"^(?:예시|예문|예를 들|참고용|example|sample|e\.g\.)[\s:：]"#) { continue }
      let explicit = explicitDecision(line)
      if explicit && i > 0 && has(parts[i - 1], #"(?:예시|예문|문구|초안|작성 예)[：:]?\s*$"#) { continue }
      let direct = has(line, requestPattern)
      let question = has(line, decisionPattern)
      if !direct && !question && !explicit { continue }
      if !question && !explicit
        && !has(
          tail,
          #"[?？]|[«“‘'](?:예|아니|네|아니오)[»”’']|\b(?:yes|no)\b|(?:중|골라|하나를|번으로|또는|선택지)|reply stop to"#)
      {
        continue
      }
      if i != end && !direct && !has(parts[end], requestPattern) {
        guard explicit, parts[(i + 1)...].allSatisfy({ has($0, #"^(?:[-•*]|[0-9]+[.)])\s+"#) })
        else { continue }
      }
      position = i
      if direct && !has(line, #"[?？]"#) && i > 0 && has(parts[i - 1], #"[?？]"#) { position = i - 1 }
      break
    }
    guard let index = position else { return nil }
    let question = parts[index...].joined(separator: "\n")
    guard question.count <= 2400 else { return nil }
    let context = parts[..<index].joined(separator: "\n")
    // Keep a long report's opening summary as well as the caveats next to the request.
    let excerpt =
      context.count > 1600
      ? String(context.prefix(800)) + "\n…\n" + String(context.suffix(797)) : context
    return (question, excerpt)
  }
  static func extract(chat: Chat, response: [String: Any], owner: String) -> Request? {
    guard response["orcaSessionId"] as? String == chat.id,
      let entries = response["entries"] as? [[String: Any]],
      entries.count == 1, let last = entries.last, last["role"] as? String == "assistant",
      last["kind"] as? String == "message",
      let text = last["text"] as? String
    else { return nil }
    guard text.utf8.count <= 64000 else { return nil }
    let prefix = String(chat.preview.filter { !$0.isWhitespace }.prefix(96))
    guard !prefix.isEmpty, text.filter({ !$0.isWhitespace }).hasPrefix(prefix),
      let content = actionable(text)
    else { return nil }
    let stamp = MemoryAccess.version(
      [owner, chat.id, String(chat.at), text].joined(separator: "|"))
    return Request(
      title: chat.title, question: content.question, context: content.context, stamp: stamp,
      offer: SlackLedger.offer(chat: chat.id, text: text),
      at: chat.at, chat: chat.id)
  }
  @MainActor static func read(_ chat: Chat, owner: String) async throws -> Request? {
    let result = try await OrcaLink.command(
      ["agent", "read", "orca_session_id:" + chat.id, "--limit", "1"], timeout: 3)
    return extract(chat: chat, response: result, owner: owner)
  }
  @MainActor static func refresh(
    previous: Self, sources: Sources, options: LiveSources, excluding: Set<String>, now: Int
  ) async throws -> Self {
    guard eligible(sources, options), let profile = sources.profile,
      let id = try OrcaLink.metadata(Sources.bots.appendingPathComponent(profile))["id"] as? String
    else { return Self() }
    if previous.identity == id && previous.nextRead > now {
      var remembered = previous
      for chat in excluding {
        if let at = remembered.cache.removeValue(forKey: chat)?.at {
          remembered.registeredTurns[chat] = at
        }
      }
      return remembered
    }
    let listing = try await OrcaLink.command(["bot", "chats", "--bot", id], timeout: 4)
    guard let rows = listing["chats"] as? [[String: Any]] else { throw ContinuityError.unavailable }
    let chats = rows.compactMap { Chat($0, now: now) }.sorted { $0.at > $1.at }
    let counts = Dictionary(grouping: chats, by: \.id).mapValues(\.count)
    var result = Self()
    result.identity = id
    result.nextRead = now + 15000
    var reads = 0
    for chat in chats {
      guard counts[chat.id] == 1 else { continue }
      if excluding.contains(chat.id)
        || (previous.identity == id && previous.registeredTurns[chat.id] == chat.at)
      {
        result.registeredTurns[chat.id] = chat.at
        continue
      }
      if previous.identity == id, let old = previous.cache[chat.id], old.at == chat.at {
        result.cache[chat.id] = old
        continue
      }
      // Short previews without any response cue do not need a full read.
      if chat.preview.utf16.count < 195 && actionable(chat.preview) == nil
        && !chat.preview.contains("?") && !chat.preview.contains("？")
      {
        result.cache[chat.id] = Observation(at: chat.at, request: nil)
        continue
      }
      guard reads < 8 else {
        result.nextRead = now + 2500
        continue
      }
      reads += 1
      do {
        let found = try await read(chat, owner: id)
        result.cache[chat.id] = Observation(at: chat.at, request: found)
      } catch {
        result.nextRead = now + 7000
        continue
      }
    }
    guard eligible(sources, options) else { return Self() }
    return result
  }
  func questions(excluding: Set<String>, hidden: Set<String>) -> [Request] {
    cache.values.compactMap(\.request).filter {
      !excluding.contains($0.chat) && !hidden.contains($0.stamp)
    }.sorted { $0.at > $1.at }
  }
  @MainActor static func verify(
    _ defaults: UserDefaults, chat: String, stamp: String, current: () -> Bool
  ) async throws -> (String, Request) {
    guard UUID(uuidString: chat) != nil, let sources = Preferences.load(defaults)?.sources,
      eligible(sources, LiveSources.load(defaults))
    else { throw ContinuityError.stale }
    let bot = try await OrcaLink.selected(defaults)
    let list = try await OrcaLink.command(["bot", "chats", "--bot", bot.id])
    let now = Int(Date().timeIntervalSince1970 * 1000)
    let matches = (list["chats"] as? [[String: Any]] ?? []).compactMap { Chat($0, now: now) }.filter
    { $0.id == chat }
    guard matches.count == 1, let active = matches.first,
      let question = try await read(active, owner: bot.id), question.stamp == stamp,
      current(), eligible(sources, LiveSources.load(defaults))
    else { throw ContinuityError.stale }
    return (bot.id, question)
  }
  @MainActor static func open(
    _ defaults: UserDefaults, chat: String, stamp: String, current: () -> Bool
  ) async throws -> Bool {
    let (owner, _) = try await verify(defaults, chat: chat, stamp: stamp, current: current)
    return try await QuestionRoute.openChat(
      chat, bot: owner, current: current, select: { try await OrcaLink.command($0) },
      activate: QuestionRoute.OrcaActivation().focus)
  }
}
