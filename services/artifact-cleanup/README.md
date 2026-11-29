# `artifact-cleanup` user timer

The timer runs the local `penny-state artifact-cleanup` inventory daily. It is **report only**: it does not migrate databases, expire IDs, delete artifacts, or start a model. Reports are written to the user journal. The service and timer are opt-in; copying their unit files does not start them.

## Configure and verify

Build the orchestration CLI with the repository's supported Node version before installing the unit. Create an owner-only `%h/.config/penny/artifact-cleanup.env` with four absolute paths for this machine. Use systemd `EnvironmentFile` quoting for paths with spaces. Do not add credentials or reuse a general application environment file.

```ini
PENNY_NODE="/absolute/path/to/node"
PENNY_STATE_CLI="/absolute/path/to/apps/orchestration/dist/state-cli.js"
PENNY_PROJECT_ROOT="/absolute/path/to/registered/project"
PENNY_STATE_ROOT="/absolute/path/to/active/penny/state"
```

Install `artifact-cleanup.service` and `artifact-cleanup.timer` in the user's systemd configuration directory. After `systemctl --user daemon-reload`, run the service once before starting the timer:

```bash
systemctl --user start artifact-cleanup.service
journalctl --user -u artifact-cleanup.service -n 20 --no-pager
```

Expect `mode: "report_only"`. A recognized schema-v13 store can be inventoried without an upgrade; `terminal_writes` and `known_protection` are `null` because their owner records are not available on that schema. `reclaimable_bytes: null` means unknown, not zero. A failed report is not evidence that the store is empty.

```bash
systemctl --user enable --now artifact-cleanup.timer
systemctl --user list-timers artifact-cleanup.timer
```

Only one instance of the named systemd service can run at a time. `Persistent=true` catches up once after a missed calendar run when the user manager starts. To stop future reports, run `systemctl --user disable --now artifact-cleanup.timer`; to stop a currently running report, stop the service as well. None of these commands change the artifact store.

After a source change, rebuild the compiled CLI before relying on the next report; the compiled entrypoint can refuse stale builds. Reconfiguration, a database upgrade, and any future destructive cleanup are separate operations. This unit never runs a cleanup apply command.

## Verify maintenance admission without deleting anything

The lock-aware build on Linux requires util-linux `flock` at `/usr/bin/flock` and a local filesystem with working advisory locks. The probe uses the same per-project lock as the canonical stores and does not read or modify application rows or objects:

```bash
node "$PENNY_STATE_CLI" artifact-cleanup-check-lock --project-root="$PENNY_PROJECT_ROOT"
```

`status: "busy"` means skip and retry on a later schedule; `status: "available"` means the exclusive lock could be acquired at that instant. The probe releases it before reporting and is **not** a permit to run another command. Errors other than lock contention fail the probe. The existing inventory timer does not use this probe to schedule deletion.

The lock is advisory. Older clients, direct database/filesystem access, and Pi writes outside Penny's locked callbacks do not obey it. Never remove a lock file to clear a busy result, or replace the state lock directory while any client might be active; the operating system releases held locks on close or process exit.

## Staged cleanup: interrupted writes only

`penny-state artifact-cleanup-staged-writes --project-root=PATH` is a separate command for disposable qualification; the packaged timer does not call it. The command acquires the exclusive lock itself. It skips a busy project without deleting anything, and otherwise keeps the lock through discovering and checking candidates, unlinking, and syncing the containing directories. It removes at most 128 files per call (`batch_limit` means another pass may be needed). An interrupted pass can be retried without a plan or a separate lock probe.

The only candidates are unpublished temporary files in the lock-aware writer's private staging directories. Older writers' temporary files, finalized blobs (even if unreferenced), and all manifest rows remain untouched. This does not authorize deletion of a published artifact.

For newly returned compaction and `artifact_read` results, the staged build commits exact Pi recovery holds before releasing shared access. A hold survives session close and cannot be cleared by operator unpin. Historical Pi sessions are not backfilled; the absence of a hold does not prove release.

The first published-artifact rollout is limited to exact IDs explicitly released by their owners. Age alone, missing checkpoints, and missing hold records do not authorize retirement. The scheduler must revalidate releases and every applicable protection under its own exclusive lock. Before activation, also enforce a cutover that drains already-open handles and prevents older clients from reopening the active partition. A successful lock probe does not establish that cutoff. Keep the timer report-only until this cutover and published-artifact retirement, retry, and restore are qualified.

## First published-artifact rollout (separate opt-in timer)

Do not change the inventory unit. The new `artifact-retirement.service` and `.timer` are separate, use an owner-only `artifact-retirement.env` with the same four settings, and run only the lock-aware compiled CLI. Do not install or enable them until the following production checks pass:

1. Stop Pi clients, workers, and launchers that use this partition. Prevent restarts for the maintenance window. With all connections closed, take a mode-preserving backup of the whole project partition (manifest, object tree, orchestration and recovery records together). Verify a restore separately and preserve the per-project lock inode outside the partition. Run `artifact-retirement-cutover --project-root=PATH --confirm=PROJECT_ID:COLD-BACKUP-VERIFIED` only after that verification. The database gates refuse active lock-unaware readers/writers. Both stores must reach the fenced versions (control 15, manifest 2). The old manifest table is no longer reachable under its legacy name. This is a compatibility fence, not isolation from arbitrary programs with the state owner's raw filesystem permissions.
2. Restart only the matching build; verify readiness, exact retained reads, and that a legacy client refuses both stores. If the cutover is interrupted, keep clients stopped and repeat the same cutover command. A temporary non-WAL mode or a partial version transition is not eligible for cleanup. To roll back the release, restore the verified cold partition rather than pointing the old binary at the cutover data. Do not mix a restored manifest and current blobs.
3. For each new exact ID, obtain the producer's and all consumers' release and document it before the local state owner records the attestation. The CLI verifies the ID and SHA-256 against the manifest and refuses pre-cutover artifacts and known live dependencies. The code cannot infer whether someone still needs an ID from the absence of a hold. Do not attest release where historical, external, or other recovery ownership is uncertain.

   ```bash
   node "$PENNY_STATE_CLI" artifact-release --project-root="$PENNY_PROJECT_ROOT" \
     --artifact-id="$ARTIFACT_ID" --sha256="$DIGEST" \
     --confirm="$ARTIFACT_ID:$DIGEST:ALL-OWNERS-RELEASED"
   ```

4. After explicit production activation approval for the intended release cohort, enable the separate retirement timer. Do not chain a lock probe to the service. `artifact-cleanup-apply` obtains the exclusive lease itself and rechecks current holds, checkpoints, selections, and lineage before it retires anything. It processes at most 32 releases and 64 MiB of candidate content per pass. Watch aggregate `retired_refs`, `reclaimed_objects`, and `blocked_releases`; `busy` means no work occurred. If a release becomes blocked and should not be processed, keep the timer stopped rather than removing the hold. Unchanged blocked releases can occupy slots in later passes.

Retirement commits an irreversible `ARTIFACT_EXPIRED` tombstone before unlinking. An interrupted run leaves a pending entry. A retry checks again for any live reference to the digest, syncs the containing directory, and only then marks the pending entry complete. Shared blobs stay in place until their last live reference is retired. Preserve the pre-retirement cold backup if later restoration is required. No backup, restart, cutover, or schedule enablement is implied by running the existing inventory.
