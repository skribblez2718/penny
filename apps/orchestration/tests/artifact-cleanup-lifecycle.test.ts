import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";
import { ArtifactExpiredError, ArtifactStore, previewArtifactRef } from "../dist/artifact-store.js";
import { RunContext } from "../dist/context.js";
import type { ArtifactRef, RunIdentity } from "../dist/contracts.js";
import { OrchestrationService } from "../dist/service.js";
import { inspectArtifactCleanup } from "../dist/state/artifact-cleanup.js";
import { expireReleasedArtifactCohort } from "../dist/state/artifact-retirement.js";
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

function fixture(maxRetainedRuns = 1) {
  const root = mkdtempSync(path.join(tmpdir(), "penny-cleanup-lifecycle-"));
  roots.push(root);
  const projectRoot = path.join(root, "project");
  mkdirSync(projectRoot, { mode: 0o700 });
  const env = {
    PENNY_STATE_ROOT: path.join(root, "state"),
    PENNY_ORCHESTRATION_MAX_RETAINED_RUNS: String(maxRetainedRuns),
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

describe("scheduled run and artifact expiration", () => {
  it("expires settled direct outputs individually but preserves delivery, late writes and unknown outcomes", async () => {
    const { binding, open, clock, projectRoot, env } = fixture();
    const command = (action: string, ...args: string[]) =>
      executeStateCommand([action, `--project-root=${projectRoot}`, ...args], env);
    const data = (() => {
      using service = open();
      const direct = identity(`subagent-chain:${randomUUID()}`);
      const crashed = identity(`subagent-single:${randomUUID()}`);
      const historical = identity(`subagent-parallel:${randomUUID()}`);
      const input = persist(service, identity("direct-input"), "borrowed bytes");
      for (const id of [direct, crashed])
        service.checkpointer.beginDirectArtifactHandoff(id.run_id, [input.artifact_id]);
      const partial = persist(service, direct, "published failure diagnostic", "published");
      const unused = persist(service, direct, "discarded partial output", "unused");
      const unresolved = persist(service, crashed, "no owner settlement");
      const legacy = persist(service, historical, "no owner admission");
      service.artifacts.retainForPiRecovery([
        { artifact_id: partial.artifact_id, digest: partial.content_digest },
      ]);
      clock(terminalAt);
      service.checkpointer.finishDirectArtifactHandoff(direct.run_id, "error");
      expect(() =>
        service.checkpointer.finishDirectArtifactHandoff(historical.run_id, "cancelled")
      ).toThrow(/not active/u);
      expect(() => service.checkpointer.beginDirectArtifactHandoff(direct.run_id, [])).toThrow(
        /reuse/u
      );
      clock("2026-11-26T12:00:00.001Z");
      const late = persist(service, direct, "written after settlement", "late");
      return { partial, unused, unresolved, legacy, late };
    })();
    await command(
      "artifact-retirement-cutover",
      `--confirm=${binding.projectId}:COLD-BACKUP-VERIFIED`
    );
    clock("2026-11-27T11:59:59.999Z");
    expect(await command("artifact-expire-runs", "--apply")).toMatchObject({ retired_refs: 0 });
    clock(cutoff);
    expect(await command("artifact-expire-runs", "--apply")).toMatchObject({
      retired_runs: 0,
      retired_refs: 1,
    });
    using service = open();
    expect(() => service.artifacts.read(data.unused)).toThrow(ArtifactExpiredError);
    for (const ref of [data.partial, data.unresolved, data.legacy, data.late])
      expect(service.artifacts.read(ref).length).toBe(ref.byte_length);
    expect(inspectArtifactCleanup(binding).known_protection).toMatchObject({
      direct_invocations: 1,
    });
  });

  it("preserves the validated legacy settlement when count retention evicts its checkpoint", async () => {
    const { binding, open, clock, projectRoot, env } = fixture();
    const command = (action: string, ...args: string[]) =>
      executeStateCommand([action, `--project-root=${projectRoot}`, ...args], env);
    const id = identity("count-evicted-legacy");
    const ref = (() => {
      using service = open();
      start(service, id);
      const result = persist(service, id, "count eviction legacy fixture");
      clock(terminalAt);
      cancel(service, id);
      return result;
    })();
    const sqlite = requireSqlite(process.getBuiltinModule("node:sqlite"));
    {
      using db = new sqlite.DatabaseSync(binding.paths.orchestration.database);
      db.prepare("DELETE FROM artifact_terminal_writes WHERE run_id=?").run(id.run_id);
    }
    {
      using service = open();
      const next = identity("newer-count-retention");
      clock(cutoff);
      start(service, next);
      cancel(service, next);
    }
    {
      using service = open();
      expect(service.checkpointer.runExists(id.run_id)).toBe(false);
      expect(service.artifacts.read(ref).toString()).toBe("count eviction legacy fixture");
    }
    await command(
      "artifact-retirement-cutover",
      `--confirm=${binding.projectId}:COLD-BACKUP-VERIFIED`
    );
    expect(await command("artifact-expire-runs", "--apply")).toMatchObject({
      retired_runs: 0,
      retired_refs: 2,
    });
    using service = open();
    expect(() => service.artifacts.read(ref)).toThrow(ArtifactExpiredError);
  });

  it("requires exact legacy release and preserves unrelated inbound lineage, pins and shared bytes", async () => {
    const { binding, open, projectRoot, env } = fixture();
    const command = (action: string, ...args: string[]) =>
      executeStateCommand([action, `--project-root=${projectRoot}`, ...args], env);
    const data = (() => {
      using service = open();
      const legacy = identity("untracked-owner");
      const shared = persist(service, legacy, "shared", "shared");
      const upstream = persist(service, legacy, "cross-owner dependency", "upstream");
      const published = persist(service, legacy, "withdrawn publication", "publication");
      service.artifacts.retainForPiRecovery([
        { artifact_id: published.artifact_id, digest: published.content_digest },
      ]);
      const independent = persist(service, identity("unrelated-owner"), "shared");
      const downstream = service.artifacts.persist({
        metadata: {
          ...service.artifacts.metadata(shared),
          run_id: independent.run_id,
          operation_id: "descendant",
          upstream_refs: [upstream],
        },
        content: "unrelated lineage consumer",
      });
      return { shared, upstream, published, independent, downstream };
    })();
    await command(
      "artifact-retirement-cutover",
      `--confirm=${binding.projectId}:COLD-BACKUP-VERIFIED`
    );
    const ids = new Map(
      [data.shared, data.upstream, data.published].map((ref) => [
        ref.artifact_id,
        ref.content_digest,
      ])
    );
    expect(() =>
      expireReleasedArtifactCohort(
        binding,
        new Map([[data.shared.artifact_id, "0".repeat(64)]]),
        true
      )
    ).toThrow(/exact manifest ID and digest/u);
    await command("artifact-pin", `--artifact-id=${data.shared.artifact_id}`);
    expect(expireReleasedArtifactCohort(binding, ids, false)).toMatchObject({
      eligible_refs: 0,
      retired_refs: 0,
    });
    await command("artifact-unpin", `--artifact-id=${data.shared.artifact_id}`);
    expect(expireReleasedArtifactCohort(binding, ids, false)).toMatchObject({
      eligible_refs: 1,
      retired_refs: 0,
      reclaimable_content_bytes: 0,
    });
    expect(expireReleasedArtifactCohort(binding, ids, true)).toMatchObject({
      retired_refs: 1,
      reclaimed_objects: 0,
    });
    expect(expireReleasedArtifactCohort(binding, ids, true)).toMatchObject({ retired_refs: 0 });
    using service = open();
    expect(() => service.artifacts.read(data.shared)).toThrow(ArtifactExpiredError);
    for (const ref of [data.upstream, data.published, data.independent, data.downstream])
      expect(service.artifacts.read(ref).length).toBe(ref.byte_length);
  });
  it("can abandon an exact unregistered checkpoint but won't abandon a registered workflow", async () => {
    const { binding, open, projectRoot, env } = fixture();
    const command = (action: string, ...args: string[]) =>
      executeStateCommand([action, `--project-root=${projectRoot}`, ...args], env);
    const retired = identity("unregistered-owner");
    const unrelated = identity("still-registered-owner");
    const ref = (() => {
      using service = open();
      start(service, retired);
      start(service, unrelated);
      return persist(service, retired, "retired checkpoint ownership fixture");
    })();
    const sqlite = requireSqlite(process.getBuiltinModule("node:sqlite"));
    {
      using db = new sqlite.DatabaseSync(binding.paths.orchestration.database);
      db.prepare("UPDATE runs SET playbook=? WHERE run_id=?").run("former-owner", retired.run_id);
    }
    await command(
      "artifact-retirement-cutover",
      `--confirm=${binding.projectId}:COLD-BACKUP-VERIFIED`
    );
    const ids = new Map([[ref.artifact_id, ref.content_digest]]);
    expect(() =>
      expireReleasedArtifactCohort(binding, ids, true, {
        playbook: "research",
        runIds: [unrelated.run_id],
      })
    ).toThrow(/registered playbook/u);
    expect(() =>
      expireReleasedArtifactCohort(binding, ids, true, {
        playbook: "former-owner",
        runIds: [unrelated.run_id],
      })
    ).toThrow(/different owner/u);
    const abandoned = { playbook: "former-owner", runIds: [retired.run_id] };
    expect(expireReleasedArtifactCohort(binding, ids, false, abandoned)).toMatchObject({
      eligible_refs: 1,
      retired_refs: 0,
    });
    {
      using service = open();
      expect(service.checkpointer.hasRunById(retired.run_id)).toBe(true);
      expect(service.artifacts.read(ref).toString()).toBe("retired checkpoint ownership fixture");
    }
    expect(expireReleasedArtifactCohort(binding, ids, true, abandoned)).toMatchObject({
      retired_refs: 1,
    });
    expect(expireReleasedArtifactCohort(binding, ids, true, abandoned)).toMatchObject({
      retired_refs: 0,
    });
    using service = open();
    expect(service.checkpointer.hasRunById(retired.run_id)).toBe(false);
    expect(service.checkpointer.hasRunById(unrelated.run_id)).toBe(true);
    expect(() => service.artifacts.read(ref)).toThrow(ArtifactExpiredError);
  });

  it("expires legacy and new runs at the cutoff, keeping shared bytes and retained dependencies", async () => {
    const { binding, open, clock, projectRoot, env } = fixture(500);
    const command = (action: string, ...args: string[]) =>
      executeStateCommand([action, `--project-root=${projectRoot}`, ...args], env);
    const legacy = identity("legacy-terminal");
    const recent = identity("new-terminal");
    const active = identity("active-consumer");
    const pinned = identity("pinned-terminal");
    const indexHeld = identity("legacy-index-terminal");
    const chainHeld = identity("chain-terminal");
    const data = (() => {
      using service = open();
      start(service, legacy);
      start(service, active);
      start(service, pinned);
      start(service, indexHeld);
      start(service, chainHeld);
      const old = persist(service, legacy, "old shared");
      service.artifacts.select(old);
      const newest = service.artifacts.persist({
        metadata: { ...service.artifacts.metadata(old), version: 2, parent_ref: old },
        content: "old unique",
      });
      service.artifacts.select(newest);
      const unknown = persist(service, identity("unknown-owner"), "old shared");
      const pin = persist(service, pinned, "pinned bytes");
      const indexMember = persist(service, indexHeld, "legacy index member");
      service.artifacts.persist({
        metadata: {
          ...service.artifacts.metadata(indexMember),
          run_id: "compaction:index",
          kind: "handoff-index",
          producer: "extension:compaction",
          media_type: "application/json",
        },
        content: JSON.stringify({
          schema_version: 1,
          records: [{ artifact_id: indexMember.artifact_id, digest: indexMember.content_digest }],
        }),
      });
      const chainInput = persist(service, chainHeld, "saved chain dependency");
      writeFailedChain(binding, chainInput, unknown);
      const pending = service.checkpointer.loadRun(active);
      pending.selectedArtifacts.push(pin);
      service.checkpointer.saveRun(pending, "fixture_dependency", {});
      clock(terminalAt);
      for (const id of [legacy, pinned, indexHeld, chainHeld])
        expect(cancel(service, id).action).toBe("cancelled");
      return { old, newest, unknown, pin, indexMember, chainInput };
    })();
    const sqlite = requireSqlite(process.getBuiltinModule("node:sqlite"));
    {
      // Simulate a historical terminal recorded before the separate witness ledger existed.
      using db = new sqlite.DatabaseSync(binding.paths.orchestration.database);
      db.prepare("DELETE FROM artifact_terminal_writes WHERE run_id=?").run(legacy.run_id);
    }
    await command(
      "artifact-retirement-cutover",
      `--confirm=${binding.projectId}:COLD-BACKUP-VERIFIED`
    );
    await command("artifact-pin", `--artifact-id=${data.pin.artifact_id}`);
    const postCutover = (() => {
      using service = open();
      start(service, recent);
      const ref = persist(service, recent, "new unique");
      expect(cancel(service, recent).action).toBe("cancelled");
      return ref;
    })();
    clock("2026-11-27T11:59:59.999Z");
    expect(await command("artifact-expire-runs", "--apply")).toMatchObject({
      retired_runs: 0,
      retired_refs: 0,
    });
    clock(cutoff);
    expect(await command("artifact-expire-runs")).toMatchObject({
      mode: "preview",
      eligible_runs: 2,
      eligible_refs: 5,
      batch_refs: 5,
      retired_runs: 0,
      retired_refs: 0,
    });
    {
      using service = open();
      expect(service.artifacts.read(data.newest).toString()).toBe("old unique");
      expect(service.checkpointer.runExists(legacy.run_id)).toBe(true);
      expect(await command("artifact-expire-runs", "--apply")).toMatchObject({ status: "busy" });
    }
    const applied = await command("artifact-expire-runs", "--apply");
    expect(applied).toMatchObject({ retired_runs: 2, retired_refs: 5 });
    if (applied.action !== "artifact-expire-runs" || applied.status !== "complete")
      throw new Error("expiration did not return a completed receipt");
    expect(applied.reclaimed_objects).toBeGreaterThanOrEqual(2);
    expect(applied.reclaimed_content_bytes).toBeGreaterThanOrEqual(20);
    for (const ref of [data.newest, postCutover]) {
      const digest = ref.content_digest;
      expect(
        existsSync(
          path.join(binding.paths.artifacts.objects, "sha256", digest.slice(0, 2), digest.slice(2))
        )
      ).toBe(false);
    }
    expect(await command("artifact-expire-runs", "--apply")).toMatchObject({
      retired_runs: 0,
      retired_refs: 0,
    });
    using service = open();
    expect(service.checkpointer.runExists(legacy.run_id)).toBe(false);
    expect(service.checkpointer.runExists(recent.run_id)).toBe(false);
    for (const retained of [active, pinned, indexHeld, chainHeld])
      expect(service.checkpointer.runExists(retained.run_id)).toBe(true);
    expect(service.checkpointer.loadRun(active).status).toBe("running");
    for (const expired of [data.old, data.newest, postCutover])
      expect(() => service.artifacts.read(expired)).toThrow(ArtifactExpiredError);
    expect(service.artifacts.selected(legacy.run_id, "observing", null)).toBeUndefined();
    expect(service.artifacts.read(data.unknown).toString()).toBe("old shared");
    expect(service.artifacts.read(data.pin).toString()).toBe("pinned bytes");
    expect(service.artifacts.read(data.indexMember).toString()).toBe("legacy index member");
    expect(service.artifacts.read(data.chainInput).toString()).toBe("saved chain dependency");
  });

  it("resumes a legacy cohort after a kill between the control and manifest commits", async () => {
    const { binding, open, clock, projectRoot, env } = fixture();
    const command = (action: string, ...args: string[]) =>
      executeStateCommand([action, `--project-root=${projectRoot}`, ...args], env);
    const id = identity("interrupted-legacy-terminal");
    const actualTime = new Date();
    const artifact = (() => {
      using service = open();
      start(service, id);
      const ref = persist(service, id, "before the manifest commit");
      clock("2026-11-26T12:00:00.000Z");
      cancel(service, id);
      return ref;
    })();
    const sqlite = requireSqlite(process.getBuiltinModule("node:sqlite"));
    {
      using db = new sqlite.DatabaseSync(binding.paths.orchestration.database);
      db.prepare("DELETE FROM artifact_terminal_writes WHERE run_id=?").run(id.run_id);
    }
    await command(
      "artifact-retirement-cutover",
      `--confirm=${binding.projectId}:COLD-BACKUP-VERIFIED`
    );
    vi.useRealTimers();
    const childCode = `
      import { DatabaseSync } from 'node:sqlite';
      const [cli, project, id, fixtureClock] = process.argv.slice(1);
      // The selected production command uses new Date(), not a user-supplied cutoff.
      const RealDate = Date;
      globalThis.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [fixtureClock])); }
      };
      const exec = DatabaseSync.prototype.exec;
      DatabaseSync.prototype.exec = function (sql) {
        exec.call(this, sql);
        if (sql === 'COMMIT' && this.location()?.endsWith('/orchestration.db') &&
            !this.prepare('SELECT 1 FROM runs WHERE run_id=?').get(id)) {
          process.stdout.write('control-committed');
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
        }
      };
      process.argv = [process.execPath, cli, 'artifact-expire-runs', '--project-root=' + project, '--apply'];
      await import(cli);
    `;
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        childCode,
        fileURLToPath(new URL("../dist/state-cli.js", import.meta.url)),
        projectRoot,
        id.run_id,
        cutoff,
      ],
      { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "inherit"] }
    );
    const closed = once(child, "close");
    try {
      const ready: unknown = (await Promise.race([once(child.stdout, "data"), closed])).at(0);
      expect(Buffer.isBuffer(ready) && ready.toString()).toBe("control-committed");
    } finally {
      child.kill("SIGKILL");
      await closed;
    }
    expect(await closed).toEqual([null, "SIGKILL"]);
    {
      using service = open();
      expect(service.checkpointer.runExists(id.run_id)).toBe(false);
      expect(service.artifacts.read(artifact).toString()).toBe("before the manifest commit");
    }
    vi.useFakeTimers({ toFake: ["Date"] });
    clock(cutoff);
    expect(await command("artifact-expire-runs", "--apply")).toMatchObject({
      retired_runs: 0,
      retired_refs: 2,
    });
    clock(actualTime.toISOString());
    using service = open();
    expect(() => service.artifacts.read(artifact)).toThrow(ArtifactExpiredError);
  });

  it("leaves the checkpoint intact if the artifact bytes cannot be verified", async () => {
    const { binding, open, clock, projectRoot, env } = fixture();
    const command = (action: string, ...args: string[]) =>
      executeStateCommand([action, `--project-root=${projectRoot}`, ...args], env);
    const id = identity("corrupt-candidate");
    const artifact = (() => {
      using service = open();
      start(service, id);
      const ref = persist(service, id);
      clock(terminalAt);
      cancel(service, id);
      return ref;
    })();
    await command(
      "artifact-retirement-cutover",
      `--confirm=${binding.projectId}:COLD-BACKUP-VERIFIED`
    );
    const { content_digest: digest } = artifact;
    writeFileSync(
      path.join(binding.paths.artifacts.objects, "sha256", digest.slice(0, 2), digest.slice(2)),
      "corrupt fixture"
    );
    clock(cutoff);
    await expect(command("artifact-expire-runs", "--apply")).rejects.toThrow(/exact bytes/u);
    using service = open();
    expect(service.checkpointer.loadRun(id).status).toBe("cancelled");
    expect(service.artifacts.refById(artifact.artifact_id)).toEqual(artifact);
  });
});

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
