import { writeFile } from "node:fs/promises";
import { test as base } from "@playwright/test";
import { sanitizeUrl } from "./failure-evidence";

export * from "@playwright/test";

const KEPT = 20;
const EVIDENCE_TIMEOUT_MS = 5_000;

function keep(list: string[], url: string): void {
  list.push(sanitizeUrl(url));
  if (list.length > KEPT) list.shift();
}

// 실패한 테스트만 화면 상태를 남긴다. 저장소와 CI 로그가 공개라 글자 · 입력 값 · 쿠키 · 헤더는 담지 않는다.
// auto가 아니라 `page`를 덮는다 — page를 안 쓰는 테스트에는 페이지를 만들지 않는다.
export const test = base.extend({
  page: async ({ page }, provide, testInfo) => {
    const navigations: string[] = [];
    const documentRequests: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) keep(navigations, frame.url());
    });
    page.on("request", (request) => {
      if (request.resourceType() === "document") keep(documentRequests, request.url());
    });

    await provide(page);

    if (testInfo.status === testInfo.expectedStatus || page.isClosed()) return;
    try {
      // 멈춘 페이지에서 정리가 테스트 시간 끝까지 늘어나지 않게 기다림을 자른다.
      const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), EVIDENCE_TIMEOUT_MS).unref());
      const state = await Promise.race([timeout, page.evaluate(() => ({
        readyState: document.readyState,
        navigationType: (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type ?? null,
        hydrated: [...document.querySelectorAll("body *")].some((el) =>
          Object.keys(el).some((key) => key.startsWith("__reactFiber")),
        ),
        dialogs: [...document.querySelectorAll("dialog")].map((d) => ({
          ui: d.dataset.ui ?? null,
          open: d.open,
          modal: d.matches(":modal"),
          rendered: d.checkVisibility(),
        })),
        activeElement: document.activeElement
          ? { tag: document.activeElement.tagName.toLowerCase(), ui: document.activeElement.getAttribute("data-ui") }
          : null,
      }))]);
      const evidence = { url: sanitizeUrl(page.url()), ...state, navigations, documentRequests };
      const path = testInfo.outputPath("failure-evidence.json");
      await writeFile(path, JSON.stringify(evidence, null, 2));
      await testInfo.attach("failure-evidence", { path, contentType: "application/json" });
      console.log(`[failure-evidence] ${JSON.stringify(evidence)}`);
    } catch (error) {
      // 증거 수집 실패가 원래 테스트 실패를 가리면 안 된다. 오류 글에는 URL이 실릴 수 있어 이름만 남긴다.
      console.log(`[failure-evidence] 수집 실패: ${error instanceof Error ? error.name : "unknown"}`);
    }
  },
});
