import type { Entry } from "@/lib/api/generated/Entry";
export function needsOwner(e: Entry) {
  return (
    (e.kind === "job" && e.status === "needs_you") ||
    (e.kind === "decision" && ["blocking", "asked"].includes(e.status))
  );
}
