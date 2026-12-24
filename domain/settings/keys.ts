import { z } from "zod";
import { env } from "@/lib/env";
import type { SettingDef } from "@/domain/settings/registry";
import { ALWAYS_ON_ACTION_TYPES, CORE_ACTION_TYPES, type CoreActionType } from "@/domain/action-log/record";
import { normalizeContactPhone } from "@/domain/certs/format";
import { CARD_USAGE_NUMBER_MARK } from "@/domain/document-numbering/marks";
import { FUND_DIVISION_SETTING_KEY } from "@/domain/permissions/fund-scope";

// ROADMAP Phase 3 성공 기준 4가 열거한 키의 정본. 각 항목이 namespace(설정
// 화면 섹션)·label(짧은 이름)·hint(한 문장, 최대 한 줄)·schema(범위·타입만,
// 반올림 없음)·kind(historized|simple)를 갖는다.

// ── 지금 읽히는 키 (예외 표시 없음) ─────────────────────────────────────

// 로그인 잠금 — domain/auth/lockout.ts의 lockoutConfig()가 환경 변수 대신
// 이 두 키를 읽는다. 환경 변수는 이 default의 출처로만 남는다.
// 07-08(D-723 · U4): 범위 횟수 3~10 · 시간 1~60분. 범위를 좁혀도 범위 밖 옛 저장값 때문에 로그인 판정이 깨지지 않게
// readInvalidAsDefault로 읽기는 기본값으로 대체한다(C-P1-2) — 저장 검사만 새 범위를 따른다.
const integerInRange = (min: number, max: number) =>
  z.coerce
    .number()
    .int()
    .refine((value) => value >= min && value <= max, { message: `범위 ${min}~${max} · 다시 입력` });

export const AUTH_LOCKOUT_THRESHOLD: SettingDef<number> = {
  key: "auth.lockout.threshold",
  kind: "simple",
  schema: integerInRange(3, 10),
  label: "잠금 횟수",
  hint: "3~10",
  namespace: "로그인 잠금",
  default: env.LOCKOUT_THRESHOLD,
  readInvalidAsDefault: true,
};

export const AUTH_LOCKOUT_WINDOW_MINUTES: SettingDef<number> = {
  key: "auth.lockout.window_minutes",
  kind: "simple",
  schema: integerInRange(1, 60),
  label: "잠금 시간",
  hint: "1~60분",
  namespace: "로그인 잠금",
  default: env.LOCKOUT_WINDOW_MINUTES,
  readInvalidAsDefault: true,
};

// 로그인 속도 제한 최대치(RATE_LIMIT_LOGIN_MAX)는 등록하지 않는다(planner
// 결정) — lib/auth.ts:57이 better-auth rateLimit.customRules에 부팅 시
// 한 번 싣는 값이라 런타임 레지스트리에 등록하면 화면에 보이지만 효력이
// 없는 손잡이가 된다. 그 값은 환경 변수로 남는다.

// action_log.optional_types — ADMN-10의 "어떤 행동을 핵심으로 남길지
// 설정에서 고른다". 끌 수 없는 종류(ALWAYS_ON_ACTION_TYPES)는 이 키의
// 선택지에서 제외한다 — zod enum 자체가 그 값을 받으면 거부한다.
const OPTIONAL_ACTION_TYPES = CORE_ACTION_TYPES.filter(
  (type): type is CoreActionType => !(ALWAYS_ON_ACTION_TYPES as readonly string[]).includes(type),
);

export const ACTION_LOG_OPTIONAL_TYPES: SettingDef<CoreActionType[]> = {
  key: "action_log.optional_types",
  kind: "simple",
  // 끌 수 없는 종류로 옮겨진 값(41010c13의 permission_change 등)이 예전 저장값에 남아 있으면 읽기 ·
  // 저장 · 가져오기에서 그 값만 뺀다(사용자 결정 2026-10-09 「읽을 때 빼기」) — 통째로 거부하면 행동 로그
  // 판정이 전부 켬으로 떨어지고 설정 화면이 저장된 선택 대신 기본값을 보인다. 모르는 값은 그대로 거부한다.
  schema: z.preprocess(
    (raw) => (Array.isArray(raw) ? raw.filter((type) => !(ALWAYS_ON_ACTION_TYPES as readonly unknown[]).includes(type)) : raw),
    z.array(z.enum(OPTIONAL_ACTION_TYPES as [CoreActionType, ...CoreActionType[]])),
  ),
  label: "기록할 행동 종류",
  hint: "여기서 고른 종류만 행동 로그에 남습니다(핵심 로그는 항상 켜져 있어 목록에 없습니다).",
  namespace: "행동 로그",
  default: [...OPTIONAL_ACTION_TYPES],
};

// ── 뒤 페이즈가 읽는 키 (readBy 표시 있음) ──────────────────────────────

// 세율은 소수 넷째 자리까지 — 계산은 rateToBp로 bp 정수(×10,000)로 바꿔 쓰므로 그 변환이 정확한 값만 받는다.
// 넷째 자리로 적은 값을 다시 읽어 같은 double이면 통과(0.088은 통과, 0.99999999999999는 거부). 허용 오차를 두면
// 저장은 통과하고 계산이 거부하는 값이 생긴다. multipleOf(0.0001)는 부동소수 오차로 0.088을 거부해 쓰지 않는다.
const atMostFourDecimals = (value: number) => Number(value.toFixed(4)) === value;
const RATE_PRECISION_MESSAGE = { message: "소수 넷째 자리까지만 가능 · 값 확인" };

export const TAX_VAT_RATE: SettingDef<number> = {
  key: "tax.vat.rate",
  kind: "historized",
  schema: z.coerce.number().min(0).max(1).refine(atMostFourDecimals, RATE_PRECISION_MESSAGE),
  label: "부가세율",
  hint: "적용 시작일부터 이 비율로 부가세를 계산합니다.",
  namespace: "세율",
  default: 0.1,
};

export const TAX_WITHHOLDING_BUSINESS_INCOME_RATE: SettingDef<number> = {
  key: "tax.withholding.business_income.rate",
  kind: "historized",
  schema: z.coerce.number().min(0).max(1).refine(atMostFourDecimals, RATE_PRECISION_MESSAGE),
  label: "사업소득 원천징수율",
  hint: "사업소득 지급액에서 이 비율만큼 원천징수합니다.",
  namespace: "세율",
  default: 0.033,
};

export const TAX_COMPANY_BORNE_RATE: SettingDef<number> = {
  key: "tax.company_borne.rate",
  kind: "historized",
  // gross-up은 공급가액 / (1 − 세율)이라 1은 0 나누기다(05-06 돈 검토 m5).
  schema: z.coerce.number().min(0).lt(1).refine(atMostFourDecimals, RATE_PRECISION_MESSAGE),
  label: "회사 대납 세율",
  hint: "회사가 대신 부담하는 세금의 비율입니다.",
  namespace: "세율",
  // 05-06 사용자 결정 2026-09-26 #7 — 회사 대납 22% · gross-up이 기본값.
  default: 0.22,
};

export const TAX_COMPANY_BORNE_METHOD_VALUES = ["flat", "gross_up"] as const;
export type TaxCompanyBorneMethod = (typeof TAX_COMPANY_BORNE_METHOD_VALUES)[number];

export const TAX_COMPANY_BORNE_METHOD: SettingDef<TaxCompanyBorneMethod> = {
  key: "tax.company_borne.method",
  kind: "historized",
  schema: z.enum(TAX_COMPANY_BORNE_METHOD_VALUES),
  label: "회사 대납 계산 방식",
  hint: "단순 비율(flat) 또는 gross-up 중 하나를 고릅니다.",
  namespace: "세율",
  default: "gross_up",
};

// 06.5 D-6501 · 카드 ① · 카드 ⓪(사용자 카드 10/13 23:29 · 23:30 KST): 경품 기타소득 과세최저한 — 시가 5만원 이하 면제(프로젝트 지침 §7 ·
// REPORT.md §9 D1), 시가 = 세전 금액(공급가 ÷ (1 − 세율), 옛 O: server/src/withholding.ts:194-206과 같다), 한 사람 몫(UI-SPEC V15).
export const TAX_COMPANY_BORNE_EXEMPT_THRESHOLD: SettingDef<number> = {
  key: "tax.company_borne.exempt_threshold",
  kind: "historized",
  schema: z.coerce.number().int().min(0),
  label: "회사 대납 면제 기준(1인 세전 금액)",
  hint: "1인 몫 세전 금액이 이 금액 이하면 대납 세금을 붙이지 않습니다.",
  namespace: "세율",
  default: 50000,
};

// 06.5 D-6501에서 지운 키 — 옛 설정 내보내기 파일을 가져올 때 막지 않고 건너뛴다. DB에 남은 이력 행은 화면 · 내보내기가
// SETTING_DEFS만 돌아 읽히지 않는다.
export const RETIRED_SETTING_KEYS: readonly string[] = ["tax.withholding.other_income.rate", "tax.withholding.other_income.exempt_threshold"];

// 규칙 종류별 적용 기준일(Eng OV-5) — 이 설정은 "어느 날짜 필드를 기준으로
// 삼는지"만 담고, 미지급 시 지급 예정일로 넘어가는 등의 대체 규칙은 Phase 4의
// 금액 모듈이 구현한다(경계: 03-RESEARCH.md §5).
export const TAX_BASIS_DATE_VALUES = ["payment_date", "evidence_date", "issue_date", "document_date"] as const;
export type TaxBasisDate = (typeof TAX_BASIS_DATE_VALUES)[number];

export const TAX_BASIS_DATE_WITHHOLDING: SettingDef<TaxBasisDate> = {
  key: "tax.basis_date.withholding",
  kind: "simple",
  schema: z.enum(TAX_BASIS_DATE_VALUES),
  label: "원천징수 적용 기준일",
  hint: "지급일(미지급이면 지급 예정일)을 기준으로 세율을 조회합니다.",
  namespace: "세율",
  default: "payment_date",
};

export const TAX_BASIS_DATE_VAT: SettingDef<TaxBasisDate> = {
  key: "tax.basis_date.vat",
  kind: "simple",
  schema: z.enum(TAX_BASIS_DATE_VALUES),
  label: "부가세 적용 기준일",
  hint: "증빙일(없으면 작성일)을 기준으로 세율을 조회합니다.",
  namespace: "세율",
  default: "evidence_date",
};

export const TAX_ROUNDING_VAT_UNIT: SettingDef<number> = {
  key: "tax.rounding.vat_unit",
  kind: "simple",
  // 07.1-03 PX3(Q8) — 계산(RoundingUnit)이 받는 1 · 10만. pipe · union이면 설정 화면 칸이 문자열 칸이 된다(E-P2-10).
  schema: z.coerce.number().int().refine((v) => v === 1 || v === 10, { message: "1 또는 10 · 다시 입력" }),
  label: "부가세 절사 단위(원)",
  hint: "이 단위 미만은 절사합니다.",
  namespace: "절사",
  default: 1,
};

export const TAX_ROUNDING_WITHHOLDING_UNIT: SettingDef<number> = {
  key: "tax.rounding.withholding_unit",
  kind: "simple",
  // 07.1-03 PX3(Q8) — 계산(RoundingUnit)이 받는 1 · 10만. pipe · union이면 설정 화면 칸이 문자열 칸이 된다(E-P2-10).
  schema: z.coerce.number().int().refine((v) => v === 1 || v === 10, { message: "1 또는 10 · 다시 입력" }),
  label: "원천징수 절사 단위(원)",
  hint: "이 단위 미만은 절사합니다.",
  namespace: "절사",
  default: 10,
};

export const TAX_ROUNDING_MIN_WITHHOLDING: SettingDef<number> = {
  key: "tax.rounding.min_withholding",
  kind: "simple",
  schema: z.coerce.number().int().min(0),
  label: "최소 징수액(원)",
  hint: "이 금액 미만이면 원천징수하지 않습니다.",
  namespace: "절사",
  default: 0,
};

// 04-02 Task 1 ③(D-71) — 통화별 최근 환율. 실제 환율은 견적 줄·매출 각
// 행에 저장되므로 이 키는 새 외화 줄의 환율 칸 기본값일 뿐이다(정본이
// 아니다). KRW는 키를 만들지 않는다 — 환율 1로 고정(domain/money/currency.ts).
export const FX_RECENT_RATE_USD: SettingDef<number> = {
  key: "fx.recent_rate.USD",
  kind: "simple",
  schema: z.coerce.number().positive(),
  label: "USD 최근 환율",
  hint: "새 외화 줄의 환율 칸 기본값입니다 — 환율을 적은 저장마다 갱신됩니다.",
  namespace: "환율",
  numberKind: "fxRate",
  default: 1300,
};

// 04-26(D-86 · S4) — 한 차수에 둘 수 있는 견적 줄 수. 보관된 줄은 빼고 조정·견적 외 비용·취소 줄은 센다.
// 서버 게이트 quote.line-cap과 견적 표(「줄 추가」·키·붙여넣기)가 같은 값을 쓴다 — 상한은 줄을 더할 때만 막는다.
// 기본값은 여러 줄 지출결의 액션의 입력 상한도 정한다(app/(app)/expenses/actions.ts — 05-08 검토 #5).
export const QUOTE_LINE_MAX_PER_REVISION_DEFAULT = 300;
export const QUOTE_LINE_MAX_PER_REVISION: SettingDef<number> = {
  key: "quote_line.max_per_revision",
  kind: "simple",
  schema: z.coerce.number().int().min(1),
  label: "차수당 견적 줄 상한",
  hint: "한 차수에 둘 수 있는 견적 줄 수를 정합니다(조정·취소 줄 포함).",
  namespace: "견적 표",
  default: QUOTE_LINE_MAX_PER_REVISION_DEFAULT,
};

// 완료 처리 강행 허용 — 점검 항목별 boolean 셋(03-CONTEXT.md Claude's
// Discretion: on/off 하나가 아니라 점검 항목별로 넉넉하게).
export const PROJECT_FORCE_COMPLETE_ALLOW_OPEN_EXPENSES: SettingDef<boolean> = {
  key: "project.force_complete.allow_open_expenses",
  kind: "simple",
  schema: z.boolean(),
  label: "미결 지출결의가 있어도 완료 처리 허용",
  hint: "켜면 미결 지출결의가 있어도 프로젝트를 완료 처리할 수 있습니다.",
  namespace: "완료 처리 강행",
  default: false,
};

export const PROJECT_FORCE_COMPLETE_ALLOW_UNMATCHED_ESTIMATE_LINES: SettingDef<boolean> = {
  key: "project.force_complete.allow_unmatched_estimate_lines",
  kind: "simple",
  schema: z.boolean(),
  label: "미매칭 견적 줄이 있어도 완료 처리 허용",
  hint: "켜면 지출결의에 매칭되지 않은 견적 줄이 있어도 완료 처리할 수 있습니다.",
  namespace: "완료 처리 강행",
  default: false,
};

export const PROJECT_FORCE_COMPLETE_ALLOW_MISSING_REVENUE: SettingDef<boolean> = {
  key: "project.force_complete.allow_missing_revenue",
  kind: "simple",
  schema: z.boolean(),
  label: "매출 미입력이어도 완료 처리 허용",
  hint: "켜면 매출이 입력되지 않아도 프로젝트를 완료 처리할 수 있습니다.",
  namespace: "완료 처리 강행",
  default: false,
};

// 04-14(D-43 · ROADMAP 기준 3) — 고객 승인 게이트(`quote.customer-approval`). 끄면 현재 차수가 미승인이어도
// 지출결의를 올린다. Phase 5 지출결의가 읽는다.
export const PROJECT_CUSTOMER_APPROVAL_GATE: SettingDef<boolean> = {
  key: "project.customer_approval_gate",
  kind: "simple",
  schema: z.boolean(),
  label: "고객 승인 게이트",
  hint: "끄면 고객 승인 전 차수에서도 지출결의·구매 요청을 올릴 수 있습니다.",
  namespace: "프로젝트",
  default: true,
};

// 04-05(ADMN-09) — 프로젝트 문서 번호 서식. 문서 종류별 키 묶음(Claude
// 재량 항목, `domain/document-numbering/index.ts` 머리 주석에 근거 셋
// 기록) — 접두어·연도 자릿수·순번 자릿수·구분자·순번 시작값 다섯 다
// 단순값이다(서식을 바꿔도 이미 매긴 번호는 그대로라 과거 시점 조회가
// 필요 없다). 기본값은 `docs/inputs/phase-04-project-quote.md` §5가
// 확정한 프로젝트 서식(`26001` — 접두어 없음·연도 뒤 2자리·순번 3자리·
// 구분자 없음·순번 1부터)과 정확히 같다. 지출결의·연차·카드·구매 요청
// 서식 키는 그 문서가 생기는 페이즈가 `document_number.<종류>.*` 같은
// 형태로 이 파일에 더한다.
export const DOCUMENT_NUMBER_PROJECT_PREFIX: SettingDef<string> = {
  key: "document_number.project.prefix",
  kind: "simple",
  schema: z.string(),
  label: "프로젝트 번호 접두어",
  hint: "번호 맨 앞에 붙는 문자열입니다(기본값은 없음).",
  namespace: "문서 번호",
  default: "",
};

export const DOCUMENT_NUMBER_PROJECT_YEAR_DIGITS: SettingDef<number> = {
  key: "document_number.project.year_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1).max(4),
  label: "프로젝트 번호 연도 자릿수",
  hint: "연도를 뒤에서부터 이 자릿수만큼 씁니다(기본 2 → 26).",
  namespace: "문서 번호",
  default: 2,
};

export const DOCUMENT_NUMBER_PROJECT_SEQ_DIGITS: SettingDef<number> = {
  key: "document_number.project.seq_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1),
  label: "프로젝트 번호 순번 자릿수",
  hint: "순번을 이 자릿수만큼 0으로 채웁니다(넘치면 자릿수가 늘어나고 잘리지 않습니다).",
  namespace: "문서 번호",
  default: 3,
};

// 기본값이 빈 문자열이다 — 확정된 프로젝트 서식(`26001`)이 연도와 순번
// 사이에 구분자를 두지 않는다. 허용 값은 빈 문자열 또는 `-` `_` `.` `/`
// 중 한 글자뿐이고, 그 밖의 문자·두 글자 이상·공백은 저장·가져오기 전에
// 거부된다(T-04-31, PR #104 사용자 결정). z.enum이 아니라 문자열 + 정규식인
// 이유: enum이면 설정 화면 입력이 선택 목록으로 바뀐다.
// 읽기에서는 허용 밖 저장값을 기본값(빈 값)으로 대체하고 log.error를 남겨 번호 채번이
// 막히지 않는다(PR #104 /review 2차 A(2), 사용자 2026-09-30).
export const DOCUMENT_NUMBER_PROJECT_SEPARATOR: SettingDef<string> = {
  key: "document_number.project.separator",
  kind: "simple",
  schema: z.string().regex(/^[-_./]?$/),
  label: "프로젝트 번호 구분자",
  hint: "빈칸 또는 - _ . / 중 한 글자",
  namespace: "문서 번호",
  default: "",
  readInvalidAsDefault: true,
};

export const DOCUMENT_NUMBER_PROJECT_SEQ_START: SettingDef<number> = {
  key: "document_number.project.seq_start",
  kind: "simple",
  schema: z.coerce.number().int().min(0),
  label: "프로젝트 번호 순번 시작값",
  hint: "연도가 바뀌어 순번이 다시 시작할 때의 첫 값입니다(기본 1).",
  namespace: "문서 번호",
  default: 1,
};

// 04.3-02(규약 C1) — 확인증 기능의 두 번째 게이트(설정). 환경 게이트
// CERT_FEATURE_ALLOWED가 "true"일 때만 SETTING_DEFS에 실린다(아래 참고) —
// 환경 게이트가 꺼져 있으면 이 키는 설정 화면에 줄이 없고
// setSimpleSettingAction이 등록되지 않은 키로 거부한다. 프로덕션 배포는
// Phase 11 전까지 CERT_FEATURE_ALLOWED를 두지 않는다(D-1107).
export const CERT_ENABLED: SettingDef<boolean> = {
  key: "cert.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "확인증 기능 사용",
  hint: "환경 게이트가 켜져 있을 때만 이 설정으로 확인증 기능을 켤 수 있습니다.",
  namespace: "확인증",
  default: false,
};

// 04.3-02 Task 2 ④ — 규약 C1의 나머지 여덟 키(환경 게이트·cert.enabled는
// Task 1이 이미 등록). 링크 만료 시간·보존 연수·행사별 문의 전화 사본
// 기본값·확인증 번호 서식 다섯. 이 여덟 키는 전부 이 태스크의 코드
// (수령자 제출 · allocateDocumentNumber · 04.3-10 QR 생성)가 읽는다
// (registry-coverage).
export const CERT_LINK_EXPIRE_HOURS: SettingDef<number> = {
  key: "cert.link.expire_hours",
  kind: "simple",
  schema: z.coerce.number().int().min(1).max(720),
  label: "확인증 링크 유효 시간(시간)",
  hint: "링크는 당첨일 00:00에 열리고 · 당첨일 00:00과 QR 생성 가운데 늦은 때부터 이 시간이 지나면 링크가 닫힙니다.",
  namespace: "확인증",
  default: 72,
};

export const CERT_RETENTION_YEARS: SettingDef<number> = {
  key: "cert.retention.years",
  kind: "simple",
  schema: z.coerce.number().int().min(1).max(20),
  label: "확인증 보존 연수",
  hint: "제출된 확인증의 개인정보를 이 연수만큼 보존한 뒤 파기합니다.",
  namespace: "확인증",
  default: 5,
};

// 문의 전화는 당첨자 전화(normalizePhone)와 계약이 다르다 — 지역번호·
// 대표번호도 받는다(normalizeContactPhone). 빈 문자열은 허용하되(비우면
// 새 행사만 못 만든다, UI-SPEC A12) 값이 있으면 형식을 검증해 숫자만
// 저장한다.
export const CERT_CONTACT_PHONE: SettingDef<string> = {
  key: "cert.contact_phone",
  kind: "simple",
  schema: z.string().transform((value, ctx) => {
    if (value === "") return "";
    const normalized = normalizeContactPhone(value);
    if (normalized === null) {
      ctx.addIssue({ code: "custom", message: "전화번호 형식이 아닙니다 · 02-1234-5678처럼 적어 주세요" });
      return z.NEVER;
    }
    return normalized;
  }),
  label: "수령자 문의 전화",
  hint: "확인증 화면에 보일 문의 전화번호입니다(행사를 만들 때 이 값이 그 행사에 복사됩니다).",
  namespace: "확인증",
  default: "",
};

// 04.3-07 — 개인정보취급자 비활동 만료. 확인증 개인정보 경로(I4 · 전체 보기 · 정정 · 인쇄)의 마지막 활동 뒤 —
// 그 세션에 활동이 아직 없으면 로그인 뒤 — 이 분이 지나면 세션을 끊는다.
// 04.3-14 사용자 결정 ③ — 기본 30분 · 범위 10~30(안전성 확보조치 기준 무입력 자동 차단).
export const CERT_PRIVACY_IDLE_MINUTES: SettingDef<number> = {
  key: "cert.privacy.idle_minutes",
  kind: "simple",
  schema: z.coerce.number().int().min(10).max(30),
  label: "개인정보취급자 비활동 만료(분)",
  hint: "확인증 개인정보 화면에서 이 시간(분) 동안 활동이 없거나 로그인한 지 이 시간이 지난 뒤 처음 열면 로그인을 다시 요구합니다.",
  namespace: "확인증",
  default: 30,
};

export const DOCUMENT_NUMBER_CERT_PREFIX: SettingDef<string> = {
  key: "document_number.cert.prefix",
  kind: "simple",
  schema: z.string(),
  label: "확인증 번호 접두어",
  hint: "번호 맨 앞에 붙는 문자열입니다(기본 CERT-).",
  namespace: "문서 번호",
  default: "CERT-",
};

export const DOCUMENT_NUMBER_CERT_YEAR_DIGITS: SettingDef<number> = {
  key: "document_number.cert.year_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1).max(4),
  label: "확인증 번호 연도 자릿수",
  hint: "연도를 뒤에서부터 이 자릿수만큼 씁니다(기본 4 → 2026).",
  namespace: "문서 번호",
  default: 4,
};

export const DOCUMENT_NUMBER_CERT_SEQ_DIGITS: SettingDef<number> = {
  key: "document_number.cert.seq_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1),
  label: "확인증 번호 순번 자릿수",
  hint: "순번을 이 자릿수만큼 0으로 채웁니다(넘치면 자릿수가 늘어나고 잘리지 않습니다).",
  namespace: "문서 번호",
  default: 4,
};

export const DOCUMENT_NUMBER_CERT_SEPARATOR: SettingDef<string> = {
  key: "document_number.cert.separator",
  kind: "simple",
  schema: z.string(),
  label: "확인증 번호 구분자",
  hint: "연도와 순번 사이에 넣을 문자입니다(기본 -).",
  namespace: "문서 번호",
  default: "-",
};

export const DOCUMENT_NUMBER_CERT_SEQ_START: SettingDef<number> = {
  key: "document_number.cert.seq_start",
  kind: "simple",
  schema: z.coerce.number().int().min(0),
  label: "확인증 번호 순번 시작값",
  hint: "연도가 바뀌어 순번이 다시 시작할 때의 첫 값입니다(기본 1).",
  namespace: "문서 번호",
  default: 1,
};

// Phase 04.2(D-4202): tick 한 번이 새로 만드는 알림 수의 상한. 최대 5,000 —
// 삽입 한 문장의 바인드 인자가 행마다 7개라 35,000 < PostgreSQL 한도 65,535.
export const NOTIFY_TICK_BATCH_MAX: SettingDef<number> = {
  key: "notify.tick.batch_max",
  kind: "simple",
  schema: z.coerce.number().int().min(1).max(5000),
  label: "알림 발송 건수 상한",
  hint: "한 번의 알림 발송에서 새로 만드는 알림 수의 상한입니다. 한 사람의 이메일은 그 사람의 알림이 다 만들어진 뒤 한 통으로 갑니다.",
  namespace: "알림 발송",
  default: 200,
};

// 등록 키 전부를 순회할 수 있게 하나의 배열로 모은다 — 설정 화면·내보내기·
// 미사용 키 검출이 이 배열 하나만 본다. 값 타입이 키마다 달라 SettingDef<T>의
// 제네릭 T를 소거한다(unknown으로 widen) — 런타임 동작은 각 키의
// def.schema/def.kind가 결정하므로 여기서 타입 정보를 잃어도 안전하다.
export const SETTING_DEFS: SettingDef<unknown>[] = [
  AUTH_LOCKOUT_THRESHOLD,
  AUTH_LOCKOUT_WINDOW_MINUTES,
  ACTION_LOG_OPTIONAL_TYPES,
  TAX_VAT_RATE,
  TAX_WITHHOLDING_BUSINESS_INCOME_RATE,
  TAX_COMPANY_BORNE_RATE,
  TAX_COMPANY_BORNE_METHOD,
  TAX_COMPANY_BORNE_EXEMPT_THRESHOLD,
  TAX_BASIS_DATE_WITHHOLDING,
  TAX_BASIS_DATE_VAT,
  TAX_ROUNDING_VAT_UNIT,
  TAX_ROUNDING_WITHHOLDING_UNIT,
  TAX_ROUNDING_MIN_WITHHOLDING,
  FX_RECENT_RATE_USD,
  QUOTE_LINE_MAX_PER_REVISION,
  DOCUMENT_NUMBER_PROJECT_PREFIX,
  DOCUMENT_NUMBER_PROJECT_YEAR_DIGITS,
  DOCUMENT_NUMBER_PROJECT_SEQ_DIGITS,
  DOCUMENT_NUMBER_PROJECT_SEPARATOR,
  DOCUMENT_NUMBER_PROJECT_SEQ_START,
  PROJECT_FORCE_COMPLETE_ALLOW_OPEN_EXPENSES,
  PROJECT_FORCE_COMPLETE_ALLOW_UNMATCHED_ESTIMATE_LINES,
  PROJECT_FORCE_COMPLETE_ALLOW_MISSING_REVENUE,
  PROJECT_CUSTOMER_APPROVAL_GATE,
  ...(env.CERT_FEATURE_ALLOWED === "true" ? [CERT_ENABLED] : []),
  CERT_LINK_EXPIRE_HOURS,
  CERT_RETENTION_YEARS,
  CERT_CONTACT_PHONE,
  CERT_PRIVACY_IDLE_MINUTES,
  DOCUMENT_NUMBER_CERT_PREFIX,
  DOCUMENT_NUMBER_CERT_YEAR_DIGITS,
  DOCUMENT_NUMBER_CERT_SEQ_DIGITS,
  DOCUMENT_NUMBER_CERT_SEPARATOR,
  DOCUMENT_NUMBER_CERT_SEQ_START,
  NOTIFY_TICK_BATCH_MAX,
];


// ── 04.1 연차 결재선(ADMN-04 결재 부분) · 연차 문서 번호 ─────────────────
// 결재선은 JSON 한 개가 아니라 필드 단위 키 17개다(자기 승인 1 + 4단 × 사용 ·
// 담당 계급 · 조직 범위 · 특정 부서). 기본값: 1단 팀장 × 기안자 팀 · 2단 본부
// 책임자 × 기안자 본부 · 3단 계급 무관 × 특정 부서(경영관리본부 — 시드가
// 채운다, 기본값 없음) · 4단 대표 × 전사, 넷 다 사용, 자기 승인 = 건너뜀.
// 제출은 이 17키를 SELECT 한 문장으로 읽는다(domain/leave — getSimpleSettingValues).
// 04.1-04는 이 파일을 고치지 않으므로 라벨 · 힌트 · 선택지 라벨은 여기가 최종형이다.
export const APPROVAL_SELF_APPROVAL_VALUES = ["skip", "self_approve"] as const;
export type ApprovalSelfApprovalValue = (typeof APPROVAL_SELF_APPROVAL_VALUES)[number];
export const APPROVAL_ROUTE_SCOPE_VALUES = ["drafter_team", "drafter_org_unit", "company", "org_unit"] as const;
export type ApprovalRouteScopeValue = (typeof APPROVAL_ROUTE_SCOPE_VALUES)[number];
// 06.2(D-6215): 행사 담당 팀은 지출결의 결재선에만 — 연차 · 정산은 APPROVAL_ROUTE_SCOPE_VALUES 4값(행사에 안 매인 문서,
// 260907 `O: server/src/expenses.ts:1021-1022`). 순서는 설정 화면 select 순서(UI-SPEC S5).
export const EXPENSE_ROUTE_SCOPE_VALUES = ["drafter_team", "project_team", "drafter_org_unit", "company", "org_unit"] as const;
export type ExpenseRouteScopeValue = (typeof EXPENSE_ROUTE_SCOPE_VALUES)[number];

// "" = 특정 부서 없음(그 단계는 빈 자리). 그 밖은 uuid만 — 비uuid가 저장되면
// 제출의 scope_target_id(uuid) INSERT가 22P02로 실패한다(B-NEW02).
const ROUTE_ORG_UNIT_ID_SCHEMA = z.union([z.literal(""), z.string().uuid()]);
const ROUTE_NAMESPACE = "연차 결재선";

export const APPROVAL_ROUTE_LEAVE_SELF_APPROVAL: SettingDef<ApprovalSelfApprovalValue> = {
  key: "approval_route.leave.self_approval",
  kind: "simple",
  schema: z.enum(APPROVAL_SELF_APPROVAL_VALUES),
  label: "자기 승인",
  hint: "기안자가 그 단계 담당일 때",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { skip: "건너뜀", self_approve: "본인 승인" },
  default: "skip",
};

export const APPROVAL_ROUTE_LEAVE_STEP1_ENABLED: SettingDef<boolean> = {
  key: "approval_route.leave.step1.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "1단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: ROUTE_NAMESPACE,
  default: true,
};

export const APPROVAL_ROUTE_LEAVE_STEP1_ROLE_ID: SettingDef<string> = {
  key: "approval_route.leave.step1.role_id",
  kind: "simple",
  schema: z.string(),
  label: "1단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-team-lead",
};

export const APPROVAL_ROUTE_LEAVE_STEP1_SCOPE: SettingDef<ApprovalRouteScopeValue> = {
  key: "approval_route.leave.step1.scope",
  kind: "simple",
  schema: z.enum(APPROVAL_ROUTE_SCOPE_VALUES),
  label: "1단 조직 범위",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "drafter_team",
};

export const APPROVAL_ROUTE_LEAVE_STEP1_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.leave.step1.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "1단 특정 부서",
  namespace: ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
  default: "",
};

export const APPROVAL_ROUTE_LEAVE_STEP2_ENABLED: SettingDef<boolean> = {
  key: "approval_route.leave.step2.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "2단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: ROUTE_NAMESPACE,
  default: true,
};

export const APPROVAL_ROUTE_LEAVE_STEP2_ROLE_ID: SettingDef<string> = {
  key: "approval_route.leave.step2.role_id",
  kind: "simple",
  schema: z.string(),
  label: "2단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-division-head",
};

export const APPROVAL_ROUTE_LEAVE_STEP2_SCOPE: SettingDef<ApprovalRouteScopeValue> = {
  key: "approval_route.leave.step2.scope",
  kind: "simple",
  schema: z.enum(APPROVAL_ROUTE_SCOPE_VALUES),
  label: "2단 조직 범위",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "drafter_org_unit",
};

export const APPROVAL_ROUTE_LEAVE_STEP2_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.leave.step2.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "2단 특정 부서",
  namespace: ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
  default: "",
};

export const APPROVAL_ROUTE_LEAVE_STEP3_ENABLED: SettingDef<boolean> = {
  key: "approval_route.leave.step3.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "3단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: ROUTE_NAMESPACE,
  default: true,
};

// 07.3-02(D-7306): ③단 「경영관리」 담당 = 본부 책임자 — 경영관리 실무는 결재 후보가 아니다.
export const APPROVAL_ROUTE_LEAVE_STEP3_ROLE_ID: SettingDef<string> = {
  key: "approval_route.leave.step3.role_id",
  kind: "simple",
  schema: z.string(),
  label: "3단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-division-head",
};

export const APPROVAL_ROUTE_LEAVE_STEP3_SCOPE: SettingDef<ApprovalRouteScopeValue> = {
  key: "approval_route.leave.step3.scope",
  kind: "simple",
  schema: z.enum(APPROVAL_ROUTE_SCOPE_VALUES),
  label: "3단 조직 범위",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "org_unit",
};

export const APPROVAL_ROUTE_LEAVE_STEP3_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.leave.step3.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "3단 특정 부서",
  namespace: ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
};

export const APPROVAL_ROUTE_LEAVE_STEP4_ENABLED: SettingDef<boolean> = {
  key: "approval_route.leave.step4.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "4단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: ROUTE_NAMESPACE,
  default: true,
};

export const APPROVAL_ROUTE_LEAVE_STEP4_ROLE_ID: SettingDef<string> = {
  key: "approval_route.leave.step4.role_id",
  kind: "simple",
  schema: z.string(),
  label: "4단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-ceo",
};

export const APPROVAL_ROUTE_LEAVE_STEP4_SCOPE: SettingDef<ApprovalRouteScopeValue> = {
  key: "approval_route.leave.step4.scope",
  kind: "simple",
  schema: z.enum(APPROVAL_ROUTE_SCOPE_VALUES),
  label: "4단 조직 범위",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "company",
};

export const APPROVAL_ROUTE_LEAVE_STEP4_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.leave.step4.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "4단 특정 부서",
  namespace: ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
  default: "",
};

// 07.2-13(PU9 · D-7250 · D-7251): 반반차 · 재택 결재 단계 — 설정 슬롯 번호 ≤ 이 값인 단계만 남긴다(켜진 단계 수가 아니라
// 슬롯 번호). 기본 4 = 지금과 같음. 종일 · 반차는 이 값을 보지 않는다. 진행 중 문서는 제출 때 굳은 결재선 그대로.
// 260907은 경로 두 벌을 데이터로 뒀다(O: db/schema/010_tables.sql:478 · :520) — 경로를 복제하지 않고 숫자 하나로.
// 값은 정수 1~4(문서 번호 연도 자릿수와 같은 꼴 — 숫자 1~4 또는 글자 "1"~"4"만: 설정 화면 select가 글자 "2"로 보내도 숫자 2로 저장한다. z.coerce는 true · [2]도 받아 쓰지 않는다. preprocess(pipe)라 설정 화면 서술자는 바깥 쪽 number로 읽어 select를 그린다).
// 숫자 글자 enum은 jsonb 읽기가 JSON.parse로 숫자로 되돌려 스키마가 거부한다(drizzle mapFromDriverValue).
// 설정 화면은 optionLabels가 있는 number를 네이티브 select로 그린다(SYSTEM §7-2 · DECISIONS 2026-11-10 07.2-13).
export const APPROVAL_ROUTE_LEAVE_LIGHT_KINDS_STOP_AFTER: SettingDef<number> = {
  key: "approval_route.leave.light_kinds_stop_after",
  kind: "simple",
  schema: z.preprocess((value) => (typeof value === "string" && /^[1-4]$/.test(value) ? Number(value) : value), z.number().int().min(1).max(4)),
  label: "반반차 · 재택 결재 단계",
  namespace: ROUTE_NAMESPACE,
  optionLabels: { "1": "1단까지", "2": "2단까지", "3": "3단까지", "4": "4단까지" },
  default: 4,
};

// 연차 문서 번호(계획 가정 1 — UI-SPEC Assumptions #16): 기본 `LV26-0001`.
export const DOCUMENT_NUMBER_LEAVE_PREFIX: SettingDef<string> = {
  key: "document_number.leave.prefix",
  kind: "simple",
  schema: z.string(),
  label: "연차 번호 접두어",
  hint: "번호 맨 앞에 붙는 문자열입니다(기본 LV).",
  namespace: "문서 번호",
  default: "LV",
};

export const DOCUMENT_NUMBER_LEAVE_YEAR_DIGITS: SettingDef<number> = {
  key: "document_number.leave.year_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1).max(4),
  label: "연차 번호 연도 자릿수",
  hint: "연도를 뒤에서부터 이 자릿수만큼 씁니다(기본 2 → 26).",
  namespace: "문서 번호",
  default: 2,
};

export const DOCUMENT_NUMBER_LEAVE_SEQ_DIGITS: SettingDef<number> = {
  key: "document_number.leave.seq_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1),
  label: "연차 번호 순번 자릿수",
  hint: "순번을 이 자릿수만큼 0으로 채웁니다(넘치면 자릿수가 늘어나고 잘리지 않습니다).",
  namespace: "문서 번호",
  default: 4,
};

export const DOCUMENT_NUMBER_LEAVE_SEPARATOR: SettingDef<string> = {
  key: "document_number.leave.separator",
  kind: "simple",
  schema: z.string(),
  label: "연차 번호 구분자",
  hint: "연도와 순번 사이에 넣을 문자입니다(기본 -).",
  namespace: "문서 번호",
  default: "-",
};

export const DOCUMENT_NUMBER_LEAVE_SEQ_START: SettingDef<number> = {
  key: "document_number.leave.seq_start",
  kind: "simple",
  schema: z.coerce.number().int().min(0),
  label: "연차 번호 순번 시작값",
  hint: "연도가 바뀌어 순번이 다시 시작할 때의 첫 값입니다(기본 1).",
  namespace: "문서 번호",
  default: 1,
};

// SETTING_DEFS 선언 뒤에 덧붙이는 등록(파일 끝 덧붙이기 — 병합 충돌을 줄인다).
SETTING_DEFS.push(
  APPROVAL_ROUTE_LEAVE_SELF_APPROVAL,
  APPROVAL_ROUTE_LEAVE_STEP1_ENABLED,
  APPROVAL_ROUTE_LEAVE_STEP1_ROLE_ID,
  APPROVAL_ROUTE_LEAVE_STEP1_SCOPE,
  APPROVAL_ROUTE_LEAVE_STEP1_ORG_UNIT_ID,
  APPROVAL_ROUTE_LEAVE_STEP2_ENABLED,
  APPROVAL_ROUTE_LEAVE_STEP2_ROLE_ID,
  APPROVAL_ROUTE_LEAVE_STEP2_SCOPE,
  APPROVAL_ROUTE_LEAVE_STEP2_ORG_UNIT_ID,
  APPROVAL_ROUTE_LEAVE_STEP3_ENABLED,
  APPROVAL_ROUTE_LEAVE_STEP3_ROLE_ID,
  APPROVAL_ROUTE_LEAVE_STEP3_SCOPE,
  APPROVAL_ROUTE_LEAVE_STEP3_ORG_UNIT_ID,
  APPROVAL_ROUTE_LEAVE_STEP4_ENABLED,
  APPROVAL_ROUTE_LEAVE_STEP4_ROLE_ID,
  APPROVAL_ROUTE_LEAVE_STEP4_SCOPE,
  APPROVAL_ROUTE_LEAVE_STEP4_ORG_UNIT_ID,
  APPROVAL_ROUTE_LEAVE_LIGHT_KINDS_STOP_AFTER,
  DOCUMENT_NUMBER_LEAVE_PREFIX,
  DOCUMENT_NUMBER_LEAVE_YEAR_DIGITS,
  DOCUMENT_NUMBER_LEAVE_SEQ_DIGITS,
  DOCUMENT_NUMBER_LEAVE_SEPARATOR,
  DOCUMENT_NUMBER_LEAVE_SEQ_START,
);

// 이력형 키의 배포 시드 기본 행 날짜 — 시드(domain/seed)가 넣고, 가져오기(export.ts)가 「시드 행뿐인 키」를 알아본다.
export const SEED_HISTORIZED_EFFECTIVE_FROM = "2000-01-01";

// 04.1-03(LEAV-01 · 입력 §5): 회계연도(1월 시작) 연차 일수 — 이력형이라 값을 바꿔도 지난
// 연도 잔고가 소급해 바뀌지 않는다(잔고는 각 회계연도 1월 1일 시점 값을 읽는다). 적용 시작일
// 1월 1일 강제와 지난 연도 거부는 04.1-04 레지스트리 검증이 한다.
export const LEAVE_ANNUAL_DAYS: SettingDef<number> = {
  key: "leave.annual_days",
  kind: "historized",
  schema: z.coerce.number().int().min(0).max(366),
  label: "연차 일수",
  hint: "회계연도(1월 시작)마다 부여 · 이월 없음",
  namespace: "연차",
  default: 15,
  effectiveFromRule: "year_start",
};

SETTING_DEFS.push(LEAVE_ANNUAL_DAYS);

// quick 261004-51o(사용자 결정 2026-10-04 카드) — 프로젝트 목록 수익률 기준선(%). 이 값 미만 수익률은 목록에서
// 위험 색 글자. 기본 15. 퍼센트 정수(15 = 15%)로 저장한다. 읽는 곳: app/(app)/projects/page.tsx.
export const PROJECT_PROFIT_RATE_THRESHOLD: SettingDef<number> = {
  key: "project.profit_rate.threshold",
  kind: "simple",
  schema: z.coerce.number().int().min(0).max(100),
  label: "수익률 기준선(%)",
  hint: "프로젝트 목록에서 이 값 미만 수익률은 빨간 글자",
  namespace: "프로젝트",
  default: 15,
};

SETTING_DEFS.push(PROJECT_PROFIT_RATE_THRESHOLD);

// 07-08(D-734 · C-P2-10): 프로젝트 원가율(%) — 기본 비움(null). 비운 채 저장하면 null이고 0은 0이다(빈 입력이 0으로 저장되면
// 예산이 0이 된다). 빈 문자열 · null을 숫자 강제 변환 전에 null로 바꾼다. 0.1 단위는 첫째 자리로 적은 값을 다시 읽어 같은 double인지로
// 판정한다 — 예산 계산이 원가율을 정수(×10)로 바꿔 쓰므로 허용 오차 없이 정확한 값만 받는다(multipleOf는 부동소수 오차).
// 계산은 07-24(예산 생성)가 읽는다.
const atMostOneDecimal = (value: number) => Number(value.toFixed(1)) === value;

export const PROJECT_COST_RATE_PCT: SettingDef<number | null> = {
  key: "project.cost_rate_pct",
  kind: "simple",
  schema: z.preprocess(
    // quick 261022-cwp: 공백만 있는 문자열도 비움 — z.coerce.number()가 0으로 바꾸지 않게.
    (raw) => ((typeof raw === "string" && raw.trim() === "") || raw === null || raw === undefined ? null : raw),
    z.coerce
      .number()
      .refine((value) => value >= 0 && value <= 100 && atMostOneDecimal(value), { message: "범위 0~100 · 다시 입력" })
      .nullable(),
  ),
  label: "원가율",
  hint: "0~100",
  namespace: "프로젝트",
  unitLabel: "%",
  default: null,
};

// 07-08(D-735): 수금 예정일 = 발행일 + 이 일수. 고객별 칸은 없다(D-720). 07-22(수금 예정일 계산)가 읽는다.
export const PROJECT_COLLECTION_DUE_DAYS: SettingDef<number> = {
  key: "project.collection_due_days",
  kind: "simple",
  schema: integerInRange(1, 365),
  label: "수금 기한 일수",
  hint: "1~365",
  namespace: "프로젝트",
  unitLabel: "일",
  default: 60,
};

SETTING_DEFS.push(PROJECT_COST_RATE_PCT, PROJECT_COLLECTION_DUE_DAYS);

// ── 05-03 지출결의 결재선(EXP-01 · UI-SPEC S13) · 지출결의 문서 번호 ───────────
// 연차 결재선 17키와 같은 꼴 · 같은 라벨(namespace만 다르다). 기본값도 연차와 같은 4단이고(1단 범위만 행사 담당 팀 — 06.2 D-6216) 3단 특정 부서만
// 기본값 없음(시드가 경영관리본부로 채운다 — domain/seed/expenses.ts). 자기 승인 기본 = 본인 승인(입력 §3).
const EXPENSE_ROUTE_NAMESPACE = "지출결의 결재선";

export const APPROVAL_ROUTE_EXPENSE_SELF_APPROVAL: SettingDef<ApprovalSelfApprovalValue> = {
  key: "approval_route.expense.self_approval",
  kind: "simple",
  schema: z.enum(APPROVAL_SELF_APPROVAL_VALUES),
  label: "자기 승인",
  hint: "기안자가 그 단계 담당일 때",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  optionLabels: { skip: "건너뜀", self_approve: "본인 승인" },
  default: "self_approve",
};

export const APPROVAL_ROUTE_EXPENSE_STEP1_ENABLED: SettingDef<boolean> = {
  key: "approval_route.expense.step1.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "1단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  default: true,
};

export const APPROVAL_ROUTE_EXPENSE_STEP1_ROLE_ID: SettingDef<string> = {
  key: "approval_route.expense.step1.role_id",
  kind: "simple",
  schema: z.string(),
  label: "1단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-team-lead",
};

export const APPROVAL_ROUTE_EXPENSE_STEP1_SCOPE: SettingDef<ExpenseRouteScopeValue> = {
  key: "approval_route.expense.step1.scope",
  kind: "simple",
  schema: z.enum(EXPENSE_ROUTE_SCOPE_VALUES),
  label: "1단 조직 범위",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", project_team: "행사 담당 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  // 06.2(D-6216): 코드 기본값만 — 저장 행은 이행하지 않는다(D-6225, 06.2-11 체크포인트).
  default: "project_team",
};

export const APPROVAL_ROUTE_EXPENSE_STEP1_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.expense.step1.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "1단 특정 부서",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
  default: "",
};

export const APPROVAL_ROUTE_EXPENSE_STEP2_ENABLED: SettingDef<boolean> = {
  key: "approval_route.expense.step2.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "2단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  default: true,
};

export const APPROVAL_ROUTE_EXPENSE_STEP2_ROLE_ID: SettingDef<string> = {
  key: "approval_route.expense.step2.role_id",
  kind: "simple",
  schema: z.string(),
  label: "2단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-division-head",
};

export const APPROVAL_ROUTE_EXPENSE_STEP2_SCOPE: SettingDef<ExpenseRouteScopeValue> = {
  key: "approval_route.expense.step2.scope",
  kind: "simple",
  schema: z.enum(EXPENSE_ROUTE_SCOPE_VALUES),
  label: "2단 조직 범위",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", project_team: "행사 담당 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "drafter_org_unit",
};

export const APPROVAL_ROUTE_EXPENSE_STEP2_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.expense.step2.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "2단 특정 부서",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
  default: "",
};

export const APPROVAL_ROUTE_EXPENSE_STEP3_ENABLED: SettingDef<boolean> = {
  key: "approval_route.expense.step3.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "3단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  default: true,
};

// 07.3-02(D-7306): ③단 「경영관리」 담당 = 본부 책임자 — 경영관리 실무는 결재 후보가 아니다.
export const APPROVAL_ROUTE_EXPENSE_STEP3_ROLE_ID: SettingDef<string> = {
  key: "approval_route.expense.step3.role_id",
  kind: "simple",
  schema: z.string(),
  label: "3단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-division-head",
};

export const APPROVAL_ROUTE_EXPENSE_STEP3_SCOPE: SettingDef<ExpenseRouteScopeValue> = {
  key: "approval_route.expense.step3.scope",
  kind: "simple",
  schema: z.enum(EXPENSE_ROUTE_SCOPE_VALUES),
  label: "3단 조직 범위",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", project_team: "행사 담당 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "org_unit",
};

export const APPROVAL_ROUTE_EXPENSE_STEP3_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.expense.step3.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "3단 특정 부서",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
};

export const APPROVAL_ROUTE_EXPENSE_STEP4_ENABLED: SettingDef<boolean> = {
  key: "approval_route.expense.step4.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "4단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  default: true,
};

export const APPROVAL_ROUTE_EXPENSE_STEP4_ROLE_ID: SettingDef<string> = {
  key: "approval_route.expense.step4.role_id",
  kind: "simple",
  schema: z.string(),
  label: "4단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-ceo",
};

export const APPROVAL_ROUTE_EXPENSE_STEP4_SCOPE: SettingDef<ExpenseRouteScopeValue> = {
  key: "approval_route.expense.step4.scope",
  kind: "simple",
  schema: z.enum(EXPENSE_ROUTE_SCOPE_VALUES),
  label: "4단 조직 범위",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", project_team: "행사 담당 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "company",
};

export const APPROVAL_ROUTE_EXPENSE_STEP4_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.expense.step4.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "4단 특정 부서",
  namespace: EXPENSE_ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
  default: "",
};

// 지출결의 번호 `{프로젝트 번호}{구분자}{순번}`(사용자 결정 2026-09-26 #6) — 카운터 period = 프로젝트 번호(docs/EXPENSES.md).
// 구분자는 프로젝트 구분자와 같은 허용 값 · 같은 읽기 대체(허용 밖 저장값 → 기본값).
export const DOCUMENT_NUMBER_EXPENSE_SEPARATOR: SettingDef<string> = {
  key: "document_number.expense.separator",
  kind: "simple",
  schema: z.string().regex(/^[-_./]?$/),
  label: "지출결의 번호 구분자",
  hint: "빈칸 또는 - _ . / 중 한 글자",
  namespace: "문서 번호",
  default: "-",
  readInvalidAsDefault: true,
};

export const DOCUMENT_NUMBER_EXPENSE_SEQ_DIGITS: SettingDef<number> = {
  key: "document_number.expense.seq_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1),
  label: "지출결의 번호 순번 자릿수",
  hint: "순번을 이 자릿수만큼 0으로 채웁니다(넘치면 자릿수가 늘어나고 잘리지 않습니다).",
  namespace: "문서 번호",
  default: 4,
};

export const DOCUMENT_NUMBER_EXPENSE_SEQ_START: SettingDef<number> = {
  key: "document_number.expense.seq_start",
  kind: "simple",
  schema: z.coerce.number().int().min(0),
  label: "지출결의 번호 순번 시작값",
  hint: "프로젝트마다 순번이 시작할 때의 첫 값입니다(기본 1).",
  namespace: "문서 번호",
  default: 1,
};

SETTING_DEFS.push(
  APPROVAL_ROUTE_EXPENSE_SELF_APPROVAL,
  APPROVAL_ROUTE_EXPENSE_STEP1_ENABLED,
  APPROVAL_ROUTE_EXPENSE_STEP1_ROLE_ID,
  APPROVAL_ROUTE_EXPENSE_STEP1_SCOPE,
  APPROVAL_ROUTE_EXPENSE_STEP1_ORG_UNIT_ID,
  APPROVAL_ROUTE_EXPENSE_STEP2_ENABLED,
  APPROVAL_ROUTE_EXPENSE_STEP2_ROLE_ID,
  APPROVAL_ROUTE_EXPENSE_STEP2_SCOPE,
  APPROVAL_ROUTE_EXPENSE_STEP2_ORG_UNIT_ID,
  APPROVAL_ROUTE_EXPENSE_STEP3_ENABLED,
  APPROVAL_ROUTE_EXPENSE_STEP3_ROLE_ID,
  APPROVAL_ROUTE_EXPENSE_STEP3_SCOPE,
  APPROVAL_ROUTE_EXPENSE_STEP3_ORG_UNIT_ID,
  APPROVAL_ROUTE_EXPENSE_STEP4_ENABLED,
  APPROVAL_ROUTE_EXPENSE_STEP4_ROLE_ID,
  APPROVAL_ROUTE_EXPENSE_STEP4_SCOPE,
  APPROVAL_ROUTE_EXPENSE_STEP4_ORG_UNIT_ID,
  DOCUMENT_NUMBER_EXPENSE_SEPARATOR,
  DOCUMENT_NUMBER_EXPENSE_SEQ_DIGITS,
  DOCUMENT_NUMBER_EXPENSE_SEQ_START,
);

// 05-07 팀 비용 지출결의 번호 `T26-0001`(사용자 결정 2026-09-26 #6) — 카운터 `expense_team`, period = 제출일(서울)의 연도.
// 프로젝트 번호와 같은 서식 다섯 키(접두어 · 연도 자릿수 · 순번 자릿수 · 구분자 · 순번 시작값).
export const DOCUMENT_NUMBER_EXPENSE_TEAM_PREFIX: SettingDef<string> = {
  key: "document_number.expense_team.prefix",
  kind: "simple",
  schema: z.string(),
  label: "팀 비용 번호 접두어",
  hint: "번호 맨 앞에 붙는 문자열입니다(기본 T).",
  namespace: "문서 번호",
  default: "T",
};

export const DOCUMENT_NUMBER_EXPENSE_TEAM_YEAR_DIGITS: SettingDef<number> = {
  key: "document_number.expense_team.year_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1).max(4),
  label: "팀 비용 번호 연도 자릿수",
  hint: "연도를 뒤에서부터 이 자릿수만큼 씁니다(기본 2 → 26).",
  namespace: "문서 번호",
  default: 2,
};

export const DOCUMENT_NUMBER_EXPENSE_TEAM_SEQ_DIGITS: SettingDef<number> = {
  key: "document_number.expense_team.seq_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1),
  label: "팀 비용 번호 순번 자릿수",
  hint: "순번을 이 자릿수만큼 0으로 채웁니다(넘치면 자릿수가 늘어나고 잘리지 않습니다).",
  namespace: "문서 번호",
  default: 4,
};

export const DOCUMENT_NUMBER_EXPENSE_TEAM_SEPARATOR: SettingDef<string> = {
  key: "document_number.expense_team.separator",
  kind: "simple",
  schema: z.string(),
  label: "팀 비용 번호 구분자",
  hint: "연도와 순번 사이에 넣을 문자입니다(기본 -).",
  namespace: "문서 번호",
  default: "-",
};

export const DOCUMENT_NUMBER_EXPENSE_TEAM_SEQ_START: SettingDef<number> = {
  key: "document_number.expense_team.seq_start",
  kind: "simple",
  schema: z.coerce.number().int().min(0),
  label: "팀 비용 번호 순번 시작값",
  hint: "연도가 바뀌어 순번이 다시 시작할 때의 첫 값입니다(기본 1).",
  namespace: "문서 번호",
  default: 1,
};

SETTING_DEFS.push(
  DOCUMENT_NUMBER_EXPENSE_TEAM_PREFIX,
  DOCUMENT_NUMBER_EXPENSE_TEAM_YEAR_DIGITS,
  DOCUMENT_NUMBER_EXPENSE_TEAM_SEQ_DIGITS,
  DOCUMENT_NUMBER_EXPENSE_TEAM_SEPARATOR,
  DOCUMENT_NUMBER_EXPENSE_TEAM_SEQ_START,
);

// 05-04(EVID-01 · UI-SPEC S13): 증빙 크기 한도 — 06-02가 계획한 같은 이름을 이 페이즈가 등록한다. 첨부 영역 글자 · 크기 오류
// 문구 · 서명 PUT 주소의 크기 조건에 같이 쓰인다. 오류 문구는 명사형(DECISIONS 2026-09-26 · #87).
export const EVIDENCE_MAX_SIZE_MB: SettingDef<number> = {
  key: "evidence.max_size_mb",
  kind: "simple",
  schema: z.coerce.number().refine((value) => Number.isInteger(value) && value >= 1 && value <= 100, { message: "숫자 형식 오류 · 10처럼" }),
  label: "증빙 크기 한도",
  hint: "폰 사진은 줄여서 올림 · PDF는 원본 크기",
  namespace: "증빙",
  unitLabel: "MB",
  default: 10,
};

SETTING_DEFS.push(EVIDENCE_MAX_SIZE_MB);

// 06.1-14(E14 · RP-14): 증빙 최소 용량 — 0이면 검사 없음(260907 `expense.min_file_kb`와 같은 결). 올리기 요청이 선언 크기로 본다.
export const EVIDENCE_MIN_SIZE_KB: SettingDef<number> = {
  key: "evidence.min_size_kb",
  kind: "simple",
  schema: z.coerce.number().refine((value) => Number.isInteger(value) && value >= 0 && value <= 10_240, { message: "숫자 형식 오류 · 20처럼" }),
  label: "증빙 최소 용량",
  hint: "0이면 검사 없음",
  namespace: "증빙",
  unitLabel: "KB",
  default: 0,
};

SETTING_DEFS.push(EVIDENCE_MIN_SIZE_KB);

// 06-02 구매 요청 번호(A#3) — 프로젝트 요청 `{프로젝트 번호}{구분자}{접두어}{순번}`(기본 26001-C0001, 카운터 `purchase_request` ·
// period = 프로젝트 번호 — 지출결의 번호와 같은 꼴), 팀 비용 요청 `TC26-0001`(카운터 `purchase_request_team` · period = 연도 — 팀 비용 지출결의 번호와 같은 꼴).
// 07.1-05 PJ4 — 접두가 카드 사용 표지와 같으면 요청서 번호와 카드 사용 번호가 같은 생김새가 된다(260907 020_functions.sql:3127-3137은 대소문자 무시 같음 비교).
// 비교 · 저장 전에 앞뒤 공백을 자른다(#319 게이트). `K1`처럼 표지로 시작하는 값은 막지 않는다. refine은 읽기에도 걸리므로 두 접두 키는 readInvalidAsDefault를 단다.
const NOT_CARD_USAGE_MARK = (value: string): boolean => value.toUpperCase() !== CARD_USAGE_NUMBER_MARK.toUpperCase();
const CARD_USAGE_MARK_CLASH = "카드 사용 표지와 같음 · 다른 글자";

export const DOCUMENT_NUMBER_PURCHASE_REQUEST_PREFIX: SettingDef<string> = {
  key: "document_number.purchase_request.prefix",
  kind: "simple",
  schema: z.string().trim().refine(NOT_CARD_USAGE_MARK, CARD_USAGE_MARK_CLASH),
  label: "구매 요청 번호 접두어",
  hint: "프로젝트 번호 뒤 구분자 다음에 붙는 문자열입니다(기본 C).",
  namespace: "문서 번호",
  default: "C",
  readInvalidAsDefault: true,
};

export const DOCUMENT_NUMBER_PURCHASE_REQUEST_SEPARATOR: SettingDef<string> = {
  key: "document_number.purchase_request.separator",
  kind: "simple",
  schema: z.string().regex(/^[-_./]?$/),
  label: "구매 요청 번호 구분자",
  hint: "빈칸 또는 - _ . / 중 한 글자",
  namespace: "문서 번호",
  default: "-",
  readInvalidAsDefault: true,
};

export const DOCUMENT_NUMBER_PURCHASE_REQUEST_SEQ_DIGITS: SettingDef<number> = {
  key: "document_number.purchase_request.seq_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1),
  label: "구매 요청 번호 순번 자릿수",
  hint: "순번을 이 자릿수만큼 0으로 채웁니다(넘치면 자릿수가 늘어나고 잘리지 않습니다).",
  namespace: "문서 번호",
  default: 4,
};

export const DOCUMENT_NUMBER_PURCHASE_REQUEST_SEQ_START: SettingDef<number> = {
  key: "document_number.purchase_request.seq_start",
  kind: "simple",
  schema: z.coerce.number().int().min(0),
  label: "구매 요청 번호 순번 시작값",
  hint: "프로젝트마다 순번이 시작할 때의 첫 값입니다(기본 1).",
  namespace: "문서 번호",
  default: 1,
};

export const DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_PREFIX: SettingDef<string> = {
  key: "document_number.purchase_request_team.prefix",
  kind: "simple",
  schema: z.string().trim().refine(NOT_CARD_USAGE_MARK, CARD_USAGE_MARK_CLASH),
  label: "팀 비용 구매 요청 번호 접두어",
  hint: "번호 맨 앞에 붙는 문자열입니다(기본 TC).",
  namespace: "문서 번호",
  default: "TC",
  readInvalidAsDefault: true,
};

export const DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_YEAR_DIGITS: SettingDef<number> = {
  key: "document_number.purchase_request_team.year_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1).max(4),
  label: "팀 비용 구매 요청 번호 연도 자릿수",
  hint: "연도를 뒤에서부터 이 자릿수만큼 씁니다(기본 2 → 26).",
  namespace: "문서 번호",
  default: 2,
};

export const DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_SEPARATOR: SettingDef<string> = {
  key: "document_number.purchase_request_team.separator",
  kind: "simple",
  schema: z.string(),
  label: "팀 비용 구매 요청 번호 구분자",
  hint: "연도와 순번 사이에 넣을 문자입니다(기본 -).",
  namespace: "문서 번호",
  default: "-",
};

export const DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_SEQ_DIGITS: SettingDef<number> = {
  key: "document_number.purchase_request_team.seq_digits",
  kind: "simple",
  schema: z.coerce.number().int().min(1),
  label: "팀 비용 구매 요청 번호 순번 자릿수",
  hint: "순번을 이 자릿수만큼 0으로 채웁니다(넘치면 자릿수가 늘어나고 잘리지 않습니다).",
  namespace: "문서 번호",
  default: 4,
};

export const DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_SEQ_START: SettingDef<number> = {
  key: "document_number.purchase_request_team.seq_start",
  kind: "simple",
  schema: z.coerce.number().int().min(0),
  label: "팀 비용 구매 요청 번호 순번 시작값",
  hint: "연도가 바뀌어 순번이 다시 시작할 때의 첫 값입니다(기본 1).",
  namespace: "문서 번호",
  default: 1,
};

SETTING_DEFS.push(
  DOCUMENT_NUMBER_PURCHASE_REQUEST_PREFIX,
  DOCUMENT_NUMBER_PURCHASE_REQUEST_SEPARATOR,
  DOCUMENT_NUMBER_PURCHASE_REQUEST_SEQ_DIGITS,
  DOCUMENT_NUMBER_PURCHASE_REQUEST_SEQ_START,
  DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_PREFIX,
  DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_YEAR_DIGITS,
  DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_SEPARATOR,
  DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_SEQ_DIGITS,
  DOCUMENT_NUMBER_PURCHASE_REQUEST_TEAM_SEQ_START,
);

// 06-02(EVID-02 · EXP-13 · UI-SPEC S20): 증빙 필수 · 선결제 기한 · 온라인구매 협력사 · 지급 방식 × 증빙 종류 짝.
// 처음 읽는 플랜(06-03 · 06-04 · 06-08 · 06-10)이 readBy를 지운다 — registry-coverage가 알려 준다.
export const EVIDENCE_REQUIRED: SettingDef<boolean> = {
  key: "evidence.required",
  kind: "simple",
  schema: z.boolean(),
  label: "증빙 필수",
  hint: "끄면 증빙 없이 지급 완료",
  namespace: "증빙",
  default: true,
};

export const EVIDENCE_PREPAID_DUE_DAYS: SettingDef<number> = {
  key: "evidence.prepaid_due_days",
  kind: "simple",
  schema: z.coerce.number().int().min(1),
  label: "선결제 증빙 기한",
  hint: "지급일부터 센 날수",
  namespace: "증빙",
  unitLabel: "일",
  default: 14,
};

export const PURCHASE_ONLINE_VENDOR_NAME: SettingDef<string> = {
  key: "purchase.online_vendor_name",
  kind: "simple",
  schema: z.string(),
  label: "온라인구매 협력사",
  hint: "이 거래처의 견적 줄은 구매 요청으로",
  namespace: "구매 요청",
  default: "",
};

// 값 = 짝 목록 `{ method: 지급 방식 코드 값, evidence: 증빙 종류 코드 값 }[]` — 빈 목록 = 짝 검사 없음(Q4).
export const PAYMENT_METHOD_EVIDENCE_PAIRS: SettingDef<{ method: string; evidence: string }[]> = {
  key: "payment.method_evidence_pairs",
  kind: "simple",
  schema: z.array(z.object({ method: z.string().min(1), evidence: z.string().min(1) })),
  label: "지급 방식 · 증빙 종류 짝",
  hint: "비면 짝 검사 없음",
  namespace: "지급",
  pairGrid: { rows: "payment_method", cols: "evidence_type", rowField: "method", colField: "evidence" },
  default: [],
};

// 07-08(SC-04): 짝 격자(PAYMENT_METHOD_EVIDENCE_PAIRS)는 아래 07-01 지급 키 셋 뒤에 등록한다 — 지급 섹션 첫 칸이 지급 기한 일수가 되게.
SETTING_DEFS.push(EVIDENCE_REQUIRED, EVIDENCE_PREPAID_DUE_DAYS, PURCHASE_ONLINE_VENDOR_NAME);

// 07-01(J2 · D-715): 자동 지급 예정일 · 결재 마감의 회사 기본값 — domain/payments/pay-schedule-load.ts가 읽는다(260907 050_seed_settings.sql:218-221 같은 이름).
// 회사 기본 기한 1~365는 UI-SPEC SC-04(거래처 기한 1~180은 07-02 · 07-20).
export const PAYMENT_TERM_DAYS: SettingDef<number> = {
  key: "payment.term_days",
  kind: "simple",
  schema: integerInRange(1, 365),
  label: "지급 기한 일수",
  hint: "1~365",
  namespace: "지급",
  unitLabel: "일",
  default: 60,
};

export const PAYMENT_WEEKDAY: SettingDef<"mon" | "tue" | "wed" | "thu" | "fri"> = {
  key: "payment.weekday",
  kind: "simple",
  schema: z.enum(["mon", "tue", "wed", "thu", "fri"]),
  label: "지급 요일",
  namespace: "지급",
  optionLabels: { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금" },
  default: "fri",
};

// 07-01 D-701: 결재 마감 = 지급일 하루 전 날 이하 가장 가까운 영업일의 이 시각(KST). 허용 밖 저장값은 기본값으로 읽어 마감 계산이
// Invalid Date가 되지 않게 한다(문서 번호 구분자와 같은 readInvalidAsDefault 관례).
export const PAYMENT_CUTOFF_TIME: SettingDef<string> = {
  key: "payment.cutoff_time",
  kind: "simple",
  schema: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "시각 형식 오류 · 14:00처럼" }),
  label: "결재 마감 시각",
  hint: "HH:MM",
  namespace: "지급",
  default: "14:00",
  readInvalidAsDefault: true,
};

SETTING_DEFS.push(PAYMENT_TERM_DAYS, PAYMENT_WEEKDAY, PAYMENT_CUTOFF_TIME, PAYMENT_METHOD_EVIDENCE_PAIRS);

// 06.1-05(C3 · Q2 A · E19): 증빙 「본부 공개」가 열리는 본부 하나. 기본값이 없어 일반 시드 고리가 건너뛰고 seedMasterData가 기획본부를
// 넣는다(없을 때만 — 운영 값을 덮지 않는다). 이력형이 아니다 — 바꾸면 그 뒤 저장하는 본부 공개 줄만 새 본부로 가고, 이미 저장한 줄은
// 저장 당시 본부(visible_org_unit_id)에 남는다. 값이 없으면 증빙 화면이 본부 선택지를 숨긴다(06.1-05 PA-DIV-UNSET).
export const EVIDENCE_VISIBILITY_DIVISION_ORG_UNIT: SettingDef<string> = {
  key: "evidence.visibility.division_org_unit",
  kind: "simple",
  schema: z.string().uuid(),
  label: "증빙 본부 공개 대상",
  namespace: "증빙",
  dynamicOptions: "org_units",
};

SETTING_DEFS.push(EVIDENCE_VISIBILITY_DIVISION_ORG_UNIT);

// 07.3-01(D-7310): 자금 기능 8키를 쓸 수 있는 본부 — 이름이 아니라 본부 uuid 하나로 가리킨다. 기본값이 없어 일반 시드 루프가 건너뛰고
// domain/seed/fund-scope.ts가 값이 없을 때만 경영관리본부로 채운다. 비우면 자금 기능은 회사 전체 계급만 쓴다(fail-closed).
export const FUND_DIVISION_ORG_UNIT: SettingDef<string> = {
  key: FUND_DIVISION_SETTING_KEY,
  kind: "simple",
  schema: z.string().uuid(),
  label: "자금 기능 본부",
  hint: "증빙 등록 · 지급 · 구매 · 조정 · 예산 · 매출 정산",
  namespace: "권한",
  dynamicOptions: "org_units",
};

SETTING_DEFS.push(FUND_DIVISION_ORG_UNIT);

// ── 05-11 정산 결재 결재선(D-98 · UI-SPEC S13) ───────────────────────────
// 지출결의 결재선 17키와 같은 꼴 · 같은 라벨(namespace만 다르다). 기본값은 1~3단 꺼짐 · 4단 대표 × 전사 · 자기 승인 = 본인 승인 —
// 담당 PM이 올리고 대표가 승인한다. 3단 특정 부서는 기본값 없음(꺼진 단계라 읽기 대체 ""로 충분하다).
const SETTLEMENT_ROUTE_NAMESPACE = "정산 결재선";

export const APPROVAL_ROUTE_SETTLEMENT_SELF_APPROVAL: SettingDef<ApprovalSelfApprovalValue> = {
  key: "approval_route.settlement.self_approval",
  kind: "simple",
  schema: z.enum(APPROVAL_SELF_APPROVAL_VALUES),
  label: "자기 승인",
  hint: "기안자가 그 단계 담당일 때",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  optionLabels: { skip: "건너뜀", self_approve: "본인 승인" },
  default: "self_approve",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP1_ENABLED: SettingDef<boolean> = {
  key: "approval_route.settlement.step1.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "1단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  default: false,
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP1_ROLE_ID: SettingDef<string> = {
  key: "approval_route.settlement.step1.role_id",
  kind: "simple",
  schema: z.string(),
  label: "1단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-team-lead",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP1_SCOPE: SettingDef<ApprovalRouteScopeValue> = {
  key: "approval_route.settlement.step1.scope",
  kind: "simple",
  schema: z.enum(APPROVAL_ROUTE_SCOPE_VALUES),
  label: "1단 조직 범위",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "drafter_team",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP1_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.settlement.step1.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "1단 특정 부서",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
  default: "",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP2_ENABLED: SettingDef<boolean> = {
  key: "approval_route.settlement.step2.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "2단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  default: false,
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP2_ROLE_ID: SettingDef<string> = {
  key: "approval_route.settlement.step2.role_id",
  kind: "simple",
  schema: z.string(),
  label: "2단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-division-head",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP2_SCOPE: SettingDef<ApprovalRouteScopeValue> = {
  key: "approval_route.settlement.step2.scope",
  kind: "simple",
  schema: z.enum(APPROVAL_ROUTE_SCOPE_VALUES),
  label: "2단 조직 범위",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "drafter_org_unit",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP2_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.settlement.step2.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "2단 특정 부서",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
  default: "",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP3_ENABLED: SettingDef<boolean> = {
  key: "approval_route.settlement.step3.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "3단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  default: false,
};

// 07.3-02(D-7306): ③단 「경영관리」 담당 = 본부 책임자 — 경영관리 실무는 결재 후보가 아니다.
export const APPROVAL_ROUTE_SETTLEMENT_STEP3_ROLE_ID: SettingDef<string> = {
  key: "approval_route.settlement.step3.role_id",
  kind: "simple",
  schema: z.string(),
  label: "3단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-division-head",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP3_SCOPE: SettingDef<ApprovalRouteScopeValue> = {
  key: "approval_route.settlement.step3.scope",
  kind: "simple",
  schema: z.enum(APPROVAL_ROUTE_SCOPE_VALUES),
  label: "3단 조직 범위",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "org_unit",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP3_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.settlement.step3.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "3단 특정 부서",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP4_ENABLED: SettingDef<boolean> = {
  key: "approval_route.settlement.step4.enabled",
  kind: "simple",
  schema: z.boolean(),
  label: "4단 사용",
  hint: "새 문서부터 적용 · 진행 중 문서는 그대로",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  default: true,
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP4_ROLE_ID: SettingDef<string> = {
  key: "approval_route.settlement.step4.role_id",
  kind: "simple",
  schema: z.string(),
  label: "4단 담당 계급",
  hint: "계급 무관 = 그 범위의 누구나",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  optionLabels: { "": "계급 무관" },
  dynamicOptions: "roles",
  default: "role-ceo",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP4_SCOPE: SettingDef<ApprovalRouteScopeValue> = {
  key: "approval_route.settlement.step4.scope",
  kind: "simple",
  schema: z.enum(APPROVAL_ROUTE_SCOPE_VALUES),
  label: "4단 조직 범위",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  optionLabels: { drafter_team: "기안자 팀", drafter_org_unit: "기안자 본부", company: "전사", org_unit: "특정 부서" },
  default: "company",
};

export const APPROVAL_ROUTE_SETTLEMENT_STEP4_ORG_UNIT_ID: SettingDef<string> = {
  key: "approval_route.settlement.step4.org_unit_id",
  kind: "simple",
  schema: ROUTE_ORG_UNIT_ID_SCHEMA,
  label: "4단 특정 부서",
  namespace: SETTLEMENT_ROUTE_NAMESPACE,
  dynamicOptions: "org_units",
  default: "",
};

SETTING_DEFS.push(
  APPROVAL_ROUTE_SETTLEMENT_SELF_APPROVAL,
  APPROVAL_ROUTE_SETTLEMENT_STEP1_ENABLED,
  APPROVAL_ROUTE_SETTLEMENT_STEP1_ROLE_ID,
  APPROVAL_ROUTE_SETTLEMENT_STEP1_SCOPE,
  APPROVAL_ROUTE_SETTLEMENT_STEP1_ORG_UNIT_ID,
  APPROVAL_ROUTE_SETTLEMENT_STEP2_ENABLED,
  APPROVAL_ROUTE_SETTLEMENT_STEP2_ROLE_ID,
  APPROVAL_ROUTE_SETTLEMENT_STEP2_SCOPE,
  APPROVAL_ROUTE_SETTLEMENT_STEP2_ORG_UNIT_ID,
  APPROVAL_ROUTE_SETTLEMENT_STEP3_ENABLED,
  APPROVAL_ROUTE_SETTLEMENT_STEP3_ROLE_ID,
  APPROVAL_ROUTE_SETTLEMENT_STEP3_SCOPE,
  APPROVAL_ROUTE_SETTLEMENT_STEP3_ORG_UNIT_ID,
  APPROVAL_ROUTE_SETTLEMENT_STEP4_ENABLED,
  APPROVAL_ROUTE_SETTLEMENT_STEP4_ROLE_ID,
  APPROVAL_ROUTE_SETTLEMENT_STEP4_SCOPE,
  APPROVAL_ROUTE_SETTLEMENT_STEP4_ORG_UNIT_ID,
);

// 07.4-01 D-7405: 인쇄 서류 머리의 회사 정보 다섯 칸. 스키마는 모두 `refine`(zod custom 이슈)로 짓는다 — 길이 · 정규식 메서드에 문구를 넘기면
// 저장 실패가 koreanZodErrorMessage를 지나며 「… 이하만 가능 · 값 확인」 · 「형식 오류 · 값 확인」으로 바뀐다(eng 검토 A1). 빈 문자열은 검사 안에서 통과로 본다.
// 사업자번호는 형식만 본다(국세청 검증 숫자는 보지 않는다 — RESEARCH Pitfall 8).
const printCompanyText = (max: number) => z.string().trim().refine((value) => Array.from(value).length <= max, `길이 초과 · ${max}자 이내`);
const printCompanyFormat = (pattern: RegExp, example: string) =>
  z.string().trim().refine((value) => value === "" || pattern.test(value), `형식 오류 · ${example}처럼`);

export const PRINT_COMPANY_NAME: SettingDef<string> = {
  key: "print.company_name",
  kind: "simple",
  schema: printCompanyText(60),
  label: "회사명",
  namespace: "회사 정보",
  default: "",
  readInvalidAsDefault: true,
};

export const PRINT_COMPANY_ADDRESS: SettingDef<string> = {
  key: "print.company_address",
  kind: "simple",
  schema: printCompanyText(120),
  label: "주소",
  namespace: "회사 정보",
  default: "",
  readInvalidAsDefault: true,
};

export const PRINT_COMPANY_BUSINESS_NO: SettingDef<string> = {
  key: "print.company_business_no",
  kind: "simple",
  schema: printCompanyFormat(/^\d{3}-\d{2}-\d{5}$/, "123-45-67890"),
  label: "사업자번호",
  hint: "123-45-67890",
  namespace: "회사 정보",
  default: "",
  readInvalidAsDefault: true,
};

export const PRINT_COMPANY_REPRESENTATIVE: SettingDef<string> = {
  key: "print.company_representative",
  kind: "simple",
  schema: printCompanyText(30),
  label: "대표자",
  namespace: "회사 정보",
  default: "",
  readInvalidAsDefault: true,
};

export const PRINT_COMPANY_PHONE: SettingDef<string> = {
  key: "print.company_phone",
  kind: "simple",
  schema: printCompanyFormat(/^(0\d{1,3}-\d{3,4}-\d{4}|1[5-8]\d{2}-\d{4})$/, "02-123-4567"),
  label: "전화",
  hint: "02-123-4567",
  namespace: "회사 정보",
  default: "",
  readInvalidAsDefault: true,
};

SETTING_DEFS.push(PRINT_COMPANY_NAME, PRINT_COMPANY_ADDRESS, PRINT_COMPANY_BUSINESS_NO, PRINT_COMPANY_REPRESENTATIVE, PRINT_COMPANY_PHONE);
