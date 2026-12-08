#!/usr/bin/env bash
# One fresh interactive Pi session. Pi owns prompt assembly, tools, approvals and turns.
set -euo pipefail
fail() { printf 'effort-terminal: %s\n' "$*" >&2; exit 2; }
finish=()
packet=false
if [[ ${1:-} == --packet ]]; then
  [[ $# == 4 && -n ${PI_CODING_AGENT_SESSION_DIR:-} ]] || fail 'packet mode requires one task and a private session directory'
  here=$(dirname "$(realpath -- "$0")")
  # No executable discovery, MCP, built-ins, context files or inherited prompt
  # additions. Only the two fixed observers below run; neither exposes host data.
  finish=(--offline --no-approve --no-extensions --no-mcp --no-skills --no-themes
    --no-prompt-templates --no-context-files --no-builtin-tools --tools packet_lookup
    --system-prompt 'Solve the supplied packet.' --append-system-prompt 'No external lookup.'
    -e "$here/finish-session.mjs" -e "$here/packet-profile.mjs")
  packet=true
  shift
elif [[ ${1:-} == --auto-exit ]]; then
  [[ $# == 4 && -n ${PI_CODING_AGENT_SESSION_DIR:-} ]] || fail 'auto-exit requires a task and private session directory'
  finish=(-e "$(dirname "$(realpath -- "$0")")/finish-session.mjs")
  shift
fi
[[ $# == 2 || $# == 3 ]] || fail 'usage: terminal.sh PROVIDER/MODEL default|low|medium|high|xhigh ["public task"]'
[[ $1 =~ ^[[:alnum:]][[:alnum:]._-]*/[[:alnum:]@~][[:alnum:]._:@~/+-]*$ ]] || fail 'expected provider/model ID'
args=(--provider "${1%%/*}" --model "$1")
case $2 in
  default) ;; # Observe the normal configured level; do not substitute a benchmark default.
  low|medium|high|xhigh) args+=(--thinking "$2") ;;
  *) fail 'unknown effort' ;;
esac
if [[ $# == 3 ]]; then
  [[ $3 =~ [^[:space:]] && $3 != @* && $3 != '!'* && $3 != /* ]] || fail 'supply a public task, not an attachment or command; enter commands inside Pi'
  args+=(-- "$3")
fi
[[ -t 0 && -t 1 && -t 2 ]] || fail 'requires a terminal or PTY; no piped input or print-mode fallback'
[[ $EUID != 0 ]] || fail 'use the ordinary Pi account, not sudo'
pi=$(type -P pi) || fail 'installed pi executable not found'
if [[ $packet == true ]]; then
  export EFFORT_PROVIDER=${1%%/*} EFFORT_MODEL=${1#*/} EFFORT_LEVEL=$2
  cd /
fi
session_id=$(node -p "require('node:crypto').randomUUID()")
printf 'Native Pi session %s | requested %s, effort %s\n' "$session_id" "$1" "$2" >&2
exec "$pi" --session-id "$session_id" "${finish[@]}" "${args[@]}"
