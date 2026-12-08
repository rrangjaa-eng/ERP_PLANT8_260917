import type { PnlTier } from "@/domain/pnl/cost";

// 13-05 S3 근거 표 열 — 표(evidence-table.tsx)와 로딩 뼈대(loading.tsx)가 같은 낱말을 쓴다. 폭별 우선순위는 UI-SPEC S3 표(폰 P1 = 문서 · 공급가액 · 굳기).
export const EVIDENCE_COLUMNS = [
  { key: "doc", label: "줄 · 문서", priority: "p1", align: "left" },
  { key: "kind", label: "종류", priority: "p2", align: "left" },
  { key: "vendor", label: "거래처", priority: "p2", align: "left" },
  { key: "amount", label: "공급가액", priority: "p1", align: "right" },
  { key: "tier", label: "굳기", priority: "p1", align: "left" },
] as const;

/** 굳기 낱말(사용자 카드 U1) — 선택 링크 줄 · 굳기 칸이 같은 낱말. */
export const TIER_WORD = { proven: "증빙 확정", approved: "승인됨", estimated: "실행가 추정" } as const satisfies Record<PnlTier, string>;
