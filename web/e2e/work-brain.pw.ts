import { test, expect, type Page } from "@playwright/test";

// No provider calls. Exercise the built application with the same data shapes
// as the signed bridge. The producer changes order on every simulated poll.
async function board(page: Page, en = false, manager?: "all" | "project") {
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
  const bots = [{ key: "first", name: sources.botNames.forest }];
  const existing = {
    id: "bot",
    provider: "orca",
    managerKey: "first",
    project: manager === "all" ? "" : "Another",
    name: "agent",
    followOrca: true,
    records: [],
    enabled: [],
    botManaged: true,
    icon: "bot",
    purpose: "",
    template: "coordinator",
    model: "",
    effort: "",
  };
  const data = {
    ok: true,
    profiles: manager ? [existing] : [profile, existing],
    bots,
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
  let taken = false;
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
      case "choose":
        if (taken) return { ok: false, error: "projectTaken" };
        return { ok: true, token: "new-folder", project: "Studio" };
      case "save": {
        if (!manager) throw Error("Unexpected save");
        const added = {
          ...existing,
          id: "second-profile",
          managerKey: String(message.managerKey),
          project: message.token ? "Studio" : "",
        };
        data.profiles.push(added);
        return { ...data, selected: added.id };
      }
      case "external": {
        const key = message.managerKey ?? "first";
        return {
          ok: true,
          bound: true,
          paused: false,
          linkedProfiles: data.profiles
            .filter((p) => "managerKey" in p && p.managerKey === key)
            .map((p) => p.id),
          slack: true,
          slackTracking: true,
          profileName: bots.find((b) => b.key === key)?.name,
        };
      }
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
        if (mode === "arrival" || mode === "again") {
          output.push({
            project: "Gallery",
            client: "terminal",
            agents: ["Codex"],
            sources: ["codex"],
            state: "running",
            started: now,
            id: "codex:00000000-0000-4000-8000-000000000013",
            resultKey: "next-proof",
            title: l("새 초대장 작성", "New invitation"),
            updated: now,
          });
          if (mode === "again") output.find((r) => r.id === session)!.updated = now + 1;
        }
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
    addBot: (name: string) => bots.push({ key: "second", name }),
    folderTaken: (value: boolean) => {
      taken = value;
    },
    change: async (next: string) => {
      mode = next;
      await page.getByRole("button", { name: l("새로고침", "Refresh"), exact: true }).click();
    },
  };
}

test("live sort stays selected across refreshes, filters and reload and preserves the waiting draft", async ({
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
  const sort = page.getByRole("button", { name: "최신순 유지" });
  await expect(sort).toHaveAttribute("aria-pressed", "false");
  await sort.click();
  await expect(sort).toHaveAttribute("aria-pressed", "true");
  expect((await ids())[0]).toBe(before.at(-1));
  await change("arrival");
  await expect(entries.first()).toContainText("새 초대장 작성");
  await expect(sort).toHaveAttribute("aria-pressed", "true");
  await page.locator(".sf-feed-strip button").filter({ hasText: "Codex" }).click();
  await expect(entries).toHaveCount(2);
  await change("again");
  await expect(entries.first()).toContainText("참가자 명단");
  await page.locator(".sf-all-sources").click();
  await expect(entries).toHaveCount(5);
  await expect(sort).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: info.outputPath("live-sort.png") });
  await expect(reply).toHaveValue("수요일로 정합니다");
  expect(calls.some((c) => c.op === "answer")).toBe(false);
  await page.reload();
  await expect(sort).toHaveAttribute("aria-pressed", "true");
  await expect(entries.first()).toContainText("참가자 명단");
  await sort.click();
  await expect(sort).toHaveAttribute("aria-pressed", "false");
  const held = await ids();
  await change("poll");
  await expect(entries).toHaveCount(4);
  expect(await ids()).toEqual(held.filter((id) => !id?.endsWith("0013")));
  await page.reload();
  await expect(sort).toHaveAttribute("aria-pressed", "false");
});

test("add a second manager without selecting or replacing the global bot", async ({
  page,
}, info) => {
  const { calls, addBot, folderTaken } = await board(page, true, "all");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const add = async () => {
    await button("Add agent").click();
    await page.getByRole("button", { name: /Connect an existing bot/ }).click();
  };
  await page.locator(".sf-manager").click();
  await add();
  await expect(page.locator(".ag-setup")).toHaveCount(0);
  await expect(page.getByText("No unlinked bots found.")).toBeVisible();
  await expect(page.locator(".ag-linked-bot")).toContainText("All projects");
  await expect(button("Open profile")).toBeInViewport({ ratio: 0.9 });
  await page.screenshot({ path: info.outputPath("existing-only.png") });
  await button("Create a local agent").click();
  await expect(page.locator(".ag-setup")).toContainText(
    "automatic learning and session delivery are off",
  );
  await button("Existing Orca bot").click();
  await button("Open profile").click();
  await expect(page.locator(".ag-setup h2")).toHaveText("Bambi");
  await add();
  await button("Add to another project").click();
  await expect(button("Create profile")).toBeDisabled();
  await button("Choose another bot").click();
  addBot("Maple");
  await button("Refresh bots").click();
  await expect(page.locator(".ag-add-bot")).toHaveText(["Maple"]);
  await page.screenshot({ path: info.outputPath("agent-picker.png") });
  await button("Maple").click();
  await expect(page.locator(".ag-setup h2")).toHaveText("Maple");
  await expect(button("Create profile")).toBeDisabled();
  folderTaken(true);
  await button("Choose project folder").click();
  await expect(page.locator(".ag-status")).toContainText("already has a manager");
  await expect(button("Create profile")).toBeDisabled();
  folderTaken(false);
  await button("Choose project folder").click();
  await expect(button("Studio")).toBeVisible();
  await button("Create profile").click();
  await expect(page.locator(".ag-ready h2")).toContainText("Maple");
  await expect(page.locator(".ag-side nav button")).toHaveCount(2);
  await expect(page.locator(".ag-side nav button").first()).toContainText("Bambi");
  await expect(page.locator(".ag-side nav button").last()).toContainText("Studio");
  expect(calls.filter((c) => c.op === "save")).toMatchObject([
    { id: "", managerKey: "second", token: "new-folder", provider: "orca" },
  ]);
  expect(calls.some((c) => c.command === "configure" || c.op === "archive")).toBe(false);
  await page.screenshot({ path: info.outputPath("agent-added.png") });
  await page.keyboard.press("Escape");
  await expect(page.locator(".sf-manager-label")).toHaveText("Bambi");
  await expect(page.locator(".sf-bot-name")).toHaveText("Bambi");
});

test("same-name bots use distinct identities, only a new bot can fill the open global role", async ({
  page,
}, info) => {
  const { addBot, calls } = await board(page, false, "project");
  await page.locator(".sf-manager").click();
  await page.getByRole("button", { name: "agent 추가" }).click();
  await page.getByRole("button", { name: /기존 봇 연결/ }).click();
  addBot("밤비");
  await page.getByRole("button", { name: "목록 새로고침" }).click();
  await expect(page.locator(".ag-linked-bot")).toContainText("밤비 · 1");
  await expect(page.locator(".ag-add-bot")).toHaveText("밤비 · 2");
  await page.screenshot({ path: info.outputPath("same-name.png") });
  await page.getByRole("button", { name: "다른 프로젝트에 추가" }).click();
  const submit = page.getByRole("button", { name: "프로필 만들기" });
  await expect(submit).toBeDisabled();
  await page.getByRole("button", { name: "다른 봇 선택" }).click();
  await page.locator(".ag-add-bot").click();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.locator(".ag-ready")).toBeVisible();
  expect(calls.filter((c) => c.op === "save")).toMatchObject([
    { id: "", managerKey: "second", token: "" },
  ]);
});

test("Personal keeps a manually labeled task separate from live sessions and agent profiles", async ({
  page,
}, info) => {
  const { calls, change } = await board(page, true);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 1200, height: 940 });
  await button("Personal").click();
  await expect(page.locator(".sf-entry")).toHaveCount(0);
  await page.locator(".sf-add").click();
  await expect(page.getByRole("combobox", { name: "Space" })).toHaveValue("personal");
  await page.getByRole("textbox", { name: "Title" }).fill("Plan a day trip");
  await button("Codex").click();
  await expect(page.getByText(/Labels the task only/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("personal-label.png") });
  await button("Add task").click();
  await change("arrival");
  await expect(page.locator(".sf-entry")).toHaveCount(1);
  await expect(page.locator(".sf-entry")).toContainText("Plan a day trip");
  const saved = JSON.parse(String(calls.find((c) => c.command === "store")?.value));
  expect(saved.tasks).toMatchObject([
    { space: "personal", agent: "Codex", stage: "running", title: "Plan a day trip" },
  ]);
  expect(saved.tasks[0]).not.toHaveProperty("managerKey");
  expect(saved.tasks[0]).not.toHaveProperty("resultKey");
  expect(
    calls.some(
      (c) =>
        c.command === "configure" || ["save", "record", "answer", "hook"].includes(String(c.op)),
    ),
  ).toBe(false);
  await button("Work").click();
  await expect(page.locator(".sf-entry")).toHaveCount(5);
  await expect(page.locator(".sf-board")).not.toContainText("Plan a day trip");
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

test("the example separates a terminal choice, result, approval and actual use without writing", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1200, height: 790 });
  const { calls } = await board(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("설정").click();
  await page.locator(".sf-settings").getByText("예시로 체험하기").click();
  await expect(page.locator(".demo-sessions li")).toHaveCount(3);
  await expect(page.locator(".demo-turn")).toContainText("orders-api");
  await page.screenshot({ path: info.outputPath("example-question.png") });
  await button("원래 창 열기").click();
  await page.locator(".demo-terminal button").first().click();
  await expect(page.locator(".demo-terminal")).toHaveCount(0);
  await button("결과 원문 보기").click();
  await expect(page.locator(".demo-pass")).toContainText("주문 1건");
  await expect(page.locator(".demo-terminal")).toContainText("200 ord_1042");
  await button("결과 확인 완료").click();
  await expect(page.locator(".demo-rule")).toContainText("기존 주문");
  await page.screenshot({ path: info.outputPath("example-decision.png") });
  await button("로컬 기준으로 저장").click();
  await expect(page.locator(".demo-rule")).toContainText("자동 전달 꺼짐");
  await button("다음 세션 전달 체험").click();
  await expect(page.locator(".demo-transition")).toContainText("사용 여부 미확인");
  await page.screenshot({ path: info.outputPath("example-next.png") });
  await button("실제로 사용했어요").click();
  await expect(page.locator(".demo-transition")).toContainText("사용 확인함");
  await button("체험 마치기").click();
  expect(
    calls.some(
      (c) =>
        c.op === "answer" ||
        c.op === "record" ||
        c.command === "store" ||
        c.command === "openQuestion" ||
        c.command === "openResult",
    ),
  ).toBe(false);
});

test("both retry policies and a one-time decision fit the minimum window", async ({
  page,
}, info) => {
  const { calls } = await board(page, true);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Settings").click();
  for (const reuse of [true, false]) {
    await page.locator(".sf-settings").getByText("Try an example").click();
    await expect(page.locator(".demo-ask")).toContainText("order key");
    await button("Open original window").click();
    const choices = page.locator(".demo-terminal button");
    await expect(choices).toHaveCount(2);
    expect(await choices.evaluateAll((es) => es.every((e) => e.scrollWidth <= e.clientWidth))).toBe(
      true,
    );
    await choices.nth(reuse ? 0 : 1).click();
    await button("Open original result").click();
    await expect(page.locator(".demo-terminal")).toContainText(
      reuse ? "200 ord_1042" : "409 Conflict",
    );
    await button("Mark reviewed").click();
    await expect(page.locator(".demo-rule")).toContainText(reuse ? "existing order" : "409");
    await button("Just once").click();
    await expect(page.locator(".demo-transition")).toContainText("Not saved");
    await page.screenshot({ path: info.outputPath(reuse ? "reuse.png" : "reject.png") });
    await page.keyboard.press("Escape");
    await expect(page.locator(".sf-example")).toHaveCount(0);
  }
  expect(
    calls.some(
      (c) =>
        c.command === "store" ||
        c.op === "answer" ||
        c.op === "record" ||
        c.command === "openQuestion",
    ),
  ).toBe(false);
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
