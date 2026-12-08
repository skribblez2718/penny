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

## Cut over published artifact retirement

The inventory unit stays report-only. The separate retirement service requires the fenced state versions and a verified whole-partition backup:

1. Stop Pi clients, workers, and launchers that use this partition. Prevent restarts for the maintenance window. With all connections closed, take a mode-preserving backup of the whole project partition (manifest, object tree, orchestration and recovery records together). Verify a restore separately and preserve the per-project lock inode outside the partition. Run `artifact-retirement-cutover --project-root=PATH --confirm=PROJECT_ID:COLD-BACKUP-VERIFIED` only after that verification. The database gates refuse active lock-unaware readers/writers. Both stores must reach the fenced versions (control 15, manifest 2). The old manifest table is no longer reachable under its legacy name. This is a compatibility fence, not isolation from arbitrary programs with the state owner's raw filesystem permissions.
2. Restart only the matching build; verify readiness, exact retained reads, and that a legacy client refuses both stores. If the cutover is interrupted, keep clients stopped and repeat the same cutover command. A temporary non-WAL mode or a partial version transition is not eligible for cleanup. To roll back the release, restore the verified cold partition rather than pointing the old binary at the cutover data. Do not mix a restored manifest and current blobs.
### Manually retire an explicitly released ID

For a post-cutover ID not covered by a terminal run, the local state owner can record an exact release after all consumers have released it. Do not attest release where historical or external recovery ownership is uncertain.

```bash
node "$PENNY_STATE_CLI" artifact-release --project-root="$PENNY_PROJECT_ROOT" \
  --artifact-id="$ARTIFACT_ID" --sha256="$DIGEST" \
  --confirm="$ARTIFACT_ID:$DIGEST:ALL-OWNERS-RELEASED"
node "$PENNY_STATE_CLI" artifact-cleanup-apply --project-root="$PENNY_PROJECT_ROOT"
```

### Expire settled runs nightly

After cutover, preview the 24-hour policy, then add `--apply` to run it. The preview holds the same project lock but commits no application changes. It reports eligible runs and artifacts, the next bounded artifact batch, and unique content bytes that could be reclaimed across all eligible refs, not disk blocks. `busy` means no work occurred.

```bash
node "$PENNY_STATE_CLI" artifact-expire-runs --project-root="$PENNY_PROJECT_ROOT"
node "$PENNY_STATE_CLI" artifact-expire-runs --project-root="$PENNY_PROJECT_ROOT" --apply
```

The policy retires verified terminal checkpoints and their artifacts after 24 hours, including pre-cutover artifacts. For older checkpoints with an exact terminal but no separate completion record, it uses the saved checkpoint time as a conservative bound. Count-based checkpoint eviction preserves that evidence before removing the checkpoint.

Direct subagent invocations have no workflow checkpoint. The parent holds all inputs and outputs until it records a terminal outcome. Before ending that invocation-wide hold, it gives every output named in the tool result a durable Pi recovery hold, including partial output from failed or cancelled work. After 24 hours, unprotected outputs from a settled invocation can expire individually. A crash before settlement leaves the invocation held; historical invocations without a durable owner or outcome are not inferred to have failed.

Active or paused work, unsettled child or host work, saved chains, pins, Pi recovery holds, and their transitive dependencies stay. Artifact age or a missing checkpoint is not proof of settlement. The job does not scan arbitrary Pi session directories; reconcile historical continuation references into durable holds before applying to affected history. The existing inventory remains report-only.

For historical data with no settlement record, the local maintenance owner can use the exact-cohort retirement API after reconciling all owners. Supply exact IDs and digests, not age or a name prefix. This path can cover pre-cutover IDs; it is not part of the timer. It still checks other live consumers, holds not explicitly withdrawn, and shared digests under the same exclusive lease. A retired playbook's checkpoints can be included only by exact run ID and only if the playbook is no longer registered and there is no unsettled child, host, or private-input custody.

Install `artifact-retirement.service` and `artifact-retirement.timer` in the user systemd directory, with owner-only `artifact-retirement.env` containing the same four settings as the inventory. After the first successful apply, use `systemctl --user daemon-reload` and `systemctl --user enable --now artifact-retirement.timer`. It runs at 23:45 local time. Check results with `journalctl --user -u artifact-retirement.service`; disable with `systemctl --user disable --now artifact-retirement.timer`.

A pass commits the control retirement before tombstoning up to 512 artifacts and checking the last live reference to each content digest. A retry completes pending unlinks after rechecking the digest; shared objects stay until their last live reference retires. Retired IDs return `ARTIFACT_EXPIRED`. Restore only the whole verified partition with clients drained and the external project lock inode left in place.
