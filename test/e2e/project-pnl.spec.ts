import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { test, expect, type Locator } from "@/test/e2e/helpers/test";
import { db } from "@/db/client";
import { projects, quoteLines } from "@/db/schema";
import { reopenCompletedProject } from "@/domain/settlements/reopen";
import { setupExpenseProject } from "@/test/integration/fixtures/expenses";
import { approvedExpenseWithEvidence, approvedExpenseWithoutEvidence } from "@/test/integration/fixtures/payments";
import { linkCardUsage } from "@/test/integration/fixtures/settlements";
import { approve, expenseWorld, instanceOf, invalidateExpenseEvidence } from "@/test/integration/fixtures/pnl-snapshot";
import { makeEvidenceViewer, orphanCurrentDocs } from "./pnl-evidence-helpers";
import { krw, login, makeViewer, pnlBlock, pnlProject, projectWithConfirmedCost, setProjectStatus, tokenAsColor, valueOf } from "./project-pnl-helpers";

// 13-03(PL-01 · PL-02 · PL-05 · PL-06) — 프로젝트 상세 손익 블록 S1(UI-SPEC §S1). 수익금 = 매출 기준 − 확정 비용(결정 U2),
// 줄 1 순서 `견적 · 확정 비용 · 수익금 · 예상 비용`(결정 P18). 계급 A(손익 보기 없음)는 블록이 DOM에 없다(T-13-13).
// 공용 설정(수익률 기준선)은 바꾸지 않는다 — 시드 기본 15(N7). 기준선 값별 경계는 test/unit/pnl/pnl-lines.test.ts.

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

  test("항등식 · 수익금 식 — 줄 1 확정 비용 + 줄 2 `승인됨` · `실행가 추정` = 예상 비용, 수익금 = 견적 − 확정 비용(예상 비용을 빼지 않는다), 굳기 낱말은 지정 색", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    await approvedExpenseWithoutEvidence(fx, fx.lines.split);
    await login(page, await makeViewer({ pnl: true }));
    await page.goto(`/projects/${fx.projectId}`);

    const block = pnlBlock(page);
    await expect(block).toBeVisible();
    const quote = await valueOf(block, "quote");
    const confirmed = await valueOf(block, "confirmed");
    const expected = await valueOf(block, "expected");
    const approved = await valueOf(block, "approved");
    const estimated = await valueOf(block, "estimated");
    expect(confirmed).toBeGreaterThan(0);
    expect(approved).toBeGreaterThan(0);
    expect(estimated).toBeGreaterThan(0);
    // 「항등식」
    expect(confirmed + approved + estimated).toBe(expected);
    // 「수익금 식」
    const profit = await valueOf(block, "profit");
    expect(profit).toBe(quote - confirmed);
    expect(profit).not.toBe(quote - expected);

    // 줄 2는 두 묶음 — `증빙 확정` 금액은 줄 1 확정 비용이라 다시 쓰지 않는다(P18).
    const tierWords = await block.locator("[data-pnl-line='tiers'] [data-pnl-tier-word]").allInnerTexts();
    expect(tierWords).toEqual(["승인됨", "실행가 추정"]);
    await expect(block.getByText("증빙 확정", { exact: true })).toHaveCount(0);
    const accent = await tokenAsColor(page, "--status-accent");
    const muted = await tokenAsColor(page, "--status-muted");
    expect(await block.getByText("승인됨", { exact: true }).evaluate((node) => getComputedStyle(node).color)).toBe(accent);
    expect(await block.getByText("실행가 추정", { exact: true }).evaluate((node) => getComputedStyle(node).color)).toBe(muted);

    // 진행 중 — 기준 줄에 고정 문구가 없다.
    await expect(block.locator("[data-pnl-line='basis']")).toHaveText("공급가액 · 매출 기준 견적 합계");
    await expect(block.locator("[data-pnl-line='reasons']")).toHaveCount(0);
  });

  test("계산 불가 · 견적 합계 0 — 수익률 `—`, 비용 숫자는 그대로, `계산 불가 1건` 버튼을 Enter · Space로 펼치고 닫는다(툴팁 없음)", async ({ page }) => {
    const { fx } = await pnlProject([{ itemName: "견적가 0 줄", unitPrice: 0, execution: 500_000 }]);
    await login(page, await makeViewer({ pnl: true }));
    await page.goto(`/projects/${fx.projectId}`);

    const block = pnlBlock(page);
    await expect(block.locator("[data-pnl-value='rate']")).toHaveText("—");
    expect(await valueOf(block, "expected")).toBe(500_000);
    expect(await valueOf(block, "estimated")).toBe(500_000);

    const toggle = block.getByRole("button", { name: "계산 불가 1건", exact: true });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(await toggle.getAttribute("title")).toBeNull();
    const controls = await toggle.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    const reasons = page.locator(`[id="${controls}"]`);
    await expect(reasons).toBeHidden();

    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(reasons).toBeVisible();
    await expect(reasons).toHaveText("계산 불가 · 견적 없음");
    await page.keyboard.press("Space");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(reasons).toBeHidden();
  });

  test("음수 수익금은 하이픈 마이너스이고 붉은색이 아니다", async ({ page }) => {
    const projectId = await projectWithConfirmedCost(1_200_000);
    await login(page, await makeViewer({ pnl: true }));
    await page.goto(`/projects/${projectId}`);

    const block = pnlBlock(page);
    const profit = block.locator("[data-pnl-value='profit']");
    await expect(profit).toHaveText("-200,000");
    const danger = await tokenAsColor(page, "--status-danger");
    const strong = await tokenAsColor(page, "--text-strong");
    expect(await profit.evaluate((node) => getComputedStyle(node).color)).toBe(strong);
    expect(await profit.evaluate((node) => getComputedStyle(node).color)).not.toBe(danger);
  });

  test("수익률 기준선 — 시드 기본 15에서 10.0%는 위험색, 25.0%는 기본 색", async ({ page }) => {
    const below = await projectWithConfirmedCost(900_000);
    const above = await projectWithConfirmedCost(750_000);
    await login(page, await makeViewer({ pnl: true }));

    await page.goto(`/projects/${below}`);
    const danger = await tokenAsColor(page, "--status-danger");
    const strong = await tokenAsColor(page, "--text-strong");
    const belowRate = pnlBlock(page).locator("[data-pnl-value='rate']");
    await expect(belowRate).toHaveText("10.0%");
    expect(await belowRate.evaluate((node) => getComputedStyle(node).color)).toBe(danger);

    await page.goto(`/projects/${above}`);
    const aboveRate = pnlBlock(page).locator("[data-pnl-value='rate']");
    await expect(aboveRate).toHaveText("25.0%");
    expect(await aboveRate.evaluate((node) => getComputedStyle(node).color)).toBe(strong);
  });

  test("고정 전 — 완료 프로젝트(스냅샷 없음)는 기준 줄 끝에 ` · 고정 전`", async ({ page }) => {
    const { fx } = await pnlProject([{ itemName: "완료 줄", unitPrice: 2_000_000, execution: 1_000_000 }]);
    await setProjectStatus(fx.projectId, "completed");
    await login(page, await makeViewer({ pnl: true }));
    await page.goto(`/projects/${fx.projectId}`);

    await expect(pnlBlock(page).locator("[data-pnl-line='basis']")).toHaveText("공급가액 · 매출 기준 견적 합계 · 고정 전");
  });
});

// 13-06(PL-06 · PL-03 입구) — 근거 보기(C)에게만 S1 숫자가 근거 화면 링크다. B는 링크 요소 자체가 없다(서버가 links를 넘기지 않음).
test.describe("S1 숫자 링크 (13-06)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("C 계급 확정 비용 링크 — 누르면 `/pnl/{id}?tier=proven`이고 선택 링크 `증빙 확정`이 현재 항목", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await login(page, await makeEvidenceViewer());
    await page.goto(`/projects/${fx.projectId}`);

    const confirmed = pnlBlock(page).locator("[data-pnl-value='confirmed'] a");
    await expect(confirmed).toHaveAttribute("href", `/pnl/${fx.projectId}?tier=proven`);
    await confirmed.click();
    await expect(page).toHaveURL(new RegExp(`/pnl/${fx.projectId}\\?tier=proven$`));
    await expect(page.getByRole("navigation", { name: "굳기" }).getByRole("link", { name: /^증빙 확정/ })).toHaveAttribute("aria-current", "page");
  });

  test("C 계급 네 숫자 링크 — 견적 · 예상 비용 → `/pnl/{id}`, 확정 비용 · 수익금 → `?tier=proven`(결정 P19), 수익금을 누르면 증빙 확정 거름", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await login(page, await makeEvidenceViewer());
    await page.goto(`/projects/${fx.projectId}`);

    const block = pnlBlock(page);
    const linkOf = (key: string) => block.locator(`[data-pnl-value='${key}'] a`);
    await expect(linkOf("quote")).toHaveAttribute("href", `/pnl/${fx.projectId}`);
    await expect(linkOf("expected")).toHaveAttribute("href", `/pnl/${fx.projectId}`);
    await expect(linkOf("confirmed")).toHaveAttribute("href", `/pnl/${fx.projectId}?tier=proven`);
    await expect(linkOf("profit")).toHaveAttribute("href", /\?tier=proven$/);
    // 수익률 글자는 링크가 아니다(UI-SPEC 「네 값」).
    expect(await block.locator("[data-pnl-value='rate'] a").count()).toBe(0);
    expect(await block.locator("[data-pnl-line='numbers'] a").count()).toBe(4);

    await linkOf("profit").click();
    await expect(page).toHaveURL(new RegExp(`/pnl/${fx.projectId}\\?tier=proven$`));
    await expect(page.getByRole("navigation", { name: "굳기" }).getByRole("link", { name: /^증빙 확정/ })).toHaveAttribute("aria-current", "page");
  });

  test("문서 보기 — C 계급 · 줄 없는 문서를 모두 보면 이유 줄 끝 `문서 보기`가 근거 화면 계산 불가 그룹으로 간다", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await orphanCurrentDocs(fx);
    await login(page, await makeEvidenceViewer());
    await page.goto(`/projects/${fx.projectId}`);

    const block = pnlBlock(page);
    await block.getByRole("button", { name: /^계산 불가 \d+건$/ }).click();
    const docs = block.getByRole("link", { name: "문서 보기", exact: true });
    await expect(docs).toHaveAttribute("href", `/pnl/${fx.projectId}#pnl-uncomputable`);
    await docs.click();
    await expect(page).toHaveURL(new RegExp(`/pnl/${fx.projectId}#pnl-uncomputable$`));
    await expect(page.locator("#pnl-uncomputable")).toBeVisible();
  });

  test("문서 보기 없음 — 못 보는 카드 사용 문서가 섞이면 `문서 보기` 0, `담당 PM` 글자", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await linkCardUsage(fx.pm, fx.lines.noVendor);
    await orphanCurrentDocs(fx);
    await login(page, await makeEvidenceViewer({ hidden: ["card_usage.amount"] }));
    await page.goto(`/projects/${fx.projectId}`);

    const block = pnlBlock(page);
    await block.getByRole("button", { name: /^계산 불가 \d+건$/ }).click();
    await expect(block.locator("[data-pnl-line='reasons']")).toContainText("담당 PM");
    expect(await block.getByRole("link", { name: "문서 보기" }).count()).toBe(0);
  });

  test("근거 화면 머리 링크 — `/pnl/{id}` 머리 S1의 확정 비용 · 수익금도 `?tier=proven`", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await login(page, await makeEvidenceViewer());
    await page.goto(`/pnl/${fx.projectId}`);

    const block = pnlBlock(page);
    await expect(block.locator("[data-pnl-value='confirmed'] a")).toHaveAttribute("href", `/pnl/${fx.projectId}?tier=proven`);
    await expect(block.locator("[data-pnl-value='profit'] a")).toHaveAttribute("href", `/pnl/${fx.projectId}?tier=proven`);
    await expect(block.locator("[data-pnl-value='quote'] a")).toHaveAttribute("href", `/pnl/${fx.projectId}`);
  });

  test("B 계급 링크 없음 — 본문에 `/pnl/` 링크 0, 숫자는 글자", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await login(page, await makeViewer({ pnl: true }));
    await page.goto(`/projects/${fx.projectId}`);

    await expect(pnlBlock(page)).toBeVisible();
    expect(await page.locator('main a[href^="/pnl/"]').count()).toBe(0);
    expect(await pnlBlock(page).locator("a").count()).toBe(0);
  });
});

// 13-10(PL-04) — 정산 최종 승인 때 굳힌 값을 화면이 읽는다. 승인 뒤 변화는 숫자를 바꾸지 않고 `승인 이후 변경 있음`으로만(결정 R10 · P8),
// 지금 확정 비용 금액은 근거 보기(C)에게만, 목록에는 변경 표시가 없다(결정 Q8). 픽스처: 13-10 통합(증빙 붙은 지출결의 · 분할 · 카드).
test.describe("손익 고정 (13-10)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.setTimeout(240_000);

  // 픽스처가 발행 1,000,000을 넣어 매출 기준은 발행 합계다.
  const LIVE_BASIS = "공급가액 · 매출 기준 발행 합계 1,000,000";
  const FROZEN_BASIS = /^공급가액 · 매출 기준 발행 합계 1,000,000 · 정산 승인 \d{4}-\d{2}-\d{2} 고정$/;
  const NUMBER_KEYS = ["quote", "confirmed", "profit", "expected"] as const;
  const numbersOf = async (block: Locator) => Promise.all(NUMBER_KEYS.map((key) => valueOf(block, key)));

  test("「고정 줄」 · 「승인 이후 변경 있음 B 금액 없음」 · 「C 지금 확정 비용」 — 승인 뒤 증빙 무효에도 네 숫자는 승인 때 값, 근거 화면도 같은 변경 줄", async ({ page }) => {
    const world = await expenseWorld();
    await approve(world);
    const viewerB = await makeViewer({ pnl: true });
    const viewerC = await makeEvidenceViewer();

    await login(page, viewerC);
    await page.goto(`/projects/${world.projectId}`);
    const frozenBlock = pnlBlock(page);
    await expect(frozenBlock.locator("[data-pnl-line='basis']")).toHaveText(FROZEN_BASIS);
    await expect(frozenBlock.locator("[data-pnl-line='change']")).toHaveCount(0);
    const atApproval = await numbersOf(frozenBlock);

    await invalidateExpenseEvidence(world);

    await page.reload();
    const block = pnlBlock(page);
    await expect(block.locator("[data-pnl-line='basis']")).toHaveText(FROZEN_BASIS);
    expect(await numbersOf(block)).toEqual(atApproval);
    const changeC = block.locator("[data-pnl-line='change']");
    await expect(changeC).toHaveText(/^승인 이후 변경 있음 · 지금 확정 비용 [\d,]+$/);
    const changeText = await changeC.innerText();
    expect(krw(changeText.split("지금 확정 비용 ")[1] ?? "")).toBeLessThan(atApproval[1] ?? 0);

    await page.goto(`/pnl/${world.projectId}`);
    await expect(pnlBlock(page).locator("[data-pnl-line='change']")).toHaveText(changeText);

    await page.context().clearCookies();
    await login(page, viewerB);
    await page.goto(`/projects/${world.projectId}`);
    const blockB = pnlBlock(page);
    await expect(blockB.locator("[data-pnl-line='basis']")).toHaveText(FROZEN_BASIS);
    await expect(blockB.locator("[data-pnl-line='change']")).toHaveText("승인 이후 변경 있음");
    await expect(blockB).not.toContainText("지금 확정 비용");
  });

  test("「고정 남은 실행가」 — 근거 화면 분할 줄 그룹 머리글은 트레이스 실행가 − 문서 합, 승인 뒤 견적 줄 실행가를 바꿔도 그대로", async ({ page }) => {
    // 분할 줄 실행가 10,000,000 · 승인 지출결의 6,000,000(플랜 사례 1,000,000 · 600,000의 10배 꼴 — 13-10 통합 픽스처).
    const world = await expenseWorld();
    await approve(world);
    await login(page, await makeEvidenceViewer());

    await page.goto(`/pnl/${world.projectId}`);
    await expect(page.getByText("남은 실행가 4,000,000", { exact: false })).toHaveCount(1);

    await db.update(quoteLines).set({ executionAmountKrw: 12_000_000 }).where(eq(quoteLines.id, world.fx.lines.split));
    await page.reload();
    await expect(page.getByText("남은 실행가 4,000,000", { exact: false })).toHaveCount(1);
    await expect(page.getByText("남은 실행가 6,000,000", { exact: false })).toHaveCount(0);
  });

  test("「되돌리기 뒤 고정 없음」 — 완료를 되돌리면 기준 줄에 고정 문구가 없다", async ({ page }) => {
    const world = await expenseWorld();
    await approve(world);
    await login(page, await makeEvidenceViewer());
    await page.goto(`/projects/${world.projectId}`);
    await expect(pnlBlock(page).locator("[data-pnl-line='basis']")).toHaveText(FROZEN_BASIS);

    await reopenCompletedProject(world.ceo, { projectId: world.projectId, reason: "정산 금액 다시 확인", expectedInstanceVersion: (await instanceOf(world.documentId)).version });

    await page.reload();
    const block = pnlBlock(page);
    await expect(block.locator("[data-pnl-line='basis']")).toHaveText(LIVE_BASIS);
    await expect(block.locator("[data-pnl-line='change']")).toHaveCount(0);
  });

  test("「목록 변경 표시 없음」 — 승인 뒤 증빙 무효인 고정 프로젝트도 `/pnl` 행에는 `승인 이후 변경 있음`이 없다", async ({ page }) => {
    const world = await expenseWorld();
    await approve(world);
    await invalidateExpenseEvidence(world);
    const tag = `PF${randomUUID().slice(0, 8)}`;
    const name = `${tag} 고정목록-${randomUUID().slice(0, 6)}`;
    await db.update(projects).set({ name }).where(eq(projects.id, world.projectId));

    await login(page, await makeEvidenceViewer());
    expect((await page.goto(`/pnl?q=${tag}&year=all`))?.status()).toBe(200);
    const row = page.locator("main table tbody tr:not([class*='collapsedRow'])", { hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row).not.toContainText("승인 이후 변경 있음");
    await expect(page.locator("main")).not.toContainText("승인 이후 변경 있음");
  });
});
