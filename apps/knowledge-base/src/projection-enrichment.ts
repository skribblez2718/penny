import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { isEligibleMarkdownPath } from "./corpus-path.js";
import type { Neo4jItem } from "./neo4j.js";
import type {
  MarkdownReference,
  ModelAdmission,
  ModelCandidate,
  ModelProposal,
  Section,
  SourceLocator,
  SourceQuote,
  SupportedClaim,
  prepareProvenanceGraph,
} from "./provenance.js";
import { compareText, documentActivation, identity, sha256 } from "./provenance-source.js";

export interface EnrichmentChanges {
  readonly added: readonly string[];
  readonly retained: readonly string[];
  readonly removed: readonly string[];
}

// Bound both the durable working set and a complete (not sampled) review.
const MAX_ANNOTATIONS = 128;
const MAX_STATE_BYTES = 128 * 1024;
const MAX_REVIEW_BYTES = 48 * 1024;
export const projectionEnrichmentId = "kb-meta:enrichment";

const closed = { additionalProperties: false };
const digest = Type.String({ pattern: "^[a-f0-9]{64}$" });
const text = Type.String({ minLength: 1 });
const anchor = Type.Object(
  {
    path: text,
    sectionId: Type.String({ pattern: "^section:[a-f0-9]{64}$" }),
    context: digest,
    offset: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    line: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    quote: text,
  },
  closed
);
const annotation = Type.Union([
  Type.Object(
    {
      kind: Type.Union([Type.Literal("span"), Type.Literal("entity")]),
      modelId: text,
      evidence: anchor,
    },
    closed
  ),
  Type.Object(
    { kind: Type.Literal("inferred"), modelId: text, from: anchor, to: anchor, relation: text },
    closed
  ),
  Type.Object(
    { kind: Type.Literal("explicit"), modelId: text, from: anchor, to: anchor, reference: digest },
    closed
  ),
]);
const state = Type.Object(
  {
    version: Type.Literal(1),
    annotations: Type.Array(annotation, { maxItems: MAX_ANNOTATIONS }),
    emptyCheckedBy: Type.Optional(text),
  },
  closed
);

type Anchor = Static<typeof anchor>;

export function enrichmentBatchFits(proposalsJson: string): boolean {
  return withinBytes(proposalsJson, MAX_STATE_BYTES);
}
type RetainedAnnotation = Static<typeof annotation>;
export interface RetainedEnrichment {
  readonly annotations: readonly RetainedAnnotation[];
  /** Snapshot-specific checked-empty result, not an annotation or reusable model grant. */
  readonly emptyCheckedBy?: string;
}
export type EnrichmentBuildRefusal = "retained-enrichment-limit" | "enrichment-review-limit";

type StateRead =
  | { kind: "verified"; state: RetainedEnrichment }
  | { kind: "refused"; reason: "retained-enrichment-unverified" | "retained-enrichment-limit" };

function anchors(value: RetainedAnnotation): readonly Anchor[] {
  return "evidence" in value ? [value.evidence] : [value.from, value.to];
}

// Identity is independent of rebased locations and of the proposing model. An
// already approved annotation wins over later duplicates, preserving attribution.
function annotationKey(value: RetainedAnnotation): string {
  return identity(
    "annotation",
    value.kind,
    anchors(value).map(({ path, sectionId, offset, quote }) => [path, sectionId, offset, quote]),
    value.kind === "inferred" ? value.relation : null
  );
}

function meaningful(value: string): boolean {
  return !!value.trim() && value.isWellFormed();
}

function withinBytes(text: string, max: number): boolean {
  return text.length <= max && Buffer.byteLength(text, "utf8") <= max;
}

export function enrichmentModels({ annotations, emptyCheckedBy }: RetainedEnrichment): string[] {
  return emptyCheckedBy !== undefined
    ? [emptyCheckedBy]
    : [...new Set(annotations.map(({ modelId }) => modelId))].sort(compareText);
}

export function readEnrichmentState(item: Neo4jItem | null, expectedDigest: string): StateRead {
  const invalid = { kind: "refused", reason: "retained-enrichment-unverified" } as const;
  if (item?.kind !== "entity" || item.id !== projectionEnrichmentId) return invalid;
  if (!withinBytes(item.name, MAX_STATE_BYTES))
    return { kind: "refused", reason: "retained-enrichment-limit" };
  if (sha256(item.name) !== expectedDigest) return invalid;
  let decoded: unknown;
  try {
    decoded = JSON.parse(item.name);
  } catch {
    return invalid;
  }
  if (
    decoded &&
    typeof decoded === "object" &&
    "annotations" in decoded &&
    Array.isArray(decoded.annotations) &&
    decoded.annotations.length > MAX_ANNOTATIONS
  )
    return { kind: "refused", reason: "retained-enrichment-limit" };
  if (!Value.Check(state, decoded) || JSON.stringify(decoded) !== item.name) return invalid;
  const { annotations, emptyCheckedBy } = decoded;
  if (
    annotations.length
      ? emptyCheckedBy !== undefined
      : !emptyCheckedBy || !meaningful(emptyCheckedBy)
  )
    return invalid;
  let last = "";
  for (const entry of annotations) {
    if (
      !meaningful(entry.modelId) ||
      (entry.kind === "inferred" && !meaningful(entry.relation)) ||
      anchors(entry).some(
        ({ path, quote, offset }) =>
          !isEligibleMarkdownPath(path) ||
          !meaningful(quote) ||
          !Number.isSafeInteger(offset + quote.length)
      )
    )
      return invalid;
    const key = annotationKey(entry);
    if (key <= last) return invalid;
    last = key;
  }
  return { kind: "verified", state: { annotations, emptyCheckedBy } };
}

// Plain single-line labels: quote control/format characters rather than sending
// arbitrary Markdown bytes (including terminal controls) to the review renderer.
function display(value: string): string {
  return JSON.stringify(value).replace(
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
    (char) => `\\u{${char.codePointAt(0)?.toString(16)}}`
  );
}

function label(value: RetainedAnnotation): string {
  const gated = anchors(value).some(
    ({ path }) => documentActivation(path) === "trusted-trigger-required"
  );
  const evidence = anchors(value).map(({ path, line, offset, quote }) => {
    const preview =
      documentActivation(path) === "trusted-trigger-required"
        ? "[trigger-gated quotation]"
        : quote.length > 96
          ? `${display(quote.slice(0, 96).toWellFormed())}…`
          : display(quote);
    return `${display(path)}:${line} (section offsets ${offset}–${offset + quote.length}) ${preview}`;
  });
  const kind =
    value.kind === "inferred"
      ? `inferred ${gated ? "[trigger-gated relation]" : display(value.relation)}`
      : value.kind === "explicit"
        ? "explicit link confirmation"
        : value.kind;
  return `${kind}: ${evidence.join(" → ")} [${display(value.modelId)}]${gated ? ` (${annotationKey(value)})` : ""}`;
}

type PreparedGraph = ReturnType<typeof prepareProvenanceGraph>;
type AdmittedBatch = Extract<ModelAdmission, { status: "checked" }>;
type EnrichmentBuild =
  | {
      kind: "ready";
      name: string | null;
      models: readonly string[];
      candidates: readonly { candidate: ModelCandidate; modelId: string }[];
      changes: EnrichmentChanges;
    }
  | { kind: "refused"; reason: EnrichmentBuildRefusal };

export function reconcileEnrichment(
  { graph, revalidate }: PreparedGraph,
  previous: RetainedEnrichment,
  batch: AdmittedBatch | undefined
): EnrichmentBuild {
  if (
    previous.annotations.length > MAX_ANNOTATIONS ||
    (batch && batch.candidates.length > MAX_ANNOTATIONS)
  )
    return { kind: "refused", reason: "retained-enrichment-limit" };
  const sections = new Map(graph.sections.map((section) => [section.id, section]));
  const docs = new Map(graph.documents.map((document) => [document.path, document]));
  const refs = new Map(graph.references.map((reference) => [reference.id, reference]));
  const contexts = new Map<string, string>();
  function span({ path, start, end }: SourceLocator): string {
    const doc = docs.get(path);
    if (!doc) throw new Error("Annotation refers outside the admitted graph.");
    return doc.text.slice(start, end);
  }

  function context(section: Section): string {
    const pending: Section[] = [];
    let cursor: Section | undefined = section;
    while (cursor && !contexts.has(cursor.id)) {
      pending.push(cursor);
      cursor = cursor.parentId ? sections.get(cursor.parentId) : undefined;
    }
    let digest = cursor ? contexts.get(cursor.id) : null;
    for (const current of pending.reverse()) {
      digest = sha256(
        JSON.stringify([digest, current.reason, current.anchor, span(current.locator)])
      );
      contexts.set(current.id, digest);
    }
    if (!digest) throw new Error("Annotation section has no context.");
    return digest;
  }

  function anchored(claim: SupportedClaim): Anchor {
    const section = sections.get(claim.sectionId);
    if (!section) throw new Error("Annotation has no section.");
    return {
      path: claim.locator.path,
      sectionId: section.id,
      context: context(section),
      offset: claim.locator.start - section.locator.start,
      line: claim.locator.startLine,
      quote: span(claim.locator),
    };
  }

  function linkContext(ref: MarkdownReference | undefined): string | null {
    if (ref?.target.status !== "resolved") return null;
    return sha256(
      JSON.stringify([
        ref.id,
        ref.syntax,
        ref.rawTarget,
        ref.definition ? span(ref.definition) : null,
        ref.target.documentId,
        ref.target.sectionId,
        ref.target.activation,
      ])
    );
  }

  function preserve(candidate: ModelCandidate, modelId: string): RetainedAnnotation {
    if ("evidence" in candidate)
      return { kind: candidate.kind, modelId, evidence: anchored(candidate.evidence) };
    const from = anchored(candidate.from);
    const to = anchored(candidate.to);
    if (candidate.kind === "inferred")
      return { kind: "inferred", modelId, from, to, relation: candidate.relation };
    const reference = linkContext(refs.get(candidate.referenceId));
    if (!reference) throw new Error("Annotation has no resolved reference.");
    return { kind: "explicit", modelId, from, to, reference };
  }

  function rebase(anchor: Anchor): SourceQuote | null {
    const section = sections.get(anchor.sectionId);
    if (!section || section.locator.path !== anchor.path || context(section) !== anchor.context)
      return null;
    // Only an exact relative offset in the same unchanged context can move. No
    // search for a quote, renamed path, alternate anchor, or nearby reference.
    const { path, digest } = section.locator;
    const start = section.locator.start + anchor.offset;
    const end = start + anchor.quote.length;
    return end <= section.locator.end ? { path, digest, start, end, quote: anchor.quote } : null;
  }

  function restore(value: RetainedAnnotation): ModelCandidate | string {
    let proposal: ModelProposal;
    if ("evidence" in value) {
      const evidence = rebase(value.evidence);
      if (!evidence) return "source section or context no longer matches";
      proposal = { kind: value.kind, evidence };
    } else {
      const from = rebase(value.from);
      const to = rebase(value.to);
      if (!from || !to) return "source section or context no longer matches";
      proposal =
        value.kind === "explicit"
          ? { kind: "explicit", from, to }
          : { kind: "inferred", from, to, relation: value.relation };
    }
    const candidate = revalidate(proposal, value.modelId);
    if (typeof candidate === "string")
      return candidate === "not-an-explicit-link"
        ? "authored link no longer resolves to the evidence"
        : "exact quotation no longer passes evidence checks";
    if (
      value.kind === "explicit" &&
      (candidate.kind !== "explicit-confirmation" ||
        linkContext(refs.get(candidate.referenceId)) !== value.reference)
    )
      return "authored link definition or destination changed";
    return candidate;
  }

  const entries = new Map<
    string,
    { candidate: ModelCandidate; annotation: RetainedAnnotation; retained: boolean }
  >();
  const removed: string[] = [];
  for (const value of previous.annotations) {
    const candidate = restore(value);
    if (typeof candidate === "string") {
      removed.push(`${label(value)} — ${candidate}`);
      continue;
    }
    const annotation = preserve(candidate, value.modelId);
    entries.set(annotationKey(annotation), { candidate, annotation, retained: true });
  }
  if (batch) {
    for (const candidate of batch.candidates) {
      const annotation = preserve(candidate, batch.modelId);
      const key = annotationKey(annotation);
      if (!entries.has(key)) entries.set(key, { candidate, annotation, retained: false });
    }
  }
  if (entries.size > MAX_ANNOTATIONS)
    return { kind: "refused", reason: "retained-enrichment-limit" };
  const ordered = [...entries].sort(([a], [b]) => compareText(a, b)).map(([, entry]) => entry);
  const annotations = ordered.map(({ annotation }) => annotation);
  const emptyCheckedBy = annotations.length
    ? undefined
    : (previous.emptyCheckedBy ?? batch?.modelId);
  const name =
    annotations.length || emptyCheckedBy !== undefined
      ? JSON.stringify({ version: 1, annotations, emptyCheckedBy })
      : null;
  if (name !== null && !withinBytes(name, MAX_STATE_BYTES))
    return { kind: "refused", reason: "retained-enrichment-limit" };
  const added: string[] = [];
  const retained: string[] = [];
  for (const entry of ordered) (entry.retained ? retained : added).push(label(entry.annotation));
  const changes = Object.freeze({
    added: Object.freeze(added.sort(compareText)),
    retained: Object.freeze(retained.sort(compareText)),
    removed: Object.freeze(removed.sort(compareText)),
  });
  if (!withinBytes(JSON.stringify(changes), MAX_REVIEW_BYTES))
    return { kind: "refused", reason: "enrichment-review-limit" };
  return {
    kind: "ready",
    name,
    changes,
    models: enrichmentModels({ annotations, emptyCheckedBy }),
    candidates: ordered.map(({ candidate, annotation }) => ({
      candidate,
      modelId: annotation.modelId,
    })),
  };
}
