import { randomUUID } from "node:crypto";
import { placeInFundDivision } from "@/test/integration/fixtures/fund-scope";
import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { expenses, projects } from "@/db/schema";
import { approveDocument, getApprovalView } from "@/domain/approvals";
import { createExpenseFromLines, EXPENSE_DOCUMENT_KIND } from "@/domain/expenses";
import { confirmEvidence } from "@/domain/evidence-reviews";
import { previewPayable } from "@/domain/payments";
import { completePaymentsBatch } from "@/domain/payments/batch";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { seoulToday } from "@/lib/dates";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { submitReadyDraft } from "../integration/fixtures/expenses";
import { loginPage, makePerson, waitForHydration, type Person } from "./leave-org";
import { archiveTempRoles, insertTempRole, seedLongTeamNames, setupExpenseE2E, type ExpenseE2E, type LineKey } from "./expense-fixture";
import { measurePage } from "./helpers/measure";

// 06.5-08 Task 2(D-6508 · UI-SPEC V1 · OI-11 · DM-3): 지급 대상 · 지급 완료 보기의 검색 칸 — 필터 줄 맨 앞(검색 → select → 이체 파일), 검색하면 고른 행 · 이체액 편집을 비운다,
// 0건이면 `필터 지우기`가 q · 팀 · 증빙을 지운다, 지급 완료 보기는 q가 팀 · 월 select를 바꿔도 남는다. 문서는 도메인 함수로 만든다(payment-transfer-file.spec.ts 꼴).

const INFO_ITEMS = ["expense.value", "expense.amount", "approval.value", "project.value", "quote.amount", "vendor.value", "team.value", "person.value", "vendor.account_number_unmasked"];

async function makePayer(fx: ExpenseE2E): Promise<Person> {
  const role = await insertTempRole({ id: `role-${randomUUID()}`, name: `E2E검색지급-${randomUUID().slice(0, 8)}`, workScope: "team" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses.team", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses.payments", action: "write", allowed: true });
  for (const infoItem of INFO_ITEMS) await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: true });
  const [row] = await db.select({ teamId: projects.teamId }).from(projects).where(eq(projects.id, fx.projectId));
  if (!row?.teamId) throw new Error("프로젝트 팀 없음");
  const person = await makePerson("경영관리", role.id, row.teamId, `${seoulToday().slice(0, 4)}-01-01`);
  // 07.3-01: 자금 키 보유자는 경영관리본부 소속이어야 한다(D-7301) — 경영관리팀 발령.
  await placeInFundDivision(person.viewer.id);
  return person;
}

// 줄 하나 → 제출 → 결재선 넷 승인 → 지급 권한자가 증빙 확인 = 지급 대상(고를 수 있음). 번호도 돌려준다.
async function approvedTarget(fx: ExpenseE2E, key: LineKey, confirmer: Person): Promise<{ expenseId: string; number: string }> {
  const created = await createExpenseFromLines(fx.pm.viewer, { lineIds: [fx.lines[key].id] });
  const expenseId = created.created[0]?.expenseId;
  if (!expenseId) throw new Error("작성 중 문서를 만들지 못했다");
  const submitted = await submitReadyDraft(fx.pm.viewer, expenseId);
  if (submitted.kind !== "submitted") throw new Error("제출 실패");
  const view = await getApprovalView(fx.lead.viewer, { kind: EXPENSE_DOCUMENT_KIND, documentId: expenseId });
  if (!view) throw new Error("결재 인스턴스 없음");
  let version = view.version;
  for (const approver of [fx.lead, fx.divisionHead, fx.mgmt, fx.ceo]) version = (await approveDocument(approver.viewer, { instanceId: view.instanceId, expectedVersion: version })).version;
  const [doc] = await db.select({ version: expenses.version }).from(expenses).where(eq(expenses.id, expenseId));
  if (!doc) throw new Error("문서 없음");
  await confirmEvidence(confirmer.viewer, { expenseId, version: doc.version });
  return { expenseId, number: submitted.number };
}

async function pay(payer: Person, expenseId: string): Promise<void> {
  const payDate = seoulToday();
  const preview = await previewPayable(payer.viewer, { expenseId, payDate });
  if (preview.payableKrw == null) throw new Error("지급 총액 없음");
  const [doc] = await db.select({ version: expenses.version }).from(expenses).where(eq(expenses.id, expenseId));
  const result = await completePaymentsBatch(payer.viewer, { payDate, rows: [{ expenseId, expenseVersion: doc?.version ?? 0, expectedPayableKrw: preview.payableKrw }] });
  if (result.processed !== 1) throw new Error(`지급 안 됨: ${JSON.stringify(result.blocked)}`);
}

function rowOf(page: Page, itemName: string) {
  return page.locator("tbody tr").filter({ hasText: itemName });
}

test.describe("지급 대상 검색 (06.5 D-6508 · OI-11)", () => {
  test("검색하면 고른 행 · 이체액 편집이 비고 1차는 건수가 없고, 검색어를 지우면 이체액이 서버 값이다 · 필터 줄은 검색 → select → 이체 파일 순서", async ({ browser, baseURL }) => {
    await seedLongTeamNames();
    const fx = await setupExpenseE2E();
    const payer = await makePayer(fx);
    const tracer = await approvedTarget(fx, "tracer", payer);
    await approvedTarget(fx, "hold", payer);

    const page = await loginPage(browser, baseURL, payer, { width: 1280, height: 900 });
    await page.goto("/expenses");
    const tracerRow = rowOf(page, fx.lines.tracer.itemName);
    const holdRow = rowOf(page, fx.lines.hold.itemName);
    await waitForHydration(tracerRow.getByRole("checkbox"));
    const original = (await tracerRow.getByTestId("payment-transfer-cell").innerText()).trim();

    // 필터 줄 순서 — 검색 → 상태 → 팀 → 증빙 → 이체 파일 받기(SP-65-2).
    const xs = await measurePage(page, () => {
      const left = (element: Element | null) => element?.getBoundingClientRect().left ?? -1;
      const button = Array.from(document.querySelectorAll("button")).find((node) => node.textContent?.trim() === "이체 파일 받기") ?? null;
      return [
        left(document.querySelector("#expense-search")),
        left(document.querySelector("#expense-status")),
        left(document.querySelector("#expense-filter-team")),
        left(document.querySelector("#expense-filter-evidence")),
        left(button),
      ];
    });
    expect(xs.every((x) => x >= 0)).toBe(true);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);

    // 두 행을 고르고 한 행의 이체액을 고친다.
    await holdRow.getByRole("checkbox").check();
    await tracerRow.getByTestId("payment-transfer-cell").click();
    await tracerRow.getByLabel("이체액").fill("1");
    await tracerRow.getByLabel("이체액").press("Enter");
    await expect(tracerRow.getByRole("checkbox")).toBeChecked();
    await expect(page.getByRole("button", { name: /^지급 완료 2/ })).toBeVisible();

    // 번호로 검색 — 그 문서만 남고 선택은 비며 1차는 건수 없는 `지급 완료`.
    const search = page.getByRole("textbox", { name: "검색" });
    await search.fill(tracer.number);
    await search.press("Enter");
    await expect(page).toHaveURL((url) => url.searchParams.get("q") === tracer.number);
    await expect(holdRow).toHaveCount(0);
    await expect(tracerRow.getByRole("checkbox")).not.toBeChecked();
    await expect(page.getByRole("button", { name: /^지급 완료 Ctrl\+Enter$/ })).toBeDisabled();

    // 검색어를 지워 다시 제출 — 이체액은 고치기 전 서버 값, 선택은 비어 있다.
    await search.fill("");
    await search.press("Enter");
    await expect(rowOf(page, fx.lines.hold.itemName)).toHaveCount(1);
    expect((await rowOf(page, fx.lines.tracer.itemName).getByTestId("payment-transfer-cell").innerText()).trim()).toBe(original);
    await expect(rowOf(page, fx.lines.tracer.itemName).getByRole("checkbox")).not.toBeChecked();
    await expect(rowOf(page, fx.lines.hold.itemName).getByRole("checkbox")).not.toBeChecked();
    await page.context().close();
  });

  test("0건이면 필터 줄 · 검색어가 남고 `필터 지우기`가 q · 팀 · 증빙을 모두 지운 주소로 간다", async ({ browser, baseURL }) => {
    const fx = await setupExpenseE2E();
    const payer = await makePayer(fx);
    await approvedTarget(fx, "tracer", payer);

    const page = await loginPage(browser, baseURL, payer, { width: 1280, height: 900 });
    await page.goto(`/expenses?${new URLSearchParams({ status: "지급 대상", q: "없는검색어zz", evidence: "payable" })}`);
    await expect(page.getByRole("textbox", { name: "검색" })).toHaveValue("없는검색어zz");
    const empty = page.locator('[data-ui="empty-state"]');
    await expect(empty).toContainText("조건에 맞는 건이 없습니다");
    await expect(page.getByRole("button", { name: /지급 완료/ })).toHaveCount(0);
    const clear = empty.getByRole("link", { name: "필터 지우기" });
    await expect(clear).toHaveAttribute("href", `/expenses?${new URLSearchParams({ status: "지급 대상" })}`);
    await clear.click();
    await expect(page).toHaveURL((url) => !url.searchParams.has("q") && !url.searchParams.has("evidence") && !url.searchParams.has("team"));
    await expect(rowOf(page, fx.lines.tracer.itemName)).toHaveCount(1);
    await page.context().close();
  });

  // 증빙 등록 권한이 더해지면 필터 줄 끝에 `증빙` 링크가 선다 — 팀 이름이 길어도(공용 DB) 1280 한 줄. 행을 고르면 결과 글자가 바뀌므로 둘 다 잰다.
  test("1280 — 증빙 링크가 있는 지급 권한자도 필터 칸 · 이체 파일 · 결과 글자 · 1차 · 증빙이 한 줄(고른 행 없음 · 있음)", async ({ browser, baseURL }) => {
    await seedLongTeamNames();
    const fx = await setupExpenseE2E();
    const payer = await makePayer(fx);
    const roleId = payer.viewer.roleId;
    if (!roleId) throw new Error("지급 권한자 계급 없음");
    await upsertPermission(SYSTEM_VIEWER, { roleId, menu: "evidence.intake", action: "write", allowed: true });
    await upsertPermission(SYSTEM_VIEWER, { roleId, menu: "evidence", action: "view", allowed: true });
    for (const infoItem of ["evidence.value", "evidence.amount"]) await upsertVisibility(SYSTEM_VIEWER, { roleId, infoItem, visible: true });
    await approvedTarget(fx, "tracer", payer);

    const page = await loginPage(browser, baseURL, payer, { width: 1280, height: 900 });
    await page.goto("/expenses");
    const tracerRow = rowOf(page, fx.lines.tracer.itemName);
    await waitForHydration(tracerRow.getByRole("checkbox"));
    const oneLine = async () => {
      const rects = await measurePage(page, () => {
        const rect = (element: Element | null) => {
          const r = element?.getBoundingClientRect();
          return r ? { top: r.top, bottom: r.bottom, height: r.height } : null;
        };
        const buttons = Array.from(document.querySelectorAll("button"));
        const evidenceLink = Array.from(document.querySelectorAll('form[aria-label="지출결의 보기"] a')).find((node) => /^증빙( \d+)?$/.test(node.textContent?.trim() ?? "")) ?? null;
        return {
          select: rect(document.querySelector("#expense-filter-team")),
          transfer: rect(buttons.find((node) => node.textContent?.trim() === "이체 파일 받기") ?? null),
          primary: rect(buttons.find((node) => /^지급 완료/.test(node.textContent?.trim() ?? "")) ?? null),
          link: rect(evidenceLink),
        };
      });
      const { select, transfer, primary, link } = rects;
      if (!select || !transfer || !primary || !link) throw new Error(`필터 줄 요소 없음 ${JSON.stringify(rects)}`);
      console.log(`MEASURE ${JSON.stringify(rects)}`);
      for (const other of [transfer, primary, link]) expect(Math.abs((other.top + other.bottom) / 2 - (select.top + select.bottom) / 2)).toBeLessThanOrEqual(select.height / 2);
    };
    await oneLine();
    await tracerRow.getByRole("checkbox").check();
    await expect(page.getByRole("button", { name: /^지급 완료 1/ })).toBeVisible();
    await oneLine();
    await page.context().close();
  });
});

test.describe("지급 완료 검색 (06.5 D-6508)", () => {
  test("q로 그 지급만 보이고 팀 · 월 select를 바꿔도 q가 남으며 0건이면 필터 줄이 남는다", async ({ browser, baseURL }) => {
    const fx = await setupExpenseE2E();
    const payer = await makePayer(fx);
    const tracer = await approvedTarget(fx, "tracer", payer);
    await approvedTarget(fx, "hold", payer);
    await pay(payer, tracer.expenseId);
    const holdDoc = await approvedTarget(fx, "retry", payer);
    await pay(payer, holdDoc.expenseId);

    const page = await loginPage(browser, baseURL, payer, { width: 1280, height: 900 });
    await page.goto(`/expenses?${new URLSearchParams({ status: "지급 완료", q: tracer.number })}`);
    await expect(page.getByRole("textbox", { name: "검색" })).toHaveValue(tracer.number);
    await expect(rowOf(page, fx.lines.tracer.itemName)).toHaveCount(1);
    await expect(rowOf(page, fx.lines.retry.itemName)).toHaveCount(0);

    // 월 select가 바뀐 이동이 끝난 뒤 다음 goto를 해야 한다 — q · status만 보면 이동 전 주소로도 통과해 goto가 ERR_ABORTED로 끊긴다.
    // 필터 줄은 GET 폼이라 같은 달을 다시 골라도(selectOption은 값이 같아도 change를 쏜다) 문서 이동이 일어난다 — 처음 주소엔 `month`가
    // 없고 폼 제출 주소엔 늘 있으므로 `month`가 실린 주소를 기다린다(PR #254 CI e2e (1): 같은 달이라 이동 전 주소로 통과 → goto ERR_ABORTED).
    const monthSelect = page.getByRole("combobox", { name: "월" });
    await waitForHydration(monthSelect);
    const monthFirst = await monthSelect.locator("option").first().getAttribute("value");
    await monthSelect.selectOption({ index: 0 });
    await expect(page).toHaveURL(
      (url) => url.searchParams.get("q") === tracer.number && url.searchParams.get("status") === "지급 완료" && url.searchParams.get("month") === monthFirst,
    );
    await page.waitForLoadState();

    await page.goto(`/expenses?${new URLSearchParams({ status: "지급 완료", q: "없는검색어zz" })}`);
    await expect(page.getByRole("textbox", { name: "검색" })).toHaveValue("없는검색어zz");
    const empty = page.locator('[data-ui="empty-state"]');
    await expect(empty).toContainText("조건에 맞는 건이 없습니다");
    await empty.getByRole("link", { name: "필터 지우기" }).click();
    await expect(page).toHaveURL((url) => !url.searchParams.has("q") && url.searchParams.get("status") === "지급 완료");
    await expect(rowOf(page, fx.lines.tracer.itemName)).toHaveCount(1);
    await page.context().close();
  });
});

test.afterAll(archiveTempRoles);
