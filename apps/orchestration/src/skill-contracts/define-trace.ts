import { Type, type Static } from "typebox";
import { canonicalJson, sha256 } from "../canonical-json.js";
import type { ArtifactHostStore } from "../artifact-store.js";
import { ArtifactRefSchema, type ArtifactRef } from "../contracts.js";
import {
  OpaqueIdSchema,
  Sha256Schema,
  TextSchema,
  assertUnique,
  validateSkillSchema,
} from "./common.js";
import {
  MAX_SPECIFICATION_SEMANTIC_ITEMS,
  definitionRequestSourceItems,
  definitionStandardEvidenceIds,
  validateDefinitionRequest,
  validateDefinitionSourceManifest,
  validateDefinitionFrame,
  validateCanonicalSpecificationBytes,
  validateSpecification,
  parseSpecificationDraft,
  stableDefinitionId,
  type SpecificationDraft,
  type Specification,
} from "./define.js";
import { validateEvidenceAdmissionV2 } from "./evidence-admission.js";
import { validateDefinitionSupport } from "./define-support.js";

const LocatorSchema = Type.Union([
  Type.Object(
    { kind: Type.Literal("json_pointer"), pointer: TextSchema({ maxBytes: 1024 }) },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      kind: Type.Literal("utf8_byte_range"),
      start: Type.Integer({ minimum: 0 }),
      end_exclusive: Type.Integer({ minimum: 1 }),
    },
    { additionalProperties: false }
  ),
]);
const QuestionTargetSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("request_uncertainty"),
      source_item_index: Type.Integer({ minimum: 0, maximum: 127 }),
    },
    { additionalProperties: false }
  ),
  Type.Object(
    { kind: Type.Literal("discovered_question"), question_id: OpaqueIdSchema },
    { additionalProperties: false }
  ),
]);
const SupportSchema = Type.Array(
  Type.Object(
    {
      ref: ArtifactRefSchema,
      locator: LocatorSchema,
      support_slot: Type.Integer({ minimum: 0, maximum: 68 }),
    },
    { additionalProperties: false }
  ),
  { maxItems: 16 }
);
export const DefinitionTraceSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.definition-trace.v1"),
    schema_version: Type.Literal(1),
    registration_binding: Type.Object(
      {
        name: Type.Literal("define"),
        contract_sha256: Sha256Schema,
        registration_sha256: Sha256Schema,
      },
      { additionalProperties: false }
    ),
    request_ref: ArtifactRefSchema,
    manifest_ref: ArtifactRefSchema,
    frame_ref: ArtifactRefSchema,
    admission_ref: ArtifactRefSchema,
    draft_ref: ArtifactRefSchema,
    product_ref: ArtifactRefSchema,
    prior_product_ref: Type.Union([ArtifactRefSchema, Type.Null()]),
    support_refs: Type.Array(ArtifactRefSchema, { maxItems: 69 }),
    coverage: Type.Array(
      Type.Object(
        {
          source_item_id: OpaqueIdSchema,
          ordinal: Type.Integer({ minimum: 0, maximum: 127 }),
          disposition: Type.Union([
            Type.Literal("conduct_only"),
            Type.Literal("incorporated"),
            Type.Literal("excluded"),
            Type.Literal("unresolved"),
          ]),
          product_item_ids: Type.Array(OpaqueIdSchema, {
            maxItems: MAX_SPECIFICATION_SEMANTIC_ITEMS,
          }),
        },
        { additionalProperties: false }
      ),
      { minItems: 1, maxItems: 128 }
    ),
    question_resolutions: Type.Array(
      Type.Object(
        {
          question_id: OpaqueIdSchema,
          target: QuestionTargetSchema,
          status: Type.Union([
            Type.Literal("resolved"),
            Type.Literal("pending"),
            Type.Literal("declined"),
          ]),
          claim: TextSchema({ minBytes: 1, maxBytes: 4096, multiline: true }),
          rationale: TextSchema({ minBytes: 1, maxBytes: 2048, multiline: true }),
          support: SupportSchema,
        },
        { additionalProperties: false }
      ),
      { maxItems: 64 }
    ),
    standard_support: Type.Array(
      Type.Object(
        {
          standard_item_id: OpaqueIdSchema,
          standard: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
          category: OpaqueIdSchema,
          status: Type.Union([
            Type.Literal("not_assessed"),
            Type.Literal("identified"),
            Type.Literal("applicable"),
            Type.Literal("not_applicable"),
            Type.Literal("satisfied_with_evidence"),
          ]),
          claim: Type.Union([
            TextSchema({ minBytes: 1, maxBytes: 4096, multiline: true }),
            Type.Null(),
          ]),
          support: SupportSchema,
        },
        { additionalProperties: false }
      ),
      { maxItems: 64 }
    ),
    protected_mappings: Type.Array(
      Type.Object(
        {
          source_item_id: OpaqueIdSchema,
          field_path: TextSchema({ minBytes: 1, maxBytes: 256 }),
          item_id: OpaqueIdSchema,
          original_value_sha256: Sha256Schema,
        },
        { additionalProperties: false }
      ),
      { maxItems: 160 }
    ),
    readiness: Type.Object(
      {
        disposition: Type.Union([Type.Literal("ready"), Type.Literal("blocked")]),
        blocking_question_ids: Type.Array(OpaqueIdSchema, { maxItems: 64 }),
        unresolved_source_ids: Type.Array(OpaqueIdSchema, { maxItems: 128 }),
      },
      { additionalProperties: false }
    ),
    projection_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);
export type DefinitionTrace = Readonly<Static<typeof DefinitionTraceSchema>>;
export const MAX_DEFINITION_TRACE_BYTES = 4 * 1024 * 1024;

export function validateDefinitionTrace(value: unknown): DefinitionTrace {
  const trace = validateSkillSchema(DefinitionTraceSchema, value, "DefinitionTrace");
  const { projection_sha256: ignored, ...body } = trace;
  void ignored;
  if (
    trace.projection_sha256 !== sha256(canonicalJson(body)) ||
    Buffer.byteLength(canonicalJson(trace)) > MAX_DEFINITION_TRACE_BYTES ||
    trace.product_ref.kind !== "specification" ||
    trace.draft_ref.content_schema?.schema_id !== "penny.specification-draft.v3" ||
    trace.draft_ref.content_schema.schema_version !== 3 ||
    trace.frame_ref.content_schema?.schema_id !== "penny.definition-frame.v2" ||
    trace.admission_ref.content_schema?.schema_id !== "penny.evidence-admission.v2"
  ) {
    throw new Error("DefinitionTrace identity, roles, or 4 MiB size bound invalid");
  }
  assertUnique(
    trace.support_refs.map((ref) => ref.artifact_id),
    "DefinitionTrace support refs"
  );
  assertUnique(
    trace.coverage.map((row) => String(row.ordinal)),
    "DefinitionTrace coverage ordinals"
  );
  return trace;
}

function exact<T>(reader: ArtifactHostStore, ref: ArtifactRef, validate: (value: unknown) => T): T {
  const stored = reader.refById(ref.artifact_id);
  if (stored === undefined || canonicalJson(stored) !== canonicalJson(ref))
    throw new Error("DefinitionTrace ref drifted");
  const bytes = reader.readById(ref.artifact_id).toString("utf8");
  const value = validate(JSON.parse(bytes));
  if (canonicalJson(value) !== bytes) throw new Error("DefinitionTrace operand is noncanonical");
  return value;
}

/** Deterministic projection; use with a prospective product ref before persisting the product. */
export function projectDefinitionTrace(
  input: {
    readonly reader: ArtifactHostStore;
    readonly registration_binding: DefinitionTrace["registration_binding"];
    readonly request_ref: ArtifactRef;
    readonly manifest_ref: ArtifactRef;
    readonly frame_ref: ArtifactRef;
    readonly orientation_ref: ArtifactRef;
    readonly admission_ref: ArtifactRef;
    readonly draft_ref: ArtifactRef;
    readonly draft_bytes: Uint8Array;
    readonly product_ref: ArtifactRef;
    readonly product: Specification;
    readonly prior_product_ref: ArtifactRef | null;
  },
  mode: Parameters<typeof parseSpecificationDraft>[2] = "authoring"
): DefinitionTrace {
  const { reader, product } = input;
  const prior =
    input.prior_product_ref === null
      ? undefined
      : exact(reader, input.prior_product_ref, (value) =>
          validateSpecification(value, { skipRevisionClosure: true })
        );
  validateSpecification(product, prior === undefined ? {} : { priorSpecification: prior });
  if (
    input.product_ref.content_digest !== sha256(canonicalJson(product)) ||
    input.product_ref.byte_length !== Buffer.byteLength(canonicalJson(product)) ||
    input.product_ref.run_id !== input.request_ref.run_id ||
    input.prior_product_ref?.artifact_id !==
      (product.source_lineage.prior_specification_artifact_id ?? undefined)
  ) {
    throw new Error("DefinitionTrace prospective product ref or revision parent differs");
  }
  const request = exact(reader, input.request_ref, validateDefinitionRequest);
  const manifest = exact(reader, input.manifest_ref, (value) =>
    validateDefinitionSourceManifest(value, request, input.request_ref)
  );
  if (
    manifest.request_sha256 !== sha256(canonicalJson(request)) ||
    canonicalJson(manifest.request_ref) !== canonicalJson(input.request_ref)
  )
    throw new Error("DefinitionTrace manifest differs from request");
  const frame = exact(reader, input.frame_ref, (value) =>
    validateDefinitionFrame(value, request, input.request_ref, input.orientation_ref)
  );
  const admission = exact(reader, input.admission_ref, validateEvidenceAdmissionV2);
  if (
    canonicalJson(admission.frame_ref) !== canonicalJson(input.frame_ref) ||
    canonicalJson(admission.source_artifact_ref) !== canonicalJson(input.orientation_ref)
  )
    throw new Error("DefinitionTrace admission differs from frame");
  const selectedDraft = reader.refById(input.draft_ref.artifact_id);
  if (
    selectedDraft === undefined ||
    canonicalJson(selectedDraft) !== canonicalJson(input.draft_ref) ||
    !reader.readById(input.draft_ref.artifact_id).equals(Buffer.from(input.draft_bytes))
  ) {
    throw new Error("DefinitionTrace draft bytes differ from exact artifact");
  }
  if (
    input.draft_ref.content_schema?.schema_id !== "penny.specification-draft.v3" ||
    input.draft_ref.content_schema.schema_version !== 3
  ) {
    throw new Error("Definition trace requires a current keyed specification draft");
  }
  const draft = parseSpecificationDraft(
    input.draft_bytes,
    {
      request,
      frame,
      admission,
      ...(prior === undefined ? {} : { priorSpecification: prior }),
    },
    mode
  ).draft;
  validateDefinitionSupport({ reader, request, frame, admission, draft, product });
  const sources = definitionRequestSourceItems(request);
  if (
    canonicalJson(sources) !== canonicalJson(manifest.sources) ||
    canonicalJson(product.source_items) !== canonicalJson(sources)
  )
    throw new Error("DefinitionTrace source inventory drifted");
  const support = (selectors: SpecificationDraft["support_claims"][number]["support"]) =>
    selectors.map((selector) => {
      const slot = admission.support_slots[selector.support_slot];
      if (slot === undefined) throw new Error("DefinitionTrace support slot is absent");
      return { ...selector, ref: slot.ref };
    });
  const question_resolutions = frame.questions.flatMap((question) => {
    const target =
      question.source_item_index === null
        ? { kind: "discovered_question" as const, question_id: question.question_id }
        : { kind: "request_uncertainty" as const, source_item_index: question.source_item_index };
    const claim = draft.support_claims.find(
      (c) => canonicalJson(c.target) === canonicalJson(target)
    );
    if (claim === undefined || !("status" in claim))
      throw new Error("DefinitionTrace question claim is missing");
    return [
      {
        question_id: question.question_id,
        target,
        status: claim.status,
        claim: claim.claim,
        rationale: claim.rationale,
        support: support(claim.support),
      },
    ];
  });
  const claimsByStandardKey = new Map(
    draft.support_claims.flatMap((claim) =>
      claim.target.kind === "standard" ? [[claim.target.standard_key, claim] as const] : []
    )
  );
  const standardDraftByItemId = new Map(
    draft.specification.standards_status.map(
      (item) =>
        [
          stableDefinitionId("spec-standard", {
            category: item.category,
            standard: item.standard,
            status: item.status,
            rationale: item.rationale,
            evidence_artifact_ids: definitionStandardEvidenceIds(
              claimsByStandardKey.get(item.draft_key)?.support ?? [],
              admission
            ),
          }),
          item,
        ] as const
    )
  );
  const standard_support = product.standards_status.map((standard) => {
    const item = standardDraftByItemId.get(standard.item_id);
    if (item === undefined) throw new Error("DefinitionTrace sealed standard differs from draft");
    if (
      item.category !== standard.category ||
      item.standard !== standard.standard ||
      item.status !== standard.status ||
      item.rationale !== standard.rationale
    ) {
      throw new Error("DefinitionTrace sealed standard semantics differ from draft");
    }
    const claim = claimsByStandardKey.get(item.draft_key);
    return {
      standard_item_id: standard.item_id,
      standard: standard.standard,
      category: standard.category,
      status: standard.status,
      claim: claim?.claim ?? null,
      support: claim === undefined ? [] : support(claim.support),
    };
  });
  const protected_mappings: {
    source_item_id: string;
    field_path: string;
    item_id: string;
    original_value_sha256: string;
  }[] = [];
  const kindOffsets = new Map<string, number>();
  for (const source of sources) {
    const offset = kindOffsets.get(source.kind) ?? 0;
    kindOffsets.set(source.kind, offset + 1);
    const value =
      source.kind === "hard_constraint"
        ? request.hard_constraints[offset]
        : source.kind === "non_goal"
          ? request.non_goals[offset]
          : source.kind === "out_of_scope"
            ? request.out_of_scope[offset]
            : source.kind === "prior_decision"
              ? request.prior_decisions[offset]?.binding_effect
              : undefined;
    if (value === undefined) continue;
    const items =
      source.kind === "hard_constraint"
        ? product.constraints
        : source.kind === "prior_decision"
          ? [...product.requirements, ...product.constraints, ...product.non_goals]
          : product.non_goals;
    const matching = items.find(
      (item) => item.statement === value && item.source_item_ids.includes(source.source_item_id)
    );
    if (
      matching === undefined ||
      (source.kind === "out_of_scope" && !product.scope.excluded.includes(value))
    ) {
      throw new Error("DefinitionTrace protected caller text is missing or reworded");
    }
    protected_mappings.push({
      source_item_id: source.source_item_id,
      field_path: `${source.kind}[${source.ordinal}]`,
      item_id: matching.item_id,
      original_value_sha256: sha256(value),
    });
  }
  const body = {
    schema_id: "penny.definition-trace.v1" as const,
    schema_version: 1 as const,
    registration_binding: input.registration_binding,
    request_ref: input.request_ref,
    manifest_ref: input.manifest_ref,
    frame_ref: input.frame_ref,
    admission_ref: input.admission_ref,
    draft_ref: input.draft_ref,
    product_ref: input.product_ref,
    prior_product_ref: input.prior_product_ref,
    support_refs: admission.support_slots.map((slot) => slot.ref),
    coverage: sources.map((source, ordinal) => {
      const row = product.source_coverage.find(
        (entry) => entry.source_item_id === source.source_item_id
      );
      if (row === undefined) throw new Error("DefinitionTrace coverage source differs");
      return {
        source_item_id: source.source_item_id,
        ordinal,
        disposition: row.disposition,
        product_item_ids: row.product_item_ids,
      };
    }),
    question_resolutions,
    standard_support,
    protected_mappings,
    readiness: {
      disposition: product.disposition,
      blocking_question_ids: frame.questions
        .filter(
          (q) =>
            q.material &&
            question_resolutions.find((row) => row.question_id === q.question_id)?.status !==
              "resolved"
        )
        .map((q) => q.question_id),
      unresolved_source_ids: product.source_coverage
        .filter((row) => row.disposition === "unresolved")
        .map((row) => row.source_item_id),
    },
  };
  return validateDefinitionTrace({ ...body, projection_sha256: sha256(canonicalJson(body)) });
}

/** Replay only with the exact selected product; never trust a model-provided trace digest. */
export function assertDefinitionTraceProjection(
  input: Parameters<typeof projectDefinitionTrace>[0] & {
    readonly trace_ref: ArtifactRef;
  }
): void {
  const prior =
    input.prior_product_ref === null
      ? undefined
      : exact(input.reader, input.prior_product_ref, (value) =>
          validateSpecification(value, { skipRevisionClosure: true })
        );
  const product = validateCanonicalSpecificationBytes(
    input.reader.readById(input.product_ref.artifact_id),
    input.product_ref,
    ...(prior === undefined ? [] : [{ priorSpecification: prior }])
  );
  if (canonicalJson(product) !== canonicalJson(input.product))
    throw new Error("DefinitionTrace product differs");
  const stored = exact(input.reader, input.trace_ref, validateDefinitionTrace);
  const projected = projectDefinitionTrace(input, "replay");
  if (canonicalJson(stored) !== canonicalJson(projected))
    throw new Error("DefinitionTrace projection differs from exact inputs");
}
