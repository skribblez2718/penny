import { isDeepStrictEqual } from "node:util";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { renderPreviewHtml } from "./preview-html.js";
import type { PendingProposal } from "./processor-contract.js";
import type { SemanticDiffResult } from "./recheck-diff.js";
import { compareRecheckManifests } from "./recheck-manifest.js";
import { isKey } from "./reviews-contract.js";
import type { SemanticOriginal } from "./semantics.js";
import type { WorkCoverage } from "./work.js";
import { pinsSchema, reference } from "./work-checkpoint.js";
import { buildInventory } from "./work-inventory.js";

const pinSchema = Type.Object(
  {
    buildId: reference,
    worksetId: reference,
    pins: pinsSchema,
    comparisonId: reference,
    manifestDiffPin: Type.Union([reference, Type.Null()]),
  },
  { additionalProperties: false }
);

/** Exact selector, not a grant. `comparisonId` selects the joined views (including target
 * mode) and binds `pins.baseline` to the historical view. `manifestDiffPin` independently
 * binds both source manifests; null is allowed only while the diff is pending. */
export type PreviewPin = Readonly<Static<typeof pinSchema>> & {
  readonly pins: Readonly<Static<typeof pinsSchema>>;
};

export interface PreviewResumePoint {
  readonly pin: PreviewPin;
  /** Non-bearer identity of the exact resumable checkpoint, not a path or a command. */
  readonly checkpointRef: string;
}

export type PreviewAccess =
  | { readonly action: "preview"; readonly pin: PreviewPin }
  | (PreviewResumePoint & { readonly action: "resume" });

export interface PreviewObservation {
  readonly pin: PreviewPin;
  readonly coverage: WorkCoverage;
  /** The processor's pending proposals; each ref is also its attempt result ref. */
  readonly candidates: readonly { sectionId: string; candidate: PendingProposal }[];
  /** Pending means not yet computed, never denied. A withheld diff withholds the whole report.
   * Only authoritative current readback can supply an available diff with mode `current`. */
  readonly diff: SemanticDiffResult | { readonly status: "pending" };
  /** Exact originals admitted for this joined disclosure. Missing originals are not fetched. */
  readonly originals: {
    readonly historical: readonly SemanticOriginal[];
    readonly target: readonly SemanticOriginal[];
  };
  /** Null if there is no checkpoint to hand off. A ref does not indicate resume permission. */
  readonly checkpointRef: string | null;
}

export interface PreviewAuthority {
  /** Authenticate the reference and authorize this exact action and pin. For preview this
   * covers the entire joined aggregate, including originals, reasons and derived counts. */
  canAccess(reference: string, access: PreviewAccess): boolean;
  /** A coherent, immutable observation from the coverage, candidate, diff and source owners.
   * Resolve the baseline/comparison together. Use the protected diff for this reference;
   * never substitute `pending` for a denied comparison. Return undefined on absence or mismatch. The
   * caller bounds the aggregate (including admitted originals and render size) by local policy.
   * These synchronous read ports must not dispatch work or perform writes. */
  observe(reference: string, pin: PreviewPin): PreviewObservation | undefined;
  /** Return the currently admissible point for this exact pin, not the caller's echoed point.
   * Check the coordinator's recovery prerequisites; do not start, retry or write anything. */
  observeResume(reference: string, pin: PreviewPin): PreviewResumePoint | undefined;
}

type Withheld = { readonly status: "withheld" };
export type PreviewResult =
  | Withheld
  | {
      readonly status: "available";
      /** Protected standalone HTML for an operator-owned presentation, not a public export. */
      readonly html: string;
      readonly resumePoint: PreviewResumePoint | null;
    };
export type PreviewResumeResult =
  | Withheld
  | {
      readonly status: "ready";
      /** Structured handoff only. The executor must reauthorize the caller and check the
       * pin, checkpoint and recovery prerequisites under its own admission fence at use. */
      readonly intent: PreviewResumePoint & { readonly kind: "resume-ingestion" };
    };

const withheld = (): Withheld => ({ status: "withheld" });

function isRef(value: unknown): value is string {
  return isKey(value) && Value.Check(reference, value);
}

function parsePin(input: unknown): PreviewPin | undefined {
  if (!Value.Check(pinSchema, input)) return;
  const {
    buildId,
    worksetId,
    comparisonId,
    manifestDiffPin,
    pins: { baseline, config, corpus, vocabulary },
  } = input;
  if (
    ![buildId, worksetId, comparisonId, baseline, config, corpus, vocabulary].every(isRef) ||
    (manifestDiffPin !== null && !isRef(manifestDiffPin))
  )
    return;
  return Object.freeze({
    buildId,
    worksetId,
    comparisonId,
    manifestDiffPin,
    pins: Object.freeze({ baseline, config, corpus, vocabulary }),
  });
}

function matchesBuild({ coverage, diff }: PreviewObservation, pin: PreviewPin): boolean {
  const { documents } = coverage;
  const inventory = buildInventory({
    pins: pin.pins,
    documents: documents.map((doc) => ({ ...doc, sectionIds: doc.sections.map(({ id }) => id) })),
    sections: documents.flatMap((doc) =>
      doc.sections.map(({ id, locator }) => ({ id, locator, documentId: doc.id }))
    ),
  });
  if (inventory.buildId !== pin.buildId || inventory.worksetId !== pin.worksetId) return false;
  if (diff.status === "pending") return true;
  if (diff.status !== "available" || (diff.mode !== "proposed" && diff.mode !== "current"))
    return false;
  const { historical, target } = diff.delta;
  const exactDelta = compareRecheckManifests(historical, target);
  if (
    !exactDelta ||
    exactDelta.pin !== pin.manifestDiffPin ||
    !isDeepStrictEqual(exactDelta, diff.delta)
  )
    return false;
  const digests = new Map(target.sources.map(({ path, digest }) => [path, digest]));
  return (
    target.corpusPin === pin.pins.corpus &&
    target.vocabularyPin === pin.pins.vocabulary &&
    documents.every(({ path, digest }) => digests.get(path) === digest)
  );
}

/** No cache, browser bridge, publication or execution. No check recalls already delivered bytes.
 * The trusted host owns presentation custody and the admission fence for real resume. */
export function createProtectedIngestionPreview(authority: PreviewAuthority) {
  return {
    preview(expected: unknown, reference: unknown): PreviewResult {
      try {
        const pin = parsePin(expected);
        if (!pin || !isKey(reference)) return withheld();
        const access: PreviewAccess = Object.freeze({ action: "preview", pin });
        if (authority.canAccess(reference, access) !== true) return withheld();
        const observation = authority.observe(reference, pin);
        if (
          !observation ||
          !isDeepStrictEqual(observation.pin, pin) ||
          observation.diff.status === "withheld" ||
          !matchesBuild(observation, pin)
        )
          return withheld();
        const { checkpointRef } = observation;
        if (checkpointRef !== null && !isRef(checkpointRef)) return withheld();
        const resumePoint = checkpointRef === null ? null : Object.freeze({ pin, checkpointRef });
        const html = renderPreviewHtml(observation, pin, resumePoint);
        if (authority.canAccess(reference, access) !== true) return withheld();
        return { status: "available", html, resumePoint };
      } catch {
        return withheld();
      }
    },
    prepareResume(
      expected: unknown,
      checkpointRef: unknown,
      reference: unknown
    ): PreviewResumeResult {
      try {
        const pin = parsePin(expected);
        if (!pin || !isRef(checkpointRef) || !isKey(reference)) return withheld();
        const access: PreviewAccess = Object.freeze({ action: "resume", pin, checkpointRef });
        if (authority.canAccess(reference, access) !== true) return withheld();
        const current = authority.observeResume(reference, pin);
        if (
          !current ||
          current.checkpointRef !== checkpointRef ||
          !isDeepStrictEqual(current.pin, pin)
        )
          return withheld();
        if (authority.canAccess(reference, access) !== true) return withheld();
        return {
          status: "ready",
          intent: Object.freeze({ kind: "resume-ingestion", pin, checkpointRef }),
        };
      } catch {
        return withheld();
      }
    },
  };
}
