import { randomBytes, randomUUID } from "node:crypto";
import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { archiveE2EFieldDefinitions, createFixtureUser } from "./fixtures";
import { DEFAULT_ROLE_ID, SYSADMIN_ROLE_ID } from "@/domain/permissions/roles";
import { nextSortOrder } from "@/domain/custom-fields/targets";
import { insertVisibilityIfAbsent, upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertFieldDefinition, listFieldDefinitions } from "@/repositories/field-definitions";
import { insertRole, listRoles, setRoleArchived } from "@/repositories/roles";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { archive } from "@/domain/archive";
import { insertVendor, setVendorHidden } from "@/repositories/vendors";
import { checkPrinciples } from "./principles-check";
import { isStrict } from "./design-principles";

// 04.5-01 트레이서 + 04.5-08: 관리 화면에서 추가한 거래처 칸이 거래처 폼에 한글 이름으로 보이고,
// 목록 표 · 등록 폼의 모든 상태(빈 상태 기본값 · 칸 오류 · 이름 예약 · 이유 자리 · 잠금 · 결과 줄)가 UI-SPEC 문구 그대로 보인다.
// 시스템 관리자의 admin.field-definitions view·write는 시드(globalSetup)가 준다(04.5-09) — 권한 행을 따로 넣지 않는다.
const MENU = "admin.field-definitions";
// 이 스펙이 만든 칸은 afterAll이 보관한다 — 다른 스펙은 자기 접두를 쓴다. 「이름」이라는 글자를 넣지 않는다
// (vendors.spec.ts의 getByLabel("이름")이 부분 일치로 센다). 이름 상한 20자 안이다.
const PREFIX = "E2E칸";

type Account = { email: string; password: string };
let admin: Account;
let pm: Account;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
  pm = await createFixtureUser({ roleId: DEFAULT_ROLE_ID });
});

test.afterAll(async () => {
  await archiveE2EFieldDefinitions(PREFIX);
});

async function login(page: Page, account: Account): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("이메일").fill(account.email);
  await page.getByLabel("비밀번호").fill(account.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

const uniqueLabel = () => `${PREFIX}${randomBytes(3).toString("hex")}`;

// 04.5-03: 노출 행이 없는 거래처 칸은 누구에게도 보이지 않는다(기본 숨김) — 직접 넣은 칸에는 화면 생성(01)과 같이
// 전 계급(보관 포함) 보임 행을 명시로 더한다.
async function grantAllRoles(key: string): Promise<void> {
  for (const role of await listRoles(SYSTEM_VIEWER, { includeArchived: true })) {
    await insertVisibilityIfAbsent(SYSTEM_VIEWER, { roleId: role.id, infoItem: `cf.vendor.${key}`, visible: true });
  }
}

async function seedField(label: string, sortOrder = 1): Promise<string> {
  const key = `cf_${randomBytes(4).toString("hex")}`;
  await insertFieldDefinition(SYSTEM_VIEWER, {
    id: `fd-${randomUUID()}`,
    entity: "vendor",
    key,
    label,
    type: "text",
    sortOrder,
  });
  await grantAllRoles(key);
  return key;
}

async function seedSelectField(label: string, options: string[]): Promise<string> {
  const id = `fd-${randomUUID()}`;
  const key = `cf_${randomBytes(4).toString("hex")}`;
  await insertFieldDefinition(SYSTEM_VIEWER, {
    id,
    entity: "vendor",
    key,
    label,
    type: "select",
    options,
    sortOrder: 1,
  });
  await grantAllRoles(key);
  return id;
}

async function expectedDefaultSortOrder(): Promise<number> {
  const defs = await listFieldDefinitions(SYSTEM_VIEWER, "vendor");
  return nextSortOrder(defs.filter((def) => def.archivedAt === null).map((def) => def.sortOrder));
}

// 임시 계급 — 기획 PM의 칸을 켜면 같은 순간 다른 워커의 권한 스펙이 깨진다(vendors.spec.ts 선례).
async function createTempRoleUser(
  cells: Array<{ menu: string; action: "view" | "write"; allowed: boolean }>,
): Promise<{ account: Account; roleId: string }> {
  const roleId = `role-e2e-fd-${randomUUID()}`;
  await insertRole(SYSTEM_VIEWER, { id: roleId, name: `E2E 임시 계급 ${roleId.slice(-12)}`, sortOrder: 99 });
  for (const cell of cells) {
    await upsertPermission(SYSTEM_VIEWER, { roleId, ...cell });
  }
  return { account: await createFixtureUser({ roleId }), roleId };
}

test("화면 항목을 추가하면 거래처 폼에 그 한글 이름으로 보이고 키는 보이지 않는다", async ({ page }) => {
  await login(page, admin);
  const label = uniqueLabel();

  // 04.5-09: 여정은 「관리」 인덱스에서 시작한다 — 마스터 그룹 「화면 항목」 → 「화면 항목 추가」.
  await page.goto("/admin");
  await page.getByRole("link", { name: "화면 항목", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/field-definitions$/);
  await page.getByRole("link", { name: "화면 항목 추가", exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/field-definitions\?new=1$/);
  await page.getByLabel("이름", { exact: true }).fill(label);
  await page.getByLabel("타입", { exact: true }).selectOption({ label: "텍스트" });
  await page.getByLabel("정렬 순서", { exact: true }).fill("1");
  await page.getByRole("button", { name: "화면 항목 추가" }).click();
  await expect(page.getByRole("status").filter({ hasText: `화면 항목 추가 · ${label} 추가됨` })).toBeVisible();

  await page.goto("/admin/vendors?new=1");
  await expect(page.getByLabel(label, { exact: true })).toBeVisible();
  await expect(page.locator("#main-content")).not.toContainText(/cf_[0-9a-f]{8}/);
});

test("목록 표: 이름 행 머리글 · 타입 · 필수 · 정렬 · 선택지 · 상태 열이 있고 키는 보이지 않으며 긴 이름은 anywhere로 줄바꿈된다", async ({ page }) => {
  await login(page, admin);
  const longLabel = `${PREFIX}${randomBytes(8).toString("hex")}`;
  expect(longLabel).toHaveLength(20);
  const key = await seedField(longLabel, 7);

  await page.goto("/admin/field-definitions");

  const table = page.getByRole("table", { name: "화면 항목" });
  await expect(table).toBeVisible();
  await expect(table.locator("caption")).toHaveClass(/sr-only/);
  const headers = await table.locator("thead th").allTextContents();
  expect(headers).toEqual(["이름", "타입", "필수", "정렬", "선택지", "상태", "동작"]);

  const rowHeader = table.locator('tbody th[scope="row"]', { hasText: longLabel });
  await expect(rowHeader).toBeVisible();
  const row = table.locator("tbody tr", { has: page.locator('th[scope="row"]', { hasText: longLabel }) });
  await expect(row.locator("td").nth(0)).toHaveText("텍스트");
  await expect(row.locator("td").nth(1)).toHaveText("—");
  await expect(row.locator("td").nth(2)).toHaveText("7");
  await expect(row.locator("td").nth(3)).toHaveText("—");
  await expect(row.locator("td").nth(4)).toHaveText("—");

  expect(await rowHeader.evaluate((el) => getComputedStyle(el).overflowWrap)).toBe("anywhere");
  await expect(page.locator("#main-content")).not.toContainText(key);
  await expect(page.locator("#main-content")).not.toContainText(/cf_[0-9a-f]{8}/);
});

test("등록 폼은 빈 상태 없이 열린다 — 타입 텍스트 · 정렬 순서 활성 최대값 + 1", async ({ page }) => {
  await login(page, admin);
  await seedField(uniqueLabel(), 5);
  const expected = await expectedDefaultSortOrder();

  await page.goto("/admin/field-definitions?new=1");

  await expect(page.getByLabel("타입", { exact: true })).toHaveValue("text");
  await expect(page.getByLabel("정렬 순서", { exact: true })).toHaveValue(String(expected));
  await expect(page.getByLabel("이름", { exact: true })).toBeFocused();
  await expect(page.getByLabel("이름", { exact: true })).toHaveAttribute("maxlength", "20");
});

test("칸 오류는 해당 칸 아래에 보이고 입력값은 그대로 남는다", async ({ page }) => {
  await login(page, admin);
  const existing = uniqueLabel();
  await seedField(existing, 2);

  await page.goto("/admin/field-definitions?new=1");
  const name = page.getByLabel("이름", { exact: true });
  const sort = page.getByLabel("정렬 순서", { exact: true });
  const submit = page.getByRole("button", { name: "화면 항목 추가" });

  await name.fill("   ");
  await sort.fill("1000");
  await submit.click();
  await expect(page.getByText("이름 비어 있음 · 화면 항목 이름 적기")).toBeVisible();
  await expect(page.getByText("0~999 사이 정수 아님 · 숫자 고치기")).toBeVisible();
  await expect(sort).toHaveValue("1000");
  await expect(name).toHaveAttribute("aria-invalid", "true");

  await sort.fill("");
  await submit.click();
  await expect(page.getByText("0~999 사이 정수 아님 · 숫자 고치기")).toBeVisible();

  await name.fill(existing);
  await sort.fill("3");
  await submit.click();
  await expect(page.getByText("같은 이름의 화면 항목 있음 · 이름 바꾸기")).toBeVisible();
  await expect(name).toHaveValue(existing);
  await expect(sort).toHaveValue("3");
});

test("보관된 칸과 같은 이름이면 시스템 관리자에게 「보관함에서 복원」 링크가 보인다", async ({ page }) => {
  await login(page, admin);
  const archivedLabel = uniqueLabel();
  await seedField(archivedLabel, 4);
  await archiveE2EFieldDefinitions(archivedLabel);

  await page.goto("/admin/field-definitions?new=1");
  await page.getByLabel("이름", { exact: true }).fill(archivedLabel);
  await page.getByRole("button", { name: "화면 항목 추가" }).click();

  const error = page.locator("#fd-name-error");
  await expect(error).toContainText("보관함에 같은 이름의 화면 항목 있음 ·");
  await expect(error.getByRole("link", { name: "보관함에서 복원" })).toHaveAttribute("href", "/admin/archive");
  await expect(page.getByLabel("이름", { exact: true })).toHaveAttribute("aria-describedby", "fd-name-error");
});

test("보관함 보기 권한이 없는 쓰기 계급에게는 같은 이름 오류가 「이름 바꾸기」 평문이고 복원 링크가 없다", async ({ page }) => {
  const archivedLabel = uniqueLabel();
  await seedField(archivedLabel, 4);
  await archiveE2EFieldDefinitions(archivedLabel);
  // admin.archive는 write만 주고 view는 주지 않는다 — /admin/archive가 notFound()라 링크가 막다른 길이 된다.
  const { account, roleId } = await createTempRoleUser([
    { menu: MENU, action: "view", allowed: true },
    { menu: MENU, action: "write", allowed: true },
    { menu: "admin.archive", action: "write", allowed: true },
  ]);
  try {
    await login(page, account);
    await page.goto("/admin/field-definitions?new=1");
    await page.getByLabel("이름", { exact: true }).fill(archivedLabel);
    await page.getByRole("button", { name: "화면 항목 추가" }).click();

    await expect(page.getByText("보관함에 같은 이름의 화면 항목 있음 · 이름 바꾸기")).toBeVisible();
    await expect(page.getByRole("link", { name: "보관함에서 복원" })).toHaveCount(0);
  } finally {
    await setRoleArchived(SYSTEM_VIEWER, roleId, true);
  }
});

test("제출 중 쓰기 권한이 회수되면 권한 없음 이유와 「새로 불러오기」가 보이고 1차가 비활성이며 다시 시도 글자가 없다", async ({ page }) => {
  const { account, roleId } = await createTempRoleUser([
    { menu: MENU, action: "view", allowed: true },
    { menu: MENU, action: "write", allowed: true },
  ]);
  try {
    await login(page, account);
    await page.goto("/admin/field-definitions?new=1");
    await page.getByLabel("이름", { exact: true }).fill(uniqueLabel());

    await upsertPermission(SYSTEM_VIEWER, { roleId, menu: MENU, action: "write", allowed: false });
    const submit = page.getByRole("button", { name: "화면 항목 추가" });
    await submit.click();

    const form = page.locator("#field-definition-form");
    await expect(form.getByText("추가할 수 없음 — 권한 없음 ·", { exact: false })).toHaveCount(1);
    await expect(form.getByText("추가할 수 없음")).toHaveCount(1);
    await expect(form.getByRole("button", { name: "새로 불러오기" })).toHaveCount(1);
    await expect(submit).toBeDisabled();
    await expect(form.getByText("다시 시도")).toHaveCount(0);

    await form.getByRole("button", { name: "새로 불러오기" }).click();
    // 쓰기 권한이 없어 폼이 없는 목록이다 — 404가 아니다.
    await expect(page.getByLabel("이름", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "화면 항목" })).toBeVisible();
  } finally {
    await setRoleArchived(SYSTEM_VIEWER, roleId, true);
  }
});

test("제출 중에는 1차가 진행 중이고 입력 전체와 취소가 잠긴다", async ({ page }) => {
  await login(page, admin);
  await page.goto("/admin/field-definitions?new=1");
  await page.getByLabel("이름", { exact: true }).fill(uniqueLabel());
  // 서버 액션 POST를 늦춰 제출 중 상태를 관찰한다.
  await page.route("**/admin/field-definitions*", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  const submit = page.getByRole("button", { name: "화면 항목 추가" });
  await submit.click();

  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator("#field-definition-form fieldset")).toHaveAttribute("disabled", "");
  await expect(page.getByLabel("이름", { exact: true })).toBeDisabled();
  // 04.6-23: 취소는 패널 행동 줄의 2차 버튼이고 제출 중에는 aria-disabled(닫기도 무시 — D7)다.
  await expect(page.getByRole("button", { name: /^취소/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("status").filter({ hasText: "추가됨" })).toBeVisible();
});

test("등록 성공(UQ-8 B) — 패널이 열린 채 칸이 비고 첫 칸에 포커스가 가며 결과 한 줄과 다음 정렬 기본값이 남는다", async ({ page }) => {
  await login(page, admin);
  const label = uniqueLabel();

  await page.goto("/admin/field-definitions?new=1");
  await page.getByLabel("이름", { exact: true }).fill(label);
  await page.getByLabel("타입", { exact: true }).selectOption({ label: "숫자" });
  await page.getByRole("button", { name: "화면 항목 추가" }).click();

  const result = page.getByRole("status").filter({ hasText: `화면 항목 추가 · ${label} 추가됨` });
  await expect(result).toBeVisible();
  const panel = page.getByRole("dialog", { name: "화면 항목 추가" });
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/field-definitions\?new=1$/);
  // 칸을 비우고 첫 칸에 포커스 — 타입은 처음 상태(텍스트), 정렬 순서는 방금 쓴 값 다음.
  await expect(page.getByLabel("이름", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("이름", { exact: true })).toBeFocused();
  await expect(page.getByLabel("타입", { exact: true })).toHaveValue("text");
  await expect(page.getByLabel("정렬 순서", { exact: true })).toHaveValue(String(await expectedDefaultSortOrder()));
  await expect(page.getByRole("link", { name: "정보 노출표 보기" })).toHaveAttribute("href", "/admin/visibility");
  // 「하나 더 추가」 · 「닫기」 단계는 없다 — 패널이 그대로 이어서 입력하는 자리다.
  await expect(page.getByRole("button", { name: "하나 더 추가" })).toHaveCount(0);
  // 아래 목록은 서버 재검증으로 새 행을 보인다.
  await expect(page.getByRole("table", { name: "화면 항목" }).locator('tbody th[scope="row"]', { hasText: label })).toBeVisible();

  // 이어서 하나 더 — 바뀐 칸이 없는 동안(성공 직후)에는 Esc가 확인 없이 닫는다(DR1 A).
  await page.getByLabel("이름", { exact: true }).fill(uniqueLabel());
  await page.getByRole("button", { name: "화면 항목 추가" }).click();
  await expect(page.getByRole("status").filter({ hasText: "추가됨" })).toBeVisible();
  await expect(page.getByLabel("이름", { exact: true })).toHaveValue("");
  await expect.poll(() => panel.evaluate((el) => el.getAnimations().length)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/field-definitions$/);
});

test("입력한 채 닫기(DR1 A) — 바뀐 칸이 있으면 입력 버리기 확인, 선택지만 바꿔도 바뀐 칸이다", async ({ page }) => {
  await login(page, admin);
  await seedField(uniqueLabel(), 2);
  await page.goto("/admin/field-definitions");
  await page.getByRole("link", { name: "화면 항목 추가", exact: true }).first().click();
  const panel = page.getByRole("dialog", { name: "화면 항목 추가" });
  await expect(panel).toBeVisible();
  await expect.poll(() => panel.evaluate((el) => el.getAnimations().length)).toBe(0);

  // 바뀐 칸 없음 → 확인 없이 닫힘, 포커스는 여는 링크.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/field-definitions$/);
  await expect(page.getByRole("link", { name: "화면 항목 추가", exact: true }).first()).toBeFocused();

  // 선택지 한 개만 더해도(숨은 입력) 바뀐 칸 — 입력 버리기 확인.
  await page.getByRole("link", { name: "화면 항목 추가", exact: true }).first().click();
  await expect(panel).toBeVisible();
  await page.getByLabel("타입", { exact: true }).selectOption({ label: "선택" });
  await page.getByLabel("새 선택지", { exact: true }).fill("특약");
  await page.getByLabel("새 선택지", { exact: true }).press("Enter");
  await page.keyboard.press("Escape");
  const confirm = page.getByRole("dialog", { name: "입력 버리기" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "입력 버리기" }).click();
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/field-definitions$/);
});

test("쓰기 권한이 없는 계급은 ?new=1로 와도 패널 · 1차 · 「화면 항목 추가」 링크가 없다(T-04.6-60)", async ({ page }) => {
  // DR5 A(빈 목록 = 머리 1차 없이 빈 화면 링크 하나)는 공유 DB에 화면 항목이 늘 있어 이 스펙에서 만들 수 없다 — `ListScreen`의 empty 규칙은 test/unit/ui/list-screen.test.ts가 잰다.
  const { account, roleId } = await createTempRoleUser([{ menu: MENU, action: "view", allowed: true }]);
  try {
    await login(page, account);
    await page.goto("/admin/field-definitions?new=1");
    await expect(page.getByRole("heading", { name: "화면 항목", level: 1 })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "화면 항목 추가", exact: true })).toHaveCount(0);
    await expect(page.locator('[data-ui="primary-button"]')).toHaveCount(0);
  } finally {
    await setRoleArchived(SYSTEM_VIEWER, roleId, true);
  }
});

test("기획 PM은 화면 항목 관리와 등록 폼에서 404를 받는다", async ({ page }) => {
  await login(page, pm);

  const list = await page.goto("/admin/field-definitions");
  expect(list?.status()).toBe(404);
  const form = await page.goto("/admin/field-definitions?new=1");
  expect(form?.status()).toBe(404);
});

// 04.5-02 Task 1: 선택형 칸 — 선택지 편집기 · 서버 재판정 · 거래처 폼 반영.
test("선택형 칸: 선택지를 더해 저장하면 거래처 폼 select와 목록 선택지 열에 보인다", async ({ page }) => {
  await login(page, admin);
  const label = uniqueLabel();

  await page.goto("/admin/field-definitions?new=1");
  await page.getByLabel("이름", { exact: true }).fill(label);
  const submit = page.getByRole("button", { name: "화면 항목 추가" });
  // 타입이 텍스트일 때는 선택지 편집기가 없다.
  await expect(page.getByLabel("새 선택지", { exact: true })).toHaveCount(0);
  await page.getByLabel("타입", { exact: true }).selectOption({ label: "선택" });
  await expect(page.getByLabel("새 선택지", { exact: true })).toBeVisible();

  // 활성 0개 — 1차 비활성 + 이유 한 번.
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("추가할 수 없음 — 선택지 0개 · 선택지 추가")).toHaveCount(1);

  const newOption = page.getByLabel("새 선택지", { exact: true });
  await page.getByRole("button", { name: "선택지 추가", exact: true }).click();
  await expect(page.getByText("선택지 비어 있음 · 선택지 적기")).toBeVisible();

  await newOption.fill("  기본 ");
  await page.getByRole("button", { name: "선택지 추가", exact: true }).click();
  await expect(newOption).toHaveValue("");
  await expect(newOption).toBeFocused();
  await newOption.fill("특약");
  await newOption.press("Enter");
  await expect(page.getByRole("button", { name: "기본 삭제" })).toBeVisible();
  await expect(page.getByRole("button", { name: "특약 삭제" })).toBeVisible();
  // Enter는 폼을 제출하지 않는다.
  await expect(page.getByRole("status").filter({ hasText: "추가됨" })).toHaveCount(0);

  await newOption.fill("기본");
  await page.getByRole("button", { name: "선택지 추가", exact: true }).click();
  await expect(page.getByText("이미 있는 선택지 · 다른 이름 적기")).toBeVisible();

  // 저장 안 한 선택지의 삭제는 목록에서 뺀다.
  await newOption.fill("MOU");
  await newOption.press("Enter");
  await page.getByRole("button", { name: "MOU 삭제" }).click();
  await expect(page.getByRole("button", { name: "MOU 삭제" })).toHaveCount(0);
  await expect(newOption).toBeFocused();

  await expect(submit).not.toHaveAttribute("aria-disabled", "true");
  await submit.click();
  await expect(page.getByRole("status").filter({ hasText: `화면 항목 추가 · ${label} 추가됨` })).toBeVisible();

  const row = page.locator("tbody tr", { has: page.locator('th[scope="row"]', { hasText: label }) });
  await expect(row.locator("td").nth(0)).toHaveText("선택");
  await expect(row.locator("td").nth(3)).toHaveText("기본, 특약");

  await page.goto("/admin/vendors?new=1");
  const select = page.getByTestId("vendor-custom-fields").getByLabel(label, { exact: true });
  await expect(select).toBeVisible();
  const optionTexts = await select.locator("option").allTextContents();
  expect(optionTexts).toEqual(expect.arrayContaining(["기본", "특약"]));
  expect(optionTexts).not.toContain("MOU");
});

test("선택지는 30개까지이고 30개면 「선택지 추가」가 이유와 함께 비활성이다", async ({ page }) => {
  await login(page, admin);
  await page.goto("/admin/field-definitions?new=1");
  await page.getByLabel("타입", { exact: true }).selectOption({ label: "선택" });
  const newOption = page.getByLabel("새 선택지", { exact: true });
  for (let i = 0; i < 30; i += 1) {
    await newOption.fill(`선택${i}`);
    await newOption.press("Enter");
  }

  const addOption = page.getByRole("button", { name: "선택지 추가", exact: true });
  await expect(addOption).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("선택지는 30개까지 · 쓰지 않는 선택지 삭제")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^선택\d+ 삭제$/ })).toHaveCount(30);
  await page.getByRole("button", { name: "선택0 삭제" }).click();
  await expect(addOption).not.toHaveAttribute("aria-disabled", "true");
});

// 04.5-02 Task 2: 수정 모드 — 타입 읽기 전용 · 버전 조건부 수정 · 충돌 · 보관 · 없는 id.
test("수정: 목록 「수정」으로 열면 값이 채워지고 타입은 텍스트이며, 저장하면 패널이 닫히고 이어서 다시 저장해도 충돌이 아니다", async ({ page }) => {
  await login(page, admin);
  const first = uniqueLabel();
  const second = uniqueLabel();
  const third = uniqueLabel();
  await seedField(first, 4);

  await page.goto("/admin/field-definitions");
  await page.getByRole("link", { name: `${first} 수정`, exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/field-definitions\?editId=/);

  const form = page.locator("#field-definition-form");
  await expect(page.getByLabel("이름", { exact: true })).toHaveValue(first);
  await expect(page.getByLabel("정렬 순서", { exact: true })).toHaveValue("4");
  // 타입은 select가 아니라 텍스트이고, 타입을 바꾸는 길은 새 화면 항목 추가 링크뿐이다.
  await expect(form.locator("select")).toHaveCount(0);
  await expect(form.getByText("텍스트", { exact: true })).toBeVisible();
  // 「타입」 라벨이 타입 글자를 가리킨다(label for가 라벨 붙일 수 없는 요소를 가리키지 않는다).
  await expect(form.getByLabel("타입", { exact: true })).toHaveText("텍스트");
  await expect(form.getByRole("link", { name: "새 화면 항목 추가" })).toHaveAttribute("href", "/admin/field-definitions?target=vendor&new=1");
  // R4 — 패널이 열려 있어도 머리 1차 「화면 항목 추가」(여는 요소)는 렌더에 남는다(뒤는 모달이 막는다).
  await expect(page.getByRole("link", { name: "화면 항목 추가", exact: true })).toHaveCount(1);
  const version = form.locator('input[name="version"]');
  await expect(version).toHaveValue("1");

  await page.getByLabel("이름", { exact: true }).fill(second);
  await page.getByRole("button", { name: "화면 항목 수정" }).click();
  // UQ-8 B — 수정 성공은 패널이 닫히고 포커스가 그 행의 「수정」으로 돌아온다.
  await expect(page.getByRole("dialog", { name: "화면 항목 수정" })).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/field-definitions$/);
  await expect(page.getByRole("link", { name: `${second} 수정`, exact: true })).toBeFocused();

  // 다시 수정으로 이어서 저장 — 새 version이라 충돌이 아니다.
  await page.getByRole("link", { name: `${second} 수정`, exact: true }).click();
  await expect(form.locator('input[name="version"]')).toHaveValue("2");
  await page.getByLabel("이름", { exact: true }).fill(third);
  await page.getByRole("button", { name: "화면 항목 수정" }).click();
  await expect(page.getByRole("dialog", { name: "화면 항목 수정" })).toBeHidden();
  await expect(page.getByRole("link", { name: `${third} 수정`, exact: true })).toBeVisible();

  await page.goto("/admin/vendors?new=1");
  await expect(page.getByLabel(third, { exact: true })).toBeVisible();
});

test("수정 충돌: 먼저 저장된 값을 새로 불러오기로 받는다 — 이름 · 선택지 목록이 최신이고 포커스는 이름 입력이다", async ({ page }) => {
  await login(page, admin);
  const original = uniqueLabel();
  const renamed = uniqueLabel();
  const loser = uniqueLabel();
  const id = await seedSelectField(original, ["기본", "특약"]);
  const url = `/admin/field-definitions?editId=${id}`;
  const other = await page.context().newPage();
  await page.goto(url);
  await other.goto(url);
  await expect(other.getByRole("button", { name: "특약 삭제" })).toBeVisible();

  await page.getByLabel("이름", { exact: true }).fill(renamed);
  await page.getByLabel("새 선택지", { exact: true }).fill("MOU");
  await page.getByLabel("새 선택지", { exact: true }).press("Enter");
  await page.getByRole("button", { name: "화면 항목 수정" }).click();
  await expect(page.getByRole("dialog", { name: "화면 항목 수정" })).toBeHidden();
  await expect(page.getByRole("link", { name: `${renamed} 수정`, exact: true })).toBeVisible();

  await other.getByLabel("이름", { exact: true }).fill(loser);
  const submit = other.getByRole("button", { name: "화면 항목 수정" });
  await submit.click();
  const form = other.locator("#field-definition-form");
  await expect(form.getByText("수정할 수 없음 — 다른 사람이 먼저 수정함 ·", { exact: false })).toHaveCount(1);
  await expect(submit).not.toHaveAttribute("aria-disabled", "true");
  // 누르기 전까지 입력이 남는다.
  await expect(other.getByLabel("이름", { exact: true })).toHaveValue(loser);

  await form.getByRole("button", { name: "새로 불러오기" }).click();
  await expect(form.getByText("수정할 수 없음")).toHaveCount(0);
  await expect(other.getByLabel("이름", { exact: true })).toHaveValue(renamed);
  await expect(other.getByRole("button", { name: "MOU 삭제" })).toBeVisible();
  await expect(other.getByRole("button", { name: "특약 삭제" })).toBeVisible();
  await expect(other.getByLabel("이름", { exact: true })).toBeFocused();
  await other.close();
});

test("보관된 칸의 수정 폼에서 저장하면 보관 이유와 「목록으로」가 보이고 1차가 비활성이다", async ({ page }) => {
  await login(page, admin);
  const label = uniqueLabel();
  await seedField(label, 3);
  await page.goto("/admin/field-definitions");
  await page.getByRole("link", { name: `${label} 수정`, exact: true }).click();
  await expect(page.getByLabel("이름", { exact: true })).toHaveValue(label);

  await archiveE2EFieldDefinitions(label);
  const submit = page.getByRole("button", { name: "화면 항목 수정" });
  await submit.click();

  const form = page.locator("#field-definition-form");
  await expect(form.getByText("수정할 수 없음 — 보관된 화면 항목 ·", { exact: false })).toHaveCount(1);
  await expect(form.getByText("수정할 수 없음")).toHaveCount(1);
  await expect(form.getByRole("button", { name: "목록으로" })).toHaveCount(1);
  await expect(submit).toBeDisabled();
  await expect(form.getByText("다시 시도")).toHaveCount(0);

  await form.getByRole("button", { name: "목록으로" }).click();
  await expect(page).toHaveURL(/\/admin\/field-definitions$/);
  await expect(page.locator("#field-definition-form")).toHaveCount(0);
});

test("없는 editId로 오면 폼 없이 목록만 보인다", async ({ page }) => {
  await login(page, admin);
  await seedField(uniqueLabel(), 2);

  await page.goto("/admin/field-definitions?editId=없는-id");

  await expect(page.getByRole("heading", { name: "화면 항목" })).toBeVisible();
  await expect(page.locator("#field-definition-form")).toHaveCount(0);
  await expect(page.getByRole("table", { name: "화면 항목" })).toBeVisible();
});

// 04.5-02 Task 3: 선택지 삭제 = 보관 · 「보관된 선택지 N개」 펼침 · 같은 글자 재추가 = 복원.
test("저장된 선택지 「삭제」는 보관으로 가고 보관 펼침에 텍스트 + 보관됨만 보이며 다시 적으면 활성으로 돌아온다", async ({ page }) => {
  await login(page, admin);
  const label = uniqueLabel();
  const id = await seedSelectField(label, ["기본", "특약"]);

  await page.goto(`/admin/field-definitions?editId=${id}`);
  // 보관 선택지가 없으면 펼침을 렌더하지 않는다.
  await expect(page.locator("details")).toHaveCount(0);
  await page.getByRole("button", { name: "특약 삭제" }).click();
  await expect(page.getByRole("button", { name: "특약 삭제" })).toHaveCount(0);
  await expect(page.getByLabel("새 선택지", { exact: true })).toBeFocused();

  const details = page.locator("#field-definition-form details");
  await expect(details.locator("summary")).toHaveText("보관된 선택지 1개");
  await expect(details).not.toHaveAttribute("open", "");
  await details.locator("summary").click();
  await expect(details).toContainText("특약");
  await expect(details).toContainText("보관됨");
  await expect(details.getByRole("button")).toHaveCount(0);

  await page.getByRole("button", { name: "화면 항목 수정" }).click();
  await expect(page.getByRole("dialog", { name: "화면 항목 수정" })).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/field-definitions$/);

  await page.goto("/admin/vendors?new=1");
  const optionTexts = await page.getByTestId("vendor-custom-fields").getByLabel(label, { exact: true }).locator("option").allTextContents();
  expect(optionTexts).toContain("기본");
  expect(optionTexts).not.toContain("특약");

  // 다시 수정 폼에서 보관 선택지와 같은 글자를 적으면 활성으로 돌아오고 펼침이 사라진다.
  await page.goto(`/admin/field-definitions?editId=${id}`);
  await expect(page.locator("details summary")).toHaveText("보관된 선택지 1개");
  const newOption = page.getByLabel("새 선택지", { exact: true });
  await newOption.fill("특약");
  await newOption.press("Enter");
  await expect(page.getByRole("button", { name: "특약 삭제" })).toBeVisible();
  await expect(page.locator("details")).toHaveCount(0);
});

test("충돌 뒤 새로 불러오기는 먼저 저장된 보관 선택지를 보관 목록으로 가져온다", async ({ page }) => {
  await login(page, admin);
  const label = uniqueLabel();
  const id = await seedSelectField(label, ["기본", "특약"]);
  const url = `/admin/field-definitions?editId=${id}`;
  const other = await page.context().newPage();
  await page.goto(url);
  await other.goto(url);
  await expect(other.getByRole("button", { name: "특약 삭제" })).toBeVisible();

  await page.getByRole("button", { name: "특약 삭제" }).click();
  await page.getByRole("button", { name: "화면 항목 수정" }).click();
  await expect(page.getByRole("dialog", { name: "화면 항목 수정" })).toBeHidden();

  await other.getByLabel("이름", { exact: true }).fill(uniqueLabel());
  await other.getByRole("button", { name: "화면 항목 수정" }).click();
  const form = other.locator("#field-definition-form");
  await expect(form.getByText("수정할 수 없음 — 다른 사람이 먼저 수정함 ·", { exact: false })).toHaveCount(1);

  await form.getByRole("button", { name: "새로 불러오기" }).click();
  await expect(form.getByText("수정할 수 없음")).toHaveCount(0);
  await expect(other.getByRole("button", { name: "특약 삭제" })).toHaveCount(0);
  await expect(other.getByRole("button", { name: "기본 삭제" })).toBeVisible();
  const details = form.locator("details");
  await expect(details.locator("summary")).toHaveText("보관된 선택지 1개");
  await details.locator("summary").click();
  await expect(details).toContainText("특약");
  await expect(details).toContainText("보관됨");
  await other.close();
});

// 04.5-04: 칸 삭제 = 보관 · 보관함 복원 · 보관 포함 필터 · 두 쓰기 권한 조합(디자인 리뷰 R5 · R6 · R8 · D6 · D8).
async function seedFieldRow(label: string, sortOrder = 1): Promise<{ id: string; key: string }> {
  const id = `fd-${randomUUID()}`;
  const key = `cf_${randomBytes(4).toString("hex")}`;
  await insertFieldDefinition(SYSTEM_VIEWER, { id, entity: "vendor", key, label, type: "text", sortOrder });
  await grantAllRoles(key);
  return { id, key };
}

async function loginInNewContext(page: Page, account: Account): Promise<Page> {
  const context = await page.context().browser()?.newContext();
  if (!context) throw new Error("새 브라우저 컨텍스트를 열 수 없다");
  const other = await context.newPage();
  await login(other, account);
  return other;
}

function listRow(page: Page, label: string) {
  return page.locator("tbody tr", { has: page.locator('th[scope="row"]', { hasText: label }) });
}

test("칸 「삭제」는 보관이다 — 기본 목록 · 거래처 폼 · 노출표에서 숨고, 보관함 복원 뒤 값과 함께 돌아온다", async ({ page }) => {
  await login(page, admin);
  const label = uniqueLabel();
  const { key } = await seedFieldRow(label, 4);
  const vendorName = `칸보관거래처-${randomBytes(4).toString("hex")}`;
  const vendor = await insertVendor(SYSTEM_VIEWER, {
    name: vendorName,
    normalizedName: `칸보관거래처-${randomUUID()}`,
    customFields: { [key]: "남는 값" },
  });

  try {
    await page.goto("/admin/field-definitions");
    const row = listRow(page, label);
    await row.getByRole("button", { name: "삭제" }).click();
    await expect(row.getByText(`${label} 삭제 · 보관함으로 이동합니다 · 관리자가 복원할 수 있습니다`)).toBeVisible();
    await row.getByRole("button", { name: "삭제" }).click();
    await expect(listRow(page, label)).toHaveCount(0);

    await page.getByRole("link", { name: "보관 포함", exact: true }).click();
    await expect(page).toHaveURL(/includeArchived=1/);
    const archivedRow = listRow(page, label);
    await expect(archivedRow.locator("td").nth(4)).toHaveText("보관됨");
    await expect(archivedRow.getByRole("link")).toHaveCount(0);
    await expect(archivedRow.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "보관 제외", exact: true })).toBeVisible();

    await page.goto(`/admin/vendors?editId=${vendor.id}`);
    await expect(page.getByLabel("이름", { exact: true })).toHaveValue(vendorName);
    await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
    await page.goto("/admin/visibility");
    await expect(page.locator("#main-content")).not.toContainText(label);

    await page.goto("/admin/archive");
    const archiveRow = page.locator("tr", { hasText: label });
    await expect(archiveRow).toContainText("화면 항목");
    await archiveRow.getByRole("button", { name: "복원" }).click();
    await expect(page.getByText(`복원 · 거래처 · ${label} 복원됨`)).toBeVisible({ timeout: 15000 });

    await page.goto(`/admin/vendors?editId=${vendor.id}`);
    await expect(page.getByLabel(label, { exact: true })).toHaveValue("남는 값");
    await page.goto("/admin/visibility");
    await expect(page.locator("#main-content")).toContainText(label);
    await page.goto("/admin/field-definitions");
    await expect(listRow(page, label).locator("td").nth(4)).toHaveText("—");
  } finally {
    await setVendorHidden(SYSTEM_VIEWER, vendor.id, true);
  }
});

test("권한 조합: 칸 관리 쓰기만이면 「수정」만, 보관함 쓰기 + 칸 관리 보기면 둘 다 없고 보관함 「복원」도 없다", async ({ page }) => {
  const active = uniqueLabel();
  const archived = uniqueLabel();
  await seedFieldRow(active, 5);
  const { id: archivedId } = await seedFieldRow(archived, 6);
  await archive(SYSTEM_VIEWER, "field_definitions", archivedId);

  const { account, roleId } = await createTempRoleUser([
    { menu: MENU, action: "view", allowed: true },
    { menu: MENU, action: "write", allowed: true },
  ]);
  // insertRole은 노출 행을 만들지 않고 archive.value는 기본 숨김이다 — 보관함 행의 이름 · 종류가 투영에서 빠지지 않게.
  await upsertVisibility(SYSTEM_VIEWER, { roleId, infoItem: "archive.value", visible: true });
  const other = await loginInNewContext(page, account);

  // ① admin.field-definitions view · write만
  await other.goto("/admin/field-definitions");
  await expect(other.getByRole("link", { name: `${active} 수정`, exact: true })).toHaveCount(1);
  await expect(listRow(other, active).getByRole("button", { name: "삭제" })).toHaveCount(0);

  // ② admin.field-definitions view만 + admin.archive view · write
  await upsertPermission(SYSTEM_VIEWER, { roleId, menu: MENU, action: "write", allowed: false });
  await upsertPermission(SYSTEM_VIEWER, { roleId, menu: "admin.archive", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId, menu: "admin.archive", action: "write", allowed: true });
  await other.goto("/admin/field-definitions");
  await expect(listRow(other, active)).toHaveCount(1);
  await expect(other.getByRole("link", { name: `${active} 수정`, exact: true })).toHaveCount(0);
  await expect(listRow(other, active).getByRole("button", { name: "삭제" })).toHaveCount(0);

  await other.goto("/admin/archive");
  const archiveRow = other.locator("tr", { hasText: archived });
  await expect(archiveRow).toContainText("화면 항목");
  // 칸 관리 쓰기가 없으면 복원할 수 없는 행이라 「복원」을 내놓지 않는다.
  await expect(archiveRow.getByRole("button", { name: "복원" })).toHaveCount(0);

  await other.goto("/admin/field-definitions?includeArchived=1");
  await expect(listRow(other, archived).locator("td").nth(4)).toHaveText("보관됨");
  await other.context().close();
});

test("패널이 열려 있어도 여는 요소 「화면 항목 추가」 링크가 남는다(R4 — 뒤는 모달이 막는다)", async ({ page }) => {
  await login(page, admin);
  await seedField(uniqueLabel(), 2);
  await page.goto("/admin/field-definitions?new=1");
  await expect(page.locator("#field-definition-form")).toBeVisible();
  await expect(page.getByRole("link", { name: "화면 항목 추가", exact: true })).toHaveCount(1);
  expect(await page.getByRole("dialog", { name: "화면 항목 추가" }).evaluate((el) => el.matches(":modal"))).toBe(true);
});

// R11 — 처리한 화면이 원칙을 막는 모드에서 경고 0이다(목록 · 등록 패널 · 수정 패널).
test("화면 사용성 원칙(막는 모드) — 화면 항목", async ({ page }) => {
  await login(page, admin);
  const fixture = await seedFieldRow(uniqueLabel(), 3);
  await checkPrinciples(
    page,
    ["/admin/field-definitions", "/admin/field-definitions?new=1", `/admin/field-definitions?editId=${fixture.id}`],
    { strict: isStrict(process.env.DESIGN_PRINCIPLES_STRICT) },
  );
});

test("「보관 포함」 토글은 열린 폼의 쿼리를 지킨다", async ({ page }) => {
  await login(page, admin);
  await seedFieldRow(uniqueLabel(), 2);
  await page.goto("/admin/field-definitions?new=1");
  await expect(page.getByRole("link", { name: "보관 포함", exact: true })).toHaveAttribute(
    "href",
    "/admin/field-definitions?includeArchived=1&new=1",
  );
});

// 07.5-05 S1 · design B4: 대상 링크 줄 — 상수 순서 · 현재 대상 aria-current · 링크는 includeArchived를 지키고 new · editId를 버린다.
// 이 스펙(desktop 병렬)은 프로젝트 · 견적 줄 칸을 만들지 않는다(eng C-5) — 만드는 여정은 custom-fields-rollout-journey(desktop-settings).
test("대상 링크 줄 — 순서 · 현재 표시 · 보관 포함 유지 · 패널 제목이 고른 대상을 따른다", async ({ page }) => {
  await login(page, admin);
  await seedFieldRow(uniqueLabel(), 2);
  await page.goto("/admin/field-definitions?includeArchived=1");

  const nav = page.getByRole("navigation", { name: "대상" });
  await expect(nav.getByRole("link")).toHaveText(["거래처", "프로젝트", "견적 줄"]);
  await expect(nav.getByRole("link", { name: "거래처" })).toHaveAttribute("aria-current", "page");
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);

  await nav.getByRole("link", { name: "프로젝트" }).click();
  await expect(page).toHaveURL(/\/admin\/field-definitions\?target=project&includeArchived=1$/);
  await expect(nav.getByRole("link", { name: "프로젝트" })).toHaveAttribute("aria-current", "page");
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);

  await page.getByRole("link", { name: "화면 항목 추가", exact: true }).first().click();
  await expect(page).toHaveURL(/target=project/);
  await expect(page.getByRole("dialog", { name: "프로젝트 화면 항목 추가", exact: true })).toBeVisible();
});

test("대상 링크는 열린 패널의 new · editId를 싣지 않고, 모르는 target 값은 거래처로 읽는다", async ({ page }) => {
  await login(page, admin);
  const fixture = await seedFieldRow(uniqueLabel(), 2);
  await page.goto(`/admin/field-definitions?editId=${fixture.id}`);
  await expect(page.getByRole("dialog", { name: "거래처 화면 항목 수정", exact: true })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "대상" });
  await expect(nav.getByRole("link", { name: "견적 줄" })).toHaveAttribute("href", "/admin/field-definitions?target=quote_line");
  await expect(nav.getByRole("link", { name: "거래처" })).toHaveAttribute("href", "/admin/field-definitions");

  for (const value of ["vendors", "Project", ""]) {
    await page.goto(`/admin/field-definitions?target=${value}`);
    await expect(page.getByRole("navigation", { name: "대상" }).getByRole("link", { name: "거래처" })).toHaveAttribute("aria-current", "page");
  }
});
