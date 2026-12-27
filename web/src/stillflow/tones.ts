import type { Item } from "./model";

const tones = ["moss", "tide", "mist", "jade", "iris"] as const;
type Tone = (typeof tones)[number];
type Flow = Pick<Item, "id" | "stage" | "space">;
export type Tones = ReadonlyMap<string, Tone>;
const flowing = (t: Flow) => t.stage === "running" || t.stage === "reply";

export function singleFlow(rows: Flow[]) {
  return new Set(rows.filter(flowing).map((t) => t.space)).size === 1;
}

// Use the full active set, not the sorted/filtered screen. Preserve assignments
// across a new arrival and only keep IDs while they have an actual strand.
export function assignTones(prior: Tones, rows: Flow[]): Tones {
  const active = [...new Map(rows.filter(flowing).map((row) => [row.id, row])).values()];
  if (prior.size === active.length && active.every((row) => prior.has(row.id))) return prior;
  const next = new Map<string, Tone>();
  for (const space of ["work", "personal"] as const) {
    const counts = tones.map(() => 0);
    const added: string[] = [];
    for (const row of active) {
      if (row.space !== space) continue;
      const tone = prior.get(row.id);
      if (tone) {
        next.set(row.id, tone);
        const i = tones.indexOf(tone);
        counts[i] = (counts[i] ?? 0) + 1;
      } else added.push(row.id);
    }
    for (const id of added.sort()) {
      const i = counts.indexOf(Math.min(...counts));
      next.set(id, tones[i]!);
      counts[i] = (counts[i] ?? 0) + 1;
    }
  }
  return next;
}
