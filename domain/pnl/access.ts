import type { Viewer } from "@/domain/viewer";
import { can } from "@/domain/permissions/can";
import { visible } from "@/domain/permissions/visible";
import { registerDto } from "@/domain/permissions/dto-registry";
import { projectMany, type DtoSpec } from "@/domain/permissions/project";
import { canSeeExpense } from "@/domain/expenses/access";
import { cardUsageReadScope } from "@/domain/corp-card-usages";
import type { PnlResult, PnlTier, PnlTotals, PnlUncomputableCode } from "@/domain/pnl/cost";
import { isCardUsageInListScope } from "@/repositories/corp-card-usages";
import { chunked } from "@/lib/chunked";
import { listPnlExpenseRefs, PNL_READ_CHUNK } from "@/repositories/pnl-reads";
import type { DbOrTx } from "@/repositories/document-counters";
import type { ProjectListRow } from "@/repositories/projects";

// 13-01(PL-03 · PL-07) — 손익 보기 · 근거 보기 판정 한 곳과 DTO. 판정은 can · visible만 쓴다(계급 id · 조직 이름 없음 — PL-07).
// 손익 보기(B) = 메뉴 pnl 보기 ∧ quote.amount ∧ revenue.issued_amount(지금 상세 손익과 같은 금액 항목),
// 근거 보기(C) = B ∧ pnl.amount(기존 정보 항목 재사용 — 새 키 없음, 결정 R1). 보일 수 없는 키는 DTO에 싣지 않는다(키 부재).

export type PnlAccess = { view: boolean; evidence: boolean };

const PNL_NUMBER_ITEMS = ["quote.amount", "revenue.issued_amount"] as const;
/** 근거 보기(C) all-of 항목 — 근거 화면 DTO 투영(domain/pnl/evidence.ts)도 이것 하나를 쓴다. */
export const PNL_EVIDENCE_ITEMS = ["quote.amount", "revenue.issued_amount", "pnl.amount"] as const;

export async function pnlAccess(viewer: Viewer): Promise<PnlAccess> {
  if (!(await can(viewer, "pnl", "view"))) return { view: false, evidence: false };
  for (const item of PNL_NUMBER_ITEMS) if (!(await visible(viewer, item))) return { view: false, evidence: false };
  return { view: true, evidence: await visible(viewer, "pnl.amount") };
}

/** B 계급이 보는 계산 불가 — 건수와 사유만(금액 없음). 줄 없는 문서 금액은 근거 전용 orphanAmountKrw. */
export type PnlUncomputableDto = { code: PnlUncomputableCode; count: number; reason?: "견적 없음" | "발행액 없음" };

/** 상세 · 인쇄 · /projects 머리글이 읽는 손익 요약. no_revision이면 숫자 칸 · weakestTier가 null이다. */
export type PnlSummaryDto = {
  kind: PnlResult["kind"];
  formulaVersion: number;
  basisKind: "quote" | "issued";
  basisKrw: number | null;
  quoteKrw: number | null;
  expectedCostKrw: number | null;
  confirmedCostKrw: number | null;
  costByTier: Record<PnlTier, number> | null;
  weakestTier: PnlTier | null;
  profitKrw: number | null;
  /** 백분율(25%면 25, 버리지 않음 — 결정 P12). 기준 ≤ 0이면 null. */
  profitRatePct: number | null;
  uncomputable: PnlUncomputableDto[];
  /** 정산 승인 때 고정된 값이면 그 승인 날짜(KST). 숫자 칸은 고정 값이다. */
  frozen: { approvedOn: string } | null;
  /** 완료인데 고정 값이 없음. */
  notFrozen: boolean;
  /** 고정 뒤 지금 값이 달라짐(상세 · 인쇄 · 근거 화면만 — 목록 행에는 없다, 결정 Q8). */
  changedSinceFrozen: PnlChangeSinceFrozenDto | null;
  /** 근거 보기(C)만 — 근거 화면 링크를 그릴 수 있다. */
  drillable?: true;
  /** 근거 보기(C)이고 줄 없는 문서를 모두 볼 수 있을 때만(결정 R8). */
  orphanAmountKrw?: number;
};

/** 고정 뒤 변경 — 금액 키는 근거 보기(C)이고 지금 확정 비용 ≠ 고정 확정 비용일 때만(결정 P8). 다른 굳기 금액 · 기준만 다르면 빈 객체. */
export type PnlChangeSinceFrozenDto = { confirmedCostKrw?: number };

registerDto({ name: "PnlChangeSinceFrozenDto", fields: [{ key: "confirmedCostKrw", infoItem: PNL_EVIDENCE_ITEMS }] });

type SummaryKey = keyof PnlSummaryDto;

// 누수 스캔 등록 — 숫자 · 굳기 · 계산 불가 · 고정 칸은 손익 보기 all-of, 근거 전용 키는 pnl.amount까지 all-of.
const PNL_SUMMARY_FIELDS: ReadonlyArray<{ key: SummaryKey; infoItem: readonly string[] }> = [
  ...(
    [
      "kind",
      "formulaVersion",
      "basisKind",
      "basisKrw",
      "quoteKrw",
      "expectedCostKrw",
      "confirmedCostKrw",
      "costByTier",
      "weakestTier",
      "profitKrw",
      "profitRatePct",
      "uncomputable",
      "frozen",
      "notFrozen",
      "changedSinceFrozen",
    ] as const
  ).map((key) => ({ key, infoItem: PNL_NUMBER_ITEMS })),
  { key: "drillable", infoItem: PNL_EVIDENCE_ITEMS },
  { key: "orphanAmountKrw", infoItem: PNL_EVIDENCE_ITEMS },
];

function uncomputableDto(result: PnlResult): PnlUncomputableDto[] {
  return result.uncomputable.map((entry) => ({ code: entry.code, count: entry.count, ...(entry.reason ? { reason: entry.reason } : {}) }));
}

type PnlNumberFields = Omit<PnlSummaryDto, "drillable" | "orphanAmountKrw" | "changedSinceFrozen">;

export type PnlFrozenMarks = { frozen: { approvedOn: string } | null; notFrozen: boolean };

function numberFields(result: PnlResult, marks: PnlFrozenMarks): PnlNumberFields {
  return {
    kind: result.kind,
    formulaVersion: result.formulaVersion,
    basisKind: result.basisKind,
    basisKrw: result.basisKrw,
    quoteKrw: result.quoteKrw,
    expectedCostKrw: result.expectedCostKrw,
    confirmedCostKrw: result.confirmedCostKrw,
    costByTier: result.costByTier,
    weakestTier: result.weakestTier,
    profitKrw: result.profitKrw,
    profitRatePct: result.profitRatePct,
    uncomputable: uncomputableDto(result),
    frozen: marks.frozen,
    notFrozen: marks.notFrozen,
  };
}

/**
 * 손익 보기(B) 아니면 null. B는 숫자 · 굳기 세 금액 · weakestTier · 계산 불가 건수와 사유, C만 drillable · orphanAmountKrw(호출자가
 * pnlDocVisibility로 줄 없는 문서를 모두 볼 수 있을 때만 넘긴다).
 */
export function toPnlSummaryDto(
  result: PnlResult,
  access: PnlAccess,
  extra: PnlFrozenMarks & { changedSinceFrozen?: PnlChangeSinceFrozenDto | null; orphanAmountKrw?: number },
): PnlSummaryDto | null {
  if (!access.view) return null;
  const change = extra.changedSinceFrozen ?? null;
  const dto: PnlSummaryDto = {
    ...numberFields(result, extra),
    changedSinceFrozen: change === null ? null : access.evidence && change.confirmedCostKrw !== undefined ? { confirmedCostKrw: change.confirmedCostKrw } : {},
  };
  if (!access.evidence) return dto;
  return { ...dto, drillable: true, ...(extra.orphanAmountKrw !== undefined ? { orphanAmountKrw: extra.orphanAmountKrw } : {}) };
}

registerDto({ name: "PnlSummaryDto", fields: PNL_SUMMARY_FIELDS });

/** /pnl 합계 줄 — 손익 보기(B)만(목록 로더가 pnlAccess로 거른다). 수익률 = 수익금 합 ÷ 매출 기준 합(백분율 — 결정 P12 · P18). */
export type PnlTotalsDto = PnlTotals & { profitRatePct: number | null };

registerDto({
  name: "PnlTotalsDto",
  fields: (["count", "quoteKrw", "basisKrw", "expectedCostKrw", "confirmedCostKrw", "profitKrw", "excludedCount", "profitRatePct"] as const).map((key) => ({
    key,
    infoItem: PNL_NUMBER_ITEMS,
  })),
});

/** 문서 보임 판정 입력 — id와 종류뿐. 지출결의 기안자 · 번호는 판정이 DB에서 읽는다(호출자 값을 믿지 않는다). */
export type PnlDocRef = { id: string; kind: "expense" | "card" };

/**
 * 볼 수 있는 문서 id 묶음(결정 P15). 지출결의 = expense.amount 노출 ∧ canSeeExpense(기안자 · 번호는 id로 PNL_READ_CHUNK씩 읽은 DB 값,
 * 없거나 삭제된 문서는 안 보임), 카드 사용 = card_usage.amount 노출 ∧ cardUsageReadScope 범위(isCardUsageInListScope — 카드 목록 ·
 * 카드 증빙 읽기와 같은 범위). tx는 이 함수가 하는 문서 읽기(지출결의 재료 · 카드 범위)에 쓴다 — visible · canSeeExpense ·
 * cardUsageReadScope의 권한 읽기는 풀을 쓴다. 문서마다 기존 판정을 부르므로 한 프로젝트 입구(상세 · 근거 화면 · 고정 값)에서만 부른다 —
 * /pnl 목록은 부르지 않는다.
 */
export async function pnlDocVisibility(viewer: Viewer, docs: readonly PnlDocRef[], tx?: DbOrTx): Promise<Set<string>> {
  const seen = new Set<string>();
  const expenseIds = [...new Set(docs.flatMap((doc) => (doc.kind === "expense" ? [doc.id] : [])))];
  const cardDocs = docs.filter((doc) => doc.kind === "card");
  if (expenseIds.length > 0 && (await visible(viewer, "expense.amount"))) {
    for (const chunk of chunked(expenseIds, PNL_READ_CHUNK)) {
      for (const ref of await listPnlExpenseRefs(viewer, chunk, tx)) {
        if (await canSeeExpense(viewer, ref)) seen.add(ref.id);
      }
    }
  }
  if (cardDocs.length > 0 && (await visible(viewer, "card_usage.amount"))) {
    const scope = await cardUsageReadScope(viewer);
    for (const doc of cardDocs) if (await isCardUsageInListScope(viewer, { id: doc.id, scope }, tx)) seen.add(doc.id);
  }
  return seen;
}

/** /pnl 목록 행 — 프로젝트 칸 여섯은 project.value(/projects 목록과 같은 항목), 숫자는 손익 보기, drillable은 근거 보기. 줄 없는 문서 금액 키는 없다. */
export type PnlListRowDto = Partial<Pick<ProjectListRow, "id" | "number" | "name" | "status" | "clientName" | "pmUserName">> &
  PnlNumberFields & { drillable?: true };

type PnlListSource = Pick<ProjectListRow, "id" | "number" | "name" | "status" | "clientName" | "pmUserName"> & PnlNumberFields & { drillable: true };

const PNL_LIST_ROW_DTO_SPEC: DtoSpec<PnlListSource, PnlListRowDto> = {
  fields: [
    ...(["id", "number", "name", "status", "clientName", "pmUserName"] as const).map((key) => ({ key, from: key, infoItem: "project.value" })),
    ...PNL_SUMMARY_FIELDS.flatMap((field) =>
      field.key === "orphanAmountKrw" || field.key === "changedSinceFrozen" ? [] : [{ key: field.key, from: field.key, infoItem: field.infoItem }],
    ),
  ],
};

/** 손익 보기(B)인 호출자만 부른다(목록 로더가 pnlAccess로 먼저 거른다). 키 투영은 projectMany 한 번 — 정보 항목 수만큼만 판정한다. */
export async function toPnlListRowDto(
  viewer: Viewer,
  rows: readonly {
    project: Pick<ProjectListRow, "id" | "number" | "name" | "status" | "clientName" | "pmUserName">;
    result: PnlResult;
    frozen: { approvedOn: string } | null;
  }[],
): Promise<PnlListRowDto[]> {
  const sources: PnlListSource[] = rows.map(({ project, result, frozen }) => ({
    id: project.id,
    number: project.number,
    name: project.name,
    status: project.status,
    clientName: project.clientName,
    pmUserName: project.pmUserName,
    ...numberFields(result, { frozen, notFrozen: project.status === "completed" && frozen === null }),
    drillable: true,
  }));
  return (await projectMany(viewer, sources, PNL_LIST_ROW_DTO_SPEC)) as PnlListRowDto[];
}

registerDto({ name: "PnlListRowDto", fields: PNL_LIST_ROW_DTO_SPEC.fields.map((field) => ({ key: field.key, infoItem: field.infoItem })) });
