import { randomUUID } from "node:crypto";
import { eq, like } from "drizzle-orm";
import { test, expect, type Locator, type Page } from "@/test/e2e/helpers/test";
import { db } from "@/db/client";
import { projects } from "@/db/schema";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { DEFAULT_ROLE_ID } from "@/domain/permissions/roles";
import { createOrgUnit, createTeam } from "@/domain/org";
import { createProject } from "@/domain/projects";
import { insertVendor } from "@/repositories/vendors";
import { makePerson, teamIdByName } from "@/test/integration/approvals-fixtures";
import { testVendorAccount } from "@/test/integration/fixtures/expenses";
import { PNL_SEED_PERIOD, login, pnlProject, tapReach } from "./project-pnl-helpers";
import { makeEvidenceViewer } from "./pnl-evidence-helpers";
import { measureLocator, measurePage } from "./helpers/measure";

// 13-08(UI-SPEC S2 폭별 375 · 320) — 폰 `/pnl`: 프로젝트명(5em 이상) · 수익금 2열 + 접힌 줄(`{계산 불가 N건} · 담당 PM · 수익률 · 굳기 · 상태` — 열 순서,
// 굳기는 13.1-01 사용자 결정 2026-12-24로 접힌 줄),
// 합계 줄은 수익금 · 수익률만, 행 두 줄 이하 · 행 탭 44 이상(투명 히트 영역 — 보이는 크기 불변), 가로 넘침 0, 13자리 금액이 꺾이지 않는다.

const B = () => makeEvidenceViewer({ viewScope: "team", hidden: ["pnl.amount"] });
const rowGroup = (page: Page, text: string) => page.locator("main table tbody", { hasText: text });

/** 갓 만든 프로젝트(빈 차수 1 — 기준 없음이라 계산 불가 1건). PM 이름을 고정해 접힌 줄 글자를 단언한다. */
async function freshProject(tag: string, pmName: string): Promise<string> {
  const pm = await makePerson(pmName, DEFAULT_ROLE_ID, "기획1팀");
  const client = await insertVendor(SYSTEM_VIEWER, { name: `폰클라이언트-${randomUUID()}`, normalizedName: `폰클라이언트-${randomUUID()}`, ...testVendorAccount() });
  const name = `${tag} 폰새프로젝트-${randomUUID().slice(0, 6)}`;
  await createProject(pm, { clientId: client.id, teamId: await teamIdByName("기획1팀"), pmUserId: pm.id, name, ...PNL_SEED_PERIOD });
  return name;
}

/** 13자리 금액 행(견적 1,234,567,890 · 확정 비용 0 → 수익금 1,234,567,890). 이름은 길게(말줄임 확인). */
async function bigProject(tag: string): Promise<string> {
  const { fx } = await pnlProject([{ itemName: "큰 금액 줄", unitPrice: 1_234_567_890, execution: 100_000 }]);
  const name = `${tag} 아주 긴 프로젝트 이름 아이오닉 론칭 쇼케이스 서울 본행사-${randomUUID().slice(0, 6)}`;
  await db.update(projects).set({ name }).where(eq(projects.id, fx.projectId));
  return name;
}

async function lineCount(node: Locator): Promise<number> {
  return measureLocator(node, (el) => Math.round(el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight)));
}

for (const width of [375, 320]) {
  test.describe(`손익 목록 폰 ${width} (13-08)`, () => {
    test.use({ viewport: { width, height: 800 } });

    test(`${width} — 2열(프로젝트명 · 수익금) + 접힌 줄 순서(굳기 포함), 합계 줄 두 값, 가로 넘침 0, 13자리 금액 한 줄, 행 두 줄 이하 · 탭 44 이상`, async ({ page }) => {
      const tag = `PM${randomUUID().slice(0, 8)}`;
      const pmName = `폰PM${randomUUID().slice(0, 8)}`;
      const freshName = await freshProject(tag, pmName);
      const bigName = await bigProject(tag);
      await login(page, await B());
      await page.goto(`/pnl?q=${tag}`);

      // 2열 — 보이는 머리글.
      const visibleHeaders = await page.locator("main table thead th").evaluateAll((nodes) =>
        nodes.filter((node) => getComputedStyle(node).display !== "none").map((node) => node.textContent),
      );
      expect(visibleHeaders).toEqual(["프로젝트명", "수익금"]);

      // 「접힌 줄 순서」 — 계산 불가 · 담당 PM · 수익률 · 굳기 · 상태(열 순서), 그 행 안 `계산 불가` 글자는 하나. 비용 행이 없어 굳기는 `—`.
      const fresh = rowGroup(page, freshName);
      const folded = fresh.locator("tr").nth(1);
      await expect(folded).toBeVisible();
      expect((await folded.innerText()).trim()).toBe(`계산 불가 1건 · ${pmName} · — · — · 수주중`);
      expect(((await fresh.innerText()).match(/계산 불가/g) ?? []).length).toBe(1);

      // 프로젝트명 칸 너비 ≥ 5em(계산된 글자 크기 × 5).
      const nameCell = rowGroup(page, bigName).locator("tr").first().locator("td").first();
      const { width: nameWidth, fontSize } = await measureLocator(nameCell, (el) => ({ width: el.getBoundingClientRect().width, fontSize: Number.parseFloat(getComputedStyle(el).fontSize) }));
      expect(nameWidth).toBeGreaterThanOrEqual(fontSize * 5 - 0.5);

      // 13자리 금액 — 칸 안에서 꺾이지 않고 넘치지 않는다.
      const big = rowGroup(page, bigName);
      const profitCell = big.locator("tr").first().locator("td").nth(4);
      await expect(profitCell).toHaveText("1,234,567,890");
      const fit = await measureLocator(profitCell, (el) => ({ scroll: el.scrollWidth, client: el.clientWidth, rects: (el.querySelector("span") ?? el).getClientRects().length }));
      expect(fit.scroll).toBeLessThanOrEqual(fit.client);
      expect(fit.rects).toBe(1);

      // 행 두 줄 이하 — 주 행 프로젝트명 한 줄(말줄임) + 접힌 줄 한 줄.
      for (const name of [freshName, bigName]) {
        const group = rowGroup(page, name);
        expect(await lineCount(group.locator("tr").first().locator("[data-cell-text]").first()), name).toBe(1);
        expect(await lineCount(group.locator("tr").nth(1).locator("[data-cell-text]").first()), name).toBe(1);
      }

      // 행 탭 ≥ 44 — 행 링크의 투명 히트 영역(행 전체), 보이는 링크 상자는 키우지 않는다.
      // 보이는 상자는 첫 줄 상자다 — 긴 이름은 한 줄 말줄임(line-clamp 1) 뒤로 줄바꿈된 채 잘려, 인라인 링크의 경계 상자는 잘린 줄까지 덮는다.
      const link = big.locator("a[data-row-link]");
      const reach = await tapReach(link);
      expect(reach.height).toBeGreaterThanOrEqual(44);
      expect(await measureLocator(link, (el) => el.getClientRects()[0]?.height ?? 0)).toBeLessThan(44);

      // 합계 줄은 수익금 · 수익률 두 값만 보인다.
      const shownTotals = await page.locator('main section[aria-label="합계"] dl > div').evaluateAll((nodes) =>
        nodes.filter((node) => getComputedStyle(node).display !== "none").map((node) => node.querySelector("dt")?.textContent),
      );
      expect(shownTotals).toEqual(["수익금", "수익률"]);

      // 가로 넘침 0.
      const overflow = await measurePage(page, () => {
        const root = document.scrollingElement ?? document.documentElement;
        return root.scrollWidth - root.clientWidth;
      });
      expect(overflow).toBeLessThanOrEqual(0);
    });

    // 13-09 독립 DOM 감사 D1 — 프로젝트 정보(`project.value`)를 못 보는 계급(G)은 행 링크가 없다. 그래도 폰에서 `계산 불가 N건`은 접힌 줄 맨 앞 한 곳뿐이고
    // 프로젝트명 칸 아래 줄로 주 행이 부풀지 않는다(전에는 두 번 · 주 행 70px).
    test(`${width} — G(손익 근거 · 프로젝트 정보 숨김) 계산 불가 행: 「계산 불가」 한 번, 주 행 높이 = 다른 행`, async ({ page }) => {
      const tag = `PG${randomUUID().slice(0, 8)}`;
      await freshProject(tag, `폰PM${randomUUID().slice(0, 8)}`);
      const { fx } = await pnlProject([{ itemName: "계산 줄", unitPrice: 1_000_000, execution: 400_000 }]);
      await db.update(projects).set({ name: `${tag} 계산되는 프로젝트` }).where(eq(projects.id, fx.projectId));
      // cso F-1 — G는 검색 거르개를 못 쓴다(서버가 q를 버린다). 두 행은 새 팀 하나에 가둔 범위로 특정한다.
      const unit = await createOrgUnit(SYSTEM_VIEWER, { name: `E2E폰손익숨김본부-${tag}` });
      const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: unit.id, name: `E2E폰손익숨김팀-${tag}` });
      await db.update(projects).set({ teamId: team.id }).where(like(projects.name, `${tag} %`));
      await login(page, await makeEvidenceViewer({ viewScope: "team", hidden: ["pnl.amount", "project.value"], teamId: team.id }));
      await page.goto("/pnl");

      const groups = page.locator("main table tbody");
      await expect(groups).toHaveCount(2);
      expect(await page.locator("main table a").count()).toBe(0);
      const uncomputable = page.locator("main table tbody", { hasText: "계산 불가" });
      await expect(uncomputable).toHaveCount(1);
      expect(((await uncomputable.innerText()).match(/계산 불가/g) ?? []).length).toBe(1);

      const computable = page.locator("main table tbody", { hasNotText: "계산 불가" });
      const mainRowHeight = (group: Locator) => measureLocator(group.locator("tr").first(), (el) => el.getBoundingClientRect().height);
      expect(await mainRowHeight(uncomputable)).toBeCloseTo(await mainRowHeight(computable), 0);
    });
  });
}

// 13-09(결정 U4) — 폰에서 「손익」은 더보기 시트에만 있고, 하단 탭 4개는 계급 표 그대로(손익 메뉴 전과 같은 글자)다.
test("375 — B는 더보기 시트에 「손익」(/pnl)이 있고 하단 탭은 내 차례 · 프로젝트 · 지출결의 · 더보기 그대로", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await login(page, await B());
  await page.goto("/projects");
  const tabs = page.getByRole("navigation", { name: "하단 탭" });
  const tabLabels = (await tabs.locator("a, button").allTextContents()).map((text) => text.trim().replace(/\s*\d+$/, ""));
  expect(tabLabels).toEqual(["내 차례", "프로젝트", "지출결의", "더보기"]);
  expect(await tabs.locator('a[href="/pnl"]').count()).toBe(0);

  await page.getByRole("button", { name: "더보기" }).click();
  const sheet = page.getByRole("dialog", { name: "더보기" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("link", { name: "손익", exact: true })).toHaveAttribute("href", "/pnl");
});
