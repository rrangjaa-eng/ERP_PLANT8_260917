import { pathToFileURL } from "node:url";
import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, like, or, sql } from "drizzle-orm";
import { closeDb, db } from "@/db/client";
import {
  evidenceRecordLinks,
  approvalInstances,
  approvalRoutes,
  approvalSteps,
  corpCardUsages,
  corpCards,
  expenseEvidenceReviews,
  expenseDateChangeRequests,
  expensePayments,
  expenses,
  files,
  notificationLog,
  orgUnits,
  projectMembers,
  projectPnlSnapshots,
  projects,
  purchaseRequests,
  quoteLines,
  quoteRevisions,
  reserveEntries,
  revenueEntries,
  revenueIssueRequests,
  settlementApprovals,
  teamMemberships,
  teams,
  uploadIntents,
  users,
  vendors,
} from "@/db/schema";
import { archive, restore } from "@/domain/archive";
import { createAccount } from "@/domain/auth/accounts";
import { createCorpCard } from "@/domain/corp-cards";
import { createExpenseFromLines, createTeamExpenseDraft, saveExpenseDraft, submitExpense } from "@/domain/expenses";
import { assignTeam, createOrgUnit, createTeam, listTeams } from "@/domain/org";
import { CEO_ROLE_ID, DEFAULT_ROLE_ID, DIVISION_HEAD_ROLE_ID, TEAM_LEAD_ROLE_ID } from "@/domain/permissions/roles";
import { createProject } from "@/domain/projects";
import { applyAutoSettlement } from "@/domain/projects/auto-transition";
import { changeProjectStatus } from "@/domain/projects/status";
import { getCurrentQuoteRevision, saveQuoteLines } from "@/domain/quotes/lines";
import { setCustomerApproval } from "@/domain/quotes/revisions";
import { saveRevenue } from "@/domain/revenue";
import { createVendor } from "@/domain/vendors";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { PURGE_FLAG_TABLES } from "@/domain/cutover/tables";
import { addDays } from "@/lib/kst-date";
import { seoulToday } from "@/lib/dates";
import { approvalBasis } from "@/repositories/quote-revisions";
import { insertFile } from "@/repositories/files";
import { listCodeItems } from "@/repositories/code-tables";
import { listOrgSnapshot } from "@/repositories/org-snapshot";
import { QUOTE_SUBCATEGORY_TABLE_KEY } from "@/domain/projects/references";

// 스테이징 목록 · 상세 화면 확인용 견본 데이터 CLI(seed | purge) — 기존 CLI 번들(dist/cli)의 한 진입점이라 seed Cloud Run Job을 args만 바꿔
// 실행한다. 모든 쓰기는 domain 서비스 함수를 호출만 한다(권한 · 게이트 · 번호 · 결재선 그대로). 견본은 표시 이름 「[테스트] 」 접두어와
// 견본 사용자 이메일(demo-…@plant8-demo.test)로만 고른다 — purge도 같은 기준으로만 지운다.
// Job에는 암호화 키 · 증빙 버킷이 없다 — 거래처 계좌번호(암호화 칸)와 실제 증빙 객체 업로드는 쓰지 않는다. 증빙 파일은 행만 넣는다(객체 없음).
// 임시 비밀번호는 버린다 — 출력 · 로그에 없다(견본 사용자는 로그인에 쓰지 않는다).

export const DEMO_NAME_PREFIX = "[테스트] ";
export const DEMO_EMAIL_LIKE = "demo-%@plant8-demo.test";
// 견본 사용자 이메일은 PEOPLE 키로 만든 정확한 목록과 purge가 바꾼 archived-… 형식뿐이다(better-auth가 이메일을 소문자로 저장한다).
const ARCHIVED_EMAIL_LIKE = "archived-%@plant8-demo.test";

const named = (name: string) => `${DEMO_NAME_PREFIX}${name}`;

// 견본 조직 — 견본 PM · 팀장 · 본부장은 실제 팀(기획1팀)이 아니라 이 전용 본부 · 팀에 둔다(실제 팀 화면 · 결재선에 견본이 끼지 않게).
const DEMO_ORG_UNIT_NAME = named("견본본부");
const DEMO_TEAM_NAME = named("견본팀");
const TEAM_EXPENSE_CONTENT = named("기획1팀 팀 회식비");

type PersonKey = "pm1" | "pm2" | "lead" | "divisionHead" | "mgmt" | "ceo";
// team "demo" = 견본팀, "mgmt" = 경영관리팀. 대표 · 경영관리 담당은 실제 사람이 없을 때만 만든다(실제 결재 대기열에 견본이 끼지 않게).
const PEOPLE: readonly { key: PersonKey; name: string; roleId: string; team: "demo" | "mgmt" }[] = [
  { key: "pm1", name: "김민준", roleId: DEFAULT_ROLE_ID, team: "demo" },
  { key: "pm2", name: "이서연", roleId: DEFAULT_ROLE_ID, team: "demo" },
  { key: "lead", name: "박도윤", roleId: TEAM_LEAD_ROLE_ID, team: "demo" },
  { key: "divisionHead", name: "최지우", roleId: "role-division-head", team: "demo" },
  // 경영관리 담당 — 결재선 3단 = 경영관리본부의 본부 책임자(07.3-02 D-7306)라 본부 책임자 계급으로 경영관리팀에 둔다.
  { key: "mgmt", name: "정하은", roleId: DIVISION_HEAD_ROLE_ID, team: "mgmt" },
  { key: "ceo", name: "강현우", roleId: CEO_ROLE_ID, team: "demo" },
];

const DEMO_EMAILS = PEOPLE.map((person) => `demo-${person.key}@plant8-demo.test`.toLowerCase());
const DEMO_CARD_LABELS = [named("김민준 법인카드"), named("기획1팀 공용카드")] as const;

// 계좌번호는 넣지 않는다(암호화 키 없음). 사업자번호는 검증 숫자만 맞는 가짜.
const DEMO_CLIENTS = [
  { name: "한빛전자", businessNo: "214-86-10232" },
  { name: "그린웨이 푸드", businessNo: "107-81-52040" },
  { name: "모아모빌리티", businessNo: "120-87-33510" },
] as const;
// 검증 숫자가 틀렸던 옛 견본 번호(신 → 구) — 스테이징에 남은 옛 행을 재사용 · purge가 알아본다.
const LEGACY_DEMO_BUSINESS_NO: Record<string, string> = {
  "214-86-10232": "214-86-10231",
  "107-81-52040": "107-81-52044",
  "120-87-33510": "120-87-33518",
  "211-88-47729": "211-88-47720",
  "129-86-20918": "129-86-20917",
  "105-87-66308": "105-87-66302",
};
// 06.5 D-6507: 계좌이체 제출은 지급처 계좌(은행 + 암호화 번호)가 있어야 선다 — 견본 지출결의를 받는 협력사에 가짜 번호를 준다
// (createVendor가 domain/vendors의 암호화 계획으로 암호문 · 끝 4자리를 만든다). 클라이언트는 지급처가 아니라 계좌가 없다.
const DEMO_PARTNERS = [
  { name: "스테이지웍스 (무대)", businessNo: "211-88-47729", accountBank: "국민은행", accountHolder: "스테이지웍스", accountNumber: "000-0000-0001" },
  { name: "대성프린팅 (인쇄)", businessNo: "129-86-20918", accountBank: "신한은행", accountHolder: "대성프린팅", accountNumber: "000-0000-0002" },
  { name: "휴먼스태프 (인력)", businessNo: "105-87-66308", accountBank: "우리은행", accountHolder: "휴먼스태프", accountNumber: "000-0000-0003" },
] as const;

type LineSpec = { itemName: string; partner: 0 | 1 | 2; subcategory: "stage_construction" | "print_production" | "staffing" | "etc"; quantity: number; unitPrice: number; execution: number };
type ProjectSpec = {
  key: "bidding" | "pop" | "launch" | "settling";
  name: string;
  client: 0 | 1 | 2;
  pm: "pm1" | "pm2";
  start: number;
  end: number;
  lines: readonly LineSpec[];
};

// start · end는 오늘 기준 일수 — 정산 프로젝트는 종료일이 지나 있어 자동 정산 판정으로 정산이 된다.
const PROJECTS: readonly ProjectSpec[] = [
  {
    key: "bidding",
    name: "2026 겨울 시즌 프로모션 제안",
    client: 1,
    pm: "pm2",
    start: 45,
    end: 75,
    lines: [
      { itemName: "팝업 부스 설계·시공", partner: 0, subcategory: "stage_construction", quantity: 1, unitPrice: 18_000_000, execution: 14_400_000 },
      { itemName: "현장 안내 인력", partner: 2, subcategory: "staffing", quantity: 6, unitPrice: 250_000, execution: 1_200_000 },
      { itemName: "리플릿 제작", partner: 1, subcategory: "print_production", quantity: 3000, unitPrice: 800, execution: 1_900_000 },
    ],
  },
  {
    key: "pop",
    name: "2026 가을 신제품 팝업스토어",
    client: 0,
    pm: "pm1",
    start: -30,
    end: 60,
    lines: [
      { itemName: "팝업스토어 무대·시공", partner: 0, subcategory: "stage_construction", quantity: 1, unitPrice: 42_000_000, execution: 33_600_000 },
      { itemName: "현수막·배너 제작", partner: 1, subcategory: "print_production", quantity: 20, unitPrice: 150_000, execution: 2_400_000 },
      { itemName: "현장 진행 인력", partner: 2, subcategory: "staffing", quantity: 10, unitPrice: 280_000, execution: 2_200_000 },
      { itemName: "철거·원상복구", partner: 0, subcategory: "etc", quantity: 1, unitPrice: 5_500_000, execution: 4_400_000 },
    ],
  },
  {
    key: "launch",
    name: "신규 전기차 론칭 쇼케이스",
    client: 2,
    pm: "pm2",
    start: -10,
    end: 40,
    lines: [
      { itemName: "쇼케이스 무대 제작", partner: 0, subcategory: "stage_construction", quantity: 1, unitPrice: 56_000_000, execution: 44_800_000 },
      { itemName: "초청장·도록 인쇄", partner: 1, subcategory: "print_production", quantity: 500, unitPrice: 6_000, execution: 2_400_000 },
      { itemName: "MC·진행요원", partner: 2, subcategory: "staffing", quantity: 12, unitPrice: 300_000, execution: 2_880_000 },
      { itemName: "VIP 응대 인력", partner: 2, subcategory: "staffing", quantity: 4, unitPrice: 350_000, execution: 1_120_000 },
      { itemName: "행사 보험·기타 경비", partner: 0, subcategory: "etc", quantity: 1, unitPrice: 2_000_000, execution: 1_500_000 },
    ],
  },
  {
    key: "settling",
    name: "2026 여름 페스티벌 브랜드존",
    client: 1,
    pm: "pm1",
    start: -90,
    end: -10,
    lines: [
      { itemName: "브랜드존 부스 시공", partner: 0, subcategory: "stage_construction", quantity: 1, unitPrice: 28_000_000, execution: 22_400_000 },
      { itemName: "샘플링 인력", partner: 2, subcategory: "staffing", quantity: 8, unitPrice: 260_000, execution: 1_760_000 },
      { itemName: "굿즈 제작", partner: 1, subcategory: "print_production", quantity: 1000, unitPrice: 3_500, execution: 2_800_000 },
    ],
  },
];

export type DemoSeedResult = { seeded: boolean; counts: Record<string, number> };
export type DemoPurgeResult = { purged: boolean; counts: Record<string, number> };

async function teamIdByName(name: string): Promise<string> {
  const team = (await listTeams(SYSTEM_VIEWER)).find((candidate) => candidate.name === name);
  if (!team) throw new Error(`시드된 팀이 없습니다: ${name} — 먼저 마스터 시드(seed-master)를 실행하세요`);
  return team.id;
}

async function approveRevision(viewer: Viewer, revisionId: string, approvedOn: string): Promise<void> {
  const basis = await approvalBasis(SYSTEM_VIEWER, revisionId);
  await setCustomerApproval(viewer, revisionId, { approvalBasis: "verbal", approvedOn, seenTotalKrw: basis.totalKrw, contentToken: basis.contentToken });
}

// 증빙 파일은 행만 넣는다 — 저장소 객체가 없어 화면의 「증빙 열기」는 동작하지 않는다(제출 게이트의 증빙 1개 이상만 채운다).
async function attachDemoEvidence(viewer: Viewer, expenseId: string): Promise<void> {
  await insertFile(
    viewer,
    {
      ownerKind: "expense",
      ownerId: expenseId,
      objectKey: `demo/${randomUUID()}.pdf`,
      sha256: randomBytes(32).toString("hex"),
      sizeBytes: 184_320,
      contentType: "application/pdf",
      originalName: named("견본증빙.pdf"),
      uploadedBy: viewer.id,
    },
    db,
  );
}

// 07-06(D-740): 지급 예정일 칸은 쓰지 않는다 — 자동 예정일(읽을 때 셈)이 보인다.
async function draftExpense(viewer: Viewer, lineId: string, note: string): Promise<{ expenseId: string; version: number }> {
  const created = await createExpenseFromLines(viewer, { lineIds: [lineId] });
  const expenseId = created.created[0]?.expenseId;
  if (!expenseId) throw new Error(`견본 지출결의를 만들지 못했습니다: ${created.blocked.map((item) => item.reason).join(" / ")}`);
  const saved = await saveExpenseDraft(viewer, {
    expenseId,
    expectedVersion: 1,
    fields: { evidenceType: "tax_invoice", paymentMethod: "bank_transfer", note },
  });
  return { expenseId, version: saved.version };
}

// 지금 일하는 사람(보관 안 됨 · 퇴직일 지나지 않음)인지.
function isActiveUser(row: { archivedAt: Date | null; resignationDate: string | null }, today: string): boolean {
  return row.archivedAt === null && (row.resignationDate === null || row.resignationDate >= today);
}

async function hasActiveCeo(today: string): Promise<boolean> {
  const rows = await db.select({ id: users.id, archivedAt: users.archivedAt, resignationDate: users.resignationDate }).from(users).where(eq(users.roleId, CEO_ROLE_ID));
  for (const row of rows) if (isActiveUser(row, today)) return true;
  return false;
}

// 경영관리본부에 지금 일하는 실제 사람이 한 명이라도 있는지(결재 스냅숏 규칙 — 팀이 이기고 팀 없으면 본부 칸 · 보관 · 퇴직 제외).
// 책임자만 보면 실제 실무만 있을 때 견본 책임자가 생겨 ③단 보정(D-E2)이 견본을 책임자로 센다 — 실제 사람이 있으면 계급과 무관하게 견본을 만들지 않는다.
async function hasActiveMgmt(mgmtTeamId: string, today: string): Promise<boolean> {
  const [team] = await db.select({ orgUnitId: teams.orgUnitId }).from(teams).where(eq(teams.id, mgmtTeamId));
  return (await listOrgSnapshot(SYSTEM_VIEWER, today)).some((person) => person.orgUnitId === team?.orgUnitId);
}

// 견본 본부 · 팀이 있으면 재사용하고, purge가 보관해 둔 것은 복원한다(본부 이름은 전역 unique라 새로 만들 수 없다).
async function ensureDemoTeam(): Promise<string> {
  const [existingUnit] = await db.select({ id: orgUnits.id, archivedAt: orgUnits.archivedAt }).from(orgUnits).where(eq(orgUnits.name, DEMO_ORG_UNIT_NAME));
  if (existingUnit?.archivedAt) await restore(SYSTEM_VIEWER, "org_unit", existingUnit.id);
  const unitId = existingUnit?.id ?? (await createOrgUnit(SYSTEM_VIEWER, { name: DEMO_ORG_UNIT_NAME })).id;
  const [existingTeam] = await db.select({ id: teams.id, archivedAt: teams.archivedAt }).from(teams).where(and(eq(teams.orgUnitId, unitId), eq(teams.name, DEMO_TEAM_NAME)));
  if (existingTeam?.archivedAt) await restore(SYSTEM_VIEWER, "team", existingTeam.id);
  return existingTeam?.id ?? (await createTeam(SYSTEM_VIEWER, { orgUnitId: unitId, name: DEMO_TEAM_NAME })).id;
}

// 견본 거래처 — purge가 FK에 걸려 보관만 해 둔 같은 이름 · 번호의 거래처가 있으면 복원해 재사용한다(사업자번호가 보관 행에서도 겹치지 못한다).
async function ensureDemoVendor(input: Parameters<typeof createVendor>[1]): Promise<string> {
  const [existing] = await db
    .select({ id: vendors.id, archivedAt: vendors.archivedAt })
    .from(vendors)
    .where(and(eq(vendors.name, input.name), inArray(vendors.businessNo, [input.businessNo ?? "", LEGACY_DEMO_BUSINESS_NO[input.businessNo ?? ""] ?? ""])));
  if (!existing) return (await createVendor(SYSTEM_VIEWER, input)).vendor.id;
  if (existing.archivedAt) await restore(SYSTEM_VIEWER, "vendor", existing.id);
  return existing.id;
}

export async function seedDemoData(): Promise<DemoSeedResult> {
  const existing = await db.select({ id: users.id }).from(users).where(and(inArray(users.email, DEMO_EMAILS), sql`${users.archivedAt} IS NULL`)).limit(1);
  if (existing.length > 0) {
    // 마지막 산출물(팀 비용 작성 중 지출결의)까지 있어야 끝난 seed다 — 없으면 중간에 멈춘 것이다.
    const [done] = await db.select({ id: expenses.id }).from(expenses).where(eq(expenses.content, TEAM_EXPENSE_CONTENT)).limit(1);
    if (!done) throw new Error("partial seed — purge 뒤 다시 seed하세요");
    return { seeded: false, counts: {} };
  }

  const today = seoulToday();
  const mgmtTeamId = await teamIdByName("경영관리팀");
  const demoTeamId = await ensureDemoTeam();
  const teamIds = { demo: demoTeamId, mgmt: mgmtTeamId };

  // 사람 — 결재선(팀장 → 본부장 → 경영 → 대표)이 서도록 발령한다. 임시 비밀번호는 받지 않고 버린다.
  // 대표 · 경영관리 담당은 실제 사람이 이미 있으면 만들지 않는다.
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const skip = new Set<PersonKey>();
  if (await hasActiveCeo(today)) skip.add("ceo");
  if (await hasActiveMgmt(mgmtTeamId, today)) skip.add("mgmt");
  const people: Partial<Record<PersonKey, Viewer>> = {};
  for (const person of PEOPLE) {
    if (skip.has(person.key)) continue;
    const { userId } = await createAccount(SYSTEM_VIEWER, { email: `demo-${person.key}@plant8-demo.test`, name: named(person.name), roleId: person.roleId });
    await assignTeam(SYSTEM_VIEWER, { userId, teamId: teamIds[person.team], effectiveFrom: yearStart });
    people[person.key] = { id: userId, roleId: person.roleId };
  }
  const pm1 = people.pm1 as Viewer;
  const pm2 = people.pm2 as Viewer;
  const lead = people.lead as Viewer;
  const pmOf = { pm1, pm2 };

  // 거래처 — 클라이언트와 협력사를 따로 둔다(구분 칸이 생기면 여기서 채운다).
  const clientIds: string[] = [];
  for (const client of DEMO_CLIENTS) {
    clientIds.push(await ensureDemoVendor({ name: named(client.name), businessNo: client.businessNo }));
  }
  const partnerIds: string[] = [];
  for (const partner of DEMO_PARTNERS) {
    partnerIds.push(
      await ensureDemoVendor({ name: named(partner.name), businessNo: partner.businessNo, accountBank: partner.accountBank, accountHolder: partner.accountHolder, accountNumber: partner.accountNumber, defaultEvidenceType: "tax_invoice" }),
    );
  }

  const subcategoryValues = new Set(
    (await listCodeItems(SYSTEM_VIEWER, { tableKey: QUOTE_SUBCATEGORY_TABLE_KEY, scope: { rows: "all", includeArchived: false }, includeInactive: false })).map((item) => item.value),
  );

  const projectIds = {} as Record<ProjectSpec["key"], string>;
  const lineIds = {} as Record<ProjectSpec["key"], string[]>;
  let quoteLineCount = 0;
  for (const spec of PROJECTS) {
    const pm = pmOf[spec.pm];
    const project = await createProject(pm, {
      clientId: clientIds[spec.client] as string,
      teamId: demoTeamId,
      pmUserId: pm.id,
      name: named(spec.name),
      startDate: addDays(today, spec.start),
      endDate: addDays(today, spec.end),
    });
    if (!project.id) throw new Error("견본 프로젝트를 만들지 못했습니다");
    projectIds[spec.key] = project.id;
    const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
    if (!revision) throw new Error("견본 프로젝트의 1차 차수가 없습니다");

    const saved = await saveQuoteLines(SYSTEM_VIEWER, revision.id, {
      rows: spec.lines.map((line) => {
        if (!subcategoryValues.has(line.subcategory)) throw new Error(`견적 소분류 코드가 없습니다: ${line.subcategory}`);
        return {
          id: randomUUID(),
          isNew: true as const,
          subcategory: line.subcategory,
          itemName: line.itemName,
          vendorId: partnerIds[line.partner] as string,
          quantity: line.quantity,
          unitPrice: { currency: "KRW" as const, amount: line.unitPrice, fxRate: 1 },
          execution: { currency: "KRW" as const, amount: line.execution, fxRate: 1 },
        };
      }),
    });
    quoteLineCount += saved.lines.length;
    lineIds[spec.key] = spec.lines.map((line) => saved.lines.find((row) => row.itemName === line.itemName)?.id ?? "");

    if (spec.key !== "bidding") {
      await changeProjectStatus(lead, project.id, { from: "bidding", to: "in_progress" });
      await approveRevision(pm, revision.id, addDays(today, Math.min(spec.start + 5, 0)));
    }
    if (spec.key === "settling") {
      // applyAutoSettlement는 오류를 삼키고 빈 배열을 돌려줄 수 있다 — 이 프로젝트가 정산이 안 됐으면 마커가 생기기 전에 멈춘다.
      // (승인 저장 등 앞 단계가 이미 정산으로 바꿨으면 반환에 없으므로, 반환에 없을 때는 지금 상태까지 확인한다.)
      const settled = await applyAutoSettlement({ projectIds: [project.id] });
      const [row] = await db.select({ status: projects.status }).from(projects).where(eq(projects.id, project.id));
      if (!settled.includes(project.id) && row?.status !== "settling") throw new Error("견본 정산 프로젝트를 정산 상태로 바꾸지 못했습니다");
    }
  }

  // 매출 — 진행 프로젝트에 발행, 한 건은 수금까지.
  await saveRevenue(SYSTEM_VIEWER, projectIds.pop, {
    issuedEntries: [
      { id: randomUUID(), isNew: true, entryDate: addDays(today, -20), amount: { currency: "KRW", amount: 25_000_000, fxRate: 1 }, note: "선금 발행" },
      { id: randomUUID(), isNew: true, entryDate: addDays(today, -3), amount: { currency: "KRW", amount: 20_000_000, fxRate: 1 }, note: "중도금 발행" },
    ],
    paidEntries: [{ id: randomUUID(), isNew: true, entryDate: addDays(today, -8), amount: { currency: "KRW", amount: 25_000_000, fxRate: 1 }, note: "선금 입금" }],
  });
  await saveRevenue(SYSTEM_VIEWER, projectIds.launch, {
    issuedEntries: [{ id: randomUUID(), isNew: true, entryDate: addDays(today, -5), amount: { currency: "KRW", amount: 30_000_000, fxRate: 1 }, note: "선금 발행" }],
  });

  // 법인카드 — 사람 1 · 팀 1.
  await createCorpCard(SYSTEM_VIEWER, { issuer: "삼성카드", numberLast4: "7701", label: DEMO_CARD_LABELS[0], kind: "personal", holderUserId: pm1.id });
  await createCorpCard(SYSTEM_VIEWER, { issuer: "신한카드", numberLast4: "7702", label: DEMO_CARD_LABELS[1], kind: "team", teamId: demoTeamId });

  // 지출결의 — 작성 중 2 · 제출 3(결재 대기) · 팀 비용 작성 중 1.
  const popLines = lineIds.pop;
  const launchLines = lineIds.launch;
  await draftExpense(pm1, popLines[1] as string, "현수막 · 배너 제작비");
  await draftExpense(pm2, launchLines[1] as string, "초청장 · 도록 인쇄비");
  const submissions: { viewer: Viewer; lineId: string; note: string }[] = [
    { viewer: pm1, lineId: popLines[0] as string, note: "무대 · 시공 대금" },
    { viewer: pm1, lineId: popLines[2] as string, note: "현장 진행 인력 용역비" },
    { viewer: pm2, lineId: launchLines[2] as string, note: "MC · 진행요원 용역비" },
  ];
  for (const item of submissions) {
    const draft = await draftExpense(item.viewer, item.lineId, item.note);
    await attachDemoEvidence(item.viewer, draft.expenseId);
    const submitted = await submitExpense(item.viewer, { expenseId: draft.expenseId, expectedVersion: draft.version });
    if (submitted.kind !== "submitted") throw new Error("견본 지출결의 제출 결과가 예상과 다릅니다");
  }
  await createTeamExpenseDraft(pm1, {
    idempotencyKey: randomUUID(),
    fields: {
      teamExpenseKind: "team_overhead",
      content: TEAM_EXPENSE_CONTENT,
      supply: { currency: "KRW", amount: 480_000, fxRate: 1 },
      evidenceType: "tax_invoice",
      paymentMethod: "bank_transfer",
      usageDate: today,
    },
  });

  return {
    seeded: true,
    counts: { users: PEOPLE.length - skip.size, vendors: clientIds.length + partnerIds.length, projects: PROJECTS.length, quoteLines: quoteLineCount, revenue: 4, corpCards: 2, expenses: 6 },
  };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type KeptRow = { entity: "vendor" | "team" | "org_unit"; id: string };
const DEMO_VENDOR_KEYS = [...DEMO_CLIENTS, ...DEMO_PARTNERS].flatMap((vendor) =>
  [vendor.businessNo, LEGACY_DEMO_BUSINESS_NO[vendor.businessNo] ?? vendor.businessNo].map((businessNo) => ({ name: named(vendor.name), businessNo })),
);

function isForeignKeyViolation(error: unknown): boolean {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  return (error as { code?: unknown } | null)?.code === "23503" || cause?.code === "23503";
}

// 세이브포인트 안에서 지워 보고, 다른 행이 가리켜 FK에 걸리면 보관 목록에 넣는다(이미 보관된 행은 세지 않는다).
async function deleteOrKeep(
  tx: Tx,
  entity: KeptRow["entity"],
  id: string,
  table: typeof vendors | typeof teams | typeof orgUnits,
  counts: Record<string, number>,
  keep: KeptRow[],
): Promise<void> {
  try {
    const result = await tx.transaction((inner) => inner.delete(table).where(eq(table.id, id)));
    const key = { vendor: "vendors", team: "teams", org_unit: "orgUnits" }[entity];
    counts[key] = (counts[key] ?? 0) + (result.rowCount ?? 0);
  } catch (error) {
    if (!isForeignKeyViolation(error)) throw error;
    const [row] = await tx.select({ archivedAt: table.archivedAt }).from(table).where(eq(table.id, id));
    if (row && row.archivedAt === null) keep.push({ entity, id });
  }
}

// 견본 사업 데이터를 FK 순서대로 한 트랜잭션에서 물리 삭제한다. 견본 사용자는 행동 로그 · 결재 처리 이력 등 FK가 남아 지우지 않고 보관한다.
export async function purgeDemoData(): Promise<DemoPurgeResult> {
  const demoUserIds = (
    await db
      .select({ id: users.id })
      .from(users)
      .where(or(inArray(users.email, DEMO_EMAILS), and(like(users.email, ARCHIVED_EMAIL_LIKE), like(users.name, `${DEMO_NAME_PREFIX}%`))))
  ).map((row) => row.id);
  const counts: Record<string, number> = {};
  const keep: KeptRow[] = [];
  const record = (key: string, result: { rowCount: number | null }) => {
    counts[key] = (counts[key] ?? 0) + (result.rowCount ?? 0);
  };

  await db.transaction(async (tx: Tx) => {
    // 접두어가 아니라 정확한 이름 목록으로 고른다(사람이 직접 만든 「[테스트] …」는 건드리지 않는다). 프로젝트는 견본 사용자가 PM인 것만.
    const projectIds = (
      await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(inArray(projects.name, PROJECTS.map((spec) => named(spec.name))), inArray(projects.pmUserId, demoUserIds)))
    ).map((row) => row.id);
    // 이름은 고유가 아니라 이름 + 견본 사업자번호가 둘 다 맞는 거래처만 견본이다.
    const vendorIds = (
      await tx
        .select({ id: vendors.id })
        .from(vendors)
        .where(or(...DEMO_VENDOR_KEYS.map((key) => and(eq(vendors.name, key.name), eq(vendors.businessNo, key.businessNo)))))
    ).map((row) => row.id);
    const cardIds = (await tx.select({ id: corpCards.id }).from(corpCards).where(inArray(corpCards.label, DEMO_CARD_LABELS))).map((row) => row.id);
    const revisionIds = (await tx.select({ id: quoteRevisions.id }).from(quoteRevisions).where(inArray(quoteRevisions.projectId, projectIds))).map((row) => row.id);
    const lineIds = (await tx.select({ id: quoteLines.id }).from(quoteLines).where(inArray(quoteLines.revisionId, revisionIds))).map((row) => row.id);
    const expenseRows = await tx
      .select({ id: expenses.id, drafterId: expenses.drafterId })
      .from(expenses)
      .where(or(inArray(expenses.projectId, projectIds), inArray(expenses.drafterId, demoUserIds), inArray(expenses.quoteLineId, lineIds)));
    const expenseIds = expenseRows.map((row) => row.id);
    // 견본 프로젝트에 달려 함께 지워지는 견본 아닌 사용자의 지출결의 — 따로 센다.
    counts.nonDemoExpenses = expenseRows.filter((row) => !demoUserIds.includes(row.drafterId)).length;
    const settlementIds = (await tx.select({ id: settlementApprovals.id }).from(settlementApprovals).where(inArray(settlementApprovals.projectId, projectIds))).map((row) => row.id);
    const usageIds = (
      await tx
        .select({ id: corpCardUsages.id })
        .from(corpCardUsages)
        .where(or(inArray(corpCardUsages.corpCardId, cardIds), inArray(corpCardUsages.quoteLineId, lineIds)))
    ).map((row) => row.id);
    const reserveIds = (
      await tx
        .select({ id: reserveEntries.id })
        .from(reserveEntries)
        .where(or(inArray(reserveEntries.projectId, projectIds), inArray(reserveEntries.clientId, vendorIds)))
    ).map((row) => row.id);

    // 결재 — 인스턴스 → 차수 → 단계 순으로 아래부터 지운다.
    const instanceIds = (
      await tx.select({ id: approvalInstances.id }).from(approvalInstances).where(inArray(approvalInstances.documentId, [...expenseIds, ...settlementIds, ...projectIds]))
    ).map((row) => row.id);
    const routeIds = (await tx.select({ id: approvalRoutes.id }).from(approvalRoutes).where(inArray(approvalRoutes.instanceId, instanceIds))).map((row) => row.id);
    record("approvalSteps", await tx.delete(approvalSteps).where(inArray(approvalSteps.routeId, routeIds)));
    record("approvalRoutes", await tx.delete(approvalRoutes).where(inArray(approvalRoutes.instanceId, instanceIds)));
    record("approvalInstances", await tx.delete(approvalInstances).where(inArray(approvalInstances.id, instanceIds)));

    // 06.1-06(재검토 2회차 N-3): 견본 지출결의 · 카드 사용 · 구매 요청의 증빙 붙임 행 — 남은 살아 있는 붙임이 기록을 부분 유니크로 영영 묶지 않게
    // 주인 행보다 먼저 지운다(이 스크립트는 파일 · 확인 기록도 행을 지우는 정리 도구라 뗌 칸 대신 행 삭제). 증빙 기록 · 등록 묶음은 견본이 아니라 남긴다.
    const requestIds = (
      await tx.select({ id: purchaseRequests.id }).from(purchaseRequests).where(or(inArray(purchaseRequests.projectId, projectIds), inArray(purchaseRequests.quoteLineId, lineIds)))
    ).map((row) => row.id);
    record(
      "evidenceRecordLinks",
      await tx
        .delete(evidenceRecordLinks)
        .where(
          or(
            and(eq(evidenceRecordLinks.ownerKind, "expense"), inArray(evidenceRecordLinks.ownerId, expenseIds)),
            and(eq(evidenceRecordLinks.ownerKind, "corp_card_usage"), inArray(evidenceRecordLinks.ownerId, usageIds)),
            and(eq(evidenceRecordLinks.ownerKind, "purchase_request"), inArray(evidenceRecordLinks.ownerId, requestIds)),
          ),
        ),
    );
    record("expensePayments", await tx.delete(expensePayments).where(inArray(expensePayments.expenseId, expenseIds)));
    record("expenseEvidenceReviews", await tx.delete(expenseEvidenceReviews).where(inArray(expenseEvidenceReviews.expenseId, expenseIds)));
    const fileOwnerIds = [...expenseIds, ...revisionIds, ...usageIds, ...reserveIds];
    record("files", await tx.delete(files).where(inArray(files.ownerId, fileOwnerIds)));
    record("uploadIntents", await tx.delete(uploadIntents).where(inArray(uploadIntents.ownerId, fileOwnerIds)));
    // 07.2-18(07.2-01 T-07): 변경 요청 표 FK에 ON DELETE가 없어 지출결의보다 먼저 지운다.
    record("expenseDateChangeRequests", await tx.delete(expenseDateChangeRequests).where(inArray(expenseDateChangeRequests.expenseId, expenseIds)));
    record("expenses", await tx.delete(expenses).where(inArray(expenses.id, expenseIds)));

    record("corpCardUsages", await tx.delete(corpCardUsages).where(inArray(corpCardUsages.id, usageIds)));
    record("purchaseRequests", await tx.delete(purchaseRequests).where(or(inArray(purchaseRequests.projectId, projectIds), inArray(purchaseRequests.quoteLineId, lineIds))));
    record("revenueIssueRequests", await tx.delete(revenueIssueRequests).where(inArray(revenueIssueRequests.projectId, projectIds)));
    record("revenueEntries", await tx.delete(revenueEntries).where(and(inArray(revenueEntries.projectId, projectIds), eq(revenueEntries.kind, "payment"))));
    record("revenueEntries", await tx.delete(revenueEntries).where(inArray(revenueEntries.projectId, projectIds)));
    record("reserveEntries", await tx.delete(reserveEntries).where(inArray(reserveEntries.id, reserveIds)));
    // 13-02: 정산 스냅샷은 불변 트리거 표 — 같은 tx에서만 사는 삭제 허용 설정을 켜고 정산 문서보다 먼저 지운다.
    // project_id와 정산 문서의 프로젝트를 묶는 제약이 없어 settlement_approval_id로도 지운다 — 어긋난 행이 아래 정산 문서 삭제를 FK로 막지 않게.
    await tx.execute(sql`select set_config(${PURGE_FLAG_TABLES.project_pnl_snapshots}, 'on', true)`);
    record(
      "projectPnlSnapshots",
      await tx.delete(projectPnlSnapshots).where(or(inArray(projectPnlSnapshots.projectId, projectIds), inArray(projectPnlSnapshots.settlementApprovalId, settlementIds))),
    );
    // 지운 직후 끈다 — 같은 tx의 뒤 문장이 불변 표를 지울 수 없게(#414 /review).
    await tx.execute(sql`select set_config(${PURGE_FLAG_TABLES.project_pnl_snapshots}, 'off', true)`);
    record("settlementApprovals", await tx.delete(settlementApprovals).where(inArray(settlementApprovals.projectId, projectIds)));

    // 복사 줄 연결을 먼저 끊고(자기 참조 FK) 줄 → 차수 → 프로젝트.
    await tx.update(quoteLines).set({ copiedFromLineId: null }).where(and(inArray(quoteLines.revisionId, revisionIds), isNotNull(quoteLines.copiedFromLineId)));
    record("quoteLines", await tx.delete(quoteLines).where(inArray(quoteLines.revisionId, revisionIds)));
    record("quoteRevisions", await tx.delete(quoteRevisions).where(inArray(quoteRevisions.id, revisionIds)));
    record("projectMembers", await tx.delete(projectMembers).where(inArray(projectMembers.projectId, projectIds)));
    record("projects", await tx.delete(projects).where(inArray(projects.id, projectIds)));

    record("corpCards", await tx.delete(corpCards).where(inArray(corpCards.id, cardIds)));
    record("notifications", await tx.delete(notificationLog).where(inArray(notificationLog.recipientId, demoUserIds)));
    record("teamMemberships", await tx.delete(teamMemberships).where(inArray(teamMemberships.userId, demoUserIds)));

    // 거래처 · 팀 · 본부 — 견본 아닌 행이 아직 가리키면(FK) 지우지 않고 보관한다. 행마다 세이브포인트라 바깥 트랜잭션은 롤백되지 않는다
    // (vendors를 가리키는 FK: projects.client_id · quote_lines.vendor_id · expenses.vendor_id · corp_card_usages.merchant_vendor_id · reserve_entries.client_id).
    for (const id of vendorIds) await deleteOrKeep(tx, "vendor", id, vendors, counts, keep);
    const teamIds = (await tx.select({ id: teams.id }).from(teams).where(eq(teams.name, DEMO_TEAM_NAME))).map((row) => row.id);
    for (const id of teamIds) await deleteOrKeep(tx, "team", id, teams, counts, keep);
    const unitIds = (await tx.select({ id: orgUnits.id }).from(orgUnits).where(eq(orgUnits.name, DEMO_ORG_UNIT_NAME))).map((row) => row.id);
    for (const id of unitIds) await deleteOrKeep(tx, "org_unit", id, orgUnits, counts, keep);
  });
  for (const item of keep) {
    await archive(SYSTEM_VIEWER, item.entity, item.id);
    const key = { vendor: "archivedVendors", team: "archivedTeams", org_unit: "archivedOrgUnits" }[item.entity];
    counts[key] = (counts[key] ?? 0) + 1;
  }

  // 견본 사용자 — 보관(로그인 불가)하고 이메일을 비워 다시 seed할 수 있게 한다(이메일 unique).
  let archivedUsers = 0;
  for (const userId of demoUserIds) {
    const [row] = await db.select({ archivedAt: users.archivedAt, email: users.email }).from(users).where(eq(users.id, userId));
    if (!row) continue;
    if (row.archivedAt === null) {
      await archive(SYSTEM_VIEWER, "user", userId);
      archivedUsers += 1;
    }
    if (DEMO_EMAILS.includes(row.email)) await db.update(users).set({ email: `archived-${userId}@plant8-demo.test` }).where(eq(users.id, userId));
  }
  counts.archivedUsers = archivedUsers;

  const changed = Object.entries(counts).some(([key, value]) => key !== "nonDemoExpenses" && value > 0);
  return { purged: changed, counts };
}

const USAGE = "사용법: demo-data.mjs seed|purge";

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const [command] = argv;
  if (command !== "seed" && command !== "purge") throw new Error(`${USAGE} (받은 값: ${command ?? "없음"})`);
  // 명시적으로 local · staging일 때만 — 미설정 · 그 밖의 값(운영 포함)은 거부한다.
  const appEnv = process.env.APP_ENV;
  if (appEnv !== "local" && appEnv !== "staging") throw new Error(`APP_ENV가 local · staging일 때만 실행합니다(운영 거부 · 현재 값: ${appEnv ?? "미설정"})`);

  if (command === "seed") {
    try {
      const result = await seedDemoData();
      if (!result.seeded) {
        console.log("demo seed skipped: already seeded");
        return;
      }
      const c = result.counts;
      console.log(
        `demo seed complete: users=${c.users} vendors=${c.vendors} projects=${c.projects} quoteLines=${c.quoteLines} revenue=${c.revenue} corpCards=${c.corpCards} expenses=${c.expenses}`,
      );
    } catch (error) {
      throw new Error(`${error instanceof Error ? error.message : String(error)} — 견본이 일부만 만들어졌을 수 있습니다. purge 뒤 다시 seed하세요`);
    }
    return;
  }

  const result = await purgeDemoData();
  if (!result.purged) {
    console.log("demo purge skipped: nothing to purge");
    return;
  }
  console.log(`demo purge complete: ${Object.entries(result.counts).map(([key, value]) => `${key}=${value}`).join(" ")}`);
}

// 테스트가 이 파일을 import해도 실행되지 않게: 직접 실행될 때만 main()을 부른다(seed-master.ts와 같은 결).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main()
    .then(async () => {
      await closeDb();
      process.exit(0);
    })
    .catch(async (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      await closeDb().catch(() => undefined);
      process.exit(1);
    });
}
