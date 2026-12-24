import { expect, test, type Page } from "@/test/e2e/helpers/test";
import { measureAll, measureAttached, measureLocator, measurePage, visibleBox, waitForStreamSettled } from "./helpers/measure";

// React 스트리밍(Suspense)이 완성 내용을 `<div hidden id="S:0">`에 실어 보냈다가 $RC로 몰아서 드러내는 것을 흉내 낸다.
// 숨은 동안 측정 대상은 display:none 안에 있어 boundingBox()는 null, getBoundingClientRect()는 0이다.
const REVEAL_AFTER_MS = 800;

async function mountStreaming(page: Page, options: { reveal: boolean }): Promise<void> {
  await page.setContent(`
    <main>
      <div id="slot"></div>
      <div hidden id="S:0">
        <div id="box" style="width:200px;height:40px">
          <select aria-label="측정 대상"><option>가</option></select>
          <span id="live" aria-live="polite"></span>
        </div>
      </div>
    </main>
    <script>
      if (${options.reveal}) {
        setTimeout(() => {
          const hidden = document.getElementById("S:0");
          const slot = document.getElementById("slot");
          while (hidden.firstChild) slot.appendChild(hidden.firstChild);
          hidden.remove();
        }, ${REVEAL_AFTER_MS});
      }
    </script>
  `);
}

test("숨은 스트리밍 조각 안의 요소는 raw boundingBox()가 null이다(현상 대조)", async ({ page }) => {
  await mountStreaming(page, { reveal: true });
  expect(await page.locator("#box").boundingBox()).toBeNull();
});

test("visibleBox는 드러난 뒤의 실제 크기를 돌려준다", async ({ page }) => {
  await mountStreaming(page, { reveal: true });
  const box = await visibleBox(page.locator("#box"));
  expect(box.width).toBe(200);
  expect(box.height).toBe(40);
});

test("waitForStreamSettled 뒤에는 evaluate로 잰 폭이 0보다 크다(대기 없으면 0)", async ({ page }) => {
  await mountStreaming(page, { reveal: true });
  const measureWidth = () => page.evaluate(() => document.getElementById("box")?.getBoundingClientRect().width ?? -1);
  expect(await measureWidth()).toBe(0);
  await waitForStreamSettled(page);
  expect(await measureWidth()).toBeGreaterThan(0);
});

test("끝내 안 보이는 요소면 visibleBox가 실패한다", async ({ page }) => {
  await mountStreaming(page, { reveal: false });
  await expect(visibleBox(page.locator("#box"), { timeout: 500 })).rejects.toThrow(/not visible|visible/i);
});

test("measurePage는 스트림이 끝난 뒤 page.evaluate 결과를 돌려준다", async ({ page }) => {
  await mountStreaming(page, { reveal: true });
  const width = await measurePage(page, (id) => document.getElementById(id)?.getBoundingClientRect().width ?? -1, "box");
  expect(width).toBe(200);
});

test("measureLocator는 스트림 끝 + 대상 보임 뒤 locator.evaluate 결과를 돌려준다", async ({ page }) => {
  await mountStreaming(page, { reveal: true });
  const width = await measureLocator(page.locator("#box"), (el) => el.getBoundingClientRect().width);
  expect(width).toBe(200);
});

test("measureAll은 스트림 끝 뒤 locator.evaluateAll로 모든 대상의 폭을 잰다", async ({ page }) => {
  await mountStreaming(page, { reveal: true });
  const widths = await measureAll(page.locator("#box, select"), (els) => els.map((el) => el.getBoundingClientRect().width));
  expect(widths).toHaveLength(2);
  for (const width of widths) expect(width).toBeGreaterThan(0);
});

test("measureAttached는 크기 0인 빈 요소도 스트림이 끝난 뒤 붙은 자리에서 잰다", async ({ page }) => {
  await mountStreaming(page, { reveal: true });
  const parentWidth = await measureAttached(page.locator("#live"), (el) => el.parentElement?.getBoundingClientRect().width ?? -1);
  expect(parentWidth).toBe(200);
});

test("waitForStreamSettled는 B: 자리표시 template이 남아 있으면 기다린다", async ({ page }) => {
  await page.setContent(`
    <main><template id="B:0"></template><div id="fallback">로딩</div></main>
    <script>
      setTimeout(() => {
        document.getElementById("B:0").remove();
        document.getElementById("fallback").textContent = "완료";
      }, ${REVEAL_AFTER_MS});
    </script>
  `);
  expect(await page.locator("#fallback").textContent()).toBe("로딩");
  await waitForStreamSettled(page);
  expect(await page.locator("#fallback").textContent()).toBe("완료");
});
