import Darwin
import Foundation

// This helper accepts delivery coordinates only. No Slack token, network
// connection, message content, or permission to perform the underlying task.
@main struct Record {
  static func main() {
    umask(0o077)
    let dir = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
      .deletingLastPathComponent()
    do {
      guard FileManager.default.fileExists(atPath: dir.appendingPathComponent("enabled").path)
      else { throw SlackLedger.Failure.unavailable }
      var args = Array(CommandLine.arguments.dropFirst())
      guard let op = args.first, ["link", "sent", "answered"].contains(op) else {
        throw SlackLedger.Failure.invalid
      }
      if op == "sent" {
        guard args.count == 3, isatty(STDIN_FILENO) == 0 else { throw SlackLedger.Failure.invalid }
        let data = FileHandle.standardInput.readData(ofLength: 64001)
        guard let text = String(data: data, encoding: .utf8), data.count <= 64000 else {
          throw SlackLedger.Failure.invalid
        }
        args.insert(text, at: 2)
      }
      try SlackLedger.update(dir, args: args, now: SlackLedger.now)
      print("Recorded locally.")
    } catch {
      FileHandle.standardError.write(
        Data(
          "No change. Check the question ID, event and Slack references. Never resend to fix a missing receipt.\n"
            .utf8))
      exit(1)
    }
  }
}
