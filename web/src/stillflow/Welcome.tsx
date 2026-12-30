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
import { Picker, SourceForm, botLabel, type Localize } from "./Forms";
import { SetupCancelled, type SourceSettings } from "./store";
import { Example, Sessions } from "./Example";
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
type FirstSetup = {
  language: () => Promise<void>;
  apply: (s: SourceSettings, agent: StartAgent | null) => Promise<void>;
};
type ProjectSetup = {
  back: () => void;
  connect: (setup: NonNullable<SourceSettings["learningSetup"]>) => Promise<void>;
};
export function Onboarding(
  props: { l: Localize; sources: SourceSettings } & (FirstSetup | ProjectSetup),
) {
  const { l, sources } = props;
  const quick = "connect" in props;
  const tools = sources.installed ?? [];
  const bot = sources.cli && sources.profiles.length > 0;
  const [mode, pick] = useState<"learn" | "existing" | "board">(
    // A bot that is merely available stays optional. A bot linked earlier keeps its place.
    quick ? "learn" : bot && sources.profile ? "existing" : "board",
  );
  const initial = quick ? tools.filter((t) => sources[t]) : tools;
  const [manager, choose] = useState<Target>(initial[0] ?? tools[0] ?? "claude");
  const reviewer = useReviewer(manager);
  const [selected, setTools] = useState<Target[]>(initial);
  const [orcaSessions, selectOrca] = useState(!!sources.orcaAgents);
  const noSources = !selected.length && !orcaSessions;
  const [interviews, setInterviews] = useState(false);
  const [profile, setProfile] = useState(
    sources.profile || (sources.profiles.length === 1 ? sources.profiles[0]! : ""),
  );
  const [notes, createNotes] = useState(false);
  const [chosen, assign] = useState<{ token: string; project: string }>();
  const [advanced, expand] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [folder, setFolder] = useState("");
  const [demo, preview] = useState(false);
  const [cancelled, cancel] = useState(false);
  if (advanced && !quick)
    return (
      <div className="sf sf-welcome">
        <SourceForm
          first
          l={l}
          initial={{
            ...sources,
            claude: selected.includes("claude"),
            codex: selected.includes("codex"),
            orcaAgents: orcaSessions,
          }}
          onLanguage={props.language}
          back={() => expand(false)}
          onApply={(s) => props.apply(s, null)}
        />
      </div>
    );
  const selectFolder = async (knowledge = false) => {
    wait(true);
    fail("");
    cancel(false);
    try {
      if (knowledge) {
        const token = await request<string>("choose");
        if (token) setFolder(token);
        return;
      }
      const result = await request<Response>("agent", { op: "choose" });
      if (result.ok && result.project && result.token)
        assign({ project: result.project, token: result.token });
      else if (result.error !== "cancelled") throw Error();
    } catch {
      fail(l("폴더를 열 수 없어요.", "Could not open the folder."));
    } finally {
      wait(false);
    }
  };
  const start = async () => {
    cancel(false);
    wait(true);
    fail("");
    try {
      const local = mode === "learn",
        external = mode === "existing";
      const setup =
        local && chosen && selected.includes(manager)
          ? {
              token: chosen.token,
              provider: manager,
              inputs: selected,
              ...reviewer.options,
            }
          : undefined;
      if (local && !setup) return;
      if (quick) {
        if (setup) await props.connect(setup);
        return;
      }
      await props.apply(
        {
          ...sources,
          folder: external && folder ? folder : local && notes ? "builtin" : "none",
          manage: local && notes && !!sources.fresh && !sources.writeLocked,
          profile: external ? profile : "",
          orca: external,
          ledgers: external && interviews,
          claude: selected.includes("claude"),
          codex: selected.includes("codex"),
          orcaAgents: orcaSessions,
          ...(setup ? { learningSetup: setup } : {}),
          ...(external ? { useExisting: true } : {}),
        },
        null,
      );
    } catch (err) {
      if (err instanceof SetupCancelled) {
        cancel(true);
        return;
      }
      if (quick) {
        fail(
          l(
            "폴더와 검토 도구를 확인하세요. 기존 담당자와 겹치는 폴더는 연결할 수 없어요.",
            "Check the folder and reviewer. Projects managed by another profile cannot be linked.",
          ),
        );
        return;
      }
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
          {!quick && (
            <button
              disabled={busy}
              onClick={() =>
                void props
                  .language()
                  .catch(() => fail(l("언어를 저장하지 못했어요.", "Could not save the language.")))
              }
            >
              {l("English", "한국어")}
            </button>
          )}
        </div>
        <div>
          <h2>
            {quick
              ? l("AI 검토와 세션 전달", "AI reviews and delivery")
              : l("나를 기다리는 코딩 세션을 찾으세요", "Find the coding session that needs you")}
          </h2>
          <p>
            {quick
              ? l(
                  "선택한 프로젝트에서만 결과를 검토합니다. 보드의 출처와 지식 폴더는 그대로 유지합니다.",
                  "Review results only in this project. Board sources and knowledge folders stay as they are.",
                )
              : l(
                  "Claude Code, Codex, Orca의 질문을 모아 보고 쓰던 창에서 답하세요.",
                  "Find questions across Claude Code, Codex and Orca. Answer in your original window.",
                )}
          </p>
        </div>
        <div className="sf-first-grid">
          <div>
            <h3>
              {quick
                ? l("결과를 검토할 도구", "Tools to review")
                : l("보드에서 볼 도구", "Tools on your board")}
            </h3>
            {!tools.length && !sources.cli && (
              <small>
                {l(
                  "설치된 도구를 찾지 못했어요. 예시로 체험하거나 출처를 연결하세요.",
                  "No supported tools found. Try an example or connect a source.",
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
                    if (!quick && !next.length && mode === "learn") pick("board");
                  }}
                />
              </label>
            ))}
            {!quick && sources.cli && (
              <label className="sf-switch sf-first-tool">
                <span>
                  <Link2 size={16} /> {l("Orca 세션", "Orca sessions")}
                </span>
                <input
                  type="checkbox"
                  checked={orcaSessions}
                  disabled={busy}
                  onChange={(e) => selectOrca(e.target.checked)}
                />
              </label>
            )}
            {quick ? (
              <small>
                {l(
                  "선택한 도구의 최종 응답을 검토하고, 승인한 기준을 같은 폴더의 새 세션에 전달합니다.",
                  "Review final responses from these tools and share approved guidelines with new sessions in this exact folder.",
                )}
              </small>
            ) : (
              <div className="sf-first-options">
                <button
                  onClick={() => pick("board")}
                  aria-pressed={mode === "board"}
                  disabled={busy}
                >
                  <Layers2 />
                  {l("업무만 보기", "View work only")}
                </button>
                <details open={mode !== "board"} className="sf-start-extras">
                  <summary>{l("추가 연결 · 선택 사항", "More connections · Optional")}</summary>
                  <button
                    className="sf-more-sources"
                    disabled={busy}
                    onClick={() => {
                      setFolder("");
                      expand(true);
                    }}
                  >
                    <FolderOpen />
                    {l("출처 설정과 지식 폴더", "Source settings and folders")}
                  </button>
                  {bot && (
                    <button
                      onClick={() => pick("existing")}
                      aria-pressed={mode === "existing"}
                      disabled={busy}
                    >
                      <Link2 />
                      {l("기존 Orca 봇 연결", "Connect existing Orca bot")}
                    </button>
                  )}
                  {!!tools.length && (
                    <button
                      onClick={() => pick("learn")}
                      aria-pressed={mode === "learn"}
                      disabled={!selected.length || busy}
                    >
                      <Bot />
                      {l("AI 검토와 세션 전달", "AI reviews and delivery")}
                    </button>
                  )}
                </details>
              </div>
            )}
          </div>
          <div className="sf-first-summary">
            {mode === "learn" ? (
              <>
                <h3>{l("어느 프로젝트에 남길까요?", "Choose a project")}</h3>
                <p>
                  {l(
                    "연결 후 기준을 직접 적거나 작업 결과에서 제안을 받으세요. 승인한 기준만 이 폴더의 새 세션에 전달합니다.",
                    "Write a guideline or review suggestions from your work. Only approved guidelines go to new sessions in this folder.",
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
                {!quick && sources.fresh && !sources.writeLocked && (
                  <>
                    <label className="sf-switch">
                      <input
                        type="checkbox"
                        checked={notes}
                        disabled={busy}
                        onChange={(e) => createNotes(e.target.checked)}
                      />
                      {l("내장 Markdown 메모 폴더도 만들기", "Also create a Markdown notes folder")}
                    </label>
                    <small>
                      {l(
                        "선택 시 ~/.stillflow/knowledge에 분류와 템플릿을 만듭니다. 프로젝트 기준은 폴더 없이도 프로필에 저장됩니다.",
                        "Adds sections and templates under ~/.stillflow/knowledge. Project guidelines live in a profile and work without this folder.",
                      )}
                    </small>
                  </>
                )}
                {!selected.length ? (
                  <b>{l("도구를 하나 이상 선택하세요.", "Select at least one tool.")}</b>
                ) : selected.length > 1 ? (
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
                {!!selected.length && (
                  <>
                    <ReviewerOptions key={manager} {...reviewer} l={l} disabled={busy} />
                    <small>
                      {l(
                        selected.map(providerName).join(" · ") +
                          " 최종 응답 → " +
                          providerName(manager) +
                          " 검토",
                        "Final responses from " +
                          selected.map(providerName).join(" · ") +
                          " → " +
                          providerName(manager),
                      )}
                      <br />
                      {l(
                        "프로젝트당 24시간에 최대 3회 AI 사용량이 발생합니다.",
                        "Up to 3 reviews per project in 24 hours may use your quota.",
                      )}
                    </small>
                  </>
                )}
              </>
            ) : mode === "existing" ? (
              <>
                <h3>{l("쓰던 봇이 계속 담당합니다.", "Keep your current manager.")}</h3>
                <Picker
                  value={profile}
                  aria-label={l("담당 봇", "Manager bot")}
                  disabled={busy}
                  onChange={(e) => {
                    setProfile(e.target.value);
                    setInterviews(false);
                  }}
                >
                  <option value="">{l("봇 선택", "Choose bot")}</option>
                  {sources.profiles.map((v) => (
                    <option key={v} value={v}>
                      {botLabel(sources, v, l)}
                    </option>
                  ))}
                </Picker>
                <p>
                  {l(
                    "처음에는 이 봇이 모든 프로젝트를 맡습니다. 원래 기억과 인터뷰, 위임, 자동화를 유지하고 로컬 AI는 따로 검토하지 않아요.",
                    "Your bot initially manages all projects. It keeps its memory, interviews, delegation and schedules. Local reviews stay off.",
                  )}
                </p>
                <small>
                  {l(
                    "내 차례에서 등록된 질문에 답하세요. Slack을 쓰는 봇은 연결 후 원문 연결을 따로 검토할 수 있어요. 기존 지식 폴더는 읽기 전용으로 열립니다.",
                    "Answer registered questions in Your turn. If your bot uses Slack, you can review message linking after setup. Existing knowledge folders open read-only.",
                  )}
                </small>
                <button
                  className="sf-soft"
                  disabled={busy}
                  onClick={() => (folder ? setFolder("") : void selectFolder(true))}
                >
                  <FolderOpen />
                  {folder
                    ? l("폴더 선택 취소 · 읽기 전용", "Clear read-only folder selection")
                    : l("기존 지식 폴더 연결 · 선택", "Link a knowledge folder · optional")}
                </button>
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
                <small className="demo-caption">
                  {l(
                    "예시 · 세션 3개 중 한 곳만 내 차례",
                    "Sample · One of three sessions needs you",
                  )}
                </small>
                <Sessions l={l} />
                <h3>{l("분홍 매듭이 내 차례예요.", "A pink knot marks your turn.")}</h3>
                <p>
                  {l(
                    "쓰던 창에서 답하세요. 보드만 열면 학습 훅, AI 검토, 지식 폴더가 필요 없어요.",
                    "Answer in your original window. The board needs no learning hooks, AI reviews or knowledge folder.",
                  )}
                </p>
              </>
            )}
            {mode === "board" && (
              <small>
                {noSources
                  ? l(
                      "표시할 도구를 고르거나 예시로 체험하세요.",
                      "Choose a tool above or try an example.",
                    )
                  : orcaSessions
                    ? l(
                        "Orca 세션만 연결해도 됩니다. 봇 연결은 별도로 선택하세요.",
                        "Orca sessions work without a bot. Connect a bot separately if needed.",
                      )
                    : l(
                        "메뉴 막대에서 내 차례를 열 수 있습니다. 실행 승인은 원래 창에서 하세요.",
                        "Open Your turn from the menu bar. Approve commands in your original window.",
                      )}
              </small>
            )}
          </div>
        </div>
        {cancelled && (
          <p role="status">
            {l(
              "연결을 취소했어요. 프로젝트 학습은 꺼져 있습니다.",
              "Connection cancelled. Project learning is off.",
            )}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="sf-first-actions">
          {quick ? (
            <button className="ag-back" disabled={busy} onClick={props.back}>
              {l("보드로 돌아가기", "Back to board")}
            </button>
          ) : (
            <>
              <button className="sf-demo-link" disabled={busy} onClick={() => preview(true)}>
                {l("예시로 체험하기", "Try an example")}
              </button>
            </>
          )}
          <button
            className="sf-solid"
            disabled={
              busy ||
              (mode === "learn" && (!chosen || !selected.length)) ||
              (mode === "existing" && !profile)
            }
            onClick={() => void start()}
          >
            {mode === "learn"
              ? !chosen
                ? l("먼저 폴더를 선택하세요", "Choose a folder first")
                : l("연결 내용 확인", "Review connection")
              : mode === "existing"
                ? l("기존 봇으로 시작", "Continue with bot")
                : noSources
                  ? l("연결 없이 둘러보기", "Explore without sources")
                  : l("보드 열기", "Open board")}
            <ArrowRight />
          </button>
        </div>
      </section>
      {demo && <Example l={l} close={() => preview(false)} />}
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
              "등록된 질문은 내 차례에서 답하세요. 기존 봇의 기억, 위임, 인터뷰와 일정은 유지됩니다.",
              "Reply to registered questions in Your turn. Your bot keeps its memory, delegation, interviews and schedule.",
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
            "업무의 더보기에서 인계할 메모를 복사하거나 받는 세션을 지정하세요. 다음에도 쓸 교훈은 기억에 추가하고 내 차례에서 검토하세요.",
            "Open More actions on a task to copy a note or choose a session. Save a lesson in Memory and review it under Your turn → Review later.",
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
