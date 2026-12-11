# Phase 13 페이즈 게이트 /review 지적 고침(R4 · R5 · R7 · R8) — 점검표
화면: app/(app)/projects/[id]/page.tsx, app/print/settlements/[id]/, app/(app)/pnl/(list)/pnl-table.tsx, app/(app)/pnl/(list)/pnl-list.module.css, app/(app)/pnl/_components/pnl-lines.ts, app/(app)/layout.tsx, ui/table/Table.tsx, ui/table/Table.module.css, ui/shell/role-menu.ts
기준: BRIEF.md · frontend.md 화면 사용성 원칙 · CHECKLIST.md §1 · SYSTEM.md §6-2(13 보강 손익 블록 S1) · §6-6 인쇄 템플릿 · §7-3 폰 표(접힌 줄) · 지적 정본 `13-review/phase-gates/review.md` R4 · R5 · R7 · R8

## 지금 화면(고치기 전, head fa5d1446)
- R4: 프로젝트 상세 손익 블록 catch 안에서 `pnlAccess`를 다시 부른다 — 그것도 던지면 손익 블록만이 아니라 상세 전체가 오류 화면
- R5: 정산서 인쇄 손익 네 칸이 정산 승인 때 고정 값(13-10)인데 표지가 없다. 위 금액 블록 `실행가 합`은 지금 값이라 한 종이에 고정 · 지금 값이 표지 없이 섞이고, 스냅샷 없는 완료 프로젝트는 지금 값을 고정처럼 찍는다
- R7: 공용 `ui/table` 폰 `.cellSecondary` 숨김이 행 링크 · 행 시트 표에만 걸려, `/pnl`이 링크 없는 계급(G · G+C)용으로 화면 CSS(`div:has(> .tabletLine)`)를 따로 둔다 — 「화면 하나만 예외」
- R8: 낡은 주석 넷(pnl-lines.ts 「지금 DTO는 늘 null」 · layout.tsx 「같은 조회를 두 번 하지 않는다」 · 상세 page.tsx 「네 숫자 줄은 아직 없다」 · role-menu.ts 「손익 메뉴 대신」)

## 원칙
- [x] 안내 문구: 화면의 모든 설명문을 셌다. 남긴 것은 오류·되돌릴 수 없는 일·잠김뿐이고 명사형 한 줄이다 — 근거: 새 문구 0. R5 정산서 표지 줄은 상세 S1 줄 3 · 줄 4 글자(`pnl-lines.ts` `basisLine` · `changeLine`)를 그대로 부른다(단위 profit-cells 4건 · 통합 print-settlement 「표지 줄」 2건)
- [x] 결정 최소: 알 수 있는 값은 기본값으로 채웠고, 시스템이 계산할 것을 묻지 않는다 — 근거: 입력 · 선택지 변경 없음(읽기 화면 · 인쇄 · 표 숨김 규칙)
- [x] 할 수 없는 선택지는 숨기거나 비활성화했다 — 근거: 선택지 변경 없음. R4는 손익 블록 자리 판정만(권한 읽기 실패 시 블록 없음)
- [x] 주 버튼 하나: 이 화면의 다음 행동이 주 버튼 하나로 보인다 — 근거: 버튼 추가 · 제거 없음(`/pnl` · 인쇄 · 상세 머리 행동 그대로)
- [x] 위험한 동작(삭제 등)은 떨어뜨려 두고 위험 색이다 — 근거: 위험한 동작 없음
- [x] 같은 말을 두 번 하지 않는다(라벨과 칸 안 글자, 태그와 줄 등) — 근거: R7 고침 자체 — 폰에서 같은 글자가 접힌 줄 맨 앞에 실리는 행의 셀 아래 줄은 어느 표든 빠진다(단위 table-cell-width 2건 · mobile-pnl.spec G 행 「계산 불가 하나 · 주 행 높이 같음」). R5 표지 줄은 칸에 없는 정보(고정 · 변경)만 싣는다
- [x] 빈 화면은 설명보다 첫 행동 버튼이 먼저다 — 근거: 해당 없음 — 빈 화면을 바꾸지 않았다
- [x] 키보드만으로 끝난다(표는 엑셀 키 구성) — 근거: 포커스 대상 추가 · 제거 없음(표지 줄은 `p` 글자, 셀 아래 줄 숨김은 글자 감싸개)
- [x] 같은 종류의 행동은 같은 모양이다(링크·버튼 섞지 않음) — 근거: 링크 · 버튼 변경 없음

## 사용자 결정(§1)
- [x] §1의 결정을 하나도 어기지 않았다(웜톤 · 견적 엑셀식 · 옆 패널 · 스킨 A …) — 근거: 모양 변경은 인쇄 표지 줄(기존 `metricNote` 12px) · 폰 셀 아래 줄 숨김 범위뿐. 견적 표(행 시트 표)는 이미 숨던 표라 변화 없음

## 시스템
- [x] 새 색·서체·radius·그림자를 만들지 않았다(tokens.css 변수만) — 근거: 새 CSS 값 0 — `Table.module.css`는 기존 `display: none` 규칙에 선택자 하나(`.cellSecondary[data-secondary-folded]`)를 더했고 `/pnl` 덮어쓰기 규칙은 지웠다. 인쇄는 기존 `metricNote` 클래스. `docs/design/tokens.css` diff 없음. DECISIONS 2026-12-10 두 건 · SYSTEM §6-2 · §7-3 한 구절씩
- [x] 폰 320에서 가로 넘침 없음 · 터치 44px — 근거: mobile-pnl.spec(375 · 320 가로 넘침 0 · 행 탭 ≥ 44 · G 행 계산 불가 하나) · mobile-project-pnl.spec · mobile-table-fixtures.spec `CI=true` 통과(E2E 결과는 커밋 본문)
- [x] 실제 앱 화면(PC 1280 · 폰 390)을 찍어 보고 확인했다 — 스크린샷 경로: 스크린샷 육안 판정 금지(CLAUDE.md §6) — `CI=true` 프로덕션 빌드 E2E DOM 단언(pnl · mobile-pnl · print-settlement · project-pnl · mobile-project-pnl · mobile-table-fixtures)으로 판정. 원자료 `/tmp/claude-0/-home-user/f90ef489-2e44-54d5-89ef-3bc8b78a2fd6/scratchpad/e2e.log`. 독립 DOM 감사는 이 실행자 밖(지휘 세션 몫)
