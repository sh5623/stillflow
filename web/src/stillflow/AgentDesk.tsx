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
  RefreshCw,
  Send,
  Settings2,
  Sprout,
  Sun,
  X,
} from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { RepeatCounts } from "./results";
import { botLabel, type Localize } from "./Forms";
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
import { ReviewerOptions, useReviewer, reviewLabel } from "./ReviewerOptions";
import {
  managerLabel,
  ManagerPresence,
  useOrca,
  forProfile,
  appearance,
  Status,
} from "./OrcaStatus";
import { DeliveryStatus, RecordStatusBadge } from "./DeliveryStatus";
import { receipt, registered } from "./ProjectStep";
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
  pickProfile: (id: string) => void;
};

function botNames(bots: NonNullable<Hub["state"]["bots"]>) {
  return {
    profiles: bots.map((b) => b.key),
    botNames: Object.fromEntries(bots.map((b) => [b.key, b.name])),
  };
}
// A source feed is independent of project ownership. Match only opaque
// manager keys, never the selected feed, display names or list order.
function BotChooser({
  hub,
  l,
  run,
  pickProfile,
  choose,
  local,
}: ConfigProps & {
  choose: (key: string) => void;
  local: () => void;
}) {
  const bots = hub.state.bots ?? [];
  const linked = hub.state.profiles.filter((p) => p.provider === "orca");
  const unused = bots.filter((b) => !linked.some((p) => p.managerKey === b.key));
  const labels = botNames(bots);
  const groups = new Map<string, Profile[]>();
  for (const p of linked) {
    const key = p.managerKey || p.id;
    const existing = groups.get(key) ?? [];
    existing.push(p);
    groups.set(key, existing);
  }
  return (
    <div className="ag-content ag-bot-chooser">
      <div className="ag-row">
        <h2>{l("연결할 Orca 봇", "Connect an Orca bot")}</h2>
        <button type="button" className="sf-soft" onClick={() => void run({ op: "state" })}>
          <RefreshCw />
          {l("목록 새로고침", "Refresh bots")}
        </button>
      </div>
      {unused.length ? (
        <section>
          <h3>{l("새로 연결할 봇", "Available bots")}</h3>
          {unused.map((b) => (
            <button
              type="button"
              className="sf-soft ag-add-bot"
              key={b.key}
              onClick={() => choose(b.key)}
            >
              <Bot />
              <b>{botLabel(labels, b.key, l)}</b>
              <ArrowRight />
            </button>
          ))}
        </section>
      ) : (
        <div className="ag-call ag-project">
          <div>
            <strong>{l("새로 연결할 봇이 없어요.", "No unlinked bots found.")}</strong>
            <p>
              {l(
                "Orca에서 새 봇을 만든 뒤 목록을 새로고침하세요.",
                "Create a bot in Orca, then refresh this list.",
              )}
            </p>
          </div>
          <button type="button" className="sf-soft" onClick={local}>
            <Plus />
            {l("새 로컬 agent 만들기", "Create a local agent")}
          </button>
        </div>
      )}
      {!!linked.length && (
        <section>
          <h3>{l("이미 연결한 봇", "Already connected")}</h3>
          {Array.from(groups, ([id, profiles]) => {
            const key = profiles[0]!.managerKey;
            const found = key && bots.some((b) => b.key === key);
            const label = found ? botLabel(labels, key, l) : profiles[0]!.name;
            return (
              <div key={id} className="ag-linked-bot">
                <div className="ag-row">
                  <b>
                    {label}
                    {!found && l(" · 연결 확인 필요", " · Check connection")}
                  </b>
                  {found && (
                    <button type="button" onClick={() => choose(key)}>
                      <Plus />
                      {l("다른 프로젝트에 추가", "Add to another project")}
                    </button>
                  )}
                </div>
                {profiles.map((p) => (
                  <div className="ag-row" key={p.id}>
                    <span>
                      {!p.followOrca && p.name !== label && p.name + " · "}
                      {p.project || l("모든 프로젝트", "All projects")}
                    </span>
                    <button type="button" className="sf-soft" onClick={() => pickProfile(p.id)}>
                      {l("프로필 열기", "Open profile")}
                    </button>
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      )}
      <button type="button" className="ag-back" onClick={() => pickProfile("")}>
        ← {l("방식 다시 선택", "Change setup")}
      </button>
    </div>
  );
}
function Setup(props: ConfigProps) {
  const { p, hub, route } = props;
  const [provider, setProvider] = useState<Provider>(
    p?.provider ?? (route === "existing" ? "orca" : (hub.state.installed[0] ?? "claude")),
  );
  const bots = hub.state.bots ?? [];
  const [managerKey, selectManager] = useState(p?.provider === "orca" ? (p.managerKey ?? "") : "");
  const reviewer = useReviewer(provider, p);
  if (!p && provider === "orca" && !bots.some((b) => b.key === managerKey)) {
    return (
      <BotChooser
        {...props}
        choose={selectManager}
        local={() => setProvider(hub.state.installed[0] ?? "claude")}
      />
    );
  }
  const content = (
    <ProfileEditor {...props} {...{ provider, setProvider, managerKey, selectManager, reviewer }} />
  );
  return hub.state.bots?.length ? (
    <ManagerPresence managerKey={provider === "orca" ? managerKey : ""}>{content}</ManagerPresence>
  ) : (
    content
  );
}
function ProfileEditor({
  p,
  run,
  l,
  hub,
  connect,
  saved,
  provider,
  setProvider,
  managerKey,
  selectManager,
  reviewer,
}: ConfigProps & {
  provider: Provider;
  setProvider: (p: Provider) => void;
  managerKey: string;
  selectManager: (id: string) => void;
  reviewer: ReturnType<typeof useReviewer>;
}) {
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
  const [template, setTemplate] = useState(p?.template ?? (templates[0][0] as string));
  const [purpose, setPurpose] = useState(p?.purpose ?? templates[0][2]);
  const [supplement, addRole] = useState(p?.provider === "orca" && !!p.purpose);
  const [token, choose] = useState("");
  const [project, assign] = useState(p?.project ?? "");
  const { model, effort } = reviewer.options;
  const [models, setModels] = useState<NonNullable<Response["models"]>>([]);
  const { identity, refresh } = useOrca();
  const [requested, requestSent] = useState(false);
  const connection = forProfile(identity, p);
  const labels = botNames(hub.state.bots ?? []);
  const savedBot = p?.provider === "orca" && p.managerKey === managerKey;
  const [follow, setFollow] = useState(p?.provider === "orca" ? (p.followOrca ?? true) : true);
  const [tested, testedWith] = useState("");
  const signature = JSON.stringify([provider, model.trim(), effort]);
  const isOrca = provider === "orca";
  const syncing = isOrca && follow;
  const live = syncing && !!managerKey && connection.status === "connected" && !!connection.name;
  const displayName = (live ? connection.name : name) || "agent";
  const globalOwner = hub.state.profiles.find(
    (profile) => profile.provider === "orca" && !profile.project && profile.id !== p?.id,
  );
  const reuse =
    !p &&
    hub.state.profiles.some(
      (profile) => profile.provider === "orca" && profile.managerKey === managerKey,
    );
  const needsProject = !isOrca || !!globalOwner || reuse;
  const canSave = isOrca
    ? hub.state.orca && labels.profiles.includes(managerKey) && identity.status === "connected"
    : !!name.trim();
  const missing = !p?.project && !token && needsProject;
  return (
    <form
      className="ag-content ag-setup"
      onSubmit={(e) => {
        e.preventDefault();
        if (missing || !canSave) return;
        void run(
          {
            op: "save",
            id: p?.id ?? "",
            provider,
            ...(isOrca ? { managerKey } : {}),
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
          {p ? (
            <label>
              {l("담당 봇", "Assigned bot")}
              <select value={managerKey} onChange={(e) => selectManager(e.target.value)}>
                <option value="">{l("봇 선택", "Select a bot")}</option>
                {hub.state.bots?.map((b) => (
                  <option key={b.key} value={b.key}>
                    {botLabel(labels, b.key, l)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="ag-row">
              <strong>
                {l("담당 봇 · ", "Assigned bot · ")}
                {botLabel(labels, managerKey, l)}
              </strong>
              <button type="button" className="sf-soft" onClick={() => selectManager("")}>
                {l("다른 봇 선택", "Choose another bot")}
              </button>
            </div>
          )}
          {managerKey && (
            <Status
              p={p}
              l={l}
              onLink={
                savedBot && !requested
                  ? () =>
                      void run({ op: "slack", id: p.id }, () => {
                        requestSent(true);
                        refresh();
                      })
                  : undefined
              }
            />
          )}
          {managerKey && savedBot && <SlackTracking p={p} l={l} />}
          {requested &&
            savedBot &&
            connection.status === "connected" &&
            connection.slack === false && (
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
      <label>
        {l("담당 프로젝트", "Project")}
        {needsProject && !p?.project && l(" · 필수", " · Required")}
      </label>
      {p?.project ? (
        <p>{project}</p>
      ) : (
        <button
          type="button"
          className="sf-soft"
          onClick={() =>
            void run({ op: "choose", assignment: true, id: p?.id ?? "" }, (r) => {
              choose(r.token!);
              assign(r.project!);
            })
          }
        >
          <FolderOpen />
          {project ||
            (!needsProject
              ? l(
                  "폴더 없이 기존 봇 사용 · 폴더 선택은 선택 사항",
                  "Use existing bot · folder optional",
                )
              : l("프로젝트 폴더 선택", "Choose project folder"))}
        </button>
      )}
      <small>
        {!isOrca && globalOwner
          ? l(
              "모든 프로젝트를 맡는 봇이 있어 이 로컬 프로필의 자동 학습과 세션 전달은 꺼져 있습니다.",
              "A bot covers all projects, so automatic learning and session delivery are off for this local profile.",
            )
          : p?.project
            ? l("기존 프로젝트의 담당자 설정을 수정합니다.", "Changes apply to this project only.")
            : isOrca && globalOwner
              ? l(
                  "이미 모든 프로젝트를 담당하는 봇이 있습니다. 이번 봇이 맡을 별도 폴더를 선택하세요.",
                  "A bot already covers all projects. Choose a separate folder for this bot.",
                )
              : isOrca && reuse
                ? l(
                    "이 봇을 추가로 연결할 다른 프로젝트 폴더를 선택하세요.",
                    "Choose another project folder for this bot.",
                  )
                : isOrca
                  ? l(
                      "폴더를 비우면 모든 프로젝트를 맡습니다. 특정 폴더만 맡기려면 선택하세요.",
                      "Leave blank for all projects or choose a folder to limit the bot’s scope.",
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
              "모델과 effort는 Orca에서 관리합니다. 예약 업무마다 별도 설정을 쓸 수 있습니다. 표시할 업무를 바꿔도 담당 봇은 유지됩니다.",
              "Orca controls the model and effort. Individual automations can override them. Changing visible activity keeps this assignment.",
            )}
          </p>
          {!hub.state.orca && (
            <button className="sf-soft" type="button" onClick={connect}>
              {l("연결 상태 확인", "Check connection")}
            </button>
          )}
          {connection.status === "mismatch" && (
            <p className="sf-danger">
              {l(
                "다른 담당 봇을 선택했습니다. 저장할 때 변경을 확인하세요.",
                "A different manager is selected. Confirm the change when saving.",
              )}
            </p>
          )}
          {!syncing && managerKey && connection.status === "connected" && (
            <button
              type="button"
              className="sf-soft"
              onClick={() =>
                void run(
                  { op: "importProfile", managerKey },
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
          <ReviewerOptions
            key={provider}
            {...reviewer}
            l={l}
            models={models}
            expanded={!!p?.model || !!p?.effort}
          >
            {hub.state.orca && (
              <button
                className="sf-soft"
                type="button"
                onClick={() =>
                  void run({ op: "models", provider }, (r) => setModels(r.models ?? []))
                }
              >
                {l("Orca에서 모델 목록 확인", "List models from Orca")}
              </button>
            )}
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
          </ReviewerOptions>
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
              "저장한 설정으로 Orca 봇 생성 카드를 요청할 수 있습니다. 기존 봇이 없다면 Orca에서 첫 봇을 만드세요. 사진은 프로필 폴더의 avatar.png를 선택합니다. Orca에서 생성과 Slack 연결을 승인한 후 프로필에서 새 담당 봇을 선택하세요. 프로필에서 Slack 질문 연결 안내를 검토하세요.",
              "Request an Orca bot creation card with saved settings. If needed, create your first bot in Orca. Choose avatar.png in the profile folder and approve the Slack connection there. Choose that bot in this profile. Review Slack question tracking in Profile.",
            )}
          </p>
          <label>
            {l("생성 카드를 요청할 봇", "Ask this bot for a creation card")}
            <select value={managerKey} onChange={(e) => selectManager(e.target.value)}>
              <option value="">{l("봇 선택", "Select a bot")}</option>
              {hub.state.bots?.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="sf-soft"
            disabled={!managerKey}
            onClick={() =>
              void run(
                { op: "offer", id: p.id, managerKey },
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
          "CLI의 /hooks에서 확인하고 신뢰할 때만 승인하세요. 인계 메모는 지정한 세션을 시작하거나 재개할 때 전달합니다.",
          "Review /hooks in the CLI and approve only if trusted. A targeted note is delivered on start or resume of the selected session.",
        )}
      </small>
    </div>
  );
}

function ProjectReview({ p, run, l, hub }: Props) {
  const [inputs, selectInputs] = useState<Target[]>(() =>
    hub.state.installed.filter((t) => t === p.provider),
  );
  const installed = hub.state.installed.includes(p.provider as Target);
  const cfg = p.learning;
  const label = providerName(p.provider);
  const status = cfg?.state;
  const notes: Record<string, string> = {
    ready: l(
      "새 세션을 시작하세요. 도구의 /hooks에서 최초 신뢰 확인이 필요할 수 있어요.",
      "Start a new session. Your CLI may need trust confirmation in /hooks.",
    ),
    disconnected: l("세션 훅 연결을 확인하세요.", "Check session hook registration."),
    reviewing: l(
      "결과와 기존 기준을 대조하고 있어요.",
      "Checking the result against existing rules.",
    ),
    none: l("최근 검토에서 새로 남길 기준이 없었어요.", "No new guideline in the last review."),
    duplicate: l(
      "이미 검토한 내용이라 다시 묻지 않았어요.",
      "Already reviewed. No duplicate suggestion.",
    ),
    proposed: pendingOf(p).length
      ? l("검토할 기준을 제안했어요.", "A proposal is ready for review.")
      : l("이전 제안을 검토했어요.", "You reviewed the previous suggestion."),
    auth: l(
      "검토 도구에서 로그인한 뒤 다시 연결하세요.",
      "Sign in with the reviewing tool, then reconnect.",
    ),
    failed: l(
      "검토를 마치지 못했어요. 이전 결과를 다시 전송하지 않습니다.",
      "Review did not finish. The previous result won’t be resent.",
    ),
  };
  return (
    <div className="ag-call sf-project-review">
      <div className="ag-row">
        <strong>{l("프로젝트 학습", "Project learning")}</strong>
        <small>
          {cfg && !p.botManaged
            ? label + " · " + l("최근 24시간 ", "Last 24h ") + cfg.today + "/3"
            : l("꺼짐", "Off")}
        </small>
      </div>
      <p>
        {p.botManaged
          ? l(
              "기존 봇이 담당하고 있어 별도 학습은 멈춰 있어요.",
              "Your bot owns this work. Local review is paused.",
            )
          : cfg
            ? cfg.queued
              ? l(
                  "새 결과를 받았습니다. 2분 동안 추가 결과가 없으면 검토합니다.",
                  "A result is ready. Review starts after two quiet minutes.",
                )
              : notes[status ?? "ready"]
            : l(
                "연결한 도구에서 이 폴더의 결과를 검토하고 다음 일에 쓸 기준만 제안합니다.",
                "Review results from this folder and suggest reusable rules.",
              )}
      </p>
      {!p.botManaged && (
        <small>
          {label} · {reviewLabel(p, l)}
        </small>
      )}
      {!cfg && !p.botManaged && (
        <>
          {p.sharingPaused && (
            <small>
              {l(
                "이전 자동 연결을 껐어요. 검토할 도구를 다시 선택하세요.",
                "Previous sharing is off. Choose which tools to review.",
              )}
            </small>
          )}
          {!installed ? (
            <small>
              {l("검토 도구가 설치되어 있지 않아요.", "The reviewer CLI is unavailable.")}
            </small>
          ) : (
            <div className="ag-choices">
              {hub.state.installed.map((tool) => (
                <button
                  key={tool}
                  type="button"
                  aria-pressed={inputs.includes(tool)}
                  onClick={() =>
                    selectInputs((prev) =>
                      prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool],
                    )
                  }
                >
                  {providerName(tool)} {l("결과", "results")}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {cfg && (
        <small>
          {cfg.tools.map(providerName).join(" · ")}
          {cfg.checked > 0 && " · " + new Date(cfg.checked * 1000).toLocaleString()}
        </small>
      )}
      {cfg && !p.botManaged && (
        <details>
          <summary>{l("새 제안이 없을 때", "Why there may be no suggestion")}</summary>
          <small>
            {l(
              "앱을 실행하고 이 프로젝트의 최상위 폴더에서 작업하세요. 세션별 1회, 프로젝트당 24시간에 3회까지 검토합니다. 24자 미만, UTF-8 8,500바이트 초과 또는 일부 민감 정보가 포함된 응답은 건너뜁니다. 검토 후에도 새 근거가 없으면 제안하지 않습니다.",
              "Keep Stillflow running and work at the project root. Reviews run once per session, up to three per project in 24 hours. Responses under 24 characters, over 8,500 UTF-8 bytes or matching certain sensitive patterns are skipped. A review needs new evidence to suggest a guideline.",
            )}
          </small>
        </details>
      )}
      <div className="ag-actions">
        {cfg?.queued && !p.botManaged && (
          <button className="sf-solid" onClick={() => void run({ op: "reviewNow", id: p.id })}>
            {l("지금 검토", "Review now")}
          </button>
        )}
        {(!p.botManaged || cfg) && (
          <button
            className="sf-soft"
            disabled={!cfg && (!installed || !inputs.length)}
            onClick={() =>
              void run(
                { op: "learning", id: p.id, enable: !cfg, inputs },
                undefined,
                cfg
                  ? l(
                      "학습을 껐어요. 이전에 연결한 세션과 기록은 유지됩니다.",
                      "Learning stopped. Earlier connections and records remain.",
                    )
                  : l("학습 연결을 설정했어요.", "Learning configured."),
              )
            }
          >
            {cfg ? l("자동 학습 끄기", "Stop learning") : l("학습 켜기", "Enable learning")}
          </button>
        )}
      </div>
    </div>
  );
}

function RecordCard({ r, p, l, run, hub }: Props & { r: Recall }) {
  const repeats = useContext(RepeatCounts)[r.id] ?? 0;
  const tools = registered(p, hub).map(providerName).join(" · ");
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
      {r.status === "rule" && repeats > 0 && (
        <small>
          {l(
            "최근 30일 · 같은 판단을 다시 물은 질문 " + repeats + "건",
            "Same decision requested again · " + repeats + " in 30 days",
          )}
        </small>
      )}
      {r.status === "candidate" && (r.evidence || r.replaces) && (
        <div className="sf-review-proof">
          {r.evidence && (
            <small>
              {r.sourceTool && providerName(r.sourceTool)} ·{" "}
              {l("결과에서 확인한 근거", "Evidence from the result")}
            </small>
          )}
          {r.evidence && <p>{r.evidence}</p>}
          {r.replaces && (
            <>
              <small>{l("기존 기준", "Current guideline")}</small>
              <p>{p.records.find((it) => it.id === r.replaces)?.text ?? l("변경됨", "Changed")}</p>
            </>
          )}
          <h4>{r.question ?? l("이 기준을 다음에도 적용할까요?", "Use this on future tasks?")}</h4>
        </div>
      )}
      {r.status === "rule" && r.evidence && (
        <details>
          <summary>{l("처음 제안한 근거", "Original evidence")}</summary>
          <p>{r.evidence}</p>
        </details>
      )}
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
      {r.status === "rule" && !p.botManaged && p.provider !== "orca" && (
        <div className="sf-rule-next">
          {!!r.sessions.length && <strong>{receipt(r, l)}</strong>}
          <small>
            {tools && r.sessions.length
              ? r.usedAt != null
                ? l("연결한 도구 · " + tools, "Connected tools · " + tools)
                : l(
                    "결과에 반영됐는지 확인한 뒤 ‘실제로 사용했어요’를 누르세요.",
                    "Check the result before you choose Confirm use.",
                  )
              : tools
                ? l(
                    p.project +
                      " 폴더에서 " +
                      tools +
                      " 새 세션을 여세요. 처음에는 /hooks에서 신뢰 확인이 필요할 수 있어요.",
                    "Start a new " +
                      tools +
                      " session in " +
                      p.project +
                      ". You may need to approve the hook in /hooks.",
                  )
                : l(
                    "아래 ‘새 세션에 자동 전달’에서 연결 상태를 확인하세요.",
                    "Check your connections under Automatic context below.",
                  )}
          </small>
        </div>
      )}
      {r.kind === "handoff" && !!r.sessions.length && (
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
                  l(
                    p.project +
                      " 기준으로 저장했어요. " +
                      (tools
                        ? "연결한 도구의 새 세션에서 확인하세요."
                        : "자동 전달 연결을 확인하세요."),
                    "Saved for " +
                      p.project +
                      ". " +
                      (tools
                        ? "Check it in a new connected session."
                        : "Check automatic delivery."),
                  ),
                )
              }
            >
              {r.replaces
                ? l("기준 변경 승인", "Approve revision")
                : l("프로젝트 기준으로 저장", "Save as guideline")}
            </button>
            <button className="sf-soft" onClick={() => void decide("skip")}>
              {r.replaces ? l("기존 기준 유지", "Keep existing") : l("이번만", "Just once")}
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
            {edit
              ? l("수정 취소", "Cancel")
              : r.status === "candidate" && r.question
                ? l("내 답변으로 수정", "Answer in my words")
                : l("수정", "Edit")}
          </button>
        )}
        {r.status === "rule" &&
          !edit &&
          (repeats > 0 || Date.now() / 1000 - (r.reviewedAt ?? r.created) >= 30 * 86400) && (
            <button onClick={() => void decide("keep")}>{l("계속 사용", "Keep using")}</button>
          )}
        {r.status === "rule" && (
          <button onClick={() => void decide("revoke")}>{l("기준 철회", "Revoke")}</button>
        )}
        {r.status === "bound" && (
          <small>
            {l(
              "지정한 세션 재개 시 한 번만 전달 · 7일 이내",
              "Once on resume of the selected session · within 7 days",
            )}{" "}
            · {r.recipient?.slice(0, 8)}
          </small>
        )}
        {["queued", "bound"].includes(r.status) && (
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
        {r.usedAt != null && ["rule", "offered", "copied"].includes(r.status) && (
          <button onClick={() => void decide("unconfirm")}>
            {l("사용 확인 취소", "Undo use confirmation")}
          </button>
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
  compose,
  profile,
}: Props & { record?: string | undefined; compose?: boolean | undefined; profile?: () => void }) {
  p = appearance(p, useOrca().identity);
  const [selectedRecord, selectRecord] = useState(record);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selectedRecord) top.current?.scrollIntoView?.({ block: "start" });
  }, [selectedRecord]);
  const focus = p.records.find(
    (r) =>
      r.id === selectedRecord && ((!p.botManaged && p.provider !== "orca") || r.kind === "handoff"),
  );
  const [text, setText] = useState("");
  const history = p.records.filter(
    (r) =>
      (r.kind === "handoff" && !["queued", "bound"].includes(r.status)) ||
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
            <RecordCard key={r.id} r={r} p={p} run={run} l={l} hub={hub} />
          ))}
        </section>
      )
    );
  };
  return (
    <div className="ag-content" ref={top}>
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
          <RecordCard key={focus.id} r={focus} p={p} l={l} run={run} hub={hub} />
        </section>
      )}
      {p.provider === "orca" ? (
        <div className="ag-call">
          <Status p={p} l={l} />
          <SlackTracking p={p} l={l} />
          {l(
            "기억과 인터뷰는 기존 봇이 관리합니다. Stillflow는 자동으로 같은 일을 다시 검토하지 않아요.",
            "Your bot manages interviews and guidelines. Reply to registered decisions in Your turn. Stillflow does not repeat your bot’s reviews.",
          )}
        </div>
      ) : (
        <>
          {!compose && <ProjectReview p={p} run={run} l={l} hub={hub} />}
          {!p.botManaged && (
            <>
              <h3>{l("프로젝트 기준 적기", "Write a project guideline")}</h3>
              <p>
                {l(
                  "여러 번 확인된 사실이나 직접 정한 기준만 남기세요. 이번 일의 승인이나 권한은 따로 관리합니다.",
                  "Keep verified facts and intentional preferences. Approvals and permissions do not carry over.",
                )}
              </p>
              {group(l("확인할 후보", "Review candidates"), pendingOf(p))}
              <div className="ag-compose">
                <textarea
                  placeholder={l(
                    "예) 같은 키로 주문을 재시도하면 기존 주문을 반환한다.",
                    "Return the existing order when a request repeats the same key.",
                  )}
                  aria-label={l("기준 제안", "Suggest a guideline")}
                  autoFocus={!!compose}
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
                      (result) => {
                        setText("");
                        selectRecord(result.reviewRecord);
                        top.current?.scrollIntoView?.({ block: "start" });
                      },
                      l(
                        "선택한 기록을 확인하세요. 승인한 기준만 전달됩니다.",
                        "Review the selected record. Only approved guidelines are shared.",
                      ),
                    )
                  }
                >
                  {l("기준 검토하기", "Review guideline")}
                </button>
              </div>
            </>
          )}
          {compose && <ProjectReview p={p} run={run} l={l} hub={hub} />}
          {!p.botManaged && group(l("프로젝트 기준", "Project guidelines"), rulesOf(p))}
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
        p.records.filter((r) => ["queued", "bound"].includes(r.status)),
      )}
      {p.provider === "orca" ? (
        <section className="ag-call ag-project">
          <div>
            <h3>{p.project || l("모든 프로젝트", "All projects")}</h3>
            <p>
              {l(
                "모델과 effort는 Orca가 관리합니다. 예약 업무에는 개별 설정이 적용될 수 있어요.",
                "Orca manages model and effort. Scheduled work can have its own settings.",
              )}
            </p>
          </div>
          {profile && (
            <button type="button" className="sf-soft" onClick={profile}>
              <Settings2 />
              {l("프로필 열기", "Open profile")}
            </button>
          )}
        </section>
      ) : (
        !p.botManaged && <Delivery {...{ p, run, l, hub }} />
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
  const [input, setInput] = useState(start.draft ?? "");
  const [recipient, setRecipient] = useState("");
  const [candidate, setCandidate] = useState("");
  const [saved, setSaved] = useState(false);
  const [queued, setQueued] = useState(false);
  const [previous, undo] = useState<string>();
  const connection = forProfile(useOrca().identity, p);
  const canSend = !external || connection.status === "connected";
  const enabled =
    !!target &&
    !p.botManaged &&
    !external &&
    !hub.error &&
    p.enabled.includes(target) &&
    hub.state.hooks.includes(target);
  const name = target ? providerName(target) : l("AI", "AI");
  const destinations = enabled
    ? (p.visits ?? []).filter(
        (v) =>
          v.provider === target &&
          start.sessionLabels?.[v.key] &&
          v.at >= Date.now() / 1000 - 604800,
      )
    : [];
  const selectedSession = destinations.find((v) => v.key === recipient);
  const nextStartup = enabled && recipient === "next-startup";
  const missingRecipient = !!recipient && !selectedSession && !nextStartup;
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
        ...(!copyNow && selectedSession ? { recipient: selectedSession.key } : {}),
        ...(!copyNow && nextStartup ? { nextStartup: true } : {}),
        copyNow,
      },
      () => jump("review"),
      copyNow
        ? l(
            "복사했습니다. 원하는 대화에 직접 붙여 넣으세요.",
            "Copied. Paste the note into the conversation you choose.",
          )
        : nextStartup
          ? l(
              "이 폴더의 다음 새 세션에 예약했어요.",
              "Queued for the next new session in this folder.",
            )
          : l("지정한 세션을 재개할 때 전달합니다.", "Queued for the selected session only."),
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
          <h2>{l("업무 인계", "Hand off this task")}</h2>
        </div>
      </div>
      <div className="ag-choices">
        <b>{l("다음에 사용할 AI", "Next AI")}</b>
        {targets.map((t) => (
          <button
            key={t}
            aria-pressed={target === t}
            onClick={() => {
              setTarget(t);
              setRecipient("");
            }}
          >
            {providerName(t)}
          </button>
        ))}
      </div>
      {(enabled || missingRecipient) && (
        <label>
          {l("받는 세션", "Receiving session")}
          <select value={recipient} onChange={(e) => setRecipient(e.target.value)}>
            {missingRecipient && (
              <option disabled value={recipient}>
                {l("연결이 바뀌었어요 · 다시 선택하세요", "Session unavailable · choose again")}
              </option>
            )}
            <option value="">
              {l("직접 복사 · 자동 전달 안 함", "Copy manually · no automatic delivery")}
            </option>
            {destinations.map((v) => (
              <option key={v.key} value={v.key}>
                {start.sessionLabels?.[v.key]} · {new Date(v.at * 1000).toLocaleString()} ·{" "}
                {v.key.slice(0, 8)}
              </option>
            ))}
            {enabled && (
              <option value="next-startup">
                {l("이 폴더의 다음 새 세션", "Next new session in this folder")}
              </option>
            )}
          </select>
        </label>
      )}
      <p>
        {!target
          ? l("업무를 이어갈 AI를 선택하세요.", "Choose the AI for your next session.")
          : enabled
            ? nextStartup
              ? l(
                  p.project +
                    "에서 다음에 새로 여는 " +
                    name +
                    " 세션이 메모를 받습니다. 다른 업무를 먼저 열면 그쪽에 전달될 수 있어요.",
                  "The next new " +
                    name +
                    " session in " +
                    p.project +
                    " receives the note, even if you start another task first.",
                )
              : selectedSession
                ? l(
                    "선택한 세션을 7일 이내에 이 폴더에서 재개할 때 한 번 전달합니다. 다른 새 세션에는 전달되지 않습니다.",
                    "Sent once when this session resumes in this folder within 7 days. Other sessions receive nothing.",
                  )
                : l(
                    "이 폴더의 시작 훅과 보드에서 모두 확인된 세션만 지정할 수 있어요. 지금은 직접 복사합니다.",
                    "Only sessions verified by this folder’s hook and board can be selected. Copy manually for now.",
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
          disabled={missingRecipient || !target || !input.trim() || oversized}
          onClick={() => void deliver(!selectedSession && !nextStartup)}
        >
          {nextStartup
            ? l("다음 새 " + name + " 세션에 예약", "Queue for the next new " + name + " session")
            : selectedSession
              ? l("이 " + name + " 세션에만 예약", "Queue for this " + name + " session")
              : l("메모 복사", "Copy note")}
        </button>
        {(selectedSession || nextStartup) && (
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
      {(external || !p.botManaged) && (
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
      )}
      {candidate && !external && !p.botManaged && (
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

function BoundManager({
  managerKey,
  children,
}: {
  managerKey: string | undefined;
  children: React.ReactNode;
}) {
  return managerKey ? (
    <ManagerPresence managerKey={managerKey}>{children}</ManagerPresence>
  ) : (
    children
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
  const profiles = hub.state.profiles.map((p) => managerLabel(p, hub.state, orca.identity));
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
                  {a.project
                    ? a.project + " · "
                    : a.provider === "orca"
                      ? l("모든 프로젝트 · ", "All projects · ")
                      : ""}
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
        <BoundManager managerKey={tab === "setup" && !justCreated ? undefined : p?.managerKey}>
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
                pickProfile={(id) => {
                  pick(id);
                  if (id) jump("setup");
                }}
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
              <Review
                {...ready}
                record={carried.record}
                compose={carried.compose}
                profile={() => jump("setup")}
              />
            ) : (
              <Handoff
                {...ready}
                start={{ ...carried, sessionLabels: start.sessionLabels ?? {} }}
                jump={(key) => setTab(key)}
              />
            )}
          </fieldset>
        </BoundManager>
      </div>
    </section>
  );
}
