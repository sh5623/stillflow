import {
  Ban,
  BookmarkCheck,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  CircleMinus,
  Clock,
  Copy,
  Link2,
  Send,
  TriangleAlert,
  Undo2,
  Unplug,
  type LucideIcon,
} from "lucide-react";
import type { Hub, Profile, Recall, Target } from "./continuity";
import type { Localize } from "./Forms";

type Tone = "success" | "pending" | "neutral" | "warning";
type Badge = { tone: Tone; icon: LucideIcon; ko: string; en: string; note?: [string, string] };

function Mark({ badge, state, l }: { badge: Badge; state: string; l: Localize }) {
  const Icon = badge.icon;
  return (
    <span
      className="ag-badge"
      data-tone={badge.tone}
      data-state={state}
      title={badge.note && l(...badge.note)}
    >
      <Icon size={14} aria-hidden="true" />
      {l(badge.ko, badge.en)}
    </span>
  );
}

// Registration is all the app can see. Whether the CLI trusts the hook and whether it ran in a
// session are separate facts, so a registered hook is never shown as a success.
export function DeliveryStatus({
  p,
  target,
  hub,
  l,
}: {
  p: Profile;
  target: Target;
  hub: Hub;
  l: Localize;
}) {
  const waiting = p.records.filter(
    (r) => r.kind === "handoff" && ["queued", "bound"].includes(r.status) && r.target === target,
  ).length;
  const enrolled = p.enabled.includes(target);
  const state = !enrolled
    ? "disconnected"
    : hub.error || !hub.state.hooks.includes(target)
      ? "unverified"
      : "registered";
  const count: [string, string] = [" · 대기 " + waiting + "건", " · " + waiting + " queued"];
  const badges: Record<typeof state, Badge> = {
    disconnected: {
      // A queued handoff has no way to reach a session of this CLI.
      tone: waiting ? "warning" : "neutral",
      icon: Unplug,
      ko: "훅 미연결" + count[0],
      en: "Hook not connected" + count[1],
      note: [
        "이 CLI의 새 세션에는 자동으로 전달되지 않습니다.",
        "Nothing is delivered to new sessions of this CLI.",
      ],
    },
    unverified: {
      tone: "warning",
      icon: TriangleAlert,
      ko: "등록 확인 불가" + count[0],
      en: "Registration unverified" + count[1],
      note: [
        "CLI 설정에서 훅 등록을 확인하지 못했습니다.",
        "The hook registration could not be found in the CLI settings.",
      ],
    },
    registered: {
      tone: waiting ? "pending" : "neutral",
      icon: waiting ? Clock : Link2,
      ko: "훅 등록됨" + count[0],
      en: "Hook registered" + count[1],
      note: [
        "등록만 확인했습니다. CLI에서 신뢰했는지와 실제로 실행됐는지는 별도입니다.",
        "Only the registration is confirmed. Trust in the CLI and an actual run are separate.",
      ],
    },
  };
  return <Mark badge={badges[state]} state={state} l={l} />;
}

const records: Record<Recall["status"], Badge> = {
  candidate: { tone: "pending", icon: CircleDashed, ko: "검토 전", en: "For review" },
  queued: { tone: "pending", icon: Clock, ko: "새 세션 대기", en: "Queued" },
  bound: { tone: "pending", icon: Clock, ko: "지정 세션 대기", en: "Awaiting selected session" },
  rule: { tone: "neutral", icon: BookmarkCheck, ko: "승인 기준", en: "Approved" },
  // The hook handed it over. Nobody has said yet that it was used.
  offered: { tone: "pending", icon: Send, ko: "시작 훅에 전달", en: "Sent to hook" },
  copied: { tone: "neutral", icon: Copy, ko: "복사됨", en: "Copied" },
  revoked: { tone: "neutral", icon: Undo2, ko: "철회됨", en: "Revoked" },
  cancelled: { tone: "neutral", icon: Ban, ko: "취소됨", en: "Cancelled" },
  dismissed: { tone: "neutral", icon: CircleMinus, ko: "제외됨", en: "Skipped" },
};
// Set only when the user says it was used. A hook run never sets it.
const confirmed: Partial<Record<Recall["status"], [string, string]>> = {
  rule: ["승인 기준 · 사용 확인함", "Approved · you confirmed use"],
  offered: ["전달 후 사용 확인함", "Sent · you confirmed use"],
  copied: ["복사 후 사용 확인함", "Copied · you confirmed use"],
};

export function RecordStatusBadge({ r, l }: { r: Recall; l: Localize }) {
  const base: Badge = Object.hasOwn(records, r.status)
    ? records[r.status]
    : { tone: "warning", icon: CircleHelp, ko: "알 수 없는 상태", en: "Unknown status" };
  const used = r.usedAt != null ? confirmed[r.status] : undefined;
  const badge: Badge = used
    ? {
        tone: "success",
        icon: CircleCheck,
        ko: used[0],
        en: used[1],
        note: ["직접 확인한 기록입니다.", "Confirmed by you."],
      }
    : base;
  return <Mark badge={badge} state={used ? "confirmed" : r.status} l={l} />;
}
