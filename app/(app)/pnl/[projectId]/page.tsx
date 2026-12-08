import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/viewer";
import { loadPnlEvidence } from "@/domain/pnl/evidence";
import type { PnlTier } from "@/domain/pnl/cost";
import { PROJECT_STATUS_WORD } from "@/domain/projects/status-word";
import type { ProjectStatus } from "@/domain/projects/status-transitions";
import { PnlNumbers } from "@/app/(app)/pnl/_components/pnl-numbers";
// Button.tsx는 클라이언트 모듈이라 서버 컴포넌트가 buttonLinkClassName을 부를 수 없다 — 같은 3차 클래스를 직접 쓴다.
import buttonStyles from "@/ui/button/Button.module.css";
import { DetailScreen } from "@/ui/detail-screen/DetailScreen";
import { Num } from "@/ui/num/Num";
import { StaticTable } from "@/ui/table/StaticTable";
import { StatusTag } from "@/ui/status-tag/StatusTag";

// 13-05(PL-03 · PL-06 · UI-SPEC S3) — 근거 화면. 서버 컴포넌트는 로더 하나만 부른다(null이면 404 — layout이 스트리밍 앞에서 같은 문턱을 판정).
// 읽기 전용: 3차 `프로젝트 열기`만, 서버 액션 없음. 숫자 줄은 S1 묶음 그대로(링크는 13-06).
export const dynamic = "force-dynamic";

const TIER_WORD = { proven: "증빙 확정", approved: "승인됨", estimated: "실행가 추정" } as const satisfies Record<PnlTier, string>;
const KIND_WORD = { expense: "지출결의", card: "카드 사용", line: "—" } as const;

export default async function PnlEvidencePage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ tier?: string; page?: string }> }) {
  const { viewer } = await requireSession();
  const { projectId } = await params;
  const { tier, page } = await searchParams;
  const view = await loadPnlEvidence(viewer, projectId, { tier, page });
  if (!view) notFound();
  const { project } = view;
  const statusWord = PROJECT_STATUS_WORD[project.status as ProjectStatus];
  const period = project.startDate && project.endDate ? `${project.startDate} ~ ${project.endDate}` : null;
  const meta = [project.number, view.pmName ? `담당 PM ${view.pmName}` : null, period].filter(Boolean).join(" · ");

  const rows = view.groups.flatMap((group) =>
    (group.rows ?? []).map((row, index) => ({
      key: `${group.no}-${index}`,
      cells: [
        row.href && row.number ? <Link href={row.href}>{row.number}</Link> : (row.number ?? (row.kind === "line" ? "견적 실행가" : "—")),
        row.kind ? KIND_WORD[row.kind] : "—",
        row.vendorName ?? "—",
        <Num key="amount" value={row.amountKrw ?? null} />,
        row.tier ? <StatusTag status={TIER_WORD[row.tier]} variant="text" /> : "—",
      ],
    })),
  );

  return (
    <DetailScreen
      title={project.name}
      status={statusWord ? <StatusTag status={statusWord} /> : undefined}
      meta={meta}
      actions={{
        secondary: (
          <Link href={`/projects/${project.id}`} className={`${buttonStyles.btn} ${buttonStyles.tertiary}`}>
            프로젝트 열기
          </Link>
        ),
      }}
      numbers={<PnlNumbers dto={view.summary} thresholdPercent={view.thresholdPercent} pmName={view.pmName} />}
    >
      <DetailScreen.Section title="굳기별 근거">
        <StaticTable
          caption="굳기별 근거"
          columns={[
            { key: "doc", header: "줄 · 문서", priority: "p1" },
            { key: "kind", header: "종류", priority: "p2" },
            { key: "vendor", header: "거래처", priority: "p2" },
            { key: "amount", header: "공급가액", priority: "p1", align: "right" },
            { key: "tier", header: "굳기", priority: "p1" },
          ]}
          rows={rows}
        />
      </DetailScreen.Section>
    </DetailScreen>
  );
}
