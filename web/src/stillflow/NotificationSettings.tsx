import { Bell } from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { request } from "@/desktop/bridge";
import type { Localize } from "./Forms";
type Settings = {
  permission: "unknown" | "allowed" | "denied";
  notices: boolean;
  banners?: boolean;
  lastResult?: string;
  bots: boolean;
  menu: boolean;
  dock: boolean;
  background: boolean;
};
export function NotificationSettings({
  l,
  linked,
  compact = false,
}: {
  l: Localize;
  linked: boolean;
  compact?: boolean;
}) {
  const [prefs, set] = useState<Settings>();
  const [error, fail] = useState(false);
  const [busy, wait] = useState(false);
  const gate = useRef(false);
  async function change(option?: string, value?: boolean) {
    if (gate.current) return;
    gate.current = true;
    wait(true);
    fail(false);
    try {
      set(await request<Settings>("attention", option ? { option, value } : {}));
    } catch {
      fail(true);
    } finally {
      gate.current = false;
      wait(false);
    }
  }
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void change();
    };
    void change();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  if (!prefs)
    return error && !compact ? (
      <small>{l("알림 설정을 불러올 수 없습니다.", "Notification settings unavailable.")}</small>
    ) : null;
  const toggle = (
    key: "notices" | "menu" | "dock" | "background" | "bots",
    ko: string,
    en: string,
  ) => (
    <label className="sf-switch">
      <input
        type="checkbox"
        checked={prefs[key]}
        disabled={busy}
        onChange={(e) => void change(key, e.target.checked)}
      />
      {l(ko, en)}
    </label>
  );
  const prompt = (
    <button
      type="button"
      className="sf-soft"
      disabled={busy}
      onClick={() => void change("notices", true)}
    >
      <Bell />
      {l("내 차례 알림 켜기", "Enable reply notifications")}
    </button>
  );
  if (compact)
    return prefs.permission === "unknown" ? (
      <div className="sf-alert-hint">
        {prompt}
        <small>
          {l(
            "다른 앱을 사용하는 동안 새로 답할 일만 알려드립니다.",
            "Get notified of new requests while using another app.",
          )}
        </small>
      </div>
    ) : null;
  return (
    <section className="sf-alert-settings">
      <strong>
        <Bell />
        {l("내 차례 알림", "Reply notifications")}
      </strong>
      <small>
        {l(
          "다른 앱을 사용하는 동안 새 요청 건수만 알려드립니다. 업무명과 질문 내용은 표시하지 않습니다.",
          "While using another app, see only counts. Task and question text stays private.",
        )}
      </small>
      {prefs.permission === "unknown" ? (
        prompt
      ) : prefs.permission === "denied" ? (
        <button type="button" className="sf-soft" onClick={() => void change("permissions")}>
          {l("macOS에서 알림 허용", "Allow notifications in macOS")}
        </button>
      ) : (
        toggle("notices", "macOS 알림", "macOS notifications")
      )}
      {prefs.notices && (
        <>
          <button
            className="sf-soft"
            type="button"
            disabled={busy}
            onClick={() => void change("test")}
          >
            {l("알림 테스트", "Test notification")}
          </button>
          {prefs.banners === false && (
            <button className="sf-soft" type="button" onClick={() => void change("permissions")}>
              {l("macOS에서 배너 켜기", "Enable banners in macOS")}
            </button>
          )}
          {prefs.lastResult === "testDelivered" && (
            <small role="status">
              {l(
                "알림 센터에서 확인했습니다. 배너가 보이지 않으면 집중 모드와 알림 스타일을 확인하세요.",
                "Found in Notification Center. If no banner appeared, check Focus and alert style.",
              )}
            </small>
          )}
          {prefs.lastResult === "testSent" && (
            <small role="status">
              {l("macOS에 테스트 알림을 요청했습니다.", "Test request accepted by macOS.")}
            </small>
          )}
          {prefs.lastResult === "failed" && (
            <small role="alert">
              {l(
                "알림 전송에 실패했습니다. macOS 알림 설정을 확인하세요.",
                "Delivery failed. Check macOS notification settings.",
              )}
            </small>
          )}
        </>
      )}
      {prefs.notices &&
        linked &&
        toggle("bots", "연결된 봇 업무도 알림", "Include connected bot tasks")}
      {toggle("menu", "메뉴 막대에 대기 건수 표시", "Show a count in the menu bar")}
      {toggle("dock", "Dock 아이콘에 대기 건수 표시", "Show a count on the Dock icon")}
      {prefs.menu &&
        toggle("background", "창을 닫아도 계속 확인", "Keep checking after closing the window")}
      {prefs.background && (
        <small>
          {l(
            "메뉴 막대 아이콘을 누르면 내 차례가 열립니다. 완전히 종료하려면 ⌘Q를 누르세요.",
            "Click the menu bar icon for Your turn. Quit with ⌘Q to stop checking.",
          )}
        </small>
      )}
      {error && (
        <small role="alert">
          {l("알림 권한을 확인하세요.", "Check macOS notification permissions.")}
        </small>
      )}
    </section>
  );
}
