import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// scripts/install-codex.sh 행동 계약(SessionStart, startup|resume). Codex 로그인은 환경 설정 스크립트가
// 깐 codex-cloud(GCS 저장소)가 하나로 맡는다 — 이 스크립트는 최신 진짜 CLI만 설치하고, codex-cloud를
// 덮지 않으며, 자격(auth.json·CODEX_AUTH_JSON_B64)은 만지지 않는다. 어떤 경로도 세션을 막지 않는다(항상 0).
const SCRIPT = resolve(process.cwd(), "scripts/install-codex.sh");
const CLOUD = "#!/usr/bin/env python3\n# codex-cloud\nCODEX_STORE_URI = 'gs://x/y'\n";
const OLD_WRAPPER = '#!/bin/bash\nexec bash /repo/scripts/codex-auth-sync.sh pull\n';

interface Options {
  pnpmBody?: string;
  installedVersion?: string;
  localBinCodex?: string;
  claudeEnvFile?: boolean | "empty";
}

function run(opts: Options = {}) {
  const { pnpmBody = "exit 1", installedVersion, localBinCodex, claudeEnvFile } = opts;
  const home = mkdtempSync(join(tmpdir(), "install-codex-"));
  const stubs = join(home, "stubs");
  mkdirSync(stubs);
  writeFileSync(join(stubs, "pnpm"), `#!/bin/bash\necho "$*" >> "${home}/pnpm.log"\n${pnpmBody}\n`);
  // timeout 스텁: 받은 인자를 남기고 시간 제한 값만 떼어 그대로 실행한다.
  writeFileSync(join(stubs, "timeout"), `#!/bin/sh\necho "$*" >> "${home}/timeout.log"\nshift\nexec "$@"\n`);
  chmodSync(join(stubs, "pnpm"), 0o755);
  chmodSync(join(stubs, "timeout"), 0o755);
  const realDir = join(home, ".local", "lib", "codex-cli", "bin");
  const real = join(realDir, "codex");
  if (installedVersion !== undefined) {
    mkdirSync(realDir, { recursive: true });
    writeFileSync(real, `#!/bin/sh\ncase "$1" in login) echo "Logged in using ChatGPT" ;; *) echo "codex-cli ${installedVersion}" ;; esac\n`);
    chmodSync(real, 0o755);
  }
  const localBin = join(home, ".local", "bin", "codex");
  if (localBinCodex !== undefined) {
    mkdirSync(dirname(localBin), { recursive: true });
    writeFileSync(localBin, localBinCodex);
    chmodSync(localBin, 0o755);
  }
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: home,
    CLAUDE_CODE_REMOTE: "true",
  };
  const envFile = join(home, "claude-env.sh");
  if (claudeEnvFile === true) env.CLAUDE_ENV_FILE = envFile;
  if (claudeEnvFile === "empty") env.CLAUDE_ENV_FILE = "";
  const result = spawnSync("/bin/bash", [SCRIPT], { env, encoding: "utf8" });
  return { result, home, real, localBin, envFile, output: `${result.stdout}${result.stderr}` };
}

const makeReal = `mkdir -p "$HOME/.local/lib/codex-cli/bin"; printf '#!/bin/sh\\necho "codex-cli 0.174.0"\\n' > "$HOME/.local/lib/codex-cli/bin/codex"; chmod +x "$HOME/.local/lib/codex-cli/bin/codex"`;

describe("scripts/install-codex.sh codex-cloud 보존", () => {
  it("~/.local/bin/codex가 codex-cloud면 건드리지 않는다", () => {
    const { result, localBin } = run({ installedVersion: "0.174.0", localBinCodex: CLOUD, claudeEnvFile: true });
    expect(result.status).toBe(0);
    expect(readFileSync(localBin, "utf8")).toBe(CLOUD);
    expect(lstatSync(localBin).isSymbolicLink()).toBe(false);
  });

  it("CLAUDE_ENV_FILE이 있으면 CODEX_REAL_BIN으로 진짜 CLI를 가리킨다", () => {
    const { envFile, real } = run({ installedVersion: "0.174.0", localBinCodex: CLOUD, claudeEnvFile: true });
    expect(readFileSync(envFile, "utf8")).toContain(`export CODEX_REAL_BIN="${real}"`);
  });

  it("CLAUDE_ENV_FILE이 비었으면 PATH의 codex를 쓴다고 한 줄 알린다", () => {
    const { result, output, envFile } = run({ installedVersion: "0.174.0", localBinCodex: CLOUD, claudeEnvFile: "empty" });
    expect(result.status).toBe(0);
    expect(existsSync(envFile)).toBe(false);
    expect(output).toContain("codex-cloud will use the codex found on PATH");
  });

  it("진짜 CLI가 동작하지 않으면 CODEX_REAL_BIN을 쓰지 않는다", () => {
    const { result, envFile, localBin } = run({ localBinCodex: CLOUD, claudeEnvFile: true });
    expect(result.status).toBe(0);
    expect(existsSync(envFile)).toBe(false);
    expect(readFileSync(localBin, "utf8")).toBe(CLOUD);
  });
});

describe("scripts/install-codex.sh 옛 래퍼·빈 자리", () => {
  it("옛 폴더 동기화 래퍼는 진짜 CLI로 가는 심볼릭 링크로 바꾸고 알린다", () => {
    const { result, localBin, real, output } = run({ installedVersion: "0.174.0", localBinCodex: OLD_WRAPPER, claudeEnvFile: true });
    expect(result.status).toBe(0);
    expect(lstatSync(localBin).isSymbolicLink()).toBe(true);
    expect(readlinkSync(localBin)).toBe(real);
    expect(output).toContain("codex-cloud");
    expect(output).toContain("without the shared login");
  });

  it("~/.local/bin/codex가 없으면 심볼릭 링크를 만든다", () => {
    const { localBin, real, envFile } = run({ installedVersion: "0.174.0", claudeEnvFile: true });
    expect(readlinkSync(localBin)).toBe(real);
    expect(existsSync(envFile)).toBe(false);
  });

  it("codex-cloud가 아닌 다른 파일(옛 pnpm 실행 스크립트 등)도 진짜 CLI 링크로 바꾼다", () => {
    const { localBin, real, output } = run({
      installedVersion: "0.174.0",
      localBinCodex: '#!/bin/sh\nbasedir=$(dirname "$0")\nexec node "$basedir/../lib/node_modules/@openai/codex/bin/codex.js" "$@"\n',
    });
    expect(readlinkSync(localBin)).toBe(real);
    expect(output).toContain("codex-cloud");
  });
});

describe("scripts/install-codex.sh 자격 비접촉", () => {
  it("CODEX_AUTH_JSON_B64·codex-auth-sync·공유 폴더를 더는 가리키지 않는다", () => {
    const source = readFileSync(SCRIPT, "utf8");
    expect(source).not.toContain("CODEX_AUTH_JSON_B64");
    expect(source).not.toContain("codex-auth-sync.sh");
    expect(source).not.toContain("codex-wrapper.sh");
    expect(source).not.toContain(".codex-auth");
  });

  it("auth.json을 쓰지 않는다", () => {
    const { home } = run({ installedVersion: "0.174.0" });
    expect(existsSync(join(home, ".codex", "auth.json"))).toBe(false);
  });
});

describe("scripts/install-codex.sh 진짜 CLI 검증", () => {
  it("pnpm이 성공했다고 해도 진짜 CLI가 없으면 옛 ~/.local/bin/codex를 그대로 두고 0으로 끝난다", () => {
    const { result, localBin, output } = run({ pnpmBody: "exit 0", localBinCodex: "OLD-CODEX" });
    expect(result.status).toBe(0);
    expect(readFileSync(localBin, "utf8")).toBe("OLD-CODEX");
    expect(output).toContain("install-codex:");
    expect(output).toContain("not");
  });

  it("첫 설치가 진짜 CLI를 못 만들면 --force로 한 번 더 설치한다", () => {
    const { result, home, real } = run({ pnpmBody: `case "$*" in *--force*) ${makeReal} ;; esac` });
    expect(result.status).toBe(0);
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).toContain("--force");
    expect(existsSync(real)).toBe(true);
  });

  it("레지스트리 최신 버전을 설치한다(고정 버전이 아니다)", () => {
    const { home } = run({ pnpmBody: 'case "$1" in view) echo 0.178.0 ;; esac' });
    const log = readFileSync(join(home, "pnpm.log"), "utf8");
    expect(log).toContain("view @openai/codex version");
    expect(log).toContain("@openai/codex@0.178.0");
  });

  it("설치된 CLI가 이미 최신이면 다시 설치하지 않는다", () => {
    const { home } = run({ pnpmBody: 'case "$1" in view) echo 0.178.0 ;; esac', installedVersion: "0.178.0" });
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).not.toContain("add");
  });

  it("최신 조회가 실패하면 이미 설치된 진짜 CLI를 그대로 둔다", () => {
    const { home } = run({ pnpmBody: 'case "$1" in view) exit 1 ;; esac', installedVersion: "0.176.0" });
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).not.toContain("add");
  });

  it("최신 조회가 실패하고 설치된 CLI도 없으면 0.174.0으로 설치한다", () => {
    const { home } = run({ pnpmBody: 'case "$1" in view) exit 1 ;; esac' });
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).toContain("@openai/codex@0.174.0");
  });

  it("최신 조회 결과가 버전 모양이 아니면 무시한다", () => {
    const { home } = run({ pnpmBody: 'case "$1" in view) echo "ERR! not found" ;; esac', installedVersion: "0.176.0" });
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).not.toContain("add");
  });

  it("pnpm add -g를 timeout 180으로 감싼다", () => {
    const { home } = run({ pnpmBody: 'case "$1" in view) echo 0.178.0 ;; esac' });
    expect(readFileSync(join(home, "timeout.log"), "utf8")).toContain("180 pnpm add -g");
  });

  it("업그레이드 설치가 실패해도 동작하던 옛 CLI를 두고 이어 간다", () => {
    const { result, localBin, real, output } = run({
      pnpmBody: 'case "$1" in view) echo 0.178.0 ;; add) exit 1 ;; esac',
      installedVersion: "0.176.0",
      localBinCodex: OLD_WRAPPER,
    });
    expect(result.status).toBe(0);
    expect(readlinkSync(localBin)).toBe(real);
    expect(output).toContain("keeping");
  });

  it("CLAUDE_CODE_REMOTE가 true가 아니면 아무것도 하지 않는다", () => {
    const home = mkdtempSync(join(tmpdir(), "install-codex-"));
    const result = spawnSync("/bin/bash", [SCRIPT], { env: { NODE_ENV: "test", PATH: "/usr/bin:/bin", HOME: home }, encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(existsSync(join(home, ".local"))).toBe(false);
  });
});
