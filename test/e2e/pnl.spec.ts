import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { test, expect, type Locator, type Page } from "@/test/e2e/helpers/test";
import { db } from "@/db/client";
import { projects, quoteLines, roles, users } from "@/db/schema";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { DEFAULT_ROLE_ID } from "@/domain/permissions/roles";
import { createOrgUnit, createTeam } from "@/domain/org";
import { createProject } from "@/domain/projects";
import { saveQuoteLines } from "@/domain/quotes/lines";
import { insertVendor } from "@/repositories/vendors";
import { firstSelectableSubcategory } from "@/test/support/quote-subcategory";
import { makePerson, teamIdByName } from "@/test/integration/approvals-fixtures";
import { testVendorAccount } from "@/test/integration/fixtures/expenses";
import { approvedExpenseWithEvidence } from "@/test/integration/fixtures/payments";
import { issueRevenue, linkCardUsage } from "@/test/integration/fixtures/settlements";
import { PNL_SEED_PERIOD, login, makeViewer, pnlBlock, pnlProject, projectWithConfirmedCost, setProjectStatus, tokenAsColor, valueOf, type Account } from "./project-pnl-helpers";
import { makeEvidenceViewer, orphanCurrentDocs } from "./pnl-evidence-helpers";
import { loginAsSysadmin } from "./row-actions-helpers";
import { checkPrinciples } from "./principles-check";
import { isStrict } from "./design-principles";

// 13-07(PL-03 목록 한 길) — `/pnl` 프로젝트별 손익 목록(UI-SPEC §S2). 계급은 이름이 아니라 권한으로 만든다(PL-07):
// A = pnl 보기 없음 · B = 손익 보기(pnl.amount 숨김) · C = B + pnl.amount · G = B에서 project.value만 숨김 · G+C = C에서 project.value만 숨김.
// B · C · G는 기획1팀 범위(viewScope team) — 범위 밖 프로젝트는 경영관리팀으로 옮긴다. 목록은 공유 DB라 `?q=`(이름 앞 표지)로 좁힌다.

type Seeded = { id: string; name: string };

// 주 행만 — 행 링크 표는 행마다 접힌 줄 <tr>(≥1024에서 숨음)이 함께 있다(dev-components.spec 선례).
const MAIN_ROW = "main table tbody tr:not([class*='collapsedRow'])";
const rowsOf = (page: Page) => page.locator(MAIN_ROW);
const rowWith = (page: Page, text: string) => page.locator(MAIN_ROW, { hasText: text });

/** 시드 프로젝트 이름을 `{표지} {라벨}-{난수}`로 — 검색은 표지만 싣는다(주소 · RSC 페이로드에 전체 이름이 들지 않게). */
async function taggedProject(tag: string, label: string): Promise<Seeded & { revisionId: string; lineId: string }> {
  const { fx, lineIds } = await pnlProject([{ itemName: "손익 목록 줄", unitPrice: 1_000_000, execution: 900_000 }]);
  const name = `${tag} ${label}-${randomUUID().slice(0, 6)}`;
  await db.update(projects).set({ name }).where(eq(projects.id, fx.projectId));
  return { id: fx.projectId, name, revisionId: fx.revisionId, lineId: lineIds[0] ?? "" };
}

/** 시드 프로젝트 이름을 표지로 바꾼다(이미 만든 프로젝트 — projectWithConfirmedCost 등). */
async function tagName(projectId: string, tag: string, label: string): Promise<string> {
  const name = `${tag} ${label}-${randomUUID().slice(0, 6)}`;
  await db.update(projects).set({ name }).where(eq(projects.id, projectId));
  return name;
}

/** 견적 줄 없는 갓 만든 프로젝트(빈 차수 1 — 결정 P17 · CEO-4). 기획1팀 · 시드 기간(올해와 겹침 — PNL_SEED_PERIOD). */
async function freshProject(tag: string, label: string, pm?: Awaited<ReturnType<typeof makePerson>>): Promise<Seeded> {
  const owner = pm ?? (await makePerson("새PM", DEFAULT_ROLE_ID, "기획1팀"));
  const client = await insertVendor(SYSTEM_VIEWER, { name: `새클라이언트-${randomUUID()}`, normalizedName: `새클라이언트-${randomUUID()}`, ...testVendorAccount() });
  const name = `${tag} ${label}-${randomUUID().slice(0, 6)}`;
  const project = await createProject(owner, {
    clientId: client.id,
    teamId: await teamIdByName("기획1팀"),
    pmUserId: owner.id,
    name,
    ...PNL_SEED_PERIOD,
  });
  return { id: project.id, name };
}

/** 머리글 글자로 칸을 찾는다 — 열이 폭 · 계급에 따라 접혀도 머리글 순서가 칸 순서다. */
async function cellOf(page: Page, row: Locator, header: string): Promise<Locator> {
  const headers = await page.locator("main table thead th").allTextContents();
  const index = headers.indexOf(header);
  if (index < 0) throw new Error(`머리글 없음: ${header} (${headers.join(" · ")})`);
  return row.locator("td").nth(index);
}

const totalsLine = (page: Page) => page.locator('main section[aria-label="합계"]');

/** 합계 줄 라벨 · 값 쌍(보이는 순서). */
async function totalsPairs(page: Page): Promise<[string, string][]> {
  return totalsLine(page)
    .locator("dl > div")
    .evaluateAll((nodes) => nodes.map((node) => [node.querySelector("dt")?.textContent ?? "", node.querySelector("dd")?.textContent ?? ""] as [string, string]));
}

const amount = (text: string) => Number(text.replace(/,/g, ""));

async function signIn(page: Page, account: Account) {
  await page.context().clearCookies();
  await login(page, account);
}

const B = () => makeEvidenceViewer({ viewScope: "team", hidden: ["pnl.amount"] });
const C = () => makeEvidenceViewer({ viewScope: "team" });

test.describe("손익 목록 S2 (13-07)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("B는 범위 안 행(프로젝트명 · 수익금 · 굳기)을 보고 범위 밖 이름은 페이지에 없다, 행 링크는 `/projects/{id}`", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const inside = await taggedProject(tag, "범위안");
    const outside = await taggedProject(tag, "범위밖");
    await db.update(projects).set({ teamId: await teamIdByName("경영관리팀") }).where(eq(projects.id, outside.id));

    await signIn(page, await B());
    expect((await page.goto(`/pnl?q=${tag}`))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "손익", exact: true })).toBeVisible();
    const row = rowWith(page, inside.name);
    await expect(row).toHaveCount(1);
    // 수익금 = 매출 기준(견적 1,000,000) − 확정 비용 0(실행가 900,000은 추정) — 결정 U2. 다른 금액 칸을 그리면 빨갛다.
    await expect(await cellOf(page, row, "수익금")).toHaveText("1,000,000");
    await expect(await cellOf(page, row, "굳기")).toHaveText("실행가 추정");
    await expect(row.getByRole("link", { name: inside.name })).toHaveAttribute("href", `/projects/${inside.id}`);
    await expect(rowsOf(page)).toHaveCount(1);
    expect(await page.locator('main a[href^="/pnl/"]').count()).toBe(0);
    const html = await page.content();
    expect(html.includes(outside.name)).toBe(false);
    expect(html.includes(outside.id)).toBe(false);
  });

  // 13-07 Task 2 — page-chrome 「화면 사용성 원칙」 순회에서 옮겼다: 기획 PM(A)은 이제 404라 원칙 검사가 목록을 재려면 손익 보기 계급이어야 한다.
  test("화면 사용성 원칙(막는 모드) — B 계급 `/pnl` 목록", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    await taggedProject(tag, "원칙");
    await signIn(page, await B());
    const routes = [`/pnl?q=${tag}`];
    const report = await checkPrinciples(page, routes, { strict: isStrict(process.env.DESIGN_PRINCIPLES_STRICT) });
    expect(report.map((entry) => entry.route)).toEqual(routes);
  });

  test("C의 행 링크는 `/pnl/{id}`", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const project = await taggedProject(tag, "근거");
    await signIn(page, await C());
    await page.goto(`/pnl?q=${tag}`);
    await expect(rowWith(page, project.name).getByRole("link", { name: project.name })).toHaveAttribute("href", `/pnl/${project.id}`);
  });

  test("A(pnl 보기 없음)는 `/pnl`이 404", async ({ page }) => {
    await signIn(page, await makeViewer({ pnl: false }));
    expect((await page.goto("/pnl"))?.status()).toBe(404);
  });

  test("시드 시스템 관리자는 `/pnl`에서 제목 「손익」과 표를 본다, `/pnl/reserves`는 여전히 리저브 대장", async ({ page }) => {
    // 기본 보기(올해)에 행이 있어야 표가 선다 — 다른 사례의 시드에 기대지 않고 올해 기간 프로젝트를 하나 만든다(13-08 SF-2).
    await taggedProject(`PL${randomUUID().slice(0, 8)}`, "관리자");
    await loginAsSysadmin(page);
    expect((await page.goto("/pnl"))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "손익", exact: true })).toBeVisible();
    await expect(page.locator("main table")).toBeVisible();
    await expect(page.getByRole("link", { name: "리저브 대장" })).toHaveCount(0);
    expect((await page.goto("/pnl/reserves"))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "리저브 대장" })).toBeVisible();
  });

  test("음수 조정 굳기 — 음수 승인 조정 줄만 있는 프로젝트 행의 굳기 칸은 DTO weakestTier 그대로 `승인됨`", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const project = await taggedProject(tag, "음수조정");
    await db.update(quoteLines).set({ lineStatus: "cancelled" }).where(eq(quoteLines.id, project.lineId));
    await saveQuoteLines(SYSTEM_VIEWER, project.revisionId, {
      rows: [
        {
          id: randomUUID(),
          isNew: true as const,
          subcategory: (await firstSelectableSubcategory()).value,
          itemName: "대납 조정",
          unitPrice: { currency: "KRW" as const, amount: 0, fxRate: 1 },
          execution: { currency: "KRW" as const, amount: -50_000, fxRate: 1 },
          lineKind: "adjustment" as const,
        },
      ],
    });
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    await expect(await cellOf(page, rowWith(page, project.name), "굳기")).toHaveText("승인됨");
  });

  for (const [label, hidden] of [
    ["G", ["pnl.amount", "project.value"]],
    ["G+C", ["project.value"]],
  ] as const) {
    // cso F-1 — G · G+C는 이름 · 상태 · 팀 거르개를 못 쓴다(서버가 버리고 칸이 없다). 행은 새 팀 하나에 가둔 범위로 특정한다.
    test(`프로젝트 정보 숨김 ${label} — 행 · 수익금 · 굳기는 그대로, 프로젝트명 칸은 \`—\` · 표 안 링크 0 · 응답에 id · 이름 없음 · 상태 · 팀 · 검색 칸 없음`, async ({ page }) => {
      const tag = `PL${randomUUID().slice(0, 8)}`;
      const project = await taggedProject(tag, "정보숨김");
      const unit = await createOrgUnit(SYSTEM_VIEWER, { name: `E2E손익숨김본부-${tag}` });
      const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: unit.id, name: `E2E손익숨김팀-${tag}` });
      await db.update(projects).set({ teamId: team.id }).where(eq(projects.id, project.id));
      await signIn(page, await makeEvidenceViewer({ viewScope: "team", hidden, teamId: team.id }));
      // 맞는 프로젝트가 없는 검색 · 상태 · 팀 값을 실어도 거르개 없는 결과(행 1개)와 같다.
      expect((await page.goto(`/pnl?q=없는${tag}&status=completed&teamId=${randomUUID()}`))?.status()).toBe(200);
      await expect(rowsOf(page)).toHaveCount(1);
      const filters = page.getByRole("form", { name: "프로젝트 필터" });
      await expect(filters.locator('select[name="status"], select[name="teamId"], input[name="q"], input[type="text"]')).toHaveCount(0);
      await expect(filters.locator('select[name="year"]')).toHaveCount(1);
      const row = rowsOf(page).first();
      await expect(await cellOf(page, row, "프로젝트명")).toHaveText("—");
      // 13-08 — 열 열 개에서도 프로젝트 칸(담당 PM · 상태)은 키가 없어 `—`(Codex r3 #2).
      await expect(await cellOf(page, row, "담당 PM")).toHaveText("—");
      await expect(await cellOf(page, row, "상태")).toHaveText("—");
      await expect(await cellOf(page, row, "수익금")).toHaveText("1,000,000");
      await expect(await cellOf(page, row, "굳기")).toHaveText("실행가 추정");
      expect(await page.locator("main table a").count()).toBe(0);
      const html = await page.content();
      expect(html.includes(project.id)).toBe(false);
      expect(html.includes(project.name)).toBe(false);
    });
  }
});

// 13-08(PL-02 목록 쪽 · PL-03 목록 전부) — 열 열 개(S1 줄 1 순서) · 합계 줄 · 기준선 색 · 필터 · 빈 화면 세 갈래 · 페이지. 공용 설정(수익률 기준선)은
// 바꾸지 않는다 — 기본 15로 시드 값을 고른다(/plan-eng-review N7).
test.describe("손익 목록 S2 전부 (13-08)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("열 순서 — 머리글은 프로젝트명 · 담당 PM · 견적 · 확정 비용 · 수익금 · 수익률 · 예상 비용 · 기준 · 굳기 · 상태, 합계 줄 라벨은 견적 · 확정 비용 · 수익금 · 수익률 · 예상 비용", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    await taggedProject(tag, "열순서");
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    expect(await page.locator("main table thead th").allTextContents()).toEqual([
      "프로젝트명",
      "담당 PM",
      "견적",
      "확정 비용",
      "수익금",
      "수익률",
      "예상 비용",
      "기준",
      "굳기",
      "상태",
    ]);
    expect((await totalsPairs(page)).map(([label]) => label)).toEqual(["견적", "확정 비용", "수익금", "수익률", "예상 비용"]);
  });

  test("합계 = 행 합 — 제목 `합계 (… · 2건)`, 금액 넷은 두 행의 합, 수익률은 Σ수익금 ÷ Σ매출 기준, 제외 글자 없음", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    await taggedProject(tag, "합계1");
    await taggedProject(tag, "합계2");
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    await expect(rowsOf(page)).toHaveCount(2);
    await expect(totalsLine(page).locator("p").first()).toHaveText(/^합계 \(.+ · 2건\)$/);
    const pairs = Object.fromEntries(await totalsPairs(page));
    for (const header of ["견적", "확정 비용", "수익금", "예상 비용"]) {
      let sum = 0;
      for (const row of await rowsOf(page).all()) sum += amount(await (await cellOf(page, row, header)).innerText());
      expect(amount(pairs[header] ?? ""), header).toBe(sum);
    }
    expect(pairs["수익금"]).toBe("2,000,000");
    expect(pairs["예상 비용"]).toBe("1,800,000");
    expect(pairs["수익률"]).toBe("100.0%");
    await expect(totalsLine(page)).not.toContainText("제외");
    await expect(totalsLine(page)).not.toContainText("매출 기준");
  });

  test("목록 값 = 상세 값 — 한 행의 견적 · 확정 비용 · 수익금 · 예상 비용이 그 프로젝트 상세 S1과 같다", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const id = await projectWithConfirmedCost(400_000);
    const name = await tagName(id, tag, "대조");
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    const row = rowWith(page, name);
    const listed: Record<string, number> = {};
    for (const [header, key] of [["견적", "quote"], ["확정 비용", "confirmed"], ["수익금", "profit"], ["예상 비용", "expected"]] as const) {
      listed[key] = amount(await (await cellOf(page, row, header)).innerText());
    }
    expect(listed.profit).toBe(600_000);
    await page.goto(`/projects/${id}`);
    const block = pnlBlock(page);
    for (const key of ["quote", "confirmed", "profit", "expected"]) expect(await valueOf(block, key), key).toBe(listed[key]);
  });

  test("자동 정산 순서 — 정산 조건이 찬 진행 프로젝트를 `/pnl`이 먼저 정산해 발행 기준, 이어 연 상세 S1도 같은 수익금 · 같은 기준", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const { fx, lineIds } = await pnlProject([{ itemName: "자동 정산 줄", unitPrice: 1_000_000, execution: 900_000 }]);
    const name = `${tag} 자동정산-${randomUUID().slice(0, 6)}`;
    // 13-01 통합 사례와 같은 조건: 종료일 지남 + 줄마다 카드 사용 + 매출 발행(800,000 — 견적과 달라야 기준이 갈린 것이 보인다).
    // 기간은 늘 지난 고정 기간이라 기본 보기(올해)에 안 들 수 있다 — 목록은 `year=all`로 연다(13-08 SF-2).
    await db.update(projects).set({ name, startDate: "2026-09-01", endDate: "2026-11-30" }).where(eq(projects.id, fx.projectId));
    for (const lineId of lineIds) await linkCardUsage(fx.pm, lineId);
    await issueRevenue(fx.projectId, 800_000);

    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}&year=all`);
    const row = rowWith(page, name);
    await expect(await cellOf(page, row, "기준")).toHaveText("발행");
    const listedProfit = amount(await (await cellOf(page, row, "수익금")).innerText());
    const [stored] = await db.select({ status: projects.status }).from(projects).where(eq(projects.id, fx.projectId));
    expect(stored?.status).toBe("settling");

    await page.goto(`/projects/${fx.projectId}`);
    const block = pnlBlock(page);
    expect(await valueOf(block, "profit")).toBe(listedProfit);
    await expect(block.locator("[data-pnl-line='basis']")).toContainText("매출 기준 발행 합계 800,000");
  });

  test("혼합 기준 합계 — 견적 기준 · 발행 기준이 섞이면 `견적` 다음에 `매출 기준 {Σ}`, 수익률 = Σ수익금 ÷ Σ매출 기준, 견적 기준만인 필터에는 `매출 기준` 없음", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    // 견적 기준: 매출 기준 1,000,000 − 확정 비용 900,000 = 100,000(진행).
    await tagName(await projectWithConfirmedCost(900_000), tag, "견적기준");
    // 발행 기준: 정산 중 + 발행 600,000 − 확정 비용 0 = 600,000.
    const { fx } = await pnlProject([{ itemName: "발행 줄", unitPrice: 1_000_000, execution: 900_000 }]);
    await tagName(fx.projectId, tag, "발행기준");
    await issueRevenue(fx.projectId, 600_000);
    await setProjectStatus(fx.projectId, "settling");

    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    await expect(rowsOf(page)).toHaveCount(2);
    const pairs = await totalsPairs(page);
    expect(pairs.map(([label]) => label)).toEqual(["견적", "매출 기준", "확정 비용", "수익금", "수익률", "예상 비용"]);
    const totals = Object.fromEntries(pairs);
    expect(totals["견적"]).toBe("2,000,000");
    expect(totals["매출 기준"]).toBe("1,600,000");
    expect(totals["수익금"]).toBe("700,000");
    // 700,000 ÷ 1,600,000 = 43.75% → 버림 43.7%(견적으로 나누면 35.0%).
    expect(totals["수익률"]).toBe("43.7%");

    await page.goto(`/pnl?q=${tag}&status=in_progress`);
    await expect(rowsOf(page)).toHaveCount(1);
    await expect(totalsLine(page)).not.toContainText("매출 기준");
  });

  test("수익률 기준선 — 기본 15에서 10.0% 행은 수익률 글자만 위험색, 25.0% 행 · 합계 줄은 기본 색", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const belowName = await tagName(await projectWithConfirmedCost(900_000), tag, "기준선아래");
    const aboveName = await tagName(await projectWithConfirmedCost(750_000), tag, "기준선위");
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    const danger = await tokenAsColor(page, "--status-danger");
    const colorOf = (cell: Locator) => cell.evaluate((node) => getComputedStyle(node.querySelector("span") ?? node).color);

    const belowRate = await cellOf(page, rowWith(page, belowName), "수익률");
    await expect(belowRate).toHaveText("10.0%");
    expect(await colorOf(belowRate)).toBe(danger);
    const belowProfit = await cellOf(page, rowWith(page, belowName), "수익금");
    expect(await colorOf(belowProfit)).not.toBe(danger);

    const aboveRate = await cellOf(page, rowWith(page, aboveName), "수익률");
    await expect(aboveRate).toHaveText("25.0%");
    expect(await colorOf(aboveRate)).not.toBe(danger);

    const totalRate = totalsLine(page).locator("dl > div", { hasText: "수익률" }).locator("dd");
    await expect(totalRate).toHaveText("17.5%");
    expect(await colorOf(totalRate)).not.toBe(danger);
  });

  test("새 프로젝트 굳기 — 빈 차수 1만 있는 행의 굳기 칸은 `—`이고 `증빙 확정` 글자가 없다, 기준 없음이라 `계산 불가 1건`", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const project = await freshProject(tag, "새프로젝트");
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    const row = rowWith(page, project.name);
    await expect(await cellOf(page, row, "굳기")).toHaveText("—");
    await expect(row).not.toContainText("증빙 확정");
    await expect(await cellOf(page, row, "수익률")).toHaveText("—");
    await expect(await cellOf(page, row, "프로젝트명")).toContainText("계산 불가 1건");
  });

  test("계산 불가 제외 — 줄 없는 문서가 있는 프로젝트가 있으면 합계 줄 오른쪽 `계산 불가 1건 제외`, 그 행 프로젝트명 칸 아래 `계산 불가 1건`", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const { fx } = await pnlProject([{ itemName: "줄 없는 문서 줄", unitPrice: 1_000_000, execution: 900_000 }]);
    const name = await tagName(fx.projectId, tag, "줄없는문서");
    await approvedExpenseWithEvidence(fx);
    await orphanCurrentDocs(fx);
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    await expect(totalsLine(page)).toContainText("계산 불가 1건 제외");
    await expect(await cellOf(page, rowWith(page, name), "프로젝트명")).toContainText("계산 불가 1건");
  });

  test("정렬 단추 없음 — 열 머리글에 링크 · 버튼 · aria-sort가 없고, 1차 버튼 · `승인 이후 변경 있음` 글자가 없다", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    await taggedProject(tag, "정렬");
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}`);
    await expect(rowsOf(page)).toHaveCount(1);
    expect(await page.locator("main table thead :is(a, button)").count()).toBe(0);
    expect(await page.locator("main table [aria-sort]").count()).toBe(0);
    expect(await page.locator('[data-ui="primary-button"]').count()).toBe(0);
    expect(await page.content()).not.toContain("승인 이후 변경 있음");
  });

  test("필터 — 상태를 고르면 주소가 `/projects`와 같은 파라미터 이름(status · q)이고 page가 없다(1쪽)", async ({ page }) => {
    const tag = `PL${randomUUID().slice(0, 8)}`;
    await taggedProject(tag, "필터");
    await signIn(page, await B());
    await page.goto(`/pnl?q=${tag}&page=1`);
    await page.getByLabel("상태", { exact: true }).selectOption("in_progress");
    await expect(page).toHaveURL(/[?&]status=in_progress/);
    const url = new URL(page.url());
    expect(url.pathname).toBe("/pnl");
    expect(url.searchParams.get("q")).toBe(tag);
    expect(url.searchParams.has("page")).toBe(false);
    await expect(rowsOf(page)).toHaveCount(1);
  });

  test("필터 결과 0 — `조건에 맞는 프로젝트가 없습니다` + `필터 지우기`(→ `/pnl`), 합계 줄 · 표 없음", async ({ page }) => {
    await taggedProject(`PL${randomUUID().slice(0, 8)}`, "범위");
    await signIn(page, await B());
    await page.goto(`/pnl?q=PLNONE${randomUUID().slice(0, 8)}`);
    await expect(page.getByText("조건에 맞는 프로젝트가 없습니다", { exact: true })).toBeVisible();
    const clear = page.locator("main").getByRole("link", { name: "필터 지우기", exact: true });
    expect(await clear.count()).toBeGreaterThanOrEqual(1);
    for (const link of await clear.all()) await expect(link).toHaveAttribute("href", "/pnl");
    expect(await page.locator("main table").count()).toBe(0);
    expect(await totalsLine(page).count()).toBe(0);
  });

  test("빈 목록 — 볼 프로젝트가 0인 계급은 `손익을 볼 프로젝트가 없습니다` + `프로젝트 보기`(→ `/projects`)", async ({ page }) => {
    const account = await makeEvidenceViewer({ viewScope: "team" });
    await ownScope(account);
    await signIn(page, account);
    expect((await page.goto("/pnl"))?.status()).toBe(200);
    await expect(page.getByText("손익을 볼 프로젝트가 없습니다", { exact: true })).toBeVisible();
    await expect(page.locator("main").getByRole("link", { name: "프로젝트 보기", exact: true })).toHaveAttribute("href", "/projects");
    expect(await page.locator("main table").count()).toBe(0);
  });

  test("다른 해에 있음 — 올해 보기 0인데 다른 해에 있으면 `{연도}년에 걸친 프로젝트가 없습니다` + `전체 연도 보기`(→ `/pnl?year=all`)", async ({ page }) => {
    const account = await makeEvidenceViewer({ viewScope: "team" });
    await ownScope(account);
    const project = await taggedProject(`PL${randomUUID().slice(0, 8)}`, "작년");
    await db.update(projects).set({ pmUserId: account.userId, startDate: "2024-03-01", endDate: "2024-06-30" }).where(eq(projects.id, project.id));
    await signIn(page, account);
    await page.goto("/pnl");
    const year = new Date().toLocaleString("en-CA", { timeZone: "Asia/Seoul", year: "numeric" });
    await expect(page.getByText(`${year}년에 걸친 프로젝트가 없습니다`, { exact: true })).toBeVisible();
    await expect(page.locator("main").getByRole("link", { name: "전체 연도 보기", exact: true })).toHaveAttribute("href", "/pnl?year=all");
    await page.goto("/pnl?year=all");
    await expect(rowWith(page, project.name)).toHaveCount(1);
  });

  test("마지막 쪽 — 51건이면 2쪽(1–50 / 51건), `?page=` 범위 밖은 마지막 쪽, 키보드 Tab은 필터 → 행 링크 → 페이지 줄", async ({ page }) => {
    test.setTimeout(180_000);
    const tag = `PL${randomUUID().slice(0, 8)}`;
    const pm = await makePerson("쪽PM", DEFAULT_ROLE_ID, "기획1팀");
    for (let index = 0; index < 51; index += 1) await freshProject(tag, `쪽${index}`, pm);
    await signIn(page, await B());

    await page.goto(`/pnl?q=${tag}`);
    await expect(rowsOf(page)).toHaveCount(50);
    const nav = page.getByRole("navigation", { name: "손익 페이지" });
    await expect(nav).toContainText("1–50 / 51건");

    // 키보드만 — 검색 칸에서 Tab을 이어 눌러 포커스가 필터(폼) → 행 링크 → 페이지 줄 순서로 지나간다(시각 순서 = 포커스 순서).
    await page.locator("#q-wide").focus();
    const visits: string[] = [];
    for (let step = 0; step < 80; step += 1) {
      await page.keyboard.press("Tab");
      const kind = await page.evaluate(() => {
        const active = document.activeElement;
        if (!active) return "none";
        if (active.closest("form")) return "filter";
        if (active.matches("a[data-row-link]")) return "row";
        if (active.closest('nav[aria-label="손익 페이지"]')) return "page";
        return "other";
      });
      visits.push(kind);
      if (kind === "page") break;
    }
    const firstRow = visits.indexOf("row");
    expect(firstRow).toBeGreaterThan(-1);
    expect(visits.slice(0, firstRow)).not.toContain("page");
    expect(visits.lastIndexOf("filter")).toBeLessThan(firstRow);
    expect(visits.at(-1)).toBe("page");
    expect(visits.filter((kind) => kind === "row")).toHaveLength(50);

    await page.goto(`/pnl?q=${tag}&page=9`);
    await expect(rowsOf(page)).toHaveCount(1);
    await expect(nav.locator('[aria-current="page"]').first()).toHaveText("2");
  });
});

// 13-09(PL-03 메뉴 · 결정 U4) — 1차 메뉴 「손익」은 `/pnl` 404 문턱과 같은 판정(pnlAccess.view)일 때만, 레일에서 결재 바로 다음.
test.describe("1차 메뉴 「손익」 (13-09)", () => {
  const railLabels = async (page: Page) => page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link").allTextContents();

  test("B는 레일(1280) 주 메뉴에서 결재 바로 다음에 「손익」(/pnl)을 보고, 누르면 `/pnl` 목록이다", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, await B());
    await page.goto("/projects");
    const labels = (await railLabels(page)).map((label) => label.trim());
    expect(labels).toContain("손익");
    expect(labels.indexOf("손익")).toBe(labels.indexOf("결재") + 1);
    const menu = page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: "손익", exact: true });
    await expect(menu).toHaveAttribute("href", "/pnl");
    await menu.click();
    await expect(page).toHaveURL(/\/pnl$/);
    await expect(page.getByRole("heading", { level: 1, name: "손익", exact: true })).toBeVisible();
  });

  test("A(pnl 보기 없음)는 레일(1280)에 「손익」 · `/pnl` 링크가 없다", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, await makeViewer({ pnl: false }));
    await page.goto("/projects");
    const nav = page.getByRole("navigation", { name: "주 메뉴" });
    await expect(nav.getByRole("link", { name: "결재", exact: true })).toBeVisible();
    expect((await railLabels(page)).map((label) => label.trim())).not.toContain("손익");
    expect(await nav.locator('a[href="/pnl"]').count()).toBe(0);
  });

  test("금액 항목(revenue.issued_amount)이 숨은 계급은 pnl 메뉴 권한이 있어도 「손익」이 없다 — 메뉴 = 404 문턱", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, await makeEvidenceViewer({ viewScope: "team", hidden: ["pnl.amount", "revenue.issued_amount"] }));
    await page.goto("/projects");
    await expect(page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: "결재", exact: true })).toBeVisible();
    expect((await railLabels(page)).map((label) => label.trim())).not.toContain("손익");
    expect((await page.goto("/pnl"))?.status()).toBe(404);
  });
});

/** 계급 보는 범위를 `own`으로 — 담당 PM인 프로젝트만 보인다(빈 목록 · 다른 해 사례). */
async function ownScope(account: Account): Promise<void> {
  const [user] = await db.select({ roleId: users.roleId }).from(users).where(eq(users.id, account.userId));
  if (!user?.roleId) throw new Error("계급 없음");
  await db.update(roles).set({ viewScope: "own" }).where(eq(roles.id, user.roleId));
}
