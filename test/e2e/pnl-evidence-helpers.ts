import { randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { expenses, files, quoteLines } from "@/db/schema";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { createAccount } from "@/domain/auth/accounts";
import { assignTeam } from "@/domain/org";
import { createRevisionFromCurrent } from "@/domain/quotes/revisions";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { kstToday } from "@/lib/kst-date";
import { teamIdByName } from "@/test/integration/approvals-fixtures";
import { createIntakeManager, insertLinkFixture, insertRecordFixture } from "@/test/integration/fixtures/evidence";
import type { ExpenseFixture } from "@/test/integration/fixtures/expenses";
import type { Account } from "./project-pnl-helpers";
import { insertTempRole } from "./temp-roles";

// 13-05 S3 근거 화면 E2E 공용(PC · 폰 스펙) — 근거 보기 계급 C(손익 보기 + pnl.amount)와 증빙 픽스처. 계급은 이름이 아니라 권한으로 만든다(PL-07).

const INFO_ITEMS = [
  "project.value",
  "vendor.value",
  "team.value",
  "person.value",
  "quote.amount",
  "revenue.issued_amount",
  "pnl.amount",
  "expense.value",
  "expense.amount",
  "card_usage.value",
  "card_usage.amount",
  "evidence.value",
  "evidence.amount",
];

export const PRIVATE_EVIDENCE_TYPE = "personal_card_receipt";

/** 근거 보기 계급 C(기획1팀 소속). viewScope "team"이면 전사 범위가 아니라 비공개 증빙을 못 본다(계급 D). hidden은 숨길 정보 항목. */
export async function makeEvidenceViewer(options: { viewScope?: "company" | "team"; hidden?: readonly string[]; teamId?: string } = {}): Promise<Account> {
  const scope = options.viewScope ?? "company";
  const role = await insertTempRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `E2E근거-${randomUUID().slice(0, 8)}`, workScope: scope, viewScope: scope });
  for (const menu of ["projects", "expenses", "pnl"]) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu, action: "view", allowed: true });
  for (const infoItem of INFO_ITEMS) await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: !(options.hidden ?? []).includes(infoItem) });
  const email = `e2e-pnl-evidence-${randomUUID()}@example.test`;
  const { userId, tempPassword } = await createAccount(SYSTEM_VIEWER, { email, name: "E2E 근거", roleId: role.id });
  await assignTeam(SYSTEM_VIEWER, { userId, teamId: options.teamId ?? (await teamIdByName("기획1팀")), effectiveFrom: kstToday(new Date()) });
  return { userId, email, password: tempPassword };
}

/** 지출결의에 증빙 기록을 붙인다(경영관리가 등록 · 붙임). 공급가 · 부가세 · 종류를 고른다. */
export async function linkEvidenceRecord(expenseId: string, input: { supplyKrw?: number; vatKrw?: number; evidenceType?: string; nameOnDocument?: string } = {}): Promise<void> {
  const manager = await createIntakeManager();
  const record = await insertRecordFixture(manager, { issuedOn: "2026-09-12", ...input });
  await insertLinkFixture({ recordId: record, ownerId: expenseId, attachedBy: manager.id });
}

/** 지출결의 증빙 종류를 「올린 사람 · 경영관리만 보기」로 — 전사 범위가 아닌 사람에게 남이 올린 05 파일이 숨는다. */
export async function makeExpensePrivate(expenseId: string): Promise<void> {
  await db.update(expenses).set({ evidenceType: PRIVATE_EVIDENCE_TYPE }).where(eq(expenses.id, expenseId));
}

/** 경영관리가 올린 05 파일 하나(시험 전용 — 업로드 길을 거치지 않는다). */
export async function insertManagerFile(expenseId: string): Promise<void> {
  const manager = await createIntakeManager();
  await db.insert(files).values({
    ownerKind: "expense",
    ownerId: expenseId,
    objectKey: `evidence/${randomUUID()}`,
    sha256: randomBytes(32).toString("hex"),
    sizeBytes: 1_000,
    contentType: "image/jpeg",
    originalName: "경영관리 전표.jpg",
    uploadedBy: manager.id,
  });
}

/** 2차를 만들고 복사 계보를 끊는다 — 1차 줄의 문서가 「줄 없는 문서」(계산 불가 그룹)가 된다(pnl-access 통합 시험과 같은 조작). */
export async function orphanCurrentDocs(fx: ExpenseFixture): Promise<void> {
  const second = await createRevisionFromCurrent(fx.pm, { projectId: fx.projectId, fromRevisionId: fx.revisionId });
  await db.update(quoteLines).set({ copiedFromLineId: null }).where(eq(quoteLines.revisionId, second.revisionId));
}
