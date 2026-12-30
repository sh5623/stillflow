import { createContext } from "react";
import type { Pulse } from "@/lib/api/generated/Pulse";
import type { Item } from "./model";
import type { Knowledge } from "./knowledge";
import type { Localize } from "./Forms";
import type { Visits } from "./followTurns";

export type Receipt = NonNullable<Pulse["answered"]>[number];
export type ReviewMark = {
  key: string;
  tracked: boolean;
  revision: string;
  at: number;
  state: "open" | "later" | "checked";
  until?: number;
  // User-requested review of one verified turn, independent of the live session.
  // Never store a prompt, session title, project path or response here.
  deferredTurn?: { endedAt: number };
  dismissed?: boolean;
  repeats?: { rule: string; at: number; event: string }[];
};
export type Outcome = {
  item: Item;
  key: string;
  revision: string;
  mark?: ReviewMark | undefined;
  answer?: Receipt | undefined;
  openedAt?: number | undefined;
  detached?: boolean;
  state: "working" | "attention" | "ready" | "later" | "checked";
  headline: string;
  evidence: string[];
  original: string;
  related: boolean;
  offline: boolean;
  at: number;
};
export const RepeatCounts = createContext<Record<string, number>>({});
export const sessionEnded = (item: Item) =>
  item.stage === "done" && /^(codex|claude|orca):/.test(item.id);
export function subjectKey(t: Item, scope?: string) {
  if (t.task) return t.id;
  if (t.id.startsWith("job:")) return scope ? scope + "|" + t.id : undefined;
  return t.live?.resultKey;
}
export function readMarks(values?: ReviewMark[]): ReviewMark[] {
  return Array.isArray(values)
    ? values.filter(
        (v) =>
          v &&
          typeof v.key === "string" &&
          typeof v.revision === "string" &&
          Number.isFinite(v.at) &&
          typeof v.tracked === "boolean" &&
          ["open", "checked", "later"].includes(v.state) &&
          (v.state !== "later" || Number.isFinite(v.until)) &&
          (v.dismissed === undefined || typeof v.dismissed === "boolean") &&
          (v.deferredTurn === undefined ||
            (Number.isFinite(v.deferredTurn?.endedAt) && v.deferredTurn.endedAt > 0)) &&
          (!v.repeats ||
            (Array.isArray(v.repeats) &&
              v.repeats.every(
                (x) =>
                  x &&
                  typeof x.rule === "string" &&
                  typeof x.event === "string" &&
                  Number.isFinite(x.at),
              ))),
      )
    : [];
}
export function replaceMark(marks: ReviewMark[], next: ReviewMark) {
  const updated = [next, ...marks.filter((x) => x.key !== next.key)];
  if (updated.length <= 500) return updated;
  const evict = updated.findLastIndex(
    (m, i) => i > 0 && m.state !== "later" && !(m.deferredTurn && m.state === "open"),
  );
  if (evict < 0) return marks;
  updated.splice(evict, 1);
  return updated;
}
export function recurrence(marks: ReviewMark[], now: number) {
  const counts: Record<string, number> = Object.create(null);
  for (const mark of marks)
    for (const r of mark.repeats ?? []) {
      if (r.at > now - 30 * 86400000 && r.at <= now) counts[r.rule] = (counts[r.rule] ?? 0) + 1;
    }
  return counts;
}
export function markFor(
  row: Outcome,
  state: ReviewMark["state"],
  at: number,
  until?: number,
): ReviewMark {
  const live = row.item.live;
  const defer =
    state === "later" &&
    live?.turnKey &&
    live.endedAt &&
    live.client === "terminal" &&
    row.item.id.startsWith("codex:") &&
    (row.item.stage === "done" || row.item.stage === "issue");
  const deferredTurn = defer ? { endedAt: live.endedAt! } : row.mark?.deferredTurn;
  return {
    key: defer ? live.turnKey! : row.key,
    tracked: true,
    revision: defer ? [row.item.stage, live.endedAt].join("/") : row.revision,
    state,
    at,
    ...(until === undefined ? {} : { until }),
    ...(deferredTurn ? { deferredTurn } : {}),
    ...(row.detached && state === "checked" ? { dismissed: true } : {}),
    ...(row.mark?.repeats && (!defer || row.key === live.turnKey)
      ? { repeats: row.mark.repeats }
      : {}),
  };
}
export function summarize(
  items: Item[],
  index: Knowledge,
  marks: ReviewMark[],
  pulse: Pulse | undefined,
  now: number,
  l: Localize,
  offline = false,
  visits?: Visits,
  includeDeferred = true,
): Outcome[] {
  const saved = new Map(marks.map((m) => [m.key, m]));
  const byID = new Map<string, Receipt[]>();
  for (const r of pulse?.answered ?? []) {
    const values = byID.get(r.id) ?? [];
    if (!values.some((v) => v.key === r.key)) values.push(r);
    byID.set(r.id, values);
  }
  const rows: Outcome[] = [];
  for (const item of items) {
    const subject = subjectKey(item, pulse?.scope);
    if (!subject) continue;
    const turn = item.live?.turnKey;
    const ended = item.live?.endedAt;
    const visit = visits?.get(item.id);
    const returning =
      turn &&
      ended &&
      item.live?.client === "terminal" &&
      item.id.startsWith("codex:") &&
      !item.live.approval &&
      (item.stage === "done" || item.stage === "issue") &&
      (visit?.key === turn || saved.get(turn)?.tracked) &&
      (!saved.get(subject)?.tracked || saved.get(turn)?.deferredTurn?.endedAt === ended);
    const key = returning ? turn : subject;
    const mark = saved.get(key);
    if (returning && mark?.dismissed) continue;
    const receipts = byID.get(item.id) ?? [];
    const answer = receipts[0];
    const manual = item.task;
    if (!returning && !answer && !mark?.tracked && !(manual?.answer && !manual.reviewedLesson))
      continue;
    const entry = index.byId.get(item.id),
      trace = index.traces.get(item.id);
    const stale =
      !manual &&
      (offline ||
        !!item.live?.stale ||
        pulse?.unavailable.includes(item.live?.sources[0] ?? "agent") === true);
    const changedAsk = item.stage === "reply" && !!answer && !item.live?.delivery;
    const related = receipts.length > 1 || changedAsk;
    // Evidence belongs to the source task. Never attribute an older close note
    // or a report from another question to the answer currently under review.
    if (returning && stale) continue;
    const fromTask = !returning && !!entry && (!answer || (entry.at ?? 0) >= answer.at);
    const lines = manual
      ? [manual.note]
      : fromTask
        ? [
            entry.body,
            ...(trace?.branches ?? []).map((b) => b.report),
            ...(item.stage === "waiting" ? entry.info : []),
          ]
        : [];
    const evidence = [...new Set(lines.filter((v): v is string => !!v?.trim()))];
    const original = returning
      ? ""
      : manual?.answer || trace?.goal || trace?.request || entry?.question || "";
    // Repeated log writes in a running turn cannot clear a snooze.
    const at = returning
      ? ended
      : Math.max(
          item.stage === "running" && !manual ? (item.start ?? 0) : (item.updated ?? 0),
          entry?.at ?? 0,
          answer?.at ?? 0,
        );
    // A closed CLI turn has its own opaque key. Late question metadata or
    // unrelated log writes cannot change the review that the user deferred.
    const revision = returning
      ? [item.stage, ended].join("/")
      : [
          item.stage,
          at,
          answer?.key ?? "",
          answer?.delivery ?? "",
          answer?.threadResult ?? "",
          item.live?.questionKey ?? "",
        ].join("/");
    const same = mark?.revision === revision;
    const status = answer?.delivery;
    const problem =
      stale ||
      item.stage === "issue" ||
      (item.stage === "reply" && status !== "accepted") ||
      status === "processingFailed" ||
      status === "uncertain" ||
      status === "processingUnknown";
    const hasResult = item.stage === "done" || !!manual?.answer || evidence.length > 0;
    const state: Outcome["state"] =
      same && mark.state === "checked"
        ? "checked"
        : same && mark.state === "later" && (mark.until ?? 0) > now
          ? "later"
          : problem
            ? "attention"
            : hasResult
              ? "ready"
              : "working";
    const headline = stale
      ? l("최근 상태를 확인할 수 없어요", "Source unavailable")
      : changedAsk
        ? l("다른 질문이 열렸어요", "A different question is open")
        : status === "uncertain"
          ? l("접수 확인 불가 · 다시 보내지 마세요", "Delivery unconfirmed · do not resend")
          : item.stage === "reply" && problem
            ? l("원래 질문이 열려 있어요", "The original question is open")
            : evidence[0] ||
              (item.stage === "issue"
                ? l("작업이 중단됐어요", "Work stopped")
                : sessionEnded(item)
                  ? l(
                      "응답이 끝났어요. 원래 창에서 결과를 확인하세요.",
                      "Turn ended. Check the original window.",
                    )
                  : item.stage === "done"
                    ? l("원본에서 종료됨 · 결과 메모 없음", "Closed at source · no result note")
                    : status === "processingFailed"
                      ? l("봇 처리 실패", "Processing failed")
                      : status === "processingUnknown"
                        ? l("처리 결과 확인 중", "Checking outcome")
                        : manual?.answer
                          ? l("이 기기에 답변을 저장했어요", "Reply saved on this device")
                          : l("원본에서 다음 변경을 기다리는 중", "Waiting for the next update"));
    rows.push({
      item,
      openedAt: returning && visit?.key === turn ? visit.openedAt : undefined,
      key,
      revision,
      answer,
      mark,
      state,
      headline,
      evidence,
      original,
      at,
      related,
      offline: stale,
    });
  }
  if (includeDeferred) {
    const shown = new Set(rows.map((r) => r.key));
    for (const mark of marks) {
      if (!mark.deferredTurn || mark.state === "checked" || shown.has(mark.key)) continue;
      const at = mark.deferredTurn.endedAt;
      const title = "Codex CLI · " + new Date(at).toLocaleString(l("ko-KR", "en-US"));
      rows.push({
        item: {
          id: "deferred:" + mark.key,
          space: "work",
          stage: "done",
          title,
          agents: ["Codex"],
          source: "record",
          start: null,
          updated: at,
          details: [],
          links: [],
        },
        key: mark.key,
        mark,
        revision: mark.revision,
        at,
        detached: true,
        offline: true,
        state: mark.state === "later" && mark.until! > now ? "later" : "attention",
        headline: l("미룬 응답 · 원본 미확인", "Deferred turn · Source unverified"),
        original: "",
        evidence: [],
        related: false,
      });
      shown.add(mark.key);
    }
  }
  return rows.sort((a, b) => b.at - a.at);
}
export function checkSample(text: string, needle: string, exclude: boolean) {
  if (!text.trim() || !needle.trim()) return "unknown";
  return text.normalize().includes(needle.trim().normalize()) !== exclude ? "match" : "miss";
}
export function clockText(t: Item, now: number, l: Localize) {
  if (t.start == null || t.start <= 0 || t.start > now) return l("시작 시각 없음", "Start unknown");
  const closed = t.stage === "done";
  if (closed && (!t.updated || t.updated < t.start))
    return l("소요 시간 미확인", "Duration unknown");
  const min = Math.floor(((closed ? t.updated! : now) - t.start) / 60000);
  const days = Math.floor(min / 1440),
    hours = Math.floor((min % 1440) / 60);
  const duration = days
    ? l(days + "일 " + hours + "시간", days + "d " + hours + "h")
    : hours
      ? l(hours + "시간 " + (min % 60) + "분", hours + "h " + (min % 60) + "m")
      : min
        ? l(min + "분", min + "m")
        : l("1분 미만", "<1m");
  if (closed) return l("시작부터 종료까지 ", "Start to end · ") + duration;
  const start = t.id.startsWith("claude:")
    ? l("세션 시작", "Session started")
    : t.id.startsWith("codex:")
      ? l("이번 작업 시작", "Turn started")
      : l("등록", "Created");
  return start + " · " + duration + l(" 전", " ago");
}
