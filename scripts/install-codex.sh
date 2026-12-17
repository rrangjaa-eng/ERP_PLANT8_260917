#!/bin/bash
# 클라우드 세션(Claude Code on the web)에서 최신 진짜 Codex CLI를 설치한다. Codex는 디자인·계획 검토
# (/design-review·/plan-design-review·/plan-ceo-review·/plan-eng-review·/gsd-plan-phase, CLAUDE.md §6)에서만 쓰고,
# 인증은 ChatGPT 구독 로그인만 쓴다. 로그인은 한 곳에서만 온다: claude.ai 환경 설정 스크립트가
# ~/.local/bin/codex에 깐 codex-cloud(GCS 저장소의 auth.json을 잠금 아래 갱신·공유)다. 이 스크립트는
# 자격(auth.json)을 만지지 않고 codex-cloud를 덮어쓰지 않는다(파일에 CODEX_STORE_URI가 있으면 codex-cloud).
# 진짜 CLI는 ~/.local/lib/codex-cli/bin에 설치하고, CLAUDE_ENV_FILE이 있으면 CODEX_REAL_BIN으로 알려
# codex-cloud가 이번 세션의 Bash에서 최신 CLI를 돌리게 한다. codex-cloud가 아니면(없음·옛 래퍼·옛 pnpm 실행 스크립트) ~/.local/bin/codex를
# 진짜 CLI로 가는 링크로 둔다 — 그때는 공유 로그인 없이 돈다. 로컬 PC 세션은 건드리지 않고, 어떤 실패
# 경로도 세션 자체를 막지 않는다(SessionStart 훅).

if [ "$CLAUDE_CODE_REMOTE" != "true" ]; then
  exit 0
fi

# 설치 버전은 고정하지 않는다(사용자 결정: Codex 검토는 언제나 최신). 레지스트리 최신을 조회해 쓰고,
# 조회가 실패하면 이미 설치된 진짜 CLI를 그대로 두며, 그것도 없을 때만 FALLBACK_VERSION으로 설치한다.
FALLBACK_VERSION=0.174.0

# pnpm 전역 설치(CLAUDE.md §1 pnpm만). 진짜 CLI는 별도 전역 bin 디렉터리에 둔다.
# 전역 bin 디렉터리가 없으면 pnpm add -g가 실패하므로 만들어 PATH에 넣는다.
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
# CLI가 필요한 단계(링크·CODEX_REAL_BIN·login status)를 건너뛴다.
HAVE_CLI=1
if ! real_ok; then
  if [ -n "$CURRENT_VERSION" ] && [ "$("$REAL_BIN_DIR/codex" --version 2>/dev/null | awk '{print $NF}')" = "$CURRENT_VERSION" ]; then
    echo "install-codex: real codex $CODEX_VERSION not installed — keeping working codex $CURRENT_VERSION" >&2
  else
    HAVE_CLI=0
    echo "install-codex: real codex $CODEX_VERSION not found in $REAL_BIN_DIR after pnpm add -g — keeping existing $BIN_DIR/codex" >&2
  fi
fi

if [ "$HAVE_CLI" = "1" ]; then
  if [ -f "$BIN_DIR/codex" ] && grep -q 'CODEX_STORE_URI' "$BIN_DIR/codex" 2>/dev/null; then
    # codex-cloud(환경 설정 스크립트가 설치)는 덮지 않는다. 진짜 CLI 위치만 알려 최신 CLI로 돌게 한다.
    if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
      echo "export CODEX_REAL_BIN=\"$REAL_BIN_DIR/codex\"" >> "$CLAUDE_ENV_FILE" 2>/dev/null || true
    else
      echo "install-codex: CLAUDE_ENV_FILE not set — codex-cloud will use the codex found on PATH"
    fi
  else
    # codex-cloud가 아닌 것(없음·옛 폴더 래퍼·#418 이전 스크립트가 쓴 pnpm 실행 스크립트)은 진짜 CLI 링크로 바꾼다.
    rm -f "$BIN_DIR/codex"
    ln -s "$REAL_BIN_DIR/codex" "$BIN_DIR/codex"
    echo "install-codex: GCS login wrapper (codex-cloud) is not installed by the environment — Codex runs without the shared login"
  fi
  if [ "$BIN_ON_PATH" = "0" ]; then
    echo "install-codex: codex installed in $BIN_DIR, which is not on PATH"
  fi
fi

if [ "$HAVE_CLI" = "1" ]; then
  codex login status || true
fi

echo "install-codex: Codex needs api.openai.com, chatgpt.com and auth.openai.com — they pass through the proxy in Claude Code cloud sessions; if blocked in another environment, add them to that environment's network allowlist"

exit 0
