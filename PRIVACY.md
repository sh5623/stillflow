# Local data and permissions

Stillflow reads the sources you enable. The Mac app uses local files, process metadata and the installed Orca CLI. It does not run a cloud sync service. The CLI and the AI tools you use have their own settings and policies.

- Claude Code session metadata and local process information identify active sessions.
- For Codex, the collector reads the session index and recent rollout files to infer task state. These files can contain private messages. Stillflow does not copy full transcripts into your library.
- The selected Orca profile provides task titles, assignments and questions. Opening a Slack link takes you to the original service.
- Choosing a notes folder allows access to Markdown files in that folder and supported subfolders. The collector does not edit these files.

Your manual tasks, notes, replies and interface preferences are stored in `~/Library/Application Support/Stillflow/Library.json`. Native source settings are stored in the `local.workbrain.stillflow` preferences domain. The library has no app-level encryption. Turning off a source stops new reads. Hiding personal tasks is a display choice. Removing the app alone does not remove saved data.

For issue reports, replace task names, usernames and folder paths with examples.

## 한국어

설정에서 선택한 출처만 읽습니다. Claude Code 세션 정보와 프로세스 상태, Codex 세션 목록과 최근 이벤트 파일, Orca CLI와 선택한 프로필의 업무 및 질문, 직접 선택한 폴더의 마크다운 문서를 사용합니다. 원본 파일에는 개인 대화가 포함될 수 있습니다. 앱은 대화 전문을 라이브러리에 복제하지 않습니다.

직접 입력한 일, 메모, 답변과 화면 설정은 위의 Library.json에 별도 암호화 없이 저장됩니다. 출처 설정은 macOS 사용자 환경설정에 저장합니다. 개인 공간 숨기기는 표시 설정이며, 앱을 삭제해도 저장한 기록은 남습니다. 공개 이슈에는 예시 데이터만 사용해 주세요.

## Coverage and local decisions · 0.11.0

Stillflow checks up to 48 recent Codex files from a two-day window and displays work updated within six hours. Counts outside that scope refer to files, not people or outstanding questions. If a previously seen wait cannot be verified, the collector can retain its session identifier in the in-memory feed cache until a later read resolves it or the feed resets. The menu bar shows a question mark for incomplete coverage. An uncertain item grants no navigation or execution rights.

Choosing **Later** for a returned Codex CLI turn stores its opaque key, end time, review state and requested time in the local library. A later turn cannot take its place. If the original is unavailable, the reminder remains without the original prompt, response, session title or project path. Dismiss it to remove it from the list. This does not send a message or a notification.

**Save on this Mac** writes the decision you enter and a reference to the reviewed item to a local project profile under Application Support. The profile contains the exact project path. No hook, AI review or Markdown folder is enabled by saving a local decision. Existing sharing or bot assignments cannot be changed through this shortcut. Copying a guideline changes the system clipboard.

## 확인 범위와 로컬 기준 · 0.11.0

Codex는 최근 이틀의 파일 중 최신 48개까지 확인하고, 6시간 안에 바뀐 기록을 표시합니다. 범위 밖의 수는 파일 수입니다. 이전 대기가 확인되지 않으면 다시 확인되거나 출처가 초기화될 때까지 세션 식별자를 메모리에 유지할 수 있습니다. 확인 범위가 제한되면 메뉴 막대에 물음표가 표시됩니다. 확인하지 못한 항목으로 다른 창을 열거나 실행하지 않습니다.

자동 추적한 Codex CLI 결과에서 **나중에**를 고르면 로컬 기록에 응답 식별값, 종료 시각, 검토 상태와 다시 볼 시각을 남깁니다. 원본을 찾을 수 없을 때도 원래 질문·답변·세션 제목·폴더 경로 없이 미룬 항목이 남습니다. 목록에서 정리해도 메시지나 알림은 보내지 않습니다.

**로컬 기준으로 저장**은 직접 적은 판단과 관련 업무의 식별값을 Application Support의 프로젝트 프로필에 보관합니다. 프로필에는 프로젝트 경로가 들어갑니다. 저장만으로 훅을 설치하거나 AI 검토와 Markdown 폴더를 켜지 않습니다. 기존 봇이나 자동 전달 설정은 이 경로로 바꿀 수 없습니다. 복사하면 시스템 클립보드가 바뀝니다.

## Following a Codex CLI turn

Opening a verified terminal from a structured Codex CLI question can temporarily follow that turn. The board keeps a session reference, an opaque turn key and the time you opened the window in memory. It does not capture the answer from the terminal. A matching end event brings the result back for review. Another turn or a newer question supersedes the previous visit. A missing or ambiguous source never authorizes opening a different terminal. Automatic visits expire within 24 hours while active, or on app exit, reload or turning off the setting. A result may leave the feed earlier. Manually tracked tasks and review actions you explicitly save retain the library behavior below.

**View work only** connects no knowledge folder on a fresh setup. Project guidelines live in agent profiles. The separate Markdown collection is optional. Connecting an existing folder starts read-only. Disconnecting a folder leaves its files, bot configuration and previously permitted project learning in place. To stop learning or session delivery, use **Rules & delivery**.

## Codex CLI 응답 추적

구조화된 질문에서 확인된 원래 터미널을 열면 해당 세션의 식별 정보, 응답을 구분하는 값, 창을 연 시각을 메모리에 임시로 둡니다. 터미널에서 입력한 답변을 가져오지 않습니다. 같은 응답이 끝났을 때 결과 확인에 표시합니다. 새 질문이나 다음 응답으로 넘어가면 이전 추적을 끝냅니다. 출처가 불분명할 때는 다른 창을 열지 않습니다. 임시 추적은 앱 실행 중 최대 24시간 유지되며 종료·다시 불러오기·설정 해제 시 사라집니다. 원본의 표시 기간에 따라 더 일찍 사라질 수 있습니다. 수동 추적과 직접 저장한 검토 상태는 아래의 기존 저장 방식을 따릅니다.

처음에 **업무만 보기**로 시작하면 지식 폴더를 연결하지 않습니다. 프로젝트 기준은 프로필에 보관하며 Markdown 폴더는 선택 사항입니다. 기존 폴더는 읽기 전용으로 연결합니다. 폴더 연결 해제는 원본 파일이나 봇 설정, 이미 허용한 프로젝트 학습을 바꾸지 않습니다. 학습과 세션 전달은 **기준과 전달**에서 각각 중지하세요.

## Result review and recovery · 0.10.0

The local library holds up to 500 review entries with opaque identifiers, states, times and optional links to repeated decisions. Recent Orca replies use a per-bot index of up to 100 receipts. The view covers the last 30 days and uses the currently available source records. The index contains the task number, receipt keys and time. It stores no reply text. Session delivery uses the latest 32 verified hook visits per profile, filtering to the last seven days by provider, time and a session digest. A targeted note expires for delivery after seven days. The saved note stays in history until removed.

An explicit file choice reads text in the current view. UTF-8 text is limited to 500 KB. The Mac app also extracts available text from PDFs of up to 5 MB and 100 pages, with the same text limit. Scanned images are not recognized. The comparison checks literal text only. The app does not store that file, save the excerpt in the library or submit it to AI. Only content you separately put into a note or proposal is saved through those actions.

When saving a changed library, the app tries to keep a local previous copy as `Library.previous.json`. A restore keeps the damaged original separately as `Library.damaged-*.json`. The browser preview uses local storage. Backups can include personal records and have the same privacy requirements as the original.

결과 확인과 다시 물은 판단의 연결은 식별자, 상태, 시각을 포함해 최근 500건까지 로컬 기록에 저장합니다. 봇별 최근 답변 목록은 업무 번호와 접수 키, 시각을 최대 100건 저장하고 최근 30일 이내의 원본 업무를 다시 조회합니다. 답변 본문은 이 목록에 저장하지 않습니다. 지정 세션 인계는 프로필별 최근 훅 기록 32개 중 7일 이내의 도구, 시각, 세션 지문을 대조합니다. 인계 예약은 7일 뒤 만료되며 저장한 메모는 삭제할 때까지 남습니다.

직접 선택한 파일의 텍스트를 현재 화면에서만 대조합니다. UTF-8 텍스트는 500KB까지, Mac에서 PDF는 5MB와 100쪽 이내에서 추출한 텍스트 500KB까지 지원합니다. 이미지 속 글자를 인식하지 않으며 문구의 포함 여부만 확인합니다. 선택한 파일이나 발췌문을 자동 저장하거나 AI에 보내지 않습니다. 사용자가 별도 메모나 제안에 넣은 문구는 해당 기능을 통해 저장됩니다.

변경된 수동 기록을 저장할 때 직전 정상 사본을 남기고, 복원할 때 손상된 원본을 위 경로에 별도 보존합니다. 브라우저에서는 로컬 저장소를 사용합니다. 사본에도 개인 기록이 들어갈 수 있으므로 원본과 같이 관리하세요.

## Notifications and background work

Stillflow checks enabled sources locally while running, including when its main window is hidden. The menu bar and Dock can display a count. Optional local notifications contain counts only. Neither question text nor identifiers are included. Disable background checking in Settings or quit with ⌘Q. Startup hooks that you installed and independent bots have their own lifecycles.

실행 중인 Stillflow는 창이 보이지 않을 때도 선택한 출처를 기기에서 확인합니다. 메뉴 막대와 Dock에서 대기 건수를 표시할 수 있습니다. 선택적으로 켜는 로컬 알림에는 질문과 식별자를 넣지 않습니다. 설정에서 창을 닫은 뒤의 확인을 끄거나 ⌘Q로 종료할 수 있습니다. 설치한 세션 시작 훅과 외부 봇의 실행 여부는 별도로 관리됩니다.

## Registered questions and optional interview matching

Stillflow uses registered bot items and native session states for Your turn. It does not scan routine bot replies to infer questions. The previous per-bot conversation check setting now only allows matching already numbered interviews. For a pending interview from the last 24 hours, the local Orca CLI can list recent conversations and compare the latest assistant reply of a limited set of candidates with a delivery receipt and the original numbered questions. Shared conversations may be included. No transcript or draft is saved to Memory. Changing bots requires enabling interview matching again.

봇이 등록한 업무와 각 도구의 세션 상태로 내 차례를 표시합니다. 일반 봇 대화에서 질문을 추정하지 않습니다. 기존 대화 확인 설정은 이제 번호가 있는 인터뷰의 Slack 원문을 연결할 때만 사용합니다. 최근 24시간 안에 대기 중인 인터뷰가 있을 때 로컬 Orca CLI에서 대화 목록을 확인하고, 전송 기록과 관련된 후보의 마지막 답변을 인터뷰 번호와 원문에 대조할 수 있습니다. 공유 대화가 포함될 수 있습니다. 대화 전문과 초안은 기억에 저장하지 않습니다. 봇을 바꾸면 인터뷰 연결을 다시 허용해야 합니다.

## Optional Slack question tracking

After you confirm, Stillflow adds a marked section to the selected Orca bot’s SOUL.md. It applies to that bot’s conversations and automations. A signed helper under <code>~/Library/Application Support/Stillflow/Slack/</code> records a question fingerprint, workspace, conversation, thread and message identifiers, and a reply identifier when reported. It stores no message bodies or Slack tokens. The bot identifies the owner and the answer. Stillflow validates the reported location and order without polling Slack. Opening the Slack app or browser passes the destination to that client. Neither opening nor marking a question sends a message.

Slack message coordinates and manual answer or undo marks expire after 24 hours. A separate local question digest and delivery status can remain after expiry to prevent repeat sends. They contain no Slack address, title or reply. Expired data is pruned on the next active check. Manual marks in macOS preferences contain an opaque question key and a timestamp. Disconnect tracking from the selected profile before removing the app to remove its helper, receipts and managed instructions. Other bot settings and Slack history stay in place.

승인하면 선택한 Orca 봇의 SOUL.md에 구분된 안내를 추가합니다. 해당 봇의 대화와 자동화에 적용됩니다. 로컬 도구는 위 경로에 질문의 지문과 Slack 워크스페이스, 대화, 스레드 및 메시지 식별자와 보고된 답변 식별자를 기록합니다. 본문과 Slack 토큰은 저장하지 않습니다. 누가 어떤 질문에 답했는지는 봇이 판단합니다. Stillflow는 Slack을 주기적으로 읽지 않고 보고받은 위치와 답변 순서를 확인합니다. 열기를 누르면 Slack 앱이나 브라우저에 위치를 전달합니다. 열기와 처리 표시는 메시지를 보내지 않습니다.

Slack 메시지 위치와 수동 처리·되돌리기 표시는 24시간 뒤 만료되며 다음 확인 시 정리합니다. 중복 전송 방지를 위해 별도의 질문 지문과 전송 상태는 만료 이후에도 로컬에 남을 수 있습니다. 이 정보에는 Slack 주소, 제목, 답변이 포함되지 않습니다. 수동 표시는 macOS 환경설정에 질문 지문과 시각만 저장합니다. 앱을 삭제하기 전에 연결된 프로필에서 질문 연결을 해제하면 로컬 도구와 연결 기록, 추가한 안내가 제거됩니다. 다른 봇 설정과 Slack 기록은 유지됩니다.

When interview access is enabled, the optional <code>state/interview-dm.json</code> delivery map supplies question IDs and their original numbers. Grouping leaves the queue untouched. A link lookup is separate from automatic checks. If you approve **Find Slack original**, Stillflow asks the connected bot in its home chat to compare the specific delivery with its existing post in your private Slack DM. The bot receives a conversation identifier and time or an interview delivery time. It can use its existing permissions and provider quota. The lookup excludes your draft and does not request a Slack post. For a registered question, it identifies the Orca item, event, version and asking chat. For a manually selected automation it identifies the run, chat and activity time.

인터뷰 접근을 허용하면 선택한 봇의 선택적 발송 기록에서 원래 번호와 질문 식별자를 읽습니다. 인터뷰 원본은 바꾸지 않습니다. **Slack 원문 찾기**를 승인하면 해당 대화 식별자와 시각 또는 인터뷰 발송 시각을 봇의 홈 대화에 전달해 기존 개인 DM의 원문 대조를 요청합니다. 봇이 이미 가진 권한과 모델 사용량을 이용합니다. 업무 질문은 업무 번호, 질문 ID, 버전과 질문 대화를, 직접 선택한 자동화는 실행 ID, 대화와 활동 시각을 사용합니다. 답변 초안은 포함하지 않으며 Slack 게시를 요청하지 않습니다.

## Recent automation results

Opening the recent results list requests local Orca automation definitions, up to 100 recent runs, bot chats and item records. The CLI can return data for other profiles. Only up to 12 eligible scheduled results from the selected bot are shown, with their text held in memory. Where interview access is enabled, delivery times help exclude interviews. No Slack history is fetched by opening the list. The list does not create tasks, notifications, or knowledge entries.

최근 자동화 목록을 열면 로컬 Orca CLI에서 자동화 설정, 최근 실행 최대 100개, 봇 대화와 업무 목록을 조회합니다. CLI 응답에 다른 프로필의 정보도 포함될 수 있습니다. 선택한 봇의 조건에 맞는 예약 결과를 최대 12건 표시하며 본문은 메모리에서만 사용합니다. 인터뷰 접근을 켠 경우 발송 시각으로 인터뷰와 겹치는 실행을 제외합니다. 목록을 여는 것만으로 Slack을 읽거나 업무, 알림, 지식을 만들지 않습니다.

For a report you answer, Stillflow keeps its original activity time and digests of the report and linked route alongside the receipt. It uses them to show the original result read-only after the bot replies, even when the conversation has moved on. The report body is fetched again from Orca.

자동화 보고에 답하면 접수 기록과 함께 기존 활동 시각, 보고와 원문 경로의 지문을 저장합니다. 대화가 이어진 뒤에도 해당 보고와 전송 기록을 읽기 전용으로 다시 확인하는 데 사용합니다. 보고 본문은 Orca에서 다시 가져옵니다.

## Bot results in the original Slack thread

For a verified original, the preview identifies the conversation receiving the answer and whether the bot is asked to report the outcome in Slack. The confirmed answer goes to the asking Orca chat. A digest of the chat, request and message authorizes a single report. From the same chat, the bot passes its summary over standard input to the signed helper. The helper verifies the calling chat with the local Orca CLI, reserves the post, and uses the bot’s Slack connection to send only the summary to the stored root thread. It records status locally with the expiring receipt. The helper stores no result text or Slack tokens. Orca and Slack may retain what they receive. Orca can independently mirror the owner’s reply under its existing chat settings.

원문 연결이 확인되면 검토 화면에 답변을 받을 대화와 봇의 결과 게시 위치가 표시됩니다. 답변은 질문을 올린 Orca 대화로 전달합니다. 대화와 요청, 원문에 묶인 지문으로 한 번의 결과 게시를 허용합니다. 해당 대화에서 봇이 요약을 표준 입력으로 전달하면 서명된 도구가 로컬 Orca CLI로 호출 대화를 확인하고 게시를 예약합니다. 봇의 Slack 연결로 저장된 원문 스레드에 요약만 전달합니다. 만료되는 연결 기록에 게시 상태를 남기며 요약 본문과 Slack 토큰은 도구에 저장하지 않습니다. Orca와 Slack에는 전달된 내용이 남을 수 있습니다. Orca가 기존 대화 설정에 따라 사용자의 답변을 별도로 자동 공유할 수 있습니다.

If the original DM is missing, a later thread report is off by default. Enabling it in the reply preview stores a timestamp and a digest of the asking chat, question and version locally for up to 24 hours. The helper checks the calling chat, question, version and private DM type. It relies on the connected bot to verify the recipient and identify the original message. The grant permits one report and excludes channels and group conversations. Linking a message alone never triggers a post.

DM 원문이 아직 없으면 나중에 결과를 남기는 기능은 기본적으로 꺼져 있습니다. 답변 검토 화면에서 허용하면 질문을 올린 대화와 질문 ID, 버전의 지문 및 시각을 이 Mac에 최대 24시간 보관합니다. 로컬 도구는 호출 대화, 질문, 버전과 개인 DM 여부를 검사합니다. DM 상대와 원문 메시지는 연결된 봇이 확인합니다. 이 권한은 한 번만 사용할 수 있고 채널이나 그룹 대화에 적용되지 않습니다. 원문을 연결하는 것만으로는 게시되지 않습니다.

## Reply handling

Stillflow displays question summaries, choices and available task details locally. An attached Markdown report is read on demand from the verified Orca item's managed attachment folder. Drafts are held in app memory. Confirming **Send via Orca** sends the previewed text through the Orca CLI to the original thread. The bot may also mirror it to Slack. The preview includes the first line identifying the item, question event and version or the selected run. Delivery goes only to the verified asking chat or the selected run’s dedicated chat. The bot may act on your reply and the thread may retain it. Stillflow keeps a receipt state under a digest to prevent duplicate sends. When direct delivery is ambiguous, Stillflow can open the exact Slack thread after rechecking its receipt and the active question. Copying a draft uses the system clipboard. Opening a thread does not post a message. Viewing external sessions does not save them into the Markdown collection.

질문 요약과 선택지, 업무 배경은 이 기기에서 표시합니다. 첨부 보고서는 요청할 때 검증한 Orca 업무의 Markdown 첨부 폴더에서 읽습니다. 초안은 앱 메모리에만 둡니다. **Orca로 보내기**를 확인하면 검토한 첫 줄(업무 번호·질문 ID·버전 또는 실행 ID)과 답변을 Orca CLI로 질문 대화 또는 직접 선택한 실행의 전용 대화에 보냅니다. 연결 설정에 따라 Slack에도 게시될 수 있습니다. 봇이 답변에 따라 업무를 수행할 수 있으며 대화에 기록이 남습니다. 중복 전송을 막기 위해 해시로 구분한 접수 상태를 남깁니다. 답변을 받을 대화가 불분명할 때는 질문과 발송 기록을 다시 대조하고 Slack 원문 스레드를 엽니다. 복사에는 시스템 클립보드를 사용합니다. 스레드를 여는 동작은 메시지를 보내지 않습니다. 세션을 보는 것만으로 지식 폴더에 저장되지는 않습니다.

## Session navigation

Stillflow checks session metadata, client type and process information, including terminal device, foreground group, parent and start time. For Codex CLI sessions it can match device and inode numbers of open files to a session. tmux and cmux can return local pane or surface metadata. Destination lookups are transient. Selecting a window may require macOS Automation permission. Stillflow does not inspect terminal screen text to navigate or inject keystrokes. Copy actions replace the system clipboard.

작업 창을 확인하기 위해 세션 정보, 실행 앱 종류와 프로세스의 터미널 번호·포그라운드 그룹·부모·시작 시각을 대조합니다. Codex CLI는 열려 있는 파일의 장치 번호와 inode를 세션 기록과 비교할 수 있습니다. tmux와 cmux는 분할 화면 정보를 조회할 수 있습니다. 창을 찾는 정보는 임시로만 사용합니다. 창 전환에 macOS 자동화 권한이 필요할 수 있습니다. 이동을 위해 터미널 화면을 읽거나 키 입력을 보내지 않습니다. 복사하면 시스템 클립보드 내용이 바뀝니다.

## Knowledge storage

The built-in collection is in `~/.stillflow/knowledge`. Notes are unencrypted Markdown. Existing folders, including the built-in location, open read-only until you grant access. The grant is tied to the selected path and directory identity. A bot assigned to all projects blocks these writes. Turning off writing keeps previously linked notes readable. That choice creates missing working folders and a hidden `.stillflow` directory for origin fingerprints, backups of prior versions and archived candidates. Keep this directory with your documents. Files in a shared, synced or version-controlled location may be visible to others. Keep read-only access if another tool treats inbox files as instructions. Only documents created by Stillflow can be edited in the app.

Project links store a revision fingerprint. Only the selected revision is supplied to the local project agent or enabled session hooks. Pausing or changing a note stops new delivery. Previously shared text may remain in the recipient’s history. A hook receipt does not prove the note was used.

내장 지식은 `~/.stillflow/knowledge`에 암호화하지 않은 Markdown으로 저장됩니다. 기존 폴더는 내장 경로에 있어도 읽기 전용으로 연결합니다. 허용한 경로와 실제 디렉터리가 일치할 때만 쓸 수 있습니다. 모든 프로젝트를 맡은 봇이 있으면 쓰기를 차단합니다. 쓰기를 꺼도 연결한 메모는 계속 읽을 수 있습니다. 쓰기를 허용하면 필요한 분류 폴더와 출처 지문·이전 버전·보관 후보를 위한 숨김 폴더 `.stillflow`를 만듭니다. 문서와 함께 보관하세요. 공유·동기화·버전 관리 폴더에서는 문서가 다른 사람에게 보일 수 있습니다. 다른 도구가 inbox를 명령으로 처리한다면 읽기 전용으로 두세요. 앱이 만든 문서만 편집할 수 있습니다.

프로젝트에는 연결한 버전의 지문을 저장합니다. 그 버전만 로컬 agent 초안과 허용한 세션 시작 훅에 제공합니다. 문서를 변경하거나 일시 중지하면 새 전달은 멈추지만 이미 받은 대화에 내용이 남을 수 있습니다. 훅에 전달된 기록과 실제 사용 확인은 별개입니다.

## Memory and Questions

When you enable these sources the app processes Markdown bodies, file names, wiki links, assignment reports, recorded interview fields and the project-to-area names in `tools/config.json` locally. It reads Markdown in the selected folder, directly in supported categories and recursively in `kit`. It skips hidden entries and symbolic links. In the current build a body over 1 MB or beyond the shared 10 MB budget can be omitted with a warning. Session previews can include sensitive text. Pending structured Codex questions and choices are held in memory until cleared or the session ends. The reader does not load embedded HTML, scripts or remote images. Stillflow does not copy these records into the manual task library. Do not share screenshots of real work.

## 기억과 질문

출처를 연결하면 문서 본문, 파일명, 위키 링크, 위임 보고, 인터뷰 기록과 `tools/config.json`의 프로젝트별 지도 이름을 이 기기에서 처리합니다. 선택한 폴더와 지원 분류의 바로 아래, `kit`의 하위 폴더에서 마크다운을 읽습니다. 숨긴 항목과 심볼릭 링크는 제외합니다. 본문 하나가 1MB를 넘거나 전체 10MB 한도를 초과하면 경고와 함께 본문이 생략될 수 있습니다. 화면에 민감한 정보가 보일 수 있습니다. 답변을 기다리는 Codex 질문과 선택지는 질문이 해소되거나 세션이 끝날 때까지 메모리에서 처리합니다. 문서 안의 HTML, 스크립트와 외부 이미지를 실행하거나 불러오지 않습니다. 이 기록을 수동 업무 보관 파일에 복사하지 않습니다. 실제 업무 화면은 공개하지 마세요.

## Optional project learning

Hiding a feed does not revoke project consent. To stop reviews and session delivery, disable them under **Rules & delivery**. Explicit model and effort settings apply to local reviews and drafts. With no overrides the isolated CLI chooses defaults. It uses the standard login location, which may differ from the active terminal. Orca controls existing bots and automation overrides.

Enabling this feature registers SessionStart and Stop in the selected CLI settings. The Stop helper checks the exact enrolled folder, source and owner. While the app runs, it receives the final assistant response through a local socket. It does not open a transcript. Results outside 24 characters to 8,500 UTF-8 bytes and some recognizable secrets are skipped. Filtering cannot catch every sensitive detail. After two quiet minutes or a manual review request, the selected review CLI may send this result, approved project guidance and up to eight earlier AI suggestions for deduplication to its provider. This may cross providers and use your quota. The previous suggestions are excluded from instructions. The review limit is one per session and three per project in a rolling 24 hours.

The app discards the result after processing. The profile may retain a proposal, its short supporting quote, a clarification question, local decisions and opaque usage receipts. These files are not additionally encrypted. Only approved rules are used in later work. Disabling learning stops new reviews and the connections added for learning. Independently enabled delivery and saved records remain. Unavailable tools, disabled hooks, unsupported events or quitting the app can leave a result unreviewed.

## 선택한 프로젝트의 학습

출처를 숨겨도 프로젝트별 학습과 전달은 유지됩니다. 중단하려면 **기준과 전달**에서 각각 끄세요. 지정한 모델과 effort는 로컬 검토와 초안에 사용합니다. 미지정 값은 격리된 CLI에서 결정합니다. 기본 로그인 경로를 사용하므로 현재 터미널의 계정과 다를 수 있습니다. 기존 봇과 자동화 설정은 Orca가 관리합니다.

동의하면 선택한 CLI에 SessionStart와 Stop 훅을 등록합니다. 도구, 담당자와 정확한 프로젝트 경로를 확인하고 앱 실행 중에만 마지막 응답을 로컬 소켓으로 받습니다. 대화 기록 파일을 열지 않습니다. 24자 미만, UTF-8 8,500바이트 초과, 일부 민감 정보 패턴을 제외합니다. 모든 민감 정보를 걸러낼 수는 없습니다. 2분간 새 결과가 없거나 사용자가 바로 검토를 요청하면 선택한 검토 CLI가 마지막 결과, 승인한 기준, 중복 방지용 이전 AI 제안 최대 8건을 해당 제공자에게 보낼 수 있습니다. 작업 도구와 검토 제공자가 다를 수 있습니다. 24시간 동안 세션당 1회, 프로젝트당 최대 3회의 사용량이 발생할 수 있습니다.

검토 후 결과 원문은 폐기합니다. 프로필에는 후보, 짧은 근거, 확인 질문, 사용자 결정과 중복 방지용 식별 기록이 추가 암호화 없이 남을 수 있습니다. 이전 AI 제안은 반복 방지 용도로만 쓰며 승인한 기준만 다음 업무에 적용합니다. 학습을 끄면 학습용 연결을 중지하고 따로 연결했던 전달 설정과 기록을 유지합니다. 앱 종료, 미지원 이벤트, 훅 또는 도구 문제로 일부 검토가 생략될 수 있습니다.

## Optional agents and delivery

The app stores profile settings, drafts you queue, proposals you save, approved rules and delivery receipts locally under `~/Library/Application Support/Stillflow/Agents/`. These files have no app-level encryption. Archived profiles stay on disk. The journal under `state/` is authoritative. Edit the profile in the app. If a generated document has been edited manually, the app saves a copy before regenerating it. The local manager does not keep a full chat log.

Requests you initiate send the reviewed input, role, built-in instructions and approved project guidelines to your selected CLI. The provider's privacy and billing terms apply. A connected Orca bot receives your confirmed prompt and optional role in its existing home chat. It may have external tools, its own history and permission to act. Orca manages the bot’s Slack connection. Stillflow requests no Slack credentials.

Optional delivery installs a helper in Application Support and a SessionStart entry in Claude Code settings or Codex hooks. The app asks first, shows the path and backs up the previous settings beside the file. The helper runs even when the board is closed. It matches the selected root and provider, supplies approved context and records a receipt. Disconnect each provider before uninstalling. Previously delivered text may remain in the recipient’s session. Keep sensitive information out of handoffs, profiles and screenshots.

## 선택 기능의 데이터 처리

프로필, 대기 중인 인계, 저장한 제안과 기준, 전달 이력은 이 Mac의 위 경로에 추가 암호화 없이 저장합니다. 보관한 프로필도 디스크에 남습니다. 설정과 기준은 앱에서 수정하세요. 생성한 보기 파일을 직접 편집한 경우 갱신 전에 사본을 남깁니다. 로컬 담당자는 대화 전문을 별도로 저장하지 않습니다.

사용자가 요청하면 입력 내용과 역할, 기본 검토 원칙, 승인한 프로젝트 기준을 선택한 CLI로 전달합니다. 해당 서비스의 개인정보 처리 및 사용료 정책이 적용됩니다. 기존 Orca 봇은 확인한 요청과 선택한 추가 역할을 홈 대화에서 받습니다. 봇의 권한에 따라 작업이 실행되거나 기록이 남을 수 있습니다. 봇의 Slack 연결은 Orca가 관리하며 Stillflow는 Slack 인증 정보를 요청하지 않습니다.

자동 전달은 설정 경로를 보여주고 사용자 확인 후 세션 시작 훅을 등록합니다. 설정 파일 옆에 직전 사본을 만듭니다. 앱을 닫아도 훅은 작동하며 선택한 폴더와 도구가 일치하면 승인한 내용만 전달합니다. 앱을 삭제하기 전 각 연결을 해제하세요. 이미 제공한 문구는 상대 세션에 남을 수 있습니다.

The optional photo picker stores a re-encoded image inside the local profile. After you connect an Orca profile, Stillflow can display its name and image from memory. A default profile follows updates. Custom aliases stay local. Saving a one-time copy is explicit. Opening an original question requests navigation only. Copying a draft places its contents on the system clipboard. No picture is sent to an AI or uploaded to Slack. Creating an Orca bot through a connected chat requires a separate confirmation and shares the name, role and requested AI settings only. Orca requests use its local command-line interface and may be visible to other processes on your Mac.

선택한 사진은 변환 후 로컬 프로필에 저장합니다. 연결한 Orca 봇의 이름과 사진은 메모리에서 표시합니다. 기본 프로필은 변경을 따라가며 직접 설정한 별칭은 유지됩니다. 복사본 저장은 직접 선택합니다. 사진은 AI나 Slack에 보내지 않습니다. 원문 열기는 대화로 이동만 하며 초안 복사를 누르면 시스템 클립보드에 내용이 복사됩니다. 생성 카드를 요청할 때는 확인 후 이름, 역할과 AI 설정만 기존 Orca 대화로 전달합니다. Orca 요청은 로컬 CLI를 거치며 이 기기의 다른 프로세스에 보일 수 있습니다.
