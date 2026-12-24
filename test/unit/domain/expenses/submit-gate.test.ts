import { describe, expect, it } from "vitest";
import { gate } from "@/domain/rules/gate";
import "@/domain/rules/register";
import { buildExpenseSubmitContext, firstExpenseSubmitBlock, methodEvidencePairsOf, nextActionTarget, type ExpenseSubmitFacts } from "@/domain/expenses/gate";
import type { PairGateInput } from "@/domain/payments/action-row";
import { KRW_RANGE_MESSAGE } from "@/domain/money";

// 05-06 Task 2(UI-SPEC S6 · Copywriting 「막힘 — 제출」) — 규칙 `expense.submit`은 ①~⑨를 순서대로 보고 첫 막힘 하나만 돌려준다.
// 다음 한 수 대상(`nextActionTarget`)은 같은 순서 표를 읽는다. ① · ⑤ 글자는 기존 규칙(quote.customer-approval · quote.vendor-required) 결과다.

const PASSING: ExpenseSubmitFacts = {
  customerApproval: { status: "in_progress", revisionSeq: 2, revisionApproved: true, gateEnabled: true, actorIsAssignedPm: true, pmName: "박서연" },
  projectCompleted: false,
  line: { inCurrentRevision: true, closedBy: null },
  payee: { kind: "vendor", id: "vendor-1" },
  payeeAccountMissing: false,
  teamCost: null,
  supplyAmountKrw: 12_400_000,
  evidenceType: "tax_invoice",
  paymentMethod: "bank_transfer",
  note: "행사 운영비",
  evidenceTypeInactive: false,
  paymentMethodInactive: false,
  prepaid: false,
  prepaidReason: null,
  evidenceCount: 1,
  taxUnavailable: false,
  // 06.1-12(E06): 짝 기본값 — 빈 짝 목록(검사 없음) 하나라 기존 케이스가 그대로 지난다.
  methodEvidencePairs: [{ pairs: [], paymentMethod: "bank_transfer", evidenceType: "tax_invoice", paymentMethodName: "계좌이체", evidenceTypeName: "세금계산서" }],
};

const UNAPPROVED = { ...PASSING.customerApproval!, revisionApproved: false };

const BLOCKS = {
  1: { customerApproval: UNAPPROVED },
  2: { projectCompleted: true },
  3: { line: { inCurrentRevision: false, closedBy: null } },
  4: { line: { inCurrentRevision: true, closedBy: { id: "expense-4", number: "26001-0004" } } },
  5: { payee: null },
  6: { evidenceType: null },
  7: { supplyAmountKrw: 0 },
  8: { evidenceCount: 0 },
  9: { taxUnavailable: "rules" },
} satisfies Record<number, Partial<ExpenseSubmitFacts>>;

function facts(...overrides: Partial<ExpenseSubmitFacts>[]): ExpenseSubmitFacts {
  return Object.assign({}, PASSING, ...overrides) as ExpenseSubmitFacts;
}

async function reasonOf(input: ExpenseSubmitFacts): Promise<string | null> {
  const decision = await gate(null, "expense.submit", buildExpenseSubmitContext(input));
  return decision.allowed ? null : decision.reason;
}

const REASONS = {
  1: "2차 고객 승인 전 · 고객 승인 표시",
  2: "완료 프로젝트 · 새 지출결의 없음",
  3: "견적 줄이 현재 차수에 없음 · 견적 줄 바꾸기",
  4: "이 줄에 지출결의 26001-0004 있음 · 지출결의 열기",
  5: "지급처 없음 · 지급처 고르기",
  6: "증빙 종류 비어 있음 · 증빙 종류 고르기",
  7: "공급가액이 0 · 0보다 크게",
  8: "증빙 없음 · 증빙 올리기 Ctrl+U",
  9: "세금 계산 불가 · 세율은 경영관리",
} as const;

describe("expense.submit — 첫 이유 하나 · 순서 고정", () => {
  it("막힘이 없으면 통과다", async () => {
    expect(await reasonOf(PASSING)).toBeNull();
  });

  it.each(Object.entries(REASONS))("%s번 하나만 켜면 그 글자다", async (step, reason) => {
    expect(await reasonOf(facts(BLOCKS[Number(step) as keyof typeof BLOCKS]))).toBe(reason);
  });

  it.each([
    [[1, 8], 1],
    [[3, 5, 7], 3],
    [[6, 7], 6],
    [[7, 8], 7],
    [[8, 9], 8],
  ] as const)("%j를 함께 켜면 첫 이유는 %s번이다", async (steps, first) => {
    const input = facts(...steps.map((step) => BLOCKS[step]));
    expect(await reasonOf(input)).toBe(REASONS[first]);
  });

  it("③과 ⑤를 함께 켜도 ③ — 막힘 칸 ⑥ · ⑦도 줄 막힘 뒤다", async () => {
    expect(await reasonOf(facts(BLOCKS[3], BLOCKS[5], { supplyAmountKrw: null, evidenceType: null }))).toBe(REASONS[3]);
  });

  it("⑨ 세금 범위 밖이면 범위 문구", async () => {
    expect(await reasonOf(facts({ taxUnavailable: "range" }))).toBe(KRW_RANGE_MESSAGE);
  });
});

describe("① 고객 승인 — quote.customer-approval 결과 그대로", () => {
  it("보는 사람이 담당 PM이 아니면 담당 PM 이름", async () => {
    const input = facts({ customerApproval: { ...UNAPPROVED, actorIsAssignedPm: false } });
    expect(await reasonOf(input)).toBe("2차 고객 승인 전 · 담당 PM 박서연");
    const rule = await gate(null, "quote.customer-approval", { ...UNAPPROVED, actorIsAssignedPm: false });
    expect(rule).toEqual({ allowed: false, reason: await reasonOf(input) });
  });

  it.each([
    ["설정 끔", { ...UNAPPROVED, gateEnabled: false }],
    ["수주중", { ...UNAPPROVED, status: "bidding" }],
    ["미수주", { ...UNAPPROVED, status: "lost" }],
  ])("%s → ① 없음", async (_name, customerApproval) => {
    expect(await reasonOf(facts({ customerApproval }))).toBeNull();
  });
});

describe("⑥ 빈 칸 묶음", () => {
  it("공급가액 · 증빙 종류 둘 다 비면 「, 」로 잇고 칸 수와 첫 칸의 다음 한 수", async () => {
    expect(await reasonOf(facts({ supplyAmountKrw: null, evidenceType: null }))).toBe("공급가액, 증빙 종류 2칸 비어 있음 · 공급가액 적기");
  });

  it("증빙 종류만 비면 한 칸", async () => {
    expect(await reasonOf(facts({ evidenceType: null }))).toBe("증빙 종류 비어 있음 · 증빙 종류 고르기");
  });

  it("팀 비용 문서는 종류 · 내용이 묶음에 들고 ①~④를 보지 않는다", async () => {
    const team = facts({
      customerApproval: null,
      line: null,
      teamCost: { kind: null, content: null },
      supplyAmountKrw: null,
    });
    expect(await reasonOf(team)).toBe("종류, 내용, 공급가액 3칸 비어 있음 · 종류 고르기");
    expect(await nextActionTarget(team)).toBe("teamExpenseKind");
    expect(await reasonOf(facts(team, { teamCost: { kind: "team_overhead", content: null } }))).toBe("내용, 공급가액 2칸 비어 있음 · 내용 적기");
  });
});

// 05 /review C4: 저장 뒤 보관 · 비활성된 코드는 폼에 이름으로 보인다 — 「비어 있음」이 아니라 쓰지 않는 코드라고 말한다(A4 저장 오류와 같은 글자).
describe("⑥ 뒤 쓰지 않는 코드", () => {
  it("증빙 종류가 쓰지 않는 코드면 그 글자와 증빙 종류 칸", async () => {
    const input = facts({ evidenceTypeInactive: true });
    expect(await reasonOf(input)).toBe("쓰지 않는 증빙 종류 · 증빙 종류 고르기");
    expect(await nextActionTarget(input)).toBe("evidenceType");
  });

  it("지급 방식이 쓰지 않는 코드면 그 글자와 지급 방식 칸", async () => {
    const input = facts({ paymentMethodInactive: true });
    expect(await reasonOf(input)).toBe("쓰지 않는 지급 방식 · 지급 방식 고르기");
    expect(await nextActionTarget(input)).toBe("paymentMethod");
  });

  it("빈 칸이 있으면 빈 칸 묶음이 먼저, 공급가액 0보다는 앞이다", async () => {
    expect(await reasonOf(facts({ evidenceTypeInactive: true, supplyAmountKrw: null }))).toBe("공급가액 비어 있음 · 공급가액 적기");
    expect(await reasonOf(facts({ evidenceTypeInactive: true, supplyAmountKrw: 0 }))).toBe("쓰지 않는 증빙 종류 · 증빙 종류 고르기");
  });
});

// 06-10 A#19: 선결제 단계는 C4 비활성 두 단계 · 공급가 0 단계 뒤, ⑧ 바로 앞이다. 선결제면 ⑧ 증빙 없음이 풀린다.
describe("⑧ 앞 선결제 단계", () => {
  const PREPAID_BLANK = "선결제 사유 없음 · 사유 적기";

  it("선결제 · 증빙 0 · 사유 있음 → 통과(⑧이 풀린다)", async () => {
    expect(await reasonOf(facts(BLOCKS[8], { prepaid: true, prepaidReason: "거래처 선입금 요구" }))).toBeNull();
  });

  it("선결제 아님 · 증빙 0 → ⑧ 그대로", async () => {
    expect(await reasonOf(facts(BLOCKS[8], { prepaid: false, prepaidReason: null }))).toBe(REASONS[8]);
  });

  it.each([null, "", "   "])("선결제 · 사유 %j → 선결제 사유 없음, 대상 prepaidReason", async (prepaidReason) => {
    const input = facts({ prepaid: true, prepaidReason });
    expect(await reasonOf(input)).toBe(PREPAID_BLANK);
    expect(await nextActionTarget(input)).toBe("prepaidReason");
  });

  it("선결제 · 사유 빔 · 증빙 0 → 선결제 사유가 ⑧보다 앞이다", async () => {
    expect(await reasonOf(facts(BLOCKS[8], { prepaid: true, prepaidReason: null }))).toBe(PREPAID_BLANK);
  });

  it("선결제 · 사유 빔 + 비활성 증빙 종류 → 첫 막힘은 C4 비활성 단계", async () => {
    expect(await reasonOf(facts({ prepaid: true, prepaidReason: null, evidenceTypeInactive: true }))).toBe("쓰지 않는 증빙 종류 · 증빙 종류 고르기");
  });

  it("선결제 · 사유 빔 + 공급가 0 → 공급가 0이 먼저", async () => {
    expect(await reasonOf(facts({ prepaid: true, prepaidReason: null, supplyAmountKrw: 0 }))).toBe(REASONS[7]);
  });

  it("선결제 · 사유 빔 + ⑨ 세율 없음 → 선결제 사유가 먼저", async () => {
    expect(await reasonOf(facts(BLOCKS[9], { prepaid: true, prepaidReason: null }))).toBe(PREPAID_BLANK);
  });

  it("선결제 아님 · 사유 빔은 막지 않는다", async () => {
    expect(await reasonOf(facts({ prepaid: false, prepaidReason: null }))).toBeNull();
  });
});

// 06.5 D-6507(UI-SPEC V4): 계좌이체인데 지급처에 쓸 수 있는 계좌가 없으면 막는다 — 쓰지 않는 지급 방식 바로 뒤 · 공급가액 0 앞.
describe("지급처 계좌 없음 단계", () => {
  const MISSING = "지급처 계좌 없음 · 계좌 등록은 경영관리";

  it("계좌가 없으면 그 글자와 payeeAccount 대상", async () => {
    const input = facts({ payeeAccountMissing: true });
    expect(await reasonOf(input)).toBe(MISSING);
    expect(await nextActionTarget(input)).toBe("payeeAccount");
  });

  it("쓰지 않는 지급 방식이 먼저다", async () => {
    expect(await reasonOf(facts({ payeeAccountMissing: true, paymentMethodInactive: true }))).toBe("쓰지 않는 지급 방식 · 지급 방식 고르기");
  });

  it("공급가액 0보다 앞이다", async () => {
    expect(await reasonOf(facts({ payeeAccountMissing: true, supplyAmountKrw: 0 }))).toBe(MISSING);
  });

  it("지급처가 없으면 ⑤가 먼저다", async () => {
    expect(await reasonOf(facts({ payeeAccountMissing: true, payee: null }))).toBe(REASONS[5]);
  });

  it("직원 지급처도 ⑤를 통과한다", async () => {
    expect(await reasonOf(facts({ payee: { kind: "user", id: "user-1" } }))).toBeNull();
  });
});

describe("nextActionTarget — 이유와 같은 순서", () => {
  it.each([
    [1, "customerApproval"],
    [2, null],
    [3, "quoteLine"],
    [4, "openLatest"],
    [5, "vendor"],
    [6, "evidenceType"],
    [7, "supplyAmount"],
    [8, "evidence"],
    [9, null],
  ] as const)("%s번 → %s", async (step, target) => {
    expect(await nextActionTarget(facts(BLOCKS[step]))).toBe(target);
  });

  it("빈 칸이 여럿이면 첫 빈 칸", async () => {
    expect(await nextActionTarget(facts({ supplyAmountKrw: null, paymentMethod: null }))).toBe("supplyAmount");
  });

  it("여러 막힘이면 첫 이유의 대상(①+⑧ → customerApproval)", async () => {
    expect(await nextActionTarget(facts(BLOCKS[1], BLOCKS[8]))).toBe("customerApproval");
  });

  it("통과면 대상 없음", async () => {
    expect(await nextActionTarget(PASSING)).toBeNull();
  });
});

// 06.1-12(E06 · RP-12 · 카드 R4) — 제출 짝 단계. 판정 몸통 · 글은 등록 규칙 payment.method-evidence-mismatch 그대로(지급 게이트와 같은 글).
describe("지급 방식 × 증빙 종류 짝 단계 (06.1-12)", () => {
  const PAIRS = [{ method: "bank_transfer", evidence: "tax_invoice" }];
  const PAYMENT_NAMES = new Map([["bank_transfer", "계좌이체"]]);
  const EVIDENCE_NAMES = new Map([
    ["tax_invoice", "세금계산서"],
    ["cash_receipt", "현금영수증"],
    ["card_receipt", "카드 전표"],
  ]);

  function pairsOf(evidenceType: string | null, recordEvidenceTypes: readonly string[] = []): PairGateInput[] {
    return methodEvidencePairsOf({ pairs: PAIRS, paymentMethod: "bank_transfer", evidenceType, recordEvidenceTypes, paymentNames: PAYMENT_NAMES, evidenceNames: EVIDENCE_NAMES });
  }

  async function blockOf(input: ExpenseSubmitFacts) {
    return firstExpenseSubmitBlock(null, buildExpenseSubmitContext(input));
  }

  const pairSteps = (input: ExpenseSubmitFacts) => buildExpenseSubmitContext(input).steps.filter((step) => "rule" in step && step.rule === "payment.method-evidence-mismatch");

  it("짝 목록에 없는 지급 방식 · 증빙 종류 → 지급 때와 같은 글 · 대상 paymentMethod", async () => {
    const input = facts({ evidenceType: "cash_receipt", methodEvidencePairs: pairsOf("cash_receipt") });
    expect(await blockOf(input)).toEqual({ reason: "계좌이체 · 현금영수증 짝 아님 · 짝 설정은 관리자", target: "paymentMethod" });
  });

  it("짝 목록에 있음 → 통과", async () => {
    expect(await blockOf(facts({ methodEvidencePairs: pairsOf("tax_invoice") }))).toBeNull();
  });

  it("비활성 단계가 먼저 막는다 — 증빙 종류 비활성 → 지급 방식 비활성 → 짝", async () => {
    const mismatch = { evidenceType: "cash_receipt", methodEvidencePairs: pairsOf("cash_receipt") };
    expect(await blockOf(facts(mismatch, { evidenceTypeInactive: true, paymentMethodInactive: true }))).toEqual({ reason: "쓰지 않는 증빙 종류 · 증빙 종류 고르기", target: "evidenceType" });
    expect(await blockOf(facts(mismatch, { paymentMethodInactive: true }))).toEqual({ reason: "쓰지 않는 지급 방식 · 지급 방식 고르기", target: "paymentMethod" });
  });

  it("짝 단계는 지급처 계좌 · ⑧보다 앞 — 짝이 맞고 증빙 없음 → ⑧ 그대로", async () => {
    const mismatch = { evidenceType: "cash_receipt", methodEvidencePairs: pairsOf("cash_receipt") };
    expect((await blockOf(facts(mismatch, { payeeAccountMissing: true, evidenceCount: 0 })))?.target).toBe("paymentMethod");
    expect(await blockOf(facts({ methodEvidencePairs: pairsOf("tax_invoice"), evidenceCount: 0 }))).toEqual({ reason: REASONS[8], target: "evidence" });
  });

  it("(카드 R4) 문서 칸 짝은 맞고 붙은 기록 종류 하나가 짝 아님 → 그 기록 종류 이름으로 같은 글 · 대상 paymentMethod", async () => {
    const input = facts({ methodEvidencePairs: pairsOf("tax_invoice", ["tax_invoice", "card_receipt"]) });
    expect(await blockOf(input)).toEqual({ reason: "계좌이체 · 카드 전표 짝 아님 · 짝 설정은 관리자", target: "paymentMethod" });
  });

  it("(카드 R4) 붙은 기록 종류가 문서 칸과 같으면 단계 하나 · 붙은 기록 0 → 문서 칸 단계만", () => {
    expect(pairSteps(facts({ methodEvidencePairs: pairsOf("tax_invoice", ["tax_invoice", "tax_invoice"]) }))).toHaveLength(1);
    expect(pairSteps(facts({ methodEvidencePairs: pairsOf("tax_invoice") }))).toHaveLength(1);
    expect(pairsOf("tax_invoice").map((pair) => pair.evidenceType)).toEqual(["tax_invoice"]);
  });

  it("(카드 R4) 문서 칸 다음은 문서 칸과 다른 기록 종류 — 중복 없이 코드 순 · 이름은 같은 증빙 종류 이름 표", () => {
    const pairs = pairsOf("tax_invoice", ["card_receipt", "cash_receipt", "card_receipt", "tax_invoice"]);
    expect(pairs.map((pair) => [pair.evidenceType, pair.evidenceTypeName])).toEqual([
      ["tax_invoice", "세금계산서"],
      ["card_receipt", "카드 전표"],
      ["cash_receipt", "현금영수증"],
    ]);
    expect(pairs.every((pair) => pair.paymentMethodName === "계좌이체" && pair.pairs === PAIRS)).toBe(true);
  });
});
