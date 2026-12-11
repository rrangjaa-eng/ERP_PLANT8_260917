import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// 13-01(PL-07 · T-13-07) — 손익 이름 금지 SCAN. 손익 판정은 can · visible · 행 범위 키만 쓴다 — 회사 이름 · 조직 이름 · 계급 id
// 리터럴이나 이름으로 조직을 찾는 호출이 손익 파일에 들어오면 붉어진다(fund-bypass-scan.test.ts 꼴 — 범위와 금지어는 이 파일 안 상수).
// 범위: 새 손익 파일 전부 + 지금 금지어 0건인 기존 파일(손익 훅 · 삭제 순서가 줄을 더하는 곳). 기존 주석에 이름이 많은 파일은 넣지 않는다.
// 한계: 이름을 쪼개 적거나(예: "기획" + "본부") 설정 값 · DB 행으로 들어오는 이름은 막지 못한다. 시험 파일 자신은 금지어를 담으므로 범위 밖.

const ROOT = process.cwd();
const SELF = "test/unit/pnl/no-company-names.test.ts";

const BANNED: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "회사 이름", pattern: /plant8/i },
  { label: "조직 이름", pattern: /경영관리|기획본부|기획1팀/ },
  { label: "계급 id", pattern: /role-ceo|role-pm|role-team-lead|role-division-head/ },
  { label: "이름으로 조직 찾기", pattern: /\bfindOrgUnitByName\b/ },
];

function walk(dir: string, skip: (path: string) => boolean = () => false): string[] {
  if (!existsSync(join(ROOT, dir))) return [];
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (skip(path)) continue;
    if (entry.isDirectory()) out.push(...walk(path, skip));
    else out.push(relative(ROOT, join(ROOT, path)));
  }
  return out;
}

const listed = (dir: string, match: RegExp) => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir)).filter((name) => match.test(name)).map((name) => `${dir}/${name}`) : []);
const ifExists = (file: string) => (existsSync(join(ROOT, file)) ? [file] : []);

function scope(): string[] {
  const files = [
    ...walk("domain/pnl"),
    ...listed("repositories", /^pnl-/),
    ...ifExists("db/schema/project-pnl-snapshots.ts"),
    ...listed("db/migrations", /phase13_pnl_snapshots.*\.sql$/),
    ...walk("app/(app)/pnl", (path) => path === join("app/(app)/pnl", "reserves")),
    ...ifExists("domain/settlements/index.ts"),
    ...ifExists("domain/cutover/tables.ts"),
  ];
  return [...new Set(files)].filter((file) => file !== SELF).sort();
}

describe("손익 이름 금지 SCAN (13-01 · PL-07)", () => {
  const files = scope();

  it("범위가 비지 않는다 — 빈 범위로 초록이 되지 않게", () => {
    expect(files.length).toBeGreaterThanOrEqual(4);
    expect(files).toContain("domain/pnl/cost.ts");
    expect(files).toContain("repositories/pnl-reads.ts");
  });

  it("범위 안 파일에 회사 · 조직 이름 · 계급 id · 이름 조회가 없다", () => {
    const hits: string[] = [];
    for (const file of files) {
      const source = readFileSync(join(ROOT, file), "utf8");
      for (const { label, pattern } of BANNED) if (pattern.test(source)) hits.push(`${file}: ${label}`);
    }
    expect(hits).toEqual([]);
  });
});
