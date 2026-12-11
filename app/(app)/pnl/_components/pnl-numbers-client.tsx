"use client";

import { useId, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ListEmpty } from "@/ui/list-empty/ListEmpty";
import tagStyles from "@/ui/status-tag/StatusTag.module.css";
import styles from "./pnl-numbers.module.css";

// 13-03 S1 — 손익 블록의 클라이언트 조각 둘: 계산 불가 토글(모든 폭에서 같은 `hidden` 토글 — 이유를 호버 툴팁에 맡기지 않는다)과
// 블록 자리 오류(`손익 불러오지 못함` + `다시 시도` = 같은 주소 새로 고침, SYSTEM §7-7 ERROR 명사형).

/** 줄 1(숫자 묶음 = 서버가 그린 children) 끝에 `계산 불가 N건` 버튼, 그 아래 나머지 줄(rest)과 이유 줄. 0건이면 버튼 · 이유 줄 없음. */
export function PnlNumbersFrame({ children, rest, count, reasons }: { children: ReactNode; rest: ReactNode; count: number; reasons: ReactNode[] }) {
  const [open, setOpen] = useState(false);
  const reasonsId = useId();
  return (
    <>
      <p className={styles.line} data-pnl-line="numbers">
        {children}
        {count > 0 ? (
          <button type="button" className={styles.reasonButton} aria-expanded={open} aria-controls={reasonsId} onClick={() => setOpen((value) => !value)}>
            <span className={`${tagStyles.base} ${tagStyles.muted} ${tagStyles.tag}`}>{`계산 불가 ${count}건`}</span>
          </button>
        ) : null}
      </p>
      {rest}
      {count > 0 ? (
        <div id={reasonsId} className={styles.aux} data-pnl-line="reasons" hidden={!open}>
          {reasons.map((reason, index) => (
            // 이유 줄은 사유별 한 줄 — 서버가 정한 순서 그대로라 자리 키로 충분하다(13-06: 글자 대신 링크가 섞인 줄이 있다).
            <p key={index} className={styles.reason}>
              {reason}
            </p>
          ))}
        </div>
      ) : null}
    </>
  );
}

export function PnlLoadError() {
  const router = useRouter();
  return (
    <div role="group" aria-label="손익">
      <ListEmpty tone="error" message="손익 불러오지 못함" action={{ label: "다시 시도", onClick: () => router.refresh() }} />
    </div>
  );
}
