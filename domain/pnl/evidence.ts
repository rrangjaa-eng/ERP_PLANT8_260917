import type { Viewer } from "@/domain/viewer";
import { registerDto } from "@/domain/permissions/dto-registry";
import { projectMany, type DtoSpec } from "@/domain/permissions/project";
import { findProject, type ProjectDto } from "@/domain/projects";
import { projectResponsibles } from "@/domain/projects/responsibles";
import { projectRowScope } from "@/domain/projects/visibility";
import { getSettingValue } from "@/domain/settings/registry";
import { PROJECT_PROFIT_RATE_THRESHOLD } from "@/domain/settings/keys";
import { diffKrw, sumKrw } from "@/domain/money";
import type { PnlDocTrace, PnlLineTrace, PnlResult, PnlTier } from "@/domain/pnl/cost";
import { pnlAccess, pnlDocVisibility, toPnlSummaryDto, type PnlDocRef, type PnlSummaryDto } from "@/domain/pnl/access";
import { changedSinceFrozenOf, frozenMarkOf, PNL_READ_CHUNK, resolvePnl, type ResolvedPnl } from "@/domain/pnl/load";
import { chunked } from "@/lib/chunked";
import type { PnlSnapshotDoc } from "@/domain/pnl/trace";
import { clampPage, LIST_PAGE_SIZE, pageCountFrom } from "@/lib/paging";
import { fileVisibilityFor } from "@/domain/evidence/private-files";
import { listFrozenEvidenceByOwners, listLinkedEvidenceByOwners, type EvidenceLinkedSupplyItemDto, type LinkedSupplyEvidence } from "@/domain/evidence-records/linked";
import { resolveEvidenceStatus, type EvidenceStatus } from "@/domain/evidence-reviews";
import { listReviewStatusByExpenses } from "@/repositories/expense-evidence-reviews";
import { listAliveByOwners } from "@/repositories/files";
import { listPnlDocDetails, type PnlDocDetail } from "@/repositories/pnl-reads";
import { findProjectInScope } from "@/repositories/projects";

// 13-05(PL-03 · PL-06) — 근거 화면 `/pnl/{id}`. 견적 줄(그룹) → 문서(지출결의 · 카드 사용) → 증빙(하위 행)을 13-01 트레이스 그대로 내려간다.
// 문턱 = UUID → 근거 보기(pnlAccess.evidence) → findProject(행 범위 · 자동 정산 · 보관). 근거 보기가 아니면 findProject를 부르지 않는다(쓰기 없음).
// 문서 보임은 pnlDocVisibility 하나(결정 P15), 문서 행 굳기는 트레이스 행 값만 옮긴다(이 파일은 굳기를 고르지 않는다 — 결정 R6).
// 숨긴 문서는 건수만, 숨긴 문서가 있는 줄은 줄 비용 · 남은 실행가 키가 없다(역산 방지 — 결정 Q9 · R4), 계산 불가 그룹 합계는 모두 보일 때만(결정 R8).

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PNL_EVIDENCE_ITEMS = ["quote.amount", "revenue.issued_amount", "pnl.amount"] as const;

export const PNL_TIERS: readonly PnlTier[] = ["proven", "approved", "estimated"];

/** 근거 화면 문서 행 — 문서(지출결의 · 카드 사용) 또는 문서 없는 줄의 `견적 실행가` 행(kind line). 식별 네 칸은 종류별 `*.value`가 보일 때만 키가 있다. */
export type PnlEvidenceDocRowDto = {
  kind: "expense" | "card" | "line";
  amountKrw: number | null;
  tier: PnlTier;
  /** 보는 사람 거름을 지난 붙은 증빙(금액 = 공급가액). 카드 사용은 자기 증빙 + 범위 안 원 구매 요청 증빙(결정 P14). */
  evidence: Partial<EvidenceLinkedSupplyItemDto>[];
  /** 숨긴 증빙(연결 · 05 파일) 있음 표시 — 건수가 아니다(0 · 1). */
  hiddenEvidence: 0 | 1;
  /** 13-10 고정 갈래만 싣는다(당시 증빙 기록이 지금 없음) — 라이브에서는 키가 없다. */
  missingEvidence?: 1;
  /** 보는 사람이 볼 수 있는 05 증빙 파일 수. */
  evidenceFileCount: number;
  docId?: string | null;
  number?: string | null;
  href?: string | null;
  vendorName?: string | null;
  /** 지출결의 행 · 증빙(연결 또는 05 파일 — 거름 전)이 있을 때만 · all-of expense.value + evidence.value. */
  evidenceStatus?: EvidenceStatus;
};

/** 근거 화면 그룹(견적 줄). 줄 id · 이름 · 취소는 project.value(견적 줄 DTO와 같은 항목) — 숨기면 키가 없다. */
export type PnlEvidenceGroupDto = {
  lineId?: string;
  no: number;
  label?: string;
  cancelled?: boolean;
  /** 숨긴 문서가 하나라도 있으면 null(화면 `—`). */
  costKrw: number | null;
  /** 문서 합 < 실행가이고 숨긴 문서가 없을 때만 키가 있다(결정 R4). */
  remainingExecutionKrw?: number;
  rows: Partial<PnlEvidenceDocRowDto>[];
  hiddenDocCount: number;
};

export type PnlEvidenceOrphanGroup = { rows: Partial<PnlEvidenceDocRowDto>[]; hiddenDocCount: number; amountKrw?: number };

export type PnlEvidenceView = {
  project: ProjectDto;
  pmName: string | null;
  summary: PnlSummaryDto;
  thresholdPercent: number;
  tier: PnlTier | null;
  groups: Partial<PnlEvidenceGroupDto>[];
  orphanGroup: PnlEvidenceOrphanGroup | null;
  /** 거르기 전 보이는 행 수(굳기별). */
  tierCounts: Record<PnlTier, number>;
  page: number;
  pageCount: number;
  /** 거른 뒤 보이는 문서 행 수(쪽 나눔 대상). */
  rowCount: number;
  /**
   * 고른 굳기(`tier`)에 이 사람이 못 보는 줄 문서가 있다 — 행 합이 S1 숫자와 다를 수 있다는 표시(13-06 SF-1, 사용자 카드 추천안).
   * 불린 하나만 싣는다 — 숨긴 문서의 굳기별 건수 · 금액은 그 문서의 증빙 · 결재 상태를 드러내므로 싣지 않는다. 전체 보기(tier null)는 false.
   */
  hiddenInTier: boolean;
};

type DocRowSource = PnlEvidenceDocRowDto & { docId: string | null; number: string | null; href: string | null; vendorName: string | null };

const COMMON_ROW_KEYS = ["kind", "tier", "evidence", "hiddenEvidence", "missingEvidence", "evidenceFileCount"] as const;
const IDENTITY_KEYS = ["docId", "number", "href", "vendorName"] as const;

type RowField = DtoSpec<DocRowSource, PnlEvidenceDocRowDto>["fields"][number];

function rowSpec(amountItem: string | readonly string[], identityItem: string | null, extra: readonly RowField[] = []): DtoSpec<DocRowSource, PnlEvidenceDocRowDto> {
  return {
    fields: [
      ...COMMON_ROW_KEYS.map((key) => ({ key, from: key, infoItem: PNL_EVIDENCE_ITEMS })),
      { key: "amountKrw", from: "amountKrw", infoItem: amountItem },
      ...(identityItem ? IDENTITY_KEYS.map((key) => ({ key, from: key, infoItem: identityItem })) : []),
      ...extra,
    ],
  };
}

// 문서 행은 종류별 명세 둘(Codex r2 새 1) — 행이 보이는지(pnlDocVisibility — *.amount)와 식별 칸이 보이는지(*.value)는 따로다.
// 확인 낱말은 지출결의 행에만(확인 기록 표는 지출결의 것 — Codex r2 #3).
const EXPENSE_ROW_SPEC = rowSpec("expense.amount", "expense.value", [{ key: "evidenceStatus", from: "evidenceStatus", infoItem: ["expense.value", "evidence.value"] }]);
const CARD_ROW_SPEC = rowSpec("card_usage.amount", "card_usage.value");
// 문서 없는 줄의 `견적 실행가` 행 — 금액은 견적 줄 실행가라 근거 보기 항목 그대로.
const LINE_ROW_SPEC = rowSpec(PNL_EVIDENCE_ITEMS, null);

const registryFields = (spec: DtoSpec<DocRowSource, PnlEvidenceDocRowDto>) => spec.fields.map((field) => ({ key: field.key, infoItem: field.infoItem }));
registerDto({ name: "PnlEvidenceExpenseRowDto", fields: registryFields(EXPENSE_ROW_SPEC) });
registerDto({ name: "PnlEvidenceCardRowDto", fields: registryFields(CARD_ROW_SPEC) });
registerDto({ name: "PnlEvidenceDocRowDto", fields: registryFields(LINE_ROW_SPEC) });

type GroupSource = Omit<PnlEvidenceGroupDto, "lineId" | "label" | "cancelled"> & { lineId: string; label: string; cancelled: boolean };

const GROUP_SPEC: DtoSpec<GroupSource, PnlEvidenceGroupDto> = {
  fields: [
    ...(["lineId", "label", "cancelled"] as const).map((key) => ({ key, from: key, infoItem: "project.value" })),
    ...(["no", "costKrw", "remainingExecutionKrw", "rows", "hiddenDocCount"] as const).map((key) => ({ key, from: key, infoItem: PNL_EVIDENCE_ITEMS })),
  ],
};

registerDto({ name: "PnlEvidenceGroupDto", fields: GROUP_SPEC.fields.map((field) => ({ key: field.key, infoItem: field.infoItem })) });

/**
 * 근거 화면 문턱. 순서: UUID 모양 → 근거 보기(C) → findProject(행 범위 · 자동 정산 · 보관 — 상세와 같은 문턱, 결정 P2 · P13).
 * 근거 보기가 아니면 findProject를 부르지 않는다 — A · B 요청은 자동 정산 쓰기를 일으키지 않는다(T-13-51).
 */
export async function pnlEvidenceGate(viewer: Viewer, projectId: string): Promise<ProjectDto | null> {
  if (!UUID_SHAPE.test(projectId)) return null;
  if (!(await pnlAccess(viewer)).evidence) return null;
  return findProject(viewer, projectId);
}

function tierOf(raw: string | undefined): PnlTier | null {
  return PNL_TIERS.find((tier) => tier === raw) ?? null;
}

function docRefsOf(traces: readonly PnlDocTrace[]): PnlDocRef[] {
  return traces.flatMap((trace) => (trace.docId !== null && trace.kind !== "line" ? [{ id: trace.docId, kind: trace.kind }] : []));
}

type RowBuild = { trace: PnlDocTrace; detail: PnlDocDetail | undefined };

type DocEvidence = { items: Partial<EvidenceLinkedSupplyItemDto>[]; hidden: 0 | 1; fileCount: number; status?: EvidenceStatus; missing?: 1 };

type FrozenDocs = ReadonlyMap<string, PnlSnapshotDoc>;
type OwnerKind = "expense" | "corp_card_usage" | "purchase_request";
type SupplyEvidence = LinkedSupplyEvidence & { missing?: 0 | 1 };

// 고정(13-10 결정 U5 · R2-1): 주인 종류마다 그 주인 몫 당시 기록 id로 한 번(주인이 PNL_READ_CHUNK보다 많으면 잘라 차례로, /plan-ceo-review R3-3).
// 라이브: 13-05 지금 붙임 읽기 그대로.
async function supplyEvidence(viewer: Viewer, kind: OwnerKind, ids: readonly string[], recordIdsOf: ((id: string) => readonly string[]) | null): Promise<Record<string, SupplyEvidence>> {
  if (!recordIdsOf) return listLinkedEvidenceByOwners(viewer, { kind, ids });
  const out: Record<string, SupplyEvidence> = {};
  for (const chunk of chunked(ids, PNL_READ_CHUNK)) {
    Object.assign(out, await listFrozenEvidenceByOwners(viewer, { kind, recordIdsByOwner: Object.fromEntries(chunk.map((id) => [id, recordIdsOf(id)])) }));
  }
  return out;
}

const NO_EVIDENCE: DocEvidence = { items: [], hidden: 0, fileCount: 0 };
const NO_LINKS: LinkedSupplyEvidence = { items: [], hidden: 0 };

const uniqueIds = (ids: readonly (string | null | undefined)[]): string[] => [...new Set(ids.flatMap((id) => (id ? [id] : [])))];

/**
 * 그리는 문서 행의 증빙 — 종류마다 한 번씩 읽는다(문서마다 따로 읽지 않는다). 숨김은 있음 표시 0 · 1(연결 ∨ 05 파일 — 더하지 않는다, Codex r2 새 2 · r3 #1),
 * 05 파일은 보이는 것만 센다(지출결의는 문서 증빙 종류 값마다 fileVisibilityFor 한 번 — 결재 시트 선례). 확인 낱말의 「증빙 있음」은 거름 전 존재.
 */
async function docEvidence(viewer: Viewer, builds: readonly RowBuild[], frozen: FrozenDocs | null): Promise<Map<string, DocEvidence>> {
  const expenseBuilds = builds.filter((build) => build.trace.kind === "expense" && build.trace.docId);
  const cardBuilds = builds.filter((build) => build.trace.kind === "card" && build.trace.docId);
  const expenseIds = uniqueIds(expenseBuilds.map((build) => build.trace.docId));
  const cardIds = uniqueIds(cardBuilds.map((build) => build.trace.docId));
  // 고정이면 원 구매 요청은 트레이스 항목의 purchaseRequestId, 그 몫 id는 requestEvidenceRecordIds(카드 자기 몫과 섞지 않는다 — R2-1).
  const requestOf = (build: RowBuild): string | null | undefined => (frozen ? frozen.get(build.trace.docId ?? "")?.purchaseRequestId : build.detail?.purchaseRequestId);
  const requestIds = uniqueIds(cardBuilds.map(requestOf));
  const requestRecords = new Map(
    frozen ? [...frozen.values()].flatMap((doc) => (doc.purchaseRequestId ? [[doc.purchaseRequestId, doc.requestEvidenceRecordIds ?? []] as const] : [])) : [],
  );
  const ownRecords = frozen ? (id: string) => frozen.get(id)?.evidenceRecordIds ?? [] : null;
  const [expenseLinks, cardLinks, requestLinks, expenseFiles, cardFiles, reviews] = await Promise.all([
    supplyEvidence(viewer, "expense", expenseIds, ownRecords),
    supplyEvidence(viewer, "corp_card_usage", cardIds, ownRecords),
    supplyEvidence(viewer, "purchase_request", requestIds, frozen ? (id) => requestRecords.get(id) ?? [] : null),
    listAliveByOwners(viewer, { ownerKind: "expense", ownerIds: expenseIds }),
    listAliveByOwners(viewer, { ownerKind: "corp_card_usage", ownerIds: cardIds }),
    listReviewStatusByExpenses(viewer, expenseIds),
  ]);
  const evidenceTypes = [...new Set(expenseBuilds.map((build) => build.detail?.evidenceType ?? null))];
  const visibilities = new Map(
    await Promise.all(evidenceTypes.map(async (evidenceType) => [evidenceType, await fileVisibilityFor(viewer, { ownerKind: "expense", evidenceType })] as const)),
  );

  const result = new Map<string, DocEvidence>();
  for (const { trace, detail } of expenseBuilds) {
    const id = trace.docId ?? "";
    const links: SupplyEvidence = expenseLinks[id] ?? NO_LINKS;
    const ownFiles = expenseFiles.filter((file) => file.ownerId === id);
    const visibility = visibilities.get(detail?.evidenceType ?? null);
    const visibleFiles = visibility ? ownFiles.filter((file) => visibility.visible(file)) : ownFiles;
    const hasEvidence = links.items.length > 0 || links.hidden === 1 || ownFiles.length > 0;
    const review = reviews.get(id);
    result.set(id, {
      items: links.items,
      hidden: links.hidden === 1 || visibleFiles.length < ownFiles.length ? 1 : 0,
      fileCount: visibleFiles.length,
      ...(hasEvidence ? { status: resolveEvidenceStatus({ hasEvidence, prepaid: detail?.prepaid ?? false, review: review ? { status: review } : null }) } : {}),
      ...(links.missing === 1 ? { missing: 1 as const } : {}),
    });
  }
  for (const build of cardBuilds) {
    const id = build.trace.docId ?? "";
    const own: SupplyEvidence = cardLinks[id] ?? NO_LINKS;
    // 범위 밖 구매 요청은 결과에 키가 없다 — 그 증빙은 항목에도 숨김 · 없음 표시에도 들어가지 않는다.
    const requestId = requestOf(build);
    const requested: SupplyEvidence = requestId ? (requestLinks[requestId] ?? NO_LINKS) : NO_LINKS;
    result.set(id, {
      items: [...own.items, ...requested.items],
      hidden: own.hidden === 1 || requested.hidden === 1 ? 1 : 0,
      fileCount: cardFiles.filter((file) => file.ownerId === id).length,
      ...(own.missing === 1 || requested.missing === 1 ? { missing: 1 as const } : {}),
    });
  }
  return result;
}

function rowSource({ trace, detail }: RowBuild, evidence: DocEvidence): DocRowSource {
  return {
    kind: trace.kind,
    amountKrw: trace.amountKrw,
    tier: trace.tier,
    evidence: evidence.items,
    hiddenEvidence: evidence.hidden,
    evidenceFileCount: evidence.fileCount,
    docId: trace.docId,
    number: trace.number,
    href: trace.kind === "expense" && trace.docId ? `/expenses/${trace.docId}` : null,
    vendorName: detail?.vendorName ?? null,
    ...(evidence.status ? { evidenceStatus: evidence.status } : {}),
    ...(evidence.missing ? { missingEvidence: evidence.missing } : {}),
  };
}

async function projectRows(viewer: Viewer, builds: readonly RowBuild[], evidence: ReadonlyMap<string, DocEvidence>): Promise<Partial<PnlEvidenceDocRowDto>[]> {
  const specOf = (kind: PnlDocTrace["kind"]) => (kind === "expense" ? EXPENSE_ROW_SPEC : kind === "card" ? CARD_ROW_SPEC : LINE_ROW_SPEC);
  const out = Array.from({ length: builds.length }, (): Partial<PnlEvidenceDocRowDto> => ({}));
  for (const kind of ["expense", "card", "line"] as const) {
    const indexes = builds.flatMap((build, index) => (build.trace.kind === kind ? [index] : []));
    if (indexes.length === 0) continue;
    const projected = await projectMany(viewer, indexes.map((index) => rowSource(builds[index] as RowBuild, evidence.get((builds[index] as RowBuild).trace.docId ?? "") ?? NO_EVIDENCE)), specOf(kind));
    indexes.forEach((index, at) => (out[index] = projected[at] ?? {}));
  }
  return out;
}

type LineBuild = { line: PnlLineTrace; rows: RowBuild[]; hiddenDocCount: number };

function groupSource({ line, rows, hiddenDocCount }: LineBuild, projectedRows: Partial<PnlEvidenceDocRowDto>[]): GroupSource {
  const docSum = sumKrw(rows.flatMap(({ trace }) => (trace.kind !== "line" && trace.amountKrw !== null ? [trace.amountKrw] : [])));
  const hasDocs = line.docs.some((trace) => trace.kind !== "line");
  const remaining = hiddenDocCount === 0 && hasDocs && docSum < line.executionAmountKrw ? diffKrw(line.executionAmountKrw, docSum) : null;
  return {
    lineId: line.lineId,
    no: line.no,
    label: line.label,
    cancelled: line.cancelled,
    costKrw: hiddenDocCount === 0 ? line.costKrw : null,
    ...(remaining !== null ? { remainingExecutionKrw: remaining } : {}),
    rows: projectedRows,
    hiddenDocCount,
  };
}

/**
 * 고정된 프로젝트(13-10)는 스냅샷 트레이스의 줄 · 줄 실행가 · 문서 금액 · 굳기를 그대로 쓴다(굳기를 다시 정하지 않는다 — 결정 R6). 트레이스에 없는
 * 줄 순번 · 이름 · 문서 번호는 같은 id의 지금 값을 붙인다(지금 없으면 트레이스 순서 · 빈 이름 · 번호 없음). 트레이스가 가드를 못 지나면 던진다(라이브 대체 없음).
 */
function shownResultOf(resolved: ResolvedPnl): PnlResult {
  const frozen = resolved.frozen;
  if (!frozen) return resolved.result;
  if (!frozen.trace) throw new Error("고정 손익 트레이스 모양이 틀림");
  const liveLines = new Map(resolved.result.lines.map((line) => [line.lineId, line]));
  const liveDocs = new Map([...resolved.result.lines.flatMap((line) => line.docs), ...resolved.result.orphanDocs].flatMap((doc) => (doc.docId ? [[doc.docId, doc] as const] : [])));
  const withNumber = (doc: PnlDocTrace): PnlDocTrace => (doc.docId ? { ...doc, number: liveDocs.get(doc.docId)?.number ?? null } : doc);
  return {
    ...frozen.result,
    lines: frozen.result.lines.map((line) => {
      const live = liveLines.get(line.lineId);
      return { ...line, no: live?.no ?? line.no, label: live?.label ?? line.label, docs: line.docs.map(withNumber) };
    }),
    orphanDocs: frozen.result.orphanDocs.map(withNumber),
  };
}

/**
 * 근거 화면 로더. 문턱(pnlEvidenceGate) → resolvePnl 트레이스 → 문서 보임(pnlDocVisibility) → 문서 상세 → 키 투영 DTO.
 * `tier`가 목록 밖이면 전체, `page`는 1..마지막으로 묶는다. deps.chunkSize = 문서 상세 나눠 읽기 크기 — 시험만 바꾼다(기본 PNL_READ_CHUNK). 계산 불가 그룹은 쪽 나눔 밖(모든 쪽에 같이 싣는다)이고 굳기에 들지 않아 `전체`에만 있다.
 */
export async function loadPnlEvidence(
  viewer: Viewer,
  projectId: string,
  opts: { tier?: string; page?: string | number } = {},
  deps?: { chunkSize?: number },
): Promise<PnlEvidenceView | null> {
  const project = await pnlEvidenceGate(viewer, projectId);
  if (!project) return null;
  // `고정 전`은 투영 전 상태로 판정한다 — project.value를 못 보면 ProjectDto에 status 키가 없다(S1 loadProjectPnl과 같은 행 읽기).
  const row = await findProjectInScope(viewer, await projectRowScope(viewer), projectId);
  if (!row) return null;
  const access = await pnlAccess(viewer);
  const resolved = (await resolvePnl([projectId])).get(projectId);
  if (!resolved) return null;
  const result = shownResultOf(resolved);

  const allTraces = [...result.lines.flatMap((line) => line.docs), ...result.orphanDocs];
  const seen = await pnlDocVisibility(viewer, docRefsOf(allTraces));
  const visibleDoc = (trace: PnlDocTrace) => trace.kind === "line" || (trace.docId !== null && seen.has(trace.docId));
  const visibleRefs = docRefsOf(allTraces.filter(visibleDoc));
  // 문서 상세는 종류마다 청크 크기씩 나눠 읽는다 — 보이는 문서가 PNL_READ_CHUNK보다 많아도 리포지토리 상한(RangeError)에 걸리지 않게(/review R1).
  const chunkSize = deps?.chunkSize ?? PNL_READ_CHUNK;
  const details = new Map<string, PnlDocDetail>();
  for (const kind of ["expense", "card"] as const) {
    const ids = [...new Set(visibleRefs.flatMap((ref) => (ref.kind === kind ? [ref.id] : [])))];
    for (const chunk of chunked(ids, chunkSize)) {
      const input = kind === "expense" ? { expenseIds: chunk, cardIds: [] } : { expenseIds: [], cardIds: chunk };
      for (const detail of await listPnlDocDetails(viewer, input)) details.set(detail.id, detail);
    }
  }
  const buildOf = (trace: PnlDocTrace): RowBuild => ({ trace, detail: trace.docId ? details.get(trace.docId) : undefined });

  const tier = tierOf(opts.tier === undefined ? undefined : String(opts.tier));
  const tierCounts: Record<PnlTier, number> = { proven: 0, approved: 0, estimated: 0 };
  // 계산 불가(줄 없는) 문서는 굳기에 들지 않는다 — 건수 · `?tier=` 거름 모두 계산되는 줄 문서만(증빙 확정 행 합 = S1 확정 비용, UI-SPEC 숫자 링크).
  for (const trace of result.lines.flatMap((line) => line.docs).filter(visibleDoc)) tierCounts[trace.tier] += 1;
  const matches = (trace: PnlDocTrace) => tier === null || trace.tier === tier;
  const hiddenInTier = tier !== null && result.lines.some((line) => line.docs.some((trace) => trace.tier === tier && !visibleDoc(trace)));

  const lineBuilds: LineBuild[] = result.lines.map((line) => ({
    line,
    rows: line.docs.filter(visibleDoc).map(buildOf),
    hiddenDocCount: line.docs.filter((trace) => !visibleDoc(trace)).length,
  }));
  // 쪽 나눔 단위 = 거른 뒤 보이는 문서 행. 숨긴 문서만 있는 줄(전체 보기)은 그 숨김 행 하나를 한 자리로 센다.
  const slots = lineBuilds.flatMap((build, lineIndex): { lineIndex: number; row: RowBuild | null }[] => {
    const rows = build.rows.filter(({ trace }) => matches(trace));
    if (rows.length > 0) return rows.map((row) => ({ lineIndex, row }));
    return tier === null && build.hiddenDocCount > 0 ? [{ lineIndex, row: null }] : [];
  });
  const pageCount = pageCountFrom(slots.length, LIST_PAGE_SIZE);
  const page = clampPage(opts.page === undefined ? undefined : String(opts.page), pageCount);
  const pageSlots = slots.slice((page - 1) * LIST_PAGE_SIZE, page * LIST_PAGE_SIZE);

  const orphanVisible = result.orphanDocs.filter(visibleDoc);
  const orphanHidden = result.orphanDocs.length - orphanVisible.length;
  const orphanRows = tier === null ? orphanVisible.map(buildOf) : [];
  // 증빙은 이 쪽에 그리는 문서 행만 읽는다(쪽 행 + 계산 불가 그룹).
  const frozenDocs = resolved.frozen?.trace
    ? new Map([...resolved.frozen.trace.lines.flatMap((line) => line.docs), ...resolved.frozen.trace.orphanDocs].flatMap((doc) => (doc.docId ? [[doc.docId, doc] as const] : [])))
    : null;
  const evidence = await docEvidence(viewer, [...pageSlots.flatMap((slot) => (slot.row ? [slot.row] : [])), ...orphanRows], frozenDocs);

  const groupSources: GroupSource[] = [];
  for (const [lineIndex, build] of lineBuilds.entries()) {
    const own = pageSlots.filter((slot) => slot.lineIndex === lineIndex);
    if (own.length === 0) continue;
    const rows = own.flatMap((slot) => (slot.row ? [slot.row] : []));
    groupSources.push(groupSource(build, await projectRows(viewer, rows, evidence)));
  }
  const groups = await projectMany(viewer, groupSources, GROUP_SPEC);

  const orphanGroup: PnlEvidenceOrphanGroup | null =
    orphanRows.length > 0 || (tier === null && orphanHidden > 0)
      ? {
          rows: await projectRows(viewer, orphanRows, evidence),
          hiddenDocCount: orphanHidden,
          ...(orphanHidden === 0 ? { amountKrw: sumKrw(result.orphanDocs.flatMap((trace) => (trace.amountKrw !== null ? [trace.amountKrw] : []))) } : {}),
        }
      : null;

  const orphanAmountKrw = result.orphanDocs.length > 0 && orphanHidden === 0 ? result.uncomputable.find((entry) => entry.code === "ORPHAN_DOC")?.amountKrw : undefined;
  const summary = toPnlSummaryDto(result, access, {
    notFrozen: row.status === "completed" && resolved.frozen === null,
    frozen: frozenMarkOf(resolved.frozen),
    changedSinceFrozen: changedSinceFrozenOf(resolved),
    ...(orphanAmountKrw !== undefined && orphanAmountKrw !== null ? { orphanAmountKrw } : {}),
  });
  if (!summary) return null;

  return {
    project,
    pmName: (await projectResponsibles(viewer, project)).pmName,
    summary,
    thresholdPercent: await getSettingValue(PROJECT_PROFIT_RATE_THRESHOLD),
    tier,
    groups,
    orphanGroup,
    tierCounts,
    page,
    pageCount,
    rowCount: slots.length,
    hiddenInTier,
  };
}
