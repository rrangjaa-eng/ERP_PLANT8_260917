import { randomUUID } from "node:crypto";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { createAccount } from "@/domain/auth/accounts";
import { teamIdByName } from "@/test/integration/approvals-fixtures";
import { setupExpenseProject } from "@/test/integration/fixtures/expenses";
import { approvedExpenseWithEvidence } from "@/test/integration/fixtures/payments";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { assignTeam } from "@/domain/org";
import { kstToday } from "@/lib/kst-date";
import { insertTempRole } from "./temp-roles";

// 13-03(PL-01 · PL-02 · PL-05 · PL-06) — 프로젝트 상세 손익 블록 S1(UI-SPEC §S1). 수익금 = 매출 기준 − 확정 비용(결정 U2),
// 줄 1 순서 `견적 · 확정 비용 · 수익금 · 예상 비용`(결정 P18). 계급 A(손익 보기 없음)는 블록이 DOM에 없다(T-13-13).
const TODAY = kstToday(new Date());

type Account = { userId: string; email: string; password: string };

// 손익 보기 계급 — 프로젝트 보기(회사 범위) + 선택: pnl 보기. 금액 항목(견적 · 발행)은 보이고 pnl.amount(근거)는 숨김 = 계급 B.
async function makeViewer(options: { pnl: boolean }): Promise<Account> {
  const role = await insertTempRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `E2E손익-${randomUUID().slice(0, 8)}`, workScope: "company" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects", action: "view", allowed: true });
  if (options.pnl) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "pnl", action: "view", allowed: true });
  for (const infoItem of ["project.value", "vendor.value", "team.value", "person.value", "quote.amount", "revenue.issued_amount", "pnl.amount"]) {
    await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: infoItem !== "pnl.amount" });
  }
  const email = `e2e-pnl-${randomUUID()}@example.test`;
  const { userId, tempPassword } = await createAccount(SYSTEM_VIEWER, { email, name: "E2E 손익", roleId: role.id });
  await assignTeam(SYSTEM_VIEWER, { userId, teamId: await teamIdByName("기획1팀"), effectiveFrom: TODAY });
  return { userId, email, password: tempPassword };
}

async function login(page: Page, account: Account) {
  await page.goto("/login");
  await page.getByLabel("이메일").fill(account.email);
  await page.getByLabel("비밀번호").fill(account.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

function pnlBlock(page: Page): Locator {
  return page.getByRole("group", { name: "손익", exact: true });
}

/** 금액 글자(`12,400,000` · `-200,000`)를 수로. */
function krw(text: string): number {
  const trimmed = text.trim();
  if (!/^-?[\d,]+$/.test(trimmed)) throw new Error(`금액 글자 아님: ${trimmed}`);
  return Number(trimmed.replace(/,/g, ""));
}

async function valueOf(block: Locator, key: string): Promise<number> {
  return krw(await block.locator(`[data-pnl-value="${key}"]`).innerText());
}

test.describe("프로젝트 상세 손익 블록 S1 (13-03)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("계급 B는 정보 면을 펼치지 않고 줄 1 `견적 · 확정 비용 · 수익금 · 예상 비용`을 보고 수익금 = 견적 − 확정 비용, 계급 A는 블록이 없다", async ({ page, browser }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    const viewer = await makeViewer({ pnl: true });
    await login(page, viewer);
    await page.goto(`/projects/${fx.projectId}`);

    const block = pnlBlock(page);
    await expect(block).toBeVisible();
    const labels = await block.locator("[data-pnl-line='numbers'] [data-pnl-label]").allInnerTexts();
    expect(labels).toEqual(["견적", "확정 비용", "수익금", "예상 비용"]);
    const quote = await valueOf(block, "quote");
    const confirmed = await valueOf(block, "confirmed");
    expect(confirmed).toBeGreaterThan(0);
    expect(await valueOf(block, "profit")).toBe(quote - confirmed);

    const noPnl = await makeViewer({ pnl: false });
    const other = await browser.newPage();
    await login(other, noPnl);
    await other.goto(`/projects/${fx.projectId}`);
    await expect(other.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(pnlBlock(other)).toHaveCount(0);
    await other.close();
  });
});
