export type LiveRow = {
  id: string;
  title: string;
  project: string;
  agents: Array<string>;
  sources: Array<string>;
  questions?: { title: string; options: string[]; recommended?: number[] }[];
  state: string;
  started: number | null;
  updated: number;
};
