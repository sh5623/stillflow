export type LiveRow = {
  id: string;
  questionKey?: string;
  slackRoute?: string;
  threadContext?: string;
  approval?: boolean;
  client?: "terminal" | "codex-app" | "claude-app";
  title: string;
  project: string;
  agents: Array<string>;
  sources: Array<string>;
  questions?: { title: string; options: string[]; recommended?: number[] }[];
  state: string;
  started: number | null;
  updated: number;
};
