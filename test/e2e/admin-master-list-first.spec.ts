import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { createFixtureUser } from "./fixtures";
import { SYSADMIN_ROLE_ID, DEFAULT_ROLE_ID } from "@/domain/permissions/roles";
import { visibleBox } from "./helpers/measure";

// 2026-09-21 스테이징 QA: "한 화면에 왜 이렇게 값과 입력하는 페이지가 길어" —
// 거래처·코드표·사람·법인카드 관리 화면이 항상 열려 있는 등록 폼을 목록
// 위에 두어, 일반 모니터에서도 목록(§6-1 원장)이 첫 화면 아래로 밀렸다.
//
// 이 스펙은 그 회귀를 세 가지로 고정한다.
// 1) 기본 진입(쿼리 없음)에는 등록 폼이 없고, 목록 머리글의 행동 링크가
//    뷰포트 안(스크롤 없이)에 있다 — "목록이 화면"이다.
// 2) 그 행동 링크를 누르면(한 클릭) 등록 폼이 열린다.
// 3) 그 상태에서 제출은 그대로 동작한다(회귀 없음).
//
// 04.6-16: 한 건 폼은 옆 패널이다 — 링크는 링크 역할 그대로 스크롤 없이 닿고, 누르면 `dialog:modal`(PC 오른쪽 480 · 폰 아래 시트)이 열린다.
// 폼 위치 단언은 패널 안으로 옮겼다. 같은 웨이브 ④의 다른 플랜(14 사람·조직·계급 · 15 법인카드·코드표)이 옮기는 화면은 그 화면이 합본에 들어온 뒤에만
// 뜻이 있어 `@wave-merge` 태그를 단다(이 플랜의 작업 트리에서는 아직 옛 폼 화면).

async function loginAs(page: Page, roleId: string): Promise<void> {
  const user = await createFixtureUser({ roleId });
  await page.goto("/login");
  await page.getByLabel("이메일").fill(user.email);
  await page.getByLabel("비밀번호").fill(user.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

// 행동 링크가 뷰포트 안(스크롤 없이)에 있다는 것을 "폼이 그 위를 채우지
// 않는다"의 증거로 쓴다 — 예전 결함(6필드 거래처 폼)에서는 이 자리 자체가
// 뷰포트 밖으로 밀려났다.
const PANEL = "dialog:modal";

async function expectReachableWithoutScrolling(page: Page, linkName: string): Promise<void> {
  const link = page.getByRole("link", { name: linkName });
  await expect(link).toBeVisible();
  const box = await visibleBox(link);
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  expect(box.y).toBeLessThan(viewport!.height);
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(scrollY).toBe(0);
}

test.describe("거래처 화면 — 목록이 첫 화면, 등록은 행동 (§6-1)", () => {
  test("기본 진입에 폼이 없고, 「거래처 등록」이 스크롤 없이 닿으며, 누르면 폼이 열리고 제출된다", async ({
    page,
  }) => {
    await loginAs(page, SYSADMIN_ROLE_ID);
    const response = await page.goto("/admin/vendors");
    expect(response?.status()).toBe(200);

    // 1) 기본 진입 — 폼 없음, 등록 행동은 스크롤 없이.
    await expect(page.getByLabel("이름")).toHaveCount(0);
    await expectReachableWithoutScrolling(page, "거래처 등록");

    // 2) 누르면 열린다.
    await page.getByRole("link", { name: "거래처 등록" }).click();
    await expect(page).toHaveURL(/[?&]new=1/);
    await expect(page.locator(PANEL)).toBeVisible();
    await expect(page.locator(PANEL).getByLabel("이름")).toBeVisible();

    // 3) 제출은 그대로 동작한다.
    const vendorName = `E2E목록우선-${Date.now()}`;
    await page.locator(PANEL).getByLabel("이름").fill(vendorName);
    await page.locator(PANEL).getByRole("button", { name: "거래처 등록" }).click();
    await expect(page.getByText(vendorName)).toBeVisible();
  });
});

test.describe("코드표 화면 — 목록이 첫 화면, 등록은 행동 (§6-1)", () => {
  test("기본 진입에 폼이 없고, 「코드 추가」가 스크롤 없이 닿으며, 누르면 폼이 열리고 제출된다", { tag: "@wave-merge" }, async ({ page }) => {
    await loginAs(page, SYSADMIN_ROLE_ID);
    const response = await page.goto("/admin/code-tables");
    expect(response?.status()).toBe(200);

    await expect(page.getByLabel("값")).toHaveCount(0);
    await expectReachableWithoutScrolling(page, "코드 추가");

    await page.getByRole("link", { name: "코드 추가" }).click();
    await expect(page).toHaveURL(/[?&]new=1/);
    await expect(page.locator(PANEL)).toBeVisible();
    await expect(page.locator(PANEL).getByLabel("값")).toBeVisible();

    const value = `e2e-목록우선-${Date.now()}`;
    await page.getByLabel("값").fill(value);
    await page.locator("#code-item-form").getByLabel("이름").fill("목록 우선 E2E");
    await page.getByRole("button", { name: "코드 추가" }).click();
    await expect(page.getByText(value)).toBeVisible();
  });
});

test.describe("사람 화면 — 목록이 첫 화면, 등록은 행동 (§6-1)", () => {
  test("기본 진입에 폼이 없고, 「사람 등록」이 스크롤 없이 닿으며, 누르면 폼이 열리고 제출된다", { tag: "@wave-merge" }, async ({ page }) => {
    await loginAs(page, SYSADMIN_ROLE_ID);
    const response = await page.goto("/admin/people");
    expect(response?.status()).toBe(200);

    await expect(page.getByLabel("이름")).toHaveCount(0);
    await expectReachableWithoutScrolling(page, "사람 등록");

    await page.getByRole("link", { name: "사람 등록" }).click();
    await expect(page).toHaveURL(/[?&]new=1/);
    // CI 공유 DB에 시험용 사람이 1,000명 넘게 쌓이면 /admin/people 목록이 다 그려진 뒤에야 패널이 열린다(4.5~5.7초) — 기본 5초 대신 15초를 기다린다.
    await expect(page.locator(PANEL)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(PANEL).getByLabel("이름")).toBeVisible();

    // 이메일 로컬 파트는 ASCII로 둔다 — 한글을 넣으면 등록 자체가 검증에서 막혀
    // 이 테스트가 재려는 「목록 우선 배치」와 무관한 이유로 실패한다.
    const newEmail = `e2e-listfirst-${Date.now()}@example.test`;
    await page.getByLabel("이름").fill("목록우선대상");
    await page.getByLabel("이메일").fill(newEmail);
    await page.getByLabel("계급").selectOption(DEFAULT_ROLE_ID);
    await page.getByLabel("입사일").fill("2026-01-01");
    await page.getByRole("button", { name: "사람 등록" }).click();
    await expect(page.getByText(`초기 비밀번호 — ${newEmail}`)).toBeVisible();
  });
});

test.describe("법인카드 화면 — 목록이 첫 화면, 등록은 행동 (§6-1)", () => {
  test("기본 진입에 폼이 없고, 「법인카드 등록」이 스크롤 없이 닿으며, 누르면 폼이 열리고 제출된다", { tag: "@wave-merge" }, async ({ page }) => {
    await loginAs(page, SYSADMIN_ROLE_ID);
    const response = await page.goto("/admin/corp-cards");
    expect(response?.status()).toBe(200);

    await expect(page.getByLabel("발급사")).toHaveCount(0);
    await expectReachableWithoutScrolling(page, "법인카드 등록");

    await page.getByRole("link", { name: "법인카드 등록" }).click();
    await expect(page).toHaveURL(/[?&]new=1/);
    await expect(page.locator(PANEL)).toBeVisible();
    await expect(page.locator(PANEL).getByLabel("발급사")).toBeVisible();

    const issuer = `E2E목록우선카드사-${Date.now()}`;
    const last4 = String(Math.floor(1000 + Math.random() * 9000));
    await page.getByLabel("발급사").fill(issuer);
    await page.getByLabel("뒤 4자리").fill(last4);
    await page.getByLabel("별칭").fill("목록우선카드");
    // 종류 기본값은 개인 카드 — 로그인한 관리자 자신도 people 목록에 있어
    // 소지자 선택 상자에 옵션이 최소 하나(플레이스홀더 제외) 있다.
    await page.getByLabel("소지자").selectOption({ index: 1 });
    await page.getByRole("button", { name: "법인카드 등록" }).click();
    await expect(page.getByRole("cell", { name: "목록우선카드" }).first()).toBeVisible();
  });
});

// 2026-09-21 관리자 화면 design-review A-H1: 위 네 화면의 §6-1 재구성에서
// 조직·계급 두 화면이 빠져 있었다 — 기본 진입에 `form#org-unit-form`·
// `form#team-form`·`form#role-form`이 상시 렌더되어 목록이 그 아래로 밀렸고,
// 조직 화면은 1차 버튼(「본부 추가」·「팀 추가」)이 한 화면에 둘이었다(§7-1은
// 1개). 같은 토글을 두 화면에도 적용한다.

test.describe("계급 화면 — 목록이 첫 화면, 추가는 행동 (§6-1)", () => {
  test("기본 진입에 폼이 없고, 「계급 추가」가 스크롤 없이 닿으며, 누르면 폼이 열리고 제출된다", { tag: "@wave-merge" }, async ({ page }) => {
    await loginAs(page, SYSADMIN_ROLE_ID);
    const response = await page.goto("/admin/people/roles");
    expect(response?.status()).toBe(200);

    await expect(page.locator("#role-form")).toHaveCount(0);
    await expectReachableWithoutScrolling(page, "계급 추가");

    await page.getByRole("link", { name: "계급 추가" }).click();
    await expect(page).toHaveURL(/[?&]new=1/);
    await expect(page.locator(PANEL)).toBeVisible();
    await expect(page.locator("#role-form")).toBeVisible();

    const roleName = `E2E목록우선계급-${Date.now()}`;
    await page.locator("#role-form").getByLabel("이름", { exact: true }).fill(roleName);
    await page.getByRole("button", { name: "계급 추가" }).click();
    await expect(page.getByLabel(`${roleName} 이름`)).toBeVisible();
  });
});

// DR3 B(04.6-14가 화면을 옮긴다) — 조직 화면의 1차는 「본부 추가」 하나이고, 「팀 추가」는 보관되지 않은 본부 행마다 있는 행동 링크다
// (누르면 그 본부가 미리 골라진 팀 패널 — `?new=team&orgUnitId=<본부 id>`). 화면이 합본에 들어온 뒤에만 뜻이 있어 `@wave-merge`.
test.describe("조직 화면 — 목록이 첫 화면, 추가는 행동 (§6-1 · §7-1 · DR3 B)", () => {
  test("기본 진입에 폼이 0개이고 1차 버튼은 「본부 추가」 하나이며, 「팀 추가」는 본부 행마다 있다", { tag: "@wave-merge" }, async ({ page }) => {
    await loginAs(page, SYSADMIN_ROLE_ID);
    const response = await page.goto("/admin/people/org");
    expect(response?.status()).toBe(200);

    await expect(page.locator("#org-unit-form")).toHaveCount(0);
    await expect(page.locator("#team-form")).toHaveCount(0);
    await expect(page.locator("form")).toHaveCount(0);
    await expect(page.locator('[data-ui="primary-button"]')).toHaveCount(1);
    await expect(page.locator('[data-ui="primary-button"]')).toHaveText("본부 추가");
    await expectReachableWithoutScrolling(page, "본부 추가");
    expect(await page.getByRole("link", { name: "팀 추가" }).count()).toBeGreaterThan(0);
  });

  test("「본부 추가」를 누르면 본부 패널만 열리고(1차 버튼 1개) 제출된다", { tag: "@wave-merge" }, async ({ page }) => {
    await loginAs(page, SYSADMIN_ROLE_ID);
    await page.goto("/admin/people/org");

    await page.getByRole("link", { name: "본부 추가" }).click();
    await expect(page).toHaveURL(/[?&]new=org/);
    await expect(page.locator(PANEL)).toBeVisible();
    await expect(page.locator("#org-unit-form")).toBeVisible();
    await expect(page.locator("#team-form")).toHaveCount(0);
    await expect(page.locator(PANEL).locator("button[type=submit]")).toHaveCount(1);

    const orgUnitName = `E2E목록우선본부-${Date.now()}`;
    await page.locator("#org-unit-form").getByLabel("이름", { exact: true }).fill(orgUnitName);
    await page.locator("#org-unit-form button[type=submit]").click();
    await expect(page.getByLabel(`${orgUnitName} 이름`)).toBeVisible();
  });

  test("본부 행의 「팀 추가」를 누르면 그 본부가 미리 골라진 팀 패널만 열리고 제출된다(DR3 B)", { tag: "@wave-merge" }, async ({ page }) => {
    await loginAs(page, SYSADMIN_ROLE_ID);
    await page.goto("/admin/people/org");

    const firstTeamLink = page.getByRole("link", { name: "팀 추가" }).first();
    const href = await firstTeamLink.getAttribute("href");
    const orgUnitId = new URL(href ?? "", "http://localhost").searchParams.get("orgUnitId");
    expect(orgUnitId, "「팀 추가」 링크가 본부 id를 싣는다").toBeTruthy();

    await firstTeamLink.click();
    await expect(page).toHaveURL(/[?&]new=team/);
    await expect(page.locator(PANEL)).toBeVisible();
    await expect(page.locator("#team-form")).toBeVisible();
    await expect(page.locator("#org-unit-form")).toHaveCount(0);
    await expect(page.locator(PANEL).locator("button[type=submit]")).toHaveCount(1);
    await expect(page.locator("#team-form select[name=orgUnitId]")).toHaveValue(orgUnitId ?? "");

    const teamName = `E2E목록우선팀-${Date.now()}`;
    await page.locator("#team-form").getByLabel("이름", { exact: true }).fill(teamName);
    await page.locator("#team-form button[type=submit]").click();
    await expect(page.getByLabel(`${teamName} 이름`)).toBeVisible();
  });
});
