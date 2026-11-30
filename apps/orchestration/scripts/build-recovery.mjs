import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileDigests, treeFiles } from "./build-inputs.mjs";

export const STAGE_PREFIX = ".build-stage-";
const LEASE_NAME = ".build-lease";
const JOURNAL_NAME = "publishing";
const RECEIPT_NAME = "receipt.json";
const OWNER_MODE = 0o600;
const DIRECTORY_MODE = 0o700;
const FLOCK = "/usr/bin/flock";
const FLOCK_BUSY = 75;
const MAX_RECEIPT_BYTES = 4_096;

function inspect(file) {
  try {
    return lstatSync(file, { bigint: true });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

function sameInode(left, right) {
  return left !== null && right !== null && left.dev === right.dev && left.ino === right.ino;
}

function directory(file, stat = inspect(file)) {
  if (stat === null) return null;
  if (
    !stat.isDirectory() ||
    stat.uid !== BigInt(process.geteuid()) ||
    (stat.mode & 0o002n) !== 0n
  ) {
    throw new Error(
      `Build directory must be a real directory with owner-controlled custody: ${file}`
    );
  }
  return stat;
}

function ownerFile(stat) {
  return (
    stat !== null &&
    stat.isFile() &&
    stat.nlink === 1n &&
    stat.uid === BigInt(process.geteuid()) &&
    (stat.mode & 0o7777n) === BigInt(OWNER_MODE)
  );
}

function syncDirectory(file) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function syncTree(root) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) syncTree(file);
    else {
      const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        if (!fstatSync(fd).isFile()) throw new Error("Build output changed before sync");
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    }
  }
  syncDirectory(root);
}

function readReceipt(file) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd, { bigint: true });
    if (
      !ownerFile(stat) ||
      !sameInode(stat, inspect(file)) ||
      stat.size > BigInt(MAX_RECEIPT_BYTES)
    ) {
      throw new Error("Build recovery receipt has invalid custody or size");
    }
    try {
      return JSON.parse(readFileSync(fd, "utf8"));
    } catch {
      throw new Error("Build recovery receipt cannot be decoded");
    }
  } finally {
    closeSync(fd);
  }
}

/** One stable inode per checkout. Inherit the open file description in build children. */
export function acquireBuildLease(packageRoot) {
  if (process.platform !== "linux") {
    throw new Error("Orchestration builds require Linux and util-linux flock");
  }
  directory(packageRoot);
  const file = path.join(packageRoot, LEASE_NAME);
  const fd = openSync(
    file,
    constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    OWNER_MODE
  );
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!ownerFile(opened) || opened.size !== 0n) {
      throw new Error("Orchestration build lease file has invalid custody");
    }
    const lock = spawnSync(FLOCK, ["--exclusive", "--nonblock", "--conflict-exit-code=75", "3"], {
      stdio: ["ignore", "ignore", "ignore", fd],
      env: {},
      timeout: 5_000,
    });
    if (lock.error || lock.signal || (lock.status !== 0 && lock.status !== FLOCK_BUSY)) {
      throw new Error("Orchestration builds require working util-linux flock at /usr/bin/flock");
    }
    if (!sameInode(opened, inspect(file)))
      throw new Error("Orchestration build lease inode changed");
    if (lock.status === FLOCK_BUSY)
      throw new Error("Orchestration build is locked by a live holder; retry after it exits");
    return { fd, [Symbol.dispose]: () => closeSync(fd) };
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

function identity(file) {
  const stat = directory(file);
  if (stat === null) return null;
  const contents = fileDigests(file, treeFiles(file));
  return {
    dev: String(stat.dev),
    ino: String(stat.ino),
    sha256: createHash("sha256").update(JSON.stringify(contents)).digest("hex"),
  };
}

function isIdentity(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    Object.keys(value).length === 3 &&
    typeof value.dev === "string" &&
    /^\d+$/u.test(value.dev) &&
    typeof value.ino === "string" &&
    /^\d+$/u.test(value.ino) &&
    typeof value.sha256 === "string" &&
    /^[a-f0-9]{64}$/u.test(value.sha256)
  );
}

function matches(actual, expected) {
  if (actual === null || expected === null) return actual === expected;
  return (
    actual.dev === expected.dev && actual.ino === expected.ino && actual.sha256 === expected.sha256
  );
}

function validJournal(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    Object.keys(value).length === 4 &&
    value.version === 1 &&
    typeof value.stage === "string" &&
    /^\.build-stage-[a-zA-Z0-9]{6}$/u.test(value.stage) &&
    (value.previous === null || isIdentity(value.previous)) &&
    isIdentity(value.candidate)
  );
}

function legacyBuildAdoption(packageRoot, out, destination) {
  if (
    directory(destination) === null &&
    readdirSync(out, { withFileTypes: true }).some(
      (entry) =>
        entry.name.startsWith("previous-") &&
        (!entry.isDirectory() || inspect(path.join(out, entry.name, "dist")) !== null)
    )
  ) {
    throw new Error(
      "Legacy publication left an unbound rollback tree in out/; preserve it and resolve it before rebuilding"
    );
  }
  const lock = path.join(packageRoot, ".build-lock");
  const original = directory(lock);
  if (original === null) return;
  const refusal =
    "Cannot adopt legacy orchestration build lock; stop old builders and inspect .build-lock/owner.json";
  let owner;
  try {
    owner = readReceipt(path.join(lock, "owner.json"));
  } catch {
    throw new Error(refusal);
  }
  if (
    (original.mode & 0o7777n) !== BigInt(DIRECTORY_MODE) ||
    owner === null ||
    typeof owner !== "object" ||
    Object.keys(owner).length !== 2 ||
    !Number.isSafeInteger(owner.pid) ||
    owner.pid < 1 ||
    owner.pid > 0x7fffffff ||
    typeof owner.started_at !== "string" ||
    !Number.isFinite(Date.parse(owner.started_at))
  ) {
    throw new Error(refusal);
  }
  try {
    process.kill(owner.pid, 0);
    throw new Error("Orchestration build is locked by a live legacy owner; retry after it exits");
  } catch (error) {
    if (error.code !== "ESRCH") throw error.code === "EPERM" ? new Error(refusal) : error;
  }
  if (!sameInode(original, inspect(lock))) throw new Error(refusal);
  const preserved = mkdtempSync(path.join(out, "interrupted-"));
  // Leave legacy build/ untouched: an orphan compiler could still have it open.
  renameSync(lock, path.join(preserved, ".build-lock"));
  syncDirectory(preserved);
  syncDirectory(out);
  syncDirectory(packageRoot);
}

/** Called only while the build lease is held. Paths in receipts are derived, not free-form. */
export function buildPublication(packageRoot, move = renameSync) {
  const destination = path.join(packageRoot, "dist");
  const out = path.join(packageRoot, "out");
  if (directory(out) === null) {
    mkdirSync(out, { mode: DIRECTORY_MODE });
    syncDirectory(packageRoot);
  }
  const journal = path.join(out, JOURNAL_NAME);
  const backup = path.join(journal, "dist");
  if (directory(out).dev !== directory(packageRoot).dev) {
    throw new Error("Build recovery requires out/ on the same filesystem as dist");
  }

  function syncRenameParents() {
    syncDirectory(packageRoot);
    syncDirectory(journal);
  }

  function settle() {
    const settled = mkdtempSync(path.join(out, "settled-"));
    // Remove the active name atomically before recursive cleanup. An interruption
    // during cleanup must not leave a partial active receipt or backup.
    renameSync(journal, path.join(settled, JOURNAL_NAME));
    syncDirectory(settled);
    syncDirectory(out);
    rmSync(settled, { recursive: true });
    syncDirectory(out);
  }

  function recover() {
    if (directory(journal) === null) return;
    try {
      if (readdirSync(journal).some((name) => name !== RECEIPT_NAME && name !== "dist")) {
        throw new Error("unexpected entries in build publication journal");
      }
      const record = readReceipt(path.join(journal, RECEIPT_NAME));
      if (!validJournal(record)) throw new Error("invalid build publication receipt");
      const installed = identity(destination);
      const retained = identity(backup);
      const staged = identity(path.join(packageRoot, record.stage));
      if (
        matches(installed, record.candidate) &&
        matches(retained, record.previous) &&
        staged === null
      ) {
        // The second rename committed. Keep the verified candidate in place.
      } else if (
        matches(installed, record.previous) &&
        retained === null &&
        matches(staged, record.candidate)
      ) {
        // Neither rename committed, or a prior recovery already restored dist.
      } else if (
        installed === null &&
        retained !== null &&
        matches(retained, record.previous) &&
        matches(staged, record.candidate)
      ) {
        move(backup, destination);
      } else {
        throw new Error("publication trees do not match the recorded rename states");
      }
      syncRenameParents();
      settle();
    } catch (cause) {
      throw new Error(
        `Orchestration build recovery refused; preserve ${journal} and the build trees: ${cause.message}`,
        { cause }
      );
    }
  }

  recover();
  legacyBuildAdoption(packageRoot, out, destination);

  return {
    unsettled: () => inspect(journal) !== null,
    publish(stage) {
      const current = directory(destination);
      chmodForPublish(stage, current);
      const record = {
        version: 1,
        stage: path.basename(stage),
        previous: identity(destination),
        candidate: identity(stage),
      };
      if (
        !validJournal(record) ||
        record.candidate.dev !== String(directory(packageRoot).dev) ||
        (record.previous !== null && record.previous.dev !== record.candidate.dev)
      ) {
        throw new Error(
          "Build publication requires a valid same-filesystem candidate and destination"
        );
      }
      syncTree(stage);
      if (current !== null) syncTree(destination);
      syncDirectory(packageRoot);
      const prepared = mkdtempSync(path.join(out, "prepare-"));
      writeFileSync(path.join(prepared, RECEIPT_NAME), JSON.stringify(record) + "\n", {
        flag: "wx",
        mode: OWNER_MODE,
        flush: true,
      });
      syncDirectory(prepared);
      renameSync(prepared, journal);
      syncDirectory(out);
      try {
        if (current !== null) {
          move(destination, backup);
          syncRenameParents();
        }
        move(stage, destination);
        syncRenameParents();
      } catch (error) {
        try {
          recover();
        } catch (recoveryError) {
          throw new Error(`Build publication failed (${error.message}); ${recoveryError.message}`, {
            cause: recoveryError,
          });
        }
        throw error;
      }
      settle();
    },
  };
}

function chmodForPublish(stage, current) {
  chmodSync(stage, current === null ? 0o755 & ~process.umask() : Number(current.mode & 0o777n));
}
