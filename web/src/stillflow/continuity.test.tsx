import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { it, expect, vi } from "vitest";
import { indexKnowledge } from "./knowledge";
import {
  sourceRecipient,
  initialProfile,
  pendingOf,
  rulesOf,
  type Profile,
  type Studio,
} from "./continuity";
import { Onboarding, Paths } from "./Welcome";
import AgentDesk from "./AgentDesk";

const agent: Profile = {
  id: "one",
  name: "Sample",
  icon: "bird",
  provider: "claude",
  model: "",
  purpose: "Review the evidence.",
  effort: "",
  template: "reviewer",
  project: "Example",
  enabled: [],
  records: [
    {
      id: "c",
      kind: "candidate",
      status: "candidate",
      text: "Check a claim",
      origins: [],
      created: 1,
      sessions: [],
    },
    {
      id: "r",
      kind: "candidate",
      status: "rule",
      text: "Approved rule",
      origins: [],
      created: 2,
      sessions: [],
    },
  ],
};
const localize = (_: string, en: string) => en;
const studio: Studio = { profiles: [agent], hooks: [], installed: ["claude", "codex"], orca: true };
it("isolates the manager from work in a different or ambiguous folder", () => {
  expect(initialProfile([agent], { source: "job:2", project: "Other" })).toBeUndefined();
  expect(
    initialProfile([agent, { ...agent, id: "other" }], { source: "job:2", project: "Example" }),
  ).toBeUndefined();
  expect(initialProfile([agent], { source: "job:2", project: "Example" })).toBe(agent);
  expect(initialProfile([agent], { id: "missing" })).toBeUndefined();
});
it("indexes only reviewed local guidance and suspends it for an external manager", () => {
  expect(pendingOf(agent).map((x) => x.id)).toEqual(["c"]);
  expect(rulesOf(agent).map((x) => x.id)).toEqual(["r"]);
  const index = indexKnowledge(undefined, [agent]);
  expect(index.groups.get("judgment")?.map((e) => e.title)).toEqual(["Approved rule"]);
  const linked: Profile = { ...agent, provider: "orca" };
  expect(pendingOf(linked)).toEqual([]);
  expect(indexKnowledge(undefined, [linked]).byId.size).toBe(0);
});
it("offers optional setup and preserves a non-agent board", () => {
  const html = renderToStaticMarkup(<Paths l={localize} available={false} choose={() => {}} />);
  expect(html).toContain("Just the board");
  expect(html).toContain("Create an agent");
  expect(html).toContain("disabled");
});
it("preserves a linked bot selection during first-run onboarding without auto-enabling hooks", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const apply = vi.fn(async () => {});
  try {
    await act(async () =>
      root.render(
        <Onboarding
          sources={{
            profile: "opaque",
            profiles: ["opaque"],
            claude: false,
            codex: false,
            orca: false,
            orcaAgents: false,
            ledgers: false,
            folder: "",
            cli: true,
            configured: false,
          }}
          l={localize}
          language={async () => {}}
          apply={apply}
        />,
      ),
    );
    await act(async () => node.querySelector<HTMLButtonElement>(".ag-paths button")?.click());
    expect(node.textContent).toContain("Select your existing bot");
    expect(node.textContent).not.toContain("opaque");
    await act(async () => {
      node
        .querySelector("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(apply).toHaveBeenCalledWith(
      expect.objectContaining({ profile: "opaque", orca: true, ledgers: false }),
      { setupRoute: "existing" },
    );
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
it("asks for confirmation before keeping a proposed rule", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const host = createRoot(node);
  const dispatch = vi.fn(async () => ({ ok: true }));
  try {
    await act(async () =>
      host.render(
        <AgentDesk
          hub={{ state: studio, error: false, dispatch }}
          l={localize}
          start={{ tab: "review" }}
          exit={() => {}}
          connect={() => {}}
        />,
      ),
    );
    expect(dispatch).not.toHaveBeenCalled();
    expect(node.textContent).toContain("Check a claim");
    await act(async () => {
      node.querySelector<HTMLButtonElement>(".ag-record .sf-solid")!.click();
    });
    expect(dispatch).toHaveBeenCalledWith({
      op: "decide",
      id: "one",
      record: "c",
      action: "approve",
      text: "Check a claim",
    });
  } finally {
    await act(async () => host.unmount());
    vi.unstubAllGlobals();
  }
});
it("never submits data just by previewing a handoff", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const host = createRoot(node);
  const dispatch = vi.fn(async () => ({ ok: true }));
  try {
    await act(async () =>
      host.render(
        <AgentDesk
          hub={{ state: studio, error: false, dispatch }}
          l={localize}
          start={{
            source: "job:3",
            tab: "handoff",
            recipient: "codex",
            input: "Original source",
            project: "Example",
          }}
          exit={() => {}}
          connect={() => {}}
        />,
      ),
    );
    const field = node.querySelector("textarea")!;
    expect(field.value).toBe("");
    expect(node.querySelector(".ag-reference p")?.textContent).toBe("Original source");
    expect(node.querySelector<HTMLButtonElement>(".ag-actions .sf-solid")?.disabled).toBe(true);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        field,
        "Test result",
      );
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(node.textContent).toContain("Automatic delivery is off");
    expect(node.textContent).toContain("Copy note");
    expect(node.querySelector(".ag-choices [aria-pressed=true]")?.textContent).toBe("Codex");
    await act(async () => {
      node.querySelector<HTMLButtonElement>(".ag-actions .sf-solid")!.click();
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        op: "record",
        kind: "handoff",
        copyNow: true,
        target: "codex",
        source: "job:3",
        text: "Test result",
      }),
    );
  } finally {
    await act(async () => host.unmount());
    vi.unstubAllGlobals();
  }
});

it("prefers the actual tool and leaves ambiguous recipients unset", () => {
  expect(sourceRecipient(["claude"], ["Claude Code"])).toBe("claude");
  expect(sourceRecipient(["orca", "agent"], ["Codex"])).toBe("codex");
  expect(sourceRecipient(["agent"], ["agent"])).toBeUndefined();
  expect(sourceRecipient(["codex"], ["Claude"])).toBeUndefined();
});
