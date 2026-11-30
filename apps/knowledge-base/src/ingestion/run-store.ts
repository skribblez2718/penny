import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fchmodSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { ProcessorCheckpoint, ProcessorStore } from "./processor-contract.js";

/** UTF-8 bytes of the entire snapshot, including any versioned candidate body. */
export const PROCESSOR_CHECKPOINT_MAX_BYTES = 16 * 1024 * 1024;
const DIRECTORY_MODE = 0o700;
const FILE_MODE = 0o600;
const APPLICATION_ID = 0x50435253; // PCRS (Penny candidate run store)
const FORMAT_VERSION = 1;

export interface ProcessorRunStore extends ProcessorStore {
  close(): void;
}

function isSqlite(value: unknown): value is typeof import("node:sqlite") {
  return (
    value !== null &&
    typeof value === "object" &&
    "DatabaseSync" in value &&
    typeof value.DatabaseSync === "function"
  );
}

function sqliteConstructor(): typeof DatabaseSync {
  // Resolve through Node rather than Vite's built-in module list. A Bun process
  // must not silently open a second driver or create another storage format.
  const sqlite: unknown = process.getBuiltinModule("node:sqlite");
  if (!process.versions.sqlite || !isSqlite(sqlite)) {
    throw new Error("Candidate run storage requires Node.js with node:sqlite");
  }
  return sqlite.DatabaseSync;
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function syncDirectory(path: string): void {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function privateEntry(path: string, uid: bigint, directory: boolean) {
  const stat = lstatSync(path, { bigint: true });
  if (
    stat.uid !== uid ||
    (stat.mode & 0o7777n) !== BigInt(directory ? DIRECTORY_MODE : FILE_MODE) ||
    (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1n)
  ) {
    throw new Error("Unsafe candidate run storage entry");
  }
  return stat;
}

function openDatabase(stateRoot: string, Sqlite: typeof DatabaseSync) {
  if (typeof process.geteuid !== "function" || !constants.O_NOFOLLOW || !constants.O_DIRECTORY) {
    throw new Error("Candidate run storage requires POSIX owner-only filesystem support");
  }
  const uid = BigInt(process.geteuid());
  const directory = join(stateRoot, "ingestion-runs");
  const path = join(directory, "checkpoints.sqlite");
  const sameEntry = (a: { dev: bigint; ino: bigint }, b: { dev: bigint; ino: bigint }) =>
    a.dev === b.dev && a.ino === b.ino;
  const checkRoot = () => {
    if (!isAbsolute(stateRoot) || realpathSync(stateRoot) !== stateRoot)
      throw new Error("Candidate run storage requires a canonical owner state directory");
    return privateEntry(stateRoot, uid, true);
  };
  const root = checkRoot();
  let provision = false;
  try {
    mkdirSync(directory, { mode: DIRECTORY_MODE });
    provision = true;
  } catch (error) {
    if (!hasCode(error, "EEXIST")) throw error;
  }
  const dir = privateEntry(directory, uid, true);
  if (provision) {
    // Only the creator of the dedicated directory can provision. A missing or
    // truncated database in an existing directory is not a new store.
    const fd = openSync(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      FILE_MODE
    );
    try {
      fchmodSync(fd, FILE_MODE);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    // Make both directory entries durable before another process can observe
    // and use the initialized schema (even if the provisioner then dies).
    syncDirectory(directory);
    syncDirectory(stateRoot);
  }
  const file = privateEntry(path, uid, false);
  const assertCustody = () => {
    if (
      !sameEntry(checkRoot(), root) ||
      !sameEntry(privateEntry(directory, uid, true), dir) ||
      !sameEntry(privateEntry(path, uid, false), file)
    ) {
      throw new Error("Candidate run storage identity changed");
    }
    for (const suffix of ["-journal", "-wal", "-shm"]) {
      try {
        privateEntry(path + suffix, uid, false);
      } catch (error) {
        if (hasCode(error, "ENOENT")) continue;
        throw error;
      }
      if (suffix !== "-journal") throw new Error("Unexpected candidate run storage sidecar");
    }
  };
  assertCustody();
  const db = new Sqlite(path, { allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA synchronous=EXTRA");
    if (
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete" ||
      db.prepare("PRAGMA synchronous").get()?.synchronous !== 3
    ) {
      throw new Error("Candidate run storage durability settings unavailable");
    }
    if (provision) {
      db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE checkpoints (
          run_key TEXT PRIMARY KEY NOT NULL,
          revision INTEGER NOT NULL CHECK (revision >= 1),
          payload BLOB NOT NULL CHECK (length(payload) BETWEEN 1 AND ${PROCESSOR_CHECKPOINT_MAX_BYTES}),
          digest BLOB NOT NULL CHECK (length(digest) = 32)
        ) STRICT;
        PRAGMA application_id=${APPLICATION_ID};
        PRAGMA user_version=${FORMAT_VERSION};
        COMMIT;`);
    }
    if (
      db.prepare("PRAGMA application_id").get()?.application_id !== APPLICATION_ID ||
      db.prepare("PRAGMA user_version").get()?.user_version !== FORMAT_VERSION
    ) {
      throw new Error("Unknown candidate run storage format");
    }
    assertCustody();
    return { db, assertCustody };
  } catch (error) {
    db.close();
    throw error;
  }
}

type Revision = { revision: number; digest: Buffer };
type Writer =
  | { kind: "unloaded" | "invalid" | "closed" }
  | { kind: "active"; snapshot: (Revision & { runPin: string }) | undefined };

function computeDigest(runKey: string, revision: number, payload: Uint8Array): Buffer {
  return createHash("sha256")
    .update(JSON.stringify(["candidate-run-store", FORMAT_VERSION, runKey, revision]))
    .update(payload)
    .digest();
}

function checkpointPin(value: unknown): string {
  // Payload evolution (work, candidate bodies, and other versioned fields)
  // belongs to the processor. Storage only checks the common binding header.
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !("runPin" in value) ||
    typeof value.runPin !== "string" ||
    value.runPin.length === 0 ||
    !("work" in value) ||
    !value.work ||
    typeof value.work !== "object" ||
    Array.isArray(value.work)
  ) {
    throw new Error("Invalid candidate run checkpoint header");
  }
  return value.runPin;
}

function encodeCheckpoint(checkpoint: ProcessorCheckpoint): Buffer {
  // Reject obviously oversized trusted inputs during encoding, then check the
  // exact size (including JSON escaping and multibyte characters) before binding.
  let remaining = PROCESSOR_CHECKPOINT_MAX_BYTES;
  const text = JSON.stringify(checkpoint, function (this: unknown, key, value: unknown): unknown {
    if (!Array.isArray(this)) remaining -= key.length;
    remaining -= typeof value === "string" ? value.length + 2 : 1;
    if (remaining < 0) throw new Error("Candidate run checkpoint exceeds byte limit");
    return value;
  });
  if (text === undefined || Buffer.byteLength(text) > PROCESSOR_CHECKPOINT_MAX_BYTES)
    throw new Error("Candidate run checkpoint exceeds byte limit");
  return Buffer.from(text);
}

/**
 * Owner composition only. `stateRoot` is an existing canonical 0700 directory
 * under trusted local filesystem ancestry, not a workspace or request selector.
 * Give each processor instance a fresh handle for its exact run ID. Load once,
 * then save synchronously. A checkpoint or I/O failure retires the handle; close
 * it and reopen rather than rebasing or retrying its writes. Close when done.
 * CAS fences checkpoint writes, not external operations or processor authority.
 */
export function openProcessorRunStore(stateRoot: string, runId: string): ProcessorRunStore {
  if (typeof runId !== "string" || runId.length < 1 || runId.length > 512)
    throw new Error("Invalid candidate run identity");
  const Sqlite = sqliteConstructor();
  // JSON quoting preserves exact string identity even for NULs and surrogates.
  const runKey = JSON.stringify(runId);
  const { db, assertCustody } = (() => {
    try {
      return openDatabase(stateRoot, Sqlite);
    } catch {
      throw new Error("Candidate run storage could not be opened safely");
    }
  })();
  let writer: Writer = { kind: "unloaded" };

  function readSnapshot() {
    // Bound BLOBs in SQLite, before they can be copied into JavaScript or parsed.
    const row = db
      .prepare(
        `SELECT revision,
        CASE WHEN typeof(payload) = 'blob' AND length(payload) BETWEEN 1 AND ? THEN payload END AS payload,
        CASE WHEN typeof(digest) = 'blob' AND length(digest) = 32 THEN digest END AS digest
      FROM checkpoints WHERE run_key = ?`
      )
      .get(PROCESSOR_CHECKPOINT_MAX_BYTES, runKey);
    if (row === undefined) return undefined;
    const { revision, payload, digest } = row;
    if (
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      !(payload instanceof Uint8Array) ||
      !(digest instanceof Uint8Array)
    ) {
      throw new Error("Invalid candidate run storage record");
    }
    const verified = computeDigest(runKey, revision, payload);
    if (!verified.equals(digest)) throw new Error("Candidate run checkpoint integrity failure");
    return { revision, digest: verified, payload };
  }

  return {
    load(id) {
      if (id !== runId || writer.kind !== "unloaded")
        throw new Error("Candidate run store load requires a fresh handle for this run");
      writer = { kind: "invalid" };
      try {
        assertCustody();
        const current = readSnapshot();
        if (!current) {
          writer = { kind: "active", snapshot: undefined };
          return undefined;
        }
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
          current.payload
        );
        const value: unknown = JSON.parse(text);
        const runPin = checkpointPin(value);
        writer = {
          kind: "active",
          snapshot: { revision: current.revision, digest: current.digest, runPin },
        };
        return value;
      } catch {
        throw new Error("Candidate run checkpoint could not be loaded safely");
      }
    },
    save(id, checkpoint) {
      if (id !== runId || writer.kind !== "active")
        throw new Error("Candidate run store save requires an active handle for this run");
      const expected = writer.snapshot;
      writer = { kind: "invalid" };
      const runPin = checkpointPin(checkpoint);
      if (expected && runPin !== expected.runPin)
        throw new Error("Candidate run checkpoint binding changed");
      const payload = encodeCheckpoint(checkpoint);
      const revision = (expected?.revision ?? 0) + 1;
      if (!Number.isSafeInteger(revision)) throw new Error("Candidate run revision exhausted");
      const digest = computeDigest(runKey, revision, payload);
      try {
        assertCustody();
        db.exec("BEGIN IMMEDIATE");
        try {
          const actual = readSnapshot();
          // Compare and write while holding the SQLite write reservation, including
          // the first insert. Recheck the old payload so corruption isn't erased.
          if (
            expected
              ? !actual ||
                actual.revision !== expected.revision ||
                !actual.digest.equals(expected.digest)
              : actual !== undefined
          ) {
            throw new Error("Candidate run checkpoint writer is stale");
          }
          const changes = expected
            ? db
                .prepare(
                  "UPDATE checkpoints SET revision = ?, payload = ?, digest = ? WHERE run_key = ?"
                )
                .run(revision, payload, digest, runKey).changes
            : db
                .prepare(
                  "INSERT INTO checkpoints (run_key, revision, payload, digest) VALUES (?, ?, ?, ?)"
                )
                .run(runKey, revision, payload, digest).changes;
          if (changes !== 1) throw new Error("Candidate run checkpoint write refused");
          db.exec("COMMIT");
        } catch (error) {
          if (db.isTransaction) db.exec("ROLLBACK");
          throw error;
        }
      } catch {
        throw new Error("Candidate run checkpoint save refused (stale, corrupt, or unavailable)");
      }
      writer = { kind: "active", snapshot: { revision, digest, runPin } };
    },
    close() {
      if (writer.kind === "closed") return;
      db.close();
      writer = { kind: "closed" };
    },
  };
}
