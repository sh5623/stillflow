import { useState, type ReactNode } from "react";
import type { Localize } from "./Forms";
import type { Profile, Provider, Response, Target } from "./continuity";

type Options = Pick<Profile, "model" | "effort">;
const empty: Options = { model: "", effort: "" };
const levels = ["low", "medium", "high", "xhigh", "max"];

export function useReviewer(provider: Provider, p?: Profile) {
  const [drafts, set] = useState<Partial<Record<Target, Options>>>(() => ({
    ...p?.savedOptions,
    ...(p && p.provider !== "orca"
      ? { [p.provider]: { model: p.model === "default" ? "" : p.model, effort: p.effort } }
      : {}),
  }));
  const options = provider === "orca" ? empty : (drafts[provider] ?? empty);
  return {
    options,
    update: (next: Options) => {
      if (provider !== "orca") set((prev) => ({ ...prev, [provider]: next }));
    },
  };
}
export function reviewLabel({ model, effort }: Options, l: Localize) {
  const fallback = l("격리 실행 기본값", "Isolated CLI default");
  return (
    (model && model !== "default" ? model : fallback) +
    " · " +
    (effort || l("effort 미지정", "default effort"))
  );
}

export function ReviewerOptions({
  options,
  update,
  l,
  models = [],
  children,
  disabled = false,
  expanded = false,
}: ReturnType<typeof useReviewer> & {
  l: Localize;
  models?: Response["models"];
  children?: ReactNode;
  disabled?: boolean;
  expanded?: boolean;
}) {
  const { model, effort } = options;
  const available = models.find((m) => m.id === model)?.efforts;
  const mismatch = !!effort && !!available?.length && !available.includes(effort);
  return (
    <details className="ag-advanced sf-reviewer" open={expanded}>
      <summary>
        {l("모델과 effort", "Model and effort")} ·{" "}
        {model || effort ? reviewLabel(options, l) : l("선택 사항", "Optional")}
      </summary>
      <div className="ag-pair">
        <label>
          {l("모델 ID", "Model ID")}
          <input
            disabled={disabled}
            maxLength={80}
            list="ag-models"
            value={model}
            placeholder={l("격리 실행 기본값", "Isolated CLI default")}
            onChange={(e) => update({ ...options, model: e.target.value.trim() })}
          />
        </label>
        <datalist id="ag-models">
          {models.map((m) => (
            <option key={m.id} value={m.id} />
          ))}
        </datalist>
        <label>
          Effort
          <select
            disabled={disabled}
            value={effort}
            onChange={(e) => update({ ...options, effort: e.target.value })}
          >
            <option value="">{l("미지정", "Default")}</option>
            {levels
              .filter((v) => v === effort || !available?.length || available.includes(v))
              .map((v) => (
                <option key={v}>{v}</option>
              ))}
          </select>
        </label>
      </div>
      {mismatch && (
        <small role="status">
          {l(
            "목록에서 이 모델의 effort를 확인할 수 없어요. 저장 전에 지원 여부를 확인하세요.",
            "This effort is not listed for the model. Check support before saving.",
          )}
        </small>
      )}
      <small>
        {l(
          "비운 항목은 격리된 CLI가 결정합니다. 터미널에서 쓰던 모델과 계정이 다를 수 있어요. 기존 세션 설정은 유지됩니다.",
          "Unset values use the isolated CLI defaults. The account and model may differ from your terminal. Existing sessions are unchanged.",
        )}
      </small>
      {children}
    </details>
  );
}
