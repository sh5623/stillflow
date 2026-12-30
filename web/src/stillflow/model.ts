export const providers = ["claude", "codex", "gemini", "grok"] as const;
export type Provider = (typeof providers)[number];
export const names = { claude: "Claude", codex: "Codex", gemini: "Gemini", grok: "Grok" };
export type SessionOrder = "newest" | "oldest";
export type Settings = {
  configured: boolean;
  providers: Record<Provider, boolean>;
  language: "ko" | "en";
  theme: "auto" | "light" | "dark";
  sessionOrder: SessionOrder;
  menu: boolean;
  dock: boolean;
};
export type Translate = (ko: string, en: string) => string;

const stages = ["reply", "running", "waiting", "issue", "done"] as const;
export type Stage = (typeof stages)[number];
type Question = { title: string; options: string[]; recommended?: number[] };
type Row = {
  id: string;
  sources: Provider[];
  client?: string;
  state: Stage | "unconfirmed";
  project: string;
  title: string;
  approval?: boolean;
  appOnly?: boolean;
  canOpen?: boolean;
  updated: number;
  sessionStarted?: number | null;
  firstSeen?: number;
  started: number | null;
  questions?: Question[];
};
export type Item = Omit<Row, "state"> & {
  state: Row["state"] | "past";
  stage: Stage;
  provider: Provider;
  questions: Question[];
};
export type Feed = {
  items: Item[];
  apps: Provider[];
  unavailable: Provider[];
  partial: Provider[];
  checked: number;
  historyRevision: number;
};

// Always replace a snapshot in full. A stale question must disappear even when
// a source fails, a newer state omits its body or the user changes selection.
export function snapshot(raw: string, enabled: Settings["providers"]): Feed {
  const pulse = JSON.parse(raw) as {
    checked: number;
    rows: Row[];
    unavailable: Provider[];
    partialSources?: Provider[];
    historyRevision?: number;
  };
  if (
    !Number.isFinite(pulse.checked) ||
    !Array.isArray(pulse.rows) ||
    !Array.isArray(pulse.unavailable)
  )
    throw Error("Invalid feed");
  const active = providers.filter((p) => enabled[p]);
  const unavailable = active.filter((p) => pulse.unavailable.includes(p));
  const partial = active.filter((p) => pulse.partialSources?.includes(p));
  const items: Item[] = [];
  const apps: Provider[] = [];
  const seen = new Set<string>();
  for (const row of pulse.rows) {
    const provider = row.sources?.[0];
    if (
      !provider ||
      row.sources.length !== 1 ||
      !active.includes(provider) ||
      !row.id.startsWith(provider + ":") ||
      seen.has(row.id)
    )
      continue;
    seen.add(row.id);
    if (row.appOnly) {
      apps.push(provider);
      continue;
    }
    if (
      unavailable.includes(provider) ||
      (row.state !== "unconfirmed" && !stages.includes(row.state))
    )
      continue;
    const stage =
      row.state === "unconfirmed" || (row.approval && row.state === "reply")
        ? "waiting"
        : row.state;
    const questions = stage === "reply" ? (row.questions ?? []).filter((q) => q.title.trim()) : [];
    items.push({ ...row, provider, stage, questions });
  }
  return {
    items,
    apps,
    unavailable,
    partial,
    checked: pulse.checked,
    historyRevision: pulse.historyRevision ?? 0,
  };
}

export function status(item: Item, t: Translate) {
  if (item.state === "past") return t("이전 작업", "Past session");
  if (item.state === "unconfirmed") return t("응답 여부 확인 필요", "Check original conversation");
  if (item.stage === "waiting" && item.approval) return t("승인 대기", "Awaiting approval");
  return {
    reply: t("내 답변 필요", "Needs you"),
    running: t("작업 중", "Working"),
    waiting: t("대기 중", "Idle"),
    done: t("완료", "Done"),
    issue: t("중단됨", "Stopped"),
  }[item.stage];
}
export function clientLabel(item: Item, t: Translate) {
  const app = item.client === item.provider + "-app";
  const suffix = app
    ? t("앱", "app")
    : item.client === "terminal" || item.client === "hosted"
      ? "CLI"
      : "";
  return [names[item.provider], suffix].filter(Boolean).join(" ");
}
