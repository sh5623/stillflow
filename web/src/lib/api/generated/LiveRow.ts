export type LiveRow = {
  id: string;
  title: string;
  project: string;
  agents: Array<string>;
  sources: Array<string>;
  state: string;
  started: number | null;
  updated: number;
};
