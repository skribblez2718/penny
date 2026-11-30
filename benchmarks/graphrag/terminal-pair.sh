#!/usr/bin/env bash
# Run one native, interactive Pi session. Not a model adapter, sandbox or scorer.
set -euo pipefail
fail() { printf 'terminal-pair: %s\n' "$*" >&2; exit 2; }
usage=$'usage: terminal-pair.sh document|graph ["public question"]\n       terminal-pair.sh --model provider/id document|graph "public question"'
model_args=()
if [[ ${1:-} == --model ]]; then
  [[ $# == 4 && $2 =~ ^[[:alnum:]][[:alnum:]._-]*/[[:alnum:]@~][[:alnum:]._:@~/+-]*$ ]] || fail "$usage"
  [[ ! -v PENNY_BENCH_MODEL && ! -v PENNY_BENCH_OBSERVER && ! -v PENNY_BENCH_RECEIPT ]] || fail 'use the measured observer workflow or --model, not both'
  [[ ! $4 =~ ^[[:space:]]*[@/!] ]] || fail 'supply a public question, not an attachment or command'
  model_args=(--provider "${2%%/*}" --model "$2")
  shift 2
fi
[[ ($# == 1 || $# == 2) && ($1 == document || $1 == graph) ]] || fail "$usage"
arm=$1
initial=()
if [[ $# == 2 ]]; then
  [[ $2 =~ [^[:space:]] && $2 != @* ]] || fail 'supply a nonblank question, not an @file attachment'
  initial=(-- "$2")
fi
root=$(pwd -P)
[[ $root == "$(git rev-parse --show-toplevel)" && -f .pi/SYSTEM.md ]] || fail 'start in the trusted Penny worktree root'
[[ ${PROJECT_ROOT:-$root} == "$root" ]] || fail 'PROJECT_ROOT differs from cwd; refusing to test another worktree'
[[ ! -e AGENTS.override.md && ! -L AGENTS.override.md ]] || fail 'AGENTS.override.md would take precedence'
for name in AGENTS.md AGENTS.document.md AGENTS.graph.md; do
  [[ ! -L $name && -f $name && -s $name && -r $name ]] || fail "missing or unsafe root: $name"
done
[[ -t 0 && -t 1 && -t 2 ]] || fail 'a real terminal is required; do not pipe input/output or use print mode'
[[ $EUID != 0 ]] || fail 'run as the normal Pi user, never sudo'
command -v bwrap >/dev/null || fail 'bubblewrap is required on this Linux host; no in-place fallback'
pi=$(type -P pi) || fail 'installed pi executable not found'
kb=$root/.pi/extensions/knowledge-base
[[ ! -L $kb && -f $kb/index.ts ]] || fail 'expected installed project knowledge-base extension'
# Capture the selected bytes into the private mount. Never rename, rewrite or restore
# the shared AGENTS.md. Both templates are blank inside the child so ordinary reads
# cannot accidentally obtain the other arm via its alternate filename.
exec 3<"AGENTS.$arm.md" 4</dev/null 5</dev/null
mounts=()
if [[ -v PENNY_BENCH_DOCS_LAYER ]]; then
  layer=$PENNY_BENCH_DOCS_LAYER
  [[ $layer == /* && $(realpath -e -- "$layer") == "$layer" && -d $layer && -O $layer &&
     $(stat -c '%a' -- "$layer") == 700 && $layer != "$root" && $layer != "$root/"* &&
     $root != "$layer/"* && -d $layer/docs/agents ]] || fail 'expected a canonical owner-only snapshot layer outside the worktree'
  unexpected=$(find "$layer" -mindepth 1 ! \( -user "$EUID" ! -perm /022 \( \
    \( -type d \( -path "$layer/docs" -o -path "$layer/docs/agents" -o -path "$layer/docs/agents/*" \) \) -o \
    \( -type f -links 1 -path "$layer/docs/agents/*" -name '*.md' \) \) \) -print -quit) || fail 'cannot check snapshot layer'
  [[ -z $unexpected ]] || fail 'snapshot layer may contain only Penny agent Markdown directories and single-link files'
  # Overlay the entire worktree. Binding a subtree below the root would be rejected by
  # corpus mount admission. The account home, installed Pi, and extension code are unchanged.
  mounts+=(--overlay-src "$root" --overlay-src "$layer" --ro-overlay "$root")
  unset PENNY_BENCH_DOCS_LAYER
fi
mounts+=(--chdir "$root" --ro-bind-data 3 "$root/AGENTS.md"
         --ro-bind-data 4 "$root/AGENTS.document.md" --ro-bind-data 5 "$root/AGENTS.graph.md")
args=()
if [[ $arm == document ]]; then
  # Remove the project provider (including its commands) for discovery in child
  # processes as well. Pi's own denylist also applies to dynamic tool registration.
  mounts+=(--tmpfs "$kb" --remount-ro "$kb")
  args+=(--exclude-tools 'knowledge_base_*')
fi
read -r session_id </proc/sys/kernel/random/uuid
# The optional measured mode keeps normal TUI tools/approvals. Hide prior answers
# and coordinator keys from ordinary filesystem discovery in both arms.
if [[ -v PENNY_BENCH_MODEL || -v PENNY_BENCH_OBSERVER || -v PENNY_BENCH_RECEIPT ]]; then
  [[ $# == 2 && ${PENNY_BENCH_MODEL:-} =~ ^[[:alnum:]_.-]+/[[:alnum:]_.:+-]+$ ]] || fail 'benchmark needs an exact provider/model and public question'
  [[ ${PENNY_BENCH_OBSERVER:-} == /tmp/*/observer.mjs && $(realpath -e -- "$PENNY_BENCH_OBSERVER") == "$PENNY_BENCH_OBSERVER" && -f $PENNY_BENCH_OBSERVER && -O $PENNY_BENCH_OBSERVER ]] || fail 'benchmark needs the private observer copy'
  [[ ${PENNY_BENCH_ROOT_SHA:-} =~ ^[0-9a-f]{64}$ && ${PENNY_BENCH_PROMPT_SHA:-} =~ ^[0-9a-f]{64}$ && ${PENNY_BENCH_RECEIPT:-} == /tmp/*/receipt.json ]] || fail 'missing benchmark receipt inputs'
  [[ -d research && ! -L research ]] || fail 'expected the local research directory'
  mounts+=(--tmpfs "$root/research" --remount-ro "$root/research")
  for coordinator in /tmp/penny-bench-run-*; do
    [[ -d $coordinator && ! -L $coordinator && -O $coordinator ]] || continue
    mounts+=(--tmpfs "$coordinator" --remount-ro "$coordinator")
  done
  args+=(--model "$PENNY_BENCH_MODEL" -e "$PENNY_BENCH_OBSERVER")
  export PENNY_BENCH_SESSION_ID=$session_id PENNY_BENCH_ARM=$arm
fi
printf 'Native Pi %s arm | session %s | input %s\n' "$arm" "$session_id" "$(sha256sum "AGENTS.$arm.md")" >&2
if [[ $# == 1 ]]; then
  printf 'No initial question supplied. Type your question in Pi and press Enter.\n' >&2
fi
# A positional question is native TUI input, not piped stdin or a print-mode call.
exec bash "$(dirname "$(realpath -- "$0")")/native-view.sh" rw "${mounts[@]}" -- "$pi" --session-id "$session_id" "${model_args[@]}" "${args[@]}" "${initial[@]}"
