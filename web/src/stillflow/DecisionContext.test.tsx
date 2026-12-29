import { renderToStaticMarkup } from "react-dom/server";
import { it, expect } from "vitest";
import { DecisionContext } from "./DecisionContext";
import { indexKnowledge } from "./knowledge";
import type { Item } from "./model";
import type { Entry } from "@/lib/api/generated/Entry";
const entry: Entry = {
  id: "job:4",
  status: "needs_you",
  replyEvent: "ask.7",
  title: "Sample",
  kind: "job",
  context: "A short summary",
  question: "Original question",
  info: [],
  links: ["chat:example", "attachment:markdown"],
  next: null,
  at: 1,
};
function render(title: string, verified = true) {
  const { replyEvent: _event, ...unverified } = entry;
  const index = indexKnowledge({
    entries: [entry],
    traces: [
      {
        job: entry.id,
        created: null,
        request: "Recorded request",
        goal: "Test on Mac",
        branches: [],
      },
    ],
    flow: [],
    unavailable: [],
    checked: 0,
  });
  const item: Item = {
    id: entry.id,
    title: "Sample",
    space: "work",
    source: "live",
    live: {
      sources: ["agent"],
      project: "Studio",
      stale: false,
      questions: [{ title, options: [] }],
    },
    stage: "reply",
    details: ["Test on Mac"],
    links: [],
    agents: [],
    updated: 0,
    start: 0,
  };
  return renderToStaticMarkup(
    <DecisionContext
      entry={verified ? entry : unverified}
      item={item}
      index={index}
      l={(_, en) => en}
      open={() => {}}
    />,
  );
}
it("makes the summary and attachment easy to find, with one copy of each supporting field", () => {
  const html = render("Which version?");
  expect(html.split("<details>")[0]).toContain("A short summary");
  expect(html).toContain("View attached report");
  expect(html.split("<details>")[1]).toContain("Test on Mac");
  expect(html.match(/Test on Mac/g)?.length).toBe(1);
});
it("promotes the completion criterion when the question is about acceptance", () => {
  const html = render("Ready to sign off?");
  expect(html.split("<details>")[0]).toContain("Test on Mac");
  expect(html.match(/Test on Mac/g)?.length).toBe(1);
});

it("keeps the summary but hides an attachment from an unverified conversation", () => {
  const html = render("A question", false);
  expect(html).toContain("A short summary");
  expect(html).not.toContain("View attached report");
});
