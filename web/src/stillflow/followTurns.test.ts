import { expect, it } from "vitest";
import { canFollow, pruneVisits, recordVisit } from "./followTurns";
import type { Item } from "./model";
import { markFor, summarize, type ReviewMark } from "./results";
import { indexKnowledge } from "./knowledge";

const t: Item = {
  id: "codex:00000000-0000-4000-8000-000000000011",
  source: "live",
  title: "Orders",
  space: "work",
  agents: ["Codex"],
  stage: "reply",
  start: 12,
  updated: 23,
  links: [],
  details: [],
  live: {
    sources: ["codex"],
    stale: false,
    project: "shop",
    client: "terminal",
    resultKey: "session",
    turnKey: "first",
    questionKey: "question",
    questions: [{ title: "Private decision", options: ["Internal"] }],
  },
};
const visits = recordVisit(new Map(), t, 50);
const ended: Item = {
  ...t,
  stage: "done",
  updated: 100,
  live: { ...t.live!, questions: undefined, endedAt: 80 },
};
const list = (item: Item, marks: ReviewMark[] = [], active = visits, offline = false) =>
  summarize(
    [item],
    indexKnowledge(undefined, []),
    marks,
    undefined,
    120,
    (_, s) => s,
    offline,
    active,
  );

it("follows only a visited CLI prompt and keeps no text, draft or input", () => {
  expect(canFollow(t)).toBe(true);
  expect([...visits.values()]).toEqual([{ key: "first", openedAt: 50 }]);
  expect(recordVisit(visits, t, 60)).toBe(visits);
  for (const change of [
    { questions: [] },
    { turnKey: undefined },
    { stale: true },
    { approval: true },
    { client: "codex-app" as const },
  ]) {
    expect(canFollow({ ...t, live: { ...t.live!, ...change } })).toBe(false);
  }
  expect(list(t)).toEqual([]);
  expect(list({ ...t, stage: "running" })).toEqual([]);
  expect(list(ended, [], new Map())).toEqual([]);
  expect(list(ended)[0]).toMatchObject({
    key: "first",
    openedAt: 50,
    at: 80,
    state: "ready",
    original: "",
    evidence: [],
  });
  expect(list({ ...ended, stage: "issue" })[0]?.state).toBe("attention");
});
it("rejects unconfirmed, superseded and expired visits without replacing manual tracking", () => {
  const other = { ...ended, live: { ...ended.live!, turnKey: "next" } };
  expect(list(other)).toEqual([]);
  expect(list({ ...ended, live: { ...ended.live!, endedAt: undefined } })).toEqual([]);
  expect(list(ended, [], visits, true)).toEqual([]);
  expect(pruneVisits(visits, [other], 100).size).toBe(0);
  expect(pruneVisits(visits, [ended], 86400050).size).toBe(0);
  const checked = markFor(list(ended)[0]!, "checked", 100);
  expect(list({ ...ended, updated: 145 }, [checked])[0]?.state).toBe("checked");
  expect(list(other, [checked])).toEqual([]);
  expect(list(ended, [{ ...checked, key: "session" }]).map((r) => r.key)).toEqual(["session"]);
});
it("retains a deferred turn through expiry and never offers the next turn in its place", () => {
  const later = markFor(list(ended)[0]!, "later", 120, 500);
  const restored = JSON.parse(JSON.stringify([later])) as ReviewMark[];
  const next = { ...ended, live: { ...ended.live!, turnKey: "second" } };
  const detached = list(next, restored, new Map())[0]!;
  expect(detached).toMatchObject({
    key: "first",
    state: "later",
    detached: true,
    offline: true,
    at: 80,
  });
  expect(detached.item.live).toBeUndefined();
  expect(list(ended, restored, new Map())[0]).toMatchObject({ key: "first", state: "later" });
  expect(
    summarize([], indexKnowledge(undefined, []), restored, undefined, 501, (_, e) => e)[0]?.state,
  ).toBe("attention");
  expect(
    summarize(
      [],
      indexKnowledge(undefined, []),
      restored,
      undefined,
      501,
      (_, e) => e,
      false,
      undefined,
      false,
    ),
  ).toEqual([]);
  expect(list(ended, [markFor(detached, "checked", 505)])).toEqual([]);
  expect(JSON.stringify(later)).not.toMatch(/Private|Orders|Internal/);
});
