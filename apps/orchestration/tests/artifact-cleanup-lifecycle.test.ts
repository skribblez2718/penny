import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";
import { ArtifactStore, previewArtifactRef } from "../dist/artifact-store.js";
import { RunContext } from "../dist/context.js";
import type { ArtifactRef, RunIdentity } from "../dist/contracts.js";
import { OrchestrationService } from "../dist/service.js";
import { inspectArtifactCleanup } from "../dist/state/artifact-cleanup.js";
import { initializePennyState } from "../dist/state/setup.js";
import { executeStateCommand, type ChainCheckpoint } from "../dist/state/index.js";
import { requireSqlite } from "./helpers/narrowing.js";

const roots: string[] = [];
const beforeTerminal = "2026-11-25T11:00:00.000Z";
const terminalAt = "2026-11-26T12:00:00.000Z";
const cutoff = "2026-11-27T12:00:00.000Z";

afterEach(() => {
  vi.useRealTimers();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "penny-cleanup-lifecycle-"));
  roots.push(root);
  const projectRoot = path.join(root, "project");
  mkdirSync(projectRoot, { mode: 0o700 });
  const env = {
    PENNY_STATE_ROOT: path.join(root, "state"),
    PENNY_ORCHESTRATION_MAX_RETAINED_RUNS: "1",
    PI_OBSERVABILITY_ENABLED: "false",
    PI_OBSERVABILITY_AUTO_START: "false",
  };
  const binding = initializePennyState(projectRoot, { env });
  const open = () =>
    new OrchestrationService({
      projectRoot,
      env,
      modelClient: {
        async runAgent() {
          throw new Error("unexpected model call");
        },
      },
    });
  const clock = (time: string) => vi.setSystemTime(new Date(time));
  vi.useFakeTimers({ toFake: ["Date"] });
  clock(beforeTerminal);
  return { root, binding, projectRoot, env, open, clock };
}

function identity(run_id: string): RunIdentity {
  return {
    schema_version: 2,
    run_id,
    session_id: "fixture-session",
    playbook: "research",
    engine_owner: "typescript",
  };
}

function start(service: OrchestrationService, id: RunIdentity) {
  const next = service.handle({
    schema_version: 2,
    action: "start",
    identity: id,
    project_root: service.config.projectRoot,
    goal: "Compare two inventory methods.",
    constraints: { mode: "quick" },
    trust_profile: "trusted-interactive",
  });
  expect(next.action).toBe("invoke_agent");
  return next;
}

function cancel(service: OrchestrationService, id: RunIdentity) {
  return service.handle({
    schema_version: 2,
    action: "cancel",
    identity: id,
    reason: "Synthetic cancellation",
  });
}

const persist = (
  service: OrchestrationService,
  id: RunIdentity,
  content = "retained exact bytes",
  operationId = "fixture"
) =>
  service.artifacts.persist({
    metadata: {
      schema_version: 2,
      run_id: id.run_id,
      operation_id: operationId,
      phase: "observing",
      branch_id: null,
      kind: "agent-output",
      version: 1,
      producer: "fixture",
      media_type: "text/plain",
      parent_ref: null,
      upstream_refs: [],
    },
    content,
  });

describe("artifact cleanup protection roots", () => {
  it("commits exact Pi holds for a legacy handoff index and its members before publishing", async () => {
    const { binding, projectRoot, env, open } = fixture();
    let target: ArtifactRef;
    let index: ArtifactRef;
    {
      using service = open();
      target = persist(service, identity("pi-recovered"));
      index = service.artifacts.persist({
        metadata: {
          ...service.artifacts.metadata(target),
          run_id: "compaction:legacy-index",
          kind: "handoff-index",
          producer: "extension:compaction",
          media_type: "application/json",
        },
        content: JSON.stringify({
          schema_version: 1,
          records: [{ artifact_id: target.artifact_id, digest: target.content_digest }],
        }),
      });
      const refs = [{ artifact_id: index.artifact_id, digest: index.content_digest }];
      expect(() =>
        service.artifacts.retainForPiRecovery([
          ...refs,
          { artifact_id: target.artifact_id, digest: "0".repeat(64) },
        ])
      ).toThrow(/exact manifest reference/u);
      expect(inspectArtifactCleanup(binding)).toMatchObject({
        manifest_refs: 2,
        known_protection: { protected_refs: 0 },
      });
      service.artifacts.retainForPiRecovery(refs);
      service.artifacts.retainForPiRecovery(refs);
    }
    for (const action of ["artifact-pin", "artifact-unpin"]) {
      await executeStateCommand(
        [action, `--project-root=${projectRoot}`, `--artifact-id=${target.artifact_id}`],
        env
      );
    }
    expect(inspectArtifactCleanup(binding)).toMatchObject({
      manifest_refs: 4,
      known_protection: {
        protected_refs: 4,
        protected_digests: 3,
        operator_pins: 0,
        unresolved_refs: 0,
      },
    });
    using reopened = open();
    expect(reopened.artifacts.readById(target.artifact_id).toString()).toBe("retained exact bytes");
  });

  it("follows cross-run and parent links, deduplicates bytes, and unpins without releasing a handoff", async () => {
    const { binding, projectRoot, env, open } = fixture();
    const command = (action: string, id: string) =>
      executeStateCommand([action, `--project-root=${projectRoot}`, `--artifact-id=${id}`], env);
    using service = open();
    const upstream = persist(service, identity("upstream"));
    const parent = persist(service, identity("edited"));
    const child = service.artifacts.persist({
      metadata: {
        ...service.artifacts.metadata(parent),
        version: 2,
        parent_ref: parent,
        upstream_refs: [upstream],
      },
      content: "revised",
    });
    const runId = `subagent-parallel:${randomUUID()}`;
    service.checkpointer.beginDirectArtifactHandoff(runId, [
      upstream.artifact_id,
      upstream.artifact_id,
    ]);
    await expect(command("artifact-pin", `art_${"a".repeat(64)}`)).rejects.toThrow(
      "existing exact manifest reference"
    );
    await expect(command("artifact-pin", child.artifact_id)).resolves.toMatchObject({
      changed: true,
    });
    await expect(command("artifact-pin", child.artifact_id)).resolves.toMatchObject({
      changed: false,
    });
    expect(inspectArtifactCleanup(binding).known_protection).toEqual({
      direct_invocations: 1,
      distinct_direct_inputs: 1,
      operator_pins: 1,
      protected_refs: 3,
      protected_digests: 2,
      protected_manifest_bytes: child.byte_length + upstream.byte_length,
      unresolved_refs: 0,
      coverage_limited: false,
    });
    await expect(command("artifact-unpin", child.artifact_id)).resolves.toMatchObject({
      changed: true,
    });
    await expect(command("artifact-unpin", child.artifact_id)).resolves.toMatchObject({
      changed: false,
    });
    const report = inspectArtifactCleanup(binding);
    expect(report.known_protection).toMatchObject({
      direct_invocations: 1,
      operator_pins: 0,
      protected_refs: 1,
    });
    expect(report.reclaimable_bytes).toBeNull();
    expect(service.artifacts.readById(child.artifact_id).toString()).toBe("revised");
  });

  it("reports missing exact lineage and rolls back an incomplete handoff admission", () => {
    const { binding, open } = fixture();
    using service = open();
    const runId = `subagent-chain:${randomUUID()}`;
    const seed = persist(service, identity("seed"));
    const base = service.artifacts.metadata(seed);
    const missing = previewArtifactRef({
      metadata: { ...base, run_id: "never-persisted" },
      content: "missing",
    });
    const exactOutput = service.artifacts.persist({
      metadata: { ...base, run_id: runId, upstream_refs: [missing] },
      content: "partial",
    });
    const sqlite = requireSqlite(process.getBuiltinModule("node:sqlite"), "cleanup test SQLite");
    using db = new sqlite.DatabaseSync(binding.paths.orchestration.database);
    db.exec(`CREATE TRIGGER refuse_input BEFORE INSERT ON artifact_protection_roots WHEN NEW.kind = 'direct_input'
      BEGIN SELECT RAISE(ABORT, 'synthetic hold failure'); END;`);
    expect(() =>
      service.checkpointer.beginDirectArtifactHandoff(runId, [seed.artifact_id])
    ).toThrow("synthetic hold failure");
    db.exec("DROP TRIGGER refuse_input");
    expect(inspectArtifactCleanup(binding).known_protection).toMatchObject({
      direct_invocations: 0,
      protected_refs: 0,
    });
    service.checkpointer.beginDirectArtifactHandoff(runId, [seed.artifact_id]);
    const report = inspectArtifactCleanup(binding);
    expect(report.known_protection).toMatchObject({
      direct_invocations: 1,
      protected_refs: 2,
      unresolved_refs: 1,
    });
    expect(report.reclaimable_bytes).toBeNull();
    expect(service.artifacts.readById(exactOutput.artifact_id).toString()).toBe("partial");
  });
});

describe("artifact-cleanup terminal write evidence", () => {
  it("survives service recovery and count eviction, without moving the time on exact replay", () => {
    const { binding, open, clock } = fixture();
    const old = identity("old-run");
    let artifactId: string;
    {
      using service = open();
      start(service, old);
      artifactId = persist(service, old).artifact_id;
      expect(
        inspectArtifactCleanup(binding).terminal_writes?.no_recorded_write_refs
      ).toBeGreaterThan(0);
      clock(terminalAt);
      expect(cancel(service, old).action).toBe("cancelled");
    }
    {
      using service = open();
      clock("2026-11-27T11:59:59.999Z");
      expect(cancel(service, old).action).toBe("cancelled");
      const replay = service.checkpointer.loadRun(old);
      service.checkpointer.saveRun(replay, "test_replay", {});
      const pre = inspectArtifactCleanup(binding);
      expect(pre.terminal_writes?.within_window_refs).toBeGreaterThan(0);
      expect(pre.terminal_writes?.past_window_refs).toBe(0);
      const next = identity("new-run");
      clock(cutoff);
      start(service, next);
      expect(cancel(service, next).action).toBe("cancelled");
    }
    {
      using service = open();
      expect(service.checkpointer.runExists(old.run_id)).toBe(false);
      expect(service.artifacts.readById(artifactId).toString()).toBe("retained exact bytes");
      const report = inspectArtifactCleanup(binding);
      expect(report.schema_version).toBe(5);
      expect(report.terminal_writes?.past_window_refs).toBeGreaterThan(0);
      expect(report.terminal_writes?.without_checkpoint_refs_with_valid_write).toBe(
        report.terminal_writes?.past_window_refs
      );
      expect(report.reclaimable_bytes).toBeNull();
      const attemptedReuse = RunContext.create({
        identity: old,
        goal: "Reuse evicted run",
        constraints: {},
        projectRoot: service.config.projectRoot,
        trustProfile: "trusted-interactive",
        maxSteps: 8,
      });
      expect(() => service.checkpointer.createRun(attemptedReuse, "started", {})).toThrow(
        "cannot reuse a run ID"
      );
      expect(service.checkpointer.runExists(old.run_id)).toBe(false);
    }
  });

  it("rolls back enrollment if the checkpoint event cannot be committed", () => {
    const { binding, open, clock } = fixture();
    const target = identity("rollback-run");
    using service = open();
    start(service, target);
    persist(service, target);
    const sqlite = requireSqlite(process.getBuiltinModule("node:sqlite"), "cleanup test SQLite");
    using db = new sqlite.DatabaseSync(binding.paths.orchestration.database);
    db.exec(`CREATE TRIGGER refuse_cancel BEFORE INSERT ON events WHEN NEW.event_type = 'run_cancelled'
      BEGIN SELECT RAISE(ABORT, 'synthetic checkpoint event failure'); END;`);
    clock(terminalAt);
    expect(() => cancel(service, target)).toThrow("synthetic checkpoint event failure");
    expect(service.checkpointer.loadRun(target).status).toBe("running");
    db.exec("DROP TRIGGER refuse_cancel");
    const rolledBack = inspectArtifactCleanup(binding);
    expect(rolledBack.terminal_writes?.no_recorded_write_refs).toBe(rolledBack.manifest_refs);
    expect(cancel(service, target).action).toBe("cancelled");
    const committed = inspectArtifactCleanup(binding);
    expect(committed.terminal_writes?.within_window_refs).toBe(committed.manifest_refs);
  });

  it("does not validate a write timestamp from the future", () => {
    const { binding, open, clock } = fixture();
    using service = open();
    const target = identity("clock-regression-run");
    start(service, target);
    persist(service, target);
    clock(terminalAt);
    expect(cancel(service, target).action).toBe("cancelled");
    const report = inspectArtifactCleanup(binding, new Date(beforeTerminal));
    expect(report.terminal_writes?.invalid_recorded_write_refs).toBe(report.manifest_refs);
    expect(report.terminal_writes?.past_window_refs).toBe(0);
    expect(report.reclaimable_bytes).toBeNull();
  });
});

function writeFailedChain(
  binding: ReturnType<typeof fixture>["binding"],
  output: ArtifactRef,
  contextInput: ArtifactRef
) {
  const step = {
    index: 1,
    skill_name: "research",
    contract_sha256: "a".repeat(64),
    goal: "Use the previous exact output and a contextual input",
    session_id: "fixture-next-step",
    context_artifacts: [contextInput.artifact_id],
  };
  const checkpoint: ChainCheckpoint = {
    schema_version: 3,
    state_layout_version: 1,
    project_id: binding.projectId,
    chain_session_id: "chain-cleanup-fixture",
    chain_run_id: "chain-cleanup-fixture",
    chain_goal_summary: "disposable recovery fixture",
    steps: [
      {
        ...step,
        index: 0,
        goal: "Record the exact predecessor",
        session_id: "fixture-first-step",
        status: "complete",
        output_artifact_ref: output,
        handoff_artifact_ref: output,
      },
      { ...step, status: "failed" },
    ],
    current_step: 1,
    total_steps: 2,
    chain_status: "failed",
    pending_steps: [step],
    created_at: terminalAt,
    updated_at: terminalAt,
  };
  const file = path.join(binding.paths.skillChains, `${checkpoint.chain_session_id}.json`);
  writeFileSync(file, JSON.stringify(checkpoint) + "\n", { mode: 0o600 });
  return file;
}

describe("disposable artifact cleanup and restore rehearsal", () => {
  it("checks exact chain roots rather than trusting matching IDs and ignores no malformed checkpoint", () => {
    const { binding, open } = fixture();
    using service = open();
    const first = persist(service, identity("chain-predecessor"));
    const input = persist(service, identity("chain-context"), "chain-only context");
    const file = writeFailedChain(binding, { ...first, byte_length: first.byte_length + 1 }, input);
    const report = inspectArtifactCleanup(binding);
    expect(report.known_protection).toMatchObject({ protected_refs: 2, unresolved_refs: 1 });
    expect(report.reclaimable_bytes).toBeNull();
    renameSync(file, path.join(binding.paths.skillChains, "other-chain.json"));
    expect(() => inspectArtifactCleanup(binding)).toThrow("filename does not match its identity");
  });

  it("reopens after a test-only manual cut and restores the whole cold partition", async () => {
    const { root, binding, projectRoot, env, open, clock } = fixture();
    const live = identity("live-run");
    const finished = identity("retained-terminal");
    const evicted = identity("evicted-run");
    const request = (id: RunIdentity, action: "recover" | "status") => ({
      schema_version: 2 as const,
      action,
      identity: id,
    });
    const fixtureData = (() => {
      using service = open();
      const work = start(service, live);
      start(service, evicted);
      const gone = persist(service, evicted, "unshared disposable bytes", "unique");
      const shared = persist(service, evicted);
      clock(terminalAt);
      cancel(service, evicted);

      start(service, finished);
      const terminalOutput = persist(service, finished);
      const context = service.checkpointer.loadRun(finished);
      context.selectedArtifacts.push(terminalOutput);
      service.checkpointer.saveRun(context, "fixture_terminal_operand", {});
      clock(cutoff);
      const terminal = cancel(service, finished);
      expect(terminal.action).toBe("cancelled");

      const chainOutput = persist(service, identity("chain-producer"), "exact predecessor bytes");
      const chainContext = persist(service, identity("chain-input"), "exact contextual bytes");
      writeFailedChain(binding, chainOutput, chainContext);
      return { gone, shared, terminalOutput, work, terminal, chainOutput, chainContext };
    })();
    const cliArgs = ["artifact-cleanup", `--project-root=${projectRoot}`];
    const before = inspectArtifactCleanup(binding);
    expect(before.known_protection).toMatchObject({ protected_refs: 5, unresolved_refs: 0 });
    expect(before.terminal_writes).toMatchObject({ without_checkpoint_refs_with_valid_write: 3 });
    expect(await executeStateCommand(cliArgs, env)).toMatchObject({
      mode: "report_only",
      reclaimable_bytes: null,
    });
    await expect(executeStateCommand([...cliArgs, "--apply"], env)).rejects.toThrow();

    // Every connection is closed. Copy the entire synthetic project partition, never a live DB.
    const backup = path.join(root, "cold-backup");
    execFileSync("cp", ["-a", "--", binding.paths.root, backup]);
    const options = { projectId: binding.projectId };
    const sqlite = requireSqlite(process.getBuiltinModule("node:sqlite"), "cleanup test SQLite");
    const manifest = binding.paths.artifacts.manifestDatabase;
    const object = (digest: string) =>
      path.join(
        binding.paths.artifacts.root,
        "objects",
        "sha256",
        digest.slice(0, 2),
        digest.slice(2)
      );
    const { gone, shared, terminalOutput, chainOutput, chainContext } = fixtureData;
    const verify = (restored: boolean) => {
      using service = open();
      expect(service.checkpointer.runExists(evicted.run_id)).toBe(false);
      expect(service.handle(request(live, "recover"))).toEqual(fixtureData.work);
      for (const action of ["status", "recover"] as const) {
        expect(service.handle(request(finished, action))).toEqual(fixtureData.terminal);
      }
      expect(service.artifacts.read(terminalOutput).toString()).toBe("retained exact bytes");
      expect(service.artifacts.read(chainOutput).toString()).toBe("exact predecessor bytes");
      expect(service.artifacts.read(chainContext).toString()).toBe("exact contextual bytes");
      if (restored) {
        expect(service.artifacts.read(gone).toString()).toBe("unshared disposable bytes");
        expect(service.artifacts.read(shared).toString()).toBe("retained exact bytes");
      } else {
        expect(service.artifacts.refById(gone.artifact_id)).toBeUndefined();
        expect(service.artifacts.refById(shared.artifact_id)).toBeUndefined();
      }
    };

    // NOT a production apply path. Remove only two known synthetic refs, not an inferred plan.
    // Keep the immutability trigger in the schema at every commit.
    for (const outcome of ["ROLLBACK", "COMMIT"] as const) {
      using db = new sqlite.DatabaseSync(manifest);
      const trigger = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name = 'artifacts_no_delete'")
        .get()?.sql;
      if (typeof trigger !== "string")
        throw new Error("fixture manifest lacks its immutable trigger");
      db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE; DROP TRIGGER artifacts_no_delete");
      for (const ref of [gone, shared]) {
        expect(
          db.prepare("DELETE FROM artifacts WHERE artifact_id=?").run(ref.artifact_id).changes
        ).toBe(1);
      }
      db.exec(trigger);
      db.exec(outcome);
      if (outcome === "ROLLBACK") expect(inspectArtifactCleanup(binding)).toEqual(before);
    }
    // Simulate a stop after manifest commit but before touching the objects.
    verify(false);
    expect(existsSync(object(gone.content_digest))).toBe(true);
    {
      using db = new sqlite.DatabaseSync(manifest, { readOnly: true });
      const byDigest = db.prepare("SELECT 1 FROM artifacts WHERE content_digest=? LIMIT 1");
      expect(byDigest.get(gone.content_digest)).toBeUndefined();
      expect(byDigest.get(shared.content_digest)).toBeDefined();
      rmSync(object(gone.content_digest));
    }
    expect(existsSync(object(gone.content_digest))).toBe(false);
    expect(existsSync(object(shared.content_digest))).toBe(true);
    expect(inspectArtifactCleanup(binding)).toMatchObject({
      manifest_refs: before.manifest_refs - 2,
      manifest_unique_content_bytes: before.manifest_unique_content_bytes - gone.byte_length,
    });
    verify(false);

    // Preserve the cut state and replace it with the consistent backup, with no writers open.
    renameSync(binding.paths.root, path.join(root, "cut-partition"));
    execFileSync("cp", ["-a", "--", backup, binding.paths.root]);
    ArtifactStore.verifyExisting(binding.paths.artifacts.root, options);
    verify(true);
    expect(inspectArtifactCleanup(binding)).toEqual(before);
  });
});
