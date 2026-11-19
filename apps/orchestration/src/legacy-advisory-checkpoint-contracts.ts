/**
 * Historical advisory checkpoint wire schemas. Keep their bytes/validation compatible with
 * existing SQLite rows. This module has no request/tool registration or private-store I/O.
 */
import { createHash } from "node:crypto";

import { IsSchema, Type, type Static, type TString, type TSchema } from "typebox";

import { Value } from "typebox/value";

// ── Shared scalars ──────────────────────────────────────────────────────────

/** Exactly 64 lowercase hexadecimal characters. */
export const Sha256HexSchema = Type.String({
  pattern: /^[0-9a-f]{64}$/.source,
  minLength: 64,
  maxLength: 64,
});

export type Sha256Hex = Static<typeof Sha256HexSchema>;

/** 1–128 ASCII/UTF-8 bytes, path-free and with no traversal token. */
export const OpaqueIdSchema = Type.String({
  pattern: /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.source,
  minLength: 1,
  maxLength: 128,
});

/** Record keys additionally exclude JavaScript prototype-pollution names. */
export const SafeRecordKeySchema = Type.String({
  pattern: /^(?!(?:__proto__|prototype|constructor)$)(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
    .source,
  minLength: 1,
  maxLength: 128,
});

export interface HumanTextOptions {
  readonly minUtf8Bytes?: number;
  readonly maxUtf8Bytes?: number;
  /** Multiline text permits LF; CR, TAB, NUL, DEL, and other controls remain forbidden. */
  readonly multiline?: boolean;
}

/**
 * Human-readable text is NFC and bounded by UTF-8 bytes, not JavaScript code
 * units. JSON Schema's character bounds remain as an early conservative gate;
 * `validateKbContract` enforces the byte/NFC/control contract exactly.
 */
export function humanTextSchema(options: HumanTextOptions = {}): TString {
  const minUtf8Bytes = options.minUtf8Bytes ?? 0;
  const maxUtf8Bytes = options.maxUtf8Bytes;
  return Type.String({
    ...(minUtf8Bytes > 0 ? { minLength: 1 } : {}),
    ...(maxUtf8Bytes === undefined ? {} : { maxLength: maxUtf8Bytes }),
    pattern: options.multiline
      ? // eslint-disable-next-line no-control-regex
        /^[^\u0000-\u0009\u000b-\u001f\u007f]*$/.source
      : // eslint-disable-next-line no-control-regex
        /^[^\u0000-\u001f\u007f]*$/.source,
    "x-kb-human-text": true,
    "x-kb-min-utf8-bytes": minUtf8Bytes,
    ...(maxUtf8Bytes === undefined ? {} : { "x-kb-max-utf8-bytes": maxUtf8Bytes }),
    "x-kb-multiline": options.multiline === true,
  } as Parameters<typeof Type.String>[0]);
}

/** RFC 3339 UTC with `Z` (fractional seconds ≤ 9 digits), with real calendar validation. */
export const Rfc3339UtcSchema = Type.String({
  pattern: /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?Z$/.source,
  minLength: 20,
  maxLength: 30,
  "x-kb-rfc3339-z": true,
} as Parameters<typeof Type.String>[0]);

export const ArtifactKindSchema = Type.Union([
  Type.Literal("claims"),
  Type.Literal("page_draft"),
  Type.Literal("query_answer"),
  Type.Literal("lint_report"),
  Type.Literal("verification_report"),
  Type.Literal("promotion_plan"),
  Type.Literal("promotion_patch"),
]);

export type ArtifactKind = Static<typeof ArtifactKindSchema>;

export const ArtifactMediaTypeSchema = Type.Literal("application/json");

export type ArtifactMediaType = Static<typeof ArtifactMediaTypeSchema>;

export const PublicationFileRoleSchema = Type.Union([
  Type.Literal("manifest"),
  Type.Literal("policy"),
  Type.Literal("source_object"),
  Type.Literal("source_record"),
  Type.Literal("page_markdown"),
  Type.Literal("claims"),
  Type.Literal("conflict"),
  Type.Literal("catalog"),
  Type.Literal("index"),
  Type.Literal("selector"),
]);

export const PublicationFileRecordSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    publication_file_id: OpaqueIdSchema,
    transaction_id: OpaqueIdSchema,
    role: PublicationFileRoleSchema,
    staging_key: Type.String({ minLength: 1, maxLength: 1_024 }),
    final_key: Type.String({ minLength: 1, maxLength: 1_024 }),
    sha256: Type.Optional(Sha256HexSchema),
    byte_length: Type.Optional(Type.Integer({ minimum: 0 })),
    state: Type.Union([Type.Literal("planned"), Type.Literal("staged"), Type.Literal("published")]),
  },
  { additionalProperties: false }
);

export const PublicationLifecycleSchema = Type.Union([
  Type.Literal("planned"),
  Type.Literal("staged"),
  Type.Literal("immutables_published"),
  Type.Literal("generation_published"),
  Type.Literal("selector_committed"),
  Type.Literal("finalizing"),
  Type.Literal("complete"),
  Type.Literal("discarding"),
  Type.Literal("discarded"),
]);

export const KbPublicationTransactionSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    run_id: OpaqueIdSchema,
    transaction_id: OpaqueIdSchema,
    kb_profile_id: OpaqueIdSchema,
    kb_id: OpaqueIdSchema,
    action: Type.Union([Type.Literal("init"), Type.Literal("ingest"), Type.Literal("save")]),
    base_generation_id: Type.Union([OpaqueIdSchema, Type.Null()]),
    base_selector_sha256: Type.Union([Sha256HexSchema, Type.Null()]),
    candidate_generation_id: OpaqueIdSchema,
    staging_root: Type.String({ minLength: 1, maxLength: 1_024 }),
    generation_staging_key: Type.String({ minLength: 1, maxLength: 1_024 }),
    generation_final_key: Type.String({ minLength: 1, maxLength: 1_024 }),
    selector_jcs: Type.Optional(Type.String({ minLength: 2 })),
    selector_sha256: Type.Optional(Sha256HexSchema),
    lifecycle: PublicationLifecycleSchema,
    created_at: Rfc3339UtcSchema,
    updated_at: Rfc3339UtcSchema,
    files: Type.Array(PublicationFileRecordSchema, { minItems: 3, uniqueItems: true }),
  },
  { additionalProperties: false }
);

export type KbPublicationTransaction = Static<typeof KbPublicationTransactionSchema>;

// ── §5.6 Request/result (action types) ──────────────────────────────────────

export const KbActionSchema = Type.Union([
  Type.Literal("init"),
  Type.Literal("ingest"),
  Type.Literal("query"),
  Type.Literal("save"),
  Type.Literal("lint"),
  Type.Literal("promote"),
  Type.Literal("status"),
  Type.Literal("resume"),
]);

export const RunStatusSchema = Type.Union([
  Type.Literal("running"),
  Type.Literal("awaiting_user"),
  Type.Literal("complete"),
  Type.Literal("refused"),
  Type.Literal("error"),
  Type.Literal("exhausted"),
  Type.Literal("cancelled"),
]);

// ── Validation helper ───────────────────────────────────────────────────────

export class KbContractError extends Error {
  constructor(
    message: string,
    public readonly issues: string[]
  ) {
    super(message);
    this.name = "KbContractError";
  }
}

const UNSAFE_RECORD_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Real RFC 3339-Z calendar/time validation; the schema separately closes syntax. */
export function isRfc3339Utc(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?Z$/.exec(value);
  if (match === null) return false;
  const [, yearRaw, monthRaw, dayRaw, hourRaw, minuteRaw, secondRaw] = match;
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  const second = Number(secondRaw);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 60) return false;
  if (second === 60 && (hour !== 23 || minute !== 59)) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const daysInMonth = days[month - 1];
  return daysInMonth !== undefined && day >= 1 && day <= daysInMonth;
}

function pointer(path: string, key: string | number): string {
  const escaped = String(key).replaceAll("~", "~0").replaceAll("/", "~1");
  return path === "/" ? `/${escaped}` : `${path}/${escaped}`;
}

function scalarIssues(schema: TSchema, value: unknown, path = "/"): string[] {
  if (!isUnknownRecord(schema)) return [];
  const issues: string[] = [];
  if (schema["x-kb-human-text"] === true && typeof value === "string") {
    const bytes = Buffer.byteLength(value, "utf8");
    const min = Number(schema["x-kb-min-utf8-bytes"] ?? 0);
    const max = schema["x-kb-max-utf8-bytes"];
    if (value !== value.normalize("NFC")) issues.push(`${path}: must be NFC-normalized UTF-8`);
    if (bytes < min) issues.push(`${path}: must contain at least ${min} UTF-8 byte(s)`);
    if (typeof max === "number" && bytes > max) {
      issues.push(`${path}: must contain at most ${max} UTF-8 byte(s)`);
    }
  }
  if (schema["x-kb-rfc3339-z"] === true && typeof value === "string" && !isRfc3339Utc(value)) {
    issues.push(`${path}: must be a real RFC 3339 UTC timestamp ending in Z`);
  }

  const anyOf = schema["anyOf"];
  if (Array.isArray(anyOf)) {
    const candidates: unknown[] = anyOf;
    const branch = candidates.find(
      (candidate): candidate is TSchema => IsSchema(candidate) && Value.Check(candidate, value)
    );
    if (branch !== undefined) issues.push(...scalarIssues(branch, value, path));
    return issues;
  }
  const allOf = schema["allOf"];
  if (Array.isArray(allOf)) {
    const candidates: unknown[] = allOf;
    for (const branch of candidates) {
      if (IsSchema(branch)) issues.push(...scalarIssues(branch, value, path));
    }
  }
  const items = schema["items"];
  if (Array.isArray(value) && IsSchema(items)) {
    for (let index = 0; index < value.length; index++) {
      issues.push(...scalarIssues(items, value[index], pointer(path, index)));
    }
    return issues;
  }
  if (isUnknownRecord(value)) {
    const propertiesValue = schema["properties"];
    const properties = isUnknownRecord(propertiesValue) ? propertiesValue : {};
    for (const [key, child] of Object.entries(properties)) {
      if (Object.hasOwn(value, key) && IsSchema(child)) {
        issues.push(...scalarIssues(child, value[key], pointer(path, key)));
      }
    }
    const patternsValue = schema["patternProperties"];
    const patterns = isUnknownRecord(patternsValue) ? patternsValue : {};
    for (const [key, childValue] of Object.entries(value)) {
      if (Object.hasOwn(properties, key)) continue;
      for (const [pattern, child] of Object.entries(patterns)) {
        if (IsSchema(child) && new RegExp(pattern).test(key)) {
          issues.push(...scalarIssues(child, childValue, pointer(path, key)));
          break;
        }
      }
    }
  }
  return issues;
}

function unsafeRecordKeyIssues(value: unknown, path = "/"): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => unsafeRecordKeyIssues(item, pointer(path, index)));
  }
  if (!isUnknownRecord(value)) return [];
  const issues: string[] = [];
  for (const key of Object.keys(value)) {
    if (UNSAFE_RECORD_KEYS.has(key) || !/^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(key)) {
      issues.push(`${pointer(path, key)}: unsafe record key`);
    }
    issues.push(...unsafeRecordKeyIssues(value[key], pointer(path, key)));
  }
  return issues;
}

function duplicateIdentityIssues<T>(
  values: readonly T[],
  identity: (value: T) => string,
  path: string
): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    const key = identity(value);
    if (seen.has(key)) return [`${path}: duplicate identity '${key}'`];
    seen.add(key);
  }
  return [];
}

function resultIssues(result: KnowledgeBaseResult | ReplayableKnowledgeBaseResult): string[] {
  const issues: string[] = [];
  if (result.status === "running" && (result.met || result.next !== "resume")) {
    issues.push("/: running requires met=false,next=resume");
  } else if (result.status === "awaiting_user" && (result.met || result.next !== "review")) {
    issues.push("/: awaiting_user requires met=false,next=review");
  } else if (
    (result.status === "refused" ||
      result.status === "error" ||
      result.status === "exhausted" ||
      result.status === "cancelled") &&
    (result.met || result.next !== "none")
  ) {
    issues.push("/: refused/error/exhausted/cancelled require met=false,next=none");
  } else if (result.status === "complete" && result.next !== "none") {
    issues.push("/: complete requires next=none");
  }

  issues.push(
    ...duplicateIdentityIssues(result.artifacts, (item) => item.artifact_id, "/artifacts"),
    ...duplicateIdentityIssues(result.evidence, (item) => item.evidence_id, "/evidence")
  );
  for (const [key, count] of Object.entries(result.counts)) {
    if (!/^(?!(?:__proto__|prototype|constructor)$)[a-z][a-z0-9_]{0,63}$/.test(key)) {
      issues.push(`/counts/${key}: unsafe metric key`);
    }
    if (!Number.isSafeInteger(count) || count < 0) {
      issues.push(`/counts/${key}: metric must be a non-negative safe integer`);
    }
  }

  if ("derived_answer" in result && result.derived_answer !== undefined) {
    if (result.action !== "query" || result.status !== "complete" || !result.met) {
      issues.push("/derived_answer: allowed only on a complete met query result");
    }
    if (result.derived_answer.citations.length === 0) {
      issues.push("/derived_answer/citations: a delivered met answer requires a citation");
    }
  }

  const kinds = result.artifacts.map((artifact) => artifact.artifact_kind);
  const exactKinds = (expected: readonly ArtifactKind[]): boolean =>
    kinds.length === expected.length && kinds.every((kind, index) => kind === expected[index]);
  if (result.status === "complete" && result.action === "query" && !exactKinds(["query_answer"])) {
    issues.push("/artifacts: a complete query requires exactly one query_answer handle");
  }
  if (result.status === "complete" && result.action === "lint" && !exactKinds(["lint_report"])) {
    issues.push("/artifacts: a complete lint requires exactly one lint_report handle");
  }
  if (
    result.status === "awaiting_user" &&
    (result.action === "ingest" || result.action === "save") &&
    !exactKinds(["page_draft", "lint_report", "verification_report"])
  ) {
    issues.push("/artifacts: ingest/save review requires the exact three ordered review handles");
  }
  if (
    result.status === "awaiting_user" &&
    result.action === "promote" &&
    !exactKinds(["promotion_plan", "promotion_patch", "verification_report"])
  ) {
    issues.push("/artifacts: promotion review requires exact plan/patch/verification handles");
  }
  return issues;
}

function crossFieldIssues(schema: TSchema, value: unknown): string[] {
  if (schema === KnowledgeBaseResultSchema || schema === ReplayableKnowledgeBaseResultSchema) {
    if (Value.Check(KnowledgeBaseResultSchema, value)) return resultIssues(value);
    return Value.Check(ReplayableKnowledgeBaseResultSchema, value) ? resultIssues(value) : [];
  }
  if (
    schema === KbPublicationTransactionSchema &&
    Value.Check(KbPublicationTransactionSchema, value)
  ) {
    const publication = value;
    const issues = [
      ...duplicateIdentityIssues(publication.files, (item) => item.publication_file_id, "/files"),
      ...duplicateIdentityIssues(publication.files, (item) => item.staging_key, "/files"),
      ...duplicateIdentityIssues(publication.files, (item) => item.final_key, "/files"),
    ];
    if (publication.files.some((item) => item.transaction_id !== publication.transaction_id)) {
      issues.push("/files: every publication file must bind the parent transaction_id");
    }
    return issues;
  }
  if (
    schema === ContentReviewGatePacketSchema &&
    Value.Check(ContentReviewGatePacketSchema, value)
  ) {
    const packet = value;
    const artifactMap = packet.candidate_artifact_digests;
    const issues = duplicateIdentityIssues(
      packet.candidate_artifacts,
      (item) => item.artifact_id,
      "/candidate_artifacts"
    );
    const ids = packet.candidate_artifacts.map((item) => item.artifact_id).sort();
    const mapIds = Object.keys(artifactMap).sort();
    if (canonicalJson(ids) !== canonicalJson(mapIds)) {
      issues.push("/candidate_artifact_digests: must contain all and only candidate artifact IDs");
    } else if (
      packet.candidate_artifacts.some((item) => artifactMap[item.artifact_id] !== item.sha256)
    ) {
      issues.push("/candidate_artifact_digests: handle digests must match");
    }
    if (packet.action === "save") {
      if (
        packet.query_run_id === undefined ||
        Object.keys(packet.candidate_source_record_digests).length > 0
      ) {
        issues.push("/: save review requires query_run_id and an empty source-record map");
      }
    } else if (
      packet.query_run_id !== undefined ||
      Object.keys(packet.candidate_source_record_digests).length === 0
    ) {
      issues.push("/: ingest review forbids query_run_id and requires source-record digests");
    }
    return issues;
  }
  return [];
}

export function validateKbContract<T extends TSchema>(
  schema: T,
  value: unknown,
  label: string
): Static<T> {
  if (!Value.Check(schema, value)) {
    const structuralIssues = [...Value.Errors(schema, value)].map(
      (issue) => `${issue.instancePath || "/"}: ${issue.message}`
    );
    throw new KbContractError(`${label} failed schema validation`, structuralIssues);
  }
  const issues = [
    ...unsafeRecordKeyIssues(value),
    ...scalarIssues(schema, value),
    ...crossFieldIssues(schema, value),
  ];
  if (issues.length > 0) {
    throw new KbContractError(`${label} failed schema validation`, issues);
  }
  return value;
}

/** RFC 8785 JCS canonical JSON (sorted keys, no whitespace). */
export function canonicalJson(value: unknown): string {
  if (!isUnknownRecord(value)) {
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
    return JSON.stringify(value);
  }
  const entries = Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
  return `{${entries.join(",")}}`;
}

export function sha256Hex(value: string): Sha256Hex {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

// ── §5.1 authenticated content-review callback ─────────────────────────────

/** The exact path-free artifact handle stored in a content-review packet. */
export const KbArtifactHandleSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    artifact_id: OpaqueIdSchema,
    artifact_kind: ArtifactKindSchema,
    sha256: Sha256HexSchema,
    media_type: ArtifactMediaTypeSchema,
    byte_length: Type.Integer({ minimum: 0, maximum: 1_048_576 }),
  },
  { additionalProperties: false }
);

export type KbArtifactHandle = Static<typeof KbArtifactHandleSchema>;

export const CandidateConflictAllocationSchema = Type.Object(
  {
    candidate_conflict_id: OpaqueIdSchema,
    conflict_record_id: OpaqueIdSchema,
    conflict_record_sha256: Sha256HexSchema,
  },
  { additionalProperties: false }
);

/**
 * `ContentReviewGatePacketV1` (§5.1). It contains authority metadata and
 * path-free handles only; private artifact bodies stay in the indexed content
 * plane and are resolved again before callback acceptance and publication.
 */
export const ContentReviewGatePacketSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    run_id: OpaqueIdSchema,
    session_id: OpaqueIdSchema,
    challenge_id: OpaqueIdSchema,
    kb_profile_id: OpaqueIdSchema,
    kb_id: OpaqueIdSchema,
    action: Type.Union([Type.Literal("ingest"), Type.Literal("save")]),
    base_generation_id: OpaqueIdSchema,
    base_selector_sha256: Sha256HexSchema,
    query_run_id: Type.Optional(OpaqueIdSchema),
    candidate_artifacts: Type.Array(KbArtifactHandleSchema, {
      minItems: 3,
      maxItems: 3,
      uniqueItems: true,
    }),
    candidate_artifact_digests: Type.Record(SafeRecordKeySchema, Sha256HexSchema),
    candidate_source_record_digests: Type.Record(SafeRecordKeySchema, Sha256HexSchema),
    candidate_conflict_allocations: Type.Array(CandidateConflictAllocationSchema, {
      maxItems: 256,
      uniqueItems: true,
    }),
    policy_sha256: Sha256HexSchema,
    issued_at: Rfc3339UtcSchema,
    expires_at: Rfc3339UtcSchema,
  },
  { additionalProperties: false }
);

export type ContentReviewGatePacket = Static<typeof ContentReviewGatePacketSchema>;

/** Complete host-authenticated decision metadata, copied from one exact packet. */
export const ContentReviewDecisionReceiptSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    receipt_id: OpaqueIdSchema,
    decision: Type.Union([Type.Literal("approve"), Type.Literal("refine"), Type.Literal("deny")]),
    run_id: OpaqueIdSchema,
    session_id: OpaqueIdSchema,
    challenge_id: OpaqueIdSchema,
    kb_profile_id: OpaqueIdSchema,
    kb_id: OpaqueIdSchema,
    action: Type.Union([Type.Literal("ingest"), Type.Literal("save")]),
    base_generation_id: OpaqueIdSchema,
    base_selector_sha256: Sha256HexSchema,
    packet_sha256: Sha256HexSchema,
    candidate_artifact_digests: Type.Record(SafeRecordKeySchema, Sha256HexSchema),
    candidate_source_record_digests: Type.Record(SafeRecordKeySchema, Sha256HexSchema),
    candidate_conflict_allocations: Type.Array(CandidateConflictAllocationSchema, {
      maxItems: 256,
      uniqueItems: true,
    }),
    policy_sha256: Sha256HexSchema,
    reviewer_subject_id: OpaqueIdSchema,
    decided_at: Rfc3339UtcSchema,
    expires_at: Rfc3339UtcSchema,
  },
  { additionalProperties: false }
);

export type ContentReviewDecisionReceipt = Static<typeof ContentReviewDecisionReceiptSchema>;

export const ContentReviewStoreStateSchema = Type.Union([
  Type.Literal("awaiting"),
  Type.Literal("approved"),
  Type.Literal("claimed"),
  Type.Literal("commit_reserved"),
  Type.Literal("consumed"),
  Type.Literal("refined"),
  Type.Literal("denied"),
  Type.Literal("invalidated"),
  Type.Literal("expired"),
]);

export type ContentReviewStoreState = Static<typeof ContentReviewStoreStateSchema>;

/**
 * §5.6 `PromoteKbRequestV1` — the closed public `promote` request.
 *
 * `promote` always means prepare/verify/gate. This request names an exact page
 * revision set and exact host-minted canonical-target capability IDs; it cannot
 * carry a target path, an approval decision, a receipt, or an intent to apply.
 * Approval and apply are host-only paths (§5.11), not fields.
 */
export const PageRevisionRefSchema = Type.Object(
  {
    page_id: OpaqueIdSchema,
    revision_id: OpaqueIdSchema,
  },
  { additionalProperties: false }
);

export const StartKbActionSchema = Type.Union([
  Type.Literal("init"),
  Type.Literal("ingest"),
  Type.Literal("query"),
  Type.Literal("save"),
  Type.Literal("lint"),
  Type.Literal("promote"),
]);

export type StartKbAction = Static<typeof StartKbActionSchema>;

/** Exact §5.6 control-DB projection for one indexed private request. */
export const PrivateRunInputRecordSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    private_input_id: OpaqueIdSchema,
    run_id: OpaqueIdSchema,
    request_sha256: Sha256HexSchema,
    storage_key: Type.String({ minLength: 1, maxLength: 512 }),
    temporary_storage_key: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
    state: Type.Union([
      Type.Literal("preparing"),
      Type.Literal("active"),
      Type.Literal("terminal"),
      Type.Literal("discarding"),
      Type.Literal("discarded"),
    ]),
    created_at: Rfc3339UtcSchema,
    updated_at: Rfc3339UtcSchema,
  },
  { additionalProperties: false }
);

export type PrivateRunInputRecord = Static<typeof PrivateRunInputRecordSchema>;

/** Exact §5.6 idempotency projection; invocation identity is host-owned. */
export const IdempotencyRecordSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    session_id: OpaqueIdSchema,
    invocation_id: OpaqueIdSchema,
    request_sha256: Sha256HexSchema,
    kb_profile_id: OpaqueIdSchema,
    action: StartKbActionSchema,
    run_id: OpaqueIdSchema,
    transaction_id: OpaqueIdSchema,
    state: Type.Union([Type.Literal("running"), Type.Literal("terminal")]),
    terminal_result_id: Type.Optional(OpaqueIdSchema),
    terminal_result_sha256: Type.Optional(Sha256HexSchema),
    created_at: Rfc3339UtcSchema,
    updated_at: Rfc3339UtcSchema,
  },
  { additionalProperties: false }
);

export type IdempotencyRecord = Static<typeof IdempotencyRecordSchema>;

// ── §5.11 signed host-only promotion approval/apply ─────────────────────────

export const EvidenceRefSchema = Type.Object(
  {
    evidence_id: OpaqueIdSchema,
    kind: Type.Union([
      Type.Literal("artifact"),
      Type.Literal("test"),
      Type.Literal("source"),
      Type.Literal("gate"),
      Type.Literal("digest"),
    ]),
    ref: OpaqueIdSchema,
    sha256: Type.Optional(Sha256HexSchema),
  },
  { additionalProperties: false }
);

/** The complete and only approval metadata allowed into orchestration control state. */
export const PromotionControlApprovalBindingV1Schema = Type.Object(
  {
    run_id: OpaqueIdSchema,
    challenge_id: OpaqueIdSchema,
    packet_sha256: Sha256HexSchema,
    decision: Type.Literal("approve"),
    decision_intent_sha256: Sha256HexSchema,
    receipt_id: OpaqueIdSchema,
    receipt_sha256: Sha256HexSchema,
  },
  { additionalProperties: false }
);

export type PromotionControlApprovalBindingV1 = Static<
  typeof PromotionControlApprovalBindingV1Schema
>;

// ── §5.6 derived answer (parent delivery payload only) ──────────────────────

/** `DerivedCitationV1` — exactly one union shape per citation object. */
export const DerivedCitationSchema = Type.Union([
  Type.Object(
    { kind: Type.Literal("page"), page_id: OpaqueIdSchema, revision_id: OpaqueIdSchema },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      kind: Type.Literal("claim"),
      page_id: OpaqueIdSchema,
      revision_id: OpaqueIdSchema,
      claim_id: OpaqueIdSchema,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    { kind: Type.Literal("source"), source_id: OpaqueIdSchema },
    { additionalProperties: false }
  ),
]);

/**
 * `DerivedQueryAnswerV1` — the ONLY content a parent may receive for a query.
 * Advisory authority, bounded text, opaque-ID citations, bounded advisory
 * uncertainty entries, and a mandatory canonical-verification reminder. Raw
 * source/page/claim/artifact/report/patch bodies never return.
 */
export const DerivedQueryAnswerSchema = Type.Object(
  {
    authority: Type.Literal("advisory"),
    text: humanTextSchema({ maxUtf8Bytes: 32_768, multiline: true }),
    // Empty is valid only for an honest unmet private artifact. Parent delivery
    // still independently requires a non-empty supported citation set.
    citations: Type.Array(DerivedCitationSchema, { maxItems: 64, uniqueItems: true }),
    contradictions: Type.Array(humanTextSchema({ maxUtf8Bytes: 1_024, multiline: true }), {
      maxItems: 16,
    }),
    unknowns: Type.Array(humanTextSchema({ maxUtf8Bytes: 1_024, multiline: true }), {
      maxItems: 16,
    }),
    canonical_verification_required: Type.Literal(true),
  },
  { additionalProperties: false }
);

// ── §5.5 operation event-group / receipt plane ─────────────────────────────

/** The seven and only seven receipt-producing public actions. `status` is absent. */
export const OperationActionSchema = Type.Union([
  Type.Literal("init"),
  Type.Literal("ingest"),
  Type.Literal("query"),
  Type.Literal("save"),
  Type.Literal("lint"),
  Type.Literal("promote"),
  Type.Literal("resume"),
]);

export type OperationAction = Static<typeof OperationActionSchema>;

export const OperationEventSourceSchema = Type.Union([
  Type.Literal("external_start"),
  Type.Literal("external_resume"),
  Type.Literal("content_review_decision"),
  Type.Literal("promotion_decision"),
  Type.Literal("promotion_apply"),
]);

export type OperationEventSource = Static<typeof OperationEventSourceSchema>;

const SafeMetricKeySchema = Type.String({
  minLength: 1,
  maxLength: 64,
  pattern: "^(?!(?:__proto__|prototype|constructor)$)[a-z][a-z0-9_]{0,63}$",
});

const SafeMetricMapSchema = Type.Record(
  SafeMetricKeySchema,
  Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })
);

const KnowledgeBaseResultProperties = {
  schema_version: Type.Literal(1),
  action: KbActionSchema,
  run_id: OpaqueIdSchema,
  kb_id: Type.Optional(OpaqueIdSchema),
  status: RunStatusSchema,
  met: Type.Boolean(),
  ids: Type.Array(OpaqueIdSchema, { maxItems: 256, uniqueItems: true }),
  counts: SafeMetricMapSchema,
  artifacts: Type.Array(KbArtifactHandleSchema, { maxItems: 64, uniqueItems: true }),
  evidence: Type.Array(EvidenceRefSchema, { maxItems: 64, uniqueItems: true }),
  warnings: Type.Array(humanTextSchema({ minUtf8Bytes: 1, maxUtf8Bytes: 1_024 }), {
    maxItems: 64,
  }),
  unresolved: Type.Array(humanTextSchema({ minUtf8Bytes: 1, maxUtf8Bytes: 1_024 }), {
    maxItems: 64,
  }),
  next: Type.Union([Type.Literal("resume"), Type.Literal("review"), Type.Literal("none")]),
} as const;

/** Exact public result wire, including the ephemeral approved query answer variant. */
export const KnowledgeBaseResultSchema = Type.Object(
  {
    ...KnowledgeBaseResultProperties,
    derived_answer: Type.Optional(DerivedQueryAnswerSchema),
  },
  { additionalProperties: false }
);

export type KnowledgeBaseResult = Static<typeof KnowledgeBaseResultSchema>;

/**
 * Exact content-free replay wire. It deliberately omits `derived_answer`; a
 * delivered answer is an ephemeral single-use parent result and is never
 * durable replay state. All eight public actions, including `status`, are valid
 * replay projections even though status itself emits no operation receipt.
 */
export const ReplayableKnowledgeBaseResultSchema = Type.Object(KnowledgeBaseResultProperties, {
  additionalProperties: false,
});

export type ReplayableKnowledgeBaseResult = Static<typeof ReplayableKnowledgeBaseResultSchema>;

export const OperationEventGroupSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    request_event_group_id: OpaqueIdSchema,
    run_id: OpaqueIdSchema,
    session_id: OpaqueIdSchema,
    transaction_id: OpaqueIdSchema,
    action: OperationActionSchema,
    source_kind: OperationEventSourceSchema,
    source_identity_sha256: Sha256HexSchema,
    event_sequence: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    state: Type.Union([
      Type.Literal("reserved"),
      Type.Literal("outcome_preparing"),
      Type.Literal("committed"),
    ]),
    receipt_id: Type.Optional(OpaqueIdSchema),
    replay_result_jcs: Type.Optional(Type.String({ minLength: 2, maxLength: 1_048_576 })),
    replay_result_sha256: Type.Optional(Sha256HexSchema),
    created_at: Rfc3339UtcSchema,
    updated_at: Rfc3339UtcSchema,
  },
  { additionalProperties: false }
);

export type OperationEventGroup = Static<typeof OperationEventGroupSchema>;

export const TerminalResultRecordSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    terminal_result_id: OpaqueIdSchema,
    run_id: OpaqueIdSchema,
    idempotency_transaction_id: OpaqueIdSchema,
    operation_receipt_id: OpaqueIdSchema,
    result: ReplayableKnowledgeBaseResultSchema,
    result_sha256: Sha256HexSchema,
    created_at: Rfc3339UtcSchema,
  },
  { additionalProperties: false }
);

export type TerminalResultRecord = Static<typeof TerminalResultRecordSchema>;
