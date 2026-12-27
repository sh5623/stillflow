import {
  ArrowRight,
  Bot,
  Bird,
  Cat,
  CircleCheck,
  FolderOpen,
  ImagePlus,
  MessageCircle,
  Moon,
  Plus,
  Send,
  Settings2,
  Sprout,
  Sun,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Localize } from "./Forms";
import {
  agentError,
  initialProfile,
  providerName,
  pendingOf,
  rulesOf,
  targets,
  type StartAgent,
  type Profile,
  type AgentTab,
  type Provider,
  type Target,
  type Recall,
  type Response,
  type Hub,
  type Command,
} from "./continuity";
import { Paths, Ready, Steps } from "./Welcome";
import "./agent.css";

const icons = { sprout: Sprout, sun: Sun, moon: Moon, cat: Cat, bird: Bird, bot: Bot };
function Avatar({ icon, picture }: { icon: string; picture?: string | undefined }) {
  if (picture?.startsWith("data:image/png;base64,"))
    return (
      <span className="ag-avatar">
        <img src={picture} width={48} height={48} alt="" />
      </span>
    );
  const Icon = Object.hasOwn(icons, icon) ? icons[icon as keyof typeof icons] : Bot;
  return (
    <span className="ag-avatar">
      <Icon />
    </span>
  );
}
type Run = (cmd: Command, done?: (r: Response) => void, notice?: string) => Promise<void>;
type Props = { p: Profile; run: Run; l: Localize; hub: Hub };
type ConfigProps = Omit<Props, "p"> & {
  route: StartAgent["setupRoute"];
  p?: Profile | undefined;
  saved: (id: string) => void;
  connect: () => void;
};
function Setup({ p, run, l, hub, connect, saved, route }: ConfigProps) {
  const templates = [
    [
      "coordinator",
      l("업무 조율", "Coordinator"),
      l(
        "결과와 남은 일을 구분해 인계하고, 다음에도 쓸 판단만 제안합니다.",
        "Summarize outcomes and open work. Suggest only reusable decisions.",
      ),
    ],
    [
      "reviewer",
      l("리뷰", "Reviewer"),
      l(
        "변경 근거, 빠진 검사와 남은 위험을 정리합니다.",
        "Review evidence, untested changes and remaining risks.",
      ),
    ],
    [
      "researcher",
      l("리서치", "Research"),
      l(
        "확인한 사실, 출처와 아직 검증하지 못한 가설을 구분합니다.",
        "Separate facts, sources and hypotheses that still need verification.",
      ),
    ],
    ["custom", l("직접 작성", "Custom"), ""],
  ] as const;
  const [name, setName] = useState(p?.name ?? "agent");
  const [icon, setIcon] = useState(p?.icon ?? "sprout");
  const [picture, setPicture] = useState(p?.picture);
  const [imageToken, setImageToken] = useState("");
  function pickIcon(icon: string) {
    setIcon(icon);
    setImageToken("clear");
    setPicture(undefined);
  }
  function upload(result: Response) {
    if (result.profileName) setName(result.profileName);
    if (result.picture && result.imageToken) {
      setPicture(result.picture);
      setImageToken(result.imageToken);
    }
  }
  const [provider, setProvider] = useState<Provider>(
    p?.provider ?? (route === "existing" ? "orca" : (hub.state.installed[0] ?? "claude")),
  );
  const [template, setTemplate] = useState(p?.template ?? (templates[0][0] as string));
  const [purpose, setPurpose] = useState(p?.purpose || templates[0][2]);
  const [supplement, addRole] = useState(p?.provider === "orca" && !!p.purpose);
  const [token, choose] = useState("");
  const [project, assign] = useState(p?.project ?? "");
  const [model, pickModel] = useState(p?.model ?? "");
  const [effort, pickEffort] = useState(p?.effort ?? "");
  const [models, setModels] = useState<NonNullable<Response["models"]>>([]);
  const [external, setExternal] = useState<Response>();
  const isOrca = provider === "orca";
  const available = models.find((m) => m.id === model)?.efforts;
  const effortOptions = (
    available?.length ? available : ["low", "medium", "high", "xhigh", "max"]
  ).filter((k) => ["low", "medium", "high", "xhigh", "max"].includes(k));
  const missing = !p?.project && !token && !isOrca;
  return (
    <form
      className="ag-content ag-setup"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          {
            op: "save",
            id: p?.id ?? "",
            provider,
            template,
            model,
            effort,
            purpose: isOrca && !supplement ? "" : purpose,
            name,
            icon,
            imageToken,
            token,
          },
          (r) => {
            if (r.selected) saved(r.selected);
          },
          l("프로필을 저장했습니다.", "Profile saved."),
        );
      }}
    >
      {!p && <Steps step={1} l={l} />}
      <div className="ag-heading">
        <Avatar icon={icon} picture={picture} />
        <div>
          <small>{p ? l("프로필 수정", "Edit profile") : l("새 프로필", "New profile")}</small>
          <h2>{name || "agent"}</h2>
        </div>
      </div>
      <label>
        {l("프로필 이름", "Profile name")}
        <input required maxLength={32} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="ag-choices ag-icons">
        {Object.keys(icons).map((k) => (
          <button
            type="button"
            key={k}
            aria-pressed={!picture && k === icon}
            aria-label={k}
            onClick={() => pickIcon(k)}
          >
            <Avatar icon={k} />
          </button>
        ))}
        <button
          className="ag-image"
          aria-pressed={!!picture}
          type="button"
          onClick={() => void run({ op: "image" }, upload)}
        >
          <ImagePlus />
          {picture ? l("사진 변경", "Change photo") : l("사진 선택", "Choose photo")}
        </button>
        {picture && (
          <button type="button" onClick={() => pickIcon(icon)}>
            {l("기본 아이콘", "Use icon")}
          </button>
        )}
      </div>
      <small>
        {l(
          "PNG, JPG, WebP, GIF, AVIF · 최대 10MB · 짧은 변 128px 이상. 첫 장의 중앙을 512×512 PNG로 저장합니다.",
          "PNG, JPG, WebP, GIF, AVIF · Up to 10 MB · Minimum side 128 px. The first frame is center-cropped to a 512 × 512 PNG.",
        )}
      </small>
      <label>{l("담당 프로젝트", "Project")}</label>
      {p?.project ? (
        <p>{project}</p>
      ) : (
        <button
          type="button"
          className="sf-soft"
          onClick={() =>
            void run({ op: "choose" }, (r) => {
              choose(r.token!);
              assign(r.project!);
            })
          }
        >
          <FolderOpen />
          {project ||
            (isOrca
              ? l(
                  "폴더 없이 기존 봇 사용 · 폴더 선택은 선택 사항",
                  "Use existing bot · folder optional",
                )
              : l("프로젝트 폴더 선택", "Choose project folder"))}
        </button>
      )}
      <small>
        {isOrca
          ? l(
              "폴더 없이 대화할 수 있습니다. 새 세션에 인계하려면 폴더를 선택하세요.",
              "You can chat without a folder. Choose one to enable session delivery.",
            )
          : l(
              "폴더 하나에 담당자 한 명을 연결합니다. 선택한 프로젝트 안에 파일을 만들지 않습니다.",
              "One manager per folder. No files are added to your project.",
            )}
      </small>
      <label>{l("담당 AI", "Manager")}</label>
      <div className="ag-choices">
        {(["claude", "codex", "orca"] as Provider[]).map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === provider}
            onClick={() => {
              if (key === provider) return;
              setProvider(key);
              pickModel("");
              pickEffort("");
              setModels([]);
              setExternal(undefined);
            }}
          >
            {key === "orca" ? l("기존 Orca 봇", "Existing Orca bot") : providerName(key)}
          </button>
        ))}
      </div>
      {isOrca ? (
        <div className="ag-call">
          <p>
            {l(
              "출처 설정에서 고른 봇의 홈 대화와 기존 기억, Slack 연결을 사용합니다. 이름과 아이콘은 이 기기에서만 바뀝니다. 모델과 역할은 Orca에서 관리합니다.",
              "Use the selected bot’s home chat, memory and Slack connection. The name and icon are local. Manage its model and role in Orca.",
            )}
          </p>
          {!hub.state.orca ? (
            <button className="sf-soft" type="button" onClick={connect}>
              {l("출처에서 프로필 연결", "Connect a profile in Sources")}
            </button>
          ) : (
            <button
              className="sf-soft"
              type="button"
              onClick={() => void run({ op: "external", id: p?.id ?? "" }, setExternal)}
            >
              {l("연결 확인", "Check connection")}
            </button>
          )}
          {hub.state.orca && (
            <button
              type="button"
              className="sf-soft"
              onClick={() =>
                void run(
                  { op: "importProfile" },
                  upload,
                  l(
                    "Orca 이름과 사용 가능한 업로드 사진을 가져왔습니다. 저장 전 확인하세요.",
                    "Review the imported Orca name and any uploaded picture before saving.",
                  ),
                )
              }
            >
              {l("Orca에서 이름·사진 가져오기", "Import Orca name and photo")}
            </button>
          )}
          <small>
            {l(
              "Slack에는 Orca 봇의 이름과 사진이 표시됩니다. 이 앱에서 바꾼 사진은 프로필 폴더의 avatar.png로 저장됩니다. Orca에서 그 파일을 선택해 주세요.",
              "Slack uses the Orca bot identity. To match your local image, choose avatar.png from this profile folder in Orca.",
            )}
          </small>
          <label className="ag-follow">
            <input
              type="checkbox"
              checked={supplement}
              onChange={(e) => addRole(e.target.checked)}
            />
            {l("이 앱의 요청에 역할 덧붙이기", "Add a role to requests from this app")}
          </label>
          {supplement && (
            <>
              <div className="ag-choices">
                {templates.map(([k, t, v]) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={template === k}
                    onClick={() => {
                      setTemplate(k);
                      setPurpose(v);
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <textarea
                aria-label={l("추가 역할", "Additional role")}
                rows={3}
                maxLength={500}
                value={purpose}
                onChange={(e) => {
                  setTemplate("custom");
                  setPurpose(e.target.value);
                }}
              />
              <small>
                {l(
                  "기존 봇의 설정은 바꾸지 않습니다. 이 앱에서 보내는 요청마다 추가 역할을 함께 전달합니다.",
                  "Included with messages sent here. The original bot configuration is unchanged.",
                )}
              </small>
            </>
          )}
          {external && (
            <p>
              {external.provider} ·{" "}
              {external.paused ? l("일시 중지", "Paused") : l("연결됨", "Connected")} · Slack{" "}
              {external.slack ? l("연결됨", "linked") : l("미연결", "not linked")}
              {external.bound === false && p?.provider === "orca"
                ? l(" · 저장하면 연결 대상이 바뀝니다.", " · Saving rebinds the profile.")
                : ""}
            </p>
          )}
        </div>
      ) : (
        <>
          {!hub.state.installed.includes(provider as Target) && (
            <p className="sf-danger">
              {l(
                "이 Mac에서 해당 CLI를 찾지 못했습니다. 설치와 로그인이 필요합니다.",
                "CLI not found on this Mac. Install it and sign in.",
              )}
            </p>
          )}
          <details className="ag-advanced" open={!!p?.model || !!p?.effort}>
            <summary>
              {l("모델과 Effort", "Model and effort")} · {model || l("CLI 기본값", "CLI default")}
              {effort && " / " + effort}
            </summary>
            <div className="ag-pair">
              <label>
                {l("모델", "Model")}
                <input
                  maxLength={80}
                  list="ag-models"
                  value={model}
                  placeholder={l("CLI 기본값", "CLI default")}
                  onChange={(e) => {
                    pickModel(e.target.value);
                    pickEffort("");
                  }}
                />
              </label>
              <datalist id="ag-models">
                {models.map((m) => (
                  <option key={m.id} value={m.id} />
                ))}
              </datalist>
              <label>
                Effort
                <select value={effort} onChange={(e) => pickEffort(e.target.value)}>
                  <option value="">{l("기본값", "Default")}</option>
                  {effortOptions.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="ag-row">
              <button
                className="sf-soft"
                type="button"
                onClick={() =>
                  void run({ op: "models", provider }, (r) => {
                    setModels(r.models ?? []);
                    if (r.models?.length) pickEffort("");
                  })
                }
              >
                {l("Orca에서 모델 목록 확인", "List models from Orca")}
              </button>
              {models.length > 0 && (
                <select
                  aria-label={l("모델 선택", "Select a model")}
                  value={model}
                  onChange={(e) => {
                    pickModel(e.target.value);
                    pickEffort("");
                  }}
                >
                  <option value="">{l("기본값", "Default")}</option>
                  {models.map((m) => (
                    <option key={m.id}>{m.id}</option>
                  ))}
                </select>
              )}
            </div>
            <small>
              {l(
                "모델 ID를 직접 적거나 비워 두세요. 지원하는 effort는 모델마다 다릅니다.",
                "Enter a model ID or leave it blank. Effort support varies by model.",
              )}
            </small>
            <button
              type="button"
              className="sf-soft"
              onClick={() =>
                void run(
                  { op: "test", provider, model, effort },
                  undefined,
                  l("시험 응답을 확인했습니다.", "Test response received."),
                )
              }
            >
              {l("시험 질문 1회 · CLI 사용량 발생", "Test connection · uses CLI quota")}
            </button>
          </details>
          <label>{l("역할 템플릿", "Role template")}</label>
          <div className="ag-choices">
            {templates.map(([key, title, value]) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === template}
                onClick={() => {
                  setTemplate(key);
                  setPurpose(value);
                }}
              >
                {title}
              </button>
            ))}
          </div>
          <details>
            <summary>{l("기본 역할과 검증 원칙", "Built-in review principles")}</summary>
            <p>
              {l(
                "이번 일의 조건과 재사용할 사실을 구분합니다. 확인한 결과와 남은 일을 나누고, 근거 없는 결과는 미확인으로 둡니다. 취향이나 반복되는 판단만 한 번에 하나씩 제안합니다. 승인과 권한은 다른 작업으로 넘기지 않습니다.",
                "Separate temporary constraints and reusable facts. Distinguish verified results from open work. Propose one reusable decision at a time and never carry permissions across tasks.",
              )}
            </p>
          </details>
          <label>
            {l("역할과 말투", "Role and style")}
            <textarea
              rows={3}
              maxLength={500}
              value={purpose}
              onChange={(e) => {
                setPurpose(e.target.value);
                setTemplate("custom");
              }}
            />
          </label>
          <small>
            {l(
              "역할, 승인 기준, 스킬 안내, 상태 기록은 이 앱의 전용 폴더에 보관합니다. AI는 요청에 답하고 메모를 제안합니다. 명령을 대신 실행하지 않습니다.",
              "The app keeps role, approved guidelines, skill notes and state in a private folder. This AI drafts and replies without executing tasks.",
            )}
          </small>
        </>
      )}
      {p && !isOrca && p.provider !== "orca" && (
        <details className="ag-connect">
          <summary>
            {l("Orca 봇으로 연결해 Slack에서 사용", "Use this profile with Orca and Slack")}
          </summary>
          <p>
            {l(
              "저장한 설정으로 Orca 봇 생성 카드를 요청할 수 있습니다. 기존 봇이 없다면 Orca에서 첫 봇을 만드세요. 사진은 프로필 폴더의 avatar.png를 선택합니다. Orca에서 생성과 Slack 연결을 승인한 후 출처 설정에서 새 봇을 선택해 이 프로필에 연결하세요.",
              "Request an Orca bot creation card with saved settings. If needed, create your first bot in Orca. Choose avatar.png in the profile folder and approve the Slack connection there. Select that bot in Sources and switch this profile to it.",
            )}
          </p>
          {hub.state.orca && (
            <button
              type="button"
              className="sf-soft"
              onClick={() =>
                void run(
                  { op: "offer", id: p.id },
                  undefined,
                  l(
                    "Orca 홈 대화에서 생성 카드를 확인하세요.",
                    "Check the Orca home chat for the creation card.",
                  ),
                )
              }
            >
              {l("저장한 프로필로 생성 요청", "Request creation with saved profile")}
            </button>
          )}
        </details>
      )}
      <div className="ag-actions ag-save">
        <button
          className="sf-solid"
          disabled={missing || !name.trim() || (isOrca && !hub.state.orca)}
        >
          {p ? l("변경 사항 저장", "Save changes") : l("프로필 만들기", "Create profile")}
          <ArrowRight />
        </button>
        {p && (
          <button
            type="button"
            className="sf-soft"
            onClick={() => void run({ op: "folder", id: p.id })}
          >
            <FolderOpen />
            {l("프로필 폴더", "Profile folder")}
          </button>
        )}
        {p && (
          <button
            className="sf-danger"
            type="button"
            onClick={() => void run({ op: "archive", id: p.id }, () => saved(""))}
          >
            {l("보관", "Archive")}
          </button>
        )}
      </div>
    </form>
  );
}

function Delivery({ p, run, hub, l }: { p: Profile; run: Run; hub: Hub; l: Localize }) {
  return (
    <div className="ag-delivery">
      <h3>{l("새 세션에 자동 전달", "Automatic context")}</h3>
      <p>
        {l(
          "선택한 프로젝트의 루트에서 시작하는 세션에만 전달합니다. 인계는 다음 새 세션 한 번, 승인 기준은 연결된 세션마다 제공합니다.",
          "Only sessions started in this exact folder receive context. Handoffs go to the next new session once. Rules travel with each connected session.",
        )}
      </p>
      {targets.map((target) => {
        const active = p.enabled.includes(target) && hub.state.hooks.includes(target);
        return (
          <div className="ag-row" key={target}>
            <b>{providerName(target)}</b>
            <button
              type="button"
              aria-pressed={active}
              className="sf-soft"
              onClick={() =>
                void run(
                  { op: "hook", id: p.id, provider: target, enabled: !active },
                  undefined,
                  active
                    ? l("자동 전달을 중지했습니다.", "Delivery stopped.")
                    : l(
                        "설치했습니다. 해당 CLI의 /hooks에서 확인하세요.",
                        "Installed. Review with /hooks in your CLI.",
                      ),
                )
              }
            >
              {active ? l("연결 끄기", "Disconnect") : l("세션 연결", "Connect sessions")}
            </button>
          </div>
        );
      })}
      <small>
        {l(
          "연결 후 CLI에서 /hooks를 열어 새 훅을 확인하고 신뢰할 때만 승인하세요. 이미 열린 대화에는 적용되지 않습니다.",
          "Review new hooks with /hooks in the CLI and approve only if trusted. Existing conversations do not receive a new handoff.",
        )}
      </small>
    </div>
  );
}

function RecordCard({ r, p, l, run }: { r: Recall; p: Profile; l: Localize; run: Run }) {
  const [edit, setEdit] = useState(false);
  const [value, write] = useState(r.text);
  const labels: Record<Recall["status"], string> = {
    candidate: l("검토 전", "For review"),
    queued: l("새 세션 대기", "Queued"),
    rule: l("승인 기준", "Approved"),
    offered: l("시작 훅에 전달", "Sent to hook"),
    copied: l("복사됨", "Copied"),
    revoked: l("철회됨", "Revoked"),
    cancelled: l("취소됨", "Cancelled"),
    dismissed: l("제외됨", "Skipped"),
  };
  const decide = (action: string, message?: string) =>
    run(
      { op: "decide", id: p.id, record: r.id, action, text: value },
      () => setEdit(false),
      message,
    );
  return (
    <article className="ag-record">
      <div className="ag-row">
        <strong>
          {labels[r.status]}
          {r.target ? " · " + providerName(r.target) : ""}
        </strong>
        <small>{new Date(r.created * 1000).toLocaleDateString()}</small>
      </div>
      {edit ? (
        <textarea rows={3} maxLength={400} value={value} onChange={(e) => write(e.target.value)} />
      ) : (
        <p>{r.text}</p>
      )}
      {r.origins.length > 0 && (
        <small>
          {l("관련 업무", "Sources")} · {r.origins.length}
        </small>
      )}
      {!!r.sessions.length && (
        <small>
          {l("세션 시작 훅에 제공", "Shared with session hook")} · {r.sessions.length}
          {r.usedAt
            ? l(" · 사용 확인", " · Confirmed")
            : l(" · 적용 여부 미확인", " · Use not confirmed")}
        </small>
      )}
      <div className="ag-actions">
        {r.status === "candidate" && (
          <>
            <button
              className="sf-solid"
              disabled={!value.trim()}
              onClick={() =>
                void decide(
                  "approve",
                  l("이 프로젝트의 기준으로 저장했습니다.", "Saved as a project rule."),
                )
              }
            >
              {l("프로젝트 기준으로 저장", "Save as guideline")}
            </button>
            <button className="sf-soft" onClick={() => void decide("skip")}>
              {l("이번만", "Just once")}
            </button>
          </>
        )}
        {r.status === "rule" && edit && (
          <button className="sf-solid" disabled={!value.trim()} onClick={() => void decide("edit")}>
            {l("수정 저장", "Save")}
          </button>
        )}
        {["rule", "candidate"].includes(r.status) && (
          <button
            onClick={() => {
              setEdit(!edit);
              write(r.text);
            }}
          >
            {edit ? l("수정 취소", "Cancel") : l("수정", "Edit")}
          </button>
        )}
        {r.status === "rule" && (
          <button onClick={() => void decide("revoke")}>{l("기준 철회", "Revoke")}</button>
        )}
        {r.status === "queued" && (
          <>
            <button
              className="sf-soft"
              onClick={() =>
                void decide(
                  "copied",
                  l(
                    "복사했습니다. 자동 전달 대기는 해제됐습니다.",
                    "Copied. Automatic delivery cancelled.",
                  ),
                )
              }
            >
              {l("대신 복사", "Copy instead")}
            </button>
            <button onClick={() => void decide("cancel")}>
              {l("인계 취소", "Cancel handoff")}
            </button>
          </>
        )}
        {!r.usedAt &&
          ((r.status === "rule" && !!r.sessions.length) ||
            ["offered", "copied"].includes(r.status)) && (
            <button onClick={() => void decide("confirm")}>
              {l("실제로 사용했어요", "Confirm use")}
            </button>
          )}
        <button className="sf-danger" onClick={() => void decide("forget")}>
          {l("삭제", "Delete")}
        </button>
      </div>
    </article>
  );
}

export function Review({ p, run, l, hub }: Props) {
  const [text, setText] = useState("");
  const history = p.records.filter(
    (r) =>
      (r.kind === "handoff" && !["queued"].includes(r.status)) ||
      ["dismissed", "revoked"].includes(r.status),
  );
  const group = (title: string, items: Recall[]) =>
    items.length > 0 && (
      <section>
        <h3>
          {title} · {items.length}
        </h3>
        {items.map((r) => (
          <RecordCard key={r.id} r={r} p={p} run={run} l={l} />
        ))}
      </section>
    );
  return (
    <div className="ag-content">
      {p.provider === "orca" ? (
        <div className="ag-call">
          {l(
            "인터뷰와 판단 기준은 기존 봇이 관리합니다. 질문과 반영 내역은 확인할 질문 또는 기억에서 보세요. 로컬 기준은 사용하지 않습니다.",
            "The existing bot owns interviews and guidelines. See Questions or Memory. Local guidelines are paused.",
          )}
        </div>
      ) : (
        <>
          <h2>{l("다음에도 이 기준을 쓸까요?", "Use this next time?")}</h2>
          <p>
            {l(
              "여러 번 확인된 사실이나 직접 정한 기준만 남기세요. 이번 일의 승인이나 권한은 따로 관리합니다.",
              "Keep verified facts and intentional preferences. Approvals and permissions do not carry over.",
            )}
          </p>
          {group(l("확인할 후보", "Review candidates"), pendingOf(p))}
          <div className="ag-compose">
            <textarea
              placeholder={l("재사용할 기준을 직접 제안해도 돼요.", "Suggest a reusable guideline")}
              aria-label={l("기준 제안", "Suggest a guideline")}
              maxLength={400}
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button
              className="sf-soft"
              disabled={!text.trim()}
              onClick={() =>
                void run(
                  { op: "record", id: p.id, kind: "candidate", text },
                  () => setText(""),
                  l(
                    "후보를 확인하세요. 같은 제안은 중복 저장하지 않습니다.",
                    "Review the proposal. Duplicates are not stored.",
                  ),
                )
              }
            >
              {l("후보 추가", "Add candidate")}
            </button>
          </div>
          {group(l("프로젝트 기준", "Project guidelines"), rulesOf(p))}
        </>
      )}
      {group(
        l("인계 대기", "Waiting for handoff"),
        p.records.filter((r) => r.status === "queued"),
      )}
      {p.project ? (
        <Delivery {...{ p, run, l, hub }} />
      ) : (
        <p className="ag-call">
          {l(
            "프로필에서 프로젝트를 선택하면 자동 전달을 설정할 수 있습니다.",
            "Choose a project in Profile to configure automatic delivery.",
          )}
        </p>
      )}
      {group(l("이전 기록", "History"), history)}
    </div>
  );
}

function Conversation({
  p,
  l,
  run,
  hub,
  mode,
  start,
  jump,
}: Props & { mode: "chat" | "handoff"; start: StartAgent; jump: (t: AgentTab) => void }) {
  const handoff = mode === "handoff",
    external = p.provider === "orca";
  const [target, setTarget] = useState<Target>(p.provider === "codex" ? "claude" : "codex");
  const [input, setInput] = useState(handoff ? (start.input ?? "") : "");
  const [output, setOutput] = useState("");
  const [candidate, setCandidate] = useState("");
  const [queued, setQueued] = useState(false);
  const [connection, connected] = useState<Response>();
  const [saved, setSaved] = useState(false);
  const [include, setInclude] = useState(false);
  const enabled = p.enabled.includes(target) && hub.state.hooks.includes(target);
  const [follow, setFollow] = useState(false);
  const rules = rulesOf(p);
  const deliver = () =>
    run(
      {
        op: "record",
        id: p.id,
        kind: "handoff",
        target,
        text: output,
        source: start.source ?? "",
        suggestion: include && !saved ? candidate : "",
      },
      () => jump("review"),
      l("인계 대기에 추가했습니다.", "Handoff queued."),
    );
  const submit = () =>
    run(
      {
        op: "ask",
        id: p.id,
        mode,
        input: follow && output ? "Previous answer:\n" + output + "\n\n" + input : input,
      },
      (r) => {
        setOutput(r.text ?? "");
        setCandidate(r.candidate ?? "");
        setQueued(!!r.queued);
        setSaved(false);
        setInclude(false);
        setFollow(false);
        if (!handoff) setInput("");
      },
    );
  return (
    <div className="ag-content">
      <div className="ag-heading">
        <Avatar icon={p.icon} picture={p.picture} />
        <div>
          <small>
            {p.project && p.project + " · "}
            {providerName(p.provider)}
            {p.model ? " · " + p.model : ""}
            {p.effort ? " · " + p.effort : ""}
          </small>
          <h2>{handoff ? l("다른 AI로 이어가기", "Continue with another AI") : p.name}</h2>
        </div>
      </div>
      {external ? (
        <div className="ag-call">
          <p>
            {l(
              "선택한 Orca 홈 대화로 보냅니다. 기존 기억과 Slack 연결은 해당 봇이 관리합니다.",
              "Messages go to your existing Orca home chat. The bot owns its memory and Slack connection.",
            )}
          </p>
          {p.purpose && (
            <p>
              {l("이 요청에 덧붙일 역할", "Role included with this request")} · {p.purpose}
            </p>
          )}
          <div className="ag-actions">
            <button
              className="sf-soft"
              onClick={() => void run({ op: "external", id: p.id }, connected)}
            >
              {l("Slack 연결 확인", "Check Slack connection")}
            </button>
            {connection && (
              <b>
                {connection.bound === false
                  ? l("프로필 불일치", "Profile changed")
                  : connection.slack
                    ? l("Slack 연결됨", "Slack linked")
                    : l("미연결", "Not connected")}
              </b>
            )}
            {connection?.bound && !connection.slack && (
              <button
                onClick={() =>
                  void run({ op: "slack", id: p.id, mode: "chat" }, () => setQueued(true))
                }
              >
                {l("Orca에서 연결 카드 요청", "Request a connection card in Orca")}
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <p>{p.purpose}</p>
          <details>
            <summary>
              {l("요청에 포함할 기준", "Included guidelines")} · {rules.length}
            </summary>
            {rules.map((r) => (
              <p key={r.id}>{r.text}</p>
            ))}
          </details>
        </>
      )}
      {handoff && (
        <div className="ag-choices">
          <b>{l("이어받을 AI", "Recipient")}</b>
          {targets.map((t) => (
            <button key={t} aria-pressed={target === t} onClick={() => setTarget(t)}>
              {providerName(t)}
            </button>
          ))}
        </div>
      )}
      <label>
        {handoff ? l("인계할 내용", "Context to hand off") : l("메시지", "Message")}
        <textarea
          rows={handoff ? 6 : 4}
          maxLength={5000}
          value={input}
          placeholder={
            handoff
              ? l(
                  "목표, 확인한 사실, 다음 할 일과 제약을 적어주세요.",
                  "Goal, confirmed facts, next step and constraints",
                )
              : l("어떤 일을 함께 정리할까요?", "What would you like to work through?")
          }
          onChange={(e) => setInput(e.target.value)}
        />
      </label>
      <small>
        {external
          ? l(
              "기존 봇에 보낸 내용은 그 대화에 남습니다.",
              "Messages will remain in the original bot chat.",
            )
          : l(
              "입력한 내용, 역할과 승인한 기준만 선택한 CLI에 보냅니다. 계정 사용량이 발생할 수 있습니다. 대화 전문은 저장하지 않습니다.",
              "Only your input, role and approved guidelines go to the selected CLI. Account usage may apply. No full transcript is stored.",
            )}
      </small>
      {output && !external && !handoff && (
        <label className="ag-follow">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
          {l("직전 답변도 포함", "Include previous response")}
        </label>
      )}
      <div className="ag-actions">
        <button className="sf-solid" disabled={!input.trim()} onClick={() => void submit()}>
          <Send />
          {handoff
            ? l("초안 만들기", "Draft handoff")
            : external
              ? l("Orca로 보내기", "Send to Orca")
              : l("질문하기", "Ask")}
        </button>
        {handoff && (
          <button
            className="sf-soft"
            disabled={!input.trim()}
            onClick={() => {
              setOutput(input);
              setCandidate("");
              setQueued(false);
            }}
          >
            {l("직접 작성한 내용 사용", "Use my own text")}
          </button>
        )}
      </div>
      {queued && (
        <p className="ag-call">
          {l(
            "요청을 접수했습니다. 답은 Orca 홈 대화에서 확인하세요. 같은 요청을 다시 보내지 마세요.",
            "Request accepted. Check the home chat in Orca before sending anything again.",
          )}
        </p>
      )}
      {output &&
        (handoff ? (
          <div className="ag-compose">
            <h3>{l("전달 전 검토", "Review before sharing")}</h3>
            {candidate && !external && !saved && (
              <label className="ag-follow">
                <input
                  type="checkbox"
                  checked={include}
                  onChange={(e) => setInclude(e.target.checked)}
                />
                {l("아래 제안도 확인할 질문에 추가", "Also queue the suggestion below for review")}
              </label>
            )}
            <textarea rows={8} value={output} onChange={(e) => setOutput(e.target.value)} />
            <small>
              {providerName(target)} ·{" "}
              {enabled
                ? l("다음 새 세션에 한 번 전달합니다.", "Provided once at next startup.")
                : l(
                    "자동 전달이 꺼져 있습니다. 대기에 보관한 후 세션을 연결하거나 복사하세요.",
                    "Delivery is off. Queue the note, then connect sessions or copy it.",
                  )}
            </small>
            <button className="sf-solid" disabled={!output.trim()} onClick={() => void deliver()}>
              {l("검토 완료 · 인계 대기", "Approve and queue")}
            </button>
          </div>
        ) : (
          <article className="ag-record">
            <strong>{p.name}</strong>
            <p>{output}</p>
          </article>
        ))}
      {candidate && !external && (
        <div className="ag-compose">
          <h3>{l("다음에도 쓸 수 있는 기준", "Suggested guideline")}</h3>
          <textarea
            rows={3}
            value={candidate}
            disabled={saved}
            maxLength={400}
            onChange={(e) => setCandidate(e.target.value)}
          />
          <button
            className="sf-soft"
            disabled={saved || !candidate.trim()}
            onClick={() =>
              void run(
                {
                  op: "record",
                  id: p.id,
                  kind: "candidate",
                  text: candidate,
                  source: start.source ?? "",
                },
                () => setSaved(true),
              )
            }
          >
            {saved
              ? l("검토 목록에 추가됨", "In review queue")
              : l("확인할 질문에 추가", "Add to Questions")}
          </button>
        </div>
      )}
    </div>
  );
}

export default function AgentDesk({
  hub,
  start,
  l,
  exit,
  connect,
}: {
  hub: Hub;
  start: StartAgent;
  l: Localize;
  exit: () => void;
  connect: () => void;
}) {
  const { profiles } = hub.state;
  const initial = initialProfile(profiles, start);
  const [selected, setSelected] = useState(initial?.id ?? "");
  const [route, setRoute] = useState(start.setupRoute);
  const [justCreated, created] = useState(false);
  const [tab, setTab] = useState<AgentTab>(initial ? (start.tab ?? "chat") : "setup");
  const [busy, wait] = useState(false);
  const [message, notice] = useState("");
  const [error, fail] = useState("");
  const gate = useRef(false);
  const p = profiles.find((a) => a.id === selected);
  const [chooseFirst, chooseExisting] = useState(!initial && profiles.length > 0 && !!start.source);
  const [carried, setCarry] = useState(start);
  const tabs: [AgentTab, string, typeof MessageCircle][] = [
    ["chat", l("대화", "Chat"), MessageCircle],
    ["handoff", l("인계", "Handoff"), Send],
    ["review", l("기준과 전달", "Rules & delivery"), CircleCheck],
    ["setup", l("프로필", "Profile"), Settings2],
  ];
  const run: Run = async (cmd, done, note) => {
    if (gate.current) return;
    gate.current = true;
    wait(true);
    fail("");
    notice("");
    try {
      const result = await hub.dispatch(cmd);
      if (!result.ok) fail(agentError(result.error ?? "", l));
      else {
        done?.(result);
        notice(note ?? "");
      }
    } finally {
      gate.current = false;
      wait(false);
    }
  };
  function jump(key: AgentTab) {
    if (gate.current) return;
    setTab(key);
    created(false);
    fail("");
    notice("");
  }
  function pick(id: string) {
    if (gate.current) return;
    const carry = chooseFirst || !selected;
    if (!carry) setCarry({});
    chooseExisting(false);
    setSelected(id);
    if (!id) setRoute(undefined);
    jump(!id ? "setup" : carry && start.tab === "handoff" ? "handoff" : "chat");
  }
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing && !busy) exit();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [busy, exit]);
  const ready = p ? { p, l, hub, run } : null;
  return (
    <section className="ag-shell" aria-label={l("담당 agent", "Project agent")}>
      <aside className="ag-side">
        <div className="ag-top">
          <Bot />
          <h2>agent</h2>
        </div>
        <nav>
          {profiles.map((a) => (
            <button
              key={a.id}
              aria-pressed={selected === a.id}
              onClick={() => pick(a.id)}
              disabled={busy}
            >
              <Avatar icon={a.icon} picture={a.picture} />
              <span>
                <b>{a.name}</b>
                <small>
                  {a.project && a.project + " · "}
                  {providerName(a.provider)}
                </small>
              </span>
              {pendingOf(a).length > 0 && <em>{pendingOf(a).length}</em>}
            </button>
          ))}
        </nav>
        <button type="button" onClick={() => pick("")} disabled={busy} className="ag-new">
          <Plus />
          {l("agent 추가", "Add agent")}
        </button>
      </aside>
      <div className="ag-main">
        <div className="ag-top">
          {ready ? (
            tabs.map(([key, title, Icon]) => (
              <button
                key={key}
                disabled={busy}
                title={title}
                aria-label={title}
                aria-pressed={tab === key}
                onClick={() => jump(key)}
              >
                <Icon />
                <span>{title}</span>
              </button>
            ))
          ) : (
            <strong>
              {chooseFirst
                ? l("담당자 선택", "Choose a manager")
                : l("담당자 설정", "Set up your manager")}
            </strong>
          )}
          <button
            className="ag-close"
            disabled={busy}
            aria-label={l("닫기", "Close")}
            onClick={exit}
          >
            <X />
          </button>
        </div>
        {!!hub.state.unreadable && (
          <p className="ag-status sf-danger" role="alert">
            {l(
              "일부 프로필을 읽지 못해 제외했습니다. 해당 폴더와 상태 파일을 확인하세요.",
              "Some profiles could not be loaded. Check their folders and state files.",
            )}
          </p>
        )}
        {(busy || error || message || hub.error) && (
          <div
            className={"ag-status " + (error || hub.error ? "sf-danger" : "")}
            role={error || hub.error ? "alert" : "status"}
          >
            {busy
              ? l("처리 중입니다…", "Working…")
              : error ||
                message ||
                (hub.error ? l("프로필을 읽지 못했습니다.", "Unable to read profiles.") : "")}
          </div>
        )}
        <fieldset disabled={busy} className="ag-body" key={(p?.id ?? "new") + tab}>
          {chooseFirst ? (
            <div className="ag-content">
              <h2>
                {l("어느 프로젝트에 인계할까요?", "Which project should receive this handoff?")}
              </h2>
              <p>
                {l(
                  "프로필을 선택한 뒤 내용을 검토하세요. 전송 전까지 AI에게 공유하지 않습니다.",
                  "Select a profile and review the text. Nothing is shared with an AI until you send it.",
                )}
              </p>
              {profiles.map((a) => (
                <button className="sf-soft" key={a.id} onClick={() => pick(a.id)}>
                  {a.name} · {a.project || "Orca"}
                  <ArrowRight />
                </button>
              ))}
            </div>
          ) : !ready && !route ? (
            <div className="ag-content">
              <Steps step={0} l={l} />
              <h2>{l("담당 agent를 정해 보세요", "Choose a manager")}</h2>
              <Paths
                available
                l={l}
                choose={(choice) => {
                  if (choice === "board") exit();
                  else if (choice === "existing" && !hub.state.orca) connect();
                  else setRoute(choice);
                }}
              />
              {!hub.state.orca && (
                <small>
                  {l(
                    "기존 봇은 먼저 출처 설정에서 Orca 프로필을 연결하세요.",
                    "To use an existing bot, link an Orca profile in Sources first.",
                  )}
                </small>
              )}
            </div>
          ) : ready && justCreated ? (
            <Ready
              title={ready.p.name}
              external={ready.p.provider === "orca"}
              l={l}
              start={() => jump("chat")}
              delivery={() => jump("review")}
            />
          ) : !ready || tab === "setup" ? (
            <Setup
              route={route}
              p={p}
              l={l}
              hub={hub}
              run={run}
              connect={connect}
              saved={(id) => {
                created(!p && !!id && carried.tab !== "handoff");
                if (!id) setRoute(undefined);
                setSelected(id);
                setTab(id ? (carried.tab === "handoff" ? "handoff" : "chat") : "setup");
              }}
            />
          ) : tab === "review" ? (
            <Review {...ready} />
          ) : (
            <Conversation {...ready} start={carried} mode={tab} jump={(key) => setTab(key)} />
          )}
        </fieldset>
      </div>
    </section>
  );
}
