import { arrange } from "./boardOrder";
import { clientLabel, providers, status, type Item, type Settings, type Translate } from "./model";

type StoredRow = Pick<
  Item,
  | "id"
  | "title"
  | "project"
  | "sources"
  | "updated"
  | "started"
  | "client"
  | "sessionStarted"
  | "firstSeen"
> & {
  state: "done" | "issue" | "past";
};

export function readHistory(result: { rows: StoredRow[] }, enabled: Settings["providers"]): Item[] {
  const items: Item[] = [];
  if (!Array.isArray(result.rows)) throw Error("Invalid history");
  for (const row of result.rows) {
    const provider = row.sources?.[0];
    if (
      !provider ||
      !providers.includes(provider) ||
      !enabled[provider] ||
      row.sources.length !== 1 ||
      typeof row.id !== "string" ||
      !row.id.startsWith(provider + ":") ||
      typeof row.title !== "string" ||
      typeof row.project !== "string" ||
      !Number.isFinite(row.updated) ||
      !["done", "issue", "past"].includes(row.state)
    )
      continue;
    // Only live records may carry an input request or a verified destination.
    items.push({
      id: row.id,
      provider,
      sources: [provider],
      title: row.title,
      project: row.project,
      ...(row.client ? { client: row.client } : {}),
      updated: row.updated,
      started: row.started,
      sessionStarted: row.sessionStarted ?? null,
      ...(row.firstSeen ? { firstSeen: row.firstSeen } : {}),
      state: row.state,
      stage: row.state === "past" ? "waiting" : row.state,
      questions: [],
      canOpen: false,
    });
  }
  return items;
}

export function mergeHistory(saved: Item[], live: Item[]) {
  const sessions = new Map<string, Item>();
  for (const row of saved) {
    const existing = sessions.get(row.id);
    if (!existing || row.updated > existing.updated) sessions.set(row.id, row);
  }
  for (const row of live) sessions.set(row.id, row);
  return arrange([...sessions.values()]);
}

export function activeWork(items: Item[]) {
  return items.filter(
    (row) =>
      row.stage === "running" ||
      row.stage === "reply" ||
      row.state === "unconfirmed" ||
      (row.stage === "waiting" && row.approval),
  );
}

function normalize(value: string) {
  return value.normalize("NFC").toLowerCase();
}

export function searchHistory(items: Item[], query: string, t: Translate) {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((item) => {
    const text = normalize(
      [item.title, item.project, clientLabel(item, t), status(item, t), item.id].join(" "),
    );
    return words.every((word) => text.includes(word));
  });
}

export function historyTime(at: number, now: number) {
  const d = new Date(at),
    today = new Date(now);
  const year = d.getFullYear() !== today.getFullYear();
  const date = (year ? d.getFullYear() + "/" : "") + (d.getMonth() + 1) + "/" + d.getDate();
  const time =
    String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  return d.toDateString() === today.toDateString() ? time : date + " " + time;
}
