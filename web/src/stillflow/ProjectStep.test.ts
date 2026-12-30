import { expect, it, vi } from "vitest";
import type { Hub, Profile, Recall } from "./continuity";
import type { SourceSettings } from "./store";
import { projectStep, receipt, registered } from "./ProjectStep";

const l = (_: string, en: string) => en;
const sources: SourceSettings = {
  profile: "",
  profiles: [],
  folder: "connected",
  cli: false,
  configured: true,
  orca: false,
  orcaAgents: false,
  claude: true,
  codex: true,
  ledgers: false,
};
const profile: Profile = {
  id: "p",
  project: "Gallery",
  name: "A",
  provider: "claude",
  purpose: "",
  icon: "sun",
  template: "",
  model: "",
  effort: "",
  enabled: ["claude", "codex"],
  records: [],
};
const record: Recall = {
  id: "r",
  kind: "candidate",
  status: "rule",
  text: "private text",
  sessions: [],
  origins: [],
  created: 123,
};
const hub = (profiles: Profile[]): Hub => ({
  state: { profiles, installed: ["claude", "codex"], hooks: ["codex"], orca: false },
  error: false,
  dispatch: vi.fn(),
});
it("keeps a bot, a hidden manager and an unreadable profile out of quick setup", () => {
  const quick = vi.fn(),
    open = vi.fn();
  const none = hub([]);
  projectStep(none, sources, l, open, quick)?.action();
  expect(quick).toHaveBeenCalledOnce();
  for (const h of [
    hub([{ ...profile, provider: "orca" }]),
    hub([{ ...profile, botManaged: true }]),
    hub([profile, { ...profile, id: "other" }]),
    { ...none, error: true },
    { ...none, state: { ...none.state, managerHold: true } },
    { ...none, state: { ...none.state, unreadable: 1 } },
  ]) {
    expect(projectStep(h, sources, l, open, quick)).toBeUndefined();
  }
  expect(projectStep(none, { ...sources, orca: true }, l, open, quick)).toBeUndefined();
  expect(projectStep(none, { ...sources, ledgers: true }, l, open, quick)).toBeUndefined();
  expect(open).not.toHaveBeenCalled();
});
it("brings a repeated decision to its original reviewer only until they keep or edit it", () => {
  const open = vi.fn();
  const choose = (profiles: Profile[]) =>
    projectStep(
      hub(profiles),
      sources,
      l,
      open,
      vi.fn(),
      [
        {
          key: "s",
          state: "open",
          revision: "",
          at: 0,
          tracked: false,
          repeats: [{ rule: "r", at: 200000, event: "q" }],
        },
      ],
      201000,
    );
  const owner = { ...profile, records: [record] };
  const other = { ...profile, id: "other" };
  const result = choose([other, owner]);
  expect(result?.title).toBe("Revisit a repeated decision");
  expect(result?.body).not.toContain(record.text);
  result?.action();
  expect(open).toHaveBeenCalledWith({ id: "p", tab: "review", record: "r" });
  expect(choose([other, { ...owner, records: [{ ...record, reviewedAt: 201 }] }])).toBeUndefined();
  expect(choose([other, { ...owner, botManaged: true }])).toBeUndefined();
  expect(choose([owner, { ...owner, id: "other" }])).toBeUndefined();
});
it("takes a user directly to the right draft, candidate and receipt without claiming use", () => {
  const open = vi.fn();
  const step = (records: Recall[]) =>
    projectStep(hub([{ ...profile, records }]), sources, l, open, vi.fn())!;
  step([]).action();
  expect(open).toHaveBeenLastCalledWith({ id: "p", tab: "review", compose: true });
  const pending = step([{ ...record, status: "candidate" }]);
  expect(pending.body).not.toContain(record.text);
  pending.action();
  expect(open).toHaveBeenLastCalledWith({ id: "p", tab: "review", record: "r" });
  expect(step([record]).body).toContain("Codex");
  expect(step([record]).body).not.toContain("Claude");
  const delivered = { ...record, sessions: ["codex/secret"] };
  expect(step([delivered]).body).toBe("Shared with 1 session · Use unconfirmed");
  expect(receipt({ ...delivered, usedAt: 155 }, l)).toContain("Use confirmed");
  expect(registered({ ...profile, botManaged: true }, hub([profile]))).toEqual([]);
  expect(registered(profile, { ...hub([profile]), error: true })).toEqual([]);
});
