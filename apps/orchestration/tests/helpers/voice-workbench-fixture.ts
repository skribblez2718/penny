import { join } from "node:path";
import {
  validateContract,
  type Directive,
  type InvokeHostOperationDirectiveV1,
} from "../../dist/contracts.js";
import { sha256 } from "../../dist/canonical-json.js";
import { RunContext } from "../../dist/context.js";
import { OrchestrationEngine } from "../../dist/engine.js";
import type { Playbook } from "../../dist/playbooks/playbook.js";
import { runtimeRegistrationSha256, skillContractSha256 } from "../../dist/playbooks/registry.js";
import { ReceiptAuthority } from "../../dist/receipts.js";
import { HostEffectFixture } from "./host-effect-fixture.js";
import { MEDIA_LIMITS, MEDIA_POLICY, pcmAsset, required } from "./videogen-media-fixtures.js";
import { meters } from "./capacity-fixtures.js";
import { LocalApiOperationMeter } from "../../dist/host-operations/local-api-meter.js";
import {
  HostCapacityProjectAuthority,
  HostOperationCapacityAuthority,
  type HostCapacityMeasurementSourceV1,
} from "../../dist/host-operations/capacity-authority.js";
import {
  HostOperationCapacityRuntimeBinding,
  type HostCapacityDemandSourceV1,
} from "../../dist/host-operations/capacity-runtime.js";
import {
  hostCapacityWorkerKey,
  type HostCapacityPolicyV1,
} from "../../dist/host-operations/capacity-contracts.js";
import {
  HostOperationRuntimeOwner,
  type HostOperationRuntimeOwnerOptions,
} from "../../dist/host-operations/owner.js";
import { hostOperationPolicyBinding } from "../../dist/host-operations/contracts.js";
import { FileHostOperationResultCache } from "../../dist/host-operations/result-cache.js";
import {
  prepareHostEffectArtifacts,
  hostEffectOperationId,
} from "../../dist/host-operations/effect-protocol.js";
import {
  WorkbenchAdapter,
  createWorkbenchDeclaration,
} from "../../dist/videogen/voice-workbench-adapter.js";
import {
  WorkbenchAuthority,
  workbenchInputs,
} from "../../dist/videogen/voice-workbench-authority.js";
import {
  WorkbenchCapabilitySchema,
  WorkbenchAssetSchema,
  WorkbenchRequestSchema,
  WorkbenchTakeSchema,
  WorkbenchJobSchema,
  WorkbenchReplySchema,
  WorkbenchProfileSchema,
  WorkbenchPlanSchema,
  WorkbenchJobRequestSchema,
  WORKBENCH_ADAPTER_ID,
  WORKBENCH_REQUEST,
  WORKBENCH_RESULT,
  type WorkbenchCommand,
  type WorkbenchRequest,
  type WorkbenchProfile,
  type WorkbenchPlan,
} from "../../dist/videogen/voice-workbench-contracts.js";
import type { WorkbenchClient } from "../../dist/videogen/voice-workbench-client.js";
import { inspectCanonicalPcmWav, canonicalPcmWav } from "../../dist/videogen/media-decode.js";
import { constructGateDecision, type GatePacketV1 } from "../../dist/videogen/gates.js";
import {
  initializeVideogenOwnerSelection,
  selectVideogenRights,
  VideogenOwnerSelection,
} from "../../dist/videogen/owner-selection.js";
import type { RightsBindingV1 } from "../../dist/videogen/rights-ledger.js";

export const wav = pcmAsset();
const pcm = inspectCanonicalPcmWav(wav, MEDIA_POLICY);
export const audio = {
  sha256: sha256(wav),
  byte_length: wav.length,
  media_type: "audio/wav" as const,
  codec: "pcm_s16le",
  sample_rate_hz: pcm.sample_rate,
  channels: pcm.channels,
  frame_count: pcm.samples,
  duration_seconds: pcm.samples / pcm.sample_rate,
  completeness: "complete" as const,
};
const secondSamples = Buffer.from(pcm.data);
secondSamples.writeInt16LE(1234, 0);
export const secondWav = canonicalPcmWav(secondSamples, pcm.channels, pcm.sample_rate);
const secondAudio = { ...audio, sha256: sha256(secondWav), byte_length: secondWav.length };
export const backend = {
  family: "qwen" as const,
  route_id: "synthetic-route",
  engine: { status: "unavailable" as const, reason: "Synthetic fixture; no model execution" },
  code: { status: "unavailable" as const, reason: "Synthetic fixture" },
  model: { status: "unavailable" as const, reason: "Synthetic fixture" },
  auxiliaries: [],
};
export const identity = {
  mode: "saved_voice" as const,
  identity: null,
  voice: { kind: "voice" as const, id: "saved-voice", version: 1, sha256: audio.sha256 },
  references: [],
};
export const capability = validateContract(
  WorkbenchCapabilitySchema,
  {
    schema_version: 1,
    backend,
    operation: "generate",
    readiness: { state: "ready", causes: [] },
    evidence: ["Synthetic contract fixture, not live readiness"],
    identity_modes: ["saved_voice"],
    parameters: [
      {
        feature: "delivery",
        name: "instruction",
        kind: "text",
        semantics: "instruction",
        description: "Synthetic delivery instruction",
        units: null,
        required: false,
        max_characters: 1000,
        default: "neutral",
      },
    ],
    combinations: [],
    seed: { status: "unavailable", reason: "Synthetic fixture" },
    identity_guarantee: "not_guaranteed",
    alignment: "unavailable",
    bit_identical_reproduction: false,
  },
  "synthetic capability"
);
export const request = validateContract(
  WorkbenchRequestSchema,
  {
    schema_version: 1,
    request_id: "caller-plan",
    backend,
    operation: "generate",
    default_identity: identity,
    defaults: [{ feature: "delivery", name: "instruction", value: "neutral" }],
    seed: null,
    units: ["line-a", "line-b"].map((id, i) => ({
      unit_id: id,
      kind: "dialogue_turn",
      speaker_id: `speaker-${i}`,
      original_text: `Synthetic words ${i}.`,
      identity: null,
      overrides: i === 0 ? [] : [{ feature: "delivery", name: "instruction", value: "joyful" }],
      supersedes: null,
    })),
  },
  "synthetic request"
);
export function take(r: WorkbenchRequest, i: number) {
  const u = required(r.units[i]);
  const selectedAudio = u.unit_id === "line-b" ? secondAudio : audio;
  const setting = required(u.overrides[0] ?? r.defaults[0]);
  return validateContract(
    WorkbenchTakeSchema,
    {
      schema_version: 1,
      request_id: r.request_id,
      job_id: "exact-job",
      unit_id: u.unit_id,
      speaker_id: u.speaker_id,
      take: {
        kind: "take",
        id: `take-${u.unit_id}`,
        version: (u.supersedes?.version ?? 0) + 1,
        sha256: selectedAudio.sha256,
      },
      supersedes: u.supersedes,
      backend,
      identity: u.identity ?? r.default_identity,
      original_text: u.original_text,
      effective_text: u.original_text,
      text_status: "observed",
      controls: [
        {
          feature: setting.feature,
          name: setting.name,
          requested: setting.value,
          effective: setting.value,
          status: "applied",
          explanation: "Synthetic data; no acoustic claim",
        },
      ],
      seed: { status: "not_applied", requested: null, reason: "Synthetic fixture" },
      clean_audio: selectedAudio,
      audio: selectedAudio,
      transforms: [],
      dependencies: [{ asset: identity.voice, state: "saved", required: true }],
      retention: { mode: "temporary", policy_id: null, disclosure: "Synthetic temporary take" },
      assurance: "trusted_local_observation",
      custody_evidence: [],
      alignment: "unavailable",
    },
    "synthetic take"
  );
}
export function job(r: WorkbenchRequest) {
  return validateContract(
    WorkbenchJobSchema,
    {
      schema_version: 1,
      kind: "job",
      job_id: "exact-job",
      request_id: r.request_id,
      backend,
      operation: "generate",
      state: "completed",
      drain: "drained",
      cancellation_requested: false,
      progress_completed: 2,
      progress_total: 2,
      issue: null,
      result: {
        schema_version: 1,
        request_id: r.request_id,
        job_id: "exact-job",
        expected_unit_ids: r.units.map((u) => u.unit_id),
        takes: r.units.map((_, i) => take(r, i)),
        chunks: [
          { chunk_id: "packed", unit_ids: r.units.map((u) => u.unit_id) },
          { chunk_id: "split-tail", unit_ids: [required(r.units[0]).unit_id] },
        ],
        status: "complete",
        completion_evidence: [sha256("synthetic explicit completion")],
      },
    },
    "synthetic job"
  );
}
class Consumer implements Playbook {
  initialize(c: RunContext) {
    return this.dispatch(c);
  }
  dispatch(c: RunContext): Directive {
    if (c.pendingDirective) return c.pendingDirective;
    const receipt = required(c.selectedArtifacts.find((r) => r.kind === "host-operation-receipt"));
    const d: Directive = {
      schema_version: 2,
      action: "await_user",
      identity: c.identity,
      state_id: c.stateId,
      gate_id: "captured",
      challenge: "synthetic",
      payload_digest: receipt.content_digest,
      questions: [{ id: "ack", prompt: "Synthetic capture only" }],
    };
    c.pendingDirective = d;
    c.status = "awaiting_user";
    return d;
  }
  resume(c: RunContext): Directive {
    c.pendingDirective = null;
    c.status = "running";
    return {
      schema_version: 2,
      action: "status",
      identity: c.identity,
      status: c.status,
      state_id: c.stateId,
      terminal: false,
      met: false,
    };
  }
  cancel(c: RunContext) {
    return this.dispatch(c);
  }
  acceptSummary(c: RunContext) {
    return this.dispatch(c);
  }
  rebindPendingDirective(c: RunContext) {
    return c.pendingDirective;
  }
}
/** Bound before immutable profile/plan/approval creation. External fixtures own their server;
 * the factory receives the current meter again after a journal/store reopen. */
export interface WorkbenchFixtureBinding {
  request: WorkbenchRequest;
  capability: WorkbenchProfile["capability"];
  pins: WorkbenchProfile["pins"];
  limits: WorkbenchProfile["limits"];
  media_policy: typeof MEDIA_POLICY;
  delivery_parameter: WorkbenchPlan["delivery_parameter"];
  transport: WorkbenchAuthority["transport"];
  assurance?: WorkbenchClient["assurance"];
  measurements?(meter: LocalApiOperationMeter): HostCapacityMeasurementSourceV1;
  createClient(
    meter: LocalApiOperationMeter,
    authority: HostOperationCapacityAuthority
  ): WorkbenchClient;
}
/** Real owner, gates, rights, fenced capacity, SQLite and artifact custody. By default only
 * external compute/transport is synthetic. An explicit binding supplies actual HTTP fixtures. */
export class WorkbenchFixture extends HostEffectFixture {
  readonly profile;
  readonly plan;
  readonly request;
  readonly directive: InvokeHostOperationDirectiveV1;
  authority: WorkbenchAuthority;
  capacity: HostOperationCapacityRuntimeBinding;
  capacityAuthority: HostOperationCapacityAuthority;
  localMeter: LocalApiOperationMeter;
  readonly demand: HostCapacityDemandSourceV1;
  readonly calls: WorkbenchCommand[] = [];
  submissions = 0;
  mode: "ok" | "lost" | "missing" | "wrong-job" | "partial" | "wrong-bytes" | "cancel" = "ok";
  remoteRequest: WorkbenchRequest | undefined;
  beforeCommand: ((c: WorkbenchCommand) => void) | undefined;
  constructor(
    reuseSelected = false,
    maxSampleBytes = 100000,
    readonly external?: WorkbenchFixtureBinding
  ) {
    super(
      createWorkbenchDeclaration({
        backend_binding_id: "synthetic-backend",
        lease_profile_id: "synthetic-lease",
        lease_duration_ms: 60000,
        lease_renew_after_ms: 10000,
        queue_inactivity_ms: 30000,
        operation_inactivity_ms: 60000,
        max_request_bytes: 100000,
        max_input_bytes: 2000000,
        max_output_bytes: 2000000,
        max_progress_events: 100,
      }),
      hostCapacityWorkerKey("synthetic-worker")
    );
    const sourceRequest = external?.request ?? request;
    const selectedCapability = external?.capability ?? capability;
    const deliveryParameter = external?.delivery_parameter ?? {
      feature: "delivery" as const,
      name: "instruction",
    };
    this.engine = new OrchestrationEngine(this.checkpointer, {
      projectRoot: this.root,
      maxSteps: 20,
      receiptAuthority: ReceiptAuthority.loadExisting(join(this.root, "receipt.key")),
      artifactStore: this.store,
      artifactReader: this.store,
      artifactRevisions: this.store,
      playbookRegistration: { ...this.registration, construct: () => new Consumer() },
    });
    const ref = <T extends { schema_id: string }>(v: T) => this.ref(v, v.schema_id);
    const policy: HostCapacityPolicyV1 = {
      schema_id: "penny.host-capacity-policy.v1",
      schema_version: 1,
      policy_id: "synthetic-policy",
      topology_sha256: sha256("synthetic"),
      external_work_policy: "penny_serialized_api",
      max_admissions: 32,
      max_admissions_per_project: 32,
      max_queued: 8,
      max_queued_per_project: 8,
      max_active: 1,
      max_active_per_project: 1,
      max_snapshots_per_operation: 32,
      queue_wait_ms: 30000,
      active_inactivity_ms: 60000,
      cleanup_grace_ms: 1000,
      resources: [
        {
          resource_id: "synthetic-resource",
          max_slots: 1,
          protected_finish_slots: 0,
          limits: meters(10000000),
          protected_finish: meters(1),
        },
      ],
      bindings: [
        {
          binding_id: "synthetic-binding",
          worker_id: "synthetic-worker",
          operation_kind: "voice_job",
          adapter_id: WORKBENCH_ADAPTER_ID,
          backend_binding_id: "synthetic-backend",
          resource_ids: ["synthetic-resource"],
          purpose: "work",
        },
      ],
    };
    HostOperationCapacityAuthority.configure(join(this.root, "state"), policy);
    const demand: HostCapacityDemandSourceV1 = {
      requestFor: (i) => ({
        schema_id: "penny.host-capacity-request.v1",
        schema_version: 1,
        project_id: i.project_id,
        operation_record_id: i.operation_record_id,
        binding_id: "synthetic-binding",
        demands: [{ resource_id: "synthetic-resource", slots: 1, meters: meters(2000000) }],
      }),
    };
    this.demand = demand;
    this.localMeter = new LocalApiOperationMeter(this.store, policy, {
      assurance: "trusted_local_api",
      storage_resource_id: "synthetic-resource",
      network_resource_id: "synthetic-resource",
      resources: [{ resource_id: "synthetic-resource", cpu_slots: 1, gpu_slots: 1 }],
      tariffs: { ...meters(1), cost_microcredits: 0, engine_steps: 0 },
      max_socket_observations: 128,
    });
    const project = new HostCapacityProjectAuthority(
      this.projectId,
      this.checkpointer,
      this.store,
      external?.measurements?.(this.localMeter) ?? this.localMeter
    );
    this.capacityAuthority = new HostOperationCapacityAuthority({
      stateRoot: join(this.root, "state"),
      policy,
      projects: [project],
    });
    this.capacity = new HostOperationCapacityRuntimeBinding(
      this.capacityAuthority,
      project,
      demand
    );
    const build = this.ref("synthetic build"),
      consent = this.ref("synthetic consent"),
      mediaPolicy = ref(external?.media_policy ?? MEDIA_POLICY);
    const saved = {
      schema_version: 1,
      kind: "asset",
      version: identity.voice,
      state: "saved",
      retention: {
        mode: "explicit_save",
        receipt_id: "synthetic-save",
        policy_id: "synthetic-retention",
      },
      audio,
      recipe: {
        schema_version: 1,
        kind: "upload",
        transcript: null,
        result: null,
        caller: null,
        source: null,
      },
      saved_take: null,
      audition_url: "http://untrusted.invalid/do-not-follow",
      export_url: "file:///do-not-follow",
    };
    const priorTakes = external
      ? sourceRequest.units.flatMap((u) =>
          external.pins.filter((p) => p.saved_take?.unit_id === u.unit_id)
        )
      : request.units.map((_, i) => {
          const t = take(request, i);
          return validateContract(
            WorkbenchAssetSchema,
            {
              ...saved,
              version: t.take,
              audio: t.audio,
              recipe: {
                schema_version: 1,
                kind: "selected",
                transcript: null,
                result: job(request).result,
                caller: request.units[i],
                source: null,
              },
              saved_take: { ...t, retention: saved.retention },
            },
            "saved selected take"
          );
        });
    const synthesis = reuseSelected
      ? {
          ...sourceRequest,
          units: [
            { ...required(sourceRequest.units[0]), supersedes: required(priorTakes[0]).version },
          ],
        }
      : sourceRequest;
    this.profile = validateContract(
      WorkbenchProfileSchema,
      {
        schema_id: "penny.videogen-voice-workbench-profile.v1",
        schema_version: 1,
        profile_id: "synthetic-profile",
        backend_binding_id: "synthetic-backend",
        process_worker_id: "synthetic-worker",
        gpu_resource_ids: ["synthetic-resource"],
        service_build_ref: build,
        media_policy_ref: mediaPolicy,
        limits: external?.limits ?? {
          max_text_bytes: 10000,
          max_chunks: 10,
          max_json_bytes: 1000000,
          max_wav_bytes: 100000,
          max_sample_bytes: maxSampleBytes,
          max_request_bytes: 100000,
          connect_ms: 1000,
          silence_ms: 1000,
          poll_ms: 1,
          cancel_observations: 2,
        },
        assurance: external?.assurance ?? "trusted_local_api",
        capability: selectedCapability,
        pins: external?.pins ?? (reuseSelected ? [saved, ...priorTakes] : [saved]),
      },
      "synthetic profile"
    );
    const profileRef = ref(this.profile);
    const script = {
      schema_id: "penny.videogen-script.v1",
      schema_version: 1,
      story_outline_ref: build,
      scenes: [
        {
          scene_id: "scene",
          ordered_lines: sourceRequest.units.map((u) => {
            const setting = required(
              [...u.overrides, ...sourceRequest.defaults].find(
                (s) => s.feature === deliveryParameter.feature && s.name === deliveryParameter.name
              )
            );
            if (typeof setting.value !== "string") throw new Error("Fixture delivery must be text");
            return {
              line_id: u.unit_id,
              speaker_id: u.speaker_id,
              text: u.original_text,
              delivery_intent: setting.value,
            };
          }),
        },
      ],
      narration_lines: [],
      language: "en",
      coverage_shot_ids: ["shot"],
    };
    const scriptRef = ref(script);
    this.plan = validateContract(
      WorkbenchPlanSchema,
      {
        schema_id: "penny.videogen-voice-workbench-plan.v1",
        schema_version: 1,
        script_ref: scriptRef,
        request: synthesis,
        narration_speaker_id: "narrator",
        delivery_parameter: deliveryParameter,
        selected_takes: reuseSelected
          ? [
              {
                unit_id: required(sourceRequest.units[1]).unit_id,
                take: required(priorTakes[1]).version,
              },
            ]
          : [],
      },
      "synthetic plan"
    );
    const planRef = ref(this.plan);
    const license = this.ref("synthetic common license");
    const rights = (subject: typeof build, kind: RightsBindingV1["subject_kind"]) =>
      ref({
        schema_id: "penny.videogen-rights-binding.v1",
        schema_version: 1,
        subject_ref: subject,
        subject_kind: kind,
        revision: 1,
        provenance_ref: ref({
          schema_id: "penny.videogen-provenance-binding.v1",
          schema_version: 1,
          subject_ref: subject,
          source_refs: [],
          producer_receipt_ref: this.ref("synthetic provenance receipt"),
        }),
        license_ref: license,
        consent_refs: [consent],
        allowed_uses: ["source", "preview", "edit", "motion", "deliver"],
        territories: ["synthetic-territory"],
        credits: ["synthetic"],
        valid_from_utc: "2026-01-01T00:00:00Z",
        expires_at_utc: "2027-01-01T00:00:00Z",
      });
    const voiceRights = rights(profileRef, "voice"),
      scriptRights = rights(scriptRef, "text");
    const proposal = {
      schema_id: "penny.videogen-asset-intent.v1",
      schema_version: 1,
      asset_id: "voice",
      purpose: "performance",
      story_ref: build,
      source: "voice_studio",
      input_refs: [scriptRef, planRef, profileRef],
      allowed_change: "Exact synthetic plan",
      preserve_criteria: ["caller identity"],
      consent_ref: consent,
      rights_ref: voiceRights,
      estimated_meters: [
        { meter: "attempts", reserved: 1 },
        { meter: "stored_bytes", reserved: 2000000 },
      ],
      attempt_limit: 1,
      scope_status: "proposed",
    };
    const proposalRef = ref(proposal);
    const packet: GatePacketV1 = {
      schema_id: "penny.videogen-gate-packet.v1",
      schema_version: 1,
      kind: "approval",
      gate_id: "G1",
      run_id: this.runId,
      challenge: "synthetic-G1",
      producer_state: "g1",
      presented: [
        { role: "story", ref: build, revision: 1 },
        { role: "asset-intent", ref: proposalRef, revision: 1 },
      ],
      prior_decisions: [],
      change_summary: "Synthetic approval",
      affected_shot_ids: ["shot"],
      effect_scope: {
        kinds: ["voice_job"],
        subject_ids: ["voice"],
        meters: [
          { meter: "attempts", limit: 1 },
          { meter: "stored_bytes", limit: 2000000 },
        ],
      },
      limitations: ["No live voice"],
      rights_refs: [voiceRights, scriptRights],
      review_evidence_refs: [],
      questions: ["Approve fixture?"],
      choices: ["approve", "refine", "deny"],
    };
    const packetRef = ref(packet),
      decision = constructGateDecision(packet, packetRef, "approve", MEDIA_LIMITS),
      gate = ref(decision);
    const identityRun = {
      schema_version: 2 as const,
      run_id: this.runId,
      session_id: "synthetic-session",
      playbook: this.registration.name,
      engine_owner: "typescript" as const,
    };
    const context = RunContext.create({
      identity: identityRun,
      goal: "Synthetic Workbench fixture",
      constraints: {},
      projectRoot: this.root,
      trustProfile: "trusted-interactive",
      maxSteps: 20,
      registrationContractBinding: {
        schema_version: 1,
        registration_name: this.registration.name,
        contract_sha256: skillContractSha256(this.registration.contract),
        registration_sha256: runtimeRegistrationSha256(this.registration),
      },
      initialArtifacts: [build, packetRef, gate, proposalRef],
    });
    initializeVideogenOwnerSelection(context, {
      project_id: this.projectId,
      limits: MEDIA_LIMITS,
      admitted_destination_id: "local",
      territory: "synthetic-territory",
    });
    selectVideogenRights(context, [
      { subject_ref: profileRef, rights_ref: voiceRights, revision: 1, status: "cleared" },
      { subject_ref: scriptRef, rights_ref: scriptRights, revision: 1, status: "cleared" },
    ]);
    context.transition("g1");
    context.status = "awaiting_user";
    context.pendingDirective = {
      schema_version: 2,
      action: "await_user",
      identity: identityRun,
      state_id: "g1",
      gate_id: "synthetic-gate",
      challenge: packet.challenge,
      payload_digest: packetRef.content_digest,
      questions: [{ id: "approve", prompt: "Synthetic approval" }],
    };
    this.checkpointer.createRun(context, "synthetic", {});
    this.engine.liveness.bindPolicy(context);
    this.engine.handle({
      schema_version: 2,
      action: "respond",
      identity: identityRun,
      gate_id: "synthetic-gate",
      challenge: packet.challenge,
      response: decision,
    });
    const approved = ref({ ...proposal, scope_status: "approved", gate_scope_ref: gate });
    const ledger = ref({
      schema_id: "penny.videogen-dependency-ledger.v1",
      schema_version: 1,
      nodes: [scriptRef, profileRef, planRef, gate, approved].map((ref, i) => ({
        stable_id: `node-${i}`,
        role: "effect",
        ref,
        revision: 1,
        status: "current",
      })),
      edges: [],
      review_epochs: [],
      invalidations: [],
    });
    const p = this.ref("synthetic policy");
    const budget = ref({
      schema_id: "penny.videogen-budget-reservation.v1",
      schema_version: 1,
      reservation_id: "synthetic-budget",
      scope_gate_ref: gate,
      subject_id: "voice",
      operation_kind: "voice_job",
      meters: [
        { meter: "attempts", unit: "count", reserved: 1, consumed: 0 },
        { meter: "stored_bytes", unit: "byte", reserved: 2000000, consumed: 0 },
      ],
      created_at_utc: "2026-01-01T00:00:00Z",
      expires_at_utc: "2027-01-01T00:00:00Z",
      policy_refs: { queue: p, inactivity: p, cleanup: p },
      state: "held",
      reason: "prepared",
    });
    const effectIdentity = {
      project_id: this.projectId,
      run_id: this.runId,
      state_id: "effect-fixture",
      visit: 1,
      attempt: 1,
      kind: "voice_job",
      scope_ref: gate,
      predecessor_ref: approved,
      slot: "performance",
    };
    this.request = validateContract(
      WorkbenchJobRequestSchema,
      {
        schema_id: "penny.videogen-voice-workbench-job-request.v1",
        schema_version: 1,
        operation_id: hostEffectOperationId(effectIdentity),
        gate_decision_ref: gate,
        selected_ledger_ref: ledger,
        budget_reservation_ref: budget,
        policy_refs: {
          schema_id: "penny.videogen-policy-binding.v1",
          schema_version: 1,
          queue_policy_ref: { ref: p, max_wait_ms: 30000, discipline: "FIFO" },
          inactivity_policy_ref: {
            ref: p,
            active_inactivity_ms: 60000,
            transport_silence_ms: this.profile.limits.silence_ms,
            renewal_source: "trusted_host_milestone",
          },
          cleanup_policy_ref: {
            ref: p,
            cancel_grace_ms: 1000,
            retention_ms: 1000,
            quarantine_requires_operator_proof: true,
          },
        },
        limits: { max_input_bytes: 2000000, max_output_bytes: 2000000 },
        asset_intent_ref: approved,
        profile_ref: profileRef,
        script_ref: scriptRef,
        script_rights_ref: scriptRights,
        chunk_plan_ref: planRef,
        voice_ref: profileRef,
        voice_rights_ref: voiceRights,
        service_build_ref: build,
        consent_ref: consent,
        capture_format: "canonical_pcm",
        scope: "performance",
        role: "dialogue",
        placement: { numerator: 0, denominator: 1 },
        unit_placements: sourceRequest.units.map((u, i) => ({
          unit_id: u.unit_id,
          placement: { numerator: i, denominator: 1 },
        })),
      },
      "synthetic owner request"
    );
    const inputs = workbenchInputs(this.request, this.profile);
    const prepared = prepareHostEffectArtifacts({
      store: this.store,
      identity: effectIdentity,
      request_contract: WORKBENCH_REQUEST,
      request_schema: WorkbenchJobRequestSchema,
      request: this.request,
      input_refs: inputs.map((x) => x.ref),
      budget_reservation_ref: budget,
      expected_output_contract_ref: this.ref(WORKBENCH_RESULT),
      profile_snapshot_ref: profileRef,
    });
    this.directive = {
      schema_version: 2,
      host_operation_schema_version: 1,
      action: "invoke_host_operation",
      identity: identityRun,
      state_id: "effect-fixture",
      attempt: 1,
      ...prepared,
      operation_kind: "voice_job",
      registration_sha256: runtimeRegistrationSha256(this.registration),
      request_sha256: prepared.request_ref.content_digest,
      input_artifacts: { schema_version: 2, artifacts: inputs },
      expected_result: WORKBENCH_RESULT,
      policy_binding: hostOperationPolicyBinding(this.declaration, this.backend),
    };
    const loaded = required(this.checkpointer.loadRunById(this.runId));
    loaded.selectedArtifacts.push(approved, ledger, budget);
    loaded.transition("effect-fixture");
    loaded.status = "running";
    loaded.pendingDirective = this.directive;
    this.checkpointer.saveRun(loaded, "synthetic-ready", {});
    this.authority = new WorkbenchAuthority({
      store: this.store,
      checkpointer: this.checkpointer,
      owner: new VideogenOwnerSelection({
        store: this.store,
        checkpointer: this.checkpointer,
        project_id: this.projectId,
        run_id: this.runId,
      }),
      capacity: this.capacity,
      capacity_authority: this.capacityAuthority,
      profile_ref: profileRef,
      profile: this.profile,
      transport: external?.transport ?? { mode: "isolated_loopback", origin: "http://127.0.0.1:1" },
      limits: MEDIA_LIMITS,
    });
  }
  readonly client: WorkbenchClient = {
    assurance: "trusted_local_api",
    command: async (c, signal) => {
      signal.throwIfAborted();
      this.calls.push(structuredClone(c));
      this.beforeCommand?.(c);
      if (c.kind === "capabilities")
        return validateContract(
          WorkbenchReplySchema,
          {
            schema_version: 1,
            kind: "capabilities",
            enabled: true,
            execution: "test_fixture",
            families: [
              { family: "qwen", readiness: capability.readiness, operations: [capability] },
            ],
            temporary_disclosure: "Synthetic",
            max_json_bytes: 1000000,
            max_upload_bytes: 100000,
          },
          "fixture reply"
        );
      if (c.kind === "asset")
        return required(this.profile.pins.find((p) => p.version.id === c.asset_id));
      if (c.kind === "submit") {
        this.submissions++;
        this.remoteRequest = structuredClone(c.request);
        if (this.mode === "lost" || this.mode === "missing")
          throw new Error("Synthetic lost response after acceptance");
      }
      const r = this.remoteRequest;
      if (c.kind === "reconcile_job")
        return validateContract(
          WorkbenchReplySchema,
          {
            schema_version: 1,
            kind: "job_lookup",
            job: r && this.mode !== "missing" ? job(r) : null,
          },
          "fixture lookup"
        );
      const j = job(required(r));
      if (this.mode === "wrong-job") return { ...j, job_id: "wrong-job" };
      if (this.mode === "partial") return { ...j, state: "partial", result: null };
      if (this.mode === "cancel")
        return {
          ...j,
          state: c.kind === "cancel_job" ? "cancelled" : "running",
          result: null,
          drain: "pending",
        };
      return j;
    },
    audio: async (pin, signal) => {
      signal.throwIfAborted();
      return this.mode === "wrong-bytes" && this.remoteRequest
        ? Buffer.from("wrong")
        : pin.id === "take-line-b"
          ? secondWav
          : wav;
    },
  };
  reopenWorkbench() {
    const bindings = this.authority.bindings;
    const { policy, binding } = this.localMeter;
    this.capacityAuthority.close();
    super.reopen();
    this.localMeter = new LocalApiOperationMeter(this.store, policy, binding);
    const project = new HostCapacityProjectAuthority(
      this.projectId,
      this.checkpointer,
      this.store,
      this.external?.measurements?.(this.localMeter) ?? this.localMeter
    );
    this.capacityAuthority = new HostOperationCapacityAuthority({
      stateRoot: join(this.root, "state"),
      policy,
      projects: [project],
    });
    this.capacity = new HostOperationCapacityRuntimeBinding(
      this.capacityAuthority,
      project,
      this.demand
    );
    this.authority = new WorkbenchAuthority({
      ...bindings,
      store: this.store,
      checkpointer: this.checkpointer,
      owner: new VideogenOwnerSelection({
        store: this.store,
        checkpointer: this.checkpointer,
        project_id: this.projectId,
        run_id: this.runId,
      }),
      capacity: this.capacity,
      capacity_authority: this.capacityAuthority,
    });
  }
  async wbOwner(fault?: HostOperationRuntimeOwnerOptions["fault"]) {
    return new HostOperationRuntimeOwner({
      projectId: this.projectId,
      checkpointer: this.checkpointer,
      artifacts: this.store,
      leaseAuthority: this.leases,
      capacityRuntime: this.capacity,
      useValidator: this.authority,
      resultCache: await FileHostOperationResultCache.provision(join(this.root, "cache")),
      adapters: new Map([
        [
          WORKBENCH_ADAPTER_ID,
          this.localMeter.wrap(
            new WorkbenchAdapter(
              this.authority,
              this.external?.createClient(this.localMeter, this.capacityAuthority) ?? this.client
            )
          ),
        ],
      ]),
      ...(fault ? { fault } : {}),
    });
  }
  record() {
    return required(
      this.checkpointer.hostOperationCallForDirective(
        this.runId,
        this.directive.state_id,
        1,
        this.directive.operation_id
      )
    );
  }
  override [Symbol.dispose]() {
    this.capacityAuthority.close();
    super[Symbol.dispose]();
  }
}
