# Phase 12: 기준 정리 - Research

**Researched:** 2026-12-06 (측정 기준 커밋 `9880002`, `git rev-parse --short HEAD`)
**Domain:** 문서·실측 페이즈(애플리케이션 코드 변경 없음) — v1.0 보관본 실측 표, 회사 전제 문구 정정, 서버 두 벌 월 비용 확인
**Confidence:** MEDIUM — 저장소 안의 사실은 직접 읽어 HIGH, 비용 숫자는 이 세션에서 청구 자료를 읽지 못해 LOW(추정)

> 표기: `[VERIFIED: 경로:줄]`은 이 세션에서 그 파일을 열어 읽었다는 뜻이다. `[CITED: …]`은 문서·외부 자료 인용, `[ASSUMED]`는 확인 못 한 추정이다. 확인하지 못한 것은 「확인 못 함」으로 적었다.

<user_constraints>
## User Constraints (from CONTEXT.md)

CONTEXT.md는 없다(`/gsd-discuss-phase` 미실행). 사용자 결정은 REQUIREMENTS.md·ROADMAP.md·CEO 검토 문서에 이미 잠겨 있어 그대로 옮긴다.

### Locked Decisions
- BASE-01 (`.planning/REQUIREMENTS.md:16`): 「ROADMAP 진행 표와 실제 코드가 어긋난 곳을 실측해 맞춘다. 「지금 어디까지 되는가」가 한 표로 적혀 있고, 써 보기 흐름의 각 구간이 「있음 / 없음」으로 표시된다. 같은 표에 PLANT8의 회사·조직 이름에 묶여 다른 회사에서는 흐름을 막는 곳(예: … `domain/seed/fund-scope.ts:34`)을 코드 위치와 함께 적는다(2026-12-05 /plan-ceo-review, 사용자 카드 「먼저 조사하고 막는 곳만 풂」)」
- BASE-02 (`REQUIREMENTS.md:17`): 「PROJECT.md와 운영 문서에 남은 회사 전제 문구(회사 GCP 호스팅, 인트라넷 전환, 전환일, 회사 Google 메일 발송)를 지금 사실(개인 GCP, PLANT8 미도입)에 맞게 고친다. 대상: `.planning/PROJECT.md`, `.planning/STATE.md`, `TODOS.md`, `docs/CUTOVER.md`, `docs/OPERATIONS.md`. 지난 검토 기록(`docs/designs/`, `docs/research/`, `docs/inputs/`, v1.0 보관본)은 그때의 기록이라 고치지 않는다.」
- BASE-03 (`REQUIREMENTS.md:18`): 「운영·스테이징 서버 두 벌의 실제 월 비용을 확인해 사용자에게 보여 주고, 운영 서버를 둘지 내릴지 사용자 결정을 받는다(2026-12-05 사용자 카드 「비용 확인 뒤 정함」). 결정 전에는 그대로 둔다」
- 범위 고정(`ROADMAP.md:30`): PLANT8에는 도입하지 않는다 · 공개 데모 없음 · 한국·원화 전용 · 날짜·기한은 계획 뒤에 정한다.
- Phase 12는 코드가 바뀌지 않는다(Post-build 게이트 없음) (`ROADMAP.md:62`). 서버를 내리는 일은 사용자 결정과 지시가 있을 때만 한다.

### Claude's Discretion
- 표를 둘 위치·형식, 측정 방법(수작업 표 vs 스크립트), 비용 확인 경로와 대체안 설계, 문구 정정의 구체적 표현.

### Deferred Ideas (OUT OF SCOPE)
- 이름에 묶인 곳을 실제로 푸는 일은 Phase 14 TRY-08(흐름을 막는 것만). Phase 12는 찾아 적기만 한다.
- 새 코드 이름 금지 검사는 Phase 13 PL-07. PLANT8 글자·기본 자료 분리는 Phase 16.
- 두 번째 가짜 회사, README (`docs/designs/erp-v2.0-roadmap-ceo-review-261205.md:52-53`).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| BASE-01 | 진행 표 실측 + 흐름 구간 있음/없음 + 이름에 묶인 곳 | §A 29개 폴더 1차 집계, §B 흐름 7구간 근거, §C 이름 묶임 분류 |
| BASE-02 | 5개 문서의 회사 전제 문구 정정 | §D 문구 위치와 대체안, 시험이 고정한 문구(§D.3), `.planning/` 편집 경로(§D.4) |
| BASE-03 | 두 서버 월 비용 확인 + 사용자 결정 | §E 청구 조회 불가 확인, 대체 경로·자원 목록·추정 |
</phase_requirements>

## Summary

세 요구사항 모두 코드를 건드리지 않고 끝낼 수 있다. BASE-01은 읽기 전용 명령 몇 줄로 29개 폴더의 PLAN·SUMMARY·VERIFICATION을 센 값이 이미 아래 §A에 1차로 나와 있어, 스크립트 파일을 더할 이유가 없다(스크립트를 더하면 코드 PR이 되어 `/review`가 붙는다). 표는 마크다운 한 장으로 쓰고 재현 명령을 같은 파일에 적는다. 흐름 7구간은 모두 화면 경로와 도메인 함수가 확인됐고, 「없음」이 나온 구간은 한 곳(`/pnl` 목록, `app/(app)/pnl/page.tsx:31`)과 정산 승인 순간 손익 값 보관(Phase 13이 만들 것)뿐이다. 이름 묶임은 런타임 판정이 아니라 **시드 시점의 이름 조회 4곳**(`domain/seed/{fund-scope,approvals-leave,expenses,settlements}.ts`)이 핵심이고, 런타임은 설정에 저장된 uuid만 읽는다.

BASE-02에서 가장 큰 함정은 문서가 시험에 고정돼 있다는 점이다. `test/unit/docs-limits.test.ts`가 `docs/OPERATIONS.md`를 정확히 300줄 이하(지금 300줄)로, `docs/CUTOVER.md`의 절 머리·`2027-01-04`·`경영관리본부` 같은 낱말을 고정한다. 그래서 문구를 지우거나 줄을 늘리면 다음 코드 PR에서 단위 시험이 빨개진다. 안전한 길은 CUTOVER.md 맨 위에 「PLANT8 미도입 — 이행하지 않는 보관 절차」 안내를 얹고(고정 낱말은 두되 문맥으로 사실을 바로잡음), OPERATIONS.md는 줄 수를 늘리지 않고 같은 줄을 고치는 것이다. `docs/OPERATIONS.md` 변경은 `ci.yml` paths에 다시 포함돼 있어 CI가 돈다.

BASE-03은 이 세션에서 청구 자료를 **읽을 수 없다**: `gcloud billing projects describe`가 `UNAUTHENTICATED / CREDENTIALS_MISSING`으로 실패했다(§E.1). 그래서 (a) 사용자가 폰에서 청구 보고서를 열어 합계를 읽어 주고, (b) 저장소 설정(Cloud SQL `db-f1-micro` 2대, Cloud Run `min-instances=0`)에서 뽑은 자원 목록으로 추정치를 함께 보여 주는 두 갈래로 간다. 추정은 반드시 「추정」 표시를 붙인다. 두 서버를 가르는 비용은 청구 보고서만으로 깔끔히 안 갈릴 수 있어(두 DB가 같은 사양) 합계 실측 + 구조 분해 추정으로 보여 주는 것이 정직하다.

**Primary recommendation:** 두 플랜으로 간다 — 12-01(BASE-01 표 + BASE-02 문구 정정, `.md`만 바뀌는 문서 PR, 게이트 없음·CI 초록 필요), 12-02(BASE-03 비용 제시 + 사용자 결정 체크포인트, 결정 전 서버는 그대로). 표는 `.planning/phases/12-base-cleanup/12-BASELINE.md`에 둔다.

## Architectural Responsibility Map

이 페이즈는 화면·서버 기능이 아니라 문서와 측정이다. 계층 대신 「누가 근거를 내는가」로 적는다.

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| 진행 표 실측(폴더 개수) | 읽기 전용 셸 명령(세션) | — | 파일 개수만 세므로 코드 동작은 보장 못 함(ROADMAP.md:61도 같은 한계를 적음) |
| 흐름 구간 있음/없음 | 코드 판독(화면 경로 + 도메인 함수) | 실행 확인은 Phase 14 | 이 페이즈는 「코드에 있다」까지만. 돌아가는지는 써 보기가 확인 |
| 이름 묶임 목록 | 코드 판독(grep + 해당 줄 Read) | Phase 14 TRY-08 | 막는지는 돌려 봐야 안다 — 정적 판독은 「막을 수 있음」까지 |
| 문구 정정 | 문서 편집(GSD 세션 안) | 시험 고정 문구 확인 | `.planning/`은 GSD 스킬 세션에서만(§D.4) |
| 서버 비용 | 사용자 콘솔(청구 보고서) | 저장소 자원 목록 기반 추정 | 세션은 청구를 못 읽음(§E.1) |

## Standard Stack

외부 패키지를 설치하지 않는다. 쓰는 도구는 이미 있는 것뿐이다.

### Core
| 도구 | 용도 | 비고 |
|------|------|------|
| `ls`·`find`·`grep`·`wc` | 폴더 개수·문구 검색 | 읽기 전용. 이 세션에서 §A 집계를 이렇게 냈다 |
| GSD 세션(`/gsd-execute-phase`) | `.planning/` 파일 편집의 합법 경로 | `plant8-rule-guard.sh:746-755`가 `gsd-` 스킬 기록이 없으면 경고 |
| `pnpm vitest run test/unit/docs-limits.test.ts` | 문서 고정 시험 | 이 세션에는 `node_modules`가 없어 돌리지 못함(§Environment) |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| 수작업 표 + 재현 명령 문단 | `scripts/` 읽기 전용 스크립트 | 스크립트는 `.ts`/`.sh`라 코드 PR이 되어 `/review` 게이트가 붙는다(`plant8-skill-gate.sh:242-244`: 문서만 = `*.md`). 폴더 29개를 한 번 세는 일이라 불필요 |

**Installation:** 없음.

## Package Legitimacy Audit

설치하는 외부 패키지 없음 — 감사 대상 0개. (SLOP/SUS 해당 없음)

## Architecture Patterns

### 처리 흐름

```
[v1.0 보관본]                              [현재 코드 (HEAD 9880002)]
 v1.0-ROADMAP.md 진행 표/체크박스 ──┐        app/(app)/<route>/page.tsx ─┐
 v1.0-phases/*/ PLAN·SUMMARY·VERIF ─┼─ 대조 ─ domain/<module>/index.ts:줄 ─┼─► 12-BASELINE.md (표 3장)
 REQUIREMENTS BASE-01 요구 열 ──────┘        domain/seed/*.ts 이름 조회 ───┘      │
                                                                                   ├─► Phase 13 계획(손익 재료 있음?)
[문서 5개 문구 목록 §D] ── GSD 세션에서 정정 ── docs-limits 시험 고정 확인 ─────────┤
                                                                                   └─► Phase 14 계획(TRY-08 대상)
[사용자 콘솔 청구 보고서] ─┐
[저장소 자원 목록 §E.3]  ──┴─► 비용 표(실측/추정 구분) ─► 사용자 결정 체크포인트 ─► 결정 기록(결정 전 서버 그대로)
```

### 권장 산출물 구조
```
.planning/phases/12-base-cleanup/
├── 12-RESEARCH.md        # 이 문서
├── 12-BASELINE.md        # 표 A(폴더 실측) · 표 B(흐름 7구간) · 표 C(이름 묶임) · §비용·결정  ← Phase 13·14가 읽는 정본
├── 12-01-PLAN.md / 12-01-SUMMARY.md   # BASE-01 + BASE-02
└── 12-02-PLAN.md / 12-02-SUMMARY.md   # BASE-03 (사용자 체크포인트)
```

### 패턴: 측정 기준 고정
**What:** 표 머리에 `측정 커밋 <sha> · 측정일`을 적고, 모든 `파일:줄`은 그 커밋 기준이라고 밝힌다. 줄 번호는 이후 변경으로 밀리므로 Phase 13·14가 인용할 때 다시 확인한다.
**When to use:** 표 B·C의 모든 코드 위치.

### Anti-Patterns to Avoid
- **파일 개수를 완성도로 읽기:** SUMMARY가 15개 있어도 VERIFICATION이 `gaps_found`면 끝난 것이 아니다(05, 07). 표에는 개수와 VERIFICATION 상태를 따로 적는다.
- **frontmatter 상태만 옮기기:** VERIFICATION은 frontmatter `status:`와 본문 `**Status:**`가 다른 폴더가 있다(§A 주). 둘 다 적는다.
- **v1.0 보관본 고치기:** `.planning/milestones/**`는 읽기만 한다(ROADMAP.md:5, BASE-02).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| 폴더별 개수 | 집계 스크립트 파일 | 이 문서 §A 재현 명령(표 파일에 문단으로) | 스크립트 = 코드 PR = `/review` 게이트 |
| 월 비용 계산기 | 비용 추정 스크립트 | 청구 보고서 실측 + 손계산 표 | 스크립트는 공개 단가가 바뀌면 틀린다. 추정은 표에 근거 줄과 함께 |
| 문구 정정 일괄 치환 | `sed -i` 전체 치환 | 줄 단위 수동 편집 | 역사 기록 줄(결정 로그)은 지우지 않고 「대체됨」 표시만 해야 한다 |

**Key insight:** 이 페이즈의 위험은 기술이 아니라 「정정이 역사를 지우거나, 고정 시험을 깨뜨리거나, 추정을 실측처럼 보이게 하는 것」이다.

## A. BASE-01 표 A — v1.0 폴더 실측 (질문 1)

**옛 진행 표 위치:** `.planning/milestones/v1.0-ROADMAP.md:1487-1507`(「## Progress」 표 14행) `[VERIFIED: v1.0-ROADMAP.md:1492-1507]`. 표에 행이 있는 페이즈는 1·2·3·4·04.1·04.2·04.4·5·6·7·8·9·10·11뿐이다. 04.3·04.5·04.6·06.x·07.x는 표에 행이 없고 「Phase Details」 제목(`:380, :573, :660, :868 …`)과 플랜 체크박스(`- [x] NN-NN-PLAN.md`)에만 있다. 폴더는 29개(`ls .planning/milestones/v1.0-phases | wc -l` = 29, `[VERIFIED: 이 세션 실행]`).

**1차 집계** (측정 커밋 `9880002`, `find <폴더> -maxdepth 1 -name '*-PLAN.md'` 등. 「옛 체크박스」는 v1.0-ROADMAP.md 상세 절의 `[x]`/`[ ]` 개수):

| 폴더 | 옛 진행 표 | 옛 체크박스 | PLAN | SUMMARY | VERIFICATION 파일 | frontmatter `status:` |
|---|---|---|---|---|---|---|
| 01-deploy-skeleton-login | 8/8 Complete | x8 | 8 | 8 | 1 | human_needed |
| 02-design-system-app-shell | 8/8 Complete | x8 | 8 | 8 | 1 | passed |
| 03-permissions-settings-masters | 7/7 Complete | x7 | 7 | 7 | 1 | passed |
| 04-project-quote-ledger | 44/44 Complete | x44 | 44 | 44 | 1 | passed |
| 04.1-approvals-leave | 7/7 Complete | x7 | 7 | 7 | 1 | passed |
| 04.2-notify-holidays-foundation | 15/15 Complete | x15 | 15 | 15 | 1 | passed |
| 04.3-qr-certificate-intake | 표에 없음(목록 `[ ]`) | x17 | 17 | 17 | 0 | — |
| 04.4-restore-rehearsal-and-login-status | 6/6 Complete | x6 | 6 | 6 | 1 | passed |
| 04.5-custom-field-admin | 표에 없음 | x9 | 9 | 9 | 0 | — |
| 04.6-a | 표에 없음 | x32 | 33 | 32 | 0 | — (04.6-32는 SUMMARY 없음, 04.6-33은 있음) |
| 05-expense-approval-leave | 0/15 Planned | open15 | 15 | 15 | 1 | gaps_found |
| 06-payment-evidence-cards | 38/38 In Progress | x38 | 38 | 38 | 1 | human_needed |
| 06.1-evidence-bulk-intake | 표에 없음 | x16 | 16 | 16 | 1 | passed |
| 06.2-view-scope | 표에 없음 | x12 | 12 | 12 | 1 | passed |
| 06.3-leave-overlap-holiday | 표에 없음 | x3 | 3 | 3 | 1 | passed |
| 06.4-admin-cap | 표에 없음 | x4 | 4 | 4 | 1 | passed |
| 06.5-payment-followup | 표에 없음 | x11 | 11 | 11 | 1 | passed |
| 06.6-withdraw-guard | 표에 없음 | x1 | 1 | 1 | 1 | passed |
| 07-schedule-notify-audit | 0/TBD Not started | open28 | 28 | 28 | 1 | gaps_found |
| 07.1-carryover-followup | 표에 없음 | x20 | 20 | 21 | 1 | passed (`07.1-06b`는 SUMMARY만 있고 PLAN 없음) |
| 07.2-new-features | 표에 없음 | open6 x13 | 19 | 19 | 0 | — |
| 07.3-management-fund-scope | 표에 없음 | x4 | 4 | 4 | 0 | — |
| 07.4-document-print | 표에 없음 | open3 | 3 | 3 | 0 | — |
| 07.5-custom-fields-rollout | 표에 없음 | open5 | 5 | 5 | 0 | — |
| 07.6-revenue-archive | 표에 없음 | open1 | 1 | 1 | 0 | — |
| 08-cutover | 3/8 In Progress | open5 x3 | 8 | 4 | 0 | — (옛 표 3 ≠ SUMMARY 4) |
| 09-project-pnl | 0/TBD | — | 0 | 0 | 0 | — (CONTEXT·DISCUSSION-LOG 2개뿐) |
| 10-team-pnl-goals-incentive | 0/TBD | — | 0 | 0 | 0 | — |
| 11-other-income-certificate | 0/TBD | — | 0 | 0 | 0 | — |

`[VERIFIED: find/grep 실행 결과, 이 세션]` frontmatter 값은 각 `*-VERIFICATION.md`의 첫 `^status:` 줄이다.

**어긋남 후보(표에 실측값을 적을 곳):** 05(0/15 ↔ SUMMARY 15 + `gaps_found`), 07(0/TBD ↔ SUMMARY 28 + `gaps_found`), 06(In Progress ↔ 38/38 + `human_needed`), 07.2·07.4~07.6(체크박스 미완 ↔ SUMMARY 플랜 수만큼), 08(3/8 ↔ SUMMARY 4), 04.6(PLAN 33 ↔ SUMMARY 32), 07.1(PLAN 20 ↔ SUMMARY 21), 01(표 Complete ↔ VERIFICATION `human_needed`).

**주의 — VERIFICATION 상태가 두 곳에서 갈린다:** frontmatter `passed`인데 본문 `**Status:**`/`**상태:**`가 `human_needed`인 폴더가 있다(04.2, 06.1, 06.5, 06.6). 04.4 VERIFICATION은 스스로 「frontmatter passed / 본문 human_needed (불일치)」를 적었다 `[VERIFIED: 04.4-VERIFICATION.md frontmatter previous_status]`. 표에는 두 값을 모두 적고, 열 이름을 「frontmatter / 본문」으로 나눈다.

**「코드 위치」열(실측의 핵심):** SUMMARY 개수는 코드 동작을 증명하지 않는다. 페이즈마다 대표 코드 위치 1~2곳을 적는다. 흐름과 겹치는 05·06·07·09 구간은 §B 값을 재사용하고, 나머지는 실행 때 `grep`으로 한 곳씩 정한다(1차 후보는 §B와 `ls domain/`, `ls "app/(app)"` 결과).

**스크립트 vs 수작업 권고: 수작업 표 + 재현 명령.** 폴더 29개를 한 번 세는 일이고, 표에 아래 명령을 문단으로 남기면 누구나 다시 센다. 스크립트 파일을 더하면 PR이 코드 PR이 되어 `/review` 게이트가 붙는다(CLAUDE.md §4 「코드: `/review`」, 훅은 `*.md`만 문서로 본다 `plant8-skill-gate.sh:242-244`). 스크립트가 꼭 필요해지는 경우는 「표를 CI가 매번 다시 대조」할 때뿐이며 이 페이즈 요구에 없다.

```bash
# 재현 명령(읽기 전용) — 12-BASELINE.md 문단에 그대로 적는다
cd .planning/milestones/v1.0-phases
for d in */; do d=${d%/}
  p=$(find "$d" -maxdepth 1 -name '*-PLAN.md' | wc -l)
  s=$(find "$d" -maxdepth 1 -name '*-SUMMARY.md' | wc -l)
  v=$(find "$d" -maxdepth 1 -iname '*VERIFICATION*.md' | wc -l)
  echo "$d plan=$p summ=$s verif=$v"
done
grep -m1 -E '^status:' */*VERIFICATION*.md          # frontmatter 상태
grep -nE '^\*\*(Status|상태):\*\*' */*VERIFICATION*.md # 본문 상태
```

**작업 크기:** 표 A 29행(기계적), 코드 위치 열 채우기가 가장 길다. 1개 플랜 안의 1~2 태스크.

## B. BASE-01 표 B — 써 보기 흐름 7구간 (질문 2)

모든 경로와 함수는 이 세션에서 열어 줄 번호를 확인했다. 「있음」은 코드에 구현이 있다는 뜻이고, 실제로 끝까지 도는지는 Phase 14가 확인한다.

| # | 구간 | 화면 경로 | 주요 함수(파일:줄) | 판정 1차 | 실행 때 채울 증거 |
|---|---|---|---|---|---|
| 1 | 프로젝트 등록 | `app/(app)/projects/page.tsx` + `project-form.tsx:116`(`createProjectAction`) | `createProject` `domain/projects/index.ts:669`, 액션 `app/(app)/projects/actions.ts:58` | 있음 | 등록 폼 필수 칸, 번호 채번 |
| 2 | 견적 | `app/(app)/projects/[id]/page.tsx`(견적 표) | 저장 액션 `projects/actions.ts:185` `saveProjectLedgerAction` → `saveProjectLedger` `domain/projects/ledger.ts:158` → `saveQuoteLines` `domain/quotes/lines.ts:2048`; 차수 `createRevisionFromCurrent` `domain/quotes/revisions.ts:72`; 고객 승인 `setCustomerApproval` `revisions.ts:180`(액션 `projects/actions.ts:375`) | 있음 | 견적 줄 실행가·승인 차수 |
| 3 | 지출결의 | `app/(app)/expenses/new/page.tsx`, `expenses/[id]/page.tsx` | `createExpenseFromLines` `domain/expenses/index.ts:777`(액션 `expenses/actions.ts:64`), 제출 `submitExpense` `index.ts:1186`(액션 `actions.ts:163`) | 있음 | 줄 → 문서 변환 |
| 4 | 결재 | `app/(app)/approvals/page.tsx` | `submitDocument` `domain/approvals/index.ts:328`, `approveDocument` `:715`(액션 `approvals/actions.ts:39`), 폴백 `FALLBACK_ROLE_ID` `:84` | 있음 | 결재선 3단 담당 존재 여부(§C) |
| 5 | 지급·증빙 | `app/(app)/expenses/[id]/page.tsx`(`payment-section.tsx`), `expenses/(list)/page.tsx`, `expenses/evidence/page.tsx` | `completeExpensePayment` `domain/payments/index.ts:489`(액션 `expenses/[id]/actions.ts:38`), 증빙 `requestEvidenceUpload` `domain/evidence/index.ts:375`·`completeEvidenceUpload` `:450` | 있음 | 자금 권한 게이트(§C-1) |
| 6 | 정산 결재 | `app/(app)/projects/[id]/settlement/page.tsx` | `submitSettlement` `domain/settlements/index.ts:396`(액션 `projects/actions.ts:330`), 미결 점검 `domain/pre-settle-check/index.ts` | 있음 | 정산 승인 순간 손익 값 보관 칸은 확인 못 함(Phase 13 몫) |
| 7 | 손익 | 프로젝트 상세 손익 절 `projects/[id]/page.tsx:172`; **`/pnl`은 빈 목록** `app/(app)/pnl/page.tsx:31` | `loadProjectProfit` `domain/projects/index.ts:549` → `summarizeProjectProfit` `domain/projects/profit-summary.ts:10`(기준 − 실행가) | 상세 있음 / `/pnl` 목록 **없음** | 증빙액·승인액 우선순위 없음(`profit-summary.ts:3-4`) |

`[VERIFIED: 각 파일:줄을 grep/Read로 확인 — projects/index.ts:669, ledger.ts:158, lines.ts:2048, revisions.ts:72·180, expenses/index.ts:777·1186, approvals/index.ts:84·328·715, payments/index.ts:489, evidence/index.ts:375·450, settlements/index.ts:396, profit-summary.ts:10, pnl/page.tsx:31]`

원문(검증용) — `app/(app)/pnl/page.tsx:31`: `<ListEmpty message="표시할 손익 데이터가 없습니다" action={{ label: "프로젝트 보기", href: "/projects" }} />`

**Phase 13 입력 표시:** ROADMAP.md:67은 「손익 재료(견적 줄·지출결의 승인액·증빙액·정산 결재)가 「있음」이어야 한다」를 요구한다. 위 표대로면 4재료 모두 있음이다. 「없음」은 `/pnl` 목록과 정산 승인 순간 손익 보관이며 둘 다 Phase 13이 만드는 것이라 계획을 막지 않는다 — 단 정산 스냅샷 칸 유무는 **확인 못 함**(이 페이즈 범위 밖, Phase 13 계획 전 조사).

## C. BASE-01 표 C — PLANT8 이름에 묶인 곳 (질문 3)

범위: `domain repositories lib app ui db scripts` (+ `public`, `infra`), 마이그레이션 제외. 패턴 `경영관리본부|기획본부|PLANT8|플랜트8`. 합계 **61줄** `[VERIFIED: grep 실행, 이 세션]`. 마이그레이션(`db/migrations`)은 0건, 테스트(`test/`)는 별도 115파일·267줄.

### 분류와 개수 (측정 커밋 `9880002`)

| 분류 | 줄 수 | 대표 위치 |
|---|---|---|
| **흐름을 막을 수 있음** — 시드 때 이름으로 본부를 찾아 설정 uuid를 채움 | 4 | `domain/seed/fund-scope.ts:34`, `approvals-leave.ts:15`, `expenses.ts:21`, `settlements.ts:9` |
| 설정 기본값 — 시드가 만드는 본부·팀 이름 | 3 | `domain/seed/index.ts:165-166`(「기획본부」「경영관리본부」·팀 2개), `:332`(`findOrgUnitByName(viewer, "기획본부")`) |
| 화면·인쇄·메일 글자 | 14 | `app/layout.tsx:8-9`, `ui/shell/TopBar.tsx:174`, `ui/auth-frame/AuthFrame.tsx:10`, `app/print/_frame/company-line.ts:26`, `app/print/_frame/print-frame.module.css:13`, `app/print/certs/[id]/print-sheet.tsx:73·132·154`, `app/c/[token]/intake-flow.tsx:164·189·223·254`, `domain/certs/consent.ts:26` |
| 서버 자원 이름·스크립트 | 5 | `scripts/bootstrap-gcp.sh:100·115·120·125`(표시 이름), `scripts/gsd-relativize.sh:5`(경로 주석) — `plant8-` 접두어는 Phase 16 DET-01도 그대로 두기로 함(ROADMAP.md:119) |
| 주석 | 35 | `domain/permissions/menus.ts`, `info-items.ts`, `settings/keys.ts` 등 |
| 테스트 | 267줄/115파일 | 별도 집계 — 흐름과 무관, PL-07 검사 범위 정할 때 참고 |

(26줄 = 주석이 아닌 줄, 35줄 = 주석만. 합 61. 줄머리 `//`·`*`로 자동 분류했고 경계 사례는 수동 확인 못 함.)

### C-1. 「흐름을 막을 수 있음」 4곳 — 동작 판독

시드 코드는 이름으로 본부를 한 번 찾아 그 uuid를 설정에 넣는다. 주석이 이를 밝힌다: `domain/seed/fund-scope.ts:28-29` 「이름 조회는 시드 1회뿐이다(approvals-leave.ts와 같은 꼴) — 런타임 판정은 설정 uuid만 본다」 `[VERIFIED: fund-scope.ts:28-34]`.

```ts
// domain/seed/fund-scope.ts:34
const mgmt = await findOrgUnitByName(viewer, "경영관리본부");
// domain/seed/approvals-leave.ts:15, expenses.ts:21, settlements.ts:9 도 같은 호출 한 줄
```

`findOrgUnitByName`을 부르는 곳은 시드 파일뿐이다(`domain/seed/index.ts:309·332`, 위 4파일; `app/`·`lib/`·`repositories/`에는 호출처 없음 — grep 확인).

영향 사슬(정적 판독, 돌려 보지 않음):
1. **결재선 3단**(연차·지출결의·정산 결재): 설정 `approval_route.*.step3.org_unit_id`가 비면 `resolveStepScope`가 `scopeTargetId=null`을 돌려주고(`domain/approvals/index.ts:181-183`), `resolveHolders`는 대상 id가 null이면 후보 0명으로 본다(`domain/approvals/route.ts:136`). 3단이 빈 자리가 되면 폴백 `role-ceo` 보유자에게 간다(`route.ts:239`, `FALLBACK_ROLE_ID` `approvals/index.ts:84`). 대표가 없으면 `no_fallback_holder`로 막힌다(`route.ts:256-257`).
2. **자금 기능**(증빙 등록·지급·구매·조정·예산·매출 정산 8키): `FUND_DIVISION_ORG_UNIT` 설정이 비면 「자금 기능은 회사 전체 계급만 쓴다(fail-closed)」 `[VERIFIED: domain/settings/keys.ts:1428-1429]`. 조직 이름이 다른 회사에서 시드가 이름을 못 찾으면 `log.warn("seed.fund_division_missing")`만 남기고 넘어간다(`fund-scope.ts:35`).
3. **그런데 새 DB에서는 이름을 찾는다:** `domain/seed/index.ts:165-166`이 「기획본부」「경영관리본부」와 팀 「기획1팀」「경영관리팀」을 먼저 만든다. 그래서 가짜 회사 DB에서도 조회는 성공하지만 **그 본부는 가짜 회사 사람이 없는 빈 본부**이고, 결재 3단·자금 게이트가 그 빈 본부를 가리킨다. 가짜 회사의 경영관리 사람을 이 본부 소속으로 두거나 관리자 화면(`/admin/settings?group=권한`, `app/(app)/admin/permissions/page.tsx:62`)에서 설정을 바꿔야 한다. 현재 `scripts/demo-data.ts:80-83`은 「경영관리 담당 — 결재선 3단 = 경영관리본부의 본부 책임자라 본부 책임자 계급으로 경영관리팀에 둔다」로 이 이름에 맞춘다.
4. **실제로 막히는지:** 확인 못 함 — 이름이 다른 조직에서 돌려 본 적이 없다(CEO 검토 문서도 같은 상태: `docs/designs/erp-v2.0-roadmap-ceo-review-261205.md` 「확인 못 함」). 표에는 「정적 판독: 막을 수 있음 / 실행 확인: Phase 14」로 적는다.

### C-2. 이름은 아니지만 같은 종류의 묶임(표에 별도 행으로 권장)
- 폴백 계급 상수 `FALLBACK_ROLE_ID = "role-ceo"` `domain/approvals/index.ts:84` — 계급 id(구조 키)이지 회사 이름은 아님. 분류: 설정 기본값(Phase 16 DET-02 대상).
- 계급 id를 설정 기본값으로 박은 12곳(`domain/settings/keys.ts:572·614·657·698·920·963·1006·1047·1476·1518·1561·1602`), `domain/certs/review.ts:39`(`roleId === "role-ceo"`) — 구조 id, 분류: 설정 기본값.
- 시드 계급 5종 이름 「대표·본부 책임자·팀장·사원·시스템 관리자」 `domain/permissions/roles.ts:46-50`(이름은 화면에서 변경 가능, id는 영구 — `roles.ts:30-32` 주석).
- 견본 이메일 `…@plant8-demo.test` `scripts/demo-data.ts:63·86·289` — 가짜 회사 만들기(TRY-01)가 바꿀 곳.
- `경영관리` 단독 낱말(본부 없이) 비주석 줄 `domain` 18줄·`app` 22줄 — 기능 이름이라 이름 묶임이 아니라고 보되 개수만 기록(`[VERIFIED: grep]`).

### C-3. 표 C 열 권장
`# · 위치(파일:줄) · 읽은 줄 원문 · 분류(막을 수 있음/기본값/글자/테스트) · 영향 가설 · 확인 상태(정적 판독/실행 확인 필요) · 넘길 곳(TRY-08/DET/PL-07)`. 「넘길 곳」 열이 있어야 Phase 14 TRY-08이 「막는 것만 풂」을 실행할 수 있다.

## D. BASE-02 — 문구 목록과 정정 (질문 4)

### D.1 위치 (측정 커밋 `9880002`)

**`.planning/PROJECT.md`** — 12-05에 이미 상당 부분 고쳐져 있다. 남은 것:
| 줄 | 현재 문구 | 판정 | 정정안 |
|---|---|---|---|
| 44 | 「인트라넷 4기능 대체 + 수기 입력 전환(데이터 이전 없음)」 | 제목이 전환을 현재 목표로 말함 | 「(v1.0 목표, 2026-12-05 PLANT8 미도입으로 보관)」 덧붙임 |
| 48 | 「전환 전에 관리자가 손으로 입력한다」 | 전환 전제 | 「관리자가 손으로 입력한다」(전환 언급 삭제) |
| 106-107 | Out of Scope: 「인트라넷 ↔ 새 DB 지속 미러링 — 전환일부터…」 「인트라넷 데이터 이전」 | Out of Scope 목록의 설명이 전환일을 사실처럼 씀 | 「(PLANT8 미도입 — 전환 자체가 없음)」 |
| 175 | 「이메일 발송 = 회사 Google 계정 SMTP … ✓ 확정」 | **현재 사실로 확정 표시** | `~~…~~ ✗ 대체됨(2026-12-05 — 발송 계정은 개인 계정, 사용자 확인 필요)` |
| 183 | 「로그인은 이메일+비밀번호 → 회사 GCP에서 Google 추가 … ✓ 확정」 | 회사 GCP 전제 | 「대체됨(개인 GCP, 회사 Workspace 로그인 해당 없음)」 |
| 95, 148 | 개인 GCP로 옮김(2026-11-25) 이미 사실 반영 | 정정 불필요 | — |
| 102 | PLANT8 미도입 이미 사실 반영 | 정정 불필요 | — |
`[VERIFIED: grep -n + sed 출력, PROJECT.md 줄 1·5·11·35·44·48·95·102·106·107·148·149·175·183]` 121~131(「현재 인트라넷 (대체 대상)」 배경 절)은 v1.0 배경 서술이라 「v1.0 배경(보관)」 소제목 한 줄이면 충분하다고 본다 — 이 판단은 [ASSUMED], 사용자 확인 대상.

**`.planning/STATE.md`** (510줄) — 결정 로그라 **역사 줄을 지우지 않고** 「→ 2026-12-05 대체」를 덧붙인다.
| 줄 | 내용 | 조치 |
|---|---|---|
| 160, 166, 168, 174, 232 | 데이터 이전·인트라넷 전환·회사 GCP 게이트 결정 | 줄 끝 「→ 대체됨(2026-12-05, PLANT8 미도입)」 |
| 165 | 「이메일 = 회사 Google 계정 SMTP」(D5=A) | 대체 표시 + 발송 계정 사실 확인 필요 |
| 176 | 「Phase 1부터 회사 GCP 프로젝트에서 운영, 개인 GCP 단계 삭제」 | 대체 표시(개인 GCP로 이동, 2026-11-25 — PROJECT.md:95 근거) |
| 180 | 「회사 GCP 프로젝트 생성·결제 연결 완료(2026-09-18)」 | 대체 표시 |
| 402 | Blockers: 「[Phase 7]: 회사 Google Workspace SMTP 릴레이 … 확인」 | **현재 차단 항목** — 닫거나 대체 표시(현재 사실이 아님) |
| 508-510 | 「Last session … Stopped at: Completed 08-04-PLAN.md」 | 회사 전제는 아니나 옛 정보. `gsd-tools`가 갱신하는 영역 — 직접 손대지 않는다 |
`[VERIFIED: grep -n .planning/STATE.md]` frontmatter·「Current Position」은 GSD 도구가 관리한다.

**`TODOS.md`**
| 줄 | 내용 | 조치 |
|---|---|---|
| 5-15 | 「Google Workspace SMTP 릴레이 설정 확인」(회사 Google 계정·Workspace 관리자·회사 GCP 다음 주 확보) | 항목 제목·본문을 개인 계정 기준으로 바꾸거나 「PLANT8 미도입으로 해당 없음 — 발송 계정 확정 시 재작성」으로 닫기 |
| 41-47, 69-76, 87-93 | 「Phase 8(전환) 전에 처리」 「전환일 체크리스트」 「전환 전 PITR」 | 「(전환 없음 — 운영 서버를 둘지는 BASE-03 결정)」 덧붙임. PITR 항목(P1)은 운영 서버 결정에 연동 |
`[VERIFIED: grep -n TODOS.md]`

**`docs/CUTOVER.md`** (141줄) — 문서 전체가 전환 런북이다.
| 줄 | 내용 | 조치 |
|---|---|---|
| 1-3 | 제목 「첫 운영 승격 · 전환 런북」 | 맨 위(3행 아래)에 안내 인용 블록: 「PLANT8 미도입(2026-12-05) — §2~§6(전환 준비·전환일·직후·공지)은 이행하지 않는 보관 절차. §0~§1(첫 운영 승격)은 운영 서버를 둘 때만 쓴다」 |
| 60, 79, 84-101, 126-141 | 전환일 `2027-01-04`, 인트라넷 마감·입력 금지 공지 | 본문은 두고 위 안내가 사실을 바로잡는다(시험 고정, §D.3) |
`[VERIFIED: grep -n docs/CUTOVER.md:60,79]` 회사 이름 문구 자체는 없다(「회사」 grep 0건).

**`docs/OPERATIONS.md`** (300줄)
| 줄 | 내용 | 조치 |
|---|---|---|
| 99 | 「첫 운영 승격 · 전환일 순서는 CUTOVER.md」 | 「(전환일 없음)」 한 단어 정도 |
| 165 | `claude-verify-<YYYYMMDD>@plant8.co.kr` 회사 도메인 | 개인 도메인 없는 일반 표기(`claude-verify-<YYYYMMDD>@example.invalid` 등)로 |
| 167-169, 194 | 조직 정책 `iam.disableServiceAccountKeyCreation`이 SA 키를 막는다 | 개인 GCP에서도 그런지 **확인 못 함** — 사용자·`verify.yml check=policies` 결과로 확인 후 정정 |
| 201-203, 240-243 | 「Workspace SMTP 릴레이」 「Workspace 관리자에게 확인할 네 가지」 | 개인 계정 기준(앱 비밀번호·발송 한도)으로. 발송 계정이 무엇인지는 **사용자에게 물어야 한다** |
| 39-45 | 「첫 청구서 확인(D-06)… 2026년 9월분」 | BASE-03 결과를 반영할 자리. 줄 수 늘리지 말 것 |
`[VERIFIED: grep -n docs/OPERATIONS.md]`

### D.2 사실 표현 권고
- **프로젝트 ID 글자를 문서에 적지 않는다.** 두 운영 문서는 「실제 프로젝트 ID·번호·백업 id는 적지 않는다(D-03)」를 머리에 못 박았고(`docs/CUTOVER.md:3`, `docs/OPERATIONS.md:3-5`) PROJECT.md도 ID 없이 「개인 GCP 프로젝트」만 쓴다. 정정 문구는 「개인 GCP 프로젝트(ID는 GitHub 변수 `GCP_PROJECT_ID`)」로 쓴다. 과제 지시문의 `<GCP_PROJECT_ID>`을 문서에 넣으면 D-03 위반이라 계획자가 사용자에게 한 줄로 확인해야 한다(Open Question 2).
- 12자리 숫자는 `OPERATIONS.md`·`CUTOVER.md`에 넣을 수 없다(시험 `/\d{12}/`, §D.3).

### D.3 시험이 고정한 문구 — 정정 때 깨뜨리면 안 되는 것 `[VERIFIED: test/unit/docs-limits.test.ts]`
- `OPERATIONS.md`: **300줄 이하**(지금 정확히 300, `wc -l` = 300) — 줄을 늘릴 수 없다. 포함해야 하는 낱말: `$30`, `db-f1-micro`, `rollback.sh`, `bootstrap-gcp.sh`, `ALERT_EMAIL`, `production`, `account`, `SMTP_HOST`, `GCP_PROJECT_ID`, `Auth Proxy`, `dev-db.sh`, `D-01`, `2,000`, `x-client-ip`, `status.url`, `restore-rehearsal.yml`, `PITR`, `retained-backups-count`, `RESTORE.md`, `CUTOVER.md`(`docs-limits.test.ts:328`).
- `CUTOVER.md`: **200줄 이하**(지금 141, 여유 59줄), 12자리 숫자 없음, 절 머리 순서 `## 0. 선행 조건`~`## 6. 공지 문안` 7개, §2에 `2027-01-04`·`27001`·`경영관리본부` 등(`:340-348`), 표 행 하나 300자 이하, 「검토 \d{4}-\d{2}-\d{2}」·「사용자 카드 \d{4}」 패턴 금지, 「다음 달 첫 영업일」 금지.
- `test/unit/deploy/cutover-workflow.test.ts:268-270`: `cutover.yml`·`confirm_production`·`plant8-prod-db`·`dry-run`·`apply`가 CUTOVER.md에 있어야 한다.
- **함정:** `ci.yml` paths는 `docs/OPERATIONS.md`를 다시 포함하지만 `docs/CUTOVER.md`는 포함하지 않는다(`.github/workflows/ci.yml` paths 목록). 즉 CUTOVER.md만 고친 PR은 CI 없이 머지돼 시험이 깨져도 다음 무관한 코드 PR에서야 빨개진다(ci.yml 주석이 이 위험을 직접 서술). 정정 후 `pnpm vitest run test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts`를 로컬에서 돌린다 — 이 세션에는 `node_modules`가 없어 돌리지 못했다.
- 안내 블록을 CUTOVER.md 맨 위에 얹으면 위 고정 항목을 하나도 건드리지 않는다. 블록 안에 「사용자 카드 2026」 같은 출처 태그를 쓰지 않는다.

### D.4 `.planning/` 편집의 합법 경로
- CLAUDE.md §2 「`.planning/` 수동 편집 금지」의 실제 강제는 경고 훅이다: `plant8-rule-guard.sh:746-755`가 Write/Edit 대상이 `.planning/`일 때, 세션의 스킬 기록에 `gsd-`로 시작하는 스킬이 있으면 통과하고 없으면 경고(`.planning/은 GSD 스킬·gsd-tools로만 바꾼다`)한다 `[VERIFIED: rule-guard.sh:746-755]`.
- 그러므로 `/gsd-execute-phase 12`(또는 `/gsd-quick`)로 실행하면 PROJECT.md·STATE.md 편집은 GSD 플랜 태스크로서 합법이다. 일반 세션에서 `Edit`로 바로 고치지 않는다. STATE.md의 frontmatter·위치·세션 줄은 `gsd_run query state.*` 계열이 갱신하므로 손대지 않고, 결정 로그·Blockers 줄만 플랜 태스크로 고친다. 서브에이전트(executor)가 같은 `session_id`에서 스킬 기록을 공유하는지는 **확인 못 함** — 막히면 경고만 뜨고 막히지는 않는다(경고 훅).
- 제외 경로(고치지 않음): `docs/designs/`, `docs/research/`, `docs/inputs/`, `.planning/milestones/**`. 이 경로는 BASE-02 PR에 한 줄도 나오면 안 된다(§Validation).

## E. BASE-03 — 서버 두 벌 비용 (질문 5)

### E.1 이 세션에서 청구 자료를 읽을 수 있는가 — 아니오
```
$ gcloud auth list      → "No credentialed accounts."
$ gcloud config list    → 프로젝트·계정 없음(proxy 설정만)
$ gcloud billing projects describe <GCP_PROJECT_ID>
ERROR: (gcloud.billing.projects.describe) UNAUTHENTICATED: Request had invalid authentication credentials. …
  reason: CREDENTIALS_MISSING   method: google.cloud.billing.v1.CloudBilling.GetProjectBillingInfo
```
`[VERIFIED: 위 명령 실행, 이 세션]` 읽기 전용 조회 한 건만 시도했고, 자원을 만들거나 바꾸거나 API를 켜지 않았다. BigQuery 청구 내보내기 존재 여부는 `bq`도 같은 인증이 없어 **확인 못 함**. 환경 변수 `CLOUDSDK_AUTH_ACCESS_TOKEN`이 설정돼 있으나 청구 API가 거부했다 — 유효한 사용자 자격이 아니다. 이 세션이 다른 방법으로 우회해 청구를 읽으려 하지 않는다.

### E.2 대체안 (a) — 사용자가 청구 보고서에서 실측
- 콘솔 → 결제 → 보고서. 청구 계정 id가 필요 없는 진입 경로: `https://console.cloud.google.com/billing?project=<프로젝트 ID>` → 연결된 청구 계정 → 「보고서」(Reports). `[ASSUMED]` — URL 형식은 훈련 지식이며 이 세션에서 열어 보지 못했다.
- 설정: 기간 = 직전 완결 월(+ 이번 달 누계), 필터 「프로젝트」 = 개인 프로젝트, **그룹 기준 = 서비스(Service)** 그다음 **SKU**.
- 사용자가 읽어 줄 값: 월 합계, 서비스별(Cloud SQL / Cloud Run / Cloud Storage / Artifact Registry / Secret Manager / Cloud Logging·Monitoring / Cloud Scheduler) 금액.
- **스테이징·운영 분리 한계:** 두 Cloud SQL 인스턴스는 같은 사양(`db-f1-micro`, `infra/names.sh:16`)이라 보고서는 합산 SKU로 나올 가능성이 크다. 인스턴스별 분리는 라벨이 있거나 청구 BigQuery 내보내기(과거분은 소급 안 됨)가 있어야 한다 `[ASSUMED]`. 자원에 라벨을 붙이는 일은 「그대로 둔다」(BASE-03)에 어긋나므로 하지 않는다. 그래서 표는 「합계 = 실측, 두 벌 몫 = 구조 분해(추정)」로 적는다.
- 사용자가 Cloud Shell에서 읽기 전용으로 자원 현황을 붙여 줄 수도 있다: `gcloud sql instances list --format="table(name,settings.tier,settings.dataDiskSizeGb,state)"`, `gcloud run services list --region=asia-northeast3`, `gcloud scheduler jobs list --location=asia-northeast3`.

### E.3 대체안 (b) — 저장소 설정으로 자원 목록과 추정 `[VERIFIED: 파일:줄, 아래 인용]`
| 자원 | 설정(출처) | 환경별 | 비용 성격 |
|---|---|---|---|
| Cloud SQL | `DB_TIER=db-f1-micro`, `DB_VERSION=POSTGRES_16`, `DB_STORAGE_GB=10`, `DB_STORAGE_LIMIT_GB=20`(`infra/names.sh:16-19`); `--edition=ENTERPRISE --storage-type=HDD … --availability-type=ZONAL --backup --retained-backups-count=7 … --no-assign-ip … --deletion-protection`(`scripts/deploy.sh:209-214`) | 2대(`plant8-staging-db`, `plant8-prod-db`) | **유휴여도 상시 과금**(`docs/OPERATIONS.md:33`) |
| Cloud Run 서비스 | `--min-instances=0 --max-instances="$MAX_INSTANCES" --concurrency=80 --cpu=1 --memory=512Mi`(`deploy.sh:648`), `MAX_INSTANCES=3`(`names.sh:20`) | 2개 | 요청 기반, 유휴 0에 가까움 |
| Cloud Run Job | `migrate`·`db-bootstrap`·`seed`·`account`·`purge-certs` 등(`names.sh:35` 주석 열거) | 환경별 | 실행 때만 |
| Cloud Scheduler | `plant8-{env}-notify-tick`(매일 09:00 KST), `plant8-{env}-purge-certs-monthly`(매월 1일 03:00)(`names.sh:32-33`) | 환경당 2 = 4개 | 잡당 소액 |
| GCS 버킷 | 서명 버킷·증빙 버킷(`names.sh:43-44`) | 환경당 2 = 4개 | 저장량 소액 |
| Secret Manager | better-auth-secret, app-data-key-v1, db-admin-password, smtp 4종 | 환경당 약 7개 | 시크릿 버전당 소액 |
| Artifact Registry | 저장소 `plant8`(`names.sh:14`) 1개 공유 | **공유** | 이미지 누적(`OPERATIONS.md:35-36` 정리 정책) |
| Cloud Monitoring 경보 | 환경당 3개(5xx·백업 실패·tick 정체, `infra/monitoring/*.tpl`) | 환경당 3 | 소액 |
| VPC·사설 서비스 접속 | 네트워크 `default`, `google-managed-services-default`(`names.sh:21-22`) | **공유** | 별도 NAT·커넥터 없음(`deploy.sh:418·490·649` `--vpc-egress=private-ranges-only`) |

**추정(모두 `[ASSUMED]`, 근거 LOW — 단가는 제3자 정리 두 곳이 서로 달라 범위로만 적는다):** Cloud SQL `db-f1-micro` 서울 단가는 한 곳이 월 약 $10, 다른 곳이 시간당 $0.0234(월 약 $17)로 서로 맞지 않는다(`[CITED: bytebase.com/dbcost/cloudsql/instance/db-f1-micro.md]`, `[CITED: sparecores.com/database/gcp/db-f1-micro]`, 공식 가격 페이지는 서울 열을 가져오지 못함). 그러면 두 대 인스턴스 요금이 $20~34 범위이고, 여기에 HDD 10GB·백업·Cloud Run·소액 항목이 더해진다. 저장소의 목표 「두 환경 합계 $30 안팎」(`docs/OPERATIONS.md:29`, D-06)과 같은 자릿수다. **이 범위를 사용자에게 실측처럼 보이면 안 된다** — 「추정, 청구 보고서 합계로 대체」로 표시한다.

운영만 내릴 때 남는 비용 구조(추정): Cloud SQL 한 대 몫(합계의 절반 안팎)이 빠지는 것이 거의 전부이고, 공유 자원(Artifact Registry·네트워크)은 그대로다.

### E.4 운영 서버를 내리면 영향받는 자원 (사용자 결정 전에는 건드리지 않는다)
운영 전용: Cloud Run 서비스 `plant8-prod`, Cloud SQL `plant8-prod-db`(**삭제 보호 켜짐** `deploy.sh:214` — 내리려면 먼저 보호 해제 필요), Cloud Run Job `plant8-prod-*`, Scheduler 잡 2개, 버킷 `…-plant8-prod-cert-signatures`·`…-plant8-prod-evidence`, 시크릿 `-prod` 접미사들, 운영 경보 3개, 서비스 계정 `plant8-prod-runtime`·`-scheduler`·`-purge-sched`(`bootstrap-gcp.sh:115-125`). 공유(운영을 내려도 남음): `plant8-staging*`, Artifact Registry, 네트워크, WIF 풀·`gha-deployer`.
- 운영 배포는 수동 `workflow_dispatch` `target=production`뿐이라(`.github/workflows/deploy.yml:126-127`) 운영을 내려도 스테이징 자동 배포(`push`)는 영향이 없다 `[VERIFIED: deploy.yml:10-11, 126-127]`.
- 운영 DB가 실데이터를 갖는지는 **확인 못 함**. `docs/CUTOVER.md:27`는 「운영 DB는 9/18 뼈대라」고 쓰지만 문서 작성 시점의 서술이다 — 사용자가 `/api/health`의 sha와 DB 사용 여부를 확인해야 한다.
- 대안(비용 절감 폭 큰 순, 모두 `[ASSUMED]`·사용자 결정 몫): 운영 Cloud SQL 정지(시간당 인스턴스 요금 멈춤, 저장 요금은 남음), 운영 전체 삭제. 어느 쪽도 이 페이즈가 실행하지 않는다.

## Common Pitfalls

### Pitfall 1: 문서 정정이 고정 시험을 깨뜨린다
**What goes wrong:** CUTOVER.md의 `2027-01-04`·절 머리를 지우거나 OPERATIONS.md 줄을 늘리면 `test/unit/docs-limits.test.ts`가 다음 코드 PR에서 빨개진다.
**Why:** 문서가 시험에 고정돼 있고(§D.3), CUTOVER.md는 `ci.yml` paths에 없어 단독 PR에서 CI가 안 돈다.
**How to avoid:** 안내 블록 추가 + 같은 줄 치환만. 정정 직후 두 시험 파일을 로컬로 돌린다.
**Warning signs:** `wc -l docs/OPERATIONS.md` > 300, `grep -c 2027-01-04 docs/CUTOVER.md` = 0.

### Pitfall 2: 결정 로그를 지워 역사를 잃는다
**What goes wrong:** STATE.md 결정 줄을 삭제하면 왜 v1.0이 그렇게 흘렀는지 추적이 끊긴다.
**How to avoid:** 줄 끝에 「→ 대체됨(2026-12-05, …)」만 붙인다. v1.0 보관본·`docs/designs/` 등은 손대지 않는다.

### Pitfall 3: 정적 판독을 「막는다」로 단정
**What goes wrong:** 표 C에 「흐름을 막음」이라 쓰면 Phase 14가 확인도 없이 고친다.
**How to avoid:** 「정적 판독: 막을 수 있음 / 실행 확인: Phase 14」로 적는다. 시드가 이름을 못 찾는 경우와 빈 본부를 가리키는 경우를 구분한다(§C-1 3).

### Pitfall 4: 추정 비용을 실측처럼 제시
**What goes wrong:** 사용자가 잘못된 숫자로 운영 서버를 내리기로 한다(되돌리기 어려움).
**How to avoid:** 표의 모든 숫자 옆에 「실측(청구 보고서)」/「추정(저장소 설정 + 제3자 단가)」을 쓴다. 합계 실측을 못 받으면 결정 체크포인트를 열지 않는다.

### Pitfall 5: 프로젝트 ID·청구 계정 id를 문서에 적는다
**What goes wrong:** D-03 위반, 12자리 숫자는 시험 실패, 저장소 공개 여부가 모호(§Open Questions).
**How to avoid:** 변수 이름(`GCP_PROJECT_ID`)만 적는다. 비용 표에는 금액만, 청구 계정 id는 적지 않는다.

## Code Examples

### 줄 번호가 아직 맞는지 확인 (표 C 근거 줄)
```bash
# 표 C에 적은 위치마다 — 줄에 기대한 문자열이 있는지
sed -n 34p domain/seed/fund-scope.ts | grep -q '경영관리본부' && echo ok
for f in approvals-leave:15 expenses:21 settlements:9; do
  n=${f#*:}; sed -n "${n}p" "domain/seed/${f%:*}.ts" | grep -q '경영관리본부' && echo "ok ${f}"
done
```

### 문구 정정 직후 고정 시험 (실행 세션에서)
```bash
wc -l docs/OPERATIONS.md docs/CUTOVER.md        # 300 이하 / 200 이하
grep -c '2027-01-04' docs/CUTOVER.md             # 1 이상 (시험 고정)
pnpm vitest run test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts
```

## State of the Art

해당 없음(새 기술 없음). 참고로 이 저장소의 호스팅은 2026-11-25에 회사 GCP에서 개인 GCP로 옮겨졌고(`PROJECT.md:95` — 「프로젝트 스레드 기록 기준」이라 이 세션에서 독립 확인은 못 함), 2026-12-05에 PLANT8 미도입이 결정됐다(`PROJECT.md:102`).

## Runtime State Inventory

이 페이즈는 문서 정정이며 이름 바꾸기·이관이 아니다. 단, 「개인 GCP 이전」이 이미 일어난 상태라 문서와 실제의 어긋남 점검이 필요하다.

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | 없음 — 이 페이즈는 DB를 읽지도 쓰지도 않는다(운영 DB 직접 명령 금지, CLAUDE.md §2) | 없음 |
| Live service config | GitHub 변수 `GCP_PROJECT_ID`·`GCP_PROJECT_NUMBER`·`GCP_REGION`·`ALERT_EMAIL`(`deploy.yml:96·113-121`)이 어느 프로젝트를 가리키는지 이 세션은 확인 못 함 | 사용자가 확인(비용 조회와 같은 때) |
| OS-registered state | 없음 | 없음 |
| Secrets/env vars | `SMTP_*` 4개는 `__unset__` 센티널일 수 있음(`OPERATIONS.md:202-203`) — 개인 계정 발송 여부는 사용자 확인 필요 | 문구만 정정, 값은 건드리지 않음 |
| Build artifacts | 없음 | 없음 |

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| git | 측정 커밋 기록 | ✓ | HEAD `9880002` | — |
| node / pnpm | 문서 고정 시험 | ✓ node v22.23.5, pnpm 있음 | — | — |
| `node_modules` | `pnpm vitest` | ✗ (이 세션) | — | 실행 세션의 `scripts/install_pkgs.sh` 훅이 설치(SessionStart) |
| gcloud / bq | 비용 조회 | ✓ 설치(570.0.0 / 2.1.32) | **자격 없음** | 사용자 콘솔 보고서 + Cloud Shell(§E.2) |
| gh | PR·변수 확인 | ✓ 2.89.0 | 변수 조회 권한은 확인 못 함 | — |
| 260907 원본 저장소 | 비교 | ✗ (`/home/user/ERP_PLANT8_260907` 없음) | — | 로컬 입력 문서 인용(§F) |

**Missing dependencies with no fallback:** 청구 데이터 접근 — 사용자 협조 필수(BASE-03).
**Missing dependencies with fallback:** `node_modules`(실행 세션에서 설치), 260907 원본(입력 문서로 대체).

## F. 260907 비교 (질문 7)

원본 저장소(`ERP_PLANT8_260907`)는 이 세션에서 접근 못 했다(경로 없음). 로컬 입력만으로 한 비교다. 원본의 `파일:줄`은 입력 문서가 인용한 것을 옮기며 직접 열어 보지 못했다. `notes/260907-screen-compare/`는 **존재하지 않는다**(`ls notes` 확인, 확인 못 함).

| 관점 | 260907 | 이번(260917) | 근거 |
|---|---|---|---|
| 조직 이름 묶임 | 권한 판정은 본부 이름이 아니라 **「갈래」(기획/경영관리)** 기준. 「본부 이름은 관리자가 바꿀 수 있지만 갈래는 안 바뀐다」 | 시드가 **이름**(「경영관리본부」)으로 찾아 uuid를 설정에 넣고 런타임은 uuid만 본다 | `[CITED: .planning/research/ERP260907-CONTEXT.md:166]`(원본 `04_기본-권한.md:85-129` 인용) / `[VERIFIED: domain/seed/fund-scope.ts:28-34]` |
| 손익 우선순위 | 증빙 공급가 > 지출결의 승인액 > 견적 실행가, 정산 시점 스냅샷 | 목록·상세는 「기준 − 실행가」뿐, 스냅샷 없음(Phase 13이 채움) | `[CITED: ERP260907-CONTEXT.md:86, 246, 285]` / `[VERIFIED: profit-summary.ts:3-4]` |
| 손익 화면 열람 | 대표·경영관리 책임자=전사, 기획본부 책임자=제 본부만 | `/pnl`은 빈 목록, 권한 키 `pnl.view` | `[CITED: ERP260907-CONTEXT.md:93]` / `[VERIFIED: pnl/page.tsx:20-31]` |
| 호스팅 가정 | 입력 문서에서 확인 못 함(grep 0건) | 회사 GCP → 개인 GCP(2026-11-25) → PLANT8 미도입 | `[VERIFIED: grep ERP260907-CONTEXT.md]` / `PROJECT.md:95` |
| 흐름 구간 | 같은 구간(프로젝트→견적→지출결의→결재→지급·증빙→정산 완료→손익)이 있고 정산 결재가 완료 확정 | 같은 구간 | `[CITED: ERP260907-CONTEXT.md:239-247]` |

시사점: 이름 묶임을 푸는 방향 후보는 260907이 이미 쓴 **갈래 속성**이다. 이 페이즈는 목록화까지만 하고 방향 결정은 Phase 14 TRY-08·Phase 16이다. `notes/260907-audit-full/REPORT.md`(208줄)는 돈 규칙 차이 M1~M5·권한 상한 P1 등으로 Phase 12 범위와 거의 무관(`REPORT.md:32-45`).

## G. 표 위치 권고 (질문 6)

**권고: `.planning/phases/12-base-cleanup/12-BASELINE.md` 한 파일.**
- Phase 13·14 플래너는 ROADMAP.md의 「Depends on: Phase 12 (BASE-01 표…)」를 따라 같은 `.planning/phases/` 아래를 읽는다. 위치를 페이즈 폴더로 두면 GSD의 페이즈 파일 탐색(`gsd_run query init.phase-op`가 반환하는 `phase_dir`)과 맞는다.
- `.planning/**`·`docs/**`만 바뀌는 PR은 CI가 돌지 않는다(CLAUDE.md §4) — **예외** `docs/OPERATIONS.md`는 `ci.yml` paths에 다시 포함돼 CI가 돈다. 표 파일은 `.planning/`에 있어 CI와 무관하다.
- 대안: `docs/BASELINE.md`. 장점은 `.planning/`이 마일스톤 종료 때 `milestones/`로 옮겨지는 것과 무관하게 남는다는 점(v1.0이 그렇게 옮겨졌다 — `ROADMAP.md:5`). 단점은 `docs/` 새 파일이 시험·린터 범위에 들어갈 수 있고(확인 못 함) 「지금 사실」과 「역사」가 섞인다. Phase 14가 `docs/trial/`에서 인용할 때 경로가 바뀌면 곤란하면 사용자에게 한 줄 확인 후 결정(Open Question 3).
- 표 머리에 측정 커밋·날짜를 적고, Phase 13·14 계획 때 줄 번호를 다시 확인하라는 한 줄을 둔다.

## Validation Architecture

> `.planning/config.json`의 `workflow.nyquist_validation`은 `true` `[VERIFIED: config.json]`. 문서·측정 페이즈이므로 검증은 grep·개수·diff 대조 중심이다. 아래 명령은 계획 태스크의 `<verify>`로 쓴다.

### Test Framework
| Property | Value |
|----------|-------|
| Framework | 셸 명령(grep·wc·diff) + 기존 Vitest 문서 시험 |
| Config file | `vitest.config.ts`(기존) — 새로 만들 것 없음 |
| Quick run command | 아래 V1~V7 셸 명령 |
| Full suite command | `pnpm vitest run test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts test/unit/ci-guard.test.ts` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| BASE-01 | 표 A 행 수 = 폴더 수(29) | shell | `n=$(ls .planning/milestones/v1.0-phases \| wc -l); for d in $(ls .planning/milestones/v1.0-phases); do grep -q "$d" .planning/phases/12-base-cleanup/12-BASELINE.md \|\| echo MISSING $d; done; echo dirs=$n` → MISSING 0건 | ❌ Wave 0(표 파일 생성이 곧 산출물) |
| BASE-01 | 표 A 숫자 = 재측정 값 | shell | §A 재현 명령을 임시 파일로 돌려 각 폴더 `plan=P summ=S verif=V`가 표 줄에 모두 있는지 `grep -F` | ❌ |
| BASE-01 | 표 B 7행에 있음/없음 + 존재하는 경로 | shell | `grep -oE '\`(app\|domain\|repositories)/[^\`: ]+' 12-BASELINE.md \| tr -d '\`' \| sort -u \| while read -r p; do [ -e "$p" ] \|\| echo MISSING $p; done` → 0건 | ❌ |
| BASE-01 | 표 C에 `domain/seed/` 네 곳 | shell | `for p in fund-scope.ts:34 approvals-leave.ts:15 expenses.ts:21 settlements.ts:9; do grep -q "$p" 12-BASELINE.md \|\| echo MISSING $p; done` → 0건. 줄 내용은 Code Examples 명령으로 재확인 | ❌ |
| BASE-02 | 5개 파일에 현재 사실처럼 말하는 문구 없음 | shell | `grep -nE '회사 GCP\|회사 Google\|plant8-509002\|회사 계정' <5파일> \| grep -vE '대체됨\|v1.0\|옛\|~~\|2026-12-05'` → 0건. `2027-01-04`는 `grep -n 2027-01-04 docs/CUTOVER.md .planning/PROJECT.md \| grep -vE '미도입\|이행하지 않\|보관\|Out of Scope'` → 0건 | ✅ (문구 대조) |
| BASE-02 | 고정 시험 유지 | unit | `pnpm vitest run test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts` | ✅ 기존 |
| BASE-02 | 제외 경로 불변 | shell | `git diff --name-only origin/main...HEAD \| grep -E '^(docs/(designs\|research\|inputs)/\|\.planning/milestones/)'` → 0건 | ✅ |
| BASE-02 | 코드·시험·인프라 불변(문서 PR) | shell | `git diff --name-only origin/main...HEAD \| grep -vE '\.md$'` → 0건(`.md`만). `grep -E '^(scripts/\|infra/\|\.github/\|db/\|domain/\|app/)'` → 0건 | ✅ |
| BASE-03 | 비용 표의 모든 숫자에 「실측/추정」 표시, 결정 줄 | shell | `grep -nE '[0-9]+\.?[0-9]*\s*(USD\|\$\|원)' 12-BASELINE.md \| grep -vE '실측\|추정'` → 0건; `grep -q '사용자 결정:' 12-BASELINE.md`(결정 후) | ❌ |
| BASE-03 | 결정 전 서버 그대로 | shell | `git diff --name-only origin/main...HEAD \| grep -E '^(scripts/deploy\|scripts/rollback\|scripts/bootstrap\|infra/\|\.github/workflows/)'` → 0건 (+ 세션이 `gcloud` 변경 명령을 쓰지 않았다는 실행 로그 점검) | ✅ |

### Sampling Rate
- **Per task commit:** V의 해당 행 셸 명령 + `git diff --name-only`로 변경 파일 범위 확인
- **Per wave merge:** 위 Full suite command(단위 3파일) — `pnpm install` 뒤
- **Phase gate:** BASE-01~03 행 전부 초록 + 사용자 결정 줄 존재, 그다음 `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `12-BASELINE.md` — BASE-01·03 산출물(표 A·B·C·비용·결정)
- [ ] 실행 세션 `pnpm install`(훅) — 단위 시험 경로
- [ ] 없음(시험 프레임워크는 기존). 새 시험 파일을 만들지 않는다 — 만들면 코드 PR이 된다

## Security Domain

`security_enforcement`는 config에 명시 `false`가 없어 활성으로 본다. 문서 페이즈라 ASVS 적용 범위는 작다.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2/V3/V4 인증·세션·접근 | no | 코드 변경 없음 |
| V5 입력 검증 | no | — |
| V6 암호화 | no | — |
| V14 구성·비밀 | **yes** | 문서에 프로젝트 ID·청구 계정 id·SMTP 값·비밀번호를 적지 않는다(D-03), 12자리 숫자 금지 시험 |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| 청구·프로젝트 식별자의 문서 노출 | Information Disclosure | 변수 이름만 기재, 금액 표에 계정 id 제외 |
| 세션이 운영 자원을 변경 | Tampering | 이 페이즈는 읽기 전용. `gcloud` 변경 명령·운영 DB 직접 명령 금지(CLAUDE.md §2) |
| 세션 토큰으로 청구 API 우회 조회 | Elevation | 하지 않는다 — 인증 실패 시 사용자 콘솔로 |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | 청구 보고서 URL 형식 `console.cloud.google.com/billing?project=<ID>` → 보고서 | §E.2 | 사용자가 보고서를 못 찾음(대체: 콘솔 검색창 「Billing reports」) |
| A2 | 인스턴스별 비용은 라벨·BigQuery 내보내기 없이는 안 갈린다 | §E.2 | 갈린다면 추정 분해 불필요 |
| A3 | `db-f1-micro` 서울 단가 월 $10~17, 소액 항목 | §E.3 | 합계 추정이 틀림 — 반드시 실측으로 대체 |
| A4 | 운영 Cloud SQL 정지·삭제 대안의 비용 효과 | §E.4 | 사용자가 잘못 판단 — 결정 카드에 「추정」 표시 |
| A5 | PROJECT.md 121~131 배경 절은 소제목 한 줄이면 충분 | §D.1 | 사용자가 더 고치길 원할 수 있음 |
| A6 | 서브에이전트(executor)가 같은 session_id에서 스킬 기록을 공유한다 | §D.4 | 경고만 뜸(막히지 않음) |
| A7 | `docs/` 새 파일이 시험·린터 범위에 들어갈 수 있다 | §G | 권고(phase 폴더)에는 영향 없음 |
| A8 | 개인 GCP 프로젝트에서도 SA 키 생성 조직 정책이 적용된다 | §D.1 OPERATIONS 167-169 | 문구 정정 방향이 달라짐 |

## Open Questions (RESOLVED)

1. **발송(메일) 계정은 지금 무엇인가?** — RESOLVED: 발송 계정 미정 — 중립 문구, TODOS.md 「알림 메일 발송 계정 정하기」(12-01 Task 3 B)
   - What we know: SMTP 4개 값은 `__unset__`일 수 있고 문서는 「회사 Google 계정」을 전제한다(PROJECT.md:175, OPERATIONS.md:240-243, TODOS.md:5-15).
   - What's unclear: 개인 계정으로 보낼지, 아직 안 보낼지.
   - Recommendation: BASE-02 정정 전 사용자에게 한 줄 질문. 답이 없으면 「미정(알림함만)」으로 쓴다(`OPERATIONS.md:243` D-711 「네 값이 모두 채워지기 전엔 이메일을 보내지 않음」이 사실).

2. **정정 문구에 프로젝트 ID를 적어도 되는가?** — RESOLVED: 적지 않는다 — 변수 이름 `GCP_PROJECT_ID`만(D-03, 12-01 실행 규칙)
   - What we know: D-03이 문서에 실제 프로젝트 ID를 적지 않도록 못 박았다. 과제는 `<GCP_PROJECT_ID>`을 예로 줬다.
   - Recommendation: 적지 않는다(변수 이름만). 사용자가 예외를 원하면 알려 달라고 한 줄 확인.

3. **표 위치: `.planning/phases/12-base-cleanup/12-BASELINE.md` vs `docs/BASELINE.md`.** — RESOLVED: 페이즈 폴더 `12-BASELINE.md`(12-01 Task 1)
   - Recommendation: 페이즈 폴더. Phase 14 `docs/trial/`이 오래 인용할지에 따라 사용자 확인.

4. **저장소가 공개인가 비공개인가.** `docs/designs/erp-v2.0-roadmap-ceo-review-261205.md:100`은 「저장소가 공개다」, `.planning/STATE.md:181`은 「개인 계정 … 비공개로 유지」. 비용 표를 저장소에 남길 때 금액 노출 범위에 영향 — 사용자 확인. — RESOLVED: 공개(2026-12-06 오케스트레이터 `gh api` 확인) — 식별자 금지·금액만, 표기 불일치는 BASELINE §7

5. **운영 서버에 실데이터가 있는가.** `docs/CUTOVER.md:27`는 9/18 뼈대. 지금은 확인 못 함. 내리기 결정 전에 `/api/health` sha와 사용 여부 확인. — RESOLVED: 확인 못 함 — BASELINE §6·`12-COST.md` §7, 내리기 실행 전 확인 항목(12-02)

6. **개인 GCP에도 조직 정책(`iam.disableServiceAccountKeyCreation`)이 있는가.** 확인 못 함 — `verify.yml check=policies` 출력으로 확인. — RESOLVED: 확인 못 함 — BASELINE §6, OPERATIONS 167-170 고치지 않음

## Sources

### Primary (HIGH confidence)
- 저장소 파일(이 세션에서 열어 읽음): `.planning/REQUIREMENTS.md`, `ROADMAP.md`, `PROJECT.md`, `STATE.md`, `milestones/v1.0-ROADMAP.md`, `milestones/v1.0-phases/*`(개수·frontmatter), `docs/designs/erp-v2.0-roadmap-ceo-review-261205.md`, `docs/OPERATIONS.md`, `docs/CUTOVER.md`, `TODOS.md`, `infra/names.sh`, `scripts/deploy.sh`, `.github/workflows/{ci,deploy}.yml`, `test/unit/docs-limits.test.ts`, `.claude/hooks/plant8-rule-guard.sh`, `plant8-skill-gate.sh`, 그리고 `domain/`·`app/` 위 인용 파일.
- 실행한 명령: `find/grep/wc`(읽기 전용), `gcloud auth list`, `gcloud config list`, `gcloud billing projects describe`(실패 출력 §E.1).

### Secondary (MEDIUM confidence)
- 없음.

### Tertiary (LOW confidence)
- Cloud SQL `db-f1-micro` 단가 제3자 정리: bytebase.com/dbcost/cloudsql/instance/db-f1-micro.md, sparecores.com/database/gcp/db-f1-micro (서로 불일치, 공식 가격 페이지는 서울 열을 가져오지 못함).

## Metadata

**Confidence breakdown:**
- BASE-01 측정 방법·1차 집계: HIGH — 직접 실행·열람
- BASE-01 흐름·이름 묶임: HIGH(코드 존재), 「막는지」는 LOW — 돌려 보지 않음
- BASE-02 위치·시험 고정: HIGH — 파일 열람. 정정 문구 표현은 사용자 확인 일부 필요
- BASE-03 비용: LOW — 청구 조회 불가, 단가 불일치

**Research date:** 2026-12-06
**Valid until:** 코드·문서 줄 번호는 다음 main 머지까지(측정 커밋 `9880002`), 단가는 30일
