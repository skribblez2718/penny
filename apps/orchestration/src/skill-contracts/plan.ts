import { PRODUCT_IDENTITY } from "./product-identities.js";
import { Type, type Static } from "typebox";

import { canonicalJson, sha256 } from "../checkpointer.js";
import { ArtifactRefSchema, ConfidenceSchema, type ArtifactRef } from "../contracts.js";
import {
  validateCanonicalSpecificationBytes,
  validateSpecification,
  type Specification,
} from "./define.js";
import {
  HandoffSchema,
  validateHandoff,
  ArtifactIdSchema,
  OpaqueIdSchema,
  Sha256Schema,
  SkillSchemaValidationError,
  TextSchema,
  assertText,
  assertUnique,
  validateSkillSchema,
} from "./common.js";

const MAX_PLAN_INPUTS = 4;
const MAX_STRATEGY_PROSE_BYTES = 65_536;
const MAX_STRATEGY_CORE_LINE_BYTES = 49_152;
const MAX_STRATEGY_SUMMARY_LINE_BYTES = 256;
export const MAX_PERSISTED_STRATEGY_DRAFT_BYTES = 131_072;

const CurrentStateSchema = Type.Union([
  Type.Object(
    {
      status: Type.Literal("provided"),
      facts: Type.Array(TextSchema({ maxBytes: 8_192, multiline: true }), {
        minItems: 1,
        maxItems: 64,
      }),
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      status: Type.Literal("unavailable"),
      reason: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    },
    { additionalProperties: false }
  ),
]);

const KnownUncertaintySchema = Type.Object(
  {
    statement: TextSchema({ maxBytes: 4_096, multiline: true }),
    material: Type.Boolean(),
  },
  { additionalProperties: false }
);

const PriorDecisionSchema = Type.Object(
  {
    statement: TextSchema({ maxBytes: 4_096, multiline: true }),
    binding_effect: TextSchema({ maxBytes: 4_096, multiline: true }),
  },
  { additionalProperties: false }
);

const PlanRequestConstraintProperties = {
  schema_version: Type.Literal(1),
  desired_outcomes: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
    minItems: 1,
    maxItems: 24,
  }),
  current_state: CurrentStateSchema,
  handoff: HandoffSchema,
  run_constraints: Type.Array(TextSchema({ maxBytes: 4_096, multiline: true }), { maxItems: 64 }),
  hard_constraints: Type.Array(TextSchema({ maxBytes: 4_096, multiline: true }), {
    maxItems: 64,
  }),
  non_goals: Type.Array(TextSchema({ maxBytes: 4_096, multiline: true }), {
    maxItems: 32,
  }),
  known_uncertainties: Type.Array(KnownUncertaintySchema, { maxItems: 32 }),
  prior_decisions: Type.Array(PriorDecisionSchema, { maxItems: 32 }),
};

export const PlanRequestConstraintsSchema = Type.Object(PlanRequestConstraintProperties, {
  additionalProperties: false,
});
export type PlanRequestConstraints = Readonly<Static<typeof PlanRequestConstraintsSchema>>;

/** Invocation assurance is transport policy; the native request and Strategy stay unchanged. */
export const PlanInvocationSchema = Type.Object(
  {
    schema_version: Type.Literal(2),
    request: PlanRequestConstraintsSchema,
    specification_assurance: Type.Union([
      Type.Literal("reviewed_definition"),
      Type.Literal("semantic_only"),
    ]),
  },
  { additionalProperties: false }
);
export type PlanInvocation = Readonly<Static<typeof PlanInvocationSchema>>;
export function validatePlanInvocation(value: unknown): PlanInvocation {
  return validateSkillSchema(PlanInvocationSchema, value, "PlanInvocation");
}

export const PlanRequestSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    request_id: OpaqueIdSchema,
    goal: TextSchema({ minBytes: 1, maxBytes: 16_384, multiline: true }),
    desired_outcomes: PlanRequestConstraintsSchema.properties.desired_outcomes,
    current_state: CurrentStateSchema,
    handoff: HandoffSchema,
    run_constraints: PlanRequestConstraintsSchema.properties.run_constraints,
    hard_constraints: PlanRequestConstraintsSchema.properties.hard_constraints,
    non_goals: PlanRequestConstraintsSchema.properties.non_goals,
    known_uncertainties: PlanRequestConstraintsSchema.properties.known_uncertainties,
    prior_decisions: PlanRequestConstraintsSchema.properties.prior_decisions,
    input_artifact_ids: Type.Array(ArtifactIdSchema, {
      maxItems: MAX_PLAN_INPUTS,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false }
);
export type PlanRequest = Readonly<Static<typeof PlanRequestSchema>>;

const StrategyDispositionSchema = Type.Union([
  Type.Literal("ready"),
  Type.Literal("blocked"),
  Type.Literal("not_applicable"),
]);
const StrategyDependencyKindSchema = Type.Union([
  Type.Literal("causal"),
  Type.Literal("temporal"),
  Type.Literal("resource"),
  Type.Literal("informational"),
]);

const StrategyOutcomeCoreSchema = Type.Object(
  {
    statement: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
    desired_outcome_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      minItems: 1,
      maxItems: 24,
      uniqueItems: true,
    }),
    success_signal: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
  },
  { additionalProperties: false }
);

const StrategyDependencyCoreSchema = Type.Object(
  {
    from_outcome_index: Type.Integer({ minimum: 0 }),
    to_outcome_index: Type.Integer({ minimum: 0 }),
    kind: StrategyDependencyKindSchema,
  },
  { additionalProperties: false }
);

const StrategyCoverageCoreSchema = Type.Object(
  {
    current_state_fact_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: 64,
      uniqueItems: true,
    }),
    input_artifact_slots: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: MAX_PLAN_INPUTS,
      uniqueItems: true,
    }),
    run_constraint_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: 64,
      uniqueItems: true,
    }),
    hard_constraint_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: 64,
      uniqueItems: true,
    }),
    non_goal_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: 32,
      uniqueItems: true,
    }),
    uncertainty_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: 32,
      uniqueItems: true,
    }),
    prior_decision_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: 32,
      uniqueItems: true,
    }),
    blocked_desired_outcome_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: 24,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false }
);

const StrategyRiskCoreSchema = Type.Object(
  {
    statement: TextSchema({ minBytes: 1, maxBytes: 1_024, multiline: true }),
    affected_outcome_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      uniqueItems: true,
      maxItems: 24,
    }),
  },
  { additionalProperties: false }
);
/** Presentation-only phase title: excluded from the stable phase ID. */
const STRATEGY_PHASE_TITLE_MAX_BYTES = 96;
const StrategyPhaseTitleSchema = TextSchema({
  minBytes: 1,
  maxBytes: STRATEGY_PHASE_TITLE_MAX_BYTES,
});
const StrategyPhaseCoreSchema = Type.Object(
  {
    // Phase statements carry the strategy's substance in the handoff view, not only a title.
    title: Type.Optional(StrategyPhaseTitleSchema),
    statement: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
    outcome_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      minItems: 1,
      maxItems: 24,
      uniqueItems: true,
    }),
    depends_on_phase_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: 24,
      uniqueItems: true,
    }),
    exit_gate: TextSchema({ minBytes: 1, maxBytes: 1_024, multiline: true }),
    retires_risk_indexes: Type.Array(Type.Integer({ minimum: 0 }), {
      maxItems: 64,
      uniqueItems: true,
    }),
    addresses_source_item_ids: Type.Optional(
      Type.Array(OpaqueIdSchema, { maxItems: 608, uniqueItems: true })
    ),
  },
  { additionalProperties: false }
);
const StrategyContingencyCoreSchema = Type.Object(
  {
    trigger: TextSchema({ minBytes: 1, maxBytes: 1_024, multiline: true }),
    response: TextSchema({ minBytes: 1, maxBytes: 1_024, multiline: true }),
    risk_indexes: Type.Array(Type.Integer({ minimum: 0 }), { maxItems: 64, uniqueItems: true }),
  },
  { additionalProperties: false }
);

const StrategyCoreProperties = {
  disposition: StrategyDispositionSchema,
  applicability_reason: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
  outcomes: Type.Array(StrategyOutcomeCoreSchema, { maxItems: 24 }),
  dependencies: Type.Array(StrategyDependencyCoreSchema, {
    maxItems: 96,
    uniqueItems: true,
  }),
  phases: Type.Array(StrategyPhaseCoreSchema, { maxItems: 24 }),
  risks: Type.Array(StrategyRiskCoreSchema, { maxItems: 64 }),
  contingencies: Type.Array(StrategyContingencyCoreSchema, { maxItems: 64 }),
  request_coverage: StrategyCoverageCoreSchema,
  blockers: Type.Array(TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }), {
    maxItems: 16,
    uniqueItems: true,
  }),
  confidence: ConfidenceSchema,
};

export type StrategyDraftFailureClass =
  | "FRAMING_INVALID"
  | "JSON_INVALID"
  | "SCHEMA_INVALID"
  | "SEMANTIC_INVALID";

export class StrategyDraftValidationError extends Error {
  constructor(
    readonly failureClass: StrategyDraftFailureClass,
    readonly issues: readonly string[]
  ) {
    super(`${failureClass}: ${issues.join("; ")}`);
    this.name = "StrategyDraftValidationError";
  }
}

export const StrategyProductIntegritySchema = Type.Object(
  {
    schema_id: Type.Literal("penny.strategy-product-integrity.v1"),
    schema_version: Type.Literal(1),
    integrity_id: Sha256Schema,
    status: Type.Literal("PASS"),
    request_ref: ArtifactRefSchema,
    specification_assurance_ref: Type.Optional(ArtifactRefSchema),
    orientation_ref: ArtifactRefSchema,
    admission_ref: ArtifactRefSchema,
    evidence_refs: Type.Array(ArtifactRefSchema, { maxItems: 64 }),
    imported_input_refs: Type.Array(ArtifactRefSchema, { maxItems: MAX_PLAN_INPUTS }),
    draft_ref: ArtifactRefSchema,
    strategy_ref: ArtifactRefSchema,
    vera_report_ref: ArtifactRefSchema,
    carren_report_ref: ArtifactRefSchema,
    validity_receipt_ref: ArtifactRefSchema,
    quality_receipt_ref: ArtifactRefSchema,
    execution_receipt_ids: Type.Array(OpaqueIdSchema, {
      minItems: 4,
      maxItems: 68,
      uniqueItems: true,
    }),
    checks: Type.Array(
      Type.Union([
        Type.Literal("canonical_strategy"),
        Type.Literal("exact_lineage"),
        Type.Literal("signed_worker_evidence"),
        Type.Literal("latest_validity_receipt"),
        Type.Literal("latest_quality_receipt"),
        Type.Literal("no_execution"),
      ]),
      { minItems: 6, maxItems: 6, uniqueItems: true }
    ),
    execution_started: Type.Literal(false),
    execution_authorized: Type.Literal(false),
  },
  { additionalProperties: false }
);
export type StrategyProductIntegrity = Readonly<Static<typeof StrategyProductIntegritySchema>>;

export const StrategyProductEnvelopeSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.strategy-product-envelope.v1"),
    schema_version: Type.Literal(1),
    envelope_id: Sha256Schema,
    run_id: OpaqueIdSchema,
    status: Type.Literal("complete"),
    strategy_ref: ArtifactRefSchema,
    request_ref: ArtifactRefSchema,
    specification_assurance_ref: Type.Optional(ArtifactRefSchema),
    orientation_ref: ArtifactRefSchema,
    admission_ref: ArtifactRefSchema,
    evidence_refs: Type.Array(ArtifactRefSchema, { maxItems: 64 }),
    imported_input_refs: Type.Array(ArtifactRefSchema, { maxItems: MAX_PLAN_INPUTS }),
    draft_ref: ArtifactRefSchema,
    vera_report_ref: ArtifactRefSchema,
    carren_report_ref: ArtifactRefSchema,
    validity_receipt_ref: ArtifactRefSchema,
    quality_receipt_ref: ArtifactRefSchema,
    integrity_ref: ArtifactRefSchema,
  },
  { additionalProperties: false }
);
export type StrategyProductEnvelope = Readonly<Static<typeof StrategyProductEnvelopeSchema>>;

const StrategyRoutingSummarySchema = Type.Object(
  {
    confidence: ConfidenceSchema,
    complete: Type.Literal(true),
  },
  { additionalProperties: false }
);
export type StrategyRoutingSummary = Readonly<Static<typeof StrategyRoutingSummarySchema>>;

const StrategyOutcomeSchema = Type.Object(
  {
    outcome_id: OpaqueIdSchema,
    statement: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
    desired_outcome_ids: Type.Array(OpaqueIdSchema, {
      minItems: 1,
      maxItems: 24,
      uniqueItems: true,
    }),
    success_signal: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
  },
  { additionalProperties: false }
);

const StrategyDependencySchema = Type.Object(
  {
    from_outcome_id: OpaqueIdSchema,
    to_outcome_id: OpaqueIdSchema,
    kind: StrategyDependencyKindSchema,
  },
  { additionalProperties: false }
);

const StrategyCoverageSchema = Type.Object(
  {
    current_state_fact_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
    input_artifact_ids: Type.Array(ArtifactIdSchema, {
      maxItems: MAX_PLAN_INPUTS,
      uniqueItems: true,
    }),
    run_constraint_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
    hard_constraint_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
    non_goal_ids: Type.Array(OpaqueIdSchema, { maxItems: 32, uniqueItems: true }),
    uncertainty_ids: Type.Array(OpaqueIdSchema, { maxItems: 32, uniqueItems: true }),
    prior_decision_ids: Type.Array(OpaqueIdSchema, { maxItems: 32, uniqueItems: true }),
    blocked_desired_outcome_ids: Type.Array(OpaqueIdSchema, {
      maxItems: 24,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false }
);

const StrategyRiskSchema = Type.Object(
  {
    risk_id: OpaqueIdSchema,
    statement: StrategyRiskCoreSchema.properties.statement,
    affected_outcome_ids: Type.Array(OpaqueIdSchema, { maxItems: 24, uniqueItems: true }),
  },
  { additionalProperties: false }
);
const StrategyPhaseSchema = Type.Object(
  {
    phase_id: OpaqueIdSchema,
    title: StrategyPhaseCoreSchema.properties.title,
    statement: StrategyPhaseCoreSchema.properties.statement,
    outcome_ids: Type.Array(OpaqueIdSchema, { minItems: 1, maxItems: 24, uniqueItems: true }),
    depends_on_phase_ids: Type.Array(OpaqueIdSchema, { maxItems: 24, uniqueItems: true }),
    exit_gate: StrategyPhaseCoreSchema.properties.exit_gate,
    retires_risk_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
    addresses_source_item_ids: StrategyPhaseCoreSchema.properties.addresses_source_item_ids,
  },
  { additionalProperties: false }
);
const StrategyContingencySchema = Type.Object(
  {
    contingency_id: OpaqueIdSchema,
    trigger: StrategyContingencyCoreSchema.properties.trigger,
    response: StrategyContingencyCoreSchema.properties.response,
    risk_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
  },
  { additionalProperties: false }
);

const StrategySemanticProperties = {
  handoff: HandoffSchema,
  disposition: StrategyDispositionSchema,
  applicability_reason: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
  outcomes: Type.Array(StrategyOutcomeSchema, { maxItems: 24 }),
  dependencies: Type.Array(StrategyDependencySchema, { maxItems: 96, uniqueItems: true }),
  phases: Type.Array(StrategyPhaseSchema, { maxItems: 24 }),
  risks: Type.Array(StrategyRiskSchema, { maxItems: 64 }),
  contingencies: Type.Array(StrategyContingencySchema, { maxItems: 64 }),
  request_coverage: StrategyCoverageSchema,
  blockers: Type.Array(TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }), {
    maxItems: 16,
    uniqueItems: true,
  }),
  confidence: ConfidenceSchema,
};

export const StrategySemanticProjectionSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    ...StrategySemanticProperties,
    execution_started: Type.Literal(false),
  },
  { additionalProperties: false }
);
export type StrategySemanticProjection = Readonly<Static<typeof StrategySemanticProjectionSchema>>;

const StrategySourceLineagePreimageSchema = Type.Object(
  {
    request_artifact_id: ArtifactIdSchema,
    draft_artifact_id: ArtifactIdSchema,
    draft_sha256: Sha256Schema,
    input_artifact_ids: Type.Array(ArtifactIdSchema, {
      maxItems: MAX_PLAN_INPUTS,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false }
);
export type StrategySourceLineagePreimage = Readonly<
  Static<typeof StrategySourceLineagePreimageSchema>
>;

export const StrategySourceLineageSchema = Type.Object(
  {
    ...StrategySourceLineagePreimageSchema.properties,
    lineage_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);

const StrategySourceDispositionSchema = Type.Union([
  Type.Literal("addressed"),
  Type.Literal("blocked"),
  Type.Literal("deferred"),
  Type.Literal("not_applicable"),
]);

const DraftSourceItemCoverageSchema = Type.Object(
  {
    source_item_index: Type.Integer({ minimum: 0, maximum: 607 }),
    disposition: StrategySourceDispositionSchema,
    strategy_outcome_indexes: Type.Array(Type.Integer({ minimum: 0, maximum: 23 }), {
      maxItems: 24,
      uniqueItems: true,
    }),
    rationale: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
  },
  { additionalProperties: false }
);

const DraftUnsupportedStrategyElementSchema = Type.Object(
  {
    strategy_outcome_index: Type.Union([Type.Integer({ minimum: 0, maximum: 23 }), Type.Null()]),
    statement: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
    rationale: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
  },
  { additionalProperties: false }
);

export const StrategyCoreSchema = Type.Object(
  {
    schema_version: Type.Literal(2),
    ...StrategyCoreProperties,
    source_item_coverage: Type.Array(DraftSourceItemCoverageSchema, { maxItems: 608 }),
    unsupported_strategy_elements: Type.Array(DraftUnsupportedStrategyElementSchema, {
      maxItems: 64,
    }),
  },
  { additionalProperties: false }
);
export type StrategyCore = Readonly<Static<typeof StrategyCoreSchema>>;

export const StrategyDraftSchema = Type.Object(
  {
    strategy_report: TextSchema({
      minBytes: 1,
      maxBytes: MAX_STRATEGY_PROSE_BYTES,
      multiline: true,
    }),
    ...StrategyCoreSchema.properties,
  },
  { additionalProperties: false }
);
export type StrategyDraft = Readonly<Static<typeof StrategyDraftSchema>>;

export const StrategySourceItemCoverageSchema = Type.Object(
  {
    source_artifact_id: ArtifactIdSchema,
    source_item_id: OpaqueIdSchema,
    source_item_type: OpaqueIdSchema,
    disposition: StrategySourceDispositionSchema,
    strategy_outcome_ids: Type.Array(OpaqueIdSchema, {
      maxItems: 24,
      uniqueItems: true,
    }),
    rationale: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
  },
  { additionalProperties: false }
);
export type StrategySourceItemCoverage = Readonly<Static<typeof StrategySourceItemCoverageSchema>>;

export const UnsupportedStrategyElementSchema = Type.Object(
  {
    strategy_outcome_id: Type.Union([OpaqueIdSchema, Type.Null()]),
    statement: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
    rationale: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
  },
  { additionalProperties: false }
);
export type UnsupportedStrategyElement = Readonly<Static<typeof UnsupportedStrategyElementSchema>>;

export const StrategySchema = Type.Object(
  {
    schema_version: Type.Literal(2),
    strategy_id: OpaqueIdSchema,
    strategy_report: TextSchema({
      minBytes: 1,
      maxBytes: MAX_STRATEGY_PROSE_BYTES,
      multiline: true,
    }),
    ...StrategySemanticProperties,
    source_item_coverage: Type.Array(StrategySourceItemCoverageSchema, { maxItems: 608 }),
    unsupported_strategy_elements: Type.Array(UnsupportedStrategyElementSchema, {
      maxItems: 64,
    }),
    request: PlanRequestSchema,
    request_sha256: Sha256Schema,
    source_lineage: StrategySourceLineageSchema,
    execution_started: Type.Literal(false),
  },
  { additionalProperties: false }
);
export type Strategy = Readonly<Static<typeof StrategySchema>>;

export interface SpecificationStrategySourceItem {
  readonly source_item_id: string;
  readonly source_item_type: string;
  readonly required: boolean;
}

function sanitizedIssues(issues: readonly string[]): readonly string[] {
  return [
    ...new Set(
      issues.map((issue) =>
        issue.replaceAll("\r", " ").replaceAll("\n", " ").replaceAll("\0", " ").trim().slice(0, 512)
      )
    ),
  ]
    .filter((issue) => issue.length > 0)
    .slice(0, 1_024);
}

function collectIssue(issues: string[], action: () => void): void {
  try {
    action();
  } catch (error) {
    // Keep the field label so a seal diagnostic names what to fix.
    if (error instanceof SkillSchemaValidationError) issues.push(error.message);
    else if (error instanceof Error) issues.push(error.message);
    else issues.push("validation failed");
  }
}

function validateBoundedText(value: string, label: string, maxBytes: number, minBytes = 0): void {
  assertText(value, label, {
    minBytes,
    maxBytes,
    multiline: true,
    ...(minBytes > 0 ? { trimmedNonEmpty: true } : {}),
  });
}

function validatePhaseTitle(title: string | undefined, label: string): void {
  if (title === undefined) return;
  assertText(title, `${label}.title`, {
    minBytes: 1,
    maxBytes: STRATEGY_PHASE_TITLE_MAX_BYTES,
    multiline: false,
    trimmedNonEmpty: true,
  });
}

function assertCanonicalUnique<T>(values: readonly T[], label: string): void {
  assertUnique(
    values.map((value) => canonicalJson(value)),
    label
  );
}

function sortedStrings(values: readonly string[]): string[] {
  return [...values].sort((left, right) => left.localeCompare(right));
}

function range(length: number): number[] {
  return Array.from({ length }, (_, index) => index);
}

function sameNumbers(left: readonly number[], right: readonly number[]): boolean {
  return (
    canonicalJson([...left].sort((a, b) => a - b)) ===
    canonicalJson([...right].sort((a, b) => a - b))
  );
}

export function stablePlanId(namespace: string, value: unknown): string {
  if (!/^[a-z][a-z0-9-]*$/u.test(namespace)) {
    throw new Error("stable Plan ID namespace is malformed");
  }
  return `${namespace}-${sha256(canonicalJson(value))}`;
}

function planRequestSeed(input: {
  readonly goal: string;
  readonly constraints: PlanRequestConstraints;
  readonly inputArtifactIds: readonly string[];
}): Omit<PlanRequest, "request_id"> {
  return {
    schema_version: 1,
    goal: input.goal,
    desired_outcomes: input.constraints.desired_outcomes,
    current_state: input.constraints.current_state,
    handoff: input.constraints.handoff,
    run_constraints: input.constraints.run_constraints,
    hard_constraints: input.constraints.hard_constraints,
    non_goals: input.constraints.non_goals,
    known_uncertainties: input.constraints.known_uncertainties,
    prior_decisions: input.constraints.prior_decisions,
    input_artifact_ids: sortedStrings(input.inputArtifactIds),
  };
}

function validatePlanRequestContent(request: PlanRequest): void {
  validateHandoff(request.handoff);
  const issues: string[] = [];
  collectIssue(issues, () => validateBoundedText(request.goal, "PlanRequest.goal", 16_384, 1));
  for (const value of request.desired_outcomes) {
    collectIssue(issues, () => validateBoundedText(value, "PlanRequest desired outcome", 4_096, 1));
  }
  if (request.current_state.status === "provided") {
    const facts = request.current_state.facts;
    for (const value of facts) {
      collectIssue(issues, () =>
        validateBoundedText(value, "PlanRequest current-state fact", 8_192)
      );
    }
    collectIssue(issues, () => assertCanonicalUnique(facts, "PlanRequest current-state facts"));
  } else {
    const reason = request.current_state.reason;
    collectIssue(issues, () =>
      validateBoundedText(reason, "PlanRequest unavailable reason", 4_096, 1)
    );
  }
  for (const value of [
    ...request.hard_constraints,
    ...request.run_constraints,
    ...request.non_goals,
  ]) {
    collectIssue(issues, () => validateBoundedText(value, "PlanRequest constraint context", 4_096));
  }
  for (const value of request.known_uncertainties) {
    collectIssue(issues, () =>
      validateBoundedText(value.statement, "PlanRequest uncertainty", 4_096)
    );
  }
  for (const value of request.prior_decisions) {
    collectIssue(issues, () =>
      validateBoundedText(value.statement, "PlanRequest prior decision", 4_096)
    );
    collectIssue(issues, () =>
      validateBoundedText(value.binding_effect, "PlanRequest prior binding effect", 4_096)
    );
  }
  collectIssue(issues, () =>
    assertCanonicalUnique(request.desired_outcomes, "PlanRequest desired outcomes")
  );
  collectIssue(issues, () =>
    assertCanonicalUnique(request.hard_constraints, "PlanRequest hard constraints")
  );
  collectIssue(issues, () =>
    assertCanonicalUnique(request.run_constraints, "PlanRequest run constraints")
  );
  collectIssue(issues, () => assertCanonicalUnique(request.non_goals, "PlanRequest non-goals"));
  collectIssue(issues, () =>
    assertCanonicalUnique(request.known_uncertainties, "PlanRequest known uncertainties")
  );
  collectIssue(issues, () =>
    assertCanonicalUnique(request.prior_decisions, "PlanRequest prior decisions")
  );
  collectIssue(issues, () => assertUnique(request.input_artifact_ids, "PlanRequest input IDs"));
  if (
    canonicalJson(request.input_artifact_ids) !==
    canonicalJson(sortedStrings(request.input_artifact_ids))
  ) {
    issues.push("PlanRequest input artifact IDs must be lexicographically sorted");
  }
  const { request_id: ignoredRequestId, ...seed } = request;
  void ignoredRequestId;
  if (request.request_id !== stablePlanId("plan-request", seed)) {
    issues.push("PlanRequest request_id does not match its canonical request seed");
  }
  const safe = sanitizedIssues(issues);
  if (safe.length > 0) throw new SkillSchemaValidationError("PlanRequest", safe);
}

export function validatePlanRequest(value: unknown): PlanRequest {
  const request = validateSkillSchema(PlanRequestSchema, value, "PlanRequest");
  validatePlanRequestContent(request);
  return request;
}

export function canonicalizePlanRequest(input: {
  readonly goal: string;
  readonly constraints: unknown;
  readonly exactInputArtifactIds: readonly string[];
}): PlanRequest {
  validateBoundedText(input.goal, "PlanRequest admitted goal", 16_384, 1);
  const constraints = validateSkillSchema(
    PlanRequestConstraintsSchema,
    input.constraints,
    "PlanRequestConstraints"
  );
  if (input.exactInputArtifactIds.length > MAX_PLAN_INPUTS) {
    throw new SkillSchemaValidationError("PlanRequest", [
      `at most ${MAX_PLAN_INPUTS} exact inputs are permitted`,
    ]);
  }
  const seed = planRequestSeed({
    goal: input.goal,
    constraints,
    inputArtifactIds: input.exactInputArtifactIds,
  });
  return validatePlanRequest({
    ...seed,
    request_id: stablePlanId("plan-request", seed),
  });
}

export function planRequestConstraints(value: unknown): PlanRequestConstraints {
  const request = validatePlanRequest(value);
  return {
    schema_version: 1,
    desired_outcomes: request.desired_outcomes,
    current_state: request.current_state,
    handoff: request.handoff,
    run_constraints: request.run_constraints,
    hard_constraints: request.hard_constraints,
    non_goals: request.non_goals,
    known_uncertainties: request.known_uncertainties,
    prior_decisions: request.prior_decisions,
  };
}

export function planRequestSha256(value: unknown): string {
  return sha256(canonicalJson(validatePlanRequest(value)));
}

export interface PlanRequestItemIds {
  readonly desired_outcome_ids: readonly string[];
  readonly current_state_fact_ids: readonly string[];
  readonly run_constraint_ids: readonly string[];
  readonly hard_constraint_ids: readonly string[];
  readonly non_goal_ids: readonly string[];
  readonly uncertainty_ids: readonly string[];
  readonly prior_decision_ids: readonly string[];
}

export function planRequestItemIds(value: unknown): PlanRequestItemIds {
  const request = validatePlanRequest(value);
  return {
    desired_outcome_ids: request.desired_outcomes.map((item) =>
      stablePlanId("desired-outcome", item)
    ),
    current_state_fact_ids:
      request.current_state.status === "provided"
        ? request.current_state.facts.map((item) => stablePlanId("current-state-fact", item))
        : [],
    run_constraint_ids: request.run_constraints.map((item) => stablePlanId("run-constraint", item)),
    hard_constraint_ids: request.hard_constraints.map((item) =>
      stablePlanId("hard-constraint", item)
    ),
    non_goal_ids: request.non_goals.map((item) => stablePlanId("non-goal", item)),
    uncertainty_ids: request.known_uncertainties.map((item) => stablePlanId("uncertainty", item)),
    prior_decision_ids: request.prior_decisions.map((item) => stablePlanId("prior-decision", item)),
  };
}

type StrategyOutcomeGraph = Pick<StrategyCore, keyof typeof StrategyCoreProperties>;

function validateGraphShape(core: StrategyOutcomeGraph): void {
  const issues: string[] = [];
  collectIssue(issues, () =>
    validateBoundedText(core.applicability_reason, "StrategyCore applicability reason", 4_096, 1)
  );
  for (const outcome of core.outcomes) {
    collectIssue(issues, () =>
      validateBoundedText(outcome.statement, "StrategyCore outcome statement", 512, 1)
    );
    collectIssue(issues, () =>
      validateBoundedText(outcome.success_signal, "StrategyCore success signal", 512, 1)
    );
    collectIssue(issues, () =>
      assertUnique(
        outcome.desired_outcome_indexes.map(String),
        "StrategyCore desired-outcome indexes"
      )
    );
  }
  core.phases.forEach((phase, index) => {
    // Must match StrategyPhaseCoreSchema: phase statements carry the handoff's substance.
    collectIssue(issues, () =>
      validateBoundedText(phase.statement, `StrategyCore phases[${index}].statement`, 2_048, 1)
    );
    collectIssue(issues, () =>
      validateBoundedText(phase.exit_gate, `StrategyCore phases[${index}].exit_gate`, 1_024, 1)
    );
    collectIssue(issues, () => validatePhaseTitle(phase.title, `StrategyCore phases[${index}]`));
  });
  for (const risk of core.risks)
    collectIssue(issues, () => validateBoundedText(risk.statement, "StrategyCore risk", 1_024, 1));
  for (const contingency of core.contingencies) {
    collectIssue(issues, () =>
      validateBoundedText(contingency.trigger, "StrategyCore contingency trigger", 1_024, 1)
    );
    collectIssue(issues, () =>
      validateBoundedText(contingency.response, "StrategyCore contingency response", 1_024, 1)
    );
  }
  for (const blocker of core.blockers) {
    collectIssue(issues, () => validateBoundedText(blocker, "StrategyCore blocker", 512, 1));
  }
  collectIssue(issues, () => assertCanonicalUnique(core.dependencies, "StrategyCore dependencies"));
  collectIssue(issues, () => assertCanonicalUnique(core.blockers, "StrategyCore blockers"));
  const safe = sanitizedIssues(issues);
  if (safe.length > 0) throw new SkillSchemaValidationError("StrategyCore", safe);
}

function indexesInRange(
  issues: string[],
  values: readonly number[],
  length: number,
  label: string
): void {
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0 || value >= length)) {
    issues.push(`${label} contains an out-of-range index`);
  }
  if (new Set(values).size !== values.length) issues.push(`${label} contains a duplicate index`);
}

function graphHasCycle(outcomeCount: number, dependencies: StrategyCore["dependencies"]): boolean {
  const outgoing = Array.from({ length: outcomeCount }, () => new Set<number>());
  for (const dependency of dependencies) {
    if (
      dependency.from_outcome_index >= 0 &&
      dependency.from_outcome_index < outcomeCount &&
      dependency.to_outcome_index >= 0 &&
      dependency.to_outcome_index < outcomeCount
    ) {
      outgoing[dependency.from_outcome_index]?.add(dependency.to_outcome_index);
    }
  }
  const state = new Array<number>(outcomeCount).fill(0);
  const visit = (index: number): boolean => {
    if (state[index] === 1) return true;
    if (state[index] === 2) return false;
    state[index] = 1;
    for (const next of outgoing[index] ?? []) {
      if (visit(next)) return true;
    }
    state[index] = 2;
    return false;
  };
  return range(outcomeCount).some((index) => visit(index));
}

function expectedCoverageLengths(request: PlanRequest) {
  return {
    current: request.current_state.status === "provided" ? request.current_state.facts.length : 0,
    inputs: request.input_artifact_ids.length,
    conduct: request.run_constraints.length,
    hard: request.hard_constraints.length,
    nonGoals: request.non_goals.length,
    uncertainties: request.known_uncertainties.length,
    prior: request.prior_decisions.length,
    desired: request.desired_outcomes.length,
  };
}

function strategySemanticIssues(
  core: StrategyOutcomeGraph,
  request: PlanRequest
): readonly string[] {
  const issues: string[] = [];
  const lengths = expectedCoverageLengths(request);
  for (const outcome of core.outcomes) {
    indexesInRange(
      issues,
      outcome.desired_outcome_indexes,
      lengths.desired,
      "outcomes[].desired_outcome_indexes"
    );
  }
  for (const dependency of core.dependencies) {
    indexesInRange(
      issues,
      [dependency.from_outcome_index, dependency.to_outcome_index],
      core.outcomes.length,
      "dependency endpoints"
    );
    if (dependency.from_outcome_index === dependency.to_outcome_index) {
      issues.push("dependency self-edges are forbidden");
    }
  }
  if (graphHasCycle(core.outcomes.length, core.dependencies)) {
    issues.push("strategy dependency graph must be acyclic");
  }
  const coverage = core.request_coverage;
  const coverageFields = [
    [coverage.current_state_fact_indexes, lengths.current, "current-state coverage"],
    [coverage.input_artifact_slots, lengths.inputs, "input-artifact coverage"],
    [coverage.run_constraint_indexes, lengths.conduct, "run-constraint coverage"],
    [coverage.hard_constraint_indexes, lengths.hard, "hard-constraint coverage"],
    [coverage.non_goal_indexes, lengths.nonGoals, "non-goal coverage"],
    [coverage.uncertainty_indexes, lengths.uncertainties, "uncertainty coverage"],
    [coverage.prior_decision_indexes, lengths.prior, "prior-decision coverage"],
    [coverage.blocked_desired_outcome_indexes, lengths.desired, "blocked desired-outcome coverage"],
  ] as const;
  for (const [values, length, label] of coverageFields) {
    indexesInRange(issues, values, length, label);
  }
  const linked = core.outcomes.flatMap((outcome) => outcome.desired_outcome_indexes);
  const exactCoverage =
    sameNumbers(coverage.current_state_fact_indexes, range(lengths.current)) &&
    sameNumbers(coverage.input_artifact_slots, range(lengths.inputs)) &&
    sameNumbers(coverage.run_constraint_indexes, range(lengths.conduct)) &&
    sameNumbers(coverage.hard_constraint_indexes, range(lengths.hard)) &&
    sameNumbers(coverage.non_goal_indexes, range(lengths.nonGoals)) &&
    sameNumbers(coverage.uncertainty_indexes, range(lengths.uncertainties)) &&
    sameNumbers(coverage.prior_decision_indexes, range(lengths.prior));

  if (core.disposition === "ready") {
    if (core.outcomes.length === 0) issues.push("ready strategy requires at least one outcome");
    if (!sameNumbers([...new Set(linked)], range(lengths.desired))) {
      issues.push("ready strategy outcomes must cover each desired outcome at least once");
    }
    if (core.blockers.length !== 0) issues.push("ready strategy cannot contain blockers");
    if (coverage.blocked_desired_outcome_indexes.length !== 0) {
      issues.push("ready strategy cannot block desired outcomes");
    }
    if (!exactCoverage) issues.push("ready strategy request coverage must be exact");
  } else if (core.disposition === "blocked") {
    if (core.blockers.length === 0) issues.push("blocked strategy requires at least one blocker");
    if (coverage.blocked_desired_outcome_indexes.length === 0) {
      issues.push("blocked strategy requires at least one blocked desired outcome");
    }
    if (
      !sameNumbers(
        [...new Set([...linked, ...coverage.blocked_desired_outcome_indexes])],
        range(lengths.desired)
      ) ||
      linked.some((index) => coverage.blocked_desired_outcome_indexes.includes(index))
    ) {
      issues.push(
        "blocked strategy must cover every desired outcome with disjoint linked and blocked sets"
      );
    }
    if (!exactCoverage) issues.push("blocked strategy request coverage must be exact");
  } else if (
    core.outcomes.length !== 0 ||
    core.dependencies.length !== 0 ||
    core.phases.length !== 0 ||
    core.risks.length !== 0 ||
    core.contingencies.length !== 0 ||
    core.blockers.length !== 0 ||
    coverage.current_state_fact_indexes.length !== 0 ||
    coverage.input_artifact_slots.length !== 0 ||
    coverage.run_constraint_indexes.length !== 0 ||
    coverage.hard_constraint_indexes.length !== 0 ||
    coverage.non_goal_indexes.length !== 0 ||
    coverage.uncertainty_indexes.length !== 0 ||
    coverage.prior_decision_indexes.length !== 0 ||
    coverage.blocked_desired_outcome_indexes.length !== 0
  ) {
    issues.push(
      "not_applicable strategy must contain no outcomes, dependencies, phases, risks, contingencies, blockers, or coverage claims"
    );
  }
  for (const phase of core.phases) {
    indexesInRange(issues, phase.outcome_indexes, core.outcomes.length, "phase outcomes");
    indexesInRange(
      issues,
      phase.depends_on_phase_indexes,
      core.phases.length,
      "phase dependencies"
    );
    indexesInRange(issues, phase.retires_risk_indexes, core.risks.length, "phase risks");
  }
  const phaseEdges = core.phases.flatMap((phase, index) =>
    phase.depends_on_phase_indexes.map((dependency) => ({
      from_outcome_index: dependency,
      to_outcome_index: index,
      kind: "temporal" as const,
    }))
  );
  if (graphHasCycle(core.phases.length, phaseEdges))
    issues.push("strategy phase dependencies must be acyclic");
  for (const risk of core.risks)
    indexesInRange(issues, risk.affected_outcome_indexes, core.outcomes.length, "risk outcomes");
  for (const contingency of core.contingencies)
    indexesInRange(issues, contingency.risk_indexes, core.risks.length, "contingency risks");
  if (core.disposition === "ready") {
    if (core.phases.length === 0) issues.push("ready strategy requires at least one phase");
    const phased = new Set(core.phases.flatMap((phase) => phase.outcome_indexes));
    if (range(core.outcomes.length).some((index) => !phased.has(index)))
      issues.push("ready strategy requires every outcome in at least one phase");
  }
  const projectedOutcomeSeeds = core.outcomes.map((outcome) => ({
    statement: outcome.statement,
    desired_outcome_indexes: [...outcome.desired_outcome_indexes].sort((a, b) => a - b),
    success_signal: outcome.success_signal,
  }));
  if (
    new Set(projectedOutcomeSeeds.map((seed) => canonicalJson(seed))).size !== core.outcomes.length
  ) {
    issues.push("strategy outcomes must be semantically unique");
  }
  // Projection requires valid ranges and an acyclic graph. Compare the exact host-derived
  // identities only after those preconditions hold; never merge duplicate graph nodes.
  if (issues.length === 0) {
    const desiredIds = planRequestItemIds(request).desired_outcome_ids;
    const outcomeIds = core.outcomes.map((outcome) =>
      stablePlanId("strategy-outcome", {
        statement: outcome.statement,
        desired_outcome_ids: sortedStrings(
          mappedValues(outcome.desired_outcome_indexes, desiredIds, "desired outcome")
        ),
        success_signal: outcome.success_signal,
      })
    );
    const structure = projectStrategyStructure(core, outcomeIds);
    for (const [collection, ids] of [
      ["risks", structure.risks.map((risk) => risk.risk_id)],
      ["phases", structure.phases.map((phase) => phase.phase_id)],
      ["contingencies", structure.contingencies.map((entry) => entry.contingency_id)],
    ] as const) {
      const firstIndex = new Map<string, number>();
      ids.forEach((id, index) => {
        const previous = firstIndex.get(id);
        if (previous === undefined) firstIndex.set(id, index);
        else
          issues.push(
            `strategy ${collection}[${index}] duplicates projected ID of ${collection}[${previous}]`
          );
      });
    }
  }
  return sanitizedIssues(issues);
}

function draftFailure(
  failureClass: StrategyDraftFailureClass,
  issues: string | readonly string[]
): StrategyDraftValidationError {
  return new StrategyDraftValidationError(
    failureClass,
    sanitizedIssues(typeof issues === "string" ? [issues] : issues)
  );
}

function countLineStartMarker(value: string, marker: string): number {
  return value.split("\n").filter((line) => line.startsWith(marker)).length;
}

export function parsePersistedStrategyRoutingSummary(
  value: string
): StrategyRoutingSummary | undefined {
  if (
    Buffer.byteLength(value, "utf8") > MAX_STRATEGY_SUMMARY_LINE_BYTES ||
    !value.startsWith("SUMMARY:")
  ) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value.slice("SUMMARY:".length));
  } catch {
    return undefined;
  }
  try {
    return validateSkillSchema(
      StrategyRoutingSummarySchema,
      parsed,
      "StrategyDraft routing summary"
    );
  } catch {
    return undefined;
  }
}

function mappedValues<T>(indexes: readonly number[], values: readonly T[], label: string): T[] {
  return indexes.map((index) => {
    const value = values[index];
    if (value === undefined) throw new Error(`${label} index ${index} is out of range`);
    return value;
  });
}

/** Resolve the validated phase DAG by content, not draft position. */
function projectStrategyStructure(draft: StrategyOutcomeGraph, outcomeIds: readonly string[]) {
  const risks = draft.risks.map((risk) => {
    const seed = {
      statement: risk.statement,
      affected_outcome_ids: sortedStrings(
        mappedValues(risk.affected_outcome_indexes, outcomeIds, "risk outcome")
      ),
    };
    return { risk_id: stablePlanId("strategy-risk", seed), ...seed };
  });
  const riskIds = risks.map((risk) => risk.risk_id);
  const phases = new Map<number, Static<typeof StrategyPhaseSchema>>();
  const phaseAt = (index: number): Static<typeof StrategyPhaseSchema> => {
    const cached = phases.get(index);
    if (cached !== undefined) return cached;
    const phase = draft.phases[index];
    if (phase === undefined) throw new Error("phase index out of range");
    const seed = {
      statement: phase.statement,
      outcome_ids: sortedStrings(mappedValues(phase.outcome_indexes, outcomeIds, "phase outcome")),
      depends_on_phase_ids: sortedStrings(
        phase.depends_on_phase_indexes.map((dependency) => phaseAt(dependency).phase_id)
      ),
      exit_gate: phase.exit_gate,
      retires_risk_ids: sortedStrings(
        mappedValues(phase.retires_risk_indexes, riskIds, "phase risk")
      ),
      ...(phase.addresses_source_item_ids === undefined
        ? {}
        : { addresses_source_item_ids: sortedStrings(phase.addresses_source_item_ids) }),
    };
    // The title is presentation only, so it never changes the stable phase ID.
    const projected = {
      phase_id: stablePlanId("strategy-phase", seed),
      ...(phase.title === undefined ? {} : { title: phase.title }),
      ...seed,
    };
    phases.set(index, projected);
    return projected;
  };
  const contingencies = draft.contingencies.map((contingency) => {
    const seed = {
      trigger: contingency.trigger,
      response: contingency.response,
      risk_ids: sortedStrings(mappedValues(contingency.risk_indexes, riskIds, "contingency risk")),
    };
    return { contingency_id: stablePlanId("strategy-contingency", seed), ...seed };
  });
  const projectedPhases = draft.phases.map((_, index) => phaseAt(index));
  return { phases: projectedPhases, risks, contingencies };
}

function canonicalStrategyStructure(structure: ReturnType<typeof projectStrategyStructure>) {
  return {
    phases: structure.phases.sort((a, b) => a.phase_id.localeCompare(b.phase_id)),
    risks: structure.risks.sort((a, b) => a.risk_id.localeCompare(b.risk_id)),
    contingencies: structure.contingencies.sort((a, b) =>
      a.contingency_id.localeCompare(b.contingency_id)
    ),
  };
}

function projectStrategyOutcomes(
  draft: StrategyDraft,
  request: PlanRequest
): StrategySemanticProjection {
  const itemIds = planRequestItemIds(request);
  const outcomeEntries = draft.outcomes.map((outcome) => {
    const seed = {
      statement: outcome.statement,
      desired_outcome_ids: sortedStrings(
        mappedValues(
          outcome.desired_outcome_indexes,
          itemIds.desired_outcome_ids,
          "desired outcome"
        )
      ),
      success_signal: outcome.success_signal,
    };
    return { outcome_id: stablePlanId("strategy-outcome", seed), ...seed };
  });
  const outcomeIds = outcomeEntries.map((outcome) => outcome.outcome_id);
  const outcomes = [...outcomeEntries].sort((left, right) =>
    left.outcome_id.localeCompare(right.outcome_id)
  );
  const dependencies = draft.dependencies
    .map((dependency) => ({
      from_outcome_id: mappedValues(
        [dependency.from_outcome_index],
        outcomeIds,
        "dependency from outcome"
      )[0],
      to_outcome_id: mappedValues(
        [dependency.to_outcome_index],
        outcomeIds,
        "dependency to outcome"
      )[0],
      kind: dependency.kind,
    }))
    .sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right)));
  if (
    dependencies.some(
      (dependency) =>
        dependency.from_outcome_id === undefined || dependency.to_outcome_id === undefined
    )
  ) {
    throw new Error("strategy dependency projection failed");
  }
  return validateSkillSchema(
    StrategySemanticProjectionSchema,
    {
      schema_version: 1,
      handoff: request.handoff,
      disposition: draft.disposition,
      applicability_reason: draft.applicability_reason,
      outcomes,
      dependencies,
      ...canonicalStrategyStructure(projectStrategyStructure(draft, outcomeIds)),
      request_coverage: {
        current_state_fact_ids: sortedStrings(
          mappedValues(
            draft.request_coverage.current_state_fact_indexes,
            itemIds.current_state_fact_ids,
            "current-state fact"
          )
        ),
        input_artifact_ids: sortedStrings(
          mappedValues(
            draft.request_coverage.input_artifact_slots,
            request.input_artifact_ids,
            "input artifact"
          )
        ),
        run_constraint_ids: sortedStrings(
          mappedValues(
            draft.request_coverage.run_constraint_indexes,
            itemIds.run_constraint_ids,
            "run constraint"
          )
        ),
        hard_constraint_ids: sortedStrings(
          mappedValues(
            draft.request_coverage.hard_constraint_indexes,
            itemIds.hard_constraint_ids,
            "hard constraint"
          )
        ),
        non_goal_ids: sortedStrings(
          mappedValues(draft.request_coverage.non_goal_indexes, itemIds.non_goal_ids, "non-goal")
        ),
        uncertainty_ids: sortedStrings(
          mappedValues(
            draft.request_coverage.uncertainty_indexes,
            itemIds.uncertainty_ids,
            "uncertainty"
          )
        ),
        prior_decision_ids: sortedStrings(
          mappedValues(
            draft.request_coverage.prior_decision_indexes,
            itemIds.prior_decision_ids,
            "prior decision"
          )
        ),
        blocked_desired_outcome_ids: sortedStrings(
          mappedValues(
            draft.request_coverage.blocked_desired_outcome_indexes,
            itemIds.desired_outcome_ids,
            "blocked desired outcome"
          )
        ),
      },
      blockers: sortedStrings(draft.blockers),
      confidence: draft.confidence,
      execution_started: false,
    },
    "Strategy semantic projection"
  );
}

export function strategySourceLineageSha256(value: unknown): string {
  return sha256(
    canonicalJson(
      validateSkillSchema(
        StrategySourceLineagePreimageSchema,
        value,
        "Strategy source lineage preimage"
      )
    )
  );
}

function semanticProjectionFromStrategy(strategy: Strategy): StrategySemanticProjection {
  return validateSkillSchema(
    StrategySemanticProjectionSchema,
    {
      schema_version: 1,
      handoff: strategy.handoff,
      disposition: strategy.disposition,
      applicability_reason: strategy.applicability_reason,
      outcomes: strategy.outcomes,
      dependencies: strategy.dependencies,
      phases: strategy.phases,
      risks: strategy.risks,
      contingencies: strategy.contingencies,
      request_coverage: strategy.request_coverage,
      blockers: strategy.blockers,
      confidence: strategy.confidence,
      execution_started: strategy.execution_started,
    },
    "Strategy semantic projection"
  );
}

function coreFromStrategy(strategy: Strategy, request: PlanRequest): StrategyOutcomeGraph {
  const itemIds = planRequestItemIds(request);
  const outcomeIndex = new Map(
    strategy.outcomes.map((outcome, index) => [outcome.outcome_id, index])
  );
  const indexValues = (
    ids: readonly string[],
    values: readonly string[],
    label: string
  ): number[] =>
    ids.map((id) => {
      const index = values.indexOf(id);
      if (index < 0) throw new Error(`${label} contains an unknown stable ID`);
      return index;
    });
  return {
    disposition: strategy.disposition,
    applicability_reason: strategy.applicability_reason,
    outcomes: strategy.outcomes.map((outcome) => {
      const expectedId = stablePlanId("strategy-outcome", {
        statement: outcome.statement,
        desired_outcome_ids: outcome.desired_outcome_ids,
        success_signal: outcome.success_signal,
      });
      if (outcome.outcome_id !== expectedId) throw new Error("Strategy outcome stable ID drifted");
      return {
        statement: outcome.statement,
        desired_outcome_indexes: indexValues(
          outcome.desired_outcome_ids,
          itemIds.desired_outcome_ids,
          "Strategy desired outcomes"
        ),
        success_signal: outcome.success_signal,
      };
    }),
    dependencies: strategy.dependencies.map((dependency) => {
      const from = outcomeIndex.get(dependency.from_outcome_id);
      const to = outcomeIndex.get(dependency.to_outcome_id);
      if (from === undefined || to === undefined)
        throw new Error("Strategy dependency endpoint is unknown");
      return { from_outcome_index: from, to_outcome_index: to, kind: dependency.kind };
    }),
    phases: strategy.phases.map((phase) => ({
      ...(phase.title === undefined ? {} : { title: phase.title }),
      statement: phase.statement,
      outcome_indexes: indexValues(
        phase.outcome_ids,
        strategy.outcomes.map((entry) => entry.outcome_id),
        "phase outcomes"
      ),
      depends_on_phase_indexes: indexValues(
        phase.depends_on_phase_ids,
        strategy.phases.map((entry) => entry.phase_id),
        "phase dependencies"
      ),
      exit_gate: phase.exit_gate,
      retires_risk_indexes: indexValues(
        phase.retires_risk_ids,
        strategy.risks.map((entry) => entry.risk_id),
        "phase risks"
      ),
      ...(phase.addresses_source_item_ids === undefined
        ? {}
        : { addresses_source_item_ids: phase.addresses_source_item_ids }),
    })),
    risks: strategy.risks.map((risk) => ({
      statement: risk.statement,
      affected_outcome_indexes: indexValues(
        risk.affected_outcome_ids,
        strategy.outcomes.map((entry) => entry.outcome_id),
        "risk outcomes"
      ),
    })),
    contingencies: strategy.contingencies.map((entry) => ({
      trigger: entry.trigger,
      response: entry.response,
      risk_indexes: indexValues(
        entry.risk_ids,
        strategy.risks.map((risk) => risk.risk_id),
        "contingency risks"
      ),
    })),
    request_coverage: {
      current_state_fact_indexes: indexValues(
        strategy.request_coverage.current_state_fact_ids,
        itemIds.current_state_fact_ids,
        "Strategy current-state coverage"
      ),
      input_artifact_slots: indexValues(
        strategy.request_coverage.input_artifact_ids,
        request.input_artifact_ids,
        "Strategy input coverage"
      ),
      run_constraint_indexes: indexValues(
        strategy.request_coverage.run_constraint_ids,
        itemIds.run_constraint_ids,
        "Strategy run-constraint coverage"
      ),
      hard_constraint_indexes: indexValues(
        strategy.request_coverage.hard_constraint_ids,
        itemIds.hard_constraint_ids,
        "Strategy hard-constraint coverage"
      ),
      non_goal_indexes: indexValues(
        strategy.request_coverage.non_goal_ids,
        itemIds.non_goal_ids,
        "Strategy non-goal coverage"
      ),
      uncertainty_indexes: indexValues(
        strategy.request_coverage.uncertainty_ids,
        itemIds.uncertainty_ids,
        "Strategy uncertainty coverage"
      ),
      prior_decision_indexes: indexValues(
        strategy.request_coverage.prior_decision_ids,
        itemIds.prior_decision_ids,
        "Strategy prior-decision coverage"
      ),
      blocked_desired_outcome_indexes: indexValues(
        strategy.request_coverage.blocked_desired_outcome_ids,
        itemIds.desired_outcome_ids,
        "Strategy blocked desired outcomes"
      ),
    },
    blockers: strategy.blockers,
    confidence: strategy.confidence,
  };
}

function assertSorted(values: readonly string[], label: string): void {
  if (canonicalJson(values) !== canonicalJson(sortedStrings(values))) {
    throw new Error(`${label} is not in canonical order`);
  }
}

function validateStrategyLineageAndGraph(strategy: Strategy): void {
  const request = validatePlanRequest(strategy.request);
  validateBoundedText(
    strategy.strategy_report,
    "Strategy strategy report",
    MAX_STRATEGY_PROSE_BYTES,
    1
  );
  if (strategy.request_sha256 !== planRequestSha256(request)) {
    throw new Error("Strategy request digest drifted");
  }
  const lineagePreimage: StrategySourceLineagePreimage = {
    request_artifact_id: strategy.source_lineage.request_artifact_id,
    draft_artifact_id: strategy.source_lineage.draft_artifact_id,
    draft_sha256: strategy.source_lineage.draft_sha256,
    input_artifact_ids: strategy.source_lineage.input_artifact_ids,
  };
  assertUnique(
    [
      lineagePreimage.request_artifact_id,
      lineagePreimage.draft_artifact_id,
      ...lineagePreimage.input_artifact_ids,
    ],
    "Strategy lineage artifact IDs"
  );
  assertSorted(lineagePreimage.input_artifact_ids, "Strategy lineage input artifact IDs");
  if (
    canonicalJson(lineagePreimage.input_artifact_ids) !== canonicalJson(request.input_artifact_ids)
  ) {
    throw new Error("Strategy lineage inputs drifted from the request");
  }
  if (strategy.source_lineage.lineage_sha256 !== strategySourceLineageSha256(lineagePreimage)) {
    throw new Error("Strategy lineage digest drifted");
  }
  assertSorted(
    strategy.outcomes.map((outcome) => outcome.outcome_id),
    "Strategy outcomes"
  );
  assertSorted(strategy.blockers, "Strategy blockers");
  for (const outcome of strategy.outcomes) {
    assertSorted(outcome.desired_outcome_ids, "Strategy outcome desired IDs");
  }
  for (const [values, label] of [
    [strategy.request_coverage.current_state_fact_ids, "current-state coverage"],
    [strategy.request_coverage.input_artifact_ids, "input coverage"],
    [strategy.request_coverage.run_constraint_ids, "run-constraint coverage"],
    [strategy.request_coverage.hard_constraint_ids, "hard-constraint coverage"],
    [strategy.request_coverage.non_goal_ids, "non-goal coverage"],
    [strategy.request_coverage.uncertainty_ids, "uncertainty coverage"],
    [strategy.request_coverage.prior_decision_ids, "prior-decision coverage"],
    [strategy.request_coverage.blocked_desired_outcome_ids, "blocked desired outcomes"],
  ] as const) {
    assertSorted(values, `Strategy ${label}`);
  }
  const sortedDependencies = [...strategy.dependencies].sort((left, right) =>
    canonicalJson(left).localeCompare(canonicalJson(right))
  );
  if (canonicalJson(sortedDependencies) !== canonicalJson(strategy.dependencies)) {
    throw new Error("Strategy dependencies are not in canonical order");
  }
  const graph = coreFromStrategy(strategy, request);
  validateGraphShape(graph);
  const issues = strategySemanticIssues(graph, request);
  if (issues.length) throw new StrategyDraftValidationError("SEMANTIC_INVALID", issues);
  const structure = canonicalStrategyStructure(
    projectStrategyStructure(
      graph,
      strategy.outcomes.map((outcome) => outcome.outcome_id)
    )
  );
  if (
    canonicalJson(structure) !==
    canonicalJson({
      phases: strategy.phases,
      risks: strategy.risks,
      contingencies: strategy.contingencies,
    })
  )
    throw new Error("Strategy structure stable IDs or canonical order drifted");
}

export function specificationStrategySourceItems(
  value: unknown
): readonly SpecificationStrategySourceItem[] {
  const specification = validateSpecification(value, { skipRevisionClosure: true });
  const entries: SpecificationStrategySourceItem[] = [
    ...specification.requirements.map((entry) => ({
      source_item_id: entry.item_id,
      source_item_type: "requirement",
      required: entry.priority === "must",
    })),
    ...specification.constraints.map((entry) => ({
      source_item_id: entry.item_id,
      source_item_type: "constraint",
      required: true,
    })),
    ...specification.non_goals.map((entry) => ({
      source_item_id: entry.item_id,
      source_item_type: "non_goal",
      required: true,
    })),
    ...specification.assumptions.map((entry) => ({
      source_item_id: entry.item_id,
      source_item_type: "assumption",
      required: false,
    })),
    ...specification.risks.map((entry) => ({
      source_item_id: entry.item_id,
      source_item_type: "risk",
      required: false,
    })),
    ...specification.open_questions.map((entry) => ({
      source_item_id: entry.item_id,
      source_item_type: "open_question",
      required: entry.blocking,
    })),
    ...(specification.design_decisions ?? []).map((entry) => ({
      source_item_id: entry.item_id,
      source_item_type: "design_decision",
      required: entry.decision_status === "caller_selected",
    })),
    ...(specification.references ?? []).map((entry) => ({
      source_item_id: entry.item_id,
      source_item_type: "reference",
      required: false,
    })),
    ...specification.standards_status.map((entry) => ({
      source_item_id: entry.item_id,
      source_item_type: "standard",
      required: entry.status === "applicable" || entry.status === "satisfied_with_evidence",
    })),
  ].sort(
    (left, right) =>
      left.source_item_id.localeCompare(right.source_item_id) ||
      left.source_item_type.localeCompare(right.source_item_type)
  );
  assertUnique(
    entries.map((entry) => entry.source_item_id),
    "Specification strategy source item IDs"
  );
  return entries;
}

export const PlanSpecificationSourceIndexSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.plan-specification-source-index.v1"),
    schema_version: Type.Literal(1),
    specification_ref: ArtifactRefSchema,
    specification_sha256: Sha256Schema,
    entries: Type.Array(
      Type.Object(
        {
          index: Type.Integer({ minimum: 0, maximum: 607 }),
          source_item_id: OpaqueIdSchema,
          source_item_type: Type.Union([
            Type.Literal("requirement"),
            Type.Literal("constraint"),
            Type.Literal("non_goal"),
            Type.Literal("assumption"),
            Type.Literal("risk"),
            Type.Literal("open_question"),
            Type.Literal("standard"),
            Type.Literal("design_decision"),
            Type.Literal("reference"),
          ]),
          required: Type.Boolean(),
          // JSON pointer into the exact canonical Specification, not a prose locator.
          source_locator: Type.String({
            pattern:
              "^/(requirements|constraints|non_goals|assumptions|risks|open_questions|standards_status|design_decisions|references)/[0-9]+$",
          }),
          source_value_sha256: Sha256Schema,
        },
        { additionalProperties: false }
      ),
      { minItems: 1, maxItems: 608 }
    ),
  },
  { additionalProperties: false }
);
export type PlanSpecificationSourceIndex = Readonly<
  Static<typeof PlanSpecificationSourceIndexSchema>
>;

/** Complete deterministic namespace; full source semantics stay in the exact specification. */
export function planSpecificationSourceIndex(
  specificationBytes: Uint8Array,
  specificationRef: ArtifactRef
): PlanSpecificationSourceIndex {
  const specification = validateCanonicalSpecificationBytes(specificationBytes, specificationRef);
  const locators = new Map<string, { source_locator: string; source_value_sha256: string }>();
  for (const collection of [
    "requirements",
    "constraints",
    "non_goals",
    "assumptions",
    "risks",
    "open_questions",
    "standards_status",
    "design_decisions",
    "references",
  ] as const) {
    (specification[collection] ?? []).forEach((entry, index) => {
      locators.set(entry.item_id, {
        source_locator: `/${collection}/${index}`,
        source_value_sha256: sha256(canonicalJson(entry)),
      });
    });
  }
  const entries = specificationStrategySourceItems(specification).map((entry, index) => {
    const locator = locators.get(entry.source_item_id);
    if (locator === undefined) throw new Error("Plan source index lost its exact source locator");
    return { index, ...entry, ...locator };
  });
  return validateSkillSchema(
    PlanSpecificationSourceIndexSchema,
    {
      schema_id: "penny.plan-specification-source-index.v1",
      schema_version: 1,
      specification_ref: specificationRef,
      specification_sha256: sha256(specificationBytes),
      entries,
    },
    "PlanSpecificationSourceIndex"
  );
}

/** Reproject from exact source bytes: shape or digest claims alone never establish coverage. */
export function validatePlanSpecificationSourceIndex(
  value: unknown,
  specificationBytes: Uint8Array,
  specificationRef: ArtifactRef
): PlanSpecificationSourceIndex {
  const index = validateSkillSchema(
    PlanSpecificationSourceIndexSchema,
    value,
    "PlanSpecificationSourceIndex"
  );
  if (
    canonicalJson(index) !==
    canonicalJson(planSpecificationSourceIndex(specificationBytes, specificationRef))
  ) {
    throw new Error("PlanSpecificationSourceIndex differs from its exact specification source");
  }
  return index;
}

function validateStrategyDraftShape(value: unknown): StrategyDraft {
  const draft = validateSkillSchema(StrategyDraftSchema, value, "StrategyDraft");
  validateBoundedText(
    draft.strategy_report,
    "StrategyDraft strategy report",
    MAX_STRATEGY_PROSE_BYTES,
    1
  );
  validateGraphShape(draft);
  for (const entry of draft.source_item_coverage) {
    validateBoundedText(entry.rationale, "StrategyDraft source coverage rationale", 2_048, 1);
  }
  for (const entry of draft.unsupported_strategy_elements) {
    validateBoundedText(entry.statement, "StrategyDraft unsupported statement", 2_048, 1);
    validateBoundedText(entry.rationale, "StrategyDraft unsupported rationale", 2_048, 1);
  }
  assertCanonicalUnique(draft.source_item_coverage, "StrategyDraft source item coverage");
  assertCanonicalUnique(
    draft.unsupported_strategy_elements,
    "StrategyDraft unsupported strategy elements"
  );
  return draft;
}

function phaseSourceIssues(
  phases: StrategyOutcomeGraph["phases"],
  specification?: Specification
): string[] {
  const sourceIds = new Set(
    specification === undefined
      ? []
      : specificationStrategySourceItems(specification).map((item) => item.source_item_id)
  );
  // Name the phase and the first unknown ID so a correction can fix it without guessing.
  return phases.flatMap((phase, index) => {
    const unknown = phase.addresses_source_item_ids?.find((id) => !sourceIds.has(id));
    return unknown === undefined
      ? []
      : [
          `phases[${index}].addresses_source_item_ids contains an unknown Specification source item: ${unknown.slice(0, 160)}`,
        ];
  });
}

function strategyDraftSourceIssues(input: {
  readonly draft: StrategyDraft;
  readonly request: PlanRequest;
  readonly specification?: Specification;
  readonly specificationArtifactId?: string;
}): readonly string[] {
  const { draft, request, specification, specificationArtifactId } = input;
  const issues: string[] = phaseSourceIssues(draft.phases, specification);
  if (specification === undefined) {
    if (specificationArtifactId !== undefined) {
      issues.push("specification artifact ID requires Specification bytes");
    }
    if (draft.source_item_coverage.length !== 0) {
      issues.push("standalone StrategyDraft cannot fabricate source item coverage");
    }
    if (draft.unsupported_strategy_elements.length !== 0) {
      issues.push("standalone StrategyDraft cannot fabricate unsupported source elements");
    }
    return issues;
  }
  if (
    specificationArtifactId === undefined ||
    !request.input_artifact_ids.includes(specificationArtifactId)
  ) {
    issues.push("specification-informed StrategyDraft lacks the exact admitted source artifact");
    return issues;
  }
  const sourceItems = specificationStrategySourceItems(specification);
  if (!specification.planning_handoff.planning_ready && draft.disposition !== "blocked") {
    issues.push("a clarification-required Specification requires a blocked strategy");
  }
  const coveredIndexes = draft.source_item_coverage.map((entry) => entry.source_item_index);
  indexesInRange(issues, coveredIndexes, sourceItems.length, "source item coverage");
  for (const entry of draft.source_item_coverage) {
    indexesInRange(
      issues,
      entry.strategy_outcome_indexes,
      draft.outcomes.length,
      "source coverage strategy outcomes"
    );
    if (entry.disposition === "addressed" && entry.strategy_outcome_indexes.length === 0) {
      issues.push("addressed source item coverage requires at least one strategy outcome");
    }
    if (entry.disposition !== "addressed" && entry.strategy_outcome_indexes.length > 0) {
      issues.push("non-addressed source item coverage cannot claim strategy outcomes");
    }
    if (
      draft.disposition === "ready" &&
      (entry.disposition === "blocked" || entry.disposition === "deferred") &&
      sourceItems[entry.source_item_index]?.required === true
    ) {
      issues.push("ready StrategyDraft cannot block or defer a required source item");
    }
  }
  const coveredSet = new Set(coveredIndexes);
  for (let index = 0; index < sourceItems.length; index += 1) {
    if (sourceItems[index]?.required === true && !coveredSet.has(index)) {
      issues.push(`required source item index ${index} lacks coverage`);
    }
  }
  const sourceCoveredOutcomeIndexes = new Set(
    draft.source_item_coverage.flatMap((entry) => entry.strategy_outcome_indexes)
  );
  const unsupportedOutcomeIndexes = draft.unsupported_strategy_elements.flatMap((entry) =>
    entry.strategy_outcome_index === null ? [] : [entry.strategy_outcome_index]
  );
  indexesInRange(
    issues,
    unsupportedOutcomeIndexes,
    draft.outcomes.length,
    "unsupported strategy element outcomes"
  );
  for (const index of new Set(unsupportedOutcomeIndexes)) {
    if (sourceCoveredOutcomeIndexes.has(index)) {
      issues.push(
        `strategy outcome index ${index} cannot have both source coverage and a derived-need rationale`
      );
    }
  }
  const supportedOutcomeIndexes = new Set([
    ...sourceCoveredOutcomeIndexes,
    ...unsupportedOutcomeIndexes,
  ]);
  for (let index = 0; index < draft.outcomes.length; index += 1) {
    if (!supportedOutcomeIndexes.has(index)) {
      issues.push(
        `strategy outcome index ${index} lacks source coverage or derived-need rationale`
      );
    }
  }
  return sanitizedIssues(issues);
}

export function validateStrategyDraft(
  value: unknown,
  input: {
    readonly request: unknown;
    readonly specification?: unknown;
    readonly specificationArtifactId?: string;
  }
): StrategyDraft {
  const request = validatePlanRequest(input.request);
  let draft: StrategyDraft;
  try {
    draft = validateStrategyDraftShape(value);
  } catch (error) {
    if (error instanceof StrategyDraftValidationError) throw error;
    const issues =
      error instanceof SkillSchemaValidationError
        ? error.issues
        : [error instanceof Error ? error.message : "closed schema validation failed"];
    throw new StrategyDraftValidationError("SCHEMA_INVALID", sanitizedIssues(issues));
  }
  // Semantic rejection is authored-input feedback; unexpected projection failures stay host faults.
  const issues = strategySemanticIssues(draft, request);
  if (issues.length) throw new StrategyDraftValidationError("SEMANTIC_INVALID", issues);
  const specification =
    input.specification === undefined
      ? undefined
      : validateSpecification(input.specification, { skipRevisionClosure: true });
  const sourceIssues = strategyDraftSourceIssues({
    draft,
    request,
    ...(specification === undefined ? {} : { specification }),
    ...(input.specificationArtifactId === undefined
      ? {}
      : { specificationArtifactId: input.specificationArtifactId }),
  });
  if (sourceIssues.length > 0) {
    throw new StrategyDraftValidationError("SEMANTIC_INVALID", sourceIssues);
  }
  return draft;
}

export function parseStrategyDraft(
  bytes: Uint8Array,
  input: {
    readonly request: unknown;
    readonly specification?: unknown;
    readonly specificationArtifactId?: string;
  }
): { readonly draft: StrategyDraft; readonly summary: StrategyRoutingSummary } {
  const body = Buffer.from(bytes);
  if (body.byteLength === 0 || body.byteLength > MAX_PERSISTED_STRATEGY_DRAFT_BYTES) {
    throw draftFailure(
      "FRAMING_INVALID",
      `StrategyDraft output must be 1..${MAX_PERSISTED_STRATEGY_DRAFT_BYTES} bytes`
    );
  }
  const framingIssues: string[] = [];
  if (body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf)
    framingIssues.push("StrategyDraft output forbids BOM");
  if (body.includes(0)) framingIssues.push("StrategyDraft output forbids NUL");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
  } catch {
    throw draftFailure("FRAMING_INVALID", "StrategyDraft output is not strict UTF-8");
  }
  if (text.includes("\ufeff")) framingIssues.push("StrategyDraft output forbids BOM");
  if (text.includes("\r")) framingIssues.push("StrategyDraft output forbids CR");
  if (text.includes("```")) framingIssues.push("StrategyDraft output forbids code fences");
  const framed = text.endsWith("\n") ? text.slice(0, -1) : text;
  if (framed.endsWith("\n")) framingIssues.push("StrategyDraft permits at most one trailing LF");
  if (countLineStartMarker(framed, "STRATEGY_CORE:") !== 1) {
    framingIssues.push("StrategyDraft requires exactly one line-start STRATEGY_CORE marker");
  }
  if (countLineStartMarker(framed, "SUMMARY:") !== 1) {
    framingIssues.push("StrategyDraft requires exactly one line-start SUMMARY marker");
  }
  const lines = framed.split("\n");
  const nonemptyIndexes = lines.flatMap((line, index) => (line.length === 0 ? [] : [index]));
  const coreIndex = nonemptyIndexes.at(-2);
  const summaryIndex = nonemptyIndexes.at(-1);
  const coreLine = coreIndex === undefined ? "" : (lines[coreIndex] ?? "");
  const summaryLine = summaryIndex === undefined ? "" : (lines[summaryIndex] ?? "");
  if (!coreLine.startsWith("STRATEGY_CORE:") || !summaryLine.startsWith("SUMMARY:")) {
    framingIssues.push("STRATEGY_CORE and SUMMARY must be the final two nonempty lines");
  }
  if (Buffer.byteLength(coreLine, "utf8") > MAX_STRATEGY_CORE_LINE_BYTES) {
    framingIssues.push(`STRATEGY_CORE line must be at most ${MAX_STRATEGY_CORE_LINE_BYTES} bytes`);
  }
  if (Buffer.byteLength(summaryLine, "utf8") > MAX_STRATEGY_SUMMARY_LINE_BYTES) {
    framingIssues.push(`SUMMARY line must be at most ${MAX_STRATEGY_SUMMARY_LINE_BYTES} bytes`);
  }
  const summary = parsePersistedStrategyRoutingSummary(summaryLine);
  if (summary === undefined) framingIssues.push("StrategyDraft SUMMARY is invalid");
  const strategyReport = coreIndex === undefined ? "" : lines.slice(0, coreIndex).join("\n");
  if (
    Buffer.byteLength(strategyReport, "utf8") < 1 ||
    Buffer.byteLength(strategyReport, "utf8") > MAX_STRATEGY_PROSE_BYTES ||
    strategyReport.trim().length === 0
  )
    framingIssues.push("strategy prose must be nonempty and within its byte budget");
  if (framingIssues.length > 0 || summary === undefined) {
    throw draftFailure("FRAMING_INVALID", framingIssues);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(coreLine.slice("STRATEGY_CORE:".length));
  } catch {
    throw draftFailure("JSON_INVALID", "StrategyDraft STRATEGY_CORE footer is not JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw draftFailure("SCHEMA_INVALID", "StrategyDraft STRATEGY_CORE footer must be an object");
  }
  const draft = validateStrategyDraft(
    Object.assign({ strategy_report: strategyReport }, parsed),
    input
  );
  if (draft.confidence !== summary.confidence) {
    throw draftFailure(
      "SEMANTIC_INVALID",
      "StrategyDraft footer and SUMMARY confidence must match"
    );
  }
  return { draft, summary };
}

function strategySemanticProjection(
  draft: StrategyDraft,
  request: PlanRequest,
  specification: Specification | undefined,
  specificationArtifactId: string | undefined
): {
  readonly base: StrategySemanticProjection;
  readonly source_item_coverage: readonly StrategySourceItemCoverage[];
  readonly unsupported_strategy_elements: readonly UnsupportedStrategyElement[];
} {
  const base = projectStrategyOutcomes(draft, request);
  const requestIds = planRequestItemIds(request);
  const draftOutcomeIds = draft.outcomes.map((outcome) =>
    stablePlanId("strategy-outcome", {
      statement: outcome.statement,
      desired_outcome_ids: sortedStrings(
        mappedValues(
          outcome.desired_outcome_indexes,
          requestIds.desired_outcome_ids,
          "desired outcome"
        )
      ),
      success_signal: outcome.success_signal,
    })
  );
  const sourceItems =
    specification === undefined ? [] : specificationStrategySourceItems(specification);
  const coverage = draft.source_item_coverage
    .map((entry) => {
      const source = sourceItems[entry.source_item_index];
      if (source === undefined || specificationArtifactId === undefined) {
        throw new Error("StrategyDraft source item projection failed");
      }
      return {
        source_artifact_id: specificationArtifactId,
        source_item_id: source.source_item_id,
        source_item_type: source.source_item_type,
        disposition: entry.disposition,
        strategy_outcome_ids: sortedStrings(
          mappedValues(entry.strategy_outcome_indexes, draftOutcomeIds, "strategy outcome")
        ),
        rationale: entry.rationale,
      };
    })
    .sort(
      (left, right) =>
        left.source_artifact_id.localeCompare(right.source_artifact_id) ||
        left.source_item_id.localeCompare(right.source_item_id)
    );
  const unsupported = draft.unsupported_strategy_elements
    .map((entry) => ({
      strategy_outcome_id:
        entry.strategy_outcome_index === null
          ? null
          : (mappedValues(
              [entry.strategy_outcome_index],
              draftOutcomeIds,
              "unsupported strategy outcome"
            )[0] ?? null),
      statement: entry.statement,
      rationale: entry.rationale,
    }))
    .sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right)));
  return { base, source_item_coverage: coverage, unsupported_strategy_elements: unsupported };
}

function strategyIdSeed(input: {
  readonly base: StrategySemanticProjection;
  readonly sourceItemCoverage: readonly StrategySourceItemCoverage[];
  readonly unsupportedStrategyElements: readonly UnsupportedStrategyElement[];
  readonly requestSha256: string;
  readonly strategyReport: string;
}): unknown {
  return {
    semantic_product: {
      ...input.base,
      source_item_coverage: input.sourceItemCoverage,
      unsupported_strategy_elements: input.unsupportedStrategyElements,
    },
    request_sha256: input.requestSha256,
    strategy_report_sha256: sha256(Buffer.from(input.strategyReport, "utf8")),
  };
}

function validateStrategySourceCoverage(input: {
  readonly strategy: Strategy;
  readonly specification?: Specification;
  readonly specificationArtifactId?: string;
  readonly strictSourceValidation: boolean;
}): void {
  const { strategy, specification, specificationArtifactId, strictSourceValidation } = input;
  const outcomeIds = new Set(strategy.outcomes.map((entry) => entry.outcome_id));
  assertCanonicalUnique(strategy.source_item_coverage, "Strategy source item coverage");
  assertCanonicalUnique(
    strategy.unsupported_strategy_elements,
    "Strategy unsupported strategy elements"
  );
  const sortedCoverage = [...strategy.source_item_coverage].sort(
    (left, right) =>
      left.source_artifact_id.localeCompare(right.source_artifact_id) ||
      left.source_item_id.localeCompare(right.source_item_id)
  );
  if (canonicalJson(sortedCoverage) !== canonicalJson(strategy.source_item_coverage)) {
    throw new Error("Strategy source item coverage is not in canonical order");
  }
  const sortedUnsupported = [...strategy.unsupported_strategy_elements].sort((left, right) =>
    canonicalJson(left).localeCompare(canonicalJson(right))
  );
  if (canonicalJson(sortedUnsupported) !== canonicalJson(strategy.unsupported_strategy_elements)) {
    throw new Error("Strategy unsupported strategy elements are not in canonical order");
  }
  for (const entry of strategy.source_item_coverage) {
    assertSorted(entry.strategy_outcome_ids, "Strategy coverage outcome IDs");
    if (entry.strategy_outcome_ids.some((id) => !outcomeIds.has(id))) {
      throw new Error("Strategy source coverage references an unknown outcome");
    }
    if (entry.disposition === "addressed" && entry.strategy_outcome_ids.length === 0) {
      throw new Error("addressed Strategy source coverage requires an outcome");
    }
    if (entry.disposition !== "addressed" && entry.strategy_outcome_ids.length > 0) {
      throw new Error("non-addressed Strategy source coverage cannot claim outcomes");
    }
  }
  for (const entry of strategy.unsupported_strategy_elements) {
    if (entry.strategy_outcome_id !== null && !outcomeIds.has(entry.strategy_outcome_id)) {
      throw new Error("Strategy unsupported element references an unknown outcome");
    }
  }
  if (strictSourceValidation || specification !== undefined) {
    const phaseIssues = phaseSourceIssues(
      coreFromStrategy(strategy, strategy.request).phases,
      specification
    );
    if (phaseIssues.length) throw new Error(phaseIssues.join("; "));
  }
  if (!strictSourceValidation) return;
  if (specification === undefined) {
    if (
      strategy.source_item_coverage.length !== 0 ||
      strategy.unsupported_strategy_elements.length !== 0
    ) {
      throw new Error("standalone Strategy cannot fabricate itemized source traceability");
    }
    return;
  }
  if (
    specificationArtifactId === undefined ||
    !strategy.request.input_artifact_ids.includes(specificationArtifactId)
  ) {
    throw new Error("specification-informed Strategy lacks the exact admitted specification");
  }
  const sourceItems = specificationStrategySourceItems(specification);
  if (!specification.planning_handoff.planning_ready && strategy.disposition !== "blocked") {
    throw new Error("a clarification-required Specification requires a blocked Strategy");
  }
  const sourceById = new Map(sourceItems.map((entry) => [entry.source_item_id, entry]));
  const coveredIds = new Set<string>();
  for (const entry of strategy.source_item_coverage) {
    if (entry.source_artifact_id !== specificationArtifactId) {
      throw new Error("Strategy source coverage binds the wrong artifact");
    }
    const source = sourceById.get(entry.source_item_id);
    if (source === undefined || source.source_item_type !== entry.source_item_type) {
      throw new Error("Strategy source coverage binds an unknown source item");
    }
    if (coveredIds.has(entry.source_item_id)) {
      throw new Error("Strategy source item is covered more than once");
    }
    coveredIds.add(entry.source_item_id);
    if (
      strategy.disposition === "ready" &&
      source.required &&
      (entry.disposition === "blocked" || entry.disposition === "deferred")
    ) {
      throw new Error("ready Strategy blocks or defers a required source item");
    }
  }
  for (const source of sourceItems) {
    if (source.required && !coveredIds.has(source.source_item_id)) {
      throw new Error(`required source item '${source.source_item_id}' lacks coverage`);
    }
  }
  const supportedOutcomeIds = new Set([
    ...strategy.source_item_coverage.flatMap((entry) => entry.strategy_outcome_ids),
    ...strategy.unsupported_strategy_elements.flatMap((entry) =>
      entry.strategy_outcome_id === null ? [] : [entry.strategy_outcome_id]
    ),
  ]);
  if (strategy.outcomes.some((entry) => !supportedOutcomeIds.has(entry.outcome_id))) {
    throw new Error("Strategy outcome lacks source coverage or derived-need rationale");
  }
}

export function validateStrategy(
  value: unknown,
  options: {
    readonly specification?: unknown;
    readonly specificationArtifactId?: string;
    readonly strictSourceValidation?: boolean;
  } = {}
): Strategy {
  const strategy = validateSkillSchema(StrategySchema, value, "Strategy");
  validateHandoff(strategy.handoff);
  if (canonicalJson(strategy.handoff) !== canonicalJson(strategy.request.handoff)) {
    throw new SkillSchemaValidationError("Strategy", ["handoff must match its request unchanged"]);
  }
  validateStrategyLineageAndGraph(strategy);
  strategy.phases.forEach((phase, index) =>
    validatePhaseTitle(phase.title, `Strategy phases[${index}]`)
  );
  const specification =
    options.specification === undefined
      ? undefined
      : validateSpecification(options.specification, { skipRevisionClosure: true });
  validateStrategySourceCoverage({
    strategy,
    ...(specification === undefined ? {} : { specification }),
    ...(options.specificationArtifactId === undefined
      ? {}
      : { specificationArtifactId: options.specificationArtifactId }),
    strictSourceValidation: options.strictSourceValidation === true,
  });
  const base = semanticProjectionFromStrategy(strategy);
  const expectedId = stablePlanId(
    "strategy-v2",
    strategyIdSeed({
      base,
      sourceItemCoverage: strategy.source_item_coverage,
      unsupportedStrategyElements: strategy.unsupported_strategy_elements,
      requestSha256: strategy.request_sha256,
      strategyReport: strategy.strategy_report,
    })
  );
  if (strategy.strategy_id !== expectedId) throw new Error("Strategy strategy_id drifted");
  return strategy;
}

export function sealStrategy(input: {
  readonly request: unknown;
  readonly draft: unknown;
  readonly draftBytes: Uint8Array;
  readonly requestSha256: string;
  readonly sourceRequestArtifactId: string;
  readonly sourceDraftArtifactId: string;
  readonly exactInputArtifactIds: readonly string[];
  readonly specification?: unknown;
  readonly specificationArtifactId?: string;
}): Strategy {
  const request = validatePlanRequest(input.request);
  const requestSha256 = planRequestSha256(request);
  if (input.requestSha256 !== requestSha256) throw new Error("Strategy request binding is stale");
  const inputArtifactIds = sortedStrings(input.exactInputArtifactIds);
  if (canonicalJson(inputArtifactIds) !== canonicalJson(request.input_artifact_ids)) {
    throw new Error("Strategy exact inputs drifted from request");
  }
  const specification =
    input.specification === undefined
      ? undefined
      : validateSpecification(input.specification, { skipRevisionClosure: true });
  const parsed = parseStrategyDraft(input.draftBytes, {
    request,
    ...(specification === undefined ? {} : { specification }),
    ...(input.specificationArtifactId === undefined
      ? {}
      : { specificationArtifactId: input.specificationArtifactId }),
  });
  const draft = validateStrategyDraft(input.draft, {
    request,
    ...(specification === undefined ? {} : { specification }),
    ...(input.specificationArtifactId === undefined
      ? {}
      : { specificationArtifactId: input.specificationArtifactId }),
  });
  if (canonicalJson(parsed.draft) !== canonicalJson(draft)) {
    throw new Error("Strategy source draft bytes and parsed draft disagree");
  }
  const projection = strategySemanticProjection(
    draft,
    request,
    specification,
    input.specificationArtifactId
  );
  const sourceLineage: StrategySourceLineagePreimage = validateSkillSchema(
    StrategySourceLineagePreimageSchema,
    {
      request_artifact_id: input.sourceRequestArtifactId,
      draft_artifact_id: input.sourceDraftArtifactId,
      draft_sha256: sha256(Buffer.from(input.draftBytes)),
      input_artifact_ids: inputArtifactIds,
    },
    "Strategy source lineage"
  );
  const strategy = {
    schema_version: 2 as const,
    strategy_id: stablePlanId(
      "strategy-v2",
      strategyIdSeed({
        base: projection.base,
        sourceItemCoverage: projection.source_item_coverage,
        unsupportedStrategyElements: projection.unsupported_strategy_elements,
        requestSha256,
        strategyReport: draft.strategy_report,
      })
    ),
    strategy_report: draft.strategy_report,
    handoff: request.handoff,
    disposition: projection.base.disposition,
    applicability_reason: projection.base.applicability_reason,
    outcomes: projection.base.outcomes,
    dependencies: projection.base.dependencies,
    phases: projection.base.phases,
    risks: projection.base.risks,
    contingencies: projection.base.contingencies,
    request_coverage: projection.base.request_coverage,
    blockers: projection.base.blockers,
    confidence: projection.base.confidence,
    source_item_coverage: projection.source_item_coverage,
    unsupported_strategy_elements: projection.unsupported_strategy_elements,
    request,
    request_sha256: requestSha256,
    source_lineage: {
      ...sourceLineage,
      lineage_sha256: strategySourceLineageSha256(sourceLineage),
    },
    execution_started: false as const,
  };
  return validateStrategy(strategy, {
    ...(specification === undefined ? {} : { specification }),
    ...(input.specificationArtifactId === undefined
      ? {}
      : { specificationArtifactId: input.specificationArtifactId }),
    strictSourceValidation: true,
  });
}

export function assertStrategyLineage(input: {
  readonly strategy: unknown;
  readonly request: unknown;
  readonly draft: unknown;
  readonly draftBytes: Uint8Array;
  readonly requestArtifactId: string;
  readonly draftArtifactId: string;
  readonly exactInputArtifactIds: readonly string[];
  readonly specification?: unknown;
  readonly specificationArtifactId?: string;
}): Strategy {
  const request = validatePlanRequest(input.request);
  const expected = sealStrategy({
    request,
    draft: input.draft,
    draftBytes: input.draftBytes,
    requestSha256: planRequestSha256(request),
    sourceRequestArtifactId: input.requestArtifactId,
    sourceDraftArtifactId: input.draftArtifactId,
    exactInputArtifactIds: input.exactInputArtifactIds,
    ...(input.specification === undefined ? {} : { specification: input.specification }),
    ...(input.specificationArtifactId === undefined
      ? {}
      : { specificationArtifactId: input.specificationArtifactId }),
  });
  const strategy = validateStrategy(input.strategy, {
    ...(input.specification === undefined ? {} : { specification: input.specification }),
    ...(input.specificationArtifactId === undefined
      ? {}
      : { specificationArtifactId: input.specificationArtifactId }),
    strictSourceValidation: true,
  });
  if (canonicalJson(strategy) !== canonicalJson(expected)) {
    throw new Error("Strategy request, draft, or host-sealed lineage diverged");
  }
  return strategy;
}

export function validateCanonicalStrategyBytes(
  bytes: Uint8Array,
  ref?: ArtifactRef,
  options: {
    readonly specification?: unknown;
    readonly specificationArtifactId?: string;
    readonly strictSourceValidation?: boolean;
  } = {}
): Strategy {
  const body = Buffer.from(bytes);
  if (
    ref !== undefined &&
    (ref.kind !== "strategy" ||
      ref.content_schema?.schema_id !== PRODUCT_IDENTITY.strategy.schema_id ||
      ref.content_schema.schema_version !== PRODUCT_IDENTITY.strategy.schema_version ||
      ref.byte_length !== body.byteLength ||
      ref.content_digest !== sha256(body) ||
      ref.store_ref !== `artifact://sha256/${ref.content_digest}`)
  ) {
    throw new Error("Strategy artifact ref is stale or has the wrong semantic identity");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    throw new Error("Strategy artifact is not JSON");
  }
  const strategy = validateStrategy(parsed, options);
  if (!body.equals(Buffer.from(canonicalJson(strategy), "utf8"))) {
    throw new Error("Strategy artifact bytes are not canonical JSON");
  }
  return strategy;
}

export function strategyDraftPromptContract(): string {
  return canonicalJson({
    schema: StrategyCoreSchema,
    transport: {
      encoding: "strict UTF-8",
      maximum_output_bytes: MAX_PERSISTED_STRATEGY_DRAFT_BYTES,
      strategy_prose_bytes: { minimum: 1, maximum: MAX_STRATEGY_PROSE_BYTES },
      strategy_core_line_maximum_bytes: MAX_STRATEGY_CORE_LINE_BYTES,
      summary_line_maximum_bytes: MAX_STRATEGY_SUMMARY_LINE_BYTES,
      framing:
        "bounded strategy prose, STRATEGY_CORE:<single-line JSON>, then final SUMMARY; footer and summary are the final two nonempty lines",
      forbidden: ["BOM", "NUL", "CR", "code fences", "duplicate markers", "trailing content"],
    },
    desired_outcome_indexing:
      "Each outcome links at least one desired outcome; repeated links across outcomes are allowed. Ready covers every desired outcome at least once, with no blockers or blocked indexes. Blocked covers all desired outcomes through the union of linked and blocked indexes; those sets are disjoint, and the blocked list and blockers are nonempty. Both require exact coverage of every other request/input index. For not_applicable, emit no outcomes, dependencies, phases, risks, contingencies, or blockers and leave every request_coverage array empty.",
    structure:
      "Emit phases with a short title, statement, outcome_indexes, depends_on_phase_indexes, exit_gate, retires_risk_indexes, and optional addresses_source_item_ids from the exact Specification source index. Emit risks with statement and affected_outcome_indexes; contingencies with trigger, response and risk_indexes. All indexes are unique within each field and in range. Phase dependencies are acyclic. Ready needs at least one phase and every outcome in a phase; blocked may have phases for unblocked outcomes. Phases are strategy-level, never executor tasks, assignees, durations or file-level steps.",
    source_item_indexing:
      "when Specification is supplied, fully read the exact PlanSpecificationSourceIndex artifact in input_artifacts slot plan-specification-source-index; its entries are the only indexed source-item namespace: requirements, constraints, non_goals, assumptions, risks, open_questions, standards_status, design_decisions, and references ordered by source_item_id then source_item_type; objectives and acceptance_criteria are authoritative semantics but are not source_item_coverage entries; standalone source_item_coverage is empty. This coverage is separate from request_coverage. If the Specification has planning_handoff.planning_ready: false, the strategy must be blocked.",
    traceability:
      "every required source item has exactly one disposition; addressed maps to outcomes; every outcome has exactly one basis: source coverage or one derived-need rationale, never both; each outcome index appears at most once in unsupported_strategy_elements",
    ids: "model emits relationship indexes except optional addresses_source_item_ids copied from the source index; host assigns every new stable ID",
    execution: "forbidden; host product always sets execution_started:false",
    summary: { schema: StrategyRoutingSummarySchema, confidence_must_equal_core: true },
  });
}

export function strategyProductIntegrityId(
  value: Omit<StrategyProductIntegrity, "integrity_id">
): string {
  return sha256(canonicalJson(value));
}

export function validateStrategyProductIntegrity(value: unknown): StrategyProductIntegrity {
  const integrity = validateSkillSchema(
    StrategyProductIntegritySchema,
    value,
    "StrategyProductIntegrity"
  );
  const expectedChecks = [
    "canonical_strategy",
    "exact_lineage",
    "signed_worker_evidence",
    "latest_validity_receipt",
    "latest_quality_receipt",
    "no_execution",
  ];
  if (canonicalJson(integrity.checks) !== canonicalJson(expectedChecks)) {
    throw new Error("StrategyProductIntegrity checks are incomplete or reordered");
  }
  const refs = [
    integrity.request_ref,
    ...(integrity.specification_assurance_ref === undefined
      ? []
      : [integrity.specification_assurance_ref]),
    integrity.orientation_ref,
    integrity.admission_ref,
    ...integrity.evidence_refs,
    ...integrity.imported_input_refs,
    integrity.draft_ref,
    integrity.strategy_ref,
    integrity.vera_report_ref,
    integrity.carren_report_ref,
    integrity.validity_receipt_ref,
    integrity.quality_receipt_ref,
  ];
  assertUnique(
    refs.map((ref) => ref.artifact_id),
    "StrategyProductIntegrity artifact refs"
  );
  if (
    integrity.request_ref.kind !== "plan-request" ||
    integrity.orientation_ref.phase !== "orienting_strategy" ||
    integrity.admission_ref.kind !== "evidence-admission" ||
    integrity.admission_ref.phase !== "strategy_evidence_gate" ||
    integrity.draft_ref.kind !== "strategy-draft" ||
    integrity.strategy_ref.kind !== "strategy" ||
    integrity.vera_report_ref.phase !== "verifying_strategy" ||
    integrity.carren_report_ref.phase !== "critiquing_strategy" ||
    integrity.validity_receipt_ref.kind !== "review-receipt" ||
    integrity.quality_receipt_ref.kind !== "review-receipt"
  ) {
    throw new Error("StrategyProductIntegrity artifact roles disagree");
  }
  const { integrity_id: integrityId, ...body } = integrity;
  if (integrityId !== strategyProductIntegrityId(body)) {
    throw new Error("StrategyProductIntegrity integrity_id is invalid");
  }
  return integrity;
}

export function strategyProductEnvelopeId(
  value: Omit<StrategyProductEnvelope, "envelope_id">
): string {
  return sha256(canonicalJson(value));
}

export function validateStrategyProductEnvelope(value: unknown): StrategyProductEnvelope {
  const envelope = validateSkillSchema(
    StrategyProductEnvelopeSchema,
    value,
    "StrategyProductEnvelope"
  );
  const refs = [
    envelope.request_ref,
    ...(envelope.specification_assurance_ref === undefined
      ? []
      : [envelope.specification_assurance_ref]),
    envelope.orientation_ref,
    envelope.admission_ref,
    ...envelope.evidence_refs,
    ...envelope.imported_input_refs,
    envelope.draft_ref,
    envelope.strategy_ref,
    envelope.vera_report_ref,
    envelope.carren_report_ref,
    envelope.validity_receipt_ref,
    envelope.quality_receipt_ref,
    envelope.integrity_ref,
  ];
  assertUnique(
    refs.map((ref) => ref.artifact_id),
    "StrategyProductEnvelope artifact refs"
  );
  if (
    envelope.request_ref.kind !== "plan-request" ||
    envelope.orientation_ref.phase !== "orienting_strategy" ||
    envelope.admission_ref.kind !== "evidence-admission" ||
    envelope.admission_ref.phase !== "strategy_evidence_gate" ||
    envelope.draft_ref.kind !== "strategy-draft" ||
    envelope.strategy_ref.kind !== "strategy" ||
    envelope.vera_report_ref.phase !== "verifying_strategy" ||
    envelope.carren_report_ref.phase !== "critiquing_strategy" ||
    envelope.validity_receipt_ref.kind !== "review-receipt" ||
    envelope.quality_receipt_ref.kind !== "review-receipt" ||
    envelope.integrity_ref.kind !== "strategy-product-integrity"
  ) {
    throw new Error("StrategyProductEnvelope artifact roles disagree");
  }
  const { envelope_id: envelopeId, ...body } = envelope;
  if (envelopeId !== strategyProductEnvelopeId(body)) {
    throw new Error("StrategyProductEnvelope envelope_id is invalid");
  }
  return envelope;
}
