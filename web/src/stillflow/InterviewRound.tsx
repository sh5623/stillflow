import { FindOriginal } from "./OrcaStatus";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { useState } from "react";
import { request } from "@/desktop/bridge";
import type { Entry } from "@/lib/api/generated/Entry";
import type { Localize } from "./Forms";
import type { Drafts } from "./ReplyPath";
import type { Item } from "./model";

export function groupInterviews(items: Item[], entries: Map<string, Entry>, en: boolean): Item[] {
  const rounds = new Map<number, Entry[]>();
  for (const t of items) {
    const e = entries.get(t.id);
    if (
      t.stage !== "reply" ||
      !e?.interview ||
      !e.question ||
      e.kind !== "decision" ||
      e.interview.handled
    )
      continue;
    const group = rounds.get(e.interview.batch) ?? [];
    group.push(e);
    rounds.set(e.interview.batch, group);
  }
  const emitted = new Set<number>();
  return items.flatMap((t) => {
    const e = entries.get(t.id);
    if (!e?.interview || t.stage !== "reply" || !e.question || e.kind !== "decision") return [t];
    if (e.interview.handled) return [];
    const { batch, total } = e.interview;
    const members = rounds.get(batch)!;
    if (emitted.has(batch)) return [];
    emitted.add(batch);
    members.sort((a, b) => a.interview!.number - b.interview!.number);
    const n = members.length;
    const title = en
      ? n === total
        ? "Interview · " + n + (n === 1 ? " question" : " questions")
        : "Interview · " + n + " of " + total + " left"
      : n === total
        ? "인터뷰 · 질문 " + n + "개"
        : "인터뷰 · " + total + "개 중 " + n + "개 남음";
    return [
      {
        ...t,
        id: "interview:" + batch,
        title,
        interview: members,
        updated: Math.max(...members.map((x) => x.at ?? batch)),
        details: members.flatMap((x) => [x.title, x.question ?? ""]),
        links: [...new Set(members.flatMap((x) => x.slackUrls ?? []))],
      },
    ];
  });
}

function key(e: Entry) {
  return JSON.stringify([e.id, e.interview?.batch, e.interview?.stamp, e.question, e.options]);
}
export function interviewBody(members: Entry[], drafts: Drafts) {
  return members
    .flatMap((e) => {
      const value = drafts.get(key(e))?.body.trim();
      return value ? [String(e.interview!.number) + ". " + value] : [];
    })
    .join("\n");
}

export function InterviewRound({
  members,
  l,
  drafts,
  mark,
  inspect,
}: {
  members: Entry[];
  l: Localize;
  drafts: Drafts;
  mark: (id: string, stamp: string, handled: boolean) => Promise<void>;
  inspect: (e: Entry) => void;
}) {
  const [, redraw] = useState(0);
  const [busy, wait] = useState(false);
  const [status, notify] = useState("");
  const reply = interviewBody(members, drafts);
  const first = members[0]!;
  const routed = members.every((e) => e.interview?.route && e.interview.stamp);
  function write(e: Entry, body: string) {
    drafts.set(key(e), { body, picks: {} });
    notify("");
    redraw((i) => i + 1);
  }
  async function open(copy: boolean) {
    if (busy) return;
    wait(true);
    notify("");
    try {
      if (copy && reply) {
        if (!(await request<boolean>("copyReply", { text: reply }))) throw Error();
        notify(
          l("답변만 복사했습니다. 아직 전송되지 않았습니다.", "Draft copied. Nothing was sent."),
        );
      }
      if (routed) {
        const result = await request<string>("openQuestion", {
          id: first.id,
          questionKey: first.interview!.stamp,
          slackRoute: first.interview!.route,
        });
        if (!["slack", "browser"].includes(result)) throw Error();
        notify(
          copy && reply
            ? l(
                "복사했습니다. 열린 스레드에서 직접 보내세요.",
                "Copied. Send the reply in the original thread.",
              )
            : l("원래 스레드에서 직접 답하세요.", "Reply in the original thread."),
        );
      }
    } catch {
      notify(
        l(
          "질문과 원문 위치를 다시 확인하세요. 전송한 내용은 없습니다.",
          "Check the latest questions and thread. Nothing was sent.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <section className="sf-round">
      {!routed && <FindOriginal id={first.id} stamp={first.interview?.stamp} l={l} />}
      {routed ? (
        <button className="sf-solid" disabled={busy} onClick={() => void open(false)}>
          {l("Slack에서 스레드 열기", "Open thread in Slack")}
          <ArrowUpRight size={16} />
        </button>
      ) : (
        <small>
          {l(
            "원문 위치가 확인되지 않았습니다. 질문을 받은 대화에서 답하세요.",
            "Thread unavailable. Reply in the conversation that asked.",
          )}
        </small>
      )}
      <small>
        {l(
          "지금 답할 질문만 고르세요. 나머지는 원래 번호로 남습니다.",
          "Answer just the questions you’re ready for. The others keep their numbers.",
        )}
      </small>
      {members.map((e) => {
        const slot = e.interview!;
        const current = drafts.get(key(e))?.body ?? "";
        return (
          <section key={key(e)} className="kb-prompt sf-round-question">
            <strong>
              {slot.number}. {e.title}
            </strong>
            <p>{e.question}</p>
            {(e.context || e.recommended) && (
              <details>
                <summary>{l("배경과 추천안", "Context and suggestion")}</summary>
                {e.context && <p>{e.context}</p>}
                {e.recommended && (
                  <p>
                    <b>{l("추천안", "Suggestion")}</b> · {e.recommended}
                  </p>
                )}
              </details>
            )}
            <div className="sf-options">
              {e.options?.map((option, i) => (
                <button
                  key={i}
                  aria-pressed={current === option}
                  onClick={() => write(e, current === option ? "" : option)}
                >
                  {current === option && <Check size={16} />}
                  {option}
                </button>
              ))}
            </div>
            <textarea
              aria-label={l("질문 " + slot.number + " 답변", "Reply to question " + slot.number)}
              placeholder={l("직접 답하거나 선택한 답을 수정하세요.", "Write or edit this reply.")}
              rows={2}
              maxLength={1500}
              value={current}
              onChange={(ev) => write(e, ev.target.value)}
            />
            <div className="sf-round-actions">
              <button onClick={() => inspect(e)}>{l("기록 보기", "View record")}</button>
              {slot.stamp && (
                <button onClick={() => void mark(e.id, slot.stamp!, true)}>
                  {l("이미 답했어요", "Already replied")}
                </button>
              )}
            </div>
          </section>
        );
      })}
      {reply && (
        <>
          <small>{l("복사할 내용", "Text to copy")}</small>
          <p className="sf-round-preview">{reply}</p>
          <button className="sf-solid" disabled={busy} onClick={() => void open(true)}>
            <Copy size={16} />
            {routed
              ? l("복사 후 Slack에서 열기", "Copy and open in Slack")
              : l("답변 복사", "Copy replies")}
          </button>
        </>
      )}
      {status && <small role="status">{status}</small>}
    </section>
  );
}
