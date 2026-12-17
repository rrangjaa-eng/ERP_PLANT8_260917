import { expect, type Locator, type Page } from "@playwright/test";

export type Box = { x: number; y: number; width: number; height: number };

// React 19 서버 렌더러가 스트리밍 조각에 붙이는 표식(node_modules/react-dom/cjs/react-dom-server.node.development.js):
// 완성 내용은 `<div hidden id="S:n">`(표 안은 `<table hidden>…`, SVG·MathML은 display:none)에, 자리표시는 `<template id="B:n">`(10610·10637·10650줄)에 놓이고
// `$RC`/`$RV`가 몰아서 드러낼 때 둘 다 지운다(10675줄). 그래서 id가 `S:`로 시작하는 요소나 `B:` 템플릿이 남아 있으면 아직 안 드러난 것이다.
const STREAM_MARKER = "[id^='S:'], template[id^='B:']";

/**
 * 드러난 요소의 크기만 돌려준다 — 스트리밍 중 숨은 사본(`<div hidden id="S:n">`)을 잡으면 boundingBox()가 null이라,
 * 먼저 보일 때까지 기다린 뒤 잰다. 끝내 안 보이면 기다림 시간 초과로 실패하고, 그래도 null이면 이유를 적어 던진다.
 */
export async function visibleBox(locator: Locator, options: { timeout?: number } = {}): Promise<Box> {
  await expect(locator).toBeVisible(options);
  const box = await locator.boundingBox();
  if (!box) throw new Error("보이는 요소인데 boundingBox()가 null — 재는 사이 화면에서 사라졌다(숨은 스트리밍 사본이거나 detach).");
  return box;
}

/**
 * 숨은 스트리밍 조각이 모두 드러나 사라질 때까지 기다린다 — 그 전에 page.evaluate로 getBoundingClientRect·offsetWidth를 재면
 * display:none 안이라 0이 나온다. evaluate로 재기 전에 부른다.
 */
export async function waitForStreamSettled(page: Page): Promise<void> {
  await page.waitForFunction((selector) => !document.querySelector(selector), STREAM_MARKER);
}
