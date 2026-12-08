"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { PnlEvidenceDocRowDto, PnlEvidenceGroupDto, PnlEvidenceOrphanGroup } from "@/domain/pnl/evidence";
import { Num } from "@/ui/num/Num";
import { StatusTag } from "@/ui/status-tag/StatusTag";
import { Table } from "@/ui/table/Table";
import type { TableColumn } from "@/ui/table/types";
import { EVIDENCE_COLUMNS, TIER_WORD } from "./evidence-columns";
import styles from "./evidence.module.css";

// 13-05 S3 근거 표 — 견적 줄(그룹 머리글) → 문서 행 → 증빙 하위 행(PL-03). 서버가 보낸 키만 그린다: 키가 없는 칸은 글자째 없거나 `—`이고
// 화면은 숨긴 값을 짐작하지 않는다(R2-3). 확인 낱말 · 굳기는 DTO 값 그대로(화면이 고르지 않는다 — R6). 그룹 머리글이 있는 읽기 표라
// ui/table `Table`(groupBy)을 쓴다 — StaticTable에는 그룹 머리글 줄이 없다. 폰(<700)은 하위 행을 숨기고 문서 행 접힌 줄에 `증빙 N건`.

const KIND_WORD = { expense: "지출결의", card: "카드 사용", line: "—" } as const;

type DocRow = Partial<PnlEvidenceDocRowDto>;
type GroupInfo = { key: string; orphan: boolean; group: Partial<PnlEvidenceGroupDto> | null };

type Line =
  | { id: string; info: GroupInfo; type: "doc"; doc: DocRow }
  | { id: string; info: GroupInfo; type: "evidence"; text: string; amountKrw?: number }
  /** sub = 증빙 하위 행 자리(폰에서 숨김) · 아니면 문서 자리(`열람할 수 없는 문서 N건`). */
  | { id: string; info: GroupInfo; type: "note"; text: string; sub: boolean };

function evidenceCount(doc: DocRow): number {
  return (doc.evidence?.length ?? 0) + (doc.evidenceFileCount ?? 0);
}

function docLines(info: GroupInfo, rows: readonly DocRow[], hiddenDocCount: number): Line[] {
  const lines: Line[] = [];
  rows.forEach((doc, rowIndex) => {
    const base = `${info.key}-${rowIndex}`;
    lines.push({ id: base, info, type: "doc", doc });
    (doc.evidence ?? []).forEach((item, itemIndex) => {
      const when = [item.typeLabel, item.issuedOn].filter(Boolean).join(" ");
      lines.push({
        id: `${base}-e${itemIndex}`,
        info,
        type: "evidence",
        text: ["증빙", when, doc.evidenceStatus].filter(Boolean).join(" · "),
        ...(item.supplyKrw !== undefined ? { amountKrw: item.supplyKrw } : {}),
      });
    });
    if (doc.evidenceFileCount) lines.push({ id: `${base}-f`, info, type: "note", text: `증빙 파일 ${doc.evidenceFileCount}건`, sub: true });
    if (doc.hiddenEvidence === 1) lines.push({ id: `${base}-h`, info, type: "note", text: "비공개 증빙 있음", sub: true });
    if (doc.missingEvidence === 1) lines.push({ id: `${base}-m`, info, type: "note", text: "지금 없는 증빙 있음", sub: true });
  });
  if (hiddenDocCount > 0) lines.push({ id: `${info.key}-hidden`, info, type: "note", text: `열람할 수 없는 문서 ${hiddenDocCount}건`, sub: false });
  return lines;
}

function docCell(doc: DocRow): ReactNode {
  if (doc.kind === "line") return "견적 실행가";
  // 문서 번호는 폰 주 행 안에서 한 줄(넘치면 말줄임 — .docNumber, 13-06 감사 D4). 전체 글자는 링크 이름 · 문서 화면.
  if (doc.href && doc.number) {
    return (
      <Link href={doc.href} className={`${styles.docLink} ${styles.docNumber}`}>
        {doc.number}
      </Link>
    );
  }
  return doc.number ? <span className={styles.docNumber}>{doc.number}</span> : "—";
}

function groupHeader(info: GroupInfo): ReactNode {
  if (info.orphan) {
    return (
      <span id="pnl-uncomputable" tabIndex={-1}>
        계산 불가
      </span>
    );
  }
  const group = info.group;
  return (
    <>
      {`${group?.no ?? ""} ${group?.label ?? "—"}`}
      {group?.cancelled ? (
        <>
          {" "}
          <StatusTag status="취소" variant="text" />
        </>
      ) : null}
    </>
  );
}

function groupAside(info: GroupInfo): ReactNode {
  if (info.orphan || !info.group) return null;
  const { costKrw, remainingExecutionKrw } = info.group;
  return (
    <>
      줄 비용 <Num value={costKrw ?? null} />
      {remainingExecutionKrw !== undefined ? (
        <span className={styles.muted}>
          {" · 남은 실행가 "}
          <Num value={remainingExecutionKrw} />
        </span>
      ) : null}
    </>
  );
}

const COLUMN_CELLS: Record<(typeof EVIDENCE_COLUMNS)[number]["key"], (line: Line) => ReactNode> = {
  doc: (line) => {
    if (line.type === "doc") return docCell(line.doc);
    if (line.type === "evidence" || line.sub) return <span className={styles.sub}>{line.text}</span>;
    return <span className={styles.note}>{line.text}</span>;
  },
  kind: (line) => (line.type === "doc" && line.doc.kind ? KIND_WORD[line.doc.kind] : null),
  vendor: (line) => (line.type === "doc" ? (line.doc.kind === "line" ? "—" : (line.doc.vendorName ?? "—")) : null),
  amount: (line) => {
    if (line.type === "doc") return <Num value={line.doc.amountKrw ?? null} />;
    if (line.type === "evidence") return line.amountKrw !== undefined ? <Num value={line.amountKrw} /> : null;
    return line.sub ? null : "—";
  },
  // 계산 불가 그룹 문서는 굳기에 들지 않는다(합계 제외 — UI-SPEC S3 그림 `—`).
  tier: (line) => {
    if (line.type !== "doc") return null;
    if (line.info.orphan) return "—";
    return line.doc.tier ? <StatusTag status={TIER_WORD[line.doc.tier]} variant="text" /> : null;
  },
};

const COLUMNS: TableColumn<Line>[] = EVIDENCE_COLUMNS.map((column) => ({
  key: column.key,
  header: column.label,
  priority: column.priority,
  align: column.align,
  cell: COLUMN_CELLS[column.key],
  ...(column.key === "doc"
    ? {
        // 폰 접힌 줄 맨 앞 — 볼 수 있는 증빙(하위 항목 + 05 파일)만 센다.
        secondaryText: (line: Line) => (line.type === "doc" && evidenceCount(line.doc) > 0 ? `증빙 ${evidenceCount(line.doc)}건` : null),
      }
    : {}),
}));

export function EvidenceTable({ groups, orphanGroup }: { groups: Partial<PnlEvidenceGroupDto>[]; orphanGroup: PnlEvidenceOrphanGroup | null }) {
  const lines = [
    ...groups.flatMap((group, index) => docLines({ key: `g${index}`, orphan: false, group }, group.rows ?? [], group.hiddenDocCount ?? 0)),
    ...(orphanGroup ? docLines({ key: "orphan", orphan: true, group: null }, orphanGroup.rows, orphanGroup.hiddenDocCount) : []),
  ];
  return (
    <div className={styles.table}>
      <Table
        caption="굳기별 근거"
        columns={COLUMNS}
        rows={lines}
        getRowId={(line) => line.id}
        groupBy={(line) => line.info.key}
        groupHeader={(line) => groupHeader(line.info)}
        groupHeaderScope="rowgroup"
        groupAside={(line) => groupAside(line.info)}
      />
    </div>
  );
}
