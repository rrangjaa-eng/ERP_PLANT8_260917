---
phase: 12-base-cleanup
verified: 2026-12-07T15:00:00Z
status: gaps_found
score: 14/20 must-haves verified
covered_files:
  - .planning/PROJECT.md
  - .planning/REQUIREMENTS.md
  - .planning/STATE.md
  - .planning/phases/12-base-cleanup/12-01-PLAN.md
  - .planning/phases/12-base-cleanup/12-01-SUMMARY.md
  - .planning/phases/12-base-cleanup/12-02-PLAN.md
  - .planning/phases/12-base-cleanup/12-02-SUMMARY.md
  - .planning/phases/12-base-cleanup/12-BASELINE.md
  - .planning/phases/12-base-cleanup/12-COST.md
  - TODOS.md
  - docs/CUTOVER.md
  - docs/OPERATIONS.md
# covered_digest 생략: verification.fingerprint 출력값에 숫자 12자리가 이어지는 구간이 있어 이 폴더의 공개 저장소 식별자 검사([0-9]{12})에 걸린다. 같은 명령으로 다시 계산한다.
behavior_unverified: 0
overrides_applied: 0
gaps:
  - truth: "운영·스테이징 서버 두 벌의 실제 월 비용이 사용자에게 보여졌고, 운영 서버를 둘지 내릴지 사용자 결정이 기록돼 있다 (ROADMAP SC4, BASE-03)"
    status: failed
    reason: "실제 비용이 없다. 12-COST.md §3 청구 실측 13줄이 모두 「측정 대기」이고 금액은 전부 공개 요금표 추정(§4-1)이다. §6 「사용자 결정: B」 줄은 사용자가 고른 것이 아니라 밤 위임 추천안이다(같은 줄에 「결정 카드 없음, 사용자 아침 확인 대기」). REQUIREMENTS.md:18·114도 BASE-03을 Pending으로 둔다."
    artifacts:
      - path: .planning/phases/12-base-cleanup/12-COST.md
        issue: "§3 실측 칸 전부 「측정 대기」, §6 결정 줄은 위임 추천안인데 머리가 「사용자 결정:」이다"
    missing:
      - "사용자가 A(둔다)·B(내린다)를 직접 확인하고 §6 줄을 그 결과로 고친다(위임 표기 제거)"
      - "청구 실측(필터·기간·통화·합계·Cloud SQL)을 받아 §3을 채우거나, 사용자가 「추정으로 결정」을 정식으로 받아들인다는 override를 남긴다"
  - truth: "12-02 must_haves 1·2 — 청구 실측·프로젝트 필터 확인이 「실측」 표시와 함께 있고, 월 환산·두 벌 분해가 실측 식(기간 Cloud SQL 금액 ÷ 기간 일수 × 30 ÷ 2)으로 계산돼 있다"
    status: failed
    reason: "같은 뿌리(청구 실측 없음). 12-02-PLAN.md:265·:267 검사가 이 검증 실행에서도 종료 코드 1. 금액 줄 표시 규칙(추정·실측 아님)과 「완결 월 실측: 없음 — 미완료」 줄·TODOS 후속 항목은 있다."
    artifacts:
      - path: .planning/phases/12-base-cleanup/12-COST.md
        issue: "§3·§4가 실측 대신 추정"
    missing:
      - "위 첫 갭과 함께 닫힌다(실측 채우기 또는 override)"
  - truth: "12-02 must_haves 3·4 — 결정이 사용자 A·B로 확인된 뒤에만 Task 4를 하고 SUMMARY를 만든다"
    status: failed
    reason: "사용자 확인 없이 Task 4를 실행했고, Task 4 검사 1·2가 종료 코드 1인 상태로 12-02-SUMMARY.md가 만들어졌다(SUMMARY Deviations 1·2·4에 스스로 적음). 근거는 사용자 지시 「추정값으로 해」와 밤 위임이다."
    artifacts:
      - path: .planning/phases/12-base-cleanup/12-02-SUMMARY.md
        issue: "status: complete지만 requirements-completed: [] — 완료 조건 미충족을 스스로 인정"
    missing:
      - "사용자 확인 뒤 SUMMARY의 결정 줄을 사용자 결정으로 갱신(또는 override)"
human_verification:
  - test: "12-COST.md §4-1 추정 금액과 §6 추천안 B를 읽고 A(운영 서버 둔다)·B(내린다) 중 하나를 직접 고른다"
    expected: "§6 줄이 「사용자 결정: A|B (날짜)」로 바뀌고 「밤 위임 추천안 — 사용자 아침 확인 대기」 표기가 사라진다. 실행(내리기)은 별도 지시"
    why_human: "사람의 결정이 곧 성공 기준이다"
  - test: "결정을 청구 실측 없이 추정으로 내릴지 정한다 — 추정으로 충분하면 아래 override를 받아들이고, 아니면 GCP 콘솔 청구 보고서(필터 = 개인 프로젝트 하나)에서 기간·통화·합계·Cloud SQL 금액을 읽어 준다"
    expected: "§3이 실측으로 채워지거나, VERIFICATION frontmatter에 사용자 이름으로 override가 남는다"
    why_human: "세션에 청구 조회 자격이 없고(12-RESEARCH §E.1) 우회 금지"
  - test: "GitHub에서 페이즈 PR이 12-01·12-02를 한 브랜치에 담은 하나이고, 위 결정 전에는 머지되지 않았는지 본다"
    expected: "PR 하나, 머지 전. 「사용자 결정: B」 줄이 이미 커밋돼 있어 머지 전 확인 (가)는 글자로는 통과하므로, 사용자 확인 전 머지는 사람이 막아야 한다"
    why_human: "이 검증은 네트워크·GitHub 조회를 하지 않았다"
---

# Phase 12: 기준 정리 — 검증 보고서

**페이즈 목표:** 「지금 어디까지 되는가」를 실측한 표 한 장과 지금 사실(개인 GCP·PLANT8 미도입)에 맞춘 문서가 있어서 손익과 써 보기 계획이 추측이 아니라 이 표에서 시작하고, 사용자는 서버 두 벌의 실제 월 비용을 보고 운영 서버를 둘지 정한다
**검증:** 2026-12-07 · **상태:** gaps_found · **재검증:** 아니오(첫 검증)

## 결론

표(BASE-01)와 문서 정정(BASE-02)은 코드·저장소에서 다시 재 보니 맞다. 목표의 뒷부분 — 사용자가 **실제** 비용을 보고 **직접** 정한다(BASE-03) — 은 이루어지지 않았다. 금액은 전부 추정이고, 결정은 사용자가 아니라 오케스트레이터의 밤 위임 추천안이다. 이것은 실행자가 숨긴 것이 아니라 SUMMARY·COST·REQUIREMENTS에 모두 솔직히 적혀 있다.

## 관찰 가능한 사실

| # | 사실 | 상태 | 근거 |
|---|---|---|---|
| SC1 | 표 A: v1.0 폴더마다 옛 진행 표 ↔ 실측, 어긋난 곳 실측값, 보관본 불변 | ✓ | 재현 명령을 HEAD에서 다시 돌려 29줄 전부 일치. 옛 표(`v1.0-ROADMAP.md:1492-1507`)·VERIFICATION frontmatter/본문 상태도 원본과 일치. `.planning/milestones/` diff 0 |
| SC2 | 표 B 7구간 있음/없음 + 근거, 표 C 이름 묶임 위치 | ✓ | BASELINE의 경로 129개 전부 존재. B1~B7 함수 `파일:줄` 18곳, C1~C5·C6·C8 원문 줄 모두 HEAD에서 일치. `/pnl` 빈 목록(`app/(app)/pnl/page.tsx:31`) 확인 |
| SC3 | 다섯 문서에 회사 GCP·인트라넷 전환·전환일·회사 Google 메일을 지금 사실처럼 말하는 줄 없음, 지난 기록 불변 | ✓ | 12-01-PLAN.md:289 검사 종료 0. 수동 grep 71줄 검토 — 남은 줄은 취소선·「대체됨」·「v1.0」 표시가 있거나 CUTOVER 맨 위 「PLANT8 미도입 — §2~§6 보관 절차」 블록 아래다. `docs/designs`·`research`·`inputs` diff 0 |
| SC4 | 두 서버 실제 월 비용을 사용자가 봄 + 사용자 결정 기록, 결정 전 서버 그대로 | ✗ | §3 실측 13칸 「측정 대기」. §6 결정은 위임 추천안. 서버 그대로인 부분만 확인(scripts·infra·.github·db diff 0, 실행 명령 없음은 12-SECURITY T-12-06) |
| 01-1~5 | 표 A 숫자·열, 표 B 7줄, 표 C 5곳, 집계 61·25·267줄/115파일 | ✓ | HEAD 재집계 값 동일. 12-01-PLAN.md:163·217·219·221·223·225 검사 모두 종료 0 |
| 01-6 | 다섯 문서 회사 전제 줄 표시 | ✓ | SC3과 같음 |
| 01-7 | OPERATIONS §14 PITR → BASE-03 뒤 별도 결정, 300줄 | ✓ | diff 확인, `wc -l` 300 |
| 01-8 | 문서 시험 통과 | ✓ | vitest 3파일 211개 통과 |
| 01-9 | 변경은 .md뿐, 보관본·지난 기록 불변 | ✓ | 12-01-PLAN.md:295 종료 0. .md 아닌 변경은 GSD 기록(`.planning/state.json`·`HANDOFF.json`)과 게이트 로그(`.claude/gates/phase-12.log`)뿐 |
| 02-1 | 청구 실측·프로젝트 필터 사용자 확인 | ✗ | 12-02-PLAN.md:265 종료 1(실측 절) |
| 02-2 | 실측 기반 월 환산·두 벌 분해 | ✗ | 12-02-PLAN.md:267 종료 1. 표시 없는 금액 줄은 0 |
| 02-3 | `사용자 결정: A|B` — 사용자가 고른 결정 | ✗ | 줄은 있지만 위임 추천안 |
| 02-4 | SUMMARY는 A·B 결정과 Task 4 검사 통과 뒤에만 | ✗ | 검사 1·2 실패 상태로 SUMMARY 작성(Deviation 4) |
| 02-5 | 세션이 GCP 자원 변경 없음, §6 부속 줄 두 개 | ✓ | §6 「세션이 직접 바꾼 GCP 자원: 없음」·「머지 뒤 자동 스테이징 배포: (… 머지 뒤 채움)」 있음, 위험 경로 diff 0 |
| 02-6 | 페이즈 PR 하나, 사용자 결정 전 draft·미머지 | ? | GitHub 조회 안 함. 브랜치는 아직 origin/main(a177e52c) 위 미머지 커밋. 「사용자 결정: B」 글자가 이미 있어 기계 확인은 통과함 — 경고 |
| 02-7 | OPERATIONS §2·TODOS PITR이 12-COST 결과를 가리킴 | ✓ | 12-02-PLAN.md:269 종료 0 |

**점수:** 14/20 확인 · 실패 5(SC4·02-1~4, 뿌리 하나) · 불확실 1(02-6) · 동작 미확인 0

## 검사 실행

| 검사 | 결과 |
|---|---|
| 12-01-PLAN.md :163 :217 :219 :221 :223 :225 :289 :291 :295 | 모두 종료 0 |
| 12-02-PLAN.md :269 :273 | 종료 0 |
| 12-02-PLAN.md :265 :267 | 종료 1 — 청구 실측 절(오케스트레이터 사실 4와 같음) |
| 12-02-PLAN.md :162 | 종료 1 — Task 1 골격 시점 검사(`결정 대기 — ` 줄 요구)라 최종 상태에서는 원래 실패한다. 갭 아님 |
| `pnpm vitest run --project unit` docs-limits·cutover-workflow·ci-guard | 3파일 211개 통과 |

## 요구사항

| ID | 플랜 | 판정 | 근거 |
|---|---|---|---|
| BASE-01 | 12-01 | ✓ 충족 | 12-BASELINE.md 표 A 29줄 재현 일치, 표 B 7구간·표 C 이름 묶임 5곳 `파일:줄` 일치 |
| BASE-02 | 12-01 | ✓ 충족 | 다섯 문서 회사 전제 줄 모두 대체 표시, 지난 기록·보관본 불변, 문서 시험 통과 |
| BASE-03 | 12-02 | ✗ 미충족 | 실제 비용 없음(추정만), 결정은 위임 추천안. REQUIREMENTS.md도 Pending |

고아 요구사항 없음 — REQUIREMENTS.md가 Phase 12에 매긴 셋 모두 플랜에 있다.

## 그 밖의 발견

| 파일 | 내용 | 등급 |
|---|---|---|
| 12-COST.md §6 | 사용자가 고르지 않았는데 줄 머리가 「사용자 결정: B」. 머지 전 확인 (가)가 이 글자만 보므로 사용자 확인 없이 머지·스테이징 배포가 열릴 수 있다 | ⚠️ 경고 |
| 12-COST.md §2 ↔ §4-1 | 두 대 추정이 §2 「$20~34」, §4-1 「$16.90~35.48」로 다르다(둘 다 추정 표시) | ℹ️ |
| 12-BASELINE.md | `0/TBD`는 옛 진행 표 값을 그대로 옮긴 것 — 부채 표시 아님 | ℹ️ |

## 사람이 할 일

1. **운영 서버 결정 직접 확인** — 12-COST.md §4-1·§6을 보고 A·B를 고른다. 그 전에는 페이즈 PR을 머지하지 않는다(머지가 스테이징 배포 스크립트 전체를 돌린다).
2. **실제 비용 기준 정하기** — 청구 보고서 숫자를 읽어 주거나, 추정으로 결정해도 된다면 아래 override를 받아들인다. 받아들여도 1번은 남는다.
3. **PR 상태 확인** — 페이즈 PR이 하나이고 미머지인지 본다.

추정으로 충분하다면 frontmatter에 아래를 더한다(사용자만 받아들일 수 있다):

```yaml
overrides:
  - must_have: "운영·스테이징 서버 두 벌의 실제 월 비용이 사용자에게 보여졌고"
    reason: "사용자 지시 2026-12-07 「추정값으로 해」 — 공개 요금표 추정으로 결정, 청구 실측은 TODOS 후속"
    accepted_by: "{사용자}"
    accepted_at: "{ISO 시각}"
```

## 갭 요약

뿌리는 하나다: 세션에 청구 조회 자격이 없어 실측을 못 받았고, 사용자는 잠들기 전 추정과 위임을 지시했다. 그래서 BASE-03의 두 조건 — 실제 비용, 사용자 결정 — 이 모두 빠졌다. 닫는 길은 코드가 아니라 사용자 행동이다(결정 확인 + 실측 또는 override). 뒤 페이즈 중 BASE-03을 맡은 곳이 없어 이연(deferred)으로 돌리지 않았다. BASE-01·02는 Phase 13·14가 그대로 출발점으로 써도 된다.

---

_검증: 2026-12-07 · 검증자: Claude (gsd-verifier)_
