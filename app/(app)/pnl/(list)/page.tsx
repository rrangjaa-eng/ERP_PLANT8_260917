import { notFound } from "next/navigation";
import { requireSession } from "@/lib/viewer";
import { can } from "@/domain/permissions/can";
import { loadPnlList, type PnlListParams } from "@/domain/pnl/load";
import { listProjectFormReferences } from "@/domain/projects/references";
import { listProjectStatusCatalog } from "@/domain/projects/status";
import { parseListPeriod, resolveListRange, yearOptions } from "@/domain/projects/list-view";
import { kstYear } from "@/lib/kst-date";
import { LIST_PAGE_SIZE } from "@/lib/paging";
import { ListScreen } from "@/ui/list-screen/ListScreen";
import { ListEmpty } from "@/ui/list-empty/ListEmpty";
import { Pagination } from "@/ui/pagination/Pagination";
import { pageRangeText } from "@/ui/pagination/page-window";
import { ProjectsFilterBar, type ProjectFilterOption } from "../../projects/filter-bar";
import { PnlTable } from "./pnl-table";
import { PnlTotals } from "./pnl-totals";
import { toPnlTableRow } from "./list-cells";

// D-18과 같은 결: 캐시·별도 저장 없음.
export const dynamic = "force-dynamic";

// 13-07 · 13-08(PL-03 · UI-SPEC S2) — 프로젝트별 손익 원장. SYSTEM §6-1 목록 화면, 제목 「손익」 · 부제 없음 · 1차 버튼 없음(읽기 전용 — 다음 행동은 행 링크).
// 자동 정산 입구 · 보기 범위 · 보관 행 제외 · 파라미터 정규화 · 합계는 loadPnlList 안. 필터 줄 · 빈 화면 세 갈래 · 페이지는 /projects와 같은 모양.
export default async function PnlListPage({ searchParams }: { searchParams: Promise<PnlListParams> }) {
  const { viewer } = await requireSession();
  const view = await loadPnlList(viewer, await searchParams);
  if (!view) notFound();

  // 필터 선택지는 /projects와 같은 함수 — 둘 다 프로젝트 보기가 없으면 던지므로(행 범위도 그때 0) 그때는 빈 선택지.
  // project.value를 못 보면(cso F-1) 상태 · 팀 칸을 그리지 않으므로 선택지도 읽지 않는다.
  const canViewProjects = await can(viewer, "projects", "view");
  const [statusCatalog, references] = canViewProjects && view.projectFilters
    ? await Promise.all([listProjectStatusCatalog(viewer), listProjectFormReferences(viewer)])
    : [[], null];
  const statusOptions: ProjectFilterOption[] = statusCatalog.map(({ value, label }) => ({ value, label }));

  const currentYear = kstYear(new Date());
  const { status, teamId, year, q, from, to } = view.params;
  const statusLabel = statusOptions.find((option) => option.value === status)?.label;
  const { period } = parseListPeriod(from, to);
  const range = resolveListRange({ year, ...(period ? { period } : {}) });

  // 쪽 링크는 지금 필터를 그대로 싣는다. 필터 폼은 page를 싣지 않아 필터를 바꾸면 1쪽이다(정렬 없음 — 결정 Q6).
  const filterParams = new URLSearchParams();
  if (status) filterParams.set("status", status);
  if (teamId) filterParams.set("teamId", teamId);
  if (year !== currentYear) filterParams.set("year", String(year));
  if (q) filterParams.set("q", q);
  if (from) filterParams.set("from", from);
  if (to) filterParams.set("to", to);
  function pageHref(target: number): string {
    const next = new URLSearchParams(filterParams);
    next.set("page", String(target));
    return `/pnl?${next.toString()}`;
  }

  return (
    <ListScreen
      title="손익"
      filters={
        // select의 defaultValue는 마운트 뒤 바뀌어도 칸에 반영되지 않는다 — URL이 바뀌면 key로 새로 마운트한다(/projects와 같다).
        <ProjectsFilterBar
          key={`${status ?? ""}|${teamId ?? ""}|${year}|${q ?? ""}|${from ?? ""}|${to ?? ""}`}
          basePath="/pnl"
          teams={references?.teams ?? []}
          statusOptions={statusOptions}
          yearOptions={yearOptions(currentYear, year)}
          defaultValues={{ status, teamId, year: String(year), q, from, to }}
          hasFilter={view.hasFilter}
          periodErrors={view.periodErrors}
          projectFields={view.projectFilters}
        />
      }
      summary={
        view.totalCount > 0 ? <PnlTotals statusLabel={statusLabel} range={range} totals={view.totals} /> : undefined
      }
      empty={
        view.emptyKind === "none" ? <ListEmpty message="손익을 볼 프로젝트가 없습니다" action={{ label: "프로젝트 보기", href: "/projects" }} /> : undefined
      }
      pagination={
        view.emptyKind === null ? (
          <Pagination
            label="손익"
            page={view.page}
            pageCount={view.pageCount}
            href={pageHref}
            rangeText={pageRangeText({ page: view.page, pageSize: LIST_PAGE_SIZE, total: view.totalCount, unit: "건" })}
          />
        ) : undefined
      }
    >
      {view.emptyKind === "default-view" ? (
        <ListEmpty message={`${year}년에 걸친 프로젝트가 없습니다`} action={{ label: "전체 연도 보기", href: "/pnl?year=all" }} />
      ) : view.emptyKind === "filtered" ? (
        <ListEmpty message="조건에 맞는 프로젝트가 없습니다" action={{ label: "필터 지우기", href: "/pnl" }} />
      ) : view.emptyKind === null ? (
        <PnlTable
          rows={view.rows.map((row, index) => toPnlTableRow(row, index))}
          thresholdPercent={view.thresholdPercent}
          collapseEarly={view.columnStep === "narrow"}
        />
      ) : null}
    </ListScreen>
  );
}
