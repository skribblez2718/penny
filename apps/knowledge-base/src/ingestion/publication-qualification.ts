import { isDeepStrictEqual } from "node:util";

export interface Original {
  readonly id: string;
  readonly root: string;
  readonly version: string;
  readonly sha256: string;
  readonly portions: readonly {
    readonly id: string;
    readonly classId: string;
    readonly sha256: string;
  }[];
}

export interface CorpusSnapshot {
  readonly revision: string;
  readonly originals: readonly Original[];
}

export interface ExtractionConfig {
  readonly version: string;
  /** Exact effective configuration, including model and evaluator versions/settings. */
  readonly sha256: string;
  readonly maxBytesRead: number;
}

interface RepresentedClass {
  readonly root: string;
  readonly version: string;
  readonly classId: string;
  readonly bounded: readonly string[];
  readonly unseen: readonly string[];
}

export interface QualificationPlan {
  readonly corpus: CorpusSnapshot;
  readonly config: ExtractionConfig;
  /** Original or portion byte digests known to have been exposed during development/tuning. */
  readonly exposedSha256: readonly string[];
  readonly classes: readonly RepresentedClass[];
}

interface SampleResult {
  readonly portionId: string;
  readonly outcome: "pass" | "fail";
}

interface GateReport<T extends SampleResult> {
  readonly plan: QualificationPlan;
  readonly assessor: string;
  readonly results: readonly T[];
}

export interface Qualification {
  readonly plan: QualificationPlan;
  readonly bounded: GateReport<SampleResult & { readonly bytesRead: number }>;
  readonly unseen: GateReport<SampleResult>;
}

export interface PortionSource {
  readonly originalId: string;
  readonly originalSha256: string;
  readonly portionSha256: string;
}

interface QualifiedPortion {
  readonly source: PortionSource;
  readonly applicability: "bounded-measured" | "unseen-measured" | "covered-unmeasured";
}

function classKey(root: string, version: string, classId: string): string {
  return JSON.stringify([root, version, classId]);
}

function isDigest(value: string): boolean {
  return value.length === 64 && /^[0-9a-f]+$/.test(value);
}

function indexPortions(corpus: CorpusSnapshot) {
  const originals = new Set<string>();
  const portions = new Map<string, { key: string; source: PortionSource }>();
  for (const original of corpus.originals) {
    if (
      !original.id ||
      originals.has(original.id) ||
      !original.root ||
      !original.version ||
      !isDigest(original.sha256)
    )
      return null;
    originals.add(original.id);
    for (const portion of original.portions) {
      if (!portion.id || portions.has(portion.id) || !portion.classId || !isDigest(portion.sha256))
        return null;
      portions.set(portion.id, {
        key: classKey(original.root, original.version, portion.classId),
        source: {
          originalId: original.id,
          originalSha256: original.sha256,
          portionSha256: portion.sha256,
        },
      });
    }
  }
  return portions;
}

function indexResults<T extends SampleResult>(results: readonly T[], cohort: ReadonlySet<string>) {
  const index = new Map<string, T>();
  for (const result of results) {
    if (!cohort.has(result.portionId) || index.has(result.portionId)) return null;
    index.set(result.portionId, result);
  }
  return index;
}

/**
 * Applicability, not authorization. Inputs are typed snapshots from their respective owners,
 * not wire input. This checks declared cohorts and recorded outcomes; it cannot establish when
 * a plan was frozen, actual assessor independence/exposure, or statistical representativeness.
 * Each class needs a nonempty predeclared cohort for each gate, with every declared sample passing.
 * Null means the pin or evidence structure is invalid. Missing map entries are ineligible;
 * covered but unsampled entries have no measured result.
 */
export function qualifyPortions(
  corpus: CorpusSnapshot,
  config: ExtractionConfig,
  { plan, bounded, unseen }: Qualification
): ReadonlyMap<string, QualifiedPortion> | null {
  if (
    !corpus.revision ||
    !config.version ||
    !isDigest(config.sha256) ||
    !Number.isSafeInteger(config.maxBytesRead) ||
    config.maxBytesRead < 1 ||
    !isDeepStrictEqual(corpus, plan.corpus) ||
    !isDeepStrictEqual(config, plan.config) ||
    !isDeepStrictEqual(bounded.plan, plan) ||
    !isDeepStrictEqual(unseen.plan, plan) ||
    !bounded.assessor ||
    !unseen.assessor ||
    bounded.assessor === unseen.assessor ||
    !plan.exposedSha256.every(isDigest)
  )
    return null;

  const portions = indexPortions(corpus);
  if (!portions) return null;
  const classes = new Map<string, RepresentedClass>();
  const boundedIds = new Set<string>();
  const unseenIds = new Set<string>();
  const exposed = new Set(plan.exposedSha256);
  const register = (ids: readonly string[], key: string, cohort: Set<string>, heldOut: boolean) => {
    for (const id of ids) {
      const portion = portions.get(id);
      if (!portion || portion.key !== key || cohort.has(id)) return false;
      const { originalSha256, portionSha256 } = portion.source;
      if (heldOut && (exposed.has(originalSha256) || exposed.has(portionSha256))) return false;
      if (!heldOut) {
        exposed.add(originalSha256);
        exposed.add(portionSha256);
      }
      cohort.add(id);
    }
    return true;
  };

  for (const scope of plan.classes) {
    const key = classKey(scope.root, scope.version, scope.classId);
    if (classes.has(key) || !register(scope.bounded, key, boundedIds, false)) return null;
    classes.set(key, scope);
  }
  // Treat all known portions of a seen original as exposed, across class/root boundaries.
  const exposedOriginals = new Set(exposed);
  for (const { source } of portions.values()) {
    if (exposedOriginals.has(source.originalSha256)) exposed.add(source.portionSha256);
  }
  for (const [key, scope] of classes) {
    if (!register(scope.unseen, key, unseenIds, true)) return null;
  }
  const boundedResults = indexResults(bounded.results, boundedIds);
  const unseenResults = indexResults(unseen.results, unseenIds);
  if (!boundedResults || !unseenResults) return null;

  const qualifiedClasses = new Set<string>();
  for (const [key, scope] of classes) {
    if (!scope.bounded.length || !scope.unseen.length) continue;
    const boundedPass = scope.bounded.every((id) => {
      const result = boundedResults.get(id);
      return (
        result?.outcome === "pass" &&
        Number.isSafeInteger(result.bytesRead) &&
        result.bytesRead > 0 &&
        result.bytesRead <= config.maxBytesRead
      );
    });
    if (boundedPass && scope.unseen.every((id) => unseenResults.get(id)?.outcome === "pass"))
      qualifiedClasses.add(key);
  }
  const eligible = new Map<string, QualifiedPortion>();
  for (const [id, { key, source }] of portions) {
    if (!qualifiedClasses.has(key)) continue;
    eligible.set(id, {
      source,
      applicability: boundedIds.has(id)
        ? "bounded-measured"
        : unseenIds.has(id)
          ? "unseen-measured"
          : "covered-unmeasured",
    });
  }
  return eligible;
}
