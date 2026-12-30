import Foundation
import SQLite3

// The allowlist is also the entire storage schema. A live row, its questions
// and the collector's private cursors never go to SQLite.
struct TaskRecord: Sendable, Equatable {
  let id: String
  let provider: Provider
  let title: String
  let project: String
  let client: String
  let started: Int
  let updated: Int
  let state: String

  init?(_ row: Frame.Row) {
    guard row["appOnly"] as? Bool != true,
      let sources = row["sources"] as? [String], sources.count == 1,
      let source = Provider(rawValue: sources[0]),
      let key = row["id"] as? String, key.hasPrefix(source.rawValue + ":"),
      key.dropFirst(source.rawValue.count + 1).range(
        of: #"\A[A-Za-z0-9_-]{1,128}\z"#, options: .regularExpression) != nil,
      let updated = row["updated"] as? Int, updated > 0,
      let status = row["state"] as? String
    else { return nil }
    // The collector supplies short task labels and a project basename. Drop
    // malformed labels in full rather than retaining part of a path or message.
    func label(_ value: Any?) -> String {
      guard let text = value as? String, text.unicodeScalars.count <= 60,
        text.rangeOfCharacter(from: .controlCharacters) == nil,
        !text.contains("/"), !text.contains("\\")
      else { return "" }
      return text
    }
    id = key
    provider = source
    project = label(row["project"])
    let task = label(row["title"])
    title = task.isEmpty ? project : task
    let kind = row["client"] as? String ?? ""
    client = ["terminal", "hosted", source.rawValue + "-app"].contains(kind) ? kind : ""
    started = max(0, row["started"] as? Int ?? 0)
    self.updated = updated
    // Only a terminal signal can establish completion. Disappearing from
    // the live window does not imply success, failure or a pending question.
    state = status == "done" || status == "issue" ? status : "past"
  }

  var object: Frame.Row {
    var row: Frame.Row = [
      "id": id, "sources": [provider.rawValue], "title": title, "project": project,
      "updated": updated, "state": state,
    ]
    row["started"] = started > 0 ? started as Any : NSNull()
    if !client.isEmpty { row["client"] = client }
    return row
  }

  func sameActiveTask(as old: TaskRecord?) -> Bool {
    guard let old, state == "past", old.state == "past" else { return false }
    return id == old.id && title == old.title && project == old.project
      && client == old.client && started == old.started
  }
}

actor TaskHistory {
  private let file: URL
  private var recent: [String: TaskRecord] = [:]
  private var revision = 0
  private var failed = false
  // A visible live row overlays its archive entry. Keep its timestamp on disk
  // but coalesce timestamp-only refreshes until it leaves the live window.
  private var pending = Set<String>()

  init(directory: URL) {
    file = directory.appendingPathComponent("History.sqlite3")
  }

  func merge(_ summaries: [TaskRecord]) -> Int {
    let current = Dictionary(
      summaries.map { ($0.id, $0) },
      uniquingKeysWith: {
        $0.updated > $1.updated ? $0 : $1
      })
    let changed = current.values.filter { $0 != recent[$0.id] }
    var refresh = failed || pending.contains { current[$0] == nil }
    do {
      if !changed.isEmpty || failed {
        let store = try HistoryStore(file)
        for item in try store.upsert(changed) {
          if item.sameActiveTask(as: recent[item.id]) {
            pending.insert(item.id)
          } else {
            refresh = true
          }
        }
      }
      recent = current
      failed = false
      if refresh {
        revision += 1
        pending.removeAll()
      }
    } catch {
      if !failed { revision += 1 }
      failed = true
    }
    return revision
  }

  func rows(_ selected: [Provider]) throws -> [TaskRecord] {
    guard !selected.isEmpty else { return [] }
    guard !failed else { throw SourceError.unavailable }
    do {
      return try HistoryStore(file).read(selected)
    } catch {
      failed = true
      throw error
    }
  }
}

// An actor serializes access. Keep a connection only during a changed batch
// or an explicit history request. No history scan runs in the polling loop.
private final class HistoryStore {
  private let db: OpaquePointer

  init(_ file: URL) throws {
    // InstanceLock has already created the private application directory.
    let fd = open(file.path, O_RDWR | O_CREAT | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK, 0o600)
    guard fd >= 0 else { throw SourceError.unavailable }
    defer { close(fd) }
    var info = stat()
    guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG, info.st_nlink == 1,
      info.st_uid == geteuid(), info.st_mode & 0o077 == 0
    else { throw SourceError.unavailable }
    var connection: OpaquePointer?
    // Resolve system directory aliases (such as /var) via the validated
    // descriptor. Keep SQLite's own symlink checks enabled on every component.
    var physical = [CChar](repeating: 0, count: Int(MAXPATHLEN))
    guard fcntl(fd, F_GETPATH, &physical) == 0 else { throw SourceError.unavailable }
    let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOFOLLOW
    guard sqlite3_open_v2(physical, &connection, flags, nil) == SQLITE_OK, let connection else {
      sqlite3_close(connection)
      throw SourceError.unavailable
    }
    db = connection
    sqlite3_busy_timeout(db, 250)
    try execute(
      """
      PRAGMA trusted_schema=OFF;
      CREATE TABLE IF NOT EXISTS sessions(
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, title TEXT NOT NULL,
        project TEXT NOT NULL, client TEXT NOT NULL, started INTEGER NOT NULL,
        updated INTEGER NOT NULL, state TEXT NOT NULL
      ) WITHOUT ROWID;
      """)
  }

  deinit { sqlite3_close(db) }

  private func execute(_ sql: String) throws {
    guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw SourceError.unavailable }
  }

  private func prepare(_ sql: String) throws -> OpaquePointer {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let statement else {
      throw SourceError.unavailable
    }
    return statement
  }

  private func bind(_ statement: OpaquePointer, _ index: Int32, _ value: String) throws {
    let copy = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    guard sqlite3_bind_text(statement, index, value, -1, copy) == SQLITE_OK else {
      throw SourceError.unavailable
    }
  }

  func upsert(_ records: [TaskRecord]) throws -> [TaskRecord] {
    let write = try prepare(
      """
      INSERT INTO sessions (id,provider,title,project,client,started,updated,state)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, project=excluded.project,
        client=excluded.client, started=excluded.started, updated=excluded.updated, state=excluded.state
      WHERE excluded.updated > sessions.updated OR
        (excluded.updated = sessions.updated AND
          (excluded.title,excluded.project,excluded.client,excluded.started,excluded.state) !=
          (sessions.title,sessions.project,sessions.client,sessions.started,sessions.state))
      """)
    defer { sqlite3_finalize(write) }
    try execute("BEGIN IMMEDIATE")
    var changed: [TaskRecord] = []
    for record in records {
      sqlite3_reset(write)
      try bind(write, 1, record.id)
      try bind(write, 2, record.provider.rawValue)
      try bind(write, 3, record.title)
      try bind(write, 4, record.project)
      try bind(write, 5, record.client)
      try bind(write, 8, record.state)
      guard sqlite3_bind_int64(write, 6, Int64(record.started)) == SQLITE_OK,
        sqlite3_bind_int64(write, 7, Int64(record.updated)) == SQLITE_OK,
        sqlite3_step(write) == SQLITE_DONE
      else { throw SourceError.unavailable }
      if sqlite3_changes(db) > 0 { changed.append(record) }
    }
    // Any error closes this short-lived connection, rolling the batch back.
    try execute("COMMIT")
    return changed
  }

  func read(_ selected: [Provider]) throws -> [TaskRecord] {
    let keys = Array(repeating: "?", count: selected.count).joined(separator: ",")
    let query = try prepare(
      """
      SELECT id,provider,title,project,client,started,updated,state
      FROM sessions WHERE provider IN (\(keys)) ORDER BY updated DESC,id
      """)
    defer { sqlite3_finalize(query) }
    for (index, provider) in selected.enumerated() {
      try bind(query, Int32(index + 1), provider.rawValue)
    }
    var rows = [TaskRecord]()
    func text(_ index: Int32) throws -> String {
      guard let bytes = sqlite3_column_text(query, index) else { throw SourceError.invalid }
      return String(cString: bytes)
    }
    while true {
      let result = sqlite3_step(query)
      if result == SQLITE_DONE { return rows }
      guard result == SQLITE_ROW,
        let row = try TaskRecord([
          "id": text(0), "sources": [text(1)], "title": text(2), "project": text(3),
          "client": text(4), "started": Int(sqlite3_column_int64(query, 5)),
          "updated": Int(sqlite3_column_int64(query, 6)), "state": text(7),
        ])
      else { throw SourceError.unavailable }
      rows.append(row)
    }
  }
}
