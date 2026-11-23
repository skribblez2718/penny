import { Type, type Static } from "typebox";
import { parseProduceReviewJson } from "./produce-review-json.js";

import { canonicalJson, sha256 } from "../checkpointer.js";
import {
  ArtifactRefSchema,
  ConfidenceSchema,
  ExecutionReceiptSchema,
  InputArtifactsSchema,
  OutputArtifactMetadataSchema,
  RoutingRepairBindingV1Schema,
  RunIdentitySchema,
  TrustProfileSchema,
  type ArtifactRef,
} from "../contracts.js";
import {
  ArtifactIdSchema,
  OpaqueIdSchema,
  Rfc3339UtcSchema,
  Sha256Schema,
  TextSchema,
  SkillSchemaValidationError,
  assertOpaqueId,
  assertRfc3339Utc,
  assertText,
  assertUnique,
  validateSkillSchema,
} from "./common.js";
import {
  EffectEvidenceGraphV1Schema,
  PRODUCE_EFFECT_PHASES,
  effectEvidenceSha256,
  validateEffectEvidenceGraph,
  type EffectEvidenceGraphV1,
} from "./effects.js";
import { PRODUCT_IDENTITY } from "./product-identities.js";

/** Host-only immutable assignment companion. Never a model operand or review wire field.
 * The invocation is the exact signed digest preimage, including original slot/designation
 * and task hash. No prompt/schema/slot generator participates in historical verification. */
export const ProduceReviewAssignmentSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.produce-review-assignment.v1"),
    schema_version: Type.Literal(1),
    invocation: Type.Object(
      {
        identity: RunIdentitySchema,
        state_id: Type.Union([
          Type.Literal("critiquing_artifact"),
          Type.Literal("verifying_artifact"),
        ]),
        branch_id: Type.Null(),
        agent: Type.Union([Type.Literal("carren"), Type.Literal("vera")]),
        attempt: Type.Integer({ minimum: 1 }),
        trust_profile: TrustProfileSchema,
        model_override: ExecutionReceiptSchema.properties.model,
        execution_purpose: Type.Optional(Type.Literal("routing_repair")),
        routing_repair_binding_sha256: Type.Optional(Sha256Schema),
        task_sha256: Sha256Schema,
        input_artifacts: InputArtifactsSchema,
        output_artifact: OutputArtifactMetadataSchema,
      },
      { additionalProperties: false }
    ),
    routing_repair_binding: Type.Optional(RoutingRepairBindingV1Schema),
  },
  { additionalProperties: false }
);
export type ProduceReviewAssignment = Static<typeof ProduceReviewAssignmentSchema>;
export function validateProduceReviewAssignment(value: unknown): ProduceReviewAssignment {
  const parsed = validateSkillSchema(ProduceReviewAssignmentSchema, value, "review assignment");
  const invocation = parsed.invocation;
  const repair = parsed.routing_repair_binding;
  if (
    (invocation.state_id === "critiquing_artifact" ? "carren" : "vera") !== invocation.agent ||
    (repair === undefined
      ? invocation.execution_purpose !== undefined ||
        invocation.routing_repair_binding_sha256 !== undefined
      : invocation.execution_purpose !== "routing_repair" ||
        invocation.routing_repair_binding_sha256 !== sha256(canonicalJson(repair)))
  )
    throw new Error("review assignment has inconsistent roles or repair binding");
  return parsed;
}

const APPROACH_PREFIX = "ARTIFACT_APPROACH:";
const APPROACH_DECISION_PREFIX = "ARTIFACT_APPROACH_DECISION:";
const DRAFT_PREFIX = "PRODUCED_ARTIFACT_DRAFT:";
const SUMMARY_PREFIX = "SUMMARY:";

const MAX_REQUEST_ITEMS = 64;
const MAX_SOURCE_ITEMS = 128;
const MAX_APPROACHES = 4;
export const MAX_PRODUCED_CONTENT_BYTES = 131_072;
export const MAX_PERSISTED_PRODUCE_DRAFT_BYTES = 262_144;

export const PRODUCE_ARTIFACT_KINDS = [
  "text",
  "markdown",
  "json",
  "yaml",
  "typescript",
  "javascript",
  "python",
  "shell",
] as const;
export type ProduceArtifactKind = (typeof PRODUCE_ARTIFACT_KINDS)[number];

const ArtifactKindSchema = Type.Union([
  Type.Literal("text"),
  Type.Literal("markdown"),
  Type.Literal("json"),
  Type.Literal("yaml"),
  Type.Literal("typescript"),
  Type.Literal("javascript"),
  Type.Literal("python"),
  Type.Literal("shell"),
]);

const StatementSchema = Type.Object(
  { statement: TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }) },
  { additionalProperties: false }
);
const SourceMaterialSchema = Type.Object(
  {
    statement: TextSchema({ minBytes: 1, maxBytes: 16_384, multiline: true }),
    source_label: Type.Optional(TextSchema({ minBytes: 1, maxBytes: 512 })),
  },
  { additionalProperties: false }
);

const ProduceRequestProperties = {
  schema_version: Type.Literal(1),
  purpose_statement: TextSchema({ minBytes: 1, maxBytes: 16_384, multiline: true }),
  output_name: TextSchema({ minBytes: 1, maxBytes: 255 }),
  artifact_kind: ArtifactKindSchema,
  specification: Type.Array(StatementSchema, { minItems: 1, maxItems: MAX_REQUEST_ITEMS }),
  source_material: Type.Array(SourceMaterialSchema, { maxItems: MAX_SOURCE_ITEMS }),
  acceptance_criteria: Type.Array(StatementSchema, {
    minItems: 1,
    maxItems: MAX_REQUEST_ITEMS,
  }),
  hard_constraints: Type.Array(StatementSchema, { maxItems: MAX_REQUEST_ITEMS }),
  non_goals: Type.Array(StatementSchema, { maxItems: MAX_REQUEST_ITEMS }),
  known_uncertainties: Type.Array(StatementSchema, { maxItems: MAX_REQUEST_ITEMS }),
};

export const ProduceRequestSchema = Type.Object(ProduceRequestProperties, {
  additionalProperties: false,
});
export type ProduceRequest = Readonly<Static<typeof ProduceRequestSchema>>;

export const ProduceRequestConstraintsSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    output_name: ProduceRequestSchema.properties.output_name,
    artifact_kind: ProduceRequestSchema.properties.artifact_kind,
    specification: ProduceRequestSchema.properties.specification,
    source_material: ProduceRequestSchema.properties.source_material,
    acceptance_criteria: ProduceRequestSchema.properties.acceptance_criteria,
    hard_constraints: ProduceRequestSchema.properties.hard_constraints,
    non_goals: ProduceRequestSchema.properties.non_goals,
    known_uncertainties: ProduceRequestSchema.properties.known_uncertainties,
  },
  { additionalProperties: false }
);
export type ProduceRequestConstraints = Readonly<Static<typeof ProduceRequestConstraintsSchema>>;

const ApproachOptionSchema = Type.Object(
  {
    approach_id: OpaqueIdSchema,
    title: TextSchema({ minBytes: 1, maxBytes: 512 }),
    description: TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }),
    tradeoffs: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
      minItems: 1,
      maxItems: 8,
    }),
  },
  { additionalProperties: false }
);

export const ArtifactApproachSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    approaches: Type.Array(ApproachOptionSchema, { minItems: 1, maxItems: MAX_APPROACHES }),
    confidence: ConfidenceSchema,
  },
  { additionalProperties: false }
);
export type ArtifactApproach = Readonly<Static<typeof ArtifactApproachSchema>>;

const ApproachAssessmentSchema = Type.Object(
  {
    approach_id: OpaqueIdSchema,
    feasibility: Type.Union([
      Type.Literal("feasible"),
      Type.Literal("infeasible"),
      Type.Literal("undetermined"),
    ]),
    comparison: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
  },
  { additionalProperties: false }
);

export const ArtifactApproachDecisionSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    disposition: Type.Union([Type.Literal("selected"), Type.Literal("unresolved")]),
    approach_assessments: Type.Array(ApproachAssessmentSchema, {
      minItems: 1,
      maxItems: MAX_APPROACHES,
    }),
    selected_approach_id: Type.Union([OpaqueIdSchema, Type.Null()]),
    rationale: TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }),
    sensitivity: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
      minItems: 1,
      maxItems: 16,
    }),
    blocking_questions: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
      maxItems: 16,
    }),
    confidence: ConfidenceSchema,
  },
  { additionalProperties: false }
);
export type ArtifactApproachDecision = Readonly<Static<typeof ArtifactApproachDecisionSchema>>;

const RequestIndexSchema = Type.Integer({ minimum: 0, maximum: MAX_SOURCE_ITEMS - 1 });
const RequestIndexesSchema = Type.Array(RequestIndexSchema, {
  maxItems: MAX_SOURCE_ITEMS,
  uniqueItems: true,
});

const RequestCoverageSchema = Type.Object(
  {
    purpose_statement_covered: Type.Literal(true),
    specification_indexes: RequestIndexesSchema,
    source_material_indexes: RequestIndexesSchema,
    acceptance_criterion_indexes: RequestIndexesSchema,
    hard_constraint_indexes: RequestIndexesSchema,
    non_goal_indexes: RequestIndexesSchema,
    known_uncertainty_indexes: RequestIndexesSchema,
  },
  { additionalProperties: false }
);

const ProducedArtifactDraftProperties = {
  disposition: Type.Union([Type.Literal("produced"), Type.Literal("not_applicable")]),
  output_name: ProduceRequestSchema.properties.output_name,
  artifact_kind: ArtifactKindSchema,
  media_type: TextSchema({ minBytes: 1, maxBytes: 128 }),
  content: Type.String({ maxLength: MAX_PRODUCED_CONTENT_BYTES }),
  rationale: TextSchema({ minBytes: 1, maxBytes: 16_384, multiline: true }),
  assumptions: Type.Array(TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }), {
    maxItems: 32,
    uniqueItems: true,
  }),
  uncertainties: Type.Array(TextSchema({ minBytes: 1, maxBytes: 8_192, multiline: true }), {
    maxItems: 32,
    uniqueItems: true,
  }),
  request_coverage: RequestCoverageSchema,
  confidence: ConfidenceSchema,
};

const SourceMaterialLineageSchema = Type.Object(
  {
    source_index: RequestIndexSchema,
    statement_sha256: Sha256Schema,
    source_label: Type.Union([Type.String({ minLength: 1, maxLength: 512 }), Type.Null()]),
  },
  { additionalProperties: false }
);

const ProducedArtifactSourceLineagePreimageSchema = Type.Object(
  {
    request_artifact_id: ArtifactIdSchema,
    request_artifact_sha256: Sha256Schema,
    approach_artifact_id: ArtifactIdSchema,
    approach_artifact_sha256: Sha256Schema,
    decision_artifact_id: ArtifactIdSchema,
    decision_artifact_sha256: Sha256Schema,
    draft_artifact_id: ArtifactIdSchema,
    draft_artifact_sha256: Sha256Schema,
    draft_sha256: Sha256Schema,
    source_material: Type.Array(SourceMaterialLineageSchema, { maxItems: MAX_SOURCE_ITEMS }),
  },
  { additionalProperties: false }
);
export type ProducedArtifactSourceLineagePreimage = Readonly<
  Static<typeof ProducedArtifactSourceLineagePreimageSchema>
>;

export const ProducedArtifactSourceLineageSchema = Type.Object(
  {
    ...ProducedArtifactSourceLineagePreimageSchema.properties,
    lineage_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);
export type ProducedArtifactSourceLineage = Readonly<
  Static<typeof ProducedArtifactSourceLineageSchema>
>;

export type ProduceDraftFailureClass =
  | "FRAMING_INVALID"
  | "JSON_INVALID"
  | "SCHEMA_INVALID"
  | "SEMANTIC_INVALID"
  | "LINEAGE_INVALID";

export class ProduceDraftValidationError extends Error {
  constructor(
    readonly failureClass: ProduceDraftFailureClass,
    readonly issues: readonly string[]
  ) {
    super(`${failureClass}: ${issues.join("; ")}`);
    this.name = "ProduceDraftValidationError";
  }
}

const ProduceRoutingSummarySchema = Type.Object(
  { confidence: ConfidenceSchema, complete: Type.Literal(true) },
  { additionalProperties: false }
);
export type ProduceRoutingSummary = Readonly<Static<typeof ProduceRoutingSummarySchema>>;

const ProduceApproachDecisionRoutingSummarySchema = Type.Object(
  {
    confidence: ConfidenceSchema,
    complete: Type.Literal(true),
    disposition: Type.Union([Type.Literal("selected"), Type.Literal("unresolved")]),
  },
  { additionalProperties: false }
);
export type ProduceApproachDecisionRoutingSummary = Readonly<
  Static<typeof ProduceApproachDecisionRoutingSummarySchema>
>;

function validateText(value: string, label: string, maxBytes: number, multiline = true): void {
  assertText(value, label, {
    minBytes: 1,
    maxBytes,
    multiline,
    trimmedNonEmpty: true,
  });
}

function validateOutputName(value: string): void {
  validateText(value, "ProduceRequest.output_name", 255, false);
  if (value === "." || value === ".." || value.includes("/") || value.includes("\\")) {
    throw new SkillSchemaValidationError("ProduceRequest.output_name", [
      "output_name must be one non-path name",
    ]);
  }
}

function validateRequestContent(request: ProduceRequest): void {
  validateText(request.purpose_statement, "ProduceRequest.purpose_statement", 16_384);
  validateOutputName(request.output_name);
  for (const group of [
    request.specification,
    request.acceptance_criteria,
    request.hard_constraints,
    request.non_goals,
    request.known_uncertainties,
  ]) {
    for (const item of group) validateText(item.statement, "ProduceRequest statement", 8_192);
  }
  for (const item of request.source_material) {
    validateText(item.statement, "ProduceRequest source material", 16_384);
    if (item.source_label !== undefined) {
      validateText(item.source_label, "ProduceRequest source label", 512, false);
    }
  }
}

export function validateProduceRequest(value: unknown): ProduceRequest {
  const request = validateSkillSchema(ProduceRequestSchema, value, "ProduceRequest");
  validateRequestContent(request);
  return request;
}

export function canonicalizeProduceRequest(input: {
  readonly goal: string;
  readonly constraints: unknown;
}): ProduceRequest {
  validateText(input.goal, "ProduceRequest goal", 16_384);
  const constraints = validateSkillSchema(
    ProduceRequestConstraintsSchema,
    input.constraints,
    "ProduceRequest start constraints"
  );
  return validateProduceRequest({
    schema_version: 1,
    purpose_statement: input.goal,
    output_name: constraints.output_name,
    artifact_kind: constraints.artifact_kind,
    specification: constraints.specification,
    source_material: constraints.source_material,
    acceptance_criteria: constraints.acceptance_criteria,
    hard_constraints: constraints.hard_constraints,
    non_goals: constraints.non_goals,
    known_uncertainties: constraints.known_uncertainties,
  });
}

export function produceRequestConstraints(requestValue: unknown): ProduceRequestConstraints {
  const request = validateProduceRequest(requestValue);
  return {
    schema_version: 1,
    output_name: request.output_name,
    artifact_kind: request.artifact_kind,
    specification: request.specification,
    source_material: request.source_material,
    acceptance_criteria: request.acceptance_criteria,
    hard_constraints: request.hard_constraints,
    non_goals: request.non_goals,
    known_uncertainties: request.known_uncertainties,
  };
}

export function produceRequestSha256(value: unknown): string {
  return sha256(canonicalJson(validateProduceRequest(value)));
}

export function mediaTypeForArtifactKind(kind: ProduceArtifactKind): string {
  switch (kind) {
    case "text":
      return "text/plain; charset=utf-8";
    case "markdown":
      return "text/markdown; charset=utf-8";
    case "json":
      return "application/json";
    case "yaml":
      return "application/yaml";
    case "typescript":
      return "text/typescript; charset=utf-8";
    case "javascript":
      return "text/javascript; charset=utf-8";
    case "python":
      return "text/x-python; charset=utf-8";
    case "shell":
      return "text/x-shellscript; charset=utf-8";
  }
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

function artifactContentIssues(content: string): readonly string[] {
  const bytes = Buffer.byteLength(content, "utf8");
  const invalidControl = [...content].some((character) => {
    const point = character.codePointAt(0);
    return (
      point !== undefined &&
      ((point >= 0 && point <= 0x08) ||
        point === 0x0b ||
        point === 0x0c ||
        (point >= 0x0e && point <= 0x1f) ||
        (point >= 0x7f && point <= 0x9f))
    );
  });
  return content !== content.normalize("NFC") ||
    content.includes("\r") ||
    invalidControl ||
    bytes > MAX_PRODUCED_CONTENT_BYTES
    ? [
        `content must be NFC, LF/tab-safe, control-free, and at most ${MAX_PRODUCED_CONTENT_BYTES} UTF-8 bytes`,
      ]
    : [];
}

function draftSemanticIssues(
  draft: ProducedArtifactDraft,
  request: ProduceRequest
): readonly string[] {
  const issues = [...artifactContentIssues(draft.content)];
  if (draft.output_name !== request.output_name)
    issues.push("output_name must equal the exact request");
  if (draft.artifact_kind !== request.artifact_kind) {
    issues.push("artifact_kind must equal the exact request");
  }
  if (draft.media_type !== mediaTypeForArtifactKind(request.artifact_kind)) {
    issues.push("media_type must be the deterministic media type for artifact_kind");
  }
  if (draft.disposition === "produced" && Buffer.byteLength(draft.content, "utf8") === 0) {
    issues.push("produced disposition requires nonempty content");
  }
  if (draft.disposition === "not_applicable" && draft.content.length !== 0) {
    issues.push("not_applicable disposition requires empty content");
  }
  if (draft.artifact_kind === "json" && draft.disposition === "produced") {
    let value: unknown;
    try {
      value = JSON.parse(draft.content);
    } catch {
      issues.push("produced JSON content must parse as JSON");
    }
    if (value !== undefined && canonicalJson(value) !== draft.content) {
      issues.push("produced JSON content must be canonical JSON");
    }
  }
  const coverage = draft.request_coverage;
  const expected = [
    [coverage.specification_indexes, request.specification.length, "specification_indexes"],
    [coverage.source_material_indexes, request.source_material.length, "source_material_indexes"],
    [
      coverage.acceptance_criterion_indexes,
      request.acceptance_criteria.length,
      "acceptance_criterion_indexes",
    ],
    [coverage.hard_constraint_indexes, request.hard_constraints.length, "hard_constraint_indexes"],
    [coverage.non_goal_indexes, request.non_goals.length, "non_goal_indexes"],
    [
      coverage.known_uncertainty_indexes,
      request.known_uncertainties.length,
      "known_uncertainty_indexes",
    ],
  ] as const;
  for (const [actual, length, label] of expected) {
    if (!sameNumbers(actual, range(length))) {
      issues.push(`request_coverage.${label} must equal the complete exact request index set`);
    }
  }
  return sanitizeIssues(issues);
}

export function validateArtifactApproach(value: unknown): ArtifactApproach {
  const approach = validateSkillSchema(ArtifactApproachSchema, value, "ArtifactApproach");
  const ids = approach.approaches.map((item) => item.approach_id);
  for (const item of approach.approaches) {
    assertOpaqueId(item.approach_id, "ArtifactApproach approach ID");
    validateText(item.title, "ArtifactApproach title", 512, false);
    validateText(item.description, "ArtifactApproach description", 8_192);
    for (const tradeoff of item.tradeoffs) {
      validateText(tradeoff, "ArtifactApproach tradeoff", 4_096);
    }
  }
  assertUnique(ids, "ArtifactApproach approach IDs");
  return approach;
}

export function validateArtifactApproachDecision(
  value: unknown,
  input: { readonly approach: unknown }
): ArtifactApproachDecision {
  const approach = validateArtifactApproach(input.approach);
  const decision = validateSkillSchema(
    ArtifactApproachDecisionSchema,
    value,
    "ArtifactApproachDecision"
  );
  const approachIds = approach.approaches.map((item) => item.approach_id);
  const assessedIds = decision.approach_assessments.map((item) => item.approach_id);
  for (const assessment of decision.approach_assessments) {
    assertOpaqueId(assessment.approach_id, "ArtifactApproachDecision approach ID");
    validateText(assessment.comparison, "ArtifactApproachDecision comparison", 4_096);
  }
  assertUnique(assessedIds, "ArtifactApproachDecision assessed approach IDs");
  if (canonicalJson([...assessedIds].sort()) !== canonicalJson([...approachIds].sort())) {
    throw new SkillSchemaValidationError("ArtifactApproachDecision", [
      "approach_assessments must cover every exact Ida approach exactly once",
    ]);
  }
  validateText(decision.rationale, "ArtifactApproachDecision rationale", 8_192);
  for (const item of decision.sensitivity) {
    validateText(item, "ArtifactApproachDecision sensitivity", 4_096);
  }
  for (const item of decision.blocking_questions) {
    validateText(item, "ArtifactApproachDecision blocking question", 4_096);
  }
  if (decision.disposition === "selected") {
    const selected = decision.approach_assessments.find(
      (item) => item.approach_id === decision.selected_approach_id
    );
    if (
      decision.selected_approach_id === null ||
      selected?.feasibility !== "feasible" ||
      decision.blocking_questions.length !== 0
    ) {
      throw new SkillSchemaValidationError("ArtifactApproachDecision", [
        "selected disposition requires one feasible in-set approach and no blocking questions",
      ]);
    }
  } else if (
    decision.selected_approach_id !== null ||
    decision.blocking_questions.length === 0 ||
    decision.confidence !== "UNCERTAIN"
  ) {
    throw new SkillSchemaValidationError("ArtifactApproachDecision", [
      "unresolved disposition requires no selection, concrete blocking questions, and UNCERTAIN confidence",
    ]);
  }
  return decision;
}

function parseExactSummary<T>(value: string, validate: (parsed: unknown) => T): T | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return undefined;
  }
  try {
    const summary = validate(parsed);
    // SUMMARY is closed compact JSON, not a key-order-dependent template. The
    // round trip also rejects duplicate keys rather than silently taking the last.
    return JSON.stringify(summary) === value ? summary : undefined;
  } catch {
    return undefined;
  }
}

function parseTwoLineCore<T, S extends { readonly confidence: string }>(
  bytes: Uint8Array,
  input: {
    readonly prefix: string;
    readonly label: string;
    readonly maximumBytes: number;
    readonly validate: (value: unknown) => T;
    readonly validateSummary: (value: unknown) => S;
    /** Only a host-verified routing-repair receipt may replace source routing.
     * It never replaces, repairs, or relaxes validation of the semantic core. */
    readonly routingRepairSummary?: unknown;
    readonly confidence: (value: T) => string;
  }
): { readonly value: T; readonly summary: S } {
  const body = Buffer.from(bytes);
  if (body.length === 0 || body.length > input.maximumBytes) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", [
      `${input.label} output must be 1..${input.maximumBytes} bytes`,
    ]);
  }
  if (body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", [`${input.label} forbids BOM`]);
  }
  if (body.includes(0)) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", [`${input.label} forbids NUL`]);
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
  } catch {
    throw new ProduceDraftValidationError("FRAMING_INVALID", [
      `${input.label} is not strict UTF-8`,
    ]);
  }
  if (text.includes("\ufeff") || text.includes("\r")) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", [`${input.label} forbids BOM and CR`]);
  }
  const framed = text.endsWith("\n") ? text.slice(0, -1) : text;
  const lines = framed.split("\n");
  if (
    framed.endsWith("\n") ||
    (lines.length !== 2 && !(input.routingRepairSummary !== undefined && lines.length === 1)) ||
    !lines[0]?.startsWith(input.prefix) ||
    (lines.length === 2 && !lines[1]?.startsWith(SUMMARY_PREFIX)) ||
    lines.some((line) => line.trim() !== line)
  ) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", [
      `${input.label} requires exactly one unwrapped core line and one compact SUMMARY line`,
    ]);
  }
  const coreText = lines[0].slice(input.prefix.length);
  if (coreText.length === 0) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", ["empty core"]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(coreText);
  } catch {
    throw new ProduceDraftValidationError("JSON_INVALID", [`${input.label} core is not JSON`]);
  }
  let value: T;
  try {
    value = input.validate(parsed);
  } catch (error) {
    if (error instanceof ProduceDraftValidationError) throw error;
    const issues =
      error instanceof SkillSchemaValidationError
        ? error.issues
        : [error instanceof Error ? error.message : "validation failed"];
    throw new ProduceDraftValidationError("SCHEMA_INVALID", sanitizeIssues(issues));
  }
  if (canonicalJson(value) !== coreText) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", [
      `${input.label} core must be canonical JSON`,
    ]);
  }
  const summary = parseExactSummary(
    input.routingRepairSummary === undefined
      ? (lines[1]?.slice(SUMMARY_PREFIX.length) ?? "")
      : (JSON.stringify(input.routingRepairSummary) ?? ""),
    input.validateSummary
  );
  if (summary === undefined) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", [
      `${input.label} SUMMARY framing is invalid`,
    ]);
  }
  if (input.confidence(value) !== summary.confidence) {
    throw new ProduceDraftValidationError("SEMANTIC_INVALID", [
      `${input.label} confidence must equal SUMMARY confidence`,
    ]);
  }
  return { value, summary };
}

export function parsePersistedArtifactApproach(
  bytes: Uint8Array,
  input: { readonly routingRepairSummary?: unknown } = {}
): {
  readonly approach: ArtifactApproach;
  readonly summary: ProduceRoutingSummary;
} {
  const parsed = parseTwoLineCore(bytes, {
    prefix: APPROACH_PREFIX,
    label: "ArtifactApproach",
    maximumBytes: 65_536,
    validate: validateArtifactApproach,
    validateSummary: (value) =>
      validateSkillSchema(ProduceRoutingSummarySchema, value, "Produce routing summary"),
    routingRepairSummary: input.routingRepairSummary,
    confidence: (value) => value.confidence,
  });
  return { approach: parsed.value, summary: parsed.summary };
}

export function parsePersistedArtifactApproachDecision(
  bytes: Uint8Array,
  input: { readonly approach: unknown; readonly routingRepairSummary?: unknown }
): {
  readonly decision: ArtifactApproachDecision;
  readonly summary: ProduceApproachDecisionRoutingSummary;
} {
  const parsed = parseTwoLineCore(bytes, {
    prefix: APPROACH_DECISION_PREFIX,
    label: "ArtifactApproachDecision",
    maximumBytes: 65_536,
    validate: (value) => validateArtifactApproachDecision(value, input),
    validateSummary: (value) =>
      validateSkillSchema(
        ProduceApproachDecisionRoutingSummarySchema,
        value,
        "Produce approach-decision routing summary"
      ),
    routingRepairSummary: input.routingRepairSummary,
    confidence: (value) => value.confidence,
  });
  if (parsed.value.disposition !== parsed.summary.disposition) {
    throw new ProduceDraftValidationError("SEMANTIC_INVALID", [
      "ArtifactApproachDecision disposition must equal SUMMARY disposition",
    ]);
  }
  return { decision: parsed.value, summary: parsed.summary };
}

export function artifactApproachPromptContract(): string {
  return canonicalJson({
    schema: ArtifactApproachSchema,
    summary_schema: ProduceRoutingSummarySchema,
    summary_serialization: "compact JSON; property order is immaterial; no duplicate keys",
    transport: {
      canonical_framing:
        "exactly ARTIFACT_APPROACH:<canonical-single-line-JSON> then SUMMARY:<compact-JSON>",
      approach_count: { minimum: 1, maximum: MAX_APPROACHES },
      final_artifact_authorship: "forbidden",
    },
  });
}

export function artifactApproachDecisionPromptContract(): string {
  return canonicalJson({
    schema: ArtifactApproachDecisionSchema,
    summary_schema: ProduceApproachDecisionRoutingSummarySchema,
    summary_serialization: "compact JSON; property order is immaterial; no duplicate keys",
    transport: {
      canonical_framing:
        "exactly ARTIFACT_APPROACH_DECISION:<canonical-single-line-JSON> then SUMMARY:<compact-JSON>",
      complete_approach_assessment: "every exact Ida approach exactly once",
      final_artifact_authorship: "forbidden",
    },
    disposition: {
      selected:
        "one feasible in-set selected_approach_id, no blocking questions, and explicit sensitivity",
      unresolved:
        "null selected_approach_id, concrete blocking questions, UNCERTAIN confidence, and no downstream materialization",
    },
  });
}

export function producedArtifactSourceLineageSha256(value: unknown): string {
  return sha256(
    canonicalJson(
      validateSkillSchema(
        ProducedArtifactSourceLineagePreimageSchema,
        value,
        "ProducedArtifact source lineage preimage"
      )
    )
  );
}

function sourceMaterialLineage(request: ProduceRequest) {
  return request.source_material.map((source, source_index) => ({
    source_index,
    statement_sha256: sha256(source.statement),
    source_label: source.source_label ?? null,
  }));
}

function assertDerived(value: string, prefix: string, body: unknown, label: string): void {
  if (value !== `${prefix}${sha256(canonicalJson(body))}`) {
    throw new SkillSchemaValidationError(label, ["derived ID does not match canonical body"]);
  }
}

const ProducedArtifactCoreProperties = {
  schema_version: Type.Literal(PRODUCT_IDENTITY.producedArtifact.schema_version),
  ...ProducedArtifactDraftProperties,
  content_sha256: Sha256Schema,
};

export const ProducedArtifactDraftSchema = Type.Object(
  { schema_version: Type.Literal(2), ...ProducedArtifactDraftProperties },
  { additionalProperties: false }
);
export type ProducedArtifactDraft = Readonly<Static<typeof ProducedArtifactDraftSchema>>;

export const ProducedArtifactSchema = Type.Object(
  {
    schema_id: Type.Literal(PRODUCT_IDENTITY.producedArtifact.schema_id),
    ...ProducedArtifactCoreProperties,
    request: ProduceRequestSchema,
    request_sha256: Sha256Schema,
    source_lineage: ProducedArtifactSourceLineageSchema,
    effect_evidence: EffectEvidenceGraphV1Schema,
  },
  { additionalProperties: false }
);
export type ProducedArtifact = Readonly<Static<typeof ProducedArtifactSchema>>;

export const ProduceQualityReceiptSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.produce-quality-receipt.v2"),
    schema_version: Type.Literal(2),
    receipt_id: Type.String({ pattern: "^pqrc_[a-f0-9]{64}$" }),
    run_id: OpaqueIdSchema,
    verdict: Type.Literal("APPROVE"),
    reviewer: Type.Literal("carren"),
    request_ref: ArtifactRefSchema,
    approach_ref: ArtifactRefSchema,
    decision_ref: ArtifactRefSchema,
    draft_ref: ArtifactRefSchema,
    product_ref: ArtifactRefSchema,
    carren_report_ref: ArtifactRefSchema,
    execution_receipt_id: OpaqueIdSchema,
    execution_result_sha256: Sha256Schema,
    created_at: Rfc3339UtcSchema,
    effect_evidence: EffectEvidenceGraphV1Schema,
    minted_by: Type.Literal("host:produce-receipt-authority"),
  },
  { additionalProperties: false }
);
export type ProduceQualityReceipt = Readonly<Static<typeof ProduceQualityReceiptSchema>>;

export const ProduceValidityReceiptSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.produce-validity-receipt.v2"),
    schema_version: Type.Literal(2),
    receipt_id: Type.String({ pattern: "^pvrc_[a-f0-9]{64}$" }),
    run_id: OpaqueIdSchema,
    verdict: Type.Literal("PASS"),
    reviewer: Type.Literal("vera"),
    request_ref: ArtifactRefSchema,
    approach_ref: ArtifactRefSchema,
    decision_ref: ArtifactRefSchema,
    draft_ref: ArtifactRefSchema,
    product_ref: ArtifactRefSchema,
    carren_report_ref: ArtifactRefSchema,
    vera_report_ref: ArtifactRefSchema,
    quality_receipt_ref: ArtifactRefSchema,
    execution_receipt_id: OpaqueIdSchema,
    execution_result_sha256: Sha256Schema,
    created_at: Rfc3339UtcSchema,
    effect_evidence: EffectEvidenceGraphV1Schema,
    minted_by: Type.Literal("host:produce-receipt-authority"),
  },
  { additionalProperties: false }
);
export type ProduceValidityReceipt = Readonly<Static<typeof ProduceValidityReceiptSchema>>;

const PRODUCE_INTEGRITY_CHECKS = [
  "canonical_product",
  "exact_request_coverage",
  "exact_source_lineage",
  "canonical_json_content_when_applicable",
  "latest_quality_receipt",
  "latest_validity_receipt",
  "signed_worker_evidence",
  "effect_evidence_consistency",
] as const;

export const ProduceProductIntegritySchema = Type.Object(
  {
    schema_id: Type.Literal("penny.produce-product-integrity.v2"),
    schema_version: Type.Literal(2),
    integrity_id: Type.String({ pattern: "^pair_[a-f0-9]{64}$" }),
    status: Type.Literal("PASS"),
    request_ref: ArtifactRefSchema,
    approach_ref: ArtifactRefSchema,
    decision_ref: ArtifactRefSchema,
    draft_ref: ArtifactRefSchema,
    product_ref: ArtifactRefSchema,
    carren_report_ref: ArtifactRefSchema,
    vera_report_ref: ArtifactRefSchema,
    quality_receipt_ref: ArtifactRefSchema,
    validity_receipt_ref: ArtifactRefSchema,
    execution_receipt_ids: Type.Array(OpaqueIdSchema, {
      minItems: 5,
      maxItems: 16,
      uniqueItems: true,
    }),
    checks: Type.Array(
      Type.Union([
        Type.Literal("canonical_product"),
        Type.Literal("exact_request_coverage"),
        Type.Literal("exact_source_lineage"),
        Type.Literal("canonical_json_content_when_applicable"),
        Type.Literal("latest_quality_receipt"),
        Type.Literal("latest_validity_receipt"),
        Type.Literal("signed_worker_evidence"),
        Type.Literal("effect_evidence_consistency"),
      ]),
      { minItems: 8, maxItems: 8, uniqueItems: true }
    ),
    product_effect_evidence_sha256: Sha256Schema,
    effect_evidence: EffectEvidenceGraphV1Schema,
  },
  { additionalProperties: false }
);
export type ProduceProductIntegrity = Readonly<Static<typeof ProduceProductIntegritySchema>>;

export const ProduceProductEnvelopeSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.produce-product-envelope.v2"),
    schema_version: Type.Literal(2),
    envelope_id: Type.String({ pattern: "^paenv_[a-f0-9]{64}$" }),
    run_id: OpaqueIdSchema,
    status: Type.Literal("complete"),
    request_ref: ArtifactRefSchema,
    approach_ref: ArtifactRefSchema,
    decision_ref: ArtifactRefSchema,
    draft_ref: ArtifactRefSchema,
    product_ref: ArtifactRefSchema,
    carren_report_ref: ArtifactRefSchema,
    vera_report_ref: ArtifactRefSchema,
    quality_receipt_ref: ArtifactRefSchema,
    validity_receipt_ref: ArtifactRefSchema,
    integrity_ref: ArtifactRefSchema,
    effect_evidence: EffectEvidenceGraphV1Schema,
  },
  { additionalProperties: false }
);
export type ProduceProductEnvelope = Readonly<Static<typeof ProduceProductEnvelopeSchema>>;

export function validateProducedArtifactDraft(
  value: unknown,
  input: { readonly request: unknown }
): ProducedArtifactDraft {
  const request = validateProduceRequest(input.request);
  let draft: ProducedArtifactDraft;
  try {
    draft = validateSkillSchema(ProducedArtifactDraftSchema, value, "ProducedArtifactDraft");
    validateOutputName(draft.output_name);
    validateText(draft.media_type, "ProducedArtifactDraft.media_type", 128, false);
    validateText(draft.rationale, "ProducedArtifactDraft.rationale", 16_384);
    for (const item of [...draft.assumptions, ...draft.uncertainties]) {
      validateText(item, "ProducedArtifactDraft assumption or uncertainty", 8_192);
    }
  } catch (error) {
    const issues =
      error instanceof SkillSchemaValidationError
        ? sanitizeIssues(error.issues)
        : sanitizeIssues([
            error instanceof Error ? error.message : "closed schema validation failed",
          ]);
    throw new ProduceDraftValidationError("SCHEMA_INVALID", issues);
  }
  const issues = draftSemanticIssues(draft, request);
  if (issues.length > 0) throw new ProduceDraftValidationError("SEMANTIC_INVALID", issues);
  return draft;
}

export function parsePersistedProducedArtifactDraft(
  bytes: Uint8Array,
  input: { readonly request: unknown; readonly routingRepairSummary?: unknown }
): { readonly draft: ProducedArtifactDraft; readonly summary: ProduceRoutingSummary } {
  const parsed = parseTwoLineCore(bytes, {
    prefix: DRAFT_PREFIX,
    label: "ProducedArtifactDraft",
    maximumBytes: MAX_PERSISTED_PRODUCE_DRAFT_BYTES,
    validate: (value) => validateProducedArtifactDraft(value, input),
    validateSummary: (value) =>
      validateSkillSchema(ProduceRoutingSummarySchema, value, "Produce routing summary"),
    routingRepairSummary: input.routingRepairSummary,
    confidence: (value) => value.confidence,
  });
  return { draft: parsed.value, summary: parsed.summary };
}

export function producedArtifactDraftPromptContract(): string {
  return canonicalJson({
    schema: ProducedArtifactDraftSchema,
    summary_schema: ProduceRoutingSummarySchema,
    summary_serialization: "compact JSON; property order is immaterial; no duplicate keys",
    transport: {
      encoding: "strict UTF-8",
      maximum_output_bytes: MAX_PERSISTED_PRODUCE_DRAFT_BYTES,
      maximum_content_bytes: MAX_PRODUCED_CONTENT_BYTES,
      canonical_framing:
        "exactly PRODUCED_ARTIFACT_DRAFT:<canonical-single-line-JSON> then SUMMARY:<compact-JSON>",
    },
    output_identity: {
      output_name: "exact request output_name",
      artifact_kind: "exact request artifact_kind",
      media_type: "host-defined mediaTypeForArtifactKind value",
    },
    content: {
      produced: "nonempty exact content; the host derives content_sha256 while sealing",
      not_applicable: "empty content and a truthful rationale; the host derives its digest",
      json: "produced JSON must be parseable canonical JSON",
      other_kinds: "no compilation, execution, or syntax-check claim",
    },
    coverage:
      "every coverage array is the complete ascending zero-based index set for its exact request array",
    effect_evidence_authorship:
      "host only; the worker makes no absence, observation, prevention, or confinement claim",
  });
}

function assertProduceSourceRefs(input: {
  readonly requestRef: ArtifactRef;
  readonly approachRef: ArtifactRef;
  readonly decisionRef: ArtifactRef;
  readonly draftRef: ArtifactRef;
}): void {
  const refs = [input.requestRef, input.approachRef, input.decisionRef, input.draftRef];
  if (
    input.requestRef.kind !== "produce-request" ||
    input.requestRef.phase !== "intake" ||
    input.requestRef.branch_id !== null ||
    input.requestRef.producer !== "host:request-admission" ||
    input.approachRef.kind !== "artifact-approach" ||
    input.approachRef.phase !== "exploring_artifact_approaches" ||
    input.approachRef.branch_id !== null ||
    input.approachRef.producer !== "agent:ida" ||
    input.approachRef.content_schema?.schema_id !== "penny.artifact-approach.v1" ||
    input.approachRef.content_schema.schema_version !== 1 ||
    input.decisionRef.kind !== "artifact-approach-decision" ||
    input.decisionRef.phase !== "selecting_artifact_approach" ||
    input.decisionRef.branch_id !== null ||
    input.decisionRef.producer !== "agent:demetri" ||
    input.decisionRef.content_schema?.schema_id !== "penny.artifact-approach-decision.v1" ||
    input.decisionRef.content_schema.schema_version !== 1 ||
    input.draftRef.kind !== "produced-artifact-draft" ||
    input.draftRef.phase !== "materializing_artifact" ||
    input.draftRef.branch_id !== null ||
    input.draftRef.producer !== "agent:skribble" ||
    input.draftRef.content_schema?.schema_id !== "penny.produced-artifact-draft.v2" ||
    input.draftRef.content_schema.schema_version !== 2 ||
    new Set(refs.map((ref) => ref.artifact_id)).size !== refs.length ||
    new Set(refs.map((ref) => ref.run_id)).size !== 1
  ) {
    throw new Error("ProducedArtifact sealing refs have invalid, stale, or cross-run roles");
  }
}

export function sealProducedArtifact(input: {
  readonly request: unknown;
  readonly draft: unknown;
  readonly requestRef: ArtifactRef;
  readonly approachRef: ArtifactRef;
  readonly decisionRef: ArtifactRef;
  readonly draftRef: ArtifactRef;
  readonly effectEvidence: unknown;
}): ProducedArtifact {
  const request = validateProduceRequest(input.request);
  const draft = validateProducedArtifactDraft(input.draft, { request });
  assertProduceSourceRefs(input);
  const effectEvidence = validateEffectEvidenceGraph(input.effectEvidence);
  if (effectEvidence.run_id !== input.requestRef.run_id) {
    throw new Error("ProducedArtifact effect evidence run disagrees");
  }
  const lineage: ProducedArtifactSourceLineagePreimage = {
    request_artifact_id: input.requestRef.artifact_id,
    request_artifact_sha256: input.requestRef.content_digest,
    approach_artifact_id: input.approachRef.artifact_id,
    approach_artifact_sha256: input.approachRef.content_digest,
    decision_artifact_id: input.decisionRef.artifact_id,
    decision_artifact_sha256: input.decisionRef.content_digest,
    draft_artifact_id: input.draftRef.artifact_id,
    draft_artifact_sha256: input.draftRef.content_digest,
    draft_sha256: sha256(canonicalJson(draft)),
    source_material: sourceMaterialLineage(request),
  };
  return validateProducedArtifact({
    schema_id: PRODUCT_IDENTITY.producedArtifact.schema_id,
    ...draft,
    content_sha256: sha256(draft.content),
    request,
    request_sha256: produceRequestSha256(request),
    source_lineage: {
      ...lineage,
      lineage_sha256: producedArtifactSourceLineageSha256(lineage),
    },
    effect_evidence: effectEvidence,
  });
}

function projectDraftUnchecked(product: ProducedArtifact): ProducedArtifactDraft {
  return {
    schema_version: 2,
    disposition: product.disposition,
    output_name: product.output_name,
    artifact_kind: product.artifact_kind,
    media_type: product.media_type,
    content: product.content,
    rationale: product.rationale,
    assumptions: product.assumptions,
    uncertainties: product.uncertainties,
    request_coverage: product.request_coverage,
    confidence: product.confidence,
  };
}

export function validateProducedArtifact(value: unknown): ProducedArtifact {
  const product = validateSkillSchema(ProducedArtifactSchema, value, "ProducedArtifact");
  const request = validateProduceRequest(product.request);
  if (product.request_sha256 !== produceRequestSha256(request)) {
    throw new Error("ProducedArtifact request digest drifted");
  }
  if (product.content_sha256 !== sha256(product.content)) {
    throw new Error("ProducedArtifact content digest drifted");
  }
  const draft = validateProducedArtifactDraft(projectDraftUnchecked(product), { request });
  const lineage: ProducedArtifactSourceLineagePreimage = {
    request_artifact_id: product.source_lineage.request_artifact_id,
    request_artifact_sha256: product.source_lineage.request_artifact_sha256,
    approach_artifact_id: product.source_lineage.approach_artifact_id,
    approach_artifact_sha256: product.source_lineage.approach_artifact_sha256,
    decision_artifact_id: product.source_lineage.decision_artifact_id,
    decision_artifact_sha256: product.source_lineage.decision_artifact_sha256,
    draft_artifact_id: product.source_lineage.draft_artifact_id,
    draft_artifact_sha256: product.source_lineage.draft_artifact_sha256,
    draft_sha256: product.source_lineage.draft_sha256,
    source_material: product.source_lineage.source_material,
  };
  if (product.source_lineage.lineage_sha256 !== producedArtifactSourceLineageSha256(lineage)) {
    throw new Error("ProducedArtifact source lineage digest drifted");
  }
  assertUnique(
    [
      lineage.request_artifact_id,
      lineage.approach_artifact_id,
      lineage.decision_artifact_id,
      lineage.draft_artifact_id,
    ],
    "ProducedArtifact source lineage artifact IDs"
  );
  if (
    canonicalJson(lineage.source_material) !== canonicalJson(sourceMaterialLineage(request)) ||
    lineage.draft_sha256 !== sha256(canonicalJson(draft))
  ) {
    throw new Error("ProducedArtifact draft or inline-source lineage drifted");
  }
  validateEffectEvidenceGraph(product.effect_evidence, {
    runId: product.effect_evidence.run_id,
    phases: PRODUCE_EFFECT_PHASES,
  });
  return product;
}

export function assertProducedArtifactLineage(input: {
  readonly product: unknown;
  readonly request: unknown;
  readonly draft: unknown;
  readonly requestRef: ArtifactRef;
  readonly approachRef: ArtifactRef;
  readonly decisionRef: ArtifactRef;
  readonly draftRef: ArtifactRef;
  readonly effectEvidence: unknown;
}): ProducedArtifact {
  const expected = sealProducedArtifact(input);
  const product = validateProducedArtifact(input.product);
  if (canonicalJson(product) !== canonicalJson(expected)) {
    throw new Error(
      "ProducedArtifact exact request, draft, approach, source, or effect lineage diverged"
    );
  }
  return product;
}

export function validateCanonicalProducedArtifactBytes(
  bytes: Uint8Array,
  ref: ArtifactRef
): ProducedArtifact {
  const body = Buffer.from(bytes);
  if (
    ref.kind !== "semantic-core" ||
    ref.phase !== "sealing_artifact" ||
    ref.branch_id !== null ||
    ref.producer !== "host:artifact-sealer" ||
    ref.media_type !== "application/json" ||
    ref.content_schema?.schema_id !== PRODUCT_IDENTITY.producedArtifact.schema_id ||
    ref.content_schema.schema_version !== PRODUCT_IDENTITY.producedArtifact.schema_version ||
    ref.byte_length !== body.length ||
    ref.content_digest !== sha256(body) ||
    ref.store_ref !== `artifact://sha256/${ref.content_digest}`
  ) {
    throw new Error("ProducedArtifact ref is stale or has the wrong semantic identity");
  }
  let value: unknown;
  try {
    value = JSON.parse(body.toString("utf8"));
  } catch {
    throw new Error("ProducedArtifact artifact is not JSON");
  }
  const product = validateProducedArtifact(value);
  if (!body.equals(Buffer.from(canonicalJson(product), "utf8"))) {
    throw new Error("ProducedArtifact artifact bytes are not canonical JSON");
  }
  return product;
}

function assertCommonSubjectRefs(input: {
  readonly runId: string;
  readonly requestRef: ArtifactRef;
  readonly approachRef: ArtifactRef;
  readonly decisionRef: ArtifactRef;
  readonly draftRef: ArtifactRef;
  readonly productRef: ArtifactRef;
}): void {
  const refs = [
    input.requestRef,
    input.approachRef,
    input.decisionRef,
    input.draftRef,
    input.productRef,
  ];
  if (
    refs.some((ref) => ref.run_id !== input.runId) ||
    input.requestRef.kind !== "produce-request" ||
    input.requestRef.phase !== "intake" ||
    input.requestRef.producer !== "host:request-admission" ||
    input.approachRef.kind !== "artifact-approach" ||
    input.approachRef.phase !== "exploring_artifact_approaches" ||
    input.approachRef.producer !== "agent:ida" ||
    input.decisionRef.kind !== "artifact-approach-decision" ||
    input.decisionRef.phase !== "selecting_artifact_approach" ||
    input.decisionRef.producer !== "agent:demetri" ||
    input.draftRef.kind !== "produced-artifact-draft" ||
    input.draftRef.phase !== "materializing_artifact" ||
    input.draftRef.producer !== "agent:skribble" ||
    input.draftRef.content_schema?.schema_id !== "penny.produced-artifact-draft.v2" ||
    input.draftRef.content_schema.schema_version !== 2 ||
    input.productRef.kind !== "semantic-core" ||
    input.productRef.phase !== "sealing_artifact" ||
    input.productRef.producer !== "host:artifact-sealer" ||
    input.productRef.content_schema?.schema_id !== PRODUCT_IDENTITY.producedArtifact.schema_id ||
    input.productRef.content_schema.schema_version !==
      PRODUCT_IDENTITY.producedArtifact.schema_version ||
    refs.some((ref) => ref.branch_id !== null) ||
    new Set(refs.map((ref) => ref.artifact_id)).size !== refs.length
  ) {
    throw new Error("Produce current-product subject refs disagree");
  }
}

export function produceQualityReceiptId(
  body: Omit<ProduceQualityReceipt, "receipt_id">
): `pqrc_${string}` {
  return `pqrc_${sha256(canonicalJson(body))}`;
}

export function validateProduceQualityReceipt(value: unknown): ProduceQualityReceipt {
  const receipt = validateSkillSchema(ProduceQualityReceiptSchema, value, "ProduceQualityReceipt");
  assertOpaqueId(receipt.run_id, "ProduceQualityReceipt.run_id");
  assertRfc3339Utc(receipt.created_at, "ProduceQualityReceipt.created_at");
  assertCommonSubjectRefs({
    runId: receipt.run_id,
    requestRef: receipt.request_ref,
    approachRef: receipt.approach_ref,
    decisionRef: receipt.decision_ref,
    draftRef: receipt.draft_ref,
    productRef: receipt.product_ref,
  });
  if (
    receipt.carren_report_ref.run_id !== receipt.run_id ||
    receipt.carren_report_ref.kind !== "agent-output" ||
    receipt.carren_report_ref.phase !== "critiquing_artifact" ||
    receipt.carren_report_ref.producer !== "agent:carren" ||
    receipt.carren_report_ref.branch_id !== null
  ) {
    throw new Error("ProduceQualityReceipt Carren report role disagrees");
  }
  validateEffectEvidenceGraph(receipt.effect_evidence, {
    runId: receipt.run_id,
    phases: PRODUCE_EFFECT_PHASES,
  });
  const { receipt_id: receiptId, ...body } = receipt;
  assertDerived(receiptId, "pqrc_", body, "ProduceQualityReceipt");
  return receipt;
}

export function produceValidityReceiptId(
  body: Omit<ProduceValidityReceipt, "receipt_id">
): `pvrc_${string}` {
  return `pvrc_${sha256(canonicalJson(body))}`;
}

export function validateProduceValidityReceipt(value: unknown): ProduceValidityReceipt {
  const receipt = validateSkillSchema(
    ProduceValidityReceiptSchema,
    value,
    "ProduceValidityReceipt"
  );
  assertOpaqueId(receipt.run_id, "ProduceValidityReceipt.run_id");
  assertRfc3339Utc(receipt.created_at, "ProduceValidityReceipt.created_at");
  assertCommonSubjectRefs({
    runId: receipt.run_id,
    requestRef: receipt.request_ref,
    approachRef: receipt.approach_ref,
    decisionRef: receipt.decision_ref,
    draftRef: receipt.draft_ref,
    productRef: receipt.product_ref,
  });
  if (
    receipt.carren_report_ref.run_id !== receipt.run_id ||
    receipt.carren_report_ref.kind !== "agent-output" ||
    receipt.carren_report_ref.phase !== "critiquing_artifact" ||
    receipt.carren_report_ref.producer !== "agent:carren" ||
    receipt.vera_report_ref.run_id !== receipt.run_id ||
    receipt.vera_report_ref.kind !== "agent-output" ||
    receipt.vera_report_ref.phase !== "verifying_artifact" ||
    receipt.vera_report_ref.producer !== "agent:vera" ||
    receipt.quality_receipt_ref.run_id !== receipt.run_id ||
    receipt.quality_receipt_ref.kind !== "produce-quality-receipt" ||
    receipt.quality_receipt_ref.phase !== "admitting_artifact" ||
    receipt.quality_receipt_ref.branch_id !== "quality" ||
    receipt.quality_receipt_ref.producer !== "host:produce-receipt-authority"
  ) {
    throw new Error("ProduceValidityReceipt review or quality-receipt roles disagree");
  }
  validateEffectEvidenceGraph(receipt.effect_evidence, {
    runId: receipt.run_id,
    phases: PRODUCE_EFFECT_PHASES,
  });
  const { receipt_id: receiptId, ...body } = receipt;
  assertDerived(receiptId, "pvrc_", body, "ProduceValidityReceipt");
  return receipt;
}

export function produceProductIntegrityId(
  body: Omit<ProduceProductIntegrity, "integrity_id">
): `pair_${string}` {
  return `pair_${sha256(canonicalJson(body))}`;
}

export function validateProduceProductIntegrity(value: unknown): ProduceProductIntegrity {
  const integrity = validateSkillSchema(
    ProduceProductIntegritySchema,
    value,
    "ProduceProductIntegrity"
  );
  if (canonicalJson(integrity.checks) !== canonicalJson(PRODUCE_INTEGRITY_CHECKS)) {
    throw new Error("ProduceProductIntegrity checks are incomplete or reordered");
  }
  const runId = integrity.product_ref.run_id;
  assertCommonSubjectRefs({
    runId,
    requestRef: integrity.request_ref,
    approachRef: integrity.approach_ref,
    decisionRef: integrity.decision_ref,
    draftRef: integrity.draft_ref,
    productRef: integrity.product_ref,
  });
  const refs = [
    integrity.request_ref,
    integrity.approach_ref,
    integrity.draft_ref,
    integrity.product_ref,
    integrity.carren_report_ref,
    integrity.vera_report_ref,
    integrity.quality_receipt_ref,
    integrity.validity_receipt_ref,
  ];
  if (
    refs.some((ref) => ref.run_id !== runId) ||
    new Set(refs.map((ref) => ref.artifact_id)).size !== refs.length ||
    integrity.carren_report_ref.phase !== "critiquing_artifact" ||
    integrity.carren_report_ref.producer !== "agent:carren" ||
    integrity.vera_report_ref.phase !== "verifying_artifact" ||
    integrity.vera_report_ref.producer !== "agent:vera" ||
    integrity.quality_receipt_ref.kind !== "produce-quality-receipt" ||
    integrity.quality_receipt_ref.branch_id !== "quality" ||
    integrity.validity_receipt_ref.kind !== "produce-validity-receipt" ||
    integrity.validity_receipt_ref.branch_id !== "validity"
  ) {
    throw new Error("ProduceProductIntegrity exact artifact roles disagree");
  }
  validateEffectEvidenceGraph(integrity.effect_evidence, {
    runId,
    phases: PRODUCE_EFFECT_PHASES,
  });
  const { integrity_id: integrityId, ...body } = integrity;
  assertDerived(integrityId, "pair_", body, "ProduceProductIntegrity");
  return integrity;
}

export function produceProductEnvelopeId(
  body: Omit<ProduceProductEnvelope, "envelope_id">
): `paenv_${string}` {
  return `paenv_${sha256(canonicalJson(body))}`;
}

export function validateProduceProductEnvelope(value: unknown): ProduceProductEnvelope {
  const envelope = validateSkillSchema(
    ProduceProductEnvelopeSchema,
    value,
    "ProduceProductEnvelope"
  );
  assertOpaqueId(envelope.run_id, "ProduceProductEnvelope.run_id");
  assertCommonSubjectRefs({
    runId: envelope.run_id,
    requestRef: envelope.request_ref,
    approachRef: envelope.approach_ref,
    decisionRef: envelope.decision_ref,
    draftRef: envelope.draft_ref,
    productRef: envelope.product_ref,
  });
  const refs = [
    envelope.request_ref,
    envelope.approach_ref,
    envelope.draft_ref,
    envelope.product_ref,
    envelope.carren_report_ref,
    envelope.vera_report_ref,
    envelope.quality_receipt_ref,
    envelope.validity_receipt_ref,
    envelope.integrity_ref,
  ];
  if (
    refs.some((ref) => ref.run_id !== envelope.run_id) ||
    new Set(refs.map((ref) => ref.artifact_id)).size !== refs.length ||
    envelope.carren_report_ref.phase !== "critiquing_artifact" ||
    envelope.vera_report_ref.phase !== "verifying_artifact" ||
    envelope.quality_receipt_ref.kind !== "produce-quality-receipt" ||
    envelope.validity_receipt_ref.kind !== "produce-validity-receipt" ||
    envelope.integrity_ref.kind !== "produce-product-integrity" ||
    envelope.integrity_ref.phase !== "admitting_artifact" ||
    envelope.integrity_ref.branch_id !== "integrity" ||
    envelope.integrity_ref.producer !== "host:produce-product-validator"
  ) {
    throw new Error("ProduceProductEnvelope exact artifact roles disagree");
  }
  validateEffectEvidenceGraph(envelope.effect_evidence, {
    runId: envelope.run_id,
    phases: PRODUCE_EFFECT_PHASES,
  });
  const { envelope_id: envelopeId, ...body } = envelope;
  assertDerived(envelopeId, "paenv_", body, "ProduceProductEnvelope");
  return envelope;
}

export function validateProduceEvidenceBundle(input: {
  readonly runId: string;
  readonly phases: readonly string[];
  readonly product: unknown;
  readonly qualityReceipt: unknown;
  readonly validityReceipt: unknown;
  readonly integrity: unknown;
  readonly envelope: unknown;
}): { readonly contract_version: 2; readonly effect_evidence: EffectEvidenceGraphV1 } {
  const artifacts = [
    input.product,
    input.qualityReceipt,
    input.validityReceipt,
    input.integrity,
    input.envelope,
  ];
  if (
    !artifacts.every(
      (value) =>
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        "schema_version" in value &&
        value.schema_version === PRODUCT_IDENTITY.producedArtifact.schema_version
    )
  ) {
    throw new Error(
      "PRODUCE_VERSION_PAIRING_UNSUPPORTED: only current Produce evidence artifacts are accepted"
    );
  }
  const product = validateProducedArtifact(input.product);
  const quality = validateProduceQualityReceipt(input.qualityReceipt);
  const validity = validateProduceValidityReceipt(input.validityReceipt);
  const integrity = validateProduceProductIntegrity(input.integrity);
  const envelope = validateProduceProductEnvelope(input.envelope);
  const graphJson = canonicalJson(quality.effect_evidence);
  if (
    product.effect_evidence.assurance === "policy_violation" ||
    quality.effect_evidence.assurance === "policy_violation" ||
    canonicalJson(validity.effect_evidence) !== graphJson ||
    canonicalJson(integrity.effect_evidence) !== graphJson ||
    canonicalJson(envelope.effect_evidence) !== graphJson ||
    integrity.product_effect_evidence_sha256 !== effectEvidenceSha256(product.effect_evidence)
  ) {
    throw new Error("Produce effect-evidence lineage diverged across receipts/integrity/envelope");
  }
  if (canonicalJson(input.phases) !== canonicalJson(PRODUCE_EFFECT_PHASES)) {
    throw new Error("Produce evidence bundle scope does not match the active phase contract");
  }
  validateEffectEvidenceGraph(quality.effect_evidence, {
    runId: input.runId,
    phases: PRODUCE_EFFECT_PHASES,
  });
  return { contract_version: 2, effect_evidence: quality.effect_evidence };
}

const FindingSchema = Type.String({ minLength: 1, maxLength: 4_096 });
const FindingsSchema = Type.Array(FindingSchema, { maxItems: 32 });
const EvidenceSchema = Type.Array(FindingSchema, { minItems: 1, maxItems: 64 });
const StrategyDeltaSchema = Type.String({ minLength: 1, maxLength: 4_096 });
const QualityFindingSchema = Type.Object(
  {
    severity: Type.Union([Type.Literal("minor"), Type.Literal("major"), Type.Literal("critical")]),
    message: FindingSchema,
  },
  { additionalProperties: false }
);
const MinorQualityFindingSchema = Type.Object(
  { severity: Type.Literal("minor"), message: FindingSchema },
  { additionalProperties: false }
);

export const ProduceQualityReviewSummarySchema = Type.Union([
  Type.Object(
    {
      verdict: Type.Literal("APPROVE"),
      gap_kind: Type.Literal("none"),
      repair_owner: Type.Literal("none"),
      findings: Type.Array(MinorQualityFindingSchema, { maxItems: 32 }),
      evidence: EvidenceSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      verdict: Type.Literal("FAIL"),
      gap_kind: Type.Literal("quality_gap"),
      repair_owner: Type.Literal("skribble"),
      findings: Type.Array(QualityFindingSchema, { minItems: 1, maxItems: 32 }),
      evidence: EvidenceSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  ),
]);

function validityFailureSchema(
  gapKind: "brief_gap" | "artifact_product_gap",
  owner: "ida" | "skribble"
) {
  return Type.Object(
    {
      verdict: Type.Literal("FAIL"),
      gap_kind: Type.Literal(gapKind),
      repair_owner: Type.Literal(owner),
      findings: Type.Array(FindingSchema, { minItems: 1, maxItems: 32 }),
      evidence: EvidenceSchema,
      strategy_delta: StrategyDeltaSchema,
    },
    { additionalProperties: false }
  );
}

export const ProduceValidityReviewSummarySchema = Type.Union([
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
  validityFailureSchema("brief_gap", "ida"),
  validityFailureSchema("artifact_product_gap", "skribble"),
]);

const MechanicalChecks = [
  "canonical_product",
  "content_sha256",
  "canonical_json_when_applicable",
  "exact_request_coverage",
  "exact_draft_and_source_lineage",
  "effect_graph_shape",
] as const;
export const ProduceMechanicalChecksSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.produce-mechanical-checks.v1"),
    schema_version: Type.Literal(1),
    status: Type.Literal("PASS"),
    run_id: OpaqueIdSchema,
    request_ref: ArtifactRefSchema,
    approach_ref: ArtifactRefSchema,
    decision_ref: ArtifactRefSchema,
    draft_ref: ArtifactRefSchema,
    product_ref: ArtifactRefSchema,
    checks: Type.Tuple(MechanicalChecks.map((check) => Type.Literal(check))),
    product_effect_evidence_sha256: Sha256Schema,
    scope: Type.Literal("host_mechanical_only_not_semantic_or_effect_absence"),
  },
  { additionalProperties: false }
);
export function validateProduceMechanicalChecks(value: unknown) {
  return validateSkillSchema(ProduceMechanicalChecksSchema, value, "ProduceMechanicalChecks");
}
export const PRODUCE_MECHANICAL_CHECK_NAMES = MechanicalChecks;

/** V2 contains judgment only. Exact operands belong to the host assignment/receipt lineage. */
function produceReviewCoreSchema(kind: "quality" | "validity") {
  return Type.Object(
    {
      schema_version: Type.Literal(2),
      review_kind: Type.Literal(kind),
      confidence: ConfidenceSchema,
      review:
        kind === "quality" ? ProduceQualityReviewSummarySchema : ProduceValidityReviewSummarySchema,
    },
    { additionalProperties: false }
  );
}
const ProduceReviewCoreSchema = Type.Union([
  produceReviewCoreSchema("quality"),
  produceReviewCoreSchema("validity"),
]);
function validateReviewSummary(value: unknown) {
  // Keep confidence in the wire, but out of the registered phase details.
  const record = validateSkillSchema(
    Type.Record(Type.String(), Type.Unknown()),
    value,
    "review SUMMARY"
  );
  const { confidence, ...details } = record;
  const parsedConfidence = validateSkillSchema(ConfidenceSchema, confidence, "review confidence");
  const review = validateSkillSchema(
    Type.Union([ProduceQualityReviewSummarySchema, ProduceValidityReviewSummarySchema]),
    details,
    "review details"
  );
  return { confidence: parsedConfidence, ...review };
}
/** Immutable review meaning is the closed core, never free prose or repaired routing.
 * Host normalization accepts JSON whitespace/order, not missing or changed values.
 * Any present redundant SUMMARY is independently parsed and must agree in full.
 * Routing repair cannot salvage an invalid original or strengthen its meaning.
 * Parsing V2 is NOT approval: callers must prove exact host assignment/source lineage. */
export function parsePersistedProduceReview(
  bytes: Uint8Array,
  input: {
    readonly state: "critiquing_artifact" | "verifying_artifact";
    readonly routingRepairSummary?: unknown;
  }
) {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_PERSISTED_PRODUCE_DRAFT_BYTES) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", ["review size violation"]);
  }
  const body = Buffer.from(bytes);
  if (body.includes(0)) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", ["review NUL violation"]);
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
  } catch {
    throw new ProduceDraftValidationError("FRAMING_INVALID", ["review is not strict UTF-8"]);
  }
  const prefix = "PRODUCE_REVIEW:";
  if (text.includes("\ufeff") || !text.startsWith(prefix)) {
    throw new ProduceDraftValidationError("FRAMING_INVALID", ["review prefix or BOM violation"]);
  }
  let parsedCore: ReturnType<typeof parseProduceReviewJson>;
  let redundant: unknown;
  let hasRedundant = false;
  try {
    parsedCore = parseProduceReviewJson(text, prefix.length);
    const tail = text.slice(parsedCore.end);
    const separator = /^[ \t\r\n]*/u.exec(tail)?.[0] ?? "";
    if (separator.length !== tail.length) {
      if (!separator.includes("\n") || !tail.slice(separator.length).startsWith(SUMMARY_PREFIX)) {
        throw new Error("unexpected content after review core");
      }
      const footer = parseProduceReviewJson(
        text,
        parsedCore.end + separator.length + SUMMARY_PREFIX.length
      );
      if (!/^[ \t\r\n]*$/u.test(text.slice(footer.end))) throw new Error("trailing review content");
      redundant = footer.value;
      hasRedundant = true;
    }
  } catch {
    throw new ProduceDraftValidationError("JSON_INVALID", [
      "review JSON or framing is invalid or ambiguous",
    ]);
  }
  const core = validateSkillSchema(ProduceReviewCoreSchema, parsedCore.value, "ProduceReviewCore");
  const summary = validateReviewSummary({ confidence: core.confidence, ...core.review });
  // Repaired routing is never authority to discard a contradictory/malformed original footer.
  for (const candidate of [
    ...(hasRedundant ? [redundant] : []),
    ...(input.routingRepairSummary === undefined ? [] : [input.routingRepairSummary]),
  ]) {
    if (canonicalJson(validateReviewSummary(candidate)) !== canonicalJson(summary)) {
      throw new ProduceDraftValidationError("SEMANTIC_INVALID", [
        "redundant review SUMMARY contradicts core",
      ]);
    }
  }
  if (
    core.review_kind !== (input.state === "critiquing_artifact" ? "quality" : "validity") ||
    canonicalJson({ confidence: core.confidence, ...core.review }) !== canonicalJson(summary)
  ) {
    throw new ProduceDraftValidationError("SEMANTIC_INVALID", [
      "immutable review core, review phase and routed SUMMARY must agree exactly",
    ]);
  }
  return { core, summary };
}
export function produceReviewPromptContract(kind: "quality" | "validity") {
  return canonicalJson({
    wire: "PRODUCE_REVIEW:<closed-JSON>; optional newline-separated SUMMARY:<closed-JSON>; JSON whitespace and key order are immaterial; no duplicate decoded keys, BOM, NUL, prose, fences or trailing content",
    projection_contract: "penny.produce-review-semantic-projection.v1",
    maximum_output_bytes: MAX_PERSISTED_PRODUCE_DRAFT_BYTES,
    json_complexity: { maximum_depth: 16, maximum_values: 4096 },
    core_schema: produceReviewCoreSchema(kind),
    binding:
      "Host binds exact current operands from the captured assignment and signed source lineage. The closed review core rejects artifact refs, IDs, digests and metadata fields. Parsing alone is never approval.",
    summary:
      "Host derives confidence plus the COMPLETE review object from validated original bytes; no model-authored SUMMARY is required. If present it must independently parse and equal all core fields, including ordered arrays. Invalid original framing/meaning cannot be salvaged by routing repair.",
  });
}
