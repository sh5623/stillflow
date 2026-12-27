import { expect, it } from "vitest";

import type { Snapshot } from "@/lib/api/generated/Snapshot";

import { blank, collect, parseBook, relative } from "./model";
it("asks for my reply only after a question reaches me", () => {
  const snapshot: Snapshot = {
    traces: [],
    flow: [],
    unavailable: [],
    checked: 100,
    entries: ["open", "asked", "blocking", "answered", "applied"].map((status) => ({
      kind: "decision",
      id: status,
      title: status,
      at: null,
      info: [],
      links: [],
      next: null,
      status,
    })),
  };
  const tasks = collect(snapshot);
  expect(tasks.filter((t) => t.stage === "reply").map((t) => t.id)).toEqual(["asked", "blocking"]);
  expect(tasks.filter((t) => t.source === "memory").map((t) => t.id)).toEqual(["applied"]);
});
it("never treats an unreadable library as a new one", () => {
  expect(parseBook(null)).toEqual(blank());
  expect(() => parseBook('{"version":1,"tasks":[]}')).toThrow();
  expect(() => parseBook("not data")).toThrow();
  expect(relative(null, 100, false)).toBe("—");
});
it("combines branches of one task and keeps the source time even if it is still working", () => {
  const snapshot: Snapshot = {
    checked: 110,
    flow: [],
    unavailable: [],
    traces: [
      {
        job: "job:41",
        created: 20,
        request: "요청",
        goal: null,
        branches: [
          {
            worker: "worker:1",
            agent: "claude",
            report: null,
          },
        ],
      },
    ],
    entries: ["job", "worker"].map((kind, i) => ({
      kind: i === 0 ? "job" : "worker",
      id: i === 0 ? "job:41" : "worker:1",
      status: i === 0 ? "waiting" : "working",
      title: kind,
      info: [],
      at: 100,
      links: [],
      next: null,
    })),
  };
  expect(collect(snapshot)).toMatchObject([
    { start: 20, stage: "running", agents: ["Claude"], title: "job" },
  ]);
});
