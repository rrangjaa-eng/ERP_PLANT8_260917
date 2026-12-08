---
phase: "12"
slug: "base-cleanup"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: validated
nyquist_compliant: false
wave_0_complete: true
created: "2026-12-06"
---

# Phase 12 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> 문서·측정 페이즈다. 검증은 셸 대조(grep·wc·git diff)와 기존 문서 시험(Vitest)으로 한다. 정본: `12-RESEARCH.md` 「Validation Architecture」.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | 셸 명령(grep·wc·git diff) + 기존 Vitest 문서 시험 |
| **Config file** | `vitest.config.ts`(기존) — 새로 만들 것 없음 |
| **Quick run command** | 각 태스크 `<verify>`의 셸 명령 |
| **Full suite command** | `pnpm vitest run test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts test/unit/ci-guard.test.ts` |
| **Estimated runtime** | ~30 seconds(`pnpm install` 뒤) |

---

## Sampling Rate

- **After every task commit:** 그 태스크의 셸 대조 명령 + `git diff --name-only origin/main...HEAD`로 바뀐 파일 범위 확인
- **After every plan wave:** Full suite command(단위 3파일)
- **Before `/gsd-verify-work`:** Full suite 초록 + BASE-01~03 대조 전부 0건
- **Max feedback latency:** 60 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 12-01-01 | 01 | 1 | BASE-01, BASE-02 | T-12-05 | 고정 시험 유지 | shell + unit | 05 줄·B7·C1 대조 + CUTOVER 머리 안내 블록 + `pnpm vitest run --project unit test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts` | ✅ | ✅ green |
| 12-01-02 | 01 | 1 | BASE-01 | — | N/A | shell | 표 A 29폴더 `plan= summ= verif=`·`x= open=` 재측정 일치, 표에 적은 코드 경로 존재 + B1~B7 번호마다 정확히 한 줄·판정 칸(셋째 칸) 있음/없음, 시드 4곳 줄 원문·TRY-08·「정적 판독」, C5 「기획본부」 줄(증빙 본부 공개 `domain/evidence-records/index.ts`)·TRY-08 + 09·10·11 줄 「현재 구현 위치」 + §4.1 `전체:`·`주석 아닌 줄:`·`시험(test/):` 값이 네 이름 패턴(`경영관리본부\|기획본부\|PLANT8\|플랜트8`) 재측정과 일치 | ✅ | ✅ green |
| 12-01-03 | 01 | 1 | BASE-02 | T-12-01, T-12-02 | 공개 저장소에 GCP 프로젝트 ID·12자리 숫자 없음, 보관본·지난 검토 기록 불변 | shell + unit | 회사 전제·전환일·「전환 후」 줄 대체 표시 없이 0건(PROJECT.md Out of Scope 「도입하지 않는다」 줄 허용), OPERATIONS §14 첫 줄(`retained-backups-count=7` 줄) PITR 문장이 BASE-03 뒤 별도 결정(TODOS CEO-8)이고 전환 전 켜기 문장 0건, OPERATIONS ≤300·CUTOVER ≤200, TODOS 04.4 절 「여섯 항목 모두 Phase 8(전환) 전에 처리한다」 줄 1개·미도입(내용 기준, 줄 번호 아님), 식별자 패턴 0건, RESEARCH Open Questions 6개 RESOLVED, vitest 3파일(+ `test/unit/ci-guard.test.ts`), diff `.md`만·제외 경로 0건 | ✅ | ✅ green(재측정 때 ❌ 식별자 검사 오탐 → 07df41af로 해결, 아래 감사) |
| 12-02-01 | 02 | 2 | BASE-03 | T-12-06, T-12-08, T-12-09 | 금액마다 실측/환산/추정/목표 표시(₩·KRW·USD, 통화가 숫자 앞이든 뒤든), 식별자 없음, 머지 배포 단정 없음 | shell | `12-COST.md` 표시 없는 금액 줄 0건·식별자 0건·출처 경로 존재·머리 블록 「스테이징 배포 스크립트 전체」·§4 식 `기간 Cloud SQL 금액 ÷ 기간 일수 × 30 ÷ 2`·`산출 불가(서비스별 금액 없음)` 규칙·규칙 줄이 결과 줄 머리로 시작하지 않음·줄 머리 `결정 대기 — ` 줄 | ✅ | ✅ green(골격 시점 fdf28a1 파일 기준 — HEAD에선 Task 4가 골격 절을 바꿈) |
| 12-02-02 | 02 | 2 | BASE-03 | T-12-07, T-12-09 | 청구 조회 우회 없음, 다른 프로젝트 비용 섞임 없음 | manual | 메인 세션이 여는 사용자 카드 입력(기간·통화·크레딧 전 합계·Cloud SQL 필수, 완결 월 = 이동일 2026-11-25 뒤 달력 한 달 전체 청구 있음/없음, 보고서 「프로젝트」 필터 = 개인 프로젝트 하나 예/아니오 — 아니면 「프로젝트 필터 미확인」으로 멈춤·BASE-03 미완료) — 아래 Manual-Only | — | ⬜ manual — 미완: 청구 실측 대신 공개 요금표 추정(사용자 지시 2026-12-07 23:26 KST), 실측은 후속 |
| 12-02-03 | 02 | 2 | BASE-03 | T-12-09 | 실측·필터 확인 없으면 카드 안 엶, 보류·기타면 멈춤(받은 값은 §3·§4 저장, 보류 줄 하나), 서비스별 금액 빠지면 운영 몫은 Cloud SQL 몫 + 산출 불가 | manual + shell | 메인 세션이 여는 사용자 결정 카드(A·B만 진행) — 아래 Manual-Only. 보류면 Task 3 acceptance 보류 검사(`결정 보류 — ` 줄 1개·`사용자 결정:` 0개·통화·Cloud SQL 실측·`완결 월 실측:` 줄·표시 없는 금액 0건) + Task 4 둘째 검사(§4 일관성) | — | ⬜ manual — 밤 위임 추천안 B 기록(카드 없음), 사용자 확인 대기 |
| 12-02-04 | 02 | 2 | BASE-03 | T-12-06, T-12-09 | 서버 변경 명령 없음(결정 전후 그대로), 머지 뒤 배포 결과 단정 없음 | shell + unit | 첫째: `사용자 결정: A·B` 줄 1개·`결정 대기/보류 — ` 줄 0개·날짜 붙은 실측·통화·Cloud SQL 실측·`세션이 직접 바꾼 GCP 자원: 없음`·`머지 뒤 자동 스테이징 배포: ` 두 줄·환산·표시 없는 금액(₩·KRW·USD, 숫자 앞뒤 표기 모두 — `KRW 250`·`250 KRW`) 0건·식별자 필드 줄(`프로젝트 ID: …`·청구/결제 계정·project id·billing account 뒤 `:`나 표 칸에 값) 0건 — 사용자 답에서는 날짜·통화·금액·선택값만 옮김. 둘째(§4 일관성, 보류 때도): `\| 프로젝트 필터 \|` 「개인 프로젝트 하나 — 사용자 확인」·미확인 표시 0건·`완결 월 실측:` 줄 파일 전체 정확히 하나·§4 안(2026-12 이후 달이면 월 바로 뒤 합계가 금액 꼴 `M` 한 덩어리 — 사이에 다른 글자 없음, 없으면 §4 금액 줄 전부 「월 실측 아님」 — 「환산」 글자 없는 줄 포함)·`운영 Cloud SQL 월 추정:` 금액·다섯 서비스 중 읽지 않은 것 ↔ `산출 불가(서비스별 금액 없음)` 양방향. 완결 월 정책이 「대기」면 이 둘째 검사의 `없음 — 미완료` 갈래를 지워 부분 기간 문서가 1(12-02 실행 규칙 「완결 월 정책」 (b) — 첫째 검사는 그대로). 나머지: OPERATIONS ≤300·§2(제목 기준) 안 `12-COST.md` 가리킴·PITR 항목 BASE-03·완결 월 없으면 TODOS 후속 항목, docs-limits, diff에 scripts·infra·.github·db·제외 경로 0건 | ✅ | ❌ red 검사 1·2(청구 실측 절 → Manual-Only) · ✅ 검사 3~5·적응 E1·F1 |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*
*Task ID 확정(플래너, 2026-12-06). 12-02는 12-01과 같은 `docs/OPERATIONS.md`·`TODOS.md`를 고치므로 wave 2.*
*머지(r3·r5): 페이즈 PR은 12-01·12-02 같은 브랜치 하나 — 머지 전 확인은 작업 트리가 아니라 PR head 커밋에 커밋된 파일을 읽는다: `b="${PHASE_BRANCH:?페이즈 PR 브랜치}"; git fetch origin "$b" && h=$(git rev-parse FETCH_HEAD) && test "$h" = "$(gh api "repos/{owner}/{repo}/pulls?head=${GITHUB_OWNER:?저장소 소유자}:$b&state=open" -q ".[0].head.sha")" && c=$(git show "$h:.planning/phases/12-base-cleanup/12-COST.md") && test "$(printf '%s\n' "$c" | grep -cE '^사용자 결정: [AB] ')" -eq 1 && test "$(printf '%s\n' "$c" | grep -cE '^결정 (대기|보류) — ')" -eq 0` 종료 코드 0 전에는 draft·머지 금지, 머지는 사용자가 GitHub에서(계획·문서 PR, 세션 머지 훅) — 안내에 확인한 head `$h` 앞 7자리(main 머지가 스테이징 배포 스크립트 전체를 돌림, `deploy.yml:121` → `scripts/deploy.sh:203`·`:207`·`:945-946`). 배포 결과는 머지 뒤 `12-COST.md` §6 「머지 뒤 자동 스테이징 배포:」 줄에.*
*고정 문서 시험(r3): 12-01-02 §4.1 검사와 12-02-03·04 검사는 통과·실패 예시 문서로 확인했다(12-01·12-02 Review Dispositions r3).*
*고정 문서 시험(r4): 12-01-02 §4.1 (나) 작성 명령(마지막 `wc -l` 앞에 주석 필터) 출력 25 = 다섯째 검사 값. 12-02-03·04 금액 정규식은 `KRW 250`·`USD 12`처럼 통화 코드가 앞에 와도 센다(정상 일곱 표기 0, 「월 실측 아님」 없는 `운영 몫 250원 추정` 1). 대기 정책 둘째 검사는 부분 기간 1·완결 월 0(12-01·12-02 Review Dispositions r4).*
*고정 문서 시험(r5): 12-01-02 표 B 검사 — `\| B1 \| 있음 \|` 여섯 줄 + `\| B7 \| 없음 \|` 1, 일곱 번호 한 줄씩 0. 12-01-03 — 지금 OPERATIONS 1, 298행만 치환한 사본 0(300줄, docs-limits 고정 낱말 19개 유지). 12-02-04 둘째 — `2026-12 금액 미입력 — 실측(월 합계` 기본·대기 모두 1, 완결 월 줄 둘·§6에만 있음 1. 12-02-04 첫째·12-02-03 보류 — `프로젝트 ID: sample-erp-demo` 1. 머지 전 확인 — 결정이 로컬(작업 트리·미푸시 커밋)에만 있으면 1, PR head에 커밋되면 0(12-01·12-02 Review Dispositions r5).*

---

## Wave 0 Requirements

- [x] `.planning/phases/12-base-cleanup/12-BASELINE.md` — BASE-01 산출물(표 A·B·C). 12-01 Task 1이 만든다
- [x] `.planning/phases/12-base-cleanup/12-COST.md` — BASE-03 산출물(비용·결정). 12-02 Task 1이 만든다
- [x] 실행 세션 `pnpm install` — 기존 단위 시험 경로

*새 시험 파일은 만들지 않는다(만들면 코드 PR이 되어 `/review` 게이트가 붙는다, CLAUDE.md §4).*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| 두 서버의 실제 월 비용 | BASE-03 | 세션에 청구 조회 자격이 없다(`gcloud billing projects describe` → CREDENTIALS_MISSING, 12-RESEARCH.md) | 메인(오케스트레이터) 세션이 카드를 연다(서브에이전트 실행자는 체크포인트에서 반환). 사용자가 휴대폰으로 GCP 콘솔 청구 보고서를 열어 보고서 「프로젝트」 필터를 개인 프로젝트 하나로 맞추고(카드 예/아니오, 프로젝트 ID는 묻지 않음 — 12-RESEARCH.md:336-337) 기간·통화·크레딧 전 합계·서비스별 금액(Cloud SQL 필수, 나머지 선택)과 완결 월(이동일 2026-11-25 뒤 달력 한 달 전체, 첫 후보 2026-12) 합계(없으면 「없음」)를 읽어 준다. **2026-12-07 현황:** 사용자 「지금은 못 봄」(00:22 KST) 뒤 「추정값으로 해」(23:26 KST) — `12-COST.md` §4-1 공개 요금표 추정(실측 아님)으로 대체, 청구 실측은 후속(TODOS 「첫 완결 월 청구 숫자를 12-COST.md에 덧붙이기 (BASE-03 후속)」) |
| 운영 서버를 둘지 내릴지 | BASE-03 | 사용자 결정 | 메인 세션이 결정 카드(운영 Cloud SQL 월 추정 = 기간 Cloud SQL 금액 ÷ 기간 일수 × 30 ÷ 2, 서비스별 금액이 빠졌으면 나머지 운영 몫 「산출 불가(서비스별 금액 없음)」, 완결 월이 없으면 「월 실측 아님」)로 받고 A·B면 `12-COST.md` §6에 `사용자 결정:` 줄로 남긴다. 보류·기타는 §3·§4를 저장하고 「결정 보류」 한 줄로 적고 멈춘다(BASE-03 미완료, 재보류·재개 때 그 줄을 고침). 완결 월 정책(부분 기간 허용/대기)은 사용자 카드로 정함 — 부분 기간 허용(2026-12-06 14:04 KST). **2026-12-07 현황:** 밤 위임(23:35 KST)이라 카드 없이 추천안 B를 §6에 「밤 위임 추천안 — 결정 카드 없음, 사용자 아침 확인 대기」로 기록 — 사용자가 B 확인 또는 A로 바꾸기(§6 한 줄) |
| 12-02-04 검사 1·2의 청구 실측 절(`\| 통화 \|`·`\| Cloud SQL \|` 실측, `\| 프로젝트 필터 \|` 사용자 확인, `환산(부분 기간 N일 … 월 실측 아님)`) | BASE-03 | 청구 실측이 없어 시험으로 메울 수 없는 자료 공백(사용자 지시로 추정 대체, `12-02-SUMMARY.md` 편차 4) | 첫 완결 월 청구를 받아 §3·§4를 채운 뒤 Task 4 첫째·둘째 `<automated>`를 다시 돌려 종료 코드 0 확인(TODOS 후속 항목) |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies — 아님: 12-02-02는 사람 입력 체크포인트(Manual-Only)
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 60s(2026-12-07 재측정: vitest 3파일 1.42s·docs-limits 167ms)
- [ ] `nyquist_compliant: true` set in frontmatter — 아님: 청구 실측 절이 Manual-Only(후속)

**Approval:** validated (partial) 2026-12-07 — 갭 선택은 밤 위임 추천안(카드 없음), 사용자 아침 확인 대기

---

## Validation Audit 2026-12-07

| Metric | Count |
|--------|-------|
| Gaps found | 2 |
| Resolved | 1 |
| Escalated | 1 |

- 재측정(23:4x KST, HEAD 6e95cee): 두 계획의 `<automated>` 17개 중 16개를 계획 파일에서 그대로 뽑아 다시 돌림(12-01-PLAN.md:165의 vitest 2파일은 :293의 3파일에 포함돼 따로 안 돌림). 12-01 10개 중 :291만 종료 코드 1(갭 1), 나머지 0. 12-02 Task 1(:162)은 골격 시점 fdf28a1 파일로 0, Task 4 다섯 중 :265·:267은 1(갭 2), :269·:271·:273은 0. vitest 3파일 211개·docs-limits 149개 통과.
- 갭 1(12-01-03, PARTIAL → 해결): 식별자 검사(12-01-PLAN.md:291, `[0-9]{12}`)가 `12-02-SUMMARY.md` 21행 `plan_head_before` 40자리 해시 안 숫자 12개 연속에 걸림(GCP 번호 아닌 오탐). `/gsd-fast` 07df41af로 12자리 해시(verify-work.md:181은 7~40자리를 받음) → 같은 검사 종료 코드 0.
- 갭 2(12-02-04, PARTIAL → Manual-Only): 검사 1·2가 청구 실측 절에서만 종료 코드 1(실패 절은 `12-02-SUMMARY.md` 편차 4와 같음). 시험이 아니라 자료(청구 실측)가 빠진 것이라 Manual-Only로 옮김. 적응 검사 E1(마지막 절 반전)·F1·C3·C5는 종료 코드 0.
- 갭 처리 선택: 밤 위임(2026-12-07 23:35 KST)이라 카드 없이 추천안 「Skip — mark manual-only」. 새 시험 파일 없음(이 페이즈 규칙), 감사 에이전트 안 띄움(메울 시험 공백이 없고 감사 에이전트는 산출물을 고치지 않음).
- 주의(추정): 식별자 검사 `[0-9]{12}`는 GSD가 자동으로 쓰는 40자리 해시(`STATE.md` `state_head` 등)에도 해시 하나당 약 1/10 확률로 걸릴 수 있다. 다시 걸리면 그 해시만 줄인다.
