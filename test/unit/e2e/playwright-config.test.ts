import type { Project } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { afterEach, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import config from "../../../playwright.config";

// 코디네이터 지시(PR #88) — Task 1 커밋 7d726e3(규약 C4 Playwright 프로젝트
// 격리)가 test/unit/deploy/deploy-sh.test.ts와 달리 구조 자체를 단언하는
// 커밋된 테스트가 없었다(계획의 <verify> ad-hoc grep·--list뿐). 이 파일이
// 그 빈자리를 메운다 — 실행자가 아닌 회귀 테스트로 프로젝트 구조를 고정한다.
describe("playwright.config.ts — 규약 C4 확인증 프로젝트 격리(백필)", () => {
  const projects = config.projects ?? [];
  const byName = (name: string) => projects.find((p) => p.name === name);

  it("desktop은 mobile·cert 스펙 패턴 둘 다 무시한다", () => {
    const desktop = byName("desktop");
    expect(desktop?.testIgnore).toEqual(expect.arrayContaining([expect.stringContaining("mobile"), "*cert*.spec.ts"]));
  });

  it("mobile-375는 cert 스펙 패턴을 무시한다", () => {
    const mobile = byName("mobile-375");
    expect(mobile?.testIgnore).toBe("*cert*.spec.ts");
  });

  it("cert-setup은 cert.setup.ts만 잡고 desktop·mobile-375에 의존한다", () => {
    const certSetup = byName("cert-setup");
    expect(certSetup?.testMatch).toBe("cert.setup.ts");
    expect(certSetup?.dependencies).toEqual(["desktop", "mobile-375"]);
  });

  it("certs는 *cert*.spec.ts만 잡고 워커 1 · cert-setup에 의존한다", () => {
    const certs = byName("certs");
    expect(certs?.testMatch).toBe("*cert*.spec.ts");
    expect(certs?.workers).toBe(1);
    expect(certs?.dependencies).toEqual(["cert-setup"]);
  });

  // PR #253 CI — phase6-keys가 desktop 안에서 공용 증빙 종류 `tax_invoice`를 보관하는 동안 다른 워커의 지출결의 제출이 막혔다.
  // PR #254 CI e2e (1) — evidence-private-type-audit가 공용 코드 항목 `personal_card_receipt`의 「경영관리만 보기」를 잠깐 끄는 동안
  // 다른 워커의 evidence-private-type이 결재자 화면에서 파일 행 1을 봤다.
  it("공용 설정을 바꾸는 스펙(결재선 · 짝 격자 · 증빙 종류 경영관리만 보기 · 지급 요일 · 원가율 · 자금 본부)은 desktop에서 빠지고 desktop-settings에서 워커 1로 돈다", () => {
    const shared = [
      "settings-approval-route.spec.ts",
      "phase6-keys.spec.ts",
      "evidence-private-type.spec.ts",
      "evidence-private-type-audit.spec.ts",
      "payment-weekday-setting.spec.ts",
      "projects-budget.spec.ts",
      "print-company-settings.spec.ts",
      "design-capture-07.4-01.spec.ts",
      "permissions-fund-note-unset.spec.ts",
      "reason-options-empty.spec.ts",
      "settings-company-logo.spec.ts",
      // 07.5-05 — 관리 화면에서 만든 프로젝트 · 견적 줄 칸은 전 계급 보임이라 병렬 desktop 스펙의 폼 칸 · 표 열 · Tab 순서를 흔든다.
      "custom-fields-rollout-journey.spec.ts",
      // 부가세율 이력(전역 설정)을 더하고 지우는 스펙 — 세율 화면 행 수 · 세금 계산이 병렬 스펙과 겹치지 않게 한 워커로 돈다.
      "tax-settings-trace.spec.ts",
    ];
    expect(byName("desktop")?.testIgnore).toEqual(expect.arrayContaining(shared));
    expect(byName("desktop-settings")?.testMatch).toEqual(shared);
    expect(byName("desktop-settings")?.workers).toBe(1);
  });

  // PR #253 CI e2e (1) — 증빙 표를 통째로 비우는(clearEvidence) 스펙 여덟이 desktop의 두 워커에서 겹쳐 돌아 서로의 기록을 지웠다.
  it("증빙 표를 비우는 스펙은 desktop에서 빠지고 desktop-evidence에서 워커 1로 돈 뒤 desktop-settings가 잇는다", () => {
    const wipers = [
      "evidence-attach-audit.spec.ts",
      "evidence-attach.spec.ts",
      "evidence-card-fixture.regression-1.spec.ts",
      "evidence-export.spec.ts",
      "evidence-intake.spec.ts",
      "evidence-list-audit.spec.ts",
      "evidence-panel-audit.spec.ts",
      "evidence-panel.spec.ts",
      "evidence-paste-audit-capture.spec.ts",
      "evidence-paste-audit.spec.ts",
      "evidence-paste.spec.ts",
      "evidence-pick-audit-capture.spec.ts",
      "evidence-pick-audit.spec.ts",
      "evidence-pick.spec.ts",
      "evidence-proxy-return-capture.spec.ts",
      "evidence-reconcile-audit-capture.spec.ts",
      "evidence-reconcile-audit.spec.ts",
      "evidence-reconcile.spec.ts",
    ];
    expect(byName("desktop")?.testIgnore).toEqual(expect.arrayContaining(wipers));
    expect(byName("desktop-evidence")?.testMatch).toEqual(wipers);
    expect(byName("desktop-evidence")?.workers).toBe(1);
    expect(byName("desktop-evidence")?.dependencies).toEqual(["mobile-375", "certs"]);
    expect(byName("desktop-settings")?.dependencies).toEqual(["desktop-evidence"]);
    // 새 스펙이 clearEvidence를 부르면 이 목록(= desktop-evidence)에 들어와야 한다.
    const dir = resolve(__dirname, "../../e2e");
    const callers = readdirSync(dir).filter((file) => file.endsWith(".spec.ts") && readFileSync(resolve(dir, file), "utf8").includes("clearEvidence("));
    // 카드 도우미 회귀 스펙은 clearEvidence를 부르지 않지만, 롯데 채움 카드 ~9000장이 병렬 corp-cards 스펙과 겹치지 않게 이 한 워커 프로젝트에 둔다 — 호출자 목록에서만 뺀다.
    expect(callers.sort()).toEqual(wipers.filter((file) => file !== "evidence-card-fixture.regression-1.spec.ts"));
  });

  it("globalSetup이 통합 테스트처럼 CERT_FEATURE_ALLOWED를 켠다(webServer가 물려받는다)", () => {
    expect(process.env.CERT_FEATURE_ALLOWED).toBe("true");
  });
});

// 04.6-13(Q13) — `visual` 프로젝트. 위 #88 단언은 한 줄도 바꾸지 않고 아래에 더한다.
// CI·E2E_SKIP_DESKTOP 조합마다 설정을 새로 불러온다(`desktop.dependencies`가 import 시점의 환경 변수로 갈린다).
async function loadProjects(env: { CI: string; E2E_SKIP_DESKTOP: string }): Promise<Project[]> {
  vi.resetModules();
  vi.stubEnv("CI", env.CI);
  vi.stubEnv("E2E_SKIP_DESKTOP", env.E2E_SKIP_DESKTOP);
  const loaded = (await import("../../../playwright.config")).default;
  return loaded.projects ?? [];
}

function matchesPattern(pattern: Project["testMatch"], file: string): boolean {
  const patterns = Array.isArray(pattern) ? pattern : [pattern];
  return patterns.some((entry) => entry instanceof RegExp && entry.test(file));
}

describe("playwright.config.ts — 04.6-13 visual 프로젝트(Q13 · R2 · #150)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("visual은 워커 1이고 자신의 dependencies가 없다", async () => {
    const visual = (await loadProjects({ CI: "", E2E_SKIP_DESKTOP: "" })).find((p) => p.name === "visual");
    expect(visual).toBeDefined();
    expect(visual?.workers).toBe(1);
    expect(visual?.dependencies).toBeUndefined();
  });

  it("visual testMatch는 visual.spec.ts · visual-390.spec.ts만 잡고 mobile- 이름은 잡지 않는다", async () => {
    const visual = (await loadProjects({ CI: "", E2E_SKIP_DESKTOP: "" })).find((p) => p.name === "visual");
    expect(matchesPattern(visual?.testMatch, "/repo/test/e2e/visual.spec.ts")).toBe(true);
    expect(matchesPattern(visual?.testMatch, "/repo/test/e2e/visual-390.spec.ts")).toBe(true);
    expect(matchesPattern(visual?.testMatch, "/repo/test/e2e/mobile-visual.spec.ts")).toBe(false);
    expect(matchesPattern(visual?.testMatch, "/repo/test/e2e/a11y.spec.ts")).toBe(false);
  });

  it("desktop.testIgnore가 시각 스펙 패턴을 담고 mobile-375 · certs · cert-setup의 testIgnore는 시각 패턴을 담지 않는다", async () => {
    const projects = await loadProjects({ CI: "", E2E_SKIP_DESKTOP: "" });
    const byName = (name: string) => projects.find((p) => p.name === name);
    expect(byName("desktop")?.testIgnore).toEqual(expect.arrayContaining(["visual.spec.ts", "visual-390.spec.ts"]));
    expect(byName("mobile-375")?.testIgnore).toBe("*cert*.spec.ts");
    expect(byName("certs")?.testIgnore).toBeUndefined();
    expect(byName("cert-setup")?.testIgnore).toBeUndefined();
  });

  it("desktop.dependencies — CI가 없으면 비어 있다(로컬 --list에 visual이 끌려오지 않는다)", async () => {
    const desktop = (await loadProjects({ CI: "", E2E_SKIP_DESKTOP: "" })).find((p) => p.name === "desktop");
    expect(desktop?.dependencies ?? []).toEqual([]);
  });

  it("desktop.dependencies — CI면 visual 하나다", async () => {
    const desktop = (await loadProjects({ CI: "true", E2E_SKIP_DESKTOP: "" })).find((p) => p.name === "desktop");
    expect(desktop?.dependencies).toEqual(["visual"]);
  });

  it("desktop.dependencies — CI와 E2E_SKIP_DESKTOP이 함께 있으면(2번 샤드 폰·설정 단계) 비어 있다", async () => {
    const desktop = (await loadProjects({ CI: "true", E2E_SKIP_DESKTOP: "1" })).find((p) => p.name === "desktop");
    expect(desktop?.dependencies ?? []).toEqual([]);
  });

  it("다른 프로젝트의 dependencies에는 visual을 더하지 않는다", async () => {
    const projects = await loadProjects({ CI: "true", E2E_SKIP_DESKTOP: "" });
    for (const project of projects.filter((p) => p.name !== "desktop")) {
      expect(project.dependencies ?? []).not.toContain("visual");
    }
  });
});
