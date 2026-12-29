import { expect, test, type Page } from "@playwright/test";

// Simulate only the native transport. All screens use the production bundle.
async function startBoard(
  page: Page,
  language: string,
  theme: string,
  outcome = "responded",
  firstRun = false,
) {
  type Message = {
    command: string;
    op?: string;
    values?: Record<string, unknown>;
    [key: string]: unknown;
  };
  const calls: Message[] = [];
  const now = Date.now();
  const session = "00000000-0000-4000-8000-000000000001";
  const job = {
    id: "job:42",
    title: "Print schedule",
    questionKey: "print",
    questionRevision: "q.2",
    slackRoute: "original",
  };
  const rows = [
    {
      ...job,
      sources: ["agent"],
      questions: [{ title: "Choose a day", options: ["Monday", "Tuesday"] }],
    },
    {
      id: "claude:" + session,
      title: "Permission check",
      sources: ["claude"],
      client: "terminal",
      approval: true,
      questionKey: "permission",
    },
    {
      id: "codex:" + session,
      title: "Cover design",
      sources: ["codex"],
      client: "codex-app",
      questionKey: "cover",
      questions: [{ title: "Paper?", options: ["Matte", "Gloss"] }],
    },
  ].map((row) => ({
    ...row,
    state: "reply",
    agents: [],
    started: now,
    updated: now,
    project: "Sample",
  }));
  await page.exposeFunction("nativeRequest", (message: Message) => {
    calls.push(message);
    switch (message.op ?? message.command) {
      case "library":
        return JSON.stringify({ version: 1, language, theme, personal: true, tasks: [] });
      case "sources":
        return {
          configured: !firstRun,
          installed: ["claude", "codex"],
          claude: true,
          codex: true,
          orca: true,
          profile: "demo",
          profiles: ["demo"],
          cli: true,
        };
      case "choose":
        return "selected-folder";
      case "configure":
        return { ...message.values, configured: true };
      case "state":
        return {
          ok: true,
          installed: [],
          hooks: [],
          orca: true,
          profiles: [
            {
              id: "demo",
              name: "Studio",
              project: "",
              provider: "orca",
              enabled: [],
              records: [],
              botManaged: true,
              followOrca: true,
            },
          ],
        };
      case "external":
        return {
          ok: true,
          bound: true,
          linkedProfiles: ["demo"],
          paused: false,
          slack: true,
          slackTracking: true,
        };
      case "attention":
        return { permission: "denied" };
      case "snapshot":
        return JSON.stringify({
          checked: now,
          unavailable: [],
          traces: [],
          flow: [],
          entries: [
            {
              id: job.id,
              title: job.title,
              kind: "job",
              status: "needs_you",
              linkedEvent: "q.2",
              links: ["chat:" + session],
              info: [],
              at: now,
              next: null,
            },
          ],
        });
      case "pulse":
        return JSON.stringify({
          checked: now,
          unavailable: [],
          limited: false,
          rows: rows.map((row) =>
            row.id === job.id && calls.some((c) => c.op === "replyProgress")
              ? {
                  ...row,
                  // A refresh can still contain the receipt from before the bot finished.
                  delivery:
                    outcome === "responded"
                      ? "accepted"
                      : outcome === "stillOpen"
                        ? "responded"
                        : outcome,
                  threadResult: outcome === "responded" ? "posted" : "requested",
                }
              : row,
          ),
        });
      case "sessionHost":
        return "terminal";
      case "copyReply":
        return true;
      case "openQuestion":
        return message.slackRoute ? "slack" : true;
      case "recentAutomations":
        return {
          ok: true,
          runs: [
            {
              id: "automation:" + session,
              title: "Morning report",
              text: "Review the print run",
              stamp: "run",
              ...(outcome === "history"
                ? { delivery: "uncertain", slackRoute: "report-thread" }
                : {}),
              at: now,
            },
          ],
        };
      case "previewReply":
        if (message.id !== job.id) return { ok: false, error: "stale" };
        return {
          ok: true,
          token: "review-" + calls.filter((c) => c.op === "previewReply").length,
          text: message.answer,
          subject: "Stillflow · Orca #42 · q · v2",
          conversation: "Print room",
          report: "dm",
        };
      case "discardReply":
        return { ok: true };
      case "answer":
        return { ok: true, delivery: "accepted", receipt: "receipt", threadResult: "requested" };
      case "replyProgress":
        return {
          ok: true,
          delivery: outcome === "stillOpen" ? "responded" : outcome,
          threadResult: outcome === "responded" ? "posted" : "requested",
        };
      default:
        throw Error("Unexpected native command " + message.command);
    }
  });
  await page.addInitScript(() => {
    Object.assign(window, {
      webkit: { messageHandlers: { brain: { postMessage: Reflect.get(window, "nativeRequest") } } },
    });
  });
  await page.goto("/");
  if (firstRun) {
    await page.getByRole("button", { name: /Link a knowledge folder/ }).click();
    await page.getByLabel("Show existing interviews and answers").check();
    await page.getByRole("button", { name: "Continue with bot" }).click();
  }
  await expect(page.locator(".sf-mine b")).toHaveText("3");
  await page.locator(".sf-mine").click();
  return (name: string) => calls.filter((call) => (call.op ?? call.command) === name);
}

test("connect an existing bot with its interviews and a read-only folder", async ({ page }) => {
  const calls = await startBoard(page, "en", "light", "responded", true);
  expect(calls("configure")).toHaveLength(1);
  expect(calls("configure")[0]?.values).toMatchObject({
    orca: true,
    useExisting: true,
    profile: "demo",
    ledgers: true,
    folder: "selected-folder",
    manage: false,
  });
  expect(calls("configure")[0]?.values).not.toHaveProperty("learningSetup");
  expect(calls("recentAutomations")).toHaveLength(0);
  expect(calls("answer")).toHaveLength(0);
});

for (const language of ["ko", "en"]) {
  for (const theme of ["light", "dark"]) {
    test(
      language + " " + theme + " · review an Orca reply and follow its Slack result",
      async ({ page }, info) => {
        const calls = await startBoard(page, language, theme);
        const ko = language === "ko";
        const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
        await page.locator(".sf-events").getByText("Print schedule").click();
        await click("Monday");
        await click(ko ? "보낼 내용 확인" : "Review reply");
        await expect(page.locator(".sf-send-check")).toContainText("Print room");
        await click(ko ? "Slack 원문 보기" : "View in Slack");
        expect(calls("openQuestion")[0]).toMatchObject({
          id: "job:42",
          slackRoute: "original",
          event: "q.2",
        });
        expect(calls("copyReply")).toHaveLength(0);
        expect(calls("answer")).toHaveLength(0);
        await page.getByLabel(ko ? "보낼 답변" : "Final reply", { exact: true }).fill("Tuesday");
        const send = page.getByRole("button", { name: ko ? "Orca로 보내기" : "Send via Orca" });
        await send.scrollIntoViewIfNeeded();
        await expect(send).toBeInViewport({ ratio: 0.9 });
        await page.screenshot({ path: info.outputPath("review.png") });
        await send.click();
        await expect(page.locator(".sf-mine b")).toHaveText("2");
        await expect(page.locator(".sf-reply-result")).toContainText(
          ko ? "게시했습니다" : "posted the result",
        );
        await expect(page.locator(".sf-reply-result")).toContainText(
          ko ? "agent 응답 완료" : "Agent responded",
        );
        expect(calls("previewReply").map((c) => c.answer)).toEqual(["Monday", "Tuesday"]);
        expect(calls("answer")).toHaveLength(1);
        expect(calls("answer")[0]?.token).toEqual("review-2");
      },
    );
  }
}

for (const [outcome, message, count] of [
  ["processingFailed", "Processing failed", "3"],
  ["processingUnknown", "Outcome unconfirmed", "3"],
  ["stillOpen", "Agent responded", "3"],
]) {
  test("accepted reply survives reload without a resend · " + outcome, async ({ page }) => {
    const calls = await startBoard(page, "en", "dark", outcome);
    await page.locator(".sf-events").getByText("Print schedule").click();
    await page.getByRole("button", { name: "Monday" }).click();
    await page.getByRole("button", { name: "Review reply" }).click();
    await page.getByRole("button", { name: "Send via Orca" }).click();
    await expect(page.locator(".sf-reply-result")).toContainText(message);
    await expect(page.locator(".sf-mine b")).toHaveText(count);
    await page.reload();
    await expect(page.locator(".sf-mine b")).toHaveText(count);
    await page.locator(".sf-events").getByText("Print schedule").click();
    await expect(page.locator(".sf-reply-result")).toContainText(message);
    await expect(page.locator(".sf-reply-result")).not.toContainText("was not sent");
    await expect(page.locator(".sf-reply-path textarea")).toHaveCount(0);
    expect(calls("answer")).toHaveLength(1);
  });
}

test("a saved automation receipt opens its verified Slack thread without resending", async ({
  page,
}) => {
  const calls = await startBoard(page, "en", "light", "history");
  await page.getByText("Reply to a recent automation").click();
  await page.getByText("Morning report").click();
  await page.getByRole("button", { name: "Refresh results" }).click();
  await expect(page.locator(".sf-reply-result")).toContainText("Delivery unconfirmed");
  await expect(page.locator(".sf-reply-path textarea")).toHaveCount(0);
  await page.getByRole("button", { name: "View in Slack" }).click();
  expect(calls("openQuestion")[0]).toMatchObject({
    questionKey: "run",
    slackRoute: "report-thread",
  });
  expect(calls("answer")).toHaveLength(0);
});

test("reports stay out of the count and changed runs cannot receive replies", async ({ page }) => {
  const calls = await startBoard(page, "en", "light");
  expect(calls("recentAutomations")).toHaveLength(0);
  await page.getByText("Reply to a recent automation").click();
  await page.getByText("Morning report").click();
  await page.getByLabel("Reply", { exact: true }).fill("Check the date");
  await page.locator(".sf-mine").click();
  await page.locator(".sf-mine").click();
  await page.getByText("Reply to a recent automation").click();
  await page.getByText("Morning report").click();
  await expect(page.getByLabel("Reply", { exact: true })).toHaveValue("Check the date");
  await page.getByRole("button", { name: "Review reply" }).click();
  await expect(page.getByText(/Question changed or closed/)).toBeVisible();
  await expect(page.locator(".sf-mine b")).toHaveText("3");
  expect(calls("answer")).toHaveLength(0);
});

test("permissions stay in Claude and Codex drafts open the source without sending", async ({
  page,
}) => {
  const calls = await startBoard(page, "en", "dark");
  await page.locator(".sf-events").getByText("Permission check").click();
  await expect(page.getByText("Review in the original window")).toBeVisible();
  await expect(page.locator(".sf-reply-path textarea")).toHaveCount(0);
  await page.getByRole("button", { name: "Open Terminal" }).click();
  await page.keyboard.press("Escape");
  await page.locator(".sf-events").getByText("Cover design").click();
  await page.getByRole("button", { name: "Matte" }).click();
  await page.getByRole("button", { name: "Copy and open thread in Codex" }).click();
  await expect
    .poll(() => calls("openQuestion").map((c) => c.questionKey))
    .toEqual(["permission", "cover"]);
  expect(calls("copyReply").map((c) => c.text)).toEqual(["Matte"]);
  expect(calls("answer")).toHaveLength(0);
});

test("a manual task and local reply survive a reload without native access", async ({ page }) => {
  await page.goto("/");
  await page.locator(".sf-add").click();
  await page.getByLabel("Title").fill("Poster layout");
  await page.getByLabel("Status").selectOption("reply");
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(page.locator(".sf-mine b")).toHaveText("1");
  await page.reload();
  await page.locator(".sf-mine").click();
  await page.locator(".sf-events").getByText("Poster layout").click();
  await page.getByLabel("My reply").fill("Approved");
  await page.getByRole("button", { name: "Save reply on this Mac" }).click();
  await expect(page.locator(".sf-mine b")).toHaveCount(0);
  await page.reload();
  await page.locator(".sf-events").getByText("Poster layout").click();
  await expect(page.getByText("Approved")).toBeVisible();
});
