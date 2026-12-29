import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { request } from "@/desktop/bridge";
import { Onboarding } from "./Welcome";
import { indexKnowledge } from "./knowledge";
import type { Profile, Recall } from "./continuity";
import type { SourceSettings } from "./store";

vi.mock("@/desktop/bridge", () => ({ request: vi.fn() }));
const sources: SourceSettings = {
  configured: false,
  profile: "",
  profiles: [],
  cli: true,
  folder: "builtin",
  orca: false,
  orcaAgents: false,
  ledgers: false,
  codex: false,
  claude: false,
  installed: ["claude", "codex"],
};
const l = (_: string, en: string) => en;
async function setup(
  overrides: Partial<SourceSettings>,
  run: (node: HTMLDivElement, submissions: SourceSettings[]) => Promise<void>,
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const values: SourceSettings[] = [];
  vi.mocked(request)
    .mockReset()
    .mockResolvedValue({ ok: true, token: "chosen", project: "Gallery" });
  try {
    await act(async () =>
      root.render(
        <Onboarding
          l={l}
          sources={{ ...sources, ...overrides }}
          language={async () => {}}
          apply={async (v) => {
            values.push(v);
          }}
        />,
      ),
    );
    expect(request).not.toHaveBeenCalled();
    await run(node, values);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
}
const click = (node: HTMLDivElement, s: string) =>
  act(async () => node.querySelector<HTMLButtonElement>(s)!.click());
it("assigns one reviewer, requires a project and tracks only selected tools", async () => {
  await setup({}, async (n, values) => {
    const submit = ".sf-first-actions .sf-solid";
    expect(n.querySelector<HTMLButtonElement>(submit)!.disabled).toBe(true);
    await click(n, ".sf-first-tool input");
    await click(n, ".sf-first-summary button");
    expect(request).toHaveBeenCalledWith("agent", { op: "choose" });
    await click(n, submit);
    expect(values).toHaveLength(1);
    expect(values[0]).toMatchObject({
      claude: false,
      codex: true,
      learningSetup: { token: "chosen", provider: "codex" },
    });
    expect(values[0]?.useExisting).toBeUndefined();
  });
});
it("uses the connected manager without opting into a second reviewer", async () => {
  await setup(
    { profile: "key", profiles: ["key"], botNames: { key: "Pine" } },
    async (n, values) => {
      expect(n.textContent).toContain("Pine");
      await click(n, ".sf-first-actions .sf-solid");
      expect(values[0]).toMatchObject({
        useExisting: true,
        orca: true,
        profile: "key",
        ledgers: false,
      });
      expect(values[0]?.learningSetup).toBeUndefined();
      expect(request).not.toHaveBeenCalled();
    },
  );
});
it("lets a new user start with no AI CLI or data access", async () => {
  await setup({ installed: [], cli: false }, async (n, values) => {
    await click(n, ".sf-first-actions .sf-solid");
    expect(values[0]).toMatchObject({ claude: false, codex: false, orca: false });
    expect(values[0]?.learningSetup).toBeUndefined();
  });
});
it("view only never carries a prior folder or bot selection into learning", async () => {
  await setup({}, async (n, values) => {
    await click(n, ".sf-first-summary button");
    await click(n, ".sf-first-options button:last-child");
    await click(n, ".sf-first-actions .sf-solid");
    expect(values[0]?.learningSetup).toBeUndefined();
  });
});
it("only approved revisions show in project memory", () => {
  const rule: Recall = {
    id: "one",
    kind: "candidate",
    status: "rule",
    text: "Keep dates visible",
    origins: [],
    sessions: [],
    created: 1,
  };
  const profile: Profile = {
    id: "profile",
    purpose: "",
    model: "",
    effort: "",
    icon: "sprout",
    template: "coordinator",
    enabled: [],
    provider: "codex",
    name: "agent",
    project: "Gallery",
    records: [
      rule,
      { ...rule, id: "two", status: "candidate" },
      { ...rule, id: "three", status: "revoked" },
    ],
  };
  expect(indexKnowledge(undefined, [profile]).byId.size).toBe(1);
  expect(indexKnowledge(undefined, [{ ...profile, provider: "orca" }]).byId.size).toBe(0);
});
it("sends explicit reviewer options only with project consent", async () => {
  await setup({ fresh: true, cli: false, installed: ["codex"] }, async (n, values) => {
    const model = n.querySelector<HTMLInputElement>(".sf-reviewer input")!;
    const effort = n.querySelector<HTMLSelectElement>(".sf-reviewer select")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        model,
        "demo",
      );
      model.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      effort.value = "high";
      effort.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(n, ".sf-first-summary button");
    await click(n, ".sf-first-actions .sf-solid");
    expect(values[0]).toMatchObject({
      manage: true,
      learningSetup: { inputs: ["codex"], provider: "codex", model: "demo", effort: "high" },
    });
  });
});
it("keeps existing collections and bot-managed setup read-only", async () => {
  for (const bot of [true, false])
    await setup(
      bot ? { profiles: ["one"], profile: "one", fresh: true } : { fresh: false },
      async (n, values) => {
        if (!bot) await click(n, ".sf-first-summary button");
        await click(n, ".sf-first-actions .sf-solid");
        expect(values[0]?.manage).toBe(false);
      },
    );
});
