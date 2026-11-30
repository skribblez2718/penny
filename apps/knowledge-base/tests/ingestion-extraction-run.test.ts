import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InMemoryCredentialStore } from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  captureInventory,
  type CaptureOriginal,
  type CaptureSourceKey,
} from "../src/ingestion/capture.js";
import {
  describeExtractionRun,
  readExtractionReviewQueue,
  runExtractionSession,
  type ExtractionRunInput,
  type ExtractionRunProposal,
  type ExtractionUseDecision,
} from "../src/ingestion/extraction-run.js";
import {
  describeOpenAIExtractionBinding,
  openOpenAIExtraction,
  type OpenAIExtractionQualification,
} from "../src/ingestion/openai-extraction.js";
import type { ProcessorTransport } from "../src/ingestion/processor-contract.js";
import { openProcessorRunStore, type ProcessorRunStore } from "../src/ingestion/run-store.js";
import { sha256 } from "../src/provenance-source.js";

const fakeProject = "synthetic-api-project";
const fakeKey = "sk-synthetic-offline-only";
const modelId = "synthetic-selected-openai-model";
const quote = "Écho is a lamp. 🕯";
const grammar = { vocabulary: "SYNTHETIC_VOCABULARY_ONLY", omitted: "SYNTHETIC_UNSELECTED_ONLY" };

function original(
  key: CaptureSourceKey,
  role: CaptureOriginal["role"],
  text: string
): CaptureOriginal {
  const bytes = Buffer.from(text);
  return {
    key,
    role,
    revision: "synthetic-revision",
    digest: sha256(text),
    byteLength: bytes.length,
    bytes,
  };
}

function qualification(expiresAt = Date.now() + 60_000): OpenAIExtractionQualification {
  return {
    modelId,
    revision: "synthetic-qualification",
    expiresAt: expiresAt,
    reasoning: "high",
    inputTokenCeiling: 4096,
    maxOutputTokens: 256,
    maxRequestBytes: 8192,
    maxStreamBytes: 16384,
    timeoutMs: 2000,
    spendUnit: "synthetic-spend",
    inputPrice: 2,
    outputPrice: 5,
  };
}

function fixture(config = qualification()): ExtractionRunInput {
  const guide = original(
    {
      namespace: "package",
      packageName: "@earendil-works/synthetic",
      packageVersion: "1.2.3",
      path: "README.md",
    },
    "source",
    `# Omitted\r\n${grammar.omitted}\r\n# Alpha\r\n${quote}\r\n# Middle\r\n${quote}\r\n# Omega\r\n${quote}\r\n`
  );
  const terms = original(
    { namespace: "penny", path: "docs/agents/glossary.md" },
    "vocabulary",
    grammar.vocabulary
  );
  const originals = [guide, terms];
  const manifest = {
    kind: "release" as const,
    members: originals.map(({ key, role, revision, digest, byteLength }) => ({
      key,
      role,
      revision,
      digest,
      byteLength,
    })),
  };
  const { sections } = captureInventory(manifest, originals);
  return {
    runId: "synthetic-extraction-run",
    namespace: "test-extraction",
    manifest,
    originals,
    pins: { baseline: "synthetic-baseline", config: "synthetic-config" },
    sectionIds: ["Omega", "Alpha", "Middle"].map((name) => {
      const section = sections.find(({ heading }) => heading === name);
      if (!section) throw new Error("Missing synthetic section");
      return section.id;
    }),
    vocabulary: {
      entityTypes: new Set(["lamp"]),
      relationships: new Map(),
      reviewedSenses: new Map(),
    },
    binding: describeOpenAIExtractionBinding(config, fakeProject),
    policy: {
      maxSubmissions: 3,
      maxInputBytes: 10000,
      maxInputBytesPerSubmission: 2000,
      maxResponseBytes: 4096,
      maxProposals: 2,
      usageUnit: "tokens",
      maxUsagePerSubmission: 4352,
      maxUsage: 13056,
      spendUnit: "synthetic-spend",
      maxSpendPerSubmission: 9472,
      maxSpend: 28416,
    },
  };
}

async function runtimeWithCatalog(exact = true) {
  const runtime = await ModelRuntime.create({
    modelsPath: null,
    allowModelNetwork: false,
    refreshOnCreate: false,
    credentials: new InMemoryCredentialStore(),
  });
  if (exact) {
    // Test catalog metadata only. Pi's serializer and SSE consumer still run unchanged.
    runtime.registerProvider("openai", {
      baseUrl: "https://api.openai.com/v1",
      api: "openai-responses",
      models: [
        {
          id: modelId,
          name: "Synthetic OpenAI fixture",
          reasoning: true,
          input: ["text"],
          contextWindow: 4096,
          maxTokens: 512,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          compat: { supportsExplicitPromptCacheMode: true },
        },
      ],
    });
  }
  return runtime;
}

const wirePayload = Type.Object({ model: Type.String(), input: Type.Array(Type.Unknown()) });
const userInput = Type.Object({
  role: Type.Literal("user"),
  content: Type.Tuple([Type.Object({ type: Type.Literal("input_text"), text: Type.String() })]),
});
const sectionBody = Type.Object({
  namespace: Type.String(),
  inputPin: Type.String(),
  section: Type.Object({
    sectionId: Type.String(),
    path: Type.String(),
    digest: Type.String(),
    byteStart: Type.Number(),
  }),
  text: Type.String(),
});

function decodeWire(url: string | URL | Request, init?: RequestInit): Static<typeof sectionBody> {
  if (url !== "https://api.openai.com/v1/responses" || typeof init?.body !== "string")
    throw new Error("Missing expected isolated POST");
  const wire: unknown = JSON.parse(init.body);
  if (
    !Value.Check(wirePayload, wire) ||
    wire.model !== modelId ||
    wire.input.length !== 2 ||
    !Value.Check(userInput, wire.input[1])
  )
    throw new Error("Unexpected extraction wire format");
  expect(init.body).not.toContain(grammar.vocabulary);
  expect(init.body).not.toContain(grammar.omitted);
  expect(init.body).not.toContain(fakeProject);
  expect(init.body).not.toContain(fakeKey);
  const payload: unknown = JSON.parse(wire.input[1].content[0].text);
  if (!Value.Check(sectionBody, payload)) throw new Error("Missing captured section body");
  return payload;
}

function response(
  payload: Static<typeof sectionBody>,
  kind: "zero" | "partial" | "over-output" = "zero"
) {
  const {
    namespace,
    inputPin,
    section: { byteStart, sectionId, path, digest },
    text,
  } = payload;
  const start = Buffer.byteLength(text.slice(0, text.indexOf(quote)));
  const end = start + Buffer.byteLength(quote);
  const evidence = {
    sectionId,
    path,
    digest,
    quote,
    role: "support",
    section: { start, end },
    absolute: { start: byteStart + start, end: byteStart + end },
  };
  const proposal = {
    kind: "sense",
    id: "lamp",
    entityType: "lamp",
    label: "Écho",
    scope: "room",
    definition: "Synthetic lamp",
    evidence: [evidence],
  };
  const proposals =
    kind === "partial"
      ? [
          proposal,
          {
            ...proposal,
            id: "unsupported",
            evidence: [{ ...evidence, quote: "Not in the captured section" }],
          },
        ]
      : [];
  const answer = JSON.stringify({ version: 1, namespace, inputPin, proposals });
  const item = {
    type: "message",
    id: "message",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text: answer, annotations: [] }],
  };
  const root = { id: "synthetic-response", model: modelId };
  const output = kind === "over-output" ? 257 : 8;
  const events = [
    { type: "response.created", response: { ...root, status: "in_progress" } },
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
        ...root,
        status: "completed",
        service_tier: "default",
        output: [item],
        usage: {
          input_tokens: 32,
          output_tokens: output,
          total_tokens: 32 + output,
          input_tokens_details: { cached_tokens: 0 },
          output_tokens_details: { reasoning_tokens: 1 },
        },
      },
    },
  ];
  const sse = events
    .map(
      (event, sequence_number) => `data: ${JSON.stringify({ ...event, sequence_number })}\r\n\r\n`
    )
    .join("");
  return new Response(sse, { headers: { "content-type": "text/event-stream" } });
}

function approval(
  proposal: ExtractionRunProposal,
  action: ExtractionUseDecision["action"] = "transfer"
): ExtractionUseDecision {
  return {
    action,
    runPin: proposal.scope.runPin,
    recipient: { ...proposal.recipient },
    notBefore: Date.now() - 1000,
    expiresAt: Date.now() + 60_000,
  };
}

const roots: string[] = [];
const stores: ProcessorRunStore[] = [];
const blockedNetwork = vi.fn<typeof fetch>(() =>
  Promise.reject(new Error("No network in extraction tests"))
);
beforeEach(() => vi.stubGlobal("fetch", blockedNetwork));
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(blockedNetwork).not.toHaveBeenCalled();
  blockedNetwork.mockClear();
});

async function harness(fixedInput?: ExtractionRunInput, exactCatalog = true) {
  const config = qualification(fixedInput?.binding.expiresAt);
  const input = fixedInput ?? fixture(config);
  const root = mkdtempSync(join(realpathSync(tmpdir()), "penny-extraction-run-"));
  roots.push(root);
  const open = () => {
    const store = openProcessorRunStore(root, input.runId);
    stores.push(store);
    return store;
  };
  const proposal = describeExtractionRun(input);
  const runtime = await runtimeWithCatalog(exactCatalog);
  const revocation = new AbortController();
  const cancellation = new AbortController();
  const current = vi.fn<() => unknown>(() => approvalRecord);
  const approvalRecord = approval(proposal);
  const endpoint = vi.fn<typeof fetch>(async (url, init) => response(decodeWire(url, init)));
  const openAdapter = (projectRef = fakeProject) =>
    openOpenAIExtraction(config, fakeProject, {
      credential: { projectRef, apiKey: fakeKey },
      runtime,
      fetch: endpoint,
    });
  const deps = {
    authority: { revoked: revocation.signal, readDecision: current },
    openTransport: () => openAdapter(),
    cancelled: cancellation.signal,
    maxNewSections: input.sectionIds.length,
  };
  return {
    input,
    proposal,
    runtime,
    revocation,
    cancellation,
    current,
    endpoint,
    openAdapter,
    deps,
    open,
    approvalRecord,
    async run(maxNewSections = deps.maxNewSections) {
      const store = open();
      try {
        return await runExtractionSession(input, { ...deps, maxNewSections, store });
      } finally {
        store.close();
      }
    },
    review(decision: unknown = approval(proposal, "review"), reviewInput = input) {
      const store = open();
      try {
        return readExtractionReviewQueue(reviewInput, {
          store,
          authority: { revoked: new AbortController().signal, readDecision: () => decision },
        });
      } finally {
        store.close();
      }
    },
  };
}

describe("trusted-primary extraction with a real capture, Pi adapter, and SQLite", () => {
  it("resumes the exact ordered selection without replay; keeps partial candidates in the protected queue", async () => {
    const h = await harness();
    const sent: string[] = [];
    h.endpoint.mockImplementation(async (url, init) => {
      const body = decodeWire(url, init);
      expect(body.section.path).toBe("package:@earendil-works/synthetic@1.2.3/README.md");
      expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${fakeKey}`);
      const heading = ["Omega", "Alpha", "Middle"][sent.length];
      expect(body.text).toBe(`# ${heading}\r\n${quote}\r\n`);
      sent.push(body.section.sectionId);
      return response(body, sent.length === 1 ? "partial" : "zero");
    });
    expect(await h.run(1)).toEqual({ status: "session-limit" });
    expect(sent).toEqual(h.input.sectionIds.slice(0, 1));
    expect(h.review(h.approvalRecord)).toEqual({ status: "authority-denied" });
    const intermediate = h.review();
    expect(intermediate).toMatchObject({
      status: "available",
      queue: [
        {
          semantic: {
            status: "partial",
            candidates: [{ proposal: { id: "lamp", evidence: [{ quote }] } }],
          },
        },
      ],
      progress: { usage: { knownUnits: 40n, knownSpend: 104n, uncertainAttempts: 0 } },
    });
    expect(await h.run()).toEqual({ status: "selection-finished" });
    expect(await h.run()).toEqual({ status: "selection-finished" });
    expect(sent).toEqual(h.input.sectionIds);
    const reviewed = h.review();
    if (reviewed.status !== "available" || intermediate.status !== "available")
      throw new Error("Protected queue missing");
    expect(reviewed.queue).toEqual(intermediate.queue);
    expect(reviewed.progress).toEqual({
      sections: h.input.sectionIds.map((sectionId, index) => ({
        sectionId,
        attempts: 1,
        disposition: index === 0 ? "partial" : "valid-zero-awaiting-review",
      })),
      usage: {
        knownUnits: 120n,
        knownSpend: 312n,
        uncertainAttempts: 0,
        usageUnit: "tokens",
        spendUnit: "synthetic-spend",
      },
    });
    expect(h.endpoint).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["missing", () => undefined],
    ["wrong proposal", (a: ExtractionUseDecision) => ({ ...a, runPin: "different-pin" })],
    [
      "wrong recipient project",
      (a: ExtractionUseDecision) => ({
        ...a,
        recipient: { ...a.recipient, projectRef: "other-project" },
      }),
    ],
    [
      "wrong provider",
      (a: ExtractionUseDecision) => ({ ...a, recipient: { ...a.recipient, provider: "other" } }),
    ],
    [
      "wrong API",
      (a: ExtractionUseDecision) => ({ ...a, recipient: { ...a.recipient, api: "other" } }),
    ],
    [
      "wrong endpoint",
      (a: ExtractionUseDecision) => ({
        ...a,
        recipient: { ...a.recipient, endpoint: "https://example.invalid/" },
      }),
    ],
    [
      "wrong model",
      (a: ExtractionUseDecision) => ({
        ...a,
        recipient: { ...a.recipient, modelId: "different-model" },
      }),
    ],
    ["future", (a: ExtractionUseDecision) => ({ ...a, notBefore: a.expiresAt - 1 })],
    ["expired", (a: ExtractionUseDecision) => ({ ...a, expiresAt: Date.now() })],
    ["review only", (a: ExtractionUseDecision) => ({ ...a, action: "review" })],
    [
      "unavailable host decision",
      () => {
        throw new Error("No decision");
      },
    ],
  ] as const)("denies %s approval before checking the store or SDK", async (_name, change) => {
    const h = await harness();
    h.current.mockImplementation(() => change(h.approvalRecord));
    const store = h.open();
    const load = vi.spyOn(store, "load");
    const sdk = vi.spyOn(h.runtime, "getPhysicalModel");
    expect(await runExtractionSession(h.input, { ...h.deps, store })).toEqual({
      status: "authority-denied",
    });
    expect(load).not.toHaveBeenCalled();
    expect(sdk).not.toHaveBeenCalled();
    expect(h.endpoint).not.toHaveBeenCalled();
  });

  it("binds order, build pins, budget, and project to approval and rejects changed pins on resume", async () => {
    const h = await harness();
    expect(await h.run(1)).toEqual({ status: "session-limit" });
    const variants = [
      { ...h.input, sectionIds: [...h.input.sectionIds].reverse() },
      { ...h.input, pins: { ...h.input.pins, baseline: "other-baseline" } },
      { ...h.input, policy: { ...h.input.policy, maxSubmissions: 2 } },
      {
        ...h.input,
        binding: {
          ...h.input.binding,
          recipient: { ...h.input.binding.recipient, projectRef: "other-project" },
        },
      },
    ];
    for (const input of variants) {
      const changed = describeExtractionRun(input);
      expect(changed.scope.runPin).not.toBe(h.proposal.scope.runPin);
      const store = h.open();
      expect(await runExtractionSession(input, { ...h.deps, store })).toEqual({
        status: "authority-denied",
      });
    }
    const reordered = variants[0];
    if (!reordered) throw new Error("Missing reordered test input");
    h.current.mockReturnValue(approval(describeExtractionRun(reordered)));
    expect(await runExtractionSession(reordered, { ...h.deps, store: h.open() })).toEqual({
      status: "checkpoint-unavailable",
    });
    expect(h.endpoint).toHaveBeenCalledTimes(1);
  });

  it("dispatches through a different qualified provider with a new pin and approval", async () => {
    const h = await harness();
    expect(await h.run(1)).toEqual({ status: "session-limit" });
    const recipient = {
      provider: "synthetic-local",
      api: "synthetic-candidate",
      endpoint: "http://127.0.0.1:41321/extract",
      modelId: "selected-local-model",
      projectRef: "selected-local-service",
    };
    const binding = {
      ...h.input.binding,
      recipient,
      selection: {
        adapter: "synthetic-adapter",
        version: "semantic-candidate-v1",
        config: "alternate-qualified-config",
        recipient: "synthetic-local:selected-local-model",
      },
    };
    const switched = { ...h.input, binding };
    const next = describeExtractionRun(switched);
    expect(next.recipient).toEqual(recipient);
    expect(next.scope.runPin).not.toBe(h.proposal.scope.runPin);
    const submit = vi.fn<ProcessorTransport["submit"]>(async (request, controls) => {
      const data: unknown = JSON.parse(request.body);
      if (!Value.Check(sectionBody, data) || !controls.start())
        throw new Error("synthetic refusal");
      const { namespace, inputPin } = data;
      return {
        status: "complete",
        bytes: Buffer.from(JSON.stringify({ version: 1, namespace, inputPin, proposals: [] })),
        usage: { knownUnits: 1, knownSpend: 0, uncertain: false },
      };
    });
    const transport: ProcessorTransport = { binding: () => binding.selection, submit };
    const openTransport = vi.fn(() => ({ status: "ready" as const, recipient, transport }));
    expect(
      await runExtractionSession(switched, { ...h.deps, openTransport, store: h.open() })
    ).toEqual({ status: "authority-denied" });
    expect(openTransport).not.toHaveBeenCalled();
    h.current.mockReturnValue(approval(next));
    expect(
      await runExtractionSession(switched, { ...h.deps, openTransport, store: h.open() })
    ).toEqual({ status: "checkpoint-unavailable" });
    expect(submit).not.toHaveBeenCalled();

    const fresh = await harness({ ...switched, runId: "synthetic-selected-provider" });
    expect(
      await runExtractionSession(fresh.input, {
        ...fresh.deps,
        openTransport,
        maxNewSections: 1,
        store: fresh.open(),
      })
    ).toEqual({ status: "session-limit" });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(fresh.endpoint).not.toHaveBeenCalled();
    expect(h.endpoint).toHaveBeenCalledTimes(1);
  });

  it("rejects an adapter for a different recipient or adapter config before touching the store", async () => {
    const h = await harness();
    const store = h.open();
    const load = vi.spyOn(store, "load");
    const opened = h.openAdapter();
    if (opened.status !== "ready") throw new Error("Missing exact fixture adapter");
    for (const wrong of [
      { ...opened, recipient: { ...opened.recipient, projectRef: "unapproved-project" } },
      {
        ...opened,
        transport: {
          ...opened.transport,
          binding: () => ({ ...h.proposal.scope.selection, config: "different-config" }),
        },
      },
    ]) {
      expect(
        await runExtractionSession(h.input, { ...h.deps, openTransport: () => wrong, store })
      ).toEqual({ status: "exact-model-unavailable" });
    }
    expect(load).not.toHaveBeenCalled();
    expect(h.endpoint).not.toHaveBeenCalled();
  });

  it("refuses a different credential project and explains an absent exact catalog identity", async () => {
    const h = await harness(fixture(), false);
    expect(h.proposal.recipient).toEqual({
      provider: "openai",
      api: "openai-responses",
      endpoint: "https://api.openai.com/v1/responses",
      modelId,
      projectRef: fakeProject,
    });
    expect(h.runtime.getPhysicalModel("openai", modelId)).toBeUndefined();
    expect(
      await runExtractionSession(h.input, {
        ...h.deps,
        store: h.open(),
        openTransport: () => h.openAdapter("other-project"),
      })
    ).toEqual({ status: "credential-unavailable" });
    const store = h.open();
    const load = vi.spyOn(store, "load");
    expect(await runExtractionSession(h.input, { ...h.deps, store })).toEqual({
      status: "exact-model-unavailable",
    });
    expect(load).not.toHaveBeenCalled();
    expect(h.endpoint).not.toHaveBeenCalled();
  });

  it("requires an explicit, supported work selection and independently declared reservations", () => {
    const input = fixture();
    const { sections } = captureInventory(input.manifest, input.originals);
    const vocabulary = sections.find(({ heading }) => heading === null);
    if (!vocabulary) throw new Error("Missing vocabulary section");
    for (const sectionIds of [[], [vocabulary.id], [...input.sectionIds, ...input.sectionIds]])
      expect(() => describeExtractionRun({ ...input, sectionIds })).toThrow(/section|inputs/iu);
    for (const endpoint of [
      "file:///tmp/input",
      "https://user:private@example.invalid/extract",
      "http://192.0.2.13/extract",
      "https://example.invalid/extract?",
    ])
      expect(() =>
        describeExtractionRun({
          ...input,
          binding: { ...input.binding, recipient: { ...input.binding.recipient, endpoint } },
        })
      ).toThrow("Invalid extraction proposal inputs");
    expect(() =>
      describeExtractionRun({ ...input, policy: { ...input.policy, maxSpendPerSubmission: 9471 } })
    ).toThrow("qualified per-submission reservation");
    expect(() =>
      describeExtractionRun({ ...input, policy: { ...input.policy, usageUnit: "estimated" } })
    ).toThrow("qualified per-submission reservation");
  });

  it("rechecks a timed approval at the physical dispatch boundary, not just at setup", async () => {
    const h = await harness();
    const stream = h.runtime.stream.bind(h.runtime);
    // Ensure only the approval expires, not the adapter's independent qualification.
    const expiresAt = h.input.binding.expiresAt - 2000;
    h.current.mockReturnValue({ ...h.approvalRecord, expiresAt });
    vi.spyOn(h.runtime, "stream").mockImplementation((...args) => {
      // Only at SDK serialization time: no signal to catch the stale decision instead.
      vi.spyOn(Date, "now").mockReturnValue(expiresAt);
      return stream(...args);
    });
    expect(await h.run()).toEqual({ status: "authority-denied" });
    expect(h.endpoint).not.toHaveBeenCalled();
    const review = h.review();
    expect(review).toMatchObject({
      status: "available",
      progress: {
        sections: [
          { disposition: "withheld", attempts: 1 },
          { disposition: "untouched" },
          { disposition: "untouched" },
        ],
        usage: { knownUnits: 0n, knownSpend: 0n, uncertainAttempts: 0 },
      },
    });
  });

  it("persists a known lower bound on uncertainty and stops all later work across sessions", async () => {
    const h = await harness();
    h.endpoint.mockImplementationOnce(async (url, init) =>
      response(decodeWire(url, init), "partial")
    );
    h.endpoint.mockImplementationOnce(async (url, init) =>
      response(decodeWire(url, init), "over-output")
    );
    expect(await h.run()).toEqual({ status: "reconciliation-required" });
    expect(await h.run()).toEqual({ status: "reconciliation-required" });
    expect(h.endpoint).toHaveBeenCalledTimes(2);
    expect(h.review()).toMatchObject({
      status: "available",
      queue: [{ semantic: { status: "partial" } }],
      progress: {
        sections: [
          { disposition: "partial" },
          { disposition: "unresolved" },
          { disposition: "untouched" },
        ],
        usage: { knownUnits: 329n, knownSpend: 1453n, uncertainAttempts: 1 },
      },
    });
  });

  it("does not restart in-flight work from a competing session and aborts on withdrawal", async () => {
    const h = await harness();
    const entered = Promise.withResolvers<AbortSignal>();
    const unresolved = Promise.withResolvers<Response>();
    h.endpoint.mockImplementationOnce((_url, init) => {
      if (!init?.signal) throw new Error("Simulation expected an abort signal");
      entered.resolve(init.signal);
      return unresolved.promise;
    });
    const running = h.run();
    const signal = await entered.promise;
    expect(await h.run()).toEqual({ status: "reconciliation-required" });
    h.revocation.abort();
    expect(await running).toEqual({ status: "reconciliation-required" });
    expect(signal.aborted).toBe(true);
    unresolved.resolve(new Response("Not an accepted response"));
    expect(h.endpoint).toHaveBeenCalledTimes(1);
    expect(h.review()).toMatchObject({
      status: "available",
      queue: [],
      progress: { usage: { uncertainAttempts: 1 } },
    });
  });

  it.each([
    ["submissions", { maxSubmissions: 1 }],
    ["total usage reservation", { maxUsage: 4352 }],
    ["total spend reservation", { maxSpend: 9472 }],
  ] as const)("does not replenish the run-wide %s ceiling when resuming", async (_name, limit) => {
    const input = fixture();
    const h = await harness({ ...input, policy: { ...input.policy, ...limit } });
    expect(await h.run(1)).toEqual({ status: "session-limit" });
    expect(await h.run()).toEqual({ status: "budget-exhausted" });
    expect(h.endpoint).toHaveBeenCalledTimes(1);
  });

  it("does not submit a section whose body exceeds the host's byte ceiling", async () => {
    const input = fixture();
    const h = await harness({
      ...input,
      policy: { ...input.policy, maxInputBytesPerSubmission: 1 },
    });
    expect(await h.run()).toEqual({ status: "budget-exhausted" });
    expect(h.endpoint).not.toHaveBeenCalled();
    expect(h.review()).toMatchObject({
      status: "available",
      progress: { usage: { knownUnits: 0n, knownSpend: 0n, uncertainAttempts: 0 } },
    });
  });

  it("does not load the store or dispatch for a cancelled session", async () => {
    const h = await harness();
    const store = h.open();
    const load = vi.spyOn(store, "load");
    h.cancellation.abort();
    expect(await runExtractionSession(h.input, { ...h.deps, store })).toEqual({
      status: "cancelled",
    });
    expect(load).not.toHaveBeenCalled();
    expect(h.endpoint).not.toHaveBeenCalled();
  });

  it("checks review access again after loading and returns no owner data if withdrawn", async () => {
    const h = await harness();
    h.endpoint.mockImplementationOnce(async (url, init) =>
      response(decodeWire(url, init), "partial")
    );
    expect(await h.run(1)).toEqual({ status: "session-limit" });
    const store = h.open();
    const load = store.load.bind(store);
    const revoke = new AbortController();
    vi.spyOn(store, "load").mockImplementation((id) => {
      const checkpoint = load(id);
      revoke.abort();
      return checkpoint;
    });
    const save = vi.spyOn(store, "save");
    expect(
      readExtractionReviewQueue(h.input, {
        store,
        authority: { revoked: revoke.signal, readDecision: () => approval(h.proposal, "review") },
      })
    ).toEqual({ status: "authority-denied" });
    expect(save).not.toHaveBeenCalled();
    expect(h.endpoint).toHaveBeenCalledTimes(1);
  });

  it("allows a fresh owner review after qualification expiry, without a transfer or credential", async () => {
    const h = await harness();
    expect(await h.run(1)).toEqual({ status: "session-limit" });
    vi.spyOn(Date, "now").mockReturnValue(h.input.binding.expiresAt);
    h.current.mockReturnValue(approval(h.proposal));
    expect(await h.run()).toEqual({ status: "qualification-expired" });
    expect(h.review()).toMatchObject({
      status: "available",
      progress: { usage: { knownUnits: 40n } },
    });
    expect(h.endpoint).toHaveBeenCalledTimes(1);
  });
});
