import { eq } from "drizzle-orm";
import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { db } from "@/db/client";
import { expenseEvidenceReviews, projects } from "@/db/schema";
import { setupExpenseProject } from "@/test/integration/fixtures/expenses";
import { approvedExpenseWithEvidence, approvedExpenseWithoutEvidence } from "@/test/integration/fixtures/payments";
import { linkCardUsage } from "@/test/integration/fixtures/settlements";
import { login, makeViewer } from "./project-pnl-helpers";
import { linkEvidenceRecord, makeEvidenceViewer, makeExpensePrivate, orphanCurrentDocs, PRIVATE_EVIDENCE_TYPE } from "./pnl-evidence-helpers";
import { loginAsSysadmin } from "./row-actions-helpers";

// 13-05(PL-03 · PL-06) — 근거 화면 `/pnl/{id}`(UI-SPEC §S3). C(근거 보기 = 손익 보기 + pnl.amount)는 줄 → 문서 → 증빙을 보고,
// B(pnl.amount 숨김) · 보관 열람권 없는 C는 같은 주소가 404(layout 문턱 — 스트리밍 앞에서 판정). 4폭 DOM 감사 · Codex 검토는 13-06.

const tierNav = (page: Page) => page.getByRole("navigation", { name: "굳기" });
const rowWith = (page: Page, text: string) => page.locator("tbody tr", { hasText: text });

test.describe("손익 근거 화면 S3 (13-05)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("C는 `/pnl/{id}`에서 승인 지출결의 번호를 보고, B는 같은 주소가 404", async ({ page, browser }) => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    await login(page, await makeEvidenceViewer());
    const url = `/pnl/${fx.projectId}`;
    expect((await page.goto(url))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: approved.number, exact: true })).toHaveAttribute("href", `/expenses/${approved.expenseId}`);

    const other = await browser.newPage();
    await login(other, await makeViewer({ pnl: true }));
    expect((await other.goto(url))?.status()).toBe(404);
    await other.close();
  });

  test("프로젝트 정보 숨김 G+C — 주소는 라우트 id로 만들고 제목은 `—`", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await login(page, await makeEvidenceViewer({ hidden: ["project.value"] }));
    expect((await page.goto(`/pnl/${fx.projectId}`))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("—");
    // 프로젝트 상세는 project.value를 못 보면 404다(projects/[id] 문턱) — 막다른 `프로젝트 열기`를 그리지 않는다(13-06 독립 검토 NOTE 5).
    await expect(page.getByRole("link", { name: "프로젝트 열기" })).toHaveCount(0);
    expect(await page.locator(`main a[href="/projects/${fx.projectId}"]`).count()).toBe(0);
    const hrefs = await tierNav(page).getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
    expect(hrefs).toHaveLength(4);
    for (const href of hrefs) expect(href.startsWith(`/pnl/${fx.projectId}`)).toBe(true);
    expect(await page.locator('main a[href*="undefined"]').count()).toBe(0);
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

  test("「선택 링크」 넷 · aria-current, 「빈 굳기」 0건이면 `이 굳기의 근거가 없습니다` + `전체 보기`, 「견적 실행가 행」", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await login(page, await makeEvidenceViewer());
    await page.goto(`/pnl/${fx.projectId}`);

    const links = tierNav(page).getByRole("link");
    await expect(links).toHaveText(["전체", "증빙 확정 1", "승인됨 0", "실행가 추정 2"]);
    await expect(links.nth(0)).toHaveAttribute("aria-current", "page");
    await expect(rowWith(page, "견적 실행가")).toHaveCount(2);

    await links.nth(1).click();
    await expect(page).toHaveURL(/\?tier=proven$/);
    await expect(tierNav(page).getByRole("link", { name: "증빙 확정 1" })).toHaveAttribute("aria-current", "page");
    await expect(rowWith(page, "견적 실행가")).toHaveCount(0);

    await tierNav(page).getByRole("link", { name: "승인됨 0" }).click();
    await expect(page.getByText("이 굳기의 근거가 없습니다", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "전체 보기", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/pnl/${fx.projectId}$`));
    await expect(tierNav(page).getByRole("link", { name: "전체" })).toHaveAttribute("aria-current", "page");
  });

  test("「숨김 건수」 — 못 보는 문서는 `열람할 수 없는 문서 1건` · 줄 비용 `—` · `남은 실행가` 없음, 숨긴 증빙 2건도 `비공개 증빙 있음` 숫자 없이", async ({ page }) => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx, fx.lines.split);
    for (const name of ["개인카드사", "개인카드사 둘"]) await linkEvidenceRecord(approved.expenseId, { evidenceType: PRIVATE_EVIDENCE_TYPE, nameOnDocument: name });
    await linkCardUsage(fx.pm, fx.lines.noVendor);
    await login(page, await makeEvidenceViewer({ viewScope: "team", hidden: ["card_usage.amount"] }));
    await page.goto(`/pnl/${fx.projectId}`);

    const hiddenDocs = rowWith(page, "열람할 수 없는 문서 1건");
    await expect(hiddenDocs).toHaveCount(1);
    const cardGroup = page.locator("tbody tr", { hasText: "현장 진행 인력" });
    await expect(cardGroup).toContainText("줄 비용 —");
    await expect(cardGroup).not.toContainText("남은 실행가");

    const privateRow = rowWith(page, "비공개 증빙 있음");
    await expect(privateRow).toHaveCount(1);
    expect(await privateRow.innerText()).not.toMatch(/\d/);
    await expect(rowWith(page, "증빙 파일 1건")).toHaveCount(1);
  });

  // 13-06 독립 검토 SF-1(사용자 카드 추천안) — 고른 굳기에 못 보는 문서가 있으면 행 합이 S1 숫자와 다를 수 있다는 한 줄. 건수 · 금액 없음.
  test("「볼 수 없는 문서 있음」 — 고른 굳기에 숨긴 문서가 있으면 한 줄(건수 · 금액 없음), 숨긴 문서뿐이면 빈 화면도 같은 말", async ({ page }) => {
    const fx = await setupExpenseProject();
    const proven = await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    const approved = await approvedExpenseWithoutEvidence(fx, fx.lines.split);
    await linkCardUsage(fx.pm, fx.lines.noVendor);
    await login(page, await makeEvidenceViewer({ hidden: ["expense.amount"] }));
    const note = page.getByText("볼 수 없는 문서 있음", { exact: true });
    const leak = /볼 수 없는 문서[^<"\\]{0,12}\d/;

    // 증빙 확정 = 숨긴 지출결의 하나뿐 → 빈 화면 문구가 「근거 없음」이 아니라 같은 한 줄.
    await page.goto(`/pnl/${fx.projectId}?tier=proven`);
    await expect(note).toHaveCount(1);
    await expect(page.getByText("이 굳기의 근거가 없습니다", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "전체 보기", exact: true })).toBeVisible();

    // 승인됨 = 숨긴 지출결의 + 보이는 카드 사용 → 카드 행 + 한 줄.
    await page.goto(`/pnl/${fx.projectId}?tier=approved`);
    await expect(note).toHaveCount(1);
    await expect(page.locator("tbody td", { hasText: /^\d{5}-K\d{4}$/ })).toHaveCount(1);
    expect(await page.locator("main").innerText()).not.toMatch(leak);

    for (const tier of ["proven", "approved"]) {
      for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
        const body = await (await page.request.get(`/pnl/${fx.projectId}?tier=${tier}`, { headers })).text();
        expect(body).toContain("볼 수 없는 문서 있음");
        expect(body).not.toMatch(leak);
        for (const secret of [proven.expenseId, proven.number, approved.expenseId, approved.number]) expect(body).not.toContain(secret);
      }
    }

    // 전체 보기는 줄마다 `열람할 수 없는 문서 N건`(13-05)이 맡는다 — 한 줄은 거른 굳기에서만.
    await page.goto(`/pnl/${fx.projectId}`);
    await expect(note).toHaveCount(0);
  });

  test("「볼 수 없는 문서 있음」 — 문서를 다 보는 C에게는 없다", async ({ page }) => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    await login(page, await makeEvidenceViewer());
    for (const tier of ["proven", "approved"]) {
      await page.goto(`/pnl/${fx.projectId}?tier=${tier}`);
      await expect(page.getByRole("navigation", { name: "굳기" })).toBeVisible();
      await expect(page.getByText("볼 수 없는 문서 있음", { exact: true })).toHaveCount(0);
    }
  });

  test("「숨김 건수」 — 숨긴 05 파일만 있는 문서는 `비공개 증빙 있음` 한 줄이고 `증빙 파일` 글자가 없다", async ({ page }) => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    await makeExpensePrivate(approved.expenseId);
    await login(page, await makeEvidenceViewer({ viewScope: "team" }));
    await page.goto(`/pnl/${fx.projectId}`);

    await expect(page.getByRole("link", { name: approved.number, exact: true })).toBeVisible();
    await expect(rowWith(page, "비공개 증빙 있음")).toHaveCount(1);
    await expect(page.getByRole("table")).not.toContainText("증빙 파일");
  });

  test("「공급가액」 — 공급가 100,000 · 부가세 10,000 증빙의 하위 행 금액은 100,000이고 110,000이 없다", async ({ page }) => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    await linkEvidenceRecord(approved.expenseId, { supplyKrw: 100_000, vatKrw: 10_000 });
    await login(page, await makeEvidenceViewer());
    await page.goto(`/pnl/${fx.projectId}`);

    const sub = rowWith(page, "증빙 · ");
    await expect(sub).toHaveCount(1);
    await expect(sub).toContainText("2026-09-12");
    await expect(sub).toContainText("100,000");
    expect(await sub.innerText()).not.toContain("110,000");
  });

  test("「확인 낱말」 — 확인 기록만 다른 두 지출결의의 하위 행 끝 낱말이 확인됨 · 확인 전", async ({ page }) => {
    const fx = await setupExpenseProject();
    const confirmed = await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    const pending = await approvedExpenseWithEvidence(fx, fx.lines.split);
    for (const expenseId of [confirmed.expenseId, pending.expenseId]) {
      await db.delete(expenseEvidenceReviews).where(eq(expenseEvidenceReviews.expenseId, expenseId));
      await linkEvidenceRecord(expenseId, { supplyKrw: 300_000 });
    }
    await db.insert(expenseEvidenceReviews).values({ expenseId: confirmed.expenseId, status: "confirmed", reviewedBy: fx.ceo.id });
    await login(page, await makeEvidenceViewer());
    await page.goto(`/pnl/${fx.projectId}`);

    const words = await rowWith(page, "증빙 · ").evaluateAll((rows) => rows.map((row) => (row.querySelector("td")?.textContent ?? "").trim().split(" · ").at(-1)));
    expect(words).toEqual(["확인됨", "확인 전"]);
  });

  test("「계산 불가 그룹」 — 현재 견적에 없는 줄의 문서는 맨 아래 `계산 불가` 그룹(#pnl-uncomputable)", async ({ page }) => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    await orphanCurrentDocs(fx);
    await login(page, await makeEvidenceViewer());
    await page.goto(`/pnl/${fx.projectId}`);

    const anchor = page.locator("#pnl-uncomputable");
    await expect(anchor).toHaveText("계산 불가");
    // 그룹마다 제 tbody — 계산 불가 그룹이 마지막 tbody이고 그 안에 문서 행이 있다.
    const lastGroup = page.locator("tbody").last();
    await expect(lastGroup.locator("#pnl-uncomputable")).toHaveCount(1);
    await expect(lastGroup.getByRole("link", { name: approved.number, exact: true })).toBeVisible();
    // 계산 불가 문서는 굳기에 들지 않는다 — 굳기 칸 `—`, 선택 링크 건수에서 빠진다(UI-SPEC S3 그림 · 숫자 링크 규칙).
    await expect(rowWith(page, approved.number).locator("td").last()).toHaveText("—");
    await expect(tierNav(page).getByRole("link")).toHaveText(["전체", "증빙 확정 0", "승인됨 0", "실행가 추정 3"]);
  });

  // 13-06 Codex 후보 9 실측 — 문서 번호 링크가 브라우저 기본 파랑이면 강조색이 둘이 된다(SYSTEM §0 · §7-19).
  test("문서 번호 링크는 선택 링크와 같은 글자색 · 밑줄", async ({ page }) => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    await login(page, await makeEvidenceViewer());
    await page.goto(`/pnl/${fx.projectId}`);

    const style = (selector: ReturnType<Page["locator"]>) =>
      selector.evaluate((el) => {
        const css = getComputedStyle(el);
        return { color: css.color, line: css.textDecorationLine };
      });
    const tier = await style(tierNav(page).getByRole("link").nth(1)); // 현재 항목(전체)은 강한 글자라 그 옆 링크와 댄다
    const doc = await style(page.getByRole("link", { name: approved.number, exact: true }));
    expect(doc).toEqual(tier);
  });

  test("키보드 — 선택 링크 넷 다음 Tab이 문서 번호 링크", async ({ page }) => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    await login(page, await makeEvidenceViewer());
    await page.goto(`/pnl/${fx.projectId}`);

    await tierNav(page).getByRole("link").last().focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: approved.number, exact: true })).toBeFocused();
  });
});
