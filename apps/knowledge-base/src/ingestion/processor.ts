import { isDeepStrictEqual } from "node:util";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { identity } from "../provenance-source.js";
import {
  requestSchema,
  type ProcessorAttempt,
  type ProcessorAuthority,
  type ProcessorResult,
  type ProcessorStore,
  type ProcessorSubmission,
  type ProcessorTransport,
} from "./processor-contract.js";
import { exchange, zeroUsage, type TerminalResponse } from "./processor-exchange.js";
import { prepareRun, type ProcessorInput } from "./processor-input.js";
import { parseSemanticCandidates, type SemanticContext } from "./semantics.js";
import {
  createWorkLedger,
  reopenWorkLedger,
  type AttemptOutcome,
  type AttemptUsage,
  type WorkCheckpoint,
} from "./work.js";
import { reference } from "./work-checkpoint.js";

export { describeCandidateRun, type ProcessorInput } from "./processor-input.js";
export type {
  PendingProposal,
  ProcessorAttempt,
  ProcessorAuthority,
  ProcessorCheckpoint,
  ProcessorControls,
  ProcessorPolicy,
  ProcessorReceipt,
  ProcessorResult,
  ProcessorScope,
  ProcessorSelection,
  ProcessorStore,
  ProcessorSubmission,
  ProcessorTransport,
} from "./processor-contract.js";

const checkpointHeader = Type.Object(
  { runPin: reference, work: Type.Unknown() },
  { additionalProperties: false }
);

type Recorded = Extract<ProcessorResult, { status: "recorded" }>["semantic"];

function classify(response: TerminalResponse, context: SemanticContext, attempt: ProcessorAttempt) {
  if (response.status === "response-limit") {
    return {
      semantic: { status: "malformed", reason: "limit" } satisfies Recorded,
      outcome: { kind: "malformed" } satisfies AttemptOutcome,
    };
  }
  const parsed = parseSemanticCandidates(response, context);
  let semantic: Recorded;
  let outcome: AttemptOutcome;
  if ("candidates" in parsed) {
    const candidates = parsed.candidates.map((candidate) => ({
      ...candidate,
      ref: identity(
        "pending-candidate-v1",
        context.inputPin,
        attempt.number,
        candidate.proposal.id
      ),
    }));
    semantic = { ...parsed, candidates };
    outcome = {
      kind: parsed.status === "candidates" ? "valid" : "partial",
      resultRefs: candidates.map(({ ref }) => ref),
    };
  } else if (parsed.status === "valid-zero") {
    semantic = parsed;
    outcome = { kind: "valid", resultRefs: [] };
  } else if (parsed.status === "partial") {
    semantic = parsed;
    outcome = { kind: "partial", resultRefs: [] };
  } else if (parsed.status === "malformed") {
    semantic = parsed;
    outcome = { kind: "malformed" };
  } else {
    semantic = { status: "failed" };
    outcome = { kind: "failed" };
  }
  return { semantic, outcome };
}

export interface ProcessorDependencies {
  readonly authority: ProcessorAuthority;
  /** Cancels this run (distinct from cancellation of a single submit call). */
  readonly cancelled: AbortSignal;
  readonly transport: ProcessorTransport;
  readonly store: ProcessorStore;
}

/** Trusted composition point, not an RPC handler. Only submit accepts caller work selectors.
 * Keep maintenance in the trusted owner, including external evidence checks and retry approval.
 */
export function createCandidateProcessor(
  input: ProcessorInput,
  { authority, cancelled, store, transport }: ProcessorDependencies
) {
  const { work, sections, scope } = prepareRun(input);
  const { policy, selection, runId, runPin } = scope;
  const revoked = authority.revoked;
  const restored = store.load(runId);
  if (
    restored !== undefined &&
    (!Value.Check(checkpointHeader, restored) || restored.runPin !== runPin)
  )
    throw new Error("Candidate processor checkpoint binding changed");
  const ledger =
    restored === undefined ? createWorkLedger(work) : reopenWorkLedger(work, restored.work);
  let durableWork = ledger.checkpoint();
  let busy = false;
  let storageFailed = false;
  // A store snapshot from other work cannot expand this run's section selection.
  if (durableWork.entries.some(({ sectionId }) => !sections.has(sectionId)))
    throw new Error("Candidate processor checkpoint section changed");

  function save(): void {
    const snapshot = ledger.checkpoint();
    try {
      store.save(runId, { runPin, work: snapshot });
      durableWork = snapshot;
    } catch {
      storageFailed = true;
      throw new Error("Candidate processor checkpoint unavailable");
    }
  }

  function current(signal?: AbortSignal): boolean {
    const stopped = () => revoked.aborted || cancelled.aborted || signal?.aborted === true;
    if (stopped()) return false;
    try {
      return (
        authority.isCurrent(scope) === true &&
        isDeepStrictEqual(transport.binding(), selection) &&
        !stopped()
      );
    } catch {
      return false;
    }
  }

  function budget(snapshot: WorkCheckpoint, nextBytes: number) {
    let count = 0n;
    let bytes = BigInt(nextBytes);
    let units = BigInt(policy.maxUsagePerSubmission);
    let spend = BigInt(policy.maxSpendPerSubmission);
    let overage = false;
    for (const { sectionId, record } of snapshot.entries) {
      if (record.kind !== "attempted") continue;
      const section = sections.get(sectionId);
      if (!section) throw new Error("Unexpected candidate work section");
      for (const { state, usage } of record.attempts) {
        if (usage.uncertain || state.kind === "in-flight" || state.kind === "interrupted")
          return "reconciliation-required";
        count++;
        bytes += BigInt(section.bytes);
        units += BigInt(usage.knownUnits);
        spend += BigInt(usage.knownSpend);
        overage ||=
          usage.knownUnits > policy.maxUsagePerSubmission ||
          usage.knownSpend > policy.maxSpendPerSubmission;
      }
    }
    if (
      overage ||
      count >= BigInt(policy.maxSubmissions) ||
      nextBytes > policy.maxInputBytesPerSubmission ||
      bytes > BigInt(policy.maxInputBytes) ||
      units > BigInt(policy.maxUsage) ||
      spend > BigInt(policy.maxSpend)
    )
      return "budget-exhausted";
    return "available";
  }

  function maintenance(attempt: ProcessorAttempt, operation: () => void): void {
    if (attempt.runPin !== runPin) throw new Error("Candidate attempt belongs to another run");
    if (busy || storageFailed) throw new Error("Candidate processor unavailable for maintenance");
    busy = true;
    try {
      operation();
      save();
    } finally {
      busy = false;
    }
  }

  return {
    async submit(request: unknown, signal?: AbortSignal): Promise<ProcessorResult> {
      if (!Value.Check(requestSchema, request)) return { status: "invalid-request" };
      const { sectionId, attempt: number = 1 } = request;
      const selected = sections.get(sectionId);
      if (!selected || !current(signal)) return { status: "denied" };
      if (busy) return { status: "busy" };
      if (storageFailed) return { status: "storage-error" };
      busy = true;
      const disposition = () => ledger.sectionDisposition(sectionId);
      try {
        const entry = durableWork.entries.find((item) => item.sectionId === sectionId);
        if (entry?.record.kind === "attempted" && number <= entry.record.attempts.length)
          return { status: "existing", disposition: disposition() };
        const admissionBudget = budget(durableWork, selected.bytes);
        if (admissionBudget !== "available")
          return { status: admissionBudget, disposition: disposition() };
        const admission = ledger.beginAttempt(sectionId, number);
        if (admission.status !== "started")
          return { status: admission.status, disposition: disposition() };
        const attempt: ProcessorAttempt = Object.freeze({ ...admission.attempt, runPin });
        save(); // A crash from here onward must never cause replay of this ordinal.
        const submission: ProcessorSubmission = Object.freeze({
          selection,
          attempt,
          body: selected.body,
          maxResponseBytes: policy.maxResponseBytes,
          usage: Object.freeze({ unit: policy.usageUnit, max: policy.maxUsagePerSubmission }),
          spend: Object.freeze({ unit: policy.spendUnit, max: policy.maxSpendPerSubmission }),
        });
        const received = await exchange(
          transport,
          submission,
          () => current(signal),
          signal ? [revoked, cancelled, signal] : [revoked, cancelled],
          (usage) => {
            ledger.recordUsage(attempt, usage);
            save();
          }
        );
        if (storageFailed) return { status: "storage-error" };
        if (received.kind === "interrupted") {
          ledger.interruptAttempt(attempt);
          save();
          return { status: "unresolved", attempt, disposition: disposition() };
        }
        if (received.kind === "withheld" || !current(signal)) {
          ledger.finishAttempt(
            attempt,
            { kind: "withheld" },
            received.kind === "terminal" ? received.usage : zeroUsage
          );
          save();
          return { status: "withheld", attempt, disposition: disposition() };
        }
        const { semantic, outcome } = classify(received.response, selected.context, attempt);
        ledger.finishAttempt(attempt, outcome, received.usage);
        save();
        if (!current(signal)) return { status: "withheld", attempt, disposition: disposition() };
        return { status: "recorded", attempt, disposition: disposition(), semantic };
      } catch (error) {
        if (storageFailed) return { status: "storage-error" };
        throw error;
      } finally {
        busy = false;
      }
    },

    /** Trusted operator path, after fencing the outstanding operation and verifying final meters. */
    reconcileForRetry(attempt: ProcessorAttempt, evidenceRef: string, usage: AttemptUsage): void {
      maintenance(attempt, () =>
        ledger.reconcileInterrupted(attempt, { evidenceRef, usage, outcome: "no-reusable-outcome" })
      );
    },

    /** Separate trusted approval of the next ordinal. This never dispatches. */
    approveRetry(attempt: ProcessorAttempt, approvalRef: string): number {
      maintenance(attempt, () => {
        ledger.approveRetry(attempt, approvalRef);
      });
      return attempt.number + 1;
    },

    coverage() {
      if (storageFailed) throw new Error("Candidate processor checkpoint unavailable");
      return ledger.coverage();
    },
  };
}
