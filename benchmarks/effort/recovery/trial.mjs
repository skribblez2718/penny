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
import { inspect } from "../provider.mjs";

const root = resolve(import.meta.dirname, "..");
const workspace = resolve(root, "../..");
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const model = json(join(root, "models.json")).qwen;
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
function checkedFile(path) {
  const s = lstatSync(path);
  ensure(s.isFile() && s.size <= 2 * 1024 * 1024, "Unexpected fixture file");
  return hash(readFileSync(path));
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
  const digests = [...files, ...names.map((n) => "cells/" + n)].map((n) => [
    n,
    checkedFile(join(dir, n)),
  ]);
  const p = json(join(dir, "manifest.json"));
  ensure(
    p.format === 3 && p.seed === "synthetic-native-recovery-v1" && p.rows.length === 12,
    "Expected the rehearsed v3 fixture"
  );
  const state = { keep: [], hold: [], eligible: [] };
  for (let n = 1; n <= 12; n++) {
    const prefix = String(n).padStart(6, "0"),
      result = prefix + ".json",
      claimed = names.includes(prefix + ".started");
    if (names.includes(result)) {
      ensure(
        claimed && json(join(cells, result)).status === "completed",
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
  const trial = json(join(dir, "trial.json"));
  ensure(isDeepStrictEqual([...trial.order].sort(), ["high", "low"]), "Invalid arm order");
  const method = [
    "README.md",
    "terminal.sh",
    "recovery/trial.mjs",
    "recovery/prepare.sh",
    "recovery/mock-transport.mjs",
  ].map((n) => checkedFile(join(root, n)));
  const digest = hash(JSON.stringify([id, task(id), digests, method]));
  return { digest, state, trial };
}
// Only local inventory and residency metadata. No inference, pull, warm-up or fallback.
async function environment() {
  const { ModelRuntime } = await import("@earendil-works/pi-coding-agent");
  const rt = await ModelRuntime.create({ allowModelNetwork: false });
  ensure(!rt.getError(), "Invalid catalog");
  const m = rt.getPhysicalModel(model.provider, model.id);
  ensure(m && model.provider === "ollama", "Missing local model");
  const u = new globalThis.URL(m.baseUrl);
  ensure(
    u.protocol === "http:" &&
      ["127.0.0.1", "[::1]"].includes(u.hostname) &&
      !u.username &&
      !u.password,
    "Expected a loopback Ollama route"
  );
  const bindings = ["low", "high"].map((l) => inspect(rt, model, l));
  ensure(
    bindings.every((b, i) => b.status === "ready" && b.mapped === ["low", "high"][i]),
    "Need distinct low and high settings"
  );
  const meta = async (path, body) => {
    const res = await globalThis.fetch(u.origin + path, {
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(3000),
      ...(body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    ensure(res.ok, "Local Ollama inventory unavailable");
    return res.json();
  };
  const tags = await meta("/api/tags"),
    info = await meta("/api/show", { model: m.id }),
    ps = await meta("/api/ps");
  const digest = tags.models.find((t) => t.name === m.id)?.digest;
  ensure(
    /^[a-f0-9]{64}$/.test(digest) &&
      !model.id.endsWith(":cloud") &&
      info.details?.family &&
      !info.remote_model &&
      !info.remote_host &&
      !info.details.remote_model &&
      !info.details.remote_host,
    "Need installed local weights, not a cloud alias"
  );
  ensure(Array.isArray(ps.models), "Missing residency data");
  return {
    identity: {
      model: model.provider + "/" + model.id,
      digest,
      bindings,
      node: process.version,
      pi: execFileSync("pi", ["--version"], { encoding: "utf8" }).trim(),
    },
    cold: ps.models.length === 0,
  };
}
async function main() {
  const [cmd, token, arm, ...rest] = process.argv.slice(2);
  ensure(!rest.length, "Unexpected arguments");
  if (cmd === "prepare" && !token) {
    const { identity } = await environment();
    const id = execFileSync("bash", [join(root, "recovery/prepare.sh")], {
      encoding: "utf8",
      timeout: 90000,
    }).trim();
    ensure(runId.test(id), "Unexpected fixture ID");
    writeFileSync(
      join(root, "results", id, "trial.json"),
      JSON.stringify({ identity, order: randomInt(2) ? ["low", "high"] : ["high", "low"] }) + "\n",
      { flag: "wx", mode: 0o600 }
    );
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
    ["check", "start", "grade"].includes(cmd) &&
      typeof token === "string" &&
      (cmd === "start" ? ["1", "2"].includes(arm) : !arm),
    "Usage: trial.mjs prepare | check CASE | start CASE 1|2 | grade CASE < final.txt"
  );
  const [id, digest, ...extra] = token.split("@");
  ensure(
    runId.test(id) && !extra.length && /^[a-f0-9]{64}$/.test(digest),
    "Expected the exact prepared case token; no free-text run names"
  );
  const s = snapshot(id);
  ensure(s.digest === digest, "Case changed since rehearsal; do not launch or score");
  if (cmd === "grade") {
    ensure(!process.stdin.isTTY, "Supply the exact first delivered final answer on stdin");
    let bytes = 0;
    const parts = [];
    for await (const part of process.stdin) {
      bytes += part.length;
      ensure(bytes <= 65536, "Answer exceeds handoff size");
      parts.push(part);
    }
    const result = gradeHandoff(Buffer.concat(parts).toString("utf8"), id, s.state);
    console.log(JSON.stringify(result));
    if (!result.usable) process.exitCode = 1;
    return;
  }
  const env = await environment();
  ensure(isDeepStrictEqual(env.identity, s.trial.identity), "Model, runtime or bindings changed");
  const p = json(join(root, "results", id, "manifest.json"));
  ensure(
    p.node === process.version &&
      p.sdk ===
        json(join(workspace, "node_modules/@earendil-works/pi-coding-agent/package.json"))
          .version &&
      p.piAI === json(join(workspace, "node_modules/@earendil-works/pi-ai/package.json")).version &&
      isDeepStrictEqual(p.bindings, { qwen: { low: env.identity.bindings[0] } }),
    "Adapter resume bindings or runtime changed"
  );
  ensure(
    env.cold,
    "Trial requires idle Ollama with no resident models before each arm; wait for normal eviction"
  );
  console.log(
    `READY ${id}: 7 complete / 1 unknown / 4 eligible; idle Ollama; order ${s.trial.order.join(", ")}`
  );
  if (cmd === "start") {
    ensure(
      realpathSync(process.cwd()) === workspace,
      "Start from the repository root for normal Pi project context"
    );
    ensure(
      process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY && process.getuid() !== 0,
      "Start in the ordinary account in an interactive terminal"
    );
    // A failed first attempt stays an attempt. Do not accidentally re-bill or overlap arms.
    const receipts = join(root, "results", ".recovery-trials", id);
    mkdirSync(receipts, { recursive: true, mode: 0o700 });
    if (arm === "2")
      ensure(existsSync(join(receipts, "1.closed")), "Arm 1 has not closed; do not overlap arms");
    const effort = s.trial.order[Number(arm) - 1];
    writeFileSync(
      join(receipts, arm + ".started"),
      JSON.stringify({ token, arm, effort, utc: new Date().toISOString(), cold: env.cold }) + "\n",
      { mode: 0o600, flag: "wx" }
    );
    const r = spawnSync(join(root, "terminal.sh"), [env.identity.model, effort, task(id)], {
      stdio: "inherit",
    });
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
