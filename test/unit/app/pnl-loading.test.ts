import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement, type AnchorHTMLAttributes, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// next/link는 라우터 문맥이 필요하다 — 앵커로 바꾼다(projects-loading.test 선례).
vi.mock("next/link", () => ({
  default: ({ href, scroll, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; scroll?: boolean; children?: ReactNode }) =>
    createElement("a", { href, "data-scroll": String(scroll), ...rest }, children),
}));
vi.mock("@/ui/link-pending/LinkPending", () => ({ LinkPending: () => null }));

const { default: PnlLoading } = await import("@/app/(app)/pnl/(list)/loading");
const { PNL_COLUMN_LABELS } = await import("@/app/(app)/pnl/(list)/list-cells");

const tableSource = readFileSync(resolve(__dirname, "../../../app/(app)/pnl/(list)/pnl-table.tsx"), "utf8");

/** pnl-table.tsx 열 선언에서 그 열의 collapseBelow · foldBelow 값(없으면 null). 열 선언은 `key: "…"`부터 다음 열 key 앞까지다. */
function declared(key: string): { collapseBelow: string | null; foldBelow: string | null } {
  const start = tableSource.indexOf(`key: "${key}"`);
  expect(start, `pnl-table에 ${key} 열이 있다`).toBeGreaterThan(-1);
  const next = tableSource.indexOf('key: "', start + 1);
  const block = tableSource.slice(start, next === -1 ? undefined : next);
  return { collapseBelow: block.match(/collapseBelow: (\d+)/)?.[1] ?? null, foldBelow: block.match(/foldBelow: (\d+)/)?.[1] ?? null };
}

// 13-09 독립 DOM 감사 D2 — loading 뼈대가 폭마다 로드 뒤 표와 같은 열을 숨긴다(768에서 10개 → 5개로 뛰던 열 점프).
describe("PnlLoading — 손익 목록 로딩 뼈대의 열 집합", () => {
  const html = renderToStaticMarkup(createElement(PnlLoading));
  const headers = Array.from(html.matchAll(/<th\s[^>]*class="([^"]*)"[^>]*>(.*?)<\/th>/g), (match) => ({ className: match[1] ?? "", label: match[2] ?? "" }));
  const keyByLabel = new Map<string, string>(Object.entries(PNL_COLUMN_LABELS).map(([key, label]) => [label, key]));

  it("머리글 열 개가 전부 표의 열 이름이다", () => {
    expect(headers).toHaveLength(10);
    for (const { label } of headers) expect(keyByLabel.has(label), label).toBe(true);
  });

  it("머리 칸마다 표 열 선언과 같은 collapse-* · fold-1024 클래스다(없으면 없다)", () => {
    for (const { className, label } of headers) {
      const { collapseBelow, foldBelow } = declared(keyByLabel.get(label) ?? "");
      if (collapseBelow) expect(className, label).toMatch(new RegExp(`_collapse-${collapseBelow}_`));
      else expect(className, label).not.toMatch(/_collapse-/);
      if (foldBelow) expect(className, label).toMatch(new RegExp(`_fold-${foldBelow}_`));
      else expect(className, label).not.toMatch(/_fold-/);
    }
  });
});
