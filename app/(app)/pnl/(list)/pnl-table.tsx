"use client";

import Link from "next/link";
import { Table } from "@/ui/table/Table";
import type { TableColumn } from "@/ui/table/types";
import { StatusTag } from "@/ui/status-tag/StatusTag";
import tagStyles from "@/ui/status-tag/StatusTag.module.css";
import { Num } from "@/ui/num/Num";
import { PROJECT_STATUS_WORD } from "@/domain/projects/status-word";
import type { ProjectStatus } from "@/domain/projects/status-transitions";
import { TIER_WORD } from "../[projectId]/evidence-columns";
import { rateBelowThreshold } from "../_components/pnl-lines";
import projectStyles from "../../projects/projects.module.css";
import { PNL_COLUMN_LABELS as LABELS, type PnlTableRow } from "./list-cells";
import styles from "./pnl-list.module.css";

// 13-07 · 13-08(UI-SPEC S2) — 행 링크 표 열 열 개. 순서는 S1 줄 1과 같다(결정 P18): 프로젝트명 · 담당 PM · 견적 · 확정 비용 · 수익금 · 수익률 · 예상 비용 · 기준 · 굳기 · 상태.
// 정렬 단추 없음(결정 Q6). 폰은 P1 셋(프로젝트명 · 수익금 · 굳기) + 접힌 줄 `{계산 불가 N건} · 담당 PM · 수익률 · 상태`, 700~1023은 P2 셋이 접힌 줄로(foldBelow).
// 행은 서버가 줄인 PnlTableRow — 그리는 값만 받는다(13-07 독립 검토 NOTE 3). 키 부재(project.value 숨김) 칸은 `—`.

/** `계산 불가 N건` — ≥700은 프로젝트명 칸 2행(secondaryLine), 폰은 접힌 줄 맨 앞(secondaryText). 한 폭에 하나만 보인다. */
function uncomputable(row: PnlTableRow) {
  return row.uncomputableTag ? <span className={`${tagStyles.base} ${tagStyles.muted} ${tagStyles.text}`}>{row.uncomputableTag}</span> : null;
}

/** 2행 쪽 — 폰에서는 숨는다(pnl-list.module.css `.tabletLine`). 공용 표의 폰 2행 숨김은 행 링크가 있는 표에만 걸려 링크 없는 계급(G · G+C)에서 두 번 보였다(13-09 DOM 감사 D1). */
function uncomputableLine(row: PnlTableRow) {
  return row.uncomputableTag ? <span className={`${tagStyles.base} ${tagStyles.muted} ${tagStyles.text} ${styles.tabletLine}`}>{row.uncomputableTag}</span> : null;
}

function nameCell(row: PnlTableRow) {
  if (row.href === null) return <span className={styles.nameCell}>{row.name ?? "—"}</span>;
  return (
    <span className={styles.nameCell}>
      <Link href={row.href} className={styles.link} data-row-link="">
        {row.name ?? "—"}
      </Link>
    </span>
  );
}

const amount = (value: number | null) => value ?? "—";

function columns(thresholdPercent: number): TableColumn<PnlTableRow>[] {
  return [
    { key: "name", header: LABELS.name, priority: "p1", cell: nameCell, secondaryLine: uncomputableLine, secondaryText: uncomputable },
    {
      key: "pmUserName",
      header: LABELS.pmUserName,
      priority: "p2",
      foldBelow: 1024,
      cell: (row) => <span className={projectStyles.nowrap}>{row.pmUserName || "—"}</span>,
    },
    { key: "quoteKrw", header: LABELS.quoteKrw, priority: "p3", collapseBelow: 1024, align: "right", cell: (row) => amount(row.quoteKrw) },
    { key: "confirmedCostKrw", header: LABELS.confirmedCostKrw, priority: "p3", align: "right", cell: (row) => amount(row.confirmedCostKrw) },
    { key: "profitKrw", header: LABELS.profitKrw, priority: "p1", align: "right", cell: (row) => amount(row.profitKrw) },
    {
      key: "profitRatePct",
      header: LABELS.profitRatePct,
      priority: "p2",
      foldBelow: 1024,
      align: "right",
      // DTO 백분율 그대로, 위험색은 13-03 rateBelowThreshold 하나(결정 Q11 · P12) — 그 글자만.
      cell: (row) => {
        const num = <Num value={row.profitRatePct} unit="percent" />;
        return rateBelowThreshold(row.profitRatePct, thresholdPercent) ? <span className={projectStyles.profitRateBelow}>{num}</span> : num;
      },
    },
    { key: "expectedCostKrw", header: LABELS.expectedCostKrw, priority: "p3", align: "right", cell: (row) => amount(row.expectedCostKrw) },
    {
      key: "basisKind",
      header: LABELS.basisKind,
      priority: "p3",
      collapseBelow: 1280,
      cell: (row) => <span className={projectStyles.basisCell}>{row.basisKind === "issued" ? "발행" : "견적"}</span>,
    },
    {
      key: "weakestTier",
      header: LABELS.weakestTier,
      priority: "p1",
      // 결정 R6 · P17 — DTO weakestTier 그대로(화면이 금액으로 다시 정하지 않는다). 비용 행이 없으면 null → `—`.
      cell: (row) => (row.weakestTier ? <StatusTag status={TIER_WORD[row.weakestTier]} variant="text" /> : "—"),
    },
    {
      key: "status",
      header: LABELS.status,
      priority: "p2",
      foldBelow: 1024,
      cell: (row) => (row.status ? <StatusTag status={PROJECT_STATUS_WORD[row.status as ProjectStatus] ?? "수주중"} variant="text" /> : "—"),
    },
  ];
}

export function PnlTable({ rows, thresholdPercent, collapseEarly }: { rows: PnlTableRow[]; thresholdPercent: number; collapseEarly: boolean }) {
  return (
    <Table
      caption="프로젝트별 손익"
      columns={columns(thresholdPercent)}
      rows={rows}
      getRowId={(row) => row.key}
      phoneRowLink
      collapseEarly={collapseEarly}
    />
  );
}
