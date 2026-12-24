#!/usr/bin/env bash
# 회귀 테스트 — pipefail 아래에서 「앞 명령 | 먼저 끝나는 명령」을 쓰지 않는다.
# grep -q·head처럼 입력을 다 읽지 않고 끝나는 명령이 파이프 뒤에 오면, 앞 명령이 Broken pipe로
# 실패하고 pipefail이 그 실패를 파이프 전체 결과로 올린다 — 있는 항목을 없다고 판정한다(간헐).
# 대신: grep은 here-string(grep -q x <<<"$v"), head -n N은 awk 'NR<=N'.
# 한계: 변수에 담은 awk·sed 프로그램, heredoc 본문, 파이프 뒤 함수·while 안의 조기 종료는 보지 않는다.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOKS="$(cd "$SCRIPT_DIR/.." && pwd)"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

PASS=0
FAIL=0

# 따옴표·$( )·주석·heredoc을 구분해 셸이 실제로 실행하는 파이프만 본다.
# 출력: 「줄번호: 파이프 뒤 명령」. 파일 끝에서 따옴표나 괄호가 안 닫히면 UNBALANCED(못 읽은 파일을 통과시키지 않는다).
SCANNER='
function early(raw, bare,   c) {
  c = bare
  while (c ~ /^[ \t]*([{(!]|[A-Za-z_][A-Za-z0-9_]*=[^ \t]*[ \t]|(command|env)[ \t])/)
    sub(/^[ \t]*([{(!]|[A-Za-z_][A-Za-z0-9_]*=[^ \t]*[ \t]|(command|env)[ \t])/, "", c)
  sub(/^[ \t]*/, "", c); sub(/^[^ \t]*\//, "", c)
  if (c ~ /^(head|read)([ \t]|$)/) return 1
  if (c ~ /^[ef]?grep[ \t]/) return c ~ /[ \t](-[A-Za-z0-9]*[qmlL]|--(quiet|silent|max-count|files-with))/
  if (c ~ /^sed[ \t]/) return raw ~ /([ \t;{0-9$\/]|\047|")[qQ][0-9 \t]*([;}]|\047|"|$)/
  if (c ~ /^[gm]?awk[ \t]/) { gsub(/END[ \t]*\{[^}]*\}/, "", raw); return raw ~ /(^|[^A-Za-z0-9_])exit([^A-Za-z0-9_]|$)/ }
  return 0
}
function done_seg() {
  if (piped && early(raw, bare)) { sub(/^[ \t]+/, "", raw); print pline ": | " raw }
  piped = 0; raw = ""; bare = ""
}
function push(m) { st[++d] = mode; mode = m }
function pop() { if (d > 0) mode = st[d--] }
BEGIN { mode = "n"; d = 0 }
{
  if (hn > 0) {                                  # heredoc 본문
    t = $0; if (hdash[1]) sub(/^\t+/, "", t)
    if (t == hword[1]) { for (k = 1; k < hn; k++) { hword[k] = hword[k + 1]; hdash[k] = hdash[k + 1] } hn-- }
    next
  }
  n = length($0); cont = 0
  for (i = 1; i <= n; i++) {
    c = substr($0, i, 1); c2 = substr($0, i, 2)
    if (mode == "s" || mode == "e") {            # 작은따옴표, $(작은따옴표)
      raw = raw c
      if (mode == "e" && c == "\\") { i++; raw = raw substr($0, i, 1); continue }
      if (c == "\047") pop()
      continue
    }
    if (c == "\\") { if (i == n) cont = 1; else { raw = raw c2; if (mode == "n") bare = bare "_"; i++ } continue }
    if (c2 == "$(") { sraw[d] = raw; sbare[d] = bare; spiped[d] = piped; spline[d] = pline; push("n"); raw = ""; bare = ""; piped = 0; i++; continue }
    if (c == "\"") { raw = raw c; if (mode == "d") pop(); else push("d"); continue }
    if (mode == "d") { raw = raw c; continue }
    if (c2 == "$\047") { raw = raw c2; push("e"); i++; continue }
    if (c == "\047") { raw = raw c; push("s"); continue }
    if (c == "#" && (i == 1 || substr($0, i - 1, 1) ~ /[ \t;(|&]/)) break
    if (substr($0, i, 3) == "<<<") { raw = raw "<<<"; bare = bare "<<<"; i += 2; continue }
    if (c2 == "<<" && match(substr($0, i), /^<<-?[ \t]*(\047[A-Za-z_]+\047|"[A-Za-z_]+"|[A-Za-z_]+)/)) {
      w = substr($0, i, RLENGTH); i += RLENGTH - 1
      hdash[++hn] = (w ~ /^<<-/); gsub(/[^A-Za-z_]/, "", w); hword[hn] = w; continue
    }
    if (c == "(") { done_seg(); sraw[d] = ""; sbare[d] = ""; spiped[d] = 0; push("n"); continue }
    if (c == ")") { done_seg(); if (d > 0) { pop(); raw = sraw[d]; bare = sbare[d]; piped = spiped[d]; pline = spline[d] } continue }
    if (c2 == "||" || c2 == "&&") { done_seg(); i++; continue }
    if (c2 == ">|" || c2 == ">&" || c2 == "&>") { raw = raw c2; bare = bare c2; i++; continue }
    if (c == "|") { done_seg(); piped = 1; pline = NR; if (substr($0, i + 1, 1) == "&") i++; continue }
    if (c == ";" || c == "&") { done_seg(); continue }
    raw = raw c; bare = bare c
  }
  if (mode != "n") raw = raw " "
  else if (cont || (piped && raw ~ /^[ \t]*$/)) { raw = raw " "; bare = bare " " }
  else done_seg()
}
END { done_seg(); if (mode != "n" || d != 0 || hn != 0) print "UNBALANCED: 따옴표·괄호·heredoc이 닫히지 않았다(시험이 이 파일을 읽지 못한다)" }'

scan() { awk "$SCANNER" "$1"; }

expect_scan() {
  local desc="$1" expected="$2" actual
  printf '%s\n' "$3" > "$TMP/case.sh"
  actual="$(scan "$TMP/case.sh" | awk -F: '{ printf "%s%s", (NR > 1 ? " " : ""), $1 }')"
  if [ "$actual" = "$expected" ]; then
    PASS=$((PASS + 1))
  else
    FAIL=$((FAIL + 1)); echo "FAIL: $desc (expected lines '$expected', got '$actual')"
  fi
}

echo "== 찾아내야 하는 것 =="
expect_scan "grep -q" 1 'printf "%s" "$x" | grep -q foo'
expect_scan "grep 묶음 옵션" 1 'cmd | grep -Eqx "^a$"'
expect_scan "grep 뒤쪽 옵션" 1 'cmd | grep -F -q a'
expect_scan "grep --quiet" 1 'cmd | grep --quiet a'
expect_scan "grep -m1" 1 'cmd | grep -m1 a'
expect_scan "grep -l" 1 'cmd | grep -l a'
expect_scan "환경 변수 앞붙임" 1 'cmd | LC_ALL=C grep -q a'
expect_scan "head" 1 'cmd | head -n1'
expect_scan "head 인자 없음" 1 'cmd | head'
expect_scan "가운데 head" 1 'cmd | head -n 3 | tr a b'
expect_scan "공백 없는 파이프" 1 'cmd|head -1'
expect_scan "중괄호 묶음" 1 'cmd | { grep -q a || true; }'
expect_scan "sed q" 1 "cmd | sed '1q'"
expect_scan "sed /re/q" 1 "cmd | sed -n '/a/{p;q;}'"
expect_scan "awk exit" 1 "cmd | awk 'NF { print; exit }'"
expect_scan "read" 1 'cmd | read -r a'
expect_scan "큰따옴표 속 명령 치환" 1 'x="$(cmd "$y" | head -n1)"'
expect_scan "여러 줄에 걸친 awk" 1 "cmd | awk '
  NF { exit }
'"
expect_scan "줄 끝 파이프" 1 'cmd |
  grep -q a'
expect_scan "줄 처음 파이프" 2 'cmd \
  | grep -q a'
expect_scan "인자에 명령 치환" 1 'cmd | grep -q "$(other)"'
expect_scan "한 줄에 둘" "1 1" 'a | grep -q b || c | grep -q d'
expect_scan "heredoc 뒤" 4 'cat > f <<'"'"'SH'"'"'
don'"'"'t | head
SH
cmd | head'

echo "== 건드리지 않아야 하는 것 =="
expect_scan "here-string" "" 'grep -q foo <<<"$x"'
expect_scan "awk NR<=n" "" "cmd | awk 'NR<=3'"
expect_scan "awk END exit" "" "cmd | awk '{ n++ } END { exit n }'"
expect_scan "다 읽는 grep" "" 'cmd | grep -E "a -q b" | sort'
expect_scan "다 읽는 sed" "" "cmd | sed 's/q/x/; s#^#/#'"
expect_scan "tail" "" 'cmd | tail -30'
expect_scan "while read" "" 'cmd | while read -r a; do :; done'
expect_scan "작은따옴표 속 문자열" "" "payload 'git log | head -1'"
expect_scan "큰따옴표 속 문자열" "" 'payload "git log | head -1"'
expect_scan "주석" "" 'cmd # a | head'
expect_scan "|| 뒤" "" 'cmd || head -n1 file'
expect_scan "정규식 속 파이프" "" "grep -Eq 'a|head' file"
expect_scan "안 닫힌 따옴표는 알린다" UNBALANCED "echo 'abc"

echo "== 실제 훅과 훅 시험 =="
files=0
for f in "$HOOKS"/plant8-*.sh "$SCRIPT_DIR"/plant8-*.test.sh; do
  [ -f "$f" ] || continue
  files=$((files + 1))
  found="$(scan "$f")"
  if [ -z "$found" ]; then
    PASS=$((PASS + 1))
  else
    FAIL=$((FAIL + 1))
    while IFS= read -r line; do echo "FAIL: ${f#"$HOOKS"/}:$line"; done <<<"$found"
  fi
done
# 경로가 어긋나 아무것도 훑지 않은 채 통과하지 않게 한다.
if [ "$files" -ge 10 ]; then PASS=$((PASS + 1)); else FAIL=$((FAIL + 1)); echo "FAIL: 훑은 파일이 ${files}개뿐이다"; fi

echo "PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
