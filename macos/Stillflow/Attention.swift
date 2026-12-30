import AppKit
import UserNotifications

@MainActor final class Attention: NSObject, UNUserNotificationCenterDelegate {
  private let defaults = UserDefaults.standard
  private let center = UNUserNotificationCenter.current()
  private var item: NSStatusItem?
  private var ledger = ReminderState()
  private var count = 0
  private var partial = false
  private var permission: UNAuthorizationStatus = .notDetermined
  private var previousCount: Int?
  private var banners = false
  private var lastResult = ""
  private let testID = "stillflow.reply-test"
  private let noticeID = "stillflow.your-turn"
  var openTurn: (() -> Void)?
  var openSettings: (() -> Void)?
  var botNotices: Bool { defaults.object(forKey: "botNotices") as? Bool ?? true }
  var enabled: Bool { defaults.object(forKey: "notifyReplies") as? Bool ?? true }
  var menuVisible: Bool { defaults.object(forKey: "menuIndicator") as? Bool ?? true }
  var keepRunning: Bool { menuVisible && (defaults.object(forKey: "keepRunning") as? Bool ?? true) }
  var dock: Bool { defaults.object(forKey: "dockIndicator") as? Bool ?? true }
  private func l(_ ko: String, _ en: String) -> String {
    defaults.string(forKey: "language") == "ko" ? ko : en
  }
  func start() {
    center.delegate = self
    refreshMenu()
    Task { await loadPermission() }
  }
  func loadPermission() async {
    let current = await center.notificationSettings()
    permission = current.authorizationStatus
    banners = current.alertSetting == .enabled && current.alertStyle != .none
    refreshMenu()
  }
  func settings() -> [String: Any] {
    let status =
      permission == .denied ? "denied" : permission == .notDetermined ? "unknown" : "allowed"
    return [
      "banners": banners, "lastResult": lastResult, "permission": status,
      "notices": enabled && status == "allowed", "menu": menuVisible,
      "dock": dock, "background": keepRunning, "bots": botNotices,
    ]
  }
  func change(_ body: [String: Any]) async -> [String: Any] {
    let value = body["value"] as? Bool ?? false
    switch body["option"] as? String {
    case "notices":
      if value && permission == .notDetermined {
        _ = try? await center.requestAuthorization(options: [.alert, .sound])
      }
      defaults.set(value, forKey: "notifyReplies")
      if !value { clear() }
    case "test":
      await loadPermission()
      if enabled && permission == .authorized {
        let test = UNMutableNotificationContent()
        test.title = l("Stillflow 알림 테스트", "Stillflow notification test")
        test.body = l("새 답변 요청이 생기면 이곳에 건수만 표시됩니다.", "New requests show only a count here.")
        test.sound = .default
        do {
          try await center.add(
            UNNotificationRequest(identifier: testID, content: test, trigger: nil))
          lastResult = "testSent"
          try? await Task.sleep(for: .milliseconds(650))
          if await center.deliveredNotifications().contains(where: {
            $0.request.identifier == testID
          }) {
            lastResult = "testDelivered"
          }
        } catch { lastResult = "failed" }
      } else {
        lastResult = "disabled"
      }
    case "permissions":
      if let url = URL(
        string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension")
      {
        NSWorkspace.shared.open(url)
      }
    case "bots": defaults.set(value, forKey: "botNotices")
    case "menu": defaults.set(value, forKey: "menuIndicator")
    case "background": defaults.set(value, forKey: "keepRunning")
    case "dock": defaults.set(value, forKey: "dockIndicator")
    default: break
    }
    await loadPermission()
    return settings()
  }
  func reset() {
    ledger = ReminderState()
    count = 0
    partial = false
    previousCount = nil
    clear()
    refreshMenu()
  }
  func refreshMenu() {
    let indicator = (count > 0 ? String(count) : "") + (partial ? "?" : "")
    NSApp.dockTile.badgeLabel = dock && !indicator.isEmpty ? indicator : nil
    if !menuVisible {
      if let item {
        NSStatusBar.system.removeStatusItem(item)
        self.item = nil
      }
      return
    }
    if item == nil {
      let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
      let image =
        Bundle.main.url(forResource: "MenuIcon", withExtension: "svg").flatMap {
          NSImage(contentsOf: $0)
        } ?? NSImage(systemSymbolName: "tray", accessibilityDescription: "Stillflow")
      image?.size = NSSize(width: 18, height: 18)
      image?.isTemplate = true
      status.button?.image = image
      status.button?.imagePosition = .imageLeading
      status.button?.target = self
      status.button?.action = #selector(clicked)
      status.button?.sendAction(on: [.leftMouseUp, .rightMouseUp])
      item = status
    }
    item?.button?.title = indicator.isEmpty ? "" : " " + indicator
    item?.button?.toolTip = l("Stillflow · 내 차례 ", "Stillflow · Your turn ") + String(count)
      + (partial ? l(" · 일부 기록 미확인", " · Some records could not be checked") : "")
    item?.button?.setAccessibilityLabel(item?.button?.toolTip)
  }
  @objc private func clicked() {
    if NSApp.currentEvent?.type == .rightMouseUp
      || NSApp.currentEvent?.modifierFlags.contains(.control) == true
    {
      let menu = NSMenu()
      for (name, action) in [
        (l("내 차례 열기", "Open Your turn"), #selector(open)),
        (l("알림 설정…", "Notification settings…"), #selector(configure)),
        (l("Stillflow 종료", "Quit Stillflow"), #selector(quit)),
      ] {
        let option = menu.addItem(withTitle: name, action: action, keyEquivalent: "")
        option.target = self
      }
      if let button = item?.button {
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: button.bounds.minY), in: button)
      }
    } else {
      open()
    }
  }
  @objc private func open() { openTurn?() }
  @objc private func configure() { openSettings?() }
  @objc private func quit() { NSApp.terminate(nil) }
  func clear() {
    center.removePendingNotificationRequests(withIdentifiers: [noticeID])
    center.removeDeliveredNotifications(withIdentifiers: [noticeID])
  }
  func apply(_ result: PendingWork, foreground: Bool) {
    let outcome = ledger.update(result, now: Date(), visible: foreground, botNotices: botNotices)
    count = outcome.count
    if count != previousCount || partial != result.partial {
      partial = result.partial
      previousCount = count
      refreshMenu()
      if count == 0 { clear() }
    }
    guard outcome.alert && !foreground else { return }
    guard enabled && permission == .authorized else {
      lastResult = "disabled"
      return
    }
    let body = UNMutableNotificationContent()
    body.title = l("내 차례", "Your turn")
    body.body = l(
      "답변이 필요한 일이 " + String(count) + "건 있습니다. 눌러서 확인하세요.",
      count == 1
        ? "One task needs a reply. Open Stillflow to review it."
        : String(count) + " tasks need a reply. Open Stillflow to review them.")
    body.sound = .default
    let notification = UNNotificationRequest(identifier: noticeID, content: body, trigger: nil)
    Task { @MainActor in
      do {
        try await center.add(notification)
        lastResult = "sent"
      } catch { lastResult = "failed" }
    }
  }
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .list, .sound])
  }
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    if response.actionIdentifier == UNNotificationDefaultActionIdentifier {
      Task { @MainActor [weak self] in self?.openTurn?() }
    }
    completionHandler()
  }
}
