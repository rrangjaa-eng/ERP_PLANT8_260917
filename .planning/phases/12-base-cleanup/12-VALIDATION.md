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
| 12-01-* | 01 | 1 | BASE-01 | — | N/A | shell | 표 A 행 = `.planning/milestones/v1.0-phases` 폴더 수, 숫자 = 재측정 값(RESEARCH V 표) | ❌ W0(`12-BASELINE.md`) | ⬜ pending |
| 12-01-* | 01 | 1 | BASE-01 | — | N/A | shell | 표 B·C의 모든 `app/`·`domain/`·`repositories/` 경로가 존재 | ❌ W0 | ⬜ pending |
| 12-01-* | 01 | 1 | BASE-02 | T-12-01 | 공개 저장소에 GCP 프로젝트 ID·비밀값을 새로 적지 않음 | shell | 5개 파일 회사 전제 문구 grep 0건, 제외 경로 diff 0건, `.md` 외 diff 0건 | ✅ | ⬜ pending |
| 12-01-* | 01 | 1 | BASE-02 | — | N/A | unit | `pnpm vitest run test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts` | ✅ 기존 | ⬜ pending |
| 12-02-* | 02 | 1 | BASE-03 | T-12-02 | 서버 변경 명령 없음(결정 전 그대로) | shell | 비용 숫자마다 「실측/추정」 표시, `사용자 결정:` 줄 존재, 배포·인프라 경로 diff 0건 | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*
*Task ID는 플랜 작성 뒤 플래너가 확정한다.*

---

## Wave 0 Requirements

- [ ] `.planning/phases/12-base-cleanup/12-BASELINE.md` — BASE-01·03 산출물(표 A·B·C·비용·결정). 표 파일을 만드는 것이 곧 산출물이다
- [ ] 실행 세션 `pnpm install` — 기존 단위 시험 경로

*새 시험 파일은 만들지 않는다(만들면 코드 PR이 되어 `/review` 게이트가 붙는다, CLAUDE.md §4).*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| 두 서버의 실제 월 비용 | BASE-03 | 세션에 청구 조회 자격이 없다(`gcloud billing projects describe` → CREDENTIALS_MISSING, 12-RESEARCH.md) | 사용자가 휴대폰으로 GCP 콘솔 청구 보고서를 열어 지난달·이번 달 합계를 서비스별로 읽어 준다 |
| 운영 서버를 둘지 내릴지 | BASE-03 | 사용자 결정 | 결정 카드로 받고 `12-BASELINE.md`에 `사용자 결정:` 줄로 남긴다 |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
