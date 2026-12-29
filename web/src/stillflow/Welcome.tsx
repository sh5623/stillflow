import { SlackTracking } from "./OrcaStatus";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  ChevronRight,
  Layers2,
  Link2,
  FolderOpen,
} from "lucide-react";
import { ReviewerOptions, useReviewer } from "./ReviewerOptions";
import { useState } from "react";
import { Status } from "./OrcaStatus";
import type { Profile, StartAgent } from "./continuity";
import { Agent } from "./Agent";
import { request } from "@/desktop/bridge";
import type { Target, Response } from "./continuity";
import { providerName } from "./continuity";
import { Picker, SourceForm, type Localize } from "./Forms";
import type { SourceSettings } from "./store";
import word from "./assets/Grove-Wordmark.svg?no-inline";

export type Route = "existing" | "local" | "board";
export function Paths({
  l,
  available,
  choose,
}: {
  l: Localize;
  available: boolean;
  choose: (p: Route) => void;
}) {
  const cards = [
    [
      "existing",
      Link2,
      l("기존 봇 연결", "Connect an existing bot"),
      l("쓰던 봇의 기억과 자동화를 유지합니다.", "Keep your bot’s memory and automations."),
    ],
    [
      "local",
      Bot,
      l("새 agent 만들기", "Create an agent"),
      l(
        "Claude Code나 Codex를 선택하고 프로젝트를 지정하세요. 역할과 검토 원칙이 준비돼 있어요.",
        "Pick Claude Code or Codex and a project. Start with a ready-made role and review process.",
      ),
    ],
    [
      "board",
      Layers2,
      l("보드만 사용", "Just the board"),
      l(
        "진행 상황과 질문을 먼저 확인하고 나중에 agent를 추가하세요.",
        "Follow work and questions now. Add an agent later.",
      ),
    ],
  ] as const;
  return (
    <div className="ag-paths">
      {cards
        .filter(([key]) => key !== "existing" || available)
        .map(([key, Icon, title, desc]) => (
          <button type="button" key={key} onClick={() => choose(key)}>
            <span className="ag-path-icon">
              <Icon />
            </span>
            <span>
              <b>{title}</b>
              <small>{desc}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
    </div>
  );
}
export function Onboarding({
  l,
  sources,
  language,
  apply,
}: {
  l: Localize;
  sources: SourceSettings;
  language: () => Promise<void>;
  apply: (s: SourceSettings, agent: StartAgent | null) => Promise<void>;
}) {
  const tools = sources.installed ?? [];
  const bot = sources.cli && sources.profiles.length > 0;
  const [mode, pick] = useState<"learn" | "existing" | "board">(
    bot ? "existing" : tools.length ? "learn" : "board",
  );
  const [manager, choose] = useState<Target>(tools[0] ?? "claude");
  const reviewer = useReviewer(manager);
  const [selected, setTools] = useState<Target[]>(tools);
  const [interviews, setInterviews] = useState(false);
  const [profile, setProfile] = useState(sources.profile);
  const [chosen, assign] = useState<{ token: string; project: string }>();
  const [advanced, expand] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  if (advanced)
    return (
      <div className="sf sf-welcome">
        <SourceForm
          first
          l={l}
          initial={{
            ...sources,
            claude: selected.includes("claude"),
            codex: selected.includes("codex"),
          }}
          onLanguage={language}
          back={() => expand(false)}
          onApply={(s) => apply(s, null)}
        />
      </div>
    );
  const selectFolder = async () => {
    try {
      const result = await request<Response>("agent", { op: "choose" });
      if (result.ok && result.project && result.token)
        assign({ project: result.project, token: result.token });
      else if (result.error !== "cancelled") throw Error();
    } catch {
      fail(l("프로젝트 폴더를 열 수 없어요.", "Could not open the project folder."));
    }
  };
  const start = async () => {
    wait(true);
    fail("");
    try {
      const local = mode === "learn",
        external = mode === "existing";
      await apply(
        {
          ...sources,
          folder: "builtin",
          manage: local && !!sources.fresh && !sources.writeLocked,
          profile: external ? profile : "",
          orca: external,
          ledgers: external && interviews,
          claude: selected.includes("claude"),
          codex: selected.includes("codex"),
          orcaAgents: false,
          ...(local && chosen
            ? {
                learningSetup: {
                  token: chosen.token,
                  provider: manager,
                  inputs: selected,
                  ...reviewer.options,
                },
              }
            : {}),
          ...(external ? { useExisting: true } : {}),
        },
        null,
      );
    } catch {
      fail(
        l(
          "연결을 완료하지 않았어요. 폴더와 도구를 확인하거나 ‘업무만 보기’를 선택하세요.",
          "Setup didn’t finish. Check the folder and tools, or start in view-only mode.",
        ),
      );
    } finally {
      wait(false);
    }
  };
  return (
    <div className="sf sf-welcome">
      <section className="sf-form sf-first">
        <div className="sf-panelhead">
          <img src={word} width="142" alt="Stillflow" />
          <button
            disabled={busy}
            onClick={() =>
              void language().catch(() =>
                fail(l("언어를 저장하지 못했어요.", "Could not save the language.")),
              )
            }
          >
            {l("English", "한국어")}
          </button>
        </div>
        <div>
          <h2>{l("일하면서 배운 점을 다음에도 쓸까요?", "Keep what works for next time?")}</h2>
          <p>
            {l(
              "도구를 연결하면 진행 중인 일과 내 차례를 한곳에서 봅니다.",
              "Connect your tools to see active tasks and questions in one place.",
            )}
          </p>
        </div>
        <div className="sf-first-grid">
          <div>
            <h3>{l("이 Mac에서 찾은 도구", "Tools on this Mac")}</h3>
            {!tools.length && (
              <small>
                {l(
                  "지원하는 CLI를 찾지 못했어요. 연결 없이 일을 추가하거나 다른 출처를 고를 수 있어요.",
                  "No supported CLI found. Add tasks directly or choose another source.",
                )}
              </small>
            )}
            {tools.map((tool) => (
              <label key={tool} className="sf-switch sf-first-tool">
                <Agent name={providerName(tool)} />
                <input
                  type="checkbox"
                  checked={selected.includes(tool)}
                  disabled={busy}
                  onChange={() => {
                    const next = selected.includes(tool)
                      ? selected.filter((v) => v !== tool)
                      : [...selected, tool];
                    setTools(next);
                    if (!next.includes(manager) && next[0]) choose(next[0]);
                    if (!next.length && mode === "learn") pick("board");
                  }}
                />
              </label>
            ))}
            <small>
              {l(
                "선택한 도구의 업무를 표시합니다. 기본 agent를 쓰면 이 도구들의 결과를 검토합니다.",
                "Show work from these tools. The default agent also reviews results from the selected tools.",
              )}
            </small>
            <div className="sf-first-options">
              {bot && (
                <button
                  onClick={() => pick("existing")}
                  aria-pressed={mode === "existing"}
                  disabled={busy}
                >
                  <Link2 />
                  {l("기존 봇 사용", "Use existing bot")}
                </button>
              )}
              {!!tools.length && (
                <button
                  onClick={() => pick("learn")}
                  aria-pressed={mode === "learn"}
                  disabled={!selected.length || busy}
                >
                  <Bot />
                  {l("기본 agent 사용", "Use default agent")}
                </button>
              )}
              <button onClick={() => pick("board")} aria-pressed={mode === "board"} disabled={busy}>
                <Layers2 />
                {l("업무만 보기", "View only")}
              </button>
            </div>
          </div>
          <div className="sf-first-summary">
            {mode === "learn" ? (
              <>
                <h3>{l("이 프로젝트에서 배운 점", "Learn from this project")}</h3>
                <p>
                  {l(
                    "결과에 근거가 있을 때만 기준을 제안합니다. 승인한 기준은 다음 세션에서 활용할 수 있어요.",
                    "Your agent proposes a rule only with supporting evidence. Approved rules are shared with future sessions.",
                  )}
                </p>
                <button
                  type="button"
                  className="sf-soft"
                  disabled={busy}
                  onClick={() => void selectFolder()}
                >
                  <FolderOpen />
                  {chosen?.project ?? l("프로젝트 폴더 선택", "Choose project folder")}
                </button>
                {selected.length > 1 ? (
                  <label>
                    {l("검토 담당", "Review with")}
                    <Picker
                      value={manager}
                      disabled={busy}
                      onChange={(e) => choose(e.target.value as Target)}
                    >
                      {selected.map((v) => (
                        <option key={v} value={v}>
                          {providerName(v)}
                        </option>
                      ))}
                    </Picker>
                  </label>
                ) : (
                  <b>
                    {providerName(manager)} · {l("검토 담당", "Reviewer")}
                  </b>
                )}
                <ReviewerOptions key={manager} {...reviewer} l={l} disabled={busy} />
                <small>
                  {l(
                    "마지막 결과가 검토 담당 AI로 전달됩니다. 24시간에 최대 3회 사용량이 발생하며, 시작 전에 설정 변경을 확인합니다.",
                    "Final results go to the reviewing AI. Up to 3 calls per 24 hours may incur charges. Review changes before enabling.",
                  )}
                </small>
              </>
            ) : mode === "existing" ? (
              <>
                <h3>{l("쓰던 봇이 계속 담당합니다.", "Keep your current manager.")}</h3>
                <Picker
                  value={profile}
                  disabled={busy}
                  onChange={(e) => {
                    setProfile(e.target.value);
                    setInterviews(false);
                  }}
                >
                  <option value="">{l("봇 선택", "Choose bot")}</option>
                  {sources.profiles.map((v, i) => (
                    <option key={v} value={v}>
                      {sources.botNames?.[v] ?? l("프로필 ", "Profile ") + (i + 1)}
                    </option>
                  ))}
                </Picker>
                <p>
                  {l(
                    "기억과 인터뷰, 자동화는 기존 봇이 맡아요. Stillflow가 별도 AI를 실행하거나 같은 질문을 만들지 않습니다.",
                    "Your bot keeps its memory, interviews and automations. Stillflow won’t start another reviewer or repeat its questions.",
                  )}
                </p>
                <small>
                  {l(
                    "모델과 effort는 봇과 자동화 설정을 따릅니다. Stillflow는 지식 폴더를 읽기 전용으로 엽니다.",
                    "The bot and its automations control model and effort. Stillflow opens knowledge read-only.",
                  )}
                </small>
                <label className="sf-switch">
                  <input
                    type="checkbox"
                    checked={interviews}
                    disabled={!profile || busy}
                    onChange={(e) => setInterviews(e.target.checked)}
                  />
                  {l("기존 인터뷰 질문과 답변도 보기", "Show existing interviews and answers")}
                </label>
              </>
            ) : (
              <>
                <h3>{l("먼저 업무부터 확인하세요.", "Start with your work.")}</h3>
                <p>
                  {l(
                    "AI 검토나 설정 변경 없이 시작합니다. 지식 폴더 쓰기는 나중에 설정에서 켤 수 있어요.",
                    "No AI review or hook changes. Enable knowledge writing later in Settings.",
                  )}
                </p>
              </>
            )}
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="sf-first-actions">
          <button className="ag-back" disabled={busy} onClick={() => expand(true)}>
            {l("다른 출처 · 기존 폴더", "Other sources & folders")}
          </button>
          <button
            className="sf-solid"
            disabled={busy || (mode === "learn" && !chosen) || (mode === "existing" && !profile)}
            onClick={() => void start()}
          >
            {mode === "learn"
              ? l("연결 내용 확인", "Review connection")
              : mode === "existing"
                ? l("기존 봇으로 시작", "Continue with bot")
                : l("시작하기", "Get started")}
            <ArrowRight />
          </button>
        </div>
      </section>
    </div>
  );
}
export function Steps({ l, step }: { l: Localize; step: number }) {
  const names = [l("연결", "Sources"), l("프로필", "Profile"), l("시작", "Start")];
  return (
    <div className="ag-steps">
      {names.map((t, i) => (
        <span key={t} aria-current={i === step ? "step" : undefined}>
          {i < step ? <Check size={14} /> : i + 1} {t}
        </span>
      ))}
    </div>
  );
}
export function Ready({
  l,
  title,
  external,
  profile,
  start,
  delivery,
}: {
  l: Localize;
  title: string;
  external: boolean;
  profile: Profile;
  start: () => void;
  delivery: () => void;
}) {
  return (
    <div className="ag-content ag-ready">
      <Steps step={2} l={l} />
      <h2>
        {title}
        {l(" 설정을 저장했습니다.", " is ready.")}
      </h2>
      {external && (
        <>
          <Status p={profile} l={l} />
          <SlackTracking p={profile} l={l} />
        </>
      )}
      <p>
        {external
          ? l(
              "원래 봇의 홈 대화와 기억을 사용합니다. 봇 설정은 그대로입니다.",
              "Your original bot keeps its home chat, memory and settings.",
            )
          : l(
              "역할과 검토 원칙을 만들었습니다. 자동 전달은 직접 켜기 전까지 꺼져 있습니다.",
              "Role and review guidelines are ready. Session delivery stays off until you enable it.",
            )}
      </p>
      <div className="ag-call">
        <h3>{l("업무를 마친 뒤", "After your first task")}</h3>
        <p>
          {l(
            "업무를 열고 더보기에서 다음 세션용 메모를 남기세요. 다음에도 쓸 교훈은 기억에 추가하고 내 차례의 나중에 검토에서 검토하세요.",
            "Open More actions on a task to leave a note for a later session. Save a lesson in Memory and review it under Your turn → Review later.",
          )}
        </p>
      </div>
      <div className="ag-actions">
        <button className="sf-solid" onClick={start}>
          {l("보드에서 업무 선택", "Choose a task on the board")}
          <ArrowRight />
        </button>
        <button className="sf-soft" onClick={delivery}>
          {l("전달 설정 확인", "Review delivery settings")}
          <ArrowUpRight />
        </button>
      </div>
    </div>
  );
}
