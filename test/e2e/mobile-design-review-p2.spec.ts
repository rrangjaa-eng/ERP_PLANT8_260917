import { randomUUID } from "node:crypto";
import { test, expect } from "@/test/e2e/helpers/test";
import { createFixtureUser } from "./fixtures";
import { DEFAULT_ROLE_ID, SYSADMIN_ROLE_ID } from "@/domain/permissions/roles";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { insertVendor, setVendorHidden } from "@/repositories/vendors";
import { createCorpCard } from "@/domain/corp-cards";
import { createOrgUnit, createTeam } from "@/domain/org";
import { seoulToday } from "@/lib/dates";
import { makePerson } from "./leave-org";
import { visibleBox } from "./helpers/measure";

// /design-review 2026-09-24 FINDING-005: 폰에서 EMPTY 「다음 한 수」 링크의 밑줄이
// border-bottom이라 44px 터치 상자 바닥에 붙어 글자에서 12px 떠 있었다. §4-4는
// 3차 버튼 밑줄을 text-underline-offset 2px(--underline-offset)로 정한다.
test.describe("폰 375 EMPTY 첫 행동의 2차 버튼 모양 (§7 빈 화면, 옛 /design-review FINDING-005)", () => {
  test("밑줄 없는 2차 버튼 모양이고 누르는 영역이 44 이상이다", async ({ page }) => {
    // 06-05: /cards는 실제 목록이 됐다 — 카드가 없는 직원의 빈 화면은 버튼이 없으므로(카드 등록은 관리자) 카드 소지 직원의 `이번 달 0건` 빈 화면을 잰다.
    const suffix = randomUUID().slice(0, 8);
    const orgUnit = await createOrgUnit(SYSTEM_VIEWER, { name: `밑줄점검본부-${suffix}` });
    const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: orgUnit.id, name: `밑줄점검팀-${suffix}` });
    const user = await makePerson("밑줄점검", DEFAULT_ROLE_ID, team.id, `${seoulToday().slice(0, 4)}-01-01`);
    await createCorpCard(SYSTEM_VIEWER, { issuer: `밑줄-${suffix}`, numberLast4: "4321", label: `밑줄점검카드-${suffix}`, kind: "personal", holderUserId: user.viewer.id });
    await page.goto("/login");
    await page.getByLabel("이메일").fill(user.email);
    await page.getByLabel("비밀번호").fill(user.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto("/cards");
    const link = page.locator("p").filter({ hasText: /없습니다/ }).getByRole("link");
    await expect(link).toBeVisible();
    // 04.6-05 · SYSTEM §7 「빈 화면」: 첫 행동은 2차 버튼 모양(1px 테두리 --line-w · 밑줄 없음)이다.
    const lineWidth = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--line-w").trim(),
    );
    await expect(link).toHaveCSS("text-decoration-line", "none");
    await expect(link).toHaveCSS("border-bottom-style", "solid");
    await expect(link).toHaveCSS("border-bottom-width", lineWidth);
    // 터치 목표(design-review H-1)는 그대로다.
    const box = await visibleBox(link);
    expect(box.height).toBeGreaterThanOrEqual(44);
  });
});

// 260930-f3l /design-review FINDING-002: 공유 Button .tertiary의 밑줄이 border-bottom이라 폰에서 44 상자 바닥에 붙어
// 글자에서 13.5px 떠 있었다. ListEmpty(FINDING-005)와 같은 글자 밑줄로 고친다(SYSTEM §4-4).
test.describe("폰 375 공유 Button 3차(표 행 「숨기기」)의 밑줄 (§4-4, 260930-f3l FINDING-002)", () => {
  test("밑줄이 글자 밑줄이고 offset이 --underline-offset이며 44×44 상자를 지킨다", async ({ page }) => {
    const vendor = await insertVendor(SYSTEM_VIEWER, {
      name: `밑줄점검거래처-${randomUUID().slice(0, 8)}`,
      normalizedName: `밑줄점검-${randomUUID()}`,
    });
    try {
      const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
      await page.goto("/login");
      await page.getByLabel("이메일").fill(admin.email);
      await page.getByLabel("비밀번호").fill(admin.password);
      await page.getByRole("button", { name: "로그인" }).click();
      await expect(page).toHaveURL(/\/account$/);

      await page.goto("/admin/vendors");
      const hide = page.locator("tr", { hasText: vendor.name }).getByRole("button", { name: "숨기기" });
      await expect(hide).toBeVisible();
      await expect(hide).toHaveCSS("text-decoration-line", "underline");
      await expect(hide).toHaveCSS("text-underline-offset", "2px");
      await expect(hide).toHaveCSS("border-bottom-style", "none");
      const box = await visibleBox(hide);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    } finally {
      await setVendorHidden(SYSTEM_VIEWER, vendor.id, true);
    }
  });
});
