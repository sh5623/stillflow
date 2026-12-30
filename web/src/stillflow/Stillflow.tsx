import { AutomationResults } from "./AutomationResults";
import { LibraryRecovery } from "./LibraryRecovery";
import { useBoardOrder, updatedTime } from "./boardOrder";
import { useActivitySlots, useReturnToBoard, useActivityTimes } from "./activity";
import {
  RepeatCounts,
  clockText,
  markFor,
  readMarks,
  recurrence,
  replaceMark,
  sessionEnded,
  subjectKey,
  summarize,
  type ReviewMark,
  type Outcome,
} from "./results";
import { OutcomeDesk, RecentAnswers } from "./OutcomeDesk";
import { canFollow, useFollowTurns } from "./followTurns";

import { InterviewRound, groupInterviews } from "./InterviewRound";
import { NotificationSettings } from "./NotificationSettings";
import { DecisionContext } from "./DecisionContext";
import type { Drafts } from "./ReplyPath";
import "./decisions.css";
import {
  ArrowLeft,
  ArrowRight,
  ListChecks,
  ArrowDownWideNarrow,
  GitBranch,
  BookOpen,
  BookPlus,
  Send,
  Check,
  ChevronDown,
  ChevronUp,
  Inbox,
  ChevronRight,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { desktop, request } from "@/desktop/bridge";
import { flowKeys, useSnapshot } from "@/features/flow/api/useSnapshot";
import { useMotion } from "@/features/flow/useMotion";
import { queryClient } from "@/lib/query-client";

import { Agent } from "./Agent";
import { ReplyPath, canHandoff, SlackLinks, answerable, linkedThread, draftKey } from "./ReplyPath";
import { RecordStatusBadge } from "./DeliveryStatus";
import { providerName, sourceRecipient } from "./continuity";
import { LearningDialog, lessonPrompt, reviewQueue, emptySeed, type Seed } from "./Learning";
import { SourceBar } from "./SourceBar";
import {
  AgentMark,
  OrcaContext,
  SlackTracking,
  orcaKey,
  selectedAgent,
  useOrcaPresence,
  managerHeader,
} from "./OrcaStatus";
import moonLogo from "./assets/Grove-Night.svg?no-inline";
import logo from "./assets/Grove-Wordmark.svg?no-inline";
import { Picker, SourceForm, TaskForm, type Localize } from "./Forms";
import { usePulse, feedKeys, overlay, feedTitle } from "./live";
import {
  collect,
  localItem,
  type Book,
  type Item,
  type Space,
  type Stage,
  type Task,
} from "./model";
import { readBook, readSources, writeBook, SetupCancelled, type SourceSettings } from "./store";
import { Example } from "./Example";
import { projectStep, ProjectStep } from "./ProjectStep";
import AgentDesk from "./AgentDesk";
import { Onboarding } from "./Welcome";
import { useStudio, pendingOf, type StartAgent } from "./continuity";
import { KnotMark, Thread } from "./Thread";
import { applyAcceptance, delivered, releaseRows, replyQueue, useReplyMotion } from "./replyMotion";
import { groupReplies, indexKnowledge } from "./knowledge";
import {
  Connections,
  Interview,
  KnowledgeView,
  recordLabel,
  type ReaderStart,
} from "./KnowledgeView";
import { assignTones, singleFlow, type Tones } from "./tones";

import "./stillflow.css";
import "./knowledge.css";
import "./first-use.css";
import "./outcomes.css";

const areas = ["work", "personal"] as const;
type Pane =
  | "activity"
  | "mine"
  | "done"
  | "memory"
  | "find"
  | "settings"
  | "new"
  | "edit"
  | "sources";
function useDark() {
  const [night, set] = useState(
    () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false,
  );
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const changed = () => set(media.matches);
    media?.addEventListener("change", changed);
    return () => media?.removeEventListener("change", changed);
  }, []);
  return night;
}
function dateLabel(t: number | null, en: boolean) {
  if (t === null) return "—";
  return new Date(t).toLocaleString(en ? "en-GB" : "ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
const englishSources: Record<string, string> = {
  "본문 일부 생략": "Some content was omitted",
  "에이전트 대화": "Agent conversations",
  자동화: "Automations",
  "자동화 실행": "Automation runs",
  "이전 작업 (2,000건 초과)": "Older tasks (over 2,000)",
  "에이전트 작업·위임": "Agent tasks and assignments",
  "FE 일일 보고": "Frontend daily reports",
  "실행 장부": "Activity log",
};
export default function Stillflow() {
  const [library, setBook] = useState<Book>();
  const [firstBot, setFirstBot] = useState(false);
  const [initialDesk, begin] = useState<StartAgent | null>(null);
  const [sources, setSources] = useState<SourceSettings>();
  const [error, report] = useState(false);
  const [damaged, recover] = useState(false);
  const [browsing, browse] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.all([readBook().catch(() => null), desktop ? readSources() : undefined])
      .then(([book, connections]) => {
        if (live) {
          if (book) setBook(book);
          else recover(true);
          setSources(connections);
        }
      })
      .catch(() => {
        if (live) report(true);
      });
    return () => {
      live = false;
    };
  }, []);
  const en = library
    ? library.language === "en"
    : navigator.language.toLowerCase().startsWith("en");
  const l: Localize = (ko, english) => (en ? english : ko);
  useEffect(() => {
    document.title = "Stillflow";
    document.documentElement.lang = en ? "en" : "ko";
  }, [en]);
  if (error)
    return (
      <div className="sf sf-welcome">
        <div role="alert">
          <h2>{l("저장한 기록을 열 수 없습니다.", "Couldn’t open your saved tasks.")}</h2>
          <p>
            {l(
              "기존 파일은 변경하지 않았습니다. 저장 공간과 접근 권한을 확인하세요.",
              "Your file is unchanged. Check free space and file access.",
            )}
          </p>
          <button className="sf-solid" onClick={() => location.reload()}>
            {l("다시 시도", "Retry")}
          </button>
        </div>
      </div>
    );
  if (damaged && !browsing)
    return (
      <LibraryRecovery
        en={en}
        onBrowse={(safeBook) => {
          setBook(safeBook);
          browse(true);
        }}
      />
    );
  if (!library)
    return (
      <div className="sf sf-welcome">
        <img src={logo} width="160" alt="Stillflow" />
      </div>
    );
  const configure = async (values: SourceSettings) => {
    const applied = await request<SourceSettings | null>("configure", { values });
    if (!applied) throw new SetupCancelled();
    await queryClient.cancelQueries({ queryKey: flowKeys.snapshot() });
    queryClient.removeQueries({ queryKey: flowKeys.snapshot() });
    await queryClient.cancelQueries({ queryKey: feedKeys });
    queryClient.removeQueries({ queryKey: feedKeys });
    await queryClient.cancelQueries({ queryKey: orcaKey });
    queryClient.removeQueries({ queryKey: orcaKey });
    setSources(applied);
  };
  if (sources && !sources.configured && !damaged)
    return (
      <Onboarding
        sources={sources}
        l={l}
        language={async () => {
          const next: Book = { ...library, language: en ? "ko" : "en" };
          await writeBook(next);
          setBook(next);
        }}
        apply={async (v, agent) => {
          begin(agent);
          setFirstBot(!!v.useExisting);
          await configure(v);
        }}
      />
    );
  return (
    <Board
      readOnly={damaged}
      book={library}
      setBook={setBook}
      sources={sources}
      configure={configure}
      l={l}
      en={en}
      firstBot={firstBot}
      initialDesk={initialDesk}
    />
  );
}
function Board({
  readOnly,
  firstBot,
  initialDesk,
  book,
  setBook,
  sources,
  configure,
  l,
  en,
}: {
  readOnly: boolean;
  firstBot: boolean;
  initialDesk: StartAgent | null;
  book: Book;
  setBook: (b: Book) => void;
  sources: SourceSettings | undefined;
  configure: (s: SourceSettings) => Promise<void>;
  l: Localize;
  en: boolean;
}) {
  const hub = useStudio();
  const [example, preview] = useState(false);
  const [quick, setQuick] = useState(false);
  const [desk, openDesk] = useState<StartAgent | null>(initialDesk);
  const presence = useOrcaPresence(sources, hub.state.profiles, !!desk);
  const manager = selectedAgent(hub.state.profiles, presence.identity);
  const [reviewLink, offerReview] = useState(firstBot);
  const offerTracking =
    manager &&
    sources?.orca &&
    presence.identity.slack &&
    !hub.error &&
    !hub.state.managerHold &&
    (!presence.identity.slackTracking || presence.identity.questionPolicyUpdate);
  const { contact, issue: managerIssue } = managerHeader(hub.state, presence.identity);
  const agentLabel = contact
    ? contact.name + l(" · 기준과 전달", " · Rules & delivery")
    : l("프로젝트 담당 설정", "Project managers");
  const candidates = hub.state.profiles.flatMap((p) =>
    [
      ...pendingOf(p),
      ...p.records.filter(
        (r) =>
          !p.botManaged &&
          p.provider !== "orca" &&
          r.status === "rule" &&
          Date.now() / 1000 - (r.reviewedAt ?? r.created) >= 30 * 86400,
      ),
    ].map((r) => ({ p, r })),
  );
  const query = useSnapshot(),
    motion = useMotion(),
    systemNight = useDark();
  const { live, enabled, feeds } = usePulse(sources);
  const [includeWaiting, showWaiting] = useState(false);
  const [filter, filterBy] = useState("");
  const refresh = () => {
    if (desktop) void query.refetch();
    if (enabled) void live.refetch();
    presence.refresh();
  };
  const night = book.theme === "system" ? systemNight : book.theme === "dark";
  const [space, pickSpace] = useState<Space | "all">("all"),
    [pane, setPane] = useState<Pane>("activity");
  const [selected, select] = useState(""),
    [highlight, light] = useState(""),
    [term, search] = useState("");
  const [busy, wait] = useState(false),
    [warning, warn] = useState(false);
  const [now, tick] = useState(Date.now),
    lock = useRef(false),
    before = useRef<HTMLButtonElement | null>(null);
  const [remove, confirm] = useState(false);
  const [answer, reply] = useState("");
  const [msg, message] = useState("");
  const [reader, setReader] = useState<ReaderStart | null>(null);
  const index = useMemo(
    () => indexKnowledge(query.data, hub.state.profiles),
    [query.data, hub.state.profiles],
  );
  const managed = desktop && !hub.error && (hub.state.writable ?? !!sources?.manage);
  const [acknowledged, acknowledge] = useState(false);
  const [seed, learn] = useState<Seed | null>(null);
  const queue = useMemo(() => reviewQueue(index, now), [index, now]);
  const hints = managed ? book.tasks.flatMap((t) => lessonPrompt(t) ?? []).slice(0, 3) : [];
  const needsReview = new Set(
    hub.state.profiles.flatMap(
      (p) => p.pins?.filter((pin) => !pin.current).map((pin) => pin.id) ?? [],
    ),
  );
  const revisits = managed
    ? [...index.byId.values()]
        .filter((e) => e.kind === "page" && (needsReview.has(e.id) || queue.due.includes(e)))
        .slice(0, 3)
    : [];
  const learningCount = queue.pending.length + revisits.length + hints.length;
  const skipLesson = async (task: Task) =>
    persist({
      ...book,
      tasks: book.tasks.map((t) => (t.id === task.id ? { ...t, reviewedLesson: true } : t)),
    });
  const records = useMemo(() => collect(query.data), [query.data]);
  const { rows, unavailable } = live.data ?? {};
  const all = useMemo(
    () =>
      groupInterviews(
        groupReplies(
          [
            ...book.tasks.map(localItem),
            ...overlay(
              records,
              rows && unavailable ? { rows, unavailable } : undefined,
              live.isError,
            ),
          ],
          index,
        ),
        index.byId,
        en,
      ),
    [book.tasks, records, rows, unavailable, live.isError, index, en],
  );
  const [assigned, remember] = useState<Tones>(() => assignTones(new Map(), all));
  const tones = useMemo(() => assignTones(assigned, all), [assigned, all]);
  if (tones !== assigned) remember(tones);
  const { releases, accept } = useReplyMotion(all, motion.paused);
  const byUpdate = book.sortByUpdate === true;
  const order = useBoardOrder(all, byUpdate, now);
  // Reading a reply or reviewing completed work must not change its neighbours.
  const panelOrder = useBoardOrder(all);
  const visible = all
    .filter(
      (t) => (book.personal || t.space !== "personal") && (space === "all" || t.space === space),
    )
    .map((t) => applyAcceptance(t, releases.get(t.id)));
  const filtered = filter ? visible.filter((t) => t.live?.sources.includes(filter)) : visible;
  // Disambiguate the board and inbox only. Do not change source titles or
  // propagate an excerpt to notifications, knowledge, or a handoff.
  const sessionLabelsForDisplay = new Map<string, string>();
  const sameNames = new Map<string, Item[]>();
  for (const t of visible) {
    if (!t.live || t.stage === "done" || !/^(codex|claude|orca):/.test(t.id)) continue;
    const group = sameNames.get(t.title) ?? [];
    group.push(t);
    sameNames.set(t.title, group);
  }
  for (const [name, group] of sameNames) {
    if (group.length < 2) continue;
    group
      .sort((a, b) => a.id.localeCompare(b.id))
      .forEach((t, i) => {
        const why =
          t.live?.stale || t.live?.approval ? undefined : t.live?.questions?.[0]?.title.trim();
        sessionLabelsForDisplay.set(t.id, name + " · " + (i + 1) + (why ? " — " + why : ""));
      });
  }
  const displayTitle = (item: Item) => sessionLabelsForDisplay.get(item.id) ?? item.title;
  const active = groupReplies(
    filtered
      .filter(
        (t) =>
          t.source !== "memory" &&
          t.stage !== "done" &&
          (t.source !== "question" || t.stage === "reply"),
      )
      .sort(order.compare),
    index,
  );
  const focus = visible.find((t) => t.id === selected && (pane !== "mine" || t.stage === "reply"));
  const [resultKey, inspectResult] = useState<string | null>(null);
  const previewing =
    resultKey === null &&
    pane === "activity" &&
    !focus &&
    !desk &&
    !reader &&
    !quick &&
    !!filtered.length;
  const activity = useActivitySlots(previewing);
  const fullPanel = useRef<HTMLElement>(null);
  const scrollAt = useRef(0);
  useLayoutEffect(() => {
    if (pane === "find" && !focus && fullPanel.current)
      fullPanel.current.scrollTop = scrollAt.current;
  }, [pane, focus?.id]);
  const away = useReturnToBoard(filtered, JSON.stringify([space, filter, sources?.profile]));
  const [catchup, catchUp] = useState(false);
  const questions = groupReplies(
    visible.filter((t) => t.stage === "reply" && t.source !== "memory").sort(panelOrder.compare),
    index,
  );
  const mine = replyQueue(questions);
  const marks = readMarks(book.results);
  const follow = useFollowTurns(
    all,
    now,
    !!sources?.codex && book.followTurns !== false && !readOnly,
  );
  const outcomes = summarize(
    filtered,
    index,
    marks,
    live.data,
    now,
    l,
    live.isError,
    follow.visits,
    space !== "personal" && (!filter || filter === "codex"),
  );
  const ready = outcomes.filter((r) => r.state === "attention" || r.state === "ready");
  const showManual =
    !desktop || !enabled || book.personal || !!book.tasks.some((t) => t.space === "work");
  const step =
    sources && hub.loaded && space !== "personal" && !filter
      ? projectStep(hub, sources, l, openDesk, () => setQuick(true), marks, now)
      : undefined;
  const firstProject = step && !hub.state.profiles.length;
  const boardOnly =
    !!sources &&
    !sources.orca &&
    !sources.ledgers &&
    (!sources.folder || sources.folder === "none") &&
    !hub.state.profiles.length &&
    !hub.error &&
    !hub.state.unreadable &&
    !hub.state.managerHold;
  const byOutcome = new Map(outcomes.map((o) => [o.item.id, o]));
  const done = filtered
    .filter(
      (t) =>
        t.source !== "memory" &&
        ((byOutcome.get(t.id)?.state === "checked" && t.stage !== "reply") ||
          (t.stage === "done" && !sessionEnded(t) && !byOutcome.has(t.id))),
    )
    .sort(panelOrder.compare);
  const turns = filtered
    .filter((t) => sessionEnded(t) && byOutcome.get(t.id)?.state !== "checked")
    .sort(panelOrder.compare);
  const reviewCount = space === "personal" ? 0 : learningCount + candidates.length;
  const replies = useRef<Drafts>(new Map());
  useEffect(() => {
    const pending = new Set(
      all
        .filter((t) => t.id.startsWith("codex:") && t.stage === "reply" && !t.live?.stale)
        .map((t) => draftKey(t)),
    );
    for (const key of replies.current.keys()) {
      if (key.startsWith("codex/") && !pending.has(key)) replies.current.delete(key);
    }
  }, [all]);
  const activityTime = useActivityTimes(all);
  const byTime = [...filtered].sort((a, b) => activityTime(b) - activityTime(a));
  const list =
    pane === "mine"
      ? mine
      : pane === "done"
        ? [...done, ...turns]
        : pane === "find"
          ? (catchup ? away.changed : byTime).filter(
              (t) =>
                index.matches(t.id, term) ||
                [
                  t.title,
                  t.live?.project ?? "",
                  ...t.agents,
                  ...t.details,
                  ...(t.live?.questions ?? []).map((q) => q.title),
                ]
                  .join(" ")
                  .toLowerCase()
                  .includes(term.toLowerCase().trim()),
            )
          : byTime
              .filter((t) => t.source !== "memory" && (!!t.task || !byOutcome.has(t.id)))
              .slice(0, activity.slots);
  const primary = active.filter(
    (t) => !enabled || t.stage !== "waiting" || t.task || t.live?.stale,
  );
  const waiting = active.length - primary.length;
  const liveRows =
    includeWaiting || !primary.length
      ? active.length
        ? active
        : byUpdate
          ? (filter ? [...filtered] : [...turns, ...done]).sort(order.compare).slice(0, 4)
          : (filter ? filtered : [...turns, ...done]).slice(0, 4)
      : primary;
  const scope = JSON.stringify([
    space,
    filter,
    book.personal,
    sources?.profile,
    includeWaiting,
    byUpdate,
  ]);
  const { rows: rolling, animating } = releaseRows(liveRows, releases, scope);
  const accepted = (item: Item) => accept(item, rolling, scope);
  const vary = singleFlow(rolling);
  const pulse = live.data;
  const handled = [
    ...(pulse?.handled ?? []),
    ...(query.data?.entries ?? []).flatMap((e) =>
      e.interview?.handled && e.interview.stamp
        ? [{ id: e.id, title: e.title, stamp: e.interview.stamp, automatic: false }]
        : [],
    ),
  ];
  const broken = live.isError || !!pulse?.unavailable.length;
  const coverage = pulse?.codexCoverage;
  const partial = !!pulse?.limited;
  const codexPartial =
    coverage && (coverage.excluded || coverage.unreadable || coverage.unresolved);
  const sync = live.dataUpdatedAt || query.data?.checked;
  const stats = filtered.filter((t) => t.live && t.stage === "running").length;
  const history =
    pane === "mine" && focus
      ? replyQueue(questions, focus.id)
      : focus && rolling.some((t) => t.id === selected)
        ? rolling
        : list;
  const pos = history.findIndex((t) => t.id === selected);
  const status: Record<Stage, string> = {
    running: l("진행 중", "In progress"),
    reply: l("내 차례", "Your turn"),
    done: l("완료", "Done"),
    waiting: l("대기 중", "Waiting"),
    issue: l("확인 필요", "Check status"),
  };
  // Owner actions remain visible, but only an actual question is labelled a reply.
  const attentionLabel = (t: Item) => {
    if (t.live?.approval) return l("원래 창에서 확인", "Check original window");
    if (t.live?.slackAnswered) return l("Slack에서 답변 완료", "Answered in Slack");
    if (t.live?.delivery === "processingFailed") return l("봇 처리 실패", "Processing failed");
    if (t.live?.delivery === "processingUnknown") return l("봇 처리 확인 필요", "Check bot status");
    if (t.live?.delivery === "responded") return l("봇 응답 후 질문 열림", "Question still open");
    if (t.live?.threadResult === "posted") return l("스레드에 결과 게시됨", "Result in Slack");
    if (t.live?.delivery === "uncertain") return l("접수 확인 필요", "Check delivery");
    if (delivered(t)) return l("답변 전달됨 · 처리 대기", "Reply sent · Pending");
    if (
      t.id.startsWith("job:") &&
      (!answerable(t, index.byId.get(t.id)) ||
        (!t.live?.questions?.length && !linkedThread(t, index.byId.get(t.id))))
    )
      return l("확인 필요", "Needs attention");
    return l("내 답변 대기", "Awaiting reply");
  };
  const wakeLabel = (time: number) => {
    const when = new Date(time);
    const today = when.toDateString() === new Date(now).toDateString();
    const label = today
      ? when.toLocaleTimeString(en ? "en-GB" : "ko-KR", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      : dateLabel(time, en);
    return today
      ? l("오늘 " + label + " 재확인", "Today at " + label)
      : l(label + " 재확인", "Check " + label);
  };
  const spaceName = (s: Space) => (s === "work" ? l("업무", "Work") : l("개인", "Personal"));
  const origin = (t: Item) =>
    t.live
      ? t.live.sources.map(feedTitle).join(" · ")
      : t.source === "manual"
        ? l("직접 추가", "Manual")
        : t.source === "orca"
          ? "Orca"
          : t.source === "question"
            ? l("인터뷰", "Interview")
            : t.source === "memory"
              ? l("기억", "Memory")
              : l("내 할 일", "My tasks");
  const header: Record<Pane, string> = {
    activity: l("최근 활동", "Activity"),
    mine: l("내 차례", "Your turn"),
    done: l("완료한 일", "Completed"),
    memory: l("기억", "Memory"),
    find: l("검색", "Search"),
    settings: l("설정", "Settings"),
    new: l("할 일 직접 기록", "Record a task"),
    edit: l("수정", "Edit task"),
    sources: l("출처 설정", "Source settings"),
  };
  const hide = () => {
    select("");
    confirm(false);
    reply("");
    message("");
    light("");
  };
  const markReply = async (id: string, questionKey: string, handled: boolean) => {
    try {
      if (!(await request<boolean>("markQuestion", { id, questionKey, handled }))) throw Error();
      if (id.startsWith("decision:")) await query.refetch();
      else await live.refetch();
      hide();
      setPane("mine");
      message(
        handled
          ? l("‘답변 처리한 질문’으로 옮겼어요.", "Moved to Answered questions.")
          : l("다시 내 차례에 표시합니다.", "Restored to Your turn."),
      );
    } catch {
      message(
        l(
          "질문 상태가 바뀌었습니다. 다시 확인하세요.",
          "The question changed. Please check again.",
        ),
      );
    }
  };
  const open = (id: string) => {
    if (pane === "find" && !focus) scrollAt.current = fullPanel.current?.scrollTop ?? 0;
    inspectResult(null);
    const entry = index.byId.get(id);
    if (
      entry &&
      (entry.kind === "page" ||
        entry.kind === "inbox" ||
        (entry.kind === "decision" && entry.status === "applied"))
    ) {
      setReader({ id });
      return;
    }
    if (
      ["settings", "edit", "sources", "new"].includes(pane) ||
      (pane === "mine" && !mine.some((t) => t.id === id))
    )
      setPane("activity");
    hide();
    select(id);
    if (document.activeElement instanceof HTMLButtonElement)
      before.current = document.activeElement;
  };
  const show = (p: Pane) => {
    catchUp(false);
    scrollAt.current = 0;
    if (readOnly && ["edit", "new"].includes(p)) return;
    inspectResult(null);
    openDesk(null);
    if (p === "memory") {
      setReader(reader ? null : {});
      return;
    }
    setReader(null);
    if (["settings", "new", "mine"].includes(p)) filterBy("");
    hide();
    setPane(p);
    search("");
  };
  const close = () => {
    if (resultKey !== null) {
      inspectResult(null);
      return;
    }
    if (focus) {
      if (pane === "edit") setPane("activity");
      hide();
      before.current?.focus({ preventScroll: true });
    } else show("activity");
  };
  const switchSpace = (s: Space | "all") => {
    pickSpace(s);
    filterBy("");
    show("activity");
  };

  useEffect(() => {
    const update = () => {
      if (!document.hidden) tick(Date.now());
    };
    const id = setInterval(update, 15000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  useEffect(() => {
    if (!msg) return;
    const id = setTimeout(() => message(""), 3200);
    return () => clearTimeout(id);
  }, [msg]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (quick) return;
      if (
        document.querySelector("dialog[open]") ||
        seed ||
        reader ||
        desk ||
        e.isComposing ||
        e.keyCode === 229
      )
        return;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show("find");
        return;
      }
      if (
        (e.target instanceof HTMLElement && e.target.closest("input,textarea,select")) ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey
      )
        return;
      if (e.key.toLowerCase() === "d" && !e.repeat)
        void persist({ ...book, theme: night ? "light" : "dark" });
      if (e.key.toLowerCase() === "n" && !e.repeat)
        show(pane === "mine" && !desk && !reader ? "activity" : "mine");
      if (focus && pane !== "edit" && ["ArrowDown", "ArrowUp"].includes(e.key)) {
        const item = history[pos + (e.key === "ArrowDown" ? 1 : -1)];
        if (item) {
          e.preventDefault();
          open(item.id);
        }
      }
    };
    const settings = () => {
      if (!quick && !document.querySelector("dialog[open]")) show("settings");
    };
    const yourTurn = () => {
      refresh();
      if (
        quick ||
        seed ||
        busy ||
        document.querySelector("dialog[open]") ||
        inForm ||
        desk ||
        document.querySelector("textarea:focus")
      )
        return;
      pickSpace("all");
      show("mine");
    };
    window.addEventListener("stillflow-your-turn", yourTurn);
    window.addEventListener("keydown", key);
    window.addEventListener("stillflow-settings", settings);
    return () => {
      window.removeEventListener("stillflow-your-turn", yourTurn);
      window.removeEventListener("keydown", key);
      window.removeEventListener("stillflow-settings", settings);
    };
  });
  async function persist(next: Book, after?: () => void) {
    if (readOnly) {
      message(
        l("읽기 전용입니다. 기록 복구를 먼저 진행하세요.", "Recover the library to save changes."),
      );
      return;
    }
    if (lock.current) return;
    lock.current = true;
    wait(true);
    warn(false);
    try {
      await writeBook(next);
      setBook(next);
      tick(Date.now);
      after?.();
    } catch {
      warn(true);
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  useEffect(() => {
    if (pane === "new" || pane === "find" || pane === "edit")
      document.querySelector<HTMLInputElement>(".sf-panel input")?.focus();
  }, [pane]);
  function save(task: Task) {
    const updated =
      focus?.task && (focus.task.note !== task.note || focus.task.answer !== task.answer)
        ? { ...task, reviewedLesson: false }
        : task;
    const answerGiven = focus?.stage === "reply" && task.stage === "running";
    void persist(
      { ...book, tasks: [updated, ...book.tasks.filter((t) => t.id !== task.id)] },
      () => {
        if (answerGiven && focus) accepted(focus);
        if (space !== "all" && task.space !== space) pickSpace(task.space);
        filterBy("");
        show("activity");
        open(task.id);
        if (answerGiven) message(l("이 기기에 답변을 저장했어요.", "Reply saved on this device."));
      },
    );
  }
  function managerFor(t: Item) {
    if (t.space === "personal" || t.live?.stale) return;
    return t.live?.sources.includes("agent") ||
      index.byId.get(t.id)?.kind === "job" ||
      t.source === "question"
      ? manager
      : undefined;
  }
  function showResult(key: string) {
    show("activity");
    inspectResult(
      key ||
        ready[0]?.key ||
        outcomes.find((o) => o.state !== "checked" && o.state !== "later")?.key ||
        outcomes[0]?.key ||
        "",
    );
  }
  function updateMark(next: ReviewMark, after?: () => void) {
    const updated = replaceMark(marks, next);
    if (updated === marks) {
      message(l("미룬 결과를 먼저 정리하세요.", "Clear a deferred review first."));
      return;
    }
    return persist({ ...book, results: updated }, after);
  }
  function review(row: Outcome, state: ReviewMark["state"], until?: number) {
    const at = Date.now();
    const next = markFor(row, state, at, until);
    // A manual task can be completed here. Never mutate the stage of
    // externally owned work in response to a local review.
    if (row.item.task && state === "checked" && row.item.task.stage !== "done") {
      const task = { ...row.item.task, stage: "done" as const, updated: at };
      next.revision = ["done", at, "", "", "", ""].join("/");
      void persist(
        {
          ...book,
          tasks: book.tasks.map((t) => (t.id === task.id ? task : t)),
          results: replaceMark(marks, next),
        },
        () => inspectResult(row.key),
      );
      return;
    }
    void updateMark(next, () => inspectResult(row.detached && state === "checked" ? "" : next.key));
  }
  const sessionLabels = Object.fromEntries(
    all.flatMap((t) =>
      t.live?.resultKey &&
      !t.live.approval &&
      !t.live.stale &&
      !live.isError &&
      !unavailable?.includes(t.live.sources[0] ?? "")
        ? [[t.live.resultKey, t.title]]
        : [],
    ),
  );
  const handoff = (t: Item, draft: string) =>
    openDesk({
      tab: "handoff",
      recipient: sourceRecipient(t.live?.sources ?? [], t.agents),
      source: subjectKey(t, pulse?.scope) ?? t.id,
      project: t.live?.project ?? "",
      input: t.title,
      draft,
      sessionLabels,
    });
  function assignees(t: Item, compact = false) {
    const owner = managerFor(t);
    const names = owner ? t.agents.filter((a) => a !== "agent") : t.agents;
    return (
      <>
        {owner && (
          <span className="sf-agent ag-owner" title={owner.name}>
            <AgentMark profile={owner} small />
            <span>{owner.name}</span>
          </span>
        )}
        {names.slice(0, compact ? (owner ? 1 : 2) : undefined).map((a) => (
          <Agent name={a} key={a} />
        ))}
      </>
    );
  }
  function detail(t: Item) {
    const m = t.task;
    const trackingKey = subjectKey(t, pulse?.scope);
    const outcome = byOutcome.get(t.id);
    const autoFollowing =
      !!t.live?.turnKey && follow.visits?.get(t.id)?.key === t.live.turnKey && !outcome;
    const reviewMark = marks.find((r) => r.key === trackingKey);
    const repeats = reviewMark?.repeats ?? [];
    const receipts =
      t.space === "work"
        ? hub.state.profiles.flatMap((p) =>
            p.records
              .filter(
                (r) =>
                  r.kind === "handoff" &&
                  (r.origins.includes(t.id) ||
                    (!!trackingKey && r.origins.includes(trackingKey))) &&
                  r.status !== "cancelled",
              )
              .map((r) => ({ p, r })),
          )
        : [];
    const context = [t.title, ...t.details, index.byId.get(t.id)?.body]
      .filter(Boolean)
      .join("\n\n");
    const entry = index.byId.get(t.id);
    const area = t.live?.project ? index.areas.get(t.live.project) : undefined;
    const trace = index.traces.get(t.id);
    const prominent = t.stage === "done" && !!(m?.note || m?.answer || entry?.body);
    const learnButton = managed && !managerFor(t) && (
      <button
        className="sf-soft kb-inspect"
        type="button"
        onClick={() =>
          learn({
            title: t.title.slice(0, 120),
            text: t.task?.answer || t.task?.note || "",
            source:
              (t.id.startsWith("job:") ? "#" + t.id.slice(4) + " · " : "") + t.title.slice(0, 160),
            ...(m ? { task: m } : {}),
          })
        }
      >
        <BookPlus />
        {l("배운 점 저장", "Save what you learned")}
      </button>
    );
    const noteButton = (
      <button
        className="sf-soft kb-inspect"
        onClick={() =>
          openDesk({
            tab: "handoff",
            recipient: sourceRecipient(t.live?.sources ?? [], t.agents),
            source: trackingKey ?? t.id,
            sessionLabels,
            project: t.live?.project ?? "",
            input: context.slice(0, 5000),
            trimmed: context.length > 5000,
          })
        }
      >
        <Send />
        {t.stage === "issue"
          ? l("남은 일 메모하기", "Note what's left")
          : l("업무 인계 메모", "Hand off this task")}
      </button>
    );
    return (
      <div className="sf-detail" data-reply={t.stage === "reply"} key={t.id}>
        <div className="sf-kicker">
          {spaceName(t.space)}　/　{origin(t)}
          {entry?.kind === "job" && " · #" + entry.id.slice(4)}
        </div>
        <h2>{t.title}</h2>
        {t.live?.project && <small className="sf-project">{t.live.project}</small>}
        {t.stage === "waiting" && t.nextCheck && (
          <div className="sf-call">
            <strong>{wakeLabel(t.nextCheck)}</strong>
            <div>
              {l(
                "연결된 일정이 있어요. 지금은 답하지 않아도 됩니다.",
                "A follow-up is scheduled. No reply is needed now.",
              )}
            </div>
          </div>
        )}
        {t.live?.stale && (
          <small className="sf-danger">
            {l(
              "마지막으로 확인한 기록입니다. 현재 상태를 확인하지 못했어요.",
              "Last known record. Live status is unavailable.",
            )}
          </small>
        )}
        <div className="sf-people">
          {assignees(t)}
          <span className={"sf-state " + (delivered(t) ? "running" : t.stage)}>{label(t)}</span>
        </div>
        <small className="sf-elapsed">{clockText(t, now, l)}</small>
        {trackingKey && t.stage !== "reply" && (
          <div className="sf-actions">
            {autoFollowing && <small>{l("이번 응답 추적 중", "Following this turn")}</small>}
            <button
              className="sf-soft"
              disabled={!outcome && (readOnly || busy || t.live?.stale)}
              onClick={() => {
                if (outcome) showResult(outcome.key);
                else
                  void updateMark(
                    {
                      key: trackingKey,
                      tracked: true,
                      revision: "",
                      state: "open",
                      at: Date.now(),
                      repeats,
                    },
                    () => showResult(trackingKey),
                  );
              }}
            >
              <ListChecks />
              {outcome
                ? l("결과 보기", "View result")
                : autoFollowing
                  ? l("세션 계속 추적", "Keep tracking session")
                  : l("결과 추적", "Track result")}
            </button>
          </div>
        )}
        {t.interview ? (
          <InterviewRound
            key={JSON.stringify(t.interview.map((e) => [e.id, e.interview?.stamp]))}
            members={t.interview}
            l={l}
            drafts={replies.current}
            mark={markReply}
            inspect={(e) => setReader({ id: e.id })}
          />
        ) : entry?.kind === "decision" ? (
          <Interview entry={entry} l={l} showGuidance={t.stage !== "reply"} />
        ) : !m && t.stage === "reply" ? (
          <DecisionContext
            item={t}
            entry={entry}
            index={index}
            l={l}
            open={(e) => setReader({ id: e.id })}
          />
        ) : (
          t.details.map((line, i) => (
            <p key={i}>
              {trace && line === trace.request && (
                <strong className="kb-caption">{l("요청", "Request")}</strong>
              )}
              {trace && line === trace.goal && (
                <strong className="kb-caption">{l("완료 기준", "Done when")}</strong>
              )}
              {line}
            </p>
          ))
        )}
        {!m && !t.interview && t.stage === "reply" && (
          <ReplyPath
            key={JSON.stringify([
              t.id,
              entry?.replyEvent,
              entry?.linkedEvent,
              t.live?.questionRevision,
              t.live?.slackOnly,
              t.live?.sharedThread,
              t.live?.slackAnswered,
              t.live?.questionKey,
              t.live?.turnKey,
              t.live?.slackRoute,
              t.live?.questions,
              t.live?.stale,
            ])}
            drafts={replies.current}
            notify={message}
            onAccepted={accepted}
            onVisit={follow.visits && canFollow(t) && !live.isError ? follow.visit : undefined}
            onProgress={() => void live.refetch()}
            item={t}
            entry={entry}
            l={l}
          />
        )}
        {t.stage === "reply" &&
          !t.live?.stale &&
          t.live?.questionKey &&
          !t.live?.slackAnswered &&
          !delivered(t) &&
          t.id.startsWith("job:") && (
            <button
              type="button"
              className="sf-ignore-thread"
              onClick={() => void markReply(t.id, t.live!.questionKey!, true)}
            >
              {l("다른 곳에서 이미 답했어요", "Already replied elsewhere")}
            </button>
          )}
        {t.stage === "reply" &&
          t.space === "work" &&
          trackingKey &&
          t.live?.questionKey &&
          !readOnly &&
          !t.live.stale &&
          !t.live.approval &&
          !hub.state.managerHold &&
          !hub.error &&
          !hub.state.unreadable &&
          hub.state.profiles.some(
            (p) =>
              !p.botManaged && p.provider !== "orca" && p.records.some((r) => r.status === "rule"),
          ) && (
            <details className="sf-more">
              <summary>{l("이미 정한 판단인가요?", "Already decided?")}</summary>
              <small>
                {l(
                  "같은 판단을 연결하면 최근 활동에서 기준을 다시 검토할 수 있어요. 답변은 보내지 않아요.",
                  "Link a repeat to revisit the guideline in Recent activity. No reply is sent.",
                )}
              </small>
              {hub.state.profiles
                .filter((p) => !p.botManaged && p.provider !== "orca")
                .map((p) =>
                  p.records
                    .filter((r) => r.status === "rule")
                    .map((r) => {
                      const event = t.live!.questionKey!;
                      const linked = repeats.some((x) => x.event === event && x.rule === r.id);
                      return (
                        <button
                          key={r.id}
                          aria-pressed={linked}
                          disabled={busy}
                          className="sf-soft"
                          onClick={() => {
                            const at = Date.now();
                            const next = repeats.filter(
                              (x) => x.event !== event && x.at > at - 30 * 86400000,
                            );
                            if (!linked) next.push({ rule: r.id, at, event });
                            void updateMark({
                              ...(reviewMark ?? {
                                key: trackingKey,
                                tracked: false,
                                revision: "",
                                state: "open",
                                at,
                              }),
                              repeats: next,
                            });
                          }}
                        >
                          {linked && <Check />}
                          {p.project} · {r.text}
                        </button>
                      );
                    }),
                )}
            </details>
          )}
        <div className="sf-time">
          {l("최근 변경", "Updated")}　{dateLabel(t.updated, en)}
        </div>
        {m && !readOnly && (
          <>
            {t.stage === "reply" && (
              <form
                className="sf-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (answer.trim())
                    save({ ...m, updated: Date.now(), answer: answer.trim(), stage: "running" });
                }}
              >
                <label>
                  {l("내 답변", "My reply")}
                  <textarea
                    required
                    value={answer}
                    maxLength={1000}
                    onChange={(e) => reply(e.target.value)}
                  />
                </label>
                <small>
                  {l(
                    "이 기기에만 저장하며 AI에 전송하지 않아요.",
                    "Stored on this device, not sent to the AI.",
                  )}
                </small>
                <button className="sf-solid" disabled={busy || !answer.trim()}>
                  {l("이 Mac에 답변 저장", "Save reply on this Mac")}
                </button>
              </form>
            )}
            <div className="sf-actions">
              <button
                className="sf-solid"
                disabled={busy}
                onClick={() =>
                  save({
                    ...m,
                    updated: Date.now(),
                    stage: m.stage === "done" ? "running" : "done",
                  })
                }
              >
                <Check size={17} />
                {m.stage === "done" ? l("다시 열기", "Reopen") : l("완료로 표시", "Mark done")}
              </button>
              <button onClick={() => setPane("edit")}>{l("수정", "Edit")}</button>
              {remove ? (
                <>
                  <button
                    className="sf-danger"
                    disabled={busy}
                    onClick={() =>
                      void persist(
                        { ...book, tasks: book.tasks.filter((k) => k.id !== m.id) },
                        () => show("activity"),
                      )
                    }
                  >
                    {l("삭제 확인", "Confirm delete")}
                  </button>
                  <button onClick={() => confirm(false)}>{l("취소", "Cancel")}</button>
                </>
              ) : (
                <button className="sf-danger" onClick={() => confirm(true)}>
                  {l("삭제", "Delete")}
                </button>
              )}
            </div>
          </>
        )}
        {desktop && canHandoff(t) && !readOnly && (
          <>
            {t.stage === "issue" && noteButton}
            {prominent && learnButton}
            {(t.stage !== "issue" || !!learnButton) && (
              <details className="sf-more">
                <summary>{l("더보기", "More actions")}</summary>
                {t.stage !== "issue" && noteButton}
                {!prominent && learnButton}
              </details>
            )}
          </>
        )}
        {receipts.length > 0 && (
          <div className="kb-links">
            <h4>{l("저장한 메모", "Notes from this task")}</h4>
            {receipts.map(({ p, r }) => (
              <button
                key={r.id}
                onClick={() => openDesk({ id: p.id, tab: "review", record: r.id })}
              >
                <span>
                  <b>
                    {r.target && providerName(r.target)} ·{" "}
                    {new Date(r.created * 1000).toLocaleDateString()}
                  </b>
                  <RecordStatusBadge r={r} l={l} />
                </span>
                <ArrowRight />
              </button>
            ))}
          </div>
        )}
        {entry && (
          <button className="sf-soft kb-inspect" onClick={() => setReader({ id: entry.id })}>
            <BookOpen size={16} />
            {entry.kind === "decision"
              ? l("인터뷰 기록 열기", "Open interview")
              : l("업무 기록 열기", "Open record")}
            <ArrowRight size={16} />
          </button>
        )}
        {entry ? (
          <Connections
            entry={entry}
            index={index}
            open={(e) => setReader({ id: e.id })}
            en={en}
            l={l}
            project={t.live?.project}
          />
        ) : (
          area && (
            <button className="sf-soft" onClick={() => setReader({ id: area.id })}>
              <BookOpen />
              {l("업무 지도", "Area guide")} · {area.title}
            </button>
          )
        )}
        {t.stage !== "reply" && <SlackLinks item={t} l={l} />}
      </div>
    );
  }
  const settings = (
    <div className="sf-form sf-settings" aria-busy={busy}>
      <button className="sf-soft" onClick={() => preview(true)}>
        {l("예시로 체험하기", "Try an example")}
        <ArrowRight />
      </button>
      {(boardOnly || firstProject) && (
        <details className="sf-more">
          <summary>
            {l("프로젝트 기준과 기억 · 선택 사항", "Project guidelines and memory · Optional")}
          </summary>
          <small>
            {l(
              "보드만 사용할 때는 학습 훅을 설치하거나 검토 AI를 호출하지 않아요. 프로젝트를 선택하고 공유 범위를 확인한 뒤 시작하세요.",
              "The board installs no learning hooks and requests no AI reviews. Choose a project and review sharing before enabling learning.",
            )}
          </small>
          {firstProject && (
            <button className="sf-soft" onClick={step.action}>
              <BookPlus />
              {step.title}
            </button>
          )}
          <button className="sf-soft" onClick={() => openDesk({})}>
            <AgentMark profile={contact} />
            {agentLabel}
          </button>
          <button className="sf-soft" onClick={() => show("memory")}>
            <BookOpen />
            {header.memory}
          </button>
        </details>
      )}
      {desktop && <NotificationSettings l={l} linked={!!(sources?.orca || sources?.ledgers)} />}
      {sources?.codex && (
        <>
          <label className="sf-switch">
            <input
              type="checkbox"
              checked={book.followTurns !== false}
              disabled={busy || readOnly}
              onChange={() => void persist({ ...book, followTurns: book.followTurns === false })}
            />
            {l("원래 창에서 연 Codex 질문의 결과 보기", "Follow questions opened in Codex CLI")}
          </label>
          <small>
            {l(
              "확인된 터미널에서 이번 응답이 끝나면 결과 확인에 표시합니다. 임시 추적은 최대 24시간, 앱을 종료하거나 끄면 사라집니다. 수동 추적은 유지됩니다.",
              "When that turn ends, it appears in Results. Temporary tracking lasts up to 24 hours and clears on quit or when turned off. Manual tracking stays on.",
            )}
          </small>
        </>
      )}
      <label>
        {l("화면 언어", "Language")}
        <Picker
          value={book.language}
          onChange={(e) =>
            void persist({ ...book, language: e.target.value === "en" ? "en" : "ko" })
          }
        >
          <option value="ko">{l("한국어", "Korean")}</option>
          <option value="en">English</option>
        </Picker>
      </label>
      <small>
        {l(
          "업무 제목과 대화 내용은 원문으로 표시합니다.",
          "Task titles and conversations stay in their original language.",
        )}
      </small>
      <label>
        {l("화면 모드", "Appearance")}
        <Picker
          value={book.theme}
          onChange={(e) => void persist({ ...book, theme: e.target.value as Book["theme"] })}
        >
          <option value="system">{l("시스템 설정", "System")}</option>
          <option value="light">{l("라이트", "Light")}</option>
          <option value="dark">{l("다크", "Dark")}</option>
        </Picker>
      </label>
      <label className="sf-switch">
        <input
          type="checkbox"
          checked={book.personal}
          disabled={busy}
          onChange={() =>
            void persist({ ...book, personal: !book.personal }, () => {
              pickSpace("all");
              hide();
            })
          }
        />
        {l("개인 공간 표시", "Show personal space")}
      </label>
      <small>
        {l(
          "끄면 보드, 검색, 최근 활동에서 개인 기록이 숨겨집니다.",
          "Hide personal records from the board, search and activity.",
        )}
      </small>
      {sources ? (
        <button className="sf-soft" onClick={() => show("sources")}>
          {l("실시간 연결과 문서 폴더", "Live sources and documents")}
          <ArrowRight size={16} />
        </button>
      ) : null}
      {!showManual && (
        <button className="sf-soft" disabled={readOnly} onClick={() => show("new")}>
          <Plus />
          {l("할 일 직접 기록", "Record a task")}
        </button>
      )}
      <small>
        {l(
          "직접 추가한 일과 답변은 이 기기에만 저장돼요.",
          "Tasks and replies you add stay on this device.",
        )}
      </small>
    </div>
  );
  const inForm = pane === "new" || pane === "edit";
  const label = (t: Item) =>
    t.live?.stale
      ? l("연결 확인 중", "Reconnecting")
      : t.source === "memory"
        ? index.byId.has(t.id)
          ? recordLabel(index.byId.get(t.id)!, l)
          : l("문서", "Document")
        : t.stage === "reply"
          ? attentionLabel(t)
          : t.stage === "waiting" && t.nextCheck
            ? wakeLabel(t.nextCheck)
            : sessionEnded(t)
              ? byOutcome.get(t.id)?.state === "checked"
                ? l("결과 확인 완료", "Reviewed")
                : l("응답 종료", "Turn ended")
              : status[t.stage];

  if (sources && quick)
    return (
      <Onboarding
        sources={{ ...sources, installed: hub.state.installed }}
        l={l}
        back={() => setQuick(false)}
        connect={async (setup) => {
          const result = await hub.dispatch({ op: "startProject", ...setup });
          if (result.error === "cancelled") throw new SetupCancelled();
          if (!result.ok || !result.selected) throw Error();
          setQuick(false);
          // Keep the reviewed turn as the source. The user still chooses the
          // destination explicitly before drafting a guideline for that result.
          if (resultKey === null) openDesk({ id: result.selected, tab: "review", compose: true });
        }}
      />
    );
  const loading = (desktop && query.isPending) || (enabled && live.isPending);
  const bot =
    contact?.provider === "orca" && !hub.error && !hub.state.managerHold ? contact : undefined;
  const view = (
    <div
      className={`sf ${night ? "night" : ""} ${motion.paused ? "still" : ""} ${focus || pane !== "activity" ? "peek" : ""}`}
    >
      <div className="sf-bar">
        <button className="sf-logo" onClick={() => switchSpace("all")} aria-label="Stillflow">
          <img src={night ? moonLogo : logo} alt="Stillflow" />
        </button>
        {book.personal && (
          <div className="sf-tabs">
            {(["all", ...areas] as const).map((a) => (
              <button key={a} aria-pressed={space === a} onClick={() => switchSpace(a)}>
                {a === "all" ? l("전체 보기", "All") : spaceName(a)}
              </button>
            ))}
          </div>
        )}
        <div className="sf-tools">
          {desktop && space !== "personal" && (!boardOnly || !!desk) && (
            <button
              aria-pressed={!!desk}
              className="sf-manager"
              aria-label={agentLabel}
              data-attention={managerIssue}
              title={
                managerIssue ? l("agent 연결 상태 확인", "Review agent connection") : agentLabel
              }
              onClick={() =>
                openDesk(desk ? null : contact ? { id: contact.id, tab: "review" } : {})
              }
            >
              <AgentMark profile={contact} />
              <span className="sf-manager-label">
                {contact?.name ?? l("프로젝트 담당", "Managers")}
              </span>
            </button>
          )}
          {(!boardOnly || !!reader) && (
            <button
              disabled={space === "personal"}
              aria-pressed={!!reader && !desk}
              onClick={() => show("memory")}
              title={header.memory}
              aria-label={header.memory}
            >
              <BookOpen />
              <span>{header.memory}</span>
            </button>
          )}
          <button onClick={() => show("find")} title={header.find} aria-label={header.find}>
            <Search />
          </button>
          <button
            disabled={busy}
            onClick={() => void persist({ ...book, theme: night ? "light" : "dark" })}
            aria-label={night ? l("라이트 모드", "Light mode") : l("다크 모드", "Dark mode")}
          >
            {night ? <Sun /> : <Moon />}
          </button>
          <button
            onClick={() => show("settings")}
            title={header.settings}
            aria-label={header.settings}
          >
            <Settings />
          </button>
          {!!candidates.length && space !== "personal" && (
            <button
              className="sf-learning-count"
              onClick={() =>
                openDesk({ id: candidates[0]!.p.id, tab: "review", record: candidates[0]!.r.id })
              }
            >
              {l("기억 검토", "Review")} {candidates.length}
            </button>
          )}
          <button
            className="sf-mine"
            aria-pressed={pane === "mine" && !reader && !desk}
            title={l(
              "현재 공간에서 답변을 기다리는 일 · 모든 출처",
              "Pending replies in this space · all sources",
            )}
            onClick={() => show(pane === "mine" && !desk && !reader ? "activity" : "mine")}
          >
            <Inbox />
            {header.mine}
            {mine.length > 0 && <b>{mine.length}</b>}
          </button>
        </div>
      </div>
      {readOnly && (
        <div className="sf-warning" role="alert">
          {l("수동 기록 읽기 전용", "Manual records are read-only")}{" "}
          <button onClick={() => location.reload()}>{l("기록 복구", "Recover records")}</button>
        </div>
      )}
      {hub.state.managerHold ? (
        <div className="sf-warning" role="alert">
          {l(
            "담당자 설정이나 세션 도구를 확인하지 못해 자동 학습과 쓰기를 보류했어요. 프로필 파일을 확인하세요.",
            "Review and writing paused. Check the profiles and session helper.",
          )}
          <button onClick={() => void hub.dispatch({ op: "retryManagers" })}>
            {l("다시 확인", "Check again")}
          </button>
        </div>
      ) : (
        hub.state.reviewWrites &&
        !managed &&
        !acknowledged &&
        !desk &&
        !reader &&
        !hub.state.writeLocked && (
          <div className="sf-write-notice" role="status">
            <span>
              {l(
                "기존 메모는 그대로예요. 이 폴더에 다시 쓰려면 권한을 확인하세요.",
                "Existing notes are intact. Review access to write in this folder again.",
              )}
            </span>
            <button
              onClick={() => {
                acknowledge(true);
                show("sources");
              }}
            >
              {l("폴더 설정", "Folder settings")}
            </button>
            <button onClick={() => acknowledge(true)}>{l("닫기", "Dismiss")}</button>
          </div>
        )
      )}
      {(warning || query.isError || !!query.data?.unavailable.length) && (
        <div className="sf-warning" role="alert">
          {warning
            ? l("저장하지 못했어요. 저장 공간을 확인하세요.", "Unable to save. Check storage.")
            : query.isError
              ? l(
                  "가져온 기록을 갱신하지 못했어요. 직접 추가한 일은 계속 사용할 수 있습니다.",
                  "Sync failed. You can still manage tasks on this device.",
                )
              : l("일부 기록을 읽지 못했어요.", "Some records are unavailable.") +
                " " +
                query.data?.unavailable
                  .map((name) =>
                    name === "knowledge" || name.startsWith("knowledge/")
                      ? l("지식 폴더", "Knowledge folder") + name.slice(9)
                      : en
                        ? (englishSources[name] ?? name)
                        : name,
                  )
                  .join(", ")}{" "}
          <button
            onClick={() => {
              warn(false);
              refresh();
            }}
          >
            {l("다시 시도", "Retry")}
          </button>
        </div>
      )}
      {desktop && !desk && !reader && (
        <SourceBar
          l={l}
          bot={sources?.botNames?.[sources.profile]?.trim() || presence.identity.name}
          feeds={space === "personal" ? [] : feeds}
          visible={visible}
          filter={filter}
          setFilter={filterBy}
          busy={!pulse}
          failed={live.isError}
          limited={partial}
          unavailable={pulse?.unavailable ?? []}
          stats={stats}
          waiting={primary.length ? waiting : 0}
          expanded={includeWaiting}
          toggleWaiting={() => showWaiting(!includeWaiting)}
          settingsOpen={pane === "sources"}
          settings={() => show(pane === "sources" ? "activity" : "sources")}
        />
      )}
      {enabled && !desk && !reader && space !== "personal" && (broken || partial) && (
        <output className="sf-connection-note">
          {broken
            ? live.isError
              ? l("수집기에 다시 연결하고 있어요.", "Reconnecting to the collector.")
              : l("확인할 수 없는 출처", "Unavailable") +
                " · " +
                pulse?.unavailable.map(feedTitle).join(", ")
            : ""}
          {codexPartial && coverage
            ? (broken ? " · " : "") +
              l(
                "Codex 최근 6시간 · 파일 " +
                  coverage.inspected +
                  "개 확인, " +
                  coverage.excluded +
                  "개 범위 밖" +
                  (coverage.unreadable ? " · 읽기 실패 " + coverage.unreadable : "") +
                  (coverage.unresolved ? " · 이전 대기 " + coverage.unresolved + "건 미확인" : ""),
                "Codex · last 6h · " +
                  coverage.inspected +
                  " files checked, " +
                  coverage.excluded +
                  " outside scope" +
                  (coverage.unreadable ? " · " + coverage.unreadable + " read errors" : "") +
                  (coverage.unresolved
                    ? " · " + coverage.unresolved + " previous waits unverified"
                    : ""),
              )
            : null}
          {(pulse?.orcaLimited ?? (partial && !codexPartial)) && (
            <span> {l("Orca 목록 일부만 확인됨", "Partial Orca list")}</span>
          )}
        </output>
      )}
      {desk ? (
        <AgentDesk
          key={desk.record ?? desk.id ?? "desk"}
          hub={hub}
          start={{ ...desk, sessionLabels }}
          l={l}
          exit={() => openDesk(null)}
          connect={() => show("sources")}
        />
      ) : reader ? (
        <KnowledgeView
          key={reader.id ?? reader.shelf ?? "default"}
          learn={managed ? learn : undefined}
          index={index}
          start={reader}
          en={en}
          l={l}
          exit={() => setReader(null)}
          loading={desktop && query.isPending}
          connect={sources ? () => show("sources") : undefined}
          projectFor={(id) => visible.find((t) => t.id === id)?.live?.project}
          manageRule={(record) => {
            const p = hub.state.profiles.find(
              (p) =>
                p.provider !== "orca" &&
                !p.botManaged &&
                p.records.some((r) => r.id === record && r.status === "rule"),
            );
            return p && !hub.error && !hub.state.managerHold
              ? () => openDesk({ id: p.id, tab: "review", record })
              : undefined;
          }}
        />
      ) : resultKey !== null ? (
        <OutcomeDesk
          l={l}
          rows={outcomes}
          select={inspectResult}
          current={resultKey}
          now={now}
          hub={hub}
          busy={busy}
          readOnly={readOnly}
          back={() => inspectResult(null)}
          open={open}
          save={review}
          handoff={handoff}
          manage={openDesk}
          learn={
            managed
              ? (t) =>
                  learn({
                    title: t.title.slice(0, 120),
                    source: t.title.slice(0, 160),
                    text: t.task?.answer ?? "",
                  })
              : undefined
          }
        />
      ) : (
        <div className="sf-layout">
          <section className="sf-board" aria-label={l("업무 흐름", "Task flow")}>
            <div className="sf-axis">
              <div className="sf-axis-key">
                <KnotMark />
                {l("매듭은 내 차례", "Knot · Your turn")}
              </div>
              <span>{l("현재 상태", "Status")}</span>
              <button
                type="button"
                className="sf-sort"
                aria-pressed={byUpdate}
                disabled={busy}
                onClick={() => {
                  const next = { ...book, sortByUpdate: !byUpdate };
                  if (readOnly) setBook(next);
                  else void persist(next);
                }}
                title={
                  byUpdate
                    ? l(
                        "최신순 유지 중 · 누르면 자동 정렬 끄기",
                        "Sorting by latest update. Click to stop automatic sorting.",
                      )
                    : l(
                        "업무가 추가되거나 바뀔 때마다 최신순으로 정렬",
                        "Keep new and updated tasks at the top",
                      )
                }
              >
                {l("최신순 유지", "Sort by update")}
                {byUpdate ? <Check size={14} /> : <ArrowDownWideNarrow size={14} />}
              </button>
              <small>{l("최근 변경", "Updated")}</small>
            </div>
            {filter && rolling.length === 0 ? (
              <div className="sf-empty">
                <h2>{l("진행 중인 일이 없어요", "No active tasks")}</h2>
                <button className="sf-soft" onClick={() => filterBy("")}>
                  {l("필터 해제", "Clear filter")}
                </button>
              </div>
            ) : rolling.length === 0 ? (
              <div className="sf-empty">
                {!loading && space !== "personal" && (
                  <div className="sf-example-thread">
                    <Thread stage="running" />
                  </div>
                )}
                <h2>
                  {loading
                    ? l("기록을 불러오고 있어요", "Loading tasks")
                    : enabled && space !== "personal"
                      ? broken
                        ? l("출처 연결을 확인하세요", "Check your sources")
                        : partial
                          ? l(
                              "확인한 범위에 대기 질문이 없어요",
                              "No questions in the checked sources",
                            )
                          : l(
                              "지금은 내 답을 기다리는 일이 없어요",
                              "Nothing needs your reply right now",
                            )
                      : desktop && space !== "personal"
                        ? l("연결할 도구를 선택하세요", "Choose a tool to connect")
                        : l("첫 번째 일을 추가해 보세요.", "Add your first task.")}
                </h2>
                {!loading && space !== "personal" && (
                  <>
                    <p>
                      {broken
                        ? l(
                            "연결이 끊긴 동안에는 일부 질문을 확인할 수 없어요.",
                            "Some questions may be missing while offline.",
                          )
                        : bot
                          ? l(
                              "기존 봇이 위임과 기억을 관리합니다. 등록한 질문은 내 차례에서 확인하세요.",
                              "Your bot manages delegation and memory. Registered questions appear under Your turn.",
                            )
                          : enabled
                            ? l(
                                "연결한 도구에서 일을 시작하세요. 내 차례가 되면 분홍 매듭이 생깁니다.",
                                "Start work in a connected tool. A pink knot marks your turn.",
                              )
                            : l(
                                "먼저 예시를 살펴보거나 출처 설정에서 쓰던 도구를 연결하세요.",
                                "Try a sample session or connect your tools in Source settings.",
                              )}
                    </p>
                    <div className="ag-actions">
                      {broken || (desktop && !enabled) ? (
                        <button className="sf-solid" onClick={() => show("sources")}>
                          {header.sources}
                        </button>
                      ) : bot ? (
                        <button
                          className="sf-solid"
                          onClick={() => openDesk({ id: bot.id, tab: "review" })}
                        >
                          {l("봇 연결 확인", "Check bot connection")}
                          <ArrowRight />
                        </button>
                      ) : (
                        step &&
                        !firstProject && (
                          <button className="sf-solid" onClick={step.action}>
                            {step.title}
                            <ArrowRight />
                          </button>
                        )
                      )}
                      <button
                        className={
                          broken || (desktop && !enabled) || bot || (step && !firstProject)
                            ? "sf-soft"
                            : "sf-solid"
                        }
                        onClick={() => preview(true)}
                      >
                        {l("예시로 체험하기", "Try an example")}
                      </button>
                    </div>
                  </>
                )}
                {!loading && space === "personal" && (
                  <button disabled={readOnly} className="sf-soft" onClick={() => show("new")}>
                    <Plus />
                    {header.new}
                  </button>
                )}
              </div>
            ) : (
              <div className="sf-tracks">
                {areas.map((area) => {
                  const rows = rolling.filter((t) => t.space === area);
                  if (!rows.length) return null;
                  return (
                    <div className={"sf-group " + area} key={area}>
                      <h2>
                        {spaceName(area)}
                        <small>{rows.length}</small>
                      </h2>
                      {rows.map((t) => (
                        <button
                          key={t.id}
                          data-task={t.id}
                          data-tone={vary ? tones.get(t.id) : undefined}
                          className={`sf-entry ${delivered(t) ? "running" : t.stage} ${animating.has(t.id) ? "untie" : ""}`}
                          aria-pressed={selected === t.id}
                          data-linked={t.id === highlight}
                          onClick={() => open(t.id)}
                        >
                          <span className="sf-lane">
                            <Thread
                              stage={
                                animating.has(t.id) ? "reply" : delivered(t) ? "running" : t.stage
                              }
                            />
                            {!!index.traces.get(t.id)?.branches.length && (
                              <small>
                                <GitBranch />
                                {l("위임", "Delegated")} {index.traces.get(t.id)?.branches.length}
                              </small>
                            )}
                          </span>
                          <span className="sf-text">
                            {t.live && t.live.project && t.live.project !== t.title && (
                              <span className="sf-project">{t.live.project}</span>
                            )}
                            <strong title={displayTitle(t)}>{displayTitle(t)}</strong>
                            <span className="sf-meta">
                              {t.agents.length || managerFor(t) ? assignees(t, true) : origin(t)}
                              <i>·</i>
                              <span className={"sf-state " + (delivered(t) ? "running" : t.stage)}>
                                {label(t)}
                              </span>
                            </span>
                          </span>
                          <time className="sf-age" title={dateLabel(t.updated, en)}>
                            {updatedTime(t.updated, now)}
                          </time>
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          <section
            className="sf-panel"
            ref={fullPanel}
            data-pane={focus ? "detail" : pane}
            aria-label={l("상세 정보", "Details")}
            key={pane + (focus?.id ?? "")}
          >
            <div className="sf-panelhead">
              <h2>{focus && pane !== "edit" ? l("상세 정보", "Details") : header[pane]}</h2>
              {focus && pane !== "edit" && (
                <>
                  <button
                    disabled={pos <= 0}
                    onClick={() => open(history[pos - 1]!.id)}
                    aria-label={l("이전", "Previous")}
                  >
                    <ChevronUp />
                  </button>
                  <button
                    disabled={pos < 0 || pos + 1 >= history.length}
                    onClick={() => open(history[pos + 1]!.id)}
                    aria-label={l("다음", "Next")}
                  >
                    <ChevronDown />
                  </button>
                </>
              )}
              {focus || pane !== "activity" ? (
                <button onClick={close} aria-label={l("닫기", "Close")}>
                  {focus && pane !== "activity" ? <ArrowLeft /> : <X />}
                </button>
              ) : (
                <button
                  className="sf-all"
                  aria-label={l("모두 보기", "See all")}
                  onClick={() => show("find")}
                >
                  {l("모두 보기", "See all")}
                  <b>{filtered.length}</b>
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
            {msg && pane === "mine" && !focus && <output className="sf-call">{msg}</output>}
            {inForm ? (
              <TaskForm
                initial={pane === "edit" ? focus?.task : undefined}
                space={space === "personal" ? "personal" : "work"}
                personal={book.personal}
                save={save}
                l={l}
                busy={busy}
              />
            ) : focus ? (
              detail(focus)
            ) : pane === "settings" ? (
              settings
            ) : pane === "sources" && sources ? (
              <SourceForm
                globalBot={
                  hub.state.profiles.find((p) => p.provider === "orca" && !p.project)?.name
                }
                initial={{
                  ...sources,
                  manage: managed,
                  writeLocked: hub.state.writeLocked ?? !!sources.writeLocked,
                }}
                first={false}
                l={l}
                onApply={async (values) => {
                  await configure(values);
                  replies.current.clear();
                  await hub.dispatch({ op: "state" });
                  filterBy("");
                  show("activity");
                  refresh();
                }}
              />
            ) : (
              <>
                {pane === "find" && (
                  <input
                    aria-label={header.find}
                    className="sf-search"
                    placeholder={l("제목, 내용, AI 이름 검색", "Search titles, notes and AI names")}
                    value={term}
                    onChange={(e) => search(e.target.value)}
                  />
                )}
                {pane === "find" && term.trim() && space !== "personal" && index.byId.size > 0 && (
                  <button className="sf-soft kb-inspect" onClick={() => setReader({ term })}>
                    <BookOpen />
                    {l("모든 기록에서 검색", "Search all records")}
                  </button>
                )}
                {pane === "mine" && (
                  <div className="sf-turn-title">
                    <strong>{l("지금 할 일", "Needs your attention")}</strong>
                    <small>{l("모든 출처", "All sources")}</small>
                  </div>
                )}
                {pane === "activity" && away.changed.length > 0 && (
                  <div className="activity-away">
                    <button
                      onClick={() => {
                        show("find");
                        catchUp(true);
                      }}
                    >
                      {l("자리를 비운 사이 ", "While away · ")}
                      {away.changed.length}
                      {l("건", " updates")} <ArrowRight />
                    </button>
                    <button
                      aria-label={l("변경 요약 닫기", "Dismiss changes")}
                      onClick={away.clear}
                    >
                      <X />
                    </button>
                  </div>
                )}
                {pane === "find" && catchup && (
                  <button className="sf-soft" onClick={() => catchUp(false)}>
                    {l("전체 기록 보기", "Show all records")}
                  </button>
                )}
                {(pane === "activity" || (pane === "mine" && !mine.length && ready.length > 0)) && (
                  <RecentAnswers rows={outcomes} select={showResult} l={l} now={now} />
                )}
                {pane === "activity" &&
                  follow.uncertain &&
                  space !== "personal" &&
                  (!filter || filter === "codex") && (
                    <small className="sf-note">
                      {l(
                        "다녀온 Codex 작업의 종료를 확인할 수 없어요. 원래 창에서 확인하세요.",
                        "A visited Codex turn could not be verified. Check the original window.",
                      )}
                    </small>
                  )}
                {pane === "activity" && step && !firstProject && !loading && (
                  <ProjectStep step={step} />
                )}
                {space !== "personal" &&
                  manager &&
                  offerTracking &&
                  ((pane === "activity" && reviewLink) || pane === "mine") && (
                    <SlackTracking
                      p={manager}
                      l={l}
                      setupOnly
                      {...(pane === "activity" ? { dismiss: () => offerReview(false) } : {})}
                    />
                  )}
                {!list.length &&
                  !(
                    pane === "activity" &&
                    ((step && !firstProject) || filtered.length || outcomes.length)
                  ) && (
                    <p className="sf-note">
                      {pane === "mine"
                        ? broken || partial
                          ? l(
                              "확인된 질문이 없어요. 미확인 출처를 확인하세요.",
                              "No confirmed waits. Some sources are incomplete.",
                            )
                          : ready.length
                            ? l("기다리는 질문은 없어요.", "No questions waiting.")
                            : l(
                                "지금 확인할 일이 없어요.",
                                "Nothing needs your attention right now.",
                              )
                        : l("표시할 기록이 없어요.", "No records to show.")}
                    </p>
                  )}
                {(!!list.length || previewing) && (
                  <div className="sf-events" ref={activity.ref}>
                    {list.map((t) => (
                      <button
                        key={t.id}
                        title={displayTitle(t)}
                        onClick={() => open(t.id)}
                        onPointerEnter={() => light(t.id)}
                        onPointerLeave={() => light("")}
                        onFocus={() => light(t.id)}
                        onBlur={() => light("")}
                      >
                        <time>{updatedTime(previewing ? activityTime(t) : t.updated, now)}</time>
                        <i className={t.stage} />
                        <span>
                          <b>{displayTitle(t)}</b>
                          {t.interview && !previewing && (
                            <small>
                              {t.interview
                                .map((e) => e.interview?.number + ". " + e.title)
                                .join(" · ")}
                            </small>
                          )}
                          <small>
                            {spaceName(t.space)} · {managerFor(t)?.name ?? t.agents[0] ?? origin(t)}
                            {pane === "mine" &&
                            t.live?.questions?.length &&
                            (!t.id.startsWith("job:") || answerable(t, index.byId.get(t.id)))
                              ? l(
                                  " · 질문 " + t.live.questions.length + "개",
                                  " · " +
                                    t.live.questions.length +
                                    (t.live.questions.length === 1 ? " question" : " questions"),
                                )
                              : " · " + label(t)}
                          </small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {pane === "mine" &&
                  space !== "personal" &&
                  sources?.orca &&
                  presence.identity.status === "connected" &&
                  presence.identity.slack && (
                    <AutomationResults
                      l={l}
                      en={en}
                      key={sources.profile}
                      drafts={replies.current}
                    />
                  )}
                {pane === "mine" && space !== "personal" && handled.length > 0 && (
                  <details className="sf-review-later">
                    <summary>
                      <ChevronRight />
                      <strong>{l("답변 처리한 질문", "Answered questions")}</strong>
                      <b>{handled.length}</b>
                    </summary>
                    <small>
                      {l(
                        "아직 원본에 남아 있는 질문만 표시합니다. 되돌려도 메시지를 보내지 않습니다.",
                        "Only questions still at the source appear here. Restoring sends nothing.",
                      )}
                    </small>
                    <div className="sf-recent-answers">
                      {handled.map((q) => (
                        <div key={q.stamp}>
                          <div>
                            {q.title}
                            <small>
                              {q.automatic
                                ? l("Slack · 답변 확인", "Slack · Reply confirmed")
                                : l("직접 표시", "Marked by you")}
                            </small>
                          </div>
                          <button
                            className="sf-soft"
                            onClick={() => void markReply(q.id, q.stamp, false)}
                          >
                            {l("되돌리기", "Undo")}
                          </button>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                {pane === "mine" && space !== "personal" && reviewCount > 0 && (
                  <details className="sf-review-later">
                    <summary>
                      <ChevronRight />
                      <strong>{l("나중에 검토", "Review later")}</strong>
                      <b>{reviewCount}</b>
                    </summary>
                    {learningCount > 0 && (
                      <section className="kb-links sf-review-group">
                        <h4>
                          {l("지식 검토", "Knowledge review")}
                          <span>{learningCount}</span>
                        </h4>
                        {[...queue.pending, ...revisits].map((e) => (
                          <button
                            key={e.id}
                            onClick={() =>
                              managed
                                ? learn({ ...emptySeed(), entry: e })
                                : setReader({ id: e.id })
                            }
                          >
                            <span>
                              <b>{e.title}</b>
                              <small>
                                {!managed
                                  ? l("읽기 전용", "Read only")
                                  : e.kind === "inbox"
                                    ? l("다음에도 쓸까요?", "Keep for next time?")
                                    : l("내용을 다시 확인해 주세요", "Review before reusing")}
                              </small>
                            </span>
                            <ArrowRight />
                          </button>
                        ))}
                        {hints.map((h) => (
                          <div className="sf-lesson-prompt" key={h.task.id}>
                            <small>{h.title}</small>
                            <strong>
                              {l("다음에도 적용할 내용인가요?", "Would this help next time?")}
                            </strong>
                            <p>{h.text}</p>
                            <div className="sf-actions">
                              <button className="sf-solid" onClick={() => learn(h)}>
                                {l("정리하기", "Review")}
                              </button>
                              <button disabled={busy} onClick={() => void skipLesson(h.task)}>
                                {l("이번만", "Just once")}
                              </button>
                            </div>
                          </div>
                        ))}
                      </section>
                    )}
                    {candidates.length > 0 && (
                      <section className="kb-links sf-review-group">
                        <h4>
                          {l("다음에도 쓸까요?", "Remember for next time?")}
                          <span>{candidates.length}</span>
                        </h4>
                        {candidates.map(({ p, r }) => (
                          <button
                            key={r.id}
                            onClick={() => openDesk({ id: p.id, tab: "review", record: r.id })}
                          >
                            <span>
                              <b>
                                {r.status === "rule" ? l("계속 사용할까요? ", "Keep using? ") : ""}
                                {r.question ?? r.text}
                              </b>
                              <small>
                                <AgentMark profile={p} small /> {p.name} · {p.project}
                              </small>
                            </span>
                            <ArrowRight />
                          </button>
                        ))}
                      </section>
                    )}
                  </details>
                )}
              </>
            )}
            {desktop && pane === "mine" && !focus && (
              <NotificationSettings compact l={l} linked={!!(sources?.orca || sources?.ledgers)} />
            )}
            {msg && (pane !== "mine" || focus) && <output className="sf-call">{msg}</output>}
          </section>
        </div>
      )}
      <div className="sf-foot">
        {showManual && (
          <button onClick={() => show("new")} className="sf-add" disabled={readOnly}>
            <Plus />
            {header.new}
          </button>
        )}
        {desktop && (
          <button
            onClick={refresh}
            disabled={query.isFetching}
            aria-label={l("새로고침", "Refresh")}
          >
            <RefreshCw size={15} />
            <span>
              {query.isFetching && !enabled
                ? l("동기화 중", "Updating")
                : sync
                  ? l("최근 동기화", "Last sync") +
                    " " +
                    new Date(sync).toLocaleTimeString("en-GB", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })
                  : l("새로고침", "Refresh")}
            </span>
          </button>
        )}
        <button
          className="sf-result-open"
          onClick={() => (resultKey === null ? showResult("") : show("activity"))}
          aria-pressed={resultKey !== null}
        >
          <ListChecks />
          {l("결과 확인", "Review results")} {ready.length}
        </button>
        <button className="sf-completed" onClick={() => show("done")}>
          {l("완료", "Done")} {done.length}
        </button>
        <button
          onClick={motion.toggle}
          disabled={motion.reduced}
          aria-label={
            motion.paused ? l("움직임 재생", "Resume motion") : l("움직임 멈추기", "Pause motion")
          }
        >
          {motion.paused ? <Play /> : <Pause />}
        </button>
      </div>
      {example && <Example l={l} close={() => preview(false)} />}
      {seed && managed && (
        <LearningDialog
          hub={hub}
          seed={seed}
          l={l}
          close={() => learn(null)}
          done={async (id) => {
            if (seed.task) await skipLesson(seed.task);
            await Promise.all([query.refetch(), hub.dispatch({ op: "state" })]);
            learn(null);
            if (id) setReader({ id });
            else if (reader) setReader({ shelf: "inbox" });
          }}
        />
      )}
    </div>
  );
  return (
    <RepeatCounts.Provider value={recurrence(marks, now)}>
      <OrcaContext.Provider value={presence}>{view}</OrcaContext.Provider>
    </RepeatCounts.Provider>
  );
}
