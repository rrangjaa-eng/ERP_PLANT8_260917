import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { projects } from "@/db/schema";
import { loadPnlEvidence, pnlEvidenceGate, type PnlEvidenceView } from "@/domain/pnl/evidence";
import { resolvePnl } from "@/domain/pnl/load";
import { DEFAULT_ROLE_ID, TEAM_LEAD_ROLE_ID } from "@/domain/permissions/roles";
import { createProject } from "@/domain/projects";
import { changeProjectStatus } from "@/domain/projects/status";
import { getCurrentQuoteRevision, saveQuoteLines } from "@/domain/quotes/lines";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertRole } from "@/repositories/roles";
import { insertVendor } from "@/repositories/vendors";
import { firstSelectableSubcategory } from "@/test/support/quote-subcategory";
import { makePerson, teamIdByName } from "./approvals-fixtures";
import { setupExpenseProject, testVendorAccount } from "./fixtures/expenses";
import { approvedExpenseWithEvidence } from "./fixtures/payments";
import { clearPreSettleBlockers } from "./fixtures/settlements";

// 13-05(PL-03 · PL-06) — 근거 화면 `/pnl/{id}` 로더 · 문턱. 계급은 픽스처로 직접 만든다(시드 기본은 pnl 메뉴 없음 · pnl.amount 숨김 — PL-07).
// B = 손익 보기(pnl.amount 숨김) · C = 근거 보기(B + pnl.amount).

const INFO_ITEMS = [
  "project.value",
  "quote.amount",
  "revenue.issued_amount",
  "pnl.amount",
  "expense.value",
  "expense.amount",
  "card_usage.value",
  "card_usage.amount",
  "evidence.value",
  "evidence.amount",
] as const;

type RoleOpts = { pnl?: boolean; hidden?: readonly string[]; viewScope?: "company" | "team" | "own"; teamName?: string; archive?: boolean };

async function personWith(opts: RoleOpts = {}): Promise<Viewer> {
  const tag = randomUUID().slice(0, 8);
  const role = await insertRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `근거계급-${tag}`, workScope: "team", viewScope: opts.viewScope ?? "company" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses", action: "view", allowed: true });
  if (opts.pnl ?? true) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "pnl", action: "view", allowed: true });
  if (opts.archive) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "admin.archive", action: "view", allowed: true });
  for (const infoItem of INFO_ITEMS) await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: !(opts.hidden ?? []).includes(infoItem) });
  return makePerson(`근거사람-${tag}`, role.id, opts.teamName ?? null);
}

const roleB = () => personWith({ hidden: ["pnl.amount"] });
const roleC = (opts: Omit<RoleOpts, "hidden"> = {}) => personWith(opts);

async function mustView(viewer: Viewer, projectId: string, opts: Parameters<typeof loadPnlEvidence>[2] = {}): Promise<PnlEvidenceView> {
  const view = await loadPnlEvidence(viewer, projectId, opts);
  if (!view) throw new Error("근거 화면 없음");
  return view;
}

// 정산 조건이 찬(종료일 지남 · 발행 · 카드 연결) 진행 프로젝트 — findProject가 자동 정산을 부르면 정산 중이 된다(pnl-access.test.ts와 같은 꼴).
async function endedInProgressProject(): Promise<string> {
  const pm = await makePerson("박서연", DEFAULT_ROLE_ID, "기획1팀");
  const lead = await makePerson("김도윤", TEAM_LEAD_ROLE_ID, "기획1팀");
  const client = await insertVendor(SYSTEM_VIEWER, { name: `근거클라이언트-${randomUUID()}`, normalizedName: `근거클라이언트-${randomUUID()}`, ...testVendorAccount() });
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

describe("근거 화면 한 길(13-05 Task 1)", () => {
  it("C 계급 — 줄마다 그룹 하나, 승인 지출결의는 그 줄 아래 문서 행(번호 · 공급가액 · 굳기 = 트레이스 값)", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const view = await mustView(await roleC(), fx.projectId);

    const trace = (await resolvePnl([fx.projectId])).get(fx.projectId)?.result.lines.find((line) => line.lineId === fx.lines.withVendor);
    const traceDoc = trace?.docs.find((doc) => doc.docId === approved.expenseId);
    if (!trace || !traceDoc) throw new Error("트레이스 없음");

    const group = view.groups.find((entry) => entry.lineId === fx.lines.withVendor);
    if (!group) throw new Error("그룹 없음");
    expect(group.no).toBe(trace.no);
    expect(group.label).toBe("무대 제작");
    expect(group.rows).toHaveLength(1);
    const [row] = group.rows ?? [];
    expect(row?.kind).toBe("expense");
    expect(row?.docId).toBe(approved.expenseId);
    expect(row?.number).toBe(approved.number);
    expect(row?.href).toBe(`/expenses/${approved.expenseId}`);
    expect(row?.vendorName).toBe("스테이지원");
    expect(row?.amountKrw).toBe(traceDoc.amountKrw);
    expect(row?.tier).toBe(traceDoc.tier);
    expect(row?.tier).toBe("proven");
    expect(view.summary.drillable).toBe(true);
    expect(view.project.id).toBe(fx.projectId);
    // 그룹 순서 = 줄 번호 순서(문서 없는 줄도 그룹이 있다).
    expect(view.groups.map((entry) => entry.no)).toEqual([1, 2, 3]);
  }, 60_000);

  it("B · 범위 밖 · 없는 id · UUID 아닌 문자열 → null(문턱도 null)", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    const b = await roleB();
    const own = await personWith({ viewScope: "own" });
    const c = await roleC();
    expect(await loadPnlEvidence(b, fx.projectId)).toBeNull();
    expect(await pnlEvidenceGate(b, fx.projectId)).toBeNull();
    expect(await loadPnlEvidence(own, fx.projectId)).toBeNull();
    expect(await pnlEvidenceGate(own, fx.projectId)).toBeNull();
    expect(await loadPnlEvidence(c, randomUUID())).toBeNull();
    expect(await loadPnlEvidence(c, "not-a-uuid")).toBeNull();
    expect(await pnlEvidenceGate(c, "not-a-uuid")).toBeNull();
    expect((await pnlEvidenceGate(c, fx.projectId))?.id).toBe(fx.projectId);
  }, 60_000);

  it("보관 — 범위 안 보관 프로젝트는 보관 열람권 없는 C에게 null, 있으면 값(결정 P13)", async () => {
    const fx = await setupExpenseProject();
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, fx.projectId));
    expect(await loadPnlEvidence(await roleC(), fx.projectId)).toBeNull();
    expect(await pnlEvidenceGate(await roleC(), fx.projectId)).toBeNull();
    expect(await loadPnlEvidence(await roleC({ archive: true }), fx.projectId)).not.toBeNull();
  }, 60_000);

  it("쓰기 없음 — 자동 정산 조건이 찬 프로젝트를 B · A가 부르면 null이고 상태가 그대로, C는 문턱이 정산을 부른다", async () => {
    const projectId = await endedInProgressProject();
    const noMenu = await personWith({ pnl: false });
    for (const viewer of [await roleB(), noMenu]) {
      expect(await pnlEvidenceGate(viewer, projectId)).toBeNull();
      expect(await loadPnlEvidence(viewer, projectId)).toBeNull();
    }
    expect(await statusOf(projectId)).toBe("in_progress");
    expect(await pnlEvidenceGate(await roleC(), projectId)).not.toBeNull();
    expect(await statusOf(projectId)).toBe("settling");
  }, 60_000);
});
