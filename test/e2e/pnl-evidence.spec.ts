import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { test, expect } from "@playwright/test";
import { db } from "@/db/client";
import { projects } from "@/db/schema";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { createAccount } from "@/domain/auth/accounts";
import { assignTeam } from "@/domain/org";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { kstToday } from "@/lib/kst-date";
import { teamIdByName } from "@/test/integration/approvals-fixtures";
import { setupExpenseProject } from "@/test/integration/fixtures/expenses";
import { approvedExpenseWithEvidence } from "@/test/integration/fixtures/payments";
import { login, makeViewer, type Account } from "./project-pnl-helpers";
import { loginAsSysadmin } from "./row-actions-helpers";
import { insertTempRole } from "./temp-roles";

// 13-05(PL-03 · PL-06) — 근거 화면 `/pnl/{id}`(UI-SPEC §S3). C(근거 보기 = 손익 보기 + pnl.amount)는 줄 → 문서를 보고,
// B(pnl.amount 숨김) · 보관 열람권 없는 C는 같은 주소가 404(layout 문턱 — 스트리밍 앞에서 판정).

const INFO_ITEMS = [
  "project.value",
  "vendor.value",
  "team.value",
  "person.value",
  "quote.amount",
  "revenue.issued_amount",
  "pnl.amount",
  "expense.value",
  "expense.amount",
  "card_usage.value",
  "card_usage.amount",
  "evidence.value",
  "evidence.amount",
];

// 근거 보기 계급 C — 프로젝트 · 지출결의 · 손익 보기(회사 범위) + 금액 항목 전부.
async function makeEvidenceViewer(): Promise<Account> {
  const role = await insertTempRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `E2E근거-${randomUUID().slice(0, 8)}`, workScope: "company" });
  for (const menu of ["projects", "expenses", "pnl"]) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu, action: "view", allowed: true });
  for (const infoItem of INFO_ITEMS) await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: true });
  const email = `e2e-pnl-evidence-${randomUUID()}@example.test`;
  const { userId, tempPassword } = await createAccount(SYSTEM_VIEWER, { email, name: "E2E 근거", roleId: role.id });
  await assignTeam(SYSTEM_VIEWER, { userId, teamId: await teamIdByName("기획1팀"), effectiveFrom: kstToday(new Date()) });
  return { userId, email, password: tempPassword };
}

test.describe("손익 근거 화면 S3 (13-05)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("C는 `/pnl/{id}`에서 승인 지출결의 번호를 보고, B는 같은 주소가 404", async ({ page, browser }) => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    await login(page, await makeEvidenceViewer());
    const url = `/pnl/${fx.projectId}`;
    expect((await page.goto(url))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(approved.number, { exact: true })).toBeVisible();

    const other = await browser.newPage();
    await login(other, await makeViewer({ pnl: true }));
    expect((await other.goto(url))?.status()).toBe(404);
    await other.close();
  });

  test("보관 프로젝트 주소는 보관 열람권 없는 C에게 404", async ({ page }) => {
    const fx = await setupExpenseProject();
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, fx.projectId));
    await login(page, await makeEvidenceViewer());
    expect((await page.goto(`/pnl/${fx.projectId}`))?.status()).toBe(404);
  });

  test("`/pnl/reserves`는 여전히 리저브 대장", async ({ page }) => {
    await loginAsSysadmin(page);
    expect((await page.goto("/pnl/reserves"))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "리저브 대장" })).toBeVisible();
  });
});
