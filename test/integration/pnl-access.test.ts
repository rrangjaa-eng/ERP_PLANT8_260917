import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { projects, quoteLines } from "@/db/schema";
import { pnlDocVisibility } from "@/domain/pnl/access";
import { loadPnlList, loadProjectPnl, resolvePnl, type PnlListView } from "@/domain/pnl/load";
import { DEFAULT_ROLE_ID, TEAM_LEAD_ROLE_ID } from "@/domain/permissions/roles";
import { createProject } from "@/domain/projects";
import { changeProjectStatus } from "@/domain/projects/status";
import { getCurrentQuoteRevision, saveQuoteLines } from "@/domain/quotes/lines";
import { createRevisionFromCurrent } from "@/domain/quotes/revisions";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertRole } from "@/repositories/roles";
import { insertVendor } from "@/repositories/vendors";
import { firstSelectableSubcategory } from "@/test/support/quote-subcategory";
import { makePerson, teamIdByName } from "./approvals-fixtures";
import { setupExpenseProject, testVendorAccount, type ExpenseFixture } from "./fixtures/expenses";
import { approvedExpenseWithEvidence } from "./fixtures/payments";
import { clearPreSettleBlockers, linkCardUsage } from "./fixtures/settlements";

// 13-01(PL-03 · PL-07) — 손익 보기(B) · 근거 보기(C) 판정과 키 부재. 계급은 픽스처로 직접 만든다(시드 기본은 pnl 메뉴 없음 · pnl.amount 숨김).
// A = pnl 보기 없음(또는 금액 항목 숨김) · B = 손익 보기 · C = 근거 보기(pnl.amount) · G = B에서 project.value만 숨김 · G+C = C에서 project.value만 숨김.

const INFO_ITEMS = [
  "project.value",
  "quote.amount",
  "revenue.issued_amount",
  "pnl.amount",
  "expense.value",
  "expense.amount",
  "card_usage.value",
  "card_usage.amount",
] as const;

type RoleOpts = { pnl?: boolean; hidden?: readonly string[]; viewScope?: "company" | "team" | "own"; teamName?: string; archive?: boolean };

async function personWith(opts: RoleOpts = {}): Promise<Viewer> {
  const tag = randomUUID().slice(0, 8);
  const role = await insertRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `손익계급-${tag}`, workScope: "team", viewScope: opts.viewScope ?? "company" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses", action: "view", allowed: true });
  if (opts.pnl ?? true) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "pnl", action: "view", allowed: true });
  if (opts.archive) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "admin.archive", action: "view", allowed: true });
  for (const infoItem of INFO_ITEMS) await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: !(opts.hidden ?? []).includes(infoItem) });
  return makePerson(`손익사람-${tag}`, role.id, opts.teamName ?? null);
}

const B_HIDDEN = ["pnl.amount"] as const;
const roleB = () => personWith({ hidden: B_HIDDEN });
const roleC = (opts: Omit<RoleOpts, "hidden"> = {}) => personWith(opts);

async function mustList(viewer: Viewer): Promise<PnlListView> {
  const view = await loadPnlList(viewer, { year: "all" });
  if (!view) throw new Error("손익 목록 없음");
  return view;
}

// 정산 조건이 찬(종료일 지남 · 발행 · 카드 연결) 진행 프로젝트 — 목록 입구가 자동 정산을 부르면 정산 중이 된다.
async function endedInProgressProject(): Promise<string> {
  const pm = await makePerson("박서연", DEFAULT_ROLE_ID, "기획1팀");
  const lead = await makePerson("김도윤", TEAM_LEAD_ROLE_ID, "기획1팀");
  const client = await insertVendor(SYSTEM_VIEWER, { name: `손익클라이언트-${randomUUID()}`, normalizedName: `손익클라이언트-${randomUUID()}`, ...testVendorAccount() });
  const project = await createProject(pm, { clientId: client.id, teamId: await teamIdByName("기획1팀"), pmUserId: pm.id, name: "끝난 진행", startDate: "2026-01-05", endDate: "2026-03-31" });
  const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
  if (!revision) throw new Error("1차 차수 없음");
  const subcategory = (await firstSelectableSubcategory()).value;
  const saved = await saveQuoteLines(SYSTEM_VIEWER, revision.id, {
    rows: [
      {
        id: randomUUID(),
        isNew: true as const,
        subcategory,
        itemName: "무대 제작",
        vendorId: null,
        unitPrice: { currency: "KRW" as const, amount: 13_400_000, fxRate: 1 },
        execution: { currency: "KRW" as const, amount: 12_400_000, fxRate: 1 },
      },
    ],
  });
  await changeProjectStatus(lead, project.id, { from: "bidding", to: "in_progress" });
  await clearPreSettleBlockers(pm, project.id, saved.lines.map((line) => line.id));
  return project.id;
}

async function statusOf(projectId: string): Promise<string | undefined> {
  const [row] = await db.select({ status: projects.status }).from(projects).where(eq(projects.id, projectId));
  return row?.status;
}

// 2차를 만들고 복사 계보를 끊는다 — 1차 줄에 붙은 문서는 현재 차수에 닿지 않는 「줄 없는 문서」가 된다(시험 전용 조작).
async function orphanCurrentDocs(fx: ExpenseFixture): Promise<void> {
  const second = await createRevisionFromCurrent(fx.pm, { projectId: fx.projectId, fromRevisionId: fx.revisionId });
  await db.update(quoteLines).set({ copiedFromLineId: null }).where(eq(quoteLines.revisionId, second.revisionId));
}

async function orphanEntry(projectId: string) {
  return (await resolvePnl([projectId])).get(projectId)?.result.uncomputable.find((entry) => entry.code === "ORPHAN_DOC");
}

const PROJECT_KEYS = ["id", "number", "name", "status", "clientName", "pmUserName"] as const;

describe("손익 보기 판정(13-01 Task 3)", () => {
  it("A 계급 — pnl 보기 없음 · 금액 항목 숨김이면 목록 · 상세 null이고, 목록을 불러도 프로젝트 상태가 그대로다", async () => {
    const projectId = await endedInProgressProject();
    const noMenu = await personWith({ pnl: false });
    const hiddenQuote = await personWith({ hidden: ["quote.amount"] });
    const hiddenIssued = await personWith({ hidden: ["revenue.issued_amount"] });
    for (const viewer of [noMenu, hiddenQuote, hiddenIssued]) {
      expect(await loadPnlList(viewer, { year: "all" })).toBeNull();
      expect(await loadProjectPnl(viewer, projectId)).toBeNull();
    }
    expect(await statusOf(projectId)).toBe("in_progress");
  }, 60_000);

  it("B 계급 — 숫자 · 굳기 · weakestTier · 계산 불가는 있고 drillable · 줄 없는 문서 금액 키는 없다", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    const viewer = await roleB();
    const dto = await loadProjectPnl(viewer, fx.projectId);
    if (!dto) throw new Error("B 상세 없음");
    for (const key of ["profitKrw", "expectedCostKrw", "confirmedCostKrw", "costByTier", "weakestTier", "uncomputable", "profitRatePct"] as const) {
      expect(key in dto).toBe(true);
    }
    expect("drillable" in dto).toBe(false);
    expect("orphanAmountKrw" in dto).toBe(false);
    const [row] = (await mustList(viewer)).rows;
    if (!row) throw new Error("B 목록 행 없음");
    expect("drillable" in row).toBe(false);
    expect("orphanAmountKrw" in row).toBe(false);
    expect(row.profitKrw).toBe(dto.profitKrw);
  }, 60_000);

  it("C 계급 — drillable true(상세 · 목록 행)", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    const viewer = await roleC();
    expect((await loadProjectPnl(viewer, fx.projectId))?.drillable).toBe(true);
    expect((await mustList(viewer)).rows[0]?.drillable).toBe(true);
  }, 60_000);

  it("줄 없는 문서 보임 — C이고 줄 없는 문서를 모두 보면 orphanAmountKrw가 실린다(B는 키 없음)", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await orphanCurrentDocs(fx);
    const entry = await orphanEntry(fx.projectId);
    expect(entry?.count).toBe(1);

    const c = await loadProjectPnl(await roleC(), fx.projectId);
    expect(c?.orphanAmountKrw).toBe(entry?.amountKrw);
    expect(c?.uncomputable).toContainEqual({ code: "ORPHAN_DOC", count: 1 });
    const b = await loadProjectPnl(await roleB(), fx.projectId);
    if (!b) throw new Error("B 상세 없음");
    expect("orphanAmountKrw" in b).toBe(false);
    expect(b.uncomputable).toContainEqual({ code: "ORPHAN_DOC", count: 1 });
  }, 60_000);

  it("줄 없는 문서 숨김 — 그중 하나가 그 계급에 안 보이는 카드 사용이면 금액 키 없이 건수만", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await linkCardUsage(fx.pm, fx.lines.noVendor);
    await orphanCurrentDocs(fx);
    expect((await orphanEntry(fx.projectId))?.count).toBe(2);

    // 회사 전체 계급은 카드 범위도 전체라(카드 목록과 같은 판정) 둘 다 보인다 — 금액이 실린다.
    expect((await loadProjectPnl(await roleC(), fx.projectId))?.orphanAmountKrw).toBe((await orphanEntry(fx.projectId))?.amountKrw);
    // 팀 범위 계급은 프로젝트 · 지출결의는 보지만 남의 개인 카드 사용은 범위 밖이다.
    const teamC = await roleC({ viewScope: "team", teamName: "기획1팀" });
    const orphans = (await resolvePnl([fx.projectId])).get(fx.projectId)?.orphanDocs ?? [];
    const seen = await pnlDocVisibility(teamC, orphans);
    expect(orphans.filter((doc) => seen.has(doc.id)).map((doc) => doc.kind)).toEqual(["expense"]);
    const dto = await loadProjectPnl(teamC, fx.projectId);
    if (!dto) throw new Error("C 상세 없음");
    expect(dto.drillable).toBe(true);
    expect("orphanAmountKrw" in dto).toBe(false);
    expect(dto.uncomputable).toContainEqual({ code: "ORPHAN_DOC", count: 2 });
  }, 60_000);

  // 금액 항목 문턱(결정 P15) — 범위로는 다 보이는 회사 전체 C 계급에서 금액 항목 하나만 숨기면 그 종류 문서가 안 보이고 줄 없는 금액이 실리지 않는다.
  it("줄 없는 문서 숨김 — 지출결의 금액(expense.amount)을 못 보는 C는 금액 키 없이 건수만", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    await orphanCurrentDocs(fx);
    expect((await orphanEntry(fx.projectId))?.count).toBe(1);

    const viewer = await personWith({ hidden: ["expense.amount"] });
    expect((await pnlDocVisibility(viewer, [{ id: approved.expenseId, kind: "expense" }])).size).toBe(0);
    const dto = await loadProjectPnl(viewer, fx.projectId);
    if (!dto) throw new Error("C 상세 없음");
    expect(dto.drillable).toBe(true);
    expect("orphanAmountKrw" in dto).toBe(false);
    expect(dto.uncomputable).toContainEqual({ code: "ORPHAN_DOC", count: 1 });
  }, 60_000);

  it("줄 없는 문서 숨김 — 카드 사용 금액(card_usage.amount)을 못 보는 C는 금액 키 없이 건수만", async () => {
    const fx = await setupExpenseProject();
    const usageId = await linkCardUsage(fx.pm, fx.lines.noVendor);
    await orphanCurrentDocs(fx);
    const entry = await orphanEntry(fx.projectId);
    expect(entry?.count).toBe(1);
    // 같은 범위의 C는 보고 금액이 실린다 — 숨김은 금액 항목 때문이다.
    expect((await loadProjectPnl(await roleC(), fx.projectId))?.orphanAmountKrw).toBe(entry?.amountKrw);

    const viewer = await personWith({ hidden: ["card_usage.amount"] });
    expect((await pnlDocVisibility(viewer, [{ id: usageId, kind: "card" }])).size).toBe(0);
    const dto = await loadProjectPnl(viewer, fx.projectId);
    if (!dto) throw new Error("C 상세 없음");
    expect("orphanAmountKrw" in dto).toBe(false);
    expect(dto.uncomputable).toContainEqual({ code: "ORPHAN_DOC", count: 1 });
  }, 60_000);

  // S1 — 판정 입력은 id · 종류뿐이다. 기안자 · 번호는 함수가 DB에서 읽는다(호출자가 준 값을 믿지 않는다).
  it("문서 보임 판정 — 기안자 · 번호를 DB에서 읽는다: 호출자가 기안자를 자기로 넣어도 남의 문서는 범위 밖이면 안 보인다", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);

    const company = await roleC();
    expect([...(await pnlDocVisibility(company, [{ id: approved.expenseId, kind: "expense" }]))]).toEqual([approved.expenseId]);
    // 없는 id는 보이지 않는다.
    expect((await pnlDocVisibility(company, [{ id: randomUUID(), kind: "expense" }])).size).toBe(0);

    const own = await personWith({ viewScope: "own" });
    const spoofed = { id: approved.expenseId, kind: "expense" as const, drafterId: own.id, number: null };
    expect((await pnlDocVisibility(own, [spoofed])).size).toBe(0);
  }, 60_000);

  it("범위 밖 · 없는 id · UUID 아닌 id → 상세 null, 목록에 범위 밖 행 없음", async () => {
    const fx = await setupExpenseProject();
    const own = await personWith({ viewScope: "own" });
    expect(await loadProjectPnl(own, fx.projectId)).toBeNull();
    expect((await mustList(own)).rows).toEqual([]);
    const c = await roleC();
    expect(await loadProjectPnl(c, randomUUID())).toBeNull();
    expect(await loadProjectPnl(c, "not-a-uuid")).toBeNull();
    expect(await loadProjectPnl(c, fx.projectId)).not.toBeNull();
  }, 60_000);

  it("보관 — 범위 안 보관 프로젝트는 보관 열람권 없으면 null, 있으면 값", async () => {
    const fx = await setupExpenseProject();
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, fx.projectId));
    expect(await loadProjectPnl(await roleC(), fx.projectId)).toBeNull();
    expect(await loadProjectPnl(await roleC({ archive: true }), fx.projectId)).not.toBeNull();
  }, 60_000);

  it("프로젝트 정보 숨김 — G · G+C 행에 숫자는 있고 프로젝트 칸 여섯은 없으며 합계는 B와 같고 직렬화에 id · 이름이 없다", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    const [project] = await db.select({ name: projects.name }).from(projects).where(eq(projects.id, fx.projectId));
    if (!project) throw new Error("프로젝트 없음");

    const b = await mustList(await roleB());
    expect(b.rows[0]?.id).toBe(fx.projectId);
    const g = await personWith({ hidden: [...B_HIDDEN, "project.value"] });
    const gc = await personWith({ hidden: ["project.value"] });
    for (const viewer of [g, gc]) {
      const view = await mustList(viewer);
      expect(view.rows).toHaveLength(b.rows.length);
      for (const row of view.rows) {
        for (const key of PROJECT_KEYS) expect(key in row).toBe(false);
        expect("drillable" in row).toBe(viewer === gc);
        for (const key of ["profitKrw", "expectedCostKrw", "confirmedCostKrw", "weakestTier", "costByTier"] as const) expect(key in row).toBe(true);
      }
      expect(view.totals).toEqual(b.totals);
      const serialized = JSON.stringify(view);
      expect(serialized).not.toContain(fx.projectId);
      expect(serialized).not.toContain(project.name);
    }
  }, 60_000);

  // cso F-1 — project.value를 못 보는 계급이 이름 · 상태 · 팀 거르개로 익명 행을 특정하지 못하게 서버가 그 거르개를 버린다(기간 · 쪽은 그대로).
  it("프로젝트 정보 숨김 — G · G+C는 q · status · teamId를 무시해 거르개 없는 결과와 같고, B는 그대로 건다", async () => {
    const hiddenName = `숨은${randomUUID().slice(0, 8)}`;
    await namedProject(hiddenName);
    const filtered = { year: "all", q: hiddenName, status: "completed", teamId: await teamIdByName("기획1팀") };

    const b = await loadPnlList(await roleB(), { year: "all", q: hiddenName });
    expect(b?.totalCount).toBe(1);
    expect(b?.projectFilters).toBe(true);

    for (const viewer of [await personWith({ hidden: [...B_HIDDEN, "project.value"] }), await personWith({ hidden: ["project.value"] })]) {
      const unfiltered = await mustList(viewer);
      const view = await loadPnlList(viewer, filtered);
      expect(view?.projectFilters).toBe(false);
      expect(view?.totalCount).toBe(unfiltered.totalCount);
      expect(view?.totals).toEqual(unfiltered.totals);
      expect(view?.params).toEqual(unfiltered.params);
      expect(view?.hasFilter).toBe(unfiltered.hasFilter);
    }
  }, 60_000);

  it("이름 검색 — q의 % · _ · \\는 와일드카드가 아니라 글자 그대로 찾는다", async () => {
    const tag = `PLE${randomUUID().slice(0, 8)}`;
    for (const name of [`${tag}A_B`, `${tag}AxB`, `${tag}A\\B`]) await namedProject(name);
    const viewer = await roleB();
    const count = async (q: string) => (await loadPnlList(viewer, { year: "all", q }))?.totalCount;
    expect(await count(tag)).toBe(3);
    expect(await count(`${tag}A_B`)).toBe(1);
    expect(await count(`${tag}A%B`)).toBe(0);
    expect(await count(`${tag}A\\B`)).toBe(1);
  }, 60_000);
});

async function namedProject(name: string): Promise<string> {
  const pm = await makePerson("박서연", DEFAULT_ROLE_ID, "기획1팀");
  const client = await insertVendor(SYSTEM_VIEWER, { name: `손익클라이언트-${randomUUID()}`, normalizedName: `손익클라이언트-${randomUUID()}`, ...testVendorAccount() });
  const project = await createProject(pm, { clientId: client.id, teamId: await teamIdByName("기획1팀"), pmUserId: pm.id, name, startDate: "2026-01-05", endDate: "2026-03-31" });
  return project.id;
}
