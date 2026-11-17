import { Type, type Static } from "typebox";
import { ArtifactRefSchema } from "../contracts.js";
import { OpaqueIdSchema as Id, Sha256Schema as Digest } from "../skill-contracts/common.js";
import {
  VoiceStudioJobRequestV1Schema,
  VoiceStudioProfileV1Schema,
  voiceSemantic,
} from "./voice-studio-contracts.js";
import { mediaArtifactContract } from "./media-contracts.js";

const closed = { additionalProperties: false } as const;
const count = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const positive = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const note = Type.String({ minLength: 1, maxLength: 4096 });
const text = Type.String({ maxLength: 500000 });
const nullable = <T extends import("typebox").TSchema>(s: T) => Type.Union([s, Type.Null()]);
const literals = <T extends string>(values: T[]) => Type.Enum(values);
const scalar = Type.Union([Type.Boolean(), Type.Number(), text]);
const family = literals(["qwen", "voxcpm2", "indextts25", "moss_voice_generator", "local_pcm"]);
const feature = literals([
  "identity",
  "reference",
  "delivery",
  "pronunciation",
  "sampling",
  "effect",
  "backend",
]);
const operation = literals(["design", "clone", "generate", "effect", "edit", "reference_trim"]);
const mode = literals(["description", "reference", "saved_voice", "preset", "none"]);
export const WorkbenchVersionRefSchema = Type.Object(
  {
    kind: literals(["identity", "voice", "reference", "take", "edit", "audio"]),
    id: Id,
    version: positive,
    sha256: Digest,
  },
  closed
);
export type WorkbenchVersionRef = Static<typeof WorkbenchVersionRefSchema>;
const observed = Type.Object(
  { status: Type.Literal("observed"), source: note, revision: note },
  closed
);
const revision = Type.Union([
  observed,
  Type.Object({ status: Type.Literal("unavailable"), reason: note }, closed),
]);
export const WorkbenchBackendSchema = Type.Object(
  {
    family,
    route_id: Id,
    engine: revision,
    code: revision,
    model: revision,
    auxiliaries: Type.Array(observed, { maxItems: 128 }),
  },
  closed
);
const key = { feature, name: Id };
export const WorkbenchSettingSchema = Type.Object({ ...key, value: scalar }, closed);
export const WorkbenchIdentitySchema = Type.Object(
  {
    mode,
    identity: nullable(WorkbenchVersionRefSchema),
    voice: nullable(WorkbenchVersionRefSchema),
    references: Type.Array(WorkbenchVersionRefSchema, { maxItems: 128, uniqueItems: true }),
  },
  closed
);
export const WorkbenchUnitSchema = Type.Object(
  {
    unit_id: Id,
    kind: literals(["line", "paragraph", "utterance", "dialogue_turn"]),
    speaker_id: Id,
    original_text: text,
    identity: nullable(WorkbenchIdentitySchema),
    overrides: Type.Array(WorkbenchSettingSchema, { maxItems: 128 }),
    supersedes: nullable(WorkbenchVersionRefSchema),
  },
  closed
);
const span = Type.Object(
  { source: WorkbenchVersionRefSchema, start_frame: count, end_frame_exclusive: positive },
  closed
);
export const WorkbenchProcessingSchema = Type.Union([
  Type.Object(
    {
      kind: literals(["trim", "reference_trim", "cut"]),
      source: WorkbenchVersionRefSchema,
      start_frame: count,
      end_frame_exclusive: positive,
    },
    closed
  ),
  Type.Object(
    {
      kind: Type.Literal("splice"),
      source: WorkbenchVersionRefSchema,
      at_frame: count,
      donor: span,
    },
    closed
  ),
  Type.Object(
    {
      kind: Type.Literal("replace"),
      source: WorkbenchVersionRefSchema,
      start_frame: count,
      end_frame_exclusive: positive,
      donor: span,
    },
    closed
  ),
  Type.Object(
    {
      kind: Type.Literal("pitch"),
      source: WorkbenchVersionRefSchema,
      semitones: Type.Integer({ minimum: -12, maximum: 12 }),
      bypass: Type.Boolean(),
    },
    closed
  ),
  Type.Object(
    {
      kind: Type.Literal("timbre"),
      source: WorkbenchVersionRefSchema,
      amount: Type.Number({ minimum: -1, maximum: 1 }),
      bypass: Type.Boolean(),
    },
    closed
  ),
  Type.Object(
    {
      kind: Type.Literal("robotic"),
      source: WorkbenchVersionRefSchema,
      wet: Type.Number({ minimum: 0, maximum: 1 }),
      carrier_hz: Type.Integer({ minimum: 20, maximum: 2000 }),
      bypass: Type.Boolean(),
    },
    closed
  ),
]);
export const WorkbenchRequestSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    request_id: Id,
    backend: WorkbenchBackendSchema,
    operation,
    default_identity: WorkbenchIdentitySchema,
    defaults: Type.Array(WorkbenchSettingSchema, { maxItems: 128 }),
    seed: nullable(Type.Integer()),
    units: Type.Array(WorkbenchUnitSchema, { minItems: 1, maxItems: 1000 }),
    processing: Type.Optional(WorkbenchProcessingSchema),
  },
  closed
);
export type WorkbenchRequest = Static<typeof WorkbenchRequestSchema>;
const parameter = {
  ...key,
  semantics: literals(["instruction", "mechanism"]),
  description: note,
  units: nullable(note),
  required: Type.Boolean(),
};
export const WorkbenchCapabilitySchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    backend: WorkbenchBackendSchema,
    operation,
    readiness: Type.Object(
      {
        state: literals(["ready", "unavailable"]),
        causes: Type.Array(Type.Object({ code: Id, operator_action: note }, closed), {
          maxItems: 256,
        }),
      },
      closed
    ),
    evidence: Type.Array(note, { minItems: 1, maxItems: 128 }),
    identity_modes: Type.Array(mode, { minItems: 1, maxItems: 5, uniqueItems: true }),
    parameters: Type.Array(
      Type.Union([
        Type.Object(
          {
            ...parameter,
            kind: Type.Literal("number"),
            minimum: Type.Number(),
            maximum: Type.Number(),
            default: nullable(Type.Number()),
          },
          closed
        ),
        Type.Object(
          {
            ...parameter,
            kind: Type.Literal("integer"),
            minimum: Type.Integer(),
            maximum: Type.Integer(),
            default: nullable(Type.Integer()),
          },
          closed
        ),
        Type.Object(
          {
            ...parameter,
            kind: Type.Literal("text"),
            max_characters: Type.Integer({ minimum: 1, maximum: 500000 }),
            default: nullable(text),
          },
          closed
        ),
        Type.Object(
          {
            ...parameter,
            kind: Type.Literal("choice"),
            choices: Type.Array(note, { minItems: 1, maxItems: 256, uniqueItems: true }),
            default: nullable(note),
          },
          closed
        ),
        Type.Object(
          { ...parameter, kind: Type.Literal("boolean"), default: nullable(Type.Boolean()) },
          closed
        ),
      ]),
      { maxItems: 128 }
    ),
    combinations: Type.Array(
      Type.Object(
        {
          when: Type.Array(Type.Object({ ...key, equals: nullable(scalar) }, closed), {
            minItems: 1,
            maxItems: 128,
          }),
          requires: Type.Array(Type.Object(key, closed), { maxItems: 128 }),
          forbids: Type.Array(Type.Object(key, closed), { maxItems: 128 }),
          reason: note,
        },
        closed
      ),
      { maxItems: 128 }
    ),
    seed: Type.Union([
      Type.Object(
        {
          status: Type.Literal("supported"),
          minimum: Type.Integer(),
          maximum: Type.Integer(),
          mechanism: note,
        },
        closed
      ),
      Type.Object({ status: literals(["unsupported", "unavailable"]), reason: note }, closed),
    ]),
    identity_guarantee: Type.Literal("not_guaranteed"),
    alignment: Type.Literal("unavailable"),
    bit_identical_reproduction: Type.Literal(false),
  },
  closed
);
export type WorkbenchCapability = Static<typeof WorkbenchCapabilitySchema>;
export const WorkbenchCapabilitiesSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    kind: Type.Literal("capabilities"),
    enabled: Type.Boolean(),
    execution: literals(["fixed_local", "test_fixture", "disabled"]),
    families: Type.Array(
      Type.Object(
        {
          family: literals(["qwen", "voxcpm2", "indextts25", "moss_voice_generator"]),
          readiness: WorkbenchCapabilitySchema.properties.readiness,
          operations: Type.Array(WorkbenchCapabilitySchema, { maxItems: 6 }),
        },
        closed
      ),
      { maxItems: 4 }
    ),
    processors: Type.Optional(Type.Array(WorkbenchCapabilitySchema, { maxItems: 3 })),
    temporary_disclosure: note,
    max_json_bytes: nullable(positive),
    max_upload_bytes: nullable(positive),
  },
  closed
);
const applied = Type.Object(
  {
    ...key,
    requested: nullable(scalar),
    effective: nullable(scalar),
    status: literals(["applied", "unavailable"]),
    explanation: note,
  },
  closed
);
export const WorkbenchAudioSchema = Type.Object(
  {
    sha256: Digest,
    byte_length: positive,
    media_type: literals(["audio/wav", "audio/flac", "audio/mpeg", "audio/ogg"]),
    codec: Id,
    sample_rate_hz: positive,
    channels: positive,
    frame_count: positive,
    duration_seconds: Type.Number({ exclusiveMinimum: 0 }),
    completeness: literals(["complete", "partial"]),
  },
  closed
);
const retention = Type.Union([
  Type.Object(
    { mode: Type.Literal("temporary"), policy_id: nullable(Id), disclosure: note },
    closed
  ),
  Type.Object({ mode: Type.Literal("explicit_save"), receipt_id: Id, policy_id: Id }, closed),
]);
export const WorkbenchTakeSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    request_id: Id,
    job_id: Id,
    unit_id: Id,
    speaker_id: Id,
    take: WorkbenchVersionRefSchema,
    derived_reference: Type.Optional(WorkbenchVersionRefSchema),
    supersedes: nullable(WorkbenchVersionRefSchema),
    backend: WorkbenchBackendSchema,
    identity: WorkbenchIdentitySchema,
    original_text: text,
    effective_text: nullable(text),
    text_status: literals(["observed", "unavailable"]),
    controls: Type.Array(applied, { maxItems: 128 }),
    seed: Type.Union([
      Type.Object(
        {
          status: Type.Literal("applied"),
          requested: Type.Integer(),
          effective: Type.Integer(),
          mechanism: note,
        },
        closed
      ),
      Type.Object(
        { status: Type.Literal("not_applied"), requested: nullable(Type.Integer()), reason: note },
        closed
      ),
    ]),
    clean_audio: WorkbenchAudioSchema,
    audio: WorkbenchAudioSchema,
    transforms: Type.Array(
      Type.Object(
        {
          version: WorkbenchVersionRefSchema,
          operation: literals([
            "reference_trim",
            "trim",
            "cut",
            "splice",
            "replace",
            "pitch",
            "timbre",
            "robotic",
          ]),
          implementation: revision,
          inputs: Type.Array(span, { minItems: 1, maxItems: 128 }),
          controls: Type.Array(applied, { maxItems: 128 }),
          bypassed: Type.Boolean(),
          neutral_semantics: note,
          output_sha256: Digest,
          recipe: Type.Optional(WorkbenchProcessingSchema),
        },
        closed
      ),
      { maxItems: 128 }
    ),
    dependencies: Type.Array(
      Type.Object(
        {
          asset: WorkbenchVersionRefSchema,
          state: literals(["temporary", "saved", "unavailable"]),
          required: Type.Boolean(),
        },
        closed
      ),
      { maxItems: 512 }
    ),
    retention,
    assurance: literals(["trusted_local_observation", "managed_custody"]),
    custody_evidence: Type.Array(Digest, { maxItems: 128 }),
    alignment: Type.Literal("unavailable"),
  },
  closed
);
export type WorkbenchTake = Static<typeof WorkbenchTakeSchema>;
export const WorkbenchResultSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    request_id: Id,
    job_id: Id,
    expected_unit_ids: Type.Array(Id, { minItems: 1, maxItems: 1000, uniqueItems: true }),
    takes: Type.Array(WorkbenchTakeSchema, { maxItems: 1000 }),
    chunks: Type.Array(
      Type.Object(
        {
          chunk_id: Id,
          unit_ids: Type.Array(Id, { minItems: 1, maxItems: 1000, uniqueItems: true }),
        },
        closed
      ),
      { maxItems: 1000 }
    ),
    status: literals(["complete", "partial", "failed"]),
    completion_evidence: Type.Array(Digest, { maxItems: 128 }),
  },
  closed
);
export type WorkbenchResult = Static<typeof WorkbenchResultSchema>;
export const WorkbenchJobSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    kind: Type.Literal("job"),
    job_id: Id,
    request_id: Id,
    backend: WorkbenchBackendSchema,
    operation,
    state: literals([
      "queued",
      "loading",
      "running",
      "unknown",
      "cancellation_requested",
      "partial",
      "completed",
      "failed",
      "cancelled",
    ]),
    drain: literals(["pending", "drained"]),
    cancellation_requested: Type.Boolean(),
    progress_completed: nullable(count),
    progress_total: nullable(positive),
    issue: nullable(note),
    result: nullable(WorkbenchResultSchema),
  },
  closed
);
export type WorkbenchJob = Static<typeof WorkbenchJobSchema>;
export const WorkbenchLookupSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    kind: Type.Literal("job_lookup"),
    job: nullable(WorkbenchJobSchema),
  },
  closed
);
export const WorkbenchAssetSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    kind: Type.Literal("asset"),
    version: WorkbenchVersionRefSchema,
    state: literals(["temporary", "saved", "deleted", "expired", "unavailable"]),
    retention,
    audio: WorkbenchAudioSchema,
    recipe: nullable(
      Type.Object(
        {
          schema_version: Type.Literal(1),
          kind: literals(["upload", "selected"]),
          transcript: nullable(text),
          result: nullable(WorkbenchResultSchema),
          caller: nullable(WorkbenchUnitSchema),
          source: nullable(WorkbenchVersionRefSchema),
        },
        closed
      )
    ),
    saved_take: nullable(WorkbenchTakeSchema),
    audition_url: Type.String({ maxLength: 2048 }),
    export_url: nullable(Type.String({ maxLength: 2048 })),
  },
  closed
);
export type WorkbenchAsset = Static<typeof WorkbenchAssetSchema>;
/** Deliberately no save_recoverable/recover_saved: bearer proofs must never enter ordinary results. */
export const WorkbenchCommandSchema = Type.Union([
  Type.Object(
    {
      schema_version: Type.Literal(1),
      kind: Type.Literal("capabilities"),
      processing_version: Type.Optional(Type.Literal(1)),
    },
    closed
  ),
  Type.Object(
    {
      schema_version: Type.Literal(1),
      kind: Type.Literal("submit"),
      request: WorkbenchRequestSchema,
    },
    closed
  ),
  Type.Object(
    { schema_version: Type.Literal(1), kind: literals(["job", "cancel_job"]), job_id: Id },
    closed
  ),
  Type.Object(
    { schema_version: Type.Literal(1), kind: Type.Literal("reconcile_job"), request_id: Id },
    closed
  ),
  Type.Object(
    {
      schema_version: Type.Literal(1),
      kind: literals(["asset", "audio"]),
      asset_id: Id,
      version: positive,
      purpose: literals(["audition", "export"]),
    },
    closed
  ),
]);
export type WorkbenchCommand = Static<typeof WorkbenchCommandSchema>;
export const WorkbenchErrorSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    kind: Type.Literal("error"),
    error: Type.Object(
      {
        code: literals([
          "invalid_request",
          "unavailable",
          "denied",
          "resource_limit",
          "invalid_media",
          "worker_failed",
        ]),
        correlation_id: Id,
      },
      closed
    ),
  },
  closed
);
export const WorkbenchReplySchema = Type.Union([
  WorkbenchCapabilitiesSchema,
  WorkbenchJobSchema,
  WorkbenchLookupSchema,
  WorkbenchAssetSchema,
  Type.Object(
    {
      schema_version: Type.Literal(1),
      kind: Type.Literal("audio"),
      asset: WorkbenchAssetSchema,
      wav_base64: Type.String({ maxLength: 22369624 }),
    },
    closed
  ),
  WorkbenchErrorSchema,
]);
export const WorkbenchPlanSchema = Type.Object(
  {
    ...voiceSemantic("voice-workbench-plan"),
    script_ref: ArtifactRefSchema,
    request: WorkbenchRequestSchema,
    narration_speaker_id: Id,
    delivery_parameter: Type.Object(key, closed),
    selected_takes: Type.Array(
      Type.Object({ unit_id: Id, take: WorkbenchVersionRefSchema }, closed),
      { maxItems: 1000 }
    ),
  },
  closed
);
export type WorkbenchPlan = Static<typeof WorkbenchPlanSchema>;
export const WorkbenchProfileSchema = Type.Object(
  {
    ...Type.Omit(VoiceStudioProfileV1Schema, [
      "schema_id",
      "model_sha256",
      "voice_id",
      "voice_sha256",
      "sample_sha256",
      "engine",
    ]).properties,
    schema_id: Type.Literal("penny.videogen-voice-workbench-profile.v1"),
    assurance: literals(["trusted_local_api", "managed_custody"]),
    capability: WorkbenchCapabilitySchema,
    pins: Type.Array(WorkbenchAssetSchema, { maxItems: 128 }),
  },
  closed
);
export type WorkbenchProfile = Static<typeof WorkbenchProfileSchema>;
export const WorkbenchJobRequestSchema = Type.Object(
  {
    ...Type.Omit(VoiceStudioJobRequestV1Schema, ["schema_id", "voice_id", "expected_chunk_ids"])
      .properties,
    schema_id: Type.Literal("penny.videogen-voice-workbench-job-request.v1"),
    unit_placements: Type.Array(
      Type.Object(
        { unit_id: Id, placement: VoiceStudioJobRequestV1Schema.properties.placement },
        closed
      ),
      { minItems: 1, maxItems: 1000 }
    ),
  },
  closed
);
export type WorkbenchJobRequest = Static<typeof WorkbenchJobRequestSchema>;
export const WorkbenchRawSchema = Type.Object(
  {
    ...voiceSemantic("voice-workbench-raw-result"),
    operation_id: Id,
    request_sha256: Digest,
    request_id: Id,
    assurance: literals(["trusted_local_api", "managed_custody"]),
    job: WorkbenchJobSchema,
    captures: Type.Array(WorkbenchTakeSchema, { minItems: 1, maxItems: 1000 }),
    selected_unit_ids: Type.Array(Id, { minItems: 1, maxItems: 1000, uniqueItems: true }),
    alignment: Type.Literal("unavailable"),
    external_work_exclusion: literals(["unknown", "managed_lease"]),
    acoustic_identity: Type.Literal("unassessed"),
  },
  closed
);
export type WorkbenchRaw = Static<typeof WorkbenchRawSchema>;
export const WORKBENCH_ADAPTER_ID = "videogen.voice-workbench.v1";
export const WORKBENCH_REQUEST = mediaArtifactContract(
  "voice_request",
  "voice-workbench-job-request"
);
export const WORKBENCH_RESULT = mediaArtifactContract("voice_result", "voice-workbench-raw-result");
