import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { test, expect, type Page } from "@playwright/test";
import { db } from "@/db/client";
import { projects, quoteLines } from "@/db/schema";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { saveQuoteLines } from "@/domain/quotes/lines";
import { firstSelectableSubcategory } from "@/test/support/quote-subcategory";
import { teamIdByName } from "@/test/integration/approvals-fixtures";
import { login, makeViewer, pnlProject, type Account } from "./project-pnl-helpers";
import { makeEvidenceViewer } from "./pnl-evidence-helpers";
import { loginAsSysadmin } from "./row-actions-helpers";
import { checkPrinciples } from "./principles-check";
import { isStrict } from "./design-principles";

// 13-07(PL-03 목록 한 길) — `/pnl` 프로젝트별 손익 목록(UI-SPEC §S2). 계급은 이름이 아니라 권한으로 만든다(PL-07):
// A = pnl 보기 없음 · B = 손익 보기(pnl.amount 숨김) · C = B + pnl.amount · G = B에서 project.value만 숨김 · G+C = C에서 project.value만 숨김.
// B · C · G는 기획1팀 범위(viewScope team) — 범위 밖 프로젝트는 경영관리팀으로 옮긴다. 목록은 공유 DB라 `?q=`(이름 앞 표지)로 좁힌다.

type Seeded = { id: string; name: string };

const rowsOf = (page: Page) => page.locator("main table tbody tr");
const rowWith = (page: Page, text: string) => page.locator("main table tbody tr", { hasText: text });

/** 시드 프로젝트 이름을 `{표지} {라벨}-{난수}`로 — 검색은 표지만 싣는다(주소 · RSC 페이로드에 전체 이름이 들지 않게). */
async function taggedProject(tag: string, label: string): Promise<Seeded & { revisionId: string; lineId: string }> {
  const { fx, lineIds } = await pnlProject([{ itemName: "손익 목록 줄", unitPrice: 1_000_000, execution: 900_000 }]);
  const name = `${tag} ${label}-${randomUUID().slice(0, 6)}`;
  await db.update(projects).set({ name }).where(eq(projects.id, fx.projectId));
  return { id: fx.projectId, name, revisionId: fx.revisionId, lineId: lineIds[0] ?? "" };
}

async function signIn(page: Page, account: Account) {
  await page.context().clearCookies();
  await login(page, account);
}

const B = () => makeEvidenceViewer({ viewScope: "team", hidden: ["pnl.amount"] });
const C = () => makeEvidenceViewer({ viewScope: "team" });

test.describe("손익 목록 S2 (13-07)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("B는 범위 안 행(프로젝트명 · 수익금 · 굳기)을 보고 범위 밖 이름은 페이지에 없다, 행 링크는 `/projects/{id}`", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const inside = await taggedProject(tag, "범위안");
    const outside = await taggedProject(tag, "범위밖");
    await db.update(projects).set({ teamId: await teamIdByName("경영관리팀") }).where(eq(projects.id, outside.id));

    await signIn(page, await B());
    expect((await page.goto(`/pnl?q=${tag}`))?.status()).toBe(200);
    await expect(page.locator('[data-ui="screen-title"]')).toHaveText("손익");
    const row = rowWith(page, inside.name);
    await expect(row).toHaveCount(1);
    // 수익금 = 매출 기준(견적 1,000,000) − 확정 비용 0(실행가 900,000은 추정) — 결정 U2. 다른 금액 칸을 그리면 빨갛다.
    await expect(row.locator("td").nth(1)).toHaveText("1,000,000");
    await expect(row.locator("td").nth(2)).toHaveText("실행가 추정");
    await expect(row.getByRole("link", { name: inside.name })).toHaveAttribute("href", `/projects/${inside.id}`);
    await expect(rowsOf(page)).toHaveCount(1);
    expect(await page.locator('main a[href^="/pnl/"]').count()).toBe(0);
    const html = await page.content();
    expect(html.includes(outside.name)).toBe(false);
    expect(html.includes(outside.id)).toBe(false);
  });

  // 13-07 Task 2 — page-chrome 「화면 사용성 원칙」 순회에서 옮겼다: 기획 PM(A)은 이제 404라 원칙 검사가 목록을 재려면 손익 보기 계급이어야 한다.
  test("화면 사용성 원칙(막는 모드) — B 계급 `/pnl` 목록", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    await taggedProject(tag, "원칙");
    await signIn(page, await B());
    const routes = [`/pnl?q=${tag}`];
    const report = await checkPrinciples(page, routes, { strict: isStrict(process.env.DESIGN_PRINCIPLES_STRICT) });
    expect(report.map((entry) => entry.route)).toEqual(routes);
  });

  test("C의 행 링크는 `/pnl/{id}`", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const project = await taggedProject(tag, "근거");
    await signIn(page, await C());
    await page.goto(`/pnl?q=${tag}`);
    await expect(rowWith(page, project.name).getByRole("link", { name: project.name })).toHaveAttribute("href", `/pnl/${project.id}`);
  });

  test("A(pnl 보기 없음)는 `/pnl`이 404", async ({ page }) => {
    await signIn(page, await makeViewer({ pnl: false }));
    expect((await page.goto("/pnl"))?.status()).toBe(404);
  });

  test("시드 시스템 관리자는 `/pnl`에서 제목 「손익」과 표를 본다, `/pnl/reserves`는 여전히 리저브 대장", async ({ page }) => {
    await loginAsSysadmin(page);
    expect((await page.goto("/pnl"))?.status()).toBe(200);
    await expect(page.locator('[data-ui="screen-title"]')).toHaveText("손익");
    await expect(page.locator("main table")).toBeVisible();
    await expect(page.getByRole("link", { name: "리저브 대장" })).toHaveCount(0);
    expect((await page.goto("/pnl/reserves"))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "리저브 대장" })).toBeVisible();
  });

  test("음수 조정 굳기 — 음수 승인 조정 줄만 있는 프로젝트 행의 굳기 칸은 DTO weakestTier 그대로 `승인됨`", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const project = await taggedProject(tag, "음수조정");
    await db.update(quoteLines).set({ lineStatus: "cancelled" }).where(eq(quoteLines.id, project.lineId));
    await saveQuoteLines(SYSTEM_VIEWER, project.revisionId, {
      rows: [
        {
          id: randomUUID(),
          isNew: true as const,
          subcategory: (await firstSelectableSubcategory()).value,
          itemName: "대납 조정",
          unitPrice: { currency: "KRW" as const, amount: 0, fxRate: 1 },
          execution: { currency: "KRW" as const, amount: -50_000, fxRate: 1 },
          lineKind: "adjustment" as const,
        },
      ],
    });
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    await expect(rowWith(page, project.name).locator("td").nth(2)).toHaveText("승인됨");
  });

  for (const [label, hidden] of [
    ["G", ["pnl.amount", "project.value"]],
    ["G+C", ["project.value"]],
  ] as const) {
    test(`프로젝트 정보 숨김 ${label} — 행 · 수익금 · 굳기는 그대로, 프로젝트명 칸은 \`—\` · 표 안 링크 0 · 응답에 id · 이름 없음`, async ({ page }) => {
      const tag = `PL${randomUUID().slice(0, 8)}`;
      const project = await taggedProject(tag, "정보숨김");
      await signIn(page, await makeEvidenceViewer({ viewScope: "team", hidden }));
      expect((await page.goto(`/pnl?q=${tag}`))?.status()).toBe(200);
      await expect(rowsOf(page)).toHaveCount(1);
      const cells = rowsOf(page).first().locator("td");
      await expect(cells.nth(0)).toHaveText("—");
      await expect(cells.nth(1)).toHaveText("1,000,000");
      await expect(cells.nth(2)).toHaveText("실행가 추정");
      expect(await page.locator("main table a").count()).toBe(0);
      const html = await page.content();
      expect(html.includes(project.id)).toBe(false);
      expect(html.includes(project.name)).toBe(false);
    });
  }
});
