// node-postgres(pg) DatabaseError는 unique 위반 시 code="23505" + constraint에
// 제약 이름을 담는다(pg-protocol/dist/parser.js 실측: message.code = fields.C,
// message.constraint = fields.n). drizzle-orm의 pg-core 세션은 모든 쿼리 오류를
// DrizzleQueryError로 감싸고 원본은 .cause에 넣는다(drizzle-orm/errors.cjs 실측) —
// 그래서 여기서 오류 자체와 .cause 둘 다 본다. domain 계층이 "이 특정 unique
// 제약 위반인가"를 판단해 UserFacingError로 바꿔치기할 때 쓴다(defect 1 —
// 중복 법인카드 등록 시 원시 SQL이 새던 사례의 구체적 수정).
type PgErrorShape = { code?: unknown; constraint?: unknown };

function asPgErrorShape(value: unknown): PgErrorShape | null {
  return value !== null && typeof value === "object" ? value : null;
}

export function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof Error)) return false;

  const candidates = [asPgErrorShape(error), asPgErrorShape(error.cause)];
  return candidates.some((candidate) => candidate?.code === "23505" && candidate?.constraint === constraint);
}

// 04.1-03(A2-02): check 위반(23514) — isUniqueViolation과 같은 모양(오류와 .cause 둘 다).
export function isCheckViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof Error)) return false;

  const candidates = [asPgErrorShape(error), asPgErrorShape(error.cause)];
  return candidates.some((candidate) => candidate?.code === "23514" && candidate?.constraint === constraint);
}

// Phase 13 /review R3 — 감싼 오류(예: PnlSnapshotError)의 원인 사슬(.cause)을 로그 칸으로. 이름은 사슬 맨 끝 오류의 클래스 이름,
// code · constraint는 사슬에서 처음 나오는 pg 오류 것. 메시지는 pg 오류 · drizzle 질의 오류(SQL · 매개변수 — 금액이 든다)가 아닌
// 우리 오류일 때만 싣는다(값 글자를 로그에 남기지 않는다). 원인이 없으면 빈 객체.
export type CauseLogFields = { causeName?: string; causeCode?: string; causeConstraint?: string; causeMessage?: string };

export function causeLogFields(error: unknown): CauseLogFields {
  const chain: object[] = [];
  for (let current = asPgErrorShape(error) ? (error as { cause?: unknown }).cause : undefined; ; current = (current as { cause?: unknown }).cause) {
    const shape = asPgErrorShape(current);
    if (!shape || chain.includes(shape) || chain.length >= 10) break;
    chain.push(shape);
  }
  const root = chain.at(-1);
  if (!root) return {};
  const pg = chain.find((item): item is { code: string; constraint?: unknown } => typeof (item as PgErrorShape).code === "string");
  const carriesQuery = chain.some((item) => "params" in item || "query" in item);
  return {
    causeName: root.constructor.name,
    ...(pg ? { causeCode: pg.code } : {}),
    ...(pg && typeof pg.constraint === "string" ? { causeConstraint: pg.constraint } : {}),
    ...(!pg && !carriesQuery && root instanceof Error ? { causeMessage: root.message } : {}),
  };
}
