import type { LiveRow } from "./LiveRow";

export type Pulse = {
  checked: number;
  rows: Array<LiveRow>;
  unavailable: Array<string>;
  limited: boolean;
};
