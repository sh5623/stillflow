import { useQuery } from "@tanstack/react-query";
import { Bot, CircleCheck, CircleHelp, Clock, Link2Off, Pause, RefreshCw } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { desktop, request } from "@/desktop/bridge";
import type { Profile, Response } from "./continuity";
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

export function SlackTracking({ p, l }: { p: Profile; l: Localize }) {
  const { identity, refresh } = useOrca();
  const info = forProfile(identity, p);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const installed = info.slackTracking === true;
  if (
    p.provider !== "orca" ||
    info.status !== "connected" ||
    (!installed && !info.slack) ||
    info.slackTracking === undefined
  )
    return null;
  async function update() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await request<Response>("agent", {
        op: "slackTracking",
        id: p.id,
        enable: !installed,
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
        {installed
          ? l("Slack 질문 연결됨", "Slack question tracking enabled")
          : l("Slack에서 답하는 봇인가요?", "Reply to this bot in Slack?")}
      </strong>
      <small>
        {l(
          "원문이 확인되면 Slack 스레드를 엽니다. 봇이 그 질문의 답변을 확인하면 내 차례에서 제외합니다.",
          "Open the original Slack thread when identified. A bot-confirmed answer removes just that question from Your turn.",
        )}
      </small>
      {!info.threadChecks && (
        <small>
          {l(
            "일반 대화의 질문도 보려면 출처 설정에서 ‘일반 대화에서 답변 요청 찾기’를 켜세요.",
            "For untracked questions, enable Detect requests in bot conversations under Source settings.",
          )}
        </small>
      )}
      <button type="button" className="sf-soft" disabled={busy} onClick={() => void update()}>
        {installed
          ? l("질문 연결 해제", "Remove question tracking")
          : l("변경 내용 검토", "Review setup")}
      </button>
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
    !identity.threadChecks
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
            "봇에 확인을 요청했습니다. 원문이 확인되면 이곳에서 스레드를 열 수 있어요.",
            "Lookup requested. A matching thread will appear here once confirmed.",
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
