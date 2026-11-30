#!/usr/bin/env bash
# Internal to trial.mjs: build and interrupt the real adapter with a simulated provider.
# stdin is the already-validated trial metadata to publish with the original fixture.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")/.." && pwd -P)
[[ $# == 0 && $(realpath -- "$here/results") == "$here/results" && -d $here/results ]]
node_bin=${RECOVERY_NODE:-$(type -P node)}
[[ $node_bin == /* && -x $node_bin ]]
tmp=$(mktemp -d)
stage=''
trap 'rm -rf -- "$tmp"; if [[ -n $stage ]]; then rm -rf -- "$stage"; fi' EXIT
head -c 32769 >"$tmp/trial.json"
[[ $(wc -c <"$tmp/trial.json") -le 32768 ]]
"$node_bin" -e 'JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"))' "$tmp/trial.json" 2>/dev/null
mkdir "$tmp/results" "$tmp/home" "$tmp/agent"
# Independent of both the evaluator entry and the operator's Pi configuration.
cat >"$tmp/agent/models.json" <<'JSON'
{"providers":{"recovery-fixture":{"baseUrl":"http://127.0.0.1:1/v1","api":"openai-completions","apiKey":"fixture","models":[{"id":"synthetic-recovery-v1","reasoning":true,"compat":{"supportsReasoningEffort":true}}]}}}
JSON
cli() {
  bwrap --ro-bind / / --unshare-net --bind "$tmp" "$tmp" --bind "$tmp/results" "$here/results" -- \
    env -i PATH="$PATH" HOME="$tmp/home" PI_CODING_AGENT_DIR="$tmp/agent" PI_OFFLINE=1 \
    REHEARSAL_CALLS="$tmp/calls" REHEARSAL_INTERRUPT="$interrupt" \
    "$node_bin" --import "$here/recovery/mock-transport.mjs" "$here/run.mjs" "$@"
}
interrupt=yes; rc=0
cli run --roster "$here/recovery/fixture-roster.json" --models fixture --families worker-effort --levels low --repeats 6 \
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
stage=$(mktemp -d "$here/results/.recovery-preparing-XXXXXXXX")
cp -R -- "$tmp/original/." "$stage/"
cp -- "$tmp/trial.json" "$stage/trial.json"
printf '%s\n' 'Synthetic recovery exercise; the adapter responses were simulated. Not model scores. Do not actually resume this fixture.' >"$stage/SYNTHETIC.txt"
mv -T --no-clobber -- "$stage" "$here/results/$id"
[[ ! -e $stage ]]
printf '%s\n' "$id"
