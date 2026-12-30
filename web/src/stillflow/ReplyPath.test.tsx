import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Entry } from "@/lib/api/generated/Entry";
import { request } from "@/desktop/bridge";
import { OrcaContext } from "./OrcaStatus";
import { AutomationResults } from "./AutomationResults";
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
    await act(async () =>
      root.render(<ReplyPath item={job} entry={{ ...entry, replyEvent: "v.1" }} l={l} />),
    );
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
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-reply-path > button:last-of-type")!.click(),
    );
    expect(mocked).toHaveBeenCalledWith("openQuestion", {
      id: "job:1",
      project: "Studio",
      chat: "example",
      event: "v.1",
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
      node.querySelector<HTMLButtonElement>(".sf-window-action .sf-solid")!.click(),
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

it("keeps unverified owner actions visible without a dead reply or open control", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const mocked = vi.mocked(request).mockReset();
  try {
    await act(async () => root.render(<ReplyPath l={l} item={job} entry={entry} />));
    expect(node.textContent).toContain("Check the original item");
    expect(node.querySelector("textarea,button")).toBeNull();
    expect(mocked).not.toHaveBeenCalled();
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
    id: "orca:" + "a".repeat(36),
    live: { ...job.live!, sources: ["orca"], questionKey: "generation" },
  };
  try {
    await act(async () => root.render(<ReplyPath l={l} item={question} />));
    const button = node.querySelector<HTMLButtonElement>(".sf-window-action .sf-solid")!;
    expect(button.textContent).toContain("Open session in Orca");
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
      live: {
        ...job.live!,
        questionKey: "turn",
        slackRoute: "opaque",
        questionRevision: "event.1",
      },
    };
    await act(async () =>
      root.render(<ReplyPath l={l} item={item} entry={{ ...entry, replyEvent: "event.1" }} />),
    );
    expect(node.textContent).toContain("View in Slack");
    expect(node.textContent).toContain("Review reply");
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-options button")!.click());
    expect(node.textContent).not.toContain("Open related Slack conversation");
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
          event: "event.1",
          slackRoute: "opaque",
        },
      ],
    ]);
    expect(node.querySelector('[role="status"]')?.textContent).toContain(
      "Requested the original Slack thread",
    );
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

it("sends a reviewed Slack-linked question to its registered bot once, even on a double click", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const mocked = vi
    .mocked(request)
    .mockReset()
    .mockImplementation(async (_, args) => {
      if (args?.["op"] === "previewReply")
        return { ok: true, token: "preview", text: args["answer"] };
      if (args?.["op"] === "answer") return { ok: true, delivery: "accepted" };
      return true;
    });
  try {
    const t = {
      ...job,
      live: { ...job.live!, questionKey: "key", slackRoute: "route", questionRevision: "ask.3" },
    };
    const question = { ...entry, replyEvent: "ask.3" };
    await act(async () => root.render(<ReplyPath item={t} entry={question} l={l} />));
    const button = (sel: string) => node.querySelector<HTMLButtonElement>(sel)!;
    await act(async () => button(".sf-options button").click());
    await act(async () => button(".sf-form .sf-solid").click());
    expect(mocked).toHaveBeenCalledWith("agent", {
      op: "previewReply",
      id: "job:1",
      chat: "example",
      event: "ask.3",
      answer: "Sunday",
      questionKey: "key",
      slackRoute: "route",
    });
    expect(node.querySelector(".sf-slack-source")).toBeNull();
    const edit = node.querySelector(".sf-edit-final textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        edit,
        "Monday",
      );
      edit.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      const send = button(".sf-send-check .sf-solid");
      send.click();
      send.click();
    });
    expect(mocked.mock.calls.filter(([, args]) => args?.["op"] === "answer")).toHaveLength(1);
    expect(mocked.mock.calls.map(([cmd, args]) => [cmd, args?.["op"]])).toEqual([
      ["agent", "previewReply"],
      ["agent", "previewReply"],
      ["agent", "answer"],
      ["agent", "discardReply"],
    ]);
    expect(mocked.mock.calls[1]![1]).toMatchObject({
      slackRoute: "route",
      questionKey: "key",
      answer: "Monday",
    });
    expect(node.querySelector(".sf-form .sf-solid")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("ignores legacy text-inferred cards even with a receipt", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi.mocked(request).mockReset();
  try {
    const t = {
      ...job,
      id: "thread:" + "a".repeat(36),
      live: { ...job.live!, questionKey: "key", slackRoute: "route" },
    };
    await act(async () => root.render(<ReplyPath item={t} l={l} />));
    expect(node.textContent).toBe("");
    expect(destination(t)).toBeUndefined();
    expect(mocked).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("lets the owner draft a cross-chat reply and open only the matching Slack thread once", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi.mocked(request).mockReset().mockResolvedValue("slack");
  const row = {
    ...job,
    links: ["https://example.slack.com/archives/C123/p11"],
    live: {
      ...job.live!,
      questionKey: "key",
      slackRoute: "receipt",
      questionRevision: "event.7",
      slackOnly: true,
    },
  };
  const linked = { ...entry, linkedEvent: "event.7" };
  try {
    await act(async () => root.render(<ReplyPath item={row} entry={linked} l={l} />));
    const open = () => node.querySelector<HTMLButtonElement>(".sf-slack-source button")!;
    expect(open().textContent).toContain("Open thread in Slack");
    expect(node.querySelector("a")).toBeNull();
    expect(node.textContent).not.toContain("Review reply");
    expect(node.textContent).not.toContain("Send via Orca");
    expect(mocked).not.toHaveBeenCalled();
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-options button:last-child")!.click(),
    );
    expect(open().textContent).toContain("Copy and open thread in Slack");
    expect(node.querySelector(".sf-chosen-reply")?.textContent).toContain("Monday");
    await act(async () => {
      open().click();
      open().click();
    });
    expect(mocked.mock.calls).toEqual([
      [
        "openQuestion",
        {
          id: "job:1",
          chat: "example",
          project: "Studio",
          event: "event.7",
          questionKey: "key",
          slackRoute: "receipt",
          copyDraft: "Monday",
        },
      ],
    ]);
    expect(node.textContent).toContain("Nothing has been sent");
    expect(row.stage).toBe("reply");
    await act(async () =>
      root.render(
        <ReplyPath key="new" item={row} entry={{ ...linked, status: "waiting" }} l={l} />,
      ),
    );
    expect(open()).not.toBeNull();
    mocked.mockResolvedValueOnce("stale");
    await act(async () => open().click());
    expect(node.textContent).toContain("changed");
    expect(mocked.mock.calls[1]?.[1]).not.toHaveProperty("copyDraft");
    expect(mocked.mock.calls.every(([cmd]) => cmd === "openQuestion")).toBe(true);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("never treats mismatched, stale or answered cross-chat items as directly sendable", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi.mocked(request).mockReset();
  const linked = { ...entry, linkedEvent: "a.9" };
  try {
    for (const change of [
      { stale: true },
      { questionKey: undefined },
      { questionRevision: "b.9" },
      { slackAnswered: true },
    ]) {
      const row = {
        ...job,
        links: ["https://example.slack.com/archives/C123/p11"],
        live: {
          ...job.live!,
          questionRevision: "a.9",
          questionKey: "one",
          slackRoute: "two",
          ...change,
        },
      };
      await act(async () => root.render(<ReplyPath l={l} item={row} entry={linked} />));
      expect(node.querySelector("textarea,button,a")).toBeNull();
    }
    expect(mocked).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("retains the exact Slack fallback for a source limited to Slack", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi.mocked(request).mockReset();
  const row = {
    ...job,
    live: {
      ...job.live!,
      questionKey: "one",
      questionRevision: "ask.2",
      slackRoute: "route",
      slackOnly: true,
    },
  };
  try {
    await act(async () =>
      root.render(<ReplyPath l={l} item={row} entry={{ ...entry, replyEvent: "ask.2" }} />),
    );
    expect(node.textContent).toContain("Open thread in Slack");
    expect(node.textContent).not.toContain("Review reply");
    expect(mocked).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("never offers to copy or send a recorded Orca reply after the route changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi.mocked(request).mockReset().mockResolvedValue("slack");
  try {
    for (const delivery of ["accepted", "responded", "uncertain"] as const) {
      const row = {
        ...job,
        live: {
          ...job.live!,
          questionKey: "key",
          questionRevision: "original.5",
          slackRoute: "verified",
          slackOnly: true,
          delivery,
        },
      };
      await act(async () =>
        root.render(
          <ReplyPath
            key={delivery}
            l={l}
            item={row}
            entry={{ ...entry, linkedEvent: "original.5" }}
          />,
        ),
      );
      expect(node.querySelector(".sf-copy-reply,textarea,.sf-send-check")).toBeNull();
      expect(node.textContent).toContain("View in Slack");
      await act(async () =>
        node.querySelector<HTMLButtonElement>(".sf-slack-source button")!.click(),
      );
    }
    expect(mocked.mock.calls).toHaveLength(3);
    expect(
      mocked.mock.calls.every(([op, args]) => op === "openQuestion" && !args?.["copyDraft"]),
    ).toBe(true);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows the exact disambiguating heading before copying into a shared Slack thread", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi.mocked(request).mockReset().mockResolvedValue("slack");
  const row = {
    ...job,
    live: {
      ...job.live!,
      questionKey: "key",
      questionRevision: "q.8",
      slackRoute: "verified",
      sharedThread: true,
      slackOnly: true,
    },
  };
  try {
    await act(async () =>
      root.render(<ReplyPath item={row} l={l} entry={{ ...entry, linkedEvent: "q.8" }} />),
    );
    expect(node.textContent).toContain("#1 · Proposal");
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-options button")!.click());
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-slack-source button")!.click(),
    );
    expect(mocked).toHaveBeenCalledWith(
      "openQuestion",
      expect.objectContaining({ sharedThread: true, copyDraft: "#1 · Proposal\nSunday" }),
    );
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("reviews the actual asking chat with a fixed subject with or without a Slack receipt", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi
    .mocked(request)
    .mockReset()
    .mockImplementation(async (_, args) => {
      if (args?.["op"] === "previewReply")
        return {
          ok: true,
          token: "check",
          title: "Sample",
          text: args["answer"],
          subject: "Orca #1 · ask · v3",
          conversation: "Design questions",
        };
      if (args?.["op"] === "answer") return { ok: true, delivery: "accepted" };
      return true;
    });
  try {
    for (const slackRoute of [undefined, "exact"]) {
      const item = {
        ...job,
        live: { ...job.live!, questionRevision: "ask.3", questionKey: "checked", slackRoute },
      };
      await act(async () =>
        root.render(
          <OrcaContext.Provider
            value={{
              identity: {
                status: "connected",
                slack: true,
                slackTracking: true,
                threadChecks: false,
              },
              checking: false,
              refresh: () => {},
            }}
          >
            <ReplyPath
              key={String(slackRoute)}
              item={item}
              entry={{ ...entry, linkedEvent: "ask.3" }}
              l={l}
            />
          </OrcaContext.Provider>,
        ),
      );
      expect(node.textContent).toContain(slackRoute ? "View in Slack" : "Find Slack original");
      await act(async () => node.querySelector<HTMLButtonElement>(".sf-options button")!.click());
      await act(async () => node.querySelector<HTMLButtonElement>(".sf-form .sf-solid")!.click());
      expect(mocked).toHaveBeenCalledWith(
        "agent",
        expect.objectContaining({
          op: "previewReply",
          event: "ask.3",
          questionKey: "checked",
          answer: "Sunday",
        }),
      );
      expect(node.querySelector(".sf-send-check strong")?.textContent).toBe("Design questions");
      expect(node.querySelector(".sf-reply-subject b")?.textContent).toBe("Orca #1 · ask · v3");
      expect(node.querySelector<HTMLTextAreaElement>(".sf-send-check textarea")?.value).toBe(
        "Sunday",
      );
      await act(async () =>
        node.querySelector<HTMLButtonElement>(".sf-send-check .sf-solid")!.click(),
      );
    }
    expect(mocked.mock.calls.filter(([, args]) => args?.["op"] === "answer")).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("keeps registered-question actions out of native sessions and never drafts an approval", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi.mocked(request).mockReset().mockResolvedValue("terminal");
  try {
    for (const [source, client] of [
      ["codex", "codex-app"],
      ["codex", "terminal"],
      ["claude", "claude-app"],
      ["claude", "terminal"],
    ] as const) {
      const item = {
        ...job,
        id: source + ":" + "a".repeat(36),
        live: { ...job.live!, client, sources: [source], approval: true, questionKey: "key" },
      };
      await act(async () => root.render(<ReplyPath item={item} key={source + client} l={l} />));
      expect(node.textContent).toContain("Review in the original window");
      expect(node.querySelector("textarea,.sf-options,.sf-slack-source,.sf-copy-reply")).toBeNull();
      expect(node.textContent).not.toContain("Review reply");
    }
    expect(mocked.mock.calls.every(([cmd]) => cmd === "sessionHost")).toBe(true);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("only opens automation results on demand and never infers a question from the report", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const id = "automation:12345678-1111-4222-8333-123456789abc";
  const mocked = vi
    .mocked(request)
    .mockReset()
    .mockResolvedValue({
      ok: true,
      runs: [
        {
          id,
          stamp: "stable",
          title: "Design review",
          text: "質問？ No action.",
          at: 1800000000000,
          slackRoute: "exact",
        },
      ],
    });
  try {
    await act(async () => root.render(<AutomationResults l={l} en drafts={new Map()} />));
    expect(mocked).not.toHaveBeenCalled();
    const details = node.querySelector("details")!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });
    expect(mocked).toHaveBeenCalledWith("agent", { op: "recentAutomations" });
    expect(node.querySelector("textarea")).toBeNull();
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-events button")!.click());
    expect(node.textContent).toContain("View in Slack");
    expect(node.textContent).toContain("Review reply");
    expect(node.querySelector(".sf-options")).toBeNull();
    expect(node.querySelector<HTMLButtonElement>(".sf-form .sf-solid")!.disabled).toBe(true);
    expect(mocked.mock.calls.every(([, args]) => args?.["op"] === "recentAutomations")).toBe(true);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("does not move an edited reply to a replacement question in the same Orca conversation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi.mocked(request).mockReset().mockResolvedValue({
    ok: true,
    token: "same",
    text: "Sunday",
    report: "dm",
    conversation: "Gallery",
    subject: "",
  });
  async function render(id: string) {
    const t = {
      ...job,
      live: { ...job.live!, questionKey: id, slackRoute: id, questionRevision: id + ".1" },
    };
    await act(async () =>
      root.render(<ReplyPath item={t} entry={{ ...entry, replyEvent: id + ".1" }} l={l} />),
    );
  }
  try {
    await render("first");
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-options button")!.click());
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-form .sf-solid")!.click());
    await render("next");
    const input = node.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        input,
        "Monday",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-send-check .sf-solid")!.click(),
    );
    expect(node.textContent).toContain("Question changed");
    expect(mocked.mock.calls.filter(([, a]) => a?.["op"] === "previewReply")).toHaveLength(1);
    expect(mocked.mock.calls.some(([, a]) => a?.["op"] === "answer")).toBe(false);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each(["posted", "queued", "uncertain", "requested"])(
  "sends only to Orca and reports the actual bot result status (%s)",
  async (threadResult) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const node = document.createElement("div"),
      root = createRoot(node);
    const mocked = vi
      .mocked(request)
      .mockReset()
      .mockImplementation(async (_, args) => {
        if (args?.["op"] === "previewReply")
          return {
            ok: true,
            token: "proof",
            report: "dm",
            subject: "Stillflow · Orca #1 · q · v1",
            conversation: "Art",
            text: args["answer"],
          };
        if (args?.["op"] === "answer")
          return { ok: true, delivery: "accepted", threadResult: "requested", receipt: "accepted" };
        if (args?.["op"] === "replyProgress")
          return { ok: true, delivery: "responded", threadResult };
        return true;
      });
    const item = {
      ...job,
      live: {
        ...job.live!,
        questionKey: "current",
        slackRoute: "receipt",
        questionRevision: "q.1",
      },
    };
    try {
      await act(async () =>
        root.render(<ReplyPath item={item} entry={{ ...entry, replyEvent: "q.1" }} l={l} />),
      );
      const button = (s: string) => node.querySelector<HTMLButtonElement>(s)!;
      await act(async () => button(".sf-options button").click());
      await act(async () => button(".sf-form .sf-solid").click());
      expect(node.textContent).toContain("Slack DM thread");
      expect(node.textContent).toContain("via Orca");
      expect(node.textContent).toContain("Send via Orca");
      expect(node.textContent).not.toContain("Send to Slack thread");
      await act(async () => {
        const send = button(".sf-send-check .sf-solid");
        send.click();
        send.click();
      });
      expect(mocked.mock.calls.filter(([, a]) => a?.["op"] === "answer")).toEqual([
        ["agent", { op: "answer", id: "job:1", token: "proof" }],
      ]);
      expect(mocked.mock.calls.every(([cmd]) => cmd === "agent")).toBe(true);
      expect(node.textContent).toContain(
        threadResult === "posted"
          ? "posted the result"
          : threadResult === "queued"
            ? "queued the result"
            : "Thread post unconfirmed",
      );
      expect(node.querySelector(".sf-copy-reply,.sf-form .sf-solid")).toBeNull();
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);

it.each([
  ["responded", "Agent responded"],
  ["processingFailed", "Processing failed"],
  ["processingUnknown", "Outcome unconfirmed"],
])("keeps the latest outcome when an accepted reply reopens (%s)", async (result, label) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const saved = {
    ...job,
    live: { ...job.live!, questionKey: "same", delivery: "accepted" as const },
  };
  const drafts = new Map([[draftKey(saved, entry), { body: "Approved", picks: {}, result }]]);
  try {
    await act(async () =>
      root.render(<ReplyPath l={l} item={saved} entry={entry} drafts={drafts} />),
    );
    expect(node.textContent).toContain(label);
    expect(node.textContent).toContain("Approved");
    expect(node.textContent).not.toContain("was not sent");
    expect(node.querySelector("textarea,.sf-copy-reply")).toBeNull();
    // On restart only the receipt survives. Never invent an unsent draft.
    await act(async () =>
      root.render(<ReplyPath key="restart" l={l} item={saved} entry={entry} />),
    );
    expect(node.textContent).not.toContain("was not sent");
    expect(node.textContent).not.toContain("Approved");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("stops an edited review when the bot can no longer report to the original thread", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  const mocked = vi.mocked(request).mockReset();
  const item = {
    ...job,
    live: { ...job.live!, questionKey: "current", slackRoute: "route", questionRevision: "q.1" },
  };
  const base = {
    ok: true,
    token: "a",
    subject: "Orca #1 · q · v1",
    text: "Sunday",
    conversation: "Design",
  };
  mocked
    .mockResolvedValueOnce({ ...base, report: "shared" })
    .mockResolvedValueOnce({ ...base, text: "Tuesday", token: "b" })
    .mockResolvedValue(true);
  try {
    await act(async () =>
      root.render(<ReplyPath item={item} entry={{ ...entry, linkedEvent: "q.1" }} l={l} />),
    );
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-options button")!.click());
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-form .sf-solid")!.click());
    expect(node.textContent).toContain("Other members can see it");
    const input = node.querySelector(".sf-send-check textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        input,
        "Tuesday",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-send-check .sf-solid")!.click(),
    );
    expect(mocked.mock.calls.some(([, args]) => args?.["op"] === "answer")).toBe(false);
    expect(node.textContent).toContain("Question changed");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each(["accepted", "responded", "uncertain", "failed"])(
  "signals the board only after confirmed delivery (%s)",
  async (delivery) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const node = document.createElement("div"),
      root = createRoot(node);
    const callback = vi.fn();
    const mocked = vi
      .mocked(request)
      .mockReset()
      .mockImplementation(async (_, args) => {
        if (args?.["op"] === "previewReply")
          return {
            ok: true,
            token: "preview",
            text: "Sunday",
            report: "awaitingDM",
            subject: "Orca #1 · question · v1",
            lateSubject: "Stillflow · Orca #1 · question · v1",
          };
        if (args?.["op"] === "answer")
          return { ok: delivery !== "failed", delivery, receipt: "waiting" };
        if (args?.["op"] === "replyProgress") return new Promise(() => {});
        return true;
      });
    try {
      await act(async () =>
        root.render(
          <ReplyPath
            item={job}
            entry={{ ...entry, replyEvent: "question.1" }}
            l={l}
            onAccepted={callback}
          />,
        ),
      );
      const click = (q: string) =>
        act(async () => node.querySelector<HTMLButtonElement>(q)!.click());
      await click(".sf-options button");
      await click(".sf-form .sf-solid");
      expect(callback).not.toHaveBeenCalled();
      expect(node.textContent).toContain("No original linked yet");
      expect(node.textContent).not.toContain("View in Slack");
      expect(node.textContent).not.toContain("Stillflow · Orca #1");
      if (delivery === "accepted") {
        await click('.sf-send-check input[type="checkbox"]');
        expect(node.textContent).toContain("Stillflow · Orca #1");
      }
      await click(".sf-send-check .sf-solid");
      expect(
        mocked.mock.calls.find(([, args]) => args?.["op"] === "answer")?.[1]?.["allowLateDM"],
      ).toBe(delivery === "accepted" ? true : undefined);
      expect(callback).toHaveBeenCalledTimes(
        delivery === "accepted" || delivery === "responded" ? 1 : 0,
      );
      expect(mocked.mock.calls.filter(([, args]) => args?.["op"] === "answer")).toHaveLength(1);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);
