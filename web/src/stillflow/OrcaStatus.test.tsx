import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { request } from "@/desktop/bridge";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  appearance,
  managerHeader,
  forProfile,
  OrcaContext,
  resolveIdentity,
  selectedAgent,
  SlackTracking,
  Status,
} from "./OrcaStatus";
import type { Profile } from "./continuity";
import AgentDesk from "./AgentDesk";
import { SourceBar } from "./SourceBar";

vi.mock("@/desktop/bridge", () => ({ desktop: true, request: vi.fn() }));
const l = (_: string, en: string) => en;
const agent: Profile = {
  id: "unit",
  project: "",
  name: "agent",
  provider: "orca",
  followOrca: true,
  icon: "sprout",
  purpose: "",
  model: "",
  effort: "",
  template: "coordinator",
  enabled: [],
  records: [],
};
const raw = {
  ok: true,
  bound: true,
  linkedProfiles: ["unit"],
  paused: false,
  slack: true,
  profileName: "Studio",
  picture: "data:image/png;base64,R0lG",
};
const identity = resolveIdentity(raw);
const presence = { identity, checking: false, refresh: vi.fn() };

it("follows only the selected manager and respects a local override", () => {
  expect(appearance(agent, identity)).toMatchObject({ name: "Studio", picture: raw.picture });
  expect(
    appearance(agent, resolveIdentity({ ...raw, profileName: "Edited", picture: undefined })),
  ).toMatchObject({ name: "Edited", picture: undefined });
  expect(appearance({ ...agent, followOrca: false, name: "Alias" }, identity).name).toBe("Alias");
  expect(forProfile(identity, { ...agent, id: "another" }).status).toBe("mismatch");
  expect(selectedAgent([{ ...agent, provider: "claude" }], identity)).toBeUndefined();
  expect(
    selectedAgent([agent, { ...agent, id: "another", followOrca: false }], {
      ...identity,
      profiles: ["unit", "another"],
    }),
  ).toBeUndefined();
  expect(agent.name).toBe("agent");
});
it("never calls a paused, unavailable or unverified Slack connector complete", () => {
  for (const data of [
    undefined,
    { ...raw, bound: false },
    { ...raw, ok: false },
    { ...raw, paused: true },
    { ...raw, linkedProfiles: [] },
    { ok: true, bound: true, paused: false, linkedProfiles: ["unit"] },
  ]) {
    const view = resolveIdentity(data);
    const html = renderToStaticMarkup(
      <OrcaContext.Provider value={{ ...presence, identity: view }}>
        <Status p={agent} l={l} onLink={vi.fn()} />
      </OrcaContext.Provider>,
    );
    expect(html).not.toContain("Slack connected");
    expect(html).not.toContain("Request Slack connection");
    expect(appearance(agent, view).name).toBe("agent");
  }
});
it("shows connection proof without sending and never saves the external display values", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const host = createRoot(node);
  const dispatch = vi.fn(async () => ({ ok: true }));
  const client = new QueryClient();
  vi.mocked(request).mockResolvedValue(raw);
  const hub = {
    state: {
      profiles: [{ ...agent, managerKey: "selected" }],
      installed: [],
      hooks: [],
      orca: true,
      bots: [{ key: "selected", name: "Studio" }],
    },
    error: false,
    dispatch,
  };
  const click = (selector: string) =>
    act(async () => node.querySelector<HTMLButtonElement>(selector)!.click());
  try {
    await act(async () =>
      host.render(
        <QueryClientProvider client={client}>
          <OrcaContext.Provider value={presence}>
            <AgentDesk l={l} hub={hub} start={{}} exit={() => {}} connect={() => {}} />
          </OrcaContext.Provider>
        </QueryClientProvider>,
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
    expect(node.textContent).toContain("Slack connected");
    expect(node.textContent).not.toContain("Request Slack connection");
    expect(node.querySelector(".ag-heading img")?.getAttribute("src")).toBe(raw.picture);
    await click(".ag-refresh");
    expect(request).toHaveBeenCalledWith("agent", { op: "external", managerKey: "selected" });
    expect(node.textContent).not.toContain("Chat");
    expect(node.querySelector('[aria-label="Handoff"]')).toBeNull();
    await click(".ag-project button");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
    await click(".ag-mode button:last-child");
    expect(node.querySelector<HTMLInputElement>(".ag-setup input")!.value).toBe("agent");
    await click(".ag-mode button:first-child");
    expect(dispatch).not.toHaveBeenCalled();
    await act(async () => {
      node
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        op: "save",
        managerKey: "selected",
        followOrca: true,
        name: "agent",
        imageToken: "",
        model: "",
        effort: "",
      }),
    );
    expect(JSON.stringify(dispatch.mock.calls)).not.toContain("Studio");
    expect(JSON.stringify(dispatch.mock.calls)).not.toContain(raw.picture);
  } finally {
    await act(async () => host.unmount());
    client.clear();
    vi.unstubAllGlobals();
  }
});

it("separates All sources, individual filters, connection status and settings", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const settings = vi.fn(),
    setFilter = vi.fn();
  try {
    await act(async () =>
      root.render(
        <SourceBar
          l={l}
          feeds={["claude", "codex", "agent"]}
          visible={[]}
          filter="claude"
          setFilter={setFilter}
          busy={false}
          failed={false}
          unavailable={[]}
          stats={0}
          waiting={0}
          expanded={false}
          toggleWaiting={vi.fn()}
          settingsOpen={false}
          settings={settings}
        />,
      ),
    );
    node.querySelector<HTMLElement>('[role="status"]')!.click();
    expect(node.querySelector('[role="status"]')!.tagName).toBe("SPAN");
    expect(setFilter).not.toHaveBeenCalled();
    node.querySelector<HTMLButtonElement>(".sf-feed-strip button:nth-child(2)")!.click();
    expect(setFilter).toHaveBeenCalledWith("codex");
    node.querySelector<HTMLButtonElement>(".sf-all-sources")!.click();
    expect(setFilter).toHaveBeenLastCalledWith("");
    expect(settings).not.toHaveBeenCalled();
    node.querySelector<HTMLButtonElement>('[aria-label="Source settings"]')!.click();
    expect(settings).toHaveBeenCalledOnce();
    expect(setFilter).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("does not replace the assigned manager or flag a disconnect when a different feed is shown", () => {
  const studio = {
    orca: true,
    installed: [],
    hooks: [],
    profiles: [{ ...agent, managerKey: "bound" }],
    bots: [
      { key: "bound", name: "Pine" },
      { key: "other", name: "Maple" },
    ],
  };
  const feed = resolveIdentity({ ...raw, linkedProfiles: [], profileName: "Maple" });
  expect(selectedAgent(studio.profiles, feed)).toBeUndefined();
  for (const view of [feed, resolveIdentity(undefined)]) {
    const { contact, issue } = managerHeader(studio, view);
    expect(contact?.name).toBe("Pine");
    expect(contact?.picture).toBeUndefined();
    expect(issue).toBe(false);
  }
  expect(managerHeader({ ...studio, bots: [] }, feed).issue).toBe(true);
});

it("offers one reviewed setup action for the selected Slack bot and no disconnect shortcut", () => {
  function render(profile: Profile, changes: Partial<typeof identity>) {
    return renderToStaticMarkup(
      <OrcaContext.Provider
        value={{ ...presence, identity: { ...identity, slackTracking: false, ...changes } }}
      >
        <SlackTracking setupOnly p={profile} l={l} />
      </OrcaContext.Provider>,
    );
  }
  expect(render(agent, {})).toContain("Review setup");
  expect(render(agent, { slackTracking: true })).toBe("");
  const update = render(agent, { slackTracking: true, questionPolicyUpdate: true });
  expect(update).toContain("Review decision tracking update");
  expect(update).not.toContain("Remove question tracking");
  expect(render({ ...agent, provider: "claude" }, {})).toBe("");
  expect(render(agent, { profiles: ["different"] })).toBe("");
  expect(render(agent, { slack: false })).toBe("");
});
