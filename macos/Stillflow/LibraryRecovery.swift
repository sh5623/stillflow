import CryptoKit
import Foundation

// Manual records live in one JSON file. A file this app cannot open is never
// written over: the last healthy copy stays beside it, and a restore keeps the
// original under a new name. Nothing here reads or sends anything elsewhere.
struct LibraryRecovery: Sendable {
  enum Failure: Error, Equatable { case damaged, invalid, stale }
  static let limit = 8 * 1024 * 1024
  let directory: URL
  var file: URL { directory.appendingPathComponent("Library.json") }
  var previous: URL { directory.appendingPathComponent("Library.previous.json") }

  private enum Source {
    case missing
    case unreadable
    case data(Data)
  }
  private func source(_ url: URL) -> Source {
    guard FileManager.default.fileExists(atPath: url.path) else { return .missing }
    guard let data = try? Data(contentsOf: url) else { return .unreadable }
    return .data(data)
  }

  // The page owns the complete record rules. This is the stable part of them:
  // enough to refuse a file the board could never open, without rejecting
  // extra fields or values that a newer page may add.
  static func parsed(_ data: Data) -> [String: Any]? {
    guard data.count <= limit,
      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      number(json["version"]), json["version"] as? Int == 1, let tasks = json["tasks"] as? [Any],
      let locale = json["language"] as? String, ["ko", "en"].contains(locale)
    else { return nil }
    for task in tasks {
      guard let record = task as? [String: Any],
        (record["id"] as? String)?.hasPrefix("sf:") == true,
        record["title"] is String, record["note"] is String, record["answer"] is String,
        number(record["created"]), number(record["updated"])
      else { return nil }
    }
    return json
  }
  private static func number(_ value: Any?) -> Bool {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else {
      return false
    }
    return number.doubleValue.isFinite
  }
  static func language(_ text: String) -> String? {
    guard let json = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
      let locale = json["language"] as? String, ["ko", "en"].contains(locale)
    else { return nil }
    return locale
  }

  // Ties a preview to the exact bytes it showed.
  private static func stamp(_ source: Source) -> String {
    switch source {
    case .missing: return "missing"
    case .unreadable: return "unreadable"
    case .data(let data): return Data(SHA256.hash(data: data)).base64EncodedString()
    }
  }
  private func preserved() -> [String] {
    ((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? [])
      .filter { $0.hasPrefix("Library.damaged-") && $0.hasSuffix(".json") }
  }
  private func vacant(_ now: Date) -> URL {
    let format = DateFormatter()
    format.locale = Locale(identifier: "en_US_POSIX")
    format.timeZone = TimeZone(identifier: "UTC")
    format.dateFormat = "yyyyMMdd'T'HHmmss'Z'"
    let base = "Library.damaged-" + format.string(from: now)
    var name = base + ".json"
    var copy = 1
    while FileManager.default.fileExists(atPath: directory.appendingPathComponent(name).path) {
      copy += 1
      name = base + "-" + String(copy) + ".json"
    }
    return directory.appendingPathComponent(name)
  }

  // nil means nothing has been saved yet. The text comes back as it is, even
  // when it is damaged, so the page can show what is still readable.
  func read() throws -> String? {
    switch source(file) {
    case .missing:
      // A missing file beside an earlier copy is a loss, not a first run.
      guard case .missing = source(previous) else { throw Failure.damaged }
      return nil
    case .unreadable: throw Failure.damaged
    case .data(let data):
      guard let text = String(data: data, encoding: .utf8) else { throw Failure.damaged }
      return text
    }
  }

  @discardableResult
  func store(_ value: String) throws -> [String: Any] {
    let data = Data(value.utf8)
    guard let json = Self.parsed(data) else { throw Failure.invalid }
    switch source(file) {
    case .unreadable: throw Failure.damaged
    case .data(let current):
      guard Self.parsed(current) != nil else { throw Failure.damaged }
      if current == data { return json }
      // A failed copy keeps the earlier one. It must not cost the owner this edit.
      try? current.write(to: previous, options: .atomic)
    case .missing:
      guard case .missing = source(previous) else { throw Failure.damaged }
    }
    try data.write(to: file, options: .atomic)
    return json
  }

  func inspect() -> [String: Any] {
    let current = source(file)
    var result: [String: Any] = [
      "stamp": Self.stamp(current), "preserved": preserved().count,
      "current": NSNull(), "previous": NSNull(), "previousAt": NSNull(),
    ]
    switch current {
    case .missing: result["state"] = "missing"
    case .unreadable: result["state"] = "damaged"
    case .data(let data):
      result["state"] = Self.parsed(data) == nil ? "damaged" : "ok"
      if data.count <= Self.limit, let text = String(data: data, encoding: .utf8) {
        result["current"] = text
      }
    }
    if case .data(let data) = source(previous), data.count <= Self.limit,
      let text = String(data: data, encoding: .utf8)
    {
      result["previous"] = text
      if let saved = try? previous.resourceValues(forKeys: [.contentModificationDateKey])
        .contentModificationDate
      {
        result["previousAt"] = (saved.timeIntervalSince1970 * 1000).rounded()
      }
    }
    return result
  }

  // Only what the owner previewed is written, and only over the file that
  // preview was made from. The original stays under a new name.
  @discardableResult
  func restore(_ value: String, stamp: String, now: Date = .now) throws -> [String: Any] {
    let data = Data(value.utf8)
    guard let json = Self.parsed(data) else { throw Failure.invalid }
    let original = source(file)
    guard stamp == Self.stamp(original) else { throw Failure.stale }
    let files = FileManager.default
    switch original {
    case .missing:
      try data.write(to: file, options: .atomic)
    case .data:
      // Copy first: a crash in between leaves the original in place.
      try files.copyItem(at: file, to: vacant(now))
      try data.write(to: file, options: .atomic)
    case .unreadable:
      let kept = vacant(now)
      try files.moveItem(at: file, to: kept)
      do {
        try data.write(to: file, options: .atomic)
      } catch {
        try? files.moveItem(at: kept, to: file)
        throw error
      }
    }
    return json
  }
}
