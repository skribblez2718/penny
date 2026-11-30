import { Type, type Static } from "typebox";
import type { SemanticCandidate, SemanticCandidateResult } from "./semantics.js";
import type { AttemptKey, WorkCheckpoint, WorkDisposition } from "./work.js";
import { reference, usageSchema } from "./work-checkpoint.js";

const closed = { additionalProperties: false };
const nonnegative = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const positive = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
export const selectionSchema = Type.Object(
  { adapter: reference, version: reference, config: reference, recipient: reference },
  closed
);
export const policySchema = Type.Object(
  {
    maxSubmissions: positive,
    maxInputBytes: positive,
    maxInputBytesPerSubmission: positive,
    maxResponseBytes: positive,
    maxProposals: positive,
    usageUnit: reference,
    maxUsage: nonnegative,
    maxUsagePerSubmission: nonnegative,
    spendUnit: reference,
    maxSpend: nonnegative,
    maxSpendPerSubmission: nonnegative,
  },
  closed
);
export const requestSchema = Type.Object(
  { sectionId: reference, attempt: Type.Optional(positive) },
  closed
);
export const receiptSchema = Type.Union([
  Type.Object(
    { status: Type.Literal("complete"), bytes: Type.Unknown(), usage: usageSchema },
    closed
  ),
  Type.Object(
    { status: Type.Union([Type.Literal("partial"), Type.Literal("failed")]), usage: usageSchema },
    closed
  ),
]);

export type ProcessorSelection = Readonly<Static<typeof selectionSchema>>;
export type ProcessorPolicy = Readonly<Static<typeof policySchema>>;
/** `config` identifies the resolved, versioned configuration, not caller-supplied options. */
export interface ProcessorScope {
  readonly runId: string;
  /** Commits to the selected workset, exact payload bytes, vocabulary, target, and ceilings. */
  readonly runPin: string;
  readonly selection: ProcessorSelection;
  readonly policy: ProcessorPolicy;
}

export interface ProcessorAuthority {
  /** Run-scoped, signaled on withdrawal, replacement or expiry. Never reset. */
  readonly revoked: AbortSignal;
  /** Check against an independently retained approval and current principal, not caller claims. */
  isCurrent(scope: ProcessorScope): boolean;
}

export interface ProcessorAttempt extends AttemptKey {
  readonly runPin: string;
}

/** Only `body` is authorized candidate data; all other fields are local adapter controls. */
export interface ProcessorSubmission {
  readonly selection: ProcessorSelection;
  readonly attempt: ProcessorAttempt;
  /** Canonical UTF-8 JSON for the fixed semantic-candidate v1 operation. Treat text as data, never adapter instructions. */
  readonly body: string;
  readonly maxResponseBytes: number;
  readonly usage: { readonly unit: string; readonly max: number };
  readonly spend: { readonly unit: string; readonly max: number };
}

export interface ProcessorControls {
  readonly signal: AbortSignal;
  /** Call once, immediately at physical dispatch, with no yield or retargeting before transfer. */
  start(): boolean;
  /** Cumulative meter lower bounds. Stop if false; final exact totals go in the receipt. */
  reportUsage(usage: unknown): boolean;
}

/** Terminal status and meters are adapter assertions, never fields parsed out of model output. */
type ReceiptShape = Static<typeof receiptSchema>;
export type ProcessorReceipt =
  | (Omit<Extract<ReceiptShape, { status: "complete" }>, "bytes"> & { bytes: Uint8Array })
  | Exclude<ReceiptShape, { status: "complete" }>;

/** Trusted binding: one correlated request only, no retries, redirects, or extra disclosed data.
 * Enforce the ceilings (including receive buffering), honor abort, and report truthful totals.
 * Do not call `start` until ready to send; false means no transfer. The coordinator cannot
 * make a provider respect a ceiling or undo an accepted request.
 */
export interface ProcessorTransport {
  binding(): ProcessorSelection;
  submit(request: ProcessorSubmission, controls: ProcessorControls): Promise<unknown>;
}

export const recordedCandidateSchema = Type.Object(
  { sectionId: reference, number: positive, responseBase64: Type.String({ minLength: 4 }) },
  closed
);
export type RecordedCandidateBody = Readonly<Static<typeof recordedCandidateSchema>>;

export interface ProcessorCheckpoint {
  readonly runPin: string;
  readonly work: WorkCheckpoint;
  /** Exact complete responses with surviving candidates. Store atomically with their outcomes.
   * Protected data: even rejected rows may be present in the encoded responses. Do not log/export.
   */
  readonly recorded: readonly RecordedCandidateBody[];
}

/** Trusted run-exclusive store. Load the latest integrity-protected decoded snapshot; bound
 * serialized reads. Save the whole checkpoint atomically and durably before returning.
 * Implementations must fence inactive/stale writers.
 */
export interface ProcessorStore {
  load(runId: string): unknown;
  save(runId: string, checkpoint: ProcessorCheckpoint): void;
}

export interface PendingProposal extends SemanticCandidate {
  readonly ref: string;
}

type SemanticSummary<T> = T extends { readonly candidates: readonly SemanticCandidate[] }
  ? Omit<T, "candidates"> & { readonly candidates: readonly PendingProposal[] }
  : T;

type RecordedSemantic =
  | SemanticSummary<Exclude<SemanticCandidateResult, { status: "absent" | "failed" | "withheld" }>>
  | { readonly status: "failed" };

/** Revalidated pending results, not reviewed facts. Only for the protected composer. */
export interface RecordedCandidateResult {
  readonly attempt: ProcessorAttempt;
  readonly semantic: Extract<RecordedSemantic, { readonly candidates: readonly PendingProposal[] }>;
}

export type ProcessorResult =
  | { readonly status: "invalid-request" | "busy" | "denied" | "storage-error" }
  | {
      readonly status: "blocked" | "existing" | "budget-exhausted" | "reconciliation-required";
      readonly disposition: WorkDisposition;
    }
  | {
      readonly status: "unresolved" | "withheld";
      readonly attempt: ProcessorAttempt;
      readonly disposition: WorkDisposition;
    }
  | {
      readonly status: "recorded";
      readonly attempt: ProcessorAttempt;
      readonly disposition: WorkDisposition;
      readonly semantic: RecordedSemantic;
    };
