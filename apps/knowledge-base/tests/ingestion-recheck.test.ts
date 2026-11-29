import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { sha256 } from "../src/provenance-source.js";
import {
  createProtectedSemanticDiff,
  type SemanticDiffAccess,
  type SemanticDiffObservation,
} from "../src/ingestion/recheck-diff.js";
import {
  compareRecheckManifests,
  type RecheckManifest,
  type RecheckPins,
} from "../src/ingestion/recheck-manifest.js";
import {
  assessDependencyRecheck,
  planDependencyRecheck,
  type Evidence,
  type RecheckPlan,
  type RecheckScan,
} from "../src/ingestion/recheck.js";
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

const support = "🟣 Test tiles can be stacked.";
const spareSupport = "Test tiles may form a pile.";
const exception = "Wet test tiles must not be stacked.";
const other = "The test tray is empty.";
const aa = "rules.md";
const bb = "backup-rule.md";
const cc = "exceptions.md";
const oldPins = { corpusPin: "fixture-corpus-old", vocabularyPin: "fixture-vocab-old" };
const newPins = { corpusPin: "fixture-corpus-new", vocabularyPin: "fixture-vocab-new" };
const empty: Evidence = { support: [], contrary: [], context: [] };
const evidence = (
  support: readonly ReviewQuote[],
  contrary: readonly ReviewQuote[] = []
): Evidence => ({ support, contrary, context: [] });

function present<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Expected synthetic observation");
  return value;
}

function corpus(pins: RecheckPins, originals: Record<string, string>) {
  const text = new Map(Object.entries(originals));
  const manifest: RecheckManifest = {
    ...pins,
    sources: [...text].map(([path, value]) => ({ path, digest: sha256(value) })),
  };
  return {
    manifest,
    sourceText: (path: string) => text.get(path),
    quote(path: string, contents: string): ReviewQuote {
      const original = present(text.get(path));
      const start = original.indexOf(contents);
      if (start < 0) throw new Error("Expected exact synthetic quote");
      return {
        path,
        digest: sha256(original),
        start,
        end: start + contents.length,
        quote: contents,
      };
    },
  };
}

type Corpus = ReturnType<typeof corpus>;

function scanFor(plan: RecheckPlan, findings: Evidence = empty): RecheckScan {
  return {
    planPin: plan.pin,
    sources: plan.sources.map((source) => ({
      ...source,
      status: "checked",
      evidence: {
        support: findings.support.filter(({ path }) => path === source.path),
        context: findings.context.filter(({ path }) => path === source.path),
        contrary: findings.contrary.filter(({ path }) => path === source.path),
      },
    })),
  };
}

function dependencyFixture(before: Corpus, after: Corpus, historical: Evidence) {
  const delta = present(compareRecheckManifests(before.manifest, after.manifest));
  const prior = { ...oldPins, scope: "synthetic-scope", pin: "prior-claim", evidence: historical };
  const plan = present(planDependencyRecheck(delta, prior, prior));
  return {
    delta,
    plan,
    assess: (scan: RecheckScan | undefined, read = after.sourceText) =>
      assessDependencyRecheck(delta, prior, prior, scan, before.sourceText, read),
  };
}

describe("pinned dependency recheck components", () => {
  it("derives additions, edits, deletions and ambiguous byte-identical move leads from both inventories", () => {
    const before = corpus(oldPins, { [aa]: support, [bb]: other, [cc]: support });
    const after = corpus(newPins, { [bb]: spareSupport, "to-1.md": support, "to-2.md": support });
    const delta = present(compareRecheckManifests(before.manifest, after.manifest));
    expect(delta).toMatchObject({
      added: [{ path: "to-1.md" }, { path: "to-2.md" }],
      edited: [{ before: { path: bb }, after: { path: bb } }],
      deleted: [{ path: cc }, { path: aa }],
      possibleMoves: [{ from: [cc, aa], to: ["to-1.md", "to-2.md"] }],
      vocabularyChanged: true,
    });
    expect(
      compareRecheckManifests(
        { ...before.manifest, sources: [...before.manifest.sources].reverse() },
        after.manifest
      )?.pin
    ).toBe(delta.pin);
    expect(
      compareRecheckManifests(before.manifest, { ...after.manifest, ...oldPins })
    ).toBeUndefined();
    expect(
      compareRecheckManifests(before.manifest, {
        ...after.manifest,
        sources: [...after.manifest.sources, ...after.manifest.sources],
      })
    ).toBeUndefined();
  });

  it("includes cross-file additions and tracks edited supporting and deleted contrary dependencies", () => {
    const before = corpus(oldPins, { [aa]: support, [bb]: spareSupport, [cc]: exception });
    const after = corpus(newPins, { [aa]: other, [bb]: spareSupport, "new.md": exception });
    const f = dependencyFixture(
      before,
      after,
      evidence(
        [before.quote(aa, support), before.quote(bb, spareSupport)],
        [before.quote(cc, exception)]
      )
    );
    expect(f.plan.sources.map(({ path }) => path)).toEqual([bb, "new.md", aa]);
    expect(f.plan.touchedDependencies).toEqual(
      evidence([before.quote(aa, support)], [before.quote(cc, exception)])
    );
    const examined = evidence([after.quote(bb, spareSupport)], [after.quote("new.md", exception)]);
    expect(f.assess(scanFor(f.plan, examined))).toMatchObject({
      status: "complete",
      lastSupportLost: false,
      unresolvedContrary: false,
      evidence: examined,
      relocations: [{ role: "contrary", before: { path: cc }, after: { path: "new.md" } }],
    });
    expect(f.assess(scanFor(f.plan))).toMatchObject({
      status: "complete",
      lastSupportLost: false,
      unresolvedContrary: true,
    });
  });

  it("retains moved support as a lead without retargeting a reviewed citation", () => {
    const before = corpus(oldPins, { [aa]: support });
    const after = corpus(newPins, { [bb]: `Moved rule\n${support}` });
    const f = dependencyFixture(before, after, evidence([before.quote(aa, support)]));
    expect(f.assess(scanFor(f.plan))).toMatchObject({
      status: "complete",
      evidence: empty,
      lastSupportLost: false,
      relocations: [
        { role: "support", before: before.quote(aa, support), after: after.quote(bb, support) },
      ],
    });
    const rephrased = corpus(newPins, { [bb]: spareSupport });
    const g = dependencyFixture(before, rephrased, evidence([before.quote(aa, support)]));
    expect(g.assess(scanFor(g.plan, evidence([rephrased.quote(bb, spareSupport)])))).toMatchObject({
      status: "complete",
      lastSupportLost: false,
    });
  });

  it("requires checked coverage of each original, both pins, exact quote bytes, and historical readback", () => {
    const before = corpus(oldPins, { [aa]: support });
    const after = corpus(newPins, { [bb]: other, [cc]: exception });
    const f = dependencyFixture(before, after, evidence([before.quote(aa, support)]));
    const full = scanFor(f.plan);
    const first = present(full.sources[0]);
    const flags = {
      ...full,
      sources: [first],
      complete: true,
      eligible: true,
      lastSupportLost: true,
    };
    for (const input of [
      undefined,
      flags,
      { ...full, sources: [first, first] },
      { ...full, planPin: "unbound" },
    ]) {
      expect(f.assess(input)).toEqual({ status: "incomplete", reason: "coverage" });
    }
    expect(f.assess({ ...full, sources: [{ ...first, status: "withheld" }] })).toEqual({
      status: "withheld",
    });
    expect(f.assess(full, () => support)).toEqual({
      status: "incomplete",
      reason: "current-evidence",
    });
    const fabricated = evidence([
      { ...after.quote(bb, other), quote: other.replace("empty", "full!") },
    ]);
    expect(f.assess(scanFor(f.plan, fabricated))).toEqual({
      status: "incomplete",
      reason: "current-evidence",
    });
    const badHistory = dependencyFixture(
      before,
      after,
      evidence([{ ...before.quote(aa, support), start: 1 }])
    );
    expect(badHistory.assess(scanFor(badHistory.plan))).toEqual({
      status: "incomplete",
      reason: "historical-evidence",
    });
    expect(f.assess(full)).toMatchObject({
      status: "complete",
      lastSupportLost: true,
      coverage: full.sources.map(({ path, digest }) => ({ path, digest })),
    });
    const differentVocabulary = corpus(
      { ...newPins, vocabularyPin: "another-vocabulary" },
      { [bb]: other, [cc]: exception }
    );
    expect(
      dependencyFixture(before, differentVocabulary, evidence([before.quote(aa, support)])).assess(
        full
      )
    ).toEqual({ status: "incomplete", reason: "coverage" });
  });
});

const historyId = "recheck-fixture";
const comparisonId = "comparison-fixture";
const audience = "combined-fixture-reader";
const actors = {
  penny: { principalId: "writer", controlId: "synthetic-penny", capacity: "penny" },
  human: { principalId: "reviewer", controlId: "synthetic-human", capacity: "human" },
  owner: { principalId: "owner", controlId: "synthetic-owner", capacity: "owner" },
} satisfies Record<string, VerifiedActor>;

function fixture(before: Corpus, after: Corpus) {
  const issued = new Map<string, { intent: ReviewIntent; actor: VerifiedActor; proofId: string }>();
  const scopes = new Map<string, ReviewAccessTarget>();
  const scans = new Map<string, RecheckScan>();
  const reads: ReviewAccessTarget[] = [];
  const observations: string[] = [];
  let current: ReviewSnapshot = {
    ...before.manifest,
    sourceText: before.sourceText,
    termApproved: () => true,
  };
  let sequence = 0;
  let allowHistory = (_target: ReviewAccessTarget) => true;
  let allowCombined = (_access: SemanticDiffAccess) => true;
  const reviewAuthority: ReviewAuthority = {
    verify(reference, intent) {
      const hit = issued.get(reference);
      if (hit && isDeepStrictEqual(hit.intent, intent))
        return { actor: hit.actor, proofId: hit.proofId };
    },
    canRead(reference, target) {
      if (reference === audience) {
        reads.push(target);
        return allowHistory(target);
      }
      return isDeepStrictEqual(scopes.get(reference), target);
    },
    current: () => current,
  };
  const history = createReviewHistory(historyId, reviewAuthority);
  let observation: SemanticDiffObservation | undefined;
  const diff = createProtectedSemanticDiff(
    {
      canRead: (reference, access) => reference === audience && allowCombined(access),
      observe(id) {
        observations.push(id);
        return observation?.comparisonId === id ? observation : undefined;
      },
    },
    history
  );
  function issue(intent: ReviewIntent, actor: VerifiedActor) {
    const reference = `fixture-assertion-${++sequence}`;
    issued.set(reference, {
      intent: structuredClone(intent),
      actor,
      proofId: `audit-fixture-${sequence}`,
    });
    return reference;
  }
  function submit(draft: RevisionDraft): RevisionRecord {
    const intent = present(proposalIntent(historyId, draft));
    const pin = present(history.appendRevision(draft, issue(intent, actors.penny)));
    const { scope, corpusPin, vocabularyPin } = draft;
    const reference = `fixture-readback-${++sequence}`;
    scopes.set(reference, {
      action: "read-record",
      historyId,
      pin,
      revisionPin: pin,
      scope,
      corpusPin,
      vocabularyPin,
    });
    const record = history.read(pin, reference);
    if (record?.kind !== "revision") throw new Error("Expected exact synthetic revision");
    return record;
  }
  function decide(revision: RevisionRecord, patch: Partial<DecisionIntent> = {}) {
    const { scope, corpusPin, vocabularyPin, disposition, pin: revisionPin } = revision;
    const intent: DecisionIntent = {
      kind: "review",
      historyId,
      revisionPin,
      previous: null,
      scope,
      corpusPin,
      vocabularyPin,
      disposition,
      decision: "accept",
      reason: "Synthetic independent decision.",
      ...patch,
    };
    return present(
      history.appendDecision(
        intent,
        issue(intent, intent.kind === "resolve" ? actors.owner : actors.human)
      )
    );
  }
  function start(evidence: Evidence, scope = "test-tray") {
    const draft: RevisionDraft = {
      subject: { term: "tile", sense: "flat-piece", type: "part" },
      predicate: { term: "can be", sense: "permits", type: "relation" },
      object: { term: "stacked", sense: "vertical-pile", type: "state" },
      ...oldPins,
      evidence,
      previous: null,
      scope,
      disposition: "add",
      reason: "Synthetic assertion.",
    };
    const revision = submit(draft);
    return { draft, revision, revisionPin: revision.pin, decisionPin: decide(revision) };
  }
  function storeScan(prior: RevisionRecord, target: RevisionRecord, findings: Evidence) {
    const delta = present(compareRecheckManifests(before.manifest, after.manifest));
    const plan = present(planDependencyRecheck(delta, prior, target));
    const scan = scanFor(plan, findings);
    scans.set(plan.pin, scan);
    const result = assessDependencyRecheck(
      delta,
      prior,
      target,
      scan,
      before.sourceText,
      after.sourceText
    );
    if (result.status !== "complete") throw new Error("Expected a complete fixture scan");
    return { result, scan };
  }
  return {
    start,
    submit,
    decide,
    history,
    storeScan,
    reads,
    observations,
    scans,
    setHistory: (fn: typeof allowHistory) => {
      allowHistory = fn;
    },
    setCombined: (fn: typeof allowCombined) => {
      allowCombined = fn;
    },
    setCurrent: (patch: Partial<ReviewSnapshot> = {}) => {
      current = {
        ...after.manifest,
        sourceText: after.sourceText,
        termApproved: () => true,
        ...patch,
      };
    },
    view(
      assertions: SemanticDiffObservation["historical"]["assertions"],
      revisions: readonly string[],
      mode: "current" | "proposed" = "current"
    ) {
      observation = {
        comparisonId,
        historical: { ...before, assertions },
        target: { ...after, mode, revisions, recheck: (pin) => scans.get(pin) },
      };
    },
    read: (
      surface: SemanticDiffAccess["surface"] = "diff",
      id = comparisonId,
      reference: unknown = audience
    ) => diff.read(surface, id, reference),
    eligibility: (revision: RevisionRecord) => history.eligibility(revision.pin, audience),
  };
}

describe("integration with live review eligibility", () => {
  it("requires review of moved evidence and routes a new cross-file exception to an independent owner", () => {
    const before = corpus(oldPins, { [aa]: support });
    const after = corpus(newPins, { [bb]: `New location\n${support}`, [cc]: exception });
    const f = fixture(before, after);
    const prior = f.start(evidence([before.quote(aa, support)]));
    const moved = evidence([after.quote(bb, support)]);
    const examined = evidence([after.quote(bb, support)], [after.quote(cc, exception)]);
    const omitted = f.submit({
      ...prior.draft,
      ...newPins,
      previous: prior.revisionPin,
      disposition: "keep",
      evidence: moved,
    });
    f.storeScan(prior.revision, omitted, examined);
    f.setCurrent();
    f.decide(omitted);
    f.view([prior], [omitted.pin]);
    expect(f.read()).toMatchObject({
      status: "available",
      ready: false,
      rows: [
        {
          change: "evidence-changed",
          outcome: "conflict",
          target: { live: { status: "eligible" } },
        },
      ],
    });

    const corrected = f.submit({
      ...prior.draft,
      ...newPins,
      previous: omitted.pin,
      disposition: "keep",
      evidence: examined,
    });
    f.storeScan(prior.revision, corrected, examined);
    f.view([prior], [corrected.pin]);
    expect(f.read()).toMatchObject({
      ready: false,
      rows: [
        {
          outcome: "conflict",
          target: { live: { status: "pending", reason: "owner-decision-required" } },
        },
      ],
    });
    const accepted = f.decide(corrected);
    f.decide(corrected, { kind: "resolve", previous: accepted });
    expect(f.read()).toMatchObject({
      ready: true,
      rows: [{ change: "evidence-changed", outcome: "eligible" }],
    });
  });

  it("rechecks every unchanged survivor against live approvals and withholds on approval loss", () => {
    const unchanged = corpus(oldPins, { [aa]: support });
    const f = fixture(unchanged, unchanged);
    const a = f.start(evidence([unchanged.quote(aa, support)]));
    const b = f.start(evidence([unchanged.quote(aa, support)]), "second-tray");
    f.view([a, b], [a.revisionPin, b.revisionPin]);
    expect(f.read()).toMatchObject({
      ready: true,
      rows: [{ change: "unchanged" }, { change: "unchanged" }],
    });
    f.setCurrent({ termApproved: () => false });
    f.reads.length = 0;
    expect(f.read()).toMatchObject({
      ready: false,
      rows: [
        {
          change: "unchanged",
          outcome: "ineligible",
          target: { live: { reason: "term-not-approved" } },
        },
        {
          change: "unchanged",
          outcome: "ineligible",
          target: { live: { reason: "term-not-approved" } },
        },
      ],
    });
    expect(f.reads.filter(({ action }) => action === "evaluate").map(({ pin }) => pin)).toEqual([
      a.revisionPin,
      b.revisionPin,
    ]);
  });

  it("requires a fresh exact decision for changed citations even at the same pins", () => {
    const unchanged = corpus(oldPins, { [aa]: support, [bb]: spareSupport });
    const f = fixture(unchanged, unchanged);
    const a = f.start(evidence([unchanged.quote(aa, support)]));
    const augmented = evidence([unchanged.quote(aa, support), unchanged.quote(bb, spareSupport)]);
    const kept = f.submit({
      ...a.draft,
      previous: a.revisionPin,
      disposition: "keep",
      evidence: augmented,
    });
    f.storeScan(a.revision, kept, augmented);
    f.view([a], [kept.pin]);
    expect(f.read()).toMatchObject({
      ready: false,
      rows: [{ change: "evidence-changed", outcome: "review-required" }],
    });
    f.decide(kept);
    expect(f.read()).toMatchObject({ ready: true, rows: [{ outcome: "eligible" }] });
  });

  it("withdraws only with independently accepted last-support loss and a live completed recheck at both exact pins", () => {
    const before = corpus(oldPins, { [aa]: support });
    const after = corpus(newPins, { [bb]: other });
    const f = fixture(before, after);
    const prior = f.start(evidence([before.quote(aa, support)]));
    const { result, scan } = f.storeScan(prior.revision, prior.revision, empty);
    f.view([prior], []);
    expect(f.read()).toMatchObject({
      ready: false,
      rows: [{ change: "omitted", outcome: "review-required", recheck: { lastSupportLost: true } }],
    });
    const withdrawal = f.submit({
      ...prior.draft,
      ...newPins,
      previous: prior.revisionPin,
      disposition: "withdraw",
      evidence: empty,
      recheckPin: result.pin,
    });
    const lookup = {
      historical: before.manifest,
      current: after.manifest,
      scan,
      historicalText: before.sourceText,
    };
    f.setCurrent();
    f.view([prior], [withdrawal.pin], "proposed");
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "pending",
      reason: "review-required",
    });
    f.decide(withdrawal);
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "pending",
      reason: "recheck-required",
    });
    f.setCurrent({ withdrawalRecheck: () => ({ ...lookup, scan: { ...scan, sources: [] } }) });
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "pending",
      reason: "recheck-required",
    });
    f.setCurrent({
      withdrawalRecheck: () => ({
        ...lookup,
        current: { ...after.manifest, vocabularyPin: oldPins.vocabularyPin },
      }),
    });
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "pending",
      reason: "recheck-required",
    });
    f.setCurrent({ withdrawalRecheck: () => lookup });
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "eligible",
      disposition: "withdraw",
    });
    expect(f.read()).toMatchObject({
      ready: true,
      mode: "proposed",
      rows: [{ change: "withdrawal", outcome: "eligible" }],
    });
    f.setCurrent({
      withdrawalRecheck: () => {
        f.setCurrent({ vocabularyPin: oldPins.vocabularyPin });
        return lookup;
      },
    });
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "withheld",
      reason: "stale-vocabulary",
    });
    f.setCurrent({ withdrawalRecheck: () => lookup, vocabularyPin: oldPins.vocabularyPin });
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "withheld",
      reason: "stale-vocabulary",
    });
    f.setCurrent({ withdrawalRecheck: () => lookup, corpusPin: oldPins.corpusPin });
    expect(f.eligibility(withdrawal)).toMatchObject({ status: "withheld", reason: "stale-corpus" });
    f.setCurrent({ withdrawalRecheck: () => lookup, termApproved: () => false });
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "withheld",
      reason: "term-not-approved",
    });
  });

  it("rejects a reviewed withdrawal when independent redundant support still remains", () => {
    const before = corpus(oldPins, { [aa]: support, [bb]: spareSupport });
    const after = corpus(newPins, { [bb]: spareSupport });
    const f = fixture(before, after);
    const prior = f.start(evidence([before.quote(aa, support), before.quote(bb, spareSupport)]));
    const { result, scan } = f.storeScan(prior.revision, prior.revision, empty);
    const withdrawal = f.submit({
      ...prior.draft,
      ...newPins,
      previous: prior.revisionPin,
      disposition: "withdraw",
      evidence: empty,
      recheckPin: result.pin,
    });
    f.decide(withdrawal);
    f.setCurrent({
      withdrawalRecheck: () => ({
        historical: before.manifest,
        current: after.manifest,
        scan,
        historicalText: before.sourceText,
      }),
    });
    f.view([prior], [withdrawal.pin]);
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "withheld",
      reason: "withdrawal-not-supported",
    });
    expect(f.read()).toMatchObject({
      ready: false,
      rows: [{ outcome: "ineligible", recheck: { lastSupportLost: false } }],
    });
  });

  it("rejects a completed recheck that is not the receipt bound by the reviewed withdrawal", () => {
    const before = corpus(oldPins, { [aa]: support });
    const after = corpus(newPins, {});
    const f = fixture(before, after);
    const prior = f.start(evidence([before.quote(aa, support)]));
    const { result, scan } = f.storeScan(prior.revision, prior.revision, empty);
    expect(result.lastSupportLost).toBe(true);
    const withdrawal = f.submit({
      ...prior.draft,
      ...newPins,
      previous: prior.revisionPin,
      disposition: "withdraw",
      evidence: empty,
      recheckPin: `dependency-recheck-v1:${"0".repeat(64)}`,
    });
    f.decide(withdrawal);
    f.setCurrent({
      withdrawalRecheck: () => ({
        historical: before.manifest,
        current: after.manifest,
        scan,
        historicalText: before.sourceText,
      }),
    });
    expect(f.eligibility(withdrawal)).toMatchObject({
      status: "pending",
      reason: "recheck-required",
    });
  });

  it("checks an unre-pinned survivor instead of silently dropping it from a current view", () => {
    const before = corpus(oldPins, { [aa]: support });
    const after = corpus({ ...oldPins, vocabularyPin: newPins.vocabularyPin }, { [aa]: support });
    const f = fixture(before, after);
    const prior = f.start(evidence([before.quote(aa, support)]));
    f.storeScan(prior.revision, prior.revision, prior.revision.evidence);
    f.setCurrent();
    f.view([prior], [prior.revisionPin]);
    expect(f.read()).toMatchObject({
      status: "available",
      ready: false,
      rows: [
        {
          change: "unchanged",
          outcome: "ineligible",
          target: { live: { reason: "stale-vocabulary" } },
        },
      ],
    });
  });

  it("does not use a reviewed proposed assertion as current until both pins match", () => {
    const before = corpus(oldPins, { [aa]: support });
    const after = corpus({ ...oldPins, vocabularyPin: newPins.vocabularyPin }, { [aa]: support });
    const f = fixture(before, after);
    const prior = f.start(evidence([before.quote(aa, support)]));
    const kept = f.submit({
      ...prior.draft,
      vocabularyPin: newPins.vocabularyPin,
      previous: prior.revisionPin,
      disposition: "keep",
    });
    f.decide(kept);
    f.view([prior], [kept.pin], "proposed");
    expect(f.read()).toMatchObject({ ready: false, rows: [{ outcome: "incomplete" }] });
    f.storeScan(prior.revision, kept, kept.evidence);
    expect(f.read()).toMatchObject({
      ready: false,
      rows: [
        {
          change: "re-pinned",
          outcome: "ineligible",
          target: { live: { reason: "stale-vocabulary" } },
        },
      ],
    });
    f.setCurrent();
    expect(f.read()).toMatchObject({ ready: true, rows: [{ outcome: "eligible" }] });
  });
});

describe("one protected disclosure boundary", () => {
  it("returns only withheld on every surface for partial grants, missing selection, revocation or withheld work", () => {
    const before = corpus(oldPins, { [aa]: support });
    const after = corpus(newPins, { [bb]: spareSupport });
    const f = fixture(before, after);
    const prior = f.start(evidence([before.quote(aa, support)]));
    const kept = f.submit({
      ...prior.draft,
      ...newPins,
      previous: prior.revisionPin,
      disposition: "keep",
      evidence: evidence([after.quote(bb, spareSupport)]),
    });
    const { scan } = f.storeScan(prior.revision, kept, kept.evidence);
    f.decide(kept);
    f.setCurrent();
    f.view([prior], [kept.pin]);
    for (const surface of [
      "preview",
      "diff",
      "coverage",
      "diagnostics",
      "review",
      "evidence",
      "readback",
    ] as const) {
      expect(f.read(surface, comparisonId, "not-the-audience")).toEqual({ status: "withheld" });
      expect(f.read(surface, "unknown", "not-the-audience")).toEqual({ status: "withheld" });
    }
    expect(f.observations).toEqual([]);
    for (const surface of [
      "preview",
      "diff",
      "coverage",
      "diagnostics",
      "review",
      "evidence",
      "readback",
    ] as const) {
      const authorized = f.read(surface);
      if (authorized.status !== "available") throw new Error("Expected combined disclosure");
      expect(authorized.ready).toBe(true);
      expect(present(authorized.rows[0]).target?.decision?.proofId).toMatch(/^audit-fixture-/u);
      expect(f.read(surface, "unknown")).toEqual({ status: "withheld" });
      f.setHistory(({ corpusPin }) => corpusPin === newPins.corpusPin);
      expect(f.read(surface)).toEqual({ status: "withheld" });
      f.setHistory(({ pin }) => pin !== prior.decisionPin);
      expect(f.read(surface)).toEqual({ status: "withheld" });
      f.setHistory(({ action }) => action !== "evaluate");
      expect(f.read(surface)).toEqual({ status: "withheld" });
      f.setHistory(() => true);
      f.setCombined((access) => access.surface !== surface);
      expect(f.read(surface)).toEqual({ status: "withheld" });
      f.setCombined(() => true);
    }
    const first = present(scan.sources[0]);
    f.scans.set(scan.planPin, { ...scan, sources: [{ ...first, status: "withheld" }] });
    expect(f.read()).toEqual({ status: "withheld" });
    f.scans.set(scan.planPin, scan);
    let check = 0;
    f.setCombined(() => ++check === 1);
    expect(f.read()).toEqual({ status: "withheld" });
    f.setCombined(() => {
      throw new Error("internal synthetic failure");
    });
    expect(f.read()).toEqual({ status: "withheld" });
  });
});
