import {
  rerankWithModel,
  type ModelAssistGrant,
  type ModelAssistScope,
  type ModelAssistLimits,
  type ModelRerankResult,
  type PiModelRuntime,
} from "./model-assist.js";
import { ROUTE_MAX_CANDIDATES } from "./route-contract.js";
import type { RouteSelection } from "./route-neo4j.js";
import type {
  ProvenanceGraph,
  Section,
  SourceDocument,
  SourceLocator,
} from "./provenance-types.js";
import type { CorpusIdentity } from "./corpus.js";

// Finite disclosure and output ceilings, independently of the caller's result limit.
const LIMITS: ModelAssistLimits = {
  maxSections: ROUTE_MAX_CANDIDATES,
  maxProposals: ROUTE_MAX_CANDIDATES,
  maxInputBytes: 16 * 1024,
  maxOutputBytes: 8 * 1024,
  maxWireBytes: 128 * 1024,
  timeoutMs: 25_000,
};
const MAX_EXCERPT_JSON_BYTES = 1400;

export interface RouteSemanticDisclosure {
  readonly query: string;
  readonly corpus: Readonly<CorpusIdentity>;
  readonly generationId: string;
  readonly excerpts: readonly {
    readonly id: string;
    readonly locator: Readonly<SourceLocator>;
    readonly text: string;
  }[];
}

export interface RouteSemanticHost {
  readonly runtime: PiModelRuntime;
  readonly signal?: AbortSignal;
  /** Verify actual selected bytes + query, consent, expiry and exact recipient for this scope. */
  authorize(
    scope: ModelAssistScope,
    disclosure: RouteSemanticDisclosure
  ): ModelAssistGrant | undefined | Promise<ModelAssistGrant | undefined>;
}

export interface RouteSemanticCandidate {
  section: Section;
  doc: SourceDocument;
}

export async function rerankRouteCandidates(
  host: RouteSemanticHost,
  query: string,
  corpus: CorpusIdentity,
  selection: RouteSelection,
  candidates: readonly RouteSemanticCandidate[],
  verify: () => Promise<void>,
  signal: AbortSignal
): Promise<ModelRerankResult | { status: "unavailable"; reason: "no-eligible-excerpts" }> {
  const excerpts = [];
  const sections = [];
  const documents = new Map<string, SourceDocument>();
  for (const { section, doc } of candidates) {
    if (
      doc.activation !== "discovery-only" ||
      section.locator.end - section.locator.start > MAX_EXCERPT_JSON_BYTES
    )
      continue;
    const text = doc.text.slice(section.locator.start, section.locator.end);
    if (!text.trim() || Buffer.byteLength(JSON.stringify(text)) > MAX_EXCERPT_JSON_BYTES) continue;
    excerpts.push(
      Object.freeze({ id: section.id, locator: Object.freeze({ ...section.locator }), text })
    );
    sections.push(section);
    documents.set(doc.path, doc);
  }
  if (!excerpts.length) return { status: "unavailable", reason: "no-eligible-excerpts" };
  // The subset view is pinned to the observed projection; only selected section
  // text is serialized by model-assist (using its request-local aliases).
  const graph: ProvenanceGraph = {
    schemaVersion: 1,
    snapshotDigest: selection.expectedIndexIdentity,
    documents: [...documents.values()],
    sections,
    references: [],
    model: { status: "unavailable", reason: "no-model-batch" },
  };
  const disclosure = Object.freeze({
    query,
    corpus: Object.freeze({ ...corpus }),
    generationId: selection.headId,
    excerpts: Object.freeze(excerpts),
  });
  await verify();
  return rerankWithModel(
    graph,
    query,
    sections.map(({ id }) => id),
    {
      runtime: host.runtime,
      limits: LIMITS,
      signal: host.signal ? AbortSignal.any([signal, host.signal]) : signal,
      authorize: (scope) => host.authorize(scope, disclosure),
      verifyBeforeDispatch: verify,
    }
  );
}
