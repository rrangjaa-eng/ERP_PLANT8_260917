# 13-06 Codex 디자인 검토 — S1(상세 · 근거 화면 머리) · S3(근거 화면)

- 증거(캡처 폴더 · 4폭 375/320/768/1280 스크린샷 · measurements.json · Codex 원문): `/mnt/project-files/13-review/exec-06/codex-design-review/20261208-173848-26605/` (원 위치 `test-results/codex-design-review/20261208-173848-26605` — test-results는 다음 E2E가 지운다)
- 보고서 원본: `/mnt/project-files/13-review/exec-06/13-06-design-review.md`
- 명령: `NODE_OPTIONS=--max-old-space-size=8192 bash scripts/codex-design-review.sh "/projects/{projectId}" "/pnl/{projectId}" "/pnl/{projectId}?tier=proven" --seed print-settlement --out test-results/13-06-design-review.md --base origin/main`
- 시드: 플랜의 `pre-settle-evidence-pending`은 손익 보기가 없는 PM으로 로그인해 `/pnl/{id}`가 404이고 S1이 없다 → 손익 보기 + 정보 항목 전부 보이는 계급과 승인 지출결의 3건 · 카드 사용 2건을 만드는 `print-settlement`로 바꿨다. 계산 불가 그룹이 있는 시드는 없다(그 화면은 mobile-320 「근거 화면 · 손익 블록 폭 320」 · pnl-evidence.spec이 잰다).
- 실행 두 번: 1차(수정 전, 후보 9건) 후보 9 「근거 화면 문서 번호 링크만 파랑」을 DOM 실측(computed color rgb(0,0,238) vs 선택 링크 `--text-link`)으로 결함 확정 → `1455a8d6`에서 고침 → 2차(아래 보고서, 후보 10건)에서 그 지적이 사라졌다. 1차 보고서는 E2E 재실행이 test-results를 지워 남지 않았다(후보 목록은 13-06-SUMMARY에 적음).

## 실측 분류(결함 판정은 DOM 실측으로만)

| # | 판정 | 근거 |
|---|---|---|
| 1차-9 | **결함 → 고침** | `.docLink` 데스크톱 색 지정 없음 → 브라우저 기본 파랑 rgb(0,0,238). pnl-evidence.spec 「같은 글자색 · 밑줄」 RED(rgb(0,0,238)) → GREEN |
| 1 · 2 | 보류(13-05 영역) | 측정: 링크 83×44 · 1줄, 셀 112×68(셀 위아래 `--cell-pad-y` 폰 10 + 링크 44), 행 2줄(접힌 줄 포함), 넘침 없음. 13-05 `.docLink` 폰 `inline-flex min-height 44`(RowActions `.reason a`와 같은 결)가 행을 키운다. SYSTEM §3(234줄) 「글 속 링크 터치 영역은 보이는 크기와 별개로 44 — 투명 히트 영역」(KvList `::after` 결)과의 해석 차이라 독립 DOM 감사 · 페이즈 `/design-review`에서 판정. 13-06이 바꾸지 않은 규칙 |
| 3 · 4 | 범위 밖 | 프로젝트 상세 `증빙 대기`(정산 전 묶음) 폰 줄 — 13-06 변경 없음 |
| 5 | 범위 밖 | 견적 표 768 첫 칸 기준선 — 13-06 변경 없음 |
| 6 | 범위 밖(확인 필요) | 견적 표 1280 합계 행 금액 0개 주장 — 13-06 변경 없음. 실측 확인은 견적 화면 담당 검토로 넘김 |
| 7 · 8 | 범위 밖 | 매출 발행 · 입금 합계 부제 — 13-06 변경 없음 |
| 9 · 10 | 범위 밖 | 표 머리글 46px — 13-06 변경 없음, 측정 726×46 · 1062×46 |

S1 숫자 링크 · `문서 보기`(13-06 변경분)에 대한 후보는 0건. 4폭 모두 페이지 가로 넘침 0(아래 DOM 실측표).

---

# Codex 디자인 검토

> Codex 지적은 후보다 — 결함 판정은 DOM 실측으로만 한다(CLAUDE.md §6 스크린샷 육안 판정 금지).
> 「자동 대조」는 실측표에서 같은 선택자를 찾아 붙인 값이고, 「실측 확인」은 검토자가 채운다.

- Codex 실행: 완료(exit 0)
- diff 기준: origin/main...HEAD
- 산출물(스크린샷·measurements.json): `test-results/codex-design-review/20261208-173848-26605`
- Codex 원문(비밀 가림, 커밋 안 함): `test-results/codex-design-review/20261208-173848-26605/codex-output.md`
- 실린 SYSTEM 절: 7-3 · 0 · 3 · 4-1 · 6-0 · 6-1 — 끝 절 일부 잘림
- 핵심 칸 글자(1280) /pnl/{projectId} — 제목: 캡처정산서한쪽-9a2a66 · 금액 칸: 1 무대 제작 1-9a2a66줄 비용 1,000,000
- 핵심 칸 글자(1280) /pnl/{projectId}?tier=proven — 제목: 캡처정산서한쪽-0a4a5b · 금액 칸: 없음
- 핵심 칸 글자(1280) /projects/{projectId} — 제목: 캡처정산서한쪽-4400c9 · 금액 칸: 1,500,000

## 지적 후보

| # | 경로 | 폭 | 선택자 | 지표 | 지적 | 기대(SYSTEM.md) | 자동 대조 | 실측 확인 |
|---|---|---|---|---|---|---|---|---|
| 1 | /pnl/{projectId} | 320 | div._0yNRdq_screen › section._0yNRdq_section › div.h3603q_table › table.ikVkKa_table › tbody:nth-of-type\(1\) › tr:nth-of-type\(2\) | height | 첫 문서의 주 행은 68px로 기준보다 24px 높다. 번호·금액·상태는 각각 한 줄이고 종류·거래처는 별도 접힌 줄에 있다. 둘째·셋째 문서의 주 행도 각각 68px다. | §7-3·§3. 한 줄 내용의 주 행은 --row-h 44px이고 문서 링크의 터치 영역도 최소 44px다. 두 조건을 같은 44px 안에서 충족한다. | 286×68px · 2줄 · 자기 넘침 아니오 · 화면 밖 아니오 |  |
| 2 | /pnl/{projectId} | 375 | div._0yNRdq_screen › section._0yNRdq_section › div.h3603q_table › table.ikVkKa_table › tbody:nth-of-type\(1\) › tr:nth-of-type\(2\) | height | 문서 번호가 한 줄에 들어가는 375px에서도 링크가 있는 주 행 3개가 각각 68px다. 접힌 줄을 제외하고도 세 행이 기준보다 총 72px를 더 차지한다. | §7-3·§3. 내용이 한 줄인 주 행은 --row-h 44px, 링크 터치 영역은 최소 44px다. P2 값은 각 주 행 아래 한 줄에 둔다. | 341×68px · 2줄 · 자기 넘침 아니오 · 화면 밖 아니오 |  |
| 3 | /projects/{projectId} | 320 | td.ikVkKa_cell:nth-of-type\(2\) › div › div › div.TCuKga_preSettlePhoneLine › span.pGoC0a_row › a.pGoC0a_action | visual | ‘증빙 대기’ 3건 모두 항목명이 두 줄로 꺾인다. 첫 건은 ‘무대 제작 1-’과 ‘4400c9’로 나뉘고, 그 아래에 ‘지출결의 열기’와 번호가 한 줄씩 더 붙어 한 건이 네 줄을 차지한다. | §7-3. 행마다 상세 링크가 있는 폰 표는 항목명 최소 폭 5em, 한 줄 말줄임을 쓴다. 주 행에는 항목·금액·상태 또는 행동을 두고, 번호는 둘째 줄에 남긴다. | 시각 지적 — 실측 필요 |  |
| 4 | /projects/{projectId} | 375 | td.ikVkKa_cell:nth-of-type\(2\) › div › div › div.TCuKga_preSettlePhoneLine › span.pGoC0a_row › a.pGoC0a_action | visual | ‘증빙 대기’ 3건 모두 항목·금액·상태 아래에 ‘지출결의 열기’가 독립된 둘째 줄을 차지해 문서 번호가 셋째 줄로 밀린다. 링크 자체의 실측 높이는 44px다. | §7-3. 폰 행 링크 표는 주 행 한 줄과 번호를 담은 접힌 줄 하나로 구성한다. P1의 셋째 자리는 상태 또는 행동 하나이며 문서 링크의 44px 터치 영역은 유지한다. | 시각 지적 — 실측 필요 |  |
| 5 | /projects/{projectId} | 768 | #main-content › div._0yNRdq_screen | visual | 견적 표에서 첫 번째 보이는 ‘항목’ 머리글과 본문 네 행은 표 안쪽 왼쪽에서 약 8px에 시작한다. 같은 표의 그룹명 ‘무대·시공’은 약 16px에 시작해 왼쪽 기준선이 갈린다. | §3·§7-3. 표의 첫 칸 좌측 여백은 --s-4 16px다. 태블릿에서 앞 열이 빠져도 첫 문자 열의 머리글과 값이 이 기준선에 놓인다. | 시각 지적 — 실측 필요 |  |
| 6 | /projects/{projectId} | 1280 | #main-content › div._0yNRdq_screen › table.ikVkKa_table | visual | 견적 4개 행에 견적가·실행가·차익이 모두 보이지만 맨 아래에는 ‘합계 \(공급가액 · 4줄\)’만 있고 금액은 0개다. 같은 표의 768px 화면에는 견적 10,030,000과 차익 2,000,000이 표시된다. | §7-3 ‘칸 수 가변’·\(자\). 합계 행은 노출된 열과 전체 줄을 기준으로 성립해야 한다. 이 네 줄의 견적가 합계는 10,030,000, 실행가 합계는 8,030,000, 차익 합계는 2,000,000이다. | 시각 지적 — 실측 필요 |  |
| 7 | /projects/{projectId} | 320 | #main-content › div._0yNRdq_screen | visual | 매출의 발행 줄·입금 줄 합계에 각각 ‘공급가액 · 1줄’, ‘공급가액 · 0줄’ 부제가 보인다. 발행 줄에서는 유일한 P1 금액 9,700,000이 합계 행에서 빠져 있다. | §7-3 폰 합계 규칙. ‘공급가액 · N줄’ 부제는 숨기고 P1 금액 열의 합계를 남긴다. 발행 1건의 금액 합계는 9,700,000이다. | 시각 지적 — 실측 필요 |  |
| 8 | /projects/{projectId} | 375 | #main-content › div._0yNRdq_screen | visual | 375px에서도 매출 발행·입금 합계에 ‘공급가액 · N줄’ 부제 2개가 남는다. 발행 합계 오른쪽은 비어 있어 바로 위 발행액 9,700,000을 합계로 읽을 수 없다. | §7-3. 700px 미만에서는 합계 부제를 숨기고 보이는 P1 금액 열에 합계를 표시한다. | 시각 지적 — 실측 필요 |  |
| 9 | /projects/{projectId} | 768 | div._0yNRdq_screen › section._0yNRdq_section:nth-of-type\(1\) › div › table.ikVkKa_table › thead › tr:nth-of-type\(1\) | height | ‘증빙 대기’ 머리글은 보이는 라벨이 모두 한 줄인데 실측 높이는 46px로 기준보다 2px 높다. 매출 발행 표의 머리글도 46px다. | §3·§7-3. 내용이 한 줄인 표 행은 --row-h 44px이며 머리글 아래 구분선은 1px다. | 726×46px · 2줄 · 자기 넘침 아니오 · 화면 밖 아니오 |  |
| 10 | /projects/{projectId} | 1280 | #main-content › div._0yNRdq_screen › section._0yNRdq_section:nth-of-type\(2\) › table.ikVkKa_table:nth-of-type\(2\) › thead › tr:nth-of-type\(1\) | height | 매출 발행 표의 머리글은 가용 폭 1062px에서 보이는 라벨이 한 줄이지만 높이는 46px다. ‘증빙 대기’ 머리글도 같은 46px다. | §3·§7-3. 한 줄 머리글의 행 높이는 --row-h 44px다. | 1062×46px · 2줄 · 자기 넘침 아니오 · 화면 밖 아니오 |  |

## DOM 실측표

### /pnl/{projectId} · 375px (pnl_projectId_-a7e9c237-375.png)
- 페이지 가로: scrollWidth 375 / clientWidth 375 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(1) > tr:nth-of-type(2) | row | 26003-0001지출결의캡처정산서거래처-9a2a661,000,000승인 | 341×68 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(2) > tr:nth-of-type(2) | row | 26003-0002지출결의캡처정산서거래처-9a2a661,010,000승인 | 341×68 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(3) > tr:nth-of-type(2) | row | 26003-0003지출결의캡처정산서거래처-9a2a661,020,000승인 | 341×68 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(4) > tr.ikVkKa_groupRow:nth-of-type(1) | row | 4 현장 소모품-9a2a66줄 비용 99,000 · 남은 실행가 4,90 | 341×58 | 2 |  |  |  |
| section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(4) > tr.ikVkKa_groupRow:nth-of-type(1) > th.ikVkKa_groupHeader | cell | 4 현장 소모품-9a2a66줄 비용 99,000 · 남은 실행가 4,90 | 341×58 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
…(잘림: 10861바이트 생략)
### /pnl/{projectId} · 320px (pnl_projectId_-a7e9c237-320.png)
- 페이지 가로: scrollWidth 320 / clientWidth 320 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(1) > tr:nth-of-type(2) | row | 26003-0001지출결의캡처정산서거래처-9a2a661,000,000승인 | 286×68 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(2) > tr:nth-of-type(2) | row | 26003-0002지출결의캡처정산서거래처-9a2a661,010,000승인 | 286×68 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(3) > tr:nth-of-type(2) | row | 26003-0003지출결의캡처정산서거래처-9a2a661,020,000승인 | 286×68 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(4) > tr.ikVkKa_groupRow:nth-of-type(1) | row | 4 현장 소모품-9a2a66줄 비용 99,000 · 남은 실행가 4,90 | 286×58 | 2 |  |  |  |
| section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(4) > tr.ikVkKa_groupRow:nth-of-type(1) > th.ikVkKa_groupHeader | cell | 4 현장 소모품-9a2a66줄 비용 99,000 · 남은 실행가 4,90 | 286×58 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(4) > tr:nth-of-type(2) | row | 26003-K0001카드 사용—99,000승인됨 | 286×69 | 2 |  |  |  |
| section._0yNRdq_section > div.h3603q_table > table.ikVkKa_table > tbody:nth-of-type(4) > tr:nth-of-type(2) > td.ikVkKa_cell:nth-of-type(1) | cell | 26003-K0001 | 112×69 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
…(잘림: 10778바이트 생략)
### /pnl/{projectId} · 768px (pnl_projectId_-a7e9c237-768.png)
- 페이지 가로: scrollWidth 768 / clientWidth 768 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > button.plcX-q_trigger | button | ≡메뉴 | 44×48 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > section._0yNRdq_section | 24 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_line | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | 8 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(3) | 8 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > h2._0yNRdq_sectionTitle | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | 12 |
…(잘림: 10489바이트 생략)
### /pnl/{projectId} · 1280px (pnl_projectId_-a7e9c237-1280.png)
- 페이지 가로: scrollWidth 1280 / clientWidth 1280 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > section._0yNRdq_section | 24 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_line | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | 8 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(3) | 8 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > h2._0yNRdq_sectionTitle | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | 12 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | #main-content > div._0yNRdq_screen > section._0yNRdq_section > div.h3603q_table | 12 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 176×48 | 1 |  |  |  |
…(잘림: 10715바이트 생략)
### /pnl/{projectId}?tier=proven · 375px (pnl_projectId_tier_proven-0cada536-375.png)
- 페이지 가로: scrollWidth 375 / clientWidth 375 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > section._0yNRdq_section | 24 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > div._0yNRdq_head > div._0yNRdq_heading | #main-content > div._0yNRdq_screen > div._0yNRdq_head > div._0yNRdq_actions | 16 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_line | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | 8 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(3) | 8 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > h2._0yNRdq_sectionTitle | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | 12 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | #main-content > div._0yNRdq_screen > section._0yNRdq_section > div | 12 |

나머지 요소

…(잘림: 2739바이트 생략)
### /pnl/{projectId}?tier=proven · 320px (pnl_projectId_tier_proven-0cada536-320.png)
- 페이지 가로: scrollWidth 320 / clientWidth 320 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > section._0yNRdq_section | 24 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > div._0yNRdq_head > div._0yNRdq_heading | #main-content > div._0yNRdq_screen > div._0yNRdq_head > div._0yNRdq_actions | 16 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_line | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | 8 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(3) | 8 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > h2._0yNRdq_sectionTitle | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | 12 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | #main-content > div._0yNRdq_screen > section._0yNRdq_section > div | 12 |

나머지 요소

…(잘림: 2738바이트 생략)
### /pnl/{projectId}?tier=proven · 768px (pnl_projectId_tier_proven-0cada536-768.png)
- 페이지 가로: scrollWidth 768 / clientWidth 768 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > button.plcX-q_trigger | button | ≡메뉴 | 44×48 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > section._0yNRdq_section | 24 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_line | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | 8 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(3) | 8 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > h2._0yNRdq_sectionTitle | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | 12 |
…(잘림: 2525바이트 생략)
### /pnl/{projectId}?tier=proven · 1280px (pnl_projectId_tier_proven-0cada536-1280.png)
- 페이지 가로: scrollWidth 1280 / clientWidth 1280 → 넘침 없음
- 안쪽 가로 스크롤: 없음

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > section._0yNRdq_section | 24 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_line | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | 8 |
| #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(2) | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers > div._6GlGya_block > p._6GlGya_aux:nth-of-type(3) | 8 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > h2._0yNRdq_sectionTitle | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | 12 |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section | #main-content > div._0yNRdq_screen > section._0yNRdq_section > nav | #main-content > div._0yNRdq_screen > section._0yNRdq_section > div | 12 |

나머지 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > a.tle3Rq_markLink | link | PLANT8 | 176×48 | 1 |  |  |  |
…(잘림: 2746바이트 생략)
### /projects/{projectId} · 375px (projects_projectId_-26cea9b2-375.png)
- 페이지 가로: scrollWidth 375 / clientWidth 375 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26001-0001 지출결의 열기 | 69×44 | 2 |  |  |  |
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26001-0002 지출결의 열기 | 69×44 | 2 |  |  |  |
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26001-0003 지출결의 열기 | 69×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(3) | row | 캡처정산서거래처-4400c9 · 1 · 1,500,000 · 1,500, | 341×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(3) > td.ikVkKa_collapsedCell | cell | 캡처정산서거래처-4400c9 · 1 · 1,500,000 · 1,500, | 341×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(5) | row | 캡처정산서거래처-4400c9 · 1 · 1,510,000 · 1,510, | 341×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(5) > td.ikVkKa_collapsedCell | cell | 캡처정산서거래처-4400c9 · 1 · 1,510,000 · 1,510, | 341×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(7) | row | 캡처정산서거래처-4400c9 · 1 · 1,520,000 · 1,520, | 341×44 | 2 |  |  |  |
…(잘림: 34031바이트 생략)
### /projects/{projectId} · 320px (projects_projectId_-26cea9b2-320.png)
- 페이지 가로: scrollWidth 320 / clientWidth 320 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26001-0001 지출결의 열기 | 69×44 | 2 |  |  |  |
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26001-0002 지출결의 열기 | 69×44 | 2 |  |  |  |
| td.ikVkKa_cell:nth-of-type(2) > div > div > div.TCuKga_preSettlePhoneLine > span.pGoC0a_row > a.pGoC0a_action | link | 26001-0003 지출결의 열기 | 69×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr:nth-of-type(2) | row | 1무대·시공무대 제작 1-4400c9캡처정산서거래처-4400c911,50 | 286×47 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr:nth-of-type(2) > td.ikVkKa_cell:nth-of-type(3) | cell | 무대 제작 1-4400c9 | 105×47 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(3) | row | 캡처정산서거래처-4400c9 · 1 · 1,500,000 · 1,500, | 286×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr.ikVkKa_collapsedRow:nth-of-type(3) > td.ikVkKa_collapsedCell | cell | 캡처정산서거래처-4400c9 · 1 · 1,500,000 · 1,500, | 286×44 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > table.ikVkKa_table > tbody > tr:nth-of-type(4) | row | 2무대·시공무대 제작 2-4400c9캡처정산서거래처-4400c911,51 | 286×47 | 2 |  |  |  |
…(잘림: 34097바이트 생략)
### /projects/{projectId} · 768px (projects_projectId_-26cea9b2-768.png)
- 페이지 가로: scrollWidth 768 / clientWidth 768 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div.h6bOmG_shell > header.tle3Rq_bar > button.plcX-q_trigger | button | ≡메뉴 | 44×48 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(1) > div > table.ikVkKa_table > thead > tr:nth-of-type(1) | row | 번호항목금액상태행동 | 726×46 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(2) > table.ikVkKa_table:nth-of-type(2) > thead > tr:nth-of-type(1) | row | 발행일발행액메모계산서 | 726×46 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(4) > table.ikVkKa_table > tbody > tr:nth-of-type(1) | row | 12-094 현장 소모품-4400c9—99,000구매 요청 26001-C | 726×53 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(4) > table.ikVkKa_table > tbody > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(5) | cell | 구매 요청 26001-C0001구매67fc 12-09 | 244×53 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > p.TCuKga_periodLine | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p.TCuKga_periodLine | #project-info | 8 |
…(잘림: 36496바이트 생략)
### /projects/{projectId} · 1280px (projects_projectId_-26cea9b2-1280.png)
- 페이지 가로: scrollWidth 1280 / clientWidth 1280 → 넘침 없음
- 안쪽 가로 스크롤: 없음

넘침·줄바꿈 표시 요소

| 선택자 | 종류 | 글 | 너비×높이 | 줄 | 자기 넘침 | 화면 밖 | 스크롤 칸 |
|---|---|---|---|---|---|---|---|
| div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(1) > div > table.ikVkKa_table > thead > tr:nth-of-type(1) | row | 번호항목금액상태행동 | 1062×46 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(2) > table.ikVkKa_table:nth-of-type(2) > thead > tr:nth-of-type(1) | row | 발행일발행액메모계산서 | 1062×46 | 2 |  |  |  |
| #main-content > div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(4) > table.ikVkKa_table > tbody > tr:nth-of-type(1) | row | 12-094 현장 소모품-4400c9—99,000구매 요청 26001-C | 1062×53 | 2 |  |  |  |
| div._0yNRdq_screen > section._0yNRdq_section:nth-of-type(4) > table.ikVkKa_table > tbody > tr:nth-of-type(1) > td.ikVkKa_cell:nth-of-type(5) | cell | 구매 요청 26001-C0001구매67fc 12-09 | 356×53 | 2 |  |  |  |

| 부모 | 앞 | 뒤 | 세로 간격 |
|---|---|---|---|
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_head | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | 12 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p._0yNRdq_meta | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > div._0yNRdq_numbers | #main-content > div._0yNRdq_screen > p.TCuKga_periodLine | 16 |
| #main-content > div._0yNRdq_screen | #main-content > div._0yNRdq_screen > p.TCuKga_periodLine | #project-info | 8 |
| #main-content > div._0yNRdq_screen | #project-info | #main-content > div._0yNRdq_screen > table.ikVkKa_table | 8 |
…(잘림: 41995바이트 생략)
