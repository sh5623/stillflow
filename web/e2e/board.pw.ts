import { test, expect, type Page } from "@playwright/test";
import { bridge, demo } from "./support/fixtures.mjs";

declare global {
  interface Window {
    fixture: {
      calls: { command: string; id?: string }[];
      fail?: boolean;
      rejectSave?: boolean;
      rejectHistory?: boolean;
      closed?: boolean;
      hostOnly?: boolean;
      feed: {
        checked: number;
        rows: Record<string, unknown>[];
        unavailable: string[];
        partialSources: string[];
        historyRevision: number;
      };
      history: { rows: Record<string, unknown>[] };
    };
  }
}

async function start(page: Page, fixture = demo("en", true)) {
  await page.addInitScript(bridge, fixture);
  await page.goto("/");
}

function requestRow(fixture: ReturnType<typeof demo>) {
  const row = fixture.feed.rows[0];
  if (!("questions" in row)) throw Error("Expected a question in the demo feed");
  return row;
}

test("one confirmation before any sampling, selection persists and only selected rows appear", async ({
  page,
}) => {
  await start(page, demo("ko", false));
  const choices = page.getByRole("checkbox");
  await expect(choices).toHaveCount(4);
  for (const choice of await choices.all()) await choice.uncheck();
  await expect(page.getByRole("button", { name: "흐름 보기" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "Gemini" }).check();
  await page.getByRole("checkbox", { name: "Grok" }).check();
  expect(await page.evaluate(() => window.fixture.calls.map((x) => x.command))).toEqual([
    "settings",
  ]);
  await page.getByRole("button", { name: "흐름 보기" }).click();
  await expect(page.locator(".tasks .sf-entry")).toHaveCount(1);
  await expect(page.locator(".tasks .sf-entry")).toContainText("Gemini");
  await expect(page.locator(".history-count")).toHaveText("4");
  await expect(page.locator(".needs")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".tasks .sf-entry")).toHaveCount(1);
  await page.getByRole("button", { name: "모두 보기" }).click();
  await expect(page.locator(".history-entry")).toHaveCount(4);
  await expect(page.locator(".history-entry")).toContainText(["Gemini", "Grok", "Gemini", "Grok"]);
  await expect(page.getByText(/Slack|갤러리|Gallery|Orca|지식 폴더|답변 전송|훅 설치/)).toHaveCount(
    0,
  );
  await expect(page.locator(".board")).not.toContainText(/Codex|Claude/);
});

test("knots expose all questions and choices as text and pass only a session ID when opening", async ({
  page,
}) => {
  const f = demo("en", true);
  const ask = requestRow(f);
  ask.questions.push({ title: "Icon style?", options: ["Outline", "Filled"], recommended: [] });
  await start(page, f);
  await expect(page.locator(".sf-knot")).toHaveCount(1);
  await expect(page.locator(".needs")).toHaveText(/Needs you\s*1/);
  await page.locator(".needs").click();
  await expect(page.locator(".sf-entry")).toHaveCount(1);
  await expect(page.locator(".question li")).toHaveCount(4);
  await expect(page.locator(".question h3")).toHaveText([ask.questions[0].title, "Icon style?"]);
  await expect(
    page.locator(".details").locator("input,textarea,[contenteditable],.question button"),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Go to app" }).click();
  expect(
    await page.evaluate(() =>
      window.fixture.calls.filter((x) => !["settings", "live", "history"].includes(x.command)),
    ),
  ).toEqual([{ command: "openSession", id: ask.id }]);
  await page.keyboard.press("Escape");
  await expect(page.locator("aside")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".sf-entry")).toHaveCount(3);
});

test("synchronous resolution removes the preview, knot, menu count and stale detail", async ({
  page,
}) => {
  await start(page);
  await page.locator(".sf-entry.reply").click();
  await expect(page.locator(".question")).toHaveCount(1);
  await page.evaluate(() => {
    window.fixture.feed.rows[0].state = "running";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".sf-knot,.needs,.question,.preview")).toHaveCount(0);
  await expect(page.locator(".details .state")).toHaveText("Working");
  await expect(page.locator("body")).not.toContainText("Pin it");
});

test("approval, waiting, app presence, completed work and prose are never questions", async ({
  page,
}) => {
  const f = demo("ko", true);
  Object.assign(f.feed.rows[0], { approval: true });
  Object.assign(f.feed.rows[1], { appOnly: true, state: "waiting" });
  Object.assign(f.feed.rows[2], { title: "계속할까요?", state: "waiting" });
  await start(page, f);
  await expect(page.locator(".sf-entry")).toHaveCount(1);
  await expect(page.locator(".history-count")).toHaveText("7");
  await expect(page.locator(".app-only")).toContainText("Claude");
  await expect(page.locator(".sf-knot,.needs")).toHaveCount(0);
  await page.locator(".tasks").getByText("승인 대기").click();
  await expect(page.locator("aside")).toBeVisible();
  await expect(page.locator(".question")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("결제 버튼");
});

test("a metadata-only request shows a clear fallback and a failed open never transmits content", async ({
  page,
}) => {
  const f = demo("ko", true);
  requestRow(f).questions = [];
  await start(page, f);
  await expect(page.locator(".needs")).toBeVisible();
  await page.evaluate(() => {
    window.fixture.closed = true;
    window.dispatchEvent(new Event("stillflow-your-turn"));
  });
  await expect(page.locator(".sf-entry")).toHaveCount(1);
  await page.locator(".sf-entry").click();
  await expect(page.locator(".missing")).toContainText("질문 내용이 없어요");
  await page.getByRole("button", { name: "앱 열기" }).click();
  await expect(page.getByRole("alert")).toContainText("창을 찾지 못했어요");
  expect(
    await page.evaluate(() => window.fixture.calls.filter((x) => x.command === "openSession")),
  ).toEqual([{ command: "openSession", id: f.feed.rows[0].id }]);
});

test("a source failure withdraws the question, recovery does not merge old data", async ({
  page,
}) => {
  await start(page);
  await page.locator(".sf-entry.reply").click();
  await page.evaluate(() => {
    window.fixture.feed.unavailable = ["codex"];
    window.fixture.feed.partialSources = ["grok"];
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".warning")).toContainText("Codex");
  await expect(page.locator(".warning")).toContainText("Grok");
  await expect(page.locator("aside,.needs,.sf-knot")).toHaveCount(0);
  await page.evaluate(() => {
    window.fixture.fail = true;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".warning")).toContainText("Retrying");
  await expect(page.locator(".sf-entry")).toHaveCount(0);
  await page.evaluate(() => {
    window.fixture.fail = false;
    window.fixture.feed.rows = [];
    window.fixture.feed.unavailable = [];
    window.fixture.feed.partialSources = [];
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".empty")).toContainText("No sessions");
  await expect(page.locator(".warning,.sf-entry")).toHaveCount(0);
  await expect(page.locator(".history-count")).toHaveText("4");
});

test("settings support cancel, change language and theme, turn off every source and resume", async ({
  page,
}) => {
  await start(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("checkbox", { name: "Codex" }).uncheck();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sf-knot")).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event("stillflow-settings")));
  await page.getByRole("button", { name: "한국어" }).click();
  await page.locator("select").selectOption("dark");
  for (const choice of await page.locator(".choice input").all()) await choice.uncheck();
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.locator(".night .empty")).toContainText("감지가 꺼져 있어요");
  expect(await page.evaluate(() => window.fixture.calls.at(-1)?.command)).toBe("configure");
  await page.getByText("에이전트 선택").click();
  await page.getByRole("checkbox", { name: "Claude" }).check();
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.locator(".sf-entry")).toHaveCount(1);
  await expect(page.locator(".sf-entry")).toContainText("Claude");
  await expect(page.locator(".history-count")).toHaveText("2");
});

test("long mixed-language choices are readable on the smallest supported window in reduced motion", async ({
  page,
}) => {
  const f = demo("en", true);
  const long = "Approve? <img src=x> ".repeat(50);
  const question = requestRow(f).questions[0];
  question.title = long.trim();
  question.options = ["한글".repeat(140), "B".repeat(300)];
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await start(page, f);
  await page.locator(".sf-entry.reply").click();
  await expect(page.locator(".night .question h3")).toHaveText(long.trim());
  await expect(page.locator(".question img")).toHaveCount(0);
  expect(
    await page
      .locator(".detail-body")
      .evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight > el.clientHeight),
  ).toBe(true);
  expect(
    await page
      .locator(".sf-stream")
      .first()
      .evaluate((el) => getComputedStyle(el, "::after").display),
  ).toBe("none");
  await page.getByRole("button", { name: "Go to app" }).scrollIntoViewIfNeeded();
  await expect(page.locator(".details .primary")).toBeInViewport();
});

test("failed setup stays on the picker and retries without starting a reader", async ({ page }) => {
  await start(page, demo());
  await page.evaluate(() => {
    window.fixture.rejectSave = true;
  });
  await page.getByText("View flow").click();
  await expect(page.getByRole("alert")).toContainText("save");
  expect(
    await page.evaluate(() =>
      window.fixture.calls.some((x) => ["live", "history"].includes(x.command)),
    ),
  ).toBe(false);
  await page.evaluate(() => {
    window.fixture.rejectSave = false;
  });
  await page.getByText("View flow").click();
  await expect(page.locator(".sf-entry")).toHaveCount(3);
});

test("browser mode is honest about the absent native reader", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".picker")).toContainText("Browser preview");
  await page.getByText("View flow").click();
  await expect(page.locator(".empty")).toContainText("requires the Mac app");
  await expect(page.locator(".sf-entry,.live")).toHaveCount(0);
});

test("identical project titles keep their positions when a question arrives", async ({ page }) => {
  const f = demo("en", true);
  f.feed.rows = [f.feed.rows[1], { ...f.feed.rows[1], id: "claude:second-1234" }];
  await start(page, f);
  const tags = page.locator(".tasks .session-tag");
  await expect(tags).toHaveCount(2);
  const previous = await tags.allTextContents();
  expect(previous[0]).not.toBe(previous[1]);
  await page.evaluate(() => {
    window.fixture.feed.rows[1].state = "reply";
    window.fixture.feed.rows[1].updated = window.fixture.feed.checked + 1;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".sf-entry.reply .session-tag")).toHaveText("#1234");
  await expect(tags).toHaveText(previous);
  await expect(page.locator(".sf-knot")).toHaveCount(1);
});

test("unconfirmed input stays visible without a live knot, options or badge", async ({ page }) => {
  const f = demo("ko", true);
  f.feed.rows[0].state = "unconfirmed";
  await start(page, f);
  await page.locator(".tasks").getByText("응답 여부 확인 필요").click();
  await expect(page.locator(".details .hint")).toContainText("확인할 수 없어요");
  await expect(page.locator(".needs,.sf-knot,.question,.preview")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("화면 하단에 고정");
});

test("the flow keeps only work, questions, approvals and unconfirmed requests", async ({
  page,
}) => {
  const f = demo("en", true);
  f.settings.sessionOrder = "oldest";
  const [ask, working, idle, done] = f.feed.rows;
  idle.state = "waiting";
  const approval = {
    ...working,
    id: "claude:approval",
    title: "Install packages",
    sessionStarted: f.feed.checked - 1900000,
    approval: true,
    state: "waiting",
    updated: f.feed.checked - 240_000,
  };
  f.feed.rows.push(
    approval,
    {
      ...ask,
      id: "codex:unknown",
      title: "Check one more screen",
      sessionStarted: f.feed.checked - 1800000,
      state: "unconfirmed",
      updated: f.feed.checked - 300_000,
    },
    {
      ...done,
      id: "grok:stopped",
      title: "Review contrast",
      state: "issue",
      updated: f.feed.checked - 360_000,
    },
  );
  await start(page, f);
  await expect(page.locator(".tasks .state")).toHaveText([
    "Needs you",
    "Working",
    "Awaiting approval",
    "Check original conversation",
  ]);
  await expect(page.locator(".needs")).toHaveText(/Needs you\s*1/);
  await expect(page.locator(".tasks .preview")).toHaveCount(1);
  await page.getByRole("button", { name: "See all" }).click();
  await expect(page.locator(".history-status")).toHaveText([
    "Needs you",
    "Working",
    "Idle",
    "Awaiting approval",
    "Check original conversation",
    "Stopped",
    "Done",
    "Done",
    "Done",
    "Past session",
    "Done",
  ]);
});

test("idle work appears automatically when it asks, then leaves the flow once done", async ({
  page,
}) => {
  const f = demo("en", true);
  f.feed.rows = [{ ...f.feed.rows[0], state: "waiting" }];
  f.history.rows = [];
  await start(page, f);
  await expect(page.locator(".empty")).toContainText("No sessions in progress");
  await expect(page.locator(".history-status")).toHaveText("Idle");
  await expect(page.locator(".sf-entry,.sf-knot,.needs")).toHaveCount(0);
  await page.evaluate(() => {
    window.fixture.feed.rows[0].state = "reply";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".sf-knot")).toHaveCount(1);
  await expect(page.locator(".needs")).toBeVisible();
  await page.locator(".sf-entry").click();
  await expect(page.locator(".question")).toHaveCount(1);
  await page.evaluate(() => {
    window.fixture.feed.rows[0].state = "done";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".details,.sf-entry,.needs")).toHaveCount(0);
  await expect(page.locator(".history-status")).toHaveText("Done");
  await expect(page.locator(".history-panel")).toBeVisible();
});

test("history shows the newest six at most and fits whole entries after resizing", async ({
  page,
}) => {
  const f = demo("en", true);
  await page.setViewportSize({ width: 1200, height: 920 });
  await start(page, f);
  const history = page.locator(".history-panel");
  const titles = history.locator(".history-title strong");
  const ordered = [...f.feed.rows, ...f.history.rows].map((item) => item.title);
  await expect(history.locator(".history-count")).toHaveText("8");
  await expect(titles).toHaveText(ordered.slice(0, 6));
  await page.setViewportSize({ width: 860, height: 540 });
  await expect.poll(() => titles.count()).toBeLessThan(6);
  await expect(titles.first()).toHaveText(ordered[0]);
  await expect(history.locator(".history-entry").last()).toBeInViewport({ ratio: 0.98 });
  await expect
    .poll(() =>
      history.locator(".history-list").evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
    )
    .toBe(true);
  await history.getByRole("button", { name: "See all" }).click();
  await expect(titles).toHaveText(ordered);
});

test("search matches live and saved titles, projects, agents and status without filtering the flow", async ({
  page,
}) => {
  const f = demo("en", true);
  const live = f.feed.rows;
  const saved = f.history.rows;
  await start(page, f);
  await page.getByRole("button", { name: "See all" }).click();
  const search = page.getByRole("searchbox", { name: "Search tasks, projects, agents" });
  const results = page.locator(".history-title strong");
  const count = page.locator(".history-count");
  await expect(count).toHaveText("8");
  await search.fill("  cHeCkOUT  ");
  await expect(results).toHaveText([live[0].title, saved[2].title]);
  await expect(count).toHaveText("2 / 8");
  await search.fill("storefront   DONE");
  await expect(results).toHaveText([saved[0].title]);
  await search.fill("catalog Codex");
  await expect(results).toHaveText([saved[1].title]);
  await search.fill("Gemini working");
  await expect(results).toHaveText([live[2].title]);
  await search.fill("Past session");
  await expect(results).toHaveText([saved[2].title]);
  await search.fill(requestRow(f).questions[0].options[0]);
  await expect(page.locator(".history-empty")).toHaveText("No matching tasks.");
  await expect(count).toHaveText("0 / 8");
  await expect(page.locator(".tasks .sf-entry")).toHaveCount(3);
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toHaveValue("");
  await expect(results).toHaveCount(8);
});

test("an archived detail replaces history and closing restores the query and results", async ({
  page,
}) => {
  const f = demo("en", true);
  const archived = f.history.rows[1];
  Object.assign(archived, {
    canOpen: true,
    questions: [{ title: "Old prompt?", options: ["Old choice"] }],
  });
  await start(page, f);
  await page.getByRole("button", { name: "See all" }).click();
  const search = page.getByRole("searchbox");
  await search.fill("catalog");
  const matches = [f.feed.rows[1].title, archived.title, f.history.rows[3].title];
  const results = page.locator(".history-title strong");
  await expect(results).toHaveText(matches);
  await page.locator(".history-entry").filter({ hasText: archived.title }).click();
  await expect(page.locator(".history-panel")).toBeHidden();
  await expect(page.locator(".details h2")).toHaveText(archived.title);
  await expect(page.locator(".details .state")).toHaveText("Done");
  await expect(page.locator(".details .question,.details .primary")).toHaveCount(0);
  await expect(page.locator(".details")).not.toContainText("Old prompt?");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(search).toHaveValue("catalog");
  await expect(results).toHaveText(matches);
  await page.getByRole("button", { name: "Back to history" }).click();
  await expect(search).toHaveCount(0);
  await expect(page.getByRole("button", { name: "See all" })).toBeVisible();
});

test("the live session wins by ID and an archived copy cannot revive its question or destination", async ({
  page,
}) => {
  const f = demo("en", true);
  const ask = requestRow(f);
  f.history.rows.push(
    { ...ask, title: "Previous checkout", state: "past", updated: f.feed.checked },
    { ...ask, id: "codex:invalid", title: "Saved reply" },
  );
  await start(page, f);
  await page.getByRole("button", { name: "See all" }).click();
  await expect(page.locator(".history-entry")).toHaveCount(8);
  await expect(page.locator(".history-panel")).not.toContainText(/Previous checkout|Saved reply/);
  await page.locator(".history-entry").filter({ hasText: ask.title }).click();
  await expect(page.locator(".details .question h3")).toHaveText(ask.questions[0].title);
  await expect(page.getByRole("button", { name: "Go to app" })).toBeVisible();
  await page.evaluate(() => {
    window.fixture.feed.rows.shift();
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".details h2")).toHaveText("Previous checkout");
  await expect(page.locator(".details .state")).toHaveText("Past session");
  await expect(page.locator(".sf-knot,.needs,.question,.preview,.details .primary")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(ask.questions[0].title);
});

test("history refreshes by revision and retries independently while live tasks stay available", async ({
  page,
}) => {
  await start(page);
  await page.getByRole("button", { name: "See all" }).click();
  await expect(page.locator(".history-count")).toHaveText("8");
  const reads = () =>
    page.evaluate(() => window.fixture.calls.filter((x) => x.command === "history").length);
  const before = await reads();
  await page.evaluate(() => {
    window.fixture.rejectHistory = true;
    window.fixture.feed.rows[1].title = "Updated keyboard controls";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".tasks")).toContainText("Updated keyboard controls");
  expect(await reads()).toBe(before);
  await page.evaluate(() => {
    window.fixture.feed.historyRevision++;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".history-error")).toContainText("Saved history unavailable");
  await expect(page.locator(".tasks .sf-knot")).toHaveCount(1);
  await expect(page.locator(".history-panel")).toContainText("Updated keyboard controls");
  await page.evaluate(() => {
    window.fixture.rejectHistory = false;
    window.fixture.history.rows = [{ ...window.fixture.history.rows[0], title: "New saved task" }];
  });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator(".history-error")).toHaveCount(0);
  await expect(page.locator(".history-count")).toHaveText("5");
  await expect(page.locator(".history-panel")).toContainText("New saved task");
  await expect(page.locator(".tasks .sf-entry")).toHaveCount(3);
});

test("switch appearance in place, keeping selection and restoring the manual theme after reload", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await start(page);
  await page.locator(".sf-entry.reply").click();
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(page.locator(".night")).toHaveCount(0);
  await expect(page.locator(".details .question")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeVisible();
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator(".night .board")).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.locator("select")).toHaveValue("dark");
  await page.locator("select").selectOption("auto");
  await page.getByRole("button", { name: "Save" }).click();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator(".sf:not(.night) .board")).toBeVisible();
});

test("the flow stays in session start order across activity, new turns and filters while history reorders", async ({
  page,
}) => {
  const f = demo("en", true);
  f.settings.sessionOrder = "oldest";
  f.feed.rows[2].updated = f.feed.checked;
  await start(page, f);
  const titles = page.locator(".tasks .task-title");
  const expected = f.feed.rows.map((x) => x.title);
  await expect(titles).toHaveText(expected.slice(0, 3));
  await expect(page.locator(".history-title strong").first()).toHaveText(expected[2]);
  await page.locator(".sf-entry.reply").click();
  await page.evaluate(() => {
    const { rows, checked } = window.fixture.feed;
    rows[3].state = "running";
    rows[3].updated = checked + 2;
    rows[1].started = checked - 1000;
    rows[1].updated = checked + 1;
    rows.reverse();
    window.dispatchEvent(new Event("focus"));
  });
  await expect(titles).toHaveText(expected);
  await expect(page.locator(".details h2")).toHaveText(expected[0]);
  await page.locator(".needs").click();
  await expect(titles).toHaveText([expected[0]]);
  await page.getByText("Show all tasks").click();
  await expect(titles).toHaveText(expected);
  await page.keyboard.press("Escape");
  await expect(page.locator(".history-title strong").first()).toHaveText(expected[3]);
});

test("elapsed time ticks without updates, reflects the new request, and labels fallbacks", async ({
  page,
}) => {
  const f = demo("ko", true);
  f.settings.sessionOrder = "oldest";
  await page.clock.install({ time: new Date(f.feed.checked - 3000) });
  await page.clock.pauseAt(new Date(f.feed.checked));
  // The one-hour session is newer than the 1h 00m 10s session even though
  // its current task is only 59 seconds old.
  Object.assign(f.feed.rows[0], {
    sessionStarted: f.feed.checked - 3600000,
    started: f.feed.checked - 59000,
  });
  Object.assign(f.feed.rows[1], { started: null, sessionStarted: f.feed.checked - 3610000 });
  Object.assign(f.feed.rows[2], {
    started: null,
    sessionStarted: null,
    firstSeen: f.feed.checked - 120000,
  });
  await start(page, f);
  const clocks = page.locator(".tasks .elapsed");
  const titles = page.locator(".tasks .task-title");
  const order = [f.feed.rows[1].title, f.feed.rows[0].title, f.feed.rows[2].title];
  await expect(titles).toHaveText(order);
  await expect(clocks).toHaveText(["세션 1시간 00분", "59초", "감지 2분 00초"]);
  await page.clock.fastForward(2000);
  await expect(clocks).toHaveText(["세션 1시간 00분", "1분 01초", "감지 2분 02초"]);
  await page.evaluate(() => {
    const { rows } = window.fixture.feed;
    rows[0].started = Date.now();
    rows[0].state = "running";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(clocks).toHaveText(["세션 1시간 00분", "0초", "감지 2분 02초"]);
  await expect(titles).toHaveText(order);
});

test("a failed quick preference save leaves the previous mode and can be retried", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await start(page);
  await page.evaluate(() => {
    window.fixture.rejectSave = true;
  });
  const dark = page.getByRole("button", { name: "Switch to dark mode" });
  await dark.click();
  await expect(page.getByRole("alert")).toContainText("save");
  await expect(page.locator(".night")).toHaveCount(0);
  await page.evaluate(() => {
    window.fixture.rejectSave = false;
  });
  await dark.click();
  await expect(page.locator(".night")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a hosted Claude session asks the native host to locate its ID, distinguishing app-only and exact navigation", async ({
  page,
}) => {
  const f = demo("en", true);
  const row = f.feed.rows[1];
  Object.assign(row, { client: "hosted", canOpen: true });
  await start(page, f);
  await page.locator(".sf-entry").filter({ hasText: row.title }).click();
  await page.evaluate(() => {
    window.fixture.hostOnly = true;
  });
  const open = page.getByRole("button", { name: "Go to terminal" });
  await open.click();
  await expect(page.locator(".details [role=status]")).toContainText("Opened the host app");
  await expect(page.locator(".details [role=alert]")).toHaveCount(0);
  await page.evaluate(() => {
    window.fixture.hostOnly = false;
  });
  await open.click();
  await expect(page.locator(".details [role=status],.details [role=alert]")).toHaveCount(0);
  expect(
    await page.evaluate(() => window.fixture.calls.filter((x) => x.command === "openSession")),
  ).toEqual([
    { command: "openSession", id: row.id },
    { command: "openSession", id: row.id },
  ]);
});

test("the find shortcut opens a focused search and Escape restores the preview", async ({
  page,
}) => {
  await start(page);
  await expect(page.locator(".history-count")).toHaveText("8");
  await page.keyboard.press("Meta+f");
  await expect(page.getByRole("searchbox")).toBeFocused();
  await page.getByRole("searchbox").fill("Grok");
  await expect(page.locator(".history-entry")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "See all" })).toBeVisible();
});

test("offer only two directions by creation time and keep an older conversation fixed across turns", async ({
  page,
}) => {
  const f = demo("ko", true);
  const [codex, claude, gemini] = f.feed.rows;
  const now = f.feed.checked;
  Object.assign(codex, {
    sessionStarted: now - 6 * 3600000,
    started: now - 59000,
    updated: now - 40000,
  });
  Object.assign(claude, {
    sessionStarted: now - 8 * 3600000,
    started: now - 8 * 60000,
    updated: now,
  });
  Object.assign(gemini, {
    sessionStarted: now - 3600000,
    started: now - 3 * 60000,
    updated: now - 2000,
  });
  await page.clock.setFixedTime(new Date(now));
  await start(page, f);
  const order = page.getByRole("combobox", { name: "세션 생성 순서" });
  const titles = page.locator(".tasks .task-title");
  const newest = [gemini.title, codex.title, claude.title];
  const oldest = [claude.title, codex.title, gemini.title];
  await expect(order.locator("option")).toHaveText(["최신 세션순", "오래된 세션순"]);
  await expect(order).toHaveValue("newest");
  await expect(titles).toHaveText(newest);
  await expect(page.locator(".elapsed").nth(1)).toHaveText("59초");
  await page.locator(".sf-entry.reply").click();
  await order.selectOption("oldest");
  await expect(titles).toHaveText(oldest);
  await expect(page.locator(".details h2")).toHaveText(codex.title);
  await page.keyboard.press("Escape");
  await expect(page.locator(".history-title strong").first()).toHaveText(claude.title);
  await page.reload();
  await expect(order).toHaveValue("oldest");
  await expect(titles).toHaveText(oldest);
  await page.evaluate(() => {
    const { rows } = window.fixture.feed;
    rows[0].started = Date.now();
    rows[0].updated = Date.now();
    rows[0].state = "running";
    rows.reverse();
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".elapsed").nth(1)).toHaveText("0초");
  await expect(titles).toHaveText(oldest);
  await order.selectOption("newest");
  await expect(titles).toHaveText(newest);
  await page.evaluate(() => {
    const { rows } = window.fixture.feed;
    for (const row of rows) {
      if (["claude", "codex"].includes((row.sources as string[])[0])) {
        row.state = "reply";
        row.updated = Date.now() + 1000;
      }
    }
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".needs")).toContainText("2");
  await expect(titles).toHaveText(newest);
  await page.locator(".needs").click();
  await expect(titles).toHaveText([codex.title, claude.title]);
  await order.selectOption("oldest");
  await expect(titles).toHaveText([claude.title, codex.title]);
  await expect(page.locator(".details h2")).toHaveText(codex.title);
});

test("failed order change keeps the visible preference and existing task positions", async ({
  page,
}) => {
  const f = demo("en", true);
  await start(page, f);
  const order = page.getByRole("combobox", { name: "Session creation order" });
  await expect(order.locator("option")).toHaveText([
    "Newest session first",
    "Oldest session first",
  ]);
  await expect(page.locator(".tasks .sf-entry")).toHaveCount(3);
  const before = await page.locator(".tasks .task-title").allTextContents();
  await page.evaluate(() => {
    window.fixture.rejectSave = true;
  });
  await order.selectOption("oldest");
  await expect(page.getByRole("alert")).toContainText("save");
  await expect(order).toHaveValue("newest");
  await expect(page.locator(".tasks .task-title")).toHaveText(before);
});

test("the visible creation timestamps follow both sort directions independently of elapsed task time", async ({
  page,
}) => {
  const f = demo("ko", true);
  const now = f.feed.checked;
  const items = [
    [2, 2],
    [4 * 3600, 35],
    [3600, 1800],
    [7 * 3600, 67],
    [9 * 3600, 720],
  ];
  f.feed.rows = items.map(([age, task], i) => ({
    ...f.feed.rows[i % 4],
    id: "claude:sample-" + i,
    sources: ["claude"],
    client: "terminal",
    title: "Session " + i,
    state: "running",
    sessionStarted: now - 1000 * age,
    started: now - 1000 * task,
    updated: now,
  }));
  await page.clock.setFixedTime(new Date(now));
  await start(page, f);
  const timestamps = page.locator(".tasks time.created");
  const encoded = () =>
    timestamps.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("datetime")));
  const expected = items
    .map(([age]) => new Date(now - 1000 * age).toISOString())
    .sort()
    .reverse();
  await expect(timestamps).toHaveCount(5);
  await expect(timestamps.first()).toContainText("세션 생성");
  expect(await encoded()).toEqual(expected);
  await expect(page.locator(".tasks .elapsed")).toHaveText([
    "2초",
    "30분 00초",
    "35초",
    "1분 07초",
    "12분 00초",
  ]);
  await page.getByRole("combobox", { name: "세션 생성 순서" }).selectOption("oldest");
  await expect.poll(encoded).toEqual([...expected].reverse());
  await page.evaluate(() => {
    const { rows, checked } = window.fixture.feed;
    rows[4].started = checked;
    rows[4].updated = checked;
    rows.reverse();
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".tasks .elapsed").first()).toHaveText("0초");
  expect(await encoded()).toEqual([...expected].reverse());
});
