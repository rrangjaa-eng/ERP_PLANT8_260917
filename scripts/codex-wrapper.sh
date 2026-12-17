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

# 진짜 CLI는 백그라운드로 띄우고 wait 한다 — 호출자가 래퍼에 TERM/INT/HUP을 보내면(예: spawnSync timeout) 래퍼만 죽고
# 진짜 CLI가 출력 파이프를 쥔 채 남지 않도록 신호를 자식에 전달하고, 자식을 거둔 뒤 정리(watcher 종료·push·unlock)를 한 번만 한다.
# 비대화형 bash는 &로 띄운 자식의 INT·QUIT를 무시로 시작시키므로(SigIgn 0x6), 진짜 CLI는 env --default-signal로 기본 동작을
# 되살려 띄운다(그래야 전달한 INT가 먹는다. env가 그 옵션을 모르면 그냥 띄운다). TTY의 ^C는 같은 프로세스 그룹이라 래퍼와
# 자식에 모두 가고, 래퍼는 INT를 자식에 한 번 더 전달할 뿐이다. 백그라운드 실행은 stdin을 /dev/null로 바꾸므로 <&0을 명시한다
# (stdin이 닫혀 있으면 <&0이 실패하므로 그때는 리다이렉트 없이 부른다).
GOT_SIGNAL=0
forward_signal() {
  GOT_SIGNAL="$2"
  kill -s "$1" "$CHILD" 2>/dev/null
}
CHILD=""
trap 'forward_signal TERM 15' TERM
trap 'forward_signal INT 2' INT
trap 'forward_signal HUP 1' HUP

LAUNCH=()
if env --default-signal=INT,QUIT true >/dev/null 2>&1; then
  LAUNCH=(env --default-signal=INT,QUIT)
fi
if { true <&0; } 2>/dev/null; then
  "${LAUNCH[@]}" "$REAL_CODEX" "$@" <&0 &
else
  "${LAUNCH[@]}" "$REAL_CODEX" "$@" &
fi
CHILD=$!
# CHILD가 정해지기 전에 온 신호는 위 핸들러가 자식에 못 보냈다 — 여기서 다시 전달한다.
if [ "$GOT_SIGNAL" != "0" ]; then
  case "$GOT_SIGNAL" in
    15) kill -s TERM "$CHILD" 2>/dev/null ;;
    2) kill -s INT "$CHILD" 2>/dev/null ;;
    1) kill -s HUP "$CHILD" 2>/dev/null ;;
  esac
fi

# 신호로 wait가 중간에 깨어나도 자식이 끝날 때까지 다시 기다린다.
while :; do
  wait "$CHILD"
  STATUS=$?
  kill -0 "$CHILD" 2>/dev/null || break
done
if [ "$GOT_SIGNAL" != "0" ]; then
  STATUS=$((128 + GOT_SIGNAL))
fi
trap '' TERM INT HUP

kill "$WATCHER" 2>/dev/null
wait "$WATCHER" 2>/dev/null

sync_auth push
if [ "$LOCKED" = "1" ]; then
  sync_auth unlock
fi
exit "$STATUS"
