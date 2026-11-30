import { isDeepStrictEqual } from "node:util";
import {
  extractionGate,
  prepareExtractionRun,
  type ExtractionRecipient,
  type ExtractionRunInput,
  type ExtractionRunProposal,
  type ExtractionUseAuthority,
} from "./extraction-run-proposal.js";
import {
  createCandidateProcessor,
  type ProcessorStore,
  type ProcessorTransport,
  type RecordedCandidateResult,
} from "./processor.js";
import type { WorkCoverage, WorkDisposition } from "./work.js";

export {
  type ExtractionBinding,
  type ExtractionRecipient,
  type ExtractionRunInput,
  type ExtractionRunProposal,
  type ExtractionUseAuthority,
  type ExtractionUseDecision,
} from "./extraction-run-proposal.js";

/** Local preparation only. Return this to trusted approval tooling, not to the model. */
export function describeExtractionRun(input: ExtractionRunInput): ExtractionRunProposal {
  return prepareExtractionRun(input).proposal;
}

export type ExtractionTransportAccess =
  | {
      readonly status: "ready";
      readonly recipient: ExtractionRecipient;
      readonly transport: ProcessorTransport;
    }
  | { readonly status: "credential-unavailable" | "exact-model-unavailable" };

interface ExtractionOwnerAccess {
  readonly authority: ExtractionUseAuthority;
  /** Fresh exact-run handle to the authoritative protected store. Host closes it in finally. */
  readonly store: ProcessorStore;
}

export interface ExtractionSessionDependencies extends ExtractionOwnerAccess {
  readonly cancelled: AbortSignal;
  /** Host's limit on new section attempts this session; completed attempts don't count again. */
  readonly maxNewSections: number;
  /** Trusted, side-effect-free construction. Keep credentials and egress policy in the adapter.
   * Called only after approval; construction must not perform network I/O or other transfer.
   */
  readonly openTransport: () => ExtractionTransportAccess;
}

export interface ExtractionSessionResult {
  readonly status:
    | "selection-finished"
    | "session-limit"
    | "authority-denied"
    | "cancelled"
    | "credential-unavailable"
    | "qualification-expired"
    | "exact-model-unavailable"
    | "budget-exhausted"
    | "reconciliation-required"
    | "checkpoint-unavailable";
}

/** Trusted primary SDK entry point, not a tool/RPC/CLI. May send approved section bytes.
 * Each invocation walks the same pinned order, admitting only untouched ordinal-one work.
 * Never retries, reconciles, or publishes. `selection-finished` means no work remains to
 * submit, not that every section yielded valid proposals. Inspect dispositions separately.
 */
export async function runExtractionSession(
  input: ExtractionRunInput,
  deps: ExtractionSessionDependencies
): Promise<ExtractionSessionResult> {
  const { captured, proposal, expiresAt } = prepareExtractionRun(input);
  const { maxNewSections, cancelled, openTransport, store } = deps;
  if (
    !Number.isSafeInteger(maxNewSections) ||
    maxNewSections < 1 ||
    typeof openTransport !== "function"
  )
    throw new Error("Extraction requires a session limit and an explicit adapter");
  const { revoked, allowed } = extractionGate(proposal, "transfer", deps.authority);
  const stopReason = () => {
    if (cancelled.aborted) return "cancelled";
    if (!allowed()) return "authority-denied";
    if (Date.now() >= expiresAt) return "qualification-expired";
  };
  const stopped = stopReason();
  if (stopped) return { status: stopped };
  let transport: ProcessorTransport;
  try {
    const opened = openTransport();
    if (opened.status !== "ready") return { status: opened.status };
    if (
      !isDeepStrictEqual(opened.recipient, proposal.recipient) ||
      !isDeepStrictEqual(opened.transport.binding(), proposal.scope.selection)
    )
      return { status: "exact-model-unavailable" };
    transport = opened.transport;
  } catch {
    return { status: "exact-model-unavailable" };
  }
  const afterOpen = stopReason();
  if (afterOpen) return { status: afterOpen };
  try {
    const processor = createCandidateProcessor(captured, {
      store,
      transport,
      cancelled,
      authority: {
        revoked,
        isCurrent: (scope) => scope.runPin === proposal.scope.runPin && stopReason() === undefined,
      },
    });
    const beforeWork = stopReason();
    if (beforeWork) return { status: beforeWork };
    const progress = selectedProgress(proposal, processor.coverage());
    if (
      progress.usage.uncertainAttempts ||
      progress.sections.some(
        ({ disposition }) => disposition === "unresolved" || disposition === "in-flight"
      )
    )
      return { status: "reconciliation-required" };

    let admitted = 0;
    for (const { sectionId, disposition } of progress.sections) {
      if (disposition !== "untouched") continue;
      const stopped = stopReason();
      if (stopped) return { status: stopped };
      if (admitted >= maxNewSections) return { status: "session-limit" };
      const result = await processor.submit({ sectionId });
      switch (result.status) {
        case "recorded":
          admitted++;
          break;
        case "unresolved":
        case "reconciliation-required":
          return { status: "reconciliation-required" };
        case "denied":
        case "withheld":
          return { status: stopReason() ?? "authority-denied" };
        case "budget-exhausted":
          return { status: result.status };
        default:
          return { status: "checkpoint-unavailable" };
      }
    }
    return { status: stopReason() ?? "selection-finished" };
  } catch {
    // The store may have committed an intent before failing. Never try again in this session.
    return { status: "checkpoint-unavailable" };
  }
}

export interface ExtractionProgress {
  readonly sections: readonly {
    readonly sectionId: string;
    readonly disposition: WorkDisposition;
    readonly attempts: number;
  }[];
  readonly usage: Readonly<WorkCoverage["usage"]> & {
    readonly usageUnit: string;
    readonly spendUnit: string;
  };
}

export type ExtractionReviewResult =
  | { readonly status: "authority-denied" | "checkpoint-unavailable" }
  | {
      readonly status: "available";
      readonly progress: ExtractionProgress;
      /** Pending owner data, including surviving partial candidates. Do not log or publish. */
      readonly queue: readonly RecordedCandidateResult[];
    };

function selectedProgress(
  proposal: ExtractionRunProposal,
  coverage: WorkCoverage
): ExtractionProgress {
  const byId = new Map(
    coverage.documents.flatMap(({ sections }) =>
      sections.map((section) => [section.id, section] as const)
    )
  );
  const sections = proposal.sectionIds.map((sectionId) => {
    const row = byId.get(sectionId);
    if (!row) throw new Error("Pinned extraction section missing");
    return { sectionId, disposition: row.disposition, attempts: row.attempts };
  });
  const { usageUnit, spendUnit } = proposal.scope.policy;
  return { sections, usage: { ...coverage.usage, usageUnit, spendUnit } };
}

/** Protected owner read, separately authorized; no API key, SDK runtime, transfer or writes.
 * Use the original run input, even after provider qualification or transfer approval expires.
 */
export function readExtractionReviewQueue(
  input: ExtractionRunInput,
  { authority, store }: ExtractionOwnerAccess
): ExtractionReviewResult {
  const { captured, proposal } = prepareExtractionRun(input);
  const { revoked, allowed } = extractionGate(proposal, "review", authority);
  if (!allowed()) return { status: "authority-denied" };
  try {
    const processor = createCandidateProcessor(captured, {
      store,
      cancelled: revoked,
      authority: {
        revoked,
        isCurrent: (scope) => scope.runPin === proposal.scope.runPin && allowed(),
      },
      transport: {
        binding: () => proposal.scope.selection,
        submit: () => Promise.reject(new Error("Extraction review cannot dispatch")),
      },
    });
    const queue = processor.recordedResults();
    const progress = selectedProgress(proposal, processor.coverage());
    return allowed() ? { status: "available", progress, queue } : { status: "authority-denied" };
  } catch {
    return { status: allowed() ? "checkpoint-unavailable" : "authority-denied" };
  }
}
