#!/bin/bash
# codex 래퍼(scripts/install-codex.sh가 ~/.local/bin/codex로 설치). 진짜 CLI를 부르기 전에 공유 auth.json을
# pull 하고(갱신 임박 시 공유 잠금 포함), 실행 중에는 2초마다 로컬 auth.json 변경을 보아 push 하며(다른 세션이 갱신을 바로 본다),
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

# 갱신이 임박했으면(Codex는 8일째 갱신) 다른 세션과 같이 갱신하지 않도록 공유 잠금을 잡고 한 번 더 pull 한다.
LOCKED=0
if bash "$SYNC_SCRIPT" needs-lock >/dev/null 2>&1; then
  sync_auth lock
  LOCKED=1
  sync_auth pull
fi

# 감시 시작 전에 mtime을 찍어, 자식이 바로 바꾼 것도 놓치지 않는다. 감시는 이 래퍼($$)가 살아 있는 동안만 돈다.
SNAPSHOT="$(mtime_of)"
(
  last="$SNAPSHOT"
  while kill -0 $$ 2>/dev/null; do
    sleep 2 </dev/null >/dev/null 2>&1
    now="$(mtime_of)"
    if [ "$now" != "$last" ]; then
      last="$now"
      sync_auth push
    fi
  done
) >/dev/null &
WATCHER=$!

# 진짜 CLI는 포그라운드로 돌려 stdin·TTY·^C·신호가 그대로 전달된다.
"$REAL_CODEX" "$@"
STATUS=$?

kill "$WATCHER" 2>/dev/null
wait "$WATCHER" 2>/dev/null

sync_auth push
if [ "$LOCKED" = "1" ]; then
  sync_auth unlock
fi
exit "$STATUS"
