import { ArtifactStore } from "../artifact-store.js";
import { ARTIFACT_RETIREMENT_CONTROL_VERSION, Checkpointer } from "../checkpointer.js";
import type { ArtifactRef } from "../contracts.js";
import { skillChainArtifactRoots } from "./artifact-recovery-refs.js";
import { ProjectStateBusyError, tryAcquireProjectMaintenance } from "./project-maintenance.js";
import type { ResolvedProjectState } from "./setup.js";

export type ArtifactRetirementResult = {
  readonly schema_version: 1;
  readonly project_id: string;
} & (
  | {
      readonly action: "artifact-retirement-cutover" | "artifact-release";
      readonly changed: boolean;
    }
  | {
      readonly action: "artifact-cleanup-apply";
      readonly status: "busy" | "complete";
      readonly retired_refs: number;
      readonly reclaimed_objects: number;
      readonly blocked_releases: number;
    }
);

/** Explicit cold migration. Production backup and launcher drain are operator prerequisites. */
export function cutoverArtifactRetirement(binding: ResolvedProjectState): ArtifactRetirementResult {
  using lease = tryAcquireProjectMaintenance(binding);
  if (lease === null) throw new ProjectStateBusyError();
  const changed = Checkpointer.withRetirementCutover(
    binding.paths.orchestration.database,
    binding.projectId,
    lease,
    (fenceControl) =>
      ArtifactStore.cutoverRetirement(
        binding.paths.artifacts.root,
        binding.projectId,
        lease,
        fenceControl
      )
  );
  return {
    schema_version: 1,
    action: "artifact-retirement-cutover",
    project_id: binding.projectId,
    changed,
  };
}

function withRoots<T>(
  binding: ResolvedProjectState,
  lease: Disposable,
  use: (roots: { refs: Iterable<string | ArtifactRef>; runIds: Iterable<string> }) => T
): T {
  return Checkpointer.inspectArtifactCleanupRuns(
    binding.paths.orchestration.database,
    binding.projectId,
    (_lookup, loadRoots, version) => {
      if (version !== ARTIFACT_RETIREMENT_CONTROL_VERSION || loadRoots === null) {
        throw new Error("published artifact retirement requires the completed control cutover");
      }
      const roots = loadRoots();
      return use({
        refs: (function* () {
          yield* roots.operatorPinIds;
          yield* roots.directInputIds;
          yield* roots.recoveryRefs;
          yield* skillChainArtifactRoots(binding.paths.skillChains, binding.projectId);
        })(),
        runIds: (function* () {
          yield* roots.directRunIds;
          yield* roots.retainedRunIds;
        })(),
      });
    },
    lease
  );
}

export function releaseArtifact(
  binding: ResolvedProjectState,
  id: string,
  digest: string
): ArtifactRetirementResult {
  using lease = tryAcquireProjectMaintenance(binding);
  if (lease === null) throw new ProjectStateBusyError();
  const changed = ArtifactStore.withRetirement(
    binding.paths.artifacts.root,
    binding.projectId,
    lease,
    (store) => withRoots(binding, lease, (roots) => store.recordExactRelease(id, digest, roots))
  );
  return { schema_version: 1, action: "artifact-release", project_id: binding.projectId, changed };
}

/** The scheduled one-shot holds the project lease through revalidation and reclaim. */
export function applyArtifactRetirement(binding: ResolvedProjectState): ArtifactRetirementResult {
  using lease = tryAcquireProjectMaintenance(binding);
  const result = (
    status: "busy" | "complete",
    retired = 0,
    reclaimed = 0,
    blocked = 0
  ): ArtifactRetirementResult => ({
    schema_version: 1,
    action: "artifact-cleanup-apply",
    project_id: binding.projectId,
    status,
    retired_refs: retired,
    reclaimed_objects: reclaimed,
    blocked_releases: blocked,
  });
  if (lease === null) return result("busy");
  const applied = ArtifactStore.withRetirement(
    binding.paths.artifacts.root,
    binding.projectId,
    lease,
    (store) => withRoots(binding, lease, (roots) => store.applyExactReleases(() => roots))
  );
  return result("complete", applied.retired, applied.reclaimed, applied.blocked);
}
