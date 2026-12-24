import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { createFixtureUser } from "./fixtures";
import { SYSADMIN_ROLE_ID } from "@/domain/permissions/roles";
import { checkPrinciples } from "./principles-check";
import { isStrict } from "./design-principles";

// 「관리」 한 줄로 접기(2026-09-22, quick/260922-i3k, 사용자 결정 옵션 B) 회귀
// 방지 — PC 사용자 메뉴·「더보기」 시트는 더 이상 관리자 화면 12개의 이름을
// 나열하지 않고 「관리」 한 줄(/admin)만 보여준다. 개별 화면 이름·그룹은
// /admin 인덱스(SYSTEM.md §6-10)가 담당한다. 이 파일은 "클릭만으로 닿는다"를
// 새 두 단계 진입(사용자 메뉴 「관리」 → /admin 인덱스 → 개별 화면)으로 직접
// 증명한다. 시스템 관리자는 seed에서 MENUS × PERMISSION_ACTIONS 전부를
// 받으므로(domain/seed/index.ts — 화면 항목 제외(view·write만)) admin.* 12개가 전부 /admin 인덱스에 보여야
// 한다.
async function loginAsSysadmin(page: Page): Promise<void> {
  const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
  await page.goto("/login");
  await page.getByLabel("이메일").fill(admin.email);
  await page.getByLabel("비밀번호").fill(admin.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

test.describe("PC 레일 「관리」 → /admin 인덱스로 클릭만으로 관리자 화면에 닿는다 (「관리」 한 줄로 접기)", () => {
  test("레일의 「관리」를 눌러 /admin에 닿고, 거기서 「코드표」를 눌러 /admin/code-tables에 닿는다", async ({
    page,
  }) => {
    await loginAsSysadmin(page);

    // 주소를 직접 입력하지 않고 레일 항목을 눌러서만 이동한다(2026-10-26 — 「관리」는 레일 바닥).
    await page.getByRole("banner").getByRole("link", { name: "관리", exact: true }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await page.getByRole("link", { name: "코드표" }).click();

    await expect(page).toHaveURL(/\/admin\/code-tables$/);
    // 404가 아니라 실제 화면임을 확인한다. 등록 폼의 입력칸으로 판정하지
    // 않는다 — §6-1 재구성으로 폼이 ?new=1 뒤로 들어가 기본 진입에는 없다.
    // 화면 제목과 코드표 선택 nav는 기본 진입에 항상 있다.
    await expect(page.getByRole("heading", { name: "코드표" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "코드표 선택" })).toBeVisible();
  });

  test("PC 레일에는 「관리」 한 줄만 보이고, 관리자 화면 개별 라벨 12개는 레일·사용자 메뉴 안에 하나도 없다", async ({
    page,
  }) => {
    await loginAsSysadmin(page);

    await page.getByRole("button", { name: "E2E Admin" }).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();

    const banner = page.getByRole("banner");
    await expect(banner.getByRole("link", { name: "관리", exact: true })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "관리", exact: true })).toHaveCount(0);

    const individualLabels = [
      "시스템 상태",
      "코드표",
      "화면 항목",
      "사람",
      "거래처",
      "법인카드 마스터",
      "권한표",
      "정보 노출표",
      "시스템 설정",
      "알림 규칙",
      "행동 로그",
      "보관함",
      "공휴일",
    ];
    for (const label of individualLabels) {
      await expect(menu.getByRole("menuitem", { name: label, exact: true })).toHaveCount(0);
      await expect(banner.getByRole("link", { name: label, exact: true })).toHaveCount(0);
    }

    // admin.settings는 사용자 자신의 「설정」(/settings)과 구분되는 라벨이라
    // 이 메뉴에는 애초에 보이지 않는다.
    await expect(menu.getByRole("menuitem", { name: "설정", exact: true })).toHaveCount(0);
  });

  test("/admin 인덱스에 그룹 머리글 셋(마스터·설정·권한·운영 기록)과 항목 링크 13개가 전부 보인다", async ({
    page,
  }) => {
    await loginAsSysadmin(page);
    await page.goto("/admin");

    await expect(page.getByRole("heading", { name: "관리", exact: true })).toBeVisible();

    for (const groupLabel of ["마스터", "설정·권한", "운영 기록"]) {
      await expect(page.getByRole("heading", { name: groupLabel })).toBeVisible();
    }

    const itemLabels = [
      "사람",
      "거래처",
      "법인카드 마스터",
      "코드표",
      "화면 항목",
      "공휴일",
      "권한표",
      "정보 노출표",
      "시스템 설정",
      "알림 규칙",
      "시스템 상태",
      "행동 로그",
      "보관함",
    ];
    for (const label of itemLabels) {
      await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
  });

  // WR-04·WR-05 회귀 방지 — 지금까지 위 세 테스트는 전부 sysadmin(권한표 전 항목
  // 허용)이라 MENUS × can() 필터·groups.length === 0 → notFound()는 한 번도
  // 실행되지 않았다(role-menu.test.ts의 adminIndexGroups 단위 테스트는 이 화면
  // 자체를 렌더하지 않는다). 관리자 메뉴가 0개인 계급(기획 PM, seed에서 admin.*
  // view 권한을 전혀 받지 않는다)으로 실제 화면을 눌러 확인한다.
  test("관리자 메뉴가 0개인 계급(기획 PM)은 레일에 「관리」가 없고 /admin은 404다", async ({
    page,
  }) => {
    const employee = await createFixtureUser({ roleId: "role-pm" });

    await page.goto("/login");
    await page.getByLabel("이메일").fill(employee.email);
    await page.getByLabel("비밀번호").fill(employee.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.getByRole("button", { name: "E2E Employee" }).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "관리", exact: true })).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("link", { name: "관리", exact: true })).toHaveCount(0);

    const response = await page.goto("/admin");
    expect(response?.status()).toBe(404);
  });
});

// 증빙 등록 권한(evidence.intake 쓰기)이 레일 1차 메뉴 「증빙」을 가른다 — 시스템 관리자는 시드에서 받고 기획 PM은 못 받는다.
test.describe("레일 「증빙」은 증빙 등록 권한자에게만 한 줄 보인다", () => {
  test("증빙 등록 권한자(시스템 관리자)는 1280에서 「증빙」 링크 하나를 본다", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAsSysadmin(page);

    await expect(page.getByRole("banner").getByRole("link", { name: "증빙", exact: true })).toHaveCount(1);
  });

  test("증빙 등록 권한이 없는 계급(기획 PM)은 1280에서 「증빙」 링크가 없다", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const employee = await createFixtureUser({ roleId: "role-pm" });
    await page.goto("/login");
    await page.getByLabel("이메일").fill(employee.email);
    await page.getByLabel("비밀번호").fill(employee.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await expect(page.getByRole("banner").getByRole("link", { name: "증빙", exact: true })).toHaveCount(0);
  });
});

test("관리 아래 화면에서는 레일 「관리」 하나만 현재 위치다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await loginAsSysadmin(page);
  await page.goto("/admin/permissions");

  const current = page.getByRole("banner").locator('[aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expect(current).toHaveText("관리");
});

// 04.6-21 — 관리 인덱스·권한표·노출표가 목록 틀(`ListScreen`)이고 목록 부제 설명문이 없다.
test("관리 인덱스·권한표·노출표는 틀 제목 하나이고 부제 설명문이 없다", async ({ page }) => {
  await loginAsSysadmin(page);
  const screens = [
    { path: "/admin", title: "관리", subtitle: null },
    { path: "/admin/permissions", title: "권한표", subtitle: "계급 × 메뉴 × 동작" },
    { path: "/admin/visibility", title: "정보 노출표", subtitle: "계급 × 정보 항목" },
  ];
  for (const screen of screens) {
    await page.goto(screen.path);
    await expect(page.locator('[data-ui="screen-title"]'), screen.path).toHaveText(screen.title);
    if (screen.subtitle) await expect(page.getByText(screen.subtitle, { exact: true }), screen.path).toHaveCount(0);
  }
});

// 사용자 카드 답 2026-10-03 20:15 KST: 옅은 면, 선 없음(04.6-21): 관리 인덱스 그룹 머리는 §7-3 그룹 줄과 같다 — 옅은 면(--surface-group), 아래 선 없음, 글자 --text-group.
test("관리 인덱스 그룹 머리는 옅은 면 · 아래 선 없음이고 항목 링크와 같은 왼쪽 안쪽 여백이다", async ({ page }) => {
  await loginAsSysadmin(page);
  await page.goto("/admin");
  const tokens = await page.evaluate(() => {
    const resolve = (property: string, value: string) => {
      const probe = document.createElement("span");
      probe.style.setProperty(property, value);
      document.body.append(probe);
      const computed = getComputedStyle(probe).getPropertyValue(property);
      probe.remove();
      return computed;
    };
    return {
      surface: resolve("background-color", "var(--surface-group)"),
      text: resolve("color", "var(--text-group)"),
      pad: resolve("padding-left", "var(--s-4)"),
    };
  });
  const labels = page.locator("main h2");
  await expect(labels).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) {
    const label = labels.nth(i);
    await expect(label).toHaveCSS("background-color", tokens.surface);
    await expect(label).toHaveCSS("color", tokens.text);
    await expect(label).toHaveCSS("border-bottom-width", "0px");
    await expect(label).toHaveCSS("padding-left", tokens.pad);
  }
  await expect(page.getByRole("link", { name: "사람", exact: true })).toHaveCSS("padding-left", tokens.pad);
});

// R11 · 공통 §10 — 옮긴 화면의 원칙 막는 모드(관리 세 화면 + 로그아웃 컨텍스트의 로그인). 경고는 화면을 고쳐 없앤다.
test("화면 사용성 원칙(막는 모드) — 관리 인덱스·권한표·노출표·로그인", async ({ page, browser }) => {
  await loginAsSysadmin(page);
  await checkPrinciples(page, ["/admin", "/admin/permissions", "/admin/visibility"], {
    strict: isStrict(process.env.DESIGN_PRINCIPLES_STRICT),
  });

  const loggedOut = await browser.newContext();
  try {
    await checkPrinciples(await loggedOut.newPage(), ["/login"], {
      strict: isStrict(process.env.DESIGN_PRINCIPLES_STRICT),
    });
  } finally {
    await loggedOut.close();
  }
});
