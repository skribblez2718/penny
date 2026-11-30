import { isDeepStrictEqual } from "node:util";
import { compareText } from "../provenance-source.js";
import type { PortionSource } from "./publication-qualification.js";
import {
  authoritySchema,
  basisSchema,
  observationSchema,
  readStudyValue,
  studyPin,
  type QualificationStudyArm,
  type QualificationStudyAuthority,
  type QualificationStudyBasis,
  type QualificationStudyGate,
  type QualificationStudyLimits,
  type QualificationStudyObservation,
  type QualificationStudyReview,
  type QualificationStudySample,
} from "./qualification-study-contract.js";

export type {
  QualificationStudyAuthority,
  QualificationStudyBasis,
  QualificationStudyLimits,
  QualificationStudyObservation,
} from "./qualification-study-contract.js";

type Scope = QualificationStudyBasis["classes"][number];
type Policy = QualificationStudyBasis["gates"][QualificationStudyGate]["thresholds"];
type Assessment = Extract<QualificationStudyReview, { status: "assessed" }>;
type IndexedSample = QualificationStudySample & { readonly originalId: string };
type Parity = "match" | "mismatch" | "unassessed";

function classKey({ root, version, classId }: Pick<Scope, "root" | "version" | "classId">) {
  return JSON.stringify([root, version, classId]);
}

function indexBy<T>(rows: readonly T[], idFor: (row: T) => string) {
  const index = new Map<string, T>();
  for (const row of rows) {
    const id = idFor(row);
    if (index.has(id)) return null;
    index.set(id, row);
  }
  return index;
}

function indexBasis(basis: QualificationStudyBasis) {
  const originals = indexBy(basis.corpus.originals, (item) => item.id);
  if (!originals || !indexBy(basis.classes, classKey)) return null;
  const portions = new Map<string, { key: string; source: PortionSource }>();
  for (const original of originals.values()) {
    for (const portion of original.portions) {
      if (portions.has(portion.id)) return null;
      portions.set(portion.id, {
        key: classKey({ ...original, classId: portion.classId }),
        source: {
          originalId: original.id,
          originalSha256: original.sha256,
          portionSha256: portion.sha256,
        },
      });
    }
  }
  const cohorts = {
    bounded: new Map<string, IndexedSample>(),
    unseen: new Map<string, IndexedSample>(),
  };
  const documents = { bounded: new Set<string>(), unseen: new Set<string>() };
  const samples = new Set<string>();
  const directlyExposed = new Set(basis.priorExposure.map(({ sha256 }) => sha256));
  for (const scope of basis.classes) {
    const key = classKey(scope);
    for (const gate of ["bounded", "unseen"] as const) {
      // Both gates need both a document denominator and an expected-annotation denominator.
      if (!scope[gate].some(({ expectedIds }) => expectedIds.length > 0)) return null;
      for (const sample of scope[gate]) {
        const member = portions.get(sample.portionId);
        if (
          !member ||
          member.key !== key ||
          samples.has(sample.portionId) ||
          new Set(sample.expectedIds).size !== sample.expectedIds.length
        )
          return null;
        const { originalId, originalSha256, portionSha256 } = member.source;
        samples.add(sample.portionId);
        cohorts[gate].set(sample.portionId, { ...sample, originalId });
        documents[gate].add(originalId);
        if (gate === "bounded") {
          directlyExposed.add(originalSha256);
          directlyExposed.add(portionSha256);
        }
      }
    }
  }
  // Directly exposed originals (including those with a known exposed portion) contribute all
  // their portion digests. Reject unseen originals sharing any such bytes. This check detects
  // known exact overlap, not undisclosed exposure or near-duplicates.
  const includesExposure = (
    original: QualificationStudyBasis["corpus"]["originals"][number],
    exposed: ReadonlySet<string>
  ) => exposed.has(original.sha256) || original.portions.some(({ sha256 }) => exposed.has(sha256));
  const exposed = new Set(directlyExposed);
  for (const original of originals.values()) {
    if (!includesExposure(original, directlyExposed)) continue;
    exposed.add(original.sha256);
    for (const { sha256 } of original.portions) exposed.add(sha256);
  }
  for (const original of originals.values()) {
    if (documents.unseen.has(original.id) && includesExposure(original, exposed)) return null;
  }
  return { cohorts, documents, portions };
}

type BasisIndex = NonNullable<ReturnType<typeof indexBasis>>;

function validAssessment(sample: QualificationStudySample, review: Assessment) {
  const remainingExpected = new Set(sample.expectedIds);
  const remainingActual = new Set(review.annotations.map(({ id }) => id));
  if (remainingActual.size !== review.annotations.length) return false;
  for (const item of review.comparisons) {
    if (item.expectedId !== null && !remainingExpected.delete(item.expectedId)) return false;
    if (item.outcome !== "omission" && !remainingActual.delete(item.annotationId)) return false;
  }
  return !remainingExpected.size && !remainingActual.size;
}

function indexArm(arm: QualificationStudyArm, gate: QualificationStudyGate, index: BasisIndex) {
  const expectedDocs = index.documents[gate];
  const expectedReviews = index.cohorts[gate];
  if (arm.documents.length !== expectedDocs.size || arm.reviews.length !== expectedReviews.size)
    return null;
  const documents = indexBy(arm.documents, ({ originalId }) => originalId);
  const reviews = indexBy(arm.reviews, ({ portionId }) => portionId);
  if (!documents || !reviews) return null;
  const reviewedDocuments = new Set(expectedDocs);
  for (const doc of documents.values()) {
    if (
      !expectedDocs.has(doc.originalId) ||
      (doc.usage !== null) !== doc.attempted ||
      (doc.status !== "withheld" && doc.attempted !== (doc.status !== "not-attempted"))
    )
      return null;
    if (doc.status !== "complete") reviewedDocuments.delete(doc.originalId);
  }
  for (const [id, review] of reviews) {
    const sample = expectedReviews.get(id);
    const doc = sample && documents.get(sample.originalId);
    if (!sample || !doc) return null;
    if (review.status !== "assessed") reviewedDocuments.delete(doc.originalId);
    else if (doc.status !== "complete" || !validAssessment(sample, review)) return null;
  }
  return { arm: arm.arm, documents, reviews, reviewedDocuments };
}

type ArmIndex = NonNullable<ReturnType<typeof indexArm>>;

function summarizeArm(arm: ArmIndex, samples: readonly IndexedSample[], policy: Policy) {
  const documentIds = new Set(samples.map(({ originalId }) => originalId));
  const documents = {
    declared: documentIds.size,
    attempted: 0,
    assessed: 0,
    states: {
      "not-attempted": 0,
      attempted: 0,
      complete: 0,
      malformed: 0,
      partial: 0,
      failed: 0,
      withheld: 0,
    },
  };
  const annotations = {
    declaredExpected: 0,
    assessedExpected: 0,
    unassessedExpected: 0,
    assessedEmitted: 0,
    matches: 0,
    mismatches: 0,
    unexpected: 0,
    omissions: 0,
  };
  for (const id of documentIds) {
    const doc = arm.documents.get(id);
    if (!doc) throw new Error("Missing indexed study document");
    documents.states[doc.status]++;
    if (doc.attempted) documents.attempted++;
    if (arm.reviewedDocuments.has(id)) documents.assessed++;
  }
  let unresolved = 0;
  for (const sample of samples) {
    const review = arm.reviews.get(sample.portionId);
    annotations.declaredExpected += sample.expectedIds.length;
    if (!review) throw new Error("Missing indexed study assessment");
    if (review.status !== "assessed") {
      annotations.unassessedExpected += sample.expectedIds.length;
      unresolved++;
      continue;
    }
    annotations.assessedExpected += sample.expectedIds.length;
    annotations.assessedEmitted += review.annotations.length;
    for (const item of review.comparisons) {
      if (item.outcome === "match") annotations.matches++;
      else if (item.outcome === "omission") annotations.omissions++;
      else if (item.expectedId === null) annotations.unexpected++;
      else annotations.mismatches++;
    }
  }
  const blockers: StudyAssessmentBlocker[] = [];
  if (documents.assessed < policy.minAssessedDocuments)
    blockers.push("insufficient-assessed-documents");
  if (annotations.assessedExpected < policy.minAssessedExpected)
    blockers.push("insufficient-assessed-annotations");
  if (unresolved) blockers.push("unresolved-assessment");
  // A partial assessment has no study rate. In a complete assessment, the denominator is the
  // predeclared opportunities, including explicit omissions, not just the annotations emitted.
  const expectedMatchRate = unresolved ? null : annotations.matches / annotations.declaredExpected;
  if (expectedMatchRate !== null && expectedMatchRate < policy.minExpectedMatchRate)
    blockers.push("match-rate");
  if (annotations.mismatches + annotations.unexpected > policy.maxMismatches)
    blockers.push("mismatches");
  return {
    arm: arm.arm,
    documents,
    annotations,
    unassessedPortions: unresolved,
    expectedMatchRate,
    blockers,
  };
}

function compareArms(
  clean: QualificationStudyReview | undefined,
  incremental: QualificationStudyReview | undefined
) {
  const unassessed: Parity = "unassessed";
  if (clean?.status !== "assessed" || incremental?.status !== "assessed")
    return {
      semantic: unassessed,
      evidence: unassessed,
      paired: unassessed,
      assessment: unassessed,
    };
  const parity = (left: string[], right: string[]): Parity =>
    isDeepStrictEqual(left.sort(compareText), right.sort(compareText)) ? "match" : "mismatch";
  const fingerprints = (review: Assessment, field: "semanticSha256" | "evidenceSha256") =>
    review.annotations.map((annotation) => annotation[field]);
  const pairs = (review: Assessment) =>
    review.annotations.map(({ semanticSha256, evidenceSha256 }) =>
      JSON.stringify([semanticSha256, evidenceSha256])
    );
  const assessed = (review: Assessment) => {
    const annotations = new Map(
      review.annotations.map(({ id, semanticSha256, evidenceSha256 }) => [
        id,
        [semanticSha256, evidenceSha256],
      ])
    );
    return review.comparisons.map((row) =>
      JSON.stringify([
        row.outcome,
        row.expectedId,
        row.outcome === "omission" ? null : annotations.get(row.annotationId),
      ])
    );
  };
  return {
    semantic: parity(
      fingerprints(clean, "semanticSha256"),
      fingerprints(incremental, "semanticSha256")
    ),
    evidence: parity(
      fingerprints(clean, "evidenceSha256"),
      fingerprints(incremental, "evidenceSha256")
    ),
    paired: parity(pairs(clean), pairs(incremental)),
    assessment: parity(assessed(clean), assessed(incremental)),
  };
}

// maxBytesRead is checked per document observation per arm; the spend cap is per whole gate.
// This is accounting over attested observations, not a runtime quota or per-portion byte proof.
function summarizeUsage(arms: readonly ArmIndex[], maxBytesRead: number, maxCost: number) {
  let bytes = 0;
  let cost = 0;
  let unknown = 0;
  let overByteLimit = 0;
  for (const arm of arms) {
    for (const { usage } of arm.documents.values()) {
      if (usage?.status === "unknown") unknown++;
      else if (usage) {
        bytes += usage.bytesRead;
        cost += usage.costMicrounits;
        if (usage.bytesRead > maxBytesRead) overByteLimit++;
      }
    }
  }
  const blockers: StudyUsageBlocker[] = [];
  if (unknown) blockers.push("usage-unknown");
  const overflow = !Number.isSafeInteger(bytes) || !Number.isSafeInteger(cost);
  if (overflow) blockers.push("usage-overflow");
  if (overByteLimit) blockers.push("read-bound");
  if (cost > maxCost) blockers.push("cost-bound");
  return {
    bytesRead: unknown || overflow ? null : bytes,
    costMicrounits: unknown || overflow ? null : cost,
    unknown,
    overByteLimit,
    blockers,
  };
}

function readObservation(input: unknown, limits: QualificationStudyLimits) {
  return readStudyValue(observationSchema, input, limits);
}

/** Content pin for separately authenticating one observation; not evidence validation or a grant. */
export function pinQualificationStudyObservation(
  input: unknown,
  limits: QualificationStudyLimits
): string | null {
  const observation = readObservation(input, limits);
  return observation && studyPin("qualification-observation-v1", observation);
}

function freezeReport<T extends object>(value: T): Readonly<T> {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === "object" && !Object.isFrozen(child)) freezeReport(child);
  }
  return Object.freeze(value);
}

/**
 * Predeclare and pin a bounded study before exposure. Pinning is not approval. The trusted host must
 * enforce the actual read/spend limits, capture parity, oracle custody, reviewer independence and
 * authenticate owner receipts for the exact pins before submitting them. This module has no I/O
 * and never grants access or publication. In particular it cannot establish blindness or source
 * verification from an arm label, status, matching hash, or distinct assessor names.
 */
export function prepareQualificationStudy(input: unknown, limits: QualificationStudyLimits) {
  const envelope = { ...limits };
  const basis: QualificationStudyBasis | null = readStudyValue(basisSchema, input, envelope);
  if (!basis) return null;
  const index = indexBasis(basis);
  if (!index) return null;
  const basisPin = studyPin("qualification-study-v1", basis);

  const bindObservation = (
    gate: QualificationStudyGate,
    observation: QualificationStudyObservation
  ) => {
    if (
      observation.basisPin !== basisPin ||
      observation.gate !== gate ||
      !isDeepStrictEqual(observation.config, basis.config) ||
      observation.captureSha256 !== basis.gates[gate].captureSha256
    )
      return null;
    return indexBy(observation.arms, ({ arm }) => arm);
  };

  const report = (
    boundedInput: unknown,
    unseenInput: unknown,
    trustedAuthority: QualificationStudyAuthority | null
  ) => {
    const authority: QualificationStudyAuthority | null = readStudyValue(
      authoritySchema,
      trustedAuthority,
      envelope
    );
    if (
      !authority ||
      authority.approval.basisPin !== basisPin ||
      authority.bounded.assessorControlId === authority.unseen.assessorControlId
    )
      return { status: "blocked", reason: "authority" } as const;
    const bounded = readObservation(boundedInput, envelope);
    const unseen = readObservation(unseenInput, envelope);
    if (!bounded || !unseen) return { status: "blocked", reason: "observation-shape" } as const;
    const boundedArms = bindObservation("bounded", bounded);
    const unseenArms = bindObservation("unseen", unseen);
    if (
      !boundedArms ||
      !unseenArms ||
      studyPin("qualification-observation-v1", bounded) !== authority.bounded.observationPin ||
      studyPin("qualification-observation-v1", unseen) !== authority.unseen.observationPin
    )
      return { status: "blocked", reason: "observation-binding" } as const;
    const clean = boundedArms.get("clean");
    const incremental = boundedArms.get("incremental");
    const heldOut = unseenArms.get("clean");
    if (!clean || !incremental || !heldOut || unseenArms.size !== 1)
      return { status: "blocked", reason: "cohort-evidence" } as const;
    const boundedClean = indexArm(clean, "bounded", index);
    const boundedIncremental = indexArm(incremental, "bounded", index);
    const unseenClean = indexArm(heldOut, "unseen", index);
    if (!boundedClean || !boundedIncremental || !unseenClean)
      return { status: "blocked", reason: "cohort-evidence" } as const;

    const { gates, config } = basis;
    const boundedUsage = summarizeUsage(
      [boundedClean, boundedIncremental],
      config.maxBytesRead,
      gates.bounded.thresholds.maxCostMicrounits
    );
    const unseenUsage = summarizeUsage(
      [unseenClean],
      config.maxBytesRead,
      gates.unseen.thresholds.maxCostMicrounits
    );
    const represented = new Set<string>();
    const samplesFor = (scope: Scope, gate: QualificationStudyGate) =>
      scope[gate].map(({ portionId }) => {
        const sample = index.cohorts[gate].get(portionId);
        if (!sample) throw new Error("Missing indexed study sample");
        return sample;
      });
    const classes = basis.classes.map((scope) => {
      const boundedSamples = samplesFor(scope, "bounded");
      const boundedReports = [boundedClean, boundedIncremental].map((arm) =>
        summarizeArm(arm, boundedSamples, gates.bounded.thresholds)
      );
      const unseenReport = summarizeArm(
        unseenClean,
        samplesFor(scope, "unseen"),
        gates.unseen.thresholds
      );
      const parity = scope.bounded.map(({ portionId }) => ({
        portionId,
        ...compareArms(
          boundedClean.reviews.get(portionId),
          boundedIncremental.reviews.get(portionId)
        ),
      }));
      const covered =
        !boundedUsage.blockers.length &&
        !unseenUsage.blockers.length &&
        boundedReports.every(({ blockers }) => !blockers.length) &&
        !unseenReport.blockers.length &&
        parity.every(({ semantic, evidence, paired, assessment }) =>
          [semantic, evidence, paired, assessment].every((result) => result === "match")
        );
      if (covered) represented.add(classKey(scope));
      return {
        root: scope.root,
        version: scope.version,
        classId: scope.classId,
        bounded: boundedReports,
        unseen: unseenReport,
        parity,
        covered,
      };
    });
    const portions = [...index.portions].map(([portionId, { key, source }]) => {
      const covered = represented.has(key);
      let applicability: StudyApplicability;
      if (index.cohorts.bounded.has(portionId)) {
        const assessed =
          boundedClean.reviews.get(portionId)?.status === "assessed" &&
          boundedIncremental.reviews.get(portionId)?.status === "assessed";
        applicability = assessed ? "bounded-measured" : "sample-unassessed";
      } else if (index.cohorts.unseen.has(portionId)) {
        applicability =
          unseenClean.reviews.get(portionId)?.status === "assessed"
            ? "unseen-measured"
            : "sample-unassessed";
      } else {
        applicability = covered ? "covered-unmeasured" : "not-covered";
      }
      return { portionId, source, covered, applicability };
    });
    const result = {
      version: 1,
      basisPin,
      basis,
      authority,
      gates: {
        bounded: { observation: bounded, usage: boundedUsage },
        unseen: { observation: unseen, usage: unseenUsage },
      },
      classes,
      portions,
    } as const;
    return {
      status: "reported",
      report: freezeReport({ ...result, reportPin: studyPin("qualification-report-v1", result) }),
    } as const;
  };

  return Object.freeze({ basis, basisPin, report });
}

/** A measurement describes only a declared sample, even when its class fails policy. */
export type StudyApplicability =
  | "bounded-measured"
  | "unseen-measured"
  | "sample-unassessed"
  | "covered-unmeasured"
  | "not-covered";
export type StudyAssessmentBlocker =
  | "insufficient-assessed-documents"
  | "insufficient-assessed-annotations"
  | "unresolved-assessment"
  | "match-rate"
  | "mismatches";
export type StudyUsageBlocker = "usage-unknown" | "usage-overflow" | "read-bound" | "cost-bound";
export type QualificationStudy = NonNullable<ReturnType<typeof prepareQualificationStudy>>;
export type QualificationStudyResult = ReturnType<QualificationStudy["report"]>;
export type QualificationStudyReport = Extract<
  QualificationStudyResult,
  { status: "reported" }
>["report"];
