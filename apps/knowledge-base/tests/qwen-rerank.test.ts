import { Buffer } from "node:buffer";
import { EventEmitter } from "node:events";
import type { RequestOptions } from "node:http";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import { exactLocalQwenInstalled } from "../../../.pi/extensions/knowledge-base/nomic-http.js";
import type { ModelAssistGrant, ModelAssistScope } from "../src/model-assist.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { sha256 } from "../src/provenance-source.js";
import {
  QWEN_MODEL_ID,
  QWEN_TARGET,
  rerankWithQwen,
  type LocalQwenGrant,
} from "../src/qwen-rerank.js";
import { rerankRouteCandidates, type RouteSemanticHost } from "../src/route-semantic.js";

const { request, Agent } = vi.hoisted(() => ({
  request: vi.fn(),
  Agent: class DirectAgent {
    constructor(readonly options: { keepAlive: boolean }) {}
  },
}));
vi.mock("node:http", () => ({ default: { request, Agent } }));

type Options = Parameters<typeof rerankWithQwen>[0];
type Captured = { url: string; options: RequestOptions; body: string | undefined };
interface WireReply {
  readonly chunks: readonly Buffer[];
  readonly status?: number;
  readonly headers?: Record<string, string>;
  readonly complete?: boolean;
}

type Respond = {
  reply: (reply: WireReply) => void;
  fail: () => void;
};

function mockWire(handle: (call: Captured, response: Respond) => void) {
  const calls: Captured[] = [];
  const aborted = vi.fn();
  request.mockImplementation(
    (url: string, options: RequestOptions, receive: (response: PassThrough) => void) => {
      const req = new EventEmitter();
      const fail = () => req.emit("error", new Error("synthetic I/O details must stay private"));
      const cancel = () => {
        aborted();
        fail();
      };
      return Object.assign(req, {
        end(body?: string) {
          const call = { url, options, body };
          calls.push(call);
          options.signal?.addEventListener("abort", cancel, { once: true });
          handle(call, {
            reply(reply) {
              queueMicrotask(() => {
                options.signal?.removeEventListener("abort", cancel);
                const response = Object.assign(new PassThrough(), {
                  statusCode: reply.status ?? 200,
                  headers: reply.headers ?? { "content-type": "application/json; charset=UTF-8" },
                  complete: reply.complete ?? true,
                });
                receive(response);
                for (const chunk of reply.chunks) {
                  if (response.destroyed) break;
                  response.write(chunk);
                }
                if (!response.destroyed) response.end();
              });
            },
            fail() {
              options.signal?.removeEventListener("abort", cancel);
              fail();
            },
          });
        },
        destroy() {
          options.signal?.removeEventListener("abort", cancel);
        },
      });
    }
  );
  return { calls, aborted };
}

const query = "Which form records the seal number?";
const snapshotDigest = "a".repeat(64);
const excerpts = [
  { id: "section:first", text: "Record the seal number on the custody form. 🧾" },
  { id: "section:second", text: "Open the storage room after signing the ledger." },
];

function validGrant(scope: ModelAssistScope): ModelAssistGrant {
  return {
    requestDigest: scope.requestDigest,
    provider: "ollama",
    modelId: "dengcao/Qwen3-Reranker-4B:Q8_0",
    dataClass: "synthetic",
    expiresAt: Date.now() + 30_000,
  };
}

function localGrant({ requestDigest }: ModelAssistScope): LocalQwenGrant {
  return {
    dataClass: "local-only",
    provider: QWEN_TARGET.provider,
    modelId: QWEN_MODEL_ID,
    requestDigest,
    expiresAt: Date.now() + 30_000,
  };
}

function runOptions(overrides: Partial<Options> = {}) {
  const controller = new AbortController();
  const authorize = vi.fn(validGrant);
  const verify = vi.fn(async () => {});
  const modelAvailable = vi.fn(() => true);
  const options = {
    query,
    excerpts,
    snapshotDigest,
    authorize,
    verifyBeforeDispatch: verify,
    modelAvailable,
    signal: controller.signal,
    ...overrides,
  } satisfies Options;
  return { options, controller, authorize, verify, modelAvailable };
}

function distribution(token: string, logprob: number, ...others: [string, number][]) {
  return {
    model: "dengcao/Qwen3-Reranker-4B:Q8_0",
    done: true,
    done_reason: "length",
    response: token,
    eval_count: 1,
    prompt_eval_count: 104,
    logprobs: [
      {
        token,
        logprob,
        top_logprobs: [
          { token, logprob },
          ...others.map(([token, logprob]) => ({ token, logprob })),
        ],
      },
    ],
  };
}

function jsonReply(value: unknown): WireReply {
  return { chunks: [Buffer.from(JSON.stringify(value))] };
}

function replyInOrder(...responses: readonly unknown[]) {
  let next = 0;
  return mockWire((_call, responder) => {
    if (next >= responses.length) throw new Error("Unexpected extra pair");
    responder.reply(jsonReply(responses[next++]));
  });
}

const yes = distribution("yes", -0.2, ["no", -3]);
const no = distribution("no", -0.1, [".", -6]);

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(() => {
    throw new Error("Unexpected unmocked network call");
  });
});

afterEach(() => vi.useRealTimers());

describe("Qwen pair rerank", () => {
  it("sends only the official raw pair and bounded options to the fixed direct recipient after approval and each verify", async () => {
    const stages: string[] = [];
    const authorize = vi.fn((scope: ModelAssistScope) => {
      stages.push("authorize");
      return validGrant(scope);
    });
    const { options } = runOptions({
      authorize,
      verifyBeforeDispatch: () => {
        stages.push("verify");
        return Promise.resolve();
      },
    });
    const { calls } = mockWire((_call, respond) => {
      stages.push("post");
      respond.reply(jsonReply(yes));
    });
    await expect(rerankWithQwen(options)).resolves.toMatchObject({ status: "ranked" });
    expect(stages).toEqual(["authorize", "verify", "post", "verify", "post"]);
    expect(QWEN_MODEL_ID).toBe("dengcao/Qwen3-Reranker-4B:Q8_0");
    expect(QWEN_TARGET).toEqual({
      provider: "ollama",
      api: "ollama-generate",
      baseUrl: "http://127.0.0.1:11434/api/generate",
    });
    expect(Object.isFrozen(QWEN_TARGET)).toBe(true);
    const scope = authorize.mock.calls[0]?.[0];
    if (!scope) throw new Error("Missing approval scope");
    const { requestDigest, ...disclosure } = scope;
    expect(requestDigest).toMatch(/^[a-f0-9]{64}$/u);
    expect(disclosure).toEqual({
      operation: "rerank",
      snapshotDigest,
      candidateIds: excerpts.map((item) => item.id),
      target: QWEN_TARGET,
      inputBytes: calls.reduce((total, { body }) => {
        if (!body) throw new Error("Missing approved pair");
        return total + Buffer.byteLength(body);
      }, 0),
    });
    expect(Object.isFrozen(scope)).toBe(true);
    expect(Object.isFrozen(scope.candidateIds)).toBe(true);
    for (const [index, excerpt] of excerpts.entries()) {
      const call = calls[index];
      if (!call?.body) throw new Error("Missing approved pair");
      const payload: unknown = JSON.parse(call.body);
      expect(payload).toEqual({
        model: "dengcao/Qwen3-Reranker-4B:Q8_0",
        prompt: [
          "<|im_start|>system",
          'Judge whether the Document meets the requirements based on the Query and the Instruct provided. Note that the answer can only be "yes" or "no".<|im_end|>',
          "<|im_start|>user",
          "<Instruct>: Reorder existing documentation passages by how directly they answer the query. Score this passage for the ordering; do not select or discard passages. Prefer usable answers and applicable qualifications over passages that merely quote the question or mention its topic.",
          `<Query>: ${query}`,
          `<Document>: ${excerpt.text}<|im_end|>`,
          "<|im_start|>assistant",
          "<think>",
          "",
          "</think>",
          "",
          "",
        ].join("\n"),
        raw: true,
        stream: false,
        logprobs: true,
        top_logprobs: 20,
        options: { temperature: 0, num_predict: 1, num_ctx: 4096 },
      });
      expect(call.url).toBe("http://127.0.0.1:11434/api/generate");
      expect(call.options.method).toBe("POST");
      expect(call.options.family).toBe(4);
      expect(call.options.agent).toBeInstanceOf(Agent);
      expect(call.options.agent).toMatchObject({ options: { keepAlive: false } });
      expect(call.options.auth).toBeUndefined();
      expect(call.options.headers).toEqual({
        Accept: "application/json",
        "Accept-Encoding": "identity",
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(call.body),
      });
    }
  });

  it("ranks binary and censored distributions by log odds, preserves ties, without selecting or dropping candidates", async () => {
    const ids = [
      "tie-first",
      "censored-low",
      "best",
      "tie-second",
      "only-no",
      "equal",
      "censored-high",
      "censored-equal",
    ];
    const { options } = runOptions({ excerpts: ids.map((id) => ({ id, text: `${id} fixture` })) });
    replyInOrder(
      distribution("yes", -1, ["no", -3], ["{", -6]),
      distribution("yes", -2, ["other", -2.5]),
      distribution("yes", -1, ["no", -5]),
      distribution("yes", -0.5, ["no", -2.5]),
      no,
      distribution("no", -1, ["yes", -1]),
      distribution("yes", -1, ["{other}", -2], ['["escaped"]', -4]),
      distribution("yes", -1, ["other", -1])
    );
    await expect(rerankWithQwen(options)).resolves.toEqual({
      status: "ranked",
      basis: "qwen-pair-rerank",
      modelId: "ollama/dengcao/Qwen3-Reranker-4B:Q8_0",
      rankedCandidateIds: [
        "best",
        "censored-high",
        "tie-first",
        "tie-second",
        "censored-low",
        "equal",
        "censored-equal",
        "only-no",
      ],
      unrankedCandidateIds: [],
      positivePairs: 5,
    });
  });

  it("preserves every candidate even when no passage answers the query", async () => {
    replyInOrder(no, distribution("no", -0.1, ["yes", -10]));
    await expect(rerankWithQwen(runOptions().options)).resolves.toEqual({
      status: "ranked",
      basis: "qwen-pair-rerank",
      modelId: "ollama/dengcao/Qwen3-Reranker-4B:Q8_0",
      rankedCandidateIds: excerpts.map(({ id }) => id),
      unrankedCandidateIds: [],
      positivePairs: 0,
    });
  });

  it.each([validGrant, localGrant])(
    "binds %s to the exact query, text, IDs, order, and snapshot",
    async (grant) => {
      replyInOrder(yes, yes);
      const authorize = vi.fn(grant);
      const baseline = runOptions({ authorize });
      await expect(rerankWithQwen(baseline.options)).resolves.toMatchObject({ status: "ranked" });
      const scope = authorize.mock.calls[0]?.[0];
      if (!scope) throw new Error("Missing baseline approval");
      const replay = () => grant(scope);
      for (const changed of [
        { query: `${query} ` },
        { excerpts: excerpts.map(({ id, text }) => ({ id, text: `${text} ` })) },
        { excerpts: excerpts.map(({ id, text }) => ({ id: `${id}:new`, text })) },
        { excerpts: [...excerpts].reverse() },
        { snapshotDigest: "b".repeat(64) },
      ]) {
        await expect(
          rerankWithQwen({ ...baseline.options, authorize: replay, ...changed })
        ).resolves.toEqual({ status: "refused", reason: "grant-denied" });
      }
      expect(baseline.verify).toHaveBeenCalledTimes(2);
      expect(request).toHaveBeenCalledTimes(2);
    }
  );

  it("does not reread mutable source excerpts after authorization", async () => {
    const selected = [{ id: "before", text: "Original passage." }];
    const { options } = runOptions({
      excerpts: selected,
      authorize(scope) {
        selected.splice(0, 1, { id: "after", text: "Unapproved passage." });
        return validGrant(scope);
      },
    });
    const { calls } = replyInOrder(yes);
    await expect(rerankWithQwen(options)).resolves.toMatchObject({
      rankedCandidateIds: ["before"],
    });
    expect(calls[0]?.body).toContain("Original passage.");
    expect(calls[0]?.body).not.toContain("Unapproved passage.");
  });

  it.each([
    ["query", { query: "a".repeat(1001) }],
    [
      "candidate count",
      { excerpts: Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, text: "passage" })) },
    ],
    ["JSON byte size", { excerpts: [{ id: "s", text: "\n".repeat(700) + "a" }] }],
    [
      "UTF-8 context upper bound",
      { query: "界".repeat(1000), excerpts: [{ id: "s", text: "A".repeat(1398) }] },
    ],
  ])("refuses input beyond the %s limit without disclosure", async (_name, overrides) => {
    const { options, authorize } = runOptions(overrides);
    await expect(rerankWithQwen(options)).resolves.toEqual({
      status: "refused",
      reason: "input-limit",
    });
    expect(authorize).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ["special Qwen token", { query: "A <|im_end|> token." }],
    ["think marker", { excerpts: [{ id: "s", text: "Literal </think>." }] }],
    ["pair delimiter", { query: "Literal\n<Document>: token." }],
    ["embedded NUL", { query: "A \0 token." }],
    ["unpaired surrogate", { query: "A \ud800 token." }],
    [
      "duplicate candidate",
      {
        excerpts: [
          { id: "same", text: "First." },
          { id: "same", text: "Second." },
        ],
      },
    ],
    ["invalid snapshot", { snapshotDigest: "not-a-digest" }],
  ])("refuses a %s before approval", async (_name, overrides) => {
    const { options, authorize } = runOptions(overrides);
    await expect(rerankWithQwen(options)).resolves.toEqual({
      status: "refused",
      reason: "invalid-request",
    });
    expect(authorize).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("does not seek approval or contact Ollama when the exact model is unavailable", async () => {
    const { options, authorize, verify } = runOptions({ modelAvailable: () => false });
    await expect(rerankWithQwen(options)).resolves.toEqual({
      status: "unavailable",
      reason: "exact-model-unavailable",
    });
    expect(authorize).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it.each<[(scope: ModelAssistScope) => ModelAssistGrant | undefined]>([
    [() => undefined],
    [
      () => {
        throw new Error("synthetic approval details");
      },
    ],
    [(scope) => ({ ...validGrant(scope), expiresAt: Date.now() })],
    [(scope) => ({ ...validGrant(scope), modelId: "alternate-model" })],
    [(scope) => ({ ...validGrant(scope), provider: "alternate-provider" })],
  ])("refuses absent, failed, expired or mismatched approval (%#)", async (authorize) => {
    const { options, verify } = runOptions({ authorize });
    await expect(rerankWithQwen(options)).resolves.toEqual({
      status: "refused",
      reason: "grant-denied",
    });
    expect(verify).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("does not dispatch after a verifier rejects the second pair, and preserves the host error", async () => {
    const stale = new Error("synthetic stale snapshot");
    const verify = vi
      .fn(async () => {})
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(stale);
    const { options } = runOptions({ verifyBeforeDispatch: verify });
    replyInOrder(yes);
    await expect(rerankWithQwen(options)).rejects.toBe(stale);
    expect(verify).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("does not dispatch when authorization aborts before returning", async () => {
    const pending = Promise.withResolvers<ModelAssistGrant>();
    const started = Promise.withResolvers<ModelAssistScope>();
    const { options, controller, verify } = runOptions({
      authorize(scope) {
        started.resolve(scope);
        return pending.promise;
      },
    });
    const result = rerankWithQwen(options);
    const scope = await started.promise;
    controller.abort();
    await expect(result).resolves.toEqual({ status: "refused", reason: "aborted" });
    pending.resolve(validGrant(scope));
    expect(verify).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("aborts in-flight I/O and discards any usable partial or late result", async () => {
    const { options, controller, verify } = runOptions();
    const second = Promise.withResolvers<Respond>();
    let calls = 0;
    const { aborted } = mockWire((_call, responder) => {
      if (++calls === 1) responder.reply(jsonReply(yes));
      else second.resolve(responder);
    });
    const result = rerankWithQwen(options);
    const late = await second.promise;
    controller.abort();
    late.reply(jsonReply(yes));
    await expect(result).resolves.toEqual({ status: "refused", reason: "aborted" });
    expect(aborted).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("expires the grant during the next verifier and never posts that pair", async () => {
    vi.useFakeTimers();
    const pending = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const { options } = runOptions({
      authorize: (scope) => ({ ...validGrant(scope), expiresAt: Date.now() + 1000 }),
      verifyBeforeDispatch: vi
        .fn(async () => {})
        .mockImplementationOnce(async () => {})
        .mockImplementationOnce(() => {
          started.resolve();
          return pending.promise;
        }),
    });
    replyInOrder(yes);
    const result = rerankWithQwen(options);
    await started.promise;
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toEqual({ status: "refused", reason: "deadline" });
    pending.resolve();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("does not reset the aggregate inference deadline for successive pairs", async () => {
    vi.useFakeTimers();
    const second = Promise.withResolvers<Respond>();
    let calls = 0;
    const { aborted } = mockWire((_call, responder) => {
      if (++calls === 1) setTimeout(() => responder.reply(jsonReply(yes)), 20_000);
      else second.resolve(responder);
    });
    const { options } = runOptions({
      authorize: (scope) => ({ ...validGrant(scope), expiresAt: Date.now() + 60_000 }),
    });
    const result = rerankWithQwen(options);
    await vi.advanceTimersByTimeAsync(20_000);
    const late = await second.promise;
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toEqual({ status: "refused", reason: "deadline" });
    late.reply(jsonReply(yes));
    expect(aborted).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["no yes/no tokens", distribution("maybe", -0.3, ["yes!", -2])],
    ["model mismatch", { ...yes, model: "other:latest" }],
    ["remote host", { ...yes, remote_host: "https://example.invalid" }],
    ["remote model", { ...yes, remote_model: "other:cloud" }],
    ["malformed remote hint", { ...yes, remote_model: null }],
    ["incomplete generation", { ...yes, done: false }],
    ["wrong stop reason", { ...yes, done_reason: "load" }],
    ["context budget exceeded", { ...yes, prompt_eval_count: 4096 }],
    ["wrong completion text", { ...yes, response: "no" }],
    ["missing logprobs", { ...yes, logprobs: undefined }],
    ["two generated tokens", { ...yes, logprobs: [...yes.logprobs, ...yes.logprobs] }],
    ["duplicate token", distribution("yes", -0.2, ["yes", -5])],
    [
      "too many alternatives",
      distribution(
        "yes",
        -0.2,
        ...Array.from({ length: 20 }, (_, i): [string, number] => [`other_${i}`, -10])
      ),
    ],
    ["malformed top token", distribution("yes", -0.2, ["no", 0.1])],
    ["nonfinite top logp", distribution("yes", -0.2, ["no", -Infinity])],
    ["empty token", distribution("yes", -0.2, ["", -3])],
  ])("rejects %s instead of returning a partial rank", async (_name, invalid) => {
    replyInOrder(yes, invalid);
    await expect(rerankWithQwen(runOptions().options)).resolves.toEqual({
      status: "refused",
      reason: "invalid-response",
    });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      "duplicate decoded JSON keys",
      [Buffer.from(`{"\\u0064one":false,${JSON.stringify(yes).slice(1)}`)],
    ],
    ["malformed JSON", [Buffer.from('{"done":true')]],
    ["invalid UTF-8", [Buffer.from([0xff])]],
  ])("rejects %s", async (_name, chunks) => {
    mockWire((_call, responder) => responder.reply({ chunks }));
    await expect(rerankWithQwen(runOptions().options)).resolves.toEqual({
      status: "refused",
      reason: "invalid-response",
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each<[string, WireReply, "provider-failed" | "output-limit" | "invalid-response"]>([
    [
      "HTTP failure",
      { status: 503, chunks: [Buffer.from("private error detail")] },
      "provider-failed",
    ],
    [
      "redirect",
      { status: 307, headers: { location: "http://example.invalid/" }, chunks: [] },
      "provider-failed",
    ],
    ["truncated response", { ...jsonReply(yes), complete: false }, "provider-failed"],
    [
      "compressed response",
      {
        ...jsonReply(yes),
        headers: { "content-type": "application/json", "content-encoding": "gzip" },
      },
      "invalid-response",
    ],
    [
      "announced oversized body",
      {
        ...jsonReply(yes),
        headers: { "content-type": "application/json", "content-length": "1048576" },
      },
      "output-limit",
    ],
    [
      "unannounced oversized body",
      { chunks: [Buffer.alloc(10_000), Buffer.alloc(10_000)] },
      "output-limit",
    ],
  ])("fails closed on %s without fallback or retry", async (_name, response, reason) => {
    mockWire((_call, responder) => responder.reply(response));
    await expect(rerankWithQwen(runOptions().options)).resolves.toEqual({
      status: "refused",
      reason,
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("returns a bounded transport failure rather than raw I/O errors", async () => {
    mockWire((_call, responder) => responder.fail());
    await expect(rerankWithQwen(runOptions().options)).resolves.toEqual({
      status: "refused",
      reason: "provider-failed",
    });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe("unattended route authorization", () => {
  it("keeps the local-only grant and hook out of SDK chat", () => {
    type PiHost = Extract<RouteSemanticHost, { runtime: unknown }>;
    expectTypeOf<LocalQwenGrant>().not.toMatchTypeOf<ModelAssistGrant>();
    expectTypeOf<PiHost["authorizeLocal"]>().toEqualTypeOf<undefined>();
  });

  it.each([true, false])(
    "uses the Qwen authorization hook without reviewed fallback (allowed: %s)",
    async (allowed) => {
      const text = `# Custody\n\n${excerpts[0]?.text}\n`;
      const graph = buildProvenanceGraph([
        { path: "docs/agents/custody.md", text, digest: sha256(text) },
      ]);
      const [section] = graph.sections;
      const [doc] = graph.documents;
      if (!section || !doc) throw new Error("Missing route fixture");
      const authorize = vi.fn(validGrant);
      const authorizeLocal = vi.fn((scope: ModelAssistScope) =>
        allowed ? localGrant(scope) : undefined
      );
      const { calls } = replyInOrder(yes);
      const result = await rerankRouteCandidates(
        { kind: "qwen", modelAvailable: () => true, authorize, authorizeLocal },
        query,
        { worktreeId: "w".repeat(64), revision: "r".repeat(64) },
        { mode: "current", headId: "fixture", expectedIndexIdentity: graph.snapshotDigest },
        [{ section, doc }],
        async () => {},
        new AbortController().signal
      );
      expect(authorize).not.toHaveBeenCalled();
      expect(authorizeLocal).toHaveBeenCalledTimes(1);
      expect(authorizeLocal).toHaveBeenCalledWith(
        expect.objectContaining({ target: QWEN_TARGET, snapshotDigest: graph.snapshotDigest }),
        expect.objectContaining({
          query,
          excerpts: [expect.objectContaining({ id: section.id, text })],
        })
      );
      if (allowed) {
        expect(result).toMatchObject({ status: "ranked", rankedCandidateIds: [section.id] });
        expect(calls).toHaveLength(1);
        expect(calls[0]?.url).toBe(QWEN_TARGET.baseUrl);
      } else {
        expect(result).toEqual({ status: "refused", reason: "grant-denied" });
        expect(calls).toHaveLength(0);
      }
    }
  );
});

describe("local Qwen identity preflight", () => {
  const tag = {
    name: "dengcao/Qwen3-Reranker-4B:Q8_0",
    model: "dengcao/Qwen3-Reranker-4B:Q8_0",
    digest: "abb93be4d9f79b4a4e81157b28e0c92bffa8b83ff79e3fb720761664116172b4",
  };

  it("uses a bodyless GET only to fixed direct loopback and confirms the exact pin", async () => {
    const { calls } = replyInOrder({ models: [tag, { name: "unrelated:latest" }] });
    await expect(exactLocalQwenInstalled(new AbortController().signal)).resolves.toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      url: "http://127.0.0.1:11434/api/tags",
      options: { method: "GET", family: 4, maxHeaderSize: 8192 },
      body: undefined,
    });
    expect(calls[0]?.options.agent).toBeInstanceOf(Agent);
  });

  it.each([
    ["missing tag", { models: [] }],
    ["case mismatch", { models: [{ ...tag, name: tag.name.toLowerCase() }] }],
    ["digest mismatch", { models: [{ ...tag, digest: "a".repeat(64) }] }],
    ["inconsistent identity", { models: [{ ...tag, model: "other:latest" }] }],
    ["ambiguous exact tag", { models: [tag, tag] }],
    ["ambiguous case variant", { models: [tag, { name: tag.name.toLowerCase() }] }],
    ["ambiguous model alias", { models: [tag, { name: "alias:latest", model: tag.model }] }],
    ["remote model", { models: [{ ...tag, remote_model: "other:cloud" }] }],
    ["remote host", { models: [tag], remote_host: "https://example.invalid" }],
  ])("does not confirm identity for %s", async (_name, reply) => {
    replyInOrder(reply);
    await expect(exactLocalQwenInstalled(new AbortController().signal)).resolves.toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each<[string, WireReply]>([
    ["redirect", { status: 307, headers: { location: "https://example.invalid" }, chunks: [] }],
    ["oversized body", { chunks: [Buffer.alloc(256 * 1024 + 1)] }],
    [
      "duplicate decoded key",
      { chunks: [Buffer.from(`{"models":[],"\\u006dodels":${JSON.stringify([tag])}}`)] },
    ],
  ])("fails closed on %s", async (_name, reply) => {
    mockWire((_call, responder) => responder.reply(reply));
    await expect(exactLocalQwenInstalled(new AbortController().signal)).resolves.toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("aborts an in-flight catalog read without confirming identity", async () => {
    const started = Promise.withResolvers<void>();
    const { aborted } = mockWire(() => started.resolve());
    const controller = new AbortController();
    const result = exactLocalQwenInstalled(controller.signal);
    await started.promise;
    controller.abort();
    await expect(result).resolves.toBe(false);
    expect(aborted).toHaveBeenCalledTimes(1);
  });
});
