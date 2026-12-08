import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/viewer";
import { LIST_PAGE_SIZE } from "@/lib/paging";
import { loadPnlEvidence, PNL_TIERS } from "@/domain/pnl/evidence";
import type { PnlTier } from "@/domain/pnl/cost";
import { PROJECT_STATUS_WORD } from "@/domain/projects/status-word";
import { PROJECT_STATUSES, type ProjectStatus } from "@/domain/projects/status-transitions";
import { PnlNumbers } from "@/app/(app)/pnl/_components/pnl-numbers";
import { pnlLinks } from "@/app/(app)/pnl/_components/pnl-lines";
// Button.tsx는 클라이언트 모듈이라 서버 컴포넌트가 buttonLinkClassName을 부를 수 없다 — 같은 3차 클래스를 직접 쓴다.
import buttonStyles from "@/ui/button/Button.module.css";
import { DetailScreen } from "@/ui/detail-screen/DetailScreen";
import { ListEmpty } from "@/ui/list-empty/ListEmpty";
import { Pagination } from "@/ui/pagination/Pagination";
import { pageRangeText } from "@/ui/pagination/page-window";
import { StatusTag } from "@/ui/status-tag/StatusTag";
import { TIER_WORD } from "./evidence-columns";
import { EvidenceTable } from "./evidence-table";
import styles from "./evidence.module.css";

// 13-05(PL-03 · PL-06 · UI-SPEC S3) — 근거 화면. 서버 컴포넌트는 로더 하나만 부른다(null이면 404 — layout이 스트리밍 앞에서 같은 문턱을 판정).
// 읽기 전용: 3차 `프로젝트 열기`만, 서버 액션 없음. 숫자 줄은 S1 묶음 그대로(근거 보기면 숫자 링크 — 13-06). 선택 링크 줄(`?tier=`) → 표 → 쪽 줄.
export const dynamic = "force-dynamic";

const HIDDEN_IN_TIER = "볼 수 없는 문서 있음";

export default async function PnlEvidencePage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ tier?: string; page?: string }> }) {
  const { viewer } = await requireSession();
  const { projectId } = await params;
  const { tier, page } = await searchParams;
  const view = await loadPnlEvidence(viewer, projectId, { tier, page });
  if (!view) notFound();
  const { project } = view;
  // 주소는 라우트 id로 만든다 — project.value를 못 보는 C 계급(G+C)에게는 ProjectDto에 id · name · status · number 키가 없다.
  const base = `/pnl/${projectId}`;
  const statusWord = PROJECT_STATUS_WORD[project.status as ProjectStatus];
  // 프로젝트 상세(projects/[id])와 같은 문턱 — 투영된 상태가 없으면(project.value를 못 보는 G+C) 상세가 404라 막다른 `프로젝트 열기`를 그리지 않는다.
  const canOpenProject = PROJECT_STATUSES.some((value) => value === project.status);
  const period = project.startDate && project.endDate ? `${project.startDate} ~ ${project.endDate}` : null;
  const meta = [project.number, view.pmName ? `담당 PM ${view.pmName}` : null, period].filter(Boolean).join(" · ");
  const tierHref = (value: PnlTier | null) => (value ? `${base}?tier=${value}` : base);
  const pageHref = (target: number) => `${tierHref(view.tier)}${view.tier ? "&" : "?"}page=${target}`;
  const tierLinks: { value: PnlTier | null; label: string }[] = [
    { value: null, label: "전체" },
    ...PNL_TIERS.map((value) => ({ value, label: `${TIER_WORD[value]} ${view.tierCounts[value]}` })),
  ];
  const empty = view.groups.length === 0 && view.orphanGroup === null;

  return (
    <DetailScreen
      title={project.name ?? "—"}
      status={statusWord ? <StatusTag status={statusWord} /> : undefined}
      meta={meta}
      {...(canOpenProject
        ? {
            actions: {
              secondary: (
                <Link href={`/projects/${projectId}`} className={`${buttonStyles.btn} ${buttonStyles.tertiary}`}>
                  프로젝트 열기
                </Link>
              ),
            },
          }
        : {})}
      // 13-06 — 머리 S1도 상세와 같은 조건(DTO drillable)으로 링크(근거 화면은 C만 열리니 사실상 늘 참).
      numbers={
        <PnlNumbers
          dto={view.summary}
          thresholdPercent={view.thresholdPercent}
          pmName={view.pmName}
          {...(view.summary.drillable ? { links: pnlLinks(projectId) } : {})}
        />
      }
    >
      <DetailScreen.Section title="굳기별 근거">
        <nav aria-label="굳기">
          <ul className={styles.tiers}>
            {tierLinks.map((link) => (
              <li key={link.label}>
                <Link href={tierHref(link.value)} className={styles.tierLink} aria-current={view.tier === link.value ? "page" : undefined}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {/* 13-06 SF-1 — 고른 굳기에 못 보는 문서가 있으면 행 합 ≠ S1 숫자일 수 있다: 잠김 한 줄(건수 · 금액 없음). 숨긴 문서뿐이면 빈 화면 문구가 그 한 줄. */}
        {empty && view.tier !== null ? (
          <ListEmpty message={view.hiddenInTier ? HIDDEN_IN_TIER : "이 굳기의 근거가 없습니다"} action={{ label: "전체 보기", href: base }} />
        ) : (
          <>
            {view.hiddenInTier ? <p className={styles.hiddenNote}>{HIDDEN_IN_TIER}</p> : null}
            <EvidenceTable groups={view.groups} orphanGroup={view.orphanGroup} />
          </>
        )}
        <Pagination
          label="굳기별 근거"
          page={view.page}
          pageCount={view.pageCount}
          href={pageHref}
          rangeText={pageRangeText({ page: view.page, pageSize: LIST_PAGE_SIZE, total: view.rowCount, unit: "행" })}
        />
      </DetailScreen.Section>
    </DetailScreen>
  );
}
