import { compareText } from "./provenance-source.js";
import type { ProvenanceGraph, SupportedClaim } from "./provenance-types.js";

export interface SearchHit extends SupportedClaim {
  readonly id: string;
  readonly score: number;
  readonly basis: "lexical" | "semantic";
  readonly kind: "section" | "model-span";
}

interface SearchSpan extends SupportedClaim {
  readonly id: string;
  readonly kind: SearchHit["kind"];
}

export interface SemanticSearchOptions {
  /** Resolve and authorize this exact encoder and destination in the host, not from document/model text. */
  readonly encoder?: {
    readonly id: string;
    encode(texts: readonly string[], signal: AbortSignal): Promise<unknown>;
  };
  readonly approvedEncoderIds: readonly string[];
  readonly signal: AbortSignal;
  readonly limit: number;
  readonly maxInputs: number;
  readonly maxInputBytes: number;
  readonly maxDimensions: number;
  /** Optional explicit scope. IDs may name baseline sections or admitted model spans. */
  readonly spanIds?: readonly string[];
}

export type SemanticSearchResult =
  | { readonly status: "unavailable"; readonly reason: "no-encoder" | "encoder-not-approved" }
  | {
      readonly status: "refused";
      readonly reason:
        | "invalid-request"
        | "unknown-span"
        | "input-limit"
        | "aborted"
        | "encoder-failed"
        | "invalid-vectors";
    }
  | { readonly status: "ranked"; readonly encoderId: string; readonly hits: readonly SearchHit[] };

function baselineSpans(graph: ProvenanceGraph): SearchSpan[] {
  const activations = new Map(graph.documents.map((doc) => [doc.id, doc.activation]));
  return graph.sections.flatMap((section): SearchSpan[] => {
    const activation = activations.get(section.documentId);
    return activation && section.locator.start < section.locator.end
      ? [
          {
            id: section.id,
            sectionId: section.id,
            locator: section.locator,
            activation,
            kind: "section",
          },
        ]
      : [];
  });
}

function rank(hits: SearchHit[], limit: number): SearchHit[] {
  return hits.sort((a, b) => b.score - a.score || compareText(a.id, b.id)).slice(0, limit);
}

function tokens(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu));
}

/** Deterministic whole-section token-overlap comparator. Not an applicability classifier. */
export function searchLexical(
  graph: ProvenanceGraph,
  query: string,
  limit: number
): readonly SearchHit[] {
  if (!positiveInteger(limit)) throw new Error("Expected a positive lexical result limit");
  const words = tokens(query);
  if (!words.size) return [];
  const texts = new Map(graph.documents.map((doc) => [doc.path, doc.text]));
  const hits: SearchHit[] = [];
  for (const span of baselineSpans(graph)) {
    const { path, start, end } = span.locator;
    const text = texts.get(path);
    if (text === undefined) continue;
    let score = 0;
    for (const word of tokens(text.slice(start, end))) if (words.has(word)) score++;
    if (score) hits.push({ ...span, score, basis: "lexical" });
  }
  return rank(hits, limit);
}

function positiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

/** Scale before normalizing to avoid overflow/underflow from finite encoder values. */
function normalize(value: unknown, maxDimensions: number): number[] | null {
  if (!isArray(value) || !value.length || value.length > maxDimensions) return null;
  let scale = 0;
  const vector: number[] = [];
  for (const component of value) {
    if (typeof component !== "number" || !Number.isFinite(component)) return null;
    scale = Math.max(scale, Math.abs(component));
    vector.push(component);
  }
  if (!scale) return null;
  const scaled = vector.map((component) => component / scale);
  const norm = Math.sqrt(scaled.reduce((sum, component) => sum + component ** 2, 0));
  return scaled.map((component) => component / norm);
}

function cosine(a: readonly number[], b: readonly number[]): number {
  const sum = a.reduce((total, component, index) => total + component * (b[index] ?? 0), 0);
  return Math.max(-1, Math.min(1, sum));
}

/** Query a caller-approved encoder once for the query and selected exact source slices. No fallback. */
export async function searchSemantic(
  graph: ProvenanceGraph,
  query: string,
  options: SemanticSearchOptions
): Promise<SemanticSearchResult> {
  const {
    encoder,
    approvedEncoderIds,
    signal,
    limit,
    maxInputs,
    maxInputBytes,
    maxDimensions,
    spanIds,
  } = options;
  if (!encoder) return { status: "unavailable", reason: "no-encoder" };
  if (!encoder.id.trim() || !approvedEncoderIds.includes(encoder.id))
    return { status: "unavailable", reason: "encoder-not-approved" };
  if (signal.aborted) return { status: "refused", reason: "aborted" };
  if (![limit, maxInputs, maxInputBytes, maxDimensions].every(positiveInteger))
    return { status: "refused", reason: "invalid-request" };
  if (query.length > maxInputBytes || (spanIds && spanIds.length >= maxInputs))
    return { status: "refused", reason: "input-limit" };
  if (!query.trim() || !query.isWellFormed())
    return { status: "refused", reason: "invalid-request" };
  let spans = baselineSpans(graph);
  if (spanIds) {
    const byId = new Map(spans.map((span) => [span.id, span]));
    if (graph.model.status === "checked") {
      for (const item of graph.model.candidates) {
        if (item.kind === "span")
          byId.set(item.id, { ...item.evidence, kind: "model-span", id: item.id });
      }
    }
    spans = [];
    for (const id of new Set(spanIds)) {
      const span = byId.get(id);
      if (!span) return { status: "refused", reason: "unknown-span" };
      spans.push(span);
    }
  }
  let bytes = Buffer.byteLength(query, "utf8");
  const docs = new Map(graph.documents.map((doc) => [doc.path, doc]));
  const inputs = [query];
  if (bytes > maxInputBytes || spans.length >= maxInputs)
    return { status: "refused", reason: "input-limit" };
  for (const { locator } of spans) {
    const doc = docs.get(locator.path);
    if (!doc || doc.digest !== locator.digest) return { status: "refused", reason: "unknown-span" };
    bytes += locator.byteEnd - locator.byteStart;
    if (bytes > maxInputBytes) return { status: "refused", reason: "input-limit" };
    inputs.push(doc.text.slice(locator.start, locator.end));
  }
  if (!spans.length) return { status: "ranked", encoderId: encoder.id, hits: [] };
  let vectors: unknown;
  try {
    vectors = await encoder.encode(inputs, signal);
  } catch {
    return { status: "refused", reason: signal.aborted ? "aborted" : "encoder-failed" };
  }
  if (signal.aborted) return { status: "refused", reason: "aborted" };
  if (!isArray(vectors) || vectors.length !== inputs.length)
    return { status: "refused", reason: "invalid-vectors" };
  const queryVector = normalize(vectors[0], maxDimensions);
  if (!queryVector) return { status: "refused", reason: "invalid-vectors" };
  const hits: SearchHit[] = [];
  for (const [index, span] of spans.entries()) {
    const vector = normalize(vectors[index + 1], queryVector.length);
    if (!vector || vector.length !== queryVector.length)
      return { status: "refused", reason: "invalid-vectors" };
    hits.push({ ...span, score: cosine(queryVector, vector), basis: "semantic" });
  }
  return { status: "ranked", encoderId: encoder.id, hits: rank(hits, limit) };
}
