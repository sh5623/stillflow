import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  BookText,
  Boxes,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  FileText,
  FolderOpen,
  GitBranch,
  Inbox,
  Layers2,
  Lightbulb,
  Map,
  MessagesSquare,
  Repeat2,
  Search,
  X,
} from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { desktop, request } from "@/desktop/bridge";
import type { Entry } from "@/lib/api/generated/Entry";
import type { Localize } from "./Forms";
import { NewNote, ReviewNote, owned, type Learn } from "./Learning";
import { Document } from "./Document";
import { entryTitle, pathOf, shelfOf, shelves, type Knowledge, type Shelf } from "./knowledge";

const sections = {
  guide: [BookOpen, "시작 안내", "Start here"],
  areas: [Map, "업무 지도", "Areas"],
  loops: [Repeat2, "업무 절차", "Workflows"],
  judgment: [ClipboardCheck, "판단 기준", "Guidelines"],
  lessons: [Lightbulb, "교훈", "Lessons"],
  inbox: [Inbox, "검토 전 후보", "Candidates"],
  evals: [BookText, "평가", "Evaluations"],
  decisions: [MessagesSquare, "인터뷰·결정", "Decisions"],
  jobs: [Layers2, "업무", "Tasks"],
  workers: [GitBranch, "위임", "Assignments"],
  reference: [FileText, "참고 문서", "Reference"],
  kit: [Boxes, "템플릿", "Templates"],
} as const;
const headings: Partial<Record<Shelf, [string, string]>> = {
  guide: ["업무 지식", "Knowledge"],
  inbox: ["학습", "Learning"],
  decisions: ["활동 기록", "Records"],
  reference: ["별도 자료", "Resources"],
};
const sectionTitle = (group: Shelf, l: Localize) => l(sections[group][1], sections[group][2]);
export function recordLabel(e: Entry, l: Localize) {
  if (e.kind === "decision" && e.status === "applied") return l("지난 결정", "Past decision");
  return sectionTitle(shelfOf(e), l);
}
function stateLabel(e: Entry, l: Localize) {
  const states: Record<string, [string, string]> = {
    completed: ["완료", "Done"],
    done: ["완료", "Done"],
    closed: ["종료", "Closed"],
    in_progress: ["진행 중", "In progress"],
    working: ["진행 중", "Working"],
    running: ["진행 중", "Running"],
    waiting: ["대기", "Waiting"],
    planned: ["예정", "Planned"],
    canceled: ["취소", "Canceled"],
    stopped: ["중단", "Stopped"],
    failed: ["실패", "Failed"],
    missing: ["기록 없음", "Missing"],
    asked: ["답변 대기", "Awaiting reply"],
    blocking: ["답변 필요", "Needs reply"],
    needs_you: ["내 차례", "Your turn"],
    answered: ["답변 완료", "Answered"],
    applied: ["반영됨", "Applied"],
    skipped: ["건너뜀", "Skipped"],
    open: ["질문 준비 중", "Open"],
  };
  const pair = Object.hasOwn(states, e.status) ? states[e.status] : undefined;
  return pair ? l(...pair) : e.status;
}
function when(ms: number | null, en: boolean) {
  return ms === null
    ? ""
    : new Date(ms).toLocaleDateString(en ? "en-GB" : "ko-KR", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
}
function summary(e: Entry, l: Localize) {
  const path = pathOf(e);
  if (e.id.startsWith("rule:")) return e.info[0] ?? "";
  if (path) return path;
  return [e.kind === "job" ? "#" + e.id.slice(4) : "", stateLabel(e, l)]
    .filter(Boolean)
    .join(" · ");
}

type LinksProps = {
  entry: Entry;
  index: Knowledge;
  open: (e: Entry) => void;
  l: Localize;
  en: boolean;
  project?: string | undefined;
};
const order: Shelf[] = [
  "jobs",
  "workers",
  "decisions",
  "inbox",
  "judgment",
  "lessons",
  "loops",
  "areas",
  "evals",
  "guide",
  "reference",
  "kit",
];

export function Connections({ entry, index, open, l, en, project }: LinksProps) {
  const linked = index.related(entry.id);
  const map = project && index.areas.get(project);
  if (map && !linked.some((e) => e.id === map.id)) linked.push(map);
  if (!linked.length) return null;
  return (
    <div className="kb-links">
      {order.map((group) => {
        const matches = linked.filter((e) => shelfOf(e) === group);
        if (!matches.length) return null;
        const Icon = sections[group][0];
        return (
          <section key={group}>
            <h4>
              <Icon size={15} />
              {sectionTitle(group, l)}
              <span>{matches.length}</span>
            </h4>
            {matches.map((e) => (
              <button type="button" key={e.id} onClick={() => open(e)}>
                <span>
                  <b>{entryTitle(e)}</b>
                  <small>
                    {[
                      pathOf(e)
                        ? group === "inbox"
                          ? l("검토 전", "Pending review")
                          : pathOf(e)
                        : summary(e, l),
                      when(e.at, en),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function Interview({
  entry: e,
  l,
  showGuidance = true,
}: {
  entry: Entry;
  l: Localize;
  showGuidance?: boolean;
}) {
  const q = e.question ?? e.info.find((t) => !t.startsWith("답변 · ") && !t.startsWith("출처 · "));
  const answer = e.answer ?? e.info.find((t) => t.startsWith("답변 · "))?.slice(5);
  const source = e.info.find((t) => t.startsWith("출처 · "))?.slice(5);
  return (
    <section className="kb-interview">
      {source && (
        <small className="kb-note">
          {l("출처", "Source")} · {source}
        </small>
      )}
      {q && q !== e.title && (
        <div>
          <h4>{l("질문", "Question")}</h4>
          <p>{q}</p>
        </div>
      )}
      {e.context && (
        <div>
          <h4>{l("배경", "Context")}</h4>
          <p>{e.context}</p>
        </div>
      )}
      {!!e.options?.length && (
        <div>
          <h4>{l("선택지", "Choices")}</h4>
          <ul>
            {e.options.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {e.recommended && (
        <div>
          <h4>{l("agent 추천안", "agent suggestion")}</h4>
          <p>{e.recommended}</p>
        </div>
      )}
      {answer ? (
        <div className="kb-answer">
          <h4>{l("내 답변", "Your answer")}</h4>
          <p>{answer}</p>
        </div>
      ) : (
        (e.status === "applied" || e.status === "answered") && (
          <small className="kb-note">
            {l("답변 원문이 기록되지 않았습니다.", "No answer text was recorded.")}
          </small>
        )
      )}
      {showGuidance && ["blocking", "asked"].includes(e.status) && (
        <p className="kb-call">
          {l(
            "질문을 받은 대화에서 답해주세요. 다음 동기화 때 답변이 표시됩니다.",
            "Reply in the original conversation. The next sync will show the recorded answer.",
          )}
        </p>
      )}
      {e.status === "open" && (
        <small className="kb-note">
          {l("agent가 아직 보내지 않은 질문입니다.", "The agent has not sent this question yet.")}
        </small>
      )}
      {e.status === "answered" && (
        <small className="kb-note">
          {l(
            "답변이 기록됐습니다. 기준 반영을 기다립니다.",
            "Answer recorded. Waiting for the guideline update.",
          )}
        </small>
      )}
      {e.appliedTo && (
        <div>
          <h4>{l("기록된 반영처", "Recorded destination")}</h4>
          <p>{e.appliedTo}</p>
        </div>
      )}
    </section>
  );
}

function StartGuide({ l, connect }: { l: Localize; connect?: (() => void) | undefined }) {
  return (
    <article className="kb-article kb-start">
      <div className="kb-meta">
        <span>{l("시작 안내", "Getting started")}</span>
      </div>
      <h2>{l("다음 업무에 필요한 지식", "Knowledge for your next task")}</h2>
      <p>
        {l(
          "승인한 프로젝트 기준은 ‘판단 기준’에서 확인하세요. 기존 지식 폴더를 연결하면 공통 문서는 원래 위치에서 읽습니다. 아래 분류는 폴더를 쓸 때만 필요합니다.",
          "Find approved project rules under Guidelines. Link an existing knowledge folder to read shared documents in place. The sections below are for Markdown collections.",
        )}
      </p>
      <dl>
        {(["areas", "loops", "judgment", "lessons", "inbox", "evals"] as Shelf[]).map((group) => (
          <Fragment key={group}>
            <dt>{group}/</dt>
            <dd>{sectionTitle(group, l)}</dd>
          </Fragment>
        ))}
      </dl>
      <h3>{l("질문은 언제 오나요?", "When will questions appear?")}</h3>
      <p>
        {l(
          "인터뷰가 설정된 agent를 연결하면 판단이 필요한 질문과 지난 답변을 볼 수 있습니다. 새 로컬 agent의 제안도 ‘내 차례 → 나중에 검토’에서 검토할 수 있습니다.",
          "Connect an agent with an interview queue to see questions and previous answers. You can also review proposals from local agents under Your turn → Review later.",
        )}
      </p>
      {connect && (
        <button onClick={connect} className="sf-solid">
          <FolderOpen />
          {l("출처 설정", "Set up sources")}
        </button>
      )}
    </article>
  );
}

function RecordDetail({
  entry: e,
  index,
  open,
  l,
  en,
  project,
  manage,
}: LinksProps & { manage?: (() => void) | undefined }) {
  const [raw, setRaw] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const trace = index.traces.get(e.id);
  const path = pathOf(e);
  const candidate = e.kind === "inbox",
    decision = e.kind === "decision",
    job = e.kind === "job";
  const links = index.related(e.id);
  const hasPage = links.some((x) => x.kind === "page");
  const hasOrigin = links.some((x) => x.kind === "job" || x.kind === "worker");
  const fields = [
    [l("요청", "Request"), trace?.request],
    [l("완료 기준", "Completion criteria"), trace?.goal],
  ];
  return (
    <article className="kb-article">
      <div className="kb-meta">
        <span>{recordLabel(e, l)}</span>
        {job && <b>#{e.id.slice(4)}</b>}
        {!path && (
          <span>{e.id.startsWith("rule:") ? l("승인됨", "Approved") : stateLabel(e, l)}</span>
        )}
        <time>{when(e.at, en)}</time>
        {e.verifiedAt != null && (
          <span>
            {l("확인일", "Verified")} {when(e.verifiedAt, en)}
          </span>
        )}
      </div>
      <h2>{entryTitle(e)}</h2>
      {e.id.startsWith("rule:") && (
        <p className="kb-call">
          {l(
            manage
              ? "이 프로젝트에서 승인한 기준입니다. 연결한 도구의 전달 기록을 확인할 수 있어요."
              : "프로젝트에서 승인한 기준입니다. 담당자와 전달 상태를 확인하세요.",
            manage
              ? "An approved project guideline. Check delivery to connected tools below."
              : "An approved project guideline. Check the manager and delivery status.",
          )}
          {manage && (
            <button className="sf-soft" onClick={manage}>
              {l("전달 확인 · 수정 · 철회", "Check delivery, edit or revoke")}
              <ArrowRight />
            </button>
          )}
        </p>
      )}
      {path && (
        <div className="kb-path">
          <span>{path}</span>
          {desktop && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await request("reveal", { id: e.id });
                  setUnavailable(false);
                } catch {
                  setUnavailable(true);
                }
              }}
            >
              <FolderOpen size={14} />
              {l("Finder에서 보기", "Show in Finder")}
            </button>
          )}
          {e.body != null && (
            <button type="button" aria-pressed={raw} onClick={() => setRaw(!raw)}>
              {raw ? l("읽기", "Read") : l("마크다운", "Markdown")}
            </button>
          )}
        </div>
      )}
      {unavailable && (
        <small className="kb-note" role="alert">
          {l(
            "원본 위치를 확인할 수 없어요. 새로고침 후 다시 시도하세요.",
            "Source unavailable. Refresh and try again.",
          )}
        </small>
      )}
      {candidate && (
        <p className="kb-call">
          {l(
            "아직 검토 중인 메모입니다. 원본에서 정리되면 여기서도 사라집니다.",
            "A note awaiting review. It disappears here when removed at the source.",
          )}
        </p>
      )}
      {shelfOf(e) === "kit" && (
        <p className="kb-call">
          {l(
            "참고용 템플릿입니다. 현재 업무에는 적용되지 않습니다.",
            "Reference template. It does not govern current work.",
          )}
        </p>
      )}
      {fields.map(
        ([name, value]) =>
          value && (
            <div key={name} className="kb-field">
              <h4>{name}</h4>
              <p>{value}</p>
            </div>
          ),
      )}
      {job && e.context && (
        <div className="kb-field">
          <h4>{l("agent 요약", "Agent summary")}</h4>
          <p>{e.context}</p>
        </div>
      )}
      {job && e.question && (
        <div className="kb-field">
          <h4>{l("질문 원문", "Original question")}</h4>
          <p>{e.question}</p>
        </div>
      )}
      {decision ? (
        <Interview entry={e} l={l} />
      ) : (
        e.info
          .filter((line, i) => line && !(i === 0 && path))
          .map((line, i) => (
            <p key={i} className="kb-text">
              {line}
            </p>
          ))
      )}
      {decision && e.status === "applied" && !hasPage && (
        <small className="kb-note">
          {l("현재 폴더의 문서 연결 없음", "No matching document in this folder")}
        </small>
      )}
      {(candidate || decision) && !hasOrigin && (
        <small className="kb-note">{l("연결된 업무 없음", "No linked task")}</small>
      )}
      {e.slackUrls
        ?.filter((u) => /^https:\/\/[\w-]+\.slack\.com\/(?:archives|client)\//.test(u))
        .map((u, i) => (
          <a key={u} href={u} rel="noopener noreferrer" target="_blank" className="sf-soft">
            {l("Slack에서 열기", "Open in Slack")} {i + 1}
            <ArrowUpRight size={14} />
          </a>
        ))}
      {e.body ? (
        <>
          {!path && <h3>{job ? l("마무리 기록", "Closing note") : l("작업 보고", "Report")}</h3>}
          {raw ? (
            <pre className="kb-raw">{e.body}</pre>
          ) : (
            <Document text={e.body} entry={e} index={index} open={open} />
          )}
        </>
      ) : (
        path && (
          <p className="kb-note">
            {e.body === ""
              ? l("빈 문서입니다.", "Empty document.")
              : l("본문을 불러올 수 없어요.", "Document content is unavailable.")}
          </p>
        )
      )}
      <Connections {...{ entry: e, index, open, en, l, project }} />
    </article>
  );
}

type Page = { shelf: Shelf | "search"; id: string; term: string };
export type ReaderStart = { id?: string; term?: string; shelf?: Shelf };
type Props = {
  manageRule?: (record: string) => (() => void) | undefined;
  index: Knowledge;
  start: ReaderStart;
  en: boolean;
  l: Localize;
  exit: () => void;
  connect?: (() => void) | undefined;
  loading: boolean;
  learn?: Learn | undefined;
  projectFor: (id: string) => string | undefined;
};

export function KnowledgeView({
  manageRule,
  index,
  start,
  en,
  l,
  exit,
  connect,
  loading,
  projectFor,
  learn,
}: Props) {
  const first = start.id ? index.byId.get(start.id) : undefined;
  const [page, setPage] = useState<Page>({
    shelf: start.term ? "search" : first ? shelfOf(first) : (start.shelf ?? "guide"),
    id: start.id ?? "",
    term: start.term ?? "",
  });
  const [stack, setStack] = useState<Page[]>([]);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { shelf, term } = page;
  const counts = (s: Shelf) => index.groups.get(s)!.length;
  const target = shelf;
  const starter = !counts("guide") && target === "guide" && !page.id && !loading;
  const matches =
    target === "search"
      ? shelves.flatMap((s) => index.groups.get(s)!).filter((e) => index.matches(e.id, term))
      : index.groups.get(target)!;
  const results =
    target === "decisions"
      ? [...matches].sort(
          (a, b) => Number(b.status === "answered") - Number(a.status === "answered"),
        )
      : matches;
  const selected = page.id ? results.find((e) => e.id === page.id) : results[0];
  const active = selected?.id ?? "";
  const [compactDetail, setDetail] = useState(!!start.id);
  function visit(next: Page, remember = true) {
    if (remember) setStack((old) => [...old.slice(-39), { ...page, shelf: target, id: active }]);
    setPage(next);
    if (list.current) list.current.scrollTop = 0;
  }
  function follow(e: Entry) {
    visit({ id: e.id, shelf: shelfOf(e), term: "" });
    setDetail(true);
  }
  function back() {
    if (stack.length) {
      setPage(stack[stack.length - 1]!);
      setStack(stack.slice(0, -1));
    } else exit();
  }
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector(".sf-learn[open]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        back();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setDetail(false);
        search.current?.focus();
        search.current?.select();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [active]);
  return (
    <main
      className={"kb" + (compactDetail ? " kb-detail-open" : "")}
      aria-label={l("기억", "Memory")}
    >
      <nav className="kb-nav" aria-label={l("분류", "Sections")}>
        <div className="kb-top">
          <BookOpen size={20} />
          <b>{l("기억", "Memory")}</b>
        </div>
        {learn && <NewNote learn={learn} l={l} />}
        <div className="kb-nav-scroll">
          {shelves.map((group) => {
            const heading = headings[group],
              Icon = sections[group][0];
            if (group === "decisions" && !counts("decisions")) return null;
            if (
              (group === "kit" || group === "reference") &&
              !counts(group) &&
              !counts("kit") &&
              !counts("reference")
            )
              return null;
            const title = group === "jobs" && !counts("decisions") ? headings.decisions : heading;
            return (
              <Fragment key={group}>
                {title && <h3>{l(...title)}</h3>}
                <button
                  aria-pressed={target === group}
                  onClick={() => {
                    visit({ id: "", shelf: group, term: "" }, false);
                    setStack([]);
                    setDetail(false);
                  }}
                >
                  <Icon />
                  <span>{sectionTitle(group, l)}</span>
                  {group !== "guide" && <small>{counts(group)}</small>}
                </button>
              </Fragment>
            );
          })}
        </div>
        {connect && (
          <button className="kb-connect" onClick={connect}>
            <FolderOpen />
            {l("출처 설정", "Sources")}
          </button>
        )}
      </nav>
      <div className="kb-list">
        <div className="kb-top">
          <label>
            <Search size={16} />
            <input
              ref={search}
              type="search"
              placeholder={l("본문과 기록 검색", "Search all records")}
              aria-label={l("기억 전체 검색", "Search memory")}
              value={term}
              onChange={(e) => {
                const value = e.target.value;
                visit({ id: "", shelf: value.trim() ? "search" : "guide", term: value }, false);
                setStack([]);
              }}
            />
          </label>
        </div>
        <div className="kb-list-title">
          {target === "search" ? l("검색 결과", "Results") : sectionTitle(target, l)}
          {!starter && <span>{results.length}</span>}
        </div>
        <div ref={list} className="kb-list-scroll">
          {results.map((e) => (
            <button
              key={e.id}
              type="button"
              aria-current={active === e.id}
              onClick={() => {
                setPage({ ...page, shelf: target, id: e.id });
                setDetail(true);
              }}
            >
              <small>
                {target === "search" ? sectionTitle(shelfOf(e), l) + " · " : ""}
                {when(e.at, en)}
              </small>
              <b>{entryTitle(e)}</b>
              <span>{summary(e, l)}</span>
            </button>
          ))}
          {starter && (
            <button aria-current="true" onClick={() => setDetail(true)}>
              <b>{l("지식 폴더 시작하기", "Set up a folder")}</b>
              <span>{l("문서와 agent 연결", "Documents and agent setup")}</span>
            </button>
          )}
          {!results.length && !starter && (
            <p className="kb-note">
              {loading
                ? l("불러오는 중…", "Loading…")
                : l("표시할 기록이 없어요.", "No records to show.")}
            </p>
          )}
        </div>
      </div>
      <div className="kb-reader">
        <div className="kb-top">
          <button className="kb-return" onClick={() => setDetail(false)}>
            <ArrowLeft />
            {l("목록", "List")}
          </button>
          {stack.length > 0 && (
            <button onClick={back}>
              <ArrowLeft />
              {l("이전 기록", "Back")}
            </button>
          )}
          <div className="kb-readonly">
            <Clock3 size={14} />
            {selected && learn && owned(selected)
              ? l("내 기억", "My knowledge")
              : l("읽기 전용", "Read only")}
          </div>
          <button className="kb-exit" onClick={exit} aria-label={l("기억 닫기", "Close memory")}>
            <X />
          </button>
        </div>
        <div className="kb-reading" key={active}>
          {learn && selected && <ReviewNote entry={selected} learn={learn} l={l} />}
          {starter ? (
            <StartGuide l={l} connect={connect} />
          ) : selected ? (
            <RecordDetail
              manage={
                selected.id.startsWith("rule:") ? manageRule?.(selected.id.slice(5)) : undefined
              }
              entry={selected}
              index={index}
              open={follow}
              en={en}
              l={l}
              project={projectFor(selected.id)}
            />
          ) : (
            <div className="kb-blank">
              <BookOpen size={31} />
              <h3>
                {loading
                  ? l("기록을 불러오고 있어요", "Loading records")
                  : page.id
                    ? l("원본에서 기록이 바뀌었습니다", "Record changed at source")
                    : term
                      ? l("검색 결과가 없어요", "No results")
                      : l("이 분류에 기록이 없습니다", "No records in this section")}
              </h3>
              {page.id && (
                <button className="sf-soft" onClick={() => setPage({ ...page, id: "" })}>
                  {l("목록으로", "Show list")}
                </button>
              )}
              {!page.id && !term && connect && (
                <button className="sf-soft" onClick={connect}>
                  {l("연결 설정 열기", "Review sources")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
