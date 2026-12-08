import { test, expect, type Page } from "@playwright/test";
import { login, makeViewer, pnlBlock, pnlProject } from "./project-pnl-helpers";

// 13-03 S1 폰(375 · 320) — 문서 가로 넘침 0, 금액 묶음은 꺾이지 않고(nowrap) 칸 안에 들어간다(13자리 `1,234,567,890` 시드),
// 계산 불가는 PC와 같은 버튼을 탭해 펼친다(44px), 정보 면 접힘과 무관하게 블록이 보인다. 4폭 DOM 감사는 13-06.

async function assertNoOverflow(page: Page) {
  const block = pnlBlock(page);
  await expect(block).toBeVisible();
  const overflow = await page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
  // 묶음(inline span)은 scrollWidth · clientWidth가 늘 0이라 상자 끝으로 잰다 — 묶음 오른쪽 끝이 블록 · 화면 오른쪽 끝 안(13-03 검토 SF-2).
  const blockRight = await block.evaluate((node) => Math.min(node.getBoundingClientRect().right, window.innerWidth));
  const groups = await block.locator("[data-pnl-item]").evaluateAll(
    (nodes, limit) =>
      nodes.map((node) => ({ text: node.textContent ?? "", whiteSpace: getComputedStyle(node).whiteSpace, fits: node.getBoundingClientRect().right <= limit + 0.5 })),
    blockRight,
  );
  expect(groups.length).toBeGreaterThanOrEqual(6);
  for (const group of groups) {
    expect(group.whiteSpace, group.text).toBe("nowrap");
    expect(group.fits, group.text).toBe(true);
  }
  // 금액 묶음 하나는 한 줄 — 높이가 글자 한 줄을 넘지 않는다.
  const heights = await block.locator("[data-pnl-value]").evaluateAll((nodes) =>
    nodes.map((node) => node.getClientRects().length),
  );
  for (const rects of heights) expect(rects).toBe(1);
}

for (const width of [375, 320]) {
  test.describe(`프로젝트 상세 손익 블록 폰 ${width}`, () => {
    test.use({ viewport: { width, height: 800 } });

    test(`${width} — 13자리 금액도 넘침 0 · 묶음 nowrap, 정보 면이 접혀 있어도 블록이 보인다`, async ({ page }) => {
      const { fx } = await pnlProject([{ itemName: "큰 금액 줄", unitPrice: 1_234_567_890, execution: 100_000 }]);
      await login(page, await makeViewer({ pnl: true }));
      await page.goto(`/projects/${fx.projectId}`);

      await expect(page.getByRole("button", { name: "펼치기", exact: true })).toHaveAttribute("aria-expanded", "false");
      await expect(pnlBlock(page).locator("[data-pnl-value='quote']")).toHaveText("1,234,567,890");
      await assertNoOverflow(page);
    });

    test(`${width} — 계산 불가는 같은 버튼을 탭해 펼치고 버튼은 44×44 이상`, async ({ page }) => {
      const { fx } = await pnlProject([{ itemName: "견적가 0 줄", unitPrice: 0, execution: 500_000 }]);
      await login(page, await makeViewer({ pnl: true }));
      await page.goto(`/projects/${fx.projectId}`);

      const toggle = pnlBlock(page).getByRole("button", { name: "계산 불가 1건", exact: true });
      const box = await toggle.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      const controls = await toggle.getAttribute("aria-controls");
      const reasons = page.locator(`[id="${controls}"]`);
      await expect(reasons).toBeHidden();
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(reasons).toHaveText("계산 불가 · 견적 없음");
      await assertNoOverflow(page);
    });
  });
}
