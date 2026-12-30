import { desktop, request } from "@/desktop/bridge";

import { blank, parseBook, type Book } from "./model";

export const storeKey = "stillflow.library.v1";
// The browser keeps the same things the Mac app keeps as files: the last
// healthy copy, and every original that a restore replaced.
export const previousKey = "stillflow.library.previous.v1";
export const previousAtKey = "stillflow.library.previous.at";
export const damagedKey = "stillflow.library.damaged.";

export class LibraryLocked extends Error {
  constructor() {
    super("Stillflow library is read-only until it is recovered");
  }
}
// Saved records that did not open are never written over from this page.
let locked = false;
export const libraryLocked = () => locked;

const firstLanguage = (): Book["language"] =>
  navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en";
const opens = (raw: string) => {
  try {
    return parseBook(raw);
  } catch {
    return null;
  }
};

export async function readBook() {
  try {
    const raw = desktop ? await request<string | null>("library") : localStorage.getItem(storeKey);
    // Nothing saved beside an earlier copy is a loss, not a first run.
    if (raw === null && !desktop && localStorage.getItem(previousKey) !== null)
      throw new Error("Missing Stillflow file");
    const book = parseBook(raw);
    if (raw === null) {
      book.language = firstLanguage();
      // A new installation has no personal records. Never override an existing
      // library or change the defaults used to salvage a damaged one.
      book.personal = false;
    }
    locked = false;
    return book;
  } catch (error) {
    locked = true;
    throw error;
  }
}
export async function writeBook(book: Book) {
  if (locked) throw new LibraryLocked();
  const value = JSON.stringify(book);
  if (desktop) {
    await request("store", { value });
    return;
  }
  const current = localStorage.getItem(storeKey);
  if (current === null ? localStorage.getItem(previousKey) !== null : !opens(current)) {
    locked = true;
    throw new LibraryLocked();
  }
  if (current !== null && current !== value) {
    try {
      localStorage.setItem(previousKey, current);
      localStorage.setItem(previousAtKey, String(Date.now()));
    } catch {
      // A failed copy keeps the earlier one. It must not cost the owner this edit.
    }
  }
  localStorage.setItem(storeKey, value);
}

export type Unreadable = { index: number; title: string | null; personal: boolean };
export type RecoveryCopy = {
  kind: "current" | "previous" | "empty";
  book: Book;
  // Exactly what a restore writes.
  value: string;
  // Records left out, and settings that return to their defaults.
  unreadable: Unreadable[];
  reset: string[];
  savedAt: number | null;
};
export type LibraryReport = {
  state: "ok" | "lost" | "damaged";
  copies: RecoveryCopy[];
  // What can be shown without writing anything: the readable records, or none.
  safe: Book;
  kept: number;
  original: string | null;
  stamp: string;
};

// The existing parser stays the only judge of a record: each part is offered
// to it alone, so extra fields survive and no rule is repeated here.
const fits = (part: Record<string, unknown>) => !!opens(JSON.stringify({ ...blank(), ...part }));
export function salvage(
  raw: string,
  language = firstLanguage(),
): { book: Book; unreadable: Unreadable[]; reset: string[] } | null {
  let top: Record<string, unknown>;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    top = data as Record<string, unknown>;
  } catch {
    return null;
  }
  const tasks: unknown = top["tasks"];
  if (top["version"] !== 1 || !Array.isArray(tasks)) return null;
  const base: Record<string, unknown> = { ...blank(), language };
  const reset = Object.keys(base).filter((key) => key !== "version" && key !== "tasks");
  for (const [key, value] of Object.entries(top)) {
    if (key === "version" || key === "tasks") continue;
    if (fits({ [key]: value })) {
      base[key] = value;
      if (reset.includes(key)) reset.splice(reset.indexOf(key), 1);
    } else if (!reset.includes(key)) reset.push(key);
  }
  const readable: unknown[] = [];
  const unreadable: Unreadable[] = [];
  tasks.forEach((task: unknown, index) => {
    if (fits({ tasks: [task] })) return readable.push(task);
    const t: Record<string, unknown> =
      task && typeof task === "object" ? (task as Record<string, unknown>) : {};
    const title = t["title"];
    return unreadable.push({
      index,
      title: typeof title === "string" ? title.slice(0, 120) : null,
      personal: t["space"] !== "work",
    });
  });
  const book = opens(JSON.stringify({ ...base, tasks: readable }));
  return book && { book, unreadable, reset };
}

type Found = {
  state: "ok" | "missing" | "damaged";
  stamp: string;
  current: string | null;
  previous: string | null;
  previousAt: number | null;
  preserved: number;
};
async function find(): Promise<Found> {
  if (desktop) {
    const found = await request<Record<string, unknown> | null>("inspectLibrary");
    const state = found?.["state"];
    const stamp = found?.["stamp"];
    if (
      !found ||
      typeof stamp !== "string" ||
      (state !== "ok" && state !== "missing" && state !== "damaged")
    )
      throw new Error("Invalid recovery report");
    const text = (value: unknown) => (typeof value === "string" ? value : null);
    const count = (value: unknown) => (typeof value === "number" ? value : null);
    return {
      state,
      stamp,
      current: text(found["current"]),
      previous: text(found["previous"]),
      previousAt: count(found["previousAt"]),
      preserved: count(found["preserved"]) ?? 0,
    };
  }
  const current = localStorage.getItem(storeKey);
  const at = Number(localStorage.getItem(previousAtKey));
  let preserved = 0;
  for (let i = 0; i < localStorage.length; i++)
    if (localStorage.key(i)?.startsWith(damagedKey)) preserved++;
  return {
    state: current === null ? "missing" : opens(current) ? "ok" : "damaged",
    stamp: "",
    current,
    previous: localStorage.getItem(previousKey),
    previousAt: Number.isFinite(at) && at > 0 ? at : null,
    preserved,
  };
}
// Reads only. Every copy it returns has already passed the parser. The
// language is used only where the saved one cannot be read.
export async function inspectLibrary(language = firstLanguage()): Promise<LibraryReport> {
  const found = await find();
  const empty: Book = { ...blank(), language };
  const copies: RecoveryCopy[] = [];
  const offer = (kind: "current" | "previous", raw: string, savedAt: number | null) => {
    const whole = opens(raw);
    const part = whole ? { book: whole, unreadable: [], reset: [] } : salvage(raw, language);
    if (!part) return null;
    // A healthy copy is restored byte for byte.
    const value = whole && kind === "previous" ? raw : JSON.stringify(part.book);
    if (!copies.some((c) => c.value === value)) copies.push({ kind, ...part, value, savedAt });
    return part.book;
  };
  let state: LibraryReport["state"] = "damaged";
  let safe = empty;
  if (found.current === null) {
    if (found.state === "missing") state = found.previous === null ? "ok" : "lost";
  } else if (found.state === "ok" && opens(found.current)) {
    state = "ok";
    safe = opens(found.current) ?? empty;
  } else safe = offer("current", found.current, null) ?? empty;
  if (state !== "ok") {
    if (found.previous !== null) offer("previous", found.previous, found.previousAt);
    if (!copies.length)
      copies.push({
        kind: "empty",
        book: empty,
        value: JSON.stringify(empty),
        unreadable: [],
        reset: [],
        savedAt: null,
      });
  }
  return {
    state,
    copies,
    safe,
    kept: found.preserved,
    original: found.current,
    stamp: found.stamp,
  };
}
// Writes only the copy that was previewed, and only over the records that
// preview was made from. The original is kept first under its own name.
export async function restoreLibrary(
  report: LibraryReport,
  copy: RecoveryCopy,
): Promise<"restored" | "stale" | "invalid"> {
  if (!opens(copy.value)) return "invalid";
  if (desktop) {
    const result = await request<string>("restoreLibrary", {
      value: copy.value,
      stamp: report.stamp,
    });
    if (result === "restored") locked = false;
    return result === "restored" || result === "stale" ? result : "invalid";
  }
  if (localStorage.getItem(storeKey) !== report.original) return "stale";
  let keptAs: string | null = null;
  if (report.original !== null) {
    const name = damagedKey + new Date().toISOString();
    keptAs = name;
    for (let n = 2; localStorage.getItem(keptAs) !== null; n++) keptAs = name + "-" + n;
    // Without room for the original, nothing is replaced.
    localStorage.setItem(keptAs, report.original);
  }
  try {
    localStorage.setItem(storeKey, copy.value);
  } catch (error) {
    // The original is still in place, so the extra copy is not needed.
    if (keptAs) localStorage.removeItem(keptAs);
    throw error;
  }
  locked = false;
  return "restored";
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
