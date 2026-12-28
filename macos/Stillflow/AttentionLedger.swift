import Foundation

// Decides which waits deserve a new alert. It holds opaque ids and question
// generations in memory only: no titles, no questions, nothing on disk.
struct AttentionLedger {
  // An unchanged wait must be gone this long before its return counts as new.
  static let rearm: TimeInterval = 300

  private struct Wait: Hashable {
    let id: String
    let question: String
  }
  private let grace: TimeInterval
  private var known = Set<Wait>()
  private var gone = [Wait: Date]()
  private var held = [Wait: Date]()
  private var primed = false

  // A new wait alerts only once it has lasted this long. Zero alerts at once.
  init(grace: TimeInterval = 0) {
    self.grace = grace
  }

  // pending maps each waiting task id to its question generation.
  // Returns the ids to alert now, sorted. Seen in the foreground counts as told.
  mutating func apply(
    _ pending: [String: String], now: Date, reliable: Bool, foreground: Bool
  ) -> [String] {
    let current = Set(pending.map { Wait(id: $0.key, question: $0.value) })
    guard reliable else {
      // A failed read proves nothing is gone, so absences start over.
      gone.removeAll()
      if foreground { known.formUnion(current) }
      return []
    }
    for (wait, since) in gone where now.timeIntervalSince(since) >= Self.rearm {
      known.remove(wait)
      gone[wait] = nil
    }
    let fresh = current.subtracting(known)
    held = Dictionary(uniqueKeysWithValues: fresh.map { ($0, held[$0] ?? now) })
    // The first good read is a baseline, not news.
    let silent = foreground || !primed
    primed = true
    let due = silent ? fresh : fresh.filter { now.timeIntervalSince(held[$0] ?? now) >= grace }
    known.formUnion(due)
    for wait in known {
      gone[wait] = current.contains(wait) ? nil : gone[wait] ?? now
    }
    return silent ? [] : due.map(\.id).sorted()
  }
}
