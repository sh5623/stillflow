import { useEffect, useRef, useState } from "react";
import { FileText, X } from "lucide-react";
import type { Entry } from "@/lib/api/generated/Entry";
import { request } from "@/desktop/bridge";
import type { Localize } from "./Forms";
import { Document } from "./Document";
import type { Item } from "./model";
import type { Knowledge } from "./knowledge";
import { destination } from "./ReplyPath";

type Props = {
  item: Item;
  entry?: Entry | undefined;
  index: Knowledge;
  l: Localize;
  open: (e: Entry) => void;
};
function Report({
  item,
  entry,
  index,
  l,
  open,
  close,
}: Props & { entry: Entry; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [body, show] = useState<string>();
  const [error, fail] = useState(false);
  useEffect(() => {
    let alive = true;
    const panel = ref.current!;
    panel.showModal();
    const chat = destination(item, entry)?.chat;
    void request<string>("questionReport", { id: item.id, chat, event: entry.replyEvent })
      .then((raw) => {
        const content = JSON.parse(raw).body;
        if (alive) show(content);
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
      panel.close();
    };
  }, [item.id, entry.replyEvent]);
  return (
    <dialog
      ref={ref}
      className="sf-report"
      onKeyDown={(ev) => ev.stopPropagation()}
      onCancel={(ev) => {
        ev.preventDefault();
        close();
      }}
      aria-label={l("첨부 보고서", "Attached report")}
    >
      <header>
        <strong>{entry.title}</strong>
        <button onClick={close} aria-label={l("닫기", "Close")}>
          <X />
        </button>
      </header>
      <article className="kb-article">
        {error ? (
          <p role="alert">
            {l(
              "첨부를 열 수 없습니다. 원래 대화에서 확인하세요.",
              "Open the original conversation to view this attachment.",
            )}
          </p>
        ) : body ? (
          <Document
            text={body}
            entry={entry}
            index={index}
            open={(e) => {
              close();
              open(e);
            }}
          />
        ) : (
          <p>{l("첨부를 읽는 중…", "Reading attachment…")}</p>
        )}
      </article>
    </dialog>
  );
}

export function DecisionContext({ item, entry, index, l, open }: Props) {
  const [report, toggle] = useState(false);
  const trace = index.traces.get(item.id);
  const structured = !!item.live?.questions?.length;
  const lead =
    item.live?.threadContext?.trim() ||
    entry?.context?.trim() ||
    (!structured ? entry?.question?.trim() : undefined) ||
    trace?.request ||
    trace?.goal ||
    (!structured ? item.details[0] : undefined);
  const inspectGoal =
    !!trace?.goal &&
    trace.goal !== lead &&
    item.live?.questions?.some((q) =>
      /검수|완료.{0,8}(확인|승인|처리)|acceptance|mark.{0,10}complete|sign off/i.test(q.title),
    );
  const hasFile =
    !!entry?.links.includes("attachment:markdown") && !!destination(item, entry)?.chat;
  const seen = new Set([lead?.trim(), item.title]);
  const fields: [string, string][] = [];
  function field(name: string, value?: string | null) {
    const v = value?.trim();
    if (v && !seen.has(v)) {
      seen.add(v);
      fields.push([name, v]);
    }
  }
  field(l("처음 요청", "Original request"), trace?.request);
  if (inspectGoal) seen.add(trace!.goal!);
  else field(l("완료 기준", "Done when"), trace?.goal);
  if (entry?.question?.trim() !== lead && !structured)
    field(l("질문 원문", "Original question"), entry?.question);
  for (const t of item.details) field(l("업무 기록", "Task record"), t);
  for (const b of trace?.branches ?? []) field(l("작업 보고", "Worker report"), b.report);
  if (structured && entry?.question) field(l("질문 원문", "Original question"), entry.question);
  if (item.id.startsWith("thread:")) {
    const text = item.live?.threadContext ?? "";
    const [first, ...more] = text.split("\n");
    return (
      <section className="sf-context sf-thread-request">
        <strong>{l("봇 대화에서 발견한 요청", "Request detected in a bot conversation")}</strong>
        {first && <p>{first}</p>}
        {more.length > 0 && (
          <details>
            <summary>{l("앞선 설명 보기", "Show context")}</summary>
            <p>{more.join("\n")}</p>
          </details>
        )}
      </section>
    );
  }
  return (
    <section className="sf-context">
      {lead && lead !== item.title ? (
        <>
          <strong>
            {entry?.context
              ? l("agent 요약", "Agent summary")
              : lead === trace?.goal
                ? l("완료 기준", "Done when")
                : l("요청 배경", "Context")}
          </strong>
          <p>{lead}</p>
        </>
      ) : (
        !fields.length && (
          <small>
            {l(
              "이 출처에는 추가 배경이 없습니다. 자세한 내용은 원래 대화에서 확인하세요.",
              "No further context was provided. Check the original conversation for details.",
            )}
          </small>
        )
      )}
      {inspectGoal && (
        <div className="sf-context-field">
          <strong>{l("완료 기준", "Done when")}</strong>
          <p>{trace!.goal}</p>
        </div>
      )}
      {hasFile && entry && (
        <button className="sf-soft" onClick={() => toggle(true)}>
          <FileText />
          {l("첨부 보고서 보기", "View attached report")}
        </button>
      )}
      {fields.length > 0 && (
        <details>
          <summary>
            {trace?.goal && trace.goal !== lead && !inspectGoal
              ? l("완료 기준 · 원문", "Done when · Original text")
              : l("원문과 근거", "Original text and sources")}
          </summary>
          {fields.map(([title, content], i) => (
            <div className="sf-context-field" key={i}>
              <strong>{title}</strong>
              <p>{content}</p>
            </div>
          ))}
        </details>
      )}
      {report && entry && (
        <Report
          item={item}
          entry={entry}
          index={index}
          open={open}
          l={l}
          close={() => toggle(false)}
        />
      )}
    </section>
  );
}
