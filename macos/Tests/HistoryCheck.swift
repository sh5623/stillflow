import Foundation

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
    let revision = await history.merge(first.summaries)
    let pulse =
      try JSONSerialization.jsonObject(with: Data(first.liveJSON(historyRevision: revision).utf8))
      as! Row
    check(revision > 0 && pulse["historyRevision"] as? Int == revision, "live revision after merge")
    check(await history.merge(first.summaries) == revision, "same rows have stable revision")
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
      await history.merge(tick.summaries) == revision,
      "do not refresh archive for every activity timestamp")
    let vanished = await history.merge([])
    check(vanished > revision, "flush newest timestamp when live item leaves")
    let reopened = TaskHistory(directory: directory)
    let past = try await reopened.rows([.claude])
    check(
      past.first?.state == "past" && past.first?.updated == 105, "survive restart and disappearance"
    )
    session["state"] = "issue"
    let issue = try frame([session])
    let next = await reopened.merge(issue.summaries)
    check(next > 0, "same timestamp status change increments revision")
    check(await reopened.merge(first.summaries) == next, "stale data cannot replace a newer record")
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

    let invalid = directory.appendingPathComponent("invalid")
    try manager.createDirectory(at: invalid, withIntermediateDirectories: false)
    let symlink = invalid.appendingPathComponent("History.sqlite3")
    try manager.createSymbolicLink(at: symlink, withDestinationURL: path)
    let unavailable = TaskHistory(directory: invalid)
    let failure = await unavailable.merge(first.summaries)
    check(
      failure > 0 && first.count.confirmed == 1, "archive unavailable does not hide live questions")
    check(
      (try? await unavailable.rows([.claude])) == nil, "refuse symlink and surface storage failure")
    try manager.removeItem(at: symlink)
    check(await unavailable.merge(first.summaries) > failure, "notify the UI on storage recovery")
    check(try await unavailable.rows(Provider.allCases).count == 2, "retry failed archive writes")
  }
}
