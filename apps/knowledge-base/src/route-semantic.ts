import {
  rerankWithModel,
  type ModelAssistGrant,
  type ModelAssistScope,
  type ModelAssistLimits,
  type ModelRerankResult,
  type PiModelRuntime,
} from "./model-assist.js";
import { rerankWithQwen, type LocalQwenGrant } from "./qwen-rerank.js";
import { ROUTE_MAX_CANDIDATES } from "./route-contract.js";
import type { RouteDenseBinding } from "./route-hybrid.js";
import type { RouteEvidence } from "./route-evidence.js";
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

type RouteAuthorize<Grant> = (
  scope: ModelAssistScope,
  disclosure: RouteSemanticDisclosure
) => Grant | undefined | Promise<Grant | undefined>;

interface RouteConsent {
  readonly signal?: AbortSignal;
  /** Verify actual selected bytes + query, consent, expiry and exact recipient for this scope. */
  authorize: RouteAuthorize<ModelAssistGrant>;
}

/** Local-only grants are accepted only by the fixed Qwen adapter, never by SDK chat. */
export type RouteSemanticHost = RouteConsent &
  (
    | {
        readonly kind: "qwen";
        readonly modelAvailable: () => boolean;
        readonly denseSeeds?: RouteDenseBinding;
        /** Verify unattended authority and the pinned local model. Denial does not fall back. */
        readonly authorizeLocal?: RouteAuthorize<LocalQwenGrant>;
      }
    | { readonly kind?: "pi"; readonly runtime: PiModelRuntime; readonly authorizeLocal?: never }
  );

export interface RouteSemanticCandidate {
  section: Section;
  doc: SourceDocument;
}

type RouteRerankResult =
  | (ModelRerankResult & { scoredExcerptLocators?: ReadonlyMap<string, SourceLocator> })
  | { status: "unavailable"; reason: "no-eligible-excerpts" };

function fitsExcerpt(text: string): boolean {
  return (
    text.length <= MAX_EXCERPT_JSON_BYTES &&
    Buffer.byteLength(JSON.stringify(text)) <= MAX_EXCERPT_JSON_BYTES
  );
}

export async function rerankRouteCandidates(
  host: RouteSemanticHost,
  query: string,
  corpus: CorpusIdentity,
  selection: RouteSelection,
  candidates: readonly RouteSemanticCandidate[],
  verify: () => Promise<void>,
  signal: AbortSignal,
  modelExcerpt?: RouteEvidence["modelExcerpt"]
): Promise<RouteRerankResult> {
  const excerpts = [];
  const sections = [];
  const documents = new Map<string, SourceDocument>();
  const scoredExcerptLocators = new Map<string, SourceLocator>();
  for (const { section, doc } of candidates) {
    if (doc.activation !== "discovery-only") continue;
    let locator = section.locator;
    let text =
      locator.end - locator.start <= MAX_EXCERPT_JSON_BYTES
        ? doc.text.slice(locator.start, locator.end)
        : undefined;
    if (text === undefined || !fitsExcerpt(text)) {
      if (host.kind !== "qwen" || !modelExcerpt) continue;
      const excerpt = await modelExcerpt(section.id, (text) => fitsExcerpt(text) && !!text.trim());
      if (!excerpt) continue;
      ({ locator, text } = excerpt);
      scoredExcerptLocators.set(section.id, locator);
    }
    if (!text.trim()) continue;
    excerpts.push(Object.freeze({ id: section.id, locator: Object.freeze({ ...locator }), text }));
    sections.push(section);
    documents.set(doc.path, doc);
  }
  if (!excerpts.length) return { status: "unavailable", reason: "no-eligible-excerpts" };
  const disclosure = Object.freeze({
    query,
    corpus: Object.freeze({ ...corpus }),
    generationId: selection.headId,
    excerpts: Object.freeze(excerpts),
  });
  await verify();
  const consent = {
    signal: host.signal ? AbortSignal.any([signal, host.signal]) : signal,
    authorize: (scope: ModelAssistScope) => host.authorize(scope, disclosure),
    verifyBeforeDispatch: verify,
  };
  if (host.kind === "qwen") {
    const ranked = await rerankWithQwen({
      ...consent,
      authorize: host.authorizeLocal
        ? async (scope) => {
            const grant = await host.authorizeLocal?.(scope, disclosure);
            return grant?.dataClass === "local-only" ? grant : undefined;
          }
        : consent.authorize,
      query,
      snapshotDigest: selection.expectedIndexIdentity,
      excerpts: disclosure.excerpts,
      modelAvailable: host.modelAvailable,
    });
    if (ranked.status === "ranked" && ranked.basis === "qwen-pair-rerank")
      return { ...ranked, scoredExcerptLocators };
    return ranked;
  }
  // The SDK path only serializes selected whole sections, under request-local aliases.
  const graph: ProvenanceGraph = {
    schemaVersion: 1,
    snapshotDigest: selection.expectedIndexIdentity,
    documents: [...documents.values()],
    sections,
    references: [],
    model: { status: "unavailable", reason: "no-model-batch" },
  };
  return rerankWithModel(
    graph,
    query,
    sections.map(({ id }) => id),
    {
      runtime: host.runtime,
      limits: LIMITS,
      ...consent,
    }
  );
}
