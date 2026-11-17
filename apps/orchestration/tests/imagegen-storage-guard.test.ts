import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
import { afterEach, describe, expect, it } from "vitest";
import { ArtifactStore } from "../dist/artifact-store.js";
import { FileHostOperationResultCache } from "../dist/host-operations/result-cache.js";
import { canonicalJson, sha256 } from "../dist/canonical-json.js";
import type { OutputArtifactMetadata } from "../dist/contracts.js";
import { SqliteImagegenStorageAdmission } from "../dist/imagegen/storage-admission.js";

const roots: string[] = [];
const resources: Array<{ close(): void }> = [];
afterEach(() => {
  for (const resource of resources.splice(0).reverse()) resource.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

export function objectBytes(root: string): number {
  return readdirSync(root, { withFileTypes: true }).reduce((sum, entry) => {
    const file = path.join(root, entry.name);
    return sum + (entry.isDirectory() ? objectBytes(file) : statSync(file).size);
  }, 0);
}

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "penny-image-storage-guard-"));
  roots.push(root);
  const options = {
    directory: path.join(root, "storage"),
    ceiling_bytes: 100_000,
    warning_threshold_bytes: 90_000,
  };
  const storage = new SqliteImagegenStorageAdmission(options);
  const store = ArtifactStore.provision(path.join(root, "artifacts"), {
    projectId: "prj_00000000000000000000000000000001",
  });
  resources.push(store, storage);
  storage.bindArtifactStore(store);
  const reservation = storage.reserve({
    artifact_partition: store.writeAdmissionPartition(),
    run_id: "run-guard",
    admission_sha256: "a".repeat(64),
    requested_bytes: 20_000,
    requested_seed: 42,
  });
  storage.bindArtifactStore(store);
  const metadata = (id: string, run = "run-guard"): OutputArtifactMetadata => ({
    schema_version: 2,
    run_id: run,
    phase: "testing",
    branch_id: null,
    kind: "agent-output",
    operation_id: id,
    version: 1,
    producer: "agent:test",
    media_type: "text/plain",
    parent_ref: null,
    upstream_refs: [],
  });
  return { root, options, storage, store, reservation, metadata };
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

describe("imagegen before-write immutable object accounting", () => {
  it("charges exact unique bytes, legacy intent receipts zero times, and release evidence itself", () => {
    const f = fixture();
    const input = { metadata: f.metadata("worker"), content: "worker output" };
    expect(() =>
      f.storage.commit({
        reservation_id: f.reservation.reservation_id,
        commit_key: "retained-" + sha256(input.content),
        byte_length: Buffer.byteLength(input.content),
      })
    ).toThrow(/internal accounting namespace/);
    const first = f.store.persist(input);
    f.store.persist(input);
    f.store.persist({ metadata: f.metadata("same-bytes"), content: input.content });
    f.storage.commit({
      reservation_id: f.reservation.reservation_id,
      commit_key: "old-feature-estimate",
      byte_length: 9999,
    });
    expect(retained(f.root)).toBe(objectBytes(path.join(f.root, "artifacts/objects")));
    const release = f.storage.release(f.reservation.reservation_id);
    const content = canonicalJson(release);
    expect(retained(f.root)).toBe(
      objectBytes(path.join(f.root, "artifacts/objects")) + Buffer.byteLength(content)
    );
    f.store.persist({ metadata: f.metadata("release"), content });
    expect(release.committed_bytes_retained).toBe(
      objectBytes(path.join(f.root, "artifacts/objects"))
    );
    expect(retained(f.root)).toBe(release.committed_bytes_retained);
    expect(f.storage.release(f.reservation.reservation_id)).toEqual(release);
    expect(f.store.readById(first.artifact_id).toString()).toBe(input.content);
  });

  it("blocks bytes before object creation, reserves release proof, and rejects run-budget exhaustion", () => {
    const f = fixture();
    const before = objectBytes(path.join(f.root, "artifacts/objects"));
    expect(() =>
      f.store.persist({ metadata: f.metadata("oversize"), content: Buffer.alloc(20_000) })
    ).toThrow(/reserved bytes/);
    expect(objectBytes(path.join(f.root, "artifacts/objects"))).toBe(before);
    expect(retained(f.root)).toBe(before);
    f.store.persist({ metadata: f.metadata("repair"), content: Buffer.alloc(18_000, 1) });
    expect(() =>
      f.store.persist({ metadata: f.metadata("another-repair"), content: Buffer.alloc(2000, 2) })
    ).toThrow(/reserved bytes/);
    expect(objectBytes(path.join(f.root, "artifacts/objects"))).toBe(retained(f.root));
    expect(
      f.storage.release(f.reservation.reservation_id).committed_bytes_retained
    ).toBeGreaterThan(before + 18_000);
  });

  it("reopens fail-closed without a binding, restores exact guard, and never charges retry twice", () => {
    const f = fixture();
    const input = { metadata: f.metadata("restart"), content: "retained across restart" };
    f.store.persist(input);
    const before = retained(f.root);
    resources.splice(resources.indexOf(f.store), 1);
    f.store.close();
    resources.splice(resources.indexOf(f.storage), 1);
    f.storage.close();
    const store = ArtifactStore.openExisting(path.join(f.root, "artifacts"), {
      projectId: "prj_00000000000000000000000000000001",
    });
    const storage = new SqliteImagegenStorageAdmission({ ...f.options, mode: "existing" });
    resources.push(store, storage);
    expect(() => store.persist(input)).toThrow(/before-write admission/);
    storage.bindArtifactStore(store);
    store.persist(input);
    expect(retained(f.root)).toBe(before);
    const release = storage.release(f.reservation.reservation_id);
    storage.bindArtifactStore(store);
    store.persist({
      metadata: f.metadata("release-after-reopen"),
      content: canonicalJson(release),
    });
    expect(retained(f.root)).toBe(objectBytes(path.join(f.root, "artifacts/objects")));
  });

  it("deduplicates shared payloads across runs and rechecks partition capacity after release", () => {
    const f = fixture();
    f.store.persist({ metadata: f.metadata("shared"), content: Buffer.alloc(15_000, 7) });
    const release = f.storage.release(f.reservation.reservation_id);
    f.store.persist({ metadata: f.metadata("release"), content: canonicalJson(release) });
    const before = retained(f.root);
    f.storage.reserve({
      artifact_partition: f.store.writeAdmissionPartition(),
      run_id: "run-second",
      admission_sha256: "b".repeat(64),
      requested_bytes: 84_000,
      requested_seed: 1,
    });
    f.storage.bindArtifactStore(f.store);
    const markerBytes = retained(f.root) - before;
    f.store.persist({
      metadata: f.metadata("shared", "run-second"),
      content: Buffer.alloc(15_000, 7),
    });
    expect(retained(f.root)).toBe(before + markerBytes);
    const physical = objectBytes(path.join(f.root, "artifacts/objects"));
    expect(() =>
      f.store.persist({ metadata: f.metadata("late"), content: Buffer.alloc(2000, 8) })
    ).toThrow(/partition ceiling/);
    expect(objectBytes(path.join(f.root, "artifacts/objects"))).toBe(physical);
    expect(() =>
      f.storage.reserve({
        artifact_partition: f.store.writeAdmissionPartition(),
        run_id: "run-third",
        admission_sha256: "c".repeat(64),
        requested_bytes: 1000,
        requested_seed: 1,
      })
    ).toThrow(/saturated/);
  });

  it("keeps a durable debit after a failed filesystem write and adopts the exact retry", () => {
    const f = fixture();
    const content = "persist after a charged filesystem interruption";
    const shard = path.join(f.root, "artifacts/objects/sha256", sha256(content).slice(0, 2));
    writeFileSync(shard, "block directory creation", { mode: 0o600 });
    expect(() => f.store.persist({ metadata: f.metadata("interrupted"), content })).toThrow();
    rmSync(shard);
    const charged = retained(f.root);
    expect(charged).toBe(
      objectBytes(path.join(f.root, "artifacts/objects")) + Buffer.byteLength(content)
    );
    f.store.persist({ metadata: f.metadata("interrupted"), content });
    expect(retained(f.root)).toBe(charged);
    expect(objectBytes(path.join(f.root, "artifacts/objects"))).toBe(charged);
  });

  it("retains the explicit reference-cache precharge with a proven envelope bound", async () => {
    const f = fixture();
    const payload = Buffer.alloc(4097, 2),
      bound = 2 * payload.byteLength + 1024;
    const cache = await FileHostOperationResultCache.provision(path.join(f.root, "cache"));
    const input = {
      reservation_id: f.reservation.reservation_id,
      commit_key: "revision-cache-0-0",
      byte_length: bound,
    };
    const receipt = f.storage.commit(input);
    await cache.write(sha256(payload), payload);
    expect(
      statSync(path.join(f.root, "cache", sha256(payload) + ".json")).size
    ).toBeLessThanOrEqual(bound);
    expect(receipt.committed_delta_bytes).toBe(bound);
    expect(f.storage.commit(input)).toEqual(receipt);
    expect(retained(f.root)).toBe(objectBytes(path.join(f.root, "artifacts/objects")) + bound);
  });

  it("refuses partition drift and missing accounting records rather than reconstructing credit", () => {
    const f = fixture();
    const other = ArtifactStore.provision(path.join(f.root, "other"));
    resources.push(other);
    f.storage.bindArtifactStore(other);
    expect(() =>
      f.storage.reserve({
        artifact_partition: other.writeAdmissionPartition(),
        run_id: "run-guard",
        admission_sha256: "a".repeat(64),
        requested_bytes: 20_000,
        requested_seed: 42,
      })
    ).toThrow(/conflicts/);
    expect(objectBytes(path.join(f.root, "other/objects"))).toBe(0);
    using db = new DatabaseSync(path.join(f.root, "storage/imagegen-storage.sqlite"));
    db.prepare("DELETE FROM imagegen_storage_commits WHERE commit_key LIKE 'retained-%'").run();
    expect(() => f.storage.bindArtifactStore(f.store)).toThrow(/accounting drift/);
  });
});
