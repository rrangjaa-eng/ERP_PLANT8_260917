---
phase: "12"
slug: "base-cleanup"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-07"
---

# Phase 12 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.
> 위협 목록은 12-01·12-02 PLAN의 `<threat_model>`(계획 때 작성)에서 모았다. 두 SUMMARY에는 `## Threat Flags`가 없다.
> 문서·측정 페이즈라 코드 변경이 없다. 대조는 계획 검사 명령 재실행·diff·대화 기록(Bash 명령) 검사로 했다.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| 저장소 → 공개 인터넷 | public 저장소라 커밋된 문서가 모두 외부에 보인다 | 문서 글 — GCP 식별자·청구 정보는 민감 |
| 문서 → 고정 시험 | `docs-limits.test.ts`·`cutover-workflow.test.ts`가 문서 낱말·줄 수를 고정한다 | 문서 낱말·줄 수 |
| 결정 기록 → 이후 세션 | STATE.md·PROJECT.md 결정 로그는 뒤 세션의 판단 근거다 | 결정·근거 |
| 사용자 콘솔 → 세션 | 청구 숫자는 사용자가 직접 읽어 준다(이번 실행엔 없음 — 사용자 지시로 공개 요금표 추정) | 날짜·통화·금액 |
| 세션 → GCP 자원 | 세션은 청구 자격이 없고, 자원을 바꾸면 안 된다 | 없음(명령 0회) |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-12-01 | Information Disclosure | 다섯 문서·`12-BASELINE.md`·`12-RESEARCH.md` | high | mitigate | 변수 이름 `GCP_PROJECT_ID`만 쓴다. 식별자 검사 `12-01-PLAN.md:291` — 재측정 때 오탐 1건(12-02 SUMMARY 해시 속 숫자 12개)을 07df41af로 고친 뒤 종료 코드 0. PR 전체 diff 추가 줄의 식별자 패턴 0건 | closed |
| T-12-02 | Tampering | `.planning/milestones/**`·`docs/designs|research|inputs/` | medium | mitigate | diff에 이 경로 0건(`12-01-PLAN.md:295`·`12-02-PLAN.md:273` 종료 코드 0) | closed |
| T-12-03 | Repudiation | STATE.md·PROJECT.md 결정 로그 | low | mitigate | 결정 줄 삭제 없음 — PROJECT.md Key Decisions 두 줄은 취소선과 「✗ 대체됨(2026-12-05 …)」으로 남김. STATE.md에서 지워진 줄은 frontmatter·현재 위치·세션 줄뿐 | closed |
| T-12-04 | Information Disclosure (사실 왜곡) | 메일 발송 계정·조직 정책 문구 | medium | mitigate | TODOS 「알림 메일 발송 계정 정하기」에 「발송 계정은 미정」, `12-BASELINE.md` §6 「확인 못 함」 목록 | closed |
| T-12-05 | Denial of Service | 문서 고정 시험 | medium | mitigate | vitest 3파일(docs-limits·cutover-workflow·ci-guard) 211개 통과, OPERATIONS 300줄·CUTOVER 200줄 이하 | closed |
| T-12-SC | Tampering | pnpm install | low | accept | 새 패키지 없음 — diff에 `package.json`·잠금 파일 0건 | closed(수용) |
| T-12-06 | Tampering | 운영·스테이징 GCP 자원 | high | mitigate | 세션(서브에이전트 포함) Bash 명령 178개 중 gcloud·bq·gsutil·배포 스크립트·workflow 실행 0회(대화 기록 검사). diff에 scripts·infra·.github·db 0건. `12-COST.md` §6 「세션이 직접 바꾼 GCP 자원: 없음」·「머지 뒤 자동 스테이징 배포: (머지 뒤 채움)」 두 줄, 12-02 SUMMARY 「세션이 실행한 gcloud·bq·배포 명령: 없음」 | closed |
| T-12-07 | Elevation of Privilege | 세션 환경의 토큰 | medium | mitigate | 청구 조회 시도 0회(같은 기록 검사). 청구 숫자는 사용자 콘솔에서만 — 이번엔 사용자 지시로 공개 요금표 추정 | closed |
| T-12-08 | Information Disclosure | `12-COST.md`·OPERATIONS·TODOS | high | mitigate | `12-02-PLAN.md:162`(골격 시점 파일) 종료 코드 0, `:265`의 식별자·식별자 필드 절 통과(그 검사 전체는 청구 실측 절에서 1 — 12-VALIDATION 갭 2), `12-01-PLAN.md:291` 0 | closed |
| T-12-09 | Repudiation (판단 근거 왜곡) | 결정 기록·비용 표 | high | mitigate | 표시 없는 금액 줄 0, §4 금액 줄 전부 「추정, 실측 아님」, `완결 월 실측: 없음 — 미완료`, §6 결정 줄에 「밤 위임 추천안 — 결정 카드 없음, 사용자 아침 확인 대기」, BASE-03 Pending 유지. 계획한 Task 4 둘째 검사는 청구 실측 절에서 1(사용자 지시로 실측 대신 추정 — 12-02 SUMMARY 편차 4), 같은 목적의 적응 검사 E1·F1은 0 | closed |
| T-12-10 | Spoofing (입력 오기) | 사용자가 읽어 준 숫자 | low | accept | 받은 숫자를 결정 카드에 다시 보여 줘 바로잡는다. 이번 실행엔 받은 숫자 없음(추정 대체) | closed(수용) |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-12-01 | T-12-SC | 새 패키지 없음, 기존 잠금 파일로 설치만 | 계획(12-01 threat_model, 계획 PR #404 사용자 머지) | 2026-12-06 |
| AR-12-02 | T-12-10 | 받은 숫자를 결정 카드에 다시 보여 줘 사용자가 그 자리에서 바로잡는다 | 계획(12-02 threat_model, 계획 PR #404 사용자 머지) | 2026-12-06 |

*Accepted risks do not resurface in future audit runs.*

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-07 | 11 | 11 | 0 | 오케스트레이터 `/gsd-secure-phase 12`(L1 대조 — ASVS 1·계획 때 위협 목록·열린 위협 0이라 감사 에이전트 생략 규칙) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-07
