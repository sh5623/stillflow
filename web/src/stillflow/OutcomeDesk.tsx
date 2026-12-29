import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  Clock3,
  FileText,
  FolderOpen,
  GitBranch,
  Inbox,
  Link2,
  MessageSquareReply,
  NotebookPen,
  PauseCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { desktop, request } from "@/desktop/bridge";
import { type Hub, type Profile, type StartAgent, rulesOf } from "./continuity";
import type { Localize } from "./Forms";
import { type Item } from "./model";
import { checkSample, type Outcome, type ReviewMark } from "./results";
import { updatedTime } from "./boardOrder";

type Common = { l: Localize; rows: Outcome[]; select: (key: string) => void; now: number };
type Props = Common & {
  current: string;
  hub: Hub;
  busy: boolean;
  readOnly: boolean;
  back: () => void;
  open: (id: string) => void;
  save: (row: Outcome, state: ReviewMark["state"], until?: number) => void;
  handoff: (t: Item, text: string) => void;
  manage: (start: StartAgent) => void;
  learn?: ((t: Item) => void) | undefined;
};
const stateIcons = {
  working: Clock3,
  ready: FileText,
  attention: TriangleAlert,
  later: PauseCircle,
  checked: CheckCheck,
};
function caption(row: Outcome, l: Localize) {
  return {
    working: l("처리 중", "Processing"),
    ready: l("결과 있음", "Result available"),
    attention: l("확인 필요", "Check status"),
    checked: l("확인 완료", "Reviewed"),
    later: l("나중에", "Later"),
  }[row.state];
}
function Card({
  row,
  l,
  chosen,
  select,
}: {
  row: Outcome;
  l: Localize;
  chosen?: boolean;
  select: (key: string) => void;
}) {
  const Icon = stateIcons[row.state];
  return (
    <button
      className="outcome-card"
      data-state={row.state}
      aria-pressed={chosen}
      onClick={() => select(row.key)}
    >
      <Icon aria-hidden="true" />
      <span>
        <strong>{row.item.title}</strong>
        <small>
          {caption(row, l)} · {row.headline.slice(0, 120)}
        </small>
      </span>
      <ArrowRight aria-hidden="true" />
    </button>
  );
}
export function RecentAnswers({ rows, select, l }: Common) {
  const active = rows.filter((o) => o.state !== "checked" && o.state !== "later");
  if (!rows.length) return null;
  return (
    <section className="outcome-recent">
      <button className="outcome-open" onClick={() => select("")}>
        <MessageSquareReply />
        {active.some((r) => r.answer || r.item.task?.answer)
          ? l("방금 답한 일", "Recent replies")
          : l("결과 확인", "Review results")}
        <span>{active.length}</span>
        <ArrowRight />
      </button>
      {active.slice(0, 1).map((r) => (
        <Card key={r.key} row={r} l={l} select={select} />
      ))}
    </section>
  );
}

function Evidence({ l, result, blocked }: { l: Localize; result: string; blocked: boolean }) {
  const [example, set] = useState(result);
  const [test, change] = useState("");
  const [exclude, negate] = useState(false);
  const [label, name] = useState("");
  const [error, fail] = useState(false);
  const [reading, wait] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const outcome = checkSample(example, test, exclude);
  async function choose(f?: File) {
    if (reading) return;
    wait(true);
    fail(false);
    try {
      if (desktop) {
        const r = await request<{ ok: boolean; text?: string; title?: string; error?: string }>(
          "agent",
          { op: "chooseEvidence" },
        );
        if (r.error === "cancelled") return;
        if (!r.ok || !r.text) throw Error();
        name(r.title ?? "");
        set(r.text);
      } else if (f) {
        if (f.size > 500000 || !/\.(txt|csv|md|json|log)$/i.test(f.name)) throw Error();
        const value = await f.text();
        if (!value.trim() || value.includes("\0")) throw Error();
        name(f.name);
        set(value);
      }
    } catch {
      fail(true);
      set("");
      name("");
    } finally {
      wait(false);
    }
  }
  return (
    <details className="outcome-proof">
      <summary>
        <ShieldCheck />
        {l("근거와 대조하기", "Check evidence")}
      </summary>
      <div className="outcome-stack">
        <small>
          {l(
            "직접 선택한 텍스트만 이 화면에서 비교해요. 원문은 저장하거나 AI에 보내지 않아요.",
            "Compare selected text locally. No source text is stored or sent to AI.",
          )}
        </small>
        <input
          hidden
          ref={file}
          type="file"
          accept=".txt,.csv,.md,.json,.log"
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          disabled={reading || blocked}
          type="button"
          className="sf-soft"
          onClick={() => (desktop ? void choose() : file.current?.click())}
        >
          <FolderOpen />
          {l("결과 파일 선택", "Select result file")}
        </button>
        {error && (
          <small className="sf-danger" role="alert">
            {l(
              "읽을 수 있는 텍스트 파일을 선택하거나 내용을 붙여 넣으세요.",
              "Select a readable text file or paste an excerpt.",
            )}
          </small>
        )}
        <label>
          {label || l("검사할 내용", "Text to check")}
          <textarea
            rows={3}
            value={example}
            disabled={reading}
            onChange={(e) => {
              set(e.target.value);
              name("");
            }}
          />
        </label>
        <div className="outcome-match">
          <select
            aria-label={l("조건", "Match type")}
            value={exclude ? "no" : "yes"}
            onChange={(e) => negate(e.target.value === "no")}
          >
            <option value="yes">{l("포함", "Contains")}</option>
            <option value="no">{l("제외", "Excludes")}</option>
          </select>
          <input
            aria-label={l("찾을 문구", "Phrase")}
            placeholder={l("찾을 문구", "Exact phrase")}
            value={test}
            onChange={(e) => change(e.target.value)}
          />
        </div>
        <output data-match={outcome}>
          {outcome === "unknown"
            ? l("판정 전 · 내용과 문구가 필요합니다", "Unverified · enter text and a phrase")
            : outcome === "match"
              ? l(
                  "문구 조건 충족 · 최종 판단은 직접 해 주세요",
                  "Phrase matches · review before confirming",
                )
              : l("문구 조건 불충족", "Phrase condition failed")}
        </output>
      </div>
    </details>
  );
}

function Guideline({
  row,
  l,
  hub,
  manage,
  learn,
}: Pick<Props, "l" | "hub" | "manage" | "learn"> & { row: Outcome }) {
  const choices = hub.state.profiles.filter(
    (p) =>
      p.provider !== "orca" && !p.botManaged && p.project && !hub.state.managerHold && !hub.error,
  );
  // A similarly named folder or a lone local reviewer is not proof of scope.
  const [id, pick] = useState("");
  const [rule, write] = useState(""),
    [scope, setScope] = useState(""),
    [except, setExcept] = useState(""),
    [replaces, replace] = useState("");
  const [busy, wait] = useState(false),
    [error, fail] = useState(false);
  const p = choices.find((p) => p.id === id);
  const existing = p && rulesOf(p).find((r) => r.id === replaces);
  const text = [
    rule.trim(),
    scope.trim() && l("적용 범위 · ", "Applies to · ") + scope.trim(),
    except.trim() && l("예외 · ", "Except · ") + except.trim(),
  ]
    .filter(Boolean)
    .join("\n");
  async function save(profile: Profile) {
    if (busy || !rule.trim() || text.length > 400 || (replaces && !existing)) return;
    wait(true);
    fail(false);
    const response = await hub.dispatch({
      op: "record",
      kind: "candidate",
      id: profile.id,
      text,
      source: row.key,
      ...(existing ? { replaces: existing.id, replaceText: existing.text } : {}),
    });
    wait(false);
    if (!response.ok || !response.reviewRecord) {
      fail(true);
      return;
    }
    manage({ id: profile.id, record: response.reviewRecord, tab: "review" });
  }
  return (
    <div className="outcome-stack">
      <div className="outcome-receipt">
        <CheckCheck />
        <div>
          <strong>{l("결과를 확인했어요", "Result reviewed")}</strong>
          <p>
            {l(
              "이 일에만 적용했습니다. 다음 세션에 남길 판단만 따로 검토하세요.",
              "This applies once. Review any guideline separately before sharing it.",
            )}
          </p>
        </div>
      </div>
      {choices.length > 0 && row.item.space === "work" && (
        <details className="outcome-proof">
          <summary>
            <NotebookPen />
            {l("프로젝트 기준으로 남기기", "Keep a project guideline")}
          </summary>
          <div className="outcome-stack">
            <label>
              {l("적용할 프로젝트", "Project")}
              <select
                value={id}
                onChange={(e) => {
                  pick(e.target.value);
                  replace("");
                }}
              >
                <option value="">{l("직접 선택", "Choose a project")}</option>
                {choices.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.project} · {x.name}
                  </option>
                ))}
              </select>
            </label>
            {p && (
              <>
                {rulesOf(p).length > 0 && (
                  <label>
                    {l("기존 기준과 대조", "Compare existing guidelines")}
                    <select value={replaces} onChange={(e) => replace(e.target.value)}>
                      <option value="">{l("새 기준으로 검토", "Review as new")}</option>
                      {rulesOf(p).map((r) => (
                        <option key={r.id} value={r.id}>
                          {l("교체 · ", "Replace · ")}
                          {r.text}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {existing && <p>{existing.text}</p>}
                <label>
                  {l("판단 기준", "Guideline")}
                  <textarea
                    rows={2}
                    value={rule}
                    onChange={(e) => write(e.target.value)}
                    maxLength={400}
                  />
                </label>
                <div className="outcome-match">
                  <label>
                    {l("적용 범위", "Scope")}
                    <input
                      value={scope}
                      onChange={(e) => setScope(e.target.value)}
                      placeholder={l("외부 공유본", "Shared copies")}
                    />
                  </label>
                  <label>
                    {l("예외", "Exception")}
                    <input
                      value={except}
                      onChange={(e) => setExcept(e.target.value)}
                      placeholder={l("내부 원본", "Internal originals")}
                    />
                  </label>
                </div>
                <small>
                  {text.length} / 400 ·{" "}
                  {l("승인 전에는 전달되지 않아요.", "Nothing shared before approval.")}
                </small>
                <button
                  className="sf-solid"
                  disabled={busy || !rule.trim() || text.length > 400 || (!!replaces && !existing)}
                  onClick={() => void save(p)}
                >
                  {l("기준 검토하기", "Review guideline")} <ArrowRight />
                </button>
              </>
            )}
            {error && (
              <p role="alert">
                {l(
                  "기준이나 연결이 바뀌었습니다. 다시 확인하세요.",
                  "Guidelines or connection changed. Review again.",
                )}
              </p>
            )}
          </div>
        </details>
      )}
      {learn && row.item.space === "work" && (
        <button className="sf-soft" onClick={() => learn(row.item)}>
          <NotebookPen />
          {l("기억에 배운 점 저장", "Save a lesson in Memory")}
        </button>
      )}
    </div>
  );
}

function ReviewDetail({ row, ...p }: Props & { row: Outcome }) {
  const { l, hub, save, open, handoff, manage, readOnly, busy } = p;
  const [mode, setMode] = useState<"review" | "handoff" | "later">("review");
  const [decision, decide] = useState(""),
    [remaining, setRemaining] = useState(""),
    [condition, setCondition] = useState("");
  const [copy, copied] = useState("");
  const item = row.item;
  const connected = hub.state.profiles.flatMap((profile) =>
    profile.botManaged || profile.provider === "orca"
      ? []
      : rulesOf(profile)
          .filter(
            (r) => r.sessions.includes(item.id.replace(":", "/")) || r.origins.includes(row.key),
          )
          .map((r) => ({ profile, r })),
  );
  const payload = [
    [l("결정", "Decision"), decision],
    [l("남은 일", "Next step"), remaining],
    [l("확인 조건", "Check"), condition],
  ]
    .filter((pair) => pair[1]?.trim())
    .map((pair) => pair[0] + " · " + pair[1]?.trim())
    .join("\n");
  const locked = readOnly || busy || row.offline;
  return (
    <article className="outcome-detail" key={row.key}>
      <div className="outcome-heading">
        <small>
          {item.live?.project || item.agents[0] || (row.answer ? "Orca" : l("직접 추가", "Manual"))}{" "}
          · {caption(row, l)}
        </small>
        <button onClick={() => open(item.id)} className="sf-soft">
          <Link2 />
          {l("업무 열기", "Open task")}
        </button>
      </div>
      <h2>{item.title}</h2>
      <div className="outcome-path" aria-label={l("업무 경과", "Task history")}>
        <span>
          <MessageSquareReply />
          {row.answer
            ? l("답변", "Reply") + " " + updatedTime(row.answer.at, p.now)
            : l("시작", "Start") + " " + updatedTime(item.start, p.now)}
        </span>
        <ArrowRight />
        <span className={row.state === "attention" ? "issue" : ""}>
          <GitBranch />
          {item.stage === "done"
            ? l("원본 종료", "Source ended")
            : item.stage === "reply"
              ? l("질문 열림", "Open question")
              : item.stage === "issue"
                ? l("중단", "Stopped")
                : item.stage === "waiting"
                  ? l("대기", "Waiting")
                  : l("진행 중", "In progress")}
        </span>
        <ArrowRight />
        <span className="outcome-end">
          {row.state === "checked" ? <CheckCheck /> : <Clock3 />}
          {row.state === "checked"
            ? l("확인 완료", "Reviewed")
            : row.state === "later"
              ? l("나중에", "Later")
              : l("확인 전", "Not reviewed")}
        </span>
      </div>
      {row.answer && (
        <details className="outcome-log">
          <summary>{l("접수 기록", "Receipt details")}</summary>
          <p>
            {l("Orca", "Orca")} ·{" "}
            {
              {
                accepted: l("접수", "Accepted"),
                responded: l("봇 응답", "Agent responded"),
                processingFailed: l("처리 실패", "Failed"),
                processingUnknown: l("결과 미확인", "Outcome unknown"),
                uncertain: l("접수 미확인", "Delivery unconfirmed"),
              }[row.answer.delivery]
            }
          </p>
          {row.answer.threadResult && (
            <p>
              Slack ·{" "}
              {
                {
                  posted: l("원문에 게시됨", "Posted"),
                  requested: l("게시 요청", "Requested"),
                  queued: l("발송 대기", "Queued"),
                  uncertain: l("게시 확인 불가", "Unconfirmed"),
                  posting: l("게시 중", "Posting"),
                  awaitingDM: l("DM 원문 대기", "Awaiting original DM"),
                }[row.answer.threadResult]
              }
            </p>
          )}
        </details>
      )}
      <div className="outcome-compare">
        <section>
          <small>
            {item.task?.answer
              ? l("내 답변", "My reply")
              : l("원래 요청과 조건", "Request or criterion")}
          </small>
          <p>
            {row.original ||
              l("원문은 연결된 업무에서 확인하세요.", "See the original task for context.")}
          </p>
        </section>
        <ArrowRight />
        <section data-state={row.state}>
          <small>
            {row.related
              ? l("관련 업무의 최신 상태", "Latest task status")
              : l("최근 결과", "Latest result")}
          </small>
          <p>{row.headline}</p>
          {row.evidence
            .filter((s) => s !== row.headline)
            .map((e, i) => (
              <p key={i}>{e}</p>
            ))}
        </section>
      </div>
      {connected.map(({ profile, r }) => (
        <button
          key={r.id}
          className="outcome-rule"
          onClick={() => manage({ id: profile.id, record: r.id, tab: "review" })}
        >
          <NotebookPen />
          <span>
            {r.text}
            <small>
              {r.sessions.includes(item.id.replace(":", "/"))
                ? l("이 세션에 전달됨", "Delivered to this session")
                : l("연결된 기준", "Related guideline")}{" "}
              ·{" "}
              {r.usedAt
                ? l("사용 확인 기록 있음", "Use recorded")
                : l("반영 미확인", "Use unconfirmed")}
            </small>
          </span>
          <ArrowRight />
        </button>
      ))}
      {mode === "review" && row.state !== "checked" && (
        <Evidence result={row.evidence.join("\n")} l={l} blocked={row.offline} />
      )}
      {row.state === "checked" ? (
        <>
          {!readOnly && <Guideline {...p} row={row} />}
          <button disabled={locked} onClick={() => save(row, "open")}>
            <RotateCcw />
            {l("확인 취소", "Undo review")}
          </button>
        </>
      ) : mode === "later" ? (
        <div className="outcome-defer">
          <Clock3 />
          <h3>{l("언제 다시 볼까요?", "Review again when?")}</h3>
          {[1, 4, 24].map((h) => (
            <button
              key={h}
              className="sf-soft"
              disabled={locked}
              onClick={() => save(row, "later", Date.now() + h * 3600000)}
            >
              {h}
              {l("시간 후", "h later")}
            </button>
          ))}
          <button onClick={() => setMode("review")}>{l("취소", "Cancel")}</button>
        </div>
      ) : mode === "handoff" ? (
        <div className="outcome-stack outcome-envelope">
          <h3>
            <Send />
            {l("수정 요청 검토", "Review follow-up")}
          </h3>
          <label>
            {l("결정", "Decision")}
            <input value={decision} onChange={(e) => decide(e.target.value)} />
          </label>
          <label>
            {l("남은 일", "Next step")}
            <textarea rows={2} value={remaining} onChange={(e) => setRemaining(e.target.value)} />
          </label>
          <label>
            {l("확인 조건", "Check")}
            <input value={condition} onChange={(e) => setCondition(e.target.value)} />
          </label>
          <div className="outcome-note">
            {payload || l("위에 적은 내용만 포함됩니다.", "Only your note is included.")}
          </div>
          <div className="sf-actions">
            {desktop && item.space === "work" && hub.state.profiles.length > 0 && (
              <button
                className="sf-solid"
                disabled={!payload || locked}
                onClick={() => handoff(item, payload)}
              >
                {l("받는 세션 선택", "Choose destination")}
                <ArrowRight />
              </button>
            )}
            <button
              className="sf-soft"
              disabled={!payload || locked}
              onClick={async () => {
                try {
                  if (desktop) {
                    if (!(await request<boolean>("copyReply", { text: payload }))) throw Error();
                  } else await navigator.clipboard.writeText(payload);
                  copied(l("복사했어요. 아직 전송되지 않았습니다.", "Copied. Nothing sent."));
                } catch {
                  copied(l("복사하지 못했어요.", "Copy unavailable."));
                }
              }}
            >
              {l("메모만 복사", "Copy only")}
            </button>
            <button onClick={() => setMode("review")}>{l("취소", "Cancel")}</button>
          </div>
          {copy && <output>{copy}</output>}
        </div>
      ) : row.state === "later" ? (
        <div className="outcome-defer">
          <Clock3 />
          <b>{new Date(row.mark!.until!).toLocaleString()}</b>
          <button disabled={locked} className="sf-soft" onClick={() => save(row, "open")}>
            {l("지금 확인", "Review now")}
          </button>
        </div>
      ) : (
        <div className="sf-actions outcome-buttons">
          {item.stage === "reply" ? (
            <button className="sf-solid" onClick={() => open(item.id)}>
              {l("열린 질문 보기", "View open question")}
              <ArrowRight />
            </button>
          ) : (
            <button
              className="sf-solid"
              disabled={locked || row.state === "working"}
              onClick={() => save(row, "checked")}
            >
              <Check />
              {l("결과 확인 완료", "Mark reviewed")}
            </button>
          )}
          {item.stage !== "reply" && (
            <button className="sf-soft" disabled={locked} onClick={() => setMode("handoff")}>
              <Send />
              {l("이어서 요청", "Follow up")}
            </button>
          )}
          <button disabled={locked} onClick={() => setMode("later")}>
            <Clock3 />
            {l("나중에", "Later")}
          </button>
        </div>
      )}
    </article>
  );
}
export function OutcomeDesk(p: Props) {
  const { l, rows, current, select, back } = p;
  const groups = [
    {
      label: l("확인 전", "To review"),
      items: rows.filter((r) => r.state !== "checked" && r.state !== "later"),
    },
    { label: l("나중에", "Later"), items: rows.filter((r) => r.state === "later") },
    { label: l("확인 완료", "Reviewed"), items: rows.filter((r) => r.state === "checked") },
  ];
  const row = current ? rows.find((r) => r.key === current) : groups.flatMap((g) => g.items)[0];
  return (
    <div className="outcome-desk">
      <aside>
        <div className="outcome-heading">
          <button onClick={back}>
            <ArrowLeft />
            {l("보드", "Board")}
          </button>
          <h2>{l("결과 확인", "Results")}</h2>
        </div>
        {groups.map((g) => (
          <section key={g.label}>
            <h3>
              {g.label}
              <span>{g.items.length}</span>
            </h3>
            {g.items.map((r) => (
              <Card key={r.key} row={r} l={l} select={select} chosen={row === r} />
            ))}
          </section>
        ))}
      </aside>
      {row ? (
        <ReviewDetail
          {...p}
          row={row}
          key={
            row.key +
            "|" +
            (row.state === "checked" || row.state === "later" ? row.state : "active")
          }
        />
      ) : (
        <div className="outcome-blank">
          <Inbox />
          <h2>{l("표시할 결과가 없어요", "No matching results")}</h2>
          <p>
            {l(
              "보드의 업무 상세에서 ‘결과 추적’을 선택하세요. 연결이 끊긴 출처는 다시 연결한 뒤 확인하세요.",
              "Track a result from a task on the board. Reconnect unavailable sources to check again.",
            )}
          </p>
          <button className="sf-soft" onClick={back}>
            {l("업무로 돌아가기", "Back to tasks")}
          </button>
        </div>
      )}
    </div>
  );
}
