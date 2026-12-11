import { describe, expect, it } from "vitest";
import { causeLogFields, isUniqueViolation } from "@/lib/pg-errors";

// defect 1 특정 사례: 같은 발급사·뒤 4자리로 법인카드를 두 번 등록하면 drizzle이
// DrizzleQueryError(message에 SQL·바인딩 값 포함)를 던지고, 그 .cause가 원본
// pg DatabaseError(code 23505, constraint 이름)다(node-postgres pg-protocol
// 실측 — message.code = fields.C, message.constraint = fields.n). 이 판정
// 함수는 그 .cause를 보고 "이 특정 unique 제약 위반인가"만 판단한다 — 실제
// DB 없이 단위 테스트가 돌아야 하므로 합성 객체로 모양만 흉내낸다.
function fakeDrizzleQueryError(cause: unknown): Error {
  const err = new Error("Failed query: insert into ...\nparams: ...");
  (err as { cause?: unknown }).cause = cause;
  return err;
}

describe("isUniqueViolation", () => {
  it("cause에 일치하는 code·constraint가 있으면 true다", () => {
    const error = fakeDrizzleQueryError({ code: "23505", constraint: "corp_cards_issuer_last4_key" });
    expect(isUniqueViolation(error, "corp_cards_issuer_last4_key")).toBe(true);
  });

  it("constraint 이름이 다르면 false다(다른 unique 제약과 혼동하지 않는다)", () => {
    const error = fakeDrizzleQueryError({ code: "23505", constraint: "users_email_key" });
    expect(isUniqueViolation(error, "corp_cards_issuer_last4_key")).toBe(false);
  });

  it("code가 23505가 아니면 false다(다른 종류의 DB 오류)", () => {
    const error = fakeDrizzleQueryError({ code: "23503", constraint: "corp_cards_issuer_last4_key" });
    expect(isUniqueViolation(error, "corp_cards_issuer_last4_key")).toBe(false);
  });

  it("cause가 없는 평범한 Error는 false다", () => {
    expect(isUniqueViolation(new Error("아무 오류"), "corp_cards_issuer_last4_key")).toBe(false);
  });

  it("Error가 아닌 값이 와도 던지지 않고 false를 반환한다", () => {
    expect(isUniqueViolation("문자열", "corp_cards_issuer_last4_key")).toBe(false);
    expect(isUniqueViolation(null, "corp_cards_issuer_last4_key")).toBe(false);
  });

  it("cause 없이 code·constraint가 오류 자체에 바로 있어도(래핑 안 된 경우) 감지한다", () => {
    const direct = new Error("duplicate key value violates unique constraint") as Error & {
      code?: string;
      constraint?: string;
    };
    direct.code = "23505";
    direct.constraint = "corp_cards_issuer_last4_key";
    expect(isUniqueViolation(direct, "corp_cards_issuer_last4_key")).toBe(true);
  });
});

// /review R3(Phase 13 페이즈 게이트 · 적대 F5) — 정산 승인 롤백 로그가 감싼 오류 이름(PnlSnapshotError)만 남겨 원인이 사라졌다.
// 원인 사슬에서 SQLSTATE · 제약 이름은 남기고, 메시지는 pg 오류 · drizzle 질의 오류(SQL · 매개변수 = 금액)가 아닌 우리 오류일 때만 남긴다.
class FakeDatabaseError extends Error {
  code = "23505";
  constraint = "project_pnl_snapshots_settlement_round_key";
}

function wrapped(cause: unknown): Error {
  return new Error("손익 스냅샷 실패", { cause });
}

describe("causeLogFields", () => {
  it("drizzle 질의 오류 → pg 오류 사슬이면 맨 끝 이름 · code · constraint만, 메시지(SQL · 매개변수)는 없다", () => {
    const fields = causeLogFields(wrapped(fakeDrizzleQueryError(new FakeDatabaseError("duplicate key value violates unique constraint"))));
    expect(fields).toEqual({ causeName: "FakeDatabaseError", causeCode: "23505", causeConstraint: "project_pnl_snapshots_settlement_round_key" });
  });

  it("pg 오류가 아닌 우리 오류면 이름 · 메시지", () => {
    expect(causeLogFields(wrapped(new Error("알 수 없는 견적 줄 종류: x")))).toEqual({ causeName: "Error", causeMessage: "알 수 없는 견적 줄 종류: x" });
  });

  it("매개변수를 든 질의 오류가 사슬 끝이면 메시지를 남기지 않는다 · 원인이 없으면 빈 객체", () => {
    const query = Object.assign(new Error("Failed query: insert ...\nparams: 1000000"), { params: [1_000_000] });
    expect(causeLogFields(wrapped(query))).toEqual({ causeName: "Error" });
    expect(causeLogFields(new Error("그냥"))).toEqual({});
  });
});
