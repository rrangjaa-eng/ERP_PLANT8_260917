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

  it.each(["not a url", "", "data:text/html,secret", "about:blank"])("웹 주소가 아니면 (invalid): %s", (raw) => {
    expect(sanitizeUrl(raw)).toBe("(invalid)");
  });
});
