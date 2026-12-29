import { useCallback, useEffect, useRef, useState } from "react";

import { blank, type Book, type Stage } from "./model";
import { inspectLibrary, restoreLibrary, type LibraryReport, type RecoveryCopy } from "./store";
import "./recovery.css";

// Enough to check a library by eye without drawing thousands of rows.
const shown = 200;

function useSystemNight() {
  const [night, set] = useState(
    () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false,
  );
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const changed = () => set(media.matches);
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, []);
  return night;
}

// Shown instead of the board when the saved records did not open. It reads
// and previews only; nothing is written before the owner confirms a restore.
export function LibraryRecovery({
  en,
  onBrowse,
}: {
  en: boolean;
  onBrowse: (safeBook: Book) => void;
}) {
  const l = (ko: string, english: string) => (en ? english : ko);
  // undefined while checking, null when the check itself failed.
  const [report, setReport] = useState<LibraryReport | null>();
  const [picked, pick] = useState(0);
  const [confirming, confirm] = useState(false);
  const [busy, wait] = useState(false);
  const [note, tell] = useState<"stale" | "failed" | null>(null);
  // Returns the keyboard to the restore button after a cancel.
  const [back, setBack] = useState(false);
  const systemNight = useSystemNight();
  const live = useRef(true);
  const check = useCallback(async () => {
    try {
      const next = await inspectLibrary(en ? "en" : "ko");
      if (!live.current) return;
      setReport(next);
      pick(0);
      confirm(false);
    } catch {
      if (live.current) setReport(null);
    }
  }, [en]);
  useEffect(() => {
    live.current = true;
    void check();
    return () => {
      live.current = false;
    };
  }, [check]);

  // The saved theme when it can be read, otherwise the system one.
  const theme = report?.safe.theme ?? "system";
  const night = theme === "system" ? systemNight : theme === "dark";
  const copy = report?.copies[picked];
  const first = report?.copies[0];
  const left = first?.kind === "current" ? first.unreadable.length : 0;
  const date = (ms: number) =>
    new Intl.DateTimeFormat(en ? "en" : "ko", { dateStyle: "medium", timeStyle: "short" }).format(
      ms,
    );
  const tasks = (n: number) => l("기록 " + n + "건", n + (n === 1 ? " task" : " tasks"));
  const stage: Record<Stage, string> = {
    running: l("진행 중", "In progress"),
    reply: l("내 차례", "Your turn"),
    done: l("완료", "Done"),
    waiting: l("대기 중", "Waiting"),
    issue: l("확인 필요", "Check status"),
  };
  const name = (c: RecoveryCopy) =>
    c.kind === "current"
      ? l("지금 읽을 수 있는 기록", "Readable tasks from the current file")
      : c.kind === "previous"
        ? l("직전 저장 사본", "Previous saved copy")
        : l("빈 기록으로 새로 시작", "Start with no tasks");
  const about = (c: RecoveryCopy) =>
    c.kind === "current"
      ? l(
          "가장 최근 상태에서 읽을 수 없는 항목만 뺍니다.",
          "The latest state, without what can’t be read.",
        )
      : c.kind === "previous"
        ? l(
            "마지막 저장 바로 전의 기록입니다. 마지막 변경은 들어 있지 않습니다.",
            "The state before your last save. Your last change isn’t included.",
          )
        : l(
            "읽을 수 있는 기록을 찾지 못했습니다. 원본은 따로 보존합니다.",
            "No readable tasks were found. The original is kept.",
          );
  const facts = (c: RecoveryCopy) =>
    [
      tasks(c.book.tasks.length),
      c.unreadable.length
        ? l(
            "읽을 수 없는 " + c.unreadable.length + "건 제외",
            c.unreadable.length + " unreadable left out",
          )
        : "",
      c.savedAt ? l(date(c.savedAt) + " 보관", "kept " + date(c.savedAt)) : "",
    ]
      .filter(Boolean)
      .join(" · ");

  async function restore() {
    if (!report || !copy || busy) return;
    wait(true);
    tell(null);
    try {
      const result = await restoreLibrary(report, copy);
      if (result === "restored") {
        location.reload();
        return;
      }
      if (result === "stale") await check();
      if (live.current) tell(result === "stale" ? "stale" : "failed");
    } catch {
      if (live.current) tell("failed");
    }
    if (!live.current) return;
    wait(false);
    confirm(false);
  }

  const total = first?.kind === "current" ? first.book.tasks.length + left : 0;
  const title =
    report === undefined
      ? l("저장한 기록을 확인하고 있습니다", "Checking your saved tasks")
      : report === null
        ? l("기록 상태를 확인하지 못했습니다", "Couldn’t check your saved tasks")
        : report.state === "ok"
          ? l("수동 기록은 정상입니다", "Your saved tasks are fine")
          : report.state === "lost"
            ? l("수동 기록이 사라졌습니다", "Your saved tasks are missing")
            : left
              ? l(
                  "수동 기록 " + total + "건 중 " + left + "건을 읽을 수 없습니다",
                  left + " of " + total + " saved tasks can’t be read",
                )
              : first?.kind === "current"
                ? l("수동 기록의 설정 일부를 읽을 수 없습니다", "Some saved settings can’t be read")
                : l("저장한 수동 기록을 읽을 수 없습니다", "Your saved tasks can’t be read");
  const lead =
    report === undefined
      ? ""
      : report === null
        ? l(
            "기존 기록은 바꾸지 않았습니다. 저장 공간과 접근 권한을 확인한 뒤 다시 확인하세요.",
            "Your records are unchanged. Check free space and file access, then check again.",
          )
        : report.state === "ok"
          ? l(
              "일시적인 오류였을 수 있습니다. 보드를 다시 열어 보세요.",
              "This may have been a temporary error. Open the board again.",
            )
          : report.state === "lost"
            ? l(
                "직전 저장 사본이 남아 있습니다. 복원을 확인하기 전에는 아무것도 바뀌지 않습니다.",
                "The previous saved copy is still here. Nothing changes until you confirm a restore.",
              )
            : l(
                "원본은 그대로 있습니다. 복원을 확인하기 전에는 아무것도 바뀌지 않고, 복원할 때도 원본은 따로 보존합니다.",
                "The original is untouched. Nothing changes until you confirm a restore, and the original is kept even then.",
              );
  const listed = copy
    ? copy.book.tasks
        .filter((t) => copy.book.personal || t.space === "work")
        .sort((a, b) => b.updated - a.updated)
    : [];
  const hidden = copy ? copy.book.tasks.length - listed.length : 0;
  const browse = l("읽기 전용으로 계속 보기", "Keep viewing read-only");
  const recovering = !!report && report.state !== "ok";

  return (
    <main className={"sf sf-recovery" + (night ? " night" : "")} lang={en ? "en" : "ko"}>
      <section
        className="sf-recovery-card"
        aria-labelledby="sf-recovery-title"
        aria-busy={report === undefined || busy}
      >
        <p className="sf-recovery-kicker">{l("기록 복구", "Record recovery")}</p>
        <h2 id="sf-recovery-title">{title}</h2>
        {lead && <p className="sf-recovery-lead">{lead}</p>}
        {recovering && report && (
          <fieldset className="sf-recovery-copies" disabled={busy || confirming}>
            <legend>
              {report.copies.length > 1
                ? l(
                    "복원할 사본 " + report.copies.length + "개",
                    report.copies.length + " copies to restore",
                  )
                : l("복원할 사본", "Copy to restore")}
            </legend>
            {report.copies.map((c, i) => (
              <label key={c.kind}>
                <input
                  type="radio"
                  name="sf-recovery-copy"
                  checked={i === picked}
                  onChange={() => pick(i)}
                />
                <span>
                  <b>{name(c)}</b>
                  <small>{facts(c)}</small>
                  <small>{about(c)}</small>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {recovering && copy && (
          <div className="sf-recovery-preview">
            <h3>{l("미리 보기 · ", "Preview · ") + tasks(copy.book.tasks.length)}</h3>
            {listed.length > 0 && (
              <ul>
                {listed.slice(0, shown).map((t, i) => (
                  <li key={t.id + ":" + i}>
                    <b>{t.title || l("제목 없음", "Untitled")}</b>
                    <small>
                      {[
                        stage[t.stage],
                        t.space === "work" ? l("업무", "Work") : l("개인", "Personal"),
                        date(t.updated),
                      ].join(" · ")}
                    </small>
                  </li>
                ))}
              </ul>
            )}
            {listed.length > shown && (
              <p>
                {l(
                  "외 " + (listed.length - shown) + "건이 더 있습니다.",
                  listed.length - shown + " more not shown.",
                )}
              </p>
            )}
            {hidden > 0 && (
              <p>
                {l(
                  "개인 기록 " + hidden + "건은 개인 공간 숨김 설정에 따라 제목을 가렸습니다.",
                  hidden + " personal tasks are included, with titles hidden by your setting.",
                )}
              </p>
            )}
            {copy.book.tasks.length === 0 && (
              <p>{l("이 사본에는 기록이 없습니다.", "This copy has no tasks.")}</p>
            )}
            {copy.unreadable.length > 0 && (
              <>
                <h3>
                  {l(
                    "제외되는 항목 " + copy.unreadable.length + "건",
                    copy.unreadable.length + " left out",
                  )}
                </h3>
                <ul className="sf-recovery-left">
                  {copy.unreadable.slice(0, shown).map((u) => (
                    <li key={u.index}>
                      {u.title && (copy.book.personal || !u.personal)
                        ? u.title
                        : l(
                            u.index + 1 + "번째 기록 · 제목을 표시할 수 없음",
                            "Record " + (u.index + 1) + " · title can’t be shown",
                          )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {copy.reset.length > 0 && (
              <p>
                {l(
                  "읽을 수 없는 설정 " + copy.reset.length + "개는 기본값으로 돌아갑니다.",
                  copy.reset.length + " unreadable settings return to their defaults.",
                )}
              </p>
            )}
          </div>
        )}
        {/* One scroll for the page: the choice stays in reach below a long preview. */}
        <div className="sf-recovery-bar">
          {note && (
            <p className="sf-recovery-note" role="alert">
              {note === "stale"
                ? l(
                    "그사이 기록이 바뀌어 다시 확인했습니다. 내역을 확인한 뒤 다시 선택하세요.",
                    "Your saved tasks changed meanwhile, so they were checked again. Review the preview and choose again.",
                  )
                : l(
                    "복원하지 못했습니다. 원본과 사본은 그대로입니다. 저장 공간과 접근 권한을 확인하세요.",
                    "Couldn’t restore. The original and the copies are unchanged. Check free space and file access.",
                  )}
            </p>
          )}
          {recovering && report && copy && confirming && (
            <div className="sf-recovery-confirm">
              <p>
                {copy.kind === "empty"
                  ? l(
                      "지금 있는 원본을 따로 보존한 뒤, 빈 기록으로 시작합니다.",
                      "The current original will be kept, then you start with no tasks.",
                    )
                  : report.original === null && report.state === "lost"
                    ? l(
                        "선택한 " + tasks(copy.book.tasks.length) + "을 수동 기록으로 되돌립니다.",
                        "The selected " +
                          tasks(copy.book.tasks.length) +
                          " will become your saved tasks.",
                      )
                    : l(
                        "지금 있는 원본을 따로 보존한 뒤, 선택한 " +
                          tasks(copy.book.tasks.length) +
                          "으로 바꿉니다.",
                        "The current original will be kept, then replaced by the selected " +
                          tasks(copy.book.tasks.length) +
                          ".",
                      )}
              </p>
              <div className="sf-recovery-actions">
                <button className="sf-solid" disabled={busy} onClick={() => void restore()}>
                  {busy ? l("복원하는 중…", "Restoring…") : l("복원 확인", "Confirm restore")}
                </button>
                <button
                  className="sf-soft"
                  disabled={busy}
                  autoFocus
                  onClick={() => {
                    setBack(true);
                    confirm(false);
                  }}
                >
                  {l("취소", "Cancel")}
                </button>
              </div>
            </div>
          )}
          {recovering && report && !confirming && (
            <div className="sf-recovery-actions">
              <button
                className="sf-solid"
                disabled={!copy}
                autoFocus={back}
                onClick={() => confirm(true)}
              >
                {copy?.kind === "empty"
                  ? l("빈 기록으로 시작", "Start with no tasks")
                  : l("이 사본으로 복원", "Restore this copy")}
              </button>
              <button className="sf-soft" onClick={() => onBrowse(report.safe)}>
                {browse}
              </button>
            </div>
          )}
          {report?.state === "ok" && (
            <div className="sf-recovery-actions">
              <button className="sf-solid" onClick={() => location.reload()}>
                {l("다시 열기", "Open again")}
              </button>
              <button className="sf-soft" onClick={() => onBrowse(report.safe)}>
                {browse}
              </button>
            </div>
          )}
          {report === null && (
            <div className="sf-recovery-actions">
              <button className="sf-solid" onClick={() => void check()}>
                {l("다시 확인", "Check again")}
              </button>
              <button
                className="sf-soft"
                onClick={() => onBrowse({ ...blank(), language: en ? "en" : "ko" })}
              >
                {browse}
              </button>
            </div>
          )}
        </div>
        {report !== undefined && (
          <div className="sf-recovery-foot">
            <p>
              {l(
                "읽기 전용에서는 읽을 수 있는 기록만 보이고, 수동 기록을 추가하거나 고칠 수 없습니다.",
                "Read-only shows the readable tasks only. You can’t add or edit saved tasks there.",
              )}
            </p>
            <p>
              {l(
                "이 화면의 기록은 이 기기 안에서만 읽으며 어디에도 보내지 않습니다.",
                "These tasks are read on this device only and are sent nowhere.",
              )}
            </p>
            {!!report?.kept && (
              <p>
                {l(
                  "이전 복원에서 보존한 원본 " + report.kept + "개가 그대로 남아 있습니다.",
                  report.kept + " originals kept by earlier restores are still here.",
                )}
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
