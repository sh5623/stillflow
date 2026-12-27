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
