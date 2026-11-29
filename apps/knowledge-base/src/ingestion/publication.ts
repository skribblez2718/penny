import { isDeepStrictEqual } from "node:util";
import {
  claimMatches,
  reviewMatches,
  type EligibleReview,
  type ReviewedClaim,
} from "./mapping-review.js";
import {
  qualifyPortions,
  type CorpusSnapshot,
  type ExtractionConfig,
  type PortionSource,
  type Qualification,
} from "./publication-qualification.js";

export interface PublicationEntry {
  readonly portionId: string;
  readonly source: PortionSource;
  readonly claim: ReviewedClaim;
}

export interface PublicationBasis {
  readonly target: string;
  readonly head: string;
  readonly corpus: CorpusSnapshot;
  readonly config: ExtractionConfig;
  readonly qualification: Qualification;
  readonly vocabularyPin: string;
  readonly entries: readonly PublicationEntry[];
}

export interface WithdrawalAuthorization {
  readonly review: EligibleReview;
  /** Exact current coverage of the preimage's original and portion, not coverage of a survivor. */
  readonly source: PortionSource;
}

export interface ReviewedWithdrawal extends WithdrawalAuthorization {
  readonly before: PublicationEntry;
}

type Removal = {
  readonly before: PublicationEntry;
  readonly after: null;
  readonly withdrawal: WithdrawalAuthorization;
};

/**
 * Independent observation from the review and typed mapping owners, not derived from
 * the operation/approval. Assertions include exact ordered endpoint bindings. Withdrawals
 * identify the exact current preimage; claim review alone cannot supply a graph preimage.
 */
export interface PublicationEligibilitySource {
  readonly at: Pick<PublicationBasis, "target" | "head" | "corpus" | "config" | "vocabularyPin">;
  readonly assertions: readonly PublicationEntry[];
  readonly withdrawals: readonly ReviewedWithdrawal[];
}

/** One add, remove or replacement. Null denotes absence, not an unchecked preimage. */
export type PublicationChange =
  | { readonly before: null; readonly after: PublicationEntry }
  | { readonly before: PublicationEntry; readonly after: PublicationEntry }
  | Removal;

export interface PublicationOperation {
  /** Unique in the target's operation history; also becomes the new head if applied. */
  readonly id: string;
  readonly actor: string;
  readonly expected: PublicationBasis;
  readonly diff: readonly PublicationChange[];
}

export interface PublicationSnapshot {
  readonly basis: PublicationBasis;
  readonly eligibility: PublicationEligibilitySource | null;
  /** Separate owner-supplied decisions. Exact matching does not authenticate either owner. */
  readonly approval: PublicationOperation | null;
  readonly publishAuthority: PublicationOperation | null;
}

export type PublicationDecision =
  | { kind: "eligible"; next: PublicationBasis }
  | {
      kind: "blocked";
      reason:
        | "basis-drift"
        | "approval"
        | "authority"
        | "invalid-diff"
        | "invalid-qualification"
        | "eligibility-source"
        | "ineligible-withdrawal"
        | "ineligible-survivor";
    };

/**
 * A pure check over typed, immutable local values; ordering is significant in snapshots and
 * operation bindings. Preflight is advisory. Any committer would have to evaluate this on
 * fresh authoritative state under one fence that covers ALL inputs and the resulting write.
 * This module has no committer, storage adapter or mechanism for establishing real grants.
 */
export function evaluatePublication(
  { basis, eligibility, approval, publishAuthority }: PublicationSnapshot,
  operation: PublicationOperation
): PublicationDecision {
  if (!isDeepStrictEqual(basis, operation.expected))
    return { kind: "blocked", reason: "basis-drift" };
  if (!isDeepStrictEqual(approval, operation)) return { kind: "blocked", reason: "approval" };
  if (!isDeepStrictEqual(publishAuthority, operation))
    return { kind: "blocked", reason: "authority" };

  const invalidDiff = { kind: "blocked", reason: "invalid-diff" } satisfies PublicationDecision;
  if (
    !basis.target ||
    !basis.head ||
    !operation.actor ||
    !operation.id ||
    operation.id === basis.head ||
    !operation.diff.length
  )
    return invalidDiff;

  const entries = indexClaims(basis.entries, claimId);
  if (!entries) return invalidDiff;
  const touched = new Set<string>();
  const removed: Removal[] = [];
  for (const change of operation.diff) {
    const { before, after } = change;
    const id = before ? claimId(before) : after && claimId(after);
    if (
      !id ||
      touched.has(id) ||
      (after !== null && claimId(after) !== id) ||
      !isDeepStrictEqual(entries.get(id) ?? null, before) ||
      isDeepStrictEqual(before, after)
    )
      return invalidDiff;
    touched.add(id);
    if (after === null) {
      if (!before) return invalidDiff;
      entries.delete(id);
      removed.push(change);
    } else {
      const { revision } = after.claim.review;
      if (before) {
        const prior = before.claim.review.revision;
        if (
          (revision.disposition !== "keep" && revision.disposition !== "qualify") ||
          revision.previous !== prior.pin ||
          !sameBinding(before.claim, after.claim) ||
          (revision.disposition === "qualify") !== (prior.scope !== revision.scope)
        )
          return invalidDiff;
      } else if (revision.disposition !== "add" || revision.previous !== null) return invalidDiff;
      entries.set(id, after);
    }
  }

  const { target, head, corpus, config, vocabularyPin } = basis;
  if (
    !vocabularyPin ||
    !eligibility ||
    !isDeepStrictEqual(eligibility.at, {
      target,
      head,
      corpus,
      config,
      vocabularyPin,
    })
  )
    return { kind: "blocked", reason: "eligibility-source" };
  const assertions = indexClaims(eligibility.assertions, claimId);
  const withdrawals = indexClaims(eligibility.withdrawals, ({ before }) => claimId(before));
  if (!assertions || !withdrawals) return { kind: "blocked", reason: "eligibility-source" };

  const qualified = qualifyPortions(corpus, config, basis.qualification);
  if (!qualified) return { kind: "blocked", reason: "invalid-qualification" };
  const covered = ({ portionId, source }: Pick<PublicationEntry, "portionId" | "source">) =>
    isDeepStrictEqual(qualified.get(portionId)?.source, source);

  for (const { before, withdrawal } of removed) {
    if (
      !withdrawal ||
      withdrawal.source.originalId !== before.source.originalId ||
      !covered({ portionId: before.portionId, source: withdrawal.source }) ||
      !isDeepStrictEqual(withdrawals.get(claimId(before)), {
        before,
        review: withdrawal.review,
        source: withdrawal.source,
      }) ||
      !withdrawalMatches(withdrawal.review, before, basis)
    )
      return { kind: "blocked", reason: "ineligible-withdrawal" };
  }
  // Check every surviving assertion, even if untouched by the operation.
  for (const [id, entry] of entries) {
    if (
      !covered(entry) ||
      !isDeepStrictEqual(assertions.get(id), entry) ||
      withdrawals.has(id) ||
      !claimMatches(entry.claim, corpus.revision, vocabularyPin)
    )
      return { kind: "blocked", reason: "ineligible-survivor" };
  }
  return {
    kind: "eligible",
    next: { ...basis, head: operation.id, entries: [...entries.values()] },
  };
}

function claimId(entry: PublicationEntry): string {
  return entry.claim.review.revision.claimId;
}

function indexClaims<T>(items: readonly T[], idFor: (item: T) => string): Map<string, T> | null {
  const entries = new Map<string, T>();
  for (const item of items) {
    const id = idFor(item);
    if (!id || entries.has(id)) return null;
    entries.set(id, item);
  }
  return entries;
}

function sameBinding(before: ReviewedClaim, after: ReviewedClaim): boolean {
  return (
    isDeepStrictEqual(before.from, after.from) &&
    isDeepStrictEqual(before.to, after.to) &&
    isDeepStrictEqual(before.relationship, after.relationship)
  );
}

function withdrawalMatches(
  review: EligibleReview,
  before: PublicationEntry,
  basis: PublicationBasis
): boolean {
  const prior = before.claim.review;
  const { revision } = review;
  return (
    reviewMatches(review, basis.corpus.revision, basis.vocabularyPin) &&
    review.decision.intent.historyId === prior.decision.intent.historyId &&
    revision.disposition === "withdraw" &&
    revision.claimId === prior.revision.claimId &&
    revision.previous === prior.revision.pin &&
    revision.scope === prior.revision.scope &&
    isDeepStrictEqual(revision.subject, prior.revision.subject) &&
    isDeepStrictEqual(revision.predicate, prior.revision.predicate) &&
    isDeepStrictEqual(revision.object, prior.revision.object)
  );
}

/** Only an independently authorized, authoritative read may supply a terminal receipt. */
export interface PublicationReceipt {
  readonly operation: PublicationOperation;
  readonly outcome: "applied" | "not-applied";
}

/** Absence is not evidence of abort; this function cannot read or retry a write. */
export function reconcilePublication(
  operation: PublicationOperation,
  receipt: PublicationReceipt | null
): PublicationReceipt["outcome"] | "unknown" {
  if (!receipt || !isDeepStrictEqual(receipt.operation, operation)) return "unknown";
  return receipt.outcome;
}
