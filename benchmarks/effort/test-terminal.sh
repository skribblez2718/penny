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
import {appendFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createFauxCore, fauxToolCall, fauxAssistantMessage} from '@earendil-works/pi-ai';
export default function(pi) {
  const model=createFauxCore({provider:'fixture',api:'fixture',models:[{id:'fixture',reasoning:true},{id:'second',reasoning:true}],tokensPerSecond:0});
  pi.registerProvider('fixture',{api:'fixture',apiKey:'test-only',baseUrl:'http://localhost',streamSimple:model.streamSimple,models:model.models});
  model.setResponses([(ctx,opts,state,requested)=>{
    const reply=fauxAssistantMessage(fauxToolCall('read',{path:'receipt.txt'}),{stopReason:'toolUse'});
    if(process.env.FIXTURE_MISMATCH && requested.id==='fixture') reply.responseModel='unexpected';
    return reply;
  },(ctx,opts,state,requested)=>{
    const result=ctx.messages.find(m=>m.role==='toolResult');
    const answer=process.env.FIXTURE_TRACE ? '{"answer":[23,30],"check":25,"evidence":["D1","D3"]}' : result?.content[0].text.trim();
    const reply=fauxAssistantMessage(result&&!result.isError?answer:'missing read');
    if(requested.id==='second') reply.responseModel='second-v1';
    if(process.env.FIXTURE_CUTOFF) reply.stopReason='length';
    return reply;
  }]);
  pi.on('agent_end',(event,ctx)=>{
    const prompt=ctx.getSystemPrompt(), user=event.messages.find(m=>m.role==='user'),last=event.messages.at(-1);
    const receipt=JSON.stringify({session:ctx.sessionManager.getSessionId(), mode:ctx.mode, ui:ctx.hasUI, trusted:ctx.isProjectTrusted(),cwd:ctx.cwd,
      project:prompt.includes('Native effort fixture: shared project context.'),systemHash:createHash('sha256').update(prompt).digest('hex'),tools:pi.getActiveTools().sort(),
      model:ctx.model?.id,provider:ctx.model?.provider,effort:pi.getThinkingLevel(),task: typeof user?.content==='string'?user.content:user?.content.find(b=>b.type==='text')?.text,
      final:last?.role==='assistant'?last.content.find(b=>b.type==='text')?.text:null});
    if(process.env.FIXTURE_OUT) writeFileSync(process.env.FIXTURE_OUT,receipt);
    if(process.env.FIXTURE_TRACE) appendFileSync(process.env.FIXTURE_TRACE,receipt+'\n');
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

# Exercise the coordinator itself in a disposable project with two requested models.
workspace="$tmp/native-work"
bench="$workspace/benchmarks/effort"
mkdir -p "$bench/results"
cp "$here/../roster.mjs" "$workspace/benchmarks/"
cp -R "$here"/{effort.mjs,terminal.sh,terminal-case.mjs,suite.mjs,contracts.mjs,controls.mjs,cases} "$bench/"
cp AGENTS.md receipt.txt "$workspace/"
cd "$bench"
cat > fixture-models.json <<'JSON'
{"first":{"provider":"fixture","id":"fixture"},"second":{"provider":"fixture","id":"second","responseIds":["second-v1"]}}
JSON
native() {
  local expected=$1 scenario=$2 cmd rc=0
  shift 2
  printf -v cmd '%q ' node effort.mjs --roster fixture-models.json "$@"
  env -i PATH="$PATH" TERM=xterm-256color SHELL=/bin/bash HOME="$tmp/home" PI_CODING_AGENT_DIR="$tmp/agent" \
    PI_OFFLINE=1 FIXTURE_TRACE="$tmp/$scenario.jsonl" FIXTURE_MISMATCH="$([[ $scenario == mismatch ]] && printf 1)" \
    FIXTURE_CUTOFF="$([[ $scenario == cutoff ]] && printf 1)" timeout 55 bwrap --dev-bind / / --unshare-net -- \
    script -qec "$cmd" /dev/null </dev/null >"$tmp/$scenario.tty" || rc=$?
  [[ $rc == "$expected" ]] || { tail -c 2500 "$tmp/$scenario.tty" >&2; return 1; }
}
native 0 complete ticket byte-range 0 high --sessions 2
native 1 wrong ticket byte-range 1 low --models first --sessions 1
native 2 mismatch ticket byte-range 0 high --models first,second --sessions 2
native 2 cutoff ticket byte-range 0 low --models first,second --sessions 2
python3 - "$tmp" "$workspace" <<'PY'
import json,pathlib,sys
base, workspace=map(pathlib.Path,sys.argv[1:]); native=workspace/'benchmarks/effort/results/native'
load=lambda path: json.loads(path.read_text())
read_rows=lambda name: [json.loads(row) for row in (base/(name+'.jsonl')).read_text().splitlines()]
summaries=list(native.glob('*/summary.json')); assert len(summaries)==4
by_status={}
for path in summaries:
    s=load(path); by_status[(s['status'],s['scheduled'],s['textPasses'])]=(path,s)
    assert path.parent.stat().st_mode & 0o777 == 0o700
path,complete=by_status['complete',2,2]; assert complete['recorded']==2 and complete['active'] is None
by_model={r['model']:r for r in read_rows('complete')}; assert set(by_model)=={'fixture','second'}
assert len({r['session'] for r in by_model.values()})==2
for job in complete['results']:
    model=job['requestedModel']['id']; receipt=by_model[model]; ev=path.parent/job['evidence']; handoff=load(ev)
    assert receipt['mode']=='tui' and receipt['ui'] and receipt['project'] and 'read' in receipt['tools'],receipt
    assert receipt['cwd']==str(workspace) and receipt['provider']=='fixture' and receipt['effort']=='high',receipt
    assert handoff['sessionId']==job['id']==receipt['session'] and handoff['answer']==receipt['final'],handoff
    assert handoff['requestedModel']==job['requestedModel'] and handoff['observedModels']==job['observedModels'],handoff
    assert all(m['provider']=='fixture' and m['id']==model for m in job['observedModels']),job
    assert bool([m for m in job['observedModels'] if m.get('responseModel')=='second-v1'])==(model=='second'),job
    assert ev.stat().st_mode & 0o777 == 0o600
    assert list(ev.parent.glob('*_'+job['id']+'.jsonl'))
_,wrong=by_status['complete',1,0]; assert wrong['recorded']==1 and not wrong['results'][0]['textPass']
for scenario in ('mismatch','cutoff'):
    message='Unexpected native assistant model identity' if scenario=='mismatch' else 'No completed first answer'
    assert message in (base/(scenario+'.tty')).read_text(errors='replace')
    (path,summary),=[(p,s) for p in summaries if (s:=load(p))['status']=='incomplete' and message in s['active']['verificationFailure']]
    assert summary['recorded']==0 and summary['scheduled']==2
    active=summary['active']; session=path.parent/active['sessionDir']
    dispatches=read_rows(scenario)
    assert len(dispatches)==1 and dispatches[0]['session']==active['observation']['id']
    assert list(session.glob('*.jsonl')) and not (session/'handoff.json').exists()
    assert not (path.parent/'session-2').exists()
    if scenario=='mismatch':
        assert active['requestedModel']['id']=='fixture' and active['alias']=='first'
        assert [m.get('responseModel') for m in active['observation']['observedModels']]==['unexpected',None]
PY
printf 'PASS: coordinator on two installed-Pi model identities, plus scored failure, mismatched tool-use reply and cutoff with no redispatch (simulated provider; no network)\n'
