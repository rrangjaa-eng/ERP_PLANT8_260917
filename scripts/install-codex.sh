#!/bin/bash
# 클라우드 세션(Claude Code on the web)에서 Codex CLI를 설치하고, 환경 변수
# CODEX_AUTH_JSON_B64에 담긴 PC에서 로그인한 ChatGPT 자격을 ~/.codex/auth.json으로
# 복원한다. Codex는 디자인·계획 검토(/design-review·/plan-design-review·/plan-ceo-review·/plan-eng-review·/gsd-plan-phase, CLAUDE.md §6)에서만
# 쓰고, 인증은 ChatGPT 구독 로그인만 쓴다(사용자 결정 2026-10-01). 구독 계정은
# --with-access-token으로 로그인할 수 없어(agent identity JWT 요구) auth.json을 통째로
# 주입하는 것이 유일한 경로다. 로컬 PC 세션은 건드리지 않고, 어떤 실패 경로도 세션 자체를
# 막지 않는다(SessionStart 훅).
# refresh 토큰은 갱신마다 바뀌어 env 사본만으로는 다른 세션이 "already used"로 죽는다. 그래서 진짜 CLI는
# ~/.local/lib/codex-cli/bin에 설치하고, ~/.local/bin/codex는 scripts/codex-wrapper.sh(실행 전 pull · 실행 중/후 push)로 둔다.
# 공유 사본(/mnt/project-files/.codex-auth/auth.json)이 살아있는 원본이다 — 순서: env 복원 → pull → push(시드) → login status.

if [ "$CLAUDE_CODE_REMOTE" != "true" ]; then
  exit 0
fi

# 설치 버전은 고정하지 않는다(사용자 결정: Codex 검토는 언제나 최신). 레지스트리 최신을 조회해 쓰고,
# 조회가 실패하면 이미 설치된 진짜 CLI를 그대로 두며, 그것도 없을 때만 FALLBACK_VERSION으로 설치한다.
FALLBACK_VERSION=0.174.0

# pnpm 전역 설치(CLAUDE.md §1 pnpm만). 진짜 CLI는 별도 전역 bin 디렉터리에 두고, PATH의 ~/.local/bin/codex는
# 동기화 래퍼다. 전역 bin 디렉터리가 없으면 pnpm add -g가 실패하므로 만들어 PATH에 넣는다.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN_DIR="$HOME/.local/bin"
REAL_BIN_DIR="$HOME/.local/lib/codex-cli/bin"
mkdir -p "$BIN_DIR" "$REAL_BIN_DIR"
case ":$PATH:" in
  *":$BIN_DIR:"*) BIN_ON_PATH=1 ;;
  *) BIN_ON_PATH=0 ;;
esac
export PATH="$BIN_DIR:$REAL_BIN_DIR:$PATH"

# 멱등 설치: 진짜 CLI가 이미 원하는 버전이면 건너뛴다.
CURRENT_VERSION="$("$REAL_BIN_DIR/codex" --version 2>/dev/null | awk '{print $NF}')"
LATEST_VERSION="$(timeout 20 pnpm view @openai/codex version 2>/dev/null </dev/null | tail -n 1 | tr -d '[:space:]')"
if ! printf '%s' "$LATEST_VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  LATEST_VERSION=""
fi
if [ -n "$LATEST_VERSION" ]; then
  CODEX_VERSION="$LATEST_VERSION"
elif [ -n "$CURRENT_VERSION" ]; then
  CODEX_VERSION="$CURRENT_VERSION"
else
  CODEX_VERSION="$FALLBACK_VERSION"
fi
real_ok() {
  [ "$("$REAL_BIN_DIR/codex" --version 2>/dev/null | awk '{print $NF}')" = "$CODEX_VERSION" ]
}

if [ "$CURRENT_VERSION" = "$CODEX_VERSION" ]; then
  echo "install-codex: codex $CODEX_VERSION already installed — skipping"
else
  timeout 180 pnpm add -g --config.global-bin-dir="$REAL_BIN_DIR" "@openai/codex@$CODEX_VERSION" >/dev/null 2>&1
  if ! real_ok; then
    timeout 180 pnpm add -g --force --config.global-bin-dir="$REAL_BIN_DIR" "@openai/codex@$CODEX_VERSION" >/dev/null 2>&1
  fi
fi
# 업그레이드(최신 추적)가 실패해도 이미 동작하던 옛 진짜 CLI는 그대로 두고 이어 간다. 동작하는 CLI가 전혀 없을 때만
# CLI가 필요한 단계(래퍼 설치·login status)를 건너뛴다 — 자격 복원과 공유 사본 동기화는 CLI 없이도 한다.
HAVE_CLI=1
if ! real_ok; then
  if [ -n "$CURRENT_VERSION" ] && [ "$("$REAL_BIN_DIR/codex" --version 2>/dev/null | awk '{print $NF}')" = "$CURRENT_VERSION" ]; then
    echo "install-codex: real codex $CODEX_VERSION not installed — keeping working codex $CURRENT_VERSION" >&2
  else
    HAVE_CLI=0
    echo "install-codex: real codex $CODEX_VERSION not found in $REAL_BIN_DIR after pnpm add -g — keeping existing $BIN_DIR/codex" >&2
  fi
fi

# 래퍼 설치: 체크인된 scripts/codex-wrapper.sh에 동기화 스크립트·진짜 CLI의 절대 경로를 박아 복사한다.
if [ "$HAVE_CLI" = "1" ]; then
  rm -f "$BIN_DIR/codex"
  if sed -e "s|@SYNC_SCRIPT@|$SCRIPT_DIR/codex-auth-sync.sh|" -e "s|@REAL_CODEX@|$REAL_BIN_DIR/codex|" \
    "$SCRIPT_DIR/codex-wrapper.sh" > "$BIN_DIR/codex" 2>/dev/null; then
    chmod 755 "$BIN_DIR/codex"
  else
    echo "install-codex: failed to write codex wrapper to $BIN_DIR" >&2
    exit 0
  fi
  if [ "$BIN_ON_PATH" = "0" ]; then
    echo "install-codex: codex installed in $BIN_DIR, which is not on PATH"
  fi
fi

if [ -n "${CODEX_AUTH_JSON_B64:-}" ]; then
  # 자격 복원. umask를 먼저 걸어 임시파일이 생기는 순간부터 소유자만 읽게 한다.
  umask 077
  CODEX_DIR="${CODEX_HOME:-$HOME/.codex}"
  if ! mkdir -p "$CODEX_DIR" 2>/dev/null; then
    echo "install-codex: failed to create $CODEX_DIR" >&2
    exit 0
  fi
  if ! TMP="$(mktemp "$CODEX_DIR/auth.json.XXXXXX" 2>/dev/null)"; then
    echo "install-codex: mktemp in $CODEX_DIR failed — auth.json not written" >&2
    exit 0
  fi
  printf '%s' "$CODEX_AUTH_JSON_B64" | base64 -d > "$TMP" 2>/dev/null

  # 검증: JSON이고 tokens.refresh_token이 비어있지 않은 문자열인지 본다(0=쓴다, 1=잘못됨, 2=기존 유지).
  # refresh 토큰은 갱신마다 바뀐다 — 기존 auth.json이 유효하고 last_refresh가 env 사본보다 늦지 않으면
  # 덮지 않는다(재개 때 낡은 사본으로 덮으면 로그인이 풀린다).
  # try/catch로 감싸 오류 메시지를 절대 출력하지 않는다 — V8 JSON.parse 오류는
  # 입력 일부를 그대로 담아 토큰을 흘릴 수 있다.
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
    const fresh = read(process.argv[1]);
    if (!fresh) process.exit(1);
    const current = read(process.argv[2]);
    const at = (data) => Date.parse(data?.last_refresh ?? "") || 0;
    process.exit(current && at(current) >= at(fresh) ? 2 : 0);
  ' "$TMP" "$CODEX_DIR/auth.json" >/dev/null 2>&1
  case $? in
    0)
      chmod 600 "$TMP"
      mv -f "$TMP" "$CODEX_DIR/auth.json"
      echo "install-codex: restored $CODEX_DIR/auth.json"
      ;;
    2)
      rm -f "$TMP"
      echo "install-codex: kept $CODEX_DIR/auth.json (refreshed after the CODEX_AUTH_JSON_B64 copy)"
      ;;
    *)
      rm -f "$TMP"
      echo "install-codex: CODEX_AUTH_JSON_B64 is not valid base64 JSON with tokens.refresh_token — auth.json not written" >&2
      ;;
  esac
else
  echo "install-codex: CODEX_AUTH_JSON_B64 not set — codex installed but not logged in"
fi

# 공유 사본과 맞춘다: 더 새로운 공유 사본이 있으면 받고(pull), 내 것이 더 새로우면 시드한다(push).
bash "$SCRIPT_DIR/codex-auth-sync.sh" pull || true
bash "$SCRIPT_DIR/codex-auth-sync.sh" push || true

if [ "$HAVE_CLI" = "1" ]; then
  codex login status || true
fi

echo "install-codex: Codex needs api.openai.com, chatgpt.com and auth.openai.com — they pass through the proxy in Claude Code cloud sessions; if blocked in another environment, add them to that environment's network allowlist"

exit 0
