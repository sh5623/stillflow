import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  ChevronRight,
  Layers2,
  Link2,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { Status } from "./OrcaStatus";
import type { Profile, StartAgent } from "./continuity";
import { SourceForm, type Localize } from "./Forms";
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
      available
        ? l(
            "Orca의 기억과 Slack을 그대로 사용합니다. 필요하면 역할만 추가하세요.",
            "Keep your Orca memory and Slack. Add a role only if needed.",
          )
        : l(
            "Orca에서 봇을 설정한 뒤 연결할 수 있습니다.",
            "Set up a bot in Orca before connecting.",
          ),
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
      {cards.map(([key, Icon, title, desc]) => (
        <button
          type="button"
          key={key}
          onClick={() => choose(key)}
          disabled={key === "existing" && !available}
        >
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
  const [route, set] = useState<Route>();
  const [failed, fail] = useState(false);
  if (!route)
    return (
      <div className="sf sf-welcome">
        <div className="sf-form ag-intro">
          <div className="sf-panelhead">
            <img src={word} width="145" alt="Stillflow" />
            <button onClick={() => void language().catch(() => fail(true))}>
              {l("English", "한국어")}
            </button>
          </div>
          <h2>{l("어떻게 시작할까요?", "How would you like to start?")}</h2>
          <Paths l={l} available={sources.cli && sources.profiles.length > 0} choose={set} />
          {failed && (
            <p role="alert">{l("언어를 저장할 수 없습니다.", "Could not save language.")}</p>
          )}
          <small>
            <ShieldCheck size={16} />
            {l(
              "선택한 출처만 읽습니다. 계정 로그인은 각 도구에서 진행하세요.",
              "Choose what to connect. Sign in with each tool directly.",
            )}
          </small>
        </div>
      </div>
    );
  const existing = route === "existing";
  return (
    <div className="sf sf-welcome">
      <SourceForm
        initial={existing ? { ...sources, orca: true } : sources}
        first
        l={l}
        onLanguage={language}
        back={() => set(undefined)}
        next={route !== "board"}
        existing={existing}
        onApply={(s) =>
          apply(s, route === "board" ? null : { setupRoute: existing ? "existing" : "local" })
        }
      />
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
      {external && <Status p={profile} l={l} />}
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
        <h3>{l("첫 업무를 이어가는 방법", "Your first handoff")}</h3>
        <p>
          {l(
            "1. 보드에서 업무를 열고 ‘다른 AI로 이어가기’를 누릅니다.\n2. 전달할 내용과 AI를 확인하고 인계 메모를 검토합니다.\n3. 새 세션에 제공하거나 필요한 메모만 복사합니다.",
            "1. Select a task and choose Continue with another AI.\n2. Review the recipient and the handoff note.\n3. Queue the note for a fresh session or copy it.",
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
