#!/usr/bin/env bash
# Linux integration check: installed pi, isolated HOME, native TTY, no network or model.
set -euo pipefail
umask 077
launcher=$(realpath "$(dirname "$0")/terminal-pair.sh")
cohort=$(dirname "$launcher")/cohort.mjs
[[ $# == 0 || ($# == 1 && $1 == --cohort) ]] || exit 2
pi=$(type -P pi)
tmp=$(mktemp -d /tmp/penny-routing-test.XXXXXXXX)
trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp/home" "$tmp/agent/extensions" "$tmp/project/.pi/extensions/knowledge-base"
cd "$tmp/project"
git init -q
export PROJECT_ROOT="$PWD"
printf 'fixture system\n' >.pi/SYSTEM.md
printf 'HOST_ROOT_ONLY\n' >AGENTS.md
printf 'GRAPH_ROOT_ONLY\n' >AGENTS.graph.md
if bash "$launcher" document 2>"$tmp/missing"; then exit 1; fi
grep -q 'AGENTS.document.md' "$tmp/missing"
printf 'DOCUMENT_ROOT_ONLY\n' >AGENTS.document.md
layer=$tmp/layer
mkdir -m 700 "$layer"
mkdir -p "$layer/docs/agents" docs/agents
printf 'Frozen original\n' >"$layer/docs/agents/version.md"
printf 'Edited working tree\n' >docs/agents/version.md
# Refusal checks must work even if called from a trusted interactive parent.
if env PROJECT_ROOT="$PWD" bash "$launcher" graph </dev/null 2>"$tmp/notty"; then exit 1; fi
grep -q 'real terminal' "$tmp/notty"
printf '%s\n' '{"defaultProjectTrust":"always","defaultProvider":"fixture","defaultModel":"fixture"}' >"$tmp/agent/settings.json"
# A project KB fixture with no database binding. The graph case is a positive
# control: merely starting without the extension in either arm must not pass.
cat >.pi/extensions/knowledge-base/index.ts <<'TS'
export default function (pi) {
  pi.registerTool({ name: 'knowledge_base_read', label: 'KB fixture', description: 'KB fixture',
    parameters: { type: 'object', properties: {} }, execute() { throw Error('unexpected call'); } });
}
TS
cat >"$tmp/agent/extensions/observe.ts" <<'TS'
import { writeFileSync } from 'node:fs';
import { createFauxCore, fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
export default function (pi) {
  const model = createFauxCore({provider:'fixture', api:'fixture', models:[{id:'fixture'}], tokensPerSecond:0});
  pi.registerProvider('fixture', {api:'fixture', apiKey:'fixture', baseUrl:'http://localhost',
    streamSimple:model.streamSimple, models:model.models});
  const alternate = createFauxCore({provider:'fixture-alt', api:'fixture-alt',
    models:[{id:'family/model:latest'}], tokensPerSecond:0});
  pi.registerProvider('fixture-alt', {api:'fixture-alt', apiKey:'fixture', baseUrl:'http://localhost',
    streamSimple:alternate.streamSimple, models:alternate.models});
  const responses = [
    fauxAssistantMessage(fauxToolCall('read', {path:'absent.md'}), {stopReason:'toolUse'}),
    fauxAssistantMessage(fauxToolCall('read', {path:'AGENTS.md'}), {stopReason:'toolUse'}),
    fauxAssistantMessage(fauxToolCall('read', {path:'docs/agents/version.md'}), {stopReason:'toolUse'}),
    context => {
      const results = context.messages.filter(m => m.role === 'toolResult');
      return fauxAssistantMessage(results.length === 3 && results[0].isError &&
          !results[1].isError && !results[2].isError
        ? 'Recovered: ' + results[1].content[0].text.trim() + ' / ' + results[2].content[0].text.trim()
        : 'Unexpected tool transcript');
    },
  ];
  model.setResponses(responses);
  alternate.setResponses(responses);
  let receipt;
  pi.on('session_start', (_event, ctx) => {
    receipt = {mode:ctx.mode, ui:ctx.hasUI, tools:pi.getActiveTools().sort(), cwd:ctx.cwd,
      trusted:ctx.isProjectTrusted(), roots:ctx.getSystemPrompt().match(/(?:GRAPH|DOCUMENT|HOST)_ROOT_ONLY/g) || [],
      session:ctx.sessionManager.getSessionId()};
  });
  pi.on('agent_end', (event, ctx) => {
    const last = event.messages.at(-1);
    const users = event.messages.filter(m => m.role === 'user');
    const first = users[0];
    const path = process.env.RECEIPT || `${process.env.RECEIPT_DIR}/${receipt.session}.json`;
    writeFileSync(path, JSON.stringify({...receipt, userMessages:users.length,
      question: typeof first?.content === 'string' ? first.content : first?.content.find(b => b.type === 'text')?.text,
      answer:last?.role === 'assistant' ? last.content.find(b => b.type === 'text')?.text : null,
      provider:last?.provider, model:last?.model}));
    setTimeout(() => ctx.shutdown(), 50);
  });
}
TS
fixture_tty() {
  local transcript=$1 cmd=$2
  shift 2
  env -i PATH="$(dirname "$pi"):$PATH" TERM=xterm-256color HOME="$tmp/home" \
    PI_CODING_AGENT_DIR="$tmp/agent" PI_OFFLINE=1 PROJECT_ROOT="$PWD" \
    PENNY_BENCH_DOCS_LAYER="$layer" "$@" \
    timeout 30 bwrap --dev-bind / / --unshare-net -- script -qec "$cmd" /dev/null \
      </dev/null >"$transcript"
}
for arm in document graph; do
  printf -v cmd 'bash %q %q %q' "$launcher" "$arm" 'Read the public fixture.'
  fixture_tty "$tmp/$arm.tty" "$cmd" RECEIPT="$tmp/$arm.json" || { tail -c 2000 "$tmp/$arm.tty" >&2; exit 1; }
done
python3 - "$tmp" "$PWD" <<'PY'
import json, pathlib, sys
base = pathlib.Path(sys.argv[1]); active = {}
for arm in ('document', 'graph'):
    r = json.loads((base / (arm + '.json')).read_text())
    assert r['mode'] == 'tui' and r['ui'] and r['trusted'] and r['cwd'] == sys.argv[2], r
    assert r['roots'] == [arm.upper() + '_ROOT_ONLY'], r
    assert r['question'] == 'Read the public fixture.', r
    assert r['answer'] == 'Recovered: ' + r['roots'][0] + ' / Frozen original', r
    active[arm] = set(r['tools'])
assert 'knowledge_base_read' in active['graph'] and 'read' in active['document'], active
assert active['graph'] - {'knowledge_base_read'} == active['document'], active
assert 'knowledge_base_read' not in active['document'], active
PY
grep -qx HOST_ROOT_ONLY AGENTS.md
grep -qx DOCUMENT_ROOT_ONLY AGENTS.document.md
grep -qx GRAPH_ROOT_ONLY AGENTS.graph.md
grep -qx 'Edited working tree' docs/agents/version.md

# Refuse to use an archive as an arbitrary runtime or instruction overlay.
mkdir -p "$layer/.pi"
printf 'not an overlay input\n' >"$layer/.pi/SYSTEM.md"
printf -v cmd 'bash %q graph' "$launcher"
if PENNY_BENCH_DOCS_LAYER="$layer" timeout 10 script -qec "$cmd" /dev/null \
    </dev/null >"$tmp/conflicting-overlay.tty"; then exit 1; fi
grep -q 'snapshot layer may contain only' "$tmp/conflicting-overlay.tty"
printf 'PASS: installed Pi TUI, same non-KB tools and frozen original, native error/recovery/final answer, no working-tree change\n'
[[ ${1:-} == --cohort ]] || exit 0
rm -r -- "$layer/.pi" # Restore this disposable fixture after the negative case.

# Test the existing measured entry point separately. Only synthetic research/output exists here.
mkdir research
printf 'not visible in measured Pi\n' >research/control.txt
cat >"$tmp/observer.mjs" <<'JS'
import { existsSync, writeFileSync } from 'node:fs';
export default function (pi) {
  pi.on('session_start', (_event, ctx) => {
    writeFileSync(process.env.PENNY_BENCH_RECEIPT, JSON.stringify({
      arm: process.env.PENNY_BENCH_ARM, id: process.env.PENNY_BENCH_SESSION_ID,
      session: ctx.sessionManager.getSessionId(), provider: ctx.model?.provider, model: ctx.model?.id,
      hidden: !existsSync('research/control.txt')
    }));
  });
}
JS
root_sha=$(sha256sum AGENTS.graph.md | cut -d ' ' -f1)
question='Read the public fixture.'
prompt_sha=$(printf '%s' "$question" | sha256sum | cut -d ' ' -f1)
printf -v cmd 'bash %q graph %q' "$launcher" "$question"
fixture_tty "$tmp/measured.tty" "$cmd" RECEIPT="$tmp/measured.json" \
  PENNY_BENCH_MODEL=fixture/fixture PENNY_BENCH_OBSERVER="$tmp/observer.mjs" \
  PENNY_BENCH_RECEIPT="$tmp/receipt.json" PENNY_BENCH_ROOT_SHA="$root_sha" PENNY_BENCH_PROMPT_SHA="$prompt_sha" || {
    tail -c 2000 "$tmp/measured.tty" >&2; exit 1;
  }
python3 - "$tmp" <<'PY'
import json, pathlib, sys
base = pathlib.Path(sys.argv[1])
r = json.loads((base / 'receipt.json').read_text())
assert r == dict(arm='graph', id=r['session'], session=r['session'], provider='fixture', model='fixture', hidden=True), r
a = json.loads((base / 'measured.json').read_text())
assert a['session'] == r['session'] and a['answer'] == 'Recovered: GRAPH_ROOT_ONLY / Frozen original', a
PY
grep -qx 'not visible in measured Pi' research/control.txt
printf 'PASS: measured observer received native model, arm and session; synthetic research stayed hidden\n'

# Use a caller-relative roster in the disposable worktree. The alternate model is not Pi's default.
cat >'fixture roster.json' <<'JSON'
{
  "usual": {"provider":"fixture", "id":"fixture"},
  "alternate": {"provider":"fixture-alt", "id":"family/model:latest"}
}
JSON
mkdir "$tmp/cohort-receipts"
question='-- Read the public fixture; preserve $HOME and "quotes".'
printf -v cmd 'node %q --roster %q --sessions 2 -- %q' "$cohort" 'fixture roster.json' "$question"
if fixture_tty "$tmp/wrong-count.tty" "$cmd" RECEIPT_DIR="$tmp/cohort-receipts"; then exit 1; fi
grep -q 'Expected --sessions 4' "$tmp/wrong-count.tty"
if grep -q 'Launching ' "$tmp/wrong-count.tty"; then exit 1; fi
[[ -z $(find "$tmp/cohort-receipts" -type f -print -quit) ]]
printf -v cmd 'node %q --roster %q --graph-first --sessions 4 -- %q' "$cohort" 'fixture roster.json' "$question"
fixture_tty "$tmp/cohort.tty" "$cmd" RECEIPT_DIR="$tmp/cohort-receipts" || { tail -c 2000 "$tmp/cohort.tty" >&2; exit 1; }
python3 - "$tmp" "$PWD" "$question" <<'PY'
import json, pathlib, re, sys
base = pathlib.Path(sys.argv[1]); transcript = (base / 'cohort.tty').read_text()
assert transcript.index('"sessions": 4') < transcript.index('Launching 1/4')
launches = re.findall(r'Launching (\d)/4: (\w+) \(([^)]+)\), (\w+)', transcript)
assert [index for index, *_ in launches] == ['1', '2', '3', '4'], launches
assert [arm for *_, arm in launches] == ['graph', 'document'] * 2, launches
pairs = [(alias, model) for _, alias, model, _ in launches]
assert pairs[::2] == pairs[1::2], pairs
assert dict(pairs) == {'usual': 'fixture/fixture', 'alternate': 'fixture-alt/family/model:latest'}, pairs
ids = re.findall(r'Native Pi (\w+) arm \| session ([\w-]+) \|', transcript)
assert len(ids) == len(set(session for _, session in ids)) == 4, ids
assert len(list((base / 'cohort-receipts').glob('*.json'))) == 4
for (_, _, model, arm), (native_arm, session) in zip(launches, ids):
    r = json.loads((base / 'cohort-receipts' / (session + '.json')).read_text())
    root = arm.upper() + '_ROOT_ONLY'
    assert r['mode'] == 'tui' and r['ui'] and r['trusted'] and r['cwd'] == sys.argv[2], r
    assert arm == native_arm and session == r['session'] and r['roots'] == [root], r
    assert r['provider'] + '/' + r['model'] == model and r['userMessages'] == 1 and r['question'] == sys.argv[3], r
    assert r['answer'] == 'Recovered: ' + root + ' / Frozen original', r
    assert ('knowledge_base_read' in r['tools']) == (arm == 'graph'), r
PY

if fixture_tty "$tmp/observer-conflict.tty" "$cmd" PENNY_BENCH_MODEL=fixture/fixture; then exit 1; fi
grep -q 'unset observer variables for a cohort' "$tmp/observer-conflict.tty"
if grep -q 'Launching ' "$tmp/observer-conflict.tty"; then exit 1; fi
# An early launcher failure must not dispatch the next arm or retry the first one.
mv -- AGENTS.document.md "$tmp/removed-root.md"
if fixture_tty "$tmp/stopped.tty" "$cmd" RECEIPT_DIR="$tmp/cohort-receipts"; then exit 1; fi
grep -Eq 'Stopped at (usual|alternate)/graph \(exit 2\); no retry or further launches' "$tmp/stopped.tty"
[[ $(grep -c 'Launching ' "$tmp/stopped.tty") == 1 ]]
[[ $(find "$tmp/cohort-receipts" -name '*.json' -type f | wc -l) == 4 ]]
printf 'PASS: four fresh cohort TUI sessions with matching inputs; stop without retry\n'
