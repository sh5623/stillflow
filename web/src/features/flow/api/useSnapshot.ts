import { useQuery } from "@tanstack/react-query";
import { desktop, request } from "@/desktop/bridge";
import type { Snapshot } from "@/lib/api/generated/Snapshot";

export const flowKeys = { snapshot: () => ["stillflow", "snapshot"] as const };
export function useSnapshot() {
  return useQuery<Snapshot>({
    queryKey: flowKeys.snapshot(),
    queryFn: async () => JSON.parse(await request<string>("snapshot")) as Snapshot,
    enabled: desktop,
    refetchInterval: 15000,
    staleTime: 5000,
    gcTime: 0,
    refetchOnWindowFocus: true,
  });
}
