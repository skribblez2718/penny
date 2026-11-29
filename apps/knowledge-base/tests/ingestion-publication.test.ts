import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { compareRecheckManifests } from "../src/ingestion/recheck-manifest.js";
import { assessDependencyRecheck, planDependencyRecheck } from "../src/ingestion/recheck.js";
import type { RevisionDraft, ReviewSnapshot } from "../src/ingestion/reviews.js";
import { present, syntheticHistory } from "./ingestion-mapping-fixture.js";
import {
  qualifyPortions,
  type CorpusSnapshot,
  type Original,
  type Qualification,
  type QualificationPlan,
} from "../src/ingestion/publication-qualification.js";
import {
  evaluatePublication,
  reconcilePublication,
  type PublicationBasis,
  type PublicationEntry,
  type PublicationOperation,
  type PublicationReceipt,
  type PublicationSnapshot,
  type ReviewedWithdrawal,
} from "../src/ingestion/publication.js";

const sha = (bytes: string) => createHash("sha256").update(bytes).digest("hex");

function original(id: string, classId = "prose", root = "main", version = "v1"): Original {
  return {
    id: `original:${id}`,
    root,
    version,
    sha256: sha(`original bytes for ${id}\n`),
    portions: [{ id, classId, sha256: sha(`portion bytes for ${id}\n`) }],
  };
}

function usePlan(qualification: Qualification, plan: QualificationPlan): Qualification {
  return {
    plan,
    bounded: { ...qualification.bounded, plan },
    unseen: { ...qualification.unseen, plan },
  };
}

function fixture(): Qualification {
  const corpus: CorpusSnapshot = {
    revision: "corpus-1",
    originals: [
      original("bounded"),
      original("unseen"),
      original("candidate"),
      original("table-bounded", "table"),
      original("table-unseen", "table"),
      original("kept", "table"),
      original("retired"),
      original("other-class", "unknown-class"),
      original("other-root", "prose", "annex"),
      original("other-version", "prose", "main", "v2"),
    ],
  };
  const config = {
    version: "extractor-v1",
    sha256: sha("effective extraction and evaluation settings"),
    maxBytesRead: 100,
  };
  const plan: QualificationPlan = {
    corpus,
    config,
    exposedSha256: [],
    classes: [
      { root: "main", version: "v1", classId: "prose", bounded: ["bounded"], unseen: ["unseen"] },
      {
        root: "main",
        version: "v1",
        classId: "table",
        bounded: ["table-bounded"],
        unseen: ["table-unseen"],
      },
    ],
  };
  return {
    plan,
    bounded: {
      plan,
      assessor: "extractor-assessor",
      results: [
        { portionId: "bounded", outcome: "pass", bytesRead: 100 },
        { portionId: "table-bounded", outcome: "pass", bytesRead: 90 },
      ],
    },
    unseen: {
      plan,
      assessor: "independent-assessor",
      results: [
        { portionId: "unseen", outcome: "pass" },
        { portionId: "table-unseen", outcome: "pass" },
      ],
    },
  };
}

function assess(qualification: Qualification) {
  return qualifyPortions(qualification.plan.corpus, qualification.plan.config, qualification);
}

describe("per-portion applicability", () => {
  it("distinguishes the measured cohorts from unsampled coverage; never extrapolates across class, root or version", () => {
    const result = assess(fixture());
    if (!result) throw new Error("Expected valid evidence structure");
    expect(
      Object.fromEntries([...result].map(([id, portion]) => [id, portion.applicability]))
    ).toEqual({
      bounded: "bounded-measured",
      unseen: "unseen-measured",
      candidate: "covered-unmeasured",
      retired: "covered-unmeasured",
      "table-bounded": "bounded-measured",
      "table-unseen": "unseen-measured",
      kept: "covered-unmeasured",
    });
  });

  const deficientGates: Record<string, (q: Qualification) => Qualification> = {
    "no bounded measurement": (q) => ({
      ...q,
      bounded: {
        ...q.bounded,
        results: q.bounded.results.filter((row) => row.portionId !== "bounded"),
      },
    }),
    "over budget despite pass": (q) => ({
      ...q,
      bounded: {
        ...q.bounded,
        results: q.bounded.results.map((row) =>
          row.portionId === "bounded" ? { ...row, bytesRead: 101 } : row
        ),
      },
    }),
    "failed bounded outcome": (q) => ({
      ...q,
      bounded: {
        ...q.bounded,
        results: q.bounded.results.map((row) =>
          row.portionId === "bounded" ? { ...row, outcome: "fail" } : row
        ),
      },
    }),
    "no unseen measurement": (q) => ({
      ...q,
      unseen: {
        ...q.unseen,
        results: q.unseen.results.filter((row) => row.portionId !== "unseen"),
      },
    }),
    "failed unseen outcome": (q) => ({
      ...q,
      unseen: {
        ...q.unseen,
        results: q.unseen.results.map((row) =>
          row.portionId === "unseen" ? { ...row, outcome: "fail" } : row
        ),
      },
    }),
    "only one of two declared bounded samples measured": (q) =>
      usePlan(q, {
        ...q.plan,
        classes: q.plan.classes.map((scope) =>
          scope.classId === "prose" ? { ...scope, bounded: ["bounded", "candidate"] } : scope
        ),
      }),
    "empty declared unseen cohort": (q) =>
      usePlan(deficientGates["no unseen measurement"](q), {
        ...q.plan,
        classes: q.plan.classes.map((scope) =>
          scope.classId === "prose" ? { ...scope, unseen: [] } : scope
        ),
      }),
  };
  it.each(Object.entries(deficientGates))("requires both gates per class: %s", (_name, alter) => {
    const result = assess(alter(fixture()));
    if (!result) throw new Error("Expected valid evidence structure");
    expect([...result.keys()]).toEqual(["table-bounded", "table-unseen", "kept"]);
  });

  it("rejects evidence from a different plan or evaluator identity reused across gates", () => {
    const q = fixture();
    expect(assess({ ...q, unseen: { ...q.unseen, plan: { ...q.plan, classes: [] } } })).toBeNull();
    expect(assess({ ...q, unseen: { ...q.unseen, assessor: q.bounded.assessor } })).toBeNull();
    expect(
      assess({
        ...q,
        bounded: { ...q.bounded, results: [...q.bounded.results, ...q.bounded.results] },
      })
    ).toBeNull();
    expect(
      assess({
        ...q,
        unseen: {
          ...q.unseen,
          results: [...q.unseen.results, { portionId: "candidate", outcome: "pass" }],
        },
      })
    ).toBeNull();
  });

  it("rejects exposure through prior tuning, a renamed original, or verbatim portions across classes", () => {
    const q = fixture();
    const corpus = q.plan.corpus;
    expect(
      assess(usePlan(q, { ...q.plan, exposedSha256: [original("unseen").sha256] }))
    ).toBeNull();
    for (const alias of [
      { ...original("unseen"), sha256: original("bounded").sha256 },
      {
        ...original("unseen"),
        portions: [
          { id: "unseen", classId: "prose", sha256: sha("portion bytes for table-bounded\n") },
        ],
      },
    ]) {
      expect(
        assess(
          usePlan(q, {
            ...q.plan,
            corpus: {
              ...corpus,
              originals: corpus.originals.map((item) => (item.id === alias.id ? alias : item)),
            },
          })
        )
      ).toBeNull();
    }
  });
});

const vocabularyPin = "vocab-1";

function recorded(corpus: CorpusSnapshot, portionId: string, reason = portionId) {
  const item = present(corpus.originals.find((o) => o.portions.some((p) => p.id === portionId)));
  const portion = present(item.portions.find((p) => p.id === portionId));
  const text = `original bytes for ${portionId}\n`;
  const subject = { term: "tile", sense: "component", type: "part" };
  const predicate = { term: "fits", sense: "physical-fit", type: "relationship" };
  const object = { term: "tray", sense: "container", type: "part" };
  const historicalText =
    portionId === "retired" ? "Earlier statement supporting the retired claim.\n" : text;
  const historicalPin = portionId === "retired" ? "earlier-corpus" : corpus.revision;
  const currentTexts = new Map(
    corpus.originals.map((original) => [
      original.id,
      `original bytes for ${original.id.slice("original:".length)}\n`,
    ])
  );
  const oldTexts = new Map(currentTexts).set(item.id, historicalText);
  const initialState: ReviewSnapshot = {
    corpusPin: historicalPin,
    vocabularyPin,
    sourceText: (path) => oldTexts.get(path),
    termApproved: (term) => [subject, predicate, object].some((t) => isDeepStrictEqual(t, term)),
  };
  const journal = syntheticHistory(`history-${portionId}`, initialState);
  const draft: RevisionDraft = {
    previous: null,
    subject,
    predicate,
    object,
    scope: "test chamber",
    evidence: {
      support: [
        {
          path: item.id,
          digest: sha(historicalText),
          start: 0,
          end: historicalText.length,
          quote: historicalText,
        },
      ],
      context: [],
      contrary: [],
    },
    corpusPin: historicalPin,
    vocabularyPin,
    disposition: "add",
    reason,
  };
  const initial = journal.submit(draft);
  const source = {
    originalId: item.id,
    originalSha256: item.sha256,
    portionSha256: portion.sha256,
  };
  const entry: PublicationEntry = {
    portionId,
    source:
      portionId === "retired"
        ? { ...source, originalSha256: sha(historicalText), portionSha256: sha(historicalText) }
        : source,
    claim: {
      from: { kind: "instance", namespace: "fixtures", id: portionId, term: subject },
      to: { kind: "sense", namespace: "fixtures", id: "tray", term: object },
      relationship: { namespace: "fixtures", term: predicate },
      review: journal.accept(initial),
    },
  };
  return {
    entry,
    replace: (nextReason: string): PublicationEntry => ({
      ...entry,
      claim: {
        ...entry.claim,
        review: journal.accept(
          journal.submit({
            ...draft,
            disposition: "keep",
            previous: initial.pin,
            reason: nextReason,
          })
        ),
      },
    }),
    withdraw: (): ReviewedWithdrawal => {
      const historical = {
        corpusPin: historicalPin,
        vocabularyPin,
        sources: [...oldTexts].map(([path, bytes]) => ({ path, digest: sha(bytes) })),
      };
      const current = {
        corpusPin: corpus.revision,
        vocabularyPin,
        sources: [...currentTexts].map(([path, bytes]) => ({ path, digest: sha(bytes) })),
      };
      const delta = present(compareRecheckManifests(historical, current));
      const plan = present(planDependencyRecheck(delta, initial, initial));
      const evidence = { support: [], context: [], contrary: [] };
      const scan = {
        planPin: plan.pin,
        sources: plan.sources.map((source) => ({
          ...source,
          status: "checked" as const,
          evidence,
        })),
      };
      const result = assessDependencyRecheck(
        delta,
        initial,
        initial,
        scan,
        initialState.sourceText,
        (path) => currentTexts.get(path)
      );
      if (result.status !== "complete" || !result.lastSupportLost)
        throw new Error("Expected checked fixture withdrawal");
      journal.current({
        ...initialState,
        corpusPin: corpus.revision,
        sourceText: (path) => currentTexts.get(path),
        withdrawalRecheck: (previous, pin) =>
          previous === initial.pin && pin === result.pin
            ? { historical, current, scan, historicalText: initialState.sourceText }
            : undefined,
      });
      return {
        before: entry,
        source,
        review: journal.accept(
          journal.submit({
            ...draft,
            evidence,
            disposition: "withdraw",
            corpusPin: corpus.revision,
            recheckPin: result.pin,
            previous: initial.pin,
            reason: "Withdraw the exact fixture claim.",
          })
        ),
      };
    },
  };
}

function entry(corpus: CorpusSnapshot, portionId: string): PublicationEntry {
  return recorded(corpus, portionId).entry;
}

function recordedDiff(corpus: CorpusSnapshot) {
  const candidate = recorded(corpus, "candidate", "old projection\n");
  const retired = recorded(corpus, "retired");
  return {
    before: candidate.entry,
    replacement: candidate.replace("approved projection\n"),
    retired: retired.entry,
    withdrawal: retired.withdraw(),
    kept: entry(corpus, "kept"),
    added: entry(corpus, "unseen"),
  };
}

function proposal(): PublicationOperation {
  const qualification = fixture();
  const { corpus, config } = qualification.plan;
  const { before, replacement, withdrawal, kept, added } = recordedDiff(corpus);
  const { before: retired, ...authorization } = withdrawal;
  return {
    id: "operation-1",
    actor: "synthetic-writer",
    expected: {
      target: "synthetic-projection",
      head: "head-0",
      corpus,
      config,
      qualification,
      vocabularyPin,
      entries: [before, retired, kept],
    },
    diff: [
      { before, after: replacement },
      { before: retired, after: null, withdrawal: authorization },
      { before: null, after: added },
    ],
  };
}

function approvedSnapshot(operation: PublicationOperation): PublicationSnapshot {
  const { target, head, corpus, config, vocabularyPin } = operation.expected;
  // Synthetic owner records are constructed independently of the proposed diff.
  const { replacement, kept, added, withdrawal } = recordedDiff(fixture().plan.corpus);
  return {
    basis: structuredClone(operation.expected),
    eligibility: {
      at: { target, head, corpus, config, vocabularyPin },
      assertions: [replacement, kept, added],
      withdrawals: [withdrawal],
    },
    approval: structuredClone(operation),
    publishAuthority: structuredClone(operation),
  };
}

function differentReason(entry: PublicationEntry, reason: string): PublicationEntry {
  const { claim } = entry;
  return {
    ...entry,
    claim: {
      ...claim,
      review: { ...claim.review, revision: { ...claim.review.revision, reason } },
    },
  };
}

interface TxState {
  readonly snapshot: PublicationSnapshot;
  readonly receipts: readonly PublicationReceipt[];
}

interface ReadPermit {
  readonly reader: string;
  readonly operation: PublicationOperation;
}

// A synchronous test transaction, not a production store or proof of a shared fence.
function testTransaction(snapshot: PublicationSnapshot, readAuthority?: ReadPermit) {
  let state: TxState = { snapshot, receipts: [] };
  const permit = structuredClone(readAuthority);
  let attempts = 0;
  return {
    inspect: () => state,
    attempts: () => attempts,
    preflight: (operation: PublicationOperation) => evaluatePublication(state.snapshot, operation),
    commit(
      operation: PublicationOperation,
      options: {
        drift?: (snapshot: PublicationSnapshot) => PublicationSnapshot;
        lostAck?: PublicationReceipt["outcome"];
      } = {}
    ) {
      attempts++;
      if (options.drift) state = { ...state, snapshot: options.drift(state.snapshot) };
      if (state.receipts.some((receipt) => receipt.operation.id === operation.id))
        return { kind: "used-operation" };
      const decision = evaluatePublication(state.snapshot, operation);
      if (decision.kind === "blocked") return decision;
      const outcome = options.lostAck ?? "applied";
      // One transition records the terminal outcome and, if applied, the whole projection and new head.
      state = {
        snapshot:
          outcome === "applied"
            ? { ...state.snapshot, basis: structuredClone(decision.next) }
            : state.snapshot,
        receipts: [...state.receipts, { operation: structuredClone(operation), outcome }],
      };
      return { kind: options.lostAck ? "unknown" : "applied" };
    },
    readback(reader: string, operation: PublicationOperation) {
      if (permit?.reader !== reader || !isDeepStrictEqual(permit.operation, operation))
        return "unknown";
      const receipt = state.receipts.find((item) => item.operation.id === operation.id);
      return reconcilePublication(operation, receipt ?? null);
    },
  };
}

function changeBasis(update: (basis: PublicationBasis) => PublicationBasis) {
  return (snapshot: PublicationSnapshot): PublicationSnapshot => ({
    ...snapshot,
    basis: update(snapshot.basis),
  });
}

const driftCases: Record<string, (snapshot: PublicationSnapshot) => PublicationSnapshot> = {
  head: changeBasis((b) => ({ ...b, head: "concurrent-head" })),
  "corpus revision": changeBasis((b) => ({ ...b, corpus: { ...b.corpus, revision: "corpus-2" } })),
  "original membership at same revision": changeBasis((b) => ({
    ...b,
    corpus: {
      ...b.corpus,
      originals: [...b.corpus.originals, { ...original("new-original"), portions: [] }],
    },
  })),
  "original bytes at same revision": changeBasis((b) => ({
    ...b,
    corpus: {
      ...b.corpus,
      originals: b.corpus.originals.map((item) =>
        item.id === "original:kept" ? { ...item, sha256: sha("original bytes for kept\r\n") } : item
      ),
    },
  })),
  "effective config at same version": changeBasis((b) => ({
    ...b,
    config: { ...b.config, sha256: sha("changed settings") },
  })),
  "extractor version": changeBasis((b) => ({
    ...b,
    config: { ...b.config, version: "extractor-v2" },
  })),
  "vocabulary revision": changeBasis((b) => ({ ...b, vocabularyPin: "vocab-2" })),
  "current entries at same head": changeBasis((b) => ({
    ...b,
    entries: b.entries.map((item) =>
      item.portionId === "kept" ? differentReason(item, "different current bytes") : item
    ),
  })),
  "qualification evidence": changeBasis((b) => ({
    ...b,
    qualification: { ...b.qualification, unseen: { ...b.qualification.unseen, results: [] } },
  })),
};

describe("exact publication in the isolated transaction", () => {
  it("commits the exact replacement, removal, addition and head in one transition", () => {
    const op = proposal();
    const tx = testTransaction(approvedSnapshot(op));
    const prior = tx.inspect();
    expect(tx.preflight(op).kind).toBe("eligible");
    expect(tx.inspect()).toBe(prior);
    expect(tx.commit(op)).toEqual({ kind: "applied" });
    expect(tx.inspect()).toEqual({
      snapshot: {
        ...prior.snapshot,
        basis: {
          ...op.expected,
          head: op.id,
          entries: [
            recordedDiff(op.expected.corpus).replacement,
            entry(op.expected.corpus, "kept"),
            entry(op.expected.corpus, "unseen"),
          ],
        },
      },
      receipts: [{ operation: op, outcome: "applied" }],
    });
  });

  it.each(Object.entries(driftCases))(
    "detects %s injected at commit after good preflight",
    (_name, drift) => {
      const op = proposal();
      const start = approvedSnapshot(op);
      const tx = testTransaction(start);
      expect(tx.preflight(op).kind).toBe("eligible");
      expect(tx.commit(op, { drift })).toEqual({ kind: "blocked", reason: "basis-drift" });
      expect(tx.inspect()).toEqual({ snapshot: drift(start), receipts: [] });
      expect(tx.attempts()).toBe(1);
    }
  );

  it.each(["approval", "publishAuthority"] as const)("requires exact %s independently", (role) => {
    const op = proposal();
    const start = approvedSnapshot(op);
    const reason = role === "approval" ? "approval" : "authority";
    const txWithRevocation = testTransaction(start);
    const revoked = { ...start, [role]: null };
    expect(txWithRevocation.preflight(op).kind).toBe("eligible");
    expect(txWithRevocation.commit(op, { drift: () => revoked })).toEqual({
      kind: "blocked",
      reason,
    });
    expect(txWithRevocation.inspect()).toEqual({ snapshot: revoked, receipts: [] });

    const substitutions: PublicationOperation[] = [
      { ...op, id: "operation-2" },
      { ...op, actor: "another-actor" },
      { ...op, expected: { ...op.expected, target: "other-projection" } },
      { ...op, diff: op.diff.slice(1) },
      { ...op, diff: [...op.diff].reverse() },
      {
        ...op,
        diff: op.diff.map((change) =>
          change.after?.portionId === "candidate"
            ? { ...change, after: differentReason(change.after, "approved projection\r\n") }
            : change
        ),
      },
    ];
    for (const mismatched of substitutions) {
      const tx = testTransaction({ ...approvedSnapshot(op), [role]: mismatched });
      const prior = tx.inspect();
      expect(tx.commit(op)).toEqual({ kind: "blocked", reason });
      expect(tx.inspect()).toBe(prior);
    }
  });

  it("refuses invalid exact diffs even with matching synthetic decisions", () => {
    const op = proposal();
    const current = recordedDiff(op.expected.corpus).before;
    const absent = entry(op.expected.corpus, "unseen");
    const { before: _, ...withdrawal } = recordedDiff(op.expected.corpus).withdrawal;
    const invalid: PublicationOperation["diff"][] = [
      [],
      [{ before: current, after: current }],
      [{ before: current, after: absent }],
      [{ before: null, after: current }],
      [{ before: absent, after: null, withdrawal }],
      [{ before: differentReason(current, "old projection\r\n"), after: null, withdrawal }],
      [...op.diff, { before: current, after: null, withdrawal }],
    ];
    for (const diff of invalid) {
      const request = { ...op, diff };
      const tx = testTransaction(approvedSnapshot(request));
      const prior = tx.inspect();
      expect(tx.commit(request)).toEqual({ kind: "blocked", reason: "invalid-diff" });
      expect(tx.inspect()).toBe(prior);
    }
  });

  it.each(["other-class", "other-root", "other-version"])(
    "mixed diff with an uncovered %s addition writes nothing",
    (id) => {
      const op = proposal();
      const mixed: PublicationOperation = {
        ...op,
        diff: [...op.diff, { before: null, after: entry(op.expected.corpus, id) }],
      };
      const snapshot = approvedSnapshot(mixed);
      const eligibility = present(snapshot.eligibility);
      const tx = testTransaction({
        ...snapshot,
        eligibility: {
          ...eligibility,
          assertions: [...eligibility.assertions, entry(op.expected.corpus, id)],
        },
      });
      const prior = tx.inspect();
      expect(tx.commit(mixed)).toEqual({ kind: "blocked", reason: "ineligible-survivor" });
      expect(tx.inspect()).toBe(prior);
    }
  );

  it.each(["withdrawal only", "mixed diff"])(
    "requires exact reviewed withdrawal and its own coverage: %s",
    (mode) => {
      const originalOp = proposal();
      const removal = present(originalOp.diff.find((change) => change.after === null));
      const op =
        mode === "mixed diff"
          ? originalOp
          : {
              ...originalOp,
              diff: [removal],
              expected: { ...originalOp.expected, entries: [removal.before] },
            };
      const snapshot = approvedSnapshot(op);
      const eligibility = present(snapshot.eligibility);
      expect(evaluatePublication(snapshot, op).kind).toBe("eligible");
      const earlier = removal.before.claim.review;
      const substitutions: ReviewedWithdrawal[] = [
        { ...removal.withdrawal, before: differentReason(removal.before, "Different preimage.") },
        { ...removal.withdrawal, before: removal.before, review: earlier },
        {
          ...removal.withdrawal,
          before: removal.before,
          review: {
            ...removal.withdrawal.review,
            decision: {
              ...removal.withdrawal.review.decision,
              proofId: "different-verifier-decision",
            },
          },
        },
      ];
      for (const withdrawals of [[], ...substitutions.map((item) => [item])]) {
        const tx = testTransaction({ ...snapshot, eligibility: { ...eligibility, withdrawals } });
        const prior = tx.inspect();
        expect(tx.commit(op)).toEqual({ kind: "blocked", reason: "ineligible-withdrawal" });
        expect(tx.inspect()).toBe(prior);
      }
      // Exact accepted withdrawal still cannot cover a portion in an unqualified class.
      const corpus = {
        ...op.expected.corpus,
        originals: op.expected.corpus.originals.map((original) => ({
          ...original,
          portions: original.portions.map((portion) =>
            portion.id === removal.before.portionId
              ? { ...portion, classId: "uncovered-withdrawal-class" }
              : portion
          ),
        })),
      };
      const qualification = usePlan(op.expected.qualification, {
        ...op.expected.qualification.plan,
        corpus,
      });
      const uncovered = { ...op, expected: { ...op.expected, corpus, qualification } };
      const tx = testTransaction(approvedSnapshot(uncovered));
      const prior = tx.inspect();
      expect(tx.commit(uncovered)).toEqual({ kind: "blocked", reason: "ineligible-withdrawal" });
      expect(tx.inspect()).toBe(prior);
    }
  );

  it("does not rely on operation approval when the independent eligibility source is absent or stale", () => {
    const op = proposal();
    const start = approvedSnapshot(op);
    const eligibility = present(start.eligibility);
    for (const current of [
      null,
      { ...eligibility, at: { ...eligibility.at, head: "different-head" } },
    ]) {
      const tx = testTransaction(start);
      expect(tx.preflight(op).kind).toBe("eligible");
      const revoked = { ...start, eligibility: current };
      expect(tx.commit(op, { drift: () => revoked })).toEqual({
        kind: "blocked",
        reason: "eligibility-source",
      });
      expect(tx.inspect()).toEqual({ snapshot: revoked, receipts: [] });
    }
  });

  it("refuses unchanged survivors with stale source bytes, an ineligible review, or missing class evidence", () => {
    const op = proposal();
    const variants: PublicationBasis[] = [
      {
        ...op.expected,
        entries: op.expected.entries.map((item) =>
          item.portionId === "kept"
            ? { ...item, source: { ...item.source, portionSha256: sha("stale portion") } }
            : item
        ),
      },
      {
        ...op.expected,
        entries: op.expected.entries.map((item) =>
          item.portionId === "kept" ? differentReason(item, "not the eligible review") : item
        ),
      },
      {
        ...op.expected,
        qualification: {
          ...op.expected.qualification,
          unseen: {
            ...op.expected.qualification.unseen,
            results: [{ portionId: "unseen", outcome: "pass" }],
          },
        },
      },
    ];
    for (const expected of variants) {
      const request = { ...op, expected };
      const tx = testTransaction(approvedSnapshot(request));
      const prior = tx.inspect();
      expect(tx.commit(request)).toEqual({ kind: "blocked", reason: "ineligible-survivor" });
      expect(tx.inspect()).toBe(prior);
    }
  });

  it.each([
    "effective config at same version",
    "extractor version",
    "original membership at same revision",
    "original bytes at same revision",
  ])(
    "refuses a stale qualification pin after %s even when the exact operation is approved",
    (axis) => {
      const op = proposal();
      const request = { ...op, expected: driftCases[axis](approvedSnapshot(op)).basis };
      const tx = testTransaction(approvedSnapshot(request));
      const prior = tx.inspect();
      expect(tx.commit(request)).toEqual({ kind: "blocked", reason: "invalid-qualification" });
      expect(tx.inspect()).toBe(prior);
    }
  );

  it.each(["applied", "not-applied"] as const)(
    "resolves an ambiguous %s result by separate authorized readback, without retry",
    (outcome) => {
      const op = proposal();
      const reader = "synthetic-reader";
      const tx = testTransaction(approvedSnapshot(op), { reader, operation: op });
      const prior = tx.inspect().snapshot.basis;
      expect(tx.readback(reader, op)).toBe("unknown");
      expect(tx.commit(op, { lostAck: outcome })).toEqual({ kind: "unknown" });
      expect(tx.readback(op.actor, op)).toBe("unknown");
      const different = { ...op, diff: op.diff.slice(1) };
      expect(tx.readback(reader, different)).toBe("unknown");
      expect(reconcilePublication(different, { operation: op, outcome })).toBe("unknown");
      expect(tx.readback(reader, op)).toBe(outcome);
      expect(tx.attempts()).toBe(1);
      expect(tx.inspect().receipts).toHaveLength(1);
      const basis = tx.inspect().snapshot.basis;
      if (outcome === "not-applied") expect(basis).toBe(prior);
      else {
        expect(basis.head).toBe(op.id);
        expect(
          basis.entries.map(({ portionId, claim }) => [portionId, claim.review.revision.reason])
        ).toEqual([
          ["candidate", "approved projection\n"],
          ["kept", "kept"],
          ["unseen", "unseen"],
        ]);
      }
    }
  );
});
