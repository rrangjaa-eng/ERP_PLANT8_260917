import { and, desc, eq, ilike, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { InferSelectModel, SQL } from "drizzle-orm";
import { db } from "@/db/client";
import {
  actionLog,
  corpCardUsages,
  expenses,
  projectBudgetEntries,
  projects,
  purchaseRequests,
  quoteLines,
  quoteRevisions,
  reserveEntries,
  revenueEntries,
  revenueIssueRequests,
  settlementApprovals,
  teams,
  users,
  vendors,
} from "@/db/schema";
import type { Viewer } from "@/domain/viewer";
import type { RowScope } from "@/domain/permissions/scope-for";
import { rowScopeCondition } from "@/repositories/row-scope";
import type { DbOrTx } from "@/repositories/document-counters";
import { rowSource } from "@/repositories/cutover";
import { ISSUED_BASIS_STATUSES, type ProfitBasis } from "@/domain/projects/list-view";
import type { ProjectStatus } from "@/domain/projects/status-transitions";

export type ProjectRow = InferSelectModel<typeof projects>;

// 04-17(CEO C-01) — 이 파일의 모든 집계 · 금액 반환은 JS number다: 돈 합은 SQL에서 `bigint`로 더하고
// `mapWith(Number)`로 리포지토리 경계에서 바꾼다(21억 초과에서 `int` 오류 · 문자열 합계가 나지 않는다).

// 04-05 Task 1 ① — 목록·집계가 공유하는 「현재 차수」 파생 표. D-54: 최신
// 차수(seq 최댓값)만 현재다. project_id당 정확히 한 행(selectDistinctOn).
function currentRevisionsSubquery() {
  return db
    .selectDistinctOn([quoteRevisions.projectId], {
      projectId: quoteRevisions.projectId,
      revisionId: quoteRevisions.id,
    })
    .from(quoteRevisions)
    .orderBy(quoteRevisions.projectId, desc(quoteRevisions.seq))
    .as("current_revisions");
}

// 현재 차수의 견적 줄 합계(견적가·실행가) — revision_id당 한 행. 보관된 줄은 빼고
// 취소 줄은 견적가 0으로 더한다(04-12 · A-04 — 취소 줄의 견적가 열이 이미 0이다).
// 04-17(엔지 리뷰 C §4 P2) — 현재 차수의 줄만 모아 더한다(모든 차수의 줄을 GROUP BY하지 않는다).
// 07-24(D-733): 예산 현황 사용액이 같은 식을 쓴다(repositories/project-budget-entries.ts) — 실행가 합을 새로 짜지 않는다.
export function lineSumsSubquery(viewer: Viewer) {
  void viewer;
  const currentRevisionIds = db
    .selectDistinctOn([quoteRevisions.projectId], { id: quoteRevisions.id })
    .from(quoteRevisions)
    .orderBy(quoteRevisions.projectId, desc(quoteRevisions.seq));
  return db
    .select({
      revisionId: quoteLines.revisionId,
      quoteSum: sql<number>`coalesce(sum(${quoteLines.quoteAmountKrw}), 0)::bigint`.as("quote_sum"),
      executionSum: sql<number>`coalesce(sum(${quoteLines.executionAmountKrw}), 0)::bigint`.as("execution_sum"),
    })
    .from(quoteLines)
    .where(and(isNull(quoteLines.archivedAt), inArray(quoteLines.revisionId, currentRevisionIds)))
    .groupBy(quoteLines.revisionId)
    .as("line_sums");
}

// 04-17(D-85 · C-14 · 엔지 리뷰 C §4 P2) — 발행 줄만(입금 줄 제외) · 보관 제외 합계와 줄 수. 표 전체를 GROUP BY하지 않고
// 행 필터를 지난 프로젝트마다 LEFT JOIN LATERAL로 구한다(revenue_entries_project_kind_date_idx).
function issuedSumsLateral() {
  return db
    .select({
      issuedSum: sql<number | null>`sum(${revenueEntries.amountAmountKrw})::bigint`.as("issued_sum"),
      issuedCount: sql<number>`count(*)::int`.as("issued_count"),
    })
    .from(revenueEntries)
    .where(and(eq(revenueEntries.projectId, projects.id), eq(revenueEntries.kind, "issue"), isNull(revenueEntries.archivedAt)))
    .as("issued");
}

// 04-17(교차 그룹 계약 7 · DR-8 · DR-38 · C-16) — 행 단위 식의 유일한 정의. 기준 금액은 정산·완료이고 발행 줄이 1개
// 이상일 때만 발행 합계, 그 밖은 견적 합계다(domain/projects/list-view의 profitBasisFor와 같은 규칙 · 같은 상태 목록).
// 수익금 = 기준 − 실행가, 수익률 = 수익금 ÷ 기준(기준 ≤ 0이면 NULL).
function rowMoneyExpressions(
  lineSums: ReturnType<typeof lineSumsSubquery>,
  issued: ReturnType<typeof issuedSumsLateral>,
) {
  const quote = sql`coalesce(${lineSums.quoteSum}, 0)`;
  const execution = sql`coalesce(${lineSums.executionSum}, 0)`;
  const issuedCount = sql`coalesce(${issued.issuedCount}, 0)`;
  const issuedBasisStatuses = sql.join(
    ISSUED_BASIS_STATUSES.map((status: ProjectStatus) => sql`${status}`),
    sql`, `,
  );
  const isIssuedBasis = sql`(${projects.status} in (${issuedBasisStatuses}) and ${issuedCount} > 0)`;
  const basis = sql`(case when ${isIssuedBasis} then coalesce(${issued.issuedSum}, 0) else ${quote} end)`;
  const profit = sql`(${basis} - ${execution})`;
  return {
    quote,
    execution,
    issuedCount,
    basis,
    profit,
    revenue: sql`(case when ${issuedCount} > 0 then ${issued.issuedSum} end)`,
    rate: sql`(case when ${basis} > 0 then ${profit}::float8 / ${basis} end)`,
    profitBasis: sql`(case when ${isIssuedBasis} then 'issued' else 'quote' end)`,
  };
}

export type ProjectListFilter = {
  /** 단일 선택(전체 상태 select, D-51) — 빈 값이면 필터 없음. */
  status?: string;
  teamId?: string;
  /**
   * 보기 범위 R(04-17 D-89 · D-90) — 없으면 범위 없음(전체 연도). 종료일이 있는 행은 기간이 R과 겹치면 보이고
   * (시작일이 없으면 종료일로 본다), 종료일이 없는 행은 수주중이면 항상, 그 밖은 등록일(KST 날짜)이 R 안일 때만 보인다.
   */
  range?: { start?: string; end?: string };
  /** 프로젝트명·번호·클라이언트명 ILIKE. */
  search?: string;
  /** 07.5-04 D-7522: 검색어가 함께 찾는 추가 칸 키(이 사람에게 보이는 활성 텍스트 칸 — domain이 정한다). 비면 절을 더하지 않는다. */
  customTextKeys?: readonly string[];
  /** 07.5-04 D-7510: 선택 칸 거르개(정의 키 → 활성 선택지 값 — domain이 거른 뒤 넘긴다). 비면 절을 더하지 않는다. */
  customSelects?: readonly { key: string; value: string }[];
};

export const PROJECT_SORT_KEYS = [
  "number",
  "client",
  "name",
  "endDate",
  "revenueKrw",
  "quoteAmountKrw",
  "executionAmountKrw",
  "profitKrw",
  "profitRate",
] as const;
export type ProjectSortKey = (typeof PROJECT_SORT_KEYS)[number];
export type ProjectSort = { key: ProjectSortKey; direction: "asc" | "desc" };

export type ProjectListRow = {
  id: string;
  number: string;
  name: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  clientName: string;
  teamName: string;
  pmUserName: string;
  quoteAmountKrw: number;
  executionAmountKrw: number;
  // 04-17 — 행 단위 식(계약 7). 04-18이 DTO 명세에 올렸다(발행 줄 수는 명세 밖).
  /** 발행 줄 합계 — 발행 줄이 0개면 null. */
  revenueKrw: number | null;
  issuedCount: number;
  profitBasis: ProfitBasis;
  /** 수익금 = 기준 금액 − 실행가(D-87) — DTO의 profitKrw. */
  netProfitKrw: number;
  /** 수익금 ÷ 기준 금액 — 기준 ≤ 0이면 null. */
  profitRate: number | null;
};

// 04-17(D-90) — 귀속 구간: "in"(종료일이 R 안, R이 없으면 종료일 있는 전부) · "undetermined"(종료일 없음) · 종료 연도 문자열.
export type ProjectAggregateBucket = {
  bucket: string;
  count: number;
  revenueKrw: number;
  quoteAmountKrw: number;
  executionAmountKrw: number;
  profitKrw: number;
  basisAmountKrw: number;
  /** 구간의 Σ수익금 ÷ Σ기준 — Σ기준 ≤ 0이면 null. */
  profitRate: number | null;
};

// 목록 쿼리와 집계 쿼리가 공유하는 **같은 행 필터 서술자**(T-04-28) — 한쪽만
// 고치면 합계가 그 사람이 볼 수 없는 행을 더하거나 덜 더치는 정보 노출이
// 된다. 두 함수 모두 이 함수 하나만 호출한다.
// 04-17(사용자 D18 · C-21): 보관된 프로젝트는 보관함을 볼 수 있는 계급에게도 목록·합계에 없다.
// 06.2(D-6204 · T-06.2-22): 행 범위도 같은 조건 — 목록 · 합계가 이 함수 하나로 같은 행만 본다.
function projectFilterConditions(viewer: Viewer, filter: ProjectListFilter, scope: RowScope) {
  const conditions: (SQL | undefined)[] = [
    isNull(projects.archivedAt),
    rowScopeCondition(viewer, scope, { projectId: projects.id, teamId: projects.teamId, pmUserId: projects.pmUserId }),
  ];
  if (filter.status) conditions.push(eq(projects.status, filter.status));
  if (filter.teamId) conditions.push(eq(projects.teamId, filter.teamId));
  if (filter.range) conditions.push(rangeCondition(filter.range));
  if (filter.search) {
    const pattern = `%${filter.search}%`;
    // 07.5-04(D-7522) — 추가 칸 절은 키 · 패턴 매개변수 바인딩 + `%` · `_` 이스케이프. JSON 전체를 글자로 바꿔 찾지 않는다(키 이름 · 숨은 칸 값까지 맞는다).
    const byCustom = (filter.customTextKeys ?? []).map((key) => sql`${projects.customFields} ->> ${key} ILIKE ${likeContains(filter.search ?? "")}`);
    conditions.push(or(ilike(projects.name, pattern), ilike(projects.number, pattern), ilike(vendors.name, pattern), ...byCustom));
  }
  for (const { key, value } of filter.customSelects ?? []) {
    conditions.push(sql`${projects.customFields} @> ${JSON.stringify({ [key]: value })}::jsonb`);
  }
  return conditions;
}

function likeContains(value: string): string {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

// created_at은 시간대 없는 UTC 시각이다(세션 TimeZone = UTC) — KST 날짜로 바꿔 R과 비교한다.
const CREATED_ON_KST = sql`((${projects.createdAt} at time zone 'UTC') at time zone 'Asia/Seoul')::date`;
const ALWAYS_LISTED_UNDATED_STATUS: ProjectStatus = "bidding";

function withinRange(column: SQL, range: { start?: string; end?: string }): SQL {
  return and(
    range.start ? sql`${column} >= ${range.start}::date` : undefined,
    range.end ? sql`${column} <= ${range.end}::date` : undefined,
  ) ?? sql`true`;
}

// 04-17(D-89 · C-11 · 사용자 D19) — 겹침 조건 + 기간 미정 노출 규칙.
function rangeCondition(range: { start?: string; end?: string }): SQL {
  const dated = and(
    isNotNull(projects.endDate),
    range.end ? sql`coalesce(${projects.startDate}, ${projects.endDate}) <= ${range.end}::date` : undefined,
    range.start ? sql`${projects.endDate} >= ${range.start}::date` : undefined,
  );
  const undated = and(
    isNull(projects.endDate),
    or(eq(projects.status, ALWAYS_LISTED_UNDATED_STATUS), withinRange(CREATED_ON_KST, range)),
  );
  return or(dated, undated) ?? sql`true`;
}

// 04-17(D-90) — 귀속 구간 식. 행 필터(projectFilterConditions) 위에 얹는 분류일 뿐 행을 거르지 않는다.
function attributionBucket(range: { start?: string; end?: string } | undefined): SQL {
  if (!range) return sql`(case when ${projects.endDate} is null then 'undetermined' else 'in' end)`;
  const endDate = sql`${projects.endDate}`;
  return sql`(case when ${projects.endDate} is null then 'undetermined' when ${withinRange(endDate, range)} then 'in' else extract(year from ${projects.endDate})::int::text end)`;
}

// T-04-30 — 허용 목록 밖 정렬 키는 기본 정렬(종료일)로 떨어진다(임의 컬럼
// 정렬 방지). 호출자(domain)도 같은 허용 목록으로 한 번 더 막지만, 리포지토리
// 스스로도 신뢰하지 않는 입력을 받을 수 있다는 전제로 자체 방어한다.
function resolveSortColumn(
  key: ProjectSortKey,
  money: ReturnType<typeof rowMoneyExpressions>,
) {
  switch (key) {
    case "name":
      return projects.name;
    case "number":
      return projects.number;
    case "client":
      return vendors.name;
    case "revenueKrw":
      return money.revenue;
    // 04-18 리뷰 S1 — 표시와 같은 식(줄 없음 = 0)으로 정렬한다.
    case "quoteAmountKrw":
      return money.quote;
    case "executionAmountKrw":
      return money.execution;
    // 04-18(04-17 리뷰 S1) — 수익금 열과 같은 식(기준 − 실행가)으로 정렬한다.
    case "profitKrw":
      return money.profit;
    case "profitRate":
      return money.rate;
    case "endDate":
    default:
      return projects.endDate;
  }
}

// 04-05 Task 1 ① — 목록. 그룹(종료일 월, 기간 미정은 맨 아래)이 1차 정렬,
// 요청 정렬 키는 **그룹 안**에서의 순서다 — 그래야 열 머리글 정렬이 D-51의
// 월별 묶음 구조를 깨지 않는다. 04-17(D-91) — 번호 페이지는 `offset`·`limit`으로 한 쪽만 읽는다(정렬 끝의
// `projects.id`가 쪽 사이 순서를 고정한다).
export async function listProjectsPage(
  viewer: Viewer,
  opts: { scope: RowScope; filter: ProjectListFilter; sort: ProjectSort; offset: number; limit: number },
): Promise<ProjectListRow[]> {
  void viewer;
  if (opts.scope.rows === "none") return [];

  const currentRevisions = currentRevisionsSubquery();
  const lineSums = lineSumsSubquery(viewer);
  const issued = issuedSumsLateral();
  const money = rowMoneyExpressions(lineSums, issued);
  const conditions = projectFilterConditions(viewer, opts.filter, opts.scope);
  const sortColumn = resolveSortColumn(opts.sort.key, money);
  // 04-18 — 매출(미발행)·수익률(기준 ≤ 0)의 빈 값은 방향과 무관하게 맨 뒤다.
  const nullsLast = opts.sort.key === "revenueKrw" || opts.sort.key === "profitRate";
  const sortOrder = sql`${sortColumn} ${opts.sort.direction === "desc" ? sql`desc` : sql`asc`}${nullsLast ? sql` nulls last` : sql``}`;

  const rows = await db
    .select({
      id: projects.id,
      number: projects.number,
      name: projects.name,
      status: projects.status,
      startDate: projects.startDate,
      endDate: projects.endDate,
      clientName: vendors.name,
      teamName: teams.name,
      pmUserName: users.name,
      quoteAmountKrw: sql<number>`${money.quote}::bigint`.mapWith(Number),
      executionAmountKrw: sql<number>`${money.execution}::bigint`.mapWith(Number),
      revenueKrw: sql<number | null>`${money.revenue}::bigint`.mapWith(Number),
      issuedCount: sql<number>`${money.issuedCount}::int`.mapWith(Number),
      profitBasis: sql<ProfitBasis>`${money.profitBasis}`,
      netProfitKrw: sql<number>`${money.profit}::bigint`.mapWith(Number),
      profitRate: sql<number | null>`${money.rate}`.mapWith(Number),
    })
    .from(projects)
    .leftJoin(vendors, eq(vendors.id, projects.clientId))
    .leftJoin(teams, eq(teams.id, projects.teamId))
    .leftJoin(users, eq(users.id, projects.pmUserId))
    .leftJoin(currentRevisions, eq(currentRevisions.projectId, projects.id))
    .leftJoin(lineSums, eq(lineSums.revisionId, currentRevisions.revisionId))
    .leftJoinLateral(issued, sql`true`)
    .where(and(...conditions))
    .orderBy(
      sql`(${projects.endDate} is null)`,
      sql`date_trunc('month', ${projects.endDate})`,
      sortOrder,
      projects.id,
    )
    .offset(opts.offset)
    .limit(opts.limit);

  return rows.map((row) => ({
    ...row,
    clientName: row.clientName ?? "",
    teamName: row.teamName ?? "",
    pmUserName: row.pmUserName ?? "",
  }));
}

// 13-01(PL-02 · 결정 P11) — /pnl 합계용: 목록과 같은 필터 · 범위 조건(projectFilterConditions)의 전체 id를 listProjectsPage 기본 정렬
// (종료일 월 묶음 → 종료일 오름 → id) 순서로. 금액은 읽지 않는다 — 손익은 호출자가 id 조각마다 따로 센다.
export async function listFilteredProjectIds(viewer: Viewer, opts: { scope: RowScope; filter: ProjectListFilter }): Promise<string[]> {
  if (opts.scope.rows === "none") return [];
  const rows = await db
    .select({ id: projects.id })
    .from(projects)
    .leftJoin(vendors, eq(vendors.id, projects.clientId))
    .where(and(...projectFilterConditions(viewer, opts.filter, opts.scope)))
    .orderBy(sql`(${projects.endDate} is null)`, sql`date_trunc('month', ${projects.endDate})`, sql`${projects.endDate} asc`, projects.id);
  return rows.map((row) => row.id);
}

// 04-05 Task 1 ① · 04-17(D-88 · D-90) — 집계. **쿼리 한 번**으로 귀속 구간마다 건수·매출·견적·실행가·수익금·기준
// 합과 수익률을 돌려준다(화면에 불러온 페이지와 무관 — 이 함수는 페이지 인자를 받지 않는다). `projectFilterConditions`를
// 그대로 재사용해 목록과 같은 행만 더하고, 귀속은 그 위에 구간 식으로만 나눈다.
export async function aggregateProjects(
  viewer: Viewer,
  opts: { scope: RowScope; filter: ProjectListFilter },
): Promise<ProjectAggregateBucket[]> {
  void viewer;
  if (opts.scope.rows === "none") return [];

  const currentRevisions = currentRevisionsSubquery();
  const lineSums = lineSumsSubquery(viewer);
  const issued = issuedSumsLateral();
  const money = rowMoneyExpressions(lineSums, issued);
  const conditions = projectFilterConditions(viewer, opts.filter, opts.scope);

  // 구간 식에 날짜 파라미터가 있어 GROUP BY는 선택 목록의 첫 열(bucket) 번호로 건다 — 같은 식을 다시 쓰면
  // 파라미터 번호가 달라 Postgres가 다른 식으로 본다.
  return db
    .select({
      bucket: sql<string>`${attributionBucket(opts.filter.range)}`,
      count: sql<number>`count(*)::int`.mapWith(Number),
      revenueKrw: sql<number>`coalesce(sum(coalesce(${issued.issuedSum}, 0)), 0)::bigint`.mapWith(Number),
      quoteAmountKrw: sql<number>`coalesce(sum(${money.quote}), 0)::bigint`.mapWith(Number),
      executionAmountKrw: sql<number>`coalesce(sum(${money.execution}), 0)::bigint`.mapWith(Number),
      profitKrw: sql<number>`coalesce(sum(${money.profit}), 0)::bigint`.mapWith(Number),
      basisAmountKrw: sql<number>`coalesce(sum(${money.basis}), 0)::bigint`.mapWith(Number),
      profitRate: sql<number | null>`(case when sum(${money.basis}) > 0 then sum(${money.profit})::float8 / sum(${money.basis}) end)`.mapWith(Number),
    })
    .from(projects)
    .leftJoin(vendors, eq(vendors.id, projects.clientId))
    .leftJoin(currentRevisions, eq(currentRevisions.projectId, projects.id))
    .leftJoin(lineSums, eq(lineSums.revisionId, currentRevisions.revisionId))
    .leftJoinLateral(issued, sql`true`)
    .where(and(...conditions))
    .groupBy(sql`1`);
}

// 07-18 사후 고침 — 상세 정보 면 `손익`용 한 프로젝트의 기준 · 수익금 · 수익률. 목록과 같은 조인 · 같은 행 식(rowMoneyExpressions)이다.
// 목록과 같은 보기 범위 조건을 건다(rowScopeCondition) — 범위 밖이면 null.
export type ProjectProfitRow = { profitBasis: ProfitBasis; basisKrw: number; profitKrw: number; profitRate: number | null };

export async function getProjectProfitRow(viewer: Viewer, scope: RowScope, projectId: string): Promise<ProjectProfitRow | null> {
  if (scope.rows === "none") return null;
  const currentRevisions = currentRevisionsSubquery();
  const lineSums = lineSumsSubquery(viewer);
  const issued = issuedSumsLateral();
  const money = rowMoneyExpressions(lineSums, issued);
  const [row] = await db
    .select({
      profitBasis: sql<ProfitBasis>`${money.profitBasis}`,
      basisKrw: sql<number>`${money.basis}::bigint`.mapWith(Number),
      profitKrw: sql<number>`${money.profit}::bigint`.mapWith(Number),
      profitRate: sql<number | null>`${money.rate}`.mapWith(Number),
    })
    .from(projects)
    .leftJoin(currentRevisions, eq(currentRevisions.projectId, projects.id))
    .leftJoin(lineSums, eq(lineSums.revisionId, currentRevisions.revisionId))
    .leftJoinLateral(issued, sql`true`)
    .where(and(eq(projects.id, projectId), rowScopeCondition(viewer, scope, { projectId: projects.id, teamId: projects.teamId, pmUserId: projects.pmUserId })))
    .limit(1);
  return row ?? null;
}

export async function findProjectById(viewer: Viewer, id: string, tx: DbOrTx = db): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await tx.select().from(projects).where(eq(projects.id, id)).limit(1);
  return row ?? null;
}

// 06.2(D-6204 · D-6206): 범위 안 프로젝트 한 행 — 범위 밖 · none은 null(호출부가 「없음」으로 거부한다). 보관 여부는 호출부가
// 지금처럼 includeArchived로 판정한다. 잠근 트랜잭션 안에서는 그 tx를 넘긴다(04-32).
// options.excludeMembership: 참여 조각을 뺀 보임(06.2-05 검토 반영 I-2 — 참여자 관리 권리의 업무 범위 갈래).
export async function findProjectInScope(
  viewer: Viewer,
  scope: RowScope,
  id: string,
  tx: DbOrTx = db,
  options?: { excludeMembership: true },
): Promise<ProjectRow | null> {
  if (scope.rows === "none") return null;
  const [row] = await tx
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), rowScopeCondition(viewer, scope, { projectId: projects.id, teamId: projects.teamId, pmUserId: projects.pmUserId }, options)))
    .limit(1);
  return row ?? null;
}

// 06.2: 받은 id 중 범위 안인 것만(06.2-04 · 08이 하위 목록을 거를 때). 빈 배열이면 조회 없이 빈 집합.
export async function listProjectIdsInScope(viewer: Viewer, scope: RowScope, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0 || scope.rows === "none") return new Set();
  const rows = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(inArray(projects.id, ids), rowScopeCondition(viewer, scope, { projectId: projects.id, teamId: projects.teamId, pmUserId: projects.pmUserId })));
  return new Set(rows.map((row) => row.id));
}

// 07.2-12(D7298-B · D-7300) — 조정 쌍 상대 고르기 목록: 조정 쓰기 범위 안 · 보관 안 된 다른 프로젝트(번호 · 이름 · 팀 · 상태).
export async function listCounterpartCandidates(
  viewer: Viewer,
  scope: RowScope,
  exceptProjectId: string,
): Promise<{ id: string; number: string; name: string; status: string; teamName: string | null }[]> {
  if (scope.rows === "none") return [];
  return db
    .select({ id: projects.id, number: projects.number, name: projects.name, status: projects.status, teamName: teams.name })
    .from(projects)
    .leftJoin(teams, eq(teams.id, projects.teamId))
    .where(
      and(
        sql`${projects.id} <> ${exceptProjectId}`,
        isNull(projects.archivedAt),
        rowScopeCondition(viewer, scope, { projectId: projects.id, teamId: projects.teamId, pmUserId: projects.pmUserId }),
      ),
    )
    .orderBy(desc(projects.number));
}

// 07.2-12(D7298-B) — 조정 쌍 줄의 상대 표시(번호 · 이름). 이름은 보는 범위 안일 때만 — 범위 밖은 번호만(T-07.2-12-04).
export async function findCounterpartLabels(
  viewer: Viewer,
  scope: RowScope,
  ids: string[],
): Promise<Map<string, { number: string; name: string | null }>> {
  if (ids.length === 0) return new Map();
  const visible =
    scope.rows === "none"
      ? sql<boolean>`false`
      : sql<boolean>`(${rowScopeCondition(viewer, scope, { projectId: projects.id, teamId: projects.teamId, pmUserId: projects.pmUserId })})`;
  const rows = await db
    .select({ id: projects.id, number: projects.number, name: projects.name, visible })
    .from(projects)
    .where(inArray(projects.id, ids));
  return new Map(rows.map((row) => [row.id, { number: row.number, name: row.visible ? row.name : null }] as const));
}

export async function findProjectByNumber(viewer: Viewer, number: string): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await db.select().from(projects).where(eq(projects.number, number)).limit(1);
  return row ?? null;
}

export type ProjectInsertInput = {
  number: string;
  clientId: string;
  teamId: string;
  pmUserId: string;
  name: string;
  status: string;
  startDate?: string | null;
  endDate?: string | null;
  preEstimateCurrency: string;
  preEstimateForeignAmount: string | null;
  preEstimateFxRate: string;
  preEstimateAmountKrw: number;
  source?: string;
  customFields?: Record<string, unknown>;
};

// **번호 부여와 같은 트랜잭션 안에서 불린다** — tx를 받는 유일한 쓰기
// 함수(Task 2 ⑧, 04-RESEARCH.md Anti-Patterns).
export async function insertProject(viewer: Viewer, input: ProjectInsertInput, tx: DbOrTx = db): Promise<ProjectRow> {
  void viewer;
  const [row] = await tx
    .insert(projects)
    .values({
      number: input.number,
      clientId: input.clientId,
      teamId: input.teamId,
      pmUserId: input.pmUserId,
      name: input.name,
      status: input.status,
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
      preEstimateCurrency: input.preEstimateCurrency,
      preEstimateForeignAmount: input.preEstimateForeignAmount,
      preEstimateFxRate: input.preEstimateFxRate,
      preEstimateAmountKrw: input.preEstimateAmountKrw,
      source: input.source ?? (await rowSource(viewer, tx)),
      customFields: input.customFields ?? {},
    })
    .returning();
  if (!row) throw new Error("projects insert가 행을 반환하지 않았습니다.");
  return row;
}

// 04-20(OV-3·A-11): 상태 전환의 배타 잠금 읽기 — 호출자가 연 트랜잭션 안에서만
// 부른다(tx 필수). 행이 없으면 null.
export async function lockProjectForWrite(viewer: Viewer, id: string, tx: DbOrTx): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await tx.select().from(projects).where(eq(projects.id, id)).for("update");
  return row ?? null;
}

// 07.2-17(D-7211 · 260907 `O: server/src/quotes.ts:2036-2049`) — 프로젝트에 붙은 돈 문서 7종을 종류별 스칼라 하위 질의 하나로 센다.
// 지출결의(삭제 안 됨 · 프로젝트 id 또는 그 프로젝트 차수의 줄) · 매출(보관 안 된 매출 줄 + 취소 아닌 발행 요청) · 리저브(보관 안 됨) ·
// 구매 요청(취소 아님) · 카드 사용(보관 안 됨 · 그 프로젝트 줄) · 예산 이력(사람이 고친 manual만 — 플래너 가정) · 정산 결재(행 있음).
// 호출자가 잠근 트랜잭션 안에서 부르면 잠근 뒤 커밋된 값을 센다(READ COMMITTED 문장 단위 스냅숏).
export type ProjectMoneyCounts = {
  expenses: number;
  revenue: number;
  reserves: number;
  purchaseRequests: number;
  cardUsages: number;
  budgetEntries: number;
  settlement: number;
};

export async function countProjectMoneyAttachments(viewer: Viewer, projectId: string, tx: DbOrTx = db): Promise<ProjectMoneyCounts> {
  void viewer;
  const lineIds = sql`(select ${quoteLines.id} from ${quoteLines} inner join ${quoteRevisions} on ${quoteRevisions.id} = ${quoteLines.revisionId} where ${quoteRevisions.projectId} = ${projectId})`;
  const count = (body: SQL) => sql<number>`(select count(*) ${body})`.mapWith(Number);
  const [row] = await tx
    .select({
      expenses: count(sql`from ${expenses} where ${expenses.deletedAt} is null and (${expenses.projectId} = ${projectId} or ${expenses.quoteLineId} in ${lineIds})`),
      revenueEntries: count(sql`from ${revenueEntries} where ${revenueEntries.projectId} = ${projectId} and ${revenueEntries.archivedAt} is null`),
      issueRequests: count(sql`from ${revenueIssueRequests} where ${revenueIssueRequests.projectId} = ${projectId} and ${revenueIssueRequests.status} <> 'cancelled'`),
      reserves: count(sql`from ${reserveEntries} where ${reserveEntries.projectId} = ${projectId} and ${reserveEntries.archivedAt} is null`),
      purchaseRequests: count(
        sql`from ${purchaseRequests} where ${purchaseRequests.status} <> 'cancelled' and (${purchaseRequests.projectId} = ${projectId} or ${purchaseRequests.quoteLineId} in ${lineIds})`,
      ),
      cardUsages: count(sql`from ${corpCardUsages} where ${corpCardUsages.archivedAt} is null and ${corpCardUsages.quoteLineId} in ${lineIds}`),
      budgetEntries: count(sql`from ${projectBudgetEntries} where ${projectBudgetEntries.projectId} = ${projectId} and ${projectBudgetEntries.reason} = 'manual'`),
      settlement: count(sql`from ${settlementApprovals} where ${settlementApprovals.projectId} = ${projectId}`),
    })
    .from(sql`(select 1) as one`);
  if (!row) throw new Error("돈 문서 수 질의가 행을 돌려주지 않았습니다.");
  return {
    expenses: row.expenses,
    revenue: row.revenueEntries + row.issueRequests,
    reserves: row.reserves,
    purchaseRequests: row.purchaseRequests,
    cardUsages: row.cardUsages,
    budgetEntries: row.budgetEntries,
    settlement: row.settlement,
  };
}

// 07.2-17(D-7210 · D-7212) — 프로젝트 보관. 보관 아닐 때만(0행이면 null). 호출자가 잠근 트랜잭션 안에서 부른다.
export async function archiveProjectRow(viewer: Viewer, id: string, input: { at: Date; by: string }, tx: DbOrTx): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await tx
    .update(projects)
    .set({ archivedAt: input.at, archivedBy: input.by, updatedAt: input.at })
    .where(and(eq(projects.id, id), isNull(projects.archivedAt)))
    .returning();
  return row ?? null;
}

// 그 시각 보관일 때만 되살린다(0행이면 null).
export async function restoreProjectRow(viewer: Viewer, id: string, input: { at: Date; now: Date }, tx: DbOrTx): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await tx
    .update(projects)
    .set({ archivedAt: null, archivedBy: null, updatedAt: input.now })
    .where(and(eq(projects.id, id), eq(projects.archivedAt, input.at)))
    .returning();
  return row ?? null;
}

// 07.2-17(D-7213) — 보관함 `프로젝트` 항목 재료(번호 · 이름 · 보관 시각 · 보관한 사람 · id). 범위로 거르지 않는다 — 호출자 domain/archive
// listArchive가 admin.archive view 또는 projects.delete 쓰기 판정 뒤 listProjectIdsInScope(쓰기 rowScope)로 거른다.
export async function listArchivedProjectNames(viewer: Viewer): Promise<{ id: string; number: string; name: string; archivedAt: Date; archivedBy: string | null }[]> {
  void viewer;
  const rows = await db
    .select({ id: projects.id, number: projects.number, name: projects.name, archivedAt: projects.archivedAt, archivedBy: projects.archivedBy })
    .from(projects)
    .where(isNotNull(projects.archivedAt));
  return rows.flatMap((row) => (row.archivedAt ? [{ ...row, archivedAt: row.archivedAt }] : []));
}

// D-7212 — 프로젝트 차수의 살아 있는 줄을 id 순으로 잠근 뒤 같은 시각 · 같은 사람으로 보관한다(잠금 순서 프로젝트 행 → 줄 id 순).
// quote-lines.ts의 보관 함수는 차수 하나 · 시각 없이 now()를 쓰므로 여기에 둔다. 보관한 줄 수를 돌려준다.
export async function archiveLiveLinesOfProject(viewer: Viewer, projectId: string, input: { at: Date; by: string }, tx: DbOrTx): Promise<number> {
  void viewer;
  const live = await tx
    .select({ id: quoteLines.id })
    .from(quoteLines)
    .innerJoin(quoteRevisions, eq(quoteRevisions.id, quoteLines.revisionId))
    .where(and(eq(quoteRevisions.projectId, projectId), isNull(quoteLines.archivedAt)))
    .orderBy(quoteLines.id)
    .for("update", { of: quoteLines });
  if (live.length === 0) return 0;
  await tx
    .update(quoteLines)
    .set({ archivedAt: input.at, archivedBy: input.by })
    .where(inArray(quoteLines.id, live.map((line) => line.id)));
  return live.length;
}

// 프로젝트와 같은 시각에 보관된 줄만 되살린다(앞서 지운 줄은 시각이 달라 그대로). 되살린 줄 수.
export async function restoreLinesArchivedAt(viewer: Viewer, projectId: string, at: Date, tx: DbOrTx): Promise<number> {
  void viewer;
  const restored = await tx
    .update(quoteLines)
    .set({ archivedAt: null, archivedBy: null })
    .where(
      and(
        eq(quoteLines.archivedAt, at),
        inArray(quoteLines.revisionId, tx.select({ id: quoteRevisions.id }).from(quoteRevisions).where(eq(quoteRevisions.projectId, projectId))),
      ),
    )
    .returning({ id: quoteLines.id });
  return restored.length;
}

// 04-20(D-82): 기대 상태일 때만 바꾼다(0행이면 null — 호출자가 동시 변경으로
// 거부한다). 진행으로 가는 전환은 같은 문장에서 빈 종료일을 시작일로 채운다.
export async function updateProjectStatusIfCurrent(
  viewer: Viewer,
  id: string,
  input: { expectedStatus: string; status: string; fillEndDateFromStart: boolean },
  tx: DbOrTx,
): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await tx
    .update(projects)
    .set({
      status: input.status,
      version: sql`${projects.version} + 1`,
      updatedAt: new Date(),
      ...(input.fillEndDateFromStart ? { endDate: sql`coalesce(${projects.endDate}, ${projects.startDate})` } : {}),
    })
    .where(and(eq(projects.id, id), eq(projects.status, input.expectedStatus)))
    .returning();
  return row ?? null;
}

// 04-22(엔지 리뷰 A §1 P1): 기간 갱신 — 화면이 읽은 기간(expected)과 같을 때만 바꾼다(0행이면
// null — 호출자가 동시 수정으로 거부한다). version은 판정에 쓰지 않는다(상태 변경·자동 정산도
// 올리는 값이라 헛충돌이 된다).
export async function updateProjectPeriod(
  viewer: Viewer,
  id: string,
  input: {
    startDate: string | null;
    endDate: string | null;
    expected: { startDate: string | null; endDate: string | null };
  },
  tx: DbOrTx,
): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await tx
    .update(projects)
    .set({ startDate: input.startDate, endDate: input.endDate, updatedAt: new Date() })
    .where(
      and(
        eq(projects.id, id),
        sql`${projects.startDate} IS NOT DISTINCT FROM ${input.expected.startDate}::date`,
        sql`${projects.endDate} IS NOT DISTINCT FROM ${input.expected.endDate}::date`,
      ),
    )
    .returning();
  return row ?? null;
}

// 07.2-17(PU5 · D-7220) — 정보 면 4칸(행사명 · 고객사 · 담당 팀 · 담당 PM) · 07.5-02 추가 칸(customFields, 있을 때만). 화면이 읽은 version(expectedVersion)과 같을 때만
// 바꾸고 version + 1(0행이면 null — 호출자가 동시 수정으로 거부한다). 기간 갱신은 version을 쓰지 않는다(위 주석) — 이 칸들만 쓴다.
export async function updateProjectInfoIfVersion(
  viewer: Viewer,
  id: string,
  input: { patch: { name?: string; clientId?: string; teamId?: string; pmUserId?: string; customFields?: Record<string, unknown> }; expectedVersion: number },
  tx: DbOrTx,
): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await tx
    .update(projects)
    .set({ ...input.patch, version: sql`${projects.version} + 1`, updatedAt: new Date() })
    .where(and(eq(projects.id, id), eq(projects.version, input.expectedVersion)))
    .returning();
  return row ?? null;
}

// 04-44(계약 8) — 총 매출 예상가 네 칸. 동시 수정 기준값은 두지 않는다(나중 저장이 이긴다 — 사용자 2026-09-23).
// 호출자는 잠근 트랜잭션 안에서 부른다.
export async function updateProjectPreEstimate(
  viewer: Viewer,
  id: string,
  input: { currency: string; foreignAmount: string | null; fxRate: string; amountKrw: number },
  tx: DbOrTx,
): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await tx
    .update(projects)
    .set({
      preEstimateCurrency: input.currency,
      preEstimateForeignAmount: input.foreignAmount,
      preEstimateFxRate: input.fxRate,
      preEstimateAmountKrw: input.amountKrw,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, id))
    .returning();
  return row ?? null;
}

export async function updateProjectPoNumber(
  viewer: Viewer,
  id: string,
  poNumber: string | null,
  tx: DbOrTx,
): Promise<ProjectRow | null> {
  void viewer;
  const [row] = await tx.update(projects).set({ poNumber, updatedAt: new Date() }).where(eq(projects.id, id)).returning();
  return row ?? null;
}

export type SettledProjectRow = { id: string; endDate: string; lastChangeAt: Date | null };

export type AutoSettleCandidateRow = Pick<ProjectRow, "id" | "status" | "endDate" | "archivedAt">;

// 04-11(D-76 · OV-5 · Pitfall 7) · 04-53: 자동 정산 후보를 FOR UPDATE SKIP LOCKED로 잠근다 —
// 누가 저장·전환으로 잡은 행은 기다리지 않고 건너뛴다(그 쓰기가 자기 잠금 안에서 같은 규칙으로
// 판정한다). 이 WHERE는 판정이 아니라 후보 좁히기(잠금 범위 · 인덱스)다 — 판정은 gate
// `project.auto-settle`이고, 이 WHERE는 그 규칙보다 넓거나 같아야 한다. 오늘(KST)은 인자로만
// 받는다 — DB의 현재 날짜·서버 시간대를 쓰지 않는다.
export async function lockAutoSettleCandidates(
  viewer: Viewer,
  input: { todayKst: string; projectIds?: string[]; from: string },
  tx: DbOrTx,
): Promise<AutoSettleCandidateRow[]> {
  void viewer;
  return tx
    .select({ id: projects.id, status: projects.status, endDate: projects.endDate, archivedAt: projects.archivedAt })
    .from(projects)
    .where(
      and(
        eq(projects.status, input.from),
        isNotNull(projects.endDate),
        lt(projects.endDate, input.todayKst),
        isNull(projects.archivedAt),
        input.projectIds ? inArray(projects.id, input.projectIds) : undefined,
      ),
    )
    .for("update", { skipLocked: true });
}

// 04-53: gate가 허용한 id만 from → to로 바꾼다(같은 tx에서 lockAutoSettleCandidates가 잠근 행).
// 상태 = from 조건은 잠근 행에 대한 낙관 가드다. 바뀐 행마다 그 프로젝트의 직전 status_change
// 시각(발효일 계산용)을 같은 문장에서 돌려준다.
export async function settleProjectsByIds(
  viewer: Viewer,
  input: { ids: string[]; from: string; to: string },
  tx: DbOrTx,
): Promise<SettledProjectRow[]> {
  void viewer;
  const rows = await tx
    .update(projects)
    .set({ status: input.to, version: sql`${projects.version} + 1`, updatedAt: new Date() })
    .where(and(inArray(projects.id, input.ids), eq(projects.status, input.from)))
    .returning({
      id: projects.id,
      endDate: projects.endDate,
      lastChangeAt: sql<Date | null>`(
        select max(${actionLog.occurredAt}) from ${actionLog}
        where ${actionLog.entity} = 'project'
          and ${actionLog.entityId} = ${projects.id}::text
          and ${actionLog.actionType} = 'status_change'
      )`.mapWith(actionLog.occurredAt),
    });
  // 허용된 id는 종료일이 있는 후보뿐이다(후보 WHERE · gate) — 타입만 좁힌다.
  return rows.flatMap((row) => (row.endDate === null ? [] : [{ id: row.id, endDate: row.endDate, lastChangeAt: row.lastChangeAt }]));
}
