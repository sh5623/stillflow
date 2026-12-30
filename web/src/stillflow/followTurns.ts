import { useEffect, useState } from "react";
import type { Item } from "./model";

export type Visit = { key: string; openedAt: number };
export type Visits = ReadonlyMap<string, Visit>;
const day = 24 * 60 * 60 * 1000;

export function canFollow(t: Item) {
  return (
    t.id.startsWith("codex:") &&
    t.live?.client === "terminal" &&
    t.live.sources.length === 1 &&
    t.live.sources[0] === "codex" &&
    !!t.live.turnKey &&
    !!t.live.resultKey &&
    !!t.live.questionKey &&
    !t.live.approval &&
    !t.live.stale &&
    t.stage === "reply" &&
    !!t.live.questions?.length
  );
}

// Never retain the Item, its question, or the chosen answer after navigation.
export function recordVisit(previous: Visits, t: Item, at: number): Visits {
  const key = t.live?.turnKey;
  if (!key || !canFollow(t) || previous.get(t.id)?.key === key) return previous;
  return new Map(previous).set(t.id, { key, openedAt: at });
}

export function pruneVisits(previous: Visits, items: Item[], now: number): Visits {
  if (!previous.size) return previous;
  const next = new Map(previous);
  for (const [id, v] of previous) {
    const item = items.find((t) => t.id === id);
    if (now - v.openedAt >= day || (item?.live && !item.live.stale && item.live.turnKey !== v.key))
      next.delete(id);
  }
  return next.size === previous.size ? previous : next;
}

export function useFollowTurns(items: Item[], now: number, enabled: boolean) {
  const [visits, set] = useState<Visits>(() => new Map());
  useEffect(() => {
    set((prev) => (enabled ? pruneVisits(prev, items, now) : prev.size ? new Map() : prev));
  }, [items, now, enabled]);
  const visit = (item: Item) => {
    const at = Date.now();
    set((prev) => recordVisit(prev, item, at));
  };
  const uncertain =
    enabled &&
    [...visits].some(([id, v]) => {
      const item = items.find((t) => t.id === id);
      return (
        !item?.live ||
        item.live.stale ||
        (item.live.turnKey === v.key &&
          (item.stage === "done" || item.stage === "issue") &&
          !item.live.endedAt)
      );
    });
  return { visits: enabled ? visits : undefined, visit, uncertain };
}
