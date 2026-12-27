import { useQuery } from "@tanstack/react-query";
import { Bot, CircleCheck, CircleHelp, Clock, Link2Off, Pause, RefreshCw } from "lucide-react";
import { createContext, useContext } from "react";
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
