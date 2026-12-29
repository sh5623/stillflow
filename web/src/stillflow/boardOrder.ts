import { useMemo, useState } from "react";
import { priority, type Item } from "./model";

function validTime(at: number | null, now: number) {
  return at && at <= now + 60_000 ? at : 0;
}

// Keep one order across all filters. When live sorting stops, keep the last
// displayed positions, including updates that arrived while sorting was on.
export function arrange(previous: string[], items: Item[], byUpdate = false, now = Infinity) {
  if (byUpdate) {
    const rank = new Map(previous.map((id, i) => [id, i]));
    const sorted = [...items].sort(
      (a, b) =>
        validTime(b.updated, now) - validTime(a.updated, now) ||
        (rank.get(a.id) ?? previous.length) - (rank.get(b.id) ?? previous.length),
    );
    const ids = [...new Set(sorted.map((t) => t.id))];
    return ids.length === previous.length && ids.every((id, i) => previous[i] === id)
      ? previous
      : ids;
  }
  const ids = new Set(items.map((i) => i.id));
  // Keep a small number of empty slots (IDs only) across temporary gaps in
  // a source. Empty slots never render and an explicit sort drops them.
  const absent = previous.filter((id) => !ids.has(id));
  const retired = new Set(absent.slice(0, Math.max(0, absent.length - 64)));
  const kept = previous.filter((id) => !retired.has(id));
  const seen = new Set(kept);
  if (!retired.size && items.every((item) => seen.has(item.id))) return previous;
  const arrivals = items.filter((i) => !seen.has(i.id)).sort(priority);
  return kept.concat([...new Set(arrivals.map((i) => i.id))]);
}
export function useBoardOrder(items: Item[], byUpdate = false, now = Infinity) {
  const [previous, set] = useState<string[]>([]);
  const current = useMemo(
    () => arrange(previous, items, byUpdate, now),
    [previous, items, byUpdate, now],
  );
  if (current !== previous) set(current);
  const slots = useMemo(() => new Map(current.map((id, i) => [id, i])), [current]);
  return {
    compare: (a: Item, b: Item) => (slots.get(a.id) ?? 0) - (slots.get(b.id) ?? 0),
  };
}
export function updatedTime(at: number | null, now: number) {
  if (!at || !validTime(at, now)) return "—";
  const date = new Date(at);
  if (date.toDateString() !== new Date(now).toDateString())
    return date.getMonth() + 1 + "/" + date.getDate();
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
