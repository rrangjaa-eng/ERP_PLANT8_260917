import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, type Locator, type Page } from "@/test/e2e/helpers/test";
import { db } from "@/db/client";
import { expenses, projects } from "@/db/schema";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { createAccount } from "@/domain/auth/accounts";
import { assignTeam } from "@/domain/org";
import { CEO_ROLE_ID, DEFAULT_ROLE_ID, TEAM_LEAD_ROLE_ID } from "@/domain/permissions/roles";
import { createProject } from "@/domain/projects";
import { changeProjectStatus } from "@/domain/projects/status";
import { getCurrentQuoteRevision, saveQuoteLines } from "@/domain/quotes/lines";
import { setCustomerApproval } from "@/domain/quotes/revisions";
import { approvalBasis } from "@/repositories/quote-revisions";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertVendor } from "@/repositories/vendors";
import { kstToday } from "@/lib/kst-date";
import { firstSelectableSubcategory } from "@/test/support/quote-subcategory";
import { makePerson, teamIdByName } from "@/test/integration/approvals-fixtures";
import { testVendorAccount, type ExpenseFixture } from "@/test/integration/fixtures/expenses";
import { approvedExpenseWithEvidence } from "@/test/integration/fixtures/payments";
import { insertTempRole } from "./temp-roles";

import { measureLocator } from "./helpers/measure";
// 13-03 S1 E2E 공용 — 손익 보기 계급(B) · 시드 프로젝트 · 블록 DOM 읽기. 공용 설정(수익률 기준선)은 건드리지 않는다(N7 — 시드 기본 15).

export type Account = { userId: string; email: string; password: string };

const TODAY = kstToday(new Date());

/** 시드 프로젝트 기간 — 올해 1월 1일 ~ 내년 12월 31일(실행일 기준). `/pnl` 기본 보기(올해와 겹치는 기간)에 늘 들고, 종료일이 지나지 않아 자동 정산되지 않는다(13-08 SF-2 — 2026 고정이면 2027-01-01부터 목록이 빈다). */
const SEED_YEAR = Number(TODAY.slice(0, 4));
export const PNL_SEED_PERIOD = { startDate: `${SEED_YEAR}-01-01`, endDate: `${SEED_YEAR + 1}-12-31` } as const;

// 손익 보기 계급 — 프로젝트 보기(회사 범위) + 선택: pnl 보기. 금액 항목(견적 · 발행)은 보이고 pnl.amount(근거)는 숨김 = 계급 B.
export async function makeViewer(options: { pnl: boolean }): Promise<Account> {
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

export async function login(page: Page, account: Account) {
  await page.goto("/login");
  await page.getByLabel("이메일").fill(account.email);
  await page.getByLabel("비밀번호").fill(account.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

export function pnlBlock(page: Page): Locator {
  return page.getByRole("group", { name: "손익", exact: true });
}

/** 금액 글자(`12,400,000` · `-200,000`)를 수로. */
export function krw(text: string): number {
  const trimmed = text.trim();
  if (!/^-?[\d,]+$/.test(trimmed)) throw new Error(`금액 글자 아님: ${trimmed}`);
  return Number(trimmed.replace(/,/g, ""));
}

export async function valueOf(block: Locator, key: string): Promise<number> {
  return krw(await block.locator(`[data-pnl-value="${key}"]`).innerText());
}

export type SeedLine = { itemName: string; unitPrice: number; execution: number };

/**
 * 진행 중 프로젝트 하나(기획1팀 · 고객 승인 · 확인된 거래처) + 원화 견적 줄 — setupExpenseProject(통합 픽스처)와 같은 도메인 함수 순서에
 * 줄만 넘겨받는다. 지출결의를 올릴 수 있게 ExpenseFixture 모양으로 돌려준다(lines.* 는 첫 줄).
 */
export async function pnlProject(lines: SeedLine[]): Promise<{ fx: ExpenseFixture; lineIds: string[] }> {
  const pm = await makePerson("손익PM", DEFAULT_ROLE_ID, "기획1팀");
  const lead = await makePerson("손익팀장", TEAM_LEAD_ROLE_ID, "기획1팀");
  const ceo = await makePerson("손익대표", CEO_ROLE_ID, null);
  const client = await insertVendor(SYSTEM_VIEWER, { name: `손익클라이언트-${randomUUID()}`, normalizedName: `손익클라이언트-${randomUUID()}`, ...testVendorAccount() });
  const vendor = await insertVendor(SYSTEM_VIEWER, {
    name: `손익거래처-${randomUUID().slice(0, 8)}`,
    normalizedName: `손익거래처-${randomUUID()}`,
    defaultEvidenceType: "tax_invoice",
    ...testVendorAccount(),
    confirmedAt: new Date(),
  });
  const project = await createProject(pm, {
    clientId: client.id,
    teamId: await teamIdByName("기획1팀"),
    pmUserId: pm.id,
    name: `E2E손익-${randomUUID().slice(0, 8)}`,
    ...PNL_SEED_PERIOD,
  });
  const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
  if (!revision || !project.number) throw new Error("프로젝트 · 1차 차수가 없습니다");
  const subcategory = (await firstSelectableSubcategory()).value;
  const saved = await saveQuoteLines(SYSTEM_VIEWER, revision.id, {
    rows: lines.map((line) => ({
      id: randomUUID(),
      isNew: true as const,
      subcategory,
      itemName: line.itemName,
      vendorId: vendor.id,
      unitPrice: { currency: "KRW" as const, amount: line.unitPrice, fxRate: 1 },
      execution: { currency: "KRW" as const, amount: line.execution, fxRate: 1 },
    })),
  });
  const lineIds = lines.map((line) => {
    const found = saved.lines.find((row) => row.itemName === line.itemName)?.id;
    if (!found) throw new Error(`견적 줄 없음: ${line.itemName}`);
    return found;
  });
  await changeProjectStatus(lead, project.id, { from: "bidding", to: "in_progress" });
  const basis = await approvalBasis(SYSTEM_VIEWER, revision.id);
  await setCustomerApproval(pm, revision.id, { approvalBasis: "verbal", approvedOn: PNL_SEED_PERIOD.startDate, seenTotalKrw: basis.totalKrw, contentToken: basis.contentToken });
  const first = lineIds[0] ?? "";
  return {
    fx: {
      pm,
      lead,
      ceo,
      otherPm: pm,
      projectId: project.id,
      projectNumber: project.number,
      revisionId: revision.id,
      stageOneId: vendor.id,
      lines: { withVendor: first, noVendor: first, split: first },
    },
    lineIds,
  };
}

/** 줄 하나(견적 1,000,000)에 증빙 붙은 승인 지출결의 하나 — 공급가액을 confirmedKrw로 맞춘다(확정 비용 = 그 값). */
export async function projectWithConfirmedCost(confirmedKrw: number): Promise<string> {
  const { fx, lineIds } = await pnlProject([{ itemName: "기준선 줄", unitPrice: 1_000_000, execution: 900_000 }]);
  const approved = await approvedExpenseWithEvidence(fx, lineIds[0]);
  await db.update(expenses).set({ supplyAmountKrw: confirmedKrw }).where(eq(expenses.id, approved.expenseId));
  return fx.projectId;
}

export async function setProjectStatus(projectId: string, status: string) {
  await db.update(projects).set({ status }).where(eq(projects.id, projectId));
}

/** 토큰 색(`var(--status-danger)` 등)을 계산된 rgb 글자로. */
export function tokenAsColor(page: Page, name: string): Promise<string> {
  return page.evaluate((token) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${token})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);
}

/**
 * 링크의 누르는 영역(13-06 독립 DOM 감사 D1~D3) — 투명 ::after가 넓히므로 상자 크기 대신 링크 가운데를 지나는 가로 · 세로선에서
 * elementFromPoint가 그 링크를 가리키는 구간 길이로 잰다(mobile-next-turn.spec 선례). box는 보이는 링크 상자.
 */
export async function tapReach(link: Locator): Promise<{ width: number; height: number; box: { width: number; height: number } }> {
  await link.scrollIntoViewIfNeeded();
  return measureLocator(link, (el) => {
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const hits = (at: (step: number) => [number, number], from: number, to: number) => {
      let count = 0;
      for (let step = Math.floor(from); step <= Math.ceil(to); step += 1) {
        const [px, py] = at(step + 0.5);
        if (document.elementFromPoint(px, py)?.closest("a") === el) count += 1;
      }
      return count;
    };
    return {
      width: hits((step) => [step, y], rect.left - 60, rect.right + 60),
      height: hits((step) => [x, step], rect.top - 40, rect.bottom + 40),
      box: { width: rect.width, height: rect.height },
    };
  });
}

/**
 * 링크 투명 히트 영역(::after) 상자 — 링크 자신이 기준 상자(position: relative)일 때. 글 속 링크가 여러 줄로 흐르면 위아래 줄의
 * 히트 영역이 겹쳐(DECISIONS 2026-10-29 — 보이는 크기 불변) elementFromPoint 구간은 줄 간격으로 줄어든다 — 그래서 영역 자체를 잰다.
 */
export async function hitBox(link: Locator): Promise<{ width: number; height: number }> {
  return measureLocator(link, (el) => {
    const rect = el.getBoundingClientRect();
    const after = getComputedStyle(el, "::after");
    const px = (value: string) => Number.parseFloat(value) || 0;
    if (after.content === "none" || after.position !== "absolute") return { width: rect.width, height: rect.height };
    // 백분율 식이 소수 픽셀로 풀린다(43.98) — 화면 픽셀 단위로 반올림해 잰다.
    return { width: Math.round(rect.width - px(after.left) - px(after.right)), height: Math.round(rect.height - px(after.top) - px(after.bottom)) };
  });
}
