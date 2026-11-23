import { randomUUID } from "node:crypto";
import {
  Neo4jError,
  type Neo4jGenerationRef,
  type Neo4jItem,
  type Neo4jSelection,
} from "../src/neo4j.js";
import { generation as parseGeneration } from "../src/neo4j-model.js";
import { compareText } from "../src/provenance-source.js";
import type { KnowledgeBaseMaintenancePorts } from "../src/refresh.js";
import type { RouteReader } from "../src/route.js";
import { ROUTE_MAX_CANDIDATES, ROUTE_MAX_RESULTS, ROUTE_MAX_TERMS } from "../src/route-contract.js";

/** One worktree, one write, no driver or network. Reads only rows received from refresh. */
export function createSmokeStore(worktreeId: string) {
  let stored:
    | { ref: Neo4jGenerationRef; projection: ReturnType<typeof parseGeneration> }
    | undefined;
  function bind(id: string) {
    if (id !== worktreeId) throw new Neo4jError("refused");
  }
  function current(selection: Neo4jSelection, signal?: AbortSignal) {
    if (signal?.aborted) throw new Neo4jError("cancelled");
    if (
      !stored ||
      selection.mode !== "current" ||
      selection.headId !== stored.ref.generationId ||
      selection.expectedIndexIdentity !== stored.ref.indexIdentity
    )
      throw new Neo4jError("stale");
    return stored.projection;
  }
  function page<T extends { id: string }>(sorted: T[], limit: number) {
    return {
      items: sorted.slice(0, limit),
      nextAfter: sorted.length > limit ? sorted[limit - 1].id : null,
    };
  }
  const reader: RouteReader = {
    async status(expected, signal) {
      if (signal?.aborted) throw new Neo4jError("cancelled");
      const ref = stored?.ref;
      return {
        health: "available",
        current: ref ? { ...ref } : null,
        previous: null,
        freshness: !ref
          ? "missing"
          : expected === undefined
            ? "unverified"
            : expected === ref.indexIdentity
              ? "current"
              : "stale",
      };
    },
    async getItem(selection, id, signal) {
      const { documents, chunks, entities } = current(selection, signal);
      const items: Neo4jItem[] = [...documents, ...chunks, ...entities];
      const item = items.find((row) => row.id === id);
      return item ? { ...item } : null;
    },
    async candidates(selection, terms, semantic, signal) {
      const { documents, chunks } = current(selection, signal);
      if (terms.length > ROUTE_MAX_TERMS) throw new Neo4jError("limit");
      // Mirror the bounded term scoring for these ordinary fixture sections. No fake model ordering.
      const items = chunks.map(({ id, documentId, heading, text }) => {
        const path = documents.find((doc) => doc.id === documentId)?.path;
        if (!path?.startsWith("docs/agents/")) throw new Neo4jError("refused");
        const fields = [path, heading ?? "", text].map((field) => field.toLowerCase());
        const score = terms.reduce(
          (sum, term) =>
            sum +
            (fields[0].includes(term) ? 2 : 0) +
            (fields[1].includes(term) ? 3 : 0) +
            (fields[2].includes(term) ? 1 : 0),
          0
        );
        return { id, score };
      });
      return page(
        items
          .filter(({ score }) => semantic || score > 0)
          .sort((a, b) => b.score - a.score || compareText(a.id, b.id)),
        ROUTE_MAX_CANDIDATES
      );
    },
    async neighbors(selection, id, { limit, after = "" }, signal) {
      const { edges } = current(selection, signal);
      if (!Number.isInteger(limit) || limit < 1 || limit > ROUTE_MAX_RESULTS)
        throw new Neo4jError("limit");
      return page(
        edges
          .filter((edge) => edge.id > after && (edge.from === id || edge.to === id))
          .sort((a, b) => compareText(a.id, b.id))
          .map((edge) => ({ ...edge })),
        limit
      );
    },
    async documentEdges() {
      throw new Neo4jError("refused");
    },
    async reference() {
      throw new Neo4jError("refused");
    },
  };
  const ports = {
    reader(id) {
      bind(id);
      return reader;
    },
    publisher(id) {
      bind(id);
      return {
        async publish(expectedHeadId, candidate, signal) {
          if (signal?.aborted) throw new Neo4jError("cancelled");
          if (stored || expectedHeadId !== null) return { kind: "conflict" };
          const projection = parseGeneration(candidate, 64, 64 * 1024);
          const ref = { generationId: randomUUID(), indexIdentity: projection.indexIdentity };
          stored = { ref, projection };
          return { kind: "published", generation: { ...ref } };
        },
      };
    },
  } satisfies KnowledgeBaseMaintenancePorts;
  return ports;
}
