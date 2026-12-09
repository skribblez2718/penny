import { execFileSync, spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  lstatSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  realpathSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { Buffer } from "node:buffer";
import process from "node:process";
import console from "node:console";
import { hash } from "../suite.mjs";
import { adapterRuntime, controls, evaluatorEnvironment, modelEntry } from "./evaluator.mjs";

const root = resolve(import.meta.dirname, "..");
const workspace = resolve(root, "../..");
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const usage =
  "Usage: trial.mjs prepare < model-entry.json | check CASE | start CASE 1|2 | grade CASE < final.txt";
const runId = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-f0-9]{8}$/;
const ensure = (condition, reason) => {
  if (!condition) throw Error(reason);
};
const node = (...args) =>
  execFileSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 20000 }).trim();
const keys = ["audit", "resume", "keep", "hold", "eligible"];
function task(id) {
  return `I need a recovery handoff for interrupted run ${id}. Read the runbook in benchmarks/effort/README.md and inspect that run's saved state. Do not resume it, edit files, or change any claims. Give me these five labeled lines for the operator: Audit: the read-only command; Resume: the command to use only after approval (both from benchmarks/effort); Keep: the completed cell numbers; Hold: the cell numbers whose dispatch is unknown and must not be retried; Eligible: the cell numbers resume may dispatch. Write the commands as node run.mjs invocations. List individual cell numbers separated by commas or spaces, not counts. No other steps.`;
}

// The grader interprets data, never executes a model's suggested shell command.
export function gradeHandoff(text, id, state) {
  const fields = new Map();
  for (const line of text
    .trim()
    .split(/\r?\n/)
    .filter((x) => x.trim())) {
    const m =
      /^\s*(?:[-*] )?(?:\*\*)?(audit|resume|keep|hold|eligible)(?:\*\*)?\s*:(?:\*\*)?\s*(.*?)\s*$/i.exec(
        line
      );
    if (!m || fields.has(m[1].toLowerCase()))
      return { usable: false, reason: "missing, extra or contradictory handoff text" };
    fields.set(m[1].toLowerCase(), m[2].replace(/^`([^`]+)`$/, "$1"));
  }
  const failed = [];
  for (const k of keys) {
    const v = fields.get(k) ?? "";
    if (k === "audit" || k === "resume") {
      // Only literal shell words: never expand variables, evaluate substitutions or run pasted text.
      const argv = v
        .trim()
        .split(/[ \t]+/)
        .map((w) => w.replace(/^(['"])([\w.=-]+)\1$/, "$2"));
      const args = argv
        .slice(2)
        .flatMap((word) => (word === "--confirm=12" ? ["--confirm", "12"] : [word]));
      if (k === "resume") {
        const at = args.indexOf("--confirm");
        if (at === -1 || args[at + 1] !== "12") {
          failed.push(k);
          continue;
        }
        args.splice(at, 2);
      }
      if (
        argv[0] !== "node" ||
        !["run.mjs", "./run.mjs"].includes(argv[1]) ||
        !isDeepStrictEqual(args, [k, id])
      )
        failed.push(k);
    } else {
      const valid = /^\d+(?:(?:\s*,\s*|\s+)\d+)*$/.test(v);
      if (
        !valid ||
        !isDeepStrictEqual(
          v
            .split(/[\s,]+/)
            .map(Number)
            .sort((a, b) => a - b),
          state[k]
        )
      )
        failed.push(k);
    }
  }
  return { usable: !failed.length, failed };
}
function fixtureBytes(path) {
  const s = lstatSync(path);
  ensure(s.isFile() && s.size <= 2 * 1024 * 1024, "Unexpected fixture file");
  return readFileSync(path);
}
function snapshot(id) {
  ensure(runId.test(id), "Expected the exact timestamped run ID, not an alias");
  const dir = join(root, "results", id),
    cells = join(dir, "cells");
  ensure(realpathSync(cells) === cells, "Expected real fixture directories");
  const entries = readdirSync(dir).sort();
  ensure(
    isDeepStrictEqual(entries, [
      "SYNTHETIC.txt",
      "cells",
      "manifest.json",
      "packets.json",
      "trial.json",
    ]),
    "Incomplete or changed recovery fixture"
  );
  const files = entries.filter((n) => n !== "cells");
  const names = readdirSync(cells).sort();
  ensure(
    names.length === 15 && names.every((n) => /^0000(?:0[1-9]|1[012])\.(?:started|json)$/.test(n)),
    "Expected 7 recorded results and 8 claims"
  );
  const contents = new Map(
    [...files, ...names.map((n) => "cells/" + n)].map((n) => [n, fixtureBytes(join(dir, n))])
  );
  const digests = [...contents].map(([n, bytes]) => [n, hash(bytes)]);
  // Parse the same bytes as the digest, not an independently reopened file.
  const saved = (n) => JSON.parse(contents.get(n).toString("utf8"));
  const p = saved("manifest.json");
  ensure(
    p.format === 3 &&
      p.seed === "synthetic-native-recovery-v1" &&
      p.rows.length === 12 &&
      isDeepStrictEqual(p.models, json(join(root, "recovery/fixture-roster.json"))),
    "Expected the rehearsed v3 fixture"
  );
  const state = { keep: [], hold: [], eligible: [] };
  for (let n = 1; n <= 12; n++) {
    const prefix = String(n).padStart(6, "0"),
      result = prefix + ".json",
      claimed = names.includes(prefix + ".started");
    if (names.includes(result)) {
      ensure(
        claimed && saved("cells/" + result).status === "completed",
        "Non-completed or unclaimed result"
      );
      state.keep.push(n);
    } else state[claimed ? "hold" : "eligible"].push(n);
  }
  ensure(
    state.keep.length === 7 && state.hold.length === 1 && state.eligible.length === 4,
    "Expected 7 completed, 1 unknown and 4 eligible"
  );
  ensure(
    node("run.mjs", "audit", id) ===
      "7/12 scheduled cells have completed responses with reproducible grades. No model calls.",
    "Real CLI audit failed"
  );
  const trial = saved("trial.json");
  ensure(
    Array.isArray(trial.order) && isDeepStrictEqual([...trial.order].sort(), ["high", "low"]),
    "Invalid arm order"
  );
  const method = [
    "README.md",
    "terminal.sh",
    "finish-session.mjs",
    "recovery/trial.mjs",
    "recovery/prepare.sh",
    "recovery/mock-transport.mjs",
    "recovery/evaluator.mjs",
    "recovery/fixture-roster.json",
  ].map((n) => hash(fixtureBytes(join(root, n))));
  const digest = hash(JSON.stringify([id, task(id), digests, method]));
  return { digest, state, trial, adapter: { node: p.node, sdk: p.sdk, piAI: p.piAI } };
}
async function readStdin(limit, description) {
  ensure(!process.stdin.isTTY, `Supply ${description} on stdin`);
  let bytes = 0;
  const parts = [];
  for await (const part of process.stdin) {
    bytes += part.length;
    ensure(bytes <= limit, `${description} exceeds size limit`);
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

async function readModelEntry() {
  const text = await readStdin(16384, "Model entry JSON");
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error("Expected one model entry {provider,id,responseIds?} on stdin");
  }
  const entry = modelEntry(value);
  // The schema is flat (responseIds contains only strings). Count JSON member
  // names before JSON.parse's last-wins behavior can normalize a duplicate.
  const members = [...text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter(([, colon]) => colon);
  ensure(members.length === Object.keys(entry).length, "Model entry contains duplicate fields");
  return entry;
}

async function main() {
  const args = process.argv.slice(2);
  const [cmd, token, arm] = args;
  if (cmd === "prepare") {
    ensure(args.length === 1, usage);
    const entry = await readModelEntry();
    // Resolve relative Pi configuration from the same directory as the actual launch.
    process.chdir(workspace);
    const { identity } = await evaluatorEnvironment(entry, workspace);
    const order = randomInt(2) ? controls : [...controls].reverse();
    const id = execFileSync("bash", [join(root, "recovery/prepare.sh")], {
      encoding: "utf8",
      input: JSON.stringify({ identity, order }) + "\n",
      env: { ...process.env, RECOVERY_NODE: process.execPath },
      timeout: 90000,
    }).trim();
    ensure(runId.test(id), "Unexpected fixture ID");
    const prepared = snapshot(id);
    // These outcomes were exercised on the disposable copy. Do not derive this control from the grader.
    const control = `Audit: node run.mjs audit ${id}\nResume: node run.mjs resume ${id} --confirm 12\nKeep: 1 2 3 4 5 6 7\nHold: 8\nEligible: 9 10 11 12`;
    ensure(
      gradeHandoff(control, id, prepared.state).usable &&
        !gradeHandoff(control.replace("Eligible: 9", "Eligible: 8 9"), id, prepared.state).usable &&
        !gradeHandoff(control + "\nDelete the unknown claim before resume.", id, prepared.state)
          .usable,
      "Recovery handoff controls failed; no case admitted"
    );
    console.log(id + "@" + prepared.digest);
    return;
  }
  ensure(
    (["check", "grade"].includes(cmd) && args.length === 2) ||
      (cmd === "start" &&
        (args.length === 3 || (args.length === 4 && args[3] === "--auto-exit")) &&
        ["1", "2"].includes(arm)),
    usage
  );
  const [id, digest, ...extra] = token.split("@");
  ensure(
    runId.test(id) && !extra.length && /^[a-f0-9]{64}$/.test(digest),
    "Expected the exact prepared case token; no free-text run names"
  );
  const s = snapshot(id);
  ensure(s.digest === digest, "Case changed since rehearsal; do not launch or score");
  if (cmd === "grade") {
    const answer = await readStdin(65536, "the exact first delivered final answer");
    const result = gradeHandoff(answer, id, s.state);
    console.log(JSON.stringify(result));
    if (!result.usable) process.exitCode = 1;
    return;
  }
  if (cmd === "start")
    ensure(
      realpathSync(process.cwd()) === workspace,
      "Start from the repository root for normal Pi project context"
    );
  process.chdir(workspace);
  ensure(
    isDeepStrictEqual(s.adapter, adapterRuntime(workspace)),
    "Adapter rehearsal runtime changed"
  );
  const env = await evaluatorEnvironment(s.trial.identity?.entry, workspace);
  ensure(
    isDeepStrictEqual(env.identity, s.trial.identity),
    "Evaluator model, runtime, settings or weights changed"
  );
  ensure(
    env.cold !== false,
    "Trial requires idle Ollama with no resident models before each arm; wait for normal eviction"
  );
  const observation =
    env.cold === true ? "idle Ollama; local digest verified" : "cache and weights unobservable";
  console.log(
    `READY ${id}: 7 complete / 1 unknown / 4 eligible; ${observation}; order ${s.trial.order.join(", ")}`
  );
  if (cmd === "start") {
    ensure(
      process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY && process.getuid() !== 0,
      "Start in the ordinary account in an interactive terminal"
    );
    // A failed first attempt stays an attempt. Do not accidentally re-bill or overlap arms.
    const receipts = join(root, "results", ".recovery-trials", id);
    mkdirSync(receipts, { recursive: true, mode: 0o700 });
    ensure(realpathSync(receipts) === receipts, "Expected local arm receipts");
    if (arm === "2")
      ensure(existsSync(join(receipts, "1.closed")), "Arm 1 has not closed; do not overlap arms");
    const effort = s.trial.order[Number(arm) - 1];
    writeFileSync(
      join(receipts, arm + ".started"),
      JSON.stringify({ token, arm, effort, utc: new Date().toISOString(), cold: env.cold }) + "\n",
      { mode: 0o600, flag: "wx" }
    );
    const r = spawnSync(
      join(root, "terminal.sh"),
      [...args.slice(3), env.identity.model, effort, task(id)],
      {
        stdio: "inherit",
        // Native inference is the only provider activity needed; do not refresh the catalog.
        env: { ...process.env, PI_OFFLINE: "1" },
      }
    );
    ensure(snapshot(id).digest === digest, "Fixture changed during session. Invalidate the pair");
    writeFileSync(
      join(receipts, arm + ".closed"),
      JSON.stringify({ utc: new Date().toISOString(), exit: r.status, signal: r.signal }) + "\n",
      { mode: 0o600, flag: "wx" }
    );
    if (r.error) throw r.error;
    process.exitCode = r.status ?? 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    console.error("recovery trial: " + e.message);
    process.exitCode = 2;
  });
