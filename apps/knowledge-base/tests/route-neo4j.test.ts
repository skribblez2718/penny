import { expect, it, vi } from "vitest";
import { status } from "../src/neo4j-cypher.js";
import type { Neo4jConfig } from "../src/neo4j.js";
import { createNeo4jRouteReader, type RouteSelection } from "../src/route-neo4j.js";

const wire = vi.hoisted(() => ({
  query:
    vi.fn<
      (
        statement: string,
        parameters: Record<string, unknown>,
        column: string,
        maxRows: number,
        signal: AbortSignal
      ) => Promise<readonly unknown[]>
    >(),
}));
vi.mock("../src/neo4j-http.js", () => ({
  createNeo4jTransport: (config: Neo4jConfig) => ({
    worktree: config.worktreeId,
    limits: config.limits,
    query: wire.query,
    run<T>(operation: (signal: AbortSignal) => Promise<T>, cancel?: AbortSignal): Promise<T> {
      return operation(cancel ?? new AbortController().signal);
    },
  }),
}));

const selection = {
  mode: "current",
  headId: "00000000-0000-4000-8000-000000000000",
  expectedIndexIdentity: "a".repeat(64),
} satisfies RouteSelection;
const worktreeId = "b".repeat(64);
const config = {
  worktreeId,
  auth: { username: "synthetic", password: "not-an-actual-secret" },
  port: 17474,
  limits: {
    timeoutMs: 1000,
    maxRequestBytes: 8192,
    maxResponseBytes: 16384,
    maxRecords: 100,
    maxPageSize: 8,
    maxConcurrentOperations: 1,
  },
} satisfies Neo4jConfig;
const signal = new AbortController().signal;
function view(head: string) {
  return [
    {
      currentId: head,
      previousId: null,
      current: {
        schemaVersion: 1,
        generationId: head,
        indexIdentity: selection.expectedIndexIdentity,
      },
      previous: null,
    },
  ];
}

it("runs one fixed scoped ID-only candidate query between exact head checks", async () => {
  wire.query.mockReset();
  wire.query
    .mockResolvedValueOnce(view(selection.headId))
    .mockResolvedValueOnce([{ id: "section:a", score: 4 }])
    .mockResolvedValueOnce(view(selection.headId));
  const reader = createNeo4jRouteReader(config);
  const markers = ["custody", "docket"];
  expect(await reader.candidates(selection, markers, false, signal)).toEqual({
    items: [{ id: "section:a", score: 4 }],
    nextAfter: null,
  });
  expect(wire.query.mock.calls).toHaveLength(3);
  expect(wire.query.mock.calls[0]).toEqual([status, { worktree: worktreeId }, "status", 1, signal]);
  const call = wire.query.mock.calls[1];
  if (!call) throw new Error("missing candidate query");
  expect(call[0]).toContain("RETURN {id: n.id, score: score} AS candidate");
  expect(call[0]).not.toMatch(/custody|docket/);
  expect(call.slice(1)).toEqual([
    {
      terms: markers,
      semantic: false,
      take: 9,
      worktree: worktreeId,
      generationId: selection.headId,
    },
    "candidate",
    9,
    signal,
  ]);
  expect(wire.query.mock.calls[2]).toEqual(wire.query.mock.calls[0]);
});

it("discards a bounded graph page when the head changes despite matching index identity", async () => {
  wire.query.mockReset();
  const edge = {
    id: "reference:a",
    from: "section:a",
    to: "section:b",
    kind: "explicit",
    evidenceChunkId: "section:a",
  };
  wire.query
    .mockResolvedValueOnce(view(selection.headId))
    .mockResolvedValueOnce([edge])
    .mockResolvedValueOnce(view("00000000-0000-4000-8000-000000000001"));
  const reader = createNeo4jRouteReader(config);
  await expect(
    reader.documentEdges(selection, "document:b", true, 1, undefined, signal)
  ).rejects.toMatchObject({ code: "stale" });
  const call = wire.query.mock.calls[1];
  if (!call) throw new Error("missing document edges query");
  expect(call[0]).toContain("PENNY_KB_HAS_CHUNK");
  expect(call[0]).toContain("endNode(e) = n");
  expect(call.slice(1)).toEqual([
    {
      id: "document:b",
      incoming: true,
      take: 2,
      after: "",
      worktree: worktreeId,
      generationId: selection.headId,
    },
    "edge",
    2,
    signal,
  ]);
});
