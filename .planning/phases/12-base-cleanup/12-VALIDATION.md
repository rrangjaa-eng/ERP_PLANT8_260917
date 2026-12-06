---
phase: "12"
slug: "base-cleanup"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: false
wave_0_complete: false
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
| 12-01-01 | 01 | 1 | BASE-01, BASE-02 | T-12-05 | 고정 시험 유지 | shell + unit | 05 줄·B7·C1 대조 + CUTOVER 머리 안내 블록 + `pnpm vitest run --project unit test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts` | ❌ W0(`12-BASELINE.md`, 태스크가 만듦) | ⬜ pending |
| 12-01-02 | 01 | 1 | BASE-01 | — | N/A | shell | 표 A 29폴더 `plan= summ= verif=`·`x= open=` 재측정 일치, 표에 적은 코드 경로 존재 + B1~B7 번호마다 정확히 한 줄·판정 칸(셋째 칸) 있음/없음, 시드 4곳 줄 원문·TRY-08·「정적 판독」, C5 「기획본부」 줄(증빙 본부 공개 `domain/evidence-records/index.ts`)·TRY-08 + 09·10·11 줄 「현재 구현 위치」 + §4.1 `전체:`·`주석 아닌 줄:`·`시험(test/):` 값이 네 이름 패턴(`경영관리본부\|기획본부\|PLANT8\|플랜트8`) 재측정과 일치 | ❌ W0 | ⬜ pending |
| 12-01-03 | 01 | 1 | BASE-02 | T-12-01, T-12-02 | 공개 저장소에 GCP 프로젝트 ID·12자리 숫자 없음, 보관본·지난 검토 기록 불변 | shell + unit | 회사 전제·전환일·「전환 후」 줄 대체 표시 없이 0건(PROJECT.md Out of Scope 「도입하지 않는다」 줄 허용), OPERATIONS §14 첫 줄(`retained-backups-count=7` 줄) PITR 문장이 BASE-03 뒤 별도 결정(TODOS CEO-8)이고 전환 전 켜기 문장 0건, OPERATIONS ≤300·CUTOVER ≤200, TODOS 04.4 절 「여섯 항목 모두 Phase 8(전환) 전에 처리한다」 줄 1개·미도입(내용 기준, 줄 번호 아님), 식별자 패턴 0건, RESEARCH Open Questions 6개 RESOLVED, vitest 3파일(+ `test/unit/ci-guard.test.ts`), diff `.md`만·제외 경로 0건 | ✅ | ⬜ pending |
| 12-02-01 | 02 | 2 | BASE-03 | T-12-06, T-12-08, T-12-09 | 금액마다 실측/환산/추정/목표 표시(₩·KRW·USD, 통화가 숫자 앞이든 뒤든), 식별자 없음, 머지 배포 단정 없음 | shell | `12-COST.md` 표시 없는 금액 줄 0건·식별자 0건·출처 경로 존재·머리 블록 「스테이징 배포 스크립트 전체」·§4 식 `기간 Cloud SQL 금액 ÷ 기간 일수 × 30 ÷ 2`·`산출 불가(서비스별 금액 없음)` 규칙·규칙 줄이 결과 줄 머리로 시작하지 않음·줄 머리 `결정 대기 — ` 줄 | ❌ W0(`12-COST.md`, 태스크가 만듦) | ⬜ pending |
| 12-02-02 | 02 | 2 | BASE-03 | T-12-07, T-12-09 | 청구 조회 우회 없음, 다른 프로젝트 비용 섞임 없음 | manual | 메인 세션이 여는 사용자 카드 입력(기간·통화·크레딧 전 합계·Cloud SQL 필수, 완결 월 = 이동일 2026-11-25 뒤 달력 한 달 전체 청구 있음/없음, 보고서 「프로젝트」 필터 = 개인 프로젝트 하나 예/아니오 — 아니면 「프로젝트 필터 미확인」으로 멈춤·BASE-03 미완료) — 아래 Manual-Only | — | ⬜ pending |
| 12-02-03 | 02 | 2 | BASE-03 | T-12-09 | 실측·필터 확인 없으면 카드 안 엶, 보류·기타면 멈춤(받은 값은 §3·§4 저장, 보류 줄 하나), 서비스별 금액 빠지면 운영 몫은 Cloud SQL 몫 + 산출 불가 | manual + shell | 메인 세션이 여는 사용자 결정 카드(A·B만 진행) — 아래 Manual-Only. 보류면 Task 3 acceptance 보류 검사(`결정 보류 — ` 줄 1개·`사용자 결정:` 0개·통화·Cloud SQL 실측·`완결 월 실측:` 줄·표시 없는 금액 0건) + Task 4 둘째 검사(§4 일관성) | — | ⬜ pending |
| 12-02-04 | 02 | 2 | BASE-03 | T-12-06, T-12-09 | 서버 변경 명령 없음(결정 전후 그대로), 머지 뒤 배포 결과 단정 없음 | shell + unit | 첫째: `사용자 결정: A·B` 줄 1개·`결정 대기/보류 — ` 줄 0개·날짜 붙은 실측·통화·Cloud SQL 실측·`세션이 직접 바꾼 GCP 자원: 없음`·`머지 뒤 자동 스테이징 배포: ` 두 줄·환산·표시 없는 금액(₩·KRW·USD, 숫자 앞뒤 표기 모두 — `KRW 250`·`250 KRW`) 0건·식별자 필드 줄(`프로젝트 ID: …`·청구/결제 계정·project id·billing account 뒤 `:`나 표 칸에 값) 0건 — 사용자 답에서는 날짜·통화·금액·선택값만 옮김. 둘째(§4 일관성, 보류 때도): `\| 프로젝트 필터 \|` 「개인 프로젝트 하나 — 사용자 확인」·미확인 표시 0건·`완결 월 실측:` 줄 파일 전체 정확히 하나·§4 안(2026-12 이후 달이면 월 바로 뒤 합계가 금액 꼴 `M` 한 덩어리 — 사이에 다른 글자 없음, 없으면 §4 금액 줄 전부 「월 실측 아님」 — 「환산」 글자 없는 줄 포함)·`운영 Cloud SQL 월 추정:` 금액·다섯 서비스 중 읽지 않은 것 ↔ `산출 불가(서비스별 금액 없음)` 양방향. 완결 월 정책이 「대기」면 이 둘째 검사의 `없음 — 미완료` 갈래를 지워 부분 기간 문서가 1(12-02 실행 규칙 「완결 월 정책」 (b) — 첫째 검사는 그대로). 나머지: OPERATIONS ≤300·§2(제목 기준) 안 `12-COST.md` 가리킴·PITR 항목 BASE-03·완결 월 없으면 TODOS 후속 항목, docs-limits, diff에 scripts·infra·.github·db·제외 경로 0건 | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*
*Task ID 확정(플래너, 2026-12-06). 12-02는 12-01과 같은 `docs/OPERATIONS.md`·`TODOS.md`를 고치므로 wave 2.*
*머지(r3·r5): 페이즈 PR은 12-01·12-02 같은 브랜치 하나 — 머지 전 확인은 작업 트리가 아니라 PR head 커밋에 커밋된 파일을 읽는다: `b="${PHASE_BRANCH:?페이즈 PR 브랜치}"; git fetch origin "$b" && h=$(git rev-parse FETCH_HEAD) && test "$h" = "$(gh api "repos/{owner}/{repo}/pulls?head=${GITHUB_OWNER:?저장소 소유자}:$b&state=open" -q ".[0].head.sha")" && c=$(git show "$h:.planning/phases/12-base-cleanup/12-COST.md") && test "$(printf '%s\n' "$c" | grep -cE '^사용자 결정: [AB] ')" -eq 1 && test "$(printf '%s\n' "$c" | grep -cE '^결정 (대기|보류) — ')" -eq 0` 종료 코드 0 전에는 draft·머지 금지, 머지는 사용자가 GitHub에서(계획·문서 PR, 세션 머지 훅) — 안내에 확인한 head `$h` 앞 7자리(main 머지가 스테이징 배포 스크립트 전체를 돌림, `deploy.yml:121` → `scripts/deploy.sh:203`·`:207`·`:945-946`). 배포 결과는 머지 뒤 `12-COST.md` §6 「머지 뒤 자동 스테이징 배포:」 줄에.*
*고정 문서 시험(r3): 12-01-02 §4.1 검사와 12-02-03·04 검사는 통과·실패 예시 문서로 확인했다(12-01·12-02 Review Dispositions r3).*
*고정 문서 시험(r4): 12-01-02 §4.1 (나) 작성 명령(마지막 `wc -l` 앞에 주석 필터) 출력 25 = 다섯째 검사 값. 12-02-03·04 금액 정규식은 `KRW 250`·`USD 12`처럼 통화 코드가 앞에 와도 센다(정상 일곱 표기 0, 「월 실측 아님」 없는 `운영 몫 250원 추정` 1). 대기 정책 둘째 검사는 부분 기간 1·완결 월 0(12-01·12-02 Review Dispositions r4).*
*고정 문서 시험(r5): 12-01-02 표 B 검사 — `\| B1 \| 있음 \|` 여섯 줄 + `\| B7 \| 없음 \|` 1, 일곱 번호 한 줄씩 0. 12-01-03 — 지금 OPERATIONS 1, 298행만 치환한 사본 0(300줄, docs-limits 고정 낱말 19개 유지). 12-02-04 둘째 — `2026-12 금액 미입력 — 실측(월 합계` 기본·대기 모두 1, 완결 월 줄 둘·§6에만 있음 1. 12-02-04 첫째·12-02-03 보류 — `프로젝트 ID: sample-erp-demo` 1. 머지 전 확인 — 결정이 로컬(작업 트리·미푸시 커밋)에만 있으면 1, PR head에 커밋되면 0(12-01·12-02 Review Dispositions r5).*

---

## Wave 0 Requirements

- [ ] `.planning/phases/12-base-cleanup/12-BASELINE.md` — BASE-01 산출물(표 A·B·C). 12-01 Task 1이 만든다
- [ ] `.planning/phases/12-base-cleanup/12-COST.md` — BASE-03 산출물(비용·결정). 12-02 Task 1이 만든다
- [ ] 실행 세션 `pnpm install` — 기존 단위 시험 경로

*새 시험 파일은 만들지 않는다(만들면 코드 PR이 되어 `/review` 게이트가 붙는다, CLAUDE.md §4).*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| 두 서버의 실제 월 비용 | BASE-03 | 세션에 청구 조회 자격이 없다(`gcloud billing projects describe` → CREDENTIALS_MISSING, 12-RESEARCH.md) | 메인(오케스트레이터) 세션이 카드를 연다(서브에이전트 실행자는 체크포인트에서 반환). 사용자가 휴대폰으로 GCP 콘솔 청구 보고서를 열어 보고서 「프로젝트」 필터를 개인 프로젝트 하나로 맞추고(카드 예/아니오, 프로젝트 ID는 묻지 않음 — 12-RESEARCH.md:336-337) 기간·통화·크레딧 전 합계·서비스별 금액(Cloud SQL 필수, 나머지 선택)과 완결 월(이동일 2026-11-25 뒤 달력 한 달 전체, 첫 후보 2026-12) 합계(없으면 「없음」)를 읽어 준다 |
| 운영 서버를 둘지 내릴지 | BASE-03 | 사용자 결정 | 메인 세션이 결정 카드(운영 Cloud SQL 월 추정 = 기간 Cloud SQL 금액 ÷ 기간 일수 × 30 ÷ 2, 서비스별 금액이 빠졌으면 나머지 운영 몫 「산출 불가(서비스별 금액 없음)」, 완결 월이 없으면 「월 실측 아님」)로 받고 A·B면 `12-COST.md` §6에 `사용자 결정:` 줄로 남긴다. 보류·기타는 §3·§4를 저장하고 「결정 보류」 한 줄로 적고 멈춘다(BASE-03 미완료, 재보류·재개 때 그 줄을 고침). 완결 월 정책(부분 기간 허용/대기)은 사용자 카드로 정함 — 부분 기간 허용(2026-12-06 14:04 KST) |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
