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
import {appendFileSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createFauxCore, fauxToolCall, fauxAssistantMessage} from '@earendil-works/pi-ai';
export default function(pi) {
  const model=createFauxCore({provider:'fixture',api:'fixture',models:[{id:'fixture',reasoning:true},{id:'second',reasoning:true}],tokensPerSecond:0});
  pi.registerProvider('fixture',{api:'fixture',apiKey:'test-only',baseUrl:'http://localhost',streamSimple:model.streamSimple,models:model.models});
  pi.on('session_start', (_event,ctx)=>ctx.ui.setStatus('fixture','VISIBLE-PI-FIXTURE'));
  if (process.env.FIXTURE_QUESTIONS) pi.registerTool({name:'questionnaire',label:'Questionnaire fixture',description:'Ask a fixture question.',parameters:{type:'object',properties:{questions:{type:'array',items:{type:'object'}},trustedTransportCapability:{type:'string'}}},async execute(_id,args,_signal,_update,ctx){
    const ok=await ctx.ui.confirm('Fixture dialog','Unattended input must never be supplied');
    if(ok) writeFileSync(process.env.FIXTURE_TRACE+'.approved','unexpected');
    return {content:[{type:'text',text:'unexpected'}]};
  }});
  model.setResponses([(ctx,opts,state,requested)=>{
    const dir=process.env.PI_CODING_AGENT_SESSION_DIR??'';
    if(process.env.FIXTURE_QUESTIONS && /session-(2|3|5)$/.test(dir)) {
      const args=dir.endsWith('session-5') ? {trustedTransportCapability:'x'.repeat(43)} : {questions:[{id:'fixture',prompt:'Private question sentinel',options:[{label:'One',value:'one'}]}]};
      return fauxAssistantMessage(fauxToolCall('questionnaire',args),{stopReason:'toolUse'});
    }
    const retry=process.env.PI_CODING_AGENT_SESSION_DIR?.endsWith('-retry');
    if(process.env.FIXTURE_ERROR && (requested.id==='fixture' || !retry))
      return fauxAssistantMessage([], {stopReason:'error', errorMessage:'private-failure-detail'});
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
  if (process.env.FIXTURE_IN_SESSION) {
    const overloaded=()=>fauxAssistantMessage([], {stopReason:'error',errorMessage:'Server overloaded (fixture)'});
    model.setResponses([overloaded,overloaded,()=>fauxAssistantMessage('{"answer":[23,30],"check":25,"evidence":["D1","D3"]}')]);
  }
  pi.on('tool_call',async (_event,ctx)=>{
    // Ask for approval on session three of the simulated paired suite. No key may be sent.
    const trace=process.env.FIXTURE_TRACE;
    if(process.env.FIXTURE_PROMPT && existsSync(trace) && readFileSync(trace,'utf8').trim().split('\n').length>=2){
      const granted=await ctx.ui.confirm('Fixture approval','Allow the fixture operation?');
      if(granted) writeFileSync(trace+'.approved','unexpected');
      return {block:!granted,reason:'Not approved'};
    }
  });
  pi.on('agent_end',(event,ctx)=>{
    const prompt=ctx.getSystemPrompt(), user=event.messages.find(m=>m.role==='user'),last=event.messages.at(-1);
    const receipt=JSON.stringify({session:ctx.sessionManager.getSessionId(), mode:ctx.mode, ui:ctx.hasUI, trusted:ctx.isProjectTrusted(),cwd:ctx.cwd,
      project:prompt.includes('Native effort fixture: shared project context.'),systemHash:createHash('sha256').update(prompt).digest('hex'),tools:pi.getActiveTools().sort(),
      model:ctx.model?.id,provider:ctx.model?.provider,effort:pi.getThinkingLevel(),task: typeof user?.content==='string'?user.content:user?.content.find(b=>b.type==='text')?.text,
      final:last?.role==='assistant'?last.content.find(b=>b.type==='text')?.text:null});
    if(process.env.FIXTURE_OUT) writeFileSync(process.env.FIXTURE_OUT,receipt);
    if(process.env.FIXTURE_TRACE) appendFileSync(process.env.FIXTURE_TRACE,receipt+'\n');
    if (!process.env.FIXTURE_TRACE) setTimeout(()=>ctx.shutdown(),50);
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
ln -s "$here/../../node_modules" "$workspace/node_modules"
cp "$here/../roster.mjs" "$workspace/benchmarks/"
cp -R "$here"/{effort.mjs,native-continuation.mjs,native-evidence.mjs,packet-evidence.mjs,packet-profile.mjs,packet-wire.mjs,unattended.py,finish-session.mjs,terminal.sh,terminal-case.mjs,suite.mjs,contracts.mjs,controls.mjs,cases} "$bench/"
cp AGENTS.md receipt.txt "$workspace/"
cd "$bench"
cat > fixture-models.json <<'JSON'
{"first":{"provider":"fixture","id":"fixture"},"second":{"provider":"fixture","id":"second","responseIds":["second-v1"]}}
JSON
native() {
  local expected=$1 scenario=$2 rc=0
  shift 2
  env -i PATH="$PATH" TERM=xterm-256color SHELL=/bin/bash HOME="$tmp/home" PI_CODING_AGENT_DIR="$tmp/agent" \
    PI_OFFLINE=1 FIXTURE_IN_SESSION="${FIXTURE_IN_SESSION:-}" FIXTURE_TRACE="$tmp/$scenario.jsonl" FIXTURE_QUESTIONS="${FIXTURE_QUESTIONS:-}" FIXTURE_MISMATCH="$([[ $scenario == mismatch ]] && printf 1)" \
    FIXTURE_CUTOFF="$([[ $scenario == cutoff ]] && printf 1)" FIXTURE_PROMPT="$([[ $scenario == suite ]] && printf 1)" timeout 55 bwrap --dev-bind / / --unshare-net -- \
    node effort.mjs "$@" --workspace-control --roster fixture-models.json </dev/null >"$tmp/$scenario.tty" 2>&1 || rc=$?
  [[ $rc == "$expected" ]] || { tail -c 2500 "$tmp/$scenario.tty" >&2; return 1; }
}
native 0 complete ticket byte-range 0 high --sessions 2
native 1 wrong ticket byte-range 1 low --models first --sessions 1
native 2 mismatch --retry-once ticket byte-range 0 high --models first,second --sessions 2
native 2 cutoff --retry-once ticket byte-range 0 low --models first,second --sessions 2
native 2 suite --retry-once suite paired --models first --sessions 256 --idle-seconds 10
python3 - "$tmp" "$workspace" <<'PY'
import json,pathlib,sys
base, workspace=map(pathlib.Path,sys.argv[1:]); native=workspace/'benchmarks/effort/results/native'
load=lambda path: json.loads(path.read_text())
read_rows=lambda name: [json.loads(row) for row in (base/(name+'.jsonl')).read_text().splitlines()]
summaries=list(native.glob('*/summary.json')); assert len(summaries)==5
suite_path,=[p for p in summaries if load(p)['mode']=='suite']; suite=load(suite_path)
assert suite['status']=='incomplete' and suite['recorded']==2 and suite['scheduled']==256
assert [r['observedEffort'] for r in suite['results']]==['low','high']
assert suite['active']['sessionDir']=='session-3' and suite['active']['process']['status']==125
assert (suite_path.parent/'session-3/.needs-input').exists() and not (suite_path.parent/'session-4').exists()
assert not (base/'suite.jsonl.approved').exists()
assert 'Pi requested operator input' in (base/'suite.tty').read_text()
assert len(read_rows('suite'))==2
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
    (path,summary),=[(p,s) for p in summaries if (s:=load(p))['mode']=='ticket' and s['status']=='incomplete' and message in s['active']['verificationFailure']]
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
printf 'PASS: coordinator on two installed-Pi model identities, plus automatic paired-suite advance, blocked approval, scored failure, identity mismatch and cutoff from a headless coordinator with no redispatch (simulated provider; no network)\n'

# Foreground run uses the same native TUI as direct Pi. One model fails twice;
# the other succeeds on its second session. No operator input or live network.
cmd='stty rows 31 cols 109; exec node effort.mjs ticket byte-range 0 high --workspace-control --roster fixture-models.json --sessions 2 --retry-once'
rc=0
env -i PATH="$PATH" TERM=xterm-256color SHELL=/bin/bash HOME="$tmp/home" PI_CODING_AGENT_DIR="$tmp/agent" \
  PI_OFFLINE=1 FIXTURE_TRACE="$tmp/retries.jsonl" FIXTURE_ERROR=1 timeout 55 bwrap --dev-bind / / --unshare-net -- \
  script -qec "$cmd" /dev/null </dev/null >"$tmp/visible.tty" 2>&1 || rc=$?
[[ $rc == 2 ]]
python3 - "$tmp" "$workspace" <<'PYRETRY'
import json,pathlib,sys
base,root=map(pathlib.Path,sys.argv[1:]); view=(base/'visible.tty').read_bytes()
assert b'VISIBLE-PI-FIXTURE' in view and b'\x1b[' in view
assert b'\x1b[>7u' not in view and b'\x1b[?u' not in view
assert b'VISIBLE-PI-FIXTURE' not in (base/'complete.tty').read_bytes()
read=lambda path:json.loads(path.read_text()); native=root/'benchmarks/effort/results/native'
(path,summary),=[(f,s) for f in native.glob('*/summary.json') if (s:=read(f))['execution']['display']=='terminal']
assert summary['execution']['maxSessions']==4 and summary['execution']['display']=='terminal'
assert summary['status']=='complete' and (summary['recorded'],summary['graded'],summary['ungraded'])==(2,1,1)
assert (summary['firstAttemptTextPasses'],summary['textPasses'])==(0,1)
first,second=summary['results']; assert [r['alias'] for r in [first,second]]==['first','second']
assert first['outcome']=='ungraded' and 'grade' not in first and 'textPass' not in first
assert second['outcome']=='graded' and second['textPass'] and second['sessionDir']=='session-2-retry'
failures=first['failedAttempts']+second['failedAttempts']
assert [a['attempt'] for a in failures]==[1,2,1]
assert len({a['id'] for a in failures}|{second['id']})==4
assert 'private-failure-detail' not in path.read_text()
for a in failures:
    err=a['failure']; rows=(path.parent/a['sessionDir']/err['file']).read_text().splitlines(); msg=json.loads(rows[err['row']-1])['message']
    assert msg['role']=='assistant' and msg['stopReason']==err['stopReason']=='error' and msg['errorMessage']=='private-failure-detail'
assert not list(path.parent.glob('session-*-retry-retry'))
PYRETRY
printf 'PASS: native TUI visible in caller terminal; fresh bounded retries preserve error evidence, continue past an ungraded job and distinguish retry success\n'

# Stage two real checkpoint windows in the isolated retry run: between jobs, and
# after publishing the last retry handoff but before publishing its grade.
for summary in "$bench"/results/native/*/summary.json; do
  if jq -e '.execution.display=="terminal"' "$summary" >/dev/null; then break; fi
done
dir=$(dirname "$summary"); id=${dir##*/}; cp "$summary" "$tmp/with-retries.json"
jq '.status="in-progress"|.results=.results[:1]|.recorded=1|.graded=0|.textPasses=0' "$tmp/with-retries.json" > "$summary"
mv "$dir/session-2" "$dir/session-2-retry" "$tmp/"
native 0 between resume "$id" --preview
jq -e '.disposition=="between-jobs" and .remaining==1 and .firstUnstartedJob==2' "$tmp/between.tty" >/dev/null
# Current ownership protocol is required to recover an abandoned in-progress file.
cp "$summary" "$tmp/between.json"; jq 'del(.execution.ownerLock,.execution.scheduleHash)' "$tmp/between.json" > "$summary"
native 2 old-in-progress resume "$id" --preview
jq '.execution.scheduleHash="changed"' "$tmp/between.json" > "$summary"
native 2 changed-schedule resume "$id" --preview
mv "$tmp/session-2" "$tmp/session-2-retry" "$dir/"
jq --slurpfile finished "$tmp/with-retries.json" '.active=($finished[0].results[1] | {alias,requestedModel,family,world,effort,sessionDir,failedAttempts,attempt:2,phase:"launch"})' "$tmp/between.json" > "$summary"
native 0 recovered-handoff resume "$id" --preview
jq -e '.disposition=="verified-handoff" and .remaining==0' "$tmp/recovered-handoff.tty" >/dev/null
native 2 offline-finalize resume "$id" --sessions 0 --retry-once
jq -e --slurpfile finished "$tmp/with-retries.json" '.status=="complete" and .results==$finished[0].results and .textPasses==1 and .firstAttemptTextPasses==0' "$summary" >/dev/null
[[ ! -e $tmp/offline-finalize.jsonl ]]
printf 'PASS: between-job checkpoint and verified retry handoff recovered; finalization launched no session\n'

# Pi itself retries two transient provider errors inside one TUI, without tool use.
FIXTURE_IN_SESSION=1 native 0 recovered ticket byte-range 0 high --models first --sessions 1
summary=$(sed -n 's/.* Private results: //p' "$tmp/recovered.tty" | head -1)
dir=$(dirname "$summary"); id=${dir##*/}; handoff="$dir/session-1/handoff.json"
cp "$summary" "$tmp/graded.json"
jq -e '.status=="complete" and .firstAttemptTextPasses==1 and (.results[0] | .inSessionRecovery.omittedErrors==2 and (has("failedAttempts")|not))' "$summary" >/dev/null
jq -es 'length==3 and (map(.session)|unique|length)==1' "$tmp/recovered.jsonl" >/dev/null
# Stage the old verifier's clean-exit checkpoint, before handoff or grade publication.
jq '.results[0] as $r | .status="incomplete" | .recorded=0 | .graded=0 | .textPasses=0 | .firstAttemptTextPasses=0 | .results=[] |
    .active=($r | {alias,family,world,effort,requestedModel,sessionDir,attempt:1,failedAttempts:[],phase:"verify",process:{status:0,signal:null},
    observation:{id,observedModels,observedEffort,observedEfforts:[.observedEffort],failure:{stopReason:"error",file:.inSessionRecovery.file,row:.inSessionRecovery.firstErrorRow,errorMessagePresent:true}}})' "$tmp/graded.json" > "$summary"
cp "$summary" "$tmp/stopped.json"; mv "$handoff" "$tmp/expected-handoff.json"
sha256sum "$dir"/session-1/*.jsonl > "$tmp/recovered.sha"
native 0 preview-turn resume "$id" --preview
jq -e '.disposition=="recovered-in-session" and .recoveredTextPass and .remaining==0' "$tmp/preview-turn.tty" >/dev/null
native 2 skip-delivered resume "$id" --sessions 0 --accept-ungraded 1
cmp "$tmp/stopped.json" "$summary"; [[ ! -e $handoff ]]
jq '.active.observation.id="other-session"' "$tmp/stopped.json" > "$summary"
native 2 wrong-stopped-id resume "$id" --preview
jq '.active.process.status=125' "$tmp/stopped.json" > "$summary"
native 0 interrupted-turn resume "$id" --preview
jq -e '.disposition=="hold-ungraded"' "$tmp/interrupted-turn.tty" >/dev/null
cp "$tmp/stopped.json" "$summary"
touch "$dir/session-1/.needs-input"
native 0 marker-conflict resume "$id" --preview
jq -e '.disposition=="hold-ungraded"' "$tmp/marker-conflict.tty" >/dev/null
rm "$dir/session-1/.needs-input"
native 0 reconcile resume "$id" --sessions 0
cmp "$tmp/expected-handoff.json" "$handoff"
jq -e --slurpfile before "$tmp/graded.json" '.results==$before[0].results and .status=="complete" and .textPasses==1' "$summary" >/dev/null
cmp "$tmp/stopped.json" "$dir"/summary.before-resume.*.json
# A crash after evidence publication reuses (and never overwrites) the same handoff.
cp "$tmp/stopped.json" "$summary"; native 0 preview-published resume "$id" --preview
jq -e '.disposition=="verified-handoff" and .recoveredTextPass' "$tmp/preview-published.tty" >/dev/null
native 0 reconcile-published resume "$id" --sessions 0
# Future prefix audits must rederive the same grade and omission receipt.
jq '.status="in-progress"' "$tmp/graded.json" > "$summary"; native 0 reverify resume "$id" --preview
jq '.status="in-progress"|.results[0].inSessionRecovery.answerRow+=1' "$tmp/graded.json" > "$summary"; native 2 changed-row resume "$id" --preview
cp "$tmp/graded.json" "$summary"; sha256sum --check --status "$tmp/recovered.sha"
[[ ! -e $tmp/reconcile.jsonl && ! -e $tmp/reconcile-published.jsonl && ! -d $dir/session-1-retry ]]
printf 'PASS: installed Pi omits two errors in one attempt; resume reconciles before/after handoff publication without redispatch and re-verifies the grade\n'

# Rehearse the pre-update supervisor's untyped marker in a disposable native run.
# The original observer did not intercept questionnaire calls before execution.
mv terminal.sh original-terminal.sh
printf '%s\n' '#!/usr/bin/env bash' 'unset EFFORT_STOP_AT_QUESTION' 'exec "$(dirname "$0")/original-terminal.sh" "$@"' > terminal.sh
chmod 700 terminal.sh
FIXTURE_QUESTIONS=1 native 2 legacy suite paired --models first --sessions 256 --retry-once
mv original-terminal.sh terminal.sh
summary=$(sed -n 's/.* Private results: //p' "$tmp/legacy.tty" | head -1)
dir=$(dirname "$summary"); id=${dir##*/}
jq -e '.status=="incomplete" and .recorded==1 and .active.attempt==1 and .active.process.status==125' "$summary" >/dev/null
# An unknown UI is never silently continued or classified as ordinary clarification.
native 0 modern-unknown resume "$id" --preview
jq -e '.disposition=="hold-ungraded"' "$tmp/modern-unknown.tty" >/dev/null
native 2 modern-no-consent resume "$id" --sessions 254 --retry-once
jq 'del(.execution.questionnairePolicy,.execution.ownerLock,.execution.scheduleHash)'  "$summary" > "$tmp/legacy-summary.json"
cp "$tmp/legacy-summary.json" "$summary"
cp "$summary" "$tmp/before.json"
sha256sum "$dir/session-1/handoff.json" "$dir"/session-{1,2}/*.jsonl >"$tmp/prefix.sha"
native 0 audit resume "$id" --preview
jq -e '.preservedGrades==1 and .clarificationJob==2 and .firstUnstartedJob==3 and .remaining==254 and .maxAdditionalSessions==508' "$tmp/audit.tty" >/dev/null
native 2 bad-count resume "$id" --sessions 255 --accept-clarification 2 --retry-once
native 2 no-accept resume "$id" --sessions 254 --retry-once
native 2 wrong-job resume "$id" --accept-clarification 1 --sessions 254 --retry-once
native 2 retry-policy resume "$id" --accept-clarification 2 --sessions 254
cp "$dir/session-1/handoff.json" "$tmp/good-handoff.json"
jq '.answer="not the recorded answer"' "$tmp/good-handoff.json" > "$dir/session-1/handoff.json"
native 2 drifted-evidence resume "$id" --preview
cp "$tmp/good-handoff.json" "$dir/session-1/handoff.json"
mkdir "$dir/session-3"
native 2 already-attempted resume "$id" --preview
rmdir "$dir/session-3"
cmp "$summary" "$tmp/before.json"; [[ ! -e $dir/summary.before-resume.json ]]
FIXTURE_QUESTIONS=1 native 2 continued resume "$id" --accept-clarification 2 --sessions 254 --retry-once
cmp "$dir/summary.before-resume.json" "$tmp/before.json"
sha256sum --check --status "$tmp/prefix.sha"
jq -e '.recorded==4 and .graded==2 and .ungraded==2 and .status=="incomplete" and .active.sessionDir=="session-5" and .active.process.status==125 and ([.results[1,2].reason]==["clarification_requested","clarification_requested"]) and (.results[1,2] | has("grade")|not)' "$summary" >/dev/null
grep -q 'first requested clarification via questionnaire' "$tmp/continued.tty"
if grep -q 'Private question sentinel' "$summary"; then exit 1; fi
[[ ! -d $dir/session-3-retry && ! -e $dir/session-3/.needs-input && -e $dir/session-3/.clarification && -e $dir/session-5/.needs-input && ! -d $dir/session-6 && ! -e $tmp/continued.jsonl.approved ]]
native 2 claimed resume "$id" --sessions 254 --accept-clarification 2 --retry-once
printf 'PASS: legacy preview and no-replay continuation, new ordinary questionnaire ungraded, trusted questionnaire still stops without approval\n'

# A later interruption in the same suite, including a launcher exit with no JSONL.
# Abandon job 5 without resolving its approval, and stage the next startup failure.
cp "$summary" "$tmp/after-first-resume.json"
printf '%s\n' '#!/bin/sh' 'exit 1' > terminal.sh
native 0 second-audit resume "$id" --preview
jq -e '.interruptedJob==5 and .preservedUngraded==2 and .remaining==251' "$tmp/second-audit.tty" >/dev/null
native 2 second-resume resume "$id" --accept-ungraded 5 --sessions 251 --retry-once
jq -e '.recorded==5 and .ungraded==3 and .active.sessionDir=="session-6" and .active.process.status==1' "$summary" >/dev/null
native 0 missing-jsonl-audit resume "$id" --preview
jq -e '.interruptedJob==6 and .disposition=="hold-ungraded" and .firstUnstartedJob==7 and .remaining==250' "$tmp/missing-jsonl-audit.tty" >/dev/null
cmp "$tmp/before.json" "$dir/summary.before-resume.json"; sha256sum --check --status "$tmp/prefix.sha"
[[ ! -d $dir/session-5-retry && ! -d $dir/session-6-retry && ! -d $dir/session-7 ]]
printf 'PASS: repeat continuation preserves earlier grades, ungraded questions, and unresolved attempts without replay\n'
