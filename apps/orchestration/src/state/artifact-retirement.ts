import { ArtifactStore, type RunArtifactExpirationResult } from "../artifact-store.js";
import {
  ARTIFACT_RETIREMENT_CONTROL_VERSION,
  Checkpointer,
  type ArtifactProtectionRoots,
  type RunExpirationScope,
} from "../checkpointer.js";
import type { ArtifactRef } from "../contracts.js";
import { isRegisteredPlaybook } from "../playbooks/registry.js";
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

export type RunExpirationResult = {
  readonly schema_version: 1;
  readonly action: "artifact-expire-runs";
  readonly mode: "preview" | "apply";
  readonly project_id: string;
} & (
  | { readonly status: "busy" }
  | ({
      readonly status: "complete";
      readonly cutoff: string;
      readonly eligible_runs: number;
      readonly retired_runs: number;
    } & RunArtifactExpirationResult)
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
      return use(retirementRoots(binding, loadRoots()));
    },
    lease
  );
}

function retirementRoots(binding: ResolvedProjectState, roots: ArtifactProtectionRoots) {
  return {
    refs: (function* () {
      yield* roots.operatorPinIds;
      yield* roots.directInputIds;
      yield* roots.recoveryRefs;
      yield* skillChainArtifactRoots(binding.paths.skillChains, binding.projectId);
    })(),
    runIds: [...roots.directRunIds, ...roots.retainedRunIds],
  };
}

/** The scheduled policy path is separate from the exact-release command. The preview is not reusable. */
export function expireRunArtifacts(
  binding: ResolvedProjectState,
  apply: boolean
): RunExpirationResult {
  using lease = tryAcquireProjectMaintenance(binding);
  const base = {
    schema_version: 1,
    action: "artifact-expire-runs",
    mode: apply ? "apply" : "preview",
    project_id: binding.projectId,
  } as const;
  if (lease === null) return { ...base, status: "busy" };
  const clock = new Date();
  const cutoff = new Date(clock.valueOf() - 24 * 60 * 60 * 1000).toISOString();
  return Checkpointer.withRunExpiration(
    binding.paths.orchestration.database,
    binding.projectId,
    lease,
    cutoff,
    (loadScope, commit) =>
      ArtifactStore.withRetirement(
        binding.paths.artifacts.root,
        binding.projectId,
        lease,
        (store) => {
          let scope: RunExpirationScope | undefined;
          const currentScope = () => {
            if (scope === undefined) throw new Error("artifact expiration did not load a scope");
            return scope;
          };
          const result = store.expireRunArtifacts(
            (heldRuns) => {
              scope = loadScope(heldRuns);
              return { ...scope, ...retirementRoots(binding, scope.roots) };
            },
            clock.toISOString(),
            apply ? () => commit(currentScope()) : undefined
          );
          const eligible = currentScope().runIds.length;
          return {
            ...base,
            status: "complete",
            cutoff,
            eligible_runs: eligible,
            retired_runs: apply ? eligible : 0,
            ...result,
          };
        }
      )
  );
}

/** Local maintenance only. The operator has reconciled all owners for each exact ID/digest. */
export function expireReleasedArtifactCohort(
  binding: ResolvedProjectState,
  released: ReadonlyMap<string, string>,
  apply: boolean,
  abandoned?: { readonly playbook: string; readonly runIds: readonly string[] }
): RunArtifactExpirationResult {
  using lease = tryAcquireProjectMaintenance(binding);
  if (lease === null) throw new ProjectStateBusyError();
  const expire = (
    roots: { refs: Iterable<string | ArtifactRef>; runIds: Iterable<string> },
    commit: () => void
  ) =>
    ArtifactStore.withRetirement(binding.paths.artifacts.root, binding.projectId, lease, (store) =>
      store.expireRunArtifacts(
        () => ({
          ...roots,
          candidates: new Map(),
          witnessedRunIds: new Set(),
          individualRuns: new Set(),
        }),
        new Date().toISOString(),
        apply ? commit : undefined,
        released
      )
    );
  if (abandoned === undefined) return withRoots(binding, lease, (roots) => expire(roots, () => {}));
  if (isRegisteredPlaybook(abandoned.playbook))
    throw new Error("cannot abandon a registered playbook");
  return Checkpointer.withAbandonedArtifactRuns(
    binding.paths.orchestration.database,
    binding.projectId,
    lease,
    abandoned.playbook,
    abandoned.runIds,
    (roots, commit) => expire(retirementRoots(binding, roots), commit)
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
