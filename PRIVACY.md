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

## Notifications and background work

Stillflow checks enabled sources locally while running, including when its main window is hidden. The menu bar and Dock can display a count. Optional local notifications contain counts only. Neither question text nor identifiers are included. Disable background checking in Settings or quit with ⌘Q. Startup hooks that you installed and independent bots have their own lifecycles.

실행 중인 Stillflow는 창이 보이지 않을 때도 선택한 출처를 기기에서 확인합니다. 메뉴 막대와 Dock에서 대기 건수를 표시할 수 있습니다. 선택적으로 켜는 로컬 알림에는 질문과 식별자를 넣지 않습니다. 설정에서 창을 닫은 뒤의 확인을 끄거나 ⌘Q로 종료할 수 있습니다. 설치한 세션 시작 훅과 외부 봇의 실행 여부는 별도로 관리됩니다.

## Optional conversation checks

With explicit permission for a selected bot, Stillflow asks the local Orca CLI for the list of open conversations. The list includes titles and short previews. Stillflow examines only the latest assistant reply in recently active conversations, including shared threads. For longer replies the app reads the last entry to find a request beyond the preview. The detected question text stays in memory. No transcript or draft is added to the knowledge folder or manual task library. Changing bots requires enabling this option again. Detection never sends a message.

선택한 봇에 대해 직접 허용하면 로컬 Orca CLI에서 열린 대화 목록을 가져옵니다. 목록에는 제목과 짧은 미리보기가 포함됩니다. 공유 대화를 포함해 최근에 활동한 대화의 마지막 봇 답변만 판정하며, 긴 답변은 미리보기 뒤쪽의 질문을 찾기 위해 마지막 항목을 읽습니다. 감지한 질문 본문은 메모리에서만 처리합니다. 지식 폴더나 수동 업무 파일에 대화나 초안을 저장하지 않습니다. 봇을 바꾸면 다시 켜야 합니다. 감지만으로 답변을 전송하지 않습니다.

## Optional Slack question tracking

After you confirm, Stillflow adds a marked section to the selected Orca bot’s SOUL.md. It applies to that bot’s conversations and automations. A signed helper under <code>~/Library/Application Support/Stillflow/Slack/</code> records a question fingerprint, workspace, conversation, thread and message identifiers, and a reply identifier when reported. It stores no message bodies or Slack tokens. The bot identifies the owner and the answer. Stillflow validates the reported location and order without polling Slack. Opening the Slack app or browser passes the destination to that client. Neither opening nor marking a question sends a message.

Receipts and local answer or undo marks expire after 24 hours. Expired data is pruned on the next active check. Manual marks in macOS preferences contain an opaque question key and a timestamp. Disconnect tracking from the selected profile before removing the app to remove its helper, receipts and managed instructions. Other bot settings and Slack history stay in place.

승인하면 선택한 Orca 봇의 SOUL.md에 구분된 안내를 추가합니다. 해당 봇의 대화와 자동화에 적용됩니다. 로컬 도구는 위 경로에 질문의 지문과 Slack 워크스페이스, 대화, 스레드 및 메시지 식별자와 보고된 답변 식별자를 기록합니다. 본문과 Slack 토큰은 저장하지 않습니다. 누가 어떤 질문에 답했는지는 봇이 판단합니다. Stillflow는 Slack을 주기적으로 읽지 않고 보고받은 위치와 답변 순서를 확인합니다. 열기를 누르면 Slack 앱이나 브라우저에 위치를 전달합니다. 열기와 처리 표시는 메시지를 보내지 않습니다.

연결 기록과 수동 처리·되돌리기 표시는 24시간 뒤 만료되며 다음 확인 시 정리합니다. 수동 표시는 macOS 환경설정에 질문 지문과 시각만 저장합니다. 앱을 삭제하기 전에 연결된 프로필에서 질문 연결을 해제하면 로컬 도구와 연결 기록, 추가한 안내가 제거됩니다. 다른 봇 설정과 Slack 기록은 유지됩니다.

When interview access is enabled, the optional <code>state/interview-dm.json</code> delivery map supplies question IDs and their original numbers. Grouping leaves the queue untouched. A link lookup is separate from automatic checks. If you approve **Find Slack original**, Stillflow asks the connected bot in its home chat to compare the specific delivery with its existing post in your private Slack DM. The bot receives a conversation identifier and time or an interview delivery time. It can use its existing permissions and provider quota. The lookup excludes your draft and does not request a Slack post.

인터뷰 접근을 허용하면 선택한 봇의 선택적 발송 기록에서 원래 번호와 질문 식별자를 읽습니다. 인터뷰 원본은 바꾸지 않습니다. **Slack 원문 찾기**를 승인하면 해당 대화 식별자와 시각 또는 인터뷰 발송 시각을 봇의 홈 대화에 전달해 기존 개인 DM의 원문 대조를 요청합니다. 봇이 이미 가진 권한과 모델 사용량을 이용합니다. 답변 초안은 포함하지 않으며 Slack 게시를 요청하지 않습니다.

## Reply handling

Stillflow displays question summaries, choices and available task details locally. An attached Markdown report is read on demand from the verified Orca item's managed attachment folder. Drafts are held in app memory. Confirming a reply sends the previewed text through the Orca CLI to the original thread. The bot may also mirror it to Slack. Your reply contains no internal tracking label. The bot may act on your reply and the thread may retain it. Stillflow keeps a receipt state under a digest to prevent duplicate sends. Copying a draft uses the system clipboard. Viewing external sessions does not save them into the Markdown collection.

질문 요약과 선택지, 업무 배경은 이 기기에서 표시합니다. 첨부 보고서는 요청할 때 검증한 Orca 업무의 Markdown 첨부 폴더에서 읽습니다. 초안은 앱 메모리에만 둡니다. 전송을 확인하면 앱에 표시한 답변만 Orca CLI로 원래 대화에 보냅니다. 연결 설정에 따라 Slack에도 게시될 수 있습니다. 봇이 답변에 따라 업무를 수행할 수 있으며 대화에 기록이 남습니다. 중복 전송을 막기 위해 해시로 구분한 접수 상태를 남깁니다. 복사에는 시스템 클립보드를 사용합니다. 세션을 보는 것만으로 지식 폴더에 저장되지는 않습니다.

## Session navigation

Stillflow checks session metadata, client type and process information, including terminal device, foreground group, parent and start time. For Codex CLI sessions it can match device and inode numbers of open files to a session. tmux and cmux can return local pane or surface metadata. Destination lookups are transient. Selecting a window may require macOS Automation permission. Stillflow does not inspect terminal screen text to navigate or inject keystrokes. Copy actions replace the system clipboard.

작업 창을 확인하기 위해 세션 정보, 실행 앱 종류와 프로세스의 터미널 번호·포그라운드 그룹·부모·시작 시각을 대조합니다. Codex CLI는 열려 있는 파일의 장치 번호와 inode를 세션 기록과 비교할 수 있습니다. tmux와 cmux는 분할 화면 정보를 조회할 수 있습니다. 창을 찾는 정보는 임시로만 사용합니다. 창 전환에 macOS 자동화 권한이 필요할 수 있습니다. 이동을 위해 터미널 화면을 읽거나 키 입력을 보내지 않습니다. 복사하면 시스템 클립보드 내용이 바뀝니다.

## Knowledge storage

The built-in collection is in `~/.stillflow/knowledge`. Notes are unencrypted Markdown. A linked folder stays read-only until you explicitly allow writing there. That choice creates missing working folders and a hidden `.stillflow` directory for origin fingerprints, backups of prior versions and archived candidates. Keep this directory with your documents. Files in a shared, synced or version-controlled location may be visible to others. Keep read-only access if another tool treats inbox files as instructions. Only documents created by Stillflow can be edited in the app.

Project links store a revision fingerprint. Only the selected revision is supplied to the local project agent or enabled session hooks. Pausing or changing a note stops new delivery. Previously shared text may remain in the recipient’s history. A hook receipt does not prove the note was used.

내장 지식은 `~/.stillflow/knowledge`에 암호화하지 않은 Markdown으로 저장됩니다. 기존 폴더는 읽기 전용으로 연결합니다. 쓰기를 허용하면 필요한 분류 폴더와 출처 지문·이전 버전·보관 후보를 위한 숨김 폴더 `.stillflow`를 만듭니다. 문서와 함께 보관하세요. 공유·동기화·버전 관리 폴더에서는 문서가 다른 사람에게 보일 수 있습니다. 다른 도구가 inbox를 명령으로 처리한다면 읽기 전용으로 두세요. 앱이 만든 문서만 편집할 수 있습니다.

프로젝트에는 연결한 버전의 지문을 저장합니다. 그 버전만 로컬 agent 초안과 허용한 세션 시작 훅에 제공합니다. 문서를 변경하거나 일시 중지하면 새 전달은 멈추지만 이미 받은 대화에 내용이 남을 수 있습니다. 훅에 전달된 기록과 실제 사용 확인은 별개입니다.

## Memory and Questions

When you enable these sources the app processes Markdown bodies, file names, wiki links, assignment reports, recorded interview fields and the project-to-area names in `tools/config.json` locally. It reads Markdown in the selected folder, directly in supported categories and recursively in `kit`. It skips hidden entries and symbolic links. In the current build a body over 1 MB or beyond the shared 10 MB budget can be omitted with a warning. Session previews can include sensitive text. Pending structured Codex questions and choices are held in memory until cleared or the session ends. The reader does not load embedded HTML, scripts or remote images. Stillflow does not copy these records into the manual task library. Do not share screenshots of real work.

## 기억과 질문

출처를 연결하면 문서 본문, 파일명, 위키 링크, 위임 보고, 인터뷰 기록과 `tools/config.json`의 프로젝트별 지도 이름을 이 기기에서 처리합니다. 선택한 폴더와 지원 분류의 바로 아래, `kit`의 하위 폴더에서 마크다운을 읽습니다. 숨긴 항목과 심볼릭 링크는 제외합니다. 본문 하나가 1MB를 넘거나 전체 10MB 한도를 초과하면 경고와 함께 본문이 생략될 수 있습니다. 화면에 민감한 정보가 보일 수 있습니다. 답변을 기다리는 Codex 질문과 선택지는 질문이 해소되거나 세션이 끝날 때까지 메모리에서 처리합니다. 문서 안의 HTML, 스크립트와 외부 이미지를 실행하거나 불러오지 않습니다. 이 기록을 수동 업무 보관 파일에 복사하지 않습니다. 실제 업무 화면은 공개하지 마세요.

## Optional agents and delivery

The app stores profile settings, drafts you queue, proposals you save, approved rules and delivery receipts locally under `~/Library/Application Support/Stillflow/Agents/`. These files have no app-level encryption. Archived profiles stay on disk. The journal under `state/` is authoritative. Edit the profile in the app. If a generated document has been edited manually, the app saves a copy before regenerating it. The local manager does not keep a full chat log.

Requests you initiate send the reviewed input, role, built-in instructions and approved project guidelines to your selected CLI. The provider's privacy and billing terms apply. A connected Orca bot receives your confirmed prompt and optional role in its existing home chat. It may have external tools, its own history and permission to act. Slack is managed by Orca. No Slack tokens are requested by Stillflow.

Optional delivery installs a helper in Application Support and a SessionStart entry in Claude Code settings or Codex hooks. The app asks first, shows the path and backs up the previous settings beside the file. The helper runs even when the board is closed. It matches the selected root and provider, supplies approved context and records a receipt. Disconnect each provider before uninstalling. Previously delivered text may remain in the recipient’s session. Keep sensitive information out of handoffs, profiles and screenshots.

## 선택 기능의 데이터 처리

프로필, 대기 중인 인계, 저장한 제안과 기준, 전달 이력은 이 Mac의 위 경로에 추가 암호화 없이 저장합니다. 보관한 프로필도 디스크에 남습니다. 설정과 기준은 앱에서 수정하세요. 생성한 보기 파일을 직접 편집한 경우 갱신 전에 사본을 남깁니다. 로컬 담당자는 대화 전문을 별도로 저장하지 않습니다.

사용자가 요청하면 입력 내용과 역할, 기본 검토 원칙, 승인한 프로젝트 기준을 선택한 CLI로 전달합니다. 해당 서비스의 개인정보 처리 및 사용료 정책이 적용됩니다. 기존 Orca 봇은 확인한 요청과 선택한 추가 역할을 홈 대화에서 받습니다. 봇의 권한에 따라 작업이 실행되거나 기록이 남을 수 있습니다. Slack은 Orca에서 관리하며 Stillflow는 Slack 토큰을 요구하지 않습니다.

자동 전달은 설정 경로를 보여주고 사용자 확인 후 세션 시작 훅을 등록합니다. 설정 파일 옆에 직전 사본을 만듭니다. 앱을 닫아도 훅은 작동하며 선택한 폴더와 도구가 일치하면 승인한 내용만 전달합니다. 앱을 삭제하기 전 각 연결을 해제하세요. 이미 제공한 문구는 상대 세션에 남을 수 있습니다.

The optional photo picker stores a re-encoded image inside the local profile. After you connect an Orca profile, Stillflow can display its name and image from memory. A default profile follows updates. Custom aliases stay local. Saving a one-time copy is explicit. Opening an original question requests navigation only. Copying a draft places its contents on the system clipboard. No picture is sent to an AI or uploaded to Slack. Creating an Orca bot through a connected chat requires a separate confirmation and shares the name, role and requested AI settings only. Orca requests use its local command-line interface and may be visible to other processes on your Mac.

선택한 사진은 변환 후 로컬 프로필에 저장합니다. 연결한 Orca 봇의 이름과 사진은 메모리에서 표시합니다. 기본 프로필은 변경을 따라가며 직접 설정한 별칭은 유지됩니다. 복사본 저장은 직접 선택합니다. 사진은 AI나 Slack에 보내지 않습니다. 원문 열기는 대화로 이동만 하며 초안 복사를 누르면 시스템 클립보드에 내용이 복사됩니다. 생성 카드를 요청할 때는 확인 후 이름, 역할과 AI 설정만 기존 Orca 대화로 전달합니다. Orca 요청은 로컬 CLI를 거치며 이 기기의 다른 프로세스에 보일 수 있습니다.
