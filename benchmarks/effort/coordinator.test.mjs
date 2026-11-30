import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { test } from "node:test";

const source = import.meta.dirname;
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const customModels = {
  cedar: { provider: "fixture-one", id: "cedar:cloud", responseIds: ["cedar", "cedar-v2"] },
  elm: { provider: "fixture-two", id: "elm" },
};

function workspace(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "effort-coordinator-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const benchmarks = join(root, "benchmarks");
  const bench = join(benchmarks, "effort");
  const results = join(bench, "results");
  mkdirSync(join(bench, "recovery"), { recursive: true });
  mkdirSync(results);
  cpSync(resolve(source, "../roster.mjs"), join(benchmarks, "roster.mjs"));
  cpSync(resolve(source, "../models.json"), join(benchmarks, "models.json"));
  for (const name of [
    "cases",
    "contracts.mjs",
    "controls.mjs",
    "effort.mjs",
    "suite.mjs",
    "terminal-case.mjs",
  ])
    cpSync(join(source, name), join(bench, name), { recursive: true });
  writeFileSync(join(bench, "custom.json"), JSON.stringify(customModels));
  return { bench, results };
}

const safeQuote = (arg) => "'" + arg.replaceAll("'", "'\\''") + "'";
function run(bench, args, { tty = false, fault } = {}) {
  const node = [process.execPath, "effort.mjs", ...args];
  const [exe, ...argv] = tty
    ? ["script", "-qec", node.map(safeQuote).join(" "), "/dev/null"]
    : node;
  const result = spawnSync(exe, argv, {
    cwd: bench,
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...(fault ? { FIXTURE_FAULT: fault } : {}) },
  });
  assert.ifError(result.error);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function preview(bench, ...args) {
  const result = run(bench, ["--preview", ...args]);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("native previews default to all roster models in every mode and write nothing", (t) => {
  const { bench, results } = workspace(t);
  const aliases = Object.keys(readJson(resolve(source, "../models.json"))).sort();
  for (const [args, perModel] of [
    [["ticket", "byte-range", "0"], 1],
    [["recovery"], 2],
    [["suite", "low"], 128],
    [["suite", "high"], 128],
    [["suite", "paired"], 256],
  ]) {
    const schedule = preview(bench, ...args);
    assert.equal(schedule.scheduled, aliases.length * perModel);
    assert.equal(schedule.jobs.length, schedule.scheduled);
    assert.deepEqual(Object.keys(schedule.models).sort(), aliases);
    for (const alias of aliases) {
      const jobs = schedule.jobs.filter((job) => job.alias === alias);
      assert.equal(jobs.length, perModel);
      for (const job of jobs) assert.deepEqual(job.requestedModel, schedule.models[alias]);
    }
  }
  assert.deepEqual(readdirSync(results), []);
});

test("custom rosters and model filters bind exact jobs; missing or wrong confirmation cannot dispatch", (t) => {
  const { bench, results } = workspace(t);
  const roster = ["--roster", "custom.json"];
  const recovery = preview(bench, "recovery", ...roster, "--sessions", "4");
  assert.deepEqual(recovery.models, customModels);
  assert.deepEqual(
    recovery.jobs.map(({ alias, arm }) => [alias, arm]),
    [
      ["cedar", 1],
      ["cedar", 2],
      ["elm", 1],
      ["elm", 2],
    ]
  );
  const ticket = preview(bench, ...roster, "ticket", "byte-range", "1", "xhigh", "--models", "elm");
  assert.equal(ticket.scheduled, 1);
  assert.deepEqual(ticket.jobs, [
    {
      alias: "elm",
      requestedModel: customModels.elm,
      family: "byte-range",
      world: "1",
      effort: "xhigh",
    },
  ]);
  const paired = preview(bench, "suite", "paired", ...roster, "--models", "elm,cedar");
  assert.equal(paired.scheduled, 512);
  for (const alias of ["elm", "cedar"])
    assert.deepEqual(
      paired.jobs
        .filter((job) => job.family === "byte-range" && job.alias === alias)
        .map(({ world, effort }) => [world, effort]),
      [
        ["0", "low"],
        ["0", "high"],
        ["1", "high"],
        ["1", "low"],
      ]
    );
  for (const [args, error] of [
    [["--preview", "recovery", ...roster, "--sessions", "2"], /Expected --sessions 4/],
    [["--preview", "suite", "paired", "--sessions", "256"], /Expected --sessions/],
    [["recovery", ...roster], /Expected --sessions 4/],
    [["ticket", "byte-range", "1", ...roster, "--models", "elm"], /Expected --sessions 1/],
    [["recovery", ...roster, "--sessions", "4"], /Use a real terminal/],
    [["recovery", ...roster, "--sessions", "4", "--sessions", "2"], /only be specified once/],
  ]) {
    const result = run(bench, args);
    assert.equal(result.status, 2);
    assert.match(result.stderr, error);
    assert.equal(result.stdout, "");
  }
  assert.deepEqual(readdirSync(results), []);
});

// A stand-in for the worker protocol, not the worker's own admission or rubric.
// It does not run a provider. It writes Pi-format transcript fixtures for start.
const trialFixture = String.raw`
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import console from "node:console";
const [action, token, arm] = process.argv.slice(2);
const trace = join(import.meta.dirname, "trace.jsonl");
const dir = join(import.meta.dirname, "..", "results");
const log = (record) => appendFileSync(trace, JSON.stringify({ action, ...record }) + "\n");
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
if (action === "prepare") {
  assert.equal(process.argv.length, 3);
  const model = JSON.parse(readFileSync(0, "utf8"));
  const cedar = model.id === "cedar:cloud";
  const id = "2026-01-01T00-00-00-000Z-" + (cedar ? "11111111" : "22222222");
  const prepared = id + "@" + (cedar ? "a" : "b").repeat(64);
  mkdirSync(join(dir, id)); // A second prepare for this model is an error.
  writeFileSync(join(dir, id, "trial.json"), JSON.stringify({ model, order: cedar ? ["high", "low"] : ["low", "high"], token: prepared }));
  log({ model, token: prepared });
  console.log(prepared);
} else {
  const [id] = token.split("@");
  const { model, order, token: prepared } = json(join(dir, id, "trial.json"));
  assert.equal(token, prepared);
  log({ token, ...(arm ? { arm: Number(arm) } : {}) });
  if (action === "check") console.log("READY fixture");
  else if (action === "grade") {
    assert.equal(readFileSync(0, "utf8"), "Handoff for " + id);
    console.log(JSON.stringify({ usable: true }));
  } else if (action === "start") {
    assert.ok(process.stdin.isTTY);
    const fault = model.id === "cedar:cloud" && arm === "2" ? process.env.FIXTURE_FAULT : undefined;
    const timestamp = "2026-01-01T00:00:00.000Z";
    const effort = order[Number(arm) - 1];
    const assistant = {
      role: "assistant", provider: model.provider, model: model.id, thinkingLevel: effort,
      ...(model.responseIds ? { responseModel: model.responseIds[fault === "pair-identity" ? 1 : 0] } : {}),
    };
    const msg = (message) => ({ type: "message", timestamp, message });
    const sessionId = id + "-" + arm;
    const rows = [
      { type: "session", id: sessionId, cwd: process.cwd() },
      { type: "thinking_level_change", thinkingLevel: effort },
      msg({ role: "user", content: "I need a recovery handoff for interrupted run " + id + "." + (fault === "prompt" ? " Changed prompt." : "") }),
      msg({ ...assistant, stopReason: "toolUse", content: [],
        ...(fault === "provider" ? { provider: "other-provider" } : {}),
        ...(fault === "model" ? { model: "cedar" } : {}),
        ...(fault === "response" ? { responseModel: model.responseIds[1] } : {}),
        ...(fault === "effort" ? { thinkingLevel: "medium" } : {}),
      }),
      msg({ ...assistant, stopReason: "stop", content: [{ type: "text", text: "Handoff for " + id }] }),
    ];
    writeFileSync(join(process.env.PI_CODING_AGENT_SESSION_DIR, "native_" + sessionId + ".jsonl"), rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
    if (fault === "exit") process.exitCode = 7;
  } else throw Error("Unexpected fixture action");
}
`;

const noPty = process.getuid?.() === 0 || spawnSync("script", ["--version"]).error;
function recoveryTrial(t, fault) {
  const { bench, results } = workspace(t);
  const recovery = join(bench, "recovery");
  writeFileSync(join(recovery, "trial.mjs"), trialFixture);
  const runResult = run(bench, ["recovery", "--roster", "custom.json", "--sessions", "4"], {
    tty: true,
    fault,
  });
  assert.equal(runResult.status, fault ? 2 : 0, runResult.stdout + runResult.stderr);
  const trace = readFileSync(join(recovery, "trace.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
  const native = join(results, "native");
  const dirs = readdirSync(native);
  assert.equal(dirs.length, 1);
  const out = join(native, dirs[0]);
  return { trace, out, summary: readJson(join(out, "summary.json")), ttyOutput: runResult.stdout };
}

test(
  "paired recovery prepares exact entries once each and reuses only that model's token",
  { skip: Boolean(noPty) },
  (t) => {
    const { trace, out, summary } = recoveryTrial(t);
    assert.equal(summary.status, "complete");
    assert.equal(summary.recorded, 4);
    assert.equal(summary.textPasses, 4);
    const prepared = trace.filter(({ action }) => action === "prepare");
    assert.deepEqual(
      prepared.map(({ model }) => model),
      Object.values(customModels)
    );
    assert.equal(new Set(prepared.map(({ token }) => token)).size, 2);
    for (const [i, { token }] of prepared.entries()) {
      const alias = Object.keys(customModels)[i];
      const expectedEfforts = i ? ["low", "high"] : ["high", "low"];
      assert.deepEqual(
        trace.filter((entry) => entry.token === token).map(({ action, arm }) => [action, arm]),
        [
          ["prepare", undefined],
          ["check", undefined],
          ["start", 1],
          ["grade", undefined],
          ["check", undefined],
          ["start", 2],
          ["grade", undefined],
        ]
      );
      const arms = summary.results.filter((job) => job.alias === alias);
      assert.deepEqual(
        arms.map(({ caseToken, arm, observedEffort }) => [caseToken, arm, observedEffort]),
        expectedEfforts.map((effort, j) => [token, j + 1, effort])
      );
      assert.equal(arms[0].promptHash, arms[1].promptHash);
      assert.notEqual(arms[0].id, arms[1].id);
      for (const job of arms) {
        const handoff = readJson(join(out, job.evidence));
        assert.equal(handoff.sessionId, job.id);
        assert.deepEqual(handoff.requestedModel, customModels[alias]);
        const { provider, id, responseIds } = customModels[alias];
        assert.deepEqual(handoff.observedModels, [
          { provider, id, ...(responseIds ? { responseModel: responseIds[0] } : {}) },
        ]);
        assert.deepEqual(handoff.observedModels, job.observedModels);
      }
    }
  }
);

for (const [fault, error] of [
  ["provider", /Unexpected native assistant model identity/],
  ["model", /Unexpected native assistant model identity/],
  ["response", /Native assistant response model changed/],
  ["pair-identity", /Reported model changed between sessions/],
  ["effort", /stable requested effort/],
  ["prompt", /Paired prompts differ/],
  ["exit", /Process stopped \(7\)/],
]) {
  test(
    `recovery stops on ${fault} drift or failure, preserving the ungraded attempt`,
    { skip: Boolean(noPty) },
    (t) => {
      const { trace, out, summary, ttyOutput } = recoveryTrial(t, fault);
      assert.match(ttyOutput, error);
      assert.equal(summary.status, "incomplete");
      assert.equal(summary.scheduled, 4);
      assert.equal(summary.recorded, 1);
      assert.equal(summary.active.alias, "cedar");
      assert.equal(summary.active.arm, 2);
      assert.deepEqual(
        trace.map(({ action }) => action),
        ["prepare", "check", "start", "grade", "check", "start"]
      );
      const dir = join(out, summary.active.sessionDir);
      assert.equal(readdirSync(dir).filter((name) => name.endsWith(".jsonl")).length, 1);
      assert.equal(
        existsSync(join(dir, "handoff.json")),
        ["prompt", "pair-identity"].includes(fault)
      );
      if (fault === "provider")
        assert.equal(summary.active.observation.observedModels[0].provider, "other-provider");
      if (fault === "model") assert.equal(summary.active.observation.observedModels[0].id, "cedar");
      if (fault === "effort")
        assert.deepEqual(summary.active.observation.observedEfforts, ["low", "medium"]);
      if (fault === "exit") assert.equal(summary.active.process.status, 7);
    }
  );
}
