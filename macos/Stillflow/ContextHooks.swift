import Foundation

// Hooks are opt-in, per provider and project. The single global registration
// only dispatches to explicitly enrolled canonical roots.
struct ContextHooks {
  let store: ContinuityStore
  let home: URL
  let source: URL
  var helper: URL { store.directory.appendingPathComponent("StillflowContext") }

  func location(_ provider: String) -> URL {
    if provider == "codex", home == Sources.home,
      let dir = ProcessInfo.processInfo.environment["CODEX_HOME"], dir.hasPrefix("/")
    {
      return URL(fileURLWithPath: dir, isDirectory: true).appendingPathComponent("hooks.json")
    }
    if provider == "claude", home == Sources.home,
      let dir = ProcessInfo.processInfo.environment["CLAUDE_CONFIG_DIR"], dir.hasPrefix("/")
    {
      return URL(fileURLWithPath: dir, isDirectory: true).appendingPathComponent("settings.json")
    }
    return home.appendingPathComponent(
      provider == "claude" ? ".claude/settings.json" : ".codex/hooks.json")
  }
  private func command(_ provider: String) -> String {
    let path = helper.path.replacingOccurrences(of: "'", with: "'\\''")
    return "'" + path + "' " + provider
  }
  private func read(_ path: URL) throws -> Data? {
    let fm = FileManager.default
    if let props = try? fm.attributesOfItem(atPath: path.path) {
      guard props[.type] as? FileAttributeType == .typeRegular,
        (props[.size] as? Int ?? 0) < 4_000_000
      else { throw ContinuityError.invalid }
      return try Data(contentsOf: path)
    }
    return nil
  }
  private func isOurs(_ action: [String: Any], _ provider: String) -> Bool {
    action["type"] as? String == "command" && action["command"] as? String == command(provider)
  }
  func installed(_ provider: String) -> Bool {
    guard FileManager.default.isExecutableFile(atPath: helper.path),
      let bytes = try? read(location(provider)),
      let root = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
      let hooks = root["hooks"] as? [String: Any],
      let list = hooks["SessionStart"] as? [[String: Any]]
    else { return false }
    return list.contains {
      ($0["hooks"] as? [[String: Any]])?.contains(where: { isOurs($0, provider) }) == true
    }
  }

  func updateInstalledHelper() throws {
    guard ProjectAgent.targets.contains(where: { installed($0) }) else { return }
    try storeHelper()
  }
  private func storeHelper() throws {
    let bytes = try Data(contentsOf: source)
    try bytes.write(to: helper, options: .atomic)
    try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: helper.path)
  }
  func register(_ provider: String, add: Bool) throws {
    guard ProjectAgent.targets.contains(provider) else { throw ContinuityError.invalid }
    let file = location(provider)
    let parent = file.deletingLastPathComponent()
    let fm = FileManager.default
    let before = try read(file)
    if before == nil && !add { return }
    var json: [String: Any] = [:]
    if let before {
      guard let obj = try JSONSerialization.jsonObject(with: before) as? [String: Any] else {
        throw ContinuityError.invalid
      }
      json = obj
    }
    guard var hooks = (json["hooks"] ?? [:]) as? [String: Any],
      let list = (hooks["SessionStart"] ?? []) as? [[String: Any]]
    else { throw ContinuityError.invalid }
    var kept: [[String: Any]] = []
    for var group in list {
      guard let actions = group["hooks"] as? [[String: Any]] else { throw ContinuityError.invalid }
      let other = actions.filter { !isOurs($0, provider) }
      if actions.count == other.count {
        kept.append(group)
      } else if !other.isEmpty {
        group["hooks"] = other
        kept.append(group)
      }
    }
    if add {
      kept.append(["hooks": [["type": "command", "command": command(provider), "timeout": 5]]])
      try storeHelper()
    }
    if kept.isEmpty {
      hooks.removeValue(forKey: "SessionStart")
    } else {
      hooks["SessionStart"] = kept
    }
    json["hooks"] = hooks
    let output = try JSONSerialization.data(
      withJSONObject: json, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
    try fm.createDirectory(
      at: parent, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    guard (try parent.resourceValues(forKeys: [.isSymbolicLinkKey])).isSymbolicLink == false,
      try read(file) == before
    else { throw ContinuityError.stale }
    if let before {
      let backup = file.appendingPathExtension("stillflow-backup")
      if fm.fileExists(atPath: backup.path) {
        guard (try backup.resourceValues(forKeys: [.isSymbolicLinkKey])).isSymbolicLink == false
        else { throw ContinuityError.invalid }
      }
      try before.write(to: backup, options: .atomic)
      try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: backup.path)
    }
    guard try read(file) == before else { throw ContinuityError.stale }
    try output.write(to: file, options: .atomic)
    try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
  }
}
