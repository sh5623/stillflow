import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { request } from "@/desktop/bridge";
import { Onboarding } from "./Welcome";
import { indexKnowledge } from "./knowledge";
import type { Profile, Recall } from "./continuity";
import { SetupCancelled, type SourceSettings } from "./store";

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
    await click(n, ".sf-first-options button:last-child");
    expect(n.querySelector<HTMLButtonElement>(submit)!.disabled).toBe(true);
    await click(n, ".sf-first-tool input");
    await click(n, ".sf-first-summary button");
    expect(request).toHaveBeenCalledWith("agent", { op: "choose" });
    await click(n, submit);
    expect(values).toHaveLength(1);
    expect(values[0]).toMatchObject({
      claude: false,
      codex: true,
      folder: "none",
      manage: false,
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
    await click(n, ".sf-first-options button:last-child");
    await click(n, ".sf-first-summary button");
    await click(n, ".sf-first-options button:first-child");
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
    await click(n, ".sf-first-options button:last-child");
    const notes = ".sf-first-summary input[type=checkbox]";
    expect(n.querySelector<HTMLInputElement>(notes)?.checked).toBe(false);
    await click(n, notes);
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
      folder: "builtin",
      learningSetup: { inputs: ["codex"], provider: "codex", model: "demo", effort: "high" },
    });
  });
});
it("keeps existing collections and bot-managed setup read-only", async () => {
  for (const bot of [true, false])
    await setup(
      bot ? { profiles: ["one"], profile: "one", fresh: true } : { fresh: false },
      async (n, values) => {
        if (!bot) {
          await click(n, ".sf-first-options button:last-child");
          await click(n, ".sf-first-summary button");
        }
        await click(n, ".sf-first-actions .sf-solid");
        expect(values[0]?.manage).toBe(false);
      },
    );
});

it("starts with observation for a new CLI user and never installs anything on that path", async () => {
  await setup({ fresh: true }, async (n, values) => {
    expect(n.querySelector(".sf-first-options [aria-pressed=true]")?.textContent).toBe(
      "View work only",
    );
    await click(n, ".sf-first-actions .sf-solid");
    expect(values[0]).toMatchObject({
      claude: true,
      codex: true,
      manage: false,
      orca: false,
      ledgers: false,
    });
    expect(values[0]?.learningSetup).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });
});
it("links an existing knowledge folder read-only with the existing bot and its interviews", async () => {
  await setup({ profile: "example", profiles: ["example"], fresh: true }, async (n, values) => {
    vi.mocked(request).mockResolvedValueOnce("folder-token");
    await click(n, ".sf-first-summary button");
    await click(n, ".sf-first-summary input");
    await click(n, ".sf-first-actions .sf-solid");
    expect(request).toHaveBeenCalledExactlyOnceWith("choose");
    expect(values[0]).toMatchObject({
      profile: "example",
      orca: true,
      ledgers: true,
      manage: false,
      useExisting: true,
      folder: "folder-token",
    });
    expect(values[0]?.learningSetup).toBeUndefined();
  });
});
it("discards bot-only selections when switching to a board", async () => {
  await setup({ profile: "example", profiles: ["example"], fresh: true }, async (n, values) => {
    vi.mocked(request).mockResolvedValueOnce("folder-token");
    await click(n, ".sf-first-summary button");
    await click(n, ".sf-first-summary input");
    await click(n, ".sf-first-options button:first-child");
    await click(n, ".sf-first-actions .sf-solid");
    expect(values[0]).toMatchObject({
      profile: "",
      orca: false,
      ledgers: false,
      folder: "none",
      manage: false,
    });
    expect(values[0]?.useExisting).toBeUndefined();
  });
});
it("late setup submits only scoped learning inputs and distinguishes cancellation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const n = document.createElement("div"),
    root = createRoot(n);
  const connect = vi.fn(async () => {
    throw new SetupCancelled();
  });
  const back = vi.fn();
  vi.mocked(request)
    .mockReset()
    .mockResolvedValue({ ok: true, token: "chosen", project: "Gallery" });
  try {
    await act(async () =>
      root.render(
        <Onboarding
          sources={{ ...sources, configured: true, folder: "connected", codex: true }}
          l={l}
          back={back}
          connect={connect}
        />,
      ),
    );
    expect(n.querySelectorAll(".sf-first-tool input:checked")).toHaveLength(1);
    await click(n, ".sf-first-summary button");
    await click(n, ".sf-first-actions .sf-solid");
    expect(connect).toHaveBeenCalledExactlyOnceWith({
      provider: "codex",
      inputs: ["codex"],
      token: "chosen",
      model: "",
      effort: "",
    });
    expect(n.querySelector("[role=status]")?.textContent).toContain("cancelled");
    expect(n.querySelector("[role=alert]")).toBeNull();
    await click(n, ".ag-back");
    expect(back).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
it("opens on the board with a sample scene and keeps every other path on the first screen", async () => {
  await setup({ fresh: true, profiles: ["key"], botNames: { key: "Pine" } }, async (n, values) => {
    expect(n.querySelector("h2")?.textContent).toBe("Find the coding session that needs you");
    expect(n.querySelector(".sf-first-options [aria-pressed=true]")?.textContent).toBe(
      "View work only",
    );
    expect(n.querySelectorAll(".sf-first-summary .demo-sessions li")).toHaveLength(3);
    expect(n.querySelectorAll(".sf-first-summary .demo-turn")).toHaveLength(1);
    expect([...n.querySelectorAll(".sf-first-options button")].map((b) => b.textContent)).toEqual([
      "View work only",
      "Source settings and folders",
      "Connect existing Orca bot",
      "AI reviews and delivery",
    ]);
    expect(n.querySelector(".sf-first-options details")?.hasAttribute("open")).toBe(false);
    expect(n.querySelector(".sf-first-options summary")?.textContent).toContain("Optional");
    const actions = n.querySelector(".sf-first-actions")!.textContent;
    expect(n.querySelector(".sf-more-sources")).toBeTruthy();
    expect(actions).toContain("Try an example");
    await click(n, ".sf-first-actions .sf-solid");
    expect(values[0]).toMatchObject({
      claude: true,
      codex: true,
      orca: false,
      profile: "",
      manage: false,
    });
    expect(values[0]?.learningSetup).toBeUndefined();
    expect(values[0]?.useExisting).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });
});
it("keeps every sample path out of the real board, profile and outbox", async ({
  onTestFinished,
}) => {
  const proto = HTMLDialogElement.prototype;
  for (const name of ["showModal", "close"] as const) {
    const prior = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(proto, name, {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = name === "showModal";
      },
    });
    onTestFinished(() => {
      if (prior) Object.defineProperty(proto, name, prior);
      else Reflect.deleteProperty(proto, name);
    });
  }
  await setup({}, async (n, values) => {
    const content = () => n.querySelector(".sf-example-content")?.textContent;
    for (const reject of [false, true])
      for (const path of ["once", "used", "revoked"] as const) {
        await click(n, ".sf-demo-link");
        await click(n, ".sf-example .sf-solid");
        await click(n, ".demo-terminal button:nth-of-type(" + (reject ? 2 : 1) + ")");
        await click(n, ".sf-example .sf-solid");
        expect(content()).toContain(reject ? "409 Conflict" : "200 ord_1042");
        await click(n, ".sf-example .sf-solid");
        expect(n.querySelector(".demo-rule")?.textContent).toContain(
          reject ? "rejected with 409" : "existing order",
        );
        await click(n, ".sf-example " + (path === "once" ? ".sf-soft" : ".sf-solid"));
        if (path === "once") {
          expect(n.querySelector(".sf-example h2")?.textContent).toContain("stays");
          expect(content()).not.toContain("Shared with");
        } else {
          expect(content()).toContain("Sharing off");
          await click(n, ".sf-example .sf-solid");
          expect(content()).toContain("Use unconfirmed");
          await click(n, ".sf-example " + (path === "used" ? ".sf-solid" : ".sf-soft"));
          expect(content()).toContain(path === "used" ? "Use confirmed" : "Revoked");
        }
        await click(n, ".sf-example .sf-solid");
        expect(n.querySelector(".sf-example")).toBeNull();
      }
    expect(values).toHaveLength(0);
    expect(request).not.toHaveBeenCalled();
  });
});

it("connects Orca sessions explicitly without a bot or either coding CLI", async () => {
  await setup({ installed: [], cli: true }, async (n, values) => {
    expect(n.textContent).toContain("Explore without sources");
    await click(n, ".sf-first-tool input");
    expect(n.textContent).toContain("Open board");
    await click(n, ".sf-first-actions .sf-solid");
    expect(values[0]).toMatchObject({
      orcaAgents: true,
      orca: false,
      claude: false,
      codex: false,
      profile: "",
      manage: false,
      folder: "none",
    });
    expect(values[0]?.learningSetup).toBeUndefined();
  });
});
