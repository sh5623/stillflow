import { FindOriginal } from "./OrcaStatus";
import { ArrowUpRight, Copy, Send, Check } from "lucide-react";
import { useState, useRef, useEffect } from "react";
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
type Props = {
  notify?: (message: string) => void;
  drafts?: Drafts;
  item: Item;
  l: Localize;
  entry?: Entry | undefined;
};
export function SlackLinks({ item, l }: Props) {
  return item.links.map((url, i) => (
    <a key={url} className="sf-solid" href={url} target="_blank" rel="noopener noreferrer">
      {l("관련 Slack 대화 열기", "Open related Slack conversation")}{" "}
      {item.links.length > 1 ? i + 1 : ""} <ArrowUpRight size={16} />
    </a>
  ));
}
export function destination(t: Item, e?: Entry) {
  if (t.task || t.stage !== "reply" || t.live?.stale) return;
  if (
    /^thread:[\da-f-]{36}$/i.test(t.id) &&
    t.live?.sources.includes("agent") &&
    t.live.questionKey
  )
    return { kind: "thread" };
  if (e?.kind === "job" && e.status === "needs_you" && t.id === e.id) {
    const chats = e.links.filter((x) => x.startsWith("chat:"));
    if (chats.length === 1) return { kind: "job", chat: chats[0]!.slice(5) };
  }
  if (/^claude:[\da-f-]{36}$/i.test(t.id) && t.live?.sources.includes("claude"))
    return { kind: "terminal" };
  if (/^codex:[\da-f-]{36}$/i.test(t.id) && t.live?.sources.includes("codex"))
    return t.live.client === "codex-app"
      ? { kind: "codex" }
      : t.live.client === "terminal"
        ? { kind: "terminal" }
        : undefined;
  if (/^orca:[\da-f-]{36}$/i.test(t.id) && t.live?.sources.includes("orca"))
    return { kind: "orca" };
}
export function replyBody(
  prompts: NonNullable<NonNullable<Item["live"]>["questions"]>,
  picks: Record<number, number>,
  text: string,
) {
  const choices = prompts.flatMap((q, i) => {
    const selected = picks[i];
    if (selected === undefined) return [];
    const label = q.options[selected]?.trim();
    return label ? [(prompts.length > 1 ? String(i + 1) + ". " : "") + label] : [];
  });
  return [...choices, text.trim()].filter(Boolean).join("\n");
}
type OpenIssue = "background" | "unconfirmed" | "multiple" | "stale";
type OpenState = "slack" | "browser" | "ready" | "working" | "failed" | "opened" | OpenIssue;
type Preview = { initial: string; token: string; title: string; text: string };
type Result = {
  ok: boolean;
  delivery?: string;
  error?: string;
  receipt?: string;
} & Partial<Preview>;
export function draftKey(t: Item, e?: Entry) {
  const externalEvent = e?.replyEvent?.replace(/\.[0-9]+$/, "");
  return JSON.stringify([
    t.id,
    externalEvent ?? t.live?.questionKey ?? t.updated,
    e?.links?.filter((k) => k.startsWith("chat:")),
    t.live?.questions,
  ]);
}
export function ReplyPath({ item: t, l, entry: e, drafts, notify }: Props) {
  const key = draftKey(t, e);
  const cached = drafts?.get(key);
  const [sent, mark] = useState(cached?.result ?? "");
  const [picks, pick] = useState<Record<number, number>>(cached?.picks ?? {});
  const slack =
    !!t.live?.slackRoute &&
    !!t.live?.questionKey &&
    !t.live.stale &&
    ["job", "thread"].includes(destination(t, e)?.kind ?? "");
  const direct =
    !slack && !!e?.replyEvent && destination(t, e)?.kind === "job" && t.live?.stale !== true;
  const [review, show] = useState<Preview>();
  const [prior, wasSent] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const gate = useRef(false);
  const discard = (token: string) =>
    void request("agent", { op: "discardReply", token }).catch(() => {});
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!review) return;
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: "nearest" });
    return () => {
      if (!gate.current) discard(review.token);
    };
  }, [review?.token]);
  const finished = ["accepted", "uncertain", "responded"].includes(sent);
  const locked = finished || sent === "sending" || sent === "checking" || !!review;
  const prompts = t.live?.questions ?? [];
  const [state, set] = useState<OpenState>("ready");
  const opening = useRef(false);
  const [draft, write] = useState(cached?.body ?? "");
  const answer = replyBody(prompts, picks, draft);
  function updateDraft(body: string, choices: Record<number, number>) {
    drafts?.set(key, { body, picks: choices });
    write(body);
    pick(choices);
    copied("idle");
  }
  function status(value: string) {
    if (mounted.current) mark(value);
    if (["accepted", "responded", "uncertain"].includes(value))
      drafts?.set(key, { body: draft, picks, result: value });
  }
  async function preview() {
    if (!direct || !answer || locked || gate.current) return;
    gate.current = true;
    mark("checking");
    try {
      const result = await request<Result>("agent", {
        op: "previewReply",
        id: t.id,
        chat: target?.chat,
        event: e!.replyEvent,
        answer,
      });
      if (!mounted.current) {
        if (result.token) discard(result.token);
        return;
      }
      if (result.ok && result.delivery) {
        wasSent(true);
        mark(result.delivery);
        return;
      }
      if (!result.ok || !result.token || result.text !== answer) {
        status(result.error === "stale" ? "stale" : "failed");
        return;
      }
      mark("");
      show({
        initial: result.text,
        token: result.token,
        text: result.text,
        title: result.title || t.title,
      });
    } catch {
      status("failed");
    } finally {
      gate.current = false;
    }
  }
  async function send() {
    if (!direct || !review || !review.text.trim() || finished || gate.current) return;
    gate.current = true;
    mark("sending");
    let attempted = false;
    try {
      let token = review.token;
      if (review.text !== review.initial) {
        // Edits invalidate the prior review token. Revalidate the question
        // and bind the exact revised reply before committing once.
        const text = review.text.trim();
        const fresh = await request<Result>("agent", {
          op: "previewReply",
          id: t.id,
          chat: target?.chat,
          event: e!.replyEvent,
          answer: text,
        });
        if (!mounted.current) {
          if (fresh.token) discard(fresh.token);
          return;
        }
        if (fresh.ok && fresh.delivery) {
          wasSent(true);
          mark(fresh.delivery);
          return;
        }
        if (!fresh.ok || !fresh.token || fresh.text !== text) {
          status(fresh.error === "stale" ? "stale" : "failed");
          return;
        }
        token = fresh.token;
      }
      attempted = true;
      const response = await request<Result>("agent", {
        op: "answer",
        id: t.id,
        token,
      });
      const state = response.ok
        ? (response.delivery ?? "uncertain")
        : response.error === "stale"
          ? "stale"
          : response.error === "expired"
            ? "expired"
            : "failed";
      status(state);
      if (state === "accepted" && response.receipt) {
        const receipt = response.receipt;
        void request<Result>("agent", { op: "replyProgress", receipt })
          .then((r) => {
            if (r.ok && r.delivery === "responded") {
              status("responded");
              if (!mounted.current)
                notify?.(
                  l(
                    "Orca에서 보낸 답변에 대한 처리가 끝났습니다.",
                    "Orca finished responding to your reply.",
                  ),
                );
            }
          })
          .catch(() => {
            /* Acceptance is still confirmed. */
          });
      }
    } catch {
      status(attempted ? "uncertain" : "failed");
    } finally {
      gate.current = false;
      show(undefined);
    }
  }
  const [copy, copied] = useState<"idle" | "ok" | "failed">("idle");
  const target = destination(t, e);
  const approval = t.live?.approval === true;
  const [host, foundHost] = useState("");
  const sessionArgs = {
    id: t.id,
    questionKey: t.live?.questionKey,
    project: t.live?.project ?? "",
    client: t.live?.client ?? "",
  };
  useEffect(() => {
    if (target?.kind !== "terminal") return;
    let active = true;
    foundHost("");
    void request<string>("sessionHost", sessionArgs)
      .then((v) => {
        if (active) foundHost(v);
      })
      .catch(() => {
        if (active) foundHost("unknown");
      });
    return () => {
      active = false;
    };
  }, [t.id, t.live?.questionKey, t.live?.project, target?.kind]);
  const hosts: Record<string, string> = {
    iterm: "iTerm2",
    terminal: "Terminal",
    tmux: "tmux",
    claude: "Claude",
    cmux: "cmux",
    ghostty: "Ghostty",
  };
  const terminal = target?.kind === "terminal";
  const hostName = hosts[host];
  const canOpen = !!target && (!terminal || !!hostName);
  const copyOnOpen = copy !== "ok" && canOpen && !direct && !approval && !!answer;
  const orca = target?.kind === "thread" || target?.kind === "job" || target?.kind === "orca";
  const openTitle = slack
    ? l("Slack에서 스레드 열기", "Open thread in Slack")
    : terminal
      ? host === "claude"
        ? l("Claude 앱 열기", "Open Claude app")
        : l((hostName ?? "") + " 창 열기", "Open " + (hostName ?? ""))
      : target?.kind === "thread"
        ? l("Orca에서 원래 대화 열기", "Open original conversation in Orca")
        : target?.kind === "job"
          ? l("Orca에서 질문 열기", "Open question in Orca")
          : target?.kind === "codex"
            ? l("Codex에서 대화 열기", "Open thread in Codex")
            : l("Orca에서 세션 열기", "Open session in Orca");
  const open = async () => {
    if (opening.current) return;
    opening.current = true;
    set("working");
    try {
      if (copyOnOpen && !(await copyDraft())) {
        set("ready");
        return;
      }
      const result = await request<boolean | "slack" | "browser" | OpenIssue>("openQuestion", {
        id: t.id,
        chat: target?.chat ?? "",
        project: t.live?.project ?? "",
        ...(target?.kind === "thread" || slack ? { questionKey: t.live?.questionKey } : {}),
        ...(slack ? { slackRoute: t.live?.slackRoute } : {}),
        ...(terminal || target?.kind === "codex" ? { ...sessionArgs, host } : {}),
      });
      if (slack && (result === "slack" || result === "browser")) set(result);
      else if (result === true) set(orca ? "opened" : "ready");
      else if (
        result === "background" ||
        result === "multiple" ||
        result === "unconfirmed" ||
        result === "stale"
      )
        set(result);
      else set("failed");
    } catch {
      set("failed");
    } finally {
      opening.current = false;
    }
  };
  const navigation = {
    slack: l(
      "Slack 앱에 스레드 열기를 요청했습니다. 답변은 Slack에서 보내세요.",
      "Requested the thread in Slack. Send your reply there.",
    ),
    browser: l(
      "Slack 앱을 열 수 없어 웹에서 스레드를 열었습니다.",
      "The Slack app was unavailable. Opened the thread in your browser.",
    ),
    ready: "",
    working: "",
    opened: l("Orca 창을 앞으로 가져왔습니다.", "Orca is now in front."),
    background: l(
      "Orca 창을 앞으로 가져오지 못했습니다. Dock에서 Orca 창을 펼쳐 주세요.",
      "Could not bring Orca forward. Restore its window from the Dock.",
    ),
    multiple: l(
      "Orca 창이 여러 개 열려 있습니다. 창 메뉴에서 질문이 있는 창을 확인하세요.",
      "Multiple Orca windows are open. Check the Window menu for the one with your question.",
    ),
    unconfirmed: l(
      "Orca에서 원래 대화를 확인하지 못했습니다. 답변하기 전에 대화 제목을 확인하세요.",
      "Could not verify the original conversation in Orca. Check its title before replying.",
    ),
    stale: l(
      "질문이나 연결 상태가 바뀌었습니다. 새로 고침 후 다시 확인하세요.",
      "The question or connection changed. Refresh and check again.",
    ),
    failed: slack
      ? l(
          "Slack을 열 수 없습니다. 연결 상태를 확인하세요.",
          "Could not open Slack. Check the connection.",
        )
      : orca
        ? l("Orca 연결을 확인한 뒤 다시 열어 주세요.", "Check the Orca connection and try again.")
        : l(
            "창을 열 수 없습니다. 세션과 macOS 자동화 권한을 확인하세요.",
            "Could not open the window. Check the session and macOS Automation access.",
          ),
  }[state];
  async function copyDraft() {
    const text = review?.text ?? answer;
    if (!text || approval) return false;
    try {
      const success = await request<boolean>("copyReply", { text });
      copied(success ? "ok" : "failed");
      return success;
    } catch {
      copied("failed");
      return false;
    }
  }
  return (
    <>
      {!slack && target?.kind === "thread" && (
        <FindOriginal id={t.id} stamp={t.live?.questionKey} l={l} />
      )}
      {slack && (
        <section className="sf-slack-source">
          <button
            type="button"
            className="sf-solid"
            disabled={state === "working"}
            aria-busy={state === "working"}
            onClick={() => void open()}
          >
            {state === "working"
              ? l("Slack 여는 중…", "Opening Slack…")
              : copyOnOpen
                ? l("복사 후 Slack에서 스레드 열기", "Copy and open thread in Slack")
                : openTitle}
            <ArrowUpRight size={16} />
          </button>
          {navigation && (
            <small
              className="sf-navigation"
              role={state === "slack" || state === "browser" ? "status" : "alert"}
            >
              {navigation}
            </small>
          )}
        </section>
      )}
      {!approval && prompts.length > 0 && (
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
                    return (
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
                    );
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
      <section className="sf-reply-path">
        {approval ? (
          <>
            <strong>{l("원래 창에서 확인", "Review in the original window")}</strong>
            <small>
              {l(
                "실행할 작업과 권한을 원래 화면에서 확인하세요.",
                "Check the action and permissions at the source.",
              )}
            </small>
          </>
        ) : review ? (
          <div
            className="sf-send-check"
            tabIndex={-1}
            ref={panel}
            onKeyDown={(ev) => {
              if (ev.key === "Escape" && sent !== "sending") {
                ev.preventDefault();
                ev.stopPropagation();
                show(undefined);
              }
            }}
          >
            <small>{l("받는 곳 · 원래 Orca 대화", "Destination · Original Orca thread")}</small>
            <strong>{review.title}</strong>
            <label className="sf-edit-final">
              {l("보낼 답변 · 직접 수정 가능", "Reply · edit before sending")}
              <textarea
                rows={Math.min(9, Math.max(3, review.text.split("\n").length + 1))}
                disabled={sent === "sending"}
                aria-label={l("보낼 답변", "Final reply")}
                maxLength={12000}
                value={review.text}
                onChange={(ev) => {
                  const text = ev.target.value;
                  show({ ...review, text });
                  updateDraft(text, {});
                }}
              />
            </label>
            {new TextEncoder().encode(review.text.trim()).length > 16000 && (
              <small className="sf-danger">
                {l(
                  "답변을 16,000바이트 이내로 줄여 주세요.",
                  "Shorten your reply to 16,000 bytes.",
                )}
              </small>
            )}
            <small>
              {l(
                "봇이 이 답변으로 작업을 시작할 수 있습니다. Slack에도 게시되면 이름 옆에 ‘via Orca’가 표시됩니다.",
                "The bot may act on this reply. If shared to Slack, it appears with “via Orca” beside your name.",
              )}
            </small>
            <div className="sf-reply-actions">
              <button
                type="button"
                className="sf-soft"
                disabled={sent === "sending"}
                onClick={() => show(undefined)}
              >
                {l("이전", "Back")}
              </button>
              <button
                type="button"
                className="sf-solid"
                disabled={
                  sent === "sending" ||
                  !review.text.trim() ||
                  new TextEncoder().encode(review.text.trim()).length > 16000
                }
                onClick={() => void send()}
              >
                <Send />
                {sent === "sending"
                  ? l("보내는 중…", "Sending…")
                  : l("Orca로 보내기", "Send via Orca")}
              </button>
            </div>
          </div>
        ) : finished ? (
          <div role="status" className="sf-reply-result">
            <strong>
              {sent === "responded"
                ? l("agent 응답 완료", "Agent responded")
                : sent === "accepted"
                  ? l("Orca 대화에 접수됨", "Accepted by Orca")
                  : l("접수 확인 불가", "Delivery unconfirmed")}
            </strong>
            <small>
              {sent === "uncertain"
                ? l(
                    "다시 보내기 전에 원래 대화를 확인하세요.",
                    "Check the original conversation before sending again.",
                  )
                : l(
                    "업무 상태는 원본에서 처리되면 바뀝니다.",
                    "Task status follows the original conversation.",
                  )}
            </small>
            {prior ? (
              <small>
                {l(
                  "이 질문의 이전 전송 기록입니다. 지금 쓴 내용은 보내지 않았습니다.",
                  "This is an earlier receipt. Your current draft was not sent.",
                )}
              </small>
            ) : (
              <p className="sf-message-preview">{answer}</p>
            )}
          </div>
        ) : (
          <>
            <strong>
              {slack
                ? l("Slack 답변 초안", "Slack reply draft")
                : target?.kind === "thread"
                  ? l("대화에서 직접 답하기", "Reply in the conversation")
                  : direct
                    ? l("내 답변", "Your reply")
                    : l("원래 대화에서 답하기", "Reply in the original conversation")}
            </strong>
            <small>
              {slack
                ? l(
                    "초안을 복사한 뒤 해당 스레드에서 직접 보내세요.",
                    "Copy your draft and send it in the Slack thread.",
                  )
                : target?.kind === "thread"
                  ? l(
                      "정식 업무에 등록되지 않은 요청입니다. 원래 대화에서 맥락을 확인하고 직접 답해 주세요.",
                      "This request was detected in a message. Check the original conversation before replying.",
                    )
                  : direct
                    ? l(
                        "선택한 문구와 직접 쓴 내용만 보냅니다. 전송 전에 확인할 수 있습니다.",
                        "Review the selected answers and your text before sending.",
                      )
                    : l(
                        "원래 창에서 답변을 붙여 넣거나 선택지를 고르세요. 자동으로 입력하거나 실행하지 않습니다.",
                        "Paste the reply or select an option in the original window. No keys are sent.",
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
                  "답변이나 선택지에 덧붙일 내용을 적어 주세요.",
                  "Write a reply or add details to your choice.",
                )}
              />
              {direct && (
                <button
                  className="sf-solid"
                  disabled={!answer || locked}
                  onClick={() => void preview()}
                >
                  {sent === "checking"
                    ? l("대화 확인 중…", "Checking thread…")
                    : l("보낼 내용 확인", "Review reply")}
                </button>
              )}
            </div>
            {sent === "expired" && (
              <small role="alert">
                {l(
                  "미리보기 시간이 지났습니다. 작성한 답변을 다시 확인해 주세요.",
                  "Preview expired. Review your draft again.",
                )}
              </small>
            )}
            {sent === "stale" && (
              <small role="alert">
                {l(
                  "질문이 바뀌었거나 처리되었습니다. 새로 고침 후 확인하세요.",
                  "Question changed or closed. Refresh to check it.",
                )}
              </small>
            )}
            {sent === "failed" && (
              <small role="alert">
                {l(
                  "받는 대화를 확인하지 못했습니다. 원문을 확인하세요.",
                  "Could not verify the destination. Check the source conversation.",
                )}
              </small>
            )}
          </>
        )}
        {(!finished || prior) && !approval && (
          <button
            type="button"
            className="sf-soft sf-copy-reply"
            disabled={!answer || sent === "sending" || sent === "checking"}
            onClick={() => void copyDraft()}
          >
            <Copy />
            {l("답변만 복사", "Copy reply only")}
          </button>
        )}
        {copy !== "idle" && (!finished || prior) && (
          <small role="status">
            {copy === "ok"
              ? l(
                  "답변만 복사했습니다. 아직 전송되지 않았습니다.",
                  "Reply copied. Nothing has been sent.",
                )
              : l("복사하지 못했습니다.", "Copy failed.")}
          </small>
        )}
        {direct && !finished && sent !== "sending" && (
          <small>
            {l(
              "Slack에 내 계정으로 남기려면 답변을 복사해 해당 스레드에 직접 보내세요.",
              "To reply as yourself on Slack, paste the copied reply into the right thread.",
            )}
          </small>
        )}
        {terminal && !host && <small>{l("작업 창 확인 중…", "Locating your session…")}</small>}
        {terminal && host === "unknown" && (
          <small>
            {l(
              "어느 창인지 확인하지 못했습니다. 원래 터미널에서 답하세요.",
              "No unique window found. Return to the terminal where you started this task.",
            )}
          </small>
        )}
        {terminal && host === "claude" && (
          <small>
            {l(
              "앱을 연 뒤 대화를 직접 선택하세요.",
              "Select the conversation after opening Claude.",
            )}
          </small>
        )}
        {canOpen && !slack && navigation && (
          <small className="sf-navigation" role={state === "opened" ? "status" : "alert"}>
            {navigation}
          </small>
        )}
        {canOpen && !slack && (
          <button
            type="button"
            className={direct ? "sf-soft" : "sf-solid"}
            disabled={state === "working"}
            aria-busy={state === "working"}
            onClick={() => void open()}
          >
            {state === "working"
              ? orca
                ? l("Orca로 이동 중…", "Opening Orca…")
                : l("창 여는 중…", "Opening…")
              : copyOnOpen
                ? l(
                    "복사 후 " + openTitle,
                    "Copy and " + openTitle.charAt(0).toLowerCase() + openTitle.slice(1),
                  )
                : openTitle}
            <ArrowUpRight />
          </button>
        )}
        <SlackLinks item={t} l={l} />
        {!target && !t.links.length && (
          <small>
            {l(
              "원문 링크가 없습니다. 질문을 받은 세션에서 답하세요.",
              "No direct link available. Return to the session that asked.",
            )}
          </small>
        )}
      </section>
    </>
  );
}
