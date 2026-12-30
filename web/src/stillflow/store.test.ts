import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { request } from "@/desktop/bridge";

import { parseBook } from "./model";
import {
  damagedKey,
  inspectLibrary,
  LibraryLocked,
  libraryLocked,
  previousKey,
  readBook,
  restoreLibrary,
  salvage,
  storeKey,
  writeBook,
} from "./store";

// Made-up records only. Nothing leaves this test's own storage.
const env = vi.hoisted(() => ({ desktop: false }));
vi.mock("@/desktop/bridge", () => ({
  get desktop() {
    return env.desktop;
  },
  request: vi.fn(),
}));
// A storage of this test's own. A key can be refused to act out a full disk.
function memory(refuse: (key: string) => boolean = () => false): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key: string) => items.get(key) ?? null,
    key: (index: number) => [...items.keys()][index] ?? null,
    removeItem: (key: string) => void items.delete(key),
    setItem(key: string, value: string) {
      if (refuse(key)) throw new Error("QuotaExceededError");
      items.set(key, String(value));
    },
  };
}
const task = (n: number, extra: Record<string, unknown> = {}) => ({
  id: "sf:" + n,
  title: "Task " + n,
  space: "work",
  agent: null,
  stage: "reply",
  created: 100,
  updated: 200 + n,
  note: "",
  answer: "",
  future: { kept: [n] },
  ...extra,
});
// Unknown fields, a list and an object among them, travel with the records.
const text = (tasks: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    language: "en",
    theme: "dark",
    personal: true,
    results: [{ key: "k", at: 1 }],
    later: { a: [1, 2] },
    tasks,
    ...extra,
  });
const keys = () =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "").sort();
const kept = () => keys().filter((key) => key.startsWith(damagedKey));
const ids = (raw: string | null) => parseBook(raw).tasks.map((t) => t.id);
const healthy = text([task(1), task(2)]);
const broken = text([task(1), task(2, { updated: null }), task(3)]);

beforeEach(async () => {
  env.desktop = false;
  vi.stubGlobal("localStorage", memory());
  vi.mocked(request).mockReset();
  await readBook();
});
afterEach(() => vi.unstubAllGlobals());

it("opens a first run as an empty library and writes nothing", async () => {
  const book = await readBook();
  expect(book.tasks).toEqual([]);
  expect(book.personal).toBe(false);
  expect(book.language).toBe("en");
  expect(libraryLocked()).toBe(false);
  expect(keys()).toEqual([]);
  const report = await inspectLibrary();
  expect(report).toMatchObject({ state: "ok", copies: [], kept: 0, original: null });
  expect(keys()).toEqual([]);
});

it("retains explicit display preferences and legacy personal records", async () => {
  for (const personal of [true, false]) {
    localStorage.setItem(storeKey, text([task(1, { space: "personal" })], { personal }));
    const book = await readBook();
    expect(book.personal).toBe(personal);
    expect(book.tasks[0]?.space).toBe("personal");
  }
});

it("keeps the last healthy content beside each changed save, extra fields and all", async () => {
  const one = parseBook(text([task(1)]));
  const two = parseBook(healthy);
  await writeBook(one);
  expect(localStorage.getItem(storeKey)).toBe(JSON.stringify(one));
  expect(localStorage.getItem(previousKey)).toBeNull();
  await writeBook(one);
  expect(localStorage.getItem(previousKey)).toBeNull();
  await writeBook(two);
  expect(localStorage.getItem(previousKey)).toBe(JSON.stringify(one));
  await writeBook(two);
  expect(localStorage.getItem(previousKey)).toBe(JSON.stringify(one));
  const saved = JSON.parse(localStorage.getItem(storeKey) ?? "") as Record<string, unknown>;
  expect(saved).toMatchObject({ results: [{ key: "k", at: 1 }], later: { a: [1, 2] } });
  expect(saved["tasks"]).toMatchObject([{ future: { kept: [1] } }, { future: { kept: [2] } }]);
  expect(kept()).toEqual([]);
  expect(request).not.toHaveBeenCalled();
});

it("stops writing, not reading, when one record is unreadable", async () => {
  localStorage.setItem(storeKey, broken);
  localStorage.setItem(previousKey, healthy);
  await expect(readBook()).rejects.toThrow();
  expect(libraryLocked()).toBe(true);
  await expect(writeBook(parseBook(healthy))).rejects.toBeInstanceOf(LibraryLocked);
  expect(localStorage.getItem(storeKey)).toBe(broken);
  expect(localStorage.getItem(previousKey)).toBe(healthy);

  const report = await inspectLibrary();
  expect(report.state).toBe("damaged");
  expect(report.original).toBe(broken);
  expect(report.copies.map((c) => [c.kind, c.book.tasks.length, c.unreadable.length])).toEqual([
    ["current", 2, 1],
    ["previous", 2, 0],
  ]);
  const [current, previous] = report.copies;
  expect(current?.unreadable).toEqual([{ index: 1, title: "Task 2", personal: false }]);
  expect(current?.book.tasks.map((t) => t.id)).toEqual(["sf:1", "sf:3"]);
  expect(report.safe).toEqual(current?.book);
  expect(JSON.parse(current?.value ?? "")).toMatchObject({
    theme: "dark",
    results: [{ key: "k", at: 1 }],
    later: { a: [1, 2] },
    tasks: [{ future: { kept: [1] } }, { future: { kept: [3] } }],
  });
  expect(current?.reset).toEqual([]);
  expect(previous?.value).toBe(healthy);
  // Looking changes nothing.
  expect(keys()).toEqual([previousKey, storeKey].sort());
  expect(libraryLocked()).toBe(true);
});

it("restores only the previewed copy and keeps the original byte for byte", async () => {
  localStorage.setItem(storeKey, broken);
  localStorage.setItem(previousKey, healthy);
  await expect(readBook()).rejects.toThrow();
  const report = await inspectLibrary();
  const copy = report.copies[0];
  if (!copy) throw new Error("No copy");
  expect(await restoreLibrary(report, copy)).toBe("restored");
  expect(localStorage.getItem(storeKey)).toBe(copy.value);
  expect(ids(localStorage.getItem(storeKey))).toEqual(["sf:1", "sf:3"]);
  expect(kept()).toHaveLength(1);
  expect(localStorage.getItem(kept()[0] ?? "")).toBe(broken);
  expect(localStorage.getItem(previousKey)).toBe(healthy);
  expect(libraryLocked()).toBe(false);
  expect((await readBook()).tasks).toHaveLength(2);
  expect((await inspectLibrary()).kept).toBe(1);
  // Saving works again, and the restored content becomes the earlier copy.
  await writeBook(parseBook(healthy));
  expect(localStorage.getItem(previousKey)).toBe(copy.value);
  expect(localStorage.getItem(kept()[0] ?? "")).toBe(broken);
});

it("refuses a restore when the records changed after the preview", async () => {
  localStorage.setItem(storeKey, broken);
  localStorage.setItem(previousKey, healthy);
  const report = await inspectLibrary();
  const other = text([task(9, { stage: "lost" })]);
  localStorage.setItem(storeKey, other);
  const copy = report.copies[1];
  if (!copy) throw new Error("No copy");
  expect(await restoreLibrary(report, copy)).toBe("stale");
  expect(localStorage.getItem(storeKey)).toBe(other);
  expect(kept()).toEqual([]);
  // Content that would not open is never written, whatever it is called.
  expect(await restoreLibrary(report, { ...copy, value: other })).toBe("invalid");
  expect(localStorage.getItem(storeKey)).toBe(other);
});

it("treats missing records beside an earlier copy as a loss, not a first run", async () => {
  localStorage.setItem(previousKey, healthy);
  await expect(readBook()).rejects.toThrow();
  await expect(writeBook(parseBook(healthy))).rejects.toBeInstanceOf(LibraryLocked);
  expect(localStorage.getItem(storeKey)).toBeNull();
  const report = await inspectLibrary();
  expect(report.state).toBe("lost");
  expect(report.safe.tasks).toEqual([]);
  expect(report.copies.map((c) => c.kind)).toEqual(["previous"]);
  const copy = report.copies[0];
  if (!copy) throw new Error("No copy");
  expect(await restoreLibrary(report, copy)).toBe("restored");
  expect(localStorage.getItem(storeKey)).toBe(healthy);
  expect(kept()).toEqual([]);
});

it("offers an empty start only when nothing is readable", async () => {
  localStorage.setItem(storeKey, "not data");
  await expect(readBook()).rejects.toThrow();
  const report = await inspectLibrary("ko");
  expect(report.state).toBe("damaged");
  expect(report.copies.map((c) => c.kind)).toEqual(["empty"]);
  expect(report.safe).toMatchObject({ language: "ko", tasks: [] });
  const copy = report.copies[0];
  if (!copy) throw new Error("No copy");
  expect(await restoreLibrary(report, copy)).toBe("restored");
  expect(parseBook(localStorage.getItem(storeKey))).toMatchObject({ language: "ko", tasks: [] });
  expect(localStorage.getItem(kept()[0] ?? "")).toBe("not data");
});

it("returns unreadable settings to their defaults without dropping records", async () => {
  const odd = text([task(1), task(2)], { theme: "blue", personal: "yes" });
  localStorage.setItem(storeKey, odd);
  await expect(readBook()).rejects.toThrow();
  const report = await inspectLibrary();
  const copy = report.copies[0];
  expect(copy?.reset.sort()).toEqual(["personal", "theme"]);
  expect(copy?.unreadable).toEqual([]);
  expect(copy?.book).toMatchObject({ theme: "system", personal: true, language: "en" });
  expect(copy?.book.tasks).toHaveLength(2);
  expect(JSON.parse(copy?.value ?? "")).toMatchObject({ later: { a: [1, 2] } });
});

it("never saves over records that broke after they were opened", async () => {
  localStorage.setItem(storeKey, healthy);
  const book = await readBook();
  expect(libraryLocked()).toBe(false);
  localStorage.setItem(storeKey, broken);
  await expect(writeBook({ ...book, theme: "light" })).rejects.toBeInstanceOf(LibraryLocked);
  expect(localStorage.getItem(storeKey)).toBe(broken);
  expect(localStorage.getItem(previousKey)).toBeNull();
  expect(libraryLocked()).toBe(true);
});

it("keeps saving when there is no room for the earlier copy", async () => {
  vi.stubGlobal(
    "localStorage",
    memory((key) => key === previousKey),
  );
  await writeBook(parseBook(text([task(1)])));
  await writeBook(parseBook(healthy));
  expect(ids(localStorage.getItem(storeKey))).toEqual(["sf:1", "sf:2"]);
  expect(localStorage.getItem(previousKey)).toBeNull();
});

it("replaces nothing when the original cannot be kept or the copy cannot be written", async () => {
  let full = "";
  vi.stubGlobal(
    "localStorage",
    memory((key) => key.startsWith(full)),
  );
  full = "none";
  localStorage.setItem(storeKey, broken);
  localStorage.setItem(previousKey, healthy);
  const report = await inspectLibrary();
  const copy = report.copies[0];
  if (!copy) throw new Error("No copy");
  full = damagedKey;
  await expect(restoreLibrary(report, copy)).rejects.toThrow();
  expect(localStorage.getItem(storeKey)).toBe(broken);
  expect(kept()).toEqual([]);
  full = storeKey;
  await expect(restoreLibrary(report, copy)).rejects.toThrow();
  expect(localStorage.getItem(storeKey)).toBe(broken);
  expect(localStorage.getItem(previousKey)).toBe(healthy);
  // The extra copy made a moment earlier is not left behind.
  expect(kept()).toEqual([]);
});

it("leaves reading, saving and restoring to the Mac app on the desktop", async () => {
  env.desktop = true;
  const disk = { current: null as string | null, stores: [] as string[] };
  vi.mocked(request).mockImplementation((async (
    command: string,
    values: Record<string, unknown> = {},
  ) => {
    if (command === "library") return disk.current;
    if (command === "store") return disk.stores.push(String(values["value"])) > 0;
    if (command === "inspectLibrary")
      return {
        state: disk.current === null ? "missing" : "damaged",
        stamp: "stamp-1",
        current: disk.current,
        previous: healthy,
        previousAt: 1_800_000_000_000,
        preserved: 2,
      };
    if (command === "restoreLibrary") return values["stamp"] === "stamp-1" ? "restored" : "stale";
    throw new Error("Unexpected command: " + command);
  }) as typeof request);

  expect((await readBook()).tasks).toEqual([]);
  disk.current = healthy;
  const book = await readBook();
  await writeBook(book);
  expect(disk.stores).toEqual([JSON.stringify(book)]);

  disk.current = broken;
  await expect(readBook()).rejects.toThrow();
  await expect(writeBook(book)).rejects.toBeInstanceOf(LibraryLocked);
  expect(disk.stores).toHaveLength(1);
  const report = await inspectLibrary();
  expect(report).toMatchObject({ state: "damaged", kept: 2, stamp: "stamp-1" });
  expect(report.copies.map((c) => [c.kind, c.book.tasks.length, c.savedAt])).toEqual([
    ["current", 2, null],
    ["previous", 2, 1_800_000_000_000],
  ]);
  const copy = report.copies[0];
  if (!copy) throw new Error("No copy");
  expect(await restoreLibrary({ ...report, stamp: "old" }, copy)).toBe("stale");
  expect(libraryLocked()).toBe(true);
  expect(await restoreLibrary(report, copy)).toBe("restored");
  expect(request).toHaveBeenLastCalledWith("restoreLibrary", {
    value: copy.value,
    stamp: "stamp-1",
  });
  expect(libraryLocked()).toBe(false);
  // The browser's own storage is not used beside the Mac app's file.
  expect(keys()).toEqual([]);
});

it("salvages nothing from another format", () => {
  expect(salvage("not data")).toBeNull();
  expect(salvage("[]")).toBeNull();
  expect(salvage(text([task(1)], { version: 2 }))).toBeNull();
  expect(salvage(text([], { tasks: "none" }))).toBeNull();
  expect(
    salvage(text([task(1), null, 7, task(4, { id: "job:4", space: "personal" })])),
  ).toMatchObject({
    book: { tasks: [{ id: "sf:1" }] },
    unreadable: [
      { index: 1, title: null, personal: true },
      { index: 2, title: null, personal: true },
      { index: 3, title: "Task 4", personal: true },
    ],
  });
});
