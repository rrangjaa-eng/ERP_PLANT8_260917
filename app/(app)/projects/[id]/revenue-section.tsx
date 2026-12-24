"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { DetailScreen } from "@/ui/detail-screen/DetailScreen";
import { Num } from "@/ui/num/Num";
import { Table } from "@/ui/table/Table";
import { Button } from "@/ui/button/Button";
import { KvList } from "@/ui/kv-list/KvList";
import { StatusTag } from "@/ui/status-tag/StatusTag";
import { RowAction, RowActions } from "@/ui/row-actions/RowActions";
import { formatKrw, parseNumberInput, type NumberInputKind } from "@/lib/format-number";
import { kstToday } from "@/lib/kst-date";
import { useCommaInput } from "@/ui/input/use-comma-input";
import type { CellIssue, TableColumn } from "@/ui/table/types";
import type { ContractInfo } from "@/domain/revenue";
import { otherCellsRejectedText, revenueTableErrorText } from "./revenue-cells";
import { InvoiceFilePanel } from "./invoice-file-panel";
import { archiveRevenueEntryAction, undoRevenueArchiveAction } from "../actions";
import { UNDO_WINDOW_MS } from "@/domain/revenue/archive-rules";
import { revenueDeleteFailure, revenueRemovedLine, revenueUndoFailure, type RevenueActionFailure } from "./revenue-archive-words";
import styles from "./project-detail.module.css";

export type EntryDraft = {
  clientKey: string;
  id: string;
  version?: number;
  entryDate: string;
  amount: number;
  note: string | null;
  dirty: boolean;
  computedGrossKrw?: number | null;
  recomputeDeltaKrw?: number | null;
  vatKrw?: number | null;
  totalKrw?: number | null;
  /** 04-16(DR-15) — 외화 입금이면 `USD 4,400.00 @1,318.1818`, 원화면 null. */
  foreignLine?: string | null;
  /** 04-16(B3) — 거부 봉투에서 이 줄로 떼어 낸 칸 오류(열 키 → 이유). */
  cellErrors?: Record<string, string>;
  /** 06-18(D-610) — 「발행 줄로」로 만든 저장 전 새 줄이 닫을 발행 요청 id. 저장 때 새 줄에만 실린다. */
  fromIssueRequestId?: string;
  /** 07.6-01(Q1 · D-7610) — 발행 요청이 이어진 저장된 발행 줄의 지우기 막힘 이유(`발행 요청 연결 · 삭제 불가`). */
  deleteBlockedReason?: string | null;
};

/** 07.6-01(eng r1 P2-A2) — 지우기 · 되돌리기 응답의 잔액 · 수금 지연. 키가 없으면(합계 조회 실패 · 입금 정보를 못 봄) 그 칸은 그대로다. */
export type RevenueTotals = { balanceKrw?: number; collectionOverdue?: boolean };

type EntryKind = "issue" | "payment";

// 07.6-01 결과 줄 — 마지막 한 건만(두 표가 한 자리를 나눈다, SYSTEM.md §7-8). failed는 되돌리기의 도메인 거부만(지우기 실패는 그 행에 — design r1 G2).
type ResultLine =
  | {
      kind: "removed";
      entryKind: EntryKind;
      draft: EntryDraft;
      index: number;
      saved: boolean;
      archivedVersion: number | null;
      retryText: string | null;
      shown: number;
      expired: boolean;
      focusText: boolean;
    }
  | { kind: "failed"; entryKind: EntryKind; text: string }
  | null;

function totalsOf(data: { balanceKrw?: number; collectionOverdue?: boolean }): RevenueTotals | null {
  return data.balanceKrw === undefined && data.collectionOverdue === undefined ? null : { balanceKrw: data.balanceKrw, collectionOverdue: data.collectionOverdue };
}

// 04-16(DR-15) — 숫자 묶음은 꺾지 않고 ` · ` 사이에서만 줄바꿈한다(구분자는 줄바꿈되는 부모의 글자).
export function NumberGroups({ groups, className }: { groups: string[]; className?: string }) {
  return (
    <span className={[styles.secondaryGroups, className].filter(Boolean).join(" ")}>
      {groups.map((group, index) => (
        <Fragment key={group}>
          {index > 0 ? " · " : null}
          <span>{group}</span>
        </Fragment>
      ))}
    </span>
  );
}

// 이유 글(`계산 불가 · …`)은 숫자 묶음이 아니라 글이다. NumberGroups에 넣으면 묶음 하나(nowrap)가 돼 폰에서 꺾이지 않고
// 문서를 가로로 넘친다. 숫자 칸의 nowrap을 물려받지 않고 줄바꿈한다.
export function ReasonText({ text, className }: { text: string; className?: string }) {
  return <span className={[styles.reasonText, className].filter(Boolean).join(" ")}>{text}</span>;
}

function paidNumberGroups(row: EntryDraft): string[] {
  const groups: string[] = [];
  if (row.foreignLine) groups.push(row.foreignLine);
  if (row.computedGrossKrw !== null && row.computedGrossKrw !== undefined) groups.push(`공급가액 ${formatKrw(row.computedGrossKrw)}`);
  return groups;
}

// 폰 접힌 줄 — 숫자 묶음 뒤에 메모(메모는 줄바꿈된다). 같은 정보를 금액 셀 2행과 두 번 보이지 않게 2행은 폰에서 숨긴다.
function collapsedSummary(groups: string[], note: string | null): ReactNode {
  if (groups.length === 0) return note;
  return (
    <>
      <NumberGroups groups={groups} />
      {note ? ` · ${note}` : null}
    </>
  );
}

function entryCellIssue(row: EntryDraft, columnKey: string): CellIssue | undefined {
  const message = row.cellErrors?.[columnKey];
  return message ? { kind: "error", message } : undefined;
}

// 04-16(D-84) — 계약 금액은 입력이 아니라 서버가 파생한 값이다. 2행은 ` · ` 묶음 사이에서만 줄바꿈한다.
function contractNoteGroups(contract: ContractInfo): string[] {
  if (contract.amountKrw === null || contract.vatKrw === null || contract.totalKrw === null) {
    return contract.pendingLabel ? [contract.pendingLabel] : [];
  }
  return [
    `부가세 ${contract.vatRateLabel ?? ""} ${formatKrw(contract.vatKrw)}`,
    `합계 ${formatKrw(contract.totalKrw)}`,
    contract.sourceLabel ?? "",
  ];
}

function ContractValue({ contract }: { contract: ContractInfo }) {
  return (
    <>
      <span className={styles.contractAmount}>
        <Num value={contract.amountKrw} />
      </span>
      {contract.vatBlockedReason ? (
        <ReasonText text={[contract.vatBlockedReason, contract.sourceLabel].filter(Boolean).join(" · ")} className={styles.contractNote} />
      ) : (
        <NumberGroups groups={contractNoteGroups(contract)} className={styles.contractNote} />
      )}
    </>
  );
}

// F4 — 이 표·폼의 금액 입력은 모두 `value={숫자}`로 매 렌더 값을 되돌리는
// 통제 입력이었다 — 쉼표("1,500,000")는 Number()가 조용히 0으로 읽고,
// 소수점("1234.")은 다음 렌더에서 지워져(Number("1234.")===1234) 이어 치는
// 자리수가 정수 뒤에 그대로 붙었다("1234.56"→123456). 04-09부터 useCommaInput이
// 타이핑 중 쉼표를 넣고 커서를 지킨다(UI-SPEC S15) — 숫자가 아닌 통째 입력은
// 훅이 스스로 거부한다(C-02).
function amountText(value: number): string {
  return value === 0 ? "" : String(value);
}

// useCommaInput은 자기 상태를 가진 칸이라(제어 대상이 rawValue가 아니라
// 훅 내부 text) 부모가 value를 바꿔도 저절로 반영되지 않는다. 우리가 직접
// onCommit한 값(committedValue)과 새 value가 다르면 서버 재조회 같은 외부
// 변경이라는 뜻이라 key를 바꿔 다시 마운트해 새 초깃값을 반영한다 — 우리가
// 커밋한 값의 메아리일 때는 다시 마운트하지 않는다(타이핑 중 커서 보존).
// 렌더 중 "prop 변화에 맞춰 state 조정" 패턴(PermissionGrid.tsx 선례) — ref를
// 렌더 중에 바꾸면 안 되므로(react-hooks/refs) useState를 쓴다.
export function AmountInput({
  ariaLabel,
  value,
  kind = "krw",
  onCommit,
  className,
  readOnly,
}: {
  ariaLabel: string;
  value: number;
  kind?: NumberInputKind;
  onCommit: (amount: number) => void;
  className?: string;
  readOnly: boolean;
}) {
  const [committedValue, setCommittedValue] = useState(value);
  const [mountKey, setMountKey] = useState(0);
  if (value !== committedValue) {
    setCommittedValue(value);
    setMountKey((key) => key + 1);
  }

  return (
    <AmountInputField
      key={mountKey}
      ariaLabel={ariaLabel}
      initialValue={amountText(value)}
      kind={kind}
      className={className}
      readOnly={readOnly}
      onCommit={(amount) => {
        setCommittedValue(amount);
        onCommit(amount);
      }}
    />
  );
}

function AmountInputField({
  ariaLabel,
  initialValue,
  kind,
  className,
  readOnly,
  onCommit,
}: {
  ariaLabel: string;
  initialValue: string;
  kind: NumberInputKind;
  className?: string;
  readOnly: boolean;
  onCommit: (amount: number) => void;
}) {
  const { inputRef, value, onChange, error, rawValue } = useCommaInput(kind, initialValue);
  // 마지막으로 부모에 알린 rawValue — 이 칸의 초깃값에서 시작한다. "마운트
  // 직후 첫 실행은 건너뛴다" 플래그 대신 값 비교를 쓴다: dev Strict Mode는
  // 마운트 직후 이 effect를 두 번 부르므로(같은 인스턴스, cleanup 없이 재실행)
  // "이번이 첫 실행인가"로는 두 번째 호출을 걸러내지 못한다 — 실제로 값이
  // 바뀌었을 때만 커밋하면 몇 번을 다시 불려도 안전하다(멱등).
  const lastCommittedRawRef = useRef(initialValue);

  // 해석되는 값은 입력하는 즉시 반영한다(F4) — blur에서만 반영하면 저장
  // 버튼이 입력 중에 활성화되지 않는다. 빈 칸은 0으로 커밋한다.
  // onCommit은 호출부가 매 렌더 새로 만드는 인라인 함수라 deps에 넣으면
  // rawValue가 그대로인데도 반복 커밋된다(무한 렌더로 이어진다) — 값이
  // 실제로 바뀔 때만 부모에 알리면 된다.
  useEffect(() => {
    if (rawValue === lastCommittedRawRef.current) return;
    lastCommittedRawRef.current = rawValue;
    const parsed = rawValue === "" ? 0 : parseNumberInput(rawValue);
    if (parsed !== null && Number.isFinite(parsed)) onCommit(parsed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawValue]);

  return (
    <>
      <input
        ref={inputRef}
        aria-label={ariaLabel}
        type="text"
        inputMode={kind === "krw" ? "numeric" : "decimal"}
        value={value}
        readOnly={readOnly}
        onChange={onChange}
        className={className}
      />
      {error ? <p className={styles.cellEditError}>{error}</p> : null}
    </>
  );
}

// SYSTEM.md §6-2 S6 — 매출 섹션. 계약 금액 한 줄(KvList, 파생 값 — 04-16 D-84) + 발행·입금 두 편집 표.
// 표 단위 정보 노출(issuedEntries/paidEntries가 undefined면 두 표를 렌더하지 않는다 — 기획본부 경로).
export function RevenueSection({
  projectId,
  deleteLock,
  onEntryRemoved,
  onEntryRestored,
  onRowActionPendingChange,
  contract,
  issuedEntries,
  paidEntries,
  onIssuedChange,
  onPaidChange,
  onAddIssued,
  onAddPaid,
  canWriteEntries,
  balanceKrw,
  collectionOverdue = false,
  invoiceFiles = {},
  saveLocked = false,
  saveButtonId,
  editableWidth = true,
  rejectedCells,
  firstIssue,
  onSave,
  issueRequestSlot,
  focusIssued,
}: {
  projectId: string;
  /** 07.6-01(D-7612) — 완료 프로젝트면 `완료 프로젝트 · 삭제 불가`. 있으면 행동 열을 그리지 않고 표 위에 한 줄. */
  deleteLock: string | null;
  /** 07.6-01 — 지운 줄을 그 표에서 뺀다(통째 교체 아님). totals가 있으면 잔액 · 수금 지연 갱신. */
  onEntryRemoved: (kind: EntryKind, clientKey: string, totals: RevenueTotals | null) => void;
  /** 07.6-01 — 되돌린 줄을 같은 자리에 끼운다. */
  onEntryRestored: (kind: EntryKind, draft: EntryDraft, index: number, totals: RevenueTotals | null) => void;
  /** 07.6-01(eng r1 B-P2-2 · design r1 G5) — 지우기 · 되돌리기 대기 시작 · 끝(저장 길과 1차 모습을 잠근다). */
  onRowActionPendingChange: (pending: boolean) => void;
  /** 04-16(B-19) — quote.amount를 볼 수 없으면 서버가 싣지 않는다(키 부재). */
  contract: ContractInfo | undefined;
  issuedEntries: EntryDraft[] | undefined;
  paidEntries: EntryDraft[] | undefined;
  onIssuedChange: (clientKey: string, patch: Partial<EntryDraft>) => void;
  onPaidChange: (clientKey: string, patch: Partial<EntryDraft>) => void;
  onAddIssued: () => void;
  onAddPaid: () => void;
  canWriteEntries: boolean;
  balanceKrw: number | undefined;
  /** 07-22(N22 · SC-20) — 수금 지연. 입금 항목(revenue.paid_amount)을 볼 때만 서버가 싣는다(잔액과 같은 항목). */
  collectionOverdue?: boolean;
  /** 07-22(W7 · SC-20) — 저장된 발행 줄 id → 살아 있는 계산서 파일. 발행 줄을 볼 때만 서버가 채운다. */
  invoiceFiles?: Record<string, { fileId: string; name: string; sizeBytes: number; createdAt: string }>;
  /** 04-49(DR-3 · 계약 3) — 저장 요청 중. 칸은 값을 보인 채 readOnly, 추가·통화 바꾸기는 무동작이다. */
  saveLocked?: boolean;
  /** /design-review H-1 — 저장 중 비활성 추가 버튼이 aria-describedby로 가리키는 일괄 저장 버튼 id. */
  saveButtonId?: string;
  /** 04-49(DR-36) — 1024 미만이면 발행·입금 표는 보기 전용(추가 버튼 없음, EMPTY는 사실만). */
  editableWidth?: boolean;
  /** 04-16(B3 · R2) — 마지막 거부 봉투의 표별 칸 수. total은 표 밖 칸까지 센 전부다.
   * conflictRows는 그중 다른 표(견적 줄)의 충돌 줄 수 — "/qa low" 원인 구분. */
  rejectedCells?: { issued: number; paid: number; conflictRows: number; total: number };
  /** 04-47(DR-5 · B3) — 첫 오류로 이동 신호와 그 신호를 받을 표(첫 고정 오류 셀이 있는 표 — 발행이 먼저). */
  firstIssue?: { signal: number; table: "issued" | "paid" } | null;
  /** 04-41 — 발행·입금 표 안의 Ctrl+S도 견적 표와 같은 일괄 저장이다. */
  onSave: () => void;
  /** 06-18(S16) — 계약 금액 줄과 발행 줄 표 사이의 「발행 요청」 표(소제목 포함). 있으면 발행 줄 표도 소제목으로 갈린다. 순환 import를 피해 슬롯으로 받는다. */
  issueRequestSlot?: ReactNode;
  /** 06-18 — 「발행 줄로」 뒤 그 새 줄의 발행일 칸으로 포커스(signal이 바뀔 때마다). */
  focusIssued?: { clientKey: string; signal: number } | null;
}) {
  const canEditEntries = canWriteEntries && editableWidth;
  // 06-18 — 「발행 줄로」로 만든 새 줄의 발행일 칸에 포커스(저장 전 줄은 화면 uuid가 clientKey다).
  const focusKey = focusIssued?.clientKey;
  const focusSignal = focusIssued?.signal;
  useEffect(() => {
    if (!focusKey || !focusSignal) return;
    document.querySelector<HTMLInputElement>(`input[data-entry-key="${CSS.escape(focusKey)}"]`)?.focus();
  }, [focusKey, focusSignal]);
  // 04-16(D-85) — 발행 표는 발행액을 볼 수 있으면, 입금 표는 입금액을 볼 수 있을 때만 렌더한다(DTO 키 부재 = 표 부재).
  const issuedVisible = issuedEntries !== undefined;
  const paidVisible = paidEntries !== undefined;
  // 합계 행 글자는 거부 요약과 같은 수명이다(다음 저장 시도·성공에서 바뀐다) — 칸을 고쳐도 남는다.
  const rejected = rejectedCells ?? { issued: 0, paid: 0, conflictRows: 0, total: 0 };
  const issuedNote =
    revenueTableErrorText(rejected.issued) ??
    otherCellsRejectedText(rejected.issued, {
      conflictRows: rejected.conflictRows,
      errorCells: rejected.total - rejected.issued - rejected.conflictRows,
    });
  const paidNote =
    revenueTableErrorText(rejected.paid) ??
    otherCellsRejectedText(rejected.paid, {
      conflictRows: rejected.conflictRows,
      errorCells: rejected.total - rejected.paid - rejected.conflictRows,
    });
  // Copywriting Empty — 읽기로만 받는 사람은 담당을, 1024 미만 경영관리는 사실만, 편집 가능하면 사실 + 추가 버튼.
  const issuedEmpty = canWriteEntries ? "발행한 세금계산서가 없습니다" : "발행한 세금계산서가 없습니다 · 발행은 경영관리";
  const paidEmpty = canWriteEntries ? "입금 줄이 없습니다" : "입금 줄이 없습니다 · 입금은 경영관리";

  // 07-22(W7) — 계산서 옆 패널을 연 발행 줄(저장된 줄만).
  const [invoiceFor, setInvoiceFor] = useState<EntryDraft | null>(null);

  // 07.6-01(D-7601 · D-7602) — 행 `삭제` · 표 위 결과 줄 `되돌리기`. 확인 창 · 토스트 없음(SYSTEM.md §7-8 같은 화면 결과 줄).
  const hasActionColumn = canWriteEntries && deleteLock === null;
  const [resultLine, setResultLine] = useState<ResultLine>(null);
  const [rowFailures, setRowFailures] = useState<Record<string, RevenueActionFailure>>({});
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [restoredKey, setRestoredKey] = useState<string | null>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const resultTextRef = useRef<HTMLSpanElement>(null);
  const rowBusy = saveLocked || pendingKey !== null;

  // design r1 G4 — 화면 창 = 결과 줄이 떠 있는 동안 ∧ 10분(지우기 응답 · 저장 전 줄은 누른 뒤 그 결과 줄이 처음 그려진 때부터 UNDO_WINDOW_MS —
  // 서버와 같은 값). 시각이 되면 `되돌리기`만 치우고 글자는 남긴다(포커스가 그 안이면 글자로). 정본은 서버 창이다.
  const timedShown = resultLine?.kind === "removed" && !resultLine.expired ? resultLine.shown : undefined;
  useEffect(() => {
    if (timedShown === undefined) return;
    const timer = setTimeout(() => {
      const hadFocus = resultRef.current?.contains(document.activeElement) ?? false;
      setResultLine((current) => (current?.kind === "removed" && current.shown === timedShown ? { ...current, expired: true, focusText: hadFocus } : current));
    }, UNDO_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [timedShown]);
  const focusResultText = resultLine?.kind === "failed" || (resultLine?.kind === "removed" && resultLine.focusText);
  useEffect(() => {
    if (focusResultText) resultTextRef.current?.focus();
  }, [focusResultText, resultLine]);

  function showRemoved(entryKind: EntryKind, draft: EntryDraft, index: number, archivedVersion: number | null) {
    setResultLine((prev) => ({
      kind: "removed",
      entryKind,
      draft,
      index,
      saved: archivedVersion !== null,
      archivedVersion,
      retryText: null,
      // 줄마다 새 번호 — 타이머 · `되돌리기` 포커스가 새 결과 줄에서 다시 선다.
      shown: (prev?.kind === "removed" ? prev.shown : 0) + 1,
      expired: false,
      focusText: false,
    }));
  }

  async function removeRow(entryKind: EntryKind, row: EntryDraft) {
    const index = Math.max(0, ((entryKind === "issue" ? issuedEntries : paidEntries) ?? []).findIndex((entry) => entry.clientKey === row.clientKey));
    setRowFailures((prev) => {
      const next = { ...prev };
      delete next[row.clientKey];
      return next;
    });
    setRestoredKey(null);
    if (row.version === undefined) {
      // 저장 전 줄 — 서버를 부르지 않고 화면에서만 뺀다.
      onEntryRemoved(entryKind, row.clientKey, null);
      showRemoved(entryKind, row, index, null);
      return;
    }
    setPendingKey(row.clientKey);
    onRowActionPendingChange(true);
    try {
      const result = await archiveRevenueEntryAction({ projectId, entryId: row.id, version: row.version });
      if (result?.data) {
        onEntryRemoved(entryKind, row.clientKey, totalsOf(result.data));
        showRemoved(entryKind, row, index, result.data.version);
      } else {
        // 지우기 실패는 그 행에 — 결과 줄 · 앞서 지운 줄의 `되돌리기`는 건드리지 않는다(design r1 G2).
        const failure = revenueDeleteFailure(typeof result?.serverError === "string" ? result.serverError : null);
        setRowFailures((prev) => ({ ...prev, [row.clientKey]: failure }));
      }
    } catch {
      setRowFailures((prev) => ({ ...prev, [row.clientKey]: revenueDeleteFailure(null) }));
    } finally {
      setPendingKey(null);
      onRowActionPendingChange(false);
    }
  }

  async function undo(line: Extract<ResultLine, { kind: "removed" }>) {
    if (!line.saved || line.archivedVersion === null) {
      onEntryRestored(line.entryKind, line.draft, line.index, null);
      setResultLine(null);
      setRestoredKey(line.draft.clientKey);
      return;
    }
    setPendingKey(line.draft.clientKey);
    onRowActionPendingChange(true);
    try {
      const result = await undoRevenueArchiveAction({ projectId, entryId: line.draft.id, version: line.archivedVersion });
      if (result?.data) {
        onEntryRestored(line.entryKind, { ...line.draft, version: result.data.version }, line.index, totalsOf(result.data));
        setResultLine(null);
        setRestoredKey(line.draft.clientKey);
      } else {
        // 일반 서버 오류는 다시 할 수 있는 실패 — 버튼을 남긴다. 치우는 것은 도메인 거부뿐(design r1 G6).
        const failure = revenueUndoFailure(typeof result?.serverError === "string" ? result.serverError : null);
        setResultLine(failure.retry ? { ...line, retryText: failure.text } : { kind: "failed", entryKind: line.entryKind, text: failure.text });
      }
    } catch {
      setResultLine({ ...line, retryText: revenueUndoFailure(null).text });
    } finally {
      setPendingKey(null);
      onRowActionPendingChange(false);
    }
  }

  // design r1 G3 — 「발행 줄로」로 만든 저장 전 줄을 지운 뒤 같은 요청이 다른 줄에 이어져 있는 동안 결과 줄을 그리지 않는다(렌더 때 파생).
  const relinked =
    resultLine?.kind === "removed" &&
    resultLine.draft.fromIssueRequestId !== undefined &&
    (issuedEntries ?? []).some((entry) => entry.fromIssueRequestId === resultLine.draft.fromIssueRequestId);

  function resultArea(entryKind: EntryKind) {
    if (!canEditEntries || !hasActionColumn) return null;
    const line = resultLine?.entryKind === entryKind && !relinked ? resultLine : null;
    const textId = `revenue-result-${entryKind}`;
    return (
      <div role="status">
        {line ? (
          <p ref={resultRef} className={styles.memberResult}>
            {line.kind === "failed" ? (
              <span ref={resultTextRef} tabIndex={-1} className={styles.memberResultFailed}>
                {line.text}
              </span>
            ) : (
              <>
                {line.retryText ? (
                  <span id={textId} className={styles.memberResultFailed}>
                    {line.retryText}
                  </span>
                ) : (
                  <span id={textId} ref={resultTextRef} tabIndex={-1}>
                    {revenueRemovedLine(entryKind, line.draft.entryDate)}
                  </span>
                )}
                {line.expired ? null : (
                  <RowAction key={line.shown} autoFocus busy={rowBusy} describedBy={textId} onClick={() => void undo(line)}>
                    되돌리기
                  </RowAction>
                )}
              </>
            )}
          </p>
        ) : null}
      </div>
    );
  }

  // design r1 G1 · P3 D7 — 두 표 맨 오른쪽 새 행동 열(숨긴 머리글 `행동`). 열 유무는 권한(수화 앞뒤 같음), 셀 안 `삭제`는 편집 폭에서만.
  function actionColumn(entryKind: EntryKind): TableColumn<EntryDraft> {
    return {
      key: "actions",
      header: "행동",
      headerHidden: true,
      priority: "p3",
      pasteRole: "computed",
      cell: (row) => {
        if (!canEditEntries) return null;
        const failure = rowFailures[row.clientKey];
        const failId = `revenue-delete-fail-${row.clientKey}`;
        const label = (
          <>
            <span className="sr-only">{`${entryKind === "issue" ? "발행" : "입금"} 줄 ${row.entryDate} `}</span>삭제
          </>
        );
        return (
          <>
            <RowActions noWrap>
              {failure && !failure.retry ? (
                <RowAction danger disabled disabledReason={failure.text} autoFocus onClick={() => undefined}>
                  {label}
                </RowAction>
              ) : row.deleteBlockedReason ? (
                <RowAction danger disabled disabledReason={row.deleteBlockedReason} onClick={() => undefined}>
                  {label}
                </RowAction>
              ) : (
                <RowAction
                  danger
                  busy={rowBusy}
                  autoFocus={restoredKey === row.clientKey}
                  describedBy={failure ? failId : undefined}
                  onClick={() => void removeRow(entryKind, row)}
                >
                  {label}
                </RowAction>
              )}
            </RowActions>
            {failure?.retry ? (
              <span id={failId} className={styles.memberFail}>
                {failure.text}
              </span>
            ) : null}
          </>
        );
      },
    };
  }

  const issuedColumns: TableColumn<EntryDraft>[] = [
    {
      key: "entryDate",
      header: "발행일",
      priority: "p1",
      editability: () => (canEditEntries ? "edit" : canWriteEntries ? "readonly" : "locked"),
      cell: (row) =>
        canEditEntries ? (
          <input
            aria-label="발행일"
            data-entry-key={row.clientKey}
            type="date"
            value={row.entryDate}
            onChange={(event) => onIssuedChange(row.clientKey, { entryDate: event.target.value })}
            className={styles.cellInput}
            readOnly={saveLocked}
          />
        ) : (
          row.entryDate
        ),
    },
    {
      key: "amount",
      header: "발행액",
      priority: "p1",
      align: "right",
      editability: () => (canEditEntries ? "edit" : canWriteEntries ? "readonly" : "locked"),
      cell: (row) =>
        canEditEntries ? (
          <AmountInput
            readOnly={saveLocked}
            ariaLabel="발행액"
            value={row.amount}
            onCommit={(amount) => onIssuedChange(row.clientKey, { amount })}
            className={styles.cellInputNumeric}
          />
        ) : (
          formatKrw(row.amount)
        ),
    },
    {
      key: "note",
      header: "메모",
      priority: "p2",
      editability: () => (canEditEntries ? "edit" : canWriteEntries ? "readonly" : "locked"),
      cell: (row) =>
        canEditEntries ? (
          <input
            aria-label="메모"
            type="text"
            value={row.note ?? ""}
            onChange={(event) => onIssuedChange(row.clientKey, { note: event.target.value || null })}
            className={styles.cellInput}
            readOnly={saveLocked}
          />
        ) : (
          <span className={styles.noteText}>{row.note ?? "—"}</span>
        ),
      summary: (row) => row.note,
    },
    {
      // 07-22(W7 · SC-20) — 발행 줄 행동: 파일이 있으면 `계산서 1`, 없으면 편집 폭의 쓰기 권한자에게 `계산서 붙이기`. 저장 전 줄에는 없다.
      // 폰은 매출 표가 읽기만이라(DR-36) 접힌 줄에 행동을 두지 않는다(p3 — 폰에서 숨는 열).
      key: "invoice",
      header: "계산서",
      headerHidden: true,
      priority: "p3",
      pasteRole: "computed",
      cell: (row) => {
        if (row.version === undefined) return null;
        const hasFile = invoiceFiles[row.id] !== undefined;
        if (!hasFile && !canEditEntries) return null;
        return (
          <RowActions noWrap>
            <RowAction onClick={() => setInvoiceFor(row)}>{hasFile ? "계산서 1" : "계산서 붙이기"}</RowAction>
          </RowActions>
        );
      },
    },
    ...(hasActionColumn ? [actionColumn("issue")] : []),
  ];

  const paidColumns: TableColumn<EntryDraft>[] = [
    {
      key: "entryDate",
      header: "입금일",
      priority: "p1",
      editability: () => (canEditEntries ? "edit" : canWriteEntries ? "readonly" : "locked"),
      cell: (row) =>
        canEditEntries ? (
          <input
            aria-label="입금일"
            type="date"
            value={row.entryDate}
            max={kstToday(new Date())}
            onChange={(event) => onPaidChange(row.clientKey, { entryDate: event.target.value })}
            className={styles.cellInput}
            readOnly={saveLocked}
          />
        ) : (
          row.entryDate
        ),
    },
    {
      key: "amount",
      header: "입금액",
      priority: "p1",
      align: "right",
      editability: () => (canEditEntries ? "edit" : canWriteEntries ? "readonly" : "locked"),
      cell: (row) =>
        canEditEntries ? (
          <AmountInput
            readOnly={saveLocked}
            ariaLabel="입금액"
            value={row.amount}
            onCommit={(amount) => onPaidChange(row.clientKey, { amount })}
            className={styles.cellInputNumeric}
          />
        ) : (
          formatKrw(row.amount)
        ),
      secondaryLine: (row) => {
        const groups = paidNumberGroups(row);
        return groups.length > 0 ? <NumberGroups groups={groups} className={styles.pcSecondary} /> : null;
      },
    },
    {
      key: "note",
      header: "메모",
      priority: "p2",
      editability: () => (canEditEntries ? "edit" : canWriteEntries ? "readonly" : "locked"),
      cell: (row) =>
        canEditEntries ? (
          <input
            aria-label="메모"
            type="text"
            value={row.note ?? ""}
            onChange={(event) => onPaidChange(row.clientKey, { note: event.target.value || null })}
            className={styles.cellInput}
            readOnly={saveLocked}
          />
        ) : (
          <span className={styles.noteText}>{row.note ?? "—"}</span>
        ),
      summary: (row) => collapsedSummary(paidNumberGroups(row), row.note),
    },
    ...(hasActionColumn ? [actionColumn("payment")] : []),
  ];

  const balanceLabel =
    balanceKrw === undefined || balanceKrw === 0
      ? null
      : balanceKrw < 0
        ? `미수 ${formatKrw(Math.abs(balanceKrw))}`
        : `초과 입금 ${formatKrw(balanceKrw)}`;

  // D-7612 — 완료 프로젝트는 행동 열 없이 첫 보이는 표 위에 한 번(SYSTEM.md 「표 전체 막힘 이유는 표 위 한 줄」).
  const lockLine = canEditEntries && deleteLock !== null ? <p className={styles.doorNote}>{deleteLock}</p> : null;

  return (
    <DetailScreen.Section title="매출">
      <p className={styles.sectionSubtitle}>{paidVisible ? "공급가액 기준 · 입금액만 통장 합계" : "공급가액 기준"}</p>

      {contract ? (
        <div className={styles.contractSummary}>
          <KvList items={[{ label: "계약 금액", value: <ContractValue contract={contract} /> }]} />
        </div>
      ) : null}

      {issueRequestSlot}

      {issuedVisible ? (
        <>
          {issueRequestSlot ? <h3 className={styles.tableSubheading}>발행 줄</h3> : null}
          {lockLine}
          {resultArea("issue")}
          <Table
            caption="발행 줄"
            keyboard={{ onSave }}
            columns={issuedColumns}
            rows={issuedEntries}
            getRowId={(row) => row.clientKey}
            emptyMessage={issuedEmpty}
            emptyAction={canEditEntries ? { label: "발행 줄 추가", onClick: onAddIssued } : undefined}
            saveLocked={saveLocked}
            cellIssue={entryCellIssue}
            firstIssueSignal={firstIssue?.table === "issued" ? firstIssue.signal : undefined}
            alwaysShowFooter={issuedNote !== null}
            footer={
              <tr>
                <td colSpan={issuedColumns.length - (hasActionColumn ? 2 : 1)} className={styles.footerCell}>
                  {`합계 (공급가액 · ${issuedEntries.length}줄)`}
                </td>
                <td className={styles.footerCell}>
                  {issuedNote ? <span className={styles.rejectionSummary}>{issuedNote}</span> : null}
                </td>
                {hasActionColumn ? <td className={styles.footerCell} /> : null}
              </tr>
            }
          />
          {canEditEntries && issuedEntries.length > 0 ? (
            <div className={styles.addLineButton}>
              <Button
                variant="tertiary"
                disabled={saveLocked}
                aria-describedby={saveLocked ? saveButtonId : undefined}
                onClick={onAddIssued}
              >
                발행 줄 추가
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      {paidVisible ? (
        <>
          {issueRequestSlot ? <h3 className={styles.tableSubheading}>입금 줄</h3> : null}
          {issuedVisible ? null : lockLine}
          {resultArea("payment")}
          <Table
            caption="입금 줄"
            keyboard={{ onSave }}
            columns={paidColumns}
            rows={paidEntries}
            getRowId={(row) => row.clientKey}
            emptyMessage={paidEmpty}
            emptyAction={canEditEntries ? { label: "입금 줄 추가", onClick: onAddPaid } : undefined}
            saveLocked={saveLocked}
            cellIssue={entryCellIssue}
            firstIssueSignal={firstIssue?.table === "paid" ? firstIssue.signal : undefined}
            alwaysShowFooter
            footer={
              <tr>
                <td colSpan={paidColumns.length - (hasActionColumn ? 2 : 1)} className={styles.footerCell}>
                  {`합계 (공급가액 · ${paidEntries.length}줄)`}
                </td>
                <td className={styles.footerCell}>
                  {paidNote ? <span className={styles.rejectionSummary}>{paidNote}</span> : null}
                  {paidNote && balanceLabel ? " · " : null}
                  {balanceLabel ? <span className={styles.balanceWarning}>{balanceLabel}</span> : null}
                  {collectionOverdue && (paidNote || balanceLabel) ? " · " : null}
                  {collectionOverdue ? <StatusTag status="수금 지연" variant="text" /> : null}
                </td>
                {hasActionColumn ? <td className={styles.footerCell} /> : null}
              </tr>
            }
          />
          {canEditEntries && paidEntries.length > 0 ? (
            <div className={styles.addLineButton}>
              <Button
                variant="tertiary"
                disabled={saveLocked}
                aria-describedby={saveLocked ? saveButtonId : undefined}
                onClick={onAddPaid}
              >
                입금 줄 추가
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      {invoiceFor ? (
        <InvoiceFilePanel
          title={!canEditEntries ? "계산서" : invoiceFiles[invoiceFor.id] ? "계산서 교체" : "계산서 붙이기"}
          readOnly={!canEditEntries}
          knownFile={invoiceFiles[invoiceFor.id]}
          entryId={invoiceFor.id}
          entryDate={invoiceFor.entryDate}
          amount={invoiceFor.amount}
          onClose={() => setInvoiceFor(null)}
        />
      ) : null}
    </DetailScreen.Section>
  );
}
