import AppKit
import Darwin

// The lock survives app moves and is automatically released on exit or a crash.
final class InstanceLock {
    private let fd: Int32
    init?(directory: URL) throws {
        try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true,
                                                attributes:[.posixPermissions:0o700])
        let file=directory.appendingPathComponent(".stillflow-instance")
        let handle=open(file.path, O_RDWR | O_CREAT | O_EXLOCK | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW, 0o600)
        if handle < 0 {
            let error = errno
            if error == EWOULDBLOCK {return nil}
            throw POSIXError(POSIXErrorCode(rawValue:error) ?? .EIO)
        }
        fd=handle
    }
    deinit {close(fd)}
}

struct Sources: Codable, Sendable {
    var orca: Bool
    var ledgers: Bool
    var folder: String?
    var profile: String?

    static let home = FileManager.default.homeDirectoryForCurrentUser
    static let bin = "\(home.path)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

    static let bots = home.appendingPathComponent(".orca/bots")
    static var profiles: [String] {
        let files = FileManager.default
        let names = (try? files.contentsOfDirectory(atPath:bots.path)) ?? []
        return names.filter { name in
            let dir = bots.appendingPathComponent(name)
            guard !name.hasPrefix("."), (try? dir.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink) == false,
                  let data = try? Data(contentsOf:dir.appendingPathComponent("bot.json")),
                  let json = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
                  let id = json["id"] as? String else { return false }
            return !id.isEmpty
        }.sorted()
    }
    static var hasCLI: Bool {
        bin.split(separator: ":").contains { FileManager.default.isExecutableFile(atPath: "\($0)/orca") }
    }
}

struct Preferences: Codable {
    var sources: Sources
    var landing: String

    static func load(_ store: UserDefaults) -> Preferences? {
        guard let data = store.data(forKey: "dashboard") else { return nil }
        return try? JSONDecoder().decode(Self.self, from: data)
    }
}

enum Local {
    static let directory = Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS")

    static func run(_ tool: URL, _ arguments: [String], input: Data, timeout: Double = 35) async throws -> Data {
        try await Task.detached {
            let child = Process()
            child.executableURL = tool
            child.arguments = arguments
            child.currentDirectoryURL = URL(fileURLWithPath: "/")
            child.environment = ["PATH":Sources.bin, "HOME":Sources.home.path,
                                 "USER":NSUserName(), "TMPDIR":NSTemporaryDirectory(), "LANG":"en_US.UTF-8"]
            let output = Pipe(), request = Pipe()
            child.standardInput = request
            child.standardOutput = output
            child.standardError = FileHandle.nullDevice
            try child.run()
            let deadline = DispatchWorkItem { if child.isRunning { child.terminate() } }
            DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: deadline)
            defer {
                deadline.cancel()
                if child.isRunning { child.terminate() }
            }
            try request.fileHandleForWriting.write(contentsOf: input)
            try request.fileHandleForWriting.close()
            let data = try output.fileHandleForReading.readToEnd() ?? Data()
            child.waitUntilExit()
            guard child.terminationStatus == 0 && data.count < 16_000_000 else {
                throw URLError(.cannotLoadFromNetwork)
            }
            return data
        }.value
    }
}

actor Monitor {
    let sources: Sources
    private var pending: Task<Data, Error>?

    init(sources: Sources) { self.sources = sources }

    func snapshot() async throws -> Data {
        if let pending { return try await pending.value }
        let task = Task {
            let request = try JSONEncoder().encode(["snapshot": sources])
            return try await Local.run(Local.directory.appendingPathComponent("collector"), ["desktop"], input: request)
        }
        pending = task
        defer { pending = nil }
        return try await task.value
    }
}
