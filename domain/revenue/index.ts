import type { Viewer } from "@/domain/viewer";
import { can as defaultCan } from "@/domain/permissions/can";
import { project, type DtoSpec } from "@/domain/permissions/project";
import { recordAction as defaultRecordAction } from "@/domain/action-log/record";
import { buildChanges, moneyChangeText, type LineChange } from "@/domain/action-log/changes";
import { registerDto } from "@/domain/permissions/dto-registry";
import { UserFacingError } from "@/lib/actions/user-facing-error";
import {
  moneyFromRow,
  moneyToColumns,
  MoneyInputError,
  fractionKrw,
  rateToBp,
  roundingUnitOf,
  grossFromTotal,
  KRW_RANGE_UNAVAILABLE,
  type Money,
  type Currency,
} from "@/domain/money";
import { applyTaxRule } from "@/domain/money/tax";
import { rememberFxRate } from "@/domain/money/currency";
import { rememberFxAfterCommit, SaveRejectedError, type CellFormatError, type FxToRemember } from "@/domain/quotes/lines";
import { denyWrite } from "@/domain/rules/deny-write";
import type { TaxRule } from "@/domain/code-tables/tax-rule";
import { getSettingValue as defaultGetSettingValue, type SettingDef } from "@/domain/settings/registry";
import { findEffectiveValue, findSimpleValue } from "@/repositories/settings";
import { TAX_VAT_RATE, TAX_ROUNDING_VAT_UNIT, PROJECT_COLLECTION_DUE_DAYS } from "@/domain/settings/keys";
import { withTransaction } from "@/lib/db-transaction";
import { kstDateOf, kstToday } from "@/lib/kst-date";
import { futurePaidDateErrors } from "@/domain/revenue/paid-date";
import type { HolidayLookup } from "@/domain/holidays/business-day";
import { loadHolidayLookup as defaultLoadHolidayLookup, readHolidayLookup } from "@/domain/holidays/calendar";
import { LUNAR_TABLE_FIRST_YEAR, LUNAR_TABLE_LAST_YEAR } from "@/domain/holidays/lunar-table";
import { collectionStatus, type CollectionIssue, type CollectionStatus } from "@/domain/revenue/collection";
import { isCalendarDate, FORMAT_ERROR as DATE_FORMAT_ERROR, EMPTY_ERROR as DATE_EMPTY_ERROR } from "@/domain/projects/period";
import type { DbOrTx } from "@/repositories/document-counters";
import { projectRowScope } from "@/domain/projects/visibility";
import { findProjectInScope, lockProjectForWrite } from "@/repositories/projects";
import {
  listRevenueEntriesByProject as repoListRevenueEntriesByProject,
  insertRevenueEntry as repoInsertRevenueEntry,
  findRevenueEntryById as repoFindRevenueEntryById,
  findRevenueEntriesByIds as repoFindRevenueEntriesByIds,
  updateRevenueEntryIfVersionMatches as repoUpdateRevenueEntryIfVersionMatches,
  listCollectionRows as repoListCollectionRows,
  type RevenueEntryRow,
} from "@/repositories/revenue-entries";
import { findLatestQuoteRevision as repoFindLatestQuoteRevision } from "@/repositories/quote-revisions";
import { listLinkedIssueEntryIdsByProject } from "@/repositories/revenue-issue-requests";
import { sumQuoteAmountByRevision as repoSumQuoteAmountByRevision } from "@/repositories/quote-lines";

export class ForbiddenError extends UserFacingError {}
export class ProjectNotFoundError extends UserFacingError {}

export const REVENUE_SETTLEMENT_MENU = "projects.revenue";
const REVENUE_ENTITY = "revenue_entry";

export type RevenueEntryKind = "issue" | "payment";

export type MoneyInputDto = { currency: Currency; amount: number; fxRate: number };
export type MoneyDto = MoneyInputDto & { amountKrw: number };

function moneyToDto(money: Money): MoneyDto {
  return { currency: money.currency, amount: money.amount, fxRate: money.fxRate, amountKrw: money.amountKrw };
}

// 계약 금액·발행 줄은 항상 「공급가 → 부가세 가산」 순방향 계산이다. 세율은
// 이 모듈이 정의하지 않고 04-02 Task 1의 applyTaxRule(+설정 레지스트리)을
// 그대로 부른다 — 부가세 계산 공식이 두 곳에 살지 않는다.
const VAT_SURCHARGE_RULE: TaxRule = {
  ruleKind: "vat_surcharge",
  roundingUnit: 1,
  roundingMethod: "round",
  minWithholdingAmount: 0,
  basisDate: "evidence_date",
};

export type RevenueDeps = {
  getSettingValue: typeof defaultGetSettingValue;
};

// 부가세 포함 합계가 금액 칸 범위를 넘으면 던지지 않고 부가세 · 합계 없이 막힘 글자를 돌려준다 — 매출 표 · 발행 요청 목록 전체가
// 한 줄 때문에 죽지 않고 그 칸 · 그 행만 막힌다. 범위 밖이 아닌 오류는 그대로 올린다.
export async function computeVat(
  supplyKrw: number,
  evidenceDate: Date,
  deps?: Partial<RevenueDeps>,
): Promise<{ vatKrw: number; totalKrw: number; vatBlockedReason: null } | { vatKrw: null; totalKrw: null; vatBlockedReason: string }> {
  try {
    const result = await applyTaxRule(
      supplyKrw,
      VAT_SURCHARGE_RULE,
      { paymentDate: evidenceDate, evidenceDate },
      deps?.getSettingValue ? { getSettingValue: deps.getSettingValue } : undefined,
    );
    return { vatKrw: result.vatKrw, totalKrw: result.payableKrw, vatBlockedReason: null };
  } catch (error) {
    if (error instanceof MoneyInputError && error.reason === "range") return { vatKrw: null, totalKrw: null, vatBlockedReason: KRW_RANGE_UNAVAILABLE };
    throw error;
  }
}

// 입금 줄 전용 — 통장 합계(부가세 포함)에서 공급가액을 역산한다. **재계산
// 합계가 입력과 어긋나도 여기서 조정하지 않는다** — 차이(delta)를 그대로
// 돌려주고 화면이 표시한다(ROADMAP 기준 5, §2-4 금지 사항).
async function computeGrossFromPayment(
  totalKrw: number,
  entryDate: Date,
  deps?: Partial<RevenueDeps>,
): Promise<{ grossKrw: number; recomputeDeltaKrw: number }> {
  const getValue = deps?.getSettingValue ?? defaultGetSettingValue;
  const vatRate = await getValue(TAX_VAT_RATE, { asOf: entryDate });
  const unit = roundingUnitOf(await getValue(TAX_ROUNDING_VAT_UNIT, { asOf: entryDate }));
  const grossKrw = grossFromTotal(totalKrw, vatRate, unit, "round");
  const recomputedVat = fractionKrw(BigInt(grossKrw) * BigInt(rateToBp(vatRate)), BigInt(10_000), unit, "round");
  const recomputedTotal = grossKrw + recomputedVat;
  return { grossKrw, recomputeDeltaKrw: recomputedTotal - totalKrw };
}

export type RevenueEntryDto = {
  id: string;
  kind: RevenueEntryKind;
  entryDate: string;
  amount: MoneyDto;
  vatKrw: number | null;
  totalKrw: number | null;
  computedGrossKrw: number | null;
  recomputeDeltaKrw: number | null;
  note: string | null;
  version: number;
  /** 07.6-01(Q1) — 이 줄을 지울 수 없는 이유(서버가 글자를 정한다). 발행 요청이 이어진 발행 줄만, 그 밖은 null. */
  deleteBlockedReason: string | null;
  /** 부가세 · 합계를 셈할 수 없을 때 그 자리에 보일 글자(서버가 정한다). 발행 줄만, 셈했으면 null. */
  vatBlockedReason: string | null;
};

// 07.6-01(Q1 · D-7610 — 사용자 카드 확정 11/4 22:24 KST 「그대로 막기」): 발행 요청이 이어진 발행 줄은 지우지 않는다.
export const LINKED_REQUEST_BLOCK = "발행 요청 연결 · 삭제 불가";

// 04-16(D-84) — 계약 금액은 입력이 아니라 고객 승인된 현재 차수의 견적 합계다. 미승인이면 금액 셋이 null이고
// pendingLabel(`{n}차 고객 승인 전`)만 있다 — 이전 승인 차수의 합계로 대신하지 않는다.
export type ContractInfo = {
  amountKrw: number | null;
  vatKrw: number | null;
  totalKrw: number | null;
  vatRateLabel: string | null;
  sourceLabel: string | null;
  pendingLabel: string | null;
  vatBlockedReason: string | null;
};

// project()가 필드 단위로 투영하는 대상. 배열 필드(issuedEntries·
// paidEntries)와 그 합계는 정보 항목 통과 여부에 따라 project()가 **키
// 자체를 싣지 않는다**(domain/permissions/project.ts). 04-16(D-85 · B-28 ·
// T-04-83): 발행 합계는 입금에서 파생되지 않아 발행 항목으로, 입금 합계와
// 잔액(미수·초과 입금)은 입금 항목으로 게이트한다 — 기획본부에게 입금 줄과
// 그 파생값이 통째로 빠져 발행액 − 미수 = 입금액 역산이 막힌다.
type RevenueProjectable = {
  contract: ContractInfo;
  issuedEntries: RevenueEntryDto[];
  paidEntries: RevenueEntryDto[];
  issuedTotalKrw: number;
  paidGrossTotalKrw: number;
  balanceKrw: number;
  /** 07-22(N22 · SC-20) — 수금 지연(collectionStatus). 잔액과 같은 입금 항목으로 게이트한다. */
  collectionOverdue: boolean;
};

export type RevenueDto = Partial<RevenueProjectable>;

export const REVENUE_DTO_SPEC: DtoSpec<RevenueProjectable, RevenueDto> = {
  fields: [
    { key: "contract", from: "contract", infoItem: "quote.amount" },
    { key: "issuedEntries", from: "issuedEntries", infoItem: "revenue.issued_amount" },
    { key: "paidEntries", from: "paidEntries", infoItem: "revenue.paid_amount" },
    { key: "issuedTotalKrw", from: "issuedTotalKrw", infoItem: "revenue.issued_amount" },
    { key: "paidGrossTotalKrw", from: "paidGrossTotalKrw", infoItem: "revenue.paid_amount" },
    { key: "balanceKrw", from: "balanceKrw", infoItem: "revenue.paid_amount" },
    { key: "collectionOverdue", from: "collectionOverdue", infoItem: "revenue.paid_amount" },
  ],
};

registerDto({
  name: "RevenueDto",
  fields: REVENUE_DTO_SPEC.fields.map((field) => ({ key: field.key, infoItem: field.infoItem })),
});

function toEntryDto(
  row: RevenueEntryRow,
  computed: { vatKrw: number | null; totalKrw: number | null; vatBlockedReason: string | null; computedGrossKrw: number | null; recomputeDeltaKrw: number | null },
  deleteBlockedReason: string | null = null,
): RevenueEntryDto {
  const money = moneyFromRow({
    currency: row.amountCurrency,
    foreignAmount: row.amountForeignAmount,
    fxRate: row.amountFxRate,
    amountKrw: row.amountAmountKrw,
  });
  return {
    id: row.id,
    kind: row.kind as RevenueEntryKind,
    entryDate: row.entryDate,
    amount: moneyToDto(money),
    vatKrw: computed.vatKrw,
    totalKrw: computed.totalKrw,
    vatBlockedReason: computed.vatBlockedReason,
    computedGrossKrw: computed.computedGrossKrw,
    recomputeDeltaKrw: computed.recomputeDeltaKrw,
    note: row.note,
    version: row.version,
    deleteBlockedReason,
  };
}

// 04-16(D-84 · B-27) — 현재 차수(최신 순번)가 승인됐으면 그 차수의 견적 합계와 승인일 기준 부가세. 기준일은 승인일의
// KST 날짜를 UTC 자정으로 만든 값이다 — 저장된 순간(KST 00:00 = 전날 UTC 15:00)을 넘기면 설정 조회가 UTC 날짜로
// 잘라 전날 세율을 쓴다(엔지니어링 리뷰 B §1, 발행 줄의 new Date(row.entryDate)와 같은 규칙).
async function deriveContract(viewer: Viewer, projectId: string, deps?: Partial<RevenueDeps>): Promise<ContractInfo> {
  const current = await repoFindLatestQuoteRevision(viewer, projectId);
  if (!current) throw new ProjectNotFoundError("존재하지 않는 프로젝트");
  if (current.customerApprovedAt === null) {
    return { amountKrw: null, vatKrw: null, totalKrw: null, vatRateLabel: null, sourceLabel: null, pendingLabel: `${current.seq}차 고객 승인 전`, vatBlockedReason: null };
  }
  const amountKrw = await repoSumQuoteAmountByRevision(viewer, current.id);
  const asOf = new Date(kstDateOf(current.customerApprovedAt));
  const vat = await computeVat(amountKrw, asOf, deps);
  const vatRate = await (deps?.getSettingValue ?? defaultGetSettingValue)(TAX_VAT_RATE, { asOf });
  return {
    amountKrw,
    vatKrw: vat.vatKrw,
    totalKrw: vat.totalKrw,
    vatRateLabel: `${Number((vatRate * 100).toFixed(2))}%`,
    sourceLabel: `${current.seq}차 고객 승인 합계`,
    pendingLabel: null,
    vatBlockedReason: vat.vatBlockedReason,
  };
}

// 04-02 Task 2 ③ — 파생 계약 금액(고객 승인된 현재 차수 합계) + 발행·입금 두 표를 한 DTO로 합쳐 돌려준다.
// 발행 줄은 순방향(공급가 → 부가세) 계산, 입금 줄은 역방향(통장 합계 →
// 공급가) 계산이라 서로 다른 함수를 부른다.
export async function listRevenue(viewer: Viewer, projectId: string, deps?: Partial<RevenueDeps>): Promise<RevenueDto> {
  // domain/projects의 scope-aware findProject와 같은 검사(뷰 권한 + scope
  // + 아카이브)를 여기서 다시 한다 — domain/projects ↔ domain/revenue
  // 순환 import를 피하기 위한 최소 복제(도메인 4계층 원칙).
  // 06.2(D-6208): 프로젝트 범위 — 260907 `O: server/src/settlement.ts:453` 참여자 조각 누락을 따르지 않는다.
  const scope = await projectRowScope(viewer);
  if (scope.rows === "none") throw new ProjectNotFoundError("존재하지 않는 프로젝트");

  const projectRow = await findProjectInScope(viewer, scope, projectId);
  if (!projectRow) throw new ProjectNotFoundError("존재하지 않는 프로젝트");
  if (projectRow.archivedAt !== null && !scope.includeArchived) throw new ProjectNotFoundError("존재하지 않는 프로젝트");

  const contract = await deriveContract(viewer, projectId, deps);

  const rows = await repoListRevenueEntriesByProject(viewer, projectId);
  const issuedRows = rows.filter((row) => row.kind === "issue");
  const paidRows = rows.filter((row) => row.kind === "payment");
  const linkedEntryIds = new Set(await listLinkedIssueEntryIdsByProject(viewer, projectId));

  const issuedEntries = await Promise.all(
    issuedRows.map(async (row) => {
      const vat = await computeVat(row.amountAmountKrw, new Date(row.entryDate), deps);
      return toEntryDto(
        row,
        { vatKrw: vat.vatKrw, totalKrw: vat.totalKrw, vatBlockedReason: vat.vatBlockedReason, computedGrossKrw: null, recomputeDeltaKrw: null },
        linkedEntryIds.has(row.id) ? LINKED_REQUEST_BLOCK : null,
      );
    }),
  );
  const paidEntries = await Promise.all(
    paidRows.map(async (row) => {
      const gross = await computeGrossFromPayment(row.amountAmountKrw, new Date(row.entryDate), deps);
      return toEntryDto(row, {
        vatKrw: null,
        totalKrw: null,
        vatBlockedReason: null,
        computedGrossKrw: gross.grossKrw,
        recomputeDeltaKrw: gross.recomputeDeltaKrw,
      });
    }),
  );

  const issuedTotalKrw = issuedEntries.reduce((sum, entry) => sum + entry.amount.amountKrw, 0);
  const paidGrossTotalKrw = paidEntries.reduce((sum, entry) => sum + (entry.computedGrossKrw ?? 0), 0);
  const balanceKrw = paidGrossTotalKrw - issuedTotalKrw;

  const collection = (await collectionOverdueByProject(viewer, [projectId], {}, deps)).get(projectId);

  const projectable: RevenueProjectable = {
    contract,
    issuedEntries,
    paidEntries,
    issuedTotalKrw,
    paidGrossTotalKrw,
    balanceKrw,
    collectionOverdue: collection?.overdue ?? false,
  };

  return project(viewer, projectable, REVENUE_DTO_SPEC);
}

export type CollectionOverdueDeps = Partial<RevenueDeps> & {
  loadHolidayLookup?: (years: number[]) => Promise<HolidayLookup>;
  listCollectionRows?: typeof repoListCollectionRows;
};

const NO_HOLIDAY_DATES: ReadonlySet<string> = new Set();

// 07-22(D-746 · D-735 · C-P2-11) — 수금 지연 읽기 입구. 판정은 collection.ts 한 벌이고, 여기는 재료를 모은다: 설정 `수금 기한 일수` 한 번 ·
// 저장소 한 질의 · 공휴일 한 번(프로젝트 수와 무관). 입금은 상세 잔액 줄과 같은 공급가액(computeGrossFromPayment — paidGrossTotalKrw와 같은 식)이고,
// 같은 날짜의 세율 · 절사 단위 읽기는 한 호출 안에서 한 번이다. 공휴일은 덜 받은 줄이 될 수 있는 해 [최소 발행 해, 최대 발행 해 + 1]을 음력 표
// 범위로 잘라 읽고, 표 밖 해는 주말만 뺀다(domain/payments/pay-schedule-load.ts · domain/leave/guard.ts D-6306 꼴 — 목록이 깨지지 않게).
// 프로젝트 id는 호출자가 범위를 판정한 뒤의 것이다.
export async function collectionOverdueByProject(
  viewer: Viewer,
  projectIds: readonly string[],
  // tx — 알림 tick 잠금 트랜잭션. 있으면 설정 · 줄 · 공휴일을 모두 그 tx로 읽는다(풀의 다른 연결 없음 · 공휴일은 보장 없이 읽기만).
  opts: { today?: string; tx?: DbOrTx } = {},
  deps?: CollectionOverdueDeps,
): Promise<Map<string, CollectionStatus>> {
  const result = new Map<string, CollectionStatus>();
  if (projectIds.length === 0) return result;
  const tx = opts.tx;
  const getValue: RevenueDeps["getSettingValue"] =
    deps?.getSettingValue ??
    (tx
      ? (def, readOpts) =>
          defaultGetSettingValue(def, readOpts, {
            findSimpleValue: (v, key) => findSimpleValue(v, key, tx),
            findEffectiveValue: (v, key, asOf) => findEffectiveValue(v, key, asOf, tx),
          })
      : defaultGetSettingValue);
  const [dueDays, rows] = await Promise.all([
    getValue(PROJECT_COLLECTION_DUE_DAYS),
    (deps?.listCollectionRows ?? repoListCollectionRows)(viewer, projectIds, tx),
  ]);

  // 같은 날짜의 세율 · 절사 단위 읽기를 한 번으로(T-07-22-05).
  const memo = new Map<string, Promise<unknown>>();
  function memoGetValue<T>(def: SettingDef<T>, readOpts?: { asOf?: Date }): Promise<T> {
    const key = `${def.key}@${readOpts?.asOf?.toISOString() ?? ""}`;
    let cached = memo.get(key);
    if (!cached) {
      cached = getValue(def, readOpts);
      memo.set(key, cached);
    }
    return cached as Promise<T>;
  }

  const issuesByProject = new Map<string, CollectionIssue[]>();
  const paidByProject = new Map<string, number>();
  const issueYears: number[] = [];
  for (const row of rows) {
    if (row.kind === "issue") {
      const list = issuesByProject.get(row.projectId) ?? [];
      list.push({ entryDate: row.entryDate, amountKrw: row.amountAmountKrw, createdAt: row.createdAt, id: row.id });
      issuesByProject.set(row.projectId, list);
      issueYears.push(Number(row.entryDate.slice(0, 4)));
    }
  }
  for (const row of rows) {
    if (row.kind !== "payment") continue;
    const gross = await computeGrossFromPayment(row.amountAmountKrw, new Date(row.entryDate), { getSettingValue: memoGetValue });
    paidByProject.set(row.projectId, (paidByProject.get(row.projectId) ?? 0) + gross.grossKrw);
  }

  let lookup: HolidayLookup = () => NO_HOLIDAY_DATES;
  if (issueYears.length > 0) {
    const inTable: number[] = [];
    const to = Math.min(Math.max(...issueYears) + 1, LUNAR_TABLE_LAST_YEAR);
    for (let year = Math.max(Math.min(...issueYears), LUNAR_TABLE_FIRST_YEAR); year <= to; year += 1) inTable.push(year);
    if (inTable.length > 0) {
      const loaded = await (deps?.loadHolidayLookup ?? (tx ? (years: number[]) => readHolidayLookup(years, tx) : defaultLoadHolidayLookup))(inTable);
      lookup = (year) => (year < LUNAR_TABLE_FIRST_YEAR || year > LUNAR_TABLE_LAST_YEAR ? NO_HOLIDAY_DATES : loaded(year));
    }
  }

  const today = opts.today ?? kstToday(new Date());
  for (const projectId of projectIds) {
    result.set(
      projectId,
      collectionStatus({ issues: issuesByProject.get(projectId) ?? [], paidSupplyKrw: paidByProject.get(projectId) ?? 0, dueDays, today, lookup }),
    );
  }
  return result;
}

export type RevenueEntryWriteRow = {
  id?: string;
  /** 04-41(ENG-D10) — 화면이 만든 uuid(`id`)로 넣는 새 줄. 재전송에도 같은 id를 싣는다. */
  isNew?: true;
  version?: number;
  entryDate: string;
  amount: MoneyInputDto;
  /** 환율 칸을 이번 저장에서 실제로 고쳤을 때만 true(외화일 때만 의미가 있다). */
  fxRateTouched?: boolean;
  note?: string | null;
  /** 06-18(D-610) — 이 새 줄이 닫는 발행 요청 id. 이 모듈은 읽지 않는다 — 원장(domain/projects/ledger)이 저장 뒤 같은 tx로 잇는다. */
  fromIssueRequestId?: string;
};

export type SaveRevenueInput = {
  issuedEntries?: RevenueEntryWriteRow[];
  paidEntries?: RevenueEntryWriteRow[];
};

export type RevenueWriteDeps = {
  can: typeof defaultCan;
  recordAction: typeof defaultRecordAction;
  /** 04-41 — 커밋 뒤 최근 환율 기억. 테스트가 실패를 주입한다. */
  rememberFxRate: typeof rememberFxRate;
  /** 04-41(B §1) — 트랜잭션 앞에서 계산한 권한. 있으면 잠긴 트랜잭션 안에서 권한을 조회하지 않는다. */
  rights: { canWriteEntries: boolean };
  /** 07.6-01(D-7608) — 입금일 미래 판정의 오늘(KST). 테스트가 시각을 주입한다. */
  now: () => Date;
};

const ENTRY_SCOPE_RULE = "revenue.entry-scope";
const REPLAY_RULE = "revenue.replay-mismatch";
export const ENTRY_NOT_FOUND = "줄을 찾을 수 없음 · 새로 고침";
const REPLAY_MISMATCH = "이미 저장된 줄과 값이 다름 · 새로 고침";

type EntryPayload = {
  entryDate: string;
  amountCurrency: Currency;
  amountForeignAmount: string | null;
  amountFxRate: string;
  amountAmountKrw: number;
  note: string | null;
};

type PreparedEntry = { input: RevenueEntryWriteRow; payload: EntryPayload };

// 04-41(B §2 · B3) — 금액은 쓰기 전에 전부 한 규칙(normalizeMoneyInput)으로 정규화한다. 걸린 줄은 그 표의 줄 순번·id로
// 칸 오류를 모아 배치 전체를 거부한다(견적 줄과 같은 SaveRejectedError — PG 범위 오류로 새지 않는다).
function prepareEntries(rows: RevenueEntryWriteRow[], formatErrors: CellFormatError[]): PreparedEntry[] {
  const prepared: PreparedEntry[] = [];
  rows.forEach((input, rowIndex) => {
    if (input.entryDate === "") {
      formatErrors.push({ rowIndex, ...(input.id ? { rowId: input.id } : {}), field: "entryDate", label: "날짜", reason: DATE_EMPTY_ERROR });
      return;
    }
    if (!isCalendarDate(input.entryDate)) {
      formatErrors.push({ rowIndex, ...(input.id ? { rowId: input.id } : {}), field: "entryDate", label: "날짜", reason: DATE_FORMAT_ERROR });
      return;
    }
    try {
      const columns = moneyToColumns(input.amount);
      prepared.push({
        input,
        payload: {
          entryDate: input.entryDate,
          amountCurrency: columns.currency,
          amountForeignAmount: columns.foreignAmount,
          amountFxRate: columns.fxRate,
          amountAmountKrw: columns.amountKrw,
          note: input.note ?? null,
        },
      });
    } catch (error) {
      if (!(error instanceof MoneyInputError)) throw error;
      formatErrors.push({ rowIndex, ...(input.id ? { rowId: input.id } : {}), field: "amount", label: "금액", reason: error.message });
    }
  });
  return prepared;
}

function sameStoredEntry(stored: RevenueEntryRow, owner: { projectId: string; kind: RevenueEntryKind }, payload: EntryPayload): boolean {
  return (
    stored.archivedAt === null &&
    stored.projectId === owner.projectId &&
    stored.kind === owner.kind &&
    stored.entryDate === payload.entryDate &&
    stored.amountCurrency === payload.amountCurrency &&
    stored.amountForeignAmount === payload.amountForeignAmount &&
    stored.amountFxRate === payload.amountFxRate &&
    stored.amountAmountKrw === payload.amountAmountKrw &&
    stored.note === payload.note
  );
}

// 07.1-13 S8: 로그 줄 전후 보기 — 날짜 · 금액(Money 글자) · 메모만 비교한다(version · id 제외).
export function entryChangeView(entry: EntryPayload | RevenueEntryRow): Record<string, unknown> {
  return {
    entryDate: entry.entryDate,
    amount: moneyChangeText({
      currency: entry.amountCurrency,
      foreignAmount: entry.amountForeignAmount,
      fxRate: entry.amountFxRate,
      amountKrw: entry.amountAmountKrw,
    }),
    note: entry.note,
  };
}

// 04-41(Codex #1 · ENG-D10) — 기존 줄은 이 프로젝트·이 종류의 줄만 고친다(아니면 `줄을 찾을 수 없음`). 새 줄은 화면
// id로 멱등 삽입하고, 이미 있으면 같은 프로젝트·종류의 활성 줄이고 값이 같을 때만 응답을 잃은 재전송(no-op)이다.
// 환율 기억은 여기서 하지 않고 실제로 쓴 외화 줄만 돌려준다 — 커밋 뒤에 트랜잭션을 연 쪽이 기억한다.
async function saveEntries(
  viewer: Viewer,
  projectId: string,
  kind: RevenueEntryKind,
  entries: PreparedEntry[],
  priorById: ReadonlyMap<string, RevenueEntryRow>,
  tx: DbOrTx,
): Promise<{ written: number; fxToRemember: FxToRemember[]; lineChanges: Omit<LineChange, "no">[] }> {
  let written = 0;
  const fxToRemember: FxToRemember[] = [];
  // 07.1-13 S8: 실제로 쓴 줄의 전후. 순번(no)은 saveRevenueInTx가 쓰기 뒤 표 순서로 붙인다. 매출 줄은 항목명이 없다(name null).
  const lineChanges: Omit<LineChange, "no">[] = [];
  const pushChange = (id: string, changes: Record<string, [unknown, unknown]>) => {
    if (Object.keys(changes).length > 0) lineChanges.push({ id, kind, name: null, changes });
  };
  for (const { input, payload } of entries) {
    if (input.id && input.isNew) {
      const inserted = await repoInsertRevenueEntry(viewer, { id: input.id, projectId, kind, ...payload }, tx);
      if (!inserted) {
        const stored = await repoFindRevenueEntryById(viewer, input.id, tx);
        if (!stored || !sameStoredEntry(stored, { projectId, kind }, payload)) {
          denyWrite(viewer, REPLAY_RULE, { projectId, entryIds: [input.id] }, new UserFacingError(REPLAY_MISMATCH));
        }
        continue;
      }
      pushChange(inserted.id, buildChanges({}, entryChangeView(payload)));
    } else if (input.id) {
      if (input.version === undefined) {
        throw new UserFacingError("버전 정보 필요 · 새로 고침");
      }
      const updated = await repoUpdateRevenueEntryIfVersionMatches(viewer, input.id, input.version, { projectId, kind }, payload, tx);
      if (!updated) {
        const stored = await repoFindRevenueEntryById(viewer, input.id, tx);
        if (!stored || stored.projectId !== projectId || stored.kind !== kind) {
          denyWrite(viewer, ENTRY_SCOPE_RULE, { projectId, entryIds: [input.id] }, new UserFacingError(ENTRY_NOT_FOUND));
        }
        // 07.6-01(R6): 보관된 줄은 없음과 같은 글자 — 낡은 탭의 정상 사용자라 denyWrite(write.denied 경고)를 부르지 않는다.
        if (stored.archivedAt !== null) throw new UserFacingError(ENTRY_NOT_FOUND);
        // SF-2 — 응답을 잃은 재전송: 첫 커밋이 version을 하나 올렸고 값이 이번 입력과 같으면 no-op(쓰기·로그 없음).
        if (stored.version === input.version + 1 && sameStoredEntry(stored, { projectId, kind }, payload)) continue;
        throw new UserFacingError(`다른 사람이 먼저 이 줄을 바꿈 · 덮어쓰기 / 그 값으로(줄 ${input.id})`);
      }
      // 이전 값은 묶음 읽기 행이 입력 version과 같을 때만 — 조건 UPDATE가 성공했으니 그 행이 덮인 값이다(이전 값을 지어내지 않는다).
      const prior = priorById.get(input.id);
      if (prior && prior.version === input.version) pushChange(input.id, buildChanges(entryChangeView(prior), entryChangeView(payload)));
    } else {
      const inserted = await repoInsertRevenueEntry(viewer, { projectId, kind, ...payload }, tx);
      if (inserted) pushChange(inserted.id, buildChanges({}, entryChangeView(payload)));
    }
    written += 1;
    if (payload.amountCurrency !== "KRW" && input.fxRateTouched) {
      fxToRemember.push({ currency: payload.amountCurrency, rate: Number(payload.amountFxRate) });
    }
  }
  return { written, fxToRemember, lineChanges };
}

// 07.1-13(#316 P2): 순번 = 쓰기 뒤 매출 표의 그 줄 자리(1부터). 화면은 고친 줄만 보내므로 요청 배열 순서가 아니라 listRevenue와
// 같은 목록(listRevenueEntriesByProject — 종류별 날짜 순)을 같은 tx로 읽고, 화면이 그 순서 그대로 발행 · 입금 표를 그린다
// (app/(app)/projects/[id]/quote-table.tsx entriesFromDto → revenue-section.tsx Table rows). 바뀐 줄이 없으면 읽지 않는다.
async function numberEntryChanges(viewer: Viewer, projectId: string, changes: Omit<LineChange, "no">[], tx: DbOrTx): Promise<LineChange[]> {
  if (changes.length === 0) return [];
  const rows = await repoListRevenueEntriesByProject(viewer, projectId, tx);
  const numbers = new Map<string, number>();
  for (const kind of ["issue", "payment"] as const) {
    rows.filter((row) => row.kind === kind).forEach((row, index) => numbers.set(row.id, index + 1));
  }
  return changes
    .map((change) => ({ ...change, no: numbers.get(change.id) ?? 0 }))
    .sort((a, b) => (a.kind === b.kind ? a.no - b.no : a.kind === "issue" ? -1 : 1));
}

// 04-41(B §1) — 트랜잭션을 여는 쪽(원장 합성 저장)이 잠그기 전에 읽는 매출 줄 쓰기 권한.
export async function revenueWriteRights(viewer: Viewer, can: typeof defaultCan = defaultCan): Promise<{ canWriteEntries: boolean }> {
  return { canWriteEntries: await can(viewer, REVENUE_SETTLEMENT_MENU, "write") };
}

// 04-02 Task 2 ③ — 발행·입금 줄은 "projects.revenue" write로 쓴다. 보내지
// 않은 그룹은 아예 건드리지 않는다 — 권한 없이 줄을 실어 보내면 조용히
// 무시하지 않고 거부한다(T-04-10, 조작 방어). 계약 금액은 쓰지 않는다(04-41 ·
// D-84 — 고객 승인된 현재 차수 합계에서 파생된다).
// 트랜잭션을 여는 쪽(04-02: 견적 줄과 한 트랜잭션으로 묶는 domain/projects/ledger.ts)은 saveRevenueInTx를 직접 부르고, 돌려받은
// 기억할 환율을 커밋 뒤에 기억한다. 권한(rights)은 잠그기 전에 계산해 넘긴다 — 잠긴 트랜잭션 안에서 조회하지 않는다.
export async function saveRevenueInTx(
  viewer: Viewer,
  projectId: string,
  input: SaveRevenueInput,
  deps: Pick<RevenueWriteDeps, "rights"> & Partial<Pick<RevenueWriteDeps, "recordAction" | "now">>,
  tx: DbOrTx,
): Promise<FxToRemember[]> {
  if ((input.issuedEntries || input.paidEntries) && !deps.rights.canWriteEntries) {
    throw new ForbiddenError("발행·입금 줄 저장 권한 없음");
  }

  const formatErrors: CellFormatError[] = [];
  const issued = prepareEntries(input.issuedEntries ?? [], formatErrors);
  const paid = prepareEntries(input.paidEntries ?? [], formatErrors);
  if (formatErrors.length > 0) throw new SaveRejectedError([], formatErrors);

  // 07.1-13 S8(E-P2-39): 고치는 기존 줄의 이전 값을 쓰기 전에 같은 tx로 한 번 묶어 읽는다(줄마다 질의하지 않는다).
  const editedIds = [...issued, ...paid].flatMap(({ input }) => (input.id && !input.isNew ? [input.id] : []));
  const priorById = new Map((await repoFindRevenueEntriesByIds(viewer, editedIds, tx)).map((row) => [row.id, row] as const));
  // 07.6-01(D-7608): 새 입금 줄 · 바뀐 입금일이 오늘(KST) 뒤면 칸 오류로 전부 거부 — 형식 오류 봉투가 먼저, 발행 줄은 보지 않는다.
  const futurePaid = futurePaidDateErrors(input.paidEntries ?? [], priorById, kstToday((deps.now ?? (() => new Date()))()));
  if (futurePaid.length > 0) throw new SaveRejectedError([], futurePaid);
  const issuedResult = await saveEntries(viewer, projectId, "issue", issued, priorById, tx);
  const paidResult = await saveEntries(viewer, projectId, "payment", paid, priorById, tx);

  // 04-12(엔지 리뷰 A §1 P2) — 같은 tx로 남긴다(합성 저장이 뒤에서 거부되면 로그도 되돌아간다). 재전송 no-op은 남기지 않는다.
  if (issuedResult.written + paidResult.written > 0) {
    const recordAction = deps.recordAction ?? defaultRecordAction;
    const lineChanges = await numberEntryChanges(viewer, projectId, [...issuedResult.lineChanges, ...paidResult.lineChanges], tx);
    await recordAction(
      viewer,
      { actionType: "document_update", entity: REVENUE_ENTITY, entityId: projectId, ...(lineChanges.length > 0 ? { detail: { lineChanges } } : {}) },
      { tx },
    );
  }
  return [...issuedResult.fxToRemember, ...paidResult.fxToRemember];
}

export async function saveRevenue(
  viewer: Viewer,
  projectId: string,
  input: SaveRevenueInput,
  deps?: Partial<RevenueWriteDeps>,
): Promise<RevenueDto | null> {
  // 06.2 F-7: 쓰기 전에 범위 관문 — 범위 밖이면 존재를 새지 않는 없음(listRevenue와 같은 문구).
  if (!(await findProjectInScope(viewer, await projectRowScope(viewer, undefined, { fundOp: [REVENUE_SETTLEMENT_MENU, "write"] }), projectId))) throw new ProjectNotFoundError("존재하지 않는 프로젝트");
  // 줄을 싣지 않으면 권한을 보지 않는다(saveRevenueInTx도 그때는 rights를 읽지 않는다).
  const rights = deps?.rights ?? (input.issuedEntries || input.paidEntries ? await revenueWriteRights(viewer, deps?.can) : { canWriteEntries: false });
  // 07.2-17(T-07.2-17-02): 단독 저장도 합성 저장(saveProjectLedger)처럼 프로젝트 행을 먼저 잠그고 잠근 행으로 보관 여부를 본다 —
  // 보관된 프로젝트에는 매출 줄을 쓰지 않는다(보관함 권한자도).
  const fxToRemember = await withTransaction(async (tx) => {
    const locked = await lockProjectForWrite(viewer, projectId, tx);
    if (!locked || locked.archivedAt !== null) throw new ProjectNotFoundError("존재하지 않는 프로젝트");
    return saveRevenueInTx(viewer, projectId, input, { rights, recordAction: deps?.recordAction, now: deps?.now }, tx);
  });
  await rememberFxAfterCommit(fxToRemember, deps?.rememberFxRate);
  return listRevenue(viewer, projectId);
}
