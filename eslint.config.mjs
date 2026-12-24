import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";
import boundaries from "eslint-plugin-boundaries";
import plant8 from "./eslint/index.mjs";
import restrictions from "./eslint/restrictions.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    settings: {
      // 03-03(D-33/D-34, 03-RESEARCH.md Open Question 1): domain 하위 폴더 단위로
      // 세분화하지 않는다 — "repositories는 domain 안에서만 호출된다"는 이미 이
      // 규칙으로 성립하고, 서브모듈별 경계가 필요하다는 실무 혼선 관측이 아직
      // 없다(YAGNI). Phase 7 전 메뉴 검수에서 혼선이 발견되면 그때 세분화한다.
      "boundaries/elements": [
        { type: "app", pattern: "app/**" },
        { type: "domain", pattern: "domain/**" },
        { type: "repositories", pattern: "repositories/**" },
        { type: "db", pattern: "db/**" },
        { type: "lib", pattern: "lib/**" },
        { type: "scripts", pattern: "scripts/**" },
        { type: "test", pattern: "test/**" },
        { type: "eslint", pattern: "eslint/**" },
        { type: "ui", pattern: "ui/**" },
      ],
    },
    plugins: { boundaries, plant8 },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      // 4계층 경계(app→domain/lib만, domain→app 금지, db는 아무도 import 안 함) — Issue 1·13A
      "boundaries/element-types": [
        "error",
        {
          default: "disallow",
          rules: [
            { from: "app", allow: ["app", "domain", "lib", "ui"] },
            { from: "domain", allow: ["domain", "repositories", "lib"] },
            { from: "repositories", allow: ["repositories", "db", "domain"] },
            // db/client.ts는 lib/env.ts(환경 변수 계약)를 읽어야 한다 — lib는 횡단 모듈
            // 이므로 db→lib 한 방향은 허용(db→domain은 여전히 금지, 01-01 기존 코드).
            { from: "db", allow: ["db", "lib"] },
            { from: "lib", allow: ["lib", "domain", "repositories", "db"] },
            // scripts/design/mark-legacy.mjs가 eslint/restrictions.mjs(app/** 표·dialog 금지 설정)를 읽어
            // 이관 전 표시를 넣는다 — 설정 배열을 두 곳에 복사하지 않는다(04.6-02).
            { from: "scripts", allow: ["scripts", "domain", "repositories", "db", "lib", "eslint"] },
            {
              from: "test",
              // eslint-rules 테스트가 eslint/rules/*.mjs를 직접 import해 규칙을 검증한다.
              // ui는 D-24의 「내 차례」 단위 테스트가 ui/next-turn/build-next-turn-view.ts를
              // import해야 해서 더했다(02-RESEARCH.md 교차 의존 발견).
              allow: [
                "test",
                "app",
                "domain",
                "repositories",
                "db",
                "lib",
                "scripts",
                "eslint",
                "ui",
              ],
            },
            { from: "eslint", allow: ["eslint"] },
            // ui는 순수 표현 계층 — domain/repositories/db/app을 import할 수 없다(D-26).
            { from: "ui", allow: ["ui", "lib"] },
          ],
        },
      ],
      "plant8/require-action-client": ["error", { clients: ["authedActionClient", "publicActionClient"] }],
      "plant8/repository-viewer-param": "error",
      "plant8/money-boundary": "error",
      "plant8/no-row-type-escape": "error",
    },
  },
  // 06.5-06(EP2-C1): SheetJS(`xlsx`)는 lib/xlsx-server.ts 한 곳만 부른다 — 그 래퍼가 `server-only`를 빼는 대신
  // 이 규칙이 클라이언트 번들에 수백 KB가 새는 길을 막는다. 시험은 받은 파일을 다시 읽으려고 직접 부른다.
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs,cjs}"],
    ignores: ["lib/xlsx-server.ts", "test/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "xlsx", message: "xlsx는 lib/xlsx-server.ts에서만 import한다(EP2-C1)" }],
          patterns: [{ group: ["xlsx/*"], message: "xlsx는 lib/xlsx-server.ts에서만 import한다(EP2-C1)" }],
        },
      ],
    },
  },
  // 04.6: app/**의 <table>·<dialog> 직접 그리기 금지(이관 전 파일은 첫 줄 표시로 뺀다)
  ...restrictions,
  {
    files: ["test/**/*.{ts,tsx}", "scripts/codex-design-review/**/*.ts"],
    rules: { "plant8/min-random-suffix": "error" },
  },
  // E2E: boundingBox() 직접 호출 금지 — 스트리밍 숨은 사본이면 null. 공용 도우미 visibleBox()를 쓴다.
  {
    files: ["test/e2e/**/*.ts"],
    ignores: ["test/e2e/helpers/measure.ts", "test/e2e/measure-helpers.spec.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='boundingBox']",
          message: "boundingBox() 직접 호출 금지 — test/e2e/helpers/measure.ts visibleBox()를 쓴다(스트리밍 숨은 사본 null 방지)",
        },
        {
          selector:
            "CallExpression[callee.property.name=/^(evaluate|evaluateAll|evaluateHandle)$/] MemberExpression[property.name=/^(getBoundingClientRect|getClientRects|offsetWidth|offsetHeight|offsetTop|offsetLeft|clientWidth|clientHeight|scrollWidth|scrollHeight)$/]",
          message: "evaluate 안 크기·위치 재기 금지 — measure.ts measurePage/measureLocator/measureAll을 쓴다(스트리밍 숨은 조각에서 0 방지)",
        },
        {
          selector: "CallExpression[callee.property.name='finished']",
          message: "Response.finished() 금지 — Next가 본문을 읽고 요청을 끊으면(net::ERR_ABORTED) requestfailed로 끝나 영영 안 풀린다. 화면에 반영된 결과를 expect로 기다린다",
        },
      ],
    },
  },
  // E2E는 공용 test를 쓴다 — 직접 가져오면 실패 때 증거가 안 남는다.
  {
    files: ["test/e2e/**/*.ts"],
    ignores: ["test/e2e/helpers/test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "@playwright/test", message: "@playwright/test 직접 가져오기 금지 — test/e2e/helpers/test.ts를 쓴다(실패 때 증거 기록)" }],
        },
      ],
    },
  },
  // *.mjs는 tsconfig project service 밖(타입 정보 없음) — type-checked 규칙 제외.
  // money-boundary·no-row-type-escape는 타입 정보가 필수라 그 자체를 끈다
  // (설정 오류로 오인되지 않게).
  {
    files: ["**/*.mjs"],
    extends: [tseslint.configs.disableTypeChecked],
    rules: {
      "plant8/money-boundary": "off",
      "plant8/no-row-type-escape": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "dist/**",
    "playwright-report/**",
    "test-results/**",
    // 벤더링된 GSD·gstack 도구 — 이 앱의 코드가 아니다.
    ".claude/**",
    // eslint-rules 규칙 테스트 픽스처 — 의도적으로 규칙을 위반하는 예시 코드라
    // pnpm lint(실제 앱 스캔) 대상이 아니다. RuleTester가 직접 읽어 검증한다.
    "test/unit/eslint-rules/fixtures/**",
  ]),
]);

export default eslintConfig;
