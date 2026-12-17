import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { approvalInstances, approvalRoutes, approvalSteps, expenses, vendors } from "@/db/schema";
import { approveDocument } from "@/domain/approvals";
import { loadHolidayLookup } from "@/domain/holidays/calendar";
import { isBusinessDay, type HolidayLookup } from "@/domain/holidays/business-day";
import { payWeekGroupLabel, payWeekIndex, resolvePaySchedule, type PayScheduleConfig } from "@/domain/payments/pay-schedule";
import { loadPayScheduleConfig } from "@/domain/payments/pay-schedule-load";
import { listPaymentTargets, type PaymentTargetList } from "@/domain/payments/targets";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { upsertVisibility } from "@/repositories/permissions";
import { setupExpenseProject, type ExpenseFixture } from "../fixtures/expenses";
import { createInReviewExpenseFixture, insertRecordFixture } from "../fixtures/evidence";
import { makePaymentManager } from "../fixtures/payments";

// 지급 일정 E2E의 「오늘 날짜에 따라 달라지는 판단」을 시계를 고정해 검사한다(E2E 시계 고정 — 앱 서버에는 시험 시계 입구가 없다).
// 도메인 함수 listPaymentTargets · resolvePaySchedule 이 deps.today · deps.now 를 받으므로 기준일을 시나리오가 성립하는 날짜로 못 박는다.
const kst = (at: string) => new Date(`${at}:00+09:00`);
const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const isFriday = (date: string): boolean => new Date(`${date}T12:00:00Z`).getUTCDay() === 5;

// ── 옛 E2E(payment-schedule.spec D-741)의 기준일 탐색 — 실제 오늘을 기준으로 21일을 훑어 「기한 6일 · no-slot · 마감 1시간 넘게 남음 · 금요일 영업일 ·
// 다음 주 안」 기준일을 찾는다. 못 찾으면 null(옛 시험은 못 찾아도 마지막 값을 그대로 써서 실패했다).
function oldSearchBase(today: string, now: Date, lookup: HolidayLookup, cfg: PayScheduleConfig): string | null {
  let base = addDays(today, -7);
  for (let step = 0; step < 21; step += 1) {
    const probe = resolvePaySchedule({ baseDate: base, termDays: 6, manualDate: null, approvedAt: null, now, lookup, cfg });
    const friday = addDays(probe.payDate, 1);
    if (probe.pushReason === "no-slot" && probe.cutoffAt.getTime() > now.getTime() + 3_600_000 && isFriday(friday) && isBusinessDay(friday, lookup) && payWeekIndex(friday, today) <= 1) return base;
    base = addDays(base, 1);
  }
  return null;
}

describe("옛 E2E 날짜 탐색 — 연말에는 시나리오가 없었다(E2E를 고정 시계로 옮긴 근거)", () => {
  it.each(["2026-12-17", "2026-12-24"])("%s 오늘 기준으로 훑으면 D-741 기준일을 못 찾는다", async (today) => {
    const cfg = await loadPayScheduleConfig();
    const lookup = await loadHolidayLookup([2025, 2026, 2027, 2028]);
    expect(oldSearchBase(today, kst(`${today}T10:00`), lookup, cfg)).toBeNull();
  });
});

async function makePayer(): Promise<Viewer> {
  const payer = await makePaymentManager(`지급시계-${randomUUID().slice(0, 6)}`);
  if (!payer.roleId) throw new Error("계급 없음");
  for (const infoItem of ["expense.value", "expense.amount"]) await upsertVisibility(SYSTEM_VIEWER, { roleId: payer.roleId, infoItem, visible: true });
  return payer;
}

async function instanceOf(instanceId: string): Promise<number> {
  const [row] = await db.select({ version: approvalInstances.version }).from(approvalInstances).where(eq(approvalInstances.id, instanceId));
  if (!row) throw new Error("결재 인스턴스 없음");
  return row.version;
}

// 증빙 기록(issued_on) 붙여 제출 → 결재 통과 → 승인 단계 acted_at을 정확한 KST 시각으로. manual이면 저장 칸(수동 지정)에 쓴다. termDays면 지급처 거래처 기한을 그 일수로.
async function approved(payer: Viewer, input: { issuedOn: string; actedAt: Date; manual?: string; termDays?: number }): Promise<string> {
  const fx: ExpenseFixture = await setupExpenseProject();
  const recordId = await insertRecordFixture(payer, { issuedOn: input.issuedOn });
  const doc = await createInReviewExpenseFixture(fx, { linkRecordId: recordId, linkedBy: payer.id });
  if (input.termDays) await db.update(vendors).set({ kind: "supplier", paymentTermDays: input.termDays }).where(eq(vendors.id, fx.stageOneId));
  let version = await instanceOf(doc.instanceId);
  for (const approver of [fx.lead, fx.ceo]) version = (await approveDocument(approver, { instanceId: doc.instanceId, expectedVersion: version })).version;
  const routes = await db.select({ id: approvalRoutes.id }).from(approvalRoutes).where(and(eq(approvalRoutes.instanceId, doc.instanceId), eq(approvalRoutes.round, 1)));
  await db.update(approvalSteps).set({ actedAt: input.actedAt }).where(inArray(approvalSteps.routeId, routes.map((route) => route.id)));
  if (input.manual) await db.update(expenses).set({ scheduledPaymentDate: input.manual }).where(eq(expenses.id, doc.expenseId));
  return doc.expenseId;
}

function rowOf(list: PaymentTargetList, id: string) {
  const row = list.groups.flatMap((group) => group.rows).find((candidate) => candidate.id === id);
  if (!row) throw new Error(`행 없음 ${id}`);
  return row;
}

describe("고정 시계 — 날짜에 따라 달라지는 머리글 · 옮기기 판단 (E2E 시계 고정)", () => {
  // 2026-08-04(화): 기준 금 07-31 + 기한 6일 = 목 08-06 — 기한 창 (07-31, 08-06]에 금요일이 없어 no-slot(마지막 영업일 목 08-06), 마감 수 08-05 14:00은 지금(08-04 10:00)보다 뒤.
  // 같은 주 금요일 건(수동 08-07)과 머리글이 둘로 갈린다(D-741). 이 주에는 공휴일이 없다.
  it("D-741: 같은 주 금요일 건과 기한 안 마지막 영업일(no-slot) 건은 머리글 둘 · no-slot 건은 `마감 지나 밀림` 아님", async () => {
    const payer = await makePayer();
    const noSlot = await approved(payer, { issuedOn: "2026-07-31", actedAt: kst("2026-08-04T09:00"), termDays: 6 });
    const friday = await approved(payer, { issuedOn: "2026-06-08", actedAt: kst("2026-08-04T09:00"), manual: "2026-08-07" });

    const list = await listPaymentTargets(payer, {}, { today: "2026-08-04", now: kst("2026-08-04T10:00") });

    expect(list.groups.map((group) => [group.label, group.rows.map((row) => row.id)])).toEqual([
      ["이번 주 목 08-06 · 마감 08-05 14:00", [noSlot]],
      ["이번 주 금 08-07 · 마감 08-06 14:00", [friday]],
    ]);
    expect(rowOf(list, noSlot)).toMatchObject({ scheduledPaymentDate: "2026-08-06", paymentPushReason: "no-slot", paymentCutoffReason: null });
    expect(rowOf(list, friday)).toMatchObject({ scheduledPaymentDate: "2026-08-07", scheduledPaymentManual: true });
  }, 30_000);

  // K6 · `이번 주로` 노출 판단: 이번 주(월~일) 지급 요일을 영업일로 맞춘 날이 오늘 이후면 {payDate}, 지났으면(토 · 일 · 금요일 공휴일 뒤) null.
  it.each([
    ["2026-08-04", "2026-08-07"], // 평일
    ["2026-08-07", "2026-08-07"], // 지급일 당일
    ["2026-08-08", null], // 토요일
    ["2026-08-09", null], // 일요일
    ["2026-12-17", "2026-12-18"], // 연말 기준일
    ["2026-12-24", "2026-12-24"], // 금 12-25 공휴일 → 앞 영업일 목
    ["2026-12-25", null], // 공휴일 금요일 당일 — 이번 주 지급일(목)이 지남
    ["2026-12-29", "2026-12-31"], // 금 2027-01-01 공휴일 → 앞 영업일 목
    ["2027-01-01", null],
  ])("K6: 오늘 %s → 이번 주로 %s", async (today, payDate) => {
    const payer = await makePayer();
    const list = await listPaymentTargets(payer, {}, { today, now: kst(`${today}T10:00`) });
    expect(list.thisWeekMove).toEqual(payDate ? { payDate } : null);
  }, 30_000);

  // 결재 중 건 · 지급 요일 설정 · 밀림 — 날짜 탐색 없이 결과를 못 박는다.
  it("지급 요일 목: 이번 주 · 다음 주 머리글 요일이 `목` · 그 주 목요일이 공휴일이면 앞 영업일(수)", async () => {
    const cfg: PayScheduleConfig = { ...(await loadPayScheduleConfig()), payWeekday: "thu" };
    const lookup = await loadHolidayLookup([2025, 2026, 2027]);
    const labelOf = (baseDate: string, now: string, today: string) =>
      payWeekGroupLabel(resolvePaySchedule({ baseDate, termDays: 7, manualDate: null, approvedAt: null, now: kst(now), lookup, cfg }), today).label;
    expect(labelOf("2026-08-03", "2026-08-04T10:00", "2026-08-04")).toBe("이번 주 목 08-06 · 마감 08-05 14:00");
    expect(labelOf("2026-08-10", "2026-08-04T10:00", "2026-08-04")).toBe("다음 주 목 08-13 · 마감 08-12 14:00");
    // 2026-09-24(목)는 추석 연휴 — 앞 영업일 수 09-23.
    expect(labelOf("2026-09-17", "2026-09-17T10:00", "2026-09-17")).toBe("다음 주 수 09-23 · 마감 09-22 14:00");
  });

  // E2E 결재 중 시나리오(거래처 기한 7일 · 기준일 오늘)가 어떤 날 · 어떤 시각에도 이번 주 · 다음 주 안에 든다 — 날짜 탐색 · skip 없이 E2E가 서는 근거.
  it("기한 7일 · 기준일 오늘의 결재 중 건은 2026~2027년 모든 날 · 마감 전후 시각에도 이번 주 · 다음 주 머리글(연말 · 연초 포함)", async () => {
    const cfg = await loadPayScheduleConfig();
    const lookup = await loadHolidayLookup([2025, 2026, 2027, 2028, 2029]);
    const outside: string[] = [];
    for (let today = "2026-01-01"; today <= "2027-12-31"; today = addDays(today, 1)) {
      for (const time of ["00:00", "13:59", "14:01", "23:59"]) {
        const schedule = resolvePaySchedule({ baseDate: today, termDays: 7, manualDate: null, approvedAt: null, now: kst(`${today}T${time}`), lookup, cfg });
        const week = payWeekIndex(schedule.payDate, today);
        if (schedule.payDate < today || (week !== 0 && week !== 1)) outside.push(`${today} ${time} → ${schedule.payDate}`);
      }
    }
    expect(outside).toEqual([]);
  });
});
