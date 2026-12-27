import AppKit
import WebKit

// Only the bundled page can access the read-only source bridge.
@main @MainActor
final class Stillflow:NSObject,NSApplicationDelegate,WKURLSchemeHandler,WKScriptMessageHandlerWithReply,WKNavigationDelegate {
    static func main() {
        let app=NSApplication.shared
        let delegate=Stillflow()
        app.delegate=delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate){app.run()}
    }
    let window=NSWindow(contentRect:NSRect(x:0,y:0,width:1280,height:810),
        styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
    let resources=Bundle.main.resourceURL!.appendingPathComponent("Dashboard")
    let directory=URL.applicationSupportDirectory.appendingPathComponent("Stillflow",isDirectory:true)
    let defaults=UserDefaults.standard
    private lazy var hub=AgentHub(directory:directory,defaults:defaults,window:window)
    private var chosen:(token:String, path:String)?
    private var monitor:Monitor?
    private var sessions:SessionFeed?
    private var profileKeys = [String: String]()
    private var labels = BotLabels(names: [])
    private func updateSources(_ selection:Sources, live:LiveSources) {
        labels = BotLabels.local(defaults)
        monitor=Monitor(sources:selection)
        sessions=SessionFeed(selection,options:live)
    }
    private var web:WKWebView!
    private var lock:InstanceLock?

    private var language: String {
        defaults.string(forKey:"language") ?? "en"
    }
    private func text(_ ko:String,_ en:String) -> String { language=="en" ? en : ko }
    @objc private func openSettings() {
        window.makeKeyAndOrderFront(nil)
        web?.evaluateJavaScript("window.dispatchEvent(new Event('stillflow-settings')); void 0")
    }
    private func syncMenu() {
        let bar=NSMenu()
        func menu(_ title:String,_ commands:[(String,Selector,String)]) {
            let item=bar.addItem(withTitle:title,action:nil,keyEquivalent:"")
            let sub=NSMenu(title:title)
            item.submenu=sub
            for (label,action,key) in commands{sub.addItem(withTitle:label,action:action,keyEquivalent:key)}
        }
        menu("Stillflow",[(text("설정…","Settings…"),#selector(openSettings),","),
                         (text("Stillflow 종료","Quit Stillflow"),#selector(NSApplication.terminate(_:)),"q")])
        menu(text("편집","Edit"),[(text("실행 취소","Undo"),Selector(("undo:")),"z"),(text("잘라내기","Cut"),#selector(NSText.cut(_:)),"x"),
                    (text("복사","Copy"),#selector(NSText.copy(_:)),"c"),(text("붙여넣기","Paste"),#selector(NSText.paste(_:)),"v"),
                    (text("전체 선택","Select All"),#selector(NSText.selectAll(_:)),"a")])
        menu(text("윈도우","Window"),[(text("최소화","Minimize"),#selector(NSWindow.performMiniaturize(_:)),"m"),(text("닫기","Close"),#selector(NSWindow.performClose(_:)),"w")])
        NSApp.mainMenu=bar
    }
    func applicationDidFinishLaunching(_ n:Notification) {
        do {
            guard let handle=try InstanceLock(directory:directory) else {
                NSRunningApplication.runningApplications(withBundleIdentifier:Bundle.main.bundleIdentifier!)
                    .first{$0.processIdentifier != ProcessInfo.processInfo.processIdentifier}?.activate(options:[])
                NSApp.terminate(nil);return
            }
            lock=handle
        } catch {
            NSAlert(error:error).runModal()
            NSApp.terminate(nil);return
        }
        syncMenu()
        if let saved=Preferences.load(defaults) {
            updateSources(saved.sources,live:LiveSources.load(defaults))
        }
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.setURLSchemeHandler(self,forURLScheme:"workbrain")
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"brain")
        web=WKWebView(frame:window.contentLayoutRect,configuration:config)
        web.navigationDelegate=self
        window.title="Stillflow";window.contentView=web;window.isReleasedWhenClosed=false
        window.contentMinSize=NSSize(width:860,height:540)
        window.center();window.setFrameAutosaveName("Stillflow")
        web.load(URLRequest(url:URL(string:"workbrain://app/#stillflow")!))
        window.makeKeyAndOrderFront(nil);NSApp.activate(ignoringOtherApps:true)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{ true }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){webView.reload()}
    private func trusted(_ url:URL?)->Bool {
        url?.scheme=="workbrain" && url?.host=="app" && url?.path=="/" && url?.query==nil
    }
    func webView(_ view:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping @MainActor (WKNavigationActionPolicy)->Void) {
        let url=action.request.url
        if trusted(url),action.targetFrame?.isMainFrame==true{decisionHandler(.allow);return}
        if action.navigationType == .linkActivated,let url,url.scheme=="https",url.host?.hasSuffix(".slack.com")==true,
           url.user==nil,url.password==nil,url.port==nil,url.path.hasPrefix("/archives/") || url.path.hasPrefix("/client/"){
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }
    func webView(_ view:WKWebView,start task:WKURLSchemeTask){
        guard let url=task.request.url,url.host=="app",
              url.path.range(of:#"^/(agent\.svg|assets/[A-Za-z0-9_.-]+)?$"#,options:.regularExpression) != nil
        else{task.didFailWithError(URLError(.badURL));return}
        let file=resources.appendingPathComponent(url.path=="/" ? "index.html":String(url.path.dropFirst()))
        let mime=["js":"text/javascript","html":"text/html; charset=utf-8","css":"text/css",
                  "woff2":"font/woff2","woff":"font/woff","jpg":"image/jpeg","svg":"image/svg+xml","png":"image/png"]
        guard let type=mime[file.pathExtension],let data=try? Data(contentsOf:file) else{task.didFailWithError(URLError(.fileDoesNotExist));return}
        let headers=["Content-Type":type,"Access-Control-Allow-Origin":"*",
                     "Content-Security-Policy":"default-src 'none'; script-src workbrain:; style-src workbrain: 'unsafe-inline'; img-src workbrain: data:; font-src workbrain:; base-uri 'none'; form-action 'none'"]
        task.didReceive(HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:headers)!)
        task.didReceive(data);task.didFinish()
    }
    func webView(_ view:WKWebView,stop task:WKURLSchemeTask){}
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor (Any?,String?)->Void){
        guard message.frameInfo.isMainFrame,trusted(message.frameInfo.request.url),
              let body=message.body as? [String:Any],let command=body["command"] as? String
        else {replyHandler(nil,text("잘못된 요청입니다.","Invalid request."));return}
        Task {
            do { replyHandler(try await handle(command,body),nil) }
            catch {replyHandler(nil,text("기록과 접근 권한을 확인하세요.","Check your records and file access."))}
        }
    }
    func sourceInfo()->[String:Any] {
        let saved=Preferences.load(defaults)?.sources
        // Web content sees session-local keys, never the profile directory names.
        let folders = Sources.profiles
        let profiles = folders.map { folder -> String in
            if let key = profileKeys[folder] { return key }
            let key = UUID().uuidString
            profileKeys[folder] = key
            return key
        }
        let selected = saved?.profile.flatMap { folders.contains($0) ? profileKeys[$0] : nil }
        let live=LiveSources.load(defaults)
        return ["claude":live.claude,"codex":live.codex,"orcaAgents":live.orcaAgents,"configured":saved != nil,"profiles":profiles,"profile":selected ?? (saved?.profile == nil && profiles.count==1 ? profiles[0]:""),
                "orca":saved?.orca ?? false,"ledgers":saved?.ledgers ?? false,"cli":Sources.hasCLI,"folder":saved?.folder == nil ? "" : "connected"]
    }
    private func handle(_ command:String,_ body:[String:Any]) async throws ->Any {
        let file=directory.appendingPathComponent("Library.json")
        switch command {
        case "agent":
            do { return try await hub.handle(body,en:language=="en") }
            catch let error as ContinuityError {return ["ok":false,"error":String(describing:error)] as [String:Any]}
            catch { return ["ok":false,"error":"unavailable"] as [String:Any] }
        case "copyReply":
            guard let text=body["text"] as? String,!text.isEmpty,text.utf8.count<=96000 else {return false}
            let pasteboard=NSPasteboard.general
            pasteboard.clearContents()
            return pasteboard.setString(text,forType:.string)
        case "openQuestion":
            let feed=sessions
            let active=monitor
            return try await QuestionRoute.open(body,defaults:defaults,sessions:feed){
                self.monitor===active && self.sessions===feed
            }
        case "sources":return sourceInfo()
        case "library":
            guard FileManager.default.fileExists(atPath:file.path) else{return NSNull()}
            let bytes=try Data(contentsOf:file)
            if let json=try? JSONSerialization.jsonObject(with:bytes) as? [String:Any],
               let locale=json["language"] as? String, ["ko","en"].contains(locale), locale != language {
                defaults.set(locale,forKey:"language")
                syncMenu()
            }
            guard let value=String(data:bytes,encoding:.utf8) else { throw URLError(.cannotDecodeContentData) }
            return value
        case "store":
            guard let value=body["value"] as? String,value.utf8.count<=8*1024*1024,
                  let json=try JSONSerialization.jsonObject(with:Data(value.utf8)) as? [String:Any],
                  json["version"] as? Int==1,json["tasks"] is [Any] else{throw URLError(.badURL)}
            guard let locale=json["language"] as? String, ["ko","en"].contains(locale) else {throw URLError(.badURL)}
            try Data(value.utf8).write(to:file,options:.atomic)
            if locale != language {
                defaults.set(locale,forKey:"language")
                syncMenu()
            }
            return true
        case "choose":
            let panel=NSOpenPanel()
            panel.canChooseDirectories=true;panel.canChooseFiles=false;panel.allowsMultipleSelection=false
            panel.message=text("Stillflow에서 문서를 읽을 지식 폴더를 선택하세요.","Choose a knowledge folder to read in Stillflow.")
            guard await panel.beginSheetModal(for:window) == .OK,let url=panel.url else{return ""}
            let token=UUID().uuidString
            chosen=(token,url.path)
            return token
        case "configure":
            guard let input=body["values"] as? [String:Any],let key=input["folder"] as? String,
                  let orca=input["orca"] as? Bool,let ledgers=input["ledgers"] as? Bool,
                  let name=input["profile"] as? String else {throw URLError(.badURL)}
            let folder:String?
            if key.isEmpty { folder=nil }
            else if key=="connected",let saved=Preferences.load(defaults)?.sources.folder { folder=saved }
            else if let choice=chosen,key==choice.token { folder=choice.path }
            else { throw URLError(.badURL) }
            var profile: String?
            if (orca || ledgers) && !name.isEmpty {
                guard let folder = Sources.profiles.first(where: { profileKeys[$0] == name }) else {
                    throw URLError(.badURL)
                }
                profile = folder
            }
            if profile==nil && (ledgers || (orca && !Sources.profiles.isEmpty)){throw URLError(.badURL)}
            let sources=Sources(orca:orca,ledgers:ledgers,folder:folder,profile:profile)
            let live=LiveSources(claude:input["claude"] as? Bool ?? false, codex:input["codex"] as? Bool ?? false,
                                 orcaAgents:input["orcaAgents"] as? Bool ?? false)
            defaults.set(try JSONEncoder().encode(live),forKey:"liveSources")
            defaults.set(try JSONEncoder().encode(Preferences(sources:sources,landing:"flow")),forKey:"dashboard")
            chosen=nil;updateSources(sources,live:live)
            return sourceInfo()
        case "reveal":
            guard let monitor, let id = body["id"] as? String,
                  let file = await monitor.location(of: id), self.monitor === monitor
            else { throw URLError(.fileDoesNotExist) }
            NSWorkspace.shared.activateFileViewerSelecting([file])
            return true
        case "pulse":
            guard let sessions else { throw URLError(.resourceUnavailable) }
            let json=try await sessions.read()
            guard self.sessions===sessions else{throw URLError(.cancelled)}
            return try labels.display(Data(json.utf8))
        case "snapshot":
            guard let monitor else {throw URLError(.resourceUnavailable)}
            let data=try await monitor.snapshot()
            guard self.monitor===monitor else{throw URLError(.cancelled)}
            return try labels.display(data)
        default:throw URLError(.unsupportedURL)
        }
    }
}
