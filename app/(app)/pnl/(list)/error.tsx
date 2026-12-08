"use client";

import { useEffect } from "react";
import { DetailScreen } from "@/ui/detail-screen/DetailScreen";
import { ListEmpty } from "@/ui/list-empty/ListEmpty";

// 13-08(UI-SPEC Copywriting Error state) — 전역 오류 화면 대신 이 목록 전용 문구 + 2차 `다시 시도`(/projects error.tsx와 같은 틀, §7-7 ERROR 명사형).
export default function PnlError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <DetailScreen title="손익">
      <ListEmpty message="손익 불러오지 못함" action={{ label: "다시 시도", onClick: retry }} tone="error" />
    </DetailScreen>
  );
}
