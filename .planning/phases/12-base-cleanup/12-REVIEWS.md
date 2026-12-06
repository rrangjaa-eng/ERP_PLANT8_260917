---
phase: 12
reviewers: [plan-eng-review(Opus · 1회차) + Codex outside voice(gpt-6.2-astra, medium)]
reviewed_at: 2026-12-06
plans_reviewed: [12-01, 12-02]
status: INPUT (새 리뷰 아님. 재계획 `/gsd-plan-phase 12 --reviews` 입력 — /mnt/project-files/12-review/eng/eng-review.md 사본. 선례 07.1-REVIEWS.md)
sources:
  - /mnt/project-files/12-review/eng/eng-review.md (정본) · codex-eng-r1.md (Codex 원문)
---

# Phase 12 — REVIEWS (재계획 `--reviews` 입력)

> 재계획 범위(코디네이터 지시, 사용자 카드 「재계획 먼저」 2026-12-06 14:04 KST): 12-02에 T1~T4 반영, 선택 T5(12-01 STATE 줄 번호). 12-01은 그 밖에 바꾸지 않는다.
> T2 갱신: 열린 카드 「서버 비용은 부분 기간 실측으로 운영 서버를 정할까요?」에 사용자가 2026-12-06 14:04 KST 「부분 기간 실측으로 결정」을 골랐다(커밋 c6e0270이 12-02 실행 규칙·12-VALIDATION에 기록). 따라서 「카드 재게시·기본값」 대신 「사용자 결정됨」을 §6에 남기는 것으로 반영한다.

# Phase 12 계획 /plan-eng-review (1회차)

- 대상: `.planning/phases/12-base-cleanup/12-01-PLAN.md`, `12-02-PLAN.md` — PR #404, 브랜치 `claude/project-thread-ykhk6j`, HEAD `c6ddabf`
- 검토일: 2026-12-06 (KST 13시대), 스레드 「Phase 12 계획 eng 리뷰」
- 보고서 위치: 계획 파일은 `.planning/`이라 GSD 밖에서 고치지 않는다(CLAUDE.md §2) → 이 파일이 보고서다. 계획 반영은 재계획 세션 몫(게이트 리뷰 세션에선 플래너 불가).
- 읽은 규칙: CLAUDE.md §4(81·83행 계획 게이트·Codex 범위), §6(126행 Codex 명령), §8(134행 모델). Phase 12는 화면이 없어 `docs/DESIGN.md` §4·`docs/design/SYSTEM.md`는 해당 없음.
- Outside voice: Codex CLI 0.174.0, `gpt-6.2-astra`, 추론 medium, read-only. 원문 `codex-eng-r1.md`(프롬프트 `codex-eng-prompt.md`). 지난 10회차가 본 정규식 세부는 범위에서 뺐다.

## Step 0: Scope Challenge
- 이미 있는 것: 문서 고정 시험 3개(`test/unit/docs-limits.test.ts`, `test/unit/deploy/cutover-workflow.test.ts`, `test/unit/ci-guard.test.ts`) — 계획이 재사용. 새 스크립트·시험 없음.
- 크기: 플랜 2개, 바뀌는 파일 `.md` 8개(신규 2), 새 클래스·서비스 0 → 복잡도 문턱(8파일+ 또는 새 서비스 2+) 경계지만 코드가 아니라 문서라 축소 질문 생략. 범위 그대로(FULL_REVIEW).
- 검색: 새 아키텍처 패턴 없음 → 생략.

## Section 1. Architecture (실행 순서·의존·머지)
1. **[P1] (confidence 8/10) 12-02-PLAN.md:191·192·215 — 멈출 때 SUMMARY에 「BASE-03 미완료」를 적으라는 지시가 재개를 막는다.** 근거: `.claude/gsd-core/workflows/execute-phase.md:327` 「Skip plans where `has_summary: true`」, `.claude/gsd-core/bin/lib/plan-dependency-graph.cjs:123-127` 「a `status: halted` SUMMARY keeps counting as summarized」. 사용자가 며칠 뒤 숫자를 주고 `/gsd-execute-phase 12`를 다시 돌리면 12-02는 건너뛰어진다. 출처: Codex 막음 1, 메인 검토자가 두 줄을 직접 읽어 확인. 
   - 처리(추천안): 멈출 때 `12-02-SUMMARY.md`를 만들지 않는다. 멈춘 사실·다시 열 Task 번호·빠진 값은 `12-COST.md` §3/§6 줄과 `/gsd-pause-work` 인계(`.continue-here.md`)에 남긴다. SUMMARY는 A/B 결정 + Task 4 검사 통과 뒤에만 만든다. 바뀌는 곳: 12-02 191·192·215행, acceptance 230행 「SUMMARY에 …」 문구, verification 314행.
2. **[P2] (7/10) 12-02-PLAN.md:117·187·217 — 완결 월이 없을 때 「부분 기간으로 BASE-03을 닫아도 되는가」를 사용자가 고른 기록이 없다.** ROADMAP.md:61 성공 기준 4는 「실제 월 비용」. 정책은 열린 사용자 카드(「서버 비용은 부분 기간 실측으로 운영 서버를 정할까요?」, 답 없음 → 기본 부분 기간)에 걸려 있다. 출처: Codex 막음 2.
   - 처리(추천안): 기존 카드를 쓰고 새 질문을 만들지 않는다. 12-02 실행 규칙(117행)에 한 줄 — 「Task 2 답 (6)이 「없음」이고 그 카드가 아직 답이 없으면 메인 세션이 Task 3 결정 카드 전에 그 카드를 다시 올린다. 답이 없으면 기본(부분 기간)으로 진행하고 `12-COST.md` §6에 「완결 월 정책: 기본값(사용자 답 없음)」을 적는다」. 검사 정규식은 바꾸지 않는다.
3. **[P2] (7/10) 12-02-PLAN.md:203·218 — Task 2·3 체크포인트 반환에 `Gate: blocking-human`이 없다.** `.claude/gsd-core/workflows/execute-phase.md:1046` — 자동 모드에서 decision 체크포인트는 첫 선택지(「A. 운영 서버 둔다」)를 자동으로 고른다. 지금 `.planning/config.json` `auto_advance: false`라 당장은 안 걸리지만, 이 프로젝트는 밤 위임이 잦다. 출처: Codex 참고 → 메인 검토자가 P2로 올림.
   - 처리(추천안): Task 2·3 반환 문안에 `Gate: blocking-human`을 명시(한 줄씩).
4. **[P3] (7/10) 12-02-PLAN.md:120 — 머지 뒤 스테이징 배포 결과를 §6에 채울 주체가 「머지한 세션」인데, 이 PR은 `.planning`에 `state.json`이 있어 사용자가 GitHub에서 머지한다.** 출처: Codex 참고.
   - 처리(추천안): 「사용자 머지 뒤 코디네이터가 맡긴 스레드가 머지 SHA의 deploy 실행 결과를 확인해 `.planning` 전용 후속 PR로 §6에 적는다」로 고친다.
5. **[P3] (6/10) E3 — 12-BASELINE.md는 12-02 결정까지 main에 못 들어간다.** 12-01 실행 규칙 118행, ROADMAP Phase 13이 이 표를 입력으로 씀. 단일 페이즈 PR 유지 이유(TODOS.md·docs/OPERATIONS.md가 `deploy.yml:14-24` push paths 안 → main 머지 = 스테이징 배포 전체 `deploy.yml:121`, `scripts/deploy.sh:203·207·945-946`)는 타당(Codex도 동의). 처리: 계획 변경 없음. Phase 13 계획 브리프에 「12-01 완료 커밋 SHA와 12-BASELINE.md §5를 페이즈 브랜치에서 읽는다(사전 검토), 정식 선행 조건은 Phase 12 머지」를 넣으라고 코디네이터에 전달.

## Section 2. Code quality (계획 품질)
6. **[P3] (9/10) E1 — 12-01 Task 3 D의 STATE.md 줄 번호(160…403, 측정 커밋 9880002)가 이 브랜치 HEAD에서 이미 +5 밀렸다**(실측: 165·170·171·173·179·181·185·237·407·408). 12-01-PLAN.md:117 「밀렸으면 내용으로 찾아 고친다」와 acceptance 301행의 내용 키로 막히지 않는다. Codex도 「맞음·비차단」. 처리: 재계획 때 줄 번호만 갱신(선택).
7. **[P3] (7/10) E2 — 문서 페이즈에 비해 검사 한 줄 명령이 크다**(12-02 Task 4 둘째 검사의 금액 정규식 M 등). 고정 문서 시험(r3~r5)을 거쳤고, 지금 다시 쓰면 Codex 재검토 회차가 더 든다 → 바꾸지 않는다. 대기 정책을 고를 때 검사 본문을 실행 중에 고쳐야 하는 부담은 1번 처리(멈추면 SUMMARY 없이 재개)로 줄어든다.
- 확인한 것: 회사 전제 문구가 남은 줄을 지금 HEAD에서 다시 뽑아 보니 PROJECT.md 106·107·175·182·183, STATE.md 170·171·173·179·181·185·237·407·408, TODOS.md 5-15, OPERATIONS.md 99·165·203·242 — 모두 12-01 Task 3 편집 목록 안에 있다(빠진 줄 없음).
- 다른 시험이 이 문서 글자를 고정하는지: `test/unit/deploy/deploy-sh.test.ts:996`(stderr의 경로 글자), `test/unit/deploy/workflows.test.ts:63`(paths 글자) — 문서 내용을 읽지 않음. 문서 절 번호를 가리키는 `scripts/deploy.sh:311·356·462`(OPERATIONS §8·§9)는 계획이 절 번호를 바꾸지 않아 안전.

## Section 3. Tests
```
CODE PATHS (문서만 — 코드 경로 없음)          USER FLOWS
[+] 12-01 문서 정정                              [+] 사용자 청구 입력 → 결정
  ├── [★★★] CUTOVER 머리 블록 — docs-limits       ├── [★★ 계획 검사] 필수 값 다 줌 → A/B 기록
  ├── [★★★] OPERATIONS 300줄·고정 낱말 — docs-limits├── [★★ 계획 검사] 필터 「예」 아님 → 멈춤
  ├── [★★ 계획 검사] 표 A 29폴더 재측정 대조        ├── [★★ 계획 검사] 보류 → §6 보류 줄
  ├── [★★ 계획 검사] 표 C 집계 재측정 대조          └── [GAP] 멈춘 뒤 다른 세션에서 재개(1번)
  └── [★★ 계획 검사] diff `.md`만
COVERAGE: 재개 경로 1개 빠짐(1번 처리로 메움). LLM/eval 범위 없음.
```
- 새 시험 파일 없음(계획 방침: `.md` 아닌 파일이 바뀌면 코드 PR). 회귀 위험: 문서 고정 시험 3개를 Task 1·3·4에서 로컬로 돌림 — 충분.

## Section 4. Performance
- No issues found(문서·사용자 입력뿐).

## NOT in scope
- 이름에 묶인 코드 수정(Phase 14 TRY-08·Phase 16), 운영 서버 실제 내리기(사용자 지시 뒤 별도 계획), 저장소 공개 여부 표기 불일치(BASELINE §7 기록만).

## What already exists
- 문서 고정 시험 3개, GSD 체크포인트·pause 흐름(`/gsd-pause-work`), deploy 워크플로의 paths 필터 — 모두 재사용, 새로 만들지 않음.

## Failure modes
| 경로 | 실제 실패 | 대응 | 사용자에게 보이나 |
|---|---|---|---|
| 12-02 멈춤 뒤 재개 | SUMMARY가 있어 재실행이 12-02를 건너뜀 | 1번 처리 | 지금은 조용히 「다 됨」처럼 보일 수 있음 → 1번으로 해소(검증 단계가 BASE-03 미충족을 잡긴 함) |
| 무인 자동 모드 | 결정 카드가 A로 자동 선택 | 3번 처리 | 조용함 → 3번으로 해소 |
| 머지 후 배포 기록 | 주인 없음으로 §6 미기록 | 4번 처리 | 기록 누락 |
- critical gap(시험 없음+처리 없음+조용함): 0 — 1·3번은 처리 후보가 있고 verifier가 BASE-03 미충족을 잡는다.

## Worktree parallelization
- Sequential implementation, no parallelization opportunity(12-02가 12-01 뒤 같은 파일을 고침, wave 2).

## Decision ledger
무인 스레드다. 코디네이터 지시 「판단은 추천안 기본값」에 따라 아래는 추천안으로 정리했고 사용자 답은 아직 없다. 계획 반영은 재계획 세션이 한다.
- R1(1번 SUMMARY 재개) — 추천: 멈출 때 SUMMARY 안 만듦. State: 추천안(사용자 미확인), 반영 대기.
- R2(2번 부분 기간 동의) — 추천: 기존 열린 카드 재사용 + 답 없으면 기본값 기록. State: 추천안, 반영 대기. 사용자 카드는 이미 열려 있음.
- R3(3번 blocking-human) — 추천: 명시. State: 추천안, 반영 대기.
- R4(4번 배포 기록 주체) — 추천: 코디네이터 스레드 + 후속 PR. State: 추천안, 반영 대기.
- R5·R6·R7(E3·E1·E2) — 계획 변경 없음(R6 줄 번호는 선택).
Approval readiness: 사용자 승인 없음 — 모두 추천안 기본값. 반영 전 #404를 ready로 바꾸지 않는다.

## Implementation Tasks
- [ ] **T1 (P1, human ~20분 / CC ~5분)** — 12-02 — 멈출 때 SUMMARY 대신 12-COST.md·pause 인계 · Files: 12-02-PLAN.md 191·192·215·230·314행 · Verify: 플랜 체커 + Codex 변경분 검토
- [ ] **T2 (P2, ~10분 / ~3분)** — 12-02 — 완결 월 정책 카드 재확인·기본값 기록 한 줄 · 117행
- [ ] **T3 (P2, ~5분 / ~2분)** — 12-02 — Task 2·3에 `Gate: blocking-human` · 186·211행 부근
- [ ] **T4 (P3, ~5분 / ~2분)** — 12-02 — 머지 뒤 §6 기록 주체 · 120행
- [ ] **T5 (P3, 선택)** — 12-01 — STATE.md 줄 번호 +5 갱신 · 280-283행

## Completion summary
- Step 0: scope accepted as-is
- Architecture: 5 issues (P1 1, P2 2, P3 2)
- Code Quality: 2 issues (P3)
- Test Review: diagram produced, 1 gap(재개 경로)
- Performance: 0
- NOT in scope / What already exists: written
- TODOS.md updates: 0 proposed
- Failure modes: 0 critical gaps
- Unresolved decisions: 0 new(기존 열린 카드 1장 — 부분 기간 정책)
- Outside voice: codex(gpt-6.2-astra, medium) completed — 막음 2(둘 다 메인 검토자가 근거 확인, 1번은 P1·2번은 P2로 판정), 참고 2
- Parallelization: 1 lane, sequential
- Lake Score: N/A

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex exec (gpt-6.2-astra, medium) via /plan-eng-review | Independent 2nd opinion | 1 | completed | 막음 2, 참고 2, E1~E3 판정 |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | ISSUES OPEN | 7 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — (화면 없음) | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** codex, plan-review, completed, 막음 2(12-02 재개·부분 기간 동의) + 참고 2.
- **CROSS-MODEL:** Claude 지적 E1~E3를 Codex가 모두 맞음/보강·비차단으로 판정. Codex 막음 1은 Claude가 GSD 코드로 확인(P1), 막음 2는 기존 열린 카드가 있어 P2로 낮춤.
- **VERDICT:** NOT CLEARED — eng review required(P1 T1 반영 뒤 변경분만 재확인 1회). 12-01은 그대로 실행 가능.

NO UNRESOLVED DECISIONS
