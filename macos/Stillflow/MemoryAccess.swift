import CryptoKit
import Foundation

// Only app-managed documents are editable. A selected reference folder is read-only.
struct MemoryAccess: Sendable {
  let root: URL
  var identity: String?
  var readOnly = false
  static let standard = MemoryAccess(
    root: FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(
      ".stillflow/knowledge", isDirectory: true))
  var vault: KnowledgeVault { KnowledgeVault(root: root, identity: identity) }
  func matches(_ path: String?) -> Bool { path == root.path }
  private func verifyDirectory(_ url: URL) throws {
    let v = try url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
    guard v.isDirectory == true, v.isSymbolicLink == false else { throw ContinuityError.invalid }
  }
  private func check() throws {
    try verifyDirectory(root.deletingLastPathComponent())
    try verifyDirectory(root)
  }
  func note(_ id: String) throws -> [String: String] {
    try check()
    let fields = try vault.inspect(id: id)
    guard let original = fields["original"], let text = fields["text"], let title = fields["title"]
    else { throw ContinuityError.invalid }
    return [
      "title": title, "text": text, "source": fields["source"] ?? "",
      "version": Self.version(original),
    ]
  }
  static func version(_ s: String) -> String {
    Data(SHA256.hash(data: Data(s.utf8))).base64EncodedString()
  }
  func handle(_ input: [String: Any], en: Bool) throws -> [String: String] {
    try check()
    let op = input["op"] as? String
    let id = input["id"] as? String ?? ""
    if op == "inspect" { return try note(id) }
    guard !readOnly else { throw ContinuityError.unavailable }
    guard let title = input["title"] as? String, let text = input["text"] as? String else {
      throw ContinuityError.invalid
    }
    if op == "capture" {
      let source = input["source"] as? String ?? ""
      let candidate = try vault.capture(title: title, text: text, source: source, en: en)
      return ["id": candidate]
    }
    guard op == "review", let action = input["action"] as? String,
      let version = input["version"] as? String,
      let original = try vault.inspect(id: id)["original"], version == Self.version(original)
    else { throw ContinuityError.stale }
    let saved = try vault.review(
      id: id, original: original, action: action, title: title, text: text, en: en)
    return ["id": saved]
  }

  // A reference pins one reviewed revision, never a mutable file or the entire folder.
  // No second copy is written to the profile, and edits require fresh consent.
  func pin(id: String, version: String, agent: inout ProjectAgent) throws {
    guard !agent.external, !agent.root.isEmpty, Self.canShare(id) else {
      throw ContinuityError.invalid
    }
    let doc = try note(id)
    guard doc["version"] == version, let text = doc["text"] else { throw ContinuityError.stale }
    var refs = (agent.pins ?? []).filter { $0.id != id }
    guard refs.count < 3, text.count <= 400, text.utf8.count <= 1100 else {
      throw ContinuityError.limit
    }
    refs.append(NoteReference(id: id, version: version))
    agent.pins = refs
  }
  static func canShare(_ id: String) -> Bool {
    ["areas", "loops", "lessons", "judgment"].contains { id.hasPrefix("page:" + $0 + "/sf-") }
  }
  func resolved(_ ref: NoteReference) -> String? {
    guard ref.paused != true, Self.canShare(ref.id), let doc = try? note(ref.id),
      ref.version == doc["version"], let text = doc["text"], text.count <= 400,
      text.utf8.count <= 1100
    else { return nil }
    return text
  }
  func guidelines(_ profile: ProjectAgent) -> [String] {
    guard !profile.external else { return [] }
    return (profile.pins ?? []).prefix(3).compactMap { resolved($0) }
  }
}

extension MemoryAccess {
  static func selected(_ saved: Preferences?) -> MemoryAccess? {
    guard let saved, let path = saved.sources.folder else { return nil }
    return MemoryAccess(root: URL(fileURLWithPath: path, isDirectory: true), readOnly: true)
  }

  static func writable(_ saved: Preferences?, book: ContinuityBook) -> MemoryAccess? {
    guard let saved, let memory = selected(saved), let identity = saved.writeIdentity,
      saved.writeFolder == memory.root.path, saved.sources.folder == saved.writeFolder,
      let verified = try? memory.authorized(book: book), verified.identity == identity
    else { return nil }
    return verified
  }

  func authorized(book: ContinuityBook) throws -> MemoryAccess {
    try check()
    guard book.unreadable == 0, !book.botOwns(root.resolvingSymlinksInPath().path),
      root.path != "/", root.resolvingSymlinksInPath().path != Sources.home.path
    else { throw ContinuityError.invalid }
    return MemoryAccess(root: root, identity: try KnowledgeVault.identity(of: root))
  }

  // Exclusive creation distinguishes a new app-owned folder from an existing
  // collection at the same conventional path. Never adopt on launch.
  func createNew(en: Bool, book: ContinuityBook) throws -> MemoryAccess {
    guard !readOnly, book.unreadable == 0, !book.botOwns(root.resolvingSymlinksInPath().path)
    else { throw ContinuityError.invalid }
    let parent = root.deletingLastPathComponent()
    let fm = FileManager.default
    if !fm.fileExists(atPath: parent.path) {
      try fm.createDirectory(
        at: parent, withIntermediateDirectories: false,
        attributes: [.posixPermissions: 0o700])
    }
    try verifyDirectory(parent)
    guard mkdir(root.path, 0o700) == 0 else { throw ContinuityError.stale }
    let grant = try authorized(book: book)
    try grant.vault.bootstrap(en: en)
    return grant
  }

  // Only create the working directories after explicit confirmation. In particular
  // never add a README, templates or executable configuration to a linked folder.
  func enableInPlace() throws {
    guard !readOnly else { throw ContinuityError.invalid }
    try check()
    guard root.path != "/", root.standardizedFileURL.path != Sources.home.path else {
      throw ContinuityError.invalid
    }
    try vault.bootstrap(en: true, starters: false)
  }
}
