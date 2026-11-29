import {
  createNeo4jReader,
  Neo4jError,
  type Neo4jConfig,
  type Neo4jEdge,
  type Neo4jPage,
  type Neo4jReader,
  type Neo4jSelection,
} from "./neo4j.js";
import { createNeo4jTransport } from "./neo4j-http.js";
import { array, edge, integer, itemId, record } from "./neo4j-model.js";
import { ROUTE_MAX_CANDIDATES, ROUTE_MAX_RESULTS, ROUTE_MAX_TERMS } from "./route-contract.js";
import { ROUTE_SEARCH_PATH_WHERE, ROUTE_SUBSTRING_WEIGHTS } from "./route-selector.js";

export type RouteSelection = Extract<Neo4jSelection, { mode: "current" }>;
export interface RouteCandidate {
  id: string;
  score: number;
}

export interface RouteReader extends Pick<Neo4jReader, "status" | "getItem" | "neighbors"> {
  candidates(
    selection: RouteSelection,
    terms: readonly string[],
    semantic: boolean,
    signal: AbortSignal
  ): Promise<Neo4jPage<RouteCandidate>>;
  reference(
    selection: RouteSelection,
    ids: readonly string[],
    signal: AbortSignal
  ): Promise<Neo4jEdge | null>;
  documentEdges(
    selection: RouteSelection,
    id: string,
    incoming: boolean,
    limit: number,
    after: string | undefined,
    signal: AbortSignal
  ): Promise<Neo4jPage<Neo4jEdge>>;
}

// Supplemental fixed reads: the base reader pages entire records and has no
// edge-by-ID or document-plus-sections direction selector. Return ranked IDs,
// not all graph text, and keep all arguments in driver parameters.
const ownedGeneration = `MATCH (:PennyKbGeneration {worktree: $worktree, generationId: $generationId})`;
const { path: pathWeight, heading: headingWeight, body: bodyWeight } = ROUTE_SUBSTRING_WEIGHTS;
const candidateQuery = `
  ${ownedGeneration}
  MATCH (d:PennyKbItem:PennyKbDocument {generationId: $generationId})
    -[:PENNY_KB_HAS_CHUNK]->(n:PennyKbItem:PennyKbChunk {generationId: $generationId})
  WHERE ${ROUTE_SEARCH_PATH_WHERE}
  WITH n, toLower(d.path) AS path, toLower(coalesce(n.heading, '')) AS heading, toLower(n.text) AS body
  WITH n, reduce(score = 0, term IN $terms | score +
    CASE WHEN path CONTAINS term THEN ${pathWeight} ELSE 0 END +
    CASE WHEN heading CONTAINS term THEN ${headingWeight} ELSE 0 END +
    CASE WHEN body CONTAINS term THEN ${bodyWeight} ELSE 0 END) AS score
  WHERE score > 0 OR $semantic
  RETURN {id: n.id, score: score} AS candidate ORDER BY score DESC, n.id LIMIT $take`;
const edgeProjection = `{id: e.id, kind: e.kind, from: startNode(e).id, to: endNode(e).id,
  evidenceChunkId: e.evidenceChunkId}`;
const referenceQuery = `
  ${ownedGeneration}
  MATCH (:PennyKbItem {generationId: $generationId})-[e:PENNY_KB_EDGE]->(:PennyKbItem {generationId: $generationId})
  WHERE e.id IN $ids AND e.kind IN ['explicit', 'unresolved-reference']
  RETURN ${edgeProjection} AS edge LIMIT 2`;
const documentEdgeQuery = `
  ${ownedGeneration}
  MATCH (d:PennyKbItem:PennyKbDocument {generationId: $generationId, id: $id})
  CALL (d) {
    RETURN d AS n
    UNION ALL
    MATCH (d)-[:PENNY_KB_HAS_CHUNK]->(n:PennyKbItem:PennyKbChunk {generationId: $generationId})
    RETURN n
  }
  MATCH (n)-[e:PENNY_KB_EDGE]-(other:PennyKbItem {generationId: $generationId})
  WHERE e.id > $after AND CASE WHEN $incoming
    THEN endNode(e) = n AND e.kind IN ['explicit', 'inferred']
    ELSE startNode(e) = n AND e.kind IN ['explicit', 'unresolved-reference', 'inferred'] END
  WITH DISTINCT e ORDER BY e.id LIMIT $take
  RETURN ${edgeProjection} AS edge ORDER BY e.id`;

export async function verifyRouteHead(
  reader: Pick<RouteReader, "status">,
  selection: RouteSelection,
  signal: AbortSignal
): Promise<void> {
  const status = await reader.status(selection.expectedIndexIdentity, signal);
  if (status.health === "unavailable") throw new Neo4jError(status.reason);
  if (
    status.freshness !== "current" ||
    status.current?.generationId !== selection.headId ||
    status.current.indexIdentity !== selection.expectedIndexIdentity
  )
    throw new Neo4jError("stale");
}

/** No raw transport or publisher is returned to the caller. */
export function createNeo4jRouteReader(config: Neo4jConfig): RouteReader {
  const reader = createNeo4jReader(config);
  const transport = createNeo4jTransport(config);

  async function read<T>(
    selection: RouteSelection,
    statement: string,
    parameters: Record<string, unknown>,
    column: string,
    maxRows: number,
    parse: (rows: readonly unknown[]) => T,
    cancel: AbortSignal
  ): Promise<T> {
    return transport.run(async (signal) => {
      await verifyRouteHead(reader, selection, signal);
      const rows = await transport.query(
        statement,
        { ...parameters, worktree: transport.worktree, generationId: selection.headId },
        column,
        maxRows,
        signal
      );
      await verifyRouteHead(reader, selection, signal);
      try {
        return parse(rows);
      } catch {
        throw new Neo4jError("invalid-response");
      }
    }, cancel);
  }

  return {
    status: reader.status,
    getItem: reader.getItem,
    neighbors: reader.neighbors,
    candidates(selection, terms, semantic, signal) {
      if (
        terms.length > ROUTE_MAX_TERMS ||
        terms.some((term) => !/^[\p{L}\p{N}]{1,64}$/u.test(term))
      )
        throw new Neo4jError("invalid-input");
      const limit = ROUTE_MAX_CANDIDATES;
      return read(
        selection,
        candidateQuery,
        { terms, semantic, take: limit + 1 },
        "candidate",
        limit + 1,
        (rows) => {
          const items = array(rows).map((raw) => {
            const row = record(raw);
            return {
              id: itemId(row.id),
              score: integer(
                row.score,
                semantic ? 0 : 1,
                terms.length * (pathWeight + headingWeight + bodyWeight)
              ),
            };
          });
          if (new Set(items.map(({ id }) => id)).size !== items.length)
            throw new Neo4jError("invalid-response");
          return page(items, limit);
        },
        signal
      );
    },
    reference(selection, ids, signal) {
      if (!ids.length || ids.length > 2) throw new Neo4jError("invalid-input");
      return read(
        selection,
        referenceQuery,
        { ids: ids.map(itemId) },
        "edge",
        2,
        (rows) => {
          if (!rows.length) return null;
          const found = edge(rows[0]);
          if (rows.length !== 1 || !ids.includes(found.id))
            throw new Neo4jError("invalid-response");
          return found;
        },
        signal
      );
    },
    documentEdges(selection, id, incoming, limit, after, signal) {
      integer(limit, 1, Math.min(ROUTE_MAX_RESULTS, transport.limits.maxPageSize));
      return read(
        selection,
        documentEdgeQuery,
        {
          id: itemId(id),
          incoming,
          take: limit + 1,
          after: after === undefined ? "" : itemId(after),
        },
        "edge",
        limit + 1,
        (rows) => {
          const items = rows.map(edge);
          let last = after ?? "";
          for (const item of items) {
            if (item.id <= last) throw new Neo4jError("invalid-response");
            last = item.id;
          }
          return page(items, limit);
        },
        signal
      );
    },
  };
}

function page<T extends { id: string }>(items: T[], limit: number): Neo4jPage<T> {
  const shown = items.slice(0, limit);
  return { items: shown, nextAfter: items.length > limit ? (shown.at(-1)?.id ?? null) : null };
}
