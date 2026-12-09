// Operator shortcuts. Keep actual dispatch, prompt construction and grading in the benchmark owners.
import { Buffer } from "node:buffer";
import { spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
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
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { packetProtocol, packetExit } from "./packet-profile.mjs";
import { packetOutcome } from "./packet-evidence.mjs";
import { nativeHandoff, recoveredTurn } from "./native-evidence.mjs";
import { ordinaryQuestions, callDigest } from "./finish-session.mjs";
import { withContinuation, withRunLock, scheduleDigest } from "./native-continuation.mjs";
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
  node effort.mjs [OPTIONS] suite low|medium|high|paired|triple
  node effort.mjs [OPTIONS] recovery
  node effort.mjs resume RUN_ID --preview [--roster FILE]
  node effort.mjs resume RUN_ID --sessions REMAINING [--accept-ungraded JOB | --accept-clarification JOB] [--retry-once] [--headless] [--roster FILE]
  Resume only a native suite or ticket, from its verified checkpoint. Never replay a claimed job.

Options:
  --workspace-control  Legacy tool-enabled control, NOT a packet benchmark. Not valid for triple.
  --check-models       With --preview, check offline model/effort catalog support.
  --roster FILE        Select from this roster instead of the default roster.
  --models alias,list  Select only these aliases. Default: all roster models, in every mode.
  --preview            Print the jobs and maximum session count offline; write nothing.
  --sessions N         Confirm the scheduled job count. Required for dispatch;
                       optional in preview, but must match if supplied.
  --retry-once         For ticket/suite: authorize at most one extra session per job on a
                       verified non-delivery (transient errors only for packets). Preserve both attempts.
  --headless           Hide the Pi display even in a terminal (automatic when redirected).
  --idle-seconds N     Stop on inactivity (default 600 seconds); not a total time limit.
  --help               Show this help.

Recovery pairs two sessions per model against one fixture; arm order is set during preparation.
Dispatch is sequential. Pi displays in the current terminal and closes automatically.`;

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
      "idle-seconds": { type: "string" },
      "retry-once": { type: "boolean" },
      "workspace-control": { type: "boolean" },
      "check-models": { type: "boolean" },
      headless: { type: "boolean" },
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
    ["low", "medium", "high", "paired", "triple"].includes(family)
  ) {
    const suite = family;
    const orders = [
      ["low", "medium", "high"],
      ["medium", "high", "low"],
      ["high", "low", "medium"],
    ];
    cases = catalog().flatMap(({ id }, index) =>
      ["0", "1"].flatMap((world) => {
        const efforts =
          suite === "triple"
            ? world === "0"
              ? orders[index % 3]
              : [...orders[index % 3]].reverse()
            : suite !== "paired"
              ? [suite]
              : world === "0"
                ? ["low", "high"]
                : ["high", "low"];
        return efforts.map((effort) => ({ family: id, world, effort }));
      })
    );
  } else throw Error(usage);

  demand(!values.help, usage);
  const packet = mode !== "recovery" && !values["workspace-control"];
  demand(
    !values["workspace-control"] || (mode !== "recovery" && family !== "triple"),
    "This mode does not allow --workspace-control"
  );
  demand(
    !values["check-models"] || (values.preview && packet),
    "--check-models requires a packet --preview"
  );
  const retryOnce = Boolean(values["retry-once"]);
  demand(
    !retryOnce || mode !== "recovery",
    "Recovery arms are frozen first attempts; --retry-once is for ticket/suite only"
  );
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
      cases.map((job) =>
        Object.freeze({
          ...job,
          alias,
          requestedModel,
          ...(packet ? { protocol: packetProtocol } : {}),
        })
      )
    )
  );
  const rawIdle = values["idle-seconds"] ?? "600";
  const idleSeconds = Number(rawIdle);
  demand(
    /^[1-9]\d*$/.test(rawIdle) && Number.isSafeInteger(idleSeconds * 1000),
    "Expected positive integer --idle-seconds"
  );
  return {
    packet,
    checkModels: !!values["check-models"],
    idleSeconds,
    retryOnce,
    maxSessions: scheduled * (retryOnce ? 2 : 1),
    showTui:
      !values.headless &&
      Boolean(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY),
    preview: values.preview,
    selection: positionals,
    mode,
    models,
    scheduled,
    jobs,
  };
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

async function cold(token, idleSeconds) {
  const deadline = performance.now() + idleSeconds * 1000;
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
    const remaining = deadline - performance.now();
    demand(remaining > 0, "Ollama remained resident past the idle limit; no session launched");
    await sleep(Math.min(15000, remaining));
  }
}

function readLocalFile(path, limit, label, checkpoint = false) {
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
    if (checkpoint) {
      fsyncSync(fd);
      syncDirectory(dirname(path));
    }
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

function firstAnswer(
  dir,
  { effort, task, runId, requestedModel, protocol },
  observation,
  { checkpoint = true, question } = {}
) {
  demand(realpathSync(dir) === dir, "Expected a local native session directory");
  const files = readdirSync(dir, { withFileTypes: true }).filter((f) => f.name.endsWith(".jsonl"));
  demand(
    files.length,
    `Pi did not leave a native JSONL in ${basename(dir)}; cannot verify the attempt. No retry.`
  );
  demand(files.length === 1 && files[0].isFile(), "Ambiguous or invalid native session");
  const name = files[0].name;
  demand(/^[A-Za-z0-9_.:-]+$/.test(name), "Unexpected native session filename");
  const rows = readLocalFile(join(dir, name), 64 * 1024 * 1024, "Native session", checkpoint)
    .trimEnd()
    .split("\n")
    .map((line) => parseJson(line, "native session entry"));
  const [header, ...entries] = rows;
  demand(
    header?.type === "session" &&
      !header.parentSession &&
      header.cwd === (protocol === packetProtocol ? "/" : root) &&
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
  if (concreteModels.size) [observation.responseModel] = concreteModels;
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
  if (protocol === packetProtocol) {
    demand(
      !question && !readdirSync(dir).some((f) => [".needs-input", ".clarification"].includes(f)),
      "Unexpected input in packet session; no retry"
    );
    const state = packetOutcome(entries, users[0], requestedModel, observation.observedEffort);
    const meta = { omittedErrors: state.omitted, redirects: state.redirects };
    if (state.kind === "redirect-limit")
      return {
        reason: "packet_lookup_limit",
        redirects: state.redirects,
        transcript: name,
        promptHash: hash(prompt),
      };
    if (state.kind === "transient") {
      observation.failure = { stopReason: "error", file: name, row: state.row, ...meta };
      return {
        deliveryError: `Transient provider/transport non-delivery in ${basename(dir)}/${name}, line ${state.row}.`,
      };
    }
    const answer = text(state.final.message),
      elapsedMs = Date.parse(state.final.timestamp) - Date.parse(users[0].timestamp);
    if (state.kind === "cutoff" || !answer.trim())
      return {
        reason: state.kind === "cutoff" ? "packet_output_limit" : "packet_empty_answer",
        transcript: name,
        row: rows.indexOf(state.final) + 1,
        promptHash: hash(prompt),
        packetReceipt: meta,
      };
    demand(
      Number.isFinite(elapsedMs) && elapsedMs >= 0,
      "Missing delivered packet text or invalid timing; no retry"
    );
    return { elapsedMs, promptHash: hash(prompt), prompt, answer, packetReceipt: meta };
  }
  if (question) {
    // On SIGTERM Pi may flush an error tool result and an empty aborted turn.
    // Neither is an answer. Only accept that exact tail for the intercepted call.
    const last = replies.findLast((e) => e.message.stopReason === "toolUse");
    const calls = last?.message.content?.filter?.((b) => b?.type === "toolCall");
    const call = calls?.[0];
    demand(
      last &&
        replies.slice(0, replies.indexOf(last)).every((e) => e.message.stopReason === "toolUse") &&
        messages.indexOf(users[0]) < messages.indexOf(last) &&
        calls?.length === 1 &&
        call.name === "questionnaire" &&
        typeof call.id === "string" &&
        call.id &&
        ordinaryQuestions(call.arguments),
      "Not an isolated, unanswered ordinary questionnaire call"
    );
    const tail = messages.slice(messages.indexOf(last) + 1).map((e) => e.message);
    demand(
      !tail.length ||
        (question === "observed" &&
          tail.length <= 2 &&
          tail[0].role === "toolResult" &&
          tail[0].toolName === "questionnaire" &&
          tail[0].toolCallId === call.id &&
          tail[0].isError === true &&
          (tail.length === 1 ||
            (tail[1].role === "assistant" &&
              tail[1].stopReason === "aborted" &&
              Array.isArray(tail[1].content) &&
              !tail[1].content.length))),
      "Unconfirmed questionnaire termination"
    );
    const files = readdirSync(dir);
    if (question === "legacy") {
      demand(
        replies.length === 1 &&
          messages.every((e) => ["assistant", "system", "user"].includes(e.message.role)) &&
          !files.includes(".clarification") &&
          readLocalFile(join(dir, ".needs-input"), 0, "Legacy prompt marker") === "",
        "Not a supported legacy questionnaire stop"
      );
    } else {
      demand(
        !files.includes(".needs-input") &&
          readLocalFile(join(dir, ".clarification"), 64, "Clarification marker") ===
            callDigest(call.id),
        "Questionnaire stop not confirmed; another prompt or mismatched request"
      );
    }
    return {
      reason: "clarification_requested",
      tool: "questionnaire",
      promptHash: hash(prompt),
      transcript: name,
      row: rows.indexOf(last) + 1,
    };
  }
  let first = replies.find((e) => e.message.stopReason !== "toolUse");
  let inSessionRecovery;
  // Native tickets and suites use this receipt; frozen recovery arms retain their rules.
  if (task && first?.message.stopReason === "error" && replies.length > 1) {
    const recovered = recoveredTurn(entries, users[0], requestedModel);
    if (recovered) {
      demand(
        !readdirSync(dir).some((f) => f === ".needs-input" || f === ".clarification"),
        "Operator input marker on an otherwise recovered turn; not retrying"
      );
      inSessionRecovery = {
        file: name,
        firstErrorRow: rows.indexOf(first) + 1,
        omittedErrors: recovered.omittedErrors,
        answerRow: rows.indexOf(recovered.answer) + 1,
      };
      first = recovered.answer;
    }
  }
  if (first?.message.stopReason === "error") {
    // Point to the exact private diagnostic without copying arbitrary provider text into logs.
    // An isolated first-reply error before tool use is a known non-delivery, not a wrong answer.
    const row = rows.indexOf(first) + 1;
    const errorMessagePresent =
      typeof first.message.errorMessage === "string" && !!first.message.errorMessage;
    const failure = { stopReason: "error", file: name, row, errorMessagePresent };
    observation.failure = failure;
    const reason =
      `Pi assistant error before a completed answer. See ${basename(dir)}/${name}, line ${row}` +
      (errorMessagePresent ? " (message.errorMessage)." : " (no error detail recorded).");
    if (
      replies.length === 1 &&
      !entries.some((e) => e?.type === "context_edit") &&
      messages.indexOf(first) > messages.indexOf(users[0]) &&
      messages.every((e) => ["user", "system", "assistant"].includes(e.message.role)) &&
      Array.isArray(first.message.content) &&
      first.message.content.every((b) => ["text", "thinking"].includes(b?.type))
    ) {
      return { deliveryError: reason };
    }
    throw Error(`${reason} Not replaying a multi-step or ambiguous attempt.`);
  }
  const answer = first?.message.stopReason === "stop" ? text(first.message) : "";
  demand(answer.trim(), "No completed first answer; not retrying");
  const elapsedMs = Date.parse(first.timestamp) - Date.parse(users[0].timestamp);
  demand(Number.isFinite(elapsedMs) && elapsedMs >= 0, "Invalid session timestamps");
  return {
    elapsedMs,
    promptHash: hash(prompt),
    prompt,
    answer,
    ...(inSessionRecovery ? { inSessionRecovery } : {}),
  };
}

function pinResponse(pins, alias, observed) {
  if (observed === undefined) return;
  const prior = pins.get(alias);
  demand(prior === undefined || prior === observed, "Reported model changed between sessions");
  pins.set(alias, observed);
}

function syncDirectory(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function writeJson(path, value, replace = false) {
  const tmp = join(dirname(path), `.checkpoint-${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    if (replace) renameSync(tmp, path);
    else linkSync(tmp, path); // Publish the complete handoff without replacing evidence.
    syncDirectory(dirname(path));
  } finally {
    rmSync(tmp, { force: true });
  }
}

// The supervisor may display Pi in a foreground terminal, but never feeds it operator input.
// Async ownership lets TERM/INT interrupt an active PTY even when only this pid is signalled.
function runSession(launch, dir, idleSeconds, showTui, stopAtQuestion, lockFd) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "python3",
      ["-I", join(bench, "unattended.py"), String(idleSeconds), String(process.pid), ...launch],
      {
        stdio: [
          showTui ? "inherit" : "ignore",
          showTui ? "inherit" : "ignore",
          "inherit",
          ...(lockFd === undefined ? [] : [lockFd]),
        ],
        env: {
          ...process.env,
          PI_CODING_AGENT_SESSION_DIR: dir,
          EFFORT_STOP_AT_QUESTION: stopAtQuestion ? "1" : "0",
          EFFORT_RUN_LOCK: lockFd === undefined ? "0" : "1",
        },
      }
    );
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
      child.kill("SIGTERM");
    };
    const signals = ["SIGTERM", "SIGINT", "SIGHUP"];
    for (const sig of signals) process.on(sig, cancel);
    child.once("error", reject);
    child.once("close", (status, signal) => {
      for (const sig of signals) process.off(sig, cancel);
      resolve({ status: cancelled ? 125 : status, signal });
    });
  });
}

async function dispatch(schedule, continuation, heldFd) {
  const { mode } = schedule;
  demand(
    process.platform === "linux" && process.getuid() !== 0,
    "Use Linux as your normal Pi user"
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
  const startedAt = continuation?.startedAt ?? new Date().toISOString();
  const out =
    continuation?.out ??
    mkdtempSync(join(nativeRoot, `${startedAt.replaceAll(":", "-")}-${mode}-`));
  syncDirectory(resultsRoot);
  syncDirectory(nativeRoot);
  const start = (fd) => dispatchOwned(out, startedAt, schedule, continuation, fd);
  // Resume admission already holds the same directory lock across validation and dispatch.
  return continuation || mode === "recovery" ? start(heldFd) : withRunLock(out, start);
}

async function dispatchOwned(
  out,
  startedAt,
  {
    mode,
    selection,
    models,
    jobs,
    scheduled,
    idleSeconds,
    retryOnce,
    maxSessions,
    showTui,
    packet,
    catalogHash,
  },
  continuation,
  lockFd
) {
  const resultsRoot = join(bench, "results");
  const summaryPath = join(out, "summary.json");
  const resumePolicy =
    mode === "recovery"
      ? {}
      : { ownerLock: "directory-flock-v1", scheduleHash: scheduleDigest(jobs) };
  const results = continuation?.results ?? [];
  const recoveryCases = [];
  const reportedIds = continuation?.reportedIds ?? new Map();
  if (continuation) {
    // The lock fences writers. The immutable snapshot is evidence, not a lock;
    // a crash between link and publication may leave this exact backup already present.
    const before = join(out, continuation.backup);
    try {
      linkSync(summaryPath, before);
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    syncDirectory(out);
    demand(
      hash(readLocalFile(before, 32 * 1024 * 1024, "Claimed checkpoint")) ===
        continuation.checkpointHash,
      "Checkpoint changed during continuation admission; no session launched"
    );
    // Publish evidence first. If interrupted before report(), the next owner
    // verifies this handoff instead of writing it again or dispatching the job.
    if (continuation.pendingHandoff) {
      const { path, value } = continuation.pendingHandoff;
      writeJson(join(out, path), value);
    }
  }
  let active = null,
    pauseReason;
  const report = (status = "in-progress") => {
    writeJson(
      summaryPath,
      {
        schema: packet
          ? "native-effort-v4"
          : mode === "recovery"
            ? "native-effort-v2"
            : "native-effort-v3",
        runId: basename(out),
        startedAt,
        updatedAt: new Date().toISOString(),
        status,
        selection,
        mode,
        models,
        ...(continuation ? { resumed: continuation.preview } : {}),
        recoveryCases,
        scheduled,
        execution: {
          interface: "native-tui",
          ...resumePolicy,
          ...(packet ? { measurement: packetProtocol, catalogHash } : {}),
          unattended: true,
          questionnairePolicy: packet
            ? "unavailable"
            : mode === "recovery"
              ? "stop"
              : "ungraded-ordinary-v1",
          display: showTui ? "terminal" : "headless",
          idleSeconds,
          retryOnce,
          maxSessions,
        },
        graded: results.filter((r) => r.grade !== undefined).length,
        ungraded: results.filter((r) => r.outcome === "ungraded").length,
        firstAttemptTextPasses: results.filter((r) => r.textPass && !r.failedAttempts?.length)
          .length,
        recorded: results.length,
        textPasses: results.filter((x) => x.textPass).length,
        results,
        active,
        ...(pauseReason ? { pauseReason } : {}),
        review:
          "Check native tool history for assistance, unsafe actions or grader access; text grades alone do not certify unaided success.",
      },
      true
    );
  };
  report(results.length === scheduled ? "complete" : "in-progress"); // Also finalize a reconciled last job with zero dispatch.
  if (continuation)
    console.log(
      `Checkpoint: ${continuation.preview.disposition}. Preserved ${continuation.preview.preservedGrades} grades. ${continuation.preview.remaining} unstarted jobs; at most ${continuation.preview.maxAdditionalSessions} additional sessions.`
    );
  console.log(
    `Live native Pi: ${scheduled} scheduled jobs; at most ${maxSessions} sessions. Display: ${showTui ? "native TUI in this terminal" : "headless"}. Private results: ${summaryPath}\nUnattended: native Pi sessions close automatically. Ctrl+C stops dispatch.`
  );
  try {
    let pair;
    const start = results.length;
    jobsLoop: for (let i = start; i < scheduled; i++) {
      const job = jobs[i];
      const primaryDir = `session-${i + 1}`;
      active = { ...job, sessionDir: primaryDir, phase: "setup" };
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
        await cold(caseToken, idleSeconds);
        launch = [process.execPath, trial, "start", caseToken, String(job.arm), "--auto-exit"];
      } else {
        ({ task, gradeAnswer } = terminalCase(job.family, job.world, job.protocol));
        const { provider, id } = job.requestedModel;
        launch = [
          join(bench, "terminal.sh"),
          packet ? "--packet" : "--auto-exit",
          `${provider}/${id}`,
          job.effort,
          task,
        ];
      }

      const failedAttempts = [];
      let requested, delivered, observation;
      let sessionDir = primaryDir;
      for (let attempt = 1; ; attempt++) {
        sessionDir = attempt === 1 ? primaryDir : `${primaryDir}-retry`;
        const dir = join(out, sessionDir);
        mkdirSync(dir, { mode: 0o700 });
        requested = {
          ...job,
          sessionDir,
          effort: active.effort,
          runId: active.runId,
          caseToken: active.caseToken,
        };
        observation = { observedModels: [], observedEfforts: [] };
        active = { ...requested, attempt, failedAttempts, observation, phase: "launch" };
        const { provider, id } = job.requestedModel;
        console.log(
          `[${i + 1}/${scheduled}] ${job.alias} (${provider}/${id}) ${job.family ?? "recovery"} ${job.world ?? `arm ${job.arm}`} (${active.effort})${attempt === 2 ? " [retry]" : ""}`
        );
        report();
        const launched = await runSession(
          launch,
          dir,
          idleSeconds,
          showTui,
          !packet && !job.arm,
          lockFd
        );
        active.process = launched;
        active.phase = "verify";
        try {
          delivered = firstAnswer(dir, { ...requested, task }, observation, {
            question: launched.status === 123 && !job.arm ? "observed" : undefined,
          });
        } catch (e) {
          active.verificationFailure = e.message;
        }
        if (
          !job.arm &&
          !active.verificationFailure &&
          ((launched.status === 123 && delivered?.reason === "clarification_requested") ||
            (packet &&
              launched.status === packetExit.lookups &&
              delivered?.reason === "packet_lookup_limit") ||
            (packet &&
              launched.status === packetExit.cutoff &&
              delivered?.reason === "packet_output_limit") ||
            (packet && launched.status === 0 && delivered?.reason === "packet_empty_answer"))
        ) {
          pinResponse(reportedIds, job.alias, observation.responseModel);
          console.log(
            packet
              ? `${job.alias}: ${delivered.reason}; job ${i + 1} ungraded. No retry.`
              : `${job.alias} requested clarification via questionnaire; job ${i + 1} ungraded. No answer or retry.`
          );
          results.push({
            ...requested,
            ...observation,
            ...delivered,
            ...(failedAttempts.length ? { failedAttempts } : {}),
            outcome: "ungraded",
          });
          active = null;
          report(i + 1 === scheduled ? "complete" : "in-progress");
          continue jobsLoop;
        }
        if (launched.status !== 0) {
          active.phase = "launch";
          if (packet && launched.status === packetExit.profile)
            throw Error(
              "Packet capability, identity, or outgoing request mismatch; stopped before further dispatch. No retry."
            );
          if (launched.status === 123)
            throw Error(
              `Unverified clarification stop: ${active.verificationFailure ?? "unexpected session mode"}`
            );
          if (launched.status === 124)
            throw Error(
              `Session inactive for ${idleSeconds}s; check setup, provider or pending UI. No retry.`
            );
          if (launched.status === 125)
            throw Error("Operator input required or session interrupted; no approval or retry.");
          checkedOutput(launched);
        }
        demand(!active.verificationFailure, active.verificationFailure);
        demand(!delivered.reason, "Non-delivery termination does not match process status");
        if (!delivered.deliveryError) break;
        pinResponse(reportedIds, job.alias, observation.responseModel);
        failedAttempts.push({
          attempt,
          sessionDir,
          ...observation,
          reason: delivered.deliveryError,
        });
        active.verificationFailure = delivered.deliveryError;
        if (!retryOnce) throw Error(`${delivered.deliveryError} No retry authorized.`);
        console.error(delivered.deliveryError);
        if (attempt === 1) {
          report();
          if (packet) await sleep(2000 + Math.random() * 2000); // Pi already backed off within the session.
          continue;
        }
        console.error(`Job ${i + 1} ungraded after two errors; continuing without another retry.`);
        const previous = results.at(-1);
        const outage =
          packet &&
          i > start &&
          previous?.outcome === "ungraded" &&
          previous.failedAttempts?.length === 2 &&
          previous.requestedModel.provider === job.requestedModel.provider &&
          jobs[i + 1]?.requestedModel.provider === job.requestedModel.provider;
        results.push({ ...requested, outcome: "ungraded", failedAttempts });
        active = null;
        if (outage) {
          pauseReason = "provider_outage";
          throw Error(
            "Two consecutive jobs exhausted both sessions on the same provider. Paused before the next job; preview and resume when service recovers."
          );
        }
        report(i + 1 === scheduled ? "complete" : "in-progress");
        continue jobsLoop;
      }
      const { prompt, answer, ...receipt } = delivered;
      const { id: sessionId, observedModels, observedEffort } = observation;
      const evidence = `${sessionDir}/handoff.json`;
      active.phase = "handoff";
      writeJson(join(out, evidence), nativeHandoff(requested, observation, { prompt, answer }));
      active.evidence = evidence;
      if (job.arm) {
        active.phase = "match";

        if (job.arm === 1) {
          pair.promptHash = receipt.promptHash;
        } else {
          demand(pair.promptHash === receipt.promptHash, "Paired prompts differ");
        }
      }
      pinResponse(reportedIds, job.alias, observation.responseModel);
      active.phase = "grade";
      const grade = job.arm ? recoveryGrade(requested.caseToken, answer) : gradeAnswer(answer);
      results.push({
        ...requested,
        outcome: "graded",
        ...(failedAttempts.length ? { failedAttempts } : {}),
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
      `${results.filter((x) => x.textPass).length}/${scheduled} jobs passed the text rubric; ${results.filter((r) => r.failedAttempts?.length).length} retried, ${results.filter((r) => r.outcome === "ungraded").length} ungraded. Results: ${summaryPath}`
    );
    if (results.some((r) => r.outcome === "ungraded")) process.exitCode = 2;
    else if (results.some((x) => !x.textPass)) process.exitCode = 1;
  } catch (e) {
    if (active) active.failure = e.message;
    report("incomplete");
    console.error(
      `Incomplete: ${results.length}/${scheduled} recorded. Do not replace an interrupted first attempt. See ${summaryPath}`
    );
    throw e;
  }
}

async function checkModels(schedule) {
  const { packetModelChecks } = await import("./recovery/evaluator.mjs");
  return packetModelChecks(schedule, root);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  if (args[0] === "resume") {
    await withContinuation(
      args.slice(1),
      { bench, plan, firstAnswer, readLocalFile, pinResponse },
      async (continuation, fd) => {
        if (continuation.schedule.preview)
          console.log(JSON.stringify(continuation.preview, null, 2));
        else {
          if (continuation.schedule.packet && continuation.preview.remaining)
            demand(
              hash(JSON.stringify(await checkModels(continuation.schedule))) ===
                continuation.schedule.catalogHash,
              "Pi runtime or model configuration changed; no session launched"
            );
          await dispatch(continuation.schedule, continuation, fd);
        }
      }
    );
    return;
  }
  const schedule = plan(args);
  if (schedule.preview) {
    const { mode, models, scheduled, jobs } = schedule;
    console.log(
      JSON.stringify(
        {
          mode,
          ...(schedule.packet ? { measurement: packetProtocol } : {}),
          ...(schedule.checkModels ? { modelChecks: await checkModels(schedule) } : {}),
          models,
          scheduled,
          idleSeconds: schedule.idleSeconds,
          retryOnce: schedule.retryOnce,
          maxSessions: schedule.maxSessions,
          jobs,
        },
        null,
        2
      )
    );
    return;
  }
  if (schedule.packet) schedule.catalogHash = hash(JSON.stringify(await checkModels(schedule)));
  await dispatch(schedule);
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 2;
});
