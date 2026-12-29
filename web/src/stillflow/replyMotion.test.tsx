import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { applyAcceptance, delivered, releaseRows, replyQueue, useReplyMotion } from "./replyMotion";
import type { Item } from "./model";
import { Thread } from "./Thread";

function task(id: string, key: string): Item {
  return {
    id,
    source: "live",
    agents: ["agent"],
    links: [],
    details: [],
    stage: "reply",
    space: "work",
    updated: 1,
    start: null,
    title: "Example",
    live: { sources: ["agent"], project: "Studio", stale: false, questionKey: key },
  };
}
it("lets the user move on from an accepted reply without counting it again", () => {
  const items = ["a", "b", "c", "d"].map((key, i) => task("job:" + (i + 1), key));
  items[1]!.live!.delivery = "accepted";
  items[2]!.live!.delivery = "responded";
  expect(replyQueue(items)).toEqual([items[0], items[2], items[3]]);
  expect(replyQueue(items, "job:2")).toEqual(items);
});
it("holds each released row for the animation, not for the bot turn", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const a = task("job:1", "a"),
    b = task("job:2", "b");
  function Board({ items, paused = false }: { items: Item[]; paused?: boolean }) {
    const { releases, accept } = useReplyMotion(items, paused);
    const { rows, animating } = releaseRows(
      items.map((t) => applyAcceptance(t, releases.get(t.id))),
      releases,
      "work",
    );
    return (
      <>
        {rows.map((t) => (
          <button
            key={t.id}
            className={animating.has(t.id) ? "untie" : ""}
            data-task={t.id}
            onClick={() => accept(t, rows, "work")}
          >
            <Thread
              stage={animating.has(t.id) ? "reply" : delivered(t) ? "running" : t.stage}
              minutes={20}
            />
          </button>
        ))}
      </>
    );
  }
  const render = (items: Item[], paused = false) =>
    act(async () => root.render(<Board items={items} paused={paused} />));
  const knots = () => node.querySelectorAll(".sf-knot").length;
  const accept = async (index: number) =>
    act(async () => node.querySelectorAll("button")[index]!.click());
  const tick = (ms: number) =>
    act(async () => {
      vi.advanceTimersByTime(ms);
    });
  try {
    await render([a, b]);
    expect(knots()).toBe(2);
    await accept(0);
    expect(node.querySelector(".untie")?.getAttribute("data-task")).toBe(a.id);
    // A poll can still contain the provisional state written just before send.
    const inFlight = { ...a, live: { ...a.live!, delivery: "uncertain" as const } };
    await render([inFlight, b]);
    expect(node.querySelector(".untie")?.getAttribute("data-task")).toBe(a.id);
    await tick(350);
    await accept(1);
    expect(node.querySelectorAll(".untie")).toHaveLength(2);
    await render([b, a]);
    expect(node.querySelector("button")?.getAttribute("data-task")).toBe(a.id);
    await tick(700);
    expect(knots()).toBe(1);
    await tick(350);
    expect(knots()).toBe(0);
    await render([inFlight, b]);
    expect(knots()).toBe(0);
    await render([a, b]);
    expect(knots()).toBe(0);
    expect(node.querySelector(".done")).toBeNull();
    await render([task(a.id, "replacement"), b]);
    expect(knots()).toBe(1);
    await accept(0);
    await render([b]);
    expect(node.querySelector(".untie")?.getAttribute("data-task")).toBe(a.id);
    await tick(1050);
    expect(node.querySelectorAll("button")).toHaveLength(1);
    const next = task(a.id, "new");
    await render([next], true);
    await accept(0);
    expect(knots()).toBe(0);
    expect(node.querySelector(".untie")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
it("keeps fresh, failed or uncertain prompts knotted and clears already accepted prompts on reload", () => {
  const t = task("job:5", "prompt");
  for (const delivery of [
    "accepted",
    "responded",
    "processingUnknown",
    "processingFailed",
    "uncertain",
    undefined,
  ] as const) {
    expect(delivered({ ...t, live: { ...t.live!, delivery } })).toBe(delivery === "accepted");
  }
  const releases = new Map([[t.id, { item: t, scope: "work", slot: 0, until: 1 }]]);
  const failed = { ...t, live: { ...t.live!, delivery: "processingFailed" as const } };
  expect(applyAcceptance(failed, releases.get(t.id))).toBe(failed);
  expect(releaseRows([], releases, "personal").rows).toHaveLength(0);
  expect(releaseRows([task(t.id, "new")], releases, "work").animating.size).toBe(0);
});
