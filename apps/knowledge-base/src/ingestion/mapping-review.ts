import { isDeepStrictEqual } from "node:util";
import { isKey, parseDecision, parseDraft, parseVerification } from "./reviews-contract.js";
import type { DecisionRecord, ReviewHistory, RevisionRecord, TermSense } from "./reviews.js";

export interface EligibleReview {
  readonly revision: RevisionRecord;
  readonly decision: DecisionRecord;
}

export interface ReviewReadAccess {
  readonly evaluate: string;
  readonly revision: string;
  readonly decision: string;
}

/** Advisory observation from the actual journal. Access references are never returned or staged. */
export function readEligibleReview(
  history: Pick<ReviewHistory, "eligibility" | "read">,
  pin: string,
  access: ReviewReadAccess
): EligibleReview | null {
  const before = history.eligibility(pin, access.evaluate);
  if (before?.status !== "eligible" || !before.decisionPin) return null;
  const revision = history.read(pin, access.revision);
  const decision = history.read(before.decisionPin, access.decision);
  if (
    revision?.kind !== "revision" ||
    revision.pin !== pin ||
    decision?.kind !== "decision" ||
    decision.pin !== before.decisionPin ||
    revision.disposition !== before.disposition ||
    !isDeepStrictEqual(before, history.eligibility(pin, access.evaluate))
  )
    return null;
  const review = { revision, decision };
  return reviewMatches(review, revision.corpusPin, revision.vocabularyPin) ? review : null;
}

export function isClaimId(value: unknown): value is string {
  return isKey(value) && /^claim-v1:[a-f0-9]{64}$/u.test(value);
}

/** Check the binding of already authenticated journal records, not the identity of an issuer. */
export function reviewMatches(
  review: EligibleReview,
  corpusPin: string,
  vocabularyPin: string
): boolean {
  const { revision, decision } = review;
  const {
    kind: revisionKind,
    pin: revisionPin,
    author,
    claimId,
    proofId: proposalProof,
    ...draft
  } = revision;
  const {
    kind: decisionKind,
    pin: decisionPin,
    intent,
    reviewer,
    proofId: decisionProof,
    ...extra
  } = decision;
  return (
    isDeepStrictEqual(review, { revision, decision }) &&
    revisionKind === "revision" &&
    decisionKind === "decision" &&
    isClaimId(claimId) &&
    Object.keys(extra).length === 0 &&
    parseDraft(draft) !== undefined &&
    parseDecision(intent) !== undefined &&
    parseVerification({ actor: author, proofId: proposalProof }) !== undefined &&
    parseVerification({ actor: reviewer, proofId: decisionProof }) !== undefined &&
    revision.corpusPin === corpusPin &&
    revision.vocabularyPin === vocabularyPin &&
    intent.scope === revision.scope &&
    intent.corpusPin === corpusPin &&
    intent.vocabularyPin === vocabularyPin &&
    intent.disposition === revision.disposition &&
    intent.decision === "accept" &&
    reviewer.principalId !== author.principalId &&
    reviewer.controlId !== author.controlId &&
    (intent.kind === "resolve" ? reviewer.capacity === "owner" : reviewer.capacity !== "owner") &&
    revisionPin === intent.revisionPin &&
    /^claim-decision-v1:[a-f0-9]{64}$/u.test(decisionPin)
  );
}

/** Canonical, registry-owned identities. A term spelling is not an endpoint identifier. */
export interface ReviewedEndpoint {
  readonly kind: "sense" | "instance";
  readonly namespace: string;
  readonly id: string;
  readonly term: TermSense;
}

export interface ReviewedRelationship {
  readonly namespace: string;
  readonly term: TermSense;
}

/** The mapping authority binds the full ordered tuple to this exact review. */
export interface ReviewedClaim {
  readonly from: ReviewedEndpoint;
  readonly relationship: ReviewedRelationship;
  readonly to: ReviewedEndpoint;
  readonly review: EligibleReview;
}

export function claimMatches(
  claim: ReviewedClaim,
  corpusPin: string,
  vocabularyPin: string
): boolean {
  const { from, to, relationship, review } = claim;
  const { revision } = review;
  return (
    isDeepStrictEqual(claim, { from, to, relationship, review }) &&
    reviewMatches(review, corpusPin, vocabularyPin) &&
    revision.disposition !== "withdraw" &&
    revision.evidence.support.length > 0 &&
    [from, to].every((endpoint) => {
      const { kind, namespace, id, term } = endpoint;
      return (
        (kind === "sense" || kind === "instance") &&
        isKey(namespace) &&
        isKey(id) &&
        isDeepStrictEqual(endpoint, { kind, namespace, id, term })
      );
    }) &&
    isKey(relationship.namespace) &&
    isDeepStrictEqual(relationship, {
      namespace: relationship.namespace,
      term: relationship.term,
    }) &&
    isDeepStrictEqual(from.term, revision.subject) &&
    isDeepStrictEqual(to.term, revision.object) &&
    isDeepStrictEqual(relationship.term, revision.predicate)
  );
}
