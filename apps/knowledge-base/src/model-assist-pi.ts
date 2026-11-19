import type { ModelRuntime } from "@earendil-works/pi-coding-agent";

export type PiModelRuntime = Pick<ModelRuntime, "getPhysicalModel" | "streamSimple">;

// Only this SDK transport has been admitted for this adapter. No proxy, URL override,
// virtual model, WebSocket fallback, or cross-provider selection is supported.
export const PI_MODEL_ASSIST_TARGET = Object.freeze({
  provider: "openai-codex",
  api: "openai-codex-responses",
  baseUrl: "https://chatgpt.com/backend-api",
});
const RESPONSES_URL = `${PI_MODEL_ASSIST_TARGET.baseUrl}/codex/responses`;

export type PiModelCompletion =
  | { readonly status: "completed"; readonly text: string }
  | { readonly status: "unavailable"; readonly reason: "exact-model-unavailable" }
  | {
      readonly status: "refused";
      readonly reason:
        | "aborted"
        | "deadline"
        | "output-limit"
        | "provider-failed"
        | "invalid-response";
    };

interface PiModelCall {
  readonly runtime: PiModelRuntime;
  readonly modelId: string;
  readonly systemPrompt: string;
  readonly payload: string;
  readonly signal: AbortSignal;
  readonly expiresAt: number;
  readonly timeoutMs: number;
  readonly maxWireBytes: number;
  readonly maxOutputBytes: number;
}

/** One bounded, text-only Pi SDK completion. Call only after host authorization. */
export async function completeWithPi(call: PiModelCall): Promise<PiModelCompletion> {
  if (call.signal.aborted) return { status: "refused", reason: "aborted" };
  if (call.expiresAt <= Date.now()) return { status: "refused", reason: "deadline" };
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, call.signal]);
  const deadline = Math.min(call.expiresAt, Date.now() + call.timeoutMs);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let removeListener: (() => void) | undefined;
  let exceeded = false;
  try {
    const model = call.runtime.getPhysicalModel(PI_MODEL_ASSIST_TARGET.provider, call.modelId);
    const isExact = (candidate: { provider: string; id: string; api: string; baseUrl: string }) =>
      candidate.provider === PI_MODEL_ASSIST_TARGET.provider &&
      candidate.id === call.modelId &&
      candidate.api === PI_MODEL_ASSIST_TARGET.api &&
      candidate.baseUrl === PI_MODEL_ASSIST_TARGET.baseUrl;
    if (!model || !isExact(model))
      return { status: "unavailable", reason: "exact-model-unavailable" };

    // Race the SDK wait as well as forwarding cancellation; never admit late output.
    const cancelled = new Promise<PiModelCompletion>((resolve) => {
      const finish = () =>
        resolve({
          status: "refused",
          reason: exceeded ? "output-limit" : call.signal.aborted ? "aborted" : "deadline",
        });
      signal.addEventListener("abort", finish, { once: true });
      removeListener = () => signal.removeEventListener("abort", finish);
      timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
    });

    let dispatched = false;
    const fetchExact: typeof fetch = async (url, init) => {
      signal.throwIfAborted();
      if (
        Date.now() >= deadline ||
        dispatched ||
        url !== RESPONSES_URL ||
        init?.method !== "POST" ||
        new Headers(init.headers).has("host")
      ) {
        throw new Error("Model dispatch refused");
      }
      dispatched = true;
      const response = await fetch(url, { ...init, signal, redirect: "error" });
      if (!response.body) return response;
      let bytes = 0;
      const body = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, sink) {
            bytes += chunk.byteLength;
            if (bytes > call.maxWireBytes) {
              exceeded = true;
              controller.abort();
              sink.error(new Error("Model response exceeded its wire limit"));
            } else sink.enqueue(chunk);
          },
        })
      );
      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    };

    const read = async (): Promise<PiModelCompletion> => {
      signal.throwIfAborted();
      const stream = call.runtime.streamSimple(
        model,
        {
          systemPrompt: call.systemPrompt,
          messages: [{ role: "user", content: call.payload, timestamp: Date.now() }],
        },
        {
          signal,
          transport: "sse",
          maxRetries: 0,
          cacheRetention: "none",
          toolChoice: "none",
          fetch: fetchExact,
          onPayload(_payload, effectiveModel) {
            if (!isExact(effectiveModel)) throw new Error("Effective model mismatch");
          },
        }
      );
      // Codex does not send a provider max-output-token option. Stop on local byte/time limits.
      let bytes = 0;
      for await (const event of stream) {
        if (
          event.type === "toolcall_start" ||
          event.type === "toolcall_delta" ||
          event.type === "toolcall_end"
        ) {
          return { status: "refused", reason: "invalid-response" };
        }
        if (event.type === "text_delta" || event.type === "thinking_delta") {
          bytes += Buffer.byteLength(event.delta, "utf8");
          if (bytes > call.maxOutputBytes) {
            exceeded = true;
            controller.abort();
            return { status: "refused", reason: "output-limit" };
          }
        }
        if (event.type === "error") return { status: "refused", reason: "provider-failed" };
        if (event.type !== "done") continue;
        if (event.message.stopReason === "length")
          return { status: "refused", reason: "output-limit" };
        if (
          event.message.stopReason !== "stop" ||
          event.message.provider !== model.provider ||
          event.message.api !== model.api ||
          event.message.model !== model.id ||
          event.message.content.some((block) => block.type !== "text" && block.type !== "thinking")
        )
          return { status: "refused", reason: "invalid-response" };
        const text = event.message.content
          .flatMap((block) => (block.type === "text" ? [block.text] : []))
          .join("");
        if (Buffer.byteLength(text, "utf8") > call.maxOutputBytes)
          return { status: "refused", reason: "output-limit" };
        return { status: "completed", text };
      }
      return { status: "refused", reason: "invalid-response" };
    };

    const result = await Promise.race([read(), cancelled]);
    if (exceeded) return { status: "refused", reason: "output-limit" };
    if (call.signal.aborted) return { status: "refused", reason: "aborted" };
    if (Date.now() >= deadline) return { status: "refused", reason: "deadline" };
    return result;
  } catch {
    return { status: "refused", reason: call.signal.aborted ? "aborted" : "provider-failed" };
  } finally {
    clearTimeout(timer);
    removeListener?.();
    controller.abort();
  }
}
