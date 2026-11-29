import {
  createAssistantMessageEventStream,
  normalizeContext,
  type Api,
  type AssistantMessage,
  type Model,
} from "@earendil-works/pi-ai";
import { streamSimple as streamOpenAI } from "@earendil-works/pi-ai/api/openai-responses";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyzeWithModel,
  PI_MODEL_ASSIST_TARGET,
  rerankWithModel,
  type ModelAssistGrant,
  type ModelAssistOptions,
  type ModelAssistScope,
  type PiModelRuntime,
} from "../src/model-assist.js";
import { sha256 } from "../src/provenance-source.js";
import { buildProvenanceGraph } from "../src/provenance.js";

const modelId = "gpt-6.1-terra";
const model: Model<Api> = {
  ...PI_MODEL_ASSIST_TARGET,
  id: modelId,
  name: "terra",
  input: ["text"],
  reasoning: false,
  contextWindow: 100_000,
  maxTokens: 1_024,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};
const limits = {
  maxSections: 3,
  maxProposals: 9,
  maxInputBytes: 8_192,
  maxOutputBytes: 4_096,
  maxWireBytes: 8_192,
  timeoutMs: 2_000,
};
const registerLine = "For sealed crates 📦, log the seal number in the Custody Register.\r\n";
const intakeLine = "The Intake Desk checks the Custody Register before taking custody.\n";
const registerText = `# Register\r\n${registerLine}The broken seal exception uses another form.\r\n\n\`\`\`\nexample content\n\`\`\`\n\n[Desk](../penny/intake.md)\n`;
const registerPath = "docs/agents/register.md";
const intakePath = "docs/penny/intake.md";
const docs = [
  { path: registerPath, text: registerText },
  { path: intakePath, text: `# Intake\n${intakeLine}Sign the docket. Sign the docket.\n` },
  { path: "docs/agents/control.md", text: "# Calendar\nUNSELECTED_MARKER.\n" },
].map((doc) => ({ ...doc, digest: sha256(doc.text) }));
const graph = buildProvenanceGraph(docs);
function sectionId(path: string): string {
  const s = graph.sections.find(({ locator }) => locator.path === path);
  if (!s) throw new Error("Missing synthetic section");
  return s.id;
}
const ids = [sectionId(registerPath), sectionId(intakePath)];
const query = "What handoff paperwork do I need?";

function reply(text: string): AssistantMessage {
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  return {
    role: "assistant",
    provider: model.provider,
    model: model.id,
    api: model.api,
    content: [{ type: "text", text }],
    stopReason: "stop",
    timestamp: 0,
    usage: { ...usage, totalTokens: 0, cost: { ...usage, total: 0 } },
  };
}

function doneMessage(message: AssistantMessage) {
  const stream = createAssistantMessageEventStream();
  stream.push({ type: "done", reason: "stop", message });
  return stream;
}

function grant({ requestDigest }: ModelAssistScope): ModelAssistGrant {
  return {
    requestDigest,
    provider: model.provider,
    modelId,
    dataClass: "synthetic",
    expiresAt: Date.now() + 10_000,
  };
}

function fixture(text = "[]") {
  const streamSimple = vi.fn<PiModelRuntime["streamSimple"]>(() => doneMessage(reply(text)));
  const getPhysicalModel = vi.fn<PiModelRuntime["getPhysicalModel"]>(() => model);
  const options = {
    runtime: { streamSimple, getPhysicalModel },
    authorize: grant,
    limits,
    signal: new AbortController().signal,
  } satisfies ModelAssistOptions;
  return { options, streamSimple, getPhysicalModel };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("consent-bound model assistance", () => {
  it("uses only selected data and admits exact UTF-16/UTF-8 evidence with unchanged baseline routes", async () => {
    const rows = [
      { kind: "span", evidence: { id: "s1", quote: registerLine } },
      { kind: "entity", evidence: { id: "s1", quote: "Custody Register" } },
      {
        kind: "inferred",
        from: { id: "s2", quote: intakeLine },
        to: { id: "s1", quote: registerLine },
        relation: "Intake checks a previously filled register",
      },
      { kind: "entity", evidence: { id: "s1", quote: "custody register" } },
      { kind: "entity", evidence: { id: "s2", quote: "Sign the docket." } },
      { kind: "entity", evidence: { id: "s3", quote: "UNSELECTED_MARKER" } },
      { kind: "span", evidence: { id: "s1", quote: "example content" } },
      {
        kind: "explicit",
        from: { id: "s1", quote: "[Desk](../penny/intake.md)" },
        to: { id: "s2", quote: intakeLine },
      },
      {
        kind: "inferred",
        from: { id: "s1", quote: registerLine },
        to: { id: "s1", quote: "Custody Register" },
        relation: "same document",
      },
    ];
    const { options, getPhysicalModel, streamSimple } = fixture(JSON.stringify(rows));
    const result = await analyzeWithModel(graph, ids, options);
    expect(result.status).toBe("checked");
    if (result.status !== "checked") throw new Error("Analysis not checked");
    expect(getPhysicalModel.mock.calls).toEqual([[model.provider, modelId]]);
    const call = streamSimple.mock.calls[0];
    if (!call) throw new Error("Model not called");
    expect(call[1].messages).toHaveLength(1);
    const message = call[1].messages[0];
    if (message?.role !== "user" || typeof message.content !== "string") {
      throw new Error("Expected one text-only user message");
    }
    expect(call[1].tools).toBeUndefined();
    const serialized = JSON.stringify(call[1]);
    expect(serialized).not.toContain("UNSELECTED_MARKER");
    expect(serialized).not.toContain(registerPath);
    expect(call[2]).toMatchObject({
      maxRetries: 0,
      toolChoice: "none",
      transport: "sse",
      cacheRetention: "none",
    });
    expect(graph.references).toHaveLength(1);
    expect(result.graph.references).toEqual(graph.references);
    expect(result.graph.sections).toEqual(graph.sections);
    expect(result.batch.snapshotDigest).toBe(graph.snapshotDigest);
    expect(result.graph.model.rejected).toEqual([{ index: 3, reason: "unsupported-evidence" }]);
    expect(result.ignoredProposals).toBe(5);
    const { candidates } = result.graph.model;
    expect(candidates.map((candidate) => candidate.kind)).toEqual(["span", "entity", "inferred"]);
    const mentionStart = registerText.indexOf("Custody Register");
    expect(candidates[1]).toMatchObject({
      evidence: {
        locator: {
          path: registerPath,
          start: mentionStart,
          end: mentionStart + "Custody Register".length,
          byteStart: Buffer.byteLength(registerText.slice(0, mentionStart), "utf8"),
          startLine: 2,
          endLine: 2,
        },
      },
    });
    expect(candidates[2]).toMatchObject({
      from: { activation: "trusted-trigger-required", locator: { path: intakePath } },
      to: { locator: { path: registerPath } },
    });
    expect(buildProvenanceGraph(docs, result.batch).model).toEqual(result.graph.model);
  });

  it("does not resolve the model for missing, denied, expired or mismatched grants", async () => {
    const { options, getPhysicalModel, streamSimple } = fixture();
    await expect(
      analyzeWithModel(graph, ids, { runtime: options.runtime, limits, signal: options.signal })
    ).resolves.toEqual({ status: "unavailable", reason: "disabled" });
    for (const authorize of [
      () => undefined,
      () => {
        throw new Error("SECRET_MARKER");
      },
      (scope: ModelAssistScope) => ({ ...grant(scope), expiresAt: 0 }),
      (scope: ModelAssistScope) => ({ ...grant(scope), requestDigest: "not-this-request" }),
      (scope: ModelAssistScope) => ({ ...grant(scope), provider: "other-provider" }),
    ]) {
      await expect(analyzeWithModel(graph, ids, { ...options, authorize })).resolves.toEqual({
        status: "refused",
        reason: "grant-denied",
      });
    }
    expect(getPhysicalModel).not.toHaveBeenCalled();
    expect(streamSimple).not.toHaveBeenCalled();
  });

  it("binds authorization to exact query, ordering, snapshot and limits", async () => {
    const { options, streamSimple } = fixture();
    const scopeObserver = vi.fn(grant);
    await rerankWithModel(graph, query, ids, { ...options, authorize: scopeObserver });
    const first = scopeObserver.mock.calls[0]?.[0];
    if (!first) throw new Error("Scope not authorized");
    const authorize = () => grant(first);
    const changed = buildProvenanceGraph(
      docs.map((doc) =>
        doc.path === registerPath
          ? { ...doc, text: `${doc.text}\nMore.`, digest: sha256(`${doc.text}\nMore.`) }
          : doc
      )
    );
    const results = await Promise.all([
      rerankWithModel(graph, `${query} `, ids, { ...options, authorize }),
      rerankWithModel(graph, query, [...ids].reverse(), { ...options, authorize }),
      rerankWithModel(changed, query, ids, { ...options, authorize }),
      rerankWithModel(graph, query, ids, {
        ...options,
        authorize,
        limits: { ...limits, maxProposals: 2 },
      }),
      analyzeWithModel(graph, ids, { ...options, authorize }),
    ]);
    expect(results).toEqual(
      Array.from({ length: 5 }, () => ({ status: "refused", reason: "grant-denied" }))
    );
    expect(streamSimple).toHaveBeenCalledTimes(1);
  });

  it("refuses corrupt source, invalid selection and oversize UTF-8 input before dispatch", async () => {
    const { options, streamSimple } = fixture();
    const changed = {
      ...graph,
      documents: graph.documents.map((doc) =>
        doc.path === registerPath ? { ...doc, text: doc.text.replace("Custody", "Private") } : doc
      ),
    };
    await expect(analyzeWithModel(changed, ids, options)).resolves.toMatchObject({
      reason: "snapshot-mismatch",
    });
    await expect(
      analyzeWithModel(graph, [`section:${"f".repeat(64)}`], options)
    ).resolves.toMatchObject({ reason: "unknown-candidate" });
    await expect(analyzeWithModel(graph, [...ids, ...ids], options)).resolves.toMatchObject({
      reason: "input-limit",
    });
    await expect(
      analyzeWithModel(graph, [...ids, ...ids.slice(0, 1)], options)
    ).resolves.toMatchObject({ reason: "invalid-request" });
    await expect(rerankWithModel(graph, "é".repeat(4_500), ids, options)).resolves.toMatchObject({
      reason: "input-limit",
    });
    expect(streamSimple).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    { ...model, id: "similar-terra" },
    { ...model, baseUrl: "https://example.invalid" },
  ])("never switches if the exact physical model is not available (%#)", async (configured) => {
    const { options, getPhysicalModel, streamSimple } = fixture();
    getPhysicalModel.mockReturnValue(configured);
    await expect(rerankWithModel(graph, query, ids, options)).resolves.toEqual({
      status: "unavailable",
      reason: "exact-model-unavailable",
    });
    expect(streamSimple).not.toHaveBeenCalled();
  });

  it("returns an ordered subset, nonmatches and honest abstention instead of scores", async () => {
    const { options, streamSimple } = fixture('["s2","s1"]');
    await expect(rerankWithModel(graph, query, ids, options)).resolves.toEqual({
      status: "ranked",
      basis: "llm-candidate-rerank",
      modelId: `${model.provider}/${modelId}`,
      rankedCandidateIds: [...ids].reverse(),
      unrankedCandidateIds: [],
    });
    streamSimple
      .mockReturnValueOnce(doneMessage(reply('["s2"]')))
      .mockReturnValueOnce(doneMessage(reply("[]")));
    await expect(rerankWithModel(graph, query, ids, options)).resolves.toMatchObject({
      rankedCandidateIds: ids.slice(1),
      unrankedCandidateIds: ids.slice(0, 1),
    });
    await expect(rerankWithModel(graph, query, ids, options)).resolves.toMatchObject({
      status: "no-match",
      rankedCandidateIds: [],
      unrankedCandidateIds: ids,
    });
  });

  it("can rerank an admitted model span together with baseline sections", async () => {
    const { options, streamSimple } = fixture(
      JSON.stringify([{ kind: "span", evidence: { id: "s1", quote: registerLine } }])
    );
    const analysis = await analyzeWithModel(graph, ids, options);
    if (analysis.status !== "checked") throw new Error("Analysis not checked");
    const span = analysis.graph.model.candidates[0];
    if (span?.kind !== "span") throw new Error("Model span missing");
    streamSimple.mockReturnValueOnce(doneMessage(reply('["s2"]')));
    await expect(
      rerankWithModel(analysis.graph, query, [sectionId(intakePath), span.id], options)
    ).resolves.toMatchObject({ rankedCandidateIds: [span.id] });
  });

  it.each([
    '["s1","s1"]',
    '["s3"]',
    '[{"id":"s1","score":99}]',
    '```json\n["s1"]\n```',
    '{"rank":["s1"]}',
  ])("refuses malformed/out-of-scope rank output %s", async (text) => {
    const { options } = fixture(text);
    await expect(rerankWithModel(graph, query, ids, options)).resolves.toEqual({
      status: "refused",
      reason: "invalid-response",
    });
  });

  it("bounds model output, rejects tool output and redacts dependency failures", async () => {
    const { options, streamSimple } = fixture("é".repeat(2_100));
    await expect(rerankWithModel(graph, query, ids, options)).resolves.toMatchObject({
      reason: "output-limit",
    });
    const outgoing = doneMessage({
      ...reply("[]"),
      content: [{ type: "toolCall", id: "ignored", name: "shell", arguments: {} }],
    });
    streamSimple.mockReturnValueOnce(outgoing).mockImplementationOnce(() => {
      throw new Error("SECRET_MARKER");
    });
    await expect(rerankWithModel(graph, query, ids, options)).resolves.toEqual({
      status: "refused",
      reason: "invalid-response",
    });
    await expect(rerankWithModel(graph, query, ids, options)).resolves.toEqual({
      status: "refused",
      reason: "provider-failed",
    });
    expect(streamSimple).toHaveBeenCalledTimes(3);
  });

  it("cancels the SDK and settles a hung response on caller abort or on deadline", async () => {
    vi.useFakeTimers();
    const { options, streamSimple } = fixture();
    const controller = new AbortController();
    streamSimple.mockImplementation(() => createAssistantMessageEventStream());
    const cancelled = rerankWithModel(graph, query, ids, { ...options, signal: controller.signal });
    await Promise.resolve(); // Allow the exact-request approval to settle and start the SDK stream.
    expect(streamSimple).toHaveBeenCalledTimes(1);
    controller.abort();
    await expect(cancelled).resolves.toMatchObject({ reason: "aborted" });
    expect(streamSimple.mock.calls[0]?.[2]?.signal?.aborted).toBe(true);
    const timed = rerankWithModel(graph, query, ids, options);
    await vi.advanceTimersByTimeAsync(limits.timeoutMs);
    await expect(timed).resolves.toMatchObject({ reason: "deadline" });
    expect(streamSimple.mock.calls[1]?.[2]?.signal?.aborted).toBe(true);
  });
});

describe("Pi dispatch", () => {
  const endpoint = "https://api.openai.com/v1/responses";

  it("admits the pinned OpenAI serializer's request only through the bounded fetch", async () => {
    const underlyingFetch = vi.fn<typeof fetch>(async () => new Response("{}", { status: 400 }));
    vi.stubGlobal("fetch", underlyingFetch);
    const { options, streamSimple } = fixture();
    streamSimple.mockImplementation((selected, context, sdk) => {
      if (selected.provider !== "openai" || selected.api !== "openai-responses")
        throw new Error("Wrong provider or protocol");
      return streamOpenAI({ ...selected, api: "openai-responses" }, normalizeContext(context), {
        ...sdk,
        apiKey: "fixture-not-a-real-credential",
      });
    });
    await expect(rerankWithModel(graph, query, ids, options)).resolves.toEqual({
      status: "refused",
      reason: "provider-failed",
    });
    expect(underlyingFetch).toHaveBeenCalledTimes(1);
    expect(underlyingFetch).toHaveBeenCalledWith(
      endpoint,
      expect.objectContaining({ method: "POST", redirect: "error" })
    );
  });

  it("refuses effective endpoint drift and enforces POST, no redirects, one dispatch and a response byte cap", async () => {
    const underlyingFetch = vi.fn<typeof fetch>(async () => new Response("é".repeat(20)));
    vi.stubGlobal("fetch", underlyingFetch);
    const { options, streamSimple } = fixture();
    let audit: Promise<void> | undefined;
    streamSimple.mockImplementation((_model, _context, sdk) => {
      const fetchExact = sdk?.fetch;
      const onPayload = sdk?.onPayload;
      if (!fetchExact || !onPayload) throw new Error("Missing SDK confinement");
      expect(() => onPayload({}, { ...model, baseUrl: "https://example.invalid" })).toThrow(
        "Effective model mismatch"
      );
      const stream = createAssistantMessageEventStream();
      audit = (async () => {
        await expect(fetchExact("https://example.invalid", { method: "POST" })).rejects.toThrow(
          "dispatch refused"
        );
        await expect(fetchExact(endpoint)).rejects.toThrow("dispatch refused");
        await expect(
          fetchExact(endpoint, { method: "POST", headers: { Host: "example.invalid" } })
        ).rejects.toThrow("dispatch refused");
        const response = await fetchExact(endpoint, { method: "POST", redirect: "follow" });
        await expect(fetchExact(endpoint, { method: "POST" })).rejects.toThrow("dispatch refused");
        await expect(response.text()).rejects.toThrow("wire limit");
      })();
      void audit.catch((error: unknown) => {
        stream.push({
          type: "error",
          reason: "error",
          error: { ...reply(""), stopReason: "error", errorMessage: String(error) },
        });
        stream.end();
      });
      return stream;
    });
    await expect(
      rerankWithModel(graph, query, ids, { ...options, limits: { ...limits, maxWireBytes: 16 } })
    ).resolves.toEqual({ status: "refused", reason: "output-limit" });
    if (!audit) throw new Error("SDK did not request a dispatch");
    await audit;
    expect(underlyingFetch.mock.calls).toHaveLength(1);
    const [url, init] = underlyingFetch.mock.calls[0] ?? [];
    expect(url).toBe(endpoint);
    expect(init).toMatchObject({ method: "POST", redirect: "error" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});
