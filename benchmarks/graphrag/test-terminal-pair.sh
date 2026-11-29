#!/usr/bin/env bash
# Linux integration check: installed pi, isolated HOME, native TTY, no network or model.
set -euo pipefail
launcher=$(realpath "$(dirname "$0")/terminal-pair.sh")
pi=$(type -P pi)
tmp=$(mktemp -d)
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
  model.setResponses([
    fauxAssistantMessage(fauxToolCall('read', {path:'absent.md'}), {stopReason:'toolUse'}),
    fauxAssistantMessage(fauxToolCall('read', {path:'AGENTS.md'}), {stopReason:'toolUse'}),
    context => {
      const results = context.messages.filter(m => m.role === 'toolResult');
      return fauxAssistantMessage(results.length === 2 && results[0].isError && !results[1].isError
        ? 'Recovered: ' + results[1].content[0].text.trim() : 'Unexpected tool transcript');
    },
  ]);
  let receipt;
  pi.on('session_start', (_event, ctx) => {
    receipt = {mode:ctx.mode, ui:ctx.hasUI, tools:pi.getActiveTools().sort(), cwd:ctx.cwd,
      trusted:ctx.isProjectTrusted(), roots:ctx.getSystemPrompt().match(/(?:GRAPH|DOCUMENT|HOST)_ROOT_ONLY/g) || []};
  });
  pi.on('agent_end', (event, ctx) => {
    const last = event.messages.at(-1);
    const first = event.messages.find(m => m.role === 'user');
    writeFileSync(process.env.RECEIPT, JSON.stringify({...receipt,
      question: typeof first?.content === 'string' ? first.content : first?.content.find(b => b.type === 'text')?.text,
      answer:last?.role === 'assistant' ? last.content.find(b => b.type === 'text')?.text : null}));
    setTimeout(() => ctx.shutdown(), 50);
  });
}
TS
for arm in document graph; do
  printf -v cmd 'bash %q %q %q' "$launcher" "$arm" 'Read the public fixture.'
  env -i PATH="$(dirname "$pi"):$PATH" TERM=xterm-256color HOME="$tmp/home" \
    PI_CODING_AGENT_DIR="$tmp/agent" PI_OFFLINE=1 PROJECT_ROOT="$PWD" RECEIPT="$tmp/$arm.json" \
    timeout 30 bwrap --dev-bind / / --unshare-net -- script -qec "$cmd" /dev/null \
      </dev/null >"$tmp/$arm.tty" || { tail -c 2000 "$tmp/$arm.tty" >&2; exit 1; }
done
python3 - "$tmp" "$PWD" <<'PY'
import json, pathlib, sys
base = pathlib.Path(sys.argv[1]); active = {}
for arm in ('document', 'graph'):
    r = json.loads((base / (arm + '.json')).read_text())
    assert r['mode'] == 'tui' and r['ui'] and r['trusted'] and r['cwd'] == sys.argv[2], r
    assert r['roots'] == [arm.upper() + '_ROOT_ONLY'], r
    assert r['question'] == 'Read the public fixture.', r
    assert r['answer'] == 'Recovered: ' + r['roots'][0], r
    active[arm] = set(r['tools'])
assert 'knowledge_base_read' in active['graph'] and 'read' in active['document'], active
assert active['graph'] - {'knowledge_base_read'} == active['document'], active
assert 'knowledge_base_read' not in active['document'], active
PY
grep -qx HOST_ROOT_ONLY AGENTS.md
grep -qx DOCUMENT_ROOT_ONLY AGENTS.document.md
grep -qx GRAPH_ROOT_ONLY AGENTS.graph.md
printf 'PASS: installed Pi TUI, selected root once, same non-KB tools, native tool error/recovery/final answer, no shared root changes\n'
