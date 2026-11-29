import { Type, type Static } from "typebox";

import { canonicalJson, sha256 } from "../checkpointer.js";
import { ArtifactRefSchema, ConfidenceSchema, type ArtifactRef } from "../contracts.js";
import {
  ArtifactIdSchema,
  OpaqueIdSchema,
  Rfc3339UtcSchema,
  Sha256Schema,
  SkillSchemaValidationError,
  TextSchema,
  assertOpaqueId,
  assertRfc3339Utc,
  assertText,
  assertUnique,
  validateSkillSchema,
} from "./common.js";
import {
  ASSESS_EFFECT_PHASES,
  EffectEvidenceGraphV1Schema,
  effectEvidenceSha256,
  validateEffectEvidenceGraph,
  type EffectEvidenceGraphV1,
} from "./effects.js";
import { PRODUCT_IDENTITY } from "./product-identities.js";

const DRAFT_PREFIX = "ASSESSMENT_DRAFT:";
const SUMMARY_PREFIX = "SUMMARY:";

const MAX_REQUEST_ITEMS = 64;
const MAX_ASSESSMENT_ITEMS = 32;
export const MAX_PERSISTED_ASSESSMENT_DRAFT_BYTES = 131_072;

// Versions disposition meaning independently of the request and effect-evidence formats.
export const ASSESSMENT_DISPOSITION_SEMANTICS_V2 = "penny.assessment-disposition.v2";
const DispositionSemanticsV2Schema = Type.Literal(ASSESSMENT_DISPOSITION_SEMANTICS_V2);

const StatementSchema = Type.Object(
  { statement: TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }) },
  { additionalProperties: false }
);
const SuppliedEvidenceSchema = Type.Object(
  {
    statement: TextSchema({ minBytes: 1, maxBytes: 16_384, multiline: true }),
    source_label: Type.Optional(TextSchema({ minBytes: 1, maxBytes: 512 })),
  },
  { additionalProperties: false }
);
const CriterionSchema = Type.Object(
  {
    statement: TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }),
    importance: Type.Union([Type.Literal("required"), Type.Literal("advisory")]),
  },
  { additionalProperties: false }
);
const TargetSchema = Type.Union([
  TextSchema({ minBytes: 1, maxBytes: 32_768, multiline: true }),
  Type.Array(StatementSchema, { minItems: 1, maxItems: MAX_REQUEST_ITEMS }),
]);

const AssessmentRequestProperties = {
  schema_version: Type.Literal(1),
  disposition_semantics: Type.Optional(DispositionSemanticsV2Schema),
  assessment_purpose: TextSchema({ minBytes: 1, maxBytes: 16_384, multiline: true }),
  target: TargetSchema,
  criteria: Type.Array(CriterionSchema, { minItems: 1, maxItems: MAX_REQUEST_ITEMS }),
  supplied_evidence: Type.Array(SuppliedEvidenceSchema, { maxItems: MAX_REQUEST_ITEMS }),
  hard_constraints: Type.Array(StatementSchema, { maxItems: MAX_REQUEST_ITEMS }),
  non_goals: Type.Array(StatementSchema, { maxItems: MAX_REQUEST_ITEMS }),
  known_uncertainties: Type.Array(StatementSchema, { maxItems: MAX_REQUEST_ITEMS }),
};

export const AssessmentRequestSchema = Type.Object(AssessmentRequestProperties, {
  additionalProperties: false,
});
export type AssessmentRequest = Readonly<Static<typeof AssessmentRequestSchema>>;

export const AssessmentRequestConstraintsSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    disposition_semantics: AssessmentRequestSchema.properties.disposition_semantics,
    target: AssessmentRequestSchema.properties.target,
    criteria: AssessmentRequestSchema.properties.criteria,
    supplied_evidence: AssessmentRequestSchema.properties.supplied_evidence,
    hard_constraints: AssessmentRequestSchema.properties.hard_constraints,
    non_goals: AssessmentRequestSchema.properties.non_goals,
    known_uncertainties: AssessmentRequestSchema.properties.known_uncertainties,
  },
  { additionalProperties: false }
);
export type AssessmentRequestConstraints = Readonly<
  Static<typeof AssessmentRequestConstraintsSchema>
>;

const RequestIndexSchema = Type.Integer({ minimum: 0, maximum: MAX_REQUEST_ITEMS - 1 });
const RequestIndexesSchema = Type.Array(RequestIndexSchema, {
  maxItems: MAX_REQUEST_ITEMS,
  uniqueItems: true,
});
const RequiredRequestIndexesSchema = Type.Array(RequestIndexSchema, {
  minItems: 1,
  maxItems: MAX_REQUEST_ITEMS,
  uniqueItems: true,
});

const CriterionOutcomeSchema = Type.Object(
  {
    criterion_index: RequestIndexSchema,
    verdict: Type.Union([
      Type.Literal("met"),
      Type.Literal("partially_met"),
      Type.Literal("not_met"),
      Type.Literal("not_assessable"),
    ]),
    supporting_evidence_indexes: RequestIndexesSchema,
    contradicting_evidence_indexes: RequestIndexesSchema,
    rationale: TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }),
  },
  { additionalProperties: false }
);

const StrengthSchema = Type.Object(
  {
    statement: TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }),
    criterion_indexes: RequiredRequestIndexesSchema,
    evidence_indexes: RequestIndexesSchema,
  },
  { additionalProperties: false }
);
const GapSchema = Type.Object(
  {
    statement: TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }),
    criterion_indexes: RequiredRequestIndexesSchema,
    evidence_indexes: RequestIndexesSchema,
    severity: Type.Union([Type.Literal("major"), Type.Literal("minor")]),
  },
  { additionalProperties: false }
);
const ImprovementSuggestionSchema = Type.Object(
  {
    suggestion: TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }),
    criterion_indexes: RequiredRequestIndexesSchema,
  },
  { additionalProperties: false }
);

const RequestCoverageSchema = Type.Object(
  {
    assessment_purpose_covered: Type.Literal(true),
    target_statement_indexes: RequiredRequestIndexesSchema,
    criterion_indexes: RequiredRequestIndexesSchema,
    supplied_evidence_indexes: RequestIndexesSchema,
    hard_constraint_indexes: RequestIndexesSchema,
    non_goal_indexes: RequestIndexesSchema,
    known_uncertainty_indexes: RequestIndexesSchema,
  },
  { additionalProperties: false }
);

const LegacyDispositions = [
  Type.Literal("meets"),
  Type.Literal("partially_meets"),
  Type.Literal("does_not_meet"),
  Type.Literal("inconclusive"),
  Type.Literal("not_applicable"),
] as const;
const LegacyDispositionProperties = { disposition: Type.Union([...LegacyDispositions]) };
const OptInDispositionProperties = {
  disposition_semantics: DispositionSemanticsV2Schema,
  disposition: Type.Union([
    ...LegacyDispositions,
    Type.Literal("meets_requirements_with_major_advisory_gaps"),
    Type.Literal("advisory_only"),
  ]),
};

const AssessmentCoreProperties = {
  criterion_outcomes: Type.Array(CriterionOutcomeSchema, {
    minItems: 1,
    maxItems: MAX_REQUEST_ITEMS,
  }),
  summary: TextSchema({ minBytes: 1, maxBytes: 16_384, multiline: true }),
  strengths: Type.Array(StrengthSchema, { maxItems: MAX_ASSESSMENT_ITEMS }),
  gaps: Type.Array(GapSchema, { maxItems: MAX_ASSESSMENT_ITEMS }),
  improvement_suggestions: Type.Array(ImprovementSuggestionSchema, {
    maxItems: MAX_ASSESSMENT_ITEMS,
  }),
  assumptions: Type.Array(TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }), {
    maxItems: MAX_ASSESSMENT_ITEMS,
    uniqueItems: true,
  }),
  uncertainties: Type.Array(TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }), {
    maxItems: MAX_ASSESSMENT_ITEMS,
    uniqueItems: true,
  }),
  request_coverage: RequestCoverageSchema,
  confidence: ConfidenceSchema,
};

export type AssessmentDraftFailureClass =
  | "FRAMING_INVALID"
  | "JSON_INVALID"
  | "SCHEMA_INVALID"
  | "SEMANTIC_INVALID"
  | "LINEAGE_INVALID";

export class AssessmentDraftValidationError extends Error {
  constructor(
    readonly failureClass: AssessmentDraftFailureClass,
    readonly issues: readonly string[]
  ) {
    super(`${failureClass}: ${issues.join("; ")}`);
    this.name = "AssessmentDraftValidationError";
  }
}

const AssessmentRoutingSummarySchema = Type.Object(
  { confidence: ConfidenceSchema, complete: Type.Literal(true) },
  { additionalProperties: false }
);
export type AssessmentRoutingSummary = Readonly<Static<typeof AssessmentRoutingSummarySchema>>;

const TargetStatementLineageSchema = Type.Object(
  { target_statement_index: RequestIndexSchema, statement_sha256: Sha256Schema },
  { additionalProperties: false }
);
const CriterionLineageSchema = Type.Object(
  {
    criterion_index: RequestIndexSchema,
    statement_sha256: Sha256Schema,
    importance: Type.Union([Type.Literal("required"), Type.Literal("advisory")]),
  },
  { additionalProperties: false }
);
const SuppliedEvidenceLineageSchema = Type.Object(
  {
    evidence_index: RequestIndexSchema,
    statement_sha256: Sha256Schema,
    source_label: Type.Union([Type.String({ minLength: 1, maxLength: 512 }), Type.Null()]),
  },
  { additionalProperties: false }
);

const AssessmentSourceLineagePreimageSchema = Type.Object(
  {
    request_artifact_id: ArtifactIdSchema,
    request_artifact_sha256: Sha256Schema,
    analysis_artifact_id: ArtifactIdSchema,
    analysis_artifact_sha256: Sha256Schema,
    draft_artifact_id: ArtifactIdSchema,
    draft_artifact_sha256: Sha256Schema,
    draft_sha256: Sha256Schema,
    target_statements: Type.Array(TargetStatementLineageSchema, {
      minItems: 1,
      maxItems: MAX_REQUEST_ITEMS,
    }),
    criteria: Type.Array(CriterionLineageSchema, {
      minItems: 1,
      maxItems: MAX_REQUEST_ITEMS,
    }),
    supplied_evidence: Type.Array(SuppliedEvidenceLineageSchema, {
      maxItems: MAX_REQUEST_ITEMS,
    }),
  },
  { additionalProperties: false }
);
export type AssessmentSourceLineagePreimage = Readonly<
  Static<typeof AssessmentSourceLineagePreimageSchema>
>;

export const AssessmentSourceLineageSchema = Type.Object(
  { ...AssessmentSourceLineagePreimageSchema.properties, lineage_sha256: Sha256Schema },
  { additionalProperties: false }
);
export type AssessmentSourceLineage = Readonly<Static<typeof AssessmentSourceLineageSchema>>;

function validateText(value: string, label: string, maxBytes: number, multiline = true): void {
  assertText(value, label, {
    minBytes: 1,
    maxBytes,
    multiline,
    trimmedNonEmpty: true,
  });
}

function sanitizeIssues(issues: readonly string[]): readonly string[] {
  return [
    ...new Set(
      issues.map((issue) =>
        issue.replaceAll("\r", " ").replaceAll("\n", " ").replaceAll("\0", " ").trim().slice(0, 512)
      )
    ),
  ].filter((issue) => issue.length > 0);
}

function range(length: number): number[] {
  return Array.from({ length }, (_unused, index) => index);
}

function sameNumbers(left: readonly number[], right: readonly number[]): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

function assertCanonicalIndexes(values: readonly number[], length: number, label: string): void {
  if (
    new Set(values).size !== values.length ||
    values.some((value) => !Number.isSafeInteger(value) || value < 0 || value >= length) ||
    !sameNumbers(
      values,
      [...values].sort((left, right) => left - right)
    )
  ) {
    throw new SkillSchemaValidationError(label, [
      `indexes must be unique, ascending, and within 0..${Math.max(0, length - 1)}`,
    ]);
  }
}

function targetStatements(request: AssessmentRequest): readonly string[] {
  return typeof request.target === "string"
    ? [request.target]
    : request.target.map((item) => item.statement);
}

function validateRequestContent(request: AssessmentRequest): void {
  validateText(request.assessment_purpose, "AssessmentRequest.assessment_purpose", 16_384);
  for (const target of targetStatements(request)) {
    validateText(target, "AssessmentRequest target statement", 32_768);
  }
  for (const criterion of request.criteria) {
    validateText(criterion.statement, "AssessmentRequest criterion", 8_192);
  }
  for (const evidence of request.supplied_evidence) {
    validateText(evidence.statement, "AssessmentRequest supplied evidence", 16_384);
    if (evidence.source_label !== undefined) {
      validateText(evidence.source_label, "AssessmentRequest source label", 512, false);
    }
  }
  for (const group of [request.hard_constraints, request.non_goals, request.known_uncertainties]) {
    for (const item of group) {
      validateText(item.statement, "AssessmentRequest statement", 8_192);
    }
  }
}

export function validateAssessmentRequest(value: unknown): AssessmentRequest {
  const request = validateSkillSchema(AssessmentRequestSchema, value, "AssessmentRequest");
  validateRequestContent(request);
  return request;
}

export function canonicalizeAssessmentRequest(input: {
  readonly goal: string;
  readonly constraints: unknown;
}): AssessmentRequest {
  validateText(input.goal, "AssessmentRequest goal", 16_384);
  const constraints = validateSkillSchema(
    AssessmentRequestConstraintsSchema,
    input.constraints,
    "AssessmentRequest start constraints"
  );
  return validateAssessmentRequest({
    ...constraints,
    assessment_purpose: input.goal,
  });
}

export function assessmentRequestConstraints(requestValue: unknown): AssessmentRequestConstraints {
  const { assessment_purpose: _purpose, ...constraints } = validateAssessmentRequest(requestValue);
  return constraints;
}

export function assessmentRequestSha256(value: unknown): string {
  return sha256(canonicalJson(validateAssessmentRequest(value)));
}

function optInDispositionIssues(
  draft: OptInAssessmentDraft,
  request: AssessmentRequest
): readonly string[] {
  const outcomes = draft.criterion_outcomes;
  const hasUnknown = outcomes.some((outcome) => outcome.verdict === "not_assessable");
  if (hasUnknown && draft.uncertainties.length === 0) {
    return ["not_assessable requires explicit uncertainty"];
  }
  if (draft.disposition === "not_applicable") {
    // The verifier checks genuine inapplicability, which index and verdict shape cannot prove.
    return outcomes.every((outcome) => outcome.verdict === "not_assessable") &&
      draft.strengths.length === 0
      ? []
      : ["not_applicable requires every criterion not_assessable and no strengths"];
  }
  const required = outcomes.filter(
    (outcome) => request.criteria[outcome.criterion_index]?.importance === "required"
  );
  let expected: OptInAssessmentDraft["disposition"];
  if (required.length === 0) {
    expected = hasUnknown ? "inconclusive" : "advisory_only";
  } else if (required.some((outcome) => outcome.verdict === "not_met")) {
    expected = "does_not_meet";
  } else if (required.some((outcome) => outcome.verdict === "not_assessable")) {
    expected = "inconclusive";
  } else if (required.some((outcome) => outcome.verdict === "partially_met")) {
    expected = "partially_meets";
  } else {
    const majorGaps = draft.gaps.filter((gap) => gap.severity === "major");
    if (
      majorGaps.some((gap) =>
        gap.criterion_indexes.some((index) => request.criteria[index]?.importance !== "advisory")
      )
    ) {
      return [
        "all required met conflicts with a major gap not linked exclusively to advisory criteria",
      ];
    }
    expected = majorGaps.length === 0 ? "meets" : "meets_requirements_with_major_advisory_gaps";
  }
  return draft.disposition === expected
    ? []
    : [`disposition must be ${expected} for this request and its outcomes/gaps`];
}

function draftSemanticIssues(
  draft: AssessmentDraft,
  request: AssessmentRequest
): readonly string[] {
  const issues: string[] = [];
  const criterionCount = request.criteria.length;
  const evidenceCount = request.supplied_evidence.length;
  const outcomeIndexes = draft.criterion_outcomes.map((outcome) => outcome.criterion_index);
  if (!sameNumbers(outcomeIndexes, range(criterionCount))) {
    issues.push(
      "criterion_outcomes must contain every exact criterion index once in ascending order"
    );
  }
  for (const outcome of draft.criterion_outcomes) {
    try {
      assertCanonicalIndexes(
        outcome.supporting_evidence_indexes,
        evidenceCount,
        "supporting evidence indexes"
      );
      assertCanonicalIndexes(
        outcome.contradicting_evidence_indexes,
        evidenceCount,
        "contradicting evidence indexes"
      );
      const contradicting = new Set(outcome.contradicting_evidence_indexes);
      if (outcome.supporting_evidence_indexes.some((index) => contradicting.has(index))) {
        issues.push(`criterion ${outcome.criterion_index} evidence indexes overlap`);
      }
    } catch (error) {
      issues.push(
        error instanceof Error ? error.message : "criterion evidence indexes are invalid"
      );
    }
  }
  for (const [label, entries] of [
    ["strength", draft.strengths],
    ["gap", draft.gaps],
  ] as const) {
    for (const entry of entries) {
      try {
        assertCanonicalIndexes(
          entry.criterion_indexes,
          criterionCount,
          `${label} criterion indexes`
        );
        assertCanonicalIndexes(entry.evidence_indexes, evidenceCount, `${label} evidence indexes`);
      } catch (error) {
        issues.push(error instanceof Error ? error.message : `${label} indexes are invalid`);
      }
    }
  }
  for (const improvement of draft.improvement_suggestions) {
    try {
      assertCanonicalIndexes(
        improvement.criterion_indexes,
        criterionCount,
        "improvement criterion indexes"
      );
    } catch (error) {
      issues.push(error instanceof Error ? error.message : "improvement indexes are invalid");
    }
  }
  const coverage = draft.request_coverage;
  const coverageChecks = [
    [
      coverage.target_statement_indexes,
      targetStatements(request).length,
      "target_statement_indexes",
    ],
    [coverage.criterion_indexes, request.criteria.length, "criterion_indexes"],
    [
      coverage.supplied_evidence_indexes,
      request.supplied_evidence.length,
      "supplied_evidence_indexes",
    ],
    [coverage.hard_constraint_indexes, request.hard_constraints.length, "hard_constraint_indexes"],
    [coverage.non_goal_indexes, request.non_goals.length, "non_goal_indexes"],
    [
      coverage.known_uncertainty_indexes,
      request.known_uncertainties.length,
      "known_uncertainty_indexes",
    ],
  ] as const;
  for (const [actual, length, label] of coverageChecks) {
    if (!sameNumbers(actual, range(length))) {
      issues.push(`request_coverage.${label} must equal the complete exact request index set`);
    }
  }

  if ("disposition_semantics" in draft) {
    if (draft.disposition_semantics !== request.disposition_semantics) {
      issues.push("AssessmentDraft disposition_semantics must match the admitted request");
    }
    return sanitizeIssues([...issues, ...optInDispositionIssues(draft, request)]);
  }
  if (request.disposition_semantics !== undefined) {
    issues.push("AssessmentDraft disposition_semantics must match the admitted request");
  }

  // Preserve all unmarked artifact relations, including historical all-advisory behavior.
  const requiredOutcomes = request.criteria.flatMap((criterion, index) => {
    const outcome = draft.criterion_outcomes[index];
    return criterion.importance === "required" && outcome !== undefined ? [outcome] : [];
  });
  const requiredNotMet = requiredOutcomes.some((outcome) => outcome.verdict === "not_met");
  const requiredNotAssessable = requiredOutcomes.some(
    (outcome) => outcome.verdict === "not_assessable"
  );
  const requiredPartiallyMet = requiredOutcomes.some(
    (outcome) => outcome.verdict === "partially_met"
  );
  const allRequiredMet = requiredOutcomes.every((outcome) => outcome.verdict === "met");
  const majorGap = draft.gaps.some((gap) => gap.severity === "major");

  switch (draft.disposition) {
    case "meets":
      if (!allRequiredMet || majorGap) {
        issues.push("meets requires every required criterion met and no major gap");
      }
      break;
    case "does_not_meet":
      if (!requiredNotMet) {
        issues.push("does_not_meet requires at least one required criterion not_met");
      }
      break;
    case "partially_meets":
      if (
        requiredOutcomes.length === 0 ||
        requiredNotMet ||
        requiredNotAssessable ||
        !requiredPartiallyMet
      ) {
        issues.push(
          "partially_meets requires assessable partial required outcomes without required not_met or not_assessable"
        );
      }
      break;
    case "inconclusive":
      if (requiredNotMet || !requiredNotAssessable || draft.uncertainties.length === 0) {
        issues.push(
          "inconclusive requires a required not_assessable outcome, no decisive required not_met, and explicit uncertainty"
        );
      }
      break;
    case "not_applicable":
      if (
        draft.criterion_outcomes.some((outcome) => outcome.verdict !== "not_assessable") ||
        draft.uncertainties.length === 0 ||
        draft.strengths.length > 0
      ) {
        issues.push(
          "not_applicable requires every criterion not_assessable, explicit inapplicability uncertainty, and no strengths"
        );
      }
      break;
  }
  return sanitizeIssues(issues);
}

function parseExactSummary(value: string): AssessmentRoutingSummary | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return undefined;
  }
  try {
    const summary = validateSkillSchema(
      AssessmentRoutingSummarySchema,
      parsed,
      "Assessment routing summary"
    );
    // Compare the wire forms, not reserialized JSON: parsing alone collapses duplicate keys.
    return value === `{"confidence":"${summary.confidence}","complete":true}` ||
      value === `{"complete":true,"confidence":"${summary.confidence}"}`
      ? summary
      : undefined;
  } catch {
    return undefined;
  }
}

function targetLineage(request: AssessmentRequest) {
  return targetStatements(request).map((statement, target_statement_index) => ({
    target_statement_index,
    statement_sha256: sha256(statement),
  }));
}

function criterionLineage(request: AssessmentRequest) {
  return request.criteria.map((criterion, criterion_index) => ({
    criterion_index,
    statement_sha256: sha256(criterion.statement),
    importance: criterion.importance,
  }));
}

function suppliedEvidenceLineage(request: AssessmentRequest) {
  return request.supplied_evidence.map((evidence, evidence_index) => ({
    evidence_index,
    statement_sha256: sha256(evidence.statement),
    source_label: evidence.source_label ?? null,
  }));
}

export function assessmentSourceLineageSha256(value: unknown): string {
  return sha256(
    canonicalJson(
      validateSkillSchema(
        AssessmentSourceLineagePreimageSchema,
        value,
        "Assessment source lineage preimage"
      )
    )
  );
}

function assertDerived(value: string, prefix: string, body: unknown, label: string): void {
  if (value !== `${prefix}${sha256(canonicalJson(body))}`) {
    throw new SkillSchemaValidationError(label, ["derived ID does not match canonical body"]);
  }
}

const DraftProperties = { schema_version: Type.Literal(2), ...AssessmentCoreProperties };
const LegacyAssessmentDraftSchema = Type.Object(
  { ...DraftProperties, ...LegacyDispositionProperties },
  { additionalProperties: false }
);
const OptInAssessmentDraftSchema = Type.Object(
  { ...DraftProperties, ...OptInDispositionProperties },
  { additionalProperties: false }
);
export const AssessmentDraftSchema = Type.Union([
  LegacyAssessmentDraftSchema,
  OptInAssessmentDraftSchema,
]);
export type AssessmentDraft = Readonly<Static<typeof AssessmentDraftSchema>>;
type OptInAssessmentDraft = Readonly<Static<typeof OptInAssessmentDraftSchema>>;

const AssessmentProperties = {
  schema_id: Type.Literal(PRODUCT_IDENTITY.assessment.schema_id),
  schema_version: Type.Literal(PRODUCT_IDENTITY.assessment.schema_version),
  ...AssessmentCoreProperties,
  request: AssessmentRequestSchema,
  request_sha256: Sha256Schema,
  source_lineage: AssessmentSourceLineageSchema,
  effect_evidence: EffectEvidenceGraphV1Schema,
};
export const AssessmentSchema = Type.Union([
  Type.Object(
    { ...AssessmentProperties, ...LegacyDispositionProperties },
    { additionalProperties: false }
  ),
  Type.Object(
    { ...AssessmentProperties, ...OptInDispositionProperties },
    { additionalProperties: false }
  ),
]);
export type Assessment = Readonly<Static<typeof AssessmentSchema>>;

export const AssessmentValidityReceiptSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.assessment-validity-receipt.v2"),
    schema_version: Type.Literal(2),
    receipt_id: Type.String({ pattern: "^asvr_[a-f0-9]{64}$" }),
    run_id: OpaqueIdSchema,
    verdict: Type.Literal("PASS"),
    reviewer: Type.Literal("vera"),
    request_ref: ArtifactRefSchema,
    analysis_ref: ArtifactRefSchema,
    draft_ref: ArtifactRefSchema,
    assessment_ref: ArtifactRefSchema,
    vera_report_ref: ArtifactRefSchema,
    execution_receipt_id: OpaqueIdSchema,
    execution_result_sha256: Sha256Schema,
    created_at: Rfc3339UtcSchema,
    effect_evidence: EffectEvidenceGraphV1Schema,
    minted_by: Type.Literal("host:assessment-validity-authority"),
  },
  { additionalProperties: false }
);
export type AssessmentValidityReceipt = Readonly<Static<typeof AssessmentValidityReceiptSchema>>;

const ASSESSMENT_INTEGRITY_CHECKS = [
  "canonical_assessment",
  "exact_criterion_coverage",
  "exact_evidence_indexes",
  "disposition_invariants",
  "exact_source_lineage",
  "latest_vera_pass",
  "signed_worker_evidence",
  "current_product_receipt",
  "effect_evidence_consistency",
] as const;

export const AssessmentProductIntegritySchema = Type.Object(
  {
    schema_id: Type.Literal("penny.assessment-product-integrity.v2"),
    schema_version: Type.Literal(2),
    integrity_id: Type.String({ pattern: "^asir_[a-f0-9]{64}$" }),
    status: Type.Literal("PASS"),
    request_ref: ArtifactRefSchema,
    analysis_ref: ArtifactRefSchema,
    draft_ref: ArtifactRefSchema,
    assessment_ref: ArtifactRefSchema,
    vera_report_ref: ArtifactRefSchema,
    validity_receipt_ref: ArtifactRefSchema,
    execution_receipt_ids: Type.Array(OpaqueIdSchema, {
      minItems: 3,
      maxItems: 12,
      uniqueItems: true,
    }),
    checks: Type.Array(
      Type.Union([
        Type.Literal("canonical_assessment"),
        Type.Literal("exact_criterion_coverage"),
        Type.Literal("exact_evidence_indexes"),
        Type.Literal("disposition_invariants"),
        Type.Literal("exact_source_lineage"),
        Type.Literal("latest_vera_pass"),
        Type.Literal("signed_worker_evidence"),
        Type.Literal("current_product_receipt"),
        Type.Literal("effect_evidence_consistency"),
      ]),
      { minItems: 9, maxItems: 9, uniqueItems: true }
    ),
    product_effect_evidence_sha256: Sha256Schema,
    effect_evidence: EffectEvidenceGraphV1Schema,
  },
  { additionalProperties: false }
);
export type AssessmentProductIntegrity = Readonly<Static<typeof AssessmentProductIntegritySchema>>;

export const AssessmentProductEnvelopeSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.assessment-product-envelope.v2"),
    schema_version: Type.Literal(2),
    envelope_id: Type.String({ pattern: "^asenv_[a-f0-9]{64}$" }),
    run_id: OpaqueIdSchema,
    status: Type.Literal("complete"),
    request_ref: ArtifactRefSchema,
    analysis_ref: ArtifactRefSchema,
    draft_ref: ArtifactRefSchema,
    assessment_ref: ArtifactRefSchema,
    vera_report_ref: ArtifactRefSchema,
    validity_receipt_ref: ArtifactRefSchema,
    integrity_ref: ArtifactRefSchema,
    effect_evidence: EffectEvidenceGraphV1Schema,
  },
  { additionalProperties: false }
);
export type AssessmentProductEnvelope = Readonly<Static<typeof AssessmentProductEnvelopeSchema>>;

export function validateAssessmentDraft(
  value: unknown,
  input: { readonly request: unknown }
): AssessmentDraft {
  const request = validateAssessmentRequest(input.request);
  let draft: AssessmentDraft;
  try {
    draft = validateSkillSchema(AssessmentDraftSchema, value, "AssessmentDraft");
    validateText(draft.summary, "AssessmentDraft.summary", 16_384);
    for (const outcome of draft.criterion_outcomes) {
      validateText(outcome.rationale, "AssessmentDraft criterion rationale", 8_192);
    }
    for (const strength of draft.strengths) {
      validateText(strength.statement, "AssessmentDraft strength", 8_192);
    }
    for (const gap of draft.gaps) validateText(gap.statement, "AssessmentDraft gap", 8_192);
    for (const improvement of draft.improvement_suggestions) {
      validateText(improvement.suggestion, "AssessmentDraft improvement", 8_192);
    }
    for (const statement of [...draft.assumptions, ...draft.uncertainties]) {
      validateText(statement, "AssessmentDraft assumption or uncertainty", 8_192);
    }
  } catch (error) {
    const issues =
      error instanceof SkillSchemaValidationError
        ? sanitizeIssues(error.issues)
        : sanitizeIssues([
            error instanceof Error ? error.message : "closed schema validation failed",
          ]);
    throw new AssessmentDraftValidationError("SCHEMA_INVALID", issues);
  }
  const issues = draftSemanticIssues(draft, request);
  if (issues.length > 0) throw new AssessmentDraftValidationError("SEMANTIC_INVALID", issues);
  return draft;
}

export function parsePersistedAssessmentDraft(
  bytes: Uint8Array,
  input: { readonly request: unknown }
): { readonly draft: AssessmentDraft; readonly summary: AssessmentRoutingSummary } {
  const body = Buffer.from(bytes);
  if (body.length === 0 || body.length > MAX_PERSISTED_ASSESSMENT_DRAFT_BYTES) {
    throw new AssessmentDraftValidationError("FRAMING_INVALID", [
      `AssessmentDraft output must be 1..${MAX_PERSISTED_ASSESSMENT_DRAFT_BYTES} bytes`,
    ]);
  }
  if ((body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) || body.includes(0)) {
    throw new AssessmentDraftValidationError("FRAMING_INVALID", [
      "AssessmentDraft forbids BOM and NUL",
    ]);
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
  } catch {
    throw new AssessmentDraftValidationError("FRAMING_INVALID", [
      "AssessmentDraft is not strict UTF-8",
    ]);
  }
  if (text.includes("\ufeff") || text.includes("\r")) {
    throw new AssessmentDraftValidationError("FRAMING_INVALID", [
      "AssessmentDraft forbids BOM and CR",
    ]);
  }
  const framed = text.endsWith("\n") ? text.slice(0, -1) : text;
  const lines = framed.split("\n");
  if (
    framed.endsWith("\n") ||
    lines.length !== 2 ||
    !lines[0]?.startsWith(DRAFT_PREFIX) ||
    !lines[1]?.startsWith(SUMMARY_PREFIX) ||
    // Prefixes and JSON validation reject outer fences; backticks in strings are content.
    lines.some((line) => line.trim() !== line)
  ) {
    throw new AssessmentDraftValidationError("FRAMING_INVALID", [
      "AssessmentDraft requires exactly one unwrapped draft line and one compact SUMMARY line",
    ]);
  }
  const draftText = lines[0].slice(DRAFT_PREFIX.length);
  const summary = parseExactSummary(lines[1].slice(SUMMARY_PREFIX.length));
  if (draftText.length === 0 || summary === undefined) {
    throw new AssessmentDraftValidationError("FRAMING_INVALID", [
      "AssessmentDraft draft or SUMMARY framing is invalid",
    ]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(draftText);
  } catch {
    throw new AssessmentDraftValidationError("JSON_INVALID", ["AssessmentDraft is not JSON"]);
  }
  const draft = validateAssessmentDraft(parsed, input);
  if (canonicalJson(draft) !== draftText) {
    throw new AssessmentDraftValidationError("FRAMING_INVALID", [
      "AssessmentDraft must be canonical JSON",
    ]);
  }
  if (draft.confidence !== summary.confidence) {
    throw new AssessmentDraftValidationError("SEMANTIC_INVALID", [
      "AssessmentDraft confidence must equal SUMMARY confidence",
    ]);
  }
  return { draft, summary };
}

export function assessmentDraftPromptContract(): string {
  return canonicalJson({
    schema: LegacyAssessmentDraftSchema,
    opt_in: {
      when: `Only if the exact admitted request has disposition_semantics=${ASSESSMENT_DISPOSITION_SEMANTICS_V2}; otherwise use the legacy schema and dispositions.`,
      replace_draft_fields: OptInDispositionProperties,
      dispositions: {
        required_precedence:
          "With required criteria: does_not_meet for any required not_met; otherwise inconclusive for any required not_assessable; otherwise partially_meets for any required partially_met.",
        meets: "At least one required criterion, all required met, and no major gap.",
        meets_requirements_with_major_advisory_gaps:
          "At least one required criterion, all required met, and at least one major gap, all major gaps linked exclusively to advisory criteria. State required-only success AND the major advisory caveat in the summary.",
        advisory_only:
          "No required criteria and every advisory criterion assessable (any combination of met, partially_met, and not_met). Say there were no required criteria; report the actual advisory results and any major gaps in the summary, not a pass.",
        inconclusive:
          "With no required criteria, any not_assessable criterion means inconclusive unless genuinely not applicable. Retain known advisory outcomes and state why the unknowns are unknown.",
        not_applicable:
          "Only for genuinely inapplicable assessment, not missing evidence: all criteria not_assessable, explicit inapplicability uncertainty, and no strengths.",
      },
      uncertainty:
        "For any not_assessable outcome include explicit uncertainty, even when a decisive required failure or a qualified success determines the disposition.",
    },
    transport: {
      encoding: "strict UTF-8",
      maximum_output_bytes: MAX_PERSISTED_ASSESSMENT_DRAFT_BYTES,
      canonical_framing:
        "exactly ASSESSMENT_DRAFT:<canonical-single-line-JSON> then SUMMARY:<compact-JSON>",
      digest_and_id_authorship: "host only; the worker never calculates SHA-256 or IDs",
    },
    criterion_outcomes:
      "exactly one ascending outcome for every zero-based request criterion index; evidence indexes refer only to supplied_evidence",
    dispositions: {
      meets: "every required criterion met and no major gap",
      does_not_meet: "at least one required criterion not_met",
      partially_meets:
        "at least one required partially_met, all required assessable, and no required not_met",
      inconclusive:
        "at least one required not_assessable, no required not_met, and explicit uncertainty",
      not_applicable:
        "all criteria not_assessable because the target/criteria make assessment inapplicable, with explicit uncertainty and no strengths",
    },
    scoring: "numeric scores are forbidden",
    coverage: "every coverage array equals the complete ascending exact request index set",
    effect_evidence_authorship:
      "host only; the worker makes no absence, observation, prevention, or confinement claim",
  });
}

function assertAssessmentSealRefs(input: {
  readonly requestRef: ArtifactRef;
  readonly analysisRef: ArtifactRef;
  readonly draftRef: ArtifactRef;
}): void {
  const refs = [input.requestRef, input.analysisRef, input.draftRef];
  if (
    input.requestRef.kind !== "assessment-request" ||
    input.requestRef.phase !== "intake" ||
    input.requestRef.branch_id !== null ||
    input.requestRef.producer !== "host:request-admission" ||
    input.analysisRef.kind !== "agent-output" ||
    input.analysisRef.phase !== "analyzing_assessment" ||
    input.analysisRef.branch_id !== null ||
    input.analysisRef.producer !== "agent:annie" ||
    input.draftRef.kind !== "assessment-draft" ||
    input.draftRef.phase !== "authoring_assessment" ||
    input.draftRef.branch_id !== null ||
    input.draftRef.producer !== "agent:carren" ||
    input.draftRef.content_schema?.schema_id !== "penny.assessment-draft.v2" ||
    input.draftRef.content_schema.schema_version !== 2 ||
    new Set(refs.map((ref) => ref.artifact_id)).size !== refs.length ||
    new Set(refs.map((ref) => ref.run_id)).size !== 1
  ) {
    throw new Error("Assessment sealing refs have invalid, stale, or cross-run roles");
  }
}

export function sealAssessmentDraft(input: {
  readonly request: unknown;
  readonly draft: unknown;
  readonly requestRef: ArtifactRef;
  readonly analysisRef: ArtifactRef;
  readonly draftRef: ArtifactRef;
  readonly effectEvidence: unknown;
}): Assessment {
  const request = validateAssessmentRequest(input.request);
  const draft = validateAssessmentDraft(input.draft, { request });
  assertAssessmentSealRefs(input);
  const effectEvidence = validateEffectEvidenceGraph(input.effectEvidence);
  if (effectEvidence.run_id !== input.requestRef.run_id) {
    throw new Error("Assessment effect evidence run disagrees");
  }
  const lineage: AssessmentSourceLineagePreimage = {
    request_artifact_id: input.requestRef.artifact_id,
    request_artifact_sha256: input.requestRef.content_digest,
    analysis_artifact_id: input.analysisRef.artifact_id,
    analysis_artifact_sha256: input.analysisRef.content_digest,
    draft_artifact_id: input.draftRef.artifact_id,
    draft_artifact_sha256: input.draftRef.content_digest,
    draft_sha256: sha256(canonicalJson(draft)),
    target_statements: targetLineage(request),
    criteria: criterionLineage(request),
    supplied_evidence: suppliedEvidenceLineage(request),
  };
  return validateAssessment({
    schema_id: PRODUCT_IDENTITY.assessment.schema_id,
    ...draft,
    request,
    request_sha256: assessmentRequestSha256(request),
    source_lineage: { ...lineage, lineage_sha256: assessmentSourceLineageSha256(lineage) },
    effect_evidence: effectEvidence,
  });
}

function projectDraftUnchecked(assessment: Assessment): AssessmentDraft {
  const core = {
    schema_version: 2 as const,
    criterion_outcomes: assessment.criterion_outcomes,
    summary: assessment.summary,
    strengths: assessment.strengths,
    gaps: assessment.gaps,
    improvement_suggestions: assessment.improvement_suggestions,
    assumptions: assessment.assumptions,
    uncertainties: assessment.uncertainties,
    request_coverage: assessment.request_coverage,
    confidence: assessment.confidence,
  };
  if ("disposition_semantics" in assessment) {
    return {
      ...core,
      disposition_semantics: assessment.disposition_semantics,
      disposition: assessment.disposition,
    };
  }
  return { ...core, disposition: assessment.disposition };
}

export function validateAssessment(value: unknown): Assessment {
  const assessment = validateSkillSchema(AssessmentSchema, value, "Assessment");
  const request = validateAssessmentRequest(assessment.request);
  if (assessment.request_sha256 !== assessmentRequestSha256(request)) {
    throw new Error("Assessment request digest drifted");
  }
  const draft = validateAssessmentDraft(projectDraftUnchecked(assessment), { request });
  const lineage: AssessmentSourceLineagePreimage = {
    request_artifact_id: assessment.source_lineage.request_artifact_id,
    request_artifact_sha256: assessment.source_lineage.request_artifact_sha256,
    analysis_artifact_id: assessment.source_lineage.analysis_artifact_id,
    analysis_artifact_sha256: assessment.source_lineage.analysis_artifact_sha256,
    draft_artifact_id: assessment.source_lineage.draft_artifact_id,
    draft_artifact_sha256: assessment.source_lineage.draft_artifact_sha256,
    draft_sha256: assessment.source_lineage.draft_sha256,
    target_statements: assessment.source_lineage.target_statements,
    criteria: assessment.source_lineage.criteria,
    supplied_evidence: assessment.source_lineage.supplied_evidence,
  };
  if (assessment.source_lineage.lineage_sha256 !== assessmentSourceLineageSha256(lineage)) {
    throw new Error("Assessment source lineage digest drifted");
  }
  assertUnique(
    [lineage.request_artifact_id, lineage.analysis_artifact_id, lineage.draft_artifact_id],
    "Assessment source lineage artifact IDs"
  );
  if (
    lineage.draft_sha256 !== sha256(canonicalJson(draft)) ||
    canonicalJson(lineage.target_statements) !== canonicalJson(targetLineage(request)) ||
    canonicalJson(lineage.criteria) !== canonicalJson(criterionLineage(request)) ||
    canonicalJson(lineage.supplied_evidence) !== canonicalJson(suppliedEvidenceLineage(request))
  ) {
    throw new Error("Assessment draft, target, criterion, or supplied-evidence lineage drifted");
  }
  validateEffectEvidenceGraph(assessment.effect_evidence, {
    runId: assessment.effect_evidence.run_id,
    phases: ASSESS_EFFECT_PHASES,
  });
  return assessment;
}

export function assertAssessmentLineage(input: {
  readonly assessment: unknown;
  readonly request: unknown;
  readonly draft: unknown;
  readonly requestRef: ArtifactRef;
  readonly analysisRef: ArtifactRef;
  readonly draftRef: ArtifactRef;
  readonly effectEvidence: unknown;
}): Assessment {
  const expected = sealAssessmentDraft(input);
  const assessment = validateAssessment(input.assessment);
  if (canonicalJson(assessment) !== canonicalJson(expected)) {
    throw new Error(
      "Assessment exact request, analysis, draft, source, or effect lineage diverged"
    );
  }
  return assessment;
}

export function validateCanonicalAssessmentBytes(bytes: Uint8Array, ref: ArtifactRef): Assessment {
  const body = Buffer.from(bytes);
  if (
    ref.kind !== "semantic-core" ||
    ref.phase !== "sealing_assessment" ||
    ref.branch_id !== null ||
    ref.producer !== "host:assessment-sealer" ||
    ref.media_type !== "application/json" ||
    ref.content_schema?.schema_id !== PRODUCT_IDENTITY.assessment.schema_id ||
    ref.content_schema.schema_version !== PRODUCT_IDENTITY.assessment.schema_version ||
    ref.byte_length !== body.length ||
    ref.content_digest !== sha256(body) ||
    ref.store_ref !== `artifact://sha256/${ref.content_digest}`
  ) {
    throw new Error("Assessment ref is stale or has the wrong semantic identity");
  }
  let value: unknown;
  try {
    value = JSON.parse(body.toString("utf8"));
  } catch {
    throw new Error("Assessment artifact is not JSON");
  }
  const assessment = validateAssessment(value);
  if (!body.equals(Buffer.from(canonicalJson(assessment), "utf8"))) {
    throw new Error("Assessment artifact bytes are not canonical JSON");
  }
  return assessment;
}

function assertCurrentSubjectRefs(input: {
  readonly runId: string;
  readonly requestRef: ArtifactRef;
  readonly analysisRef: ArtifactRef;
  readonly draftRef: ArtifactRef;
  readonly assessmentRef: ArtifactRef;
}): void {
  const refs = [input.requestRef, input.analysisRef, input.draftRef, input.assessmentRef];
  if (
    refs.some((ref) => ref.run_id !== input.runId || ref.branch_id !== null) ||
    input.requestRef.kind !== "assessment-request" ||
    input.requestRef.phase !== "intake" ||
    input.requestRef.producer !== "host:request-admission" ||
    input.analysisRef.kind !== "agent-output" ||
    input.analysisRef.phase !== "analyzing_assessment" ||
    input.analysisRef.producer !== "agent:annie" ||
    input.draftRef.kind !== "assessment-draft" ||
    input.draftRef.phase !== "authoring_assessment" ||
    input.draftRef.producer !== "agent:carren" ||
    input.draftRef.content_schema?.schema_id !== "penny.assessment-draft.v2" ||
    input.draftRef.content_schema.schema_version !== 2 ||
    input.assessmentRef.kind !== "semantic-core" ||
    input.assessmentRef.phase !== "sealing_assessment" ||
    input.assessmentRef.producer !== "host:assessment-sealer" ||
    input.assessmentRef.content_schema?.schema_id !== PRODUCT_IDENTITY.assessment.schema_id ||
    input.assessmentRef.content_schema.schema_version !==
      PRODUCT_IDENTITY.assessment.schema_version ||
    new Set(refs.map((ref) => ref.artifact_id)).size !== refs.length
  ) {
    throw new Error("Assessment current-product subject refs disagree");
  }
}

export function assessmentValidityReceiptId(
  body: Omit<AssessmentValidityReceipt, "receipt_id">
): `asvr_${string}` {
  return `asvr_${sha256(canonicalJson(body))}`;
}

export function validateAssessmentValidityReceipt(value: unknown): AssessmentValidityReceipt {
  const receipt = validateSkillSchema(
    AssessmentValidityReceiptSchema,
    value,
    "AssessmentValidityReceipt"
  );
  assertOpaqueId(receipt.run_id, "AssessmentValidityReceipt.run_id");
  assertRfc3339Utc(receipt.created_at, "AssessmentValidityReceipt.created_at");
  assertCurrentSubjectRefs({
    runId: receipt.run_id,
    requestRef: receipt.request_ref,
    analysisRef: receipt.analysis_ref,
    draftRef: receipt.draft_ref,
    assessmentRef: receipt.assessment_ref,
  });
  if (
    receipt.vera_report_ref.run_id !== receipt.run_id ||
    receipt.vera_report_ref.kind !== "agent-output" ||
    receipt.vera_report_ref.phase !== "verifying_assessment" ||
    receipt.vera_report_ref.producer !== "agent:vera" ||
    receipt.vera_report_ref.branch_id !== null
  ) {
    throw new Error("AssessmentValidityReceipt Vera report role disagrees");
  }
  validateEffectEvidenceGraph(receipt.effect_evidence, {
    runId: receipt.run_id,
    phases: ASSESS_EFFECT_PHASES,
  });
  const { receipt_id: receiptId, ...body } = receipt;
  assertDerived(receiptId, "asvr_", body, "AssessmentValidityReceipt");
  return receipt;
}

export function assessmentProductIntegrityId(
  body: Omit<AssessmentProductIntegrity, "integrity_id">
): `asir_${string}` {
  return `asir_${sha256(canonicalJson(body))}`;
}

export function validateAssessmentProductIntegrity(value: unknown): AssessmentProductIntegrity {
  const integrity = validateSkillSchema(
    AssessmentProductIntegritySchema,
    value,
    "AssessmentProductIntegrity"
  );
  if (canonicalJson(integrity.checks) !== canonicalJson(ASSESSMENT_INTEGRITY_CHECKS)) {
    throw new Error("AssessmentProductIntegrity checks are incomplete or reordered");
  }
  const runId = integrity.assessment_ref.run_id;
  assertCurrentSubjectRefs({
    runId,
    requestRef: integrity.request_ref,
    analysisRef: integrity.analysis_ref,
    draftRef: integrity.draft_ref,
    assessmentRef: integrity.assessment_ref,
  });
  const refs = [
    integrity.request_ref,
    integrity.analysis_ref,
    integrity.draft_ref,
    integrity.assessment_ref,
    integrity.vera_report_ref,
    integrity.validity_receipt_ref,
  ];
  if (
    refs.some((ref) => ref.run_id !== runId) ||
    new Set(refs.map((ref) => ref.artifact_id)).size !== refs.length ||
    integrity.vera_report_ref.kind !== "agent-output" ||
    integrity.vera_report_ref.phase !== "verifying_assessment" ||
    integrity.vera_report_ref.producer !== "agent:vera" ||
    integrity.vera_report_ref.branch_id !== null ||
    integrity.validity_receipt_ref.kind !== "assessment-validity-receipt" ||
    integrity.validity_receipt_ref.phase !== "admitting_assessment" ||
    integrity.validity_receipt_ref.branch_id !== "validity" ||
    integrity.validity_receipt_ref.producer !== "host:assessment-validity-authority"
  ) {
    throw new Error("AssessmentProductIntegrity exact artifact roles disagree");
  }
  validateEffectEvidenceGraph(integrity.effect_evidence, {
    runId,
    phases: ASSESS_EFFECT_PHASES,
  });
  const { integrity_id: integrityId, ...body } = integrity;
  assertDerived(integrityId, "asir_", body, "AssessmentProductIntegrity");
  return integrity;
}

export function assessmentProductEnvelopeId(
  body: Omit<AssessmentProductEnvelope, "envelope_id">
): `asenv_${string}` {
  return `asenv_${sha256(canonicalJson(body))}`;
}

export function validateAssessmentProductEnvelope(value: unknown): AssessmentProductEnvelope {
  const envelope = validateSkillSchema(
    AssessmentProductEnvelopeSchema,
    value,
    "AssessmentProductEnvelope"
  );
  assertOpaqueId(envelope.run_id, "AssessmentProductEnvelope.run_id");
  assertCurrentSubjectRefs({
    runId: envelope.run_id,
    requestRef: envelope.request_ref,
    analysisRef: envelope.analysis_ref,
    draftRef: envelope.draft_ref,
    assessmentRef: envelope.assessment_ref,
  });
  const refs = [
    envelope.request_ref,
    envelope.analysis_ref,
    envelope.draft_ref,
    envelope.assessment_ref,
    envelope.vera_report_ref,
    envelope.validity_receipt_ref,
    envelope.integrity_ref,
  ];
  if (
    refs.some((ref) => ref.run_id !== envelope.run_id) ||
    new Set(refs.map((ref) => ref.artifact_id)).size !== refs.length ||
    envelope.vera_report_ref.kind !== "agent-output" ||
    envelope.vera_report_ref.phase !== "verifying_assessment" ||
    envelope.vera_report_ref.producer !== "agent:vera" ||
    envelope.validity_receipt_ref.kind !== "assessment-validity-receipt" ||
    envelope.validity_receipt_ref.phase !== "admitting_assessment" ||
    envelope.validity_receipt_ref.branch_id !== "validity" ||
    envelope.integrity_ref.kind !== "assessment-product-integrity" ||
    envelope.integrity_ref.phase !== "admitting_assessment" ||
    envelope.integrity_ref.branch_id !== "integrity" ||
    envelope.integrity_ref.producer !== "host:assessment-product-validator"
  ) {
    throw new Error("AssessmentProductEnvelope exact artifact roles disagree");
  }
  validateEffectEvidenceGraph(envelope.effect_evidence, {
    runId: envelope.run_id,
    phases: ASSESS_EFFECT_PHASES,
  });
  const { envelope_id: envelopeId, ...body } = envelope;
  assertDerived(envelopeId, "asenv_", body, "AssessmentProductEnvelope");
  return envelope;
}

export function validateAssessmentEvidenceBundle(input: {
  readonly runId: string;
  readonly phases: readonly string[];
  readonly assessment: unknown;
  readonly validityReceipt: unknown;
  readonly integrity: unknown;
  readonly envelope: unknown;
}): { readonly contract_version: 2; readonly effect_evidence: EffectEvidenceGraphV1 } {
  const artifacts = [input.assessment, input.validityReceipt, input.integrity, input.envelope];
  if (
    !artifacts.every(
      (value) =>
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        "schema_version" in value &&
        value.schema_version === PRODUCT_IDENTITY.assessment.schema_version
    )
  ) {
    throw new Error(
      "ASSESSMENT_VERSION_PAIRING_UNSUPPORTED: only current Assessment evidence artifacts are accepted"
    );
  }
  const assessment = validateAssessment(input.assessment);
  const validity = validateAssessmentValidityReceipt(input.validityReceipt);
  const integrity = validateAssessmentProductIntegrity(input.integrity);
  const envelope = validateAssessmentProductEnvelope(input.envelope);
  const graphJson = canonicalJson(validity.effect_evidence);
  if (
    assessment.effect_evidence.assurance === "policy_violation" ||
    validity.effect_evidence.assurance === "policy_violation" ||
    canonicalJson(integrity.effect_evidence) !== graphJson ||
    canonicalJson(envelope.effect_evidence) !== graphJson ||
    integrity.product_effect_evidence_sha256 !== effectEvidenceSha256(assessment.effect_evidence)
  ) {
    throw new Error(
      "Assessment effect-evidence lineage diverged across receipt/integrity/envelope"
    );
  }
  if (canonicalJson(input.phases) !== canonicalJson(ASSESS_EFFECT_PHASES)) {
    throw new Error("Assessment evidence bundle scope does not match the active phase contract");
  }
  validateEffectEvidenceGraph(validity.effect_evidence, {
    runId: input.runId,
    phases: ASSESS_EFFECT_PHASES,
  });
  return { contract_version: 2, effect_evidence: validity.effect_evidence };
}
