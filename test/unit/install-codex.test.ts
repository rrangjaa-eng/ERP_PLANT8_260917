import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// scripts/install-codex.sh 행동 계약(SessionStart, startup|resume). ChatGPT refresh 토큰은 갱신마다
// 바뀐다 — 재개 때 env의 낡은 사본으로 더 새 auth.json을 덮으면 로그인이 풀린다. 그래서 env 사본의
// last_refresh가 더 새로울 때만 덮는다. 어떤 경로도 토큰 값을 출력하지 않는다.
const SCRIPT = resolve(process.cwd(), "scripts/install-codex.sh");

function auth(refresh: string, lastRefresh: string) {
  return JSON.stringify({ tokens: { refresh_token: refresh, access_token: `at-${refresh}` }, last_refresh: lastRefresh });
}

function run(envAuth: string | undefined, existing?: string, shared?: string) {
  const home = mkdtempSync(join(tmpdir(), "install-codex-"));
  const bin = join(home, ".local", "lib", "codex-cli", "bin");
  mkdirSync(bin, { recursive: true });
  // 설치는 건너뛰도록 진짜 CLI 자리에 이미 같은 버전이 있는 codex를 흉내 낸다.
  writeFileSync(
    join(bin, "codex"),
    '#!/bin/sh\ncase "$1" in --version) echo "codex-cli 0.174.0" ;; login) echo "Logged in using ChatGPT" ;; esac\n',
  );
  chmodSync(join(bin, "codex"), 0o755);
  // 실제 네트워크를 쓰지 않도록 가짜 pnpm을 PATH 맨 앞에 둔다(최신 조회는 실패로 흉내 → 설치된 CLI 유지).
  const stubs = join(home, "stubs");
  mkdirSync(stubs);
  writeFileSync(join(stubs, "pnpm"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(stubs, "pnpm"), 0o755);
  if (existing !== undefined) {
    mkdirSync(join(home, ".codex"));
    writeFileSync(join(home, ".codex", "auth.json"), existing);
  }
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: home,
    CLAUDE_CODE_REMOTE: "true",
    CODEX_AUTH_SHARED_DIR: join(home, "mnt", ".codex-auth"),
  };
  mkdirSync(join(home, "mnt"));
  if (shared !== undefined) {
    mkdirSync(join(home, "mnt", ".codex-auth"), { recursive: true });
    writeFileSync(join(home, "mnt", ".codex-auth", "auth.json"), shared);
  }
  if (envAuth !== undefined) env.CODEX_AUTH_JSON_B64 = Buffer.from(envAuth).toString("base64");
  const result = spawnSync("/bin/bash", [SCRIPT], { env, encoding: "utf8" });
  const file = join(home, ".codex", "auth.json");
  return { result, file, home, output: `${result.stdout}${result.stderr}` };
}

function refreshOf(file: string): string {
  return (JSON.parse(readFileSync(file, "utf8")) as { tokens: { refresh_token: string } }).tokens.refresh_token;
}

describe("scripts/install-codex.sh 자격 복원", () => {
  it("auth.json이 없으면 env 사본을 600으로 쓴다", () => {
    const { result, file } = run(auth("rt-env-0001", "2026-09-01T00:00:00Z"));
    expect(result.status).toBe(0);
    expect(refreshOf(file)).toBe("rt-env-0001");
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("기존 auth.json이 더 새로 갱신됐으면 덮지 않는다(재개)", () => {
    const newer = auth("rt-file-0002", "2026-09-30T00:00:00Z");
    const { result, file, output } = run(auth("rt-env-0001", "2026-09-01T00:00:00Z"), newer);
    expect(result.status).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(newer);
    expect(output).toContain("kept");
  });

  it("env 사본이 더 새로우면(사용자가 값을 갈았으면) 덮는다", () => {
    const { file } = run(auth("rt-env-0003", "2026-10-01T00:00:00Z"), auth("rt-file-0002", "2026-09-30T00:00:00Z"));
    expect(refreshOf(file)).toBe("rt-env-0003");
  });

  it("기존 파일이 깨졌으면 env 사본으로 덮는다", () => {
    const { file } = run(auth("rt-env-0004", "2026-09-01T00:00:00Z"), "{not json");
    expect(refreshOf(file)).toBe("rt-env-0004");
  });

  it("env 사본이 잘못됐으면 쓰지 않고 0으로 끝난다", () => {
    const { result, file } = run("{not json");
    expect(result.status).toBe(0);
    expect(existsSync(file)).toBe(false);
  });

  it("어떤 경로도 토큰 값이나 base64 원문을 출력하지 않는다", () => {
    const envAuth = auth("rt-env-secret-0005", "2026-10-01T00:00:00Z");
    for (const existing of [undefined, auth("rt-file-secret-0006", "2026-10-02T00:00:00Z"), "{bad"]) {
      const { output } = run(envAuth, existing);
      expect(output).not.toContain("secret-000");
      expect(output).not.toContain(Buffer.from(envAuth).toString("base64"));
    }
  });

  it("공유 사본이 더 새로우면 그 사본으로 복원한다(pull)", () => {
    const { file } = run(
      auth("rt-env-0001", "2026-09-01T00:00:00Z"),
      undefined,
      auth("rt-shared-0007", "2026-12-01T00:00:00Z"),
    );
    expect(refreshOf(file)).toBe("rt-shared-0007");
  });

  it("복원한 자격을 공유 사본에 시드한다(push)", () => {
    const { home } = run(auth("rt-env-0001", "2026-09-01T00:00:00Z"));
    expect(refreshOf(join(home, "mnt", ".codex-auth", "auth.json"))).toBe("rt-env-0001");
  });
});

describe("scripts/install-codex.sh 래퍼 설치", () => {
  it("~/.local/bin/codex에 실행 가능한 래퍼를 두고 경로를 박는다", () => {
    const { home } = run(auth("rt-env-0001", "2026-09-01T00:00:00Z"));
    const wrapper = join(home, ".local", "bin", "codex");
    expect(statSync(wrapper).mode & 0o111).not.toBe(0);
    const body = readFileSync(wrapper, "utf8");
    expect(body).not.toContain("@SYNC_SCRIPT@");
    expect(body).not.toContain("@REAL_CODEX@");
    expect(body).toContain(join(home, ".local", "lib", "codex-cli", "bin", "codex"));
    expect(body).toContain(resolve(process.cwd(), "scripts/codex-auth-sync.sh"));
  });
});

describe("scripts/install-codex.sh 진짜 CLI 검증", () => {
  function runStub(pnpmBody: string, installedVersion?: string, envAuth?: string) {
    const home = mkdtempSync(join(tmpdir(), "install-codex-"));
    const stubs = join(home, "stubs");
    mkdirSync(stubs);
    mkdirSync(join(home, "mnt"));
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    writeFileSync(join(home, ".local", "bin", "codex"), "OLD-CODEX");
    writeFileSync(join(stubs, "pnpm"), `#!/bin/bash\necho "$*" >> "${home}/pnpm.log"\n${pnpmBody}\n`);
    // timeout 스텁: 받은 인자를 남기고 시간 제한 값만 떼어 그대로 실행한다.
    writeFileSync(join(stubs, "timeout"), `#!/bin/sh\necho "$*" >> "${home}/timeout.log"\nshift\nexec "$@"\n`);
    chmodSync(join(stubs, "timeout"), 0o755);
    chmodSync(join(stubs, "pnpm"), 0o755);
    if (installedVersion !== undefined) {
      const dir = join(home, ".local", "lib", "codex-cli", "bin");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "codex"), `#!/bin/sh\necho "codex-cli ${installedVersion}"\n`);
      chmodSync(join(dir, "codex"), 0o755);
    }
    const real = join(home, ".local", "lib", "codex-cli", "bin", "codex");
    const result = spawnSync("/bin/bash", [SCRIPT], {
      env: {
        ...(envAuth === undefined ? {} : { CODEX_AUTH_JSON_B64: Buffer.from(envAuth).toString("base64") }),
        NODE_ENV: "test",
        PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: home,
        CLAUDE_CODE_REMOTE: "true",
        CODEX_AUTH_SHARED_DIR: join(home, "mnt", ".codex-auth"),
      },
      encoding: "utf8",
    });
    return { result, home, real, output: `${result.stdout}${result.stderr}` };
  }
  const makeReal = `mkdir -p "$HOME/.local/lib/codex-cli/bin"; printf '#!/bin/sh\\necho "codex-cli 0.174.0"\\n' > "$HOME/.local/lib/codex-cli/bin/codex"; chmod +x "$HOME/.local/lib/codex-cli/bin/codex"`;

  it("pnpm이 성공했다고 해도 진짜 CLI가 없으면 옛 ~/.local/bin/codex를 지우지 않고 0으로 끝난다", () => {
    const { result, home, output } = runStub("exit 0");
    expect(result.status).toBe(0);
    expect(readFileSync(join(home, ".local", "bin", "codex"), "utf8")).toBe("OLD-CODEX");
    expect(output).toContain("install-codex:");
    expect(output).toContain("not");
  });

  it("첫 설치가 진짜 CLI를 못 만들면 --force로 한 번 더 설치하고 검증되면 래퍼로 바꾼다", () => {
    const { result, home, real } = runStub(`case "$*" in *--force*) ${makeReal} ;; esac`);
    expect(result.status).toBe(0);
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).toContain("--force");
    expect(existsSync(real)).toBe(true);
    expect(readFileSync(join(home, ".local", "bin", "codex"), "utf8")).toContain(real);
  });

  it("레지스트리 최신 버전을 설치한다(고정 버전이 아니다)", () => {
    const { home } = runStub('case "$1" in view) echo 0.178.0 ;; esac');
    const log = readFileSync(join(home, "pnpm.log"), "utf8");
    expect(log).toContain("view @openai/codex version");
    expect(log).toContain("@openai/codex@0.178.0");
  });

  it("설치된 CLI가 이미 최신이면 다시 설치하지 않는다", () => {
    const { home } = runStub('case "$1" in view) echo 0.178.0 ;; esac', "0.178.0");
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).not.toContain("add");
  });

  it("최신 조회가 실패하면 이미 설치된 진짜 CLI를 그대로 둔다", () => {
    const { home } = runStub('case "$1" in view) exit 1 ;; esac', "0.176.0");
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).not.toContain("add");
  });

  it("최신 조회가 실패하고 설치된 CLI도 없으면 0.174.0으로 설치한다", () => {
    const { home } = runStub('case "$1" in view) exit 1 ;; esac');
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).toContain("@openai/codex@0.174.0");
  });

  it("최신 조회 결과가 버전 모양이 아니면 무시한다", () => {
    const { home } = runStub('case "$1" in view) echo "ERR! not found" ;; esac', "0.176.0");
    expect(readFileSync(join(home, "pnpm.log"), "utf8")).not.toContain("add");
  });

  it("pnpm add -g를 timeout 180으로 감싼다", () => {
    const { home } = runStub('case "$1" in view) echo 0.178.0 ;; esac');
    expect(readFileSync(join(home, "timeout.log"), "utf8")).toContain("180 pnpm add -g");
  });

  it("업그레이드 설치가 실패해도 동작하던 옛 CLI를 두고 자격 복원·login status까지 이어 간다", () => {
    const { result, home, real, output } = runStub(
      'case "$1" in view) echo 0.178.0 ;; add) exit 1 ;; esac',
      "0.176.0",
      auth("rt-env-0001", "2026-09-01T00:00:00Z"),
    );
    expect(result.status).toBe(0);
    expect(refreshOf(join(home, ".codex", "auth.json"))).toBe("rt-env-0001");
    expect(readFileSync(join(home, ".local", "bin", "codex"), "utf8")).toContain(real);
    expect(output).toContain("keeping");
    expect(output).not.toContain("rt-env-0001");
  });

  it("동작하는 CLI가 전혀 없어도 자격 복원은 한다(래퍼는 옛것을 그대로 둔다)", () => {
    const { result, home } = runStub("exit 1", undefined, auth("rt-env-0002", "2026-09-01T00:00:00Z"));
    expect(result.status).toBe(0);
    expect(refreshOf(join(home, ".codex", "auth.json"))).toBe("rt-env-0002");
    expect(readFileSync(join(home, ".local", "bin", "codex"), "utf8")).toBe("OLD-CODEX");
  });
});
