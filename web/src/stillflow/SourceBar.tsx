import { ChevronDown, ChevronUp, SlidersHorizontal } from "lucide-react";
import { feedTitle, type FeedName } from "./live";
import type { Item } from "./model";
import type { Localize } from "./Forms";

type Props = {
  l: Localize;
  bot?: string | undefined;
  feeds: FeedName[];
  visible: Item[];
  filter: string;
  setFilter: (filter: string) => void;
  busy: boolean;
  failed: boolean;
  unavailable: string[];
  stats: number;
  waiting: number;
  expanded: boolean;
  toggleWaiting: () => void;
  settingsOpen: boolean;
  settings: () => void;
};

// Space selection and source filtering are independent. Filter changes must
// not replace a selected task, its draft, or an open settings form.
export function SourceBar({
  l,
  bot,
  feeds,
  visible,
  filter,
  setFilter,
  busy,
  failed,
  unavailable,
  stats,
  waiting,
  expanded,
  toggleWaiting,
  settingsOpen,
  settings,
}: Props) {
  const broken = failed || !!unavailable.length;
  const title = l("출처 설정", "Source settings");
  return (
    <div className="sf-pulse" data-status={broken ? "offline" : busy ? "connecting" : "on"}>
      {feeds.length > 0 && (
        <>
          <button className="sf-all-sources" aria-pressed={!filter} onClick={() => setFilter("")}>
            {l("전체 출처", "All sources")}
          </button>
          <div
            className="sf-feed-strip"
            role="group"
            aria-label={l("출처 필터", "Filter by source")}
          >
            {feeds.map((k) => {
              const offline = failed || unavailable.includes(k);
              const count = visible.filter(
                (t) =>
                  t.live?.sources.includes(k) && ["running", "issue", "reply"].includes(t.stage),
              ).length;
              return (
                <button
                  key={k}
                  aria-pressed={filter === k}
                  onClick={() => setFilter(filter === k ? "" : k)}
                  className={offline ? "sf-danger" : ""}
                  title={
                    offline ? l("현재 연결을 확인할 수 없습니다.", "Source unavailable") : undefined
                  }
                >
                  {k === "agent" && bot ? <span className="sf-bot-name">{bot}</span> : feedTitle(k)}{" "}
                  <b>{offline ? "!" : count}</b>
                </button>
              );
            })}
          </div>
        </>
      )}
      <span className="sf-total">
        {l("진행 중", "Running")} {stats}
      </span>
      {waiting > 0 && (
        <button className="sf-fold" onClick={toggleWaiting}>
          {expanded ? l("대기 접기", "Hide waiting") : l("대기", "Waiting") + " " + waiting}
          {expanded ? <ChevronUp /> : <ChevronDown />}
        </button>
      )}
      <span className="sf-sync" role="status">
        <i />
        {broken
          ? l("연결 중단", "Offline")
          : busy
            ? l("연결 중", "Connecting")
            : l("실시간", "Live")}
      </span>
      <button
        className="sf-source-settings"
        title={title}
        aria-label={title}
        aria-pressed={settingsOpen}
        onClick={settings}
      >
        <SlidersHorizontal />
        <span>{title}</span>
      </button>
    </div>
  );
}
