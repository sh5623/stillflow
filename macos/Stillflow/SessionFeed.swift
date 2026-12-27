import Foundation

// No session paths, commands, profile selectors or read offsets are accepted from web content.
// A new feed is constructed whenever a source is changed.
struct LiveSources: Codable, Sendable {
    var claude = false
    var codex = false
    var orcaAgents = false

    static func load(_ store: UserDefaults) -> Self {
        guard let saved = store.data(forKey: "liveSources"),
              let selection = try? JSONDecoder().decode(Self.self, from: saved) else { return Self() }
        return selection
    }
}

actor SessionFeed {
    private let options: LiveSources
    private let sources: Sources
    private var state = Data("{}".utf8)
    private var inFlight: Task<(String,Data), Error>?
    private let tool: URL

    init(_ sources: Sources, options: LiveSources, tool: URL = Local.directory.appendingPathComponent("collector")) {
        self.sources = sources
        self.options = options
        self.tool = tool
    }

    func read() async throws -> String {
        if let inFlight { return try await inFlight.value.0 }
        let task = Task { [state, sources, options, tool] () throws -> (String, Data) in
            var selection: [String:Any] = [
                "claude": options.claude, "codex": options.codex, "orca": options.orcaAgents,
                "bambi": sources.orca && sources.profile != nil
            ]
            if let prior = try JSONSerialization.jsonObject(with:state) as? [String:Any] {
                selection["cursors"] = prior["cursors"]
                selection["cache"] = prior["cache"]
            }
            if let profile = sources.profile { selection["profile"] = profile }
            let data = try JSONSerialization.data(withJSONObject:["live": selection])
            let raw = try await Local.run(tool, ["desktop"], input:data, timeout:13)
            guard let result = try JSONSerialization.jsonObject(with:raw) as? [String:Any],
                  let cursors = result["cursors"] as? [Any],
                  let cache = result["cache"] as? [String:Any],
                  let pulse = result["pulse"] as? [String:Any] else { throw URLError(.cannotParseResponse) }
            return (String(decoding:try JSONSerialization.data(withJSONObject:pulse), as:UTF8.self),
                    try JSONSerialization.data(withJSONObject:["cursors":cursors, "cache":cache]))
        }
        inFlight = task
        defer { inFlight = nil }
        let (json, next) = try await task.value
        state = next
        return json
    }
}
