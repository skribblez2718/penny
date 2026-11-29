import { PRODUCT_IDENTITY } from "../skill-contracts/product-identities.js";
import { Type } from "typebox";

import type {
  ArtifactHostStore,
  ArtifactReader,
  ArtifactRevisionLookup,
} from "../artifact-store.js";
import { canonicalJson, sha256 } from "../checkpointer.js";
import {
  validateDirective,
  type ArtifactRef,
  type Confidence,
  type Directive,
  type EvaluationResult,
  type JsonValue,
  type LivenessPolicy,
  type LivenessSnapshotV1,
  type LivenessTerminalReason,
  type OutputArtifactMetadata,
  type PhaseResult,
  type SkillContract,
} from "../contracts.js";
import { RunContext } from "../context.js";
import { ordinaryLivenessPolicy } from "../liveness.js";
import {
  AssessmentDraftValidationError,
  AssessmentRequestConstraintsSchema,
  assertAssessmentLineage,
  assessmentDraftPromptContract,
  assessmentProductEnvelopeId,
  assessmentProductIntegrityId,
  assessmentRequestConstraints,
  assessmentValidityReceiptId,
  canonicalizeAssessmentRequest,
  parsePersistedAssessmentDraft,
  sealAssessmentDraft,
  validateAssessmentProductEnvelope,
  validateAssessmentProductIntegrity,
  validateAssessmentRequest,
  validateAssessmentValidityReceipt,
  validateCanonicalAssessmentBytes,
  type AssessmentDraft,
  type AssessmentProductEnvelope,
  type AssessmentProductIntegrity,
  type AssessmentRequest,
  type AssessmentValidityReceipt,
} from "../skill-contracts/assess.js";
import {
  ASSESS_EFFECT_PHASES,
  collectEffectEvidence,
  effectEvidenceSha256,
  unknownEffectEvidenceGraph,
  BOUNDED_EFFECT_NOTICE,
  UNKNOWN_EFFECT_LIMITATION,
  EFFECT_POLICY_VIOLATION_LIMITATION,
  type EffectEvidenceGraphV1,
  type EffectEvidenceProviderV1,
} from "../skill-contracts/effects.js";
import { sealAttempt } from "./seal-attempt.js";
import {
  sealDiagnosticsProjection,
  sealPolicySha256,
  runSealPolicy,
  validateSealDiagnostic,
  type SealPolicyV1,
} from "../skill-contracts/sealing.js";
import { buildOutputArtifactMetadata } from "./artifact-metadata.js";
import {
  hostContinuation,
  type CompletionReceiptPredicateV1,
  type HostContinuationCapabilityV1,
  type HostContinuationStepV1,
  type LivenessTerminalCapabilityV1,
  type PlaybookCore,
  type PlaybookStepOutcome,
  type RepairExhaustionCapabilityV1,
  type RepairProgressCapabilityV1,
  type RoutingRepairCapabilityV1,
  type StateAwareRepairCapabilityV1,
} from "./playbook.js";
import type { PlaybookRegistration, PreparedStartV1, StartAdmissionV1 } from "./registry.js";

export const ASSESS_PLAYBOOK_NAME = "assess";

export const ASSESS_SEAL_POLICY: SealPolicyV1 = {
  schema_id: "penny.seal-policy.v1",
  schema_version: 1,
  skill: "assess",
  draft_phase: "authoring_assessment",
  seal_phase: "sealing_assessment",
  draft_schema: "penny.assessment-draft.v2",
  draft_schema_version: 2,
  draft_kind: "assessment-draft",
  product_kind: "semantic-core",
  correction_limit: null,
  diagnostic_schema: "penny.seal-diagnostic.v1",
  stall_on_identical_rejection: true,
};

export const ASSESS_AGENT_BY_STATE = {
  analyzing_assessment: "annie",
  authoring_assessment: "carren",
  verifying_assessment: "vera",
} as const;

type AssessWorkerState = keyof typeof ASSESS_AGENT_BY_STATE;
type AssessRepairGapKind = "analysis_gap" | "evidence_gap" | "assessment_product_gap";
type AssessRepairOwner = "annie" | "carren";

function isAssessWorkerState(value: string): value is AssessWorkerState {
  return Object.hasOwn(ASSESS_AGENT_BY_STATE, value);
}

export const ASSESS_FLOW = {
  states: [
    "intake",
    "analyzing_assessment",
    "authoring_assessment",
    "sealing_assessment",
    "verifying_assessment",
    "admitting_assessment",
    "complete",
    "incomplete",
    "cancelled",
  ],
  edges: [
    ["intake", "analyzing_assessment"],
    ["analyzing_assessment", "authoring_assessment"],
    ["authoring_assessment", "sealing_assessment"],
    ["sealing_assessment", "authoring_assessment"],
    ["sealing_assessment", "verifying_assessment"],
    ["verifying_assessment", "analyzing_assessment"],
    ["verifying_assessment", "authoring_assessment"],
    ["verifying_assessment", "admitting_assessment"],
    ["verifying_assessment", "incomplete"],
    ["admitting_assessment", "complete"],
  ],
} as const;

export const ASSESS_LIVENESS_POLICY = ordinaryLivenessPolicy({
  scope: "orchestrated-assess-workflow",
  preset: "ordinary-progress-lease-v3",
}) satisfies LivenessPolicy;

const FindingSchema = Type.String({ minLength: 1, maxLength: 4_096 });
const FindingsSchema = Type.Array(FindingSchema, { maxItems: 32 });
const EvidenceSchema = Type.Array(FindingSchema, { minItems: 1, maxItems: 64 });
const StrategyDeltaSchema = Type.String({ minLength: 1, maxLength: 4_096 });
const StageCompleteSummarySchema = Type.Object(
  { complete: Type.Literal(true) },
  { additionalProperties: false }
);

function verificationFailureSchema(gapKind: AssessRepairGapKind, repairOwner: AssessRepairOwner) {
  return Type.Object(
    {
      verdict: Type.Literal("FAIL"),
      gap_kind: Type.Literal(gapKind),
      repair_owner: Type.Literal(repairOwner),
      findings: Type.Array(FindingSchema, { minItems: 1, maxItems: 32 }),
      evidence: EvidenceSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  );
}

const VerificationSummarySchema = Type.Union([
  Type.Object(
    {
      verdict: Type.Literal("PASS"),
      gap_kind: Type.Literal("none"),
      repair_owner: Type.Literal("none"),
      findings: FindingsSchema,
      evidence: EvidenceSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      verdict: Type.Literal("UNVERIFIABLE"),
      gap_kind: Type.Literal("verification_incomplete"),
      repair_owner: Type.Literal("none"),
      findings: Type.Array(FindingSchema, { minItems: 1, maxItems: 32 }),
      evidence: EvidenceSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  ),
  verificationFailureSchema("analysis_gap", "annie"),
  verificationFailureSchema("evidence_gap", "annie"),
  verificationFailureSchema("assessment_product_gap", "carren"),
]);

function repairRoute(
  feedbackKind: AssessRepairGapKind,
  targetState: "analyzing_assessment" | "authoring_assessment"
) {
  return {
    schema_version: 1 as const,
    origin_state: "verifying_assessment",
    feedback_kind: feedbackKind,
    repair: { action: "transition" as const, target_state: targetState },
    budget: {
      counter: "iteration" as const,
      limit_source: "run.max_iterations" as const,
      reserved_attempts: 0 as const,
    },
    on_exhaustion: {
      action: "transition" as const,
      target_state: "incomplete",
      reset_counter: false,
    },
  };
}

export const ASSESS_SKILL_CONTRACT: SkillContract = {
  schema_version: 2,
  name: ASSESS_PLAYBOOK_NAME,
  objective:
    "Produce one durable evidence-linked non-numeric assessment from a closed inline target, criteria, supplied evidence, constraints, non-goals, and uncertainty through independent analysis, subjective assessment authorship, host sealing, objective validity verification, and deterministic current-product admission without external verification or action execution.",
  io: {
    request: {
      schema_version: 1,
      name: "assessment_request",
      direction: "input",
      transport: "inline_request",
      schema_id: "penny.assessment-request.v1",
      schema_version_required: 1,
      artifact_kind: null,
      source: "caller",
      min_items: 1,
      max_items: 1,
      semantic_product: false,
    },
    input_ports: [],
    active_output_ports: [
      {
        schema_version: 1,
        name: "assessment",
        direction: "output",
        transport: "artifact",
        schema_id: PRODUCT_IDENTITY.assessment.schema_id,
        schema_version_required: PRODUCT_IDENTITY.assessment.schema_version,
        artifact_kind: "semantic-core",
        source: "skill",
        min_items: 1,
        max_items: 1,
        semantic_product: true,
      },
    ],
  },
  behavior: {
    side_effects: {
      external_reads: "host_policy_only",
      external_mutations: "forbidden",
      filesystem_writes: "forbidden",
      allowed_relative_paths: [],
    },
    approval: { policy: "caller_skill_request", additional_approval_required: false },
    stopping: {
      budget_exhaustion: "incomplete",
      cancellation: "cancelled",
      blocking_ambiguity: "incomplete",
    },
    escalation: { out_of_scope_effect: "non_positive", sandbox_prevention_claim: false },
    violation_terminal: "incomplete",
  },
  guidance: {
    skill_root: ".pi/skills/assess/assets/prompts",
    resolution: "per_agent_phase",
    documentation: ["docs/agents/writing/standard.md", "docs/agents/writing/review.md"],
  },
  budget_policy: {
    schema_version: 1,
    policy_id: "penny.assess-budget.v1",
    resolver_id: "assessLivenessPolicy",
    admission_id: "LivenessController.admitInvocation",
    snapshot_id: "LivenessController.snapshot",
  },
  repair_routing: {
    schema_version: 1,
    routes: [
      repairRoute("analysis_gap", "analyzing_assessment"),
      repairRoute("evidence_gap", "analyzing_assessment"),
      repairRoute("assessment_product_gap", "authoring_assessment"),
    ],
  },
  completion_gate: {
    schema_version: 2,
    allowed_terminal_origins: ["admitting_assessment"],
    required_visited_states: [
      "analyzing_assessment",
      "authoring_assessment",
      "sealing_assessment",
      "verifying_assessment",
      "admitting_assessment",
    ],
    required_receipt_predicates: ["assess_latest_verified_assessment_dod.v1"],
    latest_product: {
      selector: "terminal_artifact",
      schema_id: PRODUCT_IDENTITY.assessment.schema_id,
      product_schema_version: PRODUCT_IDENTITY.assessment.schema_version,
      artifact_kind: "semantic-core",
      producing_state: "sealing_assessment",
    },
    unresolved_policy: { mode: "max_count", max_count: 0 },
  },
};

function selectedLatest(
  context: RunContext,
  predicate: (artifact: ArtifactRef) => boolean
): ArtifactRef | undefined {
  return [...context.selectedArtifacts]
    .reverse()
    .find((artifact) => artifact.run_id === context.identity.run_id && predicate(artifact));
}
function selectedBefore(
  context: RunContext,
  ref: ArtifactRef,
  predicate: (artifact: ArtifactRef) => boolean
): ArtifactRef | undefined {
  const position = context.selectedArtifacts.findIndex(
    (item) => item.artifact_id === ref.artifact_id
  );
  if (position < 0) return undefined;
  return [...context.selectedArtifacts.slice(0, position)].reverse().find(predicate);
}

function addSelectedArtifact(context: RunContext, artifact: ArtifactRef): boolean {
  const selected = context.selectedArtifacts.find(
    (candidate) => candidate.artifact_id === artifact.artifact_id
  );
  if (selected !== undefined) {
    if (canonicalJson(selected) !== canonicalJson(artifact)) {
      throw new Error("selected assessment artifact metadata diverged");
    }
    return false;
  }
  context.selectedArtifacts.push(structuredClone(artifact));
  return true;
}

function uniqueRefs(refs: readonly (ArtifactRef | undefined)[]): ArtifactRef[] {
  return [
    ...new Map(
      refs.flatMap((ref) => (ref === undefined ? [] : [[ref.artifact_id, ref] as const]))
    ).values(),
  ];
}

function admittedAssessmentRequestArtifact(context: RunContext): ArtifactRef {
  const request = selectedLatest(
    context,
    (artifact) => artifact.kind === "assessment-request" && artifact.phase === "intake"
  );
  if (request === undefined) throw new Error("admitted AssessmentRequest artifact is absent");
  return request;
}

function latestAnalysisArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) => artifact.kind === "agent-output" && artifact.phase === "analyzing_assessment"
  );
}

function latestDraftArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) => artifact.kind === "assessment-draft" && artifact.phase === "authoring_assessment"
  );
}

function latestAssessmentArtifact(context: RunContext): ArtifactRef | undefined {
  return [...context.selectedArtifacts]
    .reverse()
    .find(
      (artifact) =>
        artifact.run_id === context.identity.run_id &&
        artifact.kind === "semantic-core" &&
        artifact.phase === "sealing_assessment" &&
        artifact.content_schema?.schema_id === PRODUCT_IDENTITY.assessment.schema_id &&
        artifact.content_schema.schema_version === PRODUCT_IDENTITY.assessment.schema_version
    );
}

function latestVeraReportArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) => artifact.kind === "agent-output" && artifact.phase === "verifying_assessment"
  );
}

function latestSealFeedbackArtifact(context: RunContext): ArtifactRef | undefined {
  const anchor = latestAssessmentArtifact(context);
  const anchorIndex =
    anchor === undefined
      ? -1
      : context.selectedArtifacts.map((ref) => ref.artifact_id).lastIndexOf(anchor.artifact_id);
  // Checkpoint selection order, never global artifact version or imported products.
  return [...context.selectedArtifacts.slice(anchorIndex + 1)]
    .reverse()
    .find(
      (ref) =>
        ref.run_id === context.identity.run_id &&
        ref.phase === "sealing_assessment" &&
        ref.kind === "seal-diagnostic" &&
        ref.content_schema?.schema_id === "penny.seal-diagnostic.v1"
    );
}

function currentSealDiagnostic(context: RunContext, store: ArtifactHostStore) {
  const ref = latestSealFeedbackArtifact(context);
  if (ref === undefined) return undefined;
  const bytes = store.readById(ref.artifact_id);
  const value: unknown = JSON.parse(bytes.toString("utf8"));
  const diagnostic = validateSealDiagnostic(value, runSealPolicy(context, ASSESS_SEAL_POLICY));
  if (
    canonicalJson(diagnostic) !== bytes.toString("utf8") ||
    ref.content_digest !== sha256(bytes) ||
    diagnostic.rejected_draft_ref.run_id !== context.identity.run_id ||
    canonicalJson(diagnostic.epoch_anchor_ref) !==
      canonicalJson(latestAssessmentArtifact(context) ?? null) ||
    canonicalJson(store.refById(ref.artifact_id)) !== canonicalJson(ref)
  )
    throw new Error("current seal diagnostic has invalid custody or epoch");
  return { ref, diagnostic };
}

function latestValidityReceiptArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) =>
      artifact.kind === "assessment-validity-receipt" &&
      artifact.phase === "admitting_assessment" &&
      artifact.branch_id === "validity"
  );
}

function latestIntegrityArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(context, (artifact) => artifact.kind === "assessment-product-integrity");
}

function latestEnvelopeArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(context, (artifact) => artifact.kind === "assessment-product-envelope");
}

const LEGACY_ASSESS_EFFECT_SCHEMAS = new Set([
  "penny.assessment-draft.v1",
  "penny.assessment.v1",
  "penny.assessment-validity-receipt.v1",
  "penny.assessment-product-integrity.v1",
  "penny.assessment-product-envelope.v1",
]);

function legacyAssessmentEffectArtifact(context: RunContext): ArtifactRef | undefined {
  return context.selectedArtifacts.find((artifact) =>
    LEGACY_ASSESS_EFFECT_SCHEMAS.has(artifact.content_schema?.schema_id ?? "")
  );
}

function canonicalAssessmentRequest(
  store: Pick<ArtifactReader, "readById">,
  context: RunContext
): AssessmentRequest {
  const artifact = admittedAssessmentRequestArtifact(context);
  const bytes = store.readById(artifact.artifact_id).toString("utf8");
  let value: unknown;
  try {
    value = JSON.parse(bytes);
  } catch {
    throw new Error("admitted AssessmentRequest artifact is not JSON");
  }
  const request = validateAssessmentRequest(value);
  if (canonicalJson(request) !== bytes) {
    throw new Error("admitted AssessmentRequest artifact is not canonical JSON");
  }
  return request;
}

function persistAssessmentRequestArtifact(input: {
  readonly request: AssessmentRequest;
  readonly runId: string;
  readonly store?: ArtifactHostStore;
}): ArtifactRef | undefined {
  const store = input.store;
  if (store === undefined) return undefined;
  const operationId = `assessment-request:${sha256(input.runId).slice(0, 32)}`;
  const metadata: OutputArtifactMetadata = {
    schema_version: 2,
    run_id: input.runId,
    phase: "intake",
    branch_id: null,
    kind: "assessment-request",
    operation_id: operationId,
    version: 1,
    producer: "host:request-admission",
    media_type: "application/json",
    content_schema: { schema_id: "penny.assessment-request.v1", schema_version: 1 },
    parent_ref: null,
    upstream_refs: [],
  };
  const content = canonicalJson(validateAssessmentRequest(input.request));
  const existing = store.refFor(input.runId, "intake", null, "assessment-request", operationId, 1);
  const artifact = existing ?? store.persist({ metadata, content });
  if (
    store.lastVersion(input.runId, "intake", null, "assessment-request", operationId) !== 1 ||
    canonicalJson(store.metadata(artifact)) !== canonicalJson(metadata) ||
    store.readById(artifact.artifact_id).toString("utf8") !== content
  ) {
    throw new Error("durable assessment request artifact diverged");
  }
  const reread = store.refById(artifact.artifact_id);
  if (reread === undefined || canonicalJson(reread) !== canonicalJson(artifact)) {
    throw new Error("durable assessment request artifact failed manifest re-read");
  }
  store.select(reread);
  return reread;
}

export const ASSESS_START_ADMISSION: StartAdmissionV1 = {
  schema_id: "penny.assessment-request.v1",
  schema_version: 1,
  prepare: (request): PreparedStartV1 => {
    if (request.input_artifacts !== undefined) {
      throw new Error(
        "Assess requires a closed inline target and rejects binding caller artifact inputs"
      );
    }
    const assessmentRequest = canonicalizeAssessmentRequest({
      goal: request.goal,
      constraints: request.constraints,
    });
    return {
      schema_id: "penny.assessment-request.v1",
      schema_version: 1,
      request,
      goal: assessmentRequest.assessment_purpose,
      constraints: assessmentRequestConstraints(assessmentRequest),
      admission_data: assessmentRequest,
    };
  },
  materialize: (prepared, host) => {
    const request = validateAssessmentRequest(prepared.admission_data);
    const requestRef = persistAssessmentRequestArtifact({
      request,
      runId: host.run_id,
      ...(host.artifactStore === undefined ? {} : { store: host.artifactStore }),
    });
    return requestRef === undefined ? [] : [requestRef];
  },
};

function outputMetadata(
  context: RunContext,
  state: AssessWorkerState,
  upstreamRefs: readonly ArtifactRef[],
  revisions?: ArtifactRevisionLookup
): OutputArtifactMetadata {
  const specialized =
    state === "authoring_assessment"
      ? {
          artifactKind: "assessment-draft",
          mediaType: "text/plain; charset=utf-8",
          contentSchema: { schema_id: "penny.assessment-draft.v2", schema_version: 2 },
        }
      : {};
  return buildOutputArtifactMetadata({
    context,
    phase: state,
    agent: ASSESS_AGENT_BY_STATE[state],
    branchId: null,
    upstreamRefs,
    ...(revisions === undefined ? {} : { revisions }),
    ...specialized,
  });
}

function refsForState(context: RunContext, state: AssessWorkerState): readonly ArtifactRef[] {
  const request = admittedAssessmentRequestArtifact(context);
  const analysis = latestAnalysisArtifact(context);
  const draft = latestDraftArtifact(context);
  const assessment = latestAssessmentArtifact(context);
  const vera = latestVeraReportArtifact(context);
  const sealFeedback = latestSealFeedbackArtifact(context);
  if (state === "analyzing_assessment") {
    return uniqueRefs([request, analysis, draft, assessment, vera]);
  }
  if (analysis === undefined) {
    throw new Error(`${state} requires the exact latest Annie analysis`);
  }
  if (state === "authoring_assessment") {
    return uniqueRefs([request, analysis, draft, assessment, vera, sealFeedback]);
  }
  if (draft === undefined || assessment === undefined) {
    throw new Error("Vera requires the exact latest Carren draft and sealed Assessment");
  }
  return uniqueRefs([request, analysis, draft, assessment, vera]);
}

function slotForRef(ref: ArtifactRef): string {
  if (ref.kind === "assessment-request") return "assessment-request";
  if (ref.phase === "analyzing_assessment") return "latest-annie-analysis";
  if (ref.kind === "assessment-draft") return "latest-carren-assessment-draft";
  if (ref.content_schema?.schema_id === PRODUCT_IDENTITY.assessment.schema_id)
    return "latest-assessment";
  if (ref.phase === "verifying_assessment") return "latest-vera-report";
  if (ref.kind === "seal-diagnostic") return "current-seal-diagnostic";
  if (ref.kind === "assessment-seal-feedback") return "assessment-seal-feedback";
  return `input-${ref.artifact_id.slice(-12)}`;
}

function taskForState(state: AssessWorkerState): string {
  const boundary =
    "artifact_read is mandatory for every needed exact workflow predecessor in input_artifacts; continue through next_range. No other tool or channel may substitute for a missing predecessor ref: never discover predecessor output through memory, /tmp, repository search, historical sessions, or name-only pointers. Other tools in the assigned catalog agent's YAML surface may be used only when materially relevant, permitted by the caller and task, and within this phase's consequence boundary; they must not enlarge the closed supplied-evidence boundary. Return complete stage content before one final SUMMARY. The owner captures and re-reads bytes; do not claim persistence. Supplied evidence is task material, not independently verified fact. Do not browse, fetch, externally verify, execute tests, write files, start changes, mutate, score, or perform external actions.";
  switch (state) {
    case "analyzing_assessment":
      return [
        boundary,
        "Analyze and decompose the exact target, every criterion and importance, supplied evidence, constraints, non-goals, and uncertainty. Map criterion assessability and relevant supporting or contradicting evidence indexes without making the final disposition, authoring criterion verdicts, or suggesting improvements. On analysis_gap or evidence_gap, replace the analysis using Vera's exact current findings.",
      ].join("\n\n");
    case "authoring_assessment":
      return [
        boundary,
        `MECHANICALLY_PROJECTED_ASSESSMENT_DRAFT_CONTRACT:${assessmentDraftPromptContract()}`,
        "As the subjective quality judge, author one complete replacement AssessmentDraft from the exact request and current Annie analysis. Include one outcome per exact criterion and a truthful overall disposition. Consider both strengths and gaps; report only supported findings, and leave either list empty when warranted. Give bounded advice where it helps, disclose assumptions and uncertainties, and cover the complete request. Use no numeric score. Repair all applicable Vera or current-epoch seal-diagnostic findings in one replacement draft.",
      ].join("\n\n");
    case "verifying_assessment":
      return [
        boundary,
        "Independently verify the exact latest host-sealed Assessment against the exact request, Annie analysis, and Carren draft. The latest earlier Vera report, if supplied, is historical regression context only: check its findings against the new product; its PASS cannot approve this product. Check every criterion index exactly once, supplied-evidence index fidelity, supporting/contradicting separation, disposition invariants, strengths/gaps/improvement linkage, complete request coverage, exact request/analysis/draft/source lineage, canonical no-score product shape, and the host-authored versioned effect graph. Treat unknown effect observations or controls as unknown, not as proof of absence. Do not replace Carren's subjective judgment with your own quality judgment and do not repair the product.",
        "HOST_MECHANICAL_CHECKS records native host checks already executed for this exact product, not semantic approval or effect absence. Do not compute hashes or request post-review receipts, integrity or envelopes. Unknown effect evidence alone is not a defect. PASS only when every objective check holds. FAIL uses analysis_gap/annie for target or criterion decomposition defects, evidence_gap/annie for supplied-evidence mapping defects, or assessment_product_gap/carren for authored product defects. When required verification evidence or capability is unavailable, use UNVERIFIABLE/verification_incomplete/none with findings and evidence limitations; no author repair or positive admission follows. This differs from a valid inconclusive product. The complete source SUMMARY is the closed judgment; routing repair may preserve it but never invent or strengthen it. Never emit a target state.",
      ].join("\n\n");
  }
}

function persistVersionedHostArtifact(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly phase: "sealing_assessment" | "admitting_assessment";
  readonly branchId: string | null;
  readonly kind: string;
  readonly operationLabel: string;
  readonly producer: string;
  readonly contentSchema: { readonly schema_id: string; readonly schema_version: number };
  readonly upstreamRefs: readonly ArtifactRef[];
  readonly content: string | Uint8Array;
}): { readonly artifact: ArtifactRef; readonly added: boolean } {
  const operationId = `assess-${input.operationLabel}:${sha256(input.context.identity.run_id).slice(0, 32)}`;
  const bytes =
    typeof input.content === "string"
      ? Buffer.from(input.content, "utf8")
      : Buffer.from(input.content);
  const parent = selectedLatest(
    input.context,
    (artifact) =>
      artifact.phase === input.phase &&
      artifact.branch_id === input.branchId &&
      artifact.kind === input.kind &&
      artifact.operation_id === operationId
  );
  if (
    parent !== undefined &&
    parent.content_digest === sha256(bytes) &&
    canonicalJson(input.store.metadata(parent).upstream_refs) === canonicalJson(input.upstreamRefs)
  ) {
    if (!input.store.readById(parent.artifact_id).equals(bytes)) {
      throw new Error(`selected host artifact '${parent.artifact_id}' failed exact re-read`);
    }
    input.store.select(parent);
    return { artifact: parent, added: false };
  }
  const version = (parent?.version ?? 0) + 1;
  const metadata: OutputArtifactMetadata = {
    schema_version: 2,
    run_id: input.context.identity.run_id,
    phase: input.phase,
    branch_id: input.branchId,
    kind: input.kind,
    operation_id: operationId,
    version,
    producer: input.producer,
    media_type: "application/json",
    content_schema: input.contentSchema,
    parent_ref: parent ?? null,
    upstream_refs: [...input.upstreamRefs],
  };
  const storedVersion = input.store.lastVersion(
    input.context.identity.run_id,
    input.phase,
    input.branchId,
    input.kind,
    operationId
  );
  if (storedVersion > version) throw new Error(`host artifact '${operationId}' ledger advanced`);
  const orphan = input.store.refFor(
    input.context.identity.run_id,
    input.phase,
    input.branchId,
    input.kind,
    operationId,
    version
  );
  const artifact = orphan ?? input.store.persist({ metadata, content: bytes });
  if (
    canonicalJson(input.store.metadata(artifact)) !== canonicalJson(metadata) ||
    !input.store.readById(artifact.artifact_id).equals(bytes)
  ) {
    throw new Error(`host artifact '${operationId}' diverged at version ${version}`);
  }
  const reread = input.store.refById(artifact.artifact_id);
  if (reread === undefined || canonicalJson(reread) !== canonicalJson(artifact)) {
    throw new Error(`host artifact '${artifact.artifact_id}' failed manifest re-read`);
  }
  input.store.select(reread);
  return { artifact: reread, added: addSelectedArtifact(input.context, reread) };
}

/** Product adapter retains the native revision/producer contract required by review receipts.
 * The owner selection is versioned by successful same-run product; an orphan at the
 * next revision must bind the exact draft, inputs and canonical product or conflict.
 */
function persistSealedAssessment(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly request: ArtifactRef;
  readonly analysis: ArtifactRef;
  readonly draft: ArtifactRef;
  readonly draftValue: AssessmentDraft;
}): { readonly artifact: ArtifactRef; readonly added: boolean } {
  const assessment = sealAssessmentDraft({
    request: canonicalAssessmentRequest(input.store, input.context),
    draft: input.draftValue,
    requestRef: input.request,
    analysisRef: input.analysis,
    draftRef: input.draft,
    effectEvidence: unknownEffectEvidenceGraph({
      runId: input.context.identity.run_id,
      phases: ASSESS_EFFECT_PHASES,
    }),
  });
  const attempt = sealAttempt({
    store: input.store,
    policy: runSealPolicy(input.context, ASSESS_SEAL_POLICY),
    registered_policy_sha256: sealPolicySha256(runSealPolicy(input.context, ASSESS_SEAL_POLICY)),
    run_id: input.context.identity.run_id,
    branch_id: null,
    phase: runSealPolicy(input.context, ASSESS_SEAL_POLICY).seal_phase,
    draft_ref: input.draft,
    epoch_anchor_ref: latestAssessmentArtifact(input.context) ?? null,
    previous_diagnostic_ref: null,
    rejection_ordinal: 0,
    project: () => ({
      status: "sealed",
      content: canonicalJson(assessment),
      content_schema: PRODUCT_IDENTITY.assessment,
      upstream_refs: [input.request, input.analysis],
      revision_parent_ref: null,
    }),
    validate_product_bytes: (bytes, ref) => {
      validateCanonicalAssessmentBytes(bytes, ref);
    },
  });
  if (attempt.status !== "sealed")
    throw new Error(
      `assess seal host fault: ${attempt.status === "fault" ? attempt.code : "unexpected rejection"}`
    );
  return {
    artifact: attempt.product_ref,
    added: addSelectedArtifact(input.context, attempt.product_ref),
  };
}

function eventString(value: JsonValue | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** One accepted artifact maps to one event-type-scoped execution group. */
function exactAcceptedExecutionGroup(input: {
  readonly context: RunContext;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly artifact: ArtifactRef;
}): { readonly routed: PhaseResult; readonly receiptIds: readonly string[] } {
  const expectedAgent = input.artifact.producer.startsWith("agent:")
    ? input.artifact.producer.slice("agent:".length)
    : undefined;
  if (expectedAgent === undefined || expectedAgent.length === 0) {
    throw new Error(`assessment artifact '${input.artifact.artifact_id}' has no agent producer`);
  }
  const matches: Array<{ routed: PhaseResult; receiptIds: readonly string[] }> = [];
  for (const event of input.checkpointer.events(input.context.identity.run_id)) {
    if (event.eventType === "phase_result_accepted") {
      const acceptedId = eventString(event.payload.receipt_id);
      const result =
        acceptedId === undefined ? undefined : input.checkpointer.receiptResultById(acceptedId);
      if (
        acceptedId !== undefined &&
        result !== undefined &&
        result.run_id === input.context.identity.run_id &&
        result.state_id === input.artifact.phase &&
        result.agent === expectedAgent &&
        (result.branch_id ?? null) === input.artifact.branch_id &&
        result.worker_receipt.receipt_id === acceptedId &&
        canonicalJson(result.output_artifact) === canonicalJson(input.artifact)
      ) {
        matches.push({ routed: result, receiptIds: [acceptedId] });
      }
    }
    if (event.eventType === "routing_repair_accepted") {
      const sourceId = eventString(event.payload.source_receipt_id);
      const repairId = eventString(event.payload.repair_receipt_id);
      const source =
        sourceId === undefined ? undefined : input.checkpointer.receiptResultById(sourceId);
      const repair =
        repairId === undefined ? undefined : input.checkpointer.receiptResultById(repairId);
      if (
        sourceId !== undefined &&
        repairId !== undefined &&
        source !== undefined &&
        repair !== undefined &&
        source.run_id === input.context.identity.run_id &&
        repair.run_id === input.context.identity.run_id &&
        source.state_id === input.artifact.phase &&
        repair.state_id === input.artifact.phase &&
        source.agent === expectedAgent &&
        repair.agent === expectedAgent &&
        (source.branch_id ?? null) === input.artifact.branch_id &&
        (repair.branch_id ?? null) === input.artifact.branch_id &&
        canonicalJson(source.output_artifact) === canonicalJson(input.artifact) &&
        repair.output_artifact.kind === "routing-metadata"
      ) {
        matches.push({ routed: repair, receiptIds: [sourceId, repairId] });
      }
    }
  }
  if (matches.length !== 1) {
    throw new Error(
      `assessment artifact '${input.artifact.artifact_id}' requires exactly one accepted execution group`
    );
  }
  const match = matches[0];
  if (match === undefined) throw new Error("accepted assessment execution group is absent");
  return match;
}

interface AssessmentSubject {
  readonly request: ArtifactRef;
  readonly analysis: ArtifactRef;
  readonly draft: ArtifactRef;
  readonly assessment: ArtifactRef;
}

function currentAssessmentSubject(context: RunContext): AssessmentSubject {
  const request = admittedAssessmentRequestArtifact(context);
  const analysis = latestAnalysisArtifact(context);
  const draft = latestDraftArtifact(context);
  const assessment = latestAssessmentArtifact(context);
  if (analysis === undefined || draft === undefined || assessment === undefined) {
    throw new Error("latest assessment subject is incomplete");
  }
  return { request, analysis, draft, assessment };
}

function subjectRefs(subject: AssessmentSubject): readonly ArtifactRef[] {
  return [subject.request, subject.analysis, subject.draft, subject.assessment];
}

/** Re-run native validators over the exact current operands before making host claims. */
function validatedAssessmentSubject(context: RunContext, store: ArtifactHostStore) {
  const subject = currentAssessmentSubject(context);
  for (const ref of subjectRefs(subject)) {
    const bytes = store.readById(ref.artifact_id);
    if (
      canonicalJson(store.refById(ref.artifact_id)) !== canonicalJson(ref) ||
      bytes.length !== ref.byte_length ||
      sha256(bytes) !== ref.content_digest
    )
      throw new Error("assessment subject custody diverged");
  }
  const request = canonicalAssessmentRequest(store, context);
  const draft = parsePersistedAssessmentDraft(store.readById(subject.draft.artifact_id), {
    request,
  }).draft;
  const assessment = validateCanonicalAssessmentBytes(
    store.readById(subject.assessment.artifact_id),
    subject.assessment
  );
  assertAssessmentLineage({
    assessment,
    request,
    draft,
    requestRef: subject.request,
    analysisRef: subject.analysis,
    draftRef: subject.draft,
    effectEvidence: assessment.effect_evidence,
  });
  return { subject, draft };
}

function assessmentMechanicalChecks(context: RunContext, store: ArtifactHostStore): string {
  const { subject } = validatedAssessmentSubject(context, store);
  return canonicalJson({
    schema_version: 1,
    product_ref: subject.assessment,
    source_refs: [subject.request, subject.analysis, subject.draft],
    checks: [
      "exact_source_ref_custody",
      "canonical_request",
      "parsed_authored_draft",
      "canonical_product_bytes_and_digest",
      "exact_source_lineage",
      "effect_graph_shape_and_scope",
    ],
    scope: "host_mechanical_only_not_semantic_or_effect_absence",
  });
}

function acceptedVerificationEvidence(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly subject: AssessmentSubject;
}):
  | {
      readonly report: ArtifactRef;
      readonly result: PhaseResult;
      readonly receiptIds: readonly string[];
    }
  | undefined {
  for (const event of [...input.checkpointer.events(input.context.identity.run_id)].reverse()) {
    if (eventString(event.payload.state_id) !== "verifying_assessment") continue;
    let sourceId: string | undefined;
    let repairId: string | undefined;
    if (event.eventType === "phase_result_accepted") {
      sourceId = eventString(event.payload.receipt_id);
    } else if (event.eventType === "routing_repair_accepted") {
      sourceId = eventString(event.payload.source_receipt_id);
      repairId = eventString(event.payload.repair_receipt_id);
    } else {
      continue;
    }
    const source =
      sourceId === undefined ? undefined : input.checkpointer.receiptResultById(sourceId);
    const routed = repairId === undefined ? source : input.checkpointer.receiptResultById(repairId);
    const priorVera =
      source === undefined
        ? undefined
        : selectedBefore(
            input.context,
            source.output_artifact,
            (artifact) =>
              artifact.kind === "agent-output" && artifact.phase === "verifying_assessment"
          );
    const expectedUpstreams = uniqueRefs([...subjectRefs(input.subject), priorVera]);
    if (
      source === undefined ||
      routed === undefined ||
      source.run_id !== input.context.identity.run_id ||
      routed.run_id !== input.context.identity.run_id ||
      source.state_id !== "verifying_assessment" ||
      source.agent !== "vera" ||
      routed.details.verdict !== "PASS" ||
      canonicalJson(input.store.metadata(source.output_artifact).upstream_refs) !==
        canonicalJson(expectedUpstreams)
    ) {
      continue;
    }
    return {
      report: source.output_artifact,
      result: routed,
      receiptIds:
        repairId === undefined
          ? [source.worker_receipt.receipt_id]
          : [source.worker_receipt.receipt_id, routed.worker_receipt.receipt_id],
    };
  }
  return undefined;
}

function readCanonicalJson<T>(
  store: Pick<ArtifactReader, "readById">,
  artifact: ArtifactRef,
  validate: (value: unknown) => T
): T {
  const bytes = store.readById(artifact.artifact_id).toString("utf8");
  let value: unknown;
  try {
    value = JSON.parse(bytes);
  } catch {
    throw new Error(`artifact '${artifact.artifact_id}' is not JSON`);
  }
  const parsed = validate(value);
  if (canonicalJson(parsed) !== bytes) {
    throw new Error(`artifact '${artifact.artifact_id}' is not canonical`);
  }
  return parsed;
}

function matchingValidityReceipt(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly subject: AssessmentSubject;
  readonly evidence: {
    readonly report: ArtifactRef;
    readonly result: PhaseResult;
  };
}): { readonly artifact: ArtifactRef; readonly value: AssessmentValidityReceipt } | undefined {
  const artifact = latestValidityReceiptArtifact(input.context);
  if (artifact === undefined) return undefined;
  const value = readCanonicalJson(input.store, artifact, validateAssessmentValidityReceipt);
  return canonicalJson(value.request_ref) === canonicalJson(input.subject.request) &&
    canonicalJson(value.analysis_ref) === canonicalJson(input.subject.analysis) &&
    canonicalJson(value.draft_ref) === canonicalJson(input.subject.draft) &&
    canonicalJson(value.assessment_ref) === canonicalJson(input.subject.assessment) &&
    canonicalJson(value.vera_report_ref) === canonicalJson(input.evidence.report) &&
    value.execution_receipt_id === input.evidence.result.worker_receipt.receipt_id &&
    value.execution_result_sha256 === sha256(canonicalJson(input.evidence.result)) &&
    value.created_at === input.evidence.result.worker_receipt.ended_at
    ? { artifact, value }
    : undefined;
}

function ensureValidityReceipt(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly effectEvidenceProvider?: EffectEvidenceProviderV1;
}): {
  readonly artifact: ArtifactRef;
  readonly value: AssessmentValidityReceipt;
  readonly added: boolean;
} {
  const subject = currentAssessmentSubject(input.context);
  const evidence = acceptedVerificationEvidence({ ...input, subject });
  if (evidence === undefined) throw new Error("latest-product Vera PASS is absent");
  const existing = matchingValidityReceipt({ ...input, subject, evidence });
  if (existing !== undefined) return { ...existing, added: false };
  const body: Omit<AssessmentValidityReceipt, "receipt_id"> = {
    schema_id: "penny.assessment-validity-receipt.v2",
    schema_version: 2,
    run_id: input.context.identity.run_id,
    verdict: "PASS",
    reviewer: "vera",
    request_ref: subject.request,
    analysis_ref: subject.analysis,
    draft_ref: subject.draft,
    assessment_ref: subject.assessment,
    vera_report_ref: evidence.report,
    execution_receipt_id: evidence.result.worker_receipt.receipt_id,
    execution_result_sha256: sha256(canonicalJson(evidence.result)),
    created_at: evidence.result.worker_receipt.ended_at,
    effect_evidence: collectEffectEvidence({
      runId: input.context.identity.run_id,
      phases: ASSESS_EFFECT_PHASES,
      ...(input.effectEvidenceProvider === undefined
        ? {}
        : { provider: input.effectEvidenceProvider }),
    }),
    minted_by: "host:assessment-validity-authority",
  };
  const value = validateAssessmentValidityReceipt({
    ...body,
    receipt_id: assessmentValidityReceiptId(body),
  });
  const persisted = persistVersionedHostArtifact({
    context: input.context,
    store: input.store,
    phase: "admitting_assessment",
    branchId: "validity",
    kind: "assessment-validity-receipt",
    operationLabel: "validity-receipt",
    producer: "host:assessment-validity-authority",
    contentSchema: { schema_id: "penny.assessment-validity-receipt.v2", schema_version: 2 },
    upstreamRefs: [...subjectRefs(subject), evidence.report],
    content: canonicalJson(value),
  });
  return { ...persisted, value };
}

function exactExecutionReceiptIds(input: {
  readonly context: RunContext;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly artifacts: readonly ArtifactRef[];
}): string[] {
  const artifactIds = input.artifacts.map((artifact) => artifact.artifact_id);
  if (new Set(artifactIds).size !== artifactIds.length) {
    throw new Error("assessment execution-evidence artifacts must be unique");
  }
  const ids = input.artifacts.flatMap(
    (artifact) => exactAcceptedExecutionGroup({ ...input, artifact }).receiptIds
  );
  if (new Set(ids).size !== ids.length) {
    throw new Error("assessment execution receipt IDs must map one-to-one to exact artifacts");
  }
  return ids;
}

function ensureProductIntegrity(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly validity: {
    readonly artifact: ArtifactRef;
    readonly value: AssessmentValidityReceipt;
  };
}): {
  readonly artifact: ArtifactRef;
  readonly value: AssessmentProductIntegrity;
  readonly added: boolean;
} {
  const subject = currentAssessmentSubject(input.context);
  const request = canonicalAssessmentRequest(input.store, input.context);
  const draft = parsePersistedAssessmentDraft(input.store.readById(subject.draft.artifact_id), {
    request,
  }).draft;
  const assessment = validateCanonicalAssessmentBytes(
    input.store.readById(subject.assessment.artifact_id),
    subject.assessment
  );
  assertAssessmentLineage({
    assessment,
    request,
    draft,
    requestRef: subject.request,
    analysisRef: subject.analysis,
    draftRef: subject.draft,
    effectEvidence: assessment.effect_evidence,
  });
  const executionReceiptIds = exactExecutionReceiptIds({
    context: input.context,
    checkpointer: input.checkpointer,
    artifacts: [subject.analysis, subject.draft, input.validity.value.vera_report_ref],
  });
  const body: Omit<AssessmentProductIntegrity, "integrity_id"> = {
    schema_id: "penny.assessment-product-integrity.v2",
    schema_version: 2,
    status: "PASS",
    request_ref: subject.request,
    analysis_ref: subject.analysis,
    draft_ref: subject.draft,
    assessment_ref: subject.assessment,
    vera_report_ref: input.validity.value.vera_report_ref,
    validity_receipt_ref: input.validity.artifact,
    execution_receipt_ids: executionReceiptIds,
    checks: [
      "canonical_assessment",
      "exact_criterion_coverage",
      "exact_evidence_indexes",
      "disposition_invariants",
      "exact_source_lineage",
      "latest_vera_pass",
      "signed_worker_evidence",
      "current_product_receipt",
      "effect_evidence_consistency",
    ],
    product_effect_evidence_sha256: effectEvidenceSha256(assessment.effect_evidence),
    effect_evidence: input.validity.value.effect_evidence,
  };
  const value = validateAssessmentProductIntegrity({
    ...body,
    integrity_id: assessmentProductIntegrityId(body),
  });
  const persisted = persistVersionedHostArtifact({
    context: input.context,
    store: input.store,
    phase: "admitting_assessment",
    branchId: "integrity",
    kind: "assessment-product-integrity",
    operationLabel: "product-integrity",
    producer: "host:assessment-product-validator",
    contentSchema: { schema_id: "penny.assessment-product-integrity.v2", schema_version: 2 },
    upstreamRefs: [
      ...subjectRefs(subject),
      input.validity.value.vera_report_ref,
      input.validity.artifact,
    ],
    content: canonicalJson(value),
  });
  return { ...persisted, value };
}

function ensureProductEnvelope(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly validity: {
    readonly artifact: ArtifactRef;
    readonly value: AssessmentValidityReceipt;
  };
  readonly integrity: ArtifactRef;
}): {
  readonly artifact: ArtifactRef;
  readonly value: AssessmentProductEnvelope;
  readonly added: boolean;
} {
  const subject = currentAssessmentSubject(input.context);
  const body: Omit<AssessmentProductEnvelope, "envelope_id"> = {
    schema_id: "penny.assessment-product-envelope.v2",
    schema_version: 2,
    run_id: input.context.identity.run_id,
    status: "complete",
    request_ref: subject.request,
    analysis_ref: subject.analysis,
    draft_ref: subject.draft,
    assessment_ref: subject.assessment,
    vera_report_ref: input.validity.value.vera_report_ref,
    validity_receipt_ref: input.validity.artifact,
    integrity_ref: input.integrity,
    effect_evidence: input.validity.value.effect_evidence,
  };
  const value = validateAssessmentProductEnvelope({
    ...body,
    envelope_id: assessmentProductEnvelopeId(body),
  });
  const persisted = persistVersionedHostArtifact({
    context: input.context,
    store: input.store,
    phase: "admitting_assessment",
    branchId: null,
    kind: "assessment-product-envelope",
    operationLabel: "product-envelope",
    producer: "host:assessment-product-validator",
    contentSchema: { schema_id: "penny.assessment-product-envelope.v2", schema_version: 2 },
    upstreamRefs: [
      ...subjectRefs(subject),
      input.validity.value.vera_report_ref,
      input.validity.artifact,
      input.integrity,
    ],
    content: canonicalJson(value),
  });
  return { ...persisted, value };
}

function verificationEvaluation(details: Record<string, JsonValue>): EvaluationResult | null {
  if (details.verdict === "UNVERIFIABLE") return null;
  if (details.verdict === "PASS") {
    if (details.gap_kind !== "none" || details.repair_owner !== "none") {
      throw new Error("Vera PASS must use gap_kind=none and repair_owner=none");
    }
    return null;
  }
  const gap = details.gap_kind;
  const expectedOwner = gap === "assessment_product_gap" ? "carren" : "annie";
  if (
    (gap !== "analysis_gap" && gap !== "evidence_gap" && gap !== "assessment_product_gap") ||
    details.repair_owner !== expectedOwner
  ) {
    throw new Error("Vera FAIL requires one closed Assess gap with its matching repair owner");
  }
  const findings = Array.isArray(details.findings)
    ? details.findings.filter((finding): finding is string => typeof finding === "string")
    : [];
  return {
    schema_version: 2,
    kind: gap,
    detail: `verifying_assessment returned FAIL with ${findings.length} finding(s)`,
    findings: findings.slice(0, 32),
    strategy_delta:
      typeof details.strategy_delta === "string" && details.strategy_delta.trim().length > 0
        ? details.strategy_delta
        : `Replace the ${gap} without external verification or actions.`,
  };
}

function bestPartial(context: RunContext): ArtifactRef | undefined {
  return (
    latestAssessmentArtifact(context) ??
    latestDraftArtifact(context) ??
    latestAnalysisArtifact(context)
  );
}

export class AssessPlaybook
  implements
    PlaybookCore,
    HostContinuationCapabilityV1,
    LivenessTerminalCapabilityV1,
    StateAwareRepairCapabilityV1,
    RepairExhaustionCapabilityV1,
    RepairProgressCapabilityV1,
    RoutingRepairCapabilityV1
{
  constructor(
    private readonly revisions?: ArtifactRevisionLookup,
    private readonly artifactStore?: ArtifactHostStore,
    private readonly checkpointer?: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"],
    private readonly hostFault?: (point: string) => void,
    private readonly effectEvidenceProvider?: EffectEvidenceProviderV1
  ) {}

  initialize(context: RunContext): Directive {
    if (context.identity.playbook !== ASSESS_PLAYBOOK_NAME) {
      throw new Error(`AssessPlaybook cannot run playbook '${context.identity.playbook}'`);
    }
    context.transition("analyzing_assessment");
    return this.dispatch(context);
  }

  dispatch(context: RunContext): Directive {
    if (!isAssessWorkerState(context.stateId)) {
      throw new Error(`cannot dispatch assess state '${context.stateId}'`);
    }
    const state = context.stateId;
    if (state === "authoring_assessment" && latestSealFeedbackArtifact(context) !== undefined) {
      if (this.artifactStore === undefined) throw new Error("seal diagnostic store is absent");
      currentSealDiagnostic(context, this.artifactStore);
    }
    let task = taskForState(state);
    if (state === "verifying_assessment") {
      try {
        if (this.artifactStore === undefined) throw new Error("assessment store is absent");
        task += `\n\nHOST_MECHANICAL_CHECKS:${assessmentMechanicalChecks(context, this.artifactStore)}`;
      } catch {
        return this.mechanicalValidationFailure(context);
      }
    }
    const refs = refsForState(context, state);
    const next = validateDirective({
      schema_version: 2,
      action: "invoke_agent",
      identity: context.identity,
      state_id: state,
      agent: ASSESS_AGENT_BY_STATE[state],
      attempt: context.stepCount,
      trust_profile: context.trustProfile,
      task,
      input_artifacts: {
        schema_version: 2,
        artifacts: refs.map((ref) => ({ slot: slotForRef(ref), ref })),
      },
      output_artifact: outputMetadata(context, state, refs, this.revisions),
    });
    context.pendingDirective = next;
    context.status = "running";
    return next;
  }

  evaluateRepair(
    _context: RunContext,
    state: string,
    details: Record<string, JsonValue>
  ): EvaluationResult | null {
    return state === "verifying_assessment" ? verificationEvaluation(details) : null;
  }

  repairProgressFingerprint(
    context: RunContext,
    state: string,
    details: Record<string, JsonValue>
  ): string | null {
    if (state !== "verifying_assessment" || details.verdict !== "FAIL") return null;
    if (this.artifactStore === undefined) throw new Error("assessment store is absent");
    const { subject, draft } = validatedAssessmentSubject(context, this.artifactStore);
    // Analysis is unstructured prose: there is no semantic projection that safely
    // excludes embedded source refs, receipts, revisions and transport SUMMARYs.
    if (details.gap_kind !== "assessment_product_gap") return null;
    const analysisBytes = this.artifactStore.readById(subject.analysis.artifact_id);
    let basisStart = subject.analysis;
    for (const ref of [...context.selectedArtifacts].reverse()) {
      if (
        ref.run_id !== context.identity.run_id ||
        ref.phase !== subject.analysis.phase ||
        ref.kind !== subject.analysis.kind
      )
        continue;
      const bytes = this.artifactStore.readById(ref.artifact_id);
      if (
        canonicalJson(this.artifactStore.refById(ref.artifact_id)) !== canonicalJson(ref) ||
        bytes.length !== ref.byte_length ||
        sha256(bytes) !== ref.content_digest
      )
        throw new Error("assessment repair operand custody diverged");
      // Anchor to the first selection in this uninterrupted stretch of identical bytes.
      // New refs alone do not reset it; a return from A through B to A does.
      if (!bytes.equals(analysisBytes)) break;
      basisStart = ref;
    }
    const { strategy_delta: _strategy, ...failure } = details;
    return sha256(
      canonicalJson({
        // Domain separation prevents matches against persisted pre-epoch fingerprints.
        measurement: "assessment_product_gap_contiguous_basis_v1",
        basis_start: basisStart.artifact_id,
        request: canonicalAssessmentRequest(this.artifactStore, context),
        candidate: draft,
        failure,
      })
    );
  }

  terminalizeRepairStall(
    context: RunContext,
    state: string,
    evaluation: EvaluationResult
  ): Directive {
    return this.terminal(
      context,
      "incomplete",
      false,
      [`repair stalled at ${state}:${evaluation.kind}`],
      undefined,
      {
        incomplete_reason: "repair_stalled",
        stalled: true,
        stall_reason: "exact_candidate_and_failure_repeated",
      }
    );
  }

  private mechanicalValidationFailure(context: RunContext): Directive {
    return this.terminal(
      context,
      "incomplete",
      false,
      ["Host pre-review mechanical validation failed; no author repair is authorized."],
      undefined,
      {
        incomplete_reason: "host_mechanical_validation_failed",
      }
    );
  }

  terminalizeRepairExhaustion(
    context: RunContext,
    state: string,
    evaluation: EvaluationResult
  ): Directive {
    return this.terminal(
      context,
      "incomplete",
      false,
      [`repair budget exhausted at ${state}:${evaluation.kind}`],
      undefined,
      {
        incomplete_reason: "repair_budget_exhausted",
        exhausted: true,
        exhaustion_reason: `${state}:${evaluation.kind}`,
      }
    );
  }

  acceptSummary(
    context: RunContext,
    details: Record<string, JsonValue>,
    _confidence: Confidence
  ): PlaybookStepOutcome {
    switch (context.stateId) {
      case "analyzing_assessment":
        if (details.complete !== true) throw new Error("assessment analysis summary is incomplete");
        context.transition("authoring_assessment");
        return this.dispatch(context);
      case "authoring_assessment":
        if (details.complete !== true) throw new Error("assessment draft summary is incomplete");
        context.transition("sealing_assessment");
        return hostContinuation();
      case "verifying_assessment":
        if (details.verdict === "UNVERIFIABLE") {
          return this.terminal(
            context,
            "incomplete",
            false,
            ["Vera could not verify the current assessment."],
            undefined,
            {
              incomplete_reason: "verification_incomplete",
              verification_findings: details.findings ?? [],
              verification_evidence_limitations: details.evidence ?? [],
            }
          );
        }
        if (details.verdict !== "PASS") {
          throw new Error("Vera assessment gap reached happy routing without engine repair");
        }
        context.transition("admitting_assessment");
        return hostContinuation();
      default:
        throw new Error(`unexpected assess summary in state '${context.stateId}'`);
    }
  }

  routingRepair(context: RunContext, malformed: PhaseResult): Directive {
    const assignment = context.pendingDirective;
    if (
      assignment?.action !== "invoke_agent" ||
      assignment.state_id !== malformed.state_id ||
      assignment.agent !== malformed.agent ||
      assignment.attempt !== malformed.attempt ||
      (malformed.branch_id ?? null) !== null
    ) {
      throw new Error("routing_repair_binding_invalid");
    }
    if (context.maxSteps !== null && context.stepCount >= context.maxSteps) {
      throw new Error(`run exceeded max_steps=${context.maxSteps}`);
    }
    const binding = {
      schema_version: 1 as const,
      source_state_id: malformed.state_id,
      source_branch_id: null,
      source_agent: malformed.agent,
      source_attempt: malformed.attempt,
      source_artifact_ref: malformed.output_artifact,
      source_receipt_id: malformed.worker_receipt.receipt_id,
      source_result_sha256: sha256(canonicalJson(malformed)),
    };
    context.previousState = context.stateId;
    context.stepCount += 1;
    context.status = "running";
    const next = validateDirective({
      schema_version: 2,
      action: "invoke_agent",
      identity: context.identity,
      state_id: malformed.state_id,
      agent: malformed.agent,
      attempt: context.stepCount,
      trust_profile: context.trustProfile,
      ...(assignment.model_override === undefined
        ? {}
        : { model_override: assignment.model_override }),
      execution_purpose: "routing_repair",
      routing_repair_binding: binding,
      task: "Repair routing metadata only. Read the one exact malformed source artifact and emit only the mechanically projected registered phase SUMMARY. Do not alter assessment content, verify externally, execute tests, write files, start changes, score, or perform actions.",
      input_artifacts: {
        schema_version: 2,
        artifacts: [{ slot: "malformed-source", ref: malformed.output_artifact }],
      },
      output_artifact: {
        schema_version: 2,
        run_id: context.identity.run_id,
        phase: malformed.state_id,
        branch_id: null,
        kind: "routing-metadata",
        operation_id: `routing-repair:${sha256(canonicalJson(binding))}`,
        version: 1,
        producer: `agent:${malformed.agent}`,
        media_type: "text/plain; charset=utf-8",
        parent_ref: null,
        upstream_refs: [malformed.output_artifact],
      },
    });
    context.pendingDirective = next;
    return next;
  }

  resume(_context: RunContext, _response: JsonValue): Directive {
    throw new Error("assess has no user-response state; rerun with a revised closed request");
  }

  cancel(context: RunContext, reason: string): Directive {
    return this.terminal(context, "cancelled", false, [reason]);
  }

  rebindPendingDirective(context: RunContext): Directive | null {
    const pending = context.pendingDirective;
    if (pending?.action !== "invoke_agent") return pending;
    if (pending.execution_purpose === "routing_repair") return pending;
    if (!isAssessWorkerState(pending.state_id)) return pending;
    if (pending.state_id === "verifying_assessment") {
      try {
        if (this.artifactStore === undefined) throw new Error("assessment store is absent");
        // Keep the frozen task, including owner-enriched contextual guidance. Validate
        // only this host's evidence line rather than reconstructing historical prose.
        const checks = pending.task
          .split("\n")
          .filter((line) => line.startsWith("HOST_MECHANICAL_CHECKS:"));
        if (
          checks.length !== 1 ||
          checks[0] !==
            `HOST_MECHANICAL_CHECKS:${assessmentMechanicalChecks(context, this.artifactStore)}`
        ) {
          throw new Error("frozen mechanical evidence diverged");
        }
      } catch {
        return this.mechanicalValidationFailure(context);
      }
    }
    return validateDirective({
      ...pending,
      output_artifact: outputMetadata(
        context,
        pending.state_id,
        pending.output_artifact.upstream_refs,
        this.revisions
      ),
    });
  }

  terminalizeLiveness(
    context: RunContext,
    reason: LivenessTerminalReason,
    snapshot: LivenessSnapshotV1
  ): Directive {
    const reasonEvidence: Readonly<Record<string, JsonValue>> =
      reason === "identical_error_stall"
        ? { incomplete_reason: reason, stalled: true, stall_reason: reason }
        : reason === "routing_repair_binding_invalid"
          ? { incomplete_reason: reason }
          : {
              incomplete_reason: reason,
              exhausted: true,
              exhaustion_reason: reason,
            };
    return this.terminal(context, "incomplete", false, [reason], snapshot, reasonEvidence);
  }

  needsHostContinuation(context: RunContext): boolean {
    return (
      context.terminalDirective === null &&
      (legacyAssessmentEffectArtifact(context) !== undefined ||
        context.stateId === "sealing_assessment" ||
        context.stateId === "admitting_assessment")
    );
  }

  continueHost(context: RunContext): HostContinuationStepV1 {
    if (!this.needsHostContinuation(context)) {
      throw new Error(`assess state '${context.stateId}' has no deterministic host continuation`);
    }
    const legacy = legacyAssessmentEffectArtifact(context);
    if (legacy !== undefined) {
      return {
        event_type: "assessment_legacy_effect_checkpoint_refused",
        payload: {
          run_id: context.identity.run_id,
          legacy_artifact_id: legacy.artifact_id,
          legacy_schema_id: legacy.content_schema?.schema_id ?? "unknown",
        },
        directive: this.terminal(
          context,
          "incomplete",
          false,
          ["active V1 checkpoint carries only legacy unverified effect assertions"],
          undefined,
          { incomplete_reason: "legacy_effect_evidence_unverified" }
        ),
      };
    }
    const store = this.artifactStore;
    const checkpointer = this.checkpointer;
    if (store === undefined || checkpointer === undefined) {
      throw new Error("assess engine host continuation dependencies are unavailable");
    }
    if (context.stateId === "sealing_assessment") return this.continueSealing(context, store);
    const subject = currentAssessmentSubject(context);
    const validity = ensureValidityReceipt({
      context,
      store,
      checkpointer,
      ...(this.effectEvidenceProvider === undefined
        ? {}
        : { effectEvidenceProvider: this.effectEvidenceProvider }),
    });
    if (validity.added) {
      this.hostFault?.("admitting_assessment:validity-receipt-persistence");
      return {
        event_type: "assessment_validity_receipt_persisted",
        payload: {
          run_id: context.identity.run_id,
          assessment_artifact_id: subject.assessment.artifact_id,
          receipt_artifact_id: validity.artifact.artifact_id,
        },
      };
    }
    if (validity.value.effect_evidence.assurance === "policy_violation") {
      return {
        event_type: "assessment_effect_policy_violation",
        payload: {
          run_id: context.identity.run_id,
          assessment_artifact_id: subject.assessment.artifact_id,
          effect_evidence_sha256: effectEvidenceSha256(validity.value.effect_evidence),
        },
        directive: this.terminal(
          context,
          "incomplete",
          false,
          [EFFECT_POLICY_VIOLATION_LIMITATION],
          undefined,
          { incomplete_reason: "effect_policy_violation" },
          validity.value.effect_evidence
        ),
      };
    }
    const integrity = ensureProductIntegrity({
      context,
      store,
      checkpointer,
      validity: { artifact: validity.artifact, value: validity.value },
    });
    if (integrity.added) {
      this.hostFault?.("admitting_assessment:integrity-persistence");
      return {
        event_type: "assessment_product_integrity_persisted",
        payload: {
          run_id: context.identity.run_id,
          assessment_artifact_id: subject.assessment.artifact_id,
          integrity_artifact_id: integrity.artifact.artifact_id,
        },
      };
    }
    const envelope = ensureProductEnvelope({
      context,
      store,
      validity: { artifact: validity.artifact, value: validity.value },
      integrity: integrity.artifact,
    });
    if (envelope.added) {
      this.hostFault?.("admitting_assessment:envelope-persistence");
      return {
        event_type: "assessment_product_envelope_persisted",
        payload: {
          run_id: context.identity.run_id,
          assessment_artifact_id: subject.assessment.artifact_id,
          envelope_artifact_id: envelope.artifact.artifact_id,
        },
      };
    }
    return {
      event_type: "assessment_product_completion_admitted",
      payload: {
        run_id: context.identity.run_id,
        assessment_artifact_id: subject.assessment.artifact_id,
        envelope_artifact_id: envelope.artifact.artifact_id,
      },
      directive: this.terminal(context, "complete", true, []),
      after_checkpoint_fault: "admitting_assessment:completion-admission",
    };
  }

  hostCheckpointCommitted(_context: RunContext, point: string): void {
    this.hostFault?.(point);
  }

  private continueSealing(context: RunContext, store: ArtifactHostStore): HostContinuationStepV1 {
    const request = admittedAssessmentRequestArtifact(context);
    const analysis = latestAnalysisArtifact(context);
    const draft = latestDraftArtifact(context);
    const missing = [
      ...(analysis === undefined ? ["assessment-analysis"] : []),
      ...(draft === undefined ? ["assessment-draft"] : []),
    ];
    if (analysis === undefined || draft === undefined) {
      return {
        event_type: "assessment_seal_input_absent",
        payload: { run_id: context.identity.run_id, missing_exact_inputs: missing },
        directive: this.terminal(
          context,
          "incomplete",
          false,
          missing.map((name) => `missing exact input: ${name}`),
          undefined,
          { incomplete_reason: "missing_exact_input", missing_exact_inputs: missing }
        ),
      };
    }
    const requestValue = canonicalAssessmentRequest(store, context);
    const anchor = latestAssessmentArtifact(context) ?? null;
    const previous = currentSealDiagnostic(context, store);
    let draftValue: AssessmentDraft;
    try {
      draftValue = parsePersistedAssessmentDraft(store.readById(draft.artifact_id), {
        request: requestValue,
      }).draft;
    } catch (error) {
      if (
        !(error instanceof AssessmentDraftValidationError) ||
        error.failureClass === "LINEAGE_INVALID"
      )
        throw error;
      const failureClass = error.failureClass;
      const policy = runSealPolicy(context, ASSESS_SEAL_POLICY);
      // Compare exact operands and the full failure, before bounding issue text for display.
      // The sealer separately checks same-epoch custody and exact rejected draft bytes.
      for (const ref of [request, analysis]) {
        if (canonicalJson(store.refById(ref.artifact_id)) !== canonicalJson(ref)) {
          throw new Error("assess seal rejection operand has invalid custody");
        }
      }
      const rejectionBasis = sha256(
        canonicalJson({ request, analysis, failureClass, issues: error.issues })
      );
      const attempt = sealAttempt({
        store,
        policy,
        registered_policy_sha256: sealPolicySha256(policy),
        run_id: context.identity.run_id,
        branch_id: null,
        phase: "sealing_assessment",
        draft_ref: draft,
        epoch_anchor_ref: anchor,
        previous_diagnostic_ref: previous?.ref ?? null,
        rejection_ordinal: previous?.diagnostic.rejection_ordinal ?? 0,
        project: () => ({
          status: "rejected",
          failure_class: failureClass,
          rejection_basis_sha256: rejectionBasis,
          issues: error.issues.map((detail, index) => ({
            code: error.failureClass.toLowerCase(),
            path: `/issues/${index}`,
            detail:
              Buffer.byteLength(detail, "utf8") <= 512
                ? detail
                : "Draft validation issue exceeds display limit",
            source_ordinals: [],
          })),
        }),
        validate_product_bytes: () => {
          throw new Error("rejected draft cannot validate as a product");
        },
      });
      if (attempt.status !== "rejected") {
        throw new Error(
          `assess diagnostic host fault: ${attempt.status === "fault" ? attempt.code : "unexpected product"}`
        );
      }
      const added = addSelectedArtifact(context, attempt.diagnostic_ref);
      if (added) this.hostFault?.("sealing_assessment:feedback-persistence");
      if (attempt.diagnostic.disposition !== "correction_offered") {
        const stalled = attempt.diagnostic.disposition === "stalled";
        return {
          event_type: stalled
            ? "assessment_seal_repair_stalled"
            : "assessment_seal_repair_exhausted",
          payload: {
            run_id: context.identity.run_id,
            diagnostic_artifact_id: attempt.diagnostic_ref.artifact_id,
          },
          directive: this.terminal(
            context,
            "incomplete",
            false,
            [
              stalled
                ? `identical correction rejected on unchanged seal inputs: ${attempt.diagnostic.failure_class}`
                : `seal repair exhausted: ${attempt.diagnostic.failure_class}`,
            ],
            undefined,
            {
              ...(stalled
                ? {
                    incomplete_reason: "seal_repair_stalled",
                    stalled: true,
                    stall_reason: attempt.diagnostic.stall_reason ?? null,
                  }
                : {
                    incomplete_reason: "seal_repair_exhausted",
                    exhausted: true,
                    exhaustion_reason: "seal_defect",
                    output_kind: "rejected_draft",
                  }),
              seal_diagnostics: sealDiagnosticsProjection(
                attempt.diagnostic,
                attempt.diagnostic_ref,
                policy
              ),
            }
          ),
        };
      }
      context.transition("authoring_assessment");
      const next = this.dispatch(context);
      return {
        event_type: "assessment_seal_repair_requested",
        payload: {
          run_id: context.identity.run_id,
          rejected_draft_artifact_id: draft.artifact_id,
          feedback_artifact_id: attempt.diagnostic_ref.artifact_id,
        },
        directive: next,
      };
    }
    const sealed = persistSealedAssessment({
      context,
      store,
      request,
      analysis,
      draft,
      draftValue,
    });
    if (sealed.added) this.hostFault?.("sealing_assessment:artifact-persistence");
    context.transition("verifying_assessment");
    const next = this.dispatch(context);
    return {
      event_type: "assessment_sealed",
      payload: {
        run_id: context.identity.run_id,
        draft_artifact_id: draft.artifact_id,
        assessment_artifact_id: sealed.artifact.artifact_id,
      },
      directive: next,
    };
  }

  private terminalEffectEvidence(
    context: RunContext,
    supplied?: EffectEvidenceGraphV1
  ): EffectEvidenceGraphV1 {
    if (supplied !== undefined) return supplied;
    const receiptRef = latestValidityReceiptArtifact(context);
    if (receiptRef !== undefined && this.artifactStore !== undefined) {
      return readCanonicalJson(this.artifactStore, receiptRef, validateAssessmentValidityReceipt)
        .effect_evidence;
    }
    return unknownEffectEvidenceGraph({
      runId: context.identity.run_id,
      phases: ASSESS_EFFECT_PHASES,
    });
  }

  private terminal(
    context: RunContext,
    action: "complete" | "incomplete" | "cancelled",
    met: boolean,
    unresolved: readonly string[],
    liveness?: LivenessSnapshotV1,
    extraResult: Readonly<Record<string, JsonValue>> = {},
    effectEvidence?: EffectEvidenceGraphV1
  ): Directive {
    const origin = context.stateId;
    const currentDiagnostic =
      !met && this.artifactStore !== undefined
        ? currentSealDiagnostic(context, this.artifactStore)
        : undefined;
    const sealStalled = extraResult.incomplete_reason === "seal_repair_stalled";
    const output =
      met || sealStalled
        ? latestAssessmentArtifact(context)
        : extraResult.incomplete_reason === "seal_repair_exhausted"
          ? latestDraftArtifact(context)
          : bestPartial(context);
    const effects = this.terminalEffectEvidence(context, effectEvidence);
    if (met && output === undefined) throw new Error("positive assess terminal has no product");
    const graph = met
      ? this.positiveTerminalArtifacts(context)
      : output === undefined
        ? []
        : uniqueRefs([output, latestVeraReportArtifact(context)]);
    context.previousState = origin;
    context.stateId = action;
    context.status = action;
    context.met = met;
    context.pendingBranches = [];
    const next = validateDirective({
      schema_version: 2,
      action,
      identity: context.identity,
      status: action,
      met,
      result: {
        met,
        output_artifact_ref: output ?? null,
        best_partial_artifact_refs: met || output === undefined ? [] : [output],
        ...(!met && output !== undefined
          ? {
              output_kind: sealStalled
                ? "sealed_product_best_partial"
                : output.kind === "semantic-core"
                  ? "accepted_product_best_partial"
                  : output.kind.endsWith("-draft")
                    ? "rejected_draft_best_partial"
                    : "unreviewed_best_partial",
            }
          : {}),
        ...(currentDiagnostic === undefined
          ? {}
          : {
              seal_diagnostics: sealDiagnosticsProjection(
                currentDiagnostic.diagnostic,
                currentDiagnostic.ref,
                runSealPolicy(context, ASSESS_SEAL_POLICY)
              ),
            }),
        verification_report_refs: met ? [] : uniqueRefs([latestVeraReportArtifact(context)]),
        ...extraResult,
        effect_assurance: effects.assurance,
        effect_limitation: effects.limitations[0] ?? null,
        effect_scope_notice: BOUNDED_EFFECT_NOTICE,
        effect_evidence_sha256: effectEvidenceSha256(effects),
        effect_evidence: effects,
        ...(liveness === undefined ? {} : { liveness }),
      },
      artifacts: graph,
      unresolved: [...unresolved],
    });
    context.pendingDirective = next;
    context.terminalDirective = next;
    return next;
  }

  private positiveTerminalArtifacts(context: RunContext): ArtifactRef[] {
    const subject = currentAssessmentSubject(context);
    const vera = latestVeraReportArtifact(context);
    const validity = latestValidityReceiptArtifact(context);
    const integrity = latestIntegrityArtifact(context);
    const envelope = latestEnvelopeArtifact(context);
    if (
      vera === undefined ||
      validity === undefined ||
      integrity === undefined ||
      envelope === undefined
    ) {
      throw new Error("positive assessment terminal graph is incomplete");
    }
    return uniqueRefs([...subjectRefs(subject), vera, validity, integrity, envelope]);
  }
}

function expectedValidityExecution(
  input: Parameters<CompletionReceiptPredicateV1>[0],
  receipt: AssessmentValidityReceipt
): PhaseResult | undefined {
  const result = input.checkpointer.receiptResultById(receipt.execution_receipt_id);
  if (
    result === undefined ||
    result.run_id !== input.context.identity.run_id ||
    result.state_id !== "verifying_assessment" ||
    result.agent !== "vera" ||
    result.details.verdict !== "PASS" ||
    sha256(canonicalJson(result)) !== receipt.execution_result_sha256
  ) {
    return undefined;
  }
  let executionGroup: ReturnType<typeof exactAcceptedExecutionGroup>;
  try {
    executionGroup = exactAcceptedExecutionGroup({
      context: input.context,
      checkpointer: input.checkpointer,
      artifact: receipt.vera_report_ref,
    });
  } catch {
    return undefined;
  }
  return canonicalJson(executionGroup.routed) === canonicalJson(result) &&
    executionGroup.receiptIds.at(-1) === receipt.execution_receipt_id
    ? result
    : undefined;
}

export function evaluateAssessLatestVerifiedAssessmentDod(
  input: Parameters<CompletionReceiptPredicateV1>[0]
): ReturnType<CompletionReceiptPredicateV1> {
  try {
    const reader = input.artifactReader;
    if (reader === undefined || input.originState !== "admitting_assessment") {
      return { passed: false, evidence_refs: [] };
    }
    const subject = currentAssessmentSubject(input.context);
    if (
      subject.assessment.artifact_id !== input.latestProduct.product_id ||
      subject.assessment.content_digest !== input.latestProduct.sha256
    ) {
      return { passed: false, evidence_refs: [] };
    }
    const request = canonicalAssessmentRequest(reader, input.context);
    const draft = parsePersistedAssessmentDraft(reader.readById(subject.draft.artifact_id), {
      request,
    }).draft;
    const assessment = validateCanonicalAssessmentBytes(
      reader.readById(subject.assessment.artifact_id),
      subject.assessment
    );
    assertAssessmentLineage({
      assessment,
      request,
      draft,
      requestRef: subject.request,
      analysisRef: subject.analysis,
      draftRef: subject.draft,
      effectEvidence: assessment.effect_evidence,
    });
    const veraReportRef = latestVeraReportArtifact(input.context);
    const validityRef = latestValidityReceiptArtifact(input.context);
    const integrityRef = latestIntegrityArtifact(input.context);
    const envelopeRef = latestEnvelopeArtifact(input.context);
    if (
      veraReportRef === undefined ||
      validityRef === undefined ||
      integrityRef === undefined ||
      envelopeRef === undefined
    ) {
      return { passed: false, evidence_refs: [] };
    }
    const validity = readCanonicalJson(reader, validityRef, validateAssessmentValidityReceipt);
    const integrity = readCanonicalJson(reader, integrityRef, validateAssessmentProductIntegrity);
    const envelope = readCanonicalJson(reader, envelopeRef, validateAssessmentProductEnvelope);
    const expectedExecutionReceiptIds = exactExecutionReceiptIds({
      context: input.context,
      checkpointer: input.checkpointer,
      artifacts: [subject.analysis, subject.draft, validity.vera_report_ref],
    });
    const validityExecution = expectedValidityExecution(input, validity);
    if (
      canonicalJson(validity.request_ref) !== canonicalJson(subject.request) ||
      canonicalJson(validity.analysis_ref) !== canonicalJson(subject.analysis) ||
      canonicalJson(validity.draft_ref) !== canonicalJson(subject.draft) ||
      canonicalJson(validity.assessment_ref) !== canonicalJson(subject.assessment) ||
      canonicalJson(validity.vera_report_ref) !== canonicalJson(veraReportRef) ||
      canonicalJson(integrity.request_ref) !== canonicalJson(subject.request) ||
      canonicalJson(integrity.analysis_ref) !== canonicalJson(subject.analysis) ||
      canonicalJson(integrity.draft_ref) !== canonicalJson(subject.draft) ||
      canonicalJson(integrity.assessment_ref) !== canonicalJson(subject.assessment) ||
      canonicalJson(integrity.vera_report_ref) !== canonicalJson(validity.vera_report_ref) ||
      canonicalJson(integrity.validity_receipt_ref) !== canonicalJson(validityRef) ||
      canonicalJson(integrity.execution_receipt_ids) !==
        canonicalJson(expectedExecutionReceiptIds) ||
      envelope.run_id !== input.context.identity.run_id ||
      canonicalJson(envelope.request_ref) !== canonicalJson(subject.request) ||
      canonicalJson(envelope.analysis_ref) !== canonicalJson(subject.analysis) ||
      canonicalJson(envelope.draft_ref) !== canonicalJson(subject.draft) ||
      canonicalJson(envelope.assessment_ref) !== canonicalJson(subject.assessment) ||
      canonicalJson(envelope.vera_report_ref) !== canonicalJson(validity.vera_report_ref) ||
      canonicalJson(envelope.validity_receipt_ref) !== canonicalJson(validityRef) ||
      canonicalJson(envelope.integrity_ref) !== canonicalJson(integrityRef) ||
      validityExecution === undefined ||
      validityExecution.worker_receipt.ended_at !== validity.created_at ||
      assessment.effect_evidence.assurance === "policy_violation" ||
      validity.effect_evidence.assurance === "policy_violation" ||
      canonicalJson(integrity.effect_evidence) !== canonicalJson(validity.effect_evidence) ||
      canonicalJson(envelope.effect_evidence) !== canonicalJson(validity.effect_evidence) ||
      integrity.product_effect_evidence_sha256 !==
        effectEvidenceSha256(assessment.effect_evidence) ||
      input.terminal.result.effect_assurance !== validity.effect_evidence.assurance ||
      input.terminal.result.effect_evidence_sha256 !==
        effectEvidenceSha256(validity.effect_evidence) ||
      canonicalJson(input.terminal.result.effect_evidence) !==
        canonicalJson(validity.effect_evidence) ||
      input.terminal.result.effect_limitation !==
        (validity.effect_evidence.limitations[0] ?? null) ||
      input.terminal.result.effect_scope_notice !== BOUNDED_EFFECT_NOTICE ||
      (validity.effect_evidence.assurance === "unknown" &&
        input.terminal.result.effect_limitation !== UNKNOWN_EFFECT_LIMITATION) ||
      canonicalJson(input.terminal.result.output_artifact_ref) !==
        canonicalJson(subject.assessment) ||
      input.terminal.unresolved.length !== 0
    ) {
      return { passed: false, evidence_refs: [] };
    }
    const expectedRefs = [
      ...subjectRefs(subject),
      validity.vera_report_ref,
      validityRef,
      integrityRef,
      envelopeRef,
    ];
    const byArtifactId = (left: ArtifactRef, right: ArtifactRef): number =>
      left.artifact_id.localeCompare(right.artifact_id);
    if (
      expectedRefs.some((ref) => {
        const stored = reader.refById(ref.artifact_id);
        return stored === undefined || canonicalJson(stored) !== canonicalJson(ref);
      }) ||
      canonicalJson([...input.terminal.artifacts].sort(byArtifactId)) !==
        canonicalJson([...expectedRefs].sort(byArtifactId))
    ) {
      return { passed: false, evidence_refs: [] };
    }
    const evidence_refs = integrity.execution_receipt_ids.map((receiptId) => {
      const result = input.checkpointer.receiptResultById(receiptId);
      if (result === undefined) throw new Error(`execution receipt '${receiptId}' is absent`);
      return {
        kind: "execution_receipt",
        reference_id: receiptId,
        sha256: sha256(canonicalJson(result)),
      };
    });
    return { passed: true, evidence_refs };
  } catch {
    return { passed: false, evidence_refs: [] };
  }
}

export const ASSESS_COMPLETION_RECEIPT_PREDICATES: ReadonlyMap<
  string,
  CompletionReceiptPredicateV1
> = new Map([
  ["assess_latest_verified_assessment_dod.v1", evaluateAssessLatestVerifiedAssessmentDod],
]);

export const ASSESS_PLAYBOOK_REGISTRATION: PlaybookRegistration = {
  name: ASSESS_PLAYBOOK_NAME,
  repair_progress_policy: "exact_fingerprint_v1",
  seal_policy: ASSESS_SEAL_POLICY,
  contract: ASSESS_SKILL_CONTRACT,
  ingress: "skill",
  start_admission: ASSESS_START_ADMISSION,
  caller_documentation: {
    constraints_schema: AssessmentRequestConstraintsSchema,
    example: {
      goal: "Assess whether the supplied note satisfies the communication criteria.",
      constraints: {
        schema_version: 1,
        target: "Hello, team. The maintenance window is Tuesday at 09:00 UTC.",
        criteria: [{ statement: "States the maintenance time clearly.", importance: "required" }],
        supplied_evidence: [],
        hard_constraints: [{ statement: "Do not externally verify the schedule." }],
        non_goals: [{ statement: "Do not rewrite or send the note." }],
        known_uncertainties: [],
      },
    },
    semantic_caveat:
      "Binding `input_artifacts` are rejected. Optional `context_artifacts` must be exact, accepted prior terminal products; they provide nonbinding context, not criteria, evidence or authority. Supply the complete request inline.",
  },
  liveness: {
    resolver_id: "assessLivenessPolicy",
    resolve: () => ASSESS_LIVENESS_POLICY,
    thinking_policy: "agent_ssot",
  },
  host_states: ["sealing_assessment", "admitting_assessment"],
  worker: {
    kind: "catalog-agent",
    workflow_name: ASSESS_PLAYBOOK_NAME,
    guidance: ASSESS_SKILL_CONTRACT.guidance,
    guidance_required: true,
    result_transport: "persisted_summary",
    opening_policy: "registration_guidance_task_artifacts",
    model_policy: "directive_override_or_runtime_default",
    phases: new Map([
      [
        "analyzing_assessment",
        {
          agent: "annie",
          result_schema_id: "penny.assess.analysis-summary.v1",
          result_schema_version: 1,
          schema: StageCompleteSummarySchema,
        },
      ],
      [
        "authoring_assessment",
        {
          agent: "carren",
          result_schema_id: "penny.assess.authorship-summary.v1",
          result_schema_version: 1,
          schema: StageCompleteSummarySchema,
        },
      ],
      [
        "verifying_assessment",
        {
          agent: "vera",
          routing_repair_policy: "preserve_source_summary_v1",
          result_schema_id: "penny.assess.verification-summary.v1",
          result_schema_version: 1,
          schema: VerificationSummarySchema,
        },
      ],
    ]),
  },
  completionReceiptPredicates: ASSESS_COMPLETION_RECEIPT_PREDICATES,
  construct: (options) =>
    new AssessPlaybook(
      options.artifactRevisions,
      options.artifactStore,
      options.checkpointer,
      undefined,
      options.effectEvidenceProvider
    ),
};
