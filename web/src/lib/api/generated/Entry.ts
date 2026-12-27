import type { Kind } from "./Kind";

export type Entry = {
  id: string;
  kind: Kind;
  title: string;
  status: string;
  at: number | null;
  info: Array<string>;
  links: Array<string>;
  slackUrls?: Array<string>;
  next: number | null;
};
