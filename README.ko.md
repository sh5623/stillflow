<p align="center"><img src="web/src/stillflow/assets/Grove-Symbol.svg" width="56" alt=""></p>
<h1 align="center">Stillflow</h1>
<p align="center"><strong>에이전트가 질문하면 흐름에 분홍 매듭이 생깁니다.</strong><br>Claude, Codex, Gemini, Grok의 작업을 Mac에서 한눈에 확인하세요.</p>
<p align="center"><a href="README.md">English</a> · 한국어</p>

<p align="center"><a href="https://github.com/sh5623/stillflow/releases/download/v0.12.3/Stillflow-macOS.zip"><strong>Mac 베타 다운로드</strong></a> · <a href="https://seungho-apps.vercel.app/stillflow?lang=ko#turn">브라우저에서 체험</a> · <a href="https://github.com/sh5623/stillflow/releases/download/v0.12.3/Stillflow-ko.mp4">18초 영상</a></p>

[![에이전트 선택, Codex 질문, 답변 후 작업 재개와 이력 검색](media/stillflow-ko.gif)](https://seungho-apps.vercel.app/stillflow?lang=ko#turn)

**0.12.3 공개 베타 · Apple silicon · macOS 14 이상**
로컬에서 서명한 앱입니다. Apple 공증 전이라 macOS에서 실행을 차단할 수 있습니다. [릴리스](https://github.com/sh5623/stillflow/releases/tag/v0.12.3) · [체크섬](https://github.com/sh5623/stillflow/releases/download/v0.12.3/SHA256SUMS) · [직접 빌드하기](CONTRIBUTING.md) · [사용 가이드](docs/guide.ko.md) · [Apple 안내](https://support.apple.com/ko-kr/102445)

## 작업 흐름과 이력

1. **보고 싶은 에이전트를 고르세요.** 처음 실행할 때 ‘흐름 보기’를 누르면 선택한 도구의 로컬 세션을 확인합니다. 별도 계정, 훅, API 키가 필요 없습니다.
2. **세션 순서를 고르세요.** 기본값인 **최신 세션순**과 **오래된 세션순** 중 하나를 선택하세요. 줄 위쪽의 **세션 생성** 시각이 정렬 기준입니다. 같은 대화에서 새 작업을 시작하면 상태 옆 **이번 작업** 시간만 다시 시작됩니다.
3. **분홍 매듭을 펼치세요.** 질문 내용과 선택지가 기록된 경우 그대로 읽을 수 있습니다. 메뉴 막대와 Dock은 답변이 필요한 세션 수만 표시합니다.
4. **원래 대화에서 답하세요.** 지원하는 창은 직접 열 수 있습니다. 세션에 답변이나 종료가 기록되면 매듭이 풀립니다.
5. **이전 작업을 찾아보세요.** 완료된 세션은 오른쪽 이력에 남습니다. **작업 이력 → 모두 보기** 또는 **⌘F**로 검색할 수 있습니다.

![왼쪽은 진행 중인 작업과 질문, 오른쪽은 검색 가능한 작업 이력](media/developer-ko.png)

## 어디까지 보이나요?

| 선택한 도구 | 읽을 수 있는 신호 |
| --- | --- |
| Claude | Claude Code의 실행 중인 세션과 명시적 입력 요청. 로컬에 남은 질문과 선택지도 표시합니다. |
| Codex | CLI와 데스크톱 앱이 기록하는 로컬 작업 이벤트, 동기·비동기 질문과 응답 상태 |
| Gemini | Gemini CLI에서 기록한 작업과 아직 결과가 없는 `ask_user` |
| Grok | Grok Build의 로컬 세션에 남은 작업과 미응답 `AskUserQuestion` |

Orca나 터미널 안에서 실행한 작업도 해당 에이전트가 남긴 세션으로 한 번만 셉니다. 일반 대화에 물음표가 있거나 권한 승인을 기다리는 경우에는 매듭이 생기지 않습니다.

질문을 로컬에 남기지 않는 앱이나 웹 대화는 감지할 수 없습니다. 앱 실행만 확인된 경우 하단에 별도로 표시합니다. 입력 요청만 기록한 클라이언트에서는 원래 창에서 내용을 확인하세요. [지원 범위와 제한](docs/guide.ko.md) · [개인정보 처리](PRIVACY.md)

기존 버전에서 선택적으로 설치한 훅이나 봇의 Slack 연결은 별도로 동작할 수 있습니다. [업그레이드 안내](docs/guide.ko.md#이전-버전에서-옮기기)를 확인하세요.

[변경 내역](CHANGELOG.md) · [MIT 라이선스](LICENSE) · [브랜드 및 타사 저작물](NOTICE.md)
