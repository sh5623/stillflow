import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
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
  const title = first
    ? l("4월 12일 · 봄 특별전 초대", "April 12 · Spring show")
    : l("봄 특별전 초대 · 4월 12일", "Spring show · April 12");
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
        <div className="sf-example-thread">
          <Thread minutes={60} stage={pending ? "reply" : "running"} />
        </div>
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
        <p>
          {pending
            ? title
            : approved === false
              ? l(
                  "다음 작업에는 이 결정이 전달되지 않습니다.",
                  "This choice won’t carry into future work.",
                )
              : rule}
        </p>
        {approved && (
          <b>
            {l("활용 예시 · ", "Example result · ")}
            {first
              ? l("5월 18일 · 사진전 초대", "May 18 · Photo exhibition")
              : l(
                  "발송 전 확인 목록에 휴대폰 미리보기 추가",
                  "Mobile preview added to the pre-send checklist",
                )}
          </b>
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
