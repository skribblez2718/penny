#!/usr/bin/env bash
# Compare the actual installed TUI started directly and through the effort launcher.
# Faux provider responses are for interface verification, not model scores.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
pi=$(type -P pi)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp/home" "$tmp/agent/extensions" "$tmp/work"
cd "$tmp/work"
printf 'Native effort fixture: shared project context.\n' > AGENTS.md
printf 'Orchard ready\n' > receipt.txt
printf '%s\n' '{"defaultProjectTrust":"always","defaultProvider":"fixture","defaultModel":"fixture","defaultThinkingLevel":"low"}' >"$tmp/agent/settings.json"
if bash "$here/terminal.sh" fixture/fixture high </dev/null 2>"$tmp/refusal"; then exit 1; fi
grep -q 'requires a terminal' "$tmp/refusal"
cat >"$tmp/agent/extensions/fixture.ts" <<'TS'
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createFauxCore, fauxToolCall, fauxAssistantMessage} from '@earendil-works/pi-ai';
export default function(pi) {
  const model=createFauxCore({provider:'fixture',api:'fixture',models:[{id:'fixture',reasoning:true}],tokensPerSecond:0});
  pi.registerProvider('fixture',{api:'fixture',apiKey:'test-only',baseUrl:'http://localhost',streamSimple:model.streamSimple,models:model.models});
  model.setResponses([fauxAssistantMessage(fauxToolCall('read',{path:'receipt.txt'}),{stopReason:'toolUse'}),ctx=>{
    const result=ctx.messages.find(m=>m.role==='toolResult');
    return fauxAssistantMessage(result&&!result.isError?result.content[0].text.trim():'missing read');
  }]);
  pi.on('agent_end',(event,ctx)=>{
    const prompt=ctx.getSystemPrompt(), user=event.messages.find(m=>m.role==='user'),last=event.messages.at(-1);
    writeFileSync(process.env.FIXTURE_OUT, JSON.stringify({session:ctx.sessionManager.getSessionId(), mode:ctx.mode, ui:ctx.hasUI, trusted:ctx.isProjectTrusted(),cwd:ctx.cwd,
      project:prompt.includes('Native effort fixture: shared project context.'),systemHash:createHash('sha256').update(prompt).digest('hex'),tools:pi.getActiveTools().sort(),
      model:ctx.model?.id,provider:ctx.model?.provider,effort:pi.getThinkingLevel(),task: typeof user?.content==='string'?user.content:user?.content.find(b=>b.type==='text')?.text,
      final:last?.role==='assistant'?last.content.find(b=>b.type==='text')?.text:null}));
    setTimeout(()=>ctx.shutdown(),50);
  });
}
TS
question='Read receipt.txt and tell me what it says.'
for arm in direct explicit default; do
  if [[ $arm == direct ]]; then argv=("$pi" --provider fixture --model fixture --thinking high -- "$question");
  else lvl=high; [[ $arm != default ]] || lvl=default; argv=(bash "$here/terminal.sh" fixture/fixture "$lvl" "$question"); fi
  printf -v cmd '%q ' "${argv[@]}"
  env -i PATH="$PATH" TERM=xterm-256color SHELL=/bin/bash HOME="$tmp/home" PI_CODING_AGENT_DIR="$tmp/agent" \
    PI_OFFLINE=1 FIXTURE_OUT="$tmp/$arm.json" timeout 35 bwrap --dev-bind / / --unshare-net -- \
    script -qec "$cmd" /dev/null </dev/null >"$tmp/$arm.tty"
done
python3 - "$tmp" "$PWD" "$question" <<'PY'
import json,pathlib,sys
base=pathlib.Path(sys.argv[1]); rows=[json.loads((base/(n+'.json')).read_text()) for n in ('direct','explicit','default')]; ref=rows[0]
for index,r in enumerate(rows):
    assert r['mode']=='tui' and r['ui'] and r['trusted'] and r['project'] and r['cwd']==sys.argv[2],r
    assert r['systemHash']==ref['systemHash'] and r['tools']==ref['tools'] and 'read' in r['tools'],r
    assert r['provider']==r['model']=='fixture' and r['effort']==('low' if index==2 else 'high'),r
    assert r['task']==sys.argv[3] and r['final']=='Orchard ready',r
assert len({r['session'] for r in rows})==3
PY
printf 'PASS: installed interactive Pi, three fresh sessions, same native prompt/tools as direct pi, configured vs explicit effort, real read and final answer (simulated provider; no network)\n'
