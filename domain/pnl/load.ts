import type { Viewer } from "@/domain/viewer";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { ownersWithEvidence } from "@/domain/evidence/has-evidence";
import { visible } from "@/domain/permissions/visible";
import { projectRowScope } from "@/domain/projects/visibility";
import { settleForProjectList } from "@/domain/projects";
import {
  bucketTotal,
  firstListParam,
  isTeamIdShape,
  isUserFiltered,
  listColumnStep,
  listEmptyKind,
  normalizeListParams,
  parseListPeriod,
  resolveListPage,
  resolveListRange,
  type ListColumnStep,
  type ListEmptyKind,
  type ListParam,
  type ListPeriodErrors,
  type NormalizedListParams,
} from "@/domain/projects/list-view";
import { getSettingValue } from "@/domain/settings/registry";
import { PROJECT_PROFIT_RATE_THRESHOLD } from "@/domain/settings/keys";
import { accumulatePnlTotals, computeProjectPnl, emptyPnlTotals, profitRatePctOf, type PnlResult } from "@/domain/pnl/cost";
import {
  pnlAccess,
  pnlDocVisibility,
  toPnlListRowDto,
  toPnlSummaryDto,
  type PnlAccess,
  type PnlChangeSinceFrozenDto,
  type PnlDocRef,
  type PnlListRowDto,
  type PnlSummaryDto,
  type PnlTotalsDto,
} from "@/domain/pnl/access";
import { kstDateOf, kstYear } from "@/lib/kst-date";
import type { DbOrTx } from "@/repositories/document-counters";
import {
  aggregateProjects,
  findProjectInScope,
  listFilteredProjectIds,
  listProjectsPage,
  type ProjectListFilter,
  type ProjectListRow,
  type ProjectSort,
} from "@/repositories/projects";
import { listTeams } from "@/repositories/teams";
import { chunked } from "@/lib/chunked";
import { PNL_READ_CHUNK, readPnlBatch, type PnlBatch } from "@/repositories/pnl-reads";
import { findSettlementRoundsByProjects, listLatestPnlSnapshotsByProjects } from "@/repositories/pnl-snapshots";
import { frozenResultOf, parseSnapshotTrace, type PnlSnapshotTrace } from "@/domain/pnl/trace";

// 13-01(PL-01 · PL-02 · PL-03) — 손익 로더. 목록 · 상세 · 근거 화면 · 스냅샷이 resolvePnl 하나로 재료를 읽고 computeProjectPnl 하나로 센다.
// resolvePnl은 viewer와 무관하다(범위를 걸지 않는다 — 호출자가 pnlAccess · 행 범위 판정 뒤에만 부른다, RESEARCH Pitfall 1).

export { PNL_READ_CHUNK };

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 정산 승인 스냅샷(13-10 PL-04). result = 저장 칸 그대로(수익률만 profitRatePctOf), trace = 가드를 지난 트레이스(모양이 틀리면 null —
 * 숫자는 칸 그대로 보이고 근거 화면만 오류 상태), orphanDocs = 트레이스의 줄 없는 문서(보임 판정 재료).
 */
export type FrozenPnl = { takenAt: Date; round: number; result: PnlResult; trace: PnlSnapshotTrace | null; orphanDocs: PnlDocRef[] };

/** result = 지금(라이브) 계산, frozen = 완료 ∧ 정산 인스턴스 approved ∧ 최신 스냅샷 차수 = 인스턴스 차수일 때만. orphanDocs = 라이브 줄 없는 문서(id · 종류). */
export type ResolvedPnl = { result: PnlResult; frozen: FrozenPnl | null; orphanDocs: PnlDocRef[] };

// 정산 결재 종류 이름 — domain/settlements SETTLEMENT_DOCUMENT_KIND와 같은 값(그 모듈이 손익 스냅샷을 부르므로 import하면 순환이 된다). 스냅샷 쓰기도 이것을 쓴다.
export const SETTLEMENT_KIND = "settlement";

function groupByProject<Row extends { projectId: string }>(rows: readonly Row[]): Map<string, Row[]> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const list = grouped.get(row.projectId);
    if (list) list.push(row);
    else grouped.set(row.projectId, [row]);
  }
  return grouped;
}

// 증빙 유무 — 문서 id 묶음도 PNL_READ_CHUNK씩 나눠 읽는다(한 프로젝트 조각 안의 문서 수는 상한이 없다, /plan-ceo-review R2-5).
async function ownersWithEvidenceChunked(ownerKind: string, ownerIds: readonly string[], tx?: DbOrTx): Promise<Set<string>> {
  const found = new Set<string>();
  for (const chunk of chunked([...new Set(ownerIds)], PNL_READ_CHUNK)) {
    for (const id of await ownersWithEvidence(SYSTEM_VIEWER, { ownerKind, ownerIds: chunk }, tx)) found.add(id);
  }
  return found;
}

async function resolveChunk(projectIds: readonly string[], tx?: DbOrTx): Promise<Map<string, ResolvedPnl & { status: string }>> {
  const batch: PnlBatch = await readPnlBatch(SYSTEM_VIEWER, projectIds, tx);
  const expenseIds = [
    ...batch.docs.flatMap((doc) => (doc.kind === "expense" ? [doc.id] : [])),
    ...batch.lines.flatMap((line) => (line.sourceExpenseId ? [line.sourceExpenseId] : [])),
  ];
  const cardIds = batch.docs.flatMap((doc) => (doc.kind === "card" ? [doc.id] : []));
  const requestIds = batch.docs.flatMap((doc) => (doc.kind === "card" && doc.purchaseRequestId ? [doc.purchaseRequestId] : []));
  const expenseEvidence = await ownersWithEvidenceChunked("expense", expenseIds, tx);
  const cardEvidence = await ownersWithEvidenceChunked("corp_card_usage", cardIds, tx);
  // 구매 요청에서 생긴 카드 사용은 원 구매 요청에 붙은 증빙도 그 카드 사용의 증빙이다 — 카드 목록과 같은 판정(결정 P14).
  const requestEvidence = await ownersWithEvidenceChunked("purchase_request", requestIds, tx);

  const linesOf = groupByProject(batch.lines);
  const docsOf = groupByProject(batch.docs);
  const resolved = new Map<string, ResolvedPnl & { status: string }>();
  for (const facts of batch.projects) {
    const result = computeProjectPnl({
      project: {
        status: facts.status,
        issuedCount: facts.issuedCount,
        issuedSumKrw: facts.issuedSumKrw,
        hasCurrentRevision: facts.latestSeq !== null,
      },
      lines: (linesOf.get(facts.projectId) ?? []).map((line) => ({
          id: line.id,
          no: line.no,
          label: line.label,
          kind: line.kind,
          cancelled: line.cancelled,
          quoteAmountKrw: line.quoteAmountKrw,
          executionAmountKrw: line.executionAmountKrw,
          sourceExpense: line.sourceExpenseId ? { hasEvidence: expenseEvidence.has(line.sourceExpenseId) } : null,
        })),
      docs: (docsOf.get(facts.projectId) ?? []).map((doc) => ({
          id: doc.id,
          kind: doc.kind,
          number: doc.number,
          currentLineId: doc.currentLineId,
          amountKrw: doc.amountKrw,
          hasEvidence:
            doc.kind === "expense"
              ? expenseEvidence.has(doc.id)
              : cardEvidence.has(doc.id) || (doc.purchaseRequestId !== null && requestEvidence.has(doc.purchaseRequestId)),
        })),
    });
    const orphanIds = new Set(result.orphanDocs.flatMap((doc) => (doc.docId ? [doc.docId] : [])));
    const orphanDocs = (docsOf.get(facts.projectId) ?? [])
      .filter((doc) => orphanIds.has(doc.id))
      .map((doc) => ({ id: doc.id, kind: doc.kind }));
    resolved.set(facts.projectId, { result, frozen: null, orphanDocs, status: facts.status });
  }
  return resolved;
}

function docRefsOfTrace(trace: PnlSnapshotTrace | null): PnlDocRef[] {
  return (trace?.orphanDocs ?? []).flatMap((doc) => (doc.docId && doc.kind !== "line" ? [{ id: doc.docId, kind: doc.kind }] : []));
}

// 고정 판정(RESEARCH Pitfall 6) — 완료 ∧ 정산 인스턴스 approved ∧ 최신 스냅샷 차수 = 인스턴스 차수. 되돌린 뒤(초안 · 결재 중)와 재승인 전 낡은 행은 고정이 아니다.
// 질의 둘(인스턴스 차수 · 최신 스냅샷) — 프로젝트 수와 무관하다.
async function frozenOf(chunk: readonly string[], live: ReadonlyMap<string, ResolvedPnl & { status: string }>, tx?: DbOrTx): Promise<Map<string, FrozenPnl>> {
  const rounds = await findSettlementRoundsByProjects(SYSTEM_VIEWER, { projectIds: chunk, documentKind: SETTLEMENT_KIND }, tx);
  const latest = await listLatestPnlSnapshotsByProjects(SYSTEM_VIEWER, chunk, tx);
  const frozen = new Map<string, FrozenPnl>();
  for (const [projectId, row] of latest) {
    const instance = rounds.get(projectId);
    if (live.get(projectId)?.status !== "completed" || instance?.status !== "approved" || instance.round !== row.round) continue;
    const trace = parseSnapshotTrace(row.trace);
    frozen.set(projectId, { takenAt: row.takenAt, round: row.round, result: frozenResultOf(row, trace), trace, orphanDocs: docRefsOfTrace(trace) });
  }
  return frozen;
}

/**
 * viewer 무관 배치 — 범위를 걸지 않는다(호출자가 건 뒤 부른다). id가 PNL_READ_CHUNK보다 많으면 그 크기로 잘라 차례로 읽는다.
 * 없는 프로젝트 id는 결과 맵에 없다. frozen은 고정 판정을 지난 프로젝트만 채운다(13-10) — 상세 · 목록 · 인쇄 · 근거 화면이 함께 쓴다.
 */
export async function resolvePnl(projectIds: readonly string[], tx?: DbOrTx): Promise<Map<string, ResolvedPnl>> {
  const resolved = new Map<string, ResolvedPnl>();
  for (const chunk of chunked([...new Set(projectIds)], PNL_READ_CHUNK)) {
    const live = await resolveChunk(chunk, tx);
    const frozen = await frozenOf(chunk, live, tx);
    for (const [id, { result, orphanDocs }] of live) resolved.set(id, { result, frozen: frozen.get(id) ?? null, orphanDocs });
  }
  return resolved;
}

/** 라이브 전용 입구 — 고정 갈래를 읽지 않는다. 스냅샷 쓰기(domain/pnl/snapshot.ts)가 옛 차수 값을 베끼지 않게 이것만 부른다. */
export async function resolvePnlLive(projectIds: readonly string[], tx?: DbOrTx): Promise<Map<string, ResolvedPnl>> {
  const resolved = new Map<string, ResolvedPnl>();
  for (const chunk of chunked([...new Set(projectIds)], PNL_READ_CHUNK)) {
    for (const [id, { result, orphanDocs }] of await resolveChunk(chunk, tx)) resolved.set(id, { result, frozen: null, orphanDocs });
  }
  return resolved;
}

// 줄 없는 문서 금액 — 근거 보기(C)이고 줄 없는 문서를 모두 볼 수 있을 때만(결정 R8 · P15). 하나라도 못 보면 undefined(키 없음 · 건수만).
// 고정 프로젝트는 고정 결과 · 트레이스의 줄 없는 문서로 같은 규칙을 본다.
async function visibleOrphanAmount(viewer: Viewer, access: PnlAccess, shown: { result: PnlResult; orphanDocs: PnlDocRef[] }): Promise<number | undefined> {
  if (!access.evidence || shown.orphanDocs.length === 0) return undefined;
  const amount = shown.result.uncomputable.find((entry) => entry.code === "ORPHAN_DOC")?.amountKrw;
  if (amount === null || amount === undefined) return undefined;
  const seen = await pnlDocVisibility(viewer, shown.orphanDocs);
  return shown.orphanDocs.every((doc) => seen.has(doc.id)) ? amount : undefined;
}

/**
 * 고정 뒤 변경(결정 R10 · P8) — 굳기 세 금액 · 매출 기준 · 기준 종류 중 하나라도 지금 값과 다르면 차 있다. 금액 키(지금 확정 비용)는 확정 비용이
 * 다를 때만 싣는다 — B 투영(금액 키 없음)은 toPnlSummaryDto가 한다. 고정이 아니거나 같으면 null.
 */
export function changedSinceFrozenOf(resolved: ResolvedPnl): PnlChangeSinceFrozenDto | null {
  const frozen = resolved.frozen?.result;
  if (!frozen) return null;
  const live = resolved.result;
  const tiers = (result: PnlResult) => [result.costByTier?.proven ?? null, result.costByTier?.approved ?? null, result.costByTier?.estimated ?? null];
  const before = [frozen.basisKind, frozen.basisKrw, ...tiers(frozen)];
  const now = [live.basisKind, live.basisKrw, ...tiers(live)];
  if (before.every((value, index) => value === now[index])) return null;
  return live.confirmedCostKrw !== frozen.confirmedCostKrw && live.confirmedCostKrw !== null ? { confirmedCostKrw: live.confirmedCostKrw } : {};
}

/** 고정 표지 — 정산 승인 날짜(KST). */
export function frozenMarkOf(frozen: FrozenPnl | null): { approvedOn: string } | null {
  return frozen ? { approvedOn: kstDateOf(frozen.takenAt) } : null;
}

/**
 * 상세 손익 입구. 순서: UUID 모양 → 손익 보기(B) → 행 범위 안 → 보관 문턱(상세 findProject와 같음, 결정 P13) → 계산 → DTO.
 * 못 보거나 없거나 범위 밖이면 null. 자동 정산은 다시 부르지 않는다(상세 화면이 findProject로 이미 돌렸다).
 */
export async function loadProjectPnl(viewer: Viewer, projectId: string): Promise<PnlSummaryDto | null> {
  if (!UUID_SHAPE.test(projectId)) return null;
  const access = await pnlAccess(viewer);
  if (!access.view) return null;
  const scope = await projectRowScope(viewer);
  if (scope.rows === "none") return null;
  const row = await findProjectInScope(viewer, scope, projectId);
  if (!row) return null;
  if (row.archivedAt !== null && !scope.includeArchived) return null;
  const resolved = (await resolvePnl([projectId])).get(projectId);
  if (!resolved) return null;
  const shown = resolved.frozen ?? resolved;
  const orphanAmountKrw = await visibleOrphanAmount(viewer, access, shown);
  return toPnlSummaryDto(shown.result, access, {
    notFrozen: row.status === "completed" && resolved.frozen === null,
    frozen: frozenMarkOf(resolved.frozen),
    changedSinceFrozen: changedSinceFrozenOf(resolved),
    ...(orphanAmountKrw !== undefined ? { orphanAmountKrw } : {}),
  });
}

export type PnlListParams = { status?: ListParam; teamId?: ListParam; year?: ListParam; q?: ListParam; from?: ListParam; to?: ListParam; page?: ListParam };

export type PnlListView = {
  rows: PnlListRowDto[];
  totals: PnlTotalsDto;
  params: Omit<NormalizedListParams, "page" | "custom">;
  page: number;
  pageCount: number;
  totalCount: number;
  thresholdPercent: number;
  columnStep: ListColumnStep;
  emptyKind: ListEmptyKind | null;
  hasFilter: boolean;
  periodErrors: ListPeriodErrors;
  /** 상태 · 팀 · 검색 거르개를 쓸 수 있는가(project.value) — 못 보면 서버가 그 셋을 버리고 화면은 칸을 숨긴다(cso F-1). */
  projectFilters: boolean;
};

export type PnlListDeps = {
  /** 자동 정산 입구 — /projects 목록과 같은 함수 · 같은 주입 모양(결정 P2). */
  settle: (viewer: Viewer) => Promise<void>;
  /** 합계 나눠 읽기 크기 — 시험만 바꾼다(기본 PNL_READ_CHUNK, 결정 P11). */
  chunkSize: number;
  /** 기본 연도(올해 KST)를 정하는 시계 — /projects 목록(loadProjectList deps.now)과 같은 입구. */
  now: () => Date;
};

// /projects 목록 기본 정렬과 같다(정렬 파라미터는 받지 않는다 — 결정 Q6).
const DEFAULT_SORT: ProjectSort = { key: "endDate", direction: "asc" };

type PageProject = Pick<ProjectListRow, "id" | "number" | "name" | "status" | "clientName" | "pmUserName">;

/**
 * /pnl 목록 입구. 순서: 손익 보기(B) → 자동 정산(/projects와 같은 입구) → /projects와 같은 파라미터 정규화 · 기간 · 범위 →
 * 필터 전체 id(listFilteredProjectIds) → 쪽 행(listProjectsPage 기본 정렬) → 합계는 전체 id를 조각마다 resolvePnl · accumulatePnlTotals로 쌓고
 * 조각 결과는 쪽 행 것만 남긴다(메모리는 한 조각 몫). 행 DTO는 toPnlListRowDto(project.value 투영) — 줄 없는 문서 금액은 싣지 않는다.
 */
export async function loadPnlList(viewer: Viewer, rawParams: PnlListParams, deps?: Partial<PnlListDeps>): Promise<PnlListView | null> {
  const access = await pnlAccess(viewer);
  if (!access.view) return null;
  await (deps?.settle ?? settleForProjectList)(viewer);

  // cso F-1 — project.value를 못 보는 계급(G · G+C)은 이름 · 상태 · 팀 거르개로 익명 행을 특정할 수 있다 — 그 셋을 버린다(기간 · 쪽은 그대로).
  const projectFilters = await visible(viewer, "project.value");
  const usableParams: PnlListParams = projectFilters ? rawParams : { year: rawParams.year, from: rawParams.from, to: rawParams.to, page: rawParams.page };
  const thisYear = kstYear((deps?.now ?? (() => new Date()))());
  const teamIds = isTeamIdShape(firstListParam(usableParams.teamId))
    ? (await listTeams(viewer, { scope: { rows: "all", includeArchived: false } })).map((team) => team.id)
    : [];
  const params = normalizeListParams(usableParams, { teamIds, thisYear });
  const { period, errors: periodErrors } = parseListPeriod(params.from, params.to);
  const range = resolveListRange({ year: params.year, ...(period ? { period } : {}) });
  const filter: ProjectListFilter = {
    status: params.status,
    teamId: params.teamId,
    search: params.q,
    ...(range ? { range: { start: range.start, end: range.end } } : {}),
  };

  const scope = await projectRowScope(viewer);
  const ids = await listFilteredProjectIds(viewer, { scope, filter });
  const paging = resolveListPage([{ count: ids.length }], params.page);
  const pageRows: PageProject[] =
    paging.total > 0 ? await listProjectsPage(viewer, { scope, filter, sort: DEFAULT_SORT, offset: paging.offset, limit: paging.limit }) : [];
  // 빈 갈래 판정(none)에만 쓰는 필터 없는 건수 — 0건일 때만 /projects와 같은 집계로 한 번 더 센다.
  const visibleCount = paging.total > 0 ? 0 : bucketTotal(await aggregateProjects(viewer, { scope, filter: {} }));

  const pageIds = new Set(pageRows.map((row) => row.id));
  const pageResults = new Map<string, { result: PnlResult; frozen: FrozenPnl | null }>();
  let totals = emptyPnlTotals();
  for (const chunk of chunked(ids, deps?.chunkSize ?? PNL_READ_CHUNK)) {
    const resolved = await resolvePnl(chunk);
    // 합계는 행에 보이는 값과 같은 값을 더한다 — 고정 프로젝트는 고정 값(Codex r3 참고).
    totals = accumulatePnlTotals(totals, [...resolved.values()].map((value) => (value.frozen ?? value).result));
    for (const [id, value] of resolved) if (pageIds.has(id)) pageResults.set(id, { result: (value.frozen ?? value).result, frozen: value.frozen });
  }

  const rows = await toPnlListRowDto(
    viewer,
    pageRows.flatMap((project) => {
      const shown = pageResults.get(project.id);
      return shown ? [{ project, result: shown.result, frozen: frozenMarkOf(shown.frozen) }] : [];
    }),
  );
  const hasFilter = isUserFiltered(params, thisYear);
  return {
    rows,
    totals: { ...totals, profitRatePct: profitRatePctOf(totals.profitKrw, totals.basisKrw) },
    params: { status: params.status, teamId: params.teamId, year: params.year, q: params.q, from: params.from, to: params.to },
    page: paging.page,
    pageCount: paging.pageCount,
    totalCount: paging.total,
    thresholdPercent: await getSettingValue(PROJECT_PROFIT_RATE_THRESHOLD),
    columnStep: listColumnStep(
      rows.flatMap((row) => [row.quoteKrw, row.basisKrw, row.expectedCostKrw, row.confirmedCostKrw, row.profitKrw].map((value) => ({ profitKrw: value ?? undefined }))),
    ),
    emptyKind: listEmptyKind({ total: paging.total, userFiltered: hasFilter, visibleCount }),
    hasFilter,
    periodErrors,
    projectFilters,
  };
}
