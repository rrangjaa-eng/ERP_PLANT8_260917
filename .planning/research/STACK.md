# Technology Stack — v2.0 신규 기능 한정

**Project:** PLANT8 ERP → 개인 소유 ERP (v2.0)
**Researched:** 2026-12-05
**범위:** v2.0 신규 능력(써 보기·AI 직무 역할 시험, 기능 켜고 끄기, 회사 프리셋)에 필요한 스택 추가·변경만. 기존 스택(Next.js 16.4.3, Drizzle 0.45.2, better-auth, next-safe-action, Playwright 1.63.0, Vitest 5.0.1, zod 4.6.7 등)은 다시 조사하지 않았다.

## 결론 (먼저)

**새 의존성 0개로 간다.** 세 능력 모두 기존 스택과 기존 코드(설정 레지스트리, `exportSettings`/`importSettings`, `scripts/demo-data.ts`, 행동 로그, Playwright)로 충분하다. 추가가 필요한 것은 라이브러리가 아니라 **코드 조각 몇 개와 문서 폴더**다(아래 「통합 지점」). 선택 후보 하나(`@faker-js/faker`)만 「지금은 안 넣고, 분량이 모자랄 때 승인 요청」으로 남긴다.

| 능력 | 답 | 새 의존성 |
|------|-----|-----------|
| AI 직무 역할 시험 + 영구 기록 | Claude Code 서브에이전트(직무별) + 기존 `/browse` + 기존 Playwright(추적 기록) + `docs/trial/` 마크다운 기록 + 기존 행동 로그 | 없음 |
| 가짜 회사 자료 | `scripts/demo-data.ts`를 중립 회사 시나리오로 확장(domain 서비스 호출 방식 유지) | 없음 (faker는 보류) |
| 기능 켜고 끄기(규모별) | 기존 설정 레지스트리에 `modules.*` 불리언 키 + 규모 프리셋 | 없음 |
| 회사 프리셋 내보내기·가져오기 | 기존 `exportSettings`/`importSettings` 위에 마스터 데이터 구역을 더한 JSON 봉투 + zod 검증 | 없음 |

## Recommended Stack

### 1. 써 보기: AI 직무 역할 시험 + 영구 기록

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| Claude Code 서브에이전트(직무별 프롬프트) | 해당 없음(도구) | 대표·경영관리·팀장·PM·관리자 역할로 실제 화면을 써 봄 | 이 마일스톤의 「AI가 직무별로 쓴다」는 설계 도구 쪽이지 앱 기능이 아니다. 앱에 AI SDK를 넣으면 API 키·비용·시크릿이 생긴다. 모델은 CLAUDE.md §8대로 Sonnet(실행), 결과 판정·요약은 Opus |
| gstack `/browse` (기존) | 해당 없음 | 에이전트가 로컬 앱을 브라우저로 조작 | CLAUDE.md §4: 웹 브라우징은 `/browse`만, `mcp__claude-in-chrome__*` 금지. 새 브라우저 도구를 들이지 않는다 |
| `@playwright/test` (기존) | 1.63.0 설치됨 (npm 최신 1.65.2) | 결정적 구간(로그인·기본 흐름) 스크립트화 + 추적(trace) 기록 | 이미 3계층 테스트의 E2E 축. 업그레이드 필요 없음(아래 「업그레이드 안 함」) |
| `scripts/demo-data.ts` (기존, 628줄) | 해당 없음 | 시험용 가짜 회사 시드/정리(`seed`·`purge`) | 모든 쓰기를 domain 서비스 함수로 호출하므로 권한·게이트·문서 번호·결재선이 그대로 적용된다 — 재생성 불가능한 「그럴듯한 가짜 상태」를 DB에 직접 박지 않는다 |
| `action_log` 표 (기존) | 해당 없음 | 에이전트·사람이 한 모든 행동의 자동 기록(누가·언제·무엇) | 시험 중 로그인 계정이 곧 직무이므로 행동 로그가 「역할별 행동 기록」을 공짜로 남긴다 |
| `docs/trial/` 마크다운 (신규 폴더, 의존성 아님) | 해당 없음 | 일자별·역할별 실행 기록 + 막힌 곳 표 + 수정 링크 | 문서만 바뀌는 PR은 게이트 없음(CLAUDE.md §4). `.planning/`은 수동 편집 금지이므로 여기 두지 않는다. DB 스냅샷은 기존 `scripts/restore-rehearsal.sh`·`docs/RESTORE.md` 절차를 재사용할 수 있는지 계획 단계에서 확인 |

**기록 방식(권장):**
- `docs/trial/personas/<직무>.md` — 직무별 에이전트 지시서(권한 범위·그 직무가 매일 하는 일·막히면 하는 일). **`.claude/agents/`에 두지 않는다** — `.claude/`는 위험 경로라 PR을 사용자가 직접 머지해야 한다(CLAUDE.md §4). 서브에이전트를 띄울 때 이 파일을 프롬프트로 넘긴다.
- `docs/trial/runs/<날짜>.md` — 그날 한 일, 역할별 막힌 곳(재현 단계·화면 경로·기대와 실제), 고친 PR 번호.
- 결정적 구간은 Playwright 전용 프로젝트(예: `trial`)에서 `trace: "on"` + 스크린샷을 켜 추적 zip을 남긴다. 현재 `playwright.config.ts`에는 trace 설정이 없다(grep 확인) — 설정 추가만으로 된다.

### 2. 가짜 회사 자료

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| 손으로 쓴 시나리오 상수(TypeScript) | 해당 없음 | 한 달 치 이야기(프로젝트 5~8건, 거래처, 직원 5~8명, 카드, 증빙) | 시험의 목적은 「그럴듯하고 일관된 한 달 흐름」이다. 무작위 값은 손익 숫자가 왜 그런지 사람이 검산할 수 없다. 이미 `demo-data.ts`가 이 방식이다 |
| 기존 `createAccount`·`createProject`·`createExpenseFromLines`·`submitExpense` 등 domain 함수 | 해당 없음 | 시드를 서비스 계층으로 | `drizzle-seed`는 규칙·번호·결재를 우회한다(아래 「넣지 말 것」) |

**보류(승인 요청 후보): `@faker-js/faker` 10.6.0** — 한국어 로케일(`ko`) 존재를 패키지 안에서 확인(`dist/locale/ko.js`). 쓸 때는 `faker.seed()`로 고정해 재현 가능하게. 한 줄 정당화: 「직원·거래처 수십 건을 손으로 쓰는 비용이 클 때만 devDependency로」. 지금 시나리오 규모(직원 10명 안팎, 거래처 수십 곳)에는 손 작성이 더 낫다. 판단은 시험 계획 단계의 몫.

**미결(시간 문제, 중요):** 「한 달 치 흐름」에는 마감 14시·지급일 자동계산·알림 tick·연차 등 **시간이 지나야 생기는 일**이 있다. 서버 도메인 코드는 `new Date()`를 직접 쓴다(`domain/` 51개 파일에서 확인) — 중앙 시계가 없다(`lib/dates.ts`의 `seoulToday(now = new Date())`는 인자로 받을 뿐). 선택지:
1. **날짜를 인자로 받는 domain 함수를 시나리오가 직접 호출**해 일자를 밀며 진행(`demo-data.ts`의 `addDays` 방식, `importSettings`의 `deps.now` 주입처럼). 새 의존성 없음. **권장.**
2. 사람·에이전트가 UI로 하는 구간은 실제 시각으로 진행하고 날짜 의존 구간(마감·알림)만 시나리오 스크립트로 처리.
3. 중앙 시계(`lib/clock.ts` + `APP_ENV=local` 한정 오프셋)는 51곳 개조라 이번 마일스톤 범위를 키운다 — 시험에서 날짜 의존 막힘이 반복될 때만 별도 결정. `libfaketime`·sinon 가짜 타이머는 DB `now()`와 어긋나므로 쓰지 않는다. (Playwright `page.clock`은 브라우저 쪽만 바꾼다는 점은 기억에 의존 — 이 세션에서 문서를 못 읽어 **미확인**.)

### 3. 기능 켜고 끄기(혼자·팀·회사 전체)

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| 설정 레지스트리 `SettingDef<boolean>` (기존, `domain/settings/keys.ts`) | 해당 없음 | `modules.approval.enabled` 같은 모듈 스위치 | 이미 `cert.enabled`가 같은 방식이고, 키는 이력·행동 로그·내보내기·「화면에 있는 키는 서버가 반드시 읽는다」 테스트(registry-coverage)를 공짜로 얻는다. 레지스트리는 캐시가 없다(grep 확인) — Cloud Run 여러 인스턴스에서도 즉시 일관된다 |
| 결재선 단계 on/off 키 (기존) | 해당 없음 | `approval_route.{leave,expense,settlement}.step{1..4}.enabled` 12개가 이미 있다 | 「결재 끄기」의 큰 부분이 이미 설정으로 존재한다 — 혼자 모드의 결재 처리 방식(자기 승인 허용 등)은 도메인 규칙 문제라 아키텍처 조사 몫 |
| 메뉴 게이트 함수 (기존 패턴 `withCertMenusGated`) | 해당 없음 | 꺼진 모듈의 메뉴 키를 `allowedMenus`에서 걷음 | `domain/certs/feature.ts`의 패턴을 모듈 이름→메뉴 접두어 표로 일반화. `ui`는 `domain`을 import할 수 없으므로(D-26) 판정은 호출부(`app/(app)/layout.tsx`)에서 하고 결과만 넘긴다 |
| 두 겹 게이트 `CERT_FEATURE_ALLOWED` (기존, 환경 변수) | 해당 없음 | **개인정보 기능(확인증)에만 유지** | 환경 게이트는 「배포가 허용하지 않은 곳에서는 설정으로도 못 켠다」는 안전장치. 일반 모듈에는 불필요 — 설정 한 겹이면 충분 |

**규모 프리셋(solo/team/company) = 모듈 키 묶음 + 결재선 단계 키 묶음 + 알림 규칙 기본값.** 별도 「라이선스·플랜」 개념을 만들지 않는다. 규모 전환은 프리셋 적용(= 아래 4번)으로 같은 길을 쓴다.

### 4. 회사 프리셋(내보내기·가져오기)

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| `exportSettings`/`importSettings` (기존, `domain/settings/export.ts`) | 해당 없음 | 설정 키 전부의 JSON 입출력 (`schemaVersion: "1"`) | 전 항목 선검증 → 한 트랜잭션 적용, 권한 확인, `excel_export` 행동 로그까지 이미 있다. 이력형 키(적용 시작일 배열)도 다룬다 |
| `importSettings`의 `afterApply(viewer, tx)` 훅 (기존) | 해당 없음 | 같은 트랜잭션 안에서 마스터 데이터를 함께 적용 | 훅이 던지면 전체 롤백된다(코드 주석 확인). 프리셋의 마스터 구역을 이 훅으로 붙이면 「반만 적용된 프리셋」이 생기지 않는다 |
| zod | 4.6.7 (기존) | 프리셋 봉투 검증 + JSON Schema 생성 | zod 4는 `z.toJSONSchema`를 내장한다(패키지 타입 정의 `v4/core/json-schema-generator.d.ts`로 확인; 실행 동작은 미실행). `ajv` 같은 검증기·`yaml` 파서가 필요 없다 |

**중요한 사실(코드로 확인):** 현재 `exportSettings`는 `SETTING_DEFS`(설정 키)만 내보낸다. 계급(roles)·권한표(`permission_matrix`)·정보 노출표(`visibility_matrix`)·조직(본부·팀)·코드표(`code_items`)는 **내보내기에 포함되지 않는다**(`export.ts`에 permission/code_table/org 참조 없음). 즉 지금 설정 JSON만으로는 「회사 한 곳의 모양」이 옮겨지지 않는다 — 프리셋은 이 구역을 더해야 한다.

**권장 프리셋 형식(새 코드, 새 의존성 없음):**
```
{ presetVersion: "1", name, scale: "solo"|"team"|"company"|null,
  settings: <기존 SettingsExport.settings 그대로>,   // importSettings가 처리
  master: { roles, permissions, visibility, codeTables, org }   // afterApply 훅이 처리 }
```
- 파일 위치: 예시 프리셋 `presets/*.json`(PLANT8 예시 `example-btl-agency`, 중립 `solo`·`team`·`company`) + 적용 로직 `domain/presets/`. PLANT8 값은 현재 시드·설정에서 한 번 뽑아 JSON으로 고정한다(코드의 이름 하드코딩 제거는 별도 작업 — 조사 노트 B가 「경영관리본부」 문자열 약 206줄, 시드 계급 id 상수 약 102줄을 지적).
- JSON을 택하는 이유: 사용자(비개발자)가 읽고 diff할 수 있고, 기존 내보내기와 같은 형식이며, 의존성이 필요 없다.
- 가져오기 제약(기존 동작): 과거 연도 이력형 행은 「미설정 키 + 올해 이전 업무 기록 없음」일 때만 받는다 — **새 환경(빈 DB)에 프리셋을 입히는 용도에는 맞고, 운영 중인 환경 위에 덮는 용도에는 막힌다.** 운영 중 규모 전환은 설정 키만 바꾸는 별도 경로로 다룬다.

## Alternatives Considered

| Category | Recommended | Alternative | Why Not |
|----------|-------------|-------------|---------|
| 역할 시험 도구 | Claude Code 서브에이전트 + `/browse` | Playwright Test Agents (`playwright init-agents --loop claude`, planner/generator/healer) | 소스(1.65.2)로 확인: `.claude/agents/*.md`와 `.mcp.json`을 만들고 MCP 서버 `playwright-test`를 등록한다. 목적이 회귀 테스트 **작성**이지 직무 역할극이 아니고, `.claude/`는 위험 경로(사용자 직접 머지)이며, 브라우징은 `/browse`만이라는 규칙과 겹친다. 나중에 E2E 스펙이 낡을 때 healer만 쓸지 별도 판단 |
| 역할 시험 도구 | 위 | `@playwright/mcp` 0.0.86, `@playwright/cli` 0.1.25 | 같은 이유 — 새 MCP·CLI 표면을 들이지 않는다 |
| 시드 | domain 서비스 호출 | `drizzle-seed` 0.3.1 | 표에 직접 행을 넣어 규칙·문서 번호·결재선·스냅샷을 우회 → 앱이 만들 수 없는 상태가 시험 대상이 된다 |
| 가짜 값 | 손으로 쓴 시나리오 | `@faker-js/faker` 10.6.0 | 무작위 값은 손익 검산 불가. 규모가 커지면 그때 재검토(위 「보류」) |
| 기능 스위치 | 설정 레지스트리 불리언 키 | OpenFeature `@openfeature/server-sdk` 1.23.0 | 공급자 중립 API일 뿐 저장소가 아니다 — 저장·이력·감사·내보내기는 이미 레지스트리가 한다 |
| 기능 스위치 | 위 | Unleash·GrowthBook·LaunchDarkly 등 | 별도 서버 또는 구독이 필요 — 「구독·라이선스 도구 없음」 제약 위반. 대상이 개발자 롤아웃이 아니라 사용자(관리자)가 화면에서 고르는 규모 설정이다 |
| 프리셋 형식 | zod 검증 JSON | YAML + `yaml` 패키지, `ajv` | 의존성 추가 이득이 없다. zod가 이미 검증기이고 JSON Schema도 내보낸다 |
| 시계 제어 | 날짜 인자 주입 | `libfaketime`, sinon fake timers | Postgres `now()`와 시계가 갈라진다 |

## 넣지 말 것 (What NOT to add)

- 앱 안의 AI SDK(`@anthropic-ai/sdk` 등): 에이전트는 개발 세션에서 도는 도구다. 앱에 넣으면 키·비용·개인정보 경로가 생긴다.
- 테스트 하네스 프레임워크 추가(Cypress, Stagehand, browser-use 등): Playwright + `/browse`로 충분.
- 기능 플래그 SaaS·SDK 일체, 플랜/라이선스 개념.
- 프리셋 마켓·공유 기능, 프리셋 편집 전용 화면: 파일 입출력 + 기존 설정 화면이면 된다(「또 너무 많이 만드는 것」 방지).
- 중앙 시계 개조(51곳)는 시험이 요구할 때까지 하지 않는다.

## 업그레이드 안 함

`@playwright/test` 1.63.0 → 1.65.2는 이번 능력에 필요한 기능이 없어 올리지 않는다(CI 전체 E2E 위험 대비 이득 없음). `zod`·`drizzle-orm`(npm 최신 0.45.4, 설치 0.45.2)도 건드리지 않는다.

## Installation

```bash
# 새 의존성 없음.
# (보류) 직원·거래처 수십 건 이상이 필요해질 때만, 사용자 승인 후:
# pnpm add -D @faker-js/faker
```

## 통합 지점 (기존 코드와 만나는 곳)

| 위치 | 변경 성격 |
|------|-----------|
| `domain/settings/keys.ts` | `modules.*` 불리언 키 추가(namespace 「기능」), 각 키는 서버가 읽어야 한다(registry-coverage 테스트) |
| `domain/certs/feature.ts` 패턴 → `domain/modules/` | 모듈명 → 메뉴 접두어·라우트·알림 규칙 매핑 + `isModuleEnabled`/`withModuleMenusGated` |
| `app/(app)/layout.tsx`, `admin/page.tsx` | 메뉴 게이트 호출 (cert와 같은 자리) |
| `domain/settings/export.ts` | `afterApply` 훅 재사용. `SCHEMA_VERSION`은 설정 구역 형식 그대로 두고 프리셋 봉투에 `presetVersion`을 따로 둔다 |
| `domain/seed/`(role-defaults·index) | 시드의 PLANT8 이름("경영관리본부" 등)을 프리셋 데이터로 이동(분리 단계) |
| `scripts/demo-data.ts` | PLANT8 접두어·`@plant8-demo.test` 이메일을 중립 이름으로, 시나리오 일자 진행 추가 |
| `playwright.config.ts` | `trial` 프로젝트 + trace 설정 추가(기존 프로젝트의 testIgnore는 건드리지 않는다 — `playwright-config.test.ts`가 고정) |
| `docs/trial/` | 지시서·실행 기록(문서만 → 게이트 없음) |

## 신뢰도와 한계

| 항목 | 신뢰도 | 근거 |
|------|--------|------|
| 새 의존성 불필요 | HIGH | 리포 코드 직접 확인(export.ts, keys.ts, certs/feature.ts, demo-data.ts, playwright.config.ts) |
| Playwright Test Agents 동작·산출물 | HIGH(1.65.2 소스) / 1.63.0은 직접 보지 않음 — **미확인** | npm 패키지를 내려받아 `lib/agents/generateAgents.js`·`lib/program.js` 확인 |
| zod 4.6.7 `z.toJSONSchema` | HIGH(타입 정의 존재) — 실행 결과는 미확인 | 패키지 내 `v4/core/json-schema-generator.d.ts` |
| faker 10.6.0 `ko` 로케일 | HIGH | 패키지 안 `dist/locale/ko.js` 확인 |
| 버전 번호(playwright 1.65.2, faker 10.6.0, drizzle-seed 0.3.1, openfeature 1.23.0, @playwright/mcp 0.0.86, @playwright/cli 0.1.25) | HIGH | 2026-12-05 npm 레지스트리 조회 |
| `page.clock` 범위 등 Playwright 공식 문서 내용 | LOW — **미확인** | playwright.dev·zod.dev·fakerjs.dev가 이 세션 네트워크에서 열리지 않아 공식 문서를 읽지 못했다. Context7·`research-plan` 시임도 쓰지 못했다. 위 근거는 패키지 소스·리포 코드·npm 조회다 |
| 시계(시간 경과) 처리 방식 | LOW | 계획 단계에서 날짜 의존 흐름 목록을 만들어 확정해야 한다 |

## Sources

- 리포: `/home/user/ERP_PLANT8_260917/domain/settings/{export,keys,registry}.ts`, `domain/certs/feature.ts`, `scripts/demo-data.ts`, `scripts/settings-import.ts`, `playwright.config.ts`, `lib/dates.ts`, `package.json`, `docs/ARCHITECTURE.md`
- 참고 노트: `/mnt/project-files/generalization-proposal/notes/{A-domain,B-org-perm,C-money-infra}.md`
- npm 패키지 소스(내려받아 확인): `playwright@1.65.2`(`lib/program.js`, `lib/agents/generateAgents.js`), `zod@4.6.7`, `@faker-js/faker@10.6.0`
