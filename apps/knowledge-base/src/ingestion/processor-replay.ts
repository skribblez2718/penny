import { isDeepStrictEqual } from "node:util";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { identity, sha256 } from "../provenance-source.js";
import { denseList } from "./capture-contract.js";
import {
  recordedCandidateSchema,
  type ProcessorAttempt,
  type ProcessorPolicy,
  type ProcessorResult,
  type RecordedCandidateBody,
  type RecordedCandidateResult,
} from "./processor-contract.js";
import type { TerminalResponse } from "./processor-exchange.js";
import type { PreparedSection } from "./processor-input.js";
import { parseSemanticCandidates, type SemanticContext } from "./semantics.js";
import type { AttemptOutcome, WorkCheckpoint } from "./work.js";
import { reference } from "./work-checkpoint.js";

export const checkpointHeader = Type.Object(
  { runPin: reference, work: Type.Unknown(), recorded: Type.Optional(Type.Unknown()) },
  { additionalProperties: false }
);

type RecordedSemantic = Extract<ProcessorResult, { status: "recorded" }>["semantic"];

interface Recording {
  readonly body: RecordedCandidateBody;
  readonly result: RecordedCandidateResult;
}

export function classify(
  response: TerminalResponse,
  context: SemanticContext,
  attempt: ProcessorAttempt
): { semantic: RecordedSemantic; outcome: AttemptOutcome; recording?: Recording } {
  if (response.status === "response-limit") {
    return { semantic: { status: "malformed", reason: "limit" }, outcome: { kind: "malformed" } };
  }
  const parsed = parseSemanticCandidates(response, context);
  if ("candidates" in parsed) {
    if (response.status !== "complete")
      throw new Error("Candidate body requires a complete response");
    const responseBase64 = Buffer.from(response.bytes).toString("base64");
    const responseDigest = sha256(responseBase64);
    const candidates = parsed.candidates.map((candidate) => ({
      ...candidate,
      ref: identity(
        "pending-candidate-v2",
        attempt.runPin,
        context.inputPin,
        attempt.number,
        candidate.proposal.id,
        responseDigest
      ),
    }));
    const semantic = { ...parsed, candidates };
    return {
      semantic,
      outcome: {
        kind: parsed.status === "candidates" ? "valid" : "partial",
        resultRefs: candidates.map(({ ref }) => ref),
      },
      recording: {
        body: { sectionId: attempt.sectionId, number: attempt.number, responseBase64 },
        result: { attempt, semantic },
      },
    };
  }
  if (parsed.status === "valid-zero")
    return { semantic: parsed, outcome: { kind: "valid", resultRefs: [] } };
  if (parsed.status === "partial")
    return { semantic: parsed, outcome: { kind: "partial", resultRefs: [] } };
  if (parsed.status === "malformed") return { semantic: parsed, outcome: { kind: "malformed" } };
  return { semantic: { status: "failed" }, outcome: { kind: "failed" } };
}

/** Join persisted bodies one-to-one with terminal ledger outcomes and recheck against the run's
 * admitted originals. A refs-only legacy save with candidate results cannot be recovered safely.
 */
export function reopenRecordings(
  saved: unknown,
  work: WorkCheckpoint,
  sections: ReadonlyMap<string, PreparedSection>,
  binding: Pick<ProcessorAttempt, "runPin" | "buildId">,
  policy: ProcessorPolicy
): Recording[] {
  const corrupt = () => new Error("Candidate processor checkpoint results inconsistent");
  const retained = new Map<string, { attempt: ProcessorAttempt; outcome: AttemptOutcome }>();
  let attempts = 0n;
  let inputBytes = 0n;
  for (const { sectionId, record } of work.entries) {
    const section = sections.get(sectionId);
    if (!section) throw new Error("Candidate processor checkpoint section changed");
    if (record.kind !== "attempted") continue;
    attempts += BigInt(record.attempts.length);
    inputBytes += BigInt(record.attempts.length) * BigInt(section.bytes);
    if (section.bytes > policy.maxInputBytesPerSubmission) throw corrupt();
    for (const [index, { state, usage }] of record.attempts.entries()) {
      if (state.kind !== "finished") continue;
      if (
        state.outcome.kind === "unresolved" ||
        state.reconciliationRef !== undefined ||
        state.reviewRef !== undefined ||
        usage.uncertain ||
        usage.knownUnits > policy.maxUsagePerSubmission ||
        usage.knownSpend > policy.maxSpendPerSubmission
      )
        throw corrupt();
      if ("resultRefs" in state.outcome && state.outcome.resultRefs.length) {
        const attempt = { ...binding, sectionId, number: index + 1 };
        retained.set(sectionId, { attempt, outcome: state.outcome });
      }
    }
  }
  if (attempts > BigInt(policy.maxSubmissions) || inputBytes > BigInt(policy.maxInputBytes))
    throw corrupt();

  const bodies = saved === undefined ? [] : saved;
  if (!denseList(bodies, retained.size)) throw corrupt();
  const maxEncodedLength = 4 * Math.ceil(policy.maxResponseBytes / 3);
  const recordings: Recording[] = [];
  for (const body of bodies) {
    if (
      !Value.Check(recordedCandidateSchema, body) ||
      body.responseBase64.length > maxEncodedLength
    )
      throw corrupt();
    const expected = retained.get(body.sectionId);
    const section = sections.get(body.sectionId);
    if (!expected || !section || expected.attempt.number !== body.number) throw corrupt();
    const bytes = Buffer.from(body.responseBase64, "base64");
    if (bytes.length > policy.maxResponseBytes || bytes.toString("base64") !== body.responseBase64)
      throw corrupt();
    const replayed = classify({ status: "complete", bytes }, section.context, expected.attempt);
    if (!replayed.recording || !isDeepStrictEqual(replayed.outcome, expected.outcome))
      throw corrupt();
    recordings.push(replayed.recording);
    retained.delete(body.sectionId);
  }
  return recordings;
}
