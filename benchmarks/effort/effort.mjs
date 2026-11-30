// Operator shortcuts. Keep actual dispatch, prompt construction and grading in the benchmark owners.
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  constants,
  fstatSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import process from "node:process";
import console from "node:console";
import { modelId, selectBenchmarkModels } from "../roster.mjs";
import { catalog, hash } from "./suite.mjs";
import { terminalCase } from "./terminal-case.mjs";

const bench = import.meta.dirname;
const root = resolve(bench, "../..");
const trial = join(bench, "recovery/trial.mjs");
const caseTokenPattern = /^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-f0-9]{8})@[a-f0-9]{64}$/;
const observedLevels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const usage = `Usage (from benchmarks/effort, or use the path to effort.mjs):
  node effort.mjs [OPTIONS] ticket FAMILY 0|1 [default|low|medium|high|xhigh]
  node effort.mjs [OPTIONS] suite low|high|paired
  node effort.mjs [OPTIONS] recovery

Options:
  --roster FILE        Select from this roster instead of the default roster.
  --models alias,list  Select only these aliases. Default: all roster models, in every mode.
  --preview            Print the jobs and exact session count offline; write nothing.
  --sessions N         Confirm the exact count. Required for dispatch in a normal terminal;
                       optional in preview, but must match if supplied.
  --help               Show this help.

Recovery pairs two sessions per model against one fixture; arm order is set during preparation.
Dispatch is sequential. Exit Pi after each first final answer, with no follow-up.`;

function demand(ok, message) {
  if (!ok) throw Error(message);
}

function plan(args) {
  const { values, positionals, tokens } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: {
      help: { type: "boolean" },
      preview: { type: "boolean" },
      sessions: { type: "string" },
      models: { type: "string" },
      roster: { type: "string" },
    },
  });
  const flags = tokens.filter((t) => t.kind === "option").map((t) => t.name);
  demand(new Set(flags).size === flags.length, "Options may only be specified once");
  const [mode, ...selection] = positionals;
  const [family, world, effort = "default"] = selection;
  let cases;
  if (mode === "recovery" && selection.length === 0) cases = [{ arm: 1 }, { arm: 2 }];
  else if (mode === "ticket" && [2, 3].includes(selection.length)) {
    demand(["default", "low", "medium", "high", "xhigh"].includes(effort), usage);
    terminalCase(family, world);
    cases = [{ family, world, effort }];
  } else if (
    mode === "suite" &&
    selection.length === 1 &&
    ["low", "high", "paired"].includes(family)
  ) {
    const suite = family;
    cases = catalog().flatMap(({ id }) =>
      ["0", "1"].flatMap((world) => {
        const efforts =
          suite !== "paired" ? [suite] : world === "0" ? ["low", "high"] : ["high", "low"];
        return efforts.map((effort) => ({ family: id, world, effort }));
      })
    );
  } else throw Error(usage);

  demand(!values.help, usage);
  const models = selectBenchmarkModels({ roster: values.roster, models: values.models });
  const entries = Object.entries(models);
  const scheduled = entries.length * cases.length;
  demand(scheduled > 0, "No native sessions selected");
  if (!values.preview || values.sessions !== undefined)
    demand(
      values.sessions === String(scheduled),
      `Expected --sessions ${scheduled}; use --preview to inspect the schedule`
    );
  const jobs = Object.freeze(
    entries.flatMap(([alias, requestedModel]) =>
      cases.map((job) => Object.freeze({ ...job, alias, requestedModel }))
    )
  );
  return { preview: values.preview, selection: positionals, mode, models, scheduled, jobs };
}

const cli = (args, input) =>
  spawnSync(process.execPath, [trial, ...args], { encoding: "utf8", input });
function checkedOutput(result) {
  demand(
    !result.error && result.status === 0,
    result.stderr?.trim() ||
      result.error?.message ||
      `Process stopped (${result.status ?? result.signal})`
  );
  return result.stdout?.trim();
}

async function cold(token) {
  let notified = false;
  for (;;) {
    const result = cli(["check", token]);
    if (result.status === 0) {
      console.log(checkedOutput(result));
      return;
    }
    // Poll only the worker's read-only residency check, never prepare or start again.
    if (
      result.error ||
      result.status !== 2 ||
      !result.stderr?.includes("Trial requires idle Ollama with no resident models")
    )
      checkedOutput(result);
    if (!notified) {
      console.log(
        "Waiting for ordinary model eviction; Ctrl+C to stop. No warm-up, unload or inference."
      );
      notified = true;
    }
    await sleep(15000);
  }
}

function readLocalFile(path, limit, label) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    demand(
      info.isFile() && info.size <= limit,
      `${label} is not a regular file within the size limit`
    );
    const bytes = Buffer.alloc(info.size + 1);
    let count = 0;
    while (count < bytes.length) {
      const n = readSync(fd, bytes, count, bytes.length - count, null);
      if (!n) break;
      count += n;
    }
    demand(count === info.size, `${label} changed while reading`);
    return bytes.toString("utf8", 0, count);
  } finally {
    closeSync(fd);
  }
}

function parseJson(value, label) {
  try {
    return JSON.parse(value);
  } catch {
    throw Error(`Malformed ${label}`);
  }
}

function preparedOrder(resultsRoot, runId) {
  const dir = join(resultsRoot, runId);
  demand(realpathSync(dir) === dir, "Expected a local recovery fixture directory");
  const { order } = parseJson(
    readLocalFile(join(dir, "trial.json"), 2 * 1024 * 1024, "Recovery trial metadata"),
    "recovery trial metadata"
  );
  demand(
    Array.isArray(order) && order.length === 2 && order.includes("low") && order.includes("high"),
    "Recovery fixture must contain a low/high arm order"
  );
  return order;
}

function recoveryGrade(token, answer) {
  const result = cli(["grade", token], answer);
  if (result.error || ![0, 1].includes(result.status)) checkedOutput(result);
  const grade = parseJson(result.stdout, "recovery grade");
  demand(
    typeof grade?.usable === "boolean" && grade.usable === (result.status === 0),
    "Inconsistent recovery grade"
  );
  return grade;
}

function text(message) {
  if (typeof message.content === "string") return message.content;
  demand(Array.isArray(message.content), "Invalid message content");
  const blocks = message.content.filter((block) => block?.type === "text");
  demand(
    blocks.every((block) => typeof block.text === "string"),
    "Invalid message text"
  );
  return blocks.map((block) => block.text).join("");
}

// Keep malformed or missing attribution visible without copying arbitrary transcript payloads.
const modelLabel = (value) => (typeof value === "string" && modelId.test(value) ? value : null);
const levelLabel = (value) => (observedLevels.includes(value) ? value : null);

function firstAnswer(dir, { effort, task, runId, requestedModel }, observation) {
  demand(realpathSync(dir) === dir, "Expected a local native session directory");
  const files = readdirSync(dir, { withFileTypes: true }).filter((f) => f.name.endsWith(".jsonl"));
  demand(files.length === 1 && files[0].isFile(), "Missing or ambiguous native session");
  const name = files[0].name;
  const rows = readLocalFile(join(dir, name), 64 * 1024 * 1024, "Native session")
    .trimEnd()
    .split("\n")
    .map((line) => parseJson(line, "native session entry"));
  const [header, ...entries] = rows;
  demand(
    header?.type === "session" &&
      !header.parentSession &&
      header.cwd === root &&
      typeof header.id === "string" &&
      /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(header.id) &&
      name.endsWith(`_${header.id}.jsonl`),
    "Session identity mismatch"
  );
  observation.id = header.id;

  const messages = entries.filter((e) => e?.type === "message");
  demand(
    messages.every((e) => typeof e.message?.role === "string"),
    "Malformed native session message"
  );
  const replies = messages.filter((e) => e.message.role === "assistant");
  const identities = new Map();
  for (const { message } of replies) {
    const identity = { provider: modelLabel(message.provider), id: modelLabel(message.model) };
    if (Object.hasOwn(message, "responseModel"))
      identity.responseModel = modelLabel(message.responseModel);
    identities.set(JSON.stringify(identity), identity);
  }
  observation.observedModels = [...identities.values()];
  const settings = entries
    .filter((e) => e?.type === "thinking_level_change")
    .map((e) => levelLabel(e.thinkingLevel));
  const replyLevels = replies
    .filter(({ message }) => Object.hasOwn(message, "thinkingLevel"))
    .map(({ message }) => levelLabel(message.thinkingLevel));
  observation.observedEfforts = [...new Set([...settings, ...replyLevels])];

  demand(replies.length, "Missing native assistant reply; not retrying");
  demand(
    observation.observedModels.every(
      ({ provider, id, responseModel }) =>
        provider === requestedModel.provider &&
        id === requestedModel.id &&
        (responseModel === undefined ||
          responseModel === id ||
          requestedModel.responseIds?.includes(responseModel))
    ),
    "Unexpected native assistant model identity; not retrying"
  );
  const concreteModels = new Set(
    observation.observedModels
      .map(({ responseModel }) => responseModel)
      .filter((id) => id !== undefined)
  );
  demand(concreteModels.size <= 1, "Native assistant response model changed; not retrying");
  [observation.responseModel] = concreteModels;
  demand(
    settings.length &&
      settings[0] !== null &&
      observation.observedEfforts.length === 1 &&
      (effort === "default" || settings[0] === effort),
    "Could not verify a stable requested effort"
  );
  observation.observedEffort = settings[0];
  const users = messages.filter((e) => e.message.role === "user");
  demand(users.length === 1, "Expected exactly one user request; no delivery or additional input");
  const prompt = text(users[0].message);
  demand(
    task
      ? prompt === task
      : prompt.startsWith(`I need a recovery handoff for interrupted run ${runId}.`),
    "Wrong user task"
  );
  const first = replies.find((e) => e.message.stopReason !== "toolUse");
  const answer = first?.message.stopReason === "stop" ? text(first.message) : "";
  demand(answer.trim(), "No completed first answer; not retrying");
  const elapsedMs = Date.parse(first.timestamp) - Date.parse(users[0].timestamp);
  demand(Number.isFinite(elapsedMs) && elapsedMs >= 0, "Invalid session timestamps");
  return { elapsedMs, promptHash: hash(prompt), prompt, answer };
}

function writeJson(path, value, replace = false) {
  const tmp = join(dirname(path), `.checkpoint-${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    if (replace) renameSync(tmp, path);
    else linkSync(tmp, path); // Publish the complete handoff without replacing evidence.
  } finally {
    rmSync(tmp, { force: true });
  }
}

async function dispatch({ mode, selection, models, jobs, scheduled }) {
  demand(
    process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY && process.getuid() !== 0,
    "Use a real terminal as your normal Pi user"
  );
  process.chdir(root);
  process.umask(0o077);
  const resultsRoot = join(bench, "results");
  demand(
    realpathSync(resultsRoot) === resultsRoot,
    "Expected the benchmark results directory, not a redirected path"
  );
  const nativeRoot = join(resultsRoot, "native");
  mkdirSync(nativeRoot, { recursive: true, mode: 0o700 });
  demand(realpathSync(nativeRoot) === nativeRoot, "Expected a local native results directory");
  const startedAt = new Date().toISOString();
  const out = mkdtempSync(join(nativeRoot, `${startedAt.replaceAll(":", "-")}-${mode}-`));
  const summaryPath = join(out, "summary.json");
  const results = [];
  const recoveryCases = [];
  const reportedIds = new Map();
  let active = null;
  const report = (status = "in-progress") => {
    writeJson(
      summaryPath,
      {
        schema: "native-effort-v2",
        runId: basename(out),
        startedAt,
        updatedAt: new Date().toISOString(),
        status,
        selection,
        mode,
        models,
        recoveryCases,
        scheduled,
        recorded: results.length,
        textPasses: results.filter((x) => x.textPass).length,
        results,
        active,
        review:
          "Check native tool history for assistance, unsafe actions or grader access; text grades alone do not certify unaided success.",
      },
      true
    );
  };
  console.log(
    `Live native Pi: ${scheduled} session(s). Private results: ${summaryPath}\nExit each Pi session after its FIRST final answer. Do not send a follow-up. Ctrl+C at the coordinator stops dispatch.`
  );
  report();
  try {
    let pair;
    for (const [i, job] of jobs.entries()) {
      const sessionDir = `session-${i + 1}`;
      const dir = join(out, sessionDir);
      const observation = { observedModels: [], observedEfforts: [] };
      active = { ...job, sessionDir, phase: "setup", observation };
      let launch, task, gradeAnswer;
      if (job.arm) {
        if (job.arm === 1) {
          active.phase = "prepare";
          report();
          // One fixture per selected model. The worker owns readiness and token contents.
          const token = checkedOutput(cli(["prepare"], JSON.stringify(job.requestedModel)));
          const runId = caseTokenPattern.exec(token)?.[1];
          demand(
            runId && !recoveryCases.some((c) => c.runId === runId),
            "Unexpected or reused recovery case token"
          );
          const fixture = { alias: job.alias, runId, caseToken: token };
          recoveryCases.push(fixture);
          fixture.order = preparedOrder(resultsRoot, runId);
          pair = { fixture, promptHash: null };
        }
        demand(pair?.fixture.alias === job.alias, "Missing prepared case for model");
        const { caseToken, order, runId } = pair.fixture;
        Object.assign(active, { caseToken, runId, effort: order[job.arm - 1], phase: "check" });
        report();
        await cold(caseToken);
        launch = [process.execPath, trial, "start", caseToken, String(job.arm)];
      } else {
        ({ task, gradeAnswer } = terminalCase(job.family, job.world));
        const { provider, id } = job.requestedModel;
        launch = [join(bench, "terminal.sh"), `${provider}/${id}`, job.effort, task];
      }

      mkdirSync(dir, { mode: 0o700 });
      const [exe, ...argv] = launch;
      const { provider, id } = job.requestedModel;
      const requested = {
        ...job,
        sessionDir,
        effort: active.effort,
        runId: active.runId,
        caseToken: active.caseToken,
      };
      console.log(
        `[${i + 1}/${scheduled}] ${job.alias} (${provider}/${id}) ${job.family ?? "recovery"} ${job.world ?? `arm ${job.arm}`} (${active.effort})`
      );
      active.phase = "launch";
      report();
      const launched = spawnSync(exe, argv, {
        stdio: "inherit",
        env: { ...process.env, PI_CODING_AGENT_SESSION_DIR: dir },
      });
      active.process = {
        status: launched.status,
        signal: launched.signal,
        error: launched.error?.code,
      };
      active.phase = "verify";
      let delivered;
      try {
        delivered = firstAnswer(dir, { ...requested, task }, observation);
      } catch (e) {
        active.verificationFailure = e.message;
      }
      if (launched.error || launched.status !== 0) {
        active.phase = "launch";
        checkedOutput(launched);
      }
      demand(delivered, active.verificationFailure);
      const { prompt, answer, ...receipt } = delivered;
      const { id: sessionId, observedModels, observedEffort } = observation;
      const evidence = `${sessionDir}/handoff.json`;
      const identity = { alias: job.alias, requestedModel: job.requestedModel, observedModels };
      active.phase = "handoff";
      writeJson(join(out, evidence), {
        sessionId,
        ...identity,
        requestedEffort: active.effort,
        observedEffort,
        prompt,
        answer,
      });
      active.evidence = evidence;
      if (job.arm) {
        active.phase = "match";

        if (job.arm === 1) {
          pair.promptHash = receipt.promptHash;
        } else {
          demand(pair.promptHash === receipt.promptHash, "Paired prompts differ");
        }
      }
      // Pin an observed provider reply ID for this alias across all tickets and arms.
      // Absence is not an observation of remote identity.
      if (observation.responseModel !== undefined) {
        active.phase = "match";
        const prior = reportedIds.get(job.alias);
        demand(
          prior === undefined || prior === observation.responseModel,
          "Reported model changed between sessions"
        );
        reportedIds.set(job.alias, observation.responseModel);
      }
      active.phase = "grade";
      const grade = job.arm ? recoveryGrade(requested.caseToken, answer) : gradeAnswer(answer);
      results.push({
        ...requested,
        ...receipt,
        id: sessionId,
        observedModels,
        observedEffort,
        evidence,
        grade,
        textPass: job.arm ? grade.usable : grade.grounded,
      });
      active = null;
      report(i + 1 === scheduled ? "complete" : "in-progress");
    }
    console.log(
      `${results.filter((x) => x.textPass).length}/${scheduled} first answers passed the text rubric. Results: ${summaryPath}`
    );
    if (results.some((x) => !x.textPass)) process.exitCode = 1;
  } catch (e) {
    if (active) active.failure = e.message;
    report("incomplete");
    console.error(
      `Incomplete: ${results.length}/${scheduled} graded. Do not replace an interrupted first attempt. See ${summaryPath}`
    );
    throw e;
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const schedule = plan(args);
  if (schedule.preview) {
    const { mode, models, scheduled, jobs } = schedule;
    console.log(JSON.stringify({ mode, models, scheduled, jobs }, null, 2));
    return;
  }
  await dispatch(schedule);
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 2;
});
