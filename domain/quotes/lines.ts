import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Viewer } from "@/domain/viewer";
import { can as defaultCan } from "@/domain/permissions/can";
import { visible as defaultVisible } from "@/domain/permissions/visible";
import { projectMany, type DtoSpec } from "@/domain/permissions/project";
import { recordAction as defaultRecordAction } from "@/domain/action-log/record";
import { buildChanges, moneyChangeText, type LineChange } from "@/domain/action-log/changes";
import { registerDto } from "@/domain/permissions/dto-registry";
import { UserFacingError } from "@/lib/actions/user-facing-error";
import { readCustomFieldInputs } from "@/domain/custom-fields/access";
import { customFieldListColumns } from "@/domain/custom-fields/access-rules";
import { CustomFieldsInvalidError, resolveCustomFieldsWrite, UnknownCustomFieldKeyError } from "@/domain/custom-fields/preserve";
import { pickVisibleCustomFields, visibleCustomFieldKeys } from "@/domain/custom-fields/visibility";
import { gate, GateBlockedError } from "@/domain/rules/gate";
import "@/domain/rules/register";
import type { ProjectLineEditCtx, QuoteLineCapCtx } from "@/domain/rules/register";
import { denyWrite } from "@/domain/rules/deny-write";
import { loadProjectForGate } from "@/domain/projects/auto-transition";
import { resolveLinkedDocumentsByLineage, type LineageLine } from "@/domain/quotes/lineage";
import {
  lineCellEditability,
  linkedDocumentReason,
  orderChange,
  quoteCellsZero,
  QUOTE_LINE_FIELDS,
  QUOTE_LINE_KINDS,
  QUOTE_LINE_STATUSES,
  type QuoteCellEditability,
  type QuoteLineField,
  type QuoteLineKind,
} from "@/domain/quotes/edit-scope";
import {
  moneyFromRow,
  moneyToColumns,
  normalizeMoneyInput,
  MoneyInputError,
  quoteAmount,
  quoteAmountWithinBound,
  withinKrwColumn,
  profit,
  type Money,
  type Currency,
} from "@/domain/money";
import { rememberFxRate as defaultRememberFxRate } from "@/domain/money/currency";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/db-transaction";
import { DAYS_PRECISION_REASON, formatKrw, MAX_DECIMALS, numberInputRejectionReason } from "@/lib/format-number";
import type { DbOrTx } from "@/repositories/document-counters";
import {
  listQuoteLinesByRevision as repoListQuoteLinesByRevision,
  insertQuoteLineIfAbsent as repoInsertQuoteLineIfAbsent,
  updateQuoteLineIfVersionMatches as repoUpdateQuoteLineIfVersionMatches,
  findQuoteLinesByIds as repoFindQuoteLinesByIds,
  findQuoteLineById as repoFindQuoteLineById,
  setQuoteLineSortOrders as repoSetQuoteLineSortOrders,
  archiveQuoteLines as repoArchiveQuoteLines,
  restoreQuoteLineRow as repoRestoreQuoteLineRow,
  countActiveLinesByRevision as repoCountActiveLinesByRevision,
  findPairLine as repoFindPairLine,
  type QuoteLineRow,
} from "@/repositories/quote-lines";
import { findCounterpartLabels as repoFindCounterpartLabels, lockProjectForWrite as repoLockProjectForWrite, type ProjectRow } from "@/repositories/projects";
import {
  ADJUSTMENT_PAIR_ARCHIVED,
  ADJUSTMENT_PAIR_CHANGED,
  ADJUSTMENT_PAIR_LOCKED,
  ADJUSTMENT_PAIR_NOT_VISIBLE,
  counterpartSet,
  lockOrder,
  pairedMoneyColumns,
  pairLocked,
  pairRequestError,
  planPairWrites,
  type PairWrite,
} from "@/domain/quotes/adjustment-pair";
import {
  findQuoteRevisionById as repoFindQuoteRevisionById,
  findLatestQuoteRevision as repoFindLatestQuoteRevision,
  summarizeRevisions as repoSummarizeRevisions,
} from "@/repositories/quote-revisions";
import { listNumberedByProject as repoListNumberedExpensesByProject } from "@/repositories/expenses";
import {
  findExpenseDocFacts as repoFindExpenseDocFacts,
  findLineLinks as repoFindLineLinks,
  listExpenseDocFacts as repoListExpenseDocFacts,
} from "@/repositories/quote-line-links";
import { findVendorKindsByIds as repoFindVendorKindsByIds, findVendorNamesByIds as repoFindVendorNamesByIds } from "@/repositories/vendors";
import { NOT_SUPPLIER_VENDOR, servesSide } from "@/domain/vendors/kind";
import { listCodeItems as repoListCodeItems } from "@/repositories/code-tables";
import { QUOTE_SUBCATEGORY_TABLE_KEY } from "@/domain/projects/references";
import { getSettingValue } from "@/domain/settings/registry";
import { EVIDENCE_PREPAID_DUE_DAYS, QUOTE_LINE_MAX_PER_REVISION } from "@/domain/settings/keys";
import { ownersWithEvidence } from "@/domain/evidence/has-evidence";
import { prepaidDueInfo } from "@/domain/evidence-reviews/prepaid";
import { seoulToday } from "@/lib/dates";
import { canOpenProject, canOpenRevision, projectRowScope } from "@/domain/projects/visibility";

export class ForbiddenError extends UserFacingError {}
export class RevisionNotFoundError extends UserFacingError {}

const PROJECTS_MENU = "projects";
const ADJUSTMENT_MENU = "projects.adjustment";
const ADJUSTMENT_OP = { fundOp: [ADJUSTMENT_MENU, "write"] } as const;
const QUOTE_LINE_ENTITY = "quote_line";
// 06-13 — 증빙 파일 주인 종류(domain/expenses EXPENSE_DOCUMENT_KIND와 같은 값 — domain/expenses를 import하지 않는다, 순환 금지).
const EXPENSE_OWNER_KIND = "expense";

// 05-15 — 줄 파생 상태 키(취소 · 미착수는 줄 칸 · null). 06-13(SP-2 · O-14 확정): 한 줄에 문서가 여럿이면 아래 우선순위의 첫 키 하나만
// 보낸다 — 취소 > 반려 > 증빙 없음 > 지출결의 중 > 구매 요청 중 > 지급 완료 > 카드 사용 > 미착수. 우선순위는 이 배열 한 곳이다.
export type QuoteLineLinkedStatus = "rejected" | "evidence_missing" | "active" | "purchase_requested" | "paid" | "card_used";

export const QUOTE_LINE_STATUS_PRIORITY: readonly QuoteLineLinkedStatus[] = [
  "rejected",
  "evidence_missing",
  "active",
  "purchase_requested",
  "paid",
  "card_used",
];

export function pickLineLinkedStatus(keys: readonly QuoteLineLinkedStatus[]): QuoteLineLinkedStatus | null {
  return QUOTE_LINE_STATUS_PRIORITY.find((key) => keys.includes(key)) ?? null;
}

export type MoneyInputDto = { currency: Currency; amount: number; fxRate: number };
export type MoneyDto = MoneyInputDto & { amountKrw: number };

function moneyToDto(money: Money): MoneyDto {
  return { currency: money.currency, amount: money.amount, fxRate: money.fxRate, amountKrw: money.amountKrw };
}

// project()가 필드 단위로 투영하는 대상 — quote_lines 행의 접두어 컬럼을
// domain 경계에서 Money로 감싼 뒤 넘긴다(moneyFromRow가 유일한 파서 지점,
// 04-RESEARCH.md Pitfall 4). quantity도 여기서 숫자로 바꾼다(Money가 아닌
// 배수라 domain/money 밖에서 처리 — Money 산술이 아니다).
type QuoteLineProjectable = {
  id: string;
  revisionId: string;
  sortOrder: number;
  subcategory: string;
  itemName: string;
  vendorId: string | null;
  vendorName: string | null;
  quantity: number;
  days: number;
  unitPrice: MoneyDto;
  execution: MoneyDto;
  quoteAmountKrw: number;
  profitKrw: number;
  lineStatus: string;
  lineKind: string;
  note: string | null;
  clientRemark: string | null;
  midCategory: string | null;
  majorCategory: string | null;
  copiedFromLineId: string | null;
  version: number;
  customFields: Record<string, unknown>;
  cellEditability: Record<QuoteLineField, QuoteCellEditability>;
  hasLinkedDocuments: boolean;
  readonlyReason: string | null;
  linkedStatus: QuoteLineLinkedStatus | null;
  prepaidOverdueDays: number | null;
  hasCardSideLinks: boolean;
  executionOverKrw: number | null;
  counterpart: QuoteLineCounterpart | null;
};

// 07.2-12(D7298-B) — 조정 쌍 줄의 상대 프로젝트(번호 · 이름). 상대가 보는 범위 밖이면 이름은 null(번호만, T-07.2-12-04).
export type QuoteLineCounterpart = { number: string; name: string | null };

type LineEditFacts = {
  cellEditability: Record<QuoteLineField, QuoteCellEditability>;
  hasLinkedDocuments: boolean;
  readonlyReason: string | null;
  linkedStatus: QuoteLineLinkedStatus | null;
  prepaidOverdueDays: number | null;
  hasCardSideLinks: boolean;
  executionOverKrw: number | null;
};

function toProjectable(row: QuoteLineRow, facts: LineEditFacts, vendorName: string | null, counterpart: QuoteLineCounterpart | null): QuoteLineProjectable {
  return {
    id: row.id,
    revisionId: row.revisionId,
    sortOrder: row.sortOrder,
    subcategory: row.subcategory,
    itemName: row.itemName,
    vendorId: row.vendorId,
    vendorName,
    quantity: Number(row.quantity),
    days: Number(row.days),
    unitPrice: moneyToDto(
      moneyFromRow({
        currency: row.unitPriceCurrency,
        foreignAmount: row.unitPriceForeignAmount,
        fxRate: row.unitPriceFxRate,
        amountKrw: row.unitPriceAmountKrw,
      }),
    ),
    execution: moneyToDto(
      moneyFromRow({
        currency: row.executionCurrency,
        foreignAmount: row.executionForeignAmount,
        fxRate: row.executionFxRate,
        amountKrw: row.executionAmountKrw,
      }),
    ),
    quoteAmountKrw: row.quoteAmountKrw,
    profitKrw: row.profitKrw,
    lineStatus: row.lineStatus,
    lineKind: row.lineKind,
    note: row.note,
    clientRemark: row.clientRemark,
    midCategory: row.midCategory,
    majorCategory: row.majorCategory,
    copiedFromLineId: row.copiedFromLineId,
    version: row.version,
    customFields: row.customFields as Record<string, unknown>,
    ...facts,
    counterpart,
  };
}

// PROJ-02: 견적 줄 Dto. 견적가·차익·단가·실행가는 전부 `quote.amount`
// 정보 항목으로 게이트한다(Task 2 ⑧).
export type QuoteLineDto = {
  id: string;
  revisionId: string;
  sortOrder: number;
  subcategory: string;
  itemName: string;
  vendorId: string | null;
  // /qa ISSUE-001 — 거래처 이름(보관 · 숨김 거래처도). 선택지에 없는 거래처를 UUID 대신 이름으로 그린다.
  vendorName: string | null;
  quantity: number;
  // 07.2 PU6(D-7230) — 일수(견적가 = 수량 × 단가 × 일수).
  days: number;
  unitPrice: MoneyDto;
  execution: MoneyDto;
  quoteAmountKrw: number;
  profitKrw: number;
  lineStatus: string;
  // 04-13(D-48 · D-83) — 줄 종류(quote · out_of_quote · adjustment · 07.2 commission). 화면(04-23)이 그룹·행 모양을 이것으로 그린다.
  lineKind: string;
  // 내부 비고(화면 머리글 `내부 비고`).
  note: string | null;
  // 07.2 PU6(D-7232) — 고객 비고 · 07.2 X2(D-7240) — 중분류 · 저장 대분류(없으면 화면이 소분류에서 파생).
  clientRemark: string | null;
  midCategory: string | null;
  majorCategory: string | null;
  copiedFromLineId: string | null;
  version: number;
  customFields: Record<string, unknown>;
  // 04-12(D-78) — 칸마다 서버가 판정한 편집 단계(화면 반영은 04-30).
  cellEditability: Record<QuoteLineField, QuoteCellEditability>;
  // 04-12(D-66 · DR-35) — 연결 문서가 있는 줄의 읽기 전용 이유(04-30이 편집 시도의 이유 줄로 쓴다).
  hasLinkedDocuments: boolean;
  readonlyReason: string | null;
  linkedStatus: QuoteLineLinkedStatus | null;
  // 06-13(S14) — 선결제 기한이 지난 날수(상태 2행 `증빙 {N}일 경과`, 06-06 prepaidDueInfo 그대로) — 없으면 null.
  prepaidOverdueDays: number | null;
  // 06-07(N-3) — 줄 사슬에 보관 안 된 카드 사용 · `신청됨` 구매 요청이 있음(보관 대신 취소). 값은 호출자가 ctx `cardSideFacts`로 넘긴다.
  hasCardSideLinks: boolean;
  // 06-07(N-3) — 카드 쪽 연결 합이 실행가를 넘은 차액(넘지 않으면 null). 실행가를 못 보는 계급에는 키가 없다(quote.amount).
  executionOverKrw: number | null;
  // 07.2-12(D7298-B · D-7300) — 조정 쌍 줄의 상대(항목 셀 2행 `상대 {번호} {프로젝트명}`). 쌍이 아니면 null.
  counterpart: QuoteLineCounterpart | null;
};

export const QUOTE_LINE_DTO_SPEC: DtoSpec<QuoteLineProjectable, QuoteLineDto> = {
  fields: [
    { key: "id", from: "id", infoItem: "project.value" },
    { key: "revisionId", from: "revisionId", infoItem: "project.value" },
    { key: "sortOrder", from: "sortOrder", infoItem: "project.value" },
    { key: "subcategory", from: "subcategory", infoItem: "project.value" },
    { key: "itemName", from: "itemName", infoItem: "project.value" },
    // quick 261001-85g(Codex 리뷰 P1) — 거래처 정보가 가려진 계급에게는 거래처 id도 싣지 않는다(저장은 서버가 기존 값을 지킨다).
    { key: "vendorId", from: "vendorId", infoItem: ["project.value", "vendor.value"] },
    // /qa ISSUE-001 — 거래처 이름은 거래처 정보다. 프로젝트 정보와 함께 볼 때만(all-of, 리저브 선택지와 같은 결).
    { key: "vendorName", from: "vendorName", infoItem: ["project.value", "vendor.value"] },
    { key: "quantity", from: "quantity", infoItem: "project.value" },
    { key: "days", from: "days", infoItem: "project.value" },
    { key: "unitPrice", from: "unitPrice", infoItem: "quote.amount" },
    { key: "execution", from: "execution", infoItem: "quote.amount" },
    { key: "quoteAmountKrw", from: "quoteAmountKrw", infoItem: "quote.amount" },
    { key: "profitKrw", from: "profitKrw", infoItem: "quote.amount" },
    { key: "lineStatus", from: "lineStatus", infoItem: "project.value" },
    { key: "lineKind", from: "lineKind", infoItem: "project.value" },
    { key: "note", from: "note", infoItem: "project.value" },
    { key: "clientRemark", from: "clientRemark", infoItem: "project.value" },
    { key: "midCategory", from: "midCategory", infoItem: "project.value" },
    { key: "majorCategory", from: "majorCategory", infoItem: "project.value" },
    { key: "copiedFromLineId", from: "copiedFromLineId", infoItem: "project.value" },
    { key: "version", from: "version", infoItem: "project.value" },
    { key: "customFields", from: "customFields", infoItem: "project.value" },
    { key: "cellEditability", from: "cellEditability", infoItem: "project.value" },
    { key: "hasLinkedDocuments", from: "hasLinkedDocuments", infoItem: "project.value" },
    { key: "readonlyReason", from: "readonlyReason", infoItem: "project.value" },
    { key: "linkedStatus", from: "linkedStatus", infoItem: "project.value" },
    { key: "prepaidOverdueDays", from: "prepaidOverdueDays", infoItem: "project.value" },
    { key: "hasCardSideLinks", from: "hasCardSideLinks", infoItem: "project.value" },
    { key: "executionOverKrw", from: "executionOverKrw", infoItem: "quote.amount" },
    { key: "counterpart", from: "counterpart", infoItem: "project.value" },
  ],
};

registerDto({
  name: "QuoteLineDto",
  fields: QUOTE_LINE_DTO_SPEC.fields.map((field) => ({ key: field.key, infoItem: field.infoItem })),
});

// 07.5-03(S4) — 견적 표 추가 칸 열의 재료: 이 사람의 입력 칸(활성 · 칸별 보임 · project.value), 정렬 순서. 열은 화면이
// customFieldListColumns로 앞 3개만 만든다(줄 저장 판정 집합과 같은 함수 — D-7525).
export type QuoteLineFieldDefinitionDto = {
  key: string;
  label: string;
  type: "text" | "number" | "date" | "select";
  options: string[];
  required: boolean;
};

export async function listQuoteLineFieldDefinitions(viewer: Viewer): Promise<QuoteLineFieldDefinitionDto[]> {
  const { inputDefs } = await readCustomFieldInputs(viewer, { entity: QUOTE_LINE_ENTITY, valueInfoItem: "project.value" });
  return inputDefs.map((def) => ({ key: def.key, label: def.label, type: def.type, options: def.options, required: def.required }));
}

// D-54: 최신 차수만 '현재 차수'. 상세 화면이 이 함수로 그 차수의 id를
// 얻어 listQuoteLines/saveQuoteLines에 넘긴다. 차수 자체의 전체 DTO(승인
// 표시·차수 목록)는 04-02가 만든다 — 이 플랜은 id·seq만 최소로 돌려준다.
export type CurrentQuoteRevisionInfo = { id: string; seq: number; approved: boolean };

// 잠긴 트랜잭션 안에서 부를 때는 tx를 넘긴다(04-32 — 잠금 안 전역 db 호출 금지).
// 06.2: 호출 전 가시성 판정 전제(post-gate) — 06.2-04 구조 테스트. 잠근 트랜잭션 안에서도 불려 전역 db 판정을 넣지 않는다.
export async function getCurrentQuoteRevision(
  viewer: Viewer,
  projectId: string,
  tx?: DbOrTx,
): Promise<CurrentQuoteRevisionInfo | null> {
  const revision = await repoFindLatestQuoteRevision(viewer, projectId, tx);
  if (!revision) return null;
  return { id: revision.id, seq: revision.seq, approved: revision.customerApprovedAt !== null };
}

// 04-12(D-78 · ENG-D3 ②) — 셀 단계는 게이트와 같은 lineCellEditability로 줄마다 계산하고, 투영은 projectMany
// 한 번(노출 조회가 줄 수가 아니라 정보 항목 수만큼).
// 04-13(D-83) — `canAdjust`는 권한표 `projects.adjustment` 쓰기(없으면 조정 줄은 잠김).
// 04-14(GAP 5c · DR-13) — `locked`는 이전 차수 잠김 조회: 모든 줄의 모든 셀이 `locked`(쓰기·조정 권한과 무관).
// 04-40 — `approvedSeq`는 그 차수가 고객 승인됐으면 순번(승인 차수 견적 칸 잠금).
export type CardSideFact = { linked: boolean; overKrw: number | null };
// 06-07(N-3) — `cardSideFacts`는 줄마다 카드 쪽 연결 사실(app 층이 `lineCardSideFacts`로 읽어 넘긴다 — 이 모듈은 카드 모듈을 import하지 않는다).
export type QuoteLineListCtx = {
  status: string;
  canWrite: boolean;
  canAdjust?: boolean;
  locked?: boolean;
  approvedSeq?: number | null;
  cardSideFacts?: ReadonlyMap<string, CardSideFact>;
};

// D-66 — 줄마다 연결된 지출결의(번호 있는 문서만 — 작성 중 문서는 연결이 아니다). `approvalStatus`는 결재 인스턴스 상태(줄 파생 상태 재료).
// 저장 트랜잭션 안에서도 불리므로 tx를 받는다.
// 06-13: 문서마다 키 하나(`status` — SP-2 · O-14)와 선결제 기한 재료(지급일 · 증빙 · 면제). 종결 문서(06-28)는 목록에 없다(UC-7).
export type LinkedDocument = {
  id?: string;
  number: string;
  approvalStatus?: string | null;
  status?: QuoteLineLinkedStatus | null;
  paid?: boolean;
  prepaid?: boolean;
  hasEvidence?: boolean;
  waived?: boolean;
  payDate?: string | null;
};
export type LinkedDocumentsByLine = Map<string, LinkedDocument[]>;

// 04-14(D-55) — 문서 출처(줄 id별 번호 있는 지출결의)를 계보 해석으로 현재 차수 줄에 잇는다. 조회 지점은 이 함수 하나다.
// domain/expenses를 import하지 않고 리포지토리 한 쿼리로 읽는다(순환 금지).
// 06.2: 호출 전 가시성 판정 전제(post-gate) — 06.2-04 구조 테스트. 잠근 트랜잭션 안에서도 불려 전역 db 판정을 넣지 않는다.
export function linkedDocumentsByLine(viewer: Viewer, revisionId: string, tx?: DbOrTx): Promise<LinkedDocumentsByLine> {
  return loadLinkedDocumentsByLine(viewer, revisionId, tx);
}

const IN_FLIGHT_APPROVAL = new Set(["submitted", "in_review", "approved"]);

async function loadLinkedDocumentsByLine(viewer: Viewer, revisionId: string, tx?: DbOrTx): Promise<LinkedDocumentsByLine> {
  const revision = await repoFindQuoteRevisionById(viewer, revisionId, tx);
  if (!revision) return new Map();
  // 06-13(C10 · UC-7 확정): 종결 문서는 여기 한 곳에서 거른다 — 상태 파생 · hasLinkedDocuments · readonlyReason · 저장의 readonly 셀 게이트가
  // 모두 이 목록을 읽는다(종결 기록은 06-28 끌 수 없는 로그).
  const numbered = (await repoListNumberedExpensesByProject(viewer, revision.projectId, tx)).filter((doc) => doc.closedAt === null);
  if (numbered.length === 0) return new Map();
  const ids = numbered.map((doc) => doc.id);
  const facts = tx ? await repoFindExpenseDocFacts(viewer, ids, tx) : await repoListExpenseDocFacts(viewer, ids);
  const docsByLineId = new Map<string, LinkedDocument[]>();
  // 증빙 유무는 결재 중 · 통과 · 면제 아닌 문서만 한 쿼리로 묶어 읽는다(PR #183 m-3 — 문서마다 읽던 N+1, 한 tx 동시 질의 없음 — 06-07 I-5).
  const evidenceIds = numbered.filter((doc) => IN_FLIGHT_APPROVAL.has(doc.approvalStatus ?? "") && !(facts.get(doc.id)?.waived ?? false)).map((doc) => doc.id);
  const withEvidence = await ownersWithEvidence(viewer, { ownerKind: EXPENSE_OWNER_KIND, ownerIds: evidenceIds }, tx);
  for (const doc of numbered) {
    const fact = facts.get(doc.id);
    const paid = fact?.paid ?? false;
    const waived = fact?.waived ?? false;
    const inFlight = IN_FLIGHT_APPROVAL.has(doc.approvalStatus ?? "");
    // O-14: 결재 중 · 통과 · 지급 뒤 어느 쪽이든 증빙이 없으면(면제 제외 · 선결제 포함 · 증빙 필수 설정과 무관) 증빙 없음 — C5 증빙 유무 묶음 판정(ownersWithEvidence).
    const evidence = inFlight && !waived ? withEvidence.has(doc.id) : true;
    const status: QuoteLineLinkedStatus | null =
      doc.approvalStatus === "rejected" ? "rejected" : !inFlight ? null : !evidence ? "evidence_missing" : doc.approvalStatus === "approved" && paid ? "paid" : "active";
    const docs = docsByLineId.get(doc.quoteLineId) ?? [];
    docs.push({
      id: doc.id,
      number: doc.number,
      approvalStatus: doc.approvalStatus,
      status,
      paid,
      prepaid: fact?.prepaid ?? false,
      hasEvidence: evidence,
      waived,
      payDate: fact?.payDate ?? null,
    });
    docsByLineId.set(doc.quoteLineId, docs);
  }
  const lineage: LineageLine[] = [];
  for (const summary of await repoSummarizeRevisions(viewer, revision.projectId, tx)) {
    for (const line of await repoListQuoteLinesByRevision(viewer, summary.id, tx)) {
      lineage.push({ id: line.id, revisionSeq: summary.seq, copiedFromLineId: line.copiedFromLineId });
    }
  }
  return resolveLinkedDocumentsByLineage(lineage, docsByLineId).byCurrentLine;
}

// 줄 키 = 지출결의 쪽 문서 키들 + 카드 쪽(살아 있는 구매 요청 → purchase_requested, 보관 안 된 카드 사용 → card_used)의 우선순위 첫 값.
function linkedStatusOf(docs: readonly LinkedDocument[] | undefined, cardSide: { requests: number; cards: number } | undefined): QuoteLineLinkedStatus | null {
  const keys: QuoteLineLinkedStatus[] = (docs ?? []).flatMap((doc) => doc.status ?? []);
  if (cardSide && cardSide.requests > 0) keys.push("purchase_requested");
  if (cardSide && cardSide.cards > 0) keys.push("card_used");
  return pickLineLinkedStatus(keys);
}

// 상태 2행 `증빙 {N}일 경과` — 선결제 · 증빙 없음 · 면제 아님 문서들의 06-06 prepaidDueInfo 경과일 중 가장 큰 값(기한이 지난 것만).
function prepaidOverdueDaysOf(docs: readonly LinkedDocument[] | undefined, dueDays: number, today: string): number | null {
  const days = (docs ?? []).flatMap((doc) => {
    const due = prepaidDueInfo({
      prepaid: doc.prepaid === true,
      hasEvidence: doc.hasEvidence !== false,
      waived: doc.waived === true,
      paidOn: doc.paid ? (doc.payDate ?? null) : null,
      dueDays,
      today,
    });
    return due && due.overdueDays > 0 ? [due.overdueDays] : [];
  });
  return days.length > 0 ? Math.max(...days) : null;
}

// 04-13 — DB CHECK(quote_lines_line_kind_check)가 세 값만 받는다.
function lineKindOf(row: QuoteLineRow): QuoteLineKind {
  return row.lineKind as QuoteLineKind;
}

async function projectLines(
  viewer: Viewer,
  rows: QuoteLineRow[],
  ctx: QuoteLineListCtx,
  linked: LinkedDocumentsByLine,
): Promise<QuoteLineDto[]> {
  const vendorIds = [...new Set(rows.flatMap((row) => (row.vendorId ? [row.vendorId] : [])))];
  const vendorNames = await repoFindVendorNamesByIds(viewer, vendorIds);
  // 06-13 — 카드 쪽 연결(계보 사슬 — 06-07 findLineLinks, 보관 카드 사용 제외 H-4)과 선결제 기한(06-06). 커밋 뒤 · 목록 읽기라 기본 연결.
  const cardLinks = await repoFindLineLinks(viewer, rows.map((row) => row.id));
  const anyPrepaid = [...linked.values()].some((docs) => docs.some((doc) => doc.prepaid && doc.hasEvidence === false && doc.paid));
  // 07.2-12(D7298-B) — 조정 쌍의 상대 번호 · 이름(보는 범위 밖이면 번호만).
  const counterpartIds = [...new Set(rows.flatMap((row) => (row.counterpartProjectId ? [row.counterpartProjectId] : [])))];
  const counterparts = counterpartIds.length > 0 ? await repoFindCounterpartLabels(viewer, await projectRowScope(viewer), counterpartIds) : new Map<string, QuoteLineCounterpart>();
  const dueDays = anyPrepaid ? await getSettingValue(EVIDENCE_PREPAID_DUE_DAYS) : 0;
  const today = seoulToday();
  const projectables = rows.map((row) => {
    const linkedDocs = linked.get(row.id);
    const cardLink = cardLinks.get(row.id);
    const firstLinked = linkedDocs?.[0];
    const hasLinkedDocuments = firstLinked !== undefined;
    return toProjectable(row, {
      cellEditability: lineCellEditability({
        status: ctx.status,
        canWrite: ctx.locked ? false : ctx.canWrite,
        hasLinkedDocuments,
        isNewLine: false,
        lineKind: lineKindOf(row),
        canAdjust: ctx.locked ? false : (ctx.canAdjust ?? false),
        approvedSeq: ctx.approvedSeq ?? null,
      }),
      hasLinkedDocuments,
      readonlyReason: firstLinked ? linkedDocumentReason(firstLinked.number, { paid: firstLinked.paid === true }) : null,
      linkedStatus: linkedStatusOf(linkedDocs, cardLink ? { requests: cardLink.purchaseRequests.length, cards: cardLink.cardUsages.length } : undefined),
      prepaidOverdueDays: anyPrepaid ? prepaidOverdueDaysOf(linkedDocs, dueDays, today) : null,
      hasCardSideLinks: ctx.cardSideFacts?.get(row.id)?.linked ?? false,
      executionOverKrw: ctx.cardSideFacts?.get(row.id)?.overKrw ?? null,
    }, row.vendorId ? (vendorNames.get(row.vendorId) ?? null) : null, row.counterpartProjectId ? (counterparts.get(row.counterpartProjectId) ?? null) : null);
  });
  const dtos = (await projectMany(viewer, projectables, QUOTE_LINE_DTO_SPEC)) as QuoteLineDto[];
  // 07.5-03(D-7508) — 추가 칸 값은 칸별 보임으로 거른다(키 집합은 호출당 한 번). project.value가 꺼져 값이 없으면 그대로 없다.
  const visibleKeys = await visibleCustomFieldKeys(viewer, QUOTE_LINE_ENTITY);
  return dtos.map((dto) => (dto.customFields === undefined ? dto : { ...dto, customFields: pickVisibleCustomFields(dto.customFields, visibleKeys) ?? {} }));
}

// 06.2(Pitfall 1 · M2 · D-6206): 차수 id만 알아도 열리던 입구 — 그 차수의 프로젝트가 보이지 않으면 없음.
export async function listQuoteLines(viewer: Viewer, revisionId: string, ctx: QuoteLineListCtx): Promise<QuoteLineDto[]> {
  if (!(await canOpenRevision(viewer, revisionId))) throw new RevisionNotFoundError("존재하지 않는 차수");
  const [rows, revision] = await Promise.all([repoListQuoteLinesByRevision(viewer, revisionId), repoFindQuoteRevisionById(viewer, revisionId)]);
  const approvedSeq = revision?.customerApprovedAt ? revision.seq : null;
  return projectLines(viewer, rows, { ...ctx, approvedSeq }, await linkedDocumentsByLine(viewer, revisionId));
}

// 화면이 보내는 줄 하나 — 모든 줄이 id(uuid)를 싣는다. `isNew`면 화면이 만든 id로 넣는 새 줄
// (ENG-D10), 아니면 기존 줄 갱신(version 필수). **quoteAmountKrw·profitKrw 필드를 받지 않는다** — 클라이언트가
// 뭘 보내든 서버는 이 타입에 없는 값을 읽지 않는다(PROJ-02, D-63).
// 04-04 Task 2 ② — 이 줄을 불러왔을 때(version을 읽은 시점) 클라이언트가
// 본 값의 스냅샷. `id`가 있는 기존 줄에서만 의미가 있고, 저장 시점 버전이
// 그대로면 쓰이지 않는다. 버전이 달라졌을 때만 이 값과 서버의 현재 값을
// 셀 단위로 비교해 **실제로 달라진 셀만** 충돌로 판정한다(D-65) — 그냥
// "버전이 다르다"만으로 그 줄 전체를 충돌 처리하지 않는다.
// 07.2-06 — 일수 · 고객 비고 · 대 · 중분류는 이 칸들이 생기기 전 화면이 실은 스냅샷에 없을 수 있다: 없으면 비교하지 않는다.
export type QuoteLineBaseline = {
  subcategory: string;
  itemName: string;
  vendorId: string | null;
  quantity: number;
  days?: number;
  unitPriceAmountKrw: number;
  executionAmountKrw: number;
  lineStatus: string;
  note: string | null;
  clientRemark?: string | null;
  midCategory?: string | null;
  majorCategory?: string | null;
};

export type QuoteLineWriteRow = {
  id: string;
  isNew?: true;
  /** 04-12(사용자 D10) — 이 새 줄이 어느 줄의 복제인지(게이트의 `duplicate` 판정). */
  duplicatedFrom?: string;
  /** /review 적대 검토(PR #135) — 화면이 이 줄을 거래처를 가린 채 그렸다(그 사이 노출표가 바뀌어도). 서버는 거래처를
   * 기존 값(새 복제 줄은 원본 값)으로 둔다. */
  vendorHidden?: true;
  /** 04-13 — 새 줄의 종류(없으면 quote). 기존 줄의 종류는 DB 행이 정한다. */
  lineKind?: QuoteLineKind;
  version?: number;
  subcategory: string;
  itemName: string;
  vendorId?: string | null;
  quantity?: number;
  /** 07.2 PU6(D-7230) — 일수(비면 1). */
  days?: number;
  unitPrice: MoneyInputDto;
  /** 04-02(D-71) — 단가 환율 칸을 이번 저장에서 실제로 고쳤을 때만 true. */
  unitPriceFxRateTouched?: boolean;
  execution: MoneyInputDto;
  lineStatus?: string;
  note?: string | null;
  /** 07.2 PU6(D-7232) · X2(D-7240) — 비면 null. */
  clientRemark?: string | null;
  midCategory?: string | null;
  majorCategory?: string | null;
  customFields?: Record<string, unknown>;
  baseline?: QuoteLineBaseline;
  /** 07.2-12(D7298-B · D-7300) — 새 조정 줄의 상대 프로젝트. 저장 때 상대 현재 차수에 반대 부호 짝이 같은 트랜잭션으로 생긴다. */
  counterpartProjectId?: string;
};

type CompareField = keyof QuoteLineBaseline;

const FIELD_LABELS: Record<CompareField, string> = {
  subcategory: "소분류",
  itemName: "항목",
  vendorId: "거래처",
  quantity: "수량",
  days: "일수",
  unitPriceAmountKrw: "단가",
  executionAmountKrw: "실행가",
  lineStatus: "상태",
  note: "내부 비고",
  clientRemark: "고객 비고",
  midCategory: "중분류",
  majorCategory: "대분류",
};

const COMPARE_FIELDS: CompareField[] = [
  "subcategory",
  "itemName",
  "vendorId",
  "quantity",
  "days",
  "unitPriceAmountKrw",
  "executionAmountKrw",
  "lineStatus",
  "note",
  "clientRemark",
  "midCategory",
  "majorCategory",
];

function currentFieldValue(row: QuoteLineRow, field: CompareField): string | number | null {
  switch (field) {
    case "subcategory":
      return row.subcategory;
    case "itemName":
      return row.itemName;
    case "vendorId":
      return row.vendorId;
    case "quantity":
      return Number(row.quantity);
    case "days":
      return Number(row.days);
    case "unitPriceAmountKrw":
      return row.unitPriceAmountKrw;
    case "executionAmountKrw":
      return row.executionAmountKrw;
    case "lineStatus":
      return row.lineStatus;
    case "note":
      return row.note;
    case "clientRemark":
      return row.clientRemark;
    case "midCategory":
      return row.midCategory;
    case "majorCategory":
      return row.majorCategory;
  }
}

function formatFieldValue(field: CompareField, value: string | number | null, vendorLabel: string): string {
  if (field === "vendorId") return vendorLabel;
  if (field === "unitPriceAmountKrw" || field === "executionAmountKrw") {
    return formatKrw(Number(value ?? 0));
  }
  return value === null || value === "" ? "—" : String(value);
}

// PROJ-02·D-65 — 줄 버전 충돌·셀 단위 판정 결과. `reason`은 Copywriting
// Contract "Error — 셀(충돌)" 형식 그대로: "다른 사람이 HH:mm에 값으로
// 바꿈 · 덮어쓰기 / 그 값으로".
export type CellConflict = {
  rowId: string;
  field: CompareField;
  label: string;
  reason: string;
  theirValue: string;
  /** 04-28 거부 봉투 — 서버 현재 원값(표시 글자 theirValue와 별개)과 그 줄의 서버 현재 version. */
  theirRaw: string | number | null;
  theirVersion: number;
};

export type CellFormatError = {
  rowIndex: number;
  rowId?: string;
  field: string;
  label: string;
  reason: string;
};

// PROJ-02·D-65·UX-04 — 배치 저장이 충돌·형식 오류를 이유로 전부 거부할 때
// 던지는 구조화된 오류. `.message`는 next-safe-action의 handleServerError를
// 거쳐 화면 alert 문자열이 되고, `.conflicts`/`.formatErrors`는 이 함수를
// 직접 호출하는(도메인 계층) 테스트가 셀 단위 판정을 검증할 때 쓴다.
export class SaveRejectedError extends UserFacingError {
  readonly conflicts: CellConflict[];
  readonly formatErrors: CellFormatError[];
  /** 04-28 — 합계 행 요약(`충돌 N줄 · 전부 거부` / `오류 N칸 · 전부 거부`). */
  readonly summary: string;

  constructor(conflicts: CellConflict[], formatErrors: CellFormatError[]) {
    const summaryParts: string[] = [];
    if (conflicts.length > 0) {
      const rowCount = new Set(conflicts.map((c) => c.rowId)).size;
      summaryParts.push(`충돌 ${rowCount}줄 · 전부 거부`);
    }
    if (formatErrors.length > 0) {
      summaryParts.push(`오류 ${formatErrors.length}칸 · 전부 거부`);
    }
    const summary = summaryParts.join(" · ");
    const detail = [...conflicts, ...formatErrors].map((issue) => `[${issue.label}] ${issue.reason}`).join(" · ");
    super(`${summary}${detail ? " · " + detail : ""}`);
    this.summary = summary;
    this.conflicts = conflicts;
    this.formatErrors = formatErrors;
  }
}

export type QuoteLineComputedAmounts = {
  unitPriceColumns: ReturnType<typeof moneyToColumns>;
  executionColumns: ReturnType<typeof moneyToColumns>;
  quoteAmountKrw: number;
  profitKrw: number;
};

// PROJ-02·D-63 — DB에 닿지 않는 순수 계산이라 단위 테스트가 이 함수를
// 직접 부른다(test/unit/domain/quote-lines.test.ts). 입력 타입
// (`{quantity, unitPrice, execution}`)에는 애초에 quoteAmountKrw·profitKrw
// 필드가 없다 — 클라이언트가 그 값을 실어 보내도(조작된 raw 페이로드를
// 흉내낸 호출이라도) 이 함수는 읽지 않고 domain/money로 다시 계산한다.
// 04-12(PROJ-02) — 취소 줄의 견적가는 0이다(수량·단가 열은 이력으로 그대로 둔다).
export function computeQuoteLineAmounts(input: {
  quantity?: number;
  days?: number;
  unitPrice: MoneyInputDto;
  execution: MoneyInputDto;
  lineStatus?: string;
}): QuoteLineComputedAmounts {
  const unitPriceMoney = moneyFromRow(moneyToColumns(input.unitPrice));
  const executionMoney = moneyFromRow(moneyToColumns(input.execution));
  // 07.2 D-7230 — 견적가 = 수량 × 단가 × 일수(일수가 비면 1).
  const quoteAmountKrw = input.lineStatus === "cancelled" ? 0 : quoteAmount(input.quantity, unitPriceMoney, input.days);
  const profitKrw = profit(quoteAmountKrw, executionMoney);

  return {
    unitPriceColumns: moneyToColumns(input.unitPrice),
    executionColumns: moneyToColumns(input.execution),
    quoteAmountKrw,
    profitKrw,
  };
}

// 04-04 Task 2 ② — 버전이 다른 줄 하나의 칸 단위 충돌. baseline과 서버
// 현재 값이 실제로 다른 칸만 담는다. baseline이 없으면(방어적 폴백 — 정상
// 클라이언트는 항상 보낸다) 줄 전체를 itemName 한 칸의 충돌로 본다.
function cellConflictsFor(
  rowId: string,
  baseline: QuoteLineBaseline | undefined,
  current: QuoteLineRow,
  vendorLabel: string,
): CellConflict[] {
  if (!baseline) {
    return [
      {
        rowId,
        field: "itemName",
        label: FIELD_LABELS.itemName,
        reason: "다른 사람이 이 줄을 바꿈 · 덮어쓰기 / 그 값으로",
        theirValue: current.itemName,
        theirRaw: current.itemName,
        theirVersion: current.version,
      },
    ];
  }

  const changedAt = current.updatedAt.toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Seoul",
  });

  const conflicts: CellConflict[] = [];
  for (const field of COMPARE_FIELDS) {
    const baselineValue = baseline[field];
    // 07.2-06 — 스냅샷에 없는 칸(새 칸이 생기기 전 화면)은 비교하지 않는다.
    if (baselineValue === undefined) continue;
    const currentValue = currentFieldValue(current, field);
    if (baselineValue === currentValue) continue; // 값이 실제로 같으면 충돌이 아니다.
    const theirValue = formatFieldValue(field, currentValue, vendorLabel);
    conflicts.push({
      rowId,
      field,
      label: FIELD_LABELS[field],
      reason: `다른 사람이 ${changedAt}에 ${theirValue}으로 바꿈 · 덮어쓰기 / 그 값으로`,
      theirValue,
      theirRaw: currentValue,
      theirVersion: current.version,
    });
  }
  return conflicts;
}


export type SaveQuoteLinesResult = { lines: QuoteLineDto[] };

// 저장 입력 — 차수의 줄 배치. `order`는 저장 뒤 활성 줄 전체의 표시 순서(보관할 줄 제외 · 새 줄 포함),
// `archivedLineIds`는 이번 저장에서 지울(보관할) 줄(엔지 리뷰 A §2 P2 · D-56).
export type QuoteLinesWriteInput = { rows: QuoteLineWriteRow[]; order?: string[]; archivedLineIds?: string[] };

// 07.2-06 — 글자 칸 길이 상한(DB CHECK quote_lines_client_remark_length_check · 분류는 화면 한도).
const CLIENT_REMARK_LIMIT = 500;
const CATEGORY_LIMIT = 100;
const CLIENT_REMARK_TOO_LONG = "고객 비고 · 500자 이하";
const MID_CATEGORY_TOO_LONG = "중분류 · 100자 이하";
const MAJOR_CATEGORY_TOO_LONG = "대분류 · 100자 이하";

// A-37 — 화면 입력 검증. 줄 상태는 QUOTE_LINE_STATUSES만, 줄·보관·순서 id는 uuid. 줄 id가 없는 새 줄은
// 04-30이 화면 uuid를 싣기 전까지의 과도기다(액션이 서버 uuid를 붙인다). 기존 줄은 version을 싣는다.
const quoteLineMoneyInputSchema = z.object({
  currency: z.enum(["KRW", "USD"]),
  amount: z.coerce.number(),
  fxRate: z.coerce.number(),
});

export const quoteLineRowInputSchema = z
  .object({
    id: z.string().uuid().optional(),
    isNew: z.literal(true).optional(),
    duplicatedFrom: z.string().uuid().optional(),
    vendorHidden: z.literal(true).optional(),
    counterpartProjectId: z.string().uuid().optional(),
    version: z.number().optional(),
    subcategory: z.string(),
    itemName: z.string().min(1, "항목명 필요 · 항목명 입력"),
    vendorId: z.string().optional(),
    quantity: z.coerce.number().optional(),
    // 07.2 PU6(D-7230) — 수량과 같은 형(비면 1 — 서버 writePayload).
    days: z.coerce.number().optional(),
    unitPrice: quoteLineMoneyInputSchema,
    unitPriceFxRateTouched: z.boolean().optional(),
    execution: quoteLineMoneyInputSchema,
    lineStatus: z.enum(QUOTE_LINE_STATUSES).optional(),
    // 04-13 — 새 줄의 종류(기존 줄은 싣지 않는다 — 서버가 DB 종류를 쓴다).
    lineKind: z.enum(QUOTE_LINE_KINDS).optional(),
    note: z.string().optional(),
    // 07.2 PU6(D-7232) · X2(D-7240) — 고객 비고 500자 · 분류 100자(빈 글자는 서버가 null로).
    clientRemark: z.string().max(500, CLIENT_REMARK_TOO_LONG).nullable().optional(),
    midCategory: z.string().max(100, MID_CATEGORY_TOO_LONG).nullable().optional(),
    majorCategory: z.string().max(100, MAJOR_CATEGORY_TOO_LONG).nullable().optional(),
    // 07.5-03(D-7506) — 고친 추가 칸만(키 없음 = 안 바꿈 · 빈 글자 = 비움). 판정 · 정의에 없는 키 거부는 writeQuoteLinesInTx.
    customFields: z.record(z.string(), z.unknown()).optional(),
    // 04-04 Task 2 ② — 이 줄을 불러왔을 때의 스냅샷(D-65 셀 단위 충돌 판정의 baseline). 기존 줄에서만 의미가 있다.
    baseline: z
      .object({
        subcategory: z.string(),
        itemName: z.string(),
        vendorId: z.string().nullable(),
        quantity: z.number(),
        days: z.number().optional(),
        unitPriceAmountKrw: z.number(),
        executionAmountKrw: z.number(),
        lineStatus: z.enum(QUOTE_LINE_STATUSES),
        note: z.string().nullable(),
        clientRemark: z.string().nullable().optional(),
        midCategory: z.string().nullable().optional(),
        majorCategory: z.string().nullable().optional(),
      })
      .optional(),
  })
  .refine((row) => row.id === undefined || row.isNew === true || row.version !== undefined, {
    message: "버전 정보 필요 · 새로 고침",
    path: ["version"],
  })
  // 04-13(엔지 리뷰 GAP 6) — 소분류는 견적 줄(종류 없음 = 기존 줄 포함)에서만 필수. 조정·견적 외 비용 줄의 소분류 칸은
  // 서버가 종류 값으로 채운다.
  .superRefine((row, ctx) => {
    if ((row.lineKind === undefined || row.lineKind === "quote") && row.subcategory.length === 0) {
      ctx.addIssue({ code: "custom", message: "소분류 필요 · 소분류 고르기", path: ["subcategory"] });
    }
  });

export const quoteLinesInputSchema = z.object({
  revisionId: z.string().min(1),
  rows: z.array(quoteLineRowInputSchema),
  order: z.array(z.string().uuid()).optional(),
  archivedLineIds: z.array(z.string().uuid()).optional(),
});

export type QuoteLineWriteDeps = {
  can: typeof defaultCan;
  recordAction: typeof defaultRecordAction;
  // 테스트 전용 주입 — 날짜(자동 정산 판정)와 잠금 획득 직후 호출(경합 재현, sleep 없이).
  now: () => Date;
  afterLock: () => Promise<void>;
  rememberFxRate: typeof defaultRememberFxRate;
};

const LINE_EDIT_RULE = "project.line-edit";
const MEMBERSHIP_RULE = "quote.line-membership";
const REPLAY_RULE = "quote.line-replay";
const LINE_CAP_RULE = "quote.line-cap";
const CURRENT_REVISION_RULE = "quote.current-revision";
// 07.2-12(D7298-B) — 조정 쌍 판정(상대 열람 · 완료 · 잠금 전후 쌍 집합 · 새 줄만)의 거부 지점 이름(운영 로그 write.denied).
const ADJUSTMENT_PAIR_RULE = "quote.adjustment-pair";
// UI-SPEC rev 5 — 보낸 차수가 잠금 뒤 다시 읽은 최신 차수가 아니다(04-40 · B-01).
const STALE_REVISION = "다른 사람이 새 차수를 만듦 · 새로 고침";
// 보관함 복원(관리자 화면 — P0 예외) — 현재 차수가 아닌 차수의 줄.
const PAST_REVISION_RESTORE = "이전 차수 줄은 복원할 수 없음 · 현재 차수에서 새로 생성";
// UI-SPEC rev 5 `Error — 저장(순서·소속, 방어)` · `Error — 저장(재전송 불일치, ENG-D10)`.
const MEMBERSHIP_MISMATCH = "차수와 프로젝트가 맞지 않음 · 새로 고침";
const ORDER_MISMATCH = "줄 순서가 맞지 않음 · 새로 고침";
const REPLAY_MISMATCH = "이미 저장된 줄과 값이 다름 · 새로 고침";
// rev 5에 없는 방어 문구(화면은 이 요청을 만들지 않는다) — 보관된 줄 id를 고치는 요청.
const ARCHIVED_LINE = "보관된 줄 · 새로 고침";
// 04-13 rev 5에 없는 방어 문구 — 기존 줄에 저장된 것과 다른 종류를 실은 요청(T-04-64).
const KIND_CHANGED = "줄 종류는 바뀌지 않음 · 새로 고침";
// 거래처 칸 충돌 값 — 거래처 이름을 볼 수 없거나 이름을 찾지 못하면(「다른 사람이 HH:mm에 다른 값으로 바꿈」).
const HIDDEN_CONFLICT_VALUE = "다른 값";

// ① 트랜잭션 전(ENG-D3 ① · ARCHITECTURE §4-8) — 잠근 행과 무관한 사실: 권한·금액 노출·차수의 프로젝트(바뀌지
// 않는 사실)·사용자 정의 필드 스키마·차수당 줄 상한(04-26 설정 값). 여기서만 풀을 부른다.
export type PreparedQuoteLineSave = {
  revisionId: string;
  projectId: string;
  lineCap: number;
  /** 04-13 — `projects` 쓰기와 `projects.adjustment` 쓰기(입구는 둘 중 하나, 줄마다의 판정은 게이트). */
  canWrite: boolean;
  canAdjust: boolean;
  /** 충돌 이유에 거래처 이름을 실을지 — 거래처 정보라 project.value · vendor.value를 다 볼 때만(all-of, 리저브 선택지와 같은 결). */
  vendorNamesVisible: boolean;
  /** quick 261001-85g — 거래처 정보(vendor.value)를 보는가. 거짓이면 요청의 거래처 칸을 읽지 않고 기존 값을 지킨다. */
  vendorShown: boolean;
  /** quick 261002-3mx — 고를 수 있는 견적 소분류 값(활성 · 보관 아님). 견적 줄의 소분류는 이 값이거나 기존 줄의 저장 값이다. */
  selectableSubcategories: ReadonlySet<string>;
  /** 07.2-12(D7298-B) — 잠금 전에 정한 상대 프로젝트 집합(정렬). 잠근 뒤 다시 읽어 다르면 전부 거부한다. */
  counterpartIds: string[];
};

export async function prepareQuoteLineSave(
  viewer: Viewer,
  revisionId: string,
  deps?: Partial<Pick<QuoteLineWriteDeps, "can">>,
  input?: Pick<QuoteLinesWriteInput, "rows" | "archivedLineIds">,
): Promise<PreparedQuoteLineSave> {
  const canFn = deps?.can ?? defaultCan;
  // 04-13(D-83) — 조정 권한만 있는 사람도 조정 줄을 저장한다. 두 권한은 여기서(트랜잭션 전) 읽는다(04-32).
  const [canWrite, canAdjust] = await Promise.all([canFn(viewer, PROJECTS_MENU, "write"), canFn(viewer, ADJUSTMENT_MENU, "write")]);
  if (!canWrite && !canAdjust) {
    throw new ForbiddenError("견적 줄 저장 권한 없음");
  }
  // 금액을 볼 수 없는 사람은 줄을 저장하지 못한다 — 화면은 금액 없이 줄을
  // 받으므로, 저장을 허용하면 단가·실행가가 0으로 덮인다(/ship 리뷰).
  if (!(await defaultVisible(viewer, "quote.amount"))) {
    throw new ForbiddenError("견적 금액을 볼 수 없어 견적 줄 저장 불가");
  }

  // 06.2(Pitfall 1 · M2): 권리 판정 다음 · 트랜잭션 전 — 범위 밖 차수는 없는 차수와 같은 문구.
  // 07.3-01 Q5: 쓰기는 원래 범위 — 그 밖 차수는 조정 쓰기 키로 넓힌 범위 안일 때 조정 줄만(canWrite 거짓).
  const inWriteScope = await canOpenRevision(viewer, revisionId, "write");
  if (!inWriteScope && !(canAdjust && (await canOpenRevision(viewer, revisionId, ADJUSTMENT_OP)))) throw new RevisionNotFoundError("존재하지 않는 차수");
  const revision = await repoFindQuoteRevisionById(viewer, revisionId);
  if (!revision) throw new RevisionNotFoundError("존재하지 않는 차수");
  const counterpartIds = await counterpartsBeforeLock(viewer, revision.projectId, revisionId, input, canAdjust);

  return {
    revisionId,
    projectId: revision.projectId,
    lineCap: await getSettingValue(QUOTE_LINE_MAX_PER_REVISION),
    canWrite: canWrite && inWriteScope,
    canAdjust,
    vendorNamesVisible: (await Promise.all([defaultVisible(viewer, "project.value"), defaultVisible(viewer, "vendor.value")])).every(Boolean),
    vendorShown: await defaultVisible(viewer, "vendor.value"),
    selectableSubcategories: new Set(
      (
        await repoListCodeItems(viewer, {
          tableKey: QUOTE_SUBCATEGORY_TABLE_KEY,
          scope: { rows: "all", includeArchived: false },
          includeInactive: false,
        })
      ).map((row) => row.value),
    ),
    counterpartIds,
  };
}

// 07.2-12(D7298-B · D-7300 (가)) — 잠금 전(풀 읽기) 상대 프로젝트 집합: 새 쌍 줄은 요청의 상대, 기존 쌍 줄(수정 · 보관)은
// 저장된 상대(바뀌지 않는 칸). 상대마다 조정 쓰기 행 범위(ADJUSTMENT_OP — 고르기 목록과 같은 용도) 안이어야 한다.
async function counterpartsBeforeLock(
  viewer: Viewer,
  projectId: string,
  revisionId: string,
  input: Pick<QuoteLinesWriteInput, "rows" | "archivedLineIds"> | undefined,
  canAdjust: boolean,
): Promise<string[]> {
  if (!input) return [];
  const existingIds = [...new Set([...input.rows.filter((row) => !row.isNew).map((row) => row.id), ...(input.archivedLineIds ?? [])])];
  const stored = existingIds.length > 0 ? await repoFindQuoteLinesByIds(viewer, existingIds, { revisionId }) : [];
  const ids = counterpartSet(
    input.rows.filter((row) => row.isNew),
    stored.filter((row) => row.archivedAt === null),
  ).filter((id) => id !== projectId);
  for (const id of ids) {
    if (!canAdjust || !(await canOpenProject(viewer, id, ADJUSTMENT_OP))) {
      denyWrite(viewer, ADJUSTMENT_PAIR_RULE, { projectId, revisionId }, new UserFacingError(ADJUSTMENT_PAIR_NOT_VISIBLE));
    }
  }
  return ids;
}

// 07.2-12(D7298-B (나) · T-07.2-12-03) — 자기 + 상대 프로젝트를 id 오름차순 한 순서로 잠근다(반대 방향 동시 저장의 교착 40P01 방지).
// 자기 프로젝트는 지금처럼 loadProjectForGate(자동 정산 전이 포함), 상대는 잠금만 — 상대에 loadProjectForGate를 쓰면 상대의
// 자동 정산 전이가 이 저장에서 일어난다(선례: evidence 정렬 잠금). 같은 트랜잭션에서 다시 부르면 이미 잡은 잠금이라 기다리지 않는다.
export async function lockProjectsForQuoteSave(
  viewer: Viewer,
  projectId: string,
  counterpartIds: readonly string[],
  opts: { now?: () => Date; tx: DbOrTx; afterLock?: () => Promise<void> },
  deps: { recordAction: typeof defaultRecordAction },
): Promise<{ own: ProjectRow | null; counterparts: Map<string, ProjectRow> }> {
  let own: ProjectRow | null = null;
  const counterparts = new Map<string, ProjectRow>();
  for (const id of lockOrder(projectId, counterpartIds)) {
    if (id === projectId) {
      own = await loadProjectForGate(viewer, projectId, opts, { recordAction: deps.recordAction });
      continue;
    }
    const row = await repoLockProjectForWrite(viewer, id, opts.tx);
    if (row) counterparts.set(id, row);
  }
  return { own, counterparts };
}

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => id === b[index]);

// 04-13(D-83 · D-48) — 조정·견적 외 비용 줄은 견적가 0: 서버가 수량 1 · 원화 단가 0으로 쓰고, 소분류 칸에는 종류 값을
// 적는다(요청의 그 칸들은 읽지 않는다). 조정 줄은 상태도 미착수로 고정한다(상태 칸이 없다).
function normalizeForKind(row: QuoteLineWriteRow, kind: QuoteLineKind): QuoteLineWriteRow {
  if (kind === "quote") return row;
  // 07.2 D-7222 — 수수료 줄: 단가(원화 · 음수 허용)가 곧 견적가다. 0으로 덮지 않고, 수량 · 일수 1 · 거래처 없음 · 실행가 0으로 고정한다.
  if (kind === "commission") {
    return { ...row, subcategory: kind, quantity: 1, days: 1, vendorId: undefined, execution: { currency: "KRW", amount: 0, fxRate: 1 } };
  }
  const zeroQuote = { ...row, subcategory: kind, quantity: 1, days: 1, unitPrice: { currency: "KRW" as const, amount: 0, fxRate: 1 }, unitPriceFxRateTouched: false };
  return kind === "adjustment" ? { ...zeroQuote, lineStatus: "not_started" } : zeroQuote;
}

// quick 261001-85g(Codex 리뷰 P1) — 거래처 정보가 가려진 계급은 거래처 id를 받지 못한다(DTO에 없음). 요청의 거래처 칸은
// 읽지 않고 기존 줄은 DB 값(baseline도 같은 값 — 충돌로 보지 않는다), 복제한 새 줄은 원본 줄 값, 그 밖의 새 줄은 비운다.
function keepHiddenVendor(
  row: QuoteLineWriteRow,
  current: QuoteLineRow | undefined,
  currentById: Map<string, QuoteLineRow>,
): QuoteLineWriteRow {
  const source = current ?? (row.duplicatedFrom ? currentById.get(row.duplicatedFrom) : undefined);
  const vendorId = source?.vendorId ?? undefined;
  return { ...row, vendorId, baseline: row.baseline && current ? { ...row.baseline, vendorId: current.vendorId } : row.baseline };
}

// PR #367 검토 M1 — 07.2에서 더한 일수 · 고객 비고를 싣지 않는 옛 모양 입력도 받는다(입력 스키마가 optional). 기존 줄에서 칸이
// 빠졌으면 저장값 그대로 둔다 — 빈 칸을 일수 1 · 고객 비고 null로 쓰면 견적가가 말없이 바뀐다. 새 줄은 그대로(비면 일수 1).
function keepOmittedStored(row: QuoteLineWriteRow, current: QuoteLineRow | undefined): QuoteLineWriteRow {
  if (!current) return row;
  return {
    ...row,
    days: row.days === undefined ? Number(current.days) : row.days,
    clientRemark: row.clientRemark === undefined ? current.clientRemark : row.clientRemark,
  };
}

// 04-13(엔지 리뷰 B §2 · T-04-64) — 판정·저장이 보는 종류. 새 줄은 요청 값(없으면 quote), 기존 줄은 잠근 tx로 다시 읽은
// DB 행의 종류다. 기존 줄에 다른 종류가 실려 오면 종류 변경 요청이라 null(거부).
export function resolveLineKind(row: Pick<QuoteLineWriteRow, "isNew" | "lineKind">, storedKind: QuoteLineKind | undefined): QuoteLineKind | null {
  if (row.isNew) return row.lineKind ?? "quote";
  const stored = storedKind ?? "quote";
  return row.lineKind === undefined || row.lineKind === stored ? stored : null;
}

// 쓰기 페이로드 — 판정(바뀐 칸 비교)과 쓰기가 같은 정규화를 거친 값을 쓴다(A-21): 수량 고정 소수 · 금액 열
// (통화·외화 금액·환율·원화) · 빈 비고 null.
function writePayload(row: QuoteLineWriteRow) {
  const { unitPriceColumns, executionColumns, quoteAmountKrw, profitKrw } = computeQuoteLineAmounts(row);
  const quantity = row.quantity && row.quantity > 0 ? row.quantity : 1;
  const days = row.days && row.days > 0 ? row.days : 1;
  return {
    subcategory: row.subcategory,
    itemName: row.itemName,
    vendorId: row.vendorId ?? null,
    quantity: quantity.toFixed(2),
    days: days.toFixed(2),
    unitPriceCurrency: unitPriceColumns.currency,
    unitPriceForeignAmount: unitPriceColumns.foreignAmount,
    unitPriceFxRate: unitPriceColumns.fxRate,
    unitPriceAmountKrw: unitPriceColumns.amountKrw,
    executionCurrency: executionColumns.currency,
    executionForeignAmount: executionColumns.foreignAmount,
    executionFxRate: executionColumns.fxRate,
    executionAmountKrw: executionColumns.amountKrw,
    quoteAmountKrw,
    profitKrw,
    lineStatus: row.lineStatus ?? "not_started",
    note: row.note ? row.note : null,
    clientRemark: row.clientRemark ? row.clientRemark : null,
    midCategory: row.midCategory ? row.midCategory : null,
    majorCategory: row.majorCategory ? row.majorCategory : null,
  };
}

type QuoteLineWritePayload = ReturnType<typeof writePayload>;

const FIELD_COLUMNS: Record<QuoteLineField, readonly (keyof QuoteLineWritePayload & keyof QuoteLineRow)[]> = {
  subcategory: ["subcategory"],
  itemName: ["itemName"],
  vendorId: ["vendorId"],
  quantity: ["quantity"],
  days: ["days"],
  unitPrice: ["unitPriceCurrency", "unitPriceForeignAmount", "unitPriceFxRate", "unitPriceAmountKrw"],
  execution: ["executionCurrency", "executionForeignAmount", "executionFxRate", "executionAmountKrw"],
  lineStatus: ["lineStatus"],
  note: ["note"],
  clientRemark: ["clientRemark"],
  midCategory: ["midCategory"],
  majorCategory: ["majorCategory"],
};

// 07.1-13 S8: 로그 줄 전후 보기 — 비교 칸(QUOTE_LINE_FIELDS)만 싣고 sortOrder · version · id는 넣지 않는다. 단가 · 실행가는
// 네 열을 Money 글자 한 줄로, 거래처는 내부 id 그대로(상세가 「바뀜」 — 이름을 싣지 않는다).
function lineChangeView(source: QuoteLineRow | QuoteLineWritePayload, fields: readonly QuoteLineField[]): Record<string, unknown> {
  const view: Record<string, unknown> = {};
  for (const field of fields) {
    if (field === "unitPrice") {
      view[field] = moneyChangeText({
        currency: source.unitPriceCurrency,
        foreignAmount: source.unitPriceForeignAmount,
        fxRate: source.unitPriceFxRate,
        amountKrw: source.unitPriceAmountKrw,
      });
    } else if (field === "execution") {
      view[field] = moneyChangeText({
        currency: source.executionCurrency,
        foreignAmount: source.executionForeignAmount,
        fxRate: source.executionFxRate,
        amountKrw: source.executionAmountKrw,
      });
    } else {
      view[field] = source[FIELD_COLUMNS[field][0]!];
    }
  }
  return view;
}

// 07.1-13 S8: 로그 줄 순번 = 견적 표 번호 열(app/(app)/projects/[id]/quote-table.tsx `displayOrder` — 클라이언트 파일이라 가져올 수 없어
// 같은 규칙을 둔다): 종류(견적 줄 → 견적 외 비용 → 조정) 안정 정렬 뒤, 견적 줄은 소분류 · 나머지는 종류로 처음 나온 차례대로 묶는다.
const DISPLAY_KIND_ORDER: Record<QuoteLineKind, number> = { quote: 0, out_of_quote: 1, commission: 2, adjustment: 3 };

function displayNumbers(rows: readonly QuoteLineRow[]): Map<string, number> {
  const groups = new Map<string, QuoteLineRow[]>();
  for (const row of [...rows].sort((a, b) => DISPLAY_KIND_ORDER[lineKindOf(a)] - DISPLAY_KIND_ORDER[lineKindOf(b)])) {
    const key = lineKindOf(row) === "quote" ? `quote:${row.subcategory}` : lineKindOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return new Map([...groups.values()].flat().map((row, index) => [row.id, index + 1] as const));
}

// A-21 — DB 현재 값과 정규화된 쓰기 페이로드를 같은 표현끼리 비교한다(클라이언트 baseline을 믿지 않는다).
function changedFields(current: QuoteLineRow, payload: QuoteLineWritePayload): QuoteLineField[] {
  return QUOTE_LINE_FIELDS.filter((field) => FIELD_COLUMNS[field].some((column) => current[column] !== payload[column]));
}

// ENG-D10 재전송 판정 — 사용자 정의 필드도 값이 같아야 같은 줄이다(jsonb는 키 순서를 바꾼다).
function sameCustomFields(stored: unknown, next: Record<string, unknown>): boolean {
  const canonical = (value: Record<string, unknown>) => JSON.stringify(Object.keys(value).sort().map((key) => [key, value[key]]));
  return canonical((stored ?? {}) as Record<string, unknown>) === canonical(next);
}

// 07.5-03(eng B-4) — 값이 바뀐 추가 칸 키(오름차순 · 값 없음). 날짜는 저장값(ISO 글자)과 판정 결과(Date)를 같은 JSON 글자로 본다.
function changedCustomFieldKeys(stored: Record<string, unknown>, next: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(stored), ...Object.keys(next)]);
  return [...keys].filter((key) => JSON.stringify(stored[key]) !== JSON.stringify(next[key])).sort();
}

// 04-40 검토 SF-1 — quantity numeric(12,2)의 정수부 한계(db/schema/quote-lines.ts). 저장은 toFixed(2) 뒤 값이다.
// 07.2 D-7230 — days도 같은 numeric(12,2)라 같은 상수를 쓴다.
const QUANTITY_COLUMN_LIMIT = 1e10;

// EXP-14 — 실행가 음수는 견적 외 비용·조정 줄만 받는다.
export function quoteLineFormatErrors(input: QuoteLineWriteRow, rowIndex: number, kind: QuoteLineKind): CellFormatError[] {
  const errors: CellFormatError[] = [];
  if (input.quantity !== undefined && input.quantity <= 0) {
    errors.push({ rowIndex, rowId: input.id, field: "quantity", label: "수량", reason: "숫자 형식 오류 · 0보다 큰 수" });
  }
  if (input.quantity !== undefined && Number(input.quantity.toFixed(2)) >= QUANTITY_COLUMN_LIMIT) {
    errors.push({ rowIndex, rowId: input.id, field: "quantity", label: "수량", reason: "수량 상한 초과 · 수량 수정" });
  }
  if (input.quantity !== undefined && input.quantity > 0 && Number(input.quantity.toFixed(MAX_DECIMALS.quantity)) !== input.quantity) {
    errors.push({ rowIndex, rowId: input.id, field: "quantity", label: "수량", reason: numberInputRejectionReason("quantity", "precision") });
  }
  // 07.2 PU6(D-7230) — 일수는 수량과 같은 세 검사(같은 상한 상수).
  if (input.days !== undefined && input.days <= 0) {
    errors.push({ rowIndex, rowId: input.id, field: "days", label: "일수", reason: "숫자 형식 오류 · 0보다 큰 수" });
  }
  if (input.days !== undefined && Number(input.days.toFixed(2)) >= QUANTITY_COLUMN_LIMIT) {
    errors.push({ rowIndex, rowId: input.id, field: "days", label: "일수", reason: "일수 상한 초과 · 일수 수정" });
  }
  if (input.days !== undefined && input.days > 0 && Number(input.days.toFixed(MAX_DECIMALS.quantity)) !== input.days) {
    errors.push({ rowIndex, rowId: input.id, field: "days", label: "일수", reason: DAYS_PRECISION_REASON });
  }
  if ((input.clientRemark ?? "").length > CLIENT_REMARK_LIMIT) {
    errors.push({ rowIndex, rowId: input.id, field: "clientRemark", label: "고객 비고", reason: CLIENT_REMARK_TOO_LONG });
  }
  if ((input.midCategory ?? "").length > CATEGORY_LIMIT) {
    errors.push({ rowIndex, rowId: input.id, field: "midCategory", label: "중분류", reason: MID_CATEGORY_TOO_LONG });
  }
  if ((input.majorCategory ?? "").length > CATEGORY_LIMIT) {
    errors.push({ rowIndex, rowId: input.id, field: "majorCategory", label: "대분류", reason: MAJOR_CATEGORY_TOO_LONG });
  }
  // 07.2 D-7222 — 수수료 줄은 음수 단가(감액)를 받고, 원화만 받는다(조용히 환산하지 않는다).
  if (input.unitPrice.amount < 0 && kind !== "commission") {
    errors.push({ rowIndex, rowId: input.id, field: "unitPrice", label: "단가", reason: "숫자 형식 오류 · 12,400,000처럼" });
  }
  if (kind === "commission" && input.unitPrice.currency !== "KRW") {
    errors.push({ rowIndex, rowId: input.id, field: "unitPrice", label: "단가", reason: "숫자 형식 오류 · 12,400,000처럼" });
  }
  if (input.execution.amount < 0 && kind === "quote") {
    errors.push({ rowIndex, rowId: input.id, field: "execution", label: "실행가", reason: "숫자 형식 오류 · 12,400,000처럼" });
  }
  return errors;
}

const CELL_LABELS: Record<QuoteLineField, string> = {
  subcategory: "소분류",
  itemName: "항목",
  vendorId: "거래처",
  quantity: "수량",
  days: "일수",
  unitPrice: "단가",
  execution: "실행가",
  lineStatus: "상태",
  note: "내부 비고",
  clientRemark: "고객 비고",
  midCategory: "중분류",
  majorCategory: "대분류",
};

// UI-SPEC rev 5 `Error — 셀(금액 범위, 04-40 · DR-9)` — 계산값 상한은 수량·단가·일수 세 칸 모두(07.2 D-7230).
const QUOTE_AMOUNT_OVER = "견적가 상한 초과 · 수량 · 단가 · 일수 수정";
// quick 261002-3mx — 고를 수 없는 소분류(코드표에 없음 · 비활성 · 보관). 화면은 불러온 뒤 꺼진 분류를 아직 보일 수 있다.
const SUBCATEGORY_NOT_LISTED = "고를 수 없는 소분류 · 새로 고침";

// 04-40(엔지니어링 리뷰 B §2 · DR-9) — 단가·실행가를 한 규칙으로 정규화하고(거부는 그 칸의 셀 오류), 수량 × 단가의 계산
// 견적가가 저장 상한 밖이면 수량·단가 두 칸 오류. 쓰기 전에 판정해 PG 22003이 화면에 닿지 않는다. 수량·일수 칸이 이미 형식 오류면
// 곱할 값이 없으므로 견적가·차익 계산을 하지 않는다(자리 넘는 수량은 계산이 던진다 — 그 칸 오류 하나로 충분하다).
function normalizeLineMoney(row: QuoteLineWriteRow, rowIndex: number, factorsValid: boolean): { row: QuoteLineWriteRow; errors: CellFormatError[] } {
  const errors: CellFormatError[] = [];
  const normalize = (field: "unitPrice" | "execution") => {
    try {
      return normalizeMoneyInput(row[field]);
    } catch (error) {
      if (!(error instanceof MoneyInputError)) throw error;
      errors.push({ rowIndex, rowId: row.id, field, label: CELL_LABELS[field], reason: error.message });
      return row[field];
    }
  };
  const unitPrice = normalize("unitPrice");
  const execution = normalize("execution");
  if (!factorsValid) return { row: { ...row, unitPrice, execution }, errors };
  if (errors.length === 0 && !quoteAmountWithinBound(row.quantity, unitPrice, row.days)) {
    for (const field of ["quantity", "unitPrice", "days"] as const) {
      errors.push({ rowIndex, rowId: row.id, field, label: CELL_LABELS[field], reason: QUOTE_AMOUNT_OVER });
    }
  }
  // 04-40 검토 SF-1 — 차익(견적가 − 실행가)도 profit_krw 정수 컬럼 안이어야 한다(견적가 0 줄의 음수 실행가 하한 등).
  if (errors.length === 0 && !withinKrwColumn(computeQuoteLineAmounts({ ...row, unitPrice, execution }).profitKrw)) {
    errors.push({ rowIndex, rowId: row.id, field: "execution", label: CELL_LABELS.execution, reason: "차익 상한 초과 · 실행가 수정" });
  }
  return { row: { ...row, unitPrice, execution }, errors };
}

export type FxToRemember = { currency: Currency; rate: number };

// ② 트랜잭션 안 쓰기 단계의 결과 — 커밋 뒤 단계(투영·최근 환율 기억)의 입력.
export type WrittenQuoteLines = {
  projectStatus: string;
  approvedSeq: number | null;
  canWrite: boolean;
  canAdjust: boolean;
  activeRows: QuoteLineRow[];
  linkedDocuments: LinkedDocumentsByLine;
  fxToRemember: FxToRemember[];
};

// ② 트랜잭션 안(A-06 · OV-3 · A-21 · A-03 · B-01 · B-26 · D10 · ENG-D10) — 순서: (a) 프로젝트 행 배타 잠금
// (loadProjectForGate — 합성 저장에서는 재판정 뒤 새 행)과 연결 문서 (b) 줄 소속(고칠 줄·보관할 줄이 그 차수의
// 활성 줄인가)과 순서(`order` 집합) (c) 구조 판정(순서 이동·보관·새 줄·복제)과 줄마다 쓰기 페이로드를 먼저 만들어
// DB 현재 값과 비교한 바뀐 칸 (d) 버전 충돌·형식 오류·칸 게이트(바뀐 칸이 있는 줄만) — 게이트·소속 거부는
// denyWrite 한 지점에서 전부 거부, 형식·충돌은 로그 없이 전부 거부 (e) 쓰기 — 새 줄은 화면 id로 멱등 삽입(이미
// 있으면 재전송 판정), 기존 줄의 sort_order는 `order`가 있을 때만 다시 쓴다(version 그대로), 보관도 같은 tx
// (f) 행동 로그(같은 tx — 되돌린 저장은 로그도 없다) (g) 활성 줄 전체. 이 단계는 풀을 부르지 않는다 — 모든
// 리포지토리 호출이 tx를 받는다. 04-26의 줄 수 상한은 (d) 끝에서 실제로 새로 들어갈 줄 수를 센다.
// 06.2: 호출 전 가시성 판정 전제(post-gate) — 06.2-04 구조 테스트. 잠근 트랜잭션 안에서도 불려 전역 db 판정을 넣지 않는다.
export async function writeQuoteLinesInTx(
  viewer: Viewer,
  prepared: PreparedQuoteLineSave,
  input: QuoteLinesWriteInput,
  tx: DbOrTx,
  deps?: Partial<Pick<QuoteLineWriteDeps, "now" | "afterLock" | "recordAction">>,
): Promise<WrittenQuoteLines> {
  const recordAction = deps?.recordAction ?? defaultRecordAction;
  const { revisionId, projectId, lineCap, canWrite, canAdjust, vendorNamesVisible } = prepared;
  const archivedIds = [...new Set(input.archivedLineIds ?? [])];
  const lineIds = input.rows.map((row) => row.id);
  const denyIds = { projectId, revisionId, lineIds: [...lineIds, ...archivedIds] };

  // (a) 07.2-12(D7298-B (나)) — 자기 + 상대 프로젝트를 id 오름차순으로 잠근다.
  const locked = await lockProjectsForQuoteSave(viewer, projectId, prepared.counterpartIds, { now: deps?.now, tx, afterLock: deps?.afterLock }, { recordAction });
  const projectRow = locked.own;
  if (!projectRow) throw new RevisionNotFoundError("연결된 프로젝트 찾을 수 없음");
  // 04-40(B-01) — 현재 차수 재확인은 잠금 뒤 같은 tx로(단독 저장·합성 저장 공통). 아무것도 쓰기 전에 전부 거부한다.
  const latest = await repoFindLatestQuoteRevision(viewer, projectId, tx);
  if (latest?.id !== revisionId) denyWrite(viewer, CURRENT_REVISION_RULE, { projectId, revisionId }, new UserFacingError(STALE_REVISION));
  // 04-40(사용자 D7 · OV-1) — 승인 차수 축은 같은 tx로 읽은 현재 차수에서만 파생된다(따로 저장하지 않는다).
  const approvedSeq = latest.customerApprovedAt !== null ? latest.seq : null;
  // 07.5-03(D-7505 · D-7525 · T-04.5-44) — 추가 칸 입력 칸은 잠금 뒤 같은 tx로 한 번. 판정 집합은 화면 열 집합(앞 3개)이고,
  // 위조 키 판정은 정의 전체(knownKeys)다.
  const customInputs = await readCustomFieldInputs(viewer, { entity: QUOTE_LINE_ENTITY, valueInfoItem: "project.value" }, tx);
  const lineInputDefs = customFieldListColumns(customInputs.inputDefs);
  const customLabel = (key: string) => lineInputDefs.find((def) => def.key === key)?.label ?? key;
  const status = projectRow.status;
  const linkedDocuments = await linkedDocumentsByLine(viewer, revisionId, tx);
  const lineCtx = (lineId: string | null, lineKind: QuoteLineKind, change: ProjectLineEditCtx["change"]): ProjectLineEditCtx => {
    const firstLinked = lineId ? linkedDocuments.get(lineId)?.[0] : undefined;
    const actor = { lineKind, actorCanWrite: canWrite, actorCanAdjust: canAdjust, approvedSeq };
    return firstLinked
      ? { status, ...actor, hasLinkedDocuments: true, linkedDocumentNumber: firstLinked.number, linkedDocumentPaid: firstLinked.paid === true, change }
      : { status, ...actor, hasLinkedDocuments: false, change };
  };

  // 충돌 칸의 거래처 표시 — UUID가 아니라 이름. 이름을 볼 수 없는 사람에겐 이름도 id도 아닌 「다른 값」.
  // 거래처 칸이 실제로 충돌인 줄만 모아 한 번에 조회한다(잠금 중 조회는 많아야 1회).
  type ConflictCandidate = { rowId: string; baseline: QuoteLineBaseline | undefined; current: QuoteLineRow };
  const conflictsWithVendorNames = async (candidates: ConflictCandidate[]): Promise<CellConflict[]> => {
    const vendorShown = ({ baseline, current }: ConflictCandidate) =>
      vendorNamesVisible && baseline !== undefined && baseline.vendorId !== current.vendorId;
    const ids = [...new Set(candidates.filter(vendorShown).flatMap(({ current }) => (current.vendorId === null ? [] : [current.vendorId])))];
    const names = ids.length > 0 ? await repoFindVendorNamesByIds(viewer, ids, tx) : new Map<string, string>();
    return candidates.flatMap((candidate) => {
      const { rowId, baseline, current } = candidate;
      const label = !vendorShown(candidate)
        ? HIDDEN_CONFLICT_VALUE
        : current.vendorId === null
          ? "—"
          : (names.get(current.vendorId) ?? HIDDEN_CONFLICT_VALUE);
      return cellConflictsFor(rowId, baseline, current, label);
    });
  };

  // (b)
  const existingIds = [...new Set([...input.rows.filter((row) => !row.isNew).map((row) => row.id), ...archivedIds])];
  // Codex 리뷰 P1(PR #125) — 복제 원본은 요청에 없을 수 있다(바뀌지 않은 줄). 같은 차수 조회에 함께 읽어 거래처를 넘긴다.
  const sourceIds = [...new Set(input.rows.flatMap((row) => (row.isNew && row.duplicatedFrom ? [row.duplicatedFrom] : [])))].filter(
    (id) => !existingIds.includes(id),
  );
  const foundRows = await repoFindQuoteLinesByIds(viewer, [...existingIds, ...sourceIds], { revisionId }, tx);
  const currentById = new Map(foundRows.map((row) => [row.id, row] as const));
  const currentRows = foundRows.filter((row) => !sourceIds.includes(row.id));
  const activeBefore = await repoListQuoteLinesByRevision(viewer, revisionId, tx);
  const order = input.order
    ? orderChange(
        activeBefore.map((row) => row.id),
        input.order,
        { archivedIds, newIds: input.rows.filter((row) => row.isNew).map((row) => row.id) },
      )
    : null;

  // 07.2-12 — 판정을 지난 상대 쪽 쓰기((e) 끝에서 쓴다). 새 쌍의 id는 판정 때 정한다(자기 줄과 짝 줄이 나눠 갖는다).
  const partnerWrites: {
    write: PairWrite;
    pairId: string;
    counterpartRevisionId: string;
    partner: QuoteLineRow | null;
    source: QuoteLineWritePayload | null;
    money: ReturnType<typeof pairedMoneyColumns> | null;
  }[] = [];
  let denial = null as { rule: string; error: Error } | null;
  const deny = (rule: string, error: Error) => {
    denial ??= { rule, error };
  };
  // 07.2-12(D7298-B (다)) — 잠근 뒤 다시 읽은 상대 집합이 잠금 전과 다르면(그 사이 다른 사람이 쌍을 지웠다) 전부 거부.
  const counterpartsAfterLock = counterpartSet(
    input.rows.filter((row) => row.isNew),
    currentRows.filter((row) => row.archivedAt === null),
  ).filter((id) => id !== projectId);
  if (!sameIds(counterpartsAfterLock, prepared.counterpartIds)) deny(ADJUSTMENT_PAIR_RULE, new UserFacingError(ADJUSTMENT_PAIR_CHANGED));
  const missingSource = sourceIds.some((id) => !currentById.has(id));
  // Codex 리뷰 P2(PR #372) — 같은 줄 id가 한 요청에 두 번이면 새 조정 줄의 짝이 두 번 생긴다(삽입은 멱등이지만 짝 쓰기는 아니다).
  if (new Set(lineIds).size !== lineIds.length) deny(MEMBERSHIP_RULE, new UserFacingError(ORDER_MISMATCH));
  else if (currentRows.length !== existingIds.length || missingSource) deny(MEMBERSHIP_RULE, new UserFacingError(MEMBERSHIP_MISMATCH));
  else if (currentRows.some((row) => row.archivedAt !== null)) deny(MEMBERSHIP_RULE, new UserFacingError(ARCHIVED_LINE));
  else if (order === "mismatch") deny(MEMBERSHIP_RULE, new UserFacingError(ORDER_MISMATCH));

  // 구조 거부는 칸 오류가 아니라 게이트 이유 그대로 전체 거부한다.
  const judgeStructure = async (lineId: string | null, lineKind: QuoteLineKind, change: ProjectLineEditCtx["change"], extra?: Pick<ProjectLineEditCtx, "hasCardSideLinks">) => {
    const decision = await gate(projectRow, LINE_EDIT_RULE, { ...lineCtx(lineId, lineKind, change), ...extra });
    if (!decision.allowed) deny(LINE_EDIT_RULE, new GateBlockedError(decision.reason));
  };

  // (c)(d)
  const conflicts: CellConflict[] = [];
  const conflictCandidates: ConflictCandidate[] = [];
  const formatErrors: CellFormatError[] = [];
  const gateErrors: CellFormatError[] = [];
  // unchanged — DB 현재 값과 바뀐 칸이 없는 기존 줄(A-21). 쓰지 않는다(version·로그 그대로 — 완료 줄도 잠김 그대로).
  const planned: {
    input: QuoteLineWriteRow;
    kind: QuoteLineKind;
    payload: QuoteLineWritePayload;
    customFields: Record<string, unknown>;
    /** 07.5-03(eng B-4) — 기존 줄에서 값이 바뀐 추가 칸 키(오름차순). 갱신 set · 행동 로그 키만. */
    customFieldKeys: string[];
    unchanged: boolean;
    // 07.1-13 S8: 로그 줄 전후용 — 잠금 뒤 읽은 현재 행과 그 행 대비 바뀐 칸.
    current: QuoteLineRow | undefined;
    changed: QuoteLineField[];
  }[] = [];

  if (!denial) {
    if (order === "reorder") {
      await judgeStructure(null, "quote", { kind: "reorder" });
      // 04-13 검토 S3 — 조정 줄은 고정 순서(구조 판정 reorder 불가): 남는 기존 줄 사이의 자리가 바뀐 조정 줄이 있으면 거부.
      const keptIds = activeBefore.map((row) => row.id).filter((id) => !archivedIds.includes(id));
      const keptSet = new Set(keptIds);
      const keptInOrder = input.order!.filter((id) => keptSet.has(id));
      // 04-23 검토 S-1 — 화면은 조정 줄을 늘 맨 아래 그룹으로 그린다: 조정 줄끼리의 순서를 지킨 채 맨 아래로 모이는 순서는 이동이 아니다.
      const adjustmentIds = new Set(activeBefore.filter((row) => lineKindOf(row) === "adjustment").map((row) => row.id));
      const isAdjustment = (id: string) => adjustmentIds.has(id);
      const adjustmentsBefore = keptIds.filter(isAdjustment);
      const adjustmentsAfter = keptInOrder.filter(isAdjustment);
      const atTail = keptInOrder.slice(keptInOrder.length - adjustmentsAfter.length).every(isAdjustment);
      const movedAdjustment = adjustmentsBefore.find(
        (id, index) => adjustmentsAfter[index] !== id || (!atTail && keptIds.indexOf(id) !== keptInOrder.indexOf(id)),
      );
      if (movedAdjustment) await judgeStructure(movedAdjustment, "adjustment", { kind: "reorder" });
    }
    // 06-07(N-3) — 보관하는 줄이 있을 때만 그 줄 사슬의 카드 쪽 연결(보관 안 된 카드 사용 · `신청됨` 구매 요청)을 같은 tx로 한 번 읽는다.
    const cardSide = archivedIds.length > 0 ? await repoFindLineLinks(viewer, archivedIds, tx) : new Map<string, never>();
    for (const id of archivedIds) {
      const archived = currentById.get(id);
      const links = cardSide.get(id);
      const hasCardSideLinks = links !== undefined && links.cardUsages.length + links.purchaseRequests.length > 0;
      if (archived) await judgeStructure(id, lineKindOf(archived), { kind: "archive", quoteAmountZero: archived.quoteAmountKrw === 0 }, { hasCardSideLinks });
    }

    // 04-26 · ENG-D10 — 요청의 새 줄 id 중 그 차수에 이미 있는 줄(응답을 잃은 재전송). 상한 판정과 소분류 판정이 같이 본다.
    const newIds = input.rows.filter((row) => row.isNew).map((row) => row.id);
    const presentById = new Map((await repoFindQuoteLinesByIds(viewer, newIds, { revisionId }, tx)).map((row) => [row.id, row] as const));
    // 261006 「바뀔 때만 막기」 — 거래처 갈래(협력사 · 둘 다)는 새로 고르거나 바꾼 값만 본다.
    // UUID는 표기(대소문자)와 무관하게 같은 값이라 소문자로 맞춰 찾고 비교한다(DB가 돌려주는 id도 소문자 · PR #175 Codex).
    const requestedVendorIds = [...new Set([...input.rows, ...foundRows].flatMap((row) => (row.vendorId ? [row.vendorId.toLowerCase()] : [])))];
    const vendorKinds = await repoFindVendorKindsByIds(viewer, requestedVendorIds, tx);

    for (const [rowIndex, received] of input.rows.entries()) {
      // 04-13 — 판정·저장이 보는 종류: 기존 줄은 잠근 tx로 다시 읽은 DB 행, 새 줄만 요청 값(없으면 quote).
      const current = received.isNew ? undefined : currentById.get(received.id);
      // /review 적대 검토 — 가려진 채 그린 줄은 그 사이 거래처가 보이게 바뀌었어도 거래처를 본 적이 없다.
      const shown = prepared.vendorShown && !received.vendorHidden ? received : keepHiddenVendor(received, current, currentById);
      const requested = keepOmittedStored(shown, current);
      const resolved = resolveLineKind(requested, current && lineKindOf(current));
      if (resolved === null) deny(LINE_EDIT_RULE, new UserFacingError(KIND_CHANGED));
      const kind = resolved ?? lineKindOf(current!);
      const pairError = pairRequestError({
        projectId,
        isNew: received.isNew === true,
        kind,
        counterpartProjectId: received.counterpartProjectId,
        storedCounterpartProjectId: current?.counterpartProjectId ?? null,
      });
      if (pairError) deny(ADJUSTMENT_PAIR_RULE, new UserFacingError(pairError));
      const kindRow = normalizeForKind(requested, kind);
      const lineFormatErrors = quoteLineFormatErrors(kindRow, rowIndex, kind);
      formatErrors.push(...lineFormatErrors);
      // quick 261002-3mx — 견적 줄의 소분류는 고를 수 있는 코드이거나 저장된 값 그대로다(기존 줄 · 재전송한 새 줄). 복제한 새 줄은 새 입력.
      const storedSubcategory = (current ?? (received.isNew ? presentById.get(received.id) : undefined))?.subcategory;
      if (kind === "quote" && !prepared.selectableSubcategories.has(kindRow.subcategory) && kindRow.subcategory !== storedSubcategory) {
        formatErrors.push({ rowIndex, rowId: kindRow.id, field: "subcategory", label: CELL_LABELS.subcategory, reason: SUBCATEGORY_NOT_LISTED });
      }
      // 같은 기준 — 저장된 거래처는 그 사이 갈래가 바뀌어도 그대로 저장(기존 연결 유지). 복제한 새 줄은 원본 줄 거래처가
      // 저장된 값이다(프로젝트 복사의 출처 클라이언트와 같은 기준 · 거래처가 가려진 계급의 복제도 막히지 않는다).
      const duplicatedSource = received.isNew && received.duplicatedFrom ? currentById.get(received.duplicatedFrom) : undefined;
      const storedVendorId = (current ?? (received.isNew ? (presentById.get(received.id) ?? duplicatedSource) : undefined))?.vendorId ?? null;
      const vendorId = kindRow.vendorId?.toLowerCase();
      const vendorKind = vendorId ? vendorKinds.get(vendorId) : undefined;
      if (vendorId && vendorId !== storedVendorId && vendorKind && !servesSide(vendorKind, "supplier")) {
        formatErrors.push({ rowIndex, rowId: kindRow.id, field: "vendorId", label: CELL_LABELS.vendorId, reason: NOT_SUPPLIER_VENDOR });
      }
      // 07.5-03(D-7505 · D-7506 · D-7507) — 기존 줄이 추가 칸을 싣지 않으면 저장값 그대로. 그 밖은 create(새 줄) · update(기존 줄)
      // 판정 — 칸 오류는 cf_<key> 셀 오류로, 정의에 없는 키는 거부 한 지점(write.denied)으로.
      const storedCustomFields = (current?.customFields ?? {}) as Record<string, unknown>;
      let customFields = storedCustomFields;
      let customFieldsRejected = false;
      if (received.isNew || kindRow.customFields !== undefined) {
        try {
          customFields = resolveCustomFieldsWrite({
            mode: received.isNew ? "create" : "update",
            inputDefs: lineInputDefs,
            knownKeys: customInputs.knownKeys,
            stored: storedCustomFields,
            submitted: kindRow.customFields ?? {},
          });
        } catch (error) {
          if (error instanceof UnknownCustomFieldKeyError) {
            deny(LINE_EDIT_RULE, error);
            continue;
          }
          if (!(error instanceof CustomFieldsInvalidError)) throw error;
          customFieldsRejected = true;
          for (const [key, reason] of Object.entries(error.fieldErrors)) {
            formatErrors.push({ rowIndex, rowId: kindRow.id, field: `cf_${key}`, label: customLabel(key), reason });
          }
        }
      }
      const factorsValid = !lineFormatErrors.some((cell) => cell.field === "quantity" || cell.field === "days");
      const money = normalizeLineMoney(kindRow, rowIndex, factorsValid);
      if (money.errors.length > 0 || !factorsValid) {
        formatErrors.push(...money.errors);
        continue;
      }
      if (customFieldsRejected) continue;
      const row = money.row;
      const payload = writePayload(row);
      const customFieldKeys = current ? changedCustomFieldKeys(storedCustomFields, customFields) : [];
      const entry = { input: row, kind, payload, customFields, customFieldKeys, unchanged: false, current, changed: [] as QuoteLineField[] };
      planned.push(entry);

      if (row.isNew) {
        const insert = { kind: "insert", quoteCellsZero: quoteCellsZero(row) } as const;
        await judgeStructure(null, kind, row.duplicatedFrom ? { kind: "duplicate" } : insert);
        // 04-40(OV-1) — 승인 차수의 복제도 새 줄이다: 견적 칸이 0이 아니면 합계를 바꾼다.
        if (row.duplicatedFrom && approvedSeq !== null) await judgeStructure(null, kind, insert);
        continue;
      }

      if (row.version === undefined) {
        throw new UserFacingError("버전 정보 필요 · 새로 고침");
      }
      if (!current) continue; // (b)가 이미 막았다.
      if (current.version !== row.version) {
        conflictCandidates.push({ rowId: row.id, baseline: row.baseline, current });
      }

      // 바뀐 칸마다 판정해 칸 오류로 싣는다(이유 = 표 위 한 줄과 같은 문자열). 바뀐 칸이 없으면 게이트를 부르지 않는다.
      const changed = changedFields(current, payload);
      entry.unchanged = changed.length === 0 && customFieldKeys.length === 0;
      entry.changed = changed;
      // 04-40(GAP 1) — 기준은 잠금 뒤 같은 tx로 읽은 행의 견적가(페이로드 baseline이 아니다).
      const quoteAmountUnchanged = payload.quoteAmountKrw === current.quoteAmountKrw;
      for (const field of changed) {
        const decision = await gate(projectRow, LINE_EDIT_RULE, lineCtx(row.id, kind, { kind: "update", fields: [field], quoteAmountUnchanged }));
        if (!decision.allowed) gateErrors.push({ rowIndex, rowId: row.id, field, label: CELL_LABELS[field], reason: decision.reason });
      }
      // 07.5-03(D-7517) — 추가 칸 편집 규칙은 내부 비고와 같다: 바뀐 추가 칸이 있으면 note 판정을 한 번(note가 이미 바뀌었으면 위에서 봤다).
      if (customFieldKeys.length > 0 && !changed.includes("note")) {
        const decision = await gate(projectRow, LINE_EDIT_RULE, lineCtx(row.id, kind, { kind: "update", fields: ["note"], quoteAmountUnchanged }));
        const [firstKey] = customFieldKeys;
        if (!decision.allowed && firstKey !== undefined) gateErrors.push({ rowIndex, rowId: row.id, field: `cf_${firstKey}`, label: customLabel(firstKey), reason: decision.reason });
      }
    }
    conflicts.push(...(await conflictsWithVendorNames(conflictCandidates)));
    if (gateErrors.length > 0) deny(LINE_EDIT_RULE, new SaveRejectedError(conflicts, [...formatErrors, ...gateErrors]));

    // 04-26(D-86 · A-36 · ENG-D10) — 잠금 뒤 센 활성 줄 − 이번에 보관할 활성 줄 + 실제로 새로 들어갈 줄(그 차수에 이미
    // 있는 id는 응답을 잃은 재전송이라 새 줄이 아니다). 뒤에 온 저장은 앞 저장이 커밋한 줄까지 센다.
    const newLines = newIds.filter((id) => !presentById.has(id)).length;
    const archivingActive = archivedIds.filter((id) => currentById.get(id)?.archivedAt === null).length;
    const capCtx: QuoteLineCapCtx = { newLines, countAfter: activeBefore.length - archivingActive + newLines, cap: lineCap };
    const capDecision = await gate(projectRow, LINE_CAP_RULE, capCtx);
    if (!capDecision.allowed) deny(LINE_CAP_RULE, new GateBlockedError(capDecision.reason));

    // 07.2-12(D7298-B · D-7300) — 쌍 쓰기 판정: 어느 쪽이든 완료면 거부, 상대 쪽은 상대의 잠근 행 · 현재 차수로 줄 편집 · 줄 수 상한을 지난다.
    const counterpartOf = new Map(input.rows.flatMap((row) => (row.isNew && row.counterpartProjectId ? [[row.id, row.counterpartProjectId] as const] : [])));
    const pairWrites = planPairWrites({
      inserted: planned
        .filter((entry) => entry.input.isNew && !presentById.has(entry.input.id))
        .map((entry) => ({ id: entry.input.id, counterpartProjectId: counterpartOf.get(entry.input.id) })),
      updated: planned.flatMap((entry) =>
        entry.current && !entry.unchanged
          ? [{ id: entry.input.id, adjustmentPairId: entry.current.adjustmentPairId, counterpartProjectId: entry.current.counterpartProjectId, changed: entry.changed }]
          : [],
      ),
      archived: archivedIds.flatMap((id) => {
        const row = currentById.get(id);
        return row ? [{ id, adjustmentPairId: row.adjustmentPairId, counterpartProjectId: row.counterpartProjectId }] : [];
      }),
    });
    const touched = new Set([
      ...pairWrites.map((write) => write.counterpartProjectId),
      ...planned.flatMap((entry) => (entry.current?.counterpartProjectId && !entry.unchanged ? [entry.current.counterpartProjectId] : [])),
    ]);
    if (touched.size > 0 && (pairLocked(projectRow.status) || [...touched].some((id) => pairLocked(locked.counterparts.get(id)?.status ?? "")))) {
      deny(ADJUSTMENT_PAIR_RULE, new UserFacingError(ADJUSTMENT_PAIR_LOCKED));
    }
    for (const counterpartId of touched) {
      const counterpart = locked.counterparts.get(counterpartId);
      const counterpartLatest = counterpart ? await repoFindLatestQuoteRevision(viewer, counterpartId, tx) : undefined;
      if (!counterpart || !counterpartLatest) {
        deny(ADJUSTMENT_PAIR_RULE, new UserFacingError(ADJUSTMENT_PAIR_NOT_VISIBLE));
        continue;
      }
      // 보관 여부는 잠근 행으로 다시 본다(자기 프로젝트의 ledger.ts 잠금 뒤 판정과 같은 자리) — 보관된 프로젝트에 짝 줄을 쓰지 않는다.
      if (counterpart.archivedAt !== null) {
        deny(ADJUSTMENT_PAIR_RULE, new UserFacingError(ADJUSTMENT_PAIR_ARCHIVED));
        continue;
      }
      const counterpartCtx = (change: ProjectLineEditCtx["change"]): ProjectLineEditCtx => ({
        status: counterpart.status,
        lineKind: "adjustment",
        actorCanWrite: false,
        actorCanAdjust: canAdjust,
        approvedSeq: counterpartLatest.customerApprovedAt !== null ? counterpartLatest.seq : null,
        hasLinkedDocuments: false,
        change,
      });
      const writes = pairWrites.filter((write) => write.counterpartProjectId === counterpartId);
      for (const write of writes) {
        const partner = write.kind === "insert" ? null : await repoFindPairLine(viewer, write.pairId, write.lineId, tx);
        if (write.kind !== "insert" && (!partner || partner.archivedAt !== null || partner.revisionId !== counterpartLatest.id)) {
          deny(ADJUSTMENT_PAIR_RULE, new UserFacingError(ADJUSTMENT_PAIR_CHANGED));
          continue;
        }
        const source = planned.find((entry) => entry.input.id === write.lineId)?.payload ?? null;
        const change: ProjectLineEditCtx["change"] =
          write.kind === "insert"
            ? { kind: "insert", quoteCellsZero: true }
            : write.kind === "sync"
              ? { kind: "update", fields: ["itemName", "execution"], quoteAmountUnchanged: true }
              : { kind: "archive", quoteAmountZero: partner?.quoteAmountKrw === 0 };
        const decision = await gate(counterpart, LINE_EDIT_RULE, counterpartCtx(change));
        if (!decision.allowed) deny(LINE_EDIT_RULE, new GateBlockedError(decision.reason));
        let money: ReturnType<typeof pairedMoneyColumns> | null = null;
        if (source) {
          try {
            money = pairedMoneyColumns(source);
          } catch (error) {
            if (!(error instanceof MoneyInputError)) throw error;
            const rowIndex = input.rows.findIndex((row) => row.id === write.lineId);
            formatErrors.push({ rowIndex, rowId: write.lineId, field: "execution", label: CELL_LABELS.execution, reason: error.message });
          }
        }
        partnerWrites.push({
          write,
          pairId: write.kind === "insert" ? randomUUID() : write.pairId,
          counterpartRevisionId: counterpartLatest.id,
          partner,
          source,
          money,
        });
      }
      const inserts = writes.filter((write) => write.kind === "insert").length;
      if (inserts > 0) {
        const archives = writes.filter((write) => write.kind === "archive").length;
        const activeCount = await repoCountActiveLinesByRevision(viewer, counterpartLatest.id, tx);
        const counterpartCap: QuoteLineCapCtx = { newLines: inserts, countAfter: activeCount - archives + inserts, cap: lineCap };
        const counterpartCapDecision = await gate(counterpart, LINE_CAP_RULE, counterpartCap);
        if (!counterpartCapDecision.allowed) deny(LINE_CAP_RULE, new GateBlockedError(counterpartCapDecision.reason));
      }
    }
  }

  // B-26 — 게이트·소속 거부의 한 지점(운영 로그 write.denied, 금액 없음). 뒤 플랜의 규칙도 이 지점을 지난다.
  if (denial) denyWrite(viewer, denial.rule, denyIds, denial.error);
  if (conflicts.length > 0 || formatErrors.length > 0) throw new SaveRejectedError(conflicts, formatErrors);

  // (e)
  const position = input.order ? new Map(input.order.map((id, index) => [id, index] as const)) : null;
  let nextSortOrder = activeBefore.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;
  const fxToRemember: FxToRemember[] = [];
  // 실제로 쓴 것(삽입·갱신·순서·보관)이 없으면 로그도 남기지 않는다 — 재전송 no-op은 아무것도 하지 않는다.
  let wrote = false;
  const insertedIds = new Set<string>();
  // 07.1-13 S8: 실제로 쓴 줄의 전후(새 줄 · 고친 줄 · 보관한 줄). 순번은 쓰기가 끝난 뒤 표시 순서로 붙인다.
  const writtenChanges: { id: string; name: string; archived: boolean; changes: Record<string, [unknown, unknown]>; customFieldKeys?: string[] }[] = [];

  for (const { input: row, kind, payload, customFields, customFieldKeys, unchanged, current, changed } of planned) {
    // D-71 — 환율 칸을 실제로 고친 저장에서만 그 통화의 최근 환율을 기억한다(커밋 뒤 — 트랜잭션을 연 쪽이).
    if (payload.unitPriceCurrency !== "KRW" && row.unitPriceFxRateTouched) {
      fxToRemember.push({ currency: payload.unitPriceCurrency, rate: Number(payload.unitPriceFxRate) });
    }

    if (row.isNew) {
      const sortOrder = position?.get(row.id) ?? nextSortOrder;
      const pair = partnerWrites.find((entry) => entry.write.kind === "insert" && entry.write.lineId === row.id);
      const pairColumns = pair ? { adjustmentPairId: pair.pairId, counterpartProjectId: pair.write.counterpartProjectId } : {};
      const inserted = await repoInsertQuoteLineIfAbsent(viewer, { id: row.id, revisionId, sortOrder, ...payload, lineKind: kind, customFields, ...pairColumns }, tx);
      if (inserted) {
        wrote = true;
        insertedIds.add(row.id);
        writtenChanges.push({ id: row.id, name: payload.itemName, archived: false, changes: buildChanges({}, lineChangeView(payload, QUOTE_LINE_FIELDS)) });
        if (!position) nextSortOrder += 1;
        continue;
      }
      // ENG-D10 — 이미 있는 id: 같은 차수의 활성 줄이고 값이 같으면 응답을 잃은 재전송(no-op), 값이 다르면 불일치,
      // 다른 차수·보관된 줄이면 소속 거부.
      const stored = await repoFindQuoteLineById(viewer, row.id, tx);
      if (!stored || stored.revisionId !== revisionId || stored.archivedAt !== null) {
        denyWrite(viewer, MEMBERSHIP_RULE, denyIds, new UserFacingError(MEMBERSHIP_MISMATCH));
      }
      if (stored.lineKind !== kind || changedFields(stored, payload).length > 0 || !sameCustomFields(stored.customFields, customFields)) {
        denyWrite(viewer, REPLAY_RULE, denyIds, new UserFacingError(REPLAY_MISMATCH));
      }
      continue;
    }

    if (unchanged) continue;
    // input.version은 위 판정에서 undefined가 아님을 이미 확인했다.
    // 07.5-03(D-7506 · D-7520) — 추가 칸은 바뀐 줄만 set에 싣는다(version 비교 · +1 그대로).
    const updated = await repoUpdateQuoteLineIfVersionMatches(viewer, row.id, row.version!, { revisionId }, customFieldKeys.length > 0 ? { ...payload, customFields } : payload, tx);
    if (!updated) {
      // 사전 판정과 실제 쓰기 사이의 드문 경합 — 같은 구조화 오류로 거부한다(아직 커밋 전이라 전체가 되돌아간다).
      // 04-28 — 같은 트랜잭션에서 서버 현재 행을 다시 읽어, 실제로 달라진 칸만 서버 값·버전으로 싣는다.
      const [current] = await repoFindQuoteLinesByIds(viewer, [row.id], { revisionId }, tx);
      if (!current) throw new UserFacingError(MEMBERSHIP_MISMATCH);
      const raceConflicts = await conflictsWithVendorNames([{ rowId: row.id, baseline: row.baseline, current }]);
      throw new SaveRejectedError(raceConflicts.length > 0 ? raceConflicts : cellConflictsFor(row.id, undefined, current, HIDDEN_CONFLICT_VALUE), []);
    }
    wrote = true;
    // 조건 UPDATE가 성공했으면 잠금 뒤 읽은 current가 덮인 값 그대로다(version이 같았다).
    if (current) {
      writtenChanges.push({
        id: row.id,
        name: payload.itemName,
        archived: false,
        changes: buildChanges(lineChangeView(current, changed), lineChangeView(payload, changed)),
        ...(customFieldKeys.length > 0 ? { customFieldKeys } : {}),
      });
    }
  }

  if (position) {
    const moved = activeBefore.filter((row) => position.has(row.id) && position.get(row.id) !== row.sortOrder);
    await repoSetQuoteLineSortOrders(viewer, revisionId, moved.map((row) => ({ id: row.id, sortOrder: position.get(row.id)! })), tx);
    if (moved.length > 0) wrote = true;
  }

  // D-56 · A-04 — 삭제는 같은 트랜잭션의 보관이다.
  const archivedCount = await repoArchiveQuoteLines(viewer, { ids: archivedIds, revisionId, archivedBy: viewer.id, archivedAt: new Date() }, tx);
  if (archivedCount !== archivedIds.length) throw new UserFacingError(ARCHIVED_LINE);
  if (archivedCount > 0) wrote = true;
  for (const id of archivedIds) {
    const archived = currentById.get(id);
    if (archived) writtenChanges.push({ id, name: archived.itemName, archived: true, changes: buildChanges(lineChangeView(archived, QUOTE_LINE_FIELDS), {}) });
  }

  // 07.2-12(D7298-B · D-7300) — 상대 쪽 짝 줄: 같은 트랜잭션에서 만들고 · 따라 고치고 · 보관한다. 짝 쓰기 한 건마다 상대 차수에
  // 행동 로그 한 건(detail의 adjustmentPairId가 그 쌍 하나를 가리킨다 — 같은 상대에 쌍이 둘이면 두 건).
  // 재전송한 새 줄(자기 줄이 이미 있었다)은 짝도 이미 있다. 판정 뒤 짝이 달라졌으면(잠금 아래라 드물다) 전부 되돌린다.
  // 로그에는 자기 쪽과 같은 lineChanges 원소(07.1-13 S8)를 싣는다 — 순번은 상대 차수 화면 번호(보관한 짝은 쓰기 전 번호)라
  // 짝을 보관하는 상대 차수는 쓰기 전 활성 줄을 먼저 읽고, 로그는 짝 쓰기를 다 끝낸 뒤 남긴다(같은 tx).
  const counterpartBefore = new Map<string, QuoteLineRow[]>();
  for (const { write, counterpartRevisionId } of partnerWrites) {
    if (write.kind === "archive" && !counterpartBefore.has(counterpartRevisionId)) {
      counterpartBefore.set(counterpartRevisionId, await repoListQuoteLinesByRevision(viewer, counterpartRevisionId, tx));
    }
  }
  const partnerLogs: { counterpartRevisionId: string; pairId: string; change: (typeof writtenChanges)[number] }[] = [];
  for (const { write, pairId, counterpartRevisionId, partner, source, money } of partnerWrites) {
    let partnerChange: (typeof writtenChanges)[number];
    if (write.kind === "insert") {
      if (!insertedIds.has(write.lineId) || !source || !money) continue;
      const counterpartActive = await repoListQuoteLinesByRevision(viewer, counterpartRevisionId, tx);
      const inserted = await repoInsertQuoteLineIfAbsent(
        viewer,
        {
          id: randomUUID(),
          revisionId: counterpartRevisionId,
          sortOrder: counterpartActive.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1,
          ...source,
          ...money,
          vendorId: null,
          note: null,
          clientRemark: null,
          lineStatus: "not_started",
          lineKind: "adjustment",
          customFields: {},
          adjustmentPairId: pairId,
          counterpartProjectId: projectId,
        },
        tx,
      );
      if (!inserted) throw new UserFacingError(ADJUSTMENT_PAIR_CHANGED);
      partnerChange = { id: inserted.id, name: inserted.itemName, archived: false, changes: buildChanges({}, lineChangeView(inserted, QUOTE_LINE_FIELDS)) };
    } else if (write.kind === "sync") {
      if (!partner || !source || !money) continue;
      const updated = await repoUpdateQuoteLineIfVersionMatches(
        viewer,
        partner.id,
        partner.version,
        { revisionId: counterpartRevisionId },
        {
          subcategory: partner.subcategory,
          itemName: source.itemName,
          vendorId: partner.vendorId,
          quantity: partner.quantity,
          days: partner.days,
          ...money,
          lineStatus: partner.lineStatus,
          note: partner.note,
          clientRemark: partner.clientRemark,
          midCategory: partner.midCategory,
          majorCategory: partner.majorCategory,
        },
        tx,
      );
      if (!updated) throw new UserFacingError(ADJUSTMENT_PAIR_CHANGED);
      partnerChange = {
        id: partner.id,
        name: updated.itemName,
        archived: false,
        changes: buildChanges(lineChangeView(partner, QUOTE_LINE_FIELDS), lineChangeView(updated, QUOTE_LINE_FIELDS)),
      };
    } else {
      if (!partner) continue;
      const count = await repoArchiveQuoteLines(viewer, { ids: [partner.id], revisionId: counterpartRevisionId, archivedBy: viewer.id, archivedAt: new Date() }, tx);
      if (count !== 1) throw new UserFacingError(ADJUSTMENT_PAIR_CHANGED);
      partnerChange = { id: partner.id, name: partner.itemName, archived: true, changes: buildChanges(lineChangeView(partner, QUOTE_LINE_FIELDS), {}) };
    }
    partnerLogs.push({ counterpartRevisionId, pairId, change: partnerChange });
  }
  const counterpartAfter = new Map<string, QuoteLineRow[]>();
  for (const { counterpartRevisionId, pairId, change } of partnerLogs) {
    let after = counterpartAfter.get(counterpartRevisionId);
    if (!after) {
      after = await repoListQuoteLinesByRevision(viewer, counterpartRevisionId, tx);
      counterpartAfter.set(counterpartRevisionId, after);
    }
    const no = displayNumbers(change.archived ? counterpartBefore.get(counterpartRevisionId)! : after).get(change.id) ?? 0;
    const lineChange: LineChange = { id: change.id, kind: "quote", no, name: change.name === "" ? null : change.name, changes: change.changes };
    await recordAction(
      viewer,
      {
        actionType: "document_update",
        entity: QUOTE_LINE_ENTITY,
        entityId: counterpartRevisionId,
        detail: {
          ...(change.archived ? { lineIds: [change.id], archivedLineIds: [change.id] } : { lineIds: [change.id] }),
          counterpartProjectId: projectId,
          adjustmentPairId: pairId,
          ...(Object.keys(change.changes).length > 0 ? { lineChanges: [lineChange] } : {}),
        },
      },
      { tx },
    );
  }

  // (g) 엔지 리뷰 A §2 P2 — 결과는 차수의 활성 줄 전체(표시 순서). 07.1-13: 로그 줄 순번이 이 줄들로 정해지므로 로그 앞에서 읽는다(같은 tx).
  const activeRows = await repoListQuoteLinesByRevision(viewer, revisionId, tx);
  // 07.1-13 S8: 순번 = 저장 뒤 화면 번호(보관한 줄은 저장 전 화면 번호). 줄 하나 = 원소 하나, 바뀐 칸이 없으면 원소가 없다.
  const activeNo = displayNumbers(activeRows);
  const beforeNo = displayNumbers(activeBefore);
  // 원소 차례: 남은 줄(순번 순) → 보관한 줄(순번 순).
  const lineChanges: LineChange[] = [false, true].flatMap((archived) =>
    writtenChanges
      .filter((line) => line.archived === archived && (Object.keys(line.changes).length > 0 || (line.customFieldKeys?.length ?? 0) > 0))
      .map((line) => ({
        id: line.id,
        kind: "quote" as const,
        no: (archived ? beforeNo : activeNo).get(line.id) ?? 0,
        name: line.name === "" ? null : line.name,
        changes: line.changes,
        ...(line.customFieldKeys ? { customFieldKeys: line.customFieldKeys } : {}),
      }))
      .sort((a, b) => a.no - b.no),
  );

  // (f) 엔지 리뷰 A §1 P2 — 같은 tx(합성 저장이 뒤에서 거부되면 이 로그도 되돌아간다).
  if (wrote) await recordAction(
    viewer,
    {
      actionType: "document_update",
      entity: QUOTE_LINE_ENTITY,
      entityId: revisionId,
      detail: {
        ...(archivedIds.length > 0 ? { lineIds, archivedLineIds: archivedIds } : { lineIds }),
        ...(lineChanges.length > 0 ? { lineChanges } : {}),
      },
    },
    { tx },
  );

  return {
    projectStatus: status,
    approvedSeq,
    canWrite,
    canAdjust,
    activeRows,
    linkedDocuments,
    fxToRemember,
  };
}

// ③ 커밋 뒤 — 최근 환율 기억(편의 기억 — 실패해도 저장은 끝났다, 오류 로그만).
export async function rememberFxAfterCommit(
  entries: FxToRemember[],
  remember: typeof defaultRememberFxRate = defaultRememberFxRate,
): Promise<void> {
  for (const entry of entries) {
    try {
      await remember(entry.currency, entry.rate);
    } catch {
      log.error("fx.remember_failed", { currency: entry.currency });
    }
  }
}

// ③ 커밋 뒤 — projectMany 투영(ENG-D3 ②). 셀 단계는 트랜잭션 전에 읽은 두 권한으로(04-13 — 입구는 둘 중 하나).
// 06-13(N-3) — `cardSideFacts`는 일괄 저장(ledger)이 커밋 뒤 읽어 넘긴다(화면은 이 응답 줄로 다시 그린다 — 상세 페이지 읽기와 같은 값).
export async function finishQuoteLineSave(
  viewer: Viewer,
  written: WrittenQuoteLines,
  cardSideFacts?: QuoteLineListCtx["cardSideFacts"],
): Promise<SaveQuoteLinesResult> {
  return {
    lines: await projectLines(
      viewer,
      written.activeRows,
      { status: written.projectStatus, canWrite: written.canWrite, canAdjust: written.canAdjust, approvedSeq: written.approvedSeq, cardSideFacts },
      written.linkedDocuments,
    ),
  };
}

// 04-12(A-19 · OV-2) — 보관함의 견적 줄 복원. 저장과 같은 규칙(project.line-edit `restore`)을 한 트랜잭션에서
// 지난다: 트랜잭션 전에 권한과 줄·차수의 프로젝트(바뀌지 않는 사실)를 읽고, 안에서 프로젝트 행을 잠근 뒤 줄을 다시
// 읽어 판정 → 보관 해제 → 복원 로그. 이미 복원된 줄은 아무것도 하지 않는다(범용 복원과 같은 멱등).
export async function restoreQuoteLine(
  viewer: Viewer,
  id: string,
  deps?: Partial<Pick<QuoteLineWriteDeps, "can" | "now" | "afterLock" | "recordAction">>,
): Promise<{ restored: boolean }> {
  const canFn = deps?.can ?? defaultCan;
  // 04-13(OV-2 · D-83) — 입구는 저장과 같은 두 권한 중 하나. 보관된 줄의 종류로 게이트가 가른다(조정 줄은 조정 권한만).
  const [canWrite, canAdjust] = await Promise.all([canFn(viewer, PROJECTS_MENU, "write"), canFn(viewer, ADJUSTMENT_MENU, "write")]);
  if (!canWrite && !canAdjust) throw new ForbiddenError("견적 줄 복원 권한 없음");
  const line = await repoFindQuoteLineById(viewer, id);
  const revision = line ? await repoFindQuoteRevisionById(viewer, line.revisionId) : null;
  if (!line || !revision) throw new RevisionNotFoundError("대상 찾을 수 없음");
  // 06.2(Pitfall 1): 줄 → 차수 → 프로젝트 범위. 범위 밖 줄은 없는 줄과 같은 문구.
  // 07.3-01 Q5: 저장과 같은 갈래 — 원래 범위 밖은 조정 쓰기 키로 넓힌 범위 안일 때 조정 줄만(canWrite 거짓).
  const inWriteScope = await canOpenRevision(viewer, line.revisionId, "write");
  if (!inWriteScope && !(canAdjust && (await canOpenRevision(viewer, line.revisionId, ADJUSTMENT_OP)))) throw new RevisionNotFoundError("대상 찾을 수 없음");
  const recordAction = deps?.recordAction ?? defaultRecordAction;
  // 04-26(A-19 · ENG-D3 ①) — 상한 값은 트랜잭션 전에 읽는다. 복원도 줄 하나를 더하는 것이라 같은 상한을 지난다.
  const lineCap = await getSettingValue(QUOTE_LINE_MAX_PER_REVISION);
  // 07.2-12(D7298-B · 07.2 D-7307) — 쌍 줄 복원은 짝도 함께: 상대는 조정 쓰기 행 범위 안이어야 한다(상대는 바뀌지 않는 칸).
  const counterpartId = line.adjustmentPairId ? line.counterpartProjectId : null;
  const pairDenyIds = { projectId: revision.projectId, revisionId: line.revisionId, lineIds: [id] };
  if (counterpartId && !(canAdjust && (await canOpenProject(viewer, counterpartId, ADJUSTMENT_OP)))) {
    denyWrite(viewer, ADJUSTMENT_PAIR_RULE, pairDenyIds, new UserFacingError(ADJUSTMENT_PAIR_NOT_VISIBLE));
  }

  return withTransaction(async (tx) => {
    const locked = await lockProjectsForQuoteSave(
      viewer,
      revision.projectId,
      counterpartId ? [counterpartId] : [],
      { now: deps?.now, tx, afterLock: deps?.afterLock },
      { recordAction },
    );
    const projectRow = locked.own;
    // 07.2-17 /review #1: 보관된 프로젝트의 줄은 하나씩 되살리지 않는다 — 보관함 권한자도 같다(프로젝트를 되살리면 같은 시각 줄이 함께 돌아온다).
    if (!projectRow || projectRow.archivedAt !== null) throw new RevisionNotFoundError("연결된 프로젝트 찾을 수 없음");
    const current = await repoFindQuoteLineById(viewer, id, tx);
    if (!current || current.revisionId !== line.revisionId) throw new UserFacingError(MEMBERSHIP_MISMATCH);
    // quick 261002-4jn — 이미 활성(낡은 화면 · 동시 복원의 뒤 사람)은 로그 없이 「이미 복원됨」.
    if (current.archivedAt === null) return { restored: false };
    const counterpart = counterpartId ? locked.counterparts.get(counterpartId) : undefined;
    if (counterpartId && (!counterpart || pairLocked(projectRow.status) || pairLocked(counterpart.status))) {
      denyWrite(viewer, ADJUSTMENT_PAIR_RULE, pairDenyIds, new UserFacingError(ADJUSTMENT_PAIR_LOCKED));
    }
    if (counterpart && counterpart.archivedAt !== null) {
      denyWrite(viewer, ADJUSTMENT_PAIR_RULE, pairDenyIds, new UserFacingError(ADJUSTMENT_PAIR_ARCHIVED));
    }

    const firstLinked = (await linkedDocumentsByLine(viewer, current.revisionId, tx)).get(id)?.[0];
    // 04-40(OV-2 · B-01) — 잠금 뒤 같은 tx로 읽은 현재 차수: 이전 차수 줄은 되살리지 않고, 승인 차수는 합계를 바꾸는 복원을 막는다.
    const latest = await repoFindLatestQuoteRevision(viewer, revision.projectId, tx);
    const approvedSeq = latest?.customerApprovedAt ? latest.seq : null;
    const change = { kind: "restore", quoteAmountZero: current.quoteAmountKrw === 0 } as const;
    const actor = { lineKind: lineKindOf(current), actorCanWrite: canWrite && inWriteScope, actorCanAdjust: canAdjust, approvedSeq };
    const ctx: ProjectLineEditCtx = firstLinked
      ? { status: projectRow.status, ...actor, hasLinkedDocuments: true, linkedDocumentNumber: firstLinked.number, linkedDocumentPaid: firstLinked.paid === true, change }
      : { status: projectRow.status, ...actor, hasLinkedDocuments: false, change };
    const decision = latest?.id !== current.revisionId ? { allowed: false, reason: PAST_REVISION_RESTORE } : await gate(projectRow, LINE_EDIT_RULE, ctx);
    if (!decision.allowed) {
      denyWrite(viewer, LINE_EDIT_RULE, { projectId: revision.projectId, revisionId: current.revisionId, lineIds: [id] }, new GateBlockedError(decision.reason));
    }
    const activeCount = await repoCountActiveLinesByRevision(viewer, current.revisionId, tx);
    const capDecision = await gate(projectRow, LINE_CAP_RULE, { newLines: 1, countAfter: activeCount + 1, cap: lineCap } satisfies QuoteLineCapCtx);
    if (!capDecision.allowed) {
      denyWrite(viewer, LINE_CAP_RULE, { projectId: revision.projectId, revisionId: current.revisionId, lineIds: [id] }, new GateBlockedError(capDecision.reason));
    }

    // 짝 줄 — 보관돼 있으면 상대의 잠근 행 · 현재 차수로 같은 규칙(줄 편집 restore · 줄 수 상한)을 지나 함께 되살린다.
    const partner = counterpart && current.adjustmentPairId ? await repoFindPairLine(viewer, current.adjustmentPairId, id, tx) : null;
    if (counterpart && partner && partner.archivedAt !== null) {
      const counterpartLatest = await repoFindLatestQuoteRevision(viewer, counterpart.id, tx);
      const partnerIds = { projectId: counterpart.id, revisionId: partner.revisionId, lineIds: [partner.id] };
      const partnerDecision =
        counterpartLatest?.id !== partner.revisionId
          ? { allowed: false, reason: PAST_REVISION_RESTORE }
          : await gate(counterpart, LINE_EDIT_RULE, {
              status: counterpart.status,
              lineKind: "adjustment",
              actorCanWrite: false,
              actorCanAdjust: canAdjust,
              approvedSeq: counterpartLatest.customerApprovedAt ? counterpartLatest.seq : null,
              hasLinkedDocuments: false,
              change: { kind: "restore", quoteAmountZero: partner.quoteAmountKrw === 0 },
            } satisfies ProjectLineEditCtx);
      if (!partnerDecision.allowed) denyWrite(viewer, LINE_EDIT_RULE, partnerIds, new GateBlockedError(partnerDecision.reason));
      const partnerCount = await repoCountActiveLinesByRevision(viewer, partner.revisionId, tx);
      const partnerCap = await gate(counterpart, LINE_CAP_RULE, { newLines: 1, countAfter: partnerCount + 1, cap: lineCap } satisfies QuoteLineCapCtx);
      if (!partnerCap.allowed) denyWrite(viewer, LINE_CAP_RULE, partnerIds, new GateBlockedError(partnerCap.reason));
    }

    if (!(await repoRestoreQuoteLineRow(viewer, id, tx))) throw new UserFacingError(MEMBERSHIP_MISMATCH);
    await recordAction(viewer, { actionType: "restore", entity: QUOTE_LINE_ENTITY, entityId: id }, { tx });
    if (partner && partner.archivedAt !== null) {
      if (!(await repoRestoreQuoteLineRow(viewer, partner.id, tx))) throw new UserFacingError(ADJUSTMENT_PAIR_CHANGED);
      await recordAction(
        viewer,
        { actionType: "restore", entity: QUOTE_LINE_ENTITY, entityId: partner.id, detail: { adjustmentPairId: current.adjustmentPairId } },
        { tx },
      );
    }
    return { restored: true };
  });
}

// 06-07(O-8 · X-6) — 카드 사용 등록 트랜잭션 안에서 견적 외 비용 줄 하나를 현재 차수 끝에 만든다(견적가 0 · 실행가 = 카드 공급가).
// tx를 받는 리포지토리만 부른다(06-03 tx 규약) — 권한 · 현재 차수 · 완료 판정은 호출자의 사전 조회와 잠근 뒤 `project.line-edit`가 끝냈다.
// 06.2: 호출 전 가시성 판정 전제(post-gate) — 06.2-04 구조 테스트. 잠근 트랜잭션 안에서도 불려 전역 db 판정을 넣지 않는다.
export async function createOutOfQuoteLine(
  viewer: Viewer,
  input: { revisionId: string; itemName: string; executionKrw: number },
  tx: DbOrTx,
): Promise<QuoteLineRow> {
  const active = await repoListQuoteLinesByRevision(viewer, input.revisionId, tx);
  const sortOrder = active.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;
  const zero = moneyToColumns({ currency: "KRW", amount: 0, fxRate: 1 });
  const execution = moneyToColumns({ currency: "KRW", amount: input.executionKrw, fxRate: 1 });
  const row = await repoInsertQuoteLineIfAbsent(
    viewer,
    {
      revisionId: input.revisionId,
      sortOrder,
      subcategory: "out_of_quote",
      itemName: input.itemName,
      quantity: "1",
      unitPriceCurrency: zero.currency,
      unitPriceForeignAmount: zero.foreignAmount,
      unitPriceFxRate: zero.fxRate,
      unitPriceAmountKrw: zero.amountKrw,
      executionCurrency: execution.currency,
      executionForeignAmount: execution.foreignAmount,
      executionFxRate: execution.fxRate,
      executionAmountKrw: execution.amountKrw,
      quoteAmountKrw: 0,
      profitKrw: profit(0, moneyFromRow({ currency: "KRW", foreignAmount: null, fxRate: execution.fxRate, amountKrw: execution.amountKrw })),
      lineStatus: "not_started",
      lineKind: "out_of_quote",
    },
    tx,
  );
  if (!row) throw new UserFacingError(MEMBERSHIP_MISMATCH);
  return row;
}

// PROJ-02·D-65·D-66·UX-04 — 단독 배치 저장. 세 단계를 차례로 부른다(합성 저장은 domain/projects/ledger.ts가
// 같은 세 단계를 자기 트랜잭션 순서 안에서 부른다).
export async function saveQuoteLines(
  viewer: Viewer,
  revisionId: string,
  input: QuoteLinesWriteInput,
  deps?: Partial<QuoteLineWriteDeps>,
): Promise<SaveQuoteLinesResult> {
  const prepared = await prepareQuoteLineSave(viewer, revisionId, deps, input);
  const written = await withTransaction((tx) => writeQuoteLinesInTx(viewer, prepared, input, tx, deps));
  await rememberFxAfterCommit(written.fxToRemember, deps?.rememberFxRate);
  return finishQuoteLineSave(viewer, written);
}
