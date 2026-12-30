import Foundation

enum Provider: String, CaseIterable, Sendable {
  case claude, codex, gemini, grok

  var bundleIDs: [String] {
    switch self {
    case .claude: ["com.anthropic.claudefordesktop"]
    case .codex: ["com.openai.codex"]
    case .gemini: ["com.google.GeminiMacOS", "com.google.gemini"]
    case .grok: ["com.todesktop.230313mzl4w4u92", "com.anysphere.sand", "ai.x.GrokApp"]
    }
  }

  func identifies(bundle: String, file: String?) -> Bool {
    guard bundleIDs.contains(bundle) else { return false }
    // Grok Build and older Cursor installations share a bundle identifier.
    if bundle == "com.todesktop.230313mzl4w4u92" { return file == "Grok Build.app" }
    return true
  }
}

struct Settings: Codable, Equatable {
  var configured = false
  var providers = Dictionary(uniqueKeysWithValues: Provider.allCases.map { ($0.rawValue, true) })
  var language = Locale.preferredLanguages.first?.hasPrefix("ko") == true ? "ko" : "en"
  var theme = "auto"
  var menu = true
  var dock = true
  var sessionOrder = "newest"

  init() {}

  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    configured = try values.decode(Bool.self, forKey: .configured)
    providers = try values.decode([String: Bool].self, forKey: .providers)
    language = try values.decode(String.self, forKey: .language)
    theme = try values.decode(String.self, forKey: .theme)
    menu = try values.decode(Bool.self, forKey: .menu)
    dock = try values.decode(Bool.self, forKey: .dock)
    // Old preferences have no sort key. An explicit null or unknown order is invalid.
    if values.contains(.sessionOrder) {
      sessionOrder = try values.decode(String.self, forKey: .sessionOrder)
      // Build 29's third option used ascending session creation time.
      if sessionOrder == "session" { sessionOrder = "oldest" }
      guard ["oldest", "newest"].contains(sessionOrder) else { throw SourceError.invalid }
    }
  }

  private static let key = "flowSettingsV1"
  var selected: [Provider] {
    configured ? Provider.allCases.filter { providers[$0.rawValue] == true } : []
  }
  var object: [String: Any] {
    [
      "configured": configured, "providers": providers, "language": language, "theme": theme,
      "menu": menu, "dock": dock, "sessionOrder": sessionOrder,
    ]
  }

  private static func decode(_ data: Data) throws -> Settings {
    let saved = try JSONDecoder().decode(Settings.self, from: data)
    guard saved.configured, ["ko", "en"].contains(saved.language),
      ["auto", "light", "dark"].contains(saved.theme),
      Set(saved.providers.keys) == Set(Provider.allCases.map(\.rawValue))
    else { throw SourceError.invalid }
    return saved
  }

  static func save(_ body: [String: Any], to defaults: UserDefaults) throws -> Settings {
    guard body["sessionOrder"] as? String != "session" else { throw SourceError.invalid }
    var input = body
    input["configured"] = true
    let settings = try decode(JSONSerialization.data(withJSONObject: input))
    // Re-encode only known settings. Never persist web content or session data.
    defaults.set(try JSONEncoder().encode(settings), forKey: key)
    return settings
  }

  static func load(_ defaults: UserDefaults) -> Settings {
    if defaults.object(forKey: key) != nil {
      guard let data = defaults.data(forKey: key), let settings = try? decode(data) else {
        return Settings()
      }
      return settings
    }
    var settings = Settings()
    if let language = defaults.string(forKey: "language"), ["ko", "en"].contains(language) {
      settings.language = language
    }
    settings.menu = defaults.object(forKey: "menuIndicator") as? Bool ?? true
    settings.dock = defaults.object(forKey: "dockIndicator") as? Bool ?? true
    // Old choices preselect the picker only. Every upgrade still requires confirmation.
    struct Previous: Decodable {
      let claude: Bool
      let codex: Bool
    }
    if let data = defaults.data(forKey: "liveSources"),
      let old = try? JSONDecoder().decode(Previous.self, from: data)
    {
      settings.providers = [
        "claude": old.claude, "codex": old.codex, "gemini": false, "grok": false,
      ]
    }
    return settings
  }
}
