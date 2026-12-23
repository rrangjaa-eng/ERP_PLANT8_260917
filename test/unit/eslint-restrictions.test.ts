import { ESLint } from "eslint";
import { resolve } from "node:path";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";
import restrictions from "../../eslint/restrictions.mjs";
import {
  MARKERS,
  collectMarked,
  stripMark,
} from "../../scripts/design/mark-legacy.mjs";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

// app/**의 <table>·<dialog> 직접 그리기 금지(04.6 SC 2) 규칙과 TSX 이관 전 표시 래칫(공통 §3).
// 타입 정보가 필요 없는 규칙이라 ESLint API에 이 설정 배열과 TS 파서만 올려 lintText로 검증한다.

const ROOT = process.cwd();

const eslint = new ESLint({
  cwd: ROOT,
  overrideConfigFile: true,
  overrideConfig: [
    {
      files: ["**/*.{ts,tsx}"],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { ecmaFeatures: { jsx: true } },
      },
    },
    ...restrictions,
  ],
});

async function errors(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath: resolve(ROOT, filePath) });
  // 파일 안의 다른 규칙 disable 주석(이 최소 설정에는 없는 규칙)이 낳는 「규칙 정의 없음」 오류는 세지 않는다
  return (result?.messages ?? []).filter((m) => m.ruleId === "no-restricted-syntax");
}

const TABLE = `export default function P() { return <table><tbody /></table>; }\n`;
const DIALOG = `export default function P() { return <dialog open>x</dialog>; }\n`;

describe("eslint: app/**에서 <table>·<dialog> 직접 금지", () => {
  it("app/(app)/x/page.tsx의 <table>은 no-restricted-syntax 오류다", async () => {
    const found = await errors(TABLE, "app/(app)/x/page.tsx");
    expect(found.map((m) => m.ruleId)).toContain("no-restricted-syntax");
    expect(found[0]?.message).toContain("ui/table/Table");
  });

  it("app/(app)/x/page.tsx의 <dialog>는 오류다", async () => {
    const found = await errors(DIALOG, "app/(app)/x/page.tsx");
    expect(found.map((m) => m.ruleId)).toContain("no-restricted-syntax");
    expect(found[0]?.message).toContain("ui/confirm-dialog");
  });

  // 07.4-01(DECISIONS 서류 출력 공용 인쇄 틀 · 사용자 카드 Q7 「인쇄 화면만 예외」): 쪽마다 표 머리가 반복되려면 실제 <table>이 필요하다.
  it("app/print/**의 <table>은 통과하고 다른 app 경로는 그대로 오류다", async () => {
    expect(await errors(TABLE, "app/print/_frame/x.tsx")).toHaveLength(0);
    expect(await errors(TABLE, "app/(app)/x.tsx")).toHaveLength(1);
  });

  it("app/print/**에서도 <dialog>는 오류다", async () => {
    expect(await errors(DIALOG, "app/print/_frame/x.tsx")).toHaveLength(1);
  });

  it("ui/table/Table.tsx 경로는 같은 코드가 통과한다", async () => {
    expect(await errors(TABLE, "ui/table/Table.tsx")).toHaveLength(0);
    expect(await errors(DIALOG, "ui/side-panel/SidePanel.tsx")).toHaveLength(0);
  });

  it("컴포넌트 <Table>은 걸리지 않는다", async () => {
    const code = `export default function P() { return <Table rows={[]} />; }\n`;
    expect(await errors(code, "app/(app)/x/page.tsx")).toHaveLength(0);
  });

  it("첫 줄 TSX 이관 전 표시가 있으면 통과한다", async () => {
    expect(await errors(`${MARKERS.tsx}\n${TABLE}`, "app/(app)/x/page.tsx")).toHaveLength(0);
  });

  it("\"use client\" 지시문 앞의 표시도 통과한다", async () => {
    const code = `${MARKERS.tsx}\n"use client";\n${TABLE}`;
    expect(await errors(code, "app/(app)/x/client.tsx")).toHaveLength(0);
  });
});

describe("eslint: TSX 이관 전 표시 래칫(공통 §3)", () => {
  const marked = collectMarked(ROOT, "tsx");

  // SC 1 끝 상태 — TSX 이관 전 표시는 저장소에 하나도 없다(04.6-28). 다시 생기면 이 단언이 빨개진다.
  it("저장소에 TSX 이관 전 표시가 0개다", () => {
    expect(marked, `표시가 남은 파일: ${marked.join(", ")}`).toEqual([]);
  });

  // 저장소 표시가 0인 뒤에도 지키는 의미: 수집기가 표시 파일을 찾고 표시 없는 TSX는 건너뛴다(임시 픽스처).
  it("수집기는 표시가 있는 TSX를 찾고 없는 TSX는 건너뛴다(공허 방지 — 픽스처)", () => {
    const dir = mkdtempSync(resolve(tmpdir(), "collect-marked-"));
    mkdirSync(resolve(dir, "app/(app)/x"), { recursive: true });
    writeFileSync(resolve(dir, "app/(app)/x/page.tsx"), `${MARKERS.tsx}\n${TABLE}`);
    writeFileSync(resolve(dir, "app/(app)/x/clean.tsx"), "export const a = 1;\n");
    expect(collectMarked(dir, "tsx")).toEqual(["app/(app)/x/page.tsx"]);
  });

  it("표시를 떼면 오류가 ≥ 1이다 — 0이면 표시를 지워라", async () => {
    const stale: string[] = [];
    for (const file of marked) {
      const stripped = stripMark(readFileSync(resolve(ROOT, file), "utf8"), MARKERS.tsx);
      if ((await errors(stripped, file)).length === 0) stale.push(file);
    }
    expect(stale, `위반이 없는데 표시가 남은 파일 — 표시를 떼라: ${stale.join(", ")}`).toEqual([]);
  });

  it("표시 문구는 공통 §3 형식 하나뿐이다", () => {
    for (const file of marked) {
      const head = readFileSync(resolve(ROOT, file), "utf8").split("\n").slice(0, 3);
      const lines = head.filter((l) => l.includes("eslint-disable") && l.includes("이관 전"));
      expect(lines, file).toEqual([MARKERS.tsx]);
    }
  });
});

// 시험 데이터 이름 접미어 하한 — 실제 eslint.config.mjs가 그 경로에 주는 규칙으로 검증한다(뒤 블록이 앞을 교체하는 것까지 잡는다).
describe("eslint: test/**의 짧은 무작위 접미어 금지", () => {
  const real = new ESLint({ cwd: ROOT });

  async function found(code: string, filePath: string) {
    const config = (await real.calculateConfigForFile(resolve(ROOT, filePath))) as { rules: Record<string, unknown> };
    const only = new ESLint({
      cwd: ROOT,
      overrideConfigFile: true,
      overrideConfig: [
        { files: ["**/*.ts"], languageOptions: { parser: tseslint.parser } },
        { files: ["**/*.ts"], rules: { "no-restricted-syntax": (config.rules["no-restricted-syntax"] ?? "off") as "off" } },
      ],
    });
    const [result] = await only.lintText(code, { filePath: resolve(ROOT, filePath) });
    return (result?.messages ?? []).filter((m) => m.ruleId === "no-restricted-syntax");
  }

  const FILES = ["test/e2e/x.spec.ts", "test/e2e/helpers/measure.ts", "test/integration/x.test.ts", "test/unit/x.test.ts"];

  it.each(FILES)("%s: 6자보다 짧게 자르면 오류다", async (file) => {
    for (const code of [
      "const a = randomUUID().slice(0, 3);",
      "const a = `기안${randomUUID().slice(0, 4)}`;",
      "const a = crypto.randomUUID().slice(0, 5);",
      "const a = `회수${suffix.slice(0, 4)}`;",
    ]) {
      expect(await found(code, file), code).toHaveLength(1);
    }
  }, 30_000);

  it.each(FILES)("%s: 6자 이상과 날짜 자르기는 통과한다", async (file) => {
    const code = "const a = randomUUID().slice(0, 6) + randomUUID().slice(0, 8) + suffix.slice(0, 6) + today.slice(0, 4);";
    expect(await found(code, file)).toHaveLength(0);
  }, 30_000);

  it("test/e2e의 boundingBox() 금지는 그대로 남는다", async () => {
    expect(await found("await locator.boundingBox();", "test/e2e/x.spec.ts")).toHaveLength(1);
  }, 30_000);
});
