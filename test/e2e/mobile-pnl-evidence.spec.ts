import { test, expect, type Locator, type Page } from "@/test/e2e/helpers/test";
import { measureAll, measureLocator, measurePage, visibleBox } from "./helpers/measure";
import { setupExpenseProject } from "@/test/integration/fixtures/expenses";
import { approvedExpenseWithEvidence, approvedExpenseWithoutEvidence } from "@/test/integration/fixtures/payments";
import { linkCardUsage } from "@/test/integration/fixtures/settlements";
import { login, pnlProject, tapReach } from "./project-pnl-helpers";
import { linkEvidenceRecord, makeEvidenceViewer } from "./pnl-evidence-helpers";

// 13-05 S3 폰(375 · 320) — 증빙 하위 행이 없고 문서 행 접힌 줄에 `증빙 N건`(보이는 하위 항목 + 보이는 05 파일), 행은 두 줄 이하,
// 선택 링크는 2열 격자 44px 두 줄, 링크 터치 44 이상, 가로 넘침 0. 4폭 DOM 감사는 13-06.

async function overflowOf(page: Page): Promise<number> {
  return measurePage(page, () => {
    const root = document.scrollingElement ?? document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
}

const CARD_NUMBER = /^\d{5}-K\d{4}$/;

/** 감사 시드 R — 증빙 붙은 지출결의(증빙 확정 · 링크) + 증빙 없는 지출결의(승인됨 · 링크) + 카드 사용(승인됨 · 링크 없는 번호). */
async function seedLinkedAndPlainRows() {
  const fx = await setupExpenseProject();
  const withEvidence = await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
  await linkEvidenceRecord(withEvidence.expenseId, { supplyKrw: 100_000, vatKrw: 10_000 });
  await approvedExpenseWithoutEvidence(fx, fx.lines.split);
  await linkCardUsage(fx.pm, fx.lines.noVendor);
  return { projectId: fx.projectId, docNumber: withEvidence.number };
}

function mainRowOf(page: Page, cell: Locator): Locator {
  return page.locator("tbody tr", { has: cell }).filter({ visible: true });
}

/** 첫 칸 글자가 놓인 줄 수(말줄임으로 가려져도 줄 상자가 따로 잡히면 센다). */
function firstCellLines(row: Locator): Promise<number> {
  return measureLocator(row.locator("td").first(), (cell) => {
    const tops = new Set<number>();
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) if (rect.width > 0 && rect.height > 0) tops.add(Math.round(rect.top));
    }
    return tops.size;
  });
}

for (const width of [375, 320]) {
  test.describe(`손익 근거 화면 폰 ${width}`, () => {
    test.use({ viewport: { width, height: 800 } });

    test(`${width} — 하위 행 없음 · 접힌 줄 \`증빙 2건\` · 행 두 줄 이하 · 선택 링크 2열 44 · 링크 44 · 넘침 0`, async ({ page }) => {
      const fx = await setupExpenseProject();
      const approved = await approvedExpenseWithEvidence(fx);
      await linkEvidenceRecord(approved.expenseId, { supplyKrw: 100_000, vatKrw: 10_000 });
      await login(page, await makeEvidenceViewer());
      await page.goto(`/pnl/${fx.projectId}`);

      const docLink = page.getByRole("link", { name: approved.number, exact: true });
      await expect(docLink).toBeVisible();
      // 하위 행(증빙 · … / 증빙 파일 N건)은 폰에 없다 — 증빙은 문서 화면에서 본다.
      await expect(page.locator("tbody tr", { hasText: "증빙 · " }).filter({ visible: true })).toHaveCount(0);
      await expect(page.locator("tbody tr", { hasText: "증빙 파일" }).filter({ visible: true })).toHaveCount(0);
      // 접힌 줄: 보이는 증빙 기록 1 + 보이는 05 파일 1.
      await expect(page.locator("tbody tr", { hasText: "증빙 2건" }).filter({ visible: true })).toHaveCount(1);

      // 문서 행 = 주 행 + 접힌 줄, 주 행 칸 글자는 한 줄 — 글자 노드의 줄 위치(top)만 센다(44px 링크 상자는 글자 줄이 아니다).
      const mainRow = page.locator("tbody tr", { has: docLink });
      const lines = await measureAll(mainRow.locator("td"), (cells) =>
        cells.filter((cell) => getComputedStyle(cell).display !== "none").map((cell) => {
          const tops = new Set<number>();
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const rect of range.getClientRects()) if (rect.width > 0 && rect.height > 0) tops.add(Math.round(rect.top));
          }
          return { text: cell.textContent ?? "", tops: [...tops] };
        }),
      );
      for (const line of lines) expect(line.tops.length, JSON.stringify(line)).toBeLessThanOrEqual(1);

      // 선택 링크 넷 — 2열 두 줄, 각 44 이상.
      const boxes = await measureAll(page
        .getByRole("navigation", { name: "굳기" })
        .getByRole("link"), (links) => links.map((link) => link.getBoundingClientRect()).map((rect) => ({ top: Math.round(rect.top), left: Math.round(rect.left), height: rect.height, width: rect.width })));
      expect(boxes).toHaveLength(4);
      expect(new Set(boxes.map((box) => box.top)).size).toBe(2);
      expect(new Set(boxes.map((box) => box.left)).size).toBe(2);
      for (const box of boxes) {
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
      }

      const reach = await tapReach(docLink);
      expect(reach.height).toBeGreaterThanOrEqual(44);
      expect(reach.width).toBeGreaterThanOrEqual(44);
      const open = await visibleBox(page.getByRole("link", { name: "프로젝트 열기", exact: true }));
      expect(open.height).toBeGreaterThanOrEqual(44);

      expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    });

    // 13-06 독립 DOM 감사 D1 — 링크 있는 문서 주 행이 44 링크 상자로 부풀지 않는다(링크 없는 카드 사용 주 행과 같은 높이).
    // 보이는 링크 상자는 글자 크기 그대로이고, 누르는 영역은 투명 히트 영역으로 44×44 이상(SYSTEM §3 · DECISIONS 2026-10-29).
    test(`${width} — 문서 주 행 높이 = 링크 없는 주 행 · 누르는 영역 44 (D1)`, async ({ page }) => {
      const fx = await seedLinkedAndPlainRows();
      await login(page, await makeEvidenceViewer());
      await page.goto(`/pnl/${fx.projectId}`);
      const docLink = page.getByRole("link", { name: fx.docNumber, exact: true });
      const cardRow = mainRowOf(page, page.locator("td", { hasText: CARD_NUMBER }));
      await expect(cardRow).toHaveCount(1);
      const docRow = mainRowOf(page, docLink);
      const [docHeight, cardHeight] = [(await visibleBox(docRow)).height, (await visibleBox(cardRow)).height];
      expect(docHeight, `문서 행 ${docHeight} · 카드 행 ${cardHeight}`).toBeLessThanOrEqual(cardHeight + 0.5);
      const reach = await tapReach(docLink);
      expect(reach.box.height).toBeLessThan(44);
      expect(reach.height).toBeGreaterThanOrEqual(44);
      expect(reach.width).toBeGreaterThanOrEqual(44);
      expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    });

    // 13-06 독립 DOM 감사 D4 — 문서 번호(링크 · 카드 번호)는 폰 주 행 안에서 한 줄. 칸보다 길면(13자리 금액 줄 320) 한 줄 말줄임이고
    // 전체 글자는 링크 이름 · 문서 화면이 맡는다. 표는 감싸개 안, 누르는 영역은 그대로 44 이상.
    test(`${width} — 문서 번호 한 줄 · 13자리 금액 줄도 표가 감싸개 안 (D4)`, async ({ page }) => {
      const fx = await seedLinkedAndPlainRows();
      const big = await pnlProject([{ itemName: "큰 금액 줄", unitPrice: 2_000_000_000, execution: 1_234_567_890 }]);
      const bigDoc = await approvedExpenseWithEvidence(big.fx, big.lineIds[0]);
      await login(page, await makeEvidenceViewer());

      await page.goto(`/pnl/${fx.projectId}`);
      const docRow = mainRowOf(page, page.getByRole("link", { name: fx.docNumber, exact: true }));
      const cardRow = mainRowOf(page, page.locator("td", { hasText: CARD_NUMBER }));
      expect(await firstCellLines(docRow)).toBe(1);
      expect(await firstCellLines(cardRow)).toBe(1);
      expect(await overflowOf(page)).toBeLessThanOrEqual(0);

      await page.goto(`/pnl/${big.fx.projectId}`);
      const bigLink = page.getByRole("link", { name: bigDoc.number, exact: true });
      const bigRow = mainRowOf(page, bigLink);
      expect(await firstCellLines(bigRow)).toBe(1);
      expect((await visibleBox(bigRow)).height).toBeLessThan(50);
      const fits = await measureLocator(page.locator("main table"), (table) => table.getBoundingClientRect().width <= (table.parentElement?.getBoundingClientRect().width ?? 0) + 0.5);
      expect(fits).toBe(true);
      const reach = await tapReach(bigLink);
      expect(reach.height).toBeGreaterThanOrEqual(44);
      expect(reach.width).toBeGreaterThanOrEqual(44);
      expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    });
  });
}
