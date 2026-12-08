-- 13-02(PL-04 · T-13-08) — 정산 스냅샷 project_pnl_snapshots를 append-only로 묶는다. 승인 순간의 손익 숫자가 이력으로 남는다는 약속을
-- 코드 규약(앱에 UPDATE 길 없음)만이 아니라 DB가 지킨다. 함수 project_pnl_snapshots_immutable() 하나 + 트리거 셋:
-- UPDATE(행) · TRUNCATE(문장 — TRUNCATE ... CASCADE로 끌려 들어와도 같다)는 늘 거부한다.
-- DELETE(행)는 같은 트랜잭션에서 설정 app.pnl_snapshot_purge = on(set_config 세 번째 인자 true — tx 안에서만 산다)일 때만 통과한다.
-- DELETE 허용은 전환 apply · 견본 purge만 — domain/cutover/tables.ts PURGE_FLAG_TABLES(repositories/cutover.ts deleteAll · scripts/demo-data.ts purgeDemoData).
-- UPDATE만 막고 DELETE를 열면 DELETE + INSERT로 같은 행을 바꿔 쓸 수 있어 DELETE도 기본 거부다. 이 설정은 앱 · 스크립트의 실수를 막는 장치이고
-- DB에 직접 붙은 사람의 고의는 막지 못한다(그 사람은 트리거도 지울 수 있다 — DB 접근 통제 몫).
-- 거부는 RAISE EXCEPTION 기본 SQLSTATE P0001 · 메시지 고정 'project_pnl_snapshots is append-only'. INSERT에는 트리거를 두지 않는다.
-- 우회는 시험 setup의 replica 트랜잭션(test/integration/setup.ts truncateAll)뿐 — 운영 코드에는 없다.
-- 가드는 test/integration/schema/pnl-snapshots-immutable.test.ts다. 함수 search_path는 0046 선례처럼 pg_catalog, pg_temp로 고정한다.
-- 표는 0053에서 막 만들어 비어 있다 — 트리거 생성의 잠금은 짧고 데이터 훑기가 없다. 대기는 lock_timeout = 1s, 문장은 statement_timeout = 5s로 묶는다.
-- rollback-floor를 두지 않는다 — 옛 리비전은 이 표를 읽지도 쓰지도 않는다.
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
--> statement-breakpoint
CREATE FUNCTION project_pnl_snapshots_immutable() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.pnl_snapshot_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'project_pnl_snapshots is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER project_pnl_snapshots_no_update BEFORE UPDATE ON project_pnl_snapshots FOR EACH ROW EXECUTE FUNCTION project_pnl_snapshots_immutable();
--> statement-breakpoint
CREATE TRIGGER project_pnl_snapshots_purge_guard BEFORE DELETE ON project_pnl_snapshots FOR EACH ROW EXECUTE FUNCTION project_pnl_snapshots_immutable();
--> statement-breakpoint
CREATE TRIGGER project_pnl_snapshots_no_truncate BEFORE TRUNCATE ON project_pnl_snapshots FOR EACH STATEMENT EXECUTE FUNCTION project_pnl_snapshots_immutable();
