import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect } from "vitest";
import { Type } from "typebox";

import { ArtifactStore } from "../../dist/artifact-store.js";
import { canonicalJson, sha256 } from "../../dist/canonical-json.js";
import { Checkpointer } from "../../dist/checkpointer.js";
import { type JsonValue, type RunIdentity } from "../../dist/contracts.js";
import { OrchestrationEngine } from "../../dist/engine.js";
import { SqliteImagegenActivationController } from "../../dist/imagegen/activation.js";
import {
  GENERATED_IMAGE_CONTRACT,
  IMAGE_GENERATION_OPERATION_RECEIPT_CONTRACT,
  IMAGE_VALIDATION_RECEIPT_CONTRACT,
} from "../../dist/imagegen/operation-owner.js";
import {
  COMFY_IMAGEGEN_READINESS_ADAPTER_ID,
  IMAGEGEN_READINESS_RECEIPT_CONTRACT,
} from "../../dist/imagegen/readiness-operation.js";
import {
  IMAGEGEN_EXPORT_ADAPTER_ID,
  ImagegenExportOperationAdapter,
} from "../../dist/imagegen/export-operation.js";
import { StaticImagegenExportRegistry } from "../../dist/imagegen/export-registry.js";
import { StaticImagegenProfileRegistry } from "../../dist/imagegen/profile-registry.js";
import { SqliteImagegenStorageAdmission } from "../../dist/imagegen/storage-admission.js";
import type {
  HostOperationAdapterV1,
  HostOperationDispositionV1,
} from "../../dist/host-operations/contracts.js";
import { HostOperationLeaseAuthority } from "../../dist/host-operations/lease-authority.js";
import {
  HostOperationRuntimeOwner,
  HostOperationSimulatedCrashError,
} from "../../dist/host-operations/owner.js";
import { encodeCanonicalPng } from "../../dist/png-media.js";
import { IMAGEGEN_PLAYBOOK_REGISTRATION } from "../../dist/playbooks/imagegen.js";
import {
  ImageCandidateRevisionV1Schema,
  validateImageGenerationOperationRequest,
  validateImageSubmittedGraph,
  validateImagegenReadinessRequest,
} from "../../dist/skill-contracts/imagegen.js";
import { validateSkillSchema } from "../../dist/skill-contracts/common.js";
import {
  corruptImagegenReview,
  imagegenReviewReports,
  type ReviewCritic,
  type ReviewDefect,
} from "./imagegen-review-fixtures.js";
import { ReceiptAuthority } from "../../dist/receipts.js";
import { ProjectCatalog } from "../../dist/state/catalog.js";
import type { AgentCompletion, AgentInvocation, ModelClient } from "../../dist/model-client.js";
import { OrchestrationRunner, WorkerExecutor } from "../../dist/worker.js";
import { SYNTHETIC_NODE_POLICIES, syntheticProfile } from "./imagegen-fixtures.js";

const roots: string[] = [];
const resources: Array<{ close(): void }> = [];

export function closeLifecycleFixture() {
  for (const resource of resources.splice(0).reverse()) resource.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}

function temporaryRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "penny-imagegen-engine-e2e-"));
  roots.push(root);
  return root;
}

export function completed(): HostOperationDispositionV1 {
  return {
    outcome: "completed",
    remote_disposition: "proven_terminal",
    lease_disposition: "released",
    retryable: false,
    reason_code: null,
  };
}

export function readinessAdapter(): HostOperationAdapterV1 {
  return {
    adapter_id: COMFY_IMAGEGEN_READINESS_ADAPTER_ID,
    inspectRequest: ({ directive }) => ({
      schema_version: 1,
      operation_kind: directive.operation_kind,
      adapter_id: directive.policy_binding.adapter_id,
      backend_binding_id: directive.policy_binding.backend_binding_id,
      backend_key_sha256: directive.policy_binding.backend_key_sha256,
    }),
    run: async (context) => {
      const request = validateImagegenReadinessRequest(
        JSON.parse(Buffer.from(context.request_bytes).toString("utf8"))
      );
      const receipt = {
        schema_id: "penny.imagegen-readiness-receipt.v1",
        schema_version: 1,
        status: "ready",
        profile_id: request.profile_id,
        profile_sha256: request.profile_sha256,
        profile_snapshot_ref: request.profile_snapshot_ref,
        inventory_sha256: "f".repeat(64),
        fallback_disposition: { status: "not_applied" },
      } as const;
      const receiptContent = canonicalJson(receipt);
      context.beginSubmission();
      context.recordFetched({
        schema_version: 1,
        content_sha256: sha256(receiptContent),
        byte_length: Buffer.byteLength(receiptContent, "utf8"),
        item_count: 1,
        poll_count: 1,
      });
      const disposition = completed();
      const persisted = context.persist({
        disposition,
        operation_result: {
          contract: IMAGEGEN_READINESS_RECEIPT_CONTRACT,
          media_type: "application/json",
          content: receiptContent,
        },
      });
      return {
        disposition,
        operation_result_ref: persisted.operation_result_ref,
        output_artifacts: persisted.output_artifacts,
      };
    },
  };
}

export function generationAdapter(
  calls: Array<{ slot: number; revision: number; seed: number }>
): HostOperationAdapterV1 {
  return {
    adapter_id: "imagegen.comfyui-adapter.v1",
    inspectRequest: ({ directive }) => ({
      schema_version: 1,
      operation_kind: directive.operation_kind,
      adapter_id: directive.policy_binding.adapter_id,
      backend_binding_id: directive.policy_binding.backend_binding_id,
      backend_key_sha256: directive.policy_binding.backend_key_sha256,
    }),
    run: async (context) => {
      const request = validateImageGenerationOperationRequest(
        JSON.parse(Buffer.from(context.request_bytes).toString("utf8"))
      );
      const graphInput = context.readInput("submitted_graph");
      const submitted = validateImageSubmittedGraph(
        JSON.parse(Buffer.from(graphInput.bytes).toString("utf8"))
      );
      calls.push({
        slot: request.slot,
        revision: request.revision,
        seed: submitted.effective_seed,
      });
      const png = encodeCanonicalPng({
        width: request.dimensions.width,
        height: request.dimensions.height,
        rgba: Buffer.from([
          0, 80, 180, 255, 0, 100, 200, 255, 20, 110, 210, 255, 40, 120, 220, 255,
        ]),
      });
      const validation = {
        schema_id: "penny.image-validation-receipt.v1",
        schema_version: 1,
        slot: request.slot,
        revision: request.revision,
        status: "valid",
        response_status: 200,
        response_media_type: "image/png",
        raw_sha256: sha256(png),
        raw_byte_length: png.byteLength,
        canonical_sha256: sha256(png),
        canonical_byte_length: png.byteLength,
        dimensions: request.dimensions,
        decoder: "penny.png-media.v1",
        reason_code: null,
      } as const;
      const receipt = {
        schema_id: "penny.image-generation-operation-receipt.v1",
        schema_version: 1,
        run_id: request.run_id,
        reservation_id: request.reservation_id,
        profile_sha256: request.profile_sha256,
        submitted_graph_ref: request.submitted_graph_ref,
        slot: request.slot,
        revision: request.revision,
        effective_seed: submitted.effective_seed,
        status: "persisted",
        prompt_id_sha256: sha256("provider-free-prompt"),
        poll_count: 1,
        validation,
        storage_commit_id: "provider-free-storage-commit",
      } as const;
      context.beginSubmission();
      context.recordRemoteAccepted("provider-free-prompt");
      context.recordFetched({
        schema_version: 1,
        content_sha256: sha256(png),
        byte_length: png.byteLength,
        item_count: 1,
        poll_count: 1,
      });
      const disposition = completed();
      const persisted = context.persist({
        disposition,
        operation_result: {
          contract: IMAGE_GENERATION_OPERATION_RECEIPT_CONTRACT,
          media_type: "application/json",
          content: canonicalJson(receipt),
        },
        outputs: [
          {
            contract: IMAGE_VALIDATION_RECEIPT_CONTRACT,
            media_type: "application/json",
            content: canonicalJson(validation),
          },
          { contract: GENERATED_IMAGE_CONTRACT, media_type: "image/png", content: png },
        ],
      });
      return {
        disposition,
        operation_result_ref: persisted.operation_result_ref,
        output_artifacts: persisted.output_artifacts,
      };
    },
  };
}

export class ImagegenModelClient implements ModelClient {
  readonly states: string[] = [];
  readonly reviews: Array<{
    critic: string;
    epoch: number;
    candidates: ReturnType<typeof imagegenReviewReports>["validity"]["candidates"];
  }> = [];

  constructor(private readonly options: ScenarioOptions) {}

  async runAgent(invocation: AgentInvocation): Promise<AgentCompletion> {
    this.states.push(invocation.stateId);
    if (invocation.stateId === "framing") {
      const details = {
        complete: true,
        needs_clarification: false,
        clarifying_questions: [],
        frame: {
          schema_id: "penny.image-frame.v1",
          schema_version: 1,
          brief: "A calm wordless geometric composition in blue.",
          hard_requirements: ["wordless", "blue geometric forms"],
          material_ambiguities: [],
        },
      };
      return {
        text: `provider-free frame\nSUMMARY:${canonicalJson({ confidence: "CERTAIN", ...details })}`,
        confidence: "CERTAIN",
        details,
      };
    }
    if (invocation.stateId === "composing" || invocation.stateId === "adjusting_prompt") {
      const details = {
        complete: true,
        ...(invocation.stateId === "composing"
          ? { needs_clarification: false, clarifying_questions: [] }
          : {}),
        prompt_plan: {
          schema_id: "penny.image-prompt-plan.v1",
          schema_version: 1,
          positive_prompt: "calm blue geometric forms",
          negative_prompt: "text, letters, words, captions, watermark, typography",
          raw_prompt_preserved: true,
          strategy_delta:
            invocation.stateId === "adjusting_prompt" ? "Correct the current visual gap" : null,
        },
      };
      return {
        text: `provider-free prompt plan\nSUMMARY:${canonicalJson({ confidence: "CERTAIN", ...details })}`,
        confidence: "CERTAIN",
        details,
      };
    }
    if (invocation.stateId === "critiquing_candidates") {
      expect(invocation.task).toContain(
        "be listed exactly once in that candidate's finding_ids, including nonblocking findings"
      );
      const projected = invocation.task.match(
        /MECHANICALLY_PROJECTED_CURRENT_CANDIDATES:([^\n]+)/u
      );
      const epochMatch = invocation.task.match(/review_epoch=(\d+)/u);
      if (projected?.[1] === undefined || epochMatch?.[1] === undefined)
        throw new Error("critic lacks current projection");
      const candidates = validateSkillSchema(
        Type.Array(ImageCandidateRevisionV1Schema),
        JSON.parse(projected[1]),
        "fixture current candidates"
      );
      const epoch = Number(epochMatch[1]);
      expect(
        invocation.inputArtifacts
          .filter((ref) => ref.kind === "generated-image")
          .map((ref) => ref.artifact_id)
          .sort()
      ).toEqual(candidates.map((candidate) => candidate.image_artifact_id).sort());
      let reports = imagegenReviewReports(
        candidates,
        epoch,
        epoch === 1 && this.options.repairCritic !== undefined
          ? { critic: this.options.repairCritic, slot: candidates.length - 1 }
          : undefined
      );
      if (this.options.nonblocking === true) {
        const patch = {
          candidates: candidates.map((candidate) => ({
            candidate,
            approved: true,
            finding_ids: [`advisory-${candidate.slot}`],
          })),
          findings: candidates.map((candidate) => ({
            finding_id: `advisory-${candidate.slot}`,
            slot: candidate.slot,
            revision: candidate.revision,
            code: "aesthetic_note",
            detail: "Optional contrast refinement",
            blocking: false,
          })),
        };
        reports = {
          validity: { ...reports.validity, ...patch },
          quality: { ...reports.quality, ...patch },
        };
      }
      if (this.options.defect !== undefined && epoch === (this.options.defectEpoch ?? 1))
        reports = corruptImagegenReview(
          reports,
          this.options.defect.critic,
          this.options.defect.kind
        );
      const report = invocation.agent === "vera" ? reports.validity : reports.quality;
      this.reviews.push({ critic: invocation.agent, epoch, candidates: report.candidates });
      const details = { complete: true, report };
      return {
        text: `Provider-free review\nSUMMARY:${canonicalJson({ confidence: "CERTAIN", ...details })}`,
        confidence: "CERTAIN",
        details,
      };
    }
    throw new Error(`unexpected imagegen worker state '${invocation.stateId}'`);
  }
}

export interface ScenarioOptions {
  readonly readiness?: HostOperationAdapterV1;
  readonly generation?: HostOperationAdapterV1;
  readonly fault?: ConstructorParameters<typeof HostOperationRuntimeOwner>[0]["fault"];
  readonly maxRunStorageBytes?: number;
  readonly count?: number;
  readonly nonblocking?: boolean;
  readonly interruptOnGeneration?: number;
  readonly export?: boolean;
  readonly repairCritic?: ReviewCritic;
  readonly defect?: { critic: ReviewCritic; kind: ReviewDefect };
  readonly defectEpoch?: number;
}

export function lifecycleFixture(options: ScenarioOptions = {}) {
  const root = temporaryRoot();
  const stateRoot = path.join(root, "state");
  mkdirSync(stateRoot, { mode: 0o700 });
  const catalog = new ProjectCatalog(stateRoot, { create: true });
  const projectId = catalog.registerProject(root).projectId;
  catalog.close();
  const artifacts = ArtifactStore.provision(path.join(root, "artifacts"), { projectId });
  const checkpointer = Checkpointer.provision(path.join(root, "orchestration.db"), undefined, {
    projectId,
  });
  resources.push(artifacts, checkpointer);
  const profile = syntheticProfile({
    port: 8188,
    max_run_storage_bytes: options.maxRunStorageBytes ?? 64 * 1024 * 1024,
  });
  const profiles = new StaticImagegenProfileRegistry({
    profiles: [profile],
    approved_profile_sha256_by_id: new Map([[profile.profile_id, profile.profile_sha256]]),
    node_class_policies: SYNTHETIC_NODE_POLICIES,
    default_profile_id: profile.profile_id,
  });
  const storage = new SqliteImagegenStorageAdmission({
    directory: path.join(root, "storage"),
    ceiling_bytes: 128 * 1024 * 1024,
    warning_threshold_bytes: 96 * 1024 * 1024,
  });
  resources.push(storage);
  const exportRoot = path.join(root, "exports");
  mkdirSync(exportRoot, { mode: 0o700 });
  const exports = new StaticImagegenExportRegistry([
    {
      destination_id: "provider-free-destination",
      root: exportRoot,
      max_files: 16,
      max_bytes: 128 * 1024 * 1024,
    },
  ]);
  const providers = {
    profiles,
    storage,
    exports,
    activation: new SqliteImagegenActivationController({
      directory: path.join(root, "activation"),
      mode: "enabled",
    }),
  };
  resources.push(providers.activation);
  const engine = new OrchestrationEngine(checkpointer, {
    projectRoot: root,
    maxSteps: 64,
    receiptAuthority: ReceiptAuthority.provision(path.join(root, "receipt.key")),
    artifactRevisions: artifacts,
    artifactStore: artifacts,
    artifactReader: artifacts,
    playbookRegistration: IMAGEGEN_PLAYBOOK_REGISTRATION,
    imagegen: providers,
  });
  const leases = new HostOperationLeaseAuthority(stateRoot);
  resources.push(leases);
  const calls: Array<{ slot: number; revision: number; seed: number }> = [];
  const hostOperations = new HostOperationRuntimeOwner({
    projectId,
    checkpointer,
    artifacts,
    leaseAuthority: leases,
    fault:
      options.fault ??
      ((point, kind) => {
        if (
          kind === "imagegen.comfyui-generate.v1" &&
          point === "after_raw_artifacts" &&
          calls.length === options.interruptOnGeneration
        )
          throw new HostOperationSimulatedCrashError(point);
      }),
    adapters: new Map([
      [COMFY_IMAGEGEN_READINESS_ADAPTER_ID, options.readiness ?? readinessAdapter()],
      ["imagegen.comfyui-adapter.v1", options.generation ?? generationAdapter(calls)],
      [IMAGEGEN_EXPORT_ADAPTER_ID, new ImagegenExportOperationAdapter(exports)],
    ]),
  });
  const model = new ImagegenModelClient(options);
  const workers = new WorkerExecutor(model, artifacts, {
    projectRoot: root,
    parallelConcurrency: 2,
    registration: IMAGEGEN_PLAYBOOK_REGISTRATION,
  });
  const runner = new OrchestrationRunner(engine, workers, undefined, hostOperations);
  const identity: RunIdentity = {
    schema_version: 2,
    run_id: "run-imagegen-real-engine",
    session_id: "session-imagegen-real-engine",
    playbook: "imagegen",
    engine_owner: "typescript",
  };
  const constraints: Record<string, JsonValue> = {
    schema_version: 1,
    profile_id: profile.profile_id,
    ...(options.count === undefined ? {} : { count: options.count }),
    seed: 42,
    max_revision_rounds: 1,
    raw_prompt: "calm blue geometric forms",
    dimensions: { width: 2, height: 2 },
    export:
      options.export === true
        ? {
            destination_id: "provider-free-destination",
            directory_name: "run-output",
          }
        : null,
  };
  const start = () =>
    engine.handle({
      schema_version: 2,
      action: "start",
      identity,
      goal: "Create a calm wordless blue geometric image",
      constraints,
      project_root: root,
      trust_profile: "hardened-untrusted",
    });
  return {
    root,
    stateRoot,
    projectId,
    artifacts,
    checkpointer,
    providers,
    leases,
    engine,
    runner,
    hostOperations,
    calls,
    model,
    identity,
    start,
    exportRoot,
    constraints,
    profile,
    workers,
  };
}

export function reopenLifecycleFixture(
  active: ReturnType<typeof lifecycleFixture>,
  generation?: HostOperationAdapterV1
) {
  for (const resource of [
    active.artifacts,
    active.checkpointer,
    active.leases,
    active.providers.storage,
  ]) {
    resources.splice(resources.indexOf(resource), 1);
    resource.close();
  }
  const artifacts = ArtifactStore.openExisting(path.join(active.root, "artifacts"), {
    projectId: active.projectId,
  });
  const checkpointer = Checkpointer.openExisting(
    path.join(active.root, "orchestration.db"),
    undefined,
    { projectId: active.projectId }
  );
  const leases = new HostOperationLeaseAuthority(active.stateRoot);
  const storage = new SqliteImagegenStorageAdmission({
    directory: path.join(active.root, "storage"),
    ceiling_bytes: 128 * 1024 * 1024,
    warning_threshold_bytes: 96 * 1024 * 1024,
    mode: "existing",
  });
  active.providers.storage = storage;
  resources.push(artifacts, checkpointer, leases, storage);
  const engine = new OrchestrationEngine(checkpointer, {
    projectRoot: active.root,
    maxSteps: 64,
    receiptAuthority: ReceiptAuthority.provision(path.join(active.root, "receipt.key")),
    artifactRevisions: artifacts,
    artifactStore: artifacts,
    artifactReader: artifacts,
    playbookRegistration: IMAGEGEN_PLAYBOOK_REGISTRATION,
    imagegen: active.providers,
  });
  const hostOperations = new HostOperationRuntimeOwner({
    projectId: active.projectId,
    checkpointer,
    artifacts,
    leaseAuthority: leases,
    adapters: new Map([
      [COMFY_IMAGEGEN_READINESS_ADAPTER_ID, readinessAdapter()],
      ["imagegen.comfyui-adapter.v1", generation ?? generationAdapter(active.calls)],
    ]),
  });
  const workers = new WorkerExecutor(active.model, artifacts, {
    projectRoot: active.root,
    parallelConcurrency: 2,
    registration: IMAGEGEN_PLAYBOOK_REGISTRATION,
  });
  const runner = new OrchestrationRunner(engine, workers, undefined, hostOperations);
  return { ...active, artifacts, checkpointer, leases, engine, hostOperations, workers, runner };
}
