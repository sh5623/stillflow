import type { LiveRow } from "./LiveRow";

export type Pulse = {
  checked: number;
  scope?: string;
  answered?: {
    id: string;
    at: number;
    key: string;
    delivery: NonNullable<LiveRow["delivery"]>;
    threadResult?: LiveRow["threadResult"];
  }[];
  handled?: { id: string; stamp: string; title: string; automatic: boolean }[];
  rows: Array<LiveRow>;
  unavailable: Array<string>;
  limited: boolean;
  orcaLimited?: boolean;
  codexCoverage?: { inspected: number; excluded: number; unreadable: number; unresolved: number };
};
