import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { orgUnits, projectPnlSnapshots, projects, settlementApprovals, teams, users } from "@/db/schema";
import { SYSADMIN_ROLE_ID } from "@/domain/permissions/roles";
import { createVendor } from "@/domain/vendors";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { PURGE_FLAG_TABLES } from "@/domain/cutover/tables";

// 13-02(PL-04 · T-13-08 · T-13-10) — 정산 스냅샷 표. 칸 관계(CHECK) · 유일 · 불변 트리거를 앱 함수가 아니라
// DB에 바로 보내는 문장(psql과 같은 길)으로 본다. 단언 규칙(E-42): drizzle 0.45는 pg 오류를 .cause에 둔다.

type PgCause = { code?: unknown; message?: unknown };

async function pgError(run: () => Promise<unknown>): Promise<PgCause> {
  try {
    await run();
  } catch (error) {
    const cause = (error instanceof Error ? error.cause : null) as PgCause | null;
    return { code: cause?.code, message: cause?.message };
  }
  return { code: null, message: null };
}

const APPEND_ONLY = { code: "P0001", message: "project_pnl_snapshots is append-only" };
const PURGE_FLAG = PURGE_FLAG_TABLES.project_pnl_snapshots;

async function fixture(): Promise<{ projectId: string; settlementId: string; userId: string }> {
  const suffix = randomUUID().slice(0, 8);
  const userId = randomUUID();
  await db.insert(users).values({ id: userId, name: `스냅샷-${suffix}`, email: `${suffix}@test.local`, roleId: SYSADMIN_ROLE_ID });
  const [unit] = await db.insert(orgUnits).values({ name: `본부-${suffix}` }).returning({ id: orgUnits.id });
  if (!unit) throw new Error("본부를 만들지 못했습니다");
  const [team] = await db.insert(teams).values({ orgUnitId: unit.id, name: `팀-${suffix}` }).returning({ id: teams.id });
  if (!team) throw new Error("팀을 만들지 못했습니다");
  const vendor = await createVendor(SYSTEM_VIEWER, { name: `거래처-${suffix}` });
  const [project] = await db
    .insert(projects)
    .values({ number: `S${suffix}`, clientId: vendor.vendor.id, teamId: team.id, pmUserId: userId, name: `스냅샷 ${suffix}`, preEstimateAmountKrw: 0 })
    .returning({ id: projects.id });
  if (!project) throw new Error("프로젝트를 만들지 못했습니다");
  const [settlement] = await db.insert(settlementApprovals).values({ projectId: project.id, drafterId: userId }).returning({ id: settlementApprovals.id });
  if (!settlement) throw new Error("정산 문서를 만들지 못했습니다");
  return { projectId: project.id, settlementId: settlement.id, userId };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

// 기준 1,000,000 · 확정 600,000(= 증빙) · 예상 = 600,000 + 100,000 + 50,000 · 수익금 = 기준 − 확정.
function okRow(f: Fixture, round = 1) {
  return {
    projectId: f.projectId,
    settlementApprovalId: f.settlementId,
    round,
    resultKind: "ok",
    basisKind: "quote",
    basisKrw: 1_000_000,
    quoteKrw: 1_000_000,
    expectedCostKrw: 750_000,
    confirmedCostKrw: 600_000,
    costProvenKrw: 600_000,
    costApprovedKrw: 100_000,
    costEstimatedKrw: 50_000,
    profitKrw: 400_000,
    uncomputableCount: 0,
    excludedKrw: 0,
    trace: { lines: [], orphanDocs: [], uncomputable: [] },
    formulaVersion: 1,
    takenBy: f.userId,
  };
}

function noRevisionRow(f: Fixture) {
  return {
    projectId: f.projectId,
    settlementApprovalId: f.settlementId,
    round: 1,
    resultKind: "no_revision",
    uncomputableCount: 1,
    excludedKrw: 0,
    trace: { lines: [], orphanDocs: [], uncomputable: [{ code: "NO_CURRENT_REVISION", count: 1 }] },
    formulaVersion: 1,
    takenBy: f.userId,
  };
}

async function countSnapshots(settlementId: string): Promise<number> {
  return (await db.select({ id: projectPnlSnapshots.id }).from(projectPnlSnapshots).where(eq(projectPnlSnapshots.settlementApprovalId, settlementId))).length;
}

describe("project_pnl_snapshots — 삽입 · 유일 · CHECK", () => {
  it("result_kind ok 행이 들어가고 수익률 칸 없이 정수 금액을 그대로 돌려준다", async () => {
    const f = await fixture();
    const [row] = await db.insert(projectPnlSnapshots).values(okRow(f)).returning();
    expect(row?.profitKrw).toBe(400_000);
    expect(row?.takenAt).toBeInstanceOf(Date);
    expect(Object.keys(row ?? {}).some((key) => key.toLowerCase().includes("rate"))).toBe(false);
  });

  it("같은 (settlement_approval_id, round) 두 번째 삽입은 유일 위반(23505)이고 다음 round는 들어간다", async () => {
    const f = await fixture();
    await db.insert(projectPnlSnapshots).values(okRow(f));
    expect((await pgError(() => db.insert(projectPnlSnapshots).values(okRow(f)))).code).toBe("23505");
    await db.insert(projectPnlSnapshots).values(okRow(f, 2));
    expect(await countSnapshots(f.settlementId)).toBe(2);
  });

  it.each([
    ["ok인데 금액 칸 하나가 NULL", { profitKrw: null }],
    ["ok인데 basis_kind가 NULL", { basisKind: null }],
    ["확정 비용 ≠ 증빙 비용", { confirmedCostKrw: 650_000, profitKrw: 350_000 }],
    ["예상 비용 ≠ 세 금액 합", { expectedCostKrw: 700_000 }],
    ["수익금 ≠ 기준 − 확정 비용", { profitKrw: 500_000 }],
    ["basis_kind 목록 밖", { basisKind: "contract" }],
    ["result_kind 목록 밖", { resultKind: "partial" }],
    ["round 0", { round: 0 }],
    ["계산 불가 건수 음수", { uncomputableCount: -1 }],
  ])("%s → CHECK 위반(23514)", async (_name, patch) => {
    const f = await fixture();
    expect((await pgError(() => db.insert(projectPnlSnapshots).values({ ...okRow(f), ...patch }))).code).toBe("23514");
    expect(await countSnapshots(f.settlementId)).toBe(0);
  });

  // #414 /review 후속 5 — ok 행의 금액 칸 여덟 개가 각각 NULL이면 거부된다.
  it.each(["basisKrw", "quoteKrw", "expectedCostKrw", "confirmedCostKrw", "costProvenKrw", "costApprovedKrw", "costEstimatedKrw", "profitKrw"] as const)(
    "ok인데 %s가 NULL → CHECK 위반(23514)",
    async (column) => {
      const f = await fixture();
      expect((await pgError(() => db.insert(projectPnlSnapshots).values({ ...okRow(f), [column]: null }))).code).toBe("23514");
      expect(await countSnapshots(f.settlementId)).toBe(0);
    },
  );

  it("result_kind no_revision 행은 금액 칸 · basis_kind 없이 들어간다", async () => {
    const f = await fixture();
    await db.insert(projectPnlSnapshots).values(noRevisionRow(f));
    expect(await countSnapshots(f.settlementId)).toBe(1);
  });

  // 13-01 PnlNoRevisionResult는 basisKind만 값을 싣고 금액 여덟 칸은 모두 null이다 — basis_kind는 허용, 금액은 거부.
  it("result_kind no_revision 행은 basis_kind를 실어도 들어간다", async () => {
    const f = await fixture();
    await db.insert(projectPnlSnapshots).values({ ...noRevisionRow(f), basisKind: "issued" });
    expect(await countSnapshots(f.settlementId)).toBe(1);
  });

  it.each([
    ["basis_krw", { basisKrw: 1_000_000 }],
    ["quote_krw", { quoteKrw: 1_000_000 }],
    ["expected_cost_krw", { expectedCostKrw: 0 }],
    ["confirmed_cost_krw", { confirmedCostKrw: 0 }],
    ["cost_proven_krw", { costProvenKrw: 0 }],
    ["cost_approved_krw", { costApprovedKrw: 0 }],
    ["cost_estimated_krw", { costEstimatedKrw: 0 }],
    ["profit_krw", { profitKrw: 0 }],
  ])("no_revision인데 %s 금액 있음 → CHECK 위반(23514)", async (_name, patch) => {
    const f = await fixture();
    expect((await pgError(() => db.insert(projectPnlSnapshots).values({ ...noRevisionRow(f), ...patch }))).code).toBe("23514");
    expect(await countSnapshots(f.settlementId)).toBe(0);
  });
});

describe("project_pnl_snapshots 불변 트리거 — 앱 밖 문장", () => {
  it("UPDATE는 P0001 · append-only로 거부되고 값이 그대로다", async () => {
    const f = await fixture();
    await db.insert(projectPnlSnapshots).values(okRow(f));
    expect(await pgError(() => db.execute(sql`UPDATE project_pnl_snapshots SET profit_krw = 0 WHERE settlement_approval_id = ${f.settlementId}`))).toEqual(APPEND_ONLY);
    const [row] = await db.select().from(projectPnlSnapshots).where(eq(projectPnlSnapshots.settlementApprovalId, f.settlementId));
    expect(row?.profitKrw).toBe(400_000);
  });

  it("설정 없는 DELETE는 P0001로 거부되고 행이 남는다", async () => {
    const f = await fixture();
    await db.insert(projectPnlSnapshots).values(okRow(f));
    expect(await pgError(() => db.execute(sql`DELETE FROM project_pnl_snapshots WHERE settlement_approval_id = ${f.settlementId}`))).toEqual(APPEND_ONLY);
    expect(await countSnapshots(f.settlementId)).toBe(1);
  });

  it("TRUNCATE는 P0001로 거부된다 — 같은 tx에서 삭제 허용 설정을 켜도 거부된다", async () => {
    const f = await fixture();
    await db.insert(projectPnlSnapshots).values(okRow(f));
    expect(await pgError(() => db.execute(sql`TRUNCATE project_pnl_snapshots`))).toEqual(APPEND_ONLY);
    expect(
      await pgError(() =>
        db.transaction(async (tx) => {
          await tx.execute(sql`select set_config(${PURGE_FLAG}, 'on', true)`);
          await tx.execute(sql`TRUNCATE project_pnl_snapshots`);
        }),
      ),
    ).toEqual(APPEND_ONLY);
    expect(await countSnapshots(f.settlementId)).toBe(1);
  });

  // #414 /review 후속 5 — 부모 표 TRUNCATE … CASCADE도 스냅샷 표 TRUNCATE 트리거에 걸린다. 혹시 통과하면 되돌림 예외로 표를 지킨다.
  it("TRUNCATE settlement_approvals CASCADE는 append-only로 거부되고 스냅샷 행이 남는다", async () => {
    const f = await fixture();
    await db.insert(projectPnlSnapshots).values(okRow(f));
    const passed = new Error("TRUNCATE가 통과함 — 되돌림");
    expect(
      await pgError(() =>
        db.transaction(async (tx) => {
          await tx.execute(sql`TRUNCATE settlement_approvals CASCADE`);
          throw passed;
        }),
      ),
    ).toEqual(APPEND_ONLY);
    expect(await countSnapshots(f.settlementId)).toBe(1);
    expect((await db.select({ id: settlementApprovals.id }).from(settlementApprovals).where(eq(settlementApprovals.id, f.settlementId))).length).toBe(1);
  });

  it("삭제 허용 설정을 켠 tx에서 DELETE는 통과하고 같은 tx의 UPDATE는 여전히 거부 · 다음 tx의 설정 없는 DELETE는 다시 거부", async () => {
    const f = await fixture();
    const g = await fixture();
    await db.insert(projectPnlSnapshots).values([okRow(f), okRow(g)]);

    await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config(${PURGE_FLAG}, 'on', true)`);
      const deleted = await tx.execute(sql`DELETE FROM project_pnl_snapshots WHERE settlement_approval_id = ${f.settlementId}`);
      expect(deleted.rowCount).toBe(1);
    });
    expect(await countSnapshots(f.settlementId)).toBe(0);

    expect(
      await pgError(() =>
        db.transaction(async (tx) => {
          await tx.execute(sql`select set_config(${PURGE_FLAG}, 'on', true)`);
          await tx.execute(sql`UPDATE project_pnl_snapshots SET profit_krw = 0 WHERE settlement_approval_id = ${g.settlementId}`);
        }),
      ),
    ).toEqual(APPEND_ONLY);

    expect(await pgError(() => db.execute(sql`DELETE FROM project_pnl_snapshots WHERE settlement_approval_id = ${g.settlementId}`))).toEqual(APPEND_ONLY);
    expect(await countSnapshots(g.settlementId)).toBe(1);
  });
});
