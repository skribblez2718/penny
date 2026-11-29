import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { createAssistantMessageEventStream, type Api, type Model } from "@earendil-works/pi-ai";
import { afterEach, expect, it, vi } from "vitest";
import { captureCorpus } from "../src/corpus.js";
import { PI_MODEL_ASSIST_TARGET, type PiModelRuntime } from "../src/model-assist.js";
import { Neo4jError } from "../src/neo4j.js";
import {
  buildProjection,
  projectionMetadataId,
  readProjectionMetadata,
} from "../src/projection.js";
import { projectionCompanion } from "../src/projection-metadata.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { QWEN_MODEL_ID, QWEN_TARGET } from "../src/qwen-rerank.js";
import { ROUTE_MAX_CANDIDATES } from "../src/route-contract.js";
import {
  createKnowledgeBaseRoute,
  type RouteDenseSeedPort,
  type RouteDenseSeedRequest,
  type RouteDenseSeedResult,
  type RouteReader,
  type RouteResult,
  type RouteSemanticHost,
} from "../src/route.js";

const qwenRequest = vi.hoisted(() => vi.fn());
vi.mock("node:http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:http")>();
  return { ...actual, default: { ...actual, request: qwenRequest } };
});

// Vitest v2 types asymmetric matcher factories as `any`. Only use their opaque
// results as matchers, not as fixture or production values.
const objectContaining = (value: Record<string, unknown>): unknown =>
  expect.objectContaining(value);
const stringContaining = (value: string): unknown => expect.stringContaining(value);
const stringMatching = (value: RegExp): unknown => expect.stringMatching(value);
const stringValue = (): unknown => expect.any(String);

const index = "docs/agents/AGENTS.md";
const policy = "docs/agents/register.md";
const exception = "docs/agents/security/exception.md";
const protocol = "docs/penny/fixture.md";
const calendar = "docs/agents/calendar.md";
const longPath = "docs/agents/long.md";
const tailA = "docs/agents/long-multibyte.md";
const tailB = "docs/agents/long-plain.md";
const longQuote = "🧪\r\né\né\n";
const protocolMarker = "TRIGGERED_ONLY_MARKER";
const original = "\uFEFF" + "a".repeat(8187) + "🧪\r\n" + "é\n".repeat(1250) + "END\r\n";
const indexText =
  "# Routing\r\n\r\n- [Register](register.md#custody-register): MUST READ FOR transfers — retain exceptions.\r\n- [Fixture](../penny/fixture.md): READ WHEN the actual trigger fires — routing only.\r\n- [Long](long.md): MUST READ FOR transfers — read all.\r\n- [Missing](not-here.md): READ WHEN needed — unresolved route.\r\n";
const policyText =
  "# Custody Register\r\nLog the seal number. A broken seal uses a different form.\r\n\r\n- [Exception](security/exception.md): MUST READ FOR damaged seals — record the discrepancy.\r\n- [Calendar](calendar.md): CONSULT WHEN arranging pickup — schedules only.\r\n";
const roots: string[] = [];
async function fixture({
  rotateAtFence = false,
  missingManifest = false,
  missingReferenceSupport = false,
  unavailable = false,
  withLongSpan = false,
  withEnrichment = true,
  extraDocuments = [],
  semanticPaths = [calendar, policy, protocol, longPath],
}: {
  rotateAtFence?: boolean;
  missingManifest?: boolean;
  missingReferenceSupport?: boolean;
  unavailable?: boolean;
  withLongSpan?: boolean;
  withEnrichment?: boolean;
  extraDocuments?: [string, string][];
  semanticPaths?: string[];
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
    [protocol, `# Protocol\n${protocolMarker}\n${"x".repeat(1500)}`],
    [longPath, original],
    [tailA, `# Multibyte\n${"é".repeat(850)}`],
    [tailB, `# Plain\n${"y".repeat(1500)}`],
    ...extraDocuments,
  ])
    await put(path, text);
  const corpus = await captureCorpus(root);
  const baseline = buildProvenanceGraph(corpus.documents);
  function proposal(kind: "entity" | "span", path: string, quote: string) {
    const doc = baseline.documents.find((d) => d.path === path);
    if (!doc || !doc.text.includes(quote)) throw new Error("missing fixture quote");
    const start = doc.text.indexOf(quote);
    return {
      kind,
      evidence: { path, digest: doc.digest, start, end: start + quote.length, quote },
    };
  }
  const projected = buildProjection(
    corpus,
    withEnrichment
      ? {
          modelId: "fixture",
          approvedModelIds: ["fixture"],
          snapshotDigest: baseline.snapshotDigest,
          maxItems: 10,
          maxBytes: 2048,
          proposalsJson: JSON.stringify([
            proposal("entity", policy, "Custody Register"),
            ...(withLongSpan
              ? [proposal("span", longPath, longQuote), proposal("span", protocol, protocolMarker)]
              : []),
          ]),
        }
      : undefined
  );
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
  const manifest = readProjectionMetadata(
    items.find(({ id }) => id === "kb-meta:manifest") ?? null
  );
  if (manifest?.kind !== "manifest") throw new Error("Missing fixture manifest");
  const locate = (path: string) => {
    const section = baseline.sections.find((s) => s.locator.path === path);
    if (!section) throw new Error("Missing fixture candidate");
    return section.id;
  };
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
    neighbors: vi.fn<RouteReader["neighbors"]>(async (selection, id, request) => {
      check(selection);
      return edges((e) => e.from === id || e.to === id, request.limit, request.after);
    }),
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
      return {
        items: semantic
          ? semanticPaths.map((path, i) => ({ id: locate(path), score: i === 0 ? 5 : 0 }))
          : [{ id: locate(calendar), score: 5 }],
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
    reader,
    ordered,
    locate,
    manifest,
    rotate: () => {
      head = randomUUID();
    },
  };
}

afterEach(async () => {
  qwenRequest.mockReset();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
function discovery(result: RouteResult) {
  if (
    !("freshness" in result) ||
    result.freshness !== "verified-current" ||
    result.status === "source"
  )
    throw new Error(JSON.stringify(result));
  return result;
}
function source(result: RouteResult) {
  if (result.status !== "source") throw new Error(JSON.stringify(result));
  return result;
}

it("resolves qualified authored routes, fragment-target backlinks, exact entities, and a multihop lead", async () => {
  const { engine, required, manifest } = await fixture();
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
  expect(literal.indexEnrichment).toEqual(manifest.semantic);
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
  const outgoing = discovery(await engine.read({ action: "lookup", by: "path", value: policy }));
  const companion = outgoing.relationships?.find(
    (rel) => "authored" in rel && rel.authored?.modality === "required"
  );
  if (!companion || !("authored" in companion) || companion.target.status !== "resolved")
    throw new Error("Missing required companion");
  expect(companion.authored).toMatchObject({
    scope: "damaged seals",
    applicability: "not-evaluated",
  });
  const path = companion.target.locator.path;
  expect(path).toBe(exception);
  expect(source(await engine.read({ action: "source", path })).text).toContain(
    "Tender the incident form."
  );
  expect(
    discovery(await engine.read({ action: "lookup", by: "backlinks", value: path })).relationships
  ).toContainEqual(companion);
  expect(outgoing.relationships).toContainEqual(
    objectContaining({
      authored: objectContaining({ modality: "optional" }),
      target: objectContaining({ locator: objectContaining({ path: calendar }) }),
    })
  );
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
});

it("finds only current file leads and originals while the graph lags", async () => {
  const { root, put, engine } = await fixture();
  const added = "docs/agents/added.md";
  const moved = "docs/agents/moved.md";
  const body = "# New\nA body-only keyword: oriole.\n";
  const digest = createHash("sha256").update(body).digest("hex");
  await put(added, body);
  await rename(join(root, policy), join(root, moved));
  await rm(join(root, calendar));
  const path = await engine.read({ action: "lookup", by: "path", value: added });
  expect(path).toMatchObject({
    freshness: "working-copy",
    status: "working-path",
    path: added,
    digest,
  });
  expect(path).not.toHaveProperty("identity");
  expect(path).not.toHaveProperty("relationships");
  const find = (query: string) => engine.read({ action: "search", query, mode: "lexical" });
  expect(await find("oriole")).toMatchObject({
    freshness: "working-copy",
    status: "working-search",
    hits: [{ path: added, digest }],
    truncated: false,
  });
  expect(await find("seal")).toMatchObject({ hits: [objectContaining({ path: moved })] });
  expect(await find("schedules")).toMatchObject({
    status: "working-search",
    hits: [objectContaining({ path: moved })],
  });
  for (const old of [policy, calendar])
    expect(await engine.read({ action: "source", path: old })).toMatchObject({ status: "missing" });
  expect(await engine.read({ action: "source", path: added })).toMatchObject({
    status: "working-source",
    digest,
    text: body,
  });
  expect(await engine.read({ action: "source", path: index })).toMatchObject({
    status: "working-source",
    text: indexText,
  });
});

it("binds working pages to the file, digest and session, not unrelated edits", async () => {
  const { root, ports, put, engine } = await fixture();
  const readLong = { action: "source", path: longPath };
  const graphPage = source(await engine.read(readLong));
  if (!graphPage.next) throw new Error("expected a graph continuation");
  await put(policy, "new register");
  expect(await engine.read(graphPage.next)).toMatchObject({ status: "stale" });
  const page = await engine.read(readLong);
  if (page.status !== "working-source" || !page.next)
    throw new Error("expected a working continuation");
  expect(page.byteEnd).toBe(8190);
  await put(policy, original); // same bytes as longPath, wrong selector
  expect(await engine.read({ ...page.next, path: policy })).toMatchObject({ status: "refused" });
  expect(await createKnowledgeBaseRoute(root, ports).read(page.next)).toMatchObject({
    status: "refused",
  });
  const last = await engine.read(page.next);
  if (last.status !== "working-source") throw new Error("expected final page");
  expect(last.complete).toBe(true);
  expect(Buffer.from(page.text + last.text)).toEqual(Buffer.from(original));
  await put(longPath, original + "!");
  expect(await engine.read(page.next)).toMatchObject({ status: "stale" });
  await put(longPath, original);
  await put(policy, policyText);
  expect(await engine.read(page.next)).toMatchObject({ status: "stale" });
});

it("does not substitute working files for protocol, graph or semantic evidence", async () => {
  const { engine, put, required, reader, locate } = await fixture();
  await put(policy, "new");
  const allow = vi.fn(() => true);
  const protectedRead = await engine.read(
    { action: "source", path: protocol },
    { allowProtocolSource: allow }
  );
  expect(protectedRead).toMatchObject({ status: "refused" });
  expect(JSON.stringify(protectedRead)).not.toContain(protocolMarker);
  expect(allow).not.toHaveBeenCalled();
  // This term occurs only in the protected protocol, unlike the common word "only".
  expect(await engine.read({ action: "search", query: "triggered" })).toMatchObject({
    status: "working-search",
    hits: [],
  });
  for (const [by, value] of [
    ["backlinks", index],
    ["section", locate(index)],
    ["entity", "Custody Register"],
    ["reference", required.id],
  ]) {
    expect(await engine.read({ action: "lookup", by, value })).toMatchObject({ status: "stale" });
  }
  const { host, authorize } = qwenHost();
  expect(
    await engine.read({ action: "search", mode: "semantic", query: "new" }, { semantic: host })
  ).toMatchObject({ status: "stale", stage: "semantic" });
  expect(authorize).not.toHaveBeenCalled();
  expect(qwenRequest).not.toHaveBeenCalled();
  expect(reader.neighbors).not.toHaveBeenCalled();
});

it("withholds working bytes on an invalid manifest or movement before delivery", async () => {
  const bad = await fixture({ missingManifest: true });
  await bad.put(policy, "edited");
  expect(await bad.engine.read({ action: "source", path: policy })).toMatchObject({
    status: "incomplete",
    reason: "manifest-unverified",
  });
  const f = await fixture();
  await f.put(policy, "edited");
  const getItem = f.reader.getItem.bind(f.reader);
  vi.spyOn(f.reader, "getItem").mockImplementationOnce(async (...args) => {
    await f.put(policy, "changed during verification");
    return getItem(...args);
  });
  expect(await f.engine.read({ action: "source", path: policy })).toMatchObject({
    status: "stale",
    stage: "recheck",
  });
  const rotated = await fixture({ rotateAtFence: true });
  await rotated.put(policy, "edited");
  expect(await rotated.engine.read({ action: "source", path: policy })).toMatchObject({
    status: "stale",
    stage: "recheck",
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
  const { engine } = await fixture({ withLongSpan: true });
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

function qwenHost() {
  const authorize = vi.fn<RouteSemanticHost["authorize"]>((scope) => ({
    requestDigest: scope.requestDigest,
    provider: QWEN_TARGET.provider,
    modelId: QWEN_MODEL_ID,
    expiresAt: Date.now() + 30_000,
    dataClass: "synthetic",
  }));
  const host = { kind: "qwen", modelAvailable: () => true, authorize } satisfies RouteSemanticHost;
  return { host, authorize };
}

function qwenReply(yes: number, no: number) {
  const distribution = [
    { token: "yes", logprob: yes },
    { token: "no", logprob: no },
  ];
  const emitted = yes > no ? distribution[0] : distribution[1];
  return {
    model: QWEN_MODEL_ID,
    done: true,
    response: emitted?.token,
    logprobs: [{ ...emitted, top_logprobs: distribution }],
  };
}

function qwenWire(...replies: unknown[]) {
  const passages: string[] = [];
  qwenRequest.mockImplementation(
    (_url: string, _options: unknown, receive: (response: PassThrough) => void) =>
      Object.assign(new EventEmitter(), {
        end(body: string) {
          const payload: unknown = JSON.parse(body);
          if (
            !payload ||
            typeof payload !== "object" ||
            !("prompt" in payload) ||
            typeof payload.prompt !== "string"
          )
            throw new Error("Missing Qwen prompt");
          const passage = /<Document>: ([\s\S]*)<\|im_end\|>\n<\|im_start\|>assistant/u.exec(
            payload.prompt
          )?.[1];
          if (passage === undefined) throw new Error("Missing Qwen passage");
          const reply = replies[passages.length];
          passages.push(passage);
          queueMicrotask(() => {
            const response = Object.assign(new PassThrough(), {
              statusCode: 200,
              headers: { "content-type": "application/json" },
              complete: true,
            });
            receive(response);
            response.end(JSON.stringify(reply));
          });
        },
      })
  );
  return passages;
}

const semanticSearch = { ...taskSearch, mode: "semantic" };

it("Qwen scores the exact published excerpt under its section ID and reorders without dropping negative pairs or the stable unscored tail", async () => {
  const f = await fixture({
    withLongSpan: true,
    semanticPaths: [tailA, calendar, protocol, longPath, tailB, policy],
  });
  const { host, authorize } = qwenHost();
  const passages = qwenWire(qwenReply(-4, -0.1), qwenReply(-0.1, -5), qwenReply(-0.1, -2));
  const result = discovery(
    await f.engine.read({ ...semanticSearch, limit: 5 }, { semantic: host })
  );
  expect(result).toMatchObject({
    mode: "semantic",
    model: `ollama/${QWEN_MODEL_ID}`,
    indexEnrichment: f.manifest.semantic,
    candidateProvenance: { basis: "lexical-seeded-qwen", eligibleUnion: 5, selectedCount: 5 },
    semanticCoverage: { retrieved: 6, evaluated: 3, positivePairs: 2, excerptPairs: 1 },
  });
  const hits = result.hits ?? [];
  expect(hits.map(({ locator, reason }) => [locator.path, reason])).toEqual([
    [longPath, "model-ranked candidate"],
    [policy, "model-ranked candidate"],
    [calendar, "model-ranked candidate"],
    [tailA, "unscored candidate"],
    [tailB, "unscored candidate"],
  ]);
  expect(hits.every((hit) => !("score" in hit))).toBe(true);
  const [longHit, policyHit, calendarHit] = hits;
  const start = original.indexOf(longQuote);
  const byteStart = Buffer.byteLength(original.slice(0, start));
  if (!longHit || !policyHit || !calendarHit) throw new Error("Missing scored hits");
  const { digest } = longHit.locator;
  const locator = {
    path: longPath,
    digest,
    start,
    end: start + longQuote.length,
    startLine: 1,
    endLine: 3,
    byteStart,
    byteEnd: byteStart + Buffer.byteLength(longQuote),
  };
  expect(longHit.locator).toMatchObject({ start: 0, end: original.length });
  expect(longHit.scoredExcerptLocator).toEqual(locator);
  expect(hits.slice(1).every((hit) => !("scoredExcerptLocator" in hit))).toBe(true);
  const calendarText = "# Handoff paperwork\nMeeting schedules.\n";
  expect(authorize).toHaveBeenCalledTimes(1);
  expect(authorize).toHaveBeenCalledWith(
    objectContaining({ candidateIds: [calendarHit.id, longHit.id, policyHit.id] }),
    {
      query: taskSearch.query,
      corpus: result.identity.corpus,
      generationId: result.identity.generationId,
      excerpts: [
        { id: calendarHit.id, text: calendarText, locator: calendarHit.locator },
        { id: longHit.id, text: longQuote, locator },
        { id: policyHit.id, text: policyText, locator: policyHit.locator },
      ],
    }
  );
  expect(passages).toEqual([calendarText, longQuote, policyText]);
  const gatedId = f.ordered.find(
    ({ kind, from }) => kind === "model-span" && from !== longHit.id
  )?.from;
  if (!gatedId) throw new Error("Missing gated span fixture");
  expect(f.reader.neighbors).not.toHaveBeenCalledWith(
    objectContaining({ headId: result.identity.generationId }),
    gatedId,
    expect.anything(),
    expect.anything()
  );
  expect(JSON.stringify(result)).not.toContain(protocolMarker);
});

it("Qwen retains oversized candidates without spans only after scored hits and within the display limit", async () => {
  const f = await fixture({ semanticPaths: [tailA, longPath, protocol, calendar] });
  const { host } = qwenHost();
  const passages = qwenWire(qwenReply(-5, -0.1));
  const result = discovery(
    await f.engine.read({ ...semanticSearch, limit: 2 }, { semantic: host })
  );
  expect(result).toMatchObject({
    status: "partial",
    semanticCoverage: { retrieved: 4, evaluated: 1, positivePairs: 0, excerptPairs: 0 },
    hits: [
      { locator: { path: calendar }, reason: "model-ranked candidate" },
      { locator: { path: tailA }, reason: "unscored candidate" },
    ],
  });
  expect(result.hits?.[1]).not.toHaveProperty("score");
  expect(passages).toEqual(["# Handoff paperwork\nMeeting schedules.\n"]);
});

it("Qwen has no semantic result or gated fallback when nothing is eligible", async () => {
  const { engine } = await fixture({ semanticPaths: [protocol, longPath] });
  const { host, authorize } = qwenHost();
  const result = await engine.read(semanticSearch, { semantic: host });
  expect(result).toMatchObject({
    status: "unavailable",
    stage: "semantic",
    reason: "no-eligible-excerpts",
  });
  expect(result).not.toHaveProperty("hits");
  expect(authorize).not.toHaveBeenCalled();
  expect(qwenRequest).not.toHaveBeenCalled();
});

it("Qwen shows the selected span for approval but never sends or falls back after denial", async () => {
  const f = await fixture({ withLongSpan: true, semanticPaths: [longPath, protocol, calendar] });
  const { host, authorize } = qwenHost();
  authorize.mockReturnValue(undefined);
  const result = await f.engine.read(semanticSearch, { semantic: host });
  expect(result).toMatchObject({ status: "refused", stage: "semantic", reason: "grant-denied" });
  expect(result).not.toHaveProperty("hits");
  expect(authorize.mock.calls[0]?.[1].excerpts.map(({ text }) => text)).toEqual([
    longQuote,
    "# Handoff paperwork\nMeeting schedules.\n",
  ]);
  expect(f.reader.neighbors).toHaveBeenCalledTimes(1);
  expect(f.reader.neighbors).toHaveBeenCalledWith(
    objectContaining({ mode: "current" }),
    authorize.mock.calls[0]?.[1].excerpts[0]?.id,
    { limit: 8 },
    expect.anything()
  );
  expect(qwenRequest).not.toHaveBeenCalled();
});

it("Qwen withholds both ranks and unscored candidates if a pair fails", async () => {
  const { engine } = await fixture({
    withLongSpan: true,
    semanticPaths: [calendar, longPath, tailA],
  });
  const { host } = qwenHost();
  qwenWire(qwenReply(-0.1, -2), { done: false });
  const result = await engine.read(semanticSearch, { semantic: host });
  expect(result).toMatchObject({
    status: "incomplete",
    stage: "semantic",
    reason: "invalid-response",
  });
  expect(result).not.toHaveProperty("hits");
  expect(qwenRequest).toHaveBeenCalledTimes(2);
});

it("Qwen rejects a span companion whose locator points to different captured bytes", async () => {
  const f = await fixture({ withLongSpan: true, semanticPaths: [calendar, longPath] });
  const { host, authorize } = qwenHost();
  const route = createKnowledgeBaseRoute(f.root, {
    reader: () => ({
      ...f.reader,
      async getItem(selection, id, signal) {
        const row = await f.reader.getItem(selection, id, signal);
        const meta = readProjectionMetadata(row);
        if (meta?.kind !== "model-span") return row;
        const locator = {
          ...meta.evidence.locator,
          start: 1,
          end: 2,
          startLine: 1,
          endLine: 1,
          byteStart: 3,
          byteEnd: 4,
        };
        return projectionCompanion({ ...meta, evidence: { ...meta.evidence, locator } });
      },
    }),
  });
  expect(await route.read(semanticSearch, { semantic: host })).toMatchObject({
    status: "incomplete",
    stage: "semantic",
    reason: "unverified-graph-evidence",
  });
  expect(authorize).not.toHaveBeenCalled();
  expect(qwenRequest).not.toHaveBeenCalled();
});

it("Qwen cannot dispatch a selected span after the approved head rotates", async () => {
  const { engine, rotate } = await fixture({ withLongSpan: true, semanticPaths: [longPath] });
  const { host } = qwenHost();
  const result = await engine.read(semanticSearch, {
    semantic: {
      ...host,
      authorize(scope, disclosure) {
        rotate();
        return host.authorize(scope, disclosure);
      },
    },
  });
  expect(result).toMatchObject({ status: "stale", stage: "recheck" });
  expect(qwenRequest).not.toHaveBeenCalled();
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

it("serves overlapping calls and independent sessions on the same corpus without mixing authority", async () => {
  const f = await fixture();
  const sessions = Array.from({ length: 4 }, () => createKnowledgeBaseRoute(f.root, f.ports));
  const requests = await Promise.all(
    sessions.flatMap((session) =>
      Array.from({ length: 6 }, (_, i) =>
        session.read({ action: "source", path: i === 5 ? protocol : policy })
      )
    )
  );
  for (const [i, result] of requests.entries()) {
    if (i % 6 === 5)
      expect(result).toMatchObject({ status: "refused", reason: "trusted-trigger-not-verified" });
    else expect(result).toMatchObject({ status: "source", complete: true, text: policyText });
  }
});

it("does not hydrate undisplayed lexical candidates, but reports the truncated page", async () => {
  const f = await fixture();
  const raw = f.ports.reader(f.corpus.worktreeId);
  const getItem = vi.fn(raw.getItem);
  const omitted = "section:" + "e".repeat(64);
  const engine = createKnowledgeBaseRoute(f.root, {
    reader: () => ({
      ...raw,
      getItem,
      async candidates(selection, terms, semantic, signal) {
        const top = await raw.candidates(selection, terms, semantic, signal);
        return { items: [...top.items, { id: omitted, score: 1 }], nextAfter: null };
      },
    }),
  });
  expect(await engine.read({ action: "search", query: "handoff", limit: 1 })).toMatchObject({
    status: "partial",
    hits: [{ score: 5 }],
  });
  expect(getItem.mock.calls.some(([, id]) => id === omitted)).toBe(false);
});

it("bounds outstanding reads, isolates cancellation and admits new calls after a burst", async () => {
  const { engine } = await fixture();
  const request = { action: "source", path: policy };
  const controller = new AbortController();
  const first = engine.read(request, { signal: controller.signal });
  const rest = Array.from({ length: 15 }, () => engine.read(request));
  const overflow = engine.read(request);
  controller.abort();
  expect(await first).toMatchObject({ status: "interrupted" });
  expect(await overflow).toMatchObject({ status: "unavailable", reason: "busy" });
  for (const r of await Promise.all(rest))
    expect(r).toMatchObject({ status: "source", text: policyText });
  expect(await engine.read(request)).toMatchObject({ status: "source", text: policyText });
});

it("keeps model-approval requests exclusive without blocking independent source reads", async () => {
  const { engine } = await fixture();
  const { host, streamSimple } = modelFixture("[]");
  const request = { ...taskSearch, mode: "semantic" };
  const first = engine.read(request, { semantic: host });
  const second = engine.read(request, { semantic: host });
  const permitted = engine.read({ action: "source", path: policy });
  expect(await second).toMatchObject({ status: "unavailable", stage: "semantic", reason: "busy" });
  expect(await permitted).toMatchObject({ status: "source", text: policyText });
  expect(await first).toMatchObject({ status: "no-match" });
  expect(streamSimple).toHaveBeenCalledTimes(1);
});

const encoder = { id: "fixture/dense-v1", fingerprint: "a".repeat(64) };
function denseReply(request: RouteDenseSeedRequest, ids: readonly string[]) {
  const { corpus, generationId, indexIdentity } = request;
  return {
    status: "ok" as const,
    corpus,
    generationId,
    indexIdentity,
    encoder,
    candidates: ids.map((id, i) => ({ id, cosine: 1 - i / ROUTE_MAX_CANDIDATES })),
    truncated: false,
  } satisfies RouteDenseSeedResult;
}

function denseRoute(
  f: Awaited<ReturnType<typeof fixture>>,
  respond: (request: RouteDenseSeedRequest) => unknown,
  reader = f.reader,
  timeoutMs = 1000
) {
  const search = vi.fn<RouteDenseSeedPort["search"]>(async (request) => respond(request));
  const engine = createKnowledgeBaseRoute(f.root, {
    reader: () => reader,
    denseSeeds: { encoder, timeoutMs, search },
  });
  return { engine, search };
}

it("recovers an original outside lexical top eight and Qwen preserves the bounded fused pool", async () => {
  const decoys = Array.from({ length: ROUTE_MAX_CANDIDATES + 1 }, (_, i) => ({
    path: `docs/agents/decoy-${i}.md`,
    text: `# Decoy ${i}\nHandoff paperwork for room reservations.\n`,
  }));
  const f = await fixture({ extraDocuments: decoys.map(({ path, text }) => [path, text]) });
  const lexicalOrder = decoys.map((doc) => ({ ...doc, id: f.locate(doc.path) }));
  // Equal lexical term scores are ordered by ID, as in the production reader.
  lexicalOrder.sort((a, b) => (a.id < b.id ? -1 : 1));
  const [a, b, overlap, d, e, g, , last] = lexicalOrder;
  const candidates = vi.fn<RouteReader["candidates"]>(async () => ({
    items: lexicalOrder.slice(0, ROUTE_MAX_CANDIDATES).map(({ id }) => ({ id, score: 2 })),
    nextAfter: last.id,
  }));
  const policyId = f.locate(policy);
  const exceptionId = f.locate(exception);
  const protocolId = f.locate(protocol);
  const { engine, search } = denseRoute(
    f,
    (request) => denseReply(request, [protocolId, policyId, overlap.id, exceptionId]),
    { ...f.reader, candidates }
  );
  const lexical = discovery(await engine.read({ ...taskSearch, mode: "lexical", limit: 8 }));
  expect(lexical.hits?.map(({ id }) => id)).toEqual(lexicalOrder.slice(0, 8).map(({ id }) => id));
  expect(lexical.hits?.map(({ id }) => id)).not.toContain(policyId);
  expect(search).not.toHaveBeenCalled();

  const { host, authorize } = qwenHost();
  const passages = qwenWire(
    ...Array.from({ length: 8 }, (_, i) => (i === 2 ? qwenReply(-0.1, -5) : qwenReply(-4, -0.1)))
  );
  const result = discovery(await engine.read({ ...semanticSearch, limit: 8 }, { semantic: host }));
  const ranked = [policyId, overlap.id, a.id, b.id, exceptionId, d.id, e.id, g.id];
  expect(result.hits?.map(({ id }) => id)).toEqual(ranked);
  expect(result).toMatchObject({
    status: "partial",
    indexEnrichment: f.manifest.semantic,
    model: `ollama/${QWEN_MODEL_ID}`,
    candidateLimitReached: true,
    semanticCoverage: { retrieved: 11, evaluated: 8, positivePairs: 1, excerptPairs: 0 },
  });
  expect(result.candidateProvenance).toEqual({
    basis: "hybrid-rrf-qwen",
    lexical: { retrieved: 8, eligible: 8, truncated: true },
    dense: { retrieved: 4, eligible: 3, truncated: false, encoder },
    eligibleUnion: 10,
    selectedCount: 8,
    ranks: [
      { id: overlap.id, lexicalRank: 3, denseRank: 2 },
      { id: a.id, lexicalRank: 1 },
      { id: policyId, denseRank: 1 },
      { id: b.id, lexicalRank: 2 },
      { id: exceptionId, denseRank: 3 },
      { id: d.id, lexicalRank: 4 },
      { id: e.id, lexicalRank: 5 },
      { id: g.id, lexicalRank: 6 },
    ],
  });
  expect(candidates.mock.calls.map(([, , includeZero]) => includeZero)).toEqual([false, false]);
  expect(search).toHaveBeenCalledTimes(1);
  const forwarded = search.mock.calls[0]?.[0];
  expect(forwarded?.signal).toBeInstanceOf(AbortSignal);
  expect(forwarded).toEqual({
    query: taskSearch.query,
    ...result.identity,
    signal: forwarded?.signal,
  });
  expect(authorize.mock.calls[0]?.[0].candidateIds).toEqual([
    overlap.id,
    a.id,
    policyId,
    b.id,
    exceptionId,
    d.id,
    e.id,
    g.id,
  ]);
  expect(passages).toEqual([
    overlap.text,
    a.text,
    policyText,
    b.text,
    "# Exception\nTender the incident form.\n",
    d.text,
    e.text,
    g.text,
  ]);
  expect(JSON.stringify(result)).not.toContain(protocolId);
});

it("keeps dense seeding out of direct, source, default/explicit lexical, SDK chat, and unavailable Qwen reads", async () => {
  const f = await fixture({ withEnrichment: false });
  const { engine, search } = denseRoute(f, () => ({ status: "unavailable" }));
  const { host: qwen, authorize } = qwenHost();
  for (const [request, mode, status] of [
    [{ action: "lookup", by: "section", value: f.locate(policy) }, "direct", "ok"],
    [{ action: "lookup", by: "section", value: `section:${"b".repeat(64)}` }, "direct", "no-match"],
    [taskSearch, "lexical", "ok"],
    [{ ...taskSearch, mode: "lexical" }, "lexical", "ok"],
  ]) {
    const result = discovery(
      await engine.read(request, mode === "direct" ? {} : { semantic: qwen })
    );
    expect(result).toMatchObject({ mode, status, indexEnrichment: null });
    expect(result).not.toHaveProperty("candidateProvenance");
    expect(result).not.toHaveProperty("model");
  }
  expect(await engine.read({ action: "source", path: policy }, { semantic: qwen })).toMatchObject({
    status: "source",
    text: policyText,
  });
  const chat = modelFixture("[]");
  expect(await engine.read(semanticSearch, { semantic: chat.host })).toMatchObject({
    status: "no-match",
    mode: "semantic",
    indexEnrichment: null,
    candidateProvenance: { basis: "lexical-seeded-sdk-chat" },
  });
  expect(chat.streamSimple).toHaveBeenCalledTimes(1);
  expect(
    await engine.read(semanticSearch, { semantic: { ...qwen, modelAvailable: () => false } })
  ).toMatchObject({ status: "unavailable", reason: "exact-model-unavailable" });
  expect(search).not.toHaveBeenCalled();
  expect(authorize).not.toHaveBeenCalled();
  expect(qwenRequest).not.toHaveBeenCalled();
});

it("rejects malformed lexical seed ranks before disclosing the query to a dense binding", async () => {
  const f = await fixture();
  const { host, authorize } = qwenHost();
  const items = [
    { id: f.locate(calendar), score: 5 },
    { id: f.locate(policy), score: 1 },
  ];
  for (const page of [
    { items: items.toReversed(), nextAfter: null },
    { items: [items[0], items[0]], nextAfter: null },
    { items: [items[0], { ...items[1], score: 0 }], nextAfter: null },
    { items: [items[0], { ...items[1], score: Infinity }], nextAfter: null },
    { items, nextAfter: items[1].id },
  ]) {
    const { engine, search } = denseRoute(f, (request) => denseReply(request, []), {
      ...f.reader,
      async candidates() {
        return page;
      },
    });
    expect(await engine.read(semanticSearch, { semantic: host })).toMatchObject({
      status: "incomplete",
      stage: "graph",
      reason: "unverified-graph-evidence",
    });
    expect(search).not.toHaveBeenCalled();
  }
  expect(authorize).not.toHaveBeenCalled();
  expect(qwenRequest).not.toHaveBeenCalled();
});

it("rejects every wrong dense receipt identity, including the independently pinned encoder", async () => {
  const f = await fixture();
  const { host, authorize } = qwenHost();
  type Receipt = Extract<RouteDenseSeedResult, { status: "ok" }>;
  for (const replace of [
    () => ({ generationId: randomUUID() }),
    () => ({ indexIdentity: "b".repeat(64) }),
    ({ corpus }: Receipt) => ({ corpus: { ...corpus, worktreeId: "b".repeat(64) } }),
    ({ corpus }: Receipt) => ({ corpus: { ...corpus, revision: "b".repeat(64) } }),
    () => ({ encoder: { ...encoder, id: "fixture/other" } }),
    () => ({ encoder: { ...encoder, fingerprint: "b".repeat(64) } }),
  ]) {
    const { engine, search } = denseRoute(f, (request) => {
      const receipt = denseReply(request, [f.locate(policy)]);
      return { ...receipt, ...replace(receipt) };
    });
    expect(await engine.read(semanticSearch, { semantic: host })).toMatchObject({
      status: "stale",
      stage: "semantic",
      reason: "dense-seeds-binding-mismatch",
    });
    expect(search).toHaveBeenCalledTimes(1);
  }
  expect(authorize).not.toHaveBeenCalled();
  expect(qwenRequest).not.toHaveBeenCalled();
});

it("rejects malformed dense pages, even if other seeds could be reranked", async () => {
  const f = await fixture();
  const { host, authorize } = qwenHost();
  const id = f.locate(policy);
  const other = f.locate(calendar);
  for (const candidates of [
    [{ id, cosine: NaN }],
    [{ id, cosine: Infinity }],
    [{ id, cosine: 1.01 }],
    [
      { id, cosine: 0 },
      { id, cosine: 0.1 },
    ],
    [
      { id, cosine: 0 },
      { id, cosine: 0 },
    ],
    [
      { id, cosine: 0 },
      { id: other, cosine: -2 },
    ],
    [{ id: `${id}\n`, cosine: 0 }],
    [{ id, cosine: 0, text: "untrusted excerpt" }],
    Array.from({ length: 9 }, (_, n) => ({ id: `section:${String(n).repeat(64)}`, cosine: 0 })),
    new Array<unknown>(1),
  ]) {
    const { engine } = denseRoute(f, (request) => ({ ...denseReply(request, []), candidates }));
    expect(await engine.read(semanticSearch, { semantic: host })).toMatchObject({
      status: "incomplete",
      stage: "semantic",
      reason: "dense-seeds-invalid",
    });
  }
  const unknown = denseRoute(f, (request) => denseReply(request, [`section:${"c".repeat(64)}`]));
  expect(await unknown.engine.read(semanticSearch, { semantic: host })).toMatchObject({
    status: "incomplete",
    stage: "semantic",
    reason: "unverified-graph-evidence",
  });
  expect(authorize).not.toHaveBeenCalled();
  expect(qwenRequest).not.toHaveBeenCalled();
});

it.each(["before", "after"])("fences the actual head %s dense dispatch", async (when) => {
  const f = await fixture();
  const { host, authorize } = qwenHost();
  const { engine, search } = denseRoute(
    f,
    (request) => {
      if (when === "after") f.rotate();
      return denseReply(request, [f.locate(policy)]);
    },
    {
      ...f.reader,
      async candidates(...args) {
        const page = await f.reader.candidates(...args);
        if (when === "before") f.rotate();
        return page;
      },
    }
  );
  expect(await engine.read(semanticSearch, { semantic: host })).toMatchObject({
    status: "stale",
    stage: "recheck",
    reason: "corpus-or-graph-changed",
  });
  expect(search).toHaveBeenCalledTimes(when === "before" ? 0 : 1);
  expect(authorize).not.toHaveBeenCalled();
  expect(qwenRequest).not.toHaveBeenCalled();
});

it("does not fall back after host refusal, unavailability, cancellation, or Qwen decline", async () => {
  const f = await fixture();
  const { host, authorize } = qwenHost();
  const controller = new AbortController();
  for (const [respond, status, reason] of [
    [() => ({ status: "refused" }), "refused", "dense-seeds-refused"],
    [() => ({ status: "unavailable" }), "unavailable", "dense-seeds-unavailable"],
    [
      () => {
        throw new Error("private failure detail");
      },
      "unavailable",
      "dense-seeds-unavailable",
    ],
    [
      () => {
        controller.abort();
        return new Promise(() => {});
      },
      "interrupted",
      "cancelled",
    ],
  ] as const) {
    const { engine, search } = denseRoute(f, respond);
    const result = await engine.read(semanticSearch, { semantic: host, signal: controller.signal });
    expect(result).toMatchObject({ status, stage: "semantic", reason });
    expect(result).not.toHaveProperty("hits");
    expect(search).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain("private failure detail");
  }
  const hung = denseRoute(f, () => new Promise(() => {}), f.reader, 5);
  expect(await hung.engine.read(semanticSearch, { semantic: host })).toMatchObject({
    status: "unavailable",
    reason: "dense-seeds-deadline",
  });
  expect(hung.search.mock.calls[0]?.[0].signal.aborted).toBe(true);
  expect(authorize).not.toHaveBeenCalled();

  const dense = denseRoute(f, (request) => denseReply(request, [f.locate(policy)]));
  const decline = vi.fn(() => undefined);
  expect(
    await dense.engine.read(semanticSearch, { semantic: { ...host, authorize: decline } })
  ).toMatchObject({ status: "refused", reason: "grant-denied" });
  expect(decline).toHaveBeenCalledTimes(1);
  expect(qwenRequest).not.toHaveBeenCalled();
});
