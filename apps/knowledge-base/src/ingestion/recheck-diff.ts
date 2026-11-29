import {
  compareRecheckManifests,
  samePins,
  type ManifestDelta,
  type RecheckManifest,
} from "./recheck-manifest.js";
import {
  assessDependencyRecheck,
  evidenceMatchesManifest,
  planDependencyRecheck,
  sameEvidence,
  type RecheckPlan,
  type RecheckResult,
  type RecheckScan,
  type SourceReader,
} from "./recheck.js";
import { isKey } from "./reviews-contract.js";
import type {
  DecisionRecord,
  ReviewEligibility,
  ReviewHistory,
  RevisionRecord,
} from "./reviews.js";

const surfaces = [
  "preview",
  "diff",
  "coverage",
  "diagnostics",
  "review",
  "evidence",
  "readback",
] as const;
export type SemanticDiffSurface = (typeof surfaces)[number];
export interface SemanticDiffAccess {
  readonly surface: SemanticDiffSurface;
  /** Immutable selector for both complete views and their disclosure boundary, not a grant. */
  readonly comparisonId: string;
}

interface PinnedView {
  readonly manifest: RecheckManifest;
  sourceText: SourceReader;
}

/** One coherent, bounded host observation. Assertion inventories are not model responses. */
export interface SemanticDiffObservation {
  readonly comparisonId: string;
  readonly historical: PinnedView & {
    readonly assertions: readonly { revisionPin: string; decisionPin: string }[];
  };
  readonly target: PinnedView & {
    readonly mode: "proposed" | "current";
    /** Every surviving or new assertion, and every explicit withdrawal, in this view. */
    readonly revisions: readonly string[];
    recheck(planPin: string): RecheckScan | undefined;
  };
}

export interface SemanticDiffAuthority {
  /** Authorize the full joined disclosure for this exact action/selector (both views, all
   * sources, review, coverage, and diagnostics). Authorization to either side alone is insufficient. */
  canRead(reference: string, access: SemanticDiffAccess): boolean;
  observe(comparisonId: string): SemanticDiffObservation | undefined;
}

interface ReviewedRevision {
  readonly revision: RevisionRecord;
  readonly decision: DecisionRecord | null;
}

export interface SemanticDiffRow {
  readonly historical: ReviewedRevision | null;
  readonly target: (ReviewedRevision & { readonly live: ReviewEligibility }) | null;
  readonly change:
    | "added"
    | "unchanged"
    | "re-pinned"
    | "evidence-changed"
    | "qualified"
    | "withdrawal"
    | "omitted";
  readonly plan: RecheckPlan | null;
  readonly recheck: Exclude<RecheckResult, { status: "withheld" }> | null;
  readonly outcome: "eligible" | "review-required" | "incomplete" | "conflict" | "ineligible";
}

export type SemanticDiffResult =
  | { readonly status: "withheld" }
  | {
      readonly status: "available";
      readonly mode: SemanticDiffObservation["target"]["mode"];
      readonly delta: ManifestDelta;
      readonly rows: readonly SemanticDiffRow[];
      /** Advisory only. There is no publication or withdrawal effect here. */
      readonly ready: boolean;
    };

function changeOf(
  before: RevisionRecord | undefined,
  after: RevisionRecord | undefined
): SemanticDiffRow["change"] {
  if (!after) return "omitted";
  if (after.disposition === "withdraw") return "withdrawal";
  if (!before) return "added";
  if (before.scope !== after.scope) return "qualified";
  if (!sameEvidence(before.evidence, after.evidence)) return "evidence-changed";
  return before.pin === after.pin ? "unchanged" : "re-pinned";
}

function rowOutcome(
  target: SemanticDiffRow["target"],
  before: RevisionRecord | undefined,
  recheck: SemanticDiffRow["recheck"],
  targetBound: boolean
): SemanticDiffRow["outcome"] {
  if (recheck?.status === "incomplete") return "incomplete";
  if (
    recheck?.unresolvedContrary ||
    (target?.live.status === "pending" && target.live.reason === "owner-decision-required")
  )
    return "conflict";
  if (!target) return recheck?.evidence.contrary.length ? "conflict" : "review-required";
  const { revision, live } = target;
  if (!targetBound) return "ineligible";
  if (recheck && !sameEvidence(recheck.evidence, revision.evidence))
    return recheck.evidence.contrary.length ? "conflict" : "review-required";
  if (revision.disposition === "withdraw" && (!before || !recheck?.lastSupportLost))
    return "ineligible";
  if (live.status === "eligible") return "eligible";
  return live.status === "pending" ? "review-required" : "ineligible";
}

const withheld = (): SemanticDiffResult => ({ status: "withheld" });

/**
 * One disclosure boundary for all surfaces. The host injects the actual review ledger, not the
 * processor. No independent reason/count/partial-view API and no cross-request result cache.
 * Host observations must be immutable and synchronous; this is not a writer/transaction fence.
 */
export function createProtectedSemanticDiff(
  authority: SemanticDiffAuthority,
  history: ReviewHistory
) {
  function read(
    surface: SemanticDiffSurface,
    comparisonId: unknown,
    reference: unknown
  ): SemanticDiffResult {
    if (!surfaces.includes(surface) || !isKey(comparisonId) || !isKey(reference)) return withheld();
    const access = Object.freeze({ surface, comparisonId });
    try {
      if (authority.canRead(reference, access) !== true) return withheld();
      const observation = authority.observe(comparisonId);
      if (!observation || observation.comparisonId !== comparisonId) return withheld();
      const { historical, target } = observation;
      if (target.mode !== "current" && target.mode !== "proposed") return withheld();
      const delta = compareRecheckManifests(historical.manifest, target.manifest);
      if (!delta) return withheld();

      function revisionAt(pin: string) {
        const record = history.read(pin, reference);
        if (record?.kind === "revision") return record;
      }
      function decisionAt(pin: string, revisionPin: string) {
        const record = history.read(pin, reference);
        if (record?.kind === "decision" && record.intent.revisionPin === revisionPin) return record;
      }

      const prior = new Map<string, ReviewedRevision>();
      for (const { revisionPin, decisionPin } of historical.assertions) {
        const revision = revisionAt(revisionPin);
        const decision = decisionAt(decisionPin, revisionPin);
        if (
          !revision ||
          !samePins(revision, delta.historical) ||
          revision.disposition === "withdraw" ||
          decision?.intent.decision !== "accept" ||
          prior.has(revision.claimId)
        )
          return withheld();
        prior.set(revision.claimId, { revision, decision });
      }
      const next = new Map<string, RevisionRecord>();
      for (const pin of target.revisions) {
        const revision = revisionAt(pin);
        if (!revision || next.has(revision.claimId)) return withheld();
        next.set(revision.claimId, revision);
      }

      const rows: SemanticDiffRow[] = [];
      for (const claim of new Set([...prior.keys(), ...next.keys()])) {
        const historicalRow = prior.get(claim) ?? null;
        const before = historicalRow?.revision;
        const after = next.get(claim);
        const change = changeOf(before, after);
        const historicalText: SourceReader = (path) => historical.sourceText(path);
        const targetText: SourceReader = (path) => target.sourceText(path);
        let plan: RecheckPlan | null = null;
        let recheck: SemanticDiffRow["recheck"] = null;
        // The withdrawal uses the predecessor as the target identity to avoid a receipt/record pin cycle.
        const basis = after?.disposition === "withdraw" ? before : (after ?? before);
        if (
          basis &&
          (delta.corpusChanged ||
            delta.vocabularyChanged ||
            (change !== "unchanged" && change !== "re-pinned"))
        ) {
          const subject = { pin: basis.pin, scope: basis.scope };
          plan = planDependencyRecheck(delta, before, subject) ?? null;
          const result = assessDependencyRecheck(
            delta,
            before,
            subject,
            plan ? target.recheck(plan.pin) : undefined,
            historicalText,
            targetText
          );
          if (result.status === "withheld") return withheld();
          recheck = result;
        } else if (
          before &&
          !evidenceMatchesManifest(before.evidence, delta.historical, historicalText)
        ) {
          recheck = { status: "incomplete", reason: "historical-evidence" };
        }

        let current: SemanticDiffRow["target"] = null;
        const targetBound = Boolean(
          after &&
          samePins(after, delta.target) &&
          evidenceMatchesManifest(after.evidence, delta.target, targetText)
        );
        if (after) {
          const live = history.eligibility(after.pin, reference);
          if (!live) return withheld();
          const decision =
            live.decisionPin === null ? null : decisionAt(live.decisionPin, after.pin);
          if (decision === undefined) return withheld();
          current = { revision: after, decision, live };
        }
        rows.push({
          historical: historicalRow,
          target: current,
          change,
          plan,
          recheck,
          outcome: rowOutcome(current, before, recheck, targetBound),
        });
      }
      if (authority.canRead(reference, access) !== true) return withheld();
      return {
        status: "available",
        mode: target.mode,
        delta,
        rows,
        ready: rows.every(({ outcome }) => outcome === "eligible"),
      };
    } catch {
      return withheld();
    }
  }
  return { read };
}
