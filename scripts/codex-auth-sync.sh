#!/bin/bash
# Codex ChatGPT 자격(auth.json) 공유 사본 동기화. refresh 토큰은 한 번 쓰면 바뀌므로, 갱신한 세션의
# auth.json만 새것이고 다른 세션이 env의 낡은 사본으로 복원하면 "refresh token was already used"로 죽는다.
# 그래서 공유 사본($SHARED/auth.json)을 살아있는 원본으로 두고, codex 실행 전에 pull, 실행 중·후에 push 한다.
# 더 새로운 쪽(last_refresh)만 이긴다. 사용: codex-auth-sync.sh pull|push|needs-lock|lock|unlock
# needs-lock: 로컬 last_refresh가 7일 12시간보다 오래돼 갱신이 임박하면 0, 아니면 1. lock/unlock: 세션 간 갱신 잠금
# ($SHARED/refresh.lock 디렉터리, mkdir로 원자적). 10분 넘은 잠금은 낡은 것으로 보고 넘겨받고, 120초 기다려도 못 잡으면 경고만 내고 진행한다.
# 공유 디렉터리의 부모가 없으면(프로젝트 밖 세션) 아무것도 하지 않는다. 운영 실패로 0이 아닌 코드를 내지 않는다.
# 토큰 값은 출력하지 않는다 — 상태 줄만 낸다.

MODE="${1:-}"
SHARED_DIR="${CODEX_AUTH_SHARED_DIR:-/mnt/project-files/.codex-auth}"
SHARED_FILE="$SHARED_DIR/auth.json"
LOCAL_DIR="${CODEX_HOME:-$HOME/.codex}"
LOCAL_FILE="$LOCAL_DIR/auth.json"

LOCK_DIR="$SHARED_DIR/refresh.lock"

file_age_secs() {
  local m
  m="$(stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null)" || return 1
  echo $(( $(date +%s) - m ))
}

if [ ! -d "$(dirname "$SHARED_DIR")" ]; then
  case "$MODE" in
    needs-lock) exit 1 ;;
    lock | unlock) exit 0 ;;
  esac
  echo "codex-auth-sync: $(dirname "$SHARED_DIR") not found — shared copy not used"
  exit 0
fi

case "$MODE" in
  needs-lock)
    # try/catch로 감싸 오류 메시지를 출력하지 않는다(토큰 노출 방지).
    node -e '
      const fs = require("fs");
      try {
        const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        const at = Date.parse(data.last_refresh ?? "");
        process.exit(at && Date.now() - at > (7 * 24 + 12) * 3600 * 1000 ? 0 : 1);
      } catch {
        process.exit(1);
      }
    ' "$LOCAL_FILE" >/dev/null 2>&1
    exit $?
    ;;
  lock)
    WAIT="${CODEX_LOCK_WAIT_SECS:-120}"
    POLL="${CODEX_LOCK_POLL_SECS:-2}"
    STALE="${CODEX_LOCK_STALE_SECS:-600}"
    mkdir -p "$SHARED_DIR" 2>/dev/null
    waited=0
    while :; do
      if mkdir "$LOCK_DIR" 2>/dev/null; then
        echo "codex-auth-sync: lock acquired"
        exit 0
      fi
      age="$(file_age_secs "$LOCK_DIR")" || age=0
      if [ "$age" -gt "$STALE" ]; then
        rm -rf "$LOCK_DIR" 2>/dev/null
        continue
      fi
      if [ "$waited" -ge "$WAIT" ]; then
        echo "codex-auth-sync: lock timeout after ${WAIT}s — proceeding without the lock" >&2
        exit 0
      fi
      sleep "$POLL"
      waited=$((waited + POLL))
    done
    ;;
  unlock)
    rm -rf "$LOCK_DIR" 2>/dev/null
    exit 0
    ;;
esac

case "$MODE" in
  pull) SRC="$SHARED_FILE"; DST="$LOCAL_FILE" ;;
  push) SRC="$LOCAL_FILE"; DST="$SHARED_FILE" ;;
  *)
    echo "codex-auth-sync: usage: codex-auth-sync.sh pull|push|needs-lock|lock|unlock"
    exit 0
    ;;
esac

# 같은 머신의 동시 pull/push는 flock으로 직렬화한다(flock이 없으면 없이 진행). 확인+복사+mv 전체가 잠금 안이다.
mkdir -p "$LOCAL_DIR" 2>/dev/null
if command -v flock >/dev/null 2>&1 && exec 9>"$LOCAL_DIR/.auth-sync.lock" 2>/dev/null; then
  flock -w 30 9 || true
fi

# 0=복사한다, 2=원본이 없거나 잘못됨, 3=원본이 더 새롭지 않음.
# try/catch로 감싸 오류 메시지를 출력하지 않는다 — V8 JSON.parse 오류는 입력 일부를 담아 토큰을 흘릴 수 있다.
check_fresh() {
  node -e '
  const fs = require("fs");
  const read = (path) => {
    try {
      const data = JSON.parse(fs.readFileSync(path, "utf8"));
      return typeof data.tokens?.refresh_token === "string" && data.tokens.refresh_token.length > 0 ? data : null;
    } catch {
      return null;
    }
  };
  const at = (data) => Date.parse(data?.last_refresh ?? "") || 0;
  const src = read(process.argv[1]);
  if (!src) process.exit(2);
  const dst = read(process.argv[2]);
  process.exit(!dst || at(src) > at(dst) ? 0 : 3);
' "$SRC" "$DST" >/dev/null 2>&1
}

check_fresh
case $? in
  0) ;;
  2)
    echo "codex-auth-sync: $MODE skipped (source missing or invalid)"
    exit 0
    ;;
  *)
    echo "codex-auth-sync: $MODE skipped (destination is up to date)"
    exit 0
    ;;
esac

umask 077
DST_DIR="$(dirname "$DST")"
if ! mkdir -p "$DST_DIR" 2>/dev/null; then
  echo "codex-auth-sync: $MODE failed — cannot create $DST_DIR"
  exit 0
fi
if [ "$MODE" = "push" ]; then
  # 비정상 종료로 남은 임시 사본(토큰 포함)을 치운다.
  find "$DST_DIR" -maxdepth 1 -name 'auth.json.*' -type f -mmin +10 -delete 2>/dev/null
fi
if ! TMP="$(mktemp "$DST_DIR/auth.json.XXXXXX" 2>/dev/null)"; then
  echo "codex-auth-sync: $MODE failed — mktemp in $DST_DIR"
  exit 0
fi
# 공유 디렉터리는 다른 세션과 flock을 같이 못 쓰므로 mv 직전에 한 번 더 새로움을 확인한다.
if cp "$SRC" "$TMP" 2>/dev/null && chmod 600 "$TMP" 2>/dev/null && check_fresh && mv -f "$TMP" "$DST" 2>/dev/null; then
  echo "codex-auth-sync: $MODE ok ($DST)"
else
  rm -f "$TMP"
  echo "codex-auth-sync: $MODE failed — copy to $DST"
fi
exit 0
