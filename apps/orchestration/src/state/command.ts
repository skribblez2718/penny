import path from "node:path";

import { ArtifactStore } from "../artifact-store.js";
import { Checkpointer } from "../checkpointer.js";

import { inspectArtifactCleanup, type ArtifactCleanupReport } from "./artifact-cleanup.js";
import {
  sweepStagedArtifactWrites,
  type ArtifactWriteSweepResult,
} from "./artifact-write-staging.js";
import {
  applyArtifactRetirement,
  cutoverArtifactRetirement,
  expireRunArtifacts,
  releaseArtifact,
  type ArtifactRetirementResult,
  type RunExpirationResult,
} from "./artifact-retirement.js";
import { deleteStateMigrationLegacy, prepareStateMigrationDeletion } from "./deletion.js";
import { createStateMigrationPlan } from "./migration-plan.js";
import { applyStateMigration, finalizeStateMigration, verifyStateMigration } from "./migration.js";
import {
  initializePennyState,
  relinkPennyProject,
  resolvePennyProjectState,
  resolvePennyRuntimeState,
  resolvePennyStateStatus,
} from "./setup.js";
import { acquireProjectStateAccess, probeProjectMaintenanceLock } from "./project-maintenance.js";
import { upgradePennyState } from "./upgrade.js";

export type StateCommandResult =
  | {
      readonly schema_version: 1;
      readonly action: "init" | "readiness" | "status" | "relink";
      readonly project_id: string;
      readonly state_root: string;
      readonly project_state_root: string;
      readonly orchestration_database: string;
      readonly orchestration_receipt_key: string;
      readonly artifact_manifest_database: string;
    }
  | {
      readonly schema_version: 1;
      readonly action: "upgrade";
      readonly project_id: string;
      readonly source_schema_version: number;
      readonly target_schema_version: number;
      readonly changed: boolean;
      readonly backup_root: string | null;
      readonly backup_database: string | null;
    }
  | {
      readonly schema_version: 1;
      readonly action:
        | "migrate-plan"
        | "migrate-apply"
        | "migrate-verify"
        | "migrate-finalize"
        | "migrate-authorize-delete"
        | "migrate-delete";
      readonly migration_id: string;
      readonly project_id?: string;
      readonly plan_sha256: string;
      readonly phase?: "applying" | "applied" | "verified" | "finalized";
      readonly completed_stores?: readonly string[];
      readonly output?: string;
      readonly deleted_entries?: readonly string[];
      readonly semantic_verification?: {
        readonly historical_receipts_verified: number;
        readonly artifact_object_bindings_verified: number;
        readonly child_workflow_call_artifact_refs_verified: number;
        readonly skill_chain_artifact_refs_verified: number;
        readonly kb_authorities: readonly unknown[];
      };
    }
  | {
      readonly schema_version: 1;
      readonly action: "artifact-pin" | "artifact-unpin";
      readonly project_id: string;
      readonly artifact_id: string;
      readonly changed: boolean;
    }
  | ArtifactCleanupReport
  | ArtifactWriteSweepResult
  | ArtifactRetirementResult
  | RunExpirationResult
  | {
      readonly schema_version: 1;
      readonly action: "artifact-cleanup-check-lock";
      readonly project_id: string;
      readonly status: "busy" | "available";
    }
  | { readonly schema_version: 1; readonly action: "help"; readonly text: string };

const HELP = [
  "Usage:",
  "  penny-state init --project-root=PATH",
  "  penny-state readiness --project-root=PATH",
  "  penny-state status --project-root=PATH",
  "  penny-state artifact-cleanup --project-root=PATH (report only)",
  "  penny-state artifact-cleanup-check-lock --project-root=PATH (no deletion)",
  "  penny-state artifact-cleanup-staged-writes --project-root=PATH (unpublished scratch only)",
  "  penny-state artifact-retirement-cutover --project-root=PATH --confirm=PROJECT_ID:COLD-BACKUP-VERIFIED",
  "  penny-state artifact-release --project-root=PATH --artifact-id=ID --sha256=DIGEST --confirm=ID:DIGEST:ALL-OWNERS-RELEASED",
  "  penny-state artifact-cleanup-apply --project-root=PATH (explicit releases only)",
  "  penny-state artifact-expire-runs --project-root=PATH [--apply] (24-hour retention)",
  "  penny-state artifact-pin --project-root=PATH --artifact-id=ID",
  "  penny-state artifact-unpin --project-root=PATH --artifact-id=ID",
  "  penny-state upgrade --project-root=PATH --backup-dir=PATH",
  "  penny-state relink --project-id=ID --current-project-root=PATH --replacement-project-root=PATH",
  "  penny-state migrate plan --project-root=PATH --source-manifest=PATH --output=PATH",
  "  penny-state migrate apply --project-root=PATH --source-manifest=PATH --plan=PATH",
  "  penny-state migrate verify --project-root=PATH --plan=PATH",
  "  penny-state migrate finalize --project-root=PATH --plan=PATH",
  "  penny-state migrate authorize-delete --project-root=PATH --source-manifest=PATH --plan=PATH --deletion-manifest=PATH --approval=PATH --confirmation=MIGRATION_ID:DELETE-ALL-MANAGED-LEGACY",
  "  penny-state migrate delete --project-root=PATH --source-manifest=PATH --plan=PATH --deletion-manifest=PATH --approval=PATH",
  "",
  "State location:",
  "  ${PENNY_STATE_ROOT:-<Pi getAgentDir()>/penny}",
  "",
  "Init/readiness/status never mutate or import retained state; upgrade handles only a recognized active-project schema.",
  "Only explicit migrate phases read named legacy sources.",
].join("\n");

function option(arguments_: readonly string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  const value = arguments_.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
  return value?.trim() || undefined;
}

function requiredAbsoluteOption(arguments_: readonly string[], name: string): string {
  const value = option(arguments_, name);
  if (value === undefined) throw new Error(`--${name}=PATH is required`);
  if (!path.isAbsolute(value)) throw new Error(`--${name} must be an absolute path`);
  return path.normalize(value);
}

function result(
  action: "init" | "readiness" | "status" | "relink",
  binding: ReturnType<typeof initializePennyState>
): StateCommandResult {
  return {
    schema_version: 1,
    action,
    project_id: binding.projectId,
    state_root: binding.state.root,
    project_state_root: binding.paths.root,
    orchestration_database: binding.paths.orchestration.database,
    orchestration_receipt_key: binding.paths.orchestration.receiptKey,
    artifact_manifest_database: binding.paths.artifacts.manifestDatabase,
  };
}

export async function executeStateCommand(
  arguments_: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env
): Promise<StateCommandResult> {
  const [command] = arguments_;
  if (command === undefined || command === "help" || command === "--help" || command === "-h") {
    return { schema_version: 1, action: "help", text: HELP };
  }
  if (command === "init") {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    return result("init", initializePennyState(projectRoot, { env }));
  }
  if (command === "readiness") {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    return result("readiness", resolvePennyRuntimeState(projectRoot, { env }));
  }
  if (command === "status") {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    return result("status", resolvePennyStateStatus(projectRoot, { env }));
  }
  if (command === "artifact-cleanup") {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    if (arguments_.length !== 2) {
      throw new Error("artifact-cleanup accepts only --project-root=PATH and is report only");
    }
    return inspectArtifactCleanup(resolvePennyProjectState(projectRoot, { env }));
  }
  if (command === "artifact-cleanup-check-lock") {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    if (arguments_.length !== 2) {
      throw new Error("artifact-cleanup-check-lock accepts only --project-root=PATH");
    }
    const binding = resolvePennyProjectState(projectRoot, { env });
    return {
      schema_version: 1,
      action: command,
      project_id: binding.projectId,
      status: probeProjectMaintenanceLock(binding),
    };
  }
  if (command === "artifact-cleanup-staged-writes") {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    if (arguments_.length !== 2) {
      throw new Error("artifact-cleanup-staged-writes accepts only --project-root=PATH");
    }
    return sweepStagedArtifactWrites(resolvePennyProjectState(projectRoot, { env }));
  }
  if (command === "artifact-expire-runs") {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    const apply = arguments_.includes("--apply");
    if (arguments_.length !== (apply ? 3 : 2))
      throw new Error("artifact-expire-runs accepts only --project-root=PATH and optional --apply");
    return expireRunArtifacts(resolvePennyProjectState(projectRoot, { env }), apply);
  }
  if (
    command === "artifact-cleanup-apply" ||
    command === "artifact-retirement-cutover" ||
    command === "artifact-release"
  ) {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    const binding = resolvePennyProjectState(projectRoot, { env });
    if (command === "artifact-cleanup-apply") {
      if (arguments_.length !== 2)
        throw new Error("artifact-cleanup-apply accepts only --project-root=PATH");
      return applyArtifactRetirement(binding);
    }
    const confirmation = option(arguments_, "confirm");
    if (command === "artifact-retirement-cutover") {
      if (arguments_.length !== 3 || confirmation !== `${binding.projectId}:COLD-BACKUP-VERIFIED`) {
        throw new Error(
          "artifact retirement cutover requires confirmation of a verified cold backup for this project"
        );
      }
      return cutoverArtifactRetirement(binding);
    }
    const id = option(arguments_, "artifact-id");
    const digest = option(arguments_, "sha256");
    if (
      arguments_.length !== 5 ||
      id === undefined ||
      digest === undefined ||
      confirmation !== `${id}:${digest}:ALL-OWNERS-RELEASED`
    ) {
      throw new Error(
        "artifact release requires an exact ID and digest and confirmation of release by all owners"
      );
    }
    return releaseArtifact(binding, id, digest);
  }
  if (command === "artifact-pin" || command === "artifact-unpin") {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    const artifactId = option(arguments_, "artifact-id");
    if (
      arguments_.length !== 3 ||
      artifactId === undefined ||
      !/^art_[a-f0-9]{64}$/u.test(artifactId)
    ) {
      throw new Error(`${command} requires --project-root=PATH and one exact --artifact-id=ID`);
    }
    const binding = resolvePennyProjectState(projectRoot, { env });
    using _access = acquireProjectStateAccess(binding);
    resolvePennyRuntimeState(projectRoot, { env });
    const pinned = command === "artifact-pin";
    if (pinned) {
      using store = ArtifactStore.openExisting(binding.paths.artifacts.root, {
        projectId: binding.projectId,
      });
      if (store.refById(artifactId) === undefined)
        throw new Error("pin requires an existing exact manifest reference");
    }
    using checkpointer = Checkpointer.openExisting(
      binding.paths.orchestration.database,
      undefined,
      { projectId: binding.projectId }
    );
    const changed = checkpointer.setOperatorArtifactPin(artifactId, pinned);
    return {
      schema_version: 1,
      action: command,
      project_id: binding.projectId,
      artifact_id: artifactId,
      changed,
    };
  }
  if (command === "upgrade") {
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    const backupDirectory = requiredAbsoluteOption(arguments_, "backup-dir");
    const upgraded = await upgradePennyState({
      projectRoot,
      backupDirectory,
      rootOptions: { env },
    });
    return {
      schema_version: 1,
      action: "upgrade",
      project_id: upgraded.projectId,
      source_schema_version: upgraded.sourceVersion,
      target_schema_version: upgraded.targetVersion,
      changed: upgraded.changed,
      backup_root: upgraded.backupRoot,
      backup_database: upgraded.backupDatabase,
    };
  }
  if (command === "migrate") {
    const phase = arguments_[1];
    const projectRoot = requiredAbsoluteOption(arguments_, "project-root");
    if (phase === "plan") {
      const sourceManifestPath = requiredAbsoluteOption(arguments_, "source-manifest");
      const output = requiredAbsoluteOption(arguments_, "output");
      const plan = createStateMigrationPlan({
        projectRoot,
        sourceManifestPath,
        outputPath: output,
        rootOptions: { env },
      });
      return {
        schema_version: 1,
        action: "migrate-plan",
        migration_id: plan.migration_id,
        project_id: plan.target_project_id,
        plan_sha256: plan.plan_sha256,
        output,
      };
    }
    const planPath = requiredAbsoluteOption(arguments_, "plan");
    if (phase === "apply") {
      const sourceManifestPath = requiredAbsoluteOption(arguments_, "source-manifest");
      const migrated = await applyStateMigration({
        projectRoot,
        sourceManifestPath,
        planPath,
        rootOptions: { env },
      });
      return {
        schema_version: 1,
        action: "migrate-apply",
        migration_id: migrated.migration_id,
        project_id: migrated.project_id,
        plan_sha256: migrated.plan_sha256,
        phase: migrated.phase,
        completed_stores: migrated.completed_stores,
      };
    }
    if (phase === "verify") {
      const verified = await verifyStateMigration({ projectRoot, planPath, rootOptions: { env } });
      return {
        schema_version: 1,
        action: "migrate-verify",
        migration_id: verified.migration_id,
        project_id: verified.project_id,
        plan_sha256: verified.plan_sha256,
        phase: verified.phase,
        completed_stores: verified.completed_stores,
        semantic_verification: verified.semantic_verification,
      };
    }
    if (phase === "finalize") {
      const finalized = await finalizeStateMigration({
        projectRoot,
        planPath,
        rootOptions: { env },
      });
      return {
        schema_version: 1,
        action: "migrate-finalize",
        migration_id: finalized.migration_id,
        project_id: finalized.project_id,
        plan_sha256: finalized.plan_sha256,
        phase: finalized.phase,
        completed_stores: finalized.completed_stores,
      };
    }
    if (phase === "authorize-delete") {
      const sourceManifestPath = requiredAbsoluteOption(arguments_, "source-manifest");
      const deletionManifestPath = requiredAbsoluteOption(arguments_, "deletion-manifest");
      const approvalPath = requiredAbsoluteOption(arguments_, "approval");
      const confirmation = option(arguments_, "confirmation");
      if (confirmation === undefined) throw new Error("--confirmation=VALUE is required");
      const approval = await prepareStateMigrationDeletion({
        projectRoot,
        sourceManifestPath,
        planPath,
        deletionManifestPath,
        approvalPath,
        confirmation,
        rootOptions: { env },
      });
      return {
        schema_version: 1,
        action: "migrate-authorize-delete",
        migration_id: approval.migration_id,
        project_id: approval.project_id,
        plan_sha256: approval.plan_sha256,
        output: approvalPath,
      };
    }
    if (phase === "delete") {
      const sourceManifestPath = requiredAbsoluteOption(arguments_, "source-manifest");
      const deletionManifestPath = requiredAbsoluteOption(arguments_, "deletion-manifest");
      const approvalPath = requiredAbsoluteOption(arguments_, "approval");
      const approval = await deleteStateMigrationLegacy({
        projectRoot,
        sourceManifestPath,
        planPath,
        deletionManifestPath,
        approvalPath,
        rootOptions: { env },
      });
      return {
        schema_version: 1,
        action: "migrate-delete",
        migration_id: approval.migration_id,
        project_id: approval.project_id,
        plan_sha256: approval.plan_sha256,
        deleted_entries: approval.completed_entry_ids,
      };
    }
    throw new Error(
      "unknown migrate phase; expected plan, apply, verify, finalize, authorize-delete, or delete"
    );
  }
  if (command === "relink") {
    const projectId = option(arguments_, "project-id");
    if (projectId === undefined) throw new Error("--project-id=ID is required");
    const currentRoot = requiredAbsoluteOption(arguments_, "current-project-root");
    const replacementRoot = requiredAbsoluteOption(arguments_, "replacement-project-root");
    return result("relink", relinkPennyProject(projectId, currentRoot, replacementRoot, { env }));
  }
  throw new Error(`unknown penny-state command: ${command}`);
}
