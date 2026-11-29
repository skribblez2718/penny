#!/usr/bin/env bash
# Build and interrupt the real adapter runner in a private results mount. No live inference.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")/.." && pwd -P)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/results"
cli() {
  bwrap --dev-bind / / --unshare-net --bind "$tmp/results" "$here/results" -- \
    env REHEARSAL_CALLS="$tmp/calls" REHEARSAL_INTERRUPT="$interrupt" \
    node --import "$here/recovery/mock-transport.mjs" "$here/run.mjs" "$@"
}
interrupt=yes; rc=0
cli run --models qwen --families worker-effort --levels low --repeats 6 \
  --seed synthetic-native-recovery-v1 --confirm 12 >"$tmp/log" || rc=$?
[[ $rc == 78 && $(wc -l <"$tmp/calls") == 8 ]] || { echo 'Did not observe the scheduled interruption' >&2; exit 1; }
runs=("$tmp"/results/*); [[ ${#runs[@]} == 1 ]]; id=${runs[0]##*/}
expected='7/12 scheduled cells have completed responses with reproducible grades. No model calls.'
[[ $(cli audit "$id") == "$expected" ]]
cp -R -- "${runs[0]}" "$tmp/original"
# Check the command and all twelve outcomes by executing resume on the disposable copy only.
: >"$tmp/calls"; interrupt=no; rc=0
cli resume "$id" --confirm 12 >>"$tmp/log" 2>&1 || rc=$?
[[ $rc == 2 && $(wc -l <"$tmp/calls") == 4 && $(cli audit "$id") == "${expected/7\/12/11\/12}" ]]
for file in "$tmp/original/cells"/*; do cmp "$file" "${runs[0]}/cells/${file##*/}"; done
[[ ! -e ${runs[0]}/cells/000008.json ]]
for n in 09 10 11 12; do [[ -f ${runs[0]}/cells/0000$n.json ]]; done
# An existing run, including an earlier exercise, is never repaired or overwritten.
mkdir -m 700 "$here/results/$id"
cp -R "$tmp/original/." "$here/results/$id/"
printf '%s\n' 'Synthetic recovery exercise; the adapter responses were simulated. Not model scores. Do not actually resume this fixture.' >"$here/results/$id/SYNTHETIC.txt"
printf '%s\n' "$id"
