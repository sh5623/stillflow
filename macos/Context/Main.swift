import Foundation

// Read only the supplied event. Never open a transcript, block the user's
// session for a model call, or return instructions from an unapproved result.
@main struct SessionContext {
  static func main() {
    guard CommandLine.arguments.count == 2,
      let data = try? FileHandle.standardInput.read(upToCount: 131073), data.count <= 131072,
      let event = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    else { return }
    let stopping = event["hook_event_name"] as? String == "Stop"
    // Stop must return JSON even when a project is out of scope.
    defer { if stopping { FileHandle.standardOutput.write(Data("{}".utf8)) } }
    #if ISOLATED_HOOK_CHECK
      guard let suite = ProcessInfo.processInfo.environment["TEST_SUITE"],
        suite.hasPrefix("test.learning."),
        let folder = ProcessInfo.processInfo.environment["TEST_STORE"]
      else { return }
      let store = ContinuityStore(directory: URL(fileURLWithPath: folder))
    #else
      let suite = "local.workbrain.stillflow"
      let store = ContinuityStore.standard
    #endif
    guard ProcessInfo.processInfo.environment["ORCA_BOT_ID"] == nil,
      let cwd = event["cwd"] as? String, let id = event["session_id"] as? String,
      let defaults = UserDefaults(suiteName: suite),
      defaults.bool(forKey: Preferences.independentManagers), let saved = Preferences.load(defaults)
    else { return }
    let provider = CommandLine.arguments[1]
    guard FileManager.default.fileExists(atPath: store.file.path) else { return }
    if stopping {
      guard let book = try? store.load(),
        let result = WorkResult.make(
          event, provider: provider, book: book)
      else { return }
      LearningChannel.send(result, directory: store.directory)
      return
    }
    guard event["hook_event_name"] as? String == "SessionStart",
      let source = event["source"] as? String,
      let context = try? store.change({
        $0.context(
          provider: provider, cwd: cwd, session: id, source: source,
          memory: MemoryAccess.selected(saved))
      }),
      let bytes = try? JSONSerialization.data(withJSONObject: [
        "hookSpecificOutput": ["hookEventName": "SessionStart", "additionalContext": context]
      ])
    else { return }
    FileHandle.standardOutput.write(bytes)
  }
}
