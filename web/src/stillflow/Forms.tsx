import { Check, FolderOpen, ArrowRight, ChevronDown } from "lucide-react";
import { useState, type ComponentProps } from "react";

import { request } from "@/desktop/bridge";

import { Agent } from "./Agent";
import word from "./assets/Grove-Wordmark.svg?no-inline";
import { assistants, type Assistant, type Task, type Space } from "./model";
import type { SourceSettings } from "./store";

export type Localize = (ko: string, en: string) => string;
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
}: {
  initial: SourceSettings;
  onApply: (v: SourceSettings) => Promise<void>;
  l: Localize;
  first: boolean;
  back?: () => void;
  next?: boolean;
  existing?: boolean;
  onLanguage?: () => Promise<void>;
}) {
  const [value, set] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState(false);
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
            : "읽을 출처를 선택하세요. 선택하지 않고 시작해도 됩니다.",
          existing
            ? "Your bot keeps its memory and automations. Enable interview history only if the bot has a queue."
            : "Select records to read or continue without connecting a source.",
        )}
      </p>
      <div className="sf-feed-options">
        {(
          [
            ["claude", "Claude Code", l("실행 중인 세션", "Active local sessions")],
            ["codex", "Codex", l("작업 시작과 완료", "Task starts and completions")],
            ["orcaAgents", "Orca", l("열린 대화와 터미널", "Chats and terminals")],
            ["orca", "agent", l("Orca 봇의 업무와 위임", "Orca bot tasks and assignments")],
          ] as const
        ).map(([key, name, hint]) => (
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
              onChange={(e) => set({ ...value, [key]: e.target.checked })}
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
          "보드가 보이면 약 3초마다 확인해요. Claude Code와 Codex의 대화 본문은 저장하지 않아요.",
          "Refreshes about every three seconds while visible. Claude Code and Codex transcripts are not saved.",
        )}
      </small>
      {!value.cli && <small>{l("Orca CLI를 찾을 수 없습니다.", "Orca CLI is unavailable.")}</small>}
      {value.profiles.length > 0 && (
        <>
          <label className="sf-switch">
            <input
              type="checkbox"
              checked={value.ledgers}
              onChange={(e) => set({ ...value, ledgers: e.target.checked })}
            />
            {l("인터뷰 질문과 답변", "Interview questions and answers")}
          </label>
          {(value.orca || value.ledgers) && (
            <label>
              {l("agent 프로필", "agent profile")}
              <Picker
                value={value.profile}
                onChange={(e) => set({ ...value, profile: e.target.value })}
              >
                <option value="">{l("선택하세요", "Choose a profile")}</option>
                {value.profiles.map((key, index) => (
                  <option key={key} value={key}>
                    {l("프로필", "Profile")} {index + 1}
                  </option>
                ))}
              </Picker>
            </label>
          )}
        </>
      )}
      <button
        type="button"
        className="sf-soft"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const folder = await request<string>("choose");
            if (folder) set({ ...value, folder });
          })
        }
      >
        <FolderOpen size={17} />
        {value.folder
          ? l("지식 폴더 변경", "Change knowledge folder")
          : l("지식 폴더 선택", "Choose a knowledge folder")}
      </button>
      {value.folder && (
        <div className="sf-folder">
          <span>
            {value.folder === initial.folder
              ? l("지식 폴더 연결됨", "Knowledge folder connected")
              : l("저장하면 연결됩니다", "Ready to connect")}
          </span>
          <button type="button" onClick={() => set({ ...value, folder: "" })}>
            {l("연결 해제", "Disconnect")}
          </button>
        </div>
      )}
      <small>
        {l(
          "선택한 폴더의 문서 본문과 연결을 읽습니다. 원본은 수정하지 않아요.",
          "Read documents and their links from this folder. Source files stay unchanged.",
        )}
      </small>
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
