import type { LiveRow } from "./LiveRow";

export type Pulse = {
  checked: number;
  handled?: { id: string; stamp: string; title: string; automatic: boolean }[];
  rows: Array<LiveRow>;
  unavailable: Array<string>;
  limited: boolean;
};
