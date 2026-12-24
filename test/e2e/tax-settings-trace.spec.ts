import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { and, eq, inArray } from "drizzle-orm";
import { createFixtureUser } from "./fixtures";
import { SYSADMIN_ROLE_ID } from "@/domain/permissions/roles";
import { db } from "@/db/client";
import { settingsHistorized } from "@/db/schema";
import type { TaxRule } from "@/domain/code-tables/tax-rule";
import { applyTaxRule } from "@/domain/money/tax";
import { cancelHistorizedValue } from "@/domain/settings/registry";
import { TAX_VAT_RATE } from "@/domain/settings/keys";
import { SYSTEM_VIEWER } from "@/domain/viewer";

// 화면에서 저장한 세율이 다시 읽기 → 세금 계산까지 같은 값으로 이어지는지 본다. 날짜는 다른 스펙과 겹치지 않는 먼 미래다.
const FIRST_FROM = "2998-03-03";
const SECOND_FROM = "2998-09-09";
const ODD_FROM = "2998-12-12";
const SUPPLY_KRW = 94_000_000_000;
const VAT_TRUNCATE: TaxRule = { ruleKind: "vat_surcharge", roundingUnit: 1, roundingMethod: "truncate", minWithholdingAmount: 0, basisDate: "evidence_date" };

async function loginAsAdmin(page: Page): Promise<void> {
  const admin = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
  await page.goto("/login");
  await page.getByLabel("이메일").fill(admin.email);
  await page.getByLabel("비밀번호").fill(admin.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

function vatGroup(page: Page) {
  return page.getByText("부가세율", { exact: true }).locator("xpath=..");
}

async function addVatRow(page: Page, effectiveFrom: string, value: string): Promise<void> {
  const group = vatGroup(page);
  await group.getByRole("button", { name: "새 이력 추가" }).click();
  await group.getByLabel("적용 시작일", { exact: true }).fill(effectiveFrom);
  await group.getByLabel("값", { exact: true }).fill(value);
  await group.getByRole("button", { name: "새 이력 추가" }).click();
}

function vatRow(page: Page, effectiveFrom: string) {
  return vatGroup(page).getByRole("row").filter({ has: page.getByRole("cell", { name: effectiveFrom, exact: true }) });
}

async function vatOn(effectiveFrom: string): Promise<number> {
  const at = new Date(`${effectiveFrom}T00:00:00Z`);
  const result = await applyTaxRule(SUPPLY_KRW, VAT_TRUNCATE, { evidenceDate: at, paymentDate: at });
  return result.vatKrw;
}

async function cancelStoredRows(dates: string[]): Promise<void> {
  const stored = await db
    .select({ effectiveFrom: settingsHistorized.effectiveFrom })
    .from(settingsHistorized)
    .where(and(eq(settingsHistorized.key, TAX_VAT_RATE.key), inArray(settingsHistorized.effectiveFrom, dates)));
  for (const row of stored) await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, row.effectiveFrom);
}

test.describe("세율 화면 → 다시 읽기 → 계산 끝까지 추적", () => {
  test("부가세율 화면 저장 값 바꾸면 결과 바뀜", async ({ page }) => {
    try {
      await loginAsAdmin(page);
      await page.goto(`/admin/settings?group=${encodeURIComponent("세율")}`);

      await addVatRow(page, FIRST_FROM, "0.088");
      await page.reload();
      await expect(vatRow(page, FIRST_FROM).getByRole("cell", { name: "0.088", exact: true })).toBeVisible();
      // 기대값은 정수 식으로 따로 센다 — 94,000,000,000 × 880 ÷ 10,000(절사).
      expect(await vatOn(FIRST_FROM)).toBe((SUPPLY_KRW * 880) / 10_000);
      expect(await vatOn(FIRST_FROM)).toBe(8_272_000_000);

      await addVatRow(page, SECOND_FROM, "0.1");
      await page.reload();
      await expect(vatRow(page, SECOND_FROM).getByRole("cell", { name: "0.1", exact: true })).toBeVisible();
      expect(await vatOn(SECOND_FROM)).toBe((SUPPLY_KRW * 1_000) / 10_000);
      expect(await vatOn(SECOND_FROM)).toBe(9_400_000_000);
    } finally {
      await cancelStoredRows([FIRST_FROM, SECOND_FROM]);
    }
  });

  test("부가세율 소수 넷째 자리를 넘는 값은 칸 오류 · 이력 행 그대로", async ({ page }) => {
    try {
      await loginAsAdmin(page);
      await page.goto(`/admin/settings?group=${encodeURIComponent("세율")}`);
      const rowsBefore = await vatGroup(page).getByRole("row").count();

      await addVatRow(page, ODD_FROM, "0.99999999999999");
      // 저장 거부는 추가 줄 안의 한 줄로 보인다(서버 스키마 문구 그대로).
      await expect(vatGroup(page).getByText("저장 실패 · 소수 넷째 자리까지만 가능 · 값 확인", { exact: true })).toBeVisible();

      await page.reload();
      await expect(vatGroup(page).getByRole("row")).toHaveCount(rowsBefore);
      await expect(vatRow(page, ODD_FROM)).toHaveCount(0);
    } finally {
      await cancelStoredRows([ODD_FROM]);
    }
  });
});
