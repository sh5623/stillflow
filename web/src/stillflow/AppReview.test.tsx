import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AppReview } from "./AppReview";

it("uses one cancellable confirmation and renders bot data only as text", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("main"));
  host.className = "sf";
  const root = createRoot(document.createElement("div"));
  const data = {
    en: true,
    title: "Connect Slack questions?",
    detail: "Review",
    preview: "<b>Plain text</b>",
    action: "Connect",
    destructive: false,
    instructions: true,
  };
  const modal = HTMLDialogElement.prototype;
  const show = Object.getOwnPropertyDescriptor(modal, "showModal");
  const close = Object.getOwnPropertyDescriptor(modal, "close");
  Object.defineProperty(modal, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(modal, "close", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = false;
    },
  });
  try {
    await act(async () => root.render(<AppReview />));
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = window.stillflowReview!(data);
    });
    expect(await window.stillflowReview!(data)).toBe(false);
    expect(host.querySelector("pre")?.textContent).toBe(data.preview);
    expect(host.querySelector("b")).toBeNull();
    expect(document.activeElement).toBe(host.querySelector("footer .sf-soft"));
    await act(async () => {
      host.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    expect(await pending).toBe(false);
    await act(async () => {
      pending = window.stillflowReview!({ ...data, instructions: false });
    });
    expect(host.querySelector("details")).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>("footer .sf-solid")!.click());
    expect(await pending).toBe(true);
    await act(async () => {
      pending = window.stillflowReview!(data);
    });
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(await pending).toBe(false);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    for (const [k, v] of [
      ["showModal", show],
      ["close", close],
    ] as const) {
      if (v) Object.defineProperty(modal, k, v);
      else Reflect.deleteProperty(modal, k);
    }
    vi.unstubAllGlobals();
  }
});
