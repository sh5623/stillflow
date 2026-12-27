import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Entry } from "@/lib/api/generated/Entry";
import { request } from "@/desktop/bridge";
import type { Item } from "./model";
import { canHandoff, destination, ReplyPath } from "./ReplyPath";
vi.mock("@/desktop/bridge", () => ({ request: vi.fn() }));
const l = (_: string, en: string) => en;
const job: Item = {
  id: "job:1",
  title: "Proposal",
  stage: "reply",
  source: "live",
  space: "work",
  agents: ["agent"],
  details: [],
  links: [],
  updated: 1,
  start: null,
  live: {
    sources: ["agent"],
    project: "Studio",
    stale: false,
    questions: [{ title: "Which day?", options: ["Sunday", "Monday"] }],
  },
};
const entry: Entry = {
  id: job.id,
  title: job.title,
  kind: "job",
  status: "needs_you",
  links: ["chat:example"],
  info: [],
  at: 1,
  next: null,
};
it("keeps awaiting replies, interviews, stale and personal records out of handoff", () => {
  expect(canHandoff(job)).toBe(false);
  expect(canHandoff({ ...job, stage: "running" })).toBe(true);
  expect(canHandoff({ ...job, stage: "done" })).toBe(true);
  expect(canHandoff({ ...job, stage: "done", source: "question" })).toBe(false);
  expect(canHandoff({ ...job, stage: "running", live: { ...job.live!, stale: true } })).toBe(false);
  expect(canHandoff({ ...job, stage: "running", space: "personal" })).toBe(false);
});
it("accepts one exact job thread and never guesses a home chat", () => {
  expect(destination(job, entry)).toEqual({ kind: "job", chat: "example" });
  for (const alt of [
    { ...entry, links: [] },
    { ...entry, links: ["chat:one", "chat:two"] },
    { ...entry, status: "done" },
    { ...entry, id: "job:2" },
  ]) {
    expect(destination(job, alt)).toBeUndefined();
  }
  expect(destination({ ...job, live: { ...job.live!, stale: true } }, entry)).toBeUndefined();
});
it("separates clipboard preparation and navigation, and leaves the reply pending", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const mocked = vi.mocked(request).mockResolvedValue(true);
  try {
    await act(async () => root.render(<ReplyPath item={job} entry={entry} l={l} />));
    expect(mocked).not.toHaveBeenCalled();
    const el = node.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        el,
        "Monday",
      );
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-soft")!.click());
    expect(mocked).toHaveBeenCalledWith("copyReply", {
      text: "Proposal\n\nWhich day?\nSunday\nMonday\n\nMonday",
    });
    expect(node.textContent).toContain("Nothing has been sent");
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-solid")!.click());
    expect(mocked).toHaveBeenCalledWith("openQuestion", {
      id: "job:1",
      project: "Studio",
      chat: "example",
    });
    expect(mocked).toHaveBeenCalledTimes(2);
    expect(job.stage).toBe("reply");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
