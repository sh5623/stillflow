<p align="center"><img src="web/src/stillflow/assets/Grove-Symbol.svg" width="60" alt=""></p>
<h1 align="center">Stillflow</h1>
<p align="center"><strong>여러 AI의 일, 한눈에.</strong><br>지금 진행 중인 일과 내 답을 기다리는 일을 Mac에서 확인하세요.</p>
<p align="center"><a href="README.md">English</a> · 한국어</p>
<p align="center">
  <a href="https://github.com/sh5623/stillflow/releases/latest"><img alt="최신 버전" src="https://img.shields.io/github/v/release/sh5623/stillflow?color=12603e&label=Mac%20beta"></a>
  <img alt="macOS 14 이상, Apple silicon" src="https://img.shields.io/badge/macOS_14%2B-Apple_silicon-163f2b">
</p>

<p align="center"><a href="https://github.com/sh5623/stillflow/releases/latest/download/Stillflow-macOS.zip"><strong>Mac용 다운로드</strong></a>　·　<a href="https://seungho-apps.vercel.app/stillflow?lang=ko&amp;watch=1">16초 소개 영상</a>　·　<a href="https://seungho-apps.vercel.app/stillflow?lang=ko">직접 체험하기</a></p>

[![검색 필터 복원, 상품 데이터 가져오기, 주말 일정 정리가 하나의 보드에 흐릅니다. 답변이 필요한 배포 업무에는 분홍 매듭이 생깁니다.](media/stillflow-ko.gif)](https://seungho-apps.vercel.app/stillflow?lang=ko&watch=1)

<p align="center"><sub>예시 업무 · <a href="media/light-ko.png">라이트</a> · <a href="media/dark-ko.png">다크</a> · <a href="https://github.com/sh5623/stillflow/releases/latest/download/Stillflow-ko.mp4">MP4</a></sub></p>

## 보조 모니터에 켜 두세요

Claude Code는 빌드 중이고 Codex는 검색을 고치고 있어요. 그사이 agent에게 맡긴 배포가 결정을 기다립니다. 분홍색 매듭을 누르면 오른쪽에 맥락이 열려요. 답변과 승인은 원래 대화에서 이어 가세요.

- **업무 흐름**　진행 중인 일은 선으로, 답변 요청은 매듭으로, 완료한 일은 체크로 표시합니다.
- **위임한 일**　agent의 요청과 Orca의 담당 세션이 같은 업무로 확인되면 한 줄에 모읍니다.
- **공간과 색**　한 공간에서는 업무마다 은은한 그라데이션을 씁니다. 업무와 개인의 일이 함께 흐르면 공간별 색으로 구분합니다.
- **한국어와 영어**　메뉴 언어를 바꿔도 업무 제목은 원문 그대로 남습니다.

## 시작하기

1. [최신 버전](https://github.com/sh5623/stillflow/releases/latest)을 내려받고 압축을 푼 뒤 **Stillflow.app**을 여세요. Apple silicon Mac과 macOS 14 이상이 필요합니다.
2. 읽어 올 출처를 선택하세요. 연결 없이 빈 보드에서 직접 일을 추가해도 됩니다.
3. 평소처럼 각 앱에서 업무를 진행하세요. 보조 모니터를 포함해 보드가 보이는 동안 약 3초마다 갱신합니다. **⌘,** 로 설정을 열 수 있어요.

베타는 로컬 서명본으로 Apple 공증 전입니다. macOS에서 실행을 차단할 수 있습니다. [소스에서 직접 빌드](CONTRIBUTING.md)할 수 있으며, 릴리스마다 SHA-256 체크섬을 제공합니다.

| 출처 | 볼 수 있는 내용 |
| --- | --- |
| Claude Code | 실행 중인 로컬 세션 |
| Codex | 최근 로컬 세션의 업무 이벤트 |
| Orca | 설치된 Orca CLI가 알려 주는 세션 |
| agent | 선택한 Orca 프로필의 업무, 위임과 질문 |
| 로컬 폴더 | 선택한 폴더의 마크다운 문서 |

## agent 시작하기

![기존 봇 연결, 새 agent 만들기, 보드만 사용 중 선택하는 첫 화면](media/setup-ko.png)

처음 열면 **기존 봇 연결**, **새 agent 만들기**, **보드만 사용** 중 하나를 고릅니다. 상단 **agent** 아이콘이나 연결된 프로필에서 기준과 전달 상태를 관리하고, 업무 상세에서 인계를 시작합니다.

- **기존 봇** — **출처 설정**에서 Orca 프로필을 고릅니다. 원래 기억과 권한, 모델, Slack 연결은 Orca에서 관리합니다. 확인한 초안 요청만 기존 봇의 홈 대화로 보냅니다. Slack이 연결되지 않았다면 **프로필**에서 연결 카드를 요청할 수 있습니다.
- **새 agent** — 프로젝트 폴더와 로그인된 Claude Code 또는 Codex CLI를 선택합니다. 이름, 아이콘, 역할, 모델과 effort를 나중에도 바꿀 수 있습니다. 기본값으로 시작하거나 선택한 모델로 시험 질문을 한 번 보낼 수 있습니다. CLI 사용량이 발생할 수 있습니다. 이 모드는 제안과 인계 초안을 작성하며 독립적인 Slack 봇을 설치하지 않습니다.
- **보드만 사용** — 필요할 때 프로필을 추가합니다. 프로필을 만들기 전에는 AI 실행과 세션 자동 전달이 꺼져 있습니다.

### 프로필 사진과 Slack

기본 프로필은 연결한 Orca 봇의 이름과 업로드한 사진을 따라갑니다. 기존에 직접 지정한 이름과 사진은 유지됩니다. **이 Mac에서 별도 설정**에서 따로 지정하거나 한 번만 복사할 수 있습니다. 사진은 PNG·JPEG·WebP·GIF·AVIF, 10MB 이하, 짧은 변 128px 이상을 지원합니다. 첫 장 중앙을 512×512 PNG로 저장합니다. 원본과 Orca 사진은 그대로 둡니다.

Slack에는 Orca 봇의 이름과 사진이 표시됩니다. 저장한 로컬 프로필에서 생성 카드를 요청하면 기존 Orca 홈 대화에서 검토하고 승인합니다. 기존 봇이 없다면 첫 봇은 Orca에서 만드세요. 사진은 **프로필 폴더 → avatar.png**를 Orca에서 선택하고 Slack 연결은 Orca에서 승인하세요. Stillflow의 출처를 해당 프로필로 바꾼 뒤 **기존 Orca 봇**으로 전환할 수 있습니다. Stillflow에서 바꾼 이름과 사진은 Slack에 자동으로 올라가지 않습니다.

### 다음 업무로 이어가기

1. 진행 중이거나 완료된 업무 상세에서 **다른 AI로 이어가기**를 누릅니다. **그대로 검토**는 AI를 호출하지 않습니다. 초안을 요청하면 검토한 내용을 담당 agent에 보냅니다. 역할 설정은 초안 작성에만 적용됩니다.
2. 받을 AI를 선택하고 메모를 검토합니다. 대기한 메모는 승인한 기준과 달리 다음 새 세션에 한 번만 전달합니다. 자동 전달 대신 복사할 수도 있습니다.
3. 로컬 agent의 제안을 **확인할 질문**에 추가합니다. 이번에만 쓰거나 수정해 저장합니다. 승인한 항목은 **기억 → 판단 기준**과 해당 프로필에 표시됩니다. 연결한 외부 봇은 원래 인터뷰 절차를 사용합니다.
4. **agent → 기준과 전달**에서 원하는 도구만 연결합니다. 설정 파일을 확인하고 CLI의 `/hooks`에서 등록한 명령을 검토하세요. 신뢰가 필요한 도구에서는 승인 전까지 실행되지 않습니다. 선택한 프로젝트의 정확한 루트에서 새 세션을 시작하세요. 하위 폴더와 별도 워크트리는 포함하지 않습니다. 시작 훅의 제공 이력과 실제 사용 확인은 별개입니다.

## 업무에서 판단 기준까지 따라가기

**실시간**은 수집기 연결 상태입니다. **전체 출처**를 누르면 현재 공간의 출처 필터가 해제됩니다. **출처 설정 → 지식 폴더 선택**에서 로컬 폴더를 연결하세요. **기억**에서 첫 안내 문서와 업무 지도(`areas`), 절차(`loops`), 판단 기준(`judgment`), 교훈(`lessons`)을 볼 수 있습니다. 검토 전 후보(`inbox`), 평가(`evals`), 템플릿(`kit`)은 따로 표시합니다. 본문을 검색하거나 `[[링크]]`를 따라가세요. Finder에서 원본 위치도 확인할 수 있습니다.

업무 한 건에 위임과 인터뷰, 후보 메모가 여러 개 연결될 수 있습니다. 기록에 남은 식별자와 경로를 대조하며 제목이 같아도 서로 다른 업무는 구분합니다. 업무 지도 링크는 참고할 수 있는 문서입니다. 실제 사용 여부는 별도 확인이 필요합니다.

**확인할 질문**에서 진행 중인 세션의 질문과 승인 요청을 볼 수 있습니다. 인터뷰 기록을 제공하는 agent를 연결하면 추천안, 실제 답변과 반영 위치도 확인할 수 있습니다. 업무 상세에서 해당 Orca 질문, Codex 대화 또는 Slack 원문 링크를 열고 답해주세요. 바로 열 수 없다면 질문과 초안을 복사해 원래 대화에 붙여 넣으세요. 복사만으로 답변이 전송되거나 대기 상태가 풀리지 않습니다. 직접 만든 일의 답은 이 Mac에만 저장합니다. Stillflow가 직접 인터뷰를 발송하거나 agent별 기억을 합치거나 원본 지식을 수정하지는 않습니다.

## 데이터와 지원 범위

AI 계정 암호를 요구하지 않습니다. 보드의 원본 출처는 읽기 전용입니다. 사용자가 선택해 보낸 요청은 연결한 CLI 또는 Orca에서 처리합니다. 외부 세션의 질문과 승인은 원래 대화에서 처리하세요. 직접 추가한 일과 답변은 추가 암호화 없이 이 기기의 JSON 파일에 저장합니다. 개인 공간을 숨겨도 기록은 남습니다. [저장 위치와 권한](PRIVACY.md)을 확인하세요.

짧거나 기록이 없는 세션은 놓칠 수 있고 일부 종료된 세션은 목록에서 사라집니다. 담당 세션을 확인하지 못하면 같은 업무가 두 줄로 보일 수 있습니다. 피클, 뮤즈, 닷츠는 직접 추가한 일에 붙이는 표시입니다. 웹사이트에는 개발 예정 기능을 보여주는 체험도 포함돼요.

[문제 신고](https://github.com/sh5623/stillflow/issues/new/choose) · [개발 안내](CONTRIBUTING.md) · [변경 내역](CHANGELOG.md) · [외부 자산 안내](NOTICE.md)
