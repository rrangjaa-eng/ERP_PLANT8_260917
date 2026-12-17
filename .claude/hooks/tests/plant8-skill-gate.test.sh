#!/usr/bin/env bash
# 회귀 테스트 — plant8-skill-gate.sh (D-02: 커밋 전 verification-before-completion,
# D-04 폐기(2026-10-01): 세션 안에서 gsd-executor를 몇 번이든·다음 웨이브도 띄울 수 있다)
# payload를 stdin으로 넣어 각 이벤트를 검증한다. 실제 리포를 절대 건드리지 않는다.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOKS="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO="$(cd "$HOOKS/../.." && pwd)"

export TMPDIR
TMPDIR="$(mktemp -d)"
trap 'rm -rf "$TMPDIR"' EXIT

gates_checksum() {
  find "$REPO/.claude/gates" -type f -name '*.log' 2>/dev/null | sort | xargs -r cat | md5sum | cut -d' ' -f1
}
REAL_GATES_BEFORE="$(gates_checksum)"

PASS=0
FAIL=0

expect_rc() {
  local desc="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then
    PASS=$((PASS + 1))
  else
    FAIL=$((FAIL + 1))
    echo "FAIL: $desc (expected rc=$expected, got rc=$actual; stderr=$HOOK_STDERR; stdout=$HOOK_STDOUT)"
  fi
}

expect_contains() {
  local desc="$1" haystack="$2" needle="$3"
  if printf '%s' "$haystack" | grep -qF "$needle"; then
    PASS=$((PASS + 1))
  else
    FAIL=$((FAIL + 1))
    echo "FAIL: $desc (expected to contain '$needle', got: $haystack)"
  fi
}

expect_not_contains() {
  local desc="$1" haystack="$2" needle="$3"
  if printf '%s' "$haystack" | grep -qF "$needle"; then
    FAIL=$((FAIL + 1))
    echo "FAIL: $desc (expected NOT to contain '$needle', got: $haystack)"
  else
    PASS=$((PASS + 1))
  fi
}

new_project() {
  local dir
  dir="$(mktemp -d "$TMPDIR/proj.XXXXXX")"
  mkdir -p "$dir/.planning/phases/04-test" "$dir/.planning/quick" "$dir/.claude/gates" "$dir/docs/designs"
  printf 'current_phase: 4\n' > "$dir/.planning/STATE.md"
  git -C "$dir" init -q
  git -C "$dir" config user.name "test"
  git -C "$dir" config user.email "test@example.com"
  git -C "$dir" commit -q --allow-empty -m "init"
  printf '%s' "$dir"
}

# hook <script> <event> <json> <project-dir>
hook() {
  local script="$1" event="$2" json="$3" project="$4"
  local errfile
  errfile="$(mktemp "$TMPDIR/stderr.XXXXXX")"
  HOOK_STDOUT="$(printf '%s' "$json" | CLAUDE_PROJECT_DIR="$project" bash "$HOOKS/$script" "$event" 2>"$errfile")"
  HOOK_RC=$?
  HOOK_STDERR="$(cat "$errfile")"
  rm -f "$errfile"
}

payload_skill() {
  local session="$1" skill="$2" agent="${3:-}"
  if [ -n "$agent" ]; then
    jq -nc --arg s "$session" --arg sk "$skill" --arg a "$agent" \
      '{session_id:$s, tool_name:"Skill", tool_input:{skill:$sk}, agent_id:$a}'
  else
    jq -nc --arg s "$session" --arg sk "$skill" \
      '{session_id:$s, tool_name:"Skill", tool_input:{skill:$sk}}'
  fi
}

payload_agent() {
  local session="$1" sub="$2" agent="${3:-}"
  if [ -n "$agent" ]; then
    jq -nc --arg s "$session" --arg sub "$sub" --arg a "$agent" \
      '{session_id:$s, tool_name:"Agent", tool_input:{subagent_type:$sub}, agent_id:$a}'
  else
    jq -nc --arg s "$session" --arg sub "$sub" \
      '{session_id:$s, tool_name:"Agent", tool_input:{subagent_type:$sub}}'
  fi
}

payload_bash() {
  local session="$1" cmd="$2" cwd="$3" agent="${4:-}"
  if [ -n "$agent" ]; then
    jq -nc --arg s "$session" --arg c "$cmd" --arg d "$cwd" --arg a "$agent" \
      '{session_id:$s, tool_name:"Bash", tool_input:{command:$c}, cwd:$d, agent_id:$a}'
  else
    jq -nc --arg s "$session" --arg c "$cmd" --arg d "$cwd" \
      '{session_id:$s, tool_name:"Bash", tool_input:{command:$c}, cwd:$d}'
  fi
}

record_skill() {
  local project="$1" session="$2" skill="$3" agent="${4:-}"
  local payload
  payload="$(payload_skill "$session" "$skill" "$agent")"
  printf '%s' "$payload" | CLAUDE_PROJECT_DIR="$project" bash "$HOOKS/plant8-skill-gate.sh" record-skill >/dev/null 2>&1
}

# 게이트 로그 줄을 skill-gate와 같은 형식으로 직접 쓴다: '<skill> <분단위 시각> session=<id>'
write_gate_line() {  # $4=로그 이름(기본 phase-04)
  local project="$1" skill="$2" session="$3" log="${4:-phase-04}"
  mkdir -p "$project/.claude/gates"
  echo "$skill $(date -u +%Y-%m-%dT%H:%MZ) session=$session" >> "$project/.claude/gates/$log.log"
}

stage_file() {
  local project="$1" rel="$2" content="${3:-x}"
  mkdir -p "$(dirname "$project/$rel")"
  printf '%s\n' "$content" > "$project/$rel"
  git -C "$project" add "$rel"
}

# D-04: gsd-executor가 agent 이벤트의 다른 모든 검사를 통과하도록 준비한다.
executor_ready_session() {
  local project="$1" session="$2"
  write_gate_line "$project" plan-ceo-review "$session"
  write_gate_line "$project" plan-eng-review "$session"
  record_skill "$project" "$session" gsd-execute-phase
}

# ---------------------------------------------------------------------------
# D-02, 문서 커밋
projD="$(new_project)"
SD="sid-doc-$$"
stage_file "$projD" docs/note.md "note"
hook plant8-skill-gate.sh bash "$(payload_bash "$SD" 'git commit -m "docs: x"' "$projD")" "$projD"
expect_rc "doc commit without verification -> exit 2" 2 "$HOOK_RC"
expect_contains "doc commit stderr mentions verification-before-completion" "$HOOK_STDERR" "verification-before-completion"
expect_not_contains "doc commit stderr does not demand test-driven-development" "$HOOK_STDERR" "test-driven-development"

record_skill "$projD" "$SD" verification-before-completion
hook plant8-skill-gate.sh bash "$(payload_bash "$SD" 'git commit -m "docs: x"' "$projD")" "$projD"
expect_rc "doc commit after verification -> exit 0" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# D-02, 코드 커밋
projC="$(new_project)"
SC="sid-code-$$"
stage_file "$projC" app/x.ts "code"
record_skill "$projC" "$SC" verification-before-completion
hook plant8-skill-gate.sh bash "$(payload_bash "$SC" 'git commit -m "feat: x"' "$projC")" "$projC"
expect_rc "code commit with only verification -> exit 2" 2 "$HOOK_RC"
expect_contains "code commit stderr mentions test-driven-development" "$HOOK_STDERR" "test-driven-development"

record_skill "$projC" "$SC" test-driven-development
hook plant8-skill-gate.sh bash "$(payload_bash "$SC" 'git commit -m "feat: x"' "$projC")" "$projC"
expect_rc "code commit with TDD+verification -> exit 0" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# D-02, gsd-tools 커밋 (에이전트별 검사)
projG="$(new_project)"
SG="sid-gsdtools-$$"
mkdir -p "$projG/.planning"
GSD_CMD='node .claude/gsd-core/bin/gsd-tools.cjs commit "docs: x" --files .planning/x.md'
record_skill "$projG" "$SG" verification-before-completion
hook plant8-skill-gate.sh bash "$(payload_bash "$SG" "$GSD_CMD" "$projG" sub1)" "$projG"
expect_rc "gsd-tools commit: main verified but sub1 not -> exit 2 (per-agent)" 2 "$HOOK_RC"

record_skill "$projG" "$SG" verification-before-completion sub1
hook plant8-skill-gate.sh bash "$(payload_bash "$SG" "$GSD_CMD" "$projG" sub1)" "$projG"
expect_rc "gsd-tools commit: after sub1 verified -> exit 0" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# 커밋 아닌 명령
projN="$(new_project)"
SN="sid-noncommit-$$"
hook plant8-skill-gate.sh bash "$(payload_bash "$SN" 'git status' "$projN")" "$projN"
expect_rc "non-commit command -> exit 0" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# D-04, 거부된 디스패치는 한 번 허용을 쓰지 않는다
projE1="$(new_project)"
E1="sid-d04-e1-$$"
write_gate_line "$projE1" plan-ceo-review "$E1"
write_gate_line "$projE1" plan-eng-review "$E1"
hook plant8-skill-gate.sh agent "$(payload_agent "$E1" gsd-executor)" "$projE1"
expect_rc "D-04 E1: gsd-execute-phase 미기록 -> exit 2" 2 "$HOOK_RC"
expect_contains "D-04 E1: 기존 메시지(GSD 워크플로 안에서만)" "$HOOK_STDERR" "GSD 워크플로 안에서만"

record_skill "$projE1" "$E1" gsd-execute-phase
hook plant8-skill-gate.sh agent "$(payload_agent "$E1" gsd-executor)" "$projE1"
expect_rc "D-04 E1: 첫 실제 디스패치 -> exit 0" 0 "$HOOK_RC"

hook plant8-skill-gate.sh agent "$(payload_agent "$E1" gsd-executor)" "$projE1"
expect_rc "D-04 폐기: 두 번째 디스패치도 같은 세션에서 -> exit 0" 0 "$HOOK_RC"

projE2="$(new_project)"
E2="sid-d04-e2-$$"
write_gate_line "$projE2" plan-ceo-review "$E2"
record_skill "$projE2" "$E2" gsd-execute-phase
hook plant8-skill-gate.sh agent "$(payload_agent "$E2" gsd-executor)" "$projE2"
expect_rc "D-04 E2: plan-eng-review 누락 -> exit 2 (Pre-build 게이트)" 2 "$HOOK_RC"
write_gate_line "$projE2" plan-eng-review "$E2"
hook plant8-skill-gate.sh agent "$(payload_agent "$E2" gsd-executor)" "$projE2"
expect_rc "D-04 E2: plan-eng-review 추가 뒤 -> exit 0" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# 플러그인 접두어(plant8:gsd-executor)도 gsd-executor와 같이 게이트한다
projP="$(new_project)"
SP="sid-prefix-$$"
write_gate_line "$projP" plan-ceo-review "$SP"
write_gate_line "$projP" plan-eng-review "$SP"
hook plant8-skill-gate.sh agent "$(payload_agent "$SP" plant8:gsd-executor)" "$projP"
expect_rc "P1: plant8:gsd-executor, gsd-execute-phase 미기록 -> exit 2" 2 "$HOOK_RC"
expect_contains "P1: 기존 메시지(GSD 워크플로 안에서만)" "$HOOK_STDERR" "GSD 워크플로 안에서만"
record_skill "$projP" "$SP" gsd-execute-phase
hook plant8-skill-gate.sh agent "$(payload_agent "$SP" plant8:gsd-executor)" "$projP"
expect_rc "P1: 기록 뒤 plant8:gsd-executor -> exit 0" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# D-04, 검사 범위
hook plant8-skill-gate.sh agent "$(payload_agent "$E1" gsd-executor sub1)" "$projE1"
expect_rc "D-04 E1: 서브에이전트 payload는 무시 -> exit 0" 0 "$HOOK_RC"

record_skill "$projE1" "$E1" gsd-plan-phase
hook plant8-skill-gate.sh agent "$(payload_agent "$E1" gsd-planner)" "$projE1"
expect_rc "D-04 E1: executor 플래그가 서도 gsd-planner는 허용" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# quick 실행자는 페이즈 계획 게이트를 보지 않는다(2026-10-02: /gsd-quick 실행자가 늘 막혀 Opus 메인이 구현함)
projQ="$(new_project)"
SQ="sid-quick-$$"
record_skill "$projQ" "$SQ" gsd-quick
hook plant8-skill-gate.sh agent "$(payload_agent "$SQ" gsd-executor)" "$projQ"
expect_rc "Q1: /gsd-quick 뒤 gsd-executor, 페이즈 게이트 없어도 -> exit 0" 0 "$HOOK_RC"
expect_not_contains "Q1: Pre-build 게이트 안내 없음" "$HOOK_STDERR" "Pre-build"

projQ2="$(new_project)"
SQ2="sid-quick-batch-$$"
record_skill "$projQ2" "$SQ2" gsd-quick-batch
hook plant8-skill-gate.sh agent "$(payload_agent "$SQ2" gsd-executor)" "$projQ2"
expect_rc "Q2: /gsd-quick-batch 뒤 gsd-executor -> exit 0" 0 "$HOOK_RC"

projQ3="$(new_project)"
SQ3="sid-quick-phase-$$"
record_skill "$projQ3" "$SQ3" gsd-quick
record_skill "$projQ3" "$SQ3" gsd-execute-phase
hook plant8-skill-gate.sh agent "$(payload_agent "$SQ3" gsd-executor)" "$projQ3"
expect_rc "Q3: /gsd-execute-phase도 불렀으면 페이즈 게이트 검사 유지 -> exit 2" 2 "$HOOK_RC"
expect_contains "Q3: Pre-build 게이트 안내" "$HOOK_STDERR" "Pre-build"

projQ4="$(new_project)"
SQ4="sid-quick-phaseplan-$$"
record_skill "$projQ4" "$SQ4" gsd-quick
hook plant8-skill-gate.sh agent "$(jq -nc --arg s "$SQ4" '{session_id:$s, tool_name:"Agent", tool_input:{subagent_type:"gsd-executor", prompt:"Execute .planning/phases/04-test/04-01-PLAN.md"}}')" "$projQ4"
expect_rc "Q4: quick로 불러도 페이즈 PLAN을 실행하면 게이트 검사 -> exit 2" 2 "$HOOK_RC"
hook plant8-skill-gate.sh agent "$(jq -nc --arg s "$SQ4" '{session_id:$s, tool_name:"Agent", tool_input:{subagent_type:"gsd-executor", prompt:"Execute .planning/quick/261002-abc/PLAN.md"}}')" "$projQ4"
expect_rc "Q5: quick PLAN 실행은 통과 -> exit 0" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# D-04, 한 메시지 안 병렬 디스패치
projE3="$(new_project)"
E3="sid-d04-e3-$$"
executor_ready_session "$projE3" "$E3"

f1="$TMPDIR/rc1"
f2="$TMPDIR/rc2"
(
  printf '%s' "$(payload_agent "$E3" gsd-executor)" | CLAUDE_PROJECT_DIR="$projE3" bash "$HOOKS/plant8-skill-gate.sh" agent >/dev/null 2>&1
  echo $? > "$f1"
) &
pid1=$!
(
  printf '%s' "$(payload_agent "$E3" gsd-executor)" | CLAUDE_PROJECT_DIR="$projE3" bash "$HOOKS/plant8-skill-gate.sh" agent >/dev/null 2>&1
  echo $? > "$f2"
) &
pid2=$!
wait "$pid1" "$pid2"
rc1="$(cat "$f1")"
rc2="$(cat "$f2")"
if [ "$rc1" = "0" ] && [ "$rc2" = "0" ]; then
  PASS=$((PASS + 1))
else
  FAIL=$((FAIL + 1))
  echo "FAIL: parallel dispatch expected both 0 (D-04 폐기), got rc1=$rc1 rc2=$rc2"
fi

# ---------------------------------------------------------------------------
# 웨이브: 같은 웨이브도, 다음 웨이브도 같은 세션에서 띄울 수 있다(사용자 결정 2026-10-01 — 세션 종료는 문맥·독립 검토로)
wave_project() {  # 04-test 페이즈: wave 1 = 04-01·04-02, wave 2 = 04-03
  local proj
  proj="$(new_project)"
  printf -- '---\nwave: 1\n---\n' > "$proj/.planning/phases/04-test/04-01-PLAN.md"
  printf -- '---\nwave: 1\n---\n' > "$proj/.planning/phases/04-test/04-02-PLAN.md"
  printf -- '---\nwave: 2\n---\n' > "$proj/.planning/phases/04-test/04-03-PLAN.md"
  printf '%s' "$proj"
}
projW="$(wave_project)"
W="sid-d04-wave-$$"
executor_ready_session "$projW" "$W"
hook plant8-skill-gate.sh agent "$(payload_agent "$W" gsd-executor)" "$projW"
expect_rc "D-04 wave: 첫 디스패치(웨이브 1) -> exit 0" 0 "$HOOK_RC"
hook plant8-skill-gate.sh agent "$(payload_agent "$W" gsd-executor)" "$projW"
expect_rc "D-04 wave: 같은 웨이브 두 번째 디스패치(병렬 플랜) -> exit 0" 0 "$HOOK_RC"
echo summary > "$projW/.planning/phases/04-test/04-01-SUMMARY.md"
hook plant8-skill-gate.sh agent "$(payload_agent "$W" gsd-executor)" "$projW"
expect_rc "D-04 wave: 웨이브 1 미완(04-02 남음) -> exit 0" 0 "$HOOK_RC"
echo summary > "$projW/.planning/phases/04-test/04-02-SUMMARY.md"
hook plant8-skill-gate.sh agent "$(payload_agent "$W" gsd-executor)" "$projW"
expect_rc "wave: 웨이브 1 완료 뒤 디스패치(웨이브 2)도 같은 세션 -> exit 0" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# 소수점 페이즈(04.1 …)는 Phase 4 로그와 섞이지 않는다
# payload: Skill 도구 호출(args 포함)
payload_skill_args() {
  jq -nc --arg s "$1" --arg sk "$2" --arg ar "$3" \
    '{session_id:$s, tool_name:"Skill", tool_input:{skill:$sk, args:$ar}}'
}
gate_lines() { cat "$1/.claude/gates/phase-$2.log" 2>/dev/null | awk '{print $1}' | tr '\n' ' '; }

# STATE current_phase가 소수점이면 그 페이즈 로그에 쓴다
projP1="$(new_project)"
P1="sid-dec-state-$$"
printf 'current_phase: 04.1\n' > "$projP1/.planning/STATE.md"
record_skill "$projP1" "$P1" review
expect_contains "STATE 04.1: review가 phase-04.1.log에" "$(gate_lines "$projP1" 04.1)" "review"
expect_not_contains "STATE 04.1: phase-04.log에는 없음" "$(gate_lines "$projP1" 04)" "review"

# STATE는 4(Phase 4 외부 세션)인데 이 세션은 GSD 스킬 인자로 04.3을 다룬다
projP2="$(new_project)"
P2="sid-dec-args-$$"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P2" gsd-execute-phase 04.3)" "$projP2"
record_skill "$projP2" "$P2" cso
expect_contains "args 04.3: cso가 phase-04.3.log에" "$(gate_lines "$projP2" 04.3)" "cso"
expect_not_contains "args 04.3: phase-04.log에는 없음" "$(gate_lines "$projP2" 04)" "cso"

# 사용자가 친 슬래시 명령의 페이즈 인자도 같다
projP3="$(new_project)"
P3="sid-dec-prompt-$$"
hook plant8-skill-gate.sh record-prompt "$(jq -nc --arg s "$P3" '{session_id:$s, prompt:"/gsd-plan-phase 04.2 --skip-research"}')" "$projP3"
record_skill "$projP3" "$P3" plan-ceo-review
expect_contains "prompt 04.2: plan-ceo-review가 phase-04.2.log에" "$(gate_lines "$projP3" 04.2)" "plan-ceo-review"

# Phase 4의 게이트 기록은 04.1 게이트를 통과시키지 않는다
projP4="$(new_project)"
P4="sid-dec-gate-$$"
mkdir -p "$projP4/.planning/phases/04.1-test"
write_gate_line "$projP4" plan-ceo-review "old-phase4"
write_gate_line "$projP4" plan-eng-review "old-phase4"
write_gate_line "$projP4" review "old-phase4"
write_gate_line "$projP4" qa "old-phase4"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P4" gsd-execute-phase 04.1)" "$projP4"
hook plant8-skill-gate.sh agent "$(payload_agent "$P4" gsd-executor)" "$projP4"
expect_rc "04.1 executor: Phase 4 게이트 기록으로 통과 안 함 -> exit 2" 2 "$HOOK_RC"
expect_contains "04.1 executor: 메시지에 Phase 04.1" "$HOOK_STDERR" "Phase 04.1"
hook plant8-skill-gate.sh merge "$(jq -nc --arg s "$P4" '{session_id:$s}')" "$projP4"
expect_rc "04.1 merge: Phase 4 review·qa로 통과 안 함 -> exit 2" 2 "$HOOK_RC"
record_skill "$projP4" "$P4" plan-ceo-review
record_skill "$projP4" "$P4" plan-eng-review
hook plant8-skill-gate.sh agent "$(payload_agent "$P4" gsd-executor)" "$projP4"
expect_rc "04.1 executor: 04.1 게이트 기록 뒤 -> exit 0" 0 "$HOOK_RC"

# 04.1의 UI 판정은 04.1 폴더만 본다(Phase 4 UI-SPEC은 무관)
projP5="$(new_project)"
P5="sid-dec-ui-$$"
mkdir -p "$projP5/.planning/phases/04.1-test"
: > "$projP5/.planning/phases/04-test/04-UI-SPEC.md"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P5" gsd-execute-phase 04.1)" "$projP5"
record_skill "$projP5" "$P5" plan-ceo-review
record_skill "$projP5" "$P5" plan-eng-review
hook plant8-skill-gate.sh agent "$(payload_agent "$P5" gsd-executor)" "$projP5"
expect_rc "04.1 executor: UI-SPEC 없는 04.1은 디자인 리뷰 불요 -> exit 0" 0 "$HOOK_RC"
: > "$projP5/.planning/phases/04.1-test/04.1-UI-SPEC.md"
P5b="sid-dec-ui-b-$$"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P5b" gsd-execute-phase 04.1)" "$projP5"
hook plant8-skill-gate.sh agent "$(payload_agent "$P5b" gsd-executor)" "$projP5"
expect_rc "04.1 executor: 04.1 UI-SPEC 있으면 디자인 리뷰 필요 -> exit 2" 2 "$HOOK_RC"
expect_contains "04.1 executor: plan-design-review 요구" "$HOOK_STDERR" "/plan-design-review"

# 소수점 페이즈는 /plan-ceo-review 없이 실행 가능(사용자 결정 2026-09-24 22:04 KST), 엔지 리뷰는 그대로 필요
projP14="$(new_project)"
P14="sid-dec-noceo-$$"
mkdir -p "$projP14/.planning/phases/04.2-test"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P14" gsd-execute-phase 04.2)" "$projP14"
hook plant8-skill-gate.sh agent "$(payload_agent "$P14" gsd-executor)" "$projP14"
expect_rc "04.2 executor: 엔지 리뷰 없음 -> exit 2" 2 "$HOOK_RC"
expect_contains "04.2 executor: plan-eng-review 요구" "$HOOK_STDERR" "/plan-eng-review"
expect_not_contains "04.2 executor: plan-ceo-review는 요구 안 함" "$HOOK_STDERR" "/plan-ceo-review"
record_skill "$projP14" "$P14" plan-eng-review
hook plant8-skill-gate.sh agent "$(payload_agent "$P14" gsd-executor)" "$projP14"
expect_rc "04.2 executor: CEO 리뷰 없이 엔지 리뷰만으로 -> exit 0" 0 "$HOOK_RC"

# 정수 페이즈는 여전히 /plan-ceo-review 필요
projP15="$(new_project)"
P15="sid-int-noceo-$$"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P15" gsd-execute-phase 4)" "$projP15"
record_skill "$projP15" "$P15" plan-eng-review
hook plant8-skill-gate.sh agent "$(payload_agent "$P15" gsd-executor)" "$projP15"
expect_rc "04 executor: CEO 리뷰 없음 -> exit 2" 2 "$HOOK_RC"
expect_contains "04 executor: plan-ceo-review 요구" "$HOOK_STDERR" "/plan-ceo-review"

# 소수 부분이 없거나 0인 페이즈(4. · 4.0)는 소수점 페이즈가 아니다 — CEO 리뷰 필요
for bad in "4." "4.0"; do
  projP16="$(new_project)"
  P16="sid-bad-dec-$$-$bad"
  printf 'current_phase: %s\n' "$bad" > "$projP16/.planning/STATE.md"
  hook plant8-skill-gate.sh record-skill "$(payload_skill "$P16" gsd-execute-phase)" "$projP16"
  record_skill "$projP16" "$P16" plan-eng-review
  hook plant8-skill-gate.sh agent "$(payload_agent "$P16" gsd-executor)" "$projP16"
  expect_rc "STATE $bad executor: CEO 리뷰 없음 -> exit 2" 2 "$HOOK_RC"
  expect_contains "STATE $bad executor: plan-ceo-review 요구" "$HOOK_STDERR" "/plan-ceo-review"
done

# Phase 4 동작은 그대로: 인자 4 → phase-04.log (STATE가 달라도 인자가 이긴다), 인자 없음 → STATE
projP6="$(new_project)"
P6="sid-dec-p4-$$"
printf 'current_phase: 5\n' > "$projP6/.planning/STATE.md"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P6" gsd-execute-phase 4)" "$projP6"
record_skill "$projP6" "$P6" review
record_skill "$projP6" "sid-dec-p4-noarg-$$" qa
expect_contains "Phase 4: 인자 4의 review가 phase-04.log에" "$(gate_lines "$projP6" 04)" "review"
expect_contains "Phase 4: 인자 없는 세션 qa는 STATE(05)로" "$(gate_lines "$projP6" 05)" "qa"

# 채우지 않은 소수점 인자 4.1 → 04.1, 0으로 채운 08 · 09.1 STATE(8진수 아님)
projP8="$(new_project)"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "sid-dec-41-$$" gsd-verify-work 4.1)" "$projP8"
record_skill "$projP8" "sid-dec-41-$$" qa
expect_contains "인자 4.1: qa가 phase-04.1.log에" "$(gate_lines "$projP8" 04.1)" "qa"
printf 'current_phase: 08\n' > "$projP8/.planning/STATE.md"
record_skill "$projP8" "sid-dec-08-$$" review
expect_contains "STATE 08: review가 phase-08.log에" "$(gate_lines "$projP8" 08)" "review"
printf 'current_phase: "09.1"\n' > "$projP8/.planning/STATE.md"
record_skill "$projP8" "sid-dec-091-$$" review
expect_contains "STATE 09.1: review가 phase-09.1.log에" "$(gate_lines "$projP8" 09.1)" "review"

# 같은 세션에서 다른 페이즈 스킬을 부르면 그 페이즈로 바뀐다
projP9="$(new_project)"
P9="sid-dec-switch-$$"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P9" gsd-execute-phase 04.1)" "$projP9"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P9" gsd-plan-phase 05)" "$projP9"
record_skill "$projP9" "$P9" review
expect_contains "전환: review가 phase-05.log에" "$(gate_lines "$projP9" 05)" "review"
expect_not_contains "전환: phase-04.1.log에는 없음" "$(gate_lines "$projP9" 04.1)" "review"

# 04.1 페이즈 완료도 Phase 4 기록으로 통과하지 않는다
projP10="$(new_project)"
P10="sid-dec-complete-$$"
for g in gsd-verify-work review qa; do write_gate_line "$projP10" "$g" "old-phase4"; done
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P10" gsd-verify-work 04.1)" "$projP10"
hook plant8-skill-gate.sh bash "$(payload_bash "$P10" 'node .claude/gsd-core/bin/gsd-tools.cjs phase complete 04.1' "$projP10")" "$projP10"
expect_rc "04.1 phase complete: Phase 4 기록으로 통과 안 함 -> exit 2" 2 "$HOOK_RC"
expect_contains "04.1 phase complete: 메시지에 Phase 04.1" "$HOOK_STDERR" "Phase 04.1"
# 화면 없는 페이즈 완료는 verify-work·review면 된다(/qa는 화면 페이즈만 — 사용자 결정 2026-10-01)
projPc="$(new_project)"
Pc="sid-complete-noui-$$"
write_gate_line "$projPc" gsd-verify-work "$Pc"; write_gate_line "$projPc" review "$Pc"
hook plant8-skill-gate.sh bash "$(payload_bash "$Pc" 'node .claude/gsd-core/bin/gsd-tools.cjs phase complete 4' "$projPc")" "$projPc"
expect_rc "phase complete(화면 없음): verify-work·review -> exit 0" 0 "$HOOK_RC"
echo spec > "$projPc/.planning/phases/04-test/04-UI-SPEC.md"
hook plant8-skill-gate.sh bash "$(payload_bash "$Pc" 'node .claude/gsd-core/bin/gsd-tools.cjs phase complete 4' "$projPc")" "$projPc"
expect_rc "phase complete(화면 페이즈): qa·design-review 없음 -> exit 2" 2 "$HOOK_RC"
expect_contains "phase complete(화면 페이즈): 메시지에 /qa" "$HOOK_STDERR" "/qa"
write_gate_line "$projPc" qa "$Pc"; write_gate_line "$projPc" design-review "$Pc"
hook plant8-skill-gate.sh bash "$(payload_bash "$Pc" 'node .claude/gsd-core/bin/gsd-tools.cjs phase complete 4' "$projPc")" "$projPc"
expect_rc "phase complete(화면 페이즈): qa·design-review 있음 -> exit 0" 0 "$HOOK_RC"

# 슬래시로 시작하지 않는 글은 페이즈를 바꾸지 않는다
projP11="$(new_project)"
P11="sid-dec-plain-$$"
hook plant8-skill-gate.sh record-prompt "$(jq -nc --arg s "$P11" '{session_id:$s, prompt:"gsd-execute-phase 9 은 왜 느려?"}')" "$projP11"
record_skill "$projP11" "$P11" review
expect_contains "슬래시 없는 글: review는 STATE(04)에" "$(gate_lines "$projP11" 04)" "review"

# 여러 줄 인자는 첫 페이즈만 쓴다(로그 파일 이름에 줄바꿈 금지)
projP12="$(new_project)"
P12="sid-dec-multiline-$$"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P12" gsd-execute-phase "$(printf '04.1\ngsd-execute-phase 7')")" "$projP12"
record_skill "$projP12" "$P12" review
expect_contains "여러 줄 인자: review가 phase-04.1.log에" "$(gate_lines "$projP12" 04.1)" "review"
expect_rc "여러 줄 인자: gates 폴더에 다른 로그 없음" 0 "$(find "$projP12/.claude/gates" -type f ! -name 'phase-04.1.log' | wc -l | tr -d ' ')"

# 빈 세션 페이즈 파일은 무시하고 STATE를 쓴다
projP13="$(new_project)"
P13="sid-dec-empty-$$"
mkdir -p "$TMPDIR/plant8-skill-gate"
: > "$TMPDIR/plant8-skill-gate/${P13}.phase"
record_skill "$projP13" "$P13" review
expect_contains "빈 페이즈 파일: review는 STATE(04)에" "$(gate_lines "$projP13" 04)" "review"

# 페이즈를 받지 않는 GSD 스킬의 숫자 인자는 페이즈로 보지 않는다
projP7="$(new_project)"
P7="sid-dec-quick-$$"
hook plant8-skill-gate.sh record-skill "$(payload_skill_args "$P7" gsd-quick "3 buttons fix")" "$projP7"
record_skill "$projP7" "$P7" review
expect_contains "gsd-quick 3: review는 STATE 페이즈(04)에" "$(gate_lines "$projP7" 04)" "review"

# ---------------------------------------------------------------------------
# merge(사용자 결정 2026-10-01): 문서만 바꾼 PR은 게이트 없음, 코드는 /review, 화면은 /qa·/design-review 더,
# 돈·결재 경로는 /cso 더. 파일 목록을 못 읽으면 막는다
GH_STUB_DIR="$TMPDIR/gh-stub"
mkdir -p "$GH_STUB_DIR"
cat > "$GH_STUB_DIR/gh" <<'STUB'
#!/usr/bin/env bash
case " $* " in                                                           # CI 점검(2026-10-02): GH_STUB_RC보다 먼저 — 기본은 초록
  *head.sha*) printf '%s\n' "${GH_STUB_HEADSHA-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa}"; exit 0 ;;
  */check-runs*) case "${GH_STUB_CHECKS:-green}" in
                   green) printf 'quality\tcompleted\tsuccess\ne2e\tcompleted\tskipped\nlint\tcompleted\tneutral\n' ;;
                   failure) printf 'quality\tcompleted\tsuccess\ne2e\tcompleted\tfailure\n' ;;
                   pending) printf 'quality\tcompleted\tsuccess\nintegration\tin_progress\t\n' ;;
                   none) ;;
                   error) exit 1 ;;
                 esac; exit 0 ;;
esac
[ "${GH_STUB_RC:-0}" = "0" ] || exit "$GH_STUB_RC"
case " $* " in
  *patch*) cat "$GH_STUB_PATCH" ;;                                       # 게이트 로그 패치(.patch) — files보다 먼저
  */contents/*) [ -z "${GH_STUB_LOG:-}" ] || printf '%s\n' "$*" >> "$GH_STUB_LOG"
                case "${GH_STUB_CONTENTS:-ok}" in                        # 대상 브랜치의 게이트 로그(raw)
                  404) echo '{"message":"Not Found","status":"404"}'; echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;   # 실제 gh 2.89와 같게
                  404stderr) echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;                                              # 본문 없이 stderr만 내는 gh
                  fail) echo '{"message":"Server Error","status":"502"}'; exit 1 ;;
                  *) cat "$GH_STUB_BASE" ;;
                esac ;;
  *base.ref*) printf '%s\n' "${GH_STUB_BASEREF-main}" ;;                # PR 대상 브랜치
  */files\ *) cat "$GH_STUB_FILES" ;;                                  # 파일 목록(이름 바꾸기는 "새<TAB>옛")
  *) printf '%s\n' "${GH_STUB_COUNT:-$(grep -c . "$GH_STUB_FILES")}" ;;  # changed_files
esac
STUB
chmod +x "$GH_STUB_DIR/gh"
payload_merge() {  # $1=session $2=expectedHeadSha(선택)
  local session="$1" sha="${2:-}"
  if [ -n "$sha" ]; then
    jq -nc --arg s "$session" --arg sha "$sha" --arg o "${PM_OWNER:-o}" --arg r "${PM_REPO:-r}" \
      '{session_id:$s, tool_name:"mcp__github__merge_pull_request", tool_input:{owner:$o, repo:$r, pullNumber:7, expectedHeadSha:$sha}}' \
      | jq -c --arg c "${PM_CWD:-}" 'if $c != "" then .cwd = $c else . end'
  else
    jq -nc --arg s "$session" --arg o "${PM_OWNER:-o}" --arg r "${PM_REPO:-r}" \
      '{session_id:$s, tool_name:"mcp__github__merge_pull_request", tool_input:{owner:$o, repo:$r, pullNumber:7}}'
  fi
}
merge_hook() {  # $1=session $2=project $3=files(줄바꿈) $4=gh rc $5=changed_files(기본: 목록 줄 수) $6=expectedHeadSha $7=게이트 로그 패치(기본: 빈) $8=대상 브랜치 게이트 로그(기본: 빈)
  printf '%s\n' "$3" > "$TMPDIR/gh-files"  # 큰 목록은 환경 변수 한도를 넘으므로 파일로
  printf '%s\n' "${7:-}" > "$TMPDIR/gh-patch"
  printf '%s\n' "${8:-}" > "$TMPDIR/gh-base"
  local errfile
  errfile="$(mktemp "$TMPDIR/stderr.XXXXXX")"
  HOOK_STDOUT="$(payload_merge "$1" "${6:-}" | PATH="$GH_STUB_DIR:$PATH" GH_STUB_FILES="$TMPDIR/gh-files" GH_STUB_PATCH="$TMPDIR/gh-patch" GH_STUB_BASE="$TMPDIR/gh-base" GH_STUB_RC="${4:-0}" GH_STUB_CHECKS="${GH_STUB_CHECKS:-green}" GH_STUB_COUNT="${5:-}" \
    CLAUDE_PROJECT_DIR="$2" bash "$HOOKS/plant8-skill-gate.sh" merge 2>"$errfile")"
  HOOK_RC=$?
  HOOK_STDERR="$(cat "$errfile")"
  rm -f "$errfile"
}
projM="$(new_project)"
M="sid-merge-$$"
DOC_FILES=$'.planning/phases/04-test/04-01-PLAN.md\ndocs/ARCHITECTURE.md\n.claude/gates/phase-04.log\nREADME.md'
merge_hook "$M" "$projM" "$DOC_FILES" 0 "" "" $'@@ -0,0 +1 @@\n+review 2026-10-01T00:00Z session=m'
expect_rc "merge: 문서만 바뀐 PR + 게이트 없음 -> 통과" 0 "$HOOK_RC"
merge_hook "$M" "$projM" $'docs/x.md\n.planning/STATE.md'
expect_rc "merge: 문서만 바뀐 PR, 게이트 기록 전혀 없음 -> 통과" 0 "$HOOK_RC"
merge_hook "$M" "$projM" $'docs/x.md\napp/page.tsx'
expect_rc "merge: 코드 파일 섞인 PR + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
merge_hook "$M" "$projM" $'docs/x.md\n.claude/hooks/plant8-skill-gate.sh'
expect_rc "merge: 훅 .sh 섞인 PR + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
merge_hook "$M" "$projM" "$DOC_FILES" 1
expect_rc "merge: 파일 목록 못 읽음 + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
merge_hook "$M" "$projM" ""
expect_rc "merge: 빈 파일 목록 + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
BIG_MIX="$(printf 'app/page.tsx\n'; for i in $(seq 1 20000); do printf 'docs/d%s.md\n' "$i"; done)"
merge_hook "$M" "$projM" "$BIG_MIX"
expect_rc "merge: 코드 1개 + 문서 2만 줄(SIGPIPE) + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
merge_hook "$M" "$projM" $'docs/x.md\nCLAUDE.md'
expect_rc "merge: CLAUDE.md 섞인 PR + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
merge_hook "$M" "$projM" $'docs/x.md\n.claude/skills/x/SKILL.md'
expect_rc "merge: .claude/ 아래 .md 섞인 PR + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
merge_hook "$M" "$projM" "$DOC_FILES" 0 9
expect_rc "merge: 받은 목록 수 != changed_files + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
merge_hook "$M" "$projM" $'docs/x.md\ndocs/moved.md\tapp/moved.ts'
expect_rc "merge: 코드를 문서로 이름 바꾼 PR + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
merge_hook "$M" "$projM" 'docs/design/tokens.css'
expect_rc "merge: docs/ 아래 .md 아닌 파일(tokens.css) + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
projM2="$(new_project)"
M2="sid-merge2-$$"
merge_hook "$M2" "$projM2" $'domain/x.ts'
expect_rc "merge: 코드 PR + 게이트 없음 -> exit 2" 2 "$HOOK_RC"
expect_contains "merge: 코드 PR 메시지에 /review" "$HOOK_STDERR" "/review"
write_gate_line "$projM2" review "$M2"
merge_hook "$M2" "$projM2" $'domain/x.ts'
expect_rc "merge: 코드 PR(화면 아님) + review만 -> 통과(/qa는 화면만)" 0 "$HOOK_RC"
merge_hook "$M2" "$projM2" $'app/page.tsx'
expect_rc "merge: 화면 코드 PR + review만 -> exit 2" 2 "$HOOK_RC"
expect_contains "merge: 화면 코드 PR(qa 없음) 메시지에 /qa" "$HOOK_STDERR" "/qa"
write_gate_line "$projM2" qa "$M2"
merge_hook "$M2" "$projM2" $'app/page.tsx'
expect_rc "merge: 화면 코드 PR + review·qa, design-review 없음 -> exit 2" 2 "$HOOK_RC"
expect_contains "merge: 화면 코드 PR 메시지에 /design-review" "$HOOK_STDERR" "design-review"
write_gate_line "$projM2" design-review "$M2"
merge_hook "$M2" "$projM2" $'app/page.tsx'
expect_rc "merge: 화면 코드 PR + review·qa·design-review -> 통과" 0 "$HOOK_RC"
# 돈·결재 경로는 /cso(독립 보안 검토)가 더 있어야 한다
for money in 'domain/money/x.ts' 'domain/corp-cards/x.ts' 'domain/reserves/x.ts' 'domain/revenue/x.ts' 'domain/approvals/x.ts'; do
  merge_hook "$M2" "$projM2" "$money"
  expect_rc "merge: 돈·결재 경로 $money + review(cso 없음) -> exit 2" 2 "$HOOK_RC"
  expect_contains "merge: 돈·결재 경로 $money 메시지에 /cso" "$HOOK_STDERR" "/cso"
done
write_gate_line "$projM2" cso "$M2"
merge_hook "$M2" "$projM2" 'domain/money/x.ts'
expect_rc "merge: 돈 경로 + review·cso -> 통과" 0 "$HOOK_RC"
projM3="$(new_project)"
M3="sid-merge3-$$"
write_gate_line "$projM3" review "$M3"
merge_hook "$M3" "$projM3" $'docs/x.md
domain/moneyish/x.ts'
expect_rc "merge: 이름만 비슷한 경로(domain/moneyish)는 돈 경로 아님 + review -> 통과" 0 "$HOOK_RC"
# 독립 검토 지적(2026-10-01): 화면 판정에 전역 토큰·ui/ 전부, 돈 판정에 저장소 계층, .planning/은 .md만 문서
for f in 'docs/design/tokens.css' 'ui/input/use-comma-input.ts'; do
  merge_hook "$M3" "$projM3" "$f"
  expect_rc "merge: 화면 영향 $f + review만 -> exit 2" 2 "$HOOK_RC"
  expect_contains "merge: 화면 영향 $f 메시지에 /qa" "$HOOK_STDERR" "/qa"
done
for f in 'repositories/corp-cards.ts' 'repositories/approvals.ts' 'repositories/reserve-entries.ts' 'repositories/revenue-entries.ts'; do
  merge_hook "$M3" "$projM3" "$f"
  expect_rc "merge: 돈·결재 저장소 $f + review(cso 없음) -> exit 2" 2 "$HOOK_RC"
  expect_contains "merge: 돈·결재 저장소 $f 메시지에 /cso" "$HOOK_STDERR" "/cso"
done
projM4="$(new_project)"
M4="sid-merge4-$$"
merge_hook "$M4" "$projM4" $'.planning/config.json'
expect_rc "merge: .planning/ 아래 .md 아닌 파일 + 게이트 없음 -> exit 2(/review 필요)" 2 "$HOOK_RC"
merge_hook "$M4" "$projM4" $'.planning/phases/04-test/04-01-PLAN.md\n.planning/STATE.md'
expect_rc "merge: .planning/ 아래 .md만 + 게이트 없음 -> 통과" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# merge: 최신 커밋 CI 점검(2026-10-02, CLAUDE.md §4) — 체크런이 전부 completed + success·skipped·neutral일 때만, 모르면 막는다
projCI="$(new_project)"
SCI="sid-merge-ci-$$"
merge_hook "$SCI" "$projCI" "$DOC_FILES"
expect_rc "merge CI: 체크런 전부 초록(문서 PR) -> 통과" 0 "$HOOK_RC"
GH_STUB_CHECKS=failure merge_hook "$SCI" "$projCI" "$DOC_FILES"
expect_rc "merge CI: 실패한 체크런 -> exit 2" 2 "$HOOK_RC"
expect_contains "merge CI: 실패 메시지에 체크 이름" "$HOOK_STDERR" "e2e"
GH_STUB_CHECKS=pending merge_hook "$SCI" "$projCI" "$DOC_FILES"
expect_rc "merge CI: 진행 중인 체크런 -> exit 2" 2 "$HOOK_RC"
expect_contains "merge CI: 진행 중 메시지에 체크 이름" "$HOOK_STDERR" "integration"
GH_STUB_CHECKS=none merge_hook "$SCI" "$projCI" "$DOC_FILES"
expect_rc "merge CI: 문서 PR은 체크런 0개 -> 통과(ci.yml paths 제외)" 0 "$HOOK_RC"
GH_STUB_CHECKS=error merge_hook "$SCI" "$projCI" "$DOC_FILES"
expect_rc "merge CI: check-runs 조회 실패 -> exit 2" 2 "$HOOK_RC"
GH_STUB_HEADSHA= merge_hook "$SCI" "$projCI" "$DOC_FILES"
expect_rc "merge CI: PR 헤드 SHA를 모름 -> exit 2" 2 "$HOOK_RC"
write_gate_line "$projCI" review "setup"
GH_STUB_CHECKS=failure merge_hook "$SCI" "$projCI" $'domain/x.ts'
expect_rc "merge CI: 코드 PR + review 있어도 CI 실패 -> exit 2" 2 "$HOOK_RC"
GH_STUB_CHECKS=none merge_hook "$SCI" "$projCI" $'domain/x.ts'
expect_rc "merge CI: 코드 PR은 체크런 0개 -> exit 2" 2 "$HOOK_RC"

# merge: 파일 목록을 못 읽으면 review·qa가 다 있어도 막는다 — 위험 경로 판정이 불가능하다(2026-09-27 #96)
projMq="$(new_project)"
MQ="sid-merge-unknown-$$"
write_gate_line "$projMq" review "$MQ"
write_gate_line "$projMq" qa "$MQ"
merge_hook "$MQ" "$projMq" "" 1
expect_rc "merge: 파일 목록 못 읽음(gh 실패·origin 없음) + review·qa -> exit 2" 2 "$HOOK_RC"
expect_contains "merge: 판정 불가 메시지에 fetch 안내" "$HOOK_STDERR" "git fetch origin pull/7/head pull/7/merge"

# merge: 위험 경로(마이그레이션·스키마·인증·권한·암호화·배포·.claude·CLAUDE.md)는 세션이 머지하지 않는다
projRk="$(new_project)"
RK="sid-merge-risk-$$"
write_gate_line "$projRk" review "$RK"
write_gate_line "$projRk" qa "$RK"
write_gate_line "$projRk" design-review "$RK"
for risky in 'db/migrations/0020_x.sql' 'db/schema/projects.ts' 'domain/auth/hooks.ts' 'domain/permissions/can.ts' 'lib/crypto.ts' 'scripts/deploy.sh' '.github/workflows/ci.yml' 'infra/names.sh' '.claude/hooks/plant8-skill-gate.sh' '.claude/rules/db.md' 'CLAUDE.md'; do
  merge_hook "$RK" "$projRk" "$(printf 'domain/x.ts\n%s' "$risky")"
  expect_rc "merge: 위험 경로 $risky -> exit 2" 2 "$HOOK_RC"
  expect_contains "merge: 위험 경로 $risky 메시지에 사용자" "$HOOK_STDERR" "사용자"
done
merge_hook "$RK" "$projRk" $'domain/x.ts\n.claude/gates/phase-04.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+review 2026-10-01T00:00Z session=rk\n+qa 2026-10-01T00:01Z session=rk'
expect_rc "merge: .claude/gates 로그는 위험 경로가 아님 -> 통과" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# merge: gh가 없거나 실패하면 origin ls-remote의 PR 헤드 커밋을 로컬 git diff로 판정
pr_project() {  # $1=owner $2=repo → 새 프로젝트 경로만 stdout
  local owner="$1" repo="$2" proj remote
  proj="$(new_project)"
  write_gate_line "$proj" review "setup"
  remote="$(mktemp -d "$TMPDIR/remote.XXXXXX")/$owner/$repo.git"
  mkdir -p "$(dirname "$remote")"
  git init -q --bare "$remote" >/dev/null
  git -C "$proj" remote add origin "$remote" >/dev/null
  stage_file "$proj" app/moved.ts "code" >/dev/null
  git -C "$proj" commit -q -m "add app/moved.ts" >/dev/null
  git -C "$proj" branch -M main >/dev/null
  git -C "$proj" push -q origin main >/dev/null
  git -C "$proj" checkout -q -b feature >/dev/null
  printf '%s' "$proj"
}
pr_commit() {  # $1=proj $2=rel
  stage_file "$1" "$2" >/dev/null
  git -C "$1" commit -q -m "add $2" >/dev/null
}
pr_push() {  # $1=proj $2=base(기본 origin/main) → HEAD를 refs/pull/7/head로, GitHub처럼 base+HEAD 병합 커밋을 refs/pull/7/merge로
  local base="${2:-origin/main}" tree merge
  git -C "$1" push -q -f origin HEAD:refs/pull/7/head >/dev/null
  tree="$(git -C "$1" merge-tree --write-tree "$base" HEAD)"
  merge="$(git -C "$1" commit-tree "$tree" -p "$base" -p HEAD -m "Merge into $base")"
  git -C "$1" push -q -f origin "$merge:refs/pull/7/merge" >/dev/null
}
pr_clone() {  # $1=proj → 그 프로젝트의 origin을 새 클론으로, 경로만 stdout
  local proj="$1" remote clone
  remote="$(git -C "$proj" config --get remote.origin.url)"
  clone="$(mktemp -d "$TMPDIR/clone.XXXXXX")"
  git clone -q -b main "$remote" "$clone" >/dev/null
  git -C "$clone" config user.name "test" >/dev/null
  git -C "$clone" config user.email "test@example.com" >/dev/null
  printf '%s' "$clone"
}

# N1·N11·N8·N7·N9는 같은 프로젝트(o/r)에서 이 순서로(N9가 로컬 HEAD를 옮기므로 마지막)
projPR="$(pr_project o r)"
SPR="sid-fallback-$$"
pr_commit "$projPR" docs/x.md
pr_commit "$projPR" .planning/quick/x.md
pr_push "$projPR"
HEAD_DOCS="$(git -C "$projPR" rev-parse HEAD)"
MAIN_SHA="$(git -C "$projPR" rev-parse origin/main)"

merge_hook "$SPR" "$projPR" "" 127 "" "$HEAD_DOCS"
expect_rc "merge(gh 없음): 문서만 바뀐 PR + review만 -> 통과" 0 "$HOOK_RC"

merge_hook "$SPR" "$projPR" "app/page.tsx" 0
expect_rc "merge(gh 동작): gh가 코드 PR이라 하면 로컬 판정과 무관하게 -> exit 2" 2 "$HOOK_RC"

merge_hook "$SPR" "$projPR" "" 1 "" "$HEAD_DOCS"
expect_rc "merge(gh 실패): expectedHeadSha가 PR 헤드와 같음 -> 통과" 0 "$HOOK_RC"

merge_hook "$SPR" "$projPR" "" 127 "" "$MAIN_SHA"
expect_rc "merge(gh 없음): expectedHeadSha가 PR 헤드와 다름 -> exit 2" 2 "$HOOK_RC"

pr_commit "$projPR" app/extra.ts
merge_hook "$SPR" "$projPR" "" 127 "" "$HEAD_DOCS"
expect_rc "merge(gh 없음): 로컬 HEAD에 푸시 안 한 코드 커밋이 있어도 PR 헤드가 문서만 -> 통과" 0 "$HOOK_RC"

# N2: 코드 파일 섞인 PR
proj2="$(pr_project o r)"
S2="sid-n2-$$"
pr_commit "$proj2" docs/x.md
pr_commit "$proj2" app/page.tsx
pr_push "$proj2"
merge_hook "$S2" "$proj2" "" 127 "" "$(git -C "$proj2" rev-parse HEAD)"
expect_rc "merge(gh 없음): 코드 파일 섞인 PR + review만 -> exit 2" 2 "$HOOK_RC"

# N3: 코드를 문서로 이름 바꾼 PR(옛 경로 포함 검사)
proj3="$(pr_project o r)"
S3="sid-n3-$$"
git -C "$proj3" mv app/moved.ts docs/moved.md
git -C "$proj3" commit -q -m "rename to docs" >/dev/null
pr_push "$proj3"
rm -f "$proj3/.claude/gates/phase-04.log"   # 게이트 없음 — 문서만이면 통과, 코드(옛 경로)면 /review가 없어 막혀야 한다
merge_hook "$S3" "$proj3" "" 127 "" "$(git -C "$proj3" rev-parse HEAD)"
expect_rc "merge(gh 없음): 코드를 문서로 이름 바꾼 PR + 게이트 없음 -> exit 2" 2 "$HOOK_RC"

# N4: PR 헤드 커밋이 로컬에 없음(다른 클론에서 만든 커밋을 refs/pull/7/head로 푸시)
proj4="$(pr_project o r)"
S4="sid-n4-$$"
clone4="$(pr_clone "$proj4")"
stage_file "$clone4" docs/y.md >/dev/null
git -C "$clone4" commit -q -m "docs only" >/dev/null
git -C "$clone4" push -q -f origin HEAD:refs/pull/7/head >/dev/null
merge_hook "$S4" "$proj4" "" 127 "" "$(git -C "$clone4" rev-parse HEAD)"
expect_rc "merge(gh 없음): PR 헤드 커밋이 로컬에 없음 -> exit 2" 2 "$HOOK_RC"

# N5: origin에 refs/pull/7/head 없음(브랜치로만 푸시)
proj5="$(pr_project o r)"
S5="sid-n5-$$"
pr_commit "$proj5" docs/z.md
git -C "$proj5" push -q origin feature >/dev/null
merge_hook "$S5" "$proj5" "" 127 "" "$(git -C "$proj5" rev-parse HEAD)"
expect_rc "merge(gh 없음): origin에 refs/pull/7/head 없음 -> exit 2" 2 "$HOOK_RC"

# N6: origin이 payload owner/repo(o/r)와 다름
proj6="$(pr_project x y)"
S6="sid-n6-$$"
pr_commit "$proj6" docs/w.md
pr_push "$proj6"
merge_hook "$S6" "$proj6" "" 127 "" "$(git -C "$proj6" rev-parse HEAD)"
expect_rc "merge(gh 없음): origin이 payload owner/repo와 다름 -> exit 2" 2 "$HOOK_RC"

# N10: 병합 커밋이 로컬에 없음(다른 클론에서 만든 병합 커밋을 refs/pull/7/merge로 푸시)
proj10="$(pr_project o r)"
S10="sid-n10-$$"
pr_commit "$proj10" docs/v.md
git -C "$proj10" push -q -f origin HEAD:refs/pull/7/head >/dev/null
H10="$(git -C "$proj10" rev-parse HEAD)"
clone10="$(pr_clone "$proj10")"
git -C "$clone10" fetch -q origin refs/pull/7/head >/dev/null
git -C "$clone10" push -q -f origin "$(git -C "$clone10" commit-tree "$(git -C "$clone10" rev-parse 'FETCH_HEAD^{tree}')" -p origin/main -p FETCH_HEAD -m m):refs/pull/7/merge" >/dev/null
merge_hook "$S10" "$proj10" "" 127 "" "$H10"
expect_rc "merge(gh 없음): 병합 커밋이 로컬에 없음 -> exit 2" 2 "$HOOK_RC"
expect_contains "merge(gh 없음): 판정 못 하면 메시지에 PR head·merge fetch 안내" "$HOOK_STDERR" "git fetch origin pull/7/head pull/7/merge"
# N10b: 같은 상황에 review·qa가 다 있어도 막는다 — 변경 파일을 모르면 위험 경로 판정을 할 수 없다
# (2026-09-27 #96: 훅·CLAUDE.md PR이 refs/pull/96/merge 미수신 + phase 로그의 review·qa로 통과했다)
write_gate_line "$proj10" qa "setup"
merge_hook "$S10" "$proj10" "" 127 "" "$H10"
expect_rc "merge(gh 없음): 병합 커밋이 로컬에 없음 + review·qa -> exit 2" 2 "$HOOK_RC"
expect_contains "merge(gh 없음): review·qa 있어도 판정 불가 메시지에 fetch 안내" "$HOOK_STDERR" "git fetch origin pull/7/head pull/7/merge"

# N12: expectedHeadSha 없음(판정 뒤 코드 push 경합) -> 차단
proj12="$(pr_project o r)"
S12="sid-n12-$$"
pr_commit "$proj12" docs/u.md
pr_push "$proj12"
merge_hook "$S12" "$proj12" "" 127
expect_rc "merge(gh 없음): expectedHeadSha 없음 -> exit 2" 2 "$HOOK_RC"

# N13: 원격 URL 대소문자(O/R)와 payload(o/r)가 달라도 같은 저장소
proj13="$(pr_project O R)"
S13="sid-n13-$$"
pr_commit "$proj13" docs/t.md
pr_push "$proj13"
merge_hook "$S13" "$proj13" "" 127 "" "$(git -C "$proj13" rev-parse HEAD)"
expect_rc "merge(gh 없음): owner/repo 대소문자만 다름 -> 통과" 0 "$HOOK_RC"

# N14: ssh(scp 형식) origin URL git@github.com:o/r.git
proj14="$(pr_project o r)"
S14="sid-n14-$$"
pr_commit "$proj14" docs/s.md
pr_push "$proj14"
remote14="$(git -C "$proj14" config --get remote.origin.url)"
git -C "$proj14" config url."${remote14%/o/r.git}/".insteadOf "git@github.com:"
git -C "$proj14" remote set-url origin "git@github.com:o/r.git"
merge_hook "$S14" "$proj14" "" 127 "" "$(git -C "$proj14" rev-parse HEAD)"
expect_rc "merge(gh 없음): ssh 형식 origin URL -> 통과" 0 "$HOOK_RC"

# N15: main이 아닌 대상(release). main에 들어간 코드가 release 기준으로는 PR 변경분
proj15="$(pr_project o r)"
S15="sid-n15-$$"
git -C "$proj15" push -q origin main:release >/dev/null
git -C "$proj15" checkout -q main
pr_commit "$proj15" app/page.tsx
git -C "$proj15" push -q origin main >/dev/null
git -C "$proj15" fetch -q origin >/dev/null
git -C "$proj15" checkout -q -b feature15
pr_commit "$proj15" docs/r.md
pr_push "$proj15" origin/release
merge_hook "$S15" "$proj15" "" 127 "" "$(git -C "$proj15" rev-parse HEAD)"
expect_rc "merge(gh 없음): release 대상 PR에 코드 변경 포함 -> exit 2" 2 "$HOOK_RC"

# N16: 로컬 origin/main을 바꿔도(위조) 판정이 흔들리지 않음
proj16="$(pr_project o r)"
S16="sid-n16-$$"
pr_commit "$proj16" app/page.tsx
pr_commit "$proj16" docs/q.md
pr_push "$proj16"
git -C "$proj16" update-ref refs/remotes/origin/main HEAD~1
merge_hook "$S16" "$proj16" "" 127 "" "$(git -C "$proj16" rev-parse HEAD)"
expect_rc "merge(gh 없음): 로컬 origin/main 위조 + 코드 PR -> exit 2" 2 "$HOOK_RC"

# N17: 병합 ref가 옛 head 기준(충돌·재계산 전) -> 차단
proj17="$(pr_project o r)"
S17="sid-n17-$$"
pr_commit "$proj17" docs/p.md
pr_push "$proj17"
pr_commit "$proj17" docs/p2.md
git -C "$proj17" push -q -f origin HEAD:refs/pull/7/head >/dev/null
merge_hook "$S17" "$proj17" "" 127 "" "$(git -C "$proj17" rev-parse HEAD)"
expect_rc "merge(gh 없음): 병합 ref의 PR 쪽 부모가 현재 head와 다름 -> exit 2" 2 "$HOOK_RC"

# N18: 병합 ref 없음(충돌 PR) -> 차단
proj18="$(pr_project o r)"
S18="sid-n18-$$"
pr_commit "$proj18" docs/o.md
git -C "$proj18" push -q -f origin HEAD:refs/pull/7/head >/dev/null
merge_hook "$S18" "$proj18" "" 127 "" "$(git -C "$proj18" rev-parse HEAD)"
expect_rc "merge(gh 없음): refs/pull/7/merge 없음 -> exit 2" 2 "$HOOK_RC"

# ---------------------------------------------------------------------------
# merge: PR이 .claude/gates/*.log를 건드렸으면 그 로그에 이 PR이 더한 줄로만 판정(사용자 결정 2026-10-01 (가),
# PR #112: 게이트 줄은 phase-04.log, STATE 페이즈는 2라 막혔다). 건드리지 않았으면 STATE 페이즈 로그(그대로).
projGa="$(new_project)"; SGa="sid-prgates-a-$$"
printf 'current_phase: 2\n' > "$projGa/.planning/STATE.md"
merge_hook "$SGa" "$projGa" $'app/page.tsx\n.claude/gates/phase-04.log' 0 "" "" $'@@ -1 +1,4 @@\n ship 2026-09-29T00:00Z session=old\n+review 2026-10-01T00:00Z session=a\n+qa 2026-10-01T00:01Z session=a\n+design-review 2026-10-01T00:02Z session=a'
expect_rc "merge(PR 게이트): STATE 2·phase-02 없음, PR이 phase-04.log에 review·qa·design-review 추가 -> 통과" 0 "$HOOK_RC"
projGb="$(new_project)"; SGb="sid-prgates-b-$$"
write_gate_line "$projGb" review "$SGb"; write_gate_line "$projGb" qa "$SGb"; write_gate_line "$projGb" design-review "$SGb"
merge_hook "$SGb" "$projGb" $'domain/x.ts\n.claude/gates/phase-04.log' 0 "" "" $'@@ -1 +1,2 @@\n review 2026-09-29T00:00Z session=old\n+qa 2026-10-01T00:01Z session=b'
expect_rc "merge(PR 게이트): review는 옛 줄(문맥)에만, 추가 줄은 qa -> exit 2" 2 "$HOOK_RC"
merge_hook "$SGb" "$projGb" $'domain/x.ts\n.claude/gates/phase-04.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+design-review 2026-10-01T00:00Z session=b\n+qa 2026-10-01T00:01Z session=b'
expect_rc "merge(PR 게이트): 추가 줄에 design-review·qa뿐(review 아님) -> exit 2" 2 "$HOOK_RC"
merge_hook "$SGb" "$projGb" $'domain/x.ts\n.claude/gates/phase-04.log' 0 "" "" ""
expect_rc "merge(PR 게이트): 로그를 건드렸는데 패치를 못 받음(빈 응답) -> exit 2" 2 "$HOOK_RC"
merge_hook "$SGb" "$projGb" $'app/page.tsx\n.claude/gates/phase-04.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+review 2026-10-01T00:00Z session=b\n+qa 2026-10-01T00:01Z session=b'
expect_rc "merge(PR 게이트): 화면 PR, design-review는 옛 줄에만 -> exit 2" 2 "$HOOK_RC"
expect_contains "merge(PR 게이트): 화면 PR 메시지에 /design-review" "$HOOK_STDERR" "design-review"
# gh 실패 대체 경로: 병합 커밋 첫 부모 대비 git diff의 + 줄
projGf="$(pr_project o r)"; SGf="sid-prgates-f-$$"   # pr_project가 phase-04.log에 review(추적 안 함)를 남긴다
printf 'current_phase: 2\n' > "$projGf/.planning/STATE.md"
pr_commit "$projGf" app/page.tsx
write_gate_line "$projGf" qa "$SGf"; write_gate_line "$projGf" design-review "$SGf"
git -C "$projGf" add .claude/gates/phase-04.log && git -C "$projGf" commit -q -m "gates" >/dev/null
pr_push "$projGf"
merge_hook "$SGf" "$projGf" "" 127 "" "$(git -C "$projGf" rev-parse HEAD)"
expect_rc "merge(gh 없음, PR 게이트): STATE 2, PR이 phase-04.log에 review·qa·design-review 추가 -> 통과" 0 "$HOOK_RC"
projGg="$(pr_project o r)"; SGg="sid-prgates-g-$$"
git -C "$projGg" checkout -q main
git -C "$projGg" add .claude/gates/phase-04.log && git -C "$projGg" commit -q -m "gates on main" >/dev/null   # main에 이미 review
git -C "$projGg" push -q origin main >/dev/null 2>&1
git -C "$projGg" fetch -q origin >/dev/null
git -C "$projGg" checkout -q -b featureGg
pr_commit "$projGg" domain/x.ts
write_gate_line "$projGg" qa "$SGg"
git -C "$projGg" add .claude/gates/phase-04.log && git -C "$projGg" commit -q -m "qa" >/dev/null
pr_push "$projGg"
merge_hook "$SGg" "$projGg" "" 127 "" "$(git -C "$projGg" rev-parse HEAD)"
expect_rc "merge(gh 없음, PR 게이트): review는 main의 옛 줄, PR은 qa만 추가 -> exit 2" 2 "$HOOK_RC"
# 게이트 로그를 건드리지 않은 PR은 지금처럼 STATE 페이즈 로그
projGc="$(new_project)"; SGc="sid-prgates-c-$$"
printf 'current_phase: 2\n' > "$projGc/.planning/STATE.md"
write_gate_line "$projGc" review "$SGc"; write_gate_line "$projGc" qa "$SGc"
merge_hook "$SGc" "$projGc" 'domain/x.ts'
expect_rc "merge(로그 안 건드림): review·qa가 다른 페이즈 로그에만 -> exit 2" 2 "$HOOK_RC"
write_gate_line "$projGc" review "$SGc" phase-02; write_gate_line "$projGc" qa "$SGc" phase-02
merge_hook "$SGc" "$projGc" 'domain/x.ts'
expect_rc "merge(로그 안 건드림): STATE 페이즈(02) 로그에 review·qa -> 통과" 0 "$HOOK_RC"
# /review 지적(2026-10-01): 대상 브랜치의 같은 로그에 이미 있는 줄은 "더한 줄"이 아니다
projGs="$(new_project)"; SGs="sid-prgates-s-$$"
OLD_A=$'review 2026-09-30T00:00Z session=a\nqa 2026-09-30T00:01Z session=a'
merge_hook "$SGs" "$projGs" $'domain/x.ts\n.claude/gates/phase-04.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+review 2026-09-30T00:00Z session=a\n+qa 2026-09-30T00:01Z session=a' "$OLD_A"
expect_rc "merge(PR 게이트): 쌓인 PR — 패치의 + 줄이 대상 브랜치 로그에 이미 있음(squash된 앞 PR) -> exit 2" 2 "$HOOK_RC"
expect_contains "merge(PR 게이트): 거부 메시지에 커밋·푸시 안내" "$HOOK_STDERR" "커밋·푸시"
merge_hook "$SGs" "$projGs" $'domain/x.ts\n.claude/gates/phase-04.log' 0 "" "" $'@@ -0,0 +1,4 @@\n+review 2026-09-30T00:00Z session=a\n+qa 2026-09-30T00:01Z session=a\n+review 2026-10-01T00:00Z session=b\n+qa 2026-10-01T00:01Z session=b' "$OLD_A"
expect_rc "merge(PR 게이트): 쌓인 PR이 자기 review·qa도 더함 -> 통과" 0 "$HOOK_RC"
GH_STUB_CONTENTS=fail merge_hook "$SGs" "$projGs" $'domain/x.ts\n.claude/gates/phase-04.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+review 2026-09-30T00:00Z session=a\n+qa 2026-09-30T00:01Z session=a' "$OLD_A"
expect_rc "merge(PR 게이트): 대상 브랜치 로그를 못 읽음(502) -> exit 2" 2 "$HOOK_RC"
GH_STUB_CONTENTS=404 merge_hook "$SGs" "$projGs" $'domain/x.ts\n.claude/gates/phase-09.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+review 2026-10-01T00:00Z session=b\n+qa 2026-10-01T00:01Z session=b'
expect_rc "merge(PR 게이트): 새 로그(대상 브랜치에 없음, 404) + review·qa -> 통과" 0 "$HOOK_RC"
GH_STUB_CONTENTS=404stderr merge_hook "$SGs" "$projGs" $'domain/x.ts\n.claude/gates/phase-09.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+review 2026-10-01T00:00Z session=b\n+qa 2026-10-01T00:01Z session=b'
expect_rc "merge(PR 게이트): 새 로그 404를 stderr로만 알리는 gh + review·qa -> 통과" 0 "$HOOK_RC"
: > "$TMPDIR/gh-log"
GH_STUB_LOG="$TMPDIR/gh-log" GH_STUB_BASEREF='release#1&x' merge_hook "$SGs" "$projGs" $'domain/x.ts\n.claude/gates/phase-04.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+review 2026-10-01T00:00Z session=b\n+qa 2026-10-01T00:01Z session=b'
expect_contains "merge(PR 게이트): 대상 브랜치 이름을 URL 인코딩해 contents에 넘김" "$(cat "$TMPDIR/gh-log")" "ref=release%231%26x"
GH_STUB_BASEREF="" merge_hook "$SGs" "$projGs" $'domain/x.ts\n.claude/gates/phase-04.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+review 2026-10-01T00:00Z session=b\n+qa 2026-10-01T00:01Z session=b'
expect_rc "merge(PR 게이트): PR 대상 브랜치를 모름 -> exit 2" 2 "$HOOK_RC"
merge_hook "$SGs" "$projGs" $'domain/x.ts\n.claude/gates/x#y.log' 0 "" "" $'@@ -0,0 +1,2 @@\n+review 2026-10-01T00:00Z session=b\n+qa 2026-10-01T00:01Z session=b'
expect_rc "merge(PR 게이트): URL에 못 넣는 게이트 로그 이름 -> exit 2" 2 "$HOOK_RC"
# 대체 경로: payload cwd가 하위 폴더여도 게이트 로그 diff를 읽는다
projGt="$(pr_project o r)"; SGt="sid-prgates-t-$$"
pr_commit "$projGt" domain/x.ts
write_gate_line "$projGt" qa "$SGt"
git -C "$projGt" add .claude/gates/phase-04.log && git -C "$projGt" commit -q -m "gates" >/dev/null
pr_push "$projGt"
PM_CWD="$projGt/domain" merge_hook "$SGt" "$projGt" "" 127 "" "$(git -C "$projGt" rev-parse HEAD)"
expect_rc "merge(gh 없음, PR 게이트): cwd가 하위 폴더 + PR이 review·qa 추가 -> 통과" 0 "$HOOK_RC"
# 대체 경로: 끝 줄바꿈 없는 옛 줄이 다시 나와도(- 뒤 +) 더한 줄이 아니다
projGn="$(pr_project o r)"; SGn="sid-prgates-n-$$"
git -C "$projGn" checkout -q main
printf 'review 2026-09-29T00:00Z session=old' > "$projGn/.claude/gates/phase-04.log"
git -C "$projGn" add .claude/gates/phase-04.log && git -C "$projGn" commit -q -m "old" >/dev/null
git -C "$projGn" push -q origin main >/dev/null 2>&1
git -C "$projGn" checkout -q -b featureGn
pr_commit "$projGn" domain/x.ts
printf 'review 2026-09-29T00:00Z session=old\nqa 2026-10-01T00:00Z session=n\n' > "$projGn/.claude/gates/phase-04.log"
git -C "$projGn" add .claude/gates/phase-04.log && git -C "$projGn" commit -q -m "qa" >/dev/null
pr_push "$projGn"
merge_hook "$SGn" "$projGn" "" 127 "" "$(git -C "$projGn" rev-parse HEAD)"
expect_rc "merge(gh 없음, PR 게이트): 끝 줄바꿈 없던 옛 review가 다시 나옴 + qa만 추가 -> exit 2" 2 "$HOOK_RC"
# 대체 경로: 옛 로그 이름 바꾸기는 그 줄을 더한 것이 아니다
projGr="$(pr_project o r)"; SGr="sid-prgates-r-$$"
git -C "$projGr" checkout -q main
write_gate_line "$projGr" review old phase-02; write_gate_line "$projGr" qa old phase-02
git -C "$projGr" add .claude/gates/phase-02.log && git -C "$projGr" commit -q -m "old" >/dev/null
git -C "$projGr" push -q origin main >/dev/null 2>&1
git -C "$projGr" checkout -q -b featureGr
pr_commit "$projGr" domain/x.ts
git -C "$projGr" mv .claude/gates/phase-02.log .claude/gates/phase-09.log && git -C "$projGr" commit -q -m "mv" >/dev/null
pr_push "$projGr"
merge_hook "$SGr" "$projGr" "" 127 "" "$(git -C "$projGr" rev-parse HEAD)"
expect_rc "merge(gh 없음, PR 게이트): 옛 로그 이름만 바꿈(review·qa는 옛 줄) -> exit 2" 2 "$HOOK_RC"

# ---------------------------------------------------------------------------
# DG: 디자인 관문(사용자 결정 2026-09-28) — 화면 파일 편집은 design-gate 스킬 뒤에만,
# 화면 코드 커밋은 빈칸 없는 점검표(docs/design/checks/*.md)를 함께 스테이징해야 한다.
payload_edit() {
  local session="$1" path="$2"
  jq -nc --arg s "$session" --arg p "$path" '{session_id:$s, tool_name:"Edit", tool_input:{file_path:$p}}'
}
projDG="$(new_project)"
SDG="sid-dg-$$"
record_skill "$projDG" "$SDG" test-driven-development
hook plant8-skill-gate.sh edit "$(payload_edit "$SDG" "$projDG/app/(app)/projects/page.tsx")" "$projDG"
expect_rc "DG1 edit(app .tsx): design-gate 없음 -> exit 2" 2 "$HOOK_RC"
expect_contains "DG1 안내에 design-gate" "$HOOK_STDERR" "design-gate"
hook plant8-skill-gate.sh edit "$(payload_edit "$SDG" "$projDG/docs/design/SYSTEM.md")" "$projDG"
expect_rc "DG2 edit(docs/design): design-gate 없음 -> exit 2" 2 "$HOOK_RC"
hook plant8-skill-gate.sh edit "$(payload_edit "$SDG" "$projDG/domain/projects/index.ts")" "$projDG"
expect_rc "DG3 edit(domain): 화면 아님 -> exit 0" 0 "$HOOK_RC"
record_skill "$projDG" "$SDG" design-gate
hook plant8-skill-gate.sh edit "$(payload_edit "$SDG" "$projDG/ui/button/Button.module.css")" "$projDG"
expect_rc "DG4 edit(ui): design-gate 뒤 -> exit 0" 0 "$HOOK_RC"

record_skill "$projDG" "$SDG" verification-before-completion
stage_file "$projDG" "ui/button/Button.module.css" ".btn{}"
hook plant8-skill-gate.sh bash "$(payload_bash "$SDG" 'git commit -m "feat: x"' "$projDG")" "$projDG"
expect_rc "DG5 commit(화면 코드): 점검표 없음 -> exit 2" 2 "$HOOK_RC"
expect_contains "DG5 안내에 점검표 경로" "$HOOK_STDERR" "docs/design/checks/"
stage_file "$projDG" "docs/design/checks/2026-09-28-button.md" "화면: ui/button/
- [x] 안내 문구
- [ ] 주 버튼 하나"
hook plant8-skill-gate.sh bash "$(payload_bash "$SDG" 'git commit -m "feat: x"' "$projDG")" "$projDG"
expect_rc "DG6 commit: 점검표에 빈칸 -> exit 2" 2 "$HOOK_RC"
expect_contains "DG6 안내에 빈칸" "$HOOK_STDERR" "빈칸"
stage_file "$projDG" "docs/design/checks/2026-09-28-button.md" "화면: ui/button/
- [x] 안내 문구
- [x] 주 버튼 하나"
hook plant8-skill-gate.sh bash "$(payload_bash "$SDG" 'git commit -m "feat: x"' "$projDG")" "$projDG"
expect_rc "DG7 commit: 점검표 다 채움 -> exit 0" 0 "$HOOK_RC"

# DG9: 같은 브랜치에서 이미 커밋한 점검표가 있으면 다음 화면 커밋에 다시 스테이징하지 않아도 된다(origin/main 이후)
git -C "$projDG" update-ref refs/remotes/origin/main "$(git -C "$projDG" rev-parse HEAD)"
git -C "$projDG" commit -q -m "feat: 첫 화면 커밋(점검표 포함)"
stage_file "$projDG" "ui/button/Button.module.css" ".btn{color:red}"
hook plant8-skill-gate.sh bash "$(payload_bash "$SDG" 'git commit -m "feat: y"' "$projDG")" "$projDG"
expect_rc "DG9 commit: 브랜치에 이미 커밋한 점검표 -> exit 0" 0 "$HOOK_RC"
# DG10: 브랜치 밖(main에 이미 있던) 점검표는 인정하지 않는다
projDG3="$(new_project)"
SDG3="sid-dg3-$$"
record_skill "$projDG3" "$SDG3" test-driven-development
record_skill "$projDG3" "$SDG3" verification-before-completion
stage_file "$projDG3" "docs/design/checks/old.md" "- [x] 옛 작업"
git -C "$projDG3" commit -q -m "docs: 옛 점검표"
git -C "$projDG3" update-ref refs/remotes/origin/main "$(git -C "$projDG3" rev-parse HEAD)"
stage_file "$projDG3" "app/page.tsx" "export default function P(){return null}"
hook plant8-skill-gate.sh bash "$(payload_bash "$SDG3" 'git commit -m "feat: z"' "$projDG3")" "$projDG3"
expect_rc "DG10 commit: main에 있던 옛 점검표만 -> exit 2" 2 "$HOOK_RC"

# DG11: 한글 파일 이름 점검표(core.quotePath 이스케이프)도 알아본다
projK="$(new_project)"; SK="sid-dgk-$$"
record_skill "$projK" "$SK" test-driven-development; record_skill "$projK" "$SK" verification-before-completion
stage_file "$projK" "app/page.tsx" "x"
stage_file "$projK" "docs/design/checks/2026-09-28-버튼.md" "화면: app/page.tsx
- [x] 안내 문구 — 근거: 부제 삭제"
hook plant8-skill-gate.sh bash "$(payload_bash "$SK" 'git commit -m "feat: k"' "$projK")" "$projK"
expect_rc "DG11 commit: 한글 이름 점검표 -> exit 0" 0 "$HOOK_RC"
# DG12: 점검표를 지우는 커밋은 빈 점검표로 보지 않는다(남은 점검표로 판정)
git -C "$projK" update-ref refs/remotes/origin/main "$(git -C "$projK" rev-parse HEAD)"
git -C "$projK" commit -q -m "base"
stage_file "$projK" "docs/design/checks/b.md" "- [x] 근거: 있음"
git -C "$projK" commit -q -m "b"
git -C "$projK" rm -q "docs/design/checks/b.md"
stage_file "$projK" "docs/design/checks/c.md" "화면: app/page.tsx
- [x] 근거: 있음"
stage_file "$projK" "app/page.tsx" "y"
hook plant8-skill-gate.sh bash "$(payload_bash "$SK" 'git commit -m "feat: k2"' "$projK")" "$projK"
expect_rc "DG12 commit: 점검표 삭제 + 다른 점검표 -> exit 0" 0 "$HOOK_RC"
# DG13: git commit -a 는 스테이징 안 된 화면 파일도 본다
projA="$(new_project)"; SA="sid-dga-$$"
record_skill "$projA" "$SA" test-driven-development; record_skill "$projA" "$SA" verification-before-completion
stage_file "$projA" "app/page.tsx" "x"; git -C "$projA" commit -q -m "base"
printf 'y\n' > "$projA/app/page.tsx"
hook plant8-skill-gate.sh bash "$(payload_bash "$SA" 'git commit -am "feat: a"' "$projA")" "$projA"
expect_rc "DG13 commit -am: 화면 파일 수정·점검표 없음 -> exit 2" 2 "$HOOK_RC"
# DG14: - [X](대문자)도 체크로 본다 · DG15: 빈 근거는 빈칸이다
projX="$(new_project)"; SX="sid-dgx-$$"
record_skill "$projX" "$SX" test-driven-development; record_skill "$projX" "$SX" verification-before-completion
stage_file "$projX" "ui/a.css" "x"
stage_file "$projX" "docs/design/checks/x.md" "화면: ui/a.css
- [X] 주 버튼 하나 — 근거: 등록만 주 버튼"
hook plant8-skill-gate.sh bash "$(payload_bash "$SX" 'git commit -m "feat: x"' "$projX")" "$projX"
expect_rc "DG14 commit: - [X] -> exit 0" 0 "$HOOK_RC"
stage_file "$projX" "docs/design/checks/x.md" "화면: ui/a.css
- [x] 주 버튼 하나 — 근거:"
hook plant8-skill-gate.sh bash "$(payload_bash "$SX" 'git commit -m "feat: x"' "$projX")" "$projX"
expect_rc "DG15 commit: 근거가 비었음 -> exit 2" 2 "$HOOK_RC"
expect_contains "DG15 안내에 근거" "$HOOK_STDERR" "근거"

# DG16~18: 엄격 모드(사용자 결정 2026-09-28) — 커밋하는 화면 파일마다 점검표 「화면:」 줄에 그 파일이나 폴더가 있어야 한다
projS="$(new_project)"; SS="sid-dgs-$$"
record_skill "$projS" "$SS" test-driven-development; record_skill "$projS" "$SS" verification-before-completion
stage_file "$projS" "app/(app)/projects/page.tsx" "x"
stage_file "$projS" "docs/design/checks/p.md" "화면: app/(app)/projects/
- [x] 안내 문구 — 근거: 부제 삭제"
hook plant8-skill-gate.sh bash "$(payload_bash "$SS" 'git commit -m "feat: s"' "$projS")" "$projS"
expect_rc "DG16 commit: 화면 줄의 폴더 안 파일 -> exit 0" 0 "$HOOK_RC"
git -C "$projS" update-ref refs/remotes/origin/main "$(git -C "$projS" rev-parse HEAD)"
git -C "$projS" commit -q -m "p"
stage_file "$projS" "app/(app)/admin/vendors/page.tsx" "y"
hook plant8-skill-gate.sh bash "$(payload_bash "$SS" 'git commit -m "feat: s2"' "$projS")" "$projS"
expect_rc "DG17 commit: 점검표 화면 줄에 없는 화면 -> exit 2" 2 "$HOOK_RC"
expect_contains "DG17 안내에 빠진 화면 경로" "$HOOK_STDERR" "app/(app)/admin/vendors/page.tsx"
stage_file "$projS" "docs/design/checks/p.md" "화면: app/
- [x] 안내 문구 — 근거: 부제 삭제"
hook plant8-skill-gate.sh bash "$(payload_bash "$SS" 'git commit -m "feat: s3"' "$projS")" "$projS"
expect_rc "DG18 commit: 화면 줄이 app/처럼 너무 넓음 -> exit 2" 2 "$HOOK_RC"

projDG2="$(new_project)"
SDG2="sid-dg2-$$"
record_skill "$projDG2" "$SDG2" test-driven-development
record_skill "$projDG2" "$SDG2" verification-before-completion
stage_file "$projDG2" "domain/x.ts" "export {}"
hook plant8-skill-gate.sh bash "$(payload_bash "$SDG2" 'git commit -m "feat: x"' "$projDG2")" "$projDG2"
expect_rc "DG8 commit(화면 아님): 점검표 필요 없음 -> exit 0" 0 "$HOOK_RC"

# DG19~22: 재발 방지 R3(사용자 채팅 승인 2026-12-17) — 화면 코드 커밋은 점검표 대신
# 같은 브랜치의 E2E 스펙(test/e2e/*.spec.ts) 추가·수정(DOM 실측 기록)으로도 통과한다.
projE="$(new_project)"
SE="sid-e2e-$$"
record_skill "$projE" "$SE" test-driven-development
record_skill "$projE" "$SE" verification-before-completion
git -C "$projE" update-ref refs/remotes/origin/main "$(git -C "$projE" rev-parse HEAD)"
stage_file "$projE" "app/page.tsx" "export default function P(){return null}"
stage_file "$projE" "test/e2e/page-layout.spec.ts" "test('x', async () => {})"
hook plant8-skill-gate.sh bash "$(payload_bash "$SE" 'git commit -m "feat: e"' "$projE")" "$projE"
expect_rc "DG19 commit: 화면 코드 + E2E 스펙(점검표 없음) -> exit 0" 0 "$HOOK_RC"
git -C "$projE" commit -q -m "feat: 화면 + E2E"
stage_file "$projE" "app/page.tsx" "export default function P(){return 1}"
hook plant8-skill-gate.sh bash "$(payload_bash "$SE" 'git commit -m "feat: e2"' "$projE")" "$projE"
expect_rc "DG20 commit: 브랜치에 이미 커밋한 E2E 스펙 -> exit 0" 0 "$HOOK_RC"
projE2="$(new_project)"
SE2="sid-e2e2-$$"
record_skill "$projE2" "$SE2" test-driven-development
record_skill "$projE2" "$SE2" verification-before-completion
git -C "$projE2" update-ref refs/remotes/origin/main "$(git -C "$projE2" rev-parse HEAD)"
stage_file "$projE2" "ui/a.css" ".a{}"
stage_file "$projE2" "test/unit/a.test.ts" "test('x', () => {})"
hook plant8-skill-gate.sh bash "$(payload_bash "$SE2" 'git commit -m "feat: u"' "$projE2")" "$projE2"
expect_rc "DG21 commit: 화면 코드 + 단위 시험만 -> exit 2" 2 "$HOOK_RC"
expect_contains "DG21 안내에 E2E 대안" "$HOOK_STDERR" "test/e2e/"
projE3="$(new_project)"
SE3="sid-e2e3-$$"
record_skill "$projE3" "$SE3" test-driven-development
record_skill "$projE3" "$SE3" verification-before-completion
stage_file "$projE3" "test/e2e/old.spec.ts" "test('old', async () => {})"
git -C "$projE3" commit -q -m "test: 옛 스펙"
git -C "$projE3" update-ref refs/remotes/origin/main "$(git -C "$projE3" rev-parse HEAD)"
stage_file "$projE3" "app/page.tsx" "export default function P(){return null}"
hook plant8-skill-gate.sh bash "$(payload_bash "$SE3" 'git commit -m "feat: o"' "$projE3")" "$projE3"
expect_rc "DG22 commit: main에 있던 옛 E2E 스펙만 -> exit 2" 2 "$HOOK_RC"
# DG23: 브랜치에서 커밋한 유일한 E2E 스펙을 이번 커밋에서 지우면 증거가 아니다(Codex 리뷰 #417)
projE4="$(new_project)"
SE4="sid-e2e4-$$"
record_skill "$projE4" "$SE4" test-driven-development
record_skill "$projE4" "$SE4" verification-before-completion
git -C "$projE4" update-ref refs/remotes/origin/main "$(git -C "$projE4" rev-parse HEAD)"
stage_file "$projE4" "test/e2e/only.spec.ts" "test('o', async () => {})"
git -C "$projE4" commit -q -m "test: 스펙"
git -C "$projE4" rm -q test/e2e/only.spec.ts
stage_file "$projE4" "app/page.tsx" "export default function P(){return null}"
hook plant8-skill-gate.sh bash "$(payload_bash "$SE4" 'git commit -m "feat: d"' "$projE4")" "$projE4"
expect_rc "DG23 commit: 유일한 E2E 스펙을 지우며 화면 커밋 -> exit 2" 2 "$HOOK_RC"
# DG24: 브랜치에 다른 화면의 점검표가 있어도, 이번 화면은 E2E 스펙으로 통과한다(Codex 리뷰 #417)
projE5="$(new_project)"
SE5="sid-e2e5-$$"
record_skill "$projE5" "$SE5" test-driven-development
record_skill "$projE5" "$SE5" verification-before-completion
git -C "$projE5" update-ref refs/remotes/origin/main "$(git -C "$projE5" rev-parse HEAD)"
stage_file "$projE5" "ui/button/a.css" ".a{}"
stage_file "$projE5" "docs/design/checks/2026-12-17-button.md" "화면: ui/button/
- [x] 안내 문구"
git -C "$projE5" commit -q -m "feat: 버튼"
stage_file "$projE5" "app/page.tsx" "export default function P(){return null}"
stage_file "$projE5" "test/e2e/page.spec.ts" "test('p', async () => {})"
hook plant8-skill-gate.sh bash "$(payload_bash "$SE5" 'git commit -m "feat: p"' "$projE5")" "$projE5"
expect_rc "DG24 commit: 다른 화면 점검표 + 이번 화면 E2E 스펙 -> exit 0" 0 "$HOOK_RC"

# ---------------------------------------------------------------------------
# Isolation: real gate logs unchanged
REAL_GATES_AFTER="$(gates_checksum)"
if [ "$REAL_GATES_BEFORE" = "$REAL_GATES_AFTER" ]; then
  PASS=$((PASS + 1))
else
  FAIL=$((FAIL + 1))
  echo "FAIL: real repo .claude/gates/*.log changed by test run"
fi

echo "PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
