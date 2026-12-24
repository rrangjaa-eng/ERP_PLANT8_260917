import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@/test/e2e/helpers/test";
import { createFixtureUser, uniqueBusinessNo, waitForCardUsageSection } from "./fixtures";
import { loginPage, waitForHydration } from "./leave-org";
import { setupExpenseE2E } from "./expense-fixture";
import { createExpenseFromLines } from "@/domain/expenses";
import { createIntakeManager, insertRecordFixture, setRecordVisibilityFixture } from "@/test/integration/fixtures/evidence";
import { addLongNameMembers, setupMembersE2E } from "./project-members-fixture";
import { DEFAULT_ROLE_ID, SYSADMIN_ROLE_ID } from "@/domain/permissions/roles";
import { insertVendor, setVendorArchived, setVendorHidden } from "@/repositories/vendors";
import { insertCorpCard, setCorpCardArchived } from "@/repositories/corp-cards";
import { findUserByEmail, setUserArchived } from "@/repositories/users";
import { insertOrgUnit, renameOrgUnit, setOrgUnitArchived } from "@/repositories/org-units";
import { insertTeam, renameTeam, setTeamArchived } from "@/repositories/teams";
import { createAccount } from "@/domain/auth/accounts";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { projects, quoteLines } from "@/db/schema";
import { createRevisionFromCurrent } from "@/domain/quotes/revisions";
import { approvedExpenseWithEvidence } from "@/test/integration/fixtures/payments";
import { hitBox, login as loginAccount, makeViewer as makePnlViewer, pnlBlock, pnlProject, tapReach } from "./project-pnl-helpers";
import { linkEvidenceRecord, makeEvidenceViewer } from "./pnl-evidence-helpers";
import {
  PANEL_ROUTES,
  cleanupPanelRouteFixtures,
  createPanelRouteFixtures,
  openPanelRoute,
  resolvePanelRoute,
  routeAvailability,
  type PanelRoute,
  type PanelRouteFixtures,
} from "./panel-routes";
import { measureAll, measureLocator, measurePage, visibleBox } from "./helpers/measure";

// SYSTEM.md 반응형 규칙 — 320px까지 어느 화면도 문서가 가로로 넘치지 않는다.
// 넘치면 실패 메시지에 "처음 경계를 넘는 요소"(부모는 안 넘고 자신은 넘는
// 요소)를 적어 어디를 고칠지 바로 보이게 한다. 폰 폭(<700)에서는 넘침을
// 가로 스크롤 상자로 가리는 것도 실패다(§7-3 가로 스크롤 금지). 700 이상에서는
// 권한표의 PC 가로 스크롤(§7-13)이 허용이라 문서 넘침만 잰다.
test.use({ viewport: { width: 320, height: 640 } });

type Overflow = { scrollWidth: number; clientWidth: number; culprits: string[]; scrollers: string[] };

async function measure(page: Page): Promise<Overflow> {
  return measurePage(page, () => {
    const root = document.documentElement;
    const limit = root.clientWidth + 0.5;
    const clipped = (el: Element): boolean => {
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        if (getComputedStyle(a).overflowX !== "visible") return true;
      }
      return false;
    };
    const overflows = (el: Element | null): boolean => !!el && el.getBoundingClientRect().right > limit;
    const culprits: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      if (!overflows(el) || overflows(el.parentElement) || clipped(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const cls = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).join(".")}` : "";
      const text = (el.textContent ?? "").trim().slice(0, 30);
      culprits.push(`${el.tagName.toLowerCase()}${cls} right=${Math.round(rect.right)} w=${Math.round(rect.width)} "${text}"`);
    }
    const scrollers =
      window.matchMedia("(max-width: 699.98px)").matches
        ? Array.from(document.body.querySelectorAll("*"))
            .filter((el) => ["auto", "scroll"].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1)
            .map((el) => `${el.tagName.toLowerCase()}.${typeof el.className === "string" ? el.className : ""} ${el.scrollWidth}>${el.clientWidth}`)
        : [];
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, culprits, scrollers };
  });
}

function expectMeasured(label: string, { scrollWidth, clientWidth, culprits, scrollers }: Overflow): void {
  expect.soft(scrollWidth, `${label} 가로 넘침\n  ${culprits.join("\n  ")}`).toBeLessThanOrEqual(clientWidth);
  expect.soft(scrollers, `${label} 가로 스크롤 상자`).toEqual([]);
}

// §7-3 — 폰의 접힌 줄은 자기 행에 붙는다: 주 행 아래에는 선이 없고 접힌 줄 아래에 선이 있다.
// SYSTEM §2-4(848행) — 마지막 행 아래 선은 없다(표 면 테두리가 닫는다). 행마다 제 tbody라 마지막 행의 접힌 줄은 선이 0이다.
async function expectFoldAttached(page: Page, rowText: string, { last }: { last: boolean }): Promise<void> {
  const mainRow = page.locator("tr", { hasText: rowText });
  const fold = mainRow.locator("xpath=following-sibling::tr[1]");
  await expect(fold).toBeVisible();
  const mainBorder = await mainRow.locator("td").first().evaluate((td) => getComputedStyle(td).borderBottomWidth);
  const foldBorder = await fold.locator("td").first().evaluate((td) => getComputedStyle(td).borderBottomWidth);
  expect.soft(mainBorder, `${rowText} 주 행 아래 선`).toBe("0px");
  if (last) expect.soft(foldBorder, `${rowText} 마지막 행 접힌 줄 아래 선 없음`).toBe("0px");
  else expect.soft(foldBorder, `${rowText} 접힌 줄 아래 선`).not.toBe("0px");
}

async function expectNoOverflow(page: Page, url: string): Promise<void> {
  const response = await page.goto(url);
  expect.soft(response?.status(), `${url} 응답`).toBe(200);
  // 리다이렉트로 다른 화면을 재지 않는다.
  expect.soft(new URL(page.url()).pathname, `${url} 도착`).toBe(new URL(url, page.url()).pathname);
  // loading.tsx(Suspense) 경계는 goto가 끝나도 본문이 숨은 스트리밍 조각
  // (<div hidden id="S:0">)에 남아 있을 수 있다 — 드러난 뒤에 잰다.
  await page.waitForFunction(() => !document.querySelector("div[hidden][id^='S:']"));
  expectMeasured(`${page.viewportSize()?.width}px ${url}`, await measure(page));
}

async function login(page: Page, roleId: string, options: { withTeam?: boolean } = {}): Promise<void> {
  const user = await createFixtureUser({ roleId, withTeam: options.withTeam });
  await page.goto("/login");
  await page.getByLabel("이메일").fill(user.email);
  await page.getByLabel("비밀번호").fill(user.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

// 패널이 열린 상태의 화면(`?new=1` · `?editId=` · 결재 시트)은 이 목록이 아니라 `PANEL_ROUTES`(panel-routes.ts — 한 표, D20)가 아래 describe들에서 잰다.
const ADMIN_SCREENS = [
  "/",
  "/account",
  "/settings",
  "/approvals",
  "/cards",
  "/expenses",
  "/expenses/evidence",
  "/pnl",
  "/projects",
  "/admin",
  "/admin/action-log",
  "/admin/archive",
  "/admin/code-tables",
  "/admin/corp-cards",
  "/admin/holidays",
  "/admin/people",
  "/admin/people/org",
  "/admin/people/roles",
  "/admin/permissions",
  "/admin/settings",
  "/admin/system-status",
  "/admin/vendors",
  "/admin/visibility",
];

test.describe("폭 320 — 어느 화면도 가로로 넘치지 않는다", () => {
  test("로그인 화면", async ({ page }) => {
    await expectNoOverflow(page, "/login");
  });

  test("시스템 관리자가 여는 화면 전부", async ({ page }) => {
    // 04-31 E2-06 조사(systematic-debugging) — ADMIN_SCREENS(24개)를 320px·
    // 700px 두 폭에서 전부 돌아(48회 방문 + 거래처 번호 보기 등 추가 확인)
    // 기본 테스트 타임아웃(30초)에 거의 딱 맞는다(단독 실행 실측 29.5~31.2초).
    // 전체 스위트로 서버가 바쁠 때 응답이 조금만 느려져도 넘긴다 — 화면
    // 자체의 문제가 아니라 방문 수 대비 예산이 빠듯한 테스트다.
    test.setTimeout(90_000);
    // 빈 목록은 넘치지 않는다 — 행이 가장 넓어지는 데이터(계좌번호 있는
    // 거래처의 「번호 보기」, 긴 이름)를 넣고 잰다. 필터 select는 가장 긴
    // 선택지 폭만큼 넓어지므로 긴 팀 이름(프로젝트 「팀」 필터)과 긴 사람
    // 이름(행동 로그 「사람」 필터)도 넣는다. 다른 폰 스펙이 같은 목록 폭을
    // 재므로 끝나면 긴 값을 목록에서 치운다 — 시스템 관리자는 보관된 행도
    // 보므로 보관만으로는 안 된다(거래처는 숨기고, 조직은 짧은 이름으로 바꾼다).
    // 긴 이름 계정은 이름을 바꿀 저장소 함수가 없어 보관만 한다 — 사람 목록·
    // 행동 로그 필터·보관함에 남지만, 320에서 넘치지 않음을 이 스펙이 잰다.
    // 보관함은 보관 거래처·카드·계정이 있는 상태에서 잰다.
    const stamp = Date.now();
    const orgUnit = await insertOrgUnit(SYSTEM_VIEWER, { name: `E2E320브랜드익스피리언스마케팅본부${stamp}` });
    const team = await insertTeam(SYSTEM_VIEWER, { orgUnitId: orgUnit.id, name: `통합캠페인운영및디지털콘텐츠제작팀${stamp}` });
    const { userId: longNamedUserId } = await createAccount(SYSTEM_VIEWER, {
      email: `e2e-320-${stamp}@example.test`,
      name: `알렉산드라크리스티나반데르사르${stamp}`,
      roleId: DEFAULT_ROLE_ID,
    });
    const businessNo = uniqueBusinessNo();
    const vendor = await insertVendor(SYSTEM_VIEWER, {
      name: `E2E320거래처-아주긴이름의주식회사플랜트에이트-${Date.now()}`,
      normalizedName: `e2e320거래처-${Date.now()}`,
      businessNo,
      accountBank: "국민은행",
      accountHolder: "홍길동",
      accountNumberEncrypted: "e2e-320-placeholder",
      accountNumberLast4: "4455",
    });
    // 정렬 키가 「거래처」 행보다 뒤여야 한다(그 행이 마지막 행이 아니어야 접힌 줄 아래 선을 잰다). 한글 순서가 DB 정렬에 따라 달라서
    // (C: 거<보, CI의 en_US.utf8: 보<거) 한글이 아니라 영문 z로 뒤에 둔다.
    const archivedVendor = await insertVendor(SYSTEM_VIEWER, { name: `E2E320보관-${stamp}`, normalizedName: `e2e3z보관-${stamp}` });
    await setVendorArchived(SYSTEM_VIEWER, archivedVendor.id, true);
    const holder = await findUserByEmail(SYSTEM_VIEWER, (await createFixtureUser({ roleId: DEFAULT_ROLE_ID })).email);
    const card = await insertCorpCard(SYSTEM_VIEWER, {
      issuer: "신한카드",
      numberLast4: "1234",
      label: `E2E320카드-${Date.now()}`,
      kind: "personal",
      holderUserId: holder!.id,
    });
    try {
      await login(page, SYSADMIN_ROLE_ID);
      for (const url of ADMIN_SCREENS) await expectNoOverflow(page, url);

      // §7-3 — 폰에서 숨은 P2 값은 행 아래 접힌 줄에 남는다(넘침만 막고 정보를 잃지 않는다).
      await expectNoOverflow(page, "/admin/vendors");
      const vendorRow = page.locator("tr", { hasText: vendor.name });
      await expect(vendorRow.locator("xpath=following-sibling::tr[1]")).toContainText(businessNo);
      await expect(page.getByRole("columnheader", { name: "사업자 번호" })).toBeHidden();
      await expectFoldAttached(page, vendor.name, { last: false });

      // 번호 보기가 실패하면 칸 안에 오류 한 줄이 뜬다 — 그 줄도 넘치지 않는다
      // (자리 표시 암호문이라 복호화가 실패한다). 07-20 SC-16: 폰 P1은 이름 · 갈래 · 상태 — 계좌는 접힘 줄(P2)에 있다.
      const vendorFold = vendorRow.locator("xpath=following-sibling::tr[1]");
      await vendorFold.getByRole("button", { name: "번호 보기" }).click();
      await expect(vendorFold.getByText("번호 불러오기 실패 · 다시 시도")).toBeVisible();
      expectMeasured("번호 보기 실패", await measure(page));

      // 폰 칸 접기가 풀리는 가장 좁은 태블릿 폭(700)에서도 같은 화면이 넘치지 않는다.
      await page.setViewportSize({ width: 700, height: 900 });
      for (const url of ADMIN_SCREENS) await expectNoOverflow(page, url);
      await page.setViewportSize({ width: 320, height: 640 });
    } finally {
      await setVendorHidden(SYSTEM_VIEWER, vendor.id, true);
      await setCorpCardArchived(SYSTEM_VIEWER, card.id, true);
      await setUserArchived(SYSTEM_VIEWER, longNamedUserId, true);
      await renameTeam(SYSTEM_VIEWER, team.id, `E2E320팀-${stamp}`);
      await setTeamArchived(SYSTEM_VIEWER, team.id, true);
      await renameOrgUnit(SYSTEM_VIEWER, orgUnit.id, `E2E320본부-${stamp}`);
      await setOrgUnitArchived(SYSTEM_VIEWER, orgUnit.id, true);
    }
    await expectNoOverflow(page, "/admin/archive");

    await page.goto("/admin/people");
    const href = await page
      .locator("a[href^='/admin/people/']")
      .evaluateAll((links) =>
        links.map((a) => a.getAttribute("href") ?? "").find((h) => /^\/admin\/people\/(?!org$|roles$)[^/?]+$/.test(h)),
      );
    expect(href, "사람 상세 링크").toBeTruthy();
    await expectNoOverflow(page, href!);
  });

  // 06.2-12(UI-SPEC S2 overflow · long-text, 검토 반영 R1: design R5 · I7): 참여자 행은 두 줄 이내, `퇴직` 태그는 잘리지 않고, `떼기`는 44, 시트도 넘치지 않는다.
  test("참여자 섹션(행 있음 · 긴 이름 퇴직자 · 떼기 실패 줄) · 참여자 더하기 시트 — 폭 320", async ({ browser, baseURL }) => {
    test.setTimeout(90_000);
    const fx = await setupMembersE2E();
    const long = await addLongNameMembers(fx, fx.lead);
    const detail = await loginPage(browser, baseURL, fx.lead, { width: 320, height: 640 });
    await detail.goto(`/projects/${fx.projectId}`);
    await waitForCardUsageSection(detail);
    const section = detail.locator("section").filter({ has: detail.getByRole("heading", { name: "참여자", exact: true }) });
    expectMeasured("320px 참여자 섹션", await measure(detail));

    // 행(주 행 + 접힌 줄)이 두 줄을 넘지 않는다 — 이름 span은 한 줄 말줄임이고 title이 전체 이름이다.
    // 한계 = 주 행 한 줄(줄 높이와 터치 목표 44 중 큰 쪽 + 위아래 여백) + 접힌 줄 한 줄(접힌 줄 줄 높이 + 아래 여백) — 이름이 두 줄로 꺾이면 줄 높이만큼 넘는다.
    const lines = async (row: import("@/test/e2e/helpers/test").Locator) =>
      measureLocator(row, (main) => {
        const fold = main.nextElementSibling;
        const mainCell = main.querySelector("td");
        const foldCell = fold?.querySelector("td");
        const mainStyle = mainCell ? getComputedStyle(mainCell) : null;
        const foldStyle = foldCell ? getComputedStyle(foldCell) : null;
        const number = (value: string | undefined): number => (value ? Number.parseFloat(value) : 0);
        const touch = Math.max(44, number(mainStyle?.lineHeight));
        const mainLimit = touch + number(mainStyle?.paddingTop) + number(mainStyle?.paddingBottom);
        const foldLimit = number(foldStyle?.lineHeight) + number(foldStyle?.paddingTop) + number(foldStyle?.paddingBottom);
        const total = main.getBoundingClientRect().height + (fold && fold.classList.length > 0 ? fold.getBoundingClientRect().height : 0);
        return { total, limit: mainLimit + foldLimit + 2 };
      });
    for (const person of [long.long, long.mixed, long.longRetired]) {
      const row = section.getByRole("row").filter({ hasText: person.name.slice(0, 8) }).first();
      await expect(row).toBeVisible();
      const measured = await lines(row);
      expect.soft(measured.total, `${person.name} 행 높이(두 줄 이내)`).toBeLessThanOrEqual(measured.limit);
      const nameSpan = row.locator("span[title]").first();
      await expect.soft(nameSpan).toHaveAttribute("title", person.name);
      const remove = row.getByRole("button", { name: /떼기/ });
      expect.soft((await visibleBox(remove)).height, `${person.name} 떼기 높이`).toBeGreaterThanOrEqual(44);
    }
    // 퇴직 태그 상자는 행 안에 다 들고 잘리지 않는다.
    const retiredRow = section.getByRole("row").filter({ hasText: long.longRetired.name.slice(0, 8) }).first();
    const tag = retiredRow.getByText("퇴직", { exact: true }).first();
    const [tagBox, rowBox] = [await visibleBox(tag), await visibleBox(retiredRow)];
    expect.soft(tagBox.x + tagBox.width, "퇴직 태그 오른쪽이 행 안").toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
    expect.soft(await measureLocator(tag, (element) => element.scrollWidth <= element.clientWidth), "퇴직 태그 잘림 없음").toBe(true);

    // `떼기` 연결 실패 뒤에도 그 행이 두 줄을 넘지 않는다.
    const failActions = (route: import("@/test/e2e/helpers/test").Route) =>
      route.request().method() === "POST" && route.request().headers()["next-action"] ? route.abort() : route.fallback();
    await detail.route("**/*", failActions);
    const failingRow = section.getByRole("row").filter({ hasText: long.long.name.slice(0, 8) }).first();
    await failingRow.getByRole("button", { name: /떼기/ }).click();
    // 폰에서 팀 칸은 접힌 줄(바로 아래 줄)에만 보인다 — 주 행의 팀 칸은 CSS로 숨는다.
    await expect(failingRow.locator("xpath=following-sibling::tr[1]").getByRole("alert")).toBeVisible();
    const afterFail = await lines(failingRow);
    expect.soft(afterFail.total, "떼기 실패 줄 뒤 행 높이(두 줄 이내)").toBeLessThanOrEqual(afterFail.limit);
    expectMeasured("320px 참여자 섹션(떼기 실패)", await measure(detail));
    await detail.unroute("**/*", failActions);

    // 시트(참여자 더하기)가 열린 상태도 넘치지 않는다 — 폰은 「더보기」 자식으로 연다.
    await detail.locator("#main-content").getByRole("button", { name: "더보기", exact: true }).click();
    await detail.getByRole("button", { name: "참여자 더하기" }).first().click();
    await expect(detail.getByRole("dialog", { name: "참여자 더하기" })).toBeVisible();
    expectMeasured("320px 참여자 더하기 시트", await measure(detail));
    await detail.context().close();
  });

  test("PM이 여는 증빙 고르기 시트(06.1-08 S5) — 폭 320 · 가로 넘침 0 · 1차 · 닫기 높이 ≥ 44", async ({ browser, baseURL }) => {
    test.setTimeout(90_000);
    const fx = await setupExpenseE2E();
    const manager = await createIntakeManager();
    const recordId = await insertRecordFixture(manager, { nameOnDocument: fx.vendorName });
    await setRecordVisibilityFixture(recordId, { visibility: "team", teamId: fx.teamId });
    const created = await createExpenseFromLines(fx.pm.viewer, { lineIds: [fx.lines.tracer.id] });
    const expenseId = created.created[0]?.expenseId;
    if (!expenseId) throw new Error("작성 중 문서를 만들지 못했다");
    const pm = await loginPage(browser, baseURL, fx.pm, { width: 320, height: 640 });
    await pm.goto(`/expenses/${expenseId}`);
    const trigger = pm.getByRole("button", { name: "증빙 고르기 1" });
    await waitForHydration(trigger);
    await trigger.click();
    const dialog = pm.getByRole("dialog", { name: "증빙 고르기" });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[aria-busy]")).toHaveCount(0);
    expectMeasured("320px 증빙 고르기 시트", await measure(pm));
    for (const control of [dialog.getByRole("button", { name: /^증빙 붙이기/ }), dialog.getByRole("button", { name: "닫기" })]) {
      const box = await visibleBox(control);
      expect.soft(box.height, "시트 버튼 높이").toBeGreaterThanOrEqual(44);
    }
    await pm.context().close();
  });

  test("근거 화면 · 손익 블록 폭 320", async ({ page }) => {
    test.setTimeout(90_000);
    // 13-06 — 13자리 금액 줄의 문서 · 증빙 + 현재 견적에 없는 줄의 문서(계산 불가 그룹)를 근거 보기(C)가 본다.
    const { fx, lineIds } = await pnlProject([
      { itemName: "큰 금액 줄", unitPrice: 1_234_567_890, execution: 900_000 },
      { itemName: "끊길 줄", unitPrice: 2_000_000, execution: 1_000_000 },
    ]);
    const [big, cut] = lineIds;
    const approved = await approvedExpenseWithEvidence(fx, big);
    await linkEvidenceRecord(approved.expenseId, { supplyKrw: 100_000, vatKrw: 10_000 });
    await approvedExpenseWithEvidence(fx, cut);
    const second = await createRevisionFromCurrent(fx.pm, { projectId: fx.projectId, fromRevisionId: fx.revisionId });
    await db
      .update(quoteLines)
      .set({ copiedFromLineId: null })
      .where(and(eq(quoteLines.revisionId, second.revisionId), eq(quoteLines.copiedFromLineId, cut ?? "")));
    await loginAccount(page, await makeEvidenceViewer());

    for (const url of [`/pnl/${fx.projectId}`, `/projects/${fx.projectId}`]) {
      await expectNoOverflow(page, url);
      const block = pnlBlock(page);
      // 견적 = 두 줄 합(1,234,567,890 + 2,000,000) — 13자리 글자.
      await expect(block.locator("[data-pnl-value='quote']")).toHaveText("1,236,567,890");
      // 금액 묶음은 꺾이지 않고(nowrap) 블록 · 화면 오른쪽 끝 안에 든다(inline 묶음은 scrollWidth가 0이라 상자 끝으로 잰다).
      const blockRight = await measureLocator(block, (node) => Math.min(node.getBoundingClientRect().right, window.innerWidth));
      const groups = await measureAll(block.locator("[data-pnl-item]"),
        (nodes, limit) => nodes.map((node) => ({ text: node.textContent ?? "", whiteSpace: getComputedStyle(node).whiteSpace, fits: node.getBoundingClientRect().right <= limit + 0.5 })),
        blockRight,
      );
      for (const group of groups) {
        expect.soft(group.whiteSpace, `${url} ${group.text}`).toBe("nowrap");
        expect.soft(group.fits, `${url} ${group.text}`).toBe(true);
      }
      // 숫자 링크 넷 · `문서 보기` 누르는 영역 ≥ 44×44(§3 글 속 링크 — 투명 히트 영역, 보이는 크기 불변 · 13-06 감사 D2 · D3).
      const numberLinks = block.locator("[data-pnl-line='numbers'] a");
      await expect(numberLinks).toHaveCount(4);
      for (const link of await numberLinks.all()) {
        const box = await hitBox(link);
        expect.soft(box.height, `${url} 숫자 링크 히트 영역 높이`).toBeGreaterThanOrEqual(44);
        expect.soft(box.width, `${url} 숫자 링크 히트 영역 폭`).toBeGreaterThanOrEqual(44);
        expect.soft((await tapReach(link)).width, `${url} 숫자 링크 누르는 폭`).toBeGreaterThanOrEqual(44);
      }
      await block.getByRole("button", { name: /^계산 불가 \d+건$/ }).click();
      const docs = block.getByRole("link", { name: "문서 보기", exact: true });
      await expect(docs).toBeVisible();
      const docsBox = await hitBox(docs);
      expect.soft(docsBox.height, `${url} 문서 보기 히트 영역 높이`).toBeGreaterThanOrEqual(44);
      expect.soft(docsBox.width, `${url} 문서 보기 히트 영역 폭`).toBeGreaterThanOrEqual(44);
      expectMeasured(`320px ${url} 이유 줄 펼침`, await measure(page));
    }
    // 근거 표의 금액 칸도 칸 안(넘침 없음).
    await page.goto(`/pnl/${fx.projectId}`);
    const amountCells = await measureAll(page.locator("tbody td"), (cells) =>
      cells.filter((cell) => getComputedStyle(cell).display !== "none" && /\d{1,3}(,\d{3})+/.test(cell.textContent ?? "")).map((cell) => ({ text: cell.textContent ?? "", over: cell.scrollWidth - cell.clientWidth })),
    );
    expect(amountCells.length).toBeGreaterThan(0);
    for (const cell of amountCells) expect.soft(cell.over, `근거 표 금액 칸 ${cell.text}`).toBeLessThanOrEqual(0);
  });

  // 13.1-01(사용자 결정 2026-12-24 「굳기 표시를 폰 접힌 줄로」) — 폰 P1 셋(프로젝트명 5em · 12자리 수익금 · 「실행가 추정」)의 최소 폭 합이
  // 320의 쓸 수 있는 폭을 넘었다. 다른 스펙이 남긴 행에 기대지 않고 가장 넓은 행(수익금 999,999,999,999 · 굳기 실행가 추정)을 직접 만들어 잰다.
  test("손익 목록 — 12자리 수익금 · 실행가 추정 행이 폭 320 · 375에서 넘치지 않고 굳기는 접힌 줄에 있다", async ({ page }) => {
    test.setTimeout(90_000);
    const tag = `P320${randomUUID().slice(0, 8)}`;
    const { fx } = await pnlProject([{ itemName: "큰 수익 줄", unitPrice: 999_999_999_999, execution: 0 }]);
    const name = `${tag} 큰 수익 프로젝트`;
    await db.update(projects).set({ name }).where(eq(projects.id, fx.projectId));
    await loginAccount(page, await makePnlViewer({ pnl: true }));
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 640 });
      await expectNoOverflow(page, `/pnl?q=${tag}`);
      const headers = await page.locator("main table thead th").evaluateAll((nodes) =>
        nodes.filter((node) => getComputedStyle(node).display !== "none").map((node) => node.textContent),
      );
      expect.soft(headers, `${width} 폰 P1 머리글`).toEqual(["프로젝트명", "수익금"]);
      const group = page.locator("main table tbody", { hasText: name });
      await expect(group.locator("tr").first().locator("td").nth(4)).toHaveText("999,999,999,999");
      const folded = group.locator("tr").nth(1);
      await expect(folded).toBeVisible();
      await expect(folded).toContainText("실행가 추정");
    }
  });

  test("PM이 여는 프로젝트 등록·상세(견적 줄 포함)", async ({ page }) => {
    const vendor = await insertVendor(SYSTEM_VIEWER, {
      name: `E2E320클라이언트-${Date.now()}`,
      normalizedName: `e2e320클라이언트-${Date.now()}`,
    });
    const projectName = `E2E320프로젝트-${Date.now()}`;
    try {
      await login(page, DEFAULT_ROLE_ID, { withTeam: true });
      await expectNoOverflow(page, "/projects?new=1");

      await page.getByLabel("클라이언트").selectOption({ label: vendor.name });
      await page.locator("#project-form").getByLabel("팀").selectOption({ index: 1 });
      await page.getByLabel("담당 PM").selectOption({ index: 1 });
      await page.getByLabel("프로젝트명").fill(projectName);
      await page.getByRole("button", { name: "프로젝트 등록" }).click();
      await expect(page).toHaveURL(/\/projects\/.+/);
      const detailUrl = new URL(page.url()).pathname;
      await expectNoOverflow(page, detailUrl);

      // 폰에서는 셀 편집이 없어(§7-3) 「첫 줄 만들기」가 PC 폭에만 있다 — PC 폭에서
      // 줄을 만들고 320으로 돌아와 견적 줄이 있는 상태를 잰다.
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.getByRole("button", { name: /첫 줄 만들기/ }).click();
      await page.setViewportSize({ width: 320, height: 640 });
      await expect(page.locator("tbody tr").nth(1)).toBeVisible();
      expectMeasured(`${detailUrl} 견적 줄 1개`, await measure(page));

      // 공용 ui/table(프로젝트 목록)의 접힌 줄도 같은 선 규칙을 따른다.
      await expectNoOverflow(page, "/projects");
      // 목록은 50건씩이라 다른 스펙이 만든 프로젝트에 밀려 첫 쪽에 없을 수 있다 — 이름으로 좁혀서 본다.
      await expectNoOverflow(page, `/projects?q=${encodeURIComponent(projectName)}`);
      // 이름으로 좁힌 목록은 한 줄이라 마지막 행이다 — SYSTEM §2-4 「마지막 행 선 없음」(04.6-07 `.table tbody:last-of-type`).
      await expectFoldAttached(page, projectName, { last: true });
    } finally {
      await setVendorArchived(SYSTEM_VIEWER, vendor.id, true);
    }
  });
});

// ── 패널 라우트 표(D20)와 패널이 열린 상태의 넘침(D19) ─────────────────────────────────────────────────────────────
// 같은 웨이브 ④의 다른 플랜(14 · 15 · 23)이 옮기는 화면의 행은 이 플랜의 작업 트리에서 아직 옛 폼 화면이라 합본 뒤에만 뜻이 있다 — `@wave-merge`.
// (`fielddefs-*` 는 04.5 라우트 파일이 있어도 04.6-23이 옮기기 전까지 패널이 열리지 않는다. `events-new`는 `routeAvailability`가 판정한다 — certs 프로젝트에서 잰다.)
const WAVE_MERGE_ROUTE_IDS = new Set([
  "people-new",
  "org-new-org",
  "org-new-team",
  "roles-new",
  "cards-new",
  "cards-edit",
  "codes-new",
  "fielddefs-new",
  "fielddefs-edit",
]);

function routeDetails(route: PanelRoute): { tag?: string } {
  return WAVE_MERGE_ROUTE_IDS.has(route.id) ? { tag: "@wave-merge" } : {};
}

// approval-sheet 행은 결재자 계정으로 로그인한다(openPanelRoute) — 그 밖의 행은 시스템 관리자다.
async function openRouteAsAdmin(page: Page, route: PanelRoute): Promise<PanelRouteFixtures> {
  const fixtures = await createPanelRouteFixtures();
  if (route.open !== "approval-sheet") await login(page, SYSADMIN_ROLE_ID);
  await openPanelRoute(page, route, fixtures);
  return fixtures;
}

test.afterAll(async () => {
  await cleanupPanelRouteFixtures();
});

test.describe("패널 라우트 표(D20) — panel-routes.ts", () => {
  const EXPECTED_IDS = [
    "projects-new",
    "projects-copy",
    "vendors-new",
    "vendors-edit",
    "people-new",
    "org-new-org",
    "org-new-team",
    "roles-new",
    "cards-new",
    "cards-edit",
    "codes-new",
    "holidays-new",
    "approvals-sheet",
    "approvals-sheet-pc",
    "fielddefs-new",
    "fielddefs-edit",
    "events-new",
  ];
  const STUB: PanelRouteFixtures = {
    projectId: "p1",
    vendorId: "v1",
    cardId: "c1",
    tableKey: "project_status",
    year: "2026",
    fieldDefId: "f1",
    approver: { email: "a@example.test", password: "x" },
    approvalLabel: "연차",
    cleanup: { vendorIds: [], cardIds: [], fieldDefLabel: null },
  };

  test("PANEL_ROUTES의 id는 공통 §10 표의 16개에 결재 시트 PC 행(approvals-sheet-pc)을 더한 17개와 같다", () => {
    expect(PANEL_ROUTES.map((route) => route.id)).toEqual(EXPECTED_IDS);
  });

  test("resolvePanelRoute는 모든 자리표시를 치환하고, 모르는 자리표시가 든 경로와 값 없는 픽스처는 throw한다", () => {
    for (const route of PANEL_ROUTES) {
      const resolved = resolvePanelRoute(route, STUB);
      expect(resolved, route.id).not.toMatch(/[{}]/);
      expect(resolved.startsWith("/"), route.id).toBe(true);
    }
    expect(resolvePanelRoute({ id: "codes-new", path: "/admin/code-tables?tableKey={tableKey}&new=1" }, STUB)).toBe(
      "/admin/code-tables?tableKey=project_status&new=1",
    );
    expect(() => resolvePanelRoute({ id: "x", path: "/x?id={nope}" }, STUB)).toThrow(/모르는 자리표시/);
    expect(() => resolvePanelRoute({ id: "fielddefs-edit", path: "/y?editId={fieldDefId}" }, { ...STUB, fieldDefId: null })).toThrow(/픽스처 값이 없다/);
  });

  test("routeAvailability는 파일 존재로 머지를 판정하고 기능 스위치 행은 certs 프로젝트에서만 잰다(Q5)", () => {
    const route = (id: string): PanelRoute => {
      const found = PANEL_ROUTES.find((candidate) => candidate.id === id);
      if (!found) throw new Error(id);
      return found;
    };
    const none = () => false;
    const all = () => true;
    // 조건 없는 행 → 잰다(파일 판정을 보지 않는다)
    expect(routeAvailability(route("vendors-new"), "desktop", none)).toEqual({ measure: true });
    // 04.5 행 + 라우트 파일 없음 → 머지 전
    expect(routeAvailability(route("fielddefs-new"), "desktop", none)).toEqual({ measure: false, note: "머지 전 — 04.5" });
    // 04.5 행 + 파일 있음 → 잰다
    expect(routeAvailability(route("fielddefs-edit"), "desktop", all)).toEqual({ measure: true });
    // events-new + 파일 있음 + certs 프로젝트가 아님 → certs 프로젝트에서 잰다
    expect(routeAvailability(route("events-new"), "mobile-375", all)).toEqual({ measure: false, note: "certs 프로젝트에서 잰다" });
    // events-new + 파일 있음 + certs → 잰다
    expect(routeAvailability(route("events-new"), "certs", all)).toEqual({ measure: true });
    // events-new + 파일 없음 → 프로젝트와 무관하게 머지 전
    expect(routeAvailability(route("events-new"), "certs", none)).toEqual({ measure: false, note: "머지 전 — 04.3" });
  });
});

test.describe("폭 320 — 패널이 열린 상태도 가로로 넘치지 않는다 (PANEL_ROUTES)", () => {
  for (const route of PANEL_ROUTES) {
    test(`${route.id}`, routeDetails(route), async ({ page }) => {
      test.setTimeout(90_000);
      await openRouteAsAdmin(page, route);
      expectMeasured(`320px ${route.id}`, await measure(page));
    });
  }
});

// D19 — 태블릿 768에서 패널이 열린 상태. 계약(480 · 700 경계)은 그대로 두고, 문서 넘침 0과 뒤 목록이 보이는 폭을 기록한다.
test.describe("태블릿 768 — 패널 열림", () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  for (const route of PANEL_ROUTES) {
    test(`${route.id}`, routeDetails(route), async ({ page }) => {
      test.setTimeout(90_000);
      await openRouteAsAdmin(page, route);
      expectMeasured(`768px ${route.id}`, await measure(page));
      const box = await visibleBox(page.locator("dialog:modal"));
      const visibleList = Math.round(box.x);
      test.info().annotations.push({ type: "뒤 목록이 보이는 폭", description: `${route.id} — 패널 왼쪽 x = ${visibleList}px (뷰포트 768)` });
      console.log(`  768 ${route.id} · 패널 x=${visibleList} · 폭=${Math.round(box.width)}`);
    });
  }
});
