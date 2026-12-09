import { assertSupportedSqliteVersion } from "./state/sqlite-runtime.js";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { Type, type Static } from "typebox";

import { canonicalJson, sha256 } from "./canonical-json.js";
import { projectChildGate } from "./child-workflows/gates.js";
import {
  childWorkflowCallImmutableJcs,
  decodeStoredChildWorkflowCallRow,
  encodeChildWorkflowCallRecord,
  isLegalChildWorkflowCallTransition,
  verifyChildWorkflowArtifactCustody,
  type StoredChildWorkflowCallRowV1,
} from "./child-workflows/storage.js";
import type {
  ChildWorkflowCallRecord,
  ChildWorkflowLifecycleV1,
} from "./child-workflows/contracts.js";
import {
  decodeStoredHostOperationCallRow,
  encodeHostOperationCallRecord,
  hostOperationCallImmutableJcs,
  isLegalHostOperationCallTransition,
  verifyHostOperationArtifactCustody,
  type StoredHostOperationCallRowV1,
} from "./host-operations/storage.js";
import type {
  HostOperationCallRecordV1,
  HostOperationLifecycleV1,
} from "./host-operations/contracts.js";
import { RunContext } from "./context.js";
import {
  CompletionAdmissionEnvelopeSchema,
  CompletionEvidenceRefSchema,
  CompletionRefusalEvidenceSchema,
  JsonValueSchema,
  PhaseResultSchema,
  StateVisitSchema,
  isTerminalStatus,
  validateContract,
} from "./contracts.js";
import type {
  ArtifactRef,
  CompletionAdmissionEnvelope,
  CompletionEvidenceRef,
  CompletionRefusalEvidence,
  ExecutionReceipt,
  JsonValue,
  PhaseResult,
  RunIdentity,
  StateVisit,
  StateVisitRef,
} from "./contracts.js";
import { CheckpointIdentityError, orchestrationDurableStateCodec } from "./durable-state.js";
import type { GenericGateResponseStorageModeV1 } from "./playbooks/playbook.js";

export { CheckpointIdentityError } from "./durable-state.js";
import {
  packetDigest,
  validateContentReviewPacket,
  validateContentReviewReceipt,
} from "./legacy-advisory-content-review.js";
import {
  ArtifactKindSchema,
  ArtifactMediaTypeSchema,
  ContentReviewStoreStateSchema,
  IdempotencyRecordSchema,
  KbPublicationTransactionSchema,
  OperationEventGroupSchema,
  PrivateRunInputRecordSchema,
  PublicationFileRecordSchema,
  ReplayableKnowledgeBaseResultSchema,
  validateKbContract,
} from "./legacy-advisory-checkpoint-contracts.js";
import type {
  ContentReviewDecisionReceipt,
  ContentReviewGatePacket,
  ContentReviewStoreState,
  KbPublicationTransaction,
  OperationAction,
  OperationEventGroup,
  OperationEventSource,
  TerminalResultRecord,
  ArtifactKind,
  ArtifactMediaType,
  IdempotencyRecord,
  PrivateRunInputRecord,
  StartKbAction,
} from "./legacy-advisory-checkpoint-contracts.js";
import type { PromotionControlApprovalBindingV1 as PromotionControlApprovalBinding } from "./legacy-advisory-checkpoint-contracts.js";
import { directiveArtifactRefs, parseRecoveryJson } from "./state/artifact-recovery-refs.js";
import { assertOwnerDirectory, assertOwnerFile, pathExistsNoFollow } from "./state/custody.js";
import { PENNY_STATE_LAYOUT_VERSION, PROJECT_ID_PATTERN } from "./state/paths.js";
import {
  acquireCanonicalStoreAccess,
  assertProjectMaintenanceLease,
} from "./state/project-maintenance.js";
import { beginColdSqliteCutover, finishColdSqliteCutover } from "./state/sqlite-cutover.js";
import { assertSqliteHealthy, openReadOnlySqliteDatabase } from "./state/sqlite-health.js";

export { canonicalJson, sha256 } from "./canonical-json.js";

export const ORCHESTRATION_DATABASE_SCHEMA_VERSION = 14 as const;
// Same row schema, deliberately unreadable by the older lockless runtime.
export const ARTIFACT_RETIREMENT_CONTROL_VERSION = 15 as const;
function currentControlSchema(version: number): boolean {
  return (
    version === ORCHESTRATION_DATABASE_SCHEMA_VERSION ||
    version === ARTIFACT_RETIREMENT_CONTROL_VERSION
  );
}
export const ORCHESTRATION_UPGRADE_SOURCE_VERSIONS = [10, 11, 12, 13] as const;

export class OrchestrationSchemaCompatibilityError extends Error {
  readonly code = "ORCHESTRATION_SCHEMA_INCOMPATIBLE";
  readonly component = "orchestration";
  readonly requiredVersion = ORCHESTRATION_DATABASE_SCHEMA_VERSION;
  readonly upgradeSupported: boolean;

  constructor(readonly actualVersion: number) {
    const upgradeSupported = ORCHESTRATION_UPGRADE_SOURCE_VERSIONS.some(
      (version) => version === actualVersion
    );
    super(
      upgradeSupported
        ? `orchestration schema ${actualVersion} is not current; run penny-state upgrade --project-root=PATH --backup-dir=PATH`
        : `orchestration schema ${actualVersion} is not supported by this runtime (required ${ORCHESTRATION_DATABASE_SCHEMA_VERSION})`
    );
    this.name = "OrchestrationSchemaCompatibilityError";
    this.upgradeSupported = upgradeSupported;
  }
}

export interface OrchestrationSchemaInspection {
  readonly actualVersion: number;
  readonly requiredVersion: number;
  readonly upgradeRequired: boolean;
  readonly upgradeSupported: boolean;
}

export interface ArtifactProtectionRoots {
  readonly directRunIds: readonly string[];
  readonly directInputIds: readonly string[];
  readonly operatorPinIds: readonly string[];
  readonly retainedRunIds: Iterable<string>;
  readonly recoveryRefs: Iterable<ArtifactRef>;
}

const EXACT_ARTIFACT_ID = /^art_[a-f0-9]{64}$/u;
const DIRECT_ARTIFACT_RUN_ID = /^subagent-(single|parallel|chain):[a-f0-9-]{36}$/u;

type DirectArtifactOutcome = "complete" | "incomplete" | "error" | "cancelled";

interface TerminalRetentionWitness {
  readonly status: string;
  readonly digest: string;
  readonly writtenAt: string;
}

function isExactTimestamp(value: string): boolean {
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString() === value;
}

function directSettlementDigest(runId: string, status: string): string {
  return sha256(canonicalJson({ type: "direct-artifact-settlement", runId, status }));
}

export interface RunExpirationScope {
  readonly candidates: ReadonlyMap<string, string>;
  readonly runIds: readonly string[];
  readonly witnessedRunIds: ReadonlySet<string>;
  readonly individualRuns: ReadonlySet<string>;
  readonly roots: ArtifactProtectionRoots;
}

export interface ArtifactCleanupRunObservation {
  readonly checkpoint: { readonly status: string; readonly updatedAt: string } | undefined;
  readonly terminalWrite: { readonly status: string; readonly recordedAt: string } | undefined;
}

export interface OrchestrationSchemaUpgradeResult {
  readonly sourceVersion: number;
  readonly targetVersion: number;
  readonly changed: boolean;
}

// Keep existing advisory tables in the same schema and fingerprints. Retirement is not a migration.
const REQUIRED_ORCHESTRATION_COLUMNS = {
  artifact_protection_roots: ["kind", "owner_id", "subject_id"],
  artifact_terminal_writes: ["run_id", "status", "terminal_sha256", "recorded_at"],
  host_operation_calls: [
    "operation_record_id",
    "project_id",
    "run_id",
    "state_id",
    "attempt",
    "operation_id",
    "lifecycle",
    "record_jcs",
    "record_sha256",
    "created_at",
    "updated_at",
  ],
  child_workflow_calls: [
    "call_id",
    "schema_version",
    "parent_run_id",
    "parent_state_id",
    "parent_visit_sequence",
    "parent_visit_offset",
    "call_key",
    "child_run_id",
    "lifecycle",
    "record_jcs",
    "record_sha256",
    "created_at",
    "updated_at",
  ],
  content_reviews: ["challenge_id", "run_id", "packet_sha256", "packet_jcs", "state"],
  events: ["run_id", "sequence", "event_type", "payload_json", "created_at"],
  gates: ["run_id", "gate_id", "state_id", "challenge", "status"],
  kb_init_reservations: ["kb_profile_id", "run_id", "transaction_id", "state"],
  kb_phase_operands: ["run_id", "state_id", "operands_jcs", "operands_sha256", "lifecycle"],
  kb_phase_results: ["phase_result_id", "run_id", "state_id", "result_jcs", "result_sha256"],
  kb_publication_files: ["publication_file_id", "transaction_id", "role", "state"],
  kb_publication_transactions: ["transaction_id", "run_id", "kb_profile_id", "lifecycle"],
  kb_run_artifacts: ["artifact_id", "run_id", "state_id", "artifact_kind", "lifecycle"],
  operation_event_groups: ["request_event_group_id", "run_id", "action", "state"],
  operation_receipt_index: ["receipt_id", "run_id", "action", "receipt_jcs", "state"],
  private_inputs: ["private_input_id", "run_id", "request_sha256", "storage_key", "state"],
  receipts: ["receipt_id", "run_id", "state_id", "branch_id", "result_json"],
  runs: [
    "run_id",
    "session_id",
    "playbook",
    "engine_owner",
    "schema_version",
    "status",
    "state_id",
    "context_json",
    "created_at",
    "updated_at",
  ],
  start_admissions: ["run_id", "session_id", "invocation_id", "request_sha256", "state"],
  store_metadata: ["singleton", "project_id", "state_layout_version", "created_at"],
  terminal_results: [
    "terminal_result_id",
    "run_id",
    "idempotency_transaction_id",
    "operation_receipt_id",
    "result_jcs",
    "result_sha256",
    "created_at",
  ],
} as const;
const REQUIRED_ORCHESTRATION_TABLES = Object.keys(REQUIRED_ORCHESTRATION_COLUMNS);

type CheckpointerOpenMode =
  | "provision"
  | "migration-target"
  | "existing"
  | "verify"
  | "upgrade-inspect"
  | "upgrade"
  | "retirement-cutover"
  | "run-expiration";

export interface CheckpointerOptions {
  readonly maxRetainedRuns?: number;
  readonly projectId?: string;
}

const CheckpointEventPayloadSchema = Type.Record(Type.String(), JsonValueSchema);
const RESERVED_COMPLETION_EVENT_KEYS = new Set([
  "state_visits_v1",
  "completion_admission_v1",
  "completion_refusal_v1",
]);

interface RunRow extends Record<string, SQLOutputValue> {
  run_id: string;
  session_id: string;
  playbook: string;
  engine_owner: string;
  schema_version: number;
  context_json: string;
}

interface ReceiptRow extends Record<string, SQLOutputValue> {
  receipt_id: string;
  result_json: string;
}

interface GateRow extends Record<string, SQLOutputValue> {
  gate_id: string;
  challenge: string;
  status: string;
  response_digest: string | null;
  response_json: string | null;
}

interface ContentReviewRow extends Record<string, SQLOutputValue> {
  challenge_id: string;
  run_id: string;
  packet_sha256: string;
  packet_jcs: string;
  state: string;
  decision_receipt_jcs: string | null;
  decision_receipt_sha256: string | null;
  receipt_id: string | null;
  transaction_id: string | null;
  updated_at: string;
}

export interface ContentReviewRecord {
  readonly challenge_id: string;
  readonly run_id: string;
  readonly packet_sha256: string;
  readonly packet_jcs: string;
  readonly packet: ContentReviewGatePacket;
  readonly state: ContentReviewStoreState;
  readonly decision_receipt_jcs?: string;
  readonly decision_receipt_sha256?: string;
  readonly decision_receipt?: ContentReviewDecisionReceipt;
  readonly receipt_id?: string;
  readonly transaction_id?: string;
  readonly updated_at: string;
}

export interface CheckpointObservation {
  readonly identity: RunIdentity;
  readonly status: string;
  readonly stateId: string;
  readonly eventType: string;
  readonly payload: Record<string, JsonValue>;
  readonly sequence: number;
  readonly timestamp: string;
}

export type CheckpointObserver = (observation: CheckpointObservation) => void;

export interface CheckpointEvent {
  readonly sequence: number;
  readonly eventType: string;
  readonly payload: Record<string, JsonValue>;
  readonly createdAt: string;
}

export class ReceiptConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReceiptConflictError";
  }
}

export class GateConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GateConflictError";
  }
}

export class ChildWorkflowCallConflictError extends Error {
  readonly code = "child_workflow_call_conflict";

  constructor(message: string) {
    super(message);
    this.name = "ChildWorkflowCallConflictError";
  }
}

export interface ReserveChildWorkflowCallInput {
  readonly record: ChildWorkflowCallRecord;
  readonly childContext: RunContext;
  /** Atomic capacity bounds required for every lease-bound new call. */
  readonly admission?: {
    readonly max_calls: number;
    readonly max_active_children: number;
    readonly project_concurrency_limit: number;
  };
  /** Opaque runtime-verified artifact-store custody capability required before mutation. */
  readonly custody: unknown;
}

export type ReserveChildWorkflowCallOutcome =
  | { readonly kind: "created"; readonly record: ChildWorkflowCallRecord }
  | { readonly kind: "adopted"; readonly record: ChildWorkflowCallRecord };

export interface TransitionChildWorkflowCallInput {
  readonly call_id: string;
  readonly from: ChildWorkflowLifecycleV1;
  readonly next: ChildWorkflowCallRecord;
  /** Only the exact projected child gate may replace the parent suspension. */
  readonly parentContext?: RunContext;
  /** Opaque runtime-verified artifact-store custody capability required before mutation. */
  readonly custody: unknown;
}

/**
 * The sole parent-result commit boundary. The child terminal record and its immutable output are
 * already durable; this transaction advances the parent and marks that exact logical call consumed
 * together so a replay cannot route the parent twice.
 */
export interface ConsumeChildWorkflowCallInput {
  readonly call_id: string;
  readonly next: ChildWorkflowCallRecord;
  readonly parentContext: RunContext;
  readonly expected_parent_snapshot_sha256?: string;
  readonly eventType: string;
  readonly payload: Record<string, JsonValue>;
  /** Opaque runtime-verified artifact-store custody capability required before mutation. */
  readonly custody: unknown;
}

export class HostOperationCallConflictError extends Error {
  readonly code = "host_operation_call_conflict";

  constructor(message: string) {
    super(message);
    this.name = "HostOperationCallConflictError";
  }
}

export interface ReserveHostOperationCallInput {
  readonly record: HostOperationCallRecordV1;
  readonly custody: unknown;
}

export type ReserveHostOperationCallOutcome =
  | { readonly kind: "created"; readonly record: HostOperationCallRecordV1 }
  | { readonly kind: "adopted"; readonly record: HostOperationCallRecordV1 };

export interface TransitionHostOperationCallInput {
  readonly operation_record_id: string;
  readonly from: HostOperationLifecycleV1;
  readonly expected_record_sha256: string;
  readonly next: HostOperationCallRecordV1;
  readonly custody: unknown;
}

export interface ConsumeHostOperationCallInput {
  readonly operation_record_id: string;
  readonly expected_record_sha256: string;
  readonly next: HostOperationCallRecordV1;
  readonly parentContext: RunContext;
  readonly expected_parent_snapshot_sha256?: string;
  readonly eventType: string;
  readonly payload: Record<string, JsonValue>;
  readonly custody: unknown;
}

function requiredCheckpointValue<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new ReceiptConflictError(`${label} is absent after its durable mutation`);
  }
  return value;
}

/**
 * §5.6 idempotency: the same (session_id, invocation_id) pair was admitted with
 * a different request digest. Nothing may be created or resumed for the new
 * request; the host converts this to the public `idempotency_mismatch` refusal.
 */
export class StartAdmissionMismatchError extends Error {
  readonly code = "idempotency_mismatch";
  constructor(message: string) {
    super(message);
    this.name = "StartAdmissionMismatchError";
  }
}

/**
 * The durable private-input and idempotency records of one admitted start run
 * (§5.6 `PrivateRunInputRecordV1` / `IdempotencyRecordV1`). Metadata only:
 * digests, host-allocated keys, states — never request bytes.
 */
export interface StartAdmissionInput {
  /** The authenticated host session (§5.6 same-session binding). */
  readonly session_id: string;
  /** The host invocation identity (per tool call), never model-supplied. */
  readonly invocation_id: string;
  /** SHA-256(JCS(validated request)). */
  readonly request_sha256: string;
  /** The exact start-action enum; part of the record, not a key. */
  readonly action: StartKbAction;
  /** The resolved opaque profile id. */
  readonly profile_id: string;
  /** Host-random transaction id, durable before side effects. */
  readonly transaction_id: string;
  /** Host-allocated private-input id. */
  readonly private_input_id: string;
  /** Exactly `<run_id>/request.json` under the trusted input root. */
  readonly storage_key: string;
  /** The host-allocated temporary key, `<run_id>/.<transaction_id>.tmp`. */
  readonly temporary_storage_key: string;
}

export type StartAdmissionOutcome =
  /** The run rows were created in this admission transaction. */
  | { readonly kind: "created"; readonly run_id: string }
  /** The same session/invocation/digest was already admitted; replay it. */
  | { readonly kind: "replay"; readonly run_id: string };

interface AdmissionRow extends Record<string, SQLOutputValue> {
  run_id: string;
  session_id: string;
  invocation_id: string;
  request_sha256: string;
  action: string;
  profile_id: string;
  transaction_id: string;
  state: string;
  terminal_result_id: string | null;
  terminal_result_sha256: string | null;
  created_at: string;
  updated_at: string;
}

interface PrivateInputRow extends Record<string, SQLOutputValue> {
  private_input_id: string;
  run_id: string;
  request_sha256: string;
  storage_key: string;
  temporary_storage_key: string | null;
  state: string;
  created_at: string;
  updated_at: string;
}

interface OperationGroupRow extends Record<string, SQLOutputValue> {
  request_event_group_id: string;
  run_id: string;
  session_id: string;
  transaction_id: string;
  action: string;
  source_kind: string;
  source_identity_sha256: string;
  event_sequence: number;
  state: string;
  receipt_id: string | null;
  replay_result_jcs: string | null;
  replay_result_sha256: string | null;
  created_at: string;
  updated_at: string;
}

interface TerminalResultRow extends Record<string, SQLOutputValue> {
  terminal_result_id: string;
  run_id: string;
  idempotency_transaction_id: string;
  operation_receipt_id: string;
  result_jcs: string;
  result_sha256: string;
  created_at: string;
}

interface KbArtifactRow extends Record<string, SQLOutputValue> {
  artifact_id: string;
  run_id: string;
  state_id: string;
  kb_profile_id: string;
  artifact_kind: string;
  media_type: string;
  sha256: string;
  byte_length: number;
  storage_key: string;
  temporary_storage_key: string | null;
  lifecycle: string;
  created_at: string;
  updated_at: string;
}

const KbArtifactLifecycleSchema = Type.Union([
  Type.Literal("prepared"),
  Type.Literal("staged"),
  Type.Literal("sealed"),
  Type.Literal("consumed"),
  Type.Literal("discarding"),
  Type.Literal("discarded"),
]);
export type KbArtifactLifecycle = Static<typeof KbArtifactLifecycleSchema>;

/** Body-free authoritative metadata for bytes held in the KB work plane. */
export interface KbArtifactIndexRecord {
  readonly schema_version: 1;
  readonly artifact_id: string;
  readonly run_id: string;
  readonly state_id: string;
  readonly kb_profile_id: string;
  readonly artifact_kind: ArtifactKind;
  readonly media_type: ArtifactMediaType;
  readonly sha256: string;
  readonly byte_length: number;
  readonly storage_key: string;
  readonly temporary_storage_key?: string;
  readonly lifecycle: KbArtifactLifecycle;
  readonly created_at: string;
  readonly updated_at: string;
}

export type PrivateInputRecord = PrivateRunInputRecord;
export type StartAdmissionRecord = IdempotencyRecord;

interface ReserveOperationEventGroupInput {
  readonly run_id: string;
  readonly session_id: string;
  readonly transaction_id: string;
  readonly action: OperationAction;
  readonly source_kind: OperationEventSource;
  readonly source_identity_sha256: string;
}

function operationSourceIdentitySha256(value: Record<string, unknown>): string {
  return sha256(canonicalJson(value));
}

type SqliteRow = Record<string, SQLOutputValue>;

interface SqliteRuntimeModule {
  readonly DatabaseSync: typeof import("node:sqlite").DatabaseSync;
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSqliteRuntimeModule(value: unknown): value is SqliteRuntimeModule {
  return isUnknownRecord(value) && typeof value["DatabaseSync"] === "function";
}

function sqliteModule(): SqliteRuntimeModule {
  assertSupportedSqliteVersion(process.versions.sqlite);
  const module: unknown = process.getBuiltinModule("node:" + "sqlite");
  if (!isSqliteRuntimeModule(module)) {
    throw new Error("Node.js runtime does not provide node:sqlite");
  }
  return module;
}

function malformedSqliteColumn(label: string, column: string): never {
  throw new CheckpointIdentityError(`${label} has an invalid SQLite '${column}' column`);
}

function sqliteText(row: SqliteRow, column: string, label: string): string {
  const value = row[column];
  return typeof value === "string" ? value : malformedSqliteColumn(label, column);
}

function sqliteNullableText(row: SqliteRow, column: string, label: string): string | null {
  const value = row[column];
  return value === null || typeof value === "string" ? value : malformedSqliteColumn(label, column);
}

function sqliteInteger(row: SqliteRow, column: string, label: string): number {
  const value = row[column];
  const number = typeof value === "bigint" ? Number(value) : value;
  return typeof number === "number" && Number.isSafeInteger(number)
    ? number
    : malformedSqliteColumn(label, column);
}

function runRow(row: SqliteRow): RunRow {
  const label = "stored orchestration run";
  return {
    run_id: sqliteText(row, "run_id", label),
    session_id: sqliteText(row, "session_id", label),
    playbook: sqliteText(row, "playbook", label),
    engine_owner: sqliteText(row, "engine_owner", label),
    schema_version: sqliteInteger(row, "schema_version", label),
    context_json: sqliteText(row, "context_json", label),
  };
}

function childWorkflowCallRow(row: SqliteRow): StoredChildWorkflowCallRowV1 {
  return {
    call_id: row["call_id"],
    schema_version: row["schema_version"],
    parent_run_id: row["parent_run_id"],
    parent_state_id: row["parent_state_id"],
    parent_visit_sequence: row["parent_visit_sequence"],
    parent_visit_offset: row["parent_visit_offset"],
    call_key: row["call_key"],
    child_run_id: row["child_run_id"],
    lifecycle: row["lifecycle"],
    record_jcs: row["record_jcs"],
    record_sha256: row["record_sha256"],
    created_at: row["created_at"],
    updated_at: row["updated_at"],
  };
}

function hostOperationCallRow(row: SqliteRow): StoredHostOperationCallRowV1 {
  return {
    operation_record_id: row["operation_record_id"],
    project_id: row["project_id"],
    run_id: row["run_id"],
    state_id: row["state_id"],
    attempt: row["attempt"],
    operation_id: row["operation_id"],
    lifecycle: row["lifecycle"],
    record_jcs: row["record_jcs"],
    record_sha256: row["record_sha256"],
    created_at: row["created_at"],
    updated_at: row["updated_at"],
  };
}

function receiptRow(row: SqliteRow): ReceiptRow {
  const label = "stored execution receipt";
  return {
    receipt_id: sqliteText(row, "receipt_id", label),
    result_json: sqliteText(row, "result_json", label),
  };
}

function gateRow(row: SqliteRow): GateRow {
  const label = "stored orchestration gate";
  return {
    gate_id: sqliteText(row, "gate_id", label),
    challenge: sqliteText(row, "challenge", label),
    status: sqliteText(row, "status", label),
    response_digest: sqliteNullableText(row, "response_digest", label),
    response_json: sqliteNullableText(row, "response_json", label),
  };
}

function contentReviewRow(row: SqliteRow): ContentReviewRow {
  const label = "stored content review";
  return {
    challenge_id: sqliteText(row, "challenge_id", label),
    run_id: sqliteText(row, "run_id", label),
    packet_sha256: sqliteText(row, "packet_sha256", label),
    packet_jcs: sqliteText(row, "packet_jcs", label),
    state: sqliteText(row, "state", label),
    decision_receipt_jcs: sqliteNullableText(row, "decision_receipt_jcs", label),
    decision_receipt_sha256: sqliteNullableText(row, "decision_receipt_sha256", label),
    receipt_id: sqliteNullableText(row, "receipt_id", label),
    transaction_id: sqliteNullableText(row, "transaction_id", label),
    updated_at: sqliteText(row, "updated_at", label),
  };
}

function admissionRow(row: SqliteRow): AdmissionRow {
  const label = "stored start admission";
  return {
    run_id: sqliteText(row, "run_id", label),
    session_id: sqliteText(row, "session_id", label),
    invocation_id: sqliteText(row, "invocation_id", label),
    request_sha256: sqliteText(row, "request_sha256", label),
    action: sqliteText(row, "action", label),
    profile_id: sqliteText(row, "profile_id", label),
    transaction_id: sqliteText(row, "transaction_id", label),
    state: sqliteText(row, "state", label),
    terminal_result_id: sqliteNullableText(row, "terminal_result_id", label),
    terminal_result_sha256: sqliteNullableText(row, "terminal_result_sha256", label),
    created_at: sqliteText(row, "created_at", label),
    updated_at: sqliteText(row, "updated_at", label),
  };
}

function privateInputRow(row: SqliteRow): PrivateInputRow {
  const label = "stored private run input";
  return {
    private_input_id: sqliteText(row, "private_input_id", label),
    run_id: sqliteText(row, "run_id", label),
    request_sha256: sqliteText(row, "request_sha256", label),
    storage_key: sqliteText(row, "storage_key", label),
    temporary_storage_key: sqliteNullableText(row, "temporary_storage_key", label),
    state: sqliteText(row, "state", label),
    created_at: sqliteText(row, "created_at", label),
    updated_at: sqliteText(row, "updated_at", label),
  };
}

function operationGroupRow(row: SqliteRow): OperationGroupRow {
  const label = "stored operation event group";
  return {
    request_event_group_id: sqliteText(row, "request_event_group_id", label),
    run_id: sqliteText(row, "run_id", label),
    session_id: sqliteText(row, "session_id", label),
    transaction_id: sqliteText(row, "transaction_id", label),
    action: sqliteText(row, "action", label),
    source_kind: sqliteText(row, "source_kind", label),
    source_identity_sha256: sqliteText(row, "source_identity_sha256", label),
    event_sequence: sqliteInteger(row, "event_sequence", label),
    state: sqliteText(row, "state", label),
    receipt_id: sqliteNullableText(row, "receipt_id", label),
    replay_result_jcs: sqliteNullableText(row, "replay_result_jcs", label),
    replay_result_sha256: sqliteNullableText(row, "replay_result_sha256", label),
    created_at: sqliteText(row, "created_at", label),
    updated_at: sqliteText(row, "updated_at", label),
  };
}

function terminalResultRow(row: SqliteRow): TerminalResultRow {
  const label = "stored terminal result";
  return {
    terminal_result_id: sqliteText(row, "terminal_result_id", label),
    run_id: sqliteText(row, "run_id", label),
    idempotency_transaction_id: sqliteText(row, "idempotency_transaction_id", label),
    operation_receipt_id: sqliteText(row, "operation_receipt_id", label),
    result_jcs: sqliteText(row, "result_jcs", label),
    result_sha256: sqliteText(row, "result_sha256", label),
    created_at: sqliteText(row, "created_at", label),
  };
}

function kbArtifactRow(row: SqliteRow): KbArtifactRow {
  const label = "stored KB artifact";
  return {
    artifact_id: sqliteText(row, "artifact_id", label),
    run_id: sqliteText(row, "run_id", label),
    state_id: sqliteText(row, "state_id", label),
    kb_profile_id: sqliteText(row, "kb_profile_id", label),
    artifact_kind: sqliteText(row, "artifact_kind", label),
    media_type: sqliteText(row, "media_type", label),
    sha256: sqliteText(row, "sha256", label),
    byte_length: sqliteInteger(row, "byte_length", label),
    storage_key: sqliteText(row, "storage_key", label),
    temporary_storage_key: sqliteNullableText(row, "temporary_storage_key", label),
    lifecycle: sqliteText(row, "lifecycle", label),
    created_at: sqliteText(row, "created_at", label),
    updated_at: sqliteText(row, "updated_at", label),
  };
}

function now(): string {
  return new Date().toISOString();
}

function numberValue(value: number | bigint): number {
  return typeof value === "bigint" ? Number(value) : value;
}

function provisionOwnerDirectory(directory: string): void {
  if (pathExistsNoFollow(directory)) {
    assertOwnerDirectory(directory, "Penny orchestration directory");
    return;
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  assertOwnerDirectory(directory, "Penny orchestration directory");
}

export class Checkpointer implements Disposable {
  readonly dbPath: string;
  private readonly db: DatabaseSync;
  private readonly resources: DisposableStack;
  private readonly maxRetainedRuns: number;
  private static expectedSchemaFingerprint: string | undefined;
  private historicalProjectRoot?: string;

  /** Explicit setup/migration path. Ordinary runtime must use openExisting(). */
  static provision(
    dbPath: string,
    observer?: CheckpointObserver,
    options: CheckpointerOptions = {}
  ): Checkpointer {
    return new Checkpointer(dbPath, observer, options, "provision");
  }

  /**
   * Explicit state-migration target setup. This is the sole path allowed to bind a recognized
   * pre-binding retained store after the migration owner has selected its project target.
   */
  static provisionMigrationTarget(dbPath: string, projectId: string): Checkpointer {
    return new Checkpointer(dbPath, undefined, { projectId }, "migration-target");
  }

  /** Open one complete canonical control database without creating, repairing, or migrating it. */
  static openExisting(
    dbPath: string,
    observer: CheckpointObserver | undefined,
    options: CheckpointerOptions & { readonly projectId: string }
  ): Checkpointer {
    return new Checkpointer(dbPath, observer, options, "existing");
  }

  /** Readiness probe for state administration. It never performs retention pruning. */
  static verifyExisting(
    dbPath: string,
    options: CheckpointerOptions & { readonly projectId: string }
  ): void {
    using _checkpointer = new Checkpointer(dbPath, undefined, options, "verify");
  }

  /** Hold the cold SQLite writer gate until the manifest cutoff has committed. */
  static withRetirementCutover<T>(
    dbPath: string,
    projectId: string,
    lease: Disposable,
    cutover: (fenceControl: () => void) => T
  ): T {
    using control = new Checkpointer(dbPath, undefined, { projectId }, "retirement-cutover", lease);
    return cutover(() => {
      control.db.exec(`PRAGMA user_version=${ARTIFACT_RETIREMENT_CONTROL_VERSION}; COMMIT;`);
    });
  }

  /** Keep one canonical control writer and the project lease across planning and control commit. */
  static withRunExpiration<T>(
    dbPath: string,
    projectId: string,
    lease: Disposable,
    cutoff: string,
    use: (
      scope: (heldRuns: ReadonlySet<string>) => RunExpirationScope,
      retire: (scope: RunExpirationScope) => void
    ) => T
  ): T {
    using control = new Checkpointer(dbPath, undefined, { projectId }, "run-expiration", lease);
    if (control.userVersion() !== ARTIFACT_RETIREMENT_CONTROL_VERSION)
      throw new Error("run expiration requires the completed control cutover");
    control.db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    try {
      const witnesses = control.expirationWitnesses(cutoff);
      const witnessedRunIds = new Set(witnesses.keys());
      let issued: RunExpirationScope | undefined;
      return use(
        (heldRuns) => {
          if (!control.db.isTransaction) throw new Error("run expiration scope already committed");
          const keep = new Set(heldRuns);
          for (const id of control.retainedArtifactRunIds()) {
            if (!witnesses.has(id)) keep.add(id);
          }
          const runIds = witnesses.size === 0 ? [] : control.terminalRunRetentionPlan(keep);
          const removed = new Set(runIds);
          const candidates = new Map<string, string>();
          for (const [id, witness] of witnesses) {
            if (!heldRuns.has(id) && (removed.has(id) || !control.runExists(id))) {
              candidates.set(id, witness.writtenAt);
            }
          }
          issued = {
            candidates,
            runIds,
            witnessedRunIds,
            individualRuns: new Set(
              [...candidates.keys()].filter((id) => DIRECT_ARTIFACT_RUN_ID.test(id))
            ),
            roots: control.artifactProtectionRoots(removed),
          };
          return issued;
        },
        (scope) => {
          if (issued !== scope || !control.db.isTransaction)
            throw new Error("run expiration requires the active control scope");
          const insert = control.db.prepare(`INSERT INTO artifact_terminal_writes
            (run_id, status, terminal_sha256, recorded_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(run_id) DO NOTHING`);
          const remove = control.db.prepare("DELETE FROM runs WHERE run_id=?");
          for (const id of scope.runIds) {
            const witness = requiredCheckpointValue(witnesses.get(id), "expiration witness");
            insert.run(id, witness.status, witness.digest, witness.writtenAt);
            if (numberValue(remove.run(id).changes) !== 1)
              throw new CheckpointIdentityError("run expiration lost its checkpoint");
          }
          control.db.exec("COMMIT");
        }
      );
    } finally {
      if (control.db.isTransaction) control.db.exec("ROLLBACK");
    }
  }

  /** Explicit local owner abandonment for exact checkpoints of an unregistered playbook. */
  static withAbandonedArtifactRuns<T>(
    dbPath: string,
    projectId: string,
    lease: Disposable,
    playbook: string,
    runIds: readonly string[],
    use: (roots: ArtifactProtectionRoots, commit: () => void) => T
  ): T {
    using control = new Checkpointer(dbPath, undefined, { projectId }, "run-expiration", lease);
    if (
      control.userVersion() !== ARTIFACT_RETIREMENT_CONTROL_VERSION ||
      playbook === "knowledge-base" ||
      runIds.length === 0 ||
      new Set(runIds).size !== runIds.length
    )
      throw new Error("invalid abandoned checkpoint scope");
    control.db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    try {
      const excluded = new Set<string>();
      const blockers = control.db
        .prepare(`SELECT 1 FROM child_workflow_calls WHERE parent_run_id=? OR child_run_id=?
        UNION ALL SELECT 1 FROM host_operation_calls WHERE run_id=? AND lifecycle<>'consumed'
        UNION ALL SELECT 1 FROM private_inputs WHERE run_id=? AND state<>'discarded'
        UNION ALL SELECT 1 FROM start_admissions WHERE run_id=? AND state<>'terminal' LIMIT 1`);
      for (const id of runIds) {
        const row = control.db.prepare("SELECT playbook FROM runs WHERE run_id=?").get(id);
        if (row === undefined) continue; // Repeat a previously committed exact request.
        if (row.playbook !== playbook || blockers.get(id, id, id, id, id) !== undefined)
          throw new Error("abandoned checkpoint has a different owner or unsettled custody");
        excluded.add(id);
      }
      return use(control.artifactProtectionRoots(excluded), () => {
        const remove = control.db.prepare("DELETE FROM runs WHERE run_id=?");
        for (const id of excluded) {
          if (numberValue(remove.run(id).changes) !== 1)
            throw new Error("abandoned checkpoint changed before retirement");
        }
        control.db.exec("COMMIT");
      });
    } finally {
      if (control.db.isTransaction) control.db.exec("ROLLBACK");
    }
  }

  /** A legacy terminal checkpoint proves settlement no later than its own durable write. */
  private expirationWitnesses(cutoff: string): ReadonlyMap<string, TerminalRetentionWitness> {
    const witnesses = new Map<string, TerminalRetentionWitness>();
    for (const row of this.db
      .prepare(
        `SELECT run_id, status, terminal_sha256, recorded_at
      FROM artifact_terminal_writes`
      )
      .iterate()) {
      const label = "terminal write evidence";
      const id = sqliteText(row, "run_id", label);
      const status = sqliteText(row, "status", label);
      const digest = sqliteText(row, "terminal_sha256", label);
      const writtenAt = sqliteText(row, "recorded_at", label);
      if (
        isExactTimestamp(writtenAt) &&
        /^[a-f0-9]{64}$/u.test(digest) &&
        (!DIRECT_ARTIFACT_RUN_ID.test(id) || digest === directSettlementDigest(id, status))
      ) {
        witnesses.set(id, { status, digest, writtenAt });
      } else {
        throw new CheckpointIdentityError("invalid terminal write evidence");
      }
    }
    for (const value of this.db.prepare("SELECT * FROM runs").iterate()) {
      const row = runRow(value);
      const recorded = witnesses.get(row.run_id);
      witnesses.delete(row.run_id);
      if ((recorded?.writtenAt ?? sqliteText(value, "updated_at", "terminal checkpoint")) > cutoff)
        continue;
      const witness = this.terminalCheckpointWitness(value);
      if (witness === undefined) continue;
      if (
        recorded !== undefined &&
        (recorded.status !== witness.status ||
          recorded.digest !== witness.digest ||
          recorded.writtenAt > witness.writtenAt)
      )
        continue;
      witnesses.set(row.run_id, recorded ?? witness);
    }
    for (const [id, witness] of witnesses) {
      if (witness.writtenAt > cutoff) witnesses.delete(id);
    }
    return witnesses;
  }

  private terminalCheckpointWitness(value: SqliteRow): TerminalRetentionWitness | undefined {
    const row = runRow(value);
    const writtenAt = sqliteText(value, "updated_at", "terminal checkpoint");
    const status = sqliteText(value, "status", "terminal checkpoint");
    if (
      row.playbook === "knowledge-base" ||
      DIRECT_ARTIFACT_RUN_ID.test(row.run_id) ||
      !isExactTimestamp(writtenAt) ||
      (status !== "complete" &&
        status !== "incomplete" &&
        status !== "error" &&
        status !== "cancelled")
    )
      return undefined;
    const checkpoint = this.artifactRecoveryCheckpoint(row);
    const terminal = checkpoint.terminal_directive;
    if (
      terminal === null ||
      terminal.action !== status ||
      terminal.status !== status ||
      checkpoint.status !== status ||
      terminal.met !== checkpoint.met ||
      canonicalJson(terminal.identity) !== canonicalJson(checkpoint.identity) ||
      canonicalJson(terminal) !== canonicalJson(checkpoint.pending_directive)
    )
      return undefined;
    return { status, digest: sha256(canonicalJson(terminal)), writtenAt };
  }

  /** Project lifecycle and protection roots, never checkpoint bodies, from one read-only snapshot. */
  static inspectArtifactCleanupRuns<T>(
    dbPath: string,
    projectId: string,
    inspect: (
      lookup: (runId: string) => ArtifactCleanupRunObservation,
      protectionRoots: (() => ArtifactProtectionRoots) | null,
      controlSchemaVersion: number
    ) => T,
    lease?: Disposable
  ): T {
    using checkpointer = new Checkpointer(
      dbPath,
      undefined,
      { projectId },
      "upgrade-inspect",
      lease
    );
    const version = checkpointer.userVersion();
    if (version !== 13 && !currentControlSchema(version)) {
      throw new OrchestrationSchemaCompatibilityError(version);
    }
    const current = currentControlSchema(version);
    const statement = checkpointer.db.prepare(
      current
        ? `
      SELECT runs.status, runs.updated_at, writes.status AS recorded_status, writes.recorded_at
      FROM (SELECT ? AS run_id) AS sought
      LEFT JOIN runs ON runs.run_id = sought.run_id
      LEFT JOIN artifact_terminal_writes AS writes ON writes.run_id = sought.run_id
    `
        : `
      SELECT runs.status, runs.updated_at, NULL AS recorded_status, NULL AS recorded_at
      FROM (SELECT ? AS run_id) AS sought
      LEFT JOIN runs ON runs.run_id = sought.run_id
    `
    );
    return inspect(
      (runId) => {
        const row = requiredCheckpointValue(statement.get(runId), "cleanup lifecycle projection");
        const label = "artifact cleanup lifecycle";
        return {
          checkpoint:
            row["status"] === null
              ? undefined
              : {
                  status: sqliteText(row, "status", label),
                  updatedAt: sqliteText(row, "updated_at", label),
                },
          terminalWrite:
            row["recorded_status"] === null
              ? undefined
              : {
                  status: sqliteText(row, "recorded_status", label),
                  recordedAt: sqliteText(row, "recorded_at", label),
                },
        };
      },
      current ? () => checkpointer.artifactProtectionRoots() : null,
      version
    );
  }

  /** Register direct work before dispatch. Process shutdown alone does not release it. */
  beginDirectArtifactHandoff(runId: string, inputIds: readonly string[]): void {
    if (
      !DIRECT_ARTIFACT_RUN_ID.test(runId) ||
      !inputIds.every((id) => EXACT_ARTIFACT_ID.test(id))
    ) {
      throw new CheckpointIdentityError("invalid direct artifact handoff identity");
    }
    const inputs = new Set(inputIds);
    this.transaction(() => {
      this.assertUnusedArtifactRunId(runId, true);
      if (this.runExists(runId))
        throw new CheckpointIdentityError("direct handoff ID belongs to a workflow checkpoint");
      const insert = this.db.prepare("INSERT INTO artifact_protection_roots VALUES (?, ?, ?)");
      insert.run("direct_run", runId, runId);
      for (const id of inputs) insert.run("direct_input", runId, id);
    });
  }

  /** Settle only after every exposed output has a durable exact hold. An interrupted owner keeps custody. */
  finishDirectArtifactHandoff(runId: string, status: DirectArtifactOutcome): void {
    if (!DIRECT_ARTIFACT_RUN_ID.test(runId) || !isTerminalStatus(status))
      throw new CheckpointIdentityError("invalid direct artifact termination");
    this.transaction(() => {
      const removed = this.db
        .prepare(
          `DELETE FROM artifact_protection_roots
        WHERE kind='direct_run' AND owner_id=? AND subject_id=?`
        )
        .run(runId, runId);
      if (numberValue(removed.changes) !== 1 || this.runExists(runId))
        throw new CheckpointIdentityError("direct artifact handoff is not active");
      this.db
        .prepare(
          `INSERT INTO artifact_terminal_writes
        (run_id, status, terminal_sha256, recorded_at) VALUES (?, ?, ?, ?)`
        )
        .run(runId, status, directSettlementDigest(runId, status), now());
      this.db
        .prepare(`DELETE FROM artifact_protection_roots WHERE kind='direct_input' AND owner_id=?`)
        .run(runId);
    });
  }

  /** Operator-only state command. These roots are independent of invocation custody. */
  setOperatorArtifactPin(artifactId: string, pinned: boolean): boolean {
    if (!EXACT_ARTIFACT_ID.test(artifactId))
      throw new CheckpointIdentityError("invalid pin artifact ID");
    return this.transaction(() => {
      const statement = this.db.prepare(
        pinned
          ? "INSERT INTO artifact_protection_roots VALUES ('operator_pin', '', ?) ON CONFLICT DO NOTHING"
          : "DELETE FROM artifact_protection_roots WHERE kind='operator_pin' AND owner_id='' AND subject_id=?"
      );
      return numberValue(statement.run(artifactId).changes) === 1;
    });
  }

  private artifactProtectionRoots(
    excluded: ReadonlySet<string> = new Set()
  ): ArtifactProtectionRoots {
    const directRunIds: string[] = [];
    const directInputIds = new Set<string>();
    const operatorPinIds: string[] = [];
    const rows = this.db.prepare(
      "SELECT kind, owner_id, subject_id FROM artifact_protection_roots ORDER BY kind, owner_id, subject_id"
    );
    const owners = new Set<string>();
    for (const row of rows.iterate()) {
      const label = "artifact protection root";
      const kind = sqliteText(row, "kind", label);
      const owner = sqliteText(row, "owner_id", label);
      const subject = sqliteText(row, "subject_id", label);
      if (kind === "direct_run" && owner === subject && DIRECT_ARTIFACT_RUN_ID.test(subject)) {
        directRunIds.push(subject);
        owners.add(owner);
      } else if (
        kind === "direct_input" &&
        DIRECT_ARTIFACT_RUN_ID.test(owner) &&
        EXACT_ARTIFACT_ID.test(subject)
      ) {
        directInputIds.add(subject);
      } else if (kind === "operator_pin" && owner === "" && EXACT_ARTIFACT_ID.test(subject)) {
        operatorPinIds.push(subject);
      } else {
        throw new CheckpointIdentityError("invalid stored artifact protection root");
      }
    }
    for (const row of this.db
      .prepare("SELECT DISTINCT owner_id FROM artifact_protection_roots WHERE kind='direct_input'")
      .iterate()) {
      if (!owners.has(sqliteText(row, "owner_id", "artifact protection root"))) {
        throw new CheckpointIdentityError("artifact input hold lacks its direct invocation");
      }
    }
    return {
      directRunIds,
      directInputIds: [...directInputIds],
      operatorPinIds,
      retainedRunIds: this.retainedArtifactRunIds(excluded),
      recoveryRefs: this.retainedArtifactRecoveryRefs(excluded),
    };
  }

  private *retainedArtifactRunIds(excluded: ReadonlySet<string> = new Set()): Iterable<string> {
    for (const row of this.db.prepare("SELECT run_id FROM runs").iterate()) {
      const id = sqliteText(row, "run_id", "artifact recovery run");
      if (!excluded.has(id)) yield id;
    }
  }

  private artifactRecoveryCheckpoint(row: RunRow) {
    const checkpoint = orchestrationDurableStateCodec.decodeCheckpoint(
      parseRecoveryJson(row.context_json),
      {
        playbook: row.playbook,
        // The retired advisory codec needs a placeholder; do not hydrate a retired data root.
        ...(row.playbook === "knowledge-base" ? { projectRoot: path.resolve(path.sep) } : {}),
      }
    );
    this.assertIdentityRow(checkpoint.identity, row);
    return checkpoint;
  }

  /** Known exact operands. Protect the entire retained run too: replay may consult unselected evidence. */
  private *retainedArtifactRecoveryRefs(excluded: ReadonlySet<string>): Iterable<ArtifactRef> {
    for (const value of this.db.prepare("SELECT * FROM runs").iterate()) {
      const row = runRow(value);
      if (excluded.has(row.run_id)) continue;
      const checkpoint = this.artifactRecoveryCheckpoint(row);
      yield* checkpoint.selected_artifacts;
      for (const { ref } of checkpoint.admitted_input_artifacts?.artifacts ?? []) yield ref;
      for (const branch of checkpoint.pending_branches) {
        if (branch.artifact !== null) yield branch.artifact;
      }
      yield* directiveArtifactRefs(checkpoint.pending_directive);
      yield* directiveArtifactRefs(checkpoint.terminal_directive);
    }
    for (const row of this.db
      .prepare("SELECT receipt_id, run_id, result_json FROM receipts")
      .iterate()) {
      if (excluded.has(sqliteText(row, "run_id", "artifact recovery receipt"))) continue;
      const receipt = receiptRow(row);
      const result = validateContract(
        PhaseResultSchema,
        parseRecoveryJson(receipt.result_json),
        "stored phase result"
      );
      if (
        result.worker_receipt.receipt_id !== receipt.receipt_id ||
        result.run_id !== sqliteText(row, "run_id", "artifact recovery receipt")
      ) {
        throw new CheckpointIdentityError(
          "artifact recovery receipt does not match its stored identity"
        );
      }
      yield result.output_artifact;
    }
    for (const row of this.db.prepare("SELECT call_id FROM child_workflow_calls").iterate()) {
      const record = requiredCheckpointValue(
        this.childWorkflowCall(sqliteText(row, "call_id", "artifact recovery child call")),
        "artifact recovery child call"
      );
      if (excluded.has(record.parent_identity.run_id) && excluded.has(record.child_identity.run_id))
        continue;
      yield* directiveArtifactRefs(record.directive);
      if (record.output_artifact !== null) yield record.output_artifact;
    }
    for (const row of this.db
      .prepare("SELECT operation_record_id FROM host_operation_calls")
      .iterate()) {
      const record = requiredCheckpointValue(
        this.hostOperationCall(
          sqliteText(row, "operation_record_id", "artifact recovery host call")
        ),
        "artifact recovery host call"
      );
      if (excluded.has(record.identity.run_id)) continue;
      yield* directiveArtifactRefs(record.directive);
      const wrapper = record.result_wrapper?.ref;
      if (wrapper !== undefined && wrapper !== null) yield wrapper;
      if (record.operation_result_ref !== null) yield record.operation_result_ref;
      yield* record.output_artifacts;
      if (record.platform_result_ref !== null) yield record.platform_result_ref;
      if (record.host_receipt_ref !== null) yield record.host_receipt_ref;
    }
  }

  /** Inspect one bound retained database using a SQLite-managed read transaction without requiring current schema. */
  static inspectExistingSchema(dbPath: string, projectId: string): OrchestrationSchemaInspection {
    using checkpointer = new Checkpointer(dbPath, undefined, { projectId }, "upgrade-inspect");
    const actualVersion = checkpointer.userVersion();
    return {
      actualVersion,
      requiredVersion: currentControlSchema(actualVersion)
        ? actualVersion
        : ORCHESTRATION_DATABASE_SCHEMA_VERSION,
      upgradeRequired: !currentControlSchema(actualVersion),
      upgradeSupported: ORCHESTRATION_UPGRADE_SOURCE_VERSIONS.some(
        (version) => version === actualVersion
      ),
    };
  }

  /**
   * Upgrade one already-bound retained control database while an exclusive SQLite writer lock is
   * held. The caller must create and verify its recovery backup in beforeMutation; ordinary runtime
   * never reaches this path.
   */
  static async upgradeExisting(
    dbPath: string,
    projectId: string,
    beforeMutation: (sourceVersion: number) => Promise<void>,
    afterMigrationStep?: (targetVersion: 11 | 12 | 13 | 14) => Promise<void>
  ): Promise<OrchestrationSchemaUpgradeResult> {
    const inspection = Checkpointer.inspectExistingSchema(dbPath, projectId);
    if (!inspection.upgradeRequired) {
      return {
        sourceVersion: inspection.actualVersion,
        targetVersion: inspection.requiredVersion,
        changed: false,
      };
    }
    if (!inspection.upgradeSupported) {
      throw new OrchestrationSchemaCompatibilityError(inspection.actualVersion);
    }
    using checkpointer = new Checkpointer(dbPath, undefined, { projectId }, "upgrade");
    return await checkpointer.upgradeExistingTransaction(
      projectId,
      beforeMutation,
      afterMigrationStep
    );
  }

  constructor(
    dbPath: string,
    private readonly observer?: CheckpointObserver,
    options: CheckpointerOptions = {},
    mode: CheckpointerOpenMode = "provision",
    lease?: Disposable
  ) {
    this.dbPath = dbPath;
    using resources = new DisposableStack();
    if (lease !== undefined) {
      if (
        (mode !== "retirement-cutover" &&
          mode !== "upgrade-inspect" &&
          mode !== "run-expiration") ||
        path.basename(dbPath) !== "orchestration.db"
      ) {
        throw new Error("unexpected control database maintenance lease");
      }
      assertProjectMaintenanceLease(lease, path.dirname(dbPath), "orchestration");
    } else if (mode === "retirement-cutover" || mode === "run-expiration") {
      throw new Error("control maintenance requires an exclusive project lease");
    } else if (dbPath !== ":memory:")
      resources.use(acquireCanonicalStoreAccess(path.dirname(dbPath)));
    this.maxRetainedRuns = options.maxRetainedRuns ?? 500;
    const databaseExists = dbPath !== ":memory:" && pathExistsNoFollow(dbPath);
    if (mode === "provision" || mode === "migration-target") {
      if (dbPath !== ":memory:") {
        provisionOwnerDirectory(path.dirname(dbPath));
        if (databaseExists) assertOwnerFile(dbPath, "Penny orchestration database");
      }
    } else {
      if (dbPath === ":memory:") {
        throw new Error("ordinary runtime cannot open an in-memory orchestration database");
      }
      assertOwnerDirectory(path.dirname(dbPath), "Penny orchestration directory");
      assertOwnerFile(dbPath, "Penny orchestration database");
      if (options.projectId === undefined) {
        throw new Error("opening an existing orchestration database requires its Penny project ID");
      }
    }
    const { DatabaseSync } = sqliteModule();
    this.db =
      mode === "verify" || mode === "upgrade-inspect"
        ? openReadOnlySqliteDatabase(dbPath, "Penny orchestration database", DatabaseSync)
        : new DatabaseSync(dbPath);
    resources.adopt(this.db, (db) => db.close());
    if (mode !== "verify" && mode !== "upgrade-inspect") {
      // Connection-local settings do not alter retained database bytes. WAL is deliberately delayed
      // until migrate() has accepted the source version/fingerprint, so rejected state is untouched.
      this.db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
    }
    if (mode === "retirement-cutover") {
      beginColdSqliteCutover(this.db);
      resources.defer(() => finishColdSqliteCutover(this.db));
    }
    if (mode === "provision" || mode === "migration-target") {
      // A bound v10+ store must be checked before any DDL or persistent journal-mode change; a
      // caller cannot relabel it by a provision attempt. A retained v10 source with no metadata
      // is an explicitly supported pre-binding migration case, so it is bound only after its
      // accepted schema upgrade. v9 predates the binding table entirely.
      const retainedVersion = databaseExists ? this.userVersion() : undefined;
      if (
        retainedVersion !== undefined &&
        retainedVersion >= 10 &&
        retainedVersion <= ORCHESTRATION_DATABASE_SCHEMA_VERSION &&
        options.projectId !== undefined
      ) {
        const binding = this.db
          .prepare(
            "SELECT project_id, state_layout_version FROM store_metadata WHERE singleton = 1"
          )
          .get();
        if (
          binding !== undefined ||
          (retainedVersion === ORCHESTRATION_DATABASE_SCHEMA_VERSION && mode !== "migration-target")
        ) {
          this.assertProjectBinding(options.projectId, binding);
        }
      }
      this.migrate(databaseExists);
      if (options.projectId !== undefined) this.ensureProjectBinding(options.projectId);
      if (dbPath !== ":memory:") {
        this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;");
      }
      if (dbPath !== ":memory:" && options.projectId !== undefined) {
        this.assertExistingSchema(options.projectId);
      }
    } else if (mode === "upgrade" || mode === "upgrade-inspect") {
      this.assertUpgradeableSchema(options.projectId);
    } else {
      this.assertExistingSchema(options.projectId, mode === "retirement-cutover");
    }
    if (
      (mode === "provision" || mode === "migration-target") &&
      !databaseExists &&
      dbPath !== ":memory:"
    ) {
      for (const suffix of ["", "-wal", "-shm"]) {
        const databaseFile = `${dbPath}${suffix}`;
        if (existsSync(databaseFile)) {
          chmodSync(databaseFile, 0o600);
        }
      }
    }
    this.resources = resources.move();
  }

  /** Bind the current trusted project root used to rehydrate path-free KB rows. */
  bindHistoricalProjectRoot(projectRoot: string): void {
    const resolved = path.resolve(projectRoot);
    if (this.historicalProjectRoot !== undefined && this.historicalProjectRoot !== resolved) {
      throw new CheckpointIdentityError("KB runtime project root changed for this control DB");
    }
    this.historicalProjectRoot = resolved;
  }

  private migrate(databaseExists: boolean): void {
    const existingVersion = this.userVersion();
    if (existingVersion > ORCHESTRATION_DATABASE_SCHEMA_VERSION) {
      throw new Error(`orchestration schema ${existingVersion} is newer than supported`);
    }
    if (databaseExists && existingVersion === 0) {
      throw new Error(
        "orchestration schema 0 is not a recognized retained-state version; use an absent database for fresh initialization"
      );
    }
    if (databaseExists && existingVersion === ORCHESTRATION_DATABASE_SCHEMA_VERSION) {
      this.assertMigrationSourceFingerprint(
        existingVersion,
        Checkpointer.currentSchemaFingerprint()
      );
    }
    if (databaseExists && existingVersion > 0 && existingVersion < 9) {
      throw new Error(
        `orchestration schema ${existingVersion} is not an approved retained-state migration source`
      );
    }
    if (
      databaseExists &&
      (existingVersion === 9 ||
        existingVersion === 10 ||
        existingVersion === 11 ||
        existingVersion === 12 ||
        existingVersion === 13)
    ) {
      this.assertMigrationSourceFingerprint(
        existingVersion,
        this.expectedLegacySchemaFingerprint(existingVersion)
      );
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        run_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        playbook TEXT NOT NULL,
        engine_owner TEXT NOT NULL CHECK(engine_owner = 'typescript'),
        schema_version INTEGER NOT NULL CHECK(schema_version = 2),
        status TEXT NOT NULL,
        state_id TEXT NOT NULL,
        context_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY(run_id, sequence)
      );
      CREATE TABLE IF NOT EXISTS receipts (
        receipt_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
        state_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        agent TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        worker_id TEXT NOT NULL,
        output_digest TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(run_id, state_id, branch_id, attempt)
      );
      CREATE TABLE IF NOT EXISTS gates (
        run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
        gate_id TEXT NOT NULL,
        state_id TEXT NOT NULL,
        challenge TEXT NOT NULL,
        payload_digest TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending', 'answered')),
        response_digest TEXT,
        response_json TEXT,
        created_at TEXT NOT NULL,
        answered_at TEXT,
        PRIMARY KEY(run_id, gate_id)
      );
      CREATE INDEX IF NOT EXISTS idx_runs_session_playbook
        ON runs(session_id, playbook, status);
      CREATE INDEX IF NOT EXISTS idx_receipts_run_state
        ON receipts(run_id, state_id, branch_id);
    `);
    if (this.userVersion() < 3) {
      this.migrateV3();
    }
    if (this.userVersion() < 4) {
      this.migrateV4();
    }
    if (this.userVersion() < 5) {
      this.migrateV5();
    }
    if (this.userVersion() < 6) {
      this.migrateV6();
    }
    if (this.userVersion() < 7) {
      this.migrateV7();
    }
    if (this.userVersion() < 8) {
      this.migrateV8();
    }
    if (this.userVersion() < 9) {
      this.migrateV9();
    }
    if (this.userVersion() < 10) {
      this.migrateV10();
    }
    if (this.userVersion() < 11) {
      this.migrateV11();
    }
    if (this.userVersion() < 12) {
      this.migrateV12();
    }
    if (this.userVersion() < 13) {
      this.migrateV13();
    }
    if (this.userVersion() < 14) {
      this.migrateV14();
    }
  }

  private assertMigrationSourceFingerprint(version: number, expected: string): void {
    const actual = this.schemaFingerprint();
    if (actual !== expected) {
      throw new Error(
        `orchestration schema ${version} fingerprint is incompatible with the explicit migration path (${actual} != ${expected})`
      );
    }
  }

  private expectedLegacySchemaFingerprint(version: 9 | 10 | 11 | 12 | 13): string {
    using expected = Checkpointer.provision(":memory:");
    expected.db.exec("DROP TABLE artifact_terminal_writes; DROP TABLE artifact_protection_roots;");
    if (version === 13) {
      expected.db.exec("PRAGMA user_version=13;");
      return expected.schemaFingerprint();
    }
    expected.db.exec("DROP TABLE host_operation_calls;");
    if (version === 12) {
      expected.db.exec("PRAGMA user_version=12;");
      return expected.schemaFingerprint();
    }
    if (version === 11) {
      expected.db.exec(`
        DROP TABLE child_workflow_calls;
        CREATE TABLE child_workflow_calls (
          call_id TEXT PRIMARY KEY,
          schema_version INTEGER NOT NULL CHECK(schema_version = 1),
          parent_run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
          parent_state_id TEXT NOT NULL,
          parent_visit_sequence INTEGER NOT NULL CHECK(parent_visit_sequence >= 1),
          parent_visit_offset INTEGER NOT NULL CHECK(
            parent_visit_offset >= 0 AND parent_visit_offset <= 31
          ),
          call_key TEXT NOT NULL,
          child_run_id TEXT NOT NULL UNIQUE REFERENCES runs(run_id),
          lifecycle TEXT NOT NULL CHECK(lifecycle IN (
            'reserved','running','waiting_user','paused','terminal_recorded',
            'consumed','failed','cancelled'
          )),
          record_jcs TEXT NOT NULL,
          record_sha256 TEXT NOT NULL CHECK(length(record_sha256) = 64),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(parent_run_id, parent_state_id, call_key),
          CHECK(parent_run_id <> child_run_id)
        );
        CREATE INDEX idx_child_workflow_calls_parent_lifecycle
          ON child_workflow_calls(parent_run_id, lifecycle);
        PRAGMA user_version=11;
      `);
      return expected.schemaFingerprint();
    }
    expected.db.exec("DROP TABLE child_workflow_calls;");
    if (version === 9) expected.db.exec("DROP TABLE store_metadata;");
    expected.db.exec(`PRAGMA user_version=${version};`);
    return expected.schemaFingerprint();
  }

  private userVersion(): number {
    const row = this.db.prepare("PRAGMA user_version").get();
    if (row === undefined) malformedSqliteColumn("SQLite user_version", "user_version");
    return sqliteInteger(row, "user_version", "SQLite user_version");
  }

  /**
   * v3 — §5.6 start-admission custody: the idempotency record and the durable
   * private-input index live in this SAME control database as the run it
   * protects. They carry metadata only (digests, host-allocated relative keys,
   * lifecycle states) — never request bytes — and never a second run identity:
   * the run row remains the single authoritative run record.
   */
  private migrateV3(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS start_admissions (
        run_id TEXT PRIMARY KEY REFERENCES runs(run_id) ON DELETE CASCADE,
        session_id TEXT NOT NULL,
        invocation_id TEXT NOT NULL,
        request_sha256 TEXT NOT NULL,
        action TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        transaction_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('running', 'terminal')),
        terminal_result_id TEXT,
        terminal_result_sha256 TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(session_id, invocation_id)
      );
      CREATE TABLE IF NOT EXISTS private_inputs (
        private_input_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL UNIQUE REFERENCES runs(run_id) ON DELETE CASCADE,
        request_sha256 TEXT NOT NULL,
        storage_key TEXT NOT NULL,
        temporary_storage_key TEXT,
        state TEXT NOT NULL CHECK(state IN ('preparing', 'active', 'terminal', 'discarding', 'discarded')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      PRAGMA user_version=3;
    `);
  }

  /**
   * v4 — G8 §5.1 canonical content-review packet and decision custody.
   * Packet/receipt JCS contains authority metadata only, never artifact bodies.
   * It is co-located with `runs` and `gates` so each DB-side transition is one
   * FULL-synchronous transaction rather than a JSON-file/DB split.
   */
  private migrateV4(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS content_reviews (
        challenge_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
        packet_sha256 TEXT NOT NULL,
        packet_jcs TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN (
          'awaiting', 'approved', 'claimed', 'commit_reserved', 'consumed',
          'refined', 'denied', 'invalidated', 'expired'
        )),
        decision_receipt_jcs TEXT,
        decision_receipt_sha256 TEXT,
        receipt_id TEXT UNIQUE,
        transaction_id TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE(run_id, challenge_id)
      );
      CREATE INDEX IF NOT EXISTS idx_content_reviews_run
        ON content_reviews(run_id, updated_at);
      PRAGMA user_version=4;
    `);
  }

  /**
   * v5 — §5.5–5.6 operation event-group, immutable receipt index, and exact
   * replay plane. The event group is the idempotency owner; the receipt row is
   * preindexed before bytes. These rows intentionally RESTRICT run deletion so
   * audit files can never outlive their authoritative index by retention prune.
   */
  private migrateV5(): void {
    const runColumns = this.db.prepare("PRAGMA table_info(runs)").all();
    if (
      !runColumns.some(
        (column) =>
          sqliteText(column, "name", "runs table metadata") === "last_operation_receipt_id"
      )
    ) {
      this.db.exec("ALTER TABLE runs ADD COLUMN last_operation_receipt_id TEXT");
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS operation_event_groups (
        request_event_group_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(run_id),
        session_id TEXT NOT NULL,
        transaction_id TEXT NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('init','ingest','query','save','lint','promote','resume')),
        source_kind TEXT NOT NULL CHECK(source_kind IN (
          'external_start','external_resume','content_review_decision','promotion_decision','promotion_apply'
        )),
        source_identity_sha256 TEXT NOT NULL,
        event_sequence INTEGER NOT NULL CHECK(event_sequence >= 0),
        state TEXT NOT NULL CHECK(state IN ('reserved','outcome_preparing','committed')),
        receipt_id TEXT UNIQUE,
        replay_result_jcs TEXT,
        replay_result_sha256 TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(source_kind, source_identity_sha256),
        UNIQUE(run_id, request_event_group_id),
        UNIQUE(run_id, event_sequence),
        CHECK(
          (state = 'reserved' AND receipt_id IS NULL AND replay_result_jcs IS NULL AND replay_result_sha256 IS NULL)
          OR
          (state IN ('outcome_preparing','committed') AND receipt_id IS NOT NULL AND replay_result_jcs IS NOT NULL AND replay_result_sha256 IS NOT NULL)
        )
      );
      CREATE TABLE IF NOT EXISTS operation_receipt_index (
        receipt_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(run_id),
        session_id TEXT NOT NULL,
        kb_profile_id TEXT NOT NULL,
        kb_id TEXT,
        action TEXT NOT NULL CHECK(action IN ('init','ingest','query','save','lint','promote','resume')),
        event TEXT NOT NULL CHECK(event IN ('prepared','published','completed','incomplete','failed')),
        transaction_id TEXT NOT NULL,
        request_event_group_id TEXT NOT NULL UNIQUE REFERENCES operation_event_groups(request_event_group_id),
        event_sequence INTEGER NOT NULL CHECK(event_sequence >= 0),
        source_kind TEXT NOT NULL CHECK(source_kind IN (
          'external_start','external_resume','content_review_decision','promotion_decision','promotion_apply'
        )),
        source_identity_sha256 TEXT NOT NULL,
        receipt_jcs TEXT NOT NULL,
        temporary_storage_key TEXT,
        final_storage_key TEXT NOT NULL UNIQUE,
        sha256 TEXT NOT NULL,
        byte_length INTEGER NOT NULL CHECK(byte_length >= 2),
        state TEXT NOT NULL CHECK(state IN ('preparing','staged','published')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(run_id, event_sequence),
        CHECK(
          (state IN ('preparing','staged') AND temporary_storage_key IS NOT NULL)
          OR (state = 'published' AND temporary_storage_key IS NULL)
        )
      );
      CREATE TABLE IF NOT EXISTS terminal_results (
        terminal_result_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL UNIQUE REFERENCES runs(run_id),
        idempotency_transaction_id TEXT NOT NULL,
        operation_receipt_id TEXT NOT NULL UNIQUE REFERENCES operation_receipt_index(receipt_id),
        result_jcs TEXT NOT NULL,
        result_sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_operation_groups_run
        ON operation_event_groups(run_id, event_sequence);
      CREATE INDEX IF NOT EXISTS idx_operation_receipts_run
        ON operation_receipt_index(run_id, event_sequence);
      PRAGMA user_version=5;
    `);
  }

  /**
   * v6 — §5.10 transaction-owned publication evidence. Every candidate and
   * exact file key is durable before publication-file I/O. The selector JCS is
   * retained here so recovery never reconstructs or silently rebases it.
   */
  private migrateV6(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kb_publication_transactions (
        transaction_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(run_id),
        kb_profile_id TEXT NOT NULL,
        kb_id TEXT NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('init','ingest','save')),
        base_generation_id TEXT,
        base_selector_sha256 TEXT,
        candidate_generation_id TEXT NOT NULL UNIQUE,
        staging_root TEXT NOT NULL UNIQUE,
        generation_staging_key TEXT NOT NULL UNIQUE,
        generation_final_key TEXT NOT NULL UNIQUE,
        selector_jcs TEXT,
        selector_sha256 TEXT,
        lifecycle TEXT NOT NULL CHECK(lifecycle IN (
          'planned','staged','immutables_published','generation_published',
          'selector_committed','finalizing','complete','discarding','discarded'
        )),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(run_id, transaction_id),
        CHECK(
          (action = 'init' AND base_generation_id IS NULL AND base_selector_sha256 IS NULL)
          OR
          (action IN ('ingest','save') AND base_generation_id IS NOT NULL AND base_selector_sha256 IS NOT NULL)
        ),
        CHECK(
          (selector_jcs IS NULL AND selector_sha256 IS NULL)
          OR (selector_jcs IS NOT NULL AND selector_sha256 IS NOT NULL)
        )
      );
      CREATE TABLE IF NOT EXISTS kb_publication_files (
        publication_file_id TEXT PRIMARY KEY,
        transaction_id TEXT NOT NULL REFERENCES kb_publication_transactions(transaction_id),
        role TEXT NOT NULL CHECK(role IN (
          'manifest','policy','source_object','source_record','page_markdown','claims',
          'conflict','catalog','index','selector'
        )),
        staging_key TEXT NOT NULL,
        final_key TEXT NOT NULL,
        sha256 TEXT,
        byte_length INTEGER,
        state TEXT NOT NULL CHECK(state IN ('planned','staged','published')),
        UNIQUE(transaction_id, staging_key),
        UNIQUE(transaction_id, final_key),
        CHECK(
          (state = 'planned' AND sha256 IS NULL AND byte_length IS NULL)
          OR (state IN ('staged','published') AND sha256 IS NOT NULL AND byte_length IS NOT NULL)
        )
      );
      CREATE INDEX IF NOT EXISTS idx_kb_publications_run
        ON kb_publication_transactions(run_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_kb_publication_files_transaction
        ON kb_publication_files(transaction_id, role, final_key);
      PRAGMA user_version=6;
    `);
  }

  /**
   * v7 — §5.7 KB child-artifact control boundary. Artifact and phase-result
   * metadata are co-located with the durable run; private artifact bytes remain
   * exclusively under the resolved KB work plane. Exact temp/final keys are
   * frozen before bytes, and one run/state may have only one unfinished artifact
   * of a given kind and one terminating phase result.
   */
  private migrateV7(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kb_run_artifacts (
        artifact_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(run_id),
        state_id TEXT NOT NULL,
        kb_profile_id TEXT NOT NULL,
        artifact_kind TEXT NOT NULL CHECK(artifact_kind IN (
          'claims','page_draft','query_answer','lint_report','verification_report',
          'promotion_plan','promotion_patch'
        )),
        media_type TEXT NOT NULL CHECK(media_type = 'application/json'),
        sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
        byte_length INTEGER NOT NULL CHECK(byte_length >= 2 AND byte_length <= 1048576),
        storage_key TEXT NOT NULL UNIQUE,
        temporary_storage_key TEXT UNIQUE,
        lifecycle TEXT NOT NULL CHECK(lifecycle IN (
          'prepared','staged','sealed','consumed','discarding','discarded'
        )),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK(
          (lifecycle IN ('prepared','discarding') AND temporary_storage_key IS NOT NULL)
          OR (lifecycle IN ('staged','sealed','consumed','discarded') AND temporary_storage_key IS NULL)
        )
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_unfinished_kb_artifact_kind
        ON kb_run_artifacts(run_id,state_id,artifact_kind)
        WHERE lifecycle IN ('prepared','staged');
      CREATE INDEX IF NOT EXISTS idx_kb_run_artifacts_phase
        ON kb_run_artifacts(run_id,state_id,lifecycle,created_at);
      CREATE TABLE IF NOT EXISTS kb_phase_operands (
        run_id TEXT NOT NULL REFERENCES runs(run_id),
        state_id TEXT NOT NULL,
        operands_jcs TEXT NOT NULL,
        operands_sha256 TEXT NOT NULL CHECK(length(operands_sha256) = 64),
        created_at TEXT NOT NULL,
        PRIMARY KEY(run_id,state_id)
      );
      CREATE TABLE IF NOT EXISTS kb_phase_results (
        phase_result_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(run_id),
        state_id TEXT NOT NULL,
        result_jcs TEXT NOT NULL,
        result_sha256 TEXT NOT NULL CHECK(length(result_sha256) = 64),
        artifact_ids_jcs TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(run_id,state_id)
      );
      PRAGMA user_version=7;
    `);
  }

  /**
   * v8 — profile-keyed base-none init exclusion. The row binds the canonical
   * normalized-profile commitment and immutable KB/generation identities while
   * deliberately retaining no absolute root.
   */
  private migrateV8(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kb_init_reservations (
        kb_profile_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(run_id),
        transaction_id TEXT NOT NULL UNIQUE,
        request_sha256 TEXT NOT NULL CHECK(length(request_sha256) = 64),
        profile_commitment_sha256 TEXT NOT NULL CHECK(length(profile_commitment_sha256) = 64),
        kb_id TEXT NOT NULL UNIQUE,
        generation_id TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK(state IN (
          'reserved','selector_committed','finalized','released'
        )),
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_kb_init_reservations_run
        ON kb_init_reservations(run_id,transaction_id);
      PRAGMA user_version=8;
    `);
  }

  /**
   * v9 — compose identity authority and operand lifecycle. The immutable JCS
   * now may contain host-minted page/revision/claim allocations; separate
   * lifecycle columns close that exact operand set in the same transaction as
   * the body-free terminating phase result.
   */
  private migrateV9(): void {
    const columns = this.db.prepare("PRAGMA table_info(kb_phase_operands)").all();
    const names = new Set(
      columns.map((column) => sqliteText(column, "name", "KB phase operands table metadata"))
    );
    if (!names.has("lifecycle")) {
      this.db.exec(
        "ALTER TABLE kb_phase_operands ADD COLUMN lifecycle TEXT NOT NULL DEFAULT 'open' CHECK(lifecycle IN ('open','closed'))"
      );
    }
    if (!names.has("closed_result_sha256")) {
      this.db.exec("ALTER TABLE kb_phase_operands ADD COLUMN closed_result_sha256 TEXT");
    }
    if (!names.has("closed_at")) {
      this.db.exec("ALTER TABLE kb_phase_operands ADD COLUMN closed_at TEXT");
    }
    this.db.exec(`
      UPDATE kb_phase_operands
      SET lifecycle='closed',
          closed_result_sha256=(
            SELECT result_sha256 FROM kb_phase_results r
            WHERE r.run_id=kb_phase_operands.run_id
              AND r.state_id=kb_phase_operands.state_id
          ),
          closed_at=(
            SELECT created_at FROM kb_phase_results r
            WHERE r.run_id=kb_phase_operands.run_id
              AND r.state_id=kb_phase_operands.state_id
          )
      WHERE EXISTS (
        SELECT 1 FROM kb_phase_results r
        WHERE r.run_id=kb_phase_operands.run_id
          AND r.state_id=kb_phase_operands.state_id
      );
      PRAGMA user_version=9;
    `);
  }

  /** v10 — bind one control database to one opaque Penny project partition. */
  private migrateV10(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS store_metadata (
        singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
        project_id TEXT NOT NULL,
        state_layout_version INTEGER NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      PRAGMA user_version=10;
    `);
  }

  /** v11 — exact, additive durable child-call linkage and reservation custody. */
  private migrateV11(transactional = true): void {
    // SQLite transactional DDL makes an interrupted v10→v11 migration leave the exact v10 source
    // intact; the next explicit provision can then retry or fail closed from its source fingerprint.
    const operation = () => {
      this.db.exec(`
        CREATE TABLE child_workflow_calls (
          call_id TEXT PRIMARY KEY,
          schema_version INTEGER NOT NULL CHECK(schema_version = 1),
          parent_run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
          parent_state_id TEXT NOT NULL,
          parent_visit_sequence INTEGER NOT NULL CHECK(parent_visit_sequence >= 1),
          parent_visit_offset INTEGER NOT NULL CHECK(
            parent_visit_offset >= 0 AND parent_visit_offset <= 31
          ),
          call_key TEXT NOT NULL,
          child_run_id TEXT NOT NULL UNIQUE REFERENCES runs(run_id),
          lifecycle TEXT NOT NULL CHECK(lifecycle IN (
            'reserved','running','waiting_user','paused','terminal_recorded',
            'consumed','failed','cancelled'
          )),
          record_jcs TEXT NOT NULL,
          record_sha256 TEXT NOT NULL CHECK(length(record_sha256) = 64),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(parent_run_id, parent_state_id, call_key),
          CHECK(parent_run_id <> child_run_id)
        );
        CREATE INDEX idx_child_workflow_calls_parent_lifecycle
          ON child_workflow_calls(parent_run_id, lifecycle);
        PRAGMA user_version=11;
      `);
    };
    if (transactional) this.transaction(operation);
    else operation();
  }

  /** v12 — lease-bound child calls coexist with byte-exact V1 records. */
  private migrateV12(transactional = true): void {
    const operation = () => {
      this.db.exec(`
        ALTER TABLE child_workflow_calls RENAME TO child_workflow_calls_v11;
        CREATE TABLE child_workflow_calls (
          call_id TEXT PRIMARY KEY,
          schema_version INTEGER NOT NULL CHECK(schema_version IN (1, 2)),
          parent_run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
          parent_state_id TEXT NOT NULL,
          parent_visit_sequence INTEGER NOT NULL CHECK(parent_visit_sequence >= 1),
          parent_visit_offset INTEGER NOT NULL CHECK(
            parent_visit_offset >= 0 AND parent_visit_offset <= 31
          ),
          call_key TEXT NOT NULL,
          child_run_id TEXT NOT NULL UNIQUE REFERENCES runs(run_id),
          lifecycle TEXT NOT NULL CHECK(lifecycle IN (
            'reserved','running','waiting_user','paused','terminal_recorded',
            'consumed','failed','cancelled'
          )),
          record_jcs TEXT NOT NULL,
          record_sha256 TEXT NOT NULL CHECK(length(record_sha256) = 64),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(parent_run_id, parent_state_id, call_key),
          CHECK(parent_run_id <> child_run_id)
        );
        INSERT INTO child_workflow_calls(
          call_id, schema_version, parent_run_id, parent_state_id,
          parent_visit_sequence, parent_visit_offset, call_key, child_run_id,
          lifecycle, record_jcs, record_sha256, created_at, updated_at
        )
        SELECT
          call_id, schema_version, parent_run_id, parent_state_id,
          parent_visit_sequence, parent_visit_offset, call_key, child_run_id,
          lifecycle, record_jcs, record_sha256, created_at, updated_at
        FROM child_workflow_calls_v11;
        DROP TABLE child_workflow_calls_v11;
        CREATE INDEX idx_child_workflow_calls_parent_lifecycle
          ON child_workflow_calls(parent_run_id, lifecycle);
        PRAGMA user_version=12;
      `);
    };
    if (transactional) this.transaction(operation);
    else operation();
  }

  /** v13 — generic asynchronous host-operation journal and exact parent consumption. */
  private migrateV13(transactional = true): void {
    const operation = () => {
      this.db.exec(`
        CREATE TABLE host_operation_calls (
          operation_record_id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
          state_id TEXT NOT NULL,
          attempt INTEGER NOT NULL CHECK(attempt >= 1),
          operation_id TEXT NOT NULL,
          lifecycle TEXT NOT NULL CHECK(lifecycle IN (
            'prepared','lease_acquired','submitting','submitted','fetched','persisting',
            'persisted','verified','terminal','settled','consumed'
          )),
          record_jcs TEXT NOT NULL,
          record_sha256 TEXT NOT NULL CHECK(length(record_sha256) = 64),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(run_id, state_id, attempt, operation_id)
        );
        CREATE INDEX idx_host_operation_calls_run_lifecycle
          ON host_operation_calls(run_id, lifecycle, created_at);
        CREATE UNIQUE INDEX one_unconsumed_host_operation_per_run
          ON host_operation_calls(run_id) WHERE lifecycle <> 'consumed';
        PRAGMA user_version=13;
      `);
    };
    if (transactional) this.transaction(operation);
    else operation();
  }

  /** v14 — record new terminal writes and explicit protection roots without backfilling history. */
  private migrateV14(transactional = true): void {
    const operation = () => {
      // No run FK: count-based checkpoint eviction intentionally retains this minimal record.
      this.db.exec(`
        CREATE TABLE artifact_protection_roots (
          kind TEXT NOT NULL CHECK(kind IN ('direct_run','direct_input','operator_pin')),
          owner_id TEXT NOT NULL,
          subject_id TEXT NOT NULL,
          PRIMARY KEY (kind, owner_id, subject_id)
        ) WITHOUT ROWID;
        CREATE TABLE artifact_terminal_writes (
          run_id TEXT NOT NULL PRIMARY KEY,
          status TEXT NOT NULL CHECK(status IN ('complete','incomplete','error','cancelled')),
          terminal_sha256 TEXT NOT NULL CHECK(
            length(terminal_sha256) = 64 AND terminal_sha256 NOT GLOB '*[^0-9a-f]*'
          ),
          recorded_at TEXT NOT NULL
        );
        PRAGMA user_version=14;
      `);
    };
    if (transactional) this.transaction(operation);
    else operation();
  }

  private assertUpgradeableSchema(projectId: string | undefined): void {
    const version = this.userVersion();
    if (currentControlSchema(version)) {
      this.assertExistingSchema(projectId);
      return;
    }
    if (version !== 10 && version !== 11 && version !== 12 && version !== 13) {
      throw new OrchestrationSchemaCompatibilityError(version);
    }
    const journal = this.db.prepare("PRAGMA journal_mode").get();
    if (journal === undefined) malformedSqliteColumn("orchestration journal mode", "journal_mode");
    if (sqliteText(journal, "journal_mode", "orchestration journal mode").toLowerCase() !== "wal") {
      throw new Error("orchestration database is not configured for WAL mode");
    }
    this.assertMigrationSourceFingerprint(version, this.expectedLegacySchemaFingerprint(version));
    this.assertProjectBinding(projectId);
    assertSqliteHealthy(this.db, "orchestration");
  }

  private async upgradeExistingTransaction(
    projectId: string,
    beforeMutation: (sourceVersion: number) => Promise<void>,
    afterMigrationStep?: (targetVersion: 11 | 12 | 13 | 14) => Promise<void>
  ): Promise<OrchestrationSchemaUpgradeResult> {
    this.db.exec("BEGIN EXCLUSIVE");
    try {
      const sourceVersion = this.userVersion();
      this.assertUpgradeableSchema(projectId);
      if (sourceVersion === ORCHESTRATION_DATABASE_SCHEMA_VERSION) {
        this.db.exec("ROLLBACK");
        return {
          sourceVersion,
          targetVersion: ORCHESTRATION_DATABASE_SCHEMA_VERSION,
          changed: false,
        };
      }
      await beforeMutation(sourceVersion);
      if (sourceVersion < 11) {
        this.migrateV11(false);
        await afterMigrationStep?.(11);
      }
      if (sourceVersion < 12) {
        this.migrateV12(false);
        await afterMigrationStep?.(12);
      }
      if (sourceVersion < 13) {
        this.migrateV13(false);
        await afterMigrationStep?.(13);
      }
      this.migrateV14(false);
      await afterMigrationStep?.(14);
      this.assertExistingSchema(projectId);
      this.db.exec("COMMIT");
      return {
        sourceVersion,
        targetVersion: ORCHESTRATION_DATABASE_SCHEMA_VERSION,
        changed: true,
      };
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Preserve the initiating upgrade error; the caller's post-failure readiness check reports
        // whether the transaction committed despite that failure.
      }
      throw error;
    }
  }

  private assertExistingSchema(projectId: string | undefined, cutover = false): void {
    const journal = this.db.prepare("PRAGMA journal_mode").get();
    if (journal === undefined) malformedSqliteColumn("orchestration journal mode", "journal_mode");
    if (
      sqliteText(journal, "journal_mode", "orchestration journal mode").toLowerCase() !==
      (cutover ? "delete" : "wal")
    ) {
      throw new Error("orchestration database has an unexpected journal mode");
    }
    const version = this.userVersion();
    if (!currentControlSchema(version)) {
      throw new OrchestrationSchemaCompatibilityError(version);
    }
    const tables = new Set(
      this.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => sqliteText(row, "name", "orchestration schema"))
    );
    for (const table of REQUIRED_ORCHESTRATION_TABLES) {
      if (!tables.has(table)) {
        throw new Error(`orchestration database is missing required table '${table}'`);
      }
    }
    for (const [table, requiredColumns] of Object.entries(REQUIRED_ORCHESTRATION_COLUMNS)) {
      const columns = new Set(
        this.db
          .prepare(`PRAGMA table_info(${table})`)
          .all()
          .map((row) => sqliteText(row, "name", `${table} table metadata`))
      );
      for (const column of requiredColumns) {
        if (!columns.has(column)) {
          throw new Error(
            `orchestration database table '${table}' is missing required column '${column}'`
          );
        }
      }
    }
    if (this.schemaFingerprint() !== Checkpointer.currentSchemaFingerprint()) {
      throw new Error(
        "orchestration database schema does not match the current canonical definition"
      );
    }
    assertSqliteHealthy(this.db, "orchestration");
    this.assertProjectBinding(projectId);
    const callIds = this.db
      .prepare("SELECT call_id FROM child_workflow_calls ORDER BY call_id")
      .all()
      .map((row) => sqliteText(row, "call_id", "stored child-workflow call index"));
    for (const callId of callIds) this.childWorkflowCall(callId);
    const operationRecordIds = this.db
      .prepare("SELECT operation_record_id FROM host_operation_calls ORDER BY operation_record_id")
      .all()
      .map((row) => sqliteText(row, "operation_record_id", "stored host-operation call index"));
    for (const operationRecordId of operationRecordIds) {
      this.hostOperationCall(operationRecordId);
    }
  }

  private schemaFingerprint(): string {
    const objects = this.db
      .prepare(
        "SELECT type, name, tbl_name, sql FROM sqlite_master " +
          "WHERE type IN ('table', 'index', 'trigger') AND sql IS NOT NULL ORDER BY type, name"
      )
      .all();
    const normalized = objects.map((row) => ({
      type: sqliteText(row, "type", "orchestration schema object"),
      name: sqliteText(row, "name", "orchestration schema object"),
      table: sqliteText(row, "tbl_name", "orchestration schema object"),
      sql: sqliteText(row, "sql", "orchestration schema object").replace(/\s+/gu, " ").trim(),
    }));
    return sha256(canonicalJson(normalized));
  }

  private static currentSchemaFingerprint(): string {
    if (Checkpointer.expectedSchemaFingerprint !== undefined) {
      return Checkpointer.expectedSchemaFingerprint;
    }
    using expected = Checkpointer.provision(":memory:", undefined, {
      projectId: `prj_${"0".repeat(32)}`,
    });
    const fingerprint = expected.schemaFingerprint();
    Checkpointer.expectedSchemaFingerprint = fingerprint;
    return fingerprint;
  }

  private ensureProjectBinding(projectId: string): void {
    if (!PROJECT_ID_PATTERN.test(projectId)) throw new Error("project ID is not canonical");
    const row = this.db
      .prepare("SELECT project_id, state_layout_version FROM store_metadata WHERE singleton = 1")
      .get();
    if (row === undefined) {
      this.db
        .prepare(
          "INSERT INTO store_metadata(singleton, project_id, state_layout_version, created_at) " +
            "VALUES(1, ?, ?, ?)"
        )
        .run(projectId, PENNY_STATE_LAYOUT_VERSION, new Date().toISOString());
      return;
    }
    this.assertProjectBinding(projectId, row);
  }

  private assertProjectBinding(projectId: string | undefined, stored?: SqliteRow): void {
    if (projectId === undefined || !PROJECT_ID_PATTERN.test(projectId)) {
      throw new Error("project ID is not canonical");
    }
    const storedValue =
      stored ??
      this.db
        .prepare("SELECT project_id, state_layout_version FROM store_metadata WHERE singleton = 1")
        .get();
    if (storedValue === undefined) {
      throw new Error("orchestration database project binding is absent");
    }
    if (sqliteText(storedValue, "project_id", "orchestration store metadata") !== projectId) {
      throw new Error("orchestration database belongs to another Penny project");
    }
    if (
      sqliteInteger(storedValue, "state_layout_version", "orchestration store metadata") !==
      PENNY_STATE_LAYOUT_VERSION
    ) {
      throw new Error("orchestration database has an unsupported state layout version");
    }
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private assertCompletionPayloadUnforgeable(payload: Record<string, JsonValue>): void {
    for (const key of Object.keys(payload)) {
      if (RESERVED_COMPLETION_EVENT_KEYS.has(key)) {
        throw new CheckpointIdentityError(`caller payload cannot set reserved key '${key}'`);
      }
    }
  }

  private nextEventSequence(runId: string): number {
    const row = this.db
      .prepare(
        "SELECT COALESCE(MAX(sequence), 0) + 1 AS next_sequence FROM events WHERE run_id = ?"
      )
      .get(runId);
    if (row === undefined) malformedSqliteColumn("next checkpoint event", "next_sequence");
    return sqliteInteger(row, "next_sequence", "next checkpoint event");
  }

  stateVisits(runId: string): StateVisitRef[] {
    const refs: StateVisitRef[] = [];
    // Progress/liveness events carry no visit evidence. Filter them in SQLite rather than
    // hydrating the entire event history. Invalid JSON and non-object payloads still reach
    // the ordinary validator, as do invalid SQLite column types. A malformed relevant
    // field (including null) must never vanish. SQLite accepts overflowed JSON numbers
    // that JavaScript decodes as Infinity; route those through the canonical validator too.
    const rows = this.db
      .prepare(
        `SELECT sequence, event_type, payload_json, created_at FROM events WHERE run_id = ? AND (
           typeof(sequence) <> 'integer' OR sequence NOT BETWEEN ? AND ? OR
           typeof(event_type) <> 'text' OR typeof(created_at) <> 'text' OR
           typeof(payload_json) <> 'text' OR
           CASE WHEN json_valid(payload_json) THEN
             json_type(payload_json) <> 'object' OR
             json_type(payload_json, '$.state_visits_v1') IS NOT NULL OR
             EXISTS (
               SELECT 1 FROM json_tree(payload_json)
               WHERE type IN ('integer', 'real') AND atom NOT BETWEEN ? AND ?
             )
           ELSE 1 END
         ) ORDER BY sequence`
      )
      .all(
        runId,
        -Number.MAX_SAFE_INTEGER,
        Number.MAX_SAFE_INTEGER,
        -Number.MAX_VALUE,
        Number.MAX_VALUE
      );
    for (const row of rows) {
      const event = {
        sequence: sqliteInteger(row, "sequence", "stored checkpoint event"),
        eventType: sqliteText(row, "event_type", "stored checkpoint event"),
        payload: validateContract(
          CheckpointEventPayloadSchema,
          JSON.parse(sqliteText(row, "payload_json", "stored checkpoint event")),
          "stored checkpoint event payload"
        ),
        createdAt: sqliteText(row, "created_at", "stored checkpoint event"),
      };
      const raw = event.payload.state_visits_v1;
      if (raw === undefined) continue;
      if (!Array.isArray(raw) || raw.length > 32) {
        throw new CheckpointIdentityError("stored state-visit metadata is malformed");
      }
      raw.forEach((value, offset) => {
        let visit: StateVisit;
        try {
          visit = validateContract(StateVisitSchema, value, "stored state visit");
        } catch {
          throw new CheckpointIdentityError("stored state-visit metadata is malformed");
        }
        refs.push({
          event_sequence: event.sequence,
          offset,
          state_id: visit.state_id,
          source: visit.source,
        });
      });
    }
    return refs;
  }

  /** Any reserved event field proves that the run has crossed the completion-admission boundary. */
  hasCompletionProtocolMetadata(runId: string): boolean {
    return this.events(runId).some((event) =>
      [...RESERVED_COMPLETION_EVENT_KEYS].some((key) => Object.hasOwn(event.payload, key))
    );
  }

  /** Durable visits plus the exact journal that will enter the next ordinary event. */
  completionStateVisits(context: RunContext): StateVisitRef[] {
    const durable = this.stateVisits(context.identity.run_id);
    const pending = context.pendingStateVisits();
    const sequence = this.nextEventSequence(context.identity.run_id);
    return [
      ...durable,
      ...pending.map((visit, offset) => ({
        event_sequence: sequence,
        offset,
        state_id: visit.state_id,
        source: visit.source,
      })),
    ];
  }

  completionAdmission(runId: string): CompletionAdmissionEnvelope | undefined {
    const found: CompletionAdmissionEnvelope[] = [];
    for (const event of this.events(runId)) {
      const raw = event.payload.completion_admission_v1;
      if (raw === undefined) continue;
      try {
        found.push(
          validateContract(CompletionAdmissionEnvelopeSchema, raw, "stored completion admission")
        );
      } catch {
        throw new CheckpointIdentityError("stored completion-admission envelope is malformed");
      }
    }
    if (found.length > 1) {
      throw new CheckpointIdentityError("run has duplicate completion-admission envelopes");
    }
    return found[0];
  }

  completionRefusal(runId: string): CompletionRefusalEvidence | undefined {
    const found: CompletionRefusalEvidence[] = [];
    for (const event of this.events(runId)) {
      const raw = event.payload.completion_refusal_v1;
      if (raw === undefined) continue;
      try {
        found.push(
          validateContract(CompletionRefusalEvidenceSchema, raw, "stored completion refusal")
        );
      } catch {
        throw new CheckpointIdentityError("stored completion-refusal evidence is malformed");
      }
    }
    if (found.length > 1) {
      throw new CheckpointIdentityError("run has duplicate completion-refusal records");
    }
    return found[0];
  }

  private validateAdmissionEnvelope(envelope: CompletionAdmissionEnvelope): void {
    validateContract(CompletionAdmissionEnvelopeSchema, envelope, "completion-admission envelope");
    const { terminal_envelope_id: _id, ...body } = envelope;
    if (`tenv_${sha256(canonicalJson(body))}` !== envelope.terminal_envelope_id) {
      throw new CheckpointIdentityError("completion-admission envelope ID is invalid");
    }
  }

  private checkpointPayload(
    context: RunContext,
    payload: Record<string, JsonValue>
  ): Record<string, JsonValue> {
    this.assertCompletionPayloadUnforgeable(payload);
    const visits = context.pendingStateVisits();
    const admission = context.pendingCompletionAdmission();
    const refusal = context.pendingCompletionRefusal();
    if (admission !== null && refusal !== null) {
      throw new CheckpointIdentityError("checkpoint cannot admit and refuse the same terminal");
    }
    if (visits.length > 32) {
      throw new CheckpointIdentityError("one checkpoint event cannot append more than 32 visits");
    }
    for (const visit of visits) validateContract(StateVisitSchema, visit, "state visit");
    if (admission !== null) this.validateAdmissionEnvelope(admission);
    if (refusal !== null) {
      validateContract(CompletionRefusalEvidenceSchema, refusal, "completion refusal");
    }
    return {
      ...payload,
      ...(visits.length > 0 ? { state_visits_v1: [...visits] } : {}),
      ...(admission !== null ? { completion_admission_v1: admission } : {}),
      ...(refusal !== null ? { completion_refusal_v1: refusal } : {}),
    };
  }

  private assertNewRunCompletionProtocol(context: RunContext): void {
    if (context.completionProtocolVersion !== 1) {
      throw new CheckpointIdentityError("new run lacks completion protocol version 1");
    }
  }

  private assertUnusedArtifactRunId(runId: string, direct = false): void {
    if (!direct && DIRECT_ARTIFACT_RUN_ID.test(runId))
      throw new CheckpointIdentityError(
        "workflow run ID uses the reserved direct handoff namespace"
      );
    if (
      this.db.prepare("SELECT 1 FROM artifact_terminal_writes WHERE run_id = ?").get(runId) !==
      undefined
    ) {
      throw new CheckpointIdentityError("cannot reuse a run ID with recorded terminal evidence");
    }
  }

  private validatePositiveTerminalWrite(context: RunContext): void {
    const terminal = context.terminalDirective;
    const positiveRunState = context.status === "complete" && context.met === true;
    const positiveTerminal =
      terminal?.action === "complete" && terminal.status === "complete" && terminal.met === true;
    if (!positiveRunState && !positiveTerminal) return;
    if (
      !positiveRunState ||
      terminal?.action !== "complete" ||
      terminal.status !== "complete" ||
      terminal.met !== true
    ) {
      throw new CheckpointIdentityError("positive run state lacks matching completion admission");
    }

    const envelope = context.pendingCompletionAdmission();
    const row = this.selectRun(context.identity.run_id);
    if (row !== undefined && envelope === null) {
      const priorContext = this.contextFromRunRow(row);
      const prior = priorContext.terminalDirective;
      if (
        priorContext.completionProtocolVersion === undefined &&
        context.completionProtocolVersion === undefined &&
        prior?.action === "complete" &&
        canonicalJson(prior) === canonicalJson(terminal) &&
        !this.hasCompletionProtocolMetadata(context.identity.run_id)
      ) {
        // Only an exact positive whose durable context predates protocol v1 is legacy replay.
        return;
      }
    }
    if (envelope === null) {
      throw new CheckpointIdentityError("new positive terminal lacks completion admission");
    }
    this.validateAdmissionEnvelope(envelope);
    const visits = this.completionStateVisits(context);
    if (
      envelope.run_id !== context.identity.run_id ||
      envelope.terminal_digest !== sha256(canonicalJson(terminal)) ||
      canonicalJson(envelope.state_visit_refs) !== canonicalJson(visits) ||
      envelope.origin_state !== visits.at(-1)?.state_id ||
      envelope.unresolved_count !== terminal.unresolved.length
    ) {
      throw new CheckpointIdentityError("positive terminal completion admission is not exact");
    }
    if (envelope.latest_product.selector === "terminal_result") {
      const digest = sha256(canonicalJson(terminal.result));
      if (
        envelope.latest_product.sha256 !== digest ||
        envelope.latest_product.product_id !== `prod_${digest}`
      ) {
        throw new CheckpointIdentityError("terminal-result completion product is not exact");
      }
    } else {
      const artifact = terminal.artifacts.find(
        (candidate) => candidate.artifact_id === envelope.latest_product.product_id
      );
      const selected = context.selectedArtifacts.find(
        (candidate) => candidate.artifact_id === envelope.latest_product.product_id
      );
      const highestVersion = Math.max(
        ...context.selectedArtifacts
          .filter(
            (candidate) =>
              candidate.run_id === context.identity.run_id &&
              candidate.operation_id === artifact?.operation_id
          )
          .map((candidate) => candidate.version)
      );
      if (
        artifact === undefined ||
        artifact.run_id !== context.identity.run_id ||
        selected === undefined ||
        canonicalJson(artifact) !== canonicalJson(selected) ||
        artifact.content_digest !== envelope.latest_product.sha256 ||
        artifact.version !== highestVersion
      ) {
        throw new CheckpointIdentityError("terminal-artifact completion product is not exact");
      }
    }
    if (
      envelope.evidence_refs.some(
        (ref) => !this.completionEvidenceRefExists(ref, context.identity.run_id)
      )
    ) {
      throw new CheckpointIdentityError("completion admission references absent evidence");
    }
  }

  completionEvidenceRefExists(ref: CompletionEvidenceRef, runId: string): boolean {
    try {
      validateContract(CompletionEvidenceRefSchema, ref, "completion evidence ref");
      if (ref.kind === "execution_receipt") {
        const row = this.db
          .prepare("SELECT result_json FROM receipts WHERE receipt_id = ? AND run_id = ?")
          .get(ref.reference_id, runId);
        return (
          row !== undefined &&
          ref.sha256 === sha256(sqliteText(row, "result_json", "completion execution receipt"))
        );
      }
      if (ref.kind === "kb_artifact") {
        const artifact = this.kbArtifact(ref.reference_id);
        return artifact?.run_id === runId && artifact.sha256 === ref.sha256;
      }
      if (ref.kind === "kb_phase_result") {
        const row = this.db
          .prepare(
            "SELECT result_sha256 FROM kb_phase_results WHERE phase_result_id = ? AND run_id = ?"
          )
          .get(ref.reference_id, runId);
        return (
          row !== undefined &&
          sqliteText(row, "result_sha256", "completion KB phase result") === ref.sha256
        );
      }
      if (ref.kind === "kb_publication") {
        const publication = this.kbPublication(ref.reference_id);
        return publication?.selector_sha256 === ref.sha256;
      }
      if (ref.kind === "content_review") {
        const review = this.contentReviewForRun(runId);
        return (
          review?.challenge_id === ref.reference_id && review.decision_receipt_sha256 === ref.sha256
        );
      }
      if (ref.kind === "promotion_approval") {
        const approval = this.promotionApprovalBinding(runId);
        return approval?.receipt_id === ref.reference_id && approval.receipt_sha256 === ref.sha256;
      }
      return false;
    } catch {
      return false;
    }
  }

  childWorkflowCall(callId: string): ChildWorkflowCallRecord | undefined {
    const row = this.db.prepare("SELECT * FROM child_workflow_calls WHERE call_id = ?").get(callId);
    if (row === undefined) return undefined;
    let record: ChildWorkflowCallRecord;
    try {
      record = decodeStoredChildWorkflowCallRow(childWorkflowCallRow(row));
    } catch (error) {
      throw new CheckpointIdentityError(
        `stored child-workflow call '${callId}' is malformed: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    this.assertChildWorkflowCallLinkage(record);
    return record;
  }

  childWorkflowCallForChild(childRunId: string): ChildWorkflowCallRecord | undefined {
    const row = this.db
      .prepare("SELECT call_id FROM child_workflow_calls WHERE child_run_id = ?")
      .get(childRunId);
    return row === undefined
      ? undefined
      : this.childWorkflowCall(sqliteText(row, "call_id", "child call lookup"));
  }

  childWorkflowCallForParent(
    parentRunId: string,
    parentStateId: string,
    callKey: string
  ): ChildWorkflowCallRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT call_id FROM child_workflow_calls
         WHERE parent_run_id = ? AND parent_state_id = ? AND call_key = ?`
      )
      .get(parentRunId, parentStateId, callKey);
    if (row === undefined) return undefined;
    return requiredCheckpointValue(
      this.childWorkflowCall(sqliteText(row, "call_id", "stored child-workflow call lookup")),
      "indexed child-workflow call"
    );
  }

  /**
   * One control-store transaction suspends the exact parent directive, creates the ordinary child
   * run/initial event, and inserts one immutable reservation. It re-verifies artifact custody
   * before the transaction so public storage callers cannot bypass artifact-first ordering. This
   * method performs no dispatch or external work.
   */
  reserveChildWorkflowCall(input: ReserveChildWorkflowCallInput): ReserveChildWorkflowCallOutcome {
    let encoded: ReturnType<typeof encodeChildWorkflowCallRecord>;
    try {
      encoded = encodeChildWorkflowCallRecord(input.record);
    } catch (error) {
      throw new ChildWorkflowCallConflictError(
        `child-workflow reservation is invalid: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    const requested = verifyChildWorkflowArtifactCustody(
      input.custody,
      this.projectIdForChildWorkflowCall(),
      encoded.record
    );
    if (
      requested.lifecycle !== "reserved" ||
      requested.created_at !== requested.updated_at ||
      requested.terminal_action !== null ||
      requested.terminal_sha256 !== null ||
      requested.output_artifact !== null ||
      requested.usage !== null
    ) {
      throw new ChildWorkflowCallConflictError(
        "a new child-workflow reservation must be an initial reserved record"
      );
    }
    this.assertInitialChildWorkflowContext(input.childContext, requested);
    if (requested.schema_version === 2 && input.admission === undefined) {
      throw new ChildWorkflowCallConflictError(
        "lease-bound child-workflow reservation requires atomic capacity admission"
      );
    }
    if (
      input.admission !== undefined &&
      Object.values(input.admission).some(
        (limit) => !Number.isSafeInteger(limit) || limit < 1 || limit > 64
      )
    ) {
      throw new ChildWorkflowCallConflictError("child-workflow capacity admission is invalid");
    }

    const outcome = this.transaction((): ReserveChildWorkflowCallOutcome => {
      const existing = this.childWorkflowCallForParent(
        requested.parent_identity.run_id,
        requested.parent_state_id,
        requested.call_key
      );
      if (existing !== undefined) {
        if (childWorkflowCallImmutableJcs(existing) !== childWorkflowCallImmutableJcs(requested)) {
          throw new ChildWorkflowCallConflictError(
            "child-workflow logical call was already reserved with different immutable operands"
          );
        }
        const parent = this.contextForChildWorkflowCall(existing.parent_identity.run_id);
        if (
          existing.lifecycle !== "consumed" &&
          canonicalJson(parent.pendingDirective) !== canonicalJson(existing.directive) &&
          !(existing.lifecycle === "waiting_user" && this.exactProjectedChildGate(existing, parent))
        ) {
          throw new CheckpointIdentityError(
            "adopted child-workflow call is not the parent's exact pending directive"
          );
        }
        return { kind: "adopted", record: existing };
      }
      if (this.childWorkflowCall(requested.call_id) !== undefined) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow call ID is already bound to another logical call"
        );
      }
      if (input.admission !== undefined) {
        const parentCounts = this.db
          .prepare(
            `SELECT
               COUNT(*) AS calls,
               COALESCE(SUM(CASE WHEN lifecycle IN ('reserved','running','waiting_user','paused') THEN 1 ELSE 0 END), 0) AS active
             FROM child_workflow_calls WHERE parent_run_id = ?`
          )
          .get(requested.parent_identity.run_id);
        if (parentCounts === undefined) malformedSqliteColumn("child capacity", "calls");
        const parentCalls = sqliteInteger(parentCounts, "calls", "child parent call capacity");
        const parentActive = sqliteInteger(parentCounts, "active", "child parent active capacity");
        const projectActive = this.activeChildWorkflowCallCount();
        if (parentCalls >= input.admission.max_calls) {
          throw new ChildWorkflowCallConflictError("child workflow parent exhausted call capacity");
        }
        if (parentActive >= input.admission.max_active_children) {
          throw new ChildWorkflowCallConflictError(
            "child workflow parent exhausted active capacity"
          );
        }
        if (projectActive >= input.admission.project_concurrency_limit) {
          throw new ChildWorkflowCallConflictError("child workflow project capacity is exhausted");
        }
      }
      if (this.selectRun(requested.child_identity.run_id) !== undefined) {
        throw new CheckpointIdentityError(
          "deterministic child run exists without its matching child-workflow call"
        );
      }

      this.assertUnusedArtifactRunId(requested.child_identity.run_id);
      const parent = this.contextForChildWorkflowCall(requested.parent_identity.run_id);
      this.assertIdentity(requested.parent_identity, parent.identity);
      if (parent.status !== "running" || parent.stateId !== requested.parent_state_id) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow parent is not running at the reserved state"
        );
      }
      if (
        parent.pendingDirective !== null &&
        canonicalJson(parent.pendingDirective) !== canonicalJson(requested.directive)
      ) {
        throw new CheckpointIdentityError(
          "parent already has pending work without the exact child-workflow directive"
        );
      }
      if (
        input.childContext.projectRoot !== parent.projectRoot ||
        input.childContext.trustProfile !== parent.trustProfile
      ) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow initial context does not share the parent project/trust boundary"
        );
      }
      this.assertRegistrationDigest(
        parent,
        requested.parent_registration_sha256,
        "parent child-workflow registration"
      );
      if (
        !this.stateVisits(parent.identity.run_id).some(
          (visit) =>
            visit.event_sequence === requested.parent_visit_sequence &&
            visit.offset === requested.parent_visit_offset &&
            visit.state_id === requested.parent_state_id
        )
      ) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow reservation does not name an exact durable parent visit"
        );
      }
      if (this.projectIdForChildWorkflowCall() !== requested.policy_binding.project_id) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow policy project does not match the control-store project"
        );
      }

      parent.pendingDirective = structuredClone(requested.directive);
      this.updateRun(parent);
      const timestamp = requested.created_at;
      this.db
        .prepare(
          `INSERT INTO runs(
            run_id, session_id, playbook, engine_owner, schema_version,
            status, state_id, context_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.childContext.identity.run_id,
          input.childContext.identity.session_id,
          input.childContext.identity.playbook,
          input.childContext.identity.engine_owner,
          input.childContext.identity.schema_version,
          input.childContext.status,
          input.childContext.stateId,
          this.durableContextJson(input.childContext),
          timestamp,
          timestamp
        );
      this.db
        .prepare(
          `INSERT INTO child_workflow_calls(
            call_id, schema_version, parent_run_id, parent_state_id,
            parent_visit_sequence, parent_visit_offset, call_key, child_run_id,
            lifecycle, record_jcs, record_sha256, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          requested.call_id,
          requested.schema_version,
          requested.parent_identity.run_id,
          requested.parent_state_id,
          requested.parent_visit_sequence,
          requested.parent_visit_offset,
          requested.call_key,
          requested.child_identity.run_id,
          requested.lifecycle,
          encoded.record_jcs,
          encoded.record_sha256,
          requested.created_at,
          requested.updated_at
        );
      this.insertEvent(
        parent.identity.run_id,
        "child_workflow_reserved",
        this.checkpointPayload(parent, {
          call_id: requested.call_id,
          child_run_id: requested.child_identity.run_id,
          directive_sha256: requested.directive_sha256,
          request_ref_sha256: requested.request_ref_sha256,
          input_refs_sha256: requested.input_refs_sha256,
          expected_output_sha256: requested.expected_output_sha256,
          policy_sha256: requested.policy_sha256,
        }),
        timestamp
      );
      this.insertEvent(
        input.childContext.identity.run_id,
        "child_workflow_run_created",
        this.checkpointPayload(input.childContext, {
          call_id: requested.call_id,
          parent_run_id: requested.parent_identity.run_id,
          parent_state_id: requested.parent_state_id,
        }),
        timestamp
      );

      const stored = requiredCheckpointValue(
        this.childWorkflowCall(requested.call_id),
        "created child-workflow call"
      );
      const storedParent = this.contextForChildWorkflowCall(requested.parent_identity.run_id);
      const storedChild = this.contextForChildWorkflowCall(requested.child_identity.run_id);
      if (
        canonicalJson(stored) !== encoded.record_jcs ||
        canonicalJson(storedParent.pendingDirective) !== canonicalJson(requested.directive) ||
        canonicalJson(storedChild.snapshot()) !== canonicalJson(input.childContext.snapshot())
      ) {
        throw new CheckpointIdentityError(
          "child-workflow reservation projections did not round-trip exactly"
        );
      }
      return { kind: "created", record: stored };
    });
    if (outcome.kind === "created") input.childContext.markCheckpointEvidencePersisted();
    return outcome;
  }

  /** Exact lifecycle compare-and-set for non-consumption changes; consumption has its own atomic owner method. */
  transitionChildWorkflowCall(input: TransitionChildWorkflowCallInput): ChildWorkflowCallRecord {
    let encoded: ReturnType<typeof encodeChildWorkflowCallRecord>;
    try {
      encoded = encodeChildWorkflowCallRecord(input.next);
    } catch (error) {
      throw new ChildWorkflowCallConflictError(
        `child-workflow lifecycle record is invalid: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    const next = verifyChildWorkflowArtifactCustody(
      input.custody,
      this.projectIdForChildWorkflowCall(),
      encoded.record
    );
    encoded = encodeChildWorkflowCallRecord(next);
    if (encoded.record.call_id !== input.call_id) {
      throw new ChildWorkflowCallConflictError("child-workflow lifecycle call ID changed");
    }
    if (encoded.record.lifecycle === "consumed") {
      throw new ChildWorkflowCallConflictError(
        "child-workflow consumption requires Checkpointer.consumeChildWorkflowCall"
      );
    }
    return this.transaction(() => {
      const current = requiredCheckpointValue(
        this.childWorkflowCall(input.call_id),
        "child-workflow lifecycle call"
      );
      if (current.lifecycle !== input.from) {
        throw new ChildWorkflowCallConflictError(
          `child-workflow lifecycle compare-and-set expected '${input.from}', found '${current.lifecycle}'`
        );
      }
      if (
        childWorkflowCallImmutableJcs(current) !== childWorkflowCallImmutableJcs(encoded.record)
      ) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow lifecycle transition changed immutable operands"
        );
      }
      if (
        encoded.record.created_at !== current.created_at ||
        encoded.record.updated_at < current.updated_at
      ) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow lifecycle transition changed or regressed durable timestamps"
        );
      }
      if (encoded.record.lifecycle === current.lifecycle) {
        if (canonicalJson(encoded.record) === canonicalJson(current)) return current;
        throw new ChildWorkflowCallConflictError(
          "same child-workflow lifecycle cannot change the stored record"
        );
      }
      if (!isLegalChildWorkflowCallTransition(current.lifecycle, encoded.record.lifecycle)) {
        throw new ChildWorkflowCallConflictError(
          `illegal child-workflow lifecycle transition '${current.lifecycle}' -> '${encoded.record.lifecycle}'`
        );
      }
      if (next.lifecycle === "waiting_user" && input.parentContext === undefined)
        throw new ChildWorkflowCallConflictError("child waits require atomic parent projection");
      if (input.parentContext !== undefined) {
        const parent = this.loadRun(current.parent_identity);
        const childGate = this.loadRun(current.child_identity).pendingDirective;
        if (
          current.lifecycle !== "running" ||
          next.lifecycle !== "waiting_user" ||
          parent.terminalDirective !== null ||
          childGate?.action !== "await_user" ||
          canonicalJson(parent.pendingDirective) !== canonicalJson(current.directive) ||
          canonicalJson(input.parentContext.pendingDirective) !==
            canonicalJson(projectChildGate(current, childGate)) ||
          input.parentContext.status !== "awaiting_user" ||
          canonicalJson(input.parentContext.snapshot()) !==
            canonicalJson({
              ...parent.snapshot(),
              status: "awaiting_user",
              pending_directive: projectChildGate(current, childGate),
            })
        )
          throw new ChildWorkflowCallConflictError(
            "child gate projection lost its exact parent/child boundary"
          );
        this.assertIdentity(current.parent_identity, input.parentContext.identity);
        this.updateRun(input.parentContext);
        this.persistPendingGate(input.parentContext);
        this.insertEvent(
          current.parent_identity.run_id,
          "child_workflow_waiting",
          {
            call_id: current.call_id,
            child_run_id: current.child_identity.run_id,
            gate_sha256: sha256(canonicalJson(childGate)),
          },
          now()
        );
      }
      const currentEncoded = encodeChildWorkflowCallRecord(current);
      const updated = this.db
        .prepare(
          `UPDATE child_workflow_calls
           SET lifecycle = ?, record_jcs = ?, record_sha256 = ?, updated_at = ?
           WHERE call_id = ? AND lifecycle = ? AND record_sha256 = ?`
        )
        .run(
          encoded.record.lifecycle,
          encoded.record_jcs,
          encoded.record_sha256,
          encoded.record.updated_at,
          input.call_id,
          input.from,
          currentEncoded.record_sha256
        );
      if (numberValue(updated.changes) !== 1) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow lifecycle compare-and-set lost its durable owner"
        );
      }
      this.insertEvent(
        current.parent_identity.run_id,
        "child_workflow_transition",
        {
          call_id: current.call_id,
          from: current.lifecycle,
          to: next.lifecycle,
          terminal_sha256: next.terminal_sha256,
        },
        now()
      );
      const stored = requiredCheckpointValue(
        this.childWorkflowCall(input.call_id),
        "transitioned child-workflow call"
      );
      if (canonicalJson(stored) !== encoded.record_jcs) {
        throw new CheckpointIdentityError(
          "child-workflow lifecycle transition did not round-trip exactly"
        );
      }
      return stored;
    });
  }

  /** Return all durable child calls for one parent in deterministic creation order. */
  childWorkflowCallsForParent(parentRunId: string): readonly ChildWorkflowCallRecord[] {
    const rows = this.db
      .prepare(
        `SELECT call_id FROM child_workflow_calls
         WHERE parent_run_id = ? ORDER BY created_at, call_id`
      )
      .all(parentRunId);
    return rows.map((row) =>
      requiredCheckpointValue(
        this.childWorkflowCall(sqliteText(row, "call_id", "child-workflow parent call index")),
        "indexed child-workflow parent call"
      )
    );
  }

  /**
   * Project-wide child capacity is based only on calls that can still dispatch or wait for a
   * response. Captured terminals no longer consume active-worker capacity, but stay retained until
   * the separate consume transaction settles their parent.
   */
  activeChildWorkflowCallCount(): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM child_workflow_calls
         WHERE lifecycle IN ('reserved', 'running', 'waiting_user', 'paused')`
      )
      .get();
    if (row === undefined) malformedSqliteColumn("active child-workflow call count", "count");
    return sqliteInteger(row, "count", "active child-workflow call count");
  }

  /**
   * Atomically commit an already captured child terminal into the suspended parent. This is not a
   * general lifecycle transition: it proves the persisted parent still names the exact original
   * directive, preserves the terminal operands, writes the new parent snapshot, and changes the
   * call to `consumed` under one compare-and-set transaction.
   */
  consumeChildWorkflowCall(input: ConsumeChildWorkflowCallInput): ChildWorkflowCallRecord {
    let encoded: ReturnType<typeof encodeChildWorkflowCallRecord>;
    try {
      encoded = encodeChildWorkflowCallRecord(input.next);
    } catch (error) {
      throw new ChildWorkflowCallConflictError(
        `child-workflow consumption is invalid: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    const next = verifyChildWorkflowArtifactCustody(
      input.custody,
      this.projectIdForChildWorkflowCall(),
      encoded.record
    );
    encoded = encodeChildWorkflowCallRecord(next);
    if (next.call_id !== input.call_id || next.lifecycle !== "consumed") {
      throw new ChildWorkflowCallConflictError(
        "child-workflow consumption must retain its call ID and use lifecycle 'consumed'"
      );
    }
    let persistedPayload: Record<string, JsonValue> = input.payload;
    const consumed = this.transaction(() => {
      const current = requiredCheckpointValue(
        this.childWorkflowCall(input.call_id),
        "child-workflow consumption call"
      );
      if (current.lifecycle === "consumed") {
        if (canonicalJson(current) === encoded.record_jcs) return current;
        throw new ChildWorkflowCallConflictError(
          "child-workflow call was already consumed with different terminal operands"
        );
      }
      if (current.lifecycle !== "terminal_recorded") {
        throw new ChildWorkflowCallConflictError(
          `child-workflow call '${input.call_id}' is not ready for consumption`
        );
      }
      this.assertChildWorkflowCallLinkage(current);
      const durableParent = this.loadRun(current.parent_identity);
      if (
        input.expected_parent_snapshot_sha256 !== undefined &&
        sha256(canonicalJson(durableParent.snapshot())) !== input.expected_parent_snapshot_sha256
      )
        throw new ChildWorkflowCallConflictError(
          "child consumption lost exact pending parent selections"
        );
      if (
        durableParent.terminalDirective !== null ||
        canonicalJson(durableParent.pendingDirective) !== canonicalJson(current.directive)
      )
        throw new ChildWorkflowCallConflictError(
          "child consumption lost its pending parent or cancellation fence"
        );
      if (
        childWorkflowCallImmutableJcs(current) !== childWorkflowCallImmutableJcs(next) ||
        current.terminal_action !== next.terminal_action ||
        current.terminal_sha256 !== next.terminal_sha256 ||
        canonicalJson(current.output_artifact) !== canonicalJson(next.output_artifact) ||
        canonicalJson(current.usage) !== canonicalJson(next.usage) ||
        next.created_at !== current.created_at ||
        next.updated_at < current.updated_at
      ) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow consumption changed captured terminal operands"
        );
      }
      this.assertIdentity(current.parent_identity, input.parentContext.identity);
      this.assertRegistrationDigest(
        input.parentContext,
        current.parent_registration_sha256,
        "parent child-workflow consumption registration"
      );
      if (
        input.parentContext.terminalDirective === null &&
        input.parentContext.status !== "running"
      ) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow parent continuation is not running or terminal"
        );
      }
      this.validatePositiveTerminalWrite(input.parentContext);
      persistedPayload = this.checkpointPayload(input.parentContext, input.payload);
      this.updateRun(input.parentContext);
      this.persistPendingGate(input.parentContext);
      const updated = this.db
        .prepare(
          `UPDATE child_workflow_calls
           SET lifecycle = ?, record_jcs = ?, record_sha256 = ?, updated_at = ?
           WHERE call_id = ? AND lifecycle = 'terminal_recorded' AND record_sha256 = ?`
        )
        .run(
          next.lifecycle,
          encoded.record_jcs,
          encoded.record_sha256,
          next.updated_at,
          input.call_id,
          encodeChildWorkflowCallRecord(current).record_sha256
        );
      if (numberValue(updated.changes) !== 1) {
        throw new ChildWorkflowCallConflictError(
          "child-workflow consumption compare-and-set lost its durable owner"
        );
      }
      this.insertEvent(
        input.parentContext.identity.run_id,
        input.eventType,
        persistedPayload,
        now()
      );
      return requiredCheckpointValue(this.childWorkflowCall(input.call_id), "consumed child call");
    });
    input.parentContext.markCheckpointEvidencePersisted();
    this.observe(input.parentContext, input.eventType, persistedPayload);
    return consumed;
  }

  hostOperationCall(operationRecordId: string): HostOperationCallRecordV1 | undefined {
    const row = this.db
      .prepare("SELECT * FROM host_operation_calls WHERE operation_record_id = ?")
      .get(operationRecordId);
    if (row === undefined) return undefined;
    let record: HostOperationCallRecordV1;
    try {
      record = decodeStoredHostOperationCallRow(hostOperationCallRow(row));
    } catch (error) {
      throw new CheckpointIdentityError(
        `stored host-operation call '${operationRecordId}' is malformed: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    const parent = this.contextForChildWorkflowCall(record.identity.run_id);
    this.assertIdentity(record.identity, parent.identity);
    this.assertRegistrationDigest(
      parent,
      record.registration_sha256,
      "stored host-operation registration"
    );
    if (this.projectIdForChildWorkflowCall() !== record.project_id) {
      throw new CheckpointIdentityError(
        "stored host-operation project does not match the control-store project"
      );
    }
    return record;
  }

  hostOperationCallForDirective(
    runId: string,
    stateId: string,
    attempt: number,
    operationId: string
  ): HostOperationCallRecordV1 | undefined {
    const row = this.db
      .prepare(
        `SELECT operation_record_id FROM host_operation_calls
         WHERE run_id = ? AND state_id = ? AND attempt = ? AND operation_id = ?`
      )
      .get(runId, stateId, attempt, operationId);
    if (row === undefined) return undefined;
    return requiredCheckpointValue(
      this.hostOperationCall(
        sqliteText(row, "operation_record_id", "stored host-operation logical lookup")
      ),
      "indexed host-operation call"
    );
  }

  hostOperationCallsForRun(runId: string): readonly HostOperationCallRecordV1[] {
    const rows = this.db
      .prepare(
        `SELECT operation_record_id FROM host_operation_calls
         WHERE run_id = ? ORDER BY created_at, operation_record_id`
      )
      .all(runId);
    return rows.map((row) =>
      requiredCheckpointValue(
        this.hostOperationCall(
          sqliteText(row, "operation_record_id", "host-operation run call index")
        ),
        "indexed host-operation run call"
      )
    );
  }

  reserveHostOperationCall(input: ReserveHostOperationCallInput): ReserveHostOperationCallOutcome {
    let encoded: ReturnType<typeof encodeHostOperationCallRecord>;
    try {
      encoded = encodeHostOperationCallRecord(input.record);
    } catch (error) {
      throw new HostOperationCallConflictError(
        `host-operation reservation is invalid: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    const requested = verifyHostOperationArtifactCustody(
      input.custody,
      this.projectIdForChildWorkflowCall(),
      encoded.record
    );
    if (
      requested.lifecycle !== "prepared" ||
      requested.created_at !== requested.updated_at ||
      requested.lease !== null ||
      requested.disposition !== null
    ) {
      throw new HostOperationCallConflictError(
        "a new host-operation reservation must be an initial prepared record"
      );
    }
    return this.transaction((): ReserveHostOperationCallOutcome => {
      const existing = this.hostOperationCallForDirective(
        requested.identity.run_id,
        requested.state_id,
        requested.attempt,
        requested.operation_id
      );
      if (existing !== undefined) {
        if (hostOperationCallImmutableJcs(existing) !== hostOperationCallImmutableJcs(requested)) {
          throw new HostOperationCallConflictError(
            "host-operation logical call was already prepared with different immutable operands"
          );
        }
        const parent = this.contextForChildWorkflowCall(existing.identity.run_id);
        if (
          existing.lifecycle !== "consumed" &&
          canonicalJson(parent.pendingDirective) !== canonicalJson(existing.directive)
        ) {
          throw new CheckpointIdentityError(
            "adopted host-operation call is not the parent's exact pending directive"
          );
        }
        return { kind: "adopted", record: existing };
      }
      if (this.hostOperationCall(requested.operation_record_id) !== undefined) {
        throw new HostOperationCallConflictError(
          "host-operation record ID is already bound to another logical call"
        );
      }
      const parent = this.contextForChildWorkflowCall(requested.identity.run_id);
      this.assertIdentity(requested.identity, parent.identity);
      this.assertRegistrationDigest(
        parent,
        requested.registration_sha256,
        "host-operation reservation registration"
      );
      if (parent.status !== "running" || parent.stateId !== requested.state_id) {
        throw new HostOperationCallConflictError(
          "host-operation parent is not running at the prepared state"
        );
      }
      const effectIdentity = requested.directive.effect_identity;
      if (
        effectIdentity !== undefined &&
        this.stateVisits(parent.identity.run_id).filter(
          (visit) => visit.state_id === parent.stateId
        ).length !== effectIdentity.visit
      )
        throw new HostOperationCallConflictError(
          "host-operation effect visit differs from durable current state visit"
        );
      if (canonicalJson(parent.pendingDirective) !== canonicalJson(requested.directive)) {
        throw new CheckpointIdentityError(
          "host-operation reservation requires the exact already-checkpointed pending directive"
        );
      }
      if (this.projectIdForChildWorkflowCall() !== requested.project_id) {
        throw new HostOperationCallConflictError(
          "host-operation project does not match the control-store project"
        );
      }
      this.db
        .prepare(
          `INSERT INTO host_operation_calls(
             operation_record_id, project_id, run_id, state_id, attempt, operation_id,
             lifecycle, record_jcs, record_sha256, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          requested.operation_record_id,
          requested.project_id,
          requested.identity.run_id,
          requested.state_id,
          requested.attempt,
          requested.operation_id,
          requested.lifecycle,
          encoded.record_jcs,
          encoded.record_sha256,
          requested.created_at,
          requested.updated_at
        );
      this.insertEvent(
        requested.identity.run_id,
        "host_operation_prepared",
        this.checkpointPayload(parent, {
          operation_record_id: requested.operation_record_id,
          operation_id: requested.operation_id,
          operation_kind: requested.operation_kind,
          directive_sha256: requested.directive_sha256,
          registration_sha256: requested.registration_sha256,
          request_sha256: requested.request_sha256,
        }),
        requested.created_at
      );
      const stored = requiredCheckpointValue(
        this.hostOperationCall(requested.operation_record_id),
        "prepared host-operation call"
      );
      if (canonicalJson(stored) !== encoded.record_jcs) {
        throw new CheckpointIdentityError("host-operation reservation did not round-trip exactly");
      }
      return { kind: "created", record: stored };
    });
  }

  transitionHostOperationCall(input: TransitionHostOperationCallInput): HostOperationCallRecordV1 {
    let encoded: ReturnType<typeof encodeHostOperationCallRecord>;
    try {
      encoded = encodeHostOperationCallRecord(input.next);
    } catch (error) {
      throw new HostOperationCallConflictError(
        `host-operation transition is invalid: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    const next = verifyHostOperationArtifactCustody(
      input.custody,
      this.projectIdForChildWorkflowCall(),
      encoded.record
    );
    encoded = encodeHostOperationCallRecord(next);
    if (next.operation_record_id !== input.operation_record_id || next.lifecycle === "consumed") {
      throw new HostOperationCallConflictError(
        "host-operation transition changed its identity or attempted direct consumption"
      );
    }
    return this.transaction(() => {
      const current = requiredCheckpointValue(
        this.hostOperationCall(input.operation_record_id),
        "host-operation transition call"
      );
      const currentEncoded = encodeHostOperationCallRecord(current);
      if (
        current.lifecycle !== input.from ||
        currentEncoded.record_sha256 !== input.expected_record_sha256
      ) {
        throw new HostOperationCallConflictError(
          "host-operation transition compare-and-set lost its durable owner"
        );
      }
      if (hostOperationCallImmutableJcs(current) !== hostOperationCallImmutableJcs(next)) {
        throw new HostOperationCallConflictError(
          "host-operation transition changed immutable operands"
        );
      }
      if (next.created_at !== current.created_at || next.updated_at < current.updated_at) {
        throw new HostOperationCallConflictError(
          "host-operation transition changed or regressed durable timestamps"
        );
      }
      if (!isLegalHostOperationCallTransition(current.lifecycle, next.lifecycle)) {
        throw new HostOperationCallConflictError(
          `illegal host-operation lifecycle transition '${current.lifecycle}' -> '${next.lifecycle}'`
        );
      }
      if (
        current.result_wrapper !== undefined &&
        (next.result_wrapper === undefined ||
          canonicalJson(current.result_wrapper.plan) !== canonicalJson(next.result_wrapper.plan) ||
          (current.result_wrapper.ref !== null &&
            canonicalJson(current.result_wrapper.ref) !== canonicalJson(next.result_wrapper.ref)))
      )
        throw new HostOperationCallConflictError("host-operation wrapper milestone is immutable");
      if (current.lifecycle === "settled")
        for (const key of [
          "operation_result_ref",
          "output_artifacts",
          "platform_result_ref",
          "host_receipt_ref",
          "disposition",
          "persistence_plan",
          "lease_disposition_receipt_id",
        ] as const) {
          if (canonicalJson(current[key]) !== canonicalJson(next[key]))
            throw new HostOperationCallConflictError(
              "host-operation settled evidence is immutable"
            );
        }
      if (next.lifecycle === current.lifecycle && canonicalJson(next) === canonicalJson(current)) {
        return current;
      }
      const updated = this.db
        .prepare(
          `UPDATE host_operation_calls SET lifecycle = ?, record_jcs = ?, record_sha256 = ?, updated_at = ?
           WHERE operation_record_id = ? AND lifecycle = ? AND record_sha256 = ?`
        )
        .run(
          next.lifecycle,
          encoded.record_jcs,
          encoded.record_sha256,
          next.updated_at,
          input.operation_record_id,
          input.from,
          input.expected_record_sha256
        );
      if (numberValue(updated.changes) !== 1) {
        throw new HostOperationCallConflictError(
          "host-operation transition compare-and-set lost its durable owner"
        );
      }
      const stored = requiredCheckpointValue(
        this.hostOperationCall(input.operation_record_id),
        "transitioned host-operation call"
      );
      if (canonicalJson(stored) !== encoded.record_jcs) {
        throw new CheckpointIdentityError("host-operation transition did not round-trip exactly");
      }
      return stored;
    });
  }

  consumeHostOperationCall(input: ConsumeHostOperationCallInput): HostOperationCallRecordV1 {
    let encoded: ReturnType<typeof encodeHostOperationCallRecord>;
    try {
      encoded = encodeHostOperationCallRecord(input.next);
    } catch (error) {
      throw new HostOperationCallConflictError(
        `host-operation consumption is invalid: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    const next = verifyHostOperationArtifactCustody(
      input.custody,
      this.projectIdForChildWorkflowCall(),
      encoded.record
    );
    encoded = encodeHostOperationCallRecord(next);
    if (next.operation_record_id !== input.operation_record_id || next.lifecycle !== "consumed") {
      throw new HostOperationCallConflictError(
        "host-operation consumption must retain its ID and use lifecycle 'consumed'"
      );
    }
    let persistedPayload = input.payload;
    const consumed = this.transaction(() => {
      const current = requiredCheckpointValue(
        this.hostOperationCall(input.operation_record_id),
        "host-operation consumption call"
      );
      const currentEncoded = encodeHostOperationCallRecord(current);
      if (current.lifecycle === "consumed") {
        if (canonicalJson(current) === encoded.record_jcs) return current;
        throw new HostOperationCallConflictError(
          "host-operation call was already consumed with different operands"
        );
      }
      if (
        current.lifecycle !== "settled" ||
        currentEncoded.record_sha256 !== input.expected_record_sha256
      ) {
        throw new HostOperationCallConflictError(
          "host-operation call is not the exact settled record ready for consumption"
        );
      }
      if (
        hostOperationCallImmutableJcs(current) !== hostOperationCallImmutableJcs(next) ||
        canonicalJson(current.lease) !== canonicalJson(next.lease) ||
        canonicalJson(current.disposition) !== canonicalJson(next.disposition) ||
        canonicalJson(current.operation_result_ref) !== canonicalJson(next.operation_result_ref) ||
        canonicalJson(current.output_artifacts) !== canonicalJson(next.output_artifacts) ||
        canonicalJson(current.result_wrapper ?? null) !==
          canonicalJson(next.result_wrapper ?? null) ||
        canonicalJson(current.platform_result_ref) !== canonicalJson(next.platform_result_ref) ||
        canonicalJson(current.host_receipt_ref) !== canonicalJson(next.host_receipt_ref) ||
        current.lease_disposition_receipt_id !== next.lease_disposition_receipt_id ||
        next.created_at !== current.created_at ||
        next.updated_at < current.updated_at
      ) {
        throw new HostOperationCallConflictError(
          "host-operation consumption changed settled evidence"
        );
      }
      this.assertIdentity(current.identity, input.parentContext.identity);
      const storedParent = this.contextForChildWorkflowCall(current.identity.run_id);
      if (
        input.expected_parent_snapshot_sha256 !== undefined &&
        sha256(canonicalJson(storedParent.snapshot())) !== input.expected_parent_snapshot_sha256
      )
        throw new HostOperationCallConflictError("host consumption lost current parent selections");
      if (
        storedParent.status !== "running" ||
        storedParent.stateId !== current.state_id ||
        canonicalJson(storedParent.pendingDirective) !== canonicalJson(current.directive)
      ) {
        throw new HostOperationCallConflictError(
          "host-operation parent changed before atomic consumption"
        );
      }
      this.assertRegistrationDigest(
        input.parentContext,
        current.registration_sha256,
        "host-operation parent consumption registration"
      );
      this.validatePositiveTerminalWrite(input.parentContext);
      persistedPayload = this.checkpointPayload(input.parentContext, input.payload);
      this.updateRun(input.parentContext);
      this.persistPendingGate(input.parentContext);
      const updated = this.db
        .prepare(
          `UPDATE host_operation_calls SET lifecycle = ?, record_jcs = ?, record_sha256 = ?, updated_at = ?
           WHERE operation_record_id = ? AND lifecycle = 'settled' AND record_sha256 = ?`
        )
        .run(
          next.lifecycle,
          encoded.record_jcs,
          encoded.record_sha256,
          next.updated_at,
          input.operation_record_id,
          input.expected_record_sha256
        );
      if (numberValue(updated.changes) !== 1) {
        throw new HostOperationCallConflictError(
          "host-operation consumption compare-and-set lost its durable owner"
        );
      }
      this.insertEvent(
        input.parentContext.identity.run_id,
        input.eventType,
        persistedPayload,
        now()
      );
      return requiredCheckpointValue(
        this.hostOperationCall(input.operation_record_id),
        "consumed host-operation call"
      );
    });
    input.parentContext.markCheckpointEvidencePersisted();
    this.observe(input.parentContext, input.eventType, persistedPayload);
    return consumed;
  }

  createRun(context: RunContext, eventType: string, payload: Record<string, JsonValue>): void {
    const snapshot = context.snapshot();
    const identity = snapshot.identity;
    this.transaction(() => {
      this.assertNewRunCompletionProtocol(context);
      this.validatePositiveTerminalWrite(context);
      const existing = this.selectRun(identity.run_id);
      if (existing !== undefined) {
        this.assertIdentityRow(identity, existing);
        throw new CheckpointIdentityError(`run_id '${identity.run_id}' already exists`);
      }
      this.assertUnusedArtifactRunId(identity.run_id);
      const timestamp = now();
      this.db
        .prepare(
          `INSERT INTO runs(
            run_id, session_id, playbook, engine_owner, schema_version,
            status, state_id, context_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          identity.run_id,
          identity.session_id,
          identity.playbook,
          identity.engine_owner,
          identity.schema_version,
          context.status,
          context.stateId,
          this.durableContextJson(context),
          timestamp,
          timestamp
        );
      this.recordArtifactTerminalWrite(context, timestamp, true);
      this.persistPendingGate(context);
      this.insertEvent(
        identity.run_id,
        eventType,
        this.checkpointPayload(context, payload),
        timestamp
      );
    });
    const observedPayload = this.checkpointPayload(context, payload);
    context.markCheckpointEvidencePersisted();
    this.observe(context, eventType, observedPayload);
  }

  /**
   * Whether a durable run row exists for this run id (identity-agnostic probe;
   * callers that need identity binding use {@link loadRun}).
   */
  runExists(runId: string): boolean {
    const row = this.db.prepare("SELECT 1 AS one FROM runs WHERE run_id = ?").get(runId);
    return row !== undefined;
  }

  /** Read one authoritative KB artifact metadata row from the control DB. */
  // Historical completion evidence readers. The retained SQL schema and key shapes are
  // shared with earlier checkpoints; these readers never open an advisory data root.
  private kbArtifact(artifactId: string): KbArtifactIndexRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM kb_run_artifacts WHERE artifact_id = ?")
      .get(artifactId);
    return row === undefined ? undefined : this.kbArtifactRecord(kbArtifactRow(row));
  }

  private kbArtifactRecord(row: KbArtifactRow): KbArtifactIndexRecord {
    const record: KbArtifactIndexRecord = {
      schema_version: 1,
      artifact_id: row.artifact_id,
      run_id: row.run_id,
      state_id: row.state_id,
      kb_profile_id: row.kb_profile_id,
      artifact_kind: validateKbContract(
        ArtifactKindSchema,
        row.artifact_kind,
        "stored KB artifact kind"
      ),
      media_type: validateKbContract(
        ArtifactMediaTypeSchema,
        row.media_type,
        "stored KB artifact media type"
      ),
      sha256: row.sha256,
      byte_length: row.byte_length,
      storage_key: row.storage_key,
      ...(row.temporary_storage_key === null
        ? {}
        : { temporary_storage_key: row.temporary_storage_key }),
      lifecycle: validateKbContract(
        KbArtifactLifecycleSchema,
        row.lifecycle,
        "stored KB artifact lifecycle"
      ),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
    const expectedFinal = `artifacts/${record.state_id}/${record.artifact_id}`;
    const expectedTemporary = `artifacts/${record.state_id}/.${record.artifact_id}.tmp`;
    if (
      record.storage_key !== expectedFinal ||
      (record.temporary_storage_key !== undefined &&
        record.temporary_storage_key !== expectedTemporary) ||
      !/^[a-f0-9]{64}$/.test(record.sha256)
    ) {
      throw new ReceiptConflictError("stored KB artifact metadata or keys are not exact");
    }
    return record;
  }

  private kbPublication(transactionId: string): KbPublicationTransaction | undefined {
    const row = this.db
      .prepare("SELECT * FROM kb_publication_transactions WHERE transaction_id=?")
      .get(transactionId) as Record<string, SQLOutputValue> | undefined;
    if (row === undefined) return undefined;
    const fileRows = this.db
      .prepare(
        `SELECT * FROM kb_publication_files
         WHERE transaction_id=? ORDER BY role,final_key`
      )
      .all(transactionId) as Array<Record<string, SQLOutputValue>>;
    const files = fileRows.map((file) =>
      validateKbContract(
        PublicationFileRecordSchema,
        {
          schema_version: 1,
          publication_file_id: String(file["publication_file_id"]),
          transaction_id: String(file["transaction_id"]),
          role: String(file["role"]),
          staging_key: String(file["staging_key"]),
          final_key: String(file["final_key"]),
          ...(file["sha256"] === null || file["sha256"] === undefined
            ? {}
            : { sha256: String(file["sha256"]) }),
          ...(file["byte_length"] === null || file["byte_length"] === undefined
            ? {}
            : { byte_length: Number(file["byte_length"]) }),
          state: String(file["state"]),
        },
        "stored KB publication file"
      )
    );
    return validateKbContract(
      KbPublicationTransactionSchema,
      {
        schema_version: 1,
        run_id: String(row["run_id"]),
        transaction_id: String(row["transaction_id"]),
        kb_profile_id: String(row["kb_profile_id"]),
        kb_id: String(row["kb_id"]),
        action: String(row["action"]),
        base_generation_id:
          row["base_generation_id"] === null ? null : String(row["base_generation_id"]),
        base_selector_sha256:
          row["base_selector_sha256"] === null ? null : String(row["base_selector_sha256"]),
        candidate_generation_id: String(row["candidate_generation_id"]),
        staging_root: String(row["staging_root"]),
        generation_staging_key: String(row["generation_staging_key"]),
        generation_final_key: String(row["generation_final_key"]),
        ...(row["selector_jcs"] === null || row["selector_jcs"] === undefined
          ? {}
          : { selector_jcs: String(row["selector_jcs"]) }),
        ...(row["selector_sha256"] === null || row["selector_sha256"] === undefined
          ? {}
          : { selector_sha256: String(row["selector_sha256"]) }),
        lifecycle: String(row["lifecycle"]),
        files,
        created_at: String(row["created_at"]),
        updated_at: String(row["updated_at"]),
      },
      "stored KB publication"
    );
  }

  private reserveOperationEventGroupInTransaction(input: ReserveOperationEventGroupInput): {
    kind: "created" | "existing";
    group: OperationEventGroup;
  } {
    const opaqueId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
    for (const [label, value] of [
      ["run_id", input.run_id],
      ["session_id", input.session_id],
      ["transaction_id", input.transaction_id],
      ["action", input.action],
      ["source_kind", input.source_kind],
    ] as const) {
      if (!opaqueId.test(value)) {
        throw new CheckpointIdentityError(`operation ${label} is not a safe opaque id`);
      }
    }
    if (!/^[a-f0-9]{64}$/.test(input.source_identity_sha256)) {
      throw new CheckpointIdentityError("operation source identity digest is invalid");
    }
    const existingValue = this.db
      .prepare(
        `SELECT * FROM operation_event_groups
         WHERE source_kind = ? AND source_identity_sha256 = ?`
      )
      .get(input.source_kind, input.source_identity_sha256);
    const existing = existingValue === undefined ? undefined : operationGroupRow(existingValue);
    if (existing !== undefined) {
      const group = this.operationGroupRecord(existing);
      if (
        group.run_id !== input.run_id ||
        group.session_id !== input.session_id ||
        group.transaction_id !== input.transaction_id ||
        group.action !== input.action
      ) {
        throw new CheckpointIdentityError(
          "operation source identity is already bound to different run metadata"
        );
      }
      return { kind: "existing", group };
    }
    const run = this.selectRun(input.run_id);
    if (run === undefined) {
      throw new CheckpointIdentityError(
        `operation group cannot precede absent run '${input.run_id}'`
      );
    }
    if (run.session_id !== input.session_id) {
      throw new CheckpointIdentityError("operation group session does not match the run");
    }
    const sequenceRow = this.db
      .prepare(
        `SELECT COALESCE(MAX(event_sequence), -1) + 1 AS next_sequence
         FROM operation_event_groups WHERE run_id = ?`
      )
      .get(input.run_id);
    if (sequenceRow === undefined) {
      malformedSqliteColumn("operation event sequence", "next_sequence");
    }
    const eventSequence = sqliteInteger(sequenceRow, "next_sequence", "operation event sequence");
    const timestamp = now();
    const groupId = `opg_${randomUUID().replace(/-/g, "")}`;
    this.db
      .prepare(
        `INSERT INTO operation_event_groups(
          request_event_group_id, run_id, session_id, transaction_id, action,
          source_kind, source_identity_sha256, event_sequence, state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?, ?)`
      )
      .run(
        groupId,
        input.run_id,
        input.session_id,
        input.transaction_id,
        input.action,
        input.source_kind,
        input.source_identity_sha256,
        eventSequence,
        timestamp,
        timestamp
      );
    return {
      kind: "created",
      group: requiredCheckpointValue(
        this.operationEventGroup(groupId),
        "created operation event group"
      ),
    };
  }

  private operationEventGroup(groupId: string): OperationEventGroup | undefined {
    const row = this.db
      .prepare("SELECT * FROM operation_event_groups WHERE request_event_group_id = ?")
      .get(groupId);
    return row === undefined ? undefined : this.operationGroupRecord(operationGroupRow(row));
  }

  private operationEventGroupBySource(
    sourceKind: OperationEventSource,
    sourceIdentitySha256: string
  ): OperationEventGroup | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM operation_event_groups
         WHERE source_kind = ? AND source_identity_sha256 = ?`
      )
      .get(sourceKind, sourceIdentitySha256);
    return row === undefined ? undefined : this.operationGroupRecord(operationGroupRow(row));
  }

  private operationGroupRecord(row: OperationGroupRow): OperationEventGroup {
    const receiptId = row.receipt_id === null ? undefined : String(row.receipt_id);
    const replayJcs = row.replay_result_jcs === null ? undefined : String(row.replay_result_jcs);
    const replaySha =
      row.replay_result_sha256 === null ? undefined : String(row.replay_result_sha256);
    const state = row.state;
    if (
      (state === "reserved" &&
        (receiptId !== undefined || replayJcs !== undefined || replaySha !== undefined)) ||
      (state !== "reserved" &&
        (receiptId === undefined ||
          replayJcs === undefined ||
          replaySha === undefined ||
          sha256(replayJcs) !== replaySha))
    ) {
      throw new ReceiptConflictError(
        `operation group '${row.request_event_group_id}' has inconsistent outcome fields`
      );
    }
    return validateKbContract(
      OperationEventGroupSchema,
      {
        schema_version: 1,
        request_event_group_id: row.request_event_group_id,
        run_id: row.run_id,
        session_id: row.session_id,
        transaction_id: row.transaction_id,
        action: row.action,
        source_kind: row.source_kind,
        source_identity_sha256: row.source_identity_sha256,
        event_sequence: row.event_sequence,
        state,
        ...(receiptId !== undefined ? { receipt_id: receiptId } : {}),
        ...(replayJcs !== undefined ? { replay_result_jcs: replayJcs } : {}),
        ...(replaySha !== undefined ? { replay_result_sha256: replaySha } : {}),
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      "stored operation event group"
    );
  }

  /** Atomically preindex receipt bytes/result before any receipt filesystem byte. */
  terminalResult(runId: string): TerminalResultRecord | undefined {
    const rowValue = this.db.prepare("SELECT * FROM terminal_results WHERE run_id = ?").get(runId);
    if (rowValue === undefined) return undefined;
    const row = terminalResultRow(rowValue);
    const result = validateKbContract(
      ReplayableKnowledgeBaseResultSchema,
      JSON.parse(row.result_jcs),
      "stored terminal result"
    );
    if (sha256(row.result_jcs) !== row.result_sha256) {
      throw new ReceiptConflictError(`terminal result for '${runId}' has a mismatched digest`);
    }
    return {
      schema_version: 1,
      terminal_result_id: String(row.terminal_result_id),
      run_id: String(row.run_id),
      idempotency_transaction_id: String(row.idempotency_transaction_id),
      operation_receipt_id: String(row.operation_receipt_id),
      result,
      result_sha256: String(row.result_sha256),
      created_at: String(row.created_at),
    };
  }

  /**
   * §5.6 start admission — the ONE transaction that durably binds an admitted
   * start action before any capability claim, private-body read, child session,
   * filesystem write, or receipt append:
   *
   * 1. the authoritative durable run row (plus its `run_started` event),
   * 2. the idempotency record keyed by the authenticated (session_id,
   *    invocation_id) pair with the closed-request digest, and
   * 3. the `preparing` private-input record with host-preallocated exact
   *    final/temporary keys.
   *
   * The request BYTES are written by the host only after this commit, through
   * the owner-only temp/fsync/rename lifecycle, and CASed `preparing → active`
   * after the rename. Nothing in any of these rows is a request body.
   *
   * Idempotency: the same (session_id, invocation_id) with the same digest
   * returns the ORIGINAL run to replay, with no second side effect; the same
   * pair with a different digest throws {@link StartAdmissionMismatchError}
   * (`idempotency_mismatch`) and creates nothing.
   */
  admitStartRun(context: RunContext, admission: StartAdmissionInput): StartAdmissionOutcome {
    const identity = context.identity;
    const opaqueId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
    for (const [label, value] of [
      ["run_id", identity.run_id],
      ["session_id", admission.session_id],
      ["invocation_id", admission.invocation_id],
      ["action", admission.action],
      ["profile_id", admission.profile_id],
      ["transaction_id", admission.transaction_id],
      ["private_input_id", admission.private_input_id],
    ] as const) {
      if (!opaqueId.test(value)) {
        throw new CheckpointIdentityError(`start admission ${label} is not a safe opaque id`);
      }
    }
    if (admission.session_id !== identity.session_id) {
      throw new CheckpointIdentityError("start admission session does not match run identity");
    }
    if (!/^[a-f0-9]{64}$/.test(admission.request_sha256)) {
      throw new CheckpointIdentityError("start admission request digest is invalid");
    }
    const expectedStorageKey = `${identity.run_id}/request.json`;
    const expectedTemporaryKey = `${identity.run_id}/.${admission.transaction_id}.tmp`;
    if (
      admission.storage_key !== expectedStorageKey ||
      admission.temporary_storage_key !== expectedTemporaryKey
    ) {
      throw new CheckpointIdentityError("start admission private-input keys are not exact");
    }
    const sourceIdentitySha256 = operationSourceIdentitySha256({
      session_id: admission.session_id,
      invocation_id: admission.invocation_id,
      action: admission.action,
      request_sha256: admission.request_sha256,
    });
    const outcome = this.transaction(() => {
      const existingValue = this.db
        .prepare(`SELECT * FROM start_admissions WHERE session_id = ? AND invocation_id = ?`)
        .get(admission.session_id, admission.invocation_id);
      const existing = existingValue === undefined ? undefined : admissionRow(existingValue);
      if (existing !== undefined) {
        const sameRequest =
          existing.request_sha256 === admission.request_sha256 &&
          existing.action === admission.action &&
          existing.profile_id === admission.profile_id;
        if (sameRequest) {
          const group = this.operationEventGroupBySource("external_start", sourceIdentitySha256);
          if (
            group === undefined ||
            group.run_id !== String(existing.run_id) ||
            group.transaction_id !== String(existing.transaction_id)
          ) {
            throw new CheckpointIdentityError(
              "start admission replay is missing its exact operation event group"
            );
          }
          return { kind: "replay" as const, run_id: String(existing.run_id) };
        }
        throw new StartAdmissionMismatchError(
          `session '${admission.session_id}' invocation '${admission.invocation_id}' was already ` +
            `admitted with a different request digest (idempotency_mismatch)`
        );
      }
      this.assertNewRunCompletionProtocol(context);
      if (this.selectRun(identity.run_id) !== undefined) {
        throw new CheckpointIdentityError(`run_id '${identity.run_id}' already exists`);
      }
      this.assertUnusedArtifactRunId(identity.run_id);
      const timestamp = now();
      validateKbContract(
        IdempotencyRecordSchema,
        {
          schema_version: 1,
          session_id: admission.session_id,
          invocation_id: admission.invocation_id,
          request_sha256: admission.request_sha256,
          kb_profile_id: admission.profile_id,
          action: admission.action,
          run_id: identity.run_id,
          transaction_id: admission.transaction_id,
          state: "running",
          created_at: timestamp,
          updated_at: timestamp,
        },
        "new idempotency DB projection"
      );
      validateKbContract(
        PrivateRunInputRecordSchema,
        {
          schema_version: 1,
          private_input_id: admission.private_input_id,
          run_id: identity.run_id,
          request_sha256: admission.request_sha256,
          storage_key: admission.storage_key,
          temporary_storage_key: admission.temporary_storage_key,
          state: "preparing",
          created_at: timestamp,
          updated_at: timestamp,
        },
        "new private-run-input DB projection"
      );
      this.db
        .prepare(
          `INSERT INTO runs(
            run_id, session_id, playbook, engine_owner, schema_version,
            status, state_id, context_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          identity.run_id,
          identity.session_id,
          identity.playbook,
          identity.engine_owner,
          identity.schema_version,
          context.status,
          context.stateId,
          this.durableContextJson(context),
          timestamp,
          timestamp
        );
      this.db
        .prepare(
          `INSERT INTO start_admissions(
            run_id, session_id, invocation_id, request_sha256, action, profile_id,
            transaction_id, state, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)`
        )
        .run(
          identity.run_id,
          admission.session_id,
          admission.invocation_id,
          admission.request_sha256,
          admission.action,
          admission.profile_id,
          admission.transaction_id,
          timestamp,
          timestamp
        );
      this.db
        .prepare(
          `INSERT INTO private_inputs(
            private_input_id, run_id, request_sha256, storage_key, temporary_storage_key,
            state, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'preparing', ?, ?)`
        )
        .run(
          admission.private_input_id,
          identity.run_id,
          admission.request_sha256,
          admission.storage_key,
          admission.temporary_storage_key,
          timestamp,
          timestamp
        );
      this.reserveOperationEventGroupInTransaction({
        run_id: identity.run_id,
        session_id: identity.session_id,
        transaction_id: admission.transaction_id,
        action: admission.action as OperationAction,
        source_kind: "external_start",
        source_identity_sha256: sourceIdentitySha256,
      });
      this.persistPendingGate(context);
      this.insertEvent(
        identity.run_id,
        "run_started",
        this.checkpointPayload(context, {
          run_id: identity.run_id,
          session_id: identity.session_id,
          request_sha256: admission.request_sha256,
          action: admission.action,
        }),
        timestamp
      );
      if (
        this.getStartAdmission(identity.run_id)?.state !== "running" ||
        this.getPrivateInput(identity.run_id)?.state !== "preparing"
      ) {
        throw new CheckpointIdentityError("start admission projections did not round-trip exactly");
      }
      return { kind: "created" as const, run_id: identity.run_id };
    });
    if (outcome.kind === "created") context.markCheckpointEvidencePersisted();
    return outcome;
  }

  getStartAdmission(runId: string): StartAdmissionRecord | undefined {
    const rowValue = this.db.prepare("SELECT * FROM start_admissions WHERE run_id = ?").get(runId);
    if (rowValue === undefined) return undefined;
    const row = admissionRow(rowValue);
    let record: IdempotencyRecord;
    try {
      record = validateKbContract(
        IdempotencyRecordSchema,
        {
          schema_version: 1,
          session_id: String(row.session_id),
          invocation_id: String(row.invocation_id),
          request_sha256: String(row.request_sha256),
          kb_profile_id: String(row.profile_id),
          action: String(row.action),
          run_id: String(row.run_id),
          transaction_id: String(row.transaction_id),
          state: String(row.state),
          ...(row.terminal_result_id === null
            ? {}
            : { terminal_result_id: String(row.terminal_result_id) }),
          ...(row.terminal_result_sha256 === null
            ? {}
            : { terminal_result_sha256: String(row.terminal_result_sha256) }),
          created_at: String(row.created_at),
          updated_at: String(row.updated_at),
        },
        "idempotency DB projection"
      );
    } catch {
      throw new CheckpointIdentityError("idempotency DB projection is malformed");
    }
    const terminalFields =
      record.terminal_result_id !== undefined && record.terminal_result_sha256 !== undefined;
    if (
      record.run_id !== runId ||
      (record.state === "running" && terminalFields) ||
      (record.state === "terminal" && !terminalFields)
    ) {
      throw new CheckpointIdentityError("idempotency DB projection lifecycle is inconsistent");
    }
    return record;
  }

  getPrivateInput(runId: string): PrivateInputRecord | undefined {
    const rowValue = this.db.prepare("SELECT * FROM private_inputs WHERE run_id = ?").get(runId);
    if (rowValue === undefined) return undefined;
    const row = privateInputRow(rowValue);
    let record: PrivateRunInputRecord;
    try {
      record = validateKbContract(
        PrivateRunInputRecordSchema,
        {
          schema_version: 1,
          private_input_id: String(row.private_input_id),
          run_id: String(row.run_id),
          request_sha256: String(row.request_sha256),
          storage_key: String(row.storage_key),
          ...(row.temporary_storage_key === null
            ? {}
            : { temporary_storage_key: String(row.temporary_storage_key) }),
          state: String(row.state),
          created_at: String(row.created_at),
          updated_at: String(row.updated_at),
        },
        "private-run-input DB projection"
      );
    } catch {
      throw new CheckpointIdentityError("private-run-input DB projection is malformed");
    }
    if (
      record.run_id !== runId ||
      (record.state === "preparing" && record.temporary_storage_key === undefined) ||
      (["active", "terminal", "discarded"].includes(record.state) &&
        record.temporary_storage_key !== undefined)
    ) {
      throw new CheckpointIdentityError(
        "private-run-input DB projection lifecycle is inconsistent"
      );
    }
    return record;
  }

  /**
   * Strictly compare-and-set one private-input lifecycle transition.
   *
   * Fails loudly (and mutates nothing) unless the row is exactly in the
   * expected state — that is what makes the recovery sequences below exact:
   * each step is re-runnable and cannot skip or reverse.
   */
  private casPrivateInput(
    privateInputId: string,
    from: PrivateInputRecord["state"],
    to: PrivateInputRecord["state"],
    options: { clearTemporaryKey?: boolean } = {}
  ): void {
    this.transaction(() => {
      const clear = options.clearTemporaryKey === true;
      const updateSql = clear
        ? `UPDATE private_inputs
            SET state = ?, temporary_storage_key = NULL, updated_at = ?
            WHERE private_input_id = ? AND state = ?`
        : `UPDATE private_inputs
            SET state = ?, updated_at = ?
            WHERE private_input_id = ? AND state = ?`;
      const result = clear
        ? this.db.prepare(updateSql).run(to, now(), privateInputId, from)
        : this.db.prepare(updateSql).run(to, now(), privateInputId, from);
      if (Number(result.changes) !== 1) {
        const current = this.db
          .prepare("SELECT state FROM private_inputs WHERE private_input_id = ?")
          .get(privateInputId) as { state?: string } | undefined;
        throw new CheckpointIdentityError(
          `private input '${privateInputId}' is '${current?.state ?? "absent"}', not '${from}'; refusing transition to '${to}'`
        );
      }
      const owner = this.db
        .prepare("SELECT run_id FROM private_inputs WHERE private_input_id = ?")
        .get(privateInputId) as { run_id?: string } | undefined;
      if (owner?.run_id === undefined || this.getPrivateInput(String(owner.run_id)) === undefined) {
        throw new CheckpointIdentityError("private-run-input write did not round-trip exactly");
      }
    });
  }

  /** `preparing → active`: the temp was fsynced and renamed to the final key. */
  privateInputActivate(privateInputId: string): void {
    this.casPrivateInput(privateInputId, "preparing", "active", { clearTemporaryKey: true });
  }

  /** `active → terminal`: the terminal result is durable and needs no more input bytes. */
  privateInputBeginTerminal(privateInputId: string): void {
    this.casPrivateInput(privateInputId, "active", "terminal", { clearTemporaryKey: true });
  }

  /**
   * `preparing|terminal → discarding`: the exclusive cleanup window. The host
   * removes ONLY the exact indexed keys in this window, then finishes the
   * discard.
   */
  privateInputBeginDiscarding(privateInputId: string, from: "preparing" | "terminal"): void {
    this.casPrivateInput(privateInputId, from, "discarding");
  }

  /** `discarding → discarded`: exact files removed and the parent fsynced. */
  privateInputFinishDiscarded(privateInputId: string): void {
    this.casPrivateInput(privateInputId, "discarding", "discarded", { clearTemporaryKey: true });
  }

  /**
   * Settle an admitted start run's idempotency record as terminal.
   *
   * The terminal result id and the digest of the exact replayable projection
   * become REQUIRED once terminal and immutable thereafter; a later
   * status/resume lookup re-checks that digest against the run's stored
   * terminal projection. Re-settling with the same values is idempotent;
   * settling with different values is refused.
   */
  settleStartAdmission(
    runId: string,
    input: { terminal_result_id: string; terminal_result_sha256: string }
  ): void {
    this.transaction(() => {
      const row = this.db
        .prepare(
          "SELECT state, terminal_result_id, terminal_result_sha256 FROM start_admissions WHERE run_id = ?"
        )
        .get(runId);
      if (row === undefined) {
        throw new CheckpointIdentityError(`run '${runId}' has no start admission record`);
      }
      const state = sqliteText(row, "state", "settled start admission");
      const terminalResultId = sqliteNullableText(
        row,
        "terminal_result_id",
        "settled start admission"
      );
      const terminalResultSha256 = sqliteNullableText(
        row,
        "terminal_result_sha256",
        "settled start admission"
      );
      if (state === "running") {
        const result = this.db
          .prepare(
            `UPDATE start_admissions
             SET state = 'terminal', terminal_result_id = ?, terminal_result_sha256 = ?, updated_at = ?
             WHERE run_id = ? AND state = 'running'`
          )
          .run(input.terminal_result_id, input.terminal_result_sha256, now(), runId);
        if (Number(result.changes) !== 1) {
          throw new CheckpointIdentityError(`failed to settle start admission for run '${runId}'`);
        }
        if (this.getStartAdmission(runId)?.state !== "terminal") {
          throw new CheckpointIdentityError(
            "terminal idempotency write did not round-trip exactly"
          );
        }
        return;
      }
      if (state !== "terminal") {
        throw new CheckpointIdentityError(
          `start admission for run '${runId}' is '${state}', not settleable`
        );
      }
      if (
        terminalResultId !== input.terminal_result_id ||
        terminalResultSha256 !== input.terminal_result_sha256
      ) {
        throw new CheckpointIdentityError(
          `start admission for run '${runId}' was already settled with a different terminal result`
        );
      }
    });
  }

  /** Return the newest content-review challenge for one run. */
  private contentReviewForRun(runId: string): ContentReviewRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM content_reviews WHERE run_id = ? ORDER BY rowid DESC LIMIT 1")
      .get(runId);
    return row === undefined ? undefined : this.contentReviewRecord(contentReviewRow(row));
  }

  private contentReviewRecord(row: ContentReviewRow): ContentReviewRecord {
    const packet = validateContentReviewPacket(JSON.parse(row.packet_jcs));
    const digest = packetDigest(packet);
    if (digest !== String(row.packet_sha256)) {
      throw new GateConflictError(
        `content-review packet '${row.challenge_id}' does not match its stored digest`
      );
    }
    const decisionJcs =
      row.decision_receipt_jcs === null || row.decision_receipt_jcs === undefined
        ? undefined
        : String(row.decision_receipt_jcs);
    const decisionDigest =
      row.decision_receipt_sha256 === null || row.decision_receipt_sha256 === undefined
        ? undefined
        : String(row.decision_receipt_sha256);
    let decision: ContentReviewDecisionReceipt | undefined;
    if (decisionJcs !== undefined || decisionDigest !== undefined) {
      if (
        decisionJcs === undefined ||
        decisionDigest === undefined ||
        sha256(decisionJcs) !== decisionDigest
      ) {
        throw new GateConflictError(
          `content-review decision '${row.challenge_id}' has incomplete or mismatched stored bytes`
        );
      }
      decision = validateContentReviewReceipt(JSON.parse(decisionJcs), packet, row.packet_sha256);
      if (canonicalJson(decision) !== decisionJcs) {
        throw new GateConflictError(
          `content-review decision '${row.challenge_id}' is not stored as canonical JSON`
        );
      }
    }
    return {
      challenge_id: String(row.challenge_id),
      run_id: String(row.run_id),
      packet_sha256: String(row.packet_sha256),
      packet_jcs: String(row.packet_jcs),
      packet,
      state: validateKbContract(
        ContentReviewStoreStateSchema,
        row.state,
        "stored content-review state"
      ),
      ...(decisionJcs !== undefined ? { decision_receipt_jcs: decisionJcs } : {}),
      ...(decisionDigest !== undefined ? { decision_receipt_sha256: decisionDigest } : {}),
      ...(decision !== undefined ? { decision_receipt: decision } : {}),
      ...(row.receipt_id !== null && row.receipt_id !== undefined
        ? { receipt_id: String(row.receipt_id) }
        : {}),
      ...(row.transaction_id !== null && row.transaction_id !== undefined
        ? { transaction_id: String(row.transaction_id) }
        : {}),
      updated_at: String(row.updated_at),
    };
  }

  hasLateModelSelectionMismatch(runId: string): boolean {
    return (
      this.db
        .prepare(
          `SELECT 1 FROM events WHERE run_id = ? AND event_type = 'model_selection_observation'
       AND json_extract(payload_json, '$.status') = 'mismatch'
       AND json_extract(payload_json, '$.late') = 1 LIMIT 1`
        )
        .get(runId) !== undefined
    );
  }

  appendModelSelectionEvent(
    runId: string,
    kind: "interval" | "assignment" | "observation",
    payload: Record<string, JsonValue>
  ): void {
    const parsed = validateContract(
      CheckpointEventPayloadSchema,
      payload,
      "model selection event payload"
    );
    this.transaction(() => {
      if (this.selectRun(runId) === undefined)
        throw new CheckpointIdentityError("model selection run not found");
      this.insertEvent(runId, `model_selection_${kind}`, parsed, now());
    });
  }

  appendLivenessEvent(runId: string, eventType: string, payload: Record<string, JsonValue>): void {
    if (!eventType.startsWith("liveness_")) {
      throw new CheckpointIdentityError("liveness event type must use the liveness_ prefix");
    }
    const parsed = validateContract(
      CheckpointEventPayloadSchema,
      payload,
      "liveness event payload"
    );
    this.transaction(() => {
      if (this.selectRun(runId) === undefined) {
        throw new CheckpointIdentityError(`unknown run_id '${runId}'`);
      }
      this.insertEvent(runId, eventType, parsed, now());
    });
  }

  /** Append bounded body-free host-operation metadata without mutating the run snapshot. */
  appendHostOperationEvent(
    runId: string,
    eventType: string,
    payload: Record<string, JsonValue>,
    timestamp = now()
  ): void {
    if (
      !Number.isFinite(Date.parse(timestamp)) ||
      new Date(timestamp).toISOString() !== timestamp
    ) {
      throw new CheckpointIdentityError("host-operation event timestamp must be canonical UTC");
    }
    if (!eventType.startsWith("host_operation_")) {
      throw new CheckpointIdentityError(
        "host-operation event type must use the host_operation_ prefix"
      );
    }
    const parsed = validateContract(
      CheckpointEventPayloadSchema,
      payload,
      "host-operation event payload"
    );
    if (Buffer.byteLength(canonicalJson(parsed), "utf8") > 16_384) {
      throw new CheckpointIdentityError("host-operation event payload exceeds 16384 bytes");
    }
    this.transaction(() => {
      if (this.selectRun(runId) === undefined) {
        throw new CheckpointIdentityError(`unknown run_id '${runId}'`);
      }
      this.insertEvent(runId, eventType, parsed, timestamp);
    });
  }

  saveRun(context: RunContext, eventType: string, payload: Record<string, JsonValue>): void {
    let persistedPayload: Record<string, JsonValue> = payload;
    this.transaction(() => {
      this.validatePositiveTerminalWrite(context);
      persistedPayload = this.checkpointPayload(context, payload);
      this.updateRun(context);
      this.persistPendingGate(context);
      this.insertEvent(context.identity.run_id, eventType, persistedPayload, now());
    });
    context.markCheckpointEvidencePersisted();
    this.observe(context, eventType, persistedPayload);
  }

  saveWithReceipt(
    context: RunContext,
    result: PhaseResult,
    branchId: string,
    eventType: string,
    payload: Record<string, JsonValue>
  ): void {
    let persistedPayload: Record<string, JsonValue> = payload;
    this.transaction(() => {
      this.insertReceipt(result.worker_receipt, result, branchId);
      this.validatePositiveTerminalWrite(context);
      persistedPayload = this.checkpointPayload(context, payload);
      this.updateRun(context);
      this.persistPendingGate(context);
      this.insertEvent(context.identity.run_id, eventType, persistedPayload, now());
    });
    context.markCheckpointEvidencePersisted();
    this.observe(context, eventType, persistedPayload);
  }

  gateResponseBinding(
    runId: string,
    gateId: string
  ):
    | {
        readonly challenge: string;
        readonly status: "pending" | "answered";
        readonly response_digest: string | null;
      }
    | undefined {
    const value = this.db
      .prepare(
        "SELECT gate_id, challenge, status, response_digest, response_json FROM gates WHERE run_id = ? AND gate_id = ?"
      )
      .get(runId, gateId);
    if (value === undefined) return undefined;
    const row = gateRow(value);
    if (row.status !== "pending" && row.status !== "answered") {
      throw new GateConflictError(`gate '${gateId}' has invalid status`);
    }
    return {
      challenge: row.challenge,
      status: row.status,
      response_digest: row.response_digest,
    };
  }

  saveGateResponse(
    context: RunContext,
    gateId: string,
    challenge: string,
    response: JsonValue,
    eventType: string,
    payload: Record<string, JsonValue>,
    storageMode: GenericGateResponseStorageModeV1 = "full",
    projectedCallId?: string,
    expectedParentSnapshotSha256?: string
  ): void {
    if (storageMode !== "full" && storageMode !== "digest-only") {
      throw new GateConflictError("invalid generic gate response storage mode");
    }
    const responseJson = canonicalJson(response);
    const responseDigest = sha256(responseJson);
    // Do not allow a caller of the digest-only store to smuggle response text into
    // the event or its observability mirror via an otherwise arbitrary payload.
    if (storageMode === "digest-only") {
      const identity = context.identity;
      const safePayload: Record<string, JsonValue> = {
        schema_version: identity.schema_version,
        run_id: identity.run_id,
        session_id: identity.session_id,
        playbook: identity.playbook,
        engine_owner: identity.engine_owner,
        gate_id: gateId,
        response_sha256: responseDigest,
        state_id: context.stateId,
      };
      if (
        eventType !== "user_gate_answered" ||
        canonicalJson(payload) !== canonicalJson(safePayload)
      ) {
        throw new GateConflictError("digest-only generic gate event must be body-free");
      }
    }
    let persistedPayload: Record<string, JsonValue> = payload;
    let duplicate = false;
    this.transaction(() => {
      if (
        expectedParentSnapshotSha256 !== undefined &&
        sha256(canonicalJson(this.loadRun(context.identity).snapshot())) !==
          expectedParentSnapshotSha256
      )
        throw new GateConflictError("gate response lost current parent selections");
      if (projectedCallId !== undefined) {
        const call = this.childWorkflowCall(projectedCallId);
        if (
          call === undefined ||
          call.lifecycle !== "waiting_user" ||
          call.parent_identity.run_id !== context.identity.run_id ||
          !this.exactProjectedChildGate(call, this.loadRun(call.parent_identity)) ||
          canonicalJson(context.pendingDirective) !== canonicalJson(call.directive)
        )
          throw new GateConflictError(
            "projected reply lost its exact waiting child or parent fence"
          );
        const parent = this.loadRun(call.parent_identity);
        const replyRef = context.selectedArtifacts.at(-1);
        if (
          replyRef === undefined ||
          replyRef.run_id !== parent.identity.run_id ||
          replyRef.kind !== "child-gate-response" ||
          replyRef.producer !== "host:child-workflow-owner" ||
          replyRef.operation_id !== `child-response:${gateId}` ||
          replyRef.content_digest !== responseDigest ||
          replyRef.byte_length !== Buffer.byteLength(responseJson, "utf8") ||
          replyRef.content_schema?.schema_id !== "penny.projected-child-response.v1" ||
          replyRef.content_schema.schema_version !== 1 ||
          canonicalJson(context.snapshot()) !==
            canonicalJson({
              ...parent.snapshot(),
              status: "running",
              pending_directive: call.directive,
              selected_artifacts: [...parent.selectedArtifacts, replyRef],
            })
        )
          throw new GateConflictError(
            "projected reply changed unrelated parent state or lacks its exact response ref"
          );
      }
      const rowValue = this.db
        .prepare(
          "SELECT gate_id, challenge, status, response_digest, response_json FROM gates WHERE run_id = ? AND gate_id = ?"
        )
        .get(context.identity.run_id, gateId);
      const row = rowValue === undefined ? undefined : gateRow(rowValue);
      if (row === undefined) {
        throw new GateConflictError(`unknown gate '${gateId}'`);
      }
      if (row.challenge !== challenge) {
        throw new GateConflictError(`challenge mismatch for gate '${gateId}'`);
      }
      if (row.status === "answered") {
        if (
          storageMode === "digest-only"
            ? row.response_json === null && row.response_digest === responseDigest
            : row.response_json === responseJson
        ) {
          duplicate = true;
          return;
        }
        throw new GateConflictError(`gate '${gateId}' was already answered`);
      }
      const updated = this.db
        .prepare(
          `UPDATE gates
           SET status='answered', response_digest=?, response_json=?, answered_at=?
           WHERE run_id=? AND gate_id=? AND status='pending'`
        )
        .run(
          responseDigest,
          storageMode === "digest-only" ? null : responseJson,
          now(),
          context.identity.run_id,
          gateId
        );
      if (storageMode === "digest-only" && numberValue(updated.changes) !== 1) {
        throw new GateConflictError(`gate '${gateId}' is no longer pending`);
      }
      this.validatePositiveTerminalWrite(context);
      persistedPayload = this.checkpointPayload(context, payload);
      this.updateRun(context);
      this.persistPendingGate(context);
      this.insertEvent(context.identity.run_id, eventType, persistedPayload, now());
    });
    if (duplicate && storageMode === "digest-only") return;
    context.markCheckpointEvidencePersisted();
    this.observe(context, eventType, persistedPayload);
  }

  loadRun(identity: RunIdentity): RunContext {
    const row = this.selectRun(identity.run_id);
    if (row === undefined) {
      throw new CheckpointIdentityError(`unknown run_id '${identity.run_id}'`);
    }
    this.assertIdentityRow(identity, row);
    const context = this.contextFromRunRow(row);
    this.assertIdentity(identity, context.identity);
    return context;
  }

  /** Exact project binding for an owner sharing this control store with an artifact store. */
  assertBoundProject(projectId: string): void {
    this.assertProjectBinding(projectId);
  }

  /** Bounded exact-run owner evidence, precharged before JSON decoding or predicate evaluation. */
  compositionEvidence(
    runId: string,
    maxRecords = 128,
    maxBytes = 16 * 1024 * 1024
  ): {
    readonly events: readonly CheckpointEvent[];
    readonly receipts: readonly { receipt_id: string; sha256: string }[];
    readonly bytes: number;
  } {
    const size = this.db
      .prepare(
        `SELECT
      (SELECT COUNT(*) FROM runs WHERE run_id = ?) +
      (SELECT COUNT(*) FROM events WHERE run_id = ?) + (SELECT COUNT(*) FROM receipts WHERE run_id = ?) AS records,
      (SELECT COALESCE(SUM(length(CAST(context_json AS BLOB))), 0) FROM runs WHERE run_id = ?) +
      (SELECT COALESCE(SUM(length(CAST(payload_json AS BLOB))), 0) FROM events WHERE run_id = ?) +
      (SELECT COALESCE(SUM(length(CAST(result_json AS BLOB))), 0) FROM receipts WHERE run_id = ?) AS bytes`
      )
      .get(runId, runId, runId, runId, runId, runId);
    if (
      size === undefined ||
      sqliteInteger(size, "records", "composition evidence") > Math.min(maxRecords, 128) ||
      sqliteInteger(size, "bytes", "composition evidence") > Math.min(maxBytes, 16 * 1024 * 1024)
    ) {
      throw new CheckpointIdentityError("SPECIFICATION_ASSURANCE_LIMIT_EXCEEDED: owner records");
    }
    const receipts = this.db
      .prepare("SELECT receipt_id, result_json FROM receipts WHERE run_id = ? ORDER BY receipt_id")
      .all(runId)
      .map((row) => ({
        receipt_id: sqliteText(row, "receipt_id", "composition receipt"),
        sha256: sha256(sqliteText(row, "result_json", "composition receipt")),
      }));
    return {
      events: this.events(runId),
      receipts,
      bytes: sqliteInteger(size, "bytes", "composition evidence"),
    };
  }

  loadRunById(runId: string): RunContext | undefined {
    const row = this.selectRun(runId);
    if (row === undefined) {
      return undefined;
    }
    return this.contextFromRunRow(row);
  }

  /**
   * Return an approval binding only when the durable run context and generic
   * gate row agree on the exact approved promotion decision and receipt.
   */
  private promotionApprovalBinding(runId: string): PromotionControlApprovalBinding | undefined {
    const context = this.loadRunById(runId);
    if (
      context === undefined ||
      context.identity.playbook !== "knowledge-base" ||
      String(context.knowledgeBaseData.action ?? "") !== "promote" ||
      (context.stateId !== "awaiting_review" && context.terminalDirective === null) ||
      String(context.knowledgeBaseData.review_decision ?? "") !== "approve"
    ) {
      return undefined;
    }
    const challengeId = String(context.knowledgeBaseData.promotion_challenge_id ?? "");
    const packetSha256 = String(context.knowledgeBaseData.promotion_packet_sha256 ?? "");
    const intentSha256 = String(context.knowledgeBaseData.promotion_decision_intent_sha256 ?? "");
    const receiptId = String(context.knowledgeBaseData.promotion_receipt_id ?? "");
    const receiptSha256 = String(context.knowledgeBaseData.promotion_receipt_sha256 ?? "");
    if (
      challengeId.length === 0 ||
      receiptId.length === 0 ||
      !/^[a-f0-9]{64}$/.test(packetSha256) ||
      !/^[a-f0-9]{64}$/.test(intentSha256) ||
      !/^[a-f0-9]{64}$/.test(receiptSha256)
    ) {
      return undefined;
    }
    const gate = this.db
      .prepare(
        `SELECT challenge, payload_digest, status, response_json
         FROM gates WHERE run_id = ? AND gate_id = ?`
      )
      .get(runId, challengeId);
    const expectedResponse = canonicalJson({
      decision: "approve",
      intent_sha256: intentSha256,
      receipt_id: receiptId,
      receipt_sha256: receiptSha256,
    });
    if (
      gate === undefined ||
      sqliteText(gate, "status", "promotion approval gate") !== "answered" ||
      (context.pendingDirective?.action === "await_user" &&
        sqliteText(gate, "challenge", "promotion approval gate") !==
          context.pendingDirective.challenge) ||
      sqliteText(gate, "payload_digest", "promotion approval gate") !== packetSha256 ||
      sqliteNullableText(gate, "response_json", "promotion approval gate") !== expectedResponse
    ) {
      return undefined;
    }
    return {
      run_id: runId,
      challenge_id: challengeId,
      packet_sha256: packetSha256 as PromotionControlApprovalBinding["packet_sha256"],
      decision: "approve",
      decision_intent_sha256:
        intentSha256 as PromotionControlApprovalBinding["decision_intent_sha256"],
      receipt_id: receiptId,
      receipt_sha256: receiptSha256 as PromotionControlApprovalBinding["receipt_sha256"],
    };
  }

  receiptResultById(receiptId: string): PhaseResult | undefined {
    const rowValue = this.db
      .prepare("SELECT receipt_id, result_json FROM receipts WHERE receipt_id = ?")
      .get(receiptId);
    if (rowValue === undefined) return undefined;
    const row = receiptRow(rowValue);
    return validateContract(PhaseResultSchema, JSON.parse(row.result_json), "stored phase result");
  }

  receiptResult(receipt: ExecutionReceipt): PhaseResult | undefined {
    const rowValue = this.db
      .prepare("SELECT receipt_id, result_json FROM receipts WHERE receipt_id = ?")
      .get(receipt.receipt_id);
    if (rowValue === undefined) {
      return undefined;
    }
    const row = receiptRow(rowValue);
    return validateContract(PhaseResultSchema, JSON.parse(row.result_json), "stored phase result");
  }

  events(runId: string): CheckpointEvent[] {
    return this.eventsAfter(runId, 0);
  }

  /** Indexed suffix read for incremental deterministic projections such as liveness. */
  eventsAfter(runId: string, sequence: number): CheckpointEvent[] {
    if (!Number.isSafeInteger(sequence) || sequence < 0) {
      throw new CheckpointIdentityError("event sequence must be a non-negative safe integer");
    }
    const rows = this.db
      .prepare(
        `SELECT sequence, event_type, payload_json, created_at FROM events
         WHERE run_id = ? AND sequence > ? ORDER BY sequence`
      )
      .all(runId, sequence);
    return rows.map((row) => ({
      sequence: sqliteInteger(row, "sequence", "stored checkpoint event"),
      eventType: sqliteText(row, "event_type", "stored checkpoint event"),
      payload: validateContract(
        CheckpointEventPayloadSchema,
        JSON.parse(sqliteText(row, "payload_json", "stored checkpoint event")),
        "stored checkpoint event payload"
      ),
      createdAt: sqliteText(row, "created_at", "stored checkpoint event"),
    }));
  }

  tableNames(): string[] {
    return (
      this.db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as Array<Record<string, SQLOutputValue>>
    ).map((row) => String(row.name));
  }

  close(): void {
    this.resources.dispose();
  }

  [Symbol.dispose](): void {
    this.close();
  }

  /** Body-free existence projection used by the project retention custodian. */
  hasRunById(runId: string): boolean {
    return this.db.prepare("SELECT 1 FROM runs WHERE run_id = ?").get(runId) !== undefined;
  }

  /**
   * Bounded retention: prune the oldest terminal runs that exceed the retention cap.
   *
   * Terminal statuses are complete, incomplete, error, and cancelled. Non-terminal
   * (running or awaiting_user) runs are never pruned — they may still be resumed.
   * Pruning cascades to events, receipts, and gates via FK ON DELETE CASCADE. The
   * exact deleted run IDs are exposed only after the deletion transaction commits.
   */
  pruneTerminalRuns(): readonly string[] {
    // This method is synchronous and invokes no application callbacks: only other
    // connections can change the store between planning and deletion. Capture the
    // same-connection data_version BEFORE opening the read snapshot, then compare
    // it AFTER acquiring the writer reservation. Any intervening commit invalidates
    // the whole plan (including new consumers, custody holds, calls and keep order).
    const version = this.retentionDataVersion();
    this.db.exec("BEGIN DEFERRED");
    let candidates: readonly string[];
    let witnesses: ReadonlyMap<string, TerminalRetentionWitness>;
    try {
      candidates = this.terminalRunRetentionPlan();
      witnesses = this.countEvictionWitnesses(candidates);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    if (candidates.length === 0) return [];

    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (this.retentionDataVersion() !== version) {
        this.db.exec("ROLLBACK");
        // Retention is opportunistic: a busy project must not spin through repeated
        // full plans and delay service shutdown. The next retention pass replans;
        // preserving excess runs is safe, deleting from a stale snapshot is not.
        return [];
      }
      const deleted: string[] = [];
      const deleteStmt = this.db.prepare("DELETE FROM runs WHERE run_id = ?");
      const remember = this.db.prepare(`INSERT INTO artifact_terminal_writes
        (run_id, status, terminal_sha256, recorded_at) VALUES (?, ?, ?, ?)`);
      for (const runId of candidates) {
        const witness = witnesses.get(runId);
        if (witness !== undefined)
          remember.run(runId, witness.status, witness.digest, witness.writtenAt);
        if (numberValue(deleteStmt.run(runId).changes) !== 1) {
          throw new CheckpointIdentityError("retention candidate disappeared during deletion");
        }
        deleted.push(runId);
      }
      this.db.exec("COMMIT");
      return deleted;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Snapshot the legacy evidence that would otherwise be lost on count eviction. */
  private countEvictionWitnesses(
    candidates: readonly string[]
  ): ReadonlyMap<string, TerminalRetentionWitness> {
    const found = new Map<string, TerminalRetentionWitness>();
    if (candidates.length === 0) return found;
    const checkpoint = this.db.prepare("SELECT * FROM runs WHERE run_id=?");
    const recorded = this.db.prepare(
      "SELECT status, terminal_sha256, recorded_at FROM artifact_terminal_writes WHERE run_id=?"
    );
    for (const runId of candidates) {
      const row = requiredCheckpointValue(checkpoint.get(runId), "retention candidate");
      const witness = this.terminalCheckpointWitness(row);
      const existing = recorded.get(runId);
      if (existing === undefined) {
        if (witness !== undefined) found.set(runId, witness);
      } else if (
        witness === undefined ||
        existing.status !== witness.status ||
        existing.terminal_sha256 !== witness.digest ||
        typeof existing.recorded_at !== "string" ||
        !isExactTimestamp(existing.recorded_at) ||
        existing.recorded_at > witness.writtenAt
      ) {
        throw new CheckpointIdentityError(
          "count retention found inconsistent terminal custody evidence"
        );
      }
    }
    return found;
  }

  private retentionDataVersion(): number {
    return sqliteInteger(
      requiredCheckpointValue(this.db.prepare("PRAGMA main.data_version").get(), "data version"),
      "data_version",
      "retention data version"
    );
  }

  /** Read-snapshot-only planning; no context hydration or history replay in the write phase. */
  private terminalRunRetentionPlan(ageKeep?: ReadonlySet<string>): readonly string[] {
    const terminalStatuses = ["complete", "incomplete", "error", "cancelled"];
    const placeholders = terminalStatuses.map(() => "?").join(", ");
    const keepSet = ageKeep ?? this.countRetentionKeepSet(placeholders, terminalStatuses);
    if (keepSet === null) return [];
    return this.terminalRunCohorts(terminalStatuses, keepSet);
  }

  private countRetentionKeepSet(
    placeholders: string,
    terminalStatuses: readonly string[]
  ): ReadonlySet<string> | null {
    // Most shutdowns have nothing to evict. Do not load contexts, calls or event history,
    // and in particular do not compete for the writer reservation on this path.
    if (
      this.db
        .prepare(`SELECT 1 FROM runs WHERE status IN (${placeholders}) LIMIT 1 OFFSET ?`)
        .get(...terminalStatuses, this.maxRetainedRuns) === undefined
    )
      return null;
    // Keep the newest `maxRetainedRuns` terminal runs; delete the rest.
    // DESC ordering selects the newest first, with insertion order breaking timestamp ties.
    const keep = this.db
      .prepare(
        `SELECT run_id FROM runs
         WHERE status IN (${placeholders})
         ORDER BY updated_at DESC, rowid DESC
         LIMIT ?`
      )
      .all(...terminalStatuses, this.maxRetainedRuns);
    return new Set(keep.map((row) => sqliteText(row, "run_id", "retained orchestration run")));
  }

  private terminalRunCohorts(
    terminalStatuses: readonly string[],
    keepSet: ReadonlySet<string>
  ): readonly string[] {
    // Keep linked parent/child control rows and catalog sessions as an indivisible cohort.
    const runs = this.db.prepare("SELECT run_id, status FROM runs ORDER BY rowid").all();
    // A retired run is never a pruning candidate, even if no custody row pins it.
    const blocked = new Set(
      this.db
        .prepare(
          `
      SELECT run_id FROM runs WHERE playbook = 'knowledge-base'
      UNION SELECT run_id FROM private_inputs WHERE state <> 'discarded'
      UNION SELECT run_id FROM start_admissions WHERE state <> 'terminal'
      UNION SELECT run_id FROM operation_event_groups
      UNION SELECT run_id FROM kb_run_artifacts
    `
        )
        .all()
        .map((row) => sqliteText(row, "run_id", "retention custody blocker"))
    );
    const calls = this.db
      .prepare("SELECT call_id FROM child_workflow_calls ORDER BY call_id")
      .all()
      .map((row) =>
        requiredCheckpointValue(
          this.childWorkflowCall(sqliteText(row, "call_id", "retained child call")),
          "retained child call"
        )
      );
    const parents = new Map(
      calls.map((call) => [call.child_identity.run_id, call.parent_identity.run_id])
    );
    const rootFor = (runId: string): string => {
      const seen = new Set<string>();
      let current = runId;
      while (parents.has(current)) {
        if (seen.has(current))
          throw new CheckpointIdentityError("retention child cohort contains a cycle");
        seen.add(current);
        current = requiredCheckpointValue(parents.get(current), "retention cohort parent");
      }
      return current;
    };
    const groups = new Map<string, string[]>();
    for (const row of runs) {
      const id = sqliteText(row, "run_id", "retention cohort run");
      if (!terminalStatuses.includes(sqliteText(row, "status", "retention cohort status")))
        blocked.add(id);
      const root = rootFor(id);
      const group = groups.get(root) ?? [];
      group.push(id);
      groups.set(root, group);
    }
    // Released, consumed effects are settled. A consumed remote-unknown/quarantine is not.
    for (const row of this.db
      .prepare("SELECT operation_record_id FROM host_operation_calls")
      .all()) {
      const effect = requiredCheckpointValue(
        this.hostOperationCall(sqliteText(row, "operation_record_id", "retained host operation")),
        "retained host operation"
      );
      if (effect.lifecycle !== "consumed" || effect.disposition?.lease_disposition !== "released")
        blocked.add(effect.identity.run_id);
    }
    for (const call of calls) {
      if (call.lifecycle === "consumed") continue;
      const parent = this.loadRun(call.parent_identity);
      const child = this.loadRun(call.child_identity);
      const safelyAbandoned =
        parent.terminalDirective?.action === "cancelled" &&
        child.terminalDirective !== null &&
        call.terminal_sha256 === sha256(canonicalJson(child.terminalDirective)) &&
        ["cancelled", "failed", "terminal_recorded"].includes(call.lifecycle);
      if (!safelyAbandoned) blocked.add(call.parent_identity.run_id);
    }
    // Exact cross-run handoffs pin producer control/gate/receipt evidence for as long as a
    // retained consumer depends on it. Age alone cannot sever an approval/delivery chain.
    const pendingRoots = [...groups]
      .filter(([, members]) => members.some((id) => keepSet.has(id) || blocked.has(id)))
      .map(([root]) => root);
    const visitedRoots = new Set(pendingRoots);
    for (let i = 0; i < pendingRoots.length; i++) {
      const root = requiredCheckpointValue(pendingRoots[i], "retained dependency root");
      for (const id of groups.get(root) ?? [])
        for (const ref of this.retentionSelectedArtifacts(id)) {
          const producerRoot = rootFor(ref.run_id);
          if (!groups.has(producerRoot) || visitedRoots.has(producerRoot)) continue;
          visitedRoots.add(producerRoot);
          pendingRoots.push(producerRoot);
          for (const producer of groups.get(producerRoot) ?? []) blocked.add(producer);
        }
    }
    const candidates: string[] = [];
    for (const [root, members] of groups) {
      if (members.some((id) => keepSet.has(id) || blocked.has(id))) continue;
      // Parent-first order removes the FK-linked calls before their child rows.
      candidates.push(root, ...members.filter((id) => id !== root));
    }
    return candidates;
  }

  /**
   * Validate the compact checkpoint with the canonical codec, without rehydrating a live run
   * or restoring its state visits. Retention needs exact producer refs, not runtime state.
   */
  private retentionSelectedArtifacts(runId: string): readonly ArtifactRef[] {
    const row = requiredCheckpointValue(this.selectRun(runId), "retained dependency run");
    const parsed: unknown = JSON.parse(row.context_json);
    if (row.playbook === "knowledge-base") {
      return orchestrationDurableStateCodec.historicalAdvisorySelectedArtifacts(parsed, row.run_id);
    }
    const projection = orchestrationDurableStateCodec.decodeCheckpoint(parsed, {
      playbook: row.playbook,
    });
    this.assertIdentityRow(projection.identity, row);
    return projection.selected_artifacts;
  }

  private contextForChildWorkflowCall(runId: string): RunContext {
    const row = this.selectRun(runId);
    if (row === undefined) {
      throw new CheckpointIdentityError(`child-workflow linked run '${runId}' is absent`);
    }
    const context = this.contextFromRunRow(row);
    this.assertIdentityRow(context.identity, row);
    return context;
  }

  private projectIdForChildWorkflowCall(): string {
    const row = this.db.prepare("SELECT project_id FROM store_metadata WHERE singleton = 1").get();
    if (row === undefined) {
      throw new CheckpointIdentityError("child-workflow control store lacks a project binding");
    }
    return sqliteText(row, "project_id", "child-workflow control-store project binding");
  }

  private assertRegistrationDigest(context: RunContext, expected: string, label: string): void {
    const binding = context.registrationContractBinding;
    if (
      binding === undefined ||
      binding.registration_name !== context.identity.playbook ||
      binding.registration_sha256 !== expected
    ) {
      throw new CheckpointIdentityError(`${label} is absent or does not match the durable run`);
    }
  }

  private exactProjectedChildGate(record: ChildWorkflowCallRecord, parent: RunContext): boolean {
    const gate = this.contextForChildWorkflowCall(record.child_identity.run_id).pendingDirective;
    return (
      parent.status === "awaiting_user" &&
      gate?.action === "await_user" &&
      canonicalJson(parent.pendingDirective) === canonicalJson(projectChildGate(record, gate))
    );
  }

  private assertChildWorkflowCallLinkage(record: ChildWorkflowCallRecord): void {
    const parent = this.contextForChildWorkflowCall(record.parent_identity.run_id);
    const child = this.contextForChildWorkflowCall(record.child_identity.run_id);
    this.assertIdentity(record.parent_identity, parent.identity);
    this.assertIdentity(record.child_identity, child.identity);
    this.assertRegistrationDigest(
      parent,
      record.parent_registration_sha256,
      "stored parent child-workflow registration"
    );
    this.assertRegistrationDigest(
      child,
      record.child_registration_sha256,
      "stored child child-workflow registration"
    );
    if (
      child.projectRoot !== parent.projectRoot ||
      child.trustProfile !== parent.trustProfile ||
      (record.schema_version === 1 && child.maxSteps !== record.budget.max_steps)
    ) {
      throw new CheckpointIdentityError(
        "stored child-workflow run diverged from its parent trust boundary or legacy step allocation"
      );
    }
    if (this.projectIdForChildWorkflowCall() !== record.policy_binding.project_id) {
      throw new CheckpointIdentityError(
        "stored child-workflow policy project does not match the control-store project"
      );
    }
    const parentCancellationIsDurable =
      parent.status === "cancelled" && parent.terminalDirective?.action === "cancelled";
    if (
      (record.lifecycle === "reserved" ||
        record.lifecycle === "running" ||
        record.lifecycle === "waiting_user" ||
        record.lifecycle === "paused") &&
      canonicalJson(parent.pendingDirective) !== canonicalJson(record.directive) &&
      !(record.lifecycle === "waiting_user" && this.exactProjectedChildGate(record, parent)) &&
      !parentCancellationIsDurable
    ) {
      throw new CheckpointIdentityError(
        "stored child-workflow call is not the parent's exact pending directive"
      );
    }
    if (
      !this.stateVisits(record.parent_identity.run_id).some(
        (visit) =>
          visit.event_sequence === record.parent_visit_sequence &&
          visit.offset === record.parent_visit_offset &&
          visit.state_id === record.parent_state_id
      )
    ) {
      throw new CheckpointIdentityError(
        "stored child-workflow call does not reference an exact durable parent visit"
      );
    }
  }

  private assertInitialChildWorkflowContext(
    context: RunContext,
    record: ChildWorkflowCallRecord
  ): void {
    this.assertNewRunCompletionProtocol(context);
    this.assertIdentity(record.child_identity, context.identity);
    this.assertRegistrationDigest(
      context,
      record.child_registration_sha256,
      "initial child-workflow registration"
    );
    const visits = context.pendingStateVisits();
    if (
      context.status !== "running" ||
      context.stateId !== "intake" ||
      context.previousState !== null ||
      context.stepCount !== 0 ||
      (record.schema_version === 1 && context.maxSteps !== record.budget.max_steps) ||
      context.met ||
      context.pendingDirective !== null ||
      context.pendingBranches.length !== 0 ||
      context.terminalDirective !== null ||
      canonicalJson(visits) !==
        canonicalJson([{ schema_version: 1, state_id: "intake", source: "create" }])
    ) {
      throw new ChildWorkflowCallConflictError(
        "child-workflow context is not the exact unstarted ordinary run"
      );
    }
  }

  private durableContextJson(context: RunContext): string {
    if (context.identity.playbook === "knowledge-base") {
      throw new CheckpointIdentityError("The legacy advisory playbook is retired");
    }
    const checkpoint = orchestrationDurableStateCodec.encodeCheckpoint(context.snapshot());
    return canonicalJson(checkpoint);
  }

  private contextFromRunRow(row: RunRow): RunContext {
    const parsed: unknown = JSON.parse(row.context_json);
    if (row.playbook !== "knowledge-base") {
      const context = RunContext.fromCheckpoint(parsed, { playbook: row.playbook });
      if (
        !isTerminalStatus(context.status) &&
        !this.stateVisits(row.run_id).some((visit) => visit.state_id === context.stateId)
      ) {
        context.restoreCurrentStateVisit();
      }
      return context;
    }
    const projectRoot = this.historicalProjectRoot;
    if (projectRoot === undefined) {
      throw new CheckpointIdentityError(
        "KB durable projection cannot load without the current trusted project root"
      );
    }
    const context = RunContext.fromCheckpoint(parsed, {
      playbook: row.playbook,
      projectRoot,
    });
    this.assertIdentityRow(context.identity, row);
    if (
      !isTerminalStatus(context.status) &&
      !this.stateVisits(row.run_id).some((visit) => visit.state_id === context.stateId)
    ) {
      context.restoreCurrentStateVisit();
    }
    return context;
  }

  private selectRun(runId: string): RunRow | undefined {
    const row = this.db
      .prepare(
        `SELECT run_id, session_id, playbook, engine_owner, schema_version, context_json
         FROM runs WHERE run_id = ?`
      )
      .get(runId);
    return row === undefined ? undefined : runRow(row);
  }

  private assertIdentityRow(identity: RunIdentity, row: RunRow): void {
    if (row.schema_version !== 2 || row.engine_owner !== "typescript") {
      throw new CheckpointIdentityError("stored checkpoint identity is not a TypeScript v2 run");
    }
    this.assertIdentity(identity, {
      schema_version: 2,
      run_id: row.run_id,
      session_id: row.session_id,
      playbook: row.playbook,
      engine_owner: "typescript",
    });
  }

  private assertIdentity(expected: RunIdentity, actual: RunIdentity): void {
    for (const key of [
      "schema_version",
      "run_id",
      "session_id",
      "playbook",
      "engine_owner",
    ] as const) {
      if (expected[key] !== actual[key]) {
        throw new CheckpointIdentityError(
          `checkpoint identity mismatch for ${key}: expected '${expected[key]}', found '${actual[key]}'`
        );
      }
    }
  }

  private updateRun(context: RunContext): void {
    const identity = context.identity;
    const timestamp = now();
    this.recordArtifactTerminalWrite(context, timestamp);
    const result = this.db
      .prepare(
        `UPDATE runs
         SET status=?, state_id=?, context_json=?, updated_at=?
         WHERE run_id=? AND session_id=? AND playbook=?
           AND engine_owner=? AND schema_version=?`
      )
      .run(
        context.status,
        context.stateId,
        this.durableContextJson(context),
        timestamp,
        identity.run_id,
        identity.session_id,
        identity.playbook,
        identity.engine_owner,
        identity.schema_version
      );
    if (numberValue(result.changes) !== 1) {
      const row = this.selectRun(identity.run_id);
      if (row === undefined) {
        throw new CheckpointIdentityError(`unknown run_id '${identity.run_id}'`);
      }
      this.assertIdentityRow(identity, row);
      throw new CheckpointIdentityError(`failed to update checkpoint '${identity.run_id}'`);
    }
  }

  /** Runs inside the checkpoint writer transaction, including when the event or receipt rolls back. */
  private recordArtifactTerminalWrite(
    context: RunContext,
    timestamp: string,
    creating = false
  ): void {
    const { identity, terminalDirective: terminal, status, met, pendingDirective } = context;
    if (
      !isTerminalStatus(status) ||
      terminal === null ||
      terminal.action !== status ||
      terminal.status !== status ||
      terminal.met !== met ||
      canonicalJson(terminal.identity) !== canonicalJson(identity) ||
      pendingDirective === null
    ) {
      if (!creating) this.clearArtifactTerminalWrite(identity.run_id);
      return;
    }
    const serialized = canonicalJson(terminal);
    if (terminal !== pendingDirective && serialized !== canonicalJson(pendingDirective)) {
      if (!creating) this.clearArtifactTerminalWrite(identity.run_id);
      return;
    }
    // A legacy terminal save cannot turn into new evidence. Enroll only creation or a
    // transition from a live checkpoint. An exact replay never moves the recorded time.
    this.db
      .prepare(
        `
      INSERT INTO artifact_terminal_writes (run_id, status, terminal_sha256, recorded_at)
      SELECT ?, ?, ?, ? FROM runs
      WHERE run_id = ? AND (
        ? = 1 OR status IN ('running','awaiting_user') OR
        EXISTS (SELECT 1 FROM artifact_terminal_writes WHERE run_id = runs.run_id)
      )
      ON CONFLICT(run_id) DO UPDATE SET
        status = excluded.status,
        terminal_sha256 = excluded.terminal_sha256,
        recorded_at = max(artifact_terminal_writes.recorded_at, excluded.recorded_at)
      WHERE artifact_terminal_writes.terminal_sha256 <> excluded.terminal_sha256
    `
      )
      .run(
        identity.run_id,
        status,
        sha256(serialized),
        timestamp,
        identity.run_id,
        creating ? 1 : 0
      );
  }

  private clearArtifactTerminalWrite(runId: string): void {
    this.db.prepare("DELETE FROM artifact_terminal_writes WHERE run_id = ?").run(runId);
  }

  private insertEvent(
    runId: string,
    eventType: string,
    payload: Record<string, JsonValue>,
    timestamp: string
  ): void {
    this.db
      .prepare(
        `INSERT INTO events(run_id, sequence, event_type, payload_json, created_at)
         SELECT ?, COALESCE(MAX(sequence), 0) + 1, ?, ?, ?
         FROM events WHERE run_id = ?`
      )
      .run(runId, eventType, canonicalJson(payload), timestamp, runId);
  }

  private insertReceipt(receipt: ExecutionReceipt, result: PhaseResult, branchId: string): void {
    const resultJson = canonicalJson(result);
    const existingValue = this.db
      .prepare("SELECT receipt_id, result_json FROM receipts WHERE receipt_id = ?")
      .get(receipt.receipt_id);
    const existingById = existingValue === undefined ? undefined : receiptRow(existingValue);
    if (existingById !== undefined) {
      if (existingById.result_json === resultJson) {
        return;
      }
      throw new ReceiptConflictError(`receipt_id '${receipt.receipt_id}' has conflicting content`);
    }
    try {
      this.db
        .prepare(
          `INSERT INTO receipts(
            receipt_id, run_id, state_id, branch_id, agent, attempt,
            worker_id, output_digest, result_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          receipt.receipt_id,
          receipt.run_id,
          receipt.state_id,
          branchId,
          receipt.agent,
          receipt.attempt,
          receipt.worker_id,
          receipt.output_digest,
          resultJson,
          now()
        );
    } catch (error) {
      throw new ReceiptConflictError(
        `assignment ${receipt.run_id}/${receipt.state_id}/${branchId}/${receipt.attempt} already has a receipt: ${String(error)}`
      );
    }
  }

  private observe(
    context: RunContext,
    eventType: string,
    payload: Record<string, JsonValue>
  ): void {
    if (this.observer === undefined) {
      return;
    }
    try {
      const event = this.events(context.identity.run_id).at(-1);
      if (event === undefined) {
        return;
      }
      this.observer({
        identity: context.identity,
        status: context.status,
        stateId: context.stateId,
        eventType,
        payload: structuredClone(payload),
        sequence: event.sequence,
        timestamp: event.createdAt,
      });
    } catch {
      // The observability mirror never blocks durable checkpoint truth.
    }
  }

  private persistPendingGate(context: RunContext): void {
    const directive = context.pendingDirective;
    if (directive?.action !== "await_user") {
      return;
    }
    const timestamp = now();
    this.db
      .prepare(
        `INSERT INTO gates(
          run_id, gate_id, state_id, challenge, payload_digest, status, created_at
        ) VALUES (?, ?, ?, ?, ?, 'pending', ?)
        ON CONFLICT(run_id, gate_id) DO NOTHING`
      )
      .run(
        context.identity.run_id,
        directive.gate_id,
        directive.state_id,
        directive.challenge,
        directive.payload_digest,
        timestamp
      );
  }
}
