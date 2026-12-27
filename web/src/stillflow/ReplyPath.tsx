import { ArrowUpRight, Copy } from "lucide-react";
import { useState } from "react";
import { request } from "@/desktop/bridge";
import type { Entry } from "@/lib/api/generated/Entry";
import type { Item } from "./model";
import type { Localize } from "./Forms";

export const canHandoff = (t: Item) =>
  t.space === "work" &&
  !t.live?.stale &&
  !["question", "memory"].includes(t.source) &&
  (t.stage === "running" || t.stage === "done");
type Props = { item: Item; l: Localize; entry?: Entry | undefined };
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
export function ReplyPath({ item: t, l, entry: e }: Props) {
  const [state, set] = useState<"ready" | "working" | "failed">("ready");
  const [draft, write] = useState("");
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
    <section className="sf-reply-path">
      <strong>{l("원래 대화에서 답하기", "Reply in the original conversation")}</strong>
      <small>
        {l(
          "원본에서 답변이나 승인을 완료하면 다음 동기화 때 상태가 바뀝니다.",
          "Reply or approve at the source. The status updates on the next sync.",
        )}
      </small>
      {target && (
        <button
          type="button"
          className="sf-solid"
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
      <details>
        <summary>{l("답변 초안 작성", "Draft a reply")}</summary>
        <div className="sf-form">
          <textarea
            aria-label={l("답변 초안", "Reply draft")}
            value={draft}
            onChange={(ev) => {
              write(ev.target.value);
              copied("idle");
            }}
            maxLength={3000}
            rows={3}
          />
          <small>
            {l(
              "원문과 함께 복사해 직접 붙여 넣으세요. 창을 닫으면 초안은 지워집니다.",
              "Copy with the question and paste it yourself. Closing this panel clears the draft.",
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
    </section>
  );
}
