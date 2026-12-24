import { randomUUID } from "node:crypto";
import { placeInFundDivision } from "@/test/integration/fixtures/fund-scope";
import { test, expect, type Locator, type Page, type Request } from "@/test/e2e/helpers/test";
import { waitForCardUsageSection } from "./fixtures";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { codeItems, projects, quoteLines, quoteRevisions } from "@/db/schema";
import { createProject } from "@/domain/projects";
import { getCurrentQuoteRevision, saveQuoteLines } from "@/domain/quotes/lines";
import { setCustomerApproval } from "@/domain/quotes/revisions";
import { approvalBasis as readApprovalBasis } from "@/repositories/quote-revisions";
import { listArchive } from "@/domain/archive";
import { DEFAULT_ROLE_ID } from "@/domain/permissions/roles";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { createAccount } from "@/domain/auth/accounts";
import { assignTeam, createOrgUnit, createTeam } from "@/domain/org";
import { insertVendor } from "@/repositories/vendors";
import { insertTempRole } from "./temp-roles";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { addDays, kstToday } from "@/lib/kst-date";
import { KRW_RANGE_MESSAGE } from "@/domain/money";

import { measureLocator } from "./helpers/measure";
// 04-23(D-83 · D-48 · D-93 · UI-SPEC rev 5 S4) — 줄 종류(조정 · 견적 외 비용)의 화면. 서버 규칙은 04-13.
// 경영관리는 시드 계급에 없어 이 스펙이 새 계급을 만들어 권한을 준다(04-13 통합 테스트와 같은 준비 — 시드 계급을
// 바꾸지 않아 같은 DB를 쓰는 다른 스펙에 번지지 않는다).
const TODAY = kstToday(new Date());

// 열 순서(quote-table.tsx) — 번호 · 소분류 · 항목 · 거래처 · 수량 · 단가 · 견적가 · 실행가 · 차익 · 상태 · 비고.
const COL = { subcategory: 1, itemName: 2, vendor: 3, quantity: 4, unitPrice: 5, days: 6, quoteAmount: 7, execution: 8, status: 10, note: 11 } as const;

type Account = { userId: string; email: string; password: string };

async function makeTeam(): Promise<string> {
  const orgUnit = await createOrgUnit(SYSTEM_VIEWER, { name: `E2E본부-${randomUUID()}` });
  const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: orgUnit.id, name: `E2E팀-${randomUUID().slice(0, 8)}` });
  return team.id;
}

async function makeAccount(roleId: string, teamId: string, name = "E2E 줄 종류"): Promise<Account> {
  const email = `e2e-kind-${randomUUID()}@example.test`;
  const { userId, tempPassword } = await createAccount(SYSTEM_VIEWER, { email, name, roleId });
  await assignTeam(SYSTEM_VIEWER, { userId, teamId, effectiveFrom: TODAY });
  return { userId, email, password: tempPassword };
}

// 경영관리 — `projects` 보기 · `projects.adjustment` 쓰기만(`projects` 쓰기 없음). withProjectsWrite면 `projects` 쓰기도 준다(두 권한 보유자).
async function makeAdjuster(teamId: string, withProjectsWrite = false): Promise<Account> {
  const role = await insertTempRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `E2E경영관리-${randomUUID().slice(0, 8)}`, workScope: "company" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects", action: "view", allowed: true });
  if (withProjectsWrite) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects", action: "write", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects.adjustment", action: "write", allowed: true });
  for (const infoItem of ["project.value", "quote.amount", "vendor.value"]) {
    await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: true });
  }
  const account = await makeAccount(role.id, teamId, "E2E 경영관리");
  // 07.3-01: 자금 키 보유자는 경영관리본부 소속이어야 한다(D-7301) — 경영관리팀 발령.
  await placeInFundDivision(account.userId);
  return account;
}

async function login(page: Page, account: Account) {
  await page.goto("/login");
  await page.getByLabel("이메일").fill(account.email);
  await page.getByLabel("비밀번호").fill(account.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

type SeedLine = { itemName: string; unitPrice: number; execution: number; lineKind?: "quote" | "adjustment" | "commission"; majorCategory?: string; quantity?: number; days?: number };

// 줄은 수주중(생성 직후)일 때 도메인 함수로 넣고, 그 뒤 상태를 DB에 둔다(quote-edit-scope.spec.ts와 같은 준비).
// 조정 줄은 시스템 뷰어(모든 권한)로 넣는다 — 줄 순서는 넣은 순서다.
async function makeProject(input: { teamId: string; pmUserId: string; status: string; endDate: string; lines: SeedLine[] }) {
  const client = await insertVendor(SYSTEM_VIEWER, {
    name: `E2E종류거래처-${randomUUID()}`,
    normalizedName: `e2e종류거래처-${randomUUID()}`,
  });
  const name = `E2E종류-${randomUUID().slice(0, 8)}`;
  const created = await createProject(SYSTEM_VIEWER, {
    clientId: client.id,
    teamId: input.teamId,
    pmUserId: input.pmUserId,
    name,
    startDate: addDays(input.endDate, -10),
    endDate: input.endDate,
  });
  const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, created.id);
  if (!revision) throw new Error("1차 차수가 없습니다");
  const [subcategory] = await db.select().from(codeItems).where(and(eq(codeItems.tableKey, "quote_subcategory"), eq(codeItems.active, true), isNull(codeItems.archivedAt))).orderBy(asc(codeItems.sortOrder), asc(codeItems.value)).limit(1);
  if (!subcategory) throw new Error("소분류 코드가 없습니다");
  if (input.lines.length > 0) {
    await saveQuoteLines(SYSTEM_VIEWER, revision.id, {
      rows: input.lines.map((line) => ({
        id: randomUUID(),
        isNew: true as const,
        lineKind: line.lineKind ?? "quote",
        subcategory: line.lineKind === "adjustment" || line.lineKind === "commission" ? "" : subcategory.value,
        itemName: line.itemName,
        quantity: line.quantity ?? 1,
        ...(line.days !== undefined ? { days: line.days } : {}),
        ...(line.majorCategory !== undefined ? { majorCategory: line.majorCategory } : {}),
        unitPrice: { currency: "KRW" as const, amount: line.lineKind === "adjustment" ? 0 : line.unitPrice, fxRate: 1 },
        execution: { currency: "KRW" as const, amount: line.execution, fxRate: 1 },
      })),
    });
  }
  await db.update(projects).set({ status: input.status }).where(eq(projects.id, created.id));
  return { id: created.id, name, clientName: client.name, subcategory };
}

// 일괄 저장(saveProjectLedgerAction)만 — 상세 화면의 섹션 읽기 액션(법인카드 사용 · 참여자, 본문 `{projectId}`)도 같은 머리로 POST하므로
// 그 액션에만 있는 필수 필드 seenStatus로 가른다.
function isSaveAction(request: Request): boolean {
  return request.method() === "POST" && request.headers()["next-action"] !== undefined && (request.postData() ?? "").includes("\"seenStatus\"");
}

function waitForSaveResponse(page: Page) {
  return page.waitForResponse((response) => isSaveAction(response.request()));
}

// 표의 데이터 행(그룹 머리글 행·접힌 줄 제외) — 격자면 gridcell, 읽기 표면 td.
function dataRows(page: Page): Locator {
  return page.getByRole("table", { name: "견적 줄" }).or(page.getByRole("grid", { name: "견적 줄" })).locator("tbody tr:not([class*='groupRow']):not([class*='collapsedRow'])");
}

function cell(page: Page, rowIndex: number, colIndex: number): Locator {
  return dataRows(page).nth(rowIndex).locator("> td").nth(colIndex);
}

function groupHeaders(page: Page): Locator {
  return page.locator("tbody tr[class*='groupRow'] td");
}

const CAP_REASON = "300줄 상한 · 상한은 관리자 설정";
const EMPTY_MESSAGE = "이 프로젝트에 견적 줄이 없습니다";

// 수화 전에 준 포커스는 격자가 받지 못한다 — 그 셀이 탭 정지가 될 때까지 다시 준다(quote-edit-scope.spec.ts와 같다).
async function focusGridCell(target: Locator) {
  await expect(async () => {
    await target.evaluate((element) => (element as HTMLElement).blur());
    await target.focus();
    await expect(target).toHaveAttribute("tabindex", "0", { timeout: 1_000 });
  }).toPass();
}

async function pasteIntoFocusedCell(page: Page, text: string) {
  await page.evaluate((clipboardText) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", clipboardText);
    document.activeElement?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
}

// 조정 줄과 견적 줄이 있는 프로젝트를 담당 PM 또는 경영관리로 연다.
async function openProject(page: Page, input: { as: "pm" | "adjuster"; status: string; endDate: string; lines: SeedLine[] }) {
  const team = await makeTeam();
  const pm = await makeAccount(DEFAULT_ROLE_ID, team);
  const project = await makeProject({ teamId: team, pmUserId: pm.userId, status: input.status, endDate: input.endDate, lines: input.lines });
  await login(page, input.as === "pm" ? pm : await makeAdjuster(team));
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole("heading", { name: project.name })).toBeVisible();
  return project;
}

async function fillLinesBySql(projectId: string, count: number) {
  const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, projectId);
  if (!revision) throw new Error("1차 차수가 없습니다");
  const [subcategory] = await db.select().from(codeItems).where(and(eq(codeItems.tableKey, "quote_subcategory"), eq(codeItems.active, true), isNull(codeItems.archivedAt))).orderBy(asc(codeItems.sortOrder), asc(codeItems.value)).limit(1);
  if (!subcategory) throw new Error("소분류 코드가 없습니다");
  await db.execute(sql`
    INSERT INTO quote_lines (revision_id, sort_order, subcategory, item_name, unit_price_amount_krw, execution_amount_krw, quote_amount_krw, profit_krw)
    SELECT ${revision.id}, g, ${subcategory.value}, '상한 줄 ' || g, 1000, 500, 1000, 500 FROM generate_series(1, ${count}) AS g
  `);
}

test.describe("견적 줄 종류 — 조정 · 견적 외 비용 화면 (04-23, PROJ-02 · D-83 · D-48)", () => {
  test("트레이서 — 조정 권한만 있는 경영관리가 완료 프로젝트에 거래처를 고른 조정 줄을 넣으면 맨 아래 조정 그룹 · 합계 · 목록에 반영된다", async ({ page }) => {
    // 1100 — 합계 행에 차익 합계가 보이는 폭(1024 이상이라 편집 폭이다).
    await page.setViewportSize({ width: 1100, height: 800 });
    const team = await makeTeam();
    const pm = await makeAccount(DEFAULT_ROLE_ID, team);
    const adjuster = await makeAdjuster(team);
    const project = await makeProject({
      teamId: team,
      pmUserId: pm.userId,
      status: "completed",
      endDate: addDays(TODAY, -20),
      lines: [
        { itemName: "완료 가 줄", unitPrice: 100_000, execution: 50_000 },
        { itemName: "완료 나 줄", unitPrice: 200_000, execution: 100_000 },
      ],
    });

    await login(page, adjuster);
    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole("heading", { name: project.name })).toBeVisible();
    await waitForCardUsageSection(page);
    const footer = page.locator("tfoot");
    await expect(footer).toContainText("차익 150,000");

    await page.getByRole("button", { name: "조정 줄 추가" }).click();
    // 새 줄의 실행가 편집기가 열린다.
    const execution = page.getByRole("textbox", { name: "실행가" });
    await expect(execution).toBeFocused();
    await execution.fill("120000");
    await page.keyboard.press("Enter");

    await expect(dataRows(page)).toHaveCount(3);
    await expect(groupHeaders(page).last()).toHaveText("조정");
    const adjustmentRow = 2;
    await expect(cell(page, adjustmentRow, COL.subcategory)).toHaveText("조정");

    await cell(page, adjustmentRow, COL.itemName).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("textbox", { name: "항목", exact: true }).fill("외화 송금 수수료");
    await page.keyboard.press("Enter");

    // B-23 — 조정 권한만 있어도 거래처 목록이 비어 있지 않다.
    await cell(page, adjustmentRow, COL.vendor).focus();
    await page.keyboard.press("Enter");
    const vendorSelect = page.getByRole("combobox", { name: "거래처" });
    await expect(vendorSelect.locator("option", { hasText: project.clientName })).toHaveCount(1);
    await vendorSelect.selectOption({ label: project.clientName });

    const saved = waitForSaveResponse(page);
    await cell(page, adjustmentRow, COL.execution).focus();
    await page.keyboard.press("Control+s");
    await saved;
    await expect(footer.getByText(/저장됨/)).toBeVisible();

    await page.reload();
    // 카드 사용 섹션의 불러오는 중 뼈대에도 tfoot이 있다 — 아래 footer(tfoot)가 한 개로 잡히게 먼저 기다린다.
    await waitForCardUsageSection(page);
    await expect(groupHeaders(page).last()).toHaveText("조정");
    await expect(dataRows(page)).toHaveCount(3);
    await expect(cell(page, adjustmentRow, COL.itemName)).toHaveText("외화 송금 수수료");
    await expect(cell(page, adjustmentRow, COL.vendor)).toHaveText(project.clientName);
    await expect(cell(page, adjustmentRow, COL.execution)).toHaveText("120,000");
    // 실행가 +120,000 → 차익(견적 − 실행가) 150,000 → 30,000.
    await expect(footer).toContainText("차익 30,000");

    await page.goto(`/projects?q=${encodeURIComponent(project.name)}`);
    await expect(
      page.getByRole("region", { name: "합계" }).locator("dt:text-is('실행가') + dd"),
    ).toHaveText("270,000");
  });
  test("PM — 완료 프로젝트의 조정 행이 같은 표 맨 아래 조정 그룹에 보이고 「조정 줄 추가」가 없다(T-04-66)", async ({ page }) => {
    await openProject(page, {
      as: "pm",
      status: "completed",
      endDate: addDays(TODAY, -20),
      lines: [
        { itemName: "완료 견적 줄", unitPrice: 100_000, execution: 50_000 },
        { itemName: "완료 조정 줄", unitPrice: 0, execution: 30_000, lineKind: "adjustment" },
      ],
    });
    await expect(dataRows(page)).toHaveCount(2);
    await expect(groupHeaders(page).last()).toHaveText("조정");
    await expect(cell(page, 1, COL.itemName)).toHaveText("완료 조정 줄");
    await expect(cell(page, 1, COL.execution)).toHaveText("30,000");
    await expect(cell(page, 1, COL.quantity)).toHaveText("—");
    await expect(cell(page, 1, COL.unitPrice)).toHaveText("—");
    await expect(cell(page, 1, COL.quoteAmount)).toHaveText("0");
    await expect(cell(page, 1, COL.status)).toHaveText("—");
    await expect(page.getByRole("button", { name: "조정 줄 추가" })).toHaveCount(0);
  });

  test("PM — 진행 프로젝트의 조정 행(권한 밖 줄)은 Enter·클릭·Delete·Alt+↑↓에 아무 일도 없고 이유 글자·오류 표시가 없다(DR-22 · B-31)", async ({ page }) => {
    await openProject(page, {
      as: "pm",
      status: "in_progress",
      endDate: addDays(TODAY, 10),
      lines: [
        { itemName: "진행 견적 줄", unitPrice: 100_000, execution: 50_000 },
        { itemName: "진행 조정 줄", unitPrice: 0, execution: 70_000, lineKind: "adjustment" },
      ],
    });
    await expect(page.getByRole("grid")).toBeVisible();
    const adjustmentRow = dataRows(page).nth(1);

    await focusGridCell(cell(page, 1, COL.execution));
    await page.keyboard.press("Enter");
    await cell(page, 1, COL.itemName).click();
    await focusGridCell(cell(page, 1, COL.execution));
    await page.keyboard.press("Delete");
    // 견적 줄을 아래로 옮겨도 조정 그룹을 넘지 않는다(고정 그룹).
    await focusGridCell(cell(page, 0, COL.execution));
    await page.keyboard.press("Alt+ArrowDown");
    // 키가 처리된 뒤를 긍정 신호로 잡는다 — 견적 줄 실행가 편집기가 열리고 닫힌 다음에 부정 단언을 한다.
    await focusGridCell(cell(page, 0, COL.execution));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "실행가" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("textbox", { name: "실행가" })).toHaveCount(0);

    await expect(page.getByRole("grid", { name: "견적 줄" }).getByRole("textbox")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(dataRows(page)).toHaveCount(2);
    await expect(cell(page, 0, COL.itemName)).toHaveText("진행 견적 줄");
    await expect(cell(page, 1, COL.itemName)).toHaveText("진행 조정 줄");
    await expect(adjustmentRow.locator("[class*='issueReason']")).toHaveCount(0);
    await expect(adjustmentRow.locator("[aria-invalid='true']")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /일괄 저장 \d/ })).toHaveCount(0);
  });

  test("PM — 정산 붙여넣기는 조정 칸을 건너뛰어 요약에만 세고, 같은 붙여넣기의 정산 잠긴 칸은 이유가 붙은 오류 셀이다(DR-22 · DR-35)", async ({ page }) => {
    await openProject(page, {
      as: "pm",
      status: "settling",
      endDate: addDays(TODAY, -3),
      lines: [
        { itemName: "정산 견적 줄", unitPrice: 100_000, execution: 50_000 },
        { itemName: "정산 조정 줄", unitPrice: 0, execution: 40_000, lineKind: "adjustment" },
      ],
    });
    await focusGridCell(cell(page, 0, COL.quantity));
    await pasteIntoFocusedCell(page, "2\t3000\n4\t5000");

    await expect(cell(page, 0, COL.quantity)).toHaveAttribute("aria-invalid", "true");
    await expect(cell(page, 0, COL.quantity)).toContainText("정산 · 실행가와 새 줄만");
    await expect(cell(page, 1, COL.quantity)).not.toHaveAttribute("aria-invalid", "true");
    await expect(cell(page, 1, COL.unitPrice)).not.toHaveAttribute("aria-invalid", "true");
    await expect(cell(page, 1, COL.quantity)).toHaveText("—");
    await expect(cell(page, 1, COL.execution)).toHaveText("40,000");
    await expect(dataRows(page).nth(1).locator("[class*='issueReason']")).toHaveCount(0);
    await expect(page.locator("tfoot")).toContainText("조정 줄 2칸 건너뜀");
  });

  test("경영관리 — 조정 행 Delete는 확인 창 없이 `삭제 예정` + 되돌리기이고, 저장하면 보관함에 견적 줄로 간다(07.2-12 D-7238)", async ({ page }) => {
    const itemName = `삭제할 조정 줄 ${randomUUID().slice(0, 6)}`;
    await openProject(page, {
      as: "adjuster",
      status: "in_progress",
      endDate: addDays(TODAY, 10),
      lines: [
        { itemName: "남는 견적 줄", unitPrice: 100_000, execution: 50_000 },
        { itemName, unitPrice: 0, execution: 45_000, lineKind: "adjustment" },
      ],
    });
    const trigger = cell(page, 1, COL.execution);
    await focusGridCell(trigger);
    await page.keyboard.press("Delete");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    const itemCell = cell(page, 1, COL.itemName);
    await expect(itemCell).toContainText("삭제 예정");
    await expect(itemCell.getByText(itemName, { exact: true })).toHaveCSS("text-decoration-line", "line-through");
    await expect(itemCell.getByRole("button", { name: `${itemName} 삭제 되돌리기` })).toHaveCount(1);
    await expect(trigger).toBeFocused();

    await expect(page.getByRole("button", { name: /일괄 저장 1/ })).toBeVisible();
    const saved = waitForSaveResponse(page);
    await page.getByRole("button", { name: /일괄 저장 1/ }).click();
    await saved;
    await expect(dataRows(page)).toHaveCount(1);
    await expect(page.locator("tfoot").getByText(/저장됨/)).toBeVisible();

    const archived = await listArchive(SYSTEM_VIEWER);
    expect(archived.find((entry) => entry.name === itemName)?.label).toBe("견적 줄");
  });

  test("경영관리 — 줄 수가 상한(300)이면 「조정 줄 추가」가 aria-disabled이고 상한 이유를 aria-describedby로 가리킨다", async ({ page }) => {
    const team = await makeTeam();
    const pm = await makeAccount(DEFAULT_ROLE_ID, team);
    const project = await makeProject({ teamId: team, pmUserId: pm.userId, status: "completed", endDate: addDays(TODAY, -20), lines: [] });
    await fillLinesBySql(project.id, 300);
    await login(page, await makeAdjuster(team));
    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole("heading", { name: project.name })).toBeVisible();

    const addButton = page.getByRole("button", { name: "조정 줄 추가" });
    await expect(addButton).toHaveAttribute("aria-disabled", "true");
    const reason = page.getByText(CAP_REASON, { exact: true });
    await expect(reason).toBeVisible();
    const reasonId = await reason.getAttribute("id");
    expect(reasonId).toBeTruthy();
    expect((await addButton.getAttribute("aria-describedby"))?.split(" ")).toContain(reasonId);
  });

  test("`projects` 쓰기와 조정 권한을 함께 가진 사람 — 줄 수 상한(300)에서 「줄 추가」·「조정 줄 추가」가 둘 다 aria-disabled이고 상한 이유 한 줄을 함께 가리킨다(04-23 검토 S-3)", async ({ page }) => {
    const team = await makeTeam();
    const both = await makeAdjuster(team, true);
    const project = await makeProject({ teamId: team, pmUserId: both.userId, status: "in_progress", endDate: addDays(TODAY, 10), lines: [] });
    await fillLinesBySql(project.id, 300);
    await login(page, both);
    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole("heading", { name: project.name })).toBeVisible();

    const reason = page.getByText(CAP_REASON, { exact: true });
    await expect(reason).toHaveCount(1);
    const reasonId = await reason.getAttribute("id");
    expect(reasonId).toBeTruthy();
    for (const name of ["줄 추가", "조정 줄 추가"]) {
      const button = page.getByRole("button", { name, exact: true });
      await expect(button).toHaveAttribute("aria-disabled", "true");
      expect((await button.getAttribute("aria-describedby"))?.split(" ")).toContain(reasonId);
    }
    await expect(page.getByRole("button", { name: "견적 외 비용 줄 추가" })).toHaveCount(0);
  });

  test("경영관리 — 0줄 완료 표의 EMPTY는 1000에서 사실만, 1280에서 「조정 줄 추가」이고 누르면 조정 줄 실행가 칸이 열린다", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    await openProject(page, { as: "adjuster", status: "completed", endDate: addDays(TODAY, -20), lines: [] });
    await expect(page.getByText(EMPTY_MESSAGE)).toBeVisible();
    await expect(page.getByRole("button", { name: "조정 줄 추가" })).toHaveCount(0);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "조정 줄 추가" }).click();
    await expect(page.getByRole("textbox", { name: "실행가" })).toBeFocused();
    await expect(groupHeaders(page).last()).toHaveText("조정");
    // 조정 행이 편집 셀인 격자 — 완료 표 위 잠김 줄이 나타난다(P0).
    await expect(page.getByText("완료 · 견적 줄 잠김", { exact: true })).toBeVisible();
  });

  test("경영관리 — 저장 안 한 새 조정 줄을 새로 고친 뒤 「복원」하면 조정 그룹에 조정 줄로 돌아온다", async ({ page }) => {
    await openProject(page, {
      as: "adjuster",
      status: "completed",
      endDate: addDays(TODAY, -20),
      lines: [{ itemName: "복원 견적 줄", unitPrice: 100_000, execution: 50_000 }],
    });
    await page.getByRole("button", { name: "조정 줄 추가" }).click();
    await page.getByRole("textbox", { name: "실행가" }).fill("88000");
    await page.keyboard.press("Enter");
    await expect(cell(page, 1, COL.execution)).toHaveText("88,000");

    await page.reload();
    await page.getByRole("button", { name: "복원" }).click();
    await expect(dataRows(page)).toHaveCount(2);
    await expect(groupHeaders(page).last()).toHaveText("조정");
    await expect(cell(page, 1, COL.subcategory)).toHaveText("조정");
    await expect(cell(page, 1, COL.execution)).toHaveText("88,000");
  });
  test("PM — 진행에서 「견적 외 비용 줄 추가」로 만든 줄은 견적 외 비용 그룹 · 견적가 0 · 실행가 −50,000으로 저장되고, 복제해도 같은 그룹이다(D-48)", async ({ page }) => {
    await openProject(page, {
      as: "pm",
      status: "in_progress",
      endDate: addDays(TODAY, 10),
      lines: [{ itemName: "진행 견적 줄", unitPrice: 100_000, execution: 50_000 }],
    });
    await page.getByRole("button", { name: "견적 외 비용 줄 추가" }).click();
    // 새 줄의 항목 칸이 열린다.
    const itemInput = page.getByRole("textbox", { name: "항목", exact: true });
    await expect(itemInput).toBeFocused();
    await itemInput.fill("현장 식대 환급");
    await page.keyboard.press("Enter");
    await expect(groupHeaders(page).last()).toHaveText("견적 외 비용");
    await expect(cell(page, 1, COL.subcategory)).toHaveText("견적 외 비용");
    await expect(cell(page, 1, COL.quantity)).toHaveText("—");
    await expect(cell(page, 1, COL.unitPrice)).toHaveText("—");
    await expect(cell(page, 1, COL.quantity)).toHaveAttribute("aria-readonly", "true");

    await focusGridCell(cell(page, 1, COL.execution));
    await page.keyboard.press("Enter");
    await page.getByRole("textbox", { name: "실행가" }).fill("-50000");
    await page.keyboard.press("Enter");

    const saved = waitForSaveResponse(page);
    await focusGridCell(cell(page, 1, COL.execution));
    await page.keyboard.press("Control+s");
    await saved;
    await expect(page.locator("tfoot").getByText(/저장됨/)).toBeVisible();

    await page.reload();
    await expect(groupHeaders(page).last()).toHaveText("견적 외 비용");
    await expect(cell(page, 1, COL.itemName)).toHaveText("현장 식대 환급");
    await expect(cell(page, 1, COL.quoteAmount)).toHaveText("0");
    await expect(cell(page, 1, COL.execution)).toHaveText("-50,000");

    // 복제(Ctrl+D)도 견적 외 비용 줄이다.
    await focusGridCell(cell(page, 1, COL.execution));
    await page.keyboard.press("Control+d");
    await expect(dataRows(page)).toHaveCount(3);
    await expect(groupHeaders(page)).toHaveCount(2);
    await expect(cell(page, 2, COL.subcategory)).toHaveText("견적 외 비용");
  });

  test("PM — 정산에서도 「견적 외 비용 줄 추가」가 있고 만든 줄은 수량·단가 「—」 · 실행가 −30,000으로 저장된다(사용자 D10·D12)", async ({ page }) => {
    await openProject(page, {
      as: "pm",
      status: "settling",
      endDate: addDays(TODAY, -3),
      lines: [{ itemName: "정산 견적 줄", unitPrice: 100_000, execution: 50_000 }],
    });
    await page.getByRole("button", { name: "견적 외 비용 줄 추가" }).click();
    await page.getByRole("textbox", { name: "항목", exact: true }).fill("정산 추가 비용");
    await page.keyboard.press("Enter");
    await expect(cell(page, 1, COL.quantity)).toHaveText("—");
    await expect(cell(page, 1, COL.unitPrice)).toHaveText("—");
    await focusGridCell(cell(page, 1, COL.execution));
    await page.keyboard.press("Enter");
    await page.getByRole("textbox", { name: "실행가" }).fill("-30000");
    await page.keyboard.press("Enter");

    const saved = waitForSaveResponse(page);
    await focusGridCell(cell(page, 1, COL.execution));
    await page.keyboard.press("Control+s");
    await saved;
    await expect(page.locator("tfoot").getByText(/저장됨/)).toBeVisible();

    await page.reload();
    await expect(groupHeaders(page).last()).toHaveText("견적 외 비용");
    await expect(cell(page, 1, COL.execution)).toHaveText("-30,000");
    await expect(cell(page, 1, COL.quoteAmount)).toHaveText("0");
  });

  test("PM — 완료 프로젝트에는 「견적 외 비용 줄 추가」가 없다", async ({ page }) => {
    await openProject(page, {
      as: "pm",
      status: "completed",
      endDate: addDays(TODAY, -20),
      lines: [{ itemName: "완료 견적 줄", unitPrice: 100_000, execution: 50_000 }],
    });
    await expect(dataRows(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "견적 외 비용 줄 추가" })).toHaveCount(0);
  });

  test("소분류 칸을 편집하는 동안 고른 소분류의 코드표 설명이 셀 아래 한 줄로 보이고, 편집을 끝내면 사라진다(D-93)", async ({ page }) => {
    const team = await makeTeam();
    const pm = await makeAccount(DEFAULT_ROLE_ID, team);
    const project = await makeProject({
      teamId: team,
      pmUserId: pm.userId,
      status: "in_progress",
      endDate: addDays(TODAY, 10),
      lines: [{ itemName: "설명 견적 줄", unitPrice: 100_000, execution: 50_000 }],
    });
    const description = project.subcategory.description;
    expect(description).toBeTruthy();
    await login(page, pm);
    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole("heading", { name: project.name })).toBeVisible();

    await expect(page.getByText(description ?? "", { exact: true })).toHaveCount(0);
    await focusGridCell(cell(page, 0, COL.subcategory));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("combobox", { name: "소분류" })).toBeVisible();
    await expect(cell(page, 0, COL.subcategory).getByText(description ?? "", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("combobox", { name: "소분류" })).toHaveCount(0);
    await expect(page.getByText(description ?? "", { exact: true })).toHaveCount(0);
  });
});

// 07.2-06 PU3(D-7222 · D-7221) — 수수료 줄: 3차 「수수료 줄 추가」 · 그룹 「수수료」 · 거래처 · 실행가 「—」 · 저장 견적가 = 단가.
test.describe("수수료 줄 (07.2-06, D-7222)", () => {
  test("PM — 진행에서 「수수료 줄 추가」로 만든 줄은 수수료 그룹 · 거래처 · 실행가 「—」 · 단가 300,000이 견적가 300,000으로 저장된다", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openProject(page, {
      as: "pm",
      status: "in_progress",
      endDate: addDays(TODAY, 10),
      lines: [{ itemName: "수수료 견적 줄", unitPrice: 100_000, execution: 50_000 }],
    });
    await expect(page.getByRole("button", { name: "수수료 줄 추가" })).toHaveClass(/tertiary/);
    await page.getByRole("button", { name: "수수료 줄 추가" }).click();
    const itemInput = page.getByRole("textbox", { name: "항목", exact: true });
    await expect(itemInput).toBeFocused();
    await itemInput.fill("대행 수수료");
    await page.keyboard.press("Enter");
    await expect(groupHeaders(page).last()).toHaveText("수수료");
    await expect(cell(page, 1, COL.vendor)).toHaveText("—");
    await expect(cell(page, 1, COL.execution)).toHaveText("—");
    await expect(cell(page, 1, COL.vendor)).toHaveAttribute("aria-readonly", "true");
    await expect(cell(page, 1, COL.execution)).toHaveAttribute("aria-readonly", "true");

    await focusGridCell(cell(page, 1, COL.unitPrice));
    await page.keyboard.press("Enter");
    await page.getByRole("textbox", { name: "단가", exact: true }).fill("300000");
    await page.keyboard.press("Enter");

    const saved = waitForSaveResponse(page);
    await focusGridCell(cell(page, 1, COL.unitPrice));
    await page.keyboard.press("Control+s");
    await saved;
    await expect(page.locator("tfoot").getByText(/저장됨/)).toBeVisible();

    await page.reload();
    await expect(groupHeaders(page).last()).toHaveText("수수료");
    await expect(cell(page, 1, COL.itemName)).toHaveText("대행 수수료");
    await expect(cell(page, 1, COL.quoteAmount)).toHaveText("300,000");
    await expect(cell(page, 1, COL.execution)).toHaveText("—");
  });

  test("PM — 고객 승인 차수에는 「수수료 줄 추가」 버튼이 DOM에 없다", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const team = await makeTeam();
    const pm = await makeAccount(DEFAULT_ROLE_ID, team);
    const project = await makeProject({ teamId: team, pmUserId: pm.userId, status: "in_progress", endDate: addDays(TODAY, 10), lines: [{ itemName: "승인 견적 줄", unitPrice: 100_000, execution: 50_000 }] });
    const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
    if (!revision) throw new Error("1차 차수가 없습니다");
    const seen = await readApprovalBasis(SYSTEM_VIEWER, revision.id);
    await setCustomerApproval({ id: pm.userId, roleId: DEFAULT_ROLE_ID }, revision.id, { approvalBasis: "verbal", approvedOn: TODAY, seenTotalKrw: seen.totalKrw, contentToken: seen.contentToken });
    await login(page, pm);
    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole("heading", { name: project.name })).toBeVisible();
    await expect(dataRows(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "수수료 줄 추가" })).toHaveCount(0);
  });
});

// 07.2-06 PU3(D-7223 · UI-SPEC S5) — 「계산」 옆 패널: 율 · 기준 → 기준 합 · 수수료 → 금액 채우기(율은 저장하지 않는다).
test.describe("수수료 계산 패널 (07.2-06, D-7223)", () => {
  // 견적 합 1.2조(금액 칸 상한 밖) 프로젝트는 범위 막힘 테스트에만 필요하다 — 남기면 같은 DB를 쓰는 다른 화면 스펙(mobile-320 /pnl 폰 목록)에
  // 13자리 수익금이 서서 문서가 넘친다. 끝나면(실패해도) 그 견적 줄을 지운다.
  const overCapProjects: string[] = [];
  test.afterEach(async () => {
    for (const projectId of overCapProjects.splice(0)) {
      await db.delete(quoteLines).where(inArray(quoteLines.revisionId, db.select({ id: quoteRevisions.id }).from(quoteRevisions).where(eq(quoteRevisions.projectId, projectId))));
    }
  });

  // 샘플(시트1 H116-H118) 꼴 — Venue 합 10,000,000(2 × 1,000,000 × 3일 + 4,000,000) · Agency 5,000,000.
  const SAMPLE_LINES: SeedLine[] = [
    { itemName: "계산 Venue 대관", unitPrice: 1_000_000, execution: 0, majorCategory: "Venue", quantity: 2, days: 3 },
    { itemName: "계산 Venue 장비", unitPrice: 4_000_000, execution: 0, majorCategory: "Venue" },
    { itemName: "계산 Agency 운영", unitPrice: 5_000_000, execution: 0, majorCategory: "Agency" },
    { itemName: "Venue Commission", unitPrice: 0, execution: 0, lineKind: "commission" },
  ];

  function commissionRow(page: Page): Locator {
    return dataRows(page).filter({ hasText: "Venue Commission" });
  }

  test("1280 — 「계산」 → 율 5 · Venue만 → 기준 합 · 수수료 → 금액 채우기 → 단가 · 고객 비고 · 포커스 · 저장 뒤 견적가, 율은 저장하지 않는다", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const project = await openProject(page, { as: "pm", status: "in_progress", endDate: addDays(TODAY, 10), lines: SAMPLE_LINES });
    const row = commissionRow(page);
    await row.getByRole("button", { name: "계산", exact: true }).click();

    const panel = page.getByRole("dialog", { name: "수수료 계산" });
    await expect(panel).toBeVisible();
    // 패널이 열린 동안 뒤 표는 inert(네이티브 모달).
    await expect(page.locator("dialog:modal")).toHaveCount(1);
    const rate = panel.getByRole("textbox", { name: "율(%)" });
    await expect(rate).toBeFocused();
    const fill = panel.getByRole("button", { name: /금액 채우기/ });
    await expect(fill).toHaveAttribute("aria-disabled", "true");
    await expect(panel.getByText("율 없음 · 율 적기")).toBeVisible();

    await rate.fill("5");
    await panel.getByRole("combobox", { name: "기준" }).selectOption({ label: "Venue만" });
    await expect(panel.getByText("기준 합 10,000,000 · 수수료 500,000")).toBeVisible();
    await expect(fill).not.toHaveAttribute("aria-disabled", "true");
    await fill.click();

    await expect(panel).toHaveCount(0);
    const unitPriceCell = row.locator("> td").nth(COL.unitPrice);
    await expect(unitPriceCell).toHaveText("500,000");
    await expect(unitPriceCell).toBeFocused();
    await expect(row.locator("> td").nth(12)).toHaveText("5%");

    const saved = waitForSaveResponse(page);
    await page.keyboard.press("Control+s");
    await saved;
    await expect(page.locator("tfoot").getByText(/저장됨/)).toBeVisible();
    await page.reload();
    await expect(commissionRow(page).locator("> td").nth(COL.quoteAmount)).toHaveText("500,000");

    const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
    if (!revision) throw new Error("1차 차수가 없습니다");
    const [stored] = await db.select().from(quoteLines).where(and(eq(quoteLines.revisionId, revision.id), eq(quoteLines.lineKind, "commission")));
    if (!stored) throw new Error("수수료 줄이 없습니다");
    expect(stored.unitPriceAmountKrw).toBe(500_000);
    expect(stored.clientRemark).toBe("5%");
    // 율은 어디에도 저장하지 않는다 — 줄 칸에 율 · 수수료 칸이 없다.
    expect(Object.keys(stored).filter((key) => /commission|^rate$/i.test(key))).toEqual([]);
  });

  test("1280 — Esc로 닫으면 단가 그대로 · 포커스는 그 줄 단가 칸 · 숫자 아닌 율은 칸 아래 오류", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openProject(page, { as: "pm", status: "in_progress", endDate: addDays(TODAY, 10), lines: SAMPLE_LINES });
    const row = commissionRow(page);
    await row.getByRole("button", { name: "계산", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "수수료 계산" });
    await panel.getByRole("textbox", { name: "율(%)" }).fill("오");
    await expect(panel.getByText("숫자 아님 · 5처럼")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    const unitPriceCell = row.locator("> td").nth(COL.unitPrice);
    await expect(unitPriceCell).toHaveText("0");
    await expect(unitPriceCell).toBeFocused();
  });

  test("수수료 패널 범위 밖이면 막힘 한 줄 · 채우기 막힘", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // 저장된 줄 — 견적가 합 1,200,000,000,000 × 율 100은 금액 칸 범위 밖이다.
    const savedLines: SeedLine[] = [
      { itemName: "범위 큰 줄 하나", unitPrice: 600_000_000_000, execution: 0 },
      { itemName: "범위 큰 줄 둘", unitPrice: 600_000_000_000, execution: 0 },
      { itemName: "Venue Commission", unitPrice: 0, execution: 0, lineKind: "commission" },
    ];
    overCapProjects.push((await openProject(page, { as: "pm", status: "in_progress", endDate: addDays(TODAY, 10), lines: savedLines })).id);
    await commissionRow(page).getByRole("button", { name: "계산", exact: true }).click();
    let panel = page.getByRole("dialog", { name: "수수료 계산" });
    await panel.getByRole("textbox", { name: "율(%)" }).fill("100");
    await expect(panel.getByText(KRW_RANGE_MESSAGE)).toBeVisible();
    await expect(panel.getByRole("button", { name: /금액 채우기/ })).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole("table", { name: "견적 줄" }).or(page.getByRole("grid", { name: "견적 줄" }))).toBeVisible();

    // 저장 전 편집 줄 — 수량 1 → 2(저장하지 않음) × 단가 999,999,999,999.
    const editedLines: SeedLine[] = [
      { itemName: "편집 큰 줄", unitPrice: 999_999_999_999, execution: 0 },
      { itemName: "Venue Commission", unitPrice: 0, execution: 0, lineKind: "commission" },
    ];
    await openProject(page, { as: "pm", status: "in_progress", endDate: addDays(TODAY, 10), lines: editedLines });
    const quantityCell = dataRows(page).filter({ hasText: "편집 큰 줄" }).locator("> td").nth(COL.quantity);
    await focusGridCell(quantityCell);
    await pasteIntoFocusedCell(page, "2");
    await expect(quantityCell).toHaveText("2");
    await commissionRow(page).getByRole("button", { name: "계산", exact: true }).click();
    panel = page.getByRole("dialog", { name: "수수료 계산" });
    await panel.getByRole("textbox", { name: "율(%)" }).fill("5");
    await expect(panel.getByText(KRW_RANGE_MESSAGE)).toBeVisible();
    await expect(panel.getByRole("button", { name: /금액 채우기/ })).toHaveAttribute("aria-disabled", "true");
  });

  test("수수료 율 값 바꾸면 결과 바뀜", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openProject(page, { as: "pm", status: "in_progress", endDate: addDays(TODAY, 10), lines: SAMPLE_LINES });
    // 기준 「전체」 = 2 × 1,000,000 × 3일 + 4,000,000 + 5,000,000 = 15,000,000 — 수수료는 기준 × 율 ÷ 100으로 따로 센다.
    const base = 2 * 1_000_000 * 3 + 4_000_000 + 5_000_000;
    for (const ratePercent of [5, 10]) {
      await commissionRow(page).getByRole("button", { name: "계산", exact: true }).click();
      const panel = page.getByRole("dialog", { name: "수수료 계산" });
      await panel.getByRole("textbox", { name: "율(%)" }).fill(String(ratePercent));
      await panel.getByRole("button", { name: /금액 채우기/ }).click();
      await expect(panel).toHaveCount(0);
      const saved = waitForSaveResponse(page);
      await page.keyboard.press("Control+s");
      await saved;
      await expect(page.locator("tfoot").getByText(/저장됨/)).toBeVisible();
      await page.reload();
      const expected = (base * ratePercent) / 100;
      await expect(commissionRow(page).locator("> td").nth(COL.unitPrice)).toHaveText(expected.toLocaleString("en-US"));
    }
  });

  // DC-5(조건부) 판정 — 새 열 셋 · 수수료 줄 · 행동 열이 선 견적 표가 1280(레일 기본) · 1024 · 768에서 표 본문 폭을 넘지 않고 문서도 가로로 넘치지 않는다.
  test("DC-5 실측 — 1280 · 1024 · 768에서 견적 표 폭 ≤ 본문 폭 · 문서 가로 넘침 없음", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const lines: SeedLine[] = SAMPLE_LINES.map((line) => ({ ...line, itemName: `${line.itemName} 고객 안내용 긴 항목 이름` }));
    await openProject(page, { as: "pm", status: "in_progress", endDate: addDays(TODAY, 10), lines });
    for (const width of [1280, 1024, 768]) {
      await page.setViewportSize({ width, height: 900 });
      const table = page.getByRole("grid", { name: "견적 줄" }).or(page.getByRole("table", { name: "견적 줄" }));
      await expect(table).toBeVisible();
      const measured = await measureLocator(table, (element) => ({
        table: Math.ceil(element.getBoundingClientRect().width),
        body: element.parentElement?.clientWidth ?? 0,
        docScroll: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      console.log(`DC-5 ${width}: table ${measured.table} · body ${measured.body} · doc ${measured.docScroll}/${measured.viewport}`);
      expect(measured.table).toBeLessThanOrEqual(measured.body);
      expect(measured.docScroll).toBeLessThanOrEqual(measured.viewport);
    }
  });

  for (const width of [768, 375]) {
    test(`${width} — 「계산」이 DOM에 없다`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openProject(page, { as: "pm", status: "in_progress", endDate: addDays(TODAY, 10), lines: SAMPLE_LINES });
      await expect(page.getByText("Venue Commission").first()).toBeAttached();
      await expect(page.getByRole("button", { name: "계산", exact: true })).toHaveCount(0);
    });
  }
});
