import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  appearance,
  forProfile,
  OrcaContext,
  resolveIdentity,
  selectedAgent,
  Status,
} from "./OrcaStatus";
import type { Profile } from "./continuity";
import AgentDesk from "./AgentDesk";
import { SourceBar } from "./SourceBar";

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
  const hub = {
    state: { profiles: [agent], installed: [], hooks: [], orca: true },
    error: false,
    dispatch,
  };
  const click = (selector: string) =>
    act(async () => node.querySelector<HTMLButtonElement>(selector)!.click());
  try {
    await act(async () =>
      host.render(
        <OrcaContext.Provider value={presence}>
          <AgentDesk l={l} hub={hub} start={{}} exit={() => {}} connect={() => {}} />
        </OrcaContext.Provider>,
      ),
    );
    expect(node.textContent).toContain("Slack connected");
    expect(node.textContent).not.toContain("Request Slack connection");
    expect(node.querySelector(".ag-heading img")?.getAttribute("src")).toBe(raw.picture);
    await click(".ag-refresh");
    expect(presence.refresh).toHaveBeenCalledOnce();
    expect(node.textContent).not.toContain("Chat");
    expect(node.querySelector('[aria-label="Handoff"]')).toBeNull();
    await click(".ag-project button");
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
      expect.objectContaining({ op: "save", followOrca: true, name: "agent", imageToken: "" }),
    );
    expect(JSON.stringify(dispatch.mock.calls)).not.toContain("Studio");
    expect(JSON.stringify(dispatch.mock.calls)).not.toContain(raw.picture);
  } finally {
    await act(async () => host.unmount());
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
