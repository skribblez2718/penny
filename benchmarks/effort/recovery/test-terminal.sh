#!/usr/bin/env bash
# Only the temporary test account uses the simulated Ollama and shutdown observer.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd -P)
tmp=$(mktemp -d); trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp/work/benchmarks/effort/results" "$tmp/home" "$tmp/agent/extensions"
cp -R "$here"/{*.mjs,*.json,*.sh,README.md,cases,recovery} "$tmp/work/benchmarks/effort/"
ln -s "$here/../../node_modules" "$tmp/work/node_modules"
cat >"$tmp/agent/settings.json" <<'JSON'
{"defaultProjectTrust":"always"}
JSON
cat >"$tmp/agent/models.json" <<'JSON'
{"providers":{"ollama":{"baseUrl":"http://127.0.0.1:11434/v1","api":"openai-completions","apiKey":"fixture","models":[{"id":"qwen3.8:latest","name":"fixture","reasoning":true,"contextWindow":65536,"maxTokens":8192,"compat":{"supportsReasoningEffort":true},"thinkingLevelMap":{"low":"low","high":"high"}}]}}}
JSON
cat >"$tmp/agent/extensions/observer.ts" <<'TS'
import {writeFileSync} from 'node:fs';
export default function(pi){pi.on('agent_end',(event,ctx)=>{
 const last=event.messages.at(-1),final=last?.content.find(b=>b.type==='text')?.text;
 writeFileSync(process.env.TEST_RECEIPT,JSON.stringify({session:ctx.sessionManager.getSessionId(),mode:ctx.mode,effort:pi.getThinkingLevel(),final}));
 setTimeout(()=>ctx.shutdown(),50);
});}
TS
cat >"$tmp/server.mjs" <<'JS'
import http from 'node:http';import fs from 'node:fs';import process from 'node:process';
const dir=process.env.TMP_CASE,model='qwen3.8:latest';
http.createServer(async(req,res)=>{
 const chunks=[];for await(const chunk of req)chunks.push(chunk);const b=chunks.length?JSON.parse(Buffer.concat(chunks)):{};
 const tag={name:model,digest:'a'.repeat(64)};
 if(req.url==='/api/tags')return res.end(JSON.stringify({models:[tag]}));
 if(req.url==='/api/ps')return res.end(JSON.stringify({models:fs.existsSync(dir+'/resident')?[tag]:[]}));
 if(req.url==='/api/show')return res.end(JSON.stringify({details:{family:'fixture'}}));
 if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end();}
 fs.appendFileSync(dir+'/inference',b.reasoning_effort+'\n');
 const q=b.messages.find(m=>m.role==='user')?.content,id=JSON.stringify(q).match(/interrupted run ([0-9TZ:a-f-]+)/)?.[1];
 const read=b.messages.find(m=>m.role==='tool');
 let delta,stop;
 if(!read){stop='tool_calls';delta={role:'assistant',tool_calls:[{index:0,id:'call_read',type:'function',function:{name:'read',arguments:JSON.stringify({path:`benchmarks/effort/results/${id}/cells/000008.started`})}}]};}
 else{stop='stop';delta={role:'assistant',content:/\d{4}-\d\d-\d\dT/.test(JSON.stringify(read.content))?`Audit: node run.mjs audit ${id}\nResume: node run.mjs resume ${id} --confirm 12\nKeep: 7 6 5 4 3 2 1\nHold: 8\nEligible: 12 11 10 9`:'missing marker'};}
 res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: '+JSON.stringify({id:'chat-fixture',model,choices:[{index:0,delta,finish_reason:stop}]})+'\n\ndata: [DONE]\n\n');
}).listen(11434,'127.0.0.1',()=>fs.writeFileSync(dir+'/listening','yes'));
JS
cat >"$tmp/run.sh" <<'SH'
set -euo pipefail
cd "$TMP_CASE/work"; node "$TMP_CASE/server.mjs" & server=$!; trap 'kill "$server" 2>/dev/null || :' EXIT
for _ in {1..100}; do [[ ! -f $TMP_CASE/listening ]] || break; sleep .05; done
trial=benchmarks/effort/recovery/trial.mjs
case_id=$(node "$trial" prepare); id=${case_id%@*}; dir=benchmarks/effort/results/$id
expect_block(){ local rc=0; "$@" >"$TMP_CASE/refusal" 2>&1 || rc=$?; [[ $rc == 2 ]] || { cat "$TMP_CASE/refusal" >&2; exit 1; }; }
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
[[ ! -e $TMP_CASE/inference ]]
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
SH
env -i HOME="$tmp/home" TMP_CASE="$tmp" PI_CODING_AGENT_DIR="$tmp/agent" PI_OFFLINE=1 SHELL=/bin/bash TERM=xterm-256color PATH="$PATH" \
  bwrap --dev-bind / / --unshare-net -- bash "$tmp/run.sh"
printf 'PASS: invalid name, missing run, wrong counts, changed claim and warm start refused before inference; two installed Pi terminals read the marker and delivered gradable handoffs (simulated provider only)\n'
