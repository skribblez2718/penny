import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { ArtifactStore, initializePennyState } from "../dist/index.js";

const cli = fileURLToPath(new URL("../dist/state-cli.js", import.meta.url));
const entry = new URL("../dist/index.js", import.meta.url).href;
const readerWriter = `
  const { ArtifactStore, Checkpointer, resolvePennyProjectState } = await import(process.argv[1]);
  const [mode, projectRoot, artifactId] = process.argv.slice(2);
  const binding = resolvePennyProjectState(projectRoot);
  const { paths, projectId } = binding;
  const run = async () => {
    if (mode === 'writer') {
      using control = Checkpointer.openExisting(paths.orchestration.database, undefined, { projectId });
      process.stdout.write('writing');
      await new Promise((resolve) => process.stdin.once('data', resolve));
      control.setOperatorArtifactPin(artifactId, true);
    } else {
      using store = ArtifactStore.openExisting(paths.artifacts.root, { projectId });
      if (store.readById(artifactId).toString() !== 'exact fixture bytes') throw new Error('read mismatch');
      process.stdout.write('reading');
      await new Promise((resolve) => process.stdin.once('data', resolve));
      if (store.readById(artifactId).toString() !== 'exact fixture bytes') throw new Error('read mismatch');
    }
    process.stdin.pause();
  };
  await run();
`;

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "penny-artifact-lock-"));
  const env = { ...process.env, PENNY_STATE_ROOT: path.join(root, "state") };
  const project = (name: string) => {
    const projectRoot = path.join(root, name);
    mkdirSync(projectRoot, { mode: 0o700 });
    return initializePennyState(projectRoot, { env });
  };
  const binding = project("project");
  function invoke(
    action: string,
    projectRoot = binding.canonicalProjectRoot,
    options: string[] = []
  ) {
    const text = execFileSync(
      process.execPath,
      [cli, action, `--project-root=${projectRoot}`, ...options],
      {
        env,
        encoding: "utf8",
        timeout: 12_000,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    const result: unknown = JSON.parse(text);
    return result;
  }
  function persist(content = "exact fixture bytes", runId = "fixture") {
    using store = ArtifactStore.openExisting(binding.paths.artifacts.root, {
      projectId: binding.projectId,
    });
    return store.persist({
      metadata: {
        schema_version: 2,
        run_id: runId,
        phase: "output",
        operation_id: "fixture",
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
  }
  return {
    root,
    binding,
    env,
    invoke,
    persist,
    project,
    [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
  };
}

const probe = "artifact-cleanup-check-lock";
const sweep = "artifact-cleanup-staged-writes";
const stagingName = ".penny-locked-writes-v1";

// Stop the real compiled CLI after unlink and before its directory sync. No
// production fault-injection switch or mutation of a retained partition is needed.
const pauseAfterUnlink = `
  import fs from 'node:fs';
  import { syncBuiltinESMExports } from 'node:module';
  const [cli, root, target] = process.argv.slice(1);
  const unlink = fs.unlinkSync;
  fs.unlinkSync = (file) => {
    unlink(file);
    if (file === target) {
      fs.writeSync(1, 'unlinked');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
    }
  };
  syncBuiltinESMExports();
  process.argv = [process.execPath, cli, '${sweep}', '--project-root=' + root];
  await import(cli);
`;

const pauseBeforePublish = `
  import fs from 'node:fs';
  import { syncBuiltinESMExports } from 'node:module';
  const [entry, root, directory] = process.argv.slice(1);
  const rename = fs.renameSync;
  fs.renameSync = (source, destination) => {
    if (source.startsWith(directory + '/')) {
      fs.writeSync(1, 'staged');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
    }
    rename(source, destination);
  };
  syncBuiltinESMExports();
  const { ArtifactStore, resolvePennyProjectState } = await import(entry);
  const { paths, projectId } = resolvePennyProjectState(root);
  using store = ArtifactStore.openExisting(paths.artifacts.root, { projectId });
  store.persist({
    metadata: {
      schema_version: 2, run_id: 'interrupted', phase: 'output', operation_id: 'test',
      branch_id: null, kind: 'agent-output', version: 1, producer: 'fixture',
      media_type: 'text/plain', parent_ref: null, upstream_refs: [],
    },
    content: 'interrupted bytes',
  });
`;

describe("project artifact maintenance admission", () => {
  it.each(["reader", "writer"] as const)(
    "skips an active %s in another process and reopens after exit",
    async (mode) => {
      using testState = fixture();
      const { binding, invoke, persist, env } = testState;
      const { artifact_id: id } = persist();
      const other = testState.project("other-project");
      expect(invoke(probe)).toMatchObject({ status: "available", project_id: binding.projectId });
      const child = spawn(
        process.execPath,
        ["--input-type=module", "-e", readerWriter, entry, mode, binding.canonicalProjectRoot, id],
        {
          env,
          stdio: ["pipe", "pipe", "inherit"],
        }
      );
      const closed = once(child, "close");
      try {
        const ready: unknown = (await Promise.race([once(child.stdout, "data"), closed])).at(0);
        expect(Buffer.isBuffer(ready) && ready.toString()).toBe(
          mode === "reader" ? "reading" : "writing"
        );
        expect(invoke(probe)).toMatchObject({ status: "busy", project_id: binding.projectId });
        expect(invoke(probe, other.canonicalProjectRoot)).toMatchObject({
          status: "available",
          project_id: other.projectId,
        });
        expect(invoke("artifact-cleanup")).toMatchObject({ mode: "report_only", manifest_refs: 1 });
        child.stdin.end("finish");
        expect(await closed).toEqual([0, null]);
        expect(invoke(probe)).toMatchObject({ status: "available" });
        expect(invoke("artifact-cleanup")).toMatchObject({
          known_protection: { operator_pins: mode === "writer" ? 1 : 0 },
        });
      } finally {
        child.kill("SIGKILL");
        await closed;
      }
    },
    30_000
  );

  it("blocks new canonical opens while exclusive and releases the lock on process death", async () => {
    using testState = fixture();
    const { binding, invoke, persist } = testState;
    const ref = persist();
    const lockFile = path.join(
      binding.state.locks,
      `artifact-maintenance-${binding.projectId}.lock`
    );
    // Exercise the OS interlock without adding a production command that holds it open.
    const script = "process.stdout.write('held'); process.stdin.resume();";
    const held = spawn(
      "/usr/bin/flock",
      ["--exclusive", "--nonblock", "--no-fork", lockFile, process.execPath, "-e", script],
      {
        stdio: ["pipe", "pipe", "inherit"],
      }
    );
    const closed = once(held, "close");
    try {
      const ready: unknown = (await Promise.race([once(held.stdout, "data"), closed])).at(0);
      expect(Buffer.isBuffer(ready) && ready.toString()).toBe("held");
      expect(invoke(probe)).toMatchObject({ status: "busy" });
      expect(() =>
        ArtifactStore.openExisting(binding.paths.artifacts.root, { projectId: binding.projectId })
      ).toThrow(/retry after it finishes/u);
      expect(() => invoke("artifact-pin", undefined, [`--artifact-id=${ref.artifact_id}`])).toThrow(
        /STATE_MAINTENANCE_BUSY/u
      );
      expect(() => invoke("artifact-cleanup")).toThrow(/STATE_MAINTENANCE_BUSY/u);
      expect(() => invoke("readiness")).toThrow(/STATE_MAINTENANCE_BUSY/u);
      held.kill("SIGKILL");
      expect(await closed).toEqual([null, "SIGKILL"]);
      expect(invoke(probe)).toMatchObject({ status: "available" });
      using store = ArtifactStore.openExisting(binding.paths.artifacts.root, {
        projectId: binding.projectId,
      });
      expect(store.read(ref).toString()).toBe("exact fixture bytes");
    } finally {
      held.kill("SIGKILL");
      await closed;
    }
  }, 30_000);

  it("sweeps an interrupted write, never crosses into published or legacy files, and retries after death", async () => {
    using testState = fixture();
    const { binding, invoke, persist, env } = testState;
    const retained = persist();
    const digest = createHash("sha256").update("interrupted bytes").digest("hex");
    const shard = path.join(binding.paths.artifacts.objects, "sha256", digest.slice(0, 2));
    const staging = path.join(shard, stagingName);
    const legacy = path.join(shard, `.${digest}.1.${randomUUID()}.tmp`);
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        pauseBeforePublish,
        entry,
        binding.canonicalProjectRoot,
        staging,
      ],
      { env, stdio: ["ignore", "pipe", "inherit"] }
    );
    const childClosed = once(child, "close");
    let leftover: string;
    try {
      const ready: unknown = (await Promise.race([once(child.stdout, "data"), childClosed])).at(0);
      expect(Buffer.isBuffer(ready) && ready.toString()).toBe("staged");
      const [name, ...otherEntries] = readdirSync(staging);
      if (name === undefined || otherEntries.length !== 0)
        throw new Error("expected one staged write");
      leftover = path.join(staging, name);
      expect(readFileSync(leftover, "utf8")).toBe("interrupted bytes");
      writeFileSync(legacy, "old scratch", { mode: 0o600 });
      expect(invoke(sweep)).toMatchObject({ status: "busy", removed_temporary_files: 0 });
      expect(existsSync(leftover)).toBe(true);
    } finally {
      child.kill("SIGKILL");
      await childClosed;
    }
    expect(await childClosed).toEqual([null, "SIGKILL"]);
    const sameDigest = persist("interrupted bytes", "published-fixture");
    expect(sameDigest.content_digest).toBe(digest);
    expect(invoke("artifact-cleanup")).toMatchObject({ mode: "report_only", manifest_refs: 2 });
    expect(existsSync(leftover)).toBe(true);

    const cleanup = spawn(
      process.execPath,
      ["--input-type=module", "-e", pauseAfterUnlink, cli, binding.canonicalProjectRoot, leftover],
      { env, stdio: ["ignore", "pipe", "inherit"] }
    );
    const cleanupClosed = once(cleanup, "close");
    try {
      const ready: unknown = (await Promise.race([once(cleanup.stdout, "data"), cleanupClosed])).at(
        0
      );
      expect(Buffer.isBuffer(ready) && ready.toString()).toBe("unlinked");
      expect(invoke(probe)).toMatchObject({ status: "busy" });
      expect(invoke(sweep)).toMatchObject({ status: "busy", removed_temporary_files: 0 });
      expect(() => invoke("artifact-cleanup")).toThrow(/STATE_MAINTENANCE_BUSY/u);
      expect(() =>
        ArtifactStore.openExisting(binding.paths.artifacts.root, {
          projectId: binding.projectId,
        })
      ).toThrow(/retry after it finishes/u);
    } finally {
      cleanup.kill("SIGKILL");
      await cleanupClosed;
    }
    expect(await cleanupClosed).toEqual([null, "SIGKILL"]);
    expect(invoke(sweep)).toMatchObject({ status: "complete", removed_temporary_files: 0 });
    // An unsynced deletion can also be replayed as a surviving entry after a power
    // loss; model that branch separately from the process-death observation above.
    writeFileSync(leftover, "interrupted bytes", { mode: 0o600 });
    expect(invoke(sweep)).toMatchObject({ status: "complete", removed_temporary_files: 1 });
    expect(readdirSync(staging)).toEqual([]);
    expect(readFileSync(legacy, "utf8")).toBe("old scratch");
    using store = ArtifactStore.openExisting(binding.paths.artifacts.root, {
      projectId: binding.projectId,
    });
    expect(store.readById(retained.artifact_id).toString()).toBe("exact fixture bytes");
    expect(store.readById(sameDigest.artifact_id).toString()).toBe("interrupted bytes");
  }, 30_000);

  it("limits each sweep and refuses to delete a symlink with a matching name", () => {
    using testState = fixture();
    const { binding, invoke } = testState;
    const staging = path.join(binding.paths.artifacts.objects, "sha256", "00", stagingName);
    mkdirSync(staging, { recursive: true, mode: 0o700 });
    for (let i = 0; i < 130; i++) {
      writeFileSync(path.join(staging, `${randomUUID()}.tmp`), "scratch", { mode: 0o600 });
    }
    expect(invoke(sweep)).toMatchObject({ status: "batch_limit", removed_temporary_files: 128 });
    expect(readdirSync(staging)).toHaveLength(2);
    expect(invoke(sweep)).toMatchObject({ status: "complete", removed_temporary_files: 2 });
    const retained = path.join(testState.root, "not-staging");
    writeFileSync(retained, "retained", { mode: 0o600 });
    symlinkSync(retained, path.join(staging, `${randomUUID()}.tmp`));
    expect(() => invoke(sweep)).toThrow(/regular non-symlink single-link file/u);
    expect(readdirSync(staging)).toHaveLength(1);
    expect(readFileSync(retained, "utf8")).toBe("retained");
    expect(invoke(probe)).toMatchObject({ status: "available" });
  });

  it("does not retain the shared lock after store construction fails", () => {
    using testState = fixture();
    const { binding, invoke } = testState;
    expect(() =>
      ArtifactStore.openExisting(binding.paths.artifacts.root, {
        projectId: `prj_${"0".repeat(32)}`,
      })
    ).toThrow(/another Penny project/u);
    expect(invoke(probe)).toMatchObject({ status: "available" });
  });

  it("fails closed on a symlink and never treats the target as a lock", () => {
    using testState = fixture();
    const { binding, invoke, root } = testState;
    const lockFile = path.join(
      binding.state.locks,
      `artifact-maintenance-${binding.projectId}.lock`
    );
    const other = path.join(root, "outside-lock");
    writeFileSync(other, "do not modify", { mode: 0o600 });
    rmSync(lockFile); // Disposable state; no handles are open.
    symlinkSync(other, lockFile);
    expect(() => invoke(probe)).toThrow();
    expect(readFileSync(other, "utf8")).toBe("do not modify");
  });
});
