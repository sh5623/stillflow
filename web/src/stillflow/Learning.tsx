import { BookPlus, Check, FolderOpen, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { request } from "@/desktop/bridge";
import type { Entry } from "@/lib/api/generated/Entry";
import type { Hub } from "./continuity";
import { Picker, type Localize } from "./Forms";
import type { Task } from "./model";
import type { Knowledge } from "./knowledge";
import "./learning.css";

const categories = {
  lessons: ["교훈", "Lesson"],
  judgment: ["판단 기준", "Guideline"],
  loops: ["업무 절차", "Workflow"],
  areas: ["업무 지도", "Area"],
  evals: ["평가", "Evaluation"],
} as const;
type Category = keyof typeof categories;
export type Seed = { title: string; text: string; source: string; entry?: Entry; task?: Task };
export type Learn = (seed: Seed) => void;
type Note = { title: string; text: string; version: string; source: string };
export const owned = (entry: Entry) =>
  /^page:(inbox|areas|loops|judgment|lessons|evals)\/sf-[a-f0-9-]{36}\.md$/i.test(entry.id);
export const emptySeed = (): Seed => ({ title: "", text: "", source: "" });

// Derived from the user's own task fields. This is a prompt, never an automatic
// write. Avoid filling Questions with one-off notes or inferred chat content.
export function lessonPrompt(t: Task) {
  if (t.space !== "work" || t.stage !== "done" || t.reviewedLesson) return;
  const value = t.answer.trim() || t.note.trim();
  if (value.length < 8 || value.length > 400) return;
  if (
    !t.answer.trim() &&
    !/(다음부터|다음에도|항상|반드시|교훈|결정|재발 방지|원칙|앞으로|\b(?:always|never|next time|lesson|decision|from now on|remember)\b)/i.test(
      value,
    )
  )
    return;
  return { title: t.title.slice(0, 90), text: value, source: t.title.slice(0, 100), task: t };
}
export function reviewQueue(index: Knowledge, now: number) {
  const entries = [...index.byId.values()].filter(owned);
  const pending = entries.filter((e) => e.kind === "inbox");
  const due = entries.filter(
    (e) => e.kind === "page" && e.verifiedAt != null && now - e.verifiedAt >= 30 * 86400000,
  );
  return { pending, due };
}
export function NewNote({ learn, l }: { learn: Learn; l: Localize }) {
  return (
    <button type="button" className="sf-soft sf-learn-new" onClick={() => learn(emptySeed())}>
      <Plus />
      {l("지식 추가", "New note")}
    </button>
  );
}
export function ReviewNote({ entry, learn, l }: { entry: Entry; learn: Learn; l: Localize }) {
  if (!owned(entry)) return null;
  return (
    <button className="sf-soft sf-review-note" onClick={() => learn({ ...emptySeed(), entry })}>
      {entry.kind === "inbox" ? <BookPlus /> : <RefreshCw />}
      {entry.kind === "inbox"
        ? l("후보 검토", "Review candidate")
        : l("기억 검토 및 활용", "Review and reuse")}
    </button>
  );
}
export function LearningDialog({
  seed,
  hub,
  l,
  close,
  done,
}: {
  seed: Seed;
  hub: Hub;
  l: Localize;
  close: () => void;
  done: (id: string) => Promise<void>;
}) {
  const entry = seed.entry;
  const creating = !entry;
  const inbox = entry?.kind === "inbox";
  const [title, name] = useState(seed.title);
  const [origin, setOrigin] = useState(seed.source);
  const [text, write] = useState(seed.text);
  const [category, select] = useState<Category>(
    entry && Object.hasOwn(categories, entry.status) ? (entry.status as Category) : "lessons",
  );
  const [original, load] = useState<Note>();
  const [working, wait] = useState(false);
  const [error, fail] = useState("");
  const [message, say] = useState("");
  const [project, choose] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const locals = hub.state.profiles.filter(
    (p) => p.provider !== "orca" && !p.botManaged && p.project,
  );
  const selected = locals.find((p) => p.id === project);
  const linked = selected?.pins?.find((p) => p.id === entry?.id);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    let alive = true;
    if (entry)
      void request<Note>("memory", { op: "inspect", id: entry.id })
        .then((note) => {
          if (alive) {
            name(note.title);
            write(note.text);
            load(note);
          }
        })
        .catch(() => {
          if (alive)
            fail(l("이 문서는 앱에서 수정할 수 없습니다.", "This document cannot be edited here."));
        });
    return () => {
      alive = false;
      el.close();
    };
  }, [entry?.id]);
  const disabled = working || (!creating && !original);
  const dirty =
    original && (original.title !== title || original.text !== text || category !== entry?.status);
  async function submit(dismiss = false) {
    if (disabled) return;
    wait(true);
    fail("");
    say("");
    try {
      const result = await request<{ id: string }>(
        "memory",
        creating
          ? { op: "capture", title, text, source: origin.trim() || l("직접 작성", "Personal note") }
          : {
              op: "review",
              id: entry.id,
              version: original!.version,
              action: dismiss ? "dismiss" : category,
              title,
              text,
            },
      );
      await done(result.id);
    } catch {
      fail(
        l(
          "저장하지 못했습니다. 같은 내용이 있거나 원본이 변경되었을 수 있습니다. 입력과 폴더 권한을 확인하세요.",
          "Could not save. Check for a duplicate, a changed original, or missing folder access.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  async function link(remove: boolean) {
    if (!original || !selected || !entry || working) return;
    wait(true);
    fail("");
    say("");
    try {
      const result = await hub.dispatch({
        op: remove ? "unpin" : "pin",
        id: selected.id,
        note: entry.id,
        version: original.version,
      });
      if (!result.ok)
        fail(
          l(
            "연결하지 못했습니다. 길이, 개수와 원본 변경 여부를 확인하세요.",
            "Check the length, number of linked notes and whether the document changed.",
          ),
        );
      else
        say(
          remove
            ? l("연결을 해제했습니다.", "Project link removed.")
            : l("현재 버전을 연결했습니다.", "This revision is linked."),
        );
    } finally {
      wait(false);
    }
  }
  return (
    <dialog
      className="sf-learn"
      ref={ref}
      aria-labelledby="learn-title"
      onCancel={(ev) => {
        ev.preventDefault();
        if (!working) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          void submit();
        }}
      >
        <header>
          <h2 id="learn-title">
            {creating
              ? l("다음에도 쓸 지식", "Remember for next time")
              : inbox
                ? l("다음에도 적용할까요?", "Keep this for next time?")
                : l("기억 검토", "Review knowledge")}
          </h2>
          <button type="button" disabled={working} aria-label={l("닫기", "Close")} onClick={close}>
            <X />
          </button>
        </header>
        <p>
          {creating
            ? l(
                "다음에 같은 일을 할 때 무엇을 다시 쓰면 좋을까요? 후보는 ‘내 차례 → 나중에 검토’에 추가됩니다.",
                "What would help next time? Review the candidate under Your turn → Review later before reusing it.",
              )
            : inbox
              ? l(
                  "한 번의 승인이나 예외를 제외하고, 다른 일에도 적용할 내용만 남기세요.",
                  "Keep a reusable lesson. Leave out one-time approvals and exceptions.",
                )
              : l(
                  "바뀐 내용은 프로젝트에서 다시 연결해야 전달됩니다.",
                  "Changed notes must be linked again before they can be shared.",
                )}
        </p>
        {creating && !seed.source && (
          <label>
            {l("근거 · 선택", "Source · optional")}
            <input
              value={origin}
              maxLength={300}
              disabled={disabled}
              onChange={(e) => setOrigin(e.target.value)}
              placeholder={l("결정이나 결과를 확인한 곳", "Where did you confirm this?")}
            />
          </label>
        )}
        {(original?.source || seed.source) && (
          <small>
            {l("근거", "Source")} · {original?.source || seed.source}
          </small>
        )}
        <label>
          {l("제목", "Title")}
          <input
            required
            maxLength={200}
            value={title}
            disabled={disabled}
            onChange={(e) => name(e.target.value)}
          />
        </label>
        <label>
          {l("남길 내용", "What to remember")}
          <textarea
            required
            maxLength={20000}
            rows={4}
            disabled={disabled}
            value={text}
            onChange={(e) => write(e.target.value)}
            placeholder={l(
              "예) 배포 전에 한국어와 영어의 좁은 창 화면을 모두 확인한다.",
              "Example: Check both languages at the smallest supported window size.",
            )}
          />
        </label>
        {!creating && (
          <label>
            {l("저장할 분류", "Keep in")}
            <Picker
              value={category}
              disabled={disabled}
              onChange={(e) => select(e.target.value as Category)}
            >
              {Object.entries(categories).map(([k, pair]) => (
                <option key={k} value={k}>
                  {l(pair[0], pair[1])}
                </option>
              ))}
            </Picker>
          </label>
        )}
        <footer>
          {inbox && (
            <button
              type="button"
              className="sf-soft"
              disabled={disabled}
              onClick={() => void submit(true)}
            >
              {l("이번만 · 보관", "Archive for now")}
            </button>
          )}
          <button className="sf-solid" disabled={disabled || !title.trim() || !text.trim()}>
            <Check />
            {creating
              ? l("검토 후보로 저장", "Save for review")
              : inbox
                ? l("승인하고 저장", "Approve and save")
                : dirty
                  ? l("수정하고 재확인", "Save and verify")
                  : l("오늘 다시 확인", "Verify today")}
          </button>
        </footer>
        {entry && !inbox && original && category !== "evals" && locals.length > 0 && (
          <section>
            <strong>
              <FolderOpen />
              {l("프로젝트에 적용", "Use in a project")}
            </strong>
            <small>
              {l(
                "400자 이내, 최대 3개. 선택한 프로젝트의 초안과 허용한 시작 훅에 이 버전을 제공합니다. 외부 봇에는 전달하지 않습니다.",
                "Up to 3 notes, 400 characters each. Share this revision with project drafts and enabled startup hooks. External bots are excluded.",
              )}
            </small>
            <div>
              <Picker
                value={project}
                disabled={working}
                aria-label={l("프로젝트", "Project")}
                onChange={(e) => {
                  choose(e.target.value);
                  say("");
                }}
              >
                <option value="">{l("프로젝트 선택", "Choose project")}</option>
                {locals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project} · {p.name}
                  </option>
                ))}
              </Picker>
              {selected && !linked?.current && (
                <button
                  type="button"
                  className="sf-soft"
                  disabled={working || !!dirty || text.length > 400}
                  onClick={() => void link(false)}
                >
                  {linked ? l("다시 연결", "Relink") : l("연결", "Link")}
                </button>
              )}
              {linked && (
                <button
                  type="button"
                  className="sf-soft"
                  disabled={working}
                  onClick={() => void link(true)}
                >
                  {l("연결 해제", "Unlink")}
                </button>
              )}
            </div>
            {dirty && (
              <small>
                {l("수정한 뒤에는 먼저 저장하세요.", "Save your changes before linking.")}
              </small>
            )}
          </section>
        )}
        {error && (
          <small role="alert" className="sf-danger">
            {error}
          </small>
        )}
        {message && <small role="status">{message}</small>}
      </form>
    </dialog>
  );
}
