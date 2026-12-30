import { replaceEqualDeep, useQuery } from "@tanstack/react-query";

import { desktop, request } from "@/desktop/bridge";
import type { LiveRow } from "@/lib/api/generated/LiveRow";
import type { Pulse } from "@/lib/api/generated/Pulse";

import type { Item, Stage } from "./model";
import type { SourceSettings } from "./store";

export const sourceNames = {
  claude: "Claude Code",
  codex: "Codex",
  orca: "Orca",
  agent: "agent",
};
export type FeedName = keyof typeof sourceNames;
export const feedKeys = ["stillflow", "pulse"] as const;
const period = 3000;
const stage = (s: string): Stage =>
  s === "running" || s === "reply" || s === "issue" || s === "done" ? s : "waiting";
export function enabledFeeds(s?: SourceSettings) {
  const keys: FeedName[] = [];
  if (s?.claude) keys.push("claude");
  if (s?.codex) keys.push("codex");
  if (s?.orcaAgents) keys.push("orca");
  if (s?.orca && s.profile) keys.push("agent");
  return keys;
}
export function keepOffline(old: Pulse | undefined, next: Pulse): Pulse {
  if (!old || !next.unavailable.length) return next;
  const seen = new Set(next.rows.map((x) => x.id));
  const cached = old.rows.filter(
    (r) => !seen.has(r.id) && next.unavailable.includes(r.sources[0] ?? ""),
  );
  const retain =
    next.unavailable.includes("agent") && old.scope && (!next.scope || old.scope === next.scope);
  return {
    ...next,
    ...(retain && old.scope
      ? { scope: old.scope, ...(old.answered ? { answered: old.answered } : {}) }
      : {}),
    rows: [...next.rows, ...cached],
  };
}
export function usePulse(s?: SourceSettings) {
  const feeds = enabledFeeds(s);
  const enabled = desktop && feeds.length > 0;
  const live = useQuery<Pulse>({
    queryKey: [...feedKeys, s?.profile, !!s?.threadChecks, ...feeds],
    queryFn: async () => JSON.parse(await request<string>("pulse")) as Pulse,
    enabled,
    refetchInterval: period,
    // Page visibility (not keyboard focus) keeps secondary monitors live.
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 0,
    retry: false,
    gcTime: 0,
    structuralSharing: (old, next) =>
      replaceEqualDeep(old, keepOffline(old as Pulse | undefined, next as Pulse)),
  });
  return { live, feeds, enabled };
}

function compose(row: LiveRow, prior: Item | undefined, offline: boolean): Item {
  const finished = row.state === "done";
  const sources = row.sources.filter((key) => Object.hasOwn(sourceNames, key));
  const stale = offline && !finished;
  return {
    id: row.id,
    title: prior?.title || row.title,
    space: "work",
    agents: row.agents.length ? row.agents : (prior?.agents ?? []),
    start: row.started ?? prior?.start ?? null,
    updated: row.updated || prior?.updated || null,
    nextCheck: row.state === "waiting" ? row.next : undefined,
    source: "live",
    stage: stale ? (prior?.stage === "reply" ? "reply" : "waiting") : stage(row.state),
    details: prior?.details ?? [],
    links: prior?.links ?? [],
    live: {
      questionKey: row.questionKey,
      resultKey: row.resultKey,
      turnKey: row.turnKey,
      endedAt: row.endedAt,
      slackRoute: stale ? undefined : row.slackRoute,
      questionRevision: row.questionRevision,
      slackOnly: row.slackOnly,
      slackAnswered: row.slackAnswered,
      sharedThread: row.sharedThread,
      delivery: row.delivery,
      threadResult: row.threadResult,
      client: row.client,
      approval: row.approval === true,
      sources,
      project: row.project,
      stale,
      questions: stale || row.state !== "reply" ? undefined : row.questions,
    },
  };
}
// The pulse owns live state; the slower history snapshot owns evidence and source links.
export function overlay(
  items: Item[],
  pulse?: Pick<Pulse, "rows" | "unavailable">,
  offline = false,
): Item[] {
  if (!pulse) return items;
  const byID = new Map(items.map((item) => [item.id, item]));
  for (const row of pulse.rows) {
    if (row.id.startsWith("thread:")) continue; // Legacy chat inferences never enter Your turn.
    const prior = byID.get(row.id);
    if (prior?.task) continue;
    byID.set(
      row.id,
      compose(row, prior, offline || pulse.unavailable.includes(row.sources[0] ?? "")),
    );
  }
  return [...byID.values()];
}
export function feedTitle(key: string) {
  return Object.hasOwn(sourceNames, key) ? sourceNames[key as FeedName] : key;
}
