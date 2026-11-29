import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactStore } from "../dist/artifact-store.js";
import { Checkpointer } from "../dist/checkpointer.js";
import { RunContext } from "../dist/context.js";
import { initializePennyState, resolvePennyRuntimeState } from "../dist/state/setup.js";
import { upgradePennyState } from "../dist/state/upgrade.js";
import { parseJson, requireNumber, requireRecord, requireSqlite } from "./helpers/narrowing.js";

const roots: string[] = [];

function sandbox(label: string): string {
  const root = mkdtempSync(path.join(tmpdir(), `penny-state-upgrade-${label}-`));
  chmodSync(root, 0o700);
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(label: string) {
  const root = sandbox(label);
  const projectRoot = path.join(root, "project");
  const stateRoot = path.join(root, "state");
  const backupParent = path.join(root, "backups");
  mkdirSync(projectRoot, { mode: 0o700 });
  mkdirSync(backupParent, { mode: 0o700 });
  const env = { PENNY_STATE_ROOT: stateRoot };
  const state = initializePennyState(projectRoot, { env });
  return { root, projectRoot, backupParent, env, state };
}

function database(file: string): import("node:sqlite").DatabaseSync {
  const sqlite = requireSqlite(
    process.getBuiltinModule("node:sqlite"),
    "state-upgrade test SQLite runtime"
  );
  return new sqlite.DatabaseSync(file);
}

function userVersion(file: string): number {
  using db = database(file);
  const row = requireRecord(db.prepare("PRAGMA user_version").get(), "user-version row");
  return requireNumber(row["user_version"], "user-version value");
}

function downgradeToV10(file: string): void {
  using db = database(file);
  db.exec(`
    PRAGMA wal_autocheckpoint=0;
    INSERT INTO runs(
      run_id, session_id, playbook, engine_owner, schema_version, status,
      state_id, context_json, created_at, updated_at
    ) VALUES(
      'retained-run', 'retained-session', 'research', 'typescript', 2, 'running',
      'observing', '{"goal":"retained"}', 't0', 't1'
    );
    DROP TABLE artifact_terminal_writes; DROP TABLE artifact_protection_roots; DROP TABLE host_operation_calls;
    DROP TABLE child_workflow_calls;
    PRAGMA user_version=10;
  `);
}

function retainedRunCount(file: string): number {
  using db = database(file);
  const row = requireRecord(
    db.prepare("SELECT COUNT(*) AS count FROM runs WHERE run_id='retained-run'").get(),
    "retained run count"
  );
  return requireNumber(row["count"], "retained run count");
}

function persistRetainedArtifact(
  artifactRoot: string,
  projectId: string
): { readonly artifactId: string; readonly bytes: Buffer } {
  const bytes = Buffer.from("retained artifact bytes\n雪", "utf8");
  using store = ArtifactStore.openExisting(artifactRoot, { projectId });
  const ref = store.persist({
    metadata: {
      schema_version: 2,
      run_id: "retained-run",
      phase: "observing",
      branch_id: null,
      kind: "agent-output",
      operation_id: "retained-output",
      version: 1,
      producer: "agent:echo",
      media_type: "text/plain; charset=utf-8",
      parent_ref: null,
      upstream_refs: [],
    },
    content: bytes,
  });
  return { artifactId: ref.artifact_id, bytes };
}

describe("active-project state upgrade", () => {
  it("backs up and upgrades populated v10 state while retaining artifacts and identities", async () => {
    const { projectRoot, backupParent, env, state } = fixture("success");
    const retained = persistRetainedArtifact(state.paths.artifacts.root, state.projectId);
    const receiptKeySha256 = createHash("sha256")
      .update(readFileSync(state.paths.orchestration.receiptKey))
      .digest("hex");
    downgradeToV10(state.paths.orchestration.database);

    expect(() => resolvePennyRuntimeState(projectRoot, { env })).toThrow(
      "schema 10 is not current"
    );
    const result = await upgradePennyState({
      projectRoot,
      backupDirectory: backupParent,
      rootOptions: { env },
    });

    expect(result).toMatchObject({
      projectId: state.projectId,
      sourceVersion: 10,
      targetVersion: 14,
      changed: true,
    });
    expect(result.backupRoot).not.toBeNull();
    expect(result.backupDatabase).not.toBeNull();
    if (result.backupRoot === null || result.backupDatabase === null) {
      throw new Error("upgrade omitted its verified backup");
    }
    expect(userVersion(result.backupDatabase)).toBe(10);
    expect(
      Checkpointer.inspectExistingSchema(result.backupDatabase, state.projectId)
    ).toMatchObject({
      actualVersion: 10,
      upgradeRequired: true,
      upgradeSupported: true,
    });
    const backupManifest = parseJson(
      readFileSync(path.join(result.backupRoot, "upgrade-backup.json"), "utf8")
    );
    expect(backupManifest).toMatchObject({
      schema_version: 1,
      phase: "upgraded",
      project_id: state.projectId,
      source_schema_version: 10,
      target_schema_version: 14,
      database_file: "orchestration-before-upgrade.db",
    });
    expect(requireRecord(backupManifest, "upgrade backup manifest")["database_sha256"]).toBe(
      createHash("sha256").update(readFileSync(result.backupDatabase)).digest("hex")
    );

    const recoveryCopy = path.join(result.backupRoot, "recovery-check.db");
    copyFileSync(result.backupDatabase, recoveryCopy);
    chmodSync(recoveryCopy, 0o600);
    expect(retainedRunCount(recoveryCopy)).toBe(1);
    await Checkpointer.upgradeExisting(recoveryCopy, state.projectId, async () => undefined);
    expect(userVersion(recoveryCopy)).toBe(14);
    expect(retainedRunCount(recoveryCopy)).toBe(1);
    using recoveredCheckpointer = new Checkpointer(recoveryCopy, undefined, {
      projectId: state.projectId,
    });
    expect(recoveredCheckpointer).toBeDefined();

    expect(resolvePennyRuntimeState(projectRoot, { env }).projectId).toBe(state.projectId);
    expect(retainedRunCount(state.paths.orchestration.database)).toBe(1);
    using artifacts = ArtifactStore.openExisting(state.paths.artifacts.root, {
      projectId: state.projectId,
    });
    expect(artifacts.readById(retained.artifactId)).toEqual(retained.bytes);
    expect(
      createHash("sha256").update(readFileSync(state.paths.orchestration.receiptKey)).digest("hex")
    ).toBe(receiptKeySha256);

    const backupCount = readdirSync(backupParent).length;
    const repeated = await upgradePennyState({
      projectRoot,
      backupDirectory: backupParent,
      rootOptions: { env },
    });
    expect(repeated).toMatchObject({ changed: false, sourceVersion: 14, targetVersion: 14 });
    expect(repeated.backupRoot).toBeNull();
    expect(readdirSync(backupParent)).toHaveLength(backupCount);
  });

  it("upgrades a retained v12 store by adding empty host-operation and terminal-write tables", async () => {
    const { projectRoot, backupParent, env, state } = fixture("v12-to-v14");
    {
      using db = database(state.paths.orchestration.database);
      db.exec(
        "DROP TABLE artifact_terminal_writes; DROP TABLE artifact_protection_roots; DROP TABLE host_operation_calls; PRAGMA user_version=12;"
      );
    }
    {
      using db = database(state.state.catalogDatabase);
      db.exec(`
        DROP TABLE host_capacity_snapshots;
        DROP TABLE host_capacity_records;
        DROP TABLE host_capacity_policy;
        DROP TABLE host_backend_quarantine_resets;
        DROP TABLE host_backend_dispositions;
        DROP TABLE host_backend_lease_events;
        DROP TABLE host_backend_leases;
        DROP TABLE host_operation_queue;
        PRAGMA user_version=2;
      `);
    }

    const result = await upgradePennyState({
      projectRoot,
      backupDirectory: backupParent,
      rootOptions: { env },
    });
    expect(result).toMatchObject({
      sourceVersion: 12,
      targetVersion: 14,
      changed: true,
    });
    using db = database(state.paths.orchestration.database);
    expect(db.prepare("SELECT COUNT(*) AS count FROM host_operation_calls").get()).toMatchObject({
      count: 0,
    });
    using catalog = database(state.state.catalogDatabase);
    expect(catalog.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 4 });
  });

  it("rolls back a v13 upgrade failure and does not enroll a legacy terminal on retry or replay", async () => {
    const { projectRoot, backupParent, env, state } = fixture("v13-terminal");
    const dbPath = state.paths.orchestration.database;
    const identity = {
      schema_version: 2,
      engine_owner: "typescript",
      run_id: "legacy-terminal",
      session_id: "fixture",
      playbook: "research",
    } as const;
    {
      using owner = Checkpointer.openExisting(dbPath, undefined, { projectId: state.projectId });
      const context = RunContext.create({
        identity,
        projectRoot,
        goal: "Existing terminal fixture",
        constraints: {},
        trustProfile: "trusted-interactive",
        maxSteps: 8,
      });
      owner.createRun(context, "started", {});
      context.status = "cancelled";
      context.pendingDirective = context.terminalDirective = {
        schema_version: 2,
        action: "cancelled",
        identity,
        status: "cancelled",
        met: false,
        result: {},
        artifacts: [],
        unresolved: [],
      };
      owner.saveRun(context, "cancelled", {});
    }
    {
      using db = database(dbPath);
      db.exec(
        "DROP TABLE artifact_terminal_writes; DROP TABLE artifact_protection_roots; PRAGMA user_version=13;"
      );
    }
    const opts = { projectRoot, backupDirectory: backupParent, rootOptions: { env } };
    await expect(
      upgradePennyState({
        ...opts,
        faultInjector(point) {
          if (point === "after-v14-migration") throw new Error("synthetic v14 migration failure");
        },
      })
    ).rejects.toThrow("synthetic v14 migration failure");
    expect(userVersion(dbPath)).toBe(13);
    expect(() => resolvePennyRuntimeState(projectRoot, { env })).toThrow(
      "schema 13 is not current"
    );
    const result = await upgradePennyState(opts);
    expect(result).toMatchObject({ sourceVersion: 13, targetVersion: 14, changed: true });
    {
      using owner = Checkpointer.openExisting(dbPath, undefined, { projectId: state.projectId });
      const retained = owner.loadRun(identity);
      expect(retained.terminalDirective?.action).toBe("cancelled");
      owner.saveRun(retained, "replayed", {});
    }
    expect(
      Checkpointer.inspectArtifactCleanupRuns(dbPath, state.projectId, (lookup) =>
        lookup(identity.run_id)
      )
    ).toMatchObject({
      checkpoint: { status: "cancelled" },
      terminalWrite: undefined,
    });
  });

  it("retains a verified backup and rolls back schema v10 after a mid-upgrade failure", async () => {
    const { projectRoot, backupParent, env, state } = fixture("failure");
    downgradeToV10(state.paths.orchestration.database);

    await expect(
      upgradePennyState({
        projectRoot,
        backupDirectory: backupParent,
        rootOptions: { env },
        faultInjector(point) {
          if (point === "after-v11-migration") throw new Error("synthetic mid-upgrade failure");
        },
      })
    ).rejects.toThrow("synthetic mid-upgrade failure");

    expect(userVersion(state.paths.orchestration.database)).toBe(10);
    expect(retainedRunCount(state.paths.orchestration.database)).toBe(1);
    const [backupName] = readdirSync(backupParent);
    expect(backupName).toBeDefined();
    if (backupName === undefined) throw new Error("failed upgrade omitted its backup");
    const backupRoot = path.join(backupParent, backupName);
    const backupDatabase = path.join(backupRoot, "orchestration-before-upgrade.db");
    expect(existsSync(backupDatabase)).toBe(true);
    expect(userVersion(backupDatabase)).toBe(10);
    expect(
      parseJson(readFileSync(path.join(backupRoot, "upgrade-backup.json"), "utf8"))
    ).toMatchObject({
      phase: "prepared",
      source_schema_version: 10,
      target_schema_version: 14,
    });
  });

  it("refuses a concurrent administrative upgrade lock without creating a backup", async () => {
    const { projectRoot, backupParent, env, state } = fixture("locked");
    downgradeToV10(state.paths.orchestration.database);
    const lockSuffix = createHash("sha256")
      .update(state.projectId, "utf8")
      .digest("hex")
      .slice(0, 24);
    const lock = path.join(state.state.locks, `upgrade-${lockSuffix}.lock`);
    writeFileSync(lock, "held\n", { mode: 0o600 });

    await expect(
      upgradePennyState({
        projectRoot,
        backupDirectory: backupParent,
        rootOptions: { env },
      })
    ).rejects.toThrow("state upgrade is locked by another operator process");
    expect(userVersion(state.paths.orchestration.database)).toBe(10);
    expect(readdirSync(backupParent)).toEqual([]);
  });

  it("rejects backup overlap before creating a destination", async () => {
    const { projectRoot, env, state } = fixture("overlap");
    downgradeToV10(state.paths.orchestration.database);
    await expect(
      upgradePennyState({
        projectRoot,
        backupDirectory: path.join(projectRoot, "backup"),
        rootOptions: { env },
      })
    ).rejects.toThrow("must not overlap");
    expect(existsSync(path.join(projectRoot, "backup"))).toBe(false);
    expect(userVersion(state.paths.orchestration.database)).toBe(10);
  });
});
