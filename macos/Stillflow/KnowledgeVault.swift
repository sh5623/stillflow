import CryptoKit
import Foundation

enum KnowledgeVaultError: Error {
  case invalid  // The title, text or action is empty or not usable.
  case evidence  // No source was given, so nobody could check the claim later.
  case limit  // A field or a file is too long. Nothing is cut silently.
  case unmanaged  // bootstrap has not prepared this folder, or a part of it is gone.
  case missing  // The page is no longer there.
  case foreign  // The page was not written by this vault.
  case unsafe  // A link or another kind of file is in the way.
  case stale  // The file changed after it was read.
  case duplicate  // The same knowledge is already approved.
  case dismissed  // The same evidence was already reviewed and set aside.
  case busy  // Another change is still running.
  case unavailable  // The disk refused the operation.
}

// Knowledge grows through review: evidence from work becomes a candidate, a person approves it,
// and an approved page can be reused and verified again. Only pages written here are ever changed.
struct KnowledgeVault: Sendable {
  // In UTF-16 units, the same count a web field's maxlength uses.
  static let titleLimit = 200
  static let sourceLimit = 300
  static let textLimit = 20_000
  static let categories = ["areas", "loops", "lessons", "judgment", "evals"]
  private static let inbox = "inbox"
  // Hidden, so the collector never lists it.
  fileprivate static let state = ".stillflow"
  private static let origin = state + "/origin"
  private static let history = state + "/history"
  private static let archive = state + "/archive"

  let root: URL
  let identity: String?
  init(root: URL, identity: String? = nil) {
    self.root = root
    self.identity = identity
  }

  static func identity(of url: URL) throws -> String {
    let files = try VaultFiles(url)
    defer { files.close() }
    return try files.identity()
  }

  /// Adds what is missing. A file that already exists is never opened for writing.
  /// Without starters, a folder someone already uses gets no guide, templates or settings, and
  /// it has to exist: recreating one that was moved away would split the knowledge in two.
  func bootstrap(en: Bool, starters: Bool = true) throws {
    let files = try VaultFiles(root, creating: starters && identity == nil, expected: identity)
    defer { files.close() }
    let hidden = [Self.state, Self.origin, Self.history, Self.archive]
    let visible = Self.categories + [Self.inbox] + (starters ? ["kit", "tools"] : [])
    // Look first, so a folder that cannot be used is left without half a structure in it.
    guard files.replacesSafely else { throw KnowledgeVaultError.unavailable }
    for folder in [Self.state] + visible {
      let kind = try files.kind(folder)
      guard kind == nil || kind == S_IFDIR else { throw KnowledgeVaultError.unsafe }
    }
    try files.make(Self.state)
    try files.lock()
    for folder in hidden + visible { try files.make(folder) }
    // Backups and drafts stay out of a repository that this folder may belong to.
    let ignore = [(Self.state + "/.gitignore", "*\n")]
    for (path, text) in ignore + (starters ? VaultStarter.files(en: en) : [])
    where try files.kind(path) == nil {
      try files.write(Data(text.utf8), to: path)
    }
  }

  /// Returns the page of a new candidate, or the page that already holds the same evidence.
  func capture(title: String, text: String, source: String, en: Bool) throws -> String {
    let source = Self.line(source)
    guard !source.isEmpty else { throw KnowledgeVaultError.evidence }
    guard source.utf16.count <= Self.sourceLimit else { throw KnowledgeVaultError.limit }
    let content = try Self.content(title: title, text: text)
    let page = VaultPage(title: content.title, text: content.text, source: source)
    let key = page.key
    let path = "\(Self.inbox)/\(key).md"
    let origin = Self.origin(key)

    let files = try VaultFiles(root, expected: identity)
    defer { files.close() }
    try files.lock()
    // The name comes from the evidence as first captured, so later edits do not hide a repeat.
    let fresh = try !files.exists(origin)
    if fresh { try files.write(Data((page.fingerprint + "\n").utf8), to: origin) }
    for folder in Self.categories + [Self.inbox] {
      let path = "\(folder)/\(key).md"
      if try files.exists(path) { return "page:" + path }
    }
    if try files.exists("\(Self.archive)/\(key).md") { throw KnowledgeVaultError.dismissed }
    do {
      try files.write(page.data(en: en), to: path)
    } catch {
      if fresh { files.remove(origin) }
      throw error
    }
    return "page:" + path
  }

  /// `original` is the whole file as the reviewer saw it. An approved page keeps its file name.
  func review(
    id: String, original: String, action: String, title: String, text: String, en: Bool
  ) throws -> String {
    let (folder, key) = try Self.locate(id)
    let dismissing = action == "dismiss" && folder == Self.inbox
    guard dismissing || Self.categories.contains(action) else { throw KnowledgeVaultError.invalid }
    let content = dismissing ? nil : try Self.content(title: title, text: text)

    let files = try VaultFiles(root, expected: identity)
    defer { files.close() }
    try files.lock()
    guard try files.exists(Self.origin(key)) else { throw KnowledgeVaultError.foreign }
    let from = "\(folder)/\(key).md"
    let current = try files.read(from)
    // Compare bytes: two strings can be equal while the files are not.
    guard current == Data(original.utf8) else { throw KnowledgeVaultError.stale }
    guard var page = VaultPage(current) else { throw KnowledgeVaultError.foreign }
    let moment = Date.now.ISO8601Format(.init(includingFractionalSeconds: true))
      .filter { $0 != ":" && $0 != "-" }
    let backup = "\(Self.history)/\(key).\(moment).\(UUID().uuidString.prefix(8)).md"

    guard let content else {
      let shelf = "\(Self.archive)/\(key).md"
      try files.retire(from, expecting: current, to: try files.exists(shelf) ? backup : shelf)
      return ""
    }
    if content.title != page.title || content.text != page.text { page.updated = VaultPage.now }
    page.title = content.title
    page.text = content.text
    page.verified = VaultPage.now

    let to = "\(action)/\(key).md"
    if to == from {
      try files.replace(from, expecting: current, with: page.data(en: en), backup: backup)
      return "page:" + to
    }
    // An interrupted move leaves both copies. The same choice again completes it.
    var resuming = false
    for other in Self.categories where other != folder {
      let path = "\(other)/\(key).md"
      guard try files.exists(path) else { continue }
      guard path == to, let held = VaultPage(try files.read(path)),
        held.fingerprint == page.fingerprint
      else { throw KnowledgeVaultError.duplicate }
      resuming = true
    }
    if folder == Self.inbox && !resuming {
      for other in Self.categories {
        for name in try files.names(in: other)
        where name.hasPrefix("sf-") && name.hasSuffix(".md") {
          guard let data = try? files.read("\(other)/\(name)"), let held = VaultPage(data)
          else { continue }
          guard held.title != page.title || held.text != page.text
          else { throw KnowledgeVaultError.duplicate }
        }
      }
    }
    if !resuming { try files.write(page.data(en: en), to: to) }
    do {
      try files.retire(from, expecting: current, to: backup)
    } catch {
      if !resuming { files.remove(to) }
      throw error
    }
    return "page:" + to
  }

  /// `original` is the exact file, to hand back to `review` or to notice a later change.
  func inspect(id: String) throws -> [String: String] {
    let (folder, key) = try Self.locate(id)
    let files = try VaultFiles(root, expected: identity)
    defer { files.close() }
    guard try files.exists(Self.origin(key)) else { throw KnowledgeVaultError.foreign }
    let data = try files.read("\(folder)/\(key).md")
    guard let page = VaultPage(data), let original = String(data: data, encoding: .utf8)
    else { throw KnowledgeVaultError.foreign }
    return [
      "title": page.title, "text": page.text, "source": page.source, "original": original,
    ]
  }

  // Written once at capture. A page without it only looks like one of ours.
  private static func origin(_ key: String) -> String { "\(origin)/\(key).sha256" }
  // Only "page:<folder>/sf-<UUID>.md" is accepted, so an ID can never name another path.
  private static func locate(
    _ id: String
  ) throws(KnowledgeVaultError) -> (folder: String, key: String) {
    let parts = id.components(separatedBy: "/")
    guard parts.count == 2, parts[0].hasPrefix("page:"), parts[1].hasPrefix("sf-"),
      parts[1].hasSuffix(".md")
    else { throw .foreign }
    let folder = String(parts[0].dropFirst(5))
    let key = String(parts[1].dropLast(3))
    let uuid = String(key.dropFirst(3))
    guard folder == inbox || categories.contains(folder), UUID(uuidString: uuid)?.uuidString == uuid
    else { throw .foreign }
    return (folder, key)
  }
  private static func line(_ value: String) -> String {
    // Only true control characters: joiners inside emoji and some scripts have to stay.
    var plain = String.UnicodeScalarView()
    for scalar in value.unicodeScalars {
      plain.append(scalar.properties.generalCategory == .control ? " " : scalar)
    }
    return String(plain).split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }
  private static func content(
    title: String, text: String
  ) throws(KnowledgeVaultError) -> (title: String, text: String) {
    let title = line(title)
    let text = VaultPage.plain(text).trimmingCharacters(in: .newlines)
    guard !title.isEmpty, !text.contains("\0"),
      !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    else { throw .invalid }
    guard title.utf16.count <= titleLimit, text.utf16.count <= textLimit else { throw .limit }
    return (title, text)
  }
}

// One Markdown page: a short header the collector reads, the title, the evidence, the text.
private struct VaultPage {
  static var now: String { Date.now.ISO8601Format() }
  static func plain(_ text: String) -> String {
    text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
  }
  // The collector links a candidate to its job through the Korean label.
  private static let labels = (ko: "- 작업: ", en: "- Work: ")
  private static let marker = "stillflow: 1"

  var title: String
  var text: String
  var source: String
  var captured = now
  var updated = now
  var verified: String?
  // Header lines added in another editor.
  private var extra: [String] = []

  init(title: String, text: String, source: String) {
    self.title = title
    self.text = text
    self.source = source
  }
  init?(_ data: Data) {
    guard let raw = String(data: data, encoding: .utf8) else { return nil }
    var lines = Self.plain(raw).components(separatedBy: "\n")[...]
    guard lines.popFirst() == "---", let end = lines.firstIndex(of: "---") else { return nil }
    var known: [String: String] = [:]
    var marked = false
    for line in lines[..<end] {
      if line == Self.marker {
        marked = true
      } else if let key = ["captured_at", "updated", "verified_at"].first(where: {
        line.hasPrefix($0 + ":")
      }) {
        known[key] = line.dropFirst(key.count + 1).trimmingCharacters(in: .whitespaces)
      } else {
        extra.append(line)
      }
    }
    guard marked, let captured = known["captured_at"], let updated = known["updated"]
    else { return nil }
    lines = lines[(end + 1)...].drop(while: \.isEmpty)
    guard let heading = lines.popFirst(), heading.hasPrefix("# ") else { return nil }
    lines = lines.drop(while: \.isEmpty)
    guard let work = lines.popFirst(),
      let label = [Self.labels.ko, Self.labels.en].first(where: work.hasPrefix)
    else { return nil }
    title = String(heading.dropFirst(2))
    source = String(work.dropFirst(label.count))
    text = lines.joined(separator: "\n").trimmingCharacters(in: .newlines)
    self.captured = captured
    self.updated = updated
    verified = known["verified_at"]
  }

  func data(en: Bool) -> Data {
    var lines = ["---", Self.marker, "captured_at: " + captured, "updated: " + updated]
    if let verified { lines.append("verified_at: " + verified) }
    lines += extra + ["---", "", "# " + title, ""]
    lines += [(en ? Self.labels.en : Self.labels.ko) + source, "", text, ""]
    return Data(lines.joined(separator: "\n").utf8)
  }
  // Without dates or labels, and the same for composed and decomposed Hangul. None of the parts
  // can contain the separator.
  private var digest: [UInt8] {
    let parts = [title, source, text].joined(separator: "\0").precomposedStringWithCanonicalMapping
    return Array(SHA256.hash(data: Data(parts.utf8)))
  }
  var fingerprint: String { digest.map { String(format: "%02x", $0) }.joined() }
  var key: String {
    var bytes = digest
    // Marks a UUID with custom content, version 8.
    bytes[6] = bytes[6] & 0x0f | 0x80
    bytes[8] = bytes[8] & 0x3f | 0x80
    return "sf-" + NSUUID(uuidBytes: bytes).uuidString
  }
}

// Files below one root, for one operation. Each folder is opened from its parent and stays open,
// so a link that appears at any level is refused instead of followed.
private final class VaultFiles {
  typealias Failure = KnowledgeVaultError
  private static let sizeLimit = 1_000_000
  private let root: Int32
  private let path: String
  private var folders: [String: Int32] = [:]
  private var held: Int32 = -1

  init(_ url: URL, creating: Bool = false, expected: String? = nil) throws(Failure) {
    path = url.path
    guard url.isFileURL, path.hasPrefix("/"), path != "/" else { throw .invalid }
    if creating {
      // If this fails, opening the folder below tells why.
      try? FileManager.default.createDirectory(
        atPath: path, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    }
    root = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
    guard root >= 0 else {
      let code = errno
      throw code == ENOENT ? (creating ? .unavailable : .unmanaged) : Self.failure(code)
    }
    if let expected, (try? identity()) != expected {
      Darwin.close(root)
      throw .stale
    }
  }
  // Compare the opened directory, including after a confirmation sheet or
  // filesystem change. Subsequent operations are relative to this descriptor.
  func identity() throws -> String {
    var info = stat()
    guard fstat(root, &info) == 0 else { throw Failure.unavailable }
    return
      "\(info.st_dev):\(info.st_ino):\(info.st_birthtimespec.tv_sec):\(info.st_birthtimespec.tv_nsec)"
  }
  func close() {
    for fd in folders.values { Darwin.close(fd) }
    if held >= 0 { Darwin.close(held) }
    Darwin.close(root)
  }
  /// Some external and network volumes cannot swap files or refuse to overwrite one.
  var replacesSafely: Bool {
    let values = try? URL(fileURLWithPath: path, isDirectory: true).resourceValues(
      forKeys: [.volumeSupportsExclusiveRenamingKey, .volumeSupportsSwapRenamingKey])
    return values?.volumeSupportsExclusiveRenaming == true
      && values?.volumeSupportsSwapRenaming == true
  }
  // Two app windows, or a capture during a review, wait for each other briefly.
  func lock() throws(Failure) {
    let state = try folder(KnowledgeVault.state)
    // Create and open apart: macOS can answer ENOENT when several callers create one file at once
    // without O_EXCL.
    held = openat(state, "lock", O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC, 0o600)
    if held < 0 { held = openat(state, "lock", O_RDWR | O_NOFOLLOW | O_CLOEXEC) }
    guard held >= 0 else { throw Self.failure(errno) }
    for _ in 0..<200 {
      if flock(held, LOCK_EX | LOCK_NB) == 0 { return }
      usleep(10_000)
    }
    throw .busy
  }

  private static func failure(_ code: Int32) -> Failure {
    switch code {
    case ENOENT: .missing
    case EEXIST: .duplicate
    case ELOOP, ENOTDIR, EISDIR: .unsafe
    default: .unavailable
    }
  }
  private func folder(_ path: String) throws(Failure) -> Int32 {
    if path.isEmpty { return root }
    if let fd = folders[path] { return fd }
    let (parent, name) = try place(path)
    let fd = openat(parent, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
    guard fd >= 0 else {
      let code = errno
      throw code == ENOENT ? .unmanaged : Self.failure(code)
    }
    folders[path] = fd
    return fd
  }
  private func place(_ path: String) throws(Failure) -> (Int32, String) {
    guard let slash = path.lastIndex(of: "/") else { return (root, path) }
    return (try folder(String(path[..<slash])), String(path[path.index(after: slash)...]))
  }

  func kind(_ path: String) throws(Failure) -> mode_t? {
    let (parent, name) = try place(path)
    var info = stat()
    if fstatat(parent, name, &info, AT_SYMLINK_NOFOLLOW) == 0 { return info.st_mode & S_IFMT }
    let code = errno
    guard code == ENOENT else { throw Self.failure(code) }
    return nil
  }
  func exists(_ path: String) throws(Failure) -> Bool {
    guard let kind = try kind(path) else { return false }
    guard kind == S_IFREG else { throw .unsafe }
    return true
  }
  func names(in path: String) throws(Failure) -> [String] {
    _ = try folder(path)
    guard let names = try? FileManager.default.contentsOfDirectory(atPath: self.path + "/" + path)
    else { throw .unavailable }
    return names.sorted()
  }
  func read(_ path: String) throws(Failure) -> Data {
    let (parent, name) = try place(path)
    let fd = openat(parent, name, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
    guard fd >= 0 else { throw Self.failure(errno) }
    defer { Darwin.close(fd) }
    var info = stat()
    guard fstat(fd, &info) == 0 else { throw .unavailable }
    guard info.st_mode & S_IFMT == S_IFREG else { throw .unsafe }
    guard info.st_size <= Self.sizeLimit else { throw .limit }
    do {
      return try FileHandle(fileDescriptor: fd, closeOnDealloc: false).readToEnd() ?? Data()
    } catch { throw .unavailable }
  }

  func make(_ path: String) throws(Failure) {
    let (parent, name) = try place(path)
    if mkdirat(parent, name, 0o700) != 0 {
      let code = errno
      guard code == EEXIST else { throw Self.failure(code) }
    }
    _ = try folder(path)
  }
  /// Creates a complete file or nothing. An existing file is never replaced.
  func write(_ data: Data, to path: String) throws(Failure) {
    let draft = try stage(data)
    do { try move(draft, to: path) } catch {
      remove(draft)
      throw error
    }
  }
  /// Exchanges the two files in one step, so an edit saved a moment ago is never overwritten.
  func replace(
    _ path: String, expecting current: Data, with data: Data, backup: String
  ) throws(Failure) {
    let draft = try stage(data)
    do { try move(draft, to: path, RENAME_SWAP) } catch {
      remove(draft)
      throw error
    }
    // The draft name now holds the previous version.
    do throws(Failure) {
      guard try read(draft) == current else { throw .stale }
      try move(draft, to: backup)
    } catch {
      // Keep the draft if it could not be swapped back: it is the only copy of that version.
      if (try? move(draft, to: path, RENAME_SWAP)) != nil { remove(draft) }
      throw error
    }
  }
  /// Moves a page out of use. A version nobody reviewed goes back where it was.
  func retire(_ path: String, expecting current: Data, to backup: String) throws(Failure) {
    try move(path, to: backup)
    guard (try? read(backup)) == current else {
      try? move(backup, to: path)
      throw .stale
    }
  }
  func remove(_ path: String) {
    if let (parent, name) = try? place(path) { unlinkat(parent, name, 0) }
  }
  private func move(
    _ from: String, to: String, _ mode: Int32 = RENAME_EXCL
  ) throws(Failure) {
    let (source, old) = try place(from)
    let (target, new) = try place(to)
    guard renameatx_np(source, old, target, new, UInt32(mode)) == 0
    else { throw Self.failure(errno) }
  }
  private func stage(_ data: Data) throws(Failure) -> String {
    let path = KnowledgeVault.state + "/draft-" + UUID().uuidString
    let (parent, name) = try place(path)
    let fd = openat(parent, name, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0o600)
    guard fd >= 0 else { throw Self.failure(errno) }
    let saved =
      (try? FileHandle(fileDescriptor: fd, closeOnDealloc: false).write(contentsOf: data)) != nil
      && fsync(fd) == 0
    guard Darwin.close(fd) == 0, saved else {
      remove(path)
      throw .unavailable
    }
    return path
  }
}

// What a new vault starts with. The folders in use stay empty: an example is not knowledge.
private enum VaultStarter {
  static func files(en: Bool) -> [(String, String)] {
    [
      ("README.md", en ? guide.en : guide.ko),
      ("tools/config.json", "{\n  \"projects\": {}\n}\n"),
    ]
      + templates.map { template in
        let title = en ? "# Template: \(template.en)" : "# 템플릿: \(template.ko)"
        let parts = template.parts.map { part in
          en ? "## \(part.en)\n\nExample: \(part.enNote)" : "## \(part.ko)\n\n예: \(part.koNote)"
        }
        return ("kit/\(template.file).md", ([title] + parts).joined(separator: "\n\n") + "\n")
      }
  }

  private typealias Part = (ko: String, koNote: String, en: String, enNote: String)
  private static let templates: [(file: String, ko: String, en: String, parts: [Part])] = [
    (
      "area", "업무 지도", "Area map",
      [
        (
          "목적과 범위", "주간 보고서를 만든다. 원본 데이터 수정은 포함하지 않는다.",
          "Purpose and scope",
          "Produce the weekly report. Changing the source data is out of scope."
        ),
        (
          "먼저 볼 곳", "입력 폴더, 집계 스크립트, 최근 보고서",
          "Where to look first", "The input folder, the summary script and the latest report."
        ),
        (
          "주의할 점", "월말에는 데이터가 하루 늦게 들어온다.",
          "What to watch for", "Data arrives one day late at the end of the month."
        ),
      ]
    ),
    (
      "loop", "반복 절차", "Repeatable procedure",
      [
        (
          "시작 조건", "검토할 변경이 준비되었다.",
          "Start when", "A change is ready for review."
        ),
        (
          "순서", "변경을 읽는다. 테스트를 실행한다. 남은 위험을 적는다.",
          "Steps", "Read the change. Run the tests. Write down the remaining risk."
        ),
        (
          "완료 확인", "테스트 결과와 확인하지 못한 항목이 함께 남아 있다.",
          "Done when", "The test result and anything left unchecked are both recorded."
        ),
      ]
    ),
    (
      "lesson", "교훈", "Lesson",
      [
        (
          "확인한 사실", "명령이 오류 없이 끝나도 결과 파일이 비어 있을 수 있다.",
          "What was confirmed",
          "A command can finish without an error and still write an empty file."
        ),
        (
          "근거", "종료 코드는 0이었고 결과 파일은 0바이트였다.",
          "Evidence", "The exit code was 0 and the output file was 0 bytes."
        ),
        (
          "적용할 때와 아닐 때", "파일을 만드는 작업에 적용한다. 조회만 하는 작업은 제외한다.",
          "When it applies", "Use it for work that writes files, not for work that only reads."
        ),
        (
          "다시 확인할 조건", "도구 버전이 바뀌었거나 다른 결과가 나왔다.",
          "Check again when", "The tool version changes or a different result appears."
        ),
      ]
    ),
    (
      "judgment", "판단 기준", "Judgment",
      [
        (
          "기준", "되돌리기 어려운 변경은 실행 전에 확인을 받는다.",
          "Criterion", "Ask before making a change that is hard to undo."
        ),
        (
          "이유", "확인에 드는 시간이 복구에 드는 시간보다 짧다.",
          "Reason", "Asking takes less time than recovering."
        ),
        (
          "예외", "테스트용 임시 데이터는 바로 지울 수 있다.",
          "Exceptions", "Temporary test data can be removed right away."
        ),
      ]
    ),
    (
      "eval", "평가", "Evaluation",
      [
        (
          "확인할 질문", "승인한 절차를 따르면 빠뜨리는 항목이 줄어드는가?",
          "Question", "Does following the approved procedure reduce missed items?"
        ),
        (
          "방법과 통과 기준", "같은 유형의 업무 다섯 건에서 누락이 없으면 통과한다.",
          "Method and pass condition", "Five tasks of the same type with nothing missed."
        ),
        (
          "결과", "아직 실행하지 않았다.",
          "Result", "Not run yet."
        ),
      ]
    ),
  ]

  private static let guide = (
    ko: """
    # 지식 안내

    Stillflow가 관리하는 폴더입니다. 문서는 이 Mac에 암호화하지 않은 마크다운으로 저장합니다. 비밀번호, 토큰, 개인정보는 적지 마세요.

    ## 지식이 쌓이는 순서

    1. 업무에서 확인한 내용을 근거와 함께 후보로 담습니다.
    2. 후보를 고쳐서 승인하거나 보관합니다. 승인하지 않은 후보는 기준이 아닙니다.
    3. 승인한 문서를 다음 업무에서 참고합니다.
    4. 실제와 어긋나면 문서를 고치고 다시 확인합니다.

    ## 폴더

    - `inbox`: 검토 전 후보
    - `areas`: 업무 지도
    - `loops`: 반복 절차
    - `lessons`: 근거가 있는 교훈
    - `judgment`: 판단 기준
    - `evals`: 지식이 실제로 도움이 되는지 확인한 평가
    - `kit`: 예시 템플릿. 자동으로 적용하지 않습니다.
    - `tools`: 프로젝트와 업무 지도를 잇는 설정

    ## 수정과 복구

    앱은 직접 만든 `sf-` 문서만 고칩니다. 다른 파일은 바꾸지 않습니다. 이전 버전은 숨김 폴더 `.stillflow/history`에, 보관한 후보는 `.stillflow/archive`에 남습니다.

    """,
    en: """
    # Knowledge guide

    Stillflow manages this folder. Pages are stored on this Mac as unencrypted Markdown. Keep passwords, tokens and personal details out of them.

    ## How knowledge grows

    1. Save something confirmed at work as a candidate, together with its evidence.
    2. Edit and approve the candidate, or set it aside. A candidate is not a guideline until it is approved.
    3. Use the approved page in later work.
    4. When it no longer matches what happens, correct it and verify it again.

    ## Folders

    - `inbox`: candidates waiting for review
    - `areas`: maps of ongoing work
    - `loops`: repeatable procedures
    - `lessons`: lessons with evidence
    - `judgment`: criteria for decisions
    - `evals`: checks of whether the knowledge helps
    - `kit`: example templates, never applied automatically
    - `tools`: settings that connect projects to area maps

    ## Changes and recovery

    The app edits only the `sf-` pages it created and leaves other files alone. Previous versions stay in the hidden folder `.stillflow/history`, and dismissed candidates in `.stillflow/archive`.

    """
  )
}
