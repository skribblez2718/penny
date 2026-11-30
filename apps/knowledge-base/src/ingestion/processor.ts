import { isDeepStrictEqual } from "node:util";
import { Value } from "typebox/value";
import {
  requestSchema,
  type ProcessorAttempt,
  type ProcessorAuthority,
  type ProcessorResult,
  type ProcessorStore,
  type ProcessorSubmission,
  type ProcessorTransport,
  type RecordedCandidateResult,
} from "./processor-contract.js";
import { exchange, zeroUsage } from "./processor-exchange.js";
import { prepareRun, type CapturedProcessorInput, type ProcessorInput } from "./processor-input.js";
import { checkpointHeader, classify, reopenRecordings } from "./processor-replay.js";
import {
  createWorkLedger,
  reopenWorkLedger,
  type AttemptUsage,
  type WorkCheckpoint,
} from "./work.js";

export {
  describeCandidateRun,
  describeCapturedCandidateRun,
  type CapturedProcessorInput,
  type ProcessorInput,
} from "./processor-input.js";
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
  RecordedCandidateBody,
  RecordedCandidateResult,
} from "./processor-contract.js";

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
  input: ProcessorInput | CapturedProcessorInput,
  { authority, cancelled, store, transport }: ProcessorDependencies
) {
  const { work, buildId, sections, scope } = prepareRun(input);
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
  const recordings = reopenRecordings(
    restored?.recorded,
    durableWork,
    sections,
    { runPin, buildId },
    policy
  );
  let busy = false;
  let storageFailed = false;

  function save(recording?: (typeof recordings)[number]): void {
    const snapshot = ledger.checkpoint();
    const recorded = recordings.map(({ body }) => body);
    if (recording) recorded.push(recording.body);
    try {
      store.save(runId, { runPin, work: snapshot, recorded });
      durableWork = snapshot;
      if (recording) recordings.push(recording);
    } catch {
      storageFailed = true;
      throw new Error("Candidate processor checkpoint unavailable");
    }
  }

  function stopped(signal?: AbortSignal): boolean {
    return revoked.aborted || cancelled.aborted || signal?.aborted === true;
  }

  function authorized(signal?: AbortSignal): boolean {
    try {
      return !stopped(signal) && authority.isCurrent(scope) === true && !stopped(signal);
    } catch {
      return false;
    }
  }

  function current(signal?: AbortSignal): boolean {
    try {
      return (
        authorized(signal) && isDeepStrictEqual(transport.binding(), selection) && !stopped(signal)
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
        const { semantic, outcome, recording } = classify(
          received.response,
          selected.context,
          attempt
        );
        ledger.finishAttempt(attempt, outcome, received.usage);
        save(recording && structuredClone(recording));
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

    /** Protected composer only, never a submit/RPC handler. No adapter calls or work admission. */
    recordedResults(): readonly RecordedCandidateResult[] {
      if (storageFailed) throw new Error("Candidate processor checkpoint unavailable");
      if (!authorized()) throw new Error("Candidate processor results not authorized");
      return structuredClone(recordings.map(({ result }) => result));
    },

    coverage() {
      if (storageFailed) throw new Error("Candidate processor checkpoint unavailable");
      return ledger.coverage();
    },
  };
}
