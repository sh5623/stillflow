import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Hub, Profile, Recall, Target } from "./continuity";
import { DeliveryStatus, RecordStatusBadge } from "./DeliveryStatus";
import type { Localize } from "./Forms";

const ko: Localize = (text) => text;
const en: Localize = (_, text) => text;

function record(status: Recall["status"], more: Partial<Recall> = {}): Recall {
  return {
    id: status + "-" + (more.target ?? "none"),
    kind: status === "candidate" || status === "rule" ? "candidate" : "handoff",
    status,
    created: 100,
    text: "Made-up note",
    origins: [],
    sessions: [],
    ...more,
  };
}
function profile(enabled: Target[], records: Recall[] = []): Profile {
  return {
    id: "p",
    project: "sample",
    name: "Sample",
    purpose: "",
    provider: "claude",
    model: "",
    effort: "",
    icon: "bot",
    template: "custom",
    enabled,
    records,
  };
}
function hub(hooks: Target[], error = false): Hub {
  return {
    state: { profiles: [], installed: ["claude", "codex"], hooks, orca: false },
    error,
    dispatch: async () => ({ ok: true }),
  };
}
function parse(html: string) {
  const box = document.createElement("div");
  box.innerHTML = html;
  const badges = box.querySelectorAll("span.ag-badge");
  expect(badges.length).toBe(1);
  expect(box.children.length).toBe(1);
  const badge = badges[0]!;
  return {
    text: badge.textContent,
    tone: badge.getAttribute("data-tone"),
    state: badge.getAttribute("data-state"),
    title: badge.getAttribute("title"),
    icons: badge.querySelectorAll("svg[aria-hidden]").length,
  };
}
const delivery = (p: Profile, target: Target, h: Hub, l = ko) =>
  parse(renderToStaticMarkup(<DeliveryStatus p={p} target={target} hub={h} l={l} />));
const badge = (r: Recall, l = ko) => parse(renderToStaticMarkup(<RecordStatusBadge r={r} l={l} />));

it("tells an unconnected hook, an unverified registration and a registered hook apart", () => {
  const off = delivery(profile([]), "claude", hub(["claude"]));
  expect(off).toMatchObject({ text: "훅 미연결 · 대기 0건", tone: "neutral", icons: 1 });
  expect(off.state).toBe("disconnected");

  const missing = delivery(profile(["claude"]), "claude", hub([]));
  expect(missing).toMatchObject({ text: "등록 확인 불가 · 대기 0건", tone: "warning" });
  // The other CLI being registered says nothing about this one.
  expect(delivery(profile(["claude"]), "claude", hub(["codex"])).state).toBe("unverified");
  // The state could not be read at all: what was known before is not a confirmation.
  expect(delivery(profile(["claude"]), "claude", hub(["claude"], true)).state).toBe("unverified");

  const on = delivery(profile(["claude"]), "claude", hub(["claude"]));
  expect(on).toMatchObject({ text: "훅 등록됨 · 대기 0건", state: "registered" });
  // Registered is not shown as a success: trust and an actual run are separate.
  expect(on.tone).toBe("neutral");
  expect(on.title).toContain("별도");
  expect(delivery(profile(["claude"]), "claude", hub(["claude"]), en).text).toBe(
    "Hook registered · 0 queued",
  );
});

it("counts only the handoffs waiting for that CLI", () => {
  const p = profile(
    ["claude"],
    [
      record("queued", { target: "claude" }),
      record("queued", { target: "codex" }),
      record("offered", { target: "claude" }),
      record("copied", { target: "claude" }),
      record("cancelled", { target: "claude" }),
      record("candidate"),
      record("rule"),
    ],
  );
  const waiting = delivery(p, "claude", hub(["claude"]));
  expect(waiting).toMatchObject({ text: "훅 등록됨 · 대기 1건", tone: "pending" });
  expect(delivery(p, "claude", hub(["claude"]), en).text).toBe("Hook registered · 1 queued");
  // A handoff waits for a CLI that no hook will ever hand it to.
  const stuck = delivery(p, "codex", hub(["claude", "codex"]));
  expect(stuck).toMatchObject({ text: "훅 미연결 · 대기 1건", tone: "warning" });
  expect(delivery(p, "claude", hub([])).text).toBe("등록 확인 불가 · 대기 1건");
});

it("gives every record status its own label in both languages", () => {
  const expected: Record<Recall["status"], [string, string, string]> = {
    candidate: ["검토 전", "For review", "pending"],
    queued: ["새 세션 대기", "Queued", "pending"],
    bound: ["지정 세션 대기", "Awaiting selected session", "pending"],
    rule: ["승인 기준", "Approved", "neutral"],
    offered: ["시작 훅에 전달", "Sent to hook", "pending"],
    copied: ["복사됨", "Copied", "neutral"],
    revoked: ["철회됨", "Revoked", "neutral"],
    cancelled: ["취소됨", "Cancelled", "neutral"],
    dismissed: ["제외됨", "Skipped", "neutral"],
  };
  for (const [status, [korean, english, tone]] of Object.entries(expected)) {
    const r = record(status as Recall["status"]);
    expect(badge(r)).toMatchObject({ text: korean, tone, state: status, icons: 1 });
    expect(badge(r, en).text).toBe(english);
  }
  const labels = Object.values(expected).map((v) => v[0]);
  expect(new Set(labels).size).toBe(labels.length);
});

it("shows a use the user confirmed differently from a hook that ran", () => {
  // The hook loaded the rule in two sessions. Nobody confirmed that it was used.
  const loaded = badge(record("rule", { sessions: ["claude/a", "codex/b"] }));
  expect(loaded).toMatchObject({ text: "승인 기준", tone: "neutral", state: "rule" });
  const sent = badge(record("offered", { sessions: ["claude/a"] }));
  expect(sent).toMatchObject({ text: "시작 훅에 전달", tone: "pending" });

  for (const [status, korean, english] of [
    ["rule", "승인 기준 · 사용 확인함", "Approved · you confirmed use"],
    ["offered", "전달 후 사용 확인함", "Sent · you confirmed use"],
    ["copied", "복사 후 사용 확인함", "Copied · you confirmed use"],
  ] as const) {
    const used = record(status, { usedAt: 200 });
    expect(badge(used)).toMatchObject({ text: korean, tone: "success", state: "confirmed" });
    expect(badge(used, en).text).toBe(english);
    expect(badge(used).text).not.toBe(badge(record(status)).text);
  }
  // Time zero is still a confirmation.
  expect(badge(record("copied", { usedAt: 0 })).tone).toBe("success");
  // A rule that was withdrawn afterwards is shown as withdrawn.
  expect(badge(record("revoked", { usedAt: 200 }))).toMatchObject({
    text: "철회됨",
    tone: "neutral",
  });
});

it("does not break on a status it does not know", () => {
  const odd = { ...record("queued"), status: "archived" } as unknown as Recall;
  expect(badge(odd)).toMatchObject({ text: "알 수 없는 상태", tone: "warning", icons: 1 });
  expect(badge(odd, en).text).toBe("Unknown status");
  const inherited = { ...record("queued"), status: "toString" } as unknown as Recall;
  expect(badge(inherited).text).toBe("알 수 없는 상태");
});
