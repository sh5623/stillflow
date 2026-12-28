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
        observe(selection,live:live)
    }
    private lazy var attention=Attention()
    private var sampler:Task<Void,Never>?
    private var liveSample:(Date,PendingWork.Source)?
    private var recordSample:(Date,PendingWork.Source)?
    private var web:WKWebView!
    private var lock:InstanceLock?

    private var language: String {
        defaults.string(forKey:"language") ?? "en"
    }
    private func text(_ ko:String,_ en:String) -> String { language=="en" ? en : ko }
    private func observe(_ sources:Sources,live:LiveSources) {
        sampler?.cancel()
        attention.reset()
        recordSample=nil;liveSample=nil
        guard let feed=sessions else{return}
        let hasLive=live.claude || live.codex || live.orcaAgents || sources.orca
        let hasHistory=sources.orca || sources.ledgers
        var events=sources
        events.folder=nil;events.previousFolders=nil
        let history=Monitor(sources:events)
        sampler=Task { @MainActor [weak self] in
            while !Task.isCancelled {
                guard let self, self.sessions===feed else{return}
                if hasLive && (self.liveSample?.0.timeIntervalSinceNow ?? -99) < -6 {
                    let json=try? await feed.read()
                    guard !Task.isCancelled, self.sessions===feed else{return}
                    self.liveSample=json.flatMap{try? JSONDecoder().decode(PendingWork.Source.self,from:Data($0.utf8))}.map{(Date(),$0)}
                }
                if hasHistory && (self.recordSample?.0.timeIntervalSinceNow ?? -99) < -14 {
                    let data=try? await history.snapshot()
                    guard !Task.isCancelled,self.sessions===feed else{return}
                    let resolved=data.flatMap {try? InterviewBatches.decorate($0,sources:events,defaults:self.defaults,links:[:])}
                    self.recordSample=resolved.flatMap{try? JSONDecoder().decode(PendingWork.Source.self,from:$0)}.map{(Date(),$0)}
                }
                let manual=try? Data(contentsOf:self.directory.appendingPathComponent("Library.json"))
                let result=PendingWork(pulse:hasLive ? self.liveSample?.1:.empty,snapshot:hasHistory ? self.recordSample?.1:.empty,book:manual)
                let visible=ReminderState.viewed(active:NSApp.isActive, key:self.window.isKeyWindow, visible:self.window.isVisible && self.window.occlusionState.contains(.visible),minimized:self.window.isMiniaturized)
                self.attention.apply(result,foreground:visible)
                try? await Task.sleep(for:.seconds(8))
            }
        }
    }
    private func reveal(){
        if window.isMiniaturized {window.deminiaturize(nil)}
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
    }
    private func openTurn(){
        reveal()
        attention.clear()
        web?.evaluateJavaScript("window.dispatchEvent(new Event('stillflow-your-turn')); void 0")
    }
    @objc private func openSettings() {
        reveal()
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
            showStartupFailure()
            return
        }
        syncMenu()
        attention.openTurn={ [weak self] in self?.openTurn() }
        attention.openSettings={ [weak self] in self?.openSettings() }
        attention.start()
        if var saved=Preferences.load(defaults) {
            let memory=MemoryAccess.standard
            if saved.sources.folder == nil {
                do {
                    try memory.prepare(en:language=="en")
                    saved.sources.folder=memory.root.path
                    defaults.set(try JSONEncoder().encode(saved),forKey:"dashboard")
                } catch { /* Leave all existing feeds accessible. Sources offers retry. */ }
            } else if let path=saved.sources.folder, !memory.matches(path),
               URL(fileURLWithPath:path).resolvingSymlinksInPath().path==memory.root.path,
               FileManager.default.fileExists(atPath:memory.root.path),
               (try? memory.enableInPlace()) != nil {
                // The owner moved this collection and kept an alias for other readers.
                saved.sources.folder=memory.root.path
                saved.sources.previousFolders=[path]
                saved.writeFolder=nil
                if let encoded=try? JSONEncoder().encode(saved) {defaults.set(encoded,forKey:"dashboard")}
            }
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
        // A cold WebKit process can finish loading an empty document. Retry once,
        // and only if the application has never rendered any controls or content.
        Task { @MainActor [weak self] in
            try? await Task.sleep(for:.seconds(8))
            guard let self, let view=self.web, self.trusted(view.url),
                  let empty=try? await view.evaluateJavaScript(
                    "document.readyState === 'complete' && !document.querySelector('#root > *') && document.body.innerText.trim().length === 0"
                  ) as? Bool, empty else {return}
            view.reload()
        }
    }
    // A startup failure precedes the web view. Render a small branded
    // recovery page with no script handlers or private filesystem details.
    private func showStartupFailure() {
        let failure=WKWebView(frame:window.contentLayoutRect)
        let title=text("Stillflow를 시작할 수 없습니다","Stillflow couldn’t start")
        let hint=text("이 Mac의 저장 공간과 앱 데이터 폴더 접근 권한을 확인한 뒤 다시 여세요.","Check available storage and access to the app data folder, then reopen Stillflow.")
        failure.loadHTMLString("""
        <meta name="color-scheme" content="light dark">
        <style>body{display:grid;place-items:center;height:100vh;margin:0;background:#fcfdf9;color:#172820;font:16px/1.6 system-ui}main{max-width:430px;padding:32px}b{color:#12603e}h1{font-size:24px;line-height:1.35}@media(prefers-color-scheme:dark){body{background:#111b17;color:#eef6ed}b{color:#b7e1c4}}</style>
        <main><b>Stillflow</b><h1>\(title)</h1><p>\(hint)</p></main>
        """,baseURL:nil)
        window.title="Stillflow"
        window.contentView=failure
        window.setContentSize(NSSize(width:510,height:270))
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{ lock==nil || !attention.keepRunning }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool{
        if lock==nil {window.makeKeyAndOrderFront(nil);return true}
        reveal();return true
    }
    func applicationDidBecomeActive(_ notification:Notification){
        if lock != nil {Task {await attention.loadPermission()}}
    }
    func applicationWillTerminate(_ notification:Notification){
        if lock != nil {sampler?.cancel();attention.clear()}
    }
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
        let prefs=Preferences.load(defaults)
        let saved=prefs?.sources
        let builtin=MemoryAccess.standard.matches(saved?.folder) || prefs == nil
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
        let threadChecks=saved.map{ThreadQuestions.eligible($0,live)} ?? false
        return ["threadChecks":threadChecks,"claude":live.claude,"codex":live.codex,"orcaAgents":live.orcaAgents,"configured":saved != nil,"profiles":profiles,"profile":selected ?? (saved?.profile == nil && profiles.count==1 ? profiles[0]:""),
                "orca":saved?.orca ?? false,"ledgers":saved?.ledgers ?? false,"cli":Sources.hasCLI,"folder":builtin ? "builtin" : (saved?.folder == nil ? "" : "connected"),"manage":MemoryAccess.selected(prefs) != nil || builtin]
    }
    private func handle(_ command:String,_ body:[String:Any]) async throws ->Any {
        if (command=="openQuestion" || command=="markQuestion"), (body["id"] as? String)?.hasPrefix("decision:")==true {
            guard let active=monitor else{throw ContinuityError.stale}
            do {return try await InterviewBatches.handle(command,body,monitor:active,defaults:defaults){self.monitor===active}}
            catch ContinuityError.stale {return command=="openQuestion" ? ("stale" as Any) : (false as Any)}
        }
        let file=directory.appendingPathComponent("Library.json")
        switch command {
        case "attention": return await attention.change(body)
        case "agent":
            do { return try await hub.handle(body,en:language=="en") }
            catch let error as ContinuityError {return ["ok":false,"error":String(describing:error)] as [String:Any]}
            catch { return ["ok":false,"error":"unavailable"] as [String:Any] }
        case "copyReply":
            guard let text=body["text"] as? String,!text.isEmpty,text.utf8.count<=96000 else {return false}
            let pasteboard=NSPasteboard.general
            pasteboard.clearContents()
            return pasteboard.setString(text,forType:.string)
        case "questionReport":
            guard let active=monitor,let id=body["id"] as? String,id.hasPrefix("job:"),
                  let number=Int(id.dropFirst(4)),let expected=body["chat"] as? String else {throw ContinuityError.invalid}
            let text=try await QuestionRoute.readReport(defaults,number:number,expected:expected,event:body["event"] as? String)
            guard monitor===active else {throw ContinuityError.stale}
            return try labels.display(JSONSerialization.data(withJSONObject:["body":text]))
        case "markQuestion":
            guard let feed=sessions,let stamp=body["questionKey"]as? String,let id=body["id"]as? String,
                  let handled=body["handled"]as? Bool else{throw ContinuityError.stale}
            try await feed.markQuestion(id:id,stamp:stamp,handled:handled)
            return sessions===feed
        case "sessionHost":
            guard let feed=sessions else {throw ContinuityError.stale}
            let host=try await QuestionRoute.terminalWindow(body,sessions:feed){self.sessions===feed}
            return host.name
        case "findSlackOriginal":
            guard let source=monitor else{throw ContinuityError.stale}
            return try await hub.findOriginal(body,monitor:source,en:language=="en"){self.monitor===source}
        case "openQuestion":
            let feed=sessions
            let active=monitor
            do {
                if body["slackRoute"] != nil {
                    return try await SlackRouting.open(body,defaults:defaults){
                        self.monitor===active && self.sessions===feed
                    }
                }
                return try await QuestionRoute.open(body,defaults:defaults,sessions:feed){
                    self.monitor===active && self.sessions===feed
                }
            } catch let error as QuestionRoute.NavigationError {return error.rawValue}
            catch ContinuityError.stale {return "stale"}
        case "memory":
            guard let memory=MemoryAccess.selected(Preferences.load(defaults)) else {throw ContinuityError.unavailable}
            if body["op"] as? String=="folder" {
                NSWorkspace.shared.activateFileViewerSelecting([memory.root])
                return true
            }
            return try memory.handle(body,en:language=="en")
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
            if key=="builtin" || key.isEmpty {
                try MemoryAccess.standard.prepare(en:language=="en")
                folder=MemoryAccess.standard.root.path
            }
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
            var writable:String?
            if let folder, !MemoryAccess.standard.matches(folder), input["manage"] as? Bool==true {
                if Preferences.load(defaults)?.writeFolder != folder {
                    guard await hub.confirm(text("이 폴더에 새 지식을 저장할까요?","Save new knowledge in this folder?"),
                        text("분류 폴더와 편집 이력을 보관하는 숨김 폴더 .stillflow를 추가합니다. 기존 문서는 그대로 둡니다. 동기화나 자동화로 새 메모가 공유될 수 있습니다. 다른 도구가 inbox를 자동 처리하면 취소하세요.","Stillflow adds missing sections and .stillflow for history. Existing files stay in place. Notes may sync with others. Cancel if another tool automatically processes inbox.")+"\n\n"+folder,
                        text("이 폴더 사용","Use this folder"),language=="en")
                    else {throw ContinuityError.unavailable}
                }
                try MemoryAccess(root:URL(fileURLWithPath:folder,isDirectory:true)).enableInPlace()
                writable=folder
            }
            let previous=Preferences.load(defaults)?.sources
            let sources=Sources(orca:orca,ledgers:ledgers,folder:folder,previousFolders:previous?.folder==folder ? previous?.previousFolders:nil,profile:profile)
            var live=LiveSources(claude:input["claude"] as? Bool ?? false, codex:input["codex"] as? Bool ?? false,
                                 orcaAgents:input["orcaAgents"] as? Bool ?? false)
            if input["threadChecks"]as? Bool==true, orca {
                guard let binding=ThreadQuestions.binding(sources) else {throw ContinuityError.unavailable}
                live.threadChecks=binding
            }
            defaults.set(try JSONEncoder().encode(live),forKey:"liveSources")
            defaults.set(try JSONEncoder().encode(Preferences(sources:sources,landing:"flow",writeFolder:writable)),forKey:"dashboard")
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
            if let sample=try? JSONDecoder().decode(PendingWork.Source.self,from:Data(json.utf8)){liveSample=(Date(),sample)}
            return try labels.display(Data(json.utf8))
        case "snapshot":
            guard let monitor else {throw URLError(.resourceUnavailable)}
            let raw=try await monitor.snapshot()
            guard self.monitor===monitor else{throw URLError(.cancelled)}
            let routes=await InterviewBatches.links(raw,sources:monitor.sources,defaults:defaults)
            guard self.monitor===monitor else{throw URLError(.cancelled)}
            await sessions?.registerInterviews(routes)
            let data=try InterviewBatches.decorate(raw,sources:monitor.sources,defaults:defaults,links:routes)
            guard self.monitor===monitor else{throw URLError(.cancelled)}
            if let sample=try? JSONDecoder().decode(PendingWork.Source.self,from:data){recordSample=(Date(),sample)}
            return try labels.display(data)
        default:throw URLError(.unsupportedURL)
        }
    }
}
