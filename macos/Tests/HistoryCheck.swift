import Foundation
import SQLite3

extension ContinuityCheck {
  static func history() async throws {
    let manager = FileManager.default
    let directory = manager.temporaryDirectory.resolvingSymlinksInPath()
      .appendingPathComponent(UUID().uuidString)
    try manager.createDirectory(at: directory, withIntermediateDirectories: false)
    defer { try? manager.removeItem(at: directory) }
    let path = directory.appendingPathComponent("History.sqlite3")
    let history = TaskHistory(directory: directory)
    check(try await history.rows([]).isEmpty, "nothing shown when disabled")
    check(!manager.fileExists(atPath: path.path), "no file for disabled sources")
    let apps = [
      Provider.gemini: [Desktop(pid: 101, bundle: "com.google.GeminiMacOS", launched: nil)]
    ]
    typealias Row = Frame.Row
    func frame(_ rows: [Row]) throws -> Frame {
      let fixture: Row = [
        "pulse": ["rows": rows, "checked": 123_456, "partialSources": [], "unavailable": []],
        "cursors": [["turn": "private-turn"]],
      ]
      return try Frame.assemble(
        JSONSerialization.data(withJSONObject: fixture), selected: [.claude, .codex, .gemini],
        apps: apps)
    }
    var session: Row = [
      "id": "claude:same", "sources": ["claude"], "state": "reply", "project": "예시",
      "title": "Sample's task", "client": "hosted", "started": 10, "updated": 100,
      "questions": [["title": "private-question", "options": ["private-choice"]]],
      "approval": false, "body": "private-body", "path": "/private/path",
    ]
    let done: Row = [
      "id": "codex:same", "sources": ["codex"], "state": "done", "project": "Demo",
      "title": "Complete", "started": NSNull(), "updated": 200,
    ]
    let disabled: Row = [
      "id": "grok:hidden", "sources": ["grok"], "state": "reply", "title": "private-disabled",
      "updated": 120,
    ]
    let first = try frame([session, done, disabled])
    check(first.summaries.count == 2, "only enabled sessions, no app-only rows")
    let initial = await history.merge(first.summaries)
    let revision = initial.revision
    let pulse =
      try JSONSerialization.jsonObject(with: Data(first.liveJSON(history: initial).utf8))
      as! Row
    check(revision > 0 && pulse["historyRevision"] as? Int == revision, "live revision after merge")
    check(
      await history.merge(first.summaries).revision == revision, "same rows have stable revision")
    let all = try await history.rows(Provider.allCases)
    check(
      all.map(\.id) == ["codex:same", "claude:same"], "sort newest and qualify IDs by provider")
    check(all.map(\.state) == ["done", "past"], "never claim an old response is pending")
    check(all[0].object["started"] is NSNull, "missing start is null")
    check(all[1].project == "예시" && all[1].title == "Sample's task", "preserve task labels")
    check(
      try await history.rows([.claude]).map(\.id) == ["claude:same"], "disabled providers excluded")
    let attrs = try manager.attributesOfItem(atPath: path.path)
    check((attrs[.posixPermissions] as? Int) == 0o600, "private history file")
    let bytes = try Data(contentsOf: path)
    check(
      !String(decoding: bytes, as: UTF8.self).contains("private"), "only task summaries written")
    let bridge = String(
      decoding: try JSONSerialization.data(withJSONObject: all.map(\.object)), as: UTF8.self)
    for key in ["questions", "options", "turn", "approval", "body", "path", "canOpen"] {
      check(!bridge.contains(key), "exclude " + key)
    }
    session["updated"] = 105
    let tick = try frame([session, done])
    check(
      await history.merge(tick.summaries).revision == revision,
      "do not refresh archive for every activity timestamp")
    let vanished = await history.merge([]).revision
    check(vanished > revision, "flush newest timestamp when live item leaves")
    let reopened = TaskHistory(directory: directory)
    let past = try await reopened.rows([.claude])
    check(
      past.first?.state == "past" && past.first?.updated == 105, "survive restart and disappearance"
    )
    session["state"] = "issue"
    let issue = try frame([session])
    let next = await reopened.merge(issue.summaries).revision
    check(next > 0, "same timestamp status change increments revision")
    check(
      await reopened.merge(first.summaries).revision == next,
      "stale data cannot replace a newer record")
    check(try await reopened.rows([.claude]).map(\.state) == ["issue"], "newest record per session")
    session["title"] = "/tmp/private-path"
    session["project"] = "secret\nline"
    session["client"] = "/private/client"
    let malformed = TaskRecord(session)
    check(
      malformed?.title == "" && malformed?.project == "" && malformed?.client == "",
      "reject path-like labels")
    session["id"] = "claude:/private/session"
    check(TaskRecord(session) == nil, "reject path-like IDs")

    try await migration(directory.appendingPathComponent("legacy"))

    let invalid = directory.appendingPathComponent("invalid")
    try manager.createDirectory(at: invalid, withIntermediateDirectories: false)
    let symlink = invalid.appendingPathComponent("History.sqlite3")
    try manager.createSymbolicLink(at: symlink, withDestinationURL: path)
    let unavailable = TaskHistory(directory: invalid)
    let failure = await unavailable.merge(first.summaries).revision
    check(
      failure > 0 && first.count.confirmed == 1, "archive unavailable does not hide live questions")
    check(
      (try? await unavailable.rows([.claude])) == nil, "refuse symlink and surface storage failure")
    try manager.removeItem(at: symlink)
    check(
      await unavailable.merge(first.summaries).revision > failure,
      "notify the UI on storage recovery")
    check(try await unavailable.rows(Provider.allCases).count == 2, "retry failed archive writes")
  }

  private static func migration(_ directory: URL) async throws {
    typealias Row = Frame.Row
    let manager = FileManager.default
    try manager.createDirectory(at: directory, withIntermediateDirectories: false)
    let path = directory.appendingPathComponent("History.sqlite3")
    // A 0.12.0 file has no schema version and only one start column.
    var db: OpaquePointer?
    check(sqlite3_open(path.path, &db) == SQLITE_OK, "open legacy fixture")
    let schema = """
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, title TEXT NOT NULL, project TEXT NOT NULL,
        client TEXT NOT NULL, started INTEGER NOT NULL, updated INTEGER NOT NULL, state TEXT NOT NULL
      ) WITHOUT ROWID;
      INSERT INTO sessions VALUES
        ('claude:same','claude','Old turn','Demo','hosted',10,100,'past'),
        ('codex:missing','codex','No turn time','Demo','terminal',0,80,'done');
      """
    check(sqlite3_exec(db, schema, nil, nil, nil) == SQLITE_OK, "seed legacy fixture")
    check(sqlite3_close(db) == SQLITE_OK, "close legacy fixture")
    try manager.setAttributes([.posixPermissions: 0o600], ofItemAtPath: path.path)

    func sample(_ history: TaskHistory, _ rows: [Row]) async throws -> [Row] {
      let raw: Row = [
        "pulse": ["rows": rows, "checked": 1_000, "partialSources": [], "unavailable": []],
        "cursors": [],
      ]
      let frame = try Frame.assemble(
        JSONSerialization.data(withJSONObject: raw), selected: Provider.allCases, apps: [:])
      let update = await history.merge(frame.summaries)
      let pulse =
        try JSONSerialization.jsonObject(
          with: Data(frame.liveJSON(history: update).utf8)) as! Row
      return pulse["rows"] as! [Row]
    }

    let history = TaskHistory(directory: directory)
    let migrated = try await history.rows(Provider.allCases)
    check(
      migrated.map(\.timing.firstSeen) == [10, 80], "legacy times seed only first observations")
    check(migrated.allSatisfy { $0.timing.sessionStarted == nil }, "no invented official start")
    var claude: Row = [
      "id": "claude:same", "sources": ["claude"], "title": "New turn", "client": "hosted",
      "sessionStarted": 60, "started": 140, "updated": 150, "state": "running",
    ]
    var codex: Row = [
      "id": "codex:missing", "sources": ["codex"], "title": "No timestamp",
      "sessionStarted": NSNull(), "started": NSNull(), "updated": 180, "state": "running",
    ]
    var live = try await sample(history, [claude, codex])
    check(
      live[0]["sessionStarted"] as? Int == 60 && live[0]["started"] as? Int == 140,
      "official time wins over older legacy fallback, current turn preserved")
    check(
      live[1]["sessionStarted"] is NSNull && live[1]["started"] is NSNull
        && live[1]["firstSeen"] as? Int == 80, "no fabricated session or turn duration")
    claude["sessionStarted"] = 210
    claude["started"] = 220
    claude["updated"] = 230
    codex["started"] = 245
    codex["updated"] = 250
    live = try await sample(history, [claude, codex])
    check(
      live[0]["sessionStarted"] as? Int == 60 && live[0]["started"] as? Int == 220,
      "resumed process cannot move session later")
    check(
      live[1]["firstSeen"] as? Int == 80 && live[1]["started"] as? Int == 245,
      "new operation does not move the fallback")
    let stable = try await sample(history, [claude, codex])
    check(stable[0]["sessionStarted"] as? Int == 60, "unchanged samples reuse stable time")
    _ = try await sample(history, [])
    let restarted = TaskHistory(directory: directory)
    claude.removeValue(forKey: "sessionStarted")
    claude["started"] = NSNull()
    claude["updated"] = 260
    live = try await sample(restarted, [claude, codex])
    check(
      live[0]["sessionStarted"] as? Int == 60 && live[0]["started"] is NSNull,
      "known session time survives disappearance and relaunch")
    check(live[1]["firstSeen"] as? Int == 80, "fallback survives relaunch")
    claude["sessionStarted"] = 30
    claude["updated"] = 100
    claude["title"] = "Stale"
    _ = try await sample(restarted, [claude])
    let result = try await restarted.rows(Provider.allCases)
    check(
      result.map(\.updated) == [260, 250] && result[0].title == "New turn",
      "older samples do not regress newest-first activity")
    check(result[0].timing.sessionStarted == 30, "earlier official proof survives an older sample")
    codex["sessionStarted"] = 999
    codex["updated"] = 300
    live = try await sample(restarted, [codex])
    check(
      live[0]["sessionStarted"] is NSNull && live[0]["firstSeen"] as? Int == 80,
      "reject a start after the activity")
  }
}
