import { test, expect, type Page } from "@playwright/test";

// Only synthetic, local events. No hook installation, AI call or live terminal.
async function session(
  page: Page,
  language: "ko" | "en",
  theme: "light" | "dark",
  first = false,
  variant: "usual" | "orca" | "duplicate" = "usual",
) {
  const ko = language === "ko";
  const l = (k: string, e: string) => (ko ? k : e);
  const at = Date.now() - 360000;
  const calls: Record<string, unknown>[] = [];
  let phase = "reply",
    turn = "order-a",
    canOpen = true;
  const id = "codex:00000000-0000-4000-8000-000000000012";
  const actions: Record<string, unknown> = {
    library: JSON.stringify({ version: 1, language, theme, personal: false, tasks: [] }),
    sources: {
      configured: !first,
      fresh: true,
      installed: variant === "orca" ? [] : ["codex", "claude"],
      claude: true,
      codex: true,
      orcaAgents: variant !== "orca",
      profiles: [],
      profile: "",
      folder: "none",
      cli: true,
      orca: false,
      ledgers: false,
    },
    state: { ok: true, profiles: [], installed: ["codex", "claude"], hooks: [], orca: true },
    attention: { permission: "denied" },
    snapshot: JSON.stringify({ checked: at, entries: [], flow: [], unavailable: [], traces: [] }),
    sessionHost: "terminal",
  };
  await page.exposeFunction("syntheticEvent", (m: Record<string, unknown>) => {
    calls.push(m);
    const cmd = String(m["op"] ?? m["command"]);
    if (cmd === "configure") return { ...(m["values"] as object), configured: true };
    if (cmd === "choose") return { ok: true, token: "local-folder", project: "orders-api" };
    if (cmd === "saveLocalDecision")
      return { ok: true, selected: "local", reviewRecord: "decision" };
    if (cmd === "openQuestion" || cmd === "openResult") return canOpen;
    if (cmd === "store") {
      actions["library"] = m["value"];
      return true;
    }
    if (cmd === "pulse") {
      const now = Date.now();
      const rows = [
        {
          id,
          title: l("중복 주문 방지", "Prevent duplicate orders"),
          state: phase,
          client: "terminal",
          agents: ["Codex"],
          sources: ["codex"],
          project: "orders-api",
          turnKey: turn,
          resultKey: "session",
          ...(phase === "reply"
            ? {
                questionKey: "retry",
                questions: [
                  {
                    title: l(
                      "같은 키로 재시도하면 어떻게 응답할까요?",
                      "What should a retry with the same key return?",
                    ),
                    options: [l("기존 주문 반환", "Return the existing order"), "409 Conflict"],
                  },
                ],
              }
            : {}),
          ...(phase === "done" ? { endedAt: at + 340000 } : {}),
          started: at,
          updated: now - 20000,
        },
        {
          id: "claude:00000000-0000-4000-8000-000000000011",
          title: l("결제 화면 레이아웃 수정", "Fix checkout layout"),
          state: "running",
          agents: ["Claude Code"],
          project: "storefront",
          sources: ["claude"],
          started: at,
          updated: at + 245000,
        },
        {
          id: "orca:00000000-0000-4000-8000-000000000010",
          title: l("검색 결과 캐싱", "Cache search results"),
          state: "running",
          agents: ["Orca"],
          project: "catalog",
          sources: ["orca"],
          started: at,
          updated: at + 140000,
        },
      ];
      if (phase === "limited")
        return JSON.stringify({
          checked: now,
          rows: [],
          limited: true,
          unavailable: [],
          orcaLimited: false,
          codexCoverage: { inspected: 48, excluded: 1, unreadable: 0, unresolved: 1 },
        });
      if (variant === "duplicate")
        rows.push({
          ...rows[0]!,
          id: id.slice(0, -1) + "7",
          turnKey: "other",
          resultKey: "other-session",
          questions: [{ title: "How long should a refund take?", options: ["1 day", "2 days"] }],
        });
      return JSON.stringify({ checked: now, rows, unavailable: [], limited: false });
    }
    if (!(cmd in actions)) throw Error("Unexpected bridge command: " + cmd);
    return actions[cmd];
  });
  await page.addInitScript(() => {
    Object.assign(window, {
      webkit: {
        messageHandlers: { brain: { postMessage: Reflect.get(window, "syntheticEvent") } },
      },
    });
  });
  await page.goto("/");
  await expect(page.locator(first ? ".sf-first" : ".sf-mine b")).toBeVisible();
  if (!first)
    await expect(page.locator(".sf-mine b")).toHaveText(variant === "duplicate" ? "2" : "1");
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return {
    l,
    calls,
    setOpen: (value: boolean) => {
      canOpen = value;
    },
    change: async (state: string, key = turn) => {
      phase = state;
      turn = key;
      await page.getByRole("button", { name: l("새로고침", "Refresh"), exact: true }).click();
    },
  };
}

for (const lang of ["ko", "en"] as const) {
  test(
    "start a board without opting into a knowledge folder or AI reviews · " + lang,
    async ({ page }, info) => {
      const { l, calls } = await session(page, lang, "light", true);
      await expect(page.locator(".sf-first-summary .demo-turn")).toHaveCount(1);
      await expect(page.locator(".sf-start-extras")).not.toHaveAttribute("open");
      await page.screenshot({
        path: info.outputPath("setup-" + lang + ".png"),
        animations: "disabled",
      });
      await page.getByRole("button", { name: l("보드 열기", "Open board"), exact: true }).click();
      await expect(page.locator(".sf-mine b")).toHaveText("1");
      const setup = calls.find((c) => c.command === "configure")?.values;
      expect(setup).toMatchObject({ manage: false, folder: "none", orca: false, ledgers: false });
      expect(setup).not.toHaveProperty("learningSetup");
      await expect(page.locator(".sf-project-step, .sf-manager, .sf-tabs")).toHaveCount(0);
      await page.getByRole("button", { name: l("설정", "Settings"), exact: true }).click();
      await page.locator(".sf-settings .sf-more summary").click();
      await expect(
        page.getByRole("button", {
          name: l("AI 검토와 세션 전달 설정", "Set up AI reviews and delivery"),
        }),
      ).toBeVisible();
      expect(calls.filter((m) => m.op && m.op !== "state")).toHaveLength(0);
    },
  );
  test(
    "a visited CLI turn returns once, with no learning side effects · " + lang,
    async ({ page }, info) => {
      await page.setViewportSize({ width: 1200, height: 780 });
      const { l, calls, change } = await session(page, lang, "light");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const results = page.locator(".sf-result-open");
      await expect(page.locator(".sf-tabs, .sf-add, .sf-manager, .sf-project-step")).toHaveCount(0);
      await expect(page.locator(".sf-entry")).toHaveCount(3);
      await page.locator(".sf-entry.reply").click();
      await expect(button(l("Terminal 창 열기", "Open Terminal"))).toBeVisible();
      await page.screenshot({
        path: info.outputPath("developer-" + lang + ".png"),
        animations: "disabled",
      });
      await button(l("Terminal 창 열기", "Open Terminal")).click();
      await expect.poll(() => calls.filter((m) => m.command === "openQuestion").length).toBe(1);
      await expect(page.locator(".sf-mine b")).toHaveText("1");
      await change("running");
      await expect(page.locator(".sf-mine b")).toHaveCount(0);
      await expect(results).toContainText("0");
      await change("done");
      await expect(results).toContainText("1");
      await results.click();
      await expect(page.locator(".outcome-card")).toHaveCount(1);
      await expect(page.locator(".outcome-detail")).not.toContainText("409 Conflict");
      await button(l("결과 원문 보기", "Open original result")).click();
      await expect
        .poll(() => calls.find((m) => m.command === "openResult")?.turnKey)
        .toBe("order-a");
      expect(calls.filter((m) => m.command === "store")).toHaveLength(0);
      await button(l("결과 확인 완료", "Mark reviewed")).click();
      await expect(
        page.getByText(l("이 Mac에 결정 남기기", "Save a local decision"), { exact: true }),
      ).toBeVisible();
      await expect(results).toContainText("0");
      expect(calls.filter((m) => m.op && m.op !== "state")).toHaveLength(0);
      expect(JSON.stringify(calls.filter((m) => m.command === "store"))).not.toContain(
        "409 Conflict",
      );
      await page
        .getByText(l("이 Mac에 결정 남기기", "Save a local decision"), { exact: true })
        .click();
      await button(l("프로젝트 폴더 선택", "Choose project folder")).click();
      await page
        .getByLabel(l("다음에도 쓸 결정", "Decision to keep"), { exact: true })
        .fill("Reuse the original order");
      await button(l("로컬 기준으로 저장", "Save on this Mac")).click();
      await expect(
        page.getByText(l("이 Mac에 저장됨 · 자동 전달 꺼짐", "Saved on this Mac · Sharing off"), {
          exact: true,
        }),
      ).toBeVisible();
      expect(calls.filter((c) => c.op && c.op !== "state").map((c) => c.op)).toEqual([
        "choose",
        "saveLocalDecision",
      ]);
      expect(calls.find((c) => c.op === "saveLocalDecision")).toMatchObject({
        source: "order-a",
        text: "Reuse the original order",
        approved: true,
        token: "local-folder",
      });
      await change("done", "order-b");
      await expect(page.locator(".outcome-card")).toHaveCount(0);
    },
  );
}

test("unsuccessful navigation and disabled tracking produce no result", async ({ page }) => {
  const { setOpen, change, calls } = await session(page, "en", "dark");
  const open = page.getByRole("button", { name: "Open Terminal", exact: true });
  const results = page.locator(".sf-result-open");
  setOpen(false);
  await page.locator(".sf-entry.reply").click();
  await open.click();
  await expect(page.locator(".sf-navigation")).toBeVisible();
  await change("done");
  await expect(page.locator(".sf-mine b")).toHaveCount(0);
  await expect(results).toContainText("0");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const setting = page.getByLabel("Follow questions opened in Codex CLI");
  await expect(setting).toBeChecked();
  // The controlled switch changes only after the native library acknowledges the write.
  await setting.click();
  await expect(setting).not.toBeChecked();
  await expect
    .poll(() =>
      calls.some((m) => m.command === "store" && JSON.parse(String(m.value)).followTurns === false),
    )
    .toBe(true);
  await page.reload();
  await expect(results).toContainText("0");
  setOpen(true);
  await change("reply", "order-b");
  await page.locator(".sf-entry.reply").click();
  await open.click();
  await expect.poll(() => calls.filter((m) => m.command === "openQuestion").length).toBe(2);
  await change("done");
  await expect(page.locator(".sf-mine b")).toHaveCount(0);
  await expect(results).toContainText("0");
});

test("Orca without coding CLIs starts with opt-in sessions and no bot", async ({ page }) => {
  const { calls } = await session(page, "en", "light", true, "orca");
  const input = page.getByRole("checkbox", { name: "Orca sessions" });
  await expect(input).not.toBeChecked();
  await input.check();
  await page.getByRole("button", { name: "Open board", exact: true }).click();
  await expect
    .poll(() => calls.find((c) => c.command === "configure")?.values)
    .toMatchObject({
      orcaAgents: true,
      claude: false,
      codex: false,
      orca: false,
      folder: "none",
      manage: false,
    });
});
test("a partial feed never announces that all waits are clear", async ({ page }) => {
  const { change } = await session(page, "en", "light");
  await change("limited");
  await expect(page.locator(".sf-connection-note")).toContainText("1 previous waits unverified");
  await expect(page.locator(".sf-empty")).toContainText("No questions in the checked sources");
  await expect(page.locator(".sf-sync")).toContainText("Partial");
  await change("reply");
  await expect(page.locator(".sf-connection-note")).toHaveCount(0);
  await expect(page.locator(".sf-mine b")).toHaveText("1");
});
for (const language of ["ko", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "distinguish two waits and open the source at minimum size · " + language + " " + theme,
      async ({ page }, info) => {
        const { l } = await session(page, language, theme, false, "duplicate");
        await page.locator(".sf-mine").click();
        const labels = page.locator(".sf-events button b");
        await expect(labels).toHaveCount(2);
        expect(new Set(await labels.allTextContents()).size).toBe(2);
        await expect(page.locator(".sf-events")).toContainText("refund");
        await page.locator(".sf-events button").first().click();
        await expect(
          page.getByRole("button", { name: l("Terminal 창 열기", "Open Terminal"), exact: true }),
        ).toBeInViewport({ ratio: 1 });
        await page.screenshot({
          path: info.outputPath("min-" + language + "-" + theme + ".png"),
          animations: "disabled",
        });
      },
    );
  }
for (const hours of [1, 4, 24]) {
  test(
    "a " + hours + "h review survives a new turn and reload without targeting it",
    async ({ page }) => {
      const { calls, change } = await session(page, "en", "light");
      const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
      await page.locator(".sf-entry.reply").click();
      await click("Open Terminal");
      await expect.poll(() => calls.some((c) => c.command === "openQuestion")).toBe(true);
      await change("done");
      await expect(page.locator(".sf-result-open")).toContainText("1");
      await page.locator(".sf-result-open").click();
      await click("Later");
      await click(hours + "h later");
      await expect(page.locator(".outcome-defer")).toBeVisible();
      await change("running", "next");
      await expect(page.getByText("Original turn unavailable", { exact: true })).toBeVisible();
      await page.reload();
      await page.locator(".sf-result-open").click();
      await expect(page.locator(".outcome-card")).toHaveCount(1);
      await expect(page.locator(".outcome-detail")).toContainText("Original turn unavailable");
      await expect(page.getByRole("button", { name: "Open original result" })).toHaveCount(0);
      await click("Review now");
      await expect(page.locator(".sf-result-open")).toContainText("1");
      await click("Dismiss reminder");
      await expect(page.locator(".outcome-card")).toHaveCount(0);
      expect(calls.filter((c) => c.command === "openResult")).toHaveLength(0);
      const writes = JSON.stringify(calls.filter((c) => c.command === "store"));
      expect(writes).not.toMatch(/409 Conflict|orders-api|Prevent duplicate orders/);
    },
  );
}
for (const lang of ["en", "ko"] as const) {
  test(
    "rehearse a decision with no write and separate optional sharing · " + lang,
    async ({ page }, info) => {
      await page.setViewportSize({ width: 960, height: 620 });
      const { calls } = await session(page, lang, "light", true);
      const screen = async (index: number) =>
        page.screenshot({
          path: info.outputPath("tour-" + lang + "-" + index + ".png"),
          animations: "disabled",
        });
      const next = () => page.locator(".sf-example .sf-solid").click();
      await screen(0);
      await page.locator(".sf-demo-link").click();
      await screen(1);
      await next();
      await screen(2);
      await page.locator(".demo-terminal button").first().click();
      await expect(page.locator(".demo-terminal")).toHaveCount(0);
      await screen(3);
      await next();
      await expect(page.locator(".demo-pass")).toBeVisible();
      await screen(4);
      await next();
      await screen(5);
      await next();
      await expect(page.locator(".demo-rule")).toContainText(
        lang === "en" ? "Sharing off" : "자동 전달 꺼짐",
      );
      await screen(6);
      await next();
      await screen(7);
      await next();
      await screen(8);
      await next();
      await expect(page.locator(".sf-example")).toHaveCount(0);
      expect(calls.filter((c) => !["library", "sources"].includes(String(c.command)))).toHaveLength(
        0,
      );
    },
  );
}
