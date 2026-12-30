import { useEffect, useState } from "react";
import { desktop, request } from "../desktop/bridge";
import { readHistory } from "./history";
import type { Item, Settings } from "./model";

// Live rows arrive every few seconds. Only reload the archive after a change
// or an explicit retry. A failed archive must not replace live activity.
export function useHistory(enabled: Settings["providers"], revision: number | undefined) {
  const [saved, setSaved] = useState<Item[]>([]);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!desktop || revision === undefined || !Object.values(enabled).some(Boolean)) return;
    let stopped = false;
    async function load() {
      try {
        const data = await request<Parameters<typeof readHistory>[0]>("history");
        if (!stopped) {
          setSaved(readHistory(data, enabled));
          setError(false);
        }
      } catch {
        if (!stopped) setError(true);
      }
    }
    void load();
    return () => {
      stopped = true;
    };
  }, [enabled, revision, attempt]);
  return { saved, error, retry: () => retry((n) => n + 1) };
}
