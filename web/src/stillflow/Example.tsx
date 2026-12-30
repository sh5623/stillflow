import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  CircleMinus,
  CirclePause,
  Send,
  SquareTerminal,
  X,
} from "lucide-react";
import type { Localize } from "./Forms";
import { Thread } from "./Thread";

// The first screen and the walkthrough share one synthetic scene.
export function Sessions({ l }: { l: Localize }) {
  const rows = [
    ["web-checkout", "Claude Code", "running", l("작업 중", "Working")],
    ["orders-api", "Codex CLI", "reply", l("내 차례", "Your turn")],
    ["docs-site", "Claude Code", "done", l("응답 종료", "Turn ended")],
  ] as const;
  return (
    <ul className="demo-sessions" aria-label={l("예시 세션 세 개", "Three sample sessions")}>
      {rows.map(([project, tool, stage, state]) => (
        <li key={project} className={stage === "reply" ? "demo-turn" : undefined}>
          <Thread stage={stage} />
          <b>{project}</b>
          <span>{tool}</span>
          <small>{state}</small>
        </li>
      ))}
    </ul>
  );
}
// Stands in for the user's own terminal. Stillflow never types into the real one.
function Terminal({ children }: { children: ReactNode }) {
  return (
    <div className="demo-terminal">
      <small>
        <SquareTerminal />
        codex · orders-api
      </small>
      {children}
    </div>
  );
}
type Choice = "reuse" | "reject";
type Use = "used" | "revoked";

// A self-contained rehearsal. Example answers never enter the library, agent or reply queue.
export function Example({ l, close }: { l: Localize; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, visit] = useState(false);
  const [choice, choose] = useState<Choice>();
  const [proof, showProof] = useState(false);
  const [shared, connect] = useState(false);
  const [reviewed, review] = useState(false);
  const [approved, decide] = useState<boolean>();
  const [use, mark] = useState<Use>();
  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);
  const phase = !opened ? 0 : !choice ? 1 : !reviewed ? 2 : 3;
  const settled = approved === false || use !== undefined;
  const reuse = choice === "reuse";
  const picked = reuse
    ? l("기존 주문 반환", "Return the existing order")
    : l("409로 거절", "Reject with 409");
  const rule = reuse
    ? l(
        "키와 내용이 같은 주문 재시도는 기존 주문을 반환한다.",
        "Retries with the same key and payload return the existing order.",
      )
    : l(
        "키와 내용이 같은 주문 재시도는 409로 거절한다.",
        "Retries with the same key and payload are rejected with 409.",
      );
  const restart = () => {
    visit(false);
    choose(undefined);
    showProof(false);
    connect(false);
    review(false);
    decide(undefined);
    mark(undefined);
  };
  const [kicker, heading, note] = ((): [string, string, string] => {
    if (phase === 0)
      return [
        l("세션 3개 · 내 차례 1", "3 sessions · 1 needs you"),
        l("orders-api에서만 나를 기다려요.", "Only orders-api is waiting on you."),
        l("Stillflow는 답을 대신 입력하지 않습니다.", "Stillflow never types the reply for you."),
      ];
    if (phase === 1)
      return [
        l("Codex CLI · 원래 창", "Codex CLI · Original window"),
        l("원래 터미널에서 직접 고르세요.", "Choose in the original terminal."),
        l(
          "실제로는 쓰던 터미널 창이 앞으로 옵니다.",
          "In the app, your own terminal window comes to the front.",
        ),
      ];
    if (phase === 2)
      return [
        l("내 차례 0 · 결과 확인 1", "Your turn 0 · Results 1"),
        l(
          "응답이 끝났어요. 원래 창에서 결과를 확인하세요.",
          "Turn ended. Check the original window.",
        ),
        l(
          "이 줄은 응답이 끝났다는 것만 알려 줍니다. 테스트 출력은 원래 창에 있습니다.",
          "This row only tells you the turn ended. The test output stays in the original window.",
        ),
      ];
    if (approved === undefined)
      return [
        l("결과 확인함 · ", "Reviewed · ") + picked,
        l("다음에도 참고할 결정인가요?", "Keep this decision for later?"),
        l(
          "로컬 저장만으로는 다음 세션에 전달되지 않아요.",
          "Local decisions are not automatically shared.",
        ),
      ];
    if (!approved)
      return [
        l("이번만 · 저장 안 함", "Just once · Not saved"),
        l("이번 작업에만 반영했어요.", "This decision stays with this task."),
        l(
          "저장하지 않아도 이번 작업의 결과는 그대로입니다.",
          "Skipping keeps this task’s result as it is.",
        ),
      ];
    if (!shared)
      return [
        l("orders-api · 이 Mac에 저장됨", "orders-api · Saved locally"),
        l("이 결정은 이 Mac에만 남아 있어요.", "This decision stays on your Mac."),
        l(
          "저장에는 AI 호출이나 훅이 필요 없어요. 새 세션 전달은 별도로 연결합니다.",
          "No AI call or hook is needed to save. Sharing with new sessions is a separate choice.",
        ),
      ];
    const scope = l(
      "같은 폴더에 두 도구를 연결한 예시입니다. 다른 워크트리와 하위 폴더에는 전달되지 않습니다.",
      "This example links two tools to one folder. Other worktrees and subfolders are not covered.",
    );
    if (use === "used")
      return [
        l("사용 확인함", "Use confirmed"),
        l(
          "새 세션의 결과를 본 뒤 직접 사용으로 표시했어요.",
          "You confirmed use after checking the new session’s result.",
        ),
        scope,
      ];
    if (use === "revoked")
      return [
        l("기준 철회", "Guideline revoked"),
        l(
          "이후 세션에 이 기준을 전달하지 않아요.",
          "This guideline won’t be shared with future sessions.",
        ),
        scope,
      ];
    return [
      l("Claude Code · 새 세션", "Claude Code · New session"),
      l(
        "기준을 전달했어요. 따랐는지는 아직 몰라요.",
        "The guideline was delivered. Whether it was followed is still unknown.",
      ),
      l(
        "전달 기록만으로는 모델이 기준을 따랐는지 알 수 없습니다. 새 세션의 결과를 본 뒤 고르세요.",
        "A delivery record cannot show that the model followed it. Check the new session’s result, then choose.",
      ),
    ];
  })();
  return (
    <dialog ref={dialog} className="sf-example" aria-labelledby="sf-example-title" onCancel={close}>
      <div className="sf-panelhead">
        <b>{l("예시 체험", "Example")} · orders-api</b>
        <button type="button" aria-label={l("닫기", "Close")} onClick={close}>
          <X />
        </button>
      </div>
      <div className="sf-example-content" aria-live="polite">
        <ol className="demo-phases">
          {[
            l("내 차례", "Your turn"),
            l("원래 창", "Original window"),
            l("결과 확인", "Results"),
            l("다음 세션", "Next session"),
          ].map((name, i) => (
            <li key={name} aria-current={phase === i ? "step" : undefined}>
              {i + 1} · {name}
            </li>
          ))}
        </ol>
        <strong>{kicker}</strong>
        <h2 id="sf-example-title">{heading}</h2>
        {phase === 0 ? (
          <>
            <Sessions l={l} />
            <div className="demo-ask">
              <small>{l("Codex CLI의 질문", "Question from Codex CLI")}</small>
              <b>
                {l(
                  "같은 키와 내용으로 주문을 다시 요청하면 기존 주문을 돌려줄까요, 409로 거절할까요?",
                  "A retry reuses the same order key. Return the existing order, or reject with 409?",
                )}
              </b>
            </div>
          </>
        ) : phase === 1 ? (
          <Terminal>
            <code>
              {l(
                "? 같은 Idempotency-Key로 POST /orders가 다시 오면",
                "? POST /orders arrives again with the same Idempotency-Key",
              )}
            </code>
            <button type="button" onClick={() => choose("reuse")}>
              1. {l("기존 주문 반환", "Return the existing order")}
              <span>200 ord_1042</span>
            </button>
            <button type="button" onClick={() => choose("reject")}>
              2. {l("409로 거절", "Reject with 409")}
              <span>409 Conflict</span>
            </button>
          </Terminal>
        ) : phase === 2 ? (
          <>
            <div className="demo-receipt">
              <Thread stage="done" />
              <b>orders-api</b>
              <span>Codex CLI</span>
              <small>
                {l("창 열기 10:02 · 응답 종료 10:04", "Opened 10:02 · Turn ended 10:04")}
              </small>
            </div>
            {proof && (
              <Terminal>
                <code>$ pnpm test orders.retry</code>
                <code>POST /orders key=7f3a → 201 ord_1042</code>
                <code>POST /orders key=7f3a → {reuse ? "200 ord_1042" : "409 Conflict"}</code>
                <code className="demo-pass">
                  ✓ {l("요청 2번 · 주문 1건", "2 requests · 1 order")}
                </code>
              </Terminal>
            )}
          </>
        ) : approved === undefined ? (
          <p className="demo-rule">
            <BookOpen />
            <span>
              <b>{rule}</b>
              <small>
                {l(
                  "범위 · orders-api 폴더에서 여는 새 세션",
                  "Scope · New sessions opened in the orders-api folder",
                )}
              </small>
            </span>
          </p>
        ) : approved && !shared ? (
          <p className="demo-rule">
            <BookOpen />
            <span>
              <b>{rule}</b>
              <small>{l("로컬 기준 · 자동 전달 꺼짐", "Local guideline · Sharing off")}</small>
            </span>
          </p>
        ) : (
          <div className="demo-transition">
            <div>
              <Check />
              <small>{l("이번 작업 · 결과 확인함", "This task · Reviewed")}</small>
              <b>{picked}</b>
            </div>
            <div className={approved && use !== "revoked" ? "demo-kept" : "demo-skipped"}>
              {approved ? <BookOpen /> : <CircleMinus />}
              <small>
                {approved
                  ? l("orders-api · 승인한 기준", "orders-api · Approved guideline")
                  : l("이번만 · 저장 안 함", "Just once · Not saved")}
              </small>
              <p>
                {approved
                  ? rule
                  : l(
                      "다음 세션에는 이 결정이 전달되지 않습니다.",
                      "This choice won’t carry into future sessions.",
                    )}
              </p>
            </div>
            <div>
              {use === "revoked" ? <CirclePause /> : approved ? <Send /> : <SquareTerminal />}
              <small>{l("Claude Code · 새 세션", "Claude Code · New session")}</small>
              <b>
                {!approved
                  ? l(
                      "이전 판단 없이 시작 · 같은 질문을 다시 받을 수 있어요",
                      "Starts without it · The same question may come back",
                    )
                  : use === "used"
                    ? l("세션 1개에 전달 · 사용 확인함", "Shared with 1 session · Use confirmed")
                    : use === "revoked"
                      ? l("철회됨 · 이후 전달 중지", "Revoked · Future delivery stopped")
                      : l(
                          "세션 1개에 전달 · 사용 여부 미확인",
                          "Shared with 1 session · Use unconfirmed",
                        )}
              </b>
            </div>
          </div>
        )}
        {phase !== 1 && (
          <div className="ag-actions">
            {phase === 0 ? (
              <button className="sf-solid" onClick={() => visit(true)}>
                {l("원래 창 열기", "Open original window")}
                <ArrowUpRight />
              </button>
            ) : phase === 2 && !proof ? (
              <button className="sf-solid" onClick={() => showProof(true)}>
                {l("결과 원문 보기", "Open original result")}
                <ArrowUpRight />
              </button>
            ) : phase === 2 ? (
              <button className="sf-solid" onClick={() => review(true)}>
                {l("결과 확인 완료", "Mark reviewed")}
              </button>
            ) : approved === undefined ? (
              <>
                <button className="sf-solid" onClick={() => decide(true)}>
                  {l("로컬 기준으로 저장", "Save on this Mac")}
                </button>
                <button className="sf-soft" onClick={() => decide(false)}>
                  {l("이번만", "Just once")}
                </button>
              </>
            ) : approved && !shared ? (
              <>
                <button className="sf-solid" onClick={() => connect(true)}>
                  {l("다음 세션 전달 체험", "Try sharing with a new session")}
                </button>
                <button className="sf-soft" onClick={close}>
                  {l("체험 마치기", "Finish example")}
                </button>
              </>
            ) : !settled ? (
              <>
                <button className="sf-solid" onClick={() => mark("used")}>
                  {l("실제로 사용했어요", "Confirm use")}
                </button>
                <button className="sf-soft" onClick={() => mark("revoked")}>
                  {l("기준 철회", "Revoke guideline")}
                </button>
              </>
            ) : (
              <>
                <button className="sf-solid" onClick={close}>
                  {l("체험 마치기", "Finish example")}
                </button>
                <button onClick={restart}>{l("다시 보기", "Try again")}</button>
              </>
            )}
          </div>
        )}
        <small>
          {note}{" "}
          {l(
            "가상 사례이며 전송·저장·AI 호출은 없습니다.",
            "A fictional case. Nothing is sent, saved or run.",
          )}
        </small>
      </div>
    </dialog>
  );
}
