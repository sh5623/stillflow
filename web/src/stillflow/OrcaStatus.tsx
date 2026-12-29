import { useQuery } from "@tanstack/react-query";
import { Bot, CircleCheck, CircleHelp, Clock, Link2Off, Pause, RefreshCw } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { desktop, request } from "@/desktop/bridge";
import type { Profile, Response, Studio } from "./continuity";
import type { Localize } from "./Forms";
import type { SourceSettings } from "./store";

export type LiveIdentity = {
  status: "unavailable" | "checking" | "mismatch" | "paused" | "connected";
  name?: string;
  picture?: string | undefined;
  emoji?: string | undefined;
  imageUnavailable?: boolean | undefined;
  slack?: boolean | undefined;
  slackTracking?: boolean | undefined;
  questionPolicyUpdate?: boolean | undefined;
  threadChecks?: boolean | undefined;
  provider?: string | undefined;
  profiles?: string[];
};
export type Presence = { identity: LiveIdentity; checking: boolean; refresh: () => void };
export const OrcaContext = createContext<Presence>({
  identity: { status: "unavailable" },
  checking: false,
  refresh: () => {},
});
export const useOrca = () => useContext(OrcaContext);

// Local aliases are the only editable profile values. Live identity never
// enters a save payload, storage, the library or an agent prompt.
export function resolveIdentity(data: Response | undefined): LiveIdentity {
  if (
    !data?.ok ||
    !data.bound ||
    typeof data.paused !== "boolean" ||
    !Array.isArray(data.linkedProfiles)
  )
    return { status: "unavailable" };
  if (data.paused) return { status: "paused", profiles: data.linkedProfiles };
  return {
    status: "connected",
    profiles: data.linkedProfiles,
    slack: data.slack,
    slackTracking: data.slackTracking,
    questionPolicyUpdate: data.questionPolicyUpdate,
    threadChecks: data.threadChecks,
    provider: data.provider,
    ...(data.profileName ? { name: data.profileName } : {}),
    picture: data.picture,
    emoji: data.emoji,
    imageUnavailable: data.imageUnavailable,
  };
}
export function forProfile(info: LiveIdentity, p?: Profile): LiveIdentity {
  if (p?.provider === "orca" && info.profiles && !info.profiles.includes(p.id))
    return { status: "mismatch" };
  return info;
}
export function appearance(p: Profile, info: LiveIdentity) {
  const view = forProfile(info, p);
  if (p.provider !== "orca" || !p.followOrca || view.status !== "connected" || !view.name) return p;
  return { ...p, name: view.name, picture: view.picture, emoji: view.emoji };
}
export function selectedAgent(profiles: Profile[], info: LiveIdentity) {
  if (info.status !== "connected") return;
  const matched = profiles.filter((p) => p.provider === "orca" && info.profiles?.includes(p.id));
  // Do not attribute work to one of several project aliases by list order.
  if (matched.length === 1) return appearance(matched[0]!, info);
  if (matched.length > 1 && matched.every((p) => p.followOrca))
    return appearance(matched[0]!, info);
}

// Only the source-matched identity labels a task. The header and profile
// picker follow the saved manager even when another bot's feed is visible.
export function managerLabel(p: Profile, studio: Studio, info: LiveIdentity) {
  if (p.provider !== "orca" || !p.followOrca) return p;
  const live = appearance(p, info);
  if (live !== p) return live;
  const saved = studio.bots?.find((b) => b.key === p.managerKey);
  return saved ? { ...p, name: saved.name, picture: undefined, emoji: undefined } : p;
}
export function managerHeader(studio: Studio, info: LiveIdentity) {
  const bound = studio.profiles.filter((p) => p.provider === "orca");
  const selected =
    studio.profiles.length === 1 ? studio.profiles[0] : bound.find((p) => !p.project);
  const contact = selected ? managerLabel(selected, studio, info) : undefined;
  const issue = bound.some(
    (p) =>
      (studio.bots !== undefined && !studio.bots.some((b) => b.key === p.managerKey)) ||
      (info.status === "paused" && !!info.profiles?.includes(p.id)),
  );
  return { contact, issue };
}

export const orcaKey = ["stillflow", "orca-presence"] as const;
export function useOrcaPresence(
  sources: SourceSettings | undefined,
  profiles: Profile[],
  deskOpen: boolean,
): Presence {
  const associated = profiles.filter((p) => p.provider === "orca").map((p) => p.id);
  const enabled = !!(
    desktop &&
    sources?.profile &&
    (sources.orca || sources.ledgers) &&
    (associated.length || deskOpen)
  );
  const query = useQuery({
    queryKey: [...orcaKey, sources?.profile, ...associated],
    queryFn: async () => resolveIdentity(await request<Response>("agent", { op: "external" })),
    enabled,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    retry: false,
  });
  const identity: LiveIdentity =
    !enabled || query.isError ? { status: "unavailable" } : (query.data ?? { status: "checking" });
  return {
    identity,
    checking: query.isFetching,
    refresh: () => {
      if (enabled) void query.refetch({ cancelRefetch: false });
    },
  };
}

// The activity feed identifies the origin of a task. Inside the desk the
// selected manager has its own identity, even when that feed is hidden.
export function ManagerPresence({
  managerKey,
  children,
}: {
  managerKey: string;
  children: React.ReactNode;
}) {
  const query = useQuery({
    queryKey: [...orcaKey, "manager", managerKey],
    enabled: !!managerKey,
    queryFn: async () =>
      resolveIdentity(await request<Response>("agent", { op: "external", managerKey })),
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 30000,
    retry: false,
  });
  const identity: LiveIdentity = query.isError
    ? { status: "unavailable" }
    : (query.data ?? { status: "checking" });
  return (
    <OrcaContext.Provider
      value={{ identity, checking: query.isFetching, refresh: () => void query.refetch() }}
    >
      {children}
    </OrcaContext.Provider>
  );
}

export function Status({
  p,
  l,
  onLink,
}: {
  p?: Profile | undefined;
  l: Localize;
  onLink?: (() => void) | undefined;
}) {
  const { identity, checking, refresh } = useOrca();
  const info = forProfile(identity, p);
  const connected = info.status === "connected";
  const pending = info.status === "checking";
  const label = connected
    ? l("Orca 연결됨", "Orca connected")
    : pending
      ? l("Orca 확인 중", "Checking Orca")
      : info.status === "paused"
        ? l("봇 일시 중지", "Bot paused")
        : info.status === "mismatch"
          ? l("연결한 봇이 다릅니다", "Different bot selected")
          : l("Orca 확인 불가", "Orca unavailable");
  const Icon = connected
    ? CircleCheck
    : pending
      ? Clock
      : info.status === "paused"
        ? Pause
        : CircleHelp;
  const linked = connected && info.slack === true;
  const disconnected = connected && info.slack === false;
  const SlackIcon = linked ? CircleCheck : disconnected ? Link2Off : pending ? Clock : CircleHelp;
  return (
    <div className="ag-connection" role="status">
      <span
        className="ag-badge"
        data-tone={connected ? "success" : pending ? "pending" : "warning"}
        data-state={info.status}
      >
        <Icon aria-hidden="true" />
        {label}
      </span>
      <span
        className="ag-badge"
        data-tone={linked ? "success" : pending ? "pending" : disconnected ? "neutral" : "warning"}
        data-state={linked ? "slack-linked" : disconnected ? "slack-unlinked" : "slack-unknown"}
      >
        <SlackIcon aria-hidden="true" />
        {linked
          ? l("Slack 연결 완료", "Slack connected")
          : disconnected
            ? l("Slack 미연결", "Slack not connected")
            : pending
              ? l("Slack 확인 중", "Checking Slack")
              : l("Slack 확인 불가", "Slack unverified")}
      </span>
      <button
        className="ag-refresh"
        type="button"
        disabled={checking}
        onClick={refresh}
        aria-label={l("연결 상태 새로고침", "Refresh connection status")}
        title={l("연결 상태 새로고침", "Refresh connection status")}
      >
        <RefreshCw aria-hidden="true" />
      </button>
      {disconnected && onLink && (
        <button type="button" className="sf-soft" onClick={onLink}>
          {l("Slack 연결 요청", "Request Slack connection")}
        </button>
      )}
    </div>
  );
}

export function SlackTracking({
  p,
  l,
  setupOnly = false,
  dismiss,
}: {
  p: Profile;
  l: Localize;
  setupOnly?: boolean;
  dismiss?: () => void;
}) {
  const { identity, refresh } = useOrca();
  const info = forProfile(identity, p);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const installed = info.slackTracking === true;
  if (
    p.provider !== "orca" ||
    info.status !== "connected" ||
    (!installed && !info.slack) ||
    (setupOnly && installed && !info.questionPolicyUpdate) ||
    info.slackTracking === undefined
  )
    return null;
  async function update(enable: boolean) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await request<Response>("agent", {
        op: "slackTracking",
        id: p.id,
        enable,
      });
      if (response.ok) refresh();
      else if (response.error !== "cancelled") setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="sf-tracking">
      <strong>
        {info.questionPolicyUpdate
          ? l("Slack 스레드에 처리 결과 남기기", "Report results in Slack threads")
          : installed
            ? l("Slack 질문 연결됨", "Slack question tracking enabled")
            : l("Slack에서 답하는 봇인가요?", "Reply to this bot in Slack?")}
      </strong>
      <small>
        {l(
          "내 차례에서 답변을 Orca에 보내면 기존 봇이 연결된 Slack 원문 스레드에 처리 결과를 남깁니다. 별도 Slack 앱은 필요하지 않아요.",
          "Reply via Orca in Your turn. Your existing bot reports the outcome in the verified Slack thread. No separate Slack app is needed.",
        )}
      </small>
      {installed && info.questionPolicyUpdate && info.slack && (
        <button type="button" className="sf-soft" disabled={busy} onClick={() => void update(true)}>
          {l("질문 등록 기준 업데이트 검토", "Review decision tracking update")}
        </button>
      )}
      {(!setupOnly || !installed) && (
        <button
          type="button"
          className="sf-soft"
          disabled={busy}
          onClick={() => void update(!installed)}
        >
          {installed
            ? l("질문 연결 해제", "Remove question tracking")
            : l("변경 내용 검토", "Review setup")}
        </button>
      )}
      {dismiss && (
        <button className="sf-soft" type="button" onClick={dismiss} disabled={busy}>
          {l("나중에", "Later")}
        </button>
      )}
      {failed && (
        <small role="alert">
          {l(
            "설정을 적용하지 못했습니다. 연결된 봇과 안내 파일을 확인하세요.",
            "Could not apply this change. Check the bot and its instructions.",
          )}
        </small>
      )}
    </section>
  );
}
export function AgentMark({
  profile,
  small = false,
}: {
  profile?: Profile | undefined;
  small?: boolean;
}) {
  const pic = profile?.picture;
  return (
    <span aria-hidden="true" className={small ? "ag-mark small" : "ag-mark"}>
      {pic?.startsWith("data:image/png;base64,") ? (
        <img alt="" src={pic} />
      ) : (
        (profile?.emoji ?? <Bot />)
      )}
    </span>
  );
}

export function FindOriginal({
  l,
  id,
  stamp,
}: {
  l: Localize;
  id: string;
  stamp?: string | undefined;
}) {
  const { identity } = useOrca();
  const [state, set] = useState<"idle" | "review" | "requested" | "failed">("idle");
  if (
    !stamp ||
    identity.status !== "connected" ||
    !identity.slack ||
    !identity.slackTracking ||
    (id.startsWith("decision:") && !identity.threadChecks)
  )
    return null;
  const start = async () => {
    if (state === "review" || state === "requested") return;
    set("review");
    try {
      const result = await request<string>("findSlackOriginal", { id, questionKey: stamp });
      set(result === "requested" ? "requested" : result === "cancelled" ? "idle" : "failed");
    } catch {
      set("failed");
    }
  };
  return (
    <div className="sf-slack-source">
      {state !== "requested" && (
        <button
          type="button"
          className="sf-soft"
          onClick={() => void start()}
          disabled={state === "review"}
        >
          {l("Slack 원문 찾기", "Find Slack original")}
        </button>
      )}
      {state === "requested" && (
        <small role="status">
          {l(
            id.startsWith("automation:")
              ? "봇에 원문 확인을 요청했습니다. 잠시 뒤 목록을 새로 고쳐 주세요."
              : "봇에 확인을 요청했습니다. 원문이 확인되면 이곳에서 스레드를 열 수 있어요.",
            id.startsWith("automation:")
              ? "Lookup requested. Refresh results shortly to check for a match."
              : "Lookup requested. A matching thread will appear here once confirmed.",
          )}
        </small>
      )}
      {state === "failed" && (
        <small role="alert">
          {l(
            "원문을 확인하지 못했습니다. 질문을 받은 대화를 직접 확인하세요.",
            "Could not confirm the original. Check the conversation directly.",
          )}
        </small>
      )}
    </div>
  );
}
