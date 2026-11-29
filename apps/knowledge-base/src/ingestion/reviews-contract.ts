import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";
import { identity } from "../provenance-source.js";

const closed = { additionalProperties: false };
const key = Type.String({ minLength: 1, maxLength: 512 });
const prose = Type.String({ minLength: 1, maxLength: 4096 });
const digest = Type.String({ pattern: "^[a-f0-9]{64}$", minLength: 64, maxLength: 64 });
const revisionPin = Type.String({ pattern: "^claim-revision-v1:[a-f0-9]{64}$", maxLength: 82 });
const decisionPin = Type.String({ pattern: "^claim-decision-v1:[a-f0-9]{64}$", maxLength: 82 });
const disposition = Type.Union([
  Type.Literal("add"),
  Type.Literal("keep"),
  Type.Literal("qualify"),
  Type.Literal("withdraw"),
]);
const term = Type.Object({ term: key, sense: key, type: key }, closed);
const quote = Type.Object(
  {
    path: key,
    digest,
    start: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    end: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    quote: prose,
  },
  closed
);
// Limit per-record work and output, not the number of reviewed claims in a run.
const quotes = Type.Array(quote, { maxItems: 16 });
const draftSchema = Type.Object(
  {
    previous: Type.Union([Type.Null(), revisionPin]),
    subject: term,
    predicate: term,
    object: term,
    scope: key,
    evidence: Type.Object({ support: quotes, context: quotes, contrary: quotes }, closed),
    corpusPin: key,
    vocabularyPin: key,
    disposition,
    recheckPin: Type.Optional(
      Type.String({ pattern: "^dependency-recheck-v1:[a-f0-9]{64}$", minLength: 86, maxLength: 86 })
    ),
    reason: prose,
  },
  closed
);
const decisionSchema = Type.Object(
  {
    kind: Type.Union([Type.Literal("review"), Type.Literal("resolve")]),
    historyId: key,
    revisionPin,
    previous: Type.Union([Type.Null(), decisionPin]),
    scope: key,
    corpusPin: key,
    vocabularyPin: key,
    disposition,
    decision: Type.Union([
      Type.Literal("accept"),
      Type.Literal("withhold"),
      Type.Literal("dispute"),
    ]),
    reason: prose,
  },
  closed
);
const actorSchema = Type.Object(
  {
    principalId: key,
    controlId: key,
    capacity: Type.Union([Type.Literal("penny"), Type.Literal("human"), Type.Literal("owner")]),
  },
  closed
);

export type TermSense = Readonly<Static<typeof term>>;
/** Exact quote at half-open UTF-16 offsets in the pinned source. */
export type ReviewQuote = Readonly<Static<typeof quote>>;
export type Disposition = Static<typeof disposition>;
export type RevisionDraft = Readonly<
  Omit<Static<typeof draftSchema>, "subject" | "predicate" | "object" | "evidence"> & {
    subject: TermSense;
    predicate: TermSense;
    object: TermSense;
    evidence: Readonly<{
      [Role in keyof Static<typeof draftSchema>["evidence"]]: readonly ReviewQuote[];
    }>;
  }
>;
export type DecisionIntent = Readonly<Static<typeof decisionSchema>>;
/** Canonical identifiers, not display names. controlId identifies common control across aliases/capacities. */
export type VerifiedActor = Readonly<Static<typeof actorSchema>>;
/** Verifier-issued audit identifier for the exact intent; it cannot be used as authentication. */
export interface VerifiedReviewIntent {
  readonly actor: VerifiedActor;
  readonly proofId: string;
}
export interface ProposalIntent {
  readonly kind: "submit";
  readonly historyId: string;
  readonly proposalPin: string;
  readonly scope: string;
  readonly corpusPin: string;
  readonly vocabularyPin: string;
  readonly disposition: Disposition;
}
export type ReviewIntent = ProposalIntent | DecisionIntent;

export function isKey(value: unknown): value is string {
  return Value.Check(key, value) && value.isWellFormed() && value === value.trim();
}

function isProse(value: string): boolean {
  return value.isWellFormed() && value.trim().length > 0;
}

export function termKey(value: TermSense) {
  return [value.term, value.sense, value.type];
}

function quoteKey(value: ReviewQuote) {
  return [value.path, value.digest, value.start, value.end, value.quote];
}

function copyChecked<T extends TSchema>(schema: T, input: unknown): Static<T> | undefined {
  try {
    if (!Value.Check(schema, input)) return;
    const copy = structuredClone(input);
    // Validate what will actually be pinned, not data inherited from the caller's object.
    if (Value.Check(schema, copy)) return copy;
  } catch {
    return undefined;
  }
}

export function parseDraft(input: unknown): RevisionDraft | undefined {
  const value = copyChecked(draftSchema, input);
  if (!value) return;
  const { subject, predicate, object, evidence, scope, corpusPin, vocabularyPin, reason } = value;
  if (
    ![scope, corpusPin, vocabularyPin, ...[subject, predicate, object].flatMap(termKey)].every(
      isKey
    ) ||
    !isProse(reason) ||
    (value.disposition === "withdraw") !== (value.recheckPin !== undefined) ||
    (value.disposition === "withdraw" && evidence.support.length !== 0) ||
    !Object.values(evidence).every((items) =>
      [...items].every(
        (item) =>
          item !== undefined &&
          isKey(item.path) &&
          isProse(item.quote) &&
          item.end - item.start === item.quote.length
      )
    )
  )
    return;
  return value;
}

export function proposalFor(historyId: string, draft: RevisionDraft): ProposalIntent {
  const {
    previous,
    subject,
    predicate,
    object,
    scope,
    evidence,
    corpusPin,
    vocabularyPin,
    disposition,
    recheckPin,
    reason,
  } = draft;
  const proposalPin = identity(
    "claim-proposal-v1",
    historyId,
    previous,
    [subject, predicate, object].map(termKey),
    scope,
    evidence.support.map(quoteKey),
    evidence.context.map(quoteKey),
    evidence.contrary.map(quoteKey),
    corpusPin,
    vocabularyPin,
    disposition,
    reason,
    ...(recheckPin === undefined ? [] : [recheckPin])
  );
  return { kind: "submit", historyId, proposalPin, scope, corpusPin, vocabularyPin, disposition };
}

export function parseDecision(input: unknown): DecisionIntent | undefined {
  const value = copyChecked(decisionSchema, input);
  if (!value) return;
  if (
    ![value.historyId, value.scope, value.corpusPin, value.vocabularyPin].every(isKey) ||
    !isProse(value.reason)
  )
    return;
  if (value.kind === "resolve" && value.decision === "dispute") return;
  return value;
}

const verificationSchema = Type.Object({ actor: actorSchema, proofId: key }, closed);

export function parseVerification(value: unknown): VerifiedReviewIntent | undefined {
  const copy = copyChecked(verificationSchema, value);
  if (copy && [copy.proofId, copy.actor.principalId, copy.actor.controlId].every(isKey))
    return copy;
}

export function parseActor(value: unknown): VerifiedActor | undefined {
  const copy = copyChecked(actorSchema, value);
  if (copy && [copy.principalId, copy.controlId].every(isKey)) return copy;
}
