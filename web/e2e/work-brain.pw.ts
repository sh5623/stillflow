import { test, expect, type Page } from "@playwright/test";

// No provider calls. Exercise the built application with the same data shapes
// as the signed bridge. The producer changes order on every simulated poll.
async function board(page: Page, en = false) {
  const l = (ko: string, english: string) => (en ? english : ko);
  const now = Date.now();
  const session = "codex:00000000-0000-4000-8000-000000000011";
  const job = "job:42";
  const sources = {
    configured: true,
    cli: true,
    profiles: ["forest", "team"],
    botNames: { forest: l("밤비", "Bambi"), team: l("스튜디오", "Studio") },
    profile: "forest",
    orca: true,
    ledgers: true,
    claude: true,
    codex: true,
    orcaAgents: true,
    manage: false,
    installed: ["claude", "codex"],
  };
  const calls: Record<string, unknown>[] = [];
  const profile = {
    id: "p",
    name: l("전시 기획", "Curator"),
    project: "Gallery",
    provider: "claude",
    purpose: "",
    enabled: ["codex"],
    records: [
      {
        id: "r",
        kind: "candidate",
        status: "rule",
        sessions: [],
        created: now / 1000,
        origins: [],
        text: l("모바일에서 먼저 확인", "Preview on a phone"),
      },
    ],
    visits: [{ provider: "codex", key: "proof", at: now / 1000 }],
  };
  const data = {
    ok: true,
    profiles: [
      profile,
      {
        id: "bot",
        provider: "orca",
        project: "Another",
        name: "agent",
        followOrca: true,
        records: [],
        enabled: [],
        botManaged: true,
      },
    ],
    hooks: ["codex"],
    installed: ["claude", "codex"],
    orca: true,
  };
  const rows = [
    {
      id: "job:43",
      title: l("작품 운송 날짜 확정", "Choose a shipping date"),
      agents: [],
      sources: ["agent"],
      state: "reply",
      questionKey: "decision43",
      questionRevision: "transport.1",
      started: now - 7200000,
      updated: now - 2520000,
      questions: [
        {
          title: l("수요일에 보낼까요?", "Ship on Wednesday?"),
          options: [l("수요일", "Wednesday"), l("목요일", "Thursday")],
        },
      ],
    },
    {
      id: session,
      title: l("참가자 명단 내보내기", "Export attendee list"),
      resultKey: "proof",
      agents: ["Codex"],
      sources: ["codex"],
      project: "Gallery",
      client: "terminal",
      state: "running",
      started: now - 300000,
      updated: now - 180000,
    },
    {
      id: "job:44",
      title: l("전시 소개 페이지 제작", "Build the exhibition page"),
      agents: ["Claude", "Codex"],
      sources: ["agent"],
      state: "running",
      started: now - 600000,
      updated: now - 600000,
    },
    {
      id: "orca:00000000-0000-4000-8000-000000000012",
      title: l("인쇄소에 넘길 파일 정리", "Prepare print assets"),
      resultKey: "orca-proof",
      agents: ["Claude"],
      sources: ["orca"],
      state: "running",
      started: null,
      updated: now - 1380000,
    },
    {
      id: job,
      title: l("전시 초대 메일", "Exhibition invitation"),
      sources: ["agent"],
      agents: [],
      state: "done",
      started: now - 3600000,
      updated: now - 120000,
    },
  ];
  const entries = rows
    .filter((r) => r.id.startsWith("job:"))
    .map((r) => ({
      id: r.id,
      title: r.title,
      kind: "job",
      links: ["chat:00000000-0000-4000-8000-000000000099"],
      info: [],
      at: r.updated,
      next: null,
      status: r.state === "reply" ? "needs_you" : r.state === "running" ? "in_progress" : "done",
      ...(r.state === "reply"
        ? { replyEvent: "transport.1", question: r.questions?.[0]?.title }
        : {}),
      ...(r.id === job
        ? { body: l("4월 12일 · 봄 특별전 초대", "April 12 · Spring exhibition") }
        : {}),
    }));
  let mode = "initial";
  let book = JSON.stringify({
    version: 1,
    language: en ? "en" : "ko",
    theme: en ? "dark" : "light",
    personal: true,
    tasks: [],
  });
  await page.exposeFunction("bridgeMessage", (message: Record<string, unknown>) => {
    calls.push(message);
    switch (message.op ?? message.command) {
      case "library":
        return book;
      case "store":
        book = String(message.value);
        return true;
      case "sources":
        return sources;
      case "attention":
        return { permission: "denied" };
      case "state":
        return data;
      case "external":
        return {
          ok: true,
          bound: true,
          paused: false,
          linkedProfiles: ["bot"],
          slack: true,
          slackTracking: true,
          profileName: sources.botNames.forest,
        };
      case "snapshot":
        return JSON.stringify({
          checked: now,
          entries,
          flow: [],
          unavailable: [],
          traces: [
            {
              job,
              created: now - 3600000,
              request: "",
              goal: l(
                "휴대폰에서도 날짜가 먼저 보이게 제목을 바꾸세요.",
                "Put the date first so it stays visible on phones.",
              ),
              branches: [],
            },
            {
              job: "job:44",
              created: now - 600000,
              request: "",
              goal: "",
              branches: [
                { worker: "worker:1", agent: "Claude", report: null },
                { worker: "worker:2", agent: "Codex", report: null },
              ],
            },
          ],
        });
      case "pulse": {
        let output = rows.map((r) => ({ ...r }));
        if (mode !== "initial")
          output = output
            .reverse()
            .map((r) => (r.id.startsWith("orca:") ? { ...r, updated: now - 1000 } : r));
        if (mode === "end")
          output = output.map((r) =>
            r.id === session ? { ...r, updated: now - 10000, state: "done" } : r,
          );
        return JSON.stringify({
          checked: now,
          scope: "gallery",
          unavailable: [],
          limited: false,
          rows: output,
          answered: [
            {
              id: job,
              key: "receipt",
              at: now - 330000,
              delivery: "responded",
              threadResult: "posted",
            },
          ],
        });
      }
      case "chooseEvidence":
        return {
          ok: true,
          title: "Invitation.txt",
          text: l("4월 12일 · 봄 특별전 초대", "April 12 · Spring exhibition"),
        };
      case "record":
        return { ...data, reviewRecord: "r" };
      default:
        throw Error("Unexpected bridge command " + message.command);
    }
  });
  await page.addInitScript(() =>
    Object.assign(window, {
      webkit: { messageHandlers: { brain: { postMessage: Reflect.get(window, "bridgeMessage") } } },
    }),
  );
  await page.goto("/");
  await expect(page.locator(".sf-entry")).toHaveCount(4);
  await expect(page.locator(".outcome-recent")).toContainText(
    l("전시 초대 메일", "Exhibition invitation"),
  );
  return {
    calls,
    change: async (next: string) => {
      mode = next;
      await page.getByRole("button", { name: l("새로고침", "Refresh"), exact: true }).click();
    },
  };
}

test("refresh updates in place, explicit sort moves rows and retains the waiting draft", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1260, height: 800 });
  const { change, calls } = await board(page);
  const entries = page.locator(".sf-entry");
  const ids = () => entries.evaluateAll((ns) => ns.map((n) => n.getAttribute("data-task")));
  const before = await ids();
  const widths = await page
    .locator(".sf-entry .sf-thread")
    .evaluateAll((ns) => ns.map((n) => n.getBoundingClientRect().width));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
  await expect(page.locator(".sf-entry .sf-knot")).toHaveCount(1);
  await expect(page.locator(".sf-entry .sf-stream path")).toHaveCount(12);
  await expect(page.locator(".sf-bot-name")).toHaveText("밤비");
  await expect(page.locator(".sf-entry .sf-age").first()).toHaveText(/\d\d:\d\d/);
  await expect(page.locator(".sf-board")).toContainText("위임 2");
  await page.screenshot({ path: info.outputPath("board-ko.png") });
  await page.locator(".sf-entry.reply").click();
  const reply = page.getByLabel("답변", { exact: true });
  await reply.fill("수요일로 정합니다");
  const oldTime = await entries.last().locator("time").textContent();
  await change("poll");
  await expect(entries.last().locator("time")).not.toHaveText(oldTime!);
  expect(await ids()).toEqual(before);
  await page.getByRole("button", { name: "최신순 정리" }).click();
  expect((await ids())[0]).toBe(before.at(-1));
  await expect(reply).toHaveValue("수요일로 정합니다");
  expect(calls.some((c) => c.op === "answer")).toBe(false);
});

test("named source, workflow and verified links remain accessible without changing assignments", async ({
  page,
}) => {
  const { calls } = await board(page);
  await page.getByRole("button", { name: "출처 설정", exact: true }).click();
  await expect(page.getByLabel("agent 프로필").locator("option:checked")).toHaveText("밤비");
  await expect(page.locator(".sf-panel")).not.toContainText("프로필 1");
  await page.getByLabel("agent 프로필").selectOption("team");
  await expect(page.getByLabel("agent 프로필").locator("option:checked")).toHaveText("스튜디오");
  await page.keyboard.press("Escape");
  expect(calls.some((c) => c.command === "configure" || c.op === "save")).toBe(false);
  await page.locator(".sf-entry.reply").click();
  await expect(page.getByLabel("답변", { exact: true })).toBeVisible();
  await page.getByText("이미 정한 판단인가요?").click();
  await page.getByRole("button", { name: /Gallery · 모바일/ }).click();
  await expect(page.getByRole("button", { name: /Gallery · 모바일/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".sf-mine b")).toHaveText("1");
});

for (const en of [true, false])
  test(
    "inspect actual evidence, defer, restore and confirm · " + (en ? "English" : "Korean"),
    async ({ page }, info) => {
      const { calls } = await board(page, en);
      const l = (ko: string, english: string) => (en ? english : ko);
      const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
      const result = l("전시 초대 메일", "Exhibition invitation");
      await page.locator(".outcome-recent").getByText(result).click();
      await expect(page.locator(".outcome-compare")).toContainText(l("휴대폰", "phones"));
      await expect(page.locator(".outcome-compare")).toContainText(l("4월 12일", "April 12"));
      await expect(page.locator(".outcome-detail")).toBeVisible();
      await expect(
        page.getByRole("button", { name: l("결과 확인 완료", "Mark reviewed") }),
      ).toBeInViewport({ ratio: 0.9 });
      await page.screenshot({ path: info.outputPath("compare.png") });
      await page.getByText(l("근거와 대조하기", "Check evidence")).click();
      await click(l("결과 파일 선택", "Select result file"));
      const phrase = page.getByLabel(l("찾을 문구", "Phrase"));
      await phrase.fill("not in the text");
      await expect(page.locator("[data-match]")).toHaveAttribute("data-match", "miss");
      await phrase.fill(l("4월 12일", "April 12"));
      await expect(page.locator("[data-match]")).toHaveAttribute("data-match", "match");
      await click(l("나중에", "Later"));
      await click(l("1시간 후", "1h later"));
      await page.reload();
      await expect(page.locator(".sf-mine b")).toHaveText("1");
      await page.locator(".sf-result-open").click();
      await click(l("지금 확인", "Review now"));
      await click(l("결과 확인 완료", "Mark reviewed"));
      await expect(page.locator(".outcome-receipt")).toBeVisible();
      await page.screenshot({ path: info.outputPath("reviewed.png") });
      await page.getByText(l("프로젝트 기준으로 남기기", "Keep a project guideline")).click();
      const project = page.getByRole("combobox", {
        name: l("적용할 프로젝트", "Project"),
        exact: true,
      });
      await expect(project).toHaveValue("");
      await project.selectOption("p");
      await page.getByLabel(l("판단 기준", "Guideline"), { exact: true }).fill("Lead with date");
      await page.getByLabel(l("적용 범위", "Scope"), { exact: true }).fill("Invitation");
      await page.getByLabel(l("예외", "Exception"), { exact: true }).fill("Press release");
      await click(l("기준 검토하기", "Review guideline"));
      await expect.poll(() => calls.filter((c) => c.op === "record").length).toBe(1);
      const proposal = calls.find((c) => c.op === "record");
      expect(proposal).toMatchObject({ kind: "candidate", id: "p", source: "gallery|job:42" });
      expect(proposal?.text).toContain("Press release");
      expect(calls.some((c) => c.op === "decide" || c.op === "answer")).toBe(false);
      expect(
        calls
          .filter((c) => c.command === "store")
          .every((c) => !String(c.value).includes("Invitation.txt")),
      ).toBe(true);
    },
  );

test("end of turn is separate from Done, and a handoff targets one verified session", async ({
  page,
}, info) => {
  const { change, calls } = await board(page, true);
  await page.setViewportSize({ width: 1240, height: 810 });
  await page.locator(".sf-entry").getByText("Export attendee list").click();
  await page.getByRole("button", { name: "Track result" }).click();
  await expect(page.locator(".outcome-detail")).toBeVisible();
  await change("end");
  await expect(page.locator(".outcome-detail")).toContainText("Turn ended");
  await expect(page.locator(".sf-completed")).toHaveText("Done 0");
  await page.getByRole("button", { name: "Follow up" }).click();
  await page.getByLabel("Next step", { exact: true }).fill("Check the PDF");
  await page.getByLabel("Check", { exact: true }).fill("No full addresses");
  await page.screenshot({ path: info.outputPath("handoff.png") });
  await page.getByRole("button", { name: "Choose destination" }).click();
  const destination = page.getByLabel("Receiving session");
  await expect(destination).toHaveValue("");
  await destination.selectOption("proof");
  await page.getByRole("button", { name: "Queue for this Codex session" }).click();
  await expect.poll(() => calls.filter((c) => c.op === "record").length).toBe(1);
  const request = calls.find((c) => c.op === "record");
  expect(request).toMatchObject({
    target: "codex",
    recipient: "proof",
    source: "proof",
    kind: "handoff",
    copyNow: false,
  });
  expect(request?.text).toContain("Check the PDF");
  expect(request?.text).not.toContain("Export attendee list");
});

function manualBook(n: number) {
  const now = Date.now();
  return {
    version: 1,
    language: "en",
    personal: true,
    theme: "light",
    tasks: Array.from({ length: n }, (_, i) => ({
      id: "sf:t" + i,
      title: "Review gallery invitation " + (i + 1),
      stage: i === 1 ? "reply" : "running",
      space: "work",
      created: now - i * 190000,
      updated: now - i * 140000,
      agent: i % 2 === 1 ? "Claude" : "Codex",
      answer: "",
      note: "",
    })),
  };
}
test("30 tasks have one scrolling list until See all, with whole rows and restored position", async ({
  page,
}, info) => {
  const seed = manualBook(30);
  seed.tasks[0]!.title = "Long task title · " + "전시 일정과 관람객 안내문 확인 ".repeat(8);
  await page.addInitScript(
    (book) => localStorage.setItem("stillflow.library.v1", JSON.stringify(book)),
    seed,
  );
  await page.goto("/");
  const preview = page.locator('.sf-panel[data-pane="activity"]');
  const tracks = page.locator(".sf-tracks");
  await expect(tracks.locator(".sf-entry")).toHaveCount(30);
  const count = async () => preview.locator(".sf-events button").count();
  await expect.poll(count).toBeGreaterThan(1);
  const initial = await count();
  expect(await tracks.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  const fits = () =>
    preview.evaluate(
      (n) =>
        n.scrollHeight <= n.clientHeight + 1 &&
        [...n.querySelectorAll(".sf-events button")].every(
          (b) => b.getBoundingClientRect().bottom <= n.getBoundingClientRect().bottom + 1,
        ),
    );
  expect(await fits()).toBe(true);
  await page.screenshot({ path: info.outputPath("compact.png") });
  await page.setViewportSize({ width: 1360, height: 880 });
  await expect.poll(count).toBeGreaterThan(initial);
  await expect.poll(fits).toBe(true);
  await tracks.evaluate((e) => (e.scrollTop = 320));
  await page.getByRole("button", { name: "See all" }).click();
  const full = page.locator('.sf-panel[data-pane="find"]');
  await expect(full.locator(".sf-events button")).toHaveCount(30);
  await full.locator(".sf-events button").nth(22).click();
  await expect(page.locator(".sf-detail")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect.poll(() => full.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(preview).toBeVisible();
  expect(await tracks.evaluate((e) => e.scrollTop)).toBe(320);
});

test("recovery previews readable records, preserves the damaged copy and requires explicit restore", async ({
  page,
}, info) => {
  const book = manualBook(3);
  book.tasks[0]!.stage = "invalid";
  await page.addInitScript((seed) => {
    if (!localStorage.getItem("stillflow.library.v1"))
      localStorage.setItem("stillflow.library.v1", seed);
  }, JSON.stringify(book));
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(page.locator(".sf-recovery-preview")).toContainText("Review gallery invitation 2");
  await page.screenshot({ path: info.outputPath("recovery.png") });
  await button("Restore this copy").click();
  await button("Cancel").click();
  await button("Keep viewing read-only").click();
  await expect(page.locator(".sf-add")).toBeDisabled();
  await expect(page.locator(".sf-entry")).toHaveCount(2);
  expect(await page.evaluate(() => localStorage.getItem("stillflow.library.v1"))).toEqual(
    JSON.stringify(book),
  );
  await button("Recover records").click();
  await button("Restore this copy").click();
  await button("Confirm restore").click();
  await expect(page.locator(".sf-entry")).toHaveCount(2);
  await expect(page.locator(".sf-add")).toBeEnabled();
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith("stillflow.library.damaged."))
        .map((k) => localStorage.getItem(k)),
    ),
  ).toEqual([JSON.stringify(book)]);
});

test("a visible change of scope in the example leaves the real board untouched", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1200, height: 790 });
  const { calls } = await board(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("설정").click();
  await page.locator(".sf-settings").getByText("예시로 체험하기").click();
  await expect(page.locator(".demo-preview")).toBeVisible();
  await page.screenshot({ path: info.outputPath("example-question.png") });
  await button("날짜를 앞으로").click();
  await expect(page.locator(".demo-compare")).toContainText("4월 12일");
  await page.screenshot({ path: info.outputPath("example-decision.png") });
  await button("프로젝트 기준으로 저장").click();
  await expect(page.locator(".demo-transition")).toContainText("5월 18일");
  await page.screenshot({ path: info.outputPath("example-next.png") });
  await button("체험 마치기").click();
  expect(calls.some((c) => c.op === "answer" || c.op === "record" || c.command === "store")).toBe(
    false,
  );
});

test("returning to the board highlights changes in state, not timestamp churn", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date());
  const { change } = await board(page, true);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.clock.setFixedTime(new Date(Date.now() + 65000));
  await change("end");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".activity-away")).toContainText("1 update");
  await page.locator(".activity-away button").first().click();
  const list = page.locator(".sf-panel .sf-events");
  await expect(list.locator("button")).toHaveCount(1);
  await expect(list).toContainText("Export attendee list");
  await expect(list).not.toContainText("Prepare print assets");
});

test("folder-wide handoff stays opt-in and warns which new session will receive it", async ({
  page,
}) => {
  const { calls } = await board(page, true);
  await page.locator(".sf-entry").getByText("Export attendee list").click();
  await page.getByText("More actions", { exact: true }).click();
  await page.getByRole("button", { name: "Hand off this task", exact: true }).click();
  const choice = page.getByLabel("Receiving session");
  await expect(choice).toHaveValue("");
  await choice.selectOption("next-startup");
  await expect(page.getByText(/even if you start another task first/)).toBeVisible();
  await page.getByLabel("Handoff note").fill("Check all examples");
  await page.getByRole("button", { name: "Queue for the next new Codex session" }).click();
  await expect.poll(() => calls.filter((c) => c.op === "record").length).toBe(1);
  const request = calls.find((c) => c.op === "record");
  expect(request).toMatchObject({
    nextStartup: true,
    target: "codex",
    source: "proof",
    copyNow: false,
  });
  expect(request).not.toHaveProperty("recipient");
});
