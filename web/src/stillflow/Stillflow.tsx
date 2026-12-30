import { ArrowUpDown, ChevronDown, Moon, Settings as Gear, Sun } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { desktop, request } from "../desktop/bridge";
import { bySessionStart, clock, creationLabel, duplicateLabels } from "./boardOrder";
import { activeWork, mergeHistory } from "./history";
import { HistoryPanel } from "./HistoryPanel";
import { useHistory } from "./useHistory";
import { Elapsed } from "./Elapsed";
import { Details } from "./Details";
import { clientLabel, names, providers, status, type Settings, type Translate } from "./model";
import { Picker } from "./Picker";
import { ProviderIcon } from "./ProviderIcon";
import { KnotMark, Thread } from "./Thread";
import { useFeed } from "./useFeed";
import "./stillflow.css";

type BoardProps = {
  settings: Settings;
  edit: () => void;
  t: Translate;
  night: boolean;
  save: (settings: Settings) => void;
  saving: boolean;
  saveFailed: boolean;
};

function Board({ settings, edit, t, night, save, saving, saveFailed }: BoardProps) {
  const { feed, failed } = useFeed(settings);
  const archive = useHistory(settings.providers, failed ? -1 : feed?.historyRevision);
  const ordered = bySessionStart(feed?.items ?? [], settings.sessionOrder);
  const flow = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (flow.current) flow.current.scrollTop = 0;
  }, [settings.sessionOrder]);
  const history = mergeHistory(archive.saved, ordered);
  const labels = duplicateLabels(history);
  const [query, setQuery] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ id: string; fromHistory: boolean }>();
  const [questionsOnly, setQuestionsOnly] = useState(false);
  const pending = ordered.filter((item) => item.stage === "reply");
  const filtered = questionsOnly && pending.length > 0;
  const rows = filtered ? pending : activeWork(ordered);
  const themeAction = night
    ? t("라이트 모드로 전환", "Switch to light mode")
    : t("다크 모드로 전환", "Switch to dark mode");
  const active =
    selected && (selected.fromHistory ? history : rows).find((row) => row.id === selected.id);
  const enabled = providers.filter((provider) => settings.providers[provider]);
  const working = ordered.filter((item) => item.stage === "running").length;
  const degraded = failed || !!feed?.unavailable.length || !!feed?.partial.length;

  useEffect(() => {
    if (!pending.length && feed) setQuestionsOnly(false);
    if (!active && (feed || failed)) setSelected(undefined);
  }, [pending.length, active, feed, failed]);

  useEffect(() => {
    function turn() {
      setQuestionsOnly(true);
      setSelected(undefined);
      setQuery(null);
    }
    function shortcuts(e: KeyboardEvent) {
      if (e.isComposing) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSelected(undefined);
        setQuery(query ?? "");
        document.querySelector<HTMLInputElement>(".history-search input")?.select();
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (selected) setSelected(undefined);
        else if (query !== null) setQuery(null);
        else setQuestionsOnly(false);
      }
    }
    window.addEventListener("stillflow-your-turn", turn);
    window.addEventListener("keydown", shortcuts);
    return () => {
      window.removeEventListener("stillflow-your-turn", turn);
      window.removeEventListener("keydown", shortcuts);
    };
  }, [selected, query]);

  const empty = !desktop
    ? t("Mac 앱에서 작업을 감지할 수 있어요.", "Detection requires the Mac app.")
    : !enabled.length
      ? t("감지가 꺼져 있어요.", "Detection is paused.")
      : failed
        ? t("작업 정보를 다시 확인하고 있어요.", "Reconnecting to local sessions…")
        : !feed
          ? t("세션을 확인하고 있어요.", "Checking sessions…")
          : t("지금 진행 중인 작업이 없어요.", "No sessions in progress.");
  return (
    <main className="board">
      <header className="toolbar">
        <span className="brand" role="img" aria-label="Stillflow" />
        <div className="summary" aria-live="polite">
          {feed && (
            <span>
              {t("작업 중", "Working")} <b>{working}</b>
            </span>
          )}
          {pending.length > 0 && (
            <button
              className="needs"
              aria-pressed={filtered}
              onClick={() => {
                setQuestionsOnly(!filtered);
                setSelected(
                  filtered || !pending[0] ? undefined : { id: pending[0].id, fromHistory: false },
                );
              }}
            >
              <KnotMark />
              {t("내 답변 필요", "Needs you")} <b>{pending.length}</b>
            </button>
          )}
        </div>
        <div className="board-controls">
          <label
            className="sort-control"
            title={t("세션 생성 시각 기준 정렬", "Sort by session creation time")}
          >
            <ArrowUpDown aria-hidden="true" />
            <select
              aria-label={t("세션 생성 순서", "Session creation order")}
              value={settings.sessionOrder}
              disabled={saving}
              onChange={(e) =>
                save({ ...settings, sessionOrder: e.target.value as Settings["sessionOrder"] })
              }
            >
              <option value="newest">{t("최신 세션순", "Newest session first")}</option>
              <option value="oldest">{t("오래된 세션순", "Oldest session first")}</option>
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
          <button
            className="icon-btn"
            title={themeAction}
            aria-label={themeAction}
            disabled={saving}
            onClick={() => save({ ...settings, theme: night ? "light" : "dark" })}
          >
            {night ? <Sun /> : <Moon />}
          </button>
          <button
            className="icon-btn"
            aria-label={t("설정", "Settings")}
            title={t("설정", "Settings")}
            onClick={edit}
            disabled={saving}
          >
            <Gear />
          </button>
        </div>
      </header>
      {saveFailed && (
        <p role="alert">
          {t(
            "설정을 저장하지 못했어요. 다시 시도해 주세요.",
            "Couldn't save the changes. Please try again.",
          )}
        </p>
      )}
      {degraded && (
        <div className="warning" role="status">
          {failed &&
            t(
              "세션을 읽지 못해 자동으로 다시 시도해요.",
              "Couldn’t read sessions. Retrying automatically.",
            )}
          {!!feed?.unavailable.length && (
            <span>
              {feed.unavailable.map((p) => names[p]).join(", ")} · {t("읽기 실패", "Unavailable")}
            </span>
          )}
          {!!feed?.partial.length && (
            <span>
              {feed.partial.map((p) => names[p]).join(", ")} ·{" "}
              {t("일부 세션만 확인됨", "Partial coverage")}
            </span>
          )}
        </div>
      )}
      <div className="layout">
        {rows.length ? (
          <div ref={flow} className="tasks" role="region" aria-label={t("작업 흐름", "Task flow")}>
            {filtered && (
              <button className="show-all" onClick={() => setQuestionsOnly(false)}>
                {t("모든 작업 보기", "Show all tasks")}
              </button>
            )}
            <div className="lanes">
              {rows.map((item) => {
                const title = item.title || item.project || clientLabel(item, t);
                const created = creationLabel(item, t, feed?.checked ?? Date.now());
                return (
                  <button
                    className={"sf-entry " + item.stage}
                    key={item.id}
                    data-tone={
                      { claude: "moss", codex: "tide", gemini: "iris", grok: "jade" }[item.provider]
                    }
                    aria-pressed={active?.id === item.id}
                    onClick={() =>
                      setSelected(
                        active?.id === item.id ? undefined : { id: item.id, fromHistory: false },
                      )
                    }
                  >
                    <Thread stage={item.stage} />
                    <span className="copy">
                      <span className="provider">
                        <ProviderIcon provider={item.provider} />
                        {clientLabel(item, t)}
                        {labels.has(item.id) && (
                          <span className="session-tag">#{labels.get(item.id)}</span>
                        )}
                        {item.project && item.project !== title && (
                          <span className="project">{item.project}</span>
                        )}
                        {created && (
                          <time
                            className="created"
                            dateTime={new Date(created.at).toISOString()}
                            title={created.label + " · " + new Date(created.at).toLocaleString()}
                          >
                            <span>{created.label}</span> {created.text}
                          </time>
                        )}
                      </span>
                      <strong className="task-title" dir="auto">
                        {title}
                      </strong>
                      <span className="task-state">
                        <span className={"state " + item.stage}>{status(item, t)}</span>
                        <Elapsed item={item} t={t} />
                      </span>
                      {item.questions[0] && (
                        <span className="preview" dir="auto">
                          {item.questions[0].title}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="empty">
            <span className="empty-mark" />
            <h2>{empty}</h2>
            {feed && (
              <p>
                {t(
                  "선택한 에이전트에서 작업을 시작하면 여기에 표시돼요.",
                  "Start a task in a selected agent to see its flow here.",
                )}
              </p>
            )}
            {!enabled.length && (
              <button className="primary" onClick={edit}>
                {t("에이전트 선택", "Choose agents")}
              </button>
            )}
          </div>
        )}
        <HistoryPanel
          items={history}
          labels={labels}
          t={t}
          query={query}
          change={setQuery}
          hidden={!!active}
          open={(item) => setSelected({ id: item.id, fromHistory: true })}
          failed={archive.error}
          retry={archive.retry}
        />
        {active && (
          <Details
            key={JSON.stringify([active.id, active.stage, active.questions])}
            item={active}
            t={t}
            close={() => setSelected(undefined)}
          />
        )}
      </div>
      <footer className="board-foot">
        <div className="watch">
          {enabled.map((p) => (
            <span key={p} title={names[p]}>
              <ProviderIcon provider={p} />
              {names[p]}
            </span>
          ))}
        </div>
        {!!feed?.apps.length && (
          <span
            className="app-only"
            title={t(
              "이 앱에서는 세션 정보를 확인할 수 없어요.",
              "These apps are open without readable session details.",
            )}
          >
            {t("앱 실행만 확인", "App only")} · {feed.apps.map((p) => names[p]).join(", ")}
          </span>
        )}
        {feed && (
          <span className={"live" + (degraded ? " degraded" : "")}>
            {degraded ? t("최근 확인", "Checked") : t("실시간", "Live")} {clock(feed.checked)}
          </span>
        )}
      </footer>
    </main>
  );
}

export default function Stillflow() {
  const [settings, set] = useState<Settings>();
  const [editing, setEditing] = useState(false);
  const [saveState, setSaveState] = useState<"ready" | "saving" | "failed">("ready");
  const saving = saveState === "saving";
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [dark, setDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const language = settings?.language ?? (navigator.language.startsWith("ko") ? "ko" : "en");
  const t: Translate = (ko, en) => (language === "ko" ? ko : en);
  const night = settings?.theme === "dark" || ((!settings || settings.theme === "auto") && dark);
  async function save(draft: Settings) {
    if (saving) return;
    setSaveState("saving");
    const { providers, language, theme, menu, dock, sessionOrder } = draft;
    try {
      const next = desktop
        ? await request<Settings>("configure", {
            providers,
            language,
            theme,
            menu,
            dock,
            sessionOrder,
          })
        : { ...draft, configured: true };
      set(next);
      setEditing(false);
      setSaveState("ready");
    } catch {
      setSaveState("failed");
    }
  }
  function edit() {
    if (!saving) {
      setSaveState("ready");
      setEditing(true);
    }
  }
  useEffect(() => {
    window.addEventListener("stillflow-settings", edit);
    return () => window.removeEventListener("stillflow-settings", edit);
  }, [saving]);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    let stopped = false;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    function sync() {
      setDark(query.matches);
    }
    query.addEventListener("change", sync);
    if (desktop)
      void request<Settings>("settings")
        .then((s) => {
          if (!stopped) set(s);
        })
        .catch(() => {
          if (!stopped) setFailed(true);
        });
    else
      set({
        configured: false,
        providers: { claude: true, codex: true, gemini: true, grok: true },
        language: navigator.language.startsWith("ko") ? "ko" : "en",
        theme: "auto",
        sessionOrder: "newest",
        menu: true,
        dock: true,
      });
    return () => {
      stopped = true;
      query.removeEventListener("change", sync);
    };
  }, [attempt]);
  return (
    <div className={"sf" + (night ? " night" : "")}>
      {!settings ? (
        <div className="empty">
          <span className="brand" role="img" aria-label="Stillflow" />
          {failed && (
            <button
              className="primary"
              onClick={() => {
                setFailed(false);
                retry(attempt + 1);
              }}
            >
              {t("설정 다시 불러오기", "Reload settings")}
            </button>
          )}
        </div>
      ) : editing || !settings.configured ? (
        <Picker
          initial={settings}
          close={() => {
            setSaveState("ready");
            setEditing(false);
          }}
          save={save}
          saving={saving}
          error={saveState === "failed"}
        />
      ) : (
        <Board
          settings={settings}
          edit={edit}
          t={t}
          night={night}
          save={save}
          saving={saving}
          saveFailed={saveState === "failed"}
        />
      )}
    </div>
  );
}
