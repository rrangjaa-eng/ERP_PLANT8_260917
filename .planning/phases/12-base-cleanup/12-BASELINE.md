# Phase 12 기준 표 — 지금 어디까지 되는가

> 측정 커밋 `4d2da44` · 측정일 2026-12-06 · 실측 기록이다. 코드와 v1.0 보관본은 고치지 않았다. 줄 번호는 측정 커밋 기준 — Phase 13·14가 인용할 때 다시 확인한다.

## 0. 한눈에

- 표 A: 폴더 29개 중 옛 표기와 실측·VERIFICATION 상태가 어긋난 곳 18개(01·03·04.2·04.3·04.4·04.6·05·06·06.1·06.5·06.6·07·07.1·07.2·07.4·07.5·07.6·08). 플랜 0개 폴더(09·10·11)는 기능이 다른 페이즈로 옮겨 가 있어 「코드 없음」이 아니다.
- 표 B: 7구간 모두 코드에 구현이 있다. 「없음」은 `/pnl` 목록 한 곳(B7)이다. 정산 승인 순간의 손익 보관 칸은 확인 못 함.
- 표 C: 이름 때문에 흐름을 막을 수 있는 곳 5곳(C1~C5, 정적 판독만 — 실행 확인은 Phase 14). 나머지는 설정 기본값·화면 글자·서버 자원 이름·주석·시험이다.

## 1. 재현 명령

읽기 전용이다. 스크립트 파일로 만들지 않았다 — 아래를 저장소 루트에서 그대로 돌리면 표 A의 `plan=P summ=S verif=V`와 `x=N open=M`이 다시 나온다. `x`·`open`은 `.planning/milestones/v1.0-ROADMAP.md`에서 폴더 접두어(첫 `-` 앞)로 `- [x] <접두어>-<숫자>`·`- [ ] <접두어>-<숫자>` 줄을 센 값이다.

```bash
cd .planning/milestones/v1.0-phases
for d in */; do d=${d%/}; k=${d%%-*}; q=${k//./\\.}
  p=$(find "$d" -maxdepth 1 -name '*-PLAN.md' | wc -l | tr -d ' ')
  s=$(find "$d" -maxdepth 1 -name '*-SUMMARY.md' | wc -l | tr -d ' ')
  v=$(find "$d" -maxdepth 1 -iname '*VERIFICATION*.md' | wc -l | tr -d ' ')
  x=$(grep -cE "^\s*- \[x\] (\*\*)?$q-[0-9]" ../v1.0-ROADMAP.md)
  o=$(grep -cE "^\s*- \[ \] (\*\*)?$q-[0-9]" ../v1.0-ROADMAP.md)
  echo "$d plan=$p summ=$s verif=$v x=$x open=$o"
done
grep -m1 -E '^status:' */*VERIFICATION*.md            # frontmatter 상태
grep -nE '^\*\*(Status|상태):\*\*' */*VERIFICATION*.md   # 본문 상태
```

## 2. 표 A — v1.0 폴더 실측

옛 진행 표는 `.planning/milestones/v1.0-ROADMAP.md:1492-1507`(「## Progress」)이다. 표에 행이 없는 폴더(04.3·04.5·04.6·06.x·07.x)는 「표에 없음」으로 적었다. 04.3은 Phase 목록 줄(`v1.0-ROADMAP.md:34`)이 `[ ]`다.

| 폴더 | 옛 진행 표 | 옛 체크박스 | 실측 | VERIFICATION frontmatter | VERIFICATION 본문 | 어긋남 | 코드 위치 |
|---|---|---|---|---|---|---|---|
| 01-deploy-skeleton-login | 8/8 Complete | x=8 open=0 | plan=8 summ=8 verif=1 | human_needed | human_needed | 있음 — 옛 표 Complete ↔ VERIFICATION human_needed | `lib/auth.ts` `app/(auth)/login/login-form.tsx` |
| 02-design-system-app-shell | 8/8 Complete | x=8 open=0 | plan=8 summ=8 verif=1 | passed | passed | 없음 | `ui/shell/TopBar.tsx` `app/(app)/account/page.tsx` |
| 03-permissions-settings-masters | 7/7 Complete | x=7 open=0 | plan=7 summ=7 verif=1 | passed | Status 2줄: :464 passed, :711 human_needed(addendum) | 있음 — 본문 상태 2줄이 갈림 | `domain/permissions/roles.ts` `domain/settings/keys.ts` |
| 04-project-quote-ledger | 44/44 Complete | x=44 open=0 | plan=44 summ=44 verif=1 | passed | passed | 없음 | `domain/projects/index.ts` `domain/quotes/lines.ts` |
| 04.1-approvals-leave | 7/7 Complete | x=7 open=0 | plan=7 summ=7 verif=1 | passed | human_needed → passed(2026-10-01 정식화 기록) | 없음 — 본문이 passed로 정식화됐다고 적음 | `domain/leave/index.ts` `domain/approvals/index.ts` |
| 04.2-notify-holidays-foundation | 15/15 Complete | x=15 open=0 | plan=15 summ=15 verif=1 | passed | human_needed | 있음 — frontmatter ≠ 본문 | `domain/notify/tick.ts` `repositories/notifications.ts` |
| 04.3-qr-certificate-intake | 표에 없음(Phase 목록 `[ ]`) | x=17 open=0 | plan=17 summ=17 verif=0 | — | — | 있음 — Phase 목록 `[ ]` ↔ 플랜 체크박스 17/17·SUMMARY 17 | `domain/certs/intake.ts` `repositories/cert-events.ts` |
| 04.4-restore-rehearsal-and-login-status | 6/6 Complete | x=6 open=0 | plan=6 summ=6 verif=1 | passed(previous_status: 「frontmatter passed / 본문 human_needed (불일치)」) | passed(최초 본문은 human_needed였고 UAT에서 pass로 종결) | 있음 — 최초 frontmatter ≠ 본문(스스로 기록), 지금은 둘 다 passed | `scripts/restore-rehearsal-cli.ts` `app/(app)/admin/system-status/page.tsx` |
| 04.5-custom-field-admin | 표에 없음 | x=9 open=0 | plan=9 summ=9 verif=0 | — | — | 없음 | `app/(app)/admin/field-definitions/page.tsx` `domain/custom-fields/access.ts` |
| 04.6-a | 표에 없음 | x=32 open=0 | plan=33 summ=32 verif=0 | — | — | 있음 — PLAN 33 ↔ SUMMARY 32(04.6-32는 PLAN만, 04.6-33은 둘 다) | `app/(app)/dev/components/page.tsx` `ui/table/Table.module.css` |
| 05-expense-approval-leave | 0/15 Planned | x=0 open=15 | plan=15 summ=15 verif=1 | gaps_found | gaps_found (작은 갭 1 — 화면 경로 하나) + 사람 확인 4 | 있음 — 옛 표 0/15 ↔ SUMMARY 15 + gaps_found | `domain/expenses/index.ts` `domain/expenses/gate.ts` |
| 06-payment-evidence-cards | 38/38 In Progress | x=38 open=0 | plan=38 summ=38 verif=1 | human_needed | human_needed | 있음 — 옛 표 In Progress ↔ SUMMARY 38/38 · human_needed | `domain/corp-card-usages/index.ts` `domain/payments/index.ts` |
| 06.1-evidence-bulk-intake | 표에 없음 | x=16 open=0 | plan=16 summ=16 verif=1 | passed | human_needed | 있음 — frontmatter ≠ 본문 | `domain/evidence/index.ts` `app/(app)/expenses/evidence/evidence-table.tsx` |
| 06.2-view-scope | 표에 없음 | x=12 open=0 | plan=12 summ=12 verif=1 | passed | passed(2026-10-10 사람 확인 4건 해소) | 없음 | `domain/projects/status.ts` `domain/projects/ledger.ts` |
| 06.3-leave-overlap-holiday | 표에 없음 | x=3 open=0 | plan=3 summ=3 verif=1 | passed | passed(`**상태:**` 칸) | 없음 | `domain/leave/days.ts` `app/(app)/leave/actions.ts` |
| 06.4-admin-cap | 표에 없음 | x=4 open=0 | plan=4 summ=4 verif=1 | passed | passed(`**상태:**` 칸) | 없음 | `domain/people/seat-rules.ts` `repositories/seats.ts` |
| 06.5-payment-followup | 표에 없음 | x=11 open=0 | plan=11 summ=11 verif=1 | passed | human_needed(`**상태:**` 칸) | 있음 — frontmatter ≠ 본문 | `domain/payments/targets.ts` `repositories/payment-targets.ts` |
| 06.6-withdraw-guard | 표에 없음 | x=1 open=0 | plan=1 summ=1 verif=1 | passed | human_needed | 있음 — frontmatter ≠ 본문 | `domain/approvals/route.ts` `domain/expenses/index.ts` |
| 07-schedule-notify-audit | 0/TBD Not started | x=0 open=28 | plan=28 summ=28 verif=1 | gaps_found | gaps_found | 있음 — 옛 표 0/TBD ↔ SUMMARY 28 + gaps_found | `domain/notify/condition-kinds.ts` `domain/expenses/dto.ts` |
| 07.1-carryover-followup | 표에 없음 | x=20 open=0 | plan=20 summ=21 verif=1 | passed | human_needed(`**상태:**` 칸) | 있음 — PLAN 20 ↔ SUMMARY 21(07.1-06b는 SUMMARY만) + frontmatter ≠ 본문 | `domain/people/index.ts` `domain/action-log/detail-lines.ts` |
| 07.2-new-features | 표에 없음 | x=13 open=6 | plan=19 summ=19 verif=0 | — | — | 있음 — 체크박스 미완 6 ↔ SUMMARY 19 | `app/(app)/leave/[id]/page.tsx` `ui/status-tag/status-map.ts` |
| 07.3-management-fund-scope | 표에 없음 | x=4 open=0 | plan=4 summ=4 verif=0 | — | — | 없음 | `domain/seed/fund-scope.ts` `domain/seed/role-defaults.ts` |
| 07.4-document-print | 표에 없음 | x=0 open=3 | plan=3 summ=3 verif=0 | — | — | 있음 — 체크박스 미완 3 ↔ SUMMARY 3 | `app/print/settlements/[id]/load.ts` `app/print/settlements/[id]/layout.tsx` |
| 07.5-custom-fields-rollout | 표에 없음 | x=0 open=5 | plan=5 summ=5 verif=0 | — | — | 있음 — 체크박스 미완 5 ↔ SUMMARY 5 | `domain/custom-fields/access.ts` `ui/custom-field/CustomField.module.css` |
| 07.6-revenue-archive | 표에 없음 | x=0 open=1 | plan=1 summ=1 verif=0 | — | — | 있음 — 체크박스 미완 1 ↔ SUMMARY 1 | `domain/revenue/archive.ts` `domain/revenue/archive-rules.ts` |
| 08-cutover | 3/8 In Progress | x=3 open=5 | plan=8 summ=4 verif=0 | — | — | 있음 — 옛 표 3 ↔ SUMMARY 4(08-01·02·04·05), PLAN 8. PLANT8 미도입으로 이행하지 않는 페이즈 | `domain/cutover/index.ts` `domain/cutover/tables.ts` |
| 09-project-pnl | 0/TBD Not started | x=0 open=0 | plan=0 summ=0 verif=0 | — | — | 없음 — 옛 표 0/TBD = 실측 플랜 0 | (가) 폴더 산출물: CONTEXT·DISCUSSION-LOG만 — 이 폴더가 만든 코드 없음. (나) 현재 구현 위치: 프로젝트 손익 계산은 Phase 07이 만들었다 — `domain/projects/profit-summary.ts`(07-18 SUMMARY가 만듦, 07.4-03 SUMMARY가 고침, 근거 `v1.0-ROADMAP.md:1538`은 착수 조건). 화면 `app/(app)/projects/[id]/page.tsx:172`, 목록 `app/(app)/pnl/page.tsx`는 빈 목록(표 B7). 정산 승인 순간 스냅샷은 확인 못 함 |
| 10-team-pnl-goals-incentive | 0/TBD Not started | x=0 open=0 | plan=0 summ=0 verif=0 | — | — | 없음 — 옛 표 0/TBD = 실측 플랜 0 | (가) 폴더 산출물: CONTEXT·DISCUSSION-LOG만 — 이 폴더가 만든 코드 없음. (나) 현재 구현 위치: 커스텀 필드(화면 항목 추가)는 04.5·07.5로 옮김(`v1.0-ROADMAP.md:41`·`:1452`·`:1465`) — `domain/custom-fields/access.ts`. 팀 손익·연간 목표·인센티브: 찾지 못함(git grep -liE 'incentive\|인센티브\|연간 ?목표\|팀 손익' domain repositories app lib ui db/schema 결과는 `domain/permissions/info-items.ts` 정보 노출 항목 이름 한 줄뿐, 계산·화면 없음) |
| 11-other-income-certificate | 0/TBD Not started | x=0 open=0 | plan=0 summ=0 verif=0 | — | — | 없음 — 옛 표 0/TBD = 실측 플랜 0 | (가) 폴더 산출물: CONTEXT·DISCUSSION-LOG만 — 이 폴더가 만든 코드 없음. (나) 현재 구현 위치: 행사 QR·당첨자·수령자 제출·열람·파기·인쇄는 04.3으로 옮김(`v1.0-ROADMAP.md:1474`) — `domain/certs/intake.ts` `domain/certs/purge.ts`. 경품 지출결의 연결·세금 제안: 찾지 못함(git grep -nE '세금 제안\|경품 지출' domain app 결과 0건. `domain/code-tables/tax-rule.ts`는 증빙 종류별 세금 규칙 계약일 뿐 이 페이즈 산출물인지는 확인 못 함) |

코드 위치 칸은 「그 파일이 지금 저장소에 있다」(`git ls-files`로 확인)까지만 뜻한다 — 동작은 확인하지 않았다. 폴더 SUMMARY의 `key-files`에서 골랐다.

## 3. 표 B — 써 보기 흐름 7구간

「있음」은 코드에 구현이 있다는 뜻이다. 끝까지 도는지는 Phase 14가 확인한다. 각 `파일:줄`은 측정 커밋에서 열어 함수 이름을 확인했다.

| # | 구간 | 판정 | 화면 경로 | 주요 함수(파일:줄) | 실행 확인 |
|---|---|---|---|---|---|
| B1 | 프로젝트 등록 | 있음 | `app/(app)/projects/page.tsx` `app/(app)/projects/project-form.tsx:116` | `createProject` `domain/projects/index.ts:669`, 액션 `createProjectAction` `app/(app)/projects/actions.ts:58` | Phase 14 — 등록 폼 필수 칸, 번호 채번 |
| B2 | 견적 | 있음 | `app/(app)/projects/[id]/page.tsx` `app/(app)/projects/[id]/quote-table.tsx` | `saveProjectLedgerAction` `app/(app)/projects/actions.ts:185` → `saveProjectLedger` `domain/projects/ledger.ts:158` → `saveQuoteLines` `domain/quotes/lines.ts:2048`. 차수 `createRevisionFromCurrent` `domain/quotes/revisions.ts:72`, 고객 승인 `setCustomerApproval` `domain/quotes/revisions.ts:180`(액션 `app/(app)/projects/actions.ts:375`) | Phase 14 — 견적 줄 실행가·승인 차수 |
| B3 | 지출결의 | 있음 | `app/(app)/expenses/new/page.tsx` `app/(app)/expenses/[id]/page.tsx` | `createExpenseFromLines` `domain/expenses/index.ts:777`(액션 `app/(app)/expenses/actions.ts:64`), 제출 `submitExpense` `domain/expenses/index.ts:1186`(액션 `app/(app)/expenses/actions.ts:163`) | Phase 14 — 줄 → 문서 변환 |
| B4 | 결재 | 있음 | `app/(app)/approvals/page.tsx` | `submitDocument` `domain/approvals/index.ts:328`, `approveDocument` `domain/approvals/index.ts:715`(액션 `app/(app)/approvals/actions.ts:39`), 폴백 `FALLBACK_ROLE_ID` `domain/approvals/index.ts:84` | Phase 14 — 결재선 3단 담당 존재 여부(표 C) |
| B5 | 지급·증빙 | 있음 | `app/(app)/expenses/[id]/payment-section.tsx` `app/(app)/expenses/(list)/page.tsx` `app/(app)/expenses/evidence/page.tsx` | `completeExpensePayment` `domain/payments/index.ts:489`(액션 `app/(app)/expenses/[id]/actions.ts:38`), 증빙 `requestEvidenceUpload` `domain/evidence/index.ts:375`·`completeEvidenceUpload` `domain/evidence/index.ts:450` | Phase 14 — 자금 권한 게이트(C1), 증빙 본부 공개(C5) |
| B6 | 정산 결재 | 있음 | `app/(app)/projects/[id]/settlement/page.tsx` | `submitSettlement` `domain/settlements/index.ts:396`(액션 `app/(app)/projects/actions.ts:330`), 미결 점검 `domain/pre-settle-check/index.ts`. 정산 승인 순간 손익 스냅샷 칸: 확인 못 함(Phase 13 계획 전 조사) | Phase 14 |
| B7 | 손익 | 상세 있음 / `/pnl` 목록 없음 | `app/(app)/projects/[id]/page.tsx` `app/(app)/pnl/page.tsx` | `loadProjectProfit` `domain/projects/index.ts:549` → `summarizeProjectProfit` `domain/projects/profit-summary.ts:10`. `/pnl` 빈 목록 근거: `app/(app)/pnl/page.tsx:31`. 증빙액·승인액 우선순위 없음: `domain/projects/profit-summary.ts:3-4`(기준 − 실행가뿐) | Phase 14 |

## 4. 표 C — PLANT8 회사·조직 이름에 묶인 곳

### 4.1 집계

범위 `domain repositories lib app ui db scripts public infra`(마이그레이션 제외, `db/migrations`는 0건) + `test`. 이름 패턴은 넷이다: `경영관리본부|기획본부|PLANT8|플랜트8`.

- 전체: 61줄 — `git grep -nE '경영관리본부|기획본부|PLANT8|플랜트8' -- domain repositories lib app ui db scripts public infra ':!db/migrations' | wc -l`
- 주석 아닌 줄: 25줄 — `git grep -nE '경영관리본부|기획본부|PLANT8|플랜트8' -- domain repositories lib app ui db scripts public infra ':!db/migrations' | grep -vE ':[0-9]+:\s*(//|\*|/\*|#)' | wc -l`
- 시험(test/): 267줄 · 115파일 — 줄 `git grep -nE '경영관리본부|기획본부|PLANT8|플랜트8' -- test | wc -l`, 파일 `git grep -lE '경영관리본부|기획본부|PLANT8|플랜트8' -- test | wc -l`

분류(줄 머리 `//`·`*`·`#`로 자동 분류했고 경계 사례는 수동 확인 못 함):

| 분류 | 줄 수 | 대표 위치 | 넘길 곳 |
|---|---|---|---|
| 흐름을 막을 수 있음 — 시드가 이름으로 본부를 찾아 설정 uuid를 채움 | 4 | `domain/seed/fund-scope.ts:34` `domain/seed/approvals-leave.ts:15` `domain/seed/expenses.ts:21` `domain/seed/settlements.ts:9` | TRY-08 |
| 설정 기본값 — 시드가 만드는 본부·팀 이름과 증빙 본부 조회 | 3 | `domain/seed/index.ts:165` `domain/seed/index.ts:166` `domain/seed/index.ts:332` | DET-02(Phase 16) · C5는 TRY-08 |
| 화면·인쇄·메일 글자 | 14 | `app/layout.tsx:8` `ui/shell/TopBar.tsx:174` `ui/auth-frame/AuthFrame.tsx:10` `app/print/_frame/company-line.ts:26` `app/print/_frame/print-frame.module.css:13` `app/print/certs/[id]/print-sheet.tsx:73` `app/c/[token]/intake-flow.tsx:164` `domain/certs/consent.ts:26` | DET-01(Phase 16) |
| 서버 자원 이름·스크립트 | 5 | `scripts/bootstrap-gcp.sh:100` `scripts/bootstrap-gcp.sh:115` `scripts/bootstrap-gcp.sh:120` `scripts/bootstrap-gcp.sh:125`(표시 이름), `scripts/gsd-relativize.sh:5`(경로 주석) — `plant8-` 접두어는 Phase 16도 그대로 두기로 함(ROADMAP.md:119) | 해당 없음 |
| 주석 | 35 | `domain/permissions/menus.ts` `domain/permissions/info-items.ts` `domain/settings/keys.ts` 등 | 해당 없음 |
| 테스트 | 267줄/115파일 | 흐름과 무관. 새 코드 이름 금지 검사 범위를 정할 때 참고 | PL-07(Phase 13) |

(25줄 = 위 흐름 4 + 기본값 3 + 글자 14 + 서버 자원 4. 61줄 = 25 + 주석 35 + gsd-relativize 주석 1.)

### 4.2 상세

| # | 위치(파일:줄) | 읽은 줄 원문 | 분류 | 영향 가설 | 확인 상태 | 넘길 곳 |
|---|---|---|---|---|---|---|
| C1 | `domain/seed/fund-scope.ts:34` | `const mgmt = await findOrgUnitByName(viewer, "경영관리본부");` | 흐름을 막을 수 있음 | 자금 권한 게이트(FUND_DIVISION_ORG_UNIT)가 빈 본부를 가리키거나 비어 fail-closed. 설정이 비면 자금 기능은 회사 전체 계급만 쓴다(`domain/settings/keys.ts:1428-1429`). 못 찾으면 `seed.fund_division_missing` 경고만 남기고 넘어간다(`domain/seed/fund-scope.ts:35`). 이름 조회는 시드 1회뿐이고 런타임은 설정 uuid만 본다(`domain/seed/fund-scope.ts:28-29`) | 정적 판독: 막을 수 있음 / 실행 확인: Phase 14 | `TRY-08` |
| C2 | `domain/seed/approvals-leave.ts:15` | `const mgmt = await findOrgUnitByName(viewer, "경영관리본부");` | 흐름을 막을 수 있음 | 연차 결재선 3단 특정 부서 설정이 못 찾으면 비어 `resolveStepScope`가 대상 id null을 돌려주고(`domain/approvals/index.ts:181-183`), `resolveHolders`는 후보 0명으로 본다(`domain/approvals/route.ts:136`). 빈 자리는 폴백 `role-ceo`로 간다(`domain/approvals/route.ts:239`), 대표가 없으면 `no_fallback_holder`(`domain/approvals/route.ts:256-257`) | 정적 판독: 막을 수 있음 / 실행 확인: Phase 14 | `TRY-08` |
| C3 | `domain/seed/expenses.ts:21` | `const mgmt = await findOrgUnitByName(viewer, "경영관리본부");` | 흐름을 막을 수 있음 | 지출결의 결재선 3단 특정 부서 설정. 같은 사슬(`domain/approvals/index.ts:181-183` → `domain/approvals/route.ts:136` → 폴백 `domain/approvals/route.ts:239`)이 B3·B4를 막을 수 있다. 새 DB에서는 `domain/seed/index.ts:165-166`이 같은 이름 본부를 먼저 만들어 조회는 성공하지만 가짜 회사 사람이 없는 빈 본부를 가리킨다 | 정적 판독: 막을 수 있음 / 실행 확인: Phase 14 | `TRY-08` |
| C4 | `domain/seed/settlements.ts:9` | `const mgmt = await findOrgUnitByName(viewer, "경영관리본부");` | 흐름을 막을 수 있음 | 정산 결재선 3단 특정 부서 설정. 같은 사슬이 B6 정산 결재를 막을 수 있다(대표 없으면 `domain/approvals/route.ts:256-257`) | 정적 판독: 막을 수 있음 / 실행 확인: Phase 14 | `TRY-08` |
| C5 | `domain/seed/index.ts:332` | `const planningDivision = await findOrgUnitByName(viewer, "기획본부");` | 흐름 일부를 막을 수 있음(B5 증빙 본부 공개) | `findOrgUnitByName`이 못 찾으면 설정 `EVIDENCE_VISIBILITY_DIVISION_ORG_UNIT`가 비고(`domain/settings/keys.ts:1413-1415` — 화면은 본부 선택지를 숨김, PA-DIV-UNSET) → `readDivision`이 null(`domain/evidence-records/index.ts:387`) → 본부 공개 줄이 하나라도 든 저장은 전부 거부(`domain/evidence-records/index.ts:792` INVALID_REQUEST). 새 DB에서는 `domain/seed/index.ts:165`가 같은 이름 본부를 먼저 만들어 조회는 성공 | 정적 판독: 막을 수 있음 / 실행 확인: Phase 14 | `TRY-08`(재현 대상) · 기본값 정리 DET-02(Phase 16) |
| C6 | `domain/seed/index.ts:165` | `{ orgUnit: { name: "기획본부", sortOrder: 0 }, team: { name: "기획1팀", sortOrder: 0 } },` (다음 줄 166은 「경영관리본부」·「경영관리팀」) | 설정 기본값 — 시드가 만드는 본부·팀 이름 | 이름이 다른 회사에서는 시드가 이 이름의 본부를 먼저 만들어 C1~C5의 조회가 성공하지만 빈 본부를 가리킨다 | 정적 판독 | DET-02(Phase 16) |
| C7 | `domain/approvals/index.ts:84` | `export const FALLBACK_ROLE_ID = "role-ceo";` | 설정 기본값 — 계급 id(구조 키, 회사 이름 아님) | 폴백 결재자가 대표 계급에 고정. 계급 id를 설정 기본값으로 박은 곳 `domain/settings/keys.ts`와 `domain/certs/review.ts:39`도 같은 종류 | 정적 판독 | DET-02(Phase 16) |
| C8 | `app/layout.tsx:8` | `title: "PLANT8 ERP",` | 화면·인쇄·메일 글자 | 화면 제목·로그인 틀(`ui/auth-frame/AuthFrame.tsx:10`)·상단 바(`ui/shell/TopBar.tsx:174`)·인쇄(`app/print/_frame/company-line.ts:26`)·수령자 화면(`app/c/[token]/intake-flow.tsx:164`)·동의문(`domain/certs/consent.ts:26`)의 글자. 흐름은 막지 않는다 | 정적 판독 | DET-01(Phase 16) |
| C9 | `scripts/demo-data.ts:63` | 견본 이메일 도메인 상수(원문은 주소 형태라 옮기지 않는다) | 견본 데이터 | 가짜 회사 만들기가 바꿀 곳 | 정적 판독 | TRY-01 |

푸는 방향 후보(결정 아님): 260907의 갈래 속성 — `.planning/research/ERP260907-CONTEXT.md:166`. 결정은 Phase 14 TRY-08·Phase 16.

## 5. Phase 13 입력 — 손익 재료

ROADMAP Phase 13 「Depends on」의 손익 재료 넷. 「있음」은 코드에 있다는 뜻이다(표 B 재사용).

| 재료 | 판정 | 코드 위치 |
|---|---|---|
| 견적 줄 | 있음 | `saveQuoteLines` `domain/quotes/lines.ts:2048` |
| 지출결의 승인액 | 있음 | `submitExpense` `domain/expenses/index.ts:1186` → `approveDocument` `domain/approvals/index.ts:715` |
| 증빙액 | 있음 | `completeEvidenceUpload` `domain/evidence/index.ts:450`, 증빙 기록 `domain/evidence-records/index.ts` |
| 정산 결재 | 있음 | `submitSettlement` `domain/settlements/index.ts:396` |

없음: `/pnl` 목록(`app/(app)/pnl/page.tsx:31`)과 증빙액·승인액 우선순위(현재는 기준 − 실행가뿐, `domain/projects/profit-summary.ts:3-4`). 260907은 증빙 공급가 > 지출결의 승인액 > 견적 실행가 + 정산 시점 스냅샷 순서였다(`.planning/research/ERP260907-CONTEXT.md:86`·`:246`·`:285`, 원본 미열람). 정산 승인 순간 손익 값을 보관하는 칸: 확인 못 함.

## 6. 확인 못 함

1. 이름 묶임이 실제로 흐름을 막는지 — 정적 판독만 했고 돌려 보지 않았다(Phase 14 TRY-08).
2. 정산 승인 순간 손익 스냅샷 칸이 있는지(Phase 13 계획 전 조사).
3. 개인 GCP에도 서비스 계정 키 생성 조직 정책이 걸려 있는지 — `docs/OPERATIONS.md:167-170`은 고치지 않았다.
4. 운영 DB에 실데이터가 있는지 — `docs/CUTOVER.md:27` 서술은 작성 시점 것이다.
5. GitHub 변수 `GCP_PROJECT_ID` 등이 지금 가리키는 프로젝트.
6. 메일 발송 계정이 지금 어떤 상태인지 — 문서에는 「발송 계정 미정」으로만 적었다.
7. 260907 원본 저장소와 `notes/260907-screen-compare/` — 이 환경에 없다. 정리본 인용만 했다.
8. 표 C 자동 분류(주석 필터)의 경계 사례.
9. 표 A 코드 위치 칸의 파일이 실제로 동작하는지 — 존재만 확인했다.
10. 05·07의 `gaps_found`가 지금 코드에서 해소됐는지.

## 7. 범위 밖 발견(고치지 않음)

저장소 공개 여부 표기 불일치 — `.planning/STATE.md:186-187`·`docs/OPERATIONS.md:98`은 「비공개」라 쓰지만 2026-12-06 오케스트레이터가 `gh api`로 public을 확인했다. BASE-02 대상 문구(회사 GCP·전환·전환일·회사 메일)가 아니어서 이 페이즈는 고치지 않는다.

## 8. 비용·운영 서버 결정

BASE-03 — `12-COST.md`(12-02)
