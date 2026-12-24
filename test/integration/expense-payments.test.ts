import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { Client } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool } from "@/db/client";
import { actionLog, expenseEvidenceReviews, expensePayments, expenses, files, projects, quoteLines } from "@/db/schema";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertRole } from "@/repositories/roles";
import { confirmEvidence, SupplyCorrectionCapError } from "@/domain/evidence-reviews";
import { formatKrw } from "@/lib/format-number";
import { NOW_2026, makePerson } from "./approvals-fixtures";
import {
  cancelExpensePayment,
  completeExpensePayment,
  decidePayable,
  getPaymentView,
  loadPaymentInputs,
  PayableChangedError,
  PaymentAlreadyDoneError,
  PaymentConflictError,
  PaymentNotFoundError,
  previewPayable,
  saveScheduledPayDate,
  FUTURE_PAY_DATE,
  FuturePayDateError,
} from "@/domain/payments";
import { GateBlockedError } from "@/domain/rules/gate";
import { approveDocument, loadKindDetails, rejectDocument } from "@/domain/approvals";
import { visible } from "@/domain/permissions/visible";
import { listAllPaymentTargets, listPaymentTargets } from "@/domain/payments/targets";
import { KRW_RANGE_MESSAGE } from "@/domain/money";
import { kstDateOf } from "@/lib/kst-date";
import { AMOUNT_HIDDEN, TRANSFER_FRACTION, TRANSFER_NOT_NUMBER, TRANSFER_NOT_POSITIVE } from "@/domain/payments/action-row";
import { UserFacingError } from "@/lib/actions/user-facing-error";
import { createExpenseFromLines, EXPENSE_DOCUMENT_KIND, getExpense, previewExpense, saveExpenseDraft, submitExpense } from "@/domain/expenses";
import { detachEvidenceRecord, detachOwnEvidence } from "@/domain/evidence-records/attach";
import { ACTION_LOG_OPTIONAL_TYPES, PAYMENT_METHOD_EVIDENCE_PAIRS, TAX_ROUNDING_MIN_WITHHOLDING, TAX_VAT_RATE } from "@/domain/settings/keys";
import { addHistorizedValue, cancelHistorizedValue } from "@/domain/settings/registry";
import { seedCodeItem } from "@/repositories/code-tables";
import { upsertSimpleValue } from "@/repositories/settings";
import { markVoided } from "@/repositories/files";
import { ForbiddenError } from "@/domain/permissions/can";
import { DATE_FORMAT_ERROR } from "@/domain/expenses/draft-fields";
import { seoulToday } from "@/lib/dates";
import { loadHolidayLookup } from "@/domain/holidays/calendar";
import { isBusinessDay } from "@/domain/holidays/business-day";
import { cancelExpensePaymentAction, completeExpensePaymentAction, previewPayableAction, saveScheduledPayDateAction } from "@/app/(app)/expenses/[id]/actions";
import { attachEvidence, ensureDetail, setupExpenseProject, submitReadyDraft, type ExpenseFixture } from "./fixtures/expenses";
import { createIntakeManager, insertLinkFixture, insertRecordFixture } from "./fixtures/evidence";
import { approvedExpenseWithEvidence, approvedExpenseWithoutEvidence, approveMgmtStepIfHeld, makePaymentManager, setEvidenceRequired, type ApprovedExpense } from "./fixtures/payments";
import { deferred, waitForLockWaiter } from "./lock-race";

// 06-04(EXP-09 · EVID-02 · EXP-06 · OPS-09) — 지급 섹션 S5: 이체액 · 차이 사유 · 미래 지급일 · 지급일 달력 검증(E-20) ·
// 증빙 · 짝 게이트 · 예정일 저장 · 지급 취소 · 동시성. 통과를 기대하는 케이스는 06-03처럼 증빙 0 · evidence.required = false 문서로 만든다
// (06-06이 「증빙 있음 · 확인 전」을 막는다 — O-2). 액션 경계 케이스는 05 revenue-entries 꼴(세션 · revalidatePath 대역 + 액션 직접 호출).

const session = vi.hoisted(() => ({ viewer: null as Viewer | null }));
vi.mock("@/lib/viewer", () => ({
  getSession: () => Promise.resolve(session.viewer ? { viewer: session.viewer, user: { id: session.viewer.id } } : null),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

// setup.ts가 매 테스트 전 TRUNCATE + 시드로 설정을 기본값(evidence.required = true)으로 되돌린다 — beforeAll이면 둘째 테스트부터 증빙 게이트에 막힌다.
beforeEach(async () => {
  await setEvidenceRequired(false);
});

// 06-03 지급 권한자 + 금액 · 값 정보 항목 노출(지급 총액 미리보기 DTO가 expense.amount로 투영된다 — 노출 없는 계급은 금액 칸이 빠진다).
async function makePayer(name?: string): Promise<Viewer> {
  const payer = await makePaymentManager(name);
  if (!payer.roleId) throw new Error("계급 없음");
  for (const infoItem of ["expense.value", "expense.amount"]) await upsertVisibility(SYSTEM_VIEWER, { roleId: payer.roleId, infoItem, visible: true });
  return payer;
}

function addDays(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

// 07-06(D-714): 수동 지정은 영업일만 — 그 날 이후 첫 영업일(오늘에서 셈한 날이 주말 · 공휴일이어도 시험이 날짜에 따라 깨지지 않게).
async function businessDayFrom(date: string): Promise<string> {
  const year = Number(date.slice(0, 4));
  const lookup = await loadHolidayLookup([year, year + 1]);
  let day = date;
  while (!isBusinessDay(day, lookup)) day = addDays(day, 1);
  return day;
}

async function snapshot(expenseId: string) {
  const [row] = await db
    .select({ version: expenses.version, supplyAmountKrw: expenses.supplyAmountKrw, scheduledPaymentDate: expenses.scheduledPaymentDate })
    .from(expenses)
    .where(eq(expenses.id, expenseId));
  if (!row) throw new Error("지출결의 없음");
  const payments = await db.select().from(expensePayments).where(eq(expensePayments.expenseId, expenseId));
  const [logs] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(actionLog)
    .where(eq(actionLog.entityId, expenseId));
  return { ...row, payments, logCount: logs?.count ?? 0 };
}

async function payableNow(payer: Viewer, doc: ApprovedExpense, payDate = seoulToday()): Promise<number> {
  const preview = await previewPayable(payer, { expenseId: doc.expenseId, payDate });
  if (preview.payableKrw === undefined || preview.payableKrw === null) throw new Error("지급 총액을 셈할 수 없는 문서");
  return preview.payableKrw;
}

describe("지급 완료 — 이체액 · 차이 사유 · 미래 지급일 (06-04 Task 1)", () => {
  it("지급일 달력 검증 — 달력에 없는 날짜는 05 DATE_FORMAT_ERROR 입력 오류로 DB까지 가지 않고, 미래 지급일은 지급일 칸 오류로 거절된다(E-20 · 06.5 D-6518)", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    session.viewer = payer;
    const before = await snapshot(doc.expenseId);

    for (const payDate of ["2026-02-30", "0000-01-01", "2026-9-7"]) {
      const paid = await completeExpensePaymentAction({ expenseId: doc.expenseId, payDate, expectedPayableKrw: 1, version: doc.version, transferKrw: 1 });
      expect(JSON.stringify(paid?.validationErrors), payDate).toContain(DATE_FORMAT_ERROR);
      expect(paid?.serverError, payDate).toBeUndefined();
      const preview = await previewPayableAction({ expenseId: doc.expenseId, payDate });
      expect(JSON.stringify(preview?.validationErrors), payDate).toContain(DATE_FORMAT_ERROR);
      expect(preview?.serverError, payDate).toBeUndefined();
    }

    const after = await snapshot(doc.expenseId);
    expect(after.payments).toHaveLength(0);
    expect([after.version, after.logCount]).toEqual([before.version, before.logCount]);

    // 06.5 D-6518: 미래 지급일은 지급 완료 · 미리보기 모두 지급일 칸 오류(UI-SPEC V13 문구) — 지급 기록 · version · 로그 그대로.
    const future = addDays(seoulToday(), 10);
    const preview = await previewPayableAction({ expenseId: doc.expenseId, payDate: future });
    expect(preview?.validationErrors?.payDate?._errors).toEqual([FUTURE_PAY_DATE]);
    expect(preview?.serverError).toBeUndefined();
    expect(preview?.data).toBeUndefined();
    const paid = await completeExpensePaymentAction({ expenseId: doc.expenseId, payDate: future, expectedPayableKrw: 1, version: doc.version, transferKrw: 1 });
    expect(paid?.validationErrors?.payDate?._errors).toEqual([FUTURE_PAY_DATE]);
    expect(paid?.serverError).toBeUndefined();
    const refused = await snapshot(doc.expenseId);
    expect(refused.payments).toHaveLength(0);
    expect([refused.version, refused.logCount]).toEqual([before.version, before.logCount]);
  });

  // 06.5 D-6518 · UI-SPEC V13 「대상」: 지급 예정일은 막지 않는다 — 예정일 힌트(payDate = scheduledPayDate = 미래, payment-section ScheduleField 꼴)와
  // 예정일만 미래인 미리보기는 그대로 지급 총액을 돌려준다.
  it("예정일 힌트 미리보기(지급일 = 예정일 = 40일 뒤) · 예정일만 40일 뒤인 미리보기는 막히지 않는다(D-6518 대상 아님)", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    session.viewer = payer;
    const today = seoulToday();
    const later = addDays(today, 40);

    const hint = await previewPayableAction({ expenseId: doc.expenseId, payDate: later, scheduledPayDate: later });
    expect(hint?.validationErrors).toBeUndefined();
    expect(hint?.data?.payDate).toBe(later);
    expect(hint?.data?.payableKrw).toEqual(expect.any(Number));
    const scheduledOnly = await previewPayableAction({ expenseId: doc.expenseId, payDate: today, scheduledPayDate: later });
    expect(scheduledOnly?.validationErrors).toBeUndefined();
    expect(scheduledOnly?.data?.payDate).toBe(today);
  });

  it("이체액 ≠ 지급 총액 · 사유 없음 → `차이 사유 없음 · 사유 적기`로 거부되고 지급 기록이 없다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    session.viewer = payer;
    const payable = await payableNow(payer, doc);

    const result = await completeExpensePaymentAction({ expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version, transferKrw: payable - 3_300 });
    expect(result?.serverError).toBe("차이 사유 없음 · 사유 적기");
    expect((await snapshot(doc.expenseId)).payments).toHaveLength(0);
  });

  it("이체액이 달라도 사유와 함께 과거 지급일로 저장되고 · 차이 = 이체액 − 지급 총액 · 비용 기준 값(공급가액)은 그대로다(D-605 · 06.5 D-6518)", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    session.viewer = payer;
    const past = addDays(seoulToday(), -10);
    const payable = await payableNow(payer, doc, past);
    const before = await snapshot(doc.expenseId);

    const result = await completeExpensePaymentAction({
      expenseId: doc.expenseId,
      payDate: past,
      expectedPayableKrw: payable,
      version: doc.version,
      transferKrw: payable - 3_300,
      diffReason: "이체 수수료 차감",
    });
    expect(result?.serverError).toBeUndefined();
    expect(result?.data?.version).toBe(doc.version + 1);

    const after = await snapshot(doc.expenseId);
    expect(after.payments).toHaveLength(1);
    const [payment] = after.payments;
    expect([payment?.payDate, payment?.transferKrw, payment?.payableKrw, payment?.diffKrw, payment?.diffReason]).toEqual([
      past,
      payable - 3_300,
      payable,
      -3_300,
      "이체 수수료 차감",
    ]);
    // 부가세 규칙(세금계산서) — 공급가 역산은 이체액에서(UA-619).
    expect(payment?.grossSupplyKrw).not.toBeNull();
    expect([after.supplyAmountKrw]).toEqual([before.supplyAmountKrw]);
  });

  it("차이 0이면 사유 없이 저장되고 diff_reason은 null이다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const payable = await payableNow(payer, doc);

    await completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version, transferKrw: payable });
    const [payment] = await db
      .select({ diffKrw: expensePayments.diffKrw, diffReason: expensePayments.diffReason })
      .from(expensePayments)
      .where(and(eq(expensePayments.expenseId, doc.expenseId), isNull(expensePayments.cancelledAt)));
    expect(payment).toEqual({ diffKrw: 0, diffReason: null });
  });

  it("previewPayable은 지급 총액 · 차이만 돌려주고 행동 로그 · 문서 version을 바꾸지 않는다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const before = await snapshot(doc.expenseId);
    const payable = await payableNow(payer, doc);

    const preview = await previewPayable(payer, { expenseId: doc.expenseId, payDate: seoulToday(), transferKrw: payable + 1_200 });
    expect([preview.payableKrw, preview.diffKrw]).toEqual([payable, 1_200]);
    const after = await snapshot(doc.expenseId);
    expect([after.version, after.logCount, after.payments.length]).toEqual([before.version, before.logCount, 0]);
  });
});

// 06.5 D-6518(UI-SPEC V13): 실제 지급일은 오늘(KST)까지 — 판정은 KST 날짜 글자(seoulToday(now))라 UTC 자정에 잘리지 않는다.
describe("지급일 오늘까지 (06.5 D-6518)", () => {
  // KST 2026-10-13 23:59 = UTC 14:59 · KST 2026-10-14 00:00 = UTC 2026-10-13 15:00(UTC 날짜는 아직 10-13).
  const kstLateNight = new Date("2026-10-13T14:59:00Z");
  const kstMidnight = new Date("2026-10-13T15:00:00Z");

  async function payOn(payer: Viewer, doc: ApprovedExpense, payDate: string, now: Date) {
    const preview = await previewPayable(payer, { expenseId: doc.expenseId, payDate }, { now });
    if (preview.payableKrw === undefined || preview.payableKrw === null) throw new Error("지급 총액을 셈할 수 없는 문서");
    return completeExpensePayment(payer, { expenseId: doc.expenseId, payDate, expectedPayableKrw: preview.payableKrw, version: doc.version }, { now });
  }

  it("KST 10-13 23:59에 지급일 10-14 → FuturePayDateError · 지급 기록 0 · 문서 version · 로그 그대로", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const before = await snapshot(doc.expenseId);

    const error = await completeExpensePayment(payer, { expenseId: doc.expenseId, payDate: "2026-10-14", expectedPayableKrw: 1, version: doc.version }, { now: kstLateNight }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(FuturePayDateError);
    expect((error as Error).message).toBe(FUTURE_PAY_DATE);
    await expect(previewPayable(payer, { expenseId: doc.expenseId, payDate: "2026-10-14" }, { now: kstLateNight })).rejects.toBeInstanceOf(FuturePayDateError);
    const after = await snapshot(doc.expenseId);
    expect(after.payments).toHaveLength(0);
    expect([after.version, after.logCount]).toEqual([before.version, before.logCount]);
  });

  it("KST 10-13 23:59에 지급일 = 오늘(10-13) → 지급된다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payOn(payer, doc, "2026-10-13", kstLateNight);
    expect(paid.payDate).toBe("2026-10-13");
    expect((await snapshot(doc.expenseId)).payments).toHaveLength(1);
  });

  it("KST 10-13 23:59에 과거 지급일(10-01) → 지급된다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payOn(payer, doc, "2026-10-01", kstLateNight);
    expect(paid.payDate).toBe("2026-10-01");
  });

  it("KST 자정 경계 — now = 2026-10-13T15:00:00Z(KST 10-14 00:00)에 지급일 10-14 → 지급된다(UTC 날짜로 자르면 미래로 오판)", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payOn(payer, doc, "2026-10-14", kstMidnight);
    expect(paid.payDate).toBe("2026-10-14");
    expect((await snapshot(doc.expenseId)).payments).toHaveLength(1);
  });
});

// 06-04 검토 P3-2 ① — 기준일이 지급 예정일이면 미리보기는 행의 옛 예정일이 아니라 화면이 보낸 예정일로 셈한다(예정일 칸 힌트 `지급 총액 {전} → {후}`).
it("기준일이 지급 예정일인 규칙 — previewPayableAction에 예정일을 실으면 그 날짜의 세율로 지급 총액을 셈한다", async () => {
  const payer = await makePayer();
  const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
  const today = seoulToday();
  // 부가세 가산 · 기준일 = 지급 예정일인 테스트 증빙 종류(코드표 필드가 설정보다 먼저 — expense-tax-snapshot 전례). 이 문서 행만 그 종류로 바꾼다.
  await seedCodeItem(SYSTEM_VIEWER, {
    tableKey: "evidence_type",
    value: "test_vat_scheduled",
    label: "예정 부가세",
    sortOrder: 99,
    taxRule: { ruleKind: "vat_surcharge", roundingUnit: 1, roundingMethod: "round", minWithholdingAmount: 0, basisDate: "scheduled_payment_date" },
  });
  await db.update(expenses).set({ evidenceType: "test_vat_scheduled" }).where(eq(expenses.id, doc.expenseId));
  await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: addDays(today, 30), value: 0.12 });
  session.viewer = payer;
  const before = await previewPayableAction({ expenseId: doc.expenseId, payDate: today, scheduledPayDate: today });
  const after = await previewPayableAction({ expenseId: doc.expenseId, payDate: today, scheduledPayDate: addDays(today, 40) });
  expect(before?.data?.payableKrw).toEqual(expect.any(Number));
  expect(after?.data?.payableKrw).toEqual(expect.any(Number));
  expect(after?.data?.payableKrw).toBeGreaterThan(before?.data?.payableKrw ?? Number.POSITIVE_INFINITY);
});

describe("지급 예정일 저장 (06-04 Task 2 · SP-3 ②)", () => {
  it("예정일만 갱신 · 미래 날짜 허용 · 문서 version + 1 · payment_schedule_change(전후 날짜 — 07-06)", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const before = await snapshot(doc.expenseId);
    const future = await businessDayFrom(addDays(seoulToday(), 40));

    const result = await saveScheduledPayDate(payer, { expenseId: doc.expenseId, scheduledPayDate: future, version: doc.version });
    expect(result.version).toBe(doc.version + 1);
    const after = await snapshot(doc.expenseId);
    expect([after.scheduledPaymentDate, after.version, after.payments.length]).toEqual([future, doc.version + 1, 0]);
    expect([after.supplyAmountKrw]).toEqual([before.supplyAmountKrw]);
    const logs = await db
      .select({ actionType: actionLog.actionType, actorId: actionLog.actorId, detail: actionLog.detail })
      .from(actionLog)
      .where(and(eq(actionLog.entityId, doc.expenseId), eq(actionLog.actionType, "payment_schedule_change")));
    expect(logs.at(-1)).toMatchObject({ actorId: payer.id, detail: { changes: { scheduledPaymentDate: [before.scheduledPaymentDate, future] } } });
  });

  it("version이 어긋나면 `다른 사람이 {HH:mm}에 바꿈 · 새로 고침`으로 거부되고 예정일은 그대로다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const before = await snapshot(doc.expenseId);

    const error = await saveScheduledPayDate(payer, { expenseId: doc.expenseId, scheduledPayDate: addDays(seoulToday(), 5), version: doc.version - 1 }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(PaymentConflictError);
    expect((error as Error).message).toMatch(/^다른 사람이 \d{2}:\d{2}에 바꿈 · 새로 고침$/);
    const after = await snapshot(doc.expenseId);
    expect([after.scheduledPaymentDate, after.version, after.logCount]).toEqual([before.scheduledPaymentDate, before.version, before.logCount]);
  });

  it("지급 권한(expenses.payments write)이 없으면 ForbiddenError(D-601)", async () => {
    const fx = await setupExpenseProject();
    const doc = await approvedExpenseWithoutEvidence(fx);
    for (const viewer of [fx.pm, fx.ceo]) {
      await expect(saveScheduledPayDate(viewer, { expenseId: doc.expenseId, scheduledPayDate: seoulToday(), version: doc.version })).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("예정일 달력 검증 — 달력에 없는 날짜는 05 DATE_FORMAT_ERROR 입력 오류로 DB까지 가지 않고, 미래 날짜는 액션으로 저장된다(E-20 · Q6)", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    session.viewer = payer;
    const before = await snapshot(doc.expenseId);

    for (const scheduledPayDate of ["2026-02-30", "0000-01-01", "2026-9-7"]) {
      const saved = await saveScheduledPayDateAction({ expenseId: doc.expenseId, scheduledPayDate, version: doc.version });
      expect(JSON.stringify(saved?.validationErrors), scheduledPayDate).toContain(DATE_FORMAT_ERROR);
      expect(saved?.serverError, scheduledPayDate).toBeUndefined();
    }
    const unchanged = await snapshot(doc.expenseId);
    expect([unchanged.scheduledPaymentDate, unchanged.version, unchanged.logCount]).toEqual([before.scheduledPaymentDate, before.version, before.logCount]);

    const future = await businessDayFrom(addDays(seoulToday(), 400));
    const saved = await saveScheduledPayDateAction({ expenseId: doc.expenseId, scheduledPayDate: future, version: doc.version });
    expect(saved?.data).toEqual({ version: doc.version + 1 });
    expect((await snapshot(doc.expenseId)).scheduledPaymentDate).toBe(future);
  });

  it("지급된 문서의 예정일은 저장하지 않는다 — `이미 지급 완료 · 새로 고침`", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const payable = await payableNow(payer, doc);
    const paid = await completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version });
    await expect(saveScheduledPayDate(payer, { expenseId: doc.expenseId, scheduledPayDate: seoulToday(), version: paid.version })).rejects.toThrow("이미 지급 완료 · 새로 고침");
  });
});

// ── Task 3 — 지급 취소 · 동시성 · 권한 · 완료 프로젝트 · 게이트 · 잠금 뒤 재판정 ──────────────────────────

async function payNow(payer: Viewer, doc: ApprovedExpense) {
  return completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: await payableNow(payer, doc), version: doc.version });
}

async function livePayments(expenseId: string) {
  return db
    .select()
    .from(expensePayments)
    .where(and(eq(expensePayments.expenseId, expenseId), isNull(expensePayments.cancelledAt)));
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("지급 취소 (06-04 Task 3 · D-606)", () => {
  it("사유가 비거나 공백이면 `사유 없음 · 사유 적기`로 거부되고 지급 기록 · version은 그대로다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payNow(payer, doc);
    for (const reason of ["", "   "]) {
      await expect(cancelExpensePayment(payer, { expenseId: doc.expenseId, reason, version: paid.version })).rejects.toThrow("사유 없음 · 사유 적기");
    }
    const after = await snapshot(doc.expenseId);
    expect([after.version, after.payments.length, after.payments[0]?.cancelledAt ?? null]).toEqual([paid.version, 1, null]);
  });

  it("사유와 함께 취소하면 취소 표시만(행 삭제 없음) · 문서 version + 1 · payment_cancel 한 줄 · 문서가 지급 전(1차 `지급 완료`)으로 돌아간다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payNow(payer, doc);

    const result = await cancelExpensePayment(payer, { expenseId: doc.expenseId, reason: "  계좌 오입력  ", version: paid.version });
    expect(result.version).toBe(paid.version + 1);
    const after = await snapshot(doc.expenseId);
    expect(after.version).toBe(paid.version + 1);
    expect(after.payments).toHaveLength(1);
    expect(after.payments[0]).toMatchObject({ id: paid.paymentId, cancelledBy: payer.id, cancelReason: "계좌 오입력" });
    expect(after.payments[0]?.cancelledAt).toBeInstanceOf(Date);
    const logs = await db
      .select({ actorId: actionLog.actorId, detail: actionLog.detail })
      .from(actionLog)
      .where(and(eq(actionLog.entityId, doc.expenseId), eq(actionLog.actionType, "payment_cancel")));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      actorId: payer.id,
      detail: { paymentId: paid.paymentId, reason: "계좌 오입력", payDate: paid.payDate, transferKrw: after.payments[0]?.transferKrw },
    });
    const view = await getPaymentView(payer, doc.expenseId);
    expect(view?.row).toMatchObject({ row: "P4", primary: "pay" });
  });

  it("지급 기록이 없으면 `이미 지급 취소됨 · 새로 고침`", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payNow(payer, doc);
    const cancelled = await cancelExpensePayment(payer, { expenseId: doc.expenseId, reason: "중복", version: paid.version });
    await expect(cancelExpensePayment(payer, { expenseId: doc.expenseId, reason: "중복", version: cancelled.version })).rejects.toThrow("이미 지급 취소됨 · 새로 고침");
  });

  it("version이 어긋나면 `다른 사람이 {HH:mm}에 바꿈 · 새로 고침`으로 거부되고 지급 기록은 살아 있다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payNow(payer, doc);
    const error = await caught(cancelExpensePayment(payer, { expenseId: doc.expenseId, reason: "중복", version: paid.version - 1 }));
    expect(error).toBeInstanceOf(PaymentConflictError);
    expect((error as Error).message).toMatch(/^다른 사람이 \d{2}:\d{2}에 바꿈 · 새로 고침$/);
    expect(await livePayments(doc.expenseId)).toHaveLength(1);
  });

  it("행동 로그 선택 종류를 전부 꺼도 지급 취소 로그는 남는다(끌 수 없는 종류)", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payNow(payer, doc);
    await upsertSimpleValue(SYSTEM_VIEWER, ACTION_LOG_OPTIONAL_TYPES.key, [], null);
    await cancelExpensePayment(payer, { expenseId: doc.expenseId, reason: "중복 지급", version: paid.version });
    const logs = await db
      .select({ seq: actionLog.seq })
      .from(actionLog)
      .where(and(eq(actionLog.entityId, doc.expenseId), eq(actionLog.actionType, "payment_cancel")));
    expect(logs).toHaveLength(1);
  });

  it("취소 뒤 다시 지급 완료하면 새 살아 있는 기록 하나(부분 유니크가 취소 행을 세지 않는다)", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payNow(payer, doc);
    const cancelled = await cancelExpensePayment(payer, { expenseId: doc.expenseId, reason: "금액 오류", version: paid.version });
    const again = await completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: await payableNow(payer, doc), version: cancelled.version });
    const live = await livePayments(doc.expenseId);
    expect(live.map((row) => row.id)).toEqual([again.paymentId]);
    const all = await db.select({ id: expensePayments.id }).from(expensePayments).where(eq(expensePayments.expenseId, doc.expenseId));
    expect(all).toHaveLength(2);
  });

  it("완료(completed) 프로젝트의 문서도 지급 완료 · 지급 취소가 된다(U-4)", async () => {
    const payer = await makePayer();
    const fx = await setupExpenseProject();
    const doc = await approvedExpenseWithoutEvidence(fx);
    // 테스트 준비 전용 — 프로젝트를 완료 상태로(프로덕션 경로 아님).
    await db.update(projects).set({ status: "completed" }).where(eq(projects.id, fx.projectId));
    const paid = await payNow(payer, doc);
    const cancelled = await cancelExpensePayment(payer, { expenseId: doc.expenseId, reason: "정산 뒤 정정", version: paid.version });
    expect(cancelled.version).toBe(paid.version + 1);
    expect(await livePayments(doc.expenseId)).toHaveLength(0);
  });

  it("액션 — 사유 · version만 받고 취소한다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const paid = await payNow(payer, doc);
    session.viewer = payer;
    const result = await cancelExpensePaymentAction({ expenseId: doc.expenseId, reason: "계좌 오입력", version: paid.version });
    expect(result?.data).toEqual({ version: paid.version + 1 });
  });
});

describe("지급 동시성 · 권한 · 조작 (06-04 Task 3)", () => {
  it("동시 두 지급 완료 — 장벽: A가 문서 행 잠금을 쥔 동안 B가 기다리고, A가 끝나면 B는 `이미 지급됨 · {사람} · {HH:mm} · 새로 고침`(조사 없는 명사형 — 사용자 결정 2026-10-06 18:30:31 KST)", async () => {
    const payer = await makePayer("이과장");
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const expectedPayableKrw = await payableNow(payer, doc);
    const locked = deferred();
    const release = deferred();

    const a = completeExpensePayment(
      payer,
      { expenseId: doc.expenseId, expectedPayableKrw, version: doc.version },
      {
        afterLock: async () => {
          locked.resolve();
          await release.promise;
        },
      },
    );
    await locked.promise;
    const b = caught(completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw, version: doc.version }));
    try {
      await waitForLockWaiter(pool);
    } finally {
      release.resolve();
    }
    await a;
    const error = await b;
    expect(error).toBeInstanceOf(PaymentAlreadyDoneError);
    expect((error as Error).message).toMatch(/^이미 지급됨 · 이과장 · \d{2}:\d{2} · 새로 고침$/);
    expect(await livePayments(doc.expenseId)).toHaveLength(1);
  }, 20_000);

  it("지급 권한 없는 계정 · 대표 계정은 지급 완료 · 지급 취소 · 예정일 저장 · 미리보기가 모두 ForbiddenError(D-601 · 06-03 검토 P3-1)", async () => {
    const fx = await setupExpenseProject();
    const doc = await approvedExpenseWithoutEvidence(fx);
    for (const viewer of [fx.pm, fx.ceo]) {
      const today = seoulToday();
      await expect(completeExpensePayment(viewer, { expenseId: doc.expenseId, expectedPayableKrw: 1, version: doc.version })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(cancelExpensePayment(viewer, { expenseId: doc.expenseId, reason: "취소", version: doc.version })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(saveScheduledPayDate(viewer, { expenseId: doc.expenseId, scheduledPayDate: today, version: doc.version })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(previewPayable(viewer, { expenseId: doc.expenseId, payDate: today })).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect((await snapshot(doc.expenseId)).payments).toHaveLength(0);
  });

  it("조작된 페이로드 — 액션 입력에 지급 총액 · 역산 값을 실어도 저장 행은 서버 재계산값이다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const payable = await payableNow(payer, doc);
    session.viewer = payer;
    const tampered = { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version, transferKrw: payable, payableKrw: 1, grossSupplyKrw: 1, diffKrw: 0 };
    const result = await completeExpensePaymentAction(tampered);
    expect(result?.serverError).toBeUndefined();
    const [row] = await livePayments(doc.expenseId);
    const pre = await loadPaymentInputs(payer, { expenseId: doc.expenseId });
    if (!pre.amount || !pre.tax) throw new Error("지급 총액을 셈할 수 없는 문서");
    const server = await decidePayable({ amount: pre.amount, taxRule: pre.tax.taxRule, applyOpts: pre.tax.dates.applyOpts, recipientCount: pre.tax.recipientCount }, pre.tax.rates);
    expect(server.payableKrw).toBe(payable);
    expect([row?.payableKrw, row?.grossSupplyKrw]).toEqual([server.payableKrw, server.grossSupplyKrw]);
  });

  // 06-04 검토 P3-4 — 액션 zod를 거치지 않는 호출(06-15 일괄 · 06-17)도 DB 오류(500) 대신 화면 문구로 거부된다.
  it("도메인이 이체액(안전한 양의 정수)을 스스로 검증한다 — 소수 · 0 이하 · 숫자 아님은 이체액 칸 문구로 거부 · 지급 기록 0", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const expectedPayableKrw = await payableNow(payer, doc);
    const cases: [number, string][] = [
      [1.5, TRANSFER_FRACTION],
      [0, TRANSFER_NOT_POSITIVE],
      [-3_300, TRANSFER_NOT_POSITIVE],
      [Number.NaN, TRANSFER_NOT_NUMBER],
      [Number.MAX_SAFE_INTEGER + 2, TRANSFER_NOT_NUMBER],
    ];
    for (const [transferKrw, message] of cases) {
      const error = await caught(completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw, version: doc.version, transferKrw, diffReason: "수수료" }));
      expect(error, String(transferKrw)).toBeInstanceOf(UserFacingError);
      expect((error as Error).message, String(transferKrw)).toBe(message);
    }
    expect(await livePayments(doc.expenseId)).toHaveLength(0);
  });

  it("지급 취소 · 예정일 저장은 UUID 모양이 아닌 문서 id를 PaymentNotFoundError로 거부한다(DB uuid 캐스트 오류 아님)", async () => {
    const payer = await makePayer();
    await expect(cancelExpensePayment(payer, { expenseId: "not-a-uuid", reason: "중복", version: 1 })).rejects.toBeInstanceOf(PaymentNotFoundError);
    await expect(saveScheduledPayDate(payer, { expenseId: "not-a-uuid", scheduledPayDate: seoulToday(), version: 1 })).rejects.toBeInstanceOf(PaymentNotFoundError);
  });

  it("expectedPayableKrw가 서버 재계산값과 다르면 PayableChangedError · 지급 기록 0", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const payable = await payableNow(payer, doc);
    const error = await caught(completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: payable + 1, version: doc.version }));
    expect(error).toBeInstanceOf(PayableChangedError);
    expect((error as PayableChangedError).payableKrw).toBe(payable);
    expect(await livePayments(doc.expenseId)).toHaveLength(0);
  });

  it("지급 총액(expense.amount)을 못 보는 지급 권한자는 화면 1차와 같이 서버에서도 AMOUNT_HIDDEN으로 거부 · 지급 기록 0(PR #180 Codex P1)", async () => {
    const payer = await makePayer();
    const blind = await makePaymentManager("가림");
    if (!blind.roleId) throw new Error("계급 없음");
    await upsertVisibility(SYSTEM_VIEWER, { roleId: blind.roleId, infoItem: "expense.value", visible: true });
    await upsertVisibility(SYSTEM_VIEWER, { roleId: blind.roleId, infoItem: "expense.amount", visible: false });
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const payable = await payableNow(payer, doc);
    const error = await caught(completeExpensePayment(blind, { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version }));
    expect(error).toBeInstanceOf(UserFacingError);
    expect((error as Error).message).toBe(AMOUNT_HIDDEN);
    expect(await livePayments(doc.expenseId)).toHaveLength(0);
  });

  it("결재 통과 전 문서는 `결재 통과 전 · …`으로 거부 · 지급 기록 0", async () => {
    const payer = await makePayer();
    const fx = await setupExpenseProject();
    const created = await createExpenseFromLines(fx.pm, { lineIds: [fx.lines.withVendor] });
    const expenseId = created.created[0]?.expenseId;
    if (!expenseId) throw new Error("지출결의 없음");
    await submitReadyDraft(fx.pm, expenseId);
    const [row] = await db.select({ version: expenses.version }).from(expenses).where(eq(expenses.id, expenseId));
    const error = await caught(completeExpensePayment(payer, { expenseId, expectedPayableKrw: 1, version: row?.version ?? 0 }));
    expect(error).toBeInstanceOf(GateBlockedError);
    expect((error as Error).message).toMatch(/^결재 통과 전 · /);
    expect(await livePayments(expenseId)).toHaveLength(0);
  });
});

describe("증빙 · 짝 게이트 (06-04 Task 2 · 3)", () => {
  it("증빙 필수 on이면 증빙 0 문서는 `증빙 없음 · 기안자 박서연`으로 막히고, off면 같은 문서가 지급된다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const payable = await payableNow(payer, doc);
    await setEvidenceRequired(true);
    const error = await caught(completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version }));
    expect(error).toBeInstanceOf(GateBlockedError);
    expect((error as Error).message).toBe("증빙 없음 · 기안자 박서연");
    expect(await livePayments(doc.expenseId)).toHaveLength(0);
    await setEvidenceRequired(false);
    await completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version });
    expect(await livePayments(doc.expenseId)).toHaveLength(1);
  });

  it("증빙 필수 on · 무효 파일만 남은 문서 → `증빙 없음 · 기안자 박서연`(무효 파일은 세지 않는다)", async () => {
    const payer = await makePayer();
    const fx = await setupExpenseProject();
    const doc = await approvedExpenseWithEvidence(fx);
    const alive = await db
      .select({ id: files.id })
      .from(files)
      .where(and(eq(files.ownerKind, EXPENSE_DOCUMENT_KIND), eq(files.ownerId, doc.expenseId), isNull(files.voidedAt)));
    expect(alive.length).toBeGreaterThan(0);
    for (const file of alive) await markVoided(payer, { id: file.id, voidedBy: payer.id, reason: "다른 건 영수증" }, db);
    await setEvidenceRequired(true);
    const error = await caught(completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: 1, version: doc.version }));
    expect((error as Error).message).toBe("증빙 없음 · 기안자 박서연");
    expect(await livePayments(doc.expenseId)).toHaveLength(0);
  });

  // 07.1-03 D-7101 · U-2 — 완료 프로젝트의 승인 문서는 기안자가 증빙을 더 붙일 수 없다 → 이유가 경영관리를 가리킨다(막힘 규칙은 그대로).
  it("증빙 필수 on · 완료(completed) 프로젝트의 증빙 0 문서 → 지급 완료 · 지급 행 막힘 이유 `증빙 없음 · 경영관리 등록`", async () => {
    const payer = await makePayer();
    const fx = await setupExpenseProject();
    const doc = await approvedExpenseWithoutEvidence(fx);
    const payable = await payableNow(payer, doc);
    await setEvidenceRequired(true);
    // 테스트 준비 전용 — 프로젝트를 완료 상태로(프로덕션 경로 아님).
    await db.update(projects).set({ status: "completed" }).where(eq(projects.id, fx.projectId));
    const error = await caught(completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version }));
    expect(error).toBeInstanceOf(GateBlockedError);
    expect((error as Error).message).toBe("증빙 없음 · 경영관리 등록");
    expect((await getPaymentView(payer, doc.expenseId))?.row).toMatchObject({ row: "P3", primary: "pay", blockReason: "증빙 없음 · 경영관리 등록" });
    expect(await livePayments(doc.expenseId)).toHaveLength(0);
  });

  // P3 notes-B — 지급 완료 tx의 이유 글자는 잠근 프로젝트 행 값이다: 사전 조회 뒤 · 잠금 전에 완료로 바뀌어도 경영관리 갈래.
  it(
    "잠금 대기 중 프로젝트가 완료로 바뀌면 지급 완료 거부 이유가 잠근 행 값 `증빙 없음 · 경영관리 등록`",
    async () => {
      const payer = await makePayer();
      const fx = await setupExpenseProject();
      const doc = await approvedExpenseWithoutEvidence(fx);
      const expectedPayableKrw = await payableNow(payer, doc);
      await setEvidenceRequired(true);

      const lockClient = new Client({ connectionString: process.env.DATABASE_URL });
      await lockClient.connect();
      let txOpen = false;
      let call: Promise<unknown> | undefined;
      try {
        await lockClient.query("BEGIN");
        txOpen = true;
        const { rows: pidRows } = await lockClient.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
        const lockPid = pidRows[0]?.pid;
        await lockClient.query("SELECT id FROM projects WHERE id = $1 FOR UPDATE", [fx.projectId]);
        call = caught(completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw, version: doc.version }));

        let blocked = false;
        for (let attempt = 0; attempt < 40 && !blocked; attempt += 1) {
          const { rows } = await lockClient.query<{ count: number }>(
            "SELECT count(*)::int AS count FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
            [lockPid],
          );
          blocked = (rows[0]?.count ?? 0) > 0;
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 100));
        }
        expect(blocked, "지급 완료가 프로젝트 행 잠금에서 막히지 않았다").toBe(true);

        await lockClient.query("UPDATE projects SET status = 'completed' WHERE id = $1", [fx.projectId]);
        await lockClient.query("COMMIT");
        txOpen = false;

        const error = await call;
        expect(error).toBeInstanceOf(GateBlockedError);
        expect((error as Error).message).toBe("증빙 없음 · 경영관리 등록");
        expect(await livePayments(doc.expenseId)).toHaveLength(0);
      } finally {
        if (txOpen) await lockClient.query("ROLLBACK").catch(() => {});
        await lockClient.end();
        if (call) await call;
      }
    },
    30_000,
  );

  it("짝 목록이 있고 문서의 (지급 방식, 증빙 종류)가 목록 밖이면 짝 이유로 거부 · 지급 기록 0, 목록이 비면 통과", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const [row] = await db.select({ method: expenses.paymentMethod, evidenceType: expenses.evidenceType }).from(expenses).where(eq(expenses.id, doc.expenseId));
    if (!row?.method || !row.evidenceType) throw new Error("문서에 지급 방식 · 증빙 종류가 없다");
    const payable = await payableNow(payer, doc);
    await upsertSimpleValue(SYSTEM_VIEWER, PAYMENT_METHOD_EVIDENCE_PAIRS.key, [{ method: row.method, evidence: `not-${row.evidenceType}` }], null);
    const error = await caught(completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version }));
    expect(error).toBeInstanceOf(GateBlockedError);
    expect((error as Error).message).toMatch(/ 짝 아님 · 짝 설정은 관리자$/);
    expect(await livePayments(doc.expenseId)).toHaveLength(0);
    await upsertSimpleValue(SYSTEM_VIEWER, PAYMENT_METHOD_EVIDENCE_PAIRS.key, [], null);
    await completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version });
    expect(await livePayments(doc.expenseId)).toHaveLength(1);
  });

  // 06-04 검토 P3-1 — 증빙 게이트의 prepaid는 잠근 지출결의 행의 expenses.prepaid(index.ts judgeLockedPayment). false 고정 · 다른 값으로 바꾸면 빨갛다.
  it("증빙 필수 on · 증빙 0이어도 선결제(expenses.prepaid) 문서는 지급된다 — 증빙 게이트가 잠근 행의 prepaid를 읽는다", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const payable = await payableNow(payer, doc);
    // 테스트 준비 전용 — 이 문서 행만 선결제로 바꾼다(version은 그대로라 화면이 본 문서와 같다).
    await db.update(expenses).set({ prepaid: true, prepaidReason: "현장 선결제" }).where(eq(expenses.id, doc.expenseId));
    await setEvidenceRequired(true);
    await completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: payable, version: doc.version });
    expect(await livePayments(doc.expenseId)).toHaveLength(1);
  });

  it(
    "잠금 뒤 게이트 재판정 — 증빙 게이트가 기준 재판정보다 먼저: 잠금 대기 중 증빙이 무효되고 증빙일도 바뀌면 PayableChangedError가 아니라 `증빙 없음 · 기안자 박서연`",
    async () => {
      const payer = await makePayer();
      const fx = await setupExpenseProject();
      const doc = await approvedExpenseWithEvidence(fx);
      await setEvidenceRequired(true);
      const expectedPayableKrw = await payableNow(payer, doc);
      const [file] = await db
        .select({ id: files.id })
        .from(files)
        .where(and(eq(files.ownerKind, EXPENSE_DOCUMENT_KIND), eq(files.ownerId, doc.expenseId), isNull(files.voidedAt)));
      if (!file) throw new Error("증빙 파일 없음");

      const lockClient = new Client({ connectionString: process.env.DATABASE_URL });
      await lockClient.connect();
      let txOpen = false;
      let call: Promise<unknown> | undefined;
      try {
        await lockClient.query("BEGIN");
        txOpen = true;
        const { rows: pidRows } = await lockClient.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
        const lockPid = pidRows[0]?.pid;
        await lockClient.query("SELECT id FROM expenses WHERE id = $1 FOR UPDATE", [doc.expenseId]);
        call = caught(completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw, version: doc.version }));

        let blocked = false;
        for (let attempt = 0; attempt < 40 && !blocked; attempt += 1) {
          const { rows } = await lockClient.query<{ count: number }>(
            "SELECT count(*)::int AS count FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
            [lockPid],
          );
          blocked = (rows[0]?.count ?? 0) > 0;
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 100));
        }
        expect(blocked, "지급 완료가 문서 행 잠금에서 막히지 않았다").toBe(true);

        await lockClient.query("UPDATE files SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE id = $1", [file.id, payer.id, "다른 건 영수증"]);
        await lockClient.query("UPDATE expenses SET evidence_date = DATE '2020-01-02' WHERE id = $1", [doc.expenseId]);
        await lockClient.query("COMMIT");
        txOpen = false;

        const error = await call;
        expect(error).not.toBeInstanceOf(PayableChangedError);
        expect(error).toBeInstanceOf(GateBlockedError);
        expect((error as Error).message).toBe("증빙 없음 · 기안자 박서연");
        expect(await livePayments(doc.expenseId)).toHaveLength(0);
      } finally {
        if (txOpen) await lockClient.query("ROLLBACK").catch(() => {});
        await lockClient.end();
        if (call) await call;
      }
    },
    30_000,
  );
});

describe("문서 보임 범위(CSO-1) — 지급 · 증빙 확인 서버 경로", () => {
  async function teamPayer(teamName: string): Promise<Viewer> {
    const role = await insertRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `팀지급-${randomUUID().slice(0, 8)}`, workScope: "team" });
    await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses", action: "view", allowed: true });
    await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses.team", action: "view", allowed: true });
    await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses.payments", action: "write", allowed: true });
    for (const infoItem of ["expense.value", "expense.amount"]) await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: true });
    return makePerson("팀지급", role.id, teamName);
  }

  // 07.3-01: 지급 처리는 자금 키 — 경영관리본부 안 팀 범위 지급 권한자는 다른 팀 문서도 보고(D-7314),
  // 본부 밖(문서와 같은 기획1팀)이면 다섯 경로가 모두 막힌다(D-7301 — 거부는 팀 범위가 아니라 자금 게이트).
  it("본부 밖 지급 권한자 → 지급 완료 · 취소 · 예정일 · 미리보기 · 증빙 확인 모두 막히고 문서가 그대로다", async () => {
    const fx = await setupExpenseProject();
    const doc = await approvedExpenseWithEvidence(fx);
    const mgmtTeam = await teamPayer("경영관리팀");
    expect((await previewPayable(mgmtTeam, { expenseId: doc.expenseId, payDate: seoulToday() })).payDate).toBe(seoulToday());

    const outsider = await teamPayer("기획1팀");
    const before = await snapshot(doc.expenseId);
    const errors = [
      await caught(completeExpensePayment(outsider, { expenseId: doc.expenseId, expectedPayableKrw: 1, version: doc.version })),
      await caught(cancelExpensePayment(outsider, { expenseId: doc.expenseId, reason: "잘못 지급", version: doc.version })),
      await caught(saveScheduledPayDate(outsider, { expenseId: doc.expenseId, scheduledPayDate: addDays(seoulToday(), 3), version: doc.version })),
      await caught(previewPayable(outsider, { expenseId: doc.expenseId, payDate: seoulToday() })),
      await caught(confirmEvidence(outsider, { expenseId: doc.expenseId, version: doc.version, correctedSupplyAmount: 1_000 })),
    ];
    for (const error of errors) expect(error).toBeInstanceOf(ForbiddenError);
    // 거부 글자도 지급 키가 없는 사람과 같다(fund-scope-gate denial() — 자금 게이트 거부를 따로 드러내지 않는다).
    expect(errors.map((error) => (error as Error).message)).toEqual([
      "지급 처리 권한 없음",
      "지급 처리 권한 없음",
      "지급 처리 권한 없음",
      "지급 처리 권한 없음",
      "증빙 확인 권한 없음",
    ]);
    const after = await snapshot(doc.expenseId);
    expect(after).toEqual(before);
    expect(await db.select().from(expenseEvidenceReviews).where(eq(expenseEvidenceReviews.expenseId, doc.expenseId))).toHaveLength(0);
  }, 30_000);
});

// 06.5 D-6520(사용자 카드 10/13 23:44 KST): 지급 금액은 공급가 하나 — 미리보기 · 지급 완료 · S4 계산 한 줄이 공급가로 셈한다.
// 06.5 D-6511: 지급 처리 기록은 켜기 목록 저장 값과 무관하게 남는다.
describe("지급 금액 = 공급가 · 지급 처리 기록 못 끄기 (06.5-07 D-6520 · D-6511)", () => {
  async function supplyOf(expenseId: string): Promise<number> {
    const [row] = await db.select({ supplyAmountKrw: expenses.supplyAmountKrw }).from(expenses).where(eq(expenses.id, expenseId));
    if (row?.supplyAmountKrw === null || row?.supplyAmountKrw === undefined) throw new Error("공급가 없음");
    return row.supplyAmountKrw;
  }

  it("미리보기 · S4 계산 한 줄 · 지급 완료의 지급 공급가가 문서 공급가", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithEvidence(await setupExpenseProject());
    const supply = await supplyOf(doc.expenseId);
    const supplyPayable = await payableNow(payer, doc);
    expect(await payableNow(payer, doc)).toBe(supplyPayable);
    const view = await getPaymentView(payer, doc.expenseId);
    expect(view && "evidenceAmountKrw" in view).toBe(false);
    expect(view && "evidenceOverrun" in view).toBe(false);
    expect((view?.evidenceTaxLine ?? []).map((part) => part.text).join("")).toContain(formatKrw(supplyPayable));

    const confirmed = await confirmEvidence(payer, { expenseId: doc.expenseId, version: doc.version });
    await completeExpensePayment(payer, { expenseId: doc.expenseId, expectedPayableKrw: supplyPayable, version: confirmed.version });
    const [row] = await livePayments(doc.expenseId);
    expect([row?.grossSupplyKrw, row?.payableKrw]).toEqual([supply, supplyPayable]);
  });

  it("미리보기에 고친 공급가를 주면 그 공급가로 셈하고, 남은 실행가를 넘으면 확인과 같은 상한 오류 · 액션은 고침 칸 오류", async () => {
    const payer = await makePayer();
    const fx = await setupExpenseProject();
    const doc = await approvedExpenseWithEvidence(fx);
    await db.update(expenses).set({ supplyAmountKrw: 12_000_000 }).where(eq(expenses.id, doc.expenseId));
    await db.update(quoteLines).set({ executionAmountKrw: 12_250_000 }).where(eq(quoteLines.id, fx.lines.withVendor));
    const today = seoulToday();
    const pre = await loadPaymentInputs(payer, { expenseId: doc.expenseId, payDate: today });
    if (!pre.tax) throw new Error("세금 규칙 없음");
    const expected = await decidePayable(
      { amount: { source: "supply", amountKrw: 12_100_000 }, taxRule: pre.tax.taxRule, applyOpts: pre.tax.dates.applyOpts, recipientCount: pre.tax.recipientCount },
      pre.tax.rates,
    );
    const preview = await previewPayable(payer, { expenseId: doc.expenseId, payDate: today, correctedSupplyAmount: 12_100_000 });
    expect(preview.payableKrw).toBe(expected.payableKrw);
    expect((preview.evidenceTaxLine ?? []).map((part) => part.text).join("")).toContain(formatKrw(expected.payableKrw));
    expect("evidenceOverrun" in preview).toBe(false);

    const error = await caught(previewPayable(payer, { expenseId: doc.expenseId, payDate: today, correctedSupplyAmount: 12_400_000 }));
    expect(error).toBeInstanceOf(SupplyCorrectionCapError);
    expect((error as Error).message).toBe("남은 실행가 12,250,000 넘음 · 공급가액 고치기");
    session.viewer = payer;
    const viaAction = await previewPayableAction({ expenseId: doc.expenseId, payDate: today, correctedSupplyAmount: 12_400_000 });
    expect(viaAction?.validationErrors).toMatchObject({ correctedSupplyAmount: { _errors: ["남은 실행가 12,250,000 넘음 · 공급가액 고치기"] } });
  });

  it("켜기 목록 저장 값에서 payment_process를 뺀 상태로 지급 완료해도 지급 처리 기록 한 줄(D-6511)", async () => {
    const payer = await makePayer();
    const doc = await approvedExpenseWithoutEvidence(await setupExpenseProject());
    const withoutPayment = (ACTION_LOG_OPTIONAL_TYPES.default ?? []).filter((type) => type !== "payment_process");
    await upsertSimpleValue(SYSTEM_VIEWER, ACTION_LOG_OPTIONAL_TYPES.key, withoutPayment, null);
    await payNow(payer, doc);
    const logs = await db
      .select({ seq: actionLog.seq })
      .from(actionLog)
      .where(and(eq(actionLog.entityId, doc.expenseId), eq(actionLog.actionType, "payment_process")));
    expect(logs).toHaveLength(1);
  });
});

// 07.1-03 PA10(C-49 · W7 · E-P2-14) — 지급 화면 증빙 확인부(S4) 세금 줄이 원천징수 · 회사 대납 0이면 폼과 같은 사실 `… 0 · 면제 기준 이하 · …`.
describe("지급 세금 줄 면제 표시 (07.1-03 PA10)", () => {
  // 증빙 한 장 붙여 결재 통과한 문서 — 증빙 종류 · 공급가 · 받는 인원을 작성 중에 저장한 뒤 제출한다.
  async function approvedWith(fields: { evidenceType: string; supplyKrw: number; recipientCount?: number }): Promise<{ fx: Awaited<ReturnType<typeof setupExpenseProject>>; expenseId: string }> {
    const fx = await setupExpenseProject();
    const created = await createExpenseFromLines(fx.pm, { lineIds: [fx.lines.withVendor] });
    const expenseId = created.created[0]?.expenseId;
    if (!expenseId) throw new Error("지출결의 없음");
    await saveExpenseDraft(fx.pm, {
      expenseId,
      expectedVersion: 1,
      fields: { evidenceType: fields.evidenceType, supply: { currency: "KRW", amount: fields.supplyKrw, fxRate: 1 }, ...(fields.recipientCount ? { recipientCount: fields.recipientCount } : {}) },
    });
    const submitted = await submitReadyDraft(fx.pm, expenseId);
    if (submitted.kind !== "submitted") throw new Error("제출 안 됨");
    const first = await approveDocument(fx.lead, { instanceId: submitted.instanceId, expectedVersion: submitted.version });
    const final = await approveDocument(fx.ceo, { instanceId: submitted.instanceId, expectedVersion: first.version });
    if (final.status !== "approved") throw new Error(`결재 통과 안 됨: ${final.status}`);
    return { fx, expenseId };
  }

  async function paymentTaxLine(payer: Viewer, expenseId: string) {
    const parts = (await getPaymentView(payer, expenseId))?.evidenceTaxLine ?? [];
    return { parts, text: parts.map((part) => part.text).join("") };
  }

  it("원천징수 0(최소 징수액 미만) → `원천징수 0 · 면제 기준 이하 · 실지급액 {N} · 사업소득 규칙` · 폼 세금 줄과 같은 글자", async () => {
    await upsertSimpleValue(SYSTEM_VIEWER, TAX_ROUNDING_MIN_WITHHOLDING.key, 1_000, null);
    const payer = await makePayer();
    const { fx, expenseId } = await approvedWith({ evidenceType: "business_income", supplyKrw: 10_000 });
    const line = await paymentTaxLine(payer, expenseId);
    expect(line.text).toBe("원천징수 0 · 면제 기준 이하 · 실지급액 10,000 · 사업소득 규칙");
    expect(line.parts.find((part) => part.text === "0")?.emphasis).toBe(true);
    expect(line.parts.find((part) => part.text === "면제 기준 이하")?.emphasis).toBe(false);
    expect((await getExpense(fx.pm, { expenseId }))?.taxLine?.text).toBe(line.text);
  });

  it("회사 대납 0(한 사람 몫 면제 기준 이하) → `회사 대납 세금 0 · 면제 기준 이하 · 지급 총액 {N} · 기타소득 규칙` · 폼 세금 줄과 같은 글자", async () => {
    const payer = await makePayer();
    const { fx, expenseId } = await approvedWith({ evidenceType: "other_income", supplyKrw: 150_000, recipientCount: 5 });
    const line = await paymentTaxLine(payer, expenseId);
    expect(line.text).toBe("회사 대납 세금 0 · 면제 기준 이하 · 지급 총액 150,000 · 기타소득 규칙");
    expect(line.parts.find((part) => part.text === "0")?.emphasis).toBe(true);
    expect(line.parts.find((part) => part.text === "면제 기준 이하")?.emphasis).toBe(false);
    expect((await getExpense(fx.pm, { expenseId }))?.taxLine?.text).toBe(line.text);
  });

  it("세금이 0이 아니면 지금 글자 그대로(세율 글자 없음 · 면제 조각 없음)", async () => {
    const payer = await makePayer();
    const withholding = await approvedWith({ evidenceType: "business_income", supplyKrw: 100_000 });
    expect((await paymentTaxLine(payer, withholding.expenseId)).text).toBe("원천징수 3,300 · 실지급액 96,700 · 사업소득 규칙");
    const borne = await approvedWith({ evidenceType: "other_income", supplyKrw: 150_000, recipientCount: 1 });
    expect((await paymentTaxLine(payer, borne.expenseId)).text).toBe("회사 대납 세금 42,300 · 지급 총액 150,000 · 기타소득 규칙");
  });
});

// 07.1-16(D-7123 · D-E4 · E-P2-44): 지급 세금의 증빙 기준일 = 붙은 증빙 기록 가장 이른 발행일 → 없으면 수동 증빙일 → 없으면 작성일.
// 세율 경계 2027-10-10(17%)을 사이에 둔다 — 수동 증빙일 10-20으로 셈하면 17%(지급 총액 14,508,000), 10-05로 셈하면 그 전 세율이다.
// 이력 행은 미래(2027)라 다른 시험의 오늘 세율을 건드리지 않고 끝에 취소한다.
const RATE_FROM = "2027-10-10";
const MANUAL_EVIDENCE_DATE = "2027-10-20";
const PAYABLE_AT_17 = 14_508_000;

async function seedEvidenceDateVat(): Promise<string> {
  const evidenceType = `t0716_${randomUUID().slice(0, 8)}`;
  await seedCodeItem(SYSTEM_VIEWER, {
    tableKey: "evidence_type",
    value: evidenceType,
    label: `증빙일 부가세 ${evidenceType}`,
    sortOrder: 99,
    taxRule: { ruleKind: "vat_surcharge", roundingUnit: 1, roundingMethod: "round", minWithholdingAmount: 0, basisDate: "evidence_date" },
  });
  return evidenceType;
}

// 작성 중 문서 — 증빙 종류 · 수동 증빙일을 저장하고 발행일마다 기록 하나를 경영관리 붙임으로 붙인다(05 파일 0).
// author — 작성자 붙임(작성 중 문서는 작성자가 붙이고 뗀다 · 경영관리 떼기는 반려 · 회수 · 승인 문서 갈래).
async function draftWithRecords(
  fx: ExpenseFixture,
  by: Viewer,
  input: { evidenceType: string; issuedOns: readonly string[]; attachMode?: "registrar" | "author" },
): Promise<{ expenseId: string; linkIds: string[] }> {
  const created = await createExpenseFromLines(fx.pm, { lineIds: [fx.lines.withVendor] });
  const expenseId = created.created[0]?.expenseId;
  if (!expenseId) throw new Error("작성 중 문서 없음");
  await saveExpenseDraft(fx.pm, { expenseId, expectedVersion: 1, fields: { evidenceType: input.evidenceType, evidenceDate: MANUAL_EVIDENCE_DATE } });
  const linkIds: string[] = [];
  for (const issuedOn of input.issuedOns) linkIds.push(await insertLinkFixture({ recordId: await insertRecordFixture(by, { issuedOn }), ownerId: expenseId, attachedBy: by.id, attachMode: input.attachMode }));
  await ensureDetail(fx.pm, expenseId);
  return { expenseId, linkIds };
}

async function submitAndApprove(fx: ExpenseFixture, expenseId: string): Promise<void> {
  const [row] = await db.select({ version: expenses.version }).from(expenses).where(eq(expenses.id, expenseId));
  const submitted = await submitExpense(fx.pm, { expenseId, expectedVersion: row?.version ?? 0 });
  if (submitted.kind !== "submitted") throw new Error("제출 안 됨");
  const first = await approveDocument(fx.lead, { instanceId: submitted.instanceId, expectedVersion: submitted.version });
  const final = await approveDocument(fx.ceo, { instanceId: submitted.instanceId, expectedVersion: first.version });
  if (final.status !== "approved") throw new Error(`결재 통과 안 됨: ${final.status}`);
}

async function evidenceDateOf(expenseId: string): Promise<string | null> {
  const [row] = await db.select({ evidenceDate: expenses.evidenceDate }).from(expenses).where(eq(expenses.id, expenseId));
  if (!row) throw new Error("지출결의 없음");
  return row.evidenceDate;
}

describe("07.1-16 — 지급 증빙 기준일 = 붙은 증빙 가장 이른 발행일 (D-7123 · D-E4)", () => {
  it("발행일 10-05 · 10-12 증빙 둘 · 수동 증빙일 10-20인 승인 문서 → 지급 세금 기준일 10-05 · 지급 기록 = 승인 스냅숏", async () => {
    const payer = await makePayer();
    const evidenceType = await seedEvidenceDateVat();
    await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: RATE_FROM, value: 0.17 });
    try {
      const fx = await setupExpenseProject();
      const { expenseId } = await draftWithRecords(fx, payer, { evidenceType, issuedOns: ["2027-10-12", "2027-10-05"] });
      await submitAndApprove(fx, expenseId);
      const [snapshot] = await db.select({ payableKrw: expenses.payableKrw, taxBasisDate: expenses.taxBasisDate }).from(expenses).where(eq(expenses.id, expenseId));
      expect(snapshot?.taxBasisDate).toBe("2027-10-05");

      const pre = await loadPaymentInputs(payer, { expenseId, payDate: seoulToday() });
      expect(pre.earliestEvidenceIssuedOn).toBe("2027-10-05");
      expect(pre.tax?.dates).toMatchObject({ basisKind: "evidence_date", basisDate: "2027-10-05" });
      const preview = await previewPayable(payer, { expenseId, payDate: seoulToday() });
      expect(preview.payableKrw).toBe(snapshot?.payableKrw);
      expect(preview.payableKrw).not.toBe(PAYABLE_AT_17);
      if (typeof preview.payableKrw !== "number") throw new Error("지급 총액을 셈할 수 없는 문서");

      const confirmed = await confirmEvidence(payer, { expenseId, version: (await db.select({ v: expenses.version }).from(expenses).where(eq(expenses.id, expenseId)))[0]?.v ?? 0 });
      await completeExpensePayment(payer, { expenseId, expectedPayableKrw: preview.payableKrw, version: confirmed.version });
      const [payment] = await db.select({ payableKrw: expensePayments.payableKrw }).from(expensePayments).where(eq(expensePayments.expenseId, expenseId));
      expect(payment?.payableKrw).toBe(snapshot?.payableKrw);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, RATE_FROM, { now: NOW_2026 });
    }
  }, 60_000);

  it("D-E4 작성 중: 기록을 모두 떼면 수동 증빙일 10-20이 칸에 그대로 남고 기준일도 10-20으로 돌아간다", async () => {
    const evidenceType = await seedEvidenceDateVat();
    await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: RATE_FROM, value: 0.17 });
    try {
      const fx = await setupExpenseProject();
      const { expenseId, linkIds } = await draftWithRecords(fx, fx.pm, { evidenceType, issuedOns: ["2027-10-05"], attachMode: "author" });
      expect((await previewExpense(fx.pm, { expenseId, fields: {} })).taxLine?.text).not.toContain(formatKrw(PAYABLE_AT_17));
      for (const linkId of linkIds) expect(await detachOwnEvidence(fx.pm, { linkId, reason: "다른 건 증빙" })).toEqual({ detached: true });
      expect(await evidenceDateOf(expenseId)).toBe(MANUAL_EVIDENCE_DATE);
      expect((await previewExpense(fx.pm, { expenseId, fields: {} })).taxLine?.text).toContain(`지급 총액 ${formatKrw(PAYABLE_AT_17)}`);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, RATE_FROM, { now: NOW_2026 });
    }
  }, 60_000);

  it("D-E4 반려: 기록을 모두 떼면 수동 증빙일 10-20이 그대로 남고 다시 고칠 때 기준일이 10-20이다", async () => {
    const manager = await createIntakeManager();
    const evidenceType = await seedEvidenceDateVat();
    await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: RATE_FROM, value: 0.17 });
    try {
      const fx = await setupExpenseProject();
      const { expenseId, linkIds } = await draftWithRecords(fx, manager, { evidenceType, issuedOns: ["2027-10-05"] });
      const [row] = await db.select({ version: expenses.version }).from(expenses).where(eq(expenses.id, expenseId));
      const submitted = await submitExpense(fx.pm, { expenseId, expectedVersion: row?.version ?? 0 });
      if (submitted.kind !== "submitted") throw new Error("제출 안 됨");
      await rejectDocument(fx.lead, { instanceId: submitted.instanceId, expectedVersion: submitted.version, reason: "증빙 다시" });
      for (const linkId of linkIds) await detachEvidenceRecord(manager, { linkId, reason: "다른 건 증빙" });
      expect(await evidenceDateOf(expenseId)).toBe(MANUAL_EVIDENCE_DATE);
      expect((await previewExpense(fx.pm, { expenseId, fields: {} })).taxLine?.text).toContain(`지급 총액 ${formatKrw(PAYABLE_AT_17)}`);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, RATE_FROM, { now: NOW_2026 });
    }
  }, 60_000);

  it("D-E4 승인 EVID-04: 수동 증빙일 10-20인 승인 문서에서 마지막 기록을 떼면(무효) 증빙일이 지워지고 지급 세금 기준일은 문서 날짜다", async () => {
    const payer = await makePayer();
    const voider = await createIntakeManager("무효담당", { attach: false, void: true });
    const evidenceType = await seedEvidenceDateVat();
    const fx = await setupExpenseProject();
    const { expenseId, linkIds } = await draftWithRecords(fx, voider, { evidenceType, issuedOns: ["2027-10-05"] });
    await submitAndApprove(fx, expenseId);
    expect(await evidenceDateOf(expenseId)).toBe(MANUAL_EVIDENCE_DATE);
    for (const linkId of linkIds) await detachEvidenceRecord(voider, { linkId, reason: "다른 건 증빙" });

    expect(await evidenceDateOf(expenseId)).toBeNull();
    const pre = await loadPaymentInputs(payer, { expenseId, payDate: seoulToday() });
    expect(pre.earliestEvidenceIssuedOn).toBeNull();
    const [created] = await db.select({ createdAt: expenses.createdAt }).from(expenses).where(eq(expenses.id, expenseId));
    if (!created) throw new Error("지출결의 없음");
    expect(pre.tax?.dates).toMatchObject({ basisKind: "evidence_date", basisDate: kstDateOf(created.createdAt) });
  }, 60_000);
});

// 금액 칸 범위(999,999,999,999) — 지급 총액(공급가 + 부가세)이 범위를 넘으면 그 문서 · 그 행만 범위 문구로 막고 목록 · 상세는 던지지 않는다.
// 큰 공급가를 담으려고 견적 줄 실행가를 칸 상한으로 올린다. 시험 세율 이력은 먼 미래(2996)라 다른 시험의 날짜와 겹치지 않고 끝에 취소한다.
describe("금액 칸 범위 밖 지출결의", () => {
  const RANGE_BLOCKED = `계산 불가 · ${KRW_RANGE_MESSAGE}`;
  const RATE_D2 = "2996-01-01";

  async function seedVatType(basisDate: "evidence_date" | "payment_date"): Promise<string> {
    const evidenceType = `t131_${randomUUID().slice(0, 8)}`;
    await seedCodeItem(SYSTEM_VIEWER, {
      tableKey: "evidence_type",
      value: evidenceType,
      label: `범위 부가세 ${evidenceType}`,
      sortOrder: 99,
      taxRule: { ruleKind: "vat_surcharge", roundingUnit: 1, roundingMethod: "round", minWithholdingAmount: 0, basisDate },
    });
    return evidenceType;
  }

  async function bigDraft(fields: { evidenceType: string; supplyKrw: number; evidenceDate?: string }): Promise<{ fx: ExpenseFixture; expenseId: string }> {
    const fx = await setupExpenseProject();
    await db.update(quoteLines).set({ executionAmountKrw: 999_999_999_999 }).where(eq(quoteLines.id, fx.lines.withVendor));
    const created = await createExpenseFromLines(fx.pm, { lineIds: [fx.lines.withVendor] });
    const expenseId = created.created[0]?.expenseId;
    if (!expenseId) throw new Error(`작성 중 문서 없음: ${JSON.stringify(created.blocked)}`);
    await saveExpenseDraft(fx.pm, {
      expenseId,
      expectedVersion: 1,
      fields: { evidenceType: fields.evidenceType, supply: { currency: "KRW", amount: fields.supplyKrw, fxRate: 1 }, ...(fields.evidenceDate ? { evidenceDate: fields.evidenceDate } : {}) },
    });
    await ensureDetail(fx.pm, expenseId);
    return { fx, expenseId };
  }

  // 결재 통과 뒤 붙인 증빙을 지급 권한자가 확인해 둔다 — 지급 판정이 「증빙 확인 전」 막힘보다 금액 판정에 닿게. 증빙을 무효로 돌리면
  // 수동 증빙일이 지워져(EVID-04) 기준일이 바뀌므로 확인 길을 쓴다. 확인은 세율 이력을 넣기 전(정상 금액)에 한다.
  async function approveAndConfirm(fx: ExpenseFixture, expenseId: string, payer: Viewer): Promise<void> {
    const submitted = await submitReadyDraft(fx.pm, expenseId);
    if (submitted.kind !== "submitted") throw new Error("제출 안 됨");
    const first = await approveDocument(fx.lead, { instanceId: submitted.instanceId, expectedVersion: submitted.version });
    const beforeCeo = await approveMgmtStepIfHeld(fx, expenseId, submitted.instanceId, first.version);
    const final = await approveDocument(fx.ceo, { instanceId: submitted.instanceId, expectedVersion: beforeCeo });
    if (final.status !== "approved") throw new Error(`결재 통과 안 됨: ${final.status}`);
    await confirmEvidence(payer, { expenseId, version: await versionOf(expenseId) });
  }

  async function versionOf(expenseId: string): Promise<number> {
    const [row] = await db.select({ version: expenses.version }).from(expenses).where(eq(expenses.id, expenseId));
    if (!row) throw new Error("지출결의 없음");
    return row.version;
  }

  it("공급가 950,000,000,000 · 부가세 10% — 상세 · 미리보기는 던지지 않고 범위 한 줄, 제출은 범위 문구로 거절", async () => {
    const { fx, expenseId } = await bigDraft({ evidenceType: "tax_invoice", supplyKrw: 950_000_000_000 });
    await attachEvidence(fx.pm, expenseId);

    expect((await getExpense(fx.pm, { expenseId }))?.taxLine?.text).toBe(RANGE_BLOCKED);
    const preview = await previewExpense(fx.pm, { expenseId, fields: {} });
    expect(preview.taxLine?.text).toBe(RANGE_BLOCKED);
    expect(preview.block?.reason).toBe(KRW_RANGE_MESSAGE);
    await expect(submitExpense(fx.pm, { expenseId, expectedVersion: await versionOf(expenseId) })).rejects.toThrow(KRW_RANGE_MESSAGE);
  }, 60_000);

  it("승인 뒤 세율 변경으로 범위 밖이면 저장 줄 + 범위 한 줄", async () => {
    const evidenceType = await seedVatType("evidence_date");
    const { fx, expenseId } = await bigDraft({ evidenceType, supplyKrw: 900_000_000_000, evidenceDate: "2996-06-01" });
    const payer = await makePayer();
    await approveAndConfirm(fx, expenseId, payer);
    await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: RATE_D2, value: 0.2 });
    try {
      const doc = await getExpense(fx.pm, { expenseId });
      expect(doc?.taxLine?.text).toContain("지급 총액 990,000,000,000");
      expect(doc?.taxDrift?.text).toBe(RANGE_BLOCKED);
      const details = await loadKindDetails(fx.ceo, EXPENSE_DOCUMENT_KIND, [expenseId], { visible });
      const supplyRows = (details.get(expenseId)?.rows ?? []).filter((row) => row.label === "공급가액").map((row) => row.value);
      expect(supplyRows).toEqual(expect.arrayContaining([doc?.taxLine?.text, RANGE_BLOCKED]));

      expect(await getPaymentView(payer, expenseId)).toMatchObject({ payableKrw: null, payableBlockedReason: KRW_RANGE_MESSAGE });
      expect(await previewPayable(payer, { expenseId, payDate: seoulToday(NOW_2026) }, { now: NOW_2026 })).toMatchObject({ payableKrw: null, blockedReason: KRW_RANGE_MESSAGE });
      const target = (await listAllPaymentTargets(payer, {})).find((entry) => entry.row.id === expenseId);
      expect(target).toMatchObject({ payableKrw: null, reason: KRW_RANGE_MESSAGE, selectable: false });
      await expect(listPaymentTargets(payer, {})).resolves.toBeDefined();
      // 13.1-01(cso-alt F3) — 범위 밖이라는 사실도 금액 정보다(발행 요청 vatBlockedReason과 같은 원칙): 지급 총액을 못 보는 사람의 행 이유에는 범위 문구가 없다.
      const hiddenPayer = await makePaymentManager();
      if (!hiddenPayer.roleId) throw new Error("계급 없음");
      await upsertVisibility(SYSTEM_VIEWER, { roleId: hiddenPayer.roleId, infoItem: "expense.value", visible: true });
      const hiddenTarget = (await listAllPaymentTargets(hiddenPayer, {})).find((entry) => entry.row.id === expenseId);
      expect(hiddenTarget?.selectable).toBe(false);
      expect(hiddenTarget?.reason).not.toContain("금액 상한");
      const hiddenRow = (await listPaymentTargets(hiddenPayer, {})).groups.flatMap((group) => group.rows).find((row) => row.id === expenseId);
      expect(hiddenRow).toBeDefined();
      expect(hiddenRow?.reason ?? "").not.toContain("금액 상한");
      expect(hiddenRow).not.toHaveProperty("payableKrw");
      await expect(completeExpensePayment(payer, { expenseId, expectedPayableKrw: 990_000_000_000, version: await versionOf(expenseId) })).rejects.toThrow(KRW_RANGE_MESSAGE);
      expect(await livePayments(expenseId)).toHaveLength(0);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, RATE_D2, { now: NOW_2026 });
    }
  }, 60_000);

  it("지급 미리보기 범위 밖 지급일이면 사유 · 정상 날짜면 풀림", async () => {
    const evidenceType = await seedVatType("payment_date");
    const { fx, expenseId } = await bigDraft({ evidenceType, supplyKrw: 900_000_000_000 });
    const payer = await makePayer();
    await approveAndConfirm(fx, expenseId, payer);
    await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: RATE_D2, value: 0.2 });
    try {
      const now = new Date("2996-02-01T03:00:00Z");
      const d1 = "2995-12-01";
      const normal = { payableKrw: 990_000_000_000, blockedReason: null };
      expect(await previewPayable(payer, { expenseId, payDate: d1 }, { now })).toMatchObject(normal);
      expect(await previewPayable(payer, { expenseId, payDate: RATE_D2 }, { now })).toMatchObject({ payableKrw: null, blockedReason: KRW_RANGE_MESSAGE });
      expect(await previewPayable(payer, { expenseId, payDate: d1 }, { now })).toMatchObject(normal);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, RATE_D2, { now: NOW_2026 });
    }
  }, 60_000);
});
