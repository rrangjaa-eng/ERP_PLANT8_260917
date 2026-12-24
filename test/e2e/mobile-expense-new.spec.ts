import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { loginPage, waitForHydration } from "./leave-org";
import { setupExpenseE2E } from "./expense-fixture";
import { measureLocator, measurePage, visibleBox } from "./helpers/measure";

// 05-07 Task 1(R6-04 · UI-SPEC S14 · SYSTEM §7-8) — 폰 골라내기 시트: 계산된 `max-height`가 토큰 `--sheet-max-h`(뷰포트 높이 × 0.88, 동적 뷰포트 단위) 값이고
// 행동 줄 버튼 높이가 `--touch-min` 이상이다. 파일 이름이 `mobile-*`라 mobile-375 프로젝트가 잡는다. 기대 값은 계산된 토큰 값과 비교한다(px 리터럴 없음).

const PHONE = { width: 375, height: 800 };

async function tokenPx(page: Page, name: string): Promise<number> {
  return measurePage(page, (token) => {
    const probe = document.createElement("div");
    probe.style.cssText = `position:absolute;visibility:hidden;height:var(${token})`;
    document.body.append(probe);
    const height = probe.getBoundingClientRect().height;
    probe.remove();
    return height;
  }, name);
}

test.describe("폰 골라내기 시트 (R6-04)", () => {
  test("지급처 고르기 시트의 최대 높이는 --sheet-max-h이고 아래에 붙으며 행동 줄 버튼은 --touch-min 이상이다", async ({ browser, baseURL }) => {
    const fx = await setupExpenseE2E();
    const page = await loginPage(browser, baseURL, fx.pm, PHONE);
    await page.goto("/expenses/new");
    const trigger = page.getByRole("button", { name: "지급처 고르기" });
    await waitForHydration(trigger);
    await trigger.click();
    const sheet = page.getByRole("dialog", { name: "지급처 고르기" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("option").first()).toBeVisible();

    const sheetMax = await tokenPx(page, "--sheet-max-h");
    expect(sheetMax).toBeCloseTo(PHONE.height * 0.88, 0);
    const measured = await measureLocator(sheet, (element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return { maxHeight: parseFloat(style.maxHeight), bottom: box.bottom, height: box.height, innerHeight: window.innerHeight };
    });
    expect(measured.maxHeight).toBeCloseTo(sheetMax, 0);
    expect(measured.height).toBeLessThanOrEqual(sheetMax + 1);
    expect(measured.bottom).toBeCloseTo(measured.innerHeight, 0);

    const touchMin = await tokenPx(page, "--touch-min");
    const cancel = await visibleBox(sheet.getByRole("button", { name: /^취소/ }));
    const primary = await visibleBox(sheet.getByRole("button", { name: /^이 지급처로/ }));
    expect(cancel.height).toBeGreaterThanOrEqual(touchMin - 0.5);
    expect(primary.height).toBeGreaterThanOrEqual(touchMin - 0.5);
    // 1차가 2차의 두 배 폭(§7-8 시트 행동 줄).
    expect(primary.width / (cancel.width ?? 1)).toBeGreaterThan(1.8);

    // 닫기 x(폰만)도 터치 영역을 지킨다.
    const close = await visibleBox(sheet.getByRole("button", { name: "닫기" }));
    expect(close.height).toBeGreaterThanOrEqual(touchMin - 0.5);
    expect(close.width).toBeGreaterThanOrEqual(touchMin - 0.5);
    await sheet.getByRole("button", { name: "닫기" }).click();
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("웨이브 9 D3 · D4 · 07.1-02 U-5 — 시트 높이는 내용 따라 최대 --sheet-max-h이고 시트와 증빙 올리기에 kbd를 그리지 않는다", async ({ browser, baseURL }) => {
    const fx = await setupExpenseE2E();
    const page = await loginPage(browser, baseURL, fx.pm, PHONE);
    await page.goto("/expenses/new");
    const trigger = page.getByRole("button", { name: "지급처 고르기" });
    await waitForHydration(trigger);
    await expect(page.getByRole("button", { name: /^증빙 올리기/ }).locator("kbd:visible")).toHaveCount(0);
    await trigger.click();
    const sheet = page.getByRole("dialog", { name: "지급처 고르기" });
    await expect(sheet.getByRole("option").first()).toBeVisible();
    await expect(sheet.locator("kbd:visible")).toHaveCount(0);
    // 07.1-02 PX2(U-5): 높이는 고정이 아니라 내용 따라 — 후보가 많으면 --sheet-max-h까지, 결과가 줄면 낮아진다(검색 칸이 내려오는 것은 허용). 계약은 최대 높이 이하 · 아래에 붙음 · 가로 넘침 0이다.
    const sheetMax = await tokenPx(page, "--sheet-max-h");
    const full = (await visibleBox(sheet)).height;
    expect(full).toBeLessThanOrEqual(sheetMax + 1);
    await sheet.getByRole("textbox", { name: "지급처 이름 검색" }).fill("없는거래처-zzzz");
    await expect(sheet.getByText("조건에 맞는 지급처가 없습니다 ·")).toBeVisible();
    const empty = await measureLocator(sheet, (element) => {
      const box = element.getBoundingClientRect();
      return { height: box.height, bottom: box.bottom, innerHeight: window.innerHeight, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth };
    });
    expect(empty.height).toBeLessThanOrEqual(full + 1);
    expect(empty.height).toBeLessThan(sheetMax);
    expect(empty.bottom).toBeCloseTo(empty.innerHeight, 0);
    expect(empty.scrollWidth).toBeLessThanOrEqual(empty.innerWidth);
  });
});
