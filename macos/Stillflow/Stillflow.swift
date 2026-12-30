import AppKit
import WebKit

// Only the bundled page can access the read-only source bridge.
@main @MainActor
final class Stillflow: NSObject, NSApplicationDelegate, WKURLSchemeHandler,
  WKScriptMessageHandlerWithReply, WKNavigationDelegate
{
  static func main() {
    let app = NSApplication.shared
    let delegate = Stillflow()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { app.run() }
  }
  let window = NSWindow(
    contentRect: NSRect(x: 0, y: 0, width: 1280, height: 810),
    styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
  let resources = Bundle.main.resourceURL!.appendingPathComponent("Dashboard")
  let directory = URL.applicationSupportDirectory.appendingPathComponent(
    "Stillflow", isDirectory: true)
  let defaults = UserDefaults.standard

  private var settings = Settings.load(.standard)
  private lazy var history = TaskHistory(directory: directory)
  private var sessions: SessionFeed?
  private let attention = Attention()
  private var sampler: Task<Void, Never>?
  private var lastSample: Date?
  private var displayed: [String: Destination] = [:]
  private var web: WKWebView!
  private var lock: InstanceLock?

  private func text(_ ko: String, _ en: String) -> String { settings.language == "ko" ? ko : en }
  private func configure(_ saved: Settings) {
    settings = saved
    syncMenu()
    switch settings.theme {
    case "dark": window.appearance = NSAppearance(named: .darkAqua)
    case "light": window.appearance = NSAppearance(named: .aqua)
    default: window.appearance = nil
    }
    attention.configure(saved)
  }
  private func observe() {
    sampler?.cancel()
    sessions?.invalidate()
    sessions = nil
    displayed.removeAll()
    lastSample = nil
    attention.update(.clear)
    guard !settings.selected.isEmpty else { return }
    let feed = SessionFeed(selected: settings.selected)
    sessions = feed
    guard settings.menu || settings.dock else { return }
    // Keep the count current when the window is closed or WebKit is throttled.
    sampler = Task { @MainActor [weak self] in
      while !Task.isCancelled {
        guard let self, self.sessions === feed else { return }
        if (self.lastSample?.timeIntervalSinceNow ?? -99) < -6 {
          _ = try? await self.refresh(feed)
        }
        try? await Task.sleep(for: .seconds(8))
      }
    }
  }
  private func refresh(_ feed: SessionFeed) async throws -> (Frame, Int) {
    do {
      let frame = try await feed.read()
      guard sessions === feed else { throw SourceError.stale }
      lastSample = Date()
      attention.update(frame.count)
      let revision = await history.merge(frame.summaries)
      guard sessions === feed else { throw SourceError.stale }
      return (frame, revision)
    } catch {
      if sessions === feed {
        displayed.removeAll()
        attention.update(.unknown)
      }
      throw error
    }
  }

  private func reveal() {
    if window.isMiniaturized { window.deminiaturize(nil) }
    window.makeKeyAndOrderFront(nil)
    NSApp.activate()
  }
  private func openTurn() {
    reveal()
    web?.evaluateJavaScript("window.dispatchEvent(new Event('stillflow-your-turn')); void 0")
  }
  @objc private func openSettings() {
    reveal()
    web?.evaluateJavaScript("window.dispatchEvent(new Event('stillflow-settings')); void 0")
  }
  private func syncMenu() {
    let bar = NSMenu()
    func menu(_ title: String, _ commands: [(String, Selector, String)]) {
      let item = bar.addItem(withTitle: title, action: nil, keyEquivalent: "")
      let sub = NSMenu(title: title)
      item.submenu = sub
      for (label, action, key) in commands {
        sub.addItem(withTitle: label, action: action, keyEquivalent: key)
      }
    }
    menu(
      "Stillflow",
      [
        (text("설정…", "Settings…"), #selector(openSettings), ","),
        (text("Stillflow 종료", "Quit Stillflow"), #selector(NSApplication.terminate(_:)), "q"),
      ])
    menu(
      text("편집", "Edit"),
      [
        (text("실행 취소", "Undo"), Selector(("undo:")), "z"),
        (text("잘라내기", "Cut"), #selector(NSText.cut(_:)), "x"),
        (text("복사", "Copy"), #selector(NSText.copy(_:)), "c"),
        (text("붙여넣기", "Paste"), #selector(NSText.paste(_:)), "v"),
        (text("전체 선택", "Select All"), #selector(NSText.selectAll(_:)), "a"),
      ])
    menu(
      text("윈도우", "Window"),
      [
        (text("최소화", "Minimize"), #selector(NSWindow.performMiniaturize(_:)), "m"),
        (text("닫기", "Close"), #selector(NSWindow.performClose(_:)), "w"),
      ])
    NSApp.mainMenu = bar
  }
  func applicationDidFinishLaunching(_ n: Notification) {
    do {
      guard let handle = try InstanceLock(directory: directory) else {
        NSRunningApplication.runningApplications(
          withBundleIdentifier: Bundle.main.bundleIdentifier!
        )
        .first { $0.processIdentifier != ProcessInfo.processInfo.processIdentifier }?.activate(
          options: [])
        NSApp.terminate(nil)
        return
      }
      lock = handle
    } catch {
      showStartupFailure()
      return
    }
    attention.openTurn = { [weak self] in self?.openTurn() }
    attention.openSettings = { [weak self] in self?.openSettings() }
    configure(settings)
    observe()
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.setURLSchemeHandler(self, forURLScheme: "workbrain")
    config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "brain")
    web = WKWebView(frame: window.contentLayoutRect, configuration: config)
    web.navigationDelegate = self
    window.title = "Stillflow"
    window.contentView = web
    window.isReleasedWhenClosed = false
    window.contentMinSize = NSSize(width: 860, height: 540)
    window.center()
    window.setFrameAutosaveName("Stillflow")
    web.load(URLRequest(url: URL(string: "workbrain://app/#stillflow")!))
    window.makeKeyAndOrderFront(nil)
    NSApp.activate()
    // A cold WebKit process can finish loading an empty document. Retry once,
    // and only if the application has never rendered any controls or content.
    Task { @MainActor [weak self] in
      try? await Task.sleep(for: .seconds(8))
      guard let self, let view = self.web, self.trusted(view.url),
        let empty = try? await view.evaluateJavaScript(
          "document.readyState === 'complete' && !document.querySelector('#root > *') && document.body.innerText.trim().length === 0"
        ) as? Bool, empty
      else { return }
      view.reload()
    }
  }
  // A startup failure precedes the web view. Render a small branded
  // recovery page with no script handlers or private filesystem details.
  private func showStartupFailure() {
    let failure = WKWebView(frame: window.contentLayoutRect)
    let title = text("Stillflow를 시작할 수 없습니다", "Stillflow couldn’t start")
    let hint = text(
      "이 Mac의 저장 공간과 앱 데이터 폴더 접근 권한을 확인한 뒤 다시 여세요.",
      "Check available storage and access to the app data folder, then reopen Stillflow.")
    failure.loadHTMLString(
      """
      <meta name="color-scheme" content="light dark">
      <style>body{display:grid;place-items:center;height:100vh;margin:0;background:#fcfdf9;color:#172820;font:16px/1.6 system-ui}main{max-width:430px;padding:32px}b{color:#12603e}h1{font-size:24px;line-height:1.35}@media(prefers-color-scheme:dark){body{background:#111b17;color:#eef6ed}b{color:#b7e1c4}}</style>
      <main><b>Stillflow</b><h1>\(title)</h1><p>\(hint)</p></main>
      """, baseURL: nil)
    window.title = "Stillflow"
    window.contentView = failure
    window.setContentSize(NSSize(width: 510, height: 270))
    window.center()
    window.makeKeyAndOrderFront(nil)
    NSApp.activate()
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    // The Dock icon can reopen a configured window even with both counts hidden.
    lock == nil || !settings.configured
  }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    if lock == nil {
      window.makeKeyAndOrderFront(nil)
      return true
    }
    reveal()
    return true
  }
  func applicationWillTerminate(_ notification: Notification) {
    sampler?.cancel()
    sessions?.invalidate()
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }
  private func trusted(_ url: URL?) -> Bool {
    url?.scheme == "workbrain" && url?.host == "app" && url?.path == "/" && url?.query == nil
  }
  func webView(
    _ view: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
  ) {
    let url = action.request.url
    if trusted(url), action.targetFrame?.isMainFrame == true {
      decisionHandler(.allow)
      return
    }
    decisionHandler(.cancel)
  }
  func webView(_ view: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url, url.host == "app",
      url.path.range(of: #"^/(assets/[A-Za-z0-9_.-]+)?$"#, options: .regularExpression) != nil
    else {
      task.didFailWithError(URLError(.badURL))
      return
    }
    let file = resources.appendingPathComponent(
      url.path == "/" ? "index.html" : String(url.path.dropFirst()))
    let mime = [
      "js": "text/javascript", "html": "text/html; charset=utf-8", "css": "text/css",
      "woff2": "font/woff2", "woff": "font/woff", "jpg": "image/jpeg", "svg": "image/svg+xml",
      "png": "image/png",
    ]
    guard let type = mime[file.pathExtension], let data = try? Data(contentsOf: file) else {
      task.didFailWithError(URLError(.fileDoesNotExist))
      return
    }
    let headers = [
      "Content-Type": type, "Access-Control-Allow-Origin": "*",
      "Content-Security-Policy":
        "default-src 'none'; script-src workbrain:; style-src workbrain: 'unsafe-inline'; img-src workbrain: data:; font-src workbrain:; base-uri 'none'; form-action 'none'",
    ]
    task.didReceive(
      HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: headers)!)
    task.didReceive(data)
    task.didFinish()
  }
  func webView(_ view: WKWebView, stop task: WKURLSchemeTask) {}
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage,
    replyHandler: @escaping @MainActor (Any?, String?) -> Void
  ) {
    guard message.frameInfo.isMainFrame, trusted(message.frameInfo.request.url),
      let body = message.body as? [String: Any], let command = body["command"] as? String
    else {
      replyHandler(nil, text("잘못된 요청입니다.", "Invalid request."))
      return
    }
    Task {
      do { replyHandler(try await handle(command, body), nil) } catch {
        replyHandler(nil, text("지금은 새로 고칠 수 없습니다.", "Could not refresh right now."))
      }
    }
  }

  private func handle(_ command: String, _ body: [String: Any]) async throws -> Any {
    switch command {
    case "settings":
      return settings.object
    case "configure":
      let saved = try Settings.save(body, to: defaults)
      let changed =
        !settings.configured || settings.selected != saved.selected
        || (settings.menu || settings.dock) != (saved.menu || saved.dock)
      configure(saved)
      if changed { observe() }
      return saved.object
    case "live":
      guard let feed = sessions else { throw SourceError.unavailable }
      let (frame, revision) = try await refresh(feed)
      guard sessions === feed else { throw SourceError.stale }
      displayed = frame.targets
      return try frame.liveJSON(historyRevision: revision)
    case "history":
      guard let feed = sessions else { return ["rows": []] }
      let records = try await history.rows(settings.selected)
      guard sessions === feed else { throw SourceError.stale }
      return ["rows": records.map(\.object)]
    case "openSession":
      guard let feed = sessions, let id = body["id"] as? String,
        let target = displayed[id]
      else { return OpenResult.unavailable.rawValue }
      return ((try? await feed.open(id, expected: target)) ?? .unavailable).rawValue
    default: throw SourceError.invalid
    }
  }
}
