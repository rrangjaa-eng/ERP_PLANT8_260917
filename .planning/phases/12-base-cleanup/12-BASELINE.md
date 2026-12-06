# Phase 12 기준 표 — 지금 어디까지 되는가

> 측정 커밋 `4d2da44` · 측정일 2026-12-06 · 실측 기록이다. 코드와 v1.0 보관본은 고치지 않았다. 줄 번호는 측정 커밋 기준 — Phase 13·14가 인용할 때 다시 확인한다.

## 0. 한눈에

- 표 A 어긋남: (Task 2에서 채움)
- 표 B 「없음」 구간: (Task 2에서 채움)
- 표 C 「막을 수 있음」: (Task 2에서 채움)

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

| 폴더 | 옛 진행 표 | 옛 체크박스 | 실측 | VERIFICATION frontmatter | VERIFICATION 본문 | 어긋남 | 코드 위치 |
|---|---|---|---|---|---|---|---|
| 05-expense-approval-leave | 0/15 Planned | x=0 open=15 | plan=15 summ=15 verif=1 x=0 open=15 | gaps_found | gaps_found (작은 갭 1 — 화면 경로 하나) + 사람 확인 4 | 있음 — 옛 표 0/15 ↔ SUMMARY 15 + gaps_found | `domain/expenses/index.ts` `domain/expenses/gate.ts` |

(나머지 28줄은 Task 2에서 채운다.)

## 3. 표 B — 써 보기 흐름 7구간

| # | 구간 | 판정 | 화면 경로 | 주요 함수(파일:줄) | 실행 확인 |
|---|---|---|---|---|---|
| B7 | 손익 | 상세 있음 / `/pnl` 목록 없음 | `app/(app)/projects/[id]/page.tsx` `app/(app)/pnl/page.tsx` | `loadProjectProfit` `domain/projects/index.ts:549` → `summarizeProjectProfit` `domain/projects/profit-summary.ts:10`. `/pnl` 빈 목록 근거: `app/(app)/pnl/page.tsx:31` | Phase 14 |

(B1~B6은 Task 2에서 채운다.)

## 4. 표 C — PLANT8 회사·조직 이름에 묶인 곳

### 4.2 상세

| # | 위치(파일:줄) | 읽은 줄 원문 | 분류 | 영향 가설 | 확인 상태 | 넘길 곳 |
|---|---|---|---|---|---|---|
| C1 | `domain/seed/fund-scope.ts:34` | `const mgmt = await findOrgUnitByName(viewer, "경영관리본부");` | 흐름을 막을 수 있음 | 자금 권한 게이트(FUND_DIVISION_ORG_UNIT)가 빈 본부를 가리키거나 비어 fail-closed | 정적 판독: 막을 수 있음 / 실행 확인: Phase 14 | `TRY-08` |

(§4.1 집계와 C2 이후는 Task 2에서 채운다.)

## 5. Phase 13 입력 — 손익 재료

(Task 2에서 채움)

## 6. 확인 못 함

(Task 2에서 채움)

## 7. 범위 밖 발견(고치지 않음)

(Task 2에서 채움)

## 8. 비용·운영 서버 결정

BASE-03 — `12-COST.md`(12-02)
