import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sanitizeUrl } from "@/test/e2e/helpers/failure-evidence";

describe("sanitizeUrl — E2E 실패 증거에 남기는 URL", () => {
  it("쿼리 값은 버리고 키만 남긴다", () => {
    expect(sanitizeUrl("http://127.0.0.1:3100/projects?new&editId=abc123")).toBe("/projects?new&editId");
  });

  it("해시를 버린다", () => {
    expect(sanitizeUrl("http://127.0.0.1:3100/login#secret")).toBe("/login");
  });

  it("공개 확인증 링크의 토큰을 가린다", () => {
    expect(sanitizeUrl("http://127.0.0.1:3100/c/s3cretT0ken/x")).toBe("/c/:token/x");
  });

  it("API 주소는 첫 칸 뒤를 가린다(재설정 토큰 · 저장 파일 이름)", () => {
    expect(sanitizeUrl("http://127.0.0.1:3100/api/auth/reset-password/s3cret")).toBe("/api/auth/:rest");
    expect(sanitizeUrl("http://127.0.0.1:3100/api/storage-local/a/b.pdf")).toBe("/api/storage-local/:rest");
    expect(sanitizeUrl("http://127.0.0.1:3100/api/health")).toBe("/api/health");
  });

  it.each(["not a url", "", "data:text/html,secret", "about:blank"])("웹 주소가 아니면 (invalid): %s", (raw) => {
    expect(sanitizeUrl(raw)).toBe("(invalid)");
  });

  // 새 [token] 경로가 생기면 가림 규칙 밖으로 새지 않게 막는다.
  it("app의 token 경로는 모두 가려진다", () => {
    const routes = readdirSync("app", { recursive: true, withFileTypes: false })
      .map(String)
      .filter((p) => /\[[^\]]*token[^\]]*\]$/i.test(p))
      .map((p) => "/" + p.split(/[\\/]/).filter((s) => !/^\(.*\)$/.test(s)).map((s) => (s.startsWith("[") ? "s3cret" : s)).join("/"));
    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) expect(sanitizeUrl(`http://127.0.0.1:3100${route}`)).not.toContain("s3cret");
  });
});
