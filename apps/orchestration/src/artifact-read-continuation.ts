import type {
  ExtensionFactory,
  SessionManager,
  SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { ArtifactRefSchema, validateContract } from "./contracts.js";

const FEEDBACK = "penny.artifact-read-continuation.v1";
const STALL = "penny.artifact-read-stalled.v1";
const UNASSIGNED_FEEDBACK = "penny.artifact-read-unassigned-id.v1";
const ARTIFACT_ID = /art_[a-f0-9]{64}/gu;
/** Bounded so the restated assignment never grows with the number of inputs. */
const MAX_RESTATED_IDS = 16;

export interface ArtifactReadInterval {
  readonly start: number;
  readonly end: number;
}
export interface PendingArtifactRead {
  readonly artifact: string;
  readonly content_digest: string;
  readonly total_bytes: number;
  readonly range: ArtifactReadInterval;
}
interface ReadCall {
  readonly artifact: string;
  readonly start: number;
  readonly end?: number;
}
interface ReadCoverage {
  readonly artifact: string;
  readonly digest: string;
  readonly total: number;
  requested: ArtifactReadInterval[];
  delivered: ArtifactReadInterval[];
  unavailable: ArtifactReadInterval[];
}
export interface ArtifactReadContinuationStatus {
  readonly pending: readonly PendingArtifactRead[];
  readonly stalled: boolean;
  readonly blocked: boolean;
  readonly invalidObservation: boolean;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function offset(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function interval(value: unknown): value is ArtifactReadInterval {
  return record(value) && offset(value.start) && offset(value.end) && value.end >= value.start;
}
function readCall(value: unknown): ReadCall | undefined {
  if (
    !record(value) ||
    typeof value.artifact !== "string" ||
    !/^art_[a-f0-9]{64}$/u.test(value.artifact)
  )
    return undefined;
  if (Object.keys(value).some((key) => key !== "artifact" && key !== "range")) return undefined;
  if (value.range === undefined) return { artifact: value.artifact, start: 0 };
  const range = value.range;
  if (
    !record(range) ||
    !offset(range.start) ||
    (range.end !== undefined && (!offset(range.end) || range.end < range.start)) ||
    Object.keys(range).some((key) => key !== "start" && key !== "end")
  )
    return undefined;
  return {
    artifact: value.artifact,
    start: range.start,
    ...(range.end === undefined ? {} : { end: range.end }),
  };
}
function payload(content: unknown): unknown {
  if (!Array.isArray(content)) return undefined;
  const first: unknown = content[0];
  if (!record(first) || first.type !== "text" || typeof first.text !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(first.text);
    return parsed;
  } catch {
    return undefined;
  }
}
function union(ranges: readonly ArtifactReadInterval[]): ArtifactReadInterval[] {
  const result: ArtifactReadInterval[] = [];
  for (const range of [...ranges].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (range.start === range.end) continue;
    const previous = result[result.length - 1];
    if (previous !== undefined && range.start <= previous.end) {
      result[result.length - 1] = { start: previous.start, end: Math.max(previous.end, range.end) };
    } else result.push(range);
  }
  return result;
}
function subtract(
  requested: readonly ArtifactReadInterval[],
  delivered: readonly ArtifactReadInterval[]
): ArtifactReadInterval[] {
  let remaining = union(requested);
  for (const covered of union(delivered)) {
    remaining = remaining.flatMap((range) => {
      if (covered.end <= range.start || covered.start >= range.end) return [range];
      return [
        ...(covered.start > range.start ? [{ start: range.start, end: covered.start }] : []),
        ...(covered.end < range.end ? [{ start: covered.end, end: range.end }] : []),
      ];
    });
  }
  return remaining;
}
function pending(reads: ReadonlyMap<string, ReadCoverage>): PendingArtifactRead[] {
  return [...reads.values()].flatMap((read) =>
    subtract(read.requested, [...read.delivered, ...read.unavailable]).map((range) => ({
      artifact: read.artifact,
      content_digest: read.digest,
      total_bytes: read.total,
      range,
    }))
  );
}

// Only observed reader failures that make evidence unavailable excuse continuation. Invalid
// arguments, arbitrary error prose and malformed metadata never discharge an existing read.
const UNAVAILABLE = new Set([
  "ARTIFACT_MISSING",
  "ARTIFACT_STORE_CORRUPT",
  "ARTIFACT_CONFIG_INVALID",
  "ARTIFACT_DIGEST_MISMATCH",
  "ARTIFACT_ENCODING_INVALID",
  "ARTIFACT_MEDIA_UNSUPPORTED",
  "ARTIFACT_RESULT_BUDGET_EXCEEDED",
]);

function observedUnavailable(body: Record<string, unknown>): boolean {
  if (body.ok !== false || !record(body.error) || typeof body.error.code !== "string") return false;
  // The reader's budget-failure fallback is deliberately smaller than its V2 envelope.
  // Accept that exact closed form, not arbitrary error-like source metadata.
  if (
    body.error.code === "ARTIFACT_RESULT_BUDGET_EXCEEDED" &&
    Object.keys(body).length === 2 &&
    Object.keys(body.error).length === 1
  )
    return true;
  return (
    body.schema_version === 2 &&
    body.type === "artifact_error" &&
    UNAVAILABLE.has(body.error.code) &&
    body.error.retryable === false &&
    typeof body.error.message === "string"
  );
}

/**
 * Replays raw active-branch entries, NOT compacted model context or source claims. Only
 * successfully started text requests create obligations; unopened inputs and completed
 * subranges are intentionally outside this safeguard. Images are never paginated.
 * This is delivery enforcement, not proof that evidence was understood or a verdict is valid.
 */
export function artifactReadContinuationStatus(
  entries: readonly SessionEntry[]
): ArtifactReadContinuationStatus {
  const calls = new Map<string, ReadCall>();
  const reads = new Map<string, ReadCoverage>();
  let checkpoint: readonly PendingArtifactRead[] | undefined;
  let stalled = false;
  let invalidObservation = false;
  for (const entry of entries) {
    if (entry.type === "custom_message" && entry.customType === FEEDBACK)
      checkpoint = pending(reads);
    if (entry.type !== "message") continue;
    const message = entry.message;
    if (message.role === "assistant") {
      for (const part of message.content) {
        if (part.type !== "toolCall" || part.name !== "artifact_read") continue;
        const call = readCall(part.arguments);
        if (calls.has(part.id)) invalidObservation = true;
        if (call !== undefined) calls.set(part.id, call);
      }
      continue;
    }
    if (message.role !== "toolResult" || message.toolName !== "artifact_read") continue;
    const call = calls.get(message.toolCallId);
    if (call === undefined) continue;
    calls.delete(message.toolCallId);
    const body = payload(message.content);
    if (!record(body)) {
      if (!message.isError) invalidObservation = true;
      continue;
    }
    if (message.isError) {
      if (!observedUnavailable(body)) continue;
      const read = reads.get(call.artifact);
      if (read === undefined) continue;
      const end = call.end ?? read.total;
      if (call.start <= end && end <= read.total)
        read.unavailable = union([...read.unavailable, { start: call.start, end }]);
      continue;
    }
    if (
      body.ok !== true ||
      body.schema_version !== 2 ||
      (body.type !== "artifact_read" && body.type !== "artifact_image")
    ) {
      invalidObservation = true;
      continue;
    }
    try {
      const ref = validateContract(
        ArtifactRefSchema,
        body.artifact_ref,
        "artifact read observation"
      );
      if (
        ref.artifact_id !== call.artifact ||
        ref.content_digest !== body.content_digest ||
        ref.byte_length !== body.total_bytes ||
        !offset(ref.byte_length) ||
        ref.store_ref !== `artifact://sha256/${ref.content_digest}`
      )
        throw new Error("identity mismatch");
      if (body.type === "artifact_image") {
        if (ref.media_type !== "image/png") throw new Error("image identity mismatch");
        continue;
      }
      const requested = body.requested_range;
      const returned = body.returned_range;
      const end = call.end ?? ref.byte_length;
      if (
        !interval(requested) ||
        !interval(returned) ||
        requested.start !== call.start ||
        requested.end !== end ||
        end > ref.byte_length ||
        returned.start !== requested.start ||
        returned.end > end ||
        body.returned_bytes !== returned.end - returned.start ||
        typeof body.content !== "string" ||
        Buffer.byteLength(body.content, "utf8") !== body.returned_bytes ||
        Buffer.from(body.content, "utf8").toString("utf8") !== body.content ||
        body.truncated !== returned.end < end
      )
        throw new Error("range mismatch");
      if (
        returned.end < end
          ? !interval(body.next_range) ||
            body.next_range.start !== returned.end ||
            body.next_range.end !== end
          : body.next_range !== null
      )
        throw new Error("continuation mismatch");
      const read: ReadCoverage = reads.get(call.artifact) ?? {
        artifact: call.artifact,
        digest: ref.content_digest,
        total: ref.byte_length,
        requested: [],
        delivered: [],
        unavailable: [],
      };
      if (read.digest !== ref.content_digest || read.total !== ref.byte_length)
        throw new Error("immutable identity changed");
      read.requested = union([...read.requested, requested]);
      read.delivered = union([...read.delivered, returned]);
      reads.set(call.artifact, read);
    } catch {
      invalidObservation = true;
    }
  }
  const remaining = pending(reads);
  // A genuine failure overlapping previously requested, still-undelivered bytes is a
  // task blocker, not a reason to demand unrelated remaining reads. Later successful
  // delivery clears that blocker. Failures outside the requested work do not excuse it.
  const blocked = [...reads.values()].some((read) =>
    subtract(read.requested, read.delivered).some((gap) =>
      read.unavailable.some((range) => range.start < gap.end && range.end > gap.start)
    )
  );
  if (!blocked && remaining.length > 0 && checkpoint !== undefined) {
    // Progress is new delivery within the PREVIOUSLY missing requested bytes, never
    // tool counts, prose, duplicates, or delivery from an unrelated new request.
    const progressed = checkpoint.some((gap) => {
      const read = reads.get(gap.artifact);
      return (
        read !== undefined &&
        read.digest === gap.content_digest &&
        read.total === gap.total_bytes &&
        read.delivered.some((range) => range.start < gap.range.end && range.end > gap.range.start)
      );
    });
    if (!progressed) stalled = true;
  }
  return { pending: remaining, stalled, blocked, invalidObservation };
}

export interface UnassignedArtifactRead {
  /** The ID the worker actually passed, which the host never assigned. */
  readonly requested: string;
  /** Assigned IDs, closest first, restated from the worker's own host-authored opening. */
  readonly assigned: readonly string[];
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part: unknown) =>
      record(part) && part.type === "text" && typeof part.text === "string" ? part.text : ""
    )
    .join("\n");
}

function hexDistance(left: string, right: string): number {
  let distance = 0;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) distance += 1;
  }
  return distance;
}

/**
 * Detects a worker that read an artifact ID it was never assigned and got ARTIFACT_MISSING,
 * typically a mistyped character in a 64-hex ID. The assigned set is every exact ID in the
 * session's user-role messages, which only the host writes (task and INPUT ARTIFACTS). The
 * feedback restates IDs the worker already holds; it never lists, searches or suggests
 * store contents, so the artifact_read no-discovery contract is unchanged. One correction
 * per session: a repeated miss is then reported by the worker as usual.
 */
export function unassignedArtifactRead(
  entries: readonly SessionEntry[]
): UnassignedArtifactRead | undefined {
  const assigned = new Set<string>();
  const calls = new Map<string, string>();
  const succeeded = new Set<string>();
  const misses: string[] = [];
  for (const entry of entries) {
    if (entry.type === "custom_message" && entry.customType === UNASSIGNED_FEEDBACK) {
      return undefined;
    }
    if (entry.type !== "message") continue;
    const message = entry.message;
    if (message.role === "user") {
      for (const id of textOf(message.content).match(ARTIFACT_ID) ?? []) assigned.add(id);
      continue;
    }
    if (message.role === "assistant") {
      for (const part of message.content) {
        if (part.type !== "toolCall" || part.name !== "artifact_read") continue;
        const call = readCall(part.arguments);
        if (call !== undefined) calls.set(part.id, call.artifact);
      }
      continue;
    }
    if (message.role !== "toolResult" || message.toolName !== "artifact_read") continue;
    const artifact = calls.get(message.toolCallId);
    if (artifact === undefined) continue;
    const body = payload(message.content);
    if (!record(body)) continue;
    if (body.ok === true) {
      succeeded.add(artifact);
      continue;
    }
    if (
      message.isError &&
      observedUnavailable(body) &&
      record(body.error) &&
      body.error.code === "ARTIFACT_MISSING"
    ) {
      misses.push(artifact);
    }
  }
  if (assigned.size === 0) return undefined;
  for (const requested of misses) {
    if (assigned.has(requested)) continue;
    const ranked = [...assigned].sort(
      (left, right) =>
        hexDistance(requested, left) - hexDistance(requested, right) || left.localeCompare(right)
    );
    // A worker that has since read its closest assigned ID corrected itself already.
    if (succeeded.has(ranked[0] ?? "")) continue;
    return { requested, assigned: ranked.slice(0, MAX_RESTATED_IDS) };
  }
  return undefined;
}

export function unassignedArtifactReadFeedback(read: UnassignedArtifactRead): string {
  return [
    `ARTIFACT_ID_NOT_ASSIGNED: ${read.requested} is not one of the artifact IDs in your task, so ARTIFACT_MISSING reflects a copying error, not a missing input.`,
    "Your assigned artifact IDs, closest first:",
    ...read.assigned.map((id) => `- ${id}`),
    "Copy the intended ID character for character from this list or your task and retry artifact_read before deciding anything is missing. Report missing_input only if an assigned ID itself is unavailable. This feedback does not authorize other actions or change the assigned output contract.",
  ].join("\n");
}

export class IncompleteArtifactReadError extends Error {
  readonly code:
    | "ARTIFACT_READ_INCOMPLETE"
    | "ARTIFACT_READ_STALLED"
    | "ARTIFACT_READ_OBSERVATION_INVALID";
  constructor(status: ArtifactReadContinuationStatus) {
    const code = status.invalidObservation
      ? "ARTIFACT_READ_OBSERVATION_INVALID"
      : status.stalled
        ? "ARTIFACT_READ_STALLED"
        : "ARTIFACT_READ_INCOMPLETE";
    super(
      `${code}: requested artifact bytes remain undelivered or could not be verified; worker output was not accepted`
    );
    this.name = "IncompleteArtifactReadError";
    this.code = code;
  }
}

/** Mandatory owner check: Pi reports extension errors and may still resolve prompt(). */
export function assertArtifactReadsComplete(manager: Pick<SessionManager, "getBranch">): void {
  const status = artifactReadContinuationStatus(manager.getBranch());
  if ((!status.blocked && status.pending.length > 0) || status.stalled || status.invalidObservation)
    throw new IncompleteArtifactReadError(status);
}

export const artifactReadContinuationExtension: ExtensionFactory = (pi) => {
  pi.on("agent_before_settle", (event, ctx) => {
    if (event.outcome !== "completed" || ctx.signal?.aborted) return;
    const status = artifactReadContinuationStatus(ctx.sessionManager.getBranch());
    if (status.stalled || status.invalidObservation) {
      return {
        continue: false,
        entries: [...event.entries, { type: "custom", customType: STALL }],
      };
    }
    // The current preview normally ends in assistant text (canContinue=false).
    // Our custom message supplies the runnable context for the requested continuation.
    const next = status.pending[0];
    if (status.blocked || next === undefined) {
      const unassigned = unassignedArtifactRead(ctx.sessionManager.getBranch());
      if (unassigned === undefined) return;
      return {
        continue: true,
        entries: [
          ...event.entries,
          {
            type: "custom_message",
            customType: UNASSIGNED_FEEDBACK,
            display: false,
            content: unassignedArtifactReadFeedback(unassigned),
          },
        ],
      };
    }
    return {
      continue: true,
      entries: [
        ...event.entries,
        {
          type: "custom_message",
          customType: FEEDBACK,
          display: false,
          content: [
            "ARTIFACT_READ_INCOMPLETE: finish the successfully started requested byte intervals before returning a final answer.",
            `There are ${status.pending.length} pending intervals. Start with the exact argument below and follow its next_range. Do not repeat covered bytes or widen scoped requests.`,
            // One actionable gap bounds feedback size independently of the number of inputs.
            JSON.stringify({ artifact: next.artifact, range: next.range }),
            "If a read is genuinely unavailable, report the observed tool failure honestly. This feedback does not authorize other actions or change the assigned output contract.",
          ].join("\n"),
        },
      ],
    };
  });
};
