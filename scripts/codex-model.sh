#!/bin/bash
# Codex가 서버에서 추천하는 최신 모델 slug 한 줄을 stdout에 낸다(사용자 결정: Codex 검토는 언제나 최신 지능 모델).
# `codex debug models`의 목록 중 visibility가 "list"이고 추론 medium을 지원하는 것만 보고 priority가 가장 작은 것을 고른다.
# 조회·파싱 실패 시 아무것도 내지 않고 exit 0 — 호출자는 모델을 박지 않고 CLI 기본값(서버 추천)을 쓴다.
# 조회는 30초로 제한한다(호출자의 spawnSync timeout은 바깥 bash만 죽이고 파이프는 남는다). stdin은 닫아 둔다(안 닫으면 codex가 stdin을 기다린다). 자격·토큰은 읽지도 출력하지도 않는다.
RAW="$(timeout 30 codex debug models </dev/null 2>/dev/null)" || exit 0
printf '%s' "$RAW" | node -e '
let s = "";
process.stdin.on("data", (d) => (s += d));
process.stdin.on("end", () => {
  try {
    const models = JSON.parse(s).models;
    const ok = models
      .filter((m) => m.visibility === "list" && typeof m.slug === "string" && Number.isFinite(m.priority) &&
        Array.isArray(m.supported_reasoning_levels) && m.supported_reasoning_levels.some((l) => l.effort === "medium"))
      .sort((a, b) => a.priority - b.priority);
    if (ok.length > 0) process.stdout.write(ok[0].slug + "\n");
  } catch {
    // 파싱 실패: 빈 출력
  }
});
' 2>/dev/null
exit 0
