import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { lessonPrompt, reviewQueue, owned } from "./Learning";
import { SourceForm } from "./Forms";
import type { Task } from "./model";
import { indexKnowledge } from "./knowledge";
import type { Entry } from "@/lib/api/generated/Entry";

const t: Task = {
  id: "sf:sample",
  space: "work",
  title: "Sample",
  note: "Next time, check small screens",
  answer: "",
  stage: "done",
  updated: 0,
  created: 0,
  agent: null,
};
describe("Learning from work", () => {
  it("suggests only reusable notes and explicit answers on completed work", () => {
    expect(lessonPrompt(t)?.text).toBe(t.note);
    expect(lessonPrompt({ ...t, note: "Moved today", answer: "Test at each release" })?.text).toBe(
      "Test at each release",
    );
    for (const other of [
      { ...t, reviewedLesson: true },
      { ...t, note: "Only for today" },
      { ...t, stage: "reply" as const },
      { ...t, space: "personal" as const },
    ]) {
      expect(lessonPrompt(other)).toBeUndefined();
    }
  });
  it("keeps external inbox items out of the app review queue and flags old verified notes", () => {
    const fake = "a".repeat(36);
    const pending: Entry = {
      id: "page:inbox/sf-" + fake + ".md",
      title: "Sample",
      kind: "inbox",
      links: [],
      status: "inbox",
      info: [],
      at: 1,
      next: null,
    };
    const review: Entry = {
      ...pending,
      id: "page:judgment/sf-" + fake + ".md",
      kind: "page",
      status: "judgment",
      verifiedAt: 1,
    };
    const other = { ...pending, id: "page:inbox/ordinary.md" };
    const index = indexKnowledge({
      entries: [pending, review, other],
      traces: [],
      unavailable: [],
      checked: 1,
      flow: [],
    });
    expect(owned(other)).toBe(false);
    expect(reviewQueue(index, 2)).toEqual({ pending: [pending], due: [] });
    expect(reviewQueue(index, 31 * 86400000)).toEqual({ pending: [pending], due: [review] });
  });
  it("defaults to built-in memory and leaves an existing folder read-only", () => {
    const render = (folder: string) =>
      renderToStaticMarkup(
        <SourceForm
          first={false}
          initial={{
            folder,
            profile: "",
            profiles: [],
            configured: true,
            cli: true,
            orca: false,
            ledgers: false,
            claude: false,
            codex: false,
            orcaAgents: false,
          }}
          l={(_, en) => en}
          onApply={async () => {}}
        />,
      );
    expect(render("builtin")).toContain("Built-in memory");
    expect(render("connected")).toContain("Read only");
  });
});
