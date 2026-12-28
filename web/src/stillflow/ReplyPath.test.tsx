import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Entry } from "@/lib/api/generated/Entry";
import { request } from "@/desktop/bridge";
import type { Item } from "./model";
import { canHandoff, destination, ReplyPath, replyBody, draftKey } from "./ReplyPath";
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
  expect(canHandoff({ ...job, stage: "issue" })).toBe(true);
  expect(canHandoff({ ...job, stage: "waiting" })).toBe(true);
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
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-copy-reply")!.click());
    expect(mocked).toHaveBeenCalledWith("copyReply", {
      text: "Monday",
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

it("leaves recommendations unselected and requests an explicit review in the original thread", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const mocked = vi
    .mocked(request)
    .mockReset()
    .mockImplementation(async (_, args) => {
      if (args?.["op"] === "previewReply")
        return { ok: true, token: "prepared", title: "Proposal", text: "Monday" };
      if (args?.["op"] === "answer") return { ok: true, delivery: "accepted", receipt: "ref" };
      if (args?.["op"] === "replyProgress") return { ok: true, delivery: "responded" };
      return { ok: true };
    });
  const t = {
    ...job,
    live: {
      ...job.live!,
      questions: [{ title: "Which day?", options: ["Sunday", "Monday"], recommended: [0] }],
    },
  };
  const current = { ...entry, replyEvent: "ask.4" };
  try {
    await act(async () => root.render(<ReplyPath item={t} entry={current} l={l} />));
    expect(node.querySelector('.sf-options [aria-pressed="true"]')).toBeNull();
    expect(node.textContent).toContain("Suggested");
    const submit = node.querySelector<HTMLButtonElement>(".sf-form .sf-solid")!;
    expect(submit.disabled).toBe(true);
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-options button:last-child")!.click(),
    );
    expect(mocked).not.toHaveBeenCalled();
    await act(async () => submit.click());
    expect(mocked).toHaveBeenCalledWith("agent", {
      op: "previewReply",
      id: job.id,
      chat: "example",
      event: "ask.4",
      answer: "Monday",
    });
    expect(mocked.mock.calls.some(([_, args]) => args?.["op"] === "answer")).toBe(false);
    expect(node.querySelector<HTMLTextAreaElement>(".sf-edit-final textarea")?.value).toBe(
      "Monday",
    );
    expect(node.querySelector(".sf-send-check")?.textContent).toContain("via Orca");
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-send-check .sf-soft")!.click(),
    );
    expect(mocked).toHaveBeenCalledWith("agent", { op: "discardReply", token: "prepared" });
    expect(mocked.mock.calls.some(([_, args]) => args?.["op"] === "answer")).toBe(false);
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-form .sf-solid")!.click());
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-send-check .sf-solid")!.click(),
    );
    expect(mocked).toHaveBeenCalledWith("agent", { op: "answer", id: job.id, token: "prepared" });
    expect(mocked).toHaveBeenCalledWith("agent", { op: "replyProgress", receipt: "ref" });
    expect(node.textContent).toContain("Agent responded");
    expect(node.querySelector(".sf-send-check")).toBeNull();
    expect(t.stage).toBe("reply");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("keeps prompts and private identifiers out of short and numbered answers", () => {
  const q = { title: "Long question", options: ["Yes", "No"] };
  expect(replyBody([q], { 0: 0 }, " Additional detail ")).toBe("Yes\nAdditional detail");
  expect(replyBody([q, q, q], { 0: 1, 2: 0 }, "")).toBe("1. No\n3. Yes");
  expect(replyBody([q], {}, "I will review it.")).toBe("I will review it.");
  expect(replyBody([q], { 1: 0 }, "")).toBe("");
});
it("distinguishes desktop threads, terminal clients, and unverified clients", () => {
  const uuid = "a".repeat(36);
  const source = { ...job, id: "codex:" + uuid, live: { ...job.live!, sources: ["codex"] } };
  expect(destination(source)).toBeUndefined();
  expect(destination({ ...source, live: { ...source.live, client: "codex-app" } })?.kind).toBe(
    "codex",
  );
  expect(destination({ ...source, live: { ...source.live, client: "terminal" } })?.kind).toBe(
    "terminal",
  );
  expect(
    destination({ ...source, id: "claude:" + uuid, live: { ...source.live, sources: ["claude"] } })
      ?.kind,
  ).toBe("terminal");
});
it("copies and opens a matched window without passing any input to the terminal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const ui = createRoot(node);
  const mocked = vi
    .mocked(request)
    .mockReset()
    .mockImplementation(async (command) => (command === "sessionHost" ? "tmux" : true));
  const item = {
    ...job,
    id: "codex:" + "a".repeat(36),
    live: { ...job.live!, sources: ["codex"], client: "terminal" as const, questionKey: "example" },
  };
  try {
    await act(async () => ui.render(<ReplyPath l={l} item={item} />));
    expect(node.textContent).toContain("tmux");
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-options button")!.click());
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-reply-path .sf-solid")!.click(),
    );
    expect(mocked.mock.calls.map((args) => args[0])).toEqual([
      "sessionHost",
      "copyReply",
      "openQuestion",
    ]);
    expect(mocked.mock.calls[1]![1]).toEqual({ text: "Sunday" });
    expect(mocked.mock.calls[2]![1]).toEqual({
      id: item.id,
      chat: "",
      project: "Studio",
      questionKey: "example",
      client: "terminal",
      host: "tmux",
    });
    await act(async () =>
      ui.render(
        <ReplyPath
          key="approval"
          l={l}
          item={{ ...item, live: { ...item.live, approval: true, questions: [] } }}
        />,
      ),
    );
    expect(node.querySelector("textarea")).toBeNull();
    expect(node.querySelector(".sf-copy-reply")).toBeNull();
  } finally {
    await act(async () => ui.unmount());
    vi.unstubAllGlobals();
  }
});

it("isolates successive prompts while preserving an unrelated job version update", () => {
  const first = { ...job, live: { ...job.live!, questions: [], questionKey: "first" } };
  expect(draftKey(first)).not.toBe(
    draftKey({ ...first, live: { ...first.live, questionKey: "next" } }),
  );
  expect(draftKey(first)).toBe(draftKey({ ...first, updated: 42 }));
  expect(draftKey(job, { ...entry, replyEvent: "abc.1" })).toBe(
    draftKey(job, { ...entry, replyEvent: "abc.2" }),
  );
});
it("sends only the version edited directly in the preview, after rechecking the same question", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const mocked = vi
    .mocked(request)
    .mockReset()
    .mockImplementation(async (_, args) => {
      if (args?.["op"] === "previewReply")
        return {
          ok: true,
          token: args["answer"] === "Sunday" ? "first" : "edited",
          text: args["answer"],
          title: "Sample",
        };
      if (args?.["op"] === "answer") return { ok: true, delivery: "accepted" };
      return { ok: true };
    });
  const click = (selector: string) =>
    act(async () => node.querySelector<HTMLButtonElement>(selector)!.click());
  try {
    await act(async () =>
      root.render(<ReplyPath item={job} entry={{ ...entry, replyEvent: "abc.2" }} l={l} />),
    );
    await click(".sf-options button");
    await click(".sf-form .sf-solid");
    const area = node.querySelector<HTMLTextAreaElement>(".sf-edit-final textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        area,
        "Please wait until Monday.",
      );
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(mocked.mock.calls.some((c) => c[1]?.["op"] === "answer")).toBe(false);
    await click(".sf-send-check .sf-solid");
    expect(mocked.mock.calls.filter((c) => c[1]?.["op"] === "answer")).toEqual([
      ["agent", { op: "answer", id: "job:1", token: "edited" }],
    ]);
    expect(node.querySelector(".sf-message-preview")?.textContent).toBe(
      "Please wait until Monday.",
    );
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("requires an explicit reply in the source for inferred conversation questions", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const mocked = vi.mocked(request).mockReset().mockResolvedValue(true);
  const question = {
    ...job,
    id: "thread:" + "a".repeat(36),
    live: { ...job.live!, questionKey: "generation" },
  };
  try {
    await act(async () => root.render(<ReplyPath l={l} item={question} />));
    expect(node.textContent).not.toContain("Send via Orca");
    expect(mocked).not.toHaveBeenCalled();
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-reply-path .sf-solid")!.click(),
    );
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(mocked).toHaveBeenCalledWith(
      "openQuestion",
      expect.objectContaining({ id: question.id, questionKey: "generation" }),
    );
    expect(node.querySelector('[role="status"]')?.textContent).toContain("Orca is now in front");
    expect(destination({ ...question, live: { ...question.live, stale: true } })).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("explains navigation failures, guards repeated clicks and supports retry without sending", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const mocked = vi.mocked(request).mockReset();
  const question = {
    ...job,
    id: "thread:" + "a".repeat(36),
    live: { ...job.live!, questionKey: "generation" },
  };
  try {
    await act(async () => root.render(<ReplyPath l={l} item={question} />));
    const button = node.querySelector<HTMLButtonElement>(".sf-reply-path .sf-solid")!;
    expect(button.textContent).toContain("Open original conversation in Orca");
    let finish!: (result: string) => void;
    mocked.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
    );
    await act(async () => {
      button.click();
      button.click();
    });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(mocked).toHaveBeenCalledTimes(1);
    await act(async () => finish("background"));
    expect(node.querySelector('[role="alert"]')?.textContent).toContain("Dock");
    for (const [value, message] of [
      ["multiple", "Multiple Orca windows"],
      ["unconfirmed", "Could not verify"],
      ["stale", "changed"],
      [false, "Check the Orca connection"],
    ] as const) {
      mocked.mockResolvedValueOnce(value);
      await act(async () => button.click());
      expect(node.querySelector('[role="alert"]')?.textContent).toContain(message);
      expect(button.disabled).toBe(false);
    }
    mocked.mockResolvedValueOnce(true);
    await act(async () => button.click());
    expect(node.querySelector('[role="alert"]')).toBeNull();
    expect(node.querySelector('[role="status"]')?.textContent).toContain("Orca is now in front");
    expect(mocked.mock.calls.every(([cmd]) => cmd === "openQuestion")).toBe(true);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("opens a confirmed Slack origin without asking Orca to send or reading an arbitrary link", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const mocked = vi.mocked(request).mockReset().mockResolvedValue("slack");
  try {
    const item = {
      ...job,
      links: ["https://example.slack.com/archives/C123/p11"],
      live: { ...job.live!, questionKey: "turn", slackRoute: "opaque" },
    };
    await act(async () =>
      root.render(<ReplyPath l={l} item={item} entry={{ ...entry, replyEvent: "event.1" }} />),
    );
    expect(node.textContent).toContain("Open thread in Slack");
    expect(node.textContent).not.toContain("Review reply");
    expect(node.textContent).toContain("Open related Slack conversation");
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-slack-source button")!.click(),
    );
    expect(mocked.mock.calls).toEqual([
      [
        "openQuestion",
        {
          id: job.id,
          chat: "example",
          project: "Studio",
          questionKey: "turn",
          slackRoute: "opaque",
        },
      ],
    ]);
    expect(node.querySelector('[role="status"]')?.textContent).toContain("Send your reply there");
    mocked.mockResolvedValueOnce("stale");
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-slack-source button")!.click(),
    );
    expect(node.querySelector('[role="alert"]')?.textContent).toContain("changed");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
