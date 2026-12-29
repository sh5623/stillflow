import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Item } from "./model";

export function activitySlots(height: number, font: number) {
  return Math.min(12, Math.max(0, Math.floor(height / (font * 4.75))));
}
// A preview is a set of whole rows. Measure the remaining space after
// connection notices, project shortcuts and recent receipts have laid out.
export function useActivitySlots(preview: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [slots, set] = useState(0);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!preview || !list) return;
    const measure = () =>
      set(activitySlots(list.clientHeight, Number.parseFloat(getComputedStyle(list).fontSize)));
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    measure();
    return () => observer.disconnect();
  }, [preview]);
  return { ref, slots };
}

export function changeKey(t: Item) {
  return [
    t.stage,
    t.live?.questionKey,
    t.live?.delivery,
    t.live?.threadResult,
    t.task?.updated,
  ].join("|");
}

// An unchanged running session must not promote a log heartbeat over a decision.
type EventTime = { key: string; at: number };
export function activityTimes(previous: Map<string, EventTime>, items: Item[]) {
  const next = new Map<string, EventTime>();
  let changed = false;
  for (const item of items) {
    if (next.has(item.id)) continue;
    const key = changeKey(item);
    const existing = previous.get(item.id);
    if (existing && (existing.key === key || item.live?.stale)) next.set(item.id, existing);
    else {
      next.set(item.id, { key, at: item.updated ?? 0 });
      changed = true;
    }
  }
  return !changed && next.size === previous.size ? previous : next;
}
export function useActivityTimes(items: Item[]) {
  const [prior, record] = useState(new Map<string, EventTime>());
  const current = activityTimes(prior, items);
  if (current !== prior) record(current);
  return (t: Item) => current.get(t.id)?.at ?? 0;
}
// Keep only identities and semantic transitions in memory. Background
// timestamp churn (logs, mouse focus, tool output) does not create a digest.
export function useReturnToBoard(items: Item[], scope: string) {
  const before = useRef<{ at: number; scope: string; status: Map<string, string> } | null>(null);
  const [snapshot, set] = useState<typeof before.current>(null);
  useEffect(() => {
    const leave = () => {
      if (before.current) return;
      before.current = {
        at: Date.now(),
        scope,
        status: new Map(items.map((t) => [t.id, changeKey(t)])),
      };
    };
    const back = () => {
      if (document.hidden || !before.current) return;
      if (Date.now() - before.current.at >= 30000 && before.current.scope === scope)
        set(before.current);
      before.current = null;
    };
    const visible = () => (document.hidden ? leave() : back());
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [items, scope]);
  const changed =
    !snapshot || snapshot.scope !== scope
      ? []
      : items.filter(
          (t) =>
            t.source !== "memory" &&
            !t.live?.stale &&
            snapshot.status.get(t.id) !== changeKey(t) &&
            (snapshot.status.has(t.id) || (t.updated ?? 0) >= snapshot.at),
        );
  return { changed, clear: () => set(null) };
}
