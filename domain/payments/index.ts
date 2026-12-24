import type { Viewer } from "@/domain/viewer";
import type { DbOrTx } from "@/repositories/document-counters";
import { can, ForbiddenError } from "@/domain/permissions/can";
import { project, type DtoSpec } from "@/domain/permissions/project";
import { registerDto } from "@/domain/permissions/dto-registry";
import { recordAction } from "@/domain/action-log/record";
import { gate, GateBlockedError } from "@/domain/rules/gate";
import "@/domain/rules/register";
import { applyTaxRule, loadTaxRates as defaultLoadTaxRates, taxRatesReader, type TaxRates } from "@/domain/money/tax";
import { diffKrw, grossFromTotal, KRW_RANGE_MESSAGE, MoneyInputError, moneyFromRow, remainingForInstallments, withinKrwColumn, type Money } from "@/domain/money";
import { taxRuleSchema, type TaxRule } from "@/domain/code-tables/tax-rule";
import { getSettingValue as defaultGetSettingValue } from "@/domain/settings/registry";
import { EVIDENCE_REQUIRED, PAYMENT_METHOD_EVIDENCE_PAIRS, TAX_BASIS_DATE_VAT, TAX_BASIS_DATE_WITHHOLDING, type TaxBasisDate } from "@/domain/settings/keys";
import { getApprovalView } from "@/domain/approvals";
import { canSeeExpense, EXPENSE_DOCUMENT_KIND } from "@/domain/expenses/access";
import { pickTaxDates, type PickedTaxDates, type TaxLinePart } from "@/domain/expenses/tax";
import { lineExecution, listNumberedByLineage, remainingText } from "@/domain/expenses";
import { resolveLinkedDocumentsByLineage } from "@/domain/quotes/lineage";
import { TAX_UNAVAILABLE } from "@/domain/expenses/gate";
import { evidenceSourcesOf, hasEvidence } from "@/domain/evidence/has-evidence";
import {
  AMOUNT_HIDDEN,
  CANCEL_REASON_REQUIRED,
  DIFF_REASON_REQUIRED,
  FUTURE_PAY_DATE,
  NOT_BUSINESS_DAY,
  resolveExpenseActionRow,
  THIS_WEEK_PASSED,
  TRANSFER_FRACTION,
  TRANSFER_NOT_NUMBER,
  TRANSFER_NOT_POSITIVE,
  VENDOR_UNCONFIRMED,
  vendorPayeeOf,
  type EvidenceGateInput,
  type ExpenseActionBar,
  type PairGateInput,
} from "@/domain/payments/action-row";
import type { MethodEvidencePair } from "@/domain/payments/method-evidence-pairs";
import type { PayReturn } from "@/domain/payments/targets";
import { visible } from "@/domain/permissions/visible";
import { listCodeItems as defaultListCodeItems } from "@/repositories/code-tables";
import { findUserNamesByIds } from "@/repositories/users";
import { findExpenseApprovalInstance, findExpenseById, lockExpenseForUpdate, type ExpenseRow } from "@/repositories/expenses";
import { bumpExpenseVersion, findLivePayment, insertPayment, markPaymentCancelled, updateScheduledPaymentDate } from "@/repositories/expense-payments";
import { withTransaction } from "@/lib/db-transaction";
import { seoulDateToUtcDate, seoulToday } from "@/lib/dates";
import { isUniqueViolation } from "@/lib/pg-errors";
import { UserFacingError } from "@/lib/actions/user-facing-error";
import { formatKstTime, isBusinessDay, type HolidayLookup } from "@/domain/holidays/business-day";
import { buildChanges } from "@/domain/action-log/changes";
import { loadPayCalendar, loadPaySchedules } from "@/domain/payments/pay-schedule-load";
import { payOffWeekdayText, thisWeekPayDate } from "@/domain/payments/pay-schedule";
import { evidenceGateInputs, evidenceStampOf, loadPrepaidDueDays, resolveEvidenceStatus, SupplyCorrectionCapError, correctedSupplyColumns, type EvidenceStatus } from "@/domain/evidence-reviews";
import { prepaidDueInfo, type PrepaidDue } from "@/domain/evidence-reviews/prepaid";
import { deleteReviewByExpense, findReviewByExpense, listAliveCardUsageSuppliesByProject } from "@/repositories/expense-evidence-reviews";
import { listAliveByOwners } from "@/repositories/files";
import { findLiveLineBySourceExpense, findQuoteLineById, listLineageLinesByProjects } from "@/repositories/quote-lines";
import { findProjectById, lockProjectForWrite } from "@/repositories/projects";
import { releaseTaxAdjustmentLine, syncTaxAdjustmentLine } from "@/domain/payments/adjustment-line";
import { findExpenseQuoteLineIds, lockQuoteLines } from "@/repositories/quote-line-links";
import { formatKrw } from "@/lib/format-number";
import { kstDateOf } from "@/lib/kst-date";
import { maskTail4 } from "@/lib/mask-tail4";
import { findVendorAccountsByIds } from "@/repositories/payment-targets";
import { findVendorById, lockVendorConfirmedForShare } from "@/repositories/vendors";
import { findUserPayoutAccountsByIds } from "@/repositories/users";
import { canManagePayoutAccount } from "@/domain/people/account";

// 06-03(EXP-06 · EXP-09 · OPS-09) — 결재 통과 지출결의 한 건의 지급 완료(트레이서). 증빙 게이트 · 짝 게이트 · 지급 칸 · 취소는 06-04,
// 증빙 확인은 06-06이 더한다.
//
// 06-03 tx 규약: 트랜잭션 안에서는 tx를 받는 리포지토리와 DB 없는 순수 함수만 부른다. 권한(can) · 설정 · 세율(loadTaxRates) ·
// 코드표 · 결재 단계 이름처럼 전역 풀을 읽는 것은 트랜잭션을 열기 전에 읽어 인자로 넘긴다. 행동 로그는 트랜잭션 안에서
// 같은 tx로 남긴다(recordAction(…, { tx })). 근거: PR #75(풀 고갈 교착) · ARCHITECTURE §4-8.

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PaymentNotFoundError extends UserFacingError {
  constructor() {
    super("없는 지출결의 · 새로 고침");
  }
}

// 「거부 — 문서 화면 동시성」(UI-SPEC Copywriting).
export class PaymentConflictError extends UserFacingError {}

const ALREADY_PAID = "이미 지급 완료 · 새로 고침";
const ALREADY_CANCELLED = "이미 지급 취소됨 · 새로 고침";

// 06-04 — 같은 문서를 이미 누가 지급했다(「동시 두 지급 완료」의 뒤 요청). version 차이보다 구체적인 이유라 version 비교 앞에서 가린다.
// 사람 이름은 트랜잭션 밖에서 붙인다(06-03 tx 규약 — 트랜잭션 안에서는 사용자 표를 풀로 읽지 않는다).
export class PaymentAlreadyDoneError extends UserFacingError {
  constructor(processedByName: string, processedAt: Date) {
    // 조사 없는 명사형 — 받침 없는 이름 뒤 「이」가 틀린다(06-04 검토 P3-5 · 사용자 결정 2026-10-06 18:30:31 KST 「조사 없애기」).
    super(`이미 지급됨 · ${processedByName} · ${formatKstTime(processedAt)} · 새로 고침`);
  }
}

// 트랜잭션 안 신호 — 바깥에서 이름을 읽어 PaymentAlreadyDoneError로 바꾼다.
class AlreadyPaidSignal extends Error {
  constructor(
    readonly processedBy: string,
    readonly processedAt: Date,
  ) {
    super(ALREADY_PAID);
  }
}

async function alreadyDone(viewer: Viewer, live: { processedBy: string; processedAt: Date }): Promise<PaymentAlreadyDoneError> {
  const name = (await findUserNamesByIds(viewer, [live.processedBy])).get(live.processedBy) ?? "다른 사람";
  return new PaymentAlreadyDoneError(name, live.processedAt);
}
const PAYMENT_METHOD_MISSING = "지급 방식 없음 · 지출결의 확인";

// 06-04(D-605) — 이체액 ≠ 지급 총액인데 차이 사유가 없음. 화면은 이 문구로 차이 사유 칸 아래에 둔다(「Error — 차이 사유 칸」).
export { CANCEL_REASON_REQUIRED, DIFF_REASON_REQUIRED, FUTURE_PAY_DATE } from "@/domain/payments/action-row";

export class DiffReasonRequiredError extends UserFacingError {
  constructor() {
    super(DIFF_REASON_REQUIRED);
  }
}

// 06.5 D-6518(사용자 10/6 20:42 KST 「오늘까지」 · 카드 10/13 23:31 KST · 옛 O: server/src/expenses.ts:5728-5733 · O: server/src/payments.ts:855-866):
// 지급일은 실제로 돈이 나간 날 — 미래 날짜는 지급 예정일 자리다. 두 값 모두 KST `YYYY-MM-DD` 글자라 문자열 비교가 날짜 비교다(UTC 자르기 없음).
export class FuturePayDateError extends UserFacingError {
  constructor() {
    super(FUTURE_PAY_DATE);
  }
}

// 서버가 다시 계산한 지급 총액이 화면이 본 값과 다르거나, 사전 조회와 잠금 사이에 기준(기준일 · 증빙 종류 · 금액 원천)이 바뀜 —
// 처리하지 않고 새 지급 총액을 싣는다(사람이 이체액을 다시 본다 · 다시 시도하지 않는다).
export class PayableChangedError extends UserFacingError {
  constructor(
    readonly payableKrw: number,
    payDate: string,
  ) {
    super(`지급일 ${payDate.slice(5)} 기준 지급 총액 바뀜 · 이체액 확인`);
  }
}

// ── 금액 원천(R-4 · E-7) ────────────────────────────────────────────────
// 06.5 D-6520(사용자 카드 10/13 23:44 KST): 지급 금액은 공급가 하나 — 06.5-07이 몸체, 06.5-02가 타입(증빙 금액 칸은 06.5-10이 지운다).
export type PaymentAmount = { source: "supply"; amountKrw: number };

type PickPaymentAmountInput = { supplyAmountKrw: number };

export function pickPaymentAmount(input: PickPaymentAmountInput): PaymentAmount {
  return { source: "supply", amountKrw: input.supplyAmountKrw };
}

// ── 지급 총액(DB 없음) ──────────────────────────────────────────────────
export type PayableInput = {
  amount: PaymentAmount;
  taxRule: TaxRule;
  applyOpts: PickedTaxDates["applyOpts"];
  /** 06.5 카드 ① — 회사 대납 면제 판정의 받는 인원(문서 행 칸). */
  recipientCount: number;
  /** 실제 이체액 — 없으면 지급 총액. */
  transferKrw?: number;
};

export type PayableDecision = {
  vatKrw: number;
  withholdingKrw: number;
  companyBorneKrw: number;
  payableKrw: number;
  transferKrw: number;
  diffKrw: number;
  // 부가세 규칙만 — 이체액에서 역산한 공급가(표시 · 기록용, D-605). 원천징수 · 회사 대납 · 규칙 없음은 null(UA-619 · R-9).
  grossSupplyKrw: number | null;
};

// 세율은 rates(트랜잭션 전 사전 조회)만 읽는다. 역산은 기준일의 부가세율 · 부가세 절사 단위 · "round" 고정(R-5 · E-8 —
// 05 매출 computeGrossFromPayment 전례) — 코드표 규칙의 절사 방식은 역산에 넣지 않는다.
export async function decidePayable(input: PayableInput, rates: TaxRates): Promise<PayableDecision> {
  const amounts = await applyTaxRule(
    input.amount.amountKrw,
    input.taxRule,
    {
      paymentDate: seoulDateToUtcDate(input.applyOpts.paymentDate),
      evidenceDate: seoulDateToUtcDate(input.applyOpts.evidenceDate),
      recipientCount: input.recipientCount,
    },
    { getSettingValue: taxRatesReader(rates) },
  );
  const transferKrw = input.transferKrw ?? amounts.payableKrw;
  const grossSupplyKrw = input.taxRule.ruleKind === "vat_surcharge" ? grossFromTotal(transferKrw, rates.vatRate, rates.vatUnit, "round") : null;
  return { ...amounts, transferKrw, diffKrw: diffKrw(transferKrw, amounts.payableKrw), grossSupplyKrw };
}

// ── 사전 조회(트랜잭션 밖) ──────────────────────────────────────────────
// E-34: 문서와 무관한 읽기 — 코드표의 증빙 종류 → 세금 규칙 · 기준일 설정 둘 · 날짜별 세율 캐시. 일괄 지급(06-15)이 요청마다 한 번
// 만들어 행마다 넘긴다. 전역 풀을 읽으므로 트랜잭션 밖에서만 만들고, ratesFor도 트랜잭션 밖에서만 부른다(캐시에 없으면 풀을 읽는다).
export type PaymentShared = {
  taxRuleOf: (evidenceType: string | null) => TaxRule | null;
  basisWithholding: TaxBasisDate;
  basisVat: TaxBasisDate;
  ratesFor: (asOf: string) => Promise<TaxRates>;
  // 06-04 — 증빙 필수 설정 · 지급 방식 × 증빙 종류 짝 목록 · 두 코드표의 이름(막힘 이유 글자).
  evidenceRequired: boolean;
  pairs: readonly MethodEvidencePair[];
  paymentMethodName: (code: string | null) => string | null;
  evidenceTypeName: (code: string | null) => string | null;
};

export type PaymentSharedDeps = {
  loadTaxRates: typeof defaultLoadTaxRates;
  listCodeItems: typeof defaultListCodeItems;
  getSettingValue: typeof defaultGetSettingValue;
};

export async function loadPaymentShared(viewer: Viewer, deps?: Partial<PaymentSharedDeps>): Promise<PaymentShared> {
  const items = await (deps?.listCodeItems ?? defaultListCodeItems)(viewer, {
    tableKey: "evidence_type",
    scope: { rows: "all", includeArchived: true },
    includeInactive: true,
  });
  const rules = new Map<string, TaxRule>();
  const evidenceNames = new Map<string, string>();
  for (const item of items) {
    evidenceNames.set(item.value, item.label);
    const parsed = taxRuleSchema.safeParse(item.taxRule);
    if (parsed.success) rules.set(item.value, parsed.data);
  }
  const methods = await (deps?.listCodeItems ?? defaultListCodeItems)(viewer, {
    tableKey: "payment_method",
    scope: { rows: "all", includeArchived: true },
    includeInactive: true,
  });
  const methodNames = new Map(methods.map((item) => [item.value, item.label]));
  const getValue = deps?.getSettingValue ?? defaultGetSettingValue;
  const basisWithholding = await getValue(TAX_BASIS_DATE_WITHHOLDING);
  const basisVat = await getValue(TAX_BASIS_DATE_VAT);
  // 06-04 — 증빙 · 짝 게이트 입력(문서와 무관 — 트랜잭션 전 한 번, E-34). 저장된 짝은 보관된 코드 값이 들어 있어도 그대로 판정한다.
  const evidenceRequired = await getValue(EVIDENCE_REQUIRED);
  const pairs = await getValue(PAYMENT_METHOD_EVIDENCE_PAIRS);
  const load = deps?.loadTaxRates ?? defaultLoadTaxRates;
  const cache = new Map<string, Promise<TaxRates>>();
  return {
    taxRuleOf: (evidenceType) => (evidenceType ? (rules.get(evidenceType) ?? null) : null),
    basisWithholding,
    basisVat,
    evidenceRequired,
    pairs,
    paymentMethodName: (code) => (code ? (methodNames.get(code) ?? null) : null),
    evidenceTypeName: (code) => (code ? (evidenceNames.get(code) ?? null) : null),
    ratesFor: (asOf) => {
      let rates = cache.get(asOf);
      if (!rates) {
        rates = load(asOf);
        cache.set(asOf, rates);
      }
      return rates;
    },
  };
}

type PaymentTax = { taxRule: TaxRule; dates: PickedTaxDates; recipientCount: number };

export type PaymentInputs = {
  expenseId: string;
  // 06.5 D-6502 — 조정 줄을 쓰는 지급 완료 · 취소가 프로젝트 행을 먼저 잠그는 데 쓴다(사전 조회 문서 행). 팀 비용 문서는 null.
  projectId: string | null;
  today: string;
  payDate: string | null;
  approvalState: string | null;
  // 막힘 이유의 표시 문자열 — 통과 여부는 잠금 뒤 tx로 읽은 상태로 판정한다(이유 글자만 한 단계 낡을 수 있다).
  stepName: string | null;
  evidenceType: string | null;
  hasLiveEvidence: boolean;
  // 06-04 — 증빙 없음 막힘 이유의 이름(지출결의 기안자 — P3). 표시 문자열.
  drafterName: string;
  // 07.1-03 D-7101 — 사전 조회 프로젝트가 완료인가(팀 비용 문서는 거짓). 지급 행 미리보기 전용 — 지급 완료 tx는 잠근 프로젝트 행으로 다시 정한다.
  projectCompleted: boolean;
  // 07.1-16(D-7123 · P3): 사전 조회 때 일정 로더가 읽은 붙은 증빙 가장 이른 발행일 — 잠금 뒤 판정이 같은 값을 증빙 기준일로 쓴다.
  // 그 사이 승인 문서에 붙이거나 떼면 문서 version이 올라 잠금 뒤 version 검사가 거부한다(낡은 기준일로 지급되지 않는다).
  earliestEvidenceIssuedOn: string | null;
  amount: PaymentAmount | null;
  tax: (PaymentTax & { rates: TaxRates }) | null;
  // 07-06(D-715 · P1): 사전 조회 때 셈한 자동 예정일 — 잠금 뒤 판정이 잠근 행의 수동 값 ?? 이 값을 세금 기준일로 쓴다(DB 없음). 없으면 저장값만.
  autoPayDate?: string;
};

// 잠근 행이든 사전 조회 행이든 같은 규칙으로 기준(세금 규칙 · 기준일 · 받는 인원 · 금액)을 정한다 — DB 없음.
function basisOf(
  row: Pick<ExpenseRow, "evidenceType" | "supplyAmountKrw" | "scheduledPaymentDate" | "evidenceDate" | "createdAt" | "recipientCount"> & { earliestEvidenceIssuedOn: string | null },
  ctx: { shared: PaymentShared; payDate: string | null; today: string },
): { amount: PaymentAmount | null; tax: PaymentTax | null } {
  const amount = row.supplyAmountKrw === null ? null : pickPaymentAmount({ supplyAmountKrw: row.supplyAmountKrw });
  const taxRule = ctx.shared.taxRuleOf(row.evidenceType);
  if (!taxRule) return { amount, tax: null };
  const dates = pickTaxDates(
    {
      paidDate: ctx.payDate,
      scheduledPaymentDate: row.scheduledPaymentDate,
      evidenceDate: row.evidenceDate,
      earliestEvidenceIssuedOn: row.earliestEvidenceIssuedOn,
      createdAt: row.createdAt,
    },
    { ruleKind: taxRule.ruleKind, codeBasis: taxRule.basisDate, basisWithholding: ctx.shared.basisWithholding, basisVat: ctx.shared.basisVat, todayKst: ctx.today },
  );
  return { amount, tax: { taxRule, dates, recipientCount: row.recipientCount } };
}

const IN_PROGRESS: readonly string[] = ["submitted", "in_review"];

// 잠금 없는 사전 조회 — 문서 행 · 살아 있는 증빙 유무 · 결재 상태(+ 진행 중이면 현재 단계 이름)는 문서마다, 세금 규칙 · 기준일 설정은
// shared에서. 오늘(서울)을 여기서 한 번 정하고 05 pickTaxDates로 기준일 하나를 골라 그날 세율을 얻는다. 미래 payDate도 그대로(Q6 · RS-11).
export async function loadPaymentInputs(
  viewer: Viewer,
  // scheduledPayDate — 미리보기 전용(06-04 검토 P3-2): 행의 예정일 대신 이 날짜로 기준일을 고른다(예정일 칸 힌트 · 저장 전 값).
  input: { expenseId: string; payDate?: string | null; scheduledPayDate?: string; now?: Date },
  shared?: PaymentShared,
): Promise<PaymentInputs> {
  const row = UUID_SHAPE.test(input.expenseId) ? await findExpenseById(viewer, input.expenseId) : null;
  // 문서 보임(행 범위) — 문서 화면과 같은 「없는 지출결의」(CSO-1). 지급 완료 · 미리보기 · 증빙 확인 사전 조회가 함께 막힌다.
  if (!row || !(await canSeeExpense(viewer, row))) throw new PaymentNotFoundError();
  const ctxShared = shared ?? (await loadPaymentShared(viewer));
  const owner = { ownerKind: EXPENSE_DOCUMENT_KIND, ownerId: row.id };
  const hasLiveEvidence = await hasEvidence(viewer, owner);
  const instance = await findExpenseApprovalInstance(viewer, { documentKind: EXPENSE_DOCUMENT_KIND, documentId: row.id });
  const approvalState = instance?.status ?? null;
  const stepName = approvalState && IN_PROGRESS.includes(approvalState) ? await currentStepName(viewer, row.id) : null;
  const drafterName = (await findUserNamesByIds(viewer, [row.drafterId])).get(row.drafterId) ?? "";
  const projectCompleted = row.projectId ? (await findProjectById(viewer, row.projectId))?.status === "completed" : false;
  const today = seoulToday(input.now);
  const payDate = input.payDate ?? null;
  // 07-06(P1): 세금 기준일의 「지급 예정일」 = 유효 예정일(수동 ?? 자동) — 목록 · 승인 스냅숏과 같은 값.
  const schedule = (await loadPaySchedules(viewer, [row], { today, now: input.now ?? new Date() })).get(row.id);
  const earliestEvidenceIssuedOn = schedule?.earliestEvidenceIssuedOn ?? null;
  const basisRow = { ...row, scheduledPaymentDate: input.scheduledPayDate ?? schedule?.payDate ?? row.scheduledPaymentDate, earliestEvidenceIssuedOn };
  const { amount, tax } = basisOf(basisRow, { shared: ctxShared, payDate, today });
  return {
    expenseId: row.id,
    projectId: row.projectId,
    today,
    payDate,
    approvalState,
    stepName,
    evidenceType: row.evidenceType,
    hasLiveEvidence,
    drafterName,
    projectCompleted,
    earliestEvidenceIssuedOn,
    amount,
    tax: tax ? { ...tax, rates: await ctxShared.ratesFor(tax.dates.basisDate) } : null,
    ...(schedule ? { autoPayDate: schedule.autoPayDate } : {}),
  };
}

async function currentStepName(viewer: Viewer, expenseId: string): Promise<string | null> {
  const view = await getApprovalView(viewer, { kind: EXPENSE_DOCUMENT_KIND, documentId: expenseId, readOnlyVisible: true });
  return view?.steps?.find((step) => step.state === "current")?.label ?? null;
}

function payableOf(pre: PaymentInputs, transferKrw?: number): Promise<PayableDecision> | null {
  if (!pre.amount || !pre.tax) return null;
  return decidePayable(
    { amount: pre.amount, taxRule: pre.tax.taxRule, applyOpts: pre.tax.dates.applyOpts, recipientCount: pre.tax.recipientCount, transferKrw },
    pre.tax.rates,
  );
}

// 지급 총액을 셈하지 못한 까닭을 정하는 한 곳 — 읽기 길(미리보기 · 지급 보기 · 지급 대상 목록)이 함께 쓴다. 금액 · 세금 규칙이 없으면
// TAX_UNAVAILABLE, 지급 총액 · 세액이 금액 칸 범위 밖이면 KRW_RANGE_MESSAGE — 던지지 않고 그 문서 · 그 행만 막는다. 쓰기 길(지급 확정)은
// 이 함수를 거치지 않아 범위 오류가 그대로 거절 문구로 올라간다.
export type PayableOutcome = { decision: PayableDecision; blockedReason: null } | { decision: null; blockedReason: string };

export async function payableOutcome(decision: Promise<PayableDecision> | null): Promise<PayableOutcome> {
  if (decision === null) return { decision: null, blockedReason: TAX_UNAVAILABLE };
  try {
    return { decision: await decision, blockedReason: null };
  } catch (error) {
    if (error instanceof MoneyInputError && error.reason === "range") return { decision: null, blockedReason: KRW_RANGE_MESSAGE };
    throw error;
  }
}

// 잠금 뒤 기준일 바뀜 신호 — 그날 세율은 풀을 읽어야 하므로 트랜잭션을 되돌린 뒤 밖에서 새 지급 총액을 셈해 PayableChangedError로 바꾼다.
export class BasisChangedSignal extends Error {}

function sameBasis(pre: PaymentInputs, locked: { evidenceType: string | null; amount: PaymentAmount | null; tax: PaymentTax | null }): boolean {
  return (
    pre.evidenceType === locked.evidenceType &&
    pre.amount?.amountKrw === locked.amount?.amountKrw &&
    pre.tax?.dates.basisDate === locked.tax?.dates.basisDate &&
    pre.tax?.dates.basisKind === locked.tax?.dates.basisKind
  );
}

export type LockedExpense = Pick<
  ExpenseRow,
  "id" | "evidenceType" | "supplyAmountKrw" | "scheduledPaymentDate" | "evidenceDate" | "createdAt" | "paymentMethod" | "prepaid" | "recipientCount"
>;

// 06-04 — 짝 게이트 ctx(DB 없음). 증빙 게이트 ctx는 evidenceGateInputs(06-06 — 잠금 뒤 tx로 읽은 증빙 유무 · 면제 · 확인 기록)가 짓는다.
export function pairGateCtx(row: { paymentMethod: string | null; evidenceType: string | null }, shared: PaymentShared): PairGateInput {
  return {
    pairs: shared.pairs,
    paymentMethod: row.paymentMethod,
    evidenceType: row.evidenceType,
    paymentMethodName: shared.paymentMethodName(row.paymentMethod),
    evidenceTypeName: shared.evidenceTypeName(row.evidenceType),
  };
}

// 잠금 뒤 판정(DB 없음) — 트랜잭션 콜백이 tx로 읽은 값(잠근 행 · 결재 상태 · 살아 있는 증빙 유무)만 넘긴다. 순서: 결재 게이트 →
// 증빙 게이트(잠근 행의 prepaid · tx로 읽은 증빙 유무) → 짝 게이트(잠근 행의 방식 · 종류, 06-04) →
// 기준 재판정(기준일 · 증빙 종류 · 금액 원천 — CROSS-R1 F-3: 게이트가 먼저) → 지급 총액 → 화면이 본 값 비교. 기준이 바뀌었어도 기준일이
// 같으면 사전 조회 세율로 여기서 새 값을 셈하고, 기준일이 바뀌면 BasisChangedSignal(그날 세율은 밖에서).
export async function judgeLockedPayment(input: {
  pre: PaymentInputs;
  locked: LockedExpense;
  approvalState: string | null;
  // 06-06 — 잠금 뒤 tx로 지은 증빙 게이트 입력(evidenceGateInputs — 면제 · 확인 기록 포함). 필수(06-06 검토 S-3 — 빠뜨리면 확인된 문서도 막힌다).
  evidenceGate: EvidenceGateInput;
  payDate: string;
  expectedPayableKrw: number;
  shared: PaymentShared;
  /** 06-04 — 실제 이체액(없으면 지급 총액). 차이 = diffKrw(이체액, 지급 총액). */
  transferKrw?: number;
  diffReason?: string | null;
}): Promise<{ payable: PayableDecision; paymentMethod: string; diffReason: string | null }> {
  const { pre, locked } = input;
  const decision = await gate(locked, "payment.approval-required", { approvalState: input.approvalState, stepName: pre.stepName });
  if (!decision.allowed) throw new GateBlockedError(decision.reason);
  const evidence = await gate(locked, "payment.evidence-required", input.evidenceGate);
  if (!evidence.allowed) throw new GateBlockedError(evidence.reason);
  const pair = await gate(locked, "payment.method-evidence-mismatch", pairGateCtx(locked, input.shared));
  if (!pair.allowed) throw new GateBlockedError(pair.reason);

  const basis = basisOf(
    { ...locked, scheduledPaymentDate: locked.scheduledPaymentDate ?? pre.autoPayDate ?? null, earliestEvidenceIssuedOn: pre.earliestEvidenceIssuedOn },
    { shared: input.shared, payDate: input.payDate, today: pre.today },
  );
  if (!sameBasis(pre, { evidenceType: locked.evidenceType, ...basis })) {
    if (!pre.tax || !basis.amount || !basis.tax || basis.tax.dates.basisDate !== pre.tax.rates.asOf) throw new BasisChangedSignal();
    const fresh = await decidePayable(
      { amount: basis.amount, taxRule: basis.tax.taxRule, applyOpts: basis.tax.dates.applyOpts, recipientCount: basis.tax.recipientCount },
      pre.tax.rates,
    );
    // 기준이 바뀌어도 지급 총액이 화면 값과 같으면 계속한다 — 나머지 검사는 아래 공통 경로가 한다(리뷰 P3-3).
    if (fresh.payableKrw !== input.expectedPayableKrw) throw new PayableChangedError(fresh.payableKrw, input.payDate);
  }
  if (!pre.tax || !basis.amount || !basis.tax) throw new GateBlockedError(TAX_UNAVAILABLE);
  // 05 제출 게이트가 지급 방식을 강제해 결재 통과 문서에는 생기지 않는 갈래 — 그래도 이유는 지급 방식으로(06-03 검토 P3-2).
  if (!locked.paymentMethod) throw new GateBlockedError(PAYMENT_METHOD_MISSING);

  const payable = await decidePayable(
    {
      amount: basis.amount,
      taxRule: basis.tax.taxRule,
      applyOpts: basis.tax.dates.applyOpts,
      recipientCount: basis.tax.recipientCount,
      transferKrw: input.transferKrw,
    },
    pre.tax.rates,
  );
  if (payable.payableKrw !== input.expectedPayableKrw) throw new PayableChangedError(payable.payableKrw, input.payDate);
  // 차이 사유(D-605) — 차이 0이면 사유를 저장하지 않는다. 비용 기준 칸(증빙 금액 · 공급가액)은 어느 갈래도 쓰지 않는다.
  const judged = judgeTransferAmount({ payableKrw: payable.payableKrw, transferKrw: input.transferKrw, diffReason: input.diffReason });
  if (!judged.ok) throw judged.reason === DIFF_REASON_REQUIRED ? new DiffReasonRequiredError() : new UserFacingError(judged.reason);
  return { payable, paymentMethod: locked.paymentMethod, diffReason: judged.diffReason };
}

// 06.5-06(EP2-C5): 이체액 칸 · 차이 사유 판정 — 지급(judgeLockedPayment)과 이체 파일(domain/payments/bank-transfer.ts)이 같은 순수 함수를 쓴다.
// 이체액이 없으면 지급 총액을 보내고, 지급 총액과 다르면 다듬은 사유가 있어야 한다(문구는 기존 그대로).
export type TransferAmountJudgement = { ok: true; transferKrwToSend: number; diffReason: string | null } | { ok: false; reason: string };

export function judgeTransferAmount(input: { payableKrw: number; transferKrw?: number; diffReason?: string | null }): TransferAmountJudgement {
  const problem = input.transferKrw === undefined ? null : transferKrwProblem(input.transferKrw);
  if (problem) return { ok: false, reason: problem };
  const transferKrwToSend = input.transferKrw ?? input.payableKrw;
  const reason = input.diffReason?.trim() ?? "";
  const diff = diffKrw(transferKrwToSend, input.payableKrw);
  if (diff !== 0 && reason === "") return { ok: false, reason: DIFF_REASON_REQUIRED };
  return { ok: true, transferKrwToSend, diffReason: diff === 0 ? null : reason };
}

// 06-04 검토 P3-4 — 액션 zod를 거치지 않는 호출(06-15 일괄 · 06-17)도 이체액 칸 문구로 거부한다(DB 캐스트 · CHECK 오류 500 대신).
function transferKrwProblem(value: number): string | null {
  if (!Number.isFinite(value)) return TRANSFER_NOT_NUMBER;
  if (!Number.isInteger(value)) return TRANSFER_FRACTION;
  if (!Number.isSafeInteger(value)) return TRANSFER_NOT_NUMBER;
  if (value <= 0) return TRANSFER_NOT_POSITIVE;
  // 이체액도 금액 칸 범위 입구를 지난다 — 세금 규칙 종류(부가세 역산 여부)와 관계없이 같은 문구로 막는다.
  if (!withinKrwColumn(value)) return KRW_RANGE_MESSAGE;
  return null;
}

export type CompletePaymentDeps = {
  shared?: PaymentShared;
  // 경합 테스트 장벽 — 견적 줄 · 지출결의 행을 잠근 직후(05 submitExpense deps.afterLock 꼴). 06-04 · 06-11 · 06-13이 쓴다.
  afterLock?: () => Promise<void>;
  now?: Date;
};

export type CompletePaymentResult = { paymentId: string; payDate: string; version: number };

// 지급 완료. 권한 · 사전 조회는 트랜잭션 전. 한 트랜잭션: ⑴ 지출결의 행 FOR UPDATE(05 lockExpenseForUpdate — 전역 잠금 순서 N-3에서
// 이 앞이 06-13 견적 줄 잠금 자리) ⑵ 문서 version ⑶ 결재 상태(같은 tx) → 결재 게이트(06-04가 그 뒤에 증빙 · 짝 게이트를 더한다)
// ⑶′ 기준 재판정(기준일 · 증빙 종류 · 금액 원천 — 증빙 유무는 hasEvidence(…, tx)) · 재계산 — 게이트보다 뒤(CROSS-R1 F-3)
// ⑷ INSERT ⑸ 문서 version + 1 ⑹ 행동 로그 payment_process(같은 tx). 이체액은 화면 칸 값(06-04) — 차이 ≠ 0이면 사유 필수(D-605).
export async function completeExpensePayment(
  viewer: Viewer,
  input: {
    expenseId: string;
    payDate?: string | null;
    expectedPayableKrw: number;
    version: number;
    /** 06-04 — 실제 이체액(화면 칸 기본값 = 지급 총액). 없으면 지급 총액(일괄 · 테스트 경로). */
    transferKrw?: number;
    diffReason?: string | null;
  },
  deps?: CompletePaymentDeps,
): Promise<CompletePaymentResult> {
  if (!(await can(viewer, "expenses.payments", "write"))) throw new ForbiddenError("지급 처리 권한 없음");
  // 화면 1차(AMOUNT_HIDDEN)와 같은 규칙 — 지급 총액을 못 보는 권한자는 서버에서도 지급하지 못한다(PayableChangedError가 금액을 알려 주지 않게 먼저 막는다).
  if (!(await visible(viewer, "expense.amount"))) throw new UserFacingError(AMOUNT_HIDDEN);
  const transferProblem = input.transferKrw === undefined ? null : transferKrwProblem(input.transferKrw);
  if (transferProblem) throw new UserFacingError(transferProblem);
  const shared = deps?.shared ?? (await loadPaymentShared(viewer));
  const today = seoulToday(deps?.now);
  const payDate = input.payDate ?? today;
  // 06.5 D-6518: 트랜잭션 전 · 권한 판정 뒤 — 미래 지급일은 지급 기록 없이 거절(일괄은 batch.ts가 묶음 맨 앞에서 한 번 더 막는다).
  if (payDate > today) throw new FuturePayDateError();
  const pre = await loadPaymentInputs(viewer, { expenseId: input.expenseId, payDate, now: deps?.now }, shared);

  try {
    return await withTransaction(async (tx) => {
      // 06.5 D-6502: 조정 줄을 쓰므로 프로젝트 행을 먼저 잡는다(X-2 예외 해제) — 순서 프로젝트 행 → 견적 줄(문서 줄 + 연결 조정 줄) →
      // 문서 행(06-13 N-2 · N-3). 연결 줄은 잠근 뒤 다시 읽은 행으로 판정한다(잠금 전 읽은 줄은 그사이 보관됐을 수 있다).
      const lockedProject = pre.projectId ? await lockProjectForWrite(viewer, pre.projectId, tx) : null;
      const linked = await findLiveLineBySourceExpense(viewer, pre.expenseId, tx);
      const lineIds = await findExpenseQuoteLineIds(viewer, pre.expenseId, tx);
      await lockQuoteLines(viewer, linked ? [...lineIds, linked.id] : lineIds, tx);
      const relinked = linked ? await findQuoteLineById(viewer, linked.id, tx) : null;
      const locked = await lockExpenseForUpdate(viewer, pre.expenseId, tx);
      await deps?.afterLock?.();
      if (!locked) throw new PaymentNotFoundError();
      if (locked.projectId !== pre.projectId) throw new PaymentConflictError(`다른 사람이 ${formatKstTime(locked.updatedAt)}에 바꿈 · 새로 고침`);
      const live = await findLivePayment(viewer, locked.id, tx);
      if (live) throw new AlreadyPaidSignal(live.processedBy, live.processedAt);
      if (locked.version !== input.version) throw new PaymentConflictError(`다른 사람이 ${formatKstTime(locked.updatedAt)}에 바꿈 · 새로 고침`);
      const instance = await findExpenseApprovalInstance(viewer, { documentKind: EXPENSE_DOCUMENT_KIND, documentId: locked.id }, tx);
      const evidenceGate = await evidenceGateInputs(
        viewer,
        locked,
        // 07.1-03 P3 notes-B — 이유 글자의 완료 여부는 잠근 프로젝트 행 값(사전 조회 뒤 완료로 바뀌어도 잠금 뒤 값).
        { evidenceRequired: shared.evidenceRequired, drafterName: pre.drafterName, projectCompleted: lockedProject?.status === "completed" },
        tx,
      );
      const { payable, paymentMethod, diffReason } = await judgeLockedPayment({
        pre,
        locked,
        approvalState: instance?.status ?? null,
        evidenceGate,
        payDate,
        expectedPayableKrw: input.expectedPayableKrw,
        shared,
        transferKrw: input.transferKrw,
        diffReason: input.diffReason,
      });
      // 2026-10-24 사용자 결정(G13 일부 변경): 지급처 거래처가 확인 전이면 막는다 — 문서 잠금 뒤 같은 트랜잭션에서 FOR SHARE로 읽어 확인 되돌리기와 엇갈리지 않는다.
      if (locked.vendorId && !locked.payeeUserId && !(await lockVendorConfirmedForShare(viewer, locked.vendorId, tx))) throw new GateBlockedError(VENDOR_UNCONFIRMED);

      const payment = await insertPayment(
        viewer,
        {
          expenseId: locked.id,
          payDate,
          transferKrw: payable.transferKrw,
          payableKrw: payable.payableKrw,
          diffKrw: payable.diffKrw,
          diffReason,
          grossSupplyKrw: payable.grossSupplyKrw,
          paymentMethod,
          processedBy: viewer.id,
        },
        tx,
      );
      const version = await bumpExpenseVersion(viewer, { expenseId: locked.id, expectedVersion: locked.version, updatedBy: viewer.id }, tx);
      if (version === null) throw new PaymentConflictError(`다른 사람이 ${formatKstTime(locked.updatedAt)}에 바꿈 · 새로 고침`);
      const adjustment = await syncTaxAdjustmentLine(
        viewer,
        {
          projectId: locked.projectId,
          expenseId: locked.id,
          documentNumber: locked.number,
          companyBorneKrw: payable.companyBorneKrw,
          liveLine: relinked && relinked.archivedAt === null ? relinked : null,
        },
        tx,
      );
      await recordAction(
        viewer,
        {
          actionType: "payment_process",
          entity: "expense",
          entityId: locked.id,
          documentId: locked.id,
          detail: {
            paymentId: payment.id,
            payDate,
            transferKrw: payable.transferKrw,
            payableKrw: payable.payableKrw,
            diffKrw: payable.diffKrw,
            diffReason,
            ...adjustment,
          },
        },
        { tx },
      );
      return { paymentId: payment.id, payDate, version };
    });
  } catch (error) {
    if (error instanceof BasisChangedSignal) {
      const fresh = await loadPaymentInputs(viewer, { expenseId: input.expenseId, payDate, now: deps?.now }, shared);
      const recomputed = await payableOf(fresh);
      if (!recomputed) throw new GateBlockedError(TAX_UNAVAILABLE);
      throw new PayableChangedError(recomputed.payableKrw, payDate);
    }
    if (error instanceof AlreadyPaidSignal) throw await alreadyDone(viewer, error);
    if (isUniqueViolation(error, "expense_payments_live_uniq")) {
      const live = await findLivePayment(viewer, input.expenseId);
      throw live ? await alreadyDone(viewer, live) : new PaymentConflictError(ALREADY_PAID);
    }
    throw error;
  }
}

// 문서 보임(행 범위, CSO-1) — 트랜잭션 전 사전 조회(06-03 tx 규약). 안 보이면 문서 화면과 같은 「없는 지출결의」.
async function assertExpenseVisible(viewer: Viewer, expenseId: string): Promise<ExpenseRow> {
  const row = UUID_SHAPE.test(expenseId) ? await findExpenseById(viewer, expenseId) : null;
  if (!row || !(await canSeeExpense(viewer, row))) throw new PaymentNotFoundError();
  return row;
}

// ── 지급 취소(06-04 · D-606) ────────────────────────────────────────────
// 권한은 트랜잭션 전. 사유 필수. 한 트랜잭션: 문서 행 FOR UPDATE → version → 살아 있는 지급(없으면 이미 취소) → 취소 표시(행 삭제 없음) →
// 문서 version + 1 → 끌 수 없는 행동 로그 payment_cancel(같은 tx). 프로젝트 상태를 읽지 않는다 — 완료 프로젝트도 취소된다(U-4 · D-47).
// 견적 줄 잠금은 06-13이 「살아 있는 지급 기록」에서 파생하므로 여기서 따로 풀지 않는다.
// 06.5 D-6502: 연결 조정 줄 보관을 위해 프로젝트 행 → 그 줄 → 문서 행 순서로 잠근다(완료와 같은 순서 · projectId는 트랜잭션 전 사전 조회).
export async function cancelExpensePayment(
  viewer: Viewer,
  input: { expenseId: string; reason: string; version: number },
): Promise<{ version: number }> {
  if (!(await can(viewer, "expenses.payments", "write"))) throw new ForbiddenError("지급 처리 권한 없음");
  const pre = await assertExpenseVisible(viewer, input.expenseId);
  const reason = input.reason.trim();
  if (reason === "") throw new UserFacingError(CANCEL_REASON_REQUIRED);
  return withTransaction(async (tx) => {
    if (pre.projectId) await lockProjectForWrite(viewer, pre.projectId, tx);
    const linked = await findLiveLineBySourceExpense(viewer, pre.id, tx);
    if (linked) await lockQuoteLines(viewer, [linked.id], tx);
    const relinked = linked ? await findQuoteLineById(viewer, linked.id, tx) : null;
    const locked = await lockExpenseForUpdate(viewer, input.expenseId, tx);
    if (!locked) throw new PaymentNotFoundError();
    const conflict = `다른 사람이 ${formatKstTime(locked.updatedAt)}에 바꿈 · 새로 고침`;
    if (locked.projectId !== pre.projectId) throw new PaymentConflictError(conflict);
    if (locked.version !== input.version) throw new PaymentConflictError(conflict);
    const live = await findLivePayment(viewer, locked.id, tx);
    if (!live) throw new PaymentConflictError(ALREADY_CANCELLED);
    const cancelled = await markPaymentCancelled(viewer, { paymentId: live.id, reason, cancelledBy: viewer.id }, tx);
    if (!cancelled) throw new PaymentConflictError(ALREADY_CANCELLED);
    const version = await bumpExpenseVersion(viewer, { expenseId: locked.id, expectedVersion: locked.version, updatedBy: viewer.id }, tx);
    if (version === null) throw new PaymentConflictError(conflict);
    const adjustment = await releaseTaxAdjustmentLine(viewer, { liveLine: relinked && relinked.archivedAt === null ? relinked : null }, tx);
    // D-7106(E-P2-36): 지급 뒤 확인 필요가 선 기록이 붙은 문서는 취소하면 확인 기록을 푼다(다시 확인해야 지급). 사유는 가리지 않는다 — 자동 확인 조건
    // (autoConfirmEligible)과 같은 잣대 needsCheckCount. 승인 뒤 풀기 훅은 부르지 않는다 — 훅이 문서 version을 한 번 더 올리려다 위에서 이미 올린
    // version과 어긋나 취소 전체가 되돌아간다. 문서 version은 위 한 번으로 끝난다.
    if (((await evidenceSourcesOf(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerIds: [locked.id] }, tx)).get(locked.id)?.needsCheckCount ?? 0) > 0) {
      const reviewReleased = await deleteReviewByExpense(viewer, locked.id, tx);
      if (reviewReleased) {
        await recordAction(
          viewer,
          { actionType: "document_update", entity: "expense", entityId: locked.id, documentId: locked.id, detail: { field: "evidenceReview", status: "released", reason: "payment_cancel", reviewReleased } },
          { tx },
        );
      }
    }
    await recordAction(
      viewer,
      {
        actionType: "payment_cancel",
        entity: "expense",
        entityId: locked.id,
        documentId: locked.id,
        detail: { paymentId: live.id, reason, payDate: live.payDate, transferKrw: live.transferKrw, payableKrw: live.payableKrw, ...adjustment },
      },
      { tx },
    );
    return { version };
  });
}

// ── 지급 예정일 저장(06-04 · SP-3 ② · 07-06 D-714) ─────────────────────
// 예정일만 바꾼다(미래 날짜 허용 — Q6). 권한 · 보임은 트랜잭션 전, 공휴일 표도 트랜잭션 전(후보 보장이 쓰기라 행 잠금 tx와 겹치지 않게).
// 한 트랜잭션: 문서 행 FOR UPDATE → version → 결재 통과(같은 tx) → 살아 있는 지급 없음 → 영업일(null = 자동 복귀는 판정 없음) →
// 조건 UPDATE(예정일 · 기록 칸 · version + 1) → 끌 수 없는 행동 로그 payment_schedule_change(전후 날짜, 같은 tx).
const NOT_PUSHED = "마감 지나 밀림 아님 · 새로 고침";

// 07.2-18(X4 · D-7292): 희망 지급일 변경 승인 · 되돌리기도 요청 상태와 한 트랜잭션에서 이 쓰기를 부른다(export만 — 본문 그대로).
export async function writeScheduledPayDate(
  viewer: Viewer,
  input: { expenseId: string; date: string | null; version: number },
  ctx: { lookup: HolidayLookup; now: Date },
  tx: DbOrTx,
): Promise<{ before: string | null; version: number }> {
  const locked = await lockExpenseForUpdate(viewer, input.expenseId, tx);
  if (!locked) throw new PaymentNotFoundError();
  const conflict = `다른 사람이 ${formatKstTime(locked.updatedAt)}에 바꿈 · 새로 고침`;
  if (locked.version !== input.version) throw new PaymentConflictError(conflict);
  const instance = await findExpenseApprovalInstance(viewer, { documentKind: EXPENSE_DOCUMENT_KIND, documentId: locked.id }, tx);
  const decision = await gate(locked, "payment.approval-required", { approvalState: instance?.status ?? null, stepName: null });
  if (!decision.allowed) throw new GateBlockedError(decision.reason);
  if (await findLivePayment(viewer, locked.id, tx)) throw new PaymentConflictError(ALREADY_PAID);
  if (input.date !== null && !isBusinessDay(input.date, ctx.lookup)) throw new UserFacingError(NOT_BUSINESS_DAY);
  const version = await updateScheduledPaymentDate(
    viewer,
    { expenseId: locked.id, date: input.date, setBy: viewer.id, setAt: ctx.now, expectedVersion: locked.version, updatedBy: viewer.id },
    tx,
  );
  if (version === null) throw new PaymentConflictError(conflict);
  await recordAction(
    viewer,
    {
      actionType: "payment_schedule_change",
      entity: "expense",
      entityId: locked.id,
      documentId: locked.id,
      detail: { changes: buildChanges({ scheduledPaymentDate: locked.scheduledPaymentDate }, { scheduledPaymentDate: input.date }) },
    },
    { tx },
  );
  return { before: locked.scheduledPaymentDate, version };
}

export async function assertSchedulePayer(viewer: Viewer): Promise<void> {
  if (!(await can(viewer, "expenses.payments", "write"))) throw new ForbiddenError("지급 처리 권한 없음");
}

const yearOf = (date: string) => Number(date.slice(0, 4));

// offWeekday — 수동 날짜가 설정 지급 요일이 아니면 참(저장은 허용, 화면이 `{요일}요일 아님` 한 줄 — C6).
export async function saveScheduledPayDate(
  viewer: Viewer,
  input: { expenseId: string; scheduledPayDate: string | null; version: number },
  deps?: { now?: Date },
): Promise<{ version: number; offWeekday: boolean }> {
  await assertSchedulePayer(viewer);
  await assertExpenseVisible(viewer, input.expenseId);
  const now = deps?.now ?? new Date();
  const date = input.scheduledPayDate;
  const { cfg, lookup } = await loadPayCalendar([yearOf(seoulToday(now)), ...(date ? [yearOf(date)] : [])]);
  const { version } = await withTransaction((tx) => writeScheduledPayDate(viewer, { expenseId: input.expenseId, date, version: input.version }, { lookup, now }, tx));
  return { version, offWeekday: date !== null && payOffWeekdayText(date, cfg) !== null };
}

type ScheduleRejected = { expenseId: string; reason: string };

// 여러 건 저장의 공통 꼴(부분 결과): 보임 사전 조회(트랜잭션 전) → 한 트랜잭션에서 id 순(잠금 순서 고정)으로 건마다 판정 · 저장.
// 거부는 사용자 오류(UserFacingError)만 그 건의 사유로 모으고, 다른 오류는 전체를 되돌린다(쓰기 전 판정이라 tx는 계속 쓸 수 있다).
async function eachVisible<Item extends { expenseId: string }>(
  viewer: Viewer,
  items: readonly Item[],
  rejected: ScheduleRejected[],
): Promise<{ item: Item; row: ExpenseRow }[]> {
  const visibleItems: { item: Item; row: ExpenseRow }[] = [];
  for (const item of [...items].sort((a, b) => (a.expenseId < b.expenseId ? -1 : a.expenseId > b.expenseId ? 1 : 0))) {
    try {
      visibleItems.push({ item, row: await assertExpenseVisible(viewer, item.expenseId) });
    } catch (error) {
      if (!(error instanceof UserFacingError)) throw error;
      rejected.push({ expenseId: item.expenseId, reason: error.message });
    }
  }
  return visibleItems;
}

async function rejectOnUserError(rejected: ScheduleRejected[], expenseId: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof UserFacingError)) throw error;
    rejected.push({ expenseId, reason: error.message });
  }
}

// ── 이번 주로(07-06 J9 · K6 · B-P2-3) ──────────────────────────────────
// 마감 지나 다음 주로 밀린 승인 건(pushReason cutoff)을 이번 주 지급일(07-01 thisWeekPayDate — 상수 요일 아님)로 수동 지정한다.
// 오늘이 그 날보다 늦으면(K6) 트랜잭션을 열지 않고 전부 거부. 밀림 판정은 트랜잭션 전 로더로(잠근 version이 사전 조회 version과 같아야
// 저장되므로 판정이 낡지 않는다). 확인 창이 없으므로 서버가 모든 판정을 하고, 건마다 결과를 돌려준다(부분 결과).
export async function moveToThisWeek(
  viewer: Viewer,
  input: { items: readonly { expenseId: string; version: number }[] },
  deps?: { now?: Date },
): Promise<{ moved: { expenseId: string; before: string | null; version: number }[]; rejected: ScheduleRejected[] }> {
  await assertSchedulePayer(viewer);
  const now = deps?.now ?? new Date();
  const today = seoulToday(now);
  const { cfg, lookup } = await loadPayCalendar([yearOf(today)]);
  const payDate = thisWeekPayDate(today, cfg, lookup);
  if (today > payDate) return { moved: [], rejected: input.items.map((item) => ({ expenseId: item.expenseId, reason: THIS_WEEK_PASSED })) };
  const rejected: ScheduleRejected[] = [];
  const targets = await eachVisible(viewer, input.items, rejected);
  const schedules = await loadPaySchedules(viewer, targets.map((target) => target.row), { today, now });
  const moved: { expenseId: string; before: string | null; version: number }[] = [];
  await withTransaction(async (tx) => {
    for (const { item } of targets) {
      if (schedules.get(item.expenseId)?.pushReason !== "cutoff") {
        rejected.push({ expenseId: item.expenseId, reason: NOT_PUSHED });
        continue;
      }
      await rejectOnUserError(rejected, item.expenseId, async () => {
        const written = await writeScheduledPayDate(viewer, { expenseId: item.expenseId, date: payDate, version: item.version }, { lookup, now }, tx);
        moved.push({ expenseId: item.expenseId, ...written });
      });
    }
  });
  return { moved, rejected };
}

// 되돌리기(N4 — 확인 창 대신): 이번 주로 · 자동 복귀의 반환(이전 값 · 새 version)을 그대로 받아 이전 값으로 저장한다. null = 자동(기록 칸도 NULL),
// 날짜면 기록 칸은 되돌린 사람 · 그때. 그 사이 version이 바뀐 건은 충돌로 그 건만 거부.
export async function revertScheduledPayDates(
  viewer: Viewer,
  input: { items: readonly { expenseId: string; date: string | null; version: number }[] },
  deps?: { now?: Date },
): Promise<{ reverted: { expenseId: string; version: number }[]; rejected: ScheduleRejected[] }> {
  await assertSchedulePayer(viewer);
  const now = deps?.now ?? new Date();
  const dates = input.items.flatMap((item) => (item.date ? [yearOf(item.date)] : []));
  const { lookup } = await loadPayCalendar([yearOf(seoulToday(now)), ...dates]);
  const rejected: ScheduleRejected[] = [];
  const targets = await eachVisible(viewer, input.items, rejected);
  const reverted: { expenseId: string; version: number }[] = [];
  await withTransaction(async (tx) => {
    for (const { item } of targets) {
      await rejectOnUserError(rejected, item.expenseId, async () => {
        const written = await writeScheduledPayDate(viewer, { expenseId: item.expenseId, date: item.date, version: item.version }, { lookup, now }, tx);
        reverted.push({ expenseId: item.expenseId, version: written.version });
      });
    }
  });
  return { reverted, rejected };
}

// ── 지급 총액 미리보기(06-04 · S5 loading) ─────────────────────────────
// 지급일(또는 이체액)을 바꾸면 화면이 서버가 다시 계산한 지급 총액 · 차이를 받는다 — 읽기 전용, 트랜잭션 · 행동 로그 없음.
// 차이도 서버 diffKrw로만(O-18 — 화면은 금액을 셈하지 않는다). 셈할 수 없는 문서(세금 규칙 · 공급가 없음)는 지급 총액 null.
export type PayablePreview = {
  payDate: string;
  payableKrw: number | null;
  diffKrw: number | null;
  // 06.5 D-6520 — 공급가액 고침 칸을 고치는 동안(correctedSupplyAmount 입력)만: 서버 계산 한 줄(고친 공급가 기준).
  evidenceTaxLine?: TaxLinePart[] | null;
  // 지급 총액을 셈하지 못한 까닭(payableOutcome) — 셈했으면 null. 화면이 「지급 완료」를 이 까닭으로 막는다.
  blockedReason?: string | null;
};

export const PAYABLE_PREVIEW_DTO_SPEC: DtoSpec<PayablePreview, PayablePreview> = {
  fields: [
    { key: "payDate", from: "payDate", infoItem: "expense.value" },
    { key: "payableKrw", from: "payableKrw", infoItem: "expense.amount" },
    { key: "diffKrw", from: "diffKrw", infoItem: "expense.amount" },
    { key: "evidenceTaxLine", from: "evidenceTaxLine", infoItem: "expense.amount" },
    { key: "blockedReason", from: "blockedReason", infoItem: "expense.amount" },
  ],
};

registerDto({ name: "payablePreview", fields: PAYABLE_PREVIEW_DTO_SPEC.fields.map((field) => ({ key: field.key, infoItem: field.infoItem })) });

export async function previewPayable(
  viewer: Viewer,
  // 06.5 D-6520 correctedSupplyAmount — S4 공급가액 고침 칸 미리보기(문서 통화): 그 공급가로 셈하고, 남은 실행가를 넘으면 확인과 같은
  // 상한 오류(SupplyCorrectionCapError — 잠그지 않은 읽기라 판정은 확인 때 잠금 뒤 다시 한다). 트랜잭션 · 로그 없음.
  input: { expenseId: string; payDate: string; transferKrw?: number; scheduledPayDate?: string; correctedSupplyAmount?: number },
  deps?: { now?: Date },
): Promise<Partial<PayablePreview>> {
  if (!(await can(viewer, "expenses.payments", "write"))) throw new ForbiddenError("지급 처리 권한 없음");
  // 06.5 D-6518: 실제 지급일 미리보기만 막는다 — 예정일 힌트(ScheduleField)는 scheduledPayDate와 같은 미래 값을 payDate에도 싣는다(UI-SPEC V13
  // 「대상 아님」). scheduledPayDate로 판정을 건너뛰어도 미리보기는 쓰기가 없고 지급 완료(단건 · 일괄)가 같은 판정으로 막는다(T-06.5-98).
  if (input.scheduledPayDate === undefined && input.payDate > seoulToday(deps?.now)) throw new FuturePayDateError();
  const shared = await loadPaymentShared(viewer);
  const loaded = await loadPaymentInputs(viewer, { expenseId: input.expenseId, payDate: input.payDate, scheduledPayDate: input.scheduledPayDate, now: deps?.now }, shared);
  const corrected = input.correctedSupplyAmount;
  // 확인(confirmEvidence)과 같은 막기 — 금액을 못 보는 권한자에게 상한 문구가 남은 실행가를 알려 주지 않게 먼저.
  if (corrected !== undefined && !(await visible(viewer, "expense.amount"))) throw new ForbiddenError("증빙 금액 볼 권한 없음");
  let pre: PaymentInputs = loaded;
  if (corrected !== undefined && loaded.amount) {
    const row = await findExpenseById(viewer, loaded.expenseId);
    if (row && row.supplyAmountKrw !== null) {
      const current = moneyFromRow({ currency: row.supplyCurrency, foreignAmount: row.supplyForeignAmount, fxRate: row.supplyFxRate, amountKrw: row.supplyAmountKrw });
      const columns = await correctedSupplyColumns(current, corrected);
      const cap = await supplyCorrectionCap(viewer, row, moneyFromRow(columns));
      if (cap?.exceeds) throw new SupplyCorrectionCapError(remainingText(cap.remaining, cap.basis));
      pre = { ...loaded, amount: { source: "supply", amountKrw: columns.amountKrw } };
    }
  }
  const { decision: payable, blockedReason } = await payableOutcome(payableOf(pre, input.transferKrw));
  return project(
    viewer,
    {
      payDate: input.payDate,
      payableKrw: payable?.payableKrw ?? null,
      diffKrw: payable && input.transferKrw !== undefined ? payable.diffKrw : null,
      blockedReason,
      ...(corrected === undefined ? {} : { evidenceTaxLine: payable && pre.tax ? evidenceTaxLineOf(payable, pre.tax.taxRule, ruleLabelOf(shared, pre.evidenceType)) : null }),
    },
    PAYABLE_PREVIEW_DTO_SPEC,
  );
}

// ── 증빙 확인부(S4) 재료 ─────────────────────────────────────────────────
// 서버 계산 한 줄 `부가세 {N} · 지급 총액 {N} · {종류} 규칙`(세율 `%` 글자 없음 — 「표시 — 증빙 금액」). 숫자 조각만 emphasis — 05 TaxParts가 그린다.
function ruleLabelOf(shared: PaymentShared, evidenceType: string | null): string {
  return `${shared.evidenceTypeName(evidenceType) ?? ""} 규칙`;
}

function evidenceTaxLineOf(payable: PayableDecision, taxRule: TaxRule, ruleLabel: string): TaxLinePart[] {
  const segment = (label: string, value: number): TaxLinePart[] => [
    { text: `${label} `, emphasis: false },
    { text: formatKrw(value), emphasis: true },
  ];
  // 07.1-03 PA10 — 세금 0은 폼 세금 줄(domain/expenses/tax.ts taxLineText)과 같은 사실 `… 0 · 면제 기준 이하`.
  const taxSegments = (label: string, value: number): TaxLinePart[][] =>
    value === 0 ? [segment(label, 0), [{ text: "면제 기준 이하", emphasis: false }]] : [segment(label, value)];
  const segments: TaxLinePart[][] = [];
  if (taxRule.ruleKind === "vat_surcharge") segments.push(segment("부가세", payable.vatKrw), segment("지급 총액", payable.payableKrw));
  else if (taxRule.ruleKind === "withholding") segments.push(...taxSegments("원천징수", payable.withholdingKrw), segment("실지급액", payable.payableKrw));
  else if (taxRule.ruleKind === "company_borne") segments.push(...taxSegments("회사 대납 세금", payable.companyBorneKrw), segment("지급 총액", payable.payableKrw));
  else segments.push(segment("지급 총액", payable.payableKrw));
  segments.push([{ text: ruleLabel, emphasis: false }]);
  return segments.flatMap((part, index) => (index === 0 ? part : [{ text: " · ", emphasis: false }, ...part]));
}

// 06.5 D-6520(P2-C2) — 증빙 확인의 공급가액 고침 상한. 제출 상한과 같은 남은 실행가 판정(사슬의 다른 번호 문서 · 카드 사용 공급가를 뺀
// 현재 차수 줄 실행가)을 호출자 tx로 읽는다 — 프로젝트 행 → 견적 줄 → 문서 행을 잠근 뒤 판정해야 같은 줄 회차 제출과 엇갈리지 않는다.
// tx 없이 부르는 곳은 미리보기(previewPayable) 하나 — 잠그지 않은 읽기라 표시만 하고 확정은 확인이 잠금 뒤 다시 판정한다.
// 견적 줄 없는 문서(팀 비용) · 사슬에 없는 문서는 null(상한 없음).
export async function supplyCorrectionCap(
  viewer: Viewer,
  doc: Pick<ExpenseRow, "id" | "projectId" | "quoteLineId">,
  corrected: Money,
  tx?: DbOrTx,
): Promise<{ basis: "foreign" | "krw"; remaining: Money; exceeds: boolean } | null> {
  if (!doc.quoteLineId || !doc.projectId) return null;
  const basis = await chainBasisFor(viewer, doc.projectId, doc.id, tx);
  return basis ? remainingForInstallments(basis.execution, basis.others, corrected) : null;
}

// 문서가 든 계보 사슬의 현재 차수 줄 실행가와 그 사슬 위 다른 번호 문서 · 카드 사용 공급가 — supplyCorrectionCap(호출자 tx ·
// 미리보기는 tx 없음)이 쓴다.
async function chainBasisFor(viewer: Viewer, projectId: string, expenseId: string, tx?: DbOrTx): Promise<{ execution: Money; others: Money[] } | null> {
  const chain = [...(await listNumberedByLineage(viewer, projectId, tx))].find(([, docs]) => docs.some((doc) => doc.id === expenseId));
  if (!chain) return null;
  const [currentLineId, chainDocs] = chain;
  const line = await findQuoteLineById(viewer, currentLineId, tx);
  if (!line) return null;
  const others = chainDocs.flatMap((doc) =>
    doc.id === expenseId || doc.supplyAmountKrw === null
      ? []
      : [moneyFromRow({ currency: doc.supplyCurrency, foreignAmount: doc.supplyForeignAmount, fxRate: doc.supplyFxRate, amountKrw: doc.supplyAmountKrw })],
  );
  return { execution: lineExecution(line), others: [...others, ...(await cardSuppliesOnChain(viewer, projectId, currentLineId, tx))] };
}

// 사슬 줄에 이은 보관 안 된 카드 사용 공급가(원화) — 보통 0건(D-609)이라 그때는 계보 줄을 읽지 않는다.
async function cardSuppliesOnChain(viewer: Viewer, projectId: string, currentLineId: string, tx?: DbOrTx): Promise<Money[]> {
  const usages = await listAliveCardUsageSuppliesByProject(viewer, projectId, tx);
  if (usages.length === 0) return [];
  const byLine = new Map<string, Money[]>();
  for (const usage of usages) {
    const money = moneyFromRow({ currency: "KRW", foreignAmount: null, fxRate: "1", amountKrw: usage.supplyKrw });
    byLine.set(usage.quoteLineId, [...(byLine.get(usage.quoteLineId) ?? []), money]);
  }
  const lineage = await listLineageLinesByProjects(viewer, [projectId], tx);
  return resolveLinkedDocumentsByLineage(lineage, byLine).byCurrentLine.get(currentLineId) ?? [];
}

// ── 지급 섹션 DTO ───────────────────────────────────────────────────────
// 결재 통과 문서의 지급 섹션(S5). 금액 칸은 05 정보 항목 expense.amount, 나머지는 expense.value(RS-19 — 새 정보 항목 없음).
// 지급 전 = 사전 조회 → decidePayable(처리 지급일 기본 = 오늘). 지급 뒤(E-22) = 살아 있는 지급 기록 값 그대로(다시 계산하지 않는다).
// DTO의 행동 줄 = resolveExpenseActionRow 결과 그대로. 06-04가 더한 칸(blockReason · tertiary)은 DTO 타입에서만 선택이다 —
// 06-03 leak-scan 픽스처가 옛 모양으로 DTO를 만들고, 그 파일은 같은 웨이브 06-05가 써서 이 플랜이 열지 않는다(화면은 없으면 null로 읽는다).
export type PaymentViewBar = Pick<ExpenseActionBar, "row" | "primary" | "ownerNote"> & Partial<ExpenseActionBar>;

// 06-20(O-17 · UI-SPEC 「표시 — 지급 방식 · 계좌」): 계좌 투영 한 함수 — S1 행(targets.ts)과 S5 지급 보기가 같이 부른다(targets.ts → index.ts 한 방향).
// 지급 권한(expenses.payments write)이 없으면 행을 그대로 돌려주고 account 키를 만들지 않는다 — projectMany는 원천에 없는 키를 만들지 않는다.
// 계좌이체 행만 거래처 계좌를 한 번에 읽어 붙이고, 뒤 4자리가 없으면 「없음」. canReveal은 03 해제 액션과 같은 노출표 판정 하나(E-50 —
// 지급 권한에서 해제를 끌어오지 않는다). 계좌 유무는 고를 수 있는지(resolveExpenseActionRow)에 들어가지 않는다(M-7).
// 06.5 D-6517: 직원 지급처(payeeUserId) 행은 직원 지급 계좌를 읽는다 — D-6505 게이트(canManagePayoutAccount)가 거짓이면 「없음」이라 말하지
// 않고 account 키를 만들지 않는다(계좌가 있는지조차 그 사람에게 알리지 않는다). 해제 버튼이 부를 액션을 고르게 주인(거래처 · 직원)을 싣는다.
export type PaymentAccount =
  | { status: "registered"; ownerKind: "vendor" | "user"; ownerId: string; bank: string | null; masked: string; holder: string | null; canReveal: boolean }
  | { status: "none" };

const BANK_TRANSFER = "bank_transfer";

type AccountSource = { bank: string | null; holder: string | null; last4: string | null };

function accountOf(ownerKind: "vendor" | "user", ownerId: string, found: AccountSource | undefined, canReveal: boolean): PaymentAccount {
  return found?.last4 ? { status: "registered", ownerKind, ownerId, bank: found.bank, masked: maskTail4(found.last4), holder: found.holder, canReveal } : { status: "none" };
}

export async function projectPaymentAccounts<Row extends { paymentMethod: string | null; vendorId: string | null; payeeUserId: string | null }>(
  viewer: Viewer,
  rows: readonly Row[],
): Promise<(Row & { account?: PaymentAccount })[]> {
  if (!(await can(viewer, "expenses.payments", "write"))) return [...rows];
  const transfers = rows.filter((row) => row.paymentMethod === BANK_TRANSFER);
  const vendorIds = [...new Set(transfers.flatMap((row) => (row.vendorId ? [row.vendorId] : [])))];
  const userIds = [...new Set(transfers.flatMap((row) => (row.payeeUserId ? [row.payeeUserId] : [])))];
  const [accounts, canReveal, canSeePeople] = await Promise.all([
    findVendorAccountsByIds(viewer, vendorIds),
    visible(viewer, "vendor.account_number_unmasked"),
    userIds.length > 0 ? canManagePayoutAccount(viewer) : Promise.resolve(false),
  ]);
  const people = canSeePeople ? await findUserPayoutAccountsByIds(viewer, userIds) : [];
  const byVendor = new Map(accounts.map((account) => [account.vendorId, account]));
  const byUser = new Map(people.map((account) => [account.userId, account]));
  return rows.map((row) => {
    if (row.paymentMethod !== BANK_TRANSFER) return row;
    if (row.payeeUserId) return canSeePeople ? { ...row, account: accountOf("user", row.payeeUserId, byUser.get(row.payeeUserId), canReveal) } : row;
    return { ...row, account: row.vendorId ? accountOf("vendor", row.vendorId, byVendor.get(row.vendorId), canReveal) : { status: "none" } };
  });
}

export type PaymentViewDto = {
  expenseId: string;
  version: number;
  row: PaymentViewBar;
  payDate: string;
  paidTime: string | null;
  payableKrw: number | null;
  transferKrw: number | null;
  diffKrw: number | null;
  grossSupplyKrw: number | null;
  // 06-04 — 지급 뒤 읽기 줄(차이 사유 · 지급일 2행 처리한 사람).
  diffReason?: string | null;
  processedByName?: string | null;
  // 06-04 — 지급 취소 확인 모달 부제 `{번호} · {지급일} 지급 · {이체액}`.
  number?: string | null;
  // 06-06(S4 확인부) — 증빙 상태 다섯 값 · 증빙 필수 설정(off면 `증빙 없음`을 `—`로) · 확인 줄 2행 재료(사람 · 시각 = expense.value,
  // 금액 전후 = expense.amount). 06.5 D-6520 — 증빙 금액 값 · 표시 묶음은 없다(금액은 공급가액 하나).
  evidenceStatus?: EvidenceStatus;
  evidenceRequired?: boolean;
  reviewLine?: { byName: string; at: string; waiveReason: string | null } | null;
  reviewAmounts?: { beforeKrw: number; afterKrw: number } | null;
  // 06-06(O-5) — 선결제 증빙 기한(prepaidDueInfo). null이면 2행 없음 — 화면은 날짜를 셈하지 않는다.
  prepaidDue?: PrepaidDue | null;
  // 06-06 — 증빙 지문(evidenceStampOf — 1차가 version과 함께 보낸다) · 서버 계산 한 줄(지급 전에만 — 06.5 D-6520 공급가 기준, Q-F 넘침 줄 없음).
  evidenceStamp?: string;
  evidenceTaxLine?: TaxLinePart[] | null;
  // 지급 전 문서의 오늘 지급 총액을 셈하지 못한 까닭(payableOutcome) — 지급일 미리보기의 첫 값이다.
  payableBlockedReason?: string | null;
  // 06-20(O-17) — 지급 권한자에게만 있는 키(projectPaymentAccounts). 없으면 S5 계좌 행 없음.
  account?: PaymentAccount;
  // 06-20(C-1) — `from=pay`로 연 문서 화면의 되돌림 · 다음 확인 전 링크. 서버([id]/page.tsx)가 만든 링크라 DTO 스펙(정보 항목)에 넣지 않는다.
  payReturn?: PayReturn;
};

export const PAYMENT_VIEW_DTO_SPEC: DtoSpec<PaymentViewDto, PaymentViewDto> = {
  fields: [
    { key: "expenseId", from: "expenseId", infoItem: "expense.value" },
    { key: "version", from: "version", infoItem: "expense.value" },
    { key: "row", from: "row", infoItem: "expense.value" },
    { key: "payDate", from: "payDate", infoItem: "expense.value" },
    { key: "paidTime", from: "paidTime", infoItem: "expense.value" },
    { key: "payableKrw", from: "payableKrw", infoItem: "expense.amount" },
    { key: "transferKrw", from: "transferKrw", infoItem: "expense.amount" },
    { key: "diffKrw", from: "diffKrw", infoItem: "expense.amount" },
    { key: "grossSupplyKrw", from: "grossSupplyKrw", infoItem: "expense.amount" },
    { key: "diffReason", from: "diffReason", infoItem: "expense.value" },
    { key: "processedByName", from: "processedByName", infoItem: "expense.value" },
    { key: "number", from: "number", infoItem: "expense.value" },
    { key: "evidenceStatus", from: "evidenceStatus", infoItem: "expense.value" },
    { key: "evidenceRequired", from: "evidenceRequired", infoItem: "expense.value" },
    { key: "reviewLine", from: "reviewLine", infoItem: "expense.value" },
    { key: "reviewAmounts", from: "reviewAmounts", infoItem: "expense.amount" },
    { key: "prepaidDue", from: "prepaidDue", infoItem: "expense.value" },
    { key: "evidenceStamp", from: "evidenceStamp", infoItem: "expense.amount" },
    { key: "evidenceTaxLine", from: "evidenceTaxLine", infoItem: "expense.amount" },
    { key: "payableBlockedReason", from: "payableBlockedReason", infoItem: "expense.amount" },
    { key: "account", from: "account", infoItem: "vendor.value" },
  ],
};

registerDto({ name: "paymentView", fields: PAYMENT_VIEW_DTO_SPEC.fields.map((field) => ({ key: field.key, infoItem: field.infoItem })) });

function shortKstStamp(at: Date): string {
  return `${kstDateOf(at).slice(5)} ${formatKstTime(at)}`;
}

// S4 확인부 재료(트랜잭션 없는 읽기) — 상태는 resolveEvidenceStatus 하나, 증빙 유무는 사전 조회의 hasEvidence 값.
async function evidenceViewOf(
  viewer: Viewer,
  input: {
    row: ExpenseRow;
    review: Awaited<ReturnType<typeof findReviewByExpense>>;
    hasLiveEvidence: boolean;
    evidenceRequired: boolean;
  },
): Promise<Pick<PaymentViewDto, "evidenceStatus" | "evidenceRequired" | "reviewLine" | "reviewAmounts">> {
  const { row, review } = input;
  const reviewerName = review ? ((await findUserNamesByIds(viewer, [review.reviewedBy])).get(review.reviewedBy) ?? "") : null;
  // 06.5 D-6520 — 확인 기록은 늘 공급가 전 · 후를 남긴다(고침 없으면 같은 값) — 고친 확인은 둘이 다를 때만.
  const corrected = review !== null && review.amountAfterKrw !== null && review.amountBeforeKrw !== null && review.amountAfterKrw !== review.amountBeforeKrw;
  return {
    evidenceStatus: resolveEvidenceStatus({ hasEvidence: input.hasLiveEvidence, prepaid: row.prepaid, review }),
    evidenceRequired: input.evidenceRequired,
    reviewLine: review ? { byName: reviewerName ?? "", at: shortKstStamp(review.reviewedAt), waiveReason: review.waiveReason } : null,
    reviewAmounts: corrected ? { beforeKrw: review.amountBeforeKrw ?? 0, afterKrw: review.amountAfterKrw ?? 0 } : null,
  };
}

// 결재 통과가 아닌 문서면 던지지 않고 null(05 C1 갈래 방어 — 호출자가 보임을 이미 판정한 문서만 넘긴다).
export async function getPaymentView(viewer: Viewer, expenseId: string, deps?: { now?: Date }): Promise<Partial<PaymentViewDto> | null> {
  const row = UUID_SHAPE.test(expenseId) ? await findExpenseById(viewer, expenseId) : null;
  if (!row) return null;
  const instance = await findExpenseApprovalInstance(viewer, { documentKind: EXPENSE_DOCUMENT_KIND, documentId: row.id });
  if (instance?.status !== "approved") return null;
  const [canPay, amountVisible, live, review] = await Promise.all([
    can(viewer, "expenses.payments", "write"),
    visible(viewer, "expense.amount"),
    findLivePayment(viewer, row.id),
    findReviewByExpense(viewer, row.id),
  ]);
  const today = seoulToday(deps?.now);
  const shared = await loadPaymentShared(viewer);
  const pre = await loadPaymentInputs(viewer, { expenseId: row.id, payDate: today, now: deps?.now }, shared);
  // 화면 1차와 서버 게이트가 같은 규칙(gate) · 같은 입력 함수(evidenceGateInputs — 트랜잭션 없는 읽기라 tx 생략)를 읽는다.
  // 사전 조회 값이라 낡을 수 있고, 지급 완료는 잠금 뒤 tx 값으로 다시 판정한다.
  const evidenceCtx = await evidenceGateInputs(viewer, row, { evidenceRequired: shared.evidenceRequired, drafterName: pre.drafterName, projectCompleted: pre.projectCompleted });
  const evidence = await gate(row, "payment.evidence-required", evidenceCtx);
  const pair = await gate(row, "payment.method-evidence-mismatch", pairGateCtx(row, shared));
  const actionRow = resolveExpenseActionRow(
    {
      approvalState: instance.status,
      paid: live !== null,
      hasEvidence: evidenceCtx.hasEvidence,
      waived: evidenceCtx.waived,
      confirmation: evidenceCtx.confirmation,
      evidence,
      pair,
    },
    { canPay, amountVisible },
  );
  const evidenceView = await evidenceViewOf(viewer, { row, review, hasLiveEvidence: evidenceCtx.hasEvidence, evidenceRequired: shared.evidenceRequired });
  // O-5 — 선결제 증빙 기한(지급일부터 설정 날수). 선결제 문서만 설정을 읽는다.
  const prepaidDue = row.prepaid
    ? prepaidDueInfo({
        prepaid: true,
        hasEvidence: evidenceCtx.hasEvidence,
        waived: evidenceCtx.waived,
        paidOn: live?.payDate ?? null,
        dueDays: await loadPrepaidDueDays(),
        today,
      })
    : null;
  const alive = await listAliveByOwners(viewer, { ownerKind: EXPENSE_DOCUMENT_KIND, ownerIds: [row.id] });
  const evidenceStamp = evidenceStampOf({ fileIds: alive.map((file) => file.id), evidenceDate: row.evidenceDate });
  const [accountRow] = await projectPaymentAccounts(viewer, [{ paymentMethod: row.paymentMethod, vendorId: row.vendorId, payeeUserId: row.payeeUserId }]);
  const accountPart = accountRow?.account ? { account: accountRow.account } : {};
  if (live) {
    const names = await findUserNamesByIds(viewer, [live.processedBy]);
    return project(
      viewer,
      {
        expenseId: row.id,
        version: row.version,
        row: actionRow,
        payDate: live.payDate,
        paidTime: formatKstTime(live.processedAt),
        payableKrw: live.payableKrw,
        transferKrw: live.transferKrw,
        diffKrw: live.diffKrw,
        grossSupplyKrw: live.grossSupplyKrw,
        diffReason: live.diffReason,
        processedByName: names.get(live.processedBy) ?? null,
        number: row.number,
        ...evidenceView,
        prepaidDue,
        evidenceStamp,
        evidenceTaxLine: null,
        ...accountPart,
      },
      PAYMENT_VIEW_DTO_SPEC,
    );
  }
  // 2026-10-24 사용자 결정(G13 일부 변경): 지급처 거래처가 확인 전이면 `지급 완료`를 비활성으로 — 서버 거부(lockVendorConfirmedForShare)와 같은 판정.
  // 앞선 이유가 있으면 그 이유를 둔다(지급 대상 목록 reasonOf와 같은 순서). 사전 조회 값이라 지급 완료는 잠금 뒤 다시 판정한다.
  const vendorPayee = vendorPayeeOf(row);
  const vendorBlocked =
    actionRow.primary === "pay" && actionRow.blockReason === null && vendorPayee !== null && ((await findVendorById(viewer, vendorPayee))?.confirmedAt ?? null) === null;
  const bar = vendorBlocked ? { ...actionRow, blockReason: VENDOR_UNCONFIRMED } : actionRow;
  const { decision: payable, blockedReason: payableBlockedReason } = await payableOutcome(payableOf(pre));
  // 서버 계산 한 줄은 지급 전 · 살아 있는 증빙일 때만(지급 뒤 문서에는 없다) — 06.5 D-6520: 공급가액 기준(UI-SPEC V8 「계산 한 줄 (S4)」).
  const evidenceTaxLine = payable && pre.tax && pre.hasLiveEvidence ? evidenceTaxLineOf(payable, pre.tax.taxRule, ruleLabelOf(shared, pre.evidenceType)) : null;
  return project(
    viewer,
    {
      expenseId: row.id,
      version: row.version,
      row: bar,
      payDate: today,
      paidTime: null,
      payableKrw: payable?.payableKrw ?? null,
      transferKrw: null,
      diffKrw: null,
      grossSupplyKrw: null,
      diffReason: null,
      processedByName: null,
      number: row.number,
      ...evidenceView,
      prepaidDue,
      evidenceStamp,
      evidenceTaxLine,
      payableBlockedReason,
      ...accountPart,
    },
    PAYMENT_VIEW_DTO_SPEC,
  );
}
