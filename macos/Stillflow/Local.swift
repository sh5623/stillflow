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
    var previousFolders: [String]?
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
    var writeFolder: String?
    var writeIdentity: String?
    static let independentManagers = "independentProjectManagersV1"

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
    private var pages = Set<String>()

    // The web view can request an ID already returned by this monitor. Never
    // accept an absolute path or follow a symlink supplied after the scan.
    func location(of id: String) -> URL? {
        guard pages.contains(id), id.hasPrefix("page:"), let root = sources.folder else { return nil }
        let relative = String(id.dropFirst(5))
        let parts = relative.components(separatedBy: "/")
        guard relative.hasSuffix(".md"), !relative.contains("\0"),
              parts.allSatisfy({ !$0.isEmpty && !$0.hasPrefix(".") }) else { return nil }
        var url = URL(fileURLWithPath:root, isDirectory:true)
        for part in parts {
            guard (try? url.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink) == false else { return nil }
            url.appendPathComponent(part)
        }
        guard let meta = try? url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey]),
              meta.isRegularFile == true, meta.isSymbolicLink == false else { return nil }
        return url
    }


    init(sources: Sources) { self.sources = sources }

    func snapshot() async throws -> Data {
        if let pending { return try await pending.value }
        let task = Task {
            let request = try JSONEncoder().encode(["snapshot": sources])
            return try await Local.run(Local.directory.appendingPathComponent("collector"), ["desktop"], input: request)
        }
        pending = task
        defer { pending = nil }
        let result = try await task.value
        struct Index: Decodable {
            struct Row: Decodable { let id: String; let kind: String }
            let entries: [Row]
        }
        let index = try JSONDecoder().decode(Index.self, from: result)
        pages = Set(index.entries.filter { $0.kind == "page" || $0.kind == "inbox" }.map(\.id))
        return result
    }
}

// Only presentation fields are masked. References must still match across refreshes.
struct BotLabels: Sendable {
    private let pattern: NSRegularExpression?
    init(names: [String]) {
        let aliases = Set(names.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) })
            .filter { !$0.isEmpty }
            .sorted { $0.count > $1.count }
            .map(NSRegularExpression.escapedPattern(for:))
        // Match names with adjacent Korean particles, but leave words like "data" intact for "A".
        let alternatives = aliases.joined(separator: "|")
        self.pattern = aliases.isEmpty ? nil : try? NSRegularExpression(
            pattern: "(?<![a-z0-9])(?:\(alternatives))(?![a-z0-9])", options: .caseInsensitive)
    }

    static func local(_ defaults: UserDefaults) -> Self {
        var names = defaults.stringArray(forKey: "privateAgentAliases") ?? []
        for key in Sources.profiles {
            names.append(key)
            let config = Sources.bots.appendingPathComponent(key).appendingPathComponent("bot.json")
            if let data = try? Data(contentsOf: config),
               let bot = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let name = bot["name"] as? String {
                names.append(name)
            }
        }
        return Self(names: names)
    }

    func displayText(_ text: String) -> String {
        guard let pattern else { return text }
        return pattern.stringByReplacingMatches(
            in: text, range: NSRange(text.startIndex..., in: text), withTemplate: "agent")
    }

    func display(_ data: Data) throws -> String {
        let raw = String(decoding: data, as: UTF8.self)
        guard let pattern,
              pattern.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw)) != nil
        else { return raw }

        func mask(_ value: Any, field: String) -> Any {
            if let list = value as? [Any] {
                return list.map { mask($0, field: field) }
            }
            if let object = value as? [String: Any] {
                return Dictionary(uniqueKeysWithValues: object.map { ($0.key, mask($0.value, field: $0.key)) })
            }
            guard let string = value as? String,
                  ["title", "threadContext", "project", "info", "request", "goal", "report", "agent", "agents", "unavailable", "body", "context", "appliedTo", "projects", "question", "answer", "recommended", "options"].contains(field)
            else { return value }
            return displayText(string)
        }
        let object = try JSONSerialization.jsonObject(with: data)
        let result = try JSONSerialization.data(withJSONObject: mask(object, field: ""))
        return String(decoding: result, as: UTF8.self)
    }
}

struct LiveSources: Codable, Sendable {
  var claude = false
  var codex = false
  var orcaAgents = false
  var threadChecks: String?

  static func load(_ store: UserDefaults) -> Self {
    guard let saved = store.data(forKey: "liveSources"),
      let selection = try? JSONDecoder().decode(Self.self, from: saved)
    else { return Self() }
    return selection
  }
}
