# Phase 12: 기준 정리 - Pattern Map

**Mapped:** 2026-12-06
**Files analyzed:** 6 (신규 1, 수정 5), 전부 markdown
**Analogs found:** 6 / 6 (코드 파일 없음 — 문서·측정 페이즈)

모든 분석 대상 경로는 저장소 추적 파일이다(`.planning/`, `docs/`, `notes/`). 설치 미러 경로 없음.

## File Classification

| 파일 | 역할 | 데이터 흐름 | 가장 가까운 선례 | 일치도 |
|---|---|---|---|---|
| `.planning/phases/12-base-cleanup/12-BASELINE.md` (신규) | 측정 표(문서) | batch(읽기 전용 집계) | `.planning/milestones/v1.0-phases/05-expense-approval-leave/05-VERIFICATION.md` + `notes/260907-audit-full/REPORT.md` | role-match |
| `.planning/PROJECT.md` | 문서(결정 표) | 정정 | 같은 파일 162행 「~~…~~ ✗ 대체됨(날짜 — 사유)」 | exact |
| `.planning/STATE.md` | 문서(결정 로그) | 정정(덧붙임) | PROJECT.md 162행 표기 + `grep 대체됨 STATE.md` | role-match |
| `TODOS.md` | 문서(할 일) | 정정 | PROJECT.md 대체 표기 | role-match |
| `docs/CUTOVER.md` | 런북 | 안내 블록 추가 | 같은 파일 3행 머리 인용 블록(`> 200줄 상한…`) | exact |
| `docs/OPERATIONS.md` | 운영 문서 | 같은 줄 치환 | 같은 파일(300줄 상한, 줄 수 불변) | exact |

## Pattern Assignments

### `12-BASELINE.md` (측정 표)

**선례 1:** `05-VERIFICATION.md` 1-8행 — frontmatter에 `verified:`(날짜)·`status:`·`score:`. 표 머리에 `측정 커밋 <sha> · 측정일`을 적고(RESEARCH 「측정 기준 고정」), frontmatter 상태와 본문 상태를 열 두 개로 나눠 적는다(04.4 VERIFICATION이 스스로 불일치를 기록한 선례).

**선례 2:** `notes/260907-audit-full/REPORT.md` 1-25행 — 제목에 날짜, 인용 블록으로 「이 문서는 무엇이고 무엇을 안 했는가(아무것도 고치지 않았다)」, 기준 커밋 줄, 분류별 개수 표(「## 0. 한눈에」), 「확인 못 함」 표기, 근거 파일 링크. BASELINE도 맨 위에 한눈에 표 + 「고친 것 없음」 줄을 둔다.

**복사할 구조** (RESEARCH §A-§C 열 그대로):
- 표 A: 폴더 · 옛 진행 표 · 옛 체크박스 · PLAN · SUMMARY · VERIFICATION(frontmatter / 본문) · 코드 위치
- 표 B: # · 구간 · 화면 경로 · 함수(파일:줄) · 판정(있음/없음) · 실행 증거
- 표 C: # · 위치 · 읽은 줄 원문 · 분류 · 영향 가설 · 확인 상태(정적 판독 / 실행 확인 필요) · 넘길 곳(TRY-08/DET/PL-07)
- 비용 절 구분 표기: 「실측(청구 보고서)」/「추정(저장소 설정 + 제3자 단가)」. 프로젝트 ID·청구 계정 id·12자리 숫자 금지(D-03)

**재현 명령:** RESEARCH §A 코드 블록(`find … -name '*-PLAN.md' | wc -l` 루프)을 파일 안 문단으로 그대로 옮긴다. 스크립트 파일 추가 금지(코드 PR이 됨).

### `.planning/PROJECT.md` (정정)

**선례 — 대체 표기** (162행, 그대로 복사):
```
| ~~전체 이전 → 새 시스템 입력, 인트라넷 조회만~~ | 이중 입력 금지. … | ✗ 대체됨(2026-09-23 — 아래 「데이터 이전 없음」) |
```
적용: 175행(회사 Google SMTP), 183행(회사 GCP 로그인)은 `~~…~~ ✗ 대체됨(2026-12-05 — 사유)`. 44·48·106·107행은 같은 줄 덧붙임/삭제. 95·102·148행은 이미 사실이라 건드리지 않는다.

### `.planning/STATE.md` (결정 로그)

역사 줄을 지우지 않고 줄 끝에 「→ 대체됨(2026-12-05, PLANT8 미도입)」만 덧붙인다(대상: 160, 165, 166, 168, 174, 176, 180, 232, Blockers 402). frontmatter·Current Position·Last session(508-510)은 `gsd_run query state.*`가 관리하므로 손대지 않는다. 편집은 `/gsd-execute-phase 12` 안의 플랜 태스크로만(`plant8-rule-guard.sh:746-755`).

### `TODOS.md`

PROJECT.md 대체 표기를 재사용: 5-15행 Workspace SMTP 항목은 「PLANT8 미도입으로 해당 없음 — 발송 계정 확정 시 재작성」으로 닫고, 41-47·69-76·87-93행 「전환」 항목에는 「(전환 없음 — 운영 서버를 둘지는 BASE-03 결정)」 덧붙임.

### `docs/CUTOVER.md` (안내 블록)

**선례 — 머리 인용 블록** (1-3행):
```
# CUTOVER — 첫 운영 승격 · 전환 런북 (MIG-04 · MIG-05)

> 200줄 상한(시험 고정) · 실제 프로젝트 ID · 번호 · 백업 id는 적지 않는다(D-03) · 명령은 `ENV` · `GCP_PROJECT_ID` 변수.
```
3행 아래에 같은 형식의 `>` 블록 하나를 추가한다: 「PLANT8 미도입(2026-12-05) — §2~§6은 이행하지 않는 보관 절차, §0~§1은 운영 서버를 둘 때만 사용」. 본문 `2027-01-04`·절 머리는 그대로 둔다. 블록에 「사용자 카드 2026」·「검토 YYYY-MM-DD」 꼴을 쓰지 않는다(금지 패턴).

### `docs/OPERATIONS.md`

줄 수 300 불변(지금 정확히 300줄). 같은 줄 치환만: 99행 「(전환일 없음)」, 165행 도메인 → `example.invalid` 꼴, 201-203·240-243행 Workspace → 개인 계정(발송 계정은 사용자 확인 필요), 167-169·194행 조직 정책은 확인 전까지 보류.

## Shared Patterns

### 시험이 고정한 문구 (모든 문서 정정에 적용)
**출처:** `test/unit/docs-limits.test.ts`(419줄), `test/unit/deploy/cutover-workflow.test.ts:268-270`
- OPERATIONS.md: 300줄 이하 + 필수 낱말(`$30`, `db-f1-micro`, `rollback.sh`, `PITR`, `RESTORE.md`, `CUTOVER.md` 등 `docs-limits.test.ts:328`). 12자리 숫자 금지
- CUTOVER.md: 200줄 이하(현재 141), 절 머리 `## 0. 선행 조건`~`## 6. 공지 문안`, `2027-01-04`·`27001`·`경영관리본부`(`:340-348`), `cutover.yml`·`confirm_production`·`plant8-prod-db`·`dry-run`·`apply`
- 정정 후 `pnpm vitest run test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts` (이 세션에는 node_modules 없어 못 돌림). CUTOVER.md는 `ci.yml` paths에 없어 단독 PR은 CI가 안 돈다 — 로컬 실행 필수

### 건드리지 않는 경로
`docs/designs/`, `docs/research/`, `docs/inputs/`, `.planning/milestones/**`는 읽기만. PR diff에 한 줄도 나오면 안 된다.

### 추정 vs 실측 표기
비용 숫자 옆에 반드시 출처 구분. 합계 실측을 못 받으면 결정 체크포인트를 열지 않는다.

## No Analog Found

| 파일 | 역할 | 이유 |
|---|---|---|
| (없음) | — | 비용 표(12-02)는 저장소에 선례 없음. `docs/OPERATIONS.md:29-45`(D-06 월 $30 목표, 첫 청구서 자리)를 근거 문단으로 쓰고 표 형식은 BASELINE 표 규칙을 따른다 |

## Metadata

**분석 범위:** `.planning/`, `docs/`, `notes/260907-audit-full/`, `test/unit/`
**읽은 파일:** RESEARCH.md(392/569줄까지; 나머지는 검증 절로 판단, 미확인), REPORT.md 1-25행, 05-VERIFICATION.md 1-14행, PROJECT.md 160-163행, CUTOVER.md 1-6행. docs-limits 시험 내용은 RESEARCH §D.3 인용(시험 파일 직접 재독 없음)
**추출일:** 2026-12-06
