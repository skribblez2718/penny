import { Buffer } from "node:buffer";
import { addAbortListener } from "node:events";
import http from "node:http";
import { performance } from "node:perf_hooks";
import { TextDecoder } from "node:util";

import type { ModelAssistGrant, ModelAssistScope, ModelRerankResult } from "./model-assist.js";
import template from "./qwen-rerank-prompt.json" with { type: "json" };
import { sha256 } from "./provenance-source.js";

export const QWEN_MODEL_ID = "dengcao/Qwen3-Reranker-4B:Q8_0";
export const QWEN_TARGET = Object.freeze({
  provider: "ollama",
  api: "ollama-generate",
  baseUrl: "http://127.0.0.1:11434/api/generate",
});

/** Host-issued permission for these exact bytes to reach pinned local Qwen, not a public attestation. */
export interface LocalQwenGrant extends Pick<ModelAssistGrant, "requestDigest" | "expiresAt"> {
  readonly dataClass: "local-only";
  readonly provider: typeof QWEN_TARGET.provider;
  readonly modelId: typeof QWEN_MODEL_ID;
}

export type QwenGrant = ModelAssistGrant | LocalQwenGrant;

const LIMITS = Object.freeze({
  maxPairs: 8,
  maxQueryCodeUnits: 1000,
  maxExcerptJsonBytes: 1400,
  maxCandidateIdCodeUnits: 128,
  contextTokens: 4096,
  predictTokens: 1,
  topLogprobs: 20,
  maxResponseBytesPerPair: 16 * 1024,
  maxHeaderBytesPerPair: 8 * 1024,
  timeoutMs: 25_000,
});
const METHOD = "POST";
// A dedicated Agent does not inherit the process-global Agent or its proxy configuration.
const directAgent = new http.Agent({ keepAlive: false });
const decode = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

// Official Qwen3-Reranker prompt, with the empty think block already in the prefix to generation.
const PREFIX = `<|im_start|>system\n${template.system}<|im_end|>\n<|im_start|>user\n<Instruct>: ${template.instruction}\n<Query>: `;
const SUFFIX = "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n";
const RAW_CONTROL =
  /\0|<\|[^<>]*\|>|<\/?(?:think|tool_call|tool_response)>|<(?:Instruct|Query|Document)>:/iu;

interface QwenRerankOptions {
  readonly query: string;
  readonly excerpts: readonly { readonly id: string; readonly text: string }[];
  readonly snapshotDigest: string;
  readonly signal: AbortSignal;
  /** Issue a local-only grant only after verifying authority and the pinned local model. */
  readonly authorize: (
    scope: ModelAssistScope
  ) => QwenGrant | undefined | Promise<QwenGrant | undefined>;
  /** The host owns this check and its freshness error classification. */
  readonly verifyBeforeDispatch: () => Promise<void>;
  /** Trusted availability observation; the adapter never probes or pulls the model. */
  readonly modelAvailable: () => boolean;
}

type Refusal = Extract<ModelRerankResult, { status: "refused" }>;
type WireReply = Refusal | { readonly status: "received"; readonly body: Buffer };

function refuse(reason: Refusal["reason"]): Refusal {
  return { status: "refused", reason };
}

function validPromptField(value: unknown): value is string {
  return (
    typeof value === "string" && !!value.trim() && value.isWellFormed() && !RAW_CONTROL.test(value)
  );
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function preparePairs(query: unknown, excerpts: unknown, snapshotDigest: unknown) {
  if (typeof query !== "string" || !isArray(excerpts)) return refuse("invalid-request");
  if (query.length > LIMITS.maxQueryCodeUnits || excerpts.length > LIMITS.maxPairs)
    return refuse("input-limit");
  if (
    !excerpts.length ||
    typeof snapshotDigest !== "string" ||
    !/^[a-f0-9]{64}$/u.test(snapshotDigest) ||
    !validPromptField(query)
  )
    return refuse("invalid-request");

  // Snapshot the IDs and wire bodies before any host callback can yield or mutate its input.
  const pairs: { id: string; body: string }[] = [];
  const ids = new Set<string>();
  for (const excerpt of excerpts) {
    if (!record(excerpt)) return refuse("invalid-request");
    const { id, text } = excerpt;
    if (
      typeof id !== "string" ||
      id.length > LIMITS.maxCandidateIdCodeUnits ||
      !id.trim() ||
      !id.isWellFormed() ||
      ids.has(id) ||
      typeof text !== "string"
    )
      return refuse("invalid-request");
    if (
      text.length > LIMITS.maxExcerptJsonBytes ||
      Buffer.byteLength(JSON.stringify(text)) > LIMITS.maxExcerptJsonBytes
    )
      return refuse("input-limit");
    if (!validPromptField(text)) return refuse("invalid-request");
    ids.add(id);

    const prompt = `${PREFIX}${query}\n<Document>: ${text}${SUFFIX}`;
    // Byte-level BPE cannot use more tokens than input bytes. Account for NFC expansion,
    // one implicit BOS, and the generated token rather than allowing provider truncation.
    const promptBytes = Math.max(
      Buffer.byteLength(prompt),
      Buffer.byteLength(prompt.normalize("NFC"))
    );
    if (promptBytes + 1 + LIMITS.predictTokens > LIMITS.contextTokens) return refuse("input-limit");
    pairs.push({
      id,
      body: JSON.stringify({
        model: QWEN_MODEL_ID,
        prompt,
        raw: true,
        stream: false,
        logprobs: true,
        top_logprobs: LIMITS.topLogprobs,
        options: {
          temperature: 0,
          num_predict: LIMITS.predictTokens,
          num_ctx: LIMITS.contextTokens,
        },
      }),
    });
  }
  return { pairs };
}

function postPair(body: string, signal: AbortSignal): Promise<WireReply> {
  return new Promise((resolve) => {
    try {
      const request = http.request(
        QWEN_TARGET.baseUrl,
        {
          method: METHOD,
          family: 4,
          agent: directAgent,
          maxHeaderSize: LIMITS.maxHeaderBytesPerPair,
          signal,
          headers: {
            Accept: "application/json",
            "Accept-Encoding": "identity",
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
          },
        },
        (response) => {
          let failed = false;
          const fail = (reason: Refusal["reason"]) => {
            if (failed) return;
            failed = true;
            resolve(refuse(reason));
            response.destroy();
          };
          response.on("error", () => fail("provider-failed"));
          response.on("close", () => {
            if (!response.complete) fail("provider-failed");
          });
          // node:http does not follow redirects; never read through to a second recipient.
          if (response.statusCode !== 200) return fail("provider-failed");
          const encoding = response.headers["content-encoding"];
          if (
            (encoding !== undefined && encoding !== "identity") ||
            !/^application\/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?$/iu.test(
              response.headers["content-type"] ?? ""
            )
          )
            return fail("invalid-response");
          const announced = response.headers["content-length"];
          if (announced !== undefined && Number(announced) > LIMITS.maxResponseBytesPerPair)
            return fail("output-limit");

          const chunks: Buffer[] = [];
          let size = 0;
          response.on("data", (chunk: unknown) => {
            if (failed) return;
            if (!Buffer.isBuffer(chunk)) return fail("invalid-response");
            size += chunk.byteLength;
            if (size > LIMITS.maxResponseBytesPerPair) return fail("output-limit");
            chunks.push(chunk);
          });
          response.on("end", () => {
            if (failed) return;
            if (!response.complete) return fail("provider-failed");
            resolve({ status: "received", body: Buffer.concat(chunks, size) });
          });
        }
      );
      request.on("error", () => resolve(refuse("provider-failed")));
      try {
        request.end(body);
      } catch {
        request.destroy();
        resolve(refuse("provider-failed"));
      }
    } catch {
      resolve(refuse("provider-failed"));
    }
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** After JSON.parse has checked grammar, reject duplicate decoded keys and excessive nesting. */
function unambiguousJson(text: string): boolean {
  const frames: (Set<string> | null)[] = [];
  for (const [token, key] of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}[\]]/gu)) {
    if (token === "{" || token === "[") {
      frames.push(token === "{" ? new Set() : null);
      if (frames.length > 8) return false;
    } else if (token === "}" || token === "]") frames.pop();
    else if (key !== undefined) {
      const name: unknown = JSON.parse(token.slice(0, -key.length));
      const frame = frames.at(-1);
      if (typeof name !== "string" || !frame || frame.has(name)) return false;
      frame.add(name);
    }
  }
  return true;
}

function readToken(value: unknown): { token: string; logprob: number } | undefined {
  if (
    !record(value) ||
    typeof value.token !== "string" ||
    !value.token ||
    !value.token.isWellFormed() ||
    typeof value.logprob !== "number" ||
    !Number.isFinite(value.logprob) ||
    value.logprob > 0
  )
    return undefined;
  return { token: value.token, logprob: value.logprob };
}

/** Rank by log odds; use the nearest observable bound for a censored label. */
function readLogOdds(body: Buffer): number | undefined {
  let reply: unknown;
  try {
    const json = decode.decode(body);
    reply = JSON.parse(json);
    if (!unambiguousJson(json)) return undefined;
  } catch {
    return undefined;
  }
  if (
    !record(reply) ||
    reply.done !== true ||
    reply.model !== QWEN_MODEL_ID ||
    "error" in reply ||
    [reply.remote_host, reply.remote_model].some((value) => value !== undefined && value !== "") ||
    (reply.done_reason !== undefined &&
      reply.done_reason !== "length" &&
      reply.done_reason !== "stop") ||
    (reply.eval_count !== undefined && reply.eval_count !== LIMITS.predictTokens) ||
    (reply.prompt_eval_count !== undefined &&
      (typeof reply.prompt_eval_count !== "number" ||
        !Number.isSafeInteger(reply.prompt_eval_count) ||
        reply.prompt_eval_count < 0 ||
        reply.prompt_eval_count + LIMITS.predictTokens > LIMITS.contextTokens)) ||
    !isArray(reply.logprobs) ||
    reply.logprobs.length !== LIMITS.predictTokens
  )
    return undefined;
  const first: unknown = reply.logprobs[0];
  const emitted = readToken(first);
  if (
    !emitted ||
    reply.response !== emitted.token ||
    !record(first) ||
    !isArray(first.top_logprobs) ||
    !first.top_logprobs.length ||
    first.top_logprobs.length > LIMITS.topLogprobs
  )
    return undefined;
  const distribution = new Map<string, number>();
  let floor = Infinity;
  for (const value of first.top_logprobs) {
    const entry = readToken(value);
    if (!entry || distribution.has(entry.token)) return undefined;
    distribution.set(entry.token, entry.logprob);
    floor = Math.min(floor, entry.logprob);
  }
  if (distribution.get(emitted.token) !== emitted.logprob) return undefined;
  const yes = distribution.get("yes");
  const no = distribution.get("no");
  if (yes === undefined) return no === undefined ? undefined : floor - no;
  // If `no` is censored, its log probability is at most the returned floor.
  // sigmoid(yes - floor) is therefore a lower bound, not an invented `no` score.
  return yes - (no ?? floor);
}

async function waitUntilAborted<T>(signal: AbortSignal, work: () => T | Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const stopped = Promise.withResolvers<never>();
  const listener = addAbortListener(signal, () => stopped.reject(new Error("Qwen rerank stopped")));
  try {
    return await Promise.race([
      stopped.promise,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return work();
      }),
    ]);
  } finally {
    listener[Symbol.dispose]();
  }
}

/** Reorder the exact approved selection. Any failed pair withholds the whole batch. */
export async function rerankWithQwen(options: QwenRerankOptions): Promise<ModelRerankResult> {
  const {
    signal,
    authorize,
    verifyBeforeDispatch,
    modelAvailable,
    snapshotDigest,
    query,
    excerpts,
  } = options;
  if (signal.aborted) return refuse("aborted");
  const prepared = preparePairs(query, excerpts, snapshotDigest);
  if ("status" in prepared) return prepared;
  const available = () => {
    try {
      return modelAvailable() === true;
    } catch {
      return false;
    }
  };
  const unavailable = { status: "unavailable", reason: "exact-model-unavailable" } as const;
  if (!available()) return unavailable;

  const { pairs } = prepared;
  const candidateIds = Object.freeze(pairs.map(({ id }) => id));
  const bodies = pairs.map(({ body }) => body);
  const operation = "rerank";
  const requestDigest = sha256(
    JSON.stringify([
      "qwen-pair-rerank/v2",
      operation,
      QWEN_TARGET,
      METHOD,
      QWEN_MODEL_ID,
      snapshotDigest,
      candidateIds,
      LIMITS,
      bodies,
    ])
  );
  const scope: ModelAssistScope = Object.freeze({
    operation,
    snapshotDigest,
    candidateIds,
    requestDigest,
    target: QWEN_TARGET,
    inputBytes: bodies.reduce((bytes, body) => bytes + Buffer.byteLength(body), 0),
  });

  let expiresAt: number;
  try {
    const grant = await waitUntilAborted(signal, () => authorize(scope));
    if (signal.aborted) return refuse("aborted");
    if (!grant) return refuse("grant-denied");
    const { requestDigest: grantedDigest, provider, modelId, dataClass, expiresAt: expiry } = grant;
    if (
      grantedDigest !== requestDigest ||
      provider !== QWEN_TARGET.provider ||
      modelId !== QWEN_MODEL_ID ||
      (dataClass !== "public" && dataClass !== "synthetic" && dataClass !== "local-only") ||
      !Number.isSafeInteger(expiry) ||
      expiry <= Date.now()
    )
      return refuse("grant-denied");
    expiresAt = expiry;
  } catch {
    return refuse(signal.aborted ? "aborted" : "grant-denied");
  }

  // The host owns the approval window. One inference budget covers every recheck and pair.
  const controller = new AbortController();
  const active = AbortSignal.any([signal, controller.signal]);
  const deadline = performance.now() + LIMITS.timeoutMs;
  const timer = setTimeout(
    () => controller.abort(),
    Math.min(LIMITS.timeoutMs, expiresAt - Date.now())
  );
  const cutoff = (): Refusal | undefined => {
    if (signal.aborted) return refuse("aborted");
    if (active.aborted || Date.now() >= expiresAt || performance.now() >= deadline)
      return refuse("deadline");
    return undefined;
  };
  try {
    const ranked: { id: string; logOdds: number }[] = [];
    let positivePairs = 0;
    for (const { id, body } of pairs) {
      const beforeVerify = cutoff();
      if (beforeVerify) return beforeVerify;
      await waitUntilAborted(active, verifyBeforeDispatch);
      const wire = await waitUntilAborted<WireReply | typeof unavailable>(
        active,
        () => cutoff() ?? (!available() ? unavailable : postPair(body, active))
      );
      const afterPost = cutoff();
      if (afterPost) return afterPost;
      if (wire.status !== "received") return wire;
      if (!available()) return unavailable;
      const logOdds = readLogOdds(wire.body);
      if (logOdds === undefined) return refuse("invalid-response");
      if (logOdds > 0) positivePairs++;
      ranked.push({ id, logOdds });
    }
    const rankedCandidateIds = ranked.sort((a, b) => b.logOdds - a.logOdds).map(({ id }) => id);
    return (
      cutoff() ?? {
        status: "ranked",
        basis: "qwen-pair-rerank",
        modelId: `${QWEN_TARGET.provider}/${QWEN_MODEL_ID}`,
        rankedCandidateIds,
        unrankedCandidateIds: [],
        positivePairs,
      }
    );
  } catch (error) {
    const stopped = cutoff();
    if (stopped) return stopped;
    // Preserve the host verifier's reason (e.g. stale generation) for the route owner.
    throw error;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
