import { test, expect, type Page } from "@playwright/test";
import { setupExpenseProject } from "@/test/integration/fixtures/expenses";
import { approvedExpenseWithEvidence } from "@/test/integration/fixtures/payments";
import { login } from "./project-pnl-helpers";
import { linkEvidenceRecord, makeEvidenceViewer } from "./pnl-evidence-helpers";

// 13-05 S3 폰(375 · 320) — 증빙 하위 행이 없고 문서 행 접힌 줄에 `증빙 N건`(보이는 하위 항목 + 보이는 05 파일), 행은 두 줄 이하,
// 선택 링크는 2열 격자 44px 두 줄, 링크 터치 44 이상, 가로 넘침 0. 4폭 DOM 감사는 13-06.

async function overflowOf(page: Page): Promise<number> {
  return page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    return root.scrollWidth - root.clientWidth;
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
      const lines = await mainRow.locator("td").evaluateAll((cells) =>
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
      const boxes = await page
        .getByRole("navigation", { name: "굳기" })
        .getByRole("link")
        .evaluateAll((links) => links.map((link) => link.getBoundingClientRect()).map((rect) => ({ top: Math.round(rect.top), left: Math.round(rect.left), height: rect.height, width: rect.width })));
      expect(boxes).toHaveLength(4);
      expect(new Set(boxes.map((box) => box.top)).size).toBe(2);
      expect(new Set(boxes.map((box) => box.left)).size).toBe(2);
      for (const box of boxes) {
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
      }

      const link = await docLink.boundingBox();
      expect(link?.height ?? 0).toBeGreaterThanOrEqual(44);
      const open = await page.getByRole("link", { name: "프로젝트 열기", exact: true }).boundingBox();
      expect(open?.height ?? 0).toBeGreaterThanOrEqual(44);

      expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    });
  });
}
