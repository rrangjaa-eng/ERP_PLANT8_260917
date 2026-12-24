import { z } from "zod";
import type { Viewer } from "@/domain/viewer";
import { UserFacingError } from "@/lib/actions/user-facing-error";
import { isUniqueViolation } from "@/lib/pg-errors";
import { withTransaction } from "@/lib/db-transaction";
import { isCalendarDate, seoulToday } from "@/lib/dates";
import { DATE_FORMAT_ERROR, expenseDraftFieldsSchema, requestedPaymentErrors, TEAM_EXPENSE_KINDS, type RequestedPaymentCheck, type TeamExpenseKind } from "@/domain/expenses/draft-fields";
import { formatForeignAmount, formatFxRate, formatKrw } from "@/lib/format-number";
import { can, ForbiddenError } from "@/domain/permissions/can";
import { project } from "@/domain/permissions/project";
import { listExpenseEvidenceSignals } from "@/domain/expenses/evidence-signals";
import { duplicateScopeKinds } from "@/domain/evidence/upload-checks";
import { loadActorTeamScope } from "@/domain/projects/status";
import { canWriteExpenseOnProject } from "@/domain/expenses/write-gate";
import { projectRowScope } from "@/domain/projects/visibility";
import type { RowScope } from "@/domain/permissions/scope-for";
import { getSettingValue, getSimpleSettingValues } from "@/domain/settings/registry";
import {
  APPROVAL_ROUTE_EXPENSE_SELF_APPROVAL,
  APPROVAL_ROUTE_EXPENSE_STEP1_ENABLED,
  APPROVAL_ROUTE_EXPENSE_STEP1_ROLE_ID,
  APPROVAL_ROUTE_EXPENSE_STEP1_SCOPE,
  APPROVAL_ROUTE_EXPENSE_STEP1_ORG_UNIT_ID,
  APPROVAL_ROUTE_EXPENSE_STEP2_ENABLED,
  APPROVAL_ROUTE_EXPENSE_STEP2_ROLE_ID,
  APPROVAL_ROUTE_EXPENSE_STEP2_SCOPE,
  APPROVAL_ROUTE_EXPENSE_STEP2_ORG_UNIT_ID,
  APPROVAL_ROUTE_EXPENSE_STEP3_ENABLED,
  APPROVAL_ROUTE_EXPENSE_STEP3_ROLE_ID,
  APPROVAL_ROUTE_EXPENSE_STEP3_SCOPE,
  APPROVAL_ROUTE_EXPENSE_STEP3_ORG_UNIT_ID,
  APPROVAL_ROUTE_EXPENSE_STEP4_ENABLED,
  APPROVAL_ROUTE_EXPENSE_STEP4_ROLE_ID,
  APPROVAL_ROUTE_EXPENSE_STEP4_SCOPE,
  APPROVAL_ROUTE_EXPENSE_STEP4_ORG_UNIT_ID,
  EVIDENCE_PREPAID_DUE_DAYS,
  PAYMENT_METHOD_EVIDENCE_PAIRS,
  PROJECT_CUSTOMER_APPROVAL_GATE,
  PURCHASE_ONLINE_VENDOR_NAME,
} from "@/domain/settings/keys";
import {
  ApprovalConflictError,
  REJECT_REASON_EMPTY_MESSAGE,
  REJECT_REASON_MAX,
  REJECT_REASON_TOO_LONG_MESSAGE,
  loadActionLogGate,
  prepareSubmission,
  recordActionInTx,
  registerDocumentKind,
  resubmitDocument,
  submitDocument,
  withdrawDocument,
  type ApprovalDeps,
  type RouteConfig,
  type RouteSettingDefs,
} from "@/domain/approvals";
import { buildConflictMessage, buildLateUndoMessage, buildResubmittedMessage } from "@/domain/approvals/conflict-message";
import { hasPriorApproval, type ApprovalStatus } from "@/domain/approvals/route";
import { visible } from "@/domain/permissions/visible";
import { findApprovalGraphByDocument, type ApprovalGraph } from "@/repositories/approvals";
import type { DescribeDeps, DocumentSummary, RouteConfigStep } from "@/domain/approvals/kinds";
import { gate, GateBlockedError } from "@/domain/rules/gate";
import { taxRuleSchema } from "@/domain/code-tables/tax-rule";
import { cardDualLinkDecision, linePaidLockDecision, type CardDualLinkCtx, type ExpenseLinePaidLockCtx } from "@/domain/rules/register";
import { moneyFromRow, moneyToColumns, remainingForInstallments, sameAmountOn, type Money } from "@/domain/money";
import { CURRENCIES, recentFxRate } from "@/domain/money/currency";
import { allocateDocumentNumber, allocateExpenseNumber, loadDocumentNumberFormat, loadExpenseNumberFormat } from "@/domain/document-numbering";
import { teamAtDate } from "@/domain/org";
import { formatKstTime } from "@/domain/holidays/business-day";
import { loadPaySchedules, loadPayScheduleConfig, type LoadedPaySchedule, type PayScheduleSource } from "@/domain/payments/pay-schedule-load";
import { payOffWeekdayText, payRuleLine, type PayScheduleConfig } from "@/domain/payments/pay-schedule";
import { computeExpenseTax, snapshotSupplyDiffers, storedTaxResult, taxDriftText, taxLineText, type ExpenseTaxResult } from "@/domain/expenses/tax";
import { buildExpenseDetailRows } from "@/domain/expenses/detail";
import { BANK_TRANSFER_PAYMENT_METHOD, documentPayee, hasUsableAccount, PAYEE_ACCOUNT_MISSING_FIXABLE, type ExpensePayee } from "@/domain/expenses/payee";
import { canSeeExpense, EXPENSE_DOCUMENT_KIND, ExpenseNotFoundError } from "@/domain/expenses/access";
import { isPostHocSubmitted } from "@/domain/expenses/post-hoc";
import { evidenceSourcesOf } from "@/domain/evidence/has-evidence";
import { fileVisibilityFor, PRIVATE_EVIDENCE_SHEET_NOTICE } from "@/domain/evidence/private-files";
import { recheckEvidenceConfirmation } from "@/domain/evidence-reviews";
import { expenseRouteDocTeamId } from "@/domain/expenses/route-doc";
import { expenseLineDoor, installmentSeqFor, type ExpenseLineDoor, type ExpenseLineDoorState } from "@/domain/expenses/line-door";
import { resolveLinkedDocumentsByLineage, type LineageLine } from "@/domain/quotes/lineage";
import { resolveLineDoor, type LineDoorKind } from "@/domain/quotes/line-door";
import {
  buildExpenseSubmitContext,
  INACTIVE_EVIDENCE_TYPE,
  INACTIVE_PAYMENT_METHOD,
  methodEvidencePairsOf,
  nextActionTarget,
  PREPAID_REASON_REQUIRED,
  PROJECT_COMPLETED,
  TAX_UNAVAILABLE,
  type ExpenseSubmitFacts,
  type ExpenseSubmitTarget,
} from "@/domain/expenses/gate";
import type { DbOrTx } from "@/repositories/document-counters";
import {
  EXPENSE_DETAIL_DTO_SPEC,
  EXPENSE_DOCUMENT_DTO_SPEC,
  EXPENSE_NEW_DEFAULTS_DTO_SPEC,
  EXPENSE_PREVIEW_DTO_SPEC,
  type ExpenseDetailDto,
  type ExpenseDocumentDto,
  type ExpenseNewDefaultsDto,
  type ExpensePreviewDto,
} from "@/domain/expenses/dto";
import { listCodeItems } from "@/repositories/code-tables";
import { AUTO_DETACH_REASONS, countLiveLinksByOwners, detachLiveLinksForOwner, listEarliestIssuedOnForExpenses, listLiveLinksWithRecords } from "@/repositories/evidence-record-links";
import { listAliveByOwners, markOwnerFilesRemoved, restoreOwnerFilesRemovedAt } from "@/repositories/files";
import { findProjectById, findProjectInScope, lockProjectForWrite, type ProjectRow } from "@/repositories/projects";
import { listLiveMemberProjectIds } from "@/repositories/project-members";
import { findLatestQuoteRevision, findQuoteRevisionById, listLatestQuoteRevisionsByProjects, type QuoteRevisionRow } from "@/repositories/quote-revisions";
import { findQuoteLineById, listLineageLinesByProjects, listQuoteLinesByRevision, type QuoteLineRow } from "@/repositories/quote-lines";
import { findExpenseDocFacts, findLineLinks, findLineVendorNames, listExpenseDocFacts, lockQuoteLines } from "@/repositories/quote-line-links";
import { findUserById, findUserNamesByIds } from "@/repositories/users";
import { findVendorById, findVendorNamesByIds } from "@/repositories/vendors";
import {
  closeExpenseRow,
  listClosedInstallmentsByLines,
  findDeletedDraftById,
  findDraftByLineAndDrafter,
  findExpenseApprovalInstance,
  findExpenseApprovalStatus,
  findExpenseById,
  findExpenseByIdempotencyKey,
  findPayeeAccountPresence,
  insertDraftIfAbsent,
  insertTeamDraftIfAbsent,
  listDraftsByLines,
  listExpenseSummaries,
  listNumberedByLines,
  lockExpenseForUpdate,
  restoreDraft,
  saveSubmissionSnapshot,
  setExpenseNumber,
  softDeleteDraft,
  updateDraftIfVersion,
  type ExpenseDraftFields,
  type ExpenseRow,
  type ExpenseSummaryRow,
  type NumberedLineExpense,
} from "@/repositories/expenses";

export type { ExpenseDocumentDto, ExpenseDraftDto, ExpenseNewDefaultsDto, ExpensePreviewDto } from "@/domain/expenses/dto";

// 05-03(EXP-01 · EXP-14): 지출결의 — 결재 모듈에 문서 종류로 등록되고 제출은 같은 결재 엔진(domain/approvals)을 지난다.
// 결재 모듈은 이 파일을 import하지 않는다(app/(app)/document-kinds.ts가 적재를 일으킨다).

// 종류 키 — 04.1 연차 "leave"와 같은 영어 소문자 단수 관례, 설정 키 approval_route.expense.*와 같은 낱말. 보임 판정(access.ts)이 정본을 갖는다.
export { EXPENSE_DOCUMENT_KIND, canSeeExpense, ExpenseNotFoundError };

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_IN_CURRENT_REVISION = "견적 줄이 현재 차수에 없음 · 견적 줄 바꾸기";
const NO_VENDOR = "거래처 없음 · 거래처 고르기";
const NUMBERED_SAME_PROJECT_ONLY = "번호 있는 문서 · 같은 프로젝트 줄만";
const ACTIVE_STATUSES = new Set(["submitted", "in_review", "approved"]);
// 05-09: 번호를 받은 뒤에도 기안자가 고쳐 같은 번호로 다시 제출하는 결재 상태(종류 등록 resubmitFrom과 같은 둘).
const EDITABLE_STATUSES: ReadonlySet<string> = new Set(["rejected", "withdrawn"]);
const IN_PROGRESS_STATUSES: ReadonlySet<string> = new Set(["submitted", "in_review"]);
const NO_TEAM_AT_USAGE_DATE = "사용일에 소속 팀 없음 · 사용일 고치기";
const SUPPLY_EMPTY = "공급가액 비어 있음 · 공급가액 적기";
export const SUPPLY_ZERO = "공급가액이 0 · 0보다 크게";

// 05-07 팀 비용 종류 — 화면 글자(값 목록은 칸 스키마 모듈 draft-fields.ts).
export { TEAM_EXPENSE_KINDS, type TeamExpenseKind };
export const TEAM_EXPENSE_KIND_LABELS: Record<TeamExpenseKind, string> = { lost_bid: "미수주 비용", team_overhead: "팀 관리비" };

function teamKindLabel(kind: string | null): string | null {
  return kind && kind in TEAM_EXPENSE_KIND_LABELS ? TEAM_EXPENSE_KIND_LABELS[kind as TeamExpenseKind] : null;
}

// 프로젝트 · 견적 줄 없이 팀 이름으로 올리는 문서(EXP-08).
function isTeamCostRow(row: Pick<ExpenseRow, "projectId" | "quoteLineId">): boolean {
  return row.projectId === null && row.quoteLineId === null;
}

// 칸 오류 — 회차 상한 초과(게이트가 아니라 공급가액 칸 아래 한 줄).
export class ExpenseFieldError extends UserFacingError {
  constructor(
    readonly field: "supplyAmount" | "usageDate" | "prepaidReason" | "requestedPaymentDate" | "requestedPaymentReason",
    message: string,
  ) {
    super(message);
  }
}

// 버전 충돌 — 시각은 행의 updated_at 서울 HH:MM.
export class ExpenseConflictError extends UserFacingError {
  constructor(savedAt: Date) {
    super(`${formatKstTime(savedAt)}에 다른 곳에서 저장됨 · 새로 고침`);
  }
}

// 05-09 늦은 되돌리기 거부 — 문구(화면이 그대로 쓴다)와 함께 처리자 이름(approval.value를 볼 수 없으면 null) · 시각 · 상태를 구조로 싣는다.
export type ExpenseUndoRefusal = { actorName: string | null; at: Date; status: string };

export class ExpenseUndoRefusedError extends UserFacingError {
  constructor(
    message: string,
    readonly detail: ExpenseUndoRefusal,
  ) {
    super(message);
  }
}

// 05-09: 기안자가 고칠 수 있는 문서 = 기안자 ∧ (번호 없음(작성 중) 또는 결재 상태 ∈ {반려, 회수}). 저장 · 미리보기 · 줄 · 거래처 바꾸기가 같은 판정을 쓴다.
// 06-28: 종결 문서는 어떤 경로로도 다시 열리지 않는다(되돌림 없음).
export function isEditableByDrafter(viewerId: string, row: Pick<ExpenseRow, "drafterId" | "number" | "closedAt">, approvalStatus: string | null): boolean {
  if (row.drafterId !== viewerId || row.closedAt !== null) return false;
  return row.number === null || (approvalStatus !== null && EDITABLE_STATUSES.has(approvalStatus));
}

// 고칠 수 있는 내 문서 하나(아니면 없는 문서). 결재 상태는 번호가 있을 때만 읽는다.
async function findEditableExpense(viewer: Viewer, expenseId: string): Promise<ExpenseRow> {
  const row = UUID_SHAPE.test(expenseId) ? await findExpenseById(viewer, expenseId) : null;
  if (!row) throw new ExpenseNotFoundError();
  const status = row.number === null ? null : await findExpenseApprovalStatus(viewer, { documentKind: EXPENSE_DOCUMENT_KIND, documentId: row.id });
  if (!isEditableByDrafter(viewer.id, row, status)) throw new ExpenseNotFoundError();
  return row;
}

// 문서에 붙일 수 있는 거래처 — 있고 숨김 · 보관이 아닌 것(아니면 없는 문서). 팀 비용 문서의 거래처 고르기 · 저장이 같은 판정을 쓴다.
async function usableVendor(viewer: Viewer, vendorId: string) {
  const vendor = UUID_SHAPE.test(vendorId) ? await findVendorById(viewer, vendorId) : null;
  if (!vendor || vendor.hidden || vendor.archivedAt !== null) throw new ExpenseNotFoundError();
  return vendor;
}

// 06.5 D-6517(V12 후보): 문서에 붙일 수 있는 직원 — 있고 보관 아님 ∧ (퇴사일 없음 ∨ 퇴사일 > 오늘 KST). 후보 질의(listPayeeUserCandidates)와 같은 판정이고
// 쓸 수 없는 거래처와 같은 결(없는 문서). 옛은 퇴사일이 있으면 날짜와 무관하게 뺐다(O: server/src/expenses.ts:2385-2386) — 퇴사 예정자 정산 때문에 넓혔다.
async function usablePayeeUser(viewer: Viewer, userId: string, now?: Date) {
  const user = await findUserById(viewer, userId);
  if (!user || user.archivedAt !== null || (user.resignationDate !== null && user.resignationDate <= seoulToday(now))) throw new ExpenseNotFoundError();
  return user;
}

// 06.5 D-6517 · 결정 맥락 16: 지급처는 거래처 또는 직원 하나 — 칸 저장 · 첫 저장에서 한쪽이 차면 다른 쪽을 비운다(DB 체크 expenses_payee_one_check 앞에서).
// 둘 다 차 있으면 없는 문서(옛 expenses_payee_one과 같은 결, O: db/schema/010_tables.sql:1765).
function withOnePayee(fields: ExpenseDraftFields): ExpenseDraftFields {
  if (fields.vendorId && fields.payeeUserId) throw new ExpenseNotFoundError();
  if (fields.vendorId) return { ...fields, payeeUserId: null };
  if (fields.payeeUserId) return { ...fields, vendorId: null };
  return fields;
}

// ── 결재선 설정 17키 · 종류 등록 ─────────────────────────────────────────

export const EXPENSE_ROUTE_SETTINGS: RouteSettingDefs = {
  selfApproval: APPROVAL_ROUTE_EXPENSE_SELF_APPROVAL,
  steps: [
    {
      enabled: APPROVAL_ROUTE_EXPENSE_STEP1_ENABLED,
      roleId: APPROVAL_ROUTE_EXPENSE_STEP1_ROLE_ID,
      scope: APPROVAL_ROUTE_EXPENSE_STEP1_SCOPE,
      orgUnitId: APPROVAL_ROUTE_EXPENSE_STEP1_ORG_UNIT_ID,
    },
    {
      enabled: APPROVAL_ROUTE_EXPENSE_STEP2_ENABLED,
      roleId: APPROVAL_ROUTE_EXPENSE_STEP2_ROLE_ID,
      scope: APPROVAL_ROUTE_EXPENSE_STEP2_SCOPE,
      orgUnitId: APPROVAL_ROUTE_EXPENSE_STEP2_ORG_UNIT_ID,
    },
    {
      enabled: APPROVAL_ROUTE_EXPENSE_STEP3_ENABLED,
      roleId: APPROVAL_ROUTE_EXPENSE_STEP3_ROLE_ID,
      scope: APPROVAL_ROUTE_EXPENSE_STEP3_SCOPE,
      orgUnitId: APPROVAL_ROUTE_EXPENSE_STEP3_ORG_UNIT_ID,
    },
    {
      enabled: APPROVAL_ROUTE_EXPENSE_STEP4_ENABLED,
      roleId: APPROVAL_ROUTE_EXPENSE_STEP4_ROLE_ID,
      scope: APPROVAL_ROUTE_EXPENSE_STEP4_SCOPE,
      orgUnitId: APPROVAL_ROUTE_EXPENSE_STEP4_ORG_UNIT_ID,
    },
  ],
};

const EXPENSE_ROUTE_DEFS = [
  APPROVAL_ROUTE_EXPENSE_SELF_APPROVAL,
  ...EXPENSE_ROUTE_SETTINGS.steps.flatMap((step) => [step.enabled, step.roleId, step.scope, step.orgUnitId]),
];

function required<T>(value: T | undefined, key: string): T {
  if (value === undefined) throw new Error(`결재선 설정 '${key}' 값 없음`);
  return value;
}

// 17키를 getSimpleSettingValues 한 번(SELECT 한 문장)으로 — 연차 로더와 같은 규칙(기본값 없는 org_unit_id 행이 없으면 "").
export async function loadExpenseRouteConfig(deps?: Parameters<typeof getSimpleSettingValues>[1]): Promise<RouteConfig> {
  const values = await getSimpleSettingValues(EXPENSE_ROUTE_DEFS, deps);
  const byKey = new Map(EXPENSE_ROUTE_DEFS.map((def, i) => [def.key, values[i]]));
  const read = <T>(def: { key: string }): T | undefined => byKey.get(def.key) as T | undefined;
  const steps: RouteConfigStep[] = EXPENSE_ROUTE_SETTINGS.steps.map((step) => ({
    enabled: required(read<boolean>(step.enabled), step.enabled.key),
    roleId: required(read<string>(step.roleId), step.roleId.key),
    scope: required(read<RouteConfigStep["scope"]>(step.scope), step.scope.key),
    orgUnitId: read<string>(step.orgUnitId) ?? "",
  }));
  const selfApproval = required(read<RouteConfig["selfApproval"]>(APPROVAL_ROUTE_EXPENSE_SELF_APPROVAL), APPROVAL_ROUTE_EXPENSE_SELF_APPROVAL.key);
  return { selfApproval, steps };
}

// 인스턴스 없음 → 작성 중, 있으면 04.1 낱말.
const STATUS_WORDS: Record<string, string> = {
  submitted: "결재 중",
  in_review: "결재 중",
  approved: "승인",
  rejected: "반려",
  withdrawn: "회수",
};

function statusWordFor(status: string | null): string {
  return status ? (STATUS_WORDS[status] ?? status) : "작성 중";
}

function supplyMoney(row: Pick<ExpenseRow, "supplyCurrency" | "supplyForeignAmount" | "supplyFxRate" | "supplyAmountKrw">): Money | null {
  if (row.supplyAmountKrw === null) return null;
  return moneyFromRow({ currency: row.supplyCurrency, foreignAmount: row.supplyForeignAmount, fxRate: row.supplyFxRate, amountKrw: row.supplyAmountKrw });
}

// 07 D-715 · D-704: 지출결의 DTO의 지급 예정일 = 유효 예정일(07-01 로더 — 행 묶음 한 번). 자동값은 읽을 때 셈하고 저장하지 않는다.
type ExpenseSchedules = { schedules: Map<string, LoadedPaySchedule>; cfg: PayScheduleConfig };

export async function loadExpenseSchedules(viewer: Viewer, rows: readonly PayScheduleSource[], now: Date = new Date()): Promise<ExpenseSchedules> {
  const [schedules, cfg] = await Promise.all([loadPaySchedules(viewer, rows, { today: seoulToday(now), now }), loadPayScheduleConfig()]);
  return { schedules, cfg };
}

export function scheduleOf(loaded: ExpenseSchedules, id: string): LoadedPaySchedule {
  const schedule = loaded.schedules.get(id);
  if (!schedule) throw new Error(`지급 일정 없음: ${id}`);
  return schedule;
}

// 07 P1 · B-P1-3: 세금 기준일 사슬의 「지급 예정일」 자리 = 유효 예정일 — computeExpenseTax 호출처 넷(목록 차이 · 제출 스냅숏 · 미리보기 · 상세 차이)이
// 같은 로더 값을 넘겨 승인 스냅숏 세액 = 지급 때 세액이 된다(domain/expenses/tax.ts는 그대로).
// 07.1-16(E-P1-11): 「증빙일」 자리도 같은 로더가 읽은 붙은 증빙 가장 이른 발행일을 함께 얹는다.
function withEffectiveDate<Row extends { id: string; scheduledPaymentDate: string | null }>(
  row: Row,
  loaded: ExpenseSchedules,
): Row & { earliestEvidenceIssuedOn: string | null } {
  const schedule = scheduleOf(loaded, row.id);
  return { ...row, scheduledPaymentDate: schedule.payDate, earliestEvidenceIssuedOn: schedule.earliestEvidenceIssuedOn };
}

type PaymentFields = Pick<
  ExpenseDocumentDto,
  "scheduledPaymentDate" | "scheduledPaymentManual" | "autoPaymentDate" | "paymentPushReason" | "paymentRuleLine" | "paymentOffWeekday"
>;

// 문구는 07-01 함수만(D-731 · C6) — 요일 글자 · 규칙 줄을 여기서 만들지 않는다.
function paymentFieldsOf(loaded: ExpenseSchedules, id: string): PaymentFields {
  const schedule = scheduleOf(loaded, id);
  return {
    scheduledPaymentDate: schedule.payDate,
    scheduledPaymentManual: schedule.manual,
    autoPaymentDate: schedule.autoPayDate,
    paymentPushReason: schedule.pushReason,
    paymentRuleLine: payRuleLine(schedule, schedule.termDays, loaded.cfg),
    paymentOffWeekday: schedule.manual ? payOffWeekdayText(schedule.payDate, loaded.cfg) : null,
  };
}

type SourceExtras = Partial<
  Pick<
    ExpenseDocumentDto,
    | "evidenceTypeName"
    | "paymentMethodName"
    | "taxLine"
    | "taxResult"
    | "taxDrift"
    | "defaultEvidenceName"
    | "executionLines"
    | "installmentMode"
    | "installmentText"
    | "closure"
    | "closeDialog"
    | "payeeTeamName"
  >
>;

function toSource(row: ExpenseSummaryRow, payment: PaymentFields, extras: SourceExtras = {}): ExpenseDocumentDto {
  return {
    id: row.id,
    projectId: row.projectId,
    quoteLineId: row.quoteLineId,
    vendorId: row.vendorId,
    evidenceType: row.evidenceType,
    paymentMethod: row.paymentMethod,
    ...payment,
    requestedPaymentDate: row.requestedPaymentDate,
    requestedPaymentReason: row.requestedPaymentReason,
    note: row.note,
    installment: row.installment,
    version: row.version,
    supply: supplyMoney(row),
    number: row.number,
    drafterName: row.drafterName,
    projectName: row.projectName,
    projectNumber: row.projectNumber,
    lineNo: row.lineNo,
    itemName: row.itemName,
    vendorName: row.vendorName,
    payeeUserName: row.payeeUserName,
    payeeTeamName: extras.payeeTeamName ?? null,
    evidenceTypeName: extras.evidenceTypeName ?? null,
    paymentMethodName: extras.paymentMethodName ?? null,
    installmentSeq: row.installmentSeq,
    teamExpenseKind: row.teamExpenseKind,
    teamExpenseKindLabel: teamKindLabel(row.teamExpenseKind),
    usageDate: row.usageDate,
    content: row.content,
    teamName: isTeamCostRow(row) ? row.teamName : null,
    // 06-28: 종결은 결재 상태와 별개의 끝 상태 — 결재 인스턴스는 반려 · 회수 그대로라 낱말만 여기서 가른다.
    statusWord: row.closedAt !== null ? "종결" : statusWordFor(row.status),
    instanceId: row.instanceId,
    submittedAt: row.submittedAt,
    createdAt: row.createdAt,
    taxRuleKind: row.taxRuleKind,
    taxRate: row.taxRate,
    vatKrw: row.vatKrw,
    withholdingKrw: row.withholdingKrw,
    companyBorneKrw: row.companyBorneKrw,
    payableKrw: row.payableKrw,
    taxLine: extras.taxLine ?? null,
    taxResult: extras.taxResult ?? null,
    taxDrift: extras.taxDrift ?? null,
    defaultEvidenceName: extras.defaultEvidenceName ?? null,
    executionLines: extras.executionLines ?? [],
    installmentMode: extras.installmentMode ?? "none",
    installmentText: extras.installmentText ?? null,
    closure: extras.closure ?? null,
    closeDialog: extras.closeDialog ?? null,
    prepaid: row.prepaid,
    prepaidReason: row.prepaidReason,
    recipientCount: row.recipientCount,
    evidenceDate: row.evidenceDate,
    postHoc: isPostHocSubmitted(row.submittedAt, row.projectStartDate),
  };
}

// 결재함 요약 — 투영 뒤 값으로만(보이지 않으면 싣지 않는다). 문서 칸 = `{프로젝트명} · {항목}`, 측정값 = 공급가액.
async function describeExpenseDocuments(viewer: Viewer, ids: string[], deps?: DescribeDeps): Promise<Map<string, DocumentSummary>> {
  const rows = await listExpenseSummaries(viewer, { ids, documentKind: EXPENSE_DOCUMENT_KIND });
  const loaded = await loadExpenseSchedules(viewer, rows);
  const result = new Map<string, DocumentSummary>();
  for (const row of rows) {
    const projected = await project(viewer, toSource(row, paymentFieldsOf(loaded, row.id)), EXPENSE_DOCUMENT_DTO_SPEC, deps?.visible ? { visible: deps.visible } : undefined);
    const summary: DocumentSummary = { ...projected };
    if (projected.projectName && projected.itemName) summary.documentText = `${projected.projectName} · ${projected.itemName}`;
    else if (projected.teamName) summary.documentText = [projected.teamName, projected.content].filter(Boolean).join(" · ");
    // 05-10: 「내 차례」 한 줄 — 대상 `{프로젝트명} · {항목}` 또는 `{팀} · {내용}`, 상황 `지출결의, {기안자}`(보이지 않는 조각은 뺀다).
    const target =
      projected.projectName && projected.itemName
        ? `${projected.projectName} · ${projected.itemName}`
        : projected.teamName
          ? [projected.teamName, projected.content].filter(Boolean).join(" · ")
          : null;
    if (target) summary.nextTurnText = { target, situation: ["지출결의", projected.drafterName].filter(Boolean).join(", ") };
    if (projected.supply) {
      const { currency, amount, fxRate, amountKrw } = projected.supply;
      summary.measure = { kind: "money", money: { currency, amount, fxRate, amountKrw } };
    }
    // 07.2-16(PU7 · D-7235): 결재함 문서 칸 2행 배지 `사후 추인` — 목록 · 문서 화면과 같은 판정(투영 뒤 값).
    if (projected.postHoc) summary.postHoc = true;
    result.set(row.id, summary);
  }
  return result;
}

// 코드표 값 → 이름(보관 · 비활성도 — 이미 저장된 값을 이름으로 보인다).
export async function codeLabelsOf(viewer: Viewer, tableKey: string): Promise<Map<string, string>> {
  const items = await listCodeItems(viewer, { tableKey, scope: { rows: "all", includeArchived: true }, includeInactive: true });
  return new Map(items.map((item) => [item.value, item.label]));
}

// 05-05 C1(ENG-17): 결재 시트 상세 — 구조 필드만(엔진이 detailDto로 투영한 뒤 buildDetailRows가 문자열 행을 만든다). 엔진은 `내 결재`
// (이미 보임 판정을 지난) 문서 id만 한 번에 넘기므로 문서마다 다시 판정하지 않는다. 제출된 문서라 계산 한 줄은 저장 스냅숏이다.
async function loadExpenseDetails(viewer: Viewer, ids: string[]): Promise<Map<string, ExpenseDetailDto>> {
  const rows = await listExpenseSummaries(viewer, { ids, documentKind: EXPENSE_DOCUMENT_KIND });
  const [evidenceNames, paymentNames, loaded] = await Promise.all([
    codeLabelsOf(viewer, "evidence_type"),
    codeLabelsOf(viewer, "payment_method"),
    loadExpenseSchedules(viewer, rows),
  ]);
  // 05-10: 살아 있는 증빙 파일(주소 없음)을 한 번의 읽기로 — 문서마다 따로 읽지 않는다.
  const aliveFiles = await listAliveByOwners(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerIds: rows.map((row) => row.id) });
  // 06.1-14(G15 · Round 2 P1-6): 문서 증빙 종류 값마다 한 번 — 결재자 시트에 남의 「올린 사람 · 경영관리만 보기」 파일 이름이 나가지 않는다.
  const evidenceTypes = [...new Set(rows.map((row) => row.evidenceType ?? null))];
  const visibilities = new Map(
    await Promise.all(
      evidenceTypes.map(async (evidenceType) => [evidenceType, await fileVisibilityFor(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, evidenceType })] as const),
    ),
  );
  // 번호 있는 문서는 지금 설정 · 기준일로 다시 계산해 저장값과 다르면 세율 바뀜(문서 화면 getExpense와 같은 값 비교). 문서마다 동시에.
  const currents = await Promise.all(
    rows.map(async (row) => (supplyMoney(row) && storedTaxResult(row) !== null && row.number !== null ? computeExpenseTax(viewer, withEffectiveDate(row, loaded)) : null)),
  );
  const result = new Map<string, ExpenseDetailDto>();
  for (const [index, row] of rows.entries()) {
    const supply = supplyMoney(row);
    const stored = storedTaxResult(row);
    const current = currents[index] ?? null;
    // 06.5 D-6520(UI-SPEC V8 「고친 뒤 문서 화면」): 증빙 확인에서 공급가액을 고친 문서는 지금 기준 한 줄 · 세율 바뀜 없음(문서 화면과 같은 판정).
    const corrected = stored !== null && row.supplyAmountKrw !== null && snapshotSupplyDiffers(stored, row.supplyAmountKrw);
    const shown = corrected ? current : stored;
    const drift = !corrected && stored && current ? taxDriftText(stored, current) : null;
    const evidenceTypeName = row.evidenceType ? (evidenceNames.get(row.evidenceType) ?? row.evidenceType) : null;
    const visibility = visibilities.get(row.evidenceType ?? null);
    const ownFiles = aliveFiles.filter((file) => file.ownerId === row.id);
    const visibleFiles = visibility ? ownFiles.filter((file) => visibility.visible(file)) : ownFiles;
    result.set(row.id, {
      number: row.number,
      projectNumber: row.projectNumber,
      projectName: row.projectName,
      teamName: isTeamCostRow(row) ? row.teamName : null,
      teamExpenseKindLabel: teamKindLabel(row.teamExpenseKind),
      usageDate: row.usageDate,
      content: row.content,
      lineNo: row.lineNo,
      itemName: row.itemName,
      installment: row.installment,
      installmentSeq: row.installmentSeq,
      vendorName: row.vendorName,
      payeeUserName: row.payeeUserName,
      evidenceTypeName,
      // 06.5 V15: 받는 인원은 회사 대납 문서(제출 스냅숏의 규칙)에만 — 아니면 null이라 상세 행이 서지 않는다.
      recipientCount: row.taxRuleKind === "company_borne" ? row.recipientCount : null,
      supply,
      taxLine: supply && shown ? taxLineText(shown, supply, `${evidenceTypeName ?? ""} 규칙`).text : null,
      taxDriftText: drift?.text ?? null,
      evidenceFiles: visibleFiles.map((file) => ({ id: file.id, name: file.originalName, sizeBytes: file.sizeBytes, contentType: file.contentType })),
      // 파일이 남은 문서에는 더하지 않는다 — 시트가 파일 행을 따로 묶어 같은 라벨 행이 둘이면 approval-sheet.tsx `key={row.label}`가 겹친다.
      hiddenEvidenceNotice: visibleFiles.length === 0 && ownFiles.length > 0 ? PRIVATE_EVIDENCE_SHEET_NOTICE : null,
      scheduledPaymentDate: scheduleOf(loaded, row.id).payDate,
      scheduledPaymentManual: scheduleOf(loaded, row.id).manual,
      paymentMethodName: row.paymentMethod ? (paymentNames.get(row.paymentMethod) ?? row.paymentMethod) : null,
      note: row.note,
      drafterName: row.drafterName,
      createdAt: row.createdAt,
    });
  }
  return result;
}

// 05-10 G1: 승인된 지출결의의 증빙 신호가 있으면 기안자의 「내 차례」 [막힘] — 글자 · 주소는 여기서 정한다(사유 · 처리자는 싣지 않는다).
// 06-23(B-C8 · H-1 · PN-6): 신호는 문서마다 하나 — 선결제 증빙 {N}일 경과 > 증빙 없음 · 지급 대기 > 증빙 무효(05 무효 신호가 이 안의 우선순위로 들어간다).
async function expenseBlockedAfterApproval(viewer: Viewer, ids: string[]): Promise<Map<string, { situation: string; actionLabel: string; href: string }>> {
  const signals = await listExpenseEvidenceSignals(viewer, { ids, today: seoulToday() });
  return new Map([...signals].map(([id, signal]) => [id, { situation: signal.situation, actionLabel: "증빙 올리기", href: `/expenses/${id}#evidence` }]));
}

registerDocumentKind({
  kind: EXPENSE_DOCUMENT_KIND,
  label: "지출결의",
  loadRouteConfig: () => loadExpenseRouteConfig(),
  href: (documentId) => `/expenses/${documentId}`,
  describeDocuments: describeExpenseDocuments,
  routeSettings: EXPENSE_ROUTE_SETTINGS,
  // 06-28: 종결 문서는 다시 열리지 않는다 — 다시 제출 행동을 싣지 않는다(트랜잭션 없음).
  canResubmit: async (viewer, documentId) => {
    if (!(await can(viewer, "expenses", "write"))) return false;
    const row = documentId === undefined ? null : await findExpenseById(viewer, documentId);
    return row === null || row.closedAt === null;
  },
  resubmitFrom: ["rejected", "withdrawn"],
  loadDetails: loadExpenseDetails,
  detailDto: EXPENSE_DETAIL_DTO_SPEC,
  buildDetailRows: buildExpenseDetailRows,
  blockedAfterApproval: expenseBlockedAfterApproval,
  blockedAfterApprovalCandidates: "expense_blocked_after_approval",
  rejectedCandidates: "not_closed_expense",
});

// ── 보임 ──────────────────────────────────────────────────────────────

// 05-08: 보임 판정은 domain/expenses/access.ts(기안자 · 결재 관련자 · expenses.team · 전사 범위 — 목록과 같은 조건)로 옮겼다.

// ── 견적 줄 → 작성 중 ─────────────────────────────────────────────────

export function lineExecution(line: QuoteLineRow): Money {
  return moneyFromRow({
    currency: line.executionCurrency,
    foreignAmount: line.executionForeignAmount,
    fxRate: line.executionFxRate,
    amountKrw: line.executionAmountKrw,
  });
}

// 06-28(X-9): 종결 분할 문서는 문 · 남은 실행가 입력(numbered)에 섞지 않고 다음 회차 번호만 다시 센다 — 그 회차를 다시 쓰지 않는다.
export function doorFor(
  line: QuoteLineRow,
  numbered: readonly NumberedLineExpense[],
  selfId?: string,
  closedInstallments: readonly { id: string; installmentSeq: number | null }[] = [],
): ExpenseLineDoor {
  const door = expenseLineDoor({
    line: { lineKind: line.lineKind, cancelled: line.lineStatus === "cancelled", vendorId: line.vendorId, execution: lineExecution(line) },
    numbered: numbered.map((doc) => ({
      id: doc.id,
      number: doc.number ?? "",
      installment: doc.installment,
      installmentSeq: doc.installmentSeq,
      supply: supplyMoney(doc) ?? moneyFromRow({ currency: doc.supplyCurrency, foreignAmount: null, fxRate: doc.supplyFxRate, amountKrw: 0 }),
    })),
    ...(selfId ? { selfId } : {}),
  });
  if (door.nextInstallmentSeq === null || closedInstallments.length === 0) return door;
  const others = numbered.filter((doc) => doc.id !== selfId);
  const closed = closedInstallments.filter((doc) => doc.id !== selfId && !others.some((other) => other.id === doc.id));
  return { ...door, nextInstallmentSeq: installmentSeqFor([...others, ...closed]) };
}

// D-66 — 현재 차수 줄마다 계보(copied_from_line_id) 사슬 전체의 번호 있는 문서(제출 순). 줄 파생 상태
// (domain/quotes/lines.ts linkedDocumentsByLine)와 같은 해석이라 이전 차수에 제출한 줄은 지금 차수에서도 문이 닫힌다.
export async function listNumberedByLineage(viewer: Viewer, projectId: string, tx?: DbOrTx): Promise<Map<string, NumberedLineExpense[]>> {
  return (await listNumberedByLineageMany(viewer, [projectId], tx)).get(projectId) ?? new Map();
}

// 여러 프로젝트를 한 번에(계보 줄 한 쿼리 + 번호 문서 한 쿼리) — 골라내기가 후보 프로젝트마다 따로 읽지 않는다(05 /review A7).
export async function listNumberedByLineageMany(viewer: Viewer, projectIds: string[], tx?: DbOrTx): Promise<Map<string, Map<string, NumberedLineExpense[]>>> {
  const lineage = await listLineageLinesByProjects(viewer, projectIds, tx);
  const docsByLineId = new Map<string, NumberedLineExpense[]>();
  for (const doc of await listNumberedByLines(viewer, lineage.map((line) => line.id), tx)) {
    docsByLineId.set(doc.quoteLineId, [...(docsByLineId.get(doc.quoteLineId) ?? []), doc]);
  }
  const linesByProject = new Map<string, LineageLine[]>();
  for (const line of lineage) linesByProject.set(line.projectId, [...(linesByProject.get(line.projectId) ?? []), line]);
  const result = new Map<string, Map<string, NumberedLineExpense[]>>();
  for (const [projectId, lines] of linesByProject) {
    const { byCurrentLine } = resolveLinkedDocumentsByLineage(lines, docsByLineId);
    for (const docs of byCurrentLine.values()) {
      docs.sort((a, b) => (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
    }
    result.set(projectId, byCurrentLine);
  }
  return result;
}

// D-66 — 한 줄의 계보 사슬(그 줄 → copied_from_line_id를 거슬러 이전 차수 줄)의 번호 있는 문서(제출 순). 회차 상한 · 회차 번호 ·
// 문(④) 판정이 생성 · 줄 표(listNumberedByLineage)와 같은 사슬을 본다. 제출은 tx로 부른다.
// 06-28(E-14): 사슬 줄 id도 함께 돌려준다 — 종결 분할 문서(회차 번호 입력)를 같은 사슬로 읽는다.
async function listNumberedByLineChain(
  viewer: Viewer,
  input: { projectId: string; lineId: string },
  tx?: DbOrTx,
): Promise<{ numbered: NumberedLineExpense[]; chainLineIds: string[] }> {
  const byId = new Map((await listLineageLinesByProjects(viewer, [input.projectId], tx)).map((line) => [line.id, line]));
  const chain: string[] = [];
  for (let cursor: string | null = input.lineId; cursor && !chain.includes(cursor); cursor = byId.get(cursor)?.copiedFromLineId ?? null) chain.push(cursor);
  return { numbered: await listNumberedByLines(viewer, chain, tx), chainLineIds: chain };
}

export type ProjectFacts = { project: ProjectRow; latestRevisionId: string | null; tableGateReason: string | null };

// 표 전체 게이트 — 완료면 새 문서 없음, 그 밖은 고객 승인 게이트(설정)의 문자열 그대로.
// 06.2(M10): 프로젝트는 보는 범위 안일 때만 — 범위 밖이면 없는 프로젝트(null). 쓰기 게이트(담당 PM ∨ 업무 범위)는 호출자가 그대로 따로 본다.
export async function loadProjectFacts(viewer: Viewer, projectId: string, gateEnabled: boolean, scope: RowScope): Promise<ProjectFacts | null> {
  const projectRow = await findProjectInScope(viewer, scope, projectId);
  if (!projectRow) return null;
  // 06.2(M10) · Codex #188: 보관된 프로젝트는 보관 보기(admin.archive) 계정에게만 — 프로젝트 상세(findProject)와 같은 판정.
  if (projectRow.archivedAt !== null && !scope.includeArchived) return null;
  const latest = await findLatestQuoteRevision(viewer, projectId);
  const pmName = async () => (await findUserById(viewer, projectRow.pmUserId))?.name ?? "";
  return projectFactsFrom(viewer, projectRow, latest, pmName, gateEnabled);
}

// 여러 프로젝트(이미 읽은 행)를 한 번에 — 최신 차수 · 담당 PM 이름을 묶어 읽는다(골라내기 후보, 05 /review A7).
export async function loadProjectFactsMany(viewer: Viewer, projectRows: ProjectRow[], gateEnabled: boolean): Promise<Map<string, ProjectFacts>> {
  const ids = projectRows.map((row) => row.id);
  const [latestByProject, pmNames] = await Promise.all([
    listLatestQuoteRevisionsByProjects(viewer, ids),
    findUserNamesByIds(viewer, [...new Set(projectRows.map((row) => row.pmUserId))]),
  ]);
  const result = new Map<string, ProjectFacts>();
  for (const row of projectRows) {
    const pmName = () => Promise.resolve(pmNames.get(row.pmUserId) ?? "");
    result.set(row.id, await projectFactsFrom(viewer, row, latestByProject.get(row.id) ?? null, pmName, gateEnabled));
  }
  return result;
}

async function projectFactsFrom(
  viewer: Viewer,
  projectRow: ProjectRow,
  latest: QuoteRevisionRow | null,
  pmName: () => Promise<string>,
  gateEnabled: boolean,
): Promise<ProjectFacts> {
  if (projectRow.status === "completed") return { project: projectRow, latestRevisionId: latest?.id ?? null, tableGateReason: PROJECT_COMPLETED };
  if (!latest) return { project: projectRow, latestRevisionId: null, tableGateReason: null };
  const decision = await gate(projectRow, "quote.customer-approval", {
    status: projectRow.status,
    revisionSeq: latest.seq,
    revisionApproved: latest.customerApprovedAt !== null,
    gateEnabled,
    actorIsAssignedPm: projectRow.pmUserId === viewer.id,
    pmName: await pmName(),
  });
  return { project: projectRow, latestRevisionId: latest.id, tableGateReason: decision.allowed ? null : decision.reason };
}

// 지금 쓰는(보관 · 비활성 아닌) 증빙 종류 · 지급 방식 값 — 저장 · 제출이 화면 선택지(listExpenseFormOptions)와 같은 조건으로 판정한다.
type ActiveCodes = { evidence: ReadonlySet<string>; payment: ReadonlySet<string> };

async function loadActiveCodes(viewer: Viewer): Promise<ActiveCodes> {
  const read = async (tableKey: string) =>
    new Set((await listCodeItems(viewer, { tableKey, scope: { rows: "all", includeArchived: false }, includeInactive: false })).map((item) => item.value));
  const [evidence, payment] = await Promise.all([read("evidence_type"), read("payment_method")]);
  return { evidence, payment };
}

// 06.1-12(E06 · RP-12): 제출 판정의 코드 사실 — 지금 쓰는 값(비활성 단계) + 짝 설정 · 코드 이름 표(짝 단계 — 지급 게이트 pairGateCtx와 같은 이름
// 원천, 보관 · 비활성 포함). 문서와 무관한 읽기라 트랜잭션 전에 한 번(06-03 tx 규약).
type SubmitCodes = ActiveCodes & {
  pairs: readonly { method: string; evidence: string }[];
  evidenceNames: ReadonlyMap<string, string>;
  paymentNames: ReadonlyMap<string, string>;
};

async function loadSubmitCodes(viewer: Viewer): Promise<SubmitCodes> {
  const [active, pairs, evidenceNames, paymentNames] = await Promise.all([
    loadActiveCodes(viewer),
    getSettingValue(PAYMENT_METHOD_EVIDENCE_PAIRS),
    codeLabelsOf(viewer, "evidence_type"),
    codeLabelsOf(viewer, "payment_method"),
  ]);
  return { ...active, pairs, evidenceNames, paymentNames };
}

// 새로 고른 값만 본다 — 이미 저장된 값(그 뒤 보관 · 비활성)은 자동 저장이 다시 보내도 막지 않고 제출 판정 ⑥이 빈 칸으로 막는다.
async function assertActiveCodes(
  viewer: Viewer,
  fields: { evidenceType?: string | null; paymentMethod?: string | null },
  stored?: Pick<ExpenseRow, "evidenceType" | "paymentMethod">,
): Promise<void> {
  const evidence = fields.evidenceType && fields.evidenceType !== stored?.evidenceType ? fields.evidenceType : null;
  const payment = fields.paymentMethod && fields.paymentMethod !== stored?.paymentMethod ? fields.paymentMethod : null;
  if (!evidence && !payment) return;
  const codes = await loadActiveCodes(viewer);
  if (evidence && !codes.evidence.has(evidence)) throw new UserFacingError(INACTIVE_EVIDENCE_TYPE);
  if (payment && !codes.payment.has(payment)) throw new UserFacingError(INACTIVE_PAYMENT_METHOD);
}

async function firstPaymentMethod(viewer: Viewer): Promise<string | null> {
  const items = await listCodeItems(viewer, { tableKey: "payment_method", scope: { rows: "all", includeArchived: false }, includeInactive: false });
  return items[0]?.value ?? null;
}

// 05-07 줄을 고를 수 없는 이유 — 표 전체 게이트(프로젝트 단위) → 현재 차수 밖 → 문 상태. 줄 바꾸기 · 골라내기가 createExpenseFromLines와 같은 문자열을 쓴다.
export function staticLineBlock(line: QuoteLineRow, facts: ProjectFacts): string | null {
  if (facts.tableGateReason) return facts.tableGateReason;
  if (line.revisionId !== facts.latestRevisionId || line.archivedAt !== null) return NOT_IN_CURRENT_REVISION;
  return null;
}

export function doorBlock(door: ExpenseLineDoor): string | null {
  if (door.state === "none") return NOT_IN_CURRENT_REVISION;
  if (door.state === "no_vendor") return NO_VENDOR;
  if (door.state === "closed" || !door.remaining) return `이 줄에 지출결의 ${door.latest?.number ?? ""} 있음 · 지출결의 열기`;
  return null;
}

// 열린 줄의 남은 실행가 글자(분할 지급 회차 표시) · 번호 있는 문서 공급가액 글자(문 닫힘 이유).
export function lineRemainingText(line: QuoteLineRow, numbered: readonly NumberedLineExpense[]): string {
  const { basis, remaining } = remainingForInstallments(
    lineExecution(line),
    numbered.flatMap((doc) => supplyMoney(doc) ?? []),
  );
  return remainingText(remaining, basis);
}

export function numberedSupplyText(doc: NumberedLineExpense): string {
  return formatKrw(supplyMoney(doc)?.amountKrw ?? 0);
}

export async function createExpenseFromLines(
  viewer: Viewer,
  input: { lineIds: string[]; fields?: LineDraftFieldsInput },
): Promise<{ created: { lineId: string; expenseId: string }[]; blocked: { lineId: string; reason: string }[] }> {
  const [canWriteExpense, canWriteProject] = await Promise.all([can(viewer, "expenses", "write"), can(viewer, "projects", "write")]);
  if (!canWriteExpense || !canWriteProject) throw new ForbiddenError("지출결의 작성 권한 없음");
  const typed = lineDraftFieldsSchema.parse(input.fields ?? {});
  assertRequestedPayment(typed, seoulToday(), { on: "save", stored: null });
  await assertActiveCodes(viewer, typed);

  const [gateEnabled, teamScope, rowScope] = await Promise.all([
    getSettingValue(PROJECT_CUSTOMER_APPROVAL_GATE),
    loadActorTeamScope(viewer, { todayKst: seoulToday() }),
    projectRowScope(viewer, undefined, "write"),
  ]);
  const factsByProject = new Map<string, ProjectFacts | null>();
  let paymentMethod: string | null | undefined;
  const created: { lineId: string; expenseId: string }[] = [];
  const blocked: { lineId: string; reason: string }[] = [];

  // 줄 → 프로젝트를 먼저 다 읽고 그 프로젝트의 쓰기 권리(canWriteExpenseOnProject — Phase 4 판정 + 06.2-10 참여)를
  // 판정한다. 하나라도 없으면 아무 행도 만들기 전에 거부한다(T-05-1401).
  const resolved: { lineId: string; line: QuoteLineRow; facts: ProjectFacts }[] = [];
  for (const lineId of [...new Set(input.lineIds)]) {
    const line = UUID_SHAPE.test(lineId) ? await findQuoteLineById(viewer, lineId) : null;
    const revision = line ? await findQuoteRevisionById(viewer, line.revisionId) : null;
    if (!line || !revision) {
      blocked.push({ lineId, reason: NOT_IN_CURRENT_REVISION });
      continue;
    }
    if (!factsByProject.has(revision.projectId)) factsByProject.set(revision.projectId, await loadProjectFacts(viewer, revision.projectId, gateEnabled, rowScope));
    const facts = factsByProject.get(revision.projectId);
    if (!facts) {
      blocked.push({ lineId, reason: NOT_IN_CURRENT_REVISION });
      continue;
    }
    resolved.push({ lineId, line, facts });
  }
  // 06.2-10(D-6214): 참여 줄은 보이는 프로젝트를 다 모은 뒤 한 번에 읽는다 — 쓰기 = 담당 PM ∨ 업무 범위 ∨ 살아 있는 참여.
  const memberProjectIds = await listLiveMemberProjectIds(viewer, viewer.id, [...new Set(resolved.map(({ facts }) => facts.project.id))]);
  if (resolved.some(({ facts }) => !canWriteExpenseOnProject(facts.project, { viewerId: viewer.id, teamScope, memberProjectIds }))) {
    throw new ForbiddenError("지출결의 작성 권한 없음");
  }

  const lineageByProject = new Map<string, Map<string, NumberedLineExpense[]>>();
  for (const { lineId, line, facts } of resolved) {
    if (facts.tableGateReason) {
      blocked.push({ lineId, reason: facts.tableGateReason });
      continue;
    }
    if (line.revisionId !== facts.latestRevisionId || line.archivedAt !== null) {
      blocked.push({ lineId, reason: NOT_IN_CURRENT_REVISION });
      continue;
    }

    const existing = await findDraftByLineAndDrafter(viewer, { quoteLineId: line.id, drafterId: viewer.id });
    if (existing) {
      created.push({ lineId, expenseId: existing.id });
      continue;
    }
    if (!lineageByProject.has(facts.project.id)) lineageByProject.set(facts.project.id, await listNumberedByLineage(viewer, facts.project.id));
    const door = doorFor(line, lineageByProject.get(facts.project.id)?.get(line.id) ?? []);
    if (door.state === "none") {
      blocked.push({ lineId, reason: NOT_IN_CURRENT_REVISION });
      continue;
    }
    if (door.state === "no_vendor" || !line.vendorId) {
      blocked.push({ lineId, reason: NO_VENDOR });
      continue;
    }
    if (door.state === "closed" || !door.remaining) {
      blocked.push({ lineId, reason: `이 줄에 지출결의 ${door.latest?.number ?? ""} 있음 · 지출결의 열기` });
      continue;
    }

    const vendor = await findVendorById(viewer, line.vendorId);
    if (paymentMethod === undefined) paymentMethod = await firstPaymentMethod(viewer);
    const supply = moneyToColumns({
      currency: door.remaining.currency,
      amount: door.remaining.amount,
      fxRate: await recentFxRate(door.remaining.currency),
    });
    // 07.2-17(T-07.2-17-02): 생성은 프로젝트 행을 잠근 뒤 보관 여부를 다시 본다 — 보관(archiveProject)이 잠금을 쥔 동안 끼어든 생성이
    // FK 대기 뒤 보관된 프로젝트에 붙지 않게(잠금 순서 프로젝트 행 → 문서 행, 제출과 같음). 보관이면 줄이 현재 차수에 없는 것과 같다.
    const written = await withTransaction(async (tx) => {
      const lockedProject = await lockProjectForWrite(viewer, facts.project.id, tx);
      if (!lockedProject || lockedProject.archivedAt !== null) return null;
      const draft = await insertDraftIfAbsent(
        viewer,
        {
          drafterId: viewer.id,
          projectId: facts.project.id,
          quoteLineId: line.id,
          vendorId: line.vendorId,
          evidenceType: vendor?.defaultEvidenceType ?? null,
          paymentMethod: typed.paymentMethod ?? paymentMethod,
          note: typed.note ?? null,
          requestedPaymentDate: typed.requestedPaymentDate ?? null,
          requestedPaymentReason: typed.requestedPaymentDate ? (typed.requestedPaymentReason ?? null) : null,
          supplyCurrency: supply.currency,
          supplyForeignAmount: supply.foreignAmount,
          supplyFxRate: supply.fxRate,
          supplyAmountKrw: supply.amountKrw,
          installment: door.forcedInstallment,
          updatedBy: viewer.id,
        },
        tx,
      );
      return { row: draft };
    });
    if (!written) {
      blocked.push({ lineId, reason: NOT_IN_CURRENT_REVISION });
      continue;
    }
    const expenseId = written.row?.id ?? (await findDraftByLineAndDrafter(viewer, { quoteLineId: line.id, drafterId: viewer.id }))?.id;
    if (!expenseId) throw new ExpenseNotFoundError();
    created.push({ lineId, expenseId });
  }
  return { created, blocked };
}

// ── 임시 저장 ─────────────────────────────────────────────────────────

const draftFieldsSchema = expenseDraftFieldsSchema;

export type ExpenseDraftInput = z.input<typeof draftFieldsSchema>;

// 05-16 `/expenses/new`에서 줄을 고르기 전에 적어 둔 칸 — 줄이 정하지 않는 비고 · 희망 지급일 · 희망 사유 · 지급 방식만 새 작성 중 문서의 insert에 같이 싣는다
// (검증은 임시 저장과 같은 draftFieldsSchema). 이미 그 줄의 작성 중 문서가 있으면 그 문서를 그대로 열고 덮어쓰지 않는다.
// 07 D-714 · D-742 — 지급 예정일 수동 지정은 지급 권한자 길(07-06 saveScheduledPayDate)뿐 — 작성자 입력에는 지급 예정일 키가 없다(07-16).
const lineDraftFieldsSchema = draftFieldsSchema.pick({ note: true, requestedPaymentDate: true, requestedPaymentReason: true, paymentMethod: true });

export type LineDraftFieldsInput = z.input<typeof lineDraftFieldsSchema>;

// 07-16(SC-02 · AQ-10): 희망 지급일 · 사유 판정(합친 값) — 어긋나면 그 칸 오류(첫 하나). 저장 경로 넷이 이 함수 하나로 판정한다(check — 사용자 결정 2026-10-23).
function assertRequestedPayment(
  fields: { requestedPaymentDate?: string | null; requestedPaymentReason?: string | null },
  todayKst: string,
  check: RequestedPaymentCheck,
): void {
  const errors = requestedPaymentErrors(fields, todayKst, check);
  if (errors.requestedPaymentDate) throw new ExpenseFieldError("requestedPaymentDate", errors.requestedPaymentDate);
  if (errors.requestedPaymentReason) throw new ExpenseFieldError("requestedPaymentReason", errors.requestedPaymentReason);
}

function toDraftColumns(fields: z.output<typeof draftFieldsSchema>): ExpenseDraftFields {
  const { supply, content, prepaidReason, requestedPaymentReason, ...trimmed } = fields;
  // 07-16: 공백뿐인 희망 사유는 없음(NULL — DB 짝 CHECK는 NULL만 본다).
  const others = requestedPaymentReason === undefined ? trimmed : { ...trimmed, requestedPaymentReason: requestedPaymentReason ? requestedPaymentReason : null };
  // 공백뿐인 내용은 비운 것과 같다.
  const withContent = content === undefined ? others : { ...others, content: content?.trim() ? content.trim() : null };
  // 06-10: 선결제를 끄면 적은 사유는 버린다(S6) — 사유는 앞뒤 공백을 뗀다. 받는 인원(06.5)은 칸 이름이 같아 그대로 실린다.
  const rest =
    fields.prepaid === false
      ? { ...withContent, prepaidReason: null }
      : prepaidReason === undefined
        ? withContent
        : { ...withContent, prepaidReason: prepaidReason?.trim() ? prepaidReason.trim() : null };
  if (supply === undefined) return rest;
  if (supply === null) return { ...rest, supplyCurrency: "KRW", supplyForeignAmount: null, supplyFxRate: "1.0000", supplyAmountKrw: null };
  // moneyToColumns가 normalizeMoneyInput으로 통화 · 정밀도 · 범위를 판정한다.
  const columns = moneyToColumns(supply);
  return {
    ...rest,
    supplyCurrency: columns.currency,
    supplyForeignAmount: columns.foreignAmount,
    supplyFxRate: columns.fxRate,
    supplyAmountKrw: columns.amountKrw,
  };
}

// 기안자 · 고칠 수 있는 문서만(작성 중 · 05-09 반려 · 회수 — 아니면 없는 문서). 원화는 서버가 계산한다. version 조건 저장 — 0행이면 충돌.
export async function saveExpenseDraft(
  viewer: Viewer,
  input: { expenseId: string; expectedVersion: number; fields: ExpenseDraftInput },
  deps?: { now?: Date },
): Promise<{ version: number }> {
  if (!(await can(viewer, "expenses", "write"))) throw new ForbiddenError("지출결의 작성 권한 없음");
  const row = await findEditableExpense(viewer, input.expenseId);
  const parsed = draftFieldsSchema.parse(input.fields);
  await assertActiveCodes(viewer, parsed, row);
  const fields = withOnePayee(toDraftColumns(parsed));
  assertRequestedPayment(
    {
      requestedPaymentDate: fields.requestedPaymentDate !== undefined ? fields.requestedPaymentDate : row.requestedPaymentDate,
      requestedPaymentReason: fields.requestedPaymentReason !== undefined ? fields.requestedPaymentReason : row.requestedPaymentReason,
    },
    seoulToday(deps?.now),
    { on: "save", stored: row.requestedPaymentDate },
  );
  // 06-10: 합친 행이 선결제 · 사유 빔이면 DB 체크(expenses_prepaid_reason_check)를 만나기 전에 칸 오류로 거부한다. 선결제가 아니면 사유는 버린다.
  const prepaid = fields.prepaid ?? row.prepaid;
  if (prepaid) {
    const reason = fields.prepaidReason !== undefined ? fields.prepaidReason : row.prepaidReason;
    if (!reason?.trim()) throw new ExpenseFieldError("prepaidReason", PREPAID_REASON_REQUIRED);
  } else if (fields.prepaidReason !== undefined) fields.prepaidReason = null;
  // 번호 있는 문서(반려 · 회수)는 공급가액이 있어야 한다(DB 체크 — 번호 있으면 공급가액 > 0) — DB 오류 대신 칸 오류.
  if (row.number !== null && fields.supplyAmountKrw !== undefined && (fields.supplyAmountKrw === null || fields.supplyAmountKrw <= 0)) {
    throw new ExpenseFieldError("supplyAmount", fields.supplyAmountKrw === null ? SUPPLY_EMPTY : SUPPLY_ZERO);
  }
  // 팀 비용 칸은 팀 비용 문서만 받는다(DB 체크 expenses_line_or_team_check도 같은 편). 귀속 팀은 사용일 소속으로 저장 때 다시 정해진다 —
  // 팀 id를 호출자가 보낼 수 없다(T-05-703). 트랜잭션 · 잠금 밖의 읽기다.
  // 견적 줄 문서의 거래처는 줄이 정한다(줄 바꾸기만 바꾼다) — 팀 비용 문서의 거래처는 거래처 고르기와 같은 판정을 지난다.
  if (!isTeamCostRow(row)) {
    if (
      parsed.teamExpenseKind !== undefined ||
      parsed.usageDate !== undefined ||
      parsed.content !== undefined ||
      parsed.vendorId !== undefined ||
      parsed.payeeUserId !== undefined
    )
      throw new ExpenseNotFoundError();
  } else {
    if (parsed.vendorId) await usableVendor(viewer, parsed.vendorId);
    if (parsed.payeeUserId) await usablePayeeUser(viewer, parsed.payeeUserId, deps?.now);
    if (parsed.usageDate !== undefined) fields.attributedTeamId = await attributedTeamFor(viewer, parsed.usageDate);
  }
  const saved = await updateDraftIfVersion(viewer, { id: row.id, expectedVersion: input.expectedVersion, fields, updatedBy: viewer.id });
  if (!saved) {
    const latest = await findExpenseById(viewer, row.id);
    throw new ExpenseConflictError(latest?.updatedAt ?? row.updatedAt);
  }
  return { version: saved.version };
}

// ── 팀 비용 첫 저장(05-07 · EXP-08) ───────────────────────────────────────

// 사용일 소속 팀 — 기안자 본인의 그날 소속. 없으면 사용일 칸 오류(임의의 기본 팀으로 떨어지지 않는다).
async function attributedTeamFor(viewer: Viewer, usageDate: string): Promise<string> {
  const team = await teamAtDate(viewer, viewer.id, usageDate);
  if (!team?.id) throw new ExpenseFieldError("usageDate", NO_TEAM_AT_USAGE_DATE);
  return team.id;
}

// `/expenses/new`의 첫 저장 — 폼이 열릴 때 만든 idempotency key로 두 번 눌러도 문서 하나(UNIQUE + ON CONFLICT DO NOTHING 뒤 재조회).
// 프로젝트 · 견적 줄 없이 사용일 소속 팀에 귀속된다(사용일이 없으면 서울 오늘). 팀 id는 입력에 없다.
export async function createTeamExpenseDraft(
  viewer: Viewer,
  input: { idempotencyKey: string; fields: ExpenseDraftInput },
  deps?: { now?: Date },
): Promise<{ expenseId: string; version: number }> {
  if (!(await can(viewer, "expenses", "write"))) throw new ForbiddenError("지출결의 작성 권한 없음");
  const key = z.string().uuid().parse(input.idempotencyKey);
  const reuse = (row: ExpenseRow | null): { expenseId: string; version: number } | null => {
    if (!row) return null;
    // 다른 사람의 key · 이미 제출된 문서는 없는 문서다.
    if (row.drafterId !== viewer.id || row.number !== null || !isTeamCostRow(row)) throw new ExpenseNotFoundError();
    return { expenseId: row.id, version: row.version };
  };
  const existing = reuse(await findExpenseByIdempotencyKey(viewer, key));
  if (existing) return existing;

  const parsed = draftFieldsSchema.parse(input.fields);
  if (parsed.vendorId) await usableVendor(viewer, parsed.vendorId);
  if (parsed.payeeUserId) await usablePayeeUser(viewer, parsed.payeeUserId, deps?.now);
  await assertActiveCodes(viewer, parsed);
  const draftColumns = withOnePayee(toDraftColumns(parsed));
  assertRequestedPayment(draftColumns, seoulToday(deps?.now), { on: "save", stored: null });
  if (draftColumns.prepaid && !draftColumns.prepaidReason) throw new ExpenseFieldError("prepaidReason", PREPAID_REASON_REQUIRED);
  const usageDate = parsed.usageDate ?? seoulToday(deps?.now);
  const attributedTeamId = await attributedTeamFor(viewer, usageDate);
  const inserted = await insertTeamDraftIfAbsent(viewer, {
    ...draftColumns,
    drafterId: viewer.id,
    idempotencyKey: key,
    usageDate,
    attributedTeamId,
    updatedBy: viewer.id,
  });
  const row = inserted ?? (await findExpenseByIdempotencyKey(viewer, key));
  const created = reuse(row);
  if (!created) throw new ExpenseNotFoundError();
  return created;
}

// 05-07 거래처 바꾸기 · 고르기 — 기안자 · 작성 중만. 증빙 종류는 그 거래처 기본값(없거나 쓰지 않는 코드면 그대로 — C5).
// 06.5 D-6517 · 결정 맥락 16: 지급처는 거래처 또는 직원 하나 — 팀 비용 · 프로젝트 비용 모두(옛도 O: server/src/expenses.ts:1909-1924). 견적 줄의 거래처는
// 줄을 고를 때의 기본값일 뿐이고 제출 판정 ⑤는 문서 칸을 본다. 결재 중 · 승인 문서는 findEditableExpense가 막는다(옛도 제출 뒤 못 바꿈 :4240-4242).
export async function changeExpenseVendor(
  viewer: Viewer,
  input: { expenseId: string; vendorId: string; expectedVersion: number },
): Promise<{ version: number; evidenceType: string | null }> {
  if (!(await can(viewer, "expenses", "write"))) throw new ForbiddenError("지출결의 작성 권한 없음");
  const row = await findEditableExpense(viewer, input.expenseId);
  const vendor = await usableVendor(viewer, input.vendorId);
  const defaultEvidence = vendor.defaultEvidenceType && (await loadActiveCodes(viewer)).evidence.has(vendor.defaultEvidenceType) ? vendor.defaultEvidenceType : null;
  const fields: ExpenseDraftFields = { vendorId: vendor.id, payeeUserId: null, ...(defaultEvidence ? { evidenceType: defaultEvidence } : {}) };
  const saved = await updateDraftIfVersion(viewer, { id: row.id, expectedVersion: input.expectedVersion, fields, updatedBy: viewer.id });
  if (!saved) {
    const latest = await findExpenseById(viewer, row.id);
    throw new ExpenseConflictError(latest?.updatedAt ?? row.updatedAt);
  }
  return { version: saved.version, evidenceType: saved.evidenceType };
}

// 06.5 D-6517: 지급처를 직원으로 — changeExpenseVendor와 같은 결(거래처 칸은 비우고 증빙 종류는 그대로 — 직원에게는 기본 증빙이 없다).
export async function changeExpensePayeeUser(
  viewer: Viewer,
  input: { expenseId: string; userId: string; expectedVersion: number },
  deps?: { now?: Date },
): Promise<{ version: number }> {
  if (!(await can(viewer, "expenses", "write"))) throw new ForbiddenError("지출결의 작성 권한 없음");
  const row = await findEditableExpense(viewer, input.expenseId);
  const user = await usablePayeeUser(viewer, input.userId, deps?.now);
  const fields: ExpenseDraftFields = { payeeUserId: user.id, vendorId: null };
  const saved = await updateDraftIfVersion(viewer, { id: row.id, expectedVersion: input.expectedVersion, fields, updatedBy: viewer.id });
  if (!saved) {
    const latest = await findExpenseById(viewer, row.id);
    throw new ExpenseConflictError(latest?.updatedAt ?? row.updatedAt);
  }
  return { version: saved.version };
}

// 05-07 견적 줄 바꾸기 · 고르기 — 기안자의 작성 중 문서를 새 줄 문서로 다시 채운다(거래처 · 증빙 종류 = 새 줄 거래처 기본값 · 공급가액 = 새 줄 남은 실행가 ·
// 분할 여부 = 앞 회차 유무 · 팀 비용 칸 null — 팀 비용 문서도 줄로 옮길 수 있다). 새 줄은 서버가 다시 판정한다(createExpenseFromLines와 같은 문자열).
// 그 줄에 내 다른 작성 중 문서가 있으면 바꾸지 않고 { redirectTo }(부분 UNIQUE와 같은 판정). 번호 있는 문서(F6)는 같은 프로젝트 줄만 · 번호 있는 팀 비용 문서는
// 줄로 옮길 수 없다 — 05-09가 반려 · 회수 문서를 편집 가능으로 넓혀 여기서 실제로 닿는다.
export async function changeExpenseLine(
  viewer: Viewer,
  input: { expenseId: string; lineId: string; expectedVersion: number },
): Promise<{ version: number } | { redirectTo: string }> {
  const [canWriteExpense, canWriteProject] = await Promise.all([can(viewer, "expenses", "write"), can(viewer, "projects", "write")]);
  if (!canWriteExpense || !canWriteProject) throw new ForbiddenError("지출결의 작성 권한 없음");
  const row = await findEditableExpense(viewer, input.expenseId);
  const line = UUID_SHAPE.test(input.lineId) ? await findQuoteLineById(viewer, input.lineId) : null;
  const revision = line ? await findQuoteRevisionById(viewer, line.revisionId) : null;
  if (!line || !revision) throw new ExpenseNotFoundError();
  if (row.number !== null && (row.projectId === null || revision.projectId !== row.projectId)) throw new GateBlockedError(NUMBERED_SAME_PROJECT_ONLY);
  if (row.quoteLineId === line.id) return { version: row.version };

  const [gateEnabled, teamScope, rowScope] = await Promise.all([
    getSettingValue(PROJECT_CUSTOMER_APPROVAL_GATE),
    loadActorTeamScope(viewer, { todayKst: seoulToday() }),
    projectRowScope(viewer, undefined, "write"),
  ]);
  const facts = await loadProjectFacts(viewer, revision.projectId, gateEnabled, rowScope);
  if (!facts) throw new ExpenseNotFoundError();
  const memberProjectIds = await listLiveMemberProjectIds(viewer, viewer.id, [facts.project.id]);
  if (!canWriteExpenseOnProject(facts.project, { viewerId: viewer.id, teamScope, memberProjectIds })) throw new ForbiddenError("지출결의 작성 권한 없음");
  const staticReason = staticLineBlock(line, facts);
  if (staticReason) throw new GateBlockedError(staticReason);

  // 같은 줄의 내 작성 중 문서로 보내는 것은 작성 중 문서끼리만(번호 있는 문서는 부분 UNIQUE 밖 — 제 번호 문서를 떠나지 않는다).
  const existing = row.number === null ? await findDraftByLineAndDrafter(viewer, { quoteLineId: line.id, drafterId: viewer.id }) : null;
  if (existing) return { redirectTo: existing.id };
  const door = doorFor(line, (await listNumberedByLineage(viewer, facts.project.id)).get(line.id) ?? []);
  const doorReason = doorBlock(door);
  if (doorReason) throw new GateBlockedError(doorReason);
  if (!line.vendorId || !door.remaining) throw new GateBlockedError(NO_VENDOR);

  const vendor = await findVendorById(viewer, line.vendorId);
  const supply = moneyToColumns({ currency: door.remaining.currency, amount: door.remaining.amount, fxRate: await recentFxRate(door.remaining.currency) });
  const fields: ExpenseDraftFields = {
    projectId: facts.project.id,
    quoteLineId: line.id,
    vendorId: line.vendorId,
    payeeUserId: null,
    evidenceType: vendor?.defaultEvidenceType ?? null,
    supplyCurrency: supply.currency,
    supplyForeignAmount: supply.foreignAmount,
    supplyFxRate: supply.fxRate,
    supplyAmountKrw: supply.amountKrw,
    installment: door.forcedInstallment,
    teamExpenseKind: null,
    usageDate: null,
    content: null,
    attributedTeamId: null,
  };
  let saved: ExpenseRow | null;
  try {
    // 07.2-17(T-07.2-17-02): 다른 프로젝트 줄로 옮기는 쓰기는 그 프로젝트 행을 잠근 뒤 보관 여부를 다시 본다(잠금 순서 프로젝트 → 문서).
    saved = await withTransaction(async (tx) => {
      const lockedProject = await lockProjectForWrite(viewer, facts.project.id, tx);
      if (!lockedProject || lockedProject.archivedAt !== null) throw new ExpenseNotFoundError();
      return updateDraftIfVersion(viewer, { id: row.id, expectedVersion: input.expectedVersion, fields, updatedBy: viewer.id }, tx);
    });
  } catch (error) {
    // 같은 줄에 내 작성 중 문서가 그 사이 생겼다(부분 UNIQUE) — 새 문서를 만들지 않고 그 문서로 보낸다.
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    const raced = code === "23505" ? await findDraftByLineAndDrafter(viewer, { quoteLineId: line.id, drafterId: viewer.id }) : null;
    if (raced) return { redirectTo: raced.id };
    throw error;
  }
  if (!saved) {
    const latest = await findExpenseById(viewer, row.id);
    throw new ExpenseConflictError(latest?.updatedAt ?? row.updatedAt);
  }
  return { version: saved.version };
}

// ── 제출 ──────────────────────────────────────────────────────────────

export type SubmitExpenseResult =
  | { kind: "submitted"; expenseId: string; number: string; instanceId: string; version: number; round: number }
  | { kind: "already_submitted"; expenseId: string; number: string };

export function remainingText(remaining: Money, basis: "foreign" | "krw"): string {
  return basis === "foreign" ? `${remaining.currency} ${formatForeignAmount(remaining.amount)}` : formatKrw(remaining.amountKrw);
}

// 트랜잭션 전: 기안자 문서 읽기 · 세금 계산 · 결재선 스냅숏(prepareSubmission) · 번호 서식. 트랜잭션 안(tx 호출만):
// 프로젝트 행 잠금 → 문서 행 잠금 → 이미 제출됨 판정 → version → 다시 판정(증빙 수는 tx로 — 증빙 추가 · 삭제도 같은
// 지출결의 행을 잠근다) → 스냅숏 → 결재 인스턴스 · 로그 → 마지막
// 쓰기로 번호(카운터 행 잠금을 가장 짧게).
// 05-09 다시 제출 갈래(번호 있음 · 결재 반려/회수): 같은 잠금 순서(프로젝트 → 지출결의 → 결재 인스턴스) · 게이트 재판정(④는 자기 자신 제외) ·
// 스냅숏 다시 저장 · resubmitDocument(차수 + 1, 트랜잭션 전 prepareSubmission의 지금 설정 결재선) · 번호 부여 없음. input.expectedVersion은
// 문서 version이고, 인스턴스 version은 클라이언트에게 받지 않고 지출결의 행을 잠근 뒤 읽는다(P3-7 — 증빙 변경도 같은 행을 먼저 잠근다).
// 처음 제출 시각(submitted_at)은 그대로 둔다 — 같은 줄 분할 회차 순서 · 회차 번호가 다시 제출로 바뀌지 않는다.
// deps.afterLock — 테스트가 두 잠금(프로젝트 → 지출결의)을 잡은 직후에 멈춰 경합 순서를 고정한다(ARCHITECTURE §4-8 (5)).
export async function submitExpense(
  viewer: Viewer,
  input: { expenseId: string; expectedVersion: number },
  deps?: { afterLock?: () => Promise<void>; now?: Date },
): Promise<SubmitExpenseResult> {
  const row = UUID_SHAPE.test(input.expenseId) ? await findExpenseById(viewer, input.expenseId) : null;
  if (!row || row.drafterId !== viewer.id) throw new ExpenseNotFoundError();
  if (!(await can(viewer, "expenses", "write"))) throw new ForbiddenError("지출결의 작성 권한 없음");
  // 팀 비용 문서는 프로젝트가 없다 — 프로젝트 행 잠금 · 고객 승인 판정 없이 지출결의 행 잠금만.
  const projectRow = row.projectId ? await findProjectById(viewer, row.projectId) : null;
  if (!projectRow && !isTeamCostRow(row)) throw new ExpenseNotFoundError();
  // 07-16(SC-02): 저장된 희망 지급일 · 사유가 짝 · 오늘 이후를 지켜야 제출된다(임시 저장과 같은 판정 — 지났으면 `희망일 지남`).
  assertRequestedPayment(row, seoulToday(deps?.now), { on: "submit" });

  const schedules = await loadExpenseSchedules(viewer, [row], deps?.now);
  const tax = await computeExpenseTax(viewer, withEffectiveDate(row, schedules));
  const earliestIssuedOn = scheduleOf(schedules, row.id).earliestEvidenceIssuedOn;
  const pre = projectRow ? await loadSubmitPre(viewer, projectRow) : null;
  const codes = await loadSubmitCodes(viewer);
  const prepared = await prepareSubmission(viewer, {
    kind: EXPENSE_DOCUMENT_KIND,
    drafterId: viewer.id,
    doc: { teamId: expenseRouteDocTeamId(projectRow?.teamId ?? null, row.attributedTeamId) },
  });
  // 06-13 「06-03 tx 규약」: 온라인구매 문 설정은 트랜잭션 전에 읽는다(잠근 줄의 거래처 이름만 tx로).
  const onlineVendorName = row.quoteLineId ? await getSettingValue(PURCHASE_ONLINE_VENDOR_NAME) : "";
  const numbering = projectRow
    ? ({ kind: "project", projectNumber: projectRow.number, format: await loadExpenseNumberFormat() } as const)
    : ({ kind: "team", format: await loadDocumentNumberFormat("expense_team") } as const);
  // 팀 비용 번호 연도 = 제출일(서울)의 연도.
  const teamNumberYear = Number(seoulToday(deps?.now).slice(0, 4));
  // /review F1 · /cso CSO-PR5-1: 프로젝트 쓰기 권리(네 입구와 같은 판정)를 tx 안에서 다시 잰다 — 범위는 tx 전에 읽는다.
  const writeScope = projectRow
    ? await Promise.all([projectRowScope(viewer, undefined, "write"), loadActorTeamScope(viewer, { todayKst: seoulToday(deps?.now) })])
    : null;

  return withTransaction(async (tx): Promise<SubmitExpenseResult> => {
    // 06-13(B-1 · N-3): 전역 잠금 순서 프로젝트 행 → 견적 줄(id 순, 줄 하나) → 문서 행. 줄 id는 트랜잭션 전에 읽은 값이고,
    // 잠근 문서의 줄이 그 사이 바뀌었으면 잠그지 않은 줄로 판정하지 않고 충돌로 막는다.
    const lockedProject = projectRow ? await lockProjectForWrite(viewer, projectRow.id, tx) : null;
    if (row.quoteLineId) await lockQuoteLines(viewer, [row.quoteLineId], tx);
    const locked = await lockExpenseForUpdate(viewer, row.id, tx);
    await deps?.afterLock?.();
    if (!locked) throw new ExpenseNotFoundError();
    // 07.2-17: 보관된 프로젝트에는 올리지 않는다 — 보관함 권한자도 같다(잠근 행으로 판정).
    if (projectRow && (!lockedProject || lockedProject.archivedAt !== null)) throw new ExpenseNotFoundError();
    if (locked.quoteLineId !== row.quoteLineId) throw new ExpenseConflictError(locked.updatedAt);
    let resubmit: { instanceId: string; version: number } | null = null;
    if (locked.number !== null && locked.closedAt !== null) throw new ExpenseCloseRefusedError(EXPENSE_ALREADY_CLOSED);
    if (locked.number !== null) {
      const instance = await findExpenseApprovalInstance(viewer, { documentKind: EXPENSE_DOCUMENT_KIND, documentId: locked.id }, tx);
      if (instance && ACTIVE_STATUSES.has(instance.status)) return { kind: "already_submitted", expenseId: locked.id, number: locked.number };
      if (!instance || !EDITABLE_STATUSES.has(instance.status)) throw new ExpenseConflictError(locked.updatedAt);
      resubmit = { instanceId: instance.id, version: instance.version };
    }
    // 이미 제출된 문서의 재시도(응답을 잃은 경우)는 위에서 already_submitted로 끝난다 — 쓰기 판정은 작성 중 · 재제출에만.
    if (lockedProject && writeScope) {
      // 보임이 먼저(없는 것과 같게) — 떼인 참여자처럼 참여로만 보이던 사람에게는 없는 문서다. 보이지만 못 쓰면 권한 없음.
      const [rowScope, teamScope] = writeScope;
      if (!(await findProjectInScope(viewer, rowScope, lockedProject.id, tx))) throw new ExpenseNotFoundError();
      const memberProjectIds = await listLiveMemberProjectIds(viewer, viewer.id, [lockedProject.id], tx);
      if (!canWriteExpenseOnProject(lockedProject, { viewerId: viewer.id, teamScope, memberProjectIds })) throw new ForbiddenError("지출결의 작성 권한 없음");
    }
    if (locked.version !== input.expectedVersion) throw new ExpenseConflictError(locked.updatedAt);
    // 07.1-16(PR #324 Codex): 편집 가능 상태의 증빙 붙이기 · 떼기는 문서 version을 올리지 않는다 — 세금을 셈한 가장 이른 발행일이
    // 잠근 뒤 다르면 그 세금으로 찍지 않고 충돌로 막는다(다시 제출하면 지금 붙임으로 셈한다).
    if (((await listEarliestIssuedOnForExpenses(viewer, [locked.id], tx)).get(locked.id) ?? null) !== earliestIssuedOn) {
      throw new ExpenseConflictError(locked.updatedAt);
    }

    // 잠근 프로젝트 행 · tx로 읽은 차수 · 줄 · 문 · 증빙 수로 같은 규칙을 다시 판정한다(T-05-601).
    const { facts, line, numbered, door, closedInstallments } = await loadSubmitFacts(viewer, locked, lockedProject ?? projectRow, pre, tax, codes, tx);
    // 06-13(EXP-06): 지급 완료 잠금은 05 ④보다 먼저 — 입력은 05 계보 사슬 번호 문서(`numbered`, X-3 · R-7) 그대로.
    if (door) {
      const others = numbered.filter((doc) => doc.id !== locked.id);
      const paidFacts = await findExpenseDocFacts(viewer, others.map((doc) => doc.id), tx);
      const paidLock = await gate(locked, "expense.line-paid-lock", {
        door: door.state,
        docs: others.map((doc) => ({ number: doc.number ?? "", installment: doc.installment, paid: paidFacts.get(doc.id)?.paid ?? false })),
      });
      if (!paidLock.allowed) throw new GateBlockedError(paidLock.reason);
    }
    const decision = await gate(locked, "expense.submit", buildExpenseSubmitContext(facts));
    if (!decision.allowed) throw new GateBlockedError(decision.reason);
    if (locked.quoteLineId) {
      // 06-13(EXP-07 · D-609 — 06-07 I-2를 합침): 잠근 줄의 계보 사슬에 카드 사용 · `신청됨` 구매 요청이 이어져 있으면 막고(한 번만 판정),
      // 온라인구매 협력사 줄이면 구매 요청 문으로 보낸다. 둘 다 같은 tx로 읽는다.
      const links = (await findLineLinks(viewer, [locked.quoteLineId], tx)).get(locked.quoteLineId);
      const dual = await gate(locked, "card.dual-link-block", { side: "expense", links: links ?? { expenses: [], cardUsages: [], purchaseRequests: [] } });
      if (!dual.allowed) throw new GateBlockedError(dual.reason);
      const vendorName = (await findLineVendorNames(viewer, [locked.quoteLineId], tx)).get(locked.quoteLineId) ?? null;
      const lineDoor = await gate(locked, "purchase.line-door", { side: "expense", door: resolveLineDoor({ vendorName }, onlineVendorName), vendorName });
      if (!lineDoor.allowed) throw new GateBlockedError(lineDoor.reason);
      const current = supplyMoney(locked);
      if (line && current) {
        const others = numbered.filter((doc) => doc.id !== locked.id).flatMap((doc) => supplyMoney(doc) ?? []);
        const cap = remainingForInstallments(lineExecution(line), others, current);
        if (cap.exceeds) throw new ExpenseFieldError("supplyAmount", `남은 실행가 ${remainingText(cap.remaining, cap.basis)} 넘음 · 공급가액 고치기`);
      }
    }
    if (tax.unavailable) throw new GateBlockedError(TAX_UNAVAILABLE);
    // 06.1-12(카드 R2 · 재검토 2회차 N-2): 다시 올리면 앞 회차 결재 중 자동 확인을 지운다 — 게이트를 다 지난 뒤 · 상태를 바꾸기 전, 같은 tx.
    await recheckEvidenceConfirmation(viewer, { expenseId: locked.id }, tx);

    const installment = locked.installment || Boolean(door?.forcedInstallment);
    const firstSubmittedAt = resubmit ? locked.submittedAt : null;
    const submittedAt = firstSubmittedAt ?? deps?.now ?? new Date();
    // 다시 제출 회차 = 제 회차(처음 제출 때 받은 자리)를 계보의 다른 문서가 쓰지 않으면 그대로, 아니면(PR #162 리뷰 P2 — 다른 줄에서
    // 옮겨 저장한 문서) 계보 회차 중 가장 큰 값 + 1. 처음 제출도 가장 큰 값 + 1이다(installmentSeqFor).
    const installmentSeq = !installment
      ? null
      : installmentSeqFor(
          // 06-28(X-9): 종결 분할 문서의 회차도 「다른 문서」다 — 그 회차를 다시 쓰지 않는다.
          [...numbered.filter((doc) => doc.id !== locked.id), ...closedInstallments],
          resubmit ? locked.installmentSeq : null,
        );
    await saveSubmissionSnapshot(
      viewer,
      {
        id: locked.id,
        taxSnapshot: {
          taxRuleKind: tax.ruleKind,
          taxRate: tax.rate === null ? null : tax.rate.toFixed(6),
          taxRateSettingId: tax.historizedId,
          taxRateEffectiveFrom: tax.rateEffectiveFrom,
          taxCompanyBorneMethod: tax.method,
          taxBasisDate: tax.basisDate,
          vatKrw: tax.vatKrw,
          withholdingKrw: tax.withholdingKrw,
          companyBorneKrw: tax.companyBorneKrw,
          payableKrw: tax.payableKrw,
        },
        installment,
        installmentSeq,
        submittedAt,
        updatedAt: deps?.now ?? new Date(),
      },
      tx,
    );
    if (resubmit) {
      const again = await resubmitDocument(viewer, prepared, { instanceId: resubmit.instanceId, expectedVersion: resubmit.version }, tx);
      return { kind: "submitted", expenseId: locked.id, number: locked.number ?? "", instanceId: resubmit.instanceId, version: again.version, round: again.round };
    }
    const instance = await submitDocument(viewer, prepared, { documentId: locked.id }, tx);
    const { number } =
      numbering.kind === "project"
        ? await allocateExpenseNumber(viewer, { projectNumber: numbering.projectNumber, format: numbering.format }, tx)
        : await allocateDocumentNumber(viewer, { counterKey: "expense_team", year: teamNumberYear, format: numbering.format }, tx);
    await setExpenseNumber(viewer, { id: locked.id, number }, tx);
    return { kind: "submitted", expenseId: locked.id, number, instanceId: instance.id, version: instance.version, round: instance.currentRound };
  });
}

// ── 작성 중 삭제 · 되돌리기(05-09) ─────────────────────────────────────────

// 기안자의 작성 중(번호 없는) 문서만 소프트 삭제 — 같은 tx에 document_delete 로그. 확인 창 대신 화면 토스트 `되돌리기`(restoreExpenseDraft).
export async function deleteExpenseDraft(viewer: Viewer, input: { expenseId: string; expectedVersion: number }): Promise<{ expenseId: string }> {
  if (!(await can(viewer, "expenses", "write"))) throw new ForbiddenError("지출결의 작성 권한 없음");
  const row = UUID_SHAPE.test(input.expenseId) ? await findExpenseById(viewer, input.expenseId) : null;
  if (!row || row.drafterId !== viewer.id || row.number !== null) throw new ExpenseNotFoundError();
  const gate = await loadActionLogGate();
  return withTransaction(async (tx) => {
    const deleted = await softDeleteDraft(viewer, { id: row.id, expectedVersion: input.expectedVersion, deletedBy: viewer.id }, tx);
    if (!deleted) {
      const latest = await findExpenseById(viewer, row.id, tx);
      if (!latest || latest.number !== null) throw new ExpenseNotFoundError();
      throw new ExpenseConflictError(latest.updatedAt);
    }
    // 증빙 파일도 같은 시각으로 뗀다(되돌리기가 그 시각의 파일만 되살린다).
    await markOwnerFilesRemoved(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerId: row.id, removedBy: viewer.id, at: deleted.deletedAt ?? new Date() }, tx);
    // 06.1-06(E22): 붙은 증빙 기록은 사유와 함께 풀로 돌아간다(되살리기는 붙임을 다시 만들지 않는다 — 뗀 기록 그대로).
    // 뗀 붙임 수는 주인 쓰기 로그 detail에 싣는다(독립 검토 P3-5 — 새 행동 종류 없음 · 0이면 칸 없음).
    const detachedLinks = await detachLiveLinksForOwner(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerId: row.id, reason: AUTO_DETACH_REASONS.expenseDelete }, tx);
    await recordActionInTx(
      viewer,
      {
        actionType: "document_delete",
        entity: "expense",
        entityId: row.id,
        documentId: row.id,
        detail: { kind: EXPENSE_DOCUMENT_KIND, ...(detachedLinks > 0 ? { detachedEvidenceLinks: detachedLinks } : {}) },
      },
      tx,
      gate,
    );
    return { expenseId: row.id };
  });
}

// 지운 내 작성 중 문서를 되살린다. 그 사이 같은 줄에 내 새 작성 중 문서가 생겨 부분 UNIQUE가 막으면 되살리지 않고 그 문서 id(화면이 그 문서를 연다).
// 이미 되살린 문서면 그 id 그대로.
export async function restoreExpenseDraft(viewer: Viewer, input: { expenseId: string }): Promise<{ expenseId: string }> {
  if (!(await can(viewer, "expenses", "write"))) throw new ForbiddenError("지출결의 작성 권한 없음");
  if (!UUID_SHAPE.test(input.expenseId)) throw new ExpenseNotFoundError();
  const row = await findDeletedDraftById(viewer, input.expenseId);
  if (!row || row.drafterId !== viewer.id) {
    const alive = await findExpenseById(viewer, input.expenseId);
    if (alive && alive.drafterId === viewer.id && alive.number === null) return { expenseId: alive.id };
    throw new ExpenseNotFoundError();
  }
  const gate = await loadActionLogGate();
  try {
    return await withTransaction(async (tx) => {
      // 07.2-17(T-07.2-17-02): 보관된 프로젝트의 지운 문서는 되살리지 않는다 — 프로젝트 행을 먼저 잠그고(잠금 순서 프로젝트 → 문서) 잠근 행으로 판정.
      if (row.projectId) {
        const lockedProject = await lockProjectForWrite(viewer, row.projectId, tx);
        if (!lockedProject || lockedProject.archivedAt !== null) throw new ExpenseNotFoundError();
      }
      const restored = await restoreDraft(viewer, { id: row.id, drafterId: viewer.id }, tx);
      if (!restored) throw new ExpenseNotFoundError();
      if (row.deletedAt) await restoreOwnerFilesRemovedAt(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerId: row.id, removedAt: row.deletedAt, scopeKinds: duplicateScopeKinds(EXPENSE_DOCUMENT_KIND) }, tx);
      await recordActionInTx(
        viewer,
        { actionType: "document_update", entity: "expense", entityId: row.id, documentId: row.id, detail: { kind: EXPENSE_DOCUMENT_KIND, change: "restore" } },
        tx,
        gate,
      );
      return { expenseId: restored.id };
    });
  } catch (error) {
    if (!isUniqueViolation(error, "expenses_line_drafter_draft_uniq") || !row.quoteLineId) throw error;
    const existing = await findDraftByLineAndDrafter(viewer, { quoteLineId: row.quoteLineId, drafterId: viewer.id });
    if (!existing) throw error;
    return { expenseId: existing.id };
  }
}

// ── 회수(05-09) ───────────────────────────────────────────────────────

// 되돌리기 `{ expenseId, undo: true, round }`(토스트가 가진 차수만 — 인스턴스 version을 받지 않는다) · 문서 화면 회수
// `{ expenseId, expectedInstanceVersion }`(화면이 본 값, 04.1과 같은 뜻). 둘 다 04.1 withdrawDocument(인스턴스만 잠그는 그 tx)에 위임한다.
export type WithdrawExpenseInput = { expenseId: string; undo: true; round: number } | { expenseId: string; expectedInstanceVersion: number };

// 되돌리기가 열린 상태 = 지금 차수가 토스트의 차수 · 상태 submitted · 지금 차수 처리(승인 · 반려) 기록 없음. 아니면 늦은 되돌리기 거부 —
// 가장 최근 처리 기록의 처리자 · 시각 · 동작(없으면 인스턴스를 마지막으로 바꾼 사람 · 시각 · 상태, 04.1 충돌 문구).
async function undoRefusal(viewer: Viewer, graph: ApprovalGraph, round: number, deps?: ApprovalDeps): Promise<ExpenseUndoRefusedError | null> {
  const { instance } = graph;
  const steps = graph.routes.find((route) => route.round === instance.currentRound)?.steps ?? [];
  const acted = steps
    .flatMap((step) => (step.action !== null && step.actedAt !== null ? [{ ...step, actedAt: step.actedAt }] : []))
    .sort((a, b) => b.actedAt.getTime() - a.actedAt.getTime())[0];
  if (instance.currentRound === round && instance.status === "submitted" && !acted) return null;
  const namesVisible = await visible(viewer, "approval.value", deps?.findVisibility ? { findVisibility: deps.findVisibility } : undefined);
  if (acted && (acted.action === "approved" || acted.action === "rejected")) {
    const actorName = namesVisible ? acted.actedByName : null;
    // 06.6 D-6609: 기안자 아닌 사람의 승인이 있으면 문서 화면 회수도 막혀 꼬리는 새로 고침.
    const withdrawable = IN_PROGRESS_STATUSES.has(instance.status) && !hasPriorApproval(steps, instance.drafterId);
    const message = buildLateUndoMessage({ actorName, at: acted.actedAt, action: acted.action, withdrawable });
    return new ExpenseUndoRefusedError(message, { actorName, at: acted.actedAt, status: acted.action });
  }
  const actorName = namesVisible && instance.updatedBy === instance.drafterId ? instance.drafterName : null;
  const message = buildConflictMessage({
    status: instance.status as ApprovalStatus,
    round: instance.currentRound,
    actorName,
    at: instance.updatedAt,
    attempted: "withdraw",
    versionReason: instance.versionReason === "evidence" ? "evidence" : null,
  });
  return new ExpenseUndoRefusedError(message, { actorName, at: instance.updatedAt, status: instance.status });
}

export async function withdrawExpense(
  viewer: Viewer,
  input: WithdrawExpenseInput,
  deps?: ApprovalDeps,
): Promise<{ status: string; version: number; round: number }> {
  const row = UUID_SHAPE.test(input.expenseId) ? await findExpenseById(viewer, input.expenseId) : null;
  if (!row || row.drafterId !== viewer.id || row.number === null) throw new ExpenseNotFoundError();
  const readGraph = async () => {
    const graph = await findApprovalGraphByDocument(viewer, { documentKind: EXPENSE_DOCUMENT_KIND, documentId: row.id });
    if (!graph) throw new ExpenseNotFoundError();
    return graph;
  };
  if ("expectedInstanceVersion" in input) {
    const graph = await readGraph();
    const done = await withdrawDocument(viewer, { instanceId: graph.instance.id, expectedVersion: input.expectedInstanceVersion }, deps);
    return { status: done.status, version: done.version, round: graph.instance.currentRound };
  }
  // 읽은 version으로 회수 — 읽기와 회수 사이에 결재자가 처리하면 04.1 충돌이 나고, 다시 읽어 늦은 되돌리기 거부로 올린다(처리 기록이
  // 없이 version만 오른 경우 — 결재 중 증빙 붙이기 — 는 새 version으로 한 번 더).
  const attempt = async () => {
    const graph = await readGraph();
    const refusal = await undoRefusal(viewer, graph, input.round, deps);
    if (refusal) throw refusal;
    const done = await withdrawDocument(viewer, { instanceId: graph.instance.id, expectedVersion: graph.instance.version }, deps);
    return { status: done.status, version: done.version, round: graph.instance.currentRound };
  };
  try {
    return await attempt();
  } catch (error) {
    if (!(error instanceof ApprovalConflictError)) throw error;
    return attempt();
  }
}

// ── 종결(06-28 · C10 · U-3) ──────────────────────────────────────────────

// 종결 문서에 다시 손대는 요청(다시 제출 · 종결 · 증빙)의 거부 문구 — 「거부 — 문서 화면 동시성」 꼴.
export const EXPENSE_ALREADY_CLOSED = "이미 종결 · 새로 고침";

export class ExpenseCloseRefusedError extends UserFacingError {}

// 결재 중 · 결재 통과 문서에 온 종결의 거부 문구(/review I2 · m3) — 「상태 · 다음 행동」 꼴. 반려 · 회수 뒤 다시 제출되어 지금 차수가
// 제출 그대로(submitted · 차수 > 1)면 S23 `{기안자}이 {HH:MM}에 다시 제출함`(시각 = 지금 차수 결재선의 제출 시각), 결재 통과면 04.1
// 「거부 — 동시 처리」 `최종 승인됨`(회수 시도와 같은 끝난 문서), 그 밖(한 번도 반려되지 않은 제출 · 승인 진행 중)은 상태 낱말 `결재 중`.
async function activeCloseRefusal(
  viewer: Viewer,
  input: { expenseId: string; status: string; currentRound: number; drafterName: string | null },
  tx: DbOrTx,
): Promise<string> {
  if (input.status === "approved") return "최종 승인됨 · 새로 고침";
  if (input.status === "submitted" && input.currentRound > 1) {
    const graph = await findApprovalGraphByDocument(viewer, { documentKind: EXPENSE_DOCUMENT_KIND, documentId: input.expenseId }, tx);
    const route = graph?.routes.find((candidate) => candidate.round === input.currentRound);
    if (route) return buildResubmittedMessage({ drafterName: input.drafterName, at: route.submittedAt });
  }
  return "결재 중 · 새로 고침";
}

// 종결할 수 있는 사람 = 그 문서의 기안자(지출결의 쓰기 권한) ∨ 지급 권한자(expenses.payments 쓰기 — 06-27 「C9-종결키」).
async function canCloseExpense(viewer: Viewer, row: Pick<ExpenseRow, "drafterId">): Promise<boolean> {
  if (row.drafterId === viewer.id && (await can(viewer, "expenses", "write"))) return true;
  return can(viewer, "expenses.payments", "write");
}

// 반려 · 회수(번호 있음) 문서를 사유와 함께 끝낸다 — 되돌림 없음 · 번호 재사용 없음. 결재 인스턴스 상태값은 건드리지 않는다.
// 트랜잭션 전(06-03 tx 규약): 보임 · 행위자 · 사유 · 로그 게이트. 트랜잭션 안: 지출결의 행 잠금 → 종결 여부 → 같은 tx의 결재 상태 →
// 문서 version → 종결 칸 셋(version + 1) → 끌 수 없는 status_change 로그. 잠금은 지출결의 행 하나다(역순 잠금 없음).
// deps.afterLock — 테스트가 잠금 직후에 멈춰 다시 제출과의 경합 순서를 고정한다(submitExpense와 같은 꼴).
export async function closeExpense(
  viewer: Viewer,
  input: { expenseId: string; expectedVersion: number; reason: string },
  deps?: { afterLock?: () => Promise<void>; now?: Date },
): Promise<{ version: number }> {
  const row = UUID_SHAPE.test(input.expenseId) ? await findExpenseById(viewer, input.expenseId) : null;
  if (!row || row.number === null) throw new ExpenseNotFoundError();
  // 존재를 드러내지 않는다 — 보이지 않거나 행위자가 아니면 없는 문서(05 회수와 같이).
  if (!(await canSeeExpense(viewer, row)) || !(await canCloseExpense(viewer, row))) throw new ExpenseNotFoundError();
  const reason = input.reason.trim();
  if (reason.length === 0) throw new ExpenseCloseRefusedError(REJECT_REASON_EMPTY_MESSAGE);
  if (reason.length > REJECT_REASON_MAX) throw new ExpenseCloseRefusedError(REJECT_REASON_TOO_LONG_MESSAGE);
  // 다시 제출과 겹쳐 진 쪽의 문구 재료 — 이름은 트랜잭션 전에 읽는다.
  const drafterName = (await findUserById(viewer, row.drafterId))?.name ?? null;
  const gate = await loadActionLogGate();
  const now = deps?.now ?? new Date();

  return withTransaction(async (tx) => {
    const locked = await lockExpenseForUpdate(viewer, row.id, tx);
    await deps?.afterLock?.();
    if (!locked || locked.number === null) throw new ExpenseNotFoundError();
    if (locked.closedAt !== null) throw new ExpenseCloseRefusedError(EXPENSE_ALREADY_CLOSED);
    const instance = await findExpenseApprovalInstance(viewer, { documentKind: EXPENSE_DOCUMENT_KIND, documentId: locked.id }, tx);
    if (instance && ACTIVE_STATUSES.has(instance.status)) {
      throw new ExpenseCloseRefusedError(await activeCloseRefusal(viewer, { expenseId: locked.id, status: instance.status, currentRound: instance.currentRound, drafterName }, tx));
    }
    if (!instance || !EDITABLE_STATUSES.has(instance.status)) throw new ExpenseNotFoundError();
    if (locked.version !== input.expectedVersion) throw new ExpenseConflictError(locked.updatedAt);
    const closed = await closeExpenseRow(viewer, { id: locked.id, expectedVersion: input.expectedVersion, closedBy: viewer.id, reason, now }, tx);
    if (!closed) throw new ExpenseConflictError(locked.updatedAt);
    // 06.1-06(Round 2 eng P1-1): 종결 문서의 살아 있는 붙임이 기록을 부분 유니크로 영영 묶지 않게 같은 트랜잭션에서 뗀다.
    const detachedLinks = await detachLiveLinksForOwner(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerId: locked.id, reason: AUTO_DETACH_REASONS.expenseClose }, tx);
    await recordActionInTx(
      viewer,
      {
        actionType: "status_change",
        entity: "expense",
        entityId: locked.id,
        documentId: locked.id,
        detail: { kind: EXPENSE_DOCUMENT_KIND, from: instance.status, to: "closed", reason, ...(detachedLinks > 0 ? { detachedEvidenceLinks: detachedLinks } : {}) },
      },
      tx,
      gate,
    );
    return { version: closed.version };
  });
}

// ── 제출 판정 사실(05-06 — 미리보기 · 제출 공용) ──────────────────────────

// 트랜잭션 전에 읽는 사실 — 고객 승인 게이트 설정과 담당 PM 이름.
type SubmitPre = { gateEnabled: boolean; pmName: string };

async function loadSubmitPre(viewer: Viewer, projectRow: ProjectRow): Promise<SubmitPre> {
  const [gateEnabled, pm] = await Promise.all([getSettingValue(PROJECT_CUSTOMER_APPROVAL_GATE), findUserById(viewer, projectRow.pmUserId)]);
  return { gateEnabled, pmName: pm?.name ?? "" };
}

type SubmitFacts = {
  facts: ExpenseSubmitFacts;
  line: QuoteLineRow | null;
  numbered: NumberedLineExpense[];
  door: ExpenseLineDoor | null;
  // 06-28(X-9): 같은 사슬의 종결 분할 문서 — 회차 번호 입력에만.
  closedInstallments: { id: string; installmentSeq: number | null }[];
};

// 규칙 `expense.submit`의 사실 — 미리보기는 기본 연결로, 제출은 tx로 읽는다(차수 · 줄 · 문 · 증빙 수 · 금액). 팀 비용 문서는 프로젝트 행이 없다(null).
async function loadSubmitFacts(
  viewer: Viewer,
  row: ExpenseRow,
  projectRow: ProjectRow | null,
  pre: SubmitPre | null,
  tax: ExpenseTaxResult,
  codes: SubmitCodes,
  tx?: DbOrTx,
): Promise<SubmitFacts> {
  const line = row.quoteLineId ? await findQuoteLineById(viewer, row.quoteLineId, tx) : null;
  const latest = projectRow ? await findLatestQuoteRevision(viewer, projectRow.id, tx) : null;
  const chained = line && row.projectId ? await listNumberedByLineChain(viewer, { projectId: row.projectId, lineId: line.id }, tx) : null;
  const numbered = chained?.numbered ?? [];
  // 번호 문서 목록 다음에 읽는다 — 그사이 종결이 커밋돼도 그 문서는 두 목록 중 하나 이상에 든다(회차가 겹치지 않는다).
  const closedInstallments = chained ? await listClosedInstallmentsByLines(viewer, chained.chainLineIds, tx) : [];
  const door = line ? doorFor(line, numbered, row.id) : null;
  // 06.1-12(PA-SUBMITCOUNT): 증빙 건수 = 살아 있는 05 파일 + 살아 있는 증빙 붙임(같은 tx). 금액이 아니라 건수다.
  const sources = (await evidenceSourcesOf(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerIds: [row.id] }, tx)).get(row.id);
  const evidenceCount = (sources?.fileCount ?? 0) + (sources?.linkCount ?? 0);
  // 06.1-12(카드 R4): 붙은 기록의 증빙 종류도 짝을 잰다 — 살아 있는 붙임 기록(같은 tx). 짝 설정 · 이름 표는 트랜잭션 전에 읽은 codes다.
  const linkedRecords = await listLiveLinksWithRecords(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerIds: [row.id] }, tx);
  // 06.5 결정 맥락 15 · D-6507: 돈 갈 곳은 문서 지급처 칸 — 견적 줄의 거래처를 읽지 않는다. 계좌이체면 그 지급처의 계좌 유무를 같은 tx로 본다.
  const payee = documentPayee(row);
  const account = payee && row.paymentMethod === BANK_TRANSFER_PAYMENT_METHOD ? await findPayeeAccountPresence(viewer, payee, tx) : undefined;
  const facts: ExpenseSubmitFacts = {
    customerApproval:
      row.quoteLineId && latest && projectRow && pre
        ? {
            status: projectRow.status,
            revisionSeq: latest.seq,
            revisionApproved: latest.customerApprovedAt !== null,
            gateEnabled: pre.gateEnabled,
            actorIsAssignedPm: projectRow.pmUserId === viewer.id,
            pmName: pre.pmName,
          }
        : null,
    projectCompleted: projectRow?.status === "completed",
    line: row.quoteLineId
      ? {
          inCurrentRevision: Boolean(line && latest && line.revisionId === latest.id && line.archivedAt === null && door && door.state !== "none"),
          closedBy: door?.state === "closed" && door.latest ? door.latest : null,
        }
      : null,
    payee,
    payeeAccountMissing: account !== undefined && (account === null || !hasUsableAccount(account)),
    // 팀 비용 문서(프로젝트 없음) — ①~④는 건너뛰고 ⑥ 묶음에 종류 · 내용이 든다.
    teamCost: projectRow ? null : { kind: row.teamExpenseKind, content: row.content },
    supplyAmountKrw: row.supplyAmountKrw,
    // 보관 · 비활성 코드는 빈 칸이 아니라 쓰지 않는 코드로 막는다(C4 — 폼에는 이름으로 보인다). 코드 판정은 트랜잭션 전에 읽은 값이다.
    evidenceType: row.evidenceType,
    paymentMethod: row.paymentMethod,
    note: row.note,
    evidenceTypeInactive: row.evidenceType ? !codes.evidence.has(row.evidenceType) : false,
    paymentMethodInactive: row.paymentMethod ? !codes.payment.has(row.paymentMethod) : false,
    methodEvidencePairs: methodEvidencePairsOf({
      pairs: codes.pairs,
      paymentMethod: row.paymentMethod,
      evidenceType: row.evidenceType,
      recordEvidenceTypes: linkedRecords.map((record) => record.evidenceType),
      paymentNames: codes.paymentNames,
      evidenceNames: codes.evidenceNames,
    }),
    // 06-10: 선결제 사실은 잠근 행(제출) · 겹친 행(미리보기)의 칸이다 — 새 조회 없음.
    prepaid: row.prepaid,
    prepaidReason: row.prepaidReason,
    evidenceCount,
    taxUnavailable: tax.unavailable ? (tax.reason === "range" ? "range" : "rules") : false,
  };
  return { facts, line, numbered, door, closedInstallments };
}

// 다음 한 수가 페이지 이동인 막힘의 주소 — ① 담당 PM이면 프로젝트 상세(고객 승인 표시), ④ 가장 최근 제출 문서,
// 06.5 V4 지급처 계좌 없음이면 고칠 수 있는 사람에게만 그 지급처의 계좌 칸(권한 판정은 호출자가 한 번 — canFixPayee).
function blockHref(target: ExpenseSubmitTarget | null, facts: ExpenseSubmitFacts, projectId: string | null, canFixPayee: boolean): string | null {
  if (target === "customerApproval" && projectId && facts.customerApproval?.actorIsAssignedPm) return `/projects/${projectId}`;
  if (target === "openLatest" && facts.line?.closedBy) return `/expenses/${facts.line.closedBy.id}`;
  if (target === "payeeAccount" && canFixPayee && facts.payee)
    return facts.payee.kind === "vendor" ? `/admin/vendors?editId=${facts.payee.id}` : `/admin/people/${facts.payee.id}?editAccount=1`;
  return null;
}

// 06.5 D-6507: 지급처 계좌를 고칠 수 있는 사람 — 거래처는 거래처 관리 쓰기, 직원은 지급 처리 쓰기 ∧ 사람 보기
// (06.5-04 canManagePayoutAccount와 같은 조건 — 04는 다른 PR이라 import하지 않는다; 06.5-06이 하나로 합친다).
async function canFixPayeeAccount(viewer: Viewer, payee: ExpensePayee): Promise<boolean> {
  if (!payee) return false;
  if (payee.kind === "vendor") return can(viewer, "admin.vendors", "write");
  return (await can(viewer, "expenses.payments", "write")) && (await can(viewer, "admin.people", "view"));
}

// ── 미리보기(05-06 — 쓰기 없음) ─────────────────────────────────────────

export type ExpenseSubmitBlock = NonNullable<ExpensePreviewDto["block"]>;

// 저장 전 칸 값을 초안에 겹쳐 세금 한 줄 · 제출 막힘 첫 이유와 대상 · 회차 상한 칸 오류를 돌려준다. 기안자 · 작성 중만(아니면 없는 문서 —
// 남의 초안을 계산하지 않는다, T-05-603). 트랜잭션 · 쓰기 없음 — 미리보기 통과가 제출 통과를 보장하지 않는다(제출이 tx 안에서 같은 규칙으로 다시 판정).
export async function previewExpense(viewer: Viewer, input: { expenseId: string; fields: ExpenseDraftInput }): Promise<Partial<ExpensePreviewDto>> {
  if (!(await can(viewer, "expenses", "write"))) throw new ForbiddenError("지출결의 작성 권한 없음");
  const saved = await findEditableExpense(viewer, input.expenseId);
  const projectRow = saved.projectId ? await findProjectById(viewer, saved.projectId) : null;
  if (!projectRow && !isTeamCostRow(saved)) throw new ExpenseNotFoundError();
  const row: ExpenseRow = { ...saved, ...toDraftColumns(draftFieldsSchema.parse(input.fields)) };
  const supply = supplyMoney(row);

  // 증빙 종류 이름 표는 제출 코드 사실(짝 단계)과 같은 읽기 하나다.
  const codes = await loadSubmitCodes(viewer);
  const schedules = await loadExpenseSchedules(viewer, [row]);
  const tax = await computeExpenseTax(viewer, withEffectiveDate(row, schedules));
  const evidenceTypeName = row.evidenceType ? (codes.evidenceNames.get(row.evidenceType) ?? row.evidenceType) : null;
  const taxLine = supply ? taxLineText(tax, supply, `${evidenceTypeName ?? ""} 규칙`) : null;

  const { facts, line, numbered } = await loadSubmitFacts(
    viewer,
    row,
    projectRow,
    projectRow ? await loadSubmitPre(viewer, projectRow) : null,
    tax,
    codes,
  );
  const decision = await gate(row, "expense.submit", buildExpenseSubmitContext(facts));
  let block: ExpenseSubmitBlock | null = null;
  if (!decision.allowed) {
    const target = await nextActionTarget(facts);
    const canFixPayee = target === "payeeAccount" && (await canFixPayeeAccount(viewer, facts.payee));
    block = {
      reason: canFixPayee ? PAYEE_ACCOUNT_MISSING_FIXABLE : decision.reason,
      target,
      href: blockHref(target, facts, projectRow?.id ?? null, canFixPayee),
    };
  }

  const fieldErrors: ExpensePreviewDto["fieldErrors"] = {};
  // 팀 비용 — 사용일을 바꾸면 그날 소속 팀이 다시 온다(소속 없으면 사용일 칸 오류). 쓰기 없음.
  let teamName: string | null = null;
  if (!projectRow && row.usageDate) {
    const team = await teamAtDate(viewer, viewer.id, row.usageDate);
    if (team) teamName = team.name ?? null;
    else fieldErrors.usageDate = NO_TEAM_AT_USAGE_DATE;
  }
  if (line && supply) {
    const others = numbered.filter((doc) => doc.id !== row.id).flatMap((doc) => supplyMoney(doc) ?? []);
    const cap = remainingForInstallments(lineExecution(line), others, supply);
    if (cap.exceeds) fieldErrors.supplyAmount = `남은 실행가 ${remainingText(cap.remaining, cap.basis)} 넘음 · 공급가액 고치기`;
  }
  // 07-16(SC-02 · K19 · D-731): 폼 읽기 줄 — 유효 예정일 · 수동 지정 · 규칙 줄(문서 화면과 같은 07-01 함수 — 여기서 문구를 만들지 않는다).
  const { scheduledPaymentDate, scheduledPaymentManual, paymentRuleLine } = paymentFieldsOf(schedules, row.id);
  return project(viewer, { taxLine, block, fieldErrors, teamName, scheduledPaymentDate, scheduledPaymentManual, paymentRuleLine }, EXPENSE_PREVIEW_DTO_SPEC);
}

// ── 읽기 ──────────────────────────────────────────────────────────────

// 05-05 폼 자동 채움 재료(작성 중 문서만) — 견적 줄 실행가 줄 · 분할 지급 갈래와 힌트 한 줄(체크박스를 켰을 때 보일 글자 — 켜고 끄는 것은 화면). 앞 회차가 있는 줄의 문서는 체크박스 대신 값
// 글자(`2회차 · 앞 회차 26001-0004 · 남은 실행가 …`)이고 남은 실행가가 이번 공급가액과 같으면 `N회차 · 마지막 회차`다. 저장된 값 기준이다
// (입력하는 동안의 즉시 재계산은 05-06).
type LineFacts = Pick<SourceExtras, "executionLines" | "installmentMode" | "installmentText">;

async function lineFactsFor(viewer: Viewer, row: ExpenseSummaryRow, supply: Money | null): Promise<LineFacts> {
  // 05-09: 번호 있는 문서도 기안자가 고칠 수 있으면(반려 · 회수) 폼 재료를 받는다 — 회차 · 남은 실행가는 자기 자신을 뺀 번호 문서로.
  if (!isEditableByDrafter(viewer.id, row, row.status) || !row.quoteLineId) return {};
  const line = await findQuoteLineById(viewer, row.quoteLineId);
  if (!line) return {};
  const execution = lineExecution(line);
  const executionLines = [`실행가 ${formatKrw(execution.amountKrw)}`];
  if (execution.currency !== "KRW") executionLines.push(`${execution.currency} ${formatForeignAmount(execution.amount)} @${formatFxRate(execution.fxRate)}`);

  const chained = row.projectId ? await listNumberedByLineChain(viewer, { projectId: row.projectId, lineId: line.id }) : null;
  const numbered = (chained?.numbered ?? []).filter((doc) => doc.id !== row.id);
  // 06-28(X-9 · E-14): 회차 글자만 같은 사슬의 종결 분할 문서 회차도 센다(앞 회차 · 남은 실행가는 numbered만).
  const closedInstallments = chained ? await listClosedInstallmentsByLines(viewer, chained.chainLineIds) : [];
  const forced = numbered.length > 0;
  const installmentMode = forced ? "fixed" : "checkbox";
  const { basis, remaining } = remainingForInstallments(
    execution,
    numbered.flatMap((doc) => supplyMoney(doc) ?? []),
  );
  const isLast = supply !== null && sameAmountOn(basis, remaining, supply);
  const previous = numbered.at(-1)?.number;
  const parts = [
    `${installmentSeqFor(
      [...numbered, ...closedInstallments.filter((doc) => doc.id !== row.id && !numbered.some((other) => other.id === doc.id))],
      row.installmentSeq,
    )}회차`,
  ];
  if (forced && previous) parts.push(`앞 회차 ${previous}`);
  parts.push(isLast ? "마지막 회차" : `남은 실행가 ${remainingText(remaining, basis)}`);
  return { executionLines, installmentMode, installmentText: parts.join(" · ") };
}

// 05-06 폼 선택지(증빙 종류 · 지급 방식) — 코드표 메뉴(`admin.code-tables`) 보기 권한과 무관하게 지출결의 쓰기 권한이 있으면 활성 코드를
// 받는다(PM 계급은 코드표 메뉴가 없어 domain/code-tables의 목록이 비었다 — 증빙 종류를 바꿀 수 없었다). 라벨 · 설명만 싣는다.
export type ExpenseCodeOption = { value: string; label: string; description: string | null };

export async function listExpenseFormOptions(
  viewer: Viewer,
): Promise<{ evidence: ExpenseCodeOption[]; payment: ExpenseCodeOption[]; prepaidDueDays: number; companyBorne: string[] }> {
  // 06-10: 선결제 칸 힌트 `증빙 기한 지급일부터 {N}일`의 N(evidence.prepaid_due_days — 06-06 loadPrepaidDueDays와 같은 설정을 직접 읽는다. 트랜잭션 없는 사전 조회).
  const prepaidDueDays = await getSettingValue(EVIDENCE_PREPAID_DUE_DAYS);
  if (!(await can(viewer, "expenses", "write"))) return { evidence: [], payment: [], prepaidDueDays, companyBorne: [] };
  const read = (tableKey: string) => listCodeItems(viewer, { tableKey, scope: { rows: "all", includeArchived: false }, includeInactive: false });
  const toOption = (item: Awaited<ReturnType<typeof read>>[number]): ExpenseCodeOption => ({ value: item.value, label: item.label, description: item.description });
  const [evidenceItems, paymentItems] = await Promise.all([read("evidence_type"), read("payment_method")]);
  // 06.5 V15: 받는 인원 칸이 서는 증빙 종류 — 세금 규칙이 회사 대납인 코드(계산이 읽는 같은 규칙 칸 · 새 판정 없음).
  const companyBorne = evidenceItems.filter((item) => taxRuleSchema.safeParse(item.taxRule).data?.ruleKind === "company_borne").map((item) => item.value);
  return { evidence: evidenceItems.map(toOption), payment: paymentItems.map(toOption), prepaidDueDays, companyBorne };
}

// 05-05 폼 통화 선택지 — 통화마다 설정의 최근 환율(Phase 4 D-71)이 기본 환율이다.
export async function listExpenseCurrencies(): Promise<{ value: string; fxRate: number }[]> {
  return Promise.all(CURRENCIES.map(async (currency) => ({ value: currency, fxRate: await recentFxRate(currency) })));
}

// 05-07 `/expenses/new` 첫 그림 — 사용일 기본(서울 오늘)과 그날 내 소속 팀 이름. 사용일을 주면 그 날짜로 다시 본다(문서가 없어 미리보기를 못 부르는
// 새 문서 화면의 팀 텍스트 갱신 — 소속 없으면 사용일 칸 오류). 쓰기 권한이 없으면 null(→ 404).
export async function getNewExpenseDefaults(viewer: Viewer, deps?: { now?: Date; usageDate?: string }): Promise<Partial<ExpenseNewDefaultsDto> | null> {
  if (!(await can(viewer, "expenses", "write"))) return null;
  const usageDate = deps?.usageDate ?? seoulToday(deps?.now);
  if (!isCalendarDate(usageDate)) return project(viewer, { usageDate, teamName: null, usageDateError: DATE_FORMAT_ERROR }, EXPENSE_NEW_DEFAULTS_DTO_SPEC);
  const team = await teamAtDate(viewer, viewer.id, usageDate);
  return project(viewer, { usageDate, teamName: team?.name ?? null, usageDateError: team ? null : NO_TEAM_AT_USAGE_DATE }, EXPENSE_NEW_DEFAULTS_DTO_SPEC);
}

function printableTaxResult(result: ExpenseTaxResult): NonNullable<ExpenseDocumentDto["taxResult"]> {
  if (result.unavailable) return result.reason === "range" ? { unavailable: true, reason: "range" } : { unavailable: true };
  const { ruleKind, rate, vatKrw, withholdingKrw, companyBorneKrw, payableKrw } = result;
  return { ruleKind, rate, vatKrw, withholdingKrw, companyBorneKrw, payableKrw };
}

// 문서 하나 — 보이는 사람(canSeeExpense)이 아니면 null(→ 404).
export async function getExpense(viewer: Viewer, input: { expenseId: string }): Promise<Partial<ExpenseDocumentDto> | null> {
  if (!UUID_SHAPE.test(input.expenseId)) return null;
  const [row] = await listExpenseSummaries(viewer, { ids: [input.expenseId], documentKind: EXPENSE_DOCUMENT_KIND });
  if (!row) return null;
  if (!(await canSeeExpense(viewer, row))) return null;
  const [evidenceNames, paymentNames, loaded] = await Promise.all([
    codeLabelsOf(viewer, "evidence_type"),
    codeLabelsOf(viewer, "payment_method"),
    loadExpenseSchedules(viewer, [row]),
  ]);
  const evidenceTypeName = row.evidenceType ? (evidenceNames.get(row.evidenceType) ?? row.evidenceType) : null;
  const supply = supplyMoney(row);
  // 제출 뒤는 저장된 스냅숏, 작성 중은 지금 기준 계산. 번호 있는 문서는 지금 설정 · 기준일로 다시 계산해 저장값과 다르면
  // 세율 바뀜(값 비교만 — 스냅숏의 이력 행 id로 설정 이력을 다시 읽지 않는다, B1 Round 2).
  // 05-09: 기안자가 고치는 반려 · 회수 문서는 작성 중처럼 지금 기준 계산(다시 제출이 새로 저장한다).
  const editable = isEditableByDrafter(viewer.id, row, row.status);
  const stored = editable ? null : storedTaxResult(row);
  const current = supply && (stored === null || row.number !== null) ? await computeExpenseTax(viewer, withEffectiveDate(row, loaded)) : null;
  // 06.5 D-6520(UI-SPEC V8 「고친 뒤 문서 화면」): 증빙 확인에서 공급가액을 고친 문서는 고친 공급가로 지금 기준 다시 셈한 한 줄이고
  // 세율 바뀜이 없다(결재 때 값과의 차이가 세율이 아니라 고침에서 온다). 세금 스냅숏 칸은 그대로다.
  const corrected = stored !== null && row.supplyAmountKrw !== null && snapshotSupplyDiffers(stored, row.supplyAmountKrw);
  const result = corrected ? current : (stored ?? current);
  const taxLine = result && supply ? taxLineText(result, supply, `${evidenceTypeName ?? ""} 규칙`) : null;
  const taxDrift = !corrected && stored && current && row.number !== null ? taxDriftText(stored, current) : null;
  // 06.5 V12: 문서 화면 지급처 값 아래 한 줄(거래처 `기본 증빙 {종류}` · 직원 `직원 · {팀}`)이라 읽기 길에도 채운다(앞은 작성 중에만).
  const vendor = row.vendorId ? await findVendorById(viewer, row.vendorId) : null;
  // 직원 지급처의 팀은 문서 날짜(팀 비용 사용일 · 아니면 작성일 서울 날짜)의 소속.
  const payeeTeam = row.payeeUserId ? await teamAtDate(viewer, row.payeeUserId, row.usageDate ?? seoulToday(row.createdAt)) : null;
  return project(
    viewer,
    toSource(row, paymentFieldsOf(loaded, row.id), {
      evidenceTypeName,
      paymentMethodName: row.paymentMethod ? (paymentNames.get(row.paymentMethod) ?? row.paymentMethod) : null,
      taxLine,
      // 07.4 인쇄: taxLine과 같은 조건 · 같은 result — 설정 이력 id · 적용일 같은 칸은 종이에 쓸 데가 없어 싣지 않는다.
      taxResult: result && supply ? printableTaxResult(result) : null,
      taxDrift,
      defaultEvidenceName: vendor?.defaultEvidenceType ? (evidenceNames.get(vendor.defaultEvidenceType) ?? vendor.defaultEvidenceType) : null,
      ...(await lineFactsFor(viewer, row, supply)),
      closure: row.closedAt === null ? null : await closureOf(viewer, row),
      closeDialog: await closeDialogFor(viewer, row),
      payeeTeamName: payeeTeam?.name ?? null,
    }),
    EXPENSE_DOCUMENT_DTO_SPEC,
  );
}

// 06-28(S23) 종결 메타 재료 — 종결한 사람 이름 · 서울 MM-DD · 사유 원문.
async function closureOf(viewer: Viewer, row: ExpenseSummaryRow): Promise<NonNullable<ExpenseDocumentDto["closure"]>> {
  const closer = row.closedBy ? await findUserById(viewer, row.closedBy) : null;
  return { byName: closer?.name ?? "", on: row.closedAt ? seoulToday(row.closedAt).slice(5) : "", reason: row.closedReason ?? "" };
}

// 06-28(S23) 종결 확인 모달 재료 — 번호 있음 · 종결 아님 · 결재 상태 반려 · 회수 · 행위자(closeExpense와 같은 판정)일 때만.
// 공급가 조각은 금액을 볼 수 있는 사람에게만 싣는다(금액 칸과 같은 노출 규칙 — 모달 칸이 expense.value라 따로 가른다).
async function closeDialogFor(viewer: Viewer, row: ExpenseSummaryRow): Promise<ExpenseDocumentDto["closeDialog"]> {
  if (row.number === null || row.closedAt !== null || row.status === null || !EDITABLE_STATUSES.has(row.status)) return null;
  if (!(await canCloseExpense(viewer, row))) return null;
  const team = isTeamCostRow(row);
  const amount = (await visible(viewer, "expense.amount")) ? numberedSupplyText(row) : null;
  const subtitle = [row.number, team ? row.content : row.itemName, amount].filter(Boolean).join(" · ");
  // 06.1-06(DB-15): 종결하면 붙은 증빙 기록이 풀로 돌아간다 — 1건 이상일 때만 결과 줄 끝에 한 줄.
  const [links] = await countLiveLinksByOwners(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerIds: [row.id] });
  const linkedLine = links && links.linkCount > 0 ? [`붙은 증빙 ${links.linkCount}건은 증빙 목록으로`] : [];
  if (team || row.lineNo === null) return { subtitle, resultLines: ["되돌림 없음", ...linkedLine] };
  const resultLines = [`견적 줄 ${row.lineNo} 문 열림 · 되돌림 없음`];
  if (row.installment) resultLines.push("회차 상한에서 빠짐");
  resultLines.push(...linkedLine);
  return { subtitle, resultLines };
}

// ── 견적 줄 표 행 행동 열(05-05 ④) ────────────────────────────────────────

export type LineDoorCell = {
  state: ExpenseLineDoor["state"];
  // 내가 이 줄로 만든 작성 중 문서(있으면 같은 글자 `지출결의 올리기`가 그 문서를 연다 — R6-08).
  expenseId?: string;
  // 이 줄의 가장 최근 제출 문서(문이 닫힘 `지출결의 열기`의 도착지).
  latestId?: string;
  // 06-13(S14 · EXP-10) — 줄의 문(거래처 설정에서만 — `resolveLineDoor`). `purchase`면 행 행동이 `구매 요청`(목적지 `purchaseHref`).
  branch: LineDoorKind;
  purchaseHref?: string;
  // 06-13(S14) — 행 행동 막힘 이유(서버 게이트 거부와 같은 문자열) · 다음 한 수(`rowActionBlock`).
  blocked?: RowActionBlock;
  // 시작 전 열린 줄(막힘 없음)에서 지출결의 옆에 서는 `카드 사용 등록` 진입. 쓸 카드가 없거나 지출결의가 이미 연결된 줄, 내 번호 없는 지출결의 초안이 있는 줄(등록하면 초안을 제출할 수 없다)에는 없다.
  cardHref?: string;
};

export function cardEntryHref(lineId: string): string {
  return `/cards?new=1&line=${lineId}`;
}

export type RowActionBlock = { reason: string; next?: { label: "카드 사용 등록"; href: string } };

// 06-13(S14 조합표 — 06-18 소비 계약) — 견적 줄 행 행동의 막힘. 권한 · 설정을 읽지 않는 순수 함수다(06-18이 트랜잭션 안에서 같은 함수를 부른다).
// 문(`branch`)은 호출자가 `resolveLineDoor`로 정해 넘기고, 이유는 서버 게이트와 같은 함수(`cardDualLinkDecision` · `linePaidLockDecision`)가 만든다.
// 온라인구매 줄 × 지출결의 연결 → 이유 / 일반 줄 × closed × 지급 완료 → 이유(05 `지출결의 열기` 옆) / 일반 줄 × open × 카드 쪽 연결 → 이유 + 3차
// `카드 사용 등록` / `no_vendor` · `none`은 05 그대로(막힘 없음).
export function rowActionBlock(input: {
  lineId: string;
  branch: LineDoorKind;
  door: ExpenseLineDoorState;
  links: CardDualLinkCtx["links"];
  paid: ExpenseLinePaidLockCtx["docs"];
}): RowActionBlock | null {
  if (input.door === "none" || input.door === "no_vendor") return null;
  if (input.branch === "purchase") {
    const card = cardDualLinkDecision({ side: "card", links: input.links });
    return card.allowed ? null : { reason: card.reason };
  }
  if (input.door === "closed") {
    const lock = linePaidLockDecision({ door: input.door, docs: input.paid });
    return lock.allowed ? null : { reason: lock.reason };
  }
  const dual = cardDualLinkDecision({ side: "expense", links: input.links });
  return dual.allowed ? null : { reason: dual.reason, next: { label: "카드 사용 등록", href: cardEntryHref(input.lineId) } };
}
export type LineDoors = { showColumn: boolean; tableGateReason: string | null; cells: Record<string, LineDoorCell> };

// 화면은 이 값만 그린다 — 셀 · 표 전체 게이트 · 열 여부 판정은 서버다. 열은 `expenses` 쓰기 권한 ∧ 그 프로젝트 쓰기 권리
// (canWriteExpenseOnProject — 담당 PM ∨ 업무 범위 ∨ 살아 있는 참여, createExpenseFromLines와 같은 판정)가 있을 때만 선다. 현재(최신) 차수 줄만 셀을 갖는다.
export async function listLineDoors(viewer: Viewer, input: { projectId: string }): Promise<LineDoors> {
  const hidden: LineDoors = { showColumn: false, tableGateReason: null, cells: {} };
  const [canWriteExpense, canWriteProject] = await Promise.all([can(viewer, "expenses", "write"), can(viewer, "projects", "write")]);
  if (!canWriteExpense || !canWriteProject) return hidden;
  const [gateEnabled, teamScope, rowScope] = await Promise.all([
    getSettingValue(PROJECT_CUSTOMER_APPROVAL_GATE),
    loadActorTeamScope(viewer, { todayKst: seoulToday() }),
    projectRowScope(viewer, undefined, "write"),
  ]);
  const facts = await loadProjectFacts(viewer, input.projectId, gateEnabled, rowScope);
  if (!facts) return hidden;
  const memberProjectIds = await listLiveMemberProjectIds(viewer, viewer.id, [facts.project.id]);
  if (!canWriteExpenseOnProject(facts.project, { viewerId: viewer.id, teamScope, memberProjectIds })) return hidden;
  if (!facts.latestRevisionId) return { showColumn: true, tableGateReason: facts.tableGateReason, cells: {} };

  const lines = await listQuoteLinesByRevision(viewer, facts.latestRevisionId);
  const lineIds = lines.map((line) => line.id);
  const vendorIds = [...new Set(lines.flatMap((line) => (line.vendorId ? [line.vendorId] : [])))];
  const [numbered, drafts, links, vendorNames, onlineVendorName] = await Promise.all([
    listNumberedByLineage(viewer, input.projectId),
    listDraftsByLines(viewer, { lineIds, drafterId: viewer.id }),
    findLineLinks(viewer, lineIds),
    findVendorNamesByIds(viewer, vendorIds),
    getSettingValue(PURCHASE_ONLINE_VENDOR_NAME),
  ]);
  const docFacts = await listExpenseDocFacts(viewer, [...numbered.values()].flatMap((docs) => docs.map((doc) => doc.id)));
  // 감사 D-2 — 다음 한 수 `카드 사용 등록`은 오늘 쓸 수 있는 카드가 있는 사람에게만(카드 페이지가 패널을 여는 조건과 같은 함수).
  // corp-card-usages가 이 모듈을 가져다 쓰므로 런타임 순환을 피해 늦게 불러온다(evidence-reviews → payments 선례).
  let canRegisterCard: boolean | null = null;
  const cardRegistrable = async (): Promise<boolean> => {
    if (canRegisterCard === null) {
      const { cardOptionsForUsage } = await import("@/domain/corp-card-usages");
      canRegisterCard = (await cardOptionsForUsage(viewer, seoulToday())).length > 0;
    }
    return canRegisterCard;
  };
  const cells: Record<string, LineDoorCell> = {};
  for (const line of lines) {
    const docs = numbered.get(line.id) ?? [];
    const door = doorFor(line, docs);
    const draft = drafts.find((doc) => doc.quoteLineId === line.id);
    const lineLinks = links.get(line.id) ?? { expenses: [], cardUsages: [], purchaseRequests: [] };
    const branch = resolveLineDoor({ vendorName: line.vendorId ? (vendorNames.get(line.vendorId) ?? null) : null }, onlineVendorName);
    const blocked = rowActionBlock({
      lineId: line.id,
      branch,
      door: door.state,
      links: lineLinks,
      paid: docs.map((doc) => ({ number: doc.number ?? "", installment: doc.installment, paid: docFacts.get(doc.id)?.paid ?? false })),
    });
    const shown = blocked?.next && !(await cardRegistrable()) ? { reason: blocked.reason } : blocked;
    const cardEntry =
      door.state === "open" && branch !== "purchase" && !blocked && !draft && cardDualLinkDecision({ side: "card", links: lineLinks }).allowed && (await cardRegistrable());
    cells[line.id] = {
      state: door.state,
      branch,
      ...(branch === "purchase" ? { purchaseHref: `/cards/purchases?new=1&line=${line.id}` } : {}),
      ...(door.state === "open" && draft ? { expenseId: draft.id } : {}),
      ...(door.latest ? { latestId: door.latest.id } : {}),
      ...(shown ? { blocked: shown } : {}),
      ...(cardEntry ? { cardHref: cardEntryHref(line.id) } : {}),
    };
  }
  return { showColumn: true, tableGateReason: facts.tableGateReason, cells };
}
