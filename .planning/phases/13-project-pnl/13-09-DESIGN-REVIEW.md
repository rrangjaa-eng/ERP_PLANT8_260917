# 13-09 Codex 디자인 검토 — 손익 1차 메뉴

- 증거: `/mnt/project-files/13-review/exec-09/` (원 산출물 `test-results/codex-design-review/20261208-203309-27444`)
- 명령: `NODE_OPTIONS=--max-old-space-size=8192 bash scripts/codex-design-review.sh "/pnl?year=all" "/pnl?year=all&status=settling" --seed print-settlement --out test-results/13-09-design-review.md --base origin/main`
- 시드: `print-settlement` — 회사 범위 · pnl view · 정보 항목 전부 보이는 viewer. 시드 프로젝트 기간이 지난해라 기본(올해) 목록이 비어 `year=all`로 찍었다. 정산 필터는 자동 전환 행 확인용.
- 폭: 375 · 320 · 768 · 1280. 페이지 가로 넘침 4폭 모두 0. 주 행 높이 768·1280 44px, 폰 47px.
- 독립 DOM 감사: 미실시(실행자가 에이전트를 띄울 수 없음) — 아래 분류는 실행자 실측.

## 분류 (후보 4 → 결함 0)

| # | 폭 | 판정 | 근거 |
|---|---|---|---|
| 1 | 320 | 비결함 | 인라인 a가 line-clamp 1 셀 안에 있어 getClientRects 줄 수가 2로 잡힘. 보이는 칸 `[data-cell-text]` lineCount 1을 mobile-pnl.spec이 320에서 단언(통과). 주 행 47px로 375와 같음 |
| 2 | 320 | 비결함 | 1과 같은 원인(13-08 편차 6) |
| 3 | 768 | 비결함(설계대로) | SYSTEM §6-1 foldBelow 1024(433행)·13 UI-SPEC 768 행 — P2(PM·수익률·상태)는 1024 미만에서 접힌 줄 |
| 4 | 768 | 비결함(설계대로) | 3과 같은 규칙 |

이번 플랜 범위(메뉴 노출)에서 고칠 화면 결함 없음.

---

# Codex 디자인 검토

> Codex 지적은 후보다 — 결함 판정은 DOM 실측으로만 한다(CLAUDE.md §6 스크린샷 육안 판정 금지).
> 「자동 대조」는 실측표에서 같은 선택자를 찾아 붙인 값이고, 「실측 확인」은 검토자가 채운다.

- Codex 실행: 완료(exit 0)
- diff 기준: origin/main...HEAD
- 산출물(스크린샷·measurements.json): `test-results/codex-design-review/20261208-203309-27444`
- Codex 원문(비밀 가림, 커밋 안 함): `test-results/codex-design-review/20261208-203309-27444/codex-output.md`
- 실린 SYSTEM 절: 7-3 · 0 · 3 · 4-1 · 6-0 · 6-1 — 끝 절 일부 잘림
- 핵심 칸 글자(1280) /pnl?year=all — 제목: 손익 · 금액 칸: 86,200,000
- 핵심 칸 글자(1280) /pnl?year=all&status=settling — 제목: 손익 · 금액 칸: 10,030,000

## 지적 후보

| # | 경로 | 폭 | 선택자 | 지표 | 지적 | 기대(SYSTEM.md) | 자동 대조 | 실측 확인 |
|---|---|---|---|---|---|---|---|---|
| 1 | /pnl?year=all | 320 | tbody.ikVkKa_rowLinkGroup:nth-of-type\(1\) › tr:nth-of-type\(1\) › td.ikVkKa_cell:nth-of-type\(1\) › div › span.gGUa_G_nameCell › a.gGUa_G_link | lines | 프로젝트명 2개 모두 화면에는 한 줄 말줄임으로 보이지만 링크 자체는 DOM에서 2줄로 측정된다. 첫 링크는 108×41px, 둘째는 107×41px이며 두 주 행의 높이는 각각 47px다. | §7-3에 따라 700px 미만 행 링크 표의 항목명은 한 줄로 배치하고 말줄임한다. 두 번째 줄은 P2 값에 쓴다. | 108×41px · 2줄 · 자기 넘침 아니오 · 화면 밖 아니오 | 비결함 — line-clamp 1 안 인라인 a의 줄 수 측정 착시. [data-cell-text] lineCount 1(mobile-pnl 320 단언 통과), 주 행 47px(375·320 동일) |
| 2 | /pnl?year=all&status=settling | 320 | tbody.ikVkKa_rowLinkGroup:nth-of-type\(1\) › tr:nth-of-type\(1\) › td.ikVkKa_cell:nth-of-type\(1\) › div › span.gGUa_G_nameCell › a.gGUa_G_link | lines | 정산 필터에서도 프로젝트명 링크 4개 모두 DOM에서 2줄이다. 링크 폭은 107~108px, 높이는 모두 41px이고 주 행은 각각 47px다. 화면에는 이름의 첫 줄만 말줄임으로 보인다. | §7-3에 따라 프로젝트명 링크는 한 줄 말줄임으로 배치하고 전체 이름은 접근성 이름에 유지한다. 행의 두 번째 줄은 P2 값에 쓴다. | 107×41px · 2줄 · 자기 넘침 아니오 · 화면 밖 아니오 | 비결함 — 1과 같은 원인(13-08 편차 6과 같음). 주 행 47px, 페이지 넘침 0 |
| 3 | /pnl?year=all | 768 | #main-content › div.ciqCrG_screen › table.ikVkKa_table › tbody.ikVkKa_rowLinkGroup:nth-of-type\(1\) › tr.ikVkKa_collapsedRow:nth-of-type\(2\) | visual | 2개 프로젝트 모두 P2인 담당 PM·수익률·상태가 머리글에서 빠져 행 아래에 표시된다. 그 결과 수익률 100.0%가 독립 숫자 열의 우측 정렬을 잃고 PM 이름 뒤에 붙으며, 한 프로젝트가 세로 약 69px를 차지한다. | §6-0의 태블릿 규칙은 700~1279px에서 P3 열만 숨긴다. P2 세 항목은 열로 유지하고 수익률은 §3에 따라 우측 정렬한다. 한 줄 내용의 기본 행 높이는 --row-h 44px다. | 시각 지적 — 실측 필요 | 비결함(설계) — SYSTEM §6-1 foldBelow 1024(SYSTEM.md 433행)·UI-SPEC 768 행: P2는 1024 미만에서 접힌 줄로 |
| 4 | /pnl?year=all&status=settling | 768 | #main-content › div.ciqCrG_screen › table.ikVkKa_table › tbody.ikVkKa_rowLinkGroup:nth-of-type\(1\) › tr.ikVkKa_collapsedRow:nth-of-type\(2\) | visual | 4개 프로젝트 모두 담당 PM·수익률·상태가 별도 열에서 빠져 접힌 줄로 이동한다. 머리글 아래 본문은 약 274px로, 한 줄짜리 44px 행 4개의 기준 높이인 176px보다 약 98px 길다. | §6-0에 따라 768px에서는 P1·P2를 열로 표시하고 P3만 숨긴다. 각 값이 한 줄에 들어가는 행은 §7-3의 기본 높이 --row-h 44px를 따른다. | 시각 지적 — 실측 필요 | 비결함(설계) — 3과 같은 규칙. 768·1280 주 행 44px |

## DOM 실측표

### /pnl?year=all · 375px (pnl_year_all-2deadba5-375.png)
- 페이지 가로: scrollWidth 375 / clientWidth 375 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | 12 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | #main-content > div.ciqCrG_screen > table.ikVkKa_table | 0 |
| #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > p.GXRNnG_totalsTitle | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > dl.GXRNnG_totalsPairs | 8 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > thead | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr.ikVkKa_collapsedRow:nth-of-type(2) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr.ikVkKa_collapsedRow:nth-of-type(2) | 0 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 57×48 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > div.tle3Rq_bottom > div.tle3Rq_userWrap > button.tle3Rq_userTrigger | button | 손익90d6 | 53×48 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > h1.ciqCrG_title | heading | 손익 | 343×29 | 1 |  |  |  |
| div.ciqCrG_screen > div.ciqCrG_bar > div.ciqCrG_filters > form.GXRNnG_filterFields > div.GXRNnG_selectLabel:nth-of-type(1) > label | label | 검색 | 343×21 | 1 |  |  |  |
| #q | input |  | 343×40 | — |  |  |  |
…(잘림: 4463바이트 생략)
### /pnl?year=all · 320px (pnl_year_all-2deadba5-320.png)
- 페이지 가로: scrollWidth 320 / clientWidth 320 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) > div > span.gGUa_G_nameCell > a.gGUa_G_link | link | 캡처정산서여러쪽-62176e | 108×41 | 2 |  |  |  |
| tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) > div > span.gGUa_G_nameCell > a.gGUa_G_link | link | 캡처정산서한쪽-62176e | 107×41 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) | row | 캡처정산서여러쪽-62176e기안담당남궁538f86,200,000085,8 | 286×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) | cell | 캡처정산서여러쪽-62176e | 137×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) | row | 캡처정산서한쪽-62176e기안담당남궁538f10,030,00009,700 | 286×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) | cell | 캡처정산서한쪽-62176e | 137×47 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | 12 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | #main-content > div.ciqCrG_screen > table.ikVkKa_table | 0 |
| #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > p.GXRNnG_totalsTitle | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > dl.GXRNnG_totalsPairs | 8 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > thead | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | 0 |
…(잘림: 4627바이트 생략)
### /pnl?year=all · 768px (pnl_year_all-2deadba5-768.png)
- 페이지 가로: scrollWidth 768 / clientWidth 768 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > button.plcX-q_trigger | button | ≡메뉴 | 44×48 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | 12 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | #main-content > div.ciqCrG_screen > table.ikVkKa_table | 0 |
| #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > p.GXRNnG_totalsTitle | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > dl.GXRNnG_totalsPairs | 8 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > thead | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr.ikVkKa_collapsedRow:nth-of-type(2) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr.ikVkKa_collapsedRow:nth-of-type(2) | 0 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 54×48 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > div.tle3Rq_bottom > div.tle3Rq_userWrap > button.tle3Rq_userTrigger | button | 손익90d6 | 53×48 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > h1.ciqCrG_title | heading | 손익 | 728×29 | 1 |  |  |  |
…(잘림: 6026바이트 생략)
### /pnl?year=all · 1280px (pnl_year_all-2deadba5-1280.png)
- 페이지 가로: scrollWidth 1280 / clientWidth 1280 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | 12 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | #main-content > div.ciqCrG_screen > table.ikVkKa_table | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > thead | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | 0 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 176×48 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(1) | nav | 프로젝트 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(2) | nav | 지출결의 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(3) | nav | 법인카드 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(4) | nav | 결재 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(5) | nav | 손익 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(6) | nav | 리저브 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > div.tle3Rq_bottom > div.tle3Rq_userWrap > button.tle3Rq_userTrigger | button | 손익90d6 | 176×44 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > h1.ciqCrG_title | heading | 손익 | 1064×29 | 1 |  |  |  |
| #project-filter-fields > div.GXRNnG_selectLabel:nth-of-type(1) > label | label | 상태 | 89×21 | 1 |  |  |  |
| #status | input | 전체 상태수주중진행정산완료미수주 | 89×32 | — |  |  |  |
| #project-filter-fields > div.GXRNnG_selectLabel:nth-of-type(2) > label | label | 팀 | 161×21 | 1 |  |  |  |
| #teamId | input | 전체 팀경영관리팀기획1팀캡처정산서팀-62176e | 161×32 | — |  |  |  |
| #project-filter-fields > div.GXRNnG_selectLabel:nth-of-type(3) > label | label | 연도 | 89×21 | 1 |  |  |  |
…(잘림: 7357바이트 생략)
### /pnl?year=all&status=settling · 375px (pnl_year_all_status_settling-4fa062fb-375.png)
- 페이지 가로: scrollWidth 375 / clientWidth 375 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | 12 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | #main-content > div.ciqCrG_screen > table.ikVkKa_table | 0 |
| #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > p.GXRNnG_totalsTitle | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > dl.GXRNnG_totalsPairs | 8 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > thead | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(3) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(3) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(4) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr.ikVkKa_collapsedRow:nth-of-type(2) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr.ikVkKa_collapsedRow:nth-of-type(2) | 0 |
…(잘림: 8900바이트 생략)
### /pnl?year=all&status=settling · 320px (pnl_year_all_status_settling-4fa062fb-320.png)
- 페이지 가로: scrollWidth 320 / clientWidth 320 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) > div > span.gGUa_G_nameCell > a.gGUa_G_link | link | 캡처정산서한쪽-6891db | 107×41 | 2 |  |  |  |
| tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) > div > span.gGUa_G_nameCell > a.gGUa_G_link | link | 캡처정산서여러쪽-62176e | 108×41 | 2 |  |  |  |
| tbody.ikVkKa_rowLinkGroup:nth-of-type(3) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) > div > span.gGUa_G_nameCell > a.gGUa_G_link | link | 캡처정산서여러쪽-6891db | 108×41 | 2 |  |  |  |
| tbody.ikVkKa_rowLinkGroup:nth-of-type(4) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) > div > span.gGUa_G_nameCell > a.gGUa_G_link | link | 캡처정산서한쪽-62176e | 107×41 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) | row | 캡처정산서한쪽-6891db기안담당남궁cf5f10,030,00009,700 | 286×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) | cell | 캡처정산서한쪽-6891db | 137×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) | row | 캡처정산서여러쪽-62176e기안담당남궁538f86,200,000085,8 | 286×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) | cell | 캡처정산서여러쪽-62176e | 137×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(3) > tr:nth-of-type(1) | row | 캡처정산서여러쪽-6891db기안담당남궁cf5f86,200,000085,8 | 286×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(3) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) | cell | 캡처정산서여러쪽-6891db | 137×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(4) > tr:nth-of-type(1) | row | 캡처정산서한쪽-62176e기안담당남궁538f10,030,00009,700 | 286×47 | 2 |  |  |  |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(4) > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(1) | cell | 캡처정산서한쪽-62176e | 137×47 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
…(잘림: 8830바이트 생략)
### /pnl?year=all&status=settling · 768px (pnl_year_all_status_settling-4fa062fb-768.png)
- 페이지 가로: scrollWidth 768 / clientWidth 768 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > button.plcX-q_trigger | button | ≡메뉴 | 44×48 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | 12 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | #main-content > div.ciqCrG_screen > table.ikVkKa_table | 0 |
| #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > p.GXRNnG_totalsTitle | #main-content > div.ciqCrG_screen > div.ciqCrG_summary > section.GXRNnG_totals > dl.GXRNnG_totalsPairs | 8 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > thead | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(3) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(3) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(4) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) > tr.ikVkKa_collapsedRow:nth-of-type(2) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) > tr.ikVkKa_collapsedRow:nth-of-type(2) | 0 |
…(잘림: 11037바이트 생략)
### /pnl?year=all&status=settling · 1280px (pnl_year_all_status_settling-4fa062fb-1280.png)
- 페이지 가로: scrollWidth 1280 / clientWidth 1280 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > h1.ciqCrG_title | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | 16 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_bar | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | 12 |
| #main-content > div.ciqCrG_screen | #main-content > div.ciqCrG_screen > div.ciqCrG_summary | #main-content > div.ciqCrG_screen > table.ikVkKa_table | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > thead | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(1) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(2) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(3) | 0 |
| #main-content > div.ciqCrG_screen > table.ikVkKa_table | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(3) | #main-content > div.ciqCrG_screen > table.ikVkKa_table > tbody.ikVkKa_rowLinkGroup:nth-of-type(4) | 0 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 176×48 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(1) | nav | 프로젝트 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(2) | nav | 지출결의 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(3) | nav | 법인카드 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(4) | nav | 결재 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(5) | nav | 손익 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > nav.tle3Rq_railNav > a.Q65iMa_link:nth-of-type(6) | nav | 리저브 | 176×44 | 1 |  |  |  |
| div.h6bOmG_shell > header.tle3Rq_bar > div.tle3Rq_bottom > div.tle3Rq_userWrap > button.tle3Rq_userTrigger | button | 손익4b9e | 176×44 | 1 |  |  |  |
| #main-content > div.ciqCrG_screen > h1.ciqCrG_title | heading | 손익 | 1064×29 | 1 |  |  |  |
…(잘림: 12728바이트 생략)
