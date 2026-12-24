import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { measureAll, measureLocator, measurePage, visibleBox } from "./helpers/measure";
import { hitBox, login, makeViewer, pnlBlock, pnlProject, tapReach } from "./project-pnl-helpers";
import { makeEvidenceViewer } from "./pnl-evidence-helpers";

// 13-03 S1 폰(375 · 320) — 문서 가로 넘침 0, 금액 묶음은 꺾이지 않고(nowrap) 칸 안에 들어간다(13자리 `1,234,567,890` 시드),
// 계산 불가는 PC와 같은 버튼을 탭해 펼친다(44px), 정보 면 접힘과 무관하게 블록이 보인다. 4폭 DOM 감사는 13-06.

async function assertNoOverflow(page: Page) {
  const block = pnlBlock(page);
  await expect(block).toBeVisible();
  const overflow = await measurePage(page, () => {
    const root = document.scrollingElement ?? document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
  // 묶음(inline span)은 scrollWidth · clientWidth가 늘 0이라 상자 끝으로 잰다 — 묶음 오른쪽 끝이 블록 · 화면 오른쪽 끝 안(13-03 검토 SF-2).
  const blockRight = await measureLocator(block, (node) => Math.min(node.getBoundingClientRect().right, window.innerWidth));
  const groups = await measureAll(block.locator("[data-pnl-item]"),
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
  const heights = await measureAll(block.locator("[data-pnl-value]"), (nodes) =>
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
      const box = await visibleBox(toggle);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      const controls = await toggle.getAttribute("aria-controls");
      const reasons = page.locator(`[id="${controls}"]`);
      await expect(reasons).toBeHidden();
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(reasons).toHaveText("계산 불가 · 견적 없음");
      await assertNoOverflow(page);
    });

    // 13-06 독립 DOM 감사 D2 · D3 — 숫자 링크가 보이는 상자를 44로 키워 줄 1을 부풀리지 않는다(링크 없는 B와 같은 높이),
    // 누르는 영역은 투명 히트 영역으로 44×44 이상 — 한 글자 `0`(확정 비용 0)도 폭 44.
    test(`${width} — 숫자 링크 줄 1 높이 = 링크 없는 B · 누르는 영역 44×44(\`0\` 포함) (D2 · D3)`, async ({ page, browser }) => {
      const { fx } = await pnlProject([{ itemName: "큰 금액 줄", unitPrice: 1_234_567_890, execution: 100_000 }]);
      const url = `/projects/${fx.projectId}`;
      await login(page, await makeEvidenceViewer());
      await page.goto(url);
      const line = pnlBlock(page).locator("[data-pnl-line='numbers']");
      const links = line.getByRole("link");
      await expect(links).toHaveCount(4);
      await expect(pnlBlock(page).locator("[data-pnl-value='confirmed']")).toHaveText("0");
      for (const link of await links.all()) {
        const reach = await tapReach(link);
        const box = await hitBox(link);
        const name = (await link.textContent()) ?? "";
        expect.soft(reach.box.height, `${name} 보이는 높이`).toBeLessThan(44);
        expect.soft(box.height, `${name} 히트 영역 높이`).toBeGreaterThanOrEqual(44);
        expect.soft(box.width, `${name} 히트 영역 폭`).toBeGreaterThanOrEqual(44);
        // 가로로는 이웃 링크와 겹치지 않는다 — 실제로 눌리는 폭도 44.
        expect.soft(reach.width, `${name} 누르는 폭`).toBeGreaterThanOrEqual(44);
      }
      const linked = (await visibleBox(line)).height;

      const other = await browser.newPage({ viewport: { width, height: 800 } });
      await login(other, await makeViewer({ pnl: true }));
      await other.goto(url);
      const plainLine = pnlBlock(other).locator("[data-pnl-line='numbers']");
      await expect(plainLine.getByRole("link")).toHaveCount(0);
      const plain = (await visibleBox(plainLine)).height;
      await other.close();
      expect(linked, `링크 줄 ${linked} · 링크 없는 줄 ${plain}`).toBeLessThanOrEqual(plain + 0.5);
    });

    // 13 디자인 검토 D1 — 줄 1이 두 줄로 꺾여도 아래 줄 링크의 히트 영역이 위 줄 링크를 덮지 않는다:
    // 각 링크가 실제로 눌리는 높이(elementFromPoint)도 44 이상, 두 화면(/projects/{id} · /pnl/{id}) 모두.
    for (const path of ["projects", "pnl"]) {
      test(`${width} — /${path}/{id} 숫자 링크는 실제로 눌리는 높이도 44 이상(이웃 줄과 겹치지 않음) (D1)`, async ({ page }) => {
        const { fx } = await pnlProject([{ itemName: "큰 금액 줄", unitPrice: 1_234_567_890, execution: 100_000 }]);
        await login(page, await makeEvidenceViewer());
        await page.goto(`/${path}/${fx.projectId}`);
        const links = pnlBlock(page).locator("[data-pnl-line='numbers']").getByRole("link");
        await expect(links).toHaveCount(4);
        for (const link of await links.all()) {
          const name = (await link.textContent()) ?? "";
          const reach = await tapReach(link);
          expect.soft(reach.height, `${name} 실제로 눌리는 높이`).toBeGreaterThanOrEqual(44);
        }
      });
    }
  });
}
