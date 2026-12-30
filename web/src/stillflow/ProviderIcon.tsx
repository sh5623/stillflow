import { useId } from "react";
import claude from "./assets/claude.svg";
import codex from "./assets/codex.svg";
import type { Provider } from "./model";

export function ProviderIcon({ provider }: { provider: Provider }) {
  const gradient = useId();
  if (provider === "gemini")
    return (
      <svg aria-hidden="true" className="provider-icon" viewBox="0 0 24 24">
        <defs>
          <linearGradient id={gradient} x2="85%" y2="90%">
            <stop stopColor="#eb6047" />
            <stop offset=".32" stopColor="#f9b542" />
            <stop offset=".52" stopColor="#3db879" />
            <stop offset=".76" stopColor="#5182ee" />
            <stop offset="1" stopColor="#8768f1" />
          </linearGradient>
        </defs>
        <path
          d="M12 0 Q13.5 10.5 24 12 Q13.5 13.5 12 24 Q10.5 13.5 0 12 Q10.5 10.5 12 0"
          fill={"url(#" + gradient + ")"}
        />
      </svg>
    );
  if (provider === "grok")
    return (
      <svg aria-hidden="true" className="provider-icon" viewBox="0 0 24 24" fill="currentColor">
        <path d="M23 1 13.6 13 7 16 16.8 5.5zM1 23l9.4-12L17 8 7.2 18.5z" />
        <path
          d="M4.5 16.3A8.6 8.6 0 0 1 15 4m4.5 3.7A8.6 8.6 0 0 1 9 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
        />
      </svg>
    );
  return <img className="provider-icon" alt="" src={provider === "claude" ? claude : codex} />;
}
