import { ArrowUpRight, X } from "lucide-react";
import { useState } from "react";
import { request } from "../desktop/bridge";
import { historyTime } from "./history";
import { creationLabel } from "./boardOrder";
import { clientLabel, status, type Item, type Translate } from "./model";
import { ProviderIcon } from "./ProviderIcon";

type OpenResult = "opened" | "hostOnly" | "unavailable";

export function Details({ item, t, close }: { item: Item; t: Translate; close: () => void }) {
  const [opening, setOpening] = useState(false);
  const [result, setResult] = useState<OpenResult>();
  async function open() {
    setResult(undefined);
    setOpening(true);
    try {
      setResult(await request<OpenResult>("openSession", { id: item.id }));
    } catch {
      setResult("unavailable");
    } finally {
      setOpening(false);
    }
  }
  const needs = item.stage === "reply";
  const created = creationLabel(item, t, Date.now());
  const title = item.title || item.project || clientLabel(item, t);
  return (
    <aside className="details" aria-label={t("작업 상세", "Task details")}>
      <header>
        <ProviderIcon provider={item.provider} />
        <strong>{clientLabel(item, t)}</strong>
        <button className="icon-btn" aria-label={t("닫기", "Close")} onClick={close}>
          <X />
        </button>
      </header>
      <div className="detail-body">
        {item.project && item.project !== title && <p>{item.project}</p>}
        <h2>{title}</h2>
        <strong className={"state " + item.stage}>{status(item, t)}</strong>
        {item.state === "unconfirmed" && (
          <p className="hint">
            {t(
              "요청이 아직 열려 있는지 확인할 수 없어요. 원래 대화를 확인해 주세요.",
              "Stillflow can no longer verify that this request is open. Check the original conversation.",
            )}
          </p>
        )}
        {needs ? (
          <>
            {item.questions.length ? (
              item.questions.map((q, i) => (
                <section className="question" key={i}>
                  <small>
                    {t("질문", "Question")}
                    {item.questions.length > 1 && " " + (i + 1) + " / " + item.questions.length}
                  </small>
                  <h3 dir="auto">{q.title}</h3>
                  {!!q.options.length && (
                    <ol>
                      {q.options.map((option, j) => (
                        <li key={j} dir="auto">
                          {option}
                          {q.recommended?.includes(j) && <span>{t("추천", "Recommended")}</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              ))
            ) : (
              <p className="missing">
                {t(
                  "입력 요청을 감지했지만 세션에 질문 내용이 없어요.",
                  "An input request was detected without question text.",
                )}
              </p>
            )}
            <p className="hint">
              {t("답변은 원래 대화에서 해주세요.", "Answer in the original conversation.")}
            </p>
          </>
        ) : (
          <dl>
            {created && (
              <>
                <dt>{created.label}</dt>
                <dd>{created.text}</dd>
              </>
            )}
            {!!item.started && (
              <>
                <dt>{t("작업 시작", "Task started")}</dt>
                <dd>{historyTime(item.started, Date.now())}</dd>
              </>
            )}
            <dt>{t("마지막 활동", "Last active")}</dt>
            <dd>{historyTime(item.updated, Date.now())}</dd>
            <dt>{t("세션", "Session")}</dt>
            <dd>{item.id.split(":")[1]?.slice(-8)}</dd>
          </dl>
        )}
      </div>
      {result === "hostOnly" && (
        <small role="status">
          {t(
            "작업하던 앱을 열었어요. 해당 탭은 앱에서 선택해 주세요.",
            "Opened the host app. Select the session tab there.",
          )}
        </small>
      )}
      {result === "unavailable" && (
        <small role="alert">
          {t(
            "창을 찾지 못했어요. 원래 대화를 확인해 주세요.",
            "Window not found. Check the original conversation.",
          )}
        </small>
      )}
      {item.canOpen && (
        <button className="primary" onClick={() => void open()} disabled={opening}>
          {opening
            ? t("창 찾는 중…", "Locating window…")
            : item.client === "terminal" || item.client === "hosted"
              ? t("터미널 열기", "Go to terminal")
              : t("앱 열기", "Go to app")}
          <ArrowUpRight />
        </button>
      )}
    </aside>
  );
}
