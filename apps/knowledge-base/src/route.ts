import { createRouteCursors, sourcePage } from "./route-paging.js";
import { searchWorkingCopy, queryTerms } from "./working-search.js";
import { Value } from "typebox/value";
import { captureCorpus, CorpusCaptureError, type CorpusIdentity } from "./corpus.js";
import { readRouteImpact, type RouteImpact } from "./route-impact.js";
import type { ImpactReadPorts } from "./impact.js";
import { Neo4jError, type Neo4jEdge, type Neo4jPage } from "./neo4j.js";
import { generationId, itemId } from "./neo4j-model.js";
import type { ProjectionManifest } from "./projection-metadata.js";
import { readProjectionManifest } from "./refresh.js";
import { discoverySectionIds } from "./provenance.js";
import { identity } from "./provenance-source.js";
import { isEligibleMarkdownPath } from "./corpus-path.js";
import type { SourceLocator } from "./provenance-types.js";
import { ROUTE_DISCOVERY_BYTES, RouteRequestSchema, type RouteRequest } from "./route-contract.js";
import {
  createRouteEvidence,
  invalidEvidence,
  sectionLead,
  sourceActivation,
  triggerStatus,
  type RouteRelationship,
  type RouteSource,
} from "./route-evidence.js";
import {
  prepareSemanticSeeds,
  readDenseSeeds,
  readLexicalSeeds,
  type RouteCandidateProvenance,
  type RouteDenseSeedPort,
} from "./route-hybrid.js";
import { verifyRouteHead, type RouteReader, type RouteSelection } from "./route-neo4j.js";
import {
  rerankRouteCandidates,
  type RouteSemanticCandidate,
  type RouteSemanticHost,
} from "./route-semantic.js";

export { RouteRequestSchema, type RouteRequest } from "./route-contract.js";
export type {
  RouteCandidateProvenance,
  RouteDenseSeedPort,
  RouteDenseSeedRequest,
  RouteDenseSeedResult,
} from "./route-hybrid.js";
export { createNeo4jRouteReader, type RouteReader } from "./route-neo4j.js";
export type { RouteSemanticHost, RouteSemanticDisclosure } from "./route-semantic.js";

export interface RoutePorts {
  reader(worktreeId: string): RouteReader;
  impactReader?: ImpactReadPorts["reader"];
  readonly denseSeeds?: RouteDenseSeedPort;
}
export interface RouteReadOptions {
  readonly signal?: AbortSignal;
  readonly semantic?: RouteSemanticHost;
  /** Host verifies an actual trigger for this exact path and generation. Never an argument grant. */
  readonly allowProtocolSource?: (binding: RouteSource & RouteIdentity) => boolean;
}
export interface RouteIdentity {
  readonly corpus: CorpusIdentity;
  readonly generationId: string;
  readonly indexIdentity: string;
}
export interface RouteFailure {
  status: "missing" | "stale" | "incomplete" | "unavailable" | "refused" | "interrupted" | "failed";
  stage: "input" | "capture" | "graph" | "source" | "semantic" | "impact" | "recheck";
  reason: string;
  instruction: string;
}
export interface RouteSearchHit extends ReturnType<typeof sectionLead> {
  reason: "lexical match" | "model-ranked candidate" | "unscored candidate";
  /** Exact published excerpt scored instead of the hit's whole section. */
  scoredExcerptLocator?: SourceLocator;
  score?: number;
  relationships: RouteRelationship[];
  relatedPageIncomplete: boolean;
}
interface RouteObserved {
  freshness: "verified-current";
  identity: RouteIdentity;
}
export interface RouteDiscovery extends RouteObserved {
  status: "ok" | "partial" | "no-match";
  mode: "direct" | "lexical" | "semantic";
  /** Published enrichment identity, not the query encoder or reranker. */
  indexEnrichment: ProjectionManifest["semantic"];
  subject?: {
    id: string;
    path?: string;
    locator?: SourceLocator;
    section?: ReturnType<typeof sectionLead>;
    entity?: string;
    trigger?: ReturnType<typeof triggerStatus>;
  };
  hits?: RouteSearchHit[];
  model?: string;
  candidateLimitReached?: boolean;
  candidateProvenance?: RouteCandidateProvenance;
  semanticCoverage?: {
    retrieved: number;
    evaluated: number;
    positivePairs?: number;
    excerptPairs?: number;
  };
  relationships?: RouteRelationship[];
  next?: RouteRequest;
  closure: "not-evaluated";
  instruction: string;
}
export interface RouteSourcePage extends RouteObserved {
  status: "source";
  path: string;
  locator: SourceLocator;
  byteStart: number;
  byteEnd: number;
  text: string;
  complete: boolean;
  next?: RouteRequest;
  instruction: string;
}
interface WorkingCopyReceipt {
  freshness: "working-copy";
  worktreeId: string;
  instruction: string;
}
export type WorkingCopyResult = WorkingCopyReceipt &
  (
    | ({ status: "working-source"; path: string; digest: string; next?: RouteRequest } & ReturnType<
        typeof sourcePage
      >)
    | {
        status: "working-path";
        path: string;
        digest: string;
        trigger: ReturnType<typeof triggerStatus>;
      }
    | ({ status: "working-search"; mode: "lexical" } & ReturnType<typeof searchWorkingCopy>)
  );
export type RouteResult =
  | RouteFailure
  | RouteDiscovery
  | RouteSourcePage
  | RouteImpact
  | WorkingCopyResult;

function failure(
  status: RouteFailure["status"],
  stage: RouteFailure["stage"],
  reason: string,
  instruction = "Do not rely on this graph result. Use independently authorized current-source routing or stop if required guidance cannot be verified."
): RouteFailure {
  return { status, stage, reason, instruction };
}

function noSemanticResult(status: RouteFailure["status"], reason: string): RouteFailure {
  return failure(
    status,
    "semantic",
    reason,
    "No semantic result. Make a separate lexical or exact lookup if authorized; no fallback was run."
  );
}

function exception(
  stage: RouteFailure["stage"],
  error: unknown,
  signal?: AbortSignal
): RouteFailure {
  if (signal?.aborted) return failure("interrupted", stage, "cancelled");
  if (error instanceof CorpusCaptureError)
    return failure(error.code, stage, error.code === "stale" ? "corpus-changed" : "capture-failed");
  if (!(error instanceof Neo4jError)) return failure("failed", stage, "unexpected");
  switch (error.code) {
    case "stale":
      return failure(
        "stale",
        stage,
        stage === "recheck" ? "corpus-or-graph-changed" : "generation-changed"
      );
    case "refused":
      return failure("refused", stage, "graph-access-denied");
    case "invalid-input":
      return failure(
        stage === "input" ? "refused" : "failed",
        stage,
        "invalid-selector-or-binding"
      );
    case "limit":
    case "invalid-response":
      return failure(
        "incomplete",
        stage,
        error.code === "limit" ? "bound-exceeded" : "unverified-graph-evidence"
      );
    case "cancelled":
      return failure("interrupted", stage, error.code);
    case "busy":
    case "timeout":
    case "unavailable":
      return failure("unavailable", stage, error.code);
    default:
      return failure("failed", stage, error.code);
  }
}

function validRequest(input: unknown): input is RouteRequest {
  if (!Value.Check(RouteRequestSchema, input)) return false;
  if (input.action === "impact")
    return (
      input.paths.every(isEligibleMarkdownPath) &&
      (input.renames === undefined ||
        input.renames.every(
          ({ from, to }) => isEligibleMarkdownPath(from) && isEligibleMarkdownPath(to)
        ))
    );
  const text =
    input.action === "source" ? input.path : input.action === "search" ? input.query : input.value;
  if (!text.trim() || !text.isWellFormed() || /\p{Cc}/u.test(text)) return false;
  if (input.action === "source") return isEligibleMarkdownPath(input.path);
  if (input.action !== "lookup") return true;
  switch (input.by) {
    case "path":
    case "backlinks":
      return isEligibleMarkdownPath(input.value);
    case "section":
      return /^section:[a-f0-9]{64}$/u.test(input.value);
    case "reference":
      return (
        input.continuation === undefined &&
        /^(reference|kb-unresolved):[a-f0-9]{64}$/u.test(input.value)
      );
    case "entity":
      return input.value.trim() === input.value;
  }
}

const discoveryInstruction =
  "Discovery only: for a document use backlinks to see incoming reading rules and path lookup to follow its outgoing dependencies. Read every applicable current original with action=source, including its qualifications and dependencies. This result does not establish closure or activate a protocol.";
const DEFAULT_LIMIT = 4;
const SEARCH_EDGE_LIMIT = 2;
// Share a not-yet-started observation, never a completed result or a scan already
// in progress. A recheck requested after graph I/O therefore gets a new scan.
// Captures stay process-local; authority, selection and cursor keys stay per call/session.
const pending = new Map<string, ReturnType<typeof captureCorpus>>();
const running = new Map<string, Promise<void>>();
function freshCapture(root: string) {
  const scheduled = pending.get(root);
  if (scheduled) return scheduled;
  const capture = (running.get(root) ?? Promise.resolve()).then(() => {
    pending.delete(root);
    return captureCorpus(root);
  });
  const settled = capture.then(
    () => {},
    () => {}
  );
  pending.set(root, capture);
  running.set(root, settled);
  void settled.then(() => {
    if (running.get(root) === settled) running.delete(root);
  });
  return capture;
}
const MAX_SESSION_READS = 16;

/** Host-bound engine. Independent, bounded reads; session-local cursors grant no authority. */
export function createKnowledgeBaseRoute(root: string, ports: RoutePorts) {
  const { mint, position } = createRouteCursors();
  let active = 0;
  let semanticReadInProgress = false;

  async function read(request: unknown, options: RouteReadOptions = {}): Promise<RouteResult> {
    if (!validRequest(request)) return failure("refused", "input", "invalid-read-request");
    // Use the same admitted query and mode across asynchronous retrieval and disclosure.
    const input = { ...request };
    if (options.signal?.aborted) return failure("interrupted", "input", "cancelled");
    if (active >= MAX_SESSION_READS) return failure("unavailable", "input", "busy");
    if (input.action === "search" && input.mode === "semantic" && !options.semantic)
      return failure(
        "unavailable",
        "semantic",
        "semantic-disabled",
        "No semantic result. If useful, make a separate lexical or exact lookup; lexical is not semantic."
      );
    // Admit only one semantic search per session, including its model work.
    const semanticRead = input.action === "search" && input.mode === "semantic";
    if (semanticRead && semanticReadInProgress) return failure("unavailable", "semantic", "busy");
    if (semanticRead) semanticReadInProgress = true;
    active++;
    const signal = options.signal ?? new AbortController().signal;
    let stage: RouteFailure["stage"] = "capture";
    function checkCancel() {
      if (signal.aborted) throw new Neo4jError("cancelled");
    }
    try {
      if (input.action === "impact") {
        stage = "impact";
        return ports.impactReader
          ? await readRouteImpact(root, { reader: ports.impactReader }, input, signal)
          : failure("unavailable", stage, "impact-reader-unbound");
      }
      const captured = await freshCapture(root);
      const corpus = { worktreeId: captured.worktreeId, revision: captured.revision };
      checkCancel();
      stage = "graph";
      const reader = ports.reader(corpus.worktreeId);
      const observed = await reader.status(undefined, signal);
      if (observed.health === "unavailable") throw new Neo4jError(observed.reason);
      if (!observed.current) return failure("missing", stage, "no-current-generation");
      const { generationId: headId, indexIdentity } = observed.current;
      generationId(headId);
      const selection: RouteSelection = {
        mode: "current",
        headId,
        expectedIndexIdentity: indexIdentity,
      };
      const manifest = await readProjectionManifest(
        reader,
        selection,
        observed.current,
        corpus.worktreeId,
        signal
      );
      if (!manifest) return failure("incomplete", stage, "manifest-unverified");
      const verify = async () => {
        stage = "recheck";
        checkCancel();
        const verified = await freshCapture(root);
        if (verified.worktreeId !== corpus.worktreeId || verified.revision !== corpus.revision)
          throw new Neo4jError("stale");
        await verifyRouteHead(reader, selection, signal);
        checkCancel();
      };
      if (manifest.corpusRevision !== corpus.revision) {
        const note =
          "Working copy only: the graph lags behind the files. No graph relationships or read closure verified.";
        const receipt = {
          freshness: "working-copy",
          worktreeId: corpus.worktreeId,
          instruction: note,
        } as const;
        let result: WorkingCopyResult | RouteFailure;
        if (input.action === "search") {
          if (input.mode === "semantic") return noSemanticResult("stale", "indexed-corpus-changed");
          result = {
            ...receipt,
            status: "working-search",
            mode: "lexical",
            ...searchWorkingCopy(captured, input.query, input.limit ?? DEFAULT_LIMIT),
          };
        } else if (input.action === "source" || (input.by === "path" && !input.continuation)) {
          const path = input.action === "source" ? input.path : input.value;
          const doc = captured.documents.find((d) => d.path === path);
          if (!doc) result = failure("missing", "source", "source-not-admitted");
          else if (input.action !== "source") {
            result = {
              ...receipt,
              status: "working-path",
              path,
              digest: doc.digest,
              trigger: triggerStatus(sourceActivation(path)),
            };
          } else if (sourceActivation(path) === "trusted-trigger-required") {
            return failure("refused", "source", "protocol-requires-current-graph");
          } else {
            const binding = { worktreeId: corpus.worktreeId, digest: doc.digest };
            stage = "input";
            const page = sourcePage(doc.text, position(input, binding));
            result = {
              ...receipt,
              ...page,
              status: "working-source",
              path,
              digest: doc.digest,
              instruction: `${note} ${page.instruction}`,
              ...(!page.complete
                ? {
                    next: {
                      action: "source",
                      path,
                      continuation: mint(input, binding, String(page.byteEnd)),
                    },
                  }
                : {}),
            };
          }
        } else return failure("stale", "graph", "indexed-corpus-changed");
        if (
          result.status === "working-search" &&
          Buffer.byteLength(JSON.stringify(result)) > ROUTE_DISCOVERY_BYTES
        )
          return failure("incomplete", "source", "result-byte-bound");
        await verify();
        return result;
      }
      const identityView = { corpus, generationId: headId, indexIdentity };
      const current: RouteObserved = { freshness: "verified-current", identity: identityView };
      stage = "input";
      const cursor = position(input, identityView);
      stage = "graph";
      const evidence = createRouteEvidence(captured, reader, selection, signal);
      const relationships = async (edges: readonly Neo4jEdge[]) => {
        const result: RouteRelationship[] = [];
        for (const edge of edges) result.push(await evidence.relationship(edge));
        return result;
      };
      const result = await (async (): Promise<RouteResult> => {
        if (input.action === "source") {
          stage = "source";
          const doc = await evidence.document(input.path);
          if (!doc) {
            await verify();
            return failure("missing", "source", "source-not-admitted");
          }
          const page = sourcePage(doc.text, cursor);
          await verify();
          if (doc.activation === "trusted-trigger-required") {
            stage = "source";
            if (
              options.allowProtocolSource?.({
                ...identityView,
                path: doc.path,
                digest: doc.digest,
              }) !== true
            )
              return failure(
                "refused",
                "source",
                "trusted-trigger-not-verified",
                "A graph hit or tool argument cannot activate this protocol. Do not read or rely on it without its trusted trigger."
              );
          }
          checkCancel();
          return {
            ...current,
            status: "source",
            path: doc.path,
            locator: doc.locator,
            ...page,
            ...(!page.complete
              ? {
                  next: {
                    action: "source",
                    path: doc.path,
                    continuation: mint(input, identityView, String(page.byteEnd)),
                  },
                }
              : {}),
          };
        }
        const base: Omit<RouteDiscovery, "mode" | "status"> = {
          ...current,
          indexEnrichment: manifest.semantic,
          closure: "not-evaluated",
          instruction: discoveryInstruction,
        };
        const limit = input.limit ?? DEFAULT_LIMIT;
        if (input.action === "search") {
          const mode = input.mode ?? "lexical";
          const host = mode === "semantic" ? options.semantic : undefined;
          let dense = host?.kind === "qwen" ? ports.denseSeeds : undefined;
          const denseSignal = host?.signal ? AbortSignal.any([signal, host.signal]) : signal;
          if (host?.kind === "qwen" && host.denseSeeds) {
            stage = "semantic";
            const binding = await host.denseSeeds({
              ...identityView,
              signal: denseSignal,
              eligibleSectionIds: () => discoverySectionIds(captured.documents),
              verifyBeforeDispatch: verify,
            });
            if (denseSignal.aborted) return noSemanticResult("interrupted", "cancelled");
            if (binding.status === "ready") dense = binding.port;
            else if (binding.status === "missing") dense = undefined;
            else return noSemanticResult(binding.status, binding.reason);
            stage = "graph";
          }
          // Only legacy semantic seeding includes zero-score rows. In hybrid the
          // second branch, not arbitrary zero-score rows, supplies semantic recall.
          const includeZero = host !== undefined && dense === undefined;
          const terms = queryTerms(input.query);
          const candidates = await reader.candidates(selection, terms, includeZero, signal);
          let byId = new Map<string, RouteSemanticCandidate>();
          let ids: string[];
          let model: string | undefined;
          let candidateProvenance: RouteDiscovery["candidateProvenance"];
          let candidateLimitReached: boolean;
          let semanticCoverage: RouteDiscovery["semanticCoverage"];
          let scoredExcerptLocators: ReadonlyMap<string, SourceLocator> | undefined;
          const unscored = new Set<string>();
          if (host) {
            const lexical = readLexicalSeeds(candidates, terms.length, includeZero);
            let densePage;
            if (host.kind === "qwen" && dense !== undefined) {
              try {
                if (host.modelAvailable() !== true)
                  return noSemanticResult("unavailable", "exact-model-unavailable");
              } catch {
                return noSemanticResult("unavailable", "exact-model-unavailable");
              }
              await verify();
              stage = "semantic";
              const batch = await readDenseSeeds(dense, {
                ...identityView,
                query: input.query,
                signal: denseSignal,
              });
              if (batch.status === "interrupted")
                return noSemanticResult(batch.status, batch.reason);
              await verify();
              stage = "semantic";
              if (denseSignal.aborted) return noSemanticResult("interrupted", "cancelled");
              if (batch.status !== "ok") return noSemanticResult(batch.status, batch.reason);
              densePage = batch.page;
            }
            const seeds = await prepareSemanticSeeds(
              lexical,
              densePage,
              evidence,
              host.kind === "qwen"
            );
            byId = seeds.byId;
            candidateProvenance = seeds.provenance;
            candidateLimitReached = seeds.candidateLimitReached;
            stage = "semantic";
            const ranked = await rerankRouteCandidates(
              host,
              input.query,
              corpus,
              selection,
              [...byId.values()],
              verify,
              signal,
              manifest.semantic ? evidence.modelExcerpt : undefined
            );
            if (ranked.status === "unavailable" || ranked.status === "refused") {
              const status =
                ranked.reason === "aborted"
                  ? "interrupted"
                  : ranked.reason === "provider-failed" || ranked.reason === "deadline"
                    ? "unavailable"
                    : ranked.reason === "output-limit" || ranked.reason === "invalid-response"
                      ? "incomplete"
                      : ranked.status;
              return noSemanticResult(status, ranked.reason);
            }
            ids = [...ranked.rankedCandidateIds];
            model = ranked.modelId;
            semanticCoverage = {
              retrieved: seeds.retrieved,
              evaluated: ids.length + ranked.unrankedCandidateIds.length,
              ...(ranked.basis === "qwen-pair-rerank"
                ? {
                    positivePairs: ranked.positivePairs,
                    excerptPairs: ranked.scoredExcerptLocators?.size ?? 0,
                  }
                : {}),
            };
            if (ranked.basis === "qwen-pair-rerank") {
              scoredExcerptLocators = ranked.scoredExcerptLocators;
              const scored = new Set(ids);
              for (const id of byId.keys()) {
                if (!scored.has(id)) {
                  unscored.add(id);
                  ids.push(id);
                }
              }
            }
            stage = "graph";
          } else {
            // Lexical ordering is final in the store; hydrate only visible candidates.
            candidateLimitReached = candidates.nextAfter !== null;
            for (const { id } of candidates.items.slice(0, limit))
              byId.set(id, await evidence.section(id, true));
            ids = [...byId.keys()];
          }
          const scores =
            mode === "lexical"
              ? new Map(candidates.items.map(({ id, score }) => [id, score]))
              : undefined;
          const hits: RouteSearchHit[] = [];
          for (const id of ids.slice(0, limit)) {
            const found = byId.get(id);
            if (!found) return invalidEvidence();
            const page = await reader.neighbors(
              selection,
              id,
              { limit: SEARCH_EDGE_LIMIT },
              signal
            );
            const scoredExcerptLocator = scoredExcerptLocators?.get(id);
            hits.push({
              ...sectionLead(found.section, found.doc.activation),
              reason:
                mode === "lexical"
                  ? "lexical match"
                  : unscored.has(id)
                    ? "unscored candidate"
                    : "model-ranked candidate",
              ...(scoredExcerptLocator ? { scoredExcerptLocator } : {}),
              ...(scores ? { score: scores.get(id) } : {}),
              relationships: await relationships(page.items),
              relatedPageIncomplete: page.nextAfter !== null,
            });
          }
          const truncated =
            candidateLimitReached ||
            (mode === "lexical" ? candidates.items.length : ids.length) > limit ||
            hits.some((hit) => hit.relatedPageIncomplete);
          return {
            ...base,
            mode,
            hits,
            ...(model === undefined ? {} : { model, semanticCoverage, candidateProvenance }),
            candidateLimitReached,
            status: truncated ? "partial" : hits.length ? "ok" : "no-match",
            instruction: `${mode === "semantic" ? "Ordering covers eligible bounded candidates only; a ranked passage need not answer the query. " : "Lexical term matching only. "}${truncated ? "Bounds reached; use exact section/path lookup for more evidence. " : ""}${base.instruction}`,
          };
        }
        let page: Neo4jPage<Neo4jEdge>;
        let subject: RouteDiscovery["subject"];
        const pageRequest = { limit, ...(cursor === undefined ? {} : { after: itemId(cursor) }) };
        switch (input.by) {
          case "path":
          case "backlinks": {
            const doc = await evidence.document(input.value);
            if (!doc) return { ...base, mode: "direct", status: "no-match" };
            subject = {
              id: doc.id,
              path: doc.path,
              locator: doc.locator,
              trigger: triggerStatus(doc.activation),
            };
            page = await reader.documentEdges(
              selection,
              doc.id,
              input.by === "backlinks",
              limit,
              cursor,
              signal
            );
            break;
          }
          case "section": {
            const found = await evidence.section(input.value);
            if (!found) return { ...base, mode: "direct", status: "no-match" };
            subject = {
              id: input.value,
              path: found.doc.path,
              section: sectionLead(found.section, found.doc.activation),
            };
            page = await reader.neighbors(selection, input.value, pageRequest, signal);
            break;
          }
          case "entity": {
            const id = identity("entity", input.value);
            const found = await evidence.item(id);
            if (!found) return { ...base, mode: "direct", status: "no-match" };
            if (found.kind !== "entity" || found.name !== input.value) return invalidEvidence();
            subject = { id, entity: input.value };
            page = await reader.neighbors(selection, id, pageRequest, signal);
            if (!page.items.length && cursor === undefined) return invalidEvidence();
            break;
          }
          case "reference": {
            const ids = input.value.startsWith("reference:")
              ? [input.value, identity("kb-unresolved", input.value)]
              : [input.value];
            const found = await reader.reference(selection, ids, signal);
            if (!found) return { ...base, mode: "direct", status: "no-match" };
            subject = { id: found.id };
            page = { items: [found], nextAfter: null };
            break;
          }
        }
        const links = await relationships(page.items);
        if (
          (input.by === "path" || input.by === "backlinks") &&
          links.some((link) =>
            input.by === "path"
              ? link.source.path !== input.value
              : !("target" in link) ||
                !("locator" in link.target) ||
                link.target.locator?.path !== input.value
          )
        )
          return invalidEvidence();
        const unresolved = links.some(
          (rel) =>
            "authored" in rel &&
            rel.authored !== null &&
            rel.authored.modality !== "optional" &&
            rel.target.status === "unresolved"
        );
        const next =
          page.nextAfter === null
            ? undefined
            : { ...input, continuation: mint(input, identityView, page.nextAfter) };
        return {
          ...base,
          mode: "direct",
          status: next || unresolved ? "partial" : "ok",
          subject,
          relationships: links,
          ...(next ? { next } : {}),
          instruction: `${next ? "Relationship page incomplete: follow next. " : ""}${unresolved ? "An authored required or conditional target did not resolve. Verify it in the original or stop before reliance. " : ""}${base.instruction}`,
        };
      })();
      if ("freshness" in result && result.status !== "source" && result.status !== "impact") {
        if (Buffer.byteLength(JSON.stringify(result), "utf8") > ROUTE_DISCOVERY_BYTES)
          return failure(
            "incomplete",
            "graph",
            "result-byte-bound",
            "No evidence was delivered. Retry with a lower limit or a more exact selector; do not assume closure."
          );
        await verify();
      }
      checkCancel();
      return result;
    } catch (error) {
      return exception(stage, error, signal);
    } finally {
      active--;
      if (semanticRead) semanticReadInProgress = false;
    }
  }
  return { read };
}
