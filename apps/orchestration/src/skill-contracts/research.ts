import { PRODUCT_IDENTITY } from "./product-identities.js";
import { TextDecoder } from "node:util";

import { Type, type Static } from "typebox";

import { canonicalJson, sha256 } from "../checkpointer.js";
import {
  ArtifactRefSchema,
  type ArtifactRef,
  type InputArtifacts,
  type JsonValue,
} from "../contracts.js";
import {
  ArtifactIdSchema,
  OpaqueIdSchema,
  Rfc3339UtcSchema,
  SchemaIdSchema,
  Sha256Schema,
  SkillSchemaValidationError,
  TextSchema,
  assertDerivedId,
  assertOpaqueId,
  assertRfc3339Utc,
  assertText,
  assertUnique,
  validateSkillSchema,
} from "./common.js";

const QUESTION_BYTES = 32_768;
const CONTEXT_SOURCE_BYTES = 32_768;
const CONTEXT_TOTAL_BYTES = 131_072;
const MAX_SCOPE_ITEMS = 32;
const MAX_CONTEXT_BINDINGS = 9;
const MAX_INPUT_PRODUCTS = 8;
const MAX_CLAIMS = 512;
const MAX_SOURCES = 512;
const MAX_EVIDENCE = 2_048;
const MAX_FINDINGS = 128;
/** Mirrors CatalogWorkerContinuityMetadataV1Schema.input_artifacts; contract-tested. */
export const RESEARCH_HISTORY_HANDOFF_MAX_ARTIFACTS = 256;
/** Unchanged GroundedSynthesis active-provenance capacity, not a history window. */
export const RESEARCH_CORE_MAX_EVIDENCE_ARTIFACTS = 64;

export class ResearchEvidenceCapacityError extends SkillSchemaValidationError {
  constructor(detail: string) {
    super("Research evidence capacity", [detail]);
    this.name = "ResearchEvidenceCapacityError";
  }
}
export const MAX_RESEARCH_SEMANTIC_DRAFT_BYTES = 1_048_576;
const HOST_LIVENESS_FIELDS = new Set([
  "max_steps",
  "total_phase_repair_invocations",
  "model_turns_per_worker",
  "model_turns_per_run",
  "tool_calls_per_worker",
  "tool_calls_per_run",
  "external_calls_per_worker",
  "external_calls_per_run",
  "worker_wall_clock_ms",
  "run_wall_clock_ms",
  "malformed_results_per_state_branch",
  "identical_malformed_digest_limit",
  "protocol_errors_per_worker",
  "identical_protocol_digest_limit",
]);
const ScopeSchema = Type.Object(
  {
    include: Type.Array(TextSchema({ maxBytes: QUESTION_BYTES }), {
      maxItems: MAX_SCOPE_ITEMS,
      uniqueItems: true,
    }),
    exclude: Type.Array(TextSchema({ maxBytes: QUESTION_BYTES }), {
      maxItems: MAX_SCOPE_ITEMS,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false }
);

const BudgetOverridesSchema = Type.Object(
  {
    max_sub_queries: Type.Optional(Type.Integer({ minimum: 1, maximum: 64 })),
    max_fan_width: Type.Optional(Type.Integer({ minimum: 1, maximum: 64 })),
    total_research_rounds: Type.Optional(
      Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })
    ),
    max_evaluator_attempts_per_loop: Type.Optional(
      Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })
    ),
    critique_passes: Type.Optional(Type.Integer({ minimum: 0, maximum: 2 })),
  },
  { additionalProperties: false }
);

const ContextSlotSchema = Type.Union([
  Type.Literal("domain_guidance"),
  Type.Literal("standard_guidance"),
  Type.Literal("output_shape_guidance"),
]);
export type ResearchContextSlot = Static<typeof ContextSlotSchema>;

const VersionedDocumentBindingSchema = Type.Object(
  {
    slot: ContextSlotSchema,
    binding_kind: Type.Literal("versioned_document"),
    selected_by: Type.Union([Type.Literal("caller"), Type.Literal("host")]),
    source_id: OpaqueIdSchema,
    document_id: OpaqueIdSchema,
    revision_id: OpaqueIdSchema,
    expected_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);

const ApprovedKbResultBindingSchema = Type.Object(
  {
    slot: ContextSlotSchema,
    binding_kind: Type.Literal("approved_kb_result"),
    selected_by: Type.Union([Type.Literal("caller"), Type.Literal("host")]),
    source_id: OpaqueIdSchema,
    kb_profile_id: OpaqueIdSchema,
    result_id: OpaqueIdSchema,
    expected_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);

const CallerInputBindingSchema = Type.Object(
  {
    slot: Type.Literal("output_shape_guidance"),
    binding_kind: Type.Literal("caller_input"),
    selected_by: Type.Literal("caller"),
    source_id: OpaqueIdSchema,
    content: TextSchema({ minBytes: 1, maxBytes: QUESTION_BYTES, multiline: true }),
  },
  { additionalProperties: false }
);

export const ResearchContextBindingRequestSchema = Type.Union([
  VersionedDocumentBindingSchema,
  ApprovedKbResultBindingSchema,
  CallerInputBindingSchema,
]);
export type ResearchContextBindingRequest = Static<typeof ResearchContextBindingRequestSchema>;

const ResearchInputProductSchema = Type.Object(
  {
    port_name: Type.Literal("prior_grounded_synthesis"),
    artifact_ref: ArtifactRefSchema,
  },
  { additionalProperties: false }
);

export const ResearchRequestSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.research-request.v1"),
    schema_version: Type.Literal(1),
    question: TextSchema({ minBytes: 1, maxBytes: QUESTION_BYTES, multiline: true }),
    scope: ScopeSchema,
    mode: Type.Union([
      Type.Literal("quick"),
      Type.Literal("standard"),
      Type.Literal("deep"),
      Type.Null(),
    ]),
    verification_model_override: Type.Union([OpaqueIdSchema, Type.Null()]),
    budget_overrides: BudgetOverridesSchema,
    context_bindings: Type.Array(ResearchContextBindingRequestSchema, {
      maxItems: MAX_CONTEXT_BINDINGS,
    }),
    input_products: Type.Array(ResearchInputProductSchema, {
      maxItems: MAX_INPUT_PRODUCTS,
    }),
  },
  { additionalProperties: false }
);
export type ResearchRequest = Static<typeof ResearchRequestSchema>;

/** Closed caller constraints shared by start admission and generated invocation docs. */
export const ResearchCallerConstraintsSchema = Type.Object(
  {
    mode: Type.Optional(ResearchRequestSchema.properties.mode),
    scope: Type.Optional(Type.Partial(ScopeSchema)),
    verification_model_override: Type.Optional(
      ResearchRequestSchema.properties.verification_model_override
    ),
    budget_overrides: Type.Optional(BudgetOverridesSchema),
    max_sub_queries: BudgetOverridesSchema.properties.max_sub_queries,
    max_fan_width: BudgetOverridesSchema.properties.max_fan_width,
    total_research_rounds: BudgetOverridesSchema.properties.total_research_rounds,
    max_evaluator_attempts_per_loop:
      BudgetOverridesSchema.properties.max_evaluator_attempts_per_loop,
    critique_passes: BudgetOverridesSchema.properties.critique_passes,
    context_bindings: Type.Optional(ResearchRequestSchema.properties.context_bindings),
  },
  { additionalProperties: false }
);

function assertContextBinding(binding: ResearchContextBindingRequest, index: number): void {
  assertOpaqueId(binding.source_id, `research request context_bindings[${index}].source_id`);
  if (binding.binding_kind === "versioned_document") {
    assertOpaqueId(binding.document_id, `research request context_bindings[${index}].document_id`);
    assertOpaqueId(binding.revision_id, `research request context_bindings[${index}].revision_id`);
  } else if (binding.binding_kind === "approved_kb_result") {
    assertOpaqueId(
      binding.kb_profile_id,
      `research request context_bindings[${index}].kb_profile_id`
    );
    assertOpaqueId(binding.result_id, `research request context_bindings[${index}].result_id`);
  } else {
    assertText(binding.content, `research request context_bindings[${index}].content`, {
      minBytes: 1,
      maxBytes: QUESTION_BYTES,
      multiline: true,
      trimmedNonEmpty: true,
    });
  }
}

export function validateResearchRequest(value: unknown): ResearchRequest {
  const request = validateSkillSchema(ResearchRequestSchema, value, "ResearchRequest");
  assertText(request.question, "ResearchRequest.question", {
    minBytes: 1,
    maxBytes: QUESTION_BYTES,
    multiline: true,
    trimmedNonEmpty: true,
  });
  for (const [listName, values] of [
    ["include", request.scope.include],
    ["exclude", request.scope.exclude],
  ] as const) {
    for (const [index, item] of values.entries()) {
      assertText(item, `ResearchRequest.scope.${listName}[${index}]`, {
        maxBytes: QUESTION_BYTES,
        multiline: true,
      });
    }
    assertUnique(values, `ResearchRequest.scope.${listName}`);
  }
  const include = new Set(request.scope.include);
  const overlap = request.scope.exclude.find((item) => include.has(item));
  if (overlap !== undefined) {
    throw new SkillSchemaValidationError("ResearchRequest.scope", [
      `include and exclude overlap at '${overlap}'`,
    ]);
  }
  const counts: Record<ResearchContextSlot, number> = {
    domain_guidance: 0,
    standard_guidance: 0,
    output_shape_guidance: 0,
  };
  const sources: string[] = [];
  for (const [index, binding] of request.context_bindings.entries()) {
    assertContextBinding(binding, index);
    counts[binding.slot] += 1;
    sources.push(binding.source_id);
  }
  if (
    counts.domain_guidance > 4 ||
    counts.standard_guidance > 4 ||
    counts.output_shape_guidance > 1
  ) {
    throw new SkillSchemaValidationError("ResearchRequest.context_bindings", [
      "slot limits are domain<=4, standard<=4, output-shape<=1",
    ]);
  }
  assertUnique(sources, "ResearchRequest.context_bindings source IDs");
  const productIds = request.input_products.map((product) => product.artifact_ref.artifact_id);
  assertUnique(productIds, "ResearchRequest.input_products artifact refs");
  if (request.verification_model_override !== null) {
    assertOpaqueId(request.verification_model_override, "ResearchRequest verification model");
  }
  return request;
}

function parseBudgetOverrides(
  constraints: Static<typeof ResearchCallerConstraintsSchema>
): ResearchRequest["budget_overrides"] {
  const overrides: ResearchRequest["budget_overrides"] = { ...constraints.budget_overrides };
  for (const key of [
    "max_sub_queries",
    "max_fan_width",
    "total_research_rounds",
    "max_evaluator_attempts_per_loop",
    "critique_passes",
  ] as const) {
    const supplied = constraints[key];
    if (supplied === undefined) continue;
    if (overrides[key] !== undefined && overrides[key] !== supplied) {
      throw new SkillSchemaValidationError("research budget overrides", [
        `${key} is supplied with conflicting values`,
      ]);
    }
    overrides[key] = supplied;
  }
  return overrides;
}

function isTypedGroundedSynthesisRef(binding: InputArtifacts["artifacts"][number]): boolean {
  return (
    binding.ref.kind === "semantic-core" &&
    binding.ref.content_schema?.schema_id === PRODUCT_IDENTITY.groundedSynthesis.schema_id &&
    binding.ref.content_schema.schema_version === PRODUCT_IDENTITY.groundedSynthesis.schema_version
  );
}

export function canonicalizeResearchRequest(input: {
  readonly question: string;
  readonly constraints: Readonly<Record<string, JsonValue>>;
  readonly inputArtifacts?: InputArtifacts;
}): ResearchRequest {
  if (Object.hasOwn(input.constraints, "rigor_escalation")) {
    throw new SkillSchemaValidationError("research constraints", [
      "rigor_escalation is not a supported request field",
    ]);
  }
  const forbiddenHost = Object.keys(input.constraints).filter((key) =>
    HOST_LIVENESS_FIELDS.has(key)
  );
  if (forbiddenHost.length > 0) {
    throw new SkillSchemaValidationError("research constraints", [
      `host liveness fields are not caller-supplied: ${forbiddenHost.sort().join(", ")}`,
    ]);
  }
  const constraints = validateSkillSchema(
    ResearchCallerConstraintsSchema,
    input.constraints,
    "research constraints"
  );
  const bindings = input.inputArtifacts?.artifacts ?? [];
  if (bindings.some(({ ref }) => ref.kind === "agent-output" && ref.content_schema === undefined)) {
    throw new SkillSchemaValidationError("research input artifacts", [
      "untyped agent-output is not accepted; the context port requires an exact schema identity",
    ]);
  }
  const slots = bindings.map((binding) => binding.slot);
  const refIds = bindings.map((binding) => binding.ref.artifact_id);
  assertUnique(slots, "research input artifact slots");
  assertUnique(refIds, "research input artifact refs");
  const products = bindings.filter(isTypedGroundedSynthesisRef).map((binding) => ({
    port_name: "prior_grounded_synthesis" as const,
    artifact_ref: binding.ref,
  }));
  if (products.length > MAX_INPUT_PRODUCTS) {
    throw new SkillSchemaValidationError("research input products", ["at most 8 are allowed"]);
  }
  const question = input.question.normalize("NFC");
  const request = validateResearchRequest({
    schema_id: "penny.research-request.v1",
    schema_version: 1,
    question,
    scope: {
      include: (constraints.scope?.include ?? []).map((item) => item.normalize("NFC")),
      exclude: (constraints.scope?.exclude ?? []).map((item) => item.normalize("NFC")),
    },
    mode: constraints.mode ?? null,
    verification_model_override: constraints.verification_model_override ?? null,
    budget_overrides: parseBudgetOverrides(constraints),
    context_bindings: constraints.context_bindings ?? [],
    input_products: products,
  });
  return request;
}

export function researchRequestSha256(request: ResearchRequest): string {
  return sha256(canonicalJson(validateResearchRequest(request)));
}

/** Project canonical request values onto existing checkpoint fields, not caller aliases. */
export function researchRuntimeConstraints(
  requestValue: ResearchRequest
): Record<string, JsonValue> {
  const request = validateResearchRequest(requestValue);
  const verificationModel = request.verification_model_override;
  return {
    ...(request.mode === null ? {} : { mode: request.mode }),
    ...(verificationModel === null ? {} : { validate_model: verificationModel }),
    ...(request.budget_overrides.max_sub_queries === undefined
      ? {}
      : { max_sub_queries: request.budget_overrides.max_sub_queries }),
    ...(request.budget_overrides.max_fan_width === undefined
      ? {}
      : { max_fan_width: request.budget_overrides.max_fan_width }),
    ...(request.budget_overrides.total_research_rounds === undefined
      ? {}
      : { max_research_rounds: request.budget_overrides.total_research_rounds }),
    ...(request.budget_overrides.max_evaluator_attempts_per_loop === undefined
      ? {}
      : { max_iterations: request.budget_overrides.max_evaluator_attempts_per_loop }),
    ...(request.budget_overrides.critique_passes === undefined
      ? {}
      : { critique_passes: request.budget_overrides.critique_passes }),
    ...((): Record<string, JsonValue> => {
      const caller = request.context_bindings.find(
        (binding) => binding.binding_kind === "caller_input"
      );
      return caller?.binding_kind === "caller_input" ? { report_format: caller.content } : {};
    })(),
  };
}

const ResearchStateSchema = Type.Union([
  Type.Literal("planning"),
  Type.Literal("critiquing_plan"),
  Type.Literal("researching"),
  Type.Literal("synthesizing"),
  Type.Literal("critiquing_report"),
  Type.Literal("validating"),
]);
export type ResearchContextConsumerState = Static<typeof ResearchStateSchema>;

const DocumentRevisionSchema = Type.Object(
  {
    kind: Type.Literal("document"),
    document_id: OpaqueIdSchema,
    revision_id: OpaqueIdSchema,
  },
  { additionalProperties: false }
);
const ApprovedKbRevisionSchema = Type.Object(
  {
    kind: Type.Literal("approved_kb"),
    kb_profile_id: OpaqueIdSchema,
    result_id: OpaqueIdSchema,
    approval_id: OpaqueIdSchema,
    approval_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);
const CallerRevisionSchema = Type.Object(
  {
    kind: Type.Literal("caller"),
    request_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);
const FreshnessSchema = Type.Union([
  Type.Object({ status: Type.Literal("not_time_sensitive") }, { additionalProperties: false }),
  Type.Object(
    {
      status: Type.Literal("current"),
      observed_at: Rfc3339UtcSchema,
      valid_through: Rfc3339UtcSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      status: Type.Literal("stale"),
      observed_at: Rfc3339UtcSchema,
      stale_at: Rfc3339UtcSchema,
    },
    { additionalProperties: false }
  ),
]);
const ConflictSchema = Type.Union([
  Type.Object({ status: Type.Literal("none") }, { additionalProperties: false }),
  Type.Object(
    {
      status: Type.Literal("resolved"),
      source_ids: Type.Array(OpaqueIdSchema, { minItems: 2, maxItems: 9, uniqueItems: true }),
      winner_source_id: OpaqueIdSchema,
      rationale_sha256: Sha256Schema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      status: Type.Literal("unresolved"),
      source_ids: Type.Array(OpaqueIdSchema, { minItems: 2, maxItems: 9, uniqueItems: true }),
    },
    { additionalProperties: false }
  ),
]);

export const ContextEligibilitySchema = Type.Union([
  Type.Object(
    {
      status: Type.Literal("eligible"),
      checked_at: Rfc3339UtcSchema,
      valid_from: Rfc3339UtcSchema,
      valid_through: Rfc3339UtcSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      status: Type.Literal("ineligible"),
      checked_at: Rfc3339UtcSchema,
      reason_code: OpaqueIdSchema,
    },
    { additionalProperties: false }
  ),
]);
export type ContextEligibility = Static<typeof ContextEligibilitySchema>;

export const ContextApprovalSchema = Type.Union([
  Type.Object({ status: Type.Literal("not_required") }, { additionalProperties: false }),
  Type.Object(
    {
      status: Type.Literal("approved"),
      checked_at: Rfc3339UtcSchema,
      valid_from: Rfc3339UtcSchema,
      valid_through: Rfc3339UtcSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      status: Type.Literal("revoked"),
      checked_at: Rfc3339UtcSchema,
      reason_code: OpaqueIdSchema,
    },
    { additionalProperties: false }
  ),
]);
export type ContextApproval = Static<typeof ContextApprovalSchema>;

const ResolverAdmissionSchema = Type.Object(
  {
    authority_kind: Type.Literal("resolver_v2"),
    resolver_schema_id: Type.Literal("penny.research-context-resolution.v2"),
    resolver_schema_version: Type.Literal(2),
    eligibility: ContextEligibilitySchema,
    approval: ContextApprovalSchema,
  },
  { additionalProperties: false }
);
const CallerFixedAdmissionSchema = Type.Object(
  { authority_kind: Type.Literal("caller_fixed") },
  { additionalProperties: false }
);

const ContextSourceRefProperties = {
  source_kind: Type.Union([
    Type.Literal("versioned_document"),
    Type.Literal("approved_kb_result"),
    Type.Literal("caller_input"),
  ]),
  source_id: OpaqueIdSchema,
  slot: ContextSlotSchema,
  role: Type.Union([
    Type.Literal("normative"),
    Type.Literal("advisory"),
    Type.Literal("evidentiary"),
    Type.Literal("caller_constraint"),
  ]),
  scope_id: OpaqueIdSchema,
  content: Type.Object(
    {
      sha256: Sha256Schema,
      utf8_bytes: Type.Integer({ minimum: 1, maximum: CONTEXT_SOURCE_BYTES }),
      media_type: Type.Union([
        Type.Literal("text/plain"),
        Type.Literal("text/markdown"),
        Type.Literal("application/json"),
      ]),
    },
    { additionalProperties: false }
  ),
  revision: Type.Union([DocumentRevisionSchema, ApprovedKbRevisionSchema, CallerRevisionSchema]),
  freshness: FreshnessSchema,
  upstream_locators: Type.Array(
    Type.Object(
      {
        source_id: OpaqueIdSchema,
        locator: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: false }),
      },
      { additionalProperties: false }
    ),
    { maxItems: 64 }
  ),
  provider: Type.Object(
    {
      provider_id: OpaqueIdSchema,
      configuration_sha256: Sha256Schema,
      eligibility_record_id: OpaqueIdSchema,
      eligibility_sha256: Sha256Schema,
    },
    { additionalProperties: false }
  ),
  verification_disposition: Type.Union([
    Type.Literal("accepted_for_scope"),
    Type.Literal("advisory_only"),
    Type.Literal("requires_independent_verification"),
    Type.Literal("caller_constraint"),
  ]),
  conflict: ConflictSchema,
  consumer_states: Type.Array(ResearchStateSchema, {
    minItems: 1,
    maxItems: 6,
    uniqueItems: true,
  }),
};

export const AdmittedContextSourceRefSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.context-source-ref.v2"),
    schema_version: Type.Literal(2),
    ...ContextSourceRefProperties,
    admission: Type.Union([ResolverAdmissionSchema, CallerFixedAdmissionSchema]),
  },
  { additionalProperties: false }
);
export type AdmittedContextSourceRef = Static<typeof AdmittedContextSourceRefSchema>;

const CurrentResolutionCommonProperties = {
  schema_id: Type.Literal("penny.research-context-resolution.v2"),
  schema_version: Type.Literal(2),
  source_id: OpaqueIdSchema,
  content: Type.Unknown(),
  media_type: ContextSourceRefProperties.content.properties.media_type,
  role: ContextSourceRefProperties.role,
  scope_id: OpaqueIdSchema,
  freshness: FreshnessSchema,
  upstream_locators: ContextSourceRefProperties.upstream_locators,
  provider: ContextSourceRefProperties.provider,
  verification_disposition: ContextSourceRefProperties.verification_disposition,
  conflict: ConflictSchema,
  eligibility: ContextEligibilitySchema,
};

export const ResolvedVersionedDocumentSchema = Type.Object(
  {
    ...CurrentResolutionCommonProperties,
    source_kind: Type.Literal("versioned_document"),
    revision: DocumentRevisionSchema,
    approval: Type.Object(
      { status: Type.Literal("not_required") },
      { additionalProperties: false }
    ),
  },
  { additionalProperties: false }
);
export const ResolvedApprovedKbResultSchema = Type.Object(
  {
    ...CurrentResolutionCommonProperties,
    source_kind: Type.Literal("approved_kb_result"),
    revision: ApprovedKbRevisionSchema,
    approval: Type.Union([
      Type.Object(
        {
          status: Type.Literal("approved"),
          checked_at: Rfc3339UtcSchema,
          valid_from: Rfc3339UtcSchema,
          valid_through: Rfc3339UtcSchema,
        },
        { additionalProperties: false }
      ),
      Type.Object(
        {
          status: Type.Literal("revoked"),
          checked_at: Rfc3339UtcSchema,
          reason_code: OpaqueIdSchema,
        },
        { additionalProperties: false }
      ),
    ]),
  },
  { additionalProperties: false }
);
export const ResolvedContextSchema = Type.Union([
  ResolvedVersionedDocumentSchema,
  ResolvedApprovedKbResultSchema,
]);
type ResolvedVersionedDocumentWire = Static<typeof ResolvedVersionedDocumentSchema>;
type ResolvedApprovedKbResultWire = Static<typeof ResolvedApprovedKbResultSchema>;
export type ResolvedVersionedDocument = Omit<ResolvedVersionedDocumentWire, "content"> & {
  readonly content: string | Uint8Array;
};
export type ResolvedApprovedKbResult = Omit<ResolvedApprovedKbResultWire, "content"> & {
  readonly content: string | Uint8Array;
};
export type ResolvedContext = ResolvedVersionedDocument | ResolvedApprovedKbResult;
type WithoutContent<T> = T extends { readonly content: unknown } ? Omit<T, "content"> : never;
export type ResolvedContextMetadata = WithoutContent<ResolvedContext>;

export interface ValidatedContextUse {
  readonly content: string;
  readonly current: ResolvedContextMetadata;
  readonly validated_at: string;
}

export const CONTEXT_CONSUMER_STATES: Readonly<
  Record<ResearchContextSlot, readonly ResearchContextConsumerState[]>
> = {
  domain_guidance: [
    "planning",
    "critiquing_plan",
    "researching",
    "synthesizing",
    "critiquing_report",
    "validating",
  ],
  standard_guidance: [
    "planning",
    "critiquing_plan",
    "researching",
    "synthesizing",
    "critiquing_report",
    "validating",
  ],
  output_shape_guidance: ["synthesizing", "critiquing_report", "validating"],
};

function assertContextSourceRefMetadata(
  source: StoredContextSourceRef,
  boundSourceIds: readonly string[],
  label: string
): void {
  assertOpaqueId(source.source_id, `${label}.source_id`);
  assertOpaqueId(source.scope_id, `${label}.scope_id`);
  assertOpaqueId(source.provider.provider_id, `${label}.provider.provider_id`);
  assertOpaqueId(source.provider.eligibility_record_id, `${label}.provider.eligibility_record_id`);
  for (const [index, upstream] of source.upstream_locators.entries()) {
    assertOpaqueId(upstream.source_id, `${label}.upstream_locators[${index}].source_id`);
    assertText(upstream.locator, `${label}.upstream_locators[${index}].locator`, {
      minBytes: 1,
      maxBytes: 2_048,
      multiline: false,
      trimmedNonEmpty: true,
    });
  }
  if (source.freshness.status === "current") {
    assertRfc3339Utc(source.freshness.observed_at, `${label} freshness observed_at`);
    assertRfc3339Utc(source.freshness.valid_through, `${label} freshness valid_through`);
    if (Date.parse(source.freshness.valid_through) < Date.parse(source.freshness.observed_at)) {
      throw new SkillSchemaValidationError(`${label} freshness`, [
        "valid_through precedes observed_at",
      ]);
    }
  }
  if (source.freshness.status === "stale") {
    throw new SkillSchemaValidationError(`${label} freshness`, [
      "stale context is not admitted to a worker",
    ]);
  }
  if (source.conflict.status === "unresolved") {
    throw new SkillSchemaValidationError(`${label} conflict`, [
      "unresolved conflicts are not admitted to a worker",
    ]);
  }
  if (source.conflict.status === "resolved") {
    assertUnique(source.conflict.source_ids, `${label} conflict sources`);
    const allowed = new Set(
      boundSourceIds.length === 0 ? source.conflict.source_ids : boundSourceIds
    );
    if (
      !source.conflict.source_ids.every((sourceId) => allowed.has(sourceId)) ||
      !source.conflict.source_ids.includes(source.conflict.winner_source_id) ||
      !allowed.has(source.conflict.winner_source_id)
    ) {
      throw new SkillSchemaValidationError(`${label} conflict`, [
        "resolved conflicts may name only bound sources and one bound winner",
      ]);
    }
  }
  if (source.source_kind === "approved_kb_result") {
    if (
      source.role !== "advisory" ||
      source.revision.kind !== "approved_kb" ||
      source.upstream_locators.length === 0 ||
      !["advisory_only", "requires_independent_verification"].includes(
        source.verification_disposition
      )
    ) {
      throw new SkillSchemaValidationError(`${label} approved KB source`, [
        "approved KB context must remain advisory, approved, located, and independently bounded",
      ]);
    }
  } else if (source.source_kind === "versioned_document") {
    if (
      source.revision.kind !== "document" ||
      source.role === "caller_constraint" ||
      source.verification_disposition === "caller_constraint"
    ) {
      throw new SkillSchemaValidationError(`${label} document source`, [
        "document revision, role, and disposition disagree",
      ]);
    }
  } else if (
    source.revision.kind !== "caller" ||
    source.role !== "caller_constraint" ||
    source.slot !== "output_shape_guidance" ||
    source.verification_disposition !== "caller_constraint"
  ) {
    throw new SkillSchemaValidationError(`${label} caller source`, [
      "caller input must be an output-shape caller constraint",
    ]);
  }
  const expectedConsumers = CONTEXT_CONSUMER_STATES[source.slot];
  if (canonicalJson(source.consumer_states) !== canonicalJson(expectedConsumers)) {
    throw new SkillSchemaValidationError(`${label} consumer_states`, [
      "consumer states do not equal the frozen slot projection",
    ]);
  }
}

function assertIntervalStructure(
  value: {
    readonly checked_at: string;
    readonly valid_from: string;
    readonly valid_through: string;
  },
  label: string
): void {
  assertRfc3339Utc(value.checked_at, `${label}.checked_at`);
  assertRfc3339Utc(value.valid_from, `${label}.valid_from`);
  assertRfc3339Utc(value.valid_through, `${label}.valid_through`);
  const checkedAt = Date.parse(value.checked_at);
  const validFrom = Date.parse(value.valid_from);
  const validThrough = Date.parse(value.valid_through);
  if (validThrough <= validFrom || checkedAt > validThrough) {
    throw new SkillSchemaValidationError(label, [
      "validity must be a non-empty [valid_from, valid_through) interval and checked_at may not follow it",
    ]);
  }
}

function assertEligibilityStructure(value: ContextEligibility, label: string): void {
  assertRfc3339Utc(value.checked_at, `${label}.checked_at`);
  if (value.status === "eligible") {
    assertIntervalStructure(value, label);
  } else {
    assertOpaqueId(value.reason_code, `${label}.reason_code`);
  }
}

function assertApprovalStructure(value: ContextApproval, label: string): void {
  if (value.status === "not_required") return;
  assertRfc3339Utc(value.checked_at, `${label}.checked_at`);
  if (value.status === "approved") {
    assertIntervalStructure(value, label);
  } else {
    assertOpaqueId(value.reason_code, `${label}.reason_code`);
  }
}

export function validateAdmittedContextSourceRef(
  value: unknown,
  boundSourceIds: readonly string[] = []
): AdmittedContextSourceRef {
  const source = validateSkillSchema(
    AdmittedContextSourceRefSchema,
    value,
    "AdmittedContextSourceRef"
  );
  assertContextSourceRefMetadata(source, boundSourceIds, "AdmittedContextSourceRef");
  const { admission } = source;
  if (source.source_kind === "caller_input") {
    if (admission.authority_kind !== "caller_fixed") {
      throw new SkillSchemaValidationError("AdmittedContextSourceRef admission", [
        "caller input must remain fixed caller-owned context without external approval",
      ]);
    }
    return source;
  }
  if (admission.authority_kind !== "resolver_v2") {
    throw new SkillSchemaValidationError("AdmittedContextSourceRef admission", [
      "external context requires resolver-v2 admission metadata",
    ]);
  }
  assertEligibilityStructure(
    admission.eligibility,
    "AdmittedContextSourceRef admission eligibility"
  );
  assertApprovalStructure(admission.approval, "AdmittedContextSourceRef admission approval");
  if (admission.eligibility.status !== "eligible") {
    throw new SkillSchemaValidationError("AdmittedContextSourceRef admission", [
      "provider marked the source ineligible",
    ]);
  }
  if (
    (source.source_kind === "approved_kb_result" && admission.approval.status !== "approved") ||
    (source.source_kind === "versioned_document" && admission.approval.status !== "not_required")
  ) {
    throw new SkillSchemaValidationError("AdmittedContextSourceRef admission", [
      "approval state does not match the source kind",
    ]);
  }
  return source;
}

// Replay only: old selections pin these exact metadata bytes. Never use this schema
// for new bindings or treat historical metadata as a current eligibility decision.
const HistoricalContextSourceRefSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.context-source-ref.v1"),
    schema_version: Type.Literal(1),
    ...ContextSourceRefProperties,
  },
  { additionalProperties: false }
);
export type StoredContextSourceRef =
  | Static<typeof HistoricalContextSourceRefSchema>
  | AdmittedContextSourceRef;

/** Decode an existing owner-stored envelope using its exact manifest version. */
export function decodeStoredContextSourceRef(
  value: unknown,
  schemaVersion: 1 | 2
): StoredContextSourceRef {
  if (schemaVersion === 2) return validateAdmittedContextSourceRef(value);
  const label = "historical ContextSourceRefV1";
  const source = validateSkillSchema(HistoricalContextSourceRefSchema, value, label);
  assertContextSourceRefMetadata(source, [], label);
  return source;
}

function assertResolutionMetadata(resolution: ResolvedContext): void {
  assertOpaqueId(resolution.source_id, "ResolvedContext.source_id");
  assertOpaqueId(resolution.scope_id, "ResolvedContext.scope_id");
  assertOpaqueId(resolution.provider.provider_id, "ResolvedContext.provider.provider_id");
  assertOpaqueId(
    resolution.provider.eligibility_record_id,
    "ResolvedContext.provider.eligibility_record_id"
  );
  for (const [index, upstream] of resolution.upstream_locators.entries()) {
    assertOpaqueId(upstream.source_id, `ResolvedContext.upstream_locators[${index}].source_id`);
    assertText(upstream.locator, `ResolvedContext.upstream_locators[${index}].locator`, {
      minBytes: 1,
      maxBytes: 2_048,
      multiline: false,
      trimmedNonEmpty: true,
    });
  }
  if (resolution.freshness.status === "current") {
    assertRfc3339Utc(resolution.freshness.observed_at, "ResolvedContext freshness observed_at");
    assertRfc3339Utc(resolution.freshness.valid_through, "ResolvedContext freshness valid_through");
    if (
      Date.parse(resolution.freshness.valid_through) <= Date.parse(resolution.freshness.observed_at)
    ) {
      throw new SkillSchemaValidationError("ResolvedContext freshness", [
        "valid_through must follow observed_at",
      ]);
    }
  } else if (resolution.freshness.status === "stale") {
    assertRfc3339Utc(resolution.freshness.observed_at, "ResolvedContext freshness observed_at");
    assertRfc3339Utc(resolution.freshness.stale_at, "ResolvedContext freshness stale_at");
    if (Date.parse(resolution.freshness.stale_at) < Date.parse(resolution.freshness.observed_at)) {
      throw new SkillSchemaValidationError("ResolvedContext freshness", [
        "stale_at precedes observed_at",
      ]);
    }
  }
  assertEligibilityStructure(resolution.eligibility, "ResolvedContext eligibility");
  assertApprovalStructure(resolution.approval, "ResolvedContext approval");
  if (resolution.conflict.status !== "none") {
    assertUnique(resolution.conflict.source_ids, "ResolvedContext conflict sources");
  }
  if (resolution.source_kind === "versioned_document") {
    if (
      resolution.role === "caller_constraint" ||
      resolution.verification_disposition === "caller_constraint" ||
      resolution.approval.status !== "not_required"
    ) {
      throw new SkillSchemaValidationError("ResolvedContext document source", [
        "document role, disposition, or approval state disagrees",
      ]);
    }
  } else if (
    resolution.role !== "advisory" ||
    resolution.upstream_locators.length === 0 ||
    !["advisory_only", "requires_independent_verification"].includes(
      resolution.verification_disposition
    )
  ) {
    throw new SkillSchemaValidationError("ResolvedContext approved KB source", [
      "approved KB context must remain advisory, located, and carry current approval state",
    ]);
  }
}

export function validateResolvedContext(value: unknown): ResolvedContext {
  const resolution = validateSkillSchema(ResolvedContextSchema, value, "ResolvedContext");
  const content = resolution.content;
  if (typeof content !== "string" && !(content instanceof Uint8Array)) {
    throw new SkillSchemaValidationError("ResolvedContext.content", [
      "content must be a string or Uint8Array",
    ]);
  }
  const validated = { ...resolution, content };
  assertResolutionMetadata(validated);
  return validated;
}

function assertActiveInterval(
  value: {
    readonly checked_at: string;
    readonly valid_from: string;
    readonly valid_through: string;
  },
  now: number,
  label: string
): void {
  const checkedAt = Date.parse(value.checked_at);
  const validFrom = Date.parse(value.valid_from);
  const validThrough = Date.parse(value.valid_through);
  if (checkedAt > now) {
    throw new SkillSchemaValidationError(label, ["checked_at is in the future"]);
  }
  if (now < validFrom) {
    throw new SkillSchemaValidationError(label, ["validity has not started"]);
  }
  if (now >= validThrough) {
    throw new SkillSchemaValidationError(label, [
      "validity expired at the exclusive valid_through boundary",
    ]);
  }
}

function assertFreshAtUse(freshness: ResolvedContext["freshness"], now: number): void {
  if (freshness.status === "not_time_sensitive") return;
  if (freshness.status === "stale") {
    throw new SkillSchemaValidationError("resolved research context freshness", [
      "source is currently stale",
    ]);
  }
  const observedAt = Date.parse(freshness.observed_at);
  const validThrough = Date.parse(freshness.valid_through);
  if (observedAt > now) {
    throw new SkillSchemaValidationError("resolved research context freshness", [
      "observed_at is in the future",
    ]);
  }
  if (now >= validThrough) {
    throw new SkillSchemaValidationError("resolved research context freshness", [
      "freshness expired at the exclusive valid_through boundary",
    ]);
  }
}

function assertConflictEligibleAtUse(
  conflict: ResolvedContext["conflict"],
  sourceId: string,
  boundSourceIds: readonly string[]
): void {
  if (conflict.status === "none") return;
  if (conflict.status === "unresolved") {
    throw new SkillSchemaValidationError("resolved research context conflict", [
      "source has a current unresolved conflict",
    ]);
  }
  const allowed = new Set(boundSourceIds);
  if (
    !conflict.source_ids.every((candidate) => allowed.has(candidate)) ||
    !conflict.source_ids.includes(conflict.winner_source_id) ||
    conflict.winner_source_id !== sourceId
  ) {
    throw new SkillSchemaValidationError("resolved research context conflict", [
      "current conflict does not select this source from the bound source set",
    ]);
  }
}

/**
 * The single pure use-time check for externally revocable context. `now` is
 * injected, valid_from is inclusive, and valid_through is exclusive.
 */
export function validateContextSourceUse(input: {
  readonly source: StoredContextSourceRef;
  readonly resolution: unknown;
  readonly now: number;
  readonly boundSourceIds: readonly string[];
}): ValidatedContextUse {
  // Admission and exact stored-envelope decoding validate shape and admission metadata.
  // Recheck the semantic metadata against the sources actually bound for this use.
  const { source } = input;
  assertContextSourceRefMetadata(
    source,
    input.boundSourceIds,
    `ContextSourceRefV${source.schema_version}`
  );
  if (source.source_kind === "caller_input") {
    throw new SkillSchemaValidationError("resolved research context", [
      "fixed caller context does not use an external resolver approval",
    ]);
  }
  if (!Number.isSafeInteger(input.now) || input.now < 0) {
    throw new SkillSchemaValidationError("resolved research context clock", [
      "now must be a non-negative integer Unix millisecond instant",
    ]);
  }
  const resolution = validateResolvedContext(input.resolution);
  const admittedIdentity = canonicalJson({
    source_kind: source.source_kind,
    source_id: source.source_id,
    role: source.role,
    scope_id: source.scope_id,
    media_type: source.content.media_type,
    revision: source.revision,
    verification_disposition: source.verification_disposition,
    provider_id: source.provider.provider_id,
    provider_configuration_sha256: source.provider.configuration_sha256,
  });
  const currentIdentity = canonicalJson({
    source_kind: resolution.source_kind,
    source_id: resolution.source_id,
    role: resolution.role,
    scope_id: resolution.scope_id,
    media_type: resolution.media_type,
    revision: resolution.revision,
    verification_disposition: resolution.verification_disposition,
    provider_id: resolution.provider.provider_id,
    provider_configuration_sha256: resolution.provider.configuration_sha256,
  });
  if (admittedIdentity !== currentIdentity) {
    throw new SkillSchemaValidationError("resolved research context identity", [
      "source, revision, approval, scope, role, media type, verification disposition, or provider identity drifted",
    ]);
  }
  assertFreshAtUse(resolution.freshness, input.now);
  if (resolution.eligibility.status !== "eligible") {
    throw new SkillSchemaValidationError("resolved research context eligibility", [
      `provider marked the source ineligible (${resolution.eligibility.reason_code})`,
    ]);
  }
  assertActiveInterval(resolution.eligibility, input.now, "resolved research context eligibility");
  if (resolution.source_kind === "approved_kb_result") {
    if (resolution.approval.status !== "approved") {
      throw new SkillSchemaValidationError("resolved research context approval", [
        `approval is ${resolution.approval.status}`,
      ]);
    }
    assertActiveInterval(resolution.approval, input.now, "resolved research context approval");
  }
  assertConflictEligibleAtUse(resolution.conflict, source.source_id, input.boundSourceIds);
  const bytes = assertResolvedContextContent(source, resolution.content);
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new SkillSchemaValidationError("resolved research context", [
      `source '${source.source_id}' is not valid UTF-8`,
    ]);
  }
  const { content: _content, ...current } = resolution;
  return {
    content,
    current,
    validated_at: new Date(input.now).toISOString(),
  };
}

export function assertResolvedContextContent(
  source: StoredContextSourceRef,
  content: string | Uint8Array
): Buffer {
  const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content);
  if (
    bytes.length > CONTEXT_SOURCE_BYTES ||
    bytes.length !== source.content.utf8_bytes ||
    sha256(bytes) !== source.content.sha256
  ) {
    throw new SkillSchemaValidationError("resolved research context", [
      "content digest or UTF-8 byte length does not match its safe envelope",
    ]);
  }
  return bytes;
}

export function assertContextOverlayBudget(sources: readonly StoredContextSourceRef[]): void {
  const total = sources.reduce((sum, source) => sum + source.content.utf8_bytes, 0);
  if (total > CONTEXT_TOTAL_BYTES) {
    throw new SkillSchemaValidationError("research context overlay", [
      "resolved overlay exceeds 128 KiB",
    ]);
  }
}

const StableId = (prefix: string) => Type.String({ pattern: `^${prefix}-[0-9]{4}$` });
const ConfidenceValueSchema = Type.Number({ minimum: 0, maximum: 1 });

const ClaimSchema = Type.Object(
  {
    claim_id: StableId("claim"),
    statement: TextSchema({ minBytes: 1, maxBytes: QUESTION_BYTES, multiline: true }),
    claim_kind: Type.Union([
      Type.Literal("fact"),
      Type.Literal("inference"),
      Type.Literal("recommendation"),
    ]),
    support_status: Type.Union([
      Type.Literal("supported"),
      Type.Literal("qualified"),
      Type.Literal("unsupported"),
    ]),
    confidence: ConfidenceValueSchema,
    evidence_ids: Type.Array(StableId("evidence"), { maxItems: 128, uniqueItems: true }),
    qualifications: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
      maxItems: 64,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false }
);
const SourceSchema = Type.Object(
  {
    source_id: StableId("source"),
    source_kind: Type.Union([
      Type.Literal("primary"),
      Type.Literal("secondary"),
      Type.Literal("context"),
    ]),
    role: Type.Union([
      Type.Literal("normative"),
      Type.Literal("evidentiary"),
      Type.Literal("advisory"),
    ]),
    tier: Type.Integer({ minimum: 1, maximum: 3 }),
    title: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: false }),
    locator: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: false }),
    published_at: Type.Optional(Rfc3339UtcSchema),
    observed_at: Type.Optional(Rfc3339UtcSchema),
  },
  { additionalProperties: false }
);
const EvidenceSchema = Type.Object(
  {
    evidence_id: StableId("evidence"),
    source_id: StableId("source"),
    locator: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: false }),
    excerpt_sha256: Sha256Schema,
    evidence_artifact_id: ArtifactIdSchema,
    relation: Type.Union([
      Type.Literal("supports"),
      Type.Literal("contradicts"),
      Type.Literal("contextualizes"),
    ]),
  },
  { additionalProperties: false }
);
const ContradictionSchema = Type.Object(
  {
    contradiction_id: StableId("contradiction"),
    claim_ids: Type.Array(StableId("claim"), { minItems: 1, maxItems: 32, uniqueItems: true }),
    evidence_ids: Type.Array(StableId("evidence"), {
      minItems: 2,
      maxItems: 32,
      uniqueItems: true,
    }),
    status: Type.Union([
      Type.Literal("resolved"),
      Type.Literal("qualified"),
      Type.Literal("unresolved"),
    ]),
  },
  { additionalProperties: false }
);
const GapSchema = Type.Object(
  {
    gap_id: StableId("gap"),
    statement: TextSchema({ minBytes: 1, maxBytes: QUESTION_BYTES, multiline: true }),
    affected_claim_ids: Type.Array(StableId("claim"), { maxItems: 128, uniqueItems: true }),
    gap_kind: Type.Union([
      Type.Literal("researchable"),
      Type.Literal("caller_decision"),
      Type.Literal("irreducible"),
    ]),
    blocking: Type.Boolean(),
  },
  { additionalProperties: false }
);
const UncertaintySchema = Type.Object(
  {
    uncertainty_id: StableId("uncertainty"),
    statement: TextSchema({ minBytes: 1, maxBytes: QUESTION_BYTES, multiline: true }),
    affected_claim_ids: Type.Array(StableId("claim"), { maxItems: 128, uniqueItems: true }),
    disposition: Type.Union([Type.Literal("qualified"), Type.Literal("blocking")]),
  },
  { additionalProperties: false }
);
const NarrativeSectionSchema = Type.Object(
  {
    section_id: StableId("section"),
    heading: TextSchema({ minBytes: 1, maxBytes: 512, multiline: false }),
    body: TextSchema({ minBytes: 1, maxBytes: 65_536, multiline: true }),
    claim_ids: Type.Array(StableId("claim"), { maxItems: MAX_CLAIMS, uniqueItems: true }),
    evidence_ids: Type.Array(StableId("evidence"), {
      maxItems: MAX_EVIDENCE,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false }
);

const ResearchSemanticDraftSourceSchema = Type.Object(
  {
    source_kind: SourceSchema.properties.source_kind,
    role: SourceSchema.properties.role,
    tier: SourceSchema.properties.tier,
    title: SourceSchema.properties.title,
    locator: SourceSchema.properties.locator,
    published_at: SourceSchema.properties.published_at,
    observed_at: SourceSchema.properties.observed_at,
  },
  { additionalProperties: false }
);
const ResearchSemanticDraftEvidenceSchema = Type.Object(
  {
    source_index: Type.Integer({ minimum: 0, maximum: MAX_SOURCES - 1 }),
    evidence_artifact_slot: Type.Integer({
      minimum: 0,
      maximum: RESEARCH_HISTORY_HANDOFF_MAX_ARTIFACTS - 1,
    }),
    locator: EvidenceSchema.properties.locator,
    excerpt: TextSchema({ minBytes: 1, maxBytes: QUESTION_BYTES, multiline: true }),
    relation: EvidenceSchema.properties.relation,
  },
  { additionalProperties: false }
);
const ResearchSemanticDraftClaimSchema = Type.Object(
  {
    statement: ClaimSchema.properties.statement,
    claim_kind: ClaimSchema.properties.claim_kind,
    support_status: ClaimSchema.properties.support_status,
    confidence: ClaimSchema.properties.confidence,
    evidence_indexes: Type.Array(Type.Integer({ minimum: 0, maximum: MAX_EVIDENCE - 1 }), {
      maxItems: 128,
      uniqueItems: true,
    }),
    qualifications: ClaimSchema.properties.qualifications,
  },
  { additionalProperties: false }
);
const ResearchSemanticDraftContradictionSchema = Type.Object(
  {
    claim_indexes: Type.Array(Type.Integer({ minimum: 0, maximum: MAX_CLAIMS - 1 }), {
      minItems: 1,
      maxItems: 32,
      uniqueItems: true,
    }),
    evidence_indexes: Type.Array(Type.Integer({ minimum: 0, maximum: MAX_EVIDENCE - 1 }), {
      minItems: 2,
      maxItems: 32,
      uniqueItems: true,
    }),
    status: ContradictionSchema.properties.status,
  },
  { additionalProperties: false }
);
const ResearchSemanticDraftGapSchema = Type.Object(
  {
    statement: GapSchema.properties.statement,
    affected_claim_indexes: Type.Array(Type.Integer({ minimum: 0, maximum: MAX_CLAIMS - 1 }), {
      maxItems: 128,
      uniqueItems: true,
    }),
    gap_kind: GapSchema.properties.gap_kind,
    blocking: GapSchema.properties.blocking,
  },
  { additionalProperties: false }
);
const ResearchSemanticDraftUncertaintySchema = Type.Object(
  {
    statement: UncertaintySchema.properties.statement,
    affected_claim_indexes: Type.Array(Type.Integer({ minimum: 0, maximum: MAX_CLAIMS - 1 }), {
      maxItems: 128,
      uniqueItems: true,
    }),
    disposition: UncertaintySchema.properties.disposition,
  },
  { additionalProperties: false }
);
const ResearchSemanticDraftSectionSchema = Type.Object(
  {
    heading: NarrativeSectionSchema.properties.heading,
    body: NarrativeSectionSchema.properties.body,
    claim_indexes: Type.Array(Type.Integer({ minimum: 0, maximum: MAX_CLAIMS - 1 }), {
      maxItems: MAX_CLAIMS,
      uniqueItems: true,
    }),
    evidence_indexes: Type.Array(Type.Integer({ minimum: 0, maximum: MAX_EVIDENCE - 1 }), {
      maxItems: MAX_EVIDENCE,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false }
);

export const ResearchSemanticDraftSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.research-semantic-draft.v1"),
    schema_version: Type.Literal(1),
    title: Type.String({ minLength: 1, maxLength: 512 }),
    executive_summary: TextSchema({
      minBytes: 1,
      maxBytes: QUESTION_BYTES,
      multiline: true,
    }),
    sources: Type.Array(ResearchSemanticDraftSourceSchema, {
      minItems: 1,
      maxItems: MAX_SOURCES,
    }),
    evidence: Type.Array(ResearchSemanticDraftEvidenceSchema, {
      minItems: 1,
      maxItems: MAX_EVIDENCE,
    }),
    claims: Type.Array(ResearchSemanticDraftClaimSchema, {
      minItems: 1,
      maxItems: MAX_CLAIMS,
    }),
    contradictions: Type.Array(ResearchSemanticDraftContradictionSchema, { maxItems: 256 }),
    unresolved_gaps: Type.Array(ResearchSemanticDraftGapSchema, { maxItems: 256 }),
    irreducible_uncertainties: Type.Array(ResearchSemanticDraftUncertaintySchema, {
      maxItems: 256,
    }),
    sections: Type.Array(ResearchSemanticDraftSectionSchema, { minItems: 1, maxItems: 64 }),
  },
  { additionalProperties: false }
);
export type ResearchSemanticDraft = Static<typeof ResearchSemanticDraftSchema>;

function assertDraftIndexes(
  values: readonly number[],
  upperExclusive: number,
  label: string
): void {
  const dangling = values.find((value) => value >= upperExclusive);
  if (dangling !== undefined) {
    throw new SkillSchemaValidationError(label, [
      `index ${dangling} does not resolve within 0..${Math.max(upperExclusive - 1, 0)}`,
    ]);
  }
}

export function validateResearchSemanticDraft(
  value: unknown,
  encodedByteLength?: number
): ResearchSemanticDraft {
  const draft = validateSkillSchema(ResearchSemanticDraftSchema, value, "ResearchSemanticDraft");
  const canonicalByteLength = Buffer.byteLength(canonicalJson(draft), "utf8");
  const measuredByteLength = encodedByteLength ?? canonicalByteLength;
  if (
    !Number.isSafeInteger(measuredByteLength) ||
    measuredByteLength < 1 ||
    measuredByteLength > MAX_RESEARCH_SEMANTIC_DRAFT_BYTES ||
    canonicalByteLength > MAX_RESEARCH_SEMANTIC_DRAFT_BYTES
  ) {
    throw new SkillSchemaValidationError("ResearchSemanticDraft bytes", [
      `draft exceeds the ${MAX_RESEARCH_SEMANTIC_DRAFT_BYTES} byte limit`,
    ]);
  }
  assertText(draft.title, "ResearchSemanticDraft.title", {
    minBytes: 1,
    maxBytes: 512,
    multiline: false,
    trimmedNonEmpty: true,
  });
  assertText(draft.executive_summary, "ResearchSemanticDraft.executive_summary", {
    minBytes: 1,
    maxBytes: QUESTION_BYTES,
    multiline: true,
    trimmedNonEmpty: true,
  });
  for (const [index, source] of draft.sources.entries()) {
    assertText(source.title, `ResearchSemanticDraft.sources[${index}].title`, {
      minBytes: 1,
      maxBytes: 2_048,
      multiline: false,
      trimmedNonEmpty: true,
    });
    assertText(source.locator, `ResearchSemanticDraft.sources[${index}].locator`, {
      minBytes: 1,
      maxBytes: 4_096,
      multiline: false,
      trimmedNonEmpty: true,
    });
    if (source.published_at !== undefined) {
      assertRfc3339Utc(source.published_at, `ResearchSemanticDraft.sources[${index}].published_at`);
    }
    if (source.observed_at !== undefined) {
      assertRfc3339Utc(source.observed_at, `ResearchSemanticDraft.sources[${index}].observed_at`);
    }
  }
  for (const [index, evidence] of draft.evidence.entries()) {
    assertDraftIndexes(
      [evidence.source_index],
      draft.sources.length,
      `ResearchSemanticDraft.evidence[${index}].source_index`
    );
    assertText(evidence.locator, `ResearchSemanticDraft.evidence[${index}].locator`, {
      minBytes: 1,
      maxBytes: 4_096,
      multiline: false,
      trimmedNonEmpty: true,
    });
    assertText(evidence.excerpt, `ResearchSemanticDraft.evidence[${index}].excerpt`, {
      minBytes: 1,
      maxBytes: QUESTION_BYTES,
      multiline: true,
      trimmedNonEmpty: true,
    });
  }
  for (const [index, claim] of draft.claims.entries()) {
    assertDraftIndexes(
      claim.evidence_indexes,
      draft.evidence.length,
      `ResearchSemanticDraft.claims[${index}].evidence_indexes`
    );
    assertText(claim.statement, `ResearchSemanticDraft.claims[${index}].statement`, {
      minBytes: 1,
      maxBytes: QUESTION_BYTES,
      multiline: true,
      trimmedNonEmpty: true,
    });
    for (const [qualificationIndex, qualification] of claim.qualifications.entries()) {
      assertText(
        qualification,
        `ResearchSemanticDraft.claims[${index}].qualifications[${qualificationIndex}]`,
        { minBytes: 1, maxBytes: 4_096, multiline: true, trimmedNonEmpty: true }
      );
    }
    if (
      claim.support_status === "supported" &&
      !claim.evidence_indexes.some(
        (evidenceIndex) => draft.evidence[evidenceIndex]?.relation === "supports"
      )
    ) {
      throw new SkillSchemaValidationError(`ResearchSemanticDraft.claims[${index}]`, [
        "supported claims require supporting evidence",
      ]);
    }
    if (claim.support_status === "qualified" && claim.qualifications.length === 0) {
      throw new SkillSchemaValidationError(`ResearchSemanticDraft.claims[${index}]`, [
        "qualified claims require an explicit qualification",
      ]);
    }
  }
  for (const [index, contradiction] of draft.contradictions.entries()) {
    assertDraftIndexes(
      contradiction.claim_indexes,
      draft.claims.length,
      `ResearchSemanticDraft.contradictions[${index}].claim_indexes`
    );
    assertDraftIndexes(
      contradiction.evidence_indexes,
      draft.evidence.length,
      `ResearchSemanticDraft.contradictions[${index}].evidence_indexes`
    );
  }
  for (const [index, gap] of draft.unresolved_gaps.entries()) {
    assertDraftIndexes(
      gap.affected_claim_indexes,
      draft.claims.length,
      `ResearchSemanticDraft.unresolved_gaps[${index}].affected_claim_indexes`
    );
    assertText(gap.statement, `ResearchSemanticDraft.unresolved_gaps[${index}].statement`, {
      minBytes: 1,
      maxBytes: QUESTION_BYTES,
      multiline: true,
      trimmedNonEmpty: true,
    });
  }
  for (const [index, uncertainty] of draft.irreducible_uncertainties.entries()) {
    assertDraftIndexes(
      uncertainty.affected_claim_indexes,
      draft.claims.length,
      `ResearchSemanticDraft.irreducible_uncertainties[${index}].affected_claim_indexes`
    );
    assertText(
      uncertainty.statement,
      `ResearchSemanticDraft.irreducible_uncertainties[${index}].statement`,
      { minBytes: 1, maxBytes: QUESTION_BYTES, multiline: true, trimmedNonEmpty: true }
    );
  }
  for (const [index, section] of draft.sections.entries()) {
    assertDraftIndexes(
      section.claim_indexes,
      draft.claims.length,
      `ResearchSemanticDraft.sections[${index}].claim_indexes`
    );
    assertDraftIndexes(
      section.evidence_indexes,
      draft.evidence.length,
      `ResearchSemanticDraft.sections[${index}].evidence_indexes`
    );
    assertText(section.heading, `ResearchSemanticDraft.sections[${index}].heading`, {
      minBytes: 1,
      maxBytes: 512,
      multiline: false,
      trimmedNonEmpty: true,
    });
    assertText(section.body, `ResearchSemanticDraft.sections[${index}].body`, {
      minBytes: 1,
      maxBytes: 65_536,
      multiline: true,
      trimmedNonEmpty: true,
    });
  }
  return draft;
}

export function researchSemanticDraftPromptContract(): string {
  return canonicalJson({
    schema: ResearchSemanticDraftSchema,
    draft_bytes: {
      encoding: "UTF-8 JSON",
      maximum: MAX_RESEARCH_SEMANTIC_DRAFT_BYTES,
      canonical_serialization_required: false,
      response_framing: "draft JSON value, one LF, then the closed SUMMARY line",
    },
    local_indexes: {
      base: 0,
      ids: "owner-assigned deterministically by array order",
      evidence_artifact_slot:
        "stable index into the complete owner-supplied considered Echo history",
    },
    evidence_working_set: {
      considered_history:
        "all exact Echo artifacts, including earlier revisions; no summaries or truncation",
      active_provenance:
        "distinct artifacts actually cited by draft evidence slots, in history order",
      maximum_active_artifacts: RESEARCH_CORE_MAX_EVIDENCE_ARTIFACTS,
      capacity:
        "one bounded core, not unlimited partitioning; omit no material conflict or scope obligation to fit",
    },
    owner_fields_forbidden: [
      "request",
      "provenance",
      "stable global IDs",
      "artifact IDs",
      "digests or excerpt hashes",
    ],
    host_semantic_validator: "validateResearchSemanticDraft",
  });
}

export const GroundedSynthesisSchema = Type.Object(
  {
    schema_id: Type.Literal(PRODUCT_IDENTITY.groundedSynthesis.schema_id),
    schema_version: Type.Literal(PRODUCT_IDENTITY.groundedSynthesis.schema_version),
    request: Type.Object(
      {
        request_sha256: Sha256Schema,
        normalized_question: TextSchema({
          minBytes: 1,
          maxBytes: QUESTION_BYTES,
          multiline: true,
        }),
        scope: ScopeSchema,
      },
      { additionalProperties: false }
    ),
    title: TextSchema({ minBytes: 1, maxBytes: 512, multiline: false }),
    executive_summary: TextSchema({ minBytes: 1, maxBytes: QUESTION_BYTES, multiline: true }),
    claims: Type.Array(ClaimSchema, { minItems: 1, maxItems: MAX_CLAIMS }),
    sources: Type.Array(SourceSchema, { minItems: 1, maxItems: MAX_SOURCES }),
    evidence: Type.Array(EvidenceSchema, { minItems: 1, maxItems: MAX_EVIDENCE }),
    contradictions: Type.Array(ContradictionSchema, { maxItems: 256 }),
    unresolved_gaps: Type.Array(GapSchema, { maxItems: 256 }),
    irreducible_uncertainties: Type.Array(UncertaintySchema, { maxItems: 256 }),
    narrative: Type.Object(
      {
        sections: Type.Array(NarrativeSectionSchema, { minItems: 1, maxItems: 64 }),
      },
      { additionalProperties: false }
    ),
    provenance: Type.Object(
      {
        context_trace_sha256: Sha256Schema,
        evidence_artifacts: Type.Array(ArtifactRefSchema, {
          minItems: 1,
          maxItems: RESEARCH_CORE_MAX_EVIDENCE_ARTIFACTS,
        }),
        synthesis_source_artifact: ArtifactRefSchema,
      },
      { additionalProperties: false }
    ),
  },
  { additionalProperties: false }
);
export type GroundedSynthesis = Static<typeof GroundedSynthesisSchema>;

function assertNoProductGraphKey(value: unknown, path = "$"): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoProductGraphKey(item, `${path}[${index}]`));
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (/(?:receipt|render|terminal_envelope|completion_admission|w7)/iu.test(key)) {
      throw new SkillSchemaValidationError("GroundedSynthesis", [
        `product/completion graph field '${path}.${key}' is forbidden`,
      ]);
    }
    assertNoProductGraphKey(child, `${path}.${key}`);
  }
}

function assertReferences(
  values: readonly string[],
  allowed: ReadonlySet<string>,
  label: string
): void {
  const dangling = values.find((value) => !allowed.has(value));
  if (dangling !== undefined) {
    throw new SkillSchemaValidationError(label, [`reference '${dangling}' does not resolve`]);
  }
}

export function validateGroundedSynthesis(value: unknown): GroundedSynthesis {
  const core = validateSkillSchema(GroundedSynthesisSchema, value, "GroundedSynthesis");
  assertNoProductGraphKey(core);
  assertText(core.request.normalized_question, "GroundedSynthesis normalized question", {
    minBytes: 1,
    maxBytes: QUESTION_BYTES,
    multiline: true,
    trimmedNonEmpty: true,
  });
  const claimIds = core.claims.map((claim) => claim.claim_id);
  const sourceIds = core.sources.map((source) => source.source_id);
  const evidenceIds = core.evidence.map((evidence) => evidence.evidence_id);
  const sectionIds = core.narrative.sections.map((section) => section.section_id);
  assertUnique(claimIds, "GroundedSynthesis claim IDs");
  assertUnique(sourceIds, "GroundedSynthesis source IDs");
  assertUnique(evidenceIds, "GroundedSynthesis evidence IDs");
  assertUnique(sectionIds, "GroundedSynthesis section IDs");
  const claims = new Set(claimIds);
  const sources = new Set(sourceIds);
  const evidence = new Set(evidenceIds);
  const relationByEvidence = new Map(
    core.evidence.map((item) => [item.evidence_id, item.relation])
  );
  for (const claim of core.claims) {
    assertReferences(claim.evidence_ids, evidence, `claim ${claim.claim_id} evidence`);
    if (
      claim.support_status === "supported" &&
      !claim.evidence_ids.some((id) => relationByEvidence.get(id) === "supports")
    ) {
      throw new SkillSchemaValidationError(`claim ${claim.claim_id}`, [
        "supported claims require supporting evidence",
      ]);
    }
    if (claim.support_status === "qualified" && claim.qualifications.length === 0) {
      throw new SkillSchemaValidationError(`claim ${claim.claim_id}`, [
        "qualified claims require an explicit qualification",
      ]);
    }
  }
  for (const item of core.evidence) {
    assertReferences([item.source_id], sources, `evidence ${item.evidence_id} source`);
  }
  for (const contradiction of core.contradictions) {
    assertReferences(
      contradiction.claim_ids,
      claims,
      `contradiction ${contradiction.contradiction_id}`
    );
    assertReferences(
      contradiction.evidence_ids,
      evidence,
      `contradiction ${contradiction.contradiction_id}`
    );
    if (new Set(contradiction.evidence_ids).size < 2) {
      throw new SkillSchemaValidationError(`contradiction ${contradiction.contradiction_id}`, [
        "contradiction endpoints must be distinct",
      ]);
    }
  }
  for (const gap of core.unresolved_gaps) {
    assertReferences(gap.affected_claim_ids, claims, `gap ${gap.gap_id}`);
  }
  for (const uncertainty of core.irreducible_uncertainties) {
    assertReferences(
      uncertainty.affected_claim_ids,
      claims,
      `uncertainty ${uncertainty.uncertainty_id}`
    );
  }
  for (const section of core.narrative.sections) {
    assertReferences(section.claim_ids, claims, `section ${section.section_id} claims`);
    assertReferences(section.evidence_ids, evidence, `section ${section.section_id} evidence`);
  }
  const provenanceIds = new Set(
    core.provenance.evidence_artifacts.map((artifact) => artifact.artifact_id)
  );
  const absent = core.evidence.find((item) => !provenanceIds.has(item.evidence_artifact_id));
  if (absent !== undefined) {
    throw new SkillSchemaValidationError("GroundedSynthesis provenance", [
      `evidence artifact '${absent.evidence_artifact_id}' is absent`,
    ]);
  }
  return core;
}

function stableResearchId(prefix: string, index: number): string {
  return `${prefix}-${String(index + 1).padStart(4, "0")}`;
}

export function projectResearchSemanticDraft(input: {
  readonly draft: unknown;
  readonly request: ResearchRequest;
  readonly contextTraceSha256: string;
  readonly evidenceArtifacts: readonly ArtifactRef[];
  readonly synthesisSourceArtifact: ArtifactRef;
  readonly readEvidenceArtifact: (artifact: ArtifactRef) => Uint8Array;
}): GroundedSynthesis {
  const draft = validateResearchSemanticDraft(input.draft);
  const request = validateResearchRequest(input.request);
  if (!/^[a-f0-9]{64}$/u.test(input.contextTraceSha256)) {
    throw new SkillSchemaValidationError("ResearchSemanticDraft context trace", [
      "context trace must be a SHA-256 digest",
    ]);
  }
  if (input.evidenceArtifacts.length < 1) {
    throw new SkillSchemaValidationError("ResearchSemanticDraft evidence artifacts", [
      "considered Echo history must not be empty",
    ]);
  }
  if (input.evidenceArtifacts.length > RESEARCH_HISTORY_HANDOFF_MAX_ARTIFACTS) {
    throw new ResearchEvidenceCapacityError(
      `considered history exceeds the ${RESEARCH_HISTORY_HANDOFF_MAX_ARTIFACTS}-ref handoff capacity`
    );
  }
  assertUnique(
    input.evidenceArtifacts.map((artifact) => artifact.artifact_id),
    "ResearchSemanticDraft evidence artifact IDs"
  );
  for (const artifact of input.evidenceArtifacts) {
    if (
      artifact.kind !== "agent-output" ||
      artifact.phase !== "researching" ||
      artifact.producer !== "agent:echo"
    ) {
      throw new SkillSchemaValidationError("ResearchSemanticDraft evidence artifacts", [
        "evidence slots may bind only owner-selected Echo researching artifacts",
      ]);
    }
  }
  if (
    input.synthesisSourceArtifact.kind !== "agent-output" ||
    input.synthesisSourceArtifact.phase !== "synthesizing" ||
    input.synthesisSourceArtifact.producer !== "agent:synthia"
  ) {
    throw new SkillSchemaValidationError("ResearchSemanticDraft Synthia lineage", [
      "synthesis source must be the exact Synthia synthesizing artifact",
    ]);
  }
  // Resolve every slot before deriving the working set. Never substitute a recent
  // artifact, trust a model-authored ref, or count repeated citations twice.
  const citedSlots = new Set<number>();
  for (const [index, item] of draft.evidence.entries()) {
    if (input.evidenceArtifacts[item.evidence_artifact_slot] === undefined) {
      throw new SkillSchemaValidationError(
        `ResearchSemanticDraft.evidence[${index}].evidence_artifact_slot`,
        ["slot does not resolve to an owner-selected Echo artifact"]
      );
    }
    citedSlots.add(item.evidence_artifact_slot);
  }
  const activeEvidence = input.evidenceArtifacts.filter((_artifact, slot) => citedSlots.has(slot));
  if (activeEvidence.length > RESEARCH_CORE_MAX_EVIDENCE_ARTIFACTS) {
    throw new ResearchEvidenceCapacityError(
      `one core cites ${activeEvidence.length} distinct Echo artifacts; active provenance supports at most ${RESEARCH_CORE_MAX_EVIDENCE_ARTIFACTS}. All considered history is retained`
    );
  }
  const evidenceBytes = new Map<string, Buffer>();
  const evidence = draft.evidence.map((item, index) => {
    const artifact = input.evidenceArtifacts[item.evidence_artifact_slot];
    if (artifact === undefined) {
      throw new SkillSchemaValidationError(
        `ResearchSemanticDraft.evidence[${index}].evidence_artifact_slot`,
        ["slot does not resolve to an owner-selected Echo artifact"]
      );
    }
    let bytes = evidenceBytes.get(artifact.artifact_id);
    if (bytes === undefined) {
      bytes = Buffer.from(input.readEvidenceArtifact(artifact));
      evidenceBytes.set(artifact.artifact_id, bytes);
    }
    const excerptBytes = Buffer.from(item.excerpt, "utf8");
    if (!bytes.includes(excerptBytes)) {
      throw new SkillSchemaValidationError(`ResearchSemanticDraft.evidence[${index}].excerpt`, [
        `excerpt is absent from owner-selected evidence slot ${item.evidence_artifact_slot}`,
      ]);
    }
    return {
      evidence_id: stableResearchId("evidence", index),
      source_id: stableResearchId("source", item.source_index),
      locator: item.locator,
      excerpt_sha256: sha256(excerptBytes),
      evidence_artifact_id: artifact.artifact_id,
      relation: item.relation,
    };
  });
  return validateGroundedSynthesis({
    ...PRODUCT_IDENTITY.groundedSynthesis,
    request: {
      request_sha256: researchRequestSha256(request),
      normalized_question: request.question,
      scope: request.scope,
    },
    title: draft.title,
    executive_summary: draft.executive_summary,
    claims: draft.claims.map((claim, index) => ({
      claim_id: stableResearchId("claim", index),
      statement: claim.statement,
      claim_kind: claim.claim_kind,
      support_status: claim.support_status,
      confidence: claim.confidence,
      evidence_ids: claim.evidence_indexes.map((evidenceIndex) =>
        stableResearchId("evidence", evidenceIndex)
      ),
      qualifications: claim.qualifications,
    })),
    sources: draft.sources.map((source, index) => ({
      source_id: stableResearchId("source", index),
      source_kind: source.source_kind,
      role: source.role,
      tier: source.tier,
      title: source.title,
      locator: source.locator,
      ...(source.published_at === undefined ? {} : { published_at: source.published_at }),
      ...(source.observed_at === undefined ? {} : { observed_at: source.observed_at }),
    })),
    evidence,
    contradictions: draft.contradictions.map((contradiction, index) => ({
      contradiction_id: stableResearchId("contradiction", index),
      claim_ids: contradiction.claim_indexes.map((claimIndex) =>
        stableResearchId("claim", claimIndex)
      ),
      evidence_ids: contradiction.evidence_indexes.map((evidenceIndex) =>
        stableResearchId("evidence", evidenceIndex)
      ),
      status: contradiction.status,
    })),
    unresolved_gaps: draft.unresolved_gaps.map((gap, index) => ({
      gap_id: stableResearchId("gap", index),
      statement: gap.statement,
      affected_claim_ids: gap.affected_claim_indexes.map((claimIndex) =>
        stableResearchId("claim", claimIndex)
      ),
      gap_kind: gap.gap_kind,
      blocking: gap.blocking,
    })),
    irreducible_uncertainties: draft.irreducible_uncertainties.map((uncertainty, index) => ({
      uncertainty_id: stableResearchId("uncertainty", index),
      statement: uncertainty.statement,
      affected_claim_ids: uncertainty.affected_claim_indexes.map((claimIndex) =>
        stableResearchId("claim", claimIndex)
      ),
      disposition: uncertainty.disposition,
    })),
    narrative: {
      sections: draft.sections.map((section, index) => ({
        section_id: stableResearchId("section", index),
        heading: section.heading,
        body: section.body,
        claim_ids: section.claim_indexes.map((claimIndex) => stableResearchId("claim", claimIndex)),
        evidence_ids: section.evidence_indexes.map((evidenceIndex) =>
          stableResearchId("evidence", evidenceIndex)
        ),
      })),
    },
    provenance: {
      context_trace_sha256: input.contextTraceSha256,
      evidence_artifacts: activeEvidence,
      synthesis_source_artifact: input.synthesisSourceArtifact,
    },
  });
}

export function validateCanonicalGroundedSynthesisBytes(
  bytes: Uint8Array,
  expected?: ArtifactRef
): GroundedSynthesis {
  const buffer = Buffer.from(bytes);
  if (buffer.length === 0 || buffer[0] === 0xef || buffer.at(-1) === 0x0a) {
    throw new SkillSchemaValidationError("GroundedSynthesis canonical bytes", [
      "BOM, empty input, and trailing newline are forbidden",
    ]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new SkillSchemaValidationError("GroundedSynthesis canonical bytes", [
      "content is not JSON",
    ]);
  }
  const core = validateGroundedSynthesis(parsed);
  const canonical = Buffer.from(canonicalJson(core), "utf8");
  if (!canonical.equals(buffer)) {
    throw new SkillSchemaValidationError("GroundedSynthesis canonical bytes", [
      "bytes do not equal canonical JSON",
    ]);
  }
  if (expected !== undefined) {
    if (
      expected.kind !== "semantic-core" ||
      expected.media_type !== "application/json" ||
      expected.content_schema?.schema_id !== PRODUCT_IDENTITY.groundedSynthesis.schema_id ||
      expected.content_schema.schema_version !==
        PRODUCT_IDENTITY.groundedSynthesis.schema_version ||
      expected.content_digest !== sha256(buffer) ||
      expected.byte_length !== buffer.length
    ) {
      throw new SkillSchemaValidationError("GroundedSynthesis artifact binding", [
        "kind, media type, content schema, digest, or byte length mismatch",
      ]);
    }
  }
  return core;
}

export const SemanticCoreRefSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    schema_id: Type.Literal(PRODUCT_IDENTITY.groundedSynthesis.schema_id),
    product_schema_version: Type.Literal(1),
    artifact_ref: ArtifactRefSchema,
    sha256: Sha256Schema,
  },
  { additionalProperties: false }
);
export type SemanticCoreRef = Static<typeof SemanticCoreRefSchema>;

export function validateSemanticCoreRef(value: unknown): SemanticCoreRef {
  const ref = validateSkillSchema(SemanticCoreRefSchema, value, "SemanticCoreRef");
  if (
    ref.artifact_ref.kind !== "semantic-core" ||
    ref.artifact_ref.media_type !== "application/json" ||
    ref.artifact_ref.content_schema?.schema_id !== ref.schema_id ||
    ref.artifact_ref.content_schema.schema_version !== ref.product_schema_version ||
    ref.artifact_ref.content_digest !== ref.sha256
  ) {
    throw new SkillSchemaValidationError("SemanticCoreRef", [
      "artifact kind, media type, content schema, or digest does not bind the core",
    ]);
  }
  return ref;
}

export const ProductReceiptSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.product-receipt.v1"),
    schema_version: Type.Literal(1),
    receipt_id: Type.String({ pattern: "^prc_[a-f0-9]{64}$" }),
    receipt_kind: Type.Union([
      Type.Literal("grounding_verification"),
      Type.Literal("quality_critique"),
      Type.Literal("deterministic_product_validation"),
    ]),
    producer: Type.Union([
      Type.Literal("agent:vera"),
      Type.Literal("agent:carren"),
      Type.Literal("host:product-validator"),
    ]),
    attested_core: SemanticCoreRefSchema,
    verdict: Type.Union([Type.Literal("PASS"), Type.Literal("FAIL")]),
    findings: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
      maxItems: MAX_FINDINGS,
    }),
    evidence_refs: Type.Array(ArtifactRefSchema, { maxItems: MAX_FINDINGS }),
    created_at: Rfc3339UtcSchema,
  },
  { additionalProperties: false }
);
export type ProductReceipt = Static<typeof ProductReceiptSchema>;

export function productReceiptId(body: Omit<ProductReceipt, "receipt_id">): `prc_${string}` {
  return `prc_${sha256(canonicalJson(body))}`;
}

export function validateProductReceipt(value: unknown): ProductReceipt {
  const receipt = validateSkillSchema(ProductReceiptSchema, value, "ProductReceipt");
  validateSemanticCoreRef(receipt.attested_core);
  assertRfc3339Utc(receipt.created_at, "ProductReceipt.created_at");
  const expectedProducer = {
    grounding_verification: "agent:vera",
    quality_critique: "agent:carren",
    deterministic_product_validation: "host:product-validator",
  } as const;
  if (receipt.producer !== expectedProducer[receipt.receipt_kind]) {
    throw new SkillSchemaValidationError("ProductReceipt", ["producer and receipt kind disagree"]);
  }
  if (receipt.verdict === "PASS" && receipt.evidence_refs.length === 0) {
    throw new SkillSchemaValidationError("ProductReceipt", [
      "PASS requires non-empty evidence refs",
    ]);
  }
  const { receipt_id: receiptId, ...body } = receipt;
  assertDerivedId(receiptId, "prc_", sha256(canonicalJson(body)), "ProductReceipt");
  return receipt;
}

export const DeterministicRenderRefSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.deterministic-render-ref.v1"),
    schema_version: Type.Literal(1),
    render_name: Type.Union([
      Type.Literal("report"),
      Type.Literal("sources"),
      Type.Literal("readme"),
    ]),
    renderer_id: Type.Literal("penny.research.compat-markdown.v1"),
    target_relative_path: Type.Union([
      Type.Literal("report.md"),
      Type.Literal("sources.md"),
      Type.Literal("README.md"),
    ]),
    semantic_core: SemanticCoreRefSchema,
    artifact_ref: ArtifactRefSchema,
    content_sha256: Sha256Schema,
    byte_length: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false }
);
export type DeterministicRenderRef = Static<typeof DeterministicRenderRefSchema>;

export function validateDeterministicRenderRef(value: unknown): DeterministicRenderRef {
  const render = validateSkillSchema(DeterministicRenderRefSchema, value, "DeterministicRenderRef");
  validateSemanticCoreRef(render.semantic_core);
  const expectedPath = {
    report: "report.md",
    sources: "sources.md",
    readme: "README.md",
  } as const;
  if (
    render.target_relative_path !== expectedPath[render.render_name] ||
    render.artifact_ref.kind !== "deterministic-render" ||
    !["text/markdown", "text/markdown; charset=utf-8"].includes(render.artifact_ref.media_type) ||
    render.artifact_ref.content_digest !== render.content_sha256 ||
    render.artifact_ref.byte_length !== render.byte_length
  ) {
    throw new SkillSchemaValidationError("DeterministicRenderRef", [
      "name/path, kind, media type, digest, or byte length disagree",
    ]);
  }
  return render;
}

const ReceiptEnvelopeBindingSchema = Type.Object(
  {
    receipt_kind: ProductReceiptSchema.properties.receipt_kind,
    receipt_id: ProductReceiptSchema.properties.receipt_id,
    artifact_ref: ArtifactRefSchema,
  },
  { additionalProperties: false }
);

export const ResearchProductEnvelopeSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.research-product-envelope.v1"),
    schema_version: Type.Literal(1),
    envelope_id: Type.String({ pattern: "^penv_[a-f0-9]{64}$" }),
    run_id: OpaqueIdSchema,
    status: Type.Literal("complete"),
    semantic_core: SemanticCoreRefSchema,
    receipts: Type.Array(ReceiptEnvelopeBindingSchema, { minItems: 2, maxItems: 3 }),
    renders: Type.Array(DeterministicRenderRefSchema, { minItems: 3, maxItems: 3 }),
  },
  { additionalProperties: false }
);
export type ResearchProductEnvelope = Static<typeof ResearchProductEnvelopeSchema>;

export function researchProductEnvelopeId(
  body: Omit<ResearchProductEnvelope, "envelope_id">
): `penv_${string}` {
  return `penv_${sha256(canonicalJson(body))}`;
}

function sameCore(left: SemanticCoreRef, right: SemanticCoreRef): boolean {
  return (
    left.artifact_ref.artifact_id === right.artifact_ref.artifact_id && left.sha256 === right.sha256
  );
}

export function validateResearchProductEnvelope(value: unknown): ResearchProductEnvelope {
  const envelope = validateSkillSchema(
    ResearchProductEnvelopeSchema,
    value,
    "ResearchProductEnvelope"
  );
  validateSemanticCoreRef(envelope.semantic_core);
  assertOpaqueId(envelope.run_id, "ResearchProductEnvelope.run_id");
  const receiptKinds = envelope.receipts.map((receipt) => receipt.receipt_kind);
  if (
    receiptKinds.filter((kind) => kind === "grounding_verification").length !== 1 ||
    receiptKinds.filter((kind) => kind === "deterministic_product_validation").length !== 1 ||
    receiptKinds.filter((kind) => kind === "quality_critique").length > 1
  ) {
    throw new SkillSchemaValidationError("ResearchProductEnvelope receipts", [
      "requires one grounding, one deterministic-validation, and at most one quality receipt",
    ]);
  }
  assertUnique(
    envelope.receipts.map((receipt) => receipt.receipt_id),
    "ResearchProductEnvelope receipt IDs"
  );
  const renderNames = envelope.renders.map((render) => render.render_name);
  if (canonicalJson([...renderNames].sort()) !== canonicalJson(["readme", "report", "sources"])) {
    throw new SkillSchemaValidationError("ResearchProductEnvelope renders", [
      "requires exactly report, sources, and readme",
    ]);
  }
  for (const render of envelope.renders) {
    validateDeterministicRenderRef(render);
    if (!sameCore(render.semantic_core, envelope.semantic_core)) {
      throw new SkillSchemaValidationError("ResearchProductEnvelope", [
        "render core binding mismatch",
      ]);
    }
  }
  const { envelope_id: envelopeId, ...body } = envelope;
  assertDerivedId(envelopeId, "penv_", sha256(canonicalJson(body)), "ResearchProductEnvelope");
  return envelope;
}

export function validateResearchProductGraph(input: {
  readonly core: unknown;
  readonly envelope: unknown;
  readonly receipts: readonly unknown[];
  readonly renders: readonly unknown[];
}): ResearchProductEnvelope {
  const core = validateGroundedSynthesis(input.core);
  const envelope = validateResearchProductEnvelope(input.envelope);
  if (
    core.claims.some((claim) => claim.support_status === "unsupported") ||
    envelope.semantic_core.sha256 !== sha256(canonicalJson(core))
  ) {
    throw new SkillSchemaValidationError("research product graph core", [
      "positive completion requires the exact core digest and no unsupported claim",
    ]);
  }
  const receipts = input.receipts.map(validateProductReceipt);
  const renders = input.renders.map(validateDeterministicRenderRef);
  if (receipts.length !== envelope.receipts.length || renders.length !== envelope.renders.length) {
    throw new SkillSchemaValidationError("research product graph", [
      "resolved receipt/render cardinality differs from the envelope",
    ]);
  }
  for (const binding of envelope.receipts) {
    const receipt = receipts.find((candidate) => candidate.receipt_id === binding.receipt_id);
    if (
      receipt === undefined ||
      receipt.receipt_kind !== binding.receipt_kind ||
      receipt.attested_core.sha256 !== envelope.semantic_core.sha256 ||
      binding.artifact_ref.kind !== "product-receipt" ||
      binding.artifact_ref.content_schema?.schema_id !== "penny.product-receipt.v1" ||
      binding.artifact_ref.content_schema.schema_version !== 1
    ) {
      throw new SkillSchemaValidationError("research product graph receipt", [
        `receipt '${binding.receipt_id}' is stale or substituted`,
      ]);
    }
  }
  for (const binding of envelope.renders) {
    const resolved = renders.find((candidate) => candidate.render_name === binding.render_name);
    if (resolved === undefined || canonicalJson(resolved) !== canonicalJson(binding)) {
      throw new SkillSchemaValidationError("research product graph render", [
        `render '${binding.render_name}' is missing or substituted`,
      ]);
    }
  }
  return envelope;
}

export const SkillPortSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    name: OpaqueIdSchema,
    direction: Type.Union([Type.Literal("input"), Type.Literal("output")]),
    transport: Type.Union([Type.Literal("inline_request"), Type.Literal("artifact")]),
    schema_id: SchemaIdSchema,
    schema_version_required: Type.Integer({ minimum: 1 }),
    artifact_kind: Type.Union([OpaqueIdSchema, Type.Null()]),
    source: Type.Union([
      Type.Literal("caller"),
      Type.Literal("prior_skill"),
      Type.Literal("either"),
      Type.Literal("skill"),
    ]),
    min_items: Type.Integer({ minimum: 0 }),
    max_items: Type.Integer({ minimum: 1 }),
    semantic_product: Type.Boolean(),
  },
  { additionalProperties: false }
);
export type SkillPort = Static<typeof SkillPortSchema>;

export function validateSkillPort(value: unknown): SkillPort {
  const port = validateSkillSchema(SkillPortSchema, value, "SkillPort");
  assertOpaqueId(port.name, "SkillPort.name");
  if (port.min_items > port.max_items) {
    throw new SkillSchemaValidationError("SkillPort", ["min_items exceeds max_items"]);
  }
  if (port.transport === "inline_request" && port.artifact_kind !== null) {
    throw new SkillSchemaValidationError("SkillPort", [
      "inline request ports cannot declare an artifact kind",
    ]);
  }
  if (port.transport === "artifact" && port.artifact_kind === null) {
    throw new SkillSchemaValidationError("SkillPort", ["artifact ports require an artifact kind"]);
  }
  return port;
}

export const RESEARCH_PORTS = {
  request: {
    schema_version: 1,
    name: "request",
    direction: "input",
    transport: "inline_request",
    schema_id: "penny.research-request.v1",
    schema_version_required: 1,
    artifact_kind: null,
    source: "caller",
    min_items: 1,
    max_items: 1,
    semantic_product: false,
  },
  prior_grounded_synthesis: {
    schema_version: 1,
    name: "prior_grounded_synthesis",
    direction: "input",
    transport: "artifact",
    schema_id: PRODUCT_IDENTITY.groundedSynthesis.schema_id,
    schema_version_required: PRODUCT_IDENTITY.groundedSynthesis.schema_version,
    artifact_kind: "semantic-core",
    source: "either",
    min_items: 0,
    max_items: 8,
    semantic_product: true,
  },
  legacy_context: {
    schema_version: 1,
    name: "legacy_context",
    direction: "input",
    transport: "artifact",
    schema_id: "penny.research-legacy-agent-output.v1",
    schema_version_required: 1,
    artifact_kind: "agent-output",
    source: "either",
    min_items: 0,
    max_items: 64,
    semantic_product: false,
  },
  evidence_context: {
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
  legacy_report_artifact: {
    schema_version: 1,
    name: "legacy_report_artifact",
    direction: "output",
    transport: "artifact",
    schema_id: "penny.research-legacy-agent-output.v1",
    schema_version_required: 1,
    artifact_kind: "agent-output",
    source: "skill",
    min_items: 1,
    max_items: 1,
    semantic_product: false,
  },
  grounded_synthesis: {
    schema_version: 1,
    name: "grounded_synthesis",
    direction: "output",
    transport: "artifact",
    schema_id: PRODUCT_IDENTITY.groundedSynthesis.schema_id,
    schema_version_required: PRODUCT_IDENTITY.groundedSynthesis.schema_version,
    artifact_kind: "semantic-core",
    source: "skill",
    min_items: 1,
    max_items: 1,
    semantic_product: true,
  },
} as const satisfies Readonly<Record<string, SkillPort>>;
