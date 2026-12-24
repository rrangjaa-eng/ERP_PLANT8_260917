import { randomUUID } from "node:crypto";
import { test, expect, type Browser, type Locator, type Page } from "@/test/e2e/helpers/test";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { createRole, DEFAULT_ROLE_ID, SYSADMIN_ROLE_ID } from "@/domain/permissions/roles";
import { setPermissionCell, setVisibilityCell } from "@/domain/permissions/matrix";
import { setRoleArchived } from "@/repositories/roles";
import { previewRoute, rejectDocument } from "@/domain/approvals";
import { LEAVE_DOCUMENT_KIND, listMyLeave, submitLeave } from "@/domain/leave";
import { listPeople, registerPerson, setHireDate, setResignationDate } from "@/domain/people";
import { createOrgUnit, createTeam } from "@/domain/org";
import { getSettingValue } from "@/domain/settings/registry";
import { LEAVE_ANNUAL_DAYS } from "@/domain/settings/keys";
import { seoulDateToUtcDate } from "@/lib/dates";
import { generateHolidayRules } from "@/domain/holidays/rules";
import { DEFAULT_HALF_PERIOD, formatLeaveDays, type LeaveKind } from "@/domain/leave/days";
import {
  allocateLeave,
  annualGrantQuarters,
  balanceFiscalYears,
  buildLeaveGrants,
  formatBalanceLines,
  formatBalanceRow,
  requestBalanceOf,
  summarizeLeaveBalance,
} from "@/domain/leave/balance";
import { createFixtureUser } from "./fixtures";
import { leaveWeekdayRange, onStableSeoulDay } from "./leave-dates";
import { delayServerActions, makePerson as makeLeavePerson, setupLeaveOrg, type Person as LeavePerson } from "./leave-org";
import { makeDelegatedRole } from "../integration/admin-cap-fixtures";
import { visibleBox } from "./helpers/measure";

// 04.1-06 Task 1(S1 · S10 · A1 · A4): 계정 그룹 「연차」 → `/leave` 잔고 줄 · 상태 그룹 · 연도 규칙(D6).
// 잔고를 단언하는 사례는 이 스펙이 만든 전용 사용자(입사일 없음 · 신청 기록 없음)만 쓴다(CEO-15). 연도 · 날짜는
// onStableSeoulDay가 준 오늘에서 계산하고, 신청 날짜는 leaveWeekdayRange(오늘, {week 10~20})로만 만든다
// (Codex HIGH 06). 기대 잔고 문자열은 04.1-03 순수 함수로 같은 입력에서 만든다 — 숫자를 스펙에 적지 않는다.

async function login(browser: Browser, baseURL: string | undefined, creds: { email: string; password: string }): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("이메일").fill(creds.email);
  await page.getByLabel("비밀번호").fill(creds.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
  return page;
}

// PC 사용자 메뉴 항목 — 「알림함 N」의 건수는 다른 스펙의 알림에 따라 달라 이름만 본다.
async function userMenuItems(page: Page, userName: string): Promise<string[]> {
  await page.getByRole("button", { name: new RegExp(`^${userName}`) }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  const texts = await page.getByRole("menuitem").allTextContents();
  return texts.map((text) => text.trim().replace(/^알림함( \d+\+?)?$/, "알림함"));
}

function yearOf(today: string): number {
  return Number(today.slice(0, 4));
}

// 스펙 기대 잔고 줄 — 페이지와 같은 순수 함수 경로(buildLeaveGrants → allocateLeave → summarizeLeaveBalance →
// formatBalanceLines)를 같은 입력(입사일 · 오늘 · 신청 없음 · 조정 없음)으로.
async function expectedBalance(hireDate: string | null, today: string) {
  const year = yearOf(today);
  const years = balanceFiscalYears(hireDate, year);
  const annualDaysByYear: Record<number, number> = {};
  for (const y of years) annualDaysByYear[y] = await getSettingValue(LEAVE_ANNUAL_DAYS, { asOf: seoulDateToUtcDate(`${y}-01-01`) });
  const grants = buildLeaveGrants({ hireDate, resignationDate: null, fiscalYears: years, annualDaysByYear, adjustments: [], asOf: today });
  const summary = summarizeLeaveBalance({ fiscalYear: year, asOf: today, hireDate, grants, allocations: allocateLeave(grants, []) });
  return { summary, lines: formatBalanceLines(summary).map((line) => line.text), annualDays: annualDaysByYear[year] ?? 0 };
}

function balanceLines(page: Page) {
  return page.getByTestId("leave-balance").locator("p");
}

// DOM 감사 #4(UI-SPEC Typography): 잔고·일수 숫자는 700 — `일` 앞 숫자 토막이 굵은 요소로 따로 있다.
async function expectDayNumbersBold(scope: Locator, expected: string[]): Promise<void> {
  const numbers = scope.locator("b");
  await expect(numbers).toHaveText(expected);
  for (const weight of await numbers.evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).fontWeight))) {
    expect(weight).toBe("700");
  }
}

// 이 스펙 전용 기안자의 신청 두 건 — 하나는 팀장이 반려, 하나는 결재 중.
async function submitTwo(drafter: Viewer, teamLead: Viewer, today: string): Promise<void> {
  const rejected = await submitLeave(drafter, { kind: "full_day", half: "", ...leaveWeekdayRange(today, { week: 10, weekdays: 2 }) });
  await rejectDocument(teamLead, { instanceId: rejected.instanceId, expectedVersion: rejected.version, reason: "일정 겹침" });
  await submitLeave(drafter, { kind: "full_day", half: "", ...leaveWeekdayRange(today, { week: 11, weekdays: 2 }) });
}

async function groupHeaders(page: Page): Promise<string[]> {
  return (await page.locator("tbody tr td[colspan]").allTextContents()).map((text) => text.trim()).filter((text) => ["결재 중", "반려", "승인", "회수"].includes(text));
}

test.describe("연차 목록 /leave (04.1-06 Task 1 · S1 · S10)", () => {
  test("전용 사용자: PC 사용자 메뉴 「연차」 → 첫해 목록 — 부제 한 자리 · 잔고 두 줄 · EMPTY · 머리 1차 없음", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const year = yearOf(today);
      const org = await setupLeaveOrg(today);
      const page = await login(browser, baseURL, org.drafter);

      expect(await userMenuItems(page, org.drafter.name)).toEqual(["알림함", "내 정보", "연차", "로그아웃"]);
      await page.getByRole("menuitem", { name: "연차" }).click();
      await expect(page).toHaveURL(/\/leave$/);

      await expect(page.getByText(`${year} 회계연도`, { exact: true })).toBeVisible();
      await expect(page.getByRole("combobox", { name: "연도" })).toHaveCount(0);
      const expected = await expectedBalance(null, today);
      await expect(balanceLines(page)).toHaveText([
        `연차 ${formatLeaveDays(expected.annualDays * 4)} · 사용 0일 · 결재 중 0일 · 남음 ${formatLeaveDays(expected.annualDays * 4)}`,
        "월차 계산 불가 · 입사일 없음",
      ]);
      const annual = formatLeaveDays(expected.annualDays * 4).replace("일", "");
      await expectDayNumbersBold(page.getByTestId("leave-balance"), [annual, "0", "0", annual]);
      await expect(page.getByText("신청한 연차가 없습니다", { exact: true })).toBeVisible();
      // 머리 1차는 없고 EMPTY 3차 하나만 — 연도는 EMPTY에 쓰지 않는다(#6).
      await expect(page.getByRole("link", { name: "연차 신청" })).toHaveCount(1);
      await expect(page.getByRole("link", { name: "연차 신청" })).toHaveAttribute("href", "/leave/new");
      await expect(page.getByText("신청한 연차가 없습니다", { exact: true }).locator("..")).not.toContainText(String(year));
      await page.context().close();
    });
  });

  test("신청 두 건(반려 · 결재 중): 그룹 머리글 `결재 중` → `반려` · 합계 행 없음 · 연도 select 없음", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      await submitTwo(org.drafter.viewer, org.teamLead.viewer, today);
      const page = await login(browser, baseURL, org.drafter);
      await page.goto("/leave");

      const table = page.getByRole("table", { name: "내 연차" });
      await expect(table).toBeVisible();
      expect(await groupHeaders(page)).toEqual(["결재 중", "반려"]);
      await expect(table.locator("tfoot")).toHaveCount(0);
      await expect(page.getByRole("main")).not.toContainText("합계");
      await expect(page.getByRole("combobox", { name: "연도" })).toHaveCount(0);
      // 행 전체가 문서 링크 — 종류 · 기간 칸이 /leave/[id]로 간다.
      const pending = leaveWeekdayRange(today, { week: 11, weekdays: 2 });
      const link = table.getByRole("link", { name: `종일 ${pending.startDate.slice(5)} ~ ${pending.endDate.slice(5)}` });
      await expect(link).toHaveAttribute("href", /^\/leave\/[0-9a-f-]{36}$/);
      // 신청이 있으면 머리 1차 `연차 신청`이 있다.
      await expect(page.getByRole("link", { name: "연차 신청" })).toHaveCount(1);
      await page.context().close();
    });
  });

  test("연도 규칙(D6): 지난해는 그대로 EMPTY `올해 보기` · 옵션 둘 · 부제 없음, 미래 · 형식 오류 · 범위 밖은 올해", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const year = yearOf(today);
      const org = await setupLeaveOrg(today);
      await submitTwo(org.drafter.viewer, org.teamLead.viewer, today);
      const page = await login(browser, baseURL, org.drafter);

      await page.goto(`/leave?year=${year - 1}`);
      await expect(page.getByText("신청한 연차가 없습니다", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "올해 보기" })).toHaveAttribute("href", "/leave");
      const select = page.getByRole("combobox", { name: "연도" });
      await expect(select).toHaveValue(String(year - 1));
      const options = (await select.locator("option").allTextContents()).filter((label) => label !== "—");
      expect([...options].sort()).toEqual([String(year - 1), String(year)]);
      await expect(page.getByText(`${year - 1} 회계연도`, { exact: true })).toHaveCount(0);
      await expect(page.getByText(`${year} 회계연도`, { exact: true })).toHaveCount(0);

      for (const raw of [String(year + 1), "abc", "1999"]) {
        await page.goto(`/leave?year=${raw}`);
        await expect(page.getByText(`${year} 회계연도`, { exact: true })).toBeVisible();
        await expect(page.getByRole("combobox", { name: "연도" })).toHaveCount(0);
        expect(await groupHeaders(page)).toEqual(["결재 중", "반려"]);
      }
      await page.context().close();
    });
  });

  test("다음 해 신청(사용자 결정 2026-09-29): 연말에 낸 다음 해 신청이 있으면 연도 select 위 끝이 다음 해이고 ?year로 그 신청을 본다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const next = yearOf(today) + 1;
      // 다음 해 1월 둘째 주의 첫 평일(설 · 신정과 겹치지 않는다).
      const day = [5, 6, 7, 8, 9].find((d) => { const w = new Date(Date.UTC(next, 0, d)).getUTCDay(); return w >= 1 && w <= 5; }) ?? 5;
      const date = `${next}-01-${String(day).padStart(2, "0")}`;
      const org = await setupLeaveOrg(today);
      await submitLeave(org.drafter.viewer, { kind: "full_day", half: "", startDate: date, endDate: date });
      const page = await login(browser, baseURL, org.drafter);

      await page.goto("/leave");
      const select = page.getByRole("combobox", { name: "연도" });
      await expect(select).toHaveValue(String(next - 1));
      expect(await select.locator("option").allTextContents()).toEqual(expect.arrayContaining([String(next), String(next - 1)]));

      await page.goto(`/leave?year=${next}`);
      await expect(select).toHaveValue(String(next));
      expect(await groupHeaders(page)).toEqual(["결재 중"]);
      // 올해와 다른 해의 기간은 ISO(DOM 감사 #5 · UI-SPEC Typography).
      await expect(page.getByRole("link", { name: new RegExp(`종일 ${date}`) })).toBeVisible();
      await page.context().close();
    });
  });

  test("입사 다음 해 사용자(11:43 · R1/D5): 연차 줄은 비례 부여, 월차 줄은 따로, 두 남음의 합은 어디에도 없다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const year = yearOf(today);
      const hireDate = `${year - 1}-10-01`;
      const org = await setupLeaveOrg(today);
      await setHireDate(SYSTEM_VIEWER, org.drafter.viewer.id, hireDate);
      const page = await login(browser, baseURL, org.drafter);
      await page.goto("/leave");

      const annualDays = await getSettingValue(LEAVE_ANNUAL_DAYS, { asOf: seoulDateToUtcDate(`${year}-01-01`) });
      const p = formatLeaveDays(annualGrantQuarters({ fiscalYear: year, hireDate, resignationDate: null, annualDays }));
      const expected = await expectedBalance(hireDate, today);
      expect(expected.lines[0]).toBe(`연차 ${p} · 사용 0일 · 결재 중 0일 · 남음 ${p}`);
      await expect(balanceLines(page)).toHaveText([`연차 ${p} · 사용 0일 · 결재 중 0일 · 남음 ${p}`, expected.lines[1] ?? ""]);
      await expect(balanceLines(page).nth(1)).toHaveText(new RegExp(`^월차 적립 .* · ${year}-12-31 소멸$`));
      const monthly = expected.summary.monthly;
      if (monthly?.status !== "active") throw new Error("월차 줄이 있어야 한다(입사 다음 해)");
      const total = formatLeaveDays(expected.summary.annual.remainingQuarters + monthly.remainingQuarters);
      await expect(page.getByRole("main")).not.toContainText(`남음 ${total}`);
      await page.context().close();
    });
  });

  test("입사일 = 오늘(D4): 근속 첫 1년 · 적립 0이어도 월차 줄이 있다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      await setHireDate(SYSTEM_VIEWER, org.drafter.viewer.id, today);
      const page = await login(browser, baseURL, org.drafter);
      await page.goto("/leave");

      const expected = await expectedBalance(today, today);
      expect(expected.lines[1]).toMatch(/^월차 적립 0일 · /);
      await expect(balanceLines(page)).toHaveText(expected.lines);
      await page.context().close();
    });
  });

  // 07.2-04 PU14(D-7265): 본인 연차 화면에는 `법정 대비`가 없다 — 퇴직 줄이 있는 본인(퇴직 예정 연도)이어도.
  test("[07.2-04 PU14] 본인 /leave DOM에 `법정 대비` 0 — 퇴직 줄이 있어도", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const year = yearOf(today);
      const me = await createFixtureUser({ roleId: SYSADMIN_ROLE_ID });
      const person = (await listPeople(SYSTEM_VIEWER)).find((candidate) => candidate.email === me.email);
      if (!person) throw new Error("만든 사람이 목록에 없다");
      await setHireDate(SYSTEM_VIEWER, person.id, `${year - 4}-03-02`);
      await setResignationDate(SYSTEM_VIEWER, person.id, `${year}-12-31`);
      const page = await login(browser, baseURL, me);
      await page.goto("/leave");
      await expect(balanceLines(page).first()).toHaveText(/^퇴직 /);
      expect(await page.content()).not.toContain("법정 대비");
      await page.context().close();
    });
  });

  test("PC 사용자 메뉴 순서(Codex MEDIUM): 관리자도 알림함 · 내 정보 · 연차 · 로그아웃(관리는 레일)", async ({ browser, baseURL }) => {
    const page = await login(browser, baseURL, await createFixtureUser({ roleId: SYSADMIN_ROLE_ID }));
    expect(await userMenuItems(page, "E2E Admin")).toEqual(["알림함", "내 정보", "연차", "로그아웃"]);
    await page.context().close();
  });

  test("권한(CX-R5 · T-04.1-34): view만 있으면 `연차 신청`이 어디에도 없고, view가 없으면 항목이 없고 /leave는 404", async ({ browser, baseURL }) => {
    const suffix = randomUUID().slice(0, 8);
    const viewOnly = await createRole(SYSTEM_VIEWER, { name: `E2E 연차보기 ${suffix}` });
    const none = await createRole(SYSTEM_VIEWER, { name: `E2E 연차없음 ${suffix}` });
    try {
      await setPermissionCell(SYSTEM_VIEWER, { roleId: viewOnly.id, menu: "leave", action: "view", allowed: true });

      const viewer = await login(browser, baseURL, await createFixtureUser({ roleId: viewOnly.id }));
      await viewer.goto("/leave");
      await expect(viewer.getByText("신청한 연차가 없습니다", { exact: true })).toBeVisible();
      await expect(viewer.getByRole("link", { name: "연차 신청" })).toHaveCount(0);
      await expect(viewer.getByRole("button", { name: "연차 신청" })).toHaveCount(0);
      await viewer.context().close();

      // 양성 대조 — write가 있는 전용 사용자의 EMPTY에는 3차 `연차 신청`이 있다.
      const writer = await login(browser, baseURL, await createFixtureUser({ roleId: DEFAULT_ROLE_ID }));
      await writer.goto("/leave");
      await expect(writer.getByRole("link", { name: "연차 신청" })).toHaveCount(1);
      await writer.context().close();

      const blocked = await login(browser, baseURL, await createFixtureUser({ roleId: none.id }));
      expect(await userMenuItems(blocked, "E2E Employee")).toEqual(["알림함", "내 정보", "로그아웃"]);
      expect((await blocked.goto("/leave"))?.status()).toBe(404);
      await blocked.context().close();
    } finally {
      await setRoleArchived(SYSTEM_VIEWER, viewOnly.id, true);
      await setRoleArchived(SYSTEM_VIEWER, none.id, true);
    }
  });
});

// ── 04.1-06 Task 2: 신청 폼(S2) ─────────────────────────────────────────────────────────────────────────

// 신청 창 잔고 행 기대값 — 페이지(previewLeaveBalance)와 같은 순수 함수 경로(buildLeaveGrants → allocateLeave →
// requestBalanceOf → formatBalanceRow)를 같은 입력(입사일 · 오늘 · 다른 신청 없음 · 이 신청)으로.
async function expectedRow(hireDate: string | null, today: string, request: { startDate: string; quarters: number }, kind: LeaveKind) {
  const year = yearOf(request.startDate);
  const years = balanceFiscalYears(hireDate, year);
  const annualDaysByYear: Record<number, number> = {};
  for (const y of years) annualDaysByYear[y] = await getSettingValue(LEAVE_ANNUAL_DAYS, { asOf: seoulDateToUtcDate(`${y}-01-01`) });
  const grants = buildLeaveGrants({ hireDate, resignationDate: null, fiscalYears: years, annualDaysByYear, adjustments: [], asOf: today });
  const allocations = allocateLeave(grants, [{ id: "~preview", startDate: request.startDate, quarters: request.quarters, status: "pending" }]);
  const summary = summarizeLeaveBalance({ fiscalYear: year, asOf: today, hireDate, grants, allocations });
  const row = requestBalanceOf(summary, allocations, "~preview");
  return { row, lines: (formatBalanceRow(row, kind) ?? []).map((line) => line.text), annualDays: annualDaysByYear[year] ?? 0 };
}

function form(page: Page) {
  return page.locator("form#leave-form");
}

function balanceRow(page: Page) {
  return page.getByTestId("leave-balance-row").locator("span");
}

function routeLine(page: Page) {
  return page.getByTestId("approval-route-line");
}

async function openForm(browser: Browser, baseURL: string | undefined, person: { email: string; password: string }): Promise<Page> {
  const page = await login(browser, baseURL, person);
  await page.goto("/leave/new");
  await expect(page.getByLabel("종류")).toHaveValue("full_day");
  // 하이드레이션 전에 채운 입력은 버려진다 — 마운트 미리보기의 결재선 한 줄이 뜬 뒤(= 하이드레이션 끝) 입력한다.
  await expect(page.getByTestId("approval-route-line")).toBeVisible();
  return page;
}

async function fillRange(page: Page, range: { startDate: string; endDate: string }): Promise<void> {
  await page.getByLabel("시작일").fill(range.startDate);
  await page.getByLabel("종료일").fill(range.endDate);
}

async function myLeaveCount(viewer: Viewer, year: number): Promise<number> {
  return (await listMyLeave(viewer, { fiscalYear: year })).length;
}

// 결재선 이름 사례(C-07) — 사례마다 고유 이름의 기안자 · 전용 팀장을 도메인 registerPerson으로 만든다.
async function namedOrg(today: string, drafterRoleId: string) {
  const suffix = randomUUID().slice(0, 6);
  const orgUnit = await createOrgUnit(SYSTEM_VIEWER, { name: `E2E이름본부-${suffix}` });
  const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: orgUnit.id, name: `E2E이름팀-${suffix}` });
  const effectiveFrom = `${today.slice(0, 4)}-01-01`;
  const make = async (prefix: string, roleId: string) => {
    const name = `${prefix}${randomUUID().slice(0, 8)}`;
    const email = `e2e-route-${randomUUID()}@example.test`;
    const { userId, tempPassword } = await registerPerson(SYSTEM_VIEWER, { name, email, roleId, teamId: team.id, effectiveFrom });
    return { name, email, password: tempPassword, viewer: { id: userId, roleId } as Viewer };
  };
  return { drafter: await make("이름기안", drafterRoleId), lead: await make("이름팀장", "role-team-lead") };
}

test.describe("연차 신청 폼 /leave/new (04.1-06 Task 2 · S2)", () => {
  // 06.5-08(D-6514 · UI-SPEC V10): page 배치 폼 안 `KvList`(폼의 첫 자식이 아닌 `dl`)는 위 선 `--line-w`(1px) `--border-row` + 선 아래 `--s-3`. 폼 밖 `KvList`(연차 문서 화면)는 선이 없다.
  for (const width of [1280, 375]) {
    test(`폼 안 KvList 위 선 · 간격(${width}) — border-top 1px --border-row · padding-top --s-3, 폼 밖 KvList는 선 0`, async ({ browser, baseURL }) => {
      await onStableSeoulDay(async (today) => {
        const org = await setupLeaveOrg(today);
        const page = await openForm(browser, baseURL, org.drafter);
        await page.setViewportSize({ width, height: 900 });
        const tokens = await page.evaluate(() => {
          const probe = document.createElement("div");
          probe.style.cssText = "border-top: 1px solid var(--border-row); padding-top: var(--s-3);";
          document.body.append(probe);
          const style = getComputedStyle(probe);
          const result = { color: style.borderTopColor, padding: style.paddingTop };
          probe.remove();
          return result;
        });
        const dl = form(page).locator(":scope > dl").first();
        await expect(dl).toBeVisible();
        const measured = await dl.evaluate((element) => {
          const style = getComputedStyle(element);
          return { width: style.borderTopWidth, color: style.borderTopColor, padding: style.paddingTop, first: element.parentElement?.firstElementChild === element };
        });
        expect(measured.first).toBe(false);
        expect(measured.width).toBe("1px");
        expect(measured.color).toBe(tokens.color);
        expect(measured.padding).toBe(tokens.padding);
        await page.context().close();

        const range = leaveWeekdayRange(today, { week: 12, weekdays: 2 });
        const submitted = await submitLeave(org.drafter.viewer, { kind: "full_day", half: "", ...range });
        const detail = await login(browser, baseURL, org.drafter);
        await detail.setViewportSize({ width, height: 900 });
        await detail.goto(`/leave/${submitted.leaveId}`);
        const outside = detail.locator("main dl").first();
        await expect(outside).toBeVisible();
        expect(await outside.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe("0px");
        await detail.context().close();
      });
    });
  }

  test("종일 영업일 6일: 힌트 `휴일 N일 제외`(주말 + 공휴일) · 잔고 행 `이번 신청 6일` 한 자리 · 결재선 한 줄", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      const range = leaveWeekdayRange(today, { week: 12, weekdays: 6 });
      await fillRange(page, range);

      // 구간 달력 일수 − 영업일 6 = 주말 + 공휴일 수(해마다 다름).
      const span = (Date.parse(`${range.endDate}T00:00:00Z`) - Date.parse(`${range.startDate}T00:00:00Z`)) / 86_400_000 + 1;
      const offDays = span - 6;
      await expect(form(page).getByText(`휴일 ${offDays}일 제외`, { exact: true })).toBeVisible();
      await expectDayNumbersBold(page.getByTestId("leave-days-hint"), [String(offDays)]);
      const expected = await expectedRow(null, today, { startDate: range.startDate, quarters: 24 }, "full_day");
      await expect(balanceRow(page)).toHaveText(expected.lines);
      await expectDayNumbersBold(page.getByTestId("leave-balance-row"), [formatLeaveDays(expected.annualDays * 4).replace("일", ""), "0", "6"]);
      expect(expected.lines[0]).toBe(`연차 남음 ${formatLeaveDays(expected.annualDays * 4)} · 결재 중 0일 · 이번 신청 6일`);
      expect(((await form(page).innerText()).match(/이번 신청/g) ?? []).length).toBe(1);
      await expect(routeLine(page)).toHaveText(new RegExp(`^${org.drafter.name} → .* · 결재 규칙$`));
      // 단계 사이 화살표도 읽힌다 — 보조 기술이 단계를 구분 없이 이어 읽지 않게(DOM 감사 #9 · SYSTEM §10 읽기 순서).
      await expect(routeLine(page).locator('[aria-hidden="true"]')).toHaveCount(0);
      await page.context().close();
    });
  });

  test("공휴일 반차(확정 K-D1): 공휴일을 고르면 막힘 줄 `휴일 · ` · 3차 `다른 날 고르기`로 1차가 꺼지고, 평일로 바꾸면 풀린다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      const year = Number(today.slice(0, 4));
      // 서버 후보 생성과 같은 규칙에서 대체일이 아니고 월~금인 첫 공휴일(해마다 다름).
      const holiday = generateHolidayRules(year).find((rule) => {
        const weekday = new Date(`${rule.date}T00:00:00Z`).getUTCDay();
        return rule.kind !== "substitute" && weekday >= 1 && weekday <= 5;
      });
      if (!holiday) throw new Error(`${year}년 월~금 공휴일 없음`);
      const primary = page.getByRole("button", { name: /^연차 신청/ });
      await page.getByLabel("종류").selectOption({ label: "반차" });
      await page.getByLabel("날짜").fill(holiday.date);

      await expect(page.locator("#leave-blocked")).toHaveText("휴일 · ");
      await expect(primary).toBeDisabled();
      await page.getByRole("button", { name: "다른 날 고르기" }).click();
      await expect(page.getByLabel("날짜")).toBeFocused();

      await page.getByLabel("날짜").fill(leaveWeekdayRange(today, { week: 19, weekdays: 1 }).startDate);
      await expect(page.locator("#leave-blocked")).toHaveCount(0);
      await expect(primary).toBeEnabled();
      await page.context().close();
    });
  });

  test("날짜 전(DOM 감사 #2 · UI-SPEC S2 계산 전): 잔고 행 `연차 남음 · 결재 중`이 먼저 있고, 평일 하루를 골라도 1차가 움직이지 않는다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      const annual = formatLeaveDays((await expectedBalance(null, today)).annualDays * 4);
      await expect(balanceRow(page)).toHaveText([`연차 남음 ${annual} · 결재 중 0일`]);
      const primary = page.getByRole("button", { name: /^연차 신청/ });
      const before = await visibleBox(primary);

      await page.getByLabel("시작일").fill(leaveWeekdayRange(today, { week: 15, weekdays: 1 }).startDate);
      await expect(balanceRow(page)).toHaveText([`연차 남음 ${annual} · 결재 중 0일 · 이번 신청 1일`]);
      const after = await visibleBox(primary);
      if (!before || !after) throw new Error("1차 버튼 상자 없음");
      expect(after.y).toBe(before.y);
      await page.context().close();
    });
  });

  test("신청 성공(DOM 감사 #3 · UI-SPEC S2): 문서 화면으로 옮긴 뒤 토스트 `연차 신청 · 결재 요청됨 → 담당`이 보이고, 닫히면 주소에서 표시가 빠진다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      await page.getByLabel("시작일").fill(leaveWeekdayRange(today, { week: 16, weekdays: 1 }).startDate);
      await expect(balanceRow(page).first()).toHaveText(/ · 이번 신청 1일$/);
      await page.getByRole("button", { name: /^연차 신청/ }).click();

      await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}\?submitted=1$/);
      const toast = page.getByRole("status").filter({ hasText: "연차 신청 · " });
      await expect(toast).toHaveText(`연차 신청 · 결재 요청됨 → ${org.teamLead.name}`);
      // 4초 뒤 스스로 닫히면(§7-6) 주소에서 표시를 떼어 새로 고침이 토스트를 다시 띄우지 않는다.
      await expect(toast).toHaveCount(0, { timeout: 8000 });
      await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
      await page.reload();
      await expect(page.getByRole("status").filter({ hasText: "연차 신청 · " })).toHaveCount(0);
      await page.context().close();
    });
  });

  test("입사 다음 해(11:43 · R1/D5): 잔고 행이 연차 남음 · 월차 남음을 따로 보이고 합은 없다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const year = yearOf(today);
      const hireDate = `${year - 1}-10-01`;
      const org = await setupLeaveOrg(today);
      await setHireDate(SYSTEM_VIEWER, org.drafter.viewer.id, hireDate);
      const page = await openForm(browser, baseURL, org.drafter);
      const range = leaveWeekdayRange(today, { week: 13, weekdays: 6 });
      await fillRange(page, range);

      const annualDays = await getSettingValue(LEAVE_ANNUAL_DAYS, { asOf: seoulDateToUtcDate(`${year}-01-01`) });
      const p = formatLeaveDays(annualGrantQuarters({ fiscalYear: year, hireDate, resignationDate: null, annualDays }));
      const expected = await expectedRow(hireDate, today, { startDate: range.startDate, quarters: 24 }, "full_day");
      await expect(balanceRow(page)).toHaveText(expected.lines);
      await expect(balanceRow(page).first()).toHaveText(new RegExp(`^연차 남음 ${p} · 월차 남음 .* · 결재 중 0일 · 이번 신청 6일$`));
      await expect(balanceRow(page).nth(1)).toHaveText(/^차감 예정 월차 .* · 연차 .*$/);
      const monthly = expected.row.monthlyRemaining ?? 0;
      await expect(form(page)).not.toContainText(`남음 ${formatLeaveDays(expected.row.annualRemaining + monthly)}`);
      await page.context().close();
    });
  });

  test("입사일 = 오늘(D4): 반차의 잔고 행에 `월차 남음 0일`이 있다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      await setHireDate(SYSTEM_VIEWER, org.drafter.viewer.id, today);
      const page = await openForm(browser, baseURL, org.drafter);
      await page.getByLabel("종류").selectOption({ label: "반차" });
      const range = leaveWeekdayRange(today, { week: 15, weekdays: 1 });
      await page.getByLabel("날짜").fill(range.startDate);

      const expected = await expectedRow(today, today, { startDate: range.startDate, quarters: 2 }, "half_day");
      expect(expected.lines[0]).toContain("월차 남음 0일");
      await expect(balanceRow(page)).toHaveText(expected.lines);
      await page.context().close();
    });
  });

  test("제어 기본값(T1): 종일로 열리고, 반차는 날짜 하나 + 시간 기본값 · 힌트 없음 · `이번 신청 0.5일`, 재택은 `재택 · 차감 없음` · 잔고 행 없음", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      const range = leaveWeekdayRange(today, { week: 20, weekdays: 1 });

      await page.getByLabel("종류").selectOption({ label: "반차" });
      await expect(page.getByLabel("시간")).toHaveValue(DEFAULT_HALF_PERIOD);
      await expect(page.getByLabel("종료일")).toHaveCount(0);
      await page.getByLabel("날짜").fill(range.startDate);
      await expect(balanceRow(page).first()).toHaveText(/ · 이번 신청 0\.5일$/);
      await expect(page.getByTestId("leave-days-hint")).toHaveCount(0);

      await page.getByLabel("종류").selectOption({ label: "재택" });
      await fillRange(page, range);
      await expect(page.getByTestId("leave-days-hint")).toHaveText("재택 · 차감 없음");
      await expect(page.getByTestId("leave-balance-row")).toHaveCount(0);
      await expect(routeLine(page)).toBeVisible();
      await page.context().close();
    });
  });

  test("잔여 초과: 경고만 보이고 1차는 켜져 있으며 신청된다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      const range = leaveWeekdayRange(today, { week: 14, weekdays: 16 });
      await fillRange(page, range);

      const expected = await expectedRow(null, today, { startDate: range.startDate, quarters: 64 }, "full_day");
      expect(expected.row.over).toBeGreaterThan(0);
      await expect(balanceRow(page)).toHaveText(expected.lines);
      await expect(balanceRow(page).last()).toHaveText(`잔여 초과 ${formatLeaveDays(expected.row.over)}`);
      const primary = page.getByRole("button", { name: /^연차 신청/ });
      await expect(primary).toBeEnabled();
      await primary.click();
      await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}\?submitted=1$/);
      await page.context().close();
    });
  });

  test("필수 막힘(T10): 날짜 없이 Ctrl+Enter면 `시작일 비어 있음 · 시작일 적기` · 3차가 시작일로 포커스", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      await page.getByLabel("종류").focus();
      await page.keyboard.press("Control+Enter");
      await expect(form(page).getByText("시작일 비어 있음 · 시작일 적기")).toBeVisible();
      await expect(page).toHaveURL(/\/leave\/new$/);
      await page.getByRole("button", { name: "시작일 적기" }).click();
      await expect(page.getByLabel("시작일")).toBeFocused();
      await page.context().close();
    });
  });

  test("종료일 자동 채움(T10 · #7): 시작일만 골라도 1차가 켜지고, 종료일을 지우면 다시 채워지며, Esc 확인은 `1칸`", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      const { startDate } = leaveWeekdayRange(today, { week: 17, weekdays: 1 });
      await page.getByLabel("시작일").fill(startDate);

      await expect(page.getByLabel("종료일")).toHaveValue(startDate);
      await expect(form(page).getByText("시작일 비어 있음")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^연차 신청/ })).toBeEnabled();
      await expect(balanceRow(page).first()).toHaveText(/ · 이번 신청 1일$/);
      await page.getByLabel("종료일").fill("");
      await expect(page.getByLabel("종료일")).toHaveValue(startDate);

      await page.keyboard.press("Escape");
      const dialog = page.getByRole("dialog", { name: "입력 버리기" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText("연차 신청 · 1칸", { exact: true })).toBeVisible();
      await page.context().close();
    });
  });

  test("입력 버리기: 비고를 적고 Esc → 확인 → /leave, 아무것도 안 적고 Esc → 바로 /leave", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      await page.getByLabel("비고").fill("가족 행사");
      await page.keyboard.press("Escape");
      const dialog = page.getByRole("dialog", { name: "입력 버리기" });
      await expect(dialog.getByText("연차 신청 · 1칸", { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "입력 버리기" }).click();
      await expect(page).toHaveURL(/\/leave$/);

      await page.goto("/leave/new");
      await expect(page.getByTestId("approval-route-line")).toBeVisible();
      await page.getByLabel("종류").focus();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/\/leave$/);
      await page.context().close();
    });
  });

  test("네트워크 실패(#24): `신청 실패 · 네트워크 · 다시 신청` · 입력 그대로 · 3차 `다시 신청`이 한 건을 만든다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      const range = leaveWeekdayRange(today, { week: 19, weekdays: 1 });
      await fillRange(page, range);
      await page.getByLabel("비고").fill("병원");
      await expect(balanceRow(page).first()).toHaveText(/ · 이번 신청 1일$/);
      const before = await myLeaveCount(org.drafter.viewer, yearOf(today));

      let aborted = false;
      await page.route("**/*", async (route) => {
        if (!aborted && route.request().method() === "POST" && route.request().headers()["next-action"]) {
          aborted = true;
          await route.abort();
          return;
        }
        await route.continue();
      });
      await page.getByRole("button", { name: /^연차 신청/ }).click();
      await expect(form(page).getByText("신청 실패 · 네트워크 ·")).toBeVisible();
      await expect(page.getByLabel("시작일")).toHaveValue(range.startDate);
      await expect(page.getByLabel("비고")).toHaveValue("병원");
      expect(await myLeaveCount(org.drafter.viewer, yearOf(today))).toBe(before);

      // 코드 검토 L2: 실패 뒤 고친 입력이 `다시 신청`에 그대로 실린다(옛 입력을 다시 보내지 않는다).
      await page.getByLabel("비고").fill("병원 진료");
      await page.getByRole("button", { name: "다시 신청" }).click();
      await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}\?submitted=1$/);
      await expect(page.getByText("병원 진료", { exact: true })).toBeVisible();
      expect(await myLeaveCount(org.drafter.viewer, yearOf(today))).toBe(before + 1);
      await page.context().close();
    });
  });

  test("결재선 투영(CX-R3 · C-07): approval.value가 숨은 계급 A는 단계 이름만, 양성 대조는 이름이 있다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const range = leaveWeekdayRange(today, { week: 16, weekdays: 2 });
      const roleA = await createRole(SYSTEM_VIEWER, { name: `E2E 결재선A ${randomUUID().slice(0, 8)}` });
      try {
        await setPermissionCell(SYSTEM_VIEWER, { roleId: roleA.id, menu: "leave", action: "view", allowed: true });
        await setPermissionCell(SYSTEM_VIEWER, { roleId: roleA.id, menu: "leave", action: "write", allowed: true });
        await setVisibilityCell(SYSTEM_VIEWER, { roleId: roleA.id, infoItem: "role.value", visible: true });
        const hidden = await namedOrg(today, roleA.id);
        const preview = await previewRoute(hidden.drafter.viewer, { kind: LEAVE_DOCUMENT_KIND });
        const labels = preview.steps.filter((step) => !step.skipped).map((step) => step.label ?? "");
        expect(labels.length).toBeGreaterThan(0);

        const page = await openForm(browser, baseURL, hidden.drafter);
        await fillRange(page, range);
        await expect(routeLine(page)).toHaveText(new RegExp(`^${labels.join(" → ")}`));
        await expect(form(page)).not.toContainText(hidden.drafter.name);
        await expect(form(page)).not.toContainText(hidden.lead.name);
        await page.context().close();

        const shown = await namedOrg(today, DEFAULT_ROLE_ID);
        const control = await openForm(browser, baseURL, shown.drafter);
        await fillRange(control, range);
        await expect(routeLine(control)).toHaveText(new RegExp(`^${shown.drafter.name} → `));
        await expect(routeLine(control)).toContainText(shown.lead.name);
        await control.context().close();
      } finally {
        await setRoleArchived(SYSTEM_VIEWER, roleA.id, true);
      }
    });
  });

  test("결재선 투영(CX2-02): approval.value · role.value가 둘 다 숨은 계급 B는 `1단 → 2단 …`, 이름 · 계급 이름 · 건너뜀 없음", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const range = leaveWeekdayRange(today, { week: 16, weekdays: 2 });
      const roleB = await createRole(SYSTEM_VIEWER, { name: `E2E 결재선B ${randomUUID().slice(0, 8)}` });
      try {
        await setPermissionCell(SYSTEM_VIEWER, { roleId: roleB.id, menu: "leave", action: "view", allowed: true });
        await setPermissionCell(SYSTEM_VIEWER, { roleId: roleB.id, menu: "leave", action: "write", allowed: true });
        const hidden = await namedOrg(today, roleB.id);
        const preview = await previewRoute(hidden.drafter.viewer, { kind: LEAVE_DOCUMENT_KIND });
        const labels = preview.steps.map((step) => step.label ?? "");
        expect(labels[0]).toBe("1단");

        const page = await openForm(browser, baseURL, hidden.drafter);
        await fillRange(page, range);
        await expect(routeLine(page)).toHaveText(new RegExp(`^${labels.join(" → ")}`));
        for (const hiddenText of [hidden.drafter.name, hidden.lead.name, "팀장", "건너뜀"]) {
          await expect(form(page)).not.toContainText(hiddenText);
        }
        await page.context().close();
      } finally {
        await setRoleArchived(SYSTEM_VIEWER, roleB.id, true);
      }
    });
  });

  test("미리보기 순서(CX-R4): 응답을 쥔 동안 다음 미리보기는 나가지 않고, 풀면 마지막 입력의 `이번 신청 3일`이다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await openForm(browser, baseURL, org.drafter);
      const one = leaveWeekdayRange(today, { week: 18, weekdays: 1 });
      await fillRange(page, one);
      await expect(balanceRow(page).first()).toHaveText(/ · 이번 신청 1일$/);

      let requests = 0;
      let responses = 0;
      page.on("request", (request) => {
        if (request.method() === "POST" && request.headers()["next-action"]) requests += 1;
      });
      page.on("response", (response) => {
        if (response.request().method() === "POST" && response.request().headers()["next-action"]) responses += 1;
      });
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let holding = true;
      await page.route("**/*", async (route) => {
        if (holding && route.request().method() === "POST" && route.request().headers()["next-action"]) {
          holding = false;
          const response = await route.fetch();
          await held;
          await route.fulfill({ response });
          return;
        }
        await route.continue();
      });

      await page.getByLabel("종료일").fill(leaveWeekdayRange(today, { week: 18, weekdays: 2 }).endDate);
      await page.getByLabel("종료일").fill(leaveWeekdayRange(today, { week: 18, weekdays: 3 }).endDate);
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
      expect(requests).toBe(1);

      release();
      await expect.poll(() => responses).toBeGreaterThanOrEqual(2);
      await expect.poll(() => responses === requests).toBe(true);
      await expect(balanceRow(page).first()).toHaveText(/ · 이번 신청 3일$/);
      await page.context().close();
    });
  });

  test("두 번 제출(CEO-12): Ctrl+Enter 두 번 · 빠른 두 번 클릭 모두 한 건, 제출 중 1차 `연차 신청…` · 2차 `취소` aria-disabled", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const year = yearOf(today);

      const page = await openForm(browser, baseURL, org.drafter);
      await fillRange(page, leaveWeekdayRange(today, { week: 10, weekdays: 1 }));
      await expect(balanceRow(page).first()).toHaveText(/ · 이번 신청 1일$/);
      const before = await myLeaveCount(org.drafter.viewer, year);
      await delayServerActions(page, 1500);
      await page.getByLabel("비고").focus();
      await page.keyboard.press("Control+Enter");
      await page.keyboard.press("Control+Enter");
      await expect(page.getByRole("button", { name: /^연차 신청/ })).toHaveText(/연차 신청…/);
      const cancel = page.getByRole("button", { name: /^취소/ });
      await expect(cancel).toHaveAttribute("aria-disabled", "true");
      // 코드 검토 L5(UX-06): 비활성 이유 = 제출 중인 1차 — 취소가 aria-describedby로 1차를 가리킨다.
      const primaryId = await page.getByRole("button", { name: /^연차 신청/ }).getAttribute("id");
      expect(primaryId).toBeTruthy();
      await expect(cancel).toHaveAttribute("aria-describedby", primaryId ?? "");
      expect(await cancel.getAttribute("disabled")).toBeNull();
      await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}\?submitted=1$/);
      expect(await myLeaveCount(org.drafter.viewer, year)).toBe(before + 1);
      await page.context().close();

      const second = await openForm(browser, baseURL, org.drafter);
      await fillRange(second, leaveWeekdayRange(today, { week: 11, weekdays: 1 }));
      await expect(balanceRow(second).first()).toHaveText(/ · 이번 신청 1일$/);
      await delayServerActions(second, 1500);
      await second.getByRole("button", { name: /^연차 신청/ }).dblclick();
      await expect(second).toHaveURL(/\/leave\/[0-9a-f-]{36}\?submitted=1$/);
      expect(await myLeaveCount(org.drafter.viewer, year)).toBe(before + 2);
      await second.context().close();
    });
  });

  test("다시 신청 모드(04.1-05 편차 · LOW-8): 같은 폼에 `취소 Esc` · Ctrl+Enter 두 번에 제출 요청 한 번", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const range = leaveWeekdayRange(today, { week: 20, weekdays: 2 });
      const rejected = await submitLeave(org.drafter.viewer, { kind: "full_day", half: "", ...range });
      await rejectDocument(org.teamLead.viewer, { instanceId: rejected.instanceId, expectedVersion: rejected.version, reason: "일정 겹침" });
      const page = await login(browser, baseURL, org.drafter);

      await page.goto(`/leave/${rejected.leaveId}`);
      await expect(page.getByRole("button", { name: /^취소 Esc/ })).toBeVisible();
      await page.getByLabel("비고").focus();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/\/leave$/);

      await page.goto(`/leave/${rejected.leaveId}`);
      await expect(balanceRow(page).first()).toHaveText(/ · 이번 신청 2일$/);
      let submits = 0;
      page.on("request", (request) => {
        if (request.method() === "POST" && request.headers()["next-action"]) submits += 1;
      });
      await delayServerActions(page, 1500);
      await page.getByLabel("비고").focus();
      await page.keyboard.press("Control+Enter");
      await page.keyboard.press("Control+Enter");
      await expect(page.getByRole("button", { name: /^연차 다시 신청/ })).toHaveText(/연차 다시 신청…/);
      await expect(page.getByRole("button", { name: /^취소/ })).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByRole("status").filter({ hasText: "연차 다시 신청 · " })).toBeVisible();
      expect(submits).toBe(1);
      await page.context().close();
    });
  });

  test("겹침(06.3 D-6313): 결재 중 종일과 같은 범위를 고르면 막힘 줄 · 1차 비활성 · role=status · 시작일 칸이 막힘 줄을 가리키고, 날짜를 바꾸면 풀린다 · 막힌 동안 잔고 행은 날짜 전 꼴(D-6318)", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const range = leaveWeekdayRange(today, { week: 17, weekdays: 2 });
      await submitLeave(org.drafter.viewer, { kind: "full_day", half: "", ...range });
      const page = await openForm(browser, baseURL, org.drafter);
      const primary = page.getByRole("button", { name: /^연차 신청/ });
      await fillRange(page, range);

      const [, month, day] = range.startDate.split("-").map(Number);
      await expect(page.locator("#leave-blocked")).toHaveText(`${month}월 ${day}일 종일 신청과 겹침 · `);
      await expect(page.locator("#leave-blocked")).toHaveAttribute("role", "status");
      await expect(balanceRow(page)).toHaveText([/^연차 남음 [\d.]+일(?: · 월차 남음 [\d.]+일)? · 결재 중 [\d.]+일$/]);
      await expect(page.getByTestId("leave-balance-row")).not.toContainText("이번 신청");
      await expect(primary).toBeDisabled();
      await expect(page.getByLabel("시작일")).toHaveAttribute("aria-describedby", /leave-blocked/);
      await page.getByRole("button", { name: "날짜 바꾸기" }).click();
      await expect(page.getByLabel("시작일")).toBeFocused();

      await fillRange(page, leaveWeekdayRange(today, { week: 18, weekdays: 2 }));
      await expect(page.locator("#leave-blocked")).toHaveCount(0);
      await expect(balanceRow(page).first()).toHaveText(/ · 이번 신청 2일$/);
      await expect(primary).toBeEnabled();
      await expect(page.getByLabel("시작일")).not.toHaveAttribute("aria-describedby", /leave-blocked/);
      await page.context().close();
    });
  });

  test("다시 신청 폼 겹침(06.3 리뷰 A6): 반려된 A 뒤 같은 범위로 B를 냈으면 A의 다시 신청 폼이 열자마자 막힌다 · 잔고 행 날짜 전 꼴(D-6318)", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const range = leaveWeekdayRange(today, { week: 22, weekdays: 2 });
      const rejected = await submitLeave(org.drafter.viewer, { kind: "full_day", half: "", ...range });
      await rejectDocument(org.teamLead.viewer, { instanceId: rejected.instanceId, expectedVersion: rejected.version, reason: "일정 겹침" });
      await submitLeave(org.drafter.viewer, { kind: "full_day", half: "", ...range });
      const page = await login(browser, baseURL, org.drafter);

      await page.goto(`/leave/${rejected.leaveId}`);
      const [, month, day] = range.startDate.split("-").map(Number);
      await expect(page.locator("#leave-blocked")).toHaveText(`${month}월 ${day}일 종일 신청과 겹침 · `);
      await expect(balanceRow(page)).toHaveText([/^연차 남음 [\d.]+일(?: · 월차 남음 [\d.]+일)? · 결재 중 [\d.]+일$/]);
      await expect(page.getByTestId("leave-balance-row")).not.toContainText("이번 신청");
      await expect(page.getByRole("button", { name: /^연차 다시 신청/ })).toBeDisabled();
      await page.context().close();
    });
  });
});


// ── 07.2-08 Task 3: 사람별 연차 잔여 「전체」(S20 · PU12 · DC-11) ────────────────────────────────────────────

// 경영관리 fixture 계급 — 사원(role-pm) 권한 · 정보 노출을 복사하고 admin.people 보기만 더한다(기본 시드 계급에는 권한을 켜지 않는다).
async function peopleAdminPerson(teamId: string, effectiveFrom: string): Promise<LeavePerson> {
  const roleId = await makeDelegatedRole({ name: "E2E경영관리", menus: [{ menu: "admin.people", action: "view" }] });
  return makeLeavePerson("경영관리", roleId, teamId, effectiveFrom);
}

function peopleTable(page: Page) {
  return page.getByRole("table", { name: "사람별 연차 잔여" });
}

function viewLinks(page: Page) {
  return page.getByRole("navigation", { name: "연차 보기" });
}

// 표 한 행(이름 칸이 그 이름 + 공백·끝인 보이는 행)의 보이는 칸 글자. 접두만 보면 `팀장38a4`가 다른 시험 계정 `팀장38a4xx`도 잡는다.
async function rowCells(page: Page, name: string): Promise<string[]> {
  const row = peopleTable(page).locator("tbody tr").filter({ visible: true }).filter({ has: page.getByRole("cell", { name: new RegExp(`^${name}(?:\\s|$)`) }) });
  await expect(row).toHaveCount(1);
  return (await row.locator("td").filter({ visible: true }).allTextContents()).map((text) => text.trim());
}

test.describe("사람별 연차 잔여 /leave?view=all (07.2-08 Task 3 · S20 · PU12)", () => {
  test("경영관리(admin.people 보기): `전체` 링크 1 · 활성 + 올해 퇴직자 · `월차 남음` 열 1 · 합산 열 0 · `{N}명` · 연도 바꾸면 숫자 바뀜", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const year = yearOf(today);
      const org = await setupLeaveOrg(today);
      const admin = await peopleAdminPerson(org.teamId, `${year}-01-01`);
      const veteran = await makeLeavePerson("작년입사", "role-pm", org.teamId, `${year}-01-01`);
      await setHireDate(SYSTEM_VIEWER, veteran.viewer.id, `${year - 1}-01-02`);
      const resigned = await makeLeavePerson("올해퇴직", "role-pm", org.teamId, `${year}-01-01`);
      await setResignationDate(SYSTEM_VIEWER, resigned.viewer.id, `${year}-01-01`);

      const page = await login(browser, baseURL, admin);
      await page.goto("/leave");
      const links = viewLinks(page);
      await expect(links.getByRole("link", { name: "전체" })).toHaveCount(1);
      await expect(links.getByRole("link", { name: "내 연차" })).toHaveAttribute("aria-current", "page");
      await links.getByRole("link", { name: "전체" }).click();
      await expect(page).toHaveURL(/\/leave\?view=all$/);
      await expect(viewLinks(page).getByRole("link", { name: "전체" })).toHaveAttribute("aria-current", "page");

      const table = peopleTable(page);
      await expect(table.locator("thead th").filter({ visible: true })).toHaveText(["이름", "팀", "부여", "사용", "결재 중", "남음", "월차 남음"]);
      await expect(table.locator("thead th").filter({ hasText: "월차 남음" })).toHaveCount(1);
      await expect(table.locator("thead th").filter({ hasText: /합|총/ })).toHaveCount(0);
      for (const person of [org.drafter, org.teamLead, admin, veteran, resigned]) {
        await expect(table.getByRole("cell", { name: new RegExp(`^${person.name}(?:\\s|$)`) })).toHaveCount(1);
      }
      await expect(table.getByRole("cell", { name: new RegExp(`^${resigned.name}(?:\\s|$)`) })).toHaveText(`${resigned.name} 퇴직`);
      const rowCount = await table.locator("tbody tr").filter({ visible: true }).count();
      await expect(page.getByText(/^\d+명$/)).toHaveText(`${rowCount}명`);

      const thisYearCells = await rowCells(page, veteran.name);
      await page.getByLabel("연도").selectOption(String(year - 1));
      await expect(page).toHaveURL(new RegExp(`/leave\\?view=all&year=${year - 1}$`));
      await expect(viewLinks(page).getByRole("link", { name: "전체" })).toHaveAttribute("aria-current", "page");
      await expect.poll(() => rowCells(page, veteran.name)).not.toEqual(thisYearCells);
      await page.context().close();
    });
  });

  test("팀장(seat-rules 팀장 자리): 행 전부 자기 팀 · 다른 팀 사람 0", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const other = await setupLeaveOrg(today);
      const page = await login(browser, baseURL, org.teamLead);
      await page.goto("/leave");
      await expect(viewLinks(page).getByRole("link", { name: "전체" })).toHaveCount(1);
      await page.goto("/leave?view=all");
      const table = peopleTable(page);
      const rows = table.locator("tbody tr").filter({ visible: true });
      await expect(rows).toHaveCount(4);
      for (const person of [org.drafter, org.teamLead, org.divisionHead, org.ceo]) {
        await expect(table.getByRole("cell", { name: new RegExp(`^${person.name}(?:\\s|$)`) })).toHaveCount(1);
      }
      await expect(table.getByRole("cell", { name: new RegExp(`^${other.drafter.name}(?:\\s|$)`) })).toHaveCount(0);
      const teams = new Set((await rows.locator("td:nth-child(2)").allTextContents()).map((text) => text.trim()));
      expect(teams.size).toBe(1);
      await expect(page.getByText(/^\d+명$/)).toHaveText("4명");
      await page.context().close();
    });
  });

  test("사람별 연차 잔여: 1280 미만(768 · 1024)에서 행을 눌러 시트를 열면 부여 · 결재 중 · 월차 남음이 보인다", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      const page = await login(browser, baseURL, org.teamLead);
      await page.goto("/leave?view=all");
      for (const width of [768, 1024]) {
        await page.setViewportSize({ width, height: 900 });
        const table = peopleTable(page);
        await expect(table.locator("thead th").filter({ hasText: "월차 남음" }).filter({ visible: true })).toHaveCount(0);
        await table.getByRole("button", { name: org.drafter.name }).click();
        const sheet = page.getByRole("dialog", { name: org.drafter.name });
        await expect(sheet).toBeVisible();
        for (const label of ["부여", "결재 중", "월차 남음"]) await expect(sheet.getByText(label, { exact: true })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
      }
      await page.context().close();
    });
  });

  test("대표 · 본부 책임자(기본 시드) · 사원(role-pm): `전체` 링크 DOM 0 · `/leave?view=all`은 404", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const org = await setupLeaveOrg(today);
      for (const person of [org.ceo, org.divisionHead, org.drafter]) {
        const page = await login(browser, baseURL, person);
        await page.goto("/leave");
        await expect(page.getByRole("heading", { name: "연차", exact: true })).toBeVisible();
        await expect(page.getByRole("link", { name: "전체" })).toHaveCount(0);
        const response = await page.goto("/leave?view=all");
        await expect(page.getByRole("heading", { name: "페이지 찾을 수 없음" })).toBeVisible();
        await expect(peopleTable(page)).toHaveCount(0);
        await expect(page.getByText(org.teamLead.name)).toHaveCount(0);
        // PR #368 리뷰 P2-1 ⑦: 보이는 글자만이 아니라 응답 원문(HTML + 스트리밍 RSC 페이로드)에도 남의 이름 · 잔여 숫자 0.
        const body = (await response?.text()) ?? "";
        expect(body).toContain("페이지 찾을 수 없음");
        for (const other of [org.drafter, org.teamLead, org.divisionHead, org.ceo].filter((candidate) => candidate !== person)) expect(body).not.toContain(other.name);
        expect(body).not.toContain("사람별 연차 잔여");
        expect(body).not.toMatch(/>-?\d+(\.\d+)?일</);
        await page.context().close();
      }
    });
  });

  test("대상 0명 연도: `조건에 맞는 사람이 없습니다` · `연도 바꾸기`", async ({ browser, baseURL }) => {
    await onStableSeoulDay(async (today) => {
      const year = yearOf(today);
      const org = await setupLeaveOrg(today);
      for (const person of [org.drafter, org.teamLead, org.divisionHead, org.ceo]) await setHireDate(SYSTEM_VIEWER, person.viewer.id, `${year}-01-01`);
      const page = await login(browser, baseURL, org.teamLead);
      await page.goto(`/leave?view=all&year=${year - 1}`);
      await expect(page.getByText("조건에 맞는 사람이 없습니다", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "연도 바꾸기" })).toHaveAttribute("href", "/leave?view=all");
      await expect(peopleTable(page)).toHaveCount(0);
      await page.context().close();
    });
  });
});
