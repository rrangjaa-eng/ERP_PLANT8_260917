"use client";

import { useEffect } from "react";
import { DetailScreen } from "@/ui/detail-screen/DetailScreen";
import { ListEmpty } from "@/ui/list-empty/ListEmpty";

// 13-05 S3 오류 — UI-SPEC Copywriting `손익 불러오지 못함` + 2차 `다시 시도`(명사형 · 사과 없음). 모양은 projects/error.tsx 선례.
export default function PnlEvidenceError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <DetailScreen title="손익">
      <ListEmpty message="손익 불러오지 못함" action={{ label: "다시 시도", onClick: retry }} tone="error" />
    </DetailScreen>
  );
}
