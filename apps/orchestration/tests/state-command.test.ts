import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { ArtifactStore } from "../dist/artifact-store.js";
import { Checkpointer } from "../dist/checkpointer.js";
import { RunContext } from "../dist/context.js";
import type { RunStatus } from "../dist/contracts.js";
import { inspectArtifactCleanup } from "../dist/state/artifact-cleanup.js";
import { executeStateCommand } from "../dist/state/index.js";
import {
  initializePennyState,
  resolvePennyRuntimeState,
  resolvePennyStateStatus,
} from "../dist/state/setup.js";

const roots: string[] = [];

interface DatabaseSyncBoundary extends Disposable {
  exec(sql: string): void;
  prepare(sql: string): { run(...parameters: string[]): void };
}

interface SqliteRuntimeBoundary {
  readonly DatabaseSync: new (path: string) => DatabaseSyncBoundary;
}

function isSqliteRuntimeBoundary(value: unknown): value is SqliteRuntimeBoundary {
  return (
    value !== null &&
    typeof value === "object" &&
    "DatabaseSync" in value &&
    typeof value.DatabaseSync === "function"
  );
}

function openDatabase(path: string): DatabaseSyncBoundary {
  const runtime: unknown = process.getBuiltinModule("node:" + "sqlite");
  if (!isSqliteRuntimeBoundary(runtime)) throw new Error("node:sqlite is unavailable");
  return new runtime.DatabaseSync(path);
}

function sandbox(): string {
  const root = mkdtempSync(path.join(tmpdir(), "penny-state-command-test-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface StateTreeEntry {
  readonly path: string;
  readonly kind: "directory" | "file" | "other";
  readonly dev: number;
  readonly ino: number;
  readonly mode: number;
  readonly uid: number;
  readonly gid: number;
  readonly nlink: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ctimeMs: number;
  readonly birthtimeMs: number;
  readonly sha256: string | undefined;
}

/** Capture durable file bytes/identity; SQLite owns access times and sidecars. */
function stateTreeSnapshot(root: string): StateTreeEntry[] {
  const entries: StateTreeEntry[] = [];
  const visit = (candidate: string): void => {
    for (const name of readdirSync(candidate).sort((left, right) => left.localeCompare(right))) {
      // SQLite owns transient WAL/SHM bookkeeping. It must not mutate application
      // data, but zero filesystem-metadata mutation is not a safe read contract.
      if (name.endsWith("-wal") || name.endsWith("-shm")) continue;
      const child = path.join(candidate, name);
      const initial = lstatSync(child);
      if (initial.isDirectory() && !initial.isSymbolicLink()) visit(child);
      const bytes = initial.isFile() && !initial.isSymbolicLink() ? readFileSync(child) : undefined;
      const stat = lstatSync(child);
      entries.push({
        path: path.relative(root, child),
        kind: stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "other",
        dev: stat.dev,
        ino: stat.ino,
        mode: stat.mode,
        uid: stat.uid,
        gid: stat.gid,
        nlink: stat.nlink,
        size: stat.isDirectory() ? 0 : stat.size,
        mtimeMs: stat.isDirectory() ? 0 : stat.mtimeMs,
        ctimeMs: stat.isDirectory() ? 0 : stat.ctimeMs,
        birthtimeMs: stat.birthtimeMs,
        sha256: bytes === undefined ? undefined : createHash("sha256").update(bytes).digest("hex"),
      });
    }
  };
  visit(root);
  const rootStat = lstatSync(root);
  entries.push({
    path: ".",
    kind: "directory",
    dev: rootStat.dev,
    ino: rootStat.ino,
    mode: rootStat.mode,
    uid: rootStat.uid,
    gid: rootStat.gid,
    nlink: rootStat.nlink,
    size: 0,
    mtimeMs: 0,
    ctimeMs: 0,
    birthtimeMs: rootStat.birthtimeMs,
    sha256: undefined,
  });
  return entries.sort((left, right) => left.path.localeCompare(right.path));
}

describe("penny-state command", () => {
  it("requires an explicit absolute project root", async () => {
    await expect(executeStateCommand(["init"], {})).rejects.toThrow(
      "--project-root=PATH is required"
    );
    await expect(executeStateCommand(["init", "--project-root=relative"], {})).rejects.toThrow(
      "must be an absolute path"
    );
  });

  it("reports artifact inventory from exact project stores without changing rows or bytes", async () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const env = { PENNY_STATE_ROOT: path.join(root, "state") };
    const binding = initializePennyState(projectRoot, { env });
    const clock = new Date("2026-11-27T12:00:00.000Z");
    const checkpoint = [
      { id: "inactive", status: "complete", at: "2026-11-26T12:00:00.000Z" },
      { id: "recent", status: "cancelled", at: "2026-11-26T12:00:00.001Z" },
      { id: "paused", status: "awaiting_user", at: "2026-11-26T08:00:00.000Z" },
      { id: "invalid-time", status: "error", at: "not-a-timestamp" },
      { id: "future-time", status: "complete", at: "2026-11-27T12:00:00.001Z" },
    ] satisfies { id: string; status: RunStatus; at: string }[];
    {
      using control = Checkpointer.openExisting(binding.paths.orchestration.database, undefined, {
        projectId: binding.projectId,
      });
      for (const { id, status } of checkpoint) {
        const context = RunContext.create({
          identity: {
            schema_version: 2,
            run_id: id,
            session_id: id,
            playbook: "assess",
            engine_owner: "typescript",
          },
          goal: "synthetic inventory test",
          constraints: {},
          projectRoot,
          trustProfile: "trusted-interactive",
          maxSteps: 8,
        });
        context.status = status;
        control.createRun(context, "fixture", {});
      }
    }
    {
      using db = openDatabase(binding.paths.orchestration.database);
      // Use fixture-only timestamps to exercise both sides of the exact cutoff.
      const update = db.prepare("UPDATE runs SET updated_at=? WHERE run_id=?");
      for (const { id, at } of checkpoint) update.run(at, id);
    }
    {
      using store = ArtifactStore.openExisting(binding.paths.artifacts.root, {
        projectId: binding.projectId,
      });
      const persist = (run_id: string, operation_id: string, content: string) =>
        store.persist({
          metadata: {
            schema_version: 2,
            run_id,
            operation_id,
            phase: "fixture",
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
      persist("inactive", "old-1", "old");
      persist("inactive", "old-2", "old");
      persist("inactive", "shared-1", "shared");
      persist("paused", "shared-2", "shared");
      persist("recent", "young", "recent");
      persist("invalid-time", "bad", "bad");
      persist("future-time", "future", "future");
      persist("standalone-or-pruned", "other", "other");
    }

    const before = stateTreeSnapshot(env.PENNY_STATE_ROOT);
    const report = inspectArtifactCleanup(binding, clock);
    expect(report).toMatchObject({
      action: "artifact-cleanup",
      mode: "report_only",
      project_id: binding.projectId,
      checkpoint_age_cutoff: "2026-11-26T12:00:00.000Z",
      manifest_refs: 8,
      unique_manifest_digests: 6,
      manifest_unique_content_bytes: 29,
      shared_across_buckets_bytes: 6,
      reclaimable_bytes: null,
      lifecycle: {
        retained_nonterminal: { refs: 1, exclusive_manifest_bytes: 0 },
        retained_terminal_within_window: { refs: 1, exclusive_manifest_bytes: 6 },
        retained_terminal_past_window_by_checkpoint: { refs: 3, exclusive_manifest_bytes: 3 },
        missing_checkpoint: { refs: 1, exclusive_manifest_bytes: 5 },
        unclassified_checkpoint: { refs: 2, exclusive_manifest_bytes: 9 },
      },
    });
    const cli = await executeStateCommand(
      ["artifact-cleanup", `--project-root=${projectRoot}`],
      env
    );
    expect(cli).toMatchObject({
      action: "artifact-cleanup",
      manifest_refs: 8,
      reclaimable_bytes: null,
    });
    expect(JSON.stringify(cli)).not.toMatch(
      /standalone-or-pruned|synthetic inventory test|artifact_id/
    );
    expect(stateTreeSnapshot(env.PENNY_STATE_ROOT)).toEqual(before);
  });

  it("reports canonical v13 state without upgrading or claiming unavailable protections", async () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const env = { PENNY_STATE_ROOT: path.join(root, "state") };
    const binding = initializePennyState(projectRoot, { env });
    {
      using db = openDatabase(binding.paths.orchestration.database);
      db.exec(
        "DROP TABLE artifact_terminal_writes; DROP TABLE artifact_protection_roots; PRAGMA user_version=13;"
      );
    }
    const before = stateTreeSnapshot(env.PENNY_STATE_ROOT);
    const args = [`--project-root=${projectRoot}`];
    const report = await executeStateCommand(["artifact-cleanup", ...args], env);
    expect(report).toMatchObject({
      mode: "report_only",
      project_id: binding.projectId,
      control_schema_version: 13,
      terminal_writes: null,
      known_protection: null,
      reclaimable_bytes: null,
    });
    expect(report).toHaveProperty(
      "blockers",
      expect.arrayContaining(["owner_evidence_requires_state_upgrade"])
    );
    await expect(executeStateCommand(["readiness", ...args], env)).rejects.toThrow(
      "schema 13 is not current"
    );
    expect(stateTreeSnapshot(env.PENNY_STATE_ROOT)).toEqual(before);
    {
      using db = openDatabase(binding.paths.orchestration.database);
      db.exec("CREATE TABLE unexpected (id INTEGER PRIMARY KEY)");
    }
    await expect(executeStateCommand(["artifact-cleanup", ...args], env)).rejects.toThrow(
      "fingerprint is incompatible"
    );
  });

  it("refuses apply and unregistered projects without creating state", async () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const env = { PENNY_STATE_ROOT: path.join(root, "state") };
    const args = ["artifact-cleanup", `--project-root=${projectRoot}`];
    await expect(executeStateCommand([...args, "--apply"], env)).rejects.toThrow("report only");
    await expect(executeStateCommand(args, env)).rejects.toThrow("STATE_UNINITIALIZED");
    expect(existsSync(env.PENNY_STATE_ROOT)).toBe(false);

    const other = path.join(root, "other-project");
    mkdirSync(other, { mode: 0o700 });
    initializePennyState(other, { env });
    const before = stateTreeSnapshot(env.PENNY_STATE_ROOT);
    await expect(executeStateCommand(args, env)).rejects.toThrow("PROJECT_UNREGISTERED");
    expect(stateTreeSnapshot(env.PENNY_STATE_ROOT)).toEqual(before);
  });

  it("initializes and reports canonical stable paths", async () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const env = { PENNY_STATE_ROOT: path.join(root, "state") };

    const initialized = await executeStateCommand(["init", `--project-root=${projectRoot}`], env);
    const status = await executeStateCommand(["status", `--project-root=${projectRoot}`], env);

    if (initialized.action !== "init") throw new Error("state init returned an unexpected result");
    if (status.action !== "status") throw new Error("state status returned an unexpected result");
    expect(status.project_id).toBe(initialized.project_id);
    expect(path.basename(status.orchestration_database)).toBe("orchestration.db");
    expect(path.basename(status.artifact_manifest_database)).toBe("manifest.db");
    const requiredFiles = [
      status.orchestration_database,
      status.orchestration_receipt_key,
      status.artifact_manifest_database,
      path.join(status.state_root, "observability", "observability.db"),
    ];
    for (const file of requiredFiles) {
      expect(existsSync(file)).toBe(true);
      expect(lstatSync(file).mode & 0o777).toBe(0o600);
    }
  });

  it("refuses incomplete runtime state without recreating a missing store", async () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const env = { PENNY_STATE_ROOT: path.join(root, "state") };
    const initialized = await executeStateCommand(["init", `--project-root=${projectRoot}`], env);
    if (initialized.action !== "init") throw new Error("state init returned an unexpected result");

    rmSync(initialized.orchestration_database, { force: true });
    rmSync(`${initialized.orchestration_database}-wal`, { force: true });
    rmSync(`${initialized.orchestration_database}-shm`, { force: true });

    await expect(
      executeStateCommand(["status", `--project-root=${projectRoot}`], env)
    ).rejects.toThrow("STATE_COMPONENT_UNINITIALIZED");
    expect(existsSync(initialized.orchestration_database)).toBe(false);
  });

  it("does not repair an incomplete active partition during repeated init", async () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const env = { PENNY_STATE_ROOT: path.join(root, "state") };
    const initialized = await executeStateCommand(["init", `--project-root=${projectRoot}`], env);
    if (initialized.action !== "init") throw new Error("state init returned an unexpected result");

    rmSync(initialized.orchestration_database, { force: true });
    await expect(
      executeStateCommand(["init", `--project-root=${projectRoot}`], env)
    ).rejects.toThrow("STATE_COMPONENT_UNINITIALIZED");
    expect(existsSync(initialized.orchestration_database)).toBe(false);
  });

  it("refuses a symlinked retained store without mutating its target", async () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const env = { PENNY_STATE_ROOT: path.join(root, "state") };
    const initialized = await executeStateCommand(["init", `--project-root=${projectRoot}`], env);
    if (initialized.action !== "init") throw new Error("state init returned an unexpected result");

    const observabilityDatabase = path.join(
      initialized.state_root,
      "observability",
      "observability.db"
    );
    const victim = path.join(root, "victim.db");
    writeFileSync(victim, "do-not-touch", { mode: 0o644 });
    chmodSync(victim, 0o644);
    rmSync(observabilityDatabase, { force: true });
    symlinkSync(victim, observabilityDatabase);

    await expect(
      executeStateCommand(["init", `--project-root=${projectRoot}`], env)
    ).rejects.toThrow("STATE_COMPONENT_UNINITIALIZED");
    expect(lstatSync(victim).mode & 0o777).toBe(0o644);
  });

  it("rejects a current-version control database with an incompatible required table", async () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const env = { PENNY_STATE_ROOT: path.join(root, "state") };
    const initialized = await executeStateCommand(["init", `--project-root=${projectRoot}`], env);
    if (initialized.action !== "init") throw new Error("state init returned an unexpected result");

    {
      using database = openDatabase(initialized.orchestration_database);
      database.exec(`
        PRAGMA foreign_keys=OFF;
        DROP TABLE runs;
        CREATE TABLE runs(run_key TEXT PRIMARY KEY);
        PRAGMA user_version=14;
      `);
    }

    await expect(
      executeStateCommand(["status", `--project-root=${projectRoot}`], env)
    ).rejects.toThrow("missing required column 'run_id'");
  });

  it("performs readiness and status validation without mutating durable canonical data", () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const options = { env: { PENNY_STATE_ROOT: path.join(root, "state") } };
    const initialized = initializePennyState(projectRoot, options);

    const beforeRuntime = stateTreeSnapshot(initialized.state.root);
    expect(resolvePennyRuntimeState(projectRoot, options).projectId).toBe(initialized.projectId);
    expect(stateTreeSnapshot(initialized.state.root)).toEqual(beforeRuntime);

    const beforeStatus = stateTreeSnapshot(initialized.state.root);
    expect(resolvePennyStateStatus(projectRoot, options).projectId).toBe(initialized.projectId);
    expect(stateTreeSnapshot(initialized.state.root)).toEqual(beforeStatus);
  });

  it("rejects a repeated init on incomplete retained state without mutating it", () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const options = { env: { PENNY_STATE_ROOT: path.join(root, "state") } };
    const initialized = initializePennyState(projectRoot, options);
    rmSync(initialized.paths.orchestration.database, { force: true });
    rmSync(`${initialized.paths.orchestration.database}-wal`, { force: true });
    rmSync(`${initialized.paths.orchestration.database}-shm`, { force: true });

    const before = stateTreeSnapshot(initialized.state.root);
    expect(() => initializePennyState(projectRoot, options)).toThrow(
      "STATE_COMPONENT_UNINITIALIZED"
    );
    expect(stateTreeSnapshot(initialized.state.root)).toEqual(before);
  });

  it("rejects a missing global catalog without replacing retained state", () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const options = { env: { PENNY_STATE_ROOT: path.join(root, "state") } };
    const initialized = initializePennyState(projectRoot, options);
    const catalog = path.join(initialized.state.root, "catalog.db");
    rmSync(catalog, { force: true });
    rmSync(`${catalog}-wal`, { force: true });
    rmSync(`${catalog}-shm`, { force: true });

    const before = stateTreeSnapshot(initialized.state.root);
    expect(() => initializePennyState(projectRoot, options)).toThrow(
      "STATE_COMPONENT_UNINITIALIZED"
    );
    expect(stateTreeSnapshot(initialized.state.root)).toEqual(before);
  });

  it("refuses a retained catalog sidecar without replacing it", () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const options = { env: { PENNY_STATE_ROOT: path.join(root, "state") } };
    const initialized = initializePennyState(projectRoot, options);
    const catalog = path.join(initialized.state.root, "catalog.db");
    const retainedWal = `${catalog}-wal`;
    rmSync(catalog, { force: true });
    rmSync(retainedWal, { force: true });
    rmSync(`${catalog}-shm`, { force: true });
    writeFileSync(retainedWal, "retained catalog WAL", { mode: 0o600, flag: "wx" });

    const before = stateTreeSnapshot(initialized.state.root);
    expect(() => initializePennyState(projectRoot, options)).toThrow(
      "STATE_COMPONENT_UNINITIALIZED"
    );
    expect(stateTreeSnapshot(initialized.state.root)).toEqual(before);
  });

  it("refuses a retained catalog SHM sidecar without replacing it", () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    mkdirSync(projectRoot, { mode: 0o700 });
    const options = { env: { PENNY_STATE_ROOT: path.join(root, "state") } };
    const initialized = initializePennyState(projectRoot, options);
    const catalog = path.join(initialized.state.root, "catalog.db");
    const retainedShm = `${catalog}-shm`;
    rmSync(catalog, { force: true });
    rmSync(`${catalog}-wal`, { force: true });
    rmSync(retainedShm, { force: true });
    writeFileSync(retainedShm, "retained catalog SHM", { mode: 0o600, flag: "wx" });

    const before = stateTreeSnapshot(initialized.state.root);
    expect(() => initializePennyState(projectRoot, options)).toThrow(
      "STATE_COMPONENT_UNINITIALIZED"
    );
    expect(stateTreeSnapshot(initialized.state.root)).toEqual(before);
  });

  it("reports workflow readiness separately and upgrades a stale active partition", async () => {
    const root = sandbox();
    const projectRoot = path.join(root, "project");
    const backupRoot = path.join(root, "backups");
    mkdirSync(projectRoot, { mode: 0o700 });
    mkdirSync(backupRoot, { mode: 0o700 });
    const env = { PENNY_STATE_ROOT: path.join(root, "state") };
    const initialized = await executeStateCommand(["init", `--project-root=${projectRoot}`], env);
    if (initialized.action !== "init") throw new Error("state init returned an unexpected result");
    {
      using database = openDatabase(initialized.orchestration_database);
      database.exec(
        "DROP TABLE artifact_terminal_writes; DROP TABLE artifact_protection_roots; DROP TABLE host_operation_calls; DROP TABLE child_workflow_calls; PRAGMA user_version=10;"
      );
    }

    await expect(
      executeStateCommand(["readiness", `--project-root=${projectRoot}`], env)
    ).rejects.toMatchObject({
      code: "STATE_SCHEMA_INCOMPATIBLE",
      details: {
        component: "orchestration",
        actualSchemaVersion: 10,
        requiredSchemaVersion: 14,
        upgradeSupported: true,
        recoveryAction: "penny-state-upgrade",
      },
    });
    const upgraded = await executeStateCommand(
      ["upgrade", `--project-root=${projectRoot}`, `--backup-dir=${backupRoot}`],
      env
    );
    expect(upgraded).toMatchObject({
      action: "upgrade",
      project_id: initialized.project_id,
      source_schema_version: 10,
      target_schema_version: 14,
      changed: true,
    });
    if (upgraded.action !== "upgrade") throw new Error("state upgrade returned wrong action");
    expect(upgraded.backup_root).not.toBeNull();
    expect(upgraded.backup_database).not.toBeNull();
    const ready = await executeStateCommand(["readiness", `--project-root=${projectRoot}`], env);
    expect(ready.action).toBe("readiness");
  });

  it("does not expose a legacy import or migration through setup", async () => {
    const help = await executeStateCommand(["help"], {});
    expect(help.action).toBe("help");
    if (help.action !== "help") throw new Error("expected help result");
    expect(help.text).toContain("never mutate or import retained state");
    expect(help.text).toContain("penny-state upgrade --project-root=PATH --backup-dir=PATH");
    expect(help.text).not.toContain("orchestration-v2.db");
  });
});
