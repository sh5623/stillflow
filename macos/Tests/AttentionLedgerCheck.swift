import Foundation

@main enum AttentionLedgerCheck {
  static func check(_ ok: Bool, _ label: String) {
    if !ok { fatalError("Failed: " + label) }
    print("OK · " + label)
  }
  // One feed with a clock. Reads are reliable and in the background by default.
  struct Feed {
    var ledger: AttentionLedger
    var clock = Date(timeIntervalSince1970: 1_800_000_000)
    mutating func read(
      _ pending: [String: String], after seconds: TimeInterval = 3, reliable: Bool = true,
      foreground: Bool = false
    ) -> [String] {
      clock += seconds
      return ledger.apply(pending, now: clock, reliable: reliable, foreground: foreground)
    }
  }
  static func primed(_ pending: [String: String] = [:], grace: TimeInterval = 0) -> Feed {
    var feed = Feed(ledger: AttentionLedger(grace: grace))
    check(feed.read(pending).isEmpty, "first good read is silent")
    return feed
  }

  static func main() {
    let rearm = AttentionLedger.rearm

    var feed = primed(["a": "1", "b": "1"])
    check(feed.read(["a": "1", "b": "1"]).isEmpty, "baseline stays silent")
    check(feed.read(["a": "1", "b": "1", "c": "1"]) == ["c"], "alert only the new wait")
    check(feed.read(["a": "1", "b": "1", "c": "1"]).isEmpty, "alert once")
    check(feed.read(["a": "2", "b": "1", "c": "1"]) == ["a"], "alert a changed question")
    check(
      feed.read(["a": "2", "b": "1", "c": "1"], after: rearm * 100).isEmpty,
      "a long wait or sleep is not a new wait")

    feed = primed()
    check(feed.read(["z": "1", "m": "1", "a": "1"]) == ["a", "m", "z"], "stable order")

    feed = primed()
    check(feed.read(["a": "1"], foreground: true).isEmpty, "no alert in the foreground")
    check(feed.read(["a": "1"]).isEmpty, "seen in the foreground stays seen")
    check(feed.read(["a": "2"]) == ["a"], "a later question still alerts")

    feed = Feed(ledger: AttentionLedger())
    check(feed.read(["a": "1"], foreground: true).isEmpty, "foreground baseline")
    check(feed.read(["a": "1", "b": "1"]) == ["b"], "foreground read sets the baseline")

    feed = Feed(ledger: AttentionLedger())
    check(feed.read([:], reliable: false).isEmpty, "failed start is silent")
    check(feed.read(["a": "1"], reliable: false).isEmpty, "partial start is silent")
    check(feed.read(["a": "1", "b": "1"]).isEmpty, "a failed read is not the baseline")
    check(feed.read(["a": "1", "b": "1", "c": "1"]) == ["c"], "alerts begin after the baseline")

    feed = primed(["a": "1"])
    check(feed.read(["a": "1", "b": "1"], reliable: false).isEmpty, "no alert from a failed read")
    check(feed.read(["a": "1", "b": "1"]) == ["b"], "delayed, not lost")
    check(
      feed.read(["a": "1", "b": "1", "c": "1"], reliable: false, foreground: true).isEmpty,
      "partial foreground read is silent")
    check(feed.read(["a": "1", "b": "1", "c": "1"]).isEmpty, "shown on screen counts as seen")

    feed = primed(["a": "1"])
    check(feed.read([:], reliable: false).isEmpty, "outage begins")
    check(feed.read([:], after: rearm * 2, reliable: false).isEmpty, "outage continues")
    check(feed.read(["a": "1"]).isEmpty, "no repeat after a long outage")

    feed = primed(["a": "1"])
    check(feed.read([:]).isEmpty, "empty read before an outage")
    check(feed.read([:], after: rearm, reliable: false).isEmpty, "outage follows")
    check(feed.read(["a": "1"], after: rearm).isEmpty, "outage time is not absence")

    feed = primed(["a": "1"])
    check(feed.read([:]).isEmpty, "short dropout")
    check(feed.read(["a": "1"], after: rearm - 1).isEmpty, "no repeat just before the limit")
    check(feed.read([:]).isEmpty, "second dropout")
    check(feed.read(["a": "1"], after: rearm - 1).isEmpty, "dropouts do not add up")

    feed = primed(["a": "1"])
    check(feed.read([:]).isEmpty, "wait resolved")
    check(feed.read(["a": "1"], after: rearm) == ["a"], "same wait returns at the limit")
    check(feed.read(["a": "1"]).isEmpty, "returned wait alerts once")

    feed = primed(["a": "1"])
    check(feed.read([:]).isEmpty, "wait resolved again")
    check(feed.read([:], after: rearm / 2).isEmpty, "still resolved")
    check(feed.read(["a": "1"], after: rearm / 2) == ["a"], "absence counts from its start")

    feed = primed(["a": "1"])
    check(feed.read([:]).isEmpty, "answered")
    check(feed.read(["a": "2"]) == ["a"], "a new question alerts without delay")

    feed = primed(["a": "1"])
    check(feed.read(["a": "2"]) == ["a"], "generation moves on")
    check(feed.read(["a": "1"]).isEmpty, "a flapping generation does not repeat")
    check(feed.read(["a": "2"]).isEmpty, "either way")
    check(feed.read(["a": "1"], after: rearm) == ["a"], "an old generation can return later")

    feed = primed(["private-id": "private-key"])
    check(feed.read([:]).isEmpty, "wait closed")
    check(feed.read([:], after: rearm).isEmpty, "limit reached")
    check(!"\(feed.ledger)".contains("private"), "closed waits are forgotten")

    feed = primed(["old": "1"], grace: 15)
    check(feed.read(["old": "1"], after: 60).isEmpty, "grace does not wake the baseline")
    check(feed.read(["old": "1", "a": "1"]).isEmpty, "a new wait is held")
    check(feed.read(["old": "1", "a": "1"], after: 14).isEmpty, "held until the grace ends")
    check(feed.read(["old": "1", "a": "1"], after: 1) == ["a"], "alert at the grace limit")
    check(feed.read(["old": "1", "a": "1"], after: 60).isEmpty, "held wait alerts once")

    feed = primed(grace: 15)
    check(feed.read(["a": "1"]).isEmpty, "prompt appears")
    check(feed.read([:], after: 10).isEmpty, "answered within the grace")
    check(!"\(feed.ledger)".contains("question:"), "an answered prompt is forgotten")
    check(feed.read(["a": "1"], after: 10).isEmpty, "its return starts a new grace")
    check(feed.read(["a": "2"], after: 10).isEmpty, "so does the next prompt")
    check(feed.read(["a": "2"], after: 15) == ["a"], "an unanswered prompt alerts")

    feed = primed(grace: 15)
    check(feed.read(["a": "1", "b": "1"]).isEmpty, "two prompts are held")
    check(feed.read(["a": "1"], after: 5, foreground: true).isEmpty, "one is shown on screen")
    check(feed.read(["a": "1", "b": "1"], after: 15).isEmpty, "shown while held counts as seen")
    check(feed.read(["a": "1", "b": "1"], after: 15) == ["b"], "the other alerts later")

    feed = primed(grace: 15)
    check(feed.read(["a": "1"]).isEmpty, "held before an outage")
    check(feed.read([:], after: 10, reliable: false).isEmpty, "outage while held")
    check(feed.read(["a": "1"], after: 5) == ["a"], "a failed read does not restart the grace")

    var claude = primed(["a": "1"])
    var orca = primed()
    check(orca.read([:], reliable: false).isEmpty, "one source is down")
    check(claude.read(["a": "1", "b": "1"]) == ["b"], "separate ledgers keep other sources alive")
  }
}
