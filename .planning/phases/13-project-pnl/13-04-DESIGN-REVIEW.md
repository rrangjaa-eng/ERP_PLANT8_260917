# Codex 디자인 검토

> Codex 지적은 후보다 — 결함 판정은 DOM 실측으로만 한다(CLAUDE.md §6 스크린샷 육안 판정 금지).
> 「자동 대조」는 실측표에서 같은 선택자를 찾아 붙인 값이고, 「실측 확인」은 검토자가 채운다.

- Codex 실행: 완료(exit 0)
- diff 기준: origin/main...HEAD
- 산출물(스크린샷·measurements.json): `test-results/codex-design-review/20261208-151723-8968`
- Codex 원문(비밀 가림, 커밋 안 함): `test-results/codex-design-review/20261208-151723-8968/codex-output.md`
- 실린 SYSTEM 절: 7-3 · 0 · 3 · 4-1 · 6-0 · 6-1 — 끝 절 일부 잘림
- 핵심 칸 글자(1280) /print/settlements/{projectId} — 제목: 프로젝트 정산서 · 금액 칸: 1,000,000
- 핵심 칸 글자(1280) /projects — 제목: 프로젝트 · 금액 칸: 없음
- 핵심 칸 글자(1280) /projects/{projectId} — 제목: 캡처정산서한쪽-9a26ac · 금액 칸: 1,500,000

## 지적 후보

| # | 경로 | 폭 | 선택자 | 지표 | 지적 | 기대(SYSTEM.md) | 자동 대조 | 실측 확인 |
|---|---|---|---|---|---|---|---|---|
| 1 | /print/settlements/{projectId} | 320 | main.Q1ubIW_root › article.Q1ubIW_sheet › div._2ojMhW_lists › table.Q1ubIW_table:nth-of-type\(1\) › thead › tr:nth-of-type\(1\) | overflow | 문서 폭이 794px로 뷰포트보다 474px 넓다. 지출결의 머리글만 627px이고, 공급가와 상태 열이 첫 화면 오른쪽을 벗어난다. | §6-0 최소 폭 규칙에 따라 320px 화면에서 문서 scrollWidth ≤ clientWidth\(320px\). | 627×36px · 1줄 · 자기 넘침 아니오 · 화면 밖 예 |  |
| 2 | /print/settlements/{projectId} | 375 | main.Q1ubIW_root › article.Q1ubIW_sheet › div._2ojMhW_lists › table.Q1ubIW_table:nth-of-type\(1\) › thead › tr:nth-of-type\(1\) | overflow | 문서 폭이 794px로 뷰포트보다 419px 넓다. 지출결의 머리글은 320px 화면에서와 같은 627px이며 공급가와 상태 열이 여전히 화면 밖에 있다. | §6-0의 320–699px 공통 폰 규칙에 따라 화면 미리보기의 문서 scrollWidth ≤ 375px. | 627×36px · 1줄 · 자기 넘침 아니오 · 화면 밖 예 |  |
| 3 | /print/settlements/{projectId} | 768 | main.Q1ubIW_root › article.Q1ubIW_sheet | overflow | 표 본문 627px는 화면에 들어오지만 문서 scrollWidth는 794px다. 용지 오른쪽 여백까지 포함하면서 페이지에 26px의 가로 넘침이 생긴다. | §6-0의 태블릿 화면 폭에 맞춰 미리보기 문서 scrollWidth ≤ 768px. §0의 별도 인쇄 레이아웃은 인쇄 출력에 적용한다. | 측정표에 없음 — 실측 필요 |  |
| 4 | /projects/{projectId} | 320 | td.ikVkKa_cell:nth-of-type\(2\) › div › div › div.TCuKga_preSettlePhoneLine › span.pGoC0a_row › a.pGoC0a_action | visual | 증빙 대기 3건 모두 항목명이 2줄로 꺾이고 그 아래에 ‘지출결의 열기’와 문서 번호가 각각 한 줄씩 놓인다. 한 건을 식별하고 여는 데 세로 4줄이 쓰인다. | §7-3 폰 행 링크 표는 항목명 한 줄 말줄임과 접힌 정보 한 줄로 구성한다. P1은 최대 3열이며 문서 번호는 둘째 줄에 남기고 행동의 터치 목표는 44px 이상 확보한다. | 시각 지적 — 실측 필요 |  |
| 5 | /projects/{projectId} | 375 | td.ikVkKa_cell:nth-of-type\(2\) › div › div › div.TCuKga_preSettlePhoneLine › span.pGoC0a_row › a.pGoC0a_action | visual | 증빙 대기 항목명은 한 줄에 들어오지만 3건 모두 항목·금액·상태 아래에 ‘지출결의 열기’가 별도 줄을 차지해 문서 번호가 셋째 줄로 밀린다. | §7-3 폰 행 링크 표는 주 행 한 줄과 문서 번호를 포함한 접힌 줄 한 줄이다. P1의 세 번째 자리는 상태 또는 행동 하나에 쓴다. | 시각 지적 — 실측 필요 |  |
| 6 | /projects/{projectId} | 768 | div._0yNRdq_screen › section._0yNRdq_section:nth-of-type\(1\) › div › table.ikVkKa_table › thead › tr:nth-of-type\(1\) | height | 증빙 대기 표의 가시 머리글은 모두 한 줄인데 행 높이는 46px로 기준보다 2px 크다. | §3·§7-3의 한 줄 표 행 높이 --row-h 44px. | 726×46px · 2줄 · 자기 넘침 아니오 · 화면 밖 아니오 |  |
| 7 | /projects/{projectId} | 1280 | div._0yNRdq_screen › section._0yNRdq_section:nth-of-type\(1\) › div › table.ikVkKa_table › thead › tr:nth-of-type\(1\) | height | 증빙 대기 표가 1062px로 넓어져도 한 줄짜리 가시 머리글의 높이는 46px로 기준보다 2px 크다. | §3·§7-3의 한 줄 표 행 높이 --row-h 44px. | 1062×46px · 2줄 · 자기 넘침 아니오 · 화면 밖 아니오 |  |
| 8 | /projects/{projectId} | 375 | #main-content › div._0yNRdq_screen | visual | 매출의 발행 줄과 입금 줄 양쪽에서 합계 행 부제 ‘공급가액 · 1줄’과 ‘공급가액 · 0줄’이 보인다. | §7-3은 폰 합계 행의 ‘공급가액 · N줄’ 부제를 숨긴다. P1 금액은 표시한다. | 시각 지적 — 실측 필요 |  |
| 9 | /projects/{projectId} | 320 | #main-content › div._0yNRdq_screen | visual | 입금 줄 합계에 ‘공급가액 · 0줄’이 남아 있고 같은 행 오른쪽의 ‘미수 9,700,000 · 수금 지연’은 두 줄을 차지한다. 발행 줄에도 ‘공급가액 · 1줄’이 보인다. | §7-3은 폰 합계 행에서 ‘공급가액 · N줄’ 부제를 숨기고 P1 금액을 남긴다. | 시각 지적 — 실측 필요 |  |

## DOM 실측표

### /print/settlements/{projectId} · 375px (print_settlements_projectId_-49408a82-375.png)
- 페이지 가로: scrollWidth 794 / clientWidth 375 → **가로 넘침**
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| main.Q1ubIW_root > article.Q1ubIW_sheet > h2.Q1ubIW_section | heading | 손익 | 627×19 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > h2.Q1ubIW_section:nth-of-type(1) | heading | 지출결의 | 627×19 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > h2.Q1ubIW_section:nth-of-type(2) | heading | 구매 요청 | 627×19 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > section.Q1ubIW_approval > h2.Q1ubIW_section | heading | 결재 | 627×19 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > thead > tr:nth-of-type(1) | row | 번호항목지급처공급가상태 | 627×36 | 1 |  | 예 |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > thead > tr:nth-of-type(1) > th.Q1ubIW_w40 | cell | 지급처 | 151×36 | 1 |  | 예 |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > thead > tr:nth-of-type(1) > th.Q1ubIW_end | cell | 공급가 | 113×36 | 1 |  | 예 |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > thead > tr:nth-of-type(1) > th.Q1ubIW_w22 | cell | 상태 | 83×36 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > tbody > tr:nth-of-type(1) | row | 26001-0001무대 제작 1-a79f4c캡처정산서거래처-a79f4c1 | 627×36 | 1 |  | 예 |  |
…(잘림: 13627바이트 생략)
### /print/settlements/{projectId} · 320px (print_settlements_projectId_-49408a82-320.png)
- 페이지 가로: scrollWidth 794 / clientWidth 320 → **가로 넘침**
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| main.Q1ubIW_root > article.Q1ubIW_sheet > h2.Q1ubIW_section | heading | 손익 | 627×19 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > h2.Q1ubIW_section:nth-of-type(1) | heading | 지출결의 | 627×19 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > h2.Q1ubIW_section:nth-of-type(2) | heading | 구매 요청 | 627×19 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > section.Q1ubIW_approval > h2.Q1ubIW_section | heading | 결재 | 627×19 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > thead > tr:nth-of-type(1) | row | 번호항목지급처공급가상태 | 627×36 | 1 |  | 예 |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > thead > tr:nth-of-type(1) > th | cell | 항목 | 166×36 | 1 |  | 예 |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > thead > tr:nth-of-type(1) > th.Q1ubIW_w40 | cell | 지급처 | 151×36 | 1 |  | 예 |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > thead > tr:nth-of-type(1) > th.Q1ubIW_end | cell | 공급가 | 113×36 | 1 |  | 예 |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > thead > tr:nth-of-type(1) > th.Q1ubIW_w22 | cell | 상태 | 83×36 | 1 |  | 예 |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(1) > tbody > tr:nth-of-type(1) | row | 26001-0001무대 제작 1-a79f4c캡처정산서거래처-a79f4c1 | 627×36 | 1 |  | 예 |  |
…(잘림: 13483바이트 생략)
### /print/settlements/{projectId} · 768px (print_settlements_projectId_-49408a82-768.png)
- 페이지 가로: scrollWidth 794 / clientWidth 768 → **가로 넘침**
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(1) | row | 26001-C000112-09현수막 1장-a79f4c기안담당남궁75911 | 627×88 | 4 |  |  |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(1) > td.Q1ubIW_w20 | cell | 기안담당남궁7591 | 76×88 | 2 |  |  |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(1) > td.Q1ubIW_w22:nth-of-type(6) | cell | 구매 완료카드 사용 12-09 · 99,000 | 83×88 | 4 |  |  |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(2) | row | 26001-C000212-09현수막 2장-a79f4c기안담당남궁75911 | 627×55 | 2 |  |  |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(2) > td.Q1ubIW_w20 | cell | 기안담당남궁7591 | 76×55 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| main.Q1ubIW_root | main.Q1ubIW_root > div.Q1ubIW_bar | main.Q1ubIW_root > article.Q1ubIW_sheet | 16 |
| main.Q1ubIW_root > article.Q1ubIW_sheet | main.Q1ubIW_root > article.Q1ubIW_sheet > header | main.Q1ubIW_root > article.Q1ubIW_sheet > div.Q1ubIW_titleRow | 48 |
| main.Q1ubIW_root > article.Q1ubIW_sheet | main.Q1ubIW_root > article.Q1ubIW_sheet > div.Q1ubIW_titleRow | main.Q1ubIW_root > article.Q1ubIW_sheet > p.Q1ubIW_sub | 4 |
…(잘림: 13492바이트 생략)
### /print/settlements/{projectId} · 1280px (print_settlements_projectId_-49408a82-1280.png)
- 페이지 가로: scrollWidth 1280 / clientWidth 1280 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(1) | row | 26001-C000112-09현수막 1장-a79f4c기안담당남궁75911 | 627×88 | 4 |  |  |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(1) > td.Q1ubIW_w20 | cell | 기안담당남궁7591 | 76×88 | 2 |  |  |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(1) > td.Q1ubIW_w22:nth-of-type(6) | cell | 구매 완료카드 사용 12-09 · 99,000 | 83×88 | 4 |  |  |  |
| main.Q1ubIW_root > article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(2) | row | 26001-C000212-09현수막 2장-a79f4c기안담당남궁75911 | 627×55 | 2 |  |  |  |
| article.Q1ubIW_sheet > div._2ojMhW_lists > table.Q1ubIW_table:nth-of-type(2) > tbody > tr:nth-of-type(2) > td.Q1ubIW_w20 | cell | 기안담당남궁7591 | 76×55 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| main.Q1ubIW_root | main.Q1ubIW_root > div.Q1ubIW_bar | main.Q1ubIW_root > article.Q1ubIW_sheet | 16 |
| main.Q1ubIW_root > article.Q1ubIW_sheet | main.Q1ubIW_root > article.Q1ubIW_sheet > header | main.Q1ubIW_root > article.Q1ubIW_sheet > div.Q1ubIW_titleRow | 48 |
| main.Q1ubIW_root > article.Q1ubIW_sheet | main.Q1ubIW_root > article.Q1ubIW_sheet > div.Q1ubIW_titleRow | main.Q1ubIW_root > article.Q1ubIW_sheet > p.Q1ubIW_sub | 4 |
…(잘림: 13492바이트 생략)
### /projects · 375px (projects-902ceeb2-375.png)
- 페이지 가로: scrollWidth 375 / clientWidth 375 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div | 12 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 57×48 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > div.tle3Rq_bottom > div.tle3Rq_userWrap > button.tle3Rq_userTrigger | button | 손익1244 | 50×48 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > h1.ciqCrG_title | heading | 프로젝트 | 343×29 | 1 |  |  |  |
| div.ciqCrG_screen > div.ciqCrG_bar > div.ciqCrG_filters > form.GXRNnG_filterFields > div.GXRNnG_selectLabel:nth-of-type(1) > label | label | 검색 | 343×21 | 1 |  |  |  |
| #q | input |  | 343×40 | — |  |  |  |
| div.ciqCrG_filters > form.GXRNnG_filterFields > div.GXRNnG_filterBar > div > span.TNl3Yq_wrap > button.TNl3Yq_btn | button | 필터 | 51×44 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > div > p.LT6Aja_row > a.TNl3Yq_btn | link | 전체 연도 보기 | 109×44 | 1 |  |  |  |
| div.h6bOmG_shell > nav.PJycjq_tabs > a.PJycjq_tab:nth-of-type(1) | nav | 내 차례 | 91×44 | 1 |  |  |  |
| div.h6bOmG_shell > nav.PJycjq_tabs > a.PJycjq_tab:nth-of-type(2) | nav | 프로젝트 | 91×44 | 1 |  |  |  |
| div.h6bOmG_shell > nav.PJycjq_tabs > a.PJycjq_tab:nth-of-type(3) | nav | 지출결의 | 91×44 | 1 |  |  |  |
| div.h6bOmG_shell > nav.PJycjq_tabs > button.PJycjq_tab | button | 더보기 | 103×44 | 1 |  |  |  |

### /projects · 320px (projects-902ceeb2-320.png)
- 페이지 가로: scrollWidth 320 / clientWidth 320 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div | 12 |
| #main-content > div.ciqCrG_screen > div > p.LT6Aja_row | #main-content > div.ciqCrG_screen > div > p.LT6Aja_row > span.LT6Aja_message | #main-content > div.ciqCrG_screen > div > p.LT6Aja_row > a.TNl3Yq_btn | 12 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 57×48 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > div.tle3Rq_bottom > div.tle3Rq_userWrap > button.tle3Rq_userTrigger | button | 손익1244 | 50×48 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > h1.ciqCrG_title | heading | 프로젝트 | 288×29 | 1 |  |  |  |
| div.ciqCrG_screen > div.ciqCrG_bar > div.ciqCrG_filters > form.GXRNnG_filterFields > div.GXRNnG_selectLabel:nth-of-type(1) > label | label | 검색 | 288×21 | 1 |  |  |  |
| #q | input |  | 288×40 | — |  |  |  |
| div.ciqCrG_filters > form.GXRNnG_filterFields > div.GXRNnG_filterBar > div > span.TNl3Yq_wrap > button.TNl3Yq_btn | button | 필터 | 51×44 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > div > p.LT6Aja_row > a.TNl3Yq_btn | link | 전체 연도 보기 | 109×44 | 1 |  |  |  |
| div.h6bOmG_shell > nav.PJycjq_tabs > a.PJycjq_tab:nth-of-type(1) | nav | 내 차례 | 77×44 | 1 |  |  |  |
| div.h6bOmG_shell > nav.PJycjq_tabs > a.PJycjq_tab:nth-of-type(2) | nav | 프로젝트 | 77×44 | 1 |  |  |  |
…(잘림: 214바이트 생략)
### /projects · 768px (projects-902ceeb2-768.png)
- 페이지 가로: scrollWidth 768 / clientWidth 768 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > button.plcX-q_trigger | button | ≡메뉴 | 44×48 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div | 12 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 54×48 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > div.tle3Rq_bottom > div.tle3Rq_userWrap > button.tle3Rq_userTrigger | button | 손익1244 | 51×48 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > h1.ciqCrG_title | heading | 프로젝트 | 728×29 | 1 |  |  |  |
| #project-filter-fields > div.GXRNnG_selectLabel:nth-of-type(1) > label | label | 상태 | 89×21 | 1 |  |  |  |
| #status | input | 전체 상태수주중진행정산완료미수주 | 89×32 | — |  |  |  |
| #project-filter-fields > div.GXRNnG_selectLabel:nth-of-type(2) > label | label | 팀 | 163×21 | 1 |  |  |  |
| #teamId | input | 전체 팀경영관리팀기획1팀캡처정산서팀-79d087캡처정산서팀-9a26ac캡 | 163×32 | — |  |  |  |
| #project-filter-fields > div.GXRNnG_selectLabel:nth-of-type(3) > label | label | 연도 | 89×21 | 1 |  |  |  |
| #year | input | 전체 연도20272026202520242023 | 89×32 | — |  |  |  |
…(잘림: 555바이트 생략)
### /projects · 1280px (projects-902ceeb2-1280.png)
- 페이지 가로: scrollWidth 1280 / clientWidth 1280 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div | 12 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 176×48 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(1) | nav | 프로젝트 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(2) | nav | 지출결의 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(3) | nav | 법인카드 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(4) | nav | 결재 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(5) | nav | 리저브 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > div.tle3Rq_bottom > div.tle3Rq_userWrap > button.tle3Rq_userTrigger | button | 손익1244 | 176×44 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > h1.ciqCrG_title | heading | 프로젝트 | 1064×29 | 1 |  |  |  |
| #project-filter-fields > div.GXRNnG_selectLabel:nth-of-type(1) > label | label | 상태 | 89×21 | 1 |  |  |  |
| #status | input | 전체 상태수주중진행정산완료미수주 | 89×32 | — |  |  |  |
| #project-filter-fields > div.GXRNnG_selectLabel:nth-of-type(2) > label | label | 팀 | 163×21 | 1 |  |  |  |
…(잘림: 883바이트 생략)
### /projects/{projectId} · 375px (projects_projectId_-26cea9b2-375.png)
- 페이지 가로: scrollWidth 375 / clientWidth 375 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26003-0001 지출결의 열기 | 69×44 | 2 |  |  |  |
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26003-0002 지출결의 열기 | 69×44 | 2 |  |  |  |
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26003-0003 지출결의 열기 | 69×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(3) | row | 캡처정산서거래처-9a26ac · 1 · 1,500,000 · 1,500, | 341×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(3) > td.ikVkKa_collapsedCell | cell | 캡처정산서거래처-9a26ac · 1 · 1,500,000 · 1,500, | 341×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(5) | row | 캡처정산서거래처-9a26ac · 1 · 1,510,000 · 1,510, | 341×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(5) > td.ikVkKa_collapsedCell | cell | 캡처정산서거래처-9a26ac · 1 · 1,510,000 · 1,510, | 341×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(7) | row | 캡처정산서거래처-9a26ac · 1 · 1,520,000 · 1,520, | 341×44 | 2 |  |  |  |
…(잘림: 33342바이트 생략)
### /projects/{projectId} · 320px (projects_projectId_-26cea9b2-320.png)
- 페이지 가로: scrollWidth 320 / clientWidth 320 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26003-0001 지출결의 열기 | 69×44 | 2 |  |  |  |
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26003-0002 지출결의 열기 | 69×44 | 2 |  |  |  |
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26003-0003 지출결의 열기 | 69×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr:nth-of-type(2) | row | 1무대·시공무대 제작 1-9a26ac캡처정산서거래처-9a26ac11,50 | 286×47 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr:nth-of-type(2) > td.ikVkKa_cell:nth-of-type(3) | cell | 무대 제작 1-9a26ac | 104×47 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(3) | row | 캡처정산서거래처-9a26ac · 1 · 1,500,000 · 1,500, | 286×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(3) > td.ikVkKa_collapsedCell | cell | 캡처정산서거래처-9a26ac · 1 · 1,500,000 · 1,500, | 286×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr:nth-of-type(4) | row | 2무대·시공무대 제작 2-9a26ac캡처정산서거래처-9a26ac11,51 | 286×47 | 2 |  |  |  |
…(잘림: 33408바이트 생략)
### /projects/{projectId} · 768px (projects_projectId_-26cea9b2-768.png)
- 페이지 가로: scrollWidth 768 / clientWidth 768 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > button.plcX-q_trigger | button | ≡메뉴 | 44×48 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(1) > div > table.ikVkKa_table > thead > tr:nth-of-type(1) | row | 번호항목금액상태행동 | 726×46 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(2) > table.ikVkKa_table:nth-of-type(2) > thead > tr:nth-of-type(1) | row | 발행일발행액메모계산서 | 726×46 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(4) > table.ikVkKa_table > tbody > tr:nth-of-type(1) | row | 12-094 현장 소모품-9a26ac—99,000구매 요청 26003-C | 726×53 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(4) > table.ikVkKa_table > tbody > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(5) | cell | 구매 요청 26003-C0001구매045f 12-09 | 247×53 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > p.TCuKga_periodLine | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p.TCuKga_periodLine | #project-info | 8 |
…(잘림: 35807바이트 생략)
### /projects/{projectId} · 1280px (projects_projectId_-26cea9b2-1280.png)
- 페이지 가로: scrollWidth 1280 / clientWidth 1280 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(1) > div > table.ikVkKa_table > thead > tr:nth-of-type(1) | row | 번호항목금액상태행동 | 1062×46 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(2) > table.ikVkKa_table:nth-of-type(2) > thead > tr:nth-of-type(1) | row | 발행일발행액메모계산서 | 1062×46 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(4) > table.ikVkKa_table > tbody > tr:nth-of-type(1) | row | 12-094 현장 소모품-9a26ac—99,000구매 요청 26003-C | 1062×53 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(4) > table.ikVkKa_table > tbody > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(5) | cell | 구매 요청 26003-C0001구매045f 12-09 | 362×53 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > p.TCuKga_periodLine | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p.TCuKga_periodLine | #project-info | 8 |
| #main-content > div._0yNRdq_screen | #project-info | #main-content > div._0yNRdq_screen > table.ikVkKa_table | 8 |
…(잘림: 41306바이트 생략)
