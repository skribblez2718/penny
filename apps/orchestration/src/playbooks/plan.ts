import { PRODUCT_IDENTITY } from "../skill-contracts/product-identities.js";
import { ECHO_WORKFLOW_TOOLS } from "./echo-phase-tools.js";
import { sealAttempt } from "./seal-attempt.js";
import {
  requirePreparedAssurance,
  requireMaterializedAssurance,
  validateCompositionAssurance,
  assertSelectedSpecificationAssurance,
  assertExistingStartAssurance,
  startCompositionAssuranceInput,
} from "../composition-assurance.js";
import { Type, type TSchema } from "typebox";

import {
  type ArtifactHostStore,
  type ArtifactReader,
  type ArtifactRevisionLookup,
} from "../artifact-store.js";
import { canonicalJson, sha256 } from "../checkpointer.js";
import {
  validateContract,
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
import { validateSourceRoutingSummary } from "../source-routing-summary.js";
import {
  assertStrategyLineage,
  PlanInvocationSchema,
  validatePlanInvocation,
  canonicalizePlanRequest,
  planSpecificationSourceIndex,
  validatePlanSpecificationSourceIndex,
  strategyDraftPromptContract,
  strategyProductEnvelopeId,
  strategyProductIntegrityId,
  planRequestConstraints,
  planRequestSha256,
  parseStrategyDraft,
  sealStrategy,
  validateCanonicalStrategyBytes,
  validateStrategyProductEnvelope,
  validateStrategyProductIntegrity,
  validatePlanRequest,
  StrategyDraftValidationError,
  type StrategyProductEnvelope,
  type StrategyProductIntegrity,
  type PlanRequest,
} from "../skill-contracts/plan.js";
import {
  validateCanonicalSpecificationBytes,
  type Specification,
} from "../skill-contracts/define.js";
import {
  evidenceAdmissionId,
  validateEvidenceAdmission,
  type EvidenceAdmissionV1,
} from "../skill-contracts/evidence-admission.js";
import {
  reviewReceiptId,
  reviewSubjectUpstreamRefs,
  reviewSubjectUpstreamSha256,
  validateReviewReceipt,
  validateReviewReceiptBinding,
  type ReviewReceiptV1,
  type ReviewSubjectV1,
} from "../skill-contracts/review.js";
import { buildOutputArtifactMetadata } from "./artifact-metadata.js";
import type { SealProjectionV1 } from "./seal-attempt.js";
import {
  sealDiagnosticsProjection,
  sealPolicySha256,
  runSealPolicy,
  validateSealDiagnostic,
  type SealDiagnosticV1,
  type SealIssueV1,
  type SealPolicyV1,
} from "../skill-contracts/sealing.js";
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

export const PLAN_PLAYBOOK_NAME = "plan";
export const PLAN_LIFECYCLE_STATUS = "PREPARED_NOT_MEASURED" as const;

export const PLAN_AGENT_BY_STATE = {
  orienting_strategy: "piper",
  gathering_strategy_evidence: "echo",
  strategizing: "piper",
  verifying_strategy: "vera",
  critiquing_strategy: "carren",
} as const;

type PlanWorkerState = keyof typeof PLAN_AGENT_BY_STATE;
type ReviewState = "verifying_strategy" | "critiquing_strategy";
type ReviewKind = "validity" | "quality";
type RepairGapKind = "evidence_gap" | "analysis_gap" | "product_gap";
type RepairOwner = "echo" | "piper";

function isPlanWorkerState(value: string): value is PlanWorkerState {
  return Object.hasOwn(PLAN_AGENT_BY_STATE, value);
}

export const PLAN_FLOW = {
  states: [
    "intake",
    "orienting_strategy",
    "strategy_evidence_gate",
    "gathering_strategy_evidence",
    "strategizing",
    "sealing_strategy",
    "verifying_strategy",
    "critiquing_strategy",
    "admitting_strategy",
    "complete",
    "incomplete",
    "cancelled",
  ],
  edges: [
    ["intake", "orienting_strategy"],
    ["orienting_strategy", "strategy_evidence_gate"],
    ["strategy_evidence_gate", "gathering_strategy_evidence"],
    ["strategy_evidence_gate", "strategizing"],
    ["gathering_strategy_evidence", "strategizing"],
    ["strategizing", "sealing_strategy"],
    ["sealing_strategy", "strategizing"],
    ["sealing_strategy", "verifying_strategy"],
    ["verifying_strategy", "orienting_strategy"],
    ["verifying_strategy", "strategizing"],
    ["verifying_strategy", "critiquing_strategy"],
    ["critiquing_strategy", "orienting_strategy"],
    ["critiquing_strategy", "strategizing"],
    ["critiquing_strategy", "admitting_strategy"],
    ["admitting_strategy", "complete"],
  ],
} as const;

export const PLAN_SEAL_POLICY: SealPolicyV1 = {
  schema_id: "penny.seal-policy.v1",
  schema_version: 1,
  skill: "plan",
  draft_phase: "strategizing",
  seal_phase: "sealing_strategy",
  draft_schema: "penny.strategy-draft.v2",
  draft_schema_version: 2,
  draft_kind: "strategy-draft",
  product_kind: "strategy",
  correction_limit: null,
  diagnostic_schema: "penny.seal-diagnostic.v1",
};

export const PLAN_LIVENESS_POLICY = ordinaryLivenessPolicy({
  scope: "orchestrated-plan-workflow",
  preset: "ordinary-progress-lease-v3",
}) satisfies LivenessPolicy;

const FindingSchema = Type.String({ minLength: 1, maxLength: 4_096 });
const StrategyDeltaSchema = Type.String({ minLength: 1, maxLength: 4_096 });
const FindingsSchema = Type.Array(FindingSchema, { maxItems: 32 });
const EvidenceChecksSchema = Type.Array(FindingSchema, { minItems: 1, maxItems: 64 });
const REVIEW_CHECKS = [
  "outcomes",
  "handoff_fitness",
  "phases",
  "current_state",
  "constraints",
  "non_goals",
  "prior_decisions",
  "dependencies",
  "assumptions",
  "risks",
  "contingencies",
  "tradeoffs",
  "readiness",
  "traceability",
  "consequence_boundary",
  "strategic_framing",
] as const;
const REVIEW_DEFECTS = ["omission", "conflict", "unsupported_claim", "misleading_framing"] as const;
const REVIEW_SOURCES_MARKER = "PLAN_REVIEW_SOURCES:";
const STRATEGY_SOURCE_SLOT = "latest-strategy";
const ReviewBlockerProperties = {
  check: Type.Union(REVIEW_CHECKS.map((check) => Type.Literal(check))),
  defect: Type.Union(REVIEW_DEFECTS.map((defect) => Type.Literal(defect))),
  finding_index: Type.Integer({ minimum: 0, maximum: 31 }),
  source_slot: Type.String({
    minLength: 1,
    maxLength: 256,
    description: `Copy the source_slot from the current ${REVIEW_SOURCES_MARKER} list. Use ${STRATEGY_SOURCE_SLOT} for the sealed Strategy.`,
  }),
  material_impact: Type.String({ minLength: 1, maxLength: 4096, pattern: "\\S" }),
};
const ReviewBlockerSchema = Type.Union([
  Type.Object(
    {
      ...ReviewBlockerProperties,
      excerpt: Type.String({ minLength: 1, maxLength: 1024, pattern: "\\S" }),
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      ...ReviewBlockerProperties,
      locator: Type.Object(
        {
          kind: Type.Literal("json_pointer"),
          pointer: Type.String({ maxLength: 1024, pattern: "^(?:/(?:[^~/]|~[01])*)*$" }),
        },
        { additionalProperties: false }
      ),
    },
    { additionalProperties: false }
  ),
]);
const CritiqueFindingSchema = Type.Object(
  {
    severity: Type.Union([Type.Literal("minor"), Type.Literal("major"), Type.Literal("critical")]),
    message: FindingSchema,
  },
  { additionalProperties: false }
);
const MinorCritiqueFindingSchema = Type.Object(
  { severity: Type.Literal("minor"), message: FindingSchema },
  { additionalProperties: false }
);

const OrientationSummarySchema = Type.Union([
  Type.Object(
    {
      orientation_complete: Type.Literal(true),
      gap_kind: Type.Literal("none"),
      repair_owner: Type.Literal("none"),
      findings: FindingsSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      orientation_complete: Type.Literal(false),
      gap_kind: Type.Literal("evidence_gap"),
      repair_owner: Type.Literal("echo"),
      findings: Type.Array(FindingSchema, { minItems: 1, maxItems: 32 }),
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  ),
]);
const EvidenceSummarySchema = Type.Union([
  Type.Object(
    {
      evidence_complete: Type.Literal(true),
      findings: FindingsSchema,
      unresolved: Type.Array(FindingSchema, { maxItems: 32 }),
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      evidence_complete: Type.Literal(false),
      findings: FindingsSchema,
      unresolved: Type.Array(FindingSchema, { minItems: 1, maxItems: 32 }),
    },
    { additionalProperties: false }
  ),
]);
const StrategySummarySchema = Type.Object(
  { complete: Type.Literal(true) },
  { additionalProperties: false }
);

function verificationFailureSchema(gapKind: RepairGapKind, repairOwner: RepairOwner) {
  return Type.Object(
    {
      verdict: Type.Literal("FAIL"),
      gap_kind: Type.Literal(gapKind),
      repair_owner: Type.Literal(repairOwner),
      blocker: ReviewBlockerSchema,
      findings: Type.Array(FindingSchema, { minItems: 1, maxItems: 32 }),
      evidence: EvidenceChecksSchema,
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
      evidence: EvidenceChecksSchema,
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
      evidence: EvidenceChecksSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  ),
  verificationFailureSchema("evidence_gap", "echo"),
  verificationFailureSchema("analysis_gap", "piper"),
  verificationFailureSchema("product_gap", "piper"),
]);

function critiqueRevisionSchema(gapKind: RepairGapKind, repairOwner: RepairOwner) {
  return Type.Object(
    {
      verdict: Type.Literal("NEEDS_REVISION"),
      gap_kind: Type.Literal(gapKind),
      repair_owner: Type.Literal(repairOwner),
      blocker: ReviewBlockerSchema,
      findings: Type.Array(CritiqueFindingSchema, { minItems: 1, maxItems: 32 }),
      evidence: EvidenceChecksSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  );
}

const CritiqueSummarySchema = Type.Union([
  Type.Object(
    {
      verdict: Type.Literal("APPROVE"),
      gap_kind: Type.Literal("none"),
      repair_owner: Type.Literal("none"),
      findings: Type.Array(MinorCritiqueFindingSchema, { maxItems: 32 }),
      evidence: EvidenceChecksSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  ),
  critiqueRevisionSchema("evidence_gap", "echo"),
  critiqueRevisionSchema("analysis_gap", "piper"),
  critiqueRevisionSchema("product_gap", "piper"),
]);

function repairRoute(
  originState: "orienting_strategy" | ReviewState,
  feedbackKind: RepairGapKind,
  targetState: "strategy_evidence_gate" | "orienting_strategy" | "strategizing"
) {
  return {
    schema_version: 1 as const,
    origin_state: originState,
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

function strategyContract(input: { readonly name: string }): SkillContract {
  return {
    schema_version: 2,
    name: input.name,
    objective:
      "Produce one evidence-grounded strategy assessment through separate orientation, strategy authorship, host sealing, objective verification, and quality critique without taskification or execution.",
    io: {
      request: {
        schema_version: 1,
        name: "plan_request",
        direction: "input",
        transport: "inline_request",
        schema_id: "penny.plan-request.v1",
        schema_version_required: 1,
        artifact_kind: null,
        source: "caller",
        min_items: 1,
        max_items: 1,
        semantic_product: false,
      },
      input_ports: [
        {
          schema_version: 1,
          name: "prior_specification",
          direction: "input",
          transport: "artifact",
          schema_id: PRODUCT_IDENTITY.specification.schema_id,
          schema_version_required: PRODUCT_IDENTITY.specification.schema_version,
          artifact_kind: "specification",
          source: "either",
          min_items: 0,
          max_items: 1,
          semantic_product: true,
        },
        {
          schema_version: 1,
          name: "prior_grounded_synthesis",
          direction: "input",
          transport: "artifact",
          schema_id: PRODUCT_IDENTITY.groundedSynthesis.schema_id,
          schema_version_required: PRODUCT_IDENTITY.groundedSynthesis.schema_version,
          artifact_kind: "semantic-core",
          source: "either",
          min_items: 0,
          max_items: 1,
          semantic_product: true,
        },
        {
          schema_version: 1,
          name: "prior_decision",
          direction: "input",
          transport: "artifact",
          schema_id: PRODUCT_IDENTITY.decision.schema_id,
          schema_version_required: PRODUCT_IDENTITY.decision.schema_version,
          artifact_kind: "semantic-core",
          source: "either",
          min_items: 0,
          max_items: 1,
          semantic_product: true,
        },
        {
          schema_version: 1,
          name: "evidence_context",
          direction: "input",
          transport: "artifact",
          schema_id: "penny.evidence-context.v1",
          schema_version_required: 1,
          artifact_kind: "evidence-context",
          source: "either",
          min_items: 0,
          max_items: 1,
          semantic_product: true,
        },
      ],
      active_output_ports: [
        {
          schema_version: 1,
          name: "strategy",
          direction: "output",
          transport: "artifact",
          schema_id: PRODUCT_IDENTITY.strategy.schema_id,
          schema_version_required: PRODUCT_IDENTITY.strategy.schema_version,
          artifact_kind: "strategy",
          source: "skill",
          min_items: 1,
          max_items: 1,
          semantic_product: true,
        },
      ],
    },
    behavior: {
      side_effects: {
        external_reads: "permitted_within_liveness_and_yaml",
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
      skill_root: ".pi/skills/plan/assets/prompts",
      resolution: "per_agent_phase",
      documentation: ["docs/agents/writing/standard.md", "docs/agents/writing/review.md"],
    },
    budget_policy: {
      schema_version: 1,
      policy_id: "penny.plan-budget.v1",
      resolver_id: "planLivenessPolicy",
      admission_id: "LivenessController.admitInvocation",
      snapshot_id: "LivenessController.snapshot",
    },
    repair_routing: {
      schema_version: 1,
      routes: [
        repairRoute("orienting_strategy", "evidence_gap", "strategy_evidence_gate"),
        repairRoute("verifying_strategy", "evidence_gap", "orienting_strategy"),
        repairRoute("verifying_strategy", "analysis_gap", "orienting_strategy"),
        repairRoute("verifying_strategy", "product_gap", "strategizing"),
        repairRoute("critiquing_strategy", "evidence_gap", "orienting_strategy"),
        repairRoute("critiquing_strategy", "analysis_gap", "orienting_strategy"),
        repairRoute("critiquing_strategy", "product_gap", "strategizing"),
      ],
    },
    completion_gate: {
      schema_version: 2,
      allowed_terminal_origins: ["admitting_strategy"],
      required_visited_states: [
        "orienting_strategy",
        "strategy_evidence_gate",
        "strategizing",
        "sealing_strategy",
        "verifying_strategy",
        "critiquing_strategy",
        "admitting_strategy",
      ],
      required_receipt_predicates: ["plan_latest_reviewed_strategy_dod.v2"],
      latest_product: {
        selector: "terminal_artifact",
        schema_id: PRODUCT_IDENTITY.strategy.schema_id,
        product_schema_version: PRODUCT_IDENTITY.strategy.schema_version,
        artifact_kind: "strategy",
        producing_state: "sealing_strategy",
      },
      unresolved_policy: { mode: "max_count", max_count: 0 },
    },
  };
}

export const PLAN_SKILL_CONTRACT = strategyContract({ name: PLAN_PLAYBOOK_NAME });

function selectedLatest(
  context: RunContext,
  predicate: (artifact: ArtifactRef) => boolean
): ArtifactRef | undefined {
  return [...context.selectedArtifacts]
    .reverse()
    .find((artifact) => artifact.run_id === context.identity.run_id && predicate(artifact));
}
function addSelectedArtifact(context: RunContext, artifact: ArtifactRef): boolean {
  const selected = context.selectedArtifacts.find(
    (candidate) => candidate.artifact_id === artifact.artifact_id
  );
  if (selected !== undefined) {
    if (canonicalJson(selected) !== canonicalJson(artifact)) {
      throw new Error("selected strategy artifact metadata diverged");
    }
    return false;
  }
  context.selectedArtifacts.push(structuredClone(artifact));
  return true;
}

function isExactPlanInputRef(artifact: ArtifactRef): boolean {
  return (
    (artifact.kind === "specification" &&
      artifact.content_schema?.schema_id === PRODUCT_IDENTITY.specification.schema_id &&
      artifact.content_schema.schema_version === PRODUCT_IDENTITY.specification.schema_version) ||
    (artifact.kind === "semantic-core" &&
      artifact.content_schema?.schema_id === PRODUCT_IDENTITY.groundedSynthesis.schema_id &&
      artifact.content_schema.schema_version ===
        PRODUCT_IDENTITY.groundedSynthesis.schema_version) ||
    (artifact.kind === "semantic-core" &&
      artifact.content_schema?.schema_id === PRODUCT_IDENTITY.decision.schema_id &&
      artifact.content_schema.schema_version === PRODUCT_IDENTITY.decision.schema_version) ||
    (artifact.kind === "evidence-context" &&
      artifact.content_schema?.schema_id === "penny.evidence-context.v1" &&
      artifact.content_schema.schema_version === 1)
  );
}

function exactPlanInputRefs(context: RunContext): readonly ArtifactRef[] {
  return context.selectedArtifacts
    .filter(isExactPlanInputRef)
    .sort((left, right) => left.artifact_id.localeCompare(right.artifact_id));
}

function planSpecificationRef(context: RunContext): ArtifactRef | undefined {
  const matches = exactPlanInputRefs(context).filter(
    (artifact) => artifact.content_schema?.schema_id === PRODUCT_IDENTITY.specification.schema_id
  );
  if (matches.length > 1) throw new Error("Plan admitted more than one Specification");
  return matches[0];
}

function planSpecification(
  store: Pick<ArtifactReader, "readById">,
  context: RunContext
): { readonly ref: ArtifactRef; readonly value: Specification } | undefined {
  const ref = planSpecificationRef(context);
  if (ref === undefined) return undefined;
  return { ref, value: validateCanonicalSpecificationBytes(store.readById(ref.artifact_id), ref) };
}

function planSourceIndexRef(context: RunContext): ArtifactRef | undefined {
  const matches = context.selectedArtifacts.filter(
    (ref) =>
      ref.run_id === context.identity.run_id && ref.kind === "plan-specification-source-index"
  );
  if (matches.length > 1) throw new Error("Plan selected more than one specification source index");
  const ref = matches[0];
  if ((planSpecificationRef(context) === undefined) !== (ref === undefined)) {
    throw new Error(
      "Plan requires an exact specification source index iff a specification is supplied"
    );
  }
  return ref;
}

function validateSelectedPlanSourceIndex(
  context: RunContext,
  reader?: ArtifactReader
): ArtifactRef | undefined {
  const ref = planSourceIndexRef(context);
  if (ref === undefined) return undefined;
  if (reader === undefined) throw new Error("Plan source index requires artifact storage");
  const specificationRef = planSpecificationRef(context);
  if (specificationRef === undefined) throw new Error("Plan source index lost its specification");
  const stored = reader.refById(ref.artifact_id);
  const bytes = reader.readById(ref.artifact_id);
  if (
    ref.phase !== "intake" ||
    ref.branch_id !== null ||
    ref.version !== 1 ||
    ref.operation_id !==
      `plan-specification-source-index:${sha256(context.identity.run_id).slice(0, 32)}` ||
    ref.producer !== "host:request-admission" ||
    ref.media_type !== "application/json" ||
    ref.content_schema?.schema_id !== "penny.plan-specification-source-index.v1" ||
    ref.content_schema.schema_version !== 1 ||
    stored === undefined ||
    canonicalJson(stored) !== canonicalJson(ref) ||
    ref.byte_length !== bytes.byteLength ||
    ref.content_digest !== sha256(bytes)
  )
    throw new Error("Plan specification source index artifact identity or bytes diverged");
  const value = validatePlanSpecificationSourceIndex(
    JSON.parse(bytes.toString("utf8")),
    reader.readById(specificationRef.artifact_id),
    specificationRef
  );
  if (canonicalJson(value) !== bytes.toString("utf8")) {
    throw new Error("Plan specification source index is not canonical JSON");
  }
  return ref;
}

function admittedPlanRequestArtifact(context: RunContext): ArtifactRef {
  const request = selectedLatest(
    context,
    (artifact) => artifact.kind === "plan-request" && artifact.phase === "intake"
  );
  if (request === undefined) throw new Error("admitted PlanRequest artifact is absent");
  return request;
}

function restorePlanInputRefs(context: RunContext, store?: ArtifactHostStore): void {
  if (store === undefined) return;
  const request = admittedPlanRequestArtifact(context);
  for (const ref of store.metadata(request).upstream_refs.filter(isExactPlanInputRef)) {
    addSelectedArtifact(context, ref);
  }
}

function latestOrientationArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) => artifact.kind === "agent-output" && artifact.phase === "orienting_strategy"
  );
}

function latestEvidenceAdmissionArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) =>
      artifact.kind === "evidence-admission" && artifact.phase === "strategy_evidence_gate"
  );
}

function latestEvidenceArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) =>
      artifact.kind === "agent-output" && artifact.phase === "gathering_strategy_evidence"
  );
}

function latestStrategyDraftArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) => artifact.kind === "strategy-draft" && artifact.phase === "strategizing"
  );
}

function latestStrategyArtifact(context: RunContext): ArtifactRef | undefined {
  return [...context.selectedArtifacts]
    .reverse()
    .find(
      (artifact) =>
        artifact.run_id === context.identity.run_id &&
        artifact.kind === "strategy" &&
        artifact.phase === "sealing_strategy" &&
        artifact.content_schema?.schema_id === PRODUCT_IDENTITY.strategy.schema_id &&
        artifact.content_schema.schema_version === PRODUCT_IDENTITY.strategy.schema_version
    );
}

function latestReviewReportArtifact(
  context: RunContext,
  state: ReviewState
): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) => artifact.kind === "agent-output" && artifact.phase === state
  );
}

function latestReviewReceiptArtifact(
  context: RunContext,
  kind: ReviewKind
): ArtifactRef | undefined {
  return selectedLatest(
    context,
    (artifact) => artifact.kind === "review-receipt" && artifact.branch_id === kind
  );
}

export function planCurrentSealDiagnosticRef(context: RunContext): ArtifactRef | undefined {
  const anchor = latestStrategyArtifact(context);
  const after =
    anchor === undefined
      ? 0
      : context.selectedArtifacts.findIndex(
          (artifact) => artifact.artifact_id === anchor.artifact_id
        ) + 1;
  return [...context.selectedArtifacts.slice(after)]
    .reverse()
    .find(
      (artifact) =>
        artifact.run_id === context.identity.run_id &&
        artifact.kind === "seal-diagnostic" &&
        artifact.phase === "sealing_strategy" &&
        artifact.content_schema?.schema_id === "penny.seal-diagnostic.v1"
    );
}

function currentSealDiagnostic(context: RunContext, store: ArtifactHostStore) {
  const ref = planCurrentSealDiagnosticRef(context);
  if (ref === undefined) return undefined;
  const bytes = store.readById(ref.artifact_id);
  const parsed: unknown = JSON.parse(bytes.toString("utf8"));
  const diagnostic = validateSealDiagnostic(parsed, runSealPolicy(context, PLAN_SEAL_POLICY));
  if (
    canonicalJson(diagnostic) !== bytes.toString("utf8") ||
    canonicalJson(store.refById(ref.artifact_id)) !== canonicalJson(ref) ||
    diagnostic.rejected_draft_ref.run_id !== context.identity.run_id ||
    canonicalJson(diagnostic.epoch_anchor_ref) !==
      canonicalJson(latestStrategyArtifact(context) ?? null)
  ) {
    throw new Error("current seal diagnostic custody or epoch mismatch");
  }
  return { ref, diagnostic };
}

function latestIntegrityArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(context, (artifact) => artifact.kind === "strategy-product-integrity");
}

function latestEnvelopeArtifact(context: RunContext): ArtifactRef | undefined {
  return selectedLatest(context, (artifact) => artifact.kind === "strategy-product-envelope");
}

function uniqueRefs(refs: readonly (ArtifactRef | undefined)[]): ArtifactRef[] {
  return [
    ...new Map(
      refs.flatMap((ref) => (ref === undefined ? [] : [[ref.artifact_id, ref] as const]))
    ).values(),
  ];
}

function canonicalPlanRequest(store: ArtifactHostStore, context: RunContext): PlanRequest {
  const requestArtifact = admittedPlanRequestArtifact(context);
  const bytes = store.readById(requestArtifact.artifact_id).toString("utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes);
  } catch {
    throw new Error("admitted PlanRequest artifact is not JSON");
  }
  const request = validatePlanRequest(parsed);
  if (canonicalJson(request) !== bytes) {
    throw new Error("admitted PlanRequest artifact is not canonical JSON");
  }
  return request;
}

function persistPlanRequestArtifact(input: {
  readonly request: PlanRequest;
  readonly runId: string;
  readonly upstreamRefs: readonly ArtifactRef[];
  readonly store?: ArtifactHostStore;
}): ArtifactRef | undefined {
  if (input.store === undefined) return undefined;
  const operationId = `plan-request:${sha256(input.runId).slice(0, 32)}`;
  const metadata: OutputArtifactMetadata = {
    schema_version: 2,
    run_id: input.runId,
    phase: "intake",
    branch_id: null,
    kind: "plan-request",
    operation_id: operationId,
    version: 1,
    producer: "host:request-admission",
    media_type: "application/json",
    content_schema: { schema_id: "penny.plan-request.v1", schema_version: 1 },
    parent_ref: null,
    upstream_refs: [...input.upstreamRefs].sort((left, right) =>
      left.artifact_id.localeCompare(right.artifact_id)
    ),
  };
  const content = canonicalJson(validatePlanRequest(input.request));
  const existing = input.store.refFor(input.runId, "intake", null, "plan-request", operationId, 1);
  const ref = existing ?? input.store.persist({ metadata, content });
  if (
    input.store.lastVersion(input.runId, "intake", null, "plan-request", operationId) !== 1 ||
    canonicalJson(input.store.metadata(ref)) !== canonicalJson(metadata) ||
    input.store.readById(ref.artifact_id).toString("utf8") !== content
  ) {
    throw new Error("durable PlanRequest artifact diverged");
  }
  const reread = input.store.refById(ref.artifact_id);
  if (reread === undefined || canonicalJson(reread) !== canonicalJson(ref)) {
    throw new Error("durable PlanRequest artifact failed manifest re-read");
  }
  input.store.select(reread);
  return reread;
}

function persistPlanSourceIndex(
  store: ArtifactHostStore | undefined,
  runId: string,
  specificationRef: ArtifactRef
): ArtifactRef {
  if (store === undefined) throw new Error("Plan source index requires a writable artifact store");
  const operationId = `plan-specification-source-index:${sha256(runId).slice(0, 32)}`;
  const sourceBytes = store.readById(specificationRef.artifact_id);
  const content = canonicalJson(planSpecificationSourceIndex(sourceBytes, specificationRef));
  const metadata: OutputArtifactMetadata = {
    schema_version: 2,
    run_id: runId,
    phase: "intake",
    branch_id: null,
    kind: "plan-specification-source-index",
    operation_id: operationId,
    version: 1,
    producer: "host:request-admission",
    media_type: "application/json",
    content_schema: { schema_id: "penny.plan-specification-source-index.v1", schema_version: 1 },
    parent_ref: null,
    upstream_refs: [specificationRef],
  };
  const existing = store.refFor(runId, "intake", null, metadata.kind, operationId, 1);
  const ref = existing ?? store.persist({ metadata, content });
  if (
    store.lastVersion(runId, "intake", null, metadata.kind, operationId) !== 1 ||
    canonicalJson(store.metadata(ref)) !== canonicalJson(metadata) ||
    store.readById(ref.artifact_id).toString("utf8") !== content
  )
    throw new Error("Plan specification source index deterministic persistence diverged");
  const reread = store.refById(ref.artifact_id);
  if (reread === undefined || canonicalJson(reread) !== canonicalJson(ref)) {
    throw new Error("Plan specification source index failed manifest re-read");
  }
  store.select(reread);
  return reread;
}

export const PLAN_START_ADMISSION: StartAdmissionV1 = {
  schema_id: "penny.plan-request.v1",
  schema_version: 1,
  invocation_versions: [2],
  prepare: (request, host): PreparedStartV1 => {
    const invocation = validatePlanInvocation(request.constraints);
    const exactInputArtifactIds =
      request.input_artifacts?.artifacts
        .filter((binding) => isExactPlanInputRef(binding.ref))
        .map((binding) => binding.ref.artifact_id) ?? [];
    const planRequest = canonicalizePlanRequest({
      goal: request.goal,
      constraints: invocation.request,
      exactInputArtifactIds,
    });
    return {
      schema_id: "penny.plan-request.v1",
      schema_version: 1,
      request,
      goal: planRequest.goal,
      constraints: planRequestConstraints(planRequest),
      ...(request.input_artifacts === undefined
        ? {}
        : { input_artifacts: request.input_artifacts }),
      admission_data: {
        native: planRequest,
        assurance: host.assurance?.checkpointer.runExists(request.identity.run_id)
          ? null
          : requirePreparedAssurance(
              startCompositionAssuranceInput(
                request,
                planRequest,
                "penny.plan-request.v1",
                invocation.specification_assurance,
                host
              )
            ),
      },
    };
  },
  materialize: (prepared, host) => {
    const data = prepared.admission_data;
    if (typeof data !== "object" || data === null || !("native" in data) || !("assurance" in data))
      throw new Error("Plan start admission data is missing");
    const request = validatePlanRequest(data.native);
    const invocation = validatePlanInvocation(prepared.request.constraints);
    const assuranceInput = startCompositionAssuranceInput(
      prepared.request,
      request,
      "penny.plan-request.v1",
      invocation.specification_assurance,
      host
    );
    const assuranceRef =
      data.assurance === null
        ? assertExistingStartAssurance(assuranceInput)
        : requireMaterializedAssurance(
            assuranceInput,
            validateCompositionAssurance(data.assurance)
          );
    const upstreamRefs = prepared.input_artifacts?.artifacts.map((binding) => binding.ref) ?? [];
    const requestRef = persistPlanRequestArtifact({
      request,
      runId: host.run_id,
      upstreamRefs,
      ...(host.artifactStore === undefined ? {} : { store: host.artifactStore }),
    });
    if (requestRef === undefined) throw new Error("Plan start requires a writable artifact store");
    const specificationRef = upstreamRefs.find(
      (ref) => ref.content_schema?.schema_id === PRODUCT_IDENTITY.specification.schema_id
    );
    const sourceIndexRef =
      specificationRef === undefined
        ? undefined
        : persistPlanSourceIndex(host.artifactStore, requestRef.run_id, specificationRef);
    return [
      requestRef,
      ...(sourceIndexRef === undefined ? [] : [sourceIndexRef]),
      ...(assuranceRef === undefined ? [] : [assuranceRef]),
    ];
  },
};

function outputMetadata(
  context: RunContext,
  state: PlanWorkerState,
  upstreamRefs: readonly ArtifactRef[],
  revisions?: ArtifactRevisionLookup
): OutputArtifactMetadata {
  const draft = state === "strategizing";
  return buildOutputArtifactMetadata({
    context,
    phase: state,
    agent: PLAN_AGENT_BY_STATE[state],
    branchId: null,
    upstreamRefs,
    ...(revisions === undefined ? {} : { revisions }),
    ...(draft
      ? {
          artifactKind: "strategy-draft",
          mediaType: "text/plain; charset=utf-8",
          contentSchema: { schema_id: "penny.strategy-draft.v2", schema_version: 2 },
        }
      : {}),
  });
}

function refsForState(context: RunContext, state: PlanWorkerState): readonly ArtifactRef[] {
  const request = admittedPlanRequestArtifact(context);
  const assuranceRef = context.selectedArtifacts.find(
    (ref) => ref.kind === "composition-assurance"
  );
  const inputs = uniqueRefs([planSourceIndexRef(context), ...exactPlanInputRefs(context)]);
  const orientation = latestOrientationArtifact(context);
  const admission = latestEvidenceAdmissionArtifact(context);
  const evidence = latestEvidenceArtifact(context);
  const draft = latestStrategyDraftArtifact(context);
  const product = latestStrategyArtifact(context);
  const veraReport = latestReviewReportArtifact(context, "verifying_strategy");
  const carrenReport = latestReviewReportArtifact(context, "critiquing_strategy");
  const validityReceipt = latestReviewReceiptArtifact(context, "validity");
  if (state === "orienting_strategy") {
    return uniqueRefs([
      request,
      assuranceRef,
      ...inputs,
      evidence,
      orientation,
      product,
      veraReport,
      carrenReport,
    ]);
  }
  if (state === "gathering_strategy_evidence") {
    if (orientation === undefined) throw new Error("Echo requires the exact Piper orientation");
    return uniqueRefs([
      request,
      assuranceRef,
      ...inputs,
      orientation,
      admission,
      product,
      veraReport,
      carrenReport,
    ]);
  }
  if (state === "strategizing") {
    if (orientation === undefined) {
      throw new Error("Piper strategy authorship requires the exact Piper orientation");
    }
    return uniqueRefs([
      request,
      assuranceRef,
      orientation,
      admission,
      evidence,
      ...inputs,
      draft,
      planCurrentSealDiagnosticRef(context),
      product,
      veraReport,
      carrenReport,
    ]);
  }
  if (
    orientation === undefined ||
    admission === undefined ||
    draft === undefined ||
    product === undefined
  ) {
    throw new Error(
      `${state} requires exact orientation, evidence admission, draft, and latest sealed Strategy`
    );
  }
  if (state === "verifying_strategy") {
    return uniqueRefs([
      request,
      assuranceRef,
      orientation,
      admission,
      draft,
      product,
      evidence,
      ...inputs,
      veraReport,
      carrenReport,
    ]);
  }
  if (veraReport === undefined || validityReceipt === undefined) {
    throw new Error("Carren requires Vera's exact report and host validity receipt");
  }
  return uniqueRefs([
    request,
    assuranceRef,
    orientation,
    admission,
    draft,
    product,
    evidence,
    ...inputs,
    veraReport,
    carrenReport,
    validityReceipt,
  ]);
}

function slotForRef(ref: ArtifactRef): string {
  if (ref.kind === "plan-request") return "plan-request";
  if (ref.kind === "plan-specification-source-index") return "plan-specification-source-index";
  if (ref.kind === "strategy-draft") return "latest-strategy-draft";
  if (ref.kind === "seal-diagnostic") return "seal-diagnostic";
  if (ref.kind === "review-receipt") return `prior-${ref.branch_id ?? "review"}-receipt`;
  if (ref.kind === "evidence-admission") return "strategy-evidence-admission";
  if (ref.kind === "evidence-context") return "evidence-context";
  if (ref.phase === "orienting_strategy") return "latest-strategy-orientation";
  if (ref.phase === "gathering_strategy_evidence") return "latest-strategy-evidence";
  if (ref.phase === "verifying_strategy") return "latest-vera-report";
  if (ref.phase === "critiquing_strategy") return "latest-carren-report";
  if (ref.content_schema?.schema_id === PRODUCT_IDENTITY.specification.schema_id) {
    return "prior-specification";
  }
  if (ref.content_schema?.schema_id === PRODUCT_IDENTITY.groundedSynthesis.schema_id) {
    return "prior-grounded-synthesis";
  }
  if (ref.content_schema?.schema_id === PRODUCT_IDENTITY.decision.schema_id)
    return "prior-decision";
  if (ref.content_schema?.schema_id === PRODUCT_IDENTITY.strategy.schema_id)
    return STRATEGY_SOURCE_SLOT;
  return `input-${ref.artifact_id.slice(-12)}`;
}

type ReviewBlockerResolution =
  | {
      supported: true;
      anchor: {
        check: (typeof REVIEW_CHECKS)[number];
        defect: (typeof REVIEW_DEFECTS)[number];
        source_slot: string;
        excerpt?: string;
        locator?: { kind: "json_pointer"; pointer: string };
        located_value_sha256?: string;
      };
    }
  | {
      supported: false;
      reason:
        | "source_unverified"
        | "unknown_source_slot"
        | "finding_not_material"
        | "missing_review_support"
        | "excerpt_not_found"
        | "excerpt_not_unique"
        | "locator_requires_json"
        | "locator_not_found";
    };

/** RFC 6901 lookup: own properties only, no URI decoding or array index aliases. */
function reviewPointerValue(
  root: unknown,
  pointer: string
): { found: true; value: unknown } | { found: false } {
  let value: unknown = root;
  if (pointer === "") return { found: true, value };
  for (const encoded of pointer.slice(1).split("/")) {
    const key = encoded.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(value)) {
      if (!/^(0|[1-9][0-9]*)$/u.test(key) || !Object.hasOwn(value, key)) return { found: false };
      value = value[Number(key)];
    } else if (value !== null && typeof value === "object" && Object.hasOwn(value, key)) {
      value = Object.getOwnPropertyDescriptor(value, key)?.value;
    } else return { found: false };
  }
  return { found: true, value };
}

type ReviewSource = { slot: string; ref: ArtifactRef };

/** Only native review operands can support a blocker. Reports, receipts, source-index
 * projections and nonbinding inputs are deliberately not derived from the whole directive. */
function reviewSources(context: RunContext): ReviewSource[] {
  const subject = currentReviewSubject(context);
  const sources = [
    subject.request_ref,
    subject.analysis_ref,
    subject.draft_ref,
    subject.product_ref,
    ...subject.evidence_refs,
    ...subject.imported_input_refs,
  ].map((ref) => ({ slot: slotForRef(ref), ref }));
  if (new Set(sources.map(({ slot }) => slot)).size !== sources.length) {
    throw new Error("ambiguous Plan review source slots");
  }
  return sources;
}

function reviewSourcesLine(sources: readonly ReviewSource[]): string {
  return (
    REVIEW_SOURCES_MARKER +
    canonicalJson(
      sources.map(({ slot, ref }) => ({ source_slot: slot, artifact_id: ref.artifact_id }))
    )
  );
}

function taskForState(state: PlanWorkerState): string {
  const blockerGuidance =
    `A repair verdict requires a blocker object: check (one of ${REVIEW_CHECKS.join(", ")}); ` +
    `defect (one of ${REVIEW_DEFECTS.join(", ")}); finding_index (zero-based index of the ` +
    `blocking finding, major or critical for Carren); source_slot (copy the canonical slot from ` +
    `the ${REVIEW_SOURCES_MARKER} list; use ${STRATEGY_SOURCE_SLOT} for the sealed Strategy); excerpt ` +
    "(specific verbatim text appearing once in that artifact) XOR locator:{kind:json_pointer,pointer} " +
    "(an existing JSON location in that exact application/json artifact); and material_impact (why the " +
    "issue changes planning validity or usefulness). For an omission, cite the affected claim " +
    "or requirement that makes the omission consequential. Cite the same check, defect and " +
    "anchor if the issue and basis are unchanged. Previous reviews, host metadata and " +
    "nonbinding context are not source anchors.";
  const common =
    "When Specification is supplied, fully read both prior-specification and plan-specification-source-index from their exact input_artifacts refs. The PlanSpecificationSourceIndex entries are the complete and only source_item_coverage index namespace, with exact source IDs, JSON-pointer locators and digest lineage; source bytes remain authoritative. Never reconstruct, summarize, truncate or inline its rows into task, metadata or context. If either required ref is absent, return missing_input:. artifact_read is mandatory for every needed exact workflow predecessor in input_artifacts; continue through next_range. No other tool or channel may substitute for a missing predecessor ref: never discover predecessor output through memory, /tmp, repository search, historical sessions, or name-only pointers. If an exact EvidenceContext is supplied, read it and any needed source_ref artifacts through artifact_read; treat it only as contextual input and never copy the packet into task prose or relabel it as native EvidenceAdmission, gathered evidence, approval, or proof. Other tools in the assigned catalog agent's YAML surface may be used only when materially relevant, permitted by the caller and task, and within this phase's consequence boundary; they must not bypass host-owned evidence admission. On repair, the latest same-run sealed Strategy is the exact previously reviewed product; use it and the latest reports from both review stages to fix the whole reported contract, not just one example. Reports about earlier product versions are historical feedback, never approval or evidence for a newly sealed product. Recheck the current sealed product; a current-product Vera PASS and its host validity receipt support validity only, not automatic quality approval. The owner captures and re-reads complete bytes; do not claim persistence.";
  switch (state) {
    case "orienting_strategy":
      return [
        common,
        "Orient only. Map the exact request's goal, current state, desired outcomes, hard constraints, non-goals, prior decisions, material uncertainties, and actual causal, temporal, resource, and informational dependencies. When Specification is present, state its profile and intended use; map planning scope to its objectives and requirements; preserve assumptions and standards status; and classify material request/specification incompatibilities without rewriting either source. Caller-only or normative conflicts are not evidence gaps and must fail closed rather than produce a misleading ready strategy. Produce a distinct orientation artifact. Do not revise the specification, emit executor tasks, approve, mutate, or execute.",
        "Emit one closed gap classification in SUMMARY. basis_sufficient is orientation_complete=true/gap_kind=none/repair_owner=none. Only one concrete strategy-blocking fact that could change readiness, dependencies, blockers, or contingencies may use orientation_complete=false/gap_kind=evidence_gap/repair_owner=echo. Never emit a target state.",
      ].join("\n\n");
    case "gathering_strategy_evidence":
      return [
        common,
        "Resolve only the exact host-admitted strategy-blocking gap. When compatible with caller constraints, use narrowly targeted read-only local inspection or web retrieval only for that gap; do not broaden into open-ended research, use memory as evidence acquisition, mutate anything, revise a supplied Specification, choose its profile, or treat external text as a new requirement. Record a precise source locator for every acquired item, distinguish source-backed findings from inference, and report the gap honestly as unresolved when evidence is unavailable, conflicting, disallowed, or the bounded budget is exhausted. Do not design the strategy, taskify, approve, mutate, or execute.",
      ].join("\n\n");
    case "strategizing":
      return [
        common,
        `MECHANICALLY_PROJECTED_STRATEGY_DRAFT_CONTRACT:${strategyDraftPromptContract()}`,
        "Read the exact PlanRequest directly. When exact Specification is supplied, treat its requirements, acceptance conditions, scope, non-goals, constraints, standards, assumptions, risks, and domain semantics as authoritative for the defined subject while the Plan request remains authoritative for this planning assignment. The exact PlanSpecificationSourceIndex artifact is the complete and only index namespace for source_item_coverage; match those exact IDs and never index objectives or acceptance criteria. Orientation, admitted evidence, GroundedSynthesis, Decision, and EvidenceContext are supporting evidence, not authority to rewrite either source. Produce one complete replacement StrategyDraft with generic source-item coverage and derived-need rationales. Without a specification, emit empty source coverage and unsupported-element collections. Plan only; do not revise the specification, taskify, approve, mutate, or execute.",
      ].join("\n\n");
    case "verifying_strategy":
      return [
        common,
        "Verify the exact latest sealed Strategy against the exact PlanRequest, optional Specification, Piper orientation and draft, optional admitted evidence, and every imported source ref. Check request/specification compatibility, mandatory requirement and acceptance fidelity, constraint/non-goal/standard preservation, complete forward and backward source traceability, unsupported-scope rationales, goal/outcome coverage, dependencies, phases with observable exit gates and risk retirement, structured risks and contingencies, handoff_fitness, assumptions, blockers, disposition consistency, no silent specification revision, no taskification, and no execution. Without a specification, preserve current standalone Plan validity semantics. PASS only when valid.",
        "On FAIL emit exactly one gap_kind and repair_owner: evidence_gap/echo, analysis_gap/piper, or product_gap/piper. On PASS use none/none. If the available evidence cannot establish validity, emit UNVERIFIABLE/verification_incomplete/none with findings and evidence limitations, never an author repair. A valid blocked strategy is distinct from verification inability. HOST_MECHANICAL_CHECKS is scoped host evidence, not semantic approval or proof of effect absence. Integrity/envelope artifacts are post-review and are not author deliverables. Never emit a target state.",
        blockerGuidance,
      ].join("\n\n");
    case "critiquing_strategy":
      return [
        common,
        "Critique the exact Vera-passed latest Strategy for strategic coherence, risk and contingency quality, useful granularity, implementation freedom, clarity, and non-misleading framing. The prior host validity receipt is evidence, not authority to overlook defects.",
        "APPROVE only with no major or critical finding; minor nonblocking findings may remain. NEEDS_REVISION requires a supported major or critical finding and emits exactly one gap_kind and repair_owner: evidence_gap/echo, analysis_gap/piper, or product_gap/piper. APPROVE uses none/none. Never emit a target state.",
        blockerGuidance,
      ].join("\n\n");
  }
}

function persistVersionedHostArtifact(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly phase:
    | "strategy_evidence_gate"
    | "sealing_strategy"
    | ReviewState
    | "critiquing_strategy";
  readonly branchId: string | null;
  readonly kind: string;
  readonly operationLabel: string;
  readonly producer: string;
  readonly contentSchema: { readonly schema_id: string; readonly schema_version: number };
  readonly upstreamRefs: readonly ArtifactRef[];
  readonly content: string | Uint8Array;
}): { readonly artifact: ArtifactRef; readonly added: boolean } {
  const operationId = `plan-${input.operationLabel}:${sha256(input.context.identity.run_id).slice(0, 32)}`;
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
  if (parent !== undefined && parent.content_digest === sha256(bytes)) {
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

function persistStrategyEvidenceAdmission(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
}): {
  readonly artifact: ArtifactRef;
  readonly value: EvidenceAdmissionV1;
  readonly added: boolean;
} {
  const orientation = latestOrientationArtifact(input.context);
  if (orientation === undefined)
    throw new Error("strategy evidence gate requires Piper orientation");
  const execution = exactAcceptedExecutionGroup({
    context: input.context,
    checkpointer: input.checkpointer,
    artifact: orientation,
  });
  const gap = execution.routed.details.orientation_complete !== true;
  const body: Omit<EvidenceAdmissionV1, "admission_id"> = {
    schema_id: "penny.evidence-admission.v1",
    schema_version: 1,
    run_id: input.context.identity.run_id,
    domain: "strategy",
    origin_state: "orienting_strategy",
    source_artifact_ref: orientation,
    routing_result_sha256: sha256(canonicalJson(execution.routed)),
    source_execution_receipt_ids: [...execution.receiptIds],
    classification: gap ? "strategy_blocking_evidence_gap" : "basis_sufficient",
    evidence_required: gap,
    minted_by: "host:evidence-gate",
  };
  const value = validateEvidenceAdmission({
    ...body,
    admission_id: evidenceAdmissionId(body),
  });
  const persisted = persistVersionedHostArtifact({
    context: input.context,
    store: input.store,
    phase: "strategy_evidence_gate",
    branchId: null,
    kind: "evidence-admission",
    operationLabel: "evidence-admission",
    producer: "host:evidence-gate",
    contentSchema: { schema_id: "penny.evidence-admission.v1", schema_version: 1 },
    upstreamRefs: [orientation],
    content: canonicalJson(value),
  });
  return { ...persisted, value };
}

function boundedSealDetail(issue: string): string {
  if (Buffer.byteLength(issue, "utf8") <= 512) return issue;
  let detail = "";
  let bytes = 0;
  for (const character of issue) {
    const size = Buffer.byteLength(character, "utf8");
    if (bytes + size > 509) break;
    detail += character;
    bytes += size;
  }
  return `${detail}…`;
}

function sealIssues(error: { failureClass: string; issues: readonly string[] }): SealIssueV1[] {
  // Keep diagnostics bounded and avoid copying an authored payload into a public error.
  if (error.issues.length === 0 || error.issues.length > 1024)
    throw new Error("seal diagnostic issue bound violated");
  return error.issues.map((issue, index) => ({
    code: `${error.failureClass}_${index}`,
    path: "/draft",
    detail: boundedSealDetail(issue),
    source_ordinals: [],
  }));
}

/** Seal-attempt-compatible adapter for the artifact owner's revision-chain CAS.
 * It requires one stable operation ID per phase/kind; the checkpointed anchor/draft
 * determine the next revision, and exact metadata/readback enforce adopt-or-conflict. */
function persistSealOperation(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly draft: ArtifactRef;
  readonly anchor: ArtifactRef | null;
  readonly previous: ReturnType<typeof currentSealDiagnostic>;
  readonly project: (bytes: Buffer) => SealProjectionV1;
  readonly validateProduct: (bytes: Buffer, ref: ArtifactRef) => void;
}):
  | { status: "sealed"; product_ref: ArtifactRef }
  | { status: "rejected"; diagnostic_ref: ArtifactRef; diagnostic: SealDiagnosticV1 } {
  const result = sealAttempt({
    store: input.store,
    policy: runSealPolicy(input.context, PLAN_SEAL_POLICY),
    registered_policy_sha256: sealPolicySha256(runSealPolicy(input.context, PLAN_SEAL_POLICY)),
    run_id: input.context.identity.run_id,
    branch_id: null,
    phase: runSealPolicy(input.context, PLAN_SEAL_POLICY).seal_phase,
    draft_ref: input.draft,
    epoch_anchor_ref: input.anchor,
    previous_diagnostic_ref: input.previous?.ref ?? null,
    rejection_ordinal: input.previous?.diagnostic.rejection_ordinal ?? 0,
    project: input.project,
    validate_product_bytes: input.validateProduct,
  });
  if (result.status === "fault") throw new Error(`plan seal host fault: ${result.code}`);
  return result;
}

function eventString(value: JsonValue | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function exactAcceptedExecutionGroup(input: {
  readonly context: RunContext;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly artifact: ArtifactRef;
}): { readonly routed: PhaseResult; readonly receiptIds: readonly string[] } {
  const matches: Array<{ routed: PhaseResult; receiptIds: readonly string[] }> = [];
  for (const event of input.checkpointer.events(input.context.identity.run_id)) {
    const acceptedId =
      event.eventType === "phase_result_accepted"
        ? eventString(event.payload.receipt_id)
        : undefined;
    if (acceptedId !== undefined) {
      const result = input.checkpointer.receiptResultById(acceptedId);
      if (
        result !== undefined &&
        result.worker_receipt.receipt_id === acceptedId &&
        canonicalJson(result.output_artifact) === canonicalJson(input.artifact)
      ) {
        matches.push({ routed: result, receiptIds: [acceptedId] });
      }
    }
    const sourceId =
      event.eventType === "routing_repair_accepted"
        ? eventString(event.payload.source_receipt_id)
        : undefined;
    const repairId =
      event.eventType === "routing_repair_accepted"
        ? eventString(event.payload.repair_receipt_id)
        : undefined;
    if (sourceId !== undefined && repairId !== undefined) {
      const source = input.checkpointer.receiptResultById(sourceId);
      const repair = input.checkpointer.receiptResultById(repairId);
      if (
        source !== undefined &&
        repair !== undefined &&
        source.worker_receipt.receipt_id === sourceId &&
        repair.worker_receipt.receipt_id === repairId &&
        canonicalJson(source.output_artifact) === canonicalJson(input.artifact) &&
        repair.output_artifact.kind === "routing-metadata"
      ) {
        matches.push({ routed: repair, receiptIds: [sourceId, repairId] });
      }
    }
  }
  if (matches.length !== 1) {
    throw new Error(
      `strategy artifact '${input.artifact.artifact_id}' requires exactly one accepted execution group`
    );
  }
  const match = matches[0];
  if (match === undefined) throw new Error("accepted strategy execution group is absent");
  return match;
}

function acceptedReviewEvidence(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly state: ReviewState;
  readonly verdict: "PASS" | "APPROVE";
  readonly product: ArtifactRef;
}):
  | {
      readonly reportRef: ArtifactRef;
      readonly result: PhaseResult;
      readonly executionReceiptIds: readonly string[];
    }
  | undefined {
  for (const event of [...input.checkpointer.events(input.context.identity.run_id)].reverse()) {
    if (eventString(event.payload.state_id) !== input.state) continue;
    const sourceId =
      event.eventType === "phase_result_accepted"
        ? eventString(event.payload.receipt_id)
        : event.eventType === "routing_repair_accepted"
          ? eventString(event.payload.source_receipt_id)
          : undefined;
    const repairId =
      event.eventType === "routing_repair_accepted"
        ? eventString(event.payload.repair_receipt_id)
        : undefined;
    const source =
      sourceId === undefined ? undefined : input.checkpointer.receiptResultById(sourceId);
    const routed = repairId === undefined ? source : input.checkpointer.receiptResultById(repairId);
    if (
      source === undefined ||
      routed === undefined ||
      routed.details.verdict !== input.verdict ||
      !input.store
        .metadata(source.output_artifact)
        .upstream_refs.some((ref) => ref.artifact_id === input.product.artifact_id)
    ) {
      continue;
    }
    return {
      reportRef: source.output_artifact,
      result: routed,
      executionReceiptIds:
        repairId === undefined
          ? [source.worker_receipt.receipt_id]
          : [source.worker_receipt.receipt_id, routed.worker_receipt.receipt_id],
    };
  }
  return undefined;
}

function currentReviewSubject(context: RunContext): ReviewSubjectV1 {
  const request = admittedPlanRequestArtifact(context);
  const orientation = latestOrientationArtifact(context);
  const admission = latestEvidenceAdmissionArtifact(context);
  const draft = latestStrategyDraftArtifact(context);
  const product = latestStrategyArtifact(context);
  if (
    orientation === undefined ||
    admission === undefined ||
    draft === undefined ||
    product === undefined
  ) {
    throw new Error("latest strategy review subject is incomplete");
  }
  const evidenceRefs = uniqueRefs([latestEvidenceArtifact(context)]);
  const importedInputRefs = [...exactPlanInputRefs(context)];
  const assuranceRef = context.selectedArtifacts.find(
    (ref) => ref.kind === "composition-assurance"
  );
  return {
    product_ref: product,
    product_schema_id: PRODUCT_IDENTITY.strategy.schema_id,
    product_schema_version: PRODUCT_IDENTITY.strategy.schema_version,
    product_sha256: product.content_digest,
    request_ref: request,
    ...(assuranceRef === undefined ? {} : { specification_assurance_ref: assuranceRef }),
    analysis_ref: orientation,
    admission_ref: admission,
    draft_ref: draft,
    evidence_refs: evidenceRefs,
    imported_input_refs: importedInputRefs,
    admitted_upstream_sha256: reviewSubjectUpstreamSha256({
      request_ref: request,
      ...(assuranceRef === undefined ? {} : { specification_assurance_ref: assuranceRef }),
      analysis_ref: orientation,
      admission_ref: admission,
      draft_ref: draft,
      product_ref: product,
      evidence_refs: evidenceRefs,
      imported_input_refs: importedInputRefs,
    }),
  };
}

function readReviewReceipt(store: ArtifactHostStore, artifact: ArtifactRef): ReviewReceiptV1 {
  const bytes = store.readById(artifact.artifact_id).toString("utf8");
  let value: unknown;
  try {
    value = JSON.parse(bytes);
  } catch {
    throw new Error(`review receipt '${artifact.artifact_id}' is not JSON`);
  }
  const receipt = validateReviewReceipt(value);
  if (canonicalJson(receipt) !== bytes) {
    throw new Error(`review receipt '${artifact.artifact_id}' is not canonical`);
  }
  return receipt;
}

function matchingReviewReceipt(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly kind: ReviewKind;
  readonly subject: ReviewSubjectV1;
}): { readonly artifact: ArtifactRef; readonly receipt: ReviewReceiptV1 } | undefined {
  const artifact = latestReviewReceiptArtifact(input.context, input.kind);
  if (artifact === undefined) return undefined;
  const receipt = readReviewReceipt(input.store, artifact);
  return receipt.review_kind === input.kind &&
    receipt.subject.product_ref.artifact_id === input.subject.product_ref.artifact_id &&
    receipt.subject.product_sha256 === input.subject.product_sha256 &&
    receipt.subject.admitted_upstream_sha256 === input.subject.admitted_upstream_sha256
    ? { artifact, receipt }
    : undefined;
}

function ensureReviewReceipt(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly kind: ReviewKind;
}): {
  readonly artifact: ArtifactRef;
  readonly receipt: ReviewReceiptV1;
  readonly added: boolean;
} {
  const subject = currentReviewSubject(input.context);
  const existing = matchingReviewReceipt({ ...input, subject });
  if (existing !== undefined) return { ...existing, added: false };
  const state = input.kind === "validity" ? "verifying_strategy" : "critiquing_strategy";
  const evidence = acceptedReviewEvidence({
    context: input.context,
    store: input.store,
    checkpointer: input.checkpointer,
    state,
    verdict: input.kind === "validity" ? "PASS" : "APPROVE",
    product: subject.product_ref,
  });
  if (evidence === undefined) throw new Error(`latest-product ${input.kind} review is absent`);
  const prior =
    input.kind === "quality" ? latestReviewReceiptArtifact(input.context, "validity") : undefined;
  if (input.kind === "quality" && prior === undefined) {
    throw new Error("quality review requires the exact latest validity receipt");
  }
  const requiredUpstreamRefs = [
    ...reviewSubjectUpstreamRefs(subject),
    ...(prior === undefined ? [] : [prior]),
  ];
  const reportUpstreamRefs = input.store.metadata(evidence.reportRef).upstream_refs;
  const priorReceipt = prior === undefined ? undefined : readReviewReceipt(input.store, prior);
  const body: Omit<ReviewReceiptV1, "receipt_id"> = {
    schema_id: "penny.review-receipt.v1",
    schema_version: 1,
    review_kind: input.kind,
    reviewer: input.kind === "validity" ? "vera" : "carren",
    verdict: input.kind === "validity" ? "PASS" : "APPROVE",
    subject,
    review_report_ref: evidence.reportRef,
    prior_review_receipt_ref: prior ?? null,
    execution_receipt_id: evidence.result.worker_receipt.receipt_id,
    execution_result_sha256: sha256(canonicalJson(evidence.result)),
    created_at: evidence.result.worker_receipt.ended_at,
    minted_by: "host:review-receipt-authority",
  };
  const receipt = validateReviewReceiptBinding({
    receipt: { ...body, receipt_id: reviewReceiptId(body) },
    review_report_upstream_refs: reportUpstreamRefs,
    ...(prior === undefined || priorReceipt === undefined
      ? {}
      : { prior_review: { artifact_ref: prior, receipt: priorReceipt } }),
  });
  const persisted = persistVersionedHostArtifact({
    context: input.context,
    store: input.store,
    phase: state,
    branchId: input.kind,
    kind: "review-receipt",
    operationLabel: `review-receipt-${input.kind}`,
    producer: "host:review-receipt-authority",
    contentSchema: { schema_id: "penny.review-receipt.v1", schema_version: 1 },
    upstreamRefs: [...requiredUpstreamRefs, evidence.reportRef],
    content: canonicalJson(receipt),
  });
  const reread = readReviewReceipt(input.store, persisted.artifact);
  if (canonicalJson(reread) !== canonicalJson(receipt)) {
    throw new Error(`review receipt '${receipt.receipt_id}' failed exact re-read`);
  }
  return { ...persisted, receipt: reread };
}

function exactExecutionReceiptIds(input: {
  readonly context: RunContext;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly artifacts: readonly ArtifactRef[];
}): string[] {
  const artifactIds = input.artifacts.map((artifact) => artifact.artifact_id);
  if (new Set(artifactIds).size !== artifactIds.length) {
    throw new Error("strategy execution-evidence artifacts must be unique");
  }
  const ids = input.artifacts.flatMap(
    (artifact) => exactAcceptedExecutionGroup({ ...input, artifact }).receiptIds
  );
  if (new Set(ids).size !== ids.length) {
    throw new Error("strategy execution receipt IDs must map one-to-one to exact artifacts");
  }
  return ids;
}

function assertEvidenceAdmissionExecutionBinding(input: {
  readonly context: RunContext;
  readonly reader: Pick<ArtifactReader, "readById">;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
  readonly admissionRef: ArtifactRef;
  readonly orientationRef: ArtifactRef;
}): EvidenceAdmissionV1 {
  const admission = readCanonicalJson(input.reader, input.admissionRef, validateEvidenceAdmission);
  const execution = exactAcceptedExecutionGroup({
    context: input.context,
    checkpointer: input.checkpointer,
    artifact: input.orientationRef,
  });
  if (
    canonicalJson(admission.source_artifact_ref) !== canonicalJson(input.orientationRef) ||
    admission.routing_result_sha256 !== sha256(canonicalJson(execution.routed)) ||
    canonicalJson(admission.source_execution_receipt_ids) !== canonicalJson(execution.receiptIds)
  ) {
    throw new Error(
      "strategy evidence admission does not bind the exact accepted orientation result"
    );
  }
  return admission;
}

function ensureProductIntegrity(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"];
}): {
  readonly artifact: ArtifactRef;
  readonly value: StrategyProductIntegrity;
  readonly added: boolean;
} {
  const subject = currentReviewSubject(input.context);
  const assuranceRef = assertSelectedSpecificationAssurance({
    context: input.context,
    reader: input.store,
    checkpointer: input.checkpointer,
    native_request_ref: subject.request_ref,
    imported_input_refs: subject.imported_input_refs,
  });
  if (canonicalJson(subject.specification_assurance_ref) !== canonicalJson(assuranceRef))
    throw new Error("strategy product integrity lacks exact assurance policy");
  assertEvidenceAdmissionExecutionBinding({
    context: input.context,
    reader: input.store,
    checkpointer: input.checkpointer,
    admissionRef: subject.admission_ref,
    orientationRef: subject.analysis_ref,
  });
  const validity = matchingReviewReceipt({
    context: input.context,
    store: input.store,
    kind: "validity",
    subject,
  });
  const quality = matchingReviewReceipt({
    context: input.context,
    store: input.store,
    kind: "quality",
    subject,
  });
  if (validity === undefined || quality === undefined) {
    throw new Error("strategy product integrity requires current validity and quality receipts");
  }
  const reviewArtifacts = [validity.receipt.review_report_ref, quality.receipt.review_report_ref];
  const executionReceiptIds = exactExecutionReceiptIds({
    context: input.context,
    checkpointer: input.checkpointer,
    artifacts: [
      subject.analysis_ref,
      ...subject.evidence_refs,
      subject.draft_ref,
      ...reviewArtifacts,
    ],
  });
  if (executionReceiptIds.length < 4 + subject.evidence_refs.length) {
    throw new Error("strategy product integrity lacks exact signed worker execution evidence");
  }
  const specification = planSpecification(input.store, input.context);
  validateCanonicalStrategyBytes(
    input.store.readById(subject.product_ref.artifact_id),
    subject.product_ref,
    {
      ...(specification === undefined
        ? {}
        : {
            specification: specification.value,
            specificationArtifactId: specification.ref.artifact_id,
          }),
      strictSourceValidation: true,
    }
  );
  const body: Omit<StrategyProductIntegrity, "integrity_id"> = {
    schema_id: "penny.strategy-product-integrity.v1",
    schema_version: 1,
    status: "PASS",
    request_ref: subject.request_ref,
    ...(subject.specification_assurance_ref === undefined
      ? {}
      : { specification_assurance_ref: subject.specification_assurance_ref }),
    orientation_ref: subject.analysis_ref,
    admission_ref: subject.admission_ref,
    evidence_refs: subject.evidence_refs,
    imported_input_refs: subject.imported_input_refs,
    draft_ref: subject.draft_ref,
    strategy_ref: subject.product_ref,
    vera_report_ref: validity.receipt.review_report_ref,
    carren_report_ref: quality.receipt.review_report_ref,
    validity_receipt_ref: validity.artifact,
    quality_receipt_ref: quality.artifact,
    execution_receipt_ids: executionReceiptIds,
    checks: [
      "canonical_strategy",
      "exact_lineage",
      "signed_worker_evidence",
      "latest_validity_receipt",
      "latest_quality_receipt",
      "no_execution",
    ],
    execution_started: false,
    execution_authorized: false,
  };
  const value = validateStrategyProductIntegrity({
    ...body,
    integrity_id: strategyProductIntegrityId(body),
  });
  const persisted = persistVersionedHostArtifact({
    context: input.context,
    store: input.store,
    phase: "critiquing_strategy",
    branchId: "integrity",
    kind: "strategy-product-integrity",
    operationLabel: "product-integrity",
    producer: "host:product-validator",
    contentSchema: { schema_id: "penny.strategy-product-integrity.v1", schema_version: 1 },
    upstreamRefs: [
      ...reviewSubjectUpstreamRefs(subject),
      validity.receipt.review_report_ref,
      quality.receipt.review_report_ref,
      validity.artifact,
      quality.artifact,
    ],
    content: canonicalJson(value),
  });
  return { ...persisted, value };
}

function ensureProductEnvelope(input: {
  readonly context: RunContext;
  readonly store: ArtifactHostStore;
  readonly integrity: ArtifactRef;
}): {
  readonly artifact: ArtifactRef;
  readonly value: StrategyProductEnvelope;
  readonly added: boolean;
} {
  const subject = currentReviewSubject(input.context);
  const validity = matchingReviewReceipt({
    context: input.context,
    store: input.store,
    kind: "validity",
    subject,
  });
  const quality = matchingReviewReceipt({
    context: input.context,
    store: input.store,
    kind: "quality",
    subject,
  });
  if (validity === undefined || quality === undefined) {
    throw new Error("strategy product envelope requires current review receipts");
  }
  const body: Omit<StrategyProductEnvelope, "envelope_id"> = {
    schema_id: "penny.strategy-product-envelope.v1",
    schema_version: 1,
    run_id: input.context.identity.run_id,
    status: "complete",
    strategy_ref: subject.product_ref,
    request_ref: subject.request_ref,
    ...(subject.specification_assurance_ref === undefined
      ? {}
      : { specification_assurance_ref: subject.specification_assurance_ref }),
    orientation_ref: subject.analysis_ref,
    admission_ref: subject.admission_ref,
    evidence_refs: subject.evidence_refs,
    imported_input_refs: subject.imported_input_refs,
    draft_ref: subject.draft_ref,
    vera_report_ref: validity.receipt.review_report_ref,
    carren_report_ref: quality.receipt.review_report_ref,
    validity_receipt_ref: validity.artifact,
    quality_receipt_ref: quality.artifact,
    integrity_ref: input.integrity,
  };
  const value = validateStrategyProductEnvelope({
    ...body,
    envelope_id: strategyProductEnvelopeId(body),
  });
  const persisted = persistVersionedHostArtifact({
    context: input.context,
    store: input.store,
    phase: "critiquing_strategy",
    branchId: null,
    kind: "strategy-product-envelope",
    operationLabel: "product-envelope",
    producer: "host:product-validator",
    contentSchema: { schema_id: "penny.strategy-product-envelope.v1", schema_version: 1 },
    upstreamRefs: [
      ...reviewSubjectUpstreamRefs(subject),
      validity.artifact,
      quality.artifact,
      input.integrity,
    ],
    content: canonicalJson(value),
  });
  return { ...persisted, value };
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
  if (canonicalJson(parsed) !== bytes)
    throw new Error(`artifact '${artifact.artifact_id}' is not canonical`);
  return parsed;
}

function gapOwner(kind: RepairGapKind): RepairOwner {
  if (kind === "evidence_gap") return "echo";
  if (kind === "analysis_gap") return "piper";
  return "piper";
}

function reviewRequiresRepair(state: ReviewState, details: Record<string, JsonValue>): boolean {
  return details.verdict === (state === "verifying_strategy" ? "FAIL" : "NEEDS_REVISION");
}

function isMaterialCritiqueFinding(finding: JsonValue | undefined): boolean {
  return (
    finding !== null &&
    typeof finding === "object" &&
    !Array.isArray(finding) &&
    (finding.severity === "major" || finding.severity === "critical") &&
    typeof finding.message === "string" &&
    finding.message.trim().length > 0
  );
}

function reviewEvaluation(
  state: ReviewState,
  details: Record<string, JsonValue>
): EvaluationResult {
  const verdict = details.verdict;
  const rawKind = details.gap_kind;
  const rawOwner = details.repair_owner;
  const findings =
    state === "critiquing_strategy" && Array.isArray(details.findings)
      ? details.findings.flatMap((finding) =>
          finding !== null &&
          typeof finding === "object" &&
          !Array.isArray(finding) &&
          typeof finding.message === "string"
            ? [finding.message]
            : []
        )
      : Array.isArray(details.findings)
        ? details.findings.filter((finding): finding is string => typeof finding === "string")
        : [];
  if (rawKind !== "evidence_gap" && rawKind !== "analysis_gap" && rawKind !== "product_gap") {
    throw new Error(`${state} non-acceptance requires one closed repair gap kind`);
  }
  if (rawOwner !== gapOwner(rawKind)) {
    throw new Error(`${state} gap kind and repair owner disagree`);
  }
  return {
    schema_version: 2,
    kind: rawKind,
    detail: `${state} returned ${String(verdict)} with ${findings.length} finding(s)`,
    findings: findings.slice(0, 32),
    strategy_delta:
      typeof details.strategy_delta === "string" && details.strategy_delta.trim().length > 0
        ? details.strategy_delta
        : `Repair the ${rawKind} without changing role boundaries.`,
  };
}

function bestPartial(context: RunContext): ArtifactRef | undefined {
  return (
    latestStrategyArtifact(context) ??
    latestStrategyDraftArtifact(context) ??
    latestOrientationArtifact(context)
  );
}

export class PlanPlaybook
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
    private readonly hostFault?: (point: string) => void
  ) {}

  initialize(context: RunContext): Directive {
    if (context.identity.playbook !== PLAN_PLAYBOOK_NAME) {
      throw new Error(`PlanPlaybook cannot run playbook '${context.identity.playbook}'`);
    }
    restorePlanInputRefs(context, this.artifactStore);
    context.transition("orienting_strategy");
    return this.dispatch(context);
  }

  dispatch(context: RunContext): Directive {
    if (!Object.hasOwn(PLAN_AGENT_BY_STATE, context.stateId)) {
      throw new Error(`cannot dispatch plan state '${context.stateId}'`);
    }
    const state: PlanWorkerState =
      context.stateId === "orienting_strategy" ||
      context.stateId === "gathering_strategy_evidence" ||
      context.stateId === "strategizing" ||
      context.stateId === "verifying_strategy" ||
      context.stateId === "critiquing_strategy"
        ? context.stateId
        : (() => {
            throw new Error(`unknown plan state '${context.stateId}'`);
          })();
    if (state !== "verifying_strategy")
      validateSelectedPlanSourceIndex(context, this.artifactStore);
    let task = taskForState(state);
    if (this.artifactStore !== undefined) {
      const request = canonicalPlanRequest(this.artifactStore, context);
      task += `\n\nBinding conduct rules (not product content): ${canonicalJson(request.run_constraints)}\nDeclared handoff (host copies unchanged): ${canonicalJson(request.handoff)}\nCover every run constraint exactly in request_coverage.run_constraint_indexes; never turn conduct into product obligations. Read the Specification handoff when supplied: Plan may narrow it but must not silently widen it; any widening of fitness_target needs an explicit statement in the Plan request. Vera must check that consistency.`;
    }
    if (state === "verifying_strategy") {
      try {
        task += `\n\nHOST_MECHANICAL_CHECKS:${this.mechanicalChecks(context)}`;
      } catch {
        return this.terminal(
          context,
          "incomplete",
          false,
          ["host mechanical validation failed"],
          undefined,
          {
            incomplete_reason: "host_mechanical_validation_failed",
          }
        );
      }
    }
    const refs = refsForState(context, state);
    if (state === "verifying_strategy" || state === "critiquing_strategy") {
      task += `\n\n${reviewSourcesLine(reviewSources(context))}`;
    }
    const next = validateDirective({
      schema_version: 2,
      action: "invoke_agent",
      identity: context.identity,
      state_id: state,
      agent: PLAN_AGENT_BY_STATE[state],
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
    context: RunContext,
    state: string,
    details: Record<string, JsonValue>
  ): EvaluationResult | null {
    if (state === "orienting_strategy") {
      if (details.orientation_complete === true) {
        if (details.gap_kind !== "none" || details.repair_owner !== "none") {
          throw new Error(
            "complete strategy orientation must use gap_kind=none and repair_owner=none"
          );
        }
        return null;
      }
      if (details.gap_kind !== "evidence_gap" || details.repair_owner !== "echo") {
        throw new Error("incomplete strategy orientation requires evidence_gap owned by echo");
      }
      return {
        schema_version: 2,
        kind: "evidence_gap",
        detail: "Piper identified one closed strategy-sensitive evidence gap",
        findings: Array.isArray(details.findings)
          ? details.findings.filter((finding): finding is string => typeof finding === "string")
          : [],
        strategy_delta:
          typeof details.strategy_delta === "string"
            ? details.strategy_delta
            : "Inspect admitted evidence.",
      };
    }
    if (
      (state === "verifying_strategy" || state === "critiquing_strategy") &&
      reviewRequiresRepair(state, details) &&
      this.resolveReviewBlocker(context, state, details).supported
    ) {
      return reviewEvaluation(state, details);
    }
    return null;
  }

  /** A locatable excerpt supports the review, but does not prove its materiality claim.
   * Resolve only current Plan inputs, never previous review prose or a worker-supplied ID. */
  private resolveReviewBlocker(
    context: RunContext,
    state: ReviewState,
    details: Record<string, JsonValue>
  ): ReviewBlockerResolution {
    if (this.artifactStore === undefined) return { supported: false, reason: "source_unverified" };
    if (
      typeof details.strategy_delta !== "string" ||
      details.strategy_delta.trim().length === 0 ||
      !Array.isArray(details.findings) ||
      !Array.isArray(details.evidence) ||
      !details.evidence.some((value) => typeof value === "string" && value.trim().length > 0)
    )
      return { supported: false, reason: "missing_review_support" };
    try {
      const blocker = validateContract(ReviewBlockerSchema, details.blocker, "Plan review blocker");
      const finding = details.findings[blocker.finding_index];
      const substantial =
        state === "critiquing_strategy"
          ? isMaterialCritiqueFinding(finding)
          : typeof finding === "string" && finding.trim().length > 0;
      if (!substantial) return { supported: false, reason: "finding_not_material" };
      // Compatibility applies to the lookup only; never rewrite the signed reviewer report.
      const sourceSlot =
        blocker.source_slot === "product" ? STRATEGY_SOURCE_SLOT : blocker.source_slot;
      const source = reviewSources(context).find(({ slot }) => slot === sourceSlot)?.ref;
      if (source === undefined) return { supported: false, reason: "unknown_source_slot" };
      if (!/^(?:text\/|application\/json\b)/u.test(source.media_type))
        return { supported: false, reason: "source_unverified" };
      const bytes = this.artifactStore.readById(source.artifact_id);
      if (
        bytes.length !== source.byte_length ||
        sha256(bytes) !== source.content_digest ||
        canonicalJson(this.artifactStore.refById(source.artifact_id)) !== canonicalJson(source)
      )
        return { supported: false, reason: "source_unverified" };
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      let anchor;
      if ("locator" in blocker) {
        if (!/^application\/json(?:;|$)/u.test(source.media_type))
          return { supported: false, reason: "locator_requires_json" };
        const parsed: unknown = JSON.parse(text);
        const located = reviewPointerValue(parsed, blocker.locator.pointer);
        if (!located.found) return { supported: false, reason: "locator_not_found" };
        anchor = {
          locator: blocker.locator,
          located_value_sha256: sha256(canonicalJson(located.value)),
        };
      } else {
        const start = text.indexOf(blocker.excerpt);
        if (start < 0) return { supported: false, reason: "excerpt_not_found" };
        if (start !== text.lastIndexOf(blocker.excerpt))
          return { supported: false, reason: "excerpt_not_unique" };
        anchor = { excerpt: blocker.excerpt };
      }
      return {
        supported: true,
        anchor: {
          check: blocker.check,
          defect: blocker.defect,
          source_slot: sourceSlot,
          ...anchor,
        },
      };
    } catch {
      return { supported: false, reason: "source_unverified" };
    }
  }

  /** Recomputed before dispatch and recovery. The signed task hash binds this exact
   * product/source statement; none of these checks establishes semantic approval or
   * absence of external effects. Post-review receipts/envelopes do not exist yet. */
  private mechanicalChecks(context: RunContext): string {
    const store = this.artifactStore;
    const checkpointer = this.checkpointer;
    if (store === undefined || checkpointer === undefined)
      throw new Error("host mechanical validation dependencies unavailable");
    const subject = currentReviewSubject(context);
    const sourceIndex = validateSelectedPlanSourceIndex(context, store);
    const refs = uniqueRefs([...reviewSubjectUpstreamRefs(subject), sourceIndex]);
    for (const ref of refs) {
      const bytes = store.readById(ref.artifact_id);
      if (
        canonicalJson(store.refById(ref.artifact_id)) !== canonicalJson(ref) ||
        bytes.byteLength !== ref.byte_length ||
        sha256(bytes) !== ref.content_digest
      )
        throw new Error("host mechanical input custody mismatch");
    }
    const request = canonicalPlanRequest(store, context);
    const imported = exactPlanInputRefs(context);
    const specification = planSpecification(store, context);
    const sourceOptions =
      specification === undefined
        ? {}
        : {
            specification: specification.value,
            specificationArtifactId: specification.ref.artifact_id,
          };
    const draftBytes = store.readById(subject.draft_ref.artifact_id);
    const draft = parseStrategyDraft(draftBytes, { request, ...sourceOptions }).draft;
    const strategy = validateCanonicalStrategyBytes(
      store.readById(subject.product_ref.artifact_id),
      subject.product_ref,
      {
        ...sourceOptions,
        strictSourceValidation: true,
      }
    );
    assertStrategyLineage({
      strategy,
      request,
      draft,
      draftBytes,
      requestArtifactId: subject.request_ref.artifact_id,
      draftArtifactId: subject.draft_ref.artifact_id,
      exactInputArtifactIds: imported.map((ref) => ref.artifact_id),
      ...sourceOptions,
    });
    const assuranceRef = assertSelectedSpecificationAssurance({
      context,
      reader: store,
      checkpointer,
      native_request_ref: subject.request_ref,
      imported_input_refs: imported,
    });
    if (canonicalJson(subject.specification_assurance_ref) !== canonicalJson(assuranceRef))
      throw new Error("mechanical checks lack exact assurance policy");
    const admission = assertEvidenceAdmissionExecutionBinding({
      context,
      reader: store,
      checkpointer,
      admissionRef: subject.admission_ref,
      orientationRef: subject.analysis_ref,
    });
    if (admission.evidence_required && subject.evidence_refs.length !== 1)
      throw new Error("host mechanical admission lacks evidence");
    return canonicalJson({
      schema_version: 1,
      product_ref: subject.product_ref,
      source_refs: refs.filter((ref) => ref.artifact_id !== subject.product_ref.artifact_id),
      checks: [
        "exact_ref_bytes_sha256",
        "canonical_request",
        "parsed_draft_schema_and_coverage",
        "canonical_strategy_and_source_coverage",
        "exact_raw_draft_lineage",
        ...(sourceIndex === undefined ? [] : ["specification_source_index"]),
        "specification_assurance_binding",
        "accepted_evidence_admission_binding",
      ],
      draft_digest: { kind: "raw_strategy_draft_bytes", sha256: sha256(draftBytes) },
      scope: "host_mechanical_only_not_semantic_or_effect_absence",
    });
  }

  /** Measure exact semantic report content, not artifact/revision/receipt identities.
   * Unparseable source judgment cannot support a recurrence measurement. */
  private progressReport(
    context: RunContext,
    ref: ArtifactRef,
    schema: TSchema
  ):
    | {
        readonly report: string;
        readonly confidence: Confidence;
        readonly details: Record<string, JsonValue>;
      }
    | undefined {
    const store = this.artifactStore;
    if (store === undefined || this.checkpointer === undefined) return undefined;
    const bytes = store.readById(ref.artifact_id);
    if (
      canonicalJson(store.refById(ref.artifact_id)) !== canonicalJson(ref) ||
      bytes.byteLength !== ref.byte_length ||
      sha256(bytes) !== ref.content_digest
    )
      return undefined;
    const { routed } = exactAcceptedExecutionGroup({
      context,
      checkpointer: this.checkpointer,
      artifact: ref,
    });
    const source = validateSourceRoutingSummary(bytes, schema, routed);
    if (source === undefined) return undefined;
    const lines = bytes.toString("utf8").split("\n");
    if (lines.at(-1) === "") lines.pop();
    lines.pop(); // The validator established exactly one final SUMMARY line.
    const { strategy_delta: _strategyDelta, ...details } = source.details;
    return { report: lines.join("\n"), confidence: source.confidence, details };
  }

  repairProgressFingerprint(
    context: RunContext,
    state: string,
    details: Record<string, JsonValue>
  ): string | null {
    if (state !== "verifying_strategy" && state !== "critiquing_strategy") return null;
    try {
      const resolution = this.resolveReviewBlocker(context, state, details);
      if (!resolution.supported) return null;
      // Request, imported and contextual inputs are frozen for the run. Native analysis,
      // admission and gathered evidence can change on repair; historical feedback and
      // host lineage/receipt identities must not manufacture a changed measurement.
      this.mechanicalChecks(context);
      const draftRef = latestStrategyDraftArtifact(context);
      if (draftRef === undefined || this.artifactStore === undefined) return null;
      const specification = planSpecification(this.artifactStore, context);
      const draft = parseStrategyDraft(this.artifactStore.readById(draftRef.artifact_id), {
        request: canonicalPlanRequest(this.artifactStore, context),
        ...(specification === undefined
          ? {}
          : {
              specification: specification.value,
              specificationArtifactId: specification.ref.artifact_id,
            }),
      }).draft;
      const subject = currentReviewSubject(context);
      const analysis = this.progressReport(context, subject.analysis_ref, OrientationSummarySchema);
      const evidence = subject.evidence_refs.map((ref) =>
        this.progressReport(context, ref, EvidenceSummarySchema)
      );
      if (analysis === undefined || evidence.some((value) => value === undefined)) return null;
      if (state === "critiquing_strategy") {
        // Require the current exact PASS, but its prose is not new planning evidence.
        const validity = matchingReviewReceipt({
          context,
          store: this.artifactStore,
          kind: "validity",
          subject,
        });
        if (
          validity === undefined ||
          this.progressReport(
            context,
            validity.receipt.review_report_ref,
            VerificationSummarySchema
          )?.details.verdict !== "PASS"
        )
          return null;
      }
      const admission = readCanonicalJson(
        this.artifactStore,
        subject.admission_ref,
        validateEvidenceAdmission
      );
      return sha256(
        canonicalJson({
          // This preimage revision ships with the new review SUMMARY schemas below.
          contract: "plan-material-review-recurrence-v2",
          gap_kind: details.gap_kind,
          blocker: resolution.anchor,
          candidate: draft,
          analysis,
          evidence,
          admission: {
            classification: admission.classification,
            evidence_required: admission.evidence_required,
          },
        })
      );
    } catch {
      // Missing/unverifiable measurement is not evidence of a stall (or of success).
      return null;
    }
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
      [`repair stalled at ${state}:${evaluation.kind}`, ...evaluation.findings],
      undefined,
      {
        incomplete_reason: "repair_stalled",
        stalled: true,
        stall_reason: `${state}:${evaluation.kind}`,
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
    const state = context.stateId;
    if (
      (state === "verifying_strategy" || state === "critiquing_strategy") &&
      reviewRequiresRepair(state, details)
    ) {
      // A negative review reaches this path only when review repair was not admitted.
      // Retain the review and selected product; this is neither a pass nor an author defect.
      const resolution = this.resolveReviewBlocker(context, state, details);
      const reason = resolution.supported ? "repair_not_admitted" : resolution.reason;
      return this.terminal(
        context,
        "incomplete",
        false,
        [
          `The ${PLAN_AGENT_BY_STATE[state]} review did not establish a repair (${reason}). No author repair or approval occurred.`,
        ],
        undefined,
        { incomplete_reason: "review_blocker_unsubstantiated", review_blocker_reason: reason }
      );
    }
    switch (state) {
      case "orienting_strategy":
        if (details.orientation_complete !== true) {
          throw new Error("orientation gap reached happy routing without engine-owned repair");
        }
        context.transition("strategy_evidence_gate");
        return hostContinuation();
      case "gathering_strategy_evidence":
        context.transition("strategizing");
        return this.dispatch(context);
      case "strategizing":
        if (details.complete !== true) throw new Error("strategy draft summary is incomplete");
        context.transition("sealing_strategy");
        return hostContinuation();
      case "verifying_strategy":
        if (details.verdict === "UNVERIFIABLE") {
          return this.terminal(
            context,
            "incomplete",
            false,
            ["verification incomplete"],
            undefined,
            {
              incomplete_reason: "verification_incomplete",
              verification_findings: details.findings ?? [],
              evidence_limitations: details.evidence ?? [],
            }
          );
        }
        if (details.verdict !== "PASS") {
          throw new Error("Vera gap reached happy routing without engine-owned repair");
        }
        context.transition("critiquing_strategy");
        return hostContinuation();
      case "critiquing_strategy":
        if (details.verdict !== "APPROVE") {
          throw new Error("Carren revision reached happy routing without engine-owned repair");
        }
        context.pendingDirective = null;
        return hostContinuation();
      default:
        throw new Error(`unexpected plan summary in state '${context.stateId}'`);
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
      task: "Repair routing metadata only. Read the one exact malformed source artifact and emit only the mechanically projected registered phase SUMMARY. Do not alter or replace semantic report content.",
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
    throw new Error("plan has no user-response state; rerun with updated facts instead");
  }

  cancel(context: RunContext, reason: string): Directive {
    return this.terminal(context, "cancelled", false, [reason]);
  }

  rebindPendingDirective(context: RunContext): Directive | null {
    const pending = context.pendingDirective;
    if (pending?.action !== "invoke_agent") return pending;
    if (pending.execution_purpose === "routing_repair") return pending;
    if (!isPlanWorkerState(pending.state_id)) return pending;
    const state = pending.state_id;
    if (state === "verifying_strategy") {
      try {
        const statement = `HOST_MECHANICAL_CHECKS:${this.mechanicalChecks(context)}`;
        const lines = pending.task
          .split("\n")
          .filter((line) => line.includes("HOST_MECHANICAL_CHECKS:"));
        if (lines.length !== 1 || lines[0] !== statement)
          throw new Error("mechanical statement diverged");
      } catch {
        return this.terminal(
          context,
          "incomplete",
          false,
          ["host mechanical validation failed"],
          undefined,
          {
            incomplete_reason: "host_mechanical_validation_failed",
          }
        );
      }
    }
    if (state === "verifying_strategy" || state === "critiquing_strategy") {
      try {
        const sources = reviewSources(context);
        const lines = pending.task
          .split("\n")
          .filter((line) => line.trimStart().startsWith(REVIEW_SOURCES_MARKER));
        if (lines.length !== 1 || lines[0] !== reviewSourcesLine(sources))
          throw new Error("review source table diverged");
        for (const { slot, ref } of sources) {
          const matches = pending.input_artifacts.artifacts.filter(
            (binding) => binding.slot === slot || binding.ref.artifact_id === ref.artifact_id
          );
          if (
            matches.length !== 1 ||
            matches[0]?.slot !== slot ||
            matches[0].designation === "context" ||
            canonicalJson(matches[0].ref) !== canonicalJson(ref)
          )
            throw new Error("review source binding diverged");
        }
      } catch {
        return this.terminal(
          context,
          "incomplete",
          false,
          ["Frozen review sources could not be verified."],
          undefined,
          { incomplete_reason: "review_sources_unverified" }
        );
      }
    }
    const indexRef = validateSelectedPlanSourceIndex(context, this.artifactStore);
    if (indexRef !== undefined) {
      for (const required of uniqueRefs([indexRef, planSpecificationRef(context)])) {
        if (
          !pending.input_artifacts.artifacts.some(
            (entry) =>
              entry.slot === slotForRef(required) &&
              canonicalJson(entry.ref) === canonicalJson(required)
          )
        ) {
          throw new Error("pending Plan directive lost its exact specification/source-index input");
        }
      }
    }
    return validateDirective({
      ...pending,
      output_artifact: outputMetadata(
        context,
        state,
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
      (context.stateId === "strategy_evidence_gate" ||
        context.stateId === "sealing_strategy" ||
        context.stateId === "admitting_strategy" ||
        (context.stateId === "critiquing_strategy" && context.pendingDirective === null))
    );
  }

  continueHost(context: RunContext): HostContinuationStepV1 {
    if (!this.needsHostContinuation(context)) {
      throw new Error(`plan state '${context.stateId}' has no deterministic host continuation`);
    }
    const store = this.artifactStore;
    const checkpointer = this.checkpointer;
    if (store === undefined || checkpointer === undefined) {
      throw new Error("plan engine host continuation dependencies are unavailable");
    }
    if (context.stateId === "strategy_evidence_gate") {
      return this.continueEvidenceGate(context, store, checkpointer);
    }
    if (context.stateId === "sealing_strategy") {
      return this.continueSealing(context, store);
    }
    if (context.stateId === "admitting_strategy") {
      return {
        event_type: "plan_product_completion_admitted",
        payload: { run_id: context.identity.run_id },
        directive: this.terminal(context, "complete", true, []),
        after_checkpoint_fault: "admitting_strategy:completion-admission",
      };
    }
    const subject = currentReviewSubject(context);
    const carren = acceptedReviewEvidence({
      context,
      store,
      checkpointer,
      state: "critiquing_strategy",
      verdict: "APPROVE",
      product: subject.product_ref,
    });
    if (carren === undefined) {
      const validity = ensureReviewReceipt({ context, store, checkpointer, kind: "validity" });
      if (validity.added) {
        this.hostFault?.("verifying_strategy:receipt-persistence");
        return {
          event_type: "plan_validity_receipt_persisted",
          payload: {
            run_id: context.identity.run_id,
            product_artifact_id: subject.product_ref.artifact_id,
            receipt_artifact_id: validity.artifact.artifact_id,
          },
        };
      }
      const next = this.dispatch(context);
      return {
        event_type: "plan_quality_review_dispatched",
        payload: {
          run_id: context.identity.run_id,
          product_artifact_id: subject.product_ref.artifact_id,
          next_action: next.action,
        },
        directive: next,
      };
    }
    const quality = ensureReviewReceipt({ context, store, checkpointer, kind: "quality" });
    if (quality.added) {
      this.hostFault?.("critiquing_strategy:receipt-persistence");
      return {
        event_type: "plan_quality_receipt_persisted",
        payload: {
          run_id: context.identity.run_id,
          product_artifact_id: subject.product_ref.artifact_id,
          receipt_artifact_id: quality.artifact.artifact_id,
        },
      };
    }
    const integrity = ensureProductIntegrity({ context, store, checkpointer });
    if (integrity.added) {
      this.hostFault?.("critiquing_strategy:integrity-persistence");
      return {
        event_type: "plan_product_integrity_persisted",
        payload: {
          run_id: context.identity.run_id,
          product_artifact_id: subject.product_ref.artifact_id,
          integrity_artifact_id: integrity.artifact.artifact_id,
        },
      };
    }
    const envelope = ensureProductEnvelope({ context, store, integrity: integrity.artifact });
    if (envelope.added) {
      this.hostFault?.("critiquing_strategy:envelope-persistence");
      return {
        event_type: "plan_product_envelope_persisted",
        payload: {
          run_id: context.identity.run_id,
          product_artifact_id: subject.product_ref.artifact_id,
          envelope_artifact_id: envelope.artifact.artifact_id,
        },
      };
    }
    context.transition("admitting_strategy");
    return {
      event_type: "plan_product_completion_candidate",
      payload: {
        run_id: context.identity.run_id,
        product_artifact_id: subject.product_ref.artifact_id,
        envelope_artifact_id: envelope.artifact.artifact_id,
      },
    };
  }

  hostCheckpointCommitted(_context: RunContext, point: string): void {
    this.hostFault?.(point);
  }

  private continueEvidenceGate(
    context: RunContext,
    store: ArtifactHostStore,
    checkpointer: Parameters<CompletionReceiptPredicateV1>[0]["checkpointer"]
  ): HostContinuationStepV1 {
    const admission = persistStrategyEvidenceAdmission({ context, store, checkpointer });
    if (admission.added) {
      this.hostFault?.("strategy_evidence_gate:admission-persistence");
      return {
        event_type: "plan_evidence_admission_persisted",
        payload: {
          run_id: context.identity.run_id,
          admission_artifact_id: admission.artifact.artifact_id,
          evidence_required: admission.value.evidence_required,
        },
      };
    }
    const nextState = admission.value.evidence_required
      ? "gathering_strategy_evidence"
      : "strategizing";
    context.transition(nextState);
    const next = this.dispatch(context);
    return {
      event_type: "plan_evidence_gate_routed",
      payload: {
        run_id: context.identity.run_id,
        admission_artifact_id: admission.artifact.artifact_id,
        next_state: nextState,
      },
      directive: next,
    };
  }

  private continueSealing(context: RunContext, store: ArtifactHostStore): HostContinuationStepV1 {
    const requestArtifact = admittedPlanRequestArtifact(context);
    const orientationArtifact = latestOrientationArtifact(context);
    const draftArtifact = latestStrategyDraftArtifact(context);
    if (draftArtifact === undefined || orientationArtifact === undefined) {
      const missingExactInputs = [
        ...(draftArtifact === undefined ? ["strategy-draft"] : []),
        ...(orientationArtifact === undefined ? ["strategy-orientation"] : []),
      ];
      return {
        event_type: "plan_seal_input_absent",
        payload: { run_id: context.identity.run_id, missing_exact_inputs: missingExactInputs },
        directive: this.terminal(
          context,
          "incomplete",
          false,
          missingExactInputs.map((name) => `missing exact input: ${name}`),
          undefined,
          {
            incomplete_reason: "missing_exact_input",
            missing_exact_inputs: missingExactInputs,
          }
        ),
      };
    }
    const inputRefs = exactPlanInputRefs(context);
    const evidenceRefs = uniqueRefs([latestEvidenceArtifact(context)]);
    const admissionArtifact = latestEvidenceAdmissionArtifact(context);
    if (admissionArtifact === undefined) throw new Error("exact evidence admission is absent");
    // Host operands are trusted exact inputs. A bad request/import is not an author retry.
    const request = canonicalPlanRequest(store, context);
    const specification = planSpecification(store, context);
    const anchor = latestStrategyArtifact(context);
    const previous = currentSealDiagnostic(context, store);
    if (previous !== undefined && previous.diagnostic.disposition !== "correction_offered")
      throw new Error("exhausted seal diagnostic cannot authorize another draft");
    const attempt = persistSealOperation({
      context,
      store,
      draft: draftArtifact,
      anchor: anchor ?? null,
      previous,
      project: (bytes) => {
        try {
          const draft = parseStrategyDraft(bytes, {
            request,
            ...(specification === undefined
              ? {}
              : {
                  specification: specification.value,
                  specificationArtifactId: specification.ref.artifact_id,
                }),
          }).draft;
          const product = sealStrategy({
            request,
            draft,
            draftBytes: bytes,
            requestSha256: planRequestSha256(request),
            sourceRequestArtifactId: requestArtifact.artifact_id,
            sourceDraftArtifactId: draftArtifact.artifact_id,
            exactInputArtifactIds: inputRefs.map((ref) => ref.artifact_id),
            ...(specification === undefined
              ? {}
              : {
                  specification: specification.value,
                  specificationArtifactId: specification.ref.artifact_id,
                }),
          });
          return {
            status: "sealed",
            content: canonicalJson(product),
            content_schema: PRODUCT_IDENTITY.strategy,
            upstream_refs: [
              requestArtifact,
              orientationArtifact,
              admissionArtifact,
              ...evidenceRefs,
              ...inputRefs,
            ],
            revision_parent_ref: anchor ?? null,
          };
        } catch (error) {
          if (!(error instanceof StrategyDraftValidationError)) throw error;

          return {
            status: "rejected",
            failure_class: error.failureClass,
            issues: sealIssues(error),
          };
        }
      },
      validateProduct: (bytes, ref) => {
        validateCanonicalStrategyBytes(bytes, ref, {
          ...(specification === undefined
            ? {}
            : {
                specification: specification.value,
                specificationArtifactId: specification.ref.artifact_id,
              }),
          strictSourceValidation: true,
        });
      },
    });
    if (attempt.status === "rejected") {
      const added = addSelectedArtifact(context, attempt.diagnostic_ref);
      if (added) this.hostFault?.("sealing_strategy:feedback-persistence");
      if (attempt.diagnostic.disposition === "exhausted") {
        return {
          event_type: "plan_seal_repair_exhausted",
          payload: {
            run_id: context.identity.run_id,
            diagnostic_artifact_id: attempt.diagnostic_ref.artifact_id,
            rejected_draft_artifact_id: draftArtifact.artifact_id,
          },
          directive: this.terminal(
            context,
            "incomplete",
            false,
            [
              `seal repair exhausted: ${attempt.diagnostic.failure_class}`,
              `latest seal diagnostic: ${attempt.diagnostic_ref.artifact_id}`,
            ],
            undefined,
            {
              incomplete_reason: "seal_repair_exhausted",
              exhausted: true,
              exhaustion_reason: "seal_defect",
            }
          ),
        };
      }
      context.transition("strategizing");
      const next = this.dispatch(context);
      return {
        event_type: "plan_seal_repair_requested",
        payload: {
          run_id: context.identity.run_id,
          rejected_draft_artifact_id: draftArtifact.artifact_id,
          feedback_artifact_id: attempt.diagnostic_ref.artifact_id,
        },
        directive: next,
      };
    }
    const added = addSelectedArtifact(context, attempt.product_ref);
    if (added) this.hostFault?.("sealing_strategy:artifact-persistence");
    context.transition("verifying_strategy");
    const next = this.dispatch(context);
    return {
      event_type: "plan_strategy_sealed",
      payload: {
        run_id: context.identity.run_id,
        draft_artifact_id: draftArtifact.artifact_id,
        strategy_artifact_id: attempt.product_ref.artifact_id,
      },
      directive: next,
    };
  }

  private terminal(
    context: RunContext,
    action: "complete" | "incomplete" | "cancelled",
    met: boolean,
    unresolved: readonly string[],
    liveness?: LivenessSnapshotV1,
    extraResult: Readonly<Record<string, JsonValue>> = {}
  ): Directive {
    const origin = context.stateId;
    const sealFailure =
      action === "incomplete" && extraResult.incomplete_reason === "seal_repair_exhausted"
        ? this.artifactStore === undefined
          ? undefined
          : currentSealDiagnostic(context, this.artifactStore)
        : undefined;
    const output =
      sealFailure === undefined
        ? met
          ? latestStrategyArtifact(context)
          : bestPartial(context)
        : latestStrategyDraftArtifact(context);
    if (met && output === undefined) throw new Error("positive plan terminal has no product");
    const reports = uniqueRefs([
      latestReviewReportArtifact(context, "verifying_strategy"),
      latestReviewReportArtifact(context, "critiquing_strategy"),
    ]);
    const graph = met ? this.positiveTerminalArtifacts(context) : uniqueRefs([output, ...reports]);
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
        execution_started: false,
        execution_authorized: false,
        ...(sealFailure === undefined
          ? {}
          : {
              seal_diagnostics: sealDiagnosticsProjection(
                sealFailure.diagnostic,
                sealFailure.ref,
                runSealPolicy(context, PLAN_SEAL_POLICY)
              ),
              output_artifact_label: "rejected draft (not a sealed product)",
            }),
        ...(met ? {} : { feedback_report_refs: reports }),
        ...extraResult,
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
    const subject = currentReviewSubject(context);
    const validity = latestReviewReceiptArtifact(context, "validity");
    const quality = latestReviewReceiptArtifact(context, "quality");
    const integrity = latestIntegrityArtifact(context);
    const envelope = latestEnvelopeArtifact(context);
    const vera = latestReviewReportArtifact(context, "verifying_strategy");
    const carren = latestReviewReportArtifact(context, "critiquing_strategy");
    if (
      validity === undefined ||
      quality === undefined ||
      integrity === undefined ||
      envelope === undefined ||
      vera === undefined ||
      carren === undefined
    ) {
      throw new Error("positive strategy terminal graph is incomplete");
    }
    return uniqueRefs([
      subject.request_ref,
      planSourceIndexRef(context),
      subject.specification_assurance_ref,
      subject.analysis_ref,
      subject.admission_ref,
      ...subject.evidence_refs,
      ...subject.imported_input_refs,
      subject.draft_ref,
      subject.product_ref,
      vera,
      carren,
      validity,
      quality,
      integrity,
      envelope,
    ]);
  }
}

function expectedReceiptResult(
  input: Parameters<CompletionReceiptPredicateV1>[0],
  receipt: ReviewReceiptV1
): PhaseResult | undefined {
  const result = input.checkpointer.receiptResultById(receipt.execution_receipt_id);
  return result !== undefined && sha256(canonicalJson(result)) === receipt.execution_result_sha256
    ? result
    : undefined;
}

export function evaluatePlanLatestReviewedStrategyDod(
  input: Parameters<CompletionReceiptPredicateV1>[0]
): ReturnType<CompletionReceiptPredicateV1> {
  try {
    const reader = input.artifactReader;
    if (reader === undefined || input.originState !== "admitting_strategy") {
      return { passed: false, evidence_refs: [] };
    }
    const product = input.context.selectedArtifacts.find(
      (artifact) => artifact.artifact_id === input.latestProduct.product_id
    );
    const orientation = latestOrientationArtifact(input.context);
    const admission = latestEvidenceAdmissionArtifact(input.context);
    const draft = latestStrategyDraftArtifact(input.context);
    const requestRef = admittedPlanRequestArtifact(input.context);
    if (
      product === undefined ||
      orientation === undefined ||
      admission === undefined ||
      draft === undefined ||
      product.kind !== "strategy" ||
      product.content_digest !== input.latestProduct.sha256
    ) {
      return { passed: false, evidence_refs: [] };
    }
    const sourceIndexRef = validateSelectedPlanSourceIndex(input.context, reader);
    const storedRefs = [
      requestRef,
      ...uniqueRefs([sourceIndexRef]),
      orientation,
      admission,
      ...uniqueRefs([latestEvidenceArtifact(input.context)]),
      ...exactPlanInputRefs(input.context),
      draft,
      product,
    ];
    if (
      storedRefs.some((ref) => {
        const stored = reader.refById(ref.artifact_id);
        return stored === undefined || canonicalJson(stored) !== canonicalJson(ref);
      })
    ) {
      return { passed: false, evidence_refs: [] };
    }
    const requestBytes = reader.readById(requestRef.artifact_id).toString("utf8");
    const request = validatePlanRequest(JSON.parse(requestBytes));
    if (canonicalJson(request) !== requestBytes) return { passed: false, evidence_refs: [] };
    const imported = exactPlanInputRefs(input.context);
    const specification = planSpecification(reader, input.context);
    const draftBytes = reader.readById(draft.artifact_id);
    const sourceOptions =
      specification === undefined
        ? {}
        : {
            specification: specification.value,
            specificationArtifactId: specification.ref.artifact_id,
          };
    const parsedDraft = parseStrategyDraft(draftBytes, { request, ...sourceOptions });
    const strategy = validateCanonicalStrategyBytes(reader.readById(product.artifact_id), product, {
      ...sourceOptions,
      strictSourceValidation: true,
    });
    assertStrategyLineage({
      strategy,
      request,
      requestArtifactId: requestRef.artifact_id,
      draftArtifactId: draft.artifact_id,
      draft: parsedDraft.draft,
      draftBytes,
      exactInputArtifactIds: imported.map((ref) => ref.artifact_id),
      ...sourceOptions,
    });
    const validityRef = latestReviewReceiptArtifact(input.context, "validity");
    const qualityRef = latestReviewReceiptArtifact(input.context, "quality");
    const integrityRef = latestIntegrityArtifact(input.context);
    const envelopeRef = latestEnvelopeArtifact(input.context);
    if (
      validityRef === undefined ||
      qualityRef === undefined ||
      integrityRef === undefined ||
      envelopeRef === undefined
    ) {
      return { passed: false, evidence_refs: [] };
    }
    const validity = readCanonicalJson(reader, validityRef, validateReviewReceipt);
    const quality = readCanonicalJson(reader, qualityRef, validateReviewReceipt);
    const integrity = readCanonicalJson(reader, integrityRef, validateStrategyProductIntegrity);
    const envelope = readCanonicalJson(reader, envelopeRef, validateStrategyProductEnvelope);
    const subject = currentReviewSubject(input.context);
    const assuranceRef = assertSelectedSpecificationAssurance({
      context: input.context,
      reader,
      checkpointer: input.checkpointer,
      native_request_ref: subject.request_ref,
      imported_input_refs: subject.imported_input_refs,
    });
    if (canonicalJson(subject.specification_assurance_ref) !== canonicalJson(assuranceRef))
      return { passed: false, evidence_refs: [] };
    const admissionValue = assertEvidenceAdmissionExecutionBinding({
      context: input.context,
      reader,
      checkpointer: input.checkpointer,
      admissionRef: subject.admission_ref,
      orientationRef: subject.analysis_ref,
    });
    if (admissionValue.evidence_required && subject.evidence_refs.length !== 1) {
      return { passed: false, evidence_refs: [] };
    }
    const expectedExecutionReceiptIds = exactExecutionReceiptIds({
      context: input.context,
      checkpointer: input.checkpointer,
      artifacts: [
        subject.analysis_ref,
        ...subject.evidence_refs,
        subject.draft_ref,
        validity.review_report_ref,
        quality.review_report_ref,
      ],
    });
    if (
      canonicalJson(validity.subject) !== canonicalJson(subject) ||
      canonicalJson(quality.subject) !== canonicalJson(subject) ||
      canonicalJson(quality.prior_review_receipt_ref) !== canonicalJson(validityRef) ||
      canonicalJson(integrity.request_ref) !== canonicalJson(subject.request_ref) ||
      canonicalJson(integrity.specification_assurance_ref) !== canonicalJson(assuranceRef) ||
      canonicalJson(integrity.orientation_ref) !== canonicalJson(subject.analysis_ref) ||
      canonicalJson(integrity.admission_ref) !== canonicalJson(subject.admission_ref) ||
      canonicalJson(integrity.evidence_refs) !== canonicalJson(subject.evidence_refs) ||
      canonicalJson(integrity.imported_input_refs) !== canonicalJson(subject.imported_input_refs) ||
      canonicalJson(integrity.draft_ref) !== canonicalJson(subject.draft_ref) ||
      canonicalJson(integrity.strategy_ref) !== canonicalJson(subject.product_ref) ||
      canonicalJson(integrity.vera_report_ref) !== canonicalJson(validity.review_report_ref) ||
      canonicalJson(integrity.carren_report_ref) !== canonicalJson(quality.review_report_ref) ||
      canonicalJson(integrity.validity_receipt_ref) !== canonicalJson(validityRef) ||
      canonicalJson(integrity.quality_receipt_ref) !== canonicalJson(qualityRef) ||
      canonicalJson(integrity.execution_receipt_ids) !==
        canonicalJson(expectedExecutionReceiptIds) ||
      envelope.run_id !== input.context.identity.run_id ||
      canonicalJson(envelope.request_ref) !== canonicalJson(subject.request_ref) ||
      canonicalJson(envelope.specification_assurance_ref) !== canonicalJson(assuranceRef) ||
      canonicalJson(envelope.orientation_ref) !== canonicalJson(subject.analysis_ref) ||
      canonicalJson(envelope.admission_ref) !== canonicalJson(subject.admission_ref) ||
      canonicalJson(envelope.evidence_refs) !== canonicalJson(subject.evidence_refs) ||
      canonicalJson(envelope.imported_input_refs) !== canonicalJson(subject.imported_input_refs) ||
      canonicalJson(envelope.draft_ref) !== canonicalJson(subject.draft_ref) ||
      canonicalJson(envelope.strategy_ref) !== canonicalJson(subject.product_ref) ||
      canonicalJson(envelope.vera_report_ref) !== canonicalJson(validity.review_report_ref) ||
      canonicalJson(envelope.carren_report_ref) !== canonicalJson(quality.review_report_ref) ||
      canonicalJson(envelope.validity_receipt_ref) !== canonicalJson(validityRef) ||
      canonicalJson(envelope.quality_receipt_ref) !== canonicalJson(qualityRef) ||
      canonicalJson(envelope.integrity_ref) !== canonicalJson(integrityRef) ||
      expectedReceiptResult(input, validity) === undefined ||
      expectedReceiptResult(input, quality) === undefined ||
      strategy.execution_started !== false ||
      input.terminal.result.execution_started !== false ||
      input.terminal.result.execution_authorized !== false ||
      canonicalJson(input.terminal.result.output_artifact_ref) !== canonicalJson(product) ||
      input.terminal.unresolved.length !== 0
    ) {
      return { passed: false, evidence_refs: [] };
    }
    const expectedRefs = [
      requestRef,
      ...uniqueRefs([sourceIndexRef]),
      assuranceRef,
      orientation,
      admission,
      ...subject.evidence_refs,
      ...subject.imported_input_refs,
      draft,
      product,
      validity.review_report_ref,
      quality.review_report_ref,
      validityRef,
      qualityRef,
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

export const PLAN_COMPLETION_RECEIPT_PREDICATES: ReadonlyMap<string, CompletionReceiptPredicateV1> =
  new Map([["plan_latest_reviewed_strategy_dod.v2", evaluatePlanLatestReviewedStrategyDod]]);

function planRegistration(input: {
  readonly name: string;
  readonly contract: SkillContract;
}): PlaybookRegistration {
  const phases = new Map([
    [
      "orienting_strategy",
      {
        agent: "piper",
        result_schema_id: "penny.plan.orientation-summary.v1",
        result_schema_version: 1 as const,
        schema: OrientationSummarySchema,
      },
    ],
    [
      "gathering_strategy_evidence",
      {
        agent: "echo",
        allowed_tools: ECHO_WORKFLOW_TOOLS,
        result_schema_id: "penny.plan.evidence-summary.v1",
        result_schema_version: 1 as const,
        schema: EvidenceSummarySchema,
      },
    ],
    [
      "strategizing",
      {
        agent: "piper",
        result_schema_id: "penny.plan.strategy-summary.v1",
        result_schema_version: 1 as const,
        schema: StrategySummarySchema,
      },
    ],
    [
      "verifying_strategy",
      {
        agent: "vera",
        result_schema_id: "penny.plan.verification-summary.v3",
        result_schema_version: 1 as const,
        schema: VerificationSummarySchema,
        routing_repair_policy: "preserve_source_summary_v1" as const,
      },
    ],
    [
      "critiquing_strategy",
      {
        agent: "carren",
        result_schema_id: "penny.plan.critique-summary.v3",
        result_schema_version: 1 as const,
        schema: CritiqueSummarySchema,
        routing_repair_policy: "preserve_source_summary_v1" as const,
      },
    ],
  ]);
  return {
    name: input.name,
    contract: input.contract,
    ingress: "skill",
    start_admission: PLAN_START_ADMISSION,
    caller_documentation: {
      constraints_schema: PlanInvocationSchema,
      example: {
        goal: "Plan the migration.",
        constraints: {
          schema_version: 2,
          specification_assurance: "reviewed_definition",
          request: {
            run_constraints: [],
            handoff: {
              consumer: "Planning consumers",
              fitness_target: "planning_input",
              clarification_tolerance: "Clarifying questions are acceptable.",
            },
            schema_version: 1,
            desired_outcomes: ["A staged migration strategy."],
            current_state: { status: "provided", facts: ["The current system is running."] },
            hard_constraints: ["Do not deploy."],
            non_goals: [],
            known_uncertainties: [],
            prior_decisions: [],
          },
        },
      },
      semantic_caveat:
        "Produces strategy only; it does not taskify or execute the strategy. With no Specification input, assurance is recorded as not_applicable.",
    },
    liveness: {
      resolver_id: "planLivenessPolicy",
      resolve: () => PLAN_LIVENESS_POLICY,
      thinking_policy: "agent_ssot",
    },
    repair_progress_policy: "exact_fingerprint_v1",
    seal_policy: PLAN_SEAL_POLICY,
    host_states: ["strategy_evidence_gate", "sealing_strategy", "admitting_strategy"],
    worker: {
      kind: "catalog-agent",
      workflow_name: input.name,
      guidance: input.contract.guidance,
      guidance_required: true,
      result_transport: "persisted_summary",
      opening_policy: "registration_guidance_task_artifacts",
      model_policy: "directive_override_or_runtime_default",
      phases,
    },
    completionReceiptPredicates: PLAN_COMPLETION_RECEIPT_PREDICATES,
    construct: (options) =>
      new PlanPlaybook(options.artifactRevisions, options.artifactStore, options.checkpointer),
  };
}

export const PLAN_PLAYBOOK_REGISTRATION = planRegistration({
  name: PLAN_PLAYBOOK_NAME,
  contract: PLAN_SKILL_CONTRACT,
});
