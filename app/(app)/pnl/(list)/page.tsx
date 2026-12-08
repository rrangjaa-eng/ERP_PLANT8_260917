import { notFound } from "next/navigation";
import { requireSession } from "@/lib/viewer";
import { loadPnlList, type PnlListParams } from "@/domain/pnl/load";
import { ListScreen } from "@/ui/list-screen/ListScreen";
import { PnlTable } from "./pnl-table";

// D-18과 같은 결: 캐시·별도 저장 없음.
export const dynamic = "force-dynamic";

// 13-07(PL-03 · UI-SPEC S2) — 프로젝트별 손익 원장 첫 길. SYSTEM §6-1 목록 화면, 제목 「손익」 · 부제 없음 · 1차 버튼 없음(읽기 전용 — 다음 행동은 행 링크).
// 자동 정산 입구 · 보기 범위 · 보관 행 제외는 loadPnlList 안. 합계 줄 · 필터 · 열 전부 · 다섯 상태 · 폰은 13-08.
export default async function PnlListPage({ searchParams }: { searchParams: Promise<PnlListParams> }) {
  const { viewer } = await requireSession();
  const view = await loadPnlList(viewer, await searchParams);
  if (!view) notFound();
  return (
    <ListScreen title="손익">
      <PnlTable rows={view.rows} />
    </ListScreen>
  );
}
