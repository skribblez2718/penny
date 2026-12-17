import { PRODUCT_IDENTITY } from "./product-identities.js";
import { Type, type Static } from "typebox";
import type { EvidenceAdmissionV2 } from "./evidence-admission.js";

import { canonicalJson, sha256 } from "../checkpointer.js";
import { ArtifactRefSchema, ConfidenceSchema, type ArtifactRef } from "../contracts.js";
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
import {
  SpecificationProfileIdSchema,
  specificationProfile,
  specificationProfiles,
  validateSpecificationProfile,
  type SpecificationProfileId,
  type SpecificationProfile,
} from "./define-profiles.js";

const MAX_DEFINE_INPUTS = 4;
const MAX_DEFINITION_SOURCE_ITEMS = 128;
const MAX_SPECIFICATION_SUMMARY_LINE_BYTES = 256;

const SpecificationReportSchema = Type.String({ minLength: 1 });
const SPECIFICATION_CORE_PREFIX = "SPECIFICATION_CORE:";
const SPECIFICATION_SUMMARY_PREFIX = "SUMMARY:";
const _FORBIDDEN_FRAMING_TEXT = ["\ufeff", "\0", "\r"];
type SpecificationDraftReadMode = "authoring" | "replay";

const DefinitionModeSchema = Type.Union([Type.Literal("create"), Type.Literal("revise")]);
const AssumptionInputSchema = Type.Object(
  {
    statement: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    material: Type.Boolean(),
  },
  { additionalProperties: false }
);
const UncertaintyInputSchema = Type.Object(
  {
    question: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    owner: Type.Union([Type.Literal("caller"), Type.Literal("evidence")]),
    material: Type.Boolean(),
  },
  { additionalProperties: false }
);
const PriorDecisionInputSchema = Type.Object(
  {
    statement: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    binding_effect: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
  },
  { additionalProperties: false }
);
const StandardHintInputSchema = Type.Object(
  {
    category: OpaqueIdSchema,
    standard: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
    relevance: TextSchema({ minBytes: 1, maxBytes: 1_024, multiline: true }),
  },
  { additionalProperties: false }
);

const DefinitionRequestConstraintProperties = {
  schema_version: Type.Literal(1),
  mode: DefinitionModeSchema,
  requested_profile_id: Type.Union([SpecificationProfileIdSchema, Type.Null()]),
  desired_outcomes: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
    minItems: 1,
    maxItems: 24,
  }),
  audiences: Type.Array(TextSchema({ minBytes: 1, maxBytes: 1_024, multiline: true }), {
    maxItems: 16,
  }),
  in_scope: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
    maxItems: 32,
  }),
  out_of_scope: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
    maxItems: 32,
  }),
  handoff: HandoffSchema,
  run_constraints: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
    maxItems: 64,
  }),
  hard_constraints: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
    maxItems: 64,
  }),
  non_goals: Type.Array(TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }), {
    maxItems: 32,
  }),
  known_assumptions: Type.Array(AssumptionInputSchema, { maxItems: 32 }),
  known_uncertainties: Type.Array(UncertaintyInputSchema, { maxItems: 32 }),
  prior_decisions: Type.Array(PriorDecisionInputSchema, { maxItems: 32 }),
  standard_hints: Type.Array(StandardHintInputSchema, { maxItems: 32 }),
};

export const DefinitionRequestConstraintsSchema = Type.Object(
  DefinitionRequestConstraintProperties,
  { additionalProperties: false }
);
export type DefinitionRequestConstraints = Readonly<
  Static<typeof DefinitionRequestConstraintsSchema>
>;

/** Invocation policy is separate from the Specification semantic contract. */
export const DefineInvocationSchema = Type.Object(
  {
    schema_version: Type.Literal(2),
    request: DefinitionRequestConstraintsSchema,
    specification_assurance: Type.Union([
      Type.Literal("reviewed_definition"),
      Type.Literal("semantic_only"),
    ]),
  },
  { additionalProperties: false }
);
export type DefineInvocation = Readonly<Static<typeof DefineInvocationSchema>>;
export function validateDefineInvocation(value: unknown): DefineInvocation {
  return validateSkillSchema(DefineInvocationSchema, value, "DefineInvocation");
}

export const DefinitionRequestSchema = Type.Object(
  {
    request_id: OpaqueIdSchema,
    goal: TextSchema({ minBytes: 1, maxBytes: 16_384, multiline: true }),
    ...DefinitionRequestConstraintProperties,
    input_artifact_ids: Type.Array(ArtifactIdSchema, {
      maxItems: MAX_DEFINE_INPUTS,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false }
);
export type DefinitionRequest = Readonly<Static<typeof DefinitionRequestSchema>>;

/** New trace-capable starts cannot promise exact protected content that V1 cannot encode. */
export class DefinitionProtectedContentUnrepresentableError extends Error {
  readonly code = "DEFINITION_PROTECTED_CONTENT_UNREPRESENTABLE" as const;
  constructor(
    readonly request_sha256: string,
    readonly findings: readonly {
      readonly field_path: string;
      readonly source_ordinals: readonly number[];
      readonly measured: number;
      readonly limit: number;
      readonly unit: "bytes" | "items";
    }[]
  ) {
    super("DEFINITION_PROTECTED_CONTENT_UNREPRESENTABLE");
    this.name = "DefinitionProtectedContentUnrepresentableError";
  }
}

export function assertDefinitionProtectedContentRepresentable(value: unknown): void {
  const request = validateDefinitionRequest(value);
  const sources = definitionRequestSourceItems(request);
  const ordinals = (kind: DefinitionSourceItem["kind"]) =>
    sources.filter((item) => item.kind === kind).map((item) => item.ordinal);
  const excludedOrdinals = ordinals("out_of_scope");
  const findings: DefinitionProtectedContentUnrepresentableError["findings"][number][] = [];
  request.out_of_scope.forEach((text, index) => {
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > 2_048) {
      const ordinal = excludedOrdinals[index];
      if (ordinal === undefined) throw new Error("protected exclusion source ordinal is absent");
      findings.push({
        field_path: `out_of_scope[${index}]`,
        source_ordinals: [ordinal],
        measured: bytes,
        limit: 2_048,
        unit: "bytes",
      });
    }
  });
  const protectedTexts = new Set([...request.non_goals, ...request.out_of_scope]);
  if (protectedTexts.size > 32) {
    findings.push({
      field_path: "non_goals+out_of_scope",
      source_ordinals: [...ordinals("non_goal"), ...excludedOrdinals],
      measured: protectedTexts.size,
      limit: 32,
      unit: "items",
    });
  }
  if (findings.length > 0) {
    throw new DefinitionProtectedContentUnrepresentableError(
      definitionRequestSha256(request),
      findings.slice(0, 32)
    );
  }
}

export const DefinitionFrameRouteSchema = Type.Union([
  Type.Literal("author"),
  Type.Literal("clarify"),
  Type.Literal("evidence"),
]);
const ProfileBindingSchema = Type.Object(
  {
    profile_id: SpecificationProfileIdSchema,
    profile_version: Type.Literal(1),
    profile_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);
export const DefinitionQuestionSchema = Type.Object(
  {
    question_id: OpaqueIdSchema,
    question: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    owner: Type.Union([Type.Literal("caller"), Type.Literal("evidence")]),
    material: Type.Boolean(),
    source_item_index: Type.Union([Type.Integer({ minimum: 0, maximum: 127 }), Type.Null()]),
    origin_ref: ArtifactRefSchema,
  },
  { additionalProperties: false }
);
export type DefinitionQuestion = Readonly<Static<typeof DefinitionQuestionSchema>>;
export const DefinitionFrameSchema = Type.Object(
  {
    schema_version: Type.Literal(2),
    frame_id: OpaqueIdSchema,
    request_id: OpaqueIdSchema,
    profile: ProfileBindingSchema,
    profile_selection_basis: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
    route: DefinitionFrameRouteSchema,
    route_reason: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
    questions: Type.Array(DefinitionQuestionSchema, { maxItems: 64 }),
    planning_started: Type.Literal(false),
    taskification_started: Type.Literal(false),
    execution_started: Type.Literal(false),
  },
  { additionalProperties: false }
);
export type DefinitionFrame = Readonly<Static<typeof DefinitionFrameSchema>>;

export function definitionQuestionId(input: {
  readonly requestId: string;
  readonly owner: "caller" | "evidence";
  readonly sourceItemIndex: number | null;
  readonly question: string;
  readonly material: boolean;
}): string {
  return stableDefinitionId("definition-question", {
    request_id: input.requestId,
    owner: input.owner,
    source_item_index: input.sourceItemIndex,
    question: input.question,
    material: input.material,
  });
}

/** Source ordinals and materiality come from the request, never from Piper's suggestion. */
export function canonicalizeDefinitionFrame(input: {
  readonly request: unknown;
  readonly requestRef: ArtifactRef;
  readonly orientationRef: ArtifactRef;
  readonly selectedProfileId: SpecificationProfileId;
  readonly profileSelectionBasis: string;
  readonly route: Static<typeof DefinitionFrameRouteSchema>;
  readonly routeReason: string;
  readonly discoveredQuestions: readonly {
    readonly question: string;
    readonly owner: "caller" | "evidence";
    readonly material: boolean;
  }[];
  /** Previously selected material discoveries that the new framing did not re-propose. */
  readonly carriedQuestions?: readonly DefinitionQuestion[];
}): DefinitionFrame {
  const request = validateDefinitionRequest(input.request);
  const requestBytes = Buffer.from(canonicalJson(request), "utf8");
  if (
    input.requestRef.kind !== "definition-request" ||
    input.requestRef.content_schema?.schema_id !== "penny.definition-request.v1" ||
    input.requestRef.content_schema.schema_version !== 1 ||
    input.requestRef.content_digest !== sha256(requestBytes) ||
    input.requestRef.byte_length !== requestBytes.length ||
    input.orientationRef.phase !== "framing_definition" ||
    input.orientationRef.kind !== "agent-output" ||
    input.orientationRef.producer !== "agent:piper" ||
    input.requestRef.run_id !== input.orientationRef.run_id
  ) {
    throw new Error("DefinitionFrame source refs do not bind request and framing output");
  }
  if (
    request.requested_profile_id !== null &&
    request.requested_profile_id !== input.selectedProfileId
  ) {
    throw new Error("DefinitionFrame profile disagrees with the request");
  }
  if (input.discoveredQuestions.length + (input.carriedQuestions?.length ?? 0) > 32)
    throw new Error("DefinitionFrame discovered question limit exceeded");
  const uncertaintySources = definitionRequestSourceItems(request).filter(
    (source) => source.kind === "uncertainty"
  );
  const questions: DefinitionQuestion[] = [
    ...request.known_uncertainties.map((entry, index) => {
      const source = uncertaintySources[index];
      if (source === undefined) throw new Error("DefinitionFrame uncertainty source missing");
      const identity = {
        requestId: request.request_id,
        owner: entry.owner,
        sourceItemIndex: source.ordinal,
        question: entry.question,
        material: entry.material,
      };
      return {
        question_id: definitionQuestionId(identity),
        question: entry.question,
        owner: entry.owner,
        material: entry.material,
        source_item_index: source.ordinal,
        origin_ref: input.requestRef,
      };
    }),
    ...input.discoveredQuestions.map((entry) => ({
      question_id: definitionQuestionId({
        requestId: request.request_id,
        owner: entry.owner,
        sourceItemIndex: null,
        question: entry.question,
        material: entry.material,
      }),
      ...entry,
      source_item_index: null,
      origin_ref: input.orientationRef,
    })),
    ...(input.carriedQuestions ?? []),
  ];
  const body = {
    schema_version: 2 as const,
    request_id: request.request_id,
    profile: profileBinding(input.selectedProfileId),
    profile_selection_basis: input.profileSelectionBasis,
    route: input.route,
    route_reason: input.routeReason,
    questions,
    planning_started: false as const,
    taskification_started: false as const,
    execution_started: false as const,
  };
  return validateDefinitionFrame(
    { ...body, frame_id: stableDefinitionId("definition-frame", body) },
    request,
    input.requestRef,
    input.orientationRef
  );
}

function assertDefinitionFrameIdentity(frame: DefinitionFrame, request: DefinitionRequest): void {
  assertProfileBinding(frame.profile);
  if (
    request.requested_profile_id !== null &&
    frame.profile.profile_id !== request.requested_profile_id
  ) {
    throw new Error("DefinitionFrame profile disagrees with the request");
  }
  if (
    frame.request_id !== request.request_id ||
    frame.frame_id !==
      stableDefinitionId(
        "definition-frame",
        (() => {
          const { frame_id: ignored, ...body } = frame;
          void ignored;
          return body;
        })()
      )
  )
    throw new Error("DefinitionFrame ID or request binding is stale");
}

export function validateDefinitionFrame(
  value: unknown,
  requestValue: unknown,
  requestRef: ArtifactRef,
  orientationRef: ArtifactRef
): DefinitionFrame {
  const frame = validateSkillSchema(DefinitionFrameSchema, value, "DefinitionFrame");
  const request = validateDefinitionRequest(requestValue);
  assertDefinitionFrameIdentity(frame, request);
  const sourceOrdinals = definitionRequestSourceItems(request)
    .filter((source) => source.kind === "uncertainty")
    .map((source) => source.ordinal);
  if (
    frame.questions.length < sourceOrdinals.length ||
    frame.questions.length > sourceOrdinals.length + 32
  ) {
    throw new Error("DefinitionFrame question inventory is incomplete");
  }
  frame.questions.forEach((question, index) => {
    const entry = request.known_uncertainties[index];
    const expected = entry === undefined ? null : sourceOrdinals[index];
    if (
      question.source_item_index !== expected ||
      (entry !== undefined &&
        (question.question !== entry.question ||
          question.owner !== entry.owner ||
          question.material !== entry.material)) ||
      (entry === undefined
        ? question.origin_ref.run_id !== orientationRef.run_id ||
          question.origin_ref.phase !== "framing_definition" ||
          question.origin_ref.kind !== "agent-output" ||
          question.origin_ref.producer !== "agent:piper"
        : canonicalJson(question.origin_ref) !== canonicalJson(requestRef)) ||
      question.question_id !==
        definitionQuestionId({
          requestId: frame.request_id,
          owner: question.owner,
          sourceItemIndex: expected,
          question: question.question,
          material: question.material,
        })
    ) {
      throw new Error("DefinitionFrame question identity, ownership, or origin diverged");
    }
  });
  assertUnique(
    frame.questions.map((question) => question.question_id),
    "DefinitionFrame question IDs"
  );
  if (
    frame.route === "clarify" &&
    !frame.questions.some((question) => question.owner === "caller")
  ) {
    throw new Error("DefinitionFrame clarification requires a caller question");
  }
  if (
    frame.route === "evidence" &&
    !frame.questions.some((question) => question.owner === "evidence")
  ) {
    throw new Error("DefinitionFrame evidence route requires an evidence question");
  }
  return frame;
}

export const DefinitionClarificationChallengeSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.definition-clarification-challenge.v1"),
    schema_version: Type.Literal(1),
    challenge_id: OpaqueIdSchema,
    request_ref: ArtifactRefSchema,
    manifest_ref: ArtifactRefSchema,
    frame_ref: ArtifactRefSchema,
    gate_id: OpaqueIdSchema,
    gate_visit: Type.Integer({ minimum: 0 }),
    question_ids: Type.Array(OpaqueIdSchema, { minItems: 1, maxItems: 16 }),
  },
  { additionalProperties: false }
);
export type DefinitionClarificationChallenge = Readonly<
  Static<typeof DefinitionClarificationChallengeSchema>
>;
export const DefinitionClarificationResponseSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.definition-clarification-response.v1"),
    schema_version: Type.Literal(1),
    challenge_ref: ArtifactRefSchema,
    request_ref: ArtifactRefSchema,
    owner_response_id: OpaqueIdSchema,
    answers: Type.Array(
      Type.Object(
        {
          question_id: OpaqueIdSchema,
          disposition: Type.Union([
            Type.Literal("answered"),
            Type.Literal("declined"),
            Type.Literal("not_answered"),
          ]),
          answer_text: Type.Union([
            TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
            Type.Null(),
          ]),
        },
        { additionalProperties: false }
      ),
      { minItems: 1, maxItems: 16 }
    ),
  },
  { additionalProperties: false }
);
export type DefinitionClarificationResponse = Readonly<
  Static<typeof DefinitionClarificationResponseSchema>
>;

/** The host fixes the gate visit and ordered caller-question inventory before persistence. */
export function definitionClarificationChallenge(input: {
  readonly requestRef: ArtifactRef;
  readonly manifestRef: ArtifactRef;
  readonly frameRef: ArtifactRef;
  readonly frame: DefinitionFrame;
  readonly gateId: string;
  readonly gateVisit: number;
  readonly questionIds: readonly string[];
}): DefinitionClarificationChallenge {
  const body = {
    schema_id: "penny.definition-clarification-challenge.v1" as const,
    schema_version: 1 as const,
    request_ref: input.requestRef,
    manifest_ref: input.manifestRef,
    frame_ref: input.frameRef,
    gate_id: input.gateId,
    gate_visit: input.gateVisit,
    question_ids: [...input.questionIds],
  };
  return validateDefinitionClarificationChallenge(
    { ...body, challenge_id: stableDefinitionId("definition-challenge", body) },
    input.frame
  );
}

export function validateDefinitionClarificationChallenge(
  value: unknown,
  frame: DefinitionFrame
): DefinitionClarificationChallenge {
  const challenge = validateSkillSchema(
    DefinitionClarificationChallengeSchema,
    value,
    "DefinitionClarificationChallenge"
  );
  if (
    challenge.request_ref.kind !== "definition-request" ||
    challenge.manifest_ref.kind !== "definition-source-manifest" ||
    challenge.frame_ref.kind !== "definition-frame" ||
    challenge.frame_ref.content_schema?.schema_id !== "penny.definition-frame.v2" ||
    challenge.frame_ref.content_digest !== sha256(canonicalJson(frame)) ||
    challenge.frame_ref.byte_length !== Buffer.byteLength(canonicalJson(frame), "utf8") ||
    challenge.request_ref.run_id !== challenge.manifest_ref.run_id ||
    challenge.request_ref.run_id !== challenge.frame_ref.run_id
  ) {
    throw new Error(
      "Definition clarification challenge has stale request, manifest, or frame refs"
    );
  }
  assertUnique(challenge.question_ids, "Definition clarification question IDs");
  const caller = new Set(
    frame.questions.filter((q) => q.owner === "caller").map((q) => q.question_id)
  );
  if (challenge.question_ids.some((id) => !caller.has(id)))
    throw new Error("Definition clarification challenge contains a non-caller or stale question");
  const { challenge_id: ignored, ...body } = challenge;
  void ignored;
  if (
    challenge.challenge_id !== stableDefinitionId("definition-challenge", body) ||
    Buffer.byteLength(canonicalJson(challenge), "utf8") > 65_536
  ) {
    throw new Error("Definition clarification challenge identity or size is invalid");
  }
  return challenge;
}

export function validateDefinitionClarificationResponse(input: {
  readonly value: unknown;
  readonly challenge: DefinitionClarificationChallenge;
  readonly challengeRef: ArtifactRef;
}): DefinitionClarificationResponse {
  const response = validateSkillSchema(
    DefinitionClarificationResponseSchema,
    input.value,
    "DefinitionClarificationResponse"
  );
  if (
    canonicalJson(response.challenge_ref) !== canonicalJson(input.challengeRef) ||
    input.challengeRef.kind !== "definition-clarification-challenge" ||
    canonicalJson(response.request_ref) !== canonicalJson(input.challenge.request_ref) ||
    canonicalJson(response.answers.map((row) => row.question_id)) !==
      canonicalJson(input.challenge.question_ids)
  ) {
    throw new Error(
      "Definition clarification response question, request or challenge binding is stale"
    );
  }
  for (const row of response.answers) {
    if ((row.disposition === "answered") !== (row.answer_text !== null)) {
      throw new Error("Definition clarification response disposition disagrees with answer text");
    }
  }
  if (Buffer.byteLength(canonicalJson(response), "utf8") > 131_072) {
    throw new Error("Definition clarification response exceeds its size bound");
  }
  return response;
}

/** A single free-text answer maps only to one question; group text proves none. */
export function mapDefinitionGateResponse(input: {
  readonly challenge: DefinitionClarificationChallenge;
  readonly challengeRef: ArtifactRef;
  readonly ownerResponseId: string;
  readonly mappedAnswers?: Readonly<Record<string, string | null>>;
  readonly freeText?: string;
}): DefinitionClarificationResponse {
  if (input.mappedAnswers !== undefined && input.freeText !== undefined) {
    throw new Error("Definition gate response cannot mix free text with mapped answers");
  }
  const known = new Set(input.challenge.question_ids);
  if (
    input.mappedAnswers !== undefined &&
    Object.keys(input.mappedAnswers).some((id) => !known.has(id))
  ) {
    throw new Error("Definition gate response contains an unchallenged field ID");
  }
  const answers = input.challenge.question_ids.map((id) => {
    const mapped = input.mappedAnswers?.[id];
    const answer =
      mapped === undefined && input.challenge.question_ids.length === 1 ? input.freeText : mapped;
    return {
      question_id: id,
      disposition:
        answer === undefined
          ? ("not_answered" as const)
          : answer === null
            ? ("declined" as const)
            : ("answered" as const),
      answer_text: answer ?? null,
    };
  });
  return validateDefinitionClarificationResponse({
    value: {
      schema_id: "penny.definition-clarification-response.v1",
      schema_version: 1,
      challenge_ref: input.challengeRef,
      request_ref: input.challenge.request_ref,
      owner_response_id: input.ownerResponseId,
      answers,
    },
    challenge: input.challenge,
    challengeRef: input.challengeRef,
  });
}

const SourceItemKindSchema = Type.Union([
  Type.Literal("goal"),
  Type.Literal("desired_outcome"),
  Type.Literal("audience"),
  Type.Literal("in_scope"),
  Type.Literal("out_of_scope"),
  Type.Literal("hard_constraint"),
  Type.Literal("run_constraint"),
  Type.Literal("non_goal"),
  Type.Literal("assumption"),
  Type.Literal("uncertainty"),
  Type.Literal("prior_decision"),
  Type.Literal("standard_hint"),
  Type.Literal("input_artifact"),
]);
const DefinitionSourceItemSchema = Type.Object(
  {
    source_item_id: OpaqueIdSchema,
    kind: SourceItemKindSchema,
    ordinal: Type.Integer({ minimum: 0, maximum: 127 }),
    canonical_value_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);
export type DefinitionSourceItem = Readonly<Static<typeof DefinitionSourceItemSchema>>;

export const DefinitionSourceManifestSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.definition-source-manifest.v1"),
    schema_version: Type.Literal(1),
    request_ref: ArtifactRefSchema,
    request_sha256: Sha256Schema,
    source_count: Type.Integer({ minimum: 1, maximum: MAX_DEFINITION_SOURCE_ITEMS }),
    sources: Type.Array(DefinitionSourceItemSchema, {
      minItems: 1,
      maxItems: MAX_DEFINITION_SOURCE_ITEMS,
    }),
  },
  { additionalProperties: false }
);
export type DefinitionSourceManifest = Readonly<Static<typeof DefinitionSourceManifestSchema>>;

const DraftSourceIndexesSchema = Type.Array(Type.Integer({ minimum: 0, maximum: 127 }), {
  minItems: 1,
  maxItems: 64,
  uniqueItems: true,
});
const DraftStatementSchema = TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true });
const DraftDetailSchema = TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true });
const RequirementPrioritySchema = Type.Union([
  Type.Literal("must"),
  Type.Literal("should"),
  Type.Literal("may"),
]);
const StandardStatusSchema = Type.Union([
  Type.Literal("not_assessed"),
  Type.Literal("identified"),
  Type.Literal("applicable"),
  Type.Literal("not_applicable"),
  Type.Literal("satisfied_with_evidence"),
]);
const ProductItemKindSchema = Type.Union([
  Type.Literal("objective"),
  Type.Literal("requirement"),
  Type.Literal("acceptance_criterion"),
  Type.Literal("constraint"),
  Type.Literal("non_goal"),
  Type.Literal("assumption"),
  Type.Literal("risk"),
  Type.Literal("open_question"),
  Type.Literal("standard"),
  Type.Literal("design_decision"),
  Type.Literal("reference"),
]);
const DraftSourceCoverageSchema = Type.Object(
  {
    source_item_index: Type.Integer({ minimum: 0, maximum: 127 }),
    disposition: Type.Union([
      Type.Literal("conduct_only"),
      Type.Literal("incorporated"),
      Type.Literal("excluded"),
      Type.Literal("unresolved"),
    ]),
    rationale: DraftDetailSchema,
  },
  { additionalProperties: false }
);
const SpecificationDispositionSchema = Type.Union([Type.Literal("ready"), Type.Literal("blocked")]);
const SpecificationCoreFields = {
  schema_version: Type.Literal(1),
  disposition: SpecificationDispositionSchema,
  applicability_reason: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
  profile: ProfileBindingSchema,
  title: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
  summary: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
  audiences: Type.Array(TextSchema({ minBytes: 1, maxBytes: 1_024, multiline: true }), {
    maxItems: 16,
    uniqueItems: true,
  }),
  scope: Type.Object(
    {
      included: Type.Array(TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }), {
        maxItems: 32,
        uniqueItems: true,
      }),
      excluded: Type.Array(TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }), {
        maxItems: 32,
        uniqueItems: true,
      }),
    },
    { additionalProperties: false }
  ),
  planning_readiness_reason: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
  confidence: ConfidenceSchema,
};

const DefinitionSupportLocatorSchema = Type.Union([
  Type.Object(
    { kind: Type.Literal("json_pointer"), pointer: TextSchema({ minBytes: 0, maxBytes: 1_024 }) },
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
export const DefinitionSupportSelectorSchema = Type.Object(
  {
    support_slot: Type.Integer({ minimum: 0, maximum: 68 }),
    locator: DefinitionSupportLocatorSchema,
  },
  { additionalProperties: false }
);
const SupportSelectorsSchema = Type.Array(DefinitionSupportSelectorSchema, { maxItems: 16 });
// V3 gives authored rows stable, draft-local identities. These keys are discarded at
// sealing; canonical Specification item IDs remain host-derived from semantic content.
const DraftKeySchema = OpaqueIdSchema;
const DraftStatementItemSchema = Type.Object(
  {
    draft_key: DraftKeySchema,
    statement: DraftStatementSchema,
    source_item_indexes: DraftSourceIndexesSchema,
  },
  { additionalProperties: false }
);
const DraftObjectiveSchema = DraftStatementItemSchema;
/**
 * Presentation-only placement: the requirement an item is mainly about. It never enters a stable
 * item ID; renderers place the item with that requirement.
 */
const PrimaryRequirementKeySchema = Type.Optional(DraftKeySchema);
const PrimaryRequirementIdSchema = Type.Optional(OpaqueIdSchema);
const DraftAssumptionSchema = Type.Object(
  {
    draft_key: DraftKeySchema,
    statement: DraftStatementSchema,
    primary_requirement_key: PrimaryRequirementKeySchema,
    source_item_indexes: DraftSourceIndexesSchema,
  },
  { additionalProperties: false }
);
/** Presentation-only requirement fields: excluded from stable item IDs. */
const REQUIREMENT_TITLE_MAX_BYTES = 96;
const REQUIREMENT_TOPIC_MAX_BYTES = 64;
const RequirementTitleSchema = TextSchema({ minBytes: 1, maxBytes: REQUIREMENT_TITLE_MAX_BYTES });
const RequirementTopicSchema = TextSchema({ minBytes: 1, maxBytes: REQUIREMENT_TOPIC_MAX_BYTES });
const DraftRequirementSchema = Type.Object(
  {
    draft_key: DraftKeySchema,
    title: Type.Optional(RequirementTitleSchema),
    topic: Type.Optional(RequirementTopicSchema),
    statement: DraftStatementSchema,
    category: OpaqueIdSchema,
    priority: RequirementPrioritySchema,
    objective_keys: Type.Array(DraftKeySchema, {
      minItems: 1,
      maxItems: 24,
      uniqueItems: true,
    }),
    source_item_indexes: DraftSourceIndexesSchema,
  },
  { additionalProperties: false }
);
const DraftAcceptanceCriterionSchema = Type.Object(
  {
    draft_key: DraftKeySchema,
    statement: DraftStatementSchema,
    observation: DraftDetailSchema,
    requirement_keys: Type.Array(DraftKeySchema, {
      minItems: 1,
      maxItems: 32,
      uniqueItems: true,
    }),
    primary_requirement_key: PrimaryRequirementKeySchema,
    source_item_indexes: DraftSourceIndexesSchema,
  },
  { additionalProperties: false }
);
const DraftRiskSchema = Type.Object(
  {
    draft_key: DraftKeySchema,
    statement: DraftStatementSchema,
    impact: DraftDetailSchema,
    mitigation: DraftDetailSchema,
    primary_requirement_key: PrimaryRequirementKeySchema,
    source_item_indexes: DraftSourceIndexesSchema,
  },
  { additionalProperties: false }
);
const DraftQuestionSchema = Type.Object(
  {
    draft_key: DraftKeySchema,
    question: DraftStatementSchema,
    owner: Type.Union([Type.Literal("caller"), Type.Literal("evidence")]),
    blocking: Type.Boolean(),
    primary_requirement_key: PrimaryRequirementKeySchema,
    source_item_indexes: DraftSourceIndexesSchema,
  },
  { additionalProperties: false }
);
const DraftStandardSchema = Type.Object(
  {
    draft_key: DraftKeySchema,
    category: OpaqueIdSchema,
    standard: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
    status: StandardStatusSchema,
    rationale: DraftDetailSchema,
    // Retain the required V3 field; current sealing requires it to be empty.
    evidence_artifact_slots: Type.Array(Type.Integer({ minimum: 0, maximum: 3 }), {
      maxItems: MAX_DEFINE_INPUTS,
      uniqueItems: true,
    }),
    source_item_indexes: DraftSourceIndexesSchema,
  },
  { additionalProperties: false }
);
const DecisionStatusSchema = Type.Union([
  Type.Literal("proposed"),
  Type.Literal("caller_selected"),
  Type.Literal("open"),
]);
const DecisionEvidenceStatusSchema = Type.Union([
  Type.Literal("none"),
  Type.Literal("source_reported"),
  Type.Literal("admitted_evidence"),
]);
const OptionalDraftSourcesSchema = Type.Optional(
  Type.Array(Type.Integer({ minimum: 0, maximum: 127 }), { maxItems: 64, uniqueItems: true })
);
const DecisionFields = {
  statement: DraftStatementSchema,
  decision_status: DecisionStatusSchema,
  evidence_status: DecisionEvidenceStatusSchema,
  basis: DraftDetailSchema,
  change_trigger: DraftDetailSchema,
};
const ReferenceFields = {
  label: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
  locator: DraftStatementSchema,
  note: Type.Optional(DraftDetailSchema),
};
const DraftDesignDecisionSchema = Type.Object(
  {
    draft_key: DraftKeySchema,
    ...DecisionFields,
    reference_keys: Type.Array(DraftKeySchema, { maxItems: 64, uniqueItems: true }),
    requirement_keys: Type.Array(DraftKeySchema, { maxItems: 128, uniqueItems: true }),
    primary_requirement_key: PrimaryRequirementKeySchema,
    source_item_indexes: OptionalDraftSourcesSchema,
  },
  { additionalProperties: false }
);
const DraftReferenceSchema = Type.Object(
  {
    draft_key: DraftKeySchema,
    ...ReferenceFields,
    source_item_indexes: DraftSourceIndexesSchema,
  },
  { additionalProperties: false }
);
const CategoryApplicabilitySchema = Type.Array(
  Type.Object(
    {
      category: OpaqueIdSchema,
      status: Type.Literal("not_applicable"),
      rationale: DraftDetailSchema,
    },
    { additionalProperties: false }
  ),
  { maxItems: 128 }
);
const DraftProductItemRefSchema = Type.Object(
  { kind: ProductItemKindSchema, draft_key: DraftKeySchema },
  { additionalProperties: false }
);
const DraftSupersessionIntentSchema = Type.Object(
  {
    prior_item_id: OpaqueIdSchema,
    replacement: Type.Union([DraftProductItemRefSchema, Type.Null()]),
    reason: DraftDetailSchema,
  },
  { additionalProperties: false }
);
export const SpecificationCoreForDraftSchema = Type.Object(
  {
    ...SpecificationCoreFields,
    objectives: Type.Array(DraftObjectiveSchema, { minItems: 1, maxItems: 24 }),
    requirements: Type.Array(DraftRequirementSchema, { minItems: 1, maxItems: 128 }),
    acceptance_criteria: Type.Array(DraftAcceptanceCriterionSchema, {
      minItems: 1,
      maxItems: 256,
    }),
    constraints: Type.Array(DraftStatementItemSchema, { maxItems: 64 }),
    non_goals: Type.Array(DraftStatementItemSchema, { maxItems: 32 }),
    assumptions: Type.Array(DraftAssumptionSchema, { maxItems: 64 }),
    risks: Type.Array(DraftRiskSchema, { maxItems: 64 }),
    open_questions: Type.Array(DraftQuestionSchema, { maxItems: 64 }),
    standards_status: Type.Array(DraftStandardSchema, { maxItems: 64 }),
    design_decisions: Type.Optional(Type.Array(DraftDesignDecisionSchema, { maxItems: 64 })),
    references: Type.Optional(Type.Array(DraftReferenceSchema, { maxItems: 64 })),
    category_applicability: CategoryApplicabilitySchema,
    source_coverage: Type.Array(DraftSourceCoverageSchema, { minItems: 1, maxItems: 128 }),
    supersession_intents: Type.Array(DraftSupersessionIntentSchema, { maxItems: 512 }),
  },
  { additionalProperties: false }
);
export const DefinitionSupportClaimSchema = Type.Union([
  Type.Object(
    {
      target: Type.Object(
        {
          kind: Type.Literal("request_uncertainty"),
          source_item_index: Type.Integer({ minimum: 0, maximum: 127 }),
        },
        { additionalProperties: false }
      ),
      status: Type.Union([
        Type.Literal("resolved"),
        Type.Literal("pending"),
        Type.Literal("declined"),
      ]),
      claim: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
      rationale: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
      support: SupportSelectorsSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      target: Type.Object(
        { kind: Type.Literal("discovered_question"), question_id: OpaqueIdSchema },
        { additionalProperties: false }
      ),
      status: Type.Union([
        Type.Literal("resolved"),
        Type.Literal("pending"),
        Type.Literal("declined"),
      ]),
      claim: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
      rationale: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
      support: SupportSelectorsSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      target: Type.Object(
        { kind: Type.Literal("standard"), standard_key: DraftKeySchema },
        { additionalProperties: false }
      ),
      claim: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
      support: SupportSelectorsSchema,
    },
    { additionalProperties: false }
  ),
]);
const SpecificationDraftCoreProperties = {
  schema_version: Type.Literal(3),
  specification: SpecificationCoreForDraftSchema,
  support_claims: Type.Array(DefinitionSupportClaimSchema, { maxItems: 128 }),
};
export const SpecificationDraftFooterSchema = Type.Object(SpecificationDraftCoreProperties, {
  additionalProperties: false,
});
export const SpecificationDraftSchema = Type.Object(
  { ...SpecificationDraftCoreProperties, specification_report: SpecificationReportSchema },
  { additionalProperties: false }
);
export type SpecificationDraft = Readonly<Static<typeof SpecificationDraftSchema>>;

const SpecificationDraftRepairOperationSchema = Type.Union([
  Type.Object(
    {
      operation: Type.Literal("add_acceptance_criterion"),
      criterion: DraftAcceptanceCriterionSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      operation: Type.Literal("replace_acceptance_criterion"),
      criterion_key: DraftKeySchema,
      criterion: DraftAcceptanceCriterionSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    { operation: Type.Literal("remove_acceptance_criterion"), criterion_key: DraftKeySchema },
    { additionalProperties: false }
  ),
]);
export const SpecificationDraftRepairSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.specification-draft-repair.v1"),
    schema_version: Type.Literal(1),
    base_draft_ref: ArtifactRefSchema,
    base_draft_sha256: Sha256Schema,
    diagnostic_ref: ArtifactRefSchema,
    operations: Type.Array(SpecificationDraftRepairOperationSchema, {
      minItems: 1,
      maxItems: 64,
    }),
  },
  { additionalProperties: false }
);
export type SpecificationDraftRepair = Readonly<Static<typeof SpecificationDraftRepairSchema>>;

/** The trace retains all selectors; the Specification carries up to four exact evidence IDs. */
export function definitionStandardEvidenceIds(
  selectors: SpecificationDraft["support_claims"][number]["support"],
  admission?: EvidenceAdmissionV2
): string[] {
  const ids = selectors.map((selector) => {
    const slot = admission?.support_slots[selector.support_slot];
    if (slot === undefined)
      throw draftFailure("SEMANTIC_INVALID", "standard support slot is absent");
    return slot.ref.artifact_id;
  });
  return sortedStrings([...new Set(ids)].slice(0, MAX_DEFINE_INPUTS));
}

/** Checks an exact captured artifact; never resolves external paths or URLs. */
export function checkDefinitionSupportLocator(value: unknown, bytes: Uint8Array): void {
  const locator = validateSkillSchema(
    DefinitionSupportLocatorSchema,
    value,
    "DefinitionSupportLocator"
  );
  if (locator.kind === "utf8_byte_range") {
    const { start, end_exclusive } = locator;
    if (end_exclusive <= start || end_exclusive - start > 16_384 || end_exclusive > bytes.length) {
      throw new Error("support byte range is outside the exact artifact or excerpt bound");
    }
    const decoder = new TextDecoder("utf-8", { fatal: true });
    decoder.decode(bytes.subarray(start, end_exclusive));
    return;
  }
  const pointer = locator.pointer;
  if (pointer !== "" && (!pointer.startsWith("/") || /~(?![01])/u.test(pointer))) {
    throw new Error("support JSON pointer is malformed");
  }
  let node: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  for (const token of pointer === "" ? [] : pointer.slice(1).split("/")) {
    const key = token.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(node)) {
      if (!/^(0|[1-9][0-9]*)$/u.test(key) || Number(key) >= node.length) {
        throw new Error("support JSON pointer does not exist");
      }
      node = node[Number(key)];
    } else if (node !== null && typeof node === "object" && Object.hasOwn(node, key)) {
      const member: unknown = Reflect.get(node, key);
      node = member;
    } else {
      throw new Error("support JSON pointer does not exist");
    }
  }
  if (Buffer.byteLength(canonicalJson(node), "utf8") > 16_384) {
    throw new Error("support JSON pointer excerpt exceeds its bound");
  }
}

function validateDraftSupportShape(draft: SpecificationDraft): void {
  let questions = 0;
  let standards = 0;
  const targets = new Set<string>();
  for (const entry of draft.support_claims) {
    const key = canonicalJson(entry.target);
    if (targets.has(key)) throw new Error("SpecificationDraft duplicate support claim target");
    targets.add(key);
    if (entry.target.kind === "standard") standards += 1;
    else questions += 1;
    const selectors = new Set<string>();
    for (const selector of entry.support) {
      const selectorKey = canonicalJson(selector);
      if (selectors.has(selectorKey))
        throw new Error("SpecificationDraft duplicate support selector");
      selectors.add(selectorKey);
      if (
        selector.locator.kind === "utf8_byte_range" &&
        (selector.locator.end_exclusive <= selector.locator.start ||
          selector.locator.end_exclusive - selector.locator.start > 16_384)
      ) {
        throw new Error("SpecificationDraft support byte range exceeds the excerpt bound");
      }
      if (
        selector.locator.kind === "json_pointer" &&
        selector.locator.pointer !== "" &&
        (!selector.locator.pointer.startsWith("/") || /~(?![01])/u.test(selector.locator.pointer))
      ) {
        throw new Error("SpecificationDraft support JSON pointer is malformed");
      }
    }
  }
  if (questions > 64 || standards > 64)
    throw new Error("SpecificationDraft support target count exceeds its bound");
}

function draftKeyPath(kind: string, key: string, field?: string): string {
  return `/specification/${kind}/by-key/${key}${field === undefined ? "" : `/${field}`}`;
}

function boundedIssueContext(value: string): string {
  const normalized = value.replaceAll("\n", " ").trim();
  return normalized.length <= 180 ? normalized : `${normalized.slice(0, 177)}...`;
}

function v3CollectionKeys(draft: SpecificationDraft): Readonly<Record<string, readonly string[]>> {
  return {
    objectives: draft.specification.objectives.map((entry) => entry.draft_key),
    requirements: draft.specification.requirements.map((entry) => entry.draft_key),
    acceptance_criteria: draft.specification.acceptance_criteria.map((entry) => entry.draft_key),
    constraints: draft.specification.constraints.map((entry) => entry.draft_key),
    non_goals: draft.specification.non_goals.map((entry) => entry.draft_key),
    assumptions: draft.specification.assumptions.map((entry) => entry.draft_key),
    risks: draft.specification.risks.map((entry) => entry.draft_key),
    open_questions: draft.specification.open_questions.map((entry) => entry.draft_key),
    standards_status: draft.specification.standards_status.map((entry) => entry.draft_key),
    design_decisions: (draft.specification.design_decisions ?? []).map((entry) => entry.draft_key),
    references: (draft.specification.references ?? []).map((entry) => entry.draft_key),
  };
}

function v3DraftSealIssues(
  draft: SpecificationDraft,
  request: DefinitionRequest
): readonly SpecificationDraftSealIssue[] {
  const issues: SpecificationDraftSealIssue[] = [];
  const add = (
    code: string,
    path: string,
    detail: string,
    sourceOrdinals: readonly number[] = []
  ) =>
    issues.push({ code, path, detail, source_ordinals: [...sourceOrdinals].sort((a, b) => a - b) });
  const keys = v3CollectionKeys(draft);
  for (const [collection, values] of Object.entries(keys)) {
    const seen = new Set<string>();
    values.forEach((key) => {
      if (seen.has(key)) {
        add(
          "DUPLICATE_DRAFT_KEY",
          draftKeyPath(collection, key),
          `Draft key '${key}' occurs more than once in ${collection}.`
        );
      }
      seen.add(key);
    });
  }
  const objectiveKeys = new Set(keys.objectives ?? []);
  for (const requirement of draft.specification.requirements) {
    for (const key of requirement.objective_keys) {
      if (!objectiveKeys.has(key)) {
        add(
          "UNKNOWN_OBJECTIVE_KEY",
          draftKeyPath("requirements", requirement.draft_key, "objective_keys"),
          `Requirement '${requirement.draft_key}' references unknown objective key '${key}'.`
        );
      }
    }
  }
  const requirementKeys = new Set(keys.requirements ?? []);
  const covered = new Set<string>();
  for (const criterion of draft.specification.acceptance_criteria) {
    for (const key of criterion.requirement_keys) {
      if (!requirementKeys.has(key)) {
        add(
          "UNKNOWN_REQUIREMENT_KEY",
          draftKeyPath("acceptance_criteria", criterion.draft_key, "requirement_keys"),
          `Acceptance criterion '${criterion.draft_key}' references unknown requirement key '${key}'.`
        );
      } else {
        covered.add(key);
      }
    }
  }
  // Placement keys name a known requirement; a criterion or decision's primary must be one it links.
  const placed: readonly (readonly [
    string,
    { readonly draft_key: string; readonly primary_requirement_key?: string },
    readonly string[] | undefined,
  ])[] = [
    ...draft.specification.acceptance_criteria.map(
      (item) => ["acceptance_criteria", item, item.requirement_keys] as const
    ),
    ...(draft.specification.design_decisions ?? []).map(
      (item) => ["design_decisions", item, item.requirement_keys] as const
    ),
    ...draft.specification.assumptions.map((item) => ["assumptions", item, undefined] as const),
    ...draft.specification.risks.map((item) => ["risks", item, undefined] as const),
    ...draft.specification.open_questions.map(
      (item) => ["open_questions", item, undefined] as const
    ),
  ];
  for (const [collection, item, linked] of placed) {
    const key = item.primary_requirement_key;
    if (key === undefined) continue;
    const path = draftKeyPath(collection, item.draft_key, "primary_requirement_key");
    if (!requirementKeys.has(key))
      add("UNKNOWN_REQUIREMENT_KEY", path, `Unknown primary requirement key '${key}'.`);
    else if (linked !== undefined && !linked.includes(key))
      add(
        "PRIMARY_REQUIREMENT_NOT_LINKED",
        path,
        `Primary requirement key '${key}' must also appear in requirement_keys.`
      );
  }
  for (const requirement of draft.specification.requirements) {
    if (!covered.has(requirement.draft_key)) {
      add(
        "UNCOVERED_REQUIREMENT",
        draftKeyPath("requirements", requirement.draft_key, "acceptance_coverage"),
        `Requirement '${requirement.draft_key}' has no acceptance criterion: ${boundedIssueContext(requirement.statement)}`,
        requirement.source_item_indexes
      );
    }
  }
  const collectionForKind = (kind: Static<typeof ProductItemKindSchema>): readonly string[] => {
    switch (kind) {
      case "objective":
        return keys.objectives ?? [];
      case "requirement":
        return keys.requirements ?? [];
      case "acceptance_criterion":
        return keys.acceptance_criteria ?? [];
      case "constraint":
        return keys.constraints ?? [];
      case "non_goal":
        return keys.non_goals ?? [];
      case "assumption":
        return keys.assumptions ?? [];
      case "risk":
        return keys.risks ?? [];
      case "open_question":
        return keys.open_questions ?? [];
      case "standard":
        return keys.standards_status ?? [];
      case "design_decision":
        return keys.design_decisions ?? [];
      case "reference":
        return keys.references ?? [];
    }
  };
  for (const intent of draft.specification.supersession_intents) {
    if (
      intent.replacement !== null &&
      !collectionForKind(intent.replacement.kind).includes(intent.replacement.draft_key)
    ) {
      add(
        "UNKNOWN_REPLACEMENT_KEY",
        `/specification/supersession_intents/${intent.prior_item_id}/replacement`,
        `Supersession for '${intent.prior_item_id}' references unknown ${intent.replacement.kind} key '${intent.replacement.draft_key}'.`
      );
    }
  }
  const standardKeys = new Set(keys.standards_status ?? []);
  for (const claim of draft.support_claims) {
    if (claim.target.kind === "standard" && !standardKeys.has(claim.target.standard_key)) {
      add(
        "UNKNOWN_STANDARD_KEY",
        `/support_claims/standard/${claim.target.standard_key}`,
        `Support claim references unknown standard key '${claim.target.standard_key}'.`
      );
    }
  }
  const referenceKeys = new Set(keys.references ?? []);
  const selectionSources = definitionRequestSourceItems(request);
  for (const decision of draft.specification.design_decisions ?? []) {
    const path = draftKeyPath("design_decisions", decision.draft_key);
    if (decision.evidence_status === "admitted_evidence") {
      add(
        "UNSUPPORTED_DECISION_EVIDENCE_STATUS",
        `${path}/evidence_status`,
        "admitted_evidence design decisions are unsupported; no evidence claim can be accepted."
      );
    }
    for (const key of decision.reference_keys) {
      if (!referenceKeys.has(key))
        add("UNKNOWN_REFERENCE_KEY", `${path}/reference_keys`, `Unknown reference key '${key}'.`);
    }
    for (const key of decision.requirement_keys) {
      if (!requirementKeys.has(key))
        add(
          "UNKNOWN_REQUIREMENT_KEY",
          `${path}/requirement_keys`,
          `Unknown requirement key '${key}'.`
        );
    }
    if (
      decision.decision_status === "caller_selected" &&
      !(decision.source_item_indexes ?? []).some((index) =>
        ["prior_decision", "in_scope"].includes(selectionSources[index]?.kind ?? "")
      )
    )
      add(
        "CALLER_SELECTION_SOURCE_REQUIRED",
        `${path}/source_item_indexes`,
        "caller_selected requires an exact request prior_decision or in_scope source that semantically selects it."
      );
    if (
      decision.evidence_status === "source_reported" &&
      !decision.reference_keys.some((key) =>
        (draft.specification.references ?? []).some(
          (ref) =>
            ref.draft_key === key &&
            (ref.source_item_indexes ?? []).some(
              (index) =>
                selectionSources[index] !== undefined &&
                selectionSources[index]?.kind !== "run_constraint"
            )
        )
      )
    )
      add(
        "ATTRIBUTED_REFERENCE_REQUIRED",
        `${path}/reference_keys`,
        "source_reported requires an attributed reference to an imported input or request source."
      );
  }
  const sources = definitionRequestSourceItems(request);
  const sourceCount = sources.length;
  const itemLinks = new Map<number, number>();
  const itemCollections = [
    draft.specification.objectives,
    draft.specification.requirements,
    draft.specification.acceptance_criteria,
    draft.specification.constraints,
    draft.specification.non_goals,
    draft.specification.assumptions,
    draft.specification.risks,
    draft.specification.open_questions,
    draft.specification.standards_status,
    ...(draft.specification.design_decisions === undefined
      ? []
      : [draft.specification.design_decisions]),
    ...(draft.specification.references === undefined ? [] : [draft.specification.references]),
  ];
  for (const collection of itemCollections) {
    for (const item of collection) {
      for (const ordinal of item.source_item_indexes ?? []) {
        if (ordinal >= sourceCount) {
          add(
            "OUT_OF_RANGE_SOURCE_ORDINAL",
            `/specification/source_links/${ordinal}`,
            `Product item references source ordinal ${ordinal}, but source_count is ${sourceCount}.`,
            [ordinal]
          );
        } else {
          itemLinks.set(ordinal, (itemLinks.get(ordinal) ?? 0) + 1);
        }
      }
    }
  }
  const coverageRows = new Map<
    number,
    SpecificationDraft["specification"]["source_coverage"][number]
  >();
  draft.specification.source_coverage.forEach((row, index) => {
    if (row.source_item_index >= sourceCount) {
      add(
        "OUT_OF_RANGE_SOURCE_ORDINAL",
        `/specification/source_coverage/${index}/source_item_index`,
        `Source coverage ordinal ${row.source_item_index} is outside source_count ${sourceCount}.`,
        [row.source_item_index]
      );
      return;
    }
    if (coverageRows.has(row.source_item_index)) {
      add(
        "DUPLICATE_SOURCE_ORDINAL",
        `/specification/source_coverage/${index}/source_item_index`,
        `Source coverage repeats ordinal ${row.source_item_index}.`,
        [row.source_item_index]
      );
      return;
    }
    coverageRows.set(row.source_item_index, row);
  });
  for (const source of sources) {
    const row = coverageRows.get(source.ordinal);
    if (row === undefined) {
      add(
        "MISSING_SOURCE_ORDINAL",
        `/specification/source_coverage/by-ordinal/${source.ordinal}`,
        `Source coverage omits ordinal ${source.ordinal} (${source.kind}).`,
        [source.ordinal]
      );
      continue;
    }
    const linkCount = itemLinks.get(source.ordinal) ?? 0;
    if ((source.kind === "run_constraint") !== (row.disposition === "conduct_only")) {
      add(
        "CONDUCT_COVERAGE_INVALID",
        `/specification/source_coverage/by-ordinal/${source.ordinal}/disposition`,
        "Only run constraints require conduct_only coverage.",
        [source.ordinal]
      );
    }
    if (source.kind === "run_constraint" && linkCount > 0) {
      add(
        "CONDUCT_SOURCE_LINKED",
        `/specification/source_links/${source.ordinal}`,
        "Run constraints cannot link to any product item.",
        [source.ordinal]
      );
    }
    if (row.disposition === "incorporated" && linkCount === 0) {
      add(
        "UNLINKED_INCORPORATED_SOURCE",
        `/specification/source_coverage/by-ordinal/${source.ordinal}/disposition`,
        `Incorporated source ordinal ${source.ordinal} (${source.kind}) has no item-side linkage.`,
        [source.ordinal]
      );
    }
    if (row.disposition !== "incorporated" && linkCount > 0) {
      add(
        "LINKED_NONINCORPORATED_SOURCE",
        `/specification/source_coverage/by-ordinal/${source.ordinal}/disposition`,
        `${row.disposition} source ordinal ${source.ordinal} (${source.kind}) is linked from ${linkCount} product item(s).`,
        [source.ordinal]
      );
    }
  }
  const unique = new Map<string, SpecificationDraftSealIssue>();
  for (const issue of issues) {
    unique.set(canonicalJson([issue.code, issue.path, issue.source_ordinals]), issue);
  }
  return [...unique.values()].sort((left, right) =>
    canonicalJson([left.code, left.path, left.source_ordinals]).localeCompare(
      canonicalJson([right.code, right.path, right.source_ordinals])
    )
  );
}

export function parseSpecificationDraftShape(value: unknown): SpecificationDraft {
  return validateSkillSchema(SpecificationDraftSchema, value, "SpecificationDraft");
}

export type SpecificationDraftFailureClass =
  | "FRAMING_INVALID"
  | "JSON_INVALID"
  | "SCHEMA_INVALID"
  | "SEMANTIC_INVALID"
  | "PROJECTION_INVALID";

export const SpecificationCoverageIssueSchema = Type.Object(
  {
    code: Type.Union([
      Type.Literal("MISSING_SOURCE_ORDINAL"),
      Type.Literal("DUPLICATE_SOURCE_ORDINAL"),
      Type.Literal("OUT_OF_RANGE_SOURCE_ORDINAL"),
    ]),
    path: TextSchema({ minBytes: 1, maxBytes: 256 }),
    ordinal: Type.Integer({ minimum: 0, maximum: 127 }),
    kind: Type.Union([SourceItemKindSchema, Type.Null()]),
  },
  { additionalProperties: false }
);
export type SpecificationCoverageIssue = Readonly<Static<typeof SpecificationCoverageIssueSchema>>;

export interface SpecificationDraftSealIssue {
  readonly code: string;
  readonly path: string;
  readonly detail: string;
  readonly source_ordinals: readonly number[];
}

export class SpecificationDraftValidationError extends Error {
  constructor(
    readonly failureClass: SpecificationDraftFailureClass,
    readonly issues: readonly string[],
    readonly coverageIssues: readonly SpecificationCoverageIssue[] = [],
    readonly sealIssues: readonly SpecificationDraftSealIssue[] = []
  ) {
    super(`${failureClass}: ${issues.join("; ")}`);
    this.name = "SpecificationDraftValidationError";
  }
}

const ItemSourceIdsSchema = Type.Array(OpaqueIdSchema, {
  minItems: 1,
  maxItems: 64,
  uniqueItems: true,
});
const SpecificationStatementItemSchema = Type.Object(
  {
    item_id: OpaqueIdSchema,
    statement: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    source_item_ids: ItemSourceIdsSchema,
  },
  { additionalProperties: false }
);
const SpecificationAssumptionSchema = Type.Object(
  {
    item_id: OpaqueIdSchema,
    statement: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    primary_requirement_id: PrimaryRequirementIdSchema,
    source_item_ids: ItemSourceIdsSchema,
  },
  { additionalProperties: false }
);
const SpecificationRequirementSchema = Type.Object(
  {
    item_id: OpaqueIdSchema,
    title: Type.Optional(RequirementTitleSchema),
    topic: Type.Optional(RequirementTopicSchema),
    statement: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    category: OpaqueIdSchema,
    priority: Type.Union([Type.Literal("must"), Type.Literal("should"), Type.Literal("may")]),
    objective_ids: Type.Array(OpaqueIdSchema, { minItems: 1, maxItems: 24, uniqueItems: true }),
    source_item_ids: ItemSourceIdsSchema,
  },
  { additionalProperties: false }
);
const SpecificationAcceptanceCriterionSchema = Type.Object(
  {
    item_id: OpaqueIdSchema,
    statement: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    observation: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
    requirement_ids: Type.Array(OpaqueIdSchema, {
      minItems: 1,
      maxItems: 32,
      uniqueItems: true,
    }),
    primary_requirement_id: PrimaryRequirementIdSchema,
    source_item_ids: ItemSourceIdsSchema,
  },
  { additionalProperties: false }
);
const SpecificationRiskSchema = Type.Object(
  {
    item_id: OpaqueIdSchema,
    statement: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    impact: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
    mitigation: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
    primary_requirement_id: PrimaryRequirementIdSchema,
    source_item_ids: ItemSourceIdsSchema,
  },
  { additionalProperties: false }
);
const SpecificationQuestionSchema = Type.Object(
  {
    item_id: OpaqueIdSchema,
    question: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    owner: Type.Union([Type.Literal("caller"), Type.Literal("evidence")]),
    blocking: Type.Boolean(),
    primary_requirement_id: PrimaryRequirementIdSchema,
    source_item_ids: ItemSourceIdsSchema,
  },
  { additionalProperties: false }
);
const SpecificationStandardSchema = Type.Object(
  {
    item_id: OpaqueIdSchema,
    category: OpaqueIdSchema,
    standard: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
    status: StandardStatusSchema,
    rationale: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
    evidence_artifact_ids: Type.Array(ArtifactIdSchema, {
      maxItems: MAX_DEFINE_INPUTS,
      uniqueItems: true,
    }),
    source_item_ids: ItemSourceIdsSchema,
  },
  { additionalProperties: false }
);
const OptionalItemSourcesSchema = Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true });
const SpecificationDesignDecisionSchema = Type.Object(
  {
    item_id: OpaqueIdSchema,
    ...DecisionFields,
    reference_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
    requirement_ids: Type.Array(OpaqueIdSchema, { maxItems: 128, uniqueItems: true }),
    primary_requirement_id: PrimaryRequirementIdSchema,
    source_item_ids: OptionalItemSourcesSchema,
  },
  { additionalProperties: false }
);
const SpecificationReferenceSchema = Type.Object(
  {
    item_id: OpaqueIdSchema,
    ...ReferenceFields,
    source_item_ids: ItemSourceIdsSchema,
  },
  { additionalProperties: false }
);
// A single admitted source may legitimately support every semantic item. These collection
// maxima are the closed draft core capacities: 24 + 128 + 256 + 64 + 32 +
// 64 + 64 + 64 + 64 + 64 + 64 = 888. The reciprocal host-derived index must represent that relation.
export const MAX_SPECIFICATION_SEMANTIC_ITEMS = 888;

const SpecificationSourceCoverageSchema = Type.Object(
  {
    source_item_id: OpaqueIdSchema,
    disposition: Type.Union([
      Type.Literal("conduct_only"),
      Type.Literal("incorporated"),
      Type.Literal("excluded"),
      Type.Literal("unresolved"),
    ]),
    product_item_ids: Type.Array(OpaqueIdSchema, {
      maxItems: MAX_SPECIFICATION_SEMANTIC_ITEMS,
      uniqueItems: true,
    }),
    rationale: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
  },
  { additionalProperties: false }
);
const SpecificationSupersessionSchema = Type.Object(
  {
    prior_item_id: OpaqueIdSchema,
    replacement_item_id: Type.Union([OpaqueIdSchema, Type.Null()]),
    reason: TextSchema({ minBytes: 1, maxBytes: 2_048, multiline: true }),
  },
  { additionalProperties: false }
);
const PlanningHandoffSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    planning_ready: Type.Boolean(),
    planning_readiness_reason: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
    objective_ids: Type.Array(OpaqueIdSchema, { minItems: 1, maxItems: 24, uniqueItems: true }),
    requirement_ids: Type.Array(OpaqueIdSchema, { minItems: 1, maxItems: 128, uniqueItems: true }),
    acceptance_criterion_ids: Type.Array(OpaqueIdSchema, {
      minItems: 1,
      maxItems: 256,
      uniqueItems: true,
    }),
    constraint_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
    non_goal_ids: Type.Array(OpaqueIdSchema, { maxItems: 32, uniqueItems: true }),
    assumption_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
    risk_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
    blocking_question_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
    standard_ids: Type.Array(OpaqueIdSchema, { maxItems: 64, uniqueItems: true }),
  },
  { additionalProperties: false }
);
const SpecificationLineagePreimageSchema = Type.Object(
  {
    request_artifact_id: ArtifactIdSchema,
    draft_artifact_id: ArtifactIdSchema,
    draft_sha256: Sha256Schema,
    input_artifact_ids: Type.Array(ArtifactIdSchema, {
      maxItems: MAX_DEFINE_INPUTS,
      uniqueItems: true,
    }),
    prior_specification_artifact_id: Type.Union([ArtifactIdSchema, Type.Null()]),
    prior_specification_id: Type.Union([OpaqueIdSchema, Type.Null()]),
  },
  { additionalProperties: false }
);
export const SpecificationLineageSchema = Type.Object(
  {
    ...SpecificationLineagePreimageSchema.properties,
    lineage_sha256: Sha256Schema,
  },
  { additionalProperties: false }
);

const SpecificationSemanticProperties = {
  handoff: HandoffSchema,
  disposition: SpecificationDispositionSchema,
  applicability_reason: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
  profile: ProfileBindingSchema,
  title: TextSchema({ minBytes: 1, maxBytes: 512, multiline: true }),
  summary: TextSchema({ minBytes: 1, maxBytes: 4_096, multiline: true }),
  audiences: Type.Array(TextSchema({ minBytes: 1, maxBytes: 1_024, multiline: true }), {
    maxItems: 16,
    uniqueItems: true,
  }),
  scope: SpecificationCoreFields.scope,
  source_items: Type.Array(DefinitionSourceItemSchema, { minItems: 1, maxItems: 128 }),
  objectives: Type.Array(SpecificationStatementItemSchema, { minItems: 1, maxItems: 24 }),
  requirements: Type.Array(SpecificationRequirementSchema, { minItems: 1, maxItems: 128 }),
  acceptance_criteria: Type.Array(SpecificationAcceptanceCriterionSchema, {
    minItems: 1,
    maxItems: 256,
  }),
  constraints: Type.Array(SpecificationStatementItemSchema, { maxItems: 64 }),
  non_goals: Type.Array(SpecificationStatementItemSchema, { maxItems: 32 }),
  assumptions: Type.Array(SpecificationAssumptionSchema, { maxItems: 64 }),
  risks: Type.Array(SpecificationRiskSchema, { maxItems: 64 }),
  open_questions: Type.Array(SpecificationQuestionSchema, { maxItems: 64 }),
  standards_status: Type.Array(SpecificationStandardSchema, { maxItems: 64 }),
  design_decisions: Type.Optional(Type.Array(SpecificationDesignDecisionSchema, { maxItems: 64 })),
  references: Type.Optional(Type.Array(SpecificationReferenceSchema, { maxItems: 64 })),
  category_applicability: CategoryApplicabilitySchema,
  source_coverage: Type.Array(SpecificationSourceCoverageSchema, {
    minItems: 1,
    maxItems: 128,
  }),
  supersession: Type.Array(SpecificationSupersessionSchema, { maxItems: 512 }),
  supersedes_specification_ids: Type.Array(OpaqueIdSchema, {
    maxItems: 1,
    uniqueItems: true,
  }),
  planning_handoff: PlanningHandoffSchema,
  confidence: ConfidenceSchema,
  planning_started: Type.Literal(false),
  taskification_started: Type.Literal(false),
  execution_started: Type.Literal(false),
};

export const SpecificationSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    specification_id: OpaqueIdSchema,
    specification_report: SpecificationReportSchema,
    ...SpecificationSemanticProperties,
    request: DefinitionRequestSchema,
    request_sha256: Sha256Schema,
    source_lineage: SpecificationLineageSchema,
  },
  { additionalProperties: false }
);
export type Specification = Readonly<Static<typeof SpecificationSchema>>;

const SpecificationRoutingSummarySchema = Type.Object(
  {
    confidence: ConfidenceSchema,
    complete: Type.Literal(true),
  },
  { additionalProperties: false }
);
export type SpecificationRoutingSummary = Readonly<
  Static<typeof SpecificationRoutingSummarySchema>
>;

const SpecificationProductRefProperties = {
  request_ref: ArtifactRefSchema,
  specification_assurance_ref: Type.Optional(ArtifactRefSchema),
  frame_ref: ArtifactRefSchema,
  orientation_ref: ArtifactRefSchema,
  admission_ref: ArtifactRefSchema,
  evidence_refs: Type.Array(ArtifactRefSchema, { maxItems: 1 }),
  imported_input_refs: Type.Array(ArtifactRefSchema, { maxItems: MAX_DEFINE_INPUTS }),
  draft_ref: ArtifactRefSchema,
  specification_ref: ArtifactRefSchema,
  vera_report_ref: ArtifactRefSchema,
  carren_report_ref: ArtifactRefSchema,
  validity_receipt_ref: ArtifactRefSchema,
  quality_receipt_ref: ArtifactRefSchema,
};

export const SpecificationProductIntegritySchema = Type.Object(
  {
    schema_id: Type.Literal("penny.specification-product-integrity.v2"),
    schema_version: Type.Literal(2),
    integrity_id: Sha256Schema,
    status: Type.Literal("PASS"),
    ...SpecificationProductRefProperties,
    execution_receipt_ids: Type.Array(OpaqueIdSchema, {
      minItems: 4,
      maxItems: 32,
      uniqueItems: true,
    }),
    checks: Type.Array(
      Type.Union([
        Type.Literal("canonical_specification"),
        Type.Literal("exact_lineage"),
        Type.Literal("profile_semantics"),
        Type.Literal("complete_source_coverage"),
        Type.Literal("revision_supersession"),
        Type.Literal("signed_worker_evidence"),
        Type.Literal("latest_validity_receipt"),
        Type.Literal("latest_quality_receipt"),
        Type.Literal("no_planning_taskification_or_execution"),
        Type.Literal("exact_definition_trace_and_support"),
      ]),
      { minItems: 10, maxItems: 10, uniqueItems: true }
    ),
    planning_started: Type.Literal(false),
    taskification_started: Type.Literal(false),
    execution_started: Type.Literal(false),
    execution_authorized: Type.Literal(false),
    trace_ref: ArtifactRefSchema,
  },
  { additionalProperties: false }
);
export type SpecificationProductIntegrity = Readonly<
  Static<typeof SpecificationProductIntegritySchema>
>;
export const SpecificationProductEnvelopeSchema = Type.Object(
  {
    schema_id: Type.Literal("penny.specification-product-envelope.v2"),
    schema_version: Type.Literal(2),
    envelope_id: Sha256Schema,
    run_id: OpaqueIdSchema,
    status: Type.Literal("complete"),
    ...SpecificationProductRefProperties,
    integrity_ref: ArtifactRefSchema,
    trace_ref: ArtifactRefSchema,
  },
  { additionalProperties: false }
);
export type SpecificationProductEnvelope = Readonly<
  Static<typeof SpecificationProductEnvelopeSchema>
>;

export function specificationProductIntegrityId(
  value: Omit<SpecificationProductIntegrity, "integrity_id">
): string {
  return sha256(canonicalJson(value));
}
export function validateSpecificationProductIntegrity(
  value: unknown
): SpecificationProductIntegrity {
  const integrity = validateSkillSchema(
    SpecificationProductIntegritySchema,
    value,
    "SpecificationProductIntegrity"
  );
  const expectedChecks = [
    "canonical_specification",
    "exact_lineage",
    "profile_semantics",
    "complete_source_coverage",
    "revision_supersession",
    "signed_worker_evidence",
    "latest_validity_receipt",
    "latest_quality_receipt",
    "no_planning_taskification_or_execution",
    "exact_definition_trace_and_support",
  ];
  const { integrity_id: ignored, ...body } = integrity;
  void ignored;
  if (
    canonicalJson(integrity.checks) !== canonicalJson(expectedChecks) ||
    integrity.integrity_id !== specificationProductIntegrityId(body) ||
    integrity.trace_ref.kind !== "definition-trace" ||
    integrity.trace_ref.content_schema?.schema_id !== "penny.definition-trace.v1" ||
    integrity.frame_ref.content_schema?.schema_id !== "penny.definition-frame.v2" ||
    integrity.admission_ref.content_schema?.schema_id !== "penny.evidence-admission.v2" ||
    integrity.draft_ref.content_schema?.schema_id !== "penny.specification-draft.v3" ||
    integrity.draft_ref.content_schema.schema_version !== 3 ||
    integrity.validity_receipt_ref.content_schema?.schema_id !== "penny.review-receipt.v2" ||
    integrity.quality_receipt_ref.content_schema?.schema_id !== "penny.review-receipt.v2" ||
    integrity.specification_ref.content_schema?.schema_id !==
      PRODUCT_IDENTITY.specification.schema_id
  ) {
    throw new Error("SpecificationProductIntegrity trace, checks or identity is invalid");
  }
  assertUnique(
    [
      integrity.request_ref,
      ...(integrity.specification_assurance_ref === undefined
        ? []
        : [integrity.specification_assurance_ref]),
      integrity.frame_ref,
      integrity.orientation_ref,
      integrity.admission_ref,
      integrity.trace_ref,
      ...integrity.evidence_refs,
      ...integrity.imported_input_refs,
      integrity.draft_ref,
      integrity.specification_ref,
      integrity.vera_report_ref,
      integrity.carren_report_ref,
      integrity.validity_receipt_ref,
      integrity.quality_receipt_ref,
    ].map((ref) => ref.artifact_id),
    "SpecificationProductIntegrity refs"
  );
  return integrity;
}
export function specificationProductEnvelopeId(
  value: Omit<SpecificationProductEnvelope, "envelope_id">
): string {
  return sha256(canonicalJson(value));
}
export function validateSpecificationProductEnvelope(value: unknown): SpecificationProductEnvelope {
  const envelope = validateSkillSchema(
    SpecificationProductEnvelopeSchema,
    value,
    "SpecificationProductEnvelope"
  );
  const { envelope_id: ignored, ...body } = envelope;
  void ignored;
  if (
    envelope.envelope_id !== specificationProductEnvelopeId(body) ||
    envelope.trace_ref.kind !== "definition-trace" ||
    envelope.trace_ref.content_schema?.schema_id !== "penny.definition-trace.v1" ||
    envelope.frame_ref.content_schema?.schema_id !== "penny.definition-frame.v2" ||
    envelope.admission_ref.content_schema?.schema_id !== "penny.evidence-admission.v2" ||
    envelope.draft_ref.content_schema?.schema_id !== "penny.specification-draft.v3" ||
    envelope.draft_ref.content_schema.schema_version !== 3 ||
    envelope.validity_receipt_ref.content_schema?.schema_id !== "penny.review-receipt.v2" ||
    envelope.quality_receipt_ref.content_schema?.schema_id !== "penny.review-receipt.v2" ||
    envelope.specification_ref.content_schema?.schema_id !==
      PRODUCT_IDENTITY.specification.schema_id ||
    envelope.integrity_ref.content_schema?.schema_id !== "penny.specification-product-integrity.v2"
  ) {
    throw new Error("SpecificationProductEnvelope trace or identity is invalid");
  }
  assertUnique(
    [
      envelope.request_ref,
      ...(envelope.specification_assurance_ref === undefined
        ? []
        : [envelope.specification_assurance_ref]),
      envelope.frame_ref,
      envelope.orientation_ref,
      envelope.admission_ref,
      envelope.trace_ref,
      ...envelope.evidence_refs,
      ...envelope.imported_input_refs,
      envelope.draft_ref,
      envelope.specification_ref,
      envelope.vera_report_ref,
      envelope.carren_report_ref,
      envelope.validity_receipt_ref,
      envelope.quality_receipt_ref,
      envelope.integrity_ref,
    ].map((ref) => ref.artifact_id),
    "SpecificationProductEnvelope refs"
  );
  return envelope;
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

function validateRequirementPresentation(
  requirement: { readonly title?: string; readonly topic?: string },
  label: string
): void {
  for (const [value, name, maxBytes] of [
    [requirement.title, "requirement title", REQUIREMENT_TITLE_MAX_BYTES],
    [requirement.topic, "requirement topic", REQUIREMENT_TOPIC_MAX_BYTES],
  ] as const) {
    if (value === undefined) continue;
    assertText(value, `${label} ${name}`, {
      minBytes: 1,
      maxBytes,
      multiline: false,
      trimmedNonEmpty: true,
    });
  }
}

function validateText(value: string, label: string, maxBytes: number, minBytes = 1): void {
  assertText(value, label, {
    minBytes,
    maxBytes,
    multiline: true,
    ...(minBytes > 0 ? { trimmedNonEmpty: true } : {}),
  });
}

function validateSpecificationReport(report: string, label: string): void {
  assertText(report, label, { minBytes: 1, multiline: true, trimmedNonEmpty: true });
}

function sortedStrings(values: readonly string[]): string[] {
  return [...values].sort((left, right) => left.localeCompare(right));
}

function assertSorted(values: readonly string[], label: string): void {
  if (canonicalJson(values) !== canonicalJson(sortedStrings(values))) {
    throw new Error(`${label} must be in canonical order`);
  }
}

function assertCanonicalUnique(values: readonly unknown[], label: string): void {
  assertUnique(
    values.map((value) => canonicalJson(value)),
    label
  );
}

export function stableDefinitionId(namespace: string, value: unknown): string {
  if (!/^[a-z][a-z0-9-]*$/u.test(namespace)) {
    throw new Error("stable Define ID namespace is malformed");
  }
  return `${namespace}-${sha256(canonicalJson(value))}`;
}

function definitionRequestSeed(input: {
  readonly goal: string;
  readonly constraints: DefinitionRequestConstraints;
  readonly inputArtifactIds: readonly string[];
}): Omit<DefinitionRequest, "request_id"> {
  return {
    schema_version: 1,
    goal: input.goal,
    mode: input.constraints.mode,
    requested_profile_id: input.constraints.requested_profile_id,
    desired_outcomes: input.constraints.desired_outcomes,
    audiences: input.constraints.audiences,
    in_scope: input.constraints.in_scope,
    out_of_scope: input.constraints.out_of_scope,
    handoff: input.constraints.handoff,
    run_constraints: input.constraints.run_constraints,
    hard_constraints: input.constraints.hard_constraints,
    non_goals: input.constraints.non_goals,
    known_assumptions: input.constraints.known_assumptions,
    known_uncertainties: input.constraints.known_uncertainties,
    prior_decisions: input.constraints.prior_decisions,
    standard_hints: input.constraints.standard_hints,
    input_artifact_ids: sortedStrings(input.inputArtifactIds),
  };
}

function definitionRequestSourceCount(request: DefinitionRequest): number {
  return (
    1 +
    request.desired_outcomes.length +
    request.audiences.length +
    request.in_scope.length +
    request.out_of_scope.length +
    request.hard_constraints.length +
    request.run_constraints.length +
    request.non_goals.length +
    request.known_assumptions.length +
    request.known_uncertainties.length +
    request.prior_decisions.length +
    request.standard_hints.length +
    request.input_artifact_ids.length
  );
}

function validateDefinitionRequestContent(request: DefinitionRequest): void {
  validateHandoff(request.handoff);
  const issues: string[] = [];
  const textValues: readonly (readonly [string, string, number])[] = [
    [request.goal, "goal", 16_384],
    ...request.desired_outcomes.map((value) => [value, "desired outcome", 4_096] as const),
    ...request.audiences.map((value) => [value, "audience", 1_024] as const),
    ...request.in_scope.map((value) => [value, "in-scope item", 4_096] as const),
    ...request.out_of_scope.map((value) => [value, "out-of-scope item", 4_096] as const),
    ...request.hard_constraints.map((value) => [value, "hard constraint", 4_096] as const),
    ...request.run_constraints.map((value) => [value, "run constraint", 4_096] as const),
    ...request.non_goals.map((value) => [value, "non-goal", 4_096] as const),
  ];
  for (const [value, label, maximum] of textValues) {
    collectIssue(issues, () => validateText(value, `DefinitionRequest ${label}`, maximum));
  }
  for (const value of request.known_assumptions) {
    collectIssue(issues, () =>
      validateText(value.statement, "DefinitionRequest assumption", 4_096)
    );
  }
  for (const value of request.known_uncertainties) {
    collectIssue(issues, () =>
      validateText(value.question, "DefinitionRequest uncertainty", 4_096)
    );
  }
  for (const value of request.prior_decisions) {
    collectIssue(issues, () =>
      validateText(value.statement, "DefinitionRequest prior decision", 4_096)
    );
    collectIssue(issues, () =>
      validateText(value.binding_effect, "DefinitionRequest binding effect", 4_096)
    );
  }
  for (const value of request.standard_hints) {
    collectIssue(issues, () => validateText(value.standard, "DefinitionRequest standard", 512));
    collectIssue(issues, () =>
      validateText(value.relevance, "DefinitionRequest standard relevance", 1_024)
    );
  }
  for (const [values, label] of [
    [request.desired_outcomes, "desired outcomes"],
    [request.audiences, "audiences"],
    [request.in_scope, "in-scope items"],
    [request.out_of_scope, "out-of-scope items"],
    [request.hard_constraints, "hard constraints"],
    [request.run_constraints, "run constraints"],
    [request.non_goals, "non-goals"],
    [request.known_assumptions, "assumptions"],
    [request.known_uncertainties, "uncertainties"],
    [request.prior_decisions, "prior decisions"],
    [request.standard_hints, "standard hints"],
  ] as const) {
    collectIssue(issues, () => assertCanonicalUnique(values, `DefinitionRequest ${label}`));
  }
  collectIssue(issues, () =>
    assertUnique(request.input_artifact_ids, "DefinitionRequest input artifact IDs")
  );
  if (definitionRequestSourceCount(request) > MAX_DEFINITION_SOURCE_ITEMS) {
    issues.push(`DefinitionRequest may derive at most ${MAX_DEFINITION_SOURCE_ITEMS} source items`);
  }
  if (
    canonicalJson(request.input_artifact_ids) !==
    canonicalJson(sortedStrings(request.input_artifact_ids))
  ) {
    issues.push("DefinitionRequest input artifact IDs must be lexicographically sorted");
  }
  const { request_id: ignoredId, ...seed } = request;
  void ignoredId;
  if (request.request_id !== stableDefinitionId("definition-request", seed)) {
    issues.push("DefinitionRequest request_id does not match its canonical seed");
  }
  const safe = sanitizedIssues(issues);
  if (safe.length > 0) throw new SkillSchemaValidationError("DefinitionRequest", safe);
}

export function validateDefinitionRequest(value: unknown): DefinitionRequest {
  const request = validateSkillSchema(DefinitionRequestSchema, value, "DefinitionRequest");
  validateDefinitionRequestContent(request);
  return request;
}

export function canonicalizeDefinitionRequest(input: {
  readonly goal: string;
  readonly constraints: unknown;
  readonly exactInputArtifactIds: readonly string[];
}): DefinitionRequest {
  validateText(input.goal, "DefinitionRequest admitted goal", 16_384);
  const constraints = validateSkillSchema(
    DefinitionRequestConstraintsSchema,
    input.constraints,
    "DefinitionRequestConstraints"
  );
  if (input.exactInputArtifactIds.length > MAX_DEFINE_INPUTS) {
    throw new SkillSchemaValidationError("DefinitionRequest", [
      `at most ${MAX_DEFINE_INPUTS} exact inputs are permitted`,
    ]);
  }
  const seed = definitionRequestSeed({
    goal: input.goal,
    constraints,
    inputArtifactIds: input.exactInputArtifactIds,
  });
  return validateDefinitionRequest({
    ...seed,
    request_id: stableDefinitionId("definition-request", seed),
  });
}

export function definitionRequestConstraints(value: unknown): DefinitionRequestConstraints {
  const request = validateDefinitionRequest(value);
  return {
    schema_version: 1,
    mode: request.mode,
    requested_profile_id: request.requested_profile_id,
    desired_outcomes: request.desired_outcomes,
    audiences: request.audiences,
    in_scope: request.in_scope,
    out_of_scope: request.out_of_scope,
    handoff: request.handoff,
    run_constraints: request.run_constraints,
    hard_constraints: request.hard_constraints,
    non_goals: request.non_goals,
    known_assumptions: request.known_assumptions,
    known_uncertainties: request.known_uncertainties,
    prior_decisions: request.prior_decisions,
    standard_hints: request.standard_hints,
  };
}

export function definitionRequestSha256(value: unknown): string {
  return sha256(canonicalJson(validateDefinitionRequest(value)));
}

export function definitionSourceManifest(
  requestValue: unknown,
  requestRef: ArtifactRef
): DefinitionSourceManifest {
  const request = validateDefinitionRequest(requestValue);
  const requestBytes = canonicalJson(request);
  const requestSha = sha256(requestBytes);
  if (
    requestRef.kind !== "definition-request" ||
    requestRef.phase !== "intake" ||
    requestRef.content_schema?.schema_id !== "penny.definition-request.v1" ||
    requestRef.content_schema.schema_version !== 1 ||
    requestRef.content_digest !== requestSha ||
    requestRef.byte_length !== Buffer.byteLength(requestBytes, "utf8") ||
    requestRef.store_ref !== `artifact://sha256/${requestSha}`
  ) {
    throw new Error("DefinitionSourceManifest requires the exact admitted request ref");
  }
  const sources = definitionRequestSourceItems(request);
  return validateSkillSchema(
    DefinitionSourceManifestSchema,
    {
      schema_id: "penny.definition-source-manifest.v1",
      schema_version: 1,
      request_ref: requestRef,
      request_sha256: definitionRequestSha256(request),
      source_count: sources.length,
      sources,
    },
    "DefinitionSourceManifest"
  );
}

export function validateDefinitionSourceManifest(
  value: unknown,
  requestValue: unknown,
  requestRef: ArtifactRef
): DefinitionSourceManifest {
  const manifest = validateSkillSchema(
    DefinitionSourceManifestSchema,
    value,
    "DefinitionSourceManifest"
  );
  if (
    canonicalJson(manifest) !== canonicalJson(definitionSourceManifest(requestValue, requestRef))
  ) {
    throw new Error(
      "DefinitionSourceManifest request binding or ordered source inventory diverged"
    );
  }
  return manifest;
}

type DefinitionSourceSeed = {
  readonly kind: Static<typeof SourceItemKindSchema>;
  readonly value: unknown;
};

/** Ordered source values in manifest ordinal order; the single source of numbering. */
function definitionRequestSourceSeeds(request: DefinitionRequest): DefinitionSourceSeed[] {
  return [
    { kind: "goal", value: request.goal },
    ...request.desired_outcomes.map((entry) => ({
      kind: "desired_outcome" as const,
      value: entry,
    })),
    ...request.audiences.map((entry) => ({ kind: "audience" as const, value: entry })),
    ...request.in_scope.map((entry) => ({ kind: "in_scope" as const, value: entry })),
    ...request.out_of_scope.map((entry) => ({ kind: "out_of_scope" as const, value: entry })),
    ...request.hard_constraints.map((entry) => ({
      kind: "hard_constraint" as const,
      value: entry,
    })),
    ...request.non_goals.map((entry) => ({ kind: "non_goal" as const, value: entry })),
    ...request.known_assumptions.map((entry) => ({ kind: "assumption" as const, value: entry })),
    ...request.known_uncertainties.map((entry) => ({ kind: "uncertainty" as const, value: entry })),
    ...request.prior_decisions.map((entry) => ({ kind: "prior_decision" as const, value: entry })),
    ...request.standard_hints.map((entry) => ({ kind: "standard_hint" as const, value: entry })),
    ...request.run_constraints.map((entry) => ({ kind: "run_constraint" as const, value: entry })),
    ...request.input_artifact_ids.map((entry) => ({
      kind: "input_artifact" as const,
      value: entry,
    })),
  ];
}

/** Request values for each source ordinal, for presentation of an already validated request. */
export function definitionRequestSourceValues(value: unknown): readonly unknown[] {
  return definitionRequestSourceSeeds(validateDefinitionRequest(value)).map((seed) => seed.value);
}

export function definitionRequestSourceItems(value: unknown): readonly DefinitionSourceItem[] {
  const request = validateDefinitionRequest(value);
  return definitionRequestSourceSeeds(request).map((seed, ordinal) => {
    const canonicalValueSha256 = sha256(canonicalJson(seed.value));
    return validateSkillSchema(
      DefinitionSourceItemSchema,
      {
        source_item_id: stableDefinitionId("definition-source", {
          kind: seed.kind,
          canonical_value_sha256: canonicalValueSha256,
        }),
        kind: seed.kind,
        ordinal,
        canonical_value_sha256: canonicalValueSha256,
      },
      "DefinitionSourceItem"
    );
  });
}

function profileBinding(profileId: SpecificationProfileId): Static<typeof ProfileBindingSchema> {
  const profile = specificationProfile(profileId);
  return {
    profile_id: profile.profile_id,
    profile_version: profile.profile_version,
    profile_sha256: profile.profile_sha256,
  };
}

function assertProfileBinding(binding: Static<typeof ProfileBindingSchema>): SpecificationProfile {
  const profile = specificationProfile(binding.profile_id);
  if (
    binding.profile_version !== profile.profile_version ||
    binding.profile_sha256 !== profile.profile_sha256
  ) {
    throw new Error("specification profile binding is stale");
  }
  return validateSpecificationProfile(profile);
}

type DraftCore = SpecificationDraft["specification"];

const DRAFT_ITEM_KINDS = [
  "objective",
  "requirement",
  "acceptance_criterion",
  "constraint",
  "non_goal",
  "assumption",
  "risk",
  "open_question",
  "standard",
  "design_decision",
  "reference",
] as const satisfies readonly Static<typeof ProductItemKindSchema>[];

function draftCollections(core: DraftCore) {
  return {
    objective: core.objectives,
    requirement: core.requirements,
    acceptance_criterion: core.acceptance_criteria,
    constraint: core.constraints,
    non_goal: core.non_goals,
    assumption: core.assumptions,
    risk: core.risks,
    open_question: core.open_questions,
    standard: core.standards_status,
    design_decision: core.design_decisions ?? [],
    reference: core.references ?? [],
  };
}

function validateDraftCore(core: DraftCore): void {
  const issues: string[] = [];
  for (const [value, label, maxBytes] of [
    [core.applicability_reason, "applicability reason", 4_096],
    [core.title, "title", 512],
    [core.summary, "summary", 4_096],
    [core.planning_readiness_reason, "planning readiness reason", 4_096],
  ] as const) {
    collectIssue(issues, () => validateText(value, `Specification draft ${label}`, maxBytes));
  }
  collectIssue(issues, () => assertProfileBinding(core.profile));
  collectIssue(issues, () => validateDecisionReferenceText(core));
  for (const requirement of core.requirements)
    collectIssue(issues, () => validateRequirementPresentation(requirement, "Specification draft"));
  for (const [kind, items] of Object.entries(draftCollections(core))) {
    // Draft identity does not make otherwise duplicate authored rows distinct.
    collectIssue(issues, () =>
      assertCanonicalUnique(
        items.map(({ draft_key: _draftKey, ...item }) => item),
        `Specification draft ${kind} items`
      )
    );
  }
  collectIssue(issues, () =>
    assertUnique(
      core.supersession_intents.map((entry) => entry.prior_item_id),
      "Specification draft supersession prior IDs"
    )
  );
  if (issues.length > 0) throw draftFailure("SCHEMA_INVALID", issues);
}

function priorSpecificationItemIds(
  specification: Pick<
    Specification,
    | "objectives"
    | "requirements"
    | "acceptance_criteria"
    | "constraints"
    | "non_goals"
    | "assumptions"
    | "risks"
    | "open_questions"
    | "standards_status"
    | "design_decisions"
    | "references"
  >
): readonly string[] {
  return [
    ...specification.objectives,
    ...specification.requirements,
    ...specification.acceptance_criteria,
    ...specification.constraints,
    ...specification.non_goals,
    ...specification.assumptions,
    ...specification.risks,
    ...specification.open_questions,
    ...specification.standards_status,
    ...(specification.design_decisions ?? []),
    ...(specification.references ?? []),
  ].map((entry) => entry.item_id);
}

export function validateProtectedDefinitionDraft(input: {
  readonly request: unknown;
  readonly draft: SpecificationDraft;
}): void {
  const request = validateDefinitionRequest(input.request);
  assertDefinitionProtectedContentRepresentable(request);
  const draft = parseSpecificationDraftShape(input.draft).specification;
  const sources = definitionRequestSourceItems(request);
  const issues: string[] = [];
  const requireItem = (
    kind: DefinitionSourceItem["kind"],
    value: string,
    items: readonly { statement: string; source_item_indexes: number[] }[],
    index: number,
    label: string
  ) => {
    const ordinal = sources.filter((source) => source.kind === kind)[index]?.ordinal;
    if (
      ordinal === undefined ||
      !items.some((item) => item.statement === value && item.source_item_indexes.includes(ordinal))
    ) {
      issues.push(`${label}[${index}] must be preserved verbatim with its source ordinal`);
    } else if (
      draft.source_coverage.find((row) => row.source_item_index === ordinal)?.disposition !==
      "incorporated"
    ) {
      issues.push(`${label}[${index}] must have incorporated source coverage`);
    }
  };
  request.hard_constraints.forEach((value, index) =>
    requireItem("hard_constraint", value, draft.constraints, index, "hard_constraints")
  );
  request.non_goals.forEach((value, index) =>
    requireItem("non_goal", value, draft.non_goals, index, "non_goals")
  );
  request.out_of_scope.forEach((value, index) => {
    if (!draft.scope.excluded.includes(value)) {
      issues.push(`out_of_scope[${index}] must remain verbatim in scope.excluded`);
    }
    requireItem("out_of_scope", value, draft.non_goals, index, "out_of_scope");
  });
  request.prior_decisions.forEach((value, index) =>
    requireItem(
      "prior_decision",
      value.binding_effect,
      [...draft.requirements, ...draft.constraints, ...draft.non_goals],
      index,
      "prior_decisions"
    )
  );
  if (issues.length > 0)
    throw new SpecificationDraftValidationError("SEMANTIC_INVALID", sanitizedIssues(issues));
}

type SpecificationDraftContext = {
  readonly request: DefinitionRequest;
  readonly frame: DefinitionFrame;
  readonly priorSpecification?: unknown;
  readonly admission?: EvidenceAdmissionV2;
};

function validateDecisionReferenceText(core: {
  readonly design_decisions?: readonly {
    readonly statement: string;
    readonly basis: string;
    readonly change_trigger: string;
  }[];
  readonly references?: readonly {
    readonly label: string;
    readonly locator: string;
    readonly note?: string;
  }[];
}): void {
  for (const entry of core.design_decisions ?? []) {
    validateText(entry.statement, "design decision statement", 4_096);
    validateText(entry.basis, "design decision basis", 2_048);
    validateText(entry.change_trigger, "design decision change trigger", 2_048);
  }
  for (const entry of core.references ?? []) {
    validateText(entry.label, "reference label", 512);
    validateText(entry.locator, "reference locator", 4_096);
    if (entry.note !== undefined) validateText(entry.note, "reference note", 2_048);
  }
}

function categoryApplicabilityIssues(
  core: {
    readonly requirements: readonly { readonly category: string }[];
    readonly category_applicability: DraftCore["category_applicability"];
  },
  profile: SpecificationProfile
): string[] {
  const issues: string[] = [];
  const categories = new Set(core.requirements.map((entry) => entry.category));
  const exclusions = new Set<string>();
  for (const entry of core.category_applicability) {
    if (exclusions.has(entry.category))
      issues.push(`duplicate category applicability '${entry.category}'`);
    exclusions.add(entry.category);
    if (categories.has(entry.category))
      issues.push(
        `category '${entry.category}' has both requirements and not_applicable rationale`
      );
    collectIssue(issues, () =>
      validateText(entry.rationale, "category applicability rationale", 2_048)
    );
  }
  for (const required of profile.required_requirement_categories) {
    if (!categories.has(required) && !exclusions.has(required))
      issues.push(`profile-required requirement category '${required}' is absent`);
  }
  return issues;
}

function validateAndProjectDraft(draft: SpecificationDraft, input: SpecificationDraftContext) {
  const { request, admission } = input;
  const frame = validateSkillSchema(DefinitionFrameSchema, input.frame, "DefinitionFrame");
  assertDefinitionFrameIdentity(frame, request);
  const prior =
    input.priorSpecification === undefined
      ? undefined
      : validateSpecification(input.priorSpecification, { skipRevisionClosure: true });
  const sealIssues = v3DraftSealIssues(draft, request);
  if (sealIssues.length > 0) {
    throw new SpecificationDraftValidationError(
      "SEMANTIC_INVALID",
      sealIssues.map((issue) => issue.detail),
      [],
      sealIssues
    );
  }
  try {
    validateDraftSupportShape(draft);
  } catch (error) {
    throw draftFailure(
      "PROJECTION_INVALID",
      error instanceof Error ? error.message : "invalid support claims"
    );
  }
  const core = draft.specification;
  validateDraftCore(core);
  const issues: string[] = [];
  if (canonicalJson(core.profile) !== canonicalJson(frame.profile)) {
    issues.push("draft profile must equal the admitted DefinitionFrame profile");
  }
  const evidenceIds = new Map<string, string[]>();
  for (const claim of draft.support_claims) {
    if (claim.target.kind === "standard") {
      evidenceIds.set(
        claim.target.standard_key,
        definitionStandardEvidenceIds(claim.support, admission)
      );
    }
  }
  for (const standard of core.standards_status) {
    if (standard.evidence_artifact_slots.length !== 0) {
      issues.push("standards use only target-specific support claims, not evidence artifact slots");
    }
    const count = evidenceIds.get(standard.draft_key)?.length ?? 0;
    if (standard.status === "satisfied_with_evidence" && count === 0)
      issues.push("satisfied_with_evidence standard requires exact admitted evidence");
    if (standard.status !== "satisfied_with_evidence" && count > 0)
      issues.push("only satisfied_with_evidence may claim exact evidence artifacts");
  }
  const profile = assertProfileBinding(core.profile);
  issues.push(...categoryApplicabilityIssues(core, profile));
  const standardCategories = new Set(core.standards_status.map((entry) => entry.category));
  for (const required of profile.required_standard_categories) {
    if (!standardCategories.has(required))
      issues.push(`profile-required standard category '${required}' is absent`);
  }
  const blockingQuestion = core.open_questions.some((entry) => entry.blocking);
  const unresolvedSource = core.source_coverage.some((entry) => entry.disposition === "unresolved");
  if (core.disposition === "ready") {
    if (blockingQuestion) issues.push("ready specification cannot contain blocking questions");
    if (unresolvedSource)
      issues.push("ready specification cannot contain unresolved source coverage");
  } else if (!blockingQuestion && !unresolvedSource) {
    issues.push("blocked specification requires a blocking question or unresolved source item");
  }
  if (request.mode === "create") {
    if (prior !== undefined) issues.push("create request cannot admit a prior specification");
    if (core.supersession_intents.length > 0)
      issues.push("create request cannot contain supersession intents");
  } else if (prior === undefined) {
    issues.push("revise request requires one prior Specification");
  } else {
    const priorIds = new Set(priorSpecificationItemIds(prior));
    for (const intent of core.supersession_intents) {
      if (!priorIds.has(intent.prior_item_id)) {
        issues.push(`supersession references unknown prior item '${intent.prior_item_id}'`);
      }
    }
  }
  if (issues.length > 0) throw draftFailure("SEMANTIC_INVALID", issues);
  const semantic = projectValidatedSpecificationDraft(core, request, evidenceIds, prior);
  if (prior !== undefined) {
    const currentIds = new Set(priorSpecificationItemIds(semantic));
    const superseded = new Set(semantic.supersession.map((entry) => entry.prior_item_id));
    for (const priorId of priorSpecificationItemIds(prior)) {
      if (!currentIds.has(priorId) && !superseded.has(priorId)) {
        issues.push(`revision silently drops prior item '${priorId}'`);
      }
    }
    for (const entry of semantic.supersession) {
      if (currentIds.has(entry.prior_item_id)) {
        issues.push("supersession cannot replace a prior item retained by the revision");
      }
    }
  }
  if (issues.length > 0) throw draftFailure("SEMANTIC_INVALID", issues);
  validateProtectedDefinitionDraft({ request, draft });
  return semantic;
}

/** Validate a current draft object; use the persisted draft parser for bytes. */
export function validateSpecificationDraft(
  value: unknown,
  input: SpecificationDraftContext
): SpecificationDraft {
  let draft: SpecificationDraft;
  try {
    draft = parseSpecificationDraftShape(value);
    validateSpecificationReport(
      draft.specification_report,
      "SpecificationDraft specification report"
    );
  } catch (error) {
    throw draftFailure(
      "SCHEMA_INVALID",
      error instanceof Error ? error.message : "invalid SpecificationDraft"
    );
  }
  validateAndProjectDraft(draft, { ...input, request: validateDefinitionRequest(input.request) });
  return draft;
}

function draftFailure(
  failureClass: SpecificationDraftFailureClass,
  issues: string | readonly string[]
): SpecificationDraftValidationError {
  return new SpecificationDraftValidationError(
    failureClass,
    sanitizedIssues(typeof issues === "string" ? [issues] : issues)
  );
}

export function parsePersistedSpecificationRoutingSummary(
  value: string
): SpecificationRoutingSummary | undefined {
  if (
    Buffer.byteLength(value, "utf8") > MAX_SPECIFICATION_SUMMARY_LINE_BYTES ||
    !value.startsWith(SPECIFICATION_SUMMARY_PREFIX)
  )
    return undefined;
  try {
    return validateSkillSchema(
      SpecificationRoutingSummarySchema,
      JSON.parse(value.slice(SPECIFICATION_SUMMARY_PREFIX.length)),
      "Specification draft routing summary"
    );
  } catch {
    return undefined;
  }
}

function mappedValue<T>(index: number, values: readonly T[], label: string): T {
  const value = values[index];
  if (value === undefined) throw new Error(`${label} index ${index} is out of range`);
  return value;
}

function mappedValues<T>(indexes: readonly number[], values: readonly T[], label: string): T[] {
  return indexes.map((index) => mappedValue(index, values, label));
}

function itemId(kind: string, seed: unknown): string {
  return stableDefinitionId(`spec-${kind}`, seed);
}

interface ProjectedSpecification {
  readonly semantic: Omit<
    Specification,
    | "schema_version"
    | "specification_id"
    | "specification_report"
    | "request"
    | "request_sha256"
    | "source_lineage"
  >;
}

// The stable ID seed deliberately omits provenance links. Whole-object uniqueness
// cannot detect two authored rows that will collapse to one sealed identity.
function assertProjectedItemIdsUnique(
  semantic: Pick<
    ProjectedSpecification["semantic"],
    | "objectives"
    | "requirements"
    | "acceptance_criteria"
    | "constraints"
    | "non_goals"
    | "assumptions"
    | "risks"
    | "open_questions"
    | "standards_status"
    | "design_decisions"
    | "references"
  >
): void {
  const collections = {
    objective: semantic.objectives,
    requirement: semantic.requirements,
    acceptance_criterion: semantic.acceptance_criteria,
    constraint: semantic.constraints,
    non_goal: semantic.non_goals,
    assumption: semantic.assumptions,
    risk: semantic.risks,
    open_question: semantic.open_questions,
    standard: semantic.standards_status,
    design_decision: semantic.design_decisions ?? [],
    reference: semantic.references ?? [],
  };
  for (const [kind, items] of Object.entries(collections)) {
    const seen = new Map<string, number>();
    items.forEach((item, index) => {
      const first = seen.get(item.item_id);
      if (first !== undefined) {
        throw new SpecificationDraftValidationError("PROJECTION_INVALID", [
          `${kind} projected stable ID collision at indexes ${first} and ${index}`,
        ]);
      }
      seen.set(item.item_id, index);
    });
  }
}

function mappedKey(key: string, ids: ReadonlyMap<string, string>): string {
  const id = ids.get(key);
  if (id === undefined) throw new Error(`missing draft key '${key}' during projection`);
  return id;
}

function projectValidatedSpecificationDraft(
  draft: DraftCore,
  request: DefinitionRequest,
  standardEvidenceIds: ReadonlyMap<string, string[]>,
  prior?: Specification
): ProjectedSpecification["semantic"] {
  const sources = definitionRequestSourceItems(request);
  const sourceIds = sources.map((entry) => entry.source_item_id);
  const mapSources = (indexes: readonly number[]) =>
    sortedStrings(mappedValues(indexes, sourceIds, "source item"));

  const objectives = draft.objectives.map((entry) => {
    const seed = { statement: entry.statement };
    return {
      item_id: itemId("objective", seed),
      statement: entry.statement,
      source_item_ids: mapSources(entry.source_item_indexes),
    };
  });
  const objectiveIds = new Map(
    draft.objectives.map((entry, index) => [
      entry.draft_key,
      mappedValue(index, objectives, "objective").item_id,
    ])
  );
  const requirements = draft.requirements.map((entry) => {
    const objective_ids = sortedStrings(
      entry.objective_keys.map((key) => mappedKey(key, objectiveIds))
    );
    const seed = {
      statement: entry.statement,
      category: entry.category,
      priority: entry.priority,
      objective_ids,
    };
    // Title and topic are presentation only, so they never change the stable item ID.
    return {
      item_id: itemId("requirement", seed),
      ...(entry.title === undefined ? {} : { title: entry.title }),
      ...(entry.topic === undefined ? {} : { topic: entry.topic }),
      ...seed,
      source_item_ids: mapSources(entry.source_item_indexes),
    };
  });
  const requirementIds = new Map(
    draft.requirements.map((entry, index) => [
      entry.draft_key,
      mappedValue(index, requirements, "requirement").item_id,
    ])
  );
  // Placement is presentation only, so it never changes a stable item ID.
  const primaryRequirement = (
    key: string | undefined
  ): { readonly primary_requirement_id?: string } =>
    key === undefined ? {} : { primary_requirement_id: mappedKey(key, requirementIds) };
  const acceptanceCriteria = draft.acceptance_criteria.map((entry) => {
    const requirement_ids = sortedStrings(
      entry.requirement_keys.map((key) => mappedKey(key, requirementIds))
    );
    const seed = {
      statement: entry.statement,
      observation: entry.observation,
      requirement_ids,
    };
    return {
      item_id: itemId("acceptance", seed),
      ...seed,
      ...primaryRequirement(entry.primary_requirement_key),
      source_item_ids: mapSources(entry.source_item_indexes),
    };
  });
  const statementItems = (kind: string, entries: DraftCore["constraints"]) =>
    entries.map((entry) => ({
      item_id: itemId(kind, { statement: entry.statement }),
      statement: entry.statement,
      source_item_ids: mapSources(entry.source_item_indexes),
    }));
  const constraints = statementItems("constraint", draft.constraints);
  const nonGoals = statementItems("non-goal", draft.non_goals);
  const assumptions = draft.assumptions.map((entry) => ({
    item_id: itemId("assumption", { statement: entry.statement }),
    statement: entry.statement,
    ...primaryRequirement(entry.primary_requirement_key),
    source_item_ids: mapSources(entry.source_item_indexes),
  }));
  const risks = draft.risks.map((entry) => {
    const seed = { statement: entry.statement, impact: entry.impact, mitigation: entry.mitigation };
    return {
      item_id: itemId("risk", seed),
      ...seed,
      ...primaryRequirement(entry.primary_requirement_key),
      source_item_ids: mapSources(entry.source_item_indexes),
    };
  });
  const openQuestions = draft.open_questions.map((entry) => {
    const seed = { question: entry.question, owner: entry.owner, blocking: entry.blocking };
    return {
      item_id: itemId("question", seed),
      ...seed,
      ...primaryRequirement(entry.primary_requirement_key),
      source_item_ids: mapSources(entry.source_item_indexes),
    };
  });
  const standardsStatus = draft.standards_status.map((entry) => {
    const evidence_artifact_ids = standardEvidenceIds.get(entry.draft_key) ?? [];
    const seed = {
      category: entry.category,
      standard: entry.standard,
      status: entry.status,
      rationale: entry.rationale,
      evidence_artifact_ids,
    };
    return {
      item_id: itemId("standard", seed),
      ...seed,
      source_item_ids: mapSources(entry.source_item_indexes),
    };
  });
  const references = (draft.references ?? []).map((entry) => {
    const seed = {
      label: entry.label,
      locator: entry.locator,
      ...(entry.note === undefined ? {} : { note: entry.note }),
    };
    return {
      item_id: itemId("reference", seed),
      ...seed,
      source_item_ids: mapSources(entry.source_item_indexes ?? []),
    };
  });
  const referenceIds = new Map(
    (draft.references ?? []).map((entry, index) => [
      entry.draft_key,
      mappedValue(index, references, "reference").item_id,
    ])
  );
  const designDecisions = (draft.design_decisions ?? []).map((entry) => {
    const seed = {
      statement: entry.statement,
      decision_status: entry.decision_status,
      evidence_status: entry.evidence_status,
      basis: entry.basis,
      change_trigger: entry.change_trigger,
      reference_ids: sortedStrings(entry.reference_keys.map((key) => mappedKey(key, referenceIds))),
      requirement_ids: sortedStrings(
        entry.requirement_keys.map((key) => mappedKey(key, requirementIds))
      ),
    };
    return {
      item_id: itemId("design-decision", seed),
      ...seed,
      ...primaryRequirement(entry.primary_requirement_key),
      source_item_ids: mapSources(entry.source_item_indexes ?? []),
    };
  });
  const itemCollections = {
    objective: objectives,
    requirement: requirements,
    acceptance_criterion: acceptanceCriteria,
    constraint: constraints,
    non_goal: nonGoals,
    assumption: assumptions,
    risk: risks,
    open_question: openQuestions,
    standard: standardsStatus,
    design_decision: designDecisions,
    reference: references,
  };
  assertProjectedItemIdsUnique({
    objectives,
    requirements,
    acceptance_criteria: acceptanceCriteria,
    constraints,
    non_goals: nonGoals,
    assumptions,
    risks,
    open_questions: openQuestions,
    standards_status: standardsStatus,
    design_decisions: designDecisions,
    references,
  });
  const itemIdByRef = new Map<string, string>();
  const productIdsBySource = new Map<string, string[]>();
  const collections = draftCollections(draft);
  for (const kind of DRAFT_ITEM_KINDS) {
    itemCollections[kind].forEach((entry, index) => {
      const key = collections[kind][index]?.draft_key;
      if (key === undefined) throw new Error(`missing ${kind} draft key during projection`);
      itemIdByRef.set(`${kind}:${key}`, entry.item_id);
      for (const sourceId of entry.source_item_ids) {
        const ids = productIdsBySource.get(sourceId) ?? [];
        ids.push(entry.item_id);
        productIdsBySource.set(sourceId, ids);
      }
    });
  }
  const sourceCoverage = draft.source_coverage
    .map((entry) => {
      const source_item_id = mappedValue(entry.source_item_index, sourceIds, "source coverage");
      return {
        source_item_id,
        disposition: entry.disposition,
        product_item_ids: sortedStrings(productIdsBySource.get(source_item_id) ?? []),
        rationale: entry.rationale,
      };
    })
    .sort((left, right) => left.source_item_id.localeCompare(right.source_item_id));
  const supersession = draft.supersession_intents
    .map((entry) => {
      const replacementId =
        entry.replacement === null
          ? null
          : itemIdByRef.get(`${entry.replacement.kind}:${entry.replacement.draft_key}`);
      if (replacementId === undefined) {
        throw new SpecificationDraftValidationError("PROJECTION_INVALID", [
          "supersession replacement projection failed",
        ]);
      }
      return {
        prior_item_id: entry.prior_item_id,
        replacement_item_id: replacementId,
        reason: entry.reason,
      };
    })
    .sort((left, right) => left.prior_item_id.localeCompare(right.prior_item_id));
  const sortItems = <T extends { item_id: string }>(entries: readonly T[]): T[] =>
    [...entries].sort((left, right) => left.item_id.localeCompare(right.item_id));
  const sortedObjectives = sortItems(objectives);
  const sortedRequirements = sortItems(requirements);
  const sortedAcceptance = sortItems(acceptanceCriteria);
  const sortedConstraints = sortItems(constraints);
  const sortedNonGoals = sortItems(nonGoals);
  const sortedAssumptions = sortItems(assumptions);
  const sortedRisks = sortItems(risks);
  const sortedQuestions = sortItems(openQuestions);
  const sortedStandards = sortItems(standardsStatus);
  const blockingQuestionIds = sortedStrings(
    sortedQuestions.filter((entry) => entry.blocking).map((entry) => entry.item_id)
  );
  const semantic = {
    handoff: request.handoff,
    disposition: draft.disposition,
    applicability_reason: draft.applicability_reason,
    profile: draft.profile,
    title: draft.title,
    summary: draft.summary,
    audiences: sortedStrings(draft.audiences),
    scope: {
      included: sortedStrings(draft.scope.included),
      excluded: sortedStrings(draft.scope.excluded),
    },
    source_items: [...sources],
    objectives: sortedObjectives,
    requirements: sortedRequirements,
    acceptance_criteria: sortedAcceptance,
    constraints: sortedConstraints,
    non_goals: sortedNonGoals,
    assumptions: sortedAssumptions,
    risks: sortedRisks,
    open_questions: sortedQuestions,
    standards_status: sortedStandards,
    ...(draft.design_decisions === undefined
      ? {}
      : { design_decisions: sortItems(designDecisions) }),
    ...(draft.references === undefined ? {} : { references: sortItems(references) }),
    category_applicability: [...draft.category_applicability].sort((a, b) =>
      a.category.localeCompare(b.category)
    ),
    source_coverage: sourceCoverage,
    supersession,
    supersedes_specification_ids: prior === undefined ? [] : [prior.specification_id],
    planning_handoff: {
      schema_version: 1 as const,
      planning_ready: draft.disposition === "ready",
      planning_readiness_reason: draft.planning_readiness_reason,
      objective_ids: sortedObjectives.map((entry) => entry.item_id),
      requirement_ids: sortedRequirements.map((entry) => entry.item_id),
      acceptance_criterion_ids: sortedAcceptance.map((entry) => entry.item_id),
      constraint_ids: sortedConstraints.map((entry) => entry.item_id),
      non_goal_ids: sortedNonGoals.map((entry) => entry.item_id),
      assumption_ids: sortedAssumptions.map((entry) => entry.item_id),
      risk_ids: sortedRisks.map((entry) => entry.item_id),
      blocking_question_ids: blockingQuestionIds,
      standard_ids: sortedStandards.map((entry) => entry.item_id),
    },
    confidence: draft.confidence,
    planning_started: false as const,
    taskification_started: false as const,
    execution_started: false as const,
  };
  return semantic;
}

export function specificationLineageSha256(value: unknown): string {
  return sha256(
    canonicalJson(
      validateSkillSchema(
        SpecificationLineagePreimageSchema,
        value,
        "Specification lineage preimage"
      )
    )
  );
}

function validateSpecificationSemantics(
  specification: Specification,
  options: { readonly priorSpecification?: Specification; readonly skipRevisionClosure?: boolean }
): void {
  validateHandoff(specification.handoff);
  validateDecisionReferenceText(specification);
  if (canonicalJson(specification.handoff) !== canonicalJson(specification.request.handoff)) {
    throw new SkillSchemaValidationError("Specification", [
      "handoff must match its request unchanged",
    ]);
  }
  assertProfileBinding(specification.profile);
  validateSpecificationReport(
    specification.specification_report,
    "Specification specification report"
  );
  if (specification.request_sha256 !== definitionRequestSha256(specification.request)) {
    throw new Error("Specification request digest drifted");
  }
  const expectedSources = definitionRequestSourceItems(specification.request);
  if (canonicalJson(specification.source_items) !== canonicalJson(expectedSources)) {
    throw new Error("Specification source items drifted from its request");
  }
  const profile = specificationProfile(specification.profile.profile_id);
  const applicabilityIssues = categoryApplicabilityIssues(specification, profile);
  if (applicabilityIssues.length > 0)
    throw new SkillSchemaValidationError("Specification", applicabilityIssues);
  assertSorted(
    specification.category_applicability.map((entry) => entry.category),
    "category applicability"
  );
  const standardCategories = new Set(specification.standards_status.map((entry) => entry.category));
  for (const required of profile.required_standard_categories) {
    if (!standardCategories.has(required))
      throw new Error(`required standard category '${required}' is absent`);
  }
  const allItems = [
    ...specification.objectives,
    ...specification.requirements,
    ...specification.acceptance_criteria,
    ...specification.constraints,
    ...specification.non_goals,
    ...specification.assumptions,
    ...specification.risks,
    ...specification.open_questions,
    ...specification.standards_status,
    ...(specification.design_decisions ?? []),
    ...(specification.references ?? []),
  ];
  assertUnique(
    allItems.map((entry) => entry.item_id),
    "Specification item IDs"
  );
  const itemIds = new Set(allItems.map((entry) => entry.item_id));
  const sourceIds = new Set(expectedSources.map((entry) => entry.source_item_id));
  for (const entry of allItems) {
    assertSorted(entry.source_item_ids, `Specification item '${entry.item_id}' source IDs`);
    if (entry.source_item_ids.some((id) => !sourceIds.has(id))) {
      throw new Error(`Specification item '${entry.item_id}' has an unknown source ID`);
    }
  }
  for (const collection of [
    specification.objectives,
    specification.requirements,
    specification.acceptance_criteria,
    specification.constraints,
    specification.non_goals,
    specification.assumptions,
    specification.risks,
    specification.open_questions,
    specification.standards_status,
    specification.design_decisions ?? [],
    specification.references ?? [],
  ]) {
    assertSorted(
      collection.map((entry) => entry.item_id),
      "Specification item collection"
    );
  }
  const objectiveIds = new Set(specification.objectives.map((entry) => entry.item_id));
  const requirementIds = new Set(specification.requirements.map((entry) => entry.item_id));
  for (const requirement of specification.requirements) {
    validateRequirementPresentation(requirement, "Specification");
    assertSorted(requirement.objective_ids, "Specification requirement objective IDs");
    if (requirement.objective_ids.some((id) => !objectiveIds.has(id))) {
      throw new Error("Specification requirement references an unknown objective");
    }
    const expected = itemId("requirement", {
      statement: requirement.statement,
      category: requirement.category,
      priority: requirement.priority,
      objective_ids: requirement.objective_ids,
    });
    if (requirement.item_id !== expected)
      throw new Error("Specification requirement stable ID drifted");
  }
  const criteriaCoverage = new Set<string>();
  for (const criterion of specification.acceptance_criteria) {
    assertSorted(criterion.requirement_ids, "Specification criterion requirement IDs");
    if (criterion.requirement_ids.some((id) => !requirementIds.has(id))) {
      throw new Error("Specification criterion references an unknown requirement");
    }
    criterion.requirement_ids.forEach((id) => criteriaCoverage.add(id));
    const expected = itemId("acceptance", {
      statement: criterion.statement,
      observation: criterion.observation,
      requirement_ids: criterion.requirement_ids,
    });
    if (criterion.item_id !== expected)
      throw new Error("Specification criterion stable ID drifted");
  }
  if ([...requirementIds].some((id) => !criteriaCoverage.has(id))) {
    throw new Error("Specification has a requirement without acceptance coverage");
  }
  // Placement names a known requirement; a criterion or decision's primary is one it links.
  for (const item of [
    ...specification.acceptance_criteria,
    ...(specification.design_decisions ?? []),
    ...specification.assumptions,
    ...specification.risks,
    ...specification.open_questions,
  ] as readonly { primary_requirement_id?: string; requirement_ids?: readonly string[] }[]) {
    const primary = item.primary_requirement_id;
    if (primary === undefined) continue;
    if (
      !requirementIds.has(primary) ||
      (item.requirement_ids !== undefined && !item.requirement_ids.includes(primary))
    )
      throw new Error("Specification primary requirement is not a linked requirement");
  }
  for (const objective of specification.objectives) {
    if (objective.item_id !== itemId("objective", { statement: objective.statement })) {
      throw new Error("Specification objective stable ID drifted");
    }
  }
  for (const [kind, collection] of [
    ["constraint", specification.constraints],
    ["non-goal", specification.non_goals],
    ["assumption", specification.assumptions],
  ] as const) {
    for (const entry of collection) {
      if (entry.item_id !== itemId(kind, { statement: entry.statement })) {
        throw new Error(`Specification ${kind} stable ID drifted`);
      }
    }
  }
  for (const risk of specification.risks) {
    if (
      risk.item_id !==
      itemId("risk", {
        statement: risk.statement,
        impact: risk.impact,
        mitigation: risk.mitigation,
      })
    )
      throw new Error("Specification risk stable ID drifted");
  }
  for (const question of specification.open_questions) {
    if (
      question.item_id !==
      itemId("question", {
        question: question.question,
        owner: question.owner,
        blocking: question.blocking,
      })
    )
      throw new Error("Specification question stable ID drifted");
  }
  for (const standard of specification.standards_status) {
    assertSorted(standard.evidence_artifact_ids, "Specification standard evidence IDs");
    if (
      standard.status === "satisfied_with_evidence" &&
      standard.evidence_artifact_ids.length === 0
    )
      throw new Error("satisfied_with_evidence requires exact evidence");
    if (standard.status !== "satisfied_with_evidence" && standard.evidence_artifact_ids.length > 0)
      throw new Error("only satisfied_with_evidence may carry exact evidence");
    if (
      standard.item_id !==
      itemId("standard", {
        category: standard.category,
        standard: standard.standard,
        status: standard.status,
        rationale: standard.rationale,
        evidence_artifact_ids: standard.evidence_artifact_ids,
      })
    )
      throw new Error("Specification standard stable ID drifted");
  }
  const referenceIds = new Set((specification.references ?? []).map((entry) => entry.item_id));
  for (const reference of specification.references ?? []) {
    const { item_id, source_item_ids: _sources, ...seed } = reference;
    if (item_id !== itemId("reference", seed))
      throw new Error("Specification reference stable ID drifted");
  }
  for (const decision of specification.design_decisions ?? []) {
    if (decision.evidence_status === "admitted_evidence")
      throw new SkillSchemaValidationError("Specification", [
        "UNSUPPORTED_DECISION_EVIDENCE_STATUS: admitted_evidence design decisions are unsupported",
      ]);
    assertSorted(decision.reference_ids, "design decision reference IDs");
    assertSorted(decision.requirement_ids, "design decision requirement IDs");
    if (
      decision.reference_ids.some((id) => !referenceIds.has(id)) ||
      decision.requirement_ids.some((id) => !requirementIds.has(id))
    )
      throw new Error("Specification design decision has dangling links");
    if (
      decision.decision_status === "caller_selected" &&
      !decision.source_item_ids.some((id) =>
        expectedSources.some(
          (source) =>
            source.source_item_id === id && ["prior_decision", "in_scope"].includes(source.kind)
        )
      )
    )
      throw new Error("caller_selected requires an exact selecting request source");
    if (
      decision.evidence_status === "source_reported" &&
      !decision.reference_ids.some((id) =>
        (specification.references ?? []).some(
          (ref) =>
            ref.item_id === id &&
            ref.source_item_ids.some((sourceId) =>
              expectedSources.some(
                (source) => source.source_item_id === sourceId && source.kind !== "run_constraint"
              )
            )
        )
      )
    )
      throw new Error("source_reported requires an attributed reference");
    const {
      item_id,
      source_item_ids: _sources,
      primary_requirement_id: _primary,
      ...seed
    } = decision;
    if (item_id !== itemId("design-decision", seed))
      throw new Error("Specification design decision stable ID drifted");
  }
  assertSorted(
    specification.source_coverage.map((entry) => entry.source_item_id),
    "Specification source coverage"
  );
  if (
    canonicalJson(specification.source_coverage.map((entry) => entry.source_item_id)) !==
    canonicalJson(sortedStrings([...sourceIds]))
  )
    throw new Error("Specification source coverage is not exact");
  const derivedProductIdsBySource = new Map<string, string[]>();
  for (const item of allItems) {
    for (const sourceId of item.source_item_ids) {
      const productIds = derivedProductIdsBySource.get(sourceId) ?? [];
      productIds.push(item.item_id);
      derivedProductIdsBySource.set(sourceId, productIds);
    }
  }
  for (const coverage of specification.source_coverage) {
    const source = expectedSources.find(
      (entry) => entry.source_item_id === coverage.source_item_id
    );
    if ((source?.kind === "run_constraint") !== (coverage.disposition === "conduct_only")) {
      throw new SkillSchemaValidationError("Specification", [
        "only run constraints require conduct_only coverage",
      ]);
    }
    assertSorted(coverage.product_item_ids, "Specification source product IDs");
    if (coverage.product_item_ids.some((id) => !itemIds.has(id))) {
      throw new Error("Specification source coverage references an unknown item");
    }
    const derivedProductIds = sortedStrings(
      derivedProductIdsBySource.get(coverage.source_item_id) ?? []
    );
    if (canonicalJson(coverage.product_item_ids) !== canonicalJson(derivedProductIds)) {
      throw new Error(
        `Specification source coverage for '${coverage.source_item_id}' is not reciprocal with semantic item source IDs`
      );
    }
    if (coverage.disposition === "incorporated" && coverage.product_item_ids.length === 0) {
      throw new Error("incorporated source coverage requires product items");
    }
    if (coverage.disposition !== "incorporated" && coverage.product_item_ids.length > 0) {
      throw new Error("excluded or unresolved source coverage cannot reference product items");
    }
  }
  const blockingIds = sortedStrings(
    specification.open_questions.filter((entry) => entry.blocking).map((entry) => entry.item_id)
  );
  const handoff = specification.planning_handoff;
  if (
    handoff.planning_ready !== (specification.disposition === "ready") ||
    canonicalJson(handoff.objective_ids) !==
      canonicalJson(specification.objectives.map((entry) => entry.item_id)) ||
    canonicalJson(handoff.requirement_ids) !==
      canonicalJson(specification.requirements.map((entry) => entry.item_id)) ||
    canonicalJson(handoff.acceptance_criterion_ids) !==
      canonicalJson(specification.acceptance_criteria.map((entry) => entry.item_id)) ||
    canonicalJson(handoff.constraint_ids) !==
      canonicalJson(specification.constraints.map((entry) => entry.item_id)) ||
    canonicalJson(handoff.non_goal_ids) !==
      canonicalJson(specification.non_goals.map((entry) => entry.item_id)) ||
    canonicalJson(handoff.assumption_ids) !==
      canonicalJson(specification.assumptions.map((entry) => entry.item_id)) ||
    canonicalJson(handoff.risk_ids) !==
      canonicalJson(specification.risks.map((entry) => entry.item_id)) ||
    canonicalJson(handoff.blocking_question_ids) !== canonicalJson(blockingIds) ||
    canonicalJson(handoff.standard_ids) !==
      canonicalJson(specification.standards_status.map((entry) => entry.item_id))
  )
    throw new Error("Specification planning handoff drifted from the semantic product");
  if (specification.disposition === "ready" && blockingIds.length > 0) {
    throw new Error("ready Specification cannot contain blocking questions");
  }
  if (
    specification.disposition === "ready" &&
    specification.source_coverage.some((entry) => entry.disposition === "unresolved")
  )
    throw new Error("ready Specification cannot contain unresolved source coverage");

  const lineagePreimage = {
    request_artifact_id: specification.source_lineage.request_artifact_id,
    draft_artifact_id: specification.source_lineage.draft_artifact_id,
    draft_sha256: specification.source_lineage.draft_sha256,
    input_artifact_ids: specification.source_lineage.input_artifact_ids,
    prior_specification_artifact_id: specification.source_lineage.prior_specification_artifact_id,
    prior_specification_id: specification.source_lineage.prior_specification_id,
  };
  assertSorted(lineagePreimage.input_artifact_ids, "Specification lineage input IDs");
  if (
    canonicalJson(lineagePreimage.input_artifact_ids) !==
    canonicalJson(specification.request.input_artifact_ids)
  ) {
    throw new Error("Specification lineage inputs drifted from request");
  }
  if (specification.source_lineage.lineage_sha256 !== specificationLineageSha256(lineagePreimage)) {
    throw new Error("Specification lineage digest drifted");
  }
  if (specification.request.mode === "create") {
    if (
      specification.supersession.length > 0 ||
      specification.supersedes_specification_ids.length > 0 ||
      lineagePreimage.prior_specification_artifact_id !== null ||
      lineagePreimage.prior_specification_id !== null
    )
      throw new Error("create Specification cannot contain prior lineage or supersession");
  } else {
    if (
      specification.supersedes_specification_ids.length !== 1 ||
      lineagePreimage.prior_specification_artifact_id === null ||
      lineagePreimage.prior_specification_id === null ||
      specification.supersedes_specification_ids[0] !== lineagePreimage.prior_specification_id
    )
      throw new Error("revise Specification requires one exact prior lineage binding");
    if (!options.skipRevisionClosure) {
      const prior = options.priorSpecification;
      if (
        prior === undefined ||
        prior.specification_id !== lineagePreimage.prior_specification_id
      ) {
        throw new Error(
          "revise Specification requires its exact prior Specification for validation"
        );
      }
      const priorIds = priorSpecificationItemIds(prior);
      const currentIds = new Set(allItems.map((entry) => entry.item_id));
      const supersededIds = new Set(specification.supersession.map((entry) => entry.prior_item_id));
      assertUnique(
        specification.supersession.map((entry) => entry.prior_item_id),
        "Specification supersession prior IDs"
      );
      for (const priorId of priorIds) {
        if (!currentIds.has(priorId) && !supersededIds.has(priorId)) {
          throw new Error(`revision silently drops prior item '${priorId}'`);
        }
      }
      for (const entry of specification.supersession) {
        if (!priorIds.includes(entry.prior_item_id) || currentIds.has(entry.prior_item_id)) {
          throw new Error("Specification supersession does not identify a replaced prior item");
        }
        if (entry.replacement_item_id !== null && !currentIds.has(entry.replacement_item_id)) {
          throw new Error("Specification supersession replacement is unknown");
        }
      }
    }
  }
  const {
    specification_id: ignoredId,
    source_lineage: ignoredLineage,
    ...withoutIdAndLineage
  } = specification;
  void ignoredId;
  void ignoredLineage;
  const expectedId = stableDefinitionId("specification", {
    product: withoutIdAndLineage,
    lineage_sha256: specification.source_lineage.lineage_sha256,
  });
  if (specification.specification_id !== expectedId) {
    throw new Error("Specification specification_id is invalid");
  }
}

export function validateSpecification(
  value: unknown,
  options: { readonly priorSpecification?: unknown; readonly skipRevisionClosure?: boolean } = {}
): Specification {
  const specification = validateSkillSchema(SpecificationSchema, value, "Specification");
  const priorSpecification =
    options.priorSpecification === undefined
      ? undefined
      : validateSpecification(options.priorSpecification, { skipRevisionClosure: true });
  validateSpecificationSemantics(specification, {
    ...(priorSpecification === undefined ? {} : { priorSpecification }),
    ...(options.skipRevisionClosure === true ? { skipRevisionClosure: true } : {}),
  });
  return specification;
}

type SealSpecificationInput = SpecificationDraftContext & {
  readonly draft: SpecificationDraft;
  readonly draftBytes: Uint8Array;
  readonly requestSha256: string;
  readonly sourceRequestArtifactId: string;
  readonly sourceDraftArtifactId: string;
  readonly exactInputArtifactIds: readonly string[];
  readonly priorSpecificationArtifactId?: string;
};

export function sealSpecification(input: SealSpecificationInput): Specification {
  return projectSealedSpecification(input, "authoring");
}

function projectSealedSpecification(
  input: SealSpecificationInput,
  mode: SpecificationDraftReadMode
): Specification {
  const request = validateDefinitionRequest(input.request);
  const requestSha = definitionRequestSha256(request);
  if (input.requestSha256 !== requestSha) throw new Error("Specification request binding is stale");
  const exactInputArtifactIds = sortedStrings(input.exactInputArtifactIds);
  if (canonicalJson(exactInputArtifactIds) !== canonicalJson(request.input_artifact_ids)) {
    throw new Error("Specification exact inputs drifted from request");
  }
  const prior =
    input.priorSpecification === undefined
      ? undefined
      : validateSpecification(input.priorSpecification, { skipRevisionClosure: true });
  if (
    (request.mode === "revise") !==
    (prior !== undefined && input.priorSpecificationArtifactId !== undefined)
  )
    throw new Error("Specification create/revise prior binding is invalid");
  const { draft } = parseKeyedCandidateFraming(input.draftBytes, mode);
  if (canonicalJson(draft) !== canonicalJson(input.draft)) {
    throw new Error("Specification source draft bytes and parsed draft disagree");
  }
  const semantic = validateAndProjectDraft(draft, { ...input, request, priorSpecification: prior });
  const lineagePreimage = validateSkillSchema(
    SpecificationLineagePreimageSchema,
    {
      request_artifact_id: input.sourceRequestArtifactId,
      draft_artifact_id: input.sourceDraftArtifactId,
      draft_sha256: sha256(Buffer.from(input.draftBytes)),
      input_artifact_ids: exactInputArtifactIds,
      prior_specification_artifact_id: input.priorSpecificationArtifactId ?? null,
      prior_specification_id: prior?.specification_id ?? null,
    },
    "Specification lineage"
  );
  const withoutId = {
    schema_version: 1 as const,
    specification_report: draft.specification_report,
    ...semantic,
    request,
    request_sha256: requestSha,
    source_lineage: {
      ...lineagePreimage,
      lineage_sha256: specificationLineageSha256(lineagePreimage),
    },
  };
  const specification = {
    ...withoutId,
    specification_id: stableDefinitionId("specification", {
      product: (() => {
        const { source_lineage: ignoredLineage, ...product } = withoutId;
        void ignoredLineage;
        return product;
      })(),
      lineage_sha256: withoutId.source_lineage.lineage_sha256,
    }),
  };
  return validateSpecification(specification, {
    ...(prior === undefined ? {} : { priorSpecification: prior }),
  });
}

export function assertSpecificationLineage(
  input: SpecificationDraftContext & {
    readonly specification: unknown;
    readonly draft: SpecificationDraft;
    readonly draftBytes: Uint8Array;
    readonly requestArtifactId: string;
    readonly draftArtifactId: string;
    readonly exactInputArtifactIds: readonly string[];
    readonly priorSpecificationArtifactId?: string;
  }
): Specification {
  const request = validateDefinitionRequest(input.request);
  const expected = projectSealedSpecification(
    {
      ...input,
      request,
      requestSha256: definitionRequestSha256(request),
      sourceRequestArtifactId: input.requestArtifactId,
      sourceDraftArtifactId: input.draftArtifactId,
    },
    "replay"
  );
  const specification = validateSpecification(input.specification, {
    ...(input.priorSpecification === undefined
      ? { skipRevisionClosure: true as const }
      : { priorSpecification: input.priorSpecification }),
  });
  if (canonicalJson(specification) !== canonicalJson(expected)) {
    throw new Error("Specification request, frame, draft, or host-sealed lineage diverged");
  }
  return specification;
}

export function validateCanonicalSpecificationBytes(
  bytes: Uint8Array,
  ref?: ArtifactRef,
  options: { readonly priorSpecification?: unknown } = {}
): Specification {
  const body = Buffer.from(bytes);
  if (
    ref !== undefined &&
    (ref.kind !== "specification" ||
      ref.content_schema?.schema_id !== PRODUCT_IDENTITY.specification.schema_id ||
      ref.content_schema.schema_version !== PRODUCT_IDENTITY.specification.schema_version ||
      ref.byte_length !== body.byteLength ||
      ref.content_digest !== sha256(body) ||
      ref.store_ref !== `artifact://sha256/${ref.content_digest}`)
  )
    throw new Error("Specification artifact ref is stale or has the wrong semantic identity");
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    throw new Error("Specification artifact is not JSON");
  }
  const specification = validateSpecification(parsed, {
    ...(options.priorSpecification === undefined
      ? { skipRevisionClosure: true }
      : { priorSpecification: options.priorSpecification }),
  });
  if (!body.equals(Buffer.from(canonicalJson(specification), "utf8"))) {
    throw new Error("Specification artifact bytes are not canonical JSON");
  }
  return specification;
}

/** Project the actual product lineage schema and its separate host-owned frame carrier. */
export function specificationLineagePromptContract(): string {
  return canonicalJson({
    source_lineage_schema: SpecificationLineageSchema,
    ownership: {
      draft:
        "Rhea authors semantic content only; sealing assigns source_lineage and all new IDs and digests.",
      frame_before_review:
        "The exact definition-frame input is recorded in the sealed specification artifact metadata upstream_refs, not in Specification.source_lineage. Artifact-read content does not expose that host metadata.",
      frame_after_review:
        "The host product-integrity and product-envelope artifacts retain frame_ref after both reviews. They do not exist yet during Vera verification and are not preconditions for a review verdict.",
      completion:
        "The host checks exact stored refs, replays sealing against the request, frame and draft, and validates the reviewed product graph before positive completion. A model verdict cannot replace these checks.",
    },
    review_checks: [
      "Check source_lineage against the supplied schema and exact request, draft and imported inputs; compare the supplied frame request_id and profile with the request and specification.",
      "Do not require a frame artifact ID, frame_id or frame digest inside source_lineage; those fields are outside its closed schema. Their absence there is not a product gap.",
      "A missing exact frame input or an actual request/profile/content mismatch remains a failure; the carrier distinction does not waive lineage or semantic verification.",
      "Do not route a request to add host-only lineage fields to Rhea or promise such fields in specification prose. Report the concrete missing or inconsistent supported evidence instead.",
    ],
  });
}

export function specificationDraftPromptContract(): string {
  return canonicalJson({
    schema: SpecificationDraftFooterSchema,
    profiles: specificationProfiles(),
    transport: {
      encoding: "strict UTF-8, LF line endings",
      report: {
        schema: SpecificationReportSchema,
        placement:
          "Nonblank NFC specification prose before the core line; control-free except LF. Never put specification_report in the footer JSON.",
      },
      core_line_prefix: SPECIFICATION_CORE_PREFIX,
      summary_line_prefix: SPECIFICATION_SUMMARY_PREFIX,
      framing:
        "Report, then one single-line JSON core, then final SUMMARY. Each marker occurs at the start of exactly one line. No trailing content except one optional LF.",
      forbidden_text: _FORBIDDEN_FRAMING_TEXT,
    },
    draft_keys:
      "Assign a stable draft_key to every semantic item. Keep each collection's keys unique and unchanged across corrections. Use objective_keys, requirement_keys, reference_keys, standard_key, and {kind,draft_key} replacement refs; never derive or renumber array indexes. Draft keys are temporary authoring identities and never claim canonical Specification item IDs.",
    source_ordinals:
      "source_item_indexes and source_coverage.source_item_index remain the exact immutable DefinitionSourceManifest ordinals. Do not author product_item_ids; the host derives them from the item-side links. Every run_constraint uses conduct_only and no product item may link to it; no other source may use conduct_only. Binding decision effects may be preserved verbatim as requirement, constraint or non_goal with their source ordinal and incorporated coverage.",
    decisions:
      "Optional design_decisions use proposed/caller_selected/open and none/source_reported. admitted_evidence is unsupported and fails with UNSUPPORTED_DECISION_EVIDENCE_STATUS before sealing. caller_selected requires an exact selecting request prior_decision or in_scope source. source_reported requires a linked attributed reference. Proposed/open decisions may omit source links; every reference requires nonempty source_item_indexes naming the request or imported input that actually reports it. Structural linkage alone does not establish semantic attribution; no dangling keys or run-constraint links. Decisions never override requirements or constraints.",
    category_applicability:
      "For every required requirement category, consider it and decide whether it applies: requirements XOR one not_applicable entry with substantive rationale. Never both or neither.",
    support:
      "Use only ordered support_slots from EvidenceAdmission. Question claims name the exact question target and carry status and rationale; standard claims target standard_key and carry neither. Every standard requires evidence_artifact_slots: []. A satisfied_with_evidence standard cites exact admitted evidence only via its target-specific support_claims[].support; other standard claims use support: []. Material unresolved questions require blocked disposition and a blocking open question.",
    revision:
      "Create emits no prior-item supersession; revise is a complete replacement using only the imported prior Specification.",
    summary: {
      schema: SpecificationRoutingSummarySchema,
      line_maximum_bytes: MAX_SPECIFICATION_SUMMARY_LINE_BYTES,
      confidence_must_equal_core: true,
    },
  });
}

export function specificationDraftRepairPromptContract(): string {
  return canonicalJson({
    schema: SpecificationDraftRepairSchema,
    transport:
      "exactly SPECIFICATION_REPAIR:<single-line JSON> then final SUMMARY; no prose or code fences",
    binding:
      "Copy base_draft_ref, base_draft_sha256, and diagnostic_ref exactly from the supplied artifacts. The host rejects stale, substituted, or mismatched operands.",
    operations:
      "Use closed acceptance-criterion add operations, or replacements that preserve the criterion and append only diagnosed uncovered requirement keys. Do not remove criteria or add unrelated requirement links on this narrow route. Fix every typed uncovered-requirement issue while preserving unrelated rows. The host applies the operations to the exact base, materializes a complete immutable V3 draft, and revalidates the whole candidate.",
    summary: {
      schema: SpecificationRoutingSummarySchema,
      line_maximum_bytes: MAX_SPECIFICATION_SUMMARY_LINE_BYTES,
    },
  });
}

/** Decode the keyed draft footer used by sealing and trace replay. */
function parseKeyedCandidateFraming(
  bytes: Uint8Array,
  mode: SpecificationDraftReadMode
): {
  readonly draft: SpecificationDraft;
  readonly summary: SpecificationRoutingSummary;
} {
  let text: string;
  try {
    // Expose an initial BOM to the framing check for new authorship. Older readers stripped it.
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: mode === "authoring" }).decode(bytes);
  } catch {
    throw draftFailure("FRAMING_INVALID", "SpecificationDraft output is not UTF-8");
  }
  if (_FORBIDDEN_FRAMING_TEXT.some((token) => text.includes(token))) {
    throw draftFailure(
      "FRAMING_INVALID",
      "SpecificationDraft output contains forbidden framing text (BOM, NUL, or CR)"
    );
  }
  const framed = text.endsWith("\n") ? text.slice(0, -1) : text;
  const lines = framed.split("\n");
  const coreIndex = lines.findIndex((line) => line.startsWith(SPECIFICATION_CORE_PREFIX));
  const summaryIndex = lines.findIndex((line) => line.startsWith(SPECIFICATION_SUMMARY_PREFIX));
  const coreLine = lines[coreIndex];
  const summaryLine = lines[summaryIndex];
  if (
    coreLine === undefined ||
    summaryLine === undefined ||
    lines.filter((line) => line.startsWith(SPECIFICATION_CORE_PREFIX)).length !== 1 ||
    lines.filter((line) => line.startsWith(SPECIFICATION_SUMMARY_PREFIX)).length !== 1 ||
    summaryIndex !== lines.length - 1 ||
    coreIndex >= summaryIndex ||
    lines.slice(coreIndex + 1, summaryIndex).some((line) => line.length > 0)
  ) {
    throw draftFailure(
      "FRAMING_INVALID",
      "SpecificationDraft requires one SPECIFICATION_CORE line and one final SUMMARY line, in that order with no trailing content"
    );
  }
  if (Buffer.byteLength(summaryLine, "utf8") > MAX_SPECIFICATION_SUMMARY_LINE_BYTES) {
    throw draftFailure(
      "FRAMING_INVALID",
      `SpecificationDraft SUMMARY line exceeds ${MAX_SPECIFICATION_SUMMARY_LINE_BYTES} UTF-8 bytes`
    );
  }
  const summary = parsePersistedSpecificationRoutingSummary(summaryLine);
  if (summary === undefined) {
    throw draftFailure("FRAMING_INVALID", "SpecificationDraft SUMMARY is invalid");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(coreLine.slice(SPECIFICATION_CORE_PREFIX.length));
  } catch {
    throw draftFailure("JSON_INVALID", "SpecificationDraft core footer is not JSON");
  }
  if (
    parsed !== null &&
    typeof parsed === "object" &&
    Object.hasOwn(parsed, "specification_report")
  ) {
    if (mode === "authoring") {
      throw draftFailure(
        "SCHEMA_INVALID",
        "/specification_report belongs in the prose before SPECIFICATION_CORE, not in the footer JSON"
      );
    }
    // Replay exact previously sealed bytes using the historical interpretation: only prose was used.
    Reflect.deleteProperty(parsed, "specification_report");
  }
  let draft: SpecificationDraft;
  try {
    const core = validateSkillSchema(
      SpecificationDraftFooterSchema,
      parsed,
      "SpecificationDraft footer"
    );
    const report = lines.slice(0, coreIndex).join("\n");
    validateSpecificationReport(report, "SpecificationDraft specification report");
    draft = { ...core, specification_report: report };
  } catch (error) {
    throw draftFailure(
      "SCHEMA_INVALID",
      error instanceof Error ? error.message : "invalid SpecificationDraft"
    );
  }
  if (draft.specification.confidence !== summary.confidence) {
    throw draftFailure("SEMANTIC_INVALID", "SpecificationDraft confidence disagrees with SUMMARY");
  }
  return { draft, summary };
}

/** Shape/framing-only read used by the exact-base repair applier. */
export function parseSpecificationDraftCandidate(
  bytes: Uint8Array,
  mode: SpecificationDraftReadMode = "authoring"
): {
  readonly draft: SpecificationDraft;
  readonly summary: SpecificationRoutingSummary;
} {
  return parseKeyedCandidateFraming(bytes, mode);
}

export function parseSpecificationDraft(
  bytes: Uint8Array,
  input: SpecificationDraftContext,
  mode: SpecificationDraftReadMode = "authoring"
): {
  readonly draft: SpecificationDraft;
  readonly summary: SpecificationRoutingSummary;
} {
  const request = validateDefinitionRequest(input.request);
  const result = parseKeyedCandidateFraming(bytes, mode);
  validateAndProjectDraft(result.draft, { ...input, request });
  return result;
}

export function persistedSpecificationDraft(draft: SpecificationDraft): Uint8Array {
  const checked = parseSpecificationDraftShape(draft);
  const { specification_report: report, ...core } = checked;
  validateSpecificationReport(report, "SpecificationDraft specification report");
  return Buffer.from(
    `${report}\n${SPECIFICATION_CORE_PREFIX}${canonicalJson(core)}\n${SPECIFICATION_SUMMARY_PREFIX}${canonicalJson({ confidence: checked.specification.confidence, complete: true })}`,
    "utf8"
  );
}

export function parseSpecificationDraftRepair(bytes: Uint8Array): {
  readonly repair: SpecificationDraftRepair;
  readonly summary: SpecificationRoutingSummary;
} {
  const body = Buffer.from(bytes);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    throw draftFailure("FRAMING_INVALID", "SpecificationDraftRepair is not UTF-8");
  }
  if (
    text.includes("\r") ||
    text.includes("\ufeff") ||
    text.includes("\0") ||
    text.includes("```")
  ) {
    throw draftFailure("FRAMING_INVALID", "SpecificationDraftRepair framing is invalid");
  }
  const framed = text.endsWith("\n") ? text.slice(0, -1) : text;
  const lines = framed.split("\n");
  if (
    lines.length !== 2 ||
    lines[0]?.startsWith("SPECIFICATION_REPAIR:") !== true ||
    lines[1]?.startsWith("SUMMARY:") !== true
  ) {
    throw draftFailure(
      "FRAMING_INVALID",
      "SpecificationDraftRepair requires one repair line and one final SUMMARY line"
    );
  }
  const summary = parsePersistedSpecificationRoutingSummary(lines[1]);
  if (summary === undefined) {
    throw draftFailure("FRAMING_INVALID", "SpecificationDraftRepair SUMMARY is invalid");
  }
  let value: unknown;
  try {
    value = JSON.parse(lines[0].slice("SPECIFICATION_REPAIR:".length));
  } catch {
    throw draftFailure("JSON_INVALID", "SpecificationDraftRepair body is not JSON");
  }
  let repair: SpecificationDraftRepair;
  try {
    repair = validateSkillSchema(SpecificationDraftRepairSchema, value, "SpecificationDraftRepair");
  } catch (error) {
    throw draftFailure(
      "SCHEMA_INVALID",
      error instanceof Error ? error.message : "invalid SpecificationDraftRepair"
    );
  }
  if (
    repair.base_draft_ref.kind !== "specification-draft" ||
    repair.base_draft_ref.content_schema?.schema_id !== "penny.specification-draft.v3" ||
    repair.base_draft_ref.content_schema.schema_version !== 3 ||
    repair.base_draft_ref.content_digest !== repair.base_draft_sha256 ||
    repair.diagnostic_ref.kind !== "seal-diagnostic" ||
    repair.diagnostic_ref.run_id !== repair.base_draft_ref.run_id
  ) {
    throw draftFailure("SEMANTIC_INVALID", "SpecificationDraftRepair operand binding is invalid");
  }
  return { repair, summary };
}

export function applySpecificationDraftRepair(input: {
  readonly base: SpecificationDraft;
  readonly repair: SpecificationDraftRepair;
}): SpecificationDraft {
  const base = parseSpecificationDraftShape(input.base);
  const repair = validateSkillSchema(
    SpecificationDraftRepairSchema,
    input.repair,
    "SpecificationDraftRepair"
  );
  let criteria = [...base.specification.acceptance_criteria];
  for (const operation of repair.operations) {
    if (operation.operation === "add_acceptance_criterion") {
      if (criteria.some((entry) => entry.draft_key === operation.criterion.draft_key)) {
        throw draftFailure(
          "SEMANTIC_INVALID",
          `repair adds duplicate acceptance criterion key '${operation.criterion.draft_key}'`
        );
      }
      criteria.push(operation.criterion);
      continue;
    }
    const index = criteria.findIndex((entry) => entry.draft_key === operation.criterion_key);
    if (index < 0) {
      throw draftFailure(
        "SEMANTIC_INVALID",
        `repair references unknown acceptance criterion key '${operation.criterion_key}'`
      );
    }
    if (operation.operation === "remove_acceptance_criterion") {
      criteria = criteria.filter((_, entryIndex) => entryIndex !== index);
      continue;
    }
    if (operation.criterion.draft_key !== operation.criterion_key) {
      throw draftFailure(
        "SEMANTIC_INVALID",
        "replacement acceptance criterion cannot rename its draft key"
      );
    }
    criteria = criteria.map((entry, entryIndex) =>
      entryIndex === index ? operation.criterion : entry
    );
  }
  return parseSpecificationDraftShape({
    ...base,
    specification: { ...base.specification, acceptance_criteria: criteria },
  });
}
