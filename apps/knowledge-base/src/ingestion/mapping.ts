import type { Neo4jEdge, Neo4jEntity, Neo4jGeneration } from "../neo4j.js";
import { projectionManifestId, sealProjection } from "../projection.js";
import { reviewedRows } from "./mapping-rows.js";
import { prepareMappingSources, type MappingCapture } from "./mapping-source.js";
import {
  evaluatePublication,
  type PublicationDecision,
  type PublicationOperation,
  type PublicationSnapshot,
} from "./publication.js";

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
  capture: MappingCapture,
  snapshot: PublicationSnapshot,
  operation: PublicationOperation
): ReviewedProjectionStage {
  const decision = evaluatePublication(snapshot, operation);
  if (decision.kind === "blocked") return decision;
  const sources = prepareMappingSources(capture);
  if (!sources) return { kind: "blocked", reason: "source-mismatch" };
  const { target, corpus, entries } = decision.next;
  if (target !== sources.manifest.worktreeId || corpus.revision !== sources.corpusPin)
    return { kind: "blocked", reason: "capture-mismatch" };
  if (!sources.covers(corpus)) return { kind: "blocked", reason: "source-mismatch" };

  for (const change of operation.diff) {
    if (change.after !== null) continue;
    const { before, withdrawal } = change;
    if (!sources.evidenceFor(before.portionId, withdrawal.source, withdrawal.review.revision))
      return { kind: "blocked", reason: "source-mismatch" };
  }

  const { documents, chunks, entities, edges } = sources.base;
  const occupied = new Set([
    projectionManifestId,
    ...documents.map(({ id }) => id),
    ...chunks.map(({ id }) => id),
  ]);
  const entitiesById = new Map(entities.map((row) => [row.id, row]));
  const edgesById = new Set(edges.map(({ id }) => id));
  const added: Neo4jEdge[] = [];
  function addEntity(row: Neo4jEntity): boolean {
    const existing = entitiesById.get(row.id);
    // Endpoint rows use canonical field order for reuse across claims.
    if (existing) return existing.name === row.name;
    if (occupied.has(row.id)) return false;
    entitiesById.set(row.id, row);
    return true;
  }
  for (const entry of entries) {
    if (!sources.evidenceFor(entry.portionId, entry.source, entry.claim.review.revision))
      return { kind: "blocked", reason: "source-mismatch" };
    const { edge, entities } = reviewedRows(entry);
    if (edgesById.has(edge.id) || !entities.every(addEntity))
      return { kind: "blocked", reason: "identity-conflict" };
    edgesById.add(edge.id);
    added.push(edge);
  }
  const { generation } = sealProjection(sources.manifest, {
    documents,
    chunks,
    entities: [...entitiesById.values()],
    edges: [...edges, ...added],
  });
  return { kind: "ready", expectedHead: snapshot.basis.head, generation };
}
