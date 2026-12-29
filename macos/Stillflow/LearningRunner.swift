import Darwin
import Foundation

// Completion of a turn is not completion of a task. Coalesce the most
// recent result per session, then ask for evidence of a durable decision.
@MainActor final class LearningRunner {
  let store: ContinuityStore
  let defaults: UserDefaults
  let tool: URL
  private var channel: Int32 = -1
  private var pending: [String: (WorkResult, Date)] = [:]
  private var working = false
  init(
    store: ContinuityStore, defaults: UserDefaults,
    tool: URL = Local.directory.appendingPathComponent("collector")
  ) {
    self.store = store
    self.defaults = defaults
    self.tool = tool
  }

  func reset() {
    pending.removeAll()
    if channel >= 0 {
      close(channel)
      channel = -1
      try? FileManager.default.removeItem(at: store.directory.appendingPathComponent("learn.sock"))
    }
  }

  func synchronize() {
    guard Preferences.load(defaults) != nil, let book = try? store.load(),
      book.profiles.contains(where: { p in
        (p.learning?.inputs ?? []).contains(where: {
          book.mayLearn(p, provider: $0)
        })
      })
    else {
      reset()
      return
    }
    pending = pending.filter { book.owner($0.value.0) != nil }
    if channel < 0 { channel = (try? LearningChannel.listen(store.directory)) ?? -1 }
  }
  var listening: Bool { channel >= 0 }
  func queued(_ id: String) -> Bool { pending.values.contains { $0.0.profile == id } }
  func discard(_ id: String) { pending = pending.filter { $0.value.0.profile != id } }
  func tick(now: Date = Date()) {
    guard channel >= 0 else { return }
    for _ in 0..<16 {
      guard let input = LearningChannel.receive(channel) else { break }
      guard Preferences.load(defaults) != nil, let book = try? store.load(),
        let p = book.owner(input),
        WorkResult.suitable(input.text), input.text.count >= 24,
        (p.recentReviews?[input.sessionKey] ?? 0) <= now.timeIntervalSince1970 - 86400,
        p.records.count < 500,
        (p.recentReviews?.values.filter { $0 > now.timeIntervalSince1970 - 86400 }.count ?? 0) < 3,
        p.records.filter({ $0.status == "candidate" }).count < 5
      else { continue }
      let key = input.profile + "|" + input.provider + "|" + input.session
      if pending.count >= 12, let first = pending.min(by: { $0.value.1 < $1.value.1 }) {
        pending.removeValue(forKey: first.key)
      }
      pending[key] = (input, now)
    }
    guard !working,
      let entry = pending.filter({ now.timeIntervalSince($0.value.1) >= 120 })
        .min(by: { $0.value.1 < $1.value.1 })
    else { return }
    pending[entry.key] = nil
    if now.timeIntervalSince(entry.value.1) > 3600 { return }
    launch(entry.value.0)
  }
  func reviewNow(_ id: String) throws {
    guard !working,
      let entry = pending.filter({ $0.value.0.profile == id }).max(by: { $0.value.1 < $1.value.1 })
    else { throw ContinuityError.busy }
    pending[entry.key] = nil
    launch(entry.value.0)
  }
  private func launch(_ input: WorkResult) {
    working = true
    Task {
      defer { self.working = false }
      await self.review(input)
    }
  }
  func review(_ input: WorkResult) async {
    guard Preferences.load(defaults) != nil else { return }
    let now = Date.now.timeIntervalSince1970
    let current: ProjectAgent
    do {
      current = try store.change { book in
        guard var p = book.owner(input),
          p.reserve(input, now: now)
        else { throw ContinuityError.stale }
        try book.update(p.id) { $0 = p }
        return p
      }
    } catch { return }
    let rules = current.records.filter { $0.status == "rule" }.map {
      "[" + ($0.id) + "] " + $0.text
    }
    let pinned = MemoryAccess.selected(Preferences.load(defaults))?.guidelines(current) ?? []
    let guidelines = rules + pinned
    let args: [String: Any] = [
      "mode": "learn",
      "language": defaults.string(forKey: "language")
        ?? (Locale.preferredLanguages.first?.hasPrefix("ko") == true ? "ko" : "en"),
      "provider": current.provider, "model": current.model, "effort": current.effort,
      "input": input.text, "guidelines": guidelines, "exclude": current.previouslyProposed,
    ]
    var proposal: LearningProposal?
    var outcome = "failed"
    do {
      let bytes = try JSONSerialization.data(withJSONObject: ["agent": args])
      let raw = try await Local.run(tool, ["desktop"], input: bytes, timeout: 160)
      struct Result: Decodable {
        let ok: Bool
        let error: String?
        let review: LearningProposal?
      }
      let response = try JSONDecoder().decode(Result.self, from: raw)
      if response.ok {
        proposal = response.review
        outcome = "none"
      } else if response.error == "auth" {
        outcome = "auth"
      }
    } catch {}
    // Re-check after awaiting the process. Never commit across a manager
    // switch, project deletion, account disconnect, or changed rules.
    for _ in 0..<3 {
      guard let saved = Preferences.load(defaults) else { return }
      do {
        try store.change { book in
          guard var p = book.owner(input),
            p.id == current.id, p.provider == current.provider, p.root == current.root,
            p.options == current.options
          else { throw ContinuityError.stale }
          if let proposal, p.guidelines == current.guidelines,
            (MemoryAccess.selected(saved)?.guidelines(p) ?? []) == pinned
          {
            outcome = try p.consider(proposal, result: input, memory: MemoryAccess.selected(saved))
          }
          p.learning?.outcome = outcome
          p.learning?.checked = Date.now.timeIntervalSince1970
          try book.update(p.id) { $0 = p }
        }
        return
      } catch ContinuityError.busy { try? await Task.sleep(for: .milliseconds(150)) } catch {
        return
      }
    }
  }
}
