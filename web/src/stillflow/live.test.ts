import { it, expect } from "vitest";

import type { Pulse } from "@/lib/api/generated/Pulse";

import { enabledFeeds, feedTitle, keepOffline, overlay } from "./live";
const pulse: Pulse = {
  checked: 100,
  limited: false,
  unavailable: [],
  rows: [
    {
      id: "codex:1",
      title: "업무",
      project: "pay",
      state: "running",
      agents: ["Codex"],
      sources: ["codex"],
      started: 3,
      updated: 99,
    },
    {
      id: "orca:2",
      title: "업무",
      project: "pay",
      state: "reply",
      agents: ["Claude"],
      sources: ["orca", "claude"],
      started: null,
      updated: 100,
    },
  ],
};
it("does not merge unrelated sessions with identical names", () => {
  expect(overlay([], pulse)).toHaveLength(2);
});
it("keeps only unavailable sources as stale and clears them upon a successful empty read", () => {
  const stale = keepOffline(pulse, { ...pulse, unavailable: ["codex"], rows: [] });
  expect(overlay([], stale)).toMatchObject([
    { id: "codex:1", stage: "waiting", live: { stale: true } },
  ]);
  expect(keepOffline(stale, { ...pulse, rows: [] }).rows).toHaveLength(0);
});
it("merges matching IDs with existing details without replacing a reply with an old snapshot", () => {
  const [prior] = overlay([], pulse);
  if (!prior) throw new Error();
  const current = overlay([{ ...prior, details: ["record"], stage: "running" }], {
    ...pulse,
    rows: [{ ...pulse.rows[0]!, state: "reply" }],
  });
  expect(current).toMatchObject([{ stage: "reply", details: ["record"] }]);
});

it("uses one neutral agent label regardless of the selected profile", () => {
  const feeds = enabledFeeds({
    configured: true,
    profiles: ["sample-1"],
    profile: "sample-1",
    ledgers: true,
    orca: true,
    orcaAgents: true,
    claude: false,
    codex: false,
    folder: "",
    cli: true,
  });
  expect(feeds.map(feedTitle)).toEqual(["Orca", "agent"]);
});
