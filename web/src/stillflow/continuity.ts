import { useCallback, useEffect, useRef, useState } from "react";
import { desktop, request } from "@/desktop/bridge";
import type { Localize } from "./Forms";
export type Target = "claude" | "codex";
export type Provider = Target | "orca";
export type AgentTab = "handoff" | "review" | "setup";
export type RecordStatus =
  | "candidate"
  | "queued"
  | "bound"
  | "rule"
  | "offered"
  | "copied"
  | "revoked"
  | "cancelled"
  | "dismissed";
export type Recall = {
  id: string;
  kind: "candidate" | "handoff";
  status: RecordStatus;
  created: number;
  text: string;
  origins: string[];
  target?: Target;
  recipient?: string;
  sessions: string[];
  usedAt?: number;
  reviewedAt?: number;
  sourceTool?: Target;
  evidence?: string;
  question?: string;
  replaces?: string;
};
export type Profile = {
  id: string;
  project: string;
  name: string;
  purpose: string;
  provider: Provider;
  model: string;
  effort: string;
  icon: string;
  followOrca?: boolean;
  emoji?: string | undefined;
  picture?: string | undefined;
  template: string;
  enabled: Target[];
  visits?: { provider: Target; at: number; key: string }[];
  records: Recall[];
  botManaged?: boolean;
  managerKey?: string;
  savedOptions?: Partial<Record<Target, { model: string; effort: string }>>;
  sharingPaused?: boolean;
  learning?: { tools: Target[]; state: string; today: number; queued: boolean; checked: number };
  pins?: {
    id: string;
    current: boolean;
    text: string;
    offered: boolean;
    used: boolean;
    paused: boolean;
  }[];
};
export type Studio = {
  profiles: Profile[];
  unreadable?: number;
  installed: Target[];
  hooks: Target[];
  orca: boolean;
  bots?: { key: string; name: string }[];
  writeLocked?: boolean;
  managerHold?: boolean;
  reviewWrites?: boolean;
  writable?: boolean;
};
export type StartAgent = {
  compose?: boolean;
  setupRoute?: "existing" | "local";
  id?: string;
  tab?: AgentTab;
  source?: string;
  record?: string;
  trimmed?: boolean;
  recipient?: Target | undefined;
  input?: string;
  sessionLabels?: Record<string, string>;
  draft?: string;
  project?: string;
};
export type Command = { op: string; [key: string]: unknown };
export type Response = {
  ok: boolean;
  error?: string;
  selected?: string;
  reviewRecord?: string;
  picture?: string | undefined;
  imageToken?: string;
  profileName?: string;
  text?: string;
  candidate?: string;
  queued?: boolean;
  token?: string;
  project?: string;
  models?: { id: string; efforts: string[] }[];
  slack?: boolean;
  slackTracking?: boolean;
  questionPolicyUpdate?: boolean;
  threadChecks?: boolean;
  paused?: boolean;
  bound?: boolean;
  linkedProfiles?: string[];
  emoji?: string | undefined;
  imageUnavailable?: boolean;
  provider?: string;
} & Partial<Studio>;
export const targets: Target[] = ["claude", "codex"];
export const providerName = (v: Provider) =>
  v === "claude" ? "Claude Code" : v === "codex" ? "Codex" : "Orca";
const empty: Studio = { profiles: [], installed: [], hooks: [], orca: false };
export const rulesOf = (p: Profile) =>
  p.provider === "orca" ? [] : p.records.filter((r) => r.status === "rule");
export const pendingOf = (p: Profile) =>
  p.provider === "orca" || p.botManaged ? [] : p.records.filter((r) => r.status === "candidate");
export function initialProfile(profiles: Profile[], start: StartAgent) {
  if (start.id) return profiles.find((p) => p.id === start.id);
  if (start.project) {
    const matches = profiles.filter((p) => p.project === start.project);
    if (matches.length === 1) return matches[0];
    if (start.source) return undefined;
  }
  return profiles.length === 1 || !start.source ? profiles[0] : undefined;
}
export function agentError(code: string, l: Localize) {
  const messages: Record<string, [string, string]> = {
    image: [
      "지원하는 이미지인지 확인하세요. 최대 10MB, 짧은 변 128px 이상입니다.",
      "Choose a supported image up to 10 MB, at least 128 px on each side.",
    ],
    cancelled: ["취소했습니다.", "Cancelled."],
    unavailable: [
      "연결을 확인할 수 없습니다. CLI 설치와 선택한 프로필을 확인하세요.",
      "Check the CLI installation and your selected profile.",
    ],
    timeout: ["응답 시간이 초과되었습니다.", "The request timed out."],
    invalid: [
      "입력 길이와 모델, 중복 기준을 확인하세요.",
      "Check input length, model and duplicate rules.",
    ],
    auth: ["선택한 CLI에서 먼저 로그인하세요.", "Sign in to the selected CLI first."],
    busy: [
      "같은 프로젝트의 프로필, 대기 중인 인계 또는 진행 중인 요청을 확인하세요.",
      "Check for a duplicate project, a queued handoff or an active request.",
    ],
    projectTaken: [
      "이 폴더에는 이미 담당자가 있습니다. 다른 폴더를 선택하거나 기존 프로필에서 담당자를 변경하세요.",
      "This folder already has a manager. Choose another folder or edit the existing profile.",
    ],
    projectRequired: [
      "추가할 봇이 맡을 프로젝트 폴더를 선택하세요.",
      "Choose a project folder for the additional bot.",
    ],
    stale: [
      "설정이나 원본이 바뀌었습니다. 연결과 파일 상태를 확인하세요.",
      "Check for changed files or a different connection.",
    ],
    limit: [
      "저장 한도에 도달했습니다. 내용을 줄이거나 이전 기록을 정리하세요.",
      "Shorten the text or clear older records to free up space.",
    ],
    uncertain: [
      "전달 여부를 확인할 수 없습니다. 다시 보내기 전에 Orca에서 확인하세요.",
      "Delivery is unconfirmed. Check Orca before sending again.",
    ],
  };
  return Object.hasOwn(messages, code)
    ? l(...messages[code]!)
    : l(
        "처리하지 못했습니다. 모델과 연결 상태를 확인하세요.",
        "Could not complete the request. Check your model and connection.",
      );
}
export function useStudio() {
  const [state, set] = useState<Studio>(empty);
  const [loaded, setLoaded] = useState(false);
  const [error, fail] = useState(false);
  const latest = useRef(0);
  const mutating = useRef(0);
  const dispatch = useCallback(async (args: Command): Promise<Response> => {
    if (args.op === "state" && mutating.current > 0) return { ok: true };
    const mutation = [
      "startProject",
      "saveLocalDecision",
      "learning",
      "reviewNow",
      "save",
      "record",
      "decide",
      "archive",
      "hook",
      "pin",
      "unpin",
      "usedNote",
      "pauseNote",
    ].includes(args.op);
    if (mutation) mutating.current++;
    const turn = ++latest.current;
    try {
      const result = await request<Response>("agent", args);
      if (result?.profiles && result.ok && (args.op !== "state" || turn === latest.current)) {
        set(result as Studio);
        setLoaded(true);
        fail(false);
      }
      if (args.op === "state" && !result?.ok) fail(true);
      return result ?? { ok: false, error: "unavailable" };
    } catch {
      if (args.op === "state") fail(true);
      return { ok: false, error: "unavailable" };
    } finally {
      if (mutation) mutating.current--;
    }
  }, []);
  useEffect(() => {
    if (!desktop) return;
    const refresh = () => {
      if (!document.hidden) void dispatch({ op: "state" });
    };
    // Initial launch may be occluded. Load the profile before waiting for a focus event.
    void dispatch({ op: "state" });
    const timer = setInterval(refresh, 12000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [dispatch]);
  return { state, error, dispatch, loaded };
}
export type Hub = Pick<ReturnType<typeof useStudio>, "state" | "error" | "dispatch">;

// An active tool or an explicit assignee is evidence. A manager chosen to
// draft the note is not evidence of which tool was doing the work.
export function sourceRecipient(sources: string[], agents: string[]): Target | undefined {
  const found = new Set<Target>();
  for (const raw of [...sources, ...agents]) {
    const name = raw.toLowerCase().trim();
    if (name === "claude" || name === "claude code" || name === "claude-code") found.add("claude");
    if (name === "codex") found.add("codex");
  }
  return found.size === 1 ? [...found][0] : undefined;
}
