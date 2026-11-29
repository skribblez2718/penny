import { isDeepStrictEqual } from "node:util";
import { Value } from "typebox/value";
import type { SourceLocator } from "../provenance-types.js";
import {
  WORK_CHECKPOINT_VERSION,
  readEntries,
  reference,
  usageAdvances,
  usageSchema,
  validOutcome,
  type Attempt,
  type AttemptOutcome,
  type AttemptUsage,
  type SectionRecord,
  type WorkCheckpoint,
} from "./work-checkpoint.js";
import { buildInventory, type WorkInputs } from "./work-inventory.js";

export type { AttemptOutcome, AttemptUsage, BuildPins, WorkCheckpoint } from "./work-checkpoint.js";
export type { WorkInputs } from "./work-inventory.js";

export interface AttemptKey {
  readonly buildId: string;
  readonly sectionId: string;
  readonly number: number;
}

export type AttemptAdmission =
  | { status: "started" | "existing"; attempt: AttemptKey }
  | { status: "blocked" };

export type WorkDisposition =
  | Exclude<AttemptOutcome["kind"], "valid">
  | "untouched"
  | "in-flight"
  | "valid-zero-awaiting-review"
  | "results-awaiting-review"
  | "reviewed-zero"
  | "reviewed-results";

type DispositionCounts = Record<WorkDisposition, number>;

export interface SectionCoverage {
  id: string;
  locator: SourceLocator;
  disposition: WorkDisposition;
  attempts: number;
  reviewedResultRefs: readonly string[];
}

export interface DocumentCoverage {
  id: string;
  path: string;
  digest: string;
  locator: SourceLocator;
  sections: readonly SectionCoverage[];
  dispositions: DispositionCounts;
  attempts: number;
}

export interface WorkCoverage {
  documents: readonly DocumentCoverage[];
  dispositions: DispositionCounts;
  attempts: number;
  /** Exact sums of reported usage and spend, plus attempts with an unknown remainder. */
  usage: { knownUnits: bigint; knownSpend: bigint; uncertainAttempts: number };
}

export interface InterruptedResolution {
  /** Evidence that the interrupted attempt is no longer active. */
  readonly evidenceRef: string;
  readonly usage: AttemptUsage;
  /** Preserve a recovered outcome; otherwise require separate approval for any retry. */
  readonly outcome: AttemptOutcome | "no-reusable-outcome";
}

function disposition(record: SectionRecord | undefined): WorkDisposition {
  if (!record) return "untouched";
  if (record.kind === "withheld") return "withheld";
  const state = record.attempts.at(-1)?.state;
  if (state?.kind === "in-flight") return "in-flight";
  if (state?.kind !== "finished") return "unresolved";
  const { outcome, reviewRef } = state;
  if (outcome.kind !== "valid") return outcome.kind;
  if (outcome.resultRefs.length === 0)
    return reviewRef ? "reviewed-zero" : "valid-zero-awaiting-review";
  return reviewRef ? "reviewed-results" : "results-awaiting-review";
}

function emptyCounts(): DispositionCounts {
  return {
    untouched: 0,
    "in-flight": 0,
    malformed: 0,
    failed: 0,
    partial: 0,
    withheld: 0,
    unresolved: 0,
    "valid-zero-awaiting-review": 0,
    "results-awaiting-review": 0,
    "reviewed-zero": 0,
    "reviewed-results": 0,
  };
}

function checkUsage(before: AttemptUsage, after: AttemptUsage): void {
  if (!Value.Check(usageSchema, after) || !usageAdvances(before, after))
    throw new Error("Invalid or regressing attempt usage");
}

/** A new, untouched ledger for one pinned workset. */
export function createWorkLedger(input: WorkInputs) {
  return ledger(buildInventory(input), new Map());
}

/**
 * Validate decoded JSON from the caller's checkpoint store. The store owns size
 * limits, integrity, and rollback protection. It must provide the latest snapshot.
 * A restored in-flight attempt is interrupted, never eligible for automatic dispatch.
 */
export function reopenWorkLedger(input: WorkInputs, checkpoint: unknown) {
  const inventory = buildInventory(input);
  return ledger(
    inventory,
    readEntries(checkpoint, inventory.pins, inventory.worksetId, inventory.sectionIds)
  );
}

export type WorkLedger = ReturnType<typeof createWorkLedger>;

/** Single-writer bookkeeping, not a scheduler or an effect/persistence adapter. */
function ledger(inventory: ReturnType<typeof buildInventory>, records: Map<string, SectionRecord>) {
  const { pins, worksetId, buildId, sectionIds, documents } = inventory;
  function requireSection(sectionId: string): void {
    if (!sectionIds.has(sectionId)) throw new Error("Unknown work section");
  }
  function requireAttempt(key: AttemptKey): Attempt {
    requireSection(key.sectionId);
    if (key.buildId !== buildId || !Number.isSafeInteger(key.number) || key.number < 1)
      throw new Error("Unknown work attempt");
    const record = records.get(key.sectionId);
    const attempt = record?.kind === "attempted" ? record.attempts[key.number - 1] : undefined;
    if (!attempt) throw new Error("Unknown work attempt");
    return attempt;
  }

  return {
    /** Only `started` admits dispatch. Persist its intent before doing any external work. */
    beginAttempt(sectionId: string, number = 1): AttemptAdmission {
      requireSection(sectionId);
      if (!Number.isSafeInteger(number) || number < 1)
        throw new Error("Invalid work attempt number");
      const record = records.get(sectionId);
      if (record?.kind === "withheld") return { status: "blocked" };
      const attempts = record?.attempts ?? [];
      const attempt = { buildId, sectionId, number };
      if (number <= attempts.length) return { status: "existing", attempt };
      const previous = attempts.at(-1);
      if (
        number !== attempts.length + 1 ||
        (previous &&
          (previous.state.kind !== "reconciled-for-retry" ||
            !previous.state.approvalRef ||
            previous.usage.uncertain))
      ) {
        return { status: "blocked" };
      }
      attempts.push({
        usage: { knownUnits: 0, knownSpend: 0, uncertain: true },
        state: { kind: "in-flight" },
      });
      records.set(sectionId, { kind: "attempted", attempts });
      return { status: "started", attempt };
    },

    withholdSection(sectionId: string, reasonRef: string): void {
      requireSection(sectionId);
      if (!Value.Check(reference, reasonRef)) throw new Error("Invalid withholding reference");
      const record = records.get(sectionId);
      if (record?.kind === "withheld" && record.reasonRef === reasonRef) return;
      if (record) throw new Error("Cannot withhold recorded work");
      records.set(sectionId, { kind: "withheld", reasonRef });
    },

    recordUsage(key: AttemptKey, usage: AttemptUsage): void {
      const attempt = requireAttempt(key);
      if (attempt.state.kind !== "in-flight") throw new Error("Attempt is not in flight");
      checkUsage(attempt.usage, usage);
      attempt.usage = { ...usage };
    },

    finishAttempt(key: AttemptKey, outcome: AttemptOutcome, usage: AttemptUsage): void {
      const attempt = requireAttempt(key);
      if (!validOutcome(outcome)) throw new Error("Invalid attempt outcome");
      checkUsage(attempt.usage, usage);
      const { state } = attempt;
      if (
        state.kind === "finished" &&
        !state.reconciliationRef &&
        isDeepStrictEqual(state.outcome, outcome) &&
        attempt.usage.knownUnits === usage.knownUnits &&
        attempt.usage.knownSpend === usage.knownSpend &&
        attempt.usage.uncertain === usage.uncertain
      )
        return;
      if (state.kind !== "in-flight") throw new Error("Attempt is not in flight");
      attempt.state = { kind: "finished", outcome: structuredClone(outcome) };
      attempt.usage = { ...usage };
    },

    sectionDisposition(sectionId: string): WorkDisposition {
      requireSection(sectionId);
      return disposition(records.get(sectionId));
    },

    interruptAttempt(key: AttemptKey): void {
      const attempt = requireAttempt(key);
      if (attempt.state.kind === "interrupted") return;
      if (attempt.state.kind !== "in-flight") throw new Error("Attempt is not in flight");
      attempt.state = { kind: "interrupted" };
    },

    /** References are assertions by the trusted caller; this ledger does not verify external evidence. */
    reconcileInterrupted(
      key: AttemptKey,
      { evidenceRef, usage, outcome }: InterruptedResolution
    ): void {
      const attempt = requireAttempt(key);
      if (outcome === "no-reusable-outcome" && usage.uncertain)
        throw new Error("Retry reconciliation requires final usage and spend");
      if (attempt.state.kind !== "interrupted") throw new Error("Attempt is not interrupted");
      if (
        !Value.Check(reference, evidenceRef) ||
        (outcome !== "no-reusable-outcome" && !validOutcome(outcome))
      ) {
        throw new Error("Invalid attempt reconciliation");
      }
      checkUsage(attempt.usage, usage);
      attempt.state =
        outcome === "no-reusable-outcome"
          ? { kind: "reconciled-for-retry", reconciliationRef: evidenceRef }
          : { kind: "finished", outcome: structuredClone(outcome), reconciliationRef: evidenceRef };
      attempt.usage = { ...usage };
    },

    /** Approve the next ordinal, not a second dispatch of the interrupted attempt. */
    approveRetry(key: AttemptKey, approvalRef: string): number {
      const { state, usage } = requireAttempt(key);
      if (!Value.Check(reference, approvalRef)) throw new Error("Invalid retry approval reference");
      if (
        usage.uncertain ||
        state.kind !== "reconciled-for-retry" ||
        (state.approvalRef && state.approvalRef !== approvalRef)
      ) {
        throw new Error("Retry requires separate reconciliation and approval");
      }
      state.approvalRef = approvalRef;
      return key.number + 1;
    },

    reviewAttempt(key: AttemptKey, reviewRef: string): void {
      const { state } = requireAttempt(key);
      if (!Value.Check(reference, reviewRef)) throw new Error("Invalid review reference");
      if (
        state.kind !== "finished" ||
        state.outcome.kind !== "valid" ||
        (state.reviewRef && state.reviewRef !== reviewRef)
      ) {
        throw new Error("Review requires an unreviewed valid outcome or the same review");
      }
      state.reviewRef = reviewRef;
    },

    /** Section dispositions roll up to documents without counting the document as another attempt. */
    coverage(): WorkCoverage {
      const dispositions = emptyCounts();
      const usage = { knownUnits: 0n, knownSpend: 0n, uncertainAttempts: 0 };
      let attempts = 0;
      const coveredDocuments = documents.map(({ sections, ...document }) => {
        const documentCounts = emptyCounts();
        let documentAttempts = 0;
        const coveredSections = sections.map((section) => {
          const record = records.get(section.id);
          const status = disposition(record);
          const history = record?.kind === "attempted" ? record.attempts : [];
          const state = history.at(-1)?.state;
          const reviewedResultRefs =
            state?.kind === "finished" && state.reviewRef && state.outcome.kind === "valid"
              ? state.outcome.resultRefs
              : [];
          dispositions[status]++;
          documentCounts[status]++;
          attempts += history.length;
          documentAttempts += history.length;
          for (const attempt of history) {
            usage.knownUnits += BigInt(attempt.usage.knownUnits);
            usage.knownSpend += BigInt(attempt.usage.knownSpend);
            if (attempt.usage.uncertain) usage.uncertainAttempts++;
          }
          return { ...section, disposition: status, attempts: history.length, reviewedResultRefs };
        });
        return {
          ...document,
          sections: coveredSections,
          dispositions: documentCounts,
          attempts: documentAttempts,
        };
      });
      // The bigint total stays exact even if individually safe amounts sum above MAX_SAFE_INTEGER.
      return structuredClone({ documents: coveredDocuments, dispositions, attempts, usage });
    },

    /** Detached, JSON-safe snapshot; the caller owns atomic persistence. */
    checkpoint(): WorkCheckpoint {
      return structuredClone({
        version: WORK_CHECKPOINT_VERSION,
        pins,
        worksetId,
        entries: [...records].map(([sectionId, record]) => ({ sectionId, record })),
      });
    },
  };
}
