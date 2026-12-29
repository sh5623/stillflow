import { useEffect, useRef, useState } from "react";
import { X, Smartphone, ArrowRight, Check, BookOpen, CircleMinus, Mail } from "lucide-react";
import type { Localize } from "./Forms";
import { Thread } from "./Thread";

// A self-contained rehearsal. Example answers never enter the library, agent or reply queue.
export function Example({ l, close }: { l: Localize; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [first, choose] = useState<boolean>();
  const [approved, decide] = useState<boolean>();
  const pending = first === undefined;
  const complete = approved !== undefined;
  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);
  const original = l("봄 특별전 초대 · 4월 12일", "Spring show · April 12");
  const title = first ? l("4월 12일 · 봄 특별전 초대", "April 12 · Spring show") : original;
  const rule = first
    ? l("초대장 제목은 날짜로 시작한다.", "Start invitation subjects with the date.")
    : l(
        "초대장을 보내기 전에 휴대폰에서 제목을 확인한다.",
        "Preview the subject on a phone before sending.",
      );
  return (
    <dialog ref={dialog} className="sf-example" aria-labelledby="sf-example-title" onCancel={close}>
      <div className="sf-panelhead">
        <b>{l("예시 체험", "Example")} · Gallery</b>
        <button type="button" aria-label={l("닫기", "Close")} onClick={close}>
          <X />
        </button>
      </div>
      <div className="sf-example-content" aria-live="polite">
        <ol className="demo-phases">
          {[l("질문", "Question"), l("이번 결정", "Decision"), l("다음 세션", "Next session")].map(
            (name, i) => (
              <li
                key={name}
                aria-current={(pending ? 0 : complete ? 2 : 1) === i ? "step" : undefined}
              >
                {i + 1} · {name}
              </li>
            ),
          )}
        </ol>
        <strong>
          {pending
            ? l("Codex · 내 차례", "Codex · Your turn")
            : complete
              ? l("Claude Code · 다음 세션", "Claude Code · Next session")
              : l("이번 답변 · ", "This reply · ") + title}
        </strong>
        <h2 id="sf-example-title">
          {pending
            ? l(
                "휴대폰에서 날짜가 잘려요. 제목을 바꿀까요?",
                "The date is cut off on phones. Change the subject?",
              )
            : !complete
              ? l("다음 전시에도 이 기준을 쓸까요?", "Keep this guideline for future shows?")
              : approved
                ? l(
                    "승인한 기준을 새 세션에 전달해요.",
                    "The new session receives the approved guideline.",
                  )
                : l("이번 초대장에만 반영했어요.", "This decision stays with this invitation.")}
        </h2>
        {pending ? (
          <div className="demo-inbox">
            <div className="demo-preview">
              <Smartphone />
              <small>{l("휴대폰 미리보기", "Phone preview")}</small>
              <div>
                <Mail />
                <b>{l("갤러리", "Gallery")}</b>
                <span>{l("오전 9:10", "9:10 AM")}</span>
              </div>
              <strong>{original}</strong>
            </div>
            <div className="demo-question">
              <Thread stage="reply" />
              <small>
                {l("날짜가 보이도록 순서를 바꿀 수 있어요.", "Move the date to keep it visible.")}
              </small>
            </div>
          </div>
        ) : complete ? (
          <div className="demo-transition">
            <div>
              <Check />
              <small>{l("이번 초대장", "This invitation")}</small>
              <b>{title}</b>
            </div>
            <div className={approved ? "demo-kept" : "demo-skipped"}>
              {approved ? <BookOpen /> : <CircleMinus />}
              <small>
                {approved
                  ? l("갤러리 · 승인 기준", "Gallery · Approved guideline")
                  : l("이번만 · 저장 안 함", "Just once · Not saved")}
              </small>
              <p>
                {approved
                  ? rule
                  : l(
                      "다음 작업에는 이 결정이 전달되지 않습니다.",
                      "This choice won’t carry into future work.",
                    )}
              </p>
            </div>
            <div>
              <Mail />
              <small>
                {approved
                  ? l("활용 예시 · 다음 초대장", "Example result · Next invitation")
                  : l("다음 초대장", "Next invitation")}
              </small>
              <b>
                {approved
                  ? first
                    ? l("5월 18일 · 사진전 초대", "May 18 · Photo exhibition")
                    : l(
                        "발송 전 휴대폰에서 제목 확인",
                        "Check the subject on a phone before sending",
                      )
                  : l("이전 판단 없이 시작", "Start without a saved preference")}
              </b>
            </div>
          </div>
        ) : (
          <div className="demo-decision">
            <div className="demo-compare">
              {first && (
                <>
                  <div>
                    <small>{l("처음 받은 제목", "Original")}</small>
                    <b>{original}</b>
                    <small>
                      {l("휴대폰에서는 날짜가 잘려요.", "The date gets cut off on phones.")}
                    </small>
                  </div>
                  <ArrowRight />
                </>
              )}
              <div>
                <small>
                  {first
                    ? l("내가 고른 제목", "Selected")
                    : l("처음 받은 제목 유지", "Original · Unchanged")}
                </small>
                <b>{title}</b>
                {first && <small>{l("날짜가 먼저 보여요.", "The date appears first.")}</small>}
              </div>
            </div>
            <p>
              <BookOpen />
              {rule}
            </p>
          </div>
        )}
        <div className="ag-actions">
          {pending ? (
            <>
              <button className="sf-solid" onClick={() => choose(true)}>
                {l("날짜를 앞으로", "Date first")}
              </button>
              <button className="sf-soft" onClick={() => choose(false)}>
                {l("기존 제목 유지", "Keep the subject")}
              </button>
            </>
          ) : !complete ? (
            <>
              <button className="sf-solid" onClick={() => decide(true)}>
                {l("프로젝트 기준으로 저장", "Save as guideline")}
              </button>
              <button className="sf-soft" onClick={() => decide(false)}>
                {l("이번만", "Just once")}
              </button>
            </>
          ) : (
            <>
              <button className="sf-solid" onClick={close}>
                {l("체험 마치기", "Finish example")}
              </button>
              <button
                onClick={() => {
                  choose(undefined);
                  decide(undefined);
                }}
              >
                {l("다시 보기", "Try again")}
              </button>
            </>
          )}
        </div>
        <small>
          {pending
            ? l(
                "실제 답변은 원래 Codex 대화에서 보냅니다.",
                "Real replies go through the original Codex conversation.",
              )
            : l(
                "같은 폴더에 두 도구를 연결한 예시입니다.",
                "This example uses two tools linked to one folder.",
              )}{" "}
          {l("전송·저장·AI 호출은 없습니다.", "Nothing is sent, saved or run.")}
        </small>
      </div>
    </dialog>
  );
}
