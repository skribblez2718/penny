import { spawnSync } from "node:child_process";
import { closeSync, constants, fstatSync, lstatSync, openSync, realpathSync } from "node:fs";
import path from "node:path";

import { assertSafeAncestorChain, OWNER_FILE_MODE } from "./custody.js";
import { PROJECT_ID_PATTERN, type PennyStatePaths } from "./paths.js";

interface ProjectLockBinding {
  readonly projectId: string;
  readonly state: Pick<PennyStatePaths, "locks">;
}

export class ProjectStateBusyError extends Error {
  readonly code = "STATE_MAINTENANCE_BUSY";
  readonly retryable = true;

  constructor() {
    super("Project state is in use by maintenance; retry after it finishes.");
    this.name = "ProjectStateBusyError";
  }
}

function lock(binding: ProjectLockBinding, mode: "shared" | "exclusive"): Disposable | null {
  if (!PROJECT_ID_PATTERN.test(binding.projectId)) throw new Error("invalid project lock binding");
  const root = binding.state.locks;
  // Keep the inode outside the project partition so a cold restore cannot swap the lock.
  assertSafeAncestorChain(root, "Penny state locks");
  const directory = lstatSync(root);
  const owner = process.geteuid?.();
  if (
    !directory.isDirectory() ||
    (directory.mode & 0o777) !== 0o700 ||
    owner === undefined ||
    directory.uid !== owner
  ) {
    throw new Error("Penny state lock directory has invalid custody");
  }
  const file = path.join(root, `artifact-maintenance-${binding.projectId}.lock`);
  const descriptor = openSync(
    file,
    constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    OWNER_FILE_MODE
  );
  let keep = false;
  try {
    const opened = fstatSync(descriptor);
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.uid !== owner ||
      (opened.mode & 0o777) !== OWNER_FILE_MODE ||
      opened.size !== 0
    ) {
      throw new Error("Penny project lock file has invalid custody");
    }
    // util-linux flock locks the inherited open file description, not the helper PID.
    // Closing our descriptor releases it even after process death. Never unlink the lock file.
    const result = spawnSync(
      "/usr/bin/flock",
      [`--${mode}`, "--nonblock", "--conflict-exit-code=75", "3"],
      {
        stdio: ["ignore", "ignore", "ignore", descriptor],
        env: {},
        timeout: 5_000,
      }
    );
    if (
      result.error !== undefined ||
      result.signal !== null ||
      (result.status !== 0 && result.status !== 75)
    ) {
      throw new Error("Penny project locking requires working util-linux flock at /usr/bin/flock", {
        cause: result.error,
      });
    }
    const current = lstatSync(file);
    if (current.dev !== opened.dev || current.ino !== opened.ino || current.nlink !== 1) {
      throw new Error("Penny project lock file changed during acquisition");
    }
    if (result.status === 75) return null;
    keep = true;
    return { [Symbol.dispose]: () => closeSync(descriptor) };
  } finally {
    if (!keep) closeSync(descriptor);
  }
}

/** Hold across a project operation that spans multiple stores or publishes recovery state. */
export function acquireProjectStateAccess(binding: ProjectLockBinding): Disposable {
  const access = lock(binding, "shared");
  if (access === null) throw new ProjectStateBusyError();
  return access;
}

const exclusiveBindings = new WeakMap<Disposable, ProjectLockBinding>();

/** Maintenance owner only. Keep the lease through revalidation, effects, and sync. */
export function tryAcquireProjectMaintenance(binding: ProjectLockBinding): Disposable | null {
  const access = lock(binding, "exclusive");
  if (access === null) return null;
  const lease = {
    [Symbol.dispose]() {
      if (exclusiveBindings.delete(lease)) access[Symbol.dispose]();
    },
  };
  exclusiveBindings.set(lease, {
    projectId: binding.projectId,
    state: { locks: binding.state.locks },
  });
  return lease;
}

export function assertProjectMaintenanceLease(
  lease: Disposable,
  directory: string,
  component: string
): void {
  const binding = exclusiveBindings.get(lease);
  if (
    binding === undefined ||
    directory !==
      path.join(path.dirname(binding.state.locks), "projects", binding.projectId, component)
  ) {
    throw new Error("a live exclusive lease for this canonical project is required");
  }
  assertSafeAncestorChain(directory, "Penny exclusive project component");
  if (realpathSync.native(directory) !== directory)
    throw new Error("exclusive project component must be canonical");
}

/** An observation only: the exclusive lock is released before the caller gets a result. */
export function probeProjectMaintenanceLock(binding: ProjectLockBinding): "busy" | "available" {
  using exclusive = tryAcquireProjectMaintenance(binding);
  return exclusive === null ? "busy" : "available";
}

/**
 * Defensive backstop for direct canonical-store handles. Standalone databases (including
 * memory fixtures and migration staging) do not represent an active catalog partition.
 */
export function acquireCanonicalStoreAccess(storeDirectory: string): Disposable | undefined {
  const normalized = path.resolve(storeDirectory);
  // Resolve aliases before classifying a path, but do not require fresh standalone paths to exist.
  let actual = normalized;
  try {
    actual = realpathSync.native(normalized);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  const partition = path.dirname(actual);
  const projects = path.dirname(partition);
  const projectId = path.basename(partition);
  if (path.basename(projects) !== "projects" || !PROJECT_ID_PATTERN.test(projectId))
    return undefined;
  if (normalized !== actual)
    throw new Error("canonical project stores must not be opened through aliases");
  return acquireProjectStateAccess({
    projectId,
    state: { locks: path.join(path.dirname(projects), "locks") },
  });
}
