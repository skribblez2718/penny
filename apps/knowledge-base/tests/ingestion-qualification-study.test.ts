import { describe, expect, it } from "vitest";
import type {
  CorpusSnapshot,
  ExtractionConfig,
} from "../src/ingestion/publication-qualification.js";
import {
  pinQualificationStudyObservation,
  prepareQualificationStudy,
  type QualificationStudy,
  type QualificationStudyAuthority,
  type QualificationStudyBasis,
  type QualificationStudyObservation,
  type QualificationStudyResult,
} from "../src/ingestion/qualification-study.js";
import { sha256 } from "../src/provenance-source.js";

const limits = { maxNodes: 4_000, maxCodeUnits: 40_000 };
const digest = (name: string) => sha256(`synthetic:${name}`);
const baseConfig = { version: "synthetic-1", sha256: digest("config"), maxBytesRead: 100 };
const policy = {
  minAssessedDocuments: 1,
  minAssessedExpected: 2,
  minExpectedMatchRate: 1,
  maxMismatches: 0,
  maxCostMicrounits: 20,
};

function frozenBasis() {
  const scope = { root: "root", version: "source-1", classId: "rule" };
  const original = (id: string, portionId: string) => ({
    id,
    root: scope.root,
    version: scope.version,
    sha256: digest(id),
    portions: [{ id: portionId, classId: scope.classId, sha256: digest(portionId) }],
  });
  const bounded = original("doc-bounded", "p-bounded");
  bounded.portions.push({ id: "p-reviewed-zero", classId: scope.classId, sha256: digest("zero") });
  const extra = original("doc-other", "p-other");
  extra.version = "source-2";
  return {
    version: 1,
    studyId: "synthetic-study-1",
    kind: "synthetic",
    corpus: {
      revision: "fixture-revision",
      originals: [
        bounded,
        original("doc-unseen", "p-unseen"),
        original("doc-class", "p-covered"),
        extra,
      ],
    },
    config: { ...baseConfig },
    evaluationSpecSha256: digest("evaluation-spec"),
    costUnit: "synthetic-credit",
    gates: {
      bounded: {
        captureSha256: digest("bounded-capture"),
        oracleSha256: digest("bounded-oracle"),
        thresholds: { ...policy },
      },
      unseen: {
        captureSha256: digest("unseen-capture"),
        oracleSha256: digest("unseen-oracle"),
        thresholds: { ...policy },
      },
    },
    classes: [
      {
        ...scope,
        bounded: [
          { portionId: "p-bounded", expectedIds: ["item-a", "item-b"] },
          { portionId: "p-reviewed-zero", expectedIds: [] },
        ],
        unseen: [{ portionId: "p-unseen", expectedIds: ["item-a", "item-b"] }],
      },
    ],
    priorExposure: [
      { sha256: digest("doc-bounded"), kind: "source-only" },
      { sha256: digest("doc-bounded"), kind: "tuning" },
      { sha256: digest("not-in-corpus"), kind: "prior-assessment" },
    ],
  } satisfies QualificationStudyBasis;
}

function requireValue<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Missing synthetic test value");
  return value;
}

function observations(study: QualificationStudy) {
  function arm(gate: "bounded" | "unseen", name: "clean" | "incremental") {
    const annotation = (id: string, item: string) => ({
      id,
      semanticSha256: digest(`${item}-semantics`),
      evidenceSha256: digest(`${item}-evidence`),
    });
    // Arm-local candidate IDs and ordering deliberately differ without changing semantic/evidence meaning.
    const a = annotation(`${name}-1`, "a");
    const b = annotation(`${name}-2`, "b");
    return {
      arm: name,
      documents: [
        {
          originalId: `doc-${gate}`,
          status: "complete",
          attempted: true,
          executionSha256: digest(`${gate}-${name}-run`),
          usage: {
            status: "measured",
            bytesRead: 90,
            costMicrounits: 6,
            evidenceSha256: digest(`${gate}-${name}-usage`),
          },
        },
      ],
      reviews: [
        {
          portionId: `p-${gate}`,
          status: "assessed",
          assessmentSha256: digest(`${gate}-${name}-assessment`),
          annotations: name === "clean" ? [a, b] : [b, a],
          comparisons: [
            { outcome: "match", expectedId: "item-a", annotationId: a.id },
            { outcome: "match", expectedId: "item-b", annotationId: b.id },
          ],
        },
        ...(gate === "bounded"
          ? [
              {
                portionId: "p-reviewed-zero",
                status: "assessed" as const,
                assessmentSha256: digest(`${name}-zero-review`),
                annotations: [],
                comparisons: [],
              },
            ]
          : []),
      ],
    } satisfies QualificationStudyObservation["arms"][number];
  }
  const observation = (gate: "bounded" | "unseen", arms: QualificationStudyObservation["arms"]) =>
    ({
      version: 1,
      gate,
      basisPin: study.basisPin,
      config: { ...study.basis.config },
      captureSha256: study.basis.gates[gate].captureSha256,
      arms,
    }) satisfies QualificationStudyObservation;
  return {
    bounded: observation("bounded", [arm("bounded", "clean"), arm("bounded", "incremental")]),
    unseen: observation("unseen", [arm("unseen", "clean")]),
  };
}

// A synthetic owner supplies receipts separately. Neither these hashes nor this helper authenticates a real owner.
function approve(
  study: QualificationStudy,
  bounded: unknown,
  unseen: unknown
): QualificationStudyAuthority {
  return {
    approval: { basisPin: study.basisPin, approvalSha256: digest("pre-run-approval") },
    bounded: {
      observationPin: requireValue(pinQualificationStudyObservation(bounded, limits)),
      assessorControlId: "bounded-control",
      sourceVerificationSha256: digest("bounded-source-check"),
      assessmentVerificationSha256: digest("bounded-assessment-check"),
    },
    unseen: {
      observationPin: requireValue(pinQualificationStudyObservation(unseen, limits)),
      assessorControlId: "unseen-control",
      sourceVerificationSha256: digest("unseen-source-check"),
      assessmentVerificationSha256: digest("unseen-assessment-check"),
      independenceVerificationSha256: digest("separate-unseen-check"),
    },
  };
}

function fixture(basis: unknown = frozenBasis()) {
  const study = requireValue(prepareQualificationStudy(basis, limits));
  const { bounded, unseen } = observations(study);
  return { study, bounded, unseen, authority: approve(study, bounded, unseen) };
}

function reported(result: QualificationStudyResult) {
  if (result.status !== "reported") throw new Error(`Expected report, got ${result.reason}`);
  return result.report;
}

function changeMainReview(
  obs: QualificationStudyObservation,
  armIndex: number,
  change: (
    review: Extract<
      QualificationStudyObservation["arms"][number]["reviews"][number],
      { status: "assessed" }
    >
  ) => QualificationStudyObservation["arms"][number]["reviews"][number]
): QualificationStudyObservation {
  return {
    ...obs,
    arms: obs.arms.map((arm, i) =>
      i !== armIndex
        ? arm
        : {
            ...arm,
            reviews: arm.reviews.map((review, j) => {
              if (j !== 0) return review;
              if (review.status !== "assessed")
                throw new Error("Unexpected synthetic review state");
              return change(review);
            }),
          }
    ),
  };
}

describe("qualification study reports", () => {
  it("pins a synthetic report and distinguishes measurements, represented coverage and out-of-class portions", () => {
    const draft = frozenBasis();
    const { study, bounded, unseen, authority } = fixture(draft);
    draft.config.maxBytesRead = 1;
    const report = reported(study.report(bounded, unseen, authority));
    const publicationCorpus: CorpusSnapshot = report.basis.corpus;
    const publicationConfig: ExtractionConfig = report.basis.config;
    expect(publicationCorpus.revision).toBe("fixture-revision");
    expect(publicationConfig.maxBytesRead).toBe(100);
    expect(report.basis.kind).toBe("synthetic");
    expect(report.basis.priorExposure.map(({ kind }) => kind)).toEqual([
      "source-only",
      "tuning",
      "prior-assessment",
    ]);
    expect(report.basisPin).toBe(authority.approval.basisPin);
    expect(report.reportPin).toMatch(/^qualification-report-v1:[a-f0-9]{64}$/);
    expect(reported(study.report({ ...bounded, version: 1 }, unseen, authority)).reportPin).toBe(
      report.reportPin
    );
    expect(Object.isFrozen(report.gates.bounded.observation.arms[0]?.reviews)).toBe(true);
    expect(report.classes).toMatchObject([
      {
        covered: true,
        bounded: [
          {
            documents: { declared: 1, attempted: 1, assessed: 1, states: { complete: 1 } },
            annotations: { declaredExpected: 2, assessedExpected: 2, matches: 2, omissions: 0 },
          },
          { expectedMatchRate: 1, blockers: [] },
        ],
        unseen: { documents: { declared: 1 }, annotations: { declaredExpected: 2 } },
        parity: [
          {
            portionId: "p-bounded",
            semantic: "match",
            evidence: "match",
            paired: "match",
            assessment: "match",
          },
          {
            portionId: "p-reviewed-zero",
            semantic: "match",
            evidence: "match",
            paired: "match",
            assessment: "match",
          },
        ],
      },
    ]);
    expect(
      report.portions.map(({ portionId, covered, applicability }) => [
        portionId,
        covered,
        applicability,
      ])
    ).toEqual([
      ["p-bounded", true, "bounded-measured"],
      ["p-reviewed-zero", true, "bounded-measured"],
      ["p-unseen", true, "unseen-measured"],
      ["p-covered", true, "covered-unmeasured"],
      ["p-other", false, "not-covered"],
    ]);
    expect(report.gates.bounded.usage).toMatchObject({
      bytesRead: 180,
      costMicrounits: 12,
      blockers: [],
    });
  });

  it("counts explicit omissions and unexpected emissions, never dropping them from the denominators", () => {
    const { study, bounded, unseen } = fixture();
    const observed = changeMainReview(unseen, 0, (review) => ({
      ...review,
      comparisons: [
        { outcome: "omission", expectedId: "item-a" },
        { outcome: "mismatch", expectedId: "item-b", annotationId: "clean-1" },
        { outcome: "mismatch", expectedId: null, annotationId: "clean-2" },
      ],
    }));
    const report = reported(study.report(bounded, observed, approve(study, bounded, observed)));
    const scope = requireValue(report.classes[0]);
    expect(scope.unseen.annotations).toEqual({
      declaredExpected: 2,
      assessedExpected: 2,
      unassessedExpected: 0,
      assessedEmitted: 2,
      matches: 0,
      mismatches: 1,
      unexpected: 1,
      omissions: 1,
    });
    expect(scope.unseen.blockers).toEqual(["match-rate", "mismatches"]);
    expect(report.portions).toContainEqual(
      expect.objectContaining({
        portionId: "p-unseen",
        covered: false,
        applicability: "unseen-measured",
      })
    );
    expect(report.portions).toContainEqual(
      expect.objectContaining({
        portionId: "p-covered",
        covered: false,
        applicability: "not-covered",
      })
    );
    const silentlyMissing = changeMainReview(unseen, 0, (review) => ({
      ...review,
      comparisons: [],
    }));
    expect(
      study.report(bounded, silentlyMissing, approve(study, bounded, silentlyMissing))
    ).toEqual({ status: "blocked", reason: "cohort-evidence" });
  });

  it.each(["bounded", "unseen"] as const)(
    "requires nonempty predeclared document and annotation denominators for %s",
    (gate) => {
      const draft = frozenBasis();
      const scope = requireValue(draft.classes[0]);
      const noDocs = { ...draft, classes: [{ ...scope, [gate]: [] }] };
      const noAnnotations = {
        ...draft,
        classes: [
          { ...scope, [gate]: scope[gate].map((sample) => ({ ...sample, expectedIds: [] })) },
        ],
      };
      expect(prepareQualificationStudy(noDocs, limits)).toBeNull();
      expect(prepareQualificationStudy(noAnnotations, limits)).toBeNull();
    }
  );

  it("tests each supplied threshold against assessed documents and expected annotations, not portions or emitted rows", () => {
    const draft = frozenBasis();
    draft.gates.bounded.thresholds.minAssessedDocuments = 2;
    draft.gates.unseen.thresholds.minAssessedExpected = 3;
    const { study, bounded, unseen, authority } = fixture(draft);
    const scope = requireValue(reported(study.report(bounded, unseen, authority)).classes[0]);
    expect(scope.covered).toBe(false);
    expect(scope.bounded.map(({ blockers }) => blockers)).toEqual([
      ["insufficient-assessed-documents"],
      ["insufficient-assessed-documents"],
    ]);
    expect(scope.unseen.blockers).toEqual(["insufficient-assessed-annotations"]);
  });

  it.each(["semanticSha256", "evidenceSha256"] as const)(
    "reports clean-vs-incremental %s mismatch with equal counts and outcomes",
    (field) => {
      const { study, bounded, unseen } = fixture();
      const changed = changeMainReview(bounded, 1, (review) => ({
        ...review,
        annotations: review.annotations.map((item) =>
          item.id === "incremental-1" ? { ...item, [field]: digest("differs") } : item
        ),
      }));
      const scope = requireValue(
        reported(study.report(changed, unseen, approve(study, changed, unseen))).classes[0]
      );
      expect(scope.covered).toBe(false);
      expect(scope.bounded.map(({ expectedMatchRate }) => expectedMatchRate)).toEqual([1, 1]);
      expect(scope.parity[0]).toEqual({
        portionId: "p-bounded",
        semantic: field === "semanticSha256" ? "mismatch" : "match",
        evidence: field === "evidenceSha256" ? "mismatch" : "match",
        paired: "mismatch",
        assessment: "mismatch",
      });
    }
  );

  it("detects crossed evidence bindings even when both marginal fingerprint sets agree", () => {
    const { study, bounded, unseen } = fixture();
    const changed = changeMainReview(bounded, 1, (review) => ({
      ...review,
      annotations: review.annotations.map((item) => ({
        ...item,
        evidenceSha256: digest(item.id === "incremental-1" ? "b-evidence" : "a-evidence"),
      })),
    }));
    const scope = requireValue(
      reported(study.report(changed, unseen, approve(study, changed, unseen))).classes[0]
    );
    expect(scope.covered).toBe(false);
    expect(scope.parity[0]).toMatchObject({
      semantic: "match",
      evidence: "match",
      paired: "mismatch",
    });
  });

  it.each([
    { status: "not-attempted", attempted: false },
    { status: "attempted", attempted: true },
    { status: "complete", attempted: true },
    { status: "malformed", attempted: true },
    { status: "partial", attempted: true },
    { status: "failed", attempted: true },
    { status: "withheld", attempted: false },
    { status: "withheld", attempted: true },
  ] as const)(
    "does not convert $status (attempted=$attempted) into an assessed zero",
    ({ status, attempted }) => {
      const { study, bounded, unseen } = fixture();
      const uncertain = changeMainReview(unseen, 0, ({ portionId }) => ({
        portionId,
        status: "uncertain",
        evidenceSha256: digest("uncertainty"),
      }));
      const observed: QualificationStudyObservation = {
        ...uncertain,
        arms: uncertain.arms.map((arm) => ({
          ...arm,
          documents: arm.documents.map((doc) => ({
            ...doc,
            status,
            attempted,
            usage: attempted
              ? { status: "unknown", evidenceSha256: digest("unknown-usage") }
              : null,
          })),
        })),
      };
      const report = reported(study.report(bounded, observed, approve(study, bounded, observed)));
      expect(report.classes[0]).toMatchObject({
        covered: false,
        unseen: {
          documents: {
            declared: 1,
            attempted: Number(attempted),
            assessed: 0,
            states: { [status]: 1 },
          },
          annotations: {
            declaredExpected: 2,
            assessedExpected: 0,
            unassessedExpected: 2,
            omissions: 0,
          },
          expectedMatchRate: null,
          unassessedPortions: 1,
        },
      });
      expect(report.portions).toContainEqual(
        expect.objectContaining({ portionId: "p-unseen", applicability: "sample-unassessed" })
      );
      expect(report.gates.unseen.usage.costMicrounits).toBe(attempted ? null : 0);
      if (attempted) expect(report.gates.unseen.usage.blockers).toEqual(["usage-unknown"]);
    }
  );

  it("withholds the study rate when a nominal zero remains unreviewed despite other assessed rows", () => {
    const { study, bounded, unseen } = fixture();
    const changed: QualificationStudyObservation = {
      ...bounded,
      arms: bounded.arms.map((arm) => ({
        ...arm,
        reviews: arm.reviews.map((review) =>
          review.portionId !== "p-reviewed-zero"
            ? review
            : {
                portionId: review.portionId,
                status: "unassessed",
                evidenceSha256: digest("no-zero-review"),
              }
        ),
      })),
    };
    const scope = requireValue(
      reported(study.report(changed, unseen, approve(study, changed, unseen))).classes[0]
    );
    expect(scope.covered).toBe(false);
    expect(scope.bounded[0]).toMatchObject({
      annotations: { assessedExpected: 2, matches: 2 },
      expectedMatchRate: null,
      unassessedPortions: 1,
      blockers: ["insufficient-assessed-documents", "unresolved-assessment"],
    });
    expect(scope.parity[1]).toMatchObject({ portionId: "p-reviewed-zero", paired: "unassessed" });
  });

  it("uses supplied quality tolerances without issuing per-sample pass/fail signoffs", () => {
    const draft = frozenBasis();
    draft.gates.unseen.thresholds.minExpectedMatchRate = 0.5;
    draft.gates.unseen.thresholds.maxMismatches = 1;
    const { study, bounded, unseen } = fixture(draft);
    const changed = changeMainReview(unseen, 0, (review) => ({
      ...review,
      comparisons: [
        { outcome: "match", expectedId: "item-a", annotationId: "clean-1" },
        { outcome: "omission", expectedId: "item-b" },
        { outcome: "mismatch", expectedId: null, annotationId: "clean-2" },
      ],
    }));
    const report = reported(study.report(bounded, changed, approve(study, bounded, changed)));
    expect(report.classes[0]).toMatchObject({
      covered: true,
      unseen: {
        expectedMatchRate: 0.5,
        annotations: { omissions: 1, unexpected: 1 },
        blockers: [],
      },
    });
    expect(report.portions.find(({ portionId }) => portionId === "p-unseen")).not.toHaveProperty(
      "outcome"
    );
  });

  it("refuses to count complete-review annotations for a partial document", () => {
    const { study, bounded, unseen } = fixture();
    const partial = {
      ...unseen,
      arms: unseen.arms.map((arm) => ({
        ...arm,
        documents: arm.documents.map((doc) => ({ ...doc, status: "partial" })),
      })),
    };
    expect(study.report(bounded, partial, approve(study, bounded, partial))).toEqual({
      status: "blocked",
      reason: "cohort-evidence",
    });
  });

  it("reports a read-bound violation per document, not by summing both arms against one arm's limit", () => {
    const draft = frozenBasis();
    draft.config.maxBytesRead = 89;
    const { study, bounded, unseen, authority } = fixture(draft);
    const report = reported(study.report(bounded, unseen, authority));
    expect(report.gates.bounded.usage).toMatchObject({
      overByteLimit: 2,
      blockers: ["read-bound"],
    });
    expect(report.gates.unseen.usage).toMatchObject({ overByteLimit: 1, blockers: ["read-bound"] });
    expect(report.classes[0]).toMatchObject({ covered: false });
  });

  it("retains exact cost overruns and refuses coverage even with perfect assessments", () => {
    const draft = frozenBasis();
    draft.gates.bounded.thresholds.maxCostMicrounits = 11;
    const { study, bounded, unseen, authority } = fixture(draft);
    const report = reported(study.report(bounded, unseen, authority));
    expect(report.gates.bounded.usage).toMatchObject({
      costMicrounits: 12,
      blockers: ["cost-bound"],
    });
    expect(report.classes[0]).toMatchObject({ covered: false });
  });

  it.each(["source-only", "tuning", "prior-assessment", "unknown"] as const)(
    "rejects an unseen original with %s exposure on a sibling portion",
    (kind) => {
      const draft = frozenBasis();
      const unseenDoc = requireValue(draft.corpus.originals[1]);
      const sibling = {
        id: "sibling-portion",
        classId: "another-class",
        sha256: digest("seen-sibling"),
      };
      unseenDoc.portions.push(sibling);
      expect(prepareQualificationStudy(draft, limits)).not.toBeNull();
      expect(
        prepareQualificationStudy(
          { ...draft, priorExposure: [{ sha256: sibling.sha256, kind }] },
          limits
        )
      ).toBeNull();
    }
  );

  it("rejects unseen bytes reused from the bounded cohort, even under a different original ID", () => {
    const draft = frozenBasis();
    const bounded = requireValue(draft.corpus.originals[0]);
    const unseen = requireValue(draft.corpus.originals[1]);
    requireValue(unseen.portions[0]).sha256 = requireValue(bounded.portions[1]).sha256;
    expect(prepareQualificationStudy(draft, limits)).toBeNull();
  });

  it("rejects a receipt for a different observation, basis, or assessor under common control", () => {
    const { study, bounded, unseen, authority } = fixture();
    expect(study.report(bounded, unseen, null)).toEqual({ status: "blocked", reason: "authority" });
    expect(
      study.report(bounded, unseen, {
        ...authority,
        unseen: { ...authority.unseen, assessorControlId: authority.bounded.assessorControlId },
      })
    ).toEqual({ status: "blocked", reason: "authority" });
    const wrongReceipt = {
      ...authority,
      unseen: { ...authority.unseen, observationPin: authority.bounded.observationPin },
    };
    expect(study.report(bounded, unseen, wrongReceipt)).toEqual({
      status: "blocked",
      reason: "observation-binding",
    });
    for (const newBasis of [
      { ...frozenBasis(), kind: "real" },
      { ...frozenBasis(), studyId: "a-different-freeze" },
    ]) {
      const otherStudy = requireValue(prepareQualificationStudy(newBasis, limits));
      const other = observations(otherStudy);
      expect(otherStudy.report(other.bounded, other.unseen, authority)).toEqual({
        status: "blocked",
        reason: "authority",
      });
    }
  });

  it("refuses an observation under the wrong effective configuration or capture even with matching receipt pins", () => {
    const { study, bounded, unseen } = fixture();
    for (const changed of [
      { ...unseen, config: { ...unseen.config, sha256: digest("wrong-config") } },
      { ...unseen, captureSha256: bounded.captureSha256 },
    ])
      expect(study.report(bounded, changed, approve(study, bounded, changed))).toEqual({
        status: "blocked",
        reason: "observation-binding",
      });
  });

  it("rejects unbudgeted or ambiguous structures without reading getters", () => {
    const { study, bounded, unseen, authority } = fixture();
    expect(prepareQualificationStudy(frozenBasis(), { ...limits, maxNodes: 1 })).toBeNull();
    expect(pinQualificationStudyObservation(unseen, { ...limits, maxCodeUnits: 1 })).toBeNull();
    const withAccessor = {
      ...unseen,
      get captureSha256() {
        throw new Error("Must not read a getter");
      },
    };
    expect(study.report(bounded, withAccessor, authority)).toEqual({
      status: "blocked",
      reason: "observation-shape",
    });
    expect(pinQualificationStudyObservation({ ...unseen, arms: Array(1) }, limits)).toBeNull();
    expect(
      pinQualificationStudyObservation({ ...unseen, independenceVerified: true }, limits)
    ).toBeNull();
  });
});
