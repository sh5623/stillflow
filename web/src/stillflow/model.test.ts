import { describe, it, expect } from "vitest";
import { arrange, bySessionStart, creationLabel, duration, elapsedOrigin } from "./boardOrder";
import { activeWork } from "./history";
import { snapshot, providers } from "./model";

const enabled = { claude: true, codex: true, gemini: true, grok: true };
const row = {
  id: "claude:a",
  sources: ["claude"],
  client: "terminal",
  title: "Layout",
  state: "reply",
  updated: 500,
  questions: [{ title: "Which?", options: ["Top", "Bottom"] }],
};
function feed(rows: unknown[], unavailable: string[] = [], partialSources: string[] = []) {
  return JSON.stringify({ rows, unavailable, partialSources, checked: 1000 });
}

describe("live sessions", () => {
  it.each(providers)("accepts a structured %s question with an optional body", (provider) => {
    const item = { ...row, id: provider + ":a", sources: [provider] };
    expect(snapshot(feed([item]), enabled).items[0]?.questions).toEqual(row.questions);
    expect(snapshot(feed([{ ...item, questions: undefined }]), enabled).items[0]?.stage).toBe(
      "reply",
    );
    expect(snapshot(feed([item]), { ...enabled, [provider]: false }).items).toEqual([]);
  });
  it("keeps waits, errors, permissions and stale questions out of needs you", () => {
    for (const override of [
      { state: "running" },
      { state: "waiting" },
      { state: "done" },
      { state: "issue" },
      { approval: true },
    ]) {
      const item = snapshot(feed([{ ...row, ...override }]), enabled).items[0];
      expect(item?.stage).not.toBe("reply");
      expect(item?.questions).toEqual([]);
    }
  });
  it("omits unavailable, ambiguous and unrecognized sources", () => {
    const rows = [
      row,
      { ...row, id: "codex:a" },
      { ...row, sources: ["claude", "codex"] },
      { ...row, id: "orca:x", sources: ["orca"] },
    ];
    expect(snapshot(feed(rows, ["claude"]), enabled).items).toEqual([]);
    expect(snapshot(feed(rows), enabled).items).toHaveLength(1);
    expect(
      snapshot(feed([row], ["gemini"], ["grok"]), { ...enabled, gemini: false, grok: false }),
    ).toMatchObject({ unavailable: [], partial: [] });
  });
  it("separates an app with no readable session from work", () => {
    const { items, apps } = snapshot(feed([{ ...row, appOnly: true }]), enabled);
    expect(items).toEqual([]);
    expect(apps).toEqual(["claude"]);
  });
  it("history always puts the most recent activity first, including completed work", () => {
    const items = snapshot(
      feed([
        row,
        { ...row, id: "claude:b", state: "running", updated: 900 },
        { ...row, id: "claude:c", state: "running", updated: 100 },
        { ...row, id: "claude:d", state: "done", updated: 950 },
      ]),
      enabled,
    ).items;
    expect(arrange(items).map((x) => x.id)).toEqual([
      "claude:d",
      "claude:b",
      "claude:a",
      "claude:c",
    ]);
    expect(items[0]?.id).toBe("claude:a");
  });
  it("uses session ID as the tie-breaker even if the source order changes", () => {
    const items = snapshot(
      feed([row, { ...row, id: "claude:b", state: "waiting" }]),
      enabled,
    ).items;
    expect(arrange(items)).toEqual(arrange([...items].reverse()));
  });
  it("keeps input requests on the left and moves ordinary waits and completed work to history", () => {
    const items = snapshot(
      feed([
        row,
        { ...row, id: "claude:b", state: "waiting" },
        { ...row, id: "claude:c", state: "waiting", approval: true },
        { ...row, id: "claude:d", state: "unconfirmed" },
        { ...row, id: "claude:e", state: "reply", approval: true },
        { ...row, id: "claude:f", state: "done" },
      ]),
      enabled,
    ).items;
    expect(activeWork(items).map((x) => x.id)).toEqual([
      "claude:a",
      "claude:c",
      "claude:d",
      "claude:e",
    ]);
  });
  it("rejects a malformed reading", () => {
    expect(() => snapshot("{}", enabled)).toThrow();
    expect(() => snapshot("{", enabled)).toThrow();
  });
});

describe("session lanes and task time", () => {
  const en = (_ko: string, text: string) => text;
  it("orders by session, ignoring latest activity and turn start when a stable time is known", () => {
    const items = snapshot(
      feed([
        { ...row, id: "claude:b", sessionStarted: 20, started: 300, updated: 350 },
        { ...row, id: "claude:a", sessionStarted: 10, started: 475, updated: 500 },
        { ...row, id: "claude:c", firstSeen: 15, started: 450, updated: 900 },
        { ...row, id: "claude:d", sessionStarted: null, started: null, updated: 960 },
      ]),
      enabled,
    ).items;
    expect(bySessionStart(items, "oldest").map((i) => i.id)).toEqual([
      "claude:a",
      "claude:c",
      "claude:b",
      "claude:d",
    ]);
    expect(bySessionStart([...items].reverse(), "oldest")).toEqual(bySessionStart(items, "oldest"));
    expect(items[0]?.id).toEqual("claude:b");
  });
  it("formats elapsed wall time across unit boundaries", () => {
    expect([0, 59, 60, 3599, 3600, 3720, 86400, 90000].map((n) => duration(n, en))).toEqual([
      "0s",
      "59s",
      "1m 00s",
      "59m 59s",
      "1h 00m",
      "1h 02m",
      "1d 0h",
      "1d 1h",
    ]);
  });
  it("keeps task, session and observation distinct, ignoring clock errors and last activity", () => {
    const item = snapshot(
      feed([{ ...row, started: 800, sessionStarted: 100, firstSeen: 250 }]),
      enabled,
    ).items[0]!;
    expect(elapsedOrigin(item, 1000)).toEqual({ at: 800, kind: "task" });
    expect(elapsedOrigin({ ...item, started: 1e9 }, 1000)).toEqual({ at: 100, kind: "session" });
    expect(elapsedOrigin({ ...item, started: 0, sessionStarted: null }, 1000)).toEqual({
      at: 250,
      kind: "seen",
    });
    expect(
      elapsedOrigin({ ...item, started: null, sessionStarted: null, firstSeen: NaN }, 1000),
    ).toBeNull();
  });
});

describe("session creation order", () => {
  it.each(["newest", "oldest"] as const)(
    "keeps %s order across fresh requests, activity and questions",
    (order) => {
      const items = snapshot(
        feed([
          {
            ...row,
            id: "codex:current",
            sources: ["codex"],
            sessionStarted: 100,
            started: 850,
            updated: 875,
          },
          { ...row, id: "claude:earliest", sessionStarted: 20, started: 300, updated: 990 },
          { ...row, id: "claude:later", sessionStarted: 470, started: 700, updated: 880 },
          { ...row, id: "claude:unknown", sessionStarted: null, started: 900, updated: 1000 },
        ]),
        enabled,
      ).items;
      const expected =
        order === "newest"
          ? ["claude:later", "codex:current", "claude:earliest", "claude:unknown"]
          : ["claude:earliest", "codex:current", "claude:later", "claude:unknown"];
      expect(bySessionStart(items, order).map((x) => x.id)).toEqual(expected);
      const changed = items
        .slice()
        .reverse()
        .map((item, i) => ({
          ...item,
          started: 1000 + i,
          updated: 1200 + i,
          stage: "running" as const,
        }));
      expect(bySessionStart(changed, order).map((x) => x.id)).toEqual(expected);
    },
  );
  it("uses stable first observations, breaks ties by session ID and never substitutes a turn clock", () => {
    const items = snapshot(
      feed([
        { ...row, id: "claude:z", started: null, sessionStarted: 350 },
        { ...row, id: "claude:d", started: 451, firstSeen: 300 },
        { ...row, id: "claude:c", started: 488, firstSeen: 300, updated: 900 },
        { ...row, id: "claude:x", started: 180 },
        { ...row, id: "claude:a", started: null, sessionStarted: null },
      ]),
      enabled,
    ).items;
    expect(bySessionStart(items, "newest").map((i) => i.id)).toEqual([
      "claude:z",
      "claude:c",
      "claude:d",
      "claude:a",
      "claude:x",
    ]);
    expect(bySessionStart(items, "oldest").map((i) => i.id)).toEqual([
      "claude:c",
      "claude:d",
      "claude:z",
      "claude:a",
      "claude:x",
    ]);
    for (const order of ["newest", "oldest"] as const) {
      expect(bySessionStart(items, order)).toEqual(bySessionStart([...items].reverse(), order));
    }
  });
});

it("shows the actual sort date across days, and labels the first observation explicitly", () => {
  const now = new Date(2026, 11, 30, 15, 30).getTime();
  const t = (_ko: string, en: string) => en;
  const item = snapshot(
    feed([
      {
        ...row,
        started: now,
        sessionStarted: new Date(2026, 11, 29, 23, 58, 15).getTime(),
        firstSeen: new Date(2026, 11, 30, 12, 20, 2).getTime(),
      },
    ]),
    enabled,
  ).items[0]!;
  expect(creationLabel(item, t, now)).toMatchObject({ label: "Created", text: "12/29 23:58:15" });
  expect(creationLabel({ ...item, sessionStarted: null }, t, now)).toMatchObject({
    label: "First seen",
    text: "12:20:02",
  });
  expect(
    creationLabel({ ...item, sessionStarted: Number.MAX_SAFE_INTEGER, firstSeen: 0 }, t, now),
  ).toBeNull();
});
