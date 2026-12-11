import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/viewer";
import { pnlEvidenceGate } from "@/domain/pnl/evidence";

// 13-05(UI-SPEC S3) — reserves 선례(04-42 · T-04-41)와 같은 모양: loading.tsx가 페이지를 Suspense로 감싸 스트리밍하면 페이지 안의 notFound()는
// 이미 200으로 나간 응답 안에서 찾을 수 없음 화면만 그린다. 근거 문턱(UUID → 근거 보기 → findProject 범위 · 보관)을 스트리밍 앞에서 판정해 404로 둔다.
// 페이지도 스스로 판정한다(WR-07 — 레이아웃은 클라이언트 이동에서 다시 렌더되지 않는다).
export default async function PnlEvidenceLayout({ children, params }: { children: ReactNode; params: Promise<{ projectId: string }> }) {
  const { viewer } = await requireSession();
  const { projectId } = await params;
  if (!(await pnlEvidenceGate(viewer, projectId))) notFound();
  return children;
}
