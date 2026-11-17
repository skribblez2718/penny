import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { Type } from "typebox";

import { ArtifactStore } from "../dist/artifact-store.js";
import { canonicalJson, sha256 } from "../dist/canonical-json.js";
import { Checkpointer } from "../dist/checkpointer.js";
import {
  ArtifactRefSchema,
  JsonValueSchema,
  validateContract,
  type ArtifactRef,
  type JsonValue,
  type RunIdentity,
} from "../dist/contracts.js";
import { OrchestrationEngine } from "../dist/engine.js";
import { SqliteImagegenActivationController } from "../dist/imagegen/activation.js";
import {
  GENERATED_IMAGE_CONTRACT,
  IMAGE_GENERATION_OPERATION_RECEIPT_CONTRACT,
  IMAGE_VALIDATION_RECEIPT_CONTRACT,
} from "../dist/imagegen/operation-owner.js";
import {
  COMFY_IMAGEGEN_READINESS_ADAPTER_ID,
  IMAGEGEN_READINESS_RECEIPT_CONTRACT,
} from "../dist/imagegen/readiness-operation.js";
import {
  IMAGEGEN_EXPORT_ADAPTER_ID,
  ImagegenExportOperationAdapter,
} from "../dist/imagegen/export-operation.js";
import { StaticImagegenExportRegistry } from "../dist/imagegen/export-registry.js";
import { StaticImagegenProfileRegistry } from "../dist/imagegen/profile-registry.js";
import { validateImageSlotLedger } from "../dist/imagegen/slot-ledger.js";
import { SqliteImagegenStorageAdmission } from "../dist/imagegen/storage-admission.js";
import type {
  HostOperationAdapterV1,
  HostOperationDispositionV1,
} from "../dist/host-operations/contracts.js";
import { HostOperationLeaseAuthority } from "../dist/host-operations/lease-authority.js";
import {
  HostOperationRuntimeOwner,
  HostOperationSimulatedCrashError,
} from "../dist/host-operations/owner.js";
import { encodeCanonicalPng } from "../dist/png-media.js";
import {
  evaluateImagegenCurrentReviewedProductDod,
  IMAGEGEN_PLAYBOOK_REGISTRATION,
} from "../dist/playbooks/imagegen.js";
import {
  ImageCandidateRevisionV1Schema,
  ImageValidityReportV1Schema,
  ImageQualityReportV1Schema,
  ImagegenManifestV1Schema,
  ImageProductEnvelopeV1Schema,
  validateImageSelectionReceipt,
  validateImageGenerationOperationRequest,
  validateImageSubmittedGraph,
  validateImagegenReadinessRequest,
} from "../dist/skill-contracts/imagegen.js";
import { validateSkillSchema } from "../dist/skill-contracts/common.js";
import {
  corruptImagegenReview,
  imagegenReviewReports,
  type ReviewCritic,
  type ReviewDefect,
} from "./helpers/imagegen-review-fixtures.js";
import { ReceiptAuthority } from "../dist/receipts.js";
import { ProjectCatalog } from "../dist/state/catalog.js";
import type { AgentCompletion, AgentInvocation, ModelClient } from "../dist/model-client.js";
import { OrchestrationRunner, WorkerExecutor } from "../dist/worker.js";
import { SYNTHETIC_NODE_POLICIES, syntheticProfile } from "./helpers/imagegen-fixtures.js";

const roots: string[] = [];
const resources: Array<{ close(): void }> = [];

afterEach(() => {
  for (const resource of resources.splice(0).reverse()) resource.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function temporaryRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "penny-imagegen-engine-e2e-"));
  roots.push(root);
  return root;
}

function completed(): HostOperationDispositionV1 {
  return {
    outcome: "completed",
    remote_disposition: "proven_terminal",
    lease_disposition: "released",
    retryable: false,
    reason_code: null,
  };
}

function readinessAdapter(): HostOperationAdapterV1 {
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

function generationAdapter(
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

class ImagegenModelClient implements ModelClient {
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

interface ScenarioOptions {
  readonly count?: number;
  readonly nonblocking?: boolean;
  readonly interruptOnGeneration?: number;
  readonly export?: boolean;
  readonly repairCritic?: ReviewCritic;
  readonly defect?: { critic: ReviewCritic; kind: ReviewDefect };
  readonly defectEpoch?: number;
}

function fixture(options: ScenarioOptions = {}) {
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
  const profile = syntheticProfile({ port: 8188, max_run_storage_bytes: 64 * 1024 * 1024 });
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
      max_bytes: 8 * 1024 * 1024,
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
    fault: (point, kind) => {
      if (
        kind === "imagegen.comfyui-generate.v1" &&
        point === "after_raw_artifacts" &&
        calls.length === options.interruptOnGeneration
      )
        throw new HostOperationSimulatedCrashError(point);
    },
    adapters: new Map([
      [COMFY_IMAGEGEN_READINESS_ADAPTER_ID, readinessAdapter()],
      ["imagegen.comfyui-adapter.v1", generationAdapter(calls)],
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
  };
}

/** Re-seal a self-consistent exact graph so the DoD must reject semantics, not a broken digest. */
function resealReviewGraph(
  active: ReturnType<typeof fixture>,
  critic: ReviewCritic,
  defect: ReviewDefect | null,
  lineageDefect?:
    | "manifest_epoch"
    | "selection_epoch"
    | "validity_source"
    | "ranking_source"
    | "unselected_slot_review"
) {
  const context = active.checkpointer.loadRun(active.identity);
  const state = context.playbookData;
  const stateRef = (key: string) => validateContract(ArtifactRefSchema, state[key], key);
  const parse = (ref: ArtifactRef): unknown =>
    JSON.parse(active.artifacts.readById(ref.artifact_id).toString("utf8"));
  const seal = (ref: ArtifactRef, value: unknown) =>
    active.artifacts.persist({
      metadata: {
        ...active.artifacts.metadata(ref),
        operation_id:
          ref.operation_id + ":negative:" + critic + ":" + (defect ?? lineageDefect ?? "control"),
        version: 1,
        parent_ref: null,
      },
      content: canonicalJson(value),
    });
  const validityRef = stateRef("vera_report_ref"),
    qualityRef = stateRef("carren_report_ref");
  const original = {
    validity: validateSkillSchema(ImageValidityReportV1Schema, parse(validityRef), "validity"),
    quality: validateSkillSchema(ImageQualityReportV1Schema, parse(qualityRef), "quality"),
  };
  const reports = defect === null ? original : corruptImagegenReview(original, critic, defect);
  const changed = new Map<string, ArtifactRef>();
  const vera = critic === "vera" ? seal(validityRef, reports.validity) : validityRef;
  const carren = critic === "carren" ? seal(qualityRef, reports.quality) : qualityRef;
  changed.set(validityRef.artifact_id, vera);
  changed.set(qualityRef.artifact_id, carren);
  const oldLedger = stateRef("ledger_ref");
  const ledger = validateImageSlotLedger(parse(oldLedger));
  const revisedLedger = {
    ...ledger,
    slots: ledger.slots.map((slot) => ({
      ...slot,
      vera_report_ref:
        lineageDefect === "unselected_slot_review" && slot.slot === 0 ? qualityRef : vera,
      carren_report_ref: carren,
    })),
  };
  const ledgerRef = seal(oldLedger, revisedLedger);
  changed.set(oldLedger.artifact_id, ledgerRef);
  const oldSelection = stateRef("selection_receipt_ref");
  const selection = validateImageSelectionReceipt(parse(oldSelection));
  const selectionRef = seal(oldSelection, {
    ...selection,
    review_epoch: selection.review_epoch + (lineageDefect === "selection_epoch" ? 1 : 0),
    validity_source_ref: lineageDefect === "validity_source" ? qualityRef : vera,
    ranking_source_ref: lineageDefect === "ranking_source" ? validityRef : carren,
  });
  changed.set(oldSelection.artifact_id, selectionRef);
  const oldManifest = stateRef("manifest_ref");
  const manifest = validateSkillSchema(ImagegenManifestV1Schema, parse(oldManifest), "manifest");
  const manifestRef = seal(oldManifest, {
    ...manifest,
    review_epoch: manifest.review_epoch + (lineageDefect === "manifest_epoch" ? 1 : 0),
    ledger_ref: ledgerRef,
    selection_receipt_ref: selectionRef,
    lineage_refs: manifest.lineage_refs.map((ref) => changed.get(ref.artifact_id) ?? ref),
  });
  const oldEnvelope = stateRef("envelope_ref");
  const envelope = validateSkillSchema(
    ImageProductEnvelopeV1Schema,
    parse(oldEnvelope),
    "envelope"
  );
  const envelopeRef = seal(oldEnvelope, {
    ...envelope,
    manifest_ref: manifestRef,
    ledger_ref: ledgerRef,
    selection_receipt_ref: selectionRef,
  });
  const patch = {
    vera_report_ref: vera,
    carren_report_ref: carren,
    ledger_ref: ledgerRef,
    ledger: revisedLedger,
    selection_receipt_ref: selectionRef,
    manifest_ref: manifestRef,
    envelope_ref: envelopeRef,
    review_validity: reports.validity,
    review_quality: reports.quality,
  };
  for (const [key, value] of Object.entries(patch))
    state[key] = validateContract(JsonValueSchema, value, key);
  const image = stateRef("selected_image_ref");
  return {
    artifactReader: active.artifacts,
    context,
    originState: "admitting_product",
    latestProduct: {
      selector: "terminal_artifact" as const,
      schema_id: "penny.generated-image.v1",
      product_schema_version: 1,
      product_id: image.artifact_id,
      sha256: image.content_digest,
    },
  };
}

describe("imagegen real engine provider-free path", () => {
  it("runs readiness, serial generation, parallel visual critics, atomic export, and completion admission", async () => {
    const { runner, start, model, exportRoot, checkpointer, identity } = fixture({
      count: 1,
      export: true,
    });
    const terminal = await runner.runUntilBoundary(start());
    expect(terminal).toMatchObject({ action: "complete", status: "complete", met: true });
    expect(model.states).toEqual([
      "framing",
      "composing",
      "critiquing_candidates",
      "critiquing_candidates",
    ]);
    if (terminal.action !== "complete") throw new Error("expected imagegen completion");
    const selectedImageRef = terminal.artifacts.find((ref) => ref.kind === "generated-image");
    if (selectedImageRef === undefined) throw new Error("expected generated image artifact");
    expect(terminal.result.output_artifact_ref).toEqual(selectedImageRef);
    expect(terminal.artifacts.some((ref) => ref.kind === "imagegen-manifest")).toBe(true);
    expect(terminal.artifacts.some((ref) => ref.kind === "imagegen-export-receipt")).toBe(true);
    expect(readdirSync(path.join(exportRoot, "run-output")).sort()).toEqual([
      "candidate-0.png",
      "manifest.json",
      "selected.png",
    ]);
    expect(checkpointer.completionAdmission(identity.run_id)?.origin_state).toBe(
      "admitting_product"
    );
  });
  it.each([2, undefined, 10])(
    "completes coexisting exact candidate outputs for count=%s",
    async (count) => {
      const active = fixture(count === undefined ? {} : { count });
      const terminal = await active.runner.runUntilBoundary(active.start());
      if (terminal.action !== "complete")
        throw new Error(
          JSON.stringify({ terminal, states: active.model.states, calls: active.calls })
        );
      const expectedCount = count ?? 3;
      expect(active.calls).toEqual(
        Array.from({ length: expectedCount }, (_, slot) => ({ slot, revision: 0, seed: 42 + slot }))
      );
      const ledgerRef = terminal.artifacts.find((ref) => ref.kind === "image-slot-ledger");
      if (ledgerRef === undefined) throw new Error("missing ledger");
      const ledger = validateImageSlotLedger(
        JSON.parse(active.artifacts.readById(ledgerRef.artifact_id).toString("utf8"))
      );
      expect(ledger.count).toBe(expectedCount);
      expect(new Set(ledger.slots.map((slot) => slot.image_ref?.artifact_id)).size).toBe(
        expectedCount
      );
      for (const slot of ledger.slots) {
        expect(slot.state).toBe("accepted");
        expect(slot.revision).toBe(0);
        expect(slot.effective_seed).toBe(42 + slot.slot);
        if (
          slot.submitted_graph_ref === null ||
          slot.image_ref === null ||
          slot.operation_receipt_ref === null ||
          slot.validation_receipt_ref === null
        )
          throw new Error("missing current slot evidence");
        const graph = validateImageSubmittedGraph(
          JSON.parse(
            active.artifacts.readById(slot.submitted_graph_ref.artifact_id).toString("utf8")
          )
        );
        expect(graph).toMatchObject({
          slot: slot.slot,
          revision: 0,
          effective_seed: slot.effective_seed,
        });
        for (const ref of [
          slot.image_ref,
          slot.operation_receipt_ref,
          slot.validation_receipt_ref,
        ]) {
          expect(active.artifacts.refById(ref.artifact_id)).toEqual(ref);
          expect(
            active.artifacts.selected(ref.run_id, ref.phase, ref.branch_id, ref.kind)
          ).toBeUndefined();
        }
      }
      expect(
        active.model.reviews
          .map((review) => [review.critic, review.epoch, review.candidates.length])
          .sort()
      ).toEqual([
        ["carren", 1, expectedCount],
        ["vera", 1, expectedCount],
      ]);
      expect(terminal.result.output_artifact_ref).toEqual(ledger.slots.at(-1)?.image_ref);
    }
  );

  it.each([
    { count: 1, critic: "vera" },
    { count: 2, critic: "vera" },
    { count: 2, critic: "carren" },
  ] as const)(
    "selectively repairs count=$count for $critic and reviews epoch 2",
    async ({ count, critic }) => {
      const active = fixture({ count, repairCritic: critic });
      const terminal = await active.runner.runUntilBoundary(active.start());
      expect(terminal.action).toBe("complete");
      expect(active.calls).toEqual([
        ...Array.from({ length: count }, (_, slot) => ({ slot, revision: 0, seed: 42 + slot })),
        { slot: count - 1, revision: 1, seed: 42 + count - 1 },
      ]);
      const first = active.model.reviews.find(
        (review) => review.critic === "vera" && review.epoch === 1
      );
      const second = active.model.reviews.find(
        (review) => review.critic === "vera" && review.epoch === 2
      );
      if (first === undefined || second === undefined) throw new Error("missing review epochs");
      expect(active.model.reviews.map((review) => [review.critic, review.epoch]).sort()).toEqual([
        ["carren", 1],
        ["carren", 2],
        ["vera", 1],
        ["vera", 2],
      ]);
      expect(second.candidates.slice(0, -1)).toEqual(first.candidates.slice(0, -1));
      expect(second.candidates.at(-1)?.candidate.revision).toBe(1);
      expect(second.candidates.at(-1)?.candidate.image_artifact_id).not.toBe(
        first.candidates.at(-1)?.candidate.image_artifact_id
      );
      for (const kind of ["image-validity-report", "image-quality-report"]) {
        const current = active.artifacts.selected(
          active.identity.run_id,
          "critiquing_candidates",
          null,
          kind
        );
        if (current === undefined) throw new Error("missing normalized review selection");
        expect(current.version).toBe(2);
        const parent = active.artifacts.metadata(current).parent_ref;
        expect(parent?.version).toBe(1);
        expect(parent?.operation_id).toBe(current.operation_id);
        expect(
          active.artifacts
            .metadata(current)
            .upstream_refs.some(
              (ref) =>
                ref.branch_id === (kind === "image-validity-report" ? "vera" : "carren") &&
                ref.version === 2
            )
        ).toBe(true);
      }
      const graph = active.artifacts.refFor(
        active.identity.run_id,
        "preparing_generation",
        null,
        "image-submitted-graph",
        `imagegen-graph-slot-${count - 1}`,
        2
      );
      if (graph === null) throw new Error("missing repaired graph");
      expect(active.artifacts.metadata(graph).parent_ref?.version).toBe(1);
    }
  );

  it.each(
    (["vera", "carren"] as const).flatMap((critic) =>
      (
        [
          "orphan_blocking",
          "orphan_nonblocking",
          "wrong_slot",
          "stale_finding",
          "stale_candidate",
          "contradictory_approval",
          "unknown_finding",
          "stale_epoch",
        ] as const
      ).map((kind) => ({ critic, kind }))
    )
  )("refuses $critic $kind before completion admission", async (defect) => {
    const active = fixture({ count: 2, defect });
    await expect(active.runner.runUntilBoundary(active.start())).rejects.toThrow(
      /finding|approval|candidate set|epoch/u
    );
    expect(active.checkpointer.completionAdmission(active.identity.run_id)).toBeUndefined();
    expect(active.model.states.includes("adjusting_prompt")).toBe(false);
  });

  it.each(["vera", "carren"] as const)(
    "refuses %s findings bound to an earlier repaired revision",
    async (critic) => {
      const active = fixture({
        count: 2,
        repairCritic: critic,
        defect: { critic, kind: "stale_finding" },
        defectEpoch: 2,
      });
      await expect(active.runner.runUntilBoundary(active.start())).rejects.toThrow(/finding/u);
      expect(active.calls).toHaveLength(3);
      expect(active.checkpointer.completionAdmission(active.identity.run_id)).toBeUndefined();
    }
  );

  it("reopens stores during the second slot persistence and adopts without resubmission", async () => {
    const active = fixture({ count: 2, interruptOnGeneration: 2 });
    await expect(active.runner.runUntilBoundary(active.start())).rejects.toThrow(
      HostOperationSimulatedCrashError
    );
    expect(active.calls).toHaveLength(2);
    const pending = active.checkpointer.loadRun(active.identity).pendingDirective;
    if (pending?.action !== "invoke_host_operation")
      throw new Error("missing exact interrupted operation");
    for (const resource of [active.artifacts, active.checkpointer, active.leases]) {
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
    resources.push(artifacts, checkpointer, leases);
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
    const owner = new HostOperationRuntimeOwner({
      projectId: active.projectId,
      checkpointer,
      artifacts,
      leaseAuthority: leases,
      adapters: new Map([
        [COMFY_IMAGEGEN_READINESS_ADAPTER_ID, readinessAdapter()],
        ["imagegen.comfyui-adapter.v1", generationAdapter(active.calls)],
      ]),
    });
    const workers = new WorkerExecutor(active.model, artifacts, {
      projectRoot: active.root,
      parallelConcurrency: 2,
      registration: IMAGEGEN_PLAYBOOK_REGISTRATION,
    });
    const runner = new OrchestrationRunner(engine, workers, undefined, owner);
    const recovered = engine.handle({
      schema_version: 2,
      action: "recover",
      identity: active.identity,
    });
    expect(recovered).toEqual(pending);
    const terminal = await runner.runUntilBoundary(recovered);
    expect(terminal.action).toBe("complete");
    expect(active.calls).toHaveLength(2);
    expect(
      checkpointer.hostOperationCallForDirective(
        active.identity.run_id,
        pending.state_id,
        pending.attempt,
        pending.operation_id
      )?.lifecycle
    ).toBe("consumed");
    expect(
      engine.handle({ schema_version: 2, action: "recover", identity: active.identity })
    ).toEqual(terminal);
    expect(active.calls).toHaveLength(2);
  });

  it("completes normal linked nonblocking findings from both critics", async () => {
    const active = fixture({ count: 2, nonblocking: true });
    const terminal = await active.runner.runUntilBoundary(active.start());
    expect(terminal.action).toBe("complete");
    expect(active.calls).toHaveLength(2);
    expect(active.model.states.includes("adjusting_prompt")).toBe(false);
  });

  it("completion refuses stale selection epochs, critic sources, and accepted sibling review refs", async () => {
    const active = fixture({ count: 2 });
    expect((await active.runner.runUntilBoundary(active.start())).action).toBe("complete");
    for (const defect of [
      "manifest_epoch",
      "selection_epoch",
      "validity_source",
      "ranking_source",
      "unselected_slot_review",
    ] as const) {
      expect(
        evaluateImagegenCurrentReviewedProductDod(resealReviewGraph(active, "vera", null, defect)),
        defect
      ).toEqual({ passed: false, evidence_refs: [] });
    }
  });

  it("completion independently refuses malformed findings in an otherwise exact re-sealed review graph", async () => {
    const active = fixture({ count: 2 });
    const terminal = await active.runner.runUntilBoundary(active.start());
    expect(terminal.action).toBe("complete");
    expect(
      evaluateImagegenCurrentReviewedProductDod(resealReviewGraph(active, "vera", null))
    ).toMatchObject({ passed: true });
    for (const critic of ["vera", "carren"] as const) {
      for (const defect of [
        "orphan_blocking",
        "orphan_nonblocking",
        "wrong_slot",
        "stale_finding",
        "stale_candidate",
        "contradictory_approval",
        "unknown_finding",
        "duplicate_link",
        "stale_epoch",
      ] as const) {
        const input = resealReviewGraph(active, critic, defect);
        expect(evaluateImagegenCurrentReviewedProductDod(input), critic + ":" + defect).toEqual({
          passed: false,
          evidence_refs: [],
        });
      }
    }
  });
});
