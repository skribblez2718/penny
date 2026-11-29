import { isDeepStrictEqual } from "node:util";
import { readEligibleReview, type ReviewReadAccess } from "../src/ingestion/mapping-review.js";
import {
  createReviewHistory,
  proposalIntent,
  type DecisionIntent,
  type DecisionRecord,
  type ReviewAuthority,
  type ReviewIntent,
  type ReviewSnapshot,
  type RevisionDraft,
  type RevisionRecord,
  type VerifiedActor,
} from "../src/ingestion/reviews.js";

export function present<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Missing synthetic fixture value");
  return value;
}

const author = {
  principalId: "fixture-author",
  controlId: "controller-a",
  capacity: "penny",
} satisfies VerifiedActor;
const reviewer = {
  principalId: "fixture-reviewer",
  controlId: "controller-b",
  capacity: "human",
} satisfies VerifiedActor;
const owner = {
  principalId: "fixture-owner",
  controlId: "controller-c",
  capacity: "owner",
} satisfies VerifiedActor;

export function syntheticHistory(historyId: string, initial: ReviewSnapshot) {
  let sequence = 0;
  let snapshot = initial;
  const issued = new Map<string, { intent: ReviewIntent; actor: VerifiedActor }>();
  const readers = new Map<string, Parameters<ReviewAuthority["canRead"]>[1]>();
  const history = createReviewHistory(historyId, {
    current: () => snapshot,
    verify: (reference, intent) => {
      const issuedIntent = issued.get(reference);
      if (issuedIntent && isDeepStrictEqual(issuedIntent.intent, intent))
        return {
          actor: issuedIntent.actor,
          proofId: `audit-${historyId}-${reference.split("-").at(-1)}`,
        };
    },
    canRead: (reference, target) => isDeepStrictEqual(readers.get(reference), target),
  });
  function issue(intent: ReviewIntent, actor: VerifiedActor) {
    const ref = `fixture-issued-${++sequence}`;
    issued.set(ref, { intent, actor });
    return ref;
  }
  function readAccess(
    draft: RevisionDraft,
    revisionPin: string,
    action: "evaluate" | "read-record",
    pin = revisionPin
  ) {
    const ref = `fixture-access-${++sequence}`;
    const { scope, corpusPin, vocabularyPin } = draft;
    readers.set(ref, { action, historyId, pin, revisionPin, scope, corpusPin, vocabularyPin });
    return ref;
  }
  function submit(draft: RevisionDraft): RevisionRecord {
    const pin = present(
      history.appendRevision(draft, issue(present(proposalIntent(historyId, draft)), author))
    );
    const record = history.read(pin, readAccess(draft, pin, "read-record"));
    if (record?.kind !== "revision") throw new Error("Missing fixture revision");
    return record;
  }
  function decide(
    revision: RevisionRecord,
    decision: DecisionIntent["decision"],
    previous: DecisionRecord | null = null
  ) {
    const { pin: revisionPin, scope, corpusPin, vocabularyPin, disposition } = revision;
    const intent = {
      kind: previous ? "resolve" : "review",
      decision,
      previous: previous?.pin ?? null,
      historyId,
      revisionPin,
      scope,
      corpusPin,
      vocabularyPin,
      disposition,
      reason: "Exact synthetic review.",
    } satisfies DecisionIntent;
    const pin = present(history.appendDecision(intent, issue(intent, previous ? owner : reviewer)));
    const access: ReviewReadAccess = {
      evaluate: readAccess(revision, revisionPin, "evaluate"),
      revision: readAccess(revision, revisionPin, "read-record"),
      decision: readAccess(revision, revisionPin, "read-record", pin),
    };
    const record = history.read(pin, access.decision);
    if (record?.kind !== "decision") throw new Error("Missing fixture decision");
    return { access, record };
  }
  return {
    history,
    submit,
    decide,
    current: (next: ReviewSnapshot) => {
      snapshot = next;
    },
    accept: (revision: RevisionRecord) => {
      const { access } = decide(revision, "accept");
      return present(readEligibleReview(history, revision.pin, access));
    },
  };
}
