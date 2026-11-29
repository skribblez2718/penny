import { atOffset, contains, identity } from "./provenance-source.js";
import type {
  MarkdownReference,
  ModelAdmission,
  ModelCandidate,
  Section,
  SourceDocument,
  SourceLocator,
  SupportedClaim,
} from "./provenance-types.js";

export interface SourceQuote {
  readonly path: string;
  readonly digest: string;
  readonly start: number;
  readonly end: number;
  readonly quote: string;
}

export type ModelProposal =
  | { readonly kind: "span" | "entity"; readonly evidence: SourceQuote }
  | {
      readonly kind: "inferred";
      readonly from: SourceQuote;
      readonly to: SourceQuote;
      readonly relation: string;
    }
  | { readonly kind: "explicit"; readonly from: SourceQuote; readonly to: SourceQuote };

/** All fields except proposalsJson are supplied by the authorized host, never by model output. */
export interface ModelProposalBatch {
  readonly snapshotDigest: string;
  readonly modelId: string;
  readonly approvedModelIds: readonly string[];
  readonly maxBytes: number;
  readonly maxItems: number;
  /** JSON array of ModelProposal. No instructions, config or action fields are consumed. */
  readonly proposalsJson: string;
}

interface EvidenceSource {
  readonly document: SourceDocument;
  readonly fences: readonly { readonly start: number; readonly end: number }[];
  findSection(offset: number): Section | undefined;
  locate(start: number, end: number): SourceLocator;
}

type Rejection = Extract<ModelAdmission, { status: "checked" }>["rejected"][number]["reason"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isQuote(value: unknown): value is SourceQuote {
  return (
    isRecord(value) &&
    Object.keys(value).length === 5 &&
    typeof value.path === "string" &&
    typeof value.digest === "string" &&
    typeof value.start === "number" &&
    typeof value.end === "number" &&
    Number.isSafeInteger(value.start) &&
    Number.isSafeInteger(value.end) &&
    typeof value.quote === "string"
  );
}

function selectQuote(
  documents: ReadonlyMap<string, EvidenceSource>,
  input: SourceQuote,
  forSpan = false
): SupportedClaim | null {
  const source = documents.get(input.path);
  if (!source || input.digest !== source.document.digest) return null;
  const { start, end, quote } = input;
  const { text, activation } = source.document;
  if (
    start < 0 ||
    end <= start ||
    end > text.length ||
    end - start !== quote.length ||
    !quote.trim() ||
    !quote.isWellFormed() ||
    text.slice(start, end) !== quote
  )
    return null;
  const section = source.findSection(start);
  if (!section || end > section.locator.end) return null;
  if (forSpan) {
    // A model may subdivide a long section, not cut an example or a routing entry in half.
    for (const offset of [start, end]) {
      const fence = atOffset(source.fences, offset, (item) => item.start);
      if (fence && fence.start < offset && offset < fence.end) return null;
      if (
        section.headingLocator &&
        section.headingLocator.start < offset &&
        offset < section.headingLocator.end
      )
        return null;
      if (offset < text.length && text[offset - 1] === "\r" && text[offset] === "\n") return null;
      if (
        input.path.endsWith("/AGENTS.md") &&
        offset > 0 &&
        offset < text.length &&
        !/[\r\n]/u.test(text.charAt(offset - 1))
      )
        return null;
    }
  }
  return { sectionId: section.id, locator: source.locate(start, end), activation };
}

function quoteKey({ path, digest, start, end }: SourceLocator): string {
  return JSON.stringify([path, digest, start, end]);
}

export function admitProposal(
  value: unknown,
  docs: ReadonlyMap<string, EvidenceSource>,
  refs: ReadonlyMap<string, MarkdownReference>,
  modelId: string
): ModelCandidate | Rejection {
  if (!isRecord(value)) return "invalid-proposal";
  if (value.kind === "span" || value.kind === "entity") {
    if (Object.keys(value).length !== 2 || !isQuote(value.evidence)) return "invalid-proposal";
    const evidence = selectQuote(docs, value.evidence, value.kind === "span");
    return evidence
      ? {
          id: identity("candidate", modelId, value.kind, quoteKey(evidence.locator)),
          kind: value.kind,
          evidence,
        }
      : "unsupported-evidence";
  }
  if (!isQuote(value.from) || !isQuote(value.to)) return "invalid-proposal";
  if (
    value.kind === "inferred" &&
    (Object.keys(value).length !== 4 ||
      typeof value.relation !== "string" ||
      !value.relation.isWellFormed() ||
      !value.relation.trim())
  )
    return "invalid-proposal";
  if (value.kind === "explicit" && Object.keys(value).length !== 3) return "invalid-proposal";
  if (value.kind !== "explicit" && value.kind !== "inferred") return "invalid-proposal";
  const from = selectQuote(docs, value.from);
  const to = selectQuote(docs, value.to);
  if (!from || !to) return "unsupported-evidence";
  const sourceKey = quoteKey(from.locator);
  const targetKey = quoteKey(to.locator);
  if (value.kind === "inferred" && typeof value.relation === "string") {
    if (sourceKey === targetKey) return "unsupported-evidence";
    return {
      id: identity("candidate", modelId, value.kind, sourceKey, targetKey, value.relation),
      kind: "inferred",
      from,
      to,
      relation: value.relation,
    };
  }
  const ref = refs.get(sourceKey);
  if (ref?.target.status !== "resolved" || !contains(ref.target.locator, to.locator))
    return "not-an-explicit-link";
  return {
    id: identity("candidate", modelId, "explicit-confirmation", sourceKey, targetKey),
    kind: "explicit-confirmation",
    referenceId: ref.id,
    from,
    to,
  };
}

export function proposalReferences(references: readonly MarkdownReference[]) {
  return new Map(references.map((reference) => [quoteKey(reference.from.locator), reference]));
}

export function admitProposals(
  batch: ModelProposalBatch | undefined,
  snapshotDigest: string,
  docs: ReadonlyMap<string, EvidenceSource>,
  refs: ReadonlyMap<string, MarkdownReference>
): ModelAdmission {
  if (!batch) return { status: "unavailable", reason: "no-model-batch" };
  if (
    !batch.modelId.isWellFormed() ||
    !batch.modelId.trim() ||
    !batch.approvedModelIds.includes(batch.modelId)
  )
    return { status: "unavailable", reason: "model-not-approved" };
  if (batch.snapshotDigest !== snapshotDigest)
    return { status: "refused", reason: "snapshot-mismatch" };
  const { proposalsJson, maxBytes, maxItems } = batch;
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes <= 0 ||
    !Number.isSafeInteger(maxItems) ||
    maxItems <= 0
  )
    return { status: "refused", reason: "invalid-limits" };
  if (proposalsJson.length > maxBytes || Buffer.byteLength(proposalsJson, "utf8") > maxBytes)
    return { status: "refused", reason: "batch-limit" };
  let decoded: unknown;
  try {
    decoded = JSON.parse(proposalsJson);
  } catch {
    return { status: "refused", reason: "invalid-json" };
  }
  if (!Array.isArray(decoded)) return { status: "refused", reason: "invalid-envelope" };
  if (decoded.length > maxItems) return { status: "refused", reason: "batch-limit" };
  const candidates = new Map<string, ModelCandidate>();
  const rejected: { index: number; reason: Rejection }[] = [];
  for (const [index, value] of decoded.entries()) {
    const result = admitProposal(value, docs, refs, batch.modelId);
    if (typeof result === "string") rejected.push({ index, reason: result });
    else candidates.set(result.id, result);
  }
  return {
    status: "checked",
    modelId: batch.modelId,
    candidates: [...candidates.values()],
    rejected,
  };
}
