#!/bin/bash
# 클라우드 세션에서 eli5 스킬(듣는 사람 수준에 맞춘 설명)을 쓸 수 있게 한다.
# 출처는 dreambigou/eli5다(사용자 결정 2026-12-04 — 2026-10-06에 넣은 커뮤니티판 eli5를 교체).
# 로컬 PC의 플러그인 eli5@claude-community(커뮤니티판, 2026-10-06 기준)와는 이름만 같은 다른 스킬이다.
# 클라우드는 세션마다 새 컨테이너라 install-gstack.sh처럼 ~/.claude/skills에 스킬 파일을 직접 받는다.
# 로컬은 건드리지 않고, 어떤 실패도 세션을 막지 않는다(SessionStart 훅).

if [ "$CLAUDE_CODE_REMOTE" != "true" ]; then
  exit 0
fi

# 버전 고정: dreambigou/eli5의 커밋과 그 SKILL.md의 sha256.
# 스킬은 모든 세션 프롬프트에 들어가므로 해시가 다른 내용은 설치하지 않는다.
ELI5_PIN="a766623b062331fdde53467001379b4ddf3acc2f"
ELI5_SHA256="a671efd44a818aee7dbe4ea2ec634079401c3f578c08cb634c2b6181ced2dbe9"
URL="https://raw.githubusercontent.com/dreambigou/eli5/$ELI5_PIN/skills/eli5/SKILL.md"
SKILL_DIR="$HOME/.claude/skills/eli5"
SKILL_FILE="$SKILL_DIR/SKILL.md"

hash_ok() { echo "$ELI5_SHA256  $1" | sha256sum -c --status 2>/dev/null; }

# 멱등: 같은 해시의 파일이 있으면 건너뛴다. 다르거나 깨진 파일은 먼저 지우고 다시 받는다
# (다시 받기가 실패해도 검증 안 된 스킬이 남지 않게).
if [ -f "$SKILL_FILE" ] && hash_ok "$SKILL_FILE"; then
  echo "install-eli5: already installed — skipping"
  exit 0
fi
rm -f "$SKILL_FILE"

mkdir -p "$SKILL_DIR" && TMP="$(mktemp "$SKILL_DIR/.SKILL.md.XXXXXX")" \
  && curl -fsS -m 30 -o "$TMP" "$URL" && hash_ok "$TMP" && mv -f "$TMP" "$SKILL_FILE"
status=$?
[ -n "${TMP:-}" ] && rm -f "$TMP"
if [ "$status" -ne 0 ]; then
  echo "install-eli5: download, checksum or install failed ($ELI5_PIN) — eli5 unavailable this session" >&2
  exit 0
fi
echo "install-eli5: installed ($ELI5_PIN)"
exit 0
