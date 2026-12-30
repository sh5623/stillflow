import { Check, FolderOpen, ArrowRight, ChevronDown } from "lucide-react";
import { useState, type ComponentProps } from "react";

import { request } from "@/desktop/bridge";

import { Agent } from "./Agent";
import word from "./assets/Grove-Wordmark.svg?no-inline";
import { assistants, type Assistant, type Task, type Space } from "./model";
import type { SourceSettings } from "./store";

export type Localize = (ko: string, en: string) => string;
// The label is never a selector. Stable opaque keys keep same-name bots separate.
export function botLabel(
  s: Pick<SourceSettings, "profiles" | "botNames">,
  key: string,
  l: Localize,
) {
  const name = s.botNames?.[key]?.trim();
  const number = s.profiles.indexOf(key) + 1;
  if (!name) return l("이름 미확인 · 프로필 ", "Unnamed profile ") + number;
  const duplicates = s.profiles.filter((k) => s.botNames?.[k]?.trim() === name);
  return duplicates.length > 1 ? name + " · " + (duplicates.indexOf(key) + 1) : name;
}
// Keep native keyboard navigation and the system option menu, including in WebKit.
export function Picker(props: ComponentProps<"select">) {
  return (
    <span className="sf-picker">
      <select {...props} />
      <ChevronDown aria-hidden="true" size={16} />
    </span>
  );
}
export function SourceForm({
  initial,
  onApply,
  l,
  first,
  onLanguage,
  back,
  next,
  existing,
  globalBot,
}: {
  initial: SourceSettings;
  onApply: (v: SourceSettings) => Promise<void>;
  l: Localize;
  first: boolean;
  back?: () => void;
  next?: boolean;
  existing?: boolean;
  globalBot?: string | undefined;
  onLanguage?: () => Promise<void>;
}) {
  const [value, set] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState(false);
  const [additional, expand] = useState(false);
  const activeIntegration = !!(existing || initial.orca || initial.orcaAgents || initial.ledgers);
  const showIntegrations = activeIntegration || additional;
  const needsProfile = value.profiles.length > 0 && (value.orca || value.ledgers) && !value.profile;
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    warn(false);
    try {
      await fn();
    } catch {
      warn(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="sf-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => onApply(value));
      }}
    >
      {first && (
        <div className="sf-panelhead">
          <img src={word} width="156" alt="Stillflow" />
          {onLanguage && (
            <button type="button" disabled={busy} onClick={() => void run(onLanguage)}>
              {l("English", "Korean")}
            </button>
          )}
        </div>
      )}
      {back && (
        <button type="button" className="ag-back" onClick={back}>
          ← {l("방식 다시 선택", "Change setup")}
        </button>
      )}
      {first && (
        <h2>
          {existing
            ? l("기존 봇을 선택하세요", "Select your existing bot")
            : l("어떤 일을 모아 볼까요?", "What would you like to see?")}
        </h2>
      )}
      <p>
        {l(
          existing
            ? "봇의 기억과 자동화는 유지됩니다. 인터뷰 기록은 해당 기능이 있는 봇만 켜세요."
            : "보드에 표시할 업무를 선택하세요. 출처를 꺼도 학습과 전달은 계속됩니다. 중지는 agent → 기준과 전달에서 설정하세요.",
          existing
            ? "Your bot keeps its memory and automations. Enable interview history only if the bot has a queue."
            : "Hiding a source keeps reviews and delivery active. Stop them under agent → Rules & delivery.",
        )}
      </p>
      <div className="sf-feed-options">
        {(
          [
            ["claude", "Claude Code", l("실행 중인 세션", "Active local sessions")],
            ["codex", "Codex", l("작업 시작과 완료", "Task starts and completions")],
            ["orcaAgents", "Orca", l("열린 대화와 터미널", "Chats and terminals")],
            [
              "orca",
              value.profile && value.botNames?.[value.profile]?.trim()
                ? botLabel(value, value.profile, l)
                : "agent",
              l("Orca 봇의 업무와 위임", "Orca bot tasks and assignments"),
            ],
          ] as const
        )
          .filter(([key]) => key === "claude" || key === "codex" || showIntegrations)
          .map(([key, name, hint]) => (
            <label className="sf-switch sf-feed-option" key={key} aria-label={name}>
              <input
                type="checkbox"
                checked={!!value[key]}
                disabled={
                  busy ||
                  (existing && key === "orca") ||
                  (key === "orca" && value.profiles.length === 0 && !value.orca) ||
                  ((key === "orca" || key === "orcaAgents") && !value.cli && !value[key])
                }
                onChange={(e) =>
                  set({
                    ...value,
                    [key]: e.target.checked,
                    ...(key === "orca" && !e.target.checked ? { threadChecks: false } : {}),
                  })
                }
              />
              <span>
                <b>{name}</b>
                <small>{hint}</small>
              </span>
            </label>
          ))}
      </div>
      <small>
        {l(
          "보드가 보이면 약 3초마다 확인합니다. 화면에 보이는 세션과 질문은 지식에 자동 저장되지 않습니다.",
          "Refreshes every three seconds while visible. Displaying a session or question does not save it to Memory.",
        )}
      </small>
      {!activeIntegration && value.cli && (
        <button
          type="button"
          className="sf-soft sf-integration-toggle"
          aria-expanded={additional}
          disabled={busy || value.orca || value.ledgers || value.orcaAgents}
          onClick={() => expand(!additional)}
        >
          {additional
            ? l("추가 연동 접기", "Hide integrations")
            : l("연동 추가", "Add integration")}
          <ChevronDown />
        </button>
      )}
      {showIntegrations && !value.cli && (
        <small>{l("Orca CLI를 찾을 수 없습니다.", "Orca CLI is unavailable.")}</small>
      )}
      {showIntegrations && value.profiles.length > 0 && (
        <>
          <label className="sf-switch">
            <input
              type="checkbox"
              checked={value.ledgers}
              onChange={(e) => set({ ...value, ledgers: e.target.checked })}
            />
            {l("인터뷰 질문과 답변", "Interview questions and answers")}
          </label>
          {value.orca && value.profile && value.ledgers && (
            <>
              <label className="sf-switch">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={!!value.threadChecks}
                  onChange={(e) => set({ ...value, threadChecks: e.target.checked })}
                />
                {l("인터뷰의 Slack 원문 연결", "Link interviews to Slack")}
              </label>
              <small>
                {l(
                  "등록된 인터뷰와 Slack 전송 기록이 일치하는지 확인할 때만 최근 대화의 마지막 답변을 대조해요. 일반 대화를 질문으로 분류하지 않아요.",
                  "Checks the latest reply only to match a registered interview to a recent Slack receipt. Ordinary messages never create a question.",
                )}
              </small>
            </>
          )}
          {(value.orca || value.ledgers) && (
            <label>
              {l("agent 프로필", "agent profile")}
              <Picker
                value={value.profile}
                onChange={(e) => set({ ...value, profile: e.target.value, threadChecks: false })}
              >
                <option value="">{l("선택하세요", "Choose a profile")}</option>
                {value.profiles.map((key) => (
                  <option key={key} value={key}>
                    {botLabel(value, key, l)}
                  </option>
                ))}
              </Picker>
            </label>
          )}
          {(value.orca || value.ledgers) && (
            <small>
              {l(
                "보드에 표시할 봇입니다. 프로젝트 담당자는 agent에서 따로 관리합니다.",
                "This selects the bot shown on the board. Manage project assignments under Agent.",
              )}
            </small>
          )}
        </>
      )}
      <section className="sf-memory-mode">
        {value.folder === "none" ? (
          <>
            <strong>{l("지식 폴더 미연결", "No knowledge folder connected")}</strong>
            <small>
              {l(
                "보드와 프로젝트 기준은 폴더 없이도 사용할 수 있어요. 기존 봇의 지식 폴더는 원래 위치에 두고 읽기 전용으로 연결하세요.",
                "The board and project guidelines work without a folder. Connect an existing bot’s knowledge folder in place for read-only access.",
              )}
            </small>
          </>
        ) : (
          <>
            <strong>
              {value.folder === "builtin"
                ? l(
                    "내장 지식 폴더 · ~/.stillflow/knowledge",
                    "Built-in memory · ~/.stillflow/knowledge",
                  )
                : value.folder && value.folder === initial.folder
                  ? l("지식 폴더 연결됨", "Knowledge folder connected")
                  : l("기존 지식 폴더", "Existing knowledge folder")}
            </strong>
            {globalBot && (
              <small>
                {l("전체 프로젝트 담당 · ", "All projects · ")}
                {globalBot}
                {l(
                  " · Stillflow는 읽기 전용입니다. 폴더를 바꿔도 봇이 쓰는 경로는 바뀌지 않아요.",
                  " · Stillflow is read-only. Connecting a folder here does not change the bot’s own path.",
                )}
              </small>
            )}
            {!first && value.folder === initial.folder && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await request("memory", { op: "folder" });
                  })
                }
              >
                <FolderOpen />
                {l("Finder에서 원본 위치 보기", "Show original in Finder")}
              </button>
            )}
            {value.folder === "builtin" ? (
              <small>
                {l(
                  "Markdown 메모를 보관합니다. 프로젝트 기준은 별도 프로필에 저장하며 봇의 기억으로 자동 복사하지 않습니다.",
                  "Markdown notes live here. Project guidelines stay in profiles and are not copied to bot memory.",
                )}
              </small>
            ) : (
              <>
                <small>
                  {l(
                    "기존 파일은 이동하지 않습니다. 루트와 지원하는 분류 폴더의 Markdown을 읽습니다.",
                    "Documents stay in place. Reads Markdown at the top level and in supported sections.",
                  )}
                </small>
                <details>
                  <summary>{l("인식하는 폴더", "Supported folders")}</summary>
                  <small>areas · loops · lessons · judgment · inbox · evals · kit</small>
                </details>
              </>
            )}
            <label className="sf-switch">
              <input
                type="checkbox"
                checked={!globalBot && !value.writeLocked && !!value.manage}
                disabled={busy || !!globalBot || value.writeLocked}
                onChange={(e) => set({ ...value, manage: e.target.checked })}
              />
              {l("이 폴더에 메모 쓰기 허용", "Allow writing notes here")}
            </label>
            <small>
              {value.writeLocked || globalBot
                ? l(
                    "모든 프로젝트를 담당하는 봇이 있거나 담당자를 확인할 수 없어 읽기 전용입니다.",
                    "Read only while a bot manages all projects or ownership is unresolved.",
                  )
                : value.manage
                  ? l(
                      "필요한 분류와 .stillflow 폴더를 추가합니다. 다른 자동화가 inbox 파일을 실행하는 폴더라면 읽기 전용으로 두세요.",
                      "Adds missing sections and .stillflow. Keep read-only access if another tool acts on files in inbox.",
                    )
                  : l(
                      "읽기 전용 · 기존 문서와 연결한 메모는 계속 읽을 수 있어요.",
                      "Read only · documents and linked notes remain available.",
                    )}
            </small>
          </>
        )}
        <div className="sf-actions">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const folder = await request<string>("choose");
                if (folder) set({ ...value, folder, manage: false });
              })
            }
          >
            <FolderOpen />
            {value.folder === "builtin" || value.folder === "none"
              ? l("기존 폴더 연결", "Connect existing folder")
              : l("다른 폴더 선택", "Choose another folder")}
          </button>
          {value.folder !== "builtin" && !(value.fresh && value.writeLocked) && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                set({ ...value, folder: "builtin", manage: !!value.fresh && !value.writeLocked })
              }
            >
              {value.fresh
                ? l("내장 메모 폴더 만들기", "Set up a notes folder")
                : l("내장 폴더 읽기", "Read built-in notes")}
            </button>
          )}
          {value.folder !== "none" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => set({ ...value, folder: "none", manage: false })}
            >
              {l("폴더 연결 해제", "Disconnect folder")}
            </button>
          )}
        </div>
        {value.folder !== initial.folder && (
          <small>
            {l(
              "저장하면 연결만 바뀌고 원본은 이동·삭제되지 않아요. 봇의 경로와 프로젝트 학습 설정은 그대로입니다.",
              "Saving changes the connection. It leaves files, bot paths and project learning settings in place.",
            )}
          </small>
        )}
      </section>
      {error && (
        <p role="alert">
          {l(
            "설정을 저장할 수 없어요. 접근 권한과 프로필을 확인하세요.",
            "Check the folder permissions and profile, then try again.",
          )}
        </p>
      )}
      <div className="sf-submit">
        <button className="sf-solid" disabled={busy || needsProfile}>
          {next
            ? l("다음 · 프로필", "Next · Profile")
            : first
              ? l("시작하기", "Get started")
              : l("저장", "Save")}
          <ArrowRight size={16} />
        </button>
      </div>
    </form>
  );
}
export function TaskForm({
  initial,
  space,
  personal,
  save,
  l,
  busy,
}: {
  initial?: Task | undefined;
  space: Space;
  personal: boolean;
  save: (t: Task) => void;
  l: Localize;
  busy: boolean;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [agent, setAgent] = useState<Assistant | null>(initial?.agent ?? null);
  const [area, setArea] = useState(initial?.space ?? space);
  const [note, setNote] = useState(initial?.note ?? "");
  const [stage, setStage] = useState<Task["stage"]>(initial?.stage ?? "running");
  return (
    <form
      className="sf-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim() || busy) return;
        const now = Date.now();
        save({
          title: title.trim(),
          space: area,
          agent,
          stage,
          created: initial?.created ?? now,
          id:
            initial?.id ??
            "sf:" +
              Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
                n.toString(16).padStart(2, "0"),
              ).join(""),
          updated: now,
          note: note.trim(),
          answer: initial?.answer ?? "",
        });
      }}
    >
      <label>
        {l("제목", "Title")}
        <input
          required
          maxLength={180}
          placeholder={l("예: 다음 주 회의 자료 준비", "Prepare meeting notes")}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <div className="sf-pair">
        <label>
          {l("공간", "Space")}
          <Picker
            disabled={!personal}
            value={area}
            onChange={(e) => setArea(e.target.value as Space)}
          >
            <option value="work">{l("업무", "Work")}</option>
            <option value="personal">{l("개인", "Personal")}</option>
          </Picker>
        </label>
        <label>
          {l("상태", "Status")}
          <Picker value={stage} onChange={(e) => setStage(e.target.value as Task["stage"])}>
            <option value="running">{l("진행 중", "In progress")}</option>
            <option value="reply">{l("내 차례", "Your turn")}</option>
            <option value="waiting">{l("대기 중", "Waiting")}</option>
            <option value="done">{l("완료", "Done")}</option>
          </Picker>
        </label>
      </div>
      <fieldset>
        <legend>{l("사용한 AI", "AI used")}</legend>
        <div className="sf-choice">
          {[null, ...assistants].map((a) => (
            <button
              key={a ?? "-"}
              type="button"
              aria-pressed={agent === a}
              onClick={() => setAgent(a)}
            >
              {a ? <Agent name={a} /> : l("없음", "None")}
            </button>
          ))}
        </div>
      </fieldset>
      <small>
        {l(
          "어떤 AI와 진행했는지만 기록해요. 계정에 연결하거나 메시지를 보내지 않습니다.",
          "Labels the task only. No sign-in or messages are sent.",
        )}
      </small>
      <label>
        {l("메모", "Notes")}
        <textarea
          value={note}
          maxLength={2000}
          onChange={(e) => setNote(e.target.value)}
          placeholder={l("확인할 내용이나 다음 할 일을 남겨 보세요.", "What needs your attention?")}
        />
      </label>
      <div className="sf-submit">
        <button disabled={!title.trim() || busy} className="sf-solid">
          <Check size={17} />
          {initial ? l("변경 사항 저장", "Save changes") : l("추가하기", "Add task")}
        </button>
      </div>
    </form>
  );
}
