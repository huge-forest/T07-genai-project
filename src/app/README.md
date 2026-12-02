# 아맞다 웹 서버

> AI 초안 · 돌린 사람: 신*림 · Codex · 2026-11-18

Node.js 24 · ES 모듈 · SQLite로 실행한다. 운영 서버는 별도 빌드 없이 저장소에 포함된 정적 파일을 제공한다. 운영 설치와 데이터 백업은 [자가 호스팅 안내](../../docs/self-hosting.md)를 따른다.

## 개발 환경에서 실행

```sh
cd src/app
npm ci
npm run start:demo
```

macOS와 Windows에서 [http://127.0.0.1:5600](http://127.0.0.1:5600)으로 접속한다. `start:demo`는 가짜 샘플과 임시 SQLite를 사용하며, `Ctrl+C`로 종료하면 임시 데이터를 정리한다. 포트가 사용 중이면 `npm run start:demo -- --port 0` 후 터미널에 표시된 주소로 접속한다. 기존 개발용 `start:offline`은 환경 설정을 유지하면서 AI 공급자를 fixture로 지정한다.

PowerShell에서 `npm.ps1` 실행이 차단되면 `npm.cmd`로 같은 명령을 실행한다.

Montage 시안과 같은 포트로 실행하려면 `npm run start:montage`를 사용한다. 5174에서 정적 시안을 띄워 둔 경우 해당 미리보기 터미널에서 `Ctrl+C`로 종료한 뒤 실행한다. [통화 · 주문 화면](http://127.0.0.1:5174/orders.html)에서 바로 시작할 수 있다.

## macOS와 Windows에서 비공개 작업공간 실행

1. `src/app`에 `.env`가 없으면 `.env.example`을 복사해 만든다. `DEMO_MODE=0`과 `HOST=127.0.0.1` 설정으로 내 컴퓨터에서 비공개 작업공간을 연다.
2. 두 OS에서 `npm run start:local`을 실행한다. 기본 주소는 `http://127.0.0.1:5600`이다. 데이터는 기본적으로 `.data`에 저장된다. 가입 인증 링크는 `AUTH_MAIL_MODE=outbox`일 때 데이터 폴더에 저장된다.
3. 실제 AI 정리가 필요하면 Ollama에서 `qwen3:4b`를 준비하고 `AI_PROVIDER=ollama`를 선택한다. 전사는 FFmpeg와 Whisper 일꾼이 필요하다. 같은 작업공간을 연결하는 순서는 [녹음 파일 받아쓰기](../../docs/self-hosting.md#3-녹음-파일-받아쓰기)를 따른다. macOS에서는 Whisper를 CPU로 실행하고, Windows에서는 CPU 또는 NVIDIA GPU를 선택할 수 있다.

macOS의 앱 셸을 사용하려면 [Mac 앱 안내](../../docs/mac-app.md)를 따른다.

## Montage 화면 수정

아차의 앱 메뉴·통화 기록 검색과 필터·주문 폼에 [Wanted Montage](https://montage.wanted.co.kr/docs/foundations)를 사용한다. UI 소스를 수정하면 `npm run build:montage`로 `public/montage/`를 재생성하고 소스와 함께 커밋한다. 운영 서버는 미리 생성된 파일을 사용한다.

## 테스트

```sh
npm test
npm run test:offline
```

업로드·오디오 변환을 시험하려면 `ffmpeg`와 `ffprobe`를 PATH에 둔다. 일반 테스트와 오프라인 테스트는 유료 API 키 없이 실행한다. 오프라인 테스트는 합성 WAV·받아쓰기 일꾼 대역·AI fixture로 업로드부터 카드 저장까지 확인한다. fixture는 미리 준비한 샘플을 재현한다. 모델 품질과 지연 시간은 별도로 측정한다.

### 업무 화면 회귀

Playwright Chromium이 준비된 개발 환경에서 `npm run test:workflow-e2e`를 실행한다. 원문 검색 → 공유 지식 → 녹음·AI 연결 설정 → 다품목 주문의 회귀를 순서대로 실행하며 하나라도 실패하면 멈춘다. 개별 실행은 `test:transcript-e2e`, `test:knowledge-e2e`, `test:settings-e2e`, `test:multiitem-e2e`다.

실제 화면 모듈과 가짜 fixture/mock API만 사용한다. 실제 고객 자료·모델 추론·기기 연결·운영 서버 저장은 검증하지 않는다. GitHub Actions는 결과를 `artifacts/e2e/`의 기능별 폴더에 모아 기존 증거 artifact로 보관한다. 로컬 기본 결과 위치와 변경용 환경변수는 각 테스트 파일 첫 부분에 있다. 원격 CI 실행 여부는 해당 커밋의 실행 결과로 별도 확인한다.

## 주요 경로

| 경로 | 역할 |
|---|---|
| `server.mjs` · `routes/` | HTTP 서버와 API |
| `lib/` | SQLite · 인증 · 오디오 변환 · 일감 · 카드 검증 · AI 호출 |
| `public/` | 웹 화면과 실시간 받아쓰기 |
| `seed/` | 공개 데모 전용 가짜 통화·사전 |
| `tools/` | 개발·운영 보조 도구 |
| `test/` | Node.js 테스트 |

[시스템 구조](../../docs/architecture.md) · [기존 데모 설계](docs/설계.md) · [받아쓰기 일꾼 API](docs/worker-api.md)

## 기존 팀 데모 배포

팀의 `dev` 가지 푸시는 기존 데모 배포를 시작한다. 서버는 `npm ci --omit=dev` 후 `node src/app/server.mjs`로 뜬다. 상태는 `/healthz`와 `/_deploy/status.json`을 확인한다. 팀 데모에 올리는 모든 녹음은 가짜다.
