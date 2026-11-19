import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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
import { PI_MODEL_ASSIST_TARGET } from "../../../../apps/knowledge-base/src/model-assist.js";
import { captureCorpus } from "../../../../apps/knowledge-base/src/corpus.js";
import { buildProjection } from "../../../../apps/knowledge-base/src/projection.js";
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

const { queryWire } = vi.hoisted(() => ({ queryWire: vi.fn() }));
vi.mock("node:http", () => ({ default: { Agent: class {}, request: queryWire } }));

const path = "docs/agents/fixture.md";
const original = "# Fixture\r\nComplete source, including Ω and 🧪.\r\n";
const roots: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  queryWire.mockReset();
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
  const settingsManager = SettingsManager.inMemory({
    retry: { enabled: false },
    compaction: { enabled: false },
    cacheWarming: "off",
  });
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
  const streamSimple = vi.fn<RouteSemanticHost["runtime"]["streamSimple"]>(() => {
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
  const handle = await runtime(
    [KNOWLEDGE_BASE_READ],
    [
      createKnowledgeBaseExtension({
        audience: "catalog",
        projectRoot: f.projectRoot,
        ports: { reader: f.read },
        semantic: () => ({ authorize, runtime: { streamSimple, getPhysicalModel: () => model } }),
      }),
    ]
  );
  try {
    const request = { request: { action: "search", mode: "semantic", query: "Fixture source" } };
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
  queryWire.mockImplementation((options: unknown, receive: (reply: PassThrough) => void) => {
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
  vi.stubEnv("PENNY_KB_MODEL_ID", "fixture-kb-model");
  const section = built.generation.chunks.find(({ text }) => text === old);
  if (!section) throw new Error("Missing fixture section");
  return {
    projectRoot,
    old,
    updated,
    publish,
    queries,
    oldGeneration,
    sectionId: section.id,
    current: () => current,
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

it("does not register maintenance or enable semantic requests in catalog, nonterminal or other-project sessions", async () => {
  const f = await installedFixture();
  const t = terminal();
  for (const [role, mode, cwd] of [
    ["worker", "tui", f.projectRoot],
    ["worker-read", "tui", f.projectRoot],
    [undefined, "rpc", f.projectRoot],
    [undefined, "tui", await sandbox()],
  ] as const) {
    vi.stubEnv("PENNY_RUNTIME_ROLE", role);
    const handle = await runtime([KNOWLEDGE_BASE_READ], [knowledgeBase], [], {
      cwd,
      mode,
      ui: t.ui,
      docsPrompts: true,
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
      expect(
        (
          await handle.call(KNOWLEDGE_BASE_READ, {
            request: { action: "search", mode: "semantic", query: "form" },
          })
        ).texts.join()
      ).toContain("semantic-disabled");
    } finally {
      handle.session.dispose();
    }
  }
  vi.stubEnv("PENNY_RUNTIME_ROLE", "worker-read");
  const restricted = await runtime([], [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    docsPrompts: true,
  });
  try {
    expect(restricted.session.getActiveToolNames()).toEqual([]);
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
  expect(f.queries).toHaveLength(0);
});

it("routes per-selection consent to the configured Pi registry, and separately gates checked model publication", async () => {
  const f = await installedFixture();
  const t = terminal();
  const model: Model<Api> = {
    ...PI_MODEL_ASSIST_TARGET,
    id: "fixture-kb-model",
    name: "Offline KB fixture",
    input: ["text"],
    reasoning: false,
    contextWindow: 16000,
    maxTokens: 100,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
  const dispatched = vi.fn<(prompt: string) => void>();
  const handle = await runtime(undefined, [knowledgeBase], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    configureModel(modelRuntime) {
      const getModel = modelRuntime.getModel.bind(modelRuntime);
      const hasAuth = modelRuntime.hasConfiguredAuth.bind(modelRuntime);
      const streamSimple = modelRuntime.streamSimple.bind(modelRuntime);
      vi.spyOn(modelRuntime, "getModel").mockImplementation((provider, id) =>
        provider === model.provider && id === model.id ? model : getModel(provider, id)
      );
      vi.spyOn(modelRuntime, "hasConfiguredAuth").mockImplementation(
        (provider) => provider === model.provider || hasAuth(provider)
      );
      vi.spyOn(modelRuntime, "streamSimple").mockImplementation((target, context, options) => {
        if (target.provider !== model.provider) return streamSimple(target, context, options);
        expect(target).toEqual(model);
        const prompt = JSON.stringify(context.messages);
        dispatched(prompt);
        const text = prompt.includes("maxProposals")
          ? '[{"kind":"span","evidence":{"id":"s1","quote":"Paper form 🧾 only."}}]'
          : '["s1"]';
        const stream = createAssistantMessageEventStream();
        stream.push({
          type: "done",
          reason: "stop",
          message: {
            role: "assistant",
            provider: model.provider,
            api: model.api,
            model: model.id,
            content: [{ type: "text", text }],
            stopReason: "stop",
            timestamp: 0,
            usage: {
              input: 10,
              output: 10,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 20,
              cost: { ...model.cost, total: 0 },
            },
          },
        });
        return stream;
      });
    },
  });
  try {
    const request = { request: { action: "search", mode: "semantic", query: "Which form?" } };
    const denied = await handle.call(KNOWLEDGE_BASE_READ, request);
    expect(denied.texts.join()).toContain("grant-denied");
    expect(dispatched).not.toHaveBeenCalled();
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`, { expandPromptTemplates: true });
    expect(dispatched).not.toHaveBeenCalled();
    t.allow();
    expect((await handle.call(KNOWLEDGE_BASE_READ, request)).texts.join()).toContain(
      "model-ranked candidate"
    );
    const previews = t.ui.select.mock.calls
      .map(([title]) => title.split("\n").slice(1).join("\n"))
      .join("");
    expect(previews).toContain("Which form?");
    expect(previews).toContain(JSON.stringify(f.old));
    expect(dispatched).toHaveBeenCalledTimes(1);
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`, { expandPromptTemplates: true });
    expect(f.publish).not.toHaveBeenCalled();
    expect(t.ui.notify).toHaveBeenLastCalledWith(
      expect.stringContaining("publication-denied"),
      "warning"
    );
    t.approvePublication();
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`, { expandPromptTemplates: true });
    expect(dispatched).toHaveBeenCalledTimes(3);
    expect(f.publish).toHaveBeenCalledTimes(1);
    expect(t.ui.notify).toHaveBeenLastCalledWith(
      expect.stringContaining('"freshness":"current"'),
      "info"
    );
    expect(f.current().data.edges.some(({ kind }) => kind === "model-span")).toBe(true);

    // Editing during the disclosure dialog must not dispatch a now-stale rerank.
    t.ui.select.mockImplementation(async (_title, options) => {
      if (options.includes("Send this exact public selection once")) await f.edit();
      return options.at(-1);
    });
    const stale = await handle.call(KNOWLEDGE_BASE_READ, request);
    expect(stale.texts.join()).toContain("stale (recheck");
    expect(dispatched).toHaveBeenCalledTimes(3);
    expect(f.publish).toHaveBeenCalledTimes(1);
  } finally {
    handle.session.dispose();
  }
});
