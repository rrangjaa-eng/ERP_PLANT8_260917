"use client";

import Link from "next/link";
import { Table } from "@/ui/table/Table";
import type { TableColumn } from "@/ui/table/types";
import { StatusTag } from "@/ui/status-tag/StatusTag";
import type { PnlListRowDto } from "@/domain/pnl/access";
import { TIER_WORD } from "../[projectId]/evidence-columns";
import styles from "./pnl-list.module.css";

// 13-07(UI-SPEC S2) — 행 링크 표 첫 세 열(프로젝트명 · 수익금 · 굳기). 나머지 열 · 합계 줄 · 폰 접힌 줄은 13-08.
// 행 키는 id, project.value를 못 보는 계정은 id 키가 없으므로 쪽 안 순번(식별이 아니다).
type KeyedRow = { key: string; row: PnlListRowDto };

/** 프로젝트명 칸 링크 — 근거 보기(drillable)면 근거 화면, 아니면 프로젝트 상세. id 키가 없으면(project.value 숨김) 링크 없이 `—`. */
function nameCell(row: PnlListRowDto) {
  if (row.id === undefined) return <span className={styles.nameCell}>—</span>;
  return (
    <span className={styles.nameCell}>
      <Link href={row.drillable ? `/pnl/${row.id}` : `/projects/${row.id}`} className={styles.link} data-row-link="">
        {row.name ?? "—"}
      </Link>
    </span>
  );
}

const COLUMNS: TableColumn<KeyedRow>[] = [
  { key: "name", header: "프로젝트명", priority: "p1", cell: ({ row }) => nameCell(row) },
  { key: "profitKrw", header: "수익금", priority: "p1", align: "right", cell: ({ row }) => row.profitKrw ?? "—" },
  {
    key: "weakestTier",
    header: "굳기",
    priority: "p1",
    // 결정 R6 — DTO weakestTier 그대로(화면이 금액으로 다시 정하지 않는다). 비용 행이 없으면 null → `—`.
    cell: ({ row }) => (row.weakestTier ? <StatusTag status={TIER_WORD[row.weakestTier]} variant="text" /> : "—"),
  },
];

export function PnlTable({ rows }: { rows: PnlListRowDto[] }) {
  const keyed = rows.map((row, index) => ({ key: row.id ?? String(index), row }));
  return <Table caption="프로젝트별 손익" columns={COLUMNS} rows={keyed} getRowId={(item) => item.key} phoneRowLink />;
}
