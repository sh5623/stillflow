import AppKit

// Show one count per session asking for input. No text or system notifications.
@MainActor final class Attention: NSObject {
  private var item: NSStatusItem?
  private var count = QuestionCount.clear
  private var settings = Settings()
  var openTurn: (() -> Void)?
  var openSettings: (() -> Void)?

  private func text(_ ko: String, _ en: String) -> String { settings.language == "ko" ? ko : en }

  func configure(_ settings: Settings) {
    self.settings = settings
    refresh()
  }
  func update(_ count: QuestionCount) {
    guard self.count != count else { return }
    self.count = count
    refresh()
  }

  private func refresh() {
    let indicator = count.indicator
    NSApp.dockTile.badgeLabel = settings.dock && !indicator.isEmpty ? indicator : nil
    if !settings.menu || !settings.configured {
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
    var hint = "Stillflow"
    if count.confirmed > 0 {
      hint += text(" · 답변 필요 \(count.confirmed)건", " · Needs you (\(count.confirmed))")
    }
    if count.incomplete {
      hint += text(" · 일부 세션을 확인하지 못했어요", " · Some sessions could not be checked")
    }
    item?.button?.toolTip = hint
    item?.button?.setAccessibilityLabel(item?.button?.toolTip)
  }

  @objc private func clicked() {
    if NSApp.currentEvent?.type == .rightMouseUp
      || NSApp.currentEvent?.modifierFlags.contains(.control) == true
    {
      let menu = NSMenu()
      let label =
        count.confirmed > 0
        ? text("질문 보기", "Show questions") : text("Stillflow 열기", "Open Stillflow")
      for (name, action) in [
        (label, #selector(open)),
        (text("설정…", "Settings…"), #selector(preferences)),
        (text("Stillflow 종료", "Quit Stillflow"), #selector(quit)),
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
  @objc private func preferences() { openSettings?() }
  @objc private func quit() { NSApp.terminate(nil) }
}
