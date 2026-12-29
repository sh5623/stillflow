import { Check, CircleAlert, CirclePause } from "lucide-react";
import { memo, useId } from "react";

import type { Stage } from "./model";

// A single continuous stroke keeps the crossings intact at every row size.
const knot =
  "M0 40 C57 40 76 61 126 61 C174 61 172 2 142 2 C115 2 109 78 82 78 C52 78 50 19 98 19 C148 19 167 40 224 40";
// The three paths are the Stillflow mark in motion. They represent one task,
// independent of duration, number of agents, or completion percentage.
function strand(i: number, reply: boolean) {
  const rise = 14 + i * 9;
  const dip = 42 + i * 9;
  return (
    `M0 30 C44 30 57 ${dip} 95 ${dip} S156 ${rise} 194 ${rise} C231 ${rise} 239 30 ${reply ? 263 : 280} 30` +
    (reply ? " H280" : "")
  );
}
export function KnotMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 -5 238 90"
      fill="none"
      stroke="currentColor"
      strokeWidth="14"
      strokeLinecap="round"
    >
      <path d={knot} />
      <circle cx="224" cy="40" r="7" fill="currentColor" />
    </svg>
  );
}
export const Thread = memo(function Thread({ stage }: { stage: Stage }) {
  const paint = useId();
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
    <span className={"sf-thread " + stage} aria-hidden="true">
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
                  <path key={i} d={strand(i, stage === "reply")} />
                ))}
              </g>
            </svg>
          </span>
          {stage === "reply" && (
            <svg viewBox="0 -5 238 90" className="sf-knot">
              <path d={knot} />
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
