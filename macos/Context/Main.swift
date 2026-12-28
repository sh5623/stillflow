import Foundation

// Runs without the app. Unknown events, invalid stores and unrelated projects
// produce no output and must never prevent a session from starting.
@main struct SessionContext {
  static func main() {
    guard CommandLine.arguments.count == 2,
      let data = try? FileHandle.standardInput.read(upToCount: 131073), data.count <= 131072,
      let event = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      event["hook_event_name"] as? String == "SessionStart",
      let cwd = event["cwd"] as? String, let id = event["session_id"] as? String,
      let source = event["source"] as? String
    else { return }
    let store = ContinuityStore.standard
    let selected = UserDefaults(suiteName: "local.workbrain.stillflow").flatMap {
      MemoryAccess.selected(Preferences.load($0))
    }
    guard FileManager.default.fileExists(atPath: store.file.path),
      let context = try? store.change({
        $0.context(
          provider: CommandLine.arguments[1], cwd: cwd, session: id, source: source,
          memory: selected)
      }),
      let bytes = try? JSONSerialization.data(withJSONObject: [
        "hookSpecificOutput": ["hookEventName": "SessionStart", "additionalContext": context]
      ])
    else { return }
    FileHandle.standardOutput.write(bytes)
  }
}
