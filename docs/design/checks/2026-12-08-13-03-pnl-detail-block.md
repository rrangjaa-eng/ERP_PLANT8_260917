# 13-03 프로젝트 상세 손익 블록(S1) · 정보 면 손익 섹션 제거 — 점검표
화면: app/(app)/pnl/_components/pnl-numbers.tsx, app/(app)/pnl/_components/pnl-numbers.module.css, app/(app)/pnl/_components/pnl-numbers-client.tsx, app/(app)/projects/[id]/page.tsx, app/(app)/projects/[id]/quote-table.tsx, app/(app)/projects/[id]/project-detail.module.css, ui/status-tag/status-map.ts
기준: BRIEF.md · frontend.md 화면 사용성 원칙 · CHECKLIST.md §1 · SYSTEM.md §2-4 · §6-2 · §7-5 · §7-7 · 13-UI-SPEC.md §S1 · Copywriting · 권한 표

## 지금 화면(고치기 전)
- 손익은 정보 면(접힘) 안 「손익」 섹션에 `수익 {금액} · {비율}` 한 값 — 접힌 채로는 안 보이고, 수익 = 기준 − 예상 비용(옛 식)
- 계산 불가 이유는 버튼 `title`(호버)과 폰 탭 두 길

## 원칙
- [x] 안내 문구: 블록의 글자는 라벨(`견적` · `확정 비용` · `수익금` · `예상 비용`)과 금액뿐 — 근거: pnl-numbers.tsx 줄 1에 설명문 0, 「진행 중 수익이 커 보인다」 같은 안내 문구를 두지 않았다(UI-SPEC 금지 항목)
- [x] 결정 최소: 블록은 읽기 전용 — 사용자가 고를 것 0 — 근거: 버튼은 계산 불가 펼침 하나(Task 2)뿐, 수익금 · 수익률은 서버 DTO 그대로
- [x] 할 수 없는 선택지는 숨기거나 비활성화했다 — 근거: 계급 A는 서버가 DTO를 주지 않아 블록이 DOM에 없다(project-pnl.spec 「계급 A는 블록이 없다」 · project-info-panel.spec U14 · 발행 금액 숨김 사례 — 페이지 전체 범위)
- [x] 주 버튼 하나: 상세의 1차(`일괄 저장`)는 그대로, 블록은 버튼을 더하지 않는다 — 근거: quote-table.tsx `actions` 변경 0
- [x] 위험한 동작(삭제 등)은 떨어뜨려 두고 위험 색이다 — 근거: 이 블록에 위험 동작 없음 · 위험색은 수익률 기준선 미만 글자에만(Task 2)
- [x] 같은 말을 두 번 하지 않는다 — 근거: 정보 면 「손익」 섹션을 지웠다(결정 Q5 — 같은 합을 두 곳에 쓰지 않음), 줄 2에 `증빙 확정` 금액을 다시 쓰지 않는다(= 줄 1 확정 비용)
- [x] 빈 화면은 설명보다 첫 행동 버튼이 먼저다 — 근거: 해당 없음(블록에 빈 화면 없음 — 견적 차수 없는 상세는 404, D-53)
- [x] 키보드만으로 끝난다 — 근거: 블록에 포커스 받는 요소는 계산 불가 버튼 하나(`button` — Enter · Space, `aria-expanded`), Tab 순서 = DOM 순서
- [x] 같은 종류의 행동은 같은 모양이다 — 근거: 계산 불가 버튼은 옛 정보 면 `infoReasonButton`과 같은 모양(`StatusTag` 「계산 불가」 + 투명 버튼, 폰 44px)

## 사용자 결정(§1)
- [x] §1의 결정을 하나도 어기지 않았다 — 근거: 스킨 · 패널 · 견적 엑셀식 입력 변경 0, 수익금 식은 사용자 카드 2026-12-08 14:34(U2) · 굳기 낱말은 14:35(U1)대로

## 시스템
- [x] 새 색·서체·radius·그림자를 만들지 않았다 — 근거: status-map.ts 굳기 낱말 셋은 기존 종류(success · accent · muted)만, 오류 자리는 기존 `ListEmpty tone="error"` 그대로, pnl-numbers.module.css는 `--s-2` · `--s-4` · `--s-6` · `--text-body` · `--text-aux` · `--text-muted` · `--text-strong` · `--fw-bold` · `--status-danger` · `--status-warning` · `--touch-min`만, tokens.css diff 0
- [x] 폰 320에서 가로 넘침 없음 · 터치 44px — 근거: 묶음 `white-space: nowrap` + 묶음 사이에서만 줄바꿈(`flex-wrap`), mobile-project-pnl.spec 375 · 320 문서 넘침 0 · 13자리 금액 묶음 scrollWidth ≤ clientWidth · 계산 불가 버튼 44×44(Task 2)
- [x] 실제 앱 화면(PC 1280 · 폰 390)을 찍어 보고 확인했다 — 근거: 스크린샷 육안 판정 대신 DOM 실측(CLAUDE.md §6) — project-pnl.spec(1280) · mobile-project-pnl.spec(375 · 320), 4폭 독립 DOM 감사 · Codex 디자인 검토는 숫자 링크가 붙은 뒤 13-06이 한 번에 한다
