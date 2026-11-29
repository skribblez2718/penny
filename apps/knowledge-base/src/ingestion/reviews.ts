import { identity } from "../provenance-source.js";
import { compareRecheckManifests, samePins, type RecheckManifest } from "./recheck-manifest.js";
import {
  assessDependencyRecheck,
  evidenceMatches,
  sameEvidence,
  type RecheckScan,
  type SourceReader,
} from "./recheck.js";
import {
  isKey,
  parseActor,
  parseDecision,
  parseDraft,
  parseVerification,
  proposalFor,
  termKey,
  type DecisionIntent,
  type ProposalIntent,
  type ReviewIntent,
  type RevisionDraft,
  type TermSense,
  type VerifiedActor,
  type VerifiedReviewIntent,
} from "./reviews-contract.js";

export type {
  DecisionIntent,
  Disposition,
  ProposalIntent,
  ReviewIntent,
  ReviewQuote,
  RevisionDraft,
  TermSense,
  VerifiedActor,
  VerifiedReviewIntent,
} from "./reviews-contract.js";

export interface RevisionRecord extends RevisionDraft {
  readonly kind: "revision";
  readonly pin: string;
  readonly claimId: string;
  readonly author: VerifiedActor;
  readonly proofId: string;
}

export interface DecisionRecord {
  readonly kind: "decision";
  readonly pin: string;
  readonly reviewer: VerifiedActor;
  readonly proofId: string;
  readonly intent: DecisionIntent;
}

export type ReviewRecord = RevisionRecord | DecisionRecord;

/** One coherent observation of current authoritative data, not supplied by a proposal or reviewer. */
export interface ReviewSnapshot {
  readonly corpusPin: string;
  readonly vocabularyPin: string;
  /** Resolve a source in this corpus by exact key, never by following a submitted path on disk. */
  sourceText(path: string): string | undefined;
  /** Approve this exact term, sense and type in this vocabulary, not just its label. */
  termApproved(term: TermSense): boolean;
  /** Authoritative, pinned examination lookup; never a receipt supplied by the proposal. */
  withdrawalRecheck?(previous: string, recheckPin: string): WithdrawalRecheck | undefined;
}

export interface WithdrawalRecheck {
  readonly historical: RecheckManifest;
  readonly current: RecheckManifest;
  readonly scan: RecheckScan;
  historicalText: SourceReader;
}

export interface ReviewAccessTarget {
  readonly action: "read-record" | "evaluate";
  readonly historyId: string;
  readonly pin: string;
  readonly revisionPin: string;
  readonly scope: string;
  readonly corpusPin: string;
  readonly vocabularyPin: string;
}

export interface ReviewAuthority {
  /**
   * Verify the reference against the ENTIRE intent and entitlement to that operation on this
   * target, including owner jurisdiction for resolution. Return the authenticated actor, not
   * a caller's asserted label/role, and an authentic non-bearer audit ID for this intent.
   * Neither the audit ID nor a history pin is an acceptable authentication reference.
   * An actor-only verifier uses a journal-issued, non-bearer audit ID.
   */
  verify(reference: string, intent: ReviewIntent): VerifiedReviewIntent | VerifiedActor | undefined;
  /** Authenticate the access reference and authorize the exact target and action. */
  canRead(reference: string, target: ReviewAccessTarget): boolean;
  current(): ReviewSnapshot | undefined;
}

export type ReviewEligibility = { readonly decisionPin: string | null } & (
  | { readonly status: "eligible"; readonly disposition: RevisionDraft["disposition"] }
  | {
      readonly status: "pending";
      readonly reason: "owner-decision-required";
      readonly route: "owner";
    }
  | {
      readonly status: "pending";
      readonly reason: "review-required" | "current-state-unavailable" | "recheck-required";
    }
  | {
      readonly status: "withheld";
      readonly reason:
        | "superseded"
        | "declined"
        | "stale-corpus"
        | "stale-vocabulary"
        | "missing-support"
        | "invalid-evidence"
        | "term-not-approved"
        | "withdrawal-not-supported";
    }
);

export interface ReviewHistory {
  /** Appends a JSON-shaped proposal at the current claim head. References are not stored. */
  appendRevision(draft: unknown, reference: unknown): string | undefined;
  /** Appends a review or resolves an open dispute against the exact decision tip. */
  appendDecision(intent: unknown, reference: unknown): string | undefined;
  /** Returns only the exact immutable entry; callers follow predecessor pins with a check at each read. */
  read(pin: unknown, accessReference: unknown): ReviewRecord | undefined;
  /** Advisory eligibility as of the current observation, never execution or publication authority. */
  eligibility(revisionPin: unknown, accessReference: unknown): ReviewEligibility | undefined;
}

/** Prepare the exact proposal intent for an independent verifier without appending anything. */
export function proposalIntent(historyId: string, input: unknown): ProposalIntent | undefined {
  if (!isKey(historyId)) return;
  const draft = parseDraft(input);
  if (draft) return proposalFor(historyId, draft);
}

interface ReviewState {
  readonly revision: RevisionRecord;
  readonly reviewPrincipals: Set<string>;
  readonly reviewControllers: Set<string>;
  tip: DecisionRecord | undefined;
  accepted: boolean;
  withheld: boolean;
  disputed: boolean;
}

function needsOwner(state: ReviewState): boolean {
  return (
    state.tip?.intent.kind !== "resolve" &&
    (state.disputed ||
      (state.accepted && state.withheld) ||
      state.revision.evidence.contrary.length > 0)
  );
}

function sameController(left: VerifiedActor, right: VerifiedActor): boolean {
  return left.principalId === right.principalId || left.controlId === right.controlId;
}

function withdrawalStatus(
  revision: RevisionRecord,
  previous: ReviewState | undefined,
  snapshot: ReviewSnapshot
): "eligible" | "recheck-required" | "withdrawal-not-supported" {
  const prior = previous?.revision;
  if (
    !prior ||
    prior.disposition === "withdraw" ||
    !prior.evidence.support.length ||
    previous.tip?.intent.decision !== "accept" ||
    needsOwner(previous)
  )
    return "withdrawal-not-supported";

  const { recheckPin } = revision;
  if (!recheckPin) return "recheck-required";
  const input = snapshot.withdrawalRecheck?.(prior.pin, recheckPin);
  if (!input || !samePins(input.current, snapshot)) return "recheck-required";
  const delta = compareRecheckManifests(input.historical, input.current);
  if (!delta) return "recheck-required";
  const result = assessDependencyRecheck(
    delta,
    prior,
    prior,
    input.scan,
    (path) => input.historicalText(path),
    (path) => snapshot.sourceText(path)
  );
  if (result.status !== "complete" || result.pin !== recheckPin) return "recheck-required";
  return result.lastSupportLost &&
    !result.unresolvedContrary &&
    sameEvidence(result.evidence, revision.evidence)
    ? "eligible"
    : "withdrawal-not-supported";
}

function evaluateCurrent(
  state: ReviewState,
  previous: ReviewState | undefined,
  current: () => ReviewSnapshot | undefined
): ReviewEligibility {
  const { revision, tip } = state;
  const decisionPin = tip?.pin ?? null;
  if (needsOwner(state)) {
    return { status: "pending", reason: "owner-decision-required", route: "owner", decisionPin };
  }
  if (!tip) return { status: "pending", reason: "review-required", decisionPin };
  if (tip.intent.decision !== "accept")
    return { status: "withheld", reason: "declined", decisionPin };
  const { disposition } = revision;
  try {
    const snapshot = current();
    if (!snapshot) return { status: "pending", reason: "current-state-unavailable", decisionPin };
    if (revision.corpusPin !== snapshot.corpusPin) {
      return { status: "withheld", reason: "stale-corpus", decisionPin };
    }
    if (revision.vocabularyPin !== snapshot.vocabularyPin) {
      return { status: "withheld", reason: "stale-vocabulary", decisionPin };
    }
    if (!evidenceMatches(revision.evidence, (path) => snapshot.sourceText(path))) {
      return { status: "withheld", reason: "invalid-evidence", decisionPin };
    }
    if (disposition !== "withdraw" && revision.evidence.support.length === 0) {
      return { status: "withheld", reason: "missing-support", decisionPin };
    }
    const approved = (observation: ReviewSnapshot) =>
      [revision.subject, revision.predicate, revision.object].every(
        (term) => observation.termApproved({ ...term }) === true
      );
    if (!approved(snapshot))
      return { status: "withheld", reason: "term-not-approved", decisionPin };
    if (disposition === "withdraw") {
      const result = withdrawalStatus(revision, previous, snapshot);
      if (result === "recheck-required") return { status: "pending", reason: result, decisionPin };
      if (result !== "eligible") return { status: "withheld", reason: result, decisionPin };
      // Examination callbacks may outlast the observation they started under.
      const latest = current();
      if (!latest) return { status: "pending", reason: "current-state-unavailable", decisionPin };
      if (latest.corpusPin !== revision.corpusPin)
        return { status: "withheld", reason: "stale-corpus", decisionPin };
      if (latest.vocabularyPin !== revision.vocabularyPin)
        return { status: "withheld", reason: "stale-vocabulary", decisionPin };
      if (!approved(latest))
        return { status: "withheld", reason: "term-not-approved", decisionPin };
    }
    return { status: "eligible", disposition, decisionPin };
  } catch {
    return { status: "pending", reason: "current-state-unavailable", decisionPin };
  }
}

/**
 * A synchronous, process-local journal. Give each history its own stable namespace; pins
 * select records, not grants. No writer can replace a record. This is not durable custody.
 */
export function createReviewHistory(historyId: string, authority: ReviewAuthority): ReviewHistory {
  if (!isKey(historyId)) throw new Error("Invalid review history namespace");
  const entries = new Map<string, ReviewRecord>();
  const states = new Map<string, ReviewState>();
  const heads = new Map<string, string>();

  function authenticate(
    reference: unknown,
    intent: ReviewIntent
  ): { actor: VerifiedActor; proofId?: string } | undefined {
    if (!isKey(reference) || reference.startsWith("review-audit-v1:")) return;
    try {
      const verified = authority.verify(reference, Object.freeze({ ...intent }));
      const result = parseVerification(verified);
      if (result) return result.proofId !== reference ? result : undefined;
      const actor = parseActor(verified);
      if (actor) return { actor };
    } catch {
      return undefined;
    }
  }

  function appendRevision(input: unknown, reference: unknown): string | undefined {
    const draft = parseDraft(input);
    if (!draft) return;
    const proposal = proposalFor(historyId, draft);
    const verified = authenticate(reference, proposal);
    if (!verified) return;
    const { actor: author } = verified;
    const prior = draft.previous === null ? undefined : states.get(draft.previous);
    const triple = [draft.subject, draft.predicate, draft.object].map(termKey);
    let claimId: string;
    if (draft.disposition === "add") {
      claimId = identity("claim-v1", historyId, triple, draft.scope);
      if (draft.previous !== null || heads.has(claimId)) return;
    } else {
      if (!prior || heads.get(prior.revision.claimId) !== draft.previous || needsOwner(prior))
        return;
      const before = prior.revision;
      if (
        JSON.stringify(triple) !==
        JSON.stringify([before.subject, before.predicate, before.object].map(termKey))
      )
        return;
      // Scope is an exact reference; the reviewer judges the substantive qualification.
      if ((draft.disposition === "qualify") !== (draft.scope !== before.scope)) return;
      claimId = before.claimId;
    }
    const pin = identity(
      "claim-revision-v1",
      claimId,
      proposal.proposalPin,
      author.principalId,
      author.controlId,
      author.capacity
    );
    if (entries.has(pin)) return;
    const proofId = verified.proofId ?? identity("review-audit-v1", pin);
    const revision: RevisionRecord = { ...draft, kind: "revision", pin, claimId, author, proofId };
    entries.set(pin, revision);
    states.set(pin, {
      revision,
      reviewPrincipals: new Set(),
      reviewControllers: new Set(),
      tip: undefined,
      accepted: false,
      withheld: false,
      disputed: false,
    });
    heads.set(claimId, pin);
    return pin;
  }

  function appendDecision(input: unknown, reference: unknown): string | undefined {
    const intent = parseDecision(input);
    if (!intent || intent.historyId !== historyId) return;
    const state = states.get(intent.revisionPin);
    if (!state) return;
    const { revision } = state;
    if (
      intent.scope !== revision.scope ||
      intent.corpusPin !== revision.corpusPin ||
      intent.vocabularyPin !== revision.vocabularyPin ||
      intent.disposition !== revision.disposition
    )
      return;
    const verified = authenticate(reference, intent);
    if (!verified || sameController(verified.actor, revision.author)) return;
    const { actor: reviewer } = verified;
    // Check the tips after verification. No callbacks occur between these checks and the append.
    if (
      heads.get(revision.claimId) !== revision.pin ||
      (state.tip?.pin ?? null) !== intent.previous
    )
      return;
    if (intent.kind === "resolve") {
      if (reviewer.capacity !== "owner" || !state.tip || !needsOwner(state)) return;
    } else if (
      reviewer.capacity === "owner" ||
      state.reviewPrincipals.has(reviewer.principalId) ||
      state.reviewControllers.has(reviewer.controlId)
    )
      return;

    const pin = identity(
      "claim-decision-v1",
      revision.pin,
      intent.previous,
      intent.kind,
      reviewer.principalId,
      reviewer.controlId,
      reviewer.capacity,
      intent.decision,
      intent.reason
    );
    const proofId = verified.proofId ?? identity("review-audit-v1", pin);
    const record: DecisionRecord = { kind: "decision", pin, intent, reviewer, proofId };
    entries.set(pin, record);
    state.tip = record;
    if (intent.kind === "review") {
      state.reviewPrincipals.add(reviewer.principalId);
      state.reviewControllers.add(reviewer.controlId);
      state.accepted ||= intent.decision === "accept";
      state.withheld ||= intent.decision === "withhold";
      state.disputed ||= intent.decision === "dispute";
    }
    return pin;
  }

  function permits(
    reference: unknown,
    action: ReviewAccessTarget["action"],
    pin: string,
    revision: RevisionRecord
  ): boolean {
    if (!isKey(reference) || reference.startsWith("review-audit-v1:")) return false;
    const { scope, corpusPin, vocabularyPin } = revision;
    try {
      return (
        authority.canRead(reference, {
          action,
          historyId,
          pin,
          revisionPin: revision.pin,
          scope,
          corpusPin,
          vocabularyPin,
        }) === true
      );
    } catch {
      return false;
    }
  }

  return {
    appendRevision,
    appendDecision,
    read(pin, accessReference) {
      if (!isKey(pin)) return;
      const entry = entries.get(pin);
      if (!entry) return;
      const revision =
        entry.kind === "revision" ? entry : states.get(entry.intent.revisionPin)?.revision;
      if (revision && permits(accessReference, "read-record", pin, revision))
        return structuredClone(entry);
    },
    eligibility(pin, accessReference) {
      if (!isKey(pin)) return;
      const state = states.get(pin);
      if (!state || !permits(accessReference, "evaluate", pin, state.revision)) return;
      const isHead = () => heads.get(state.revision.claimId) === pin;
      if (!isHead())
        return { status: "withheld", reason: "superseded", decisionPin: state.tip?.pin ?? null };
      const tip = state.tip;
      const prior = state.revision.previous ? states.get(state.revision.previous) : undefined;
      const result = evaluateCurrent(state, prior, () => authority.current());
      // A reentrant authority must not make an out-of-date eligibility result usable.
      if (!isHead())
        return { status: "withheld", reason: "superseded", decisionPin: state.tip?.pin ?? null };
      if (tip !== state.tip)
        return {
          status: "pending",
          reason: "current-state-unavailable",
          decisionPin: state.tip?.pin ?? null,
        };
      return result;
    },
  };
}
