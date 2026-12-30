import { ChevronRight, BookOpen, Link2, Sprout } from "lucide-react";
import {
  pendingOf,
  rulesOf,
  providerName,
  type Hub,
  type StartAgent,
  type Profile,
  type Recall,
} from "./continuity";
import type { Localize } from "./Forms";
import type { SourceSettings } from "./store";
import type { ReviewMark } from "./results";

export function registered(p: Profile, hub: Hub) {
  return hub.error || hub.state.managerHold || p.botManaged || p.provider === "orca"
    ? []
    : p.enabled.filter((t) => hub.state.hooks.includes(t));
}

export function receipt(r: Recall, l: Localize) {
  const count = r.sessions.length;
  const tally = count === 60 ? "60+" : String(count);
  return (
    l(
      "세션 " + tally + "개에 전달",
      "Shared with " + tally + (count === 1 ? " session" : " sessions"),
    ) +
    " · " +
    (r.usedAt != null
      ? l("사용 확인함", "Use confirmed")
      : l("사용 여부 미확인", "Use unconfirmed"))
  );
}

type Step = { label: string; title: string; body: string; action: () => void; icon: typeof Link2 };
export function projectStep(
  hub: Hub,
  sources: SourceSettings,
  l: Localize,
  open: (start: StartAgent) => void,
  quick: () => void,
  marks: ReviewMark[] = [],
  now = Date.now(),
): Step | undefined {
  const { profiles, managerHold, unreadable, installed } = hub.state;
  if (hub.error || managerHold || unreadable) return;
  if (!profiles.length) {
    if (sources.orca || sources.ledgers || !installed.length) return;
    return {
      label: l("다음 세션", "Next session"),
      title: l("AI 검토와 세션 전달 설정", "Set up AI reviews and delivery"),
      body: l(
        "이미 쓰는 기준을 남기거나 작업 결과에서 제안을 받아보세요.",
        "Keep a guideline you already use or review suggestions from results.",
      ),
      icon: Sprout,
      action: quick,
    };
  }
  // Only a user's explicit link can bring a decision back for review. Editing
  // or keeping it starts a new cycle without deleting historical repeat counts.
  const links = marks
    .flatMap((m) => m.repeats ?? [])
    .filter((r) => r.at > now - 30 * 86400000 && r.at <= now)
    .sort((a, b) => b.at - a.at);
  const owners = profiles.filter((p) => p.provider !== "orca" && !p.botManaged);
  for (const link of links) {
    const matches = owners.flatMap((p) =>
      rulesOf(p)
        .filter((r) => r.id === link.rule)
        .map((r) => ({ p, r })),
    );
    const hit = matches[0];
    if (matches.length !== 1 || !hit || link.at <= (hit.r.reviewedAt ?? hit.r.created) * 1000)
      continue;
    const { p, r } = hit;
    return {
      label: p.project,
      title: l("다시 물은 기준 검토", "Revisit a repeated decision"),
      body: l(
        "같은 질문을 연결했어요. 적용 범위나 예외를 보완할까요?",
        "You linked a repeat question. Keep the guideline or refine its scope.",
      ),
      icon: BookOpen,
      action: () => open({ id: p.id, tab: "review", record: r.id }),
    };
  }
  // Never infer an owner from a feed, a project basename, or list order.
  if (profiles.length !== 1) return;
  const p = profiles[0]!;
  const show = (start: StartAgent = {}) => open({ id: p.id, tab: "review", ...start });
  if (p.provider === "orca" || p.botManaged) return;
  const label = p.project,
    rule = rulesOf(p).sort((a, b) => (b.reviewedAt ?? b.created) - (a.reviewedAt ?? a.created))[0],
    proposal = pendingOf(p)[0];
  if (proposal)
    return {
      label,
      title: l("기준 검토하기", "Review guideline"),
      body: l(
        "근거를 확인하고 다음 작업에도 쓸지 정하세요.",
        "Review the proposal before sharing it with future sessions.",
      ),
      icon: BookOpen,
      action: () => show({ record: proposal.id }),
    };
  const tools = registered(p, hub).map(providerName).join(" · ");
  const status = p.learning?.state;
  const issue = status === "auth" || status === "failed" || status === "disconnected";
  if (issue || p.learning?.queued)
    return {
      label,
      title: issue
        ? l("검토 상태 확인", "Check review status")
        : l("새 결과를 받았어요", "New result received"),
      body: issue
        ? l("프로젝트 학습 설정을 확인하세요.", "Check your project learning settings.")
        : l(
            "2분간 새 결과가 없으면 검토해요. 지금 검토할 수도 있어요.",
            "Review starts after two quiet minutes. You can also review now.",
          ),
      icon: Link2,
      action: () => show(),
    };
  if (rule)
    return {
      label,
      title: l("최근 승인 기준", "Latest guideline"),
      body: !tools
        ? !p.enabled.length && !p.learning
          ? l("이 Mac에 저장됨 · 자동 전달 꺼짐", "Saved on this Mac · Sharing off")
          : l("자동 전달 연결 확인", "Check automatic delivery")
        : rule.sessions.length
          ? receipt(rule, l)
          : tools + l(" · 이 폴더에서 새 세션을 여세요.", " · Open a new session in this folder."),
      icon: BookOpen,
      action: () => show({ record: rule.id }),
    };
  return {
    label,
    title: l("첫 기준 적기", "Write your first guideline"),
    body:
      status === "none"
        ? l(
            "최근 검토에서 제안이 없었어요. 직접 적을 수도 있어요.",
            "No suggestion in the last review. You can write one.",
          )
        : l(
            "다음 작업에도 지킬 원칙을 한 줄로 남기세요.",
            "Write one thing to carry into future work.",
          ),
    icon: Sprout,
    action: () => show({ compose: true }),
  };
}

export function ProjectStep({ step }: { step: Step }) {
  const Icon = step.icon;
  return (
    <button className="sf-project-step" onClick={step.action}>
      <Icon />
      <span>
        <small>{step.label}</small>
        <strong>{step.title}</strong>
        <span>{step.body}</span>
      </span>
      <ChevronRight />
    </button>
  );
}
