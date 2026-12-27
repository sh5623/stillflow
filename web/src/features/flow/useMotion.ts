import { useEffect, useState } from "react";

const query = "(prefers-reduced-motion: reduce)";

export function useMotion() {
  const [freeze, setFreeze] = useState(false);
  const [reduced, setReduced] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    const update = () => setReduced(!!media?.matches);
    media?.addEventListener("change", update);
    return () => media?.removeEventListener("change", update);
  }, []);
  return { freeze, reduced, paused: freeze || reduced, toggle: () => setFreeze((v) => !v) };
}
export type Motion = ReturnType<typeof useMotion>;
