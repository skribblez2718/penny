import { ArtifactStore, type ArtifactCleanupProtection } from "../artifact-store.js";
import { Checkpointer, type ArtifactCleanupRunObservation } from "../checkpointer.js";
import type { ArtifactRef } from "../contracts.js";
import { skillChainArtifactRoots } from "./artifact-recovery-refs.js";
import type { ResolvedProjectState } from "./setup.js";

const PROTECTION_HOURS = 24;
const HOUR_MS = 60 * 60 * 1000;
const TERMINAL_STATUSES = new Set(["complete", "incomplete", "error", "cancelled"]);

interface Bucket {
  refs: number;
  exclusive_manifest_bytes: number;
}

const bucket = (): Bucket => ({ refs: 0, exclusive_manifest_bytes: 0 });

function lifecycleBuckets() {
  return {
    retained_nonterminal: bucket(),
    retained_terminal_within_window: bucket(),
    retained_terminal_past_window_by_checkpoint: bucket(),
    missing_checkpoint: bucket(),
    unclassified_checkpoint: bucket(),
  };
}

type LifecycleBuckets = ReturnType<typeof lifecycleBuckets>;
type LifecycleBucket = keyof LifecycleBuckets;

export interface ArtifactCleanupReport {
  readonly schema_version: 5;
  readonly action: "artifact-cleanup";
  readonly mode: "report_only";
  readonly project_id: string;
  readonly control_schema_version: number;
  readonly observed_at: string;
  readonly checkpoint_age_cutoff: string;
  readonly protection_window_hours: 24;
  readonly manifest_refs: number;
  readonly unique_manifest_digests: number;
  readonly manifest_unique_content_bytes: number;
  readonly shared_across_buckets_bytes: number;
  readonly lifecycle: LifecycleBuckets;
  readonly terminal_writes: {
    readonly within_window_refs: number;
    readonly past_window_refs: number;
    readonly no_recorded_write_refs: number;
    readonly invalid_recorded_write_refs: number;
    readonly without_checkpoint_refs_with_valid_write: number;
  } | null;
  readonly known_protection:
    | (ArtifactCleanupProtection & {
        readonly direct_invocations: number;
        readonly distinct_direct_inputs: number;
        readonly operator_pins: number;
      })
    | null;
  readonly reclaimable_bytes: null;
  readonly blockers: readonly [
    "terminal_write_does_not_prove_release",
    "continuation_and_replay_coverage_unverified",
    "read_only_snapshots_not_apply_authority",
    ..."owner_evidence_requires_state_upgrade"[],
  ];
}

function classify(
  checkpoint: ArtifactCleanupRunObservation["checkpoint"],
  cutoff: string,
  observedAt: string
): LifecycleBucket {
  if (checkpoint === undefined) return "missing_checkpoint";
  if (checkpoint.status === "running" || checkpoint.status === "awaiting_user") {
    return "retained_nonterminal";
  }
  if (!TERMINAL_STATUSES.has(checkpoint.status)) return "unclassified_checkpoint";
  if (!isObservedTimestamp(checkpoint.updatedAt, observedAt)) {
    return "unclassified_checkpoint";
  }
  // updated_at is the last checkpoint save, not a terminal time or a retirement decision.
  return checkpoint.updatedAt <= cutoff
    ? "retained_terminal_past_window_by_checkpoint"
    : "retained_terminal_within_window";
}

function isObservedTimestamp(value: string, observedAt: string): boolean {
  const time = new Date(value);
  return Number.isFinite(time.valueOf()) && time.toISOString() === value && value <= observedAt;
}

/** Read-only, aggregate preflight. The two owner snapshots are not a deletion plan. */
export function inspectArtifactCleanup(
  binding: ResolvedProjectState,
  now = new Date()
): ArtifactCleanupReport {
  const observedAt = now.toISOString();
  const cutoff = new Date(now.valueOf() - PROTECTION_HOURS * HOUR_MS).toISOString();
  return Checkpointer.inspectArtifactCleanupRuns(
    binding.paths.orchestration.database,
    binding.projectId,
    (lookup, protectionRoots, controlSchemaVersion) =>
      ArtifactStore.inspectCleanupSnapshot(
        binding.paths.artifacts.root,
        { projectId: binding.projectId },
        (groups, inspectProtection) => {
          const lifecycle = lifecycleBuckets();
          const terminalWrites = {
            within_window_refs: 0,
            past_window_refs: 0,
            no_recorded_write_refs: 0,
            invalid_recorded_write_refs: 0,
            without_checkpoint_refs_with_valid_write: 0,
          };
          let refs = 0;
          let digests = 0;
          let contentBytes = 0;
          let sharedBytes = 0;
          let current:
            | { digest: string; bytes: number; exclusive: LifecycleBucket | null }
            | undefined;
          const countDigest = () => {
            if (current === undefined) return;
            digests += 1;
            contentBytes += current.bytes;
            if (current.exclusive === null) sharedBytes += current.bytes;
            else lifecycle[current.exclusive].exclusive_manifest_bytes += current.bytes;
          };
          for (const group of groups) {
            const { checkpoint, terminalWrite } = lookup(group.runId);
            const key = classify(checkpoint, cutoff, observedAt);
            refs += group.refs;
            lifecycle[key].refs += group.refs;
            if (terminalWrite === undefined) {
              terminalWrites.no_recorded_write_refs += group.refs;
            } else if (
              !TERMINAL_STATUSES.has(terminalWrite.status) ||
              !isObservedTimestamp(terminalWrite.recordedAt, observedAt) ||
              (checkpoint !== undefined && checkpoint.status !== terminalWrite.status)
            ) {
              terminalWrites.invalid_recorded_write_refs += group.refs;
            } else {
              if (checkpoint === undefined)
                terminalWrites.without_checkpoint_refs_with_valid_write += group.refs;
              if (terminalWrite.recordedAt <= cutoff) terminalWrites.past_window_refs += group.refs;
              else terminalWrites.within_window_refs += group.refs;
            }
            if (current?.digest !== group.digest) {
              countDigest();
              current = { digest: group.digest, bytes: group.bytes, exclusive: key };
            } else {
              if (current.bytes !== group.bytes) {
                throw new Error(
                  "artifact cleanup manifest contains conflicting lengths for a digest"
                );
              }
              if (current.exclusive !== key) current.exclusive = null;
            }
          }
          countDigest();
          if (!Number.isSafeInteger(refs) || !Number.isSafeInteger(contentBytes)) {
            throw new Error(
              "artifact cleanup manifest totals exceed supported reporting precision"
            );
          }
          const roots = protectionRoots?.();
          const knownProtection =
            roots === undefined
              ? null
              : {
                  ...inspectProtection(
                    (function* (): Iterable<string | ArtifactRef> {
                      yield* new Set([...roots.operatorPinIds, ...roots.directInputIds]);
                      yield* roots.recoveryRefs;
                      yield* skillChainArtifactRoots(binding.paths.skillChains, binding.projectId);
                    })(),
                    (function* (): Iterable<string> {
                      yield* roots.directRunIds;
                      yield* roots.retainedRunIds;
                    })()
                  ),
                  direct_invocations: roots.directRunIds.length,
                  distinct_direct_inputs: roots.directInputIds.length,
                  operator_pins: roots.operatorPinIds.length,
                };
          return {
            schema_version: 5,
            action: "artifact-cleanup",
            mode: "report_only",
            project_id: binding.projectId,
            control_schema_version: controlSchemaVersion,
            observed_at: observedAt,
            checkpoint_age_cutoff: cutoff,
            protection_window_hours: PROTECTION_HOURS,
            manifest_refs: refs,
            unique_manifest_digests: digests,
            manifest_unique_content_bytes: contentBytes,
            shared_across_buckets_bytes: sharedBytes,
            lifecycle,
            terminal_writes: roots === undefined ? null : terminalWrites,
            known_protection: knownProtection,
            reclaimable_bytes: null,
            blockers: [
              "terminal_write_does_not_prove_release",
              "continuation_and_replay_coverage_unverified",
              "read_only_snapshots_not_apply_authority",
              ...(roots === undefined ? ["owner_evidence_requires_state_upgrade" as const] : []),
            ],
          };
        }
      )
  );
}
