import type { ReactNode } from "react";

// SYSTEM.md §7-3 + 보강 (가)~(아) — Phase 4가 만드는 편집/읽기 겸용 표의
// 첫 형태(D-61: 자체 구현). 이 파일은 컴포넌트가 받는 데이터 모양만 정의한다
// — 키보드 로빙·범위 선택·붙여넣기·충돌 렌더·미저장 복원은 use-grid-keyboard·
// use-clipboard-paste·use-dirty-storage(04-04)가 맡는다.

// (가) 셀 편집 가능성 3단계 — 서버가 셀마다 판정해 보낸다(클라이언트 추론 금지).
export type CellEditability = "edit" | "readonly" | "locked";

// §7-3 폰 전략 — 모든 열은 우선순위를 선언한다. P1만 열로 남고 P2는 행 아래
// 접힌 줄, P3은 숨는다(<700px).
export type ColumnPriority = "p1" | "p2" | "p3";

export type TableColumn<Row> = {
  key: string;
  header: string;
  priority: ColumnPriority;
  align?: "left" | "right";
  /**
   * 04-18(§6-1) — 머리글 정렬. 있으면 머리글 글자가 `href`로 가는 링크다(GET 이동 — §10 「이동이면 `<a>`」).
   * `direction`이 있는 열이 현재 정렬 열이고, 그 `<th>` 하나에만 `aria-sort`와 16px 방향 아이콘이 붙는다.
   */
  sort?: { href: string; direction: "asc" | "desc" | null };
  /** 읽기 렌더 — 값 그대로 보여준다(편집 중이 아닐 때). */
  cell: (row: Row) => ReactNode;
  /**
   * 폰 P2 접힌 줄 전용 읽기 전용 요약(§7-3 폰 전략 — "폰에서 셀 편집은
   * 없다"). 없으면 편집 가능 열은 접힌 줄에서 빠진다(입력 요소를 두 번
   * 마운트하지 않기 위해) — 항상 읽기 전용인 열만 `cell`을 그대로 쓴다.
   */
  summary?: (row: Row) => ReactNode;
  /** 이 열의 셀 편집 가능성 — 없으면 항상 readonly(계산 열 등). */
  editability?: (row: Row) => CellEditability;
  /** 편집 렌더 — editability가 "edit"이고 이 열이 편집 중일 때. 없으면 읽기 렌더만 쓴다. */
  editCell?: (row: Row, ctx: { onCommit: (value: string) => void; onCancel: () => void }) => ReactNode;
  /**
   * 04-02 Task 2 ④ — 금액 셀의 두 줄 병기(§2-4). 외화가 있는 행 등 보조
   * 정보가 있을 때만 값을 돌려준다(null/undefined/빈 문자열이면 1행만
   * 렌더된다 — 고정 행 높이가 없다). 편집 중(입력 요소가 뜬 상태)에는
   * 렌더하지 않는다 — 3행으로 늘리지 않는다는 계약을 지킨다.
   */
  secondaryLine?: (row: Row) => ReactNode;
  /** 07.1-18 — 폰에서 주 행 아래 줄이 숨는 표(행 시트 표 · 행 링크 표)의 P1 열이 접힌 줄 맨 앞에 싣는 글자. 없으면 그 줄은 시트 · 상세 화면에만 남는다. */
  secondaryText?: (row: Row) => ReactNode;
  /**
   * 04-49(DR-14) — 좁은 PC 열 접기. 그 폭 **미만**에서 숨는다(1024 미만은 1280 열도 숨는다). 숨은 열은 방향키가
   * 건너뛰고, 붙여넣기의 논리 열 순서에는 남는다. 폰(<700)은 priority 규칙이 따로 접는다.
   */
  collapseBelow?: 1280 | 1024;
  /**
   * 13-08 — 좁은 PC 열 접기(`StaticTableColumn.foldBelow`와 같은 규칙 · 같은 클래스): 이 폭 **미만**(700 이상)에서 열을 숨기지 않고
   * 접힌 줄(폰과 같은 줄)로 접는다. 접는 열은 `p2`로 선언한다. 폰(<700)은 priority 규칙이 따로 접는다.
   */
  foldBelow?: 1024;
  /** 04-19 — 격자 Ctrl+C(네이티브 copy 이벤트)가 이 열에 싣는 글자. 없으면 빈 칸. */
  copyText?: (row: Row) => string;
  /**
   * 04-47(ENG-D5 · C-03) — 붙여넣기에서 이 열의 몫. `computed`(번호·견적가·차익·상태 같은 계산 열)는 앱에서 복사한
   * 붙여넣기일 때만 값을 넣지 않고 무시해 센다 — 앱 형식이 없으면(엑셀) 04-04처럼 오류 칸이다. 기본 `input`.
   */
  pasteRole?: "input" | "computed";
  /** 04.3-04(최종 리뷰 B2) — 머리글 `<th>`의 `aria-describedby`(열 설명 글의 id). 없으면 속성을 그리지 않는다. */
  headerDescribedBy?: string;
  /** 07-19 — 머리글 `<th>`에 더하는 클래스. 라우트 loading.tsx 뼈대(`TableSkeleton` 열의 같은 이름)와 같은 클래스를 줘 로드 앞뒤 머리글 폭을 맞춘다. */
  headerClassName?: string;
  /**
   * 07.5-01(D-7524) — 열 폭 옵션. `field`(관리자 추가 칸 텍스트 · 선택)는 머리글 글자 · 읽기 칸 내용을 감싼 span의 폭을 `--field-w-select`로 제한하고,
   * `number`(숫자 · 날짜)는 열 폭을 `12ch`로 둔다. 없으면 지금 그대로(DOM · 클래스 불변). 편집 중 입력 칸은 감싸지 않는다.
   */
  cellWidth?: "field" | "number";
  /** 05-05 — 행 행동 열처럼 머리글 글자가 눈에 필요 없는 열. 글자는 스크린리더용으로만 남는다(열 이름은 그대로 `header`). */
  headerHidden?: boolean;
};

export type TableGroup<Row> = {
  key: string;
  header: string;
  rows: Row[];
};

// 04-04(§7-3 보강 (나)(다)) — 셀 오류·버전 충돌. 충돌은 오류 셀과 같은 고정
// 모양이고, 이유 한 줄 + 다음 한 수(3차 버튼)를 함께 지닌다(D-65).
export type CellIssueAction = { label: string; onClick: () => void };

// 04-30(DR-35) — "reason"은 잠긴·읽기 전용 셀 편집 시도의 이유 한 줄이다. 같은 셀 아래 자리에 그리지만 고정
// 오류가 아니다(오류 셀 모양·aria-invalid 없음 — 포커스가 셀을 떠나면 호출부가 지운다).
export type CellIssue = {
  kind: "error" | "conflict" | "reason";
  message: string;
  actions?: CellIssueAction[];
};
