import { ArrowLeft, ArrowRight, Search, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { historyTime, searchHistory } from "./history";
import { clientLabel, status, type Item, type Translate } from "./model";
import { ProviderIcon } from "./ProviderIcon";

type Props = {
  items: Item[];
  labels: Map<string, string>;
  t: Translate;
  query: string | null;
  change: (query: string | null) => void;
  open: (item: Item) => void;
  hidden: boolean;
  failed: boolean;
  retry: () => void;
};

export function HistoryPanel({
  items,
  labels,
  t,
  query,
  change,
  open,
  hidden,
  failed,
  retry,
}: Props) {
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const seeAll = useRef<HTMLButtonElement>(null);
  const lastOpened = useRef<HTMLButtonElement | null>(null);
  const [slots, setSlots] = useState(4);
  const expanded = query !== null;
  const now = Date.now();
  const results = expanded ? searchHistory(items, query, t) : items.slice(0, slots);
  const heading = expanded ? t("전체 이력", "All activity") : t("작업 이력", "History");
  const find = t("작업명, 프로젝트, 에이전트 검색", "Search tasks, projects, agents");
  useLayoutEffect(() => {
    const node = list.current;
    if (!node || expanded || hidden) return;
    function measure() {
      if (!node) return;
      const height = parseFloat(getComputedStyle(node).getPropertyValue("--record-height"));
      setSlots(Math.min(6, Math.max(1, Math.floor(node.clientHeight / height))));
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, [expanded, hidden]);
  useLayoutEffect(() => {
    if (hidden) return;
    if (lastOpened.current?.isConnected) {
      lastOpened.current.focus({ preventScroll: true });
    } else if (expanded) {
      input.current?.focus();
      input.current?.select();
    }
    lastOpened.current = null;
  }, [hidden, expanded]);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query]);

  function back() {
    change(null);
    window.requestAnimationFrame(() => seeAll.current?.focus());
  }

  return (
    <section
      className={"history-panel" + (expanded ? " expanded" : "")}
      aria-label={heading}
      hidden={hidden}
    >
      <header>
        {expanded && (
          <button
            className="icon-btn"
            aria-label={t("이력으로 돌아가기", "Back to history")}
            onClick={back}
          >
            <ArrowLeft />
          </button>
        )}
        <h2>{heading}</h2>
        <span className="history-count">
          {query?.trim() ? results.length + " / " + items.length : items.length}
        </span>
        {!expanded && (
          <button className="see-all" ref={seeAll} onClick={() => change("")}>
            {t("모두 보기", "See all")}
            <ArrowRight />
          </button>
        )}
      </header>
      {expanded && (
        <div className="history-search">
          <Search />
          <input
            ref={input}
            type="text"
            role="searchbox"
            autoComplete="off"
            spellCheck={false}
            aria-label={find}
            placeholder={find}
            value={query}
            onChange={(e) => change(e.target.value)}
          />
          {query && (
            <button
              className="icon-btn"
              aria-label={t("검색어 지우기", "Clear search")}
              onClick={() => {
                change("");
                input.current?.focus();
              }}
            >
              <X />
            </button>
          )}
        </div>
      )}
      {failed && (
        <div className="history-error" role="status">
          {t("저장된 이력을 읽지 못했어요.", "Saved history unavailable.")}
          <button onClick={retry}>{t("다시 시도", "Retry")}</button>
        </div>
      )}
      <div ref={list} className="history-list">
        {results.length ? (
          results.map((item) => {
            const title = item.title || item.project || clientLabel(item, t);
            const project = item.project !== title ? item.project : "";
            return (
              <button
                className="history-entry"
                key={item.id}
                onClick={(e) => {
                  lastOpened.current = e.currentTarget;
                  open(item);
                }}
              >
                <div className="history-title">
                  <ProviderIcon provider={item.provider} />
                  <strong dir="auto" title={title}>
                    {title}
                  </strong>
                  {labels.has(item.id) && (
                    <span className="session-tag">#{labels.get(item.id)}</span>
                  )}
                  <time title={new Date(item.updated).toLocaleString()}>
                    {historyTime(item.updated, now)}
                  </time>
                </div>
                <div className="history-meta">
                  <span>
                    {clientLabel(item, t)}
                    {project && " / " + project}
                  </span>
                  <span className={"history-status " + item.stage}>{status(item, t)}</span>
                </div>
              </button>
            );
          })
        ) : (
          <div className="history-empty">
            {query?.trim()
              ? t("검색 결과가 없어요.", "No matching tasks.")
              : t("감지한 작업이 여기에 쌓여요.", "Detected tasks will appear here.")}
          </div>
        )}
      </div>
    </section>
  );
}
