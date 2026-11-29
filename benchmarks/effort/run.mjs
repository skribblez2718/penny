import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  lstatSync,
  readdirSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { randomUUID } from "node:crypto";
import console from "node:console";
const { AbortController } = globalThis;
import process from "node:process";
import { catalog, levels, ordered, materialize, grade, hash, system } from "./suite.mjs";
import { attempt, inspect } from "./provider.mjs";
import { report } from "./report.mjs";
const root = dirname(fileURLToPath(import.meta.url)),
  results = join(root, "results");
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
function save(p, data) {
  const tmp = p + "." + randomUUID() + ".tmp";
  writeFileSync(tmp, typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  renameSync(tmp, p);
}
function selected(value, allowed) {
  const list = value ? value.split(",") : allowed;
  if (!list.length || new Set(list).size !== list.length || list.some((x) => !allowed.includes(x)))
    throw Error("Invalid/repeated selection; choices: " + allowed.join(", "));
  return list;
}
function int(v, lo, hi, name) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < lo || n > hi) throw Error(`Invalid ${name} (${lo}–${hi})`);
  return n;
}
const ident = (s) => typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(s);
export function roster(raw) {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    !Object.keys(raw).length ||
    Object.keys(raw).length > 32
  )
    throw Error("Invalid roster");
  for (const [name, m] of Object.entries(raw)) {
    if (
      !/^[a-z][a-z0-9-]{0,40}$/.test(name) ||
      !m ||
      !ident(m.provider) ||
      !ident(m.id) ||
      Object.keys(m).some((k) => !["id", "provider", "responseIds"].includes(k)) ||
      (m.responseIds !== undefined &&
        (!Array.isArray(m.responseIds) || !m.responseIds.every(ident)))
    )
      throw Error("Invalid roster entry");
  }
  return raw;
}
function fingerprint() {
  const files = [
    "suite.mjs",
    "controls.mjs",
    "contracts.mjs",
    "wire.mjs",
    "provider.mjs",
    "run.mjs",
    "report.mjs",
    ...readdirSync(join(root, "cases"))
      .filter((n) => n.endsWith(".mjs"))
      .sort()
      .map((n) => "cases/" + n),
  ];
  return hash(JSON.stringify(files.map((n) => [n, hash(readFileSync(join(root, n)))])));
}
function version(pkg) {
  return json(join(root, "../../node_modules/@earendil-works", pkg, "package.json")).version;
}
export function plan(config, opts) {
  const protocol = opts.protocol ?? "benchmark",
    families = catalog(protocol);
  const candidates =
    protocol === "role"
      ? Object.keys(config).filter((k) => config[k].provider === "ollama")
      : Object.keys(config);
  if (protocol !== "benchmark" && (opts.split || opts.families || opts.bands))
    throw Error("Diagnostic protocols use fixed matched conditions, not suite filters");
  const modelNames = selected(opts.models, candidates),
    lv = selected(opts.levels, levels),
    ids = selected(
      opts.families,
      families.map((f) => f.id)
    ),
    bands = selected(opts.bands, [...new Set(families.map((f) => f.band))]);
  const split = opts.split ?? "all";
  if (!["all", "development", "holdout"].includes(split)) throw Error("Invalid split");
  const partition = (f) =>
    parseInt(hash("effort-mechanism-v2|" + f.mechanism).slice(0, 8), 16) % 3 === 0
      ? "holdout"
      : "development";
  const chosen = families.filter(
    (f) =>
      ids.includes(f.id) && bands.includes(f.band) && (split === "all" || split === partition(f))
  );
  if (!chosen.length) throw Error("Empty family selection");
  const repeats = int(opts.repeats ?? 1, 1, 20, "repeats"),
    seed = opts.seed ?? "cedar-1",
    timeoutMs = int(opts.timeout ?? 180, 1, 3600, "timeout seconds") * 1000,
    target = Number(opts.target ?? 0.85);
  if (!Number.isFinite(target) || target <= 0 || target >= 1 || seed.length > 100)
    throw Error("Invalid target or seed");
  const rows = [];
  for (let rep = 1; rep <= repeats; rep++) {
    const blocks = chosen.flatMap((f) => [0, 1].map((world) => ({ f, world })));
    for (const { f, world } of ordered(blocks, seed + "|blocks|" + rep, (x) => x.f.id + x.world)) {
      const { prompt, instruction } = materialize(f, world, seed, rep),
        digest = hash((instruction ?? system) + "\0" + prompt);
      const arms = modelNames.flatMap((model) => lv.map((level) => ({ model, level })));
      for (const arm of ordered(
        arms,
        `${seed}|${f.id}|${world}|${rep}`,
        (a) => a.model + "/" + a.level
      ))
        rows.push({
          ...arm,
          family: f.id,
          mechanism: f.mechanism,
          ...(f.condition ? { condition: f.condition } : {}),
          ...(protocol === "role" ? { wireRole: f.condition } : {}),
          band: f.band,
          kind: f.kind,
          origin: f.origin,
          partition: protocol === "benchmark" ? partition(f) : "calibration",
          world,
          rep,
          promptHash: digest,
        });
    }
  }
  return {
    format: 3,
    selectedFamilies: chosen.map((f) => f.id),
    protocol,
    split,
    seed,
    repeats,
    timeoutMs,
    target,
    models: Object.fromEntries(modelNames.map((k) => [k, config[k]])),
    levels: lv,
    rows,
    sourceDigest: fingerprint(),
    sdk: version("pi-coding-agent"),
    piAI: version("pi-ai"),
    node: process.version,
  };
}
async function runtime() {
  const { ModelRuntime } = await import("@earendil-works/pi-coding-agent");
  const rt = await ModelRuntime.create({ allowModelNetwork: false });
  if (rt.getError()) throw Error("Invalid Pi model configuration (inspect locally)");
  return rt;
}
function bindings(rt, p) {
  return Object.fromEntries(
    Object.entries(p.models).map(([k, m]) => [
      k,
      Object.fromEntries(p.levels.map((l) => [l, inspect(rt, m, l)])),
    ])
  );
}
function pathFor(dir, i) {
  return join(dir, "cells", String(i + 1).padStart(6, "0"));
}
function existing(dir, i) {
  const p = pathFor(dir, i);
  return existsSync(p + ".json")
    ? json(p + ".json")
    : existsSync(p + ".started")
      ? { status: "unknown-interrupted" }
      : { status: "not-run" };
}
function plannedPacket(p, r) {
  const f = catalog(p.protocol).find((f) => f.id === r.family);
  const { prompt, gold, instruction = system } = materialize(f, r.world, p.seed, r.rep);
  if (hash(instruction + "\0" + prompt) !== r.promptHash)
    throw Error("Frozen prompt differs from the scheduled hash");
  return { instruction, prompt, gold };
}
// Read-only bridge for the inspected v2 schema. It compares saved grades to a
// fresh score of the exact same response to exactly the same public packet.
// A changed public question is a different experiment, never a rescore.
const previousSource = "668d18e964e44cd21d86a1e28c71e20f97466fae82de5216c46195570f1e72a0";
function audit(dir, p, compareV2 = false) {
  if (compareV2 && (p.format !== 2 || p.sourceDigest !== previousSource))
    throw Error("Not a recognized v2 run");
  const replay = plan(roster(p.models), {
    protocol: p.protocol,
    levels: p.levels.join(","),
    seed: p.seed,
    repeats: p.repeats,
    timeout: p.timeoutMs / 1000,
    target: p.target,
    ...(p.protocol === "benchmark"
      ? { split: p.split, families: p.selectedFamilies.join(",") }
      : {}),
  });
  if (
    !isDeepStrictEqual(replay.rows, p.rows) ||
    !isDeepStrictEqual(p.selectedFamilies, replay.selectedFamilies)
  )
    throw Error("Frozen schedule does not reproduce");
  const packets = json(join(dir, "packets.json")).packets;
  const hashes = new Set(p.rows.map((r) => r.promptHash));
  if (hashes.size !== Object.keys(packets).length) throw Error("Packet inventory mismatch");
  const checked = new Map(),
    pinned = new Map();
  const changed = [],
    totals = { correct: 0, grounded: 0 };
  let delivered = 0;
  for (const [i, r] of p.rows.entries()) {
    if (!checked.has(r.promptHash)) {
      const current = plannedPacket(p, r),
        frozen = packets[r.promptHash];
      if (
        !frozen ||
        frozen.prompt !== current.prompt ||
        frozen.instruction !== current.instruction ||
        (!compareV2 && !isDeepStrictEqual(frozen, current))
      )
        throw Error("Saved packet differs from rubric or inputs");
      checked.set(r.promptHash, current.gold);
    }
    const c = existing(dir, i);
    if (c.status === "not-run" || c.status === "unknown-interrupted") continue;
    if (!Object.entries(r).every(([k, v]) => c[k] === v))
      throw Error("Cell differs from frozen schedule: " + (i + 1));
    if (c.status !== "completed") {
      if (c.grade !== undefined) throw Error("Grade attached to failed delivery");
      continue;
    }
    const entry = p.models[r.model],
      bound = p.bindings?.[r.model]?.[r.level];
    if (
      !bound ||
      bound.status !== "ready" ||
      ![entry.id, ...(entry.responseIds ?? [])].includes(c.observedModel) ||
      c.mapped !== bound.mapped ||
      c.payloadEffort !== bound.mapped ||
      (pinned.has(r.model) && pinned.get(r.model) !== c.observedModel)
    )
      throw Error("Missing or inconsistent model/effort receipt at " + (i + 1));
    pinned.set(r.model, c.observedModel);
    if (typeof c.text !== "string" || !c.grade)
      throw Error("Incomplete saved response at " + (i + 1));
    const fresh = grade(c.text, checked.get(r.promptHash));
    if (
      c.wire?.promptHash !== r.promptHash ||
      (r.wireRole && c.wire.instructionRole !== r.wireRole) ||
      (!compareV2 && !isDeepStrictEqual(c.grade, fresh))
    )
      throw Error("Wire receipt or reproduced grade mismatch: " + (i + 1));
    if (compareV2) {
      const diff = Object.keys(fresh).filter((k) => c.grade?.[k] !== fresh[k]);
      if (diff.length) changed.push({ cell: i + 1, fields: diff, was: c.grade, now: fresh });
      for (const key of Object.keys(totals)) totals[key] += Number(fresh[key] === true);
    }
    delivered++;
  }
  if (compareV2)
    return JSON.stringify(
      {
        comparison: "v2 responses under v3 rubric (not a new run)",
        protocol: p.protocol,
        scheduled: p.rows.length,
        compared: delivered,
        ...totals,
        changedCells: changed.length,
        changed,
      },
      null,
      2
    );
  return `${delivered}/${p.rows.length} scheduled cells have completed responses with reproducible grades. No model calls.`;
}
function summarize(dir, p) {
  const { summary, markdown } = report(
    p.rows.map((r, i) => ({ ...r, ...existing(dir, i) })),
    p.target,
    p.protocol
  );
  save(join(dir, "summary.json"), summary);
  save(join(dir, "REPORT.md"), markdown);
}
export async function execute(dir, p, rt, signal, logger = () => {}) {
  const families = catalog(p.protocol);
  const blocked = new Set();
  const pinnedIds = new Map();
  // Replay the same observations from saved cells on resume; no separate pin file can drift.
  function remember(r, result) {
    if (fatal(result.status)) blocked.add(r.model + "/" + r.level);
    if (p.models[r.model].responseIds?.length && result.status === "completed")
      pinnedIds.set(r.model, result.observedModel);
  }
  for (const [i, r] of p.rows.entries()) {
    if (signal.aborted) break;
    const arm = r.model + "/" + r.level,
      cell = pathFor(dir, i),
      prior = existing(dir, i);
    if (prior.status !== "not-run") {
      remember(r, prior);
      continue;
    }
    const packet = materialize(
      families.find((f) => f.id === r.family),
      r.world,
      p.seed,
      r.rep
    );
    const { prompt, gold, instruction = system, wireRole } = packet;
    if (hash(instruction + "\0" + prompt) !== r.promptHash) throw Error("Prompt drift");
    // An orphaned claim means unknown, never silently re-bill a possibly dispatched call.
    const startedAt = new Date().toISOString();
    writeFileSync(cell + ".started", startedAt, { flag: "wx", mode: 0o600 });
    const result = blocked.has(arm)
      ? { status: "blocked-after-error" }
      : await attempt(
          rt,
          p.models[r.model],
          r.level,
          prompt,
          p.timeoutMs,
          signal,
          pinnedIds.get(r.model),
          { instruction, wireRole }
        );
    const scored = result.status === "completed" ? { grade: grade(result.text, gold) } : {};
    save(cell + ".json", { ...r, startedAt, ...result, ...scored });
    remember(r, result);
    logger(
      `${i + 1}/${p.rows.length} ${arm} ${r.family} ${result.status}${scored.grade ? " " + (scored.grade.grounded ? "grounded" : scored.grade.correct ? "correct-only" : scored.grade.correct === null ? "unreadable-decision" : "incorrect") : ""}`
    );
  }
  summarize(dir, p);
}
const fatal = (status) =>
  [
    "model-unavailable",
    "unsupported",
    "identity-mismatch",
    "effort-unverified",
    "provider-error",
    "prompt-unverified",
  ].includes(status);
const help = `Usage: node run.mjs plan|check|run [--protocol benchmark|wording|role] [--models sol,terra,...] [--levels low,medium,high,xhigh] [--families id,...] [--bands bounded,multi-step,coupled,investigation] [--split development|holdout|all] [--repeats N] [--seed S] [--roster FILE] [--target 0.85] [--timeout SECONDS]\n       node run.mjs run ... --confirm N   (N = planned calls)\n       node run.mjs list\n       node run.mjs review [--families id,...]  (blind JSONL, offline)\n       node run.mjs audit RUN_NAME            (reproduce v3 grades, offline)\n       node run.mjs compare-v2 RUN_NAME       (read-only, identical public packets only)\n       node run.mjs report RUN_NAME\n       node run.mjs resume RUN_NAME --confirm N   (original full count)\nplan/list/report make no provider calls. check inspects the installed Pi catalog, not live inference.`;
function runPath(name) {
  if (!/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-f0-9]{8}$/.test(name ?? ""))
    throw Error("Invalid run name");
  const path = join(results, name);
  if (!lstatSync(path).isDirectory()) throw Error("Missing run directory");
  return path;
}
async function main() {
  const {
    positionals: [cmd = "plan", name, ...rest],
    values: o,
  } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(
      [
        "models",
        "levels",
        "families",
        "bands",
        "repeats",
        "seed",
        "timeout",
        "target",
        "roster",
        "split",
        "confirm",
        "protocol",
      ].map((n) => [n, { type: "string" }])
    ),
  });
  if (cmd === "help") {
    console.log(help);
    return;
  }
  if (
    rest.length ||
    (!["resume", "report", "audit", "compare-v2"].includes(cmd) && name) ||
    !["list", "plan", "check", "run", "resume", "report", "audit", "compare-v2", "review"].includes(
      cmd
    )
  )
    throw Error(help);
  if (cmd === "list") {
    console.table(
      catalog(o.protocol).map(({ id, mechanism, origin, band, kind, topic }) => ({
        id,
        mechanism,
        origin,
        band,
        kind,
        topic,
      }))
    );
    return;
  }
  let p, dir;
  if (cmd === "resume" || cmd === "report" || cmd === "audit" || cmd === "compare-v2") {
    if (Object.keys(o).some((k) => k !== "confirm"))
      throw Error("A saved run uses its frozen options");
    dir = runPath(name);
    p = json(join(dir, "manifest.json"));
    if (cmd === "compare-v2") {
      console.log(audit(dir, p, true));
      return;
    }
    if (p.format !== 3 || p.sourceDigest !== fingerprint())
      throw Error("Different benchmark version: retain the saved REPORT.md; start a new run");
    const auditResult = audit(dir, p);
    if (cmd === "audit") {
      console.log(auditResult);
      return;
    }
    if (cmd === "report") {
      summarize(dir, p);
      console.log(join(dir, "REPORT.md"));
      return;
    }
  } else {
    if (cmd === "review") {
      if (o.confirm || o.models || o.levels || o.roster)
        throw Error("Blind review does not select model settings");
      const preview = plan(
        { reader: { id: "offline", provider: o.protocol === "role" ? "ollama" : "offline" } },
        { ...o, models: "reader", levels: "low" }
      );
      for (const r of preview.rows) {
        const { instruction, prompt } = plannedPacket(preview, r);
        console.log(JSON.stringify({ id: r.promptHash, instruction, ticket: JSON.parse(prompt) }));
      }
      return;
    }
    p = plan(roster(json(o.roster ?? join(root, "models.json"))), o);
    console.log(
      `${p.rows.length} scheduled calls (${p.rows.length / (Object.keys(p.models).length * p.levels.length * p.repeats)} cases × ${Object.keys(p.models).length} models × ${p.levels.length} levels × ${p.repeats} repeats)`
    );
    if (cmd === "plan") return;
  }
  if (cmd !== "check" && o.confirm !== String(p.rows.length))
    throw Error(`Explicit --confirm ${p.rows.length} required. No requests made.`);
  const rt = await runtime(),
    bound = bindings(rt, p);
  if (cmd === "check") {
    console.log(JSON.stringify(bound, null, 2));
    return;
  }
  if (cmd === "resume") {
    if (
      p.sourceDigest !== fingerprint() ||
      p.sdk !== version("pi-coding-agent") ||
      p.piAI !== version("pi-ai") ||
      p.node !== process.version ||
      JSON.stringify(bound) !== JSON.stringify(p.bindings)
    )
      throw Error("Run configuration changed; start a new run");
  } else {
    mkdirSync(results, { recursive: true });
    dir = join(
      results,
      new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID().slice(0, 8)
    );
    mkdirSync(dir, { mode: 0o700 });
    mkdirSync(join(dir, "cells"), { mode: 0o700 });
    p.bindings = bound;
    save(join(dir, "manifest.json"), p);
    const packets = {};
    for (const r of p.rows)
      if (!Object.hasOwn(packets, r.promptHash)) packets[r.promptHash] = plannedPacket(p, r);
    save(join(dir, "packets.json"), { packets });
  }
  console.log(dir);
  const ctl = new AbortController();
  const cancel = () => ctl.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    await execute(dir, p, rt, ctl.signal, (s) => console.log(s));
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
  if (ctl.signal.aborted) process.exitCode = 130;
  const incomplete = p.rows.reduce(
    (count, _row, i) => count + Number(existing(dir, i).status !== "completed"),
    0
  );
  if (incomplete) {
    console.error(
      `${incomplete}/${p.rows.length} cells did not return gradable completions (see statuses).`
    );
    if (!process.exitCode) process.exitCode = 2;
  }
  console.log(join(dir, "REPORT.md"));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
