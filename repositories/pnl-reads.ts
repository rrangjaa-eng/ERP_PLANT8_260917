import { and, asc, eq, inArray, isNotNull, isNull, max, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { approvalInstances, corpCardUsages, expenses, projects, quoteLines, quoteRevisions, revenueEntries, vendors } from "@/db/schema";
import type { Viewer } from "@/domain/viewer";
import type { DbOrTx } from "@/repositories/document-counters";
import { lineChains, type LineChain } from "@/repositories/quote-line-links";

// 13-01(PL-01 · PL-02 · PL-05) — 손익 순수 함수(domain/pnl/cost.ts)의 재료를 프로젝트 id 묶음 단위로 읽는다. 질의 수는 프로젝트 수 ·
// 줄 수와 무관하다(inArray 묶음). 범위는 걸지 않는다(void viewer — 호출자 domain/pnl/load.ts가 pnlAccess · projectRowScope 뒤에만
// 부른다, 스냅샷이 승인자 범위와 무관해야 하는 RESEARCH Pitfall 1). 훅 안에서는 tx를 넘긴다(Pitfall 2).
// 금액은 공급가 칸만 읽는다 — 지출결의 supply_amount_krw · 카드 사용 supply_krw · 발행 줄 amount(공급가 입력, 입금 줄 제외).

/** 한 번의 배치 읽기에 싣는 프로젝트 id 상한(질의 매개변수 상한 65,535 · 메모리, 결정 P11). 자르는 것은 domain/pnl/load.ts resolvePnl. */
export const PNL_READ_CHUNK = 1000;

/** id 묶음을 size씩 자른다(손익 읽기 · 잠금이 PNL_READ_CHUNK 상한을 넘지 않게 — 호출자가 자른다). */
export function chunked<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}

const EXPENSE_DOCUMENT_KIND = "expense";

// 상한을 넘는 묶음은 조용히 넘기지 않고 막는다(자르는 쪽은 호출자).
function assertChunk(ids: readonly string[]): string[] {
  const unique = [...new Set(ids)];
  if (unique.length > PNL_READ_CHUNK) throw new RangeError(`손익 배치 읽기 상한(${PNL_READ_CHUNK})을 넘는 id 묶음입니다: ${unique.length}`);
  return unique;
}

export type PnlProjectFacts = {
  projectId: string;
  status: string;
  /** 최신 견적 차수 순번 — 차수가 없으면 null(NO_CURRENT_REVISION). */
  latestSeq: number | null;
  /** 보관 안 된 발행 줄 수 · 공급가 합(입금 줄 · 부가세 칸 아님). */
  issuedCount: number;
  issuedSumKrw: number;
};

// ⓐ · ⓓ 프로젝트 상태 · 최신 차수 순번 · 발행 줄 수와 공급가 합 — 질의 둘.
export async function listPnlProjectFacts(viewer: Viewer, projectIds: readonly string[], tx: DbOrTx = db): Promise<PnlProjectFacts[]> {
  void viewer;
  const ids = assertChunk(projectIds);
  if (ids.length === 0) return [];
  const heads = await tx
    .select({ projectId: projects.id, status: projects.status, latestSeq: max(quoteRevisions.seq) })
    .from(projects)
    .leftJoin(quoteRevisions, eq(quoteRevisions.projectId, projects.id))
    .where(inArray(projects.id, ids))
    .groupBy(projects.id, projects.status);
  const issued = await tx
    .select({
      projectId: revenueEntries.projectId,
      issuedCount: sql<number>`count(*)::int`.mapWith(Number),
      issuedSumKrw: sql<number>`coalesce(sum(${revenueEntries.amountAmountKrw}), 0)::bigint`.mapWith(Number),
    })
    .from(revenueEntries)
    .where(and(inArray(revenueEntries.projectId, ids), eq(revenueEntries.kind, "issue"), isNull(revenueEntries.archivedAt)))
    .groupBy(revenueEntries.projectId);
  const issuedOf = new Map(issued.map((row) => [row.projectId, row]));
  return heads.map((head) => ({
    projectId: head.projectId,
    status: head.status,
    latestSeq: head.latestSeq ?? null,
    issuedCount: issuedOf.get(head.projectId)?.issuedCount ?? 0,
    issuedSumKrw: issuedOf.get(head.projectId)?.issuedSumKrw ?? 0,
  }));
}

export type PnlLineRow = {
  projectId: string;
  id: string;
  /** 차수 안 표시 순번(sort_order · id 순, 1부터) — 견적 표 · 카드 목록의 줄 번호와 같은 순서. */
  no: number;
  label: string;
  kind: "quote" | "out_of_quote" | "adjustment" | "commission";
  cancelled: boolean;
  quoteAmountKrw: number;
  executionAmountKrw: number;
  /** 대납 세금 조정 줄의 원 지출결의(06.5 D-6502) — 그 밖은 null. */
  sourceExpenseId: string | null;
};

export type PnlDocRow = {
  projectId: string;
  id: string;
  kind: "expense" | "card";
  number: string | null;
  /** 문서가 붙은 줄(앞 차수 줄일 수 있다) · 그 줄 계보가 닿는 현재 차수 줄(닿지 않으면 null — ORPHAN_DOC). */
  quoteLineId: string;
  currentLineId: string | null;
  /** 공급가(부가세 제외). 승인된 지출결의는 0 초과가 제약이지만 순수 함수가 null을 MISSING_AMOUNT로 받는다(방어). */
  amountKrw: number | null;
  /** 구매 요청에서 생긴 카드 사용의 원 요청(결정 P14 — 그 요청의 증빙도 이 카드 사용의 증빙). */
  purchaseRequestId: string | null;
};

export type PnlBatch = { projects: PnlProjectFacts[]; lines: PnlLineRow[]; docs: PnlDocRow[] };

function groupByProject<Row extends { projectId: string }>(rows: readonly Row[]): Map<string, Row[]> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const list = grouped.get(row.projectId);
    if (list) list.push(row);
    else grouped.set(row.projectId, [row]);
  }
  return grouped;
}

const LINE_KINDS = new Set<PnlLineRow["kind"]>(["quote", "out_of_quote", "adjustment", "commission"]);

function lineKindOf(value: string): PnlLineRow["kind"] {
  if (LINE_KINDS.has(value as PnlLineRow["kind"])) return value as PnlLineRow["kind"];
  throw new Error(`알 수 없는 견적 줄 종류: ${value}`);
}

// ⓐ 현재 차수 줄 · ⓑ 계보로 묶인 승인 문서 — 프로젝트 묶음 하나에 질의 넷(최신 차수 · 계보 줄 · 승인 지출결의 · 카드 사용).
// 지출결의: 번호 있음 · 삭제 안 됨 · 종결 안 됨(listNumberedByLines와 같은 정의) ∧ 결재 인스턴스 approved(결재 중 · 반려 · 회수 제외, 결정 R3).
// 카드 사용: 보관 안 됨 ∧ link_kind = 'quote_line'. 문서는 어느 차수 줄에 붙었든(보관된 줄 포함) 프로젝트로 모은 뒤 lineChains로 현재 줄을 찾는다.
export async function readPnlBatch(viewer: Viewer, projectIds: readonly string[], tx: DbOrTx = db): Promise<PnlBatch> {
  const ids = assertChunk(projectIds);
  if (ids.length === 0) return { projects: [], lines: [], docs: [] };
  const facts = await listPnlProjectFacts(viewer, ids, tx);

  const lineage = await tx
    .select({
      projectId: quoteRevisions.projectId,
      id: quoteLines.id,
      revisionSeq: quoteRevisions.seq,
      copiedFromLineId: quoteLines.copiedFromLineId,
      itemName: quoteLines.itemName,
      lineKind: quoteLines.lineKind,
      lineStatus: quoteLines.lineStatus,
      quoteAmountKrw: quoteLines.quoteAmountKrw,
      executionAmountKrw: quoteLines.executionAmountKrw,
      sourceExpenseId: quoteLines.sourceExpenseId,
    })
    .from(quoteLines)
    .innerJoin(quoteRevisions, eq(quoteRevisions.id, quoteLines.revisionId))
    .where(and(inArray(quoteRevisions.projectId, ids), isNull(quoteLines.archivedAt)))
    .orderBy(asc(quoteRevisions.projectId), asc(quoteRevisions.seq), asc(quoteLines.sortOrder), asc(quoteLines.id));

  const approvedExpenses = await tx
    .select({
      projectId: quoteRevisions.projectId,
      id: expenses.id,
      number: expenses.number,
      quoteLineId: quoteLines.id,
      amountKrw: expenses.supplyAmountKrw,
    })
    .from(expenses)
    .innerJoin(quoteLines, eq(quoteLines.id, expenses.quoteLineId))
    .innerJoin(quoteRevisions, eq(quoteRevisions.id, quoteLines.revisionId))
    .innerJoin(approvalInstances, and(eq(approvalInstances.documentKind, EXPENSE_DOCUMENT_KIND), eq(approvalInstances.documentId, expenses.id)))
    .where(
      and(
        inArray(quoteRevisions.projectId, ids),
        isNotNull(expenses.number),
        isNull(expenses.deletedAt),
        isNull(expenses.closedAt),
        eq(approvalInstances.status, "approved"),
      ),
    )
    .orderBy(asc(expenses.submittedAt), asc(expenses.id));

  const cardUsages = await tx
    .select({
      projectId: quoteRevisions.projectId,
      id: corpCardUsages.id,
      number: corpCardUsages.number,
      quoteLineId: quoteLines.id,
      amountKrw: corpCardUsages.supplyKrw,
      purchaseRequestId: corpCardUsages.purchaseRequestId,
    })
    .from(corpCardUsages)
    .innerJoin(quoteLines, eq(quoteLines.id, corpCardUsages.quoteLineId))
    .innerJoin(quoteRevisions, eq(quoteRevisions.id, quoteLines.revisionId))
    .where(and(inArray(quoteRevisions.projectId, ids), eq(corpCardUsages.linkKind, "quote_line"), isNull(corpCardUsages.archivedAt)))
    .orderBy(asc(corpCardUsages.usedOn), asc(corpCardUsages.id));

  const latestSeqOf = new Map(facts.map((fact) => [fact.projectId, fact.latestSeq]));
  const lineageOf = groupByProject(lineage);
  const expensesOf = groupByProject(approvedExpenses);
  const cardsOf = groupByProject(cardUsages);
  const lines: PnlLineRow[] = [];
  const docs: PnlDocRow[] = [];
  for (const projectId of ids) {
    const latestSeq = latestSeqOf.get(projectId) ?? null;
    const projectLineage = lineageOf.get(projectId) ?? [];
    let no = 0;
    for (const line of projectLineage) {
      if (latestSeq === null || line.revisionSeq !== latestSeq) continue;
      no += 1;
      lines.push({
        projectId,
        id: line.id,
        no,
        label: line.itemName,
        kind: lineKindOf(line.lineKind),
        cancelled: line.lineStatus === "cancelled",
        quoteAmountKrw: line.quoteAmountKrw,
        executionAmountKrw: line.executionAmountKrw,
        sourceExpenseId: line.sourceExpenseId,
      });
    }

    const projectExpenses = expensesOf.get(projectId) ?? [];
    const projectCards = cardsOf.get(projectId) ?? [];
    const docLineIds = [...projectExpenses, ...projectCards].map((doc) => doc.quoteLineId);
    // 차수가 없으면 현재 줄도 없다 — 계보 풀이를 건너뛰고 모든 문서를 현재 줄 없음으로 둔다.
    const chains = latestSeq === null ? new Map<string, LineChain>() : lineChains(viewer, projectLineage, docLineIds, latestSeq);
    const currentOf = (lineId: string): string | null => chains.get(lineId)?.currentLineId ?? null;
    for (const doc of projectExpenses) {
      docs.push({
        projectId,
        id: doc.id,
        kind: "expense",
        number: doc.number,
        quoteLineId: doc.quoteLineId,
        currentLineId: currentOf(doc.quoteLineId),
        amountKrw: doc.amountKrw,
        purchaseRequestId: null,
      });
    }
    for (const doc of projectCards) {
      docs.push({
        projectId,
        id: doc.id,
        kind: "card",
        number: doc.number,
        quoteLineId: doc.quoteLineId,
        currentLineId: currentOf(doc.quoteLineId),
        amountKrw: doc.amountKrw,
        purchaseRequestId: doc.purchaseRequestId,
      });
    }
  }
  return { projects: facts, lines, docs };
}

/** 손익 문서 보임 판정(domain/pnl/access.ts pnlDocVisibility)의 재료 — 지출결의 id 묶음의 기안자 · 번호. 삭제된 문서는 없다(보이지 않음). */
export async function listPnlExpenseRefs(
  viewer: Viewer,
  expenseIds: readonly string[],
  tx: DbOrTx = db,
): Promise<{ id: string; drafterId: string; number: string | null }[]> {
  void viewer;
  const ids = assertChunk(expenseIds);
  if (ids.length === 0) return [];
  return tx
    .select({ id: expenses.id, drafterId: expenses.drafterId, number: expenses.number })
    .from(expenses)
    .where(and(inArray(expenses.id, ids), isNull(expenses.deletedAt)));
}

/** 근거 화면(13-05) 문서 행의 상세 — 거래처(지출결의) · 가맹점(카드 사용) 이름, 지출결의 선결제 · 문서 증빙 종류(확인 낱말 · 05 파일 보임 재료). */
export type PnlDocDetail = { id: string; kind: "expense" | "card"; vendorName: string | null; prepaid: boolean; evidenceType: string | null; purchaseRequestId: string | null };

// 13-05 — 보임 판정(pnlDocVisibility)을 지난 문서 id 묶음만 받는다(호출자 domain/pnl/evidence.ts). 질의 둘(종류마다 하나), 범위는 걸지 않는다.
export async function listPnlDocDetails(
  viewer: Viewer,
  input: { expenseIds: readonly string[]; cardIds: readonly string[] },
  tx: DbOrTx = db,
): Promise<PnlDocDetail[]> {
  void viewer;
  const expenseIds = assertChunk(input.expenseIds);
  const cardIds = assertChunk(input.cardIds);
  const expenseRows =
    expenseIds.length === 0
      ? []
      : await tx
          .select({ id: expenses.id, vendorName: vendors.name, prepaid: expenses.prepaid, evidenceType: expenses.evidenceType })
          .from(expenses)
          .leftJoin(vendors, eq(vendors.id, expenses.vendorId))
          .where(and(inArray(expenses.id, expenseIds), isNull(expenses.deletedAt)));
  const cardRows =
    cardIds.length === 0
      ? []
      : await tx
          .select({ id: corpCardUsages.id, vendorName: vendors.name, purchaseRequestId: corpCardUsages.purchaseRequestId })
          .from(corpCardUsages)
          .leftJoin(vendors, eq(vendors.id, corpCardUsages.merchantVendorId))
          .where(inArray(corpCardUsages.id, cardIds));
  return [
    ...expenseRows.map((row) => ({ id: row.id, kind: "expense" as const, vendorName: row.vendorName, prepaid: row.prepaid, evidenceType: row.evidenceType, purchaseRequestId: null })),
    ...cardRows.map((row) => ({ id: row.id, kind: "card" as const, vendorName: row.vendorName, prepaid: false, evidenceType: null, purchaseRequestId: row.purchaseRequestId })),
  ];
}
