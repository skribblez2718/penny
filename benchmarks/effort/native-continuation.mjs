// Resume is forward-only: a native session directory is a spend claim, not proof of delivery.
import { spawnSync } from "node:child_process";
import { closeSync, constants, openSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { URL } from "node:url";
import { isDeepStrictEqual as equal, parseArgs } from "node:util";
import { packetProtocol } from "./packet-profile.mjs";
import { nativeHandoff } from "./native-evidence.mjs";
import { roster } from "../roster.mjs";
import { hash } from "./suite.mjs";
import { terminalCase } from "./terminal-case.mjs";

function demand(ok, message) {
  if (!ok) throw Error(message);
}
const limit = 32 * 1024 * 1024;
const matches = (record, subset) =>
  record &&
  Object.entries(subset).every(([k, v]) => Object.hasOwn(record, k) && equal(record[k], v));
const info = (name, n) => (n === 1 ? name : `${name}-retry`);
const snapshotName = (digest) => `summary.before-resume.${digest}.json`;
const runPattern = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z-(suite|ticket)-[a-zA-Z0-9]{6}$/;
function json(bytes) {
  try {
    return JSON.parse(bytes);
  } catch {
    throw Error("Malformed native checkpoint evidence");
  }
}

// Linux flock belongs to the shared open file description, not the short-lived
// flock utility. Kernel releases it on coordinator death; no PID/stale-file guessing.
export async function withRunLock(out, action) {
  demand(realpathSync(out) === out, "Redirected native run directory");
  const fd = openSync(out, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    const lock = spawnSync("/usr/bin/flock", ["-n", "-E", "75", "3"], {
      stdio: ["ignore", "ignore", "ignore", fd],
      env: {},
    });
    demand(lock.status !== 75, "Native run has a live owner; no resume");
    demand(lock.status === 0, "Cannot acquire native run lock (requires Linux util-linux flock)");
    return await action(fd);
  } finally {
    closeSync(fd);
  }
}

export function scheduleDigest(jobs) {
  const cases = new Map();
  for (const { family, world, protocol } of jobs) {
    const key = `${family}:${world}`;
    if (!cases.has(key)) cases.set(key, terminalCase(family, world, protocol).fingerprint);
  }
  const inputs = [jobs, [...cases]];
  // Pin the experiment, not the resume/repair machinery. Preserve the exact
  // legacy digest for archived workspace controls.
  if (jobs[0]?.protocol === packetProtocol)
    inputs.push(
      [
        "packet-profile.mjs",
        "packet-wire.mjs",
        "terminal.sh",
        "suite.mjs",
        "contracts.mjs",
        "cases/patches.mjs",
      ].map((name) => hash(readFileSync(new URL(name, import.meta.url))))
    );
  return hash(JSON.stringify(inputs));
}

export function withContinuation(args, deps, consume) {
  const { values, positionals, tokens } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: {
      preview: { type: "boolean" },
      sessions: { type: "string" },
      "accept-clarification": { type: "string" },
      "accept-ungraded": { type: "string" },
      "retry-once": { type: "boolean" },
      "workspace-control": { type: "boolean" },
      headless: { type: "boolean" },
      roster: { type: "string" },
    },
  });
  const flags = tokens.filter((t) => t.kind === "option").map((t) => t.name);
  demand(flags.length === new Set(flags).size, "Duplicate resume option");
  const [id] = positionals;
  demand(
    positionals.length === 1 && runPattern.test(id),
    "Expected an exact native suite or ticket run ID, not a path"
  );
  const out = join(deps.bench, "results", "native", id);
  return withRunLock(out, (fd) => consume(inspect(out, id, values, deps), fd));
}

function restoreSchedule(s, id, values, plan) {
  demand(
    s?.runId === id &&
      s.mode === runPattern.exec(id)[1] &&
      equal(s.recoveryCases, []) &&
      Array.isArray(s.selection) &&
      s.selection[0] === s.mode &&
      s.selection.slice(1).every((v) => typeof v === "string" && !v.startsWith("-")),
    "Unexpected native run metadata"
  );
  const exec = s.execution;
  demand(
    exec?.unattended === true &&
      exec.interface === "native-tui" &&
      typeof exec.retryOnce === "boolean" &&
      Number.isSafeInteger(exec.idleSeconds) &&
      exec.idleSeconds > 0 &&
      ["native-effort-v2", "native-effort-v3", "native-effort-v4"].includes(s.schema),
    "Unsupported native execution settings"
  );
  demand(
    s.status === "incomplete" ||
      (s.status === "in-progress" && exec.ownerLock === "directory-flock-v1"),
    "Run is complete or lacks a safely stopped checkpoint"
  );
  const packet = s.schema === "native-effort-v4";
  demand(
    packet
      ? /^[a-f0-9]{64}$/.test(exec.catalogHash) &&
          exec.measurement === packetProtocol &&
          exec.ownerLock === "directory-flock-v1" &&
          !values["workspace-control"]
      : !exec.measurement && (values.preview || values["workspace-control"]),
    "Measurement profile mismatch: legacy live resume requires --workspace-control"
  );
  const saved = roster(s.models);
  const schedule = plan([
    ...s.selection,
    ...(packet ? [] : ["--workspace-control"]),
    "--preview",
    "--models",
    Object.keys(saved).join(","),
    "--idle-seconds",
    String(exec.idleSeconds),
    ...(exec.retryOnce ? ["--retry-once"] : []),
    ...(values.roster === undefined ? [] : ["--roster", values.roster]),
    ...(values.headless ? ["--headless"] : []),
  ]);
  demand(
    equal(schedule.models, saved) &&
      s.scheduled === schedule.scheduled &&
      exec.maxSessions === schedule.maxSessions,
    "Roster or suite schedule has changed"
  );
  if (exec.ownerLock || exec.scheduleHash)
    demand(
      exec.ownerLock === "directory-flock-v1" &&
        exec.scheduleHash === scheduleDigest(schedule.jobs),
      "Frozen schedule, prompts or rubric keys have changed"
    );
  return packet ? { ...schedule, catalogHash: exec.catalogHash } : schedule;
}

function inventory(out, recorded, scheduled, retryOnce) {
  const claims = new Set();
  for (const entry of readdirSync(out, { withFileTypes: true })) {
    if (
      entry.isFile() &&
      (/^summary(?:\.before-resume(?:\.[a-f0-9]{64})?)?\.json$/.test(entry.name) ||
        /^\.checkpoint-[0-9a-f-]{36}\.tmp$/.test(entry.name))
    )
      continue;
    const m = /^session-([1-9]\d*)(-retry)?$/.exec(entry.name);
    demand(
      m &&
        entry.isDirectory() &&
        Number(m[1]) <= Math.min(scheduled, recorded + 1) &&
        (!m[2] || retryOnce),
      "Unexpected or redirected attempt outside the checkpoint frontier"
    );
    claims.add(entry.name);
  }
  for (let n = 1; n <= recorded; n++)
    demand(claims.has(`session-${n}`), `Missing recorded attempt ${n}`);
  demand(
    !claims.has(`session-${recorded + 1}-retry`) || claims.has(`session-${recorded + 1}`),
    "Orphan retry without first attempt"
  );
  return claims;
}

// Rederive each recorded outcome from the private native evidence. Use only
// paths derived from its scheduled index, never a path supplied by a result.
function evidenceReader(out, deps, reportedIds) {
  const seen = new Set();
  function observe(observed, job) {
    demand(!seen.has(observed.id), "Duplicate native session identity");
    seen.add(observed.id);
    deps.pinResponse(reportedIds, job.alias, observed.responseModel);
  }
  return (job, name, kind, stoppedObservation) => {
    const dir = join(out, name),
      { task, gradeAnswer } = terminalCase(job.family, job.world, job.protocol),
      observed = {};
    const question =
      kind === "probe-legacy" ? "legacy" : ["legacy", "observed"].includes(kind) ? kind : undefined;
    let receipt;
    try {
      receipt = deps.firstAnswer(dir, { ...job, task }, observed, { checkpoint: false, question });
    } catch (error) {
      // An unclassified frontier stays unknown. Recorded evidence and cross-session
      // identity conflicts must still fail verification, never fall through to a grade.
      if (["probe-legacy", "probe-recovery"].includes(kind)) return undefined;
      throw error;
    }
    if (kind === "failure") {
      demand(receipt.deliveryError, "Missing verified assistant error");
      observe(observed, job);
      return { sessionDir: name, ...observed, reason: receipt.deliveryError };
    }
    const recover = kind === "probe-recovery";
    if (recover && !receipt.inSessionRecovery) return undefined;
    if (kind === "ungraded-packet")
      demand(
        ["packet_lookup_limit", "packet_output_limit", "packet_empty_answer"].includes(
          receipt.reason
        ),
        "Missing ungraded packet evidence"
      );
    if (!recover && kind !== "grade") {
      observe(observed, job);
      return { ...observed, ...receipt };
    }
    const { prompt, answer, ...timing } = receipt;
    demand(typeof answer === "string", "Missing final answer");
    const handoff = nativeHandoff(job, observed, { prompt, answer });
    if (recover) {
      const { file, firstErrorRow } = receipt.inSessionRecovery;
      const { failure, ...oldIdentity } = stoppedObservation;
      demand(
        equal(oldIdentity, observed) &&
          matches(failure, { file, row: firstErrorRow, stopReason: "error" }),
        "Recovered turn does not match the stopped verifier observation"
      );
    } else {
      demand(
        equal(handoff, json(deps.readLocalFile(join(dir, "handoff.json"), limit, "Handoff"))),
        `Handoff mismatch in ${name}`
      );
    }
    const grade = gradeAnswer(answer);
    observe(observed, job);
    const graded = {
      ...timing,
      id: observed.id,
      observedEffort: observed.observedEffort,
      observedModels: observed.observedModels,
      evidence: `${name}/handoff.json`,
      grade,
      textPass: grade.grounded,
      outcome: "graded",
    };
    return recover ? { graded, pendingHandoff: { path: graded.evidence, value: handoff } } : graded;
  };
}

function verifyPrefix(s, jobs, out, claims, read, readLocalFile) {
  for (const [i, r] of s.results.entries()) {
    const job = jobs[i],
      base = `session-${i + 1}`,
      retried = claims.has(`${base}-retry`),
      last = info(base, retried ? 2 : 1);
    demand(
      matches(r, job) && r.sessionDir === last,
      `Job ${i + 1} does not match its scheduled attempt`
    );
    const failures = r.failedAttempts ?? [];
    if (r.reason === "interrupted_unknown") {
      // The original, content-addressed checkpoint retains the exact launch state,
      // even for a mkdir-before-checkpoint crash with no transcript or active row.
      demand(
        r.outcome === "ungraded" &&
          !("grade" in r) &&
          !("textPass" in r) &&
          /^[a-f0-9]{64}$/.test(r.checkpoint),
        "Invalid held attempt"
      );
      const bytes = readLocalFile(
        join(out, snapshotName(r.checkpoint)),
        limit,
        "Interruption checkpoint"
      );
      demand(hash(bytes) === r.checkpoint, "Changed interruption checkpoint");
      const before = json(bytes);
      demand(
        before.runId === s.runId &&
          before.recorded === i &&
          (before.active === null || matches(before.active, job)),
        "Held job not bound to its interruption"
      );
      demand(
        equal(failures, retried ? [{ attempt: 1, ...read(job, base, "failure") }] : []),
        "Held retry evidence changed"
      );
      continue;
    }
    demand(
      Array.isArray(failures) &&
        failures.length === (retried ? (r.outcome === "ungraded" && !r.reason ? 2 : 1) : 0),
      "Inconsistent retry record"
    );
    for (const [k, f] of failures.entries())
      demand(
        equal(f, { attempt: k + 1, ...read(job, info(base, k + 1), "failure") }),
        "Failed attempt evidence changed"
      );
    if (r.outcome === "graded") {
      const grade = read(job, last, "grade");
      demand(
        matches(r, grade) && equal(r.inSessionRecovery, grade.inSessionRecovery),
        `Grade or evidence mismatch for job ${i + 1}`
      );
    } else {
      demand(
        r.outcome === "ungraded" && !("grade" in r) && !("textPass" in r),
        "Invalid ungraded outcome"
      );
      if (["packet_lookup_limit", "packet_output_limit", "packet_empty_answer"].includes(r.reason))
        demand(
          job.protocol === packetProtocol && matches(r, read(job, last, "ungraded-packet")),
          "Ungraded packet evidence changed"
        );
      else if (r.reason === "clarification_requested")
        demand(
          matches(
            r,
            read(
              job,
              last,
              r.classification === "operator-accepted legacy questionnaire" ? "legacy" : "observed"
            )
          ),
          "Clarification evidence changed"
        );
      else demand(!r.reason && failures.length === 2, "Unverified ungraded outcome");
    }
  }
  const passed = s.results.filter((r) => r.textPass);
  demand(
    s.graded === s.results.filter((r) => r.outcome === "graded").length &&
      s.graded + s.ungraded === s.recorded &&
      passed.length === s.textPasses &&
      passed.filter((r) => !r.failedAttempts?.length).length === s.firstAttemptTextPasses,
    "Recorded result totals mismatch"
  );
}

function frontier(s, job, out, claims, read, digest) {
  const n = s.recorded + 1,
    base = `session-${n}`,
    a = s.active;
  demand(
    a === null || (job && matches(a, job) && [base, `${base}-retry`].includes(a.sessionDir)),
    "Active job does not match checkpoint frontier"
  );
  if (!claims.has(base)) {
    demand(
      a === null || (a.phase === "setup" && !a.attempt && !a.process),
      "Missing directory for claimed active attempt"
    );
    return {};
  }
  const retried = claims.has(`${base}-retry`),
    name = info(base, retried ? 2 : 1);
  demand(
    !a?.attempt ||
      (a.sessionDir === info(base, a.attempt) && (a.attempt === 1 || (a.attempt === 2 && retried))),
    "Active attempt is missing or inconsistent"
  );
  // For old unlocked checkpoints require an actual closed attempt, not a guessed orphan.
  demand(
    s.execution.ownerLock || (a?.sessionDir === name && a.process),
    "Cannot prove ownership of old orphan attempt"
  );
  const failures = retried ? [{ attempt: 1, ...read(job, base, "failure") }] : [];
  const record = { ...job, sessionDir: name, ...(retried ? { failedAttempts: failures } : {}) };
  const files = readdirSync(join(out, name));
  if (
    !s.execution.questionnairePolicy &&
    a?.process?.status === 125 &&
    !retried &&
    files.includes(".needs-input")
  ) {
    // Old untyped prompt stops are only classified as clarifications if the
    // transcript proves an ordinary questionnaire. Other UI is not approval.
    const evidence = read(job, name, "probe-legacy");
    if (evidence)
      return {
        disposition: "clarification",
        record: {
          ...record,
          ...evidence,
          outcome: "ungraded",
          classification: "operator-accepted legacy questionnaire",
        },
      };
  }
  if (files.includes("handoff.json") && (!a?.process || a.process.status === 0)) {
    return { disposition: "verified-handoff", record: { ...record, ...read(job, name, "grade") } };
  }
  if (
    !files.includes("handoff.json") &&
    s.status === "incomplete" &&
    a?.phase === "verify" &&
    a.attempt === (retried ? 2 : 1) &&
    a.sessionDir === name &&
    equal(a.failedAttempts, failures) &&
    a.process?.status === 0 &&
    a.process.signal === null &&
    a.observation?.failure?.stopReason === "error"
  ) {
    const recovery = read(job, name, "probe-recovery", a.observation);
    if (recovery)
      return {
        disposition: "recovered-in-session",
        record: { ...record, ...recovery.graded },
        pendingHandoff: recovery.pendingHandoff,
      };
  }
  return {
    disposition: "hold-ungraded",
    record: { ...record, reason: "interrupted_unknown", outcome: "ungraded", checkpoint: digest },
  };
}

function inspect(out, id, values, deps) {
  const bytes = deps.readLocalFile(join(out, "summary.json"), limit, "Native checkpoint"),
    s = json(bytes),
    checkpointHash = hash(bytes);
  const schedule = restoreSchedule(s, id, values, deps.plan);
  demand(
    Array.isArray(s.results) && s.results.length === s.recorded && s.recorded <= s.scheduled,
    "Invalid recorded prefix"
  );
  const claims = inventory(out, s.recorded, s.scheduled, s.execution.retryOnce);
  const reportedIds = new Map(),
    read = evidenceReader(out, deps, reportedIds);
  verifyPrefix(s, schedule.jobs, out, claims, read, deps.readLocalFile);
  const { record, disposition, pendingHandoff } = frontier(
    s,
    schedule.jobs[s.recorded],
    out,
    claims,
    read,
    checkpointHash
  );
  const results = record ? [...s.results, record] : s.results,
    remaining = s.scheduled - results.length;
  const flags = {
    "accept-clarification": disposition === "clarification",
    "accept-ungraded": disposition === "hold-ungraded",
  };
  for (const [flag, needed] of Object.entries(flags)) {
    if (needed && (!values.preview || values[flag] !== undefined))
      demand(
        values[flag] === String(s.recorded + 1),
        `Review the preview and supply --${flag} ${s.recorded + 1}`
      );
    if (!needed) demand(values[flag] === undefined, `--${flag} does not apply at this checkpoint`);
  }
  if (!values.preview || values.sessions !== undefined)
    demand(
      values.sessions === String(remaining),
      `Expected --sessions ${remaining} for the unstarted suffix`
    );
  if (!values.preview || values["retry-once"])
    demand(
      !!values["retry-once"] === s.execution.retryOnce,
      "Retry authorization must match the original --retry-once setting"
    );
  const preview = {
    runId: id,
    measurement: schedule.packet ? packetProtocol : "workspace-control",
    ...(s.pauseReason === "provider_outage" ? { pauseReason: s.pauseReason } : {}),
    preservedGrades: s.graded,
    preservedUngraded: s.ungraded,
    preservedTextPasses: s.textPasses,
    disposition: disposition ?? "between-jobs",
    ...(record
      ? {
          interruptedJob: s.recorded + 1,
          interrupted: schedule.jobs[s.recorded],
          sessionDir: record.sessionDir,
        }
      : {}),
    ...(disposition === "clarification"
      ? { clarificationJob: s.recorded + 1, clarificationModel: record.alias }
      : {}),
    ...(record?.inSessionRecovery
      ? { inSessionRecovery: record.inSessionRecovery, recoveredTextPass: record.textPass }
      : {}),
    firstUnstartedJob: remaining ? results.length + 1 : null,
    next: schedule.jobs[results.length] ?? null,
    remaining,
    maxAdditionalSessions: remaining * (schedule.retryOnce ? 2 : 1),
    retryOnce: schedule.retryOnce,
  };
  return {
    preview,
    startedAt: s.startedAt,
    out,
    checkpointHash,
    backup:
      disposition === "clarification" && !s.resumed
        ? "summary.before-resume.json"
        : snapshotName(checkpointHash),
    reportedIds,
    pendingHandoff,
    schedule: { ...schedule, preview: !!values.preview },
    results,
  };
}
