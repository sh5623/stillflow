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
import { SourceForm } from "./Forms";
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
  expect(html).not.toContain("Connect an existing bot");
  expect(html).not.toMatch(/Orca|Slack/);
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
    expect(node.textContent).toContain("Keep your current manager.");
    expect(node.textContent).not.toContain("opaque");
    expect(node.querySelector(".sf-first-options [aria-pressed='true']")?.textContent).toContain(
      "Connect existing Orca bot",
    );
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-first-actions .sf-solid")!.click(),
    );
    expect(apply).toHaveBeenCalledWith(
      expect.objectContaining({ profile: "opaque", orca: true, ledgers: false, useExisting: true }),
      null,
    );
    expect(apply).not.toHaveBeenCalledWith(
      expect.objectContaining({ learningSetup: expect.anything() }),
      null,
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

it("keeps provider-specific buttons out of a local-only profile and source setup", () => {
  const local = { ...studio, orca: false };
  for (const start of [{ tab: "setup" as const }, {}]) {
    const html = renderToStaticMarkup(
      <AgentDesk
        start={start}
        hub={{ state: local, error: false, dispatch: vi.fn() }}
        l={localize}
        exit={() => {}}
        connect={() => {}}
      />,
    );
    expect(html).not.toMatch(/Orca|Slack/);
  }
  const source = {
    profile: "opaque",
    profiles: ["opaque"],
    claude: true,
    codex: true,
    orca: false,
    orcaAgents: false,
    ledgers: false,
    folder: "builtin",
    cli: true,
    configured: true,
  };
  for (const cli of [true, false]) {
    const form = renderToStaticMarkup(
      <SourceForm
        initial={{ ...source, cli }}
        first={false}
        l={localize}
        onApply={async () => {}}
      />,
    );
    expect(form).not.toMatch(/Orca|Slack|Interview questions/);
    expect(form.includes("Add integration")).toBe(cli);
  }
  const configured = renderToStaticMarkup(
    <SourceForm
      initial={{ ...source, orca: true }}
      first={false}
      l={localize}
      onApply={async () => {}}
    />,
  );
  expect(configured).toContain("Orca");
});
it("shows optional services after explicit discovery without enabling them", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const save = vi.fn(async () => {});
  try {
    await act(async () =>
      root.render(
        <SourceForm
          initial={{
            profile: "mock",
            profiles: ["mock"],
            claude: true,
            codex: false,
            orca: false,
            orcaAgents: false,
            ledgers: false,
            folder: "builtin",
            cli: true,
            configured: true,
          }}
          first={false}
          l={localize}
          onApply={save}
        />,
      ),
    );
    await act(async () => node.querySelector<HTMLButtonElement>(".sf-integration-toggle")!.click());
    expect(node.textContent).toContain("Orca");
    expect(node.querySelector<HTMLInputElement>('[aria-label="Orca"] input')!.checked).toBe(false);
    expect(save).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("preserves each reviewer's explicit settings on list refresh and provider changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div"),
    root = createRoot(node);
  document.body.append(node);
  const dispatch = vi.fn(async () => ({ ok: true, models: [{ id: "demo", efforts: ["low"] }] }));
  const profile = {
    ...agent,
    model: "demo",
    effort: "high",
    savedOptions: { codex: { model: "second", effort: "low" } },
  };
  try {
    await act(async () =>
      root.render(
        <AgentDesk
          hub={{ state: { ...studio, profiles: [profile] }, error: false, dispatch }}
          l={localize}
          start={{ tab: "setup" }}
          exit={() => {}}
          connect={() => {}}
        />,
      ),
    );
    const values = () => [
      node.querySelector<HTMLInputElement>(".sf-reviewer input")!.value,
      node.querySelector<HTMLSelectElement>(".sf-reviewer select")!.value,
    ];
    const click = (text: string) =>
      act(async () =>
        [...node.querySelectorAll("button")].find((b) => b.textContent === text)!.click(),
      );
    await click("List models from Orca");
    expect(values()).toEqual(["demo", "high"]);
    expect(node.textContent).toContain("not listed");
    await click("Codex");
    expect(values()).toEqual(["second", "low"]);
    await click("Claude Code");
    expect(values()).toEqual(["demo", "high"]);
    await act(async () => node.querySelector<HTMLButtonElement>(".ag-save button")!.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ op: "save", provider: "claude", model: "demo", effort: "high" }),
    );
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

it.each(["copy", "named", "next", "disappeared"])(
  "reviews the destination without silently changing it (%s)",
  async (mode) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const node = document.createElement("div");
    const host = createRoot(node);
    const dispatch = vi.fn(async (_: Record<string, unknown>) => ({ ok: true }));
    const p: Profile = {
      ...agent,
      enabled: ["codex"],
      visits: [{ key: "known", at: Date.now() / 1000, provider: "codex" }],
    };
    const state: Studio = { ...studio, profiles: [p], hooks: ["codex"] };
    const draw = (active: boolean) =>
      act(async () =>
        host.render(
          <AgentDesk
            hub={{
              state: { ...state, profiles: [{ ...p, visits: active ? p.visits! : [] }] },
              error: false,
              dispatch,
            }}
            l={localize}
            start={{
              tab: "handoff",
              source: "sample",
              recipient: "codex",
              project: "Example",
              draft: "Review only the PDF",
              sessionLabels: { known: "Poster export" },
            }}
            exit={() => {}}
            connect={() => {}}
          />,
        ),
      );
    try {
      await draw(true);
      const choices = node.querySelector<HTMLSelectElement>(".ag-content select")!;
      const save = () => node.querySelector<HTMLButtonElement>(".ag-actions .sf-solid")!;
      expect(choices.value).toBe("");
      expect(save().textContent).toBe("Copy note");
      if (mode !== "copy") {
        await act(async () => {
          choices.value = mode === "next" ? "next-startup" : "known";
          choices.dispatchEvent(new Event("change", { bubbles: true }));
        });
        expect(save().textContent).toBe(
          mode === "next" ? "Queue for the next new Codex session" : "Queue for this Codex session",
        );
      }
      expect(dispatch).not.toHaveBeenCalled();
      if (mode === "disappeared") {
        await draw(false);
        expect(save().disabled).toBe(true);
        await act(async () => save().click());
        expect(dispatch).not.toHaveBeenCalled();
        return;
      }
      await act(async () => save().click());
      expect(dispatch).toHaveBeenCalledTimes(1);
      const payload = dispatch.mock.calls[0]![0];
      expect(payload).toMatchObject({
        op: "record",
        kind: "handoff",
        source: "sample",
        target: "codex",
        text: "Review only the PDF",
        copyNow: mode === "copy",
      });
      expect(payload["recipient"]).toBe(mode === "named" ? "known" : undefined);
      expect(payload["nextStartup"]).toBe(mode === "next" ? true : undefined);
    } finally {
      await act(async () => host.unmount());
      vi.unstubAllGlobals();
    }
  },
);
