import type { Item, SessionOrder, Translate } from "./model";

function valid(at: number | null | undefined, now = Number.MAX_SAFE_INTEGER): at is number {
  return (
    typeof at === "number" &&
    Number.isSafeInteger(at) &&
    at > 0 &&
    at <= Math.min(8.64e15, now + 1000)
  );
}

// The visible creation timestamp and the sort key must always use one source.
export function sessionOrigin(item: Item) {
  if (valid(item.sessionStarted)) return { at: item.sessionStarted, kind: "session" } as const;
  if (valid(item.firstSeen)) return { at: item.firstSeen, kind: "seen" } as const;
  return null;
}

export function creationLabel(item: Item, t: Translate, now: number) {
  const origin = sessionOrigin(item);
  if (!origin) return null;
  const d = new Date(origin.at);
  const today = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  const year = d.getFullYear() === today.getFullYear() ? "" : d.getFullYear() + "/";
  const day =
    d.toDateString() === today.toDateString()
      ? ""
      : year + pad(d.getMonth() + 1) + "/" + pad(d.getDate()) + " ";
  const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(":");
  return {
    at: origin.at,
    label: origin.kind === "session" ? t("세션 생성", "Created") : t("첫 감지", "First seen"),
    text: day + time,
  };
}

// The clock can restart on each turn. Neither turn time nor activity affects position.
export function bySessionStart(items: Item[], order: SessionOrder) {
  const direction = order === "oldest" ? 1 : -1;
  return [...items].sort((a, b) => {
    const left = sessionOrigin(a)?.at;
    const right = sessionOrigin(b)?.at;
    if (left === right) return a.id.localeCompare(b.id);
    if (left === undefined) return 1;
    if (right === undefined) return -1;
    return (left - right) * direction;
  });
}

export function elapsedOrigin(item: Item, now: number) {
  if (valid(item.started, now)) return { at: item.started, kind: "task" } as const;
  if (valid(item.sessionStarted, now)) return { at: item.sessionStarted, kind: "session" } as const;
  if (valid(item.firstSeen, now)) return { at: item.firstSeen, kind: "seen" } as const;
  return null;
}

export function duration(totalSeconds: number, t: Translate) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60),
    h = Math.floor(m / 60),
    d = Math.floor(h / 24);
  const pad = (value: number) => String(value).padStart(2, "0");
  if (d) return d + t("일 ", "d ") + (h % 24) + t("시간", "h");
  if (h) return h + t("시간 ", "h ") + pad(m % 60) + t("분", "m");
  if (m) return m + t("분 ", "m ") + pad(s % 60) + t("초", "s");
  return s + t("초", "s");
}

export function arrange(items: Item[]) {
  // Tie-break independently of the order in which providers returned their rows.
  return [...items].sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id));
}

// A short, stable suffix keeps sessions in the same project distinguishable
// even when the activity order changes or the flow is filtered.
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
