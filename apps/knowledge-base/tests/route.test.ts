import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createAssistantMessageEventStream, type Api, type Model } from "@earendil-works/pi-ai";
import { afterEach, expect, it, vi } from "vitest";
import { captureCorpus } from "../src/corpus.js";
import { PI_MODEL_ASSIST_TARGET, type PiModelRuntime } from "../src/model-assist.js";
import { Neo4jError } from "../src/neo4j.js";
import { buildProjection, projectionMetadataId } from "../src/projection.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import {
  createKnowledgeBaseRoute,
  type RouteReader,
  type RouteResult,
  type RouteSemanticHost,
} from "../src/route.js";

// Vitest v2 types asymmetric matcher factories as `any`. Only use their opaque
// results as matchers, not as fixture or production values.
const objectContaining = (value: Record<string, unknown>): unknown =>
  expect.objectContaining(value);
const stringContaining = (value: string): unknown => expect.stringContaining(value);
const stringMatching = (value: RegExp): unknown => expect.stringMatching(value);
const stringValue = (): unknown => expect.any(String);

const index = "docs/agents/AGENTS.md";
const policy = "docs/agents/register.md";
const exception = "docs/agents/exception.md";
const protocol = "docs/penny/fixture.md";
const calendar = "docs/agents/calendar.md";
const longPath = "docs/agents/long.md";
const original = "\uFEFF" + "a".repeat(8187) + "🧪\r\n" + "é\n".repeat(1250) + "END\r\n";
const indexText =
  "# Routing\r\n\r\n- [Register](register.md#custody-register): MUST READ FOR transfers — retain exceptions.\r\n- [Fixture](../penny/fixture.md): READ WHEN the actual trigger fires — routing only.\r\n- [Long](long.md): MUST READ FOR transfers — read all.\r\n- [Missing](not-here.md): READ WHEN needed — unresolved route.\r\n";
const policyText =
  "# Custody Register\r\nLog the seal number. A broken seal uses a different form.\r\n\r\n[Exception](exception.md)\r\n";
const roots: string[] = [];
async function fixture({
  rotateAtFence = false,
  missingManifest = false,
  missingReferenceSupport = false,
  unavailable = false,
}: {
  rotateAtFence?: boolean;
  missingManifest?: boolean;
  missingReferenceSupport?: boolean;
  unavailable?: boolean;
} = {}) {
  const root = await mkdtemp(join(tmpdir(), "penny-route-test-"));
  roots.push(root);
  execFileSync("git", ["init", "--quiet", root]);
  const put = async (path: string, text: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  };
  for (const [path, text] of [
    [index, indexText],
    [policy, policyText],
    [exception, "# Exception\nTender the incident form.\n"],
    [calendar, "# Handoff paperwork\nMeeting schedules.\n"],
    [protocol, "# Protocol\nTRIGGERED_ONLY_MARKER\n"],
    [longPath, original],
  ])
    await put(path, text);
  const corpus = await captureCorpus(root);
  const baseline = buildProvenanceGraph(corpus.documents);
  const doc = baseline.documents.find(({ path }) => path === policy);
  if (!doc) throw new Error("missing policy fixture");
  const entity = "Custody Register";
  const start = policyText.indexOf(entity);
  const projected = buildProjection(corpus, {
    modelId: "fixture",
    approvedModelIds: ["fixture"],
    snapshotDigest: baseline.snapshotDigest,
    maxItems: 10,
    maxBytes: 2048,
    proposalsJson: JSON.stringify([
      {
        kind: "entity",
        evidence: {
          path: policy,
          digest: doc.digest,
          start,
          end: start + entity.length,
          quote: entity,
        },
      },
    ]),
  });
  if (projected.kind !== "ready") throw new Error("could not build fixture projection");
  const { generation } = projected;
  const required = baseline.references.find(
    (ref) =>
      ref.route?.modality === "required" &&
      ref.target.status === "resolved" &&
      ref.target.locator.path === policy
  );
  if (!required) throw new Error("missing required route in fixture");
  const hidden = missingManifest
    ? "kb-meta:manifest"
    : missingReferenceSupport
      ? projectionMetadataId("edge", required.id)
      : null;
  let head = randomUUID();
  const items = [...generation.documents, ...generation.chunks, ...generation.entities];
  const ordered = [...generation.edges].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const edges = (
    predicate: (link: (typeof ordered)[number]) => boolean,
    limit: number,
    after = ""
  ) => {
    const all = ordered.filter((link) => link.id > after && predicate(link));
    return {
      items: all.slice(0, limit),
      nextAfter: all.length > limit ? (all[limit - 1]?.id ?? null) : null,
    };
  };
  const check = (selection: { headId: string }) => {
    if (selection.headId !== head) throw new Neo4jError("stale");
  };
  const reader: RouteReader = {
    async status(expected) {
      if (unavailable)
        return { health: "unavailable", reason: "unavailable", freshness: "unavailable" };
      if (expected && rotateAtFence) head = randomUUID();
      return {
        health: "available",
        freshness: expected ? "current" : "unverified",
        current: { generationId: head, indexIdentity: generation.indexIdentity },
        previous: null,
      };
    },
    async getItem(selection, id) {
      check(selection);
      return items.find((item) => item.id === id && item.id !== hidden) ?? null;
    },
    async reference(selection, ids) {
      check(selection);
      return ordered.find((e) => ids.includes(e.id)) ?? null;
    },
    async neighbors(selection, id, request) {
      check(selection);
      return edges((e) => e.from === id || e.to === id, request.limit, request.after);
    },
    async documentEdges(selection, id, incoming, limit, after) {
      check(selection);
      const endpoints = new Set([
        id,
        ...generation.chunks.filter((c) => c.documentId === id).map((c) => c.id),
      ]);
      return edges(
        (e) =>
          incoming
            ? e.kind === "explicit" && endpoints.has(e.to)
            : (e.kind === "explicit" || e.kind === "unresolved-reference") && endpoints.has(e.from),
        limit,
        after
      );
    },
    async candidates(selection, _terms, semantic) {
      check(selection);
      const locate = (path: string) => {
        const section = baseline.sections.find((s) => s.locator.path === path);
        if (!section) throw new Error("Missing fixture candidate");
        return section.id;
      };
      return {
        items: [
          { id: locate(calendar), score: 5 },
          ...(semantic
            ? [
                { id: locate(policy), score: 0 },
                { id: locate(protocol), score: 0 },
                { id: locate(longPath), score: 0 },
              ]
            : []),
        ],
        nextAfter: null,
      };
    },
  };
  const ports = {
    reader: vi.fn((worktreeId: string) => {
      expect(worktreeId).toBe(corpus.worktreeId);
      return reader;
    }),
  };
  return {
    engine: createKnowledgeBaseRoute(root, ports),
    root,
    corpus,
    ports,
    put,
    required,
    rotate: () => {
      head = randomUUID();
    },
  };
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
function discovery(result: RouteResult) {
  if (!("freshness" in result) || result.status === "source" || result.status === "impact")
    throw new Error(JSON.stringify(result));
  return result;
}
function source(result: RouteResult) {
  if (result.status !== "source") throw new Error(JSON.stringify(result));
  return result;
}

it("resolves qualified authored routes, fragment-target backlinks, exact entities, and a multihop lead", async () => {
  const { engine, required } = await fixture();
  const literal = discovery(
    await engine.read({ action: "lookup", by: "reference", value: required.id })
  );
  expect(literal.relationships).toEqual([
    objectContaining({
      referenceId: required.id,
      authored: objectContaining({
        modality: "required",
        quotation: stringContaining("retain exceptions."),
      }),
      target: objectContaining({
        status: "resolved",
        locator: objectContaining({ path: policy, startLine: 1 }),
      }),
    }),
  ]);
  expect(literal.closure).toBe("not-evaluated");
  expect(
    discovery(await engine.read({ action: "lookup", by: "backlinks", value: policy })).relationships
  ).toEqual(literal.relationships);
  expect(
    discovery(await engine.read({ action: "lookup", by: "entity", value: "Custody Register" }))
      .relationships
  ).toEqual([
    objectContaining({
      kind: "entity-mention",
      source: objectContaining({ path: policy, startLine: 1 }),
    }),
  ]);
  expect(
    discovery(await engine.read({ action: "lookup", by: "path", value: policy })).relationships
  ).toEqual([
    objectContaining({
      target: objectContaining({ locator: objectContaining({ path: exception }) }),
    }),
  ]);
});

it("pages bounded outgoing relationships without suppressing later required originals or an unresolved route", async () => {
  const { engine } = await fixture();
  const links = [];
  let result = discovery(
    await engine.read({ action: "lookup", by: "path", value: index, limit: 1 })
  );
  const first = result;
  for (let page = 0; page < 4; page++) {
    expect(result.relationships).toHaveLength(1);
    links.push(...(result.relationships ?? []));
    if (page < 3) {
      expect(result.status).toBe("partial");
      if (!result.next) throw new Error("missing continuation");
      result = discovery(await engine.read(result.next));
    }
  }
  expect(result.next).toBeUndefined();
  expect(links).toEqual(
    expect.arrayContaining([
      objectContaining({
        authored: objectContaining({ modality: "required" }),
        target: objectContaining({ locator: objectContaining({ path: longPath }) }),
      }),
      objectContaining({ authored: null, trigger: "not-verified-by-discovery" }),
      objectContaining({
        authored: objectContaining({ modality: "conditional" }),
        target: { status: "unresolved", reason: "not-admitted" },
      }),
    ])
  );
  if (first.next?.action !== "lookup") throw new Error("expected lookup continuation");
  expect(await engine.read({ ...first.next, value: policy })).toMatchObject({ status: "refused" });
});

it("delivers complete original bytes, including BOM/CRLF/Unicode, via bound cursors; rejects a changed generation", async () => {
  const { engine, rotate } = await fixture();
  const first = source(await engine.read({ action: "source", path: longPath }));
  expect(first.complete).toBe(false);
  expect(first.byteStart).toBe(0);
  expect(first.byteEnd).toBe(8190);
  if (!first.next) throw new Error("original truncated without continuation");
  const last = source(await engine.read(first.next));
  expect(last.complete).toBe(true);
  expect(last.byteStart).toBe(first.byteEnd);
  expect(Buffer.from(first.text + last.text)).toEqual(Buffer.from(original));
  rotate();
  expect(await engine.read(first.next)).toMatchObject({ status: "stale" });
});

it("refuses invented triggers and requires a host check for exact source access", async () => {
  const { engine } = await fixture();
  const request = { action: "source", path: protocol };
  expect(await engine.read({ ...request, trustedTrigger: true })).toMatchObject({
    status: "refused",
    stage: "input",
  });
  const denied = await engine.read(request);
  expect(denied).toMatchObject({ status: "refused", reason: "trusted-trigger-not-verified" });
  expect(JSON.stringify(denied)).not.toContain("TRIGGERED_ONLY_MARKER");
  const allow = vi.fn(() => true);
  expect(source(await engine.read(request, { allowProtocolSource: allow })).text).toContain(
    "TRIGGERED_ONLY_MARKER"
  );
  expect(allow).toHaveBeenCalledWith(
    objectContaining({
      path: protocol,
      digest: stringMatching(/^[a-f0-9]{64}$/u),
      generationId: stringValue(),
    })
  );
});

it("discards incomplete projections, unavailable graphs, worktree drift, and head replacement during delivery", async () => {
  const request = { action: "lookup", by: "path", value: index };
  for (const options of [{ missingManifest: true }, { missingReferenceSupport: true }]) {
    const { engine } = await fixture(options);
    expect(await engine.read(request)).toMatchObject({ status: "incomplete" });
  }
  const offline = await fixture({ unavailable: true });
  expect(await offline.engine.read(request)).toMatchObject({ status: "unavailable" });
  const stale = await fixture({ rotateAtFence: true });
  expect(await stale.engine.read({ action: "source", path: index })).toMatchObject({
    status: "stale",
    stage: "recheck",
  });
  const changed = await fixture();
  await changed.put("docs/agents/added.md", "# New untracked guidance");
  expect(await changed.engine.read(request)).toMatchObject({
    status: "stale",
    reason: "indexed-corpus-changed",
  });
});

it("invalid paths, actions, bounds and grants never acquire a graph reader", async () => {
  const { engine, ports } = await fixture();
  for (const request of [
    { action: "rebuild" },
    { action: "source", path: "../private.md" },
    { action: "source", path: "/docs/agents/a.md" },
    { action: "source", path: "docs/agents/old.bak.md" },
    { action: "search", query: "valid", limit: 100 },
    { action: "search", query: "valid", cypher: "MATCH" },
  ])
    expect(await engine.read(request)).toMatchObject({ status: "refused" });
  expect(
    await engine.read({ action: "search", mode: "semantic", query: "handoff paperwork" })
  ).toMatchObject({ status: "unavailable", reason: "semantic-disabled" });
  expect(ports.reader).not.toHaveBeenCalled();
});

function modelFixture(reply: string, sideEffect?: () => void) {
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const model: Model<Api> = {
    ...PI_MODEL_ASSIST_TARGET,
    id: "fixture",
    name: "Fixture",
    input: ["text"],
    reasoning: false,
    contextWindow: 16000,
    maxTokens: 500,
    cost: usage,
  };
  const streamSimple = vi.fn<PiModelRuntime["streamSimple"]>(() => {
    sideEffect?.();
    const stream = createAssistantMessageEventStream();
    stream.push({
      type: "done",
      reason: "stop",
      message: {
        role: "assistant",
        ...PI_MODEL_ASSIST_TARGET,
        model: model.id,
        content: [{ type: "text", text: reply }],
        stopReason: "stop",
        timestamp: 0,
        usage: { ...usage, totalTokens: 0, cost: { ...usage, total: 0 } },
      },
    });
    return stream;
  });
  const authorize = vi.fn<RouteSemanticHost["authorize"]>((scope) => ({
    requestDigest: scope.requestDigest,
    provider: model.provider,
    modelId: model.id,
    expiresAt: Date.now() + 1000,
    dataClass: "synthetic",
  }));
  const host: RouteSemanticHost = {
    runtime: { getPhysicalModel: () => model, streamSimple },
    authorize,
  };
  return { host, authorize, streamSimple };
}
const taskSearch = { action: "search", query: "What handoff paperwork is needed?" };
it("runs real model-assist reranking over checked bounded candidates and distinguishes lexical, refusal, and abstention", async () => {
  const { engine } = await fixture();
  const { host, authorize, streamSimple } = modelFixture('["s2"]');
  expect(discovery(await engine.read(taskSearch)).hits).toMatchObject([
    { locator: { path: calendar }, reason: "lexical match" },
  ]);
  const request = { ...taskSearch, mode: "semantic" };
  expect(
    await engine.read(request, { semantic: { ...host, authorize: () => undefined } })
  ).toMatchObject({ status: "refused", reason: "grant-denied" });
  expect(streamSimple).not.toHaveBeenCalled();
  const result = discovery(await engine.read(request, { semantic: host }));
  expect(result).toMatchObject({
    mode: "semantic",
    model: "openai-codex/fixture",
    hits: [{ reason: "model-ranked candidate", locator: { path: policy } }],
  });
  expect(authorize).toHaveBeenCalledWith(
    objectContaining({ operation: "rerank" }),
    objectContaining({
      query: taskSearch.query,
      excerpts: [
        objectContaining({ text: stringContaining("Meeting schedules") }),
        objectContaining({ text: stringContaining("broken seal") }),
      ],
    })
  );
  const context = streamSimple.mock.calls[0]?.[1];
  if (!context) throw new Error("model never called");
  const payload = JSON.stringify(context);
  expect(payload).not.toMatch(/TRIGGERED_ONLY_MARKER|docs\/agents\/|END/);
  expect(context.tools).toBeUndefined();
  expect(await engine.read(request, { semantic: modelFixture("[]").host })).toMatchObject({
    status: "no-match",
    mode: "semantic",
  });
});

it("does not return model leads evaluated across a generation rotation", async () => {
  const { engine, rotate } = await fixture();
  const { host } = modelFixture('["s2"]', rotate);
  expect(await engine.read({ ...taskSearch, mode: "semantic" }, { semantic: host })).toMatchObject({
    status: "stale",
  });
});

it("does not return bytes if an unrelated untracked file appears during graph evidence loading", async () => {
  const f = await fixture();
  const reader = f.ports.reader(f.corpus.worktreeId);
  const getItem = reader.getItem;
  const route = createKnowledgeBaseRoute(f.root, {
    reader: () => ({
      ...reader,
      async getItem(selection, id, signal) {
        const row = await getItem(selection, id, signal);
        if (row?.kind === "document" && row.path === policy)
          await f.put("docs/agents/late-add.md", "# An overlapping scope\n");
        return row;
      },
    }),
  });
  const result = await route.read({ action: "source", path: policy });
  expect(result).toMatchObject({ status: "stale", stage: "recheck" });
  expect(result).not.toHaveProperty("text");
});
