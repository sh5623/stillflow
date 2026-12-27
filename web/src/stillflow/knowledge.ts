import { rulesOf, type Profile } from "./continuity";
import type { Entry } from "@/lib/api/generated/Entry";
import type { Snapshot } from "@/lib/api/generated/Snapshot";

// Preserve source IDs across each refresh. The live board is one projection of this index.
export const shelves = [
  "guide",
  "areas",
  "loops",
  "judgment",
  "lessons",
  "inbox",
  "evals",
  "decisions",
  "jobs",
  "workers",
  "reference",
  "kit",
] as const;
export type Shelf = (typeof shelves)[number];

export function shelfOf(e: Entry): Shelf {
  if (e.kind === "job") return "jobs";
  if (e.kind === "worker") return "workers";
  if (e.kind === "decision") return "decisions";
  if (e.kind === "inbox") return "inbox";
  if (e.id === "page:README.md") return "guide";
  switch (e.status) {
    case "areas":
    case "judgment":
    case "lessons":
    case "loops":
    case "evals":
    case "kit":
      return e.status;
    default:
      return "reference";
  }
}

export function entryTitle(e: Entry) {
  if (e.kind === "inbox") {
    const content = e.body?.match(/^[-*]\s*내용:\s*(.+)$/m)?.[1]?.trim();
    if (content) return content.replace(/\*\*|`/g, "");
  }
  return e.title || e.info[0] || "—";
}

export function pathOf(e: Entry) {
  if (e.id.startsWith("rule:")) return "";
  return e.kind === "page" || e.kind === "inbox" ? (e.info[0] ?? "") : "";
}

export function indexKnowledge(data?: Snapshot, profiles: Profile[] = []) {
  const local: Entry[] = profiles.flatMap((p) =>
    rulesOf(p).map((r) => ({
      id: "rule:" + r.id,
      kind: "page" as const,
      title: r.text,
      status: "judgment",
      at: r.created * 1000,
      info: [p.name + " · " + p.project],
      links: [],
      next: null,
    })),
  );
  const entries = [...local, ...(data?.entries ?? [])];
  const byId = new Map(entries.map((e) => [e.id, e]));
  const traces = new Map(data?.traces.map((t) => [t.job, t]));
  const groups = new Map(shelves.map((s) => [s, [] as Entry[]]));
  const edges = new Map<string, Set<string>>();
  const names = new Map<string, Entry | null>();
  const areas = new Map<string, Entry | null>();
  const text = new Map<string, string>();
  const bind = (map: Map<string, Entry | null>, name: string, entry: Entry) => {
    if (name) map.set(name, map.has(name) && map.get(name) !== entry ? null : entry);
  };
  const namespace = (e: Entry) => (shelfOf(e) === "kit" ? "kit:" : "work:");
  for (const e of entries) {
    groups.get(shelfOf(e))!.push(e);
    const path = pathOf(e).replace(/\.md$/i, "");
    if (path) {
      const root = namespace(e);
      bind(names, root + path, e);
      bind(names, root + path.split("/").pop(), e);
      if (root === "kit:" && path.startsWith("kit/brain/")) bind(names, root + path.slice(10), e);
    }
    if (shelfOf(e) === "areas") for (const repo of e.projects ?? []) bind(areas, repo, e);
    const trace = traces.get(e.id);
    text.set(
      e.id,
      [
        e.title,
        e.body,
        e.context,
        e.question,
        e.answer,
        e.recommended,
        ...(e.options ?? []),
        e.appliedTo,
        ...e.info,
        trace?.request,
        trace?.goal,
        ...(e.projects ?? []),
        e.kind === "job" ? "#" + e.id.slice(4) : "",
      ]
        .filter(Boolean)
        .join("\n")
        .normalize()
        .toLowerCase(),
    );
  }
  function resolve(e: Entry, raw: string) {
    const name = raw.split(/[|#]/, 1)[0]?.trim().replace(/\.md$/i, "");
    if (!name || name.startsWith("/") || name.includes("..")) return;
    return names.get(namespace(e) + name) ?? undefined;
  }
  function pair(a: string, b: string) {
    if (a === b || !byId.has(a) || !byId.has(b)) return;
    const one = edges.get(a) ?? new Set<string>();
    const two = edges.get(b) ?? new Set<string>();
    one.add(b);
    two.add(a);
    edges.set(a, one);
    edges.set(b, two);
  }
  for (const e of entries) {
    for (const link of e.links) {
      if (link.startsWith("wiki:")) {
        const target = resolve(e, link.slice(5));
        if (target) pair(e.id, target.id);
      } else if (shelfOf(e) !== "kit" && /^(job|worker|page|decision):/.test(link)) {
        const target = byId.get(link);
        if (target && shelfOf(target) !== "kit") pair(e.id, link);
      }
    }
  }
  for (const t of traces.values()) for (const b of t.branches) pair(t.job, b.worker);

  // Do not infer relationships by title, by timestamps or by walking through a shared worker.
  function related(id: string) {
    return Array.from(edges.get(id) ?? [], (key) => byId.get(key)!).sort(
      (a, b) => (b.at ?? 0) - (a.at ?? 0),
    );
  }
  function matches(id: string, query: string) {
    return text.get(id)?.includes(query.trim().normalize().toLowerCase()) ?? false;
  }
  return { byId, groups, traces, resolve, related, matches, areas };
}
export type Knowledge = ReturnType<typeof indexKnowledge>;

// A blocking interview can also put its parent task in Needs you. The task keeps
// the board row and every interview remains separately accessible in Questions.
export function groupReplies<T extends { id: string; stage: string }>(
  items: T[],
  index: Knowledge,
) {
  const replying = new Set(items.filter((t) => t.stage === "reply").map((t) => t.id));
  return items.filter((t) => {
    const e = index.byId.get(t.id);
    if (e?.kind !== "decision" || e.status !== "blocking") return true;
    const jobs = index.related(e.id).filter((x) => x.kind === "job");
    return !(jobs.length === 1 && jobs[0]?.status === "needs_you" && replying.has(jobs[0].id));
  });
}
