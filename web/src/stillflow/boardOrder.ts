import type { Item } from "./model";

export function arrange(items: Item[]) {
  // Tie-break independently of the order in which providers returned their rows.
  return [...items].sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id));
}

// A short, stable suffix keeps sessions in the same project distinguishable
// even when one of them moves to the top or the list is filtered.
export function duplicateLabels(items: Item[]) {
  const groups = new Map<string, string[]>();
  for (const item of items) {
    const key = JSON.stringify([item.provider, item.client, item.title || item.project]);
    const group = groups.get(key) ?? [];
    group.push(item.id);
    groups.set(key, group);
  }
  const labels = new Map<string, string>();
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    let n = 4;
    while (n < 8 && new Set(ids.map((id) => id.slice(-n))).size !== ids.length) n++;
    const sorted = ids.sort();
    const unique = new Set(ids.map((id) => id.slice(-n))).size === ids.length;
    sorted.forEach((id, i) => labels.set(id, unique ? id.split(":")[1]!.slice(-n) : String(i + 1)));
  }
  return labels;
}

export function clock(at: number) {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
