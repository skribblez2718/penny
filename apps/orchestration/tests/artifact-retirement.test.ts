import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ArtifactExpiredError,
  ArtifactStore,
  executeStateCommand,
  initializePennyState,
  type ArtifactRef,
} from "../dist/index.js";
import { requireSqlite } from "./helpers/narrowing.js";

const cli = fileURLToPath(new URL("../dist/state-cli.js", import.meta.url));
const pauseUnlink = `
  import fs from 'node:fs';
  import { syncBuiltinESMExports } from 'node:module';
  const [cli, project, target, phase] = process.argv.slice(1);
  const unlink = fs.unlinkSync;
  const pause = () => {
    fs.writeSync(1, 'unlink-boundary');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  };
  fs.unlinkSync = (file) => {
    if (file === target && phase === 'before') pause();
    unlink(file);
    if (file === target && phase === 'after') pause();
  };
  syncBuiltinESMExports();
  process.argv = [process.execPath, cli, 'artifact-cleanup-apply', '--project-root=' + project];
  await import(cli);
`;

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "penny-retirement-"));
  const project = path.join(root, "project");
  mkdirSync(project, { mode: 0o700 });
  const env = { ...process.env, PENNY_STATE_ROOT: path.join(root, "state") };
  const binding = initializePennyState(project, { env });
  const command = (action: string, ...args: string[]) =>
    executeStateCommand([action, `--project-root=${project}`, ...args], env);
  const open = () =>
    ArtifactStore.openExisting(binding.paths.artifacts.root, { projectId: binding.projectId });
  return {
    root,
    project,
    binding,
    env,
    command,
    open,
    cutover: () =>
      command("artifact-retirement-cutover", `--confirm=${binding.projectId}:COLD-BACKUP-VERIFIED`),
    release: (ref: ArtifactRef, digest = ref.content_digest) =>
      command(
        "artifact-release",
        `--artifact-id=${ref.artifact_id}`,
        `--sha256=${digest}`,
        `--confirm=${ref.artifact_id}:${digest}:ALL-OWNERS-RELEASED`
      ),
    apply: () => command("artifact-cleanup-apply"),
    artifact: (id: string, content = id, upstream_refs: ArtifactRef[] = []) => {
      using store = open();
      return store.persist({
        metadata: {
          schema_version: 2,
          run_id: id,
          phase: "result",
          branch_id: null,
          kind: "agent-output",
          operation_id: "collect",
          version: 1,
          producer: "fixture",
          media_type: "text/plain",
          parent_ref: null,
          upstream_refs,
        },
        content,
      });
    },
    objectFile: (ref: ArtifactRef) =>
      path.join(
        binding.paths.artifacts.objects,
        "sha256",
        ref.content_digest.slice(0, 2),
        ref.content_digest.slice(2)
      ),
    [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
  };
}

describe("published retirement owner", () => {
  it("refuses to cut over until an already-open lockless SQLite reader drains", async () => {
    using item = fixture();
    const hold = `
      import { DatabaseSync } from 'node:sqlite';
      using db = new DatabaseSync(process.argv[1], { readOnly: true });
      db.exec('BEGIN');
      db.prepare('SELECT COUNT(*) FROM artifacts').get();
      const finished = new Promise((resolve) => process.stdin.once('end', resolve));
      process.stdin.resume();
      process.stdout.write('reading');
      await finished;
    `;
    const child = spawn(
      process.execPath,
      ["--input-type=module", "-e", hold, item.binding.paths.artifacts.manifestDatabase],
      { stdio: ["pipe", "pipe", "inherit"] }
    );
    const closed = once(child, "close");
    try {
      const ready: unknown = (await Promise.race([once(child.stdout, "data"), closed])).at(0);
      expect(Buffer.isBuffer(ready) && ready.toString()).toBe("reading");
      await expect(item.cutover()).rejects.toThrow(/locked|busy/u);
    } finally {
      child.stdin.end();
      await closed;
    }
    expect(await item.cutover()).toMatchObject({ changed: true });
    expect(await item.cutover()).toMatchObject({ changed: false });
    const { DatabaseSync } = requireSqlite(process.getBuiltinModule("node:sqlite"));
    using legacy = new DatabaseSync(item.binding.paths.artifacts.manifestDatabase, {
      readOnly: true,
    });
    expect(legacy.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 2 });
    expect(() => legacy.prepare("SELECT * FROM artifacts")).toThrow(/no such table/u);
    using control = new DatabaseSync(item.binding.paths.orchestration.database, { readOnly: true });
    expect(control.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 15 });
  });

  it("resumes after a kill between the control and manifest cutover commits", async () => {
    using item = fixture();
    const retained = item.artifact("prior-bytes");
    const pause = `
      import { DatabaseSync } from 'node:sqlite';
      const [cli, project, confirmation] = process.argv.slice(1);
      const exec = DatabaseSync.prototype.exec;
      DatabaseSync.prototype.exec = function (sql) {
        exec.call(this, sql);
        if (sql === 'PRAGMA user_version=15; COMMIT;') {
          process.stdout.write('control-committed');
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
        }
      };
      process.argv = [process.execPath, cli, 'artifact-retirement-cutover', '--project-root=' + project, '--confirm=' + confirmation];
      await import(cli);
    `;
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        pause,
        cli,
        item.project,
        `${item.binding.projectId}:COLD-BACKUP-VERIFIED`,
      ],
      {
        env: item.env,
        stdio: ["ignore", "pipe", "inherit"],
      }
    );
    const closed = once(child, "close");
    try {
      const ready: unknown = (await Promise.race([once(child.stdout, "data"), closed])).at(0);
      expect(Buffer.isBuffer(ready) && ready.toString()).toBe("control-committed");
      expect(await item.apply()).toMatchObject({ status: "busy" });
    } finally {
      child.kill("SIGKILL");
      await closed;
    }
    expect(await closed).toEqual([null, "SIGKILL"]);
    await expect(item.apply()).rejects.toThrow(/journal mode|completed manifest cutover/u);
    expect(await item.cutover()).toMatchObject({ changed: true });
    expect(await item.command("readiness")).toMatchObject({ action: "readiness" });
    using store = item.open();
    expect(store.readById(retained.artifact_id).toString()).toBe("prior-bytes");
  });

  it("requires exact release and respects recovery roots, lineage and shared bytes", async () => {
    using item = fixture();
    const historical = item.artifact("before-cutover");
    await expect(item.apply()).rejects.toThrow(/completed manifest cutover/u);
    await expect(item.command("artifact-retirement-cutover")).rejects.toThrow(/confirmation/u);
    await item.cutover();
    await expect(item.release(historical)).rejects.toThrow(/pre-cutover/u);
    const removable = item.artifact("released", "shared fixture bytes");
    const retained = item.artifact("retained", "shared fixture bytes");
    const parent = item.artifact("parent");
    item.artifact("child", "child fixture", [parent]);
    await expect(item.release(parent)).rejects.toThrow(/protected/u);
    await expect(item.release(removable, "0".repeat(64))).rejects.toThrow(/exact manifest/u);
    await expect(
      item.command(
        "artifact-release",
        `--artifact-id=${removable.artifact_id}`,
        `--sha256=${removable.content_digest}`
      )
    ).rejects.toThrow(/confirmation/u);
    expect(await item.apply()).toMatchObject({ retired_refs: 0 });
    await item.release(removable);
    await item.release(retained);
    {
      using store = item.open();
      store.retainForPiRecovery([
        { artifact_id: retained.artifact_id, digest: retained.content_digest },
      ]);
    }
    expect(await item.apply()).toMatchObject({
      retired_refs: 1,
      reclaimed_objects: 0,
      blocked_releases: 1,
    });
    expect(existsSync(item.objectFile(removable))).toBe(true);
    using store = item.open();
    expect(store.readById(retained.artifact_id).toString()).toBe("shared fixture bytes");
    expect(() => store.readById(removable.artifact_id)).toThrow(ArtifactExpiredError);
    expect(() => item.artifact("released", "shared fixture bytes")).toThrow(ArtifactExpiredError);
  });

  it.each(["before", "after"] as const)(
    "recovers a real interruption %s unlink and can restore a cold backup",
    async (phase) => {
      using item = fixture();
      await item.cutover();
      const target = item.artifact("pending", "recoverable fixture bytes");
      const backup = path.join(item.root, "backup");
      execFileSync("/usr/bin/cp", ["-a", item.binding.paths.root, backup]);
      await item.release(target);
      const file = item.objectFile(target);
      const child = spawn(
        process.execPath,
        ["--input-type=module", "-e", pauseUnlink, cli, item.project, file, phase],
        { env: item.env, stdio: ["ignore", "pipe", "inherit"] }
      );
      const closed = once(child, "close");
      try {
        const ready: unknown = (await Promise.race([once(child.stdout, "data"), closed])).at(0);
        expect(Buffer.isBuffer(ready) && ready.toString()).toBe("unlink-boundary");
        expect(await item.apply()).toMatchObject({ status: "busy" });
        expect(existsSync(file)).toBe(phase === "before");
      } finally {
        child.kill("SIGKILL");
        await closed;
      }
      expect(await closed).toEqual([null, "SIGKILL"]);
      {
        using store = item.open();
        expect(() => store.readById(target.artifact_id)).toThrow(ArtifactExpiredError);
      }
      expect(await item.apply()).toMatchObject({
        retired_refs: 0,
        reclaimed_objects: phase === "before" ? 1 : 0,
      });
      expect(existsSync(file)).toBe(false);
      expect(await item.apply()).toMatchObject({ retired_refs: 0, reclaimed_objects: 0 });
      renameSync(item.binding.paths.root, path.join(item.root, "retired"));
      renameSync(backup, item.binding.paths.root);
      using restored = item.open();
      expect(restored.readById(target.artifact_id).toString()).toBe("recoverable fixture bytes");
    }
  );
});
