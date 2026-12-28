import { ArrowUpRight, Copy, Send, Check } from "lucide-react";
import { useState } from "react";
import { request } from "@/desktop/bridge";
import type { Entry } from "@/lib/api/generated/Entry";
import type { Item } from "./model";
import type { Localize } from "./Forms";

export const canHandoff = (t: Item) =>
  t.space === "work" &&
  !t.live?.stale &&
  !["question", "memory"].includes(t.source) &&
  t.stage !== "reply";
export type Drafts = Map<string, { body: string; picks: Record<number, number>; result?: string }>;
type Props = { drafts?: Drafts; item: Item; l: Localize; entry?: Entry | undefined };
export function SlackLinks({ item, l }: Props) {
  return item.links.map((url, i) => (
    <a key={url} className="sf-solid" href={url} target="_blank" rel="noopener noreferrer">
      {l("Slack 원문 열기", "Open Slack reference")} {item.links.length > 1 ? i + 1 : ""}{" "}
      <ArrowUpRight size={16} />
    </a>
  ));
}
export function destination(t: Item, e?: Entry) {
  if (t.task || t.stage !== "reply" || t.live?.stale) return;
  if (e?.kind === "job" && e.status === "needs_you" && t.id === e.id) {
    const chats = e.links.filter((x) => x.startsWith("chat:"));
    if (chats.length === 1) return { kind: "job", chat: chats[0]!.slice(5) };
  }
  if (/^codex:[\da-f-]{36}$/i.test(t.id) && t.live?.sources.includes("codex"))
    return { kind: "codex" };
  if (/^orca:[\da-f-]{36}$/i.test(t.id) && t.live?.sources.includes("orca"))
    return { kind: "orca" };
}
export function ReplyPath({ item: t, l, entry: e, drafts }: Props) {
  const key = JSON.stringify([
    t.id,
    e?.replyEvent,
    e?.links?.filter((k) => k.startsWith("chat:")),
    t.live?.questions,
  ]);
  const cached = drafts?.get(key);
  const [sent, mark] = useState(cached?.result ?? "");
  const [picks, pick] = useState<Record<number, number>>(cached?.picks ?? {});
  const direct = !!e?.replyEvent && destination(t, e)?.kind === "job" && t.live?.stale !== true;
  const locked = sent === "accepted" || sent === "uncertain" || sent === "sending";
  const prompts = t.live?.questions ?? [];
  const chosen = prompts.flatMap((q, i) => {
    const pos = picks[i];
    return pos !== undefined && q.options[pos]
      ? [String(i + 1) + ". " + q.title + " — " + q.options[pos]]
      : [];
  });
  const [state, set] = useState<"ready" | "working" | "failed">("ready");
  const [draft, write] = useState(cached?.body ?? "");
  const answer = [...chosen, draft.trim()].filter(Boolean).join("\n");
  function updateDraft(body: string, choices: Record<number, number>) {
    drafts?.set(key, { body, picks: choices });
    write(body);
    pick(choices);
    copied("idle");
  }
  async function send() {
    if (!direct || !answer || locked) return;
    mark("sending");
    try {
      const response = await request<{ ok: boolean; delivery?: string; error?: string }>("agent", {
        op: "answer",
        id: t.id,
        chat: target?.chat,
        event: e!.replyEvent,
        answer,
      });
      const status = response.ok
        ? (response.delivery ?? "uncertain")
        : response.error === "stale"
          ? "stale"
          : "failed";
      mark(status);
      if (status === "accepted" || status === "uncertain")
        drafts?.set(key, { body: draft, picks, result: status });
    } catch {
      mark("uncertain");
      drafts?.set(key, { body: draft, picks, result: "uncertain" });
    }
  }
  const [copy, copied] = useState<"idle" | "ok" | "failed">("idle");
  const target = destination(t, e);
  const open = async () => {
    set("working");
    try {
      const ok = await request<boolean>("openQuestion", {
        id: t.id,
        chat: target?.chat ?? "",
        project: t.live?.project ?? "",
      });
      set(ok ? "ready" : "failed");
    } catch {
      set("failed");
    }
  };
  async function copyDraft() {
    const prompts = t.live?.questions?.map((q) => [q.title, ...q.options].join("\n")) ?? [];
    const text = [
      ...new Set([t.title, e?.question, ...(e?.options ?? []), ...prompts].filter(Boolean)),
      draft.trim(),
    ].join("\n\n");
    try {
      if (await request<boolean>("copyReply", { text })) copied("ok");
      else copied("failed");
    } catch {
      copied("failed");
    }
  }
  return (
    <>
      {prompts.length > 0 && (
        <div className="sf-decision-list">
          {prompts.map((q, i) => (
            <section className="kb-prompt" key={i}>
              <strong>
                {l("질문", "Question")} {i + 1} / {prompts.length}
              </strong>
              <p>{q.title}</p>
              {!!q.options.length && (
                <div className="sf-options">
                  {q.options.map((choice, j) => {
                    const recommended = q.recommended?.includes(j);
                    const content = (
                      <>
                        {choice}
                        {recommended && <small>{l("추천", "Suggested")}</small>}
                      </>
                    );
                    return direct ? (
                      <button
                        key={j}
                        type="button"
                        disabled={locked}
                        aria-pressed={picks[i] === j}
                        onClick={() => {
                          const next = { ...picks };
                          if (next[i] === j) delete next[i];
                          else next[i] = j;
                          updateDraft(draft, next);
                        }}
                      >
                        {picks[i] === j && <Check />}
                        {content}
                      </button>
                    ) : (
                      <span key={j}>{content}</span>
                    );
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
      <section className="sf-reply-path">
        {direct ? (
          <>
            <strong>{l("답변 작성", "Your reply")}</strong>
            <small>
              {l(
                "선택한 항목과 직접 쓴 답변을 확인한 뒤 원래 Orca 대화에 보냅니다.",
                "Review your choices and text before sending them to the original Orca thread.",
              )}
            </small>
            <div className="sf-form">
              <textarea
                aria-label={l("답변", "Reply")}
                rows={3}
                maxLength={3000}
                disabled={locked}
                value={draft}
                onChange={(ev) => updateDraft(ev.target.value, picks)}
                placeholder={l(
                  "선택지 외에 전할 내용이 있다면 적어 주세요.",
                  "Add a reply or details for the selected options.",
                )}
              />
              <button
                className="sf-solid"
                disabled={!answer || locked || sent === "stale"}
                onClick={() => void send()}
              >
                <Send />
                {sent === "sending"
                  ? l("확인 중…", "Checking…")
                  : sent === "accepted"
                    ? l("대화에 접수됨", "Accepted by thread")
                    : l("답변 확인 후 보내기", "Review and send")}
              </button>
            </div>
            {sent === "accepted" && (
              <small role="status">
                {l(
                  "답변이 접수됐습니다. 업무 상태는 원본에서 처리되면 갱신됩니다.",
                  "Reply accepted. The task updates when the source processes it.",
                )}
              </small>
            )}
            {sent === "stale" && (
              <small role="alert">
                {l(
                  "질문이 바뀌었거나 처리됐습니다. 새로 고쳐 주세요.",
                  "The question changed or closed. Refresh before replying.",
                )}
              </small>
            )}
            {sent === "uncertain" && (
              <small role="alert">
                {l(
                  "접수 여부를 확인하지 못했습니다. 다시 보내지 말고 원문을 확인하세요.",
                  "Delivery is unconfirmed. Check the original thread before retrying.",
                )}
              </small>
            )}
            {sent === "failed" && (
              <small role="alert">
                {l(
                  "대상 대화를 확인할 수 없습니다. 원문을 확인하세요.",
                  "Could not verify the destination. Check the original conversation.",
                )}
              </small>
            )}
          </>
        ) : (
          <>
            <strong>{l("원래 대화에서 답하기", "Reply in the original conversation")}</strong>
            <small>
              {l(
                "이 출처에서 답변이나 승인을 마치면 상태가 갱신됩니다.",
                "Reply or approve at the source. The status updates on sync.",
              )}
            </small>
          </>
        )}
        {target && (
          <button
            type="button"
            className={direct ? "sf-soft" : "sf-solid"}
            disabled={state === "working"}
            onClick={() => void open()}
          >
            {target.kind === "job"
              ? l("Orca에서 질문 열기", "Open question in Orca")
              : target.kind === "codex"
                ? l("Codex에서 대화 열기", "Open thread in Codex")
                : l("Orca에서 세션 열기", "Open session in Orca")}
            <ArrowUpRight />
          </button>
        )}
        <SlackLinks item={t} l={l} />
        {state === "failed" && (
          <small role="alert">
            {l(
              "원래 세션을 열 수 없습니다. 해당 앱에서 질문을 확인하세요.",
              "Could not open the original session. Check the source app.",
            )}
          </small>
        )}
        {!target && !t.links.length && (
          <small>
            {l(
              "원문 링크가 없습니다. 질문을 받은 세션에서 답하세요.",
              "No direct link available. Return to the session that asked.",
            )}
          </small>
        )}
        {!direct && (
          <details>
            <summary>{l("답변 초안 작성", "Draft a reply")}</summary>
            <div className="sf-form">
              <textarea
                aria-label={l("답변 초안", "Reply draft")}
                value={draft}
                onChange={(ev) => {
                  updateDraft(ev.target.value, picks);
                }}
                maxLength={3000}
                rows={3}
              />
              <small>
                {l(
                  "원문과 함께 복사해 직접 붙여 넣으세요. 앱을 종료하면 초안은 지워집니다.",
                  "Copy with the question and paste it yourself. Quitting the app clears this draft.",
                )}
              </small>
              <button
                className="sf-soft"
                type="button"
                disabled={!draft.trim()}
                onClick={() => void copyDraft()}
              >
                <Copy />
                {l("질문과 답변 초안 복사", "Copy question and draft")}
              </button>
              {copy !== "idle" && (
                <small role="status">
                  {copy === "ok"
                    ? l("복사했습니다. 아직 전송되지 않았습니다.", "Copied. Nothing has been sent.")
                    : l("복사하지 못했습니다.", "Copy failed.")}
                </small>
              )}
            </div>
          </details>
        )}
      </section>
    </>
  );
}
