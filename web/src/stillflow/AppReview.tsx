import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, FileText, ShieldCheck, Trash2, X } from "lucide-react";
import "./review.css";

type Review = {
  title: string;
  detail: string;
  preview: string;
  action: string;
  en: boolean;
  destructive: boolean;
  instructions: boolean;
};
declare global {
  interface Window {
    stillflowReview?: (review: Review) => Promise<boolean>;
  }
}

// Called only by the Mac host. No instructions or message contents are
// interpreted as markup. Each request can settle once, and defaults to cancel.
export function AppReview() {
  const [value, setValue] = useState<Review>();
  const pending = useRef<((accepted: boolean) => void) | null>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  function finish(yes: boolean) {
    const resolve = pending.current;
    if (!resolve) return;
    pending.current = null;
    panel.current?.close();
    setValue(undefined);
    resolve(yes);
  }
  useEffect(() => {
    window.stillflowReview = (payload) =>
      new Promise<boolean>((resolve) => {
        if (pending.current || !document.querySelector(".sf") || document.hidden) {
          resolve(false);
          return;
        }
        pending.current = resolve;
        setValue(payload);
      });
    const abort = () => finish(false);
    const visible = () => {
      if (document.hidden) abort();
    };
    window.addEventListener("pagehide", abort);
    window.addEventListener("stillflow-cancel-review", abort);
    document.addEventListener("visibilitychange", visible);
    return () => {
      delete window.stillflowReview;
      window.removeEventListener("pagehide", abort);
      window.removeEventListener("stillflow-cancel-review", abort);
      document.removeEventListener("visibilitychange", visible);
      pending.current?.(false);
      pending.current = null;
    };
  }, []);
  useEffect(() => {
    if (!value) return;
    const dialog = panel.current;
    if (!dialog) {
      finish(false);
      return;
    }
    try {
      dialog.showModal();
      cancel.current?.focus({ preventScroll: true });
    } catch {
      finish(false);
      return;
    }
    const timer = window.setTimeout(() => finish(false), 300000);
    return () => window.clearTimeout(timer);
  }, [value]);
  const host = document.querySelector(".sf");
  if (!value || !host) return null;
  const l = (ko: string, en: string) => (value.en ? en : ko);
  const Icon = value.destructive ? Trash2 : ShieldCheck;
  return createPortal(
    <dialog
      ref={panel}
      className="sf-app-review"
      aria-labelledby="sf-review-title"
      aria-describedby="sf-review-detail"
      data-danger={value.destructive}
      onKeyDown={(ev) => ev.stopPropagation()}
      onCancel={(ev) => {
        ev.preventDefault();
        finish(false);
      }}
      onClose={() => finish(false)}
    >
      <header>
        <span className="sf-review-symbol">
          <Icon size={22} />
        </span>
        <h2 id="sf-review-title">{value.title}</h2>
        <button type="button" onClick={() => finish(false)} aria-label={l("닫기", "Close")}>
          <X size={18} />
        </button>
      </header>
      <div className="sf-review-copy">
        <p id="sf-review-detail">{value.detail}</p>
        {value.preview &&
          (value.instructions ? (
            <details>
              <summary>
                <FileText size={17} />
                {l("봇 안내 원문 보기", "Review bot instructions")}
                <ChevronRight size={16} />
              </summary>
              <pre tabIndex={0}>{value.preview}</pre>
            </details>
          ) : (
            <section>
              <strong>{l("보낼 내용", "Message to send")}</strong>
              <pre tabIndex={0}>{value.preview}</pre>
            </section>
          ))}
      </div>
      <footer>
        <button className="sf-soft" ref={cancel} type="button" onClick={() => finish(false)}>
          {l("취소", "Cancel")}
        </button>
        <button className="sf-solid" type="button" onClick={() => finish(true)}>
          {value.action}
        </button>
      </footer>
    </dialog>,
    host,
  );
}
