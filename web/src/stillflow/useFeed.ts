import { useEffect, useState } from "react";
import { desktop, request } from "../desktop/bridge";
import { snapshot, type Feed, type Settings } from "./model";

type Reading = { feed?: Feed; failed?: boolean };

export function useFeed(settings: Settings) {
  const [reading, setReading] = useState<Reading>({});
  useEffect(() => {
    if (!desktop || !settings.configured || !Object.values(settings.providers).some(Boolean))
      return;
    let stopped = false;
    let polling = false;
    let timer: number;
    async function refresh() {
      if (stopped || polling || document.hidden) return;
      clearTimeout(timer);
      polling = true;
      try {
        const raw = await request<string>("live");
        if (!stopped) setReading({ feed: snapshot(raw, settings.providers) });
      } catch {
        if (!stopped) setReading({ failed: true });
      } finally {
        polling = false;
        if (!stopped) timer = window.setTimeout(refresh, 3000);
      }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("stillflow-your-turn", refresh);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("stillflow-your-turn", refresh);
    };
  }, [settings]);
  return reading;
}
