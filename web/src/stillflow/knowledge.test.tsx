import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { Entry } from "@/lib/api/generated/Entry";
import type { Snapshot } from "@/lib/api/generated/Snapshot";
import { groupReplies, indexKnowledge, shelfOf } from "./knowledge";
import { Document } from "./Document";
import { Interview, KnowledgeView } from "./KnowledgeView";
import { collect } from "./model";
import { overlay } from "./live";

import { SourceForm } from "./Forms";

function record(
  id: string,
  kind: Entry["kind"],
  status: string,
  links: string[] = [],
  body = "",
): Entry {
  return {
    id,
    kind,
    title: "Same task",
    status,
    at: 100,
    info: id.startsWith("page:") ? [id.slice(5)] : [],
    links,
    next: null,
    body,
  };
}
const current = record(
  "page:judgment/guide.md",
  "page",
  "judgment",
  [],
  "# Rule\n\nValidated content.",
);
const template = record("page:kit/brain/judgment/guide.md", "page", "kit", [], "Example");
const map = record(
  "page:areas/store.md",
  "page",
  "areas",
  ["wiki:guide"],
  "See [[guide|the rule]].",
);
const root = record(
  "page:README.md",
  "page",
  "문서",
  ["wiki:areas/store"],
  "[[areas/store|Store area]]",
);
const worker = record("worker:ctx_test", "worker", "completed", ["job:1", "job:2"], "Worked");
const first = record("job:1", "job", "in_progress");
const second = record("job:2", "job", "canceled");
const note = record(
  "page:inbox/note.md",
  "inbox",
  "inbox",
  ["job:1", worker.id],
  "New observation",
);
const choices = Array.from({ length: 4 }, (_, i) =>
  record("decision:d" + i, "decision", "applied", [first.id, worker.id, current.id]),
);
const data: Snapshot = {
  checked: 100,
  unavailable: [],
  flow: [],
  entries: [first, second, worker, root, map, current, template, note, ...choices],
  traces: [
    {
      job: first.id,
      created: 10,
      request: "one",
      goal: "two",
      branches: [{ worker: worker.id, report: "Worked", agent: "Claude" }],
    },
  ],
};

it("preserves independent records and never infers a link through a shared assignment", () => {
  const index = indexKnowledge(data);
  const linked = index.related(first.id);
  expect(linked.filter((e) => e.kind === "decision")).toHaveLength(4);
  expect(linked.filter((e) => e.kind === "inbox")).toEqual([note]);
  expect(linked.filter((e) => e.kind === "worker")).toEqual([worker]);
  expect(index.related(second.id)).toEqual([worker]);
  expect(index.related(note.id)).not.toContain(current);
  expect(index.groups.get("jobs")).toHaveLength(2);
  expect(
    collect(data)
      .filter((t) => t.source !== "memory")
      .map((t) => t.id),
  ).toEqual(["job:1"]);
  expect(index.matches(first.id, "#1")).toBe(true);
  expect(index.matches(current.id, "validated content")).toBe(true);
  expect(index.matches(worker.id, "worked")).toBe(true);
  expect(index.matches(first.id, "two")).toBe(true);
});
it("separates templates, duplicate article names and deleted notes after refresh", () => {
  const index = indexKnowledge(data);
  expect(index.resolve(map, "guide#section|alias")).toBe(current);
  expect(index.resolve(template, "guide")).toBe(template);
  expect(index.resolve(map, "kit/brain/judgment/guide")).toBeUndefined();
  expect(index.resolve(map, "../guide")).toBeUndefined();
  expect(index.related(current.id)).toContain(map);
  expect(index.related(template.id)).toEqual([]);
  const other = record("page:lessons/guide.md", "page", "lessons");
  const next = indexKnowledge({
    ...data,
    entries: [other, ...data.entries.filter((e) => e !== note)],
  });
  expect(next.related(first.id)).not.toContain(note);
  expect(next.resolve(map, "guide")).toBeUndefined();
  expect(next.resolve(map, "judgment/guide.md")).toBe(current);
  expect(shelfOf(record("page:inbox/README.md", "page", "inbox"))).toBe("reference");
});
it("only associates a project with an explicit unambiguous area", () => {
  const project = { ...map, projects: ["shop"] };
  const index = indexKnowledge({ ...data, entries: [project] });
  expect(index.areas.get("shop")).toBe(project);
  expect(index.areas.has("shop-copy")).toBe(false);
  expect(index.related(first.id)).not.toContain(project);
});
it("keeps the snapshot available when live status overlays a record", () => {
  const item = overlay(collect(data), {
    rows: [
      {
        id: first.id,
        agents: ["agent"],
        sources: ["agent"],
        state: "reply",
        title: "Live",
        project: "shop",
        started: 0,
        updated: 150,
      },
    ],
    unavailable: [],
  });
  expect(item.find((i) => i.id === first.id)).toMatchObject({
    stage: "reply",
    details: ["one", "two"],
  });
  expect(indexKnowledge(data).related(first.id)).toContain(note);
});
it("renders safe Markdown and never loads HTML, URLs or images from notes", () => {
  const text =
    "# Header\n\n[[guide|Rule]]\n\n<img src=x onerror=alert(1)>\n\n[run](javascript:alert(1)) ![untrusted](https://example.org/1)\n\n|value|\n|--|\n|ok|";
  const html = renderToStaticMarkup(
    <Document entry={map} index={indexKnowledge(data)} text={text} open={() => {}} />,
  );
  expect(html).toContain("kb-wiki");
  expect(html).toContain("<table>");
  expect(html).not.toMatch(/<(script|img|a |iframe|object)/);
});
it("navigates from a task to a decision to its rule, goes back and handles removal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("section");
  const host = createRoot(node);
  const exit = vi.fn();
  const render = (d: Snapshot) =>
    act(async () =>
      host.render(
        <KnowledgeView
          loading={false}
          projectFor={() => undefined}
          index={indexKnowledge(d)}
          start={{ id: first.id }}
          en
          l={(_, en) => en}
          exit={exit}
        />,
      ),
    );
  async function click(selector: string) {
    const button = node.querySelector<HTMLButtonElement>(selector);
    expect(button).not.toBeNull();
    await act(async () => {
      button!.click();
    });
  }
  try {
    await render(data);
    expect(node.querySelectorAll(".kb-links section")).toHaveLength(3);
    await click(".kb-links section:nth-child(2) button");
    expect(node.querySelector(".kb-meta")?.textContent).toContain("Past decision");
    await click(".kb-links section:last-child button");
    expect(node.querySelector(".kb-doc")?.textContent).toContain("Validated content.");
    await click(".kb-reader .kb-top button:nth-child(2)");
    expect(node.querySelector(".kb-meta")?.textContent).toContain("Past decision");
    await render({ ...data, entries: data.entries.filter((e) => e.kind !== "decision") });
    expect(node.textContent).toContain("Record changed at source");
    await click(".kb-exit");
    expect(exit).toHaveBeenCalledOnce();
  } finally {
    await act(async () => host.unmount());
    vi.unstubAllGlobals();
  }
});

it("counts a single blocking request once without hiding distinct questions or losing details", () => {
  const owner = { ...first, status: "needs_you" };
  const blocked = record("decision:blocked", "decision", "blocking", [first.id]);
  const open = record("decision:another", "decision", "asked", [first.id]);
  const other = record("decision:unlinked", "decision", "blocking");
  const snap = { ...data, entries: [owner, blocked, open, other] };
  const index = indexKnowledge(snap);
  const items = collect(snap);
  expect(groupReplies(items, index).map((t) => t.id)).toEqual([owner.id, open.id, other.id]);
  expect(groupReplies(items.slice(1), index)).toHaveLength(3);
  expect(index.groups.get("decisions")).toHaveLength(3);
});
it("separates proposed answers, actual responses and applied decisions", () => {
  const q = record("decision:ask", "decision", "asked");
  const show = (entry: Entry) =>
    renderToStaticMarkup(<Interview entry={entry} l={(_, en) => en} />);
  const prompt = {
    ...q,
    question: "Ship today?",
    options: ["today", "tomorrow"],
    recommended: "tomorrow",
    context: "No data yet.",
  };
  expect(show(prompt)).toContain("original conversation");
  expect(show(prompt)).not.toContain("Your answer");
  expect(show({ ...prompt, status: "applied" })).toContain("No answer text");
  expect(show({ ...prompt, status: "answered", answer: "today" })).toContain("Your answer");
  expect(show({ ...prompt, status: "answered", answer: "today" })).toContain(
    "Waiting for the guideline",
  );
  expect(
    show({ ...prompt, status: "applied", appliedTo: "judgment/guide.md", answer: "today" }),
  ).toContain("judgment/guide.md");
  expect(show(prompt)).not.toMatch(/<(input|form|textarea)/);
});
it("preserves wiki aliases inside table cells", () => {
  const html = renderToStaticMarkup(
    <Document
      entry={map}
      index={indexKnowledge(data)}
      text={"| Page | Link |\n|--|--|\n|1|[[guide|Open rule]]|"}
      open={() => {}}
    />,
  );
  expect(html).toContain('class="kb-wiki"');
  expect(html).toContain("Open rule");
});
it("shows a setup guide, no invented knowledge or interviews on a clean install", () => {
  const html = renderToStaticMarkup(
    <KnowledgeView
      index={indexKnowledge()}
      start={{}}
      l={(_, en) => en}
      en
      loading={false}
      projectFor={() => undefined}
      exit={() => {}}
    />,
  );
  expect(html).toContain("Set up a folder");
  expect(html).toContain("interview queue");
  expect(html).not.toContain(">Decisions<");
  expect(html).not.toMatch(/<(form|textarea)/);
});
it("does not render a private source directory in either locale", () => {
  for (const en of [false, true]) {
    const html = renderToStaticMarkup(
      <SourceForm
        initial={{
          profile: "opaque",
          profiles: ["opaque"],
          folder: "/folder/secret-team",
          ledgers: true,
          configured: true,
          cli: true,
          orca: true,
          claude: true,
          codex: true,
          orcaAgents: true,
        }}
        l={(ko, english) => (en ? english : ko)}
        onApply={async () => {}}
        first={false}
      />,
    );
    expect(html).not.toContain("secret-team");
    expect(html).toContain(en ? "Knowledge folder connected" : "지식 폴더 연결됨");
  }
});
