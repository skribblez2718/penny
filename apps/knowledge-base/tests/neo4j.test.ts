import { Buffer } from "node:buffer";
import { EventEmitter } from "node:events";
import type { RequestOptions } from "node:http";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createNeo4jPublisher,
  createNeo4jReader,
  type Neo4jConfig,
  type Neo4jGeneration,
  type Neo4jSelection,
} from "../src/neo4j.js";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("node:http", () => ({ default: { Agent: class {}, request } }));

interface Reply {
  statusCode?: number;
  headers?: Record<string, string>;
  body: string;
}

type WireRequest = { statement: string; parameters: Record<string, unknown> };
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

type Fixture = (message: WireRequest, options: RequestOptions) => Reply | undefined;
const captured: { wire: WireRequest; options: RequestOptions }[] = [];

function fixture(handle: Fixture): void {
  request.mockImplementation((options: RequestOptions, receive: (reply: PassThrough) => void) => {
    const req = new EventEmitter();
    const abort = () => req.emit("error", Error("fixture raw transport details"));
    return Object.assign(req, {
      end(body: string) {
        const parsed: unknown = JSON.parse(body);
        if (
          !isRecord(parsed) ||
          typeof parsed.statement !== "string" ||
          !isRecord(parsed.parameters)
        ) {
          throw Error("unexpected fixture request");
        }
        const wire = { statement: parsed.statement, parameters: parsed.parameters };
        captured.push({ wire, options });
        const reply = handle(wire, options);
        if (!reply) {
          options.signal?.addEventListener("abort", abort, { once: true });
          return;
        }
        queueMicrotask(() => {
          const response = Object.assign(new PassThrough(), {
            complete: true,
            statusCode: reply.statusCode ?? 202,
            headers: reply.headers ?? { "content-type": "application/json;charset=UTF-8" },
          });
          receive(response);
          if (!response.destroyed) response.end(Buffer.from(reply.body));
        });
      },
      destroy() {
        return req;
      },
    });
  });
}

function ok(column: string, ...rows: unknown[]): Reply {
  return { body: JSON.stringify({ data: { fields: [column], values: rows.map((row) => [row]) } }) };
}

const current = {
  generationId: "661c1ebb-9ee3-434c-88f6-080c99036057",
  schemaVersion: 1,
  indexIdentity: "b".repeat(64),
};
const previous = {
  generationId: "ce6cc706-8dbb-4db2-87ac-a559c0de8fa3",
  schemaVersion: 1,
  indexIdentity: "c".repeat(64),
};
const nextHead = { ...current, generationId: "ec0f3b5a-727c-40d0-9a1b-b007ea508251" };

function status(
  head: typeof current | null = current,
  prior: typeof previous | null = previous
): Reply {
  return ok("status", {
    currentId: head?.generationId ?? null,
    previousId: prior?.generationId ?? null,
    current: head,
    previous: prior,
  });
}

const config: Neo4jConfig = {
  port: 17474,
  worktreeId: "a".repeat(64),
  auth: { username: "fixture-reader", password: "fixture-secret-marker" },
  limits: {
    timeoutMs: 3000,
    maxRequestBytes: 16384,
    maxResponseBytes: 8192,
    maxRecords: 16,
    maxPageSize: 3,
    maxConcurrentOperations: 1,
  },
};

const selection: Neo4jSelection = {
  mode: "current",
  headId: current.generationId,
  expectedIndexIdentity: current.indexIdentity,
};
const doc = {
  kind: "document",
  id: "doc-a",
  path: "docs/Fixture A.md",
  revision: "d".repeat(64),
} satisfies Neo4jGeneration["documents"][number];
const chunk = {
  kind: "chunk",
  id: "chunk-a",
  documentId: doc.id,
  heading: null,
  startLine: 2,
  endLine: 2,
  text: "Text only; MATCH is a word here.",
} satisfies Neo4jGeneration["chunks"][number];
const entity = {
  kind: "entity",
  id: "entity-b",
  name: "Fixture concept",
} satisfies Neo4jGeneration["entities"][number];
const link = {
  kind: "mentions",
  id: "edge-a",
  from: chunk.id,
  to: entity.id,
  evidenceChunkId: chunk.id,
};
const projection: Neo4jGeneration = {
  schemaVersion: 1,
  indexIdentity: current.indexIdentity,
  documents: [doc],
  chunks: [chunk],
  entities: [entity],
  edges: [link],
};

beforeEach(() => {
  request.mockReset();
  captured.length = 0;
});

describe("local Neo4j reader", () => {
  it("posts only to IPv4 loopback using the fixed endpoint and separates read from publication", async () => {
    fixture(() => ok("health", 1));
    const reader = createNeo4jReader(config);
    expect(await reader.health()).toEqual({ health: "available" });
    expect(Object.keys(reader).sort()).toEqual([
      "chunks",
      "getItem",
      "health",
      "neighbors",
      "pageItems",
      "status",
    ]);
    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      options: {
        protocol: "http:",
        hostname: "127.0.0.1",
        family: 4,
        port: 17474,
        method: "POST",
        path: "/db/neo4j/query/v2",
        headers: {
          Authorization:
            "Basic " + Buffer.from("fixture-reader:fixture-secret-marker").toString("base64"),
        },
      },
      wire: { statement: "RETURN 1 AS health", parameters: {} },
    });
    expect(JSON.stringify(captured[0]?.wire)).not.toContain("fixture-secret-marker");
    expect(() => createNeo4jReader({ ...config, port: Number.NaN })).toThrow("Invalid local graph");
    expect(() =>
      createNeo4jReader({ ...config, auth: { ...config.auth, username: "wrong:username" } })
    ).toThrow("Invalid local graph");
  });

  it("distinguishes current, stale, unverified, and missing projections", async () => {
    let reply = status();
    fixture(() => reply);
    const reader = createNeo4jReader(config);
    expect(await reader.status()).toMatchObject({
      health: "available",
      freshness: "unverified",
      current: { generationId: current.generationId, indexIdentity: current.indexIdentity },
      previous: { generationId: previous.generationId },
    });
    expect(await reader.status(current.indexIdentity)).toMatchObject({ freshness: "current" });
    expect(await reader.status(previous.indexIdentity)).toMatchObject({ freshness: "stale" });
    await expect(
      reader.pageItems(
        { ...selection, expectedIndexIdentity: previous.indexIdentity },
        { limit: 3 }
      )
    ).rejects.toMatchObject({ code: "stale" });
    expect(
      captured.every(
        ({ wire }) =>
          wire.statement.includes("PennyKbWorktree") &&
          wire.parameters.worktree === config.worktreeId
      )
    ).toBe(true);
    reply = status(null, null);
    expect(await reader.status()).toEqual({
      health: "available",
      freshness: "missing",
      current: null,
      previous: null,
    });
  });

  it("queries graph adjacency in historical mode, preserving direction, evidence, and the page cursor", async () => {
    fixture(({ statement }) =>
      statement.includes("PennyKbWorktree")
        ? status()
        : ok("edge", link, { ...link, id: "edge-b", from: entity.id, to: chunk.id })
    );
    const prior = {
      mode: "previous",
      headId: current.generationId,
      previousId: previous.generationId,
    } satisfies Neo4jSelection;
    expect(await createNeo4jReader(config).neighbors(prior, chunk.id, { limit: 1 })).toEqual({
      items: [link],
      nextAfter: link.id,
    });
    expect(captured).toHaveLength(3);
    expect(captured[1]?.wire.statement).toContain("-[e:PENNY_KB_EDGE]-");
    expect(captured[1]?.wire.parameters).toEqual({
      generationId: previous.generationId,
      id: chunk.id,
      after: "",
      take: 2,
    });
  });

  it("retains exact locator and text fields through chunk and document lookup", async () => {
    fixture(({ statement }) => {
      if (statement.includes("PennyKbWorktree")) return status();
      if (statement.includes("PENNY_KB_HAS_CHUNK")) return ok("item", chunk);
      return ok("item", doc);
    });
    const reader = createNeo4jReader(config);
    expect(await reader.chunks(selection, doc.id, { limit: 2, after: "a" })).toEqual({
      items: [chunk],
      nextAfter: null,
    });
    expect(captured[1]?.wire.parameters).toEqual({
      generationId: current.generationId,
      id: doc.id,
      after: "a",
      take: 3,
    });
    expect(await reader.getItem(selection, doc.id)).toEqual(doc);
    expect(await reader.status()).toMatchObject({ freshness: "unverified" });
  });

  it("refuses buffered evidence when a later status shows a concurrent head change", async () => {
    let checking = 0;
    fixture(({ statement }) =>
      statement.includes("PennyKbWorktree")
        ? ++checking === 1
          ? status()
          : status(nextHead, current)
        : ok("item", doc)
    );
    await expect(createNeo4jReader(config).getItem(selection, doc.id)).rejects.toMatchObject({
      code: "stale",
    });
    expect(captured).toHaveLength(3);
  });

  it("rejects redirects, oversized responses, and raw Neo4j diagnostic details", async () => {
    fixture(() => ({
      statusCode: 307,
      headers: { location: "http://fixture.invalid/" },
      body: "",
    }));
    const reader = createNeo4jReader(config);
    expect(await reader.health()).toEqual({ health: "unavailable", reason: "unavailable" });
    expect(captured).toHaveLength(1);
    fixture(() => ({ body: "x".repeat(config.limits.maxResponseBytes + 1) }));
    expect(await reader.health()).toMatchObject({ reason: "limit" });
    fixture(() => ({
      body: JSON.stringify({
        errors: [{ code: "Neo.ClientError.Security.Forbidden", message: "fixture-secret-marker" }],
      }),
    }));
    const denied = await reader.status();
    expect(denied).toEqual({ health: "unavailable", freshness: "unavailable", reason: "refused" });
    expect(JSON.stringify(denied)).not.toContain("fixture-secret-marker");
  });

  it("does not accept malformed status, excessive pages or out-of-order protocol data", async () => {
    fixture(() =>
      ok("status", {
        currentId: current.generationId,
        current: null,
        previousId: null,
        previous: null,
      })
    );
    const reader = createNeo4jReader(config);
    expect(await reader.status()).toMatchObject({ reason: "invalid-response" });
    const before = captured.length;
    await expect(reader.pageItems(selection, { limit: 4 })).rejects.toMatchObject({
      code: "invalid-input",
    });
    expect(captured).toHaveLength(before);
    fixture(({ statement }) =>
      statement.includes("PennyKbWorktree") ? status() : ok("item", doc, chunk)
    );
    await expect(reader.pageItems(selection, { limit: 2 })).rejects.toMatchObject({
      code: "invalid-response",
    });
  });

  it("does not queue at capacity and admits another call after cancellation", async () => {
    fixture(() => undefined);
    const abort = new AbortController();
    const reader = createNeo4jReader(config);
    const running = reader.health(abort.signal);
    expect(await reader.health()).toMatchObject({ reason: "busy" });
    abort.abort("fixture-secret-marker");
    expect(await running).toMatchObject({ reason: "cancelled" });
    fixture(() => ok("health", 1));
    expect(await reader.health()).toEqual({ health: "available" });
  });
});

describe("local Neo4j publication protocol", () => {
  const maintenance = {
    ...config,
    auth: { username: "fixture-publisher", password: "synthetic-maintenance-marker" },
  };

  it("sends one fixed transaction with graph data, forced lock, compare, publish and retirement", async () => {
    fixture(({ parameters }) =>
      ok("published", {
        generationId: parameters.generationId,
        indexIdentity: current.indexIdentity,
      })
    );
    const result = await createNeo4jPublisher(maintenance).publish(
      current.generationId,
      projection
    );
    expect(result).toMatchObject({
      kind: "published",
      generation: { indexIdentity: projection.indexIdentity },
    });
    expect(captured).toHaveLength(1);
    const wire = captured[0]?.wire;
    if (!wire) throw Error("publication request missing");
    expect(wire.parameters).toMatchObject({
      ...projection,
      expected: current.generationId,
      worktree: config.worktreeId,
    });
    expect(wire.statement).not.toContain(chunk.text);
    expect(wire.statement).toMatch(
      /SET w\.lock[^]*WHERE[^]*\$expected[^]*CREATE \(g:PennyKbGeneration[^]*DETACH DELETE retired[^]*SET w\.current = \$generationId/
    );
    expect(wire.statement).toContain("CREATE (a)-[:PENNY_KB_EDGE");
    expect(wire.statement).toContain("CREATE (d)-[:PENNY_KB_HAS_CHUNK]");
  });

  it("rejects invalid references, paths, and over-limit projections without dispatch", async () => {
    const publisher = createNeo4jPublisher(maintenance);
    await expect(
      publisher.publish(null, { ...projection, edges: [{ ...link, evidenceChunkId: doc.id }] })
    ).rejects.toMatchObject({ code: "invalid-input" });
    await expect(
      publisher.publish(null, { ...projection, documents: [{ ...doc, path: "../outside.md" }] })
    ).rejects.toMatchObject({ code: "invalid-input" });
    await expect(
      publisher.publish(null, {
        ...projection,
        chunks: [{ ...chunk, text: "z".repeat(config.limits.maxRequestBytes) }],
      })
    ).rejects.toMatchObject({ code: "limit" });
    expect(captured).toHaveLength(0);
  });

  it("carries the original CAS token between independent publishers and reports the new view", async () => {
    let head = current;
    let prior = previous;
    fixture(({ statement, parameters }) => {
      if (!statement.includes("SET w.lock")) return status(head, prior);
      if (parameters.expected !== head.generationId) return ok("published");
      if (
        typeof parameters.generationId !== "string" ||
        typeof parameters.indexIdentity !== "string"
      ) {
        throw Error("missing proposed generation reference");
      }
      prior = head;
      head = {
        generationId: parameters.generationId,
        indexIdentity: parameters.indexIdentity,
        schemaVersion: 1,
      };
      return ok("published", head);
    });
    const updated = { ...projection, indexIdentity: "e".repeat(64) };
    const [winner, conflict] = await Promise.all([
      createNeo4jPublisher(maintenance).publish(current.generationId, updated),
      createNeo4jPublisher(maintenance).publish(current.generationId, projection),
    ]);
    expect(winner).toMatchObject({
      kind: "published",
      generation: { generationId: head.generationId },
    });
    expect(conflict).toEqual({ kind: "conflict" });
    expect(captured.slice(0, 2).map(({ wire }) => wire.parameters.expected)).toEqual([
      current.generationId,
      current.generationId,
    ]);
    const reader = createNeo4jReader(config);
    expect(await reader.status(updated.indexIdentity)).toEqual({
      health: "available",
      freshness: "current",
      current: { generationId: head.generationId, indexIdentity: updated.indexIdentity },
      previous: { generationId: current.generationId, indexIdentity: current.indexIdentity },
    });
    await expect(reader.getItem(selection, doc.id)).rejects.toMatchObject({ code: "stale" });
  });

  it("distinguishes CAS conflict, database denial, and an uncertain acknowledgement without retrying", async () => {
    const publisher = createNeo4jPublisher(maintenance);
    fixture(() => ok("published"));
    expect(await publisher.publish(null, projection)).toEqual({ kind: "conflict" });
    fixture(() => ({ statusCode: 401, body: "synthetic-maintenance-marker" }));
    await expect(publisher.publish(null, projection)).rejects.toMatchObject({ code: "refused" });
    fixture(() => ({ body: "unusable acknowledgement" }));
    expect(await publisher.publish(null, projection)).toEqual({
      kind: "unknown",
      generationId: captured[2]?.wire.parameters.generationId,
      reason: "invalid-response",
    });
    expect(captured).toHaveLength(3);
    expect(new Set(captured.map(({ wire }) => wire.parameters.generationId)).size).toBe(3);
  });
});
