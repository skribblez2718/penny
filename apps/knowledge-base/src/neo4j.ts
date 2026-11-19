import { randomUUID } from "node:crypto";

import * as cypher from "./neo4j-cypher.js";
import { createNeo4jTransport, type Neo4jConfig } from "./neo4j-http.js";
import {
  digest,
  edge,
  generation,
  generationId,
  generationRef,
  integer,
  item,
  itemId,
  Neo4jError,
  record,
  type Neo4jChunk,
  type Neo4jEdge,
  type Neo4jErrorCode,
  type Neo4jGeneration,
  type Neo4jGenerationRef,
  type Neo4jItem,
} from "./neo4j-model.js";

export type { Neo4jConfig } from "./neo4j-http.js";
export { Neo4jError } from "./neo4j-model.js";
export type {
  Neo4jDocument,
  Neo4jChunk,
  Neo4jEntity,
  Neo4jItem,
  Neo4jEdge,
  Neo4jErrorCode,
  Neo4jGeneration,
  Neo4jGenerationRef,
} from "./neo4j-model.js";

interface View {
  current: Neo4jGenerationRef | null;
  previous: Neo4jGenerationRef | null;
}

export type Neo4jHealth =
  | { health: "available" }
  | { health: "unavailable"; reason: Neo4jErrorCode };
export type Neo4jStatus =
  | ({ health: "available"; freshness: "current" | "stale" | "unverified" | "missing" } & View)
  | { health: "unavailable"; freshness: "unavailable"; reason: Neo4jErrorCode };

/** Explicit prior mode is historical only; it may never satisfy a current-source read. */
export type Neo4jSelection =
  | { mode: "current"; headId: string; expectedIndexIdentity: string }
  | { mode: "previous"; headId: string; previousId: string };

export interface Neo4jPageRequest {
  limit: number;
  after?: string;
}

export interface Neo4jPage<T> {
  items: T[];
  nextAfter: string | null;
}

export interface Neo4jReader {
  health(signal?: AbortSignal): Promise<Neo4jHealth>;
  status(expectedIndexIdentity?: string, signal?: AbortSignal): Promise<Neo4jStatus>;
  getItem(selection: Neo4jSelection, id: string, signal?: AbortSignal): Promise<Neo4jItem | null>;
  pageItems(
    selection: Neo4jSelection,
    page: Neo4jPageRequest,
    signal?: AbortSignal
  ): Promise<Neo4jPage<Neo4jItem>>;
  chunks(
    selection: Neo4jSelection,
    documentId: string,
    page: Neo4jPageRequest,
    signal?: AbortSignal
  ): Promise<Neo4jPage<Neo4jChunk>>;
  neighbors(
    selection: Neo4jSelection,
    id: string,
    page: Neo4jPageRequest,
    signal?: AbortSignal
  ): Promise<Neo4jPage<Neo4jEdge>>;
}

export type Neo4jPublishResult =
  | { kind: "published"; generation: Neo4jGenerationRef }
  | { kind: "conflict" }
  | { kind: "unknown"; generationId: string; reason: Neo4jErrorCode };

export interface Neo4jPublisher {
  /** Expected head observed before the snapshot was built; null is first publication only. */
  publish(
    expectedHeadId: string | null,
    projection: Neo4jGeneration,
    signal?: AbortSignal
  ): Promise<Neo4jPublishResult>;
}

function badResponse(): never {
  throw new Neo4jError("invalid-response");
}

function parseResponse<T>(parse: () => T): T {
  try {
    return parse();
  } catch {
    return badResponse();
  }
}

function reason(error: unknown): Neo4jErrorCode {
  return error instanceof Neo4jError ? error.code : "unavailable";
}

function parseSelection(selection: Neo4jSelection): Neo4jSelection {
  const row = record(selection);
  const headId = generationId(row.headId);
  if (row.mode === "current")
    return { mode: "current", headId, expectedIndexIdentity: digest(row.expectedIndexIdentity) };
  if (row.mode === "previous")
    return { mode: "previous", headId, previousId: generationId(row.previousId) };
  throw new Neo4jError("invalid-input");
}

function select(view: View, selection: Neo4jSelection): string {
  if (view.current?.generationId === selection.headId) {
    if (
      selection.mode === "current" &&
      view.current.indexIdentity === selection.expectedIndexIdentity
    )
      return selection.headId;
    if (selection.mode === "previous" && view.previous?.generationId === selection.previousId)
      return selection.previousId;
  }
  throw new Neo4jError("stale");
}

function statusRef(pointer: unknown, row: unknown): Neo4jGenerationRef | null {
  if (pointer === null && row === null) return null;
  if (record(row).schemaVersion !== 1) return badResponse();
  const ref = generationRef(row);
  if (ref.generationId !== pointer) return badResponse();
  return ref;
}

/** Trusted-host fixed reads. Neo4j Community does not constrain this credential to reads. */
export function createNeo4jReader(config: Neo4jConfig): Neo4jReader {
  const client = createNeo4jTransport(config);
  const scope = { worktree: client.worktree };

  async function view(signal: AbortSignal): Promise<View> {
    const rows = await client.query(cypher.status, scope, "status", 1, signal);
    return parseResponse(() => {
      const row = record(rows[0]);
      const current = statusRef(row.currentId, row.current);
      const previous = statusRef(row.previousId, row.previous);
      if (previous && (!current || current.generationId === previous.generationId))
        return badResponse();
      return { current, previous };
    });
  }

  async function read<T>(
    requested: Neo4jSelection,
    operation: (id: string, signal: AbortSignal) => Promise<T>,
    cancel?: AbortSignal
  ): Promise<T> {
    const selection = parseSelection(requested);
    return client.run(async (signal) => {
      const id = select(await view(signal), selection);
      const result = await operation(id, signal);
      // Read-committed is not snapshot isolation. The fresh, never-reused head fences
      // each read against retirement during traversal and across multi-page reads.
      select(await view(signal), selection);
      return result;
    }, cancel);
  }

  async function page<T extends { id: string }>(
    selection: Neo4jSelection,
    request: Neo4jPageRequest,
    statement: string,
    column: string,
    parse: (value: unknown) => T,
    id: string | undefined,
    cancel?: AbortSignal
  ): Promise<Neo4jPage<T>> {
    const input = record(request);
    const limit = integer(input.limit, 1, client.limits.maxPageSize);
    const after = input.after === undefined ? "" : itemId(input.after);
    return read(
      selection,
      async (generationId, signal) => {
        const rows = await client.query(
          statement,
          { generationId, after, take: limit + 1, ...(id === undefined ? {} : { id }) },
          column,
          limit + 1,
          signal
        );
        return parseResponse(() => {
          const items = rows.map(parse);
          let last = after;
          for (const entry of items) {
            if (entry.id <= last) return badResponse();
            last = entry.id;
          }
          const hasMore = items.length > limit;
          if (hasMore) items.pop();
          return { items, nextAfter: hasMore ? (items.at(-1)?.id ?? badResponse()) : null };
        });
      },
      cancel
    );
  }

  return {
    async health(cancel) {
      try {
        await client.run(async (signal) => {
          const rows = await client.query(cypher.health, {}, "health", 1, signal);
          if (rows.length !== 1 || rows[0] !== 1) badResponse();
        }, cancel);
        return { health: "available" };
      } catch (error) {
        return { health: "unavailable", reason: reason(error) };
      }
    },
    async status(expected, cancel) {
      const identity = expected === undefined ? undefined : digest(expected);
      try {
        const observed = await client.run(view, cancel);
        const freshness = !observed.current
          ? "missing"
          : identity === undefined
            ? "unverified"
            : observed.current.indexIdentity === identity
              ? "current"
              : "stale";
        return { health: "available", freshness, ...observed };
      } catch (error) {
        return { health: "unavailable", freshness: "unavailable", reason: reason(error) };
      }
    },
    async getItem(selection, id, cancel) {
      const key = itemId(id);
      return read(
        selection,
        async (generationId, signal) => {
          const rows = await client.query(
            cypher.getItem,
            { generationId, id: key },
            "item",
            2,
            signal
          );
          if (rows.length === 0) return null;
          if (rows.length !== 1) return badResponse();
          const entry = parseResponse(() => item(rows[0]));
          return entry.id === key ? entry : badResponse();
        },
        cancel
      );
    },
    pageItems(selection, request, cancel) {
      return page(selection, request, cypher.pageItems, "item", item, undefined, cancel);
    },
    async chunks(selection, documentId, request, cancel) {
      const id = itemId(documentId);
      return page(
        selection,
        request,
        cypher.chunks,
        "item",
        (row) => {
          const chunk = item(row);
          return chunk.kind === "chunk" && chunk.documentId === id ? chunk : badResponse();
        },
        id,
        cancel
      );
    },
    async neighbors(selection, targetId, request, cancel) {
      const id = itemId(targetId);
      return page(
        selection,
        request,
        cypher.neighbors,
        "edge",
        (row) => {
          const link = edge(row);
          return link.from === id || link.to === id ? link : badResponse();
        },
        id,
        cancel
      );
    },
  };
}

/** Bind only to authorized host maintenance. Never expose this publisher to public routing. */
export function createNeo4jPublisher(config: Neo4jConfig): Neo4jPublisher {
  const client = createNeo4jTransport(config);
  return {
    async publish(expectedHeadId, projection, cancel) {
      const expected = expectedHeadId === null ? null : generationId(expectedHeadId);
      const proposedId = randomUUID();
      let submitted = false;
      try {
        return await client.run(async (signal) => {
          const snapshot = generation(
            projection,
            client.limits.maxRecords,
            client.limits.maxRequestBytes
          );
          const rows = await client.query(
            cypher.publish,
            { worktree: client.worktree, expected, generationId: proposedId, ...snapshot },
            "published",
            1,
            signal,
            () => {
              submitted = true;
            }
          );
          if (rows.length === 0) return { kind: "conflict" };
          const ref = parseResponse(() => generationRef(rows[0]));
          if (ref.generationId !== proposedId || ref.indexIdentity !== snapshot.indexIdentity)
            return badResponse();
          return { kind: "published", generation: ref };
        }, cancel);
      } catch (error) {
        const code = reason(error);
        if (!submitted || code === "refused" || code === "query-failed") throw error;
        return { kind: "unknown", generationId: proposedId, reason: code };
      }
    },
  };
}
