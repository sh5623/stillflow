import { Clock3 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { duration, elapsedOrigin } from "./boardOrder";
import type { Item, Translate } from "./model";

// Share a single wall clock. Updating the timers should never reconcile the
// searchable history, re-sort rows, or make another request to the collector.
const listeners = new Set<() => void>();
let timer: number | undefined;
const seconds = () => Math.floor(Date.now() / 1000);
function tick() {
  for (const update of listeners) update();
}
function sync() {
  window.clearInterval(timer);
  if (!document.hidden) {
    tick();
    timer = window.setInterval(tick, 1000);
  }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    document.addEventListener("visibilitychange", sync);
    sync();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    }
  };
}
export function Elapsed({ item, t }: { item: Item; t: Translate }) {
  const now = useSyncExternalStore(subscribe, seconds) * 1000;
  const origin = elapsedOrigin(item, now);
  if (!origin) return null;
  const label = {
    task: t("작업 시작", "Task started"),
    session: t("세션 시작", "Session started"),
    seen: t("첫 감지", "First detected"),
  }[origin.kind];
  const prefix = { task: "", session: t("세션 ", "Session "), seen: t("감지 ", "Seen ") }[
    origin.kind
  ];
  const delta = Math.max(0, Math.floor((now - origin.at) / 1000));
  const text = duration(delta, t);
  const orderAt = item.sessionStarted || item.firstSeen;
  const title = [
    label + " · " + new Date(origin.at).toLocaleString(),
    orderAt && origin.kind === "task"
      ? (item.sessionStarted ? t("세션 생성", "Session created") : t("첫 감지", "First detected")) +
        " · " +
        new Date(orderAt).toLocaleString()
      : null,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <time
      className="elapsed"
      title={title}
      dateTime={"PT" + delta + "S"}
      aria-label={label + " · " + text + t(" 경과", " elapsed")}
    >
      <Clock3 aria-hidden="true" />
      {prefix + text}
    </time>
  );
}
