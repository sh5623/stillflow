import Foundation
import SQLite3

// A resumed process can report a later start for the same session. Keep the
// oldest source timestamp separate from the first observed activity.
struct SessionTiming: Sendable, Equatable {
  let sessionStarted: Int?
  let firstSeen: Int

  func preserving(_ old: Self?) -> Self {
    guard let old else { return self }
    return Self(
      sessionStarted: [old.sessionStarted, sessionStarted].compactMap { $0 }.min(),
      firstSeen: old.firstSeen)
  }

  func apply(to row: inout Frame.Row) {
    row["sessionStarted"] = sessionStarted.map { $0 as Any } ?? NSNull()
    row["firstSeen"] = firstSeen
  }
}

struct HistoryUpdate: Sendable {
  let revision: Int
  let timing: [String: SessionTiming]
}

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
  let timing: SessionTiming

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
    let session = row["sessionStarted"] as? Int ?? 0
    let observed = row["firstSeen"] as? Int ?? 0
    timing = SessionTiming(
      sessionStarted: session > 0 && session <= updated ? session : nil,
      firstSeen: observed > 0 ? observed : (started > 0 && started <= updated ? started : updated))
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
    timing.apply(to: &row)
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
  private var timing: [String: SessionTiming] = [:]
  private var revision = 0
  private var failed = false
  // A visible live row overlays its archive entry. Keep its timestamp on disk
  // but coalesce timestamp-only refreshes until it leaves the live window.
  private var pending = Set<String>()

  init(directory: URL) {
    file = directory.appendingPathComponent("History.sqlite3")
  }

  func merge(_ summaries: [TaskRecord]) -> HistoryUpdate {
    let current = Dictionary(
      summaries.map { ($0.id, $0) },
      uniquingKeysWith: {
        $0.updated > $1.updated ? $0 : $1
      })
    let changed = current.values.filter { failed || $0 != recent[$0.id] }
    timing = current.mapValues { $0.timing.preserving(timing[$0.id]) }
    var refresh = failed || pending.contains { current[$0] == nil }
    do {
      if !changed.isEmpty || failed {
        let store = try HistoryStore(file)
        let saved = try store.upsert(changed, timing: timing)
        timing.merge(saved.timing) { _, persisted in persisted }
        for item in saved.changed {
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
    return HistoryUpdate(revision: revision, timing: timing)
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
    try execute("PRAGMA trusted_schema=OFF")
    let version = try prepare("PRAGMA user_version")
    defer { sqlite3_finalize(version) }
    guard sqlite3_step(version) == SQLITE_ROW else { throw SourceError.unavailable }
    let schema = sqlite3_column_int(version, 0)
    sqlite3_reset(version)
    if schema == 1 { return }
    guard schema == 0 else { throw SourceError.invalid }
    // Version 0.12.0 stored turn times. They can seed an ordering fallback
    // only. A later official session start always takes priority over it.
    try execute(
      """
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS sessions(
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, title TEXT NOT NULL,
        project TEXT NOT NULL, client TEXT NOT NULL, started INTEGER NOT NULL,
        updated INTEGER NOT NULL, state TEXT NOT NULL
      ) WITHOUT ROWID;
      ALTER TABLE sessions ADD COLUMN session_started INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE sessions ADD COLUMN first_seen INTEGER NOT NULL DEFAULT 0;
      UPDATE sessions SET first_seen = CASE
        WHEN started > 0 AND started <= updated THEN started ELSE updated END;
      PRAGMA user_version=1;
      COMMIT;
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

  func upsert(_ records: [TaskRecord], timing: [String: SessionTiming]) throws
    -> (changed: [TaskRecord], timing: [String: SessionTiming])
  {
    let write = try prepare(
      """
      INSERT INTO sessions (id,provider,title,project,client,started,updated,state,first_seen)
      VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, project=excluded.project,
        client=excluded.client, started=excluded.started, updated=excluded.updated, state=excluded.state
      WHERE excluded.updated > sessions.updated OR
        (excluded.updated = sessions.updated AND
          (excluded.title,excluded.project,excluded.client,excluded.started,excluded.state) !=
          (sessions.title,sessions.project,sessions.client,sessions.started,sessions.state))
      """)
    defer { sqlite3_finalize(write) }
    // An older observation may prove an earlier session start without being
    // allowed to replace the most recent turn, title or completion status.
    let earlier = try prepare(
      """
      UPDATE sessions SET session_started=?2
      WHERE id=?1 AND (session_started=0 OR session_started>?2)
      """)
    defer { sqlite3_finalize(earlier) }
    let lookup = try prepare("SELECT session_started, first_seen FROM sessions WHERE id=?")
    defer { sqlite3_finalize(lookup) }
    try execute("BEGIN IMMEDIATE")
    var changed: [TaskRecord] = []
    var persisted: [String: SessionTiming] = [:]
    for record in records {
      let clock = timing[record.id] ?? record.timing
      sqlite3_reset(write)
      try bind(write, 1, record.id)
      try bind(write, 2, record.provider.rawValue)
      try bind(write, 3, record.title)
      try bind(write, 4, record.project)
      try bind(write, 5, record.client)
      try bind(write, 8, record.state)
      guard sqlite3_bind_int64(write, 6, Int64(record.started)) == SQLITE_OK,
        sqlite3_bind_int64(write, 7, Int64(record.updated)) == SQLITE_OK,
        sqlite3_bind_int64(write, 9, Int64(clock.firstSeen)) == SQLITE_OK,
        sqlite3_step(write) == SQLITE_DONE
      else { throw SourceError.unavailable }
      var modified = sqlite3_changes(db) > 0
      if let start = clock.sessionStarted {
        sqlite3_reset(earlier)
        try bind(earlier, 1, record.id)
        guard sqlite3_bind_int64(earlier, 2, Int64(start)) == SQLITE_OK,
          sqlite3_step(earlier) == SQLITE_DONE
        else { throw SourceError.unavailable }
        modified = modified || sqlite3_changes(db) > 0
      }
      if modified { changed.append(record) }
      try bind(lookup, 1, record.id)
      guard sqlite3_step(lookup) == SQLITE_ROW else { throw SourceError.unavailable }
      let start = Int(sqlite3_column_int64(lookup, 0))
      persisted[record.id] = SessionTiming(
        sessionStarted: start > 0 ? start : nil, firstSeen: Int(sqlite3_column_int64(lookup, 1)))
      sqlite3_reset(lookup)
    }
    // Any error closes this short-lived connection, rolling the batch back.
    try execute("COMMIT")
    return (changed, persisted)
  }

  func read(_ selected: [Provider]) throws -> [TaskRecord] {
    let keys = Array(repeating: "?", count: selected.count).joined(separator: ",")
    let query = try prepare(
      """
      SELECT id,provider,title,project,client,started,updated,state,session_started,first_seen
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
          "sessionStarted": Int(sqlite3_column_int64(query, 8)),
          "firstSeen": Int(sqlite3_column_int64(query, 9)),
        ])
      else { throw SourceError.unavailable }
      rows.append(row)
    }
  }
}
