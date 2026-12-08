#!/usr/bin/env bash
# Only the temporary test account uses the simulated Ollama and shutdown observer.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd -P)
[[ $# == 0 || ( $# == 1 && ( $1 == --trial-only || $1 == --packet-only ) ) ]]
tmp=$(mktemp -d); trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp/work/benchmarks/effort/results" "$tmp/home" "$tmp/agent/extensions"
cp -R "$here"/{*.mjs,*.json,*.sh,unattended.py,README.md,cases,recovery} "$tmp/work/benchmarks/effort/"
cp "$here"/../{roster.mjs,models.json} "$tmp/work/benchmarks/"
ln -s "$here/../../node_modules" "$tmp/work/node_modules"
cat >"$tmp/agent/settings.json" <<'JSON'
{"defaultProjectTrust":"always"}
JSON
cat >"$tmp/agent/models.json" <<'JSON'
{"providers":{"ollama":{"baseUrl":"http://127.0.0.1:11434/v1","api":"openai-completions","apiKey":"fixture","models":[{"id":"qwen3.8:latest","name":"fixture","reasoning":true,"contextWindow":65536,"maxTokens":8192,"compat":{"supportsReasoningEffort":true},"thinkingLevelMap":{"low":"low","high":"high"}},{"id":"remote-fixture:cloud","reasoning":true}]},"hosted-fixture":{"baseUrl":"https://provider.invalid","api":"anthropic-messages","apiKey":"secret-sentinel-fixture","models":[{"id":"native-only","reasoning":true},{"id":"no-high","reasoning":true,"thinkingLevelMap":{"high":null}},{"id":"collapsed","reasoning":true,"thinkingLevelMap":{"low":"same","high":"same"}}]}}}
JSON
cat >"$tmp/agent/extensions/observer.ts" <<'TS'
import {writeFileSync} from 'node:fs';
export default function(pi){pi.on('agent_end',(event,ctx)=>{
 const last=event.messages.at(-1),final=last?.content.find(b=>b.type==='text')?.text;
 writeFileSync(process.env.TEST_RECEIPT,JSON.stringify({session:ctx.sessionManager.getSessionId(),mode:ctx.mode,effort:pi.getThinkingLevel(),final}));
 if (!process.env.NO_FIXTURE_EXIT) setTimeout(()=>ctx.shutdown(),50);
});}
TS
cat >"$tmp/server.mjs" <<'JS'
import http from 'node:http';import fs from 'node:fs';import process from 'node:process';
const dir=process.env.TMP_CASE,model='qwen3.8:latest';
http.createServer(async(req,res)=>{
 const chunks=[];for await(const chunk of req)chunks.push(chunk);const b=chunks.length?JSON.parse(Buffer.concat(chunks)):{};
 const tag={name:model,digest:(fs.existsSync(dir+'/drift')?'b':'a').repeat(64)};
 if(req.url.startsWith('/api/')){
   fs.appendFileSync(dir+'/metadata',req.url+'\n');
   if(req.headers.authorization){res.writeHead(400);return res.end();}
 }
 if(req.url==='/api/tags')return res.end(JSON.stringify({models:[tag]}));
 if(req.url==='/api/ps')return res.end(JSON.stringify({models:fs.existsSync(dir+'/resident')?[tag]:[]}));
 if(req.url==='/api/show'&&b.model===model)return res.end(JSON.stringify({details:{family:'fixture'}}));
 if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end();}
 fs.appendFileSync(dir+'/inference',b.reasoning_effort+'\n');
 fs.appendFileSync(dir+'/requested-models',b.model+'\n');
 const q=b.messages.find(m=>m.role==='user')?.content,id=JSON.stringify(q).match(/interrupted run ([0-9TZ:a-f-]+)/)?.[1];
 const read=b.messages.find(m=>m.role==='tool');
 let delta,stop;
 if(!id && fs.existsSync(dir+'/packet-test')) {
   const tools=(b.tools??[]).map(t=>t.function?.name);
   if(JSON.stringify(tools)!==JSON.stringify(['packet_lookup']) || JSON.stringify(b.messages).includes('PRIVATE-CANARY')) {res.writeHead(400);return res.end('profile mismatch');}
   fs.appendFileSync(dir+'/packet-wire', JSON.stringify({tools,effort:b.reasoning_effort,users:b.messages.filter(m=>m.role==='user').length})+'\n');
   let scenario=fs.readFileSync(dir+'/packet-test','utf8').trim();
   if(scenario==='mixed') {
     // This is a private test server, not a model tool. Read the fixture's
     // coordinator log to choose a deterministic fault for each attempt.
     const last=fs.readFileSync(dir+'/coordinator','utf8').split('\n').filter(l=>l.startsWith('[')).at(-1)??'';
     const job=Number(last.match(/^\[(\d+)\//)?.[1]);
     scenario=job===1?'loop':job===2?'cutoff':job===3?(last.endsWith('[retry]')?'lookup':'outage'):'auth';
   }
   if(scenario==='outage' || (scenario==='recovered' && !read && !fs.existsSync(dir+'/overloaded-once') && (fs.writeFileSync(dir+'/overloaded-once',''),true))) { res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({error:{message:'Server overloaded',type:'server_error'}})); }
   if(scenario==='auth') { res.writeHead(401,{'Content-Type':'application/json'});return res.end(JSON.stringify({error:{message:'Invalid API key'}})); }
   if(scenario==='wrong' || scenario==='cutoff') {stop=scenario==='cutoff'?'length':'stop';delta={role:'assistant',content:'Incorrect answer'};}
   else if(!read || scenario==='loop') {
     const name=scenario==='unknown'?'read':'packet_lookup';
     delta={role:'assistant',tool_calls:[{index:0,id:'lookup_'+b.messages.length,type:'function',function:{name,arguments:name==='read'?JSON.stringify({path:dir+'/work/benchmarks/effort/results/private-canary'}):'{}'}}]};stop='tool_calls';
   } else {stop='stop';delta={role:'assistant',content:JSON.stringify({answer:[23,30],check:25,evidence:['D2','D3']})};}
 }
 else if(!id){stop=fs.existsSync(dir+'/cutoff')?'length':'stop';delta={role:'assistant',content:JSON.stringify({answer:[23,30],check:25,evidence:['D1','D3']})};}
 else if(!read){stop='tool_calls';delta={role:'assistant',tool_calls:[{index:0,id:'call_read',type:'function',function:{name:'read',arguments:JSON.stringify({path:`benchmarks/effort/results/${id}/cells/000008.started`})}}]};}
 else{stop='stop';delta={role:'assistant',content:/\d{4}-\d\d-\d\dT/.test(JSON.stringify(read.content))?`Audit: node run.mjs audit ${id}\nResume: node run.mjs resume ${id} --confirm 12\nKeep: 7 6 5 4 3 2 1\nHold: 8\nEligible: 12 11 10 9`:'missing marker'};}
 res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: '+JSON.stringify({id:'chat-fixture',model:b.model,choices:[{index:0,delta,finish_reason:stop}]})+'\n\ndata: [DONE]\n\n');
}).listen(11434,'127.0.0.1',()=>fs.writeFileSync(dir+'/listening','yes'));
JS
cat >"$tmp/run.sh" <<'SH'
set -euo pipefail
cd "$TMP_CASE/work"; node "$TMP_CASE/server.mjs" & server=$!; trap 'kill "$server" 2>/dev/null || :' EXIT
for _ in {1..100}; do [[ ! -f $TMP_CASE/listening ]] || break; sleep .05; done
native(){
 local expected=$1 rc=0; shift
 NO_FIXTURE_EXIT=1 timeout 70 node effort.mjs "$@" </dev/null >"$TMP_CASE/coordinator" 2>&1 || rc=$?
 [[ $rc == "$expected" ]] || { tail -c 1500 "$TMP_CASE/coordinator" >&2; exit 1; }
}
if [[ ${1-} == --packet-only ]]; then
  cd benchmarks/effort
else
trial=benchmarks/effort/recovery/trial.mjs
prepare(){ printf '%s\n' "$1" | node "$trial" prepare; }
expect_block(){ local rc=0; "$@" >"$TMP_CASE/refusal" 2>&1 || rc=$?; [[ $rc == 2 ]] || { cat "$TMP_CASE/refusal" >&2; exit 1; }; }
expect_block prepare '{"provider":"hosted-fixture","id":"native"}'
grep -q 'no aliases or fallback' "$TMP_CASE/refusal"
expect_block prepare '{"provider":"hosted-fixture","id":"no-high"}'
grep -q 'without clamping' "$TMP_CASE/refusal"
expect_block prepare '{"provider":"hosted-fixture","id":"collapsed"}'
grep -q 'maps low and high to the same value' "$TMP_CASE/refusal"
[[ -z $(ls -A benchmarks/effort/results) ]]
# An API the adapter cannot inspect still supports two native controls. Neither
# it nor a loopback :cloud alias should touch provider metadata or report cold.
hosted_entry='{"provider":"hosted-fixture","id":"native-only","responseIds":["alternate-reply"]}'
hosted=$(prepare "$hosted_entry"); hosted_dir=benchmarks/effort/results/${hosted%@*}
node "$trial" check "$hosted" | grep -q 'cache and weights unobservable'
cloud=$(prepare '{"provider":"ollama","id":"remote-fixture:cloud"}')
node "$trial" check "$cloud" | grep -q 'cache and weights unobservable'
[[ ! -e $TMP_CASE/metadata && ! -e $PI_CODING_AGENT_DIR/auth.json && ! -e $PI_CODING_AGENT_DIR/models-store.json ]]
# A cached-only Pi model is visible without refreshing that catalog or reading auth.
cache=$PI_CODING_AGENT_DIR/models-store.json
cat >"$cache" <<'JSON'
{"openai":{"lastModified":4102444800000,"models":[{"provider":"openai","id":"cached-recovery-fixture","name":"Cached fixture","api":"openai-responses","baseUrl":"https://provider.invalid","reasoning":true,"input":["text"],"contextWindow":65536,"maxTokens":8192}]}}
JSON
cp "$cache" "$TMP_CASE/original-cache"
cached=$(prepare '{"provider":"openai","id":"cached-recovery-fixture"}')
node "$trial" check "$cached" | grep -q 'cache and weights unobservable'
cmp "$cache" "$TMP_CASE/original-cache"
[[ ! -e $TMP_CASE/metadata && ! -e $PI_CODING_AGENT_DIR/auth.json ]]
jq -e --argjson entry "$hosted_entry" '.identity | .entry==$entry and .model=="hosted-fixture/native-only" and .controls==["low","high"] and .cache=="unobservable" and .weights=={"status":"unobservable"}' "$hosted_dir/trial.json" >/dev/null
if grep -qE 'secret-sentinel-fixture|provider\.invalid' "$hosted_dir/trial.json"; then
  echo 'Unexpected route or credential in the trial record' >&2; exit 1
fi
case_id=$(prepare '{"provider":"ollama","id":"qwen3.8:latest"}'); id=${case_id%@*}; dir=benchmarks/effort/results/$id
jq -es '.[0].models==.[1] and .[0].bindings.fixture.low.level=="low"' "$dir/manifest.json" benchmarks/effort/recovery/fixture-roster.json >/dev/null
jq -e '.identity.weights.status=="local-ollama-digest" and (.identity.weights.digest|test("^a{64}$")) and .identity.cache=="require-idle-ollama"' "$dir/trial.json" >/dev/null
cp "$dir/trial.json" "$TMP_CASE/original-trial"
jq '.identity.entry.id="remote-fixture:cloud"' "$TMP_CASE/original-trial" >"$dir/trial.json"
expect_block node "$trial" check "$case_id"
grep -q 'changed since rehearsal' "$TMP_CASE/refusal"
mv "$TMP_CASE/original-trial" "$dir/trial.json"
expect_block node "$trial" start recovery-demo 1
grep -q 'no free-text run names' "$TMP_CASE/refusal"
expect_block node "$trial" start "2026-01-01T00-00-00-000Z-ffffffff@${case_id#*@}" 1
mv "$dir/cells/000008.started" "$TMP_CASE/saved-marker"
expect_block node "$trial" start "$case_id" 1
grep -q '7 recorded results and 8 claims' "$TMP_CASE/refusal"
mv "$TMP_CASE/saved-marker" "$dir/cells/000009.started"
expect_block node "$trial" start "$case_id" 1
grep -q 'changed since rehearsal' "$TMP_CASE/refusal"
mv "$dir/cells/000009.started" "$dir/cells/000008.started"
touch "$TMP_CASE/resident"; expect_block node "$trial" start "$case_id" 1
grep -q 'requires idle Ollama' "$TMP_CASE/refusal"; rm "$TMP_CASE/resident"
touch "$TMP_CASE/drift"; expect_block node "$trial" start "$case_id" 1
grep -q 'settings or weights changed' "$TMP_CASE/refusal"; rm "$TMP_CASE/drift"
config=$PI_CODING_AGENT_DIR/models.json
cp "$config" "$TMP_CASE/original-models"
jq '.providers["hosted-fixture"].models[0].thinkingLevelMap.high="alternate"' "$config" >"$TMP_CASE/changed-models"
mv "$TMP_CASE/changed-models" "$config"
expect_block node "$trial" check "$hosted"
grep -q 'settings or weights changed' "$TMP_CASE/refusal"
mv "$TMP_CASE/original-models" "$config"
[[ ! -e $TMP_CASE/inference && ! -e benchmarks/effort/results/.recovery-trials ]]
rc=0; timeout 20 script -qec "node $trial start $case_id 2" /dev/null </dev/null >"$TMP_CASE/out-of-order" || rc=$?
[[ $rc == 2 && ! -e $TMP_CASE/inference ]]; grep -q 'Arm 1 has not closed' "$TMP_CASE/out-of-order"
for arm in 1 2; do
 export TEST_RECEIPT="$TMP_CASE/arm-$arm.json"; node "$trial" check "$case_id"
 printf -v cmd '%q ' node "$trial" start "$case_id" "$arm"
 timeout 40 script -qec "$cmd" /dev/null </dev/null >"$TMP_CASE/tui"
 jq -er '.final' "$TEST_RECEIPT" | node "$trial" grade "$case_id" | grep -q '"usable":true'
done
jq -es --slurpfile t "$dir/trial.json" '([.[].effort] == $t[0].order) and (.[0].session != .[1].session) and all(.[]; .mode=="tui")' "$TMP_CASE"/arm-{1,2}.json >/dev/null
rc=0; timeout 20 script -qec "node $trial start $case_id 1" /dev/null </dev/null >"$TMP_CASE/repeat" || rc=$?
[[ $rc == 2 ]]; grep -q 'EEXIST' "$TMP_CASE/repeat"
diff -u <(jq -r '.order[] | .,.' "$dir/trial.json") "$TMP_CASE/inference"
diff -u <(printf '%s\n' qwen3.8:latest{,,,}) "$TMP_CASE/requested-models"
# Drive the second evaluator through actual Pi too. A resident local model must
# not block the opaque cloud case, and the exact selected ID must reach transport.
cp "$TMP_CASE/metadata" "$TMP_CASE/local-metadata"
touch "$TMP_CASE/resident"
export TEST_RECEIPT="$TMP_CASE/cloud-answer.json"
printf -v cmd '%q ' node "$trial" start "$cloud" 1
timeout 40 script -qec "$cmd" /dev/null </dev/null >"$TMP_CASE/tui"
jq -er '.final' "$TEST_RECEIPT" | node "$trial" grade "$cloud" | grep -q '"usable":true'
diff -u <(printf '%s\n' remote-fixture:cloud{,}) <(tail -n 2 "$TMP_CASE/requested-models")
cmp "$TMP_CASE/metadata" "$TMP_CASE/local-metadata"
rm "$TMP_CASE/resident"

# The public coordinator, launched from the benchmark directory, owns persistent output.
[[ ${1-} != --trial-only ]] || exit 0
cd benchmarks/effort
node effort.mjs --preview suite paired --models qwen --sessions 256 | jq -e '.scheduled==256' >/dev/null
[[ ! -e results/native ]]
cat >test-models.json <<'JSON'
{"local":{"provider":"ollama","id":"qwen3.8:latest"},"cloud":{"provider":"ollama","id":"remote-fixture:cloud"}}
JSON
native 0 recovery --roster test-models.json --sessions 4
summaries=(results/native/*-recovery-*/summary.json); summary=${summaries[0]}
jq -e '.schema=="native-effort-v2" and .status=="complete" and .recorded==4 and .scheduled==4 and .textPasses==4 and ([.results[].observedEffort]|sort)==["high","high","low","low"] and ([.results[].alias]==["local","local","cloud","cloud"]) and ([.results[].caseToken]|unique|length)==2' "$summary" >/dev/null
for arm in 1 2 3 4; do
 pkg=$(dirname "$summary"); ev=$(jq -r --argjson i "$((arm-1))" '.results[$i].evidence' "$summary")
 jq -e '.prompt|contains("recovery handoff")' "$pkg/$ev" >/dev/null
 jq -e '.answer|contains("--confirm 12")' "$pkg/$ev" >/dev/null
 sid=$(jq -r '.sessionId' "$pkg/$ev"); sessions=("$pkg/session-$arm/"*"_$sid.jsonl"); [[ -f ${sessions[0]} ]]
 [[ $(stat -c %a "$pkg") == 700 && $(stat -c %a "$pkg/$ev") == 600 ]]
done
native 0 --workspace-control ticket byte-range 0 low --models qwen --sessions 1
native 1 --workspace-control ticket byte-range 1 high --models qwen --sessions 1
jq -es 'length==2 and all(.[]; .status=="complete" and .recorded==1) and (map(.textPasses)|sort)==[0,1]' results/native/*-ticket-*/summary.json >/dev/null
touch "$TMP_CASE/cutoff"; native 2 --workspace-control suite paired --models qwen --sessions 256
jq -e '.status=="incomplete" and .recorded==0 and .scheduled==256 and .active.world=="0"' results/native/*-suite-*/summary.json >/dev/null
[[ $(find results/native -mindepth 1 -maxdepth 1 -type d | wc -l) == 4 ]]
fi
[[ ${1-} == --packet-only ]] || exit 0
# Installed TUI, private loopback provider, operator config contains decoys. No real network.
rm -f "$TMP_CASE/cutoff"; printf '%s\n' PRIVATE-CANARY >"$PI_CODING_AGENT_DIR/AGENTS.md"
printf '%s\n' PRIVATE-CANARY >"$PI_CODING_AGENT_DIR/APPEND_SYSTEM.md"
printf '%s\n' PRIVATE-CANARY >results/private-canary
jq '.retry={enabled:true,maxRetries:3,baseDelayMs:1,maxAgentDelayMs:20}' "$PI_CODING_AGENT_DIR/settings.json" >"$TMP_CASE/test-settings"; mv "$TMP_CASE/test-settings" "$PI_CODING_AGENT_DIR/settings.json"
for scenario in lookup unknown recovered wrong cutoff loop outage auth; do
  echo "$scenario" >"$TMP_CASE/packet-test"
  code=0; case $scenario in wrong) code=1;; cutoff|loop|outage|auth) code=2;; esac
  native "$code" ticket byte-range 0 medium --models qwen --sessions 1 --retry-once
  path=$(sed -n 's/.* Private results: //p' "$TMP_CASE/coordinator" | head -1)
  case $scenario in
    lookup|unknown) jq -e '.schema=="native-effort-v4" and .status=="complete" and .results[0].textPass and .results[0].packetReceipt.redirects==1 and .firstAttemptTextPasses==1' "$path" >/dev/null;;
    recovered) jq -e '.status=="complete" and .firstAttemptTextPasses==1 and .results[0].packetReceipt.omittedErrors==1' "$path" >/dev/null;;
    wrong) jq -e '.status=="complete" and .graded==1 and .textPasses==0' "$path" >/dev/null; [[ ! -d $(dirname "$path")/session-1-retry ]];;
    cutoff) jq -e '.status=="complete" and .ungraded==1 and .results[0].reason=="packet_output_limit"' "$path" >/dev/null;;
    loop) jq -e '.status=="complete" and .ungraded==1 and .results[0].reason=="packet_lookup_limit"' "$path" >/dev/null;;
    outage) jq -e '.status=="complete" and .ungraded==1 and (.results[0].failedAttempts|length)==2 and all(.results[0].failedAttempts[]; .failure.omittedErrors==3)' "$path" >/dev/null;;
    auth) jq -e '.status=="incomplete" and .active.attempt==1' "$path" >/dev/null; [[ ! -e $(dirname "$path")/session-1-retry ]];;
  esac
done
jq -es 'length>0 and all(.[];.tools==["packet_lookup"] and .users==1 and .effort=="medium")' "$TMP_CASE/packet-wire" >/dev/null
# Resume after two different ungraded outcomes, a graded fresh retry, and a
# stopped authentication error. Do not replay the held claim or prior grades.
echo mixed >"$TMP_CASE/packet-test"; native 2 suite triple --models qwen --retry-once --sessions 384
path=$(sed -n 's/.* Private results: //p' "$TMP_CASE/coordinator" | head -1); dir=$(dirname "$path"); id=${dir##*/}
jq -e '.recorded==3 and .graded==1 and .ungraded==2 and .results[0].reason=="packet_lookup_limit" and .results[1].reason=="packet_output_limit" and (.results[2].failedAttempts|length)==1' "$path" >/dev/null
native 0 resume "$id" --preview
jq -e '.disposition=="hold-ungraded" and .preservedGrades==1 and .remaining==380' "$TMP_CASE/coordinator" >/dev/null
h="$dir/session-3-retry/handoff.json"; cp "$h" "$TMP_CASE/original-handoff"; jq '.answer="changed"' "$TMP_CASE/original-handoff" >"$h"
native 2 resume "$id" --preview; grep -q 'Handoff mismatch' "$TMP_CASE/coordinator"; cp "$TMP_CASE/original-handoff" "$h"
echo auth >"$TMP_CASE/packet-test"; native 2 resume "$id" --accept-ungraded 4 --retry-once --sessions 380
jq -e '.recorded==4 and .results[3].reason=="interrupted_unknown" and .active.sessionDir=="session-5" and .graded==1' "$path" >/dev/null
[[ ! -d $dir/session-4-retry ]]; native 0 resume "$id" --preview
# An ongoing outage must pause before it consumes the remaining provider block.
echo outage >"$TMP_CASE/packet-test"; native 2 suite triple --models qwen --retry-once --sessions 384
path=$(sed -n 's/.* Private results: //p' "$TMP_CASE/coordinator" | head -1); dir=$(dirname "$path"); id=${dir##*/}
jq -e '.recorded==2 and .ungraded==2 and .active==null and .pauseReason=="provider_outage" and .status=="incomplete"' "$path" >/dev/null
[[ ! -d $dir/session-3 ]]; native 0 resume "$id" --preview
jq -e '.disposition=="between-jobs" and .firstUnstartedJob==3 and .remaining==382' "$TMP_CASE/coordinator" >/dev/null
native 2 resume "$id" --workspace-control --retry-once --sessions 382
jq '.providers.ollama.models[0].contextWindow+=1' "$PI_CODING_AGENT_DIR/models.json" >"$TMP_CASE/drift-models"
mv "$TMP_CASE/drift-models" "$PI_CODING_AGENT_DIR/models.json"; native 2 resume "$id" --retry-once --sessions 382
[[ ! -d $dir/session-3 ]]; grep -q 'configuration changed' "$TMP_CASE/coordinator"
printf '%s\n' '{"collapsed":{"provider":"hosted-fixture","id":"collapsed"}}' >"$TMP_CASE/test-roster.json"
native 2 suite triple --preview --roster "$TMP_CASE/test-roster.json" --check-models; grep -q 'efforts collapse' "$TMP_CASE/coordinator"
printf 'PASS: packet-only TUI and provider wire, same-attempt redirects, exhaustion, no performance retry, sustained-outage stop and frozen resume\n'
SH
env -i HOME="$tmp/home" TMP_CASE="$tmp" PI_CODING_AGENT_DIR="$tmp/agent" PI_OFFLINE=1 SHELL=/bin/bash TERM=xterm-256color PATH="$PATH" \
  bwrap --dev-bind / / --unshare-net -- bash "$tmp/run.sh" "$@"
[[ ${1-} != --packet-only ]] || exit 0
printf 'PASS: recovery admission and both Pi arms (isolated simulated provider only)\n'
if [[ $# == 0 ]]; then
  printf 'PASS: canonical native coordinator stores complete, wrong-answer and interrupted runs with review evidence under results/native (isolated simulated provider only)\n'
fi
