#!/usr/bin/env bash
# One fresh interactive Pi session. Pi owns prompt assembly, tools, approvals and turns.
set -euo pipefail
fail() { printf 'effort-terminal: %s\n' "$*" >&2; exit 2; }
[[ $# == 2 || $# == 3 ]] || fail 'usage: terminal.sh PROVIDER/MODEL default|low|medium|high|xhigh ["public task"]'
[[ $1 =~ ^[[:alnum:]][[:alnum:]._-]*/[[:alnum:]][[:alnum:]._:/+-]*$ ]] || fail 'expected provider/model ID'
args=(--provider "${1%%/*}" --model "${1#*/}")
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
session_id=$(node -p "require('node:crypto').randomUUID()")
printf 'Native Pi session %s | requested %s, effort %s\n' "$session_id" "$1" "$2" >&2
exec "$pi" --session-id "$session_id" "${args[@]}"
