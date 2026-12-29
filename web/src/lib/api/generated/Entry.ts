import type { Kind } from "./Kind";

export type Entry = {
  id: string;
  kind: Kind;
  title: string;
  status: string;
  at: number | null;
  info: Array<string>;
  body?: string;
  context?: string;
  question?: string;
  replyEvent?: string;
  linkedEvent?: string;
  interview?: {
    batch: number;
    number: number;
    total: number;
    stamp?: string;
    handled?: boolean;
    route?: string;
  };
  answer?: string;
  recommended?: string;
  options?: string[];
  appliedTo?: string;
  verifiedAt?: number;
  projects?: string[];
  links: Array<string>;
  slackUrls?: Array<string>;
  next: number | null;
};
