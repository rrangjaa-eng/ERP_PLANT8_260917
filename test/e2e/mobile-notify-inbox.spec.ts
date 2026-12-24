import { randomUUID } from "node:crypto";
import { test, expect } from "@/test/e2e/helpers/test";
import { measureAll, measureLocator, measurePage, visibleBox } from "./helpers/measure";
import { createAccount } from "@/domain/auth/accounts";
import { DEFAULT_ROLE_ID } from "@/domain/permissions/roles";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { runTick, type TickResult } from "@/domain/notify/tick";
import { createTestConditionKind, testCandidate, type TestConditionKind } from "@/test/support/notify-tick";
import { approvalTurnRows, seedInboxRows, setupLinkedInbox } from "./notify-inbox-fixture";

// 04.2-09 Task 2 — 폰 375 「더보기」 시트 계정 그룹 「알림함 N」(S1-b · S1-menu-item).
// 파일명 접두어 mobile-*.spec.ts로 mobile-375 프로젝트에서만 돈다(playwright.config.ts).

async function tickOnce(kind: TestConditionKind): Promise<TickResult> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const result = await runTick({ conditionKinds: [kind], isBusinessDay: () => Promise.resolve(true) });
    if (result.status !== "locked") return result;
  }
  throw new Error("notify tick: advisory lock 재시도 초과(20회)");
}

async function createEmployee(): Promise<{ email: string; password: string; userId: string }> {
  const email = `e2e-mobile-notify-${randomUUID()}@example.test`;
  const { userId, tempPassword } = await createAccount(SYSTEM_VIEWER, {
    email,
    name: "E2E Employee",
    roleId: DEFAULT_ROLE_ID,
  });
  return { email, password: tempPassword, userId };
}

test.describe("폰 「더보기」 시트 계정 그룹 — 「알림함 N」 (04.2-09 Task 2)", () => {
  test("알림 1건 — 계정 그룹이 「알림함 1」·「내 정보」·「연차」·「설정」·「로그아웃」 순서이고 시트에 스크롤·잘림이 없다", async ({
    page,
  }) => {
    const user = await createEmployee();
    const kind = createTestConditionKind([
      testCandidate({ recipientId: user.userId, entityId: randomUUID(), referenceDate: "2026-01-01" }),
    ]);
    await tickOnce(kind);

    await page.goto("/login");
    await page.getByLabel("이메일").fill(user.email);
    await page.getByLabel("비밀번호").fill(user.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.getByRole("button", { name: "더보기" }).click();
    const sheet = page.getByRole("dialog", { name: "더보기" });
    await expect(sheet).toBeVisible();

    const accountItems = sheet.locator('li[role="presentation"] ~ li');
    const texts = await accountItems.allTextContents();
    expect(texts.map((text) => text.trim())).toEqual(["알림함 1", "내 정보", "연차", "설정", "로그아웃"]);

    // 항목(링크·버튼) 높이가 이웃과 같다(추가된 행이 목록 행 규격을 벗어나지 않는다).
    // <li> 자체가 아니라 안의 링크/버튼을 잰다 — 마지막 <li>만 border-bottom이 0이라
    // <li> 높이로 재면 1px 차이가 나 무관한 실패가 된다(MoreSheet.module.css .list li:last-child).
    const rows = sheet.locator('li[role="presentation"] ~ li > a, li[role="presentation"] ~ li > button');
    const heights = await measureAll(rows, (els) => els.map((el) => el.getBoundingClientRect().height));
    expect(heights).toHaveLength(5);
    expect(new Set(heights.map((h) => Math.round(h))).size).toBe(1);

    // 시트에 스크롤·잘림이 없다 — 내부 스크롤 높이가 보이는 높이를 넘지 않는다.
    const sheetOverflow = await measureLocator(sheet, (el) => el.scrollHeight - el.clientHeight);
    expect(sheetOverflow).toBeLessThanOrEqual(1);
  });

  test("0건 — 계정 그룹 첫 항목이 「알림함」(숫자 없음)이고 링크가 동작한다", async ({ page }) => {
    const user = await createEmployee();

    await page.goto("/login");
    await page.getByLabel("이메일").fill(user.email);
    await page.getByLabel("비밀번호").fill(user.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.getByRole("button", { name: "더보기" }).click();
    const sheet = page.getByRole("dialog", { name: "더보기" });
    await expect(sheet).toBeVisible();

    const notificationsLink = sheet.getByRole("link", { name: "알림함", exact: true });
    await expect(notificationsLink).toBeVisible();

    await notificationsLink.click();
    await expect(page).toHaveURL(/\/notifications$/);
  });
});

test.describe("알림함 목록 완성 — 폰 375 (Task 3 · S1-inbox-list/long-text)", () => {
  test("40자 이상 내용이 줄바꿈되고 가로 스크롤이 없다", async ({ page }) => {
    const user = await createEmployee();
    const entityId = `${"긴".repeat(45)}-${randomUUID()}`;
    const kind = createTestConditionKind([
      testCandidate({ recipientId: user.userId, entityId, referenceDate: "2026-01-01" }),
    ]);
    await tickOnce(kind);

    await page.goto("/login");
    await page.getByLabel("이메일").fill(user.email);
    await page.getByLabel("비밀번호").fill(user.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto("/notifications");
    await expect(page.getByText(`테스트 알림 · ${entityId}`)).toBeVisible();

    const overflow = await measurePage(page,
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test.describe("알림함 링크 — 폰 375 (07-19 U10)", () => {
  async function loginPm(page: import("@/test/e2e/helpers/test").Page, person: { email: string; password: string }): Promise<void> {
    await page.goto("/login");
    await page.getByLabel("이메일").fill(person.email);
    await page.getByLabel("비밀번호").fill(person.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);
  }

  function tokenAsColor(page: import("@/test/e2e/helpers/test").Page, name: string): Promise<string> {
    return page.evaluate((token) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${token})`;
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    }, name);
  }

  test("링크 있는 행은 행 전체가 링크 — 높이 44 이상 · 시각 칸을 눌러도 이동 · 색 --text-strong · 밑줄 없음", async ({ page }) => {
    const { fx, expenseId } = await setupLinkedInbox();
    await seedInboxRows(fx.pm.viewer.id, [
      { conditionKind: "expense-result", entity: "expense-result", entityId: `${expenseId}:${randomUUID()}`, message: "폰 링크 문장" },
    ]);
    await loginPm(page, fx.pm);
    await page.goto("/notifications");

    const link = page.getByRole("link", { name: "폰 링크 문장" });
    await expect(link).toBeVisible();
    const box = await visibleBox(link);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(link).toHaveCSS("color", await tokenAsColor(page, "--text-strong"));
    await expect(link).toHaveCSS("text-decoration-line", "none");

    // 행 높이 안 어디든 — 오른쪽 끝 시각 칸을 눌러도 같은 문서로 간다.
    const row = page.locator("table tbody tr").filter({ hasText: "폰 링크 문장" });
    const rowBox = await visibleBox(row);
    await page.mouse.click(rowBox.x + rowBox.width - 12, rowBox.y + rowBox.height / 2);
    await expect(page).toHaveURL(new RegExp(`/expenses/${expenseId}$`));
  });

  test("접힘 줄을 펼치면 행마다 행 전체 링크(44 이상)이고 가로 넘침이 없다", async ({ page }) => {
    const { fx, expenseId } = await setupLinkedInbox();
    await seedInboxRows(fx.pm.viewer.id, approvalTurnRows(expenseId, 6));
    await loginPm(page, fx.pm);
    await page.goto("/notifications");

    await page.getByRole("button", { name: "펼치기" }).click();
    const links = page.locator("table").getByRole("link");
    await expect(links).toHaveCount(6);
    for (const box of await measureAll(links, (els) => els.map((el) => el.getBoundingClientRect().height))) {
      expect(box).toBeGreaterThanOrEqual(44);
    }
    const overflow = await measurePage(page, () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
