import { isDeepStrictEqual } from "node:util";
import type { CorpusCapture } from "../corpus.js";
import type { Neo4jEdge, Neo4jEntity, Neo4jGeneration } from "../neo4j.js";
import {
  buildProjection,
  projectionManifestId,
  projectionMetadataId,
  readProjectionMetadata,
  sealProjection,
} from "../projection.js";
import { identity, sha256 } from "../provenance-source.js";
import type { ReviewedEndpoint } from "./mapping-review.js";
import {
  evaluatePublication,
  type PublicationDecision,
  type PublicationEntry,
  type PublicationOperation,
  type PublicationSnapshot,
} from "./publication.js";
import { termKey } from "./reviews-contract.js";
import type { ReviewQuote } from "./reviews.js";

export type ReviewedProjectionStage =
  | { kind: "ready"; expectedHead: string; generation: Neo4jGeneration }
  | Extract<PublicationDecision, { kind: "blocked" }>
  | { kind: "blocked"; reason: "capture-mismatch" | "source-mismatch" | "identity-conflict" };

/**
 * Isolated staging only. The graph adapter can carry these rows, but its head CAS does
 * not fence the corpus, qualification, review/mapping owners, and grants together.
 * Do not bind this to refresh or a production publisher without that fence and retention policy.
 */
export function stageReviewedProjection(
  capture: CorpusCapture,
  snapshot: PublicationSnapshot,
  operation: PublicationOperation
): ReviewedProjectionStage {
  const decision = evaluatePublication(snapshot, operation);
  if (decision.kind === "blocked") return decision;
  if (
    decision.next.target !== capture.worktreeId ||
    decision.next.corpus.revision !== capture.revision
  )
    return { kind: "blocked", reason: "capture-mismatch" };
  const base = buildProjection(capture);
  if (base.kind !== "ready") return { kind: "blocked", reason: "source-mismatch" };
  const { documents, chunks, entities, edges } = base.generation;
  const originals = new Map(capture.documents.map((doc) => [doc.path, doc]));
  const documentsById = new Map(documents.map((doc) => [doc.id, doc]));
  const chunksById = new Map(
    chunks.map((chunk) => [chunk.id, { chunk, digest: sha256(chunk.text) }])
  );
  const entitiesById = new Map(entities.map((row) => [row.id, row]));
  const edgesById = new Set(edges.map(({ id }) => id));
  const addedEdges: Neo4jEdge[] = [];

  // The isolated mapping supports graph sections as portions. An arbitrary fragment or
  // missing original is not substituted for a qualified section, even on withdrawal.
  function sectionFor({ portionId, source }: Pick<PublicationEntry, "portionId" | "source">) {
    const pinned = chunksById.get(portionId);
    const document = pinned && documentsById.get(pinned.chunk.documentId);
    if (
      !pinned ||
      document?.id !== source.originalId ||
      document.revision !== source.originalSha256 ||
      pinned.digest !== source.portionSha256
    )
      return null;
    const meta = readProjectionMetadata(
      entitiesById.get(projectionMetadataId("item", portionId)) ?? null
    );
    return meta?.kind === "section" && meta.documentId === document.id ? meta : null;
  }

  // The sampled (and qualified but unmeasured) inputs must describe this same captured
  // corpus, not merely carry its revision string. Each declared portion must be a section.
  const { originals: declared } = decision.next.corpus;
  if (
    declared.length !== documents.length ||
    declared.some(
      (original) =>
        documentsById.get(original.id)?.revision !== original.sha256 ||
        original.portions.some(({ id, sha256 }) => {
          const pinned = chunksById.get(id);
          return pinned?.chunk.documentId !== original.id || pinned.digest !== sha256;
        })
    )
  )
    return { kind: "blocked", reason: "source-mismatch" };

  function exactQuote(quote: ReviewQuote) {
    const original = originals.get(quote.path);
    return (
      original?.digest === quote.digest &&
      original.text.slice(quote.start, quote.end) === quote.quote
    );
  }

  for (const change of operation.diff) {
    if (change.after !== null) continue;
    const { before, withdrawal } = change;
    if (
      !sectionFor({ portionId: before.portionId, source: withdrawal.source }) ||
      !Object.values(withdrawal.review.revision.evidence).every((quotes) =>
        quotes.every(exactQuote)
      )
    )
      return { kind: "blocked", reason: "source-mismatch" };
  }

  function addEntity(row: Neo4jEntity): boolean {
    const existing = entitiesById.get(row.id);
    if (existing) return isDeepStrictEqual(existing, row);
    if (documentsById.has(row.id) || chunksById.has(row.id)) return false;
    entitiesById.set(row.id, row);
    return true;
  }
  function addNamespace(namespace: string) {
    return addEntity({
      kind: "entity",
      id: identity("kb-reviewed-namespace", namespace),
      name: JSON.stringify({ kind: "namespace", id: namespace }),
    });
  }
  function addEndpoint(endpoint: ReviewedEndpoint): string | null {
    const { kind, namespace, id, term } = endpoint;
    const key = identity(`kb-reviewed-${kind}`, namespace, id);
    return addNamespace(namespace) &&
      addEntity({ kind: "entity", id: key, name: JSON.stringify({ kind, namespace, id, term }) })
      ? key
      : null;
  }

  for (const entry of decision.next.entries) {
    const { claim, portionId, source } = entry;
    const { revision } = claim.review;
    const section = sectionFor(entry);
    if (
      !section ||
      !Object.values(revision.evidence).every((quotes) => quotes.every(exactQuote)) ||
      !revision.evidence.support.some(
        (quote) =>
          quote.path === section.locator.path &&
          quote.digest === section.locator.digest &&
          quote.start >= section.locator.start &&
          quote.end <= section.locator.end
      )
    )
      return { kind: "blocked", reason: "source-mismatch" };

    const from = addEndpoint(claim.from);
    const to = addEndpoint(claim.to);
    const id = identity("kb-reviewed-edge", revision.claimId);
    const { namespace, term } = claim.relationship;
    if (
      !from ||
      !to ||
      !addNamespace(namespace) ||
      edgesById.has(id) ||
      !addEntity({
        kind: "entity",
        id: projectionMetadataId("edge", id),
        name: JSON.stringify({
          metadata: { kind: "reviewed-relationship", id, portionId, source, claim },
        }),
      })
    )
      return { kind: "blocked", reason: "identity-conflict" };
    edgesById.add(id);
    addedEdges.push({
      id,
      from,
      to,
      kind: identity("kb-reviewed-relation", namespace, ...termKey(term)),
      evidenceChunkId: portionId,
    });
  }

  entitiesById.delete(projectionManifestId);
  const { generation } = sealProjection(base.manifest, {
    documents,
    chunks,
    entities: [...entitiesById.values()],
    edges: [...edges, ...addedEdges],
  });
  return { kind: "ready", expectedHead: snapshot.basis.head, generation };
}
