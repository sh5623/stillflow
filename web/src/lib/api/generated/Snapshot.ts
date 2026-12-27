import type { Entry } from "./Entry";
export interface Snapshot {
  checked: number;
  entries: Entry[];
  unavailable: string[];
  traces: {
    job: string;
    created: number | null;
    request: string | null;
    goal: string | null;
    branches: { worker: string; agent: string | null; report: string | null }[];
  }[];
  flow: never[];
}
