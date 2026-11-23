import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { randomUUID } from "node:crypto";
import { chmod, link, mkdir, mkdtemp, rm, symlink, truncate, writeFile } from "node:fs/promises";
import os, { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  createAssistantMessageEventStream,
  type Api,
  type Model,
  InMemoryCredentialStore,
  InMemoryModelsStore,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSessionEvent,
  type ExtensionFactory,
  type ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it, vi } from "vitest";
import { isRecord } from "../../../lib/tests/test-narrowers.js";
import {
  PI_MODEL_ASSIST_TARGET,
  type PiModelRuntime,
} from "../../../../apps/knowledge-base/src/model-assist.js";
import { QWEN_MODEL_ID, QWEN_TARGET } from "../../../../apps/knowledge-base/src/qwen-rerank.js";
import {
  NOMIC_MODEL,
  PACK_BYTES,
} from "../../../../apps/knowledge-base/src/prepared-vector-pack.js";
import { captureCorpus } from "../../../../apps/knowledge-base/src/corpus.js";
import { buildProjection } from "../../../../apps/knowledge-base/src/projection.js";
import { readProjectionMetadata } from "../../../../apps/knowledge-base/src/projection-metadata.js";
import { Neo4jError } from "../../../../apps/knowledge-base/src/neo4j.js";
import type { RouteReader, RouteSemanticHost } from "../../../../apps/knowledge-base/src/route.js";
import type { KnowledgeBaseMaintenancePorts } from "../../../../apps/knowledge-base/src/refresh.js";
import { generation } from "../../../../apps/knowledge-base/src/neo4j-model.js";
import * as cypher from "../../../../apps/knowledge-base/src/neo4j-cypher.js";
import knowledgeBase, {
  createKnowledgeBaseExtension,
  KNOWLEDGE_BASE_MAINTAIN,
  KNOWLEDGE_BASE_READ,
} from "../index.js";

type ReceiveReply = (reply: PassThrough) => void;
const { queryWire, rerankWire, nomicWire } = vi.hoisted(() => ({
  queryWire: vi.fn<(options: unknown, receive: ReceiveReply) => EventEmitter>(),
  rerankWire: vi.fn<(url: string, options: unknown, receive: ReceiveReply) => EventEmitter>(),
  nomicWire: vi.fn<(url: string, options: unknown, receive: ReceiveReply) => EventEmitter>(),
}));
vi.mock("node:http", () => ({
  default: {
    Agent: class {},
    request: (...args: [unknown, ReceiveReply] | [string, unknown, ReceiveReply]) =>
      args.length === 2
        ? queryWire(...args)
        : args[0].endsWith("/api/generate")
          ? rerankWire(...args)
          : nomicWire(...args),
  },
}));

const FIXTURE_MODEL_DIGEST = "a".repeat(64);
const PINNED_QWEN_DIGEST = "abb93be4d9f79b4a4e81157b28e0c92bffa8b83ff79e3fb720761664116172b4";
const fixtureVector = [1, ...Array<number>(767).fill(0)];

const TERRA_MODEL_ID = "gpt-6.1-terra";
const path = "docs/agents/fixture.md";
const original = "# Fixture\r\nComplete source, including Ω and 🧪.\r\n";
const roots: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  queryWire.mockReset();
  rerankWire.mockReset();
  nomicWire.mockReset();
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
async function sandbox() {
  const root = await mkdtemp(join(tmpdir(), "penny-kb-pi-fixture-"));
  roots.push(root);
  return root;
}
async function fixture() {
  const projectRoot = await sandbox();
  execFileSync("git", ["init", "--quiet", projectRoot]);
  await mkdir(join(projectRoot, "docs/agents"), { recursive: true });
  await writeFile(join(projectRoot, path), original);
  const corpus = await captureCorpus(projectRoot);
  const built = buildProjection(corpus);
  if (built.kind !== "ready") throw new Error("fixture projection refused");
  let { generation } = built;
  let head = { generationId: randomUUID(), indexIdentity: generation.indexIdentity };
  const reader: RouteReader = {
    async status(expected) {
      return {
        health: "available",
        current: head,
        previous: null,
        freshness:
          expected === undefined
            ? "unverified"
            : expected === head.indexIdentity
              ? "current"
              : "stale",
      };
    },
    async getItem(selection, id) {
      if (selection.headId !== head.generationId) throw new Neo4jError("stale");
      return (
        [...generation.documents, ...generation.chunks, ...generation.entities].find(
          (row) => row.id === id
        ) ?? null
      );
    },
    async neighbors() {
      return { items: [], nextAfter: null };
    },
    async candidates() {
      return { items: generation.chunks.map(({ id }) => ({ id, score: 1 })), nextAfter: null };
    },
    async reference() {
      return null;
    },
    async documentEdges() {
      return { items: [], nextAfter: null };
    },
  };
  const read = vi.fn((worktreeId: string) => {
    expect(worktreeId).toBe(corpus.worktreeId);
    return reader;
  });
  const publisher = vi.fn<KnowledgeBaseMaintenancePorts["publisher"]>(() => ({
    async publish(expected, next) {
      if (expected !== head.generationId) return { kind: "conflict" };
      generation = next;
      head = { generationId: randomUUID(), indexIdentity: next.indexIdentity };
      return { kind: "published", generation: head };
    },
  }));
  return { projectRoot, read, publisher };
}

function observed(event: AgentSessionEvent) {
  if (event.type !== "tool_execution_end") return undefined;
  const value: unknown = event.result;
  if (!isRecord(value) || !Array.isArray(value.content))
    throw new Error("Pi did not supply result content");
  const content: unknown[] = value.content;
  const texts = content.map((entry) => {
    if (!isRecord(entry) || entry.type !== "text" || typeof entry.text !== "string")
      throw new Error("Expected text tool result");
    return entry.text;
  });
  return { tool: event.toolName, isError: event.isError, texts, usage: value.usage };
}

interface RuntimeOptions {
  cwd?: string;
  docsPrompts?: boolean;
  ui?: Pick<ExtensionUIContext, "select" | "notify">;
  mode?: "tui" | "rpc" | "print";
  projectTrusted?: boolean;
  configureModel?(modelRuntime: ModelRuntime): void;
}
async function runtime(
  tools: string[] | undefined,
  factories: ExtensionFactory[],
  paths: string[] = [],
  options: RuntimeOptions = {}
) {
  // This deliberately differs from the authorized Markdown root.
  const cwd = options.cwd ?? (await sandbox());
  const agentDir = join(cwd, randomUUID());
  await mkdir(agentDir);
  vi.stubGlobal("fetch", () => {
    throw new Error("External network forbidden in SDK fixture");
  });
  const faux = fauxProvider({
    tokensPerSecond: 0,
    models: [{ id: "fixture", contextWindow: 16000, maxTokens: 1000 }],
  });
  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsStore: new InMemoryModelsStore(),
    modelsPath: null,
    refreshOnCreate: false,
    allowModelNetwork: false,
  });
  modelRuntime.registerNativeProvider(faux.provider);
  options.configureModel?.(modelRuntime);
  const settingsManager = SettingsManager.inMemory(
    {
      retry: { enabled: false },
      compaction: { enabled: false },
      cacheWarming: "off",
    },
    { projectTrusted: options.projectTrusted }
  );
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    additionalPromptTemplatePaths: options.docsPrompts
      ? [
          resolve(import.meta.dirname, "../../../prompts/kb-update-with-impact.md"),
          resolve(import.meta.dirname, "../../../prompts/kb-drift-audit.md"),
        ]
      : [],
    noThemes: true,
    noContextFiles: true,
    systemPrompt: "Offline documentation graph fixture",
    additionalExtensionPaths: paths,
    extensionFactories: factories,
  });
  await resourceLoader.reload();
  const { session } = await createAgentSession({
    cwd,
    agentDir,
    modelRuntime,
    model: faux.getModel(),
    resourceLoader,
    sessionManager: SessionManager.inMemory(cwd),
    settingsManager,
    tools,
  });
  if (options.mode)
    await session.bindExtensions({
      mode: options.mode,
      ...(options.ui
        ? { uiContext: { ...session.extensionRunner.getUIContext(), ...options.ui } }
        : {}),
    });
  const outcomes: Exclude<ReturnType<typeof observed>, undefined>[] = [];
  session.subscribe((event) => {
    const result = observed(event);
    if (result) outcomes.push(result);
  });
  let i = 0;
  return {
    session,
    setProjectTrusted: (trusted: boolean) => settingsManager.setProjectTrusted(trusted),
    async call(tool: string, args: Parameters<typeof fauxToolCall>[1], prompt?: string) {
      const before = outcomes.length;
      faux.setResponses([
        fauxAssistantMessage(fauxToolCall(tool, args, { id: `kb-call-${++i}` }), {
          stopReason: "toolUse",
        }),
        fauxAssistantMessage("fixture done"),
      ]);
      await session.prompt(prompt ?? "Run an offline documentation check.", {
        expandPromptTemplates: prompt !== undefined,
      });
      const answer = outcomes[before];
      if (!answer || outcomes.length !== before + 1)
        throw new Error("Expected exactly one SDK tool outcome");
      return answer;
    },
  };
}

it("direct catalog SDK session receives complete original bytes from the host root, never worker cwd", async () => {
  const f = await fixture();
  const handle = await runtime(
    [KNOWLEDGE_BASE_READ],
    [
      createKnowledgeBaseExtension({
        audience: "catalog",
        projectRoot: f.projectRoot,
        ports: { reader: f.read },
      }),
    ]
  );
  try {
    expect(handle.session.getActiveToolNames()).toEqual([KNOWLEDGE_BASE_READ]);
    expect(handle.session.getAllTools().map(({ name }) => name)).not.toContain(
      KNOWLEDGE_BASE_MAINTAIN
    );
    const result = await handle.call(KNOWLEDGE_BASE_READ, { request: { action: "source", path } });
    expect(result).toMatchObject({
      tool: KNOWLEDGE_BASE_READ,
      isError: false,
      texts: [expect.stringContaining('"complete":true'), original],
    });
    const missing = await handle.call(KNOWLEDGE_BASE_READ, {
      request: { action: "search", mode: "semantic", query: "what source?" },
    });
    expect(missing).toMatchObject({
      isError: true,
      texts: [expect.stringContaining("semantic-disabled")],
    });
    const malformed = await handle.call(KNOWLEDGE_BASE_READ, {
      request: { action: "source", path, projectRoot: "/other", activate: true },
    });
    expect(malformed.isError).toBe(true);
    expect(malformed.texts.join(" ")).not.toContain(original);
    expect(f.read).toHaveBeenCalledTimes(1);
    expect(f.publisher).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it("keeps a restricted SDK phase and zero-tool SDK phase closed to reads", async () => {
  const f = await fixture();
  for (const tools of [["read"], []]) {
    const handle = await runtime(tools, [
      createKnowledgeBaseExtension({
        audience: "catalog",
        projectRoot: f.projectRoot,
        ports: { reader: f.read },
      }),
    ]);
    try {
      expect(handle.session.getActiveToolNames()).toEqual(tools);
      // A fabricated provider tool-call name must not reach the application, even
      // when its extension was discovered in the host.
      const refused = await handle.call(KNOWLEDGE_BASE_READ, {
        request: { action: "source", path },
      });
      expect(refused.isError).toBe(true);
      expect(refused.texts.join(" ")).not.toContain(original);
    } finally {
      handle.session.dispose();
    }
  }
  expect(f.read).not.toHaveBeenCalled();
});

it("allows primary maintenance only after the trusted action-specific gate, and reports verified publication", async () => {
  const f = await fixture();
  let approved = false;
  const allow = vi.fn(() => approved);
  const handle = await runtime(
    [KNOWLEDGE_BASE_READ, KNOWLEDGE_BASE_MAINTAIN],
    [
      createKnowledgeBaseExtension({
        audience: "primary",
        projectRoot: f.projectRoot,
        ports: { reader: f.read },
        maintenance: { ports: { reader: f.read, publisher: f.publisher }, allow },
      }),
    ]
  );
  try {
    expect(handle.session.getActiveToolNames().sort()).toEqual([
      KNOWLEDGE_BASE_MAINTAIN,
      KNOWLEDGE_BASE_READ,
    ]);
    const denied = await handle.call(KNOWLEDGE_BASE_MAINTAIN, { action: "rebuild" });
    expect(denied).toMatchObject({
      isError: true,
      texts: [expect.stringContaining("No active trusted authorization")],
    });
    const forged = await handle.call(KNOWLEDGE_BASE_MAINTAIN, {
      action: "rebuild",
      approved: true,
    });
    expect(forged.isError).toBe(true);
    expect(allow).toHaveBeenCalledTimes(1);
    expect(f.publisher).not.toHaveBeenCalled();
    approved = true;
    const result = await handle.call(KNOWLEDGE_BASE_MAINTAIN, { action: "rebuild" });
    expect(result).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"freshness":"current"')],
    });
    expect(allow).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "rebuild", projectRoot: f.projectRoot })
    );
    expect(f.publisher).toHaveBeenCalledTimes(1);
  } finally {
    handle.session.dispose();
  }
});

it("loads the conventional file entry through the installed SDK and never registers ambient maintenance", async () => {
  vi.stubEnv("PENNY_KB_NEO4J_PASSWORD", undefined);
  const handle = await runtime(
    [KNOWLEDGE_BASE_READ],
    [],
    [resolve(import.meta.dirname, "../index.ts")]
  );
  try {
    expect(handle.session.getActiveToolNames()).toEqual([KNOWLEDGE_BASE_READ]);
    expect(handle.session.getAllTools().map(({ name }) => name)).not.toContain(
      KNOWLEDGE_BASE_MAINTAIN
    );
    expect(
      await handle.call(KNOWLEDGE_BASE_READ, { request: { action: "source", path } })
    ).toMatchObject({
      isError: true,
      texts: [expect.stringContaining("no trusted local knowledge-base read binding")],
    });
  } finally {
    handle.session.dispose();
  }
});

it("gates SDK semantic ranking on per-request consent and forwards final model usage", async () => {
  const f = await fixture();
  const tokens = { input: 27, output: 3, cacheRead: 0, cacheWrite: 0 };
  const model: Model<Api> = {
    ...PI_MODEL_ASSIST_TARGET,
    id: "fixture",
    name: "Offline fixture",
    input: ["text"],
    reasoning: false,
    contextWindow: 16000,
    maxTokens: 100,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
  const usage = { ...tokens, totalTokens: 30, cost: { ...model.cost, total: 0 } };
  const streamSimple = vi.fn<PiModelRuntime["streamSimple"]>(() => {
    const stream = createAssistantMessageEventStream();
    stream.push({
      type: "done",
      reason: "stop",
      message: {
        role: "assistant",
        provider: model.provider,
        api: model.api,
        model: model.id,
        content: [{ type: "text", text: '["s1"]' }],
        stopReason: "stop",
        timestamp: 0,
        usage,
      },
    });
    return stream;
  });
  let consent = false;
  const authorize = vi.fn<RouteSemanticHost["authorize"]>((scope, disclosure) => {
    expect(disclosure.excerpts.map(({ text }) => text)).toEqual([original]);
    return consent
      ? {
          requestDigest: scope.requestDigest,
          dataClass: "synthetic",
          provider: model.provider,
          modelId: model.id,
          expiresAt: Date.now() + 1000,
        }
      : undefined;
  });
  const semantic = vi.fn(() => ({
    authorize,
    runtime: { streamSimple, getPhysicalModel: () => model },
  }));
  vi.stubEnv("PENNY_KB_PRIMARY", "1");
  vi.stubEnv("PENNY_KB_RERANK_MODEL_ID", QWEN_MODEL_ID);
  const handle = await runtime(
    [KNOWLEDGE_BASE_READ],
    [
      createKnowledgeBaseExtension({
        audience: "catalog",
        projectRoot: f.projectRoot,
        ports: { reader: f.read },
        semantic,
      }),
    ]
  );
  try {
    const search = { action: "search", query: "Fixture source" };
    expect(await handle.call(KNOWLEDGE_BASE_READ, { request: search })).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"mode":"lexical"')],
    });
    expect(semantic).not.toHaveBeenCalled();
    const request = { request: { ...search, mode: "semantic" } };
    expect(await handle.call(KNOWLEDGE_BASE_READ, request)).toMatchObject({
      isError: true,
      texts: [expect.stringContaining("grant-denied")],
    });
    expect(streamSimple).not.toHaveBeenCalled();
    consent = true;
    const result = await handle.call(KNOWLEDGE_BASE_READ, request);
    expect(result).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"reason":"model-ranked candidate"')],
      usage,
    });
    expect(authorize).toHaveBeenCalledTimes(2);
  } finally {
    handle.session.dispose();
  }
});

async function installedFixture() {
  const { projectRoot } = await fixture();
  const home = await sandbox();
  const account = { ...os.userInfo(), homedir: home };
  vi.spyOn(os, "userInfo").mockReturnValue(account);
  const depending = "docs/agents/dependent.md";
  const old = "# Fixture\r\nPaper form 🧾 only.\r\n";
  const updated = "# Fixture\r\nPortal form 🧾 only.\r\n";
  await writeFile(join(projectRoot, path), old);
  await writeFile(
    join(projectRoot, depending),
    "# Dependent\nSee the [form guidance](fixture.md#fixture).\n"
  );
  await mkdir(join(projectRoot, "docs/penny"));
  await writeFile(
    join(projectRoot, "docs/penny/gated.md"),
    "# Gated\nGATED TEXT MUST NOT RETURN. [Form](../agents/fixture.md#fixture).\n"
  );
  const corpus = await captureCorpus(projectRoot);
  const built = buildProjection(corpus);
  if (built.kind !== "ready") throw new Error("invalid fixture");
  const oldGeneration: { generationId: string; indexIdentity: string; schemaVersion: 1 } = {
    generationId: randomUUID(),
    indexIdentity: built.generation.indexIdentity,
    schemaVersion: 1 as const,
  };
  let current = { ref: oldGeneration, data: built.generation };
  let previous: typeof current | undefined;
  const publish = vi.fn();
  const queries: string[] = [];
  let lexicalOnlyId: string | undefined;
  function answer(payload: string): [string, unknown[]] {
    const wire: unknown = JSON.parse(payload);
    if (!isRecord(wire) || typeof wire.statement !== "string" || !isRecord(wire.parameters))
      throw new Error("Invalid wire request");
    const { statement, parameters: p } = wire;
    if (statement === cypher.status || statement === cypher.publish || "worktree" in p)
      expect(p.worktree).toBe(corpus.worktreeId);
    queries.push(statement);
    if (statement === cypher.status)
      return [
        "status",
        [
          {
            currentId: current.ref.generationId,
            current: current.ref,
            previousId: previous?.ref.generationId ?? null,
            previous: previous?.ref ?? null,
          },
        ],
      ];
    if (statement === cypher.publish) {
      publish();
      if (p.expected !== current.ref.generationId) throw new Error("Unexpected CAS");
      const data = generation(p, 1024, 1024 * 1024);
      if (typeof p.generationId !== "string") throw new Error("Missing proposed ID");
      previous = current;
      current = {
        ref: { generationId: p.generationId, schemaVersion: 1, indexIdentity: data.indexIdentity },
        data,
      };
      return [
        "published",
        [{ generationId: current.ref.generationId, indexIdentity: data.indexIdentity }],
      ];
    }
    const snapshot = [current, previous].find(
      (value) => value?.ref.generationId === p.generationId
    );
    if (!snapshot) throw new Error("Unknown generation");
    const { documents, chunks, entities, edges } = snapshot.data;
    if (statement === cypher.getItem)
      return ["item", [...documents, ...chunks, ...entities].filter(({ id }) => id === p.id)];
    if (typeof p.take !== "number") throw new Error("Missing page size");
    if (statement.includes("AS candidate"))
      return [
        "candidate",
        chunks
          .filter(({ documentId }) =>
            documents.some((doc) => doc.id === documentId && doc.path.startsWith("docs/agents/"))
          )
          .filter(({ id }) => lexicalOnlyId === undefined || id === lexicalOnlyId)
          .slice(0, p.take)
          .map(({ id }) => ({ id, score: 2 })),
      ];
    if (typeof p.after !== "string") throw new Error("Missing cursor");
    const { after, take } = p;
    const page = <T extends { id: string }>(items: readonly T[]) =>
      items
        .filter(({ id }) => id > after)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, take);
    if (statement === cypher.chunks)
      return ["item", page(chunks.filter(({ documentId }) => documentId === p.id))];
    if (statement === cypher.neighbors)
      return ["edge", page(edges.filter(({ from, to }) => from === p.id || to === p.id))];
    throw new Error("Unexpected query");
  }
  const qwenPair = vi.fn<(prompt: string) => void>();
  let servingModel: string | undefined = QWEN_MODEL_ID;
  rerankWire.mockImplementation((url, options, receive) => {
    expect(url).toBe("http://127.0.0.1:11434/api/generate");
    expect(options).toMatchObject({ method: "POST", family: 4 });
    const req = new EventEmitter();
    return Object.assign(req, {
      end(payload: string) {
        const wire: unknown = JSON.parse(payload);
        expect(wire).toMatchObject({
          model: QWEN_MODEL_ID,
          raw: true,
          stream: false,
          logprobs: true,
        });
        if (!isRecord(wire) || typeof wire.prompt !== "string")
          throw new Error("Missing pair prompt");
        const token = wire.prompt.includes(old) ? "yes" : "no";
        const emitted = { token, logprob: -0.1 };
        const other = { token: token === "yes" ? "no" : "yes", logprob: -3 };
        qwenPair(wire.prompt);
        const reply = Object.assign(new PassThrough(), {
          complete: true,
          statusCode: servingModel === undefined ? 404 : 200,
          headers: { "content-type": "application/json" },
        });
        receive(reply);
        reply.end(
          JSON.stringify({
            model: servingModel,
            done: true,
            response: token,
            logprobs: [{ ...emitted, top_logprobs: [emitted, other] }],
          })
        );
      },
      destroy: () => req,
    });
  });
  queryWire.mockImplementation((options, receive) => {
    expect(options).toMatchObject({ hostname: "127.0.0.1", port: 18747 });
    const req = new EventEmitter();
    return Object.assign(req, {
      end: (payload: string) => {
        const [column, rows] = answer(payload);
        const reply = Object.assign(new PassThrough(), {
          complete: true,
          statusCode: 202,
          headers: { "content-type": "application/json" },
        });
        receive(reply);
        reply.end(JSON.stringify({ data: { fields: [column], values: rows.map((row) => [row]) } }));
      },
      destroy: () => req,
    });
  });
  vi.stubEnv("PROJECT_ROOT", projectRoot);
  vi.stubEnv("PENNY_KB_HTTP_PORT", "18747");
  vi.stubEnv("PENNY_KB_NEO4J_PASSWORD", "fixture-only");
  vi.stubEnv("PENNY_KB_PRIMARY", "1");
  vi.stubEnv("PENNY_RUNTIME_ROLE", undefined);
  vi.stubEnv("PENNY_KB_MODEL_ID", undefined);
  vi.stubEnv("PENNY_KB_ENRICHMENT_MODEL_ID", TERRA_MODEL_ID);
  vi.stubEnv("PENNY_KB_TERRA_PUBLIC_DOCS", undefined);
  vi.stubEnv("PENNY_KB_RERANK_MODEL_ID", QWEN_MODEL_ID);
  vi.stubEnv("PENNY_KB_LOCAL_SEARCH", "1");
  const ollama = fakeOllama();
  const section = built.generation.chunks.find(({ text }) => text === old);
  if (!section) throw new Error("Missing fixture section");
  const denseDir = join(home, ".penny", "kb-dense");
  const denseFile = join(denseDir, `${corpus.worktreeId}.json`);
  const idFor = (path: string) => {
    const doc = built.generation.documents.find((row) => row.path === path);
    const id = built.generation.chunks.find((row) => row.documentId === doc?.id)?.id;
    if (!id) throw new Error("Missing fixture dense section");
    return id;
  };
  return {
    projectRoot,
    denseDir,
    denseFile,
    pack: {
      schemaVersion: 1,
      corpus: { worktreeId: corpus.worktreeId, revision: corpus.revision },
      generationId: oldGeneration.generationId,
      indexIdentity: oldGeneration.indexIdentity,
      modelDigest: FIXTURE_MODEL_DIGEST,
      vectors: [{ id: idFor(depending), vector: fixtureVector }],
    },
    async writePack(pack: unknown) {
      await mkdir(denseDir, { recursive: true, mode: 0o700 });
      await writeFile(denseFile, JSON.stringify(pack), { mode: 0o600 });
    },
    gatedId: idFor("docs/penny/gated.md"),
    keepOnlyLexicalFixture() {
      lexicalOnlyId = section.id;
    },
    old,
    updated,
    publish,
    queries,
    ollama,
    qwenPair,
    setServingModel: (id: string | undefined) => {
      servingModel = id;
    },
    oldGeneration,
    sectionId: section.id,
    current: () => current,
    moveHead() {
      previous = current;
      current = { ...current, ref: { ...current.ref, generationId: randomUUID() } };
    },
    edit: () => writeFile(join(projectRoot, path), updated),
  };
}

function terminal() {
  let allow = false;
  let publish = false;
  const select = vi.fn<ExtensionUIContext["select"]>(async (_title, options) =>
    (options.includes("Publish checked batch once") ? publish : allow) ? options.at(-1) : options[0]
  );
  const notify = vi.fn<ExtensionUIContext["notify"]>();
  return {
    ui: { select, notify },
    allow: () => {
      allow = true;
    },
    approvePublication: () => {
      publish = true;
    },
  };
}

function readTerminal() {
  return {
    ui: {
      select: vi.fn<ExtensionUIContext["select"]>(async () => {
        throw new Error("Installed reads must not request UI approval");
      }),
      notify: vi.fn<ExtensionUIContext["notify"]>(),
    },
  };
}

it("runs the installed primary refresh and impact entrypoints with native templates; denies stale and gated reviews", async () => {
  const f = await installedFixture();
  const t = terminal();
  const handle = await runtime(undefined, [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    docsPrompts: true,
  });
  try {
    expect(handle.session.promptTemplates.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["kb-update-with-impact", "kb-drift-audit"])
    );
    expect(handle.session.getActiveToolNames()).toContain(KNOWLEDGE_BASE_MAINTAIN);
    const first = await handle.call(
      KNOWLEDGE_BASE_READ,
      { request: { action: "source", path } },
      `/kb-update-with-impact "${path}" replace paper with portal`
    );
    expect(first.texts).toEqual([expect.stringContaining(f.oldGeneration.generationId), f.old]);
    const user = handle.session.messages.find(({ role }) => role === "user");
    expect(JSON.stringify(user)).toContain(`${path} replace paper with portal`);
    expect(JSON.stringify(user)).not.toContain("$ARGUMENTS");
    await f.edit();
    const refused = await handle.call(KNOWLEDGE_BASE_MAINTAIN, { action: "refresh" });
    expect(refused.texts.join()).toContain("No active trusted authorization");
    expect(f.publish).not.toHaveBeenCalled();
    expect(
      (
        await handle.call(
          KNOWLEDGE_BASE_READ,
          { request: { action: "impact", paths: [path] } },
          `/kb-drift-audit ${path}`
        )
      ).texts.join()
    ).toContain("stale");
    t.allow();
    const refreshed = await handle.call(KNOWLEDGE_BASE_MAINTAIN, { action: "refresh" });
    expect(refreshed.texts.join()).toContain('"freshness":"current"');
    expect(f.publish).toHaveBeenCalledTimes(1);
    const request = {
      action: "impact",
      paths: [path],
      expectedCurrentGenerationId: f.current().ref.generationId,
      expectedPreviousGenerationId: f.oldGeneration.generationId,
    };
    const impact = await handle.call(KNOWLEDGE_BASE_READ, { request }, `/kb-drift-audit ${path}`);
    expect(impact.isError).toBe(false);
    expect(impact.texts.join()).not.toMatch(/GATED TEXT|docs\/penny\/gated\.md/u);
    const receipt: unknown = JSON.parse(impact.texts.join().split("\n").at(-1) ?? "");
    expect(receipt).toMatchObject({
      kind: "incomplete",
      issues: [
        { reason: "inferred-not-indexed", version: "current" },
        { reason: "inferred-not-indexed", version: "historical" },
        { reason: "protocol-evidence-withheld" },
      ],
      leads: [
        {
          current: [{ to: { text: f.updated, version: "current" } }],
          former: [
            {
              to: { text: f.old, version: "historical" },
              present: { to: { passage: { text: f.updated } } },
            },
          ],
        },
      ],
    });
    expect(
      (
        await handle.call(KNOWLEDGE_BASE_READ, {
          request: { ...request, expectedCurrentGenerationId: f.oldGeneration.generationId },
        })
      ).texts.join()
    ).toContain("head-moved");
    expect(
      (
        await handle.call(KNOWLEDGE_BASE_READ, {
          request: { action: "impact", paths: ["docs/penny/gated.md"] },
        })
      ).texts.join()
    ).toContain("protocol-evidence-not-admitted");
    expect(f.publish).toHaveBeenCalledTimes(1);
  } finally {
    handle.session.dispose();
  }
});

it("keeps ineligible installed searches lexical by default and refuses explicit semantic", async () => {
  const f = await installedFixture();
  await f.writePack(f.pack);
  const t = readTerminal();
  const models = installedModels();
  for (const [role, mode, cwd, projectTrusted, ui] of [
    ["worker", "tui", f.projectRoot, true, t.ui],
    ["worker-read", "tui", f.projectRoot, true, t.ui],
    [undefined, "rpc", f.projectRoot, true, t.ui],
    [undefined, "print", f.projectRoot, true, undefined],
    [undefined, "tui", f.projectRoot, true, undefined],
    [undefined, "tui", f.projectRoot, false, t.ui],
    [undefined, "tui", await sandbox(), true, t.ui],
  ] as const) {
    vi.stubEnv("PENNY_RUNTIME_ROLE", role);
    const handle = await runtime([KNOWLEDGE_BASE_READ], [knowledgeBase], [], {
      cwd,
      mode,
      ui,
      projectTrusted,
      docsPrompts: true,
      configureModel: models.configureModel,
    });
    try {
      expect(handle.session.getAllTools().map(({ name }) => name)).not.toContain(
        KNOWLEDGE_BASE_MAINTAIN
      );
      expect(handle.session.extensionRunner.getCommand("kb-enrich")).toBeUndefined();
      expect(
        (
          await handle.call(
            KNOWLEDGE_BASE_MAINTAIN,
            { action: "refresh" },
            `/kb-update-with-impact ${path}`
          )
        ).isError
      ).toBe(true);
      const before = f.queries.length;
      expect(await handle.call(KNOWLEDGE_BASE_READ, semanticRequest)).toMatchObject({
        isError: true,
        texts: [expect.stringContaining("semantic-disabled")],
      });
      expect(f.queries).toHaveLength(before);
      expect(await handle.call(KNOWLEDGE_BASE_READ, searchRequest)).toMatchObject({
        isError: false,
        texts: [expect.stringContaining('"mode":"lexical"')],
      });
    } finally {
      handle.session.dispose();
    }
  }
  vi.stubEnv("PENNY_RUNTIME_ROLE", "primary");
  const beforeRestricted = f.queries.length;
  const restricted = await runtime([], [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    docsPrompts: true,
  });
  try {
    expect(restricted.session.getActiveToolNames()).toEqual([]);
    for (const request of [searchRequest, semanticRequest]) {
      expect((await restricted.call(KNOWLEDGE_BASE_READ, request)).isError).toBe(true);
    }
    const denied = await restricted.call(
      KNOWLEDGE_BASE_READ,
      { request: { action: "impact", paths: [path] } },
      `/kb-drift-audit ${path}`
    );
    expect(denied.isError).toBe(true);
    expect(denied.texts.join()).not.toContain(f.old);
  } finally {
    restricted.session.dispose();
  }
  expect(t.ui.select).not.toHaveBeenCalled();
  expect(models.lookups).not.toHaveBeenCalledWith("ollama", QWEN_MODEL_ID);
  expect(models.dispatched).not.toHaveBeenCalled();
  expect(nomicWire).not.toHaveBeenCalled();
  expect(rerankWire).not.toHaveBeenCalled();
  expect(f.queries).toHaveLength(beforeRestricted);
});

const searchRequest = { request: { action: "search", query: "Which form?" } };
const semanticRequest = { request: { ...searchRequest.request, mode: "semantic" } };
const lexicalRequest = { request: { ...searchRequest.request, mode: "lexical" } };
const localSearchRefused = /local-search-not-authorized|grant-denied|dense-seeds-refused/u;

function modelCalls() {
  return [
    ...nomicWire.mock.calls.map(([url], i) => ({
      endpoint: url.split("/").at(-1),
      order: nomicWire.mock.invocationCallOrder[i],
    })),
    ...rerankWire.mock.invocationCallOrder.map((order) => ({ endpoint: "generate", order })),
  ]
    .sort((a, b) => a.order - b.order)
    .map(({ endpoint }) => endpoint);
}

function installedModels(enrichmentId = TERRA_MODEL_ID) {
  const terra: Model<Api> = {
    ...PI_MODEL_ASSIST_TARGET,
    id: enrichmentId,
    name: "Offline enrichment fixture",
    input: ["text"],
    reasoning: false,
    contextWindow: 16000,
    maxTokens: 100,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
  const qwen: Model<Api> = {
    ...terra,
    id: QWEN_MODEL_ID,
    name: "Offline Qwen fixture",
    provider: "ollama",
    api: "openai-completions",
    baseUrl: "http://localhost:11434/v1",
  };
  let qwenEntry: Model<Api> | undefined = qwen;
  const lookups = vi.fn<(provider: string, id: string) => void>();
  const dispatched = vi.fn<(target: Model<Api>, prompt: string) => void>();
  return {
    qwen,
    lookups,
    dispatched,
    setQwenEntry(entry: Model<Api> | undefined) {
      qwenEntry = entry;
    },
    configureModel(modelRuntime: ModelRuntime) {
      const getModel = modelRuntime.getModel.bind(modelRuntime);
      const hasAuth = modelRuntime.hasConfiguredAuth.bind(modelRuntime);
      const streamSimple = modelRuntime.streamSimple.bind(modelRuntime);
      vi.spyOn(modelRuntime, "getModel").mockImplementation((provider, id) => {
        lookups(provider, id);
        if (provider === terra.provider && id === terra.id) return terra;
        if (provider === "ollama" && id === QWEN_MODEL_ID) return qwenEntry;
        return getModel(provider, id);
      });
      vi.spyOn(modelRuntime, "hasConfiguredAuth").mockImplementation(
        (provider) => provider === terra.provider || hasAuth(provider)
      );
      vi.spyOn(modelRuntime, "streamSimple").mockImplementation((target, context, options) => {
        if (target.provider === "faux") return streamSimple(target, context, options);
        const prompt = JSON.stringify(context.messages);
        dispatched(target, prompt);
        expect(target).toEqual(terra);
        expect(prompt).toContain("maxProposals");
        expect(prompt).not.toContain(semanticRequest.request.query);
        const stream = createAssistantMessageEventStream();
        stream.push({
          type: "done",
          reason: "stop",
          message: {
            role: "assistant",
            provider: terra.provider,
            api: terra.api,
            model: terra.id,
            content: [
              {
                type: "text",
                text: '[{"kind":"span","evidence":{"id":"s1","quote":"Paper form 🧾 only."}},{"kind":"span","evidence":{"id":"s1","quote":"invented text"}}]',
              },
            ],
            stopReason: "stop",
            timestamp: 0,
            usage: {
              input: 10,
              output: 10,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 20,
              cost: { ...terra.cost, total: 0 },
            },
          },
        });
        return stream;
      });
    },
  };
}

it("uses only the enrichment setting for Terra, with separate disclosure and checked publication approvals", async () => {
  const f = await installedFixture();
  const t = terminal();
  const models = installedModels();
  const handle = await runtime(undefined, [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    configureModel: models.configureModel,
  });
  try {
    const enrich = () =>
      handle.session.prompt(`/kb-enrich ${f.sectionId}`, { expandPromptTemplates: true });
    vi.stubEnv("PENNY_KB_MODEL_ID", TERRA_MODEL_ID);
    vi.stubEnv("PENNY_KB_ENRICHMENT_MODEL_ID", undefined);
    await enrich();
    expect(t.ui.notify).toHaveBeenLastCalledWith(
      expect.stringContaining("enrichment unavailable"),
      "warning"
    );
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(models.dispatched).not.toHaveBeenCalled();

    vi.stubEnv("PENNY_KB_ENRICHMENT_MODEL_ID", TERRA_MODEL_ID);
    vi.stubEnv("PENNY_KB_RERANK_MODEL_ID", undefined);
    await enrich();
    expect(t.ui.notify).toHaveBeenLastCalledWith(
      expect.stringContaining("grant-denied"),
      "warning"
    );
    expect(models.dispatched).not.toHaveBeenCalled();
    vi.stubEnv("PENNY_KB_LOCAL_SEARCH", undefined);
    t.allow();
    await enrich();
    expect(f.publish).not.toHaveBeenCalled();
    expect(t.ui.notify).toHaveBeenLastCalledWith(
      expect.stringContaining("publication-denied"),
      "warning"
    );
    t.approvePublication();
    await enrich();
    expect(models.dispatched).toHaveBeenCalledTimes(2);
    expect(nomicWire).not.toHaveBeenCalled();
    expect(rerankWire).not.toHaveBeenCalled();
    expect(f.publish).toHaveBeenCalledTimes(1);
    expect(t.ui.notify).toHaveBeenLastCalledWith(
      expect.stringContaining('"freshness":"current"'),
      "info"
    );
    const { edges, entities } = f.current().data;
    const spans = edges.filter(({ kind }) => kind === "model-span");
    const [span] = spans;
    expect(spans).toHaveLength(1);
    if (!span) throw new Error("Missing checked span edge");
    const metadata = readProjectionMetadata(entities.find(({ id }) => id === span.to) ?? null);
    const quote = "Paper form 🧾 only.";
    const start = f.old.indexOf(quote);
    expect(metadata).toMatchObject({
      kind: "model-span",
      evidence: { sectionId: f.sectionId, locator: { path, start, end: start + quote.length } },
    });
    expect(
      t.ui.select.mock.calls.map(([title]) => title.split("\n").slice(1).join("\n")).join("")
    ).toContain(`openai-codex/${TERRA_MODEL_ID}`);
  } finally {
    handle.session.dispose();
  }
});

it("sends only selected public sections to Terra without disclosure dialogs; publication still requires approval", async () => {
  const { f, handle, models, t } = await enrichmentFixture("1");
  try {
    vi.stubEnv("PENNY_KB_LOCAL_SEARCH", undefined);
    for (const selection of [
      f.gatedId,
      `${f.sectionId} ${f.gatedId}`,
      `${f.sectionId} ${f.sectionId}`,
      "*",
      `section:${"f".repeat(64)}`,
    ]) {
      await handle.session.prompt(`/kb-enrich ${selection}`);
      expect(models.dispatched).not.toHaveBeenCalled();
      expect(t.ui.select).not.toHaveBeenCalled();
    }
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
    expect(models.dispatched).toHaveBeenCalledTimes(1);
    const [[target, prompt]] = models.dispatched.mock.calls;
    expect(target).toMatchObject({ ...PI_MODEL_ASSIST_TARGET, id: TERRA_MODEL_ID });
    expect(prompt).toContain("Paper form 🧾 only.");
    expect(prompt).not.toMatch(/GATED TEXT|# Dependent|fixture-only|docs\/agents\//u);
    expect(t.ui.select).toHaveBeenCalledTimes(1);
    expect(t.ui.select.mock.calls[0]?.[1]).toEqual(["Cancel", "Publish checked batch once"]);
    expect(f.publish).not.toHaveBeenCalled();
    t.approvePublication();
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
    expect(models.dispatched).toHaveBeenCalledTimes(2);
    expect(t.ui.select).toHaveBeenCalledTimes(2);
    expect(f.publish).toHaveBeenCalledTimes(1);
  } finally {
    handle.session.dispose();
  }
});

async function enrichmentFixture(flag: string, modelId = TERRA_MODEL_ID) {
  const f = await installedFixture();
  vi.stubEnv("PENNY_KB_ENRICHMENT_MODEL_ID", modelId);
  vi.stubEnv("PENNY_KB_TERRA_PUBLIC_DOCS", flag);
  const t = terminal();
  const models = installedModels(modelId);
  const handle = await runtime(undefined, [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    configureModel: models.configureModel,
  });
  return { f, handle, models, t };
}

it.each([
  ["0", TERRA_MODEL_ID],
  ["1 ", TERRA_MODEL_ID],
  ["1", "other-model"],
])(
  "keeps native review when opt-in %j and model %s don't match the standing grant",
  async (flag, modelId) => {
    const { f, handle, models, t } = await enrichmentFixture(flag, modelId);
    try {
      await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
      expect(t.ui.select.mock.calls[0]?.[0]).toContain("KB disclosure review");
      expect(models.dispatched).not.toHaveBeenCalled();
      expect(f.publish).not.toHaveBeenCalled();
    } finally {
      handle.session.dispose();
    }
  }
);

it("withholds publication if standing authority is revoked in flight", async () => {
  const { f, handle, models, t } = await enrichmentFixture("1");
  try {
    models.dispatched.mockImplementationOnce(() => {
      vi.stubEnv("PENNY_KB_TERRA_PUBLIC_DOCS", "0");
    });
    t.approvePublication();
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
    expect(models.dispatched).toHaveBeenCalledTimes(1);
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it("fails closed on unsupported selectors, inexact catalogs, or an unavailable exact Qwen model", async () => {
  const f = await installedFixture();
  const t = readTerminal();
  const models = installedModels();
  const handle = await runtime(undefined, [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    configureModel: models.configureModel,
  });
  try {
    vi.stubEnv("PENNY_KB_MODEL_ID", QWEN_MODEL_ID);
    for (const value of [undefined, "", TERRA_MODEL_ID, `${QWEN_MODEL_ID} `]) {
      vi.stubEnv("PENNY_KB_RERANK_MODEL_ID", value);
      expect(await handle.call(KNOWLEDGE_BASE_READ, searchRequest)).toMatchObject({
        isError: false,
        texts: [expect.stringContaining('"mode":"lexical"')],
      });
      expect(await handle.call(KNOWLEDGE_BASE_READ, semanticRequest)).toMatchObject({
        isError: true,
        texts: [expect.stringContaining("semantic-disabled")],
      });
    }
    expect(models.lookups).not.toHaveBeenCalledWith("ollama", QWEN_MODEL_ID);
    vi.stubEnv("PENNY_KB_RERANK_MODEL_ID", QWEN_MODEL_ID);
    for (const entry of [
      undefined,
      { ...models.qwen, id: `${QWEN_MODEL_ID}-alias` },
      { ...models.qwen, provider: "other" },
      { ...models.qwen, api: "openai-responses" as const },
      { ...models.qwen, baseUrl: "https://localhost:11434/v1" },
      { ...models.qwen, baseUrl: "http://localhost.example.invalid:11434/v1" },
      { ...models.qwen, baseUrl: "http://127.0.0.1:11435/v1" },
      { ...models.qwen, baseUrl: "http://127.0.0.1:11434/api" },
      { ...models.qwen, baseUrl: "http://127.0.0.1:11434/v1?override=true" },
    ]) {
      models.setQwenEntry(entry);
      models.lookups.mockClear();
      for (const request of [searchRequest, semanticRequest]) {
        expect(await handle.call(KNOWLEDGE_BASE_READ, request)).toMatchObject({
          isError: true,
          texts: [expect.stringContaining("exact-model-unavailable")],
        });
      }
      expect(models.lookups).toHaveBeenCalledWith("ollama", QWEN_MODEL_ID);
    }
    expect(modelCalls()).toEqual([]);
    expect(t.ui.select).not.toHaveBeenCalled();

    models.setQwenEntry(models.qwen);
    for (const [id, reason] of [
      [undefined, "provider-failed"],
      ["wrong-model", "invalid-response"],
    ] as const) {
      f.setServingModel(id);
      expect(await handle.call(KNOWLEDGE_BASE_READ, searchRequest)).toMatchObject({
        isError: true,
        texts: [expect.stringContaining(reason)],
      });
    }
    expect(modelCalls()).toEqual(["tags", "generate", "tags", "generate"]);
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(models.dispatched).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it.each([
  { label: "absent (legacy selector present)", value: undefined, dense: false },
  { label: "absent with a valid pack", value: undefined, dense: true },
  { label: "off", value: "0", dense: false },
  { label: "truthy but not exact", value: "true", dense: true },
  { label: "padded", value: "1 ", dense: false },
])("refuses configured semantic reads when local opt-in is $label", async ({ value, dense }) => {
  const f = await installedFixture();
  if (dense) await f.writePack(f.pack);
  vi.stubEnv("PENNY_KB_MODEL_ID", QWEN_MODEL_ID);
  vi.stubEnv("PENNY_KB_LOCAL_SEARCH", value);
  const t = readTerminal();
  const models = installedModels();
  const handle = await runtime(undefined, [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    configureModel: models.configureModel,
  });
  try {
    const query = "Which form? SYNTHETIC UNAUTHORIZED MARKER";
    for (const { request } of [searchRequest, semanticRequest]) {
      const denied = await handle.call(KNOWLEDGE_BASE_READ, { request: { ...request, query } });
      expect(denied).toMatchObject({
        isError: true,
        texts: [expect.stringMatching(localSearchRefused)],
      });
      expect(denied.texts.join()).not.toContain(query);
      expect(denied.texts.join()).not.toContain(f.sectionId);
    }
    models.lookups.mockClear();
    expect(await handle.call(KNOWLEDGE_BASE_READ, lexicalRequest)).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"mode":"lexical"')],
    });
    expect(
      await handle.call(KNOWLEDGE_BASE_READ, { request: { action: "source", path } })
    ).toMatchObject({
      isError: false,
      texts: [expect.stringContaining(f.oldGeneration.generationId), f.old],
    });
    expect(models.lookups).not.toHaveBeenCalledWith("ollama", QWEN_MODEL_ID);
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(modelCalls()).toEqual([]);
    expect(models.dispatched).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it("defaults to local Qwen with standing opt-in and sends only eligible query/passage pairs", async () => {
  const { f, t, handle, models } = await installedSearchFixture();
  try {
    vi.stubEnv("PENNY_KB_ENRICHMENT_MODEL_ID", undefined);
    expect(await handle.call(KNOWLEDGE_BASE_READ, lexicalRequest)).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"mode":"lexical"')],
    });
    expect(models.lookups).not.toHaveBeenCalledWith("ollama", QWEN_MODEL_ID);
    expect(modelCalls()).toEqual([]);

    models.setQwenEntry({ ...models.qwen, baseUrl: "http://127.0.0.1:11434/v1" });
    const ranked = await handle.call(KNOWLEDGE_BASE_READ, searchRequest);
    expect(ranked.isError).toBe(false);
    const text = ranked.texts.join();
    expect(text).toContain('"mode":"semantic"');
    expect(text).toContain('"basis":"lexical-seeded-qwen"');
    expect(text).toContain("model-ranked candidate");
    expect(text).toContain(f.sectionId);
    expect(text).toContain(`${QWEN_TARGET.provider}/${QWEN_MODEL_ID}`);
    expect(modelCalls()).toEqual(lexicalModelCalls);
    expect(f.qwenPair).toHaveBeenCalledTimes(2);
    for (const [prompt] of f.qwenPair.mock.calls) {
      expect(prompt).toContain(searchRequest.request.query);
      expect(prompt).not.toContain(f.sectionId);
      expect(prompt).not.toMatch(/GATED TEXT|gated\.md|docs\/agents\/|fixture-only/u);
    }
    expect(f.qwenPair).toHaveBeenCalledWith(expect.stringContaining(f.old));
    expect(f.qwenPair).toHaveBeenCalledWith(expect.stringContaining("# Dependent"));
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(models.dispatched).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it.each([
  "absent tag",
  "case alias",
  "different digest",
  "inconsistent model field",
  "remote host",
  "remote model",
  "ambiguous exact tag",
  "ambiguous tag casing",
  "duplicate digest key",
  "oversized tags reply",
] as const)("refuses Qwen before generating when preflight sees %s", async (fault) => {
  const { f, t, ollama, handle, models } = await installedSearchFixture();
  try {
    const qwen = ollama.qwenTag;
    const nomic = ollama.nomicTag;
    let tags: unknown;
    switch (fault) {
      case "absent tag":
        tags = { models: [nomic] };
        break;
      case "case alias":
        tags = {
          models: [{ ...qwen, name: qwen.name.toLowerCase(), model: qwen.model.toLowerCase() }],
        };
        break;
      case "different digest":
        tags = { models: [{ ...qwen, digest: FIXTURE_MODEL_DIGEST }] };
        break;
      case "inconsistent model field":
        tags = { models: [{ ...qwen, model: NOMIC_MODEL }] };
        break;
      case "remote host":
        tags = { models: [{ ...qwen, remote_host: "https://example.invalid" }] };
        break;
      case "remote model":
        tags = { models: [{ ...qwen, remote_model: QWEN_MODEL_ID }] };
        break;
      case "ambiguous exact tag":
        tags = { models: [qwen, qwen] };
        break;
      case "ambiguous tag casing":
        tags = { models: [qwen, { ...qwen, name: qwen.name.toLowerCase() }] };
        break;
      case "duplicate digest key":
        tags = JSON.stringify({ models: [qwen] }).replace(
          '"digest":',
          `"digest":"${FIXTURE_MODEL_DIGEST}","digest":`
        );
        break;
      case "oversized tags reply":
        tags = { models: [qwen], padding: "x".repeat(256 * 1024) };
        break;
    }
    ollama.respondWith(tags);
    const result = await handle.call(KNOWLEDGE_BASE_READ, semanticRequest);
    expect(result.isError).toBe(true);
    expect(result.texts.join()).not.toContain(f.sectionId);
    expect(modelCalls()).toEqual(["tags"]);
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(models.dispatched).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it.each(["policy", "project trust", "catalog", "corpus", "generation"] as const)(
  "refuses before the first Qwen pair when %s changes during metadata preflight",
  async (fault) => {
    const { f, t, ollama, handle, models } = await installedSearchFixture();
    try {
      ollama.tagsRead.mockImplementationOnce(async () => {
        switch (fault) {
          case "policy":
            vi.stubEnv("PENNY_KB_LOCAL_SEARCH", "0");
            break;
          case "project trust":
            handle.setProjectTrusted(false);
            break;
          case "catalog":
            models.setQwenEntry(undefined);
            break;
          case "corpus":
            await f.edit();
            break;
          case "generation":
            f.moveHead();
            break;
        }
      });
      const refused = await handle.call(KNOWLEDGE_BASE_READ, semanticRequest);
      expect(refused.isError).toBe(true);
      if (fault === "corpus") expect(refused.texts.join()).toContain("stale (recheck");
      expect(refused.texts.join()).not.toContain(f.sectionId);
      expect(modelCalls()).toEqual(["tags"]);
      expect(t.ui.select).not.toHaveBeenCalled();
      expect(models.dispatched).not.toHaveBeenCalled();
      expect(f.publish).not.toHaveBeenCalled();
    } finally {
      handle.session.dispose();
    }
  }
);

it.each([
  "catalog",
  "selector",
  "policy",
  "project trust",
  "generation",
  "primary",
  "tool",
  "session shutdown",
] as const)(
  "withholds the entire Qwen rerank if %s authority changes during the first pair",
  async (revoked) => {
    const { f, t, handle, models } = await installedSearchFixture();
    try {
      f.qwenPair.mockImplementationOnce(() => {
        switch (revoked) {
          case "catalog":
            models.setQwenEntry({
              ...models.qwen,
              baseUrl: "http://remote.example.invalid:11434/v1",
            });
            break;
          case "selector":
            vi.stubEnv("PENNY_KB_RERANK_MODEL_ID", TERRA_MODEL_ID);
            break;
          case "policy":
            vi.stubEnv("PENNY_KB_LOCAL_SEARCH", undefined);
            break;
          case "project trust":
            handle.setProjectTrusted(false);
            break;
          case "generation":
            f.moveHead();
            break;
          case "primary":
            vi.stubEnv("PENNY_RUNTIME_ROLE", "worker");
            break;
          case "tool":
            handle.session.setActiveToolsByName([]);
            break;
          case "session shutdown":
            void handle.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
            break;
        }
      });
      const refused = await handle.call(KNOWLEDGE_BASE_READ, semanticRequest);
      expect(refused.isError).toBe(true);
      expect(refused.texts.join()).not.toContain("model-ranked candidate");
      expect(refused.texts.join()).not.toContain(f.sectionId);
      expect(modelCalls()).toEqual(["tags", "generate"]);
      expect(t.ui.select).not.toHaveBeenCalled();
      expect(models.dispatched).not.toHaveBeenCalled();
      expect(f.publish).not.toHaveBeenCalled();
    } finally {
      handle.session.dispose();
    }
  }
);

function fakeOllama() {
  const embed = vi.fn<(body: unknown) => void>();
  const tagsRead = vi.fn<() => void | Promise<void>>();
  const nomicTag = { model: NOMIC_MODEL, name: NOMIC_MODEL, digest: FIXTURE_MODEL_DIGEST };
  const qwenTag = { model: QWEN_MODEL_ID, name: QWEN_MODEL_ID, digest: PINNED_QWEN_DIGEST };
  let tags: unknown = { models: [nomicTag, qwenTag] };
  let embedding: unknown = { model: NOMIC_MODEL, embeddings: [fixtureVector] };
  let httpStatus = 200;
  nomicWire.mockImplementation((url, options, receive) => {
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:11434\/api\/(tags|embed)$/u);
    const isEmbed = url.endsWith("/embed");
    expect(options).toMatchObject({
      method: isEmbed ? "POST" : "GET",
      family: 4,
      maxHeaderSize: 8 * 1024,
    });
    const req = new EventEmitter();
    return Object.assign(req, {
      end(payload: string | undefined) {
        const body = isEmbed ? embedding : tags;
        const reply = Object.assign(new PassThrough(), {
          complete: true,
          statusCode: isEmbed ? httpStatus : 200,
          headers: { "content-type": "application/json", location: "http://example.invalid/" },
        });
        if (isEmbed) embed(JSON.parse(payload ?? ""));
        else expect(payload).toBeUndefined();
        // Snapshot the reply before the hook so it can model a retag between checks.
        const bytes = typeof body === "string" ? body : JSON.stringify(body);
        receive(reply);
        void Promise.resolve(isEmbed ? undefined : tagsRead()).then(
          () => reply.end(bytes),
          (error: unknown) =>
            reply.destroy(error instanceof Error ? error : new Error(String(error)))
        );
      },
      destroy: () => req,
    });
  });
  return {
    embed,
    tagsRead,
    nomicTag,
    qwenTag,
    respondWith(tagsReply: unknown) {
      tags = tagsReply;
    },
    embedWith(reply: unknown, status = 200) {
      embedding = reply;
      httpStatus = status;
    },
  };
}

async function installedSearchFixture() {
  const f = await installedFixture();
  const t = readTerminal();
  const models = installedModels();
  const handle = await runtime(undefined, [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    configureModel: models.configureModel,
  });
  return { f, t, ollama: f.ollama, handle, models };
}

const lexicalModelCalls = ["tags", "generate", "generate"];
const hybridModelCalls = ["tags", "tags", "embed", "tags", ...lexicalModelCalls];

// Exercise the ordinary entrypoint with explicit standing opt-in, not a synthetic UI approval.
if (process.env.PENNY_KB_RELEASE_ACCEPTANCE === "1") {
  it.each(["lexical-seeded-qwen", "hybrid-rrf-qwen"] as const)(
    "production acceptance: ordinary %s reads complete without a per-query dialog",
    async (basis) => {
      const { f, t, ollama, handle, models } = await installedSearchFixture();
      try {
        const hybrid = basis === "hybrid-rrf-qwen";
        if (hybrid) await f.writePack(f.pack);
        const result = await handle.call(KNOWLEDGE_BASE_READ, searchRequest);
        expect(t.ui.select.mock.calls.length, "Unexpected per-query approval dialog").toBe(0);
        expect(result.isError).toBe(false);
        expect(result.texts.join()).toContain(`"basis":"${basis}"`);
        expect(modelCalls()).toEqual(hybrid ? hybridModelCalls : lexicalModelCalls);
        expect(f.qwenPair).toHaveBeenCalledTimes(2);
        expect(ollama.embed).toHaveBeenCalledTimes(hybrid ? 1 : 0);
        expect(models.dispatched).not.toHaveBeenCalled();
        expect(f.publish).not.toHaveBeenCalled();
      } finally {
        handle.session.dispose();
      }
    }
  );
}

it("runs independent installed dense search without dialogs and sends Nomic only the query", async () => {
  const { f, t, ollama, handle, models } = await installedSearchFixture();
  try {
    f.keepOnlyLexicalFixture();
    await f.writePack(f.pack);
    const result = await handle.call(KNOWLEDGE_BASE_READ, searchRequest);
    expect(result.isError).toBe(false);
    expect(result.texts.join()).toContain('"basis":"hybrid-rrf-qwen"');
    const denseId = f.pack.vectors[0].id;
    expect(result.texts.join()).toContain(`{"id":"${denseId}","denseRank":1}`);
    expect(result.texts.join()).toContain(f.sectionId);
    expect(ollama.embed).toHaveBeenCalledTimes(1);
    expect(ollama.embed).toHaveBeenCalledWith({
      model: NOMIC_MODEL,
      input: `search_query: ${searchRequest.request.query}`,
      dimensions: 768,
      truncate: false,
    });
    expect(modelCalls()).toEqual(hybridModelCalls);
    expect(f.qwenPair).toHaveBeenCalledTimes(2);
    expect(f.qwenPair).toHaveBeenCalledWith(expect.stringContaining("# Dependent"));
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(models.dispatched).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it.each([
  ["same-index generation mismatch", "dense-pack-binding-mismatch"],
  ["gated original", "dense-pack-invalid"],
  ["claimed eligibility", "dense-pack-invalid"],
  ["ambiguous JSON", "dense-pack-invalid"],
  ["wrong dimensions", "dense-pack-invalid"],
  ["group-readable", "dense-pack-unsafe"],
  ["file symlink", "dense-pack-unsafe"],
  ["dir symlink", "dense-pack-unsafe"],
  ["hard link", "dense-pack-unsafe"],
  ["oversize", "dense-pack-byte-bound"],
])("never falls back for a %s pack", async (fault, reason) => {
  const { f, t, handle } = await installedSearchFixture();
  try {
    await f.writePack(f.pack);
    if (fault === "same-index generation mismatch")
      await f.writePack({ ...f.pack, generationId: randomUUID() });
    if (fault === "gated original")
      await f.writePack({ ...f.pack, vectors: [{ id: f.gatedId, vector: fixtureVector }] });
    if (fault === "claimed eligibility")
      await f.writePack({ ...f.pack, eligibleSectionIds: [f.gatedId] });
    if (fault === "ambiguous JSON")
      await writeFile(f.denseFile, JSON.stringify(f.pack).replace(/^\{/u, '{"schemaVersion":1,'));
    if (fault === "wrong dimensions")
      await f.writePack({ ...f.pack, vectors: [{ ...f.pack.vectors[0], vector: [1] }] });
    if (fault === "group-readable") await chmod(f.denseFile, 0o640);
    if (fault === "file symlink") {
      await rm(f.denseFile);
      await symlink(join(f.denseDir, "absent"), f.denseFile);
    }
    if (fault === "dir symlink") {
      await rm(f.denseDir, { recursive: true });
      await symlink(join(f.projectRoot, "docs"), f.denseDir);
    }
    if (fault === "hard link") await link(f.denseFile, join(f.denseDir, "alias"));
    if (fault === "oversize") await truncate(f.denseFile, PACK_BYTES + 1);
    const invalid = await handle.call(KNOWLEDGE_BASE_READ, searchRequest);
    expect(invalid).toMatchObject({ isError: true, texts: [expect.stringContaining(reason)] });
    expect(invalid.texts.join()).not.toContain("lexical-seeded-qwen");
    const lexical = await handle.call(KNOWLEDGE_BASE_READ, {
      request: { ...searchRequest.request, mode: "lexical" },
    });
    expect(lexical).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"mode":"lexical"')],
    });
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(nomicWire).not.toHaveBeenCalled();
    expect(rerankWire).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it.each([
  "policy",
  "project trust",
  "shutdown",
  "stale corpus",
  "moved generation",
  "changed model",
  "remote model",
  "revoked tool",
  "deleted pack",
] as const)(
  "does not disclose the query when %s changes during encoder metadata preflight",
  async (fault) => {
    const { f, t, ollama, handle } = await installedSearchFixture();
    try {
      await f.writePack(f.pack);
      ollama.tagsRead.mockImplementationOnce(async () => {
        switch (fault) {
          case "policy":
            vi.stubEnv("PENNY_KB_LOCAL_SEARCH", undefined);
            break;
          case "project trust":
            handle.setProjectTrusted(false);
            break;
          case "shutdown":
            await handle.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
            break;
          case "stale corpus":
            await f.edit();
            break;
          case "moved generation":
            f.moveHead();
            break;
          case "changed model":
            ollama.respondWith({
              models: [ollama.qwenTag, { ...ollama.nomicTag, digest: "f".repeat(64) }],
            });
            break;
          case "remote model":
            ollama.respondWith({
              models: [
                ollama.qwenTag,
                { ...ollama.nomicTag, remote_host: "https://example.invalid" },
              ],
            });
            break;
          case "revoked tool":
            handle.session.setActiveToolsByName([]);
            break;
          case "deleted pack":
            await rm(f.denseFile);
            break;
        }
      });
      const refused = await handle.call(KNOWLEDGE_BASE_READ, searchRequest);
      expect(refused.isError).toBe(true);
      if (fault === "stale corpus") expect(refused.texts.join()).toContain("stale (recheck");
      expect(refused.texts.join()).not.toContain(searchRequest.request.query);
      expect(refused.texts.join()).not.toContain(f.sectionId);
      expect(modelCalls()).toEqual(
        fault === "changed model" || fault === "remote model" ? ["tags", "tags"] : ["tags"]
      );
      expect(ollama.embed).not.toHaveBeenCalled();
      expect(rerankWire).not.toHaveBeenCalled();
      expect(t.ui.select).not.toHaveBeenCalled();
    } finally {
      handle.session.dispose();
    }
  }
);

it.each(["redirect", "wrong vector", "oversized reply", "post-dispatch model change"] as const)(
  "rejects encoder %s without sending to Qwen or retrying the embed",
  async (fault) => {
    const { f, t, ollama, handle } = await installedSearchFixture();
    try {
      await f.writePack(f.pack);
      if (fault === "redirect") ollama.embedWith({}, 302);
      if (fault === "wrong vector") ollama.embedWith({ model: NOMIC_MODEL, embeddings: [[1]] });
      if (fault === "oversized reply") ollama.embedWith({ padding: "x".repeat(32 * 1024) });
      if (fault === "post-dispatch model change")
        ollama.embed.mockImplementationOnce(() => {
          ollama.respondWith({
            models: [ollama.qwenTag, { ...ollama.nomicTag, digest: "f".repeat(64) }],
          });
        });
      const failed = await handle.call(KNOWLEDGE_BASE_READ, semanticRequest);
      expect(failed).toMatchObject({
        isError: true,
        texts: [expect.stringContaining("dense-seeds-unavailable")],
      });
      expect(ollama.embed).toHaveBeenCalledTimes(1);
      expect(rerankWire).not.toHaveBeenCalled();
      expect(t.ui.select).not.toHaveBeenCalled();
    } finally {
      handle.session.dispose();
    }
  }
);

it("does not bind the installed encoder for workers despite a valid pack and an active read tool", async () => {
  const f = await installedFixture();
  await f.writePack(f.pack);
  vi.stubEnv("PENNY_RUNTIME_ROLE", "worker");
  const t = readTerminal();
  const handle = await runtime(undefined, [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    configureModel: installedModels().configureModel,
  });
  try {
    expect(await handle.call(KNOWLEDGE_BASE_READ, searchRequest)).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"mode":"lexical"')],
    });
    expect(await handle.call(KNOWLEDGE_BASE_READ, semanticRequest)).toMatchObject({
      isError: true,
      texts: [expect.stringContaining("semantic-disabled")],
    });
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(nomicWire).not.toHaveBeenCalled();
    expect(rerankWire).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it.each(["policy", "project trust", "generation"] as const)(
  "does not use an in-flight embedding after %s revocation",
  async (fault) => {
    const { f, t, ollama, handle } = await installedSearchFixture();
    try {
      await f.writePack(f.pack);
      ollama.embed.mockImplementationOnce(() => {
        switch (fault) {
          case "policy":
            vi.stubEnv("PENNY_KB_LOCAL_SEARCH", "0");
            break;
          case "project trust":
            handle.setProjectTrusted(false);
            break;
          case "generation":
            f.moveHead();
            break;
        }
      });
      const refused = await handle.call(KNOWLEDGE_BASE_READ, semanticRequest);
      expect(refused.isError).toBe(true);
      expect(refused.texts.join()).not.toContain(f.sectionId);
      expect(modelCalls()).toEqual(
        fault === "generation" ? ["tags", "tags", "embed", "tags"] : ["tags", "tags", "embed"]
      );
      if (fault === "policy") {
        const before = modelCalls();
        expect(await handle.call(KNOWLEDGE_BASE_READ, semanticRequest)).toMatchObject({
          isError: true,
          texts: [expect.stringMatching(localSearchRefused)],
        });
        expect(modelCalls()).toEqual(before);
      }
      expect(ollama.embed).toHaveBeenCalledTimes(1);
      expect(rerankWire).not.toHaveBeenCalled();
      expect(t.ui.select).not.toHaveBeenCalled();
    } finally {
      handle.session.dispose();
    }
  }
);
