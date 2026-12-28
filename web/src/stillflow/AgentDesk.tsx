import { SlackTracking } from "./OrcaStatus";
import {
  ArrowRight,
  Bot,
  Bird,
  Cat,
  CircleCheck,
  FolderOpen,
  ImagePlus,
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
import { useOrca, forProfile, appearance, Status } from "./OrcaStatus";
import { DeliveryStatus, RecordStatusBadge } from "./DeliveryStatus";
import "./agent.css";

const icons = { sprout: Sprout, sun: Sun, moon: Moon, cat: Cat, bird: Bird, bot: Bot };
function Avatar({
  icon,
  picture,
  emoji,
}: {
  icon: string;
  picture?: string | undefined;
  emoji?: string | undefined;
}) {
  if (emoji && !picture) return <span className="ag-avatar">{emoji}</span>;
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
  const [purpose, setPurpose] = useState(p?.purpose ?? templates[0][2]);
  const [supplement, addRole] = useState(p?.provider === "orca" && !!p.purpose);
  const [token, choose] = useState("");
  const [project, assign] = useState(p?.project ?? "");
  const [model, pickModel] = useState(p?.model ?? "");
  const [effort, pickEffort] = useState(p?.effort ?? "");
  const [models, setModels] = useState<NonNullable<Response["models"]>>([]);
  const { identity, refresh } = useOrca();
  const [requested, requestSent] = useState(false);
  const connection = forProfile(identity, p);
  const [follow, setFollow] = useState(p?.provider === "orca" ? (p.followOrca ?? true) : true);
  const [tested, testedWith] = useState("");
  const signature = JSON.stringify([provider, model.trim(), effort]);
  const isOrca = provider === "orca";
  const syncing = isOrca && follow;
  const live = syncing && connection.status === "connected" && !!connection.name;
  const displayName = (live ? connection.name : name) || "agent";
  const canSave = isOrca
    ? hub.state.orca && (connection.status === "connected" || connection.status === "mismatch")
    : !!name.trim();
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
            followOrca: syncing,
            name: syncing ? (p?.name ?? "agent") : name,
            icon: syncing ? (p?.icon ?? "sprout") : icon,
            imageToken: syncing ? "" : imageToken,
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
        <Avatar
          icon={live ? "bot" : icon}
          picture={live ? connection.picture : picture}
          emoji={live ? connection.emoji : undefined}
        />
        <div>
          <small>{p ? l("프로필 수정", "Edit profile") : l("새 프로필", "New profile")}</small>
          <h2>{displayName}</h2>
        </div>
      </div>
      {isOrca && (
        <>
          <Status
            p={p}
            l={l}
            onLink={
              p?.provider === "orca" && !requested
                ? () =>
                    void run({ op: "slack", id: p.id }, () => {
                      requestSent(true);
                      refresh();
                    })
                : undefined
            }
          />
          {p?.provider === "orca" && <SlackTracking p={p} l={l} />}
          {requested && connection.status === "connected" && connection.slack === false && (
            <small>
              {l(
                "연결 카드를 요청했습니다. Orca에서 확인하세요.",
                "Connection card requested. Check Orca.",
              )}
            </small>
          )}
          <div
            className="ag-choices ag-mode"
            role="group"
            aria-label={l("표시 방식", "Display mode")}
          >
            <button type="button" aria-pressed={follow} onClick={() => setFollow(true)}>
              {l("Orca와 자동 동기화", "Sync with Orca")}
            </button>
            <button type="button" aria-pressed={!follow} onClick={() => setFollow(false)}>
              {l("이 Mac에서 별도 설정", "Customize on this Mac")}
            </button>
          </div>
          <small>
            {live
              ? l(
                  "이름과 업로드한 사진은 Orca에서 자동으로 갱신됩니다. 이 Mac의 별도 설정도 유지됩니다.",
                  "Name and uploaded photo follow Orca. Your local choices are kept separately.",
                )
              : syncing
                ? l(
                    "연결된 봇을 확인할 때까지 로컬 표시를 사용합니다.",
                    "Showing local defaults until we can verify the bot.",
                  )
                : l(
                    "이 기기에서만 바뀝니다. Orca와 Slack 프로필은 유지됩니다.",
                    "These changes stay on this Mac. Orca and Slack keep their profiles.",
                  )}
          </small>
          {live && connection.imageUnavailable && (
            <small role="status">
              {l(
                "업로드한 사진을 읽을 수 없어 기본 아이콘을 표시합니다.",
                "Could not read the uploaded photo. Using the default icon.",
              )}
            </small>
          )}
        </>
      )}
      {!syncing && (
        <>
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
        </>
      )}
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
              "초안 작성은 폴더 없이 가능합니다. 새 세션에 자동으로 전달하려면 폴더를 선택하세요.",
              "You can draft without a folder. Choose one for automatic session delivery.",
            )
          : l(
              "폴더 하나에 담당자 한 명을 연결합니다. 선택한 프로젝트 안에 파일을 만들지 않습니다.",
              "One manager per folder. No files are added to your project.",
            )}
      </small>
      <label>{l("담당 AI", "Manager")}</label>
      <div className="ag-choices">
        {(["claude", "codex", "orca"] as Provider[])
          .filter((key) => key !== "orca" || hub.state.orca || p?.provider === "orca")
          .map((key) => (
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
                testedWith("");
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
              "기존 봇의 홈 대화와 기억을 사용합니다. 모델과 Slack 프로필은 Orca에서 관리합니다.",
              "Use the bot’s existing home chat and memory. Manage its model and Slack identity in Orca.",
            )}
          </p>
          {!hub.state.orca && (
            <button className="sf-soft" type="button" onClick={connect}>
              {l("출처에서 프로필 연결", "Connect a profile in Sources")}
            </button>
          )}
          {connection.status === "mismatch" && (
            <p className="sf-danger">
              {l(
                "출처에서 다른 봇을 선택했습니다. 저장할 때 연결 대상 변경을 확인하세요.",
                "A different bot was selected in Sources. Confirm the change when saving.",
              )}
            </p>
          )}
          {!syncing && connection.status === "connected" && (
            <button
              type="button"
              className="sf-soft"
              onClick={() =>
                void run(
                  { op: "importProfile" },
                  upload,
                  l(
                    "저장 전 가져온 프로필을 검토하세요.",
                    "Review the imported profile before saving.",
                  ),
                )
              }
            >
              {l("Orca에서 한 번 복사", "Copy once from Orca")}
            </button>
          )}
          <label className="ag-follow">
            <input
              type="checkbox"
              checked={supplement}
              onChange={(e) => addRole(e.target.checked)}
            />
            {l("인계 초안에 역할 덧붙이기", "Add a role to handoff drafts")}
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
            {hub.state.orca && (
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
            )}{" "}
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
                  () => testedWith(signature),
                  l("시험 응답을 확인했습니다.", "Test response received."),
                )
              }
            >
              {tested === signature
                ? l("다시 시험 · CLI 사용량 발생", "Retest · uses CLI quota")
                : l("시험 질문 1회 · CLI 사용량 발생", "Test connection · uses CLI quota")}
            </button>
            {tested === signature && (
              <span className="ag-badge" data-tone="success">
                <CircleCheck />
                {l("시험 응답 확인", "Test response received")}
              </span>
            )}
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
            {l("초안 작성에 적용할 역할과 말투", "Role and style for drafts")}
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
              "역할, 승인 기준, 스킬 안내, 상태 기록은 이 앱의 전용 폴더에 보관합니다. 역할은 초안 작성에만 적용됩니다. 새 세션에는 검토한 메모, 승인 기준과 직접 연결한 기억만 전달됩니다.",
              "The app keeps role, approved guidelines, skill notes and state in a private folder. The role applies to drafts only. Sessions receive reviewed notes, approved guidelines and linked knowledge.",
            )}
          </small>
        </>
      )}
      {hub.state.orca && p && !isOrca && p.provider !== "orca" && (
        <details className="ag-connect">
          <summary>
            {l("Orca 봇으로 연결해 Slack에서 사용", "Use this profile with Orca and Slack")}
          </summary>
          <p>
            {l(
              "저장한 설정으로 Orca 봇 생성 카드를 요청할 수 있습니다. 기존 봇이 없다면 Orca에서 첫 봇을 만드세요. 사진은 프로필 폴더의 avatar.png를 선택합니다. Orca에서 생성과 Slack 연결을 승인한 후 출처 설정에서 새 봇을 선택해 이 프로필에 연결하세요. 프로필에서 Slack 질문 연결 안내를 검토하세요.",
              "Request an Orca bot creation card with saved settings. If needed, create your first bot in Orca. Choose avatar.png in the profile folder and approve the Slack connection there. Select that bot in Sources and switch this profile to it. Review Slack question tracking in Profile.",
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
        <button className="sf-solid" disabled={missing || !canSave}>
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
            <div className="ag-hook-line">
              <b>{providerName(target)}</b>
              <DeliveryStatus p={p} target={target} hub={hub} l={l} />
            </div>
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
          <RecordStatusBadge r={r} l={l} />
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
          {!r.usedAt && l(" · 적용 여부 미확인", " · Use not confirmed")}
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

export function Review({
  p,
  run,
  l,
  hub,
  record,
  profile,
}: Props & { record?: string | undefined; profile?: () => void }) {
  const focus = p.records.find(
    (r) => r.id === record && (p.provider !== "orca" || r.kind === "handoff"),
  );
  const [text, setText] = useState("");
  const history = p.records.filter(
    (r) =>
      (r.kind === "handoff" && !["queued"].includes(r.status)) ||
      ["dismissed", "revoked"].includes(r.status),
  );
  const group = (title: string, records: Recall[]) => {
    const items = records.filter((r) => r.id !== focus?.id);
    return (
      items.length > 0 && (
        <section>
          <h3>
            {title} · {items.length}
          </h3>
          {items.map((r) => (
            <RecordCard key={r.id} r={r} p={p} run={run} l={l} />
          ))}
        </section>
      )
    );
  };
  return (
    <div className="ag-content">
      <div className="ag-heading">
        <Avatar icon={p.icon} picture={p.picture} emoji={p.emoji} />
        <div>
          <small>
            {p.project && p.project + " · "}
            {providerName(p.provider)}
          </small>
          <h2>{p.name}</h2>
        </div>
      </div>
      {focus && (
        <section>
          <h3>{l("선택한 기록", "Selected record")}</h3>
          <RecordCard key={focus.id} r={focus} p={p} l={l} run={run} />
        </section>
      )}
      {p.provider === "orca" ? (
        <div className="ag-call">
          <Status p={p} l={l} />
          <SlackTracking p={p} l={l} />
          {l(
            "기존 봇의 인터뷰는 내 차례의 나중에 검토에서 보세요. 답변은 원래 대화에서 합니다. 남은 일은 업무 상세의 더보기에서 메모로 남길 수 있습니다.",
            "The bot manages interviews and guidelines. Open Your turn and reply in the original conversation. Open More actions on a task to prepare a note for later.",
          )}
        </div>
      ) : (
        <>
          <h3>{l("다음에도 이 기준을 쓸까요?", "Use this next time?")}</h3>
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
          {!!p.pins?.length && (
            <section>
              <h3>{l("이 프로젝트에 연결한 기억", "Knowledge linked to this project")}</h3>
              {p.pins.map((note) => (
                <article className="ag-record" key={note.id}>
                  <strong>
                    {!note.current
                      ? l("전달 멈춤 · 기억에서 다시 확인하세요", "Paused · review in Memory")
                      : note.used
                        ? l("실제 사용 확인", "Use confirmed")
                        : note.offered
                          ? l("세션 시작 훅에 전달", "Sent to a session hook")
                          : l("초안과 연결된 새 세션에 적용", "For drafts and connected sessions")}
                  </strong>
                  {note.text && <p>{note.text}</p>}
                  <div className="ag-actions">
                    {note.current && note.offered && !note.used && (
                      <button
                        className="sf-soft"
                        onClick={() => void run({ op: "usedNote", id: p.id, note: note.id })}
                      >
                        {l("실제로 사용했어요", "Confirm use")}
                      </button>
                    )}
                    {note.current && (
                      <button
                        onClick={() => void run({ op: "pauseNote", id: p.id, note: note.id })}
                      >
                        {l("맞지 않음 · 다시 검토", "Needs revision · pause")}
                      </button>
                    )}
                    <button onClick={() => void run({ op: "unpin", id: p.id, note: note.id })}>
                      {l("연결 해제", "Unlink")}
                    </button>
                  </div>
                </article>
              ))}
            </section>
          )}
        </>
      )}
      {group(
        l("인계 대기", "Waiting for handoff"),
        p.records.filter((r) => r.status === "queued"),
      )}
      {p.project ? (
        <Delivery {...{ p, run, l, hub }} />
      ) : (
        <section className="ag-call ag-project">
          <div>
            <h3>{l("새 세션에 자동 전달", "Automatic context")}</h3>
            <p>
              {l(
                "프로젝트 폴더를 선택하면 그 폴더에서 시작하는 세션에 인계를 전달할 수 있습니다.",
                "Choose a project folder to deliver handoffs to new sessions started there.",
              )}
            </p>
          </div>
          {profile && (
            <button type="button" className="sf-soft" onClick={profile}>
              <FolderOpen />
              {l("프로필 열기", "Open profile")}
            </button>
          )}
        </section>
      )}
      {group(l("이전 기록", "History"), history)}
    </div>
  );
}

function Handoff({
  p,
  l,
  hub,
  run,
  start,
  jump,
}: Props & { start: StartAgent; jump: (t: AgentTab) => void }) {
  const external = p.provider === "orca";
  const [target, setTarget] = useState<Target | undefined>(start.recipient);
  const [input, setInput] = useState("");
  const [candidate, setCandidate] = useState("");
  const [saved, setSaved] = useState(false);
  const [queued, setQueued] = useState(false);
  const [previous, undo] = useState<string>();
  const connection = forProfile(useOrca().identity, p);
  const canSend = !external || connection.status === "connected";
  const enabled =
    !!target && !hub.error && p.enabled.includes(target) && hub.state.hooks.includes(target);
  const name = target ? providerName(target) : l("AI", "AI");
  const oversized = new TextEncoder().encode(input.trim()).length > 5400;
  const deliver = (copyNow: boolean) =>
    run(
      {
        op: "record",
        id: p.id,
        kind: "handoff",
        target,
        text: input,
        source: start.source ?? "",
        copyNow,
      },
      () => jump("review"),
      copyNow
        ? l(
            "복사했습니다. 원하는 대화에 직접 붙여 넣으세요.",
            "Copied. Paste the note into the conversation you choose.",
          )
        : l("다음 세션의 메모로 저장했습니다.", "Saved to the next-session queue."),
    );
  const draft = () =>
    run({ op: "ask", id: p.id, mode: "handoff", input }, (r) => {
      if (r.queued) setQueued(true);
      if (!r.text) return;
      undo(input);
      setInput(r.text);
      setCandidate(external ? "" : (r.candidate ?? ""));
      setSaved(false);
    });
  return (
    <div className="ag-content">
      <div className="ag-heading">
        <Avatar icon={p.icon} picture={p.picture} emoji={p.emoji} />
        <div>
          <small>
            {p.name} · {p.project || l("폴더 미연결", "No project linked")}
          </small>
          <h2>{l("다음 세션에 메모 남기기", "Note for the next session")}</h2>
        </div>
      </div>
      <div className="ag-choices">
        <b>{l("다음에 사용할 AI", "Next AI")}</b>
        {targets.map((t) => (
          <button key={t} aria-pressed={target === t} onClick={() => setTarget(t)}>
            {providerName(t)}
          </button>
        ))}
      </div>
      <p>
        {!target
          ? l("업무를 이어갈 AI를 선택하세요.", "Choose the AI for your next session.")
          : enabled
            ? l(
                p.project +
                  " 폴더에서 다음 " +
                  name +
                  " 세션을 시작하면 승인한 훅이 한 번 전달합니다. 지금 새 작업을 시작하지 않습니다.",
                "The approved hook shares this once when you next start " +
                  name +
                  " in " +
                  p.project +
                  ". No session starts now.",
              )
            : l(
                "자동 전달이 꺼져 있습니다. 메모를 복사해 " + name + "에 직접 붙여 넣으세요.",
                "Automatic delivery is off. Copy your note and paste it into " + name + ".",
              )}
      </p>
      {start.input && (
        <section className="ag-reference">
          <div className="ag-row">
            <strong>{l("업무에서 가져온 내용", "From this task")}</strong>
            <small>{l("읽기 전용 · 전송 안 됨", "Read only · never sent automatically")}</small>
          </div>
          <p tabIndex={0}>{start.input}</p>
          <button
            className="sf-soft"
            type="button"
            disabled={input.includes(start.input) || input.length + start.input.length + 2 > 12000}
            onClick={() => setInput([input, start.input].filter(Boolean).join("\n\n"))}
          >
            <Plus />
            {l("메모에 원문 추가", "Add source to note")}
          </button>
        </section>
      )}
      {start.trimmed && (
        <small>
          {l("긴 기록의 앞부분만 표시합니다.", "Only the start of this long record is shown.")}
        </small>
      )}
      <label>
        {l("전달할 메모", "Note to share")}
        <textarea
          aria-label={l("인계 메모", "Handoff note")}
          placeholder={l(
            "확인한 내용과 다음에 할 일을 적어 주세요. 이 칸의 내용만 전달됩니다.",
            "Summarize the findings and next steps. Only this field is handed off.",
          )}
          rows={5}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={12000}
        />
      </label>
      {oversized && (
        <small className="sf-danger">
          {l("메모를 5,400바이트 이내로 줄이세요.", "Shorten the note to 5,400 bytes or less.")}
        </small>
      )}
      <div className="ag-actions">
        <button
          className="sf-solid"
          disabled={!target || !input.trim() || oversized}
          onClick={() => void deliver(!enabled)}
        >
          {enabled
            ? l("다음 " + name + " 세션에 전달", "Share with the next " + name + " session")
            : l("메모 복사", "Copy note")}
        </button>
        {enabled && (
          <button
            className="sf-soft"
            disabled={!input.trim() || oversized}
            onClick={() => void deliver(true)}
          >
            {l("대신 복사", "Copy instead")}
          </button>
        )}
      </div>
      <small>
        {l(
          "복사하거나 전달 대기 중인 메모는 이 업무에 저장됩니다.",
          "Copied and queued notes appear in this task’s handoff history.",
        )}
      </small>
      <details className="ag-advanced">
        <summary>
          {l(
            "선택 사항 · " + p.name + "에게 메모 정리 요청",
            "Optional · ask " + p.name + " to refine the note",
          )}
        </summary>
        {external ? (
          <>
            <Status p={p} l={l} />
            <p>
              {l(
                "확인 후 기존 봇의 홈 대화에 보냅니다. 봇은 기존 권한으로 동작할 수 있습니다.",
                "Confirm before sending to the existing home chat. The bot can act with its permissions.",
              )}
            </p>
          </>
        ) : (
          <p>
            {l(
              "이 내용과 아래 역할, 승인한 기준을 로그인한 CLI에 보냅니다. 사용량이 발생할 수 있습니다.",
              "Sends this text, role and approved guidance to your signed-in CLI. Usage charges may apply.",
            )}
          </p>
        )}
        <p>{p.purpose}</p>
        {rulesOf(p).map((r) => (
          <p key={r.id}>{r.text}</p>
        ))}
        {p.pins
          ?.filter((pin) => pin.current)
          .map((pin) => (
            <p key={pin.id}>{pin.text}</p>
          ))}
        <button
          type="button"
          className="sf-soft"
          disabled={!input.trim() || !canSend || queued}
          onClick={() => void draft()}
        >
          {l(
            providerName(p.provider) + "에 초안 요청",
            "Request draft from " + providerName(p.provider),
          )}
        </button>
        {previous && (
          <button
            onClick={() => {
              setInput(previous);
              undo(undefined);
              setCandidate("");
            }}
          >
            {l("이전 메모로 복원", "Restore previous note")}
          </button>
        )}
        {queued && (
          <small>
            {l(
              "요청이 접수되었습니다. Orca에서 확인하세요.",
              "Request accepted. Check the reply in Orca.",
            )}
          </small>
        )}
      </details>
      {candidate && !external && (
        <div className="ag-compose">
          <h3>{l("다음에도 쓸 수 있는 기준", "Suggested guideline")}</h3>
          <small>
            {l(
              "후보로 추가한 뒤 승인해야 다음 요청에 쓰입니다.",
              "Only guidelines you add and approve are used in future requests.",
            )}
          </small>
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
              : l("검토 후보로 저장", "Save for review")}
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
  const orca = useOrca();
  const profiles = hub.state.profiles.map((p) => appearance(p, orca.identity));
  const initial = initialProfile(profiles, start);
  const [selected, setSelected] = useState(initial?.id ?? "");
  const [route, setRoute] = useState(start.setupRoute);
  const [justCreated, created] = useState(false);
  const [tab, setTab] = useState<AgentTab>(
    initial
      ? start.tab === "handoff" && !start.source
        ? "review"
        : (start.tab ?? "review")
      : "setup",
  );
  const [busy, wait] = useState(false);
  const [message, notice] = useState("");
  const [error, fail] = useState("");
  const gate = useRef(false);
  const p = profiles.find((a) => a.id === selected);
  const [chooseFirst, chooseExisting] = useState(!initial && profiles.length > 0 && !!start.source);
  const [carried, setCarry] = useState(start);
  const tabs: [AgentTab, string, typeof Send][] = [
    ["review", l("기준과 전달", "Rules & delivery"), CircleCheck],
    ["setup", l("프로필", "Profile"), Settings2],
  ];
  if (carried.source && carried.tab === "handoff")
    tabs.unshift(["handoff", l("세션 메모", "Session note"), Send]);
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
        if (cmd.op === "save" || cmd.op === "archive") orca.refresh();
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
    if (id && id === selected) return;
    const carry = chooseFirst || !selected;
    if (!carry) setCarry({});
    chooseExisting(false);
    setSelected(id);
    if (!id) setRoute(undefined);
    jump(!id ? "setup" : carry && carried.tab === "handoff" ? "handoff" : "review");
  }
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing && !busy && !document.querySelector("dialog[open]"))
        exit();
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
              <Avatar icon={a.icon} picture={a.picture} emoji={a.emoji} />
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
                available={hub.state.orca}
                l={l}
                choose={(choice) => {
                  if (choice === "board") exit();
                  else setRoute(choice);
                }}
              />
            </div>
          ) : ready && justCreated ? (
            <Ready
              title={ready.p.name}
              external={ready.p.provider === "orca"}
              profile={ready.p}
              l={l}
              start={exit}
              delivery={() => jump("review")}
            />
          ) : !ready || tab === "setup" ? (
            <Setup
              route={route}
              p={hub.state.profiles.find((profile) => profile.id === selected)}
              l={l}
              hub={hub}
              run={run}
              connect={connect}
              saved={(id) => {
                created(!p && !!id && carried.tab !== "handoff");
                if (!id) setRoute(undefined);
                setSelected(id);
                setTab(id ? (carried.tab === "handoff" ? "handoff" : "review") : "setup");
              }}
            />
          ) : tab === "review" ? (
            <Review {...ready} record={carried.record} profile={() => jump("setup")} />
          ) : (
            <Handoff {...ready} start={carried} jump={(key) => setTab(key)} />
          )}
        </fieldset>
      </div>
    </section>
  );
}
