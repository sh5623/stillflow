import { desktop, request } from "@/desktop/bridge";

import { parseBook, type Book } from "./model";

export const storeKey = "stillflow.library.v1";
export async function readBook() {
  const raw = desktop ? await request<string | null>("library") : localStorage.getItem(storeKey);
  const book = parseBook(raw);
  if (raw === null) book.language = navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en";
  return book;
}
export async function writeBook(book: Book) {
  const value = JSON.stringify(book);
  if (desktop) await request("store", { value });
  else localStorage.setItem(storeKey, value);
}

export type SourceSettings = {
  installed?: ("claude" | "codex")[];
  botNames?: Record<string, string>;
  learningSetup?: {
    token: string;
    provider: "claude" | "codex";
    inputs: ("claude" | "codex")[];
    model: string;
    effort: string;
  };
  useExisting?: boolean;
  claude: boolean;
  codex: boolean;
  orcaAgents: boolean;
  threadChecks?: boolean;
  orca: boolean;
  profile: string;
  ledgers: boolean;
  folder: string;
  manage?: boolean;
  fresh?: boolean;
  writeLocked?: boolean;
  profiles: string[];
  configured: boolean;
  cli: boolean;
};
export const readSources = () => request<SourceSettings>("sources");
export class SetupCancelled extends Error {}
