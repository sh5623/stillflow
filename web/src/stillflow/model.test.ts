import { describe, it, expect } from "vitest";
import { arrange } from "./boardOrder";
import { activeWork } from "./history";
import { snapshot, providers } from "./model";

const enabled = { claude: true, codex: true, gemini: true, grok: true };
const row = {
  id: "claude:a",
  sources: ["claude"],
  client: "terminal",
  title: "Layout",
  state: "reply",
  updated: 500,
  questions: [{ title: "Which?", options: ["Top", "Bottom"] }],
};
function feed(rows: unknown[], unavailable: string[] = [], partialSources: string[] = []) {
  return JSON.stringify({ rows, unavailable, partialSources, checked: 1000 });
}

describe("live sessions", () => {
  it.each(providers)("accepts a structured %s question with an optional body", (provider) => {
    const item = { ...row, id: provider + ":a", sources: [provider] };
    expect(snapshot(feed([item]), enabled).items[0]?.questions).toEqual(row.questions);
    expect(snapshot(feed([{ ...item, questions: undefined }]), enabled).items[0]?.stage).toBe(
      "reply",
    );
    expect(snapshot(feed([item]), { ...enabled, [provider]: false }).items).toEqual([]);
  });
  it("keeps waits, errors, permissions and stale questions out of needs you", () => {
    for (const override of [
      { state: "running" },
      { state: "waiting" },
      { state: "done" },
      { state: "issue" },
      { approval: true },
    ]) {
      const item = snapshot(feed([{ ...row, ...override }]), enabled).items[0];
      expect(item?.stage).not.toBe("reply");
      expect(item?.questions).toEqual([]);
    }
  });
  it("omits unavailable, ambiguous and unrecognized sources", () => {
    const rows = [
      row,
      { ...row, id: "codex:a" },
      { ...row, sources: ["claude", "codex"] },
      { ...row, id: "orca:x", sources: ["orca"] },
    ];
    expect(snapshot(feed(rows, ["claude"]), enabled).items).toEqual([]);
    expect(snapshot(feed(rows), enabled).items).toHaveLength(1);
    expect(
      snapshot(feed([row], ["gemini"], ["grok"]), { ...enabled, gemini: false, grok: false }),
    ).toMatchObject({ unavailable: [], partial: [] });
  });
  it("separates an app with no readable session from work", () => {
    const { items, apps } = snapshot(feed([{ ...row, appOnly: true }]), enabled);
    expect(items).toEqual([]);
    expect(apps).toEqual(["claude"]);
  });
  it("always puts the most recent activity first, including completed work", () => {
    const items = snapshot(
      feed([
        row,
        { ...row, id: "claude:b", state: "running", updated: 900 },
        { ...row, id: "claude:c", state: "running", updated: 100 },
        { ...row, id: "claude:d", state: "done", updated: 950 },
      ]),
      enabled,
    ).items;
    expect(arrange(items).map((x) => x.id)).toEqual([
      "claude:d",
      "claude:b",
      "claude:a",
      "claude:c",
    ]);
    expect(items[0]?.id).toBe("claude:a");
  });
  it("uses session ID as the tie-breaker even if the source order changes", () => {
    const items = snapshot(
      feed([row, { ...row, id: "claude:b", state: "waiting" }]),
      enabled,
    ).items;
    expect(arrange(items)).toEqual(arrange([...items].reverse()));
  });
  it("keeps input requests on the left and moves ordinary waits and completed work to history", () => {
    const items = snapshot(
      feed([
        row,
        { ...row, id: "claude:b", state: "waiting" },
        { ...row, id: "claude:c", state: "waiting", approval: true },
        { ...row, id: "claude:d", state: "unconfirmed" },
        { ...row, id: "claude:e", state: "reply", approval: true },
        { ...row, id: "claude:f", state: "done" },
      ]),
      enabled,
    ).items;
    expect(activeWork(items).map((x) => x.id)).toEqual([
      "claude:a",
      "claude:c",
      "claude:d",
      "claude:e",
    ]);
  });
  it("rejects a malformed reading", () => {
    expect(() => snapshot("{}", enabled)).toThrow();
    expect(() => snapshot("{", enabled)).toThrow();
  });
});
