import type { ReactNode } from "react";
import type { PnlTotalsDto } from "@/domain/pnl/access";
import { totalsTitle, type ListRange } from "@/domain/projects/list-view";
import { Num } from "@/ui/num/Num";
import projectStyles from "../../projects/projects.module.css";
import { basisTotalLabel, excludedText } from "./list-cells";
import styles from "./pnl-list.module.css";

// 13-08(UI-SPEC S2 합계 줄) — 표 위 한 줄: 제목 `합계 (… · N건)`(/projects totalsTitle 그대로) + 금액 쌍 + 오른쪽 제외 글자. 모양은 /projects 합계 줄(projects.module.css).
// 라벨 순서는 열 순서(결정 P18) — 견적 · (매출 기준) · 확정 비용 · 수익금 · 수익률 · 예상 비용. 숫자는 DTO 그대로(결정 U2), 폰은 수익금 · 수익률만.
export function PnlTotals({ statusLabel, range, totals }: { statusLabel?: string; range: ListRange | null; totals: PnlTotalsDto }) {
  const basisLabel = basisTotalLabel(totals);
  const pairs: { label: string; value: ReactNode; phone: boolean }[] = [
    { label: "견적", value: <Num value={totals.quoteKrw} />, phone: false },
    // 발행 기준이 섞였을 때만(Σ매출 기준 ≠ Σ견적) — 같으면 같은 숫자를 두 번 쓰지 않는다.
    ...(basisLabel ? [{ label: "매출 기준", value: <Num value={totals.basisKrw} />, phone: false }] : []),
    { label: "확정 비용", value: <Num value={totals.confirmedCostKrw} />, phone: false },
    { label: "수익금", value: <Num value={totals.profitKrw} />, phone: true },
    { label: "수익률", value: <Num value={totals.profitRatePct} unit="percent" />, phone: true },
    { label: "예상 비용", value: <Num value={totals.expectedCostKrw} />, phone: false },
  ];
  const exclusion = excludedText(totals);

  return (
    <section aria-label="합계" className={projectStyles.totals}>
      <p className={projectStyles.totalsTitle}>{totalsTitle({ statusLabel, range, count: totals.count })}</p>
      <dl className={projectStyles.totalsPairs}>
        {pairs.map((pair) => (
          <div key={pair.label} className={`${projectStyles.totalsPair} ${pair.phone ? "" : styles.phoneHidden}`}>
            <dt>{pair.label}</dt>
            <dd>{pair.value}</dd>
          </div>
        ))}
      </dl>
      {exclusion ? <p className={projectStyles.totalsExclusion}>{exclusion}</p> : null}
    </section>
  );
}
