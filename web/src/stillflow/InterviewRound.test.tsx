import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { groupInterviews, InterviewRound } from "./InterviewRound";
import { collect } from "./model";
import { request } from "@/desktop/bridge";
import type { Entry } from "@/lib/api/generated/Entry";

vi.mock("@/desktop/bridge", () => ({ request: vi.fn() }));
const one: Entry = {
  id: "decision:alpha",
  title: "Format",
  question: "Which paper?",
  kind: "decision",
  status: "asked",
  info: [],
  links: [],
  at: 100,
  next: null,
  options: ["White", "Blue"],
  interview: { batch: 10, number: 1, total: 2, stamp: "alpha", route: "route1" },
};
const two: Entry = {
  ...one,
  id: "decision:beta",
  title: "When",
  question: "Send when?",
  options: ["Friday", "Monday"],
  interview: { batch: 10, number: 2, total: 2, stamp: "beta", route: "route2" },
};
function grouped(entries: Entry[]) {
  const rows = collect({ entries, traces: [], flow: [], unavailable: [], checked: 10 });
  return groupInterviews(rows, new Map(entries.map((e) => [e.id, e])), true).filter(
    (e) => e.stage === "reply",
  );
}
it("collapses a verified round, not unrelated items with the same timestamps", () => {
  const { interview, ...other } = one;
  const third = { ...other, id: "decision:delta" };
  const cards = grouped([two, third, one]);
  expect(cards).toHaveLength(2);
  expect(cards[0]?.interview?.map((q) => q.id)).toEqual([one.id, two.id]);
  const partial = grouped([two, { ...one, status: "applied" }]);
  expect(partial[0]?.title).toBe("Interview · 1 of 2 left");
  expect(partial[0]?.interview?.[0]?.interview?.number).toBe(2);
  expect(
    grouped([two, { ...one, interview: { ...interview!, handled: true } }])[0]?.interview,
  ).toEqual([two]);
  expect(
    grouped([
      { ...one, status: "answered" },
      { ...two, status: "applied" },
    ]),
  ).toHaveLength(0);
});
it("preserves a partial draft and copies only the original selected number", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  const root = createRoot(node);
  const api = vi
    .mocked(request)
    .mockReset()
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce("slack");
  const mark = vi.fn();
  const drafts = new Map();
  const draw = (members: Entry[]) =>
    act(async () =>
      root.render(
        <InterviewRound
          key={members.length}
          members={members}
          l={(_, en) => en}
          drafts={drafts}
          mark={mark}
          inspect={vi.fn()}
        />,
      ),
    );
  try {
    await draw([one, two]);
    expect(node.querySelector('[aria-pressed="true"]')).toBeNull();
    await act(async () =>
      node.querySelectorAll<HTMLButtonElement>(".sf-options button")[2]!.click(),
    );
    expect(api).not.toHaveBeenCalled();
    await draw([two]);
    expect(node.querySelector("textarea")?.value).toBe("Friday");
    expect(node.querySelector(".sf-round-preview")?.textContent).toBe("2. Friday");
    await act(async () => node.querySelectorAll<HTMLButtonElement>(".sf-solid")[1]!.click());
    expect(api.mock.calls).toEqual([
      ["copyReply", { text: "2. Friday" }],
      ["openQuestion", { id: two.id, questionKey: "beta", slackRoute: "route2" }],
    ]);
    expect(mark).not.toHaveBeenCalled();
    await act(async () =>
      node.querySelector<HTMLButtonElement>(".sf-round-actions button:last-child")!.click(),
    );
    expect(mark).toHaveBeenCalledWith(two.id, "beta", true);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
