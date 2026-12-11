import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/viewer";
import { log } from "@/lib/log";
import { can } from "@/domain/permissions/can";
import { visible } from "@/domain/permissions/visible";
import { findProject, listProjectFieldDefinitions } from "@/domain/projects";
import { loadProjectPnl } from "@/domain/pnl/load";
import { listProjectFormReferences, scopeCreateFormReferences } from "@/domain/projects/references";
import { getCurrentQuoteRevision, listQuoteLineFieldDefinitions, listQuoteLines } from "@/domain/quotes/lines";
import { customFieldListColumns } from "@/domain/custom-fields/access-rules";
import { lineCardSideFacts } from "@/domain/corp-card-usages/link-targets";
import { listRevisionSummaries } from "@/domain/quotes/revisions";
import { listRevenue } from "@/domain/revenue";
import { listProjectIssueRequests } from "@/domain/issue-requests";
import { recentFxRate } from "@/domain/money/currency";
import { getSettingValue } from "@/domain/settings/registry";
import { PROJECT_PROFIT_RATE_THRESHOLD, QUOTE_LINE_MAX_PER_REVISION } from "@/domain/settings/keys";
import {
  lineCellEditability,
  quoteLockReason,
  quoteTableEmptyState,
  structuralEditability,
} from "@/domain/quotes/edit-scope";
import {
  actorCoversProjectTeam,
  isEndDatePassed,
  lastStatusChangeOn,
  listProjectStatusCatalog,
  statusDestinations,
} from "@/domain/projects/status";
import { projectResponsibles } from "@/domain/projects/responsibles";
import { projectMemberRights } from "@/domain/projects/members";
import { periodEditRights } from "@/domain/projects/period";
import { PROJECT_STATUSES } from "@/domain/projects/status-transitions";
import { addDays, kstToday } from "@/lib/kst-date";
import { canCreateProject } from "../create-entry";
import type { DetailScreenProps } from "@/ui/detail-screen/DetailScreen";
import { QuoteLedger } from "./quote-table";
import { RevisionSection } from "./revision-section";
import { CardUsageSection } from "./card-usage-section";
import { MemberAddHeaderButton, MembersSection, ProjectMembersProvider } from "./members-section";
import type { StatusChangeProps } from "./status-change";
import type { CustomerApprovalProps, NewRevisionProps } from "./revision-dialogs";
import { getPerson } from "@/domain/people";
import { listProjectDocuments, projectHasPurchaseOrder } from "@/domain/projects/documents";
import { listInvoiceFiles } from "@/domain/revenue/invoice-file";
import { listLineDoors } from "@/domain/expenses";
import "@/app/(app)/document-kinds";
import { getSettlementHeader } from "@/domain/settlements";
import { getReopenTarget } from "@/domain/settlements/reopen";
import { REJECT_REASON_MAX } from "@/domain/approvals";
import { getPreSettleCheck, type PreSettleCheckDto } from "@/domain/pre-settle-check";
import { PreSettleCheckSection } from "./pre-settle-check";
import { deleteRights } from "@/domain/projects/archive";
import { loadInfoEditView } from "@/domain/projects/info";
import { countMoneyAttachments, moneyBlockedReason } from "@/domain/projects/money-attachment";
import { DocumentsSection } from "./documents-section";
import { PnlNumbers } from "@/app/(app)/pnl/_components/pnl-numbers";
import { pnlLinks } from "@/app/(app)/pnl/_components/pnl-lines";
import { PnlLoadError } from "@/app/(app)/pnl/_components/pnl-numbers-client";
import { pnlAccess, type PnlSummaryDto } from "@/domain/pnl/access";

// SYSTEM.md §6-2 상세 화면 — 이 리포의 첫 목록/상세 분리 화면. 손익 블록(S1)은
// 13-03이 loadProjectPnl로 받는다(아래). 매출 섹션은 04-02가 더한다. WR-07: 인증 검사를
// 이 페이지가 직접 한다. `DetailScreen` 틀(제목 · 메타 · 행동)은 QuoteLedger가 그린다 —
// 머리 행동(「일괄 저장」 · 「상태 바꾸기」)이 저장 전 편집 상태에 달려 있어서다.
export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!(await can(session.viewer, "projects", "view"))) notFound();

  const { id } = await params;
  const project = await findProject(session.viewer, id);
  if (!project) notFound();

  const todayKst = kstToday(new Date());
  const [canWrite, canAdjust, canWriteEntries, canEditPeriod, actorCoversTeam, revision, memberRights] = await Promise.all([
    can(session.viewer, "projects", "write"),
    // 04-23(D-83) — 조정 줄 권한은 서버가 계산해 넘긴다(화면이 계급을 추론하지 않는다).
    can(session.viewer, "projects.adjustment", "write"),
    can(session.viewer, "projects.revenue", "write"),
    can(session.viewer, "projects.period", "write"),
    actorCoversProjectTeam(session.viewer, project, { todayKst }),
    getCurrentQuoteRevision(session.viewer, project.id),
    // 06.2-12(D-6210 · D-6212 · D-6213) — 참여자 권리는 서버가 판정해 불린만 내린다(화면은 계산하지 않는다).
    projectMemberRights(session.viewer, project.id),
  ]);

  // D-53: 프로젝트를 등록하면 상세 견적 1차가 항상 함께 생긴다 — 없으면
  // 데이터 결함이라 목록/등록 경로 밖에서 도달할 수 없는 상태로 다룬다.
  if (!revision) notFound();

  const status = PROJECT_STATUSES.find((value) => value === project.status);
  if (!status) notFound();

  // (가) 셀 편집 가능성은 서버가 판정해 보낸다 — 화면은 project.status 문자열을 다시 해석하지 않는다.
  // 04-30(D-78) — 기존 줄은 DTO의 칸별 cellEditability, 저장 전 새 줄은 같은 함수의 isNewLine 판정,
  // 줄 구조(추가·보관·이동·복제)는 structuralEditability 결과만 넘긴다.
  // 금액을 볼 수 없으면 표를 편집하지 않는다 — 서버도 저장을 거부한다(saveQuoteLines).
  const canSeeAmount = await visible(session.viewer, "quote.amount");
  const canEditLines = canWrite && canSeeAmount;
  const structural = structuralEditability({ status: project.status, canWrite: canEditLines });
  // 04-24(ENG-D7) — 승인 차수의 새 줄은 수량·단가가 잠긴 채 생긴다(기존 줄은 DTO의 칸 단계 — 04-40).
  const approvedSeq = revision.approved ? revision.seq : null;
  const newLineCells = lineCellEditability({ status: project.status, canWrite: canEditLines, hasLinkedDocuments: false, isNewLine: true, approvedSeq });
  // 04-23(D-48) — 견적 외 비용 새 줄은 견적 줄 구조(structural.insert)로 만들고 수량·단가가 늘 잠긴다.
  const outOfQuoteLineCells = lineCellEditability({
    status: project.status,
    canWrite: canEditLines,
    hasLinkedDocuments: false,
    isNewLine: true,
    lineKind: "out_of_quote",
  });
  // 07.2-06(D-7222) — 수수료 새 줄은 견적 줄 구조로 만들고 수량 · 일수 · 거래처 · 실행가가 늘 잠긴다(승인 차수면 단가도).
  const commissionLineCells = lineCellEditability({
    status: project.status,
    canWrite: canEditLines,
    hasLinkedDocuments: false,
    isNewLine: true,
    lineKind: "commission",
    approvedSeq,
  });
  const canAdjustLines = canAdjust && canSeeAmount;
  const adjustmentStructural = structuralEditability({ status: project.status, canWrite: canEditLines, lineKind: "adjustment", canAdjust: canAdjustLines });
  const adjustmentLineCells = lineCellEditability({
    status: project.status,
    canWrite: canEditLines,
    hasLinkedDocuments: false,
    isNewLine: true,
    lineKind: "adjustment",
    canAdjust: canAdjustLines,
  });

  // 04-22(S13 · 사용자 D14·D11·D20 · 사용자 결정 2026-09-25 「기간만 수정」) — 기간 권리. 팀장 이상은
  // projects.period 쓰기 + 자기 팀, 담당 PM은 projects 쓰기가 있을 때만.
  const periodRights = periodEditRights({
    status,
    isAssignedPm: project.pmUserId === session.viewer.id,
    canWrite,
    canEditPeriod,
    actorCoversTeam,
  });
  // 04-44(DR-37) — 총 매출 예상가는 기간과 같은 권리 + 금액 노출(볼 수 없는 값은 고칠 수 없다).
  const canEditPreEstimate = periodRights !== "none" && canSeeAmount;
  const [lines, references, revenue, issueRequestDtos, usdDefaultFxRate, destinations, catalog, statusSince, lineCap, revisionSummaries] = await Promise.all([
    // 06-07 N-3 — 줄 사슬의 카드 사용 · `신청됨` 구매 요청 사실(보관 대신 취소 · 실행가 초과 표시). lines.ts는 link-targets를 import하지 않는다(순환).
    // 리뷰 P3-5 — 사실 읽기가 실패해도 상세는 선다(표는 사실 없이 — 카드 섹션 S15의 실패 가두기와 같은 결).
    lineCardSideFacts(session.viewer, { revisionId: revision.id })
      .catch((error: unknown) => {
        log.error("project.card_side_facts_failed", { projectId: project.id, message: error instanceof Error ? error.message : String(error) });
        return undefined;
      })
      .then((cardSideFacts) =>
        listQuoteLines(session.viewer, revision.id, { status: project.status, canWrite: canEditLines, canAdjust: canAdjustLines, cardSideFacts }),
      ),
    // 04-23(CEO 리뷰 B-23) — 조정 권한만 있어도 조정 줄의 거래처 칸을 고른다.
    // 2026-09-28 — 보기만 하는 계급도 소분류·거래처를 이름으로 읽는다(목록은 "projects" view로만 게이트하는 id·name 축소 투영).
    listProjectFormReferences(session.viewer),
    listRevenue(session.viewer, project.id),
    // 06-18(S16) — 매출 섹션 「발행 요청」 표. 요청 금액 · 부가세 · 합계 · 발행액 키는 서버가 가려 보낸다(A-605).
    listProjectIssueRequests(session.viewer, project.id),
    recentFxRate("USD"),
    statusDestinations(session.viewer, project),
    listProjectStatusCatalog(session.viewer),
    lastStatusChangeOn(session.viewer, project),
    // 04-26(D-86) — 화면의 상한 판정과 문구의 숫자는 서버 게이트가 읽는 같은 설정 값이다.
    getSettingValue(QUOTE_LINE_MAX_PER_REVISION),
    // 04-24(S5 · D-53) — 차수 요약(최신 순번부터). 현재 차수 행의 줄 수가 새 차수 다이얼로그의 {k}다.
    listRevisionSummaries(session.viewer, project.id),
  ]);
  const currentSummary = revisionSummaries.find((row) => row.revisionId === revision.id);
  // 07-22(W3 · W7 · SC-20) — 서류 섹션 목록 · 쓰기 권리, 발행 줄 계산서 링크 재료(둘 다 서버가 권리대로 거른다).
  const [documents, invoiceFiles] = await Promise.all([listProjectDocuments(session.viewer, project.id), listInvoiceFiles(session.viewer, project.id)]);
  // 13-03(S1 · PL-02) — 손익 블록은 13-01의 한 식(loadProjectPnl)에서 받는다. 손익 보기 · 행 범위 · 보관 문턱은 로더가 판정하고
  // null이면 블록이 없다(계급 A — 클라이언트에서 숨기지 않는다, T-13-13). 자동 정산은 위 findProject가 이미 돌렸다.
  // 읽기가 던지면 블록 자리에만 `손익 불러오지 못함`(손익 보기 권한자에게만) — 상세 나머지는 그대로 선다.
  let pnl: PnlSummaryDto | null | "error";
  try {
    pnl = await loadProjectPnl(session.viewer, project.id);
  } catch (error: unknown) {
    log.error("project.pnl_failed", { projectId: project.id, message: error instanceof Error ? error.message : String(error) });
    // 원 실패가 권한 읽기였으면 여기서 다시 던질 수 있다 — 그때는 블록 없이(null) 상세 나머지를 세운다(/review R4).
    pnl = (await pnlAccess(session.viewer).catch(() => ({ view: false }))).view ? "error" : null;
  }
  const pnlThresholdPercent = pnl && pnl !== "error" ? await getSettingValue(PROJECT_PROFIT_RATE_THRESHOLD) : 0;
  // /qa ISSUE-002 · /design-review — 「프로젝트 복사」는 목록 등록 진입점과 같은 규칙(업무 범위로 좁힌 팀 · 담당 PM).
  const scopedCreateReferences =
    canWrite && project.archivedAt === null ? await scopeCreateFormReferences(session.viewer, references, { todayKst }) : null;
  const canCopyProject =
    project.archivedAt === null &&
    canCreateProject({
      canWrite,
      teamCount: scopedCreateReferences?.teams.length ?? 0,
      pmUserCount: scopedCreateReferences?.pmUsers.length ?? 0,
      clientCount: references.clients.length,
    });

  // 04-24(D-53 · CEO-D10 · B-02) — 「복사해 새 차수」 렌더 조건은 새 차수 게이트의 입력과 같은 canCreateRevision 하나다.
  const newRevision: NewRevisionProps | null = structuralEditability({ status: project.status, canWrite }).newRevision
    ? {
        projectId: project.id,
        revisionId: revision.id,
        seq: revision.seq,
        lineCount: currentSummary?.lineCount ?? 0,
        adjustmentCount: lines.filter((line) => line.lineKind === "adjustment").length,
      }
    : null;

  // 04-24(D-56 · CEO-D19 · 리뷰 B-30 · ENG-D9) — 고객 승인 줄. 버튼은 담당 PM + projects 쓰기 + 완료 아님 + 현재 차수
  // 요약 행에 합계 키가 있을 때(견적 금액을 볼 때)만. 승인일 글자는 서버가 만든 KST 날짜 문자열 그대로(B-25).
  const approvedBy = currentSummary?.approvedBy ?? null;
  const approverName = approvedBy ? ((await getPerson(session.viewer, approvedBy))?.person.name ?? null) : null;
  const seenTotalKrw = currentSummary?.totalKrw;
  const contentToken = currentSummary?.contentToken;
  const canToggleApproval = project.pmUserId === session.viewer.id && canWrite && status !== "completed";
  const customerApproval: CustomerApprovalProps = {
    revisionId: revision.id,
    seq: revision.seq,
    approvedOn: currentSummary?.approvedOn ?? null,
    approverName,
    basis: currentSummary?.approvalBasis ?? null,
    memo: currentSummary?.approvalMemo ?? null,
    // 07-18(W6) — 근거가 발주서인데 발주서 서류가 없으면 면이 경고 글자를 보인다(저장은 막지 않는다).
    purchaseOrderMissing:
      currentSummary?.approvedOn != null &&
      currentSummary.approvalBasis === "purchase_order" &&
      !(await projectHasPurchaseOrder(session.viewer, project.id)),
    control:
      !canToggleApproval || seenTotalKrw === undefined || contentToken === undefined
      ? null
      : !revision.approved
        ? { kind: "approve", totalKrw: seenTotalKrw, contentToken, todayKst }
        : lines.some((line) => line.hasLinkedDocuments)
          ? null
          : { kind: "cancel" },
  };

  // A-12: 1차 「일괄 저장」은 이 화면에서 쓸 수 있는 칸이 하나라도 있을 때만 — 판정은 서버가 칸마다 한다.
  // 04-30 — 표 항은 「편집 가능 셀이 하나라도 있거나 줄을 추가할 수 있음」(셀 단계·구조에서 온다).
  // canEditPreEstimate는 periodRights 항에 이미 포함되지만 칸 목록을 드러내려고 둔다(명시용).
  const hasEditableCell = lines.some((line) => Object.values(line.cellEditability).includes("edit"));
  // 06-18 — 발행 요청 표도 같은 1차 「일괄 저장」으로 저장한다(수주중 · 진행 · 정산의 프로젝트 쓰기 권한자).
  const canRequestIssue = canWrite && (status === "bidding" || status === "in_progress" || status === "settling");
  // 07.2-17(S1 · S3) — 삭제 입구와 기본 정보 4칸 권리. 돈 문서 수는 둘 중 하나라도 권리가 있을 때 한 번만 센다(삭제 막힘 · 고객사 · 팀 잠김).
  const [canDelete, infoView, customFieldDefs, quoteLineFieldDefs] = await Promise.all([
    project.archivedAt === null ? deleteRights(session.viewer, project.id) : Promise.resolve(false),
    loadInfoEditView(session.viewer, project, { todayKst }),
    // 07.5-02(S3) — 정보 면 추가 칸(이 사람의 입력 칸). 값은 findProject가 칸별로 거른 customFields.
    listProjectFieldDefinitions(session.viewer),
    // 07.5-03(S4) — 견적 줄 추가 칸(이 사람의 입력 칸). 열은 앞 3개(D-7525 — 줄 저장 판정과 같은 함수).
    listQuoteLineFieldDefinitions(session.viewer),
  ]);
  const moneyTotal = canDelete || infoView.rights === "edit" ? (await countMoneyAttachments(session.viewer, project.id)).total : 0;
  const nameOf = (rows: { id: string; name: string }[], id: string) => rows.find((row) => row.id === id)?.name ?? null;
  const canSave =
    infoView.rights === "edit" ||
    hasEditableCell ||
    structural.insert ||
    adjustmentStructural.insert ||
    periodRights !== "none" ||
    canEditPreEstimate ||
    canWriteEntries ||
    canRequestIssue;

  // 04-21(S3·S7) — 갈 곳이 없으면 「상태 바꾸기」를 렌더하지 않는다(비활성 버튼이 아니다).
  // 화면은 상태 문자열로 권한을 추론하지 않고 서버의 갈 곳 목록만 본다.
  const catalogEntry = (value: string) => catalog.find((entry) => entry.value === value);
  const statusLabel = catalogEntry(status)?.label ?? status;
  const savedEndDate = project.endDate ?? project.startDate;
  // 07.2-19(S2): 완료 프로젝트의 갈 곳(정산 — projects.reopen 보유자만)은 승인된 정산 결재 version이 있어야 그린다(없으면 트리거 0).
  const reopenTarget = status === "completed" && destinations.length > 0 ? await getReopenTarget(session.viewer, { projectId: project.id }) : null;
  const statusChange: StatusChangeProps | null =
    destinations.length === 0 || (status === "completed" && reopenTarget === null)
      ? null
      : {
          projectId: project.id,
          projectNumber: project.number,
          projectLabel: `${project.number} ${project.name}`,
          from: status,
          destinations: destinations.map((destination) => ({
            value: destination.to,
            label: catalogEntry(destination.to)?.label ?? destination.to,
            description: catalogEntry(destination.to)?.description ?? null,
            blockedReason: destination.blockedReason,
          })),
          startDate: project.startDate,
          endDate: project.endDate,
          settleOn: project.endDate ? addDays(project.endDate, 1) : null,
          endDateBeforeToday: savedEndDate !== null && savedEndDate < kstToday(new Date()),
          currentRevisionSeq: revision.seq,
          currentRevisionApproved: revision.approved,
          periodRights,
          reopen: reopenTarget ? { instanceVersion: reopenTarget.instanceVersion, reasonMax: REJECT_REASON_MAX } : null,
        };

  // 04-11(D-81): 종료일이 지난 수주중 — 상태를 바꿀 수 있으면 글자만, 없으면 담당 팀장 이름을 붙인다.
  // 이름은 쓰일 때만 조회한다(엔지 리뷰 A §1 P2) — 04-30: 표가 비었을 때(EMPTY `· 담당 PM {이름}`)도.
  const endDatePassed = isEndDatePassed({ status, endDate: project.endDate, todayKst: kstToday(new Date()) });
  const needsLeadName = endDatePassed && statusChange === null;
  const responsibles =
    needsLeadName || lines.length === 0 || (issueRequestDtos.length === 0 && !canWrite) ? await projectResponsibles(session.viewer, project) : null;
  const teamLeadName = needsLeadName ? (responsibles?.teamLeadName ?? null) : null;
  const endDateNote = !endDatePassed ? null : teamLeadName ? `종료일 지남 · 팀장 ${teamLeadName}` : "종료일 지남";

  // DetailScreen 머리 — 제목은 프로젝트 이름, 메타는 지금 부제 문구(`{번호} · 상세 견적 {n}차`)를 ` · `로 이은 것(글자 불변).
  // 05-05 — 견적 줄 행 행동 열(문 판정 · 열 여부 모두 서버).
  const lineDoors = await listLineDoors(session.viewer, { projectId: project.id });
  // 05-11(S10 (가)) — 정산 결재 머리 줄 재료(문서 상태 낱말 · 올리기 권리 — 보임 · 담당 PM 판정은 서버).
  const settlementHeader = await getSettlementHeader(session.viewer, { projectId: project.id });
  // 06-19(S18 · UA-610) — 정산일 때만 완료 전 점검(섹션과 기안 버튼이 같은 DTO). 실패면 섹션 없이 버튼만 `점검 결과 없음 · 다시 시도`로 막는다.
  let preSettle: { status: "ready"; dto: PreSettleCheckDto } | { status: "error" } | null = null;
  if (status === "settling") {
    try {
      preSettle = { status: "ready", dto: await getPreSettleCheck(session.viewer, project.id) };
    } catch (error: unknown) {
      log.error("project.pre_settle_check_failed", { projectId: project.id, message: error instanceof Error ? error.message : String(error) });
      preSettle = { status: "error" };
    }
  }
  // 미매칭 줄의 다음 한 수는 프로젝트 쓰기 권한자에게만 — 그 밖의 사람에게는 `담당 PM {이름}`(UI-SPEC 「표시 — 점검 행」).
  const preSettleOwnerName =
    preSettle?.status === "ready" && !canWrite && preSettle.dto.unmatchedLines.count > 0 ? ((responsibles ?? (await projectResponsibles(session.viewer, project)))?.pmName ?? "") : null;
  // 13-03 — 줄 없는 문서 이유 줄이 금액 없이 나갈 때만 `담당 PM {이름}`이 쓰인다(이름은 그때만 조회).
  const pnlNeedsPmName = pnl !== null && pnl !== "error" && pnl.orphanAmountKrw === undefined && pnl.uncomputable.some((entry) => entry.code === "ORPHAN_DOC");
  const pnlPmName = pnlNeedsPmName ? ((responsibles ?? (await projectResponsibles(session.viewer, project)))?.pmName ?? null) : null;
  const preSettleBlock = preSettle === null ? null : preSettle.status === "ready" ? preSettle.dto.blockReason : "점검 결과 없음 · 다시 시도";
  const frame = { title: project.name, meta: [project.number, `상세 견적 ${revision.seq}차`].join(" · ") } satisfies Pick<DetailScreenProps, "title" | "meta">;

  return (
    <ProjectMembersProvider projectId={project.id} projectName={project.name} canEdit={memberRights.canEdit}>
    <QuoteLedger
      viewerId={session.viewer.id}
      projectId={project.id}
      status={status}
      period={{ startDate: project.startDate, endDate: project.endDate, rights: periodRights, todayKst }}
      preEstimate={{ value: project.preEstimate ?? null, canEdit: canEditPreEstimate }}
      poNumber={project.poNumber}
      pnlNumbers={
        pnl === "error" ? (
          <PnlLoadError />
        ) : pnl ? (
          // 13-06(PL-06) — 근거 보기(DTO drillable)일 때만 서버가 근거 화면 주소를 넘긴다. 주소는 라우트 id(13-05 SF-1 — project.value를 못 보면 DTO에 id 키가 없다).
          <PnlNumbers dto={pnl} thresholdPercent={pnlThresholdPercent} pmName={pnlPmName} {...(pnl.drillable ? { links: pnlLinks(id) } : {})} />
        ) : null
      }
      canSave={canSave}
      frame={frame}
      statusSinceText={`${statusLabel} ${statusSince}`}
      statusChange={statusChange}
      settlement={settlementHeader ? { projectId: project.id, ...settlementHeader, preSettleBlock } : null}
      preSettleSection={
        preSettle === null ? null : <PreSettleCheckSection check={preSettle.status === "ready" ? preSettle.dto : null} ownerName={preSettleOwnerName} />
      }
      newRevision={newRevision}
      copyProjectHref={canCopyProject ? `/projects?new=1&copyFrom=${project.id}` : null}
      memberAdd={memberRights.canEdit && memberRights.hasCandidates ? <MemberAddHeaderButton /> : null}
      customerApproval={customerApproval}
      approvedSeq={approvedSeq}
      revisions={revisionSummaries.flatMap((row) => (row.revisionId && row.seq !== undefined ? [{ id: row.revisionId, seq: row.seq }] : []))}
      endDateNote={endDateNote}
      revisionId={revision.id}
      initialLines={lines}
      vendors={references.vendors}
      vendorShown={references.vendorShown}
      subcategories={references.subcategories}
      subcategoryLabels={references.subcategoryLabels}
      structural={structural}
      newLineCells={newLineCells}
      adjustmentStructural={adjustmentStructural}
      adjustmentLineCells={adjustmentLineCells}
      outOfQuoteLineCells={outOfQuoteLineCells}
      commissionLineCells={commissionLineCells}
      lineCap={lineCap}
      lockReason={quoteLockReason({ status: project.status, approvedSeq })}
      emptyState={quoteTableEmptyState({
        status: project.status,
        canAddLine: structural.insert,
        canAdjust: adjustmentStructural.insert,
        periodRights,
        pmName: responsibles?.pmName ?? null,
      })}
      revenue={revenue}
      invoiceFiles={invoiceFiles}
      issueRequests={{
        rows: issueRequestDtos,
        // 쓰기 판정은 서버가 다시 한다 — 화면은 서버가 계산한 값만 받는다. 수주중 · 진행 · 정산에서만 요청을 만든다(완료 · 미수주는 잠김).
        canRequest: canRequestIssue,
        canLink: canWriteEntries && revenue.issuedEntries !== undefined,
        amountVisible: canWrite || revenue.issuedEntries !== undefined,
        pmName: !canWrite ? (responsibles?.pmName ?? null) : null,
      }}
      canWriteEntries={canWriteEntries}
      usdDefaultFxRate={usdDefaultFxRate}
      lineDoors={lineDoors}
      info={{
        values: { name: project.name, clientId: project.clientId, teamId: project.teamId, pmUserId: project.pmUserId },
        names: { client: nameOf(references.clients, project.clientId), team: nameOf(references.teams, project.teamId), pm: nameOf(references.pmUsers, project.pmUserId) },
        rights: infoView.rights,
        moneyLocked: moneyTotal > 0,
        candidates: infoView.candidates,
        version: project.version,
      }}
      customInfo={{ defs: customFieldDefs, values: project.customFields ?? {} }}
      quoteLineCustomColumns={customFieldListColumns(quoteLineFieldDefs)}
      projectDelete={canDelete ? { projectId: project.id, blockedReason: moneyTotal > 0 ? moneyBlockedReason(moneyTotal) : null } : null}
    >
      {/* 07-22(W3 · SC-20) — 매출 섹션 아래 「서류」(발주서 · 기타). 견적 표가 첫 면이라 정보 면 바로 아래가 아니라 원장 아래 첫 섹션이다. */}
      {documents ? <DocumentsSection projectId={project.id} canWrite={documents.canWrite} maxMb={documents.maxMb} documents={documents.documents} /> : null}
      {/* 06-07(S15) — 매출 섹션 아래 「법인카드 사용」(섹션이 따로 불러 실패해도 다른 섹션은 선다). */}
      <CardUsageSection projectId={project.id} />
      {/* 06.2-12(S2) — 법인카드 사용 → 참여자 → 차수, 섹션이 따로 불러 실패해도 다른 섹션은 선다 */}
      <MembersSection />
      {/* 04-24(S3 섹션 순서 ③ → ④) — 매출(원장 안 마지막 섹션) 뒤에 차수 섹션, 그 아래 이전 차수 읽기 섹션. */}
      <RevisionSection
        projectId={project.id}
        summaries={revisionSummaries}
        references={{ subcategories: references.subcategoryLabels, vendors: references.vendors, vendorShown: references.vendorShown }}
      />
    </QuoteLedger>
    </ProjectMembersProvider>
  );
}
