# 입력 → 계산 추적표 (K2)

분모는 돈 · 세금 · 기간 · 권한에 영향을 주는 입력 칸 전부다. 각 행은 그 칸을 저장 → 다시 읽기 → 계산까지 끝까지 따라가는 시험을 인용한다.
100%(모든 행이 실제 시험을 인용)는 최종 재감사의 기준이다. 시험이 아직 없는 행은 「끝까지 추적 시험」 칸에 `없음 — 후속`이라고만 쓴다.

| 구분 | 키 · 칸 | 화면 · 역할 | 읽는 함수 | 끝까지 추적 시험 |
|---|---|---|---|---|
| 설정 | `tax.vat.rate` | `/admin/settings` · 설정 쓰기 권한(`admin.settings` write) | `domain/money/tax.ts:86 readSetting` · `domain/money/tax.ts:165 loadTaxRates` | `test/integration/tax-rate-bp.test.ts` 「부가세율 값 바꾸면 결과 바뀜」 · `test/e2e/tax-settings-trace.spec.ts` 「부가세율 화면 저장 값 바꾸면 결과 바뀜」 |
| 설정 | `tax.withholding.business_income.rate` | `/admin/settings` · 설정 쓰기 권한(`admin.settings` write) | `domain/money/tax.ts:95 readSetting` · `domain/money/tax.ts:165 loadTaxRates` | `test/integration/tax-rate-bp.test.ts` 「사업소득 원천징수 세율 값 바꾸면 결과 바뀜」 |
| 설정 | `tax.company_borne.rate` | `/admin/settings` · 설정 쓰기 권한(`admin.settings` write) | `domain/money/tax.ts:108 readSetting` · `domain/money/tax.ts:165 loadTaxRates` | `test/integration/tax-rate-bp.test.ts` 「회사 대납 세율 값 바꾸면 결과 바뀜」 |
| 화면 칸 | `quote_line.quantity` | `/projects/[id]` · 프로젝트 쓰기 권한(`projects` write) | `domain/quotes/lines.ts:703 computeQuoteLineAmounts` | `test/integration/quote-lines.test.ts` 「견적 수량 값 바꾸면 결과 바뀜」 |
| 화면 칸 | `quote_line.dayCount` | `/projects/[id]` · 프로젝트 쓰기 권한(`projects` write) | `domain/quotes/lines.ts:703 computeQuoteLineAmounts` | `test/integration/quote-lines.test.ts` 「견적 일수 값 바꾸면 결과 바뀜」 |
| 화면 칸 | `quote_line.unitPrice` | `/projects/[id]` · 프로젝트 쓰기 권한(`projects` write) | `domain/quotes/lines.ts:703 computeQuoteLineAmounts` | `test/integration/quote-lines.test.ts` 「견적 원화 단가 값 바꾸면 결과 바뀜」 |
| 화면 칸 | `quote_line.foreignAmount` | `/projects/[id]` · 프로젝트 쓰기 권한(`projects` write) | `domain/quotes/lines.ts:703 computeQuoteLineAmounts` | `test/integration/quote-lines.test.ts` 「견적 외화 금액 값 바꾸면 결과 바뀜」 |
| 화면 칸 | `quote_line.fxRate` | `/projects/[id]` · 프로젝트 쓰기 권한(`projects` write) | `domain/quotes/lines.ts:703 computeQuoteLineAmounts` | `test/integration/quote-lines.test.ts` 「견적 환율 값 바꾸면 결과 바뀜」 |
| 화면 칸 | `quote.commissionRate`(수수료 계산 패널 율) | `/projects/[id]` · 프로젝트 쓰기 권한(`projects` write) | `domain/quotes/commission.ts:46 commissionCalc` | `test/unit/domain/quotes/commission.test.ts` 「수수료 율 값 바꾸면 결과 바뀜」 · `test/e2e/quote-line-kinds.spec.ts` 「수수료 율 값 바꾸면 결과 바뀜」 |

## 분류 밖

입력은 있지만 돈 · 세금 · 기간 · 권한에 닿지 않는 화면 파일 · 설정 키(한 줄에 하나).
