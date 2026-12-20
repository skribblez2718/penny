import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { randomUUID } from "node:crypto";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import os, { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  createAssistantMessageEventStream,
  type Api,
  type Model,
  type TranscriptContext,
  InMemoryCredentialStore,
  InMemoryModelsStore,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import {
  createAgentSession,
  createToolSearchExtension,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSessionEvent,
  type ExtensionFactory,
  type ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it, vi } from "vitest";
import {
  isRecord,
  parseJson,
  requireArray,
  requireArrayElement,
  requireDefined,
  requireRecord,
  requireString,
} from "../../../lib/tests/test-narrowers.js";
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
import { buildProvenanceGraph } from "../../../../apps/knowledge-base/src/provenance.js";
import { readProjectionMetadata } from "../../../../apps/knowledge-base/src/projection-metadata.js";
import { Neo4jError } from "../../../../apps/knowledge-base/src/neo4j.js";
import {
  captureInventory,
  type CaptureOriginal,
} from "../../../../apps/knowledge-base/src/ingestion/capture.js";
import {
  describeExtractionRun,
  readExtractionReviewQueue,
  type ExtractionUseDecision,
} from "../../../../apps/knowledge-base/src/ingestion/extraction-run.js";
import { COVERAGE_CANDIDATE_PROMPT_V1 } from "../../../../apps/knowledge-base/src/ingestion/openai-candidate-prompt.js";
import type { ProcessorTransport } from "../../../../apps/knowledge-base/src/ingestion/processor-contract.js";
import { openProcessorRunStore } from "../../../../apps/knowledge-base/src/ingestion/run-store.js";
import { sha256 } from "../../../../apps/knowledge-base/src/provenance-source.js";
import * as ingestionHttp from "../openai-pilot-http.js";
import type { RouteReader, RouteSemanticHost } from "../../../../apps/knowledge-base/src/route.js";
import type { KnowledgeBaseMaintenancePorts } from "../../../../apps/knowledge-base/src/refresh.js";
import { generation } from "../../../../apps/knowledge-base/src/neo4j-model.js";
import * as cypher from "../../../../apps/knowledge-base/src/neo4j-cypher.js";
import operatorCommands, {
  registerRead,
  createKnowledgeBaseExtension,
  createKnowledgeBaseIngestionExtension,
  type KnowledgeBaseIngestionBinding,
  type KnowledgeBaseIngestionJob,
  type MaintenanceBinding,
  KNOWLEDGE_BASE_INGEST_COMMAND,
  KNOWLEDGE_BASE_MAINTAIN,
  KNOWLEDGE_BASE_READ,
} from "../index.js";
import { installedKnowledgeBase } from "../installed-host.js";
import { registerKnowledgeBaseMaintenance } from "../maintenance.js";
import { compactSearchText } from "../search-format.js";

// Exercise the standalone SDK adapters explicitly, outside ordinary Pi discovery.
const graphFixture: ExtensionFactory = (pi) => {
  registerRead(pi, installedKnowledgeBase(pi, registerKnowledgeBaseMaintenance));
};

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
async function fixture(enriched = false, additionalSources: Readonly<Record<string, string>> = {}) {
  const projectRoot = await sandbox();
  execFileSync("git", ["init", "--quiet", projectRoot]);
  for (const [relativePath, text] of Object.entries({ [path]: original, ...additionalSources })) {
    const target = join(projectRoot, relativePath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }
  const corpus = await captureCorpus(projectRoot);
  const doc = corpus.documents.find((doc) => doc.path === path);
  if (!doc) throw new Error("Missing fixture source");
  const quote = "Complete source";
  const start = doc.text.indexOf(quote);
  const built = buildProjection(
    corpus,
    enriched
      ? {
          snapshotDigest: buildProvenanceGraph(corpus.documents, undefined, corpus.missingTargets)
            .snapshotDigest,
          modelId: "fixture",
          approvedModelIds: ["fixture"],
          maxBytes: 8192,
          maxItems: 1,
          proposalsJson: JSON.stringify([
            {
              kind: "span",
              evidence: { path, digest: doc.digest, start, end: start + quote.length, quote },
            },
          ]),
        }
      : undefined
  );
  if (built.kind !== "ready" || (enriched && built.changes.added.length !== 1))
    throw new Error("fixture projection refused");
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
    async neighbors(_selection, id, { limit }) {
      const edges = generation.edges.filter((edge) => edge.to === id || edge.from === id);
      const items = edges.slice(0, limit);
      return { items, nextAfter: edges.length > limit ? (items.at(-1)?.id ?? null) : null };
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
  return { projectRoot, read, reader, publisher };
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
  ui?: Pick<ExtensionUIContext, "select" | "notify"> & Partial<Pick<ExtensionUIContext, "confirm">>;
  mode?: "tui" | "rpc" | "print";
  projectTrusted?: boolean;
  credentials?: InMemoryCredentialStore;
  configureModel?(modelRuntime: ModelRuntime): void;
  observeProvider?(context: TranscriptContext, toolCallId: string): void;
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
    credentials: options.credentials ?? new InMemoryCredentialStore(),
    modelsStore: new InMemoryModelsStore(),
    modelsPath: null,
    refreshOnCreate: false,
    allowModelNetwork: false,
  });
  modelRuntime.registerNativeProvider(faux.provider);
  if (options.credentials) await modelRuntime.refresh({ allowNetwork: false });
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
          resolve(import.meta.dirname, "./fixtures/kb-update-with-impact.md"),
          resolve(import.meta.dirname, "./fixtures/kb-drift-audit.md"),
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
      const id = `kb-call-${++i}`;
      faux.setResponses([
        fauxAssistantMessage(fauxToolCall(tool, args, { id }), { stopReason: "toolUse" }),
        (context) => {
          options.observeProvider?.(context, id);
          return fauxAssistantMessage("fixture done");
        },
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

async function ingestionFixture() {
  const projectRoot = await sandbox();
  const stateRoot = await sandbox();
  const text = "# One\nLantern A lights B.\n# Two\nNo more claims.\n";
  const makeOriginal = (
    path: string,
    role: CaptureOriginal["role"],
    text: string
  ): CaptureOriginal => ({
    key: { namespace: "penny", path },
    role,
    revision: "synthetic-r1",
    bytes: Buffer.from(text),
    byteLength: Buffer.byteLength(text),
    digest: sha256(text),
  });
  const originals = [
    makeOriginal("docs/agents/fixture.md", "source", text),
    makeOriginal("docs/agents/glossary.md", "vocabulary", "Vocabulary-only control."),
  ];
  const manifest = {
    kind: "release" as const,
    members: originals.map(({ bytes: _bytes, ...pin }) => pin),
  };
  const sectionIds = captureInventory(manifest, originals)
    .sections.filter(({ heading }) => heading === "One" || heading === "Two")
    .map(({ id }) => id);
  expect(sectionIds).toHaveLength(2);
  const input: KnowledgeBaseIngestionJob["input"] = {
    runId: "command-fixture",
    namespace: "synthetic-fixture",
    sectionIds,
    manifest,
    originals,
    pins: { baseline: "synthetic-base", config: "fixture-config" },
    vocabulary: { entityTypes: new Set(), relationships: new Map(), reviewedSenses: new Map() },
    policy: {
      maxSubmissions: 2,
      maxInputBytes: 16384,
      maxInputBytesPerSubmission: 8192,
      maxResponseBytes: 8192,
      maxProposals: 3,
      usageUnit: "test-units",
      maxUsage: 2,
      maxUsagePerSubmission: 1,
      spendUnit: "test-spend",
      maxSpend: 0,
      maxSpendPerSubmission: 0,
    },
    binding: {
      recipient: {
        provider: "synthetic",
        api: "synthetic-candidate",
        endpoint: "https://fixture.invalid/extract",
        modelId: "fixture-model",
        projectRef: "synthetic-project",
      },
      selection: {
        adapter: "synthetic-adapter",
        version: "v1",
        config: "synthetic-config",
        recipient: "synthetic:fixture-model",
      },
      usage: { unit: "test-units", max: 1 },
      spend: { unit: "test-spend", max: 0 },
      expiresAt: Date.now() + 60_000,
    },
  };
  const proposal = describeExtractionRun(input);
  const approval: ExtractionUseDecision = {
    action: "transfer",
    runPin: proposal.scope.runPin,
    recipient: proposal.recipient,
    notBefore: Date.now(),
    expiresAt: input.binding.expiresAt,
  };
  const submit = vi.fn<ProcessorTransport["submit"]>(async (request, controls) => {
    const data = requireRecord(parseJson(request.body));
    const namespace = requireString(data.namespace);
    const inputPin = requireString(data.inputPin);
    const text = requireString(data.text);
    expect(text).not.toContain("Vocabulary-only control.");
    const pin = requireRecord(data.section);
    const byteStart = pin.byteStart;
    if (typeof byteStart !== "number" || !controls.start()) throw new Error("Dispatch denied");
    const quote = "Lantern A lights B.";
    const start = text.indexOf(quote);
    const end = start + quote.length;
    const evidence = [
      {
        sectionId: request.attempt.sectionId,
        path: pin.path,
        digest: pin.digest,
        quote,
        role: "support",
        section: { start, end },
        absolute: { start: byteStart + start, end: byteStart + end },
      },
    ];
    const proposals =
      start < 0
        ? []
        : [
            {
              kind: "sense",
              id: "a",
              entityType: "lantern",
              label: "Lantern A",
              scope: "room",
              definition: quote,
              evidence,
            },
            {
              kind: "sense",
              id: "b",
              entityType: "object",
              label: "B",
              scope: "room",
              definition: quote,
              evidence,
            },
            {
              kind: "claim",
              id: "lights",
              actor: { kind: "sense", id: "a" },
              subject: { kind: "sense", id: "a" },
              predicate: "lights",
              object: { kind: "sense", id: "b" },
              scope: "room",
              force: "asserted",
              mode: "event",
              polarity: "positive",
              conditions: [],
              exceptions: [],
              evidence,
            },
          ];
    return {
      status: "complete",
      bytes: Buffer.from(JSON.stringify({ version: 1, namespace, inputPin, proposals })),
      usage: { knownUnits: 1, knownSpend: 0, uncertain: false },
    };
  });
  const revocation = new AbortController();
  const readDecision = vi.fn<() => unknown>(() => approval);
  const openTransport = vi.fn<KnowledgeBaseIngestionJob["openTransport"]>(() => ({
    status: "ready",
    recipient: input.binding.recipient,
    transport: { binding: () => input.binding.selection, submit },
  }));
  const job: KnowledgeBaseIngestionJob = {
    input,
    authority: { revoked: revocation.signal, readDecision },
    openTransport,
    maxNewSections: 1,
  };
  const selectJob = vi.fn<KnowledgeBaseIngestionBinding["selectJob"]>(() => job);
  const factory = createKnowledgeBaseIngestionExtension({
    projectRoot,
    stateRoot,
    allow: () => true,
    selectJob,
  });
  const review = () => {
    const store = openProcessorRunStore(stateRoot, input.runId);
    try {
      return readExtractionReviewQueue(input, {
        store,
        authority: {
          revoked: new AbortController().signal,
          readDecision: () => ({ ...approval, action: "review" }),
        },
      });
    } finally {
      store.close();
    }
  };
  return {
    projectRoot,
    stateRoot,
    factory,
    job,
    sectionIds,
    selectJob,
    openTransport,
    readDecision,
    submit,
    review,
  };
}

it("starts and resumes one approved pinned ingestion from the real Pi command path", async () => {
  vi.stubEnv("PENNY_RUNTIME_ROLE", "primary");
  const f = await ingestionFixture();
  const notify = vi.fn<ExtensionUIContext["notify"]>();
  const launch = () =>
    runtime([], [f.factory], [], {
      cwd: f.projectRoot,
      mode: "tui",
      projectTrusted: true,
      ui: { select: async () => undefined, notify },
    });
  const command = `/${KNOWLEDGE_BASE_INGEST_COMMAND}`;
  const first = await launch();
  try {
    expect(first.session.extensionRunner.getCommand(KNOWLEDGE_BASE_INGEST_COMMAND)).toBeDefined();
    expect(first.session.getAllTools().map(({ name }) => name)).not.toContain(
      KNOWLEDGE_BASE_INGEST_COMMAND
    );
    await first.session.prompt(`${command} docs/agents/not-the-approved-job.md`);
    expect(f.selectJob).not.toHaveBeenCalled();
    await first.session.prompt(command);
    expect(f.submit.mock.calls.map(([request]) => request.attempt.sectionId)).toEqual(
      f.sectionIds.slice(0, 1)
    );
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining("Paused at the session limit"),
      "info"
    );
  } finally {
    await first.session.dispose();
  }

  const next = await launch();
  try {
    await next.session.prompt(command);
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining("nothing was published"),
      "info"
    );
    await next.session.prompt(command);
    expect(f.submit.mock.calls.map(([request]) => request.attempt.sectionId)).toEqual(f.sectionIds);
    expect(f.review()).toMatchObject({
      status: "available",
      queue: [
        {
          semantic: {
            candidates: [
              { proposal: { kind: "sense", id: "a" } },
              { proposal: { kind: "sense", id: "b" } },
              {
                proposal: {
                  kind: "claim",
                  subject: { id: "a" },
                  predicate: "lights",
                  object: { id: "b" },
                },
              },
            ],
          },
        },
      ],
      progress: { usage: { knownUnits: 2n, uncertainAttempts: 0 } },
    });
    expect(JSON.stringify(notify.mock.calls)).not.toContain("Lantern A");
    expect(queryWire).not.toHaveBeenCalled();
  } finally {
    await next.session.dispose();
  }
});

it.each([
  { mode: "rpc", projectTrusted: true, role: "primary" },
  { mode: "print", projectTrusted: true, role: "primary" },
  { mode: "tui", projectTrusted: false, role: "primary" },
  { mode: "tui", projectTrusted: true, role: "worker" },
] as const)(
  "does not expose the ingestion command in $mode (trust=$projectTrusted, role=$role)",
  async (options) => {
    vi.stubEnv("PENNY_RUNTIME_ROLE", options.role);
    const f = await ingestionFixture();
    const handle = await runtime([], [f.factory], [], {
      cwd: f.projectRoot,
      ...options,
      ui: { select: async () => undefined, notify: vi.fn() },
    });
    try {
      expect(
        handle.session.extensionRunner.getCommand(KNOWLEDGE_BASE_INGEST_COMMAND)
      ).toBeUndefined();
      expect(f.selectJob).not.toHaveBeenCalled();
    } finally {
      await handle.session.dispose();
    }
  }
);

it("runs the installed ontology command offline and refuses arguments and withdrawn trust", async () => {
  const root = await sandbox();
  const owner = await sandbox();
  const piRoot = join(await sandbox(), "@earendil-works", "pi-coding-agent");
  const job = join(owner, "ontology.json");
  execFileSync("git", ["init", "--quiet", root]);
  for (const [file, text] of [
    [join(root, "docs/agents/glossary.md"), "# Test glossary\n"],
    [join(root, "docs/agents/workflows.md"), "# Candidate source not shown in terminal\n"],
    [join(piRoot, "README.md"), "# Pi fixture\n"],
    [
      join(piRoot, "package.json"),
      JSON.stringify({ name: "@earendil-works/pi-coding-agent", version: "1.7.0" }),
    ],
  ] as const) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  }
  await writeFile(
    job,
    JSON.stringify({
      ontology: {
        version: 1,
        id: "test",
        purpose: "Find workflow prerequisites.",
        sources: [{ scope: "penny", path: "docs/agents/workflows.md" }],
        entities: [{ id: "workflow", definition: "A workflow." }],
        relations: [
          {
            id: "requires",
            from: "workflow",
            to: "workflow",
            definition: "A dependency.",
            positive: "An independent dependency.",
            negative: "Mere mention.",
          },
        ],
      },
      batches: [],
    }),
    { mode: 0o600 }
  );
  vi.stubEnv("PROJECT_ROOT", root);
  vi.stubEnv("PI_PACKAGE_DIR", piRoot);
  vi.stubEnv("PENNY_RUNTIME_ROLE", "primary");
  vi.stubEnv("PENNY_KB_PRIMARY", "1");
  vi.stubEnv("PENNY_KB_ONTOLOGY_JOB", job);
  vi.stubEnv("PENNY_KB_NEO4J_PASSWORD", undefined);
  const notify = vi.fn<ExtensionUIContext["notify"]>();
  const launch = (projectTrusted: boolean) =>
    runtime([], [operatorCommands], [], {
      cwd: root,
      mode: "tui",
      projectTrusted,
      ui: { select: async () => undefined, notify },
    });
  const untrusted = await launch(false);
  try {
    expect(untrusted.session.extensionRunner.getCommand("kb-ontology")).toBeUndefined();
  } finally {
    await untrusted.session.dispose();
  }
  const handle = await launch(true);
  try {
    await handle.session.prompt("/kb-ontology");
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining("1 new, 0 changed, 0 reused"),
      "info"
    );
    expect(JSON.stringify(notify.mock.calls)).not.toContain("Candidate source not shown");
    await handle.session.prompt("/kb-ontology other-input.json");
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining("without arguments"),
      "warning"
    );
    handle.setProjectTrusted(false);
    await handle.session.prompt("/kb-ontology");
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining("authorized idle primary"),
      "warning"
    );
    expect(queryWire).not.toHaveBeenCalled();
  } finally {
    await handle.session.dispose();
  }
});

it("refuses stale trust and a missing transfer decision without opening the adapter or provisioning SQLite", async () => {
  vi.stubEnv("PENNY_RUNTIME_ROLE", "primary");
  const f = await ingestionFixture();
  const notify = vi.fn<ExtensionUIContext["notify"]>();
  const handle = await runtime([], [f.factory], [], {
    cwd: f.projectRoot,
    mode: "tui",
    projectTrusted: true,
    ui: { select: async () => undefined, notify },
  });
  try {
    const command = `/${KNOWLEDGE_BASE_INGEST_COMMAND}`;
    handle.setProjectTrusted(false);
    await handle.session.prompt(command);
    expect(f.selectJob).not.toHaveBeenCalled();
    handle.setProjectTrusted(true);
    f.readDecision.mockReturnValue(undefined);
    await handle.session.prompt(command);
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining("exact transfer approval is unavailable"),
      "warning"
    );
    expect(f.openTransport).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
    await expect(readdir(f.stateRoot)).resolves.toEqual([]);
  } finally {
    await handle.session.dispose();
  }
});

it("rechecks terminal authority after asynchronous ingestion capture, before opening a store or adapter", async () => {
  vi.stubEnv("PENNY_RUNTIME_ROLE", "primary");
  const f = await ingestionFixture();
  const notify = vi.fn<ExtensionUIContext["notify"]>();
  const handle = await runtime([], [f.factory], [], {
    cwd: f.projectRoot,
    mode: "tui",
    projectTrusted: true,
    ui: { select: async () => undefined, notify },
  });
  const entered = Promise.withResolvers<AbortSignal>();
  const captured = Promise.withResolvers<KnowledgeBaseIngestionJob>();
  f.selectJob.mockImplementationOnce((_, signal) => {
    entered.resolve(signal);
    return captured.promise;
  });
  try {
    const running = handle.session.prompt(`/${KNOWLEDGE_BASE_INGEST_COMMAND}`);
    expect((await entered.promise).aborted).toBe(false);
    handle.setProjectTrusted(false);
    captured.resolve(f.job);
    await running;
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining("Nothing was submitted"),
      "warning"
    );
    expect(f.readDecision).not.toHaveBeenCalled();
    expect(f.openTransport).not.toHaveBeenCalled();
    await expect(readdir(f.stateRoot)).resolves.toEqual([]);
  } finally {
    captured.resolve(f.job);
    await handle.session.dispose();
  }
});

it("cancels an in-flight command on session shutdown and refuses to resubmit an uncertain attempt", async () => {
  vi.stubEnv("PENNY_RUNTIME_ROLE", "primary");
  const f = await ingestionFixture();
  const notify = vi.fn<ExtensionUIContext["notify"]>();
  const handle = await runtime([], [f.factory], [], {
    cwd: f.projectRoot,
    mode: "tui",
    projectTrusted: true,
    ui: { select: async () => undefined, notify },
  });
  const entered = Promise.withResolvers<AbortSignal>();
  const reply = Promise.withResolvers<undefined>();
  f.submit.mockImplementationOnce((_, controls) => {
    if (!controls.start()) throw new Error("Synthetic transport denied");
    entered.resolve(controls.signal);
    return reply.promise;
  });
  try {
    const command = `/${KNOWLEDGE_BASE_INGEST_COMMAND}`;
    const running = handle.session.prompt(command);
    const dispatchSignal = await entered.promise;
    await handle.session.prompt(command);
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("already running"), "warning");
    await handle.session.extensionRunner.emit({ type: "session_shutdown", reason: "reload" });
    await running;
    expect(dispatchSignal.aborted).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
    await handle.session.extensionRunner.emit({ type: "session_start", reason: "reload" });
    await handle.session.prompt(command);
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining("The checkpoint is preserved and the request was not retried"),
      "warning"
    );
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.review()).toMatchObject({
      status: "available",
      queue: [],
      progress: { usage: { uncertainAttempts: 1 } },
    });
  } finally {
    reply.resolve(undefined);
    await handle.session.dispose();
  }
});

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

it("opts in only at search display: provider ABI, exact detail, original pages and denials retain parity", async () => {
  const gatedPath = "docs/penny/gated.md";
  const longPath = "docs/agents/long-fixture.md";
  const longOriginal = `# Long fixture\r\n- [Fixture](fixture.md#fixture): MUST READ FOR fixture parity — test guidance.\r\n${"Ω 🧪 original\r\n".repeat(600)}`;
  const f = await fixture(false, {
    [gatedPath]: "# Non-disclosable heading\nNon-disclosable body.\n",
    [longPath]: longOriginal,
  });
  let allowRead = true;
  const binding = {
    audience: "catalog" as const,
    projectRoot: f.projectRoot,
    ports: { reader: f.read },
    allowRead: () => allowRead,
  };
  const full = await runtime([KNOWLEDGE_BASE_READ], [createKnowledgeBaseExtension(binding)]);
  function providerView(context: TranscriptContext, toolCallId: string) {
    const schemas = context.messages.flatMap((message) =>
      message.role === "system" ? (message.toolsAdded ?? []) : []
    );
    const tool = requireDefined(schemas.find(({ name }) => name === KNOWLEDGE_BASE_READ));
    const result = context.messages.find(
      (message) => message.role === "toolResult" && message.toolCallId === toolCallId
    );
    if (result?.role !== "toolResult") throw new Error("Provider did not receive the tool result");
    return { tool, content: result.content };
  }
  const compactView = vi.fn(providerView);
  const explicitFullView = vi.fn(providerView);
  const init = (searchResultFormat: "full" | "compact", observeProvider: typeof providerView) =>
    runtime(
      [KNOWLEDGE_BASE_READ],
      [createKnowledgeBaseExtension({ ...binding, searchResultFormat })],
      [],
      { observeProvider }
    );
  const compact = await init("compact", compactView);
  const explicitFull = await init("full", explicitFullView);
  const call = (handle: typeof full, request: Parameters<typeof fauxToolCall>[1]) =>
    handle.call(KNOWLEDGE_BASE_READ, { request });
  const search = { action: "search", query: "fixture" };
  const json = (text: string) => requireRecord(parseJson(text.slice(text.indexOf("\n") + 1)));
  async function parity(request: Parameters<typeof fauxToolCall>[1]) {
    const original = await call(full, request);
    expect(await call(compact, request)).toEqual(original);
    return original;
  }
  try {
    const baseline = await call(full, search);
    expect(await call(explicitFull, search)).toEqual(baseline);
    const actual = await call(compact, search);
    expect(baseline).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"locator":')],
    });
    expect(actual).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"closure":"not-evaluated"')],
    });
    const sourceText = requireArrayElement(baseline.texts, 0);
    const compactText = requireArrayElement(actual.texts, 0);
    expect(actual.texts).toEqual([compactSearchText(sourceText)]);
    expect(Buffer.byteLength(compactText)).toBeLessThan(Buffer.byteLength(sourceText));
    const fullOnProvider = providerView(...requireDefined(explicitFullView.mock.lastCall));
    const compactOnProvider = providerView(...requireDefined(compactView.mock.lastCall));
    expect(compactOnProvider.tool).toEqual(fullOnProvider.tool);
    expect(compactOnProvider.content).toEqual([{ type: "text", text: compactText }]);
    expect(fullOnProvider.content).toEqual([{ type: "text", text: sourceText }]);
    const fullHits = requireArray(json(sourceText).hits).map((item) => requireRecord(item));
    const compactHits = requireArray(json(compactText).hits).map((item) => requireRecord(item));
    expect(compactHits).toHaveLength(fullHits.length);
    for (const [index, hit] of compactHits.entries()) {
      const expected = requireArrayElement(fullHits, index);
      const locator = requireRecord(expected.locator);
      expect(hit).toMatchObject({
        id: expected.id,
        path: locator.path,
        digest: locator.digest,
        heading: expected.heading,
        reason: expected.reason,
        trigger: expected.trigger,
      });
      expect(hit).not.toHaveProperty("locator");
    }
    expect(compactHits).toContainEqual(
      expect.objectContaining({
        path: gatedPath,
        heading: null,
        trigger: "not-verified-by-discovery",
      })
    );
    expect(compactText).not.toContain("Non-disclosable");
    const longHit = requireDefined(compactHits.find((hit) => hit.path === longPath));
    const detail = await parity({
      action: "lookup",
      by: "section",
      value: requireString(longHit.id),
    });
    expect(detail.texts[0]).toContain('"locator":');
    expect(detail.texts[0]).toContain('"quotation":');
    expect(detail.texts[0]).not.toContain("Compact leads");
    expect((await parity({ action: "source", path })).texts[1]).toBe(original);
    const readLong = async (handle: typeof full) => {
      const first = await call(handle, { action: "source", path: longPath });
      const metadata = json(requireArrayElement(first.texts, 0));
      expect(metadata).toMatchObject({ complete: false, freshness: "verified-current" });
      const continuation = requireString(requireRecord(metadata.next).continuation);
      const next = { action: "source", path: longPath, continuation };
      expect(metadata.next).toEqual(next);
      const second = await call(handle, next);
      expect(json(requireArrayElement(second.texts, 0))).toMatchObject({ complete: true });
      return requireArrayElement(first.texts, 1) + requireArrayElement(second.texts, 1);
    };
    for (const handle of [full, compact]) expect(await readLong(handle)).toBe(longOriginal);
    expect(await parity({ action: "source", path: gatedPath })).toMatchObject({
      isError: true,
      texts: [expect.stringContaining("trusted-trigger-not-verified")],
    });

    const partial = await call(full, { ...search, limit: 1 });
    const partialText = requireArrayElement(partial.texts, 0);
    const partialCompact = requireArrayElement(
      (await call(compact, { ...search, limit: 1 })).texts,
      0
    );
    expect(partialCompact).toBe(compactSearchText(partialText));
    expect(partialCompact).not.toBe(partialText);
    expect(json(partialCompact)).toMatchObject({ status: "partial", closure: "not-evaluated" });
    vi.spyOn(f.reader, "candidates")
      .mockResolvedValueOnce({ items: [], nextAfter: null })
      .mockResolvedValueOnce({ items: [], nextAfter: null });
    const empty = await parity(search);
    expect(json(requireArrayElement(empty.texts, 0))).toMatchObject({
      status: "no-match",
      hits: [],
    });
    expect(await parity({ ...search, mode: "semantic" })).toMatchObject({
      isError: true,
      texts: [expect.stringContaining("semantic-disabled")],
    });
    expect(await parity({ ...search, searchResultFormat: "compact" })).toMatchObject({
      isError: true,
    });
    allowRead = false;
    expect(await parity(search)).toMatchObject({
      isError: true,
      texts: [expect.stringContaining("read grant unavailable")],
    });
    allowRead = true;
    await writeFile(join(f.projectRoot, path), "# Revised fixture\nChanged source.\n");
    const stale = await parity({
      action: "lookup",
      by: "section",
      value: requireString(longHit.id),
    });
    expect(stale).toMatchObject({
      isError: true,
      texts: [expect.stringContaining("indexed-corpus-changed")],
    });
    expect(await parity(search)).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"freshness":"working-copy"')],
    });
    expect((await parity({ action: "source", path })).texts[1]).toBe(
      "# Revised fixture\nChanged source.\n"
    );
    expect(f.publisher).not.toHaveBeenCalled();
  } finally {
    for (const handle of [full, compact, explicitFull]) handle.session.dispose();
  }
});

it("labels working-file reads separately until an approved deterministic refresh", async () => {
  const f = await fixture();
  const body = "# Revised guidance\nRead the violet register.\n";
  await writeFile(join(f.projectRoot, path), body);
  const handle = await runtime(
    [KNOWLEDGE_BASE_READ, KNOWLEDGE_BASE_MAINTAIN],
    [
      createKnowledgeBaseExtension({
        audience: "primary",
        projectRoot: f.projectRoot,
        ports: { reader: f.read },
        maintenance: {
          ports: { reader: f.read, publisher: f.publisher },
          allow: ({ action }) => action === "refresh",
        },
      }),
    ]
  );
  try {
    const read = () => handle.call(KNOWLEDGE_BASE_READ, { request: { action: "source", path } });
    expect(await read()).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"freshness":"working-copy"'), body],
    });
    const located = await handle.call(KNOWLEDGE_BASE_READ, {
      request: { action: "lookup", by: "path", value: path },
    });
    const searched = await handle.call(KNOWLEDGE_BASE_READ, {
      request: { action: "search", mode: "lexical", query: "violet" },
    });
    for (const found of [located, searched]) {
      expect(found.isError).toBe(false);
      expect(found.texts.join()).toContain('"freshness":"working-copy"');
      expect(found.texts.join()).toContain(path);
      expect(found.texts.join()).not.toContain("Verified current");
    }
    expect(f.publisher).not.toHaveBeenCalled();
    const refreshed = await handle.call(KNOWLEDGE_BASE_MAINTAIN, { action: "refresh" });
    expect(refreshed).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"freshness":"current"')],
    });
    expect(await read()).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"freshness":"verified-current"'), body],
    });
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

it.each(["missing", "declines", "aborted", "approves"] as const)(
  "does not substitute SDK action approval for exact removal review (%s callback)",
  async (decision) => {
    const f = await fixture(true);
    await writeFile(join(f.projectRoot, path), "# Fixture\nNew source.\n");
    const allow = vi.fn<MaintenanceBinding["allow"]>(() => true);
    const lifetime = new AbortController();
    const reviewChanges = vi.fn<NonNullable<MaintenanceBinding["reviewChanges"]>>(async () => {
      if (decision === "aborted") lifetime.abort();
      return decision !== "declines";
    });
    const handle = await runtime(
      [KNOWLEDGE_BASE_MAINTAIN],
      [
        createKnowledgeBaseExtension({
          audience: "primary",
          projectRoot: f.projectRoot,
          ports: { reader: f.read },
          maintenance: {
            ports: { reader: f.read, publisher: f.publisher },
            allow,
            signal: () => lifetime.signal,
            ...(decision === "missing" ? {} : { reviewChanges }),
          },
        }),
      ]
    );
    try {
      const outcome = await handle.call(KNOWLEDGE_BASE_MAINTAIN, { action: "refresh" });
      expect(allow).toHaveBeenCalledTimes(1);
      expect(allow).toHaveBeenCalledWith(
        expect.objectContaining({
          projectRoot: f.projectRoot,
          action: "refresh",
        })
      );
      if (decision === "missing") {
        expect(reviewChanges).not.toHaveBeenCalled();
        expect(outcome.texts.join()).toContain("enrichment-removal-review-required");
      } else {
        expect(reviewChanges).toHaveBeenCalledTimes(1);
        expect(reviewChanges).toHaveBeenCalledWith(allow.mock.calls[0]?.[0], {
          added: [],
          retained: [],
          removed: [
            expect.stringMatching(/Complete source.*source section or context no longer matches/u),
          ],
        });
        expect(outcome.texts.join()).toContain(
          {
            declines: "enrichment-review-declined",
            aborted: '"kind":"interrupted"',
            approves: '"freshness":"current"',
          }[decision]
        );
      }
      expect(outcome.isError).toBe(decision !== "approves");
      expect(outcome.texts.join()).not.toContain("Complete source");
      expect(f.publisher).toHaveBeenCalledTimes(decision === "approves" ? 1 : 0);
    } finally {
      handle.session.dispose();
    }
  }
);

it.each([
  "api-key",
  "subscription",
  "mismatched-response",
  "wrong-pin",
  "mixed-rows",
  "slow-progress",
  "stalled",
  "overall-deadline",
] as const)(
  "keeps the installed two-source pilot within its subscription and stream bounds (%s)",
  async (auth) => {
    const root = await sandbox();
    const stateRoot = await sandbox();
    const piRoot = join(await sandbox(), "@earendil-works", "pi-coding-agent");
    execFileSync("git", ["init", "--quiet", root]);
    const definitions = ["Archive", "Baseline", "Corpus", "Digest", "Evidence", "Fixture"].map(
      (label, index) => ({ label, sentence: `${label} means check ${index + 1}.` })
    );
    const details = definitions.map(({ sentence }) => sentence).join("\n");
    const guide = `## Following reading rules\nA reads B.\n${details}\n`;
    const piGuide = `## Long-lived resources and shutdown\nShutdown closes workers.\n${details}\n`;
    const selected = new Map([
      ["docs/agents/knowledge-base/documentation-graph.md", guide],
      ["package:@earendil-works/pi-coding-agent@1.7.0/docs/extensions.md", piGuide],
    ]);
    for (const [file, text] of [
      [join(root, "docs/agents/knowledge-base/documentation-graph.md"), guide],
      [join(root, "docs/agents/glossary.md"), "Excluded glossary marker."],
      [join(piRoot, "README.md"), "Excluded package README marker."],
      [join(piRoot, "docs/extensions.md"), piGuide],
      [
        join(piRoot, "package.json"),
        JSON.stringify({ name: "@earendil-works/pi-coding-agent", version: "1.7.0" }),
      ],
    ] as const) {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    const credentials = new InMemoryCredentialStore();
    const fixtureToken = "fixture-pi-oauth-token";
    await credentials.modify("openai", async () =>
      auth !== "api-key"
        ? {
            type: "oauth",
            access: fixtureToken,
            refresh: "fixture-unused-refresh",
            expires: Date.now() + 3_600_000,
          }
        : { type: "api_key", key: "sk-fixture-api-key" }
    );
    vi.stubEnv("PROJECT_ROOT", root);
    vi.stubEnv("PI_PACKAGE_DIR", piRoot);
    vi.stubEnv("PENNY_RUNTIME_ROLE", "primary");
    vi.stubEnv("PENNY_KB_PRIMARY", "1");
    vi.stubEnv("PENNY_KB_INGEST_STATE_ROOT", stateRoot);
    vi.stubEnv("PENNY_KB_NEO4J_PASSWORD", undefined);
    const modelId = "gpt-6.1-sol";
    const sends: string[] = [];
    const timed = auth === "slow-progress" || auth === "stalled" || auth === "overall-deadline";
    const firstStream = Promise.withResolvers<void>();
    const dispatch = vi.fn<typeof fetch>(async (url, init) => {
      expect(url).toBe("https://api.openai.com/v1/responses");
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${fixtureToken}`);
      const serialized = requireRecord(parseJson(requireString(init?.body)));
      expect(serialized).toMatchObject({
        model: modelId,
        store: false,
        tool_choice: "none",
        reasoning: { effort: "high" },
      });
      expect(serialized).not.toHaveProperty("max_output_tokens");
      expect(serialized).not.toHaveProperty("tools");
      expect(serialized).not.toHaveProperty("service_tier");
      const messages = requireArray(serialized.input);
      expect(messages).toHaveLength(2);
      expect(messages[0]).toEqual({ role: "developer", content: COVERAGE_CANDIDATE_PROMPT_V1 });
      const user = requireRecord(requireArrayElement(messages, 1));
      const content = requireRecord(requireArrayElement(requireArray(user.content), 0));
      const section = requireRecord(parseJson(requireString(content.text)));
      const pin = requireRecord(section.section);
      const sentPath = requireString(pin.path);
      const exactText = requireDefined(selected.get(sentPath));
      expect(section.text).toBe(exactText);
      expect(JSON.stringify(section)).not.toContain("Excluded");
      sends.push(sentPath);
      const quote = sentPath.startsWith("package:") ? "Shutdown closes workers." : "A reads B.";
      const base = pin.byteStart;
      if (typeof base !== "number") throw new Error("Pinned fixture byte start missing");
      const cite = (sentence: string) => {
        const start = exactText.indexOf(sentence);
        if (start < 0) throw new Error("Pinned fixture quote missing");
        const end = start + sentence.length;
        return [
          {
            sectionId: pin.sectionId,
            path: sentPath,
            digest: pin.digest,
            role: "support",
            quote: sentence,
            section: { start, end },
            absolute: { start: base + start, end: base + end },
          },
        ];
      };
      const evidence = cite(quote);
      const sense = (id: string, label: string, definition = quote) => ({
        kind: "sense",
        id,
        label,
        entityType: "actor",
        scope: "demo",
        definition,
        evidence: cite(definition),
      });
      const entity = (id: string) => ({ kind: "sense", id });
      const answer = JSON.stringify({
        version: 1,
        namespace: section.namespace,
        inputPin: auth === "wrong-pin" ? "foreign-response-pin" : section.inputPin,
        proposals: [
          sense("subject", quote.split(" ")[0] ?? "subject"),
          sense("object", sentPath.startsWith("package:") ? "workers" : "B"),
          // The installed coverage job must retain more than the old eight-row sampling quota.
          ...definitions.map(({ label, sentence }) => sense(label, label, sentence)),
          {
            kind: "claim",
            id: "directed",
            actor: entity("subject"),
            subject: entity("subject"),
            object: entity("object"),
            predicate: sentPath.startsWith("package:") ? "closes" : "reads",
            scope: "demo",
            mode: "event",
            force: "asserted",
            polarity: "positive",
            conditions: [],
            exceptions: [],
            evidence,
          },
          ...(auth === "mixed-rows"
            ? [{ ...sense("invalid-row", "should-not-echo-response-body"), extraField: true }]
            : []),
        ],
      });
      const item = {
        type: "message",
        id: "synthetic-msg",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: answer, annotations: [] }],
      };
      const response = { id: "synthetic-response", model: modelId };
      const events = [
        { type: "response.created", response: { ...response, status: "in_progress" } },
        {
          type: "response.output_item.added",
          output_index: 0,
          item: { ...item, content: [], status: "in_progress" },
        },
        {
          type: "response.output_text.delta",
          output_index: 0,
          content_index: 0,
          item_id: item.id,
          delta: answer,
        },
        { type: "response.output_item.done", output_index: 0, item },
        {
          type: "response.completed",
          response: {
            ...response,
            ...(auth === "mismatched-response" ? { id: "wrong-response-id" } : {}),
            status: "completed",
            output: [item],
            usage: {
              input_tokens: 32,
              output_tokens: 8,
              total_tokens: 40,
              input_tokens_details: { cached_tokens: 0 },
              output_tokens_details: { reasoning_tokens: 1 },
            },
          },
        },
      ];
      const frame = (event: { type: string }) => `data: ${JSON.stringify(event)}\n\n`;
      const frames = events.map(frame).join("");
      if (timed && sends.length === 1) {
        const signal = requireDefined(init?.signal ?? undefined);
        const bytes = new TextEncoder();
        const progress = frame({ ...response, type: "response.in_progress" });
        const stream = new ReadableStream({
          start(controller) {
            const [created, ...rest] = events;
            controller.enqueue(bytes.encode(frame(requireDefined(created))));
            const scheduled: ReturnType<typeof setTimeout>[] = [];
            const send = (time: number, data: string, done = false) => {
              scheduled.push(
                setTimeout(() => {
                  controller.enqueue(bytes.encode(data));
                  if (done) controller.close();
                }, time)
              );
            };
            signal.addEventListener(
              "abort",
              () => {
                for (const timer of scheduled) clearTimeout(timer);
                controller.error(new Error("fixture stream aborted"));
              },
              { once: true }
            );
            // Framing comments are not progress. A valid provider event is.
            send(120_000, auth === "stalled" ? ": keepalive\n\n" : progress);
            if (auth === "slow-progress") send(240_000, rest.map(frame).join(""), true);
            else if (auth === "overall-deadline") {
              for (const time of [240_000, 360_000, 470_000]) send(time, progress);
            }
            firstStream.resolve();
          },
        });
        return new Response(stream, { headers: { "content-type": "text/event-stream" } });
      }
      // Wire overhead can exceed the old 512 KiB ceiling even with a small candidate payload.
      const overhead = auth === "subscription" ? `: ${"x".repeat(200)}\n\n`.repeat(3100) : "";
      return new Response(overhead + frames, { headers: { "content-type": "text/event-stream" } });
    });
    const createDispatch = vi.spyOn(ingestionHttp, "pilotDispatch").mockReturnValue(dispatch);
    const notify = vi.fn<ExtensionUIContext["notify"]>();
    let approve = false;
    const confirm = vi.fn<ExtensionUIContext["confirm"]>(async () => true);
    const handle = await runtime([], [operatorCommands], [], {
      cwd: root,
      mode: "tui",
      projectTrusted: true,
      ui: {
        confirm,
        notify,
        select: async (_title, choices) => (approve ? choices[1] : choices[0]),
      },
      credentials,
    });
    try {
      await handle.session.prompt("/kb-ingest");
      if (auth === "api-key") {
        expect(confirm).not.toHaveBeenCalled();
        expect(createDispatch).not.toHaveBeenCalled();
        expect(await readdir(stateRoot)).toEqual([]);
        expect(notify).toHaveBeenCalledWith(expect.stringContaining("subscription"), "warning");
        return;
      }
      expect(confirm.mock.calls.map(([, page]) => page).join("\n")).toContain(
        "Shutdown closes workers."
      );
      expect(createDispatch).not.toHaveBeenCalled();
      expect(await readdir(stateRoot)).toEqual([]);
      approve = true;
      if (timed) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const running = handle.session.prompt("/kb-ingest");
      if (timed) {
        await firstStream.promise;
        await vi.advanceTimersByTimeAsync(
          auth === "overall-deadline" ? 480_000 : auth === "stalled" ? 180_000 : 240_000
        );
      }
      await running;
      if (timed) vi.useRealTimers();
      expect(createDispatch).toHaveBeenCalledTimes(1);
      expect(await readdir(stateRoot)).toEqual(["ingestion-runs"]);
      if (auth === "mismatched-response" || auth === "stalled" || auth === "overall-deadline") {
        expect(sends).toEqual([...selected.keys()].slice(0, 1));
        const diagnostic = {
          "mismatched-response": "did not match the requested model or response identity",
          stalled: "stalled without progress (1 provider events received)",
          "overall-deadline": "overall deadline after 5 provider events",
        }[auth];
        expect(notify).toHaveBeenCalledWith(expect.stringContaining(diagnostic), "warning");
        expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("uncertain"), "warning");
        await handle.session.prompt("/kb-ingest");
        expect(dispatch).toHaveBeenCalledTimes(1);
        return;
      }
      expect(sends).toEqual([...selected.keys()]);
      expect(notify).toHaveBeenLastCalledWith(
        expect.stringContaining("nothing was published"),
        "info"
      );
      const disposition =
        auth === "wrong-pin"
          ? "failed"
          : auth === "mixed-rows"
            ? "partial"
            : "results-awaiting-review";
      const totals =
        auth === "wrong-pin"
          ? "entities: 0; pending directed claims: 0"
          : "entities: 16; pending directed claims: 2";
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining(
          `Following reading rules: ${disposition}; Long-lived resources and shutdown: ${disposition}. Pending ${totals}. 80 metered tokens; uncertain attempts: 0.`
        ),
        "info"
      );
      if (auth === "wrong-pin") {
        expect(notify).toHaveBeenCalledWith(expect.stringContaining("pin-mismatch"), "warning");
        expect(JSON.stringify(notify.mock.calls)).not.toContain("foreign-response-pin");
      }
      expect(JSON.stringify(notify.mock.calls)).not.toContain("should-not-echo-response-body");
      await handle.session.prompt("/kb-ingest");
      expect(dispatch).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(notify.mock.calls)).not.toContain(fixtureToken);
      expect(queryWire).not.toHaveBeenCalled();
    } finally {
      if (timed) vi.useRealTimers();
      handle.session.dispose();
    }
  }
);

it("keeps operator commands and excludes graph tools even with a configured trusted primary", async () => {
  const f = await installedFixture();
  const handle = await runtime(
    ["read", "tool_search"],
    [createToolSearchExtension(), operatorCommands],
    [],
    {
      cwd: f.projectRoot,
      mode: "tui",
      ui: terminal().ui,
      projectTrusted: true,
    }
  );
  try {
    const { session } = handle;
    expect(session.extensionRunner.getCommand("kb-enrich")).toBeDefined();
    const retired = [KNOWLEDGE_BASE_READ, KNOWLEDGE_BASE_MAINTAIN];
    expect(session.getAllTools().filter(({ name }) => name.startsWith("knowledge_base_"))).toEqual(
      []
    );
    session.setActiveToolsByName(["read", "tool_search", ...retired]);
    expect(session.getActiveToolNames().sort()).toEqual(["read", "tool_search"]);
    for (const name of retired) {
      const search = await handle.call("tool_search", { query: name });
      expect(search.isError).toBe(false);
      expect(search.texts.join("\n")).not.toContain("knowledge_base_");
      expect(session.getActiveToolNames()).not.toContain(name);
      expect((await handle.call(name, {})).isError).toBe(true);
    }
    await session.reload();
    expect(session.getAllTools().filter(({ name }) => name.startsWith("knowledge_base_"))).toEqual(
      []
    );
    expect(f.publish).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it.each(["full", "compact"] as const)(
  "gates SDK semantic ranking and forwards model usage in %s format",
  async (searchResultFormat) => {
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
          searchResultFormat,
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
      const text = requireArrayElement(result.texts, 0);
      expect(text).toContain('"basis":"lexical-seeded-sdk-chat"');
      if (searchResultFormat === "compact") {
        expect(text).toContain("Compact leads");
        expect(text).not.toContain('"locator":');
      } else {
        expect(text).toContain('"locator":');
        expect(text).not.toContain("Compact leads");
      }
      expect(authorize).toHaveBeenCalledTimes(2);
    } finally {
      handle.session.dispose();
    }
  }
);

async function installedFixture(paper = "Paper form 🧾 only.") {
  const { projectRoot } = await fixture();
  const home = await sandbox();
  const account = { ...os.userInfo(), homedir: home };
  vi.spyOn(os, "userInfo").mockReturnValue(account);
  const depending = "docs/agents/dependent.md";
  const old = `# Fixture\r\n${paper}\r\n`;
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
  vi.stubEnv("PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS", undefined);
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
    dependentId: idFor(depending),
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
  const confirm = vi.fn<ExtensionUIContext["confirm"]>(async (title) =>
    title.startsWith("KB disclosure review") ? allow : true
  );
  const notify = vi.fn<ExtensionUIContext["notify"]>();
  return {
    ui: { select, confirm, notify },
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

it("runs the isolated SDK refresh and impact entrypoints with fixture templates; denies stale and gated reviews", async () => {
  const f = await installedFixture();
  const t = terminal();
  const handle = await runtime(undefined, [graphFixture], [], {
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
    expect(refused).toMatchObject({
      isError: true,
      texts: [expect.stringContaining('"kind":"refused"')],
    });
    expect(t.ui.select.mock.calls.map(([, options]) => options)).toEqual([
      ["Cancel", "Approve refresh once"],
    ]);
    expect(t.ui.confirm).not.toHaveBeenCalled();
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
    expect(t.ui.select).toHaveBeenCalledTimes(2);
    expect(t.ui.confirm).not.toHaveBeenCalled();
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
    const handle = await runtime([KNOWLEDGE_BASE_READ], [graphFixture], [], {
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
  const restricted = await runtime([], [operatorCommands], [], {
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
  let quote = "Paper form 🧾 only.";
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
    quote: (value: string) => {
      quote = value;
    },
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
                text: JSON.stringify([
                  { kind: "span", evidence: { id: "s1", quote } },
                  { kind: "span", evidence: { id: "s1", quote: "invented text" } },
                ]),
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
  const handle = await runtime(undefined, [graphFixture], [], {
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
    expect(t.ui.confirm.mock.calls.map(([, body]) => body).join("\n")).toContain(
      `openai/${TERRA_MODEL_ID}`
    );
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

it("pages the exact enrichment candidate before one approval and keeps quotes out of automatic output", async () => {
  const controls = [String.fromCodePoint(0x202e), String.fromCodePoint(0x1b)];
  const oldQuote = `Paper form 🧾${controls[0]} only.${controls[1]}`;
  const newQuote = "Portal form 🧾 only.";
  const retainedQuote = "See the [form guidance]";
  const f = await installedFixture(oldQuote);
  vi.stubEnv("PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS", "1");
  const t = terminal();
  t.approvePublication();
  const models = installedModels();
  const promptEvents = vi.fn<(title: string | undefined) => void>();
  const audit: ExtensionFactory = (pi) => {
    pi.on("ui_prompt_start", (event) => {
      promptEvents(event.title);
    });
  };
  const handle = await runtime(undefined, [graphFixture, audit], [], {
    cwd: f.projectRoot,
    mode: "tui",
    ui: t.ui,
    configureModel: models.configureModel,
  });
  try {
    models.quote(oldQuote);
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
    models.quote(retainedQuote);
    await handle.session.prompt(`/kb-enrich ${f.dependentId}`);
    expect(f.publish).toHaveBeenCalledTimes(2);
    await f.edit();
    models.quote(newQuote);
    t.ui.select.mockClear();
    t.ui.confirm.mockClear();
    t.ui.notify.mockClear();
    promptEvents.mockClear();
    const before = f.current().ref;
    t.ui.select.mockResolvedValueOnce("Cancel");
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
    expect(f.current().ref).toEqual(before);
    expect(f.publish).toHaveBeenCalledTimes(2);
    expect(t.ui.select).toHaveBeenCalledTimes(1);
    expect(t.ui.select).toHaveBeenCalledWith(
      "KB enrich publication review",
      ["Cancel", "Publish checked batch once"],
      expect.anything()
    );
    const pages = t.ui.confirm.mock.calls;
    expect(pages.length).toBeGreaterThan(1);
    for (const [index, [title, body]] of pages.entries()) {
      expect(title).toContain(`(${index + 1}/${pages.length})`);
      expect(Array.from(body).length).toBeLessThanOrEqual(420);
      for (const control of controls) expect(body).not.toContain(control);
    }
    const display = pages.map(([, body]) => body).join("\n");
    expect(display).toContain("Added: 1 · Retained: 1 · Removed: 1");
    expect(display).toContain("Checked batch: 1 selected, 1 admitted, 0 rejected, 1 ignored.");
    expect(display).toMatch(/Added[^\n]*\n[^\n]*Portal form 🧾 only\./u);
    expect(display).toMatch(/Retained[^\n]*\n[^\n]*See the \[form guidance\]/u);
    expect(display).toMatch(
      /Removed[^\n]*\n[^\n]*Paper form 🧾\\u\{202e\} only\.\\u001b.*source section or context no longer matches/u
    );
    expect(t.ui.notify).toHaveBeenLastCalledWith(
      expect.stringContaining("publication-denied"),
      "warning"
    );

    await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
    expect(t.ui.select).toHaveBeenCalledTimes(2);
    expect(f.publish).toHaveBeenCalledTimes(3);
    expect(f.current().data.edges.filter(({ kind }) => kind === "model-span")).toHaveLength(2);
    expect(t.ui.notify).toHaveBeenLastCalledWith(
      expect.stringContaining('"freshness":"current"'),
      "info"
    );
    expect(promptEvents).toHaveBeenCalled();
    expect(
      JSON.stringify([t.ui.notify.mock.calls, promptEvents.mock.calls, handle.session.messages])
    ).not.toMatch(
      /Portal form|Paper form|form guidance|source section or context no longer matches/u
    );
  } finally {
    handle.session.dispose();
  }
});

it.each(["refresh", "rebuild"] as const)(
  "reviews removals in the actual installed %s, without sending a batch",
  async (action) => {
    const { f, handle, models, t } = await enrichmentFixture("1");
    try {
      t.approvePublication();
      await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
      await f.edit();
      t.ui.select.mockClear();
      t.ui.confirm.mockClear();
      const maintain = () => handle.call(KNOWLEDGE_BASE_MAINTAIN, { action });
      const before = f.current().ref;
      const declined = await maintain();
      expect(declined).toMatchObject({
        isError: true,
        texts: [expect.stringContaining("enrichment-review-declined")],
      });
      expect(f.current().ref).toEqual(before);
      expect(f.publish).toHaveBeenCalledTimes(1);
      const display = t.ui.confirm.mock.calls.map(([, body]) => body).join("\n");
      expect(display).toContain("Added: 0 · Retained: 0 · Removed: 1");
      expect(display).toContain("Paper form 🧾 only.");
      expect(display).toContain("source section or context no longer matches");
      t.allow();
      const accepted = await maintain();
      expect(accepted).toMatchObject({
        isError: false,
        texts: [expect.stringContaining('"freshness":"current"')],
      });
      expect(t.ui.select.mock.calls.map(([title, options]) => [title, options])).toEqual(
        Array.from({ length: 2 }, () => [
          `KB ${action} publication review`,
          ["Cancel", `Approve ${action} once`],
        ])
      );
      expect(declined.texts.join() + accepted.texts.join()).not.toMatch(
        /Paper form|source section or context no longer matches/u
      );
      expect(f.publish).toHaveBeenCalledTimes(2);
      expect(f.current().data.edges.some(({ kind }) => kind === "model-span")).toBe(false);
      expect(models.dispatched).toHaveBeenCalledTimes(1);
    } finally {
      handle.session.dispose();
    }
  }
);

it("rechecks the deterministic candidate after the installed approval and skips the dialog on no-op", async () => {
  const { f, handle, models, t } = await enrichmentFixture("1");
  try {
    const refresh = () => handle.call(KNOWLEDGE_BASE_MAINTAIN, { action: "refresh" });
    expect(await refresh()).toMatchObject({
      isError: false,
      texts: [expect.stringContaining('"kind":"unchanged"')],
    });
    expect(t.ui.select).not.toHaveBeenCalled();
    await f.edit();
    t.ui.select.mockImplementationOnce(async (_title, options) => {
      await writeFile(join(f.projectRoot, path), "# Fixture\nNew edit while reviewing.\n");
      return options.at(-1);
    });
    expect(await refresh()).toMatchObject({
      isError: true,
      texts: [expect.stringContaining('"kind":"stale"')],
    });
    expect(t.ui.select).toHaveBeenCalledTimes(1);
    expect(f.publish).not.toHaveBeenCalled();
    expect(models.dispatched).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it.each(["cancel page", "wrong action", "head moved", "trust revoked"] as const)(
  "withholds an installed rebuild during diff review when %s",
  async (scenario) => {
    const { f, handle, models, t } = await enrichmentFixture("1");
    try {
      t.approvePublication();
      await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
      t.ui.select.mockClear();
      t.ui.confirm.mockClear();
      if (scenario === "cancel page") {
        t.ui.confirm.mockResolvedValueOnce(false);
      } else {
        t.ui.select.mockImplementationOnce(async (_title, options) => {
          if (scenario === "head moved") f.moveHead();
          if (scenario === "trust revoked") handle.setProjectTrusted(false);
          return scenario === "wrong action" ? "Approve refresh once" : options.at(-1);
        });
      }
      const result = await handle.call(KNOWLEDGE_BASE_MAINTAIN, { action: "rebuild" });
      expect(result).toMatchObject({
        isError: true,
        texts: [
          expect.stringContaining(
            scenario === "head moved" ? '"kind":"conflict"' : "enrichment-review-declined"
          ),
        ],
      });
      expect(t.ui.confirm.mock.calls.map(([, body]) => body).join("\n")).toContain(
        "Added: 0 · Retained: 1 · Removed: 0"
      );
      expect(t.ui.select).toHaveBeenCalledTimes(scenario === "cancel page" ? 0 : 1);
      expect(f.publish).toHaveBeenCalledTimes(1);
      expect(models.dispatched).toHaveBeenCalledTimes(1);
    } finally {
      handle.session.dispose();
    }
  }
);

async function enrichmentFixture(flag: string, modelId = TERRA_MODEL_ID) {
  const f = await installedFixture();
  vi.stubEnv("PENNY_KB_ENRICHMENT_MODEL_ID", modelId);
  vi.stubEnv("PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS", flag);
  const t = terminal();
  const models = installedModels(modelId);
  const handle = await runtime(undefined, [graphFixture], [], {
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
      expect(t.ui.confirm.mock.calls[0]?.[0]).toContain("KB disclosure review");
      expect(t.ui.select).not.toHaveBeenCalled();
      expect(models.dispatched).not.toHaveBeenCalled();
      expect(f.publish).not.toHaveBeenCalled();
    } finally {
      handle.session.dispose();
    }
  }
);

it("does not carry legacy Codex disclosure permission over to OpenAI", async () => {
  const { f, handle, models, t } = await enrichmentFixture("0");
  vi.stubEnv("PENNY_KB_TERRA_PUBLIC_DOCS", "1");
  try {
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
    expect(t.ui.confirm.mock.calls[0]?.[0]).toContain("KB disclosure review");
    expect(models.dispatched).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it("withholds publication if standing authority is revoked in flight", async () => {
  const { f, handle, models, t } = await enrichmentFixture("1");
  try {
    models.dispatched.mockImplementationOnce(() => {
      vi.stubEnv("PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS", "0");
    });
    t.approvePublication();
    await handle.session.prompt(`/kb-enrich ${f.sectionId}`);
    expect(models.dispatched).toHaveBeenCalledTimes(1);
    expect(t.ui.select).not.toHaveBeenCalled();
    expect(t.ui.confirm).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  } finally {
    handle.session.dispose();
  }
});

it("fails closed on unsupported selectors, inexact catalogs, or an unavailable exact Qwen model", async () => {
  const f = await installedFixture();
  const t = readTerminal();
  const models = installedModels();
  const handle = await runtime(undefined, [graphFixture], [], {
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
  const handle = await runtime(undefined, [graphFixture], [], {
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
  const handle = await runtime(undefined, [graphFixture], [], {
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
    const fullText = requireArrayElement(result.texts, 0);
    expect(fullText).toContain('"basis":"hybrid-rrf-qwen"');
    expect(fullText).not.toContain("Compact leads");
    const replay = compactSearchText(fullText);
    expect(Buffer.byteLength(replay)).toBeLessThan(Buffer.byteLength(fullText));
    expect(replay).toContain('"basis":"hybrid-rrf-qwen"');
    const denseId = f.pack.vectors[0].id;
    expect(replay).toContain(`{"id":"${denseId}","denseRank":1}`);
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
  const handle = await runtime(undefined, [graphFixture], [], {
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
