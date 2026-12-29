import Darwin
import Foundation

// Installed per bot. Receipts are local. Only an explicitly requested result
// may call the existing Orca CLI in the verified bot session. No Slack tokens.
@main struct Record {
  static func orca(_ args: [String], input: Data) throws -> [String: Any] {
    let env = ProcessInfo.processInfo.environment
    let configured = env["ORCA_CLI_COMMAND"].flatMap { $0.isEmpty ? nil : $0 }
    let binary: URL
    if let configured, configured.hasPrefix("/") {
      binary = URL(fileURLWithPath: configured)
    } else {
      let name = configured ?? "orca"
      guard !name.contains("/"),
        let url = (env["PATH"] ?? "").split(separator: ":")
          .filter({ $0.hasPrefix("/") }).map({
            URL(fileURLWithPath: String($0)).appendingPathComponent(name)
          })
          .first(where: { FileManager.default.isExecutableFile(atPath: $0.path) })
      else { throw SlackLedger.Failure.unavailable }
      binary = url
    }
    let proc = Process()
    proc.executableURL = binary
    proc.arguments = args + ["--environment", "local", "--json"]
    let stdin = Pipe()
    let stdout = Pipe()
    proc.standardInput = stdin
    proc.standardOutput = stdout
    proc.standardError = FileHandle.nullDevice
    try proc.run()
    defer { if proc.isRunning { proc.terminate() } }
    let deadline = DispatchWorkItem { if proc.isRunning { proc.terminate() } }
    DispatchQueue.global().asyncAfter(deadline: .now() + 190, execute: deadline)
    defer { deadline.cancel() }
    try stdin.fileHandleForWriting.write(contentsOf: input)
    try stdin.fileHandleForWriting.close()
    let data = try stdout.fileHandleForReading.readToEnd() ?? Data()
    proc.waitUntilExit()
    guard proc.terminationStatus == 0, data.count < 16_000_000,
      let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      json["ok"] as? Bool == true, let result = json["result"] as? [String: Any]
    else { throw SlackLedger.Failure.unavailable }
    return result
  }

  static func main() {
    umask(0o077)
    let dir = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
      .deletingLastPathComponent()
    do {
      guard FileManager.default.fileExists(atPath: dir.appendingPathComponent("enabled").path)
      else { throw SlackLedger.Failure.unavailable }
      var args = Array(CommandLine.arguments.dropFirst())
      if args.first == "result" {
        guard isatty(STDIN_FILENO) == 0 else { throw SlackLedger.Failure.invalid }
        let data = FileHandle.standardInput.readData(ofLength: 8001)
        let state = try SlackResult.publish(
          directory: dir, request: Array(args.dropFirst()), input: data, command: orca)
        print("Result: " + state.rawValue + ". Do not repeat the post.")
        return
      }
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
          "No confirmed receipt. Never resend, post elsewhere or repeat the work.\n"
            .utf8))
      exit(1)
    }
  }
}
