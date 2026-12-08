-- 13-02(PL-04) — 정산 승인 순간의 손익 숫자를 굳혀 둘 새 표 project_pnl_snapshots(승인 차수마다 한 행, 유일 (settlement_approval_id, round)).
-- 금액은 bigint 원 정수(공급가액), 수익률 칸은 없다(profit ÷ basis로 읽는다). ok 행은 금액 칸 NOT NULL · 확정 = 증빙 · 예상 = 세 금액 합 ·
-- 수익금 = 기준 − 확정 비용을 CHECK로 지킨다. ok가 아닌 행(no_revision)은 금액 여덟 칸이 모두 NULL이다(13-01 PnlNoRevisionResult — basis_kind는 묶지 않는다).
-- 불변 트리거는 *_phase13_pnl_snapshots_immutable.sql. 기존 표는 ALTER하지 않는다.
-- 잠금: 새 표라 비어 있어 CHECK · FK에 검증 미룸이 필요 없다(0050 선례). FK 셋은 부모 표(projects · settlement_approvals · users)에
-- SHARE ROW EXCLUSIVE를 짧게 잡는다(쓰기 막힘, 데이터 훑기는 빈 자식 표뿐) — 대기는 lock_timeout = 1s, 문장은 statement_timeout = 5s로 묶는다.
-- rollback-floor를 두지 않는다 — 더하기만. 옛 리비전은 이 표를 읽지도 쓰지도 않는다.
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "project_pnl_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"settlement_approval_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"result_kind" text NOT NULL,
	"basis_kind" text,
	"basis_krw" bigint,
	"quote_krw" bigint,
	"expected_cost_krw" bigint,
	"confirmed_cost_krw" bigint,
	"cost_proven_krw" bigint,
	"cost_approved_krw" bigint,
	"cost_estimated_krw" bigint,
	"profit_krw" bigint,
	"uncomputable_count" integer NOT NULL,
	"excluded_krw" bigint NOT NULL,
	"trace" jsonb NOT NULL,
	"formula_version" integer NOT NULL,
	"taken_at" timestamp DEFAULT now() NOT NULL,
	"taken_by" text NOT NULL,
	CONSTRAINT "project_pnl_snapshots_settlement_round_key" UNIQUE("settlement_approval_id","round"),
	CONSTRAINT "project_pnl_snapshots_result_kind_check" CHECK ("project_pnl_snapshots"."result_kind" IN ('ok','no_revision')),
	CONSTRAINT "project_pnl_snapshots_basis_kind_check" CHECK ("project_pnl_snapshots"."basis_kind" IS NULL OR "project_pnl_snapshots"."basis_kind" IN ('quote','issued')),
	CONSTRAINT "project_pnl_snapshots_round_check" CHECK ("project_pnl_snapshots"."round" >= 1),
	CONSTRAINT "project_pnl_snapshots_uncomputable_count_check" CHECK ("project_pnl_snapshots"."uncomputable_count" >= 0),
	CONSTRAINT "project_pnl_snapshots_ok_amounts_check" CHECK ("project_pnl_snapshots"."result_kind" <> 'ok' OR (
        "project_pnl_snapshots"."basis_kind" IS NOT NULL
        AND "project_pnl_snapshots"."basis_krw" IS NOT NULL AND "project_pnl_snapshots"."quote_krw" IS NOT NULL
        AND "project_pnl_snapshots"."expected_cost_krw" IS NOT NULL AND "project_pnl_snapshots"."confirmed_cost_krw" IS NOT NULL
        AND "project_pnl_snapshots"."cost_proven_krw" IS NOT NULL AND "project_pnl_snapshots"."cost_approved_krw" IS NOT NULL
        AND "project_pnl_snapshots"."cost_estimated_krw" IS NOT NULL AND "project_pnl_snapshots"."profit_krw" IS NOT NULL
        AND "project_pnl_snapshots"."confirmed_cost_krw" = "project_pnl_snapshots"."cost_proven_krw"
        AND "project_pnl_snapshots"."expected_cost_krw" = "project_pnl_snapshots"."cost_proven_krw" + "project_pnl_snapshots"."cost_approved_krw" + "project_pnl_snapshots"."cost_estimated_krw"
        AND "project_pnl_snapshots"."profit_krw" = "project_pnl_snapshots"."basis_krw" - "project_pnl_snapshots"."confirmed_cost_krw"
      )),
	CONSTRAINT "project_pnl_snapshots_non_ok_amounts_check" CHECK ("project_pnl_snapshots"."result_kind" = 'ok' OR (
        "project_pnl_snapshots"."basis_krw" IS NULL AND "project_pnl_snapshots"."quote_krw" IS NULL
        AND "project_pnl_snapshots"."expected_cost_krw" IS NULL AND "project_pnl_snapshots"."confirmed_cost_krw" IS NULL
        AND "project_pnl_snapshots"."cost_proven_krw" IS NULL AND "project_pnl_snapshots"."cost_approved_krw" IS NULL
        AND "project_pnl_snapshots"."cost_estimated_krw" IS NULL AND "project_pnl_snapshots"."profit_krw" IS NULL
      ))
);
--> statement-breakpoint
ALTER TABLE "project_pnl_snapshots" ADD CONSTRAINT "project_pnl_snapshots_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_pnl_snapshots" ADD CONSTRAINT "project_pnl_snapshots_taken_by_users_id_fk" FOREIGN KEY ("taken_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_pnl_snapshots" ADD CONSTRAINT "project_pnl_snapshots_settlement_approval_id_fk" FOREIGN KEY ("settlement_approval_id") REFERENCES "public"."settlement_approvals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_pnl_snapshots_project_idx" ON "project_pnl_snapshots" USING btree ("project_id");