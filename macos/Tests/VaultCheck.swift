import Foundation

// Runs in a new temporary folder with made-up records only.
@main enum VaultCheck {
  static var fm: FileManager { .default }
  static let folders = ["areas", "loops", "lessons", "judgment", "evals", "inbox"]

  static func check(_ ok: Bool, _ label: String) {
    if !ok { fatalError("Failed: " + label) }
    print("OK · " + label)
  }
  static func rejects(
    _ expected: KnowledgeVaultError, _ label: String, _ body: () throws -> Void
  ) {
    do {
      try body()
      fatalError("Accepted: " + label)
    } catch let error as KnowledgeVaultError {
      if error != expected { fatalError("Failed: \(label): \(error)") }
      print("OK · " + label)
    } catch { fatalError("Not a vault error: \(label): \(error)") }
  }

  struct Sandbox {
    let root: URL
    let vault: KnowledgeVault
    init(_ base: URL, _ name: String, prepared: Bool = true) throws {
      root = base.appendingPathComponent(name)
      vault = KnowledgeVault(root: root)
      if prepared { try vault.bootstrap(en: true) }
    }
    func url(_ path: String) -> URL { root.appendingPathComponent(path) }
    func page(_ id: String) -> URL { url(String(id.dropFirst(5))) }
    func has(_ path: String) -> Bool { (try? url(path).checkResourceIsReachable()) == true }
    func text(_ path: String) throws -> String {
      try String(contentsOf: url(path), encoding: .utf8)
    }
    func put(_ text: String, _ path: String) throws {
      try fm.createDirectory(
        at: url(path).deletingLastPathComponent(), withIntermediateDirectories: true)
      try Data(text.utf8).write(to: url(path))
    }
    func names(_ path: String) throws -> [String] {
      try fm.contentsOfDirectory(atPath: url(path).path).sorted()
    }
    // Every file with its content, permissions and modification time.
    func contents() throws -> [String: String] {
      var result: [String: String] = [:]
      for path in try fm.subpathsOfDirectory(atPath: root.path) {
        let info = try fm.attributesOfItem(atPath: url(path).path)
        guard info[.type] as? FileAttributeType == .typeRegular else { continue }
        let data = try Data(contentsOf: url(path)).base64EncodedString()
        result[path] = "\(info[.posixPermissions]!) \(info[.modificationDate]!) \(data)"
      }
      return result
    }
    func noDrafts() throws -> Bool {
      try !names(".stillflow").contains { $0.hasPrefix("draft-") }
    }
    func add(_ title: String, _ text: String = "Text", _ source: String = "#1") throws -> String {
      try vault.capture(title: title, text: text, source: source, en: true)
    }
    func approve(_ id: String, _ action: String, title: String? = nil, text: String? = nil) throws
      -> String
    {
      let now = try vault.inspect(id: id)
      return try vault.review(
        id: id, original: now["original"]!, action: action, title: title ?? now["title"]!,
        text: text ?? now["text"]!, en: true)
    }
  }

  static func main() throws {
    let base = fm.temporaryDirectory.appendingPathComponent("vault-check-" + UUID().uuidString)
    try fm.createDirectory(at: base, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: base) }
    try setup(base)
    try candidates(base)
    try reviews(base)
    try boundaries(base)
    try failures(base)
    try concurrency(base)
    print("Knowledge vault checks passed")
  }

  static func setup(_ base: URL) throws {
    for en in [true, false] {
      let box = try Sandbox(base, "new/\(en)", prepared: false)
      try box.vault.bootstrap(en: en)
      check((folders + ["kit", "tools", "README.md"]).allSatisfy(box.has), "new vault structure")
      check(try folders.allSatisfy { try box.names($0).isEmpty }, "no made-up knowledge in use")
      check(
        try box.text("README.md").hasPrefix(en ? "# Knowledge guide\n" : "# 지식 안내\n"),
        "guide language")
      check(
        try box.names("kit") == ["area.md", "eval.md", "judgment.md", "lesson.md", "loop.md"],
        "example templates")
      let config =
        try JSONSerialization.jsonObject(with: Data(contentsOf: box.url("tools/config.json")))
        as? [String: [String: String]]
      check(config == ["projects": [:]], "empty project map")
      let before = try box.contents()
      try box.vault.bootstrap(en: !en)
      check(try box.contents() == before, "a second start changes nothing")
    }

    let used = try Sandbox(base, "used", prepared: false)
    try used.put("mine", "README.md")
    try used.put("{\"projects\":{\"sample\":\"map\"}}", "tools/config.json")
    try used.put("# My lesson\n", "lessons/mine.md")
    try used.put("# My template\n", "kit/lesson.md")
    try fm.setAttributes([.posixPermissions: 0o444], ofItemAtPath: used.url("README.md").path)
    let before = try used.contents()
    try used.vault.bootstrap(en: true)
    var after = try used.contents()
    check(before.allSatisfy { after[$0.key] == $0.value }, "existing files stay identical")
    check(used.has("kit/area.md") && used.has("inbox"), "only missing parts are added")

    let linked = try Sandbox(base, "connected", prepared: false)
    rejects(.unmanaged, "a connected folder that is gone is not recreated") {
      try linked.vault.bootstrap(en: true, starters: false)
    }
    check(!fm.fileExists(atPath: linked.root.path), "nothing appears at the old location")
    try linked.put("# Note\n", "notes/a.md")
    let original = try linked.contents()
    try linked.vault.bootstrap(en: true, starters: false)
    check(
      try Set(linked.names("")) == Set(folders + ["notes", ".stillflow"]),
      "a connected folder gets categories only")
    after = try linked.contents()
    check(original.allSatisfy { after[$0.key] == $0.value }, "connected files stay identical")
    let id = try linked.approve(linked.add("Connected"), "lessons")
    check(try linked.vault.inspect(id: id)["title"] == "Connected", "review in a connected folder")
    check(try linked.text(".stillflow/.gitignore") == "*\n", "backups stay out of a repository")

    let blocked = try Sandbox(base, "blocked", prepared: false)
    try blocked.put("a file", "lessons")
    rejects(.unsafe, "a file in place of a folder") { try blocked.vault.bootstrap(en: true) }
    check(try blocked.names("") == ["lessons"], "a refused start leaves no partial structure")
  }

  static func candidates(_ base: URL) throws {
    let box = try Sandbox(base, "candidates")
    let text = "First line\r\n\r\n# Heading\n---\n- 작업: #9\n  indented 한글 👩‍💻\n"
    let id = try box.vault.capture(
      title: "  A\ntitle 👩‍💻 ", text: text, source: "#4 ·\tctx_sample", en: false)
    let name = String(id.dropFirst("page:inbox/sf-".count).dropLast(3))
    check(
      id.hasPrefix("page:inbox/sf-") && UUID(uuidString: name)?.uuidString == name,
      "candidate name is a UUID")
    let read = try box.vault.inspect(id: id)
    let raw = try String(contentsOf: box.page(id), encoding: .utf8)
    check(
      read == [
        "title": "A title 👩‍💻", "source": "#4 · ctx_sample", "original": raw,
        "text": "First line\n\n# Heading\n---\n- 작업: #9\n  indented 한글 👩‍💻",
      ], "content survives a round trip")
    // What the collector reads: dates in the first ten lines, the first heading, the job line.
    let lines = raw.components(separatedBy: "\n")
    let updated = lines.prefix(10).first { $0.hasPrefix("updated: ") }?.dropFirst(9)
    check(
      updated.flatMap { ISO8601DateFormatter().date(from: String($0)) } != nil
        && lines.first { $0.hasPrefix("# ") } == "# A title 👩‍💻"
        && lines.contains("- 작업: #4 · ctx_sample"), "the collector can read the page")
    check(!raw.contains("verified_at"), "a candidate is not marked as verified")
    let mode = try fm.attributesOfItem(atPath: box.page(id).path)[.posixPermissions] as? Int
    check(mode == 0o600, "a page is private to the user")

    func again() throws -> String {
      try box.vault.capture(title: "A title 👩‍💻", text: text, source: "#4 · ctx_sample", en: true)
    }
    check(try again() == id && box.names("inbox").count == 1, "the same evidence is saved once")
    check(try box.add("카페") == box.add("카페".decomposedStringWithCanonicalMapping), "same Hangul")
    check(try box.add("Same", "Same", "#1") != box.add("Same", "Same", "#2"), "other evidence")
    let digest = try box.text(".stillflow/origin/sf-\(name).sha256")
    check(digest.count == 65 && !digest.contains("title"), "only a fingerprint is kept")

    try Data((raw + "\nedited").utf8).write(to: box.page(id))
    check(try again() == id, "an edited candidate is still recognized")
    let approved = try box.approve(id, "lessons", title: "Better", text: "Rewritten")
    check(try again() == approved, "approved evidence does not return to the inbox")
    let dropped = try box.add("Drop")
    check(try box.approve(dropped, "dismiss") == "", "dismiss returns no page")
    rejects(.dismissed, "dismissed evidence does not return") { _ = try box.add("Drop") }

    rejects(.evidence, "no evidence, no candidate") { _ = try box.add("A", "B", " \n ") }
    rejects(.invalid, "empty title") { _ = try box.add("\n", "B") }
    rejects(.invalid, "empty text") { _ = try box.add("A", " \n\t") }
    rejects(.invalid, "binary text") { _ = try box.add("A", "a\0b") }
    rejects(.limit, "title limit") { _ = try box.add(String(repeating: "가", count: 201)) }
    rejects(.limit, "source limit") {
      _ = try box.add("A", "B", String(repeating: "a", count: 301))
    }
    rejects(.limit, "text limit") { _ = try box.add("A", String(repeating: "a", count: 20_001)) }
    let long = try box.add(
      String(repeating: "가", count: 200), String(repeating: "나", count: 20_000),
      String(repeating: "다", count: 300))
    check(try box.vault.inspect(id: long)["text"]?.count == 20_000, "exact limits are accepted")
    let plain = try Sandbox(base, "plain", prepared: false)
    try fm.createDirectory(at: plain.root, withIntermediateDirectories: true)
    rejects(.unmanaged, "a folder that was not prepared") { _ = try plain.add("A") }
    check(try plain.names("").isEmpty, "nothing is written to an unprepared folder")
  }

  static func reviews(_ base: URL) throws {
    let box = try Sandbox(base, "reviews")
    var id = try box.add("Draft", "Draft text", "#7")
    let first = try box.vault.inspect(id: id)["original"]!
    let key = String(id.split(separator: "/")[1].dropLast(3))
    for action in ["", "inbox", "kit", "../lessons", "delete"] {
      rejects(.invalid, "action '\(action)'") { _ = try box.approve(id, action) }
    }
    id = try box.approve(id, "lessons", title: "Lesson", text: "Checked")
    check(id == "page:lessons/\(key).md", "approval keeps the file name")
    check(try box.names("inbox").isEmpty, "an approved candidate leaves the inbox")
    let history = try box.names(".stillflow/history")
    check(
      try history.count == 1 && history[0].hasPrefix(key + ".")
        && box.text(".stillflow/history/" + history[0]) == first, "the draft is backed up")
    var now = try box.vault.inspect(id: id)
    check(
      now["title"] == "Lesson" && now["text"] == "Checked" && now["source"] == "#7",
      "the evidence stays with the page")
    check(now["original"]!.contains("\nverified_at: "), "an approved page has a review date")

    rejects(.stale, "an outdated review") {
      _ = try box.vault.review(
        id: id, original: first, action: "lessons", title: "x", text: "y", en: true)
    }
    // Another editor adds a header line, and an older date shows what a new check changes.
    let old = "2020-01-01T00:00:00Z"
    let aged = now["original"]!.components(separatedBy: "\n").map { line in
      line.hasPrefix("updated: ")
        ? "updated: \(old)"
        : line.hasPrefix("verified_at: ") ? "verified_at: \(old)\ntags: [sample]" : line
    }.joined(separator: "\n")
    try Data(aged.utf8).write(to: box.page(id))
    check(try box.approve(id, "lessons") == id, "verify again without a change")
    now = try box.vault.inspect(id: id)
    check(
      now["original"]!.contains("updated: \(old)\n")
        && !now["original"]!.contains("verified_at: \(old)"), "only the review date moves")
    check(now["original"]!.contains("\ntags: [sample]\n"), "added header lines are kept")
    _ = try box.approve(id, "lessons", text: "Corrected")
    now = try box.vault.inspect(id: id)
    check(
      now["text"] == "Corrected" && !now["original"]!.contains("updated: \(old)"),
      "a correction updates the page")
    check(try box.names(".stillflow/history").count == 3, "every previous version is kept")
    rejects(.invalid, "an approved page cannot be dismissed") { _ = try box.approve(id, "dismiss") }

    let moved = try box.approve(id, "judgment")
    check(
      moved == "page:judgment/\(key).md" && !box.has("lessons/\(key).md"),
      "a page can change category")
    let copy = try box.add("Lesson", "Corrected", "#8")
    rejects(.duplicate, "the same knowledge is not approved twice") {
      _ = try box.approve(copy, "loops")
    }
    check(try box.vault.inspect(id: copy)["source"] == "#8", "the refused candidate stays")

    // As if the app had stopped after writing the approved page and before moving the draft.
    let stopped = try box.add("Stopped", "Half done", "#9")
    let draft = try Data(contentsOf: box.page(stopped))
    let done = try box.approve(stopped, "loops")
    try draft.write(to: box.page(stopped))
    rejects(.duplicate, "a second category for the same page") {
      _ = try box.approve(stopped, "areas")
    }
    check(try box.approve(stopped, "loops") == done, "the same choice completes the move")
    check(!fm.fileExists(atPath: box.page(stopped).path), "no second copy remains")
    check(try box.noDrafts(), "no temporary files remain")
  }

  static func boundaries(_ base: URL) throws {
    let box = try Sandbox(base, "boundaries")
    let id = try box.add("Safe")
    let name = String(id.dropFirst("page:inbox/".count))
    let raw = try Data(contentsOf: box.page(id))
    let outside = base.appendingPathComponent("outside")
    try fm.createDirectory(at: outside, withIntermediateDirectories: true)
    let target = outside.appendingPathComponent(name)
    try raw.write(to: target)

    for bad in [
      "", name, "inbox/" + name, "page:" + name, "page:../outside/" + name, "page:/inbox/" + name,
      "page:inbox/../inbox/" + name, "page:inbox//" + name, "page:Inbox/" + name,
      "page:kit/" + name, "page:.stillflow/" + name, "page:inbox/README.md",
      "page:inbox/" + name.lowercased(), "page:inbox/" + name + "\0", "page:inbox/sf-1.md",
    ] {
      rejects(.foreign, "id \(bad.debugDescription)") { _ = try box.vault.inspect(id: bad) }
      rejects(.foreign, "review \(bad.debugDescription)") {
        _ = try box.vault.review(
          id: bad, original: "", action: "lessons", title: "a", text: "b", en: true)
      }
    }
    // The right name and even the right header are not enough without a recorded origin.
    let alien = "lessons/sf-\(UUID().uuidString).md"
    for text in ["# Mine\n", String(decoding: raw, as: UTF8.self)] {
      try box.put(text, alien)
      rejects(.foreign, "inspect a lookalike") { _ = try box.vault.inspect(id: "page:" + alien) }
      rejects(.foreign, "edit a lookalike") {
        _ = try box.vault.review(
          id: "page:" + alien, original: text, action: "lessons", title: "a", text: "b", en: true)
      }
      check(try box.text(alien) == text, "the lookalike is unchanged")
    }
    let origin = box.url(".stillflow/origin/\(name.dropLast(3)).sha256")
    let saved = outside.appendingPathComponent("origin")
    try fm.moveItem(at: origin, to: saved)
    try fm.createSymbolicLink(at: origin, withDestinationURL: saved)
    rejects(.unsafe, "a linked origin") { _ = try box.vault.inspect(id: id) }
    try fm.removeItem(at: origin)
    try fm.moveItem(at: saved, to: origin)

    try fm.removeItem(at: box.page(id))
    rejects(.missing, "a page that is gone") { _ = try box.vault.inspect(id: id) }
    try fm.createSymbolicLink(at: box.page(id), withDestinationURL: target)
    rejects(.unsafe, "read a linked page") { _ = try box.vault.inspect(id: id) }
    rejects(.unsafe, "review a linked page") {
      _ = try box.vault.review(
        id: id, original: String(decoding: raw, as: UTF8.self), action: "lessons", title: "a",
        text: "b", en: true)
    }
    try fm.removeItem(at: box.page(id))
    check(try box.add("Safe") == id, "a deleted candidate can be captured again")

    try fm.removeItem(at: box.url("judgment"))
    try fm.createSymbolicLink(at: box.url("judgment"), withDestinationURL: outside)
    rejects(.unsafe, "approve into a linked folder") { _ = try box.approve(id, "judgment") }
    rejects(.unsafe, "start with a linked folder") { try box.vault.bootstrap(en: true) }
    check(try Data(contentsOf: target) == raw, "the file outside is unchanged")
    check(
      try fm.contentsOfDirectory(atPath: outside.path) == [name], "nothing is written outside")

    let alias = base.appendingPathComponent("alias")
    try fm.createSymbolicLink(at: alias, withDestinationURL: outside)
    for path in [alias.path, alias.path + "/"] {
      rejects(.unsafe, "a linked root") {
        try KnowledgeVault(root: URL(fileURLWithPath: path)).bootstrap(en: true)
      }
    }
    for url in [URL(fileURLWithPath: "/"), URL(string: "https://example.com/vault")!] {
      rejects(.invalid, "root \(url)") { try KnowledgeVault(root: url).bootstrap(en: true) }
    }
  }

  static func failures(_ base: URL) throws {
    let box = try Sandbox(base, "failures")
    func locked(_ path: String, _ body: () throws -> Void) throws {
      try fm.setAttributes([.posixPermissions: 0o500], ofItemAtPath: box.url(path).path)
      defer { try? fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: box.url(path).path) }
      try body()
    }
    try locked("inbox") {
      rejects(.unavailable, "capture without write access") { _ = try box.add("One") }
    }
    check(try box.names(".stillflow/origin").isEmpty, "a failed capture leaves no origin")
    let id = try box.add("One")
    var before = try box.contents()
    for folder in ["lessons", "inbox", ".stillflow/history"] {
      try locked(folder) {
        rejects(.unavailable, "approve without access to \(folder)") {
          _ = try box.approve(id, "lessons", text: "New")
        }
      }
      check(try box.contents() == before, "a failed approval is undone")
    }
    try locked(".stillflow/archive") {
      rejects(.unavailable, "dismiss without access") { _ = try box.approve(id, "dismiss") }
    }
    check(try box.contents() == before, "a failed dismissal is undone")
    let page = try box.approve(id, "lessons")
    before = try box.contents()
    for folder in ["lessons", ".stillflow/history"] {
      try locked(folder) {
        rejects(.unavailable, "edit without access to \(folder)") {
          _ = try box.approve(page, "lessons", text: "New")
        }
      }
      check(try box.contents() == before, "a failed edit is undone")
    }

    let lock = open(box.url(".stillflow/lock").path, O_RDWR)
    check(lock >= 0 && flock(lock, LOCK_EX) == 0, "hold the lock")
    rejects(.busy, "another change is running") { _ = try box.add("Two") }
    check(try box.vault.inspect(id: page)["title"] == "One", "reading does not wait")
    close(lock)
    check(try box.add("Two").hasPrefix("page:inbox/"), "the lock is released")
  }

  static func concurrency(_ base: URL) throws {
    let box = try Sandbox(base, "concurrency", prepared: false)
    let vault = box.vault
    DispatchQueue.concurrentPerform(iterations: 8) { _ in try! vault.bootstrap(en: true) }
    DispatchQueue.concurrentPerform(iterations: 40) { index in
      _ = try! vault.capture(title: "Item \(index % 4)", text: "Text", source: "#1", en: true)
    }
    check(try box.names("inbox").count == 4, "parallel captures save each item once")

    // Another editor saves at any moment of a review. Its version must stay in use.
    var refused = 0
    var spread: UInt32 = 1000
    for round in 0..<300 {
      let start = try box.add("Race \(round)")
      let id = round % 2 == 0 ? start : try box.approve(start, "lessons")
      let seen = try vault.inspect(id: id)["original"]!
      let edit = seen + "\nedit \(round)\n"
      let file = box.page(id)
      // Without a delay the save lands between reading the page and replacing it.
      let delay = round % 4 < 2 ? 0 : UInt32.random(in: 0..<spread)
      let other = Thread {
        usleep(delay)
        try? Data(edit.utf8).write(to: file, options: .atomic)
      }
      other.start()
      let began = ContinuousClock.now
      do {
        _ = try vault.review(
          id: id, original: seen, action: "lessons", title: "Race \(round)", text: "New", en: true)
      } catch KnowledgeVaultError.stale { refused += 1 }
      // Aim the next edits at the time a review takes on this disk.
      let took = (ContinuousClock.now - began) / .microseconds(1)
      spread = UInt32(min(max(took * 1.5, 200), 50_000))
      while !other.isFinished { usleep(50) }
      let name = file.lastPathComponent
      let places = ["inbox/" + name, "lessons/" + name].filter(box.has)
      if try !places.contains(where: { try box.text($0) == edit }) { fatalError("Failed: an outside edit was lost in round \(round)") }
    }
    check(try box.noDrafts(), "no outside edit was lost, \(refused) of 300 reviews refused")
    check((1..<300).contains(refused), "edits landed both before and after a review")
  }
}
