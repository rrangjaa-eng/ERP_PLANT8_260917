import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// scripts/gsd-relativize.sh 행동 계약: 절대경로 @-include에서 앞부분을 지우고, 하나도 안 남으면 exit 0,
// 남으면 남은 수를 알리고 exit 1. 임시 git 저장소에서 실제 스크립트를 돌린다.
const SCRIPT = resolve(process.cwd(), "scripts/gsd-relativize.sh");
const DIRS = ["commands", "agents", "gsd-core"];

function repoWith(line: string) {
  const root = mkdtempSync(join(tmpdir(), "gsd-relativize-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  for (const dir of DIRS) {
    mkdirSync(join(root, ".claude", dir), { recursive: true });
    writeFileSync(join(root, ".claude", dir, "a.md"), `${line}\n`);
  }
  return root;
}

function run(root: string, path = process.env.PATH) {
  const env = { ...process.env, PATH: path };
  const result = spawnSync("/bin/bash", [SCRIPT], { cwd: root, encoding: "utf8", env });
  return { status: result.status, stdout: result.stdout };
}

function contents(root: string) {
  return DIRS.map((dir) => readFileSync(join(root, ".claude", dir, "a.md"), "utf8"));
}

describe("scripts/gsd-relativize.sh", () => {
  it("모두 지우면 남은 수 0을 알리고 exit 0", () => {
    const root = repoWith("see @F:/X/.claude/gsd-core/a.md");
    const { status, stdout } = run(root);
    expect(contents(root)).toEqual(DIRS.map(() => "see @.claude/gsd-core/a.md\n"));
    expect(stdout).toContain("done, remaining occurrences: 0");
    expect(status).toBe(0);
  });

  it("지우지 못한 것이 있으면 남은 수를 알리고 exit 1", () => {
    // 대괄호가 든 경로는 sed 정규식으로 읽혀 지워지지 않는다.
    const root = repoWith("see @/home/a[1]/.claude/gsd-core/a.md");
    const { status, stdout } = run(root);
    expect(stdout).toContain("done, remaining occurrences: 3");
    expect(status).toBe(1);
  });

  it("다른 앞부분의 절대경로가 남으면 성공으로 보고하지 않고, 다시 돌리면 지운다", () => {
    const root = repoWith("see @F:/X/.claude/gsd-core/a.md");
    const other = join(root, ".claude/gsd-core/b.md");
    writeFileSync(other, "see @/home/u/.claude/gsd-core/b.md\n");
    const first = run(root);
    expect(first.stdout).toMatch(/done, remaining occurrences: [1-9]/);
    expect(first.status).toBe(1);
    const second = run(root);
    expect(second.stdout).toContain("done, remaining occurrences: 0");
    expect(second.status).toBe(0);
    expect(readFileSync(other, "utf8")).toBe("see @.claude/gsd-core/b.md\n");
    expect(contents(root)).toEqual(DIRS.map(() => "see @.claude/gsd-core/a.md\n"));
  });

  it("남은 수를 세다 grep이 오류(2)를 내면 성공으로 보고하지 않는다", () => {
    const root = repoWith("see @F:/X/.claude/gsd-core/a.md");
    const bin = join(root, "bin");
    mkdirSync(bin);
    const grep = execFileSync("/bin/bash", ["-c", "command -v grep"], { encoding: "utf8" }).trim();
    // 앞의 두 번(찾기·지울 파일 고르기)은 진짜 grep, 세 번째(남은 수 세기)만 오류를 낸다.
    writeFileSync(
      join(bin, "grep"),
      `#!/bin/bash\necho x >> "${root}/calls"\n[ "$(wc -l < "${root}/calls")" -ge 3 ] && exit 2\nexec ${grep} "$@"\n`,
      { mode: 0o755 },
    );
    const { status, stdout } = run(root, `${bin}:${process.env.PATH}`);
    expect(contents(root)).toEqual(DIRS.map(() => "see @.claude/gsd-core/a.md\n"));
    expect(readFileSync(join(root, "calls"), "utf8")).toBe("x\nx\nx\n");
    expect(stdout).not.toContain("done, remaining occurrences");
    expect(status).not.toBe(0);
  });

  it("절대경로가 없으면 바꾸지 않고 exit 0", () => {
    const root = repoWith("see @.claude/gsd-core/a.md");
    const { status, stdout } = run(root);
    expect(stdout).toContain("nothing to do");
    expect(contents(root)).toEqual(DIRS.map(() => "see @.claude/gsd-core/a.md\n"));
    expect(status).toBe(0);
  });
});
