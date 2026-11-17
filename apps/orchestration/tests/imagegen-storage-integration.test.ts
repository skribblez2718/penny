import { spawn, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
import { afterEach, describe, expect, it } from "vitest";
import { ArtifactStore } from "../dist/artifact-store.js";
import { canonicalJson } from "../dist/canonical-json.js";
import type { OutputArtifactMetadata } from "../dist/contracts.js";
import { SqliteImagegenStorageAdmission } from "../dist/imagegen/storage-admission.js";
import { ImagegenPlaybook } from "../dist/playbooks/imagegen.js";
import {
  closeLifecycleFixture,
  lifecycleFixture,
  reopenLifecycleFixture,
} from "./helpers/imagegen-lifecycle-fixture.js";
function objectBytes(root: string): number {
  return readdirSync(root, { withFileTypes: true }).reduce((sum, entry) => {
    const file = path.join(root, entry.name);
    return sum + (entry.isDirectory() ? objectBytes(file) : statSync(file).size);
  }, 0);
}

const roots: string[] = [];
const resources: Array<{ close(): void }> = [];
const children: ChildProcess[] = [];
afterEach(() => {
  closeLifecycleFixture();
  for (const child of children.splice(0)) if (child.exitCode === null) child.kill();
  for (const resource of resources.splice(0).reverse()) resource.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const project = "prj_00000000000000000000000000000001";
const projectFor = (name: string) =>
  name === "b" ? "prj_00000000000000000000000000000002" : project;
function fixture(ceiling = 50_000) {
  const root = mkdtempSync(path.join(tmpdir(), "penny-storage-integration-"));
  roots.push(root);
  const options = {
    directory: path.join(root, "storage"),
    ceiling_bytes: ceiling,
    warning_threshold_bytes: ceiling,
  };
  const storage = new SqliteImagegenStorageAdmission(options);
  resources.push(storage);
  const partition = (name: string) => {
    const store = ArtifactStore.provision(path.join(root, name), { projectId: projectFor(name) });
    resources.push(store);
    storage.bindArtifactStore(store);
    return store;
  };
  const reserve = (store: ArtifactStore, run: string, bytes: number) =>
    storage.reserve({
      artifact_partition: store.writeAdmissionPartition(),
      run_id: run,
      admission_sha256: "a".repeat(64),
      requested_bytes: bytes,
      requested_seed: 1,
    });
  return { root, options, storage, partition, reserve };
}
function metadata(run: string, operation: string): OutputArtifactMetadata {
  return {
    schema_version: 2,
    run_id: run,
    phase: "testing",
    branch_id: null,
    kind: "agent-output",
    operation_id: operation,
    version: 1,
    producer: "agent:test",
    media_type: "text/plain",
    parent_ref: null,
    upstream_refs: [],
  };
}
function close(resource: { close(): void }) {
  resources.splice(resources.indexOf(resource), 1);
  resource.close();
}
function retained(root: string): number {
  using db = new DatabaseSync(path.join(root, "storage/imagegen-storage.sqlite"), {
    readOnly: true,
  });
  const row = db
    .prepare("SELECT SUM(committed_bytes) AS bytes FROM imagegen_storage_reservations")
    .get();
  if (typeof row?.bytes !== "number") throw new Error("missing storage accounting");
  return row.bytes;
}
function history(root: string): unknown {
  using db = new DatabaseSync(path.join(root, "storage/imagegen-storage.sqlite"), {
    readOnly: true,
  });
  return ["reservations", "commits", "releases"].map((table) =>
    db.prepare(`SELECT * FROM imagegen_storage_${table} ORDER BY 1`).all()
  );
}

// Disposable fresh processes use current source without rebuilding the shared dist tree.
// Marker mode synchronizes the *actual insertVerified lookup* in each process, forcing
// the reviewed SELECT/INSERT race rather than relying on probabilistic scheduling.
const worker = String.raw`
import {registerHooks} from 'node:module';
import {existsSync,writeFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
const [sourceRoot,root,partition,run,mode,ceiling] = process.argv.slice(1);
registerHooks({resolve(specifier,context,next){
  if(specifier.endsWith('.js') && context.parentURL?.startsWith('file:')) {
    const url=new URL(specifier,context.parentURL);
    const candidate=fileURLToPath(url).replace(/\.js$/,'.ts');
    if(existsSync(candidate))return next(pathToFileURL(candidate).href,context);
  }
  return next(specifier,context);
}});
const {ArtifactStore}=await import(pathToFileURL(path.join(sourceRoot,'artifact-store.ts')).href);
const {SqliteImagegenStorageAdmission}=await import(pathToFileURL(path.join(sourceRoot,'imagegen/storage-admission.ts')).href);
const {DatabaseSync}=process.getBuiltinModule('node:sqlite');
const store=ArtifactStore.openExisting(path.join(root,partition),{projectId:partition==='b'?'prj_00000000000000000000000000000002':'prj_00000000000000000000000000000001'});
const storage=new SqliteImagegenStorageAdmission({directory:path.join(root,'storage'),ceiling_bytes:Number(ceiling),warning_threshold_bytes:Number(ceiling),mode:'existing'});
const waitFor=(name)=>{while(!existsSync(path.join(root,name)))Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);};
writeFileSync(path.join(root,'opened-'+run),'opened');
waitFor('start');
const wait=()=>{writeFileSync(path.join(root,'ready-'+run),'ready');waitFor('go');};
if(mode==='marker'){
  const prepare=DatabaseSync.prototype.prepare;
  let waited=false;
  DatabaseSync.prototype.prepare=function(sql){
    const statement=prepare.call(this,sql);
    if(sql==='SELECT artifact_id, ref_json, metadata_json FROM artifacts WHERE artifact_id = ?'){
      const get=statement.get.bind(statement);
      statement.get=(...args)=>{const result=get(...args);if(result===undefined&&!waited){waited=true;wait();}return result;};
    }
    return statement;
  };
}
let outcome;
try {
  storage.bindArtifactStore(store);
  if(mode==='capacity'){
    wait();
    store.persist({metadata:{schema_version:2,run_id:run,phase:'testing',branch_id:null,kind:'agent-output',operation_id:'late',version:1,producer:'agent:test',media_type:'text/plain',parent_ref:null,upstream_refs:[]},content:Buffer.alloc(2500,run==='a'?7:8)});
  }
  outcome='accepted';
}catch(error){outcome=error instanceof Error?error.message:'unexpected error';}
finally{store.close();storage.close();}
process.stdout.write(JSON.stringify({outcome}));
`;
function startWorker(
  root: string,
  partition: string,
  run: string,
  mode: "marker" | "capacity",
  ceiling: number
) {
  const child = spawn(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-transform-types",
      "--input-type=module",
      "--eval",
      worker,
      path.resolve(import.meta.dirname, "../src"),
      root,
      partition,
      run,
      mode,
      String(ceiling),
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
  children.push(child);
  let output = "",
    errors = "";
  child.stdout?.on("data", (data: Buffer) => {
    output += data.toString();
  });
  child.stderr?.on("data", (data: Buffer) => {
    errors += data.toString();
  });
  const done = new Promise<string>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code !== 0) {
        reject(new Error(errors || output));
        return;
      }
      const value: unknown = JSON.parse(output);
      if (
        value === null ||
        typeof value !== "object" ||
        !("outcome" in value) ||
        typeof value.outcome !== "string"
      ) {
        reject(new Error("invalid child outcome"));
        return;
      }
      resolve(value.outcome);
    });
  });
  // Startup failures must be observed immediately, not become a stranded barrier.
  void done.catch(() => undefined);
  return { child, done };
}
async function releaseWorkers(
  root: string,
  runs: readonly string[],
  workers: readonly ReturnType<typeof startWorker>[]
) {
  for (const [stage, release] of [
    ["opened-", "start"],
    ["ready-", "go"],
  ] as const) {
    while (!runs.every((run) => existsSync(path.join(root, stage + run)))) {
      if (workers.some((w) => w.child.exitCode !== null)) {
        const outcomes = await Promise.all(
          workers.filter((w) => w.child.exitCode !== null).map((w) => w.done)
        );
        throw new Error(`worker exited before ${stage} barrier: ${outcomes.join("; ")}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    writeFileSync(path.join(root, release), release);
  }
  return Promise.all(workers.map((w) => w.done));
}

describe("state-root-global imagegen storage integration", () => {
  it("owns multiple physical partitions, deduplicates only within each, and reopens without cross-adoption", () => {
    const f = fixture();
    const a = f.partition("a"),
      b = f.partition("b");
    const ra = f.reserve(a, "a", 20_000);
    f.storage.bindArtifactStore(a);
    const content = Buffer.alloc(12_000, 7);
    a.persist({ metadata: metadata("a", "one"), content });
    a.persist({ metadata: metadata("a", "same"), content });
    const releaseA = f.storage.release(ra.reservation_id);
    a.persist({ metadata: metadata("a", "release"), content: canonicalJson(releaseA) });
    const rb = f.reserve(b, "b", 20_000);
    f.storage.bindArtifactStore(b);
    b.persist({ metadata: metadata("b", "one"), content });
    const second = f.reserve(b, "b-second", 2000);
    f.storage.bindArtifactStore(b);
    const before = retained(f.root);
    b.persist({ metadata: metadata("b-second", "shared"), content });
    expect(retained(f.root)).toBe(before);
    const releaseB = f.storage.release(rb.reservation_id);
    b.persist({ metadata: metadata("b", "release"), content: canonicalJson(releaseB) });
    const releaseSecond = f.storage.release(second.reservation_id);
    b.persist({ metadata: metadata("b-second", "release"), content: canonicalJson(releaseSecond) });
    const physical =
      objectBytes(path.join(f.root, "a/objects")) + objectBytes(path.join(f.root, "b/objects"));
    expect(physical).toBeGreaterThan(24_000);
    expect(retained(f.root)).toBe(physical);
    close(a);
    close(b);
    close(f.storage);
    const storage = new SqliteImagegenStorageAdmission({ ...f.options, mode: "existing" });
    const reopened = ["a", "b"].map((name) =>
      ArtifactStore.openExisting(path.join(f.root, name), { projectId: projectFor(name) })
    );
    resources.push(storage, ...reopened);
    for (const store of reopened) storage.bindArtifactStore(store);
    expect(retained(f.root)).toBe(physical);
    const first = reopened[0];
    if (first === undefined) throw new Error("missing reopened partition");
    expect(() =>
      storage.reserve({
        artifact_partition: first.writeAdmissionPartition(),
        run_id: "too-large",
        admission_sha256: "b".repeat(64),
        requested_bytes: 50_000 - physical + 1,
        requested_seed: 1,
      })
    ).toThrow(/saturated/);
  });

  it("detects loss of the original debit owner at recovery and admission without reconstructing history", () => {
    const f = fixture();
    const a = f.partition("a"),
      b = f.partition("b");
    const ra = f.reserve(a, "a", 20_000);
    f.storage.bindArtifactStore(a);
    const content = Buffer.alloc(12_000, 7);
    a.persist({ metadata: metadata("a", "one"), content });
    f.storage.release(ra.reservation_id);
    f.reserve(a, "shared", 15_000);
    f.storage.bindArtifactStore(a);
    a.persist({ metadata: metadata("shared", "shared"), content });
    using db = new DatabaseSync(path.join(f.root, "storage/imagegen-storage.sqlite"));
    db.exec("PRAGMA foreign_keys=OFF");
    for (const table of ["releases", "commits", "reservations"])
      db.prepare(`DELETE FROM imagegen_storage_${table} WHERE reservation_id = ?`).run(
        ra.reservation_id
      );
    const before = history(f.root);
    close(a);
    close(b);
    close(f.storage);
    const storage = new SqliteImagegenStorageAdmission({ ...f.options, mode: "existing" });
    const reopenedB = ArtifactStore.openExisting(path.join(f.root, "b"), {
      projectId: projectFor("b"),
    });
    resources.push(storage, reopenedB);
    // Global correspondence must fail even before the partition retaining the lost
    // owner's marker is opened. The surviving duplicate receipt proves the dependency.
    storage.bindArtifactStore(reopenedB);
    expect(() =>
      storage.reserve({
        artifact_partition: reopenedB.writeAdmissionPartition(),
        run_id: "new",
        admission_sha256: "c".repeat(64),
        requested_bytes: 34_000,
        requested_seed: 1,
      })
    ).toThrow(/live debit owner/);
    const reopenedA = ArtifactStore.openExisting(path.join(f.root, "a"), { projectId: project });
    resources.push(reopenedA);
    expect(() => storage.bindArtifactStore(reopenedA)).toThrow(/live imagegen storage reservation/);
    expect(history(f.root)).toEqual(before);
    expect(
      reopenedA.readById(
        reopenedA.refFor("a", "testing", null, "agent-output", "one", 1)?.artifact_id ?? ""
      )
    ).toEqual(content);
  });

  it("rejects a missing digest debit even when reservation counters are tampered to agree", () => {
    const f = fixture(),
      a = f.partition("a");
    const r = f.reserve(a, "a", 20_000);
    f.storage.bindArtifactStore(a);
    const ref = a.persist({ metadata: metadata("a", "one"), content: "retained bytes" });
    using db = new DatabaseSync(path.join(f.root, "storage/imagegen-storage.sqlite"));
    db.prepare("DELETE FROM imagegen_storage_commits WHERE reservation_id=? AND commit_key=?").run(
      r.reservation_id,
      "retained-" + ref.content_digest
    );
    db.prepare(
      "UPDATE imagegen_storage_reservations SET committed_bytes=committed_bytes-? WHERE reservation_id=?"
    ).run(ref.byte_length, r.reservation_id);
    expect(() => f.storage.bindArtifactStore(a)).toThrow(/no live debit owner/);
    expect(() => f.reserve(a, "new", 1000)).toThrow(/no live debit owner/);
  });

  it("constructs for historical reads without legacy adoption, blocks legacy writes and global admission", () => {
    const f = fixture(),
      a = f.partition("a");
    const r = f.storage.reserve({
      run_id: "legacy",
      admission_sha256: "a".repeat(64),
      requested_bytes: 10_000,
      requested_seed: 1,
    });
    f.storage.commit({
      reservation_id: r.reservation_id,
      commit_key: "legacy-output",
      byte_length: 500,
    });
    const ref = a.persist({ metadata: metadata("legacy", "old"), content: "retained history" });
    const before = history(f.root);
    const manifest = readFileSync(path.join(f.root, "a/manifest.db"));
    expect(
      () =>
        new ImagegenPlaybook(a, a, {
          storage: f.storage,
          profiles: {
            resolve() {
              throw new Error("not used");
            },
          },
          exports: {
            resolve() {
              throw new Error("not used");
            },
            export() {
              throw new Error("not used");
            },
          },
          activation: {
            mode: "disabled",
            status() {
              throw new Error("not used");
            },
            finalizeRun() {
              throw new Error("not used");
            },
            admit() {
              throw new Error("not used");
            },
          },
        })
    ).not.toThrow();
    expect(a.readById(ref.artifact_id).toString()).toBe("retained history");
    expect(() =>
      a.persist({ metadata: metadata("legacy", "new"), content: "must not write" })
    ).toThrow(/before-write admission/);
    expect(() => f.reserve(a, "new", 1000)).toThrow(/reconciliation/);
    expect(history(f.root)).toEqual(before);
    expect(readFileSync(path.join(f.root, "a/manifest.db"))).toEqual(manifest);
  });

  it.each(["artifact-accounting-v1", "artifact-partition-%"])(
    "refuses missing guard accounting correspondence: %s",
    (key) => {
      const f = fixture(),
        a = f.partition("a");
      const r = f.reserve(a, "a", 20_000);
      f.storage.bindArtifactStore(a);
      const beforeBytes = objectBytes(path.join(f.root, "a/objects"));
      using db = new DatabaseSync(path.join(f.root, "storage/imagegen-storage.sqlite"));
      db.prepare(
        "DELETE FROM imagegen_storage_commits WHERE reservation_id=? AND commit_key LIKE ?"
      ).run(r.reservation_id, key);
      const before = history(f.root);
      expect(() => f.storage.bindArtifactStore(a)).toThrow(/accounting correspondence/);
      expect(() => f.reserve(a, "new", 1000)).toThrow(/reconciliation/);
      expect(history(f.root)).toEqual(before);
      expect(objectBytes(path.join(f.root, "a/objects"))).toBe(beforeBytes);
    }
  );

  it("does not adopt zero-counter legacy reservations as known empty footprint", () => {
    const f = fixture(),
      a = f.partition("a");
    f.storage.reserve({
      run_id: "legacy-zero",
      admission_sha256: "b".repeat(64),
      requested_bytes: 10_000,
      requested_seed: 1,
    });
    const before = history(f.root);
    f.storage.bindArtifactStore(a);
    expect(() => f.reserve(a, "new", 1000)).toThrow(/reconciliation/);
    expect(() =>
      f.storage.reserve({
        run_id: "legacy-new",
        admission_sha256: "c".repeat(64),
        requested_bytes: 1000,
        requested_seed: 1,
      })
    ).toThrow(/reconciliation/);
    expect(history(f.root)).toEqual(before);
  });

  it("blocks unknown legacy intake artifacts even without a surviving reservation", () => {
    const f = fixture(),
      a = f.partition("a");
    const ref = a.persist({
      metadata: { ...metadata("old", "intake"), kind: "imagegen-request" },
      content: "historical intake",
    });
    const before = history(f.root);
    f.storage.bindArtifactStore(a);
    expect(a.readById(ref.artifact_id).toString()).toBe("historical intake");
    expect(() => a.persist({ metadata: metadata("old", "new"), content: "new" })).toThrow(
      /before-write admission/
    );
    expect(() => f.reserve(a, "new", 1000)).toThrow(/reconciliation/);
    expect(history(f.root)).toEqual(before);
  });

  it("keeps real-engine terminal status/recovery readable across reopen with unreconciled legacy footprint", async () => {
    const active = lifecycleFixture({ count: 1 });
    const terminal = await active.runner.runUntilBoundary(active.start());
    expect(terminal.action).toBe("complete");
    const r = active.providers.storage.reserve({
      run_id: "legacy",
      admission_sha256: "b".repeat(64),
      requested_bytes: 10_000,
      requested_seed: 1,
    });
    active.providers.storage.commit({
      reservation_id: r.reservation_id,
      commit_key: "legacy-output",
      byte_length: 500,
    });
    const ref = active.artifacts.persist({
      metadata: metadata("legacy", "old"),
      content: "retained history",
    });
    const before = history(active.root);
    const physical = objectBytes(path.join(active.root, "artifacts/objects"));
    const recovered = reopenLifecycleFixture(active);
    for (const action of ["status", "recover"] as const)
      expect(
        recovered.engine.handle({ schema_version: 2, action, identity: active.identity })
      ).toEqual(terminal);
    expect(recovered.artifacts.readById(ref.artifact_id).toString()).toBe("retained history");
    expect(() =>
      recovered.providers.storage.reserve({
        artifact_partition: recovered.artifacts.writeAdmissionPartition(),
        run_id: "new",
        admission_sha256: "c".repeat(64),
        requested_bytes: 1000,
        requested_seed: 1,
      })
    ).toThrow(/reconciliation/);
    expect(history(active.root)).toEqual(before);
    expect(objectBytes(path.join(active.root, "artifacts/objects"))).toBe(physical);
  });

  it("protects marker deletion in ordinary APIs and detects privileged marker loss on explicit rebind", () => {
    const f = fixture(),
      a = f.partition("a");
    f.reserve(a, "a", 10_000);
    f.storage.bindArtifactStore(a);
    const ref = a.persist({ metadata: metadata("a", "before"), content: "before" });
    using db = new DatabaseSync(path.join(f.root, "a/manifest.db"));
    expect(() =>
      db.prepare("DELETE FROM artifacts WHERE kind='artifact-write-admission'").run()
    ).toThrow(/immutable/);
    // This is deliberate privileged corruption, not a crash or ordinary API deletion.
    db.exec("DROP TRIGGER artifacts_no_delete");
    db.prepare("DELETE FROM artifacts WHERE kind='artifact-write-admission'").run();
    db.exec(
      "CREATE TRIGGER artifacts_no_delete BEFORE DELETE ON artifacts BEGIN SELECT RAISE(ABORT,'artifact rows are immutable'); END"
    );
    close(a);
    const reopened = ArtifactStore.openExisting(path.join(f.root, "a"), { projectId: project });
    resources.push(reopened);
    expect(reopened.readById(ref.artifact_id).toString()).toBe("before");
    expect(() => f.storage.bindArtifactStore(reopened)).toThrow(/reconciliation/);
    // No claim that a generic store can infer a removed obligation before rebind.
  });

  it("adopts concurrent identical first markers after the actual uniqueness race", async () => {
    const f = fixture(),
      a = f.partition("a");
    f.reserve(a, "a", 10_000);
    close(a);
    close(f.storage);
    const workers = ["one", "two"].map((id) => startWorker(f.root, "a", id, "marker", 50_000));
    const outcomes = await releaseWorkers(f.root, ["one", "two"], workers);
    expect(outcomes).toEqual(["accepted", "accepted"]);
    const physical = objectBytes(path.join(f.root, "a/objects"));
    expect(retained(f.root)).toBe(physical);
    using db = new DatabaseSync(path.join(f.root, "a/manifest.db"), { readOnly: true });
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM artifacts WHERE kind='artifact-write-admission'").get()
        ?.n
    ).toBe(1);
  });

  it("serializes actual-byte post-release contention across project partitions", async () => {
    const f = fixture(10_000),
      a = f.partition("a"),
      b = f.partition("b");
    for (const [store, run] of [
      [a, "a"],
      [b, "b"],
    ] as const) {
      const r = f.reserve(store, run, 4500);
      f.storage.bindArtifactStore(store);
      f.storage.release(r.reservation_id);
    }
    f.reserve(a, "c", 6000);
    f.storage.bindArtifactStore(a);
    close(a);
    close(b);
    close(f.storage);
    const workers = ["a", "b"].map((run) => startWorker(f.root, run, run, "capacity", 10_000));
    const outcomes = await releaseWorkers(f.root, ["a", "b"], workers);
    expect(outcomes.filter((value) => value === "accepted")).toHaveLength(1);
    expect(outcomes.filter((value) => /partition ceiling/u.test(value))).toHaveLength(1);
    expect(
      objectBytes(path.join(f.root, "a/objects")) + objectBytes(path.join(f.root, "b/objects"))
    ).toBeLessThanOrEqual(10_000);
    using db = new DatabaseSync(path.join(f.root, "storage/imagegen-storage.sqlite"), {
      readOnly: true,
    });
    const row = db
      .prepare(
        "SELECT SUM(CASE WHEN state='active' THEN reserved_bytes ELSE committed_bytes END) AS used FROM imagegen_storage_reservations"
      )
      .get();
    expect(row?.used).toBeLessThanOrEqual(10_000);
  });
});
