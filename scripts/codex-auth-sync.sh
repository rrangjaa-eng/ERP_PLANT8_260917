#!/bin/bash
# Codex ChatGPT 자격(auth.json) 공유 사본 동기화. refresh 토큰은 한 번 쓰면 바뀌므로, 갱신한 세션의
# auth.json만 새것이고 다른 세션이 env의 낡은 사본으로 복원하면 "refresh token was already used"로 죽는다.
# 그래서 공유 사본($SHARED/auth.json)을 살아있는 원본으로 두고, codex 실행 전에 pull, 실행 중·후에 push 한다.
# 더 새로운 쪽(last_refresh)만 이긴다. 사용: codex-auth-sync.sh pull|push
# 공유 디렉터리의 부모가 없으면(프로젝트 밖 세션) 아무것도 하지 않는다. 운영 실패로 0이 아닌 코드를 내지 않는다.
# 토큰 값은 출력하지 않는다 — 상태 줄만 낸다.

MODE="${1:-}"
SHARED_DIR="${CODEX_AUTH_SHARED_DIR:-/mnt/project-files/.codex-auth}"
SHARED_FILE="$SHARED_DIR/auth.json"
LOCAL_DIR="${CODEX_HOME:-$HOME/.codex}"
LOCAL_FILE="$LOCAL_DIR/auth.json"

if [ ! -d "$(dirname "$SHARED_DIR")" ]; then
  echo "codex-auth-sync: $(dirname "$SHARED_DIR") not found — shared copy not used"
  exit 0
fi

case "$MODE" in
  pull) SRC="$SHARED_FILE"; DST="$LOCAL_FILE" ;;
  push) SRC="$LOCAL_FILE"; DST="$SHARED_FILE" ;;
  *)
    echo "codex-auth-sync: usage: codex-auth-sync.sh pull|push"
    exit 0
    ;;
esac

# 0=복사한다, 2=원본이 없거나 잘못됨, 3=원본이 더 새롭지 않음.
# try/catch로 감싸 오류 메시지를 출력하지 않는다 — V8 JSON.parse 오류는 입력 일부를 담아 토큰을 흘릴 수 있다.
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
if ! TMP="$(mktemp "$DST_DIR/auth.json.XXXXXX" 2>/dev/null)"; then
  echo "codex-auth-sync: $MODE failed — mktemp in $DST_DIR"
  exit 0
fi
if cp "$SRC" "$TMP" 2>/dev/null && chmod 600 "$TMP" 2>/dev/null && mv -f "$TMP" "$DST" 2>/dev/null; then
  echo "codex-auth-sync: $MODE ok ($DST)"
else
  rm -f "$TMP"
  echo "codex-auth-sync: $MODE failed — copy to $DST"
fi
exit 0
