import { ArrowRight, Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { desktop } from "../desktop/bridge";
import { names, providers, type Settings } from "./model";
import { ProviderIcon } from "./ProviderIcon";
import { Thread } from "./Thread";

export function Picker({
  initial,
  close,
  save,
  saving,
  error,
}: {
  initial: Settings;
  close: () => void;
  save: (settings: Settings) => void;
  saving: boolean;
  error: boolean;
}) {
  const [draft, set] = useState(initial);
  const first = !initial.configured;
  const t = (ko: string, en: string) => (draft.language === "ko" ? ko : en);
  const selected = providers.filter((p) => draft.providers[p]);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (!first && !saving && e.key === "Escape") close();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [close, first, saving]);
  return (
    <main className="picker" lang={draft.language}>
      <form
        className="sheet"
        onSubmit={(e) => {
          e.preventDefault();
          if (!saving && (!first || selected.length)) save(draft);
        }}
      >
        <header>
          <span className="brand" role="img" aria-label="Stillflow" />
          <button
            type="button"
            className="language"
            disabled={saving}
            onClick={() => set({ ...draft, language: draft.language === "ko" ? "en" : "ko" })}
          >
            {t("English", "한국어")}
          </button>
          {!first && (
            <button
              type="button"
              className="icon-btn"
              aria-label={t("닫기", "Close")}
              onClick={close}
              disabled={saving}
            >
              <X />
            </button>
          )}
        </header>
        <h1>
          {first
            ? t("어떤 에이전트의 작업을 볼까요?", "Which agents do you use?")
            : t("흐름 설정", "Flow settings")}
        </h1>
        <p>
          {t(
            "이 Mac에서 선택한 에이전트의 세션을 자동으로 감지해요.",
            "Stillflow detects sessions from your selected agents on this Mac.",
          )}
        </p>
        <div className="choices" role="group" aria-label={t("에이전트", "Agents")}>
          {providers.map((p) => (
            <label key={p} className="choice">
              <input
                type="checkbox"
                checked={draft.providers[p]}
                disabled={saving}
                onChange={(e) =>
                  set({ ...draft, providers: { ...draft.providers, [p]: e.target.checked } })
                }
              />
              <ProviderIcon provider={p} />
              {names[p]}
              <span className="check">{draft.providers[p] && <Check />}</span>
            </label>
          ))}
        </div>
        {first ? (
          <div className="key">
            <div>
              <Thread stage="running" />
              {t("작업 중", "Working")}
            </div>
            <div>
              <Thread stage="reply" />
              {t("내 답변 필요", "Needs you")}
            </div>
          </div>
        ) : (
          <div className="preferences">
            <label>
              {t("화면 모드", "Appearance")}
              <select
                value={draft.theme}
                disabled={saving}
                onChange={(e) => set({ ...draft, theme: e.target.value as Settings["theme"] })}
              >
                <option value="auto">{t("시스템", "System")}</option>
                <option value="light">{t("라이트", "Light")}</option>
                <option value="dark">{t("다크", "Dark")}</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={draft.menu}
                disabled={saving}
                onChange={(e) => set({ ...draft, menu: e.target.checked })}
              />
              {t("메뉴 막대", "Menu bar")}
            </label>
            <label>
              <input
                type="checkbox"
                checked={draft.dock}
                disabled={saving}
                onChange={(e) => set({ ...draft, dock: e.target.checked })}
              />
              {t("Dock 질문 수", "Dock badge")}
            </label>
          </div>
        )}
        <footer>
          <small>
            {!desktop
              ? t(
                  "브라우저 미리보기 · Mac 앱에서만 감지할 수 있어요.",
                  "Browser preview · Detection requires the Mac app.",
                )
              : !selected.length
                ? first
                  ? t("하나 이상 선택하세요.", "Select at least one agent.")
                  : t("저장하면 감지가 멈춰요.", "Saving will pause detection.")
                : t(
                    "질문은 에이전트가 로컬에 남긴 범위에서만 보여요.",
                    "Only questions exposed in local session data can appear.",
                  )}
          </small>
          <button
            type="submit"
            className="primary"
            disabled={saving || (first && !selected.length)}
          >
            {first ? (
              <>
                {t("흐름 보기", "View flow")}
                <ArrowRight />
              </>
            ) : (
              t("저장", "Save")
            )}
          </button>
        </footer>
        {error && (
          <p role="alert">
            {t("저장하지 못했어요. 다시 시도해 주세요.", "Couldn't save. Please try again.")}
          </p>
        )}
      </form>
    </main>
  );
}
