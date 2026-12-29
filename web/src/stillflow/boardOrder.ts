import { useState } from "react";
import { priority, newest, type Item } from "./model";

// Source refreshes mutate the task, never its position. Keep the order outside
// the filtered list so switching spaces, inspecting an item and restoring a
// temporarily unavailable source cannot accidentally re-sort the board.
export function arrange(previous: string[], items: Item[], sort = false) {
  const ids = new Set(items.map((i) => i.id));
  // Keep a small number of empty slots (IDs only) across temporary gaps in
  // a source. Empty slots never render and an explicit sort drops them.
  const absent = previous.filter((id) => !ids.has(id));
  const retired = new Set(absent.slice(0, Math.max(0, absent.length - 64)));
  const kept = sort ? [] : previous.filter((id) => !retired.has(id));
  const seen = new Set(kept);
  if (!sort && !retired.size && items.every((item) => seen.has(item.id))) return previous;
  const arrivals = items.filter((i) => !seen.has(i.id)).sort(sort ? newest : priority);
  return kept.concat([...new Set(arrivals.map((i) => i.id))]);
}
export function useBoardOrder(items: Item[]) {
  const [previous, set] = useState<string[]>([]);
  const current = arrange(previous, items);
  if (current !== previous) set(current);
  const slots = new Map(current.map((id, i) => [id, i]));
  return {
    sortNow: () => set(arrange([], items, true)),
    compare: (a: Item, b: Item) => (slots.get(a.id) ?? 0) - (slots.get(b.id) ?? 0),
  };
}
export function updatedTime(at: number | null, now: number) {
  if (!at || at > now + 60_000) return "—";
  const date = new Date(at);
  if (date.toDateString() !== new Date(now).toDateString())
    return date.getMonth() + 1 + "/" + date.getDate();
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
