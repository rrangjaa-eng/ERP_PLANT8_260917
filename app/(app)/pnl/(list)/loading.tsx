import { ListScreen } from "@/ui/list-screen/ListScreen";
import { TableSkeleton } from "@/ui/table/TableSkeleton";
import projectStyles from "../../projects/projects.module.css";
import { PNL_COLUMN_LABELS } from "./list-cells";
import styles from "./pnl-list.module.css";

// 13-08(UI-SPEC S2 loading) — 제목 + 진짜 열 이름 머리글(열 순서 그대로) + 빈 행 셋, 합계 줄은 라벨만. 애니메이션 없음 · 300ms 지연 표시는 TableSkeleton이 맡는다.
// collapseBelow · foldBelow는 pnl-table 열 선언과 같은 값이다 — 700~1279에서도 로드 뒤 표와 같은 열 집합(13-09 DOM 감사 D2).
const SKELETON_COLUMNS = [
  { key: "name", priority: "p1" },
  { key: "pmUserName", priority: "p2", foldBelow: 1024 },
  { key: "quoteKrw", priority: "p3", collapseBelow: 1024, align: "right" },
  { key: "confirmedCostKrw", priority: "p3", align: "right" },
  { key: "profitKrw", priority: "p1", align: "right" },
  { key: "profitRatePct", priority: "p2", foldBelow: 1024, align: "right" },
  { key: "expectedCostKrw", priority: "p3", align: "right" },
  { key: "basisKind", priority: "p3", collapseBelow: 1280 },
  { key: "weakestTier", priority: "p1" },
  { key: "status", priority: "p2", foldBelow: 1024 },
] as const;

const TOTALS_LABELS = [
  { label: "견적", phone: false },
  { label: "확정 비용", phone: false },
  { label: "수익금", phone: true },
  { label: "수익률", phone: true },
  { label: "예상 비용", phone: false },
];

export default function PnlLoading() {
  return (
    <ListScreen
      title="손익"
      summary={
        <section aria-label="합계" className={projectStyles.totals}>
          <dl className={projectStyles.totalsPairs}>
            {TOTALS_LABELS.map(({ label, phone }) => (
              <div key={label} className={`${projectStyles.totalsPair} ${phone ? "" : styles.phoneHidden}`}>
                <dt>{label}</dt>
                <dd />
              </div>
            ))}
          </dl>
        </section>
      }
    >
      <TableSkeleton columns={SKELETON_COLUMNS.map((column) => ({ ...column, label: PNL_COLUMN_LABELS[column.key] }))} />
    </ListScreen>
  );
}
