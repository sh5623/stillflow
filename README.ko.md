<p align="center"><img src="web/src/stillflow/assets/Grove-Symbol.svg" width="56" alt=""></p>
<h1 align="center">Stillflow</h1>
<p align="center"><strong>세션은 여러 개. 지금 내 차례는 하나.</strong><br>Claude Code, Codex, Orca에서 나를 기다리는 작업을 찾고 원래 창에서 답하세요.</p>
<p align="center"><a href="README.md">English</a> · 한국어</p>
<p align="center"><a href="https://github.com/sh5623/stillflow/releases/download/v0.11.0/Stillflow-macOS.zip"><strong>Mac용 베타 다운로드</strong></a> · <a href="https://seungho-apps.vercel.app/stillflow?lang=ko#turn">설치 없이 체험</a> · <a href="https://github.com/sh5623/stillflow/releases/download/v0.11.0/Stillflow-ko.mp4">15초 영상</a></p>

[![주문 API의 재시도 질문에서 원래 창으로 이동하고 결과를 확인한 뒤 결정 하나를 이 Mac에 남기는 가상 체험](media/return-ko.gif)](https://seungho-apps.vercel.app/stillflow?lang=ko#turn)

**0.11.0 베타 · Apple silicon · macOS 14 이상 · Apple 공증 전 로컬 서명.** [릴리스와 체크섬](https://github.com/sh5623/stillflow/releases/tag/v0.11.0) · [직접 빌드](CONTRIBUTING.md) · [Apple의 안내](https://support.apple.com/ko-kr/102445)

## 창을 하나씩 확인하는 대신

1. **메뉴 막대의 숫자**를 누르면 답할 일이 보입니다. 분홍 매듭을 열면 Codex가 “같은 키로 주문을 재시도하면 기존 주문을 반환할까요?”라고 묻고 있어요.
2. **원래 창에서 답하세요.** 같은 주문이 두 번 생기지 않는지 보려면, 응답이 끝났을 때 **결과 원문 보기**로 돌아갑니다. 검토를 미루면 새 응답이 와도 미룬 기록이 남아요.
3. **필요하면 결정 한 줄을 남기세요.** 프로젝트를 골라 이 Mac에만 저장합니다. 새 세션 전달과 AI 검토는 따로 켭니다.

![분홍 매듭으로 표시된 Codex 질문과 원본 터미널 열기 버튼](media/developer-ko.png)

## 연결할 수 있는 도구

| 도구 | 가능한 일 |
| --- | --- |
| Claude Code | 대기와 승인 확인, 지원하는 터미널로 이동. Claude 앱은 창을 연 뒤 대화를 직접 선택 |
| Codex CLI | 구조화된 질문과 선택지 확인. 확인된 터미널을 열면 **이번 응답만 자동 추적** |
| Codex 앱 | 확인된 대화 열기. 결과 추적은 수동 선택 |
| Orca | 봇 없이 세션 연결. 기존 봇 질문은 수신 대화 확인 후 답변 전송 |

Terminal, iTerm2, 지원되는 Ghostty·tmux·cmux에서 확인된 창으로 이동합니다. 실행 승인은 원래 창에서 하세요. **?**는 일부 미확인입니다. Codex는 최근 파일 최대 48개 중 6시간 안에 바뀐 기록을 표시합니다. 일반 문장 질문은 놓칠 수 있어요.

## 시작과 데이터

ZIP을 풀고 응용 프로그램에 넣은 뒤 도구를 선택해 **보드 열기**를 누르세요. 보드는 선택한 로컬 기록을 읽으며 학습 훅이나 AI 호출이 필요 없습니다. 별도 지식 폴더와 봇도 선택 사항입니다. [첫 화면](media/setup-ko.png) · [사용 안내](docs/guide.ko.md) · [데이터와 권한](PRIVACY.md)

원본 코드는 [MIT](LICENSE)입니다. 이름·로고·브랜드와 미디어, 제3자 자산은 [별도 고지](NOTICE.md)를 따릅니다. [변경 내역](CHANGELOG.md) · [문제 신고](https://github.com/sh5623/stillflow/issues/new/choose)
