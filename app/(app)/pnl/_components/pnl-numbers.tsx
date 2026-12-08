import type { PnlSummaryDto } from "@/domain/pnl/access";
import { Num } from "@/ui/num/Num";
import styles from "./pnl-numbers.module.css";

// 13-03 S1 — 프로젝트 상세(와 13-05 근거 화면) 손익 블록. 서버 컴포넌트 — 서버가 DTO를 주지 않으면(계급 A) 호출부가 블록을 그리지 않는다.
// 줄 1 순서 `견적 · 확정 비용 · 수익금 · 예상 비용`이 식 「매출 기준 − 확정 비용 = 수익금」을 문구 없이 읽히게 한다(결정 U2 · P18).
export function PnlNumbers({ dto }: { dto: PnlSummaryDto }) {
  return (
    <div role="group" aria-label="손익" className={styles.block}>
      <p className={styles.line} data-pnl-line="numbers">
        <span className={styles.item}>
          <span className={styles.label} data-pnl-label>
            견적
          </span>{" "}
          <span className={styles.value} data-pnl-value="quote">
            <Num value={dto.quoteKrw} />
          </span>
        </span>
        <span className={styles.item}>
          <span className={styles.label} data-pnl-label>
            확정 비용
          </span>{" "}
          <span className={styles.value} data-pnl-value="confirmed">
            <Num value={dto.confirmedCostKrw} />
          </span>
        </span>
        <span>
          <span className={styles.item}>
            <span className={styles.label} data-pnl-label>
              수익금
            </span>{" "}
            <span className={styles.value} data-pnl-value="profit">
              <Num value={dto.profitKrw} />
            </span>
          </span>
          {" · "}
          <span className={`${styles.item} ${styles.value}`} data-pnl-value="rate">
            <Num value={dto.profitRatePct} unit="percent" />
          </span>
        </span>
        <span className={styles.item}>
          <span className={styles.label} data-pnl-label>
            예상 비용
          </span>{" "}
          <span className={styles.value} data-pnl-value="expected">
            <Num value={dto.expectedCostKrw} />
          </span>
        </span>
      </p>
    </div>
  );
}
