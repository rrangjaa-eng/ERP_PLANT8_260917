import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// scripts/codex-model.sh 행동 계약: `codex debug models`에서 목록에 보이고(visibility=list) 추론 medium을
// 지원하는 모델 중 priority가 가장 작은 slug 한 줄을 낸다. 조회·파싱 실패면 빈 출력 + exit 0(호출자는 CLI 기본값을 쓴다).
// 가짜 codex를 PATH 맨 앞에 두고, HOME·CODEX_HOME·CODEX_AUTH_SHARED_DIR은 항상 임시 경로로 덮어쓴다.
const SCRIPT = resolve(process.cwd(), "scripts/codex-model.sh");

function levels(...efforts: string[]) {
  return efforts.map((effort) => ({ effort }));
}

function model(slug: string, priority: number, visibility: string, efforts: string[]) {
  return { slug, priority, visibility, supported_reasoning_levels: levels(...efforts) };
}

function run(fakeBody: string | undefined, withStubs?: (fakeBin: string, root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "codex-model-"));
  const fakeBin = join(root, "fakebin");
  mkdirSync(fakeBin);
  if (fakeBody !== undefined) {
    writeFileSync(join(fakeBin, "codex"), fakeBody);
    chmodSync(join(fakeBin, "codex"), 0o755);
  }
  withStubs?.(fakeBin, root);
  // 진짜 codex가 닿지 않도록 PATH는 가짜 bin + node 전용 bin(심볼릭 링크 하나) + 기본 시스템 경로만 둔다(시스템 경로에 codex가 없음을 확인).
  const nodeBin = join(root, "nodebin");
  mkdirSync(nodeBin);
  symlinkSync(process.execPath, join(nodeBin, "node"));
  const result = spawnSync("/bin/bash", [SCRIPT], {
    env: {
      NODE_ENV: "test",
      PATH: `${fakeBin}:${nodeBin}:/usr/bin:/bin`,
      HOME: join(root, "home"),
      CODEX_HOME: join(root, "codex-home"),
      CODEX_AUTH_SHARED_DIR: join(root, "shared"),
    },
    encoding: "utf8",
  });
  return { stdout: result.stdout, status: result.status, root };
}

function fakeJson(models: unknown[]): string {
  return `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify({ models })}\nJSON\n`;
}

describe("scripts/codex-model.sh", () => {
  it("priority가 가장 작은 목록 모델의 slug를 낸다", () => {
    const { stdout, status } = run(
      fakeJson([model("gpt-6.2-astra", 2, "list", ["low", "medium"]), model("gpt-6.3-astra", 1, "list", ["medium", "high"])]),
    );
    expect(status).toBe(0);
    expect(stdout).toBe("gpt-6.3-astra\n");
  });

  it("visibility가 hide인 모델은 priority가 낮아도 고르지 않는다", () => {
    const { stdout } = run(fakeJson([model("gpt-reserve", 0, "hide", ["medium"]), model("gpt-6.3-astra", 1, "list", ["medium"])]));
    expect(stdout).toBe("gpt-6.3-astra\n");
  });

  it("medium을 지원하지 않는 모델은 고르지 않는다", () => {
    const { stdout } = run(fakeJson([model("gpt-x", 1, "list", ["low", "high"]), model("gpt-6.2-astra", 2, "list", ["medium"])]));
    expect(stdout).toBe("gpt-6.2-astra\n");
  });

  it("조건에 맞는 모델이 없으면 빈 출력 + exit 0", () => {
    const { stdout, status } = run(fakeJson([model("gpt-reserve", 1, "hide", ["medium"])]));
    expect(stdout).toBe("");
    expect(status).toBe(0);
  });

  it("codex가 실패하면 빈 출력 + exit 0", () => {
    const { stdout, status } = run("#!/bin/sh\nexit 3\n");
    expect(stdout).toBe("");
    expect(status).toBe(0);
  });

  it("JSON이 아닌 출력이면 빈 출력 + exit 0", () => {
    const { stdout, status } = run("#!/bin/sh\necho not-json\n");
    expect(stdout).toBe("");
    expect(status).toBe(0);
  });

  it("codex debug models를 timeout 30초로 감싸 부른다", () => {
    const { stdout, root } = run(fakeJson([model("gpt-6.3-astra", 1, "list", ["medium"])]), (fakeBin, root) => {
      writeFileSync(join(fakeBin, "timeout"), `#!/bin/sh\necho "$*" >> "${root}/timeout.log"\nshift\nexec "$@"\n`);
      chmodSync(join(fakeBin, "timeout"), 0o755);
    });
    expect(stdout).toBe("gpt-6.3-astra\n");
    const log = readFileSync(join(root, "timeout.log"), "utf8");
    expect(log).toContain("30 codex debug models");
  });

  it("codex가 없어도 빈 출력 + exit 0", () => {
    const { stdout, status } = run(undefined);
    expect(stdout).toBe("");
    expect(status).toBe(0);
  });
});
