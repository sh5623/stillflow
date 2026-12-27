import { expect, it } from "vitest";

import { assignTones, singleFlow } from "./tones";

const work = { id: "job:2", space: "work", stage: "running" } as const;
const home = { id: "sf:1", space: "personal", stage: "reply" } as const;

it("only flowing rows determine whether to use individual tones", () => {
  expect(singleFlow([])).toBe(false);
  expect(singleFlow([home])).toBe(true);
  expect(singleFlow([work, home])).toBe(false);
  for (const stage of ["done", "waiting", "issue"] as const)
    expect(singleFlow([work, { ...home, stage }])).toBe(true);
});

it("keeps task colors through sorting, edits, arrivals and filtering out finished tasks", () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({ ...work, id: "task:" + i }));
  const before = assignTones(new Map(), rows);
  expect(new Set(before.values()).size).toBe(5);
  expect(assignTones(before, [...rows].reverse())).toBe(before);
  const more = assignTones(before, [home, work, ...rows]);
  for (const [id, tone] of before) expect(more.get(id)).toBe(tone);
  const visible = assignTones(more, [work, home, { ...work, stage: "reply" }]);
  expect(visible.size).toBe(2);
  expect(assignTones(visible, [work, work, home])).toBe(visible);
  expect(assignTones(visible, [{ ...work, stage: "done" }, home]).has(work.id)).toBe(false);
});
