import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/viewer";
import { pnlAccess } from "@/domain/pnl/access";

// 13-07(UI-SPEC S2) — reserves 선례(04-42 · T-04-41)와 같은 모양: 스트리밍이 시작된 뒤의 notFound()는 200이 되므로 손익 보기(pnlAccess.view —
// 13-09 메뉴 노출과 같은 함수) 문턱을 레이아웃에서 먼저 판정해 404로 둔다. 라우트 그룹이라 `/pnl/reserves` · `/pnl/[projectId]`에는 걸리지 않는다.
// 페이지도 스스로 판정한다(loadPnlList가 null — WR-07, 레이아웃은 클라이언트 이동에서 다시 렌더되지 않는다).
export default async function PnlListLayout({ children }: { children: ReactNode }) {
  const { viewer } = await requireSession();
  if (!(await pnlAccess(viewer)).view) notFound();
  return children;
}
