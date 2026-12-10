import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StaticTable } from "../../../ui/table/StaticTable";
import { Table } from "../../../ui/table/Table";
import type { TableColumn } from "../../../ui/table/types";

// 07.5-01 D-7524: 열 옵션 cellWidth — `number`는 <th>·<td> 클래스, `field`는 머리글 글자·읽기 칸 내용을 감싼 span 하나의 클래스.
// 옵션 없는 열의 DOM은 main 그대로.
type Row = { id: string; a: string; b: string; c: string };
const rows: Row[] = [{ id: "r1", a: "가", b: "나", c: "다" }];

const tableColumns: TableColumn<Row>[] = [
  { key: "a", header: "일반", priority: "p1", cell: (row) => row.a },
  { key: "b", header: "필드", priority: "p2", cellWidth: "field", cell: (row) => row.b },
  { key: "c", header: "숫자", priority: "p2", cellWidth: "number", cell: (row) => row.c },
];

function renderTable(columns: TableColumn<Row>[]): string {
  return renderToStaticMarkup(createElement(Table<Row>, { caption: "표", columns, rows, getRowId: (row) => row.id }));
}

function classOf(markup: string, tag: "th" | "td", text: string): string {
  const match = new RegExp(`<${tag}[^>]*class="([^"]*)"[^>]*>(?:(?!</${tag}>).)*?${text}`, "s").exec(markup);
  return match?.[1] ?? "";
}

describe("Table cellWidth", () => {
  const markup = renderTable(tableColumns);

  it("number 열은 th · td class에 number 규칙이 붙는다", () => {
    expect(classOf(markup, "th", "숫자")).toMatch(/cellWidthNumber/);
    expect(classOf(markup, "td", "다")).toMatch(/cellWidthNumber/);
  });

  it("field 열은 th · td가 아니라 머리글 글자 · 읽기 칸 내용을 감싼 span에 field 규칙이 붙는다", () => {
    expect(classOf(markup, "th", "필드")).not.toMatch(/cellWidthField/);
    expect(classOf(markup, "td", "나")).not.toMatch(/cellWidthField/);
    expect(markup).toMatch(/<th[^>]*><span class="[^"]*cellWidthField[^"]*">필드<\/span><\/th>/);
    expect(markup).toMatch(/<span class="[^"]*cellWidthField[^"]*">나<\/span>/);
  });

  it("옵션 없는 열의 th · td class에는 폭 규칙이 없고 DOM은 감싸개가 없다", () => {
    expect(classOf(markup, "th", "일반")).not.toMatch(/cellWidth/);
    expect(classOf(markup, "td", "가")).not.toMatch(/cellWidth/);
    expect(markup).not.toMatch(/cellWidthField[^>]*>(가|일반)</);
    expect(markup).toMatch(/>일반<\/th>/);
  });

  it("옵션 없는 표의 마크업은 cellWidth 글자가 전혀 없다", () => {
    const plain = renderTable(tableColumns.map((column) => ({ ...column, cellWidth: undefined })));
    expect(plain).not.toMatch(/cellWidth/);
  });
});

describe("StaticTable cellWidth", () => {
  const markup = renderToStaticMarkup(
    createElement(StaticTable, {
      caption: "표",
      columns: [
        { key: "a", header: "일반", priority: "p1" },
        { key: "b", header: "필드", priority: "p2", cellWidth: "field" },
        { key: "c", header: "숫자", priority: "p2", cellWidth: "number" },
      ],
      rows: [{ key: "r1", cells: ["가", "나", "다"] }],
    }),
  );

  it("number 열은 th · td class", () => {
    expect(classOf(markup, "th", "숫자")).toMatch(/cellWidthNumber/);
    expect(classOf(markup, "td", "다")).toMatch(/cellWidthNumber/);
  });

  it("field 열은 span 감싸개", () => {
    expect(markup).toMatch(/<th[^>]*><span class="[^"]*cellWidthField[^"]*">필드<\/span><\/th>/);
    expect(markup).toMatch(/<td[^>]*><span class="[^"]*cellWidthField[^"]*">나<\/span><\/td>/);
  });

  it("옵션 없는 열은 감싸개 · 폭 클래스 없음", () => {
    expect(classOf(markup, "th", "일반")).not.toMatch(/cellWidth/);
    expect(markup).toMatch(/<td[^>]*>가<\/td>/);
  });
});

// 07.5-01 DOM 감사 F1 — 열 옵션 foldBelow: 1024 미만에서 열을 접힌 줄로 접는다(좁은 PC에서 글자 열이 눌리지 않게).
describe("StaticTable foldBelow", () => {
  const markup = renderToStaticMarkup(
    createElement(StaticTable, {
      caption: "표",
      columns: [
        { key: "a", header: "일반", priority: "p1" },
        { key: "b", header: "사업자", priority: "p2" },
        { key: "c", header: "추가", priority: "p2", foldBelow: 1024 },
        { key: "d", header: "날짜", priority: "p2", foldBelow: 1024 },
      ],
      rows: [{ key: "r1", cells: ["가", "나", "다", "라"] }],
    }),
  );

  it("접는 열의 th · td에 fold 클래스가 붙고 옵션 없는 열에는 없다", () => {
    expect(classOf(markup, "th", "추가")).toMatch(/fold-1024/);
    expect(classOf(markup, "td", "다")).toMatch(/fold-1024/);
    expect(classOf(markup, "th", "사업자")).not.toMatch(/fold-1024/);
  });

  it("접힌 줄에는 접는 열 값이 열 순서대로 있고 접는 열 항목에만 foldTablet이 붙는다", () => {
    expect(markup).toMatch(/<span class="[^"]*foldItem[^"]*"><span class="sr-only">사업자 <\/span>나<\/span>/);
    expect(markup).toMatch(/<span class="[^"]*foldItem[^"]*foldTablet[^"]*">(?:<span[^>]*> · <\/span>)?<span class="sr-only">추가 <\/span>다<\/span>/);
    expect(markup.indexOf("다</span>")).toBeLessThan(markup.indexOf("라</span>"));
  });

  it("접는 열 값이 있는 행의 접힌 줄에만 태블릿 표시 클래스가 붙는다", () => {
    expect(markup).toMatch(/<tr class="[^"]*collapsedRowTablet/);
    const none = renderToStaticMarkup(
      createElement(StaticTable, {
        caption: "표",
        columns: [
          { key: "a", header: "일반", priority: "p1" },
          { key: "c", header: "추가", priority: "p2", foldBelow: 1024 },
        ],
        rows: [{ key: "r1", cells: ["가", null] }],
      }),
    );
    expect(none).not.toMatch(/collapsedRowTablet/);
  });

  it("옵션이 없는 표는 마크업에 fold 글자가 없다", () => {
    const plain = renderToStaticMarkup(
      createElement(StaticTable, {
        caption: "표",
        columns: [
          { key: "a", header: "일반", priority: "p1" },
          { key: "b", header: "사업자", priority: "p2" },
        ],
        rows: [{ key: "r1", cells: ["가", "나"] }],
      }),
    );
    expect(plain).not.toMatch(/fold/);
  });
});

// 13-08(/pnl UI-SPEC 폭별 768) — `Table`(클라이언트 행 링크 표)도 같은 열 접기 옵션을 받는다. 마크업 · 클래스는 StaticTable과 같다:
// 접는 열 th · td에 fold-1024, 접힌 줄 항목은 foldItem(접는 열이면 foldTablet), 접는 열 값이 있는 행의 접힌 줄에 collapsedRowTablet.
// P1 열의 secondaryText(폰 전용 맨 앞 글자)는 foldTablet이 없어 700~1023에서 숨는다(그 폭은 칸 아래 줄이 같은 글자를 보인다).
describe("Table foldBelow", () => {
  type FoldRow = { id: string; a: string; b: string; c: string; d: string | null; note: string | null };
  const foldColumns: TableColumn<FoldRow>[] = [
    { key: "a", header: "일반", priority: "p1", cell: (row) => row.a, secondaryText: (row) => row.note },
    { key: "b", header: "사업자", priority: "p2", cell: (row) => row.b },
    { key: "c", header: "추가", priority: "p2", foldBelow: 1024, cell: (row) => row.c },
    { key: "d", header: "날짜", priority: "p2", foldBelow: 1024, cell: (row) => row.d },
  ];
  const render = (columns: TableColumn<FoldRow>[], row: FoldRow) =>
    renderToStaticMarkup(createElement(Table<FoldRow>, { caption: "표", columns, rows: [row], getRowId: (item) => item.id }));
  const markup = render(foldColumns, { id: "r1", a: "가", b: "나", c: "다", d: "라", note: "메모" });

  it("접는 열의 th · td에 fold 클래스가 붙고 옵션 없는 열에는 없다", () => {
    expect(classOf(markup, "th", "추가")).toMatch(/fold-1024/);
    expect(classOf(markup, "td", "다")).toMatch(/fold-1024/);
    expect(classOf(markup, "th", "사업자")).not.toMatch(/fold-1024/);
  });

  it("접힌 줄 항목은 secondaryText → P2 열 순서이고 접는 열 항목에만 foldTablet이 붙는다", () => {
    expect(markup).toMatch(/<span class="[^"]*foldItem[^"]*">메모<\/span>/);
    expect(markup).not.toMatch(/foldTablet[^"]*">메모/);
    expect(markup).toMatch(/<span class="[^"]*foldItem[^"]*"><span class="[^"]*foldSep[^"]*"> · <\/span>나<\/span>/);
    expect(markup).toMatch(/<span class="[^"]*foldItem[^"]*foldTablet[^"]*"><span class="[^"]*foldSep[^"]*"> · <\/span>다<\/span>/);
    expect(markup.indexOf(">메모<")).toBeLessThan(markup.indexOf(">나</span>"));
    expect(markup.lastIndexOf("다</span>")).toBeLessThan(markup.lastIndexOf("라</span>"));
  });

  it("접는 열 값이 있는 행의 접힌 줄에만 태블릿 표시 클래스가 붙고, 그 줄은 aria-hidden이 아니다(700~1023에서 값의 유일한 자리)", () => {
    expect(markup).toMatch(/<tr class="[^"]*collapsedRowTablet[^"]*">/);
    expect(markup).not.toMatch(/collapsedRowTablet[^"]*" aria-hidden/);
    const none = render(
      foldColumns.filter((column) => column.key !== "c"),
      { id: "r1", a: "가", b: "나", c: "다", d: null, note: null },
    );
    expect(none).not.toMatch(/collapsedRowTablet/);
  });

  it("옵션이 없는 표의 마크업은 main 그대로(fold 글자 없음)", () => {
    const plain = render(
      foldColumns.map((column) => ({ ...column, foldBelow: undefined })),
      { id: "r1", a: "가", b: "나", c: "다", d: "라", note: null },
    );
    expect(plain).not.toMatch(/fold/);
  });
});

// Phase 13 /review R7(DECISIONS 2026-12-10) — 폰 셀 아래 줄 숨김은 행 링크 · 행 시트 표만이 아니라, 그 행의 P1 열이 secondaryText를 주는
// 모든 표에 걸린다(같은 글자가 접힌 줄 맨 앞에 있다). 표시는 아래 줄 감싸개의 data-secondary-folded(CSS는 폰 미디어에서 숨김).
describe("Table 셀 아래 줄 — 접힌 줄과 겹치면 폰 숨김 표시", () => {
  type LineRow = { id: string; a: string; line: string | null; note: string | null };
  const columns: TableColumn<LineRow>[] = [
    { key: "a", header: "일반", priority: "p1", cell: (row) => row.a, secondaryLine: (row) => row.line, secondaryText: (row) => row.note },
    { key: "b", header: "외화", priority: "p1", cell: () => "나", secondaryLine: () => "USD 10" },
  ];
  const render = (row: LineRow) => renderToStaticMarkup(createElement(Table<LineRow>, { caption: "표", columns, rows: [row], getRowId: (item) => item.id }));

  it("링크 · 시트 없는 표 — secondaryText가 있는 행의 아래 줄에만 data-secondary-folded, secondaryText 없는 열의 아래 줄에는 없다", () => {
    const markup = render({ id: "r1", a: "가", line: "계산 불가 1건", note: "계산 불가 1건" });
    expect(markup).toMatch(/<div class="[^"]*cellSecondary[^"]*" data-secondary-folded="">계산 불가 1건<\/div>/);
    expect(markup).toMatch(/<div class="[^"]*cellSecondary[^"]*">USD 10<\/div>/);
  });

  it("그 행의 secondaryText가 비면 아래 줄은 폰에서도 남는다", () => {
    const markup = render({ id: "r1", a: "가", line: "2행", note: null });
    expect(markup).toMatch(/<div class="[^"]*cellSecondary[^"]*">2행<\/div>/);
    expect(markup).not.toMatch(/data-secondary-folded/);
  });
});
