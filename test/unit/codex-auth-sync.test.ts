import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// scripts/codex-auth-sync.sh · scripts/codex-wrapper.sh 행동 계약. refresh 토큰은 한 번 쓰면 바뀌므로
// 갱신된 auth.json을 공유 사본(/mnt/project-files/.codex-auth/auth.json)에 올리고(push), 실행 전에 내려받는다(pull).
// 더 새로운 쪽(last_refresh)만 이긴다. 어떤 경로도 토큰 값을 출력하지 않고, 운영 실패로 0이 아닌 코드를 내지 않는다.
const SYNC = resolve(process.cwd(), "scripts/codex-auth-sync.sh");
const WRAPPER = resolve(process.cwd(), "scripts/codex-wrapper.sh");

function auth(refresh: string, lastRefresh: string) {
  return JSON.stringify({ tokens: { refresh_token: refresh, access_token: `at-${refresh}` }, last_refresh: lastRefresh });
}

function setup() {
  const root = mkdtempSync(join(tmpdir(), "codex-sync-"));
  const home = join(root, "home");
  const shared = join(root, "mnt", ".codex-auth");
  mkdirSync(join(home, ".codex"), { recursive: true });
  mkdirSync(join(root, "mnt"));
  return { root, home, shared, local: join(home, ".codex", "auth.json"), sharedFile: join(shared, "auth.json") };
}

function put(file: string, content: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function sync(mode: string, env: { home: string; shared: string }, extra: Record<string, string> = {}) {
  const result = spawnSync("/bin/bash", [SYNC, mode], {
    env: {
      NODE_ENV: "test",
      PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: env.home,
      CODEX_AUTH_SHARED_DIR: env.shared,
      ...extra,
    },
    encoding: "utf8",
  });
  return { result, output: `${result.stdout}${result.stderr}` };
}

function refreshOf(file: string): string {
  return (JSON.parse(readFileSync(file, "utf8")) as { tokens: { refresh_token: string } }).tokens.refresh_token;
}

describe("scripts/codex-auth-sync.sh pull", () => {
  it("공유 사본이 더 새로우면 로컬에 600으로 쓴다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    put(s.sharedFile, auth("rt-shared-0002", "2026-12-10T00:00:00Z"));
    const { result } = sync("pull", s);
    expect(result.status).toBe(0);
    expect(refreshOf(s.local)).toBe("rt-shared-0002");
    expect(statSync(s.local).mode & 0o777).toBe(0o600);
  });

  it("공유 사본이 더 오래됐으면 로컬을 덮지 않는다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-10T00:00:00Z"));
    put(s.sharedFile, auth("rt-shared-0002", "2026-12-01T00:00:00Z"));
    sync("pull", s);
    expect(refreshOf(s.local)).toBe("rt-local-0001");
  });

  it("로컬이 없으면 공유 사본을 내려받는다", () => {
    const s = setup();
    put(s.sharedFile, auth("rt-shared-0002", "2026-12-01T00:00:00Z"));
    sync("pull", s);
    expect(refreshOf(s.local)).toBe("rt-shared-0002");
  });

  it("로컬이 깨졌으면 공유 사본으로 덮는다", () => {
    const s = setup();
    put(s.local, "{not json");
    put(s.sharedFile, auth("rt-shared-0002", "2026-12-01T00:00:00Z"));
    sync("pull", s);
    expect(refreshOf(s.local)).toBe("rt-shared-0002");
  });

  it("공유 사본이 깨졌으면 무시한다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    put(s.sharedFile, "{not json");
    const { result } = sync("pull", s);
    expect(result.status).toBe(0);
    expect(refreshOf(s.local)).toBe("rt-local-0001");
  });
});

describe("scripts/codex-auth-sync.sh push", () => {
  it("로컬이 더 새로우면 공유 사본에 600으로 쓴다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-10T00:00:00Z"));
    put(s.sharedFile, auth("rt-shared-0002", "2026-12-01T00:00:00Z"));
    const { result } = sync("push", s);
    expect(result.status).toBe(0);
    expect(refreshOf(s.sharedFile)).toBe("rt-local-0001");
    expect(statSync(s.sharedFile).mode & 0o777).toBe(0o600);
  });

  it("로컬이 더 오래됐으면 공유 사본을 덮지 않는다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    put(s.sharedFile, auth("rt-shared-0002", "2026-12-10T00:00:00Z"));
    sync("push", s);
    expect(refreshOf(s.sharedFile)).toBe("rt-shared-0002");
  });

  it("공유 사본이 없으면 시드한다(디렉터리 생성)", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    sync("push", s);
    expect(refreshOf(s.sharedFile)).toBe("rt-local-0001");
  });

  it("로컬이 깨졌으면 공유 사본을 건드리지 않는다", () => {
    const s = setup();
    put(s.local, "{not json");
    put(s.sharedFile, auth("rt-shared-0002", "2026-12-01T00:00:00Z"));
    const { result } = sync("push", s);
    expect(result.status).toBe(0);
    expect(refreshOf(s.sharedFile)).toBe("rt-shared-0002");
  });

  it("임시파일을 남기지 않는다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    sync("push", s);
    expect(readdirSync(s.shared)).toEqual(["auth.json"]);
  });
});

describe("scripts/codex-auth-sync.sh 공통", () => {
  it("공유 디렉터리의 부모가 없으면 아무것도 안 하고 0으로 끝난다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    const shared = join(s.root, "no-such-parent", ".codex-auth");
    for (const mode of ["pull", "push"]) {
      const { result, output } = sync(mode, { home: s.home, shared });
      expect(result.status).toBe(0);
      expect(output.trim().split("\n")).toHaveLength(1);
    }
    expect(existsSync(join(s.root, "no-such-parent"))).toBe(false);
    expect(refreshOf(s.local)).toBe("rt-local-0001");
  });

  it("어떤 경로도 토큰 값을 출력하지 않는다", () => {
    const cases: Array<[string | undefined, string | undefined]> = [
      [auth("rt-secret-0001", "2026-12-10T00:00:00Z"), auth("rt-secret-0002", "2026-12-01T00:00:00Z")],
      [auth("rt-secret-0003", "2026-12-01T00:00:00Z"), auth("rt-secret-0004", "2026-12-10T00:00:00Z")],
      [`{"tokens":{"refresh_token":"rt-secret-0005"`, auth("rt-secret-0006", "2026-12-10T00:00:00Z")],
      [auth("rt-secret-0007", "2026-12-10T00:00:00Z"), `{"tokens":{"refresh_token":"rt-secret-0008"`],
      [undefined, auth("rt-secret-0009", "2026-12-10T00:00:00Z")],
    ];
    for (const [localContent, sharedContent] of cases) {
      const s = setup();
      if (localContent !== undefined) put(s.local, localContent);
      if (sharedContent !== undefined) put(s.sharedFile, sharedContent);
      for (const mode of ["pull", "push"]) {
        const { output } = sync(mode, s);
        expect(output).not.toContain("secret-000");
      }
    }
  });

  it("알 수 없는 모드도 0으로 끝난다", () => {
    const s = setup();
    expect(sync("bogus", s).result.status).toBe(0);
  });
});

describe("scripts/codex-auth-sync.sh push 임시파일 청소", () => {
  it("공유 디렉터리의 10분 넘은 auth.json.* 임시파일만 지운다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    put(join(s.shared, "auth.json.OLD123"), "stranded");
    put(join(s.shared, "auth.json.NEW456"), "in-flight");
    const old = new Date(Date.now() - 11 * 60 * 1000);
    utimesSync(join(s.shared, "auth.json.OLD123"), old, old);
    sync("push", s);
    expect(readdirSync(s.shared).sort()).toEqual(["auth.json", "auth.json.NEW456"]);
  });
});

describe("scripts/codex-auth-sync.sh needs-lock / lock / unlock", () => {
  const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();

  it("last_refresh가 7일 12시간보다 오래됐으면 needs-lock이 0", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", daysAgo(7.6)));
    expect(sync("needs-lock", s).result.status).toBe(0);
  });

  it("last_refresh가 7일 12시간 이내면 needs-lock이 1", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", daysAgo(7.4)));
    expect(sync("needs-lock", s).result.status).toBe(1);
  });

  it("auth.json이 없거나 공유 디렉터리 부모가 없으면 needs-lock이 1", () => {
    const s = setup();
    expect(sync("needs-lock", s).result.status).toBe(1);
    put(s.local, auth("rt-local-0001", daysAgo(9)));
    expect(sync("needs-lock", { home: s.home, shared: join(s.root, "none", ".codex-auth") }).result.status).toBe(1);
  });

  it("lock은 refresh.lock 디렉터리를 만들고 unlock이 지운다", () => {
    const s = setup();
    expect(sync("lock", s).result.status).toBe(0);
    expect(existsSync(join(s.shared, "refresh.lock"))).toBe(true);
    expect(sync("unlock", s).result.status).toBe(0);
    expect(existsSync(join(s.shared, "refresh.lock"))).toBe(false);
  });

  it("잠금이 살아 있으면 두 번째 lock은 기다리다 경고를 내고 진행하며 잠금은 건드리지 않는다", () => {
    const s = setup();
    sync("lock", s);
    const second = sync("lock", s, { CODEX_LOCK_WAIT_SECS: "2", CODEX_LOCK_POLL_SECS: "1" });
    expect(second.result.status).toBe(0);
    expect(second.output).toContain("lock timeout");
    expect(existsSync(join(s.shared, "refresh.lock"))).toBe(true);
  });

  it("unlock 뒤에는 두 번째 lock이 바로 잡는다", () => {
    const s = setup();
    sync("lock", s);
    sync("unlock", s);
    const second = sync("lock", s, { CODEX_LOCK_WAIT_SECS: "2", CODEX_LOCK_POLL_SECS: "1" });
    expect(second.output).toContain("lock acquired");
  });

  it("10분 넘은 잠금은 낡은 것으로 보고 넘겨받는다", () => {
    const s = setup();
    sync("lock", s);
    const old = new Date(Date.now() - 11 * 60 * 1000);
    utimesSync(join(s.shared, "refresh.lock"), old, old);
    const second = sync("lock", s, { CODEX_LOCK_WAIT_SECS: "2", CODEX_LOCK_POLL_SECS: "1" });
    expect(second.output).toContain("lock acquired");
  });
});

describe("scripts/codex-wrapper.sh", () => {
  function fakeReal(dir: string, body: string) {
    const real = join(dir, "real-codex");
    writeFileSync(real, `#!/bin/bash\n${body}\n`);
    chmodSync(real, 0o755);
    return real;
  }

  function runWrapper(s: ReturnType<typeof setup>, real: string, args: string[], input?: string) {
    return spawnSync("/bin/bash", [WRAPPER, ...args], {
      env: {
        NODE_ENV: "test",
        PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: s.home,
        CODEX_AUTH_SHARED_DIR: s.shared,
        CODEX_REAL_BIN: real,
        CODEX_SYNC_SCRIPT: SYNC,
      },
      input,
      encoding: "utf8",
    });
  }

  it("실행 전 pull, 실행 중 갱신된 auth.json은 공유 사본에 올라가고 종료 코드·stdout이 그대로 전달된다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    put(s.sharedFile, auth("rt-shared-0002", "2026-12-05T00:00:00Z"));
    const real = fakeReal(
      s.root,
      `echo "args=$*"; head -c 5 ; echo; grep -c rt-shared-0002 "$HOME/.codex/auth.json"
printf '%s' '${auth("rt-new-0003", "2026-12-15T00:00:00Z")}' > "$HOME/.codex/auth.json.tmp"; mv "$HOME/.codex/auth.json.tmp" "$HOME/.codex/auth.json"
exit 3`,
    );
    const result = runWrapper(s, real, ["exec", "hi"], "abcdefgh");
    expect(result.status).toBe(3);
    expect(result.stdout).toBe("args=exec hi\nabcde\n1\n");
    expect(refreshOf(s.sharedFile)).toBe("rt-new-0003");
    expect(`${result.stdout}${result.stderr}`).not.toContain("rt-new-0003");
  });

  it("실행 중에도(종료 전) 변경을 몇 초 안에 공유 사본에 올린다", async () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    const real = fakeReal(
      s.root,
      `printf '%s' '${auth("rt-live-0004", "2026-12-15T00:00:00Z")}' > "$HOME/.codex/auth.json.tmp"; mv "$HOME/.codex/auth.json.tmp" "$HOME/.codex/auth.json"
sleep 40`,
    );
    const child = spawn("/bin/bash", [WRAPPER], {
      env: {
        NODE_ENV: "test",
        PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: s.home,
        CODEX_AUTH_SHARED_DIR: s.shared,
        CODEX_REAL_BIN: real,
        CODEX_SYNC_SCRIPT: SYNC,
      },
      stdio: "ignore",
    });
    const deadline = Date.now() + 20000;
    let seen = false;
    while (Date.now() < deadline && !seen) {
      await new Promise((r) => setTimeout(r, 250));
      seen = existsSync(s.sharedFile) && refreshOf(s.sharedFile) === "rt-live-0004";
    }
    child.kill("SIGTERM");
    expect(seen).toBe(true);
  }, 30000);
  it("stdin을 닫고(<&-) 불러도 자식이 실행된다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    const real = fakeReal(s.root, `echo ran; exit 4`);
    const result = spawnSync("/bin/bash", ["-c", `exec "$0" "$@" <&-`, "/bin/bash", WRAPPER], {
      env: {
        NODE_ENV: "test",
        PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: s.home,
        CODEX_AUTH_SHARED_DIR: s.shared,
        CODEX_REAL_BIN: real,
        CODEX_SYNC_SCRIPT: SYNC,
      },
      encoding: "utf8",
    });
    expect(result.status).toBe(4);
    expect(result.stdout).toBe("ran\n");
  });

  it("자식이 시작하자마자 auth.json을 바꿔도(감시 시작 전 경쟁) 실행 중에 공유 사본에 올린다", async () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", "2026-12-01T00:00:00Z"));
    const real = fakeReal(
      s.root,
      `printf '%s' '${auth("rt-fast-0005", "2026-12-15T00:00:00Z")}' > "$HOME/.codex/auth.json.tmp"; mv "$HOME/.codex/auth.json.tmp" "$HOME/.codex/auth.json"
sleep 40`,
    );
    const child = spawn("/bin/bash", [WRAPPER], {
      env: {
        NODE_ENV: "test",
        PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: s.home,
        CODEX_AUTH_SHARED_DIR: s.shared,
        CODEX_REAL_BIN: real,
        CODEX_SYNC_SCRIPT: SYNC,
      },
      stdio: "ignore",
    });
    const deadline = Date.now() + 20000;
    let seen = false;
    while (Date.now() < deadline && !seen) {
      await new Promise((r) => setTimeout(r, 250));
      seen = existsSync(s.sharedFile) && refreshOf(s.sharedFile) === "rt-fast-0005";
    }
    child.kill("SIGTERM");
    expect(seen).toBe(true);
  }, 30000);

  it("래퍼에 SIGTERM이 오면 진짜 CLI도 끝내고 push·unlock을 한 뒤 143으로 끝난다", async () => {
    const s = setup();
    // 갱신 임박(잠금을 잡는다) + 자식이 실행 중 auth.json을 새로 쓴다 → 종료 정리의 push로만 공유 사본에 오른다(감시는 2초 주기).
    put(s.local, auth("rt-local-0001", new Date(Date.now() - 9 * 86400_000).toISOString()));
    const pidFile = join(s.root, "real.pid");
    const real = fakeReal(
      s.root,
      `printf '%s' '${auth("rt-term-0006", new Date().toISOString())}' > "$HOME/.codex/auth.json.tmp"; mv "$HOME/.codex/auth.json.tmp" "$HOME/.codex/auth.json"
echo $$ > "${pidFile}"
exec sleep 300`,
    );
    const child = spawn("/bin/bash", [WRAPPER], {
      env: {
        NODE_ENV: "test",
        PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: s.home,
        CODEX_AUTH_SHARED_DIR: s.shared,
        CODEX_REAL_BIN: real,
        CODEX_SYNC_SCRIPT: SYNC,
      },
      stdio: "ignore",
    });
    const exited = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
    const start = Date.now();
    while (!existsSync(pidFile) && Date.now() - start < 10000) await new Promise((r) => setTimeout(r, 50));
    const realPid = Number(readFileSync(pidFile, "utf8").trim());
    child.kill("SIGTERM");
    const code = await Promise.race([exited, new Promise<string>((r) => setTimeout(() => r("timeout"), 8000))]);
    const alive = (() => {
      try {
        process.kill(realPid, 0);
        return true;
      } catch {
        return false;
      }
    })();
    if (alive) process.kill(realPid, "SIGKILL");
    expect(alive).toBe(false);
    expect(code).toBe(143);
    expect(existsSync(s.sharedFile) && refreshOf(s.sharedFile)).toBe("rt-term-0006");
    expect(existsSync(join(s.shared, "refresh.lock"))).toBe(false);
  }, 30000);

  it("래퍼에 SIGINT가 오면 진짜 CLI가 INT를 받는다(자식이 INT 무시로 시작하지 않는다)", async () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", new Date().toISOString()));
    const marker = join(s.root, "int.marker");
    const ready = join(s.root, "ready");
    const real = fakeReal(
      s.root,
      `trap 'echo got-int > "${marker}"; exit 0' INT
touch "${ready}"
while :; do sleep 0.1; done`,
    );
    const child = spawn("/bin/bash", [WRAPPER], {
      env: {
        NODE_ENV: "test",
        PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: s.home,
        CODEX_AUTH_SHARED_DIR: s.shared,
        CODEX_REAL_BIN: real,
        CODEX_SYNC_SCRIPT: SYNC,
      },
      stdio: "ignore",
    });
    const exited = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
    const start = Date.now();
    while (!existsSync(ready) && Date.now() - start < 10000) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
    child.kill("SIGINT");
    const code = await Promise.race([exited, new Promise<string>((r) => setTimeout(() => r("timeout"), 8000))]);
    if (code === "timeout") child.kill("SIGKILL");
    expect(existsSync(marker)).toBe(true);
    expect(code).toBe(130);
  }, 30000);

  it("갱신이 임박했으면(last_refresh 7.5일+) 실행 중 refresh.lock을 잡고 끝나면 푼다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", new Date(Date.now() - 9 * 86400_000).toISOString()));
    const real = fakeReal(s.root, `[ -d "${s.shared}/refresh.lock" ] && echo locked || echo free`);
    const result = runWrapper(s, real, []);
    expect(result.stdout).toBe("locked\n");
    expect(existsSync(join(s.shared, "refresh.lock"))).toBe(false);
  });

  it("갱신이 임박하지 않았으면 잠그지 않는다", () => {
    const s = setup();
    put(s.local, auth("rt-local-0001", new Date().toISOString()));
    const real = fakeReal(s.root, `[ -d "${s.shared}/refresh.lock" ] && echo locked || echo free`);
    expect(runWrapper(s, real, []).stdout).toBe("free\n");
  });
});
