import Link from "next/link";
import { Num } from "@/ui/num/Num";
import { StatusTag } from "@/ui/status-tag/StatusTag";
import { basisLine, changeLine, numberCells, orphanDocsLink, rateBelowThreshold, reasonLines, tierLine, uncomputableCount, type PnlLineInput, type PnlLinks } from "./pnl-lines";
import { PnlNumbersFrame } from "./pnl-numbers-client";
import styles from "./pnl-numbers.module.css";

// 13-03 S1 — 프로젝트 상세(와 13-05 근거 화면) 손익 블록. 서버 컴포넌트 — 서버가 DTO를 주지 않으면(계급 A) 호출부가 블록을 그리지 않는다.
// 줄 1 순서 `견적 · 확정 비용 · 수익금 · 예상 비용`이 식 「매출 기준 − 확정 비용 = 수익금」을 문구 없이 읽히게 한다(결정 U2 · P18).
// 줄 2 굳기(`승인됨` · `실행가 추정` — 확정 비용 + 두 금액 = 예상 비용) · 줄 3 기준 · 고정 · 줄 4 승인 이후 변경(있을 때만).
// thresholdPercent = 설정 「수익률 기준선(%)」, pmName = 줄 없는 문서 이유 줄의 `담당 PM`(금액을 못 볼 때만 쓰인다).
// links(13-06) = 근거 화면 주소 — 서버가 DTO `drillable`(근거 보기 C)일 때만 넘긴다. 없으면 숫자는 링크 없는 글자(클라이언트에서 숨기지 않는다).
export function PnlNumbers({ dto, thresholdPercent, pmName, links }: { dto: PnlLineInput; thresholdPercent: number; pmName: string | null; links?: PnlLinks }) {
  const change = changeLine(dto);
  const rateDanger = rateBelowThreshold(dto.profitRatePct, thresholdPercent);
  // 결정 P19 — 수익금 = 매출 기준 − 확정 비용이라 `확정 비용` · `수익금`은 증빙 확정 거름, `견적` · `예상 비용`은 전체.
  const hrefOf = (key: string): string | null => {
    if (!links) return null;
    return key === "confirmed" || key === "profit" ? links.proven : links.base;
  };
  // 이유 줄은 reasonLines 글자 그대로, 줄 없는 문서 줄 끝에만 ` · 문서 보기`(근거 화면 계산 불가 그룹 앵커).
  const orphanLink = orphanDocsLink(dto, links);
  const reasons = reasonLines(dto, pmName).map((text, index) =>
    orphanLink && dto.uncomputable[index]?.code === "ORPHAN_DOC" ? (
      <>
        {text}
        {" · "}
        <Link href={orphanLink.href} className={styles.numLink}>
          {orphanLink.label}
        </Link>
      </>
    ) : (
      text
    ),
  );
  const cell = (key: string, label: string, valueKrw: number | null) => {
    const href = hrefOf(key);
    return (
      <span key={key} className={styles.item} data-pnl-item>
        <span className={styles.label} data-pnl-label>
          {label}
        </span>{" "}
        <span className={styles.value} data-pnl-value={key}>
          {href ? (
            <Link href={href} className={styles.numLink}>
              <Num value={valueKrw} />
            </Link>
          ) : (
            <Num value={valueKrw} />
          )}
        </span>
      </span>
    );
  };
  const rest = (
    <>
      <p className={styles.aux} data-pnl-line="tiers">
        {tierLine(dto).map((tier, index) => (
          <span key={tier.word}>
            {index > 0 ? " · " : null}
            <span className={styles.item} data-pnl-item>
              <span data-pnl-tier-word>
                <StatusTag status={tier.word} variant="text" />
              </span>{" "}
              <span data-pnl-value={tier.word === "승인됨" ? "approved" : "estimated"}>
                <Num value={tier.amountKrw} />
              </span>
            </span>
          </span>
        ))}
      </p>
      <p className={styles.aux} data-pnl-line="basis">
        {basisLine(dto)}
      </p>
      {change ? (
        <p className={styles.aux} data-pnl-line="change">
          <span className={styles.warn}>{change.word}</span>
          {change.rest ? ` · ${change.rest}` : null}
        </p>
      ) : null}
    </>
  );
  return (
    <div role="group" aria-label="손익" className={styles.block}>
      <PnlNumbersFrame rest={rest} count={uncomputableCount(dto)} reasons={reasons}>
        {numberCells(dto).map((numberCell) =>
          numberCell.key === "profit" ? (
            <span key={numberCell.key}>
              {cell(numberCell.key, numberCell.label, numberCell.valueKrw)}
              {" · "}
              <span className={`${styles.item} ${styles.value} ${rateDanger ? styles.danger : ""}`} data-pnl-item data-pnl-value="rate">
                <Num value={numberCell.ratePct ?? null} unit="percent" />
              </span>
            </span>
          ) : (
            cell(numberCell.key, numberCell.label, numberCell.valueKrw)
          ),
        )}
      </PnlNumbersFrame>
    </div>
  );
}
