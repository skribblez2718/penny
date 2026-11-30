import { modelId } from "../roster.mjs";
import { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import { clampThinkingLevel } from "@earendil-works/pi-ai";
import { system, hash } from "./suite.mjs";

import { inspectPayload, rawUsage, emptyUsage } from "./wire.mjs";

export function inspect(runtime, entry, requested) {
  const model = runtime.getPhysicalModel(entry.provider, entry.id);
  if (!model || model.provider !== entry.provider || model.id !== entry.id)
    return { status: "model-unavailable" };
  if (
    !model.reasoning ||
    !["openai-codex-responses", "openai-completions", "openai-responses"].includes(model.api)
  )
    return { status: "unsupported" };
  const level = clampThinkingLevel(model, requested),
    mapped = model.thinkingLevelMap?.[level] ?? level;
  const modelConfigDigest = hash(
    JSON.stringify([
      model.baseUrl,
      model.contextWindow,
      model.maxTokens,
      model.thinkingLevelMap,
      model.compat,
      model.samplingParams,
      model.samplingParamsByThinkingLevel,
    ])
  );
  return {
    status: level === "off" ? "unsupported" : "ready",
    api: model.api,
    level,
    mapped,
    modelConfigDigest,
  };
}
const { AbortController, AbortSignal } = globalThis;

export async function attempt(
  runtime,
  entry,
  level,
  prompt,
  timeoutMs,
  outer,
  pinnedId,
  { instruction = system, wireRole } = {}
) {
  const plan = inspect(runtime, entry, level);
  if (plan.status !== "ready") return plan;
  let model = runtime.getPhysicalModel(entry.provider, entry.id);
  if (wireRole) {
    if (
      entry.provider !== "ollama" ||
      model.api !== "openai-completions" ||
      !["system", "developer"].includes(wireRole)
    )
      return { status: "unsupported" };
    // Per-request copy, no persistent modification to the operator's Pi catalog.
    model = {
      ...model,
      compat: { ...model.compat, supportsDeveloperRole: wireRole === "developer" },
    };
  }
  let wire = null,
    usage = emptyUsage();
  const control = new AbortController(),
    deadline = AbortSignal.timeout(timeoutMs),
    signal = AbortSignal.any([control.signal, deadline, outer]);
  let payloadEffort = null,
    observedModel = null,
    refusal = null,
    httpStatus = null,
    dispatched = false;
  function observeId(id) {
    if (id == null) return;
    const previous = observedModel;
    if (typeof id === "string" && modelId.test(id)) {
      observedModel = id;
      if (
        (previous === null || previous === id) &&
        (pinnedId === undefined || pinnedId === id) &&
        (id === entry.id || entry.responseIds?.includes(id))
      )
        return;
    }
    refusal = "identity-mismatch";
    throw Error(refusal);
  }
  // Only the trusted Pi model configuration determines the inference destination.
  async function boundedFetch(input, init) {
    const url = new globalThis.URL(input instanceof globalThis.Request ? input.url : input);
    if (
      dispatched ||
      !wire ||
      !payloadEffort ||
      url.origin !== new globalThis.URL(model.baseUrl).origin ||
      init?.method !== "POST"
    )
      throw Error("unexpected inference request");
    dispatched = true;
    const response = await globalThis.fetch(input, {
      ...init,
      redirect: "error",
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
    });
    httpStatus = response.status;
    if (!response.body) return response;
    let received = 0;
    const body = response.body.pipeThrough(
      new globalThis.TransformStream({
        transform(chunk, controller) {
          received += chunk.byteLength;
          if (received > 8 * 1024 * 1024) {
            refusal = "output-limit";
            controller.error(Error(refusal));
          } else controller.enqueue(chunk);
        },
      })
    );
    return new globalThis.Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }
  const start = performance.now();
  async function collect() {
    const stream = runtime.streamSimple(
      model,
      { systemPrompt: instruction, messages: [{ role: "user", content: prompt, timestamp: 0 }] },
      {
        reasoning: level,
        transport: "sse",
        signal,
        fetch: boundedFetch,
        maxRetries: 0,
        cacheRetention: "none",
        timeoutMs,
        onProviderStreamEvent(event) {
          observeId(event?.response?.model ?? event?.model);
          usage = rawUsage(event, usage);
        },
        onPayload(body, effective) {
          if (
            body.model !== entry.id ||
            effective.id !== entry.id ||
            effective.provider !== entry.provider
          ) {
            refusal = "identity-mismatch";
            throw Error(refusal);
          }
          payloadEffort = body.reasoning?.effort ?? body.reasoning_effort ?? null;
          if (typeof payloadEffort !== "string" || payloadEffort !== plan.mapped) {
            refusal = "effort-unverified";
            throw Error(refusal);
          }
          wire = inspectPayload(body, instruction, prompt, wireRole);
          if (!wire) {
            refusal = "prompt-unverified";
            throw Error(refusal);
          }
        },
      }
    );
    let bytes = 0;
    for await (const event of stream) {
      if (signal.aborted) return { status: "interrupted" };
      if (event.type === "thinking_delta" || event.type === "text_delta") {
        bytes += Buffer.byteLength(event.delta);
        if (bytes > 512 * 1024) return { status: "output-limit" };
      }
      if (event.type === "error") return { status: refusal ?? "provider-error" };
      if (event.type !== "done") continue;
      const m = event.message;
      observeId(m.responseModel);
      if (
        m.model !== entry.id ||
        m.provider !== entry.provider ||
        m.api !== plan.api ||
        observedModel === null
      )
        return { status: "identity-mismatch" };
      if (!payloadEffort || (m.providerThinkingLevel && m.providerThinkingLevel !== payloadEffort))
        return { status: "effort-unverified" };
      if (m.stopReason === "length") return { status: "output-limit" };
      if (m.stopReason !== "stop" || m.content.some((b) => !["text", "thinking"].includes(b.type)))
        return { status: "invalid-response" };
      const text = m.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("");
      if (Buffer.byteLength(text) > 65536) return { status: "output-limit" };
      return { status: "completed", text, usage };
    }
    return { status: "invalid-response" };
  }
  let stop;
  try {
    const aborted = new Promise((resolve) => {
      stop = () => resolve({ status: "interrupted" });
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
    });
    const r = signal.aborted ? { status: "interrupted" } : await Promise.race([collect(), aborted]);
    return {
      ...r,
      status: outer.aborted ? "interrupted" : deadline.aborted ? "timeout" : r.status,
      wire,
      mapped: plan.mapped,
      payloadEffort,
      observedModel,
      httpStatus,
      ms: Math.round(performance.now() - start),
    };
  } catch {
    return {
      status: outer.aborted
        ? "interrupted"
        : deadline.aborted
          ? "timeout"
          : (refusal ?? "provider-error"),
      wire,
      mapped: plan.mapped,
      payloadEffort,
      observedModel,
      httpStatus,
      ms: Math.round(performance.now() - start),
    };
  } finally {
    signal.removeEventListener("abort", stop);
    control.abort();
  }
}
