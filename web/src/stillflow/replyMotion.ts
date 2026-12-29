import { useEffect, useState } from "react";
import type { Item } from "./model";

// Only hide the question while a confirmed reply is being processed.
// A fresh open item after the turn needs inspection, never another send.
export function delivered(item: Item) {
  return item.stage === "reply" && item.id.startsWith("job:") && item.live?.delivery === "accepted";
}

export function replyIdentity(t: Item) {
  return t.live?.questionKey ?? t.live?.questionRevision?.replace(/\.[0-9]+$/, "");
}

// Keep the open receipt as the navigation cursor so the previous/next
// controls still work after this turn leaves the count.
export function replyQueue(questions: Item[], cursor?: string) {
  return questions.filter((t) => t.id === cursor || !delivered(t));
}

export type Release = {
  item: Item;
  slot: number;
  scope: string;
  until: number;
};

export function applyAcceptance(item: Item, release?: Release): Item {
  if (
    !release ||
    item.stage !== "reply" ||
    !item.live ||
    (item.live.delivery && item.live.delivery !== "uncertain") ||
    item.id !== release.item.id ||
    !replyIdentity(item) ||
    replyIdentity(item) !== replyIdentity(release.item)
  )
    return item;
  return { ...item, live: { ...item.live, delivery: "accepted" } };
}

// A fast response can move an item to the bottom or out of the board
// entirely. Hold its place just for the transition, never across a new ask.
export function releaseRows(rows: Item[], releases: ReadonlyMap<string, Release>, scope: string) {
  const animating = new Set<string>();
  const pinned = [...releases.values()].filter(({ until, slot, scope: s, item }) => {
    if (!until || slot < 0 || s !== scope) return false;
    const current = rows.find((t) => t.id === item.id);
    if (current?.stage === "reply" && replyIdentity(current) !== replyIdentity(item)) return false;
    animating.add(item.id);
    return true;
  });
  if (!pinned.length) return { rows, animating };
  const ordered = rows.filter((t) => !animating.has(t.id));
  for (const { slot, item } of pinned.sort((a, b) => a.slot - b.slot)) {
    const current = rows.find((t) => t.id === item.id);
    ordered.splice(slot, 0, current?.stage === "reply" ? current : item);
  }
  return { rows: ordered, animating };
}

export function useReplyMotion(items: Item[], paused: boolean) {
  const [releases, set] = useState(() => new Map<string, Release>());
  useEffect(() => {
    if (!releases.size) return;
    const update = () => {
      const now = Date.now();
      set((previous) => {
        const next = new Map(previous);
        for (const [id, r] of previous) {
          const current = items.find((t) => t.id === id);
          const replaced =
            current?.stage === "reply" && replyIdentity(current) !== replyIdentity(r.item);
          const receipt = current?.live?.delivery;
          if (replaced || (receipt && receipt !== "accepted" && receipt !== "uncertain")) {
            next.delete(id);
            continue;
          }
          if (r.until > now && !paused) continue;
          if (current?.stage !== "reply" || delivered(current) || !replyIdentity(r.item))
            next.delete(id);
          else if (r.until) next.set(id, { ...r, until: 0 });
        }
        return next.size === previous.size && [...next].every(([k, v]) => previous.get(k) === v)
          ? previous
          : next;
      });
    };
    update();
    const until = Math.min(...[...releases.values()].map((r) => r.until).filter(Boolean));
    if (!Number.isFinite(until)) return;
    const timer = setTimeout(update, Math.max(0, until - Date.now()) + 10);
    return () => clearTimeout(timer);
  }, [releases, items, paused]);
  function accept(t: Item, rows: Item[], scope: string) {
    const slot = rows.findIndex((row) => row.id === t.id);
    const item: Item = t.task
      ? { ...t, stage: "running" }
      : t.live
        ? { ...t, live: { ...t.live, delivery: "accepted" } }
        : t;
    const until = paused ? 0 : Date.now() + 1000;
    set((prev) => new Map(prev).set(t.id, { item, slot, scope, until }));
  }
  return { releases, accept };
}
