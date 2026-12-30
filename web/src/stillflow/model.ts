import type { Entry } from "@/lib/api/generated/Entry";
import { needsOwner } from "@/features/flow/model";
import type { LiveRow } from "@/lib/api/generated/LiveRow";
import type { Snapshot } from "@/lib/api/generated/Snapshot";

export const assistants = ["Claude", "Codex", "Meta Muse", "ChatGPT · dots", "Pickle"] as const;
export type Assistant = (typeof assistants)[number];
export type Space = "work" | "personal";
export type Stage = "running" | "waiting" | "reply" | "done" | "issue";
export type Task = {
  id: string;
  title: string;
  space: Space;
  agent: Assistant | null;
  stage: Stage;
  created: number;
  updated: number;
  note: string;
  answer: string;
  reviewedLesson?: boolean;
};
export type Book = {
  version: 1;
  language: "ko" | "en";
  theme: "light" | "dark" | "system";
  personal: boolean;
  followTurns?: boolean;
  sortByUpdate?: boolean;
  tasks: Task[];
  results?: import("./results").ReviewMark[];
};
export type Item = {
  id: string;
  title: string;
  space: Space;
  agents: string[];
  stage: Stage;
  start: number | null;
  updated: number | null;
  nextCheck?: number | undefined;
  live?: {
    questionKey?: string | undefined;
    resultKey?: string | undefined;
    turnKey?: string | undefined;
    endedAt?: number | undefined;
    slackRoute?: string | undefined;
    questionRevision?: string | undefined;
    slackOnly?: boolean | undefined;
    slackAnswered?: boolean | undefined;
    sharedThread?: boolean | undefined;
    delivery?: LiveRow["delivery"];
    threadResult?: LiveRow["threadResult"];
    approval?: boolean;
    client?: LiveRow["client"];
    sources: string[];
    project: string;
    stale: boolean;
    questions?: LiveRow["questions"];
  };
  source: "manual" | "live" | "orca" | "record" | "question" | "memory";
  details: string[];
  links: string[];
  task?: Task;
  interview?: Entry[];
};
export const blank = (): Book => ({
  version: 1,
  language: "ko",
  theme: "system",
  personal: true,
  tasks: [],
});
export const known = (name: string): Assistant | null => {
  const s = name.toLowerCase().trim();
  if (/^claude\b/.test(s)) return "Claude";
  if (/^codex\b/.test(s)) return "Codex";
  if (/^(meta )?muse$/.test(s)) return "Meta Muse";
  if (["chatgpt · dots", "dots", "chatgpt dots"].includes(s)) return "ChatGPT · dots";
  return s === "pickle" ? "Pickle" : null;
};
export function parseBook(raw: string | null): Book {
  if (raw === null) return blank();
  const x = JSON.parse(raw) as Book;
  if (
    x?.version !== 1 ||
    !["ko", "en"].includes(x.language) ||
    !["system", "light", "dark"].includes(x.theme) ||
    typeof x.personal !== "boolean" ||
    !Array.isArray(x.tasks) ||
    !x.tasks.every(
      (t) =>
        t &&
        typeof t.title === "string" &&
        typeof t.note === "string" &&
        typeof t.answer === "string" &&
        typeof t.id === "string" &&
        t.id.startsWith("sf:") &&
        (t.agent === null || assistants.includes(t.agent)) &&
        ["personal", "work"].includes(t.space) &&
        ["running", "waiting", "reply", "done", "issue"].includes(t.stage) &&
        Number.isFinite(t.created) &&
        Number.isFinite(t.updated),
    )
  )
    throw new Error("Invalid Stillflow file");
  return x;
}
export function localItem(t: Task): Item {
  return {
    id: t.id,
    title: t.title,
    space: t.space,
    agents: t.agent ? [t.agent] : [],
    stage: t.stage,
    start: t.created,
    updated: t.updated,
    source: "manual",
    links: [],
    details: [t.note, t.answer].filter(Boolean),
    task: t,
  };
}
const order: Record<Stage, number> = { reply: 0, issue: 1, running: 2, waiting: 3, done: 4 };
export const newest = (a: Item, b: Item) => (b.updated ?? 0) - (a.updated ?? 0);
export const priority = (a: Item, b: Item) => order[a.stage] - order[b.stage] || newest(a, b);
export function collect(data: Snapshot | undefined): Item[] {
  if (!data) return [];
  const index = new Map(data.entries.map((e) => [e.id, e]));
  const traces = new Map(data.traces.map((t) => [t.job, t]));
  const items: Item[] = [];
  const linked = new Set(data.traces.flatMap((t) => t.branches.map((b) => b.worker)));
  for (const e of data.entries) {
    const memory =
      e.kind === "page" || e.kind === "inbox" || (e.kind === "decision" && e.status === "applied");
    const query = e.kind === "decision" && !memory;
    if (query && !["open", "asked", "blocking", "answered"].includes(e.status)) continue;
    if (
      !memory &&
      !query &&
      e.kind !== "job" &&
      !(e.kind === "worker" && !linked.has(e.id) && e.status === "working") &&
      !(e.kind === "run" && ["running", "failed"].includes(e.status))
    )
      continue;
    const trace = traces.get(e.id);
    const running = trace?.branches.filter((b) => index.get(b.worker)?.status === "working") ?? [];
    const agents = [
      ...new Set(
        (running.length ? running : (trace?.branches ?? [])).flatMap((b) =>
          b.agent ? [known(b.agent) ?? b.agent] : [],
        ),
      ),
    ];
    const finished = ["done", "completed", "closed", "applied"].includes(e.status);
    if (!running.length && ["canceled", "dropped", "skipped", "planned"].includes(e.status))
      continue;
    const stage = needsOwner(e)
      ? "reply"
      : running.length
        ? "running"
        : finished
          ? "done"
          : ["failed", "blocked", "stopped"].includes(e.status)
            ? "issue"
            : ["in_progress", "running", "working", "dev", "merging"].includes(e.status)
              ? "running"
              : "waiting";
    const personal = e.id.startsWith("job:local-");
    items.push({
      id: e.id,
      title: e.title,
      space: personal ? "personal" : "work",
      agents,
      stage,
      start: trace?.created ?? null,
      updated: e.at,
      nextCheck: e.kind === "job" && e.status === "waiting" ? (e.next ?? undefined) : undefined,
      source: memory ? "memory" : query ? "question" : personal ? "record" : "orca",
      details: [
        ...new Set(
          [trace?.request, trace?.goal, ...e.info].filter((s): s is string => !!s && s !== e.title),
        ),
      ],
      links:
        e.slackUrls?.filter((u) =>
          /^https:\/\/[\w-]+\.slack\.com\/(?:archives|client)\//.test(u),
        ) ?? [],
    });
  }
  return items;
}
export function relative(ms: number | null, now: number, en: boolean) {
  if (ms === null) return "—";
  const m = Math.floor(Math.max(0, now - ms) / 60000);
  if (m < 1) return en ? "Now" : "방금";
  if (m < 60) return en ? m + "m" : m + "분";
  if (m < 1440) return Math.floor(m / 60) + (en ? "h" : "시간");
  return Math.floor(m / 1440) + (en ? "d" : "일");
}
