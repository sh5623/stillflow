import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { request } from "@/desktop/bridge";

import { LibraryRecovery } from "./LibraryRecovery";
import { parseBook, type Book } from "./model";
import { damagedKey, previousKey, readBook, storeKey } from "./store";

// Made-up records in this test's own storage. Nothing is sent anywhere.
const env = vi.hoisted(() => ({ desktop: false }));
vi.mock("@/desktop/bridge", () => ({
  get desktop() {
    return env.desktop;
  },
  request: vi.fn(),
}));
// A storage of this test's own.
function memory(): Storage {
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
      items.set(key, String(value));
    },
  };
}
const reload = vi.fn();
const network = vi.fn();
const task = (n: number, extra: Record<string, unknown> = {}) => ({
  id: "sf:" + n,
  title: "Task " + n,
  space: "work",
  agent: null,
  stage: "reply",
  created: 100,
  updated: 1_800_000_000_000 + n,
  note: "",
  answer: "",
  ...extra,
});
const text = (tasks: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    language: "ko",
    theme: "light",
    personal: false,
    results: [{ key: "k", at: 1 }],
    tasks,
    ...extra,
  });
const healthy = text([task(1), task(2)]);
const broken = text([task(1), task(2, { updated: null }), task(3, { space: "personal" })]);
const kept = () =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "").filter((key) =>
    key.startsWith(damagedKey),
  );
const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));
async function show(
  en: boolean,
  run: (node: HTMLDivElement, browsed: Book[]) => Promise<void>,
  dark?: boolean,
) {
  vi.stubGlobal(
    "matchMedia",
    dark === undefined
      ? undefined
      : () => ({ matches: dark, addEventListener() {}, removeEventListener() {} }),
  );
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  const browsed: Book[] = [];
  try {
    await act(async () =>
      root.render(<LibraryRecovery en={en} onBrowse={(book) => browsed.push(book)} />),
    );
    await settle();
    await run(node, browsed);
  } finally {
    await act(async () => root.unmount());
    node.remove();
  }
}
async function press(node: HTMLElement, label: string) {
  const button = [...node.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!button) throw new Error("No button: " + label);
  await act(async () => button.click());
  await settle();
}
const title = (node: HTMLElement) => node.querySelector("h2")?.textContent;
const preview = (node: HTMLElement) =>
  node.querySelector(".sf-recovery-preview")?.textContent ?? "";
const night = (node: HTMLElement) => node.querySelector("main")?.className.includes("night");

beforeEach(async () => {
  env.desktop = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("localStorage", memory());
  vi.stubGlobal("location", { reload });
  vi.stubGlobal("fetch", network);
  vi.mocked(request).mockReset();
  reload.mockReset();
  network.mockReset();
  await readBook();
});
afterEach(() => vi.unstubAllGlobals());

it("previews each copy and restores only after an explicit confirmation", async () => {
  localStorage.setItem(storeKey, broken);
  localStorage.setItem(previousKey, healthy);
  await show(false, async (node, browsed) => {
    expect(title(node)).toBe("수동 기록 3건 중 1건을 읽을 수 없습니다");
    expect(node.querySelector("main")?.getAttribute("lang")).toBe("ko");
    expect(night(node)).toBe(false);
    expect(node.querySelector("legend")?.textContent).toBe("복원할 사본 2개");
    const options = [...node.querySelectorAll("label")].map((x) => x.textContent ?? "");
    expect(options).toHaveLength(2);
    expect(options[0]).toContain("지금 읽을 수 있는 기록");
    expect(options[0]).toContain("기록 2건 · 읽을 수 없는 1건 제외");
    expect(options[1]).toContain("직전 저장 사본");
    expect(options[1]).toContain("기록 2건");
    // The count and the records themselves, with a hidden personal space kept hidden.
    expect(preview(node)).toContain("미리 보기 · 기록 2건");
    expect(preview(node)).toContain("Task 1");
    expect(preview(node)).toContain("내 차례 · 업무");
    expect(preview(node)).not.toContain("Task 3");
    expect(preview(node)).toContain("개인 기록 1건은");
    expect(preview(node)).toContain("제외되는 항목 1건");
    expect(node.querySelector(".sf-recovery-left")?.textContent).toBe("Task 2");

    await press(node, "이 사본으로 복원");
    expect(node.querySelector(".sf-recovery-confirm")?.textContent).toContain(
      "지금 있는 원본을 따로 보존한 뒤, 선택한 기록 2건으로 바꿉니다.",
    );
    expect(node.querySelector<HTMLFieldSetElement>("fieldset")?.disabled).toBe(true);
    expect(localStorage.getItem(storeKey)).toBe(broken);
    await press(node, "취소");
    expect(node.querySelector(".sf-recovery-confirm")).toBeNull();
    expect(localStorage.getItem(storeKey)).toBe(broken);
    expect(kept()).toEqual([]);
    expect(reload).not.toHaveBeenCalled();

    await press(node, "이 사본으로 복원");
    await press(node, "복원 확인");
    expect(parseBook(localStorage.getItem(storeKey)).tasks.map((t) => t.id)).toEqual([
      "sf:1",
      "sf:3",
    ]);
    expect(JSON.parse(localStorage.getItem(storeKey) ?? "")).toMatchObject({
      personal: false,
      results: [{ key: "k", at: 1 }],
    });
    expect(kept()).toHaveLength(1);
    expect(localStorage.getItem(kept()[0] ?? "")).toBe(broken);
    expect(localStorage.getItem(previousKey)).toBe(healthy);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(browsed).toEqual([]);
  });
  expect(request).not.toHaveBeenCalled();
  expect(network).not.toHaveBeenCalled();
});

it("shows the earlier copy on request and keeps viewing without writing", async () => {
  localStorage.setItem(storeKey, broken);
  localStorage.setItem(previousKey, healthy);
  await show(true, async (node, browsed) => {
    expect(title(node)).toBe("1 of 3 saved tasks can’t be read");
    expect(node.querySelector("legend")?.textContent).toBe("2 copies to restore");
    expect(preview(node)).toContain("Preview · 2 tasks");
    const radios = [...node.querySelectorAll<HTMLInputElement>("input[type=radio]")];
    expect(radios.map((r) => r.checked)).toEqual([true, false]);
    await act(async () => radios[1]?.click());
    expect(preview(node)).toContain("Task 2");
    expect(preview(node)).toContain("Your turn · Work");
    expect(preview(node)).not.toContain("left out");

    await press(node, "Keep viewing read-only");
    expect(browsed).toHaveLength(1);
    expect(browsed[0]?.tasks.map((t) => t.id)).toEqual(["sf:1", "sf:3"]);
    expect(browsed[0]).toMatchObject({ language: "ko", personal: false });
    expect(localStorage.getItem(storeKey)).toBe(broken);
    expect(localStorage.getItem(previousKey)).toBe(healthy);
    expect(kept()).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });
  expect(network).not.toHaveBeenCalled();
});

it("follows the saved theme, and the system one when it cannot be read", async () => {
  localStorage.setItem(storeKey, text([task(1, { stage: "lost" })], { theme: "dark" }));
  await show(false, async (node) => expect(night(node)).toBe(true), false);
  localStorage.setItem(storeKey, text([task(1, { stage: "lost" })], { theme: "light" }));
  await show(false, async (node) => expect(night(node)).toBe(false), true);
  localStorage.setItem(storeKey, "not data");
  await show(false, async (node) => expect(night(node)).toBe(true), true);
  await show(false, async (node) => expect(night(node)).toBe(false), false);
  await show(false, async (node) => expect(night(node)).toBe(false));
});

it("offers an empty start when nothing is readable and still keeps the original", async () => {
  localStorage.setItem(storeKey, "not data");
  await show(false, async (node, browsed) => {
    expect(title(node)).toBe("저장한 수동 기록을 읽을 수 없습니다");
    expect([...node.querySelectorAll("label")].map((x) => x.textContent)).toHaveLength(1);
    expect(node.querySelector("label")?.textContent).toContain("빈 기록으로 새로 시작");
    expect(preview(node)).toContain("이 사본에는 기록이 없습니다.");
    await press(node, "읽기 전용으로 계속 보기");
    expect(browsed[0]).toMatchObject({ language: "ko", tasks: [] });
    expect(localStorage.getItem(storeKey)).toBe("not data");
    await press(node, "빈 기록으로 시작");
    expect(node.querySelector(".sf-recovery-confirm")?.textContent).toContain(
      "지금 있는 원본을 따로 보존한 뒤, 빈 기록으로 시작합니다.",
    );
    await press(node, "복원 확인");
    expect(parseBook(localStorage.getItem(storeKey))).toMatchObject({ language: "ko", tasks: [] });
    expect(localStorage.getItem(kept()[0] ?? "")).toBe("not data");
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

it("says so when the records are missing or fine after all", async () => {
  localStorage.setItem(previousKey, healthy);
  await show(true, async (node) => {
    expect(title(node)).toBe("Your saved tasks are missing");
    expect(node.querySelector("label")?.textContent).toContain("Previous saved copy");
    await press(node, "Restore this copy");
    expect(node.querySelector(".sf-recovery-confirm")?.textContent).toContain(
      "The selected 2 tasks will become your saved tasks.",
    );
    await press(node, "Confirm restore");
    expect(localStorage.getItem(storeKey)).toBe(healthy);
    expect(kept()).toEqual([]);
  });
  reload.mockReset();
  await show(false, async (node, browsed) => {
    expect(title(node)).toBe("수동 기록은 정상입니다");
    expect(node.querySelector("fieldset")).toBeNull();
    await press(node, "다시 열기");
    expect(reload).toHaveBeenCalledTimes(1);
    await press(node, "읽기 전용으로 계속 보기");
    expect(browsed[0]?.tasks).toHaveLength(2);
    expect(localStorage.getItem(storeKey)).toBe(healthy);
  });
});

it("checks again instead of writing over records that changed meanwhile", async () => {
  localStorage.setItem(storeKey, broken);
  localStorage.setItem(previousKey, healthy);
  await show(false, async (node) => {
    const other = text([task(7), task(8, { title: 8 })]);
    localStorage.setItem(storeKey, other);
    await press(node, "이 사본으로 복원");
    await press(node, "복원 확인");
    expect(node.querySelector(".sf-recovery-note")?.textContent).toContain(
      "그사이 기록이 바뀌어 다시 확인했습니다.",
    );
    expect(localStorage.getItem(storeKey)).toBe(other);
    expect(kept()).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    expect(title(node)).toBe("수동 기록 2건 중 1건을 읽을 수 없습니다");
    expect(preview(node)).toContain("Task 7");
    expect(node.querySelector(".sf-recovery-left")?.textContent).toBe(
      "2번째 기록 · 제목을 표시할 수 없음",
    );
    expect(node.querySelector(".sf-recovery-confirm")).toBeNull();
  });
});

it("uses the Mac app's commands and keeps the board reachable when a check fails", async () => {
  env.desktop = true;
  vi.mocked(request).mockRejectedValue(new Error("Check your records and file access."));
  await show(true, async (node, browsed) => {
    expect(title(node)).toBe("Couldn’t check your saved tasks");
    await press(node, "Keep viewing read-only");
    expect(browsed[0]).toMatchObject({ language: "en", tasks: [] });
    vi.mocked(request).mockImplementation((async (command: string) =>
      command === "inspectLibrary"
        ? {
            state: "damaged",
            stamp: "stamp-1",
            current: broken,
            previous: null,
            previousAt: null,
            preserved: 1,
          }
        : "restored") as typeof request);
    await press(node, "Check again");
    expect(title(node)).toBe("1 of 3 saved tasks can’t be read");
    expect(node.querySelector(".sf-recovery-foot")?.textContent).toContain(
      "1 originals kept by earlier restores are still here.",
    );
    await press(node, "Restore this copy");
    await press(node, "Confirm restore");
    const last = vi.mocked(request).mock.lastCall;
    expect(last?.[0]).toBe("restoreLibrary");
    expect(last?.[1]).toMatchObject({ stamp: "stamp-1" });
    expect(reload).toHaveBeenCalledTimes(1);
  });
  expect(localStorage.length).toBe(0);
  expect(network).not.toHaveBeenCalled();
});
