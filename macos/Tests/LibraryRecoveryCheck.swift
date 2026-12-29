import Foundation

// Runs in a new temporary folder with made-up records only.
@main enum LibraryRecoveryCheck {
  static var fm: FileManager { .default }
  static func check(_ ok: Bool, _ label: String) {
    if !ok { fatalError("Failed: " + label) }
    print("OK · " + label)
  }
  static func rejects(
    _ expected: LibraryRecovery.Failure, _ label: String, _ body: () throws -> Void
  ) {
    do {
      try body()
      fatalError("Accepted: " + label)
    } catch let error as LibraryRecovery.Failure {
      if error != expected { fatalError("Failed: \(label): \(error)") }
      print("OK · " + label)
    } catch { fatalError("Unexpected error: \(label): \(error)") }
  }
  static func task(_ n: Int, updated: String = "200") -> String {
    """
    {"id":"sf:\(n)","title":"Task \(n)","space":"work","agent":null,"stage":"reply","created":100,"updated":\(updated),"note":"","answer":"","future":{"kept":[\(n)]}}
    """
  }
  // Unknown fields, including a list and an object, travel with the file.
  static func book(_ tasks: [String], language: String = "en") -> String {
    """
    {"version":1,"language":"\(language)","theme":"dark","personal":true,"results":[{"key":"k","at":1}],"later":{"a":[1,2]},"tasks":[\(tasks.joined(separator: ","))]}
    """
  }

  static func main() throws {
    let root = fm.temporaryDirectory.appendingPathComponent(
      "stillflow-library-" + UUID().uuidString)
    try fm.createDirectory(at: root, withIntermediateDirectories: false)
    defer { try? fm.removeItem(at: root) }
    func sandbox(_ name: String) throws -> LibraryRecovery {
      let dir = root.appendingPathComponent(name)
      try fm.createDirectory(at: dir, withIntermediateDirectories: false)
      return LibraryRecovery(directory: dir)
    }
    func text(_ url: URL) -> String? { try? String(contentsOf: url, encoding: .utf8) }
    func names(_ library: LibraryRecovery) -> [String] {
      ((try? fm.contentsOfDirectory(atPath: library.directory.path)) ?? []).sorted()
    }
    func kept(_ library: LibraryRecovery) -> [String] {
      names(library).filter { $0.hasPrefix("Library.damaged-") }
    }
    let when = Date(timeIntervalSince1970: 1_800_000_000)

    // First run, ordinary saving and the copy kept beside the file.
    let fresh = try sandbox("fresh")
    var seen = fresh.inspect()
    check(
      try fresh.read() == nil && seen["state"] as? String == "missing"
        && seen["stamp"] as? String == "missing" && seen["previous"] is NSNull
        && seen["preserved"] as? Int == 0 && names(fresh).isEmpty,
      "a first run has no file, no copy and writes nothing")
    let one = book([task(1)])
    let two = book([task(1), task(2)], language: "ko")
    check(
      try fresh.store(one)["language"] as? String == "en" && text(fresh.file) == one
        && names(fresh) == ["Library.json"],
      "the first save creates only the library")
    try fresh.store(one)
    check(names(fresh) == ["Library.json"], "saving the same content keeps no copy")
    check(
      try fresh.store(two)["language"] as? String == "ko" && text(fresh.file) == two
        && text(fresh.previous) == one,
      "a changed save keeps the last healthy content, extra fields and all")
    try fresh.store(two)
    check(text(fresh.previous) == one, "an unchanged save does not replace the earlier copy")
    seen = fresh.inspect()
    check(
      try fresh.read() == two && seen["state"] as? String == "ok"
        && seen["current"] as? String == two && seen["previous"] as? String == one
        && (seen["previousAt"] as? Double ?? 0) > 0,
      "a healthy library reports its text and the earlier copy")
    for (label, bad) in [
      ("not JSON", "not data"),
      ("another version", book([task(1)]).replacingOccurrences(of: "\"version\":1", with: "\"version\":2")),
      ("no task list", "{\"version\":1,\"language\":\"en\"}"),
      ("an unknown language", book([task(1)], language: "fr")),
      ("a record without a time", book([task(1), task(2, updated: "null")])),
      ("a record with a truth value as time", book([task(2, updated: "true")])),
      ("a truth value as version", book([task(1)]).replacingOccurrences(of: "\"version\":1", with: "\"version\":true")),
      ("a record that is not an object", book(["7"])),
      ("a record from another source", book([task(1).replacingOccurrences(of: "sf:1", with: "job:1")])),
    ] {
      rejects(.invalid, "refuses to save " + label) { try fresh.store(bad) }
    }
    rejects(.invalid, "refuses to save more than the size limit") {
      try fresh.store(
        book([task(1).replacingOccurrences(
          of: "Task 1", with: String(repeating: "a", count: LibraryRecovery.limit))]))
    }
    check(
      text(fresh.file) == two && text(fresh.previous) == one && kept(fresh).isEmpty,
      "a refused save changes nothing")

    // One damaged record blocks writing, never reading.
    let single = try sandbox("single")
    try single.store(one)
    try single.store(two)
    let broken = book([task(1), task(2, updated: "null"), task(3)])
    try Data(broken.utf8).write(to: single.file)
    seen = single.inspect()
    let stamp = seen["stamp"] as? String ?? ""
    check(
      try single.read() == broken && seen["state"] as? String == "damaged"
        && seen["current"] as? String == broken && seen["previous"] as? String == one
        && stamp.count > 20,
      "a damaged library still returns its text and the earlier copy for a preview")
    rejects(.damaged, "refuses to save over a damaged library") { try single.store(two) }
    check(
      text(single.file) == broken && text(single.previous) == one && kept(single).isEmpty,
      "the damaged original and the earlier copy stay untouched")
    let repaired = book([task(1), task(3)])
    rejects(.stale, "refuses a restore made from another preview") {
      try single.restore(repaired, stamp: "missing", now: when)
    }
    rejects(.invalid, "refuses to restore unreadable content") {
      try single.restore(broken, stamp: stamp, now: when)
    }
    check(
      text(single.file) == broken && kept(single).isEmpty,
      "a refused restore changes nothing")
    check(
      try single.restore(repaired, stamp: stamp, now: when)["language"] as? String == "en"
        && text(single.file) == repaired && text(single.previous) == one
        && kept(single) == ["Library.damaged-20270115T080000Z.json"]
        && text(single.directory.appendingPathComponent(kept(single)[0])) == broken,
      "a restore writes the previewed content and keeps the original byte for byte")
    seen = single.inspect()
    check(
      seen["state"] as? String == "ok" && seen["preserved"] as? Int == 1
        && seen["stamp"] as? String != stamp,
      "the library is healthy again and the kept original is counted")
    rejects(.stale, "an old preview cannot be restored twice") {
      try single.restore(one, stamp: stamp, now: when)
    }
    try single.store(two)
    check(
      text(single.file) == two && text(single.previous) == repaired,
      "saving works again after a restore")

    // Unreadable bytes, and two restores in the same second.
    let bytes = try sandbox("bytes")
    let raw = Data([0xff, 0xfe, 0x00, 0x7b])
    try raw.write(to: bytes.file)
    seen = bytes.inspect()
    check(
      (try? bytes.read()) == nil && seen["state"] as? String == "damaged"
        && seen["current"] is NSNull && seen["previous"] is NSNull,
      "bytes that are not text are damage, not a first run")
    rejects(.damaged, "refuses to save over unreadable bytes") { try bytes.store(one) }
    try bytes.restore(one, stamp: seen["stamp"] as? String ?? "", now: when)
    try Data("{".utf8).write(to: bytes.file)
    try bytes.restore(two, stamp: bytes.inspect()["stamp"] as? String ?? "", now: when)
    check(
      kept(bytes) == [
        "Library.damaged-20270115T080000Z-2.json", "Library.damaged-20270115T080000Z.json",
      ]
        && (try? Data(contentsOf: bytes.directory.appendingPathComponent(kept(bytes)[1]))) == raw
        && text(bytes.directory.appendingPathComponent(kept(bytes)[0])) == "{"
        && text(bytes.file) == two && bytes.inspect()["preserved"] as? Int == 2,
      "each original is kept under its own name")

    // A file that disappeared while an earlier copy exists.
    let lost = try sandbox("lost")
    try lost.store(one)
    try lost.store(two)
    try fm.removeItem(at: lost.file)
    seen = lost.inspect()
    check(
      seen["state"] as? String == "missing" && seen["previous"] as? String == one,
      "a missing library beside an earlier copy offers that copy")
    rejects(.damaged, "a lost library does not open as a first run") { _ = try lost.read() }
    rejects(.damaged, "a lost library is not saved over as a first run") { try lost.store(two) }
    try lost.restore(one, stamp: "missing", now: when)
    check(
      text(lost.file) == one && kept(lost).isEmpty && text(lost.previous) == one,
      "restoring a lost library has no original to keep")

    // A folder in the way cannot be read, saved over or lost.
    let blocked = try sandbox("blocked")
    try fm.createDirectory(at: blocked.file, withIntermediateDirectories: false)
    seen = blocked.inspect()
    check(
      seen["state"] as? String == "damaged" && seen["stamp"] as? String == "unreadable",
      "an unreadable entry is reported as damage")
    rejects(.damaged, "refuses to save over an unreadable entry") { try blocked.store(one) }
    try blocked.restore(one, stamp: "unreadable", now: when)
    var folder: ObjCBool = false
    check(
      text(blocked.file) == one && kept(blocked).count == 1
        && fm.fileExists(
          atPath: blocked.directory.appendingPathComponent(kept(blocked)[0]).path,
          isDirectory: &folder) && folder.boolValue,
      "an unreadable entry is moved aside, not deleted")
    check(
      LibraryRecovery.language(two) == "ko" && LibraryRecovery.language(broken) == "en"
        && LibraryRecovery.language("{") == nil,
      "the saved language is read without judging the records")
    check(
      try fm.contentsOfDirectory(atPath: root.path).sorted()
        == ["blocked", "bytes", "fresh", "lost", "single"]
        && names(fresh) == ["Library.json", "Library.previous.json"],
      "nothing is written outside the library folder")
  }
}
