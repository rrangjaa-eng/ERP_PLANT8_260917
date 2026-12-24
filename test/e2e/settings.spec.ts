import { test, expect } from "@/test/e2e/helpers/test";
import { measurePage, visibleBox } from "./helpers/measure";
import { createFixtureUser } from "./fixtures";
import { DEFAULT_ROLE_ID, SYSADMIN_ROLE_ID } from "@/domain/permissions/roles";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { documentCounters, settingsSimple } from "@/db/schema";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { AUTH_LOCKOUT_THRESHOLD, PAYMENT_CUTOFF_TIME, PAYMENT_WEEKDAY, PROJECT_COLLECTION_DUE_DAYS, PROJECT_COST_RATE_PCT, DOCUMENT_NUMBER_PROJECT_SEQ_START, DOCUMENT_NUMBER_PROJECT_SEPARATOR, EVIDENCE_MAX_SIZE_MB, SETTING_DEFS } from "@/domain/settings/keys";
import { findSimpleValue, upsertSimpleValue } from "@/repositories/settings";
import { findDocumentCounter, upsertDocumentCounter } from "@/repositories/document-counters";
import { kstYear } from "@/lib/kst-date";

// 설정 화면은 묶음(namespace)마다 따로 그린다 — 키가 있는 묶음 주소.
function groupUrl(key: string): string {
  const def = SETTING_DEFS.find((candidate) => candidate.key === key);
  if (!def) throw new Error(`설정 키 없음: ${key}`);
  return `/admin/settings?group=${encodeURIComponent(def.namespace)}`;
}

// ADMN-05·06, 성공 기준 4: 설정 화면이 레지스트리에서 자동 생성되고, 값
// 변경이 저장 버튼 없이 즉시 반영되는 것과 이력형 키의 「예정」 상태를
// end-to-end로 증명한다.
test.describe("설정 화면 (ADMN-05, 성공 기준 4)", () => {
  test("시스템 관리자는 섹션·필드를 보고, 잠금 횟수를 바꾸면 저장 버튼 없이 즉시 반영되며 새로고침 뒤에도 남는다", async ({
    page,
  }) => {
    const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });

    await page.goto("/login");
    await page.getByLabel("이메일").fill(admin.email);
    await page.getByLabel("비밀번호").fill(admin.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    const response = await page.goto("/admin/settings");
    expect(response?.status()).toBe(200);

    // 섹션(namespace)과 필드(label)가 보인다 — 화면 코드가 아니라 레지스트리가
    // 만든 것이다.
    await expect(page.getByRole("heading", { name: "로그인 잠금" })).toBeVisible();
    const thresholdInput = page.getByLabel("잠금 횟수");
    await expect(thresholdInput).toBeVisible();

    // 「일괄 저장」·별도 「저장」 버튼이 없다 — blur 자체가 저장이다.
    await expect(page.getByRole("button", { name: /^저장$/ })).toHaveCount(0);

    await thresholdInput.fill("9");
    await thresholdInput.blur();

    // 서버 저장이 끝날 시간을 준다 — 별도 로딩 표시가 없으므로 값 자체가
    // 안정될 때까지 폴링한다.
    await expect(async () => {
      await page.reload();
      await expect(page.getByLabel("잠금 횟수")).toHaveValue("9");
    }).toPass();
  });

  // 07-08 트레이서(D-723 · U4): 잠금 횟수 범위 3~10 — 범위 밖 값은 칸 바로 아래 §7-2 오류 줄(칸에 aria-describedby로 묶임)이고
  // 값은 저장되지 않으며, 범위 안으로 고쳐 blur하면 오류 줄이 사라지고 저장된다. 칸은 ui/input(`data-ui="field-row"`)이다.
  test("잠금 횟수에 11을 넣고 blur하면 칸 아래 「범위 3~10 · 다시 입력」 · aria-invalid · 값 그대로, 5로 고치면 저장된다", async ({ page }) => {
    const key = AUTH_LOCKOUT_THRESHOLD.key;
    const original = await findSimpleValue(SYSTEM_VIEWER, key);
    try {
      const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
      await page.goto("/login");
      await page.getByLabel("이메일").fill(admin.email);
      await page.getByLabel("비밀번호").fill(admin.password);
      await page.getByRole("button", { name: "로그인" }).click();
      await expect(page).toHaveURL(/\/account$/);
      await page.goto("/admin/settings");

      const field = page.getByLabel("잠금 횟수", { exact: true });
      await expect(field.locator("xpath=ancestor::*[@data-ui='field-row']")).toHaveCount(1);
      const isServerAction = (response: { request: () => { method: () => string; headers: () => Record<string, string> } }) =>
        response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined;

      await field.fill("11");
      let saved = page.waitForResponse(isServerAction);
      await field.blur();
      await saved;
      const errorLine = page.locator(`[id="setting-${key}-error"]`);
      await expect(errorLine).toContainText("범위 3~10 · 다시 입력");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(field).toHaveAttribute("aria-describedby", `setting-${key}-error setting-${key}-hint`);
      await expect(field).toHaveValue("11");
      const fieldBox = await visibleBox(field);
      const errorBox = await visibleBox(errorLine);
      expect(fieldBox && errorBox && errorBox.y >= fieldBox.y + fieldBox.height).toBe(true);
      expect((await findSimpleValue(SYSTEM_VIEWER, key))?.value).not.toBe(11);

      await field.fill("5");
      saved = page.waitForResponse(isServerAction);
      await field.blur();
      await saved;
      await expect(errorLine).toHaveCount(0);
      await expect(field).not.toHaveAttribute("aria-invalid", "true");
      await expect.poll(async () => (await findSimpleValue(SYSTEM_VIEWER, key))?.value).toBe(5);
    } finally {
      if (original) await upsertSimpleValue(SYSTEM_VIEWER, key, original.value, original.updatedBy);
      else await db.delete(settingsSimple).where(eq(settingsSimple.key, key));
    }
  });

  test("이력형 키에 미래 날짜로 새 이력을 추가하면 「예정」 태그가 붙는다", async ({ page }) => {
    const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });

    await page.goto("/login");
    await page.getByLabel("이메일").fill(admin.email);
    await page.getByLabel("비밀번호").fill(admin.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto(`/admin/settings?group=${encodeURIComponent("세율")}`);

    // 부가세율(이력형) 섹션 근처의 「새 이력 추가」 3차 버튼을 연다.
    const vatLabel = page.getByText("부가세율", { exact: true });
    await expect(vatLabel).toBeVisible();
    const vatContainer = vatLabel.locator("xpath=..");
    await vatContainer.getByRole("button", { name: "새 이력 추가" }).click();

    await vatContainer.getByLabel("적용 시작일", { exact: true }).fill("2999-01-01");
    await vatContainer.getByLabel("값", { exact: true }).fill("0.15");
    await vatContainer.getByRole("button", { name: "새 이력 추가" }).click();

    // 부가세율 묶음 안에서 태그 글자 전체만 잡는다 — 부분 글자 「예정」은 지급 예정일 힌트 · `예정 부가세` 열 머리(다른 스펙의 시험 자료)와 겹치고,
    // 다른 묶음의 「새 이력 추가」를 `.last()`로 잘못 눌러도 그 힌트 때문에 통과하던 거짓 통과를 막는다.
    await expect(vatContainer.getByText("예정", { exact: true })).toBeVisible();
  });

  test("서로 다른 이력형 설정의 「새 이력 추가」 폼 두 개를 동시에 열어도 id가 겹치지 않는다 (M-3)", async ({
    page,
  }) => {
    const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });

    await page.goto("/login");
    await page.getByLabel("이메일").fill(admin.email);
    await page.getByLabel("비밀번호").fill(admin.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto(`/admin/settings?group=${encodeURIComponent("세율")}`);

    // 부가세율과 사업소득 원천징수율은 둘 다 이력형 키다 — 각각의
    // HistorizedFieldEditor가 HistoryList를 하나씩 렌더한다.
    const vatLabel = page.getByText("부가세율", { exact: true });
    await expect(vatLabel).toBeVisible();
    const vatContainer = vatLabel.locator("xpath=..");
    await vatContainer.getByRole("button", { name: "새 이력 추가" }).click();

    const witaxLabel = page.getByText("사업소득 원천징수율", { exact: true });
    await expect(witaxLabel).toBeVisible();
    const witaxContainer = witaxLabel.locator("xpath=..");
    await witaxContainer.getByRole("button", { name: "새 이력 추가" }).click();

    const vatDateInput = vatContainer.locator('input[type="date"]');
    const witaxDateInput = witaxContainer.locator('input[type="date"]');

    const vatId = await vatDateInput.getAttribute("id");
    const witaxId = await witaxDateInput.getAttribute("id");
    expect(vatId).toBeTruthy();
    expect(witaxId).toBeTruthy();
    // M-3: id가 하드코딩되어 있었을 때는 두 입력이 같은 id
    // ("history-list-effective-from")를 가져 여기서 실패했다.
    expect(vatId).not.toBe(witaxId);

    // 두 번째로 연 폼(사업소득 원천징수율)의 「적용 시작일」 라벨을 클릭하면
    // 그 폼 자신의 입력창이 포커스를 받아야 한다. id가 겹치면
    // <label htmlFor>가 문서상 먼저 나오는 첫 번째 폼(부가세율)의
    // 입력창에 포커스를 보낸다.
    // 「적용 시작일」이라는 글자는 추가 폼의 라벨 말고 이력 표의 열 머리글에도
    // 있어 이름으로 찾으면 둘이 잡힌다 — 이 폼 자신의 입력을 가리키는 label을
    // 직접 집는다. 그리고 포커스 판정은 id 문자열이 아니라 요소 동일성으로 한다:
    // id가 겹치던 시절엔 두 id가 같아서 문자열 비교로는 결함이 통과해 버린다.
    await witaxContainer.locator(`label[for="${witaxId}"]`).click();
    const witaxInputFocused = await witaxDateInput.evaluate((el) => el === document.activeElement);
    expect(witaxInputFocused).toBe(true);
  });

  // 묶음 ④ /review T2 — 올해 프로젝트 번호가 1건 이상 매겨진 뒤 순번 시작값을 낮추면 화면 경로(blur 저장)에서 칸 오류로 거부하고
  // 값은 그대로다. 같은 값의 재저장(blur)은 낮추기가 아니므로 통과한다. 공용 설정·카운터는 끝나면 원래대로 돌린다.
  test("올해 번호가 매겨진 뒤 순번 시작값을 100에서 50으로 낮추면 칸 오류이고 값은 100 그대로, 100 재저장은 오류 없음", async ({ page }) => {
    const key = DOCUMENT_NUMBER_PROJECT_SEQ_START.key;
    const period = String(kstYear(new Date()));
    const originalSetting = await findSimpleValue(SYSTEM_VIEWER, key);
    const originalCounter = await findDocumentCounter(SYSTEM_VIEWER, "project", period);
    await upsertSimpleValue(SYSTEM_VIEWER, key, 100, null);
    if ((originalCounter?.value ?? 0) < 1) await upsertDocumentCounter(SYSTEM_VIEWER, { counterKey: "project", period, value: 1 });
    try {
      const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
      await page.goto("/login");
      await page.getByLabel("이메일").fill(admin.email);
      await page.getByLabel("비밀번호").fill(admin.password);
      await page.getByRole("button", { name: "로그인" }).click();
      await expect(page).toHaveURL(/\/account$/);
      await page.goto(groupUrl(DOCUMENT_NUMBER_PROJECT_SEQ_START.key));

      const field = page.getByLabel(DOCUMENT_NUMBER_PROJECT_SEQ_START.label, { exact: true });
      await expect(field).toHaveValue("100");
      const isServerAction = (response: { request: () => { method: () => string; headers: () => Record<string, string> } }) =>
        response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined;

      await field.fill("50");
      let saved = page.waitForResponse(isServerAction);
      await field.blur();
      await saved;
      const rejection = page.getByText("순번 시작값은 현재 값(100)보다 낮출 수 없음");
      await expect(rejection).toBeVisible();
      expect((await findSimpleValue(SYSTEM_VIEWER, key))?.value).toBe(100);

      await field.fill("100");
      saved = page.waitForResponse(isServerAction);
      await field.blur();
      await saved;
      await expect(rejection).toHaveCount(0);
      await page.reload();
      await expect(page.getByLabel(DOCUMENT_NUMBER_PROJECT_SEQ_START.label, { exact: true })).toHaveValue("100");
    } finally {
      if (originalSetting) await upsertSimpleValue(SYSTEM_VIEWER, key, originalSetting.value, originalSetting.updatedBy);
      else await db.delete(settingsSimple).where(eq(settingsSimple.key, key));
      if (!originalCounter) await db.delete(documentCounters).where(and(eq(documentCounters.counterKey, "project"), eq(documentCounters.period, period)));
      else if (originalCounter.value < 1) await upsertDocumentCounter(SYSTEM_VIEWER, { counterKey: "project", period, value: originalCounter.value });
    }
  });

  test("설정 메뉴 권한이 없는 기본 계급은 이 화면에서 404를 받는다", async ({ page }) => {
    const pm = await createFixtureUser({ roleId: DEFAULT_ROLE_ID });

    await page.goto("/login");
    await page.getByLabel("이메일").fill(pm.email);
    await page.getByLabel("비밀번호").fill(pm.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);

    const response = await page.goto("/admin/settings");
    expect(response?.status()).toBe(404);
  });
});

// 07-08(SC-04 · D-734 · D-735): 지급 3키 · 원가율(비움 ≠ 0) · 수금 기한 일수가 설정 화면에서 바뀐다.
test.describe("07-08 — 지급 · 프로젝트 새 설정 항목 (SC-04)", () => {
  async function openSettingsAsAdmin(page: import("@/test/e2e/helpers/test").Page, group = "지급") {
    const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
    await page.goto("/login");
    await page.getByLabel("이메일").fill(admin.email);
    await page.getByLabel("비밀번호").fill(admin.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await page.goto(`/admin/settings?group=${encodeURIComponent(group)}`);
    await expect(page.getByRole("heading", { name: group, exact: true })).toBeVisible();
  }
  const isServerAction = (response: { request: () => { method: () => string; headers: () => Record<string, string> } }) =>
    response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined;
  const section = (page: import("@/test/e2e/helpers/test").Page, name: string) =>
    page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) });

  async function restore(key: string, original: Awaited<ReturnType<typeof findSimpleValue>>) {
    if (original) await upsertSimpleValue(SYSTEM_VIEWER, key, original.value, original.updatedBy);
    else await db.delete(settingsSimple).where(eq(settingsSimple.key, key));
  }

  test("지급 섹션 첫 칸은 지급 기한 일수이고, 지급 요일은 월~금, 결재 마감 시각 15:00은 저장 뒤 다시 열어도 15:00이다", async ({ page }) => {
    const originalCutoff = await findSimpleValue(SYSTEM_VIEWER, PAYMENT_CUTOFF_TIME.key);
    const originalWeekday = await findSimpleValue(SYSTEM_VIEWER, PAYMENT_WEEKDAY.key);
    try {
      await openSettingsAsAdmin(page);
      const payment = section(page, "지급");
      await expect(payment.locator("label").first()).toHaveText("지급 기한 일수");
      await expect(payment.getByLabel("지급 기한 일수")).toHaveValue("60");
      await expect(payment.getByLabel("지급 요일").locator("option")).toHaveText(["월", "화", "수", "목", "금"]);

      const cutoff = payment.getByLabel("결재 마감 시각");
      await cutoff.fill("15:00");
      let saved = page.waitForResponse(isServerAction);
      await cutoff.blur();
      await saved;
      saved = page.waitForResponse(isServerAction);
      await payment.getByLabel("지급 요일").selectOption({ label: "수" });
      await saved;

      await page.reload();
      await expect(section(page, "지급").getByLabel("결재 마감 시각")).toHaveValue("15:00");
      await expect(section(page, "지급").getByLabel("지급 요일")).toHaveValue("wed");
    } finally {
      await restore(PAYMENT_CUTOFF_TIME.key, originalCutoff);
      await restore(PAYMENT_WEEKDAY.key, originalWeekday);
    }
  });

  test("원가율은 기본 빈 칸 → 12.5 저장 → 비우고 저장하면 빈 칸(0 아님) → 0 저장하면 0이다", async ({ page }) => {
    const key = PROJECT_COST_RATE_PCT.key;
    const original = await findSimpleValue(SYSTEM_VIEWER, key);
    await db.delete(settingsSimple).where(eq(settingsSimple.key, key));
    try {
      await openSettingsAsAdmin(page, "프로젝트");
      const label = PROJECT_COST_RATE_PCT.label;
      const field = () => section(page, "프로젝트").getByLabel(label, { exact: true });
      await expect(field()).toHaveValue("");
      await expect(section(page, "프로젝트").getByText("%", { exact: true })).toBeVisible();

      const save = async (value: string) => {
        await field().fill(value);
        const saved = page.waitForResponse(isServerAction);
        await field().blur();
        await saved;
        await page.reload();
      };

      await save("12.5");
      await expect(field()).toHaveValue("12.5");
      await save("");
      await expect(field()).toHaveValue("");
      expect((await findSimpleValue(SYSTEM_VIEWER, key))?.value).toBeNull();
      await save("0");
      await expect(field()).toHaveValue("0");
      expect((await findSimpleValue(SYSTEM_VIEWER, key))?.value).toBe(0);

      await field().fill("100.1");
      const rejected = page.waitForResponse(isServerAction);
      await field().blur();
      await rejected;
      await expect(page.locator(`[id="setting-${key}-error"]`)).toContainText("범위 0~100 · 다시 입력");
      await expect(field()).toHaveAttribute("aria-invalid", "true");
    } finally {
      await restore(key, original);
    }
  });

  test("수금 기한 일수는 프로젝트 섹션에 기본 60 · 단위 일이고 90을 저장하면 남는다", async ({ page }) => {
    const key = PROJECT_COLLECTION_DUE_DAYS.key;
    const original = await findSimpleValue(SYSTEM_VIEWER, key);
    try {
      await openSettingsAsAdmin(page, "프로젝트");
      const field = () => section(page, "프로젝트").getByLabel(PROJECT_COLLECTION_DUE_DAYS.label, { exact: true });
      await expect(field()).toHaveValue("60");
      await field().fill("90");
      const saved = page.waitForResponse(isServerAction);
      await field().blur();
      await saved;
      await page.reload();
      await expect(field()).toHaveValue("90");
    } finally {
      await restore(key, original);
    }
  });

  // 감사 C1 — 설정 숫자 · 텍스트 칸 폭은 §7-15 칸 폭 셋(200 · 280 · 480) 안이다(616 · 597이던 칸이 없다). 폰(<700)은 전폭.
  test("C1 — 숫자 · 텍스트 칸 폭이 칸 폭 토큰(짧은 칸 280)이다: PC 1280 · 768, 폰 375는 전폭", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSettingsAsAdmin(page);
    const ids = [
      AUTH_LOCKOUT_THRESHOLD.key,
      PROJECT_COST_RATE_PCT.key,
      PROJECT_COLLECTION_DUE_DAYS.key,
      PAYMENT_CUTOFF_TIME.key,
      DOCUMENT_NUMBER_PROJECT_SEPARATOR.key,
      EVIDENCE_MAX_SIZE_MB.key,
    ];
    // 묶음마다 따로 그려지므로 칸이 있는 묶음을 열고 잰다.
    const widthOf = async (key: string) => {
      await page.goto(groupUrl(key));
      return (await visibleBox(page.locator(`[id="setting-${key}"]`))).width;
    };
    for (const size of [{ width: 1280, height: 900 }, { width: 768, height: 900 }]) {
      await page.setViewportSize(size);
      for (const key of ids) expect(Math.round(await widthOf(key)), `${key} @${size.width}`).toBe(280);
    }
    await page.setViewportSize({ width: 375, height: 800 });
    for (const key of ids) expect(await widthOf(key), `${key} @375`).toBeGreaterThan(280);
  });
});

// PR #104 후속 F(2) — ISSUE-001(/qa): 설정 칸의 힌트 <p>가 id를 갖고 칸(또는 묶음)의 aria-describedby가 그 id를 가리킨다.
// DR-104-03(/design-review): 이력 목록 숫자가 쉼표 포맷터로 그려진다. 키에 점이 있어 id는 속성 선택자로 집는다.
test.describe("PR #104 후속 — 설정 힌트 aria-describedby (ISSUE-001) · 이력 숫자 쉼표 (DR-104-03)", () => {
  async function openSettings(page: import("@/test/e2e/helpers/test").Page, group = "로그인 잠금") {
    const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
    await page.goto("/login");
    await page.getByLabel("이메일").fill(admin.email);
    await page.getByLabel("비밀번호").fill(admin.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await page.goto(`/admin/settings?group=${encodeURIComponent(group)}`);
    await expect(page.getByRole("heading", { name: group, exact: true })).toBeVisible();
  }

  test("ISSUE-001 — hint 있는 모든 설정 키의 힌트가 id를 갖고 칸 · fieldset · 이력 묶음의 aria-describedby에 들어간다, 매달린 id 없음", async ({ page }) => {
    await openSettings(page);
    const hintedAll = SETTING_DEFS.filter((def) => def.hint).map((def) => ({ key: def.key, hint: def.hint as string, namespace: def.namespace }));
    expect(hintedAll.length).toBeGreaterThan(0);

    // 묶음마다 따로 그려진다 — 힌트가 있는 묶음을 차례로 열어 그 묶음의 키를 본다.
    const problems: string[] = [];
    for (const namespace of new Set(hintedAll.map((def) => def.namespace))) {
      await page.goto(`/admin/settings?group=${encodeURIComponent(namespace)}`);
      await expect(page.getByRole("heading", { name: namespace, exact: true })).toBeVisible();
      const hinted = hintedAll.filter((def) => def.namespace === namespace);
      problems.push(...(await page.evaluate((defs) => {
      const found: string[] = [];
      for (const { key, hint } of defs) {
        const hintId = `setting-${key}-hint`;
        const hintEls = document.querySelectorAll(`[id="${hintId}"]`);
        if (hintEls.length !== 1) {
          found.push(`${key}: 힌트 id 요소 ${hintEls.length}개`);
          continue;
        }
        if (hintEls[0]!.textContent?.trim() !== hint) found.push(`${key}: 힌트 글자 불일치`);
        const owners = document.querySelectorAll(`[aria-describedby~="${hintId}"]`);
        if (owners.length !== 1) {
          found.push(`${key}: aria-describedby 연결 ${owners.length}개`);
          continue;
        }
        const owner = owners[0]!;
        const ok = ["INPUT", "SELECT", "FIELDSET"].includes(owner.tagName) || owner.getAttribute("role") === "group";
        if (!ok) found.push(`${key}: 연결 요소가 ${owner.tagName}`);
      }
      for (const el of document.querySelectorAll("main [aria-describedby]")) {
        for (const token of (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)) {
          if (!document.getElementById(token)) found.push(`매달린 id: ${token}`);
        }
      }
      return found;
    }, hinted)));
    }
    expect(problems).toEqual([]);
  });

  test("ISSUE-001 — 오류 없는 텍스트 칸(잠금 임계값)의 aria-describedby는 힌트 id 하나다", async ({ page }) => {
    await openSettings(page);
    await expect(page.getByLabel("잠금 횟수")).toHaveAttribute("aria-describedby", "setting-auth.lockout.threshold-hint");
  });

  test("ISSUE-001 — 구분자 칸에 허용 밖 글자를 넣고 blur하면 aria-describedby가 오류 id 다음 힌트 id이고 저장은 거부된다", async ({ page }) => {
    await openSettings(page, "문서 번호");
    const key = DOCUMENT_NUMBER_PROJECT_SEPARATOR.key;
    const field = page.locator(`[id="setting-${key}"]`);
    await expect(field).toBeVisible();
    const isServerAction = (response: { request: () => { method: () => string; headers: () => Record<string, string> } }) =>
      response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined;

    await field.fill("#");
    const saved = page.waitForResponse(isServerAction);
    await field.blur();
    await saved;
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAttribute("aria-describedby", `setting-${key}-error setting-${key}-hint`);
    expect((await findSimpleValue(SYSTEM_VIEWER, key))?.value).not.toBe("#");
  });

  // 05-04(UI-SPEC S13): `증빙` 섹션 — 값 옆 정적 단위 글자 · 숫자 오류는 명사형 한 줄(DECISIONS 2026-09-26).
  test("05-04 S13 — 증빙 크기 한도는 기본 10 · 입력 오른쪽에 MB이고, 비우고 blur하면 숫자 형식 오류 · 저장되지 않는다", async ({ page }) => {
    await openSettings(page, "증빙");
    const section = page.locator("section").filter({ has: page.getByRole("heading", { name: "증빙", exact: true }) });
    const field = section.getByLabel(EVIDENCE_MAX_SIZE_MB.label, { exact: true });
    await expect(field).toHaveValue("10");
    const unit = section.getByText(EVIDENCE_MAX_SIZE_MB.unitLabel ?? "", { exact: true });
    await expect(unit).toBeVisible();
    const fieldBox = await visibleBox(field);
    const unitBox = await visibleBox(unit);
    expect(fieldBox && unitBox && unitBox.x >= fieldBox.x + fieldBox.width).toBe(true);
    expect(fieldBox && unitBox && unitBox.y < fieldBox.y + fieldBox.height && unitBox.y + unitBox.height > fieldBox.y).toBe(true);
    // 05 /review B6 — 단위 글자가 입력의 접근 설명에 들어 스크린리더가 값만 읽지 않는다(오류 상태에서도).
    await expect(field).toHaveAccessibleDescription(new RegExp(EVIDENCE_MAX_SIZE_MB.unitLabel ?? "MB"));

    const isServerAction = (response: { request: () => { method: () => string; headers: () => Record<string, string> } }) =>
      response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined;
    await field.fill("");
    const saved = page.waitForResponse(isServerAction);
    await field.blur();
    await saved;
    await expect(section.getByText("저장 실패 · 숫자 형식 오류 · 10처럼")).toBeVisible();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(new RegExp(EVIDENCE_MAX_SIZE_MB.unitLabel ?? "MB"));
    expect((await findSimpleValue(SYSTEM_VIEWER, EVIDENCE_MAX_SIZE_MB.key))?.value).not.toBe(0);
  });

  // 05-04 wave5 리뷰 D1·D2 — 폰에서 단위 MB는 오류 줄이 생겨도 입력 칸 줄에 세로 가운데로 붙고, 입력→힌트 간격은 같은 쪽의 다른 숫자 칸과 같다.
  for (const width of [375, 320, 768, 1280]) {
    test(`05-04 S13 — ${width}px 단위 MB는 기본·오류 상태 모두 입력 칸과 세로 가운데가 같고 입력→힌트 간격이 다른 숫자 칸과 같다`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openSettings(page, "증빙");
      const section = page.locator("section").filter({ has: page.getByRole("heading", { name: "증빙", exact: true }) });
      const field = section.getByLabel(EVIDENCE_MAX_SIZE_MB.label, { exact: true });
      const unit = section.getByText(EVIDENCE_MAX_SIZE_MB.unitLabel ?? "", { exact: true });
      const center = async (locator: typeof field) => {
        const box = await visibleBox(locator);
        return box.y + box.height / 2;
      };
      expect(Math.abs((await center(unit)) - (await center(field)))).toBeLessThanOrEqual(2);

      const gap = (id: string) =>
        measurePage(page, (fieldId) => {
          const input = document.getElementById(fieldId)!.getBoundingClientRect();
          const hint = document.getElementById(`${fieldId}-hint`)!.getBoundingClientRect();
          return Math.round(hint.top - input.bottom);
        }, id);
      const refId = await page.evaluate((evId) => {
        const ref = [...document.querySelectorAll("main input[type=number]")].find(
          (i) => i.id !== evId && document.getElementById(`${i.id}-hint`),
        );
        return ref?.id ?? "";
      }, await field.getAttribute("id"));
      expect(refId).not.toBe("");
      expect(await gap((await field.getAttribute("id")) as string)).toBe(await gap(refId));

      await field.fill("");
      const saved = page.waitForResponse(
        (response) => response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined,
      );
      await field.blur();
      await saved;
      await expect(section.getByText("저장 실패 · 숫자 형식 오류 · 10처럼")).toBeVisible();
      expect(Math.abs((await center(unit)) - (await center(field)))).toBeLessThanOrEqual(2);
    });
  }

  test("DR-104-03 — 이력 목록 숫자: 면제 기준 50,000, 비율은 저장값 그대로(0.033 · 0.1)", async ({ page }) => {
    await openSettings(page, "세율");
    // 시드 이력 행의 적용 시작일 — domain/seed/index.ts SEED_HISTORIZED_EFFECTIVE_FROM(export 안 된 상수).
    const seedDate = "2000-01-01";
    const valueOf = async (caption: string) => {
      const row = page.getByRole("table", { name: caption }).getByRole("row").filter({ hasText: seedDate });
      return (await row.getByRole("cell").nth(1).innerText()).trim();
    };
    expect(await valueOf("회사 대납 면제 기준(1인 세전 금액) 이력")).toBe("50,000");
    expect(await valueOf("사업소득 원천징수율 이력")).toBe("0.033");
    expect(await valueOf("부가세율 이력")).toBe("0.1");
  });
});

// tokens.css --status-danger #9B1C1C · --focus(→ --g-700) #005446을 rgb로.
const DANGER_RGB = "rgb(155, 28, 28)";
const FOCUS_RGB = "rgb(0, 84, 70)";

test.describe("내부 칸 오류 상태(04.3-03 F2 · F3 · 04.3-15 R3)", () => {
  test("F2 · F3 — 설정 쉼표 칸 오류는 포커스 중에도 --status-danger 테두리 · 포커스 링 유지 · 글자 --text-aux · 높이 32 그대로", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
    await page.goto("/login");
    await page.getByLabel("이메일").fill(admin.email);
    await page.getByLabel("비밀번호").fill(admin.password);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await page.goto(`/admin/settings?group=${encodeURIComponent("환율")}`);

    const field = page.getByLabel("USD 최근 환율");
    await field.fill("1.12345");
    const error = page.getByText("환율은 소수 4자리까지", { exact: true });
    await expect(error).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS("border-top-color", DANGER_RGB);
    await expect(field).toHaveCSS("outline-color", FOCUS_RGB);
    await expect(field).toHaveCSS("outline-style", "solid");
    await expect(error).toHaveCSS(
      "font-size",
      await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--text-aux").trim()),
    );
    await expect(field).toHaveCSS("height", "32px");

    await page.keyboard.press("End");
    await page.keyboard.press("Backspace");
    await expect(error).toHaveCount(0);
    await expect(field).not.toHaveCSS("border-top-color", DANGER_RGB);
    await page.keyboard.type("0");
  });
});
