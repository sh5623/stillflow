// Fictional local sessions. Used for the documentation screenshots and UI tests only.
export function demo(language = "en", configured = false) {
  const ko = language === "ko";
  const t = (a, b) => (ko ? a : b);
  const checked = new Date(2026, 8, 3, 10, 23, 12).getTime();
  function row(provider, client, state, title, project, mins) {
    return {
      id: provider + ":example-012" + mins,
      sources: [provider],
      client,
      title,
      project,
      state,
      sessionStarted: checked - (mins <= 7 ? 65 - 5 * mins : mins + 25) * 60000,
      started: checked - (mins <= 7 ? 20 - 1.5 * mins : mins + 8) * 60000,
      updated: checked - mins * 60000,
    };
  }
  const rows = [
    {
      ...row(
        "codex",
        "codex-app",
        "reply",
        t("모바일 결제 화면 수정", "Mobile checkout layout"),
        "storefront",
        1,
      ),
      questions: [
        {
          title: t(
            "모바일에서 결제 버튼을 어디에 둘까요?",
            "Where should the checkout button go on mobile?",
          ),
          options: [
            t("화면 하단에 고정", "Pin it to the bottom"),
            t("주문 요약 바로 아래", "Below the order summary"),
          ],
          recommended: [0],
        },
      ],
      canOpen: true,
    },
    row(
      "claude",
      "terminal",
      "running",
      t("검색 필터 접근성 개선", "Improve keyboard navigation"),
      "catalog",
      2,
    ),
    row(
      "gemini",
      "terminal",
      "running",
      t("장바구니 수량 변경 테스트", "Test cart quantity updates"),
      "storefront",
      3,
    ),
    row(
      "grok",
      "terminal",
      "done",
      t("다크 모드 색상 정리", "Update dark mode colors"),
      "design-system",
      7,
    ),
  ];
  return {
    settings: {
      configured,
      language,
      theme: "auto",
      sessionOrder: "newest",
      menu: true,
      dock: true,
      providers: { claude: true, codex: true, gemini: true, grok: true },
    },
    feed: { checked, rows, unavailable: [], partialSources: [], historyRevision: 1 },
    history: {
      rows: [
        row(
          "claude",
          "terminal",
          "done",
          t("배송지 입력 폼 검증", "Validate delivery addresses"),
          "storefront",
          24,
        ),
        row(
          "codex",
          "codex-app",
          "done",
          t("상품 목록 정렬 수정", "Fix product sorting"),
          "catalog",
          43,
        ),
        row(
          "gemini",
          "terminal",
          "past",
          t("결제 단계 간격 점검", "Review checkout spacing"),
          "design-system",
          76,
        ),
        row(
          "grok",
          "terminal",
          "done",
          t("상품 카드 여백 통일", "Align product card spacing"),
          "catalog",
          115,
        ),
      ],
    },
  };
}

export function bridge({ settings, feed, history }) {
  const state = (window.fixture = {
    settings: JSON.parse(localStorage.getItem("settings") ?? "null") ?? settings,
    feed,
    history,
    calls: [],
  });
  Object.defineProperty(window, "webkit", {
    value: {
      messageHandlers: {
        brain: {
          async postMessage(message) {
            state.calls.push(message);
            const { command, ...values } = message;
            switch (command) {
              case "settings":
                return state.settings;
              case "configure":
                if (state.rejectSave) throw Error("unavailable");
                state.settings = { ...values, configured: true };
                localStorage.setItem("settings", JSON.stringify(state.settings));
                return state.settings;
              case "history":
                if (state.rejectHistory) throw Error("history unavailable");
                return state.history;
              case "live":
                if (state.fail) throw Error("unavailable");
                return JSON.stringify(state.feed);
              case "openSession":
                return state.closed ? "unavailable" : state.hostOnly ? "hostOnly" : "opened";
              default:
                throw Error("unexpected command");
            }
          },
        },
      },
    },
  });
}
