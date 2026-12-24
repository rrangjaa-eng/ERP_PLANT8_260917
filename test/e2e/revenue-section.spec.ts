import { randomUUID } from "node:crypto";
import { placeInFundDivision } from "@/test/integration/fixtures/fund-scope";
import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { createFixtureUser } from "./fixtures";
import { createAccount } from "@/domain/auth/accounts";
import { assignTeam, createOrgUnit, createTeam } from "@/domain/org";
import { createProject } from "@/domain/projects";
import { getCurrentQuoteRevision, saveQuoteLines } from "@/domain/quotes/lines";
import { db } from "@/db/client";
import { codeItems, projects, quoteLines, quoteRevisions, revenueEntries } from "@/db/schema";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { addDays, kstToday } from "@/lib/kst-date";
import { DEFAULT_ROLE_ID } from "@/domain/permissions/roles";
import { insertVendor } from "@/repositories/vendors";
import { insertIssueRequest } from "@/repositories/revenue-issue-requests";
import { KRW_RANGE_UNAVAILABLE } from "@/domain/money";
import { listPermissions, listVisibility, upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertTempRole } from "./temp-roles";
import { saveRevenue, type MoneyInputDto } from "@/domain/revenue";
import { saveProjectLedger } from "@/domain/projects/ledger";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { chooseApprovalBasis, openApprovalSheet, submitApproval } from "./project-info-helpers";

import { measureLocator, measurePage } from "./helpers/measure";
// Phase 4 Task 3 ⑤ — 매출 섹션 E2E: 발행·입금 줄(경영관리 쓰기) → 입금 셀 둘째 줄 공급가액 +
// 합계 행 미수 표시 확인 → 기획 PM에게는 두 표가 DOM에 없음(부재, 숨김이
// 아니다). "경영관리"는 SEED_ROLES 5종에 없어 role-ceo에 이 스펙이
// 직접 권한을 부여한다(D-57, domain/permissions/menus.ts 04-02 주석과 같은 결).
// 04-16(D-84) — 계약 금액은 입력 칸이 없고 고객 승인된 현재 차수의 견적 합계다.
async function grantFinanceRole() {
  await upsertPermission(SYSTEM_VIEWER, { roleId: "role-ceo", menu: "projects", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: "role-ceo", menu: "projects.revenue", action: "write", allowed: true });
  await upsertVisibility(SYSTEM_VIEWER, { roleId: "role-ceo", infoItem: "project.value", visible: true });
  await upsertVisibility(SYSTEM_VIEWER, { roleId: "role-ceo", infoItem: "revenue.issued_amount", visible: true });
  await upsertVisibility(SYSTEM_VIEWER, { roleId: "role-ceo", infoItem: "revenue.paid_amount", visible: true });
}

// 04-49 — 경영관리 계정으로 발행 줄 하나를 저장해 둔 프로젝트를 연다(1280).
async function openWithIssuedEntry(page: Page): Promise<string> {
  const today = kstToday(new Date());
  const vendor = await insertVendor(SYSTEM_VIEWER, {
    name: `E2E매출폭규칙-${randomUUID()}`,
    normalizedName: `e2e매출폭규칙-${randomUUID()}`,
  });
  const orgUnit = await createOrgUnit(SYSTEM_VIEWER, { name: `E2E본부-${randomUUID()}` });
  const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: orgUnit.id, name: `E2E팀-${randomUUID().slice(0, 8)}` });
  const pm = await createAccount(SYSTEM_VIEWER, { email: `e2e-rev-${randomUUID()}@example.test`, name: "E2E 매출 PM", roleId: DEFAULT_ROLE_ID });
  await assignTeam(SYSTEM_VIEWER, { userId: pm.userId, teamId: team.id, effectiveFrom: today });
  const project = await createProject(SYSTEM_VIEWER, {
    clientId: vendor.id,
    teamId: team.id,
    pmUserId: pm.userId,
    name: `E2E매출폭-${randomUUID().slice(0, 8)}`,
    startDate: today,
    endDate: addDays(today, 10),
  });
  await grantFinanceRole();
  const finance = await createFixtureUser({ roleId: "role-ceo" });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/login");
  await page.getByLabel("이메일").fill(finance.email);
  await page.getByLabel("비밀번호").fill(finance.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
  const projectUrl = `/projects/${project.id}`;
  await page.goto(projectUrl);
  await page.getByRole("button", { name: "발행 줄 추가" }).click();
  await page.getByLabel("발행일").fill("2026-09-01");
  await page.getByLabel("발행액").fill("3000000");
  await page.getByRole("button", { name: /일괄 저장/ }).click();
  await expect(page.getByText("바뀐 칸 없음", { exact: true })).toBeVisible();
  return projectUrl;
}

function isServerAction(request: { method: () => string; headers: () => Record<string, string> }) {
  return request.method() === "POST" && request.headers()["next-action"] !== undefined;
}

// 04-16 — 계약 금액 한 줄(KvList)의 값 칸.
function contractValue(page: Page) {
  return page.locator("dt", { hasText: /^계약 금액$/ }).locator("xpath=following-sibling::dd[1]");
}

// 04-16 Task 3 — 매출 섹션과 캡션으로 찾은 표(읽기 표·격자 공통).
function revenueSection(page: Page) {
  return page.locator("section", { has: page.getByRole("heading", { name: "매출", exact: true }) });
}

function revenueTable(page: Page, caption: "발행 줄" | "입금 줄") {
  return page.locator("table", { has: page.locator("caption", { hasText: new RegExp(`^${caption}$`) }) });
}

const krw = (amount: number): MoneyInputDto => ({ currency: "KRW", amount, fxRate: 1 });
const FOREIGN_PAID: MoneyInputDto = { currency: "USD", amount: 4400, fxRate: 1318.1818 };

type SeedEntry = { entryDate: string; amount: MoneyInputDto; note?: string };

// 04-16 Task 3 — 담당 PM 계정·프로젝트·견적 줄·발행·입금 줄을 도메인으로 심는다(화면 입력은 04-41 범위).
async function seedRevenueProject(opts: {
  pmRoleId?: string;
  /** 07.3-01: 매출 정산 쓰기(자금 키)를 가진 PM 계급이면 PM을 경영관리본부 소속으로(D-7301). */
  fundDivision?: boolean;
  quoteAmounts?: number[];
  issued?: SeedEntry[];
  paid?: SeedEntry[];
}): Promise<{ projectUrl: string; email: string; password: string }> {
  const today = kstToday(new Date());
  const vendor = await insertVendor(SYSTEM_VIEWER, { name: `E2E매출표-${randomUUID()}`, normalizedName: `e2e매출표-${randomUUID()}` });
  const orgUnit = await createOrgUnit(SYSTEM_VIEWER, { name: `E2E본부-${randomUUID()}` });
  const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: orgUnit.id, name: `E2E팀-${randomUUID().slice(0, 8)}` });
  const email = `e2e-rev-table-${randomUUID()}@example.test`;
  const pm = await createAccount(SYSTEM_VIEWER, { email, name: "E2E 매출표 PM", roleId: opts.pmRoleId ?? DEFAULT_ROLE_ID });
  await assignTeam(SYSTEM_VIEWER, { userId: pm.userId, teamId: team.id, effectiveFrom: today });
  const project = await createProject(SYSTEM_VIEWER, {
    clientId: vendor.id,
    teamId: team.id,
    pmUserId: pm.userId,
    name: `E2E매출표-${randomUUID().slice(0, 8)}`,
    startDate: today,
    endDate: addDays(today, 10),
  });
  if (opts.quoteAmounts && opts.quoteAmounts.length > 0) {
    const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
    if (!revision) throw new Error("1차 차수가 없습니다");
    const [subcategory] = await db.select().from(codeItems).where(and(eq(codeItems.tableKey, "quote_subcategory"), eq(codeItems.active, true), isNull(codeItems.archivedAt))).orderBy(asc(codeItems.sortOrder), asc(codeItems.value)).limit(1);
    if (!subcategory) throw new Error("소분류 코드가 없습니다");
    await saveQuoteLines(SYSTEM_VIEWER, revision.id, {
      rows: opts.quoteAmounts.map((amount, index) => ({
        id: randomUUID(),
        isNew: true as const,
        lineKind: "quote" as const,
        subcategory: subcategory.value,
        itemName: `매출표 줄 ${index + 1}`,
        quantity: 1,
        unitPrice: krw(amount),
        execution: krw(0),
      })),
    });
  }
  if (opts.issued || opts.paid) {
    await saveRevenue(SYSTEM_VIEWER, project.id, { issuedEntries: opts.issued, paidEntries: opts.paid });
  }
  if (opts.fundDivision) await placeInFundDivision(pm.userId);
  return { projectUrl: `/projects/${project.id}`, email, password: pm.tempPassword };
}

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

async function cssColor(page: Page, token: string): Promise<string> {
  return page.evaluate((value) => {
    const probe = document.createElement("span");
    probe.style.color = value;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, `var(${token})`);
}

test.describe("계약 금액 — 고객 승인된 현재 차수 합계 (04-16 Task 1 · D-84)", () => {
  test("입력 칸이 없고, 승인 전 `—` · 승인 뒤 견적 합계 · 새 차수 뒤 `—` + `2차 고객 승인 전`", async ({ page }) => {
    const today = kstToday(new Date());
    const vendor = await insertVendor(SYSTEM_VIEWER, { name: `E2E계약파생-${randomUUID()}`, normalizedName: `e2e계약파생-${randomUUID()}` });
    const orgUnit = await createOrgUnit(SYSTEM_VIEWER, { name: `E2E본부-${randomUUID()}` });
    const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: orgUnit.id, name: `E2E팀-${randomUUID().slice(0, 8)}` });
    const email = `e2e-contract-${randomUUID()}@example.test`;
    const pm = await createAccount(SYSTEM_VIEWER, { email, name: "E2E 계약 PM", roleId: DEFAULT_ROLE_ID });
    await assignTeam(SYSTEM_VIEWER, { userId: pm.userId, teamId: team.id, effectiveFrom: today });
    const project = await createProject(SYSTEM_VIEWER, { clientId: vendor.id, teamId: team.id, pmUserId: pm.userId, name: `E2E계약-${randomUUID().slice(0, 8)}` });
    const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
    if (!revision) throw new Error("1차 차수가 없습니다");
    const [subcategory] = await db.select().from(codeItems).where(and(eq(codeItems.tableKey, "quote_subcategory"), eq(codeItems.active, true), isNull(codeItems.archivedAt))).orderBy(asc(codeItems.sortOrder), asc(codeItems.value)).limit(1);
    if (!subcategory) throw new Error("소분류 코드가 없습니다");
    await saveQuoteLines(SYSTEM_VIEWER, revision.id, {
      rows: [1_000_000, 500_000].map((amount, index) => ({
        id: randomUUID(),
        isNew: true as const,
        lineKind: "quote" as const,
        subcategory: subcategory.value,
        itemName: `계약 줄 ${index + 1}`,
        quantity: 1,
        unitPrice: { currency: "KRW" as const, amount, fxRate: 1 },
        execution: { currency: "KRW" as const, amount: 0, fxRate: 1 },
      })),
    });

    await page.goto("/login");
    await page.getByLabel("이메일").fill(email);
    await page.getByLabel("비밀번호").fill(pm.tempPassword);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await page.goto(`/projects/${project.id}`);

    await expect(contractValue(page)).toContainText("—");
    await expect(contractValue(page)).toContainText("1차 고객 승인 전");
    await expect(page.getByRole("textbox", { name: "계약 금액" })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "계약 금액 통화" })).toHaveCount(0);

    const approval = await openApprovalSheet(page);
    await chooseApprovalBasis(approval, "verbal");
    await submitApproval(page, approval.getByRole("button", { name: /^승인 표시/ }));
    await expect(approval).toBeHidden();

    await expect(contractValue(page)).toContainText("1,500,000");
    await expect(contractValue(page)).toContainText("부가세 10% 150,000 · 합계 1,650,000 · 1차 고객 승인 합계");

    await page.getByRole("button", { name: "복사해 새 차수" }).click();
    const newRevision = page.getByRole("dialog", { name: "복사해 새 차수" });
    await expect(newRevision).toBeVisible();
    const created = page.waitForResponse((response) => isServerAction(response.request()));
    await newRevision.getByRole("button", { name: /새 차수 만들기/ }).click();
    await created;
    await expect(page.getByText(`${project.number} · 상세 견적 2차`, { exact: true })).toBeVisible();

    await expect(contractValue(page)).toContainText("—");
    await expect(contractValue(page)).toContainText("2차 고객 승인 전");
    await expect(contractValue(page)).not.toContainText("1,500,000");
  });
});

test.describe("매출 섹션 (Phase 4 Task 3)", () => {
  test("발행·입금(경영관리) → 미수 표시 → PM에게는 발행 읽기 표만 있고 입금 표·미수는 부재(D-85)", async ({ page }) => {
    const vendor = await insertVendor(SYSTEM_VIEWER, {
      name: `E2E매출클라이언트-${Date.now()}`,
      normalizedName: `e2e매출클라이언트-${Date.now()}`,
    });
    const pm = await createFixtureUser({ roleId: DEFAULT_ROLE_ID, withTeam: true });
    await grantFinanceRole();
    const finance = await createFixtureUser({ roleId: "role-ceo" });

    // PM: 프로젝트 등록
    await page.goto("/login");
    await page.getByLabel("이메일").fill(pm.email);
    await page.getByLabel("비밀번호").fill(pm.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto("/projects?new=1");
    await page.getByLabel("클라이언트").selectOption({ label: vendor.name });
    await page.locator("#project-form").getByLabel("팀").selectOption({ index: 1 });
    await page.getByLabel("담당 PM").selectOption({ index: 1 });
    const projectName = `E2E수익섹션-${Date.now()}`;
    await page.getByLabel("프로젝트명").fill(projectName);
    await page.getByRole("button", { name: "프로젝트 등록" }).click();
    await expect(page).toHaveURL(/\/projects\/.+/);
    const projectUrl = page.url();

    // 로그아웃 후 경영관리(role-ceo)로 로그인
    await page.goto("/account");
    await page.getByRole("button", { name: "로그아웃" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("이메일").fill(finance.email);
    await page.getByLabel("비밀번호").fill(finance.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto(projectUrl);
    await page.getByRole("button", { name: "발행 줄 추가" }).click();
    await page.getByLabel("발행일").fill("2026-09-01");
    await page.getByLabel("발행액").fill("10000000");

    await page.getByRole("button", { name: "입금 줄 추가" }).click();
    await page.getByLabel("입금일").fill("2026-09-05");
    await page.getByLabel("입금액").fill("5500000");

    await page.getByRole("button", { name: /일괄 저장/ }).click();

    // 입금 셀 둘째 줄 — 서버가 역산한 공급가액(04-16 P0: `· 서버 계산` 꼬리 없음).
    // 같은 묶음이 폰 접힌 줄(PC에서 숨김)에도 있어 입금 표 주 행으로 좁힌다.
    await expect(revenueTable(page, "입금 줄").locator("tbody tr:not([aria-hidden])").getByText("공급가액 5,000,000", { exact: true })).toBeVisible();
    await expect(revenueSection(page).getByText(/서버 계산/)).toHaveCount(0);
    // 합계 행 — 발행 10,000,000 - 입금 공급가 5,000,000 = 미수 5,000,000.
    const balance = page.getByText("미수 5,000,000");
    await expect(balance).toBeVisible();
    // 04-16 리뷰 S-1 — 미수·초과 입금 글자는 `--status-warning`이다(합계 행의 다른 글자는 `--text-strong`).
    await expect(balance).toHaveCSS("color", await cssColor(page, "--status-warning"));

    // 다시 PM으로 로그인해 같은 화면을 연다 — 04-16(D-85): 발행 표는 읽기 표로 보이고, 입금 표·미수는 DOM에 없다(숨김이 아니라 부재).
    await page.goto("/account");
    await page.getByRole("button", { name: "로그아웃" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("이메일").fill(pm.email);
    await page.getByLabel("비밀번호").fill(pm.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto(projectUrl);
    await expect(page.getByRole("heading", { name: "매출", exact: true })).toBeVisible();
    await expect(page.getByRole("table", { name: "발행 줄" })).toContainText("10,000,000");
    await expect(page.getByRole("grid", { name: "발행 줄" })).toHaveCount(0);
    await expect(revenueTable(page, "입금 줄")).toHaveCount(0);
    await expect(page.getByText("입금일")).toHaveCount(0);
    await expect(page.getByText("공급가액 5,000,000")).toHaveCount(0);
    await expect(page.getByText("미수 5,000,000")).toHaveCount(0);
  });

  // 04-09 S15 — 숫자 열(.alignRight)의 nowrap이 입금 셀 둘째 줄 「공급가액 … ·
  // 서버 계산」 전체에 상속돼, 10자리 공급가액이면 입금 표가 375px 폭을
  // 넘었다(측정: 문서 scrollWidth 386). 숫자는 꺾지 않고 묶음 사이에서만
  // 줄바꿈해야 한다(SYSTEM.md 숫자 칸 · 외화 2행 규칙).
  test("375px에서 10자리 공급가액 보조 줄이 문서 가로 넘침 없이 숫자를 한 줄로 유지한다", async ({ page }) => {
    const vendor = await insertVendor(SYSTEM_VIEWER, {
      name: `E2E매출폭클라이언트-${Date.now()}`,
      normalizedName: `e2e매출폭클라이언트-${Date.now()}`,
    });
    const pm = await createFixtureUser({ roleId: DEFAULT_ROLE_ID, withTeam: true });
    await grantFinanceRole();
    const finance = await createFixtureUser({ roleId: "role-ceo" });

    await page.goto("/login");
    await page.getByLabel("이메일").fill(pm.email);
    await page.getByLabel("비밀번호").fill(pm.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto("/projects?new=1");
    await page.getByLabel("클라이언트").selectOption({ label: vendor.name });
    await page.locator("#project-form").getByLabel("팀").selectOption({ index: 1 });
    await page.getByLabel("담당 PM").selectOption({ index: 1 });
    await page.getByLabel("프로젝트명").fill(`E2E매출폭-${Date.now()}`);
    await page.getByRole("button", { name: "프로젝트 등록" }).click();
    await expect(page).toHaveURL(/\/projects\/.+/);
    const projectUrl = page.url();

    await page.goto("/account");
    await page.getByRole("button", { name: "로그아웃" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("이메일").fill(finance.email);
    await page.getByLabel("비밀번호").fill(finance.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto(projectUrl);
    await page.getByRole("button", { name: "입금 줄 추가" }).click();
    await page.getByLabel("입금일").fill("2026-09-05");
    await page.getByLabel("입금액").fill("2000000000");
    await page.getByRole("button", { name: /일괄 저장/ }).click();
    await expect(revenueTable(page, "입금 줄").locator("tbody tr:not([aria-hidden])").getByText("공급가액 1,818,181,818", { exact: true })).toBeVisible();

    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(projectUrl);
    await page.evaluate(() => document.fonts.ready);
    const number = page.getByText("1,818,181,818", { exact: false }).last();
    await expect(number).toBeVisible();
    const { scrollWidth, clientWidth } = await measurePage(page, () => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBe(clientWidth);
    const numberLineCount = await measurePage(page, () => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf("1,818,181,818") ?? -1;
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + "1,818,181,818".length);
        const rects = [...range.getClientRects()];
        // 04-16(DR-15) — 폰에서 숨는 금액 셀 2행은 건너뛰고 보이는 접힌 줄의 숫자를 잰다.
        if (rects.length === 0) continue;
        return new Set(rects.map((rect) => Math.round(rect.top))).size;
      }
      return 0;
    });
    expect(numberLineCount).toBe(1);
  });

  test("(리뷰 S-4) 1000에서 쓰기 권한자의 발행액 칸은 읽기 전용이고 권한 잠김(--text-muted)으로 흐려지지 않는다", async ({ page }) => {
    const projectUrl = await openWithIssuedEntry(page);
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto(projectUrl);

    const amountCell = page.getByRole("table", { name: "발행 줄" }).locator("tbody td").filter({ hasText: "3,000,000" }).first();
    await expect(amountCell).toBeVisible();
    await expect(page.getByRole("button", { name: "발행 줄 추가" })).toHaveCount(0);
    const muted = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--text-muted)";
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    expect(await amountCell.evaluate((el) => getComputedStyle(el).color)).not.toBe(muted);
  });

  test("(리뷰 S-2) 저장 요청 중 발행액 칸은 값을 보인 채 읽기 전용이고 「발행 줄 추가」·「입금 줄 추가」는 비활성·무동작이다", async ({ page }) => {
    const projectUrl = await openWithIssuedEntry(page);
    await page.goto(projectUrl);
    const amount = page.getByLabel("발행액");
    await amount.fill("4000000");
    // 입금 줄이 하나 있어야 표 밑 「입금 줄 추가」가 그려진다(0줄이면 EMPTY 행 버튼).
    await page.getByRole("button", { name: "입금 줄 추가" }).click();
    await page.getByLabel("입금일").fill("2026-09-05");
    await page.getByLabel("입금액").fill("1100000");
    // /design-review H-1 — 표 밑 추가 버튼은 3차 Button이다(UA 기본 버튼 면 없음, 글자 밑줄 --accent).
    const accent = await cssColor(page, "--accent");
    for (const name of ["발행 줄 추가", "입금 줄 추가"]) {
      const style = await page.getByRole("button", { name }).evaluate((el) => ({
        bg: getComputedStyle(el).backgroundColor,
        underline: getComputedStyle(el).textDecorationLine.includes("underline"),
        underlineColor: getComputedStyle(el).textDecorationColor,
      }));
      expect(style).toEqual({ bg: "rgba(0, 0, 0, 0)", underline: true, underlineColor: accent });
    }

    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (request.method() === "POST" && request.headers()["next-action"] !== undefined) await held;
      await route.continue();
    });
    await page.getByRole("button", { name: /일괄 저장/ }).click();
    await expect(page.getByRole("button", { name: /일괄 저장/ })).toContainText("…");

    await expect(amount).toHaveAttribute("readonly", "");
    // 04-16(DR-3) — 이 플랜이 바꾼 발행 표에도 저장 잠금이 그대로 간다.
    await expect(page.getByRole("grid", { name: "발행 줄" })).toHaveAttribute("aria-busy", "true");
    // 04-16 리뷰 S-2 — 플랜 truth 「추가 버튼이 비활성」: 저장 중에는 aria-disabled(DR-11)이고 눌러도 줄이 늘지 않는다.
    // Playwright는 aria-disabled를 비활성으로 보고 기다리므로 force로 누른다.
    const addIssued = page.getByRole("button", { name: "발행 줄 추가" });
    const addPaid = page.getByRole("button", { name: "입금 줄 추가" });
    await expect(addIssued).toHaveAttribute("aria-disabled", "true");
    await expect(addPaid).toHaveAttribute("aria-disabled", "true");
    await addIssued.click({ force: true });
    await expect(page.getByLabel("발행액")).toHaveCount(1);
    await addPaid.click({ force: true });
    await expect(page.getByLabel("입금액")).toHaveCount(1);

    release();
    await expect(page.getByText("바뀐 칸 없음", { exact: true })).toBeVisible();
    await expect(amount).not.toHaveAttribute("readonly", "");
    await expect(addIssued).not.toHaveAttribute("aria-disabled", "true");
    await expect(addPaid).not.toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("grid", { name: "발행 줄" })).not.toHaveAttribute("aria-busy", "true");
  });

  test("(/design-review M-1) KST 새벽(UTC 전날)에 만든 새 입금 줄의 기본 날짜는 KST 오늘이다", async ({ page }) => {
    const projectUrl = await openWithIssuedEntry(page);
    // KST 2026-09-26 01:30 = UTC 2026-09-25 16:30.
    await page.clock.setFixedTime(new Date("2026-09-25T16:30:00Z"));
    await page.goto(projectUrl);
    await page.getByRole("button", { name: "입금 줄 추가" }).click();
    await expect(page.getByLabel("입금일")).toHaveValue("2026-09-26");
  });
});

test.describe("매출 표 — 발행 읽기 표·입금 표 부재(D-85) · 폰 배치(DR-15) · 좁은 PC 보기 전용(DR-36) · 다른 표 오류(R2) (04-16 Task 3)", () => {
  test("기획 PM — 발행 표는 캡션 읽기 표 · 추가 버튼 없음 · EMPTY `· 발행은 경영관리` · 입금 표·미수 부재 · 부제 `공급가액 기준`", async ({ page }) => {
    const seeded = await seedRevenueProject({});
    await login(page, seeded.email, seeded.password);
    await page.goto(seeded.projectUrl);

    const section = revenueSection(page);
    const issued = page.getByRole("table", { name: "발행 줄" });
    await expect(issued).toBeVisible();
    await expect(issued.getByText("발행한 세금계산서가 없습니다 · 발행은 경영관리", { exact: true })).toBeVisible();
    await expect(section.getByRole("button", { name: "발행 줄 추가" })).toHaveCount(0);
    await expect(revenueTable(page, "입금 줄")).toHaveCount(0);
    await expect(section.getByText(/^미수 /)).toHaveCount(0);
    await expect(section.getByText("공급가액 기준", { exact: true })).toBeVisible();
    await expect(section.getByText(/입금액만 통장 합계/)).toHaveCount(0);
  });

  test("경영관리 1280 — 두 격자 + 추가 버튼 · 부제 · 외화 입금 2행이 외화 묶음과 공급가액 묶음 둘 · `서버 계산` 없음 · 힌트 줄 없음", async ({ page }) => {
    const seeded = await seedRevenueProject({
      issued: [{ entryDate: "2026-09-01", amount: krw(12_000_000) }],
      paid: [{ entryDate: "2026-09-05", amount: FOREIGN_PAID, note: "현장 입금" }],
    });
    await grantFinanceRole();
    const finance = await createFixtureUser({ roleId: "role-ceo" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await login(page, finance.email, finance.password);
    await page.goto(seeded.projectUrl);

    const section = revenueSection(page);
    await expect(page.getByRole("grid", { name: "발행 줄" })).toBeVisible();
    await expect(page.getByRole("grid", { name: "입금 줄" })).toBeVisible();
    await expect(section.getByRole("button", { name: "발행 줄 추가" })).toBeVisible();
    await expect(section.getByRole("button", { name: "입금 줄 추가" })).toBeVisible();
    await expect(section.getByText("공급가액 기준 · 입금액만 통장 합계", { exact: true })).toBeVisible();

    const paid = revenueTable(page, "입금 줄");
    const fxGroup = paid.getByText("USD 4,400.00 @1,318.1818", { exact: true }).first();
    const supplyGroup = paid.getByText(/^공급가액 [\d,]+$/).first();
    await expect(fxGroup).toBeVisible();
    await expect(supplyGroup).toBeVisible();
    expect(await fxGroup.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("nowrap");
    expect(await supplyGroup.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("nowrap");
    await expect(section.getByText(/서버 계산/)).toHaveCount(0);
    await expect(section.locator("kbd")).toHaveCount(0);
  });

  // 07.1-19 PA6(C-23 · U-9): 매출 섹션 `dl`(계약 금액 줄) 폭 ≤ 720 — 단일 기둥(§3). 실측으로 이미 맞으면 회귀 시험으로 고정한다.
  for (const width of [1280, 1024] as const) {
    test(`(07.1-19 PA6) ${width} — 매출 섹션 계약 금액 dl 폭 ≤ 720`, async ({ page }) => {
      const seeded = await seedRevenueProject({ issued: [{ entryDate: "2026-09-01", amount: krw(12_000_000) }] });
      await grantFinanceRole();
      const finance = await createFixtureUser({ roleId: "role-ceo" });
      await page.setViewportSize({ width, height: 800 });
      await login(page, finance.email, finance.password);
      await page.goto(seeded.projectUrl);
      const dl = revenueSection(page).locator("dl").first();
      await expect(dl).toBeVisible();
      const measured = await measureLocator(dl, (element) => Math.round(element.getBoundingClientRect().width));
      console.log(`PA6 ${width} dl width ${measured}`);
      expect(measured).toBeLessThanOrEqual(720);
    });
  }

  test("경영관리 1000 — 두 표가 읽기 표 · 추가 버튼 없음 · 0줄 EMPTY는 사실만(버튼 없음)", async ({ page }) => {
    const seeded = await seedRevenueProject({});
    await grantFinanceRole();
    const finance = await createFixtureUser({ roleId: "role-ceo" });
    await page.setViewportSize({ width: 1000, height: 800 });
    await login(page, finance.email, finance.password);
    await page.goto(seeded.projectUrl);

    const section = revenueSection(page);
    await expect(page.getByRole("table", { name: "발행 줄" }).getByText("발행한 세금계산서가 없습니다", { exact: true })).toBeVisible();
    await expect(page.getByRole("table", { name: "입금 줄" }).getByText("입금 줄이 없습니다", { exact: true })).toBeVisible();
    await expect(section.getByRole("grid")).toHaveCount(0);
    await expect(section.getByRole("button", { name: "발행 줄 추가" })).toHaveCount(0);
    await expect(section.getByRole("button", { name: "입금 줄 추가" })).toHaveCount(0);
  });

  test("경영관리 375 — 보이는 열은 날짜·금액 둘 · 금액 셀 2행은 숨고 접힌 줄이 외화 · 공급가액 · 메모 순 · 묶음 nowrap · 가로 스크롤 0", async ({ page }) => {
    const seeded = await seedRevenueProject({
      issued: [{ entryDate: "2026-09-01", amount: krw(12_000_000), note: "1차 발행 메모" }],
      paid: [{ entryDate: "2026-09-05", amount: FOREIGN_PAID, note: "현장 입금 메모" }],
    });
    await grantFinanceRole();
    const finance = await createFixtureUser({ roleId: "role-ceo" });
    await page.setViewportSize({ width: 375, height: 800 });
    await login(page, finance.email, finance.password);
    await page.goto(seeded.projectUrl);
    await page.evaluate(() => document.fonts.ready);

    for (const caption of ["발행 줄", "입금 줄"] as const) {
      const visibleHeaders = await revenueTable(page, caption)
        .locator("thead th")
        .evaluateAll((cells) => cells.filter((cell) => getComputedStyle(cell).display !== "none").map((cell) => cell.textContent));
      expect(visibleHeaders).toEqual(caption === "발행 줄" ? ["발행일", "발행액"] : ["입금일", "입금액"]);
    }

    const paid = revenueTable(page, "입금 줄");
    const mainRow = paid.locator("tbody tr:not([aria-hidden])").first();
    await expect(mainRow.getByText("USD 4,400.00 @1,318.1818", { exact: true })).toBeHidden();
    const collapsed = paid.locator('tbody tr[aria-hidden="true"] td');
    await expect(collapsed).toHaveText(/^USD 4,400\.00 @1,318\.1818 · 공급가액 [\d,]+ · 현장 입금 메모$/);
    expect(await collapsed.getByText("USD 4,400.00 @1,318.1818", { exact: true }).evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("nowrap");
    expect(await collapsed.getByText(/^공급가액 [\d,]+$/).evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("nowrap");
    await expect(revenueTable(page, "발행 줄").locator('tbody tr[aria-hidden="true"] td')).toHaveText("1차 발행 메모");

    const { scrollWidth, clientWidth } = await measurePage(page, () => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBe(clientWidth);
  });

  test("(R2) 견적 줄 칸 하나만 거부된 저장 → 발행·입금 표 합계 행이 각각 `전부 거부 · 다른 칸 오류 1칸`(--status-danger) · 고쳐 저장하면 모두 사라진다", async ({ page }) => {
    // 담당 PM이 견적도 고치고 발행·입금도 보는 계급 — role-pm 권한을 복사하고 매출 쓰기·모든 정보 노출을 더한다.
    const roleId = `role-${randomUUID()}`;
    await insertTempRole(SYSTEM_VIEWER, { id: roleId, name: `E2E 매출 PM-${randomUUID().slice(0, 8)}` });
    for (const row of await listPermissions(SYSTEM_VIEWER, { roleId: DEFAULT_ROLE_ID })) {
      await upsertPermission(SYSTEM_VIEWER, { roleId, menu: row.menu, action: row.action, allowed: row.allowed });
    }
    await upsertPermission(SYSTEM_VIEWER, { roleId, menu: "projects.revenue", action: "write", allowed: true });
    for (const row of await listVisibility(SYSTEM_VIEWER, { roleId: DEFAULT_ROLE_ID })) {
      await upsertVisibility(SYSTEM_VIEWER, { roleId, infoItem: row.infoItem, visible: true });
    }
    const seeded = await seedRevenueProject({
      pmRoleId: roleId,
      fundDivision: true,
      quoteAmounts: [1_000_000],
      issued: [{ entryDate: "2026-09-01", amount: krw(1_000_000) }],
      paid: [{ entryDate: "2026-09-05", amount: krw(1_100_000) }],
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await login(page, seeded.email, seeded.password);
    await page.goto(seeded.projectUrl);

    const quoteTable = page.locator("table", { has: page.locator("caption", { hasText: /^견적 줄$/ }) });
    const quantityCell = quoteTable.locator('tbody tr:has(td[role="gridcell"])').first().getByRole("gridcell").nth(4);
    await expect(async () => {
      await quantityCell.focus();
      await page.keyboard.press("Enter");
      await expect(quantityCell.locator("input")).toBeFocused({ timeout: 1000 });
    }).toPass();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("0");
    await page.keyboard.press("Enter");
    await quantityCell.focus();
    const rejected = page.waitForResponse((response) => isServerAction(response.request()));
    await page.keyboard.press("Control+s");
    await rejected;

    await expect(quantityCell).toHaveAttribute("aria-invalid", "true");
    await expect(quoteTable.locator("tfoot")).toContainText("오류 1칸 · 전부 거부");
    const danger = await cssColor(page, "--status-danger");
    for (const caption of ["발행 줄", "입금 줄"] as const) {
      const note = revenueTable(page, caption).locator("tfoot").getByText("전부 거부 · 다른 칸 오류 1칸", { exact: true });
      await expect(note).toBeVisible();
      expect(await note.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
    }

    await expect(async () => {
      await quantityCell.focus();
      await page.keyboard.press("Enter");
      await expect(quantityCell.locator("input")).toBeFocused({ timeout: 1000 });
    }).toPass();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("2");
    await page.keyboard.press("Enter");
    await quantityCell.focus();
    const saved = page.waitForResponse((response) => isServerAction(response.request()));
    await page.keyboard.press("Control+s");
    await saved;

    await expect(page.getByText(/저장됨/).first()).toBeVisible();
    await expect(quoteTable.locator("tfoot")).not.toContainText("전부 거부");
    await expect(revenueSection(page).locator("tfoot").getByText(/전부 거부/)).toHaveCount(0);
  });
});

// /review R-5 · 결정 7 — 견적 줄이 충돌만으로 전부 거부되면 매출 표 합계 행은 「다른 칸 오류」가 아니라
// 원인 그대로 「다른 표 충돌 N줄」이다(충돌 칸 수 → 줄 수 연결부).
test.describe("매출 표 합계 행 — 다른 표 충돌 줄 수 (결정 7)", () => {
  test("견적 줄 한 줄이 동료 저장과 충돌 → 발행·입금 표 합계 행이 각각 `전부 거부 · 다른 표 충돌 1줄`", async ({ page }) => {
    const roleId = `role-${randomUUID()}`;
    await insertTempRole(SYSTEM_VIEWER, { id: roleId, name: `E2E 매출 PM-${randomUUID().slice(0, 8)}` });
    for (const row of await listPermissions(SYSTEM_VIEWER, { roleId: DEFAULT_ROLE_ID })) {
      await upsertPermission(SYSTEM_VIEWER, { roleId, menu: row.menu, action: row.action, allowed: row.allowed });
    }
    await upsertPermission(SYSTEM_VIEWER, { roleId, menu: "projects.revenue", action: "write", allowed: true });
    for (const row of await listVisibility(SYSTEM_VIEWER, { roleId: DEFAULT_ROLE_ID })) {
      await upsertVisibility(SYSTEM_VIEWER, { roleId, infoItem: row.infoItem, visible: true });
    }
    const seeded = await seedRevenueProject({
      pmRoleId: roleId,
      fundDivision: true,
      quoteAmounts: [1_000_000],
      issued: [{ entryDate: "2026-09-01", amount: krw(1_000_000) }],
      paid: [{ entryDate: "2026-09-05", amount: krw(1_100_000) }],
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await login(page, seeded.email, seeded.password);
    await page.goto(seeded.projectUrl);

    // 화면을 연 뒤 동료가 같은 줄의 수량을 먼저 저장했다.
    const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, seeded.projectUrl.split("/").pop() ?? "");
    if (!revision) throw new Error("현재 차수 없음");
    await db
      .update(quoteLines)
      .set({ quantity: "5.00", version: 2 })
      .where(and(eq(quoteLines.revisionId, revision.id), eq(quoteLines.itemName, "매출표 줄 1")));

    const quoteTable = page.locator("table", { has: page.locator("caption", { hasText: /^견적 줄$/ }) });
    const quantityCell = quoteTable.locator('tbody tr:has(td[role="gridcell"])').first().getByRole("gridcell").nth(4);
    await expect(async () => {
      await quantityCell.focus();
      await page.keyboard.press("Enter");
      await expect(quantityCell.locator("input")).toBeFocused({ timeout: 1000 });
    }).toPass();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("3");
    await page.keyboard.press("Enter");
    await quantityCell.focus();
    const rejected = page.waitForResponse((response) => isServerAction(response.request()));
    await page.keyboard.press("Control+s");
    await rejected;

    for (const caption of ["발행 줄", "입금 줄"] as const) {
      await expect(revenueTable(page, caption).locator("tfoot").getByText("전부 거부 · 다른 표 충돌 1줄", { exact: true })).toBeVisible();
    }
  });
});

// 04-41(B3 · UI-SPEC rev 5 후속 결정 R2) — 매출 금액 입력 오류는 서버가 그 매출 줄 id · amount 칸 오류로 봉투에 싣고, 화면이
// 그 표의 고정 오류 셀과 합계 행으로 그린다. 새 줄은 화면이 만든 UUID로 저장되므로 새 줄의 칸도 좌표를 잃지 않는다.
test.describe("매출 금액 입력 오류 → 그 셀 고정 오류 · 표별 합계 행 (04-41 · B3)", () => {
  test("새 발행 줄 금액 3,000,000,000 저장 → 그 셀 오류 · 발행 표 `오류 1칸 · 전부 거부` · 견적·입금 표 `전부 거부 · 다른 칸 오류 1칸` · DB 무변경 · 고쳐 저장하면 모두 사라진다", async ({ page }) => {
    // 04-16 R2와 같은 계급 — 견적 표·발행·입금 표를 모두 보고 매출을 쓰는 담당 PM(role-pm 복사 + 매출 쓰기 · 모든 정보 노출).
    const roleId = `role-${randomUUID()}`;
    await insertTempRole(SYSTEM_VIEWER, { id: roleId, name: `E2E 매출 PM-${randomUUID().slice(0, 8)}` });
    for (const row of await listPermissions(SYSTEM_VIEWER, { roleId: DEFAULT_ROLE_ID })) {
      await upsertPermission(SYSTEM_VIEWER, { roleId, menu: row.menu, action: row.action, allowed: row.allowed });
    }
    await upsertPermission(SYSTEM_VIEWER, { roleId, menu: "projects.revenue", action: "write", allowed: true });
    for (const row of await listVisibility(SYSTEM_VIEWER, { roleId: DEFAULT_ROLE_ID })) {
      await upsertVisibility(SYSTEM_VIEWER, { roleId, infoItem: row.infoItem, visible: true });
    }
    const seeded = await seedRevenueProject({
      pmRoleId: roleId,
      fundDivision: true,
      quoteAmounts: [1_000_000],
      issued: [{ entryDate: "2026-09-01", amount: krw(1_000_000) }],
      paid: [{ entryDate: "2026-09-05", amount: krw(1_100_000) }],
    });
    const projectId = seeded.projectUrl.split("/").pop() ?? "";
    await page.setViewportSize({ width: 1280, height: 800 });
    await login(page, seeded.email, seeded.password);
    await page.goto(seeded.projectUrl);

    const issuedTable = revenueTable(page, "발행 줄");
    await page.getByRole("button", { name: "발행 줄 추가" }).click();
    const newAmount = issuedTable.getByLabel("발행액").last();
    await newAmount.fill("1000000000000");
    const rejected = page.waitForResponse((response) => isServerAction(response.request()));
    await page.keyboard.press("Control+s");
    await rejected;

    const CAP = "금액 상한 초과 · 999,999,999,999원 이하";
    // 새 줄은 발행 표의 마지막 줄이다(`has:`에 표 기준 로케이터를 넣으면 줄 안에서 다시 표를 찾아 늘 0개다).
    const amountCell = issuedTable.locator("tbody tr").last().locator('td[aria-invalid="true"]');
    await expect(amountCell).toHaveCount(1);
    await expect(amountCell).toContainText(CAP);
    await expect(issuedTable.locator("tfoot").getByText("오류 1칸 · 전부 거부", { exact: true })).toBeVisible();
    const quoteTable = page.locator("table", { has: page.locator("caption", { hasText: /^견적 줄$/ }) });
    for (const table of [quoteTable, revenueTable(page, "입금 줄")]) {
      await expect(table.locator("tfoot").getByText("전부 거부 · 다른 칸 오류 1칸", { exact: true })).toBeVisible();
    }
    expect(await db.select().from(revenueEntries).where(eq(revenueEntries.projectId, projectId))).toHaveLength(2);

    await newAmount.fill("3000000");
    await expect(amountCell).toHaveCount(0);
    const saved = page.waitForResponse((response) => isServerAction(response.request()));
    await page.keyboard.press("Control+s");
    await saved;

    await expect(page.getByText(/저장됨/).first()).toBeVisible();
    await expect(page.locator("tfoot").getByText(/전부 거부/)).toHaveCount(0);
    expect(await db.select().from(revenueEntries).where(eq(revenueEntries.projectId, projectId))).toHaveLength(3);
  });
});

// 04-52(G-04-64 · UAT 64) — 매출 입력을 연 채 창을 1024 미만으로 줄여도 입력값이 읽기 표·「일괄 저장 N」·복귀 뒤 칸에 그대로 남는다.
// 폭 전환은 setViewportSize만 쓴다(새로고침·goto는 서버 값으로 돌아가 재현이 무의미하다).
test.describe("매출 입력을 연 채 1024 미만 전환 — 값 유지 (G-04-64 · UAT 64)", () => {
  test("(A) 기존 발행 줄 금액을 키로 고친 채 1000 → 375 → 1280 — 읽기 표·「일괄 저장 1」·복귀 값이 그대로다", async ({ page }) => {
    await openWithIssuedEntry(page);
    const issuedTable = revenueTable(page, "발행 줄");
    const amount = issuedTable.getByLabel("발행액");

    await amount.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("4500000");
    await expect(amount).toHaveValue("4,500,000");
    await expect(page.getByRole("button", { name: /일괄 저장 1/ })).toBeVisible();

    for (const width of [1000, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(issuedTable.getByLabel("발행액")).toHaveCount(0);
      await expect(issuedTable.getByText("4,500,000").first()).toBeVisible();
      await expect(page.getByRole("button", { name: /일괄 저장 1/ })).toBeVisible();
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(issuedTable.getByLabel("발행액")).toHaveValue("4,500,000");
    await expect(page.getByRole("button", { name: /일괄 저장 1/ })).toBeVisible();
  });

  test("(B) 새 발행 줄(날짜·금액·메모)·새 입금 줄(날짜·금액)을 입력한 채 1000 → 1280 — 값·「일괄 저장 2」 유지, 저장·새로고침 뒤 DB에 있다", async ({ page }) => {
    const projectUrl = await openWithIssuedEntry(page);
    const projectId = projectUrl.split("/").pop() ?? "";
    const issuedTable = revenueTable(page, "발행 줄");
    const paidTable = revenueTable(page, "입금 줄");

    await page.getByRole("button", { name: "발행 줄 추가" }).click();
    await issuedTable.getByLabel("발행일").last().fill("2026-09-10");
    await issuedTable.getByLabel("발행액").last().fill("1200000");
    await issuedTable.getByLabel("메모").last().fill("G-04-64 메모");
    await page.getByRole("button", { name: "입금 줄 추가" }).click();
    await paidTable.getByLabel("입금일").last().fill("2026-09-12");
    // 포커스가 입금액 칸에 있는 채로 창을 줄인다.
    await paidTable.getByLabel("입금액").last().click();
    await page.keyboard.type("1320000");
    await expect(page.getByRole("button", { name: /일괄 저장 2/ })).toBeVisible();

    await page.setViewportSize({ width: 1000, height: 800 });
    await expect(issuedTable.getByLabel("발행액")).toHaveCount(0);
    await expect(paidTable.getByLabel("입금액")).toHaveCount(0);
    for (const text of ["2026-09-10", "1,200,000", "G-04-64 메모"]) await expect(issuedTable).toContainText(text);
    for (const text of ["2026-09-12", "1,320,000"]) await expect(paidTable).toContainText(text);
    await expect(page.getByRole("button", { name: /일괄 저장 2/ })).toBeVisible();

    const expectFilledFields = async () => {
      await expect(issuedTable.getByLabel("발행일").last()).toHaveValue("2026-09-10");
      await expect(issuedTable.getByLabel("발행액").last()).toHaveValue("1,200,000");
      await expect(issuedTable.getByLabel("메모").last()).toHaveValue("G-04-64 메모");
      await expect(paidTable.getByLabel("입금일").last()).toHaveValue("2026-09-12");
      await expect(paidTable.getByLabel("입금액").last()).toHaveValue("1,320,000");
    };
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectFilledFields();
    await expect(page.getByRole("button", { name: /일괄 저장 2/ })).toBeVisible();

    await page.getByRole("button", { name: /일괄 저장 2/ }).click();
    await expect(page.getByText("바뀐 칸 없음", { exact: true })).toBeVisible();
    await page.reload();
    await expectFilledFields();

    const rows = await db.select().from(revenueEntries).where(eq(revenueEntries.projectId, projectId));
    const issued = rows.filter((row) => row.kind === "issue").sort((a, b) => a.entryDate.localeCompare(b.entryDate));
    const paid = rows.filter((row) => row.kind === "payment");
    expect(issued).toHaveLength(2);
    expect(issued[1]).toMatchObject({ entryDate: "2026-09-10", note: "G-04-64 메모", amountAmountKrw: 1_200_000 });
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({ entryDate: "2026-09-12" });
  });

  test("(C) 발행액을 타이핑하는 도중 1000으로 줄여도 칸에 마지막으로 들어간 숫자가 읽기 표에 그대로 있고, 1280 복귀·저장·새로고침 뒤에도 같다", async ({ page }) => {
    await openWithIssuedEntry(page);
    const issuedTable = revenueTable(page, "발행 줄");
    const amount = issuedTable.getByLabel("발행액");

    await amount.click();
    await page.keyboard.press("Control+a");
    // 칸에 마지막으로 들어간 숫자열 기록기 — React가 값을 정리한 뒤(setTimeout 0)의 칸 값을 읽는다.
    await amount.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.addEventListener("input", () => {
        setTimeout(() => {
          (window as unknown as { __g0464Last: string }).__g0464Last = input.value.replace(/\D/g, "");
        }, 0);
      });
    });
    const typing = page.keyboard.type("123456789", { delay: 100 });
    // 2026-10-02: 칸에는 기존 발행액(3,000,000)이 남아 있어 칸 값 길이로는 첫 키 전에 통과한다 — 기록기(친 숫자)로 기다린다.
    await expect
      .poll(() => page.evaluate(() => ((window as unknown as { __g0464Last?: string }).__g0464Last ?? "").length))
      .toBeGreaterThanOrEqual(3);
    await page.setViewportSize({ width: 1000, height: 800 });
    await typing;

    const last = await page.evaluate(() => (window as unknown as { __g0464Last: string }).__g0464Last);
    // 칸이 사라진 뒤 친 키 수(9 − 길이)를 보고서에 남긴다 — 0이면 타이핑이 끝난 뒤에 줄인 것이라 도중 전환이 아니다.
    test.info().annotations.push({ type: "G-04-64 recorder", description: `${last} (${last.length}/9)` });
    expect(last.length).toBeGreaterThanOrEqual(3);
    expect("123456789".startsWith(last)).toBe(true);
    expect(last).not.toBe("3000000");
    const formatted = Number(last).toLocaleString("en-US");
    await expect(issuedTable.getByLabel("발행액")).toHaveCount(0);
    await expect(issuedTable.locator("tbody td").filter({ hasText: formatted }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /일괄 저장 1/ })).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(issuedTable.getByLabel("발행액")).toHaveValue(formatted);
    await page.getByRole("button", { name: /일괄 저장 1/ }).click();
    await expect(page.getByText("바뀐 칸 없음", { exact: true })).toBeVisible();
    await page.reload();
    await expect(issuedTable.getByLabel("발행액")).toHaveValue(formatted);
  });
});

// 07-22(N22 · SC-20) — 상세 매출 면 잔액 줄 옆 `수금 지연`(warning · text). 입금 항목을 볼 때만 HTML에 있다.
test.describe("매출 면 수금 지연 (07-22)", () => {
  test("발행 70일 전 · 입금 0 → 잔액 줄 옆 수금 지연 / 입금을 다 채움 → 없음", async ({ page }) => {
    const today = kstToday(new Date());
    await grantFinanceRole();
    const late = await seedRevenueProject({ pmRoleId: "role-ceo", issued: [{ entryDate: addDays(today, -70), amount: krw(1_000_000) }] });
    await login(page, late.email, late.password);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(late.projectUrl);
    const footer = revenueTable(page, "입금 줄").locator("tfoot");
    await expect(footer.getByText("미수 1,000,000", { exact: true })).toBeVisible();
    const tag = footer.getByText("수금 지연", { exact: true });
    await expect(tag).toBeVisible();
    expect(await tag.evaluate((node) => getComputedStyle(node).color)).toBe(await cssColor(page, "--status-warning"));

    const paid = await seedRevenueProject({
      pmRoleId: "role-ceo",
      issued: [{ entryDate: addDays(today, -70), amount: krw(1_000_000) }],
      paid: [{ entryDate: addDays(today, -65), amount: krw(1_100_000) }],
    });
    await login(page, paid.email, paid.password);
    await page.goto(paid.projectUrl);
    await expect(revenueTable(page, "입금 줄")).toBeVisible();
    await expect(revenueSection(page).getByText("수금 지연", { exact: true })).toHaveCount(0);
  });

  test("입금을 못 보는 담당 PM에게는 수금 지연이 HTML에 없다", async ({ page }) => {
    const today = kstToday(new Date());
    const late = await seedRevenueProject({ issued: [{ entryDate: addDays(today, -70), amount: krw(1_000_000) }] });
    await login(page, late.email, late.password);
    await page.goto(late.projectUrl);
    await expect(revenueSection(page)).toBeVisible();
    expect(await page.content()).not.toContain("수금 지연");
  });
});

// 07-22(W7 · SC-20) — 발행 줄 계산서: 행동 링크 `계산서 붙이기` → 옆 패널(한 자리) → 파일 → 닫으면 포커스가 링크로 · 줄은 `계산서 1` · 다시 열면 `교체`.
// 계산서 쓰기 = projects.revenue 쓰기. 파일 DTO 칸은 05 그대로 expense.value — 그 항목까지 켠 이 스펙 전용 계급을 쓴다(다른 스펙의 role-ceo를 건드리지 않는다).
async function makeInvoiceRole(): Promise<string> {
  const role = await insertTempRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `E2E계산서-${randomUUID().slice(0, 8)}`, workScope: "company", viewScope: "company" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects.revenue", action: "write", allowed: true });
  for (const infoItem of ["project.value", "revenue.issued_amount", "revenue.paid_amount", "expense.value"]) {
    await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: true });
  }
  return role.id;
}

function invoicePdf(name: string): { name: string; mimeType: string; buffer: Buffer } {
  return { name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% ${randomUUID()}\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`) };
}

test.describe("발행 줄 계산서 파일 (07-22 · W7)", () => {
  test("계산서 붙이기 → 옆 패널 → 파일 → 닫으면 포커스가 줄 링크 · 줄은 계산서 1 · 다시 열면 교체", async ({ page }) => {
    const today = kstToday(new Date());
    const roleId = await makeInvoiceRole();
    const seeded = await seedRevenueProject({ pmRoleId: roleId, issued: [{ entryDate: addDays(today, -3), amount: krw(1_000_000) }] });
    await login(page, seeded.email, seeded.password);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(seeded.projectUrl);

    const table = revenueTable(page, "발행 줄");
    const attach = table.getByRole("button", { name: "계산서 붙이기", exact: true });
    await expect(attach).toBeVisible();
    await attach.click();
    const panel = page.getByRole("dialog", { name: "계산서 붙이기" });
    await expect(panel).toBeVisible();
    const pdf = invoicePdf("세금계산서.pdf");
    await panel.getByTestId("attachments-input").setInputFiles(pdf);
    await expect(panel.locator('[data-ui="attachments"] li').filter({ hasText: pdf.name })).toBeVisible({ timeout: 20_000 });
    const link = table.getByRole("button", { name: "계산서 1", exact: true });
    await expect(link).toBeVisible({ timeout: 20_000 });

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(link).toBeFocused();

    await link.click();
    const again = page.getByRole("dialog", { name: "계산서 교체" });
    await expect(again.locator('[data-ui="attachments"] li').filter({ hasText: pdf.name })).toBeVisible();
    await expect(again.getByRole("button", { name: /^교체/ })).toBeVisible();
    // 한 자리 — 파일 고르기는 한 장만.
    expect(await again.getByTestId("attachments-input").evaluate((node) => (node as HTMLInputElement).multiple)).toBe(false);
  });

  test("(Codex P2) 한 자리 칸에 파일 둘을 끌어 놓아도 첫 파일 하나만 올라간다", async ({ page }) => {
    const today = kstToday(new Date());
    const roleId = await makeInvoiceRole();
    const seeded = await seedRevenueProject({ pmRoleId: roleId, issued: [{ entryDate: addDays(today, -3), amount: krw(1_000_000) }] });
    await login(page, seeded.email, seeded.password);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(seeded.projectUrl);

    await revenueTable(page, "발행 줄").getByRole("button", { name: "계산서 붙이기", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "계산서 붙이기" });
    await expect(panel).toBeVisible();
    const puts: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PUT") puts.push(request.url());
    });
    const first = invoicePdf("첫째-계산서.pdf");
    const second = invoicePdf("둘째-계산서.pdf");
    await panel.locator('[data-ui="attachments"]').evaluate(
      (node, files) => {
        const dt = new DataTransfer();
        for (const file of files) dt.items.add(new File([file.body], file.name, { type: file.type }));
        node.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      },
      [first, second].map((file) => ({ name: file.name, type: file.mimeType, body: file.buffer.toString("latin1") })),
    );
    const items = panel.locator('[data-ui="attachments"] li');
    await expect(items.filter({ hasText: first.name })).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1500);
    await expect(items.filter({ hasText: second.name })).toHaveCount(0);
    expect(puts).toHaveLength(1);
  });

  test("(감사 P2 #1) 패널 안 파일 칸의 cancel(고르기 취소)은 패널을 닫지 않는다", async ({ page }) => {
    const today = kstToday(new Date());
    const roleId = await makeInvoiceRole();
    const seeded = await seedRevenueProject({ pmRoleId: roleId, issued: [{ entryDate: addDays(today, -3), amount: krw(1_000_000) }] });
    await login(page, seeded.email, seeded.password);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(seeded.projectUrl);

    await revenueTable(page, "발행 줄").getByRole("button", { name: "계산서 붙이기", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "계산서 붙이기" });
    await expect(panel).toBeVisible();
    await panel.getByTestId("attachments-input").evaluate((node) => node.dispatchEvent(new Event("cancel", { bubbles: true, cancelable: true })));
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  });

  test("(감사 P2 #4) 입금 · 지출 값을 못 보는 보기만 계급도 계산서 패널에서 파일 이름을 본다", async ({ page }) => {
    const today = kstToday(new Date());
    const writerRole = await makeInvoiceRole();
    const seeded = await seedRevenueProject({ pmRoleId: writerRole, issued: [{ entryDate: addDays(today, -3), amount: krw(1_000_000) }] });
    await login(page, seeded.email, seeded.password);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(seeded.projectUrl);
    await revenueTable(page, "발행 줄").getByRole("button", { name: "계산서 붙이기", exact: true }).click();
    const pdf = invoicePdf("읽기용-계산서.pdf");
    await page.getByRole("dialog", { name: "계산서 붙이기" }).getByTestId("attachments-input").setInputFiles(pdf);
    await expect(revenueTable(page, "발행 줄").getByRole("button", { name: "계산서 1", exact: true })).toBeVisible({ timeout: 20_000 });
    await page.context().clearCookies();

    const reader = await insertTempRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `E2E계산서읽기-${randomUUID().slice(0, 8)}`, workScope: "company", viewScope: "company" });
    await upsertPermission(SYSTEM_VIEWER, { roleId: reader.id, menu: "projects", action: "view", allowed: true });
    for (const infoItem of ["project.value", "revenue.issued_amount"]) {
      await upsertVisibility(SYSTEM_VIEWER, { roleId: reader.id, infoItem, visible: true });
    }
    const readerEmail = `e2e-inv-reader-${randomUUID()}@example.test`;
    const account = await createAccount(SYSTEM_VIEWER, { email: readerEmail, name: "E2E 계산서 읽기", roleId: reader.id });
    await login(page, readerEmail, account.tempPassword);
    await page.goto(seeded.projectUrl);
    await revenueTable(page, "발행 줄").getByRole("button", { name: "계산서 1", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "계산서" });
    await expect(panel.locator('[data-ui="attachments"] li').filter({ hasText: pdf.name })).toBeVisible({ timeout: 20_000 });
  });

  test("projects.revenue 쓰기가 없는 담당 PM에게는 계산서 붙이기가 없다", async ({ page }) => {
    const today = kstToday(new Date());
    const seeded = await seedRevenueProject({ issued: [{ entryDate: addDays(today, -3), amount: krw(1_000_000) }] });
    await login(page, seeded.email, seeded.password);
    await page.goto(seeded.projectUrl);
    await expect(revenueSection(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "계산서 붙이기" })).toHaveCount(0);
  });
});

// 07.6-01(D-7601 · D-7602 · D-7612 · design r1 G1 · G2 · G4 · G5 · P3 D6 · D7 · D13): 매출 줄 `삭제` → 표 위 결과 줄 `되돌리기`.
test.describe("매출 줄 삭제 · 되돌리기 (07.6-01)", () => {
  const ISSUED_TWO: SeedEntry[] = [
    { entryDate: "2026-09-01", amount: krw(1_000_000), note: "1차" },
    { entryDate: "2026-09-05", amount: krw(500_000), note: "2차" },
  ];

  async function openAsFinance(page: Page, seed: Parameters<typeof seedRevenueProject>[0], width = 1280) {
    const seeded = await seedRevenueProject(seed);
    await grantFinanceRole();
    const finance = await createFixtureUser({ roleId: "role-ceo" });
    await page.setViewportSize({ width, height: 900 });
    await login(page, finance.email, finance.password);
    await page.goto(seeded.projectUrl);
    return seeded;
  }

  const deleteButton = (page: Page, caption: "발행 줄" | "입금 줄", date: string) =>
    revenueTable(page, caption).getByRole("button", { name: new RegExp(`${caption} ${date} 삭제$`) });
  const statusArea = (page: Page) => revenueSection(page).locator('div[role="status"]');
  const projectIdOf = (url: string) => url.split("/").at(-1)!;
  async function storedEntry(projectId: string, date: string) {
    const [row] = await db.select().from(revenueEntries).where(and(eq(revenueEntries.projectId, projectId), eq(revenueEntries.entryDate, date)));
    return row;
  }
  // 서버 액션 POST 가운데 매출 줄 지우기 · 되돌리기(본문에 entryId)만 붙잡는다.
  function holdEntryAction(page: Page) {
    let arrive!: () => void;
    let free!: () => void;
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    const gate = new Promise<void>((resolve) => (free = resolve));
    const ready = page.route("**/*", async (route) => {
      const request = route.request();
      if (!isServerAction(request) || !(request.postData() ?? "").includes('"entryId"')) {
        await route.fallback();
        return;
      }
      arrive();
      await gate;
      await route.continue();
    });
    return { ready, arrived, release: free };
  }

  test("1280 경영관리 — 저장된 발행 줄 삭제 → 줄 빠짐 · 결과 줄 · 되돌리기 포커스 → 되돌리기 → 같은 자리 · DB 활성 · 「보관」 0 · 확인 창 0", async ({ page }) => {
    const seeded = await openAsFinance(page, { issued: ISSUED_TWO, paid: [{ entryDate: "2026-09-20", amount: krw(330_000) }] });
    const issued = revenueTable(page, "발행 줄");
    await expect(issued.locator("th", { hasText: "계산서" })).toHaveCount(1);
    await expect(issued.locator("th", { hasText: "행동" })).toHaveCount(1);
    await expect(statusArea(page)).toHaveCount(2);
    await expect(statusArea(page).first()).toHaveText("");

    await deleteButton(page, "발행 줄", "2026-09-05").click();
    await expect(deleteButton(page, "발행 줄", "2026-09-05")).toHaveCount(0);
    await expect(issued).toContainText("합계 (공급가액 · 1줄)");
    await expect(statusArea(page).first()).toContainText("발행 줄 2026-09-05 삭제됨");
    const undo = statusArea(page).first().getByRole("button", { name: "되돌리기" });
    await expect(undo).toBeFocused();
    const describedBy = await undo.getAttribute("aria-describedby");
    await expect(page.locator(`[id="${describedBy}"]`)).toHaveText("발행 줄 2026-09-05 삭제됨");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(revenueSection(page)).not.toContainText("보관");
    expect((await storedEntry(projectIdOf(seeded.projectUrl), "2026-09-05"))?.archivedAt).not.toBeNull();

    await undo.click();
    await expect(deleteButton(page, "발행 줄", "2026-09-05")).toHaveCount(1);
    await expect(issued.locator("tbody tr:not([aria-hidden])").nth(1).getByLabel("발행일")).toHaveValue("2026-09-05");
    await expect(statusArea(page).first()).toHaveText("");
    await expect(deleteButton(page, "발행 줄", "2026-09-05")).toBeFocused();
    expect((await storedEntry(projectIdOf(seeded.projectUrl), "2026-09-05"))?.archivedAt).toBeNull();
  });

  test("지운 줄이 보관함 복원 · 저장으로 표에 다시 선 뒤 되돌리기 → 서버 멱등 성공에도 그 줄은 하나", async ({ page }) => {
    const seeded = await openAsFinance(page, { issued: ISSUED_TWO, paid: [] });
    const issued = revenueTable(page, "발행 줄");
    await deleteButton(page, "발행 줄", "2026-09-05").click();
    await expect(deleteButton(page, "발행 줄", "2026-09-05")).toHaveCount(0);
    // 보관함 복원(DB 흉내 — restoreRevenueEntryRow와 같은 version +1).
    await db
      .update(revenueEntries)
      .set({ archivedAt: null, archivedBy: null, version: sql`${revenueEntries.version} + 1` })
      .where(and(eq(revenueEntries.projectId, projectIdOf(seeded.projectUrl)), eq(revenueEntries.entryDate, "2026-09-05")));
    await issued.getByLabel("메모").first().fill("고친 메모");
    await page.getByRole("button", { name: /일괄 저장 1/ }).click();
    await expect(deleteButton(page, "발행 줄", "2026-09-05")).toHaveCount(1);

    await statusArea(page).first().getByRole("button", { name: "되돌리기" }).click();
    await expect(statusArea(page).first()).toHaveText("");
    await expect(deleteButton(page, "발행 줄", "2026-09-05")).toHaveCount(1);
    await expect(issued).toContainText("합계 (공급가액 · 2줄)");
  });

  test("다른 줄 편집(dirty)을 둔 채 입금 줄 삭제 → 편집 · 「일괄 저장 1」 그대로 / 저장 전 새 발행 줄 삭제 → 되돌리기로 돌아옴 · DB 행 수 불변", async ({ page }) => {
    const seeded = await openAsFinance(page, { issued: ISSUED_TWO, paid: [{ entryDate: "2026-09-20", amount: krw(330_000) }] });
    const issued = revenueTable(page, "발행 줄");
    await issued.getByLabel("메모").first().fill("고친 메모");
    await expect(page.getByRole("button", { name: /일괄 저장 1/ })).toBeVisible();
    await deleteButton(page, "입금 줄", "2026-09-20").click();
    await expect(statusArea(page).nth(1)).toContainText("입금 줄 2026-09-20 삭제됨");
    await expect(issued.getByLabel("메모").first()).toHaveValue("고친 메모");
    await expect(page.getByRole("button", { name: /일괄 저장 1/ })).toBeVisible();

    const before = await db.select().from(revenueEntries).where(eq(revenueEntries.projectId, projectIdOf(seeded.projectUrl)));
    await page.getByRole("button", { name: "발행 줄 추가" }).click();
    await issued.getByLabel("발행일").last().fill("2026-09-09");
    await deleteButton(page, "발행 줄", "2026-09-09").click();
    await expect(deleteButton(page, "발행 줄", "2026-09-09")).toHaveCount(0);
    await statusArea(page).first().getByRole("button", { name: "되돌리기" }).click();
    await expect(deleteButton(page, "발행 줄", "2026-09-09")).toHaveCount(1);
    const after = await db.select().from(revenueEntries).where(eq(revenueEntries.projectId, projectIdOf(seeded.projectUrl)));
    expect(after).toHaveLength(before.length);
  });

  test("(G5) 지우기 대기 중 1차는 `…` · aria-disabled · 처리 중이고 Ctrl+S는 저장을 보내지 않는다 → 놓으면 풀린다", async ({ page }) => {
    await openAsFinance(page, { issued: ISSUED_TWO });
    const issued = revenueTable(page, "발행 줄");
    await issued.getByLabel("메모").first().fill("고친 메모");
    const save = page.getByRole("button", { name: /일괄 저장/ });
    await expect(save).toContainText("일괄 저장 1");
    const hold = holdEntryAction(page);
    await hold.ready;
    let ledgerPosts = 0;
    page.on("request", (request) => {
      // 일괄 저장(본문에 seenStatus)만 센다 — 법인카드 · 참여자 섹션의 늦은 수화 조회(본문 projectId 하나)는 저장이 아니다.
      if (isServerAction(request) && (request.postData() ?? "").includes('"seenStatus"')) ledgerPosts += 1;
    });
    await deleteButton(page, "발행 줄", "2026-09-05").click();
    await hold.arrived;
    await expect(save).toHaveAttribute("aria-disabled", "true");
    await expect(save).toContainText("…");
    await expect(save).toContainText("처리 중");
    // Ctrl+S는 표 칸이 받는다(ui/table 격자 키) — 남은 첫 줄 메모 칸에서 누른다.
    await issued.getByLabel("메모").first().focus();
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(300);
    expect(ledgerPosts).toBe(0);
    hold.release();
    await expect(deleteButton(page, "발행 줄", "2026-09-05")).toHaveCount(0);
    await expect(save).not.toHaveAttribute("aria-disabled", "true");
    await expect(save).toContainText("일괄 저장 1");
    await expect(save).not.toContainText("…");
    // 셈이 비지 않았는지 — 풀린 뒤 같은 칸의 Ctrl+S는 저장 하나를 보낸다.
    await issued.getByLabel("메모").first().focus();
    await page.keyboard.press("Control+s");
    await expect.poll(() => ledgerPosts).toBe(1);
  });

  test("(G2) 지우기 실패는 그 행에 — 연결 실패는 켠 채 `삭제 실패 · 다시 시도` · 충돌은 비활성 + 이유 + 포커스 · 앞 결과 줄 `되돌리기`는 남는다", async ({ page }) => {
    const seeded = await openAsFinance(page, { issued: ISSUED_TWO });
    await deleteButton(page, "발행 줄", "2026-09-05").click();
    await expect(statusArea(page).first()).toContainText("발행 줄 2026-09-05 삭제됨");

    await page.route("**/*", async (route) => {
      const request = route.request();
      if (isServerAction(request) && (request.postData() ?? "").includes('"entryId"')) await route.abort();
      else await route.fallback();
    });
    await deleteButton(page, "발행 줄", "2026-09-01").click();
    const first = deleteButton(page, "발행 줄", "2026-09-01");
    await expect(revenueTable(page, "발행 줄")).toContainText("삭제 실패 · 다시 시도");
    await expect(first).not.toHaveAttribute("aria-disabled", "true");
    await expect(statusArea(page).first()).toContainText("발행 줄 2026-09-05 삭제됨");
    await expect(statusArea(page).first().getByRole("button", { name: "되돌리기" })).toHaveCount(1);
    await page.unrouteAll({ behavior: "ignoreErrors" });

    const stored = await storedEntry(projectIdOf(seeded.projectUrl), "2026-09-01");
    await db.update(revenueEntries).set({ version: (stored?.version ?? 1) + 1 }).where(eq(revenueEntries.id, stored!.id));
    await first.click();
    await expect(first).toHaveAttribute("aria-disabled", "true");
    await expect(revenueTable(page, "발행 줄")).toContainText("삭제 실패 · 다른 사람이 먼저 이 줄을 바꿈");
    await expect(first).toBeFocused();
    await statusArea(page).first().getByRole("button", { name: "되돌리기" }).click();
    await expect(deleteButton(page, "발행 줄", "2026-09-05")).toHaveCount(1);
  });

  test("(G6) 되돌리기 연결 실패 → `되돌리기 실패 · 다시 시도` · 버튼 남음 → 다시 누르면 돌아온다", async ({ page }) => {
    await openAsFinance(page, { issued: ISSUED_TWO });
    await deleteButton(page, "발행 줄", "2026-09-05").click();
    await expect(statusArea(page).first()).toContainText("삭제됨");
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (isServerAction(request) && (request.postData() ?? "").includes('"entryId"')) await route.abort();
      else await route.fallback();
    });
    await statusArea(page).first().getByRole("button", { name: "되돌리기" }).click();
    await expect(statusArea(page).first()).toContainText("되돌리기 실패 · 다시 시도");
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await statusArea(page).first().getByRole("button", { name: "되돌리기" }).click();
    await expect(deleteButton(page, "발행 줄", "2026-09-05")).toHaveCount(1);
  });

  test("(G4) 10분이 지나면 `되돌리기`는 사라지고 결과 글자는 남는다(포커스는 글자로)", async ({ page }) => {
    await page.clock.install();
    await openAsFinance(page, { issued: ISSUED_TWO });
    await deleteButton(page, "발행 줄", "2026-09-05").click();
    const undo = statusArea(page).first().getByRole("button", { name: "되돌리기" });
    await expect(undo).toBeFocused();
    await page.clock.fastForward("09:50");
    await expect(undo).toHaveCount(1);
    await page.clock.fastForward("00:15");
    await expect(undo).toHaveCount(0);
    await expect(statusArea(page).first()).toHaveText("발행 줄 2026-09-05 삭제됨");
    await expect(statusArea(page).first().locator("span")).toBeFocused();
  });

  test("(D13) 마지막 발행 · 입금 줄을 지우면 EMPTY · 추가 버튼 · 결과 줄 · 입금 합계 행이 함께 선다", async ({ page }) => {
    await openAsFinance(page, { issued: [{ entryDate: "2026-09-01", amount: krw(1_000_000) }], paid: [{ entryDate: "2026-09-20", amount: krw(330_000) }] });
    await deleteButton(page, "발행 줄", "2026-09-01").click();
    await expect(revenueSection(page)).toContainText("발행한 세금계산서가 없습니다");
    await expect(page.getByRole("button", { name: "발행 줄 추가" })).toHaveCount(1);
    await expect(statusArea(page).first().getByRole("button", { name: "되돌리기" })).toHaveCount(1);
    const footerCells = revenueTable(page, "입금 줄").locator("tfoot tr td");
    await expect(footerCells).toHaveCount(3);
    await expect(footerCells.nth(1)).toContainText("초과 입금");
    await expect(footerCells.nth(2)).toHaveText("");
    await deleteButton(page, "입금 줄", "2026-09-20").click();
    await expect(revenueSection(page)).toContainText("입금 줄이 없습니다");
    await expect(page.getByRole("button", { name: "입금 줄 추가" })).toHaveCount(1);
    await expect(statusArea(page).nth(1).getByRole("button", { name: "되돌리기" })).toHaveCount(1);
    await expect(footerCells).toHaveCount(3);
  });

  test("(D-7612) 완료 프로젝트 — 행동 열 · 삭제 0 · 표 위 `완료 프로젝트 · 삭제 불가` 하나", async ({ page }) => {
    const seeded = await seedRevenueProject({ issued: ISSUED_TWO, paid: [{ entryDate: "2026-09-20", amount: krw(330_000) }] });
    await db.update(projects).set({ status: "completed" }).where(eq(projects.id, projectIdOf(seeded.projectUrl)));
    await grantFinanceRole();
    const finance = await createFixtureUser({ roleId: "role-ceo" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, finance.email, finance.password);
    await page.goto(seeded.projectUrl);
    await expect(revenueTable(page, "발행 줄").locator("th", { hasText: "계산서" })).toHaveCount(1);
    await expect(revenueSection(page).locator("th", { hasText: "행동" })).toHaveCount(0);
    await expect(revenueSection(page).getByRole("button", { name: /삭제$/ })).toHaveCount(0);
    await expect(revenueSection(page).getByText("완료 프로젝트 · 삭제 불가", { exact: true })).toHaveCount(1);
  });

  test("(D7) 담당 PM 1280은 삭제 · 행동 열 0 / 경영관리 1000은 행동 열(빈 셀)만 · 375는 보이는 삭제 0", async ({ page }) => {
    const seeded = await seedRevenueProject({ issued: ISSUED_TWO, paid: [{ entryDate: "2026-09-20", amount: krw(330_000) }] });
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, seeded.email, seeded.password);
    await page.goto(seeded.projectUrl);
    await expect(revenueTable(page, "발행 줄")).toBeVisible();
    await expect(revenueSection(page).getByRole("button", { name: /삭제$/ })).toHaveCount(0);
    await expect(revenueSection(page).locator("th", { hasText: "행동" })).toHaveCount(0);

    await page.context().clearCookies();
    await grantFinanceRole();
    const finance = await createFixtureUser({ roleId: "role-ceo" });
    await page.setViewportSize({ width: 1000, height: 900 });
    await login(page, finance.email, finance.password);
    await page.goto(seeded.projectUrl);
    await expect(revenueSection(page).locator("th", { hasText: "행동" })).toHaveCount(2);
    await expect(revenueSection(page).getByRole("button", { name: /삭제$/ })).toHaveCount(0);
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(revenueSection(page).getByRole("button", { name: /삭제$/ }).filter({ visible: true })).toHaveCount(0);
  });

  test("(Q1 · D12) 발행 요청이 이어진 발행 줄 셋 — `삭제`는 aria-disabled + `발행 요청 연결 · 삭제 불가` · 이어지지 않은 줄만 켜짐 · 1024 발행 표 가로 넘침 0", async ({ page }) => {
    const seeded = await seedRevenueProject({});
    const projectId = projectIdOf(seeded.projectUrl);
    const requests = ["2026-09-01", "2026-09-02", "2026-09-03"].map((date, index) => ({ id: randomUUID(), isNew: true as const, desiredIssueDate: date, amount: krw(1_000_000), memo: `차수 ${index + 1}` }));
    // 발행 요청은 담당 PM이 올린다(requested_by는 실제 사람).
    const [owner] = await db.select({ pmUserId: projects.pmUserId }).from(projects).where(eq(projects.id, projectId));
    await saveProjectLedger({ id: owner?.pmUserId ?? "", roleId: DEFAULT_ROLE_ID }, projectId, { seenStatus: "bidding", issueRequests: requests });
    await saveProjectLedger(SYSTEM_VIEWER, projectId, {
      seenStatus: "bidding",
      revenue: {
        issuedEntries: [
          ...requests.map((request) => ({ id: randomUUID(), isNew: true as const, entryDate: request.desiredIssueDate, amount: request.amount, note: request.memo, fromIssueRequestId: request.id })),
          { id: randomUUID(), isNew: true as const, entryDate: "2026-09-10", amount: krw(500_000), note: "따로" },
        ],
      },
    });
    await grantFinanceRole();
    const finance = await createFixtureUser({ roleId: "role-ceo" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, finance.email, finance.password);
    await page.goto(seeded.projectUrl);
    for (const date of ["2026-09-01", "2026-09-02", "2026-09-03"]) {
      const blocked = deleteButton(page, "발행 줄", date);
      await expect(blocked).toHaveAttribute("aria-disabled", "true");
      await expect(blocked).toHaveAccessibleDescription("발행 요청 연결 · 삭제 불가");
    }
    await expect(deleteButton(page, "발행 줄", "2026-09-10")).not.toHaveAttribute("aria-disabled", "true");
    // aria-disabled 버튼은 포커스를 지킨다 — Enter로 눌러도 아무 일 없음.
    await deleteButton(page, "발행 줄", "2026-09-01").focus();
    await page.keyboard.press("Enter");
    await expect(statusArea(page).first()).not.toContainText("삭제됨");
    await page.setViewportSize({ width: 1024, height: 900 });
    const issued = revenueTable(page, "발행 줄");
    await expect(deleteButton(page, "발행 줄", "2026-09-01")).toBeVisible();
    // 표를 감싼 가로 스크롤 상자(overflow-x auto · scroll)의 넘침 — 없으면 문서.
    const { scrollWidth, clientWidth } = await measureLocator(issued, (node) => {
      let box: HTMLElement | null = node.parentElement;
      while (box && !["auto", "scroll"].includes(getComputedStyle(box).overflowX)) box = box.parentElement;
      const target = box ?? document.documentElement;
      return { scrollWidth: target.scrollWidth, clientWidth: target.clientWidth };
    });
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    const [stored] = await db.select().from(revenueEntries).where(and(eq(revenueEntries.projectId, projectId), eq(revenueEntries.entryDate, "2026-09-01")));
    expect(stored?.archivedAt).toBeNull();
  });

  test("(DECISIONS 2026-11-13 · §7-19) 발행 표 `계산서` 칸 마지막 행동 → 다른 칸 `삭제` 가로 간격 >= 32px (1280 · 1024)", async ({ page }) => {
    await openAsFinance(page, { issued: ISSUED_TWO });
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      const del = deleteButton(page, "발행 줄", "2026-09-05");
      await expect(del).toBeVisible();
      const gap = await measureLocator(del, (node) => {
        const deleteCell = node.closest("td");
        const invoiceCell = deleteCell?.previousElementSibling;
        const controls = invoiceCell?.querySelectorAll("button, a");
        const last = controls?.item((controls?.length ?? 1) - 1);
        if (!last) throw new Error("계산서 칸 행동 없음");
        return node.getBoundingClientRect().left - last.getBoundingClientRect().right;
      });
      expect(gap, `${width}px 간격`).toBeGreaterThanOrEqual(32);
    }
  });

  test("(D-7608) 입금일 칸 max = KST 오늘 · 새 입금 줄 내일 → 일괄 저장 → 그 칸 `미래 입금일 · 오늘까지 날짜 고르기` · 입금 표 `오류 1칸 · 전부 거부`", async ({ page }) => {
    const seeded = await openAsFinance(page, { issued: ISSUED_TWO, paid: [{ entryDate: "2026-09-20", amount: krw(330_000) }] });
    const today = kstToday(new Date());
    const paid = revenueTable(page, "입금 줄");
    await page.getByRole("button", { name: "입금 줄 추가" }).click();
    const newDate = paid.getByLabel("입금일").last();
    await expect(newDate).toHaveAttribute("max", today);
    await newDate.fill(addDays(today, 1));
    const rejected = page.waitForResponse((response) => isServerAction(response.request()));
    await newDate.focus();
    await page.keyboard.press("Control+s");
    await rejected;
    const dateCell = paid.locator("tbody tr:not([aria-hidden])").last().locator('td[aria-invalid="true"]');
    await expect(dateCell).toHaveCount(1);
    await expect(dateCell).toContainText("미래 입금일 · 오늘까지 날짜 고르기");
    await expect(paid.locator("tfoot").getByText("오류 1칸 · 전부 거부", { exact: true })).toBeVisible();
    expect(await db.select().from(revenueEntries).where(eq(revenueEntries.projectId, projectIdOf(seeded.projectUrl)))).toHaveLength(3);
  });
});

// 13.1-01 감사 D1 — 「계산 불가 · 금액 상한 초과 · …」는 숫자가 아니라 이유 글이다. 숫자 묶음(nowrap)에 넣으면 폰에서 한 덩어리(275px)가
// 꺾이지 않아 문서가 가로로 넘쳤다(320 · 375에서 scrollWidth 387). 이유 글은 줄바꿈되고, 어느 폭에서도 문서가 넘치지 않는다.
test.describe("금액 범위 밖 계약 · 발행 요청 — 이유 글은 줄바꿈 (13.1-01 D1)", () => {
  // 승인 합계는 상한 안이어야 승인된다(13.1-01) — 상한 999,999,999,999의 부가세 포함 합계가 범위 밖이다. 이 큰 견적은 이 테스트에만
  // 필요하다 — 남기면 같은 DB를 쓰는 다른 화면 스펙(mobile-320 /pnl 폰 목록)에 12자리 수익금이 서서 문서가 넘친다. 끝나면(실패해도) 그 견적 줄을 지운다.
  const overCapProjects: string[] = [];
  test.afterEach(async () => {
    for (const projectId of overCapProjects.splice(0)) {
      await db.delete(quoteLines).where(inArray(quoteLines.revisionId, db.select({ id: quoteRevisions.id }).from(quoteRevisions).where(eq(quoteRevisions.projectId, projectId))));
    }
  });

  test("승인 합계 999,999,999,999 · 요청 9,500억 — 320 · 375 · 768에서 이유 글이 nowrap이 아니고 문서 가로 넘침 0", async ({ browser }) => {
    const seeded = await seedRevenueProject({ quoteAmounts: [500_000_000_000, 499_999_999_999] });
    const projectId = seeded.projectUrl.split("/").at(-1) ?? "";
    overCapProjects.push(projectId);
    const [project] = await db.select({ pmUserId: projects.pmUserId }).from(projects).where(eq(projects.id, projectId));
    if (!project) throw new Error("프로젝트 없음");
    await db.update(quoteRevisions).set({ customerApprovedAt: new Date(`${addDays(kstToday(new Date()), -1)}T03:00:00Z`) }).where(eq(quoteRevisions.projectId, projectId));
    await insertIssueRequest(
      SYSTEM_VIEWER,
      { id: randomUUID(), projectId, requestedBy: project.pmUserId, desiredIssueDate: kstToday(new Date()), amountCurrency: "KRW", amountForeignAmount: null, amountFxRate: "1.0000", amountAmountKrw: 950_000_000_000, memo: null },
      db,
    );
    await grantFinanceRole();
    await upsertVisibility(SYSTEM_VIEWER, { roleId: "role-ceo", infoItem: "quote.amount", visible: true });
    const finance = await createFixtureUser({ roleId: "role-ceo" });

    for (const width of [320, 375, 768]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      await login(page, finance.email, finance.password);
      await page.goto(seeded.projectUrl);
      await expect(contractValue(page)).toContainText(KRW_RANGE_UNAVAILABLE);
      await page.evaluate(() => document.fonts.ready);
      const measured = await measurePage(
        page,
        (text) => {
          // 이유 글을 품은 가장 안쪽 요소(보이는 것만) — 그 요소의 white-space가 글이 꺾일 수 있는지를 정한다.
          const holders = Array.from(document.querySelectorAll<HTMLElement>("body *")).filter(
            (element) =>
              (element.textContent ?? "").includes(text) &&
              element.getBoundingClientRect().width > 0 &&
              !Array.from(element.children).some((child) => (child.textContent ?? "").includes(text)),
          );
          return {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            whiteSpaces: holders.map((element) => getComputedStyle(element).whiteSpace),
          };
        },
        KRW_RANGE_UNAVAILABLE,
      );
      expect(measured.whiteSpaces.length, `${width}`).toBeGreaterThan(0);
      expect(measured.whiteSpaces.filter((value) => value === "nowrap"), `${width}`).toEqual([]);
      expect(measured.scrollWidth, `${width}`).toBeLessThanOrEqual(measured.clientWidth);
      await context.close();
    }
  });
});
