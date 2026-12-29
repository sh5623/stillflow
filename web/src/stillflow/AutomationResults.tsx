import { ChevronRight, RefreshCw } from "lucide-react";
import { useState } from "react";
import { request } from "@/desktop/bridge";
import type { LiveRow } from "@/lib/api/generated/LiveRow";
import type { Localize } from "./Forms";
import { ReplyPath, type Drafts } from "./ReplyPath";
import type { Item } from "./model";

type Result = {
  id: string;
  stamp: string;
  at: number;
  title: string;
  text: string;
  delivery?: LiveRow["delivery"];
  threadResult?: LiveRow["threadResult"];
  slackRoute?: string;
};

// Browsing a result is a user action. A report never enters the board,
// pending count, knowledge collection or interview queue.
export function AutomationResults({ l, en, drafts }: { l: Localize; en: boolean; drafts: Drafts }) {
  const [rows, setRows] = useState<Result[]>([]);
  const [selected, select] = useState("");
  const [state, set] = useState<"idle" | "loading" | "done" | "failed">("idle");
  async function load() {
    if (state === "loading") return;
    set("loading");
    try {
      const data = await request<{ ok: boolean; runs?: Result[] }>("agent", {
        op: "recentAutomations",
      });
      if (!data.ok || !data.runs) throw Error();
      setRows(data.runs);
      set("done");
    } catch {
      setRows([]);
      set("failed");
    }
  }
  const current = rows.find((r) => r.stamp === selected);
  const item: Item | undefined = current && {
    id: current.id,
    title: current.title,
    space: "work",
    stage: "reply",
    source: "orca",
    updated: current.at,
    start: null,
    agents: [],
    details: [],
    links: [],
    live: {
      sources: ["agent"],
      project: "",
      stale: false,
      questionKey: current.stamp,
      slackRoute: current.slackRoute,
      delivery: current.delivery,
      threadResult: current.threadResult,
    },
  };
  return (
    <details
      className="sf-review-later"
      onToggle={(e) => {
        if (e.currentTarget.open && state === "idle") void load();
      }}
    >
      <summary>
        <ChevronRight />
        <strong>{l("최근 자동화에 답하기", "Reply to a recent automation")}</strong>
      </summary>
      <div className="sf-automation">
        <small>
          {l(
            "지난 24시간 동안 전용 대화에서 끝난 Slack DM 자동화 결과입니다. 질문으로 등록되지 않은 보고도 포함돼요.",
            "Recent runs in dedicated chats set to deliver to Slack DMs. Includes reports from the last 24 hours without a registered question.",
          )}
        </small>
        <button
          type="button"
          className="sf-soft"
          onClick={() => void load()}
          disabled={state === "loading"}
        >
          <RefreshCw size={15} />
          {state === "loading"
            ? l("확인 중…", "Checking…")
            : l("목록 새로 고침", "Refresh results")}
        </button>
        {state === "failed" && (
          <small role="alert">
            {l("자동화 결과를 가져오지 못했어요.", "Could not load automation results.")}
          </small>
        )}
        {state === "done" && !rows.length && (
          <small>{l("확인할 자동화 결과가 없습니다.", "No recent results available.")}</small>
        )}
        {current && item ? (
          <>
            <button type="button" className="sf-soft" onClick={() => select("")}>
              {l("목록으로", "Back to results")}
            </button>
            <strong>{current.title}</strong>
            <p>{current.text}</p>
            <ReplyPath
              key={current.stamp + (current.slackRoute ?? "")}
              item={item}
              drafts={drafts}
              l={l}
            />
          </>
        ) : (
          <div className="sf-events">
            {rows.map((r) => (
              <button key={r.stamp} onClick={() => select(r.stamp)} disabled={state === "loading"}>
                <time>
                  {new Date(r.at).toLocaleTimeString(en ? "en-GB" : "ko-KR", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
                <i />
                <span>
                  <b>{r.title}</b>
                  {r.delivery && <small>{l("전송 기록 보기", "View receipt")}</small>}
                  <small>{r.text.slice(0, 90)}</small>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}
