#!/bin/bash
# codex 래퍼(scripts/install-codex.sh가 ~/.local/bin/codex로 설치). 진짜 CLI를 부르기 전에 공유 auth.json을
# pull 하고, 실행 중에는 2초마다 로컬 auth.json 변경을 보아 push 하며(다른 세션이 갱신을 바로 본다),
# 끝난 뒤 한 번 더 push 한다. 인자·stdin·stdout·종료 코드는 그대로 전달하고, 동기화 상태 줄은 stderr로만 낸다.
# 아래 두 경로는 설치 때 박힌다(env로 덮을 수 있다).

SYNC_SCRIPT="${CODEX_SYNC_SCRIPT:-@SYNC_SCRIPT@}"
REAL_CODEX="${CODEX_REAL_BIN:-@REAL_CODEX@}"
AUTH_FILE="${CODEX_HOME:-$HOME/.codex}/auth.json"

sync_auth() {
  bash "$SYNC_SCRIPT" "$1" >&2 || true
}

mtime_of() {
  stat -c %y "$AUTH_FILE" 2>/dev/null || stat -f %m "$AUTH_FILE" 2>/dev/null || echo none
}

sync_auth pull

"$REAL_CODEX" "$@" <&0 &
CHILD=$!
trap 'kill -TERM "$CHILD" 2>/dev/null' TERM
trap 'kill -INT "$CHILD" 2>/dev/null' INT

(
  last="$(mtime_of)"
  while kill -0 "$CHILD" 2>/dev/null; do
    sleep 2
    now="$(mtime_of)"
    if [ "$now" != "$last" ]; then
      last="$now"
      sync_auth push
    fi
  done
) &
WATCHER=$!

wait "$CHILD"
STATUS=$?
# 신호로 wait가 먼저 풀렸으면 자식이 끝날 때까지 다시 기다린다.
while kill -0 "$CHILD" 2>/dev/null; do
  wait "$CHILD"
  STATUS=$?
done
kill "$WATCHER" 2>/dev/null
wait "$WATCHER" 2>/dev/null

sync_auth push
exit "$STATUS"
