import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import {
  createReviewHistory,
  proposalIntent,
  type DecisionIntent,
  type ReviewAccessTarget,
  type ReviewAuthority,
  type ReviewIntent,
  type ReviewQuote,
  type ReviewSnapshot,
  type RevisionDraft,
  type RevisionRecord,
  type VerifiedActor,
} from "../src/ingestion/reviews.js";

const historyId = "synthetic-rules";
const path = "synthetic.md";
const support = "🟣 Tiles can be stacked.";
const context = "Only in the test tray.";
const contrary = "Some tiles cannot be stacked.";
const text = [support, context, contrary].join("\n");
const digest = createHash("sha256").update(text).digest("hex");
const author = {
  principalId: "builder",
  controlId: "control-builder",
  capacity: "penny",
} satisfies VerifiedActor;
const penny = {
  principalId: "agent",
  controlId: "control-agent",
  capacity: "penny",
} satisfies VerifiedActor;
const human = {
  principalId: "reader",
  controlId: "control-reader",
  capacity: "human",
} satisfies VerifiedActor;
const owner = {
  principalId: "arbiter",
  controlId: "control-arbiter",
  capacity: "owner",
} satisfies VerifiedActor;

function quote(value: string): ReviewQuote {
  const start = text.indexOf(value);
  return { path, digest, start, end: start + value.length, quote: value };
}

const draft: RevisionDraft = {
  previous: null,
  subject: { term: "tile", sense: "flat-piece", type: "part" },
  predicate: { term: "can be", sense: "permits", type: "relation" },
  object: { term: "stacked", sense: "vertical-pile", type: "state" },
  scope: "test-tray",
  evidence: { support: [quote(support)], context: [quote(context)], contrary: [] },
  corpusPin: "synthetic-corpus-1",
  vocabularyPin: "synthetic-vocabulary-1",
  disposition: "add",
  reason: "Record the test-tray rule.",
};

function present<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Expected a value in the synthetic ledger");
  return value;
}

function setup() {
  // These isolated issuers are independent of the ledger. References are inert lookup IDs,
  // not bearer credentials from any real authenticator. The verifier checks the whole intent.
  const issuers = {
    penny: new Map<string, { intent: ReviewIntent; actor: VerifiedActor; proofId: string }>(),
    human: new Map<string, { intent: ReviewIntent; actor: VerifiedActor; proofId: string }>(),
    owner: new Map<string, { intent: ReviewIntent; actor: VerifiedActor; proofId: string }>(),
  };
  let sequence = 0;
  const readers = new Map<string, ReviewAccessTarget>();
  const allowedTerms = [draft.subject, draft.predicate, draft.object];
  const snapshot: ReviewSnapshot = {
    corpusPin: draft.corpusPin,
    vocabularyPin: draft.vocabularyPin,
    sourceText: (key) => (key === path ? text : undefined),
    termApproved: (term) => allowedTerms.some((entry) => isDeepStrictEqual(entry, term)),
  };
  let current: ReviewSnapshot | undefined = snapshot;
  const authority: ReviewAuthority = {
    verify(reference, expected) {
      const [channel] = reference.split(":");
      if (channel !== "penny" && channel !== "human" && channel !== "owner") return;
      const receipt = issuers[channel].get(reference);
      if (!receipt || !isDeepStrictEqual(receipt.intent, expected)) return;
      if (channel === "owner" && expected.scope !== "test-tray") return;
      return { actor: receipt.actor, proofId: receipt.proofId };
    },
    canRead(reference, target) {
      return isDeepStrictEqual(readers.get(reference), target);
    },
    current: () => current,
  };
  const history = createReviewHistory(historyId, authority);

  function issue(intent: ReviewIntent, actor: VerifiedActor) {
    const reference = `${actor.capacity}:synthetic-${++sequence}`;
    issuers[actor.capacity].set(reference, {
      intent: structuredClone(intent),
      actor,
      proofId: `audit-synthetic-${sequence}`,
    });
    return reference;
  }

  function grant(target: ReviewAccessTarget): string {
    const reference = `access-${++sequence}`;
    readers.set(reference, target);
    return reference;
  }

  function accessFor(
    revision: RevisionRecord,
    action: ReviewAccessTarget["action"],
    pin = revision.pin
  ) {
    const { scope, corpusPin, vocabularyPin } = revision;
    return grant({
      action,
      historyId,
      pin,
      revisionPin: revision.pin,
      scope,
      corpusPin,
      vocabularyPin,
    });
  }

  function submit(input: RevisionDraft, actor: VerifiedActor = author): string | undefined {
    return history.appendRevision(input, issue(present(proposalIntent(historyId, input)), actor));
  }

  function add(input: RevisionDraft = draft, actor: VerifiedActor = author): RevisionRecord {
    const pin = present(submit(input, actor));
    const { scope, corpusPin, vocabularyPin } = input;
    const ref = grant({
      action: "read-record",
      historyId,
      pin,
      revisionPin: pin,
      scope,
      corpusPin,
      vocabularyPin,
    });
    const record = present(history.read(pin, ref));
    if (record.kind !== "revision") throw new Error("Expected a revision");
    return record;
  }

  function intentFor(
    revision: RevisionRecord,
    patch: Partial<DecisionIntent> = {}
  ): DecisionIntent {
    const { scope, disposition, corpusPin, vocabularyPin } = revision;
    return {
      kind: "review",
      historyId,
      revisionPin: revision.pin,
      previous: null,
      disposition,
      scope,
      corpusPin,
      vocabularyPin,
      decision: "accept",
      reason: "Checked the exact claim and evidence.",
      ...patch,
    };
  }

  function decide(
    revision: RevisionRecord,
    actor: VerifiedActor,
    patch: Partial<DecisionIntent> = {}
  ): string {
    const intent = intentFor(revision, patch);
    return present(history.appendDecision(intent, issue(intent, actor)));
  }

  return {
    history,
    authority,
    issue,
    submit,
    add,
    grant,
    accessFor,
    intentFor,
    decide,
    snapshot,
    setCurrent(value: ReviewSnapshot | undefined) {
      current = value;
    },
    eligibility(revision: RevisionRecord) {
      return history.eligibility(revision.pin, accessFor(revision, "evaluate"));
    },
  };
}

const eligibility = (disposition: RevisionDraft["disposition"], decisionPin: string) => ({
  status: "eligible",
  disposition,
  decisionPin,
});

describe("offline review history", () => {
  it.each([penny, human])(
    "admits an independent $capacity review through its own verifier path",
    (reviewer) => {
      const f = setup();
      const revision = f.add();
      expect(f.eligibility(revision)).toEqual({
        status: "pending",
        reason: "review-required",
        decisionPin: null,
      });
      const intent = f.intentFor(revision);
      const proof = f.issue(intent, reviewer);
      const otherChannel = reviewer.capacity === "penny" ? "human" : "penny";
      expect(
        f.history.appendDecision(intent, proof.replace(reviewer.capacity, otherChannel))
      ).toBeUndefined();
      const decision = present(f.history.appendDecision(intent, proof));
      expect(f.eligibility(revision)).toEqual(eligibility("add", decision));
      expect(f.history.read(decision, f.accessFor(revision, "read-record", decision))).toEqual({
        kind: "decision",
        pin: decision,
        intent,
        reviewer,
        proofId: `audit-synthetic-${proof.split("-").at(-1)}`,
      });
      const stored = present(
        f.history.read(decision, f.accessFor(revision, "read-record", decision))
      );
      expect(JSON.stringify(stored)).not.toContain(proof);
      expect(f.history.read(decision, stored.proofId)).toBeUndefined();
      expect(f.history.appendDecision(intent, stored.proofId)).toBeUndefined();
      expect(f.history.appendDecision(intent, proof)).toBeUndefined();
    }
  );

  it("refuses asserted names, missing or forged references and self-review under another capacity or alias", () => {
    const f = setup();
    expect(f.history.appendRevision({ ...draft, author }, author.principalId)).toBeUndefined();
    expect(f.history.appendRevision(draft, undefined)).toBeUndefined();
    const revision = f.add();
    const intent = f.intentFor(revision);
    const valid = f.issue(intent, human);
    expect(f.history.appendDecision({ ...intent, reviewer: human }, valid)).toBeUndefined();
    for (const ref of [undefined, human.principalId, "human:forged"]) {
      expect(f.history.appendDecision(intent, ref)).toBeUndefined();
    }
    for (const actor of [
      author,
      { ...human, controlId: author.controlId },
      { ...human, principalId: author.principalId },
    ]) {
      expect(f.history.appendDecision(intent, f.issue(intent, actor))).toBeUndefined();
    }
    expect(f.eligibility(revision)).toMatchObject({ status: "pending", reason: "review-required" });
    expect(f.history.appendDecision(intent, valid)).toBeTypeOf("string");
  });

  it("refuses to retain an echoed proof reference and gives actor-only verifiers a non-bearer audit ID", () => {
    const f = setup();
    const revision = f.add();
    const intent = f.intentFor(revision);
    f.authority.verify = (reference) => ({ actor: human, proofId: reference });
    expect(f.history.appendDecision(intent, "synthetic-reference")).toBeUndefined();
    expect(f.eligibility(revision)).toMatchObject({ status: "pending", decisionPin: null });
    f.authority.verify = () => human;
    const pin = present(f.history.appendDecision(intent, "legacy-synthetic-reference"));
    const stored = f.history.read(pin, f.accessFor(revision, "read-record", pin));
    if (stored?.kind !== "decision") throw new Error("Expected exact synthetic decision");
    expect(stored.proofId).toMatch(/^review-audit-v1:[a-f0-9]{64}$/u);
    expect(JSON.stringify(stored)).not.toContain("legacy-synthetic-reference");
    const second = f.add({ ...draft, scope: "other-tray" }, author);
    expect(f.history.appendDecision(f.intentFor(second), stored.proofId)).toBeUndefined();
  });

  it("rejects malformed evidence and decisions without consulting the verifier", () => {
    const f = setup();
    const revision = f.add();
    let checks = 0;
    f.authority.verify = () => {
      checks++;
      return { actor: human, proofId: "synthetic-audit-id" };
    };
    const span = quote(support);
    for (const evidence of [
      { ...draft.evidence, support: [null] },
      { ...draft.evidence, support: Array.from({ length: 17 }, () => span) },
      { ...draft.evidence, support: [{ ...span, start: span.end }] },
      { ...draft.evidence, support: [{ ...span, quote: span.quote.slice(0, -1) + "\uD800" }] },
    ]) {
      expect(f.history.appendRevision({ ...draft, evidence }, "synthetic-proof")).toBeUndefined();
    }
    expect(
      f.history.appendDecision({ ...f.intentFor(revision), reason: " " }, "synthetic-proof")
    ).toBeUndefined();
    expect(checks).toBe(0);
    expect(f.eligibility(revision)).toMatchObject({ status: "pending", decisionPin: null });
  });

  it("does not count two reviews from the same controller or treat owner capacity as an ordinary review", () => {
    const f = setup();
    const revision = f.add();
    const initial = f.intentFor(revision);
    expect(f.history.appendDecision(initial, f.issue(initial, owner))).toBeUndefined();
    const accepted = f.decide(revision, human);
    const dispute = f.intentFor(revision, { previous: accepted, decision: "dispute" });
    expect(
      f.history.appendDecision(dispute, f.issue(dispute, { ...penny, controlId: human.controlId }))
    ).toBeUndefined();
    expect(f.eligibility(revision)).toEqual(eligibility("add", accepted));
  });

  it("binds proof to the entire proposal, including ordered evidence roles and predecessor", () => {
    const f = setup();
    const proof = f.issue(present(proposalIntent(historyId, draft)), author);
    for (const change of [
      { subject: { ...draft.subject, sense: "other" } },
      { predicate: { ...draft.predicate, term: "must be" } },
      { object: { ...draft.object, type: "other" } },
      { evidence: { ...draft.evidence, support: [quote(context)], context: [quote(support)] } },
      { evidence: { ...draft.evidence, contrary: [quote(contrary)] } },
      { scope: "another-scope" },
      { corpusPin: "another-corpus" },
      { vocabularyPin: "another-vocabulary" },
      { disposition: "keep" },
      { reason: "A different reason" },
    ] satisfies Partial<RevisionDraft>[]) {
      expect(f.history.appendRevision({ ...draft, ...change }, proof)).toBeUndefined();
      expect(proposalIntent(historyId, { ...draft, ...change })).not.toEqual(
        proposalIntent(historyId, draft)
      );
    }
    expect(
      proposalIntent(historyId, { ...draft, previous: `claim-revision-v1:${digest}` })
    ).not.toEqual(proposalIntent(historyId, draft));
    expect(
      createReviewHistory("another-history", f.authority).appendRevision(draft, proof)
    ).toBeUndefined();
    expect(f.history.appendRevision(draft, proof)).toBeTypeOf("string");
  });

  it("rejects authentic refs for a different target, disposition, scope, corpus, vocabulary, or decision", () => {
    const f = setup();
    const revision = f.add();
    const other = f.add({ ...draft, scope: "other-tray" });
    const intent = f.intentFor(revision);
    for (const patch of [
      { revisionPin: other.pin },
      { disposition: "withdraw" },
      { scope: other.scope },
      { corpusPin: "other-corpus" },
      { vocabularyPin: "other-vocabulary" },
      { decision: "withhold" },
      { reason: "Other reasoning" },
      { historyId: "other-history" },
      { previous: `claim-decision-v1:${digest}` },
    ] satisfies Partial<DecisionIntent>[]) {
      const mismatched = { ...intent, ...patch };
      expect(f.history.appendDecision(intent, f.issue(mismatched, human))).toBeUndefined();
    }
    // Individually approved proof cannot override a mismatch with the stored record either.
    const wrongDisposition = f.intentFor(revision, { disposition: "withdraw" });
    expect(
      f.history.appendDecision(wrongDisposition, f.issue(wrongDisposition, human))
    ).toBeUndefined();
    expect(f.eligibility(revision)).toMatchObject({ status: "pending", reason: "review-required" });
    expect(f.decide(revision, human)).toBeTypeOf("string");
  });

  it("keeps dispute pending until an authorized owner decides against the exact decision tip", () => {
    const f = setup();
    const revision = f.add();
    const dispute = f.decide(revision, penny, {
      decision: "dispute",
      reason: "Scope may be too broad.",
    });
    const pending = {
      status: "pending",
      reason: "owner-decision-required",
      route: "owner",
      decisionPin: dispute,
    };
    expect(f.eligibility(revision)).toEqual(pending);
    expect(f.submit({ ...draft, previous: revision.pin, disposition: "keep" })).toBeUndefined();
    const resolve = f.intentFor(revision, {
      kind: "resolve",
      previous: dispute,
      reason: "Scope checked against the test tray.",
    });
    expect(f.history.appendDecision(resolve, f.issue(resolve, human))).toBeUndefined();
    expect(f.history.appendDecision(resolve, "owner:invented")).toBeUndefined();
    expect(
      f.history.appendDecision(resolve, f.issue(resolve, { ...owner, controlId: author.controlId }))
    ).toBeUndefined();
    const stale = { ...resolve, previous: null };
    expect(f.history.appendDecision(stale, f.issue(stale, owner))).toBeUndefined();
    expect(f.eligibility(revision)).toEqual(pending);
    const decision = present(f.history.appendDecision(resolve, f.issue(resolve, owner)));
    expect(f.eligibility(revision)).toEqual(eligibility("add", decision));
    expect(f.history.read(dispute, f.accessFor(revision, "read-record", dispute))).toMatchObject({
      reviewer: penny,
      intent: { decision: "dispute" },
    });
    const later = f.decide(revision, human, { previous: decision, decision: "withhold" });
    expect(f.eligibility(revision)).toEqual({ ...pending, decisionPin: later });
    expect(f.history.appendDecision(resolve, f.issue(resolve, owner))).toBeUndefined();
    const declined = f.decide(revision, owner, {
      kind: "resolve",
      previous: later,
      decision: "withhold",
    });
    expect(f.eligibility(revision)).toEqual({
      status: "withheld",
      reason: "declined",
      decisionPin: declined,
    });
  });

  it("does not let a scoped owner decide elsewhere, and treats conflicting reviews as a dispute", () => {
    const f = setup();
    const revision = f.add({ ...draft, scope: "other-tray" });
    const accept = f.decide(revision, human);
    const reject = f.decide(revision, penny, { previous: accept, decision: "withhold" });
    const resolve = f.intentFor(revision, { kind: "resolve", previous: reject });
    expect(f.history.appendDecision(resolve, f.issue(resolve, owner))).toBeUndefined();
    expect(f.eligibility(revision)).toEqual({
      status: "pending",
      reason: "owner-decision-required",
      route: "owner",
      decisionPin: reject,
    });
  });

  it("retains immutable revisions and decisions under exact pins with access checked on every use", () => {
    const f = setup();
    const input = structuredClone(draft);
    const first = f.add(input);
    const accept = f.decide(first, human);
    const inputQuote = present(input.evidence.support[0]);
    Object.assign(inputQuote, { quote: "mutated" });
    Object.assign(first.subject, { sense: "mutated" });
    const firstAccess = f.accessFor(first, "read-record");
    expect(f.history.read(first.pin, firstAccess)).toMatchObject(draft);
    expect(f.history.read(first.pin, undefined)).toBeUndefined();
    expect(f.history.read(first.pin, f.accessFor(first, "evaluate"))).toBeUndefined();
    expect(f.history.eligibility(first.pin, firstAccess)).toBeUndefined();
    expect(f.history.read(accept, firstAccess)).toBeUndefined();
    expect(f.history.read(first.claimId, firstAccess)).toBeUndefined();
    const wrongScope = f.grant({
      action: "read-record",
      historyId,
      scope: "wrong",
      pin: first.pin,
      revisionPin: first.pin,
      corpusPin: first.corpusPin,
      vocabularyPin: first.vocabularyPin,
    });
    expect(f.history.read(first.pin, wrongScope)).toBeUndefined();
    const next = f.add({ ...draft, previous: first.pin, disposition: "keep" });
    expect(next.claimId).toBe(first.claimId);
    expect(next.pin).not.toBe(first.pin);
    expect(next.previous).toBe(first.pin);
    expect(f.history.read(next.pin, firstAccess)).toBeUndefined();
    expect(f.history.read(first.pin, firstAccess)).toMatchObject(draft);
    expect(f.eligibility(first)).toEqual({
      status: "withheld",
      reason: "superseded",
      decisionPin: accept,
    });
    expect(f.eligibility(next)).toMatchObject({ status: "pending", reason: "review-required" });
    expect(
      f.submit({ ...draft, previous: first.pin, disposition: "keep", reason: "Fork" })
    ).toBeUndefined();
    expect(f.submit(draft)).toBeUndefined();
  });

  it("produces stable semantic pins independent of input property order and isolates histories", () => {
    const f = setup();
    const g = setup();
    const a = f.add();
    const b = g.add({ ...draft, subject: { type: "part", sense: "flat-piece", term: "tile" } });
    expect(a.pin).toBe(b.pin);
    expect(a.claimId).toBe(b.claimId);
    expect(f.decide(a, human)).toBe(g.decide(b, human));
    const otherHistoryId = "other-history";
    const other = createReviewHistory(otherHistoryId, f.authority);
    const proof = f.issue(present(proposalIntent(otherHistoryId, draft)), author);
    expect(present(other.appendRevision(draft, proof))).not.toBe(a.pin);
  });
});

describe("current eligibility", () => {
  it("does not report an acceptance if a dispute arrives during the current observation", () => {
    const f = setup();
    const revision = f.add();
    const accepted = f.decide(revision, human);
    let disputed: string | undefined;
    f.setCurrent({
      ...f.snapshot,
      sourceText(key) {
        disputed ??= f.decide(revision, penny, { previous: accepted, decision: "dispute" });
        return f.snapshot.sourceText(key);
      },
    });
    expect(f.eligibility(revision)).toMatchObject({ status: "pending" });
    expect(f.eligibility(revision)).toEqual({
      status: "pending",
      reason: "owner-decision-required",
      route: "owner",
      decisionPin: present(disputed),
    });
  });

  it("uses the same policy for add, keep, qualification and an unchanged survivor", () => {
    const f = setup();
    const initial = f.add();
    const survivor = f.add({ ...draft, scope: "second-tray" });
    const added = f.decide(initial, human);
    const survivorDecision = f.decide(survivor, penny);
    expect(f.eligibility(initial)).toEqual(eligibility("add", added));
    expect(
      f.submit({ ...draft, previous: initial.pin, disposition: "keep", scope: "changed" })
    ).toBeUndefined();
    expect(f.submit({ ...draft, previous: initial.pin, disposition: "qualify" })).toBeUndefined();
    expect(
      f.submit({ ...draft, previous: initial.pin, disposition: "keep", subject: draft.object })
    ).toBeUndefined();
    const kept = f.add({ ...draft, previous: initial.pin, disposition: "keep" });
    const keepDecision = f.decide(kept, penny);
    expect(f.eligibility(kept)).toEqual(eligibility("keep", keepDecision));
    const qualified = f.add({
      ...draft,
      previous: kept.pin,
      disposition: "qualify",
      scope: "small-test-tray",
    });
    const qualifyDecision = f.decide(qualified, human);
    expect(f.eligibility(qualified)).toEqual(eligibility("qualify", qualifyDecision));
    expect(f.eligibility(survivor)).toEqual(eligibility("add", survivorDecision));
    f.setCurrent({ ...f.snapshot, corpusPin: "synthetic-corpus-2" });
    for (const item of [qualified, survivor]) {
      expect(f.eligibility(item)).toMatchObject({ status: "withheld", reason: "stale-corpus" });
    }
  });

  it("requires exact term-sense/type approvals separately from authentic review and never withdraws on approval drift", () => {
    const f = setup();
    const revision = f.add();
    const accepted = f.decide(revision, human);
    expect(f.eligibility(revision)).toEqual(eligibility("add", accepted));
    for (const incorrect of [
      { ...draft.subject, sense: "ceramic" },
      { ...draft.subject, type: "material" },
    ]) {
      f.setCurrent({
        ...f.snapshot,
        termApproved: (term) =>
          [incorrect, draft.object, draft.predicate].some((approved) =>
            isDeepStrictEqual(term, approved)
          ),
      });
      expect(f.eligibility(revision)).toEqual({
        status: "withheld",
        reason: "term-not-approved",
        decisionPin: accepted,
      });
    }
    f.setCurrent({ ...f.snapshot, vocabularyPin: "synthetic-vocabulary-2" });
    expect(f.eligibility(revision)).toMatchObject({
      status: "withheld",
      reason: "stale-vocabulary",
    });
    const withdrawal = {
      ...draft,
      previous: revision.pin,
      disposition: "withdraw",
      evidence: { support: [], context: [], contrary: [] },
    } satisfies RevisionDraft;
    expect(proposalIntent(historyId, withdrawal)).toBeUndefined();
    expect(f.history.appendRevision(withdrawal, "synthetic-proof")).toBeUndefined();
  });

  it.each([
    {
      name: "context only",
      evidence: { ...draft.evidence, support: [] },
      reason: "missing-support",
    },
    {
      name: "wrong quote",
      evidence: {
        ...draft.evidence,
        support: [{ ...quote(support), quote: support.replace("Tiles", "Parts") }],
      },
      reason: "invalid-evidence",
    },
    {
      name: "wrong source digest",
      evidence: { ...draft.evidence, support: [{ ...quote(support), digest: "0".repeat(64) }] },
      reason: "invalid-evidence",
    },
    {
      name: "wrong context offsets",
      evidence: {
        ...draft.evidence,
        context: [{ ...quote(context), start: 0, end: context.length }],
      },
      reason: "invalid-evidence",
    },
    {
      name: "unknown exact source",
      evidence: { ...draft.evidence, support: [{ ...quote(support), path: "nonexistent.md" }] },
      reason: "invalid-evidence",
    },
  ])("withholds a reviewed claim with $name", ({ evidence, reason }) => {
    const f = setup();
    const revision = f.add({ ...draft, evidence });
    const decisionPin = f.decide(revision, human);
    expect(f.eligibility(revision)).toEqual({ status: "withheld", reason, decisionPin });
  });

  it("requires owner resolution for contrary evidence but does not let owner approval replace exact support", () => {
    const f = setup();
    const revision = f.add({
      ...draft,
      evidence: { support: [], context: [], contrary: [quote(contrary)] },
    });
    const accept = f.decide(revision, human);
    expect(f.eligibility(revision)).toEqual({
      status: "pending",
      reason: "owner-decision-required",
      route: "owner",
      decisionPin: accept,
    });
    const resolve = f.decide(revision, owner, { kind: "resolve", previous: accept });
    expect(f.eligibility(revision)).toEqual({
      status: "withheld",
      reason: "missing-support",
      decisionPin: resolve,
    });
  });

  it("fails closed when authentication, history access, or current evidence authority is unavailable", () => {
    const f = setup();
    const revision = f.add();
    const intent = f.intentFor(revision);
    const reference = f.issue(intent, human);
    const verifier = f.authority.verify;
    f.authority.verify = () => {
      throw new Error("offline verifier unavailable");
    };
    expect(f.history.appendDecision(intent, reference)).toBeUndefined();
    f.authority.verify = verifier;
    const accepted = present(f.history.appendDecision(intent, reference));
    f.setCurrent(undefined);
    expect(f.eligibility(revision)).toEqual({
      status: "pending",
      reason: "current-state-unavailable",
      decisionPin: accepted,
    });
    f.setCurrent({
      ...f.snapshot,
      sourceText: () => {
        throw new Error("unavailable source");
      },
    });
    expect(f.eligibility(revision)).toEqual({
      status: "pending",
      reason: "current-state-unavailable",
      decisionPin: accepted,
    });
    f.authority.canRead = () => {
      throw new Error("access unavailable");
    };
    expect(f.history.read(revision.pin, f.accessFor(revision, "read-record"))).toBeUndefined();
    expect(f.eligibility(revision)).toBeUndefined();
  });
});
