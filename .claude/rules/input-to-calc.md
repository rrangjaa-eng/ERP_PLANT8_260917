---
paths:
  - "domain/money/**"
  - "domain/settings/**"
  - "domain/permissions/**"
  - "domain/expenses/**"
  - "domain/evidence/**"
  - "domain/evidence-records/**"
  - "domain/corp-cards/**"
  - "domain/corp-card-usages/**"
  - "domain/payments/**"
  - "domain/settlements/**"
  - "domain/revenue/**"
  - "domain/reserves/**"
  - "domain/leave/**"
  - "domain/pnl/**"
  - "app/(app)/admin/**"
  - "app/(app)/settings/**"
---

# 돈·세금·기간·권한 입력 칸 → 계산 추적 (사용자 승인 2026-12-17 R1)

계기: 증빙 종류별 「절사 단위」「최소 징수액」을 관리자가 필수로 입력하는데 세금 계산은 전역 설정만 읽었다(슬롭 감사 B-X1). 칸은 있고 시험은 통과했지만 값이 계산에 닿지 않았다.

- 돈·세금·기간·권한 입력 칸을 더하거나 바꾸는 PR은 본문 「입력 칸 → 계산」 세 줄(칸 · 읽는 곳 파일:줄 · 시험)을 채운다(`.github/pull_request_template.md`).
- 시험은 그 칸 값을 **저장 → 다시 읽기 → 값을 바꿨을 때 계산 결과가 달라짐**을 보여야 한다. 기본값 하나로만 통과하는 시험은 인정하지 않는다.
- `/review`(코드 리뷰)는 이런 칸이 바뀐 PR에서 세 줄이 없거나, 시험이 값을 바꿔 결과가 달라짐을 보지 않으면 **막는 지적**으로 올린다.
