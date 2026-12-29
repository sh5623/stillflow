import { expect, it } from "vitest";
import { arrange, updatedTime } from "./boardOrder";
import { activityTimes } from "./activity";
import {
  checkSample,
  clockText,
  markFor,
  recurrence,
  replaceMark,
  readMarks,
  summarize,
} from "./results";
import { indexKnowledge } from "./knowledge";
import { botLabel } from "./Forms";
import type { Item } from "./model";
import type { Pulse } from "@/lib/api/generated/Pulse";
const l = (_: string, en: string) => en;
const item = (id: string, n: number): Item => ({
  id,
  title: "Shared title",
  space: "work",
  stage: "running",
  source: "live",
  start: 100,
  updated: n,
  links: [],
  details: [],
  agents: [],
  live: { sources: ["codex"], resultKey: id + "-proof", project: "Gallery", stale: false },
});
const job = { ...item("job:7", 3000), stage: "done" as const };
it("preserves the position of a returning source and ignores activity heartbeats", () => {
  const a = item("a", 10),
    b = item("b", 6),
    c = item("c", 4);
  const prior = arrange([], [a, b, c]);
  const gap = arrange(prior, [a, c]);
  const returned = arrange(gap, [a, c, { ...b, updated: 50 }]);
  expect(returned).toEqual(prior);
  const timeline = activityTimes(new Map(), [a, b, c]);
  expect(activityTimes(timeline, [{ ...b, updated: 80 }, a, c])).toBe(timeline);
  expect(activityTimes(timeline, [{ ...b, updated: 80, stage: "reply" }, a, c]).get("b")?.at).toBe(
    80,
  );
});
const index = indexKnowledge({
  checked: 3200,
  flow: [],
  unavailable: [],
  entries: [
    {
      id: job.id,
      title: job.title,
      kind: "job",
      at: 3000,
      status: "done",
      body: "Changed the title",
      links: [],
      info: [],
      next: null,
    },
  ],
  traces: [
    {
      job: job.id,
      created: 100,
      request: "Edit invitation",
      goal: "Show date",
      branches: [{ worker: "wk", agent: "Claude", report: "Mobile preview passed" }],
    },
  ],
});
const pulse: Pulse = {
  scope: "one",
  answered: [{ at: 2000, id: job.id, key: "one", delivery: "responded" }],
  rows: [],
  unavailable: [],
  limited: false,
  checked: 3001,
};
it("keeps all 30 board rows in place across repeated updates and moves them only on sort", () => {
  const tasks = Array.from({ length: 30 }, (_, i) => item("codex:" + i, i + 1));
  let order = arrange([], tasks);
  const initial = [...order];
  for (let i = 0; i < 100; i++) {
    const changed = tasks[i % 30]!;
    changed.updated = 1000 + i;
    changed.stage = i % 2 ? "reply" : "running";
    order = arrange(order, tasks.reverse());
    expect(order).toEqual(initial);
  }
  const newer = item("new", 5000);
  expect(arrange(order, [newer, ...tasks])).toEqual([...initial, "new"]);
  expect(arrange(order, [newer, ...tasks], true)[0]).toBe("new");
  expect(updatedTime(null, 3000)).toBe("—");
  expect(updatedTime(120000, 120001)).toMatch(/^\d\d:\d\d$/);
  expect(clockText({ ...newer, start: null }, 5000, l)).toBe("Start unknown");
  expect(clockText({ ...job, start: 1000, updated: 61000 }, 9000000, l)).toContain("1m");
});
it("sorts incoming and changed work continuously, keeps ties stable and freezes on exit", () => {
  const a = item("a", 10),
    b = item("b", 9),
    c = item("c", 12);
  const start = arrange([], [a, b], true);
  const next = arrange(start, [b, c, a], true);
  expect(next).toEqual(["c", "a", "b"]);
  b.updated = 13;
  const sorted = arrange(next, [a, c, b], true);
  expect(sorted).toEqual(["b", "c", "a"]);
  c.updated = 13;
  expect(arrange(sorted, [c, b, a], true)).toBe(sorted);
  a.updated = 80_000;
  expect(arrange(sorted, [a, c, b], true, 200)).toBe(sorted);
  expect(arrange(sorted, [a, c, b])).toBe(sorted);
  expect(arrange(sorted, [a, c, b, item("d", 99)])).toEqual([...sorted, "d"]);
});
it("binds answers to a scoped task and treats unattributable work as related", () => {
  const r = summarize([job], index, [], pulse, 4000, l)[0]!;
  expect(r.headline).toBe("Changed the title");
  expect(r.evidence).toContain("Mobile preview passed");
  expect(r.original).toBe("Show date");
  const checked = markFor(r, "checked", 4200);
  expect(JSON.stringify(checked)).not.toMatch(/title|invitation|Mobile/);
  expect(summarize([job], index, [checked], pulse, 5000, l)[0]!.state).toBe("checked");
  expect(summarize([{ ...job, updated: 5200 }], index, [checked], pulse, 5300, l)[0]!.state).toBe(
    "ready",
  );
  expect(
    summarize([job], index, [checked], { ...pulse, scope: "two", answered: [] }, 5000, l),
  ).toEqual([]);
  const multiple = {
    ...pulse,
    answered: [{ ...pulse.answered![0]!, at: 4400, key: "two" }, ...pulse.answered!],
  };
  const unrelated = summarize([job], index, [], multiple, 4500, l)[0]!;
  expect(unrelated.related).toBe(true);
  expect(unrelated.evidence).toEqual([]);
});
it("keeps explicit results and deferrals separate from replies and handles an offline restart", () => {
  const tasks = Array.from({ length: 30 }, (_, i) => ({
    ...item("codex:" + i, i + 1),
    stage: "done" as const,
  }));
  expect(summarize(tasks, index, [], undefined, 900, l)).toHaveLength(0);
  const tracked = tasks.map((t) => ({
    key: t.live!.resultKey!,
    tracked: true,
    revision: "",
    state: "open" as const,
    at: 1000,
  }));
  const review = summarize(tasks, index, tracked, undefined, 1100, l);
  expect(review).toHaveLength(30);
  const saved = review.map((r) => markFor(r, "later", 1200, 3000));
  const restored = readMarks(JSON.parse(JSON.stringify(saved)));
  expect(
    summarize(tasks, index, restored, undefined, 2000, l).every((r) => r.state === "later"),
  ).toBe(true);
  expect(
    summarize(tasks, index, restored, undefined, 3100, l).every((r) => r.state === "ready"),
  ).toBe(true);
  expect(summarize(tasks, index, restored, undefined, 3100, l, true).every((r) => r.offline)).toBe(
    true,
  );
  const newer = replaceMark(restored, markFor(review[0]!, "checked", 4000));
  expect(newer).toHaveLength(30);
  expect(
    summarize(tasks, index, newer, undefined, 4100, l).filter((r) => r.state === "checked"),
  ).toHaveLength(1);
});
it("keeps 10 matches, 10 mismatches and 10 unsupported cases separate", () => {
  for (let i = 0; i < 10; i++) {
    expect(checkSample("export " + i, "export", false)).toBe("match");
    expect(checkSample("export " + i, "export", true)).toBe("miss");
    expect(checkSample("", "export" + i, true)).toBe("unknown");
  }
});
it("retains named agents across views and numbers only genuine collisions", () => {
  const s = { profiles: ["k1", "k2", "k3"], botNames: { k1: "Fir", k2: "Pine", k3: "Pine" } };
  expect(botLabel(s, "k1", l)).toBe("Fir");
  expect(botLabel(s, "k2", l)).toBe("Pine · 1");
  expect(botLabel(s, "k3", l)).toBe("Pine · 2");
});
it("counts only manually linked repeats within thirty days", () => {
  const mark = markFor(summarize([job], index, [], pulse, 4000, l)[0]!, "open", 4000);
  const now = 36 * 86400000;
  mark.repeats = [
    { rule: "a", event: "first", at: now },
    { rule: "a", event: "second", at: 1 },
  ];
  expect(recurrence([mark], now)["a"]).toBe(1);
});
