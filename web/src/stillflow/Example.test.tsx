import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Example } from "./Example";
import type { Localize } from "./Forms";

const ko: Localize = (text) => text;
const en: Localize = (_, text) => text;
function stubDialog(restore: (fn: () => void) => void) {
  const proto = HTMLDialogElement.prototype;
  for (const name of ["showModal", "close"] as const) {
    const prior = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(proto, name, {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = name === "showModal";
      },
    });
    restore(() => {
      if (prior) Object.defineProperty(proto, name, prior);
      else Reflect.deleteProperty(proto, name);
    });
  }
}
async function mount(l: Localize, run: (node: HTMLDivElement, close: () => void) => Promise<void>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const close = vi.fn();
  try {
    await act(async () => root.render(<Example l={l} close={close} />));
    await run(node, close);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
}
const click = (node: HTMLDivElement, s: string) =>
  act(async () => node.querySelector<HTMLButtonElement>(s)!.click());
const step = (n: HTMLDivElement) => n.querySelector(".demo-phases [aria-current]")?.textContent;
const text = (n: HTMLDivElement) => n.querySelector(".sf-example-content")?.textContent;
const primary = ".sf-example .sf-solid";

it("leads from the one waiting session to its original window before any result", async ({
  onTestFinished,
}) => {
  stubDialog(onTestFinished);
  await mount(ko, async (n) => {
    expect(n.querySelectorAll(".demo-sessions li")).toHaveLength(3);
    expect(n.querySelectorAll(".demo-turn")).toHaveLength(1);
    expect(n.querySelector(".demo-turn")?.textContent).toContain("orders-api");
    expect(step(n)).toContain("내 차례");
    expect(n.querySelector(".demo-terminal")).toBeNull();
    await click(n, primary);
    expect(step(n)).toContain("원래 창");
    expect(n.querySelectorAll(".demo-terminal button")).toHaveLength(2);
    expect(n.querySelector(".ag-actions")).toBeNull();
    await click(n, ".demo-terminal button:nth-of-type(2)");
    expect(step(n)).toContain("결과 확인");
    expect(text(n)).toContain("내 차례 0 · 결과 확인 1");
    expect(n.querySelector(".demo-terminal")).toBeNull();
    await click(n, primary);
    expect(text(n)).toContain("409 Conflict");
    expect(text(n)).toContain("요청 2번 · 주문 1건");
    expect(text(n)).not.toContain("프로젝트 기준");
    await click(n, primary);
    expect(step(n)).toContain("다음 세션");
    expect(n.querySelector(".demo-rule")?.textContent).toContain("409로 거절한다");
    expect(text(n)).toContain("전송·저장·AI 호출은 없습니다");
  });
});
it("keeps delivery, confirmed use and a revoked guideline apart", async ({ onTestFinished }) => {
  stubDialog(onTestFinished);
  for (const outcome of ["used", "revoked"] as const)
    await mount(en, async (n) => {
      await click(n, primary);
      await click(n, ".demo-terminal button:nth-of-type(1)");
      await click(n, primary);
      await click(n, primary);
      await click(n, primary);
      expect(text(n)).toContain("Local guideline · Sharing off");
      expect(text(n)).not.toContain("Shared with 1 session");
      await click(n, primary);
      expect(text(n)).toContain("Shared with 1 session · Use unconfirmed");
      expect(text(n)).not.toContain("Use confirmed");
      expect(n.querySelector(".sf-example h2")?.textContent).toContain("still unknown");
      await click(n, ".sf-example " + (outcome === "used" ? ".sf-solid" : ".sf-soft"));
      expect(text(n)).toContain(outcome === "used" ? "Use confirmed" : "Revoked");
      expect(text(n)).not.toContain("Use unconfirmed");
      expect(n.querySelectorAll(".demo-kept")).toHaveLength(outcome === "used" ? 1 : 0);
      expect(text(n)).toContain("Other worktrees and subfolders are not covered");
    });
});
it("carries nothing forward after Just once, then restarts and closes", async ({
  onTestFinished,
}) => {
  stubDialog(onTestFinished);
  await mount(en, async (n, close) => {
    await click(n, primary);
    await click(n, ".demo-terminal button:nth-of-type(1)");
    await click(n, primary);
    await click(n, primary);
    await click(n, ".sf-example .sf-soft");
    expect(text(n)).toContain("Just once · Not saved");
    expect(text(n)).toContain("The same question may come back");
    expect(text(n)).not.toContain("Shared with");
    await click(n, ".ag-actions button:last-child");
    expect(step(n)).toContain("Your turn");
    expect(n.querySelectorAll(".demo-sessions li")).toHaveLength(3);
    expect(close).not.toHaveBeenCalled();
    await click(n, ".sf-panelhead button");
    expect(close).toHaveBeenCalledTimes(1);
  });
});
