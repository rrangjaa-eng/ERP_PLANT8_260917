import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// scripts/bootstrap-gcp.sh — 사용자가 Cloud Shell에서 1회 실행하는 부트스트랩을
// 가짜 gcloud 위에서 순서·거부 조건·멱등성으로 단언한다(D-02, D-03).

const REPO_ROOT = process.cwd();
const FAKEBIN = join(REPO_ROOT, "test/unit/deploy/fakebin");
const SCRIPT_PATH = join(REPO_ROOT, "scripts/bootstrap-gcp.sh");
const NAMES_PATH = join(REPO_ROOT, "infra/names.sh");

interface BootstrapResult {
  status: number | null;
  stdout: string;
  stderr: string;
  log: string;
}

function bootstrap(
  args: string[],
  state: Record<string, string | true> = {},
): BootstrapResult {
  const stateDir = mkdtempSync(join(tmpdir(), "bootstrap-state-"));
  for (const [name, value] of Object.entries(state)) {
    writeFileSync(join(stateDir, name), value === true ? "" : value);
  }
  const logDir = mkdtempSync(join(tmpdir(), "bootstrap-log-"));
  const logPath = join(logDir, "log");
  writeFileSync(logPath, "");

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${FAKEBIN}:${process.env.PATH ?? ""}`,
    DEPLOY_FAKE_STATE: stateDir,
    DEPLOY_FAKE_LOG: logPath,
  };

  const result = spawnSync("bash", [SCRIPT_PATH, ...args], {
    cwd: REPO_ROOT,
    env,
    encoding: "utf8",
  });

  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    log: readFileSync(logPath, "utf8"),
  };
}

function lineIndex(log: string, needle: string): number {
  return log.split("\n").findIndex((line) => line.includes(needle));
}

describe("bootstrap-gcp.sh — 새 프로젝트", () => {
  it("exit 0이고 사전 검사 → API → WIF → SA → 역할 → VPC → 조직 정책 순으로 호출된다", () => {
    const r = bootstrap(["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"], {
      "no-vpc-peering": true,
    });
    expect(r.status).toBe(0);

    const order = [
      "services enable",
      "iam workload-identity-pools create github",
      "providers create-oidc erp-repo",
      "iam service-accounts create gha-deployer",
      "service-accounts create plant8-staging-runtime",
      "service-accounts create plant8-prod-runtime",
      "projects add-iam-policy-binding",
      "add-iam-policy-binding gha-deployer@",
      "compute addresses create google-managed-services-default",
      "services vpc-peerings connect",
      "org-policies describe iam.allowedPolicyMemberDomains",
    ].map((needle) => lineIndex(r.log, needle));
    for (const idx of order) expect(idx).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));

    const providerLine = r.log.split("\n").find((l) => l.includes("create-oidc erp-repo"));
    expect(providerLine).toContain("assertion.repository == 'rrangjaa-eng/ERP_PLANT8_260917'");
    expect(providerLine).toContain("--issuer-uri=https://token.actions.githubusercontent.com");

    for (const env of ["staging", "prod"]) {
      for (const role of ["cloudsql.client", "cloudsql.instanceUser", "cloudsql.viewer", "logging.logWriter", "monitoring.metricWriter"]) {
        expect(r.log).toContain(`serviceAccount:plant8-${env}-runtime@test-proj.iam.gserviceaccount.com --role=roles/${role}`);
      }
    }

    // 04.2-04(D-4212): 스케줄러 SA는 소유자 bootstrap이 만들고, 배포자에게는
    // 스케줄러 관리 역할과 그 SA 사용 권한만 준다 — SA 관리 권한은 주지 않는다.
    expect(r.log).toContain("iam service-accounts create plant8-staging-scheduler ");
    expect(r.log).toContain("iam service-accounts create plant8-prod-scheduler ");
    expect(r.log).toContain("serviceAccount:gha-deployer@test-proj.iam.gserviceaccount.com --role=roles/cloudscheduler.admin");
    for (const env of ["staging", "prod"]) {
      const binding = r.log
        .split("\n")
        .find((l) => l.startsWith(`iam service-accounts add-iam-policy-binding plant8-${env}-scheduler@test-proj.iam.gserviceaccount.com `));
      expect(binding, `scheduler SA binding for ${env}`).toBeDefined();
      expect(binding).toContain("--member=serviceAccount:gha-deployer@test-proj.iam.gserviceaccount.com");
      expect(binding).toContain("--role=roles/iam.serviceAccountUser");
    }
    expect(r.log).not.toContain("serviceAccountAdmin");

    expect(r.stdout).toContain("GCP_PROJECT_ID=test-proj");
    expect(r.stdout).toContain("GCP_PROJECT_NUMBER=123456789012");
    expect(r.stdout).toContain("GCP_REGION=asia-northeast3");
  });

  it("org-policies describe iam.workloadIdentityPoolProviders가 workload-identity-pools create보다 앞에 있다", () => {
    const r = bootstrap(["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"], {
      "no-vpc-peering": true,
    });
    const gateIdx = lineIndex(r.log, "org-policies describe iam.workloadIdentityPoolProviders");
    const createIdx = lineIndex(r.log, "workload-identity-pools create github");
    expect(gateIdx).toBeGreaterThan(-1);
    expect(createIdx).toBeGreaterThan(gateIdx);
  });

  it("조직 정책이 외부 IdP를 막으면 identity 리소스를 만들지 않고 멈춘다", () => {
    const r = bootstrap(["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"], {
      "no-vpc-peering": true,
      "org-policy-blocks-wif": true,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("blocks GitHub OIDC");
    expect(r.log).not.toContain("workload-identity-pools create");
  });

  it("--github-repo가 없으면 exit 2", () => {
    const r = bootstrap(["--project", "test-proj"]);
    expect(r.status).toBe(2);
  });

  it("두 번째 실행(이미 존재하는 상태)도 exit 0이다", () => {
    const r = bootstrap(["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"], {
      "wif-pool-exists": true,
      "wif-provider-exists": true,
      "sa-exists": true,
      "network-exists": true,
      "address-exists": true,
    });
    expect(r.status).toBe(0);
    expect(r.log).not.toContain("services vpc-peerings connect");
  });

  it("프로젝트가 없으면(D-03) exit 1, 아무 리소스도 만들지 않는다", () => {
    const r = bootstrap(["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"], {
      "project-missing": true,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("not found");
    expect(r.stderr).toContain("D-03");
    expect(r.log).not.toMatch(/services enable|create/);
  });

  it("결제가 연결돼 있지 않으면 exit 1, services enable을 호출하지 않는다", () => {
    const r = bootstrap(["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"], {
      "billing-disabled": true,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("billing");
    expect(r.log).not.toContain("services enable");
  });
});

describe("bootstrap-gcp.sh — 단일 파일(names.sh 미의존) + 이름 상수 일치", () => {
  it("infra/names.sh를 source하지 않는다", () => {
    const script = readFileSync(SCRIPT_PATH, "utf8");
    expect(script).not.toMatch(/source .*names\.sh/);
  });

  // 07.2-03(PU21): 자동 파기 Scheduler의 OAuth 호출자 — 환경마다 새 SA, 배포자는 actAs만, 프로젝트 수준 역할 0.
  it("환경마다 purge-sched SA를 만들고 배포자에게 그 SA의 serviceAccountUser만 준다(프로젝트 수준 바인딩 0)", () => {
    const r = bootstrap(["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"], { "no-vpc-peering": true });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    for (const env of ["staging", "prod"]) {
      const creates = lines.filter((l) => l.startsWith(`iam service-accounts create plant8-${env}-purge-sched `));
      expect(creates, `create for ${env}`).toHaveLength(1);
      expect(creates[0]).toContain("--display-name=PLANT8 ERP " + env + " cert purge scheduler");
      const bindings = lines.filter((l) =>
        l.startsWith(`iam service-accounts add-iam-policy-binding plant8-${env}-purge-sched@test-proj.iam.gserviceaccount.com `),
      );
      expect(bindings, `actAs binding for ${env}`).toHaveLength(1);
      expect(bindings[0]).toContain("--member=serviceAccount:gha-deployer@test-proj.iam.gserviceaccount.com");
      expect(bindings[0]).toContain("--role=roles/iam.serviceAccountUser");
    }
    for (const l of lines.filter((x) => x.startsWith("projects add-iam-policy-binding"))) {
      expect(l).not.toContain("purge-sched");
    }
  });

  it("purge-sched SA가 이미 있으면 create 없이 바인딩만 다시 건다(멱등)", () => {
    const r = bootstrap(["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"], {
      "no-vpc-peering": true,
      "sa-exists": true,
      "wif-pool-exists": true,
      "wif-provider-exists": true,
    });
    expect(r.status).toBe(0);
    expect(r.log).not.toContain("iam service-accounts create plant8-staging-purge-sched");
    expect(r.log).toContain("iam service-accounts add-iam-policy-binding plant8-staging-purge-sched@");
  });

  it("purge-sched SA 이름이 infra/names.sh purge_scheduler_sa와 같다", () => {
    for (const env of ["staging", "prod"]) {
      const out = spawnSync("bash", ["-c", `source "${NAMES_PATH}"; purge_scheduler_sa ${env}`], { encoding: "utf8" });
      expect(out.stdout.trim()).toBe(`plant8-${env}-purge-sched`);
    }
  });

  it("스케줄러 SA 이름이 infra/names.sh scheduler_sa와 같다(04.2-04)", () => {
    const r = bootstrap(["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"], {
      "no-vpc-peering": true,
    });
    for (const env of ["staging", "prod"]) {
      const out = spawnSync("bash", ["-c", `source "${NAMES_PATH}"; scheduler_sa ${env}`], { encoding: "utf8" });
      const name = out.stdout.trim();
      expect(name).toBe(`plant8-${env}-scheduler`);
      expect(r.log).toContain(`iam service-accounts create ${name} `);
    }
  });

  it("WIF_POOL·WIF_PROVIDER·DEPLOYER_SA·REGION_DEFAULT·VPC_RANGE·NETWORK 값이 infra/names.sh와 같다", () => {
    const script = readFileSync(SCRIPT_PATH, "utf8");
    const names = readFileSync(NAMES_PATH, "utf8");

    for (const key of ["WIF_POOL", "WIF_PROVIDER", "DEPLOYER_SA", "REGION_DEFAULT", "VPC_RANGE", "NETWORK"]) {
      const scriptMatch = script.match(new RegExp(`^${key}=(\\S+)`, "m"));
      const namesMatch = names.match(new RegExp(`^${key}=(\\S+)`, "m"));
      expect(scriptMatch, `${key} not found in bootstrap-gcp.sh`).not.toBeNull();
      expect(namesMatch, `${key} not found in infra/names.sh`).not.toBeNull();
      expect(scriptMatch![1]).toBe(namesMatch![1]);
    }
  });
});

describe("bootstrap-gcp.sh — (d-2) 서명 버킷(04.3-05, 4차 W-2)", () => {
  const ARGS = ["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"];
  const DEPLOYER = "--member=serviceAccount:gha-deployer@test-proj.iam.gserviceaccount.com";

  function certBucket(env: string): string {
    const out = spawnSync("bash", ["-c", `source "${NAMES_PATH}"; cert_bucket ${env} test-proj`], { encoding: "utf8" });
    return out.stdout.trim();
  }

  it("버킷 이름이 infra/names.sh cert_bucket과 같다", () => {
    expect(certBucket("staging")).toBe("test-proj-plant8-staging-cert-signatures");
    expect(certBucket("prod")).toBe("test-proj-plant8-prod-cert-signatures");
  });

  it("새 버킷: 환경마다 describe 실패 → 서울·균일 액세스·공개 접근 방지·소프트 삭제 0으로 create 한 번, update 없음", () => {
    const r = bootstrap(ARGS, { "no-vpc-peering": true });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    for (const env of ["staging", "prod"]) {
      const bucket = `gs://${certBucket(env)}`;
      expect(lines.some((l) => l.startsWith(`storage buckets describe ${bucket} `))).toBe(true);
      const creates = lines.filter((l) => l.startsWith(`storage buckets create ${bucket} `));
      expect(creates, `create for ${env}`).toHaveLength(1);
      expect(creates[0]).toContain("--location=asia-northeast3");
      expect(creates[0]).toContain("--uniform-bucket-level-access");
      expect(creates[0]).toContain("--public-access-prevention");
      expect(creates[0]).toContain("--soft-delete-duration=0");
      expect(creates[0]).toContain("--project=test-proj");
    }
    expect(r.log).not.toContain("storage buckets update");
  });

  it("있는 버킷(두 번째 실행): create 없이 같은 세 설정으로 update, exit 0", () => {
    const r = bootstrap(ARGS, { "bucket-exists": true, "sa-exists": true, "wif-pool-exists": true, "wif-provider-exists": true });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    for (const env of ["staging", "prod"]) {
      const bucket = `gs://${certBucket(env)}`;
      const updates = lines.filter((l) => l.startsWith(`storage buckets update ${bucket} `));
      expect(updates, `update for ${env}`).toHaveLength(1);
      expect(updates[0]).toContain("--uniform-bucket-level-access");
      expect(updates[0]).toContain("--public-access-prevention");
      expect(updates[0]).toContain("--clear-soft-delete");
      expect(updates[0]).toContain("--no-versioning");
    }
    expect(r.log).not.toContain("storage buckets create");
  });

  const bucketStates: Array<[string, Record<string, true>]> = [
    ["새 버킷", {}],
    ["있는 버킷", { "bucket-exists": true }],
  ];
  it.each(bucketStates)("%s: 배포자에게 그 버킷에만 roles/storage.admin, 프로젝트 수준 저장소 역할은 누구에게도 없다", (_name, state) => {
    const r = bootstrap(ARGS, { "no-vpc-peering": true, ...state });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    for (const env of ["staging", "prod"]) {
      const bucket = `gs://${certBucket(env)}`;
      const bindings = lines.filter((l) => l.startsWith(`storage buckets add-iam-policy-binding ${bucket} `));
      expect(bindings, `deployer binding for ${env}`).toHaveLength(1);
      expect(bindings[0]).toContain(DEPLOYER);
      expect(bindings[0]).toContain("--role=roles/storage.admin");
    }
    const projectBindings = lines.filter((l) => l.startsWith("projects add-iam-policy-binding"));
    expect(projectBindings.length).toBeGreaterThan(0);
    for (const l of projectBindings) expect(l).not.toContain("roles/storage.");
    const enableLine = lines.find((l) => l.startsWith("services enable"));
    expect(enableLine).toContain("storage.googleapis.com");
  });

  it("(d-2)는 런타임 역할 뒤 · WIF 바인딩(e) 앞이다", () => {
    const r = bootstrap(ARGS, { "no-vpc-peering": true });
    const runtimeRole = lineIndex(r.log, "plant8-prod-runtime@test-proj.iam.gserviceaccount.com --role=roles/monitoring.metricWriter");
    const bucket = lineIndex(r.log, "storage buckets describe gs://test-proj-plant8-staging-cert-signatures");
    const wif = lineIndex(r.log, "--role=roles/iam.workloadIdentityUser");
    expect(runtimeRole).toBeGreaterThan(-1);
    expect(bucket).toBeGreaterThan(runtimeRole);
    expect(wif).toBeGreaterThan(bucket);
  });
});

// 데이터 키는 평문 시크릿이라 KMS를 쓰지 않는다(소유자 결정 — 비용). 부트스트랩은 KMS 자원 ·
// IAM · API를 만들지 않는다.
describe("bootstrap-gcp.sh — KMS 없음", () => {
  const ARGS = ["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"];

  it("gcloud kms를 부르지 않고 cloudkms API를 켜지 않는다", () => {
    const r = bootstrap(ARGS, { "no-vpc-peering": true });
    expect(r.status).toBe(0);
    expect(r.log).not.toContain("kms ");
    expect(r.log).not.toContain("cloudkms");
  });
});

// 05-12(EVID-01 · T-05-1201 · T-05-1206): 증빙 버킷 — 소유자가 만들고, 수명 주기는 incoming/에만, 배포자는 그 버킷에만
// storage.admin, 런타임 SA는 자기 자신에게만 TokenCreator(signBlob). 런타임 버킷 역할은 배포(ensure_evidence_bucket) 몫.
describe("bootstrap-gcp.sh — (d-3) 증빙 버킷(05-12)", () => {
  const ARGS = ["--project", "test-proj", "--github-repo", "rrangjaa-eng/ERP_PLANT8_260917"];
  const DEPLOYER = "--member=serviceAccount:gha-deployer@test-proj.iam.gserviceaccount.com";

  function evidenceBucket(env: string): string {
    const out = spawnSync("bash", ["-c", `source "${NAMES_PATH}"; evidence_bucket ${env} test-proj`], { encoding: "utf8" });
    return out.stdout.trim();
  }

  function lifecycleRules(line: string | undefined): unknown {
    const content = line?.match(/^ {2}file-content (.*)$/)?.[1];
    expect(content, "lifecycle file content").toBeDefined();
    return JSON.parse(content ?? "null");
  }

  it("버킷 이름이 infra/names.sh evidence_bucket과 같다", () => {
    expect(evidenceBucket("staging")).toBe("test-proj-plant8-staging-evidence");
    expect(evidenceBucket("prod")).toBe("test-proj-plant8-prod-evidence");
  });

  it("새 버킷: 서울 · 균일 접근 · 공개 접근 방지 · 수명 주기(incoming/ 7일 삭제 하나)로 create — 서명 버킷의 소프트 삭제 0 · 버전 끔 없음", () => {
    const r = bootstrap(ARGS, { "no-vpc-peering": true });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    for (const env of ["staging", "prod"]) {
      const bucket = `gs://${evidenceBucket(env)}`;
      expect(lines.some((l) => l.startsWith(`storage buckets describe ${bucket} `))).toBe(true);
      const createIdx = lines.findIndex((l) => l.startsWith(`storage buckets create ${bucket} `));
      expect(createIdx, `create for ${env}`).toBeGreaterThan(-1);
      const create = lines[createIdx];
      for (const flag of ["--location=asia-northeast3", "--uniform-bucket-level-access", "--public-access-prevention", "--project=test-proj", "--lifecycle-file="]) {
        expect(create).toContain(flag);
      }
      expect(create).not.toMatch(/soft-delete|no-versioning/);
      expect(lifecycleRules(lines[createIdx + 1])).toEqual({
        rule: [{ action: { type: "Delete" }, condition: { age: 7, matchesPrefix: ["incoming/"] } }],
      });
    }
  });

  it("있는 버킷(두 번째 실행): create 없이 균일 접근 · 공개 접근 방지 · 같은 수명 주기로 update", () => {
    const r = bootstrap(ARGS, { "bucket-exists": true, "sa-exists": true, "wif-pool-exists": true, "wif-provider-exists": true });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    for (const env of ["staging", "prod"]) {
      const bucket = `gs://${evidenceBucket(env)}`;
      expect(lines.some((l) => l.startsWith(`storage buckets create ${bucket} `))).toBe(false);
      const updateIdx = lines.findIndex((l) => l.startsWith(`storage buckets update ${bucket} `));
      expect(updateIdx, `update for ${env}`).toBeGreaterThan(-1);
      const update = lines[updateIdx];
      expect(update).toContain("--uniform-bucket-level-access");
      expect(update).toContain("--public-access-prevention");
      expect(update).not.toMatch(/soft-delete|no-versioning/);
      expect(JSON.stringify(lifecycleRules(lines[updateIdx + 1]))).not.toContain("evidence/");
    }
  });

  it("배포자는 그 버킷에만 storage.admin · 런타임 SA는 자기 자신에게만 TokenCreator · 런타임 버킷 역할과 프로젝트 저장소 역할은 없다", () => {
    const r = bootstrap(ARGS, { "no-vpc-peering": true });
    expect(r.status).toBe(0);
    const lines = r.log.split("\n");
    for (const env of ["staging", "prod"]) {
      const bucket = `gs://${evidenceBucket(env)}`;
      const bindings = lines.filter((l) => l.startsWith(`storage buckets add-iam-policy-binding ${bucket} `));
      expect(bindings, `bucket bindings for ${env}`).toHaveLength(1);
      expect(bindings[0]).toContain(DEPLOYER);
      expect(bindings[0]).toContain("--role=roles/storage.admin");

      const runtime = `plant8-${env}-runtime@test-proj.iam.gserviceaccount.com`;
      const self = lines.filter((l) => l.includes("--role=roles/iam.serviceAccountTokenCreator"));
      const mine = self.filter((l) => l.startsWith(`iam service-accounts add-iam-policy-binding ${runtime} `));
      expect(mine, `self signBlob for ${env}`).toHaveLength(1);
      expect(mine[0]).toContain(`--member=serviceAccount:${runtime}`);
    }
    expect(lines.filter((l) => l.includes("--role=roles/iam.serviceAccountTokenCreator"))).toHaveLength(2);
    expect(r.log).not.toContain("roles/storage.objectUser");
    for (const l of lines.filter((x) => x.startsWith("projects add-iam-policy-binding"))) {
      expect(l).not.toMatch(/roles\/storage\.|serviceAccountTokenCreator/);
    }
  });

  it("(d-3)은 (d-2) 서명 버킷 뒤 · WIF 바인딩(e) 앞이다", () => {
    const r = bootstrap(ARGS, { "no-vpc-peering": true });
    const cert = lineIndex(r.log, "storage buckets describe gs://test-proj-plant8-prod-cert-signatures");
    const evidence = lineIndex(r.log, "storage buckets describe gs://test-proj-plant8-staging-evidence");
    const wif = lineIndex(r.log, "--role=roles/iam.workloadIdentityUser");
    expect(cert).toBeGreaterThan(-1);
    expect(evidence).toBeGreaterThan(cert);
    expect(wif).toBeGreaterThan(evidence);
  });
});
