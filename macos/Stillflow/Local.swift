import AppKit
import Darwin

// The lock survives app moves and is automatically released on exit or a crash.
final class InstanceLock {
  private let fd: Int32
  init?(directory: URL) throws {
    try FileManager.default.createDirectory(
      at: directory, withIntermediateDirectories: true,
      attributes: [.posixPermissions: 0o700])
    let file = directory.appendingPathComponent(".stillflow-instance")
    let handle = open(
      file.path, O_RDWR | O_CREAT | O_EXLOCK | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW, 0o600)
    if handle < 0 {
      let error = errno
      if error == EWOULDBLOCK { return nil }
      throw POSIXError(POSIXErrorCode(rawValue: error) ?? .EIO)
    }
    fd = handle
  }
  deinit { close(fd) }
}

enum SourceError: Error { case invalid, stale, unavailable }

enum Sources {
  static let home = FileManager.default.homeDirectoryForCurrentUser
  static let bin =
    "\(home.path)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
}

enum Local {
  static let directory = Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS")

  static func run(
    _ tool: URL, _ arguments: [String], input: Data, timeout: Double = 35,
    acceptedExitCodes: Set<Int32> = [0]
  )
    async throws -> Data
  {
    let child = Process()
    return try await withTaskCancellationHandler {
      try Task.checkCancellation()
      child.executableURL = tool
      child.arguments = arguments
      child.currentDirectoryURL = URL(fileURLWithPath: "/")
      child.environment = [
        "PATH": Sources.bin, "HOME": Sources.home.path,
        "USER": NSUserName(), "TMPDIR": NSTemporaryDirectory(), "LANG": "en_US.UTF-8",
      ]
      let output = Pipe()
      let request = Pipe()
      child.standardInput = request
      child.standardOutput = output
      child.standardError = FileHandle.nullDevice
      _ = fcntl(request.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
      try child.run()
      let deadline = DispatchWorkItem { if child.isRunning { child.terminate() } }
      DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: deadline)
      defer {
        deadline.cancel()
        if child.isRunning { child.terminate() }
      }
      try Task.checkCancellation()
      try request.fileHandleForWriting.write(contentsOf: input)
      try request.fileHandleForWriting.close()
      let data = try output.fileHandleForReading.readToEnd() ?? Data()
      child.waitUntilExit()
      guard child.terminationReason == .exit, acceptedExitCodes.contains(child.terminationStatus),
        data.count < 16_000_000
      else {
        throw SourceError.unavailable
      }
      return data
    } onCancel: {
      if child.isRunning { child.terminate() }
    }
  }
}
