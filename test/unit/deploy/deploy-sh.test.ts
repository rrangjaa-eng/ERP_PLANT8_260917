import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// scripts/deploy.sh를 가짜 gcloud/docker/curl(fakebin/) 위에서 실행해 순서·분기·
// 거부 조건을 단언한다. 실제 GCP 호출은 전혀 없다 — 01-RESEARCH.md §Pattern 7·8·10.

const REPO_ROOT = process.cwd();
const FAKEBIN = join(REPO_ROOT, "test/unit/deploy/fakebin");

function sh(cmd: string, args: string[], cwd: string): void {
  const result = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed:\n${result.stderr}`);
  }
}

// 07.2-03: 자동 파기 모드 파일 값을 바꿔 임시 저장소를 만든다(기본은 저장소의 dry-run 그대로).
// null이면 모드 파일을 커밋에서 뺀다.
function setupRepo(purgeMode?: string | null): string {
  const repoDir = mkdtempSync(join(tmpdir(), "deploy-repo-"));
  mkdirSync(join(repoDir, "scripts"), { recursive: true });
  mkdirSync(join(repoDir, "infra/monitoring"), { recursive: true });
  cpSync(join(REPO_ROOT, "scripts/deploy.sh"), join(repoDir, "scripts/deploy.sh"));
  cpSync(join(REPO_ROOT, "scripts/rollback.sh"), join(repoDir, "scripts/rollback.sh"));
  cpSync(join(REPO_ROOT, "infra/names.sh"), join(repoDir, "infra/names.sh"));
  if (existsSync(join(REPO_ROOT, "infra/purge-certs-auto.mode"))) {
    cpSync(join(REPO_ROOT, "infra/purge-certs-auto.mode"), join(repoDir, "infra/purge-certs-auto.mode"));
  }
  if (purgeMode === null) {
    rmSync(join(repoDir, "infra/purge-certs-auto.mode"), { force: true });
  } else if (purgeMode !== undefined) {
    writeFileSync(join(repoDir, "infra/purge-certs-auto.mode"), `${purgeMode}\n`);
  }
  cpSync(join(REPO_ROOT, "infra/ar-cleanup-policy.json"), join(repoDir, "infra/ar-cleanup-policy.json"));
  cpSync(join(REPO_ROOT, "infra/monitoring"), join(repoDir, "infra/monitoring"), { recursive: true });
  sh("git", ["init", "-q"], repoDir);
  sh("git", ["config", "user.email", "test@example.test"], repoDir);
  sh("git", ["config", "user.name", "test"], repoDir);
  sh("git", ["add", "-A"], repoDir);
  sh("git", ["commit", "-q", "-m", "init"], repoDir);
  return repoDir;
}

// 배포 모드는 --sha 커밋에서 읽으므로 테스트의 --sha는 저장소에 실제로 있는 커밋이어야 한다.
function headSha(repoDir: string): string {
  return spawnSync("git", ["rev-parse", "HEAD"], { cwd: repoDir, encoding: "utf8" }).stdout.trim();
}

// 모드 파일을 바꾼 커밋을 위에 쌓고 그 SHA를 돌려준다(배포 모드는 --sha 커밋에서 읽는다).
function commitMode(repoDir: string, mode: string): string {
  writeFileSync(join(repoDir, "infra/purge-certs-auto.mode"), `${mode}\n`);
  sh("git", ["add", "-A"], repoDir);
  sh("git", ["commit", "-q", "-m", `mode ${mode}`], repoDir);
  return headSha(repoDir);
}

// 파이프 버퍼(64KB)를 넘겨, 먼저 끝나는 뒤 명령이 앞 명령을 Broken pipe로 실패시키는 크기.
const LONG_LIST = "projects/p/other\n".repeat(20_000);

interface DeployResult {
  status: number | null;
  stdout: string;
  stderr: string;
  log: string;
  stateDir: string;
}

function deploy(
  repoDir: string,
  args: string[],
  opts: {
    env?: Record<string, string>;
    alertEmail?: string | null;
    state?: Record<string, string | true>;
    // 04.3-05(B3): 서명 버킷은 부트스트랩이 만든다 — 기본은 버킷 있음.
    bucketExists?: boolean;
  } = {},
): DeployResult {
  const stateDir = mkdtempSync(join(tmpdir(), "deploy-state-"));
  for (const [name, value] of Object.entries(opts.state ?? {})) {
    writeFileSync(join(stateDir, name), value === true ? "" : value);
  }
  if (opts.bucketExists ?? true) {
    writeFileSync(join(stateDir, "bucket-exists"), "");
  }
  const logDir = mkdtempSync(join(tmpdir(), "deploy-log-"));
  const logPath = join(logDir, "log");
  writeFileSync(logPath, "");

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${FAKEBIN}:${process.env.PATH ?? ""}`,
    DEPLOY_FAKE_STATE: stateDir,
    DEPLOY_FAKE_LOG: logPath,
  };
  if (opts.alertEmail !== null) {
    env.ALERT_EMAIL = opts.alertEmail ?? "ops@example.test";
  } else {
    delete env.ALERT_EMAIL;
  }
  Object.assign(env, opts.env ?? {});

  const result = spawnSync("bash", ["scripts/deploy.sh", ...args], {
    cwd: repoDir,
    env,
    encoding: "utf8",
  });

  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    log: readFileSync(logPath, "utf8"),
    stateDir,
  };
}

function lineIndex(log: string, needle: string): number {
  const lines = log.split("\n");
  return lines.findIndex((line) => line.includes(needle));
}

function jobLine(log: string, jobSuffix: string): string {
  const line = log.split("\n").find((l) => l.startsWith(`run jobs deploy plant8-staging-${jobSuffix} `));
  if (!line) throw new Error(`no run jobs deploy line for ${jobSuffix}`);
  return line;
}

// 04.2-04 Task 1: 스케줄러 잡 인자 계약 — create·update가 같은 인자를 쓴다.
function expectSchedulerArgs(line: string, serviceUrl: string): void {
  expect(line).toContain("--schedule=0 9 * * *");
  expect(line).toContain("--time-zone=Asia/Seoul");
  expect(line).toContain(`--uri=${serviceUrl}/internal/notify-tick `);
  expect(line).toContain("--http-method=POST");
  expect(line).toContain("--oidc-service-account-email=plant8-staging-scheduler@test-proj.iam.gserviceaccount.com");
  // audience는 경로·끝 슬래시 없는 서비스 URL(= BETTER_AUTH_URL)이다.
  expect(line.match(/--oidc-token-audience=(\S+)/)?.[1]).toBe(serviceUrl);
  expect(line).toContain("--max-retry-attempts=0");
  expect(line).toContain("--attempt-deadline=180s");
  expect(line).toContain("--location=asia-northeast3");
  expect(line).toContain("--project=test-proj");
}

describe("deploy.sh — 새 프로젝트(시나리오 1)", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  it("exit 0이고 인프라 ensure → 이미지 → Job → 스모크 → 경보 순서로 gcloud가 호출된다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    // smoke()가 재시도 전에 /·/login·/api/health를 한 번(재시도 없이)
    // 찍어두는 진단 줄만 stderr에 남는다.
    expect(r.stderr).toContain("quick probe (no retry):");
    expect(r.stderr).not.toContain("SmokeFailed");
    expect(r.stderr).not.toContain("deploy failed at");
    expect(r.status).toBe(0);

    const order = [
      "services enable",
      "artifacts repositories create",
      "artifacts repositories set-cleanup-policies",
      "sql instances create",
      "sql databases create",
      "sql users create",
      "secrets create",
      "build --build-arg",
      "push asia-northeast3-docker.pkg.dev",
      "run jobs deploy plant8-staging-db-bootstrap",
      "run jobs execute plant8-staging-db-bootstrap",
      "run jobs execute plant8-staging-migrate",
      "run jobs execute plant8-staging-seed",
      "run deploy plant8-staging ",
      "run services update-traffic plant8-staging ",
      "alpha monitoring policies create",
      "/api/health",
      "sign-in/email",
    ].map((needle) => lineIndex(r.log, needle));

    for (const idx of order) expect(idx).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));

    const deployLine = r.log.split("\n").find((l) => l.startsWith("run deploy plant8-staging "));
    expect(deployLine).toBeDefined();
    expect(deployLine).not.toContain("--no-traffic");
    expect(deployLine).toContain("--min-instances=0");
    expect(deployLine).toContain("--max-instances=3");
    expect(deployLine).toContain("--set-secrets=BETTER_AUTH_SECRET=better-auth-secret-staging:latest");

    const trafficLine = r.log.split("\n").find((l) => l.startsWith("run services update-traffic plant8-staging "));
    expect(trafficLine).toBeDefined();
    expect(trafficLine).toContain("--to-latest");

    const channelsLine = r.log.split("\n").find((l) => l.startsWith("beta monitoring channels list"));
    expect(channelsLine).toContain('--filter=displayName="');
    expect(channelsLine).not.toContain("displayName='");

    const policiesListLine = r.log.split("\n").find((l) => l.startsWith("alpha monitoring policies list"));
    expect(policiesListLine).toContain('--filter=displayName="');
    expect(policiesListLine).not.toContain("displayName='");

    const sqlCreateLine = r.log.split("\n").find((l) => l.startsWith("beta sql instances create"));
    expect(sqlCreateLine).toContain("--tier=db-f1-micro");
    expect(sqlCreateLine).toContain("--no-assign-ip");
    expect(sqlCreateLine).toContain("--database-flags=cloudsql.iam_authentication=on");
    expect(sqlCreateLine).toContain("--backup");
    expect(sqlCreateLine).toContain("--storage-auto-increase");
    expect(sqlCreateLine).toContain("--storage-auto-increase-limit=20");
    expect(sqlCreateLine).not.toContain("--min-instances");
    expect(sqlCreateLine).not.toContain("--max-instances");
    expect(deployLine).not.toContain("--no-assign-ip");
    expect(deployLine).not.toContain("--tier=");

    const cleanupLine = r.log.split("\n").find((l) => l.startsWith("artifacts repositories set-cleanup-policies"));
    expect(cleanupLine).toContain("--policy=");
    expect(cleanupLine).toContain("infra/ar-cleanup-policy.json");

    const signinLine = r.log.split("\n").find((l) => l.includes("sign-in/email"));
    expect(signinLine).toContain("-X POST");
    expect(signinLine).toMatch(/Origin: https:\/\/plant8-staging-/);

    // 04.2-04: 스케줄러 API를 켜고, 스모크가 토큰 없는 notify-tick POST를 찌른다.
    const enableLine = r.log.split("\n").find((l) => l.startsWith("services enable"));
    expect(enableLine).toContain("cloudscheduler.googleapis.com");
    const tickProbe = r.log.split("\n").find((l) => l.includes("/internal/notify-tick") && !l.startsWith("scheduler "));
    expect(tickProbe).toContain("-X POST");
    expect(tickProbe).not.toContain("Authorization");

    expect(r.stdout.trim().split("\n").at(-1)).toMatch(/^SERVICE_URL=https:\/\/plant8-staging-/);
  });

  it("새 서비스의 실제 status.url이 계산한 정본 URL과 다르면 실측값으로 바로잡고 BETTER_AUTH_URL도 갱신한다(2026-09-18: run #14 진단으로 확인 — status.url이 진짜 서비스 주소)", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "describe-url": "https://plant8-staging-67rumhdgba-du.a.run.app" },
    });
    expect(r.status).toBe(0);
    // 최초 배포는 서비스가 없어 주소를 미리 알 수 없다 — 배포 후 교정 경로가 남는다.
    expect(r.stderr).toContain("differs from actual status.url");

    const updateLine = r.log.split("\n").find((l) => l.startsWith("run services update plant8-staging "));
    expect(updateLine).toBeDefined();
    expect(updateLine).toContain("--update-env-vars=BETTER_AUTH_URL=https://plant8-staging-67rumhdgba-du.a.run.app");

    expect(r.stdout.trim().split("\n").at(-1)).toBe("SERVICE_URL=https://plant8-staging-67rumhdgba-du.a.run.app");

    const healthLine = r.log.split("\n").find((l) => l.includes("/api/health"));
    expect(healthLine).toContain("https://plant8-staging-67rumhdgba-du.a.run.app/api/health");
  });

  it("잡이 없으면 서비스 배포 뒤 notify-tick 스케줄러 잡을 매일 09:00 KST·OIDC로 만든다(04.2-04)", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");

    const describeIdx = lineIndex(r.log, "scheduler jobs describe plant8-staging-notify-tick");
    expect(describeIdx).toBeGreaterThan(-1);
    // SERVICE_URL이 확정된 뒤(서비스 배포 뒤)에만 잡을 만든다.
    expect(describeIdx).toBeGreaterThan(lineIndex(r.log, "run deploy plant8-staging "));

    const createLines = lines.filter((l) => l.startsWith("scheduler jobs create http plant8-staging-notify-tick "));
    expect(createLines).toHaveLength(1);
    expect(lines.findIndex((l) => l.startsWith("scheduler jobs create http"))).toBeGreaterThan(describeIdx);
    expect(r.log).not.toContain("scheduler jobs update");
    const serviceUrl = r.stdout.trim().split("\n").at(-1)!.replace(/^SERVICE_URL=/, "");
    expectSchedulerArgs(createLines[0]!, serviceUrl);

    // 앱은 누가 불러야 하는지 안다 — 기대 호출자 이메일이 서비스 env에 들어간다.
    const deployLine = lines.find((l) => l.startsWith("run deploy plant8-staging "));
    expect(deployLine).toContain("NOTIFY_TICK_SCHEDULER_SA=plant8-staging-scheduler@test-proj.iam.gserviceaccount.com");
  });
});

describe("deploy.sh — 기존 서비스·이미지(시나리오 2)", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  it("docker build를 건너뛰고 바로 100% 트래픽으로 재배포한 뒤 경보를 upsert하고 실제 주소로 스모크한다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj", "--sha", headSha(repoDir)], {
      state: {
        "service-exists": true,
        "image-exists": true,
        "policy-exists": true,
        "describe-url": "https://plant8-staging-abc123-du.a.run.app",
        serving: "plant8-staging-00001-abc",
      },
    });
    expect(r.status).toBe(0);
    expect(r.log).not.toMatch(/^(docker )?build /m);

    // 카나리(--no-traffic/--tag) 단계 없이 신규 배포와 동일하게 바로 100%
    // 트래픽으로 배포한다(2026-09-18 — 태그 전용 URL 라우팅 지연 문제로
    // 카나리 단계 자체를 없앰). 다만 과거 --no-traffic 배포가 트래픽을
    // 특정 리비전에 고정해 놨을 수 있어(실제 재현) update-traffic
    // --to-latest는 그대로 매번 호출한다.
    const deployLine = r.log.split("\n").find((l) => l.startsWith("run deploy plant8-staging "));
    expect(deployLine).not.toContain("--no-traffic");
    expect(deployLine).not.toContain("--tag=");

    const trafficLine = r.log.split("\n").find((l) => l.startsWith("run services update-traffic plant8-staging "));
    expect(trafficLine).toBeDefined();
    expect(trafficLine).toContain("--to-latest");

    // 기존 서비스는 배포 **전에** status.url을 읽어 그 값으로 배포한다(2026-09-19
    // SC6 재정의). 그래서 위 배포 호출 자체가 실측 주소를 들고 있고, 배포 후
    // 교정용 `services update`는 더 이상 없다 — 리비전이 하나만 생긴다.
    expect(deployLine).toContain("BETTER_AUTH_URL=https://plant8-staging-abc123-du.a.run.app");
    expect(r.log).not.toContain("run services update plant8-staging");

    const healthLine = r.log.split("\n").find((l) => l.includes("/api/health"));
    expect(healthLine).toContain("https://plant8-staging-abc123-du.a.run.app/api/health");

    const order = [
      "run deploy plant8-staging ",
      "run services update-traffic plant8-staging ",
      "alpha monitoring policies update",
      "/api/health",
      "sign-in/email",
    ].map((n) => lineIndex(r.log, n));
    for (const idx of order) expect(idx).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(r.log).not.toContain("alpha monitoring policies create");

    const channelsLine = r.log.split("\n").find((l) => l.startsWith("beta monitoring channels list"));
    expect(channelsLine).toContain('--filter=displayName="');

    const policiesUpdateArgLine = r.log.split("\n").find((l) => l.startsWith("alpha monitoring policies list"));
    expect(policiesUpdateArgLine).toContain('--filter=displayName="');

    expect(r.stderr).toContain("using actual status.url");
    expect(r.stdout.trim().split("\n").at(-1)).toBe("SERVICE_URL=https://plant8-staging-abc123-du.a.run.app");
  });

  it("잡이 이미 있으면 create가 아니라 update http로 같은 인자를 다시 적용한다(04.2-04)", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: {
        "service-exists": true,
        "image-exists": true,
        "describe-url": "https://plant8-staging-abc123-du.a.run.app",
        "scheduler-job": true,
      },
    });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    expect(r.log).not.toContain("scheduler jobs create");
    const updateLines = lines.filter((l) => l.startsWith("scheduler jobs update http plant8-staging-notify-tick "));
    expect(updateLines).toHaveLength(1);
    expectSchedulerArgs(updateLines[0]!, "https://plant8-staging-abc123-du.a.run.app");
    expect(lineIndex(r.log, "scheduler jobs describe plant8-staging-notify-tick")).toBeGreaterThan(
      lineIndex(r.log, "run deploy plant8-staging "),
    );
    const deployLine = lines.find((l) => l.startsWith("run deploy plant8-staging "));
    expect(deployLine).toContain("NOTIFY_TICK_SCHEDULER_SA=plant8-staging-scheduler@test-proj.iam.gserviceaccount.com");
  });
});

describe("deploy.sh — 거부·실패 경로", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });
  afterEach(() => {
    // no-op — 각 테스트가 자기 repoDir을 새로 만든다.
  });

  it("더티 트리에서는 gcloud 호출 전에 exit 2로 거부한다", () => {
    writeFileSync(join(repoDir, "untracked.txt"), "dirty");
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(2);
    expect(r.log).toBe("");
    expect(r.stderr).toContain("dirty");
  });

  it("migrate Job이 exit 3(PoolRuleViolation 로그)로 실패하면 PoolRuleViolation으로 중단한다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-migrate": "3" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("PoolRuleViolation");
    expect(r.log).not.toMatch(/^run deploy /m);
  });

  it("migrate Job이 일반 실패(로그에 pool_rule 없음)면 migration failed로 중단한다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-migrate": "1" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("migration failed");
  });

  // 03: 권한표·노출표는 마이그레이션이 아니라 domain/seed에서 파생된다 —
  // 시드가 돌지 않으면 can()이 전부 거부해 서비스가 올라가도 아무 메뉴가
  // 안 보인다. 실패하면 그 상태로 트래픽을 받지 않도록 중단한다.
  it("seed Job이 실패하면 seed failed로 중단하고 서비스를 배포하지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-seed": "1" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("seed failed");
    expect(r.log).not.toMatch(/^run deploy /m);
  });

  it("기존 서비스에서 health가 503이면 SmokeFailed로 exit 1하고 롤백을 한 번 시도한다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "service-exists": true, "image-exists": true, health: "503" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SmokeFailed");
    // SC6 재정의: 나쁜 리비전을 100%에 남겨두지 않는다. 이 시나리오에는 되돌릴
    // 리비전 상태를 주지 않았으므로 롤백은 실패하지만, 시도 자체와 그 실패가
    // 조용히 넘어가지 않고 stderr에 남는 것이 계약이다.
    expect(r.stderr).toContain("rolling back to the previous deployment");
    expect(r.stderr).toContain("rollback FAILED");
  });

  it("health가 200이어도 본문이 ok:true가 아니면 SmokeFailed다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "service-exists": true, "image-exists": true, "health-body": '{"ok":false}' },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SmokeFailed: /api/health did not return ok:true");
  });

  it("health 본문이 길어도 ok:true면 정상으로 보고 롤백하지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "service-exists": true, "image-exists": true, "health-body": `{"ok":true}\n${LONG_LIST}` },
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain("rolling back");
  });

  it("사용자 목록이 길어도 이미 있는 IAM DB 사용자를 다시 만들지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "iam-user-created": `plant8-staging-runtime@test-proj.iam\n${LONG_LIST}` },
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.log).toContain("sql users list");
    expect(r.log).not.toContain("sql users create plant8-staging-runtime@test-proj.iam");
  });

  it("VPC 피어링이 없으면 부트스트랩을 안내하고 멈춘다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "no-vpc-peering": true },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("private services access missing");
  });

  it("같은 이름의 알림 채널이 여럿이어도 새로 만들지 않고 배포를 마친다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "channel-name": `projects/p/notificationChannels/1\n${LONG_LIST}` },
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.log).not.toContain("beta monitoring channels create");
  });

  it("sign-in이 403이면 origin 불일치로 SmokeFailed하고 BETTER_AUTH_URL을 stderr에 남긴다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "service-exists": true, "image-exists": true, signin: "403" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SmokeFailed: origin check");
    expect(r.stderr).toContain("BETTER_AUTH_URL");
  });

  it("배포 셸에 NOTIFY_TICK_OIDC_DISABLED가 있으면 어떤 gcloud 호출보다 먼저 exit 2로 거부한다(Issue 6)", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      env: { NOTIFY_TICK_OIDC_DISABLED: "1" },
    });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("NOTIFY_TICK_OIDC_DISABLED");
    expect(r.log).toBe("");
  });

  it("토큰 없는 notify-tick POST가 404면 Cloud Run 엣지가 경로를 먹은 것으로 SmokeFailed(D-4214)", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "service-exists": true, "image-exists": true, "notify-tick": "404" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/SmokeFailed: .*\/internal\/notify-tick.*edge/);
  });

  it("토큰 없는 notify-tick POST가 200이면 OIDC 검증이 꺼진 것으로 SmokeFailed(D-4214)", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "service-exists": true, "image-exists": true, "notify-tick": "200" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/SmokeFailed: .*\/internal\/notify-tick.*OIDC/);
  });

  it("임의 gcloud 하위 명령이 실패하면 exit 1과 'deploy failed at <함수명>'을 stderr 마지막 줄에 남긴다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-gcloud": "beta sql instances create" },
    });
    expect(r.status).toBe(1);
    const lastLine = r.stderr.trim().split("\n").at(-1);
    expect(lastLine).toBe("deploy failed at ensure_sql_instance");
  });

  it("--dry-run은 실제 명령을 실행하지 않고 '+ …'만 출력한다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj", "--dry-run"]);
    expect(r.status).toBe(0);
    expect(r.log).toBe("");
    expect(r.stdout).toMatch(/^\+ gcloud run deploy/m);
  });

  it("--env가 staging|prod가 아니면 exit 2", () => {
    const r = deploy(repoDir, ["--env", "qa", "--project", "test-proj"]);
    expect(r.status).toBe(2);
  });

  it("--project가 없으면 exit 2", () => {
    const r = deploy(repoDir, ["--env", "staging"]);
    expect(r.status).toBe(2);
  });

  it("ALERT_EMAIL이 없으면 exit 2", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], { alertEmail: null });
    expect(r.status).toBe(2);
  });
});

describe("deploy.sh — 다른 프로젝트/리전으로도 같은 시퀀스", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  it("--project other-proj --region us-central1이 전 gcloud 자원 호출과 이미지 경로에 반영된다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "other-proj", "--region", "us-central1"]);
    expect(r.status).toBe(0);
    const resourceLines = r.log
      .split("\n")
      .filter((l) => /^(services|artifacts|sql|secrets|run) /.test(l) && l !== "");
    for (const line of resourceLines) {
      expect(line).toContain("--project=other-proj");
    }
    expect(r.log).toMatch(/us-central1-docker\.pkg\.dev\/other-proj\/plant8\/app:[0-9a-f]+/);
  });
});

describe("deploy.sh — Job 환경 계약(시나리오 9)", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  it("Job 8개 모두 APP_ENV·BETTER_AUTH_URL·BETTER_AUTH_SECRET을 갖고, DB_ADMIN_PASSWORD는 db-bootstrap에만 있다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(0);

    const deployLines = r.log.split("\n").filter((l) => l.startsWith("run jobs deploy plant8-staging-"));
    expect(deployLines).toHaveLength(8);
    for (const line of deployLines) {
      expect(line).toContain("APP_ENV=staging");
      expect(line).toContain("BETTER_AUTH_URL=https://plant8-staging-");
      expect(line).toContain("BETTER_AUTH_SECRET=better-auth-secret-staging:latest");
    }

    const dbBootstrap = jobLine(r.log, "db-bootstrap");
    const migrate = jobLine(r.log, "migrate");
    const account = jobLine(r.log, "account");

    expect(dbBootstrap).toContain("DB_ADMIN_PASSWORD=db-admin-password-staging:latest");
    expect(migrate).not.toContain("DB_ADMIN_PASSWORD");
    expect(account).not.toContain("DB_ADMIN_PASSWORD");

    expect(migrate).toContain("MAX_INSTANCES=3");
    expect(migrate).toContain("DB_POOL_MAX=5");
    expect(dbBootstrap).not.toContain("MAX_INSTANCES=");
    expect(account).not.toContain("MAX_INSTANCES=");

    expect(account).toContain("--command=node,dist/cli/account-cli.mjs");
    expect(account).not.toContain("--args=");
    expect(dbBootstrap).toContain("--command=node ");
    expect(dbBootstrap).toContain("--args=dist/cli/db-bootstrap.mjs");
    expect(migrate).toContain("--command=node ");
    expect(migrate).toContain("--args=dist/cli/migrate-runner.mjs");

    const seed = jobLine(r.log, "seed");
    expect(seed).toContain("--command=node ");
    expect(seed).toContain("--args=dist/cli/seed-master.mjs");
    expect(seed).not.toContain("DB_ADMIN_PASSWORD");

    const restore = jobLine(r.log, "restore");
    expect(restore).toContain("--command=node,dist/cli/restore-rehearsal-cli.mjs");
    expect(restore).not.toContain("--args=");
    expect(restore).toContain("CLOUD_SQL_CONNECTION_NAME=");
    expect(restore).not.toContain("DB_ADMIN_PASSWORD");

    // 04.3-12: 확인증 파기 Job — 데이터 키 없이 서명 버킷 이름만, 실행은 사람(배포는 만들기만).
    const purge = jobLine(r.log, "purge-certs");
    expect(purge).toContain("--command=node,dist/cli/purge-certs.mjs");
    expect(purge).not.toContain("--args=");
    expect(purge).toContain("CERT_SIGNATURE_BUCKET=test-proj-plant8-staging-cert-signatures");
    expect(purge).toContain("BETTER_AUTH_SECRET=better-auth-secret-staging:latest");
    expect(purge).not.toContain("APP_DATA_KEY");
    expect(purge).not.toContain("DB_ADMIN_PASSWORD");
    expect(r.log).not.toContain("run jobs execute plant8-staging-purge-certs");

    // 08-04(D8-05): 전환 Job — 배포는 만들기만 하고, cutover.yml이 execute --args로 apply를 넘긴다.
    const cutover = jobLine(r.log, "cutover");
    expect(cutover).toContain("--command=node,dist/cli/cutover-cli.mjs");
    // 08-04 /review(Opus 독립 검토 P3-1): 저장된 args를 빈 값으로 고정 — 손으로 update한 --apply가 다음 dry-run 실행에 남지 않게.
    expect(cutover).toMatch(/--args=(\s|$)/);
    expect(cutover).not.toContain("--apply");
    expect(cutover).toContain("GCP_PROJECT_ID=test-proj");
    expect(cutover).toContain("CLOUD_SQL_INSTANCE_ID=plant8-staging-db");
    expect(cutover).toContain("STORAGE_DRIVER=gcs");
    expect(cutover).toContain("GCS_EVIDENCE_BUCKET=test-proj-plant8-staging-evidence");
    expect(cutover).toContain("--set-secrets=BETTER_AUTH_SECRET=better-auth-secret-staging:latest");
    expect(cutover).not.toContain("APP_DATA_KEY");
    expect(cutover).not.toContain("DB_ADMIN_PASSWORD");
    expect(cutover).toContain("--task-timeout=15m");
    expect(cutover).toContain("--max-retries=0");
    expect(cutover).toContain("--service-account=plant8-staging-runtime@test-proj.iam.gserviceaccount.com");
    expect(r.log).not.toContain("run jobs execute plant8-staging-cutover");
    expect(r.log.split("\n").filter((l) => l.startsWith("run jobs deploy ") && l.includes("--args=--apply"))).toHaveLength(0);
  });

  // 08-04(eng 검토 1회차 B2): 전환 Job은 스모크 통과 뒤에만 바뀐다 — 거부된 이미지 · 옛 스키마로 apply가 돌지 않게.
  it("cutover Job은 알림(스모크 바로 앞) · 스모크 · 자동 파기 Job 배포보다 뒤에 배포된다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(0);
    const cutover = lineIndex(r.log, "run jobs deploy plant8-staging-cutover ");
    expect(cutover).toBeGreaterThan(-1);
    expect(cutover).toBeGreaterThan(lineIndex(r.log, "alpha monitoring policies create"));
    const lastSmoke = r.log.split("\n").reduce((acc, l, i) => (l.includes("/internal/notify-tick") && l.includes("-X POST") ? i : acc), -1);
    expect(lastSmoke).toBeGreaterThan(-1);
    expect(cutover).toBeGreaterThan(lastSmoke);
    expect(cutover).toBeGreaterThan(lineIndex(r.log, "run jobs deploy plant8-staging-purge-certs-auto "));
  });

  it.each(["1", "3"])("migrate가 실패(fail-migrate %s)하면 cutover Job을 배포하지 않는다", (code) => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], { state: { "fail-migrate": code } });
    expect(r.status).toBe(1);
    expect(r.log).not.toContain("run jobs deploy plant8-staging-cutover ");
  });

  it("스모크가 실패하면 cutover Job을 배포하지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], { state: { health: "503" } });
    expect(r.status).toBe(1);
    expect(r.log).not.toContain("run jobs deploy plant8-staging-cutover ");
  });
});

describe("deploy.sh — --domain 자리만(시나리오 10)", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  it("도메인 매핑 명령을 호출하지 않고 stderr에 deferred·Phase 2 안내만 남긴다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj", "--domain", "erp.example.test"]);
    expect(r.status).toBe(0);
    expect(r.log).not.toContain("domain-mappings");
    expect(r.stderr).toContain("deferred");
    expect(r.stderr).toContain("Phase 2");
  });
});

describe("deploy.sh — 프로덕션은 빌드하지 않는다(시나리오 11)", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  it("이미지가 없으면 ProdImageMissing으로 즉시 중단하고 어떤 ensure 단계도 실행하지 않는다", () => {
    const r = deploy(repoDir, ["--env", "prod", "--project", "test-proj", "--sha", headSha(repoDir)]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("ProdImageMissing");
    expect(r.log).not.toMatch(/build --build-arg/);
    expect(r.log).not.toMatch(/^beta sql instances create/m);
    expect(r.log).not.toMatch(/^run jobs execute/m);
    expect(r.log).not.toMatch(/^run deploy /m);
  });

  it("이미지가 있으면 docker build 없이 run deploy plant8-prod까지 진행한다", () => {
    const r = deploy(repoDir, ["--env", "prod", "--project", "test-proj", "--sha", headSha(repoDir)], {
      state: { "image-exists": true },
    });
    expect(r.status).toBe(0);
    expect(r.log).not.toMatch(/build --build-arg/);
    expect(r.log).toMatch(/^run deploy plant8-prod /m);
  });
});

// SC6 재정의(2026-09-19 사용자 결정): 카나리(0%→스모크→100%)는 태그 전용 URL이
// 이 프로젝트에서 라우팅되지 않아 01-07에서 제거됐다. 계약을 절차가 아니라 결과로
// 바꾼다 — "스모크에 실패한 리비전이 트래픽을 계속 받는 상태로 끝나지 않는다".
describe("deploy.sh — 배포당 리비전 하나(선행 URL 확정)", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  it("기존 서비스면 배포 전에 status.url을 읽어 BETTER_AUTH_URL에 넣고, 교정용 재배포를 하지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: {
        "service-exists": true,
        "image-exists": true,
        "describe-url": "https://plant8-staging-hash-du.a.run.app",
      },
    });
    expect(r.status).toBe(0);

    // 배포 호출 자체가 실측 URL을 BETTER_AUTH_URL로 들고 있어야 한다.
    const deployLine = r.log.split("\n").find((l) => l.startsWith("run deploy plant8-staging "));
    expect(deployLine).toBeDefined();
    expect(deployLine).toContain("BETTER_AUTH_URL=https://plant8-staging-hash-du.a.run.app");

    // 교정용 `services update --update-env-vars BETTER_AUTH_URL=...`가 없어야 한다.
    expect(r.log).not.toContain("run services update plant8-staging");
  });

  it("최초 배포(서비스 없음)는 주소를 미리 알 수 없어 교정용 재배포가 남는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "describe-url": "https://plant8-staging-hash-du.a.run.app" },
    });
    expect(r.status).toBe(0);
    expect(r.log).toContain("run services update plant8-staging");
  });
});

describe("deploy.sh — 확인증 환경 게이트(E3-07)", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  it("스테이징 배포의 run deploy plant8-staging 줄에 CERT_FEATURE_ALLOWED=true가 있다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(0);
    const deployLine = r.log.split("\n").find((l) => l.startsWith("run deploy plant8-staging "));
    expect(deployLine).toBeDefined();
    expect(deployLine).toContain("CERT_FEATURE_ALLOWED=true");
  });

  it("프로덕션 배포 로그의 어떤 줄에도 CERT_FEATURE_ALLOWED가 없다", () => {
    const r = deploy(repoDir, ["--env", "prod", "--project", "test-proj", "--sha", headSha(repoDir)], {
      state: { "image-exists": true },
    });
    expect(r.status).toBe(0);
    expect(r.log).not.toContain("CERT_FEATURE_ALLOWED");
  });
});

describe("deploy.sh — 서명 버킷(04.3-05)", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  const BUCKET = "gs://test-proj-plant8-staging-cert-signatures";

  it("있는 버킷은 describe → 같은 세 설정으로 update → 런타임에 그 버킷의 objectUser만 바인딩하고, 만들지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");

    const describeIdx = lines.findIndex((l) => l.startsWith(`storage buckets describe ${BUCKET} `));
    const updateIdx = lines.findIndex((l) => l.startsWith(`storage buckets update ${BUCKET} `));
    const bindIdx = lines.findIndex((l) => l.startsWith(`storage buckets add-iam-policy-binding ${BUCKET} `));
    const deployIdx = lines.findIndex((l) => l.startsWith("run deploy plant8-staging "));
    expect(describeIdx).toBeGreaterThan(-1);
    expect(updateIdx).toBeGreaterThan(describeIdx);
    expect(bindIdx).toBeGreaterThan(updateIdx);
    expect(deployIdx).toBeGreaterThan(bindIdx);

    const update = lines[updateIdx];
    expect(update).toContain("--uniform-bucket-level-access");
    expect(update).toContain("--public-access-prevention");
    expect(update).toContain("--clear-soft-delete");
    expect(update).toContain("--no-versioning");

    const bindings = lines.filter((l) => l.startsWith(`storage buckets add-iam-policy-binding ${BUCKET} `));
    expect(bindings).toHaveLength(1);
    expect(bindings[0]).toContain("--member=serviceAccount:plant8-staging-runtime@test-proj.iam.gserviceaccount.com");
    expect(bindings[0]).toContain("--role=roles/storage.objectUser");

    expect(r.log).not.toContain("storage buckets create");
    expect(r.log).not.toMatch(/--role=roles\/storage\.(admin|objectAdmin)/);
    expect(r.log).not.toMatch(/^projects add-iam-policy-binding .*roles\/storage\./m);

    const deployLine = lines[deployIdx];
    expect(deployLine).toContain("CERT_SIGNATURE_BUCKET=test-proj-plant8-staging-cert-signatures");
    const enableLine = lines.find((l) => l.startsWith("services enable"));
    expect(enableLine).toContain("storage.googleapis.com");
  });

  it("프로덕션도 자기 버킷 이름을 서비스 환경 변수로 받는다", () => {
    const r = deploy(repoDir, ["--env", "prod", "--project", "test-proj", "--sha", headSha(repoDir)], {
      state: { "image-exists": true },
    });
    expect(r.status).toBe(0);
    const deployLine = r.log.split("\n").find((l) => l.startsWith("run deploy plant8-prod "));
    expect(deployLine).toContain("CERT_SIGNATURE_BUCKET=test-proj-plant8-prod-cert-signatures");
    expect(r.log).toContain("storage buckets update gs://test-proj-plant8-prod-cert-signatures ");
  });

  it("버킷이 없으면(부트스트랩 전) 서비스를 바꾸기 전에 부트스트랩 단계를 알리고 ensure_cert_bucket에서 멈춘다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], { bucketExists: false });
    expect(r.status).toBe(1);
    const errLines = r.stderr.trim().split("\n");
    expect(errLines.filter((l) => l.includes("scripts/bootstrap-gcp.sh"))).toHaveLength(1);
    expect(errLines.at(-1)).toBe("deploy failed at ensure_cert_bucket");
    expect(r.log).not.toContain("storage buckets create");
    expect(r.log).not.toContain("run deploy ");
  });

  it("update가 실패하면(배포자 버킷 역할 없음) 같은 안내와 함께 ensure_cert_bucket에서 멈춘다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-gcloud": "storage buckets update" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("scripts/bootstrap-gcp.sh");
    expect(r.stderr.trim().split("\n").at(-1)).toBe("deploy failed at ensure_cert_bucket");
    expect(r.log).not.toContain("run deploy ");
  });
});

describe("deploy.sh — 스모크 실패 시 자동 롤백", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  it("기존 서비스에서 스모크가 실패하면 이전 배포로 한 번 되돌리고 실패로 끝낸다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: {
        "service-exists": true,
        "image-exists": true,
        health: "503",
        revisions: "v2\nv1\n",
        serving: "v2",
        "revision-git-sha-v2": "shaB",
        "revision-git-sha-v1": "shaA",
      },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SmokeFailed");
    // 롤백이 실제로 트래픽을 되돌렸다.
    expect(r.log).toContain("--to-revisions=v1=100");
    // 한 번만 시도한다(재시도 루프 금지).
    expect(r.log.split("\n").filter((l) => l.includes("--to-revisions=")).length).toBe(1);
    expect(r.stderr).toContain("rolled back");
  });

  it("최초 배포는 되돌릴 이전 배포가 없으므로 롤백을 시도하지 않고 실패로 끝낸다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { health: "503" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SmokeFailed");
    expect(r.log).not.toContain("--to-revisions=");
    expect(r.stderr).toContain("first deploy");
  });
});

// 04.2-04 Task 2(D-4211 · eng E1 · R2-1): 저장소의 경보 템플릿을 직접 읽어 GCP 한도
// 안의 25시간 성공 0건 조건인지 단언한다. 한 번도 생긴 적 없는 시계열은 이 단언의
// 대상이 아니다 — 환경별 첫 성공 확인이 따로 덮는다(eng R2-2).
interface Aggregation {
  alignmentPeriod?: string;
  perSeriesAligner?: string;
  crossSeriesReducer?: string;
  groupByFields?: string[];
}
interface ConditionBody {
  filter?: string;
  duration?: string;
  aggregations?: Aggregation[];
  denominatorAggregations?: Aggregation[];
  comparison?: string;
  thresholdValue?: number;
  evaluationMissingData?: string;
}
interface PolicyCondition {
  displayName: string;
  conditionThreshold?: ConditionBody;
  conditionAbsent?: ConditionBody;
  conditionMatchedLog?: ConditionBody;
}
interface PolicyTemplate {
  displayName: string;
  enabled: boolean;
  conditions: PolicyCondition[];
}

const MONITORING_DIR = join(REPO_ROOT, "infra/monitoring");

function readTemplate(file: string): PolicyTemplate {
  return JSON.parse(readFileSync(join(MONITORING_DIR, file), "utf8")) as PolicyTemplate;
}

function seconds(value: string): number {
  const m = /^(\d+)s$/.exec(value);
  if (!m) throw new Error(`not a seconds duration: ${value}`);
  return Number(m[1]);
}

function conditionBody(c: PolicyCondition): ConditionBody {
  const body = c.conditionThreshold ?? c.conditionAbsent ?? c.conditionMatchedLog;
  if (!body) throw new Error(`unknown condition kind in ${c.displayName}`);
  return body;
}

describe("tick-stale 경보 템플릿 (D-4211 · eng E1)", () => {
  const tick = readTemplate("tick-stale.json.tpl");

  it("켜져 있고 이름이 25h이며 부재 조건 없이 threshold 조건 하나다", () => {
    expect(tick.enabled).toBe(true);
    expect(tick.displayName).toBe("[__ENV__] notify tick stale 25h");
    expect(tick.conditions).toHaveLength(1);
    for (const c of tick.conditions) expect(c.conditionAbsent).toBeUndefined();
    expect(tick.conditions[0]!.conditionThreshold).toBeDefined();
  });

  it("성공 0건 경로 — 89700s ALIGN_SUM·REDUCE_SUM 합이 1 미만이면 참, groupByFields 없음(새 리비전 거짓 경보 없음)", () => {
    const t = tick.conditions[0]?.conditionThreshold;
    expect(t?.aggregations).toEqual([
      { alignmentPeriod: "89700s", perSeriesAligner: "ALIGN_SUM", crossSeriesReducer: "REDUCE_SUM" },
    ]);
    expect(t?.comparison).toBe("COMPARISON_LT");
    expect(t?.thresholdValue).toBe(1);
    expect(t?.filter).toContain("logging.googleapis.com/user/__METRIC__");
  });

  it("있던 시계열이 끊기는 경로 — 결측=참, duration 300s", () => {
    const t = tick.conditions[0]?.conditionThreshold;
    expect(t?.evaluationMissingData).toBe("EVALUATION_MISSING_DATA_ACTIVE");
    expect(t?.duration).toBe("300s");
  });

  it("policy_tick staging = [staging] notify tick stale 25h", () => {
    const out = spawnSync("bash", ["-c", `source "${join(REPO_ROOT, "infra/names.sh")}"; policy_tick staging`], {
      encoding: "utf8",
    });
    expect(out.stdout.trim()).toBe("[staging] notify tick stale 25h");
  });
});

describe("경보 템플릿 API 한도 가드 (eng R2-1)", () => {
  const files = readdirSync(MONITORING_DIR).filter((f) => f.endsWith(".json.tpl"));

  it("템플릿이 있다", () => {
    expect(files).toContain("tick-stale.json.tpl");
  });

  for (const file of files) {
    it(`${file}: 정렬 기간 ≥ 60s · duration은 분 배수 · 조건마다 정렬 기간 최댓값 + duration ≤ 90000s`, () => {
      for (const c of readTemplate(file).conditions) {
        const body = conditionBody(c);
        const periods = [...(body.aggregations ?? []), ...(body.denominatorAggregations ?? [])]
          .map((a) => a.alignmentPeriod)
          .filter((p): p is string => p !== undefined)
          .map(seconds);
        for (const p of periods) expect(p).toBeGreaterThanOrEqual(60);
        const duration = body.duration ? seconds(body.duration) : 0;
        expect(duration % 60).toBe(0);
        const sum = Math.max(0, ...periods) + duration;
        expect(sum).toBeLessThanOrEqual(90000);
        if (file === "tick-stale.json.tpl") expect(sum).toBe(90000);
        if (c.conditionAbsent) {
          expect(duration).toBeGreaterThanOrEqual(120);
          expect(duration).toBeLessThanOrEqual(84600);
        }
      }
    });
  }
});

// 데이터 키는 평문 Secret Manager 시크릿(app-data-key-v1-{env}) → 환경 변수 APP_DATA_KEY_v1이다.
// KMS 봉투(04.3-08)는 소유자 결정(비용)으로 배포에서 뺐다 — gcloud kms를 부르지 않고, 이미 있는
// 시크릿 값은 절대 새로 만들지 않는다(기존 암호문을 읽을 수 없게 되므로).
describe("deploy.sh — 데이터 키는 평문 시크릿(KMS 없음)", () => {
  const PLAIN = "app-data-key-v1-staging";
  const ORIGINAL_KEY_TEXT = `${Buffer.alloc(32, 9).toString("base64")}\n`;
  let repoDir: string;

  beforeEach(() => {
    repoDir = setupRepo();
  });

  function stateFile(stateDir: string, name: string): string | undefined {
    const path = join(stateDir, name);
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
  }

  function deployLine(log: string): string {
    return log.split("\n").find((l) => l.startsWith("run deploy plant8-staging ")) ?? "";
  }

  it("신규 — 시크릿이 없으면 32바이트 키를 만들어 넣고, 서비스에 APP_DATA_KEY_v1으로 붙인다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(0);
    expect(r.log).toContain(`secrets create ${PLAIN} `);
    const stored = stateFile(r.stateDir, `secret-data-${PLAIN}`) ?? "";
    expect(Buffer.from(stored.trim(), "base64")).toHaveLength(32);
    const line = deployLine(r.log);
    expect(line).toContain(`APP_DATA_KEY_v1=${PLAIN}:latest`);
    const binding = r.log.split("\n").find((l) => l.startsWith(`secrets add-iam-policy-binding ${PLAIN} `));
    expect(binding).toContain("--role=roles/secretmanager.secretAccessor");
  });

  it("기존 시크릿 — 값이 있으면 새 키를 만들지 않고 값 그대로 둔다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { [`secret-data-${PLAIN}`]: ORIGINAL_KEY_TEXT },
    });
    expect(r.status).toBe(0);
    expect(r.log).not.toContain(`secrets versions add ${PLAIN} `);
    expect(r.log).toContain(`secrets versions list ${PLAIN} `);
    expect(r.log).not.toContain("--secret=");
    expect(stateFile(r.stateDir, `secret-data-${PLAIN}`)).toBe(ORIGINAL_KEY_TEXT);
    expect(deployLine(r.log)).toContain(`APP_DATA_KEY_v1=${PLAIN}:latest`);
  });

  it("better-auth-secret · 데이터 키에 ENABLED 버전이 이미 있으면 새 버전을 더하지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: {
        [`secret-data-${PLAIN}`]: ORIGINAL_KEY_TEXT,
        "secret-data-better-auth-secret-staging": "existing\n",
      },
    });
    expect(r.status).toBe(0);
    expect(r.log).not.toContain("secrets versions add better-auth-secret-staging");
    expect(r.log).not.toContain(`secrets versions add ${PLAIN}`);
  });

  it("시크릿에 버전은 있지만 ENABLED가 없으면 새 키를 만들지 않고 멈춘다 — 서비스도 배포하지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { [`secret-disabled-${PLAIN}`]: "" },
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("none ENABLED");
    expect(r.stderr).toContain("docs/OPERATIONS.md");
    expect(r.log).not.toContain(`secrets versions add ${PLAIN} `);
    expect(r.log).not.toContain("run deploy plant8-staging ");
  });

  it("describe가 NOT_FOUND가 아닌 오류로 실패하면 새 키를 만들지 않고 멈춘다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-gcloud": `secrets describe ${PLAIN}` },
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("forced failure");
    expect(r.log).not.toContain(`secrets create ${PLAIN} `);
    expect(r.log).not.toContain(`secrets versions add ${PLAIN} `);
    expect(r.log).not.toContain("run deploy plant8-staging ");
  });

  it("versions list가 오류로 실패하면 새 키를 만들지 않고 멈춘다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { [`secret-data-${PLAIN}`]: ORIGINAL_KEY_TEXT, "fail-gcloud": `secrets versions list ${PLAIN}` },
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("forced failure");
    expect(r.log).not.toContain(`secrets versions add ${PLAIN} `);
    expect(r.log).not.toContain("run deploy plant8-staging ");
  });

  it("better-auth-secret versions list가 오류로 실패하면 새 값을 쓰지 않고 멈춘다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-gcloud": "secrets versions list better-auth-secret-staging" },
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("cannot list versions of better-auth-secret-staging");
    expect(r.log).not.toContain("secrets versions add better-auth-secret-staging");
    expect(r.log).not.toContain("run deploy plant8-staging ");
  });

  it("db-admin-password versions list가 오류로 실패하면 비밀번호를 새로 만들거나 바꾸지 않고 멈춘다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-gcloud": "secrets versions list db-admin-password-staging" },
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("cannot list versions of db-admin-password-staging");
    expect(r.log).not.toContain("secrets versions add db-admin-password-staging");
    expect(r.log).not.toContain("sql users set-password");
  });

  it("db-admin-password는 새 환경에서 postgres 비밀번호를 먼저 바꾼 뒤 Secret Manager에 저장한다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(0);
    const setIdx = lineIndex(r.log, "sql users set-password postgres");
    const addIdx = lineIndex(r.log, "secrets versions add db-admin-password-staging");
    expect(setIdx).toBeGreaterThanOrEqual(0);
    expect(addIdx).toBeGreaterThanOrEqual(0);
    expect(setIdx).toBeLessThan(addIdx);
  });

  it("postgres 비밀번호 변경이 실패하면 db-admin-password 버전을 저장하지 않고 멈춘다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-gcloud": "sql users set-password" },
    });
    expect(r.status).not.toBe(0);
    expect(r.log).toContain("sql users set-password postgres");
    expect(r.log).not.toContain("secrets versions add db-admin-password-staging");
  });

  it("gcloud kms를 부르지 않고 KMS · 감싼 키 환경 변수 · 감싼 시크릿을 붙이지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(0);
    expect(r.log).not.toContain("kms ");
    expect(r.log).not.toContain("cloudkms");
    expect(r.log).not.toContain("wrapped");
    const line = deployLine(r.log);
    expect(line).not.toContain("APP_DATA_KEY_KMS_KEY");
    expect(line).not.toContain("_WRAPPED");
    expect(line).not.toContain("APP_DATA_KEY_v2");
  });

  it("--add-data-key-v2 플래그는 없다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj", "--add-data-key-v2"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("unknown argument");
  });
});

// 05-12(EVID-01 · T-05-1201 · T-05-1203): 증빙 버킷 — 부트스트랩이 만든 버킷을 확인 · 설정 맞춤 · 런타임 objectUser(서명 버킷
// 자리 그대로), CORS 원점은 deploy_service가 확정한 status.url, 서비스 환경 변수 둘.
describe("deploy.sh — 증빙 버킷(05-12)", () => {
  let repoDir: string;
  beforeEach(() => {
    repoDir = setupRepo();
  });

  const BUCKET = "gs://test-proj-plant8-staging-evidence";
  const CERT = "gs://test-proj-plant8-staging-cert-signatures";

  it("ensure_cert_bucket 뒤 · 이미지 빌드 전에 describe → 균일 접근 · 공개 접근 방지 update → 런타임 objectUser, 만들지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    const certBind = lines.findIndex((l) => l.startsWith(`storage buckets add-iam-policy-binding ${CERT} `));
    const describeIdx = lines.findIndex((l) => l.startsWith(`storage buckets describe ${BUCKET} `));
    const updateIdx = lines.findIndex((l) => l.startsWith(`storage buckets update ${BUCKET} --project=test-proj --uniform-bucket-level-access`));
    const bindIdx = lines.findIndex((l) => l.startsWith(`storage buckets add-iam-policy-binding ${BUCKET} `));
    const buildIdx = lines.findIndex((l) => l.includes("build --build-arg"));
    expect(describeIdx).toBeGreaterThan(certBind);
    expect(updateIdx).toBeGreaterThan(describeIdx);
    expect(bindIdx).toBeGreaterThan(updateIdx);
    expect(buildIdx).toBeGreaterThan(bindIdx);

    expect(lines[updateIdx]).toContain("--public-access-prevention");
    expect(lines[updateIdx]).not.toMatch(/soft-delete|no-versioning/);
    expect(lines[bindIdx]).toContain("--member=serviceAccount:plant8-staging-runtime@test-proj.iam.gserviceaccount.com");
    expect(lines[bindIdx]).toContain("--role=roles/storage.objectUser");
    expect(lines.filter((l) => l.startsWith(`storage buckets add-iam-policy-binding ${BUCKET} `))).toHaveLength(1);
    expect(r.log).not.toContain("storage buckets create");
    expect(r.log).not.toMatch(/^projects add-iam-policy-binding .*roles\/storage\./m);
  });

  it("서비스 배포에 STORAGE_DRIVER=gcs · GCS_EVIDENCE_BUCKET, 프로덕션은 자기 버킷", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"]);
    const deployLine = r.log.split("\n").find((l) => l.startsWith("run deploy plant8-staging "));
    expect(deployLine).toContain("STORAGE_DRIVER=gcs");
    expect(deployLine).toContain("GCS_EVIDENCE_BUCKET=test-proj-plant8-staging-evidence");
    expect(deployLine).toContain("CERT_FEATURE_ALLOWED=true");
    const p = deploy(repoDir, ["--env", "prod", "--project", "test-proj", "--sha", headSha(repoDir)], { state: { "image-exists": true } });
    expect(p.status).toBe(0);
    const prodLine = p.log.split("\n").find((l) => l.startsWith("run deploy plant8-prod "));
    expect(prodLine).toContain("GCS_EVIDENCE_BUCKET=test-proj-plant8-prod-evidence");
    expect(p.log).toContain("storage buckets describe gs://test-proj-plant8-prod-evidence ");
  });

  it("CORS는 서비스 배포 뒤 — 원점은 계산식이 아니라 확정된 status.url 한 개, PUT · GET, 서명 헤더 셋", () => {
    const actual = "https://plant8-staging-hash-du.a.run.app";
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], { state: { "describe-url": actual } });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    const deployIdx = lines.findIndex((l) => l.startsWith("run deploy plant8-staging "));
    const corsIdx = lines.findIndex((l) => l.startsWith(`storage buckets update ${BUCKET} `) && l.includes("--cors-file="));
    expect(corsIdx).toBeGreaterThan(deployIdx);
    const cors: unknown = JSON.parse(lines[corsIdx + 1]?.replace(/^ {2}file-content /, "") ?? "null");
    expect(cors).toEqual([
      {
        origin: [actual],
        method: ["PUT", "GET"],
        responseHeader: ["Content-Type", "x-goog-content-length-range", "x-goog-meta-sha256"],
        maxAgeSeconds: 3600,
      },
    ]);
  });

  it("버킷 describe가 실패하면 부트스트랩 안내 한 줄 뒤 ensure_evidence_bucket에서 멈추고 서비스를 배포하지 않는다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-gcloud": `storage buckets describe ${BUCKET}` },
    });
    expect(r.status).toBe(1);
    const errLines = r.stderr.trim().split("\n");
    expect(errLines.filter((l) => l.includes("docs/EVIDENCE-STORAGE.md"))).toHaveLength(1);
    expect(errLines.at(-1)).toBe("deploy failed at ensure_evidence_bucket");
    expect(r.log).not.toContain("run deploy ");
  });

  it("런타임 바인딩이 거부되면 같은 안내와 함께 ensure_evidence_bucket에서 멈춘다", () => {
    const r = deploy(repoDir, ["--env", "staging", "--project", "test-proj"], {
      state: { "fail-gcloud": `storage buckets add-iam-policy-binding ${BUCKET}` },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("docs/EVIDENCE-STORAGE.md");
    expect(r.stderr.trim().split("\n").at(-1)).toBe("deploy failed at ensure_evidence_bucket");
    expect(r.log).not.toContain("run deploy ");
  });
});

// 07.2-03(PU21): 배포가 자동 파기 Job(dry-run) · job 단위 run.invoker · 월 1회 Scheduler 잡을 만든다.
describe("deploy.sh — 자동 파기 Scheduler (07.2-03)", () => {
  const SCHED_JOB = "plant8-staging-purge-certs-monthly";
  const PURGE_SA = "plant8-staging-purge-sched@test-proj.iam.gserviceaccount.com";
  const BASE = ["--env", "staging", "--project", "test-proj"];
  const EMPTY_ARGS = /--args=(\s|$)/;

  it("첫 배포: 자동 Job이 dry-run(빈 --args=, --apply 없음)으로 만들어지고 사람용 Job은 그대로다", () => {
    const repoDir = setupRepo();
    const r = deploy(repoDir, BASE, { state: { "sa-exists": true } });
    expect(r.status).toBe(0);
    const auto = jobLine(r.log, "purge-certs-auto");
    expect(auto).toContain("--command=node,dist/cli/purge-certs.mjs");
    expect(auto).toMatch(EMPTY_ARGS);
    expect(auto).not.toContain("--apply");
    expect(auto).toContain("CERT_SIGNATURE_BUCKET=test-proj-plant8-staging-cert-signatures");
    const human = jobLine(r.log, "purge-certs");
    expect(human).not.toContain("--args=");
    expect(human).not.toContain("--apply");
  });

  it("이미 있는 환경(서비스 · 이미지 있음)에서도 dry-run이면 빈 --args=를 명시하고 --apply는 없다", () => {
    const repoDir = setupRepo();
    const r = deploy(repoDir, BASE, {
      state: { "service-exists": true, "image-exists": true, "sa-exists": true, "describe-url": "https://plant8-staging-abc123-du.a.run.app" },
    });
    expect(r.status).toBe(0);
    const auto = jobLine(r.log, "purge-certs-auto");
    expect(auto).toMatch(EMPTY_ARGS);
    expect(auto).not.toContain("--apply");
  });

  it("purge-sched SA가 없으면(bootstrap 전) 경고 한 줄 뒤 바인딩 · Scheduler만 건너뛰고 배포는 0으로 끝난다", () => {
    const repoDir = setupRepo();
    const r = deploy(repoDir, BASE);
    expect(r.status).toBe(0);
    const warnings = `${r.stdout}\n${r.stderr}`.split("\n").filter((l) => l.includes("::warning::purge-sched"));
    expect(warnings).toHaveLength(1);
    expect(r.log).toContain("iam service-accounts describe plant8-staging-purge-sched@test-proj.iam.gserviceaccount.com");
    expect(r.log).not.toContain("run jobs add-iam-policy-binding");
    expect(r.log).not.toContain(SCHED_JOB);
    // notify-tick Scheduler는 영향 없다.
    expect(r.log).toContain("scheduler jobs create http plant8-staging-notify-tick ");
  });

  it("SA가 있으면 자동 Job 하나에만 job 단위 run.invoker를 바인딩한다", () => {
    const repoDir = setupRepo();
    const r = deploy(repoDir, BASE, { state: { "sa-exists": true } });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n").filter((l) => l.startsWith("run jobs add-iam-policy-binding "));
    expect(lines).toHaveLength(1);
    const b = lines[0]!;
    expect(b).toContain("run jobs add-iam-policy-binding plant8-staging-purge-certs-auto ");
    expect(b).toContain(`--member=serviceAccount:${PURGE_SA}`);
    expect(b).toContain("--role=roles/run.invoker");
    expect(b).toContain("--region=asia-northeast3");
    expect(b).toContain("--project=test-proj");
    expect(lineIndex(r.log, "run jobs add-iam-policy-binding")).toBeGreaterThan(lineIndex(r.log, "run jobs deploy plant8-staging-purge-certs-auto "));
  });

  it("Scheduler 잡이 없으면 월 1회 03:00 KST · OAuth · :run URI · 재시도 0으로 create한다(OIDC 없음)", () => {
    const repoDir = setupRepo();
    const r = deploy(repoDir, BASE, { state: { "sa-exists": true } });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    const createLines = lines.filter((l) => l.startsWith(`scheduler jobs create http ${SCHED_JOB} `));
    expect(createLines).toHaveLength(1);
    const c = createLines[0]!;
    expect(c).toContain("--schedule=0 3 1 * *");
    expect(c).toContain("--time-zone=Asia/Seoul");
    expect(c).toContain(
      "--uri=https://run.googleapis.com/v2/projects/test-proj/locations/asia-northeast3/jobs/plant8-staging-purge-certs-auto:run",
    );
    expect(c).toContain("--http-method=POST");
    expect(c).toContain(`--oauth-service-account-email=${PURGE_SA}`);
    expect(c).toContain("--max-retry-attempts=0");
    expect(c).toContain("--location=asia-northeast3");
    expect(c).toContain("--project=test-proj");
    expect(c).not.toContain("--oidc");
    // 순서: notify Scheduler 다음, 바인딩 다음.
    expect(lineIndex(r.log, `scheduler jobs describe ${SCHED_JOB}`)).toBeGreaterThan(lineIndex(r.log, "scheduler jobs create http plant8-staging-notify-tick "));
    expect(lineIndex(r.log, `scheduler jobs create http ${SCHED_JOB}`)).toBeGreaterThan(lineIndex(r.log, "run jobs add-iam-policy-binding"));
  });

  it("두 잡이 이미 있으면 둘 다 update http다(create 없음)", () => {
    const repoDir = setupRepo();
    const r = deploy(repoDir, BASE, { state: { "sa-exists": true, "scheduler-job": true } });
    expect(r.status).toBe(0);
    expect(r.log).not.toContain("scheduler jobs create");
    expect(r.log.split("\n").filter((l) => l.startsWith(`scheduler jobs update http ${SCHED_JOB} `))).toHaveLength(1);
  });

  it("notify-tick 잡만 있는 섞인 상태: purge는 create · notify는 update", () => {
    const repoDir = setupRepo();
    const r = deploy(repoDir, BASE, { state: { "sa-exists": true, "scheduler-job-plant8-staging-notify-tick": true } });
    expect(r.status).toBe(0);
    expect(r.log).toContain("scheduler jobs update http plant8-staging-notify-tick ");
    expect(r.log).not.toContain("scheduler jobs create http plant8-staging-notify-tick ");
    expect(r.log).toContain(`scheduler jobs create http ${SCHED_JOB} `);
    expect(r.log).not.toContain(`scheduler jobs update http ${SCHED_JOB} `);
  });

  it("모드 파일이 apply면 자동 Job에만 --args=--apply가 붙는다(사람용 Job은 그대로)", () => {
    const repoDir = setupRepo("apply");
    const r = deploy(repoDir, BASE, { state: { "sa-exists": true } });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    expect(lines.filter((l) => l.startsWith("run jobs deploy ") && l.includes("--args=--apply"))).toHaveLength(1);
    expect(jobLine(r.log, "purge-certs-auto")).toContain("--args=--apply");
    expect(jobLine(r.log, "purge-certs")).not.toContain("--apply");
  });

  it("모드 파일 값이 알 수 없으면(foo) 자동 Job 배포 없이 0이 아닌 종료로 멈춘다", () => {
    const repoDir = setupRepo("foo");
    const r = deploy(repoDir, BASE, { state: { "sa-exists": true } });
    expect(r.status).not.toBe(0);
    expect(r.log).not.toContain("run jobs deploy plant8-staging-purge-certs-auto ");
    expect(r.log).not.toContain("scheduler jobs create http plant8-staging-purge-certs-monthly");
    expect(r.stderr).toContain("purge-certs-auto.mode");
  });

  it("모드 파일의 # 주석 · 빈 줄은 건너뛰고 첫 값을 읽는다", () => {
    const repoDir = setupRepo("# 주석\n\n  apply  ");
    const r = deploy(repoDir, BASE, { state: { "sa-exists": true } });
    expect(r.status).toBe(0);
    expect(jobLine(r.log, "purge-certs-auto")).toContain("--args=--apply");
  });

  function expectNoAutoPurge(r: DeployResult): void {
    expect(r.status).not.toBe(0);
    expect(r.log).not.toContain("run jobs deploy plant8-staging-purge-certs-auto ");
    expect(r.log).not.toContain("--apply");
    expect(r.stderr).toContain("purge-certs-auto.mode");
    // 검증은 이르다 — 이미지 빌드 · gcloud 변경 전에 멈춘다.
    expect(r.log).not.toContain("docker build");
    expect(r.log).not.toContain("run jobs deploy");
  }

  it("모드 파일이 --sha 커밋에 없으면 이미지 빌드 전에 멈춘다", () => {
    const r = deploy(setupRepo(null), BASE, { state: { "sa-exists": true } });
    expectNoAutoPurge(r);
  });

  it("모드 파일에 주석 · 빈 줄뿐이면 이미지 빌드 전에 멈춘다", () => {
    const r = deploy(setupRepo("# 주석만\n\n"), BASE, { state: { "sa-exists": true } });
    expectNoAutoPurge(r);
  });

  it("값 뒤 인라인 # 주석은 떼고 읽는다(apply  # x → --args=--apply)", () => {
    const r = deploy(setupRepo("apply  # 승인"), BASE, { state: { "sa-exists": true } });
    expect(r.status).toBe(0);
    expect(jobLine(r.log, "purge-certs-auto")).toContain("--args=--apply");
  });

  it("모드는 작업 트리가 아니라 --sha 커밋에서 읽는다(apply 커밋 위에 dry-run 커밋)", () => {
    const repoDir = setupRepo();
    const applySha = commitMode(repoDir, "apply");
    commitMode(repoDir, "dry-run");
    const r = deploy(repoDir, [...BASE, "--sha", applySha], { state: { "sa-exists": true } });
    expect(r.status).toBe(0);
    expect(jobLine(r.log, "purge-certs-auto")).toContain("--args=--apply");
  });

  it("반대로 dry-run 커밋 위에 apply 커밋이 있어도 --sha 커밋이 dry-run이면 --apply가 없다", () => {
    const repoDir = setupRepo();
    const dryRunSha = commitMode(repoDir, "dry-run");
    commitMode(repoDir, "apply");
    const r = deploy(repoDir, [...BASE, "--sha", dryRunSha], { state: { "sa-exists": true } });
    expect(r.status).toBe(0);
    expect(jobLine(r.log, "purge-certs-auto")).toMatch(EMPTY_ARGS);
    expect(r.log).not.toContain("--apply");
  });

  it("run.invoker 바인딩이 실패하면 0이 아닌 종료로 멈추고 Scheduler 잡을 만들지 않는다", () => {
    const r = deploy(setupRepo(), BASE, {
      state: { "sa-exists": true, "fail-gcloud": "run jobs add-iam-policy-binding" },
    });
    expect(r.status).not.toBe(0);
    expect(r.log).not.toContain(`scheduler jobs create http ${SCHED_JOB}`);
    expect(r.log).not.toContain(`scheduler jobs update http ${SCHED_JOB}`);
  });

  it("자동 Job은 스모크 성공 뒤에 배포된다(스모크 · 사람용 Job 다음, Scheduler 앞)", () => {
    const r = deploy(setupRepo(), BASE, { state: { "sa-exists": true } });
    expect(r.status).toBe(0);
    const auto = lineIndex(r.log, "run jobs deploy plant8-staging-purge-certs-auto ");
    const lastSmoke = r.log.split("\n").reduce((acc, l, i) => (l.includes("/internal/notify-tick") && l.includes("-X POST") ? i : acc), -1);
    expect(lastSmoke).toBeGreaterThan(-1);
    expect(auto).toBeGreaterThan(lastSmoke);
    expect(auto).toBeGreaterThan(lineIndex(r.log, "run jobs deploy plant8-staging-purge-certs "));
    expect(lineIndex(r.log, "run jobs add-iam-policy-binding")).toBeGreaterThan(auto);
  });

  it("스모크가 실패하면 자동 Job을 배포하지 않고 Scheduler도 건드리지 않는다", () => {
    const r = deploy(setupRepo(), BASE, { state: { "sa-exists": true, health: "503" } });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SmokeFailed");
    expect(r.log).not.toContain("run jobs deploy plant8-staging-purge-certs-auto ");
    expect(r.log).not.toContain(SCHED_JOB);
  });
});

// 07.2-03: verify-gcp.sh purge-scheduler 갈래 — 읽기 전용 확인(소유자 로컬 셸에서만 부른다).
describe("verify-gcp.sh — purge-scheduler 갈래 (07.2-03)", () => {
  const script = readFileSync(join(REPO_ROOT, "scripts/verify-gcp.sh"), "utf8");
  const branch = script.split(/^ {2}purge-scheduler\)\n/m)[1]?.split(/^ {4};;$/m)[0] ?? "";

  it("구문 오류가 없다", () => {
    expect(spawnSync("bash", ["-n", "scripts/verify-gcp.sh"], { cwd: REPO_ROOT }).status).toBe(0);
  });

  it("갈래가 하나 있고 파일 머리 사용법에 이름이 있다", () => {
    expect(script.match(/^ {2}purge-scheduler\)$/gm)).toHaveLength(1);
    expect(script.split("\n").slice(0, 6).join("\n")).toContain("purge-scheduler");
  });

  it("잡 describe · ENABLED · 실행 기록 · 자동 Job 실행 목록을 읽고 쓰기 명령은 없다", () => {
    expect(branch).toContain("purge_scheduler_job staging");
    expect(branch).toContain("scheduler jobs describe");
    expect(branch).toContain("ENABLED");
    expect(branch).toContain("gcloud logging read");
    expect(branch).toContain("run jobs executions list");
    expect(branch).toContain("containers[0].args");
    expect(branch).toContain("completionTime");
    expect(branch).toContain("purge-certs-auto");
    expect(branch).not.toMatch(/\b(create|update|delete|execute|add-iam-policy-binding|set-iam-policy|run jobs deploy|jobs run)\b/);
  });
});
