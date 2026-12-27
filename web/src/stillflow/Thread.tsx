import { Check, CircleAlert, CirclePause } from "lucide-react";
import { memo, useId } from "react";

import type { Stage } from "./model";

// Coordinates are normalized to the width of the row. The endpoint stays on the time axis.
const knot =
  "M0 40 C57 40 76 61 126 61 C174 61 172 2 142 2 C115 2 109 78 82 78 C52 78 50 19 98 19 C148 19 167 40 224 40";
export const Thread = memo(function Thread({
  stage,
  minutes,
}: {
  stage: Stage;
  minutes: number | null;
}) {
  const paint = useId();
  const width =
    minutes === null
      ? 64
      : Math.min(99, Math.round(39 + Math.log2(1 + Math.max(minutes, 0)) * 6.7));
  const inactive = stage === "issue" || stage === "waiting";
  const icon =
    stage === "done" ? (
      <Check />
    ) : stage === "issue" ? (
      <CircleAlert />
    ) : stage === "waiting" ? (
      <CirclePause />
    ) : null;
  return (
    <span className={"sf-thread " + stage} style={{ width: width + "%" }} aria-hidden="true">
      {stage === "running" || stage === "reply" ? (
        <>
          <span className="sf-stream">
            <svg viewBox="0 0 280 60" preserveAspectRatio="none">
              <defs>
                <linearGradient id={paint} gradientUnits="userSpaceOnUse" x1="0" x2="280">
                  <stop stopColor="var(--tail, currentColor)" />
                  <stop offset="0.5" stopColor="var(--bend, currentColor)" />
                  <stop offset="1" stopColor="currentColor" />
                </linearGradient>
              </defs>
              <g stroke={`url(#${paint})`}>
                {[-1, 0, 1].map((i) => (
                  <path
                    key={i}
                    d={`M0 30 C70 ${30 + i * 18} 67 ${54 + i * 14} 143 ${26 + i * 8} S210 ${30 + i * 18} 280 30`}
                  />
                ))}
              </g>
            </svg>
          </span>
          {stage === "reply" && (
            <svg viewBox="-4 -5 242 90" className="sf-knot">
              <path d={knot} />
              <path className="sf-gap" d="M70 41C67 26 80 19 98 19 M151 49C161 43 166 34 165 25" />
              <path d="M70 41C67 26 80 19 98 19 M151 49C161 43 166 34 165 25" />
              <circle cx="224" cy="40" r="10" />
            </svg>
          )}
        </>
      ) : (
        <span className={inactive ? "sf-dashes" : "sf-straight"} />
      )}
      <span className="sf-tip">{icon}</span>
    </span>
  );
});
