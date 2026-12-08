import { DetailScreen } from "@/ui/detail-screen/DetailScreen";
import { TableSkeleton } from "@/ui/table/TableSkeleton";
import { EVIDENCE_COLUMNS } from "./evidence-columns";

// 13-05 S3 로딩 — 제목 + 진짜 열 이름 머리글 + `--surface-muted` 행 셋(TableSkeleton — 애니메이션 없이 지연 표시). 프로젝트 이름은 아직 모른다.
export default function PnlEvidenceLoading() {
  return (
    <DetailScreen title="손익">
      <DetailScreen.Section title="굳기별 근거">
        <TableSkeleton columns={EVIDENCE_COLUMNS.map(({ key, label, align }) => ({ key, label, align }))} />
      </DetailScreen.Section>
    </DetailScreen>
  );
}
