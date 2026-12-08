import { addAbortListener } from "node:events";
import { isDeepStrictEqual } from "node:util";
import { clampThinkingLevel, type Api, type Model } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { PI_MODEL_ASSIST_TARGET } from "../model-assist-pi.js";
import type { ExtractionBinding } from "./extraction-run-proposal.js";
import type { ExtractionTransportAccess } from "./extraction-run.js";
import { OPENAI_CANDIDATE_PROMPT_V1 } from "./openai-candidate-prompt.js";
import {
  openAIExtractionPolicy,
  type OpenAIExtractionQualification,
} from "./openai-extraction-policy.js";
import {
  candidateInput,
  completedCandidateBytes,
  observeOpenAIResponse,
} from "./openai-extraction-response.js";
import type {
  ProcessorControls,
  ProcessorReceipt,
  ProcessorSubmission,
  ProcessorTransport,
} from "./processor-contract.js";

export {
  OPENAI_EXTRACTION_USAGE_UNIT,
  type OpenAIExtractionQualification,
} from "./openai-extraction-policy.js";

const target = PI_MODEL_ASSIST_TARGET;
const responsesUrl = `${target.baseUrl}/responses`;

function isResponses(model: Model<Api> | undefined): model is Model<"openai-responses"> {
  return model?.api === target.api;
}

/** For trusted composition and approval tooling; describes a reservation, not an authorization.
 * Set the processor's selection to `selection` and cover `usage` and `spend` in the
 * per-submission policy. Run-wide ceilings and transfer authority remain with the coordinator.
 */
export function describeOpenAIExtraction(config: OpenAIExtractionQualification) {
  const { selection, usage, spend } = openAIExtractionPolicy(config);
  return { selection, usage, spend };
}

interface OpenAIExtractionDependencies {
  /** Use Pi's built-in OpenAI provider, with no custom auth/stream code or header commands. */
  readonly runtime: Pick<
    ModelRuntime,
    "getPhysicalModel" | "getRegisteredNativeProvider" | "getRegisteredProviderConfig" | "stream"
  >;
  /** Supplied by the trusted host for the qualified project. No lookup or refresh in this adapter. */
  readonly apiKey: string;
  /** Trusted physical dispatch, not supplied by a submission. Must honor the signal and redirect policy. */
  readonly fetch: typeof globalThis.fetch;
}

/** Local metadata for the operator-selected model and credential scope. No SDK or I/O. */
export function describeOpenAIExtractionBinding(
  config: OpenAIExtractionQualification,
  projectRef: string
): ExtractionBinding {
  const { qualification, selection, usage, spend } = openAIExtractionPolicy(config);
  return Object.freeze({
    recipient: Object.freeze({
      provider: target.provider,
      api: target.api,
      endpoint: responsesUrl,
      modelId: qualification.modelId,
      projectRef,
    }),
    selection,
    usage,
    spend,
    expiresAt: qualification.expiresAt,
  });
}

/** Construct the selected adapter locally after approval, with an independently verified credential. */
export function openOpenAIExtraction(
  config: OpenAIExtractionQualification,
  projectRef: string,
  {
    runtime,
    credential,
    fetch,
  }: Omit<OpenAIExtractionDependencies, "apiKey"> & {
    credential: { readonly projectRef: string; readonly apiKey: string };
  }
): ExtractionTransportAccess {
  if (credential?.projectRef !== projectRef) return { status: "credential-unavailable" };
  if (typeof fetch !== "function") return { status: "exact-model-unavailable" };
  const { recipient } = describeOpenAIExtractionBinding(config, projectRef);
  try {
    const model = runtime.getPhysicalModel(recipient.provider, recipient.modelId);
    if (
      !model ||
      model.id !== recipient.modelId ||
      model.provider !== recipient.provider ||
      model.api !== recipient.api ||
      model.baseUrl !== target.baseUrl
    )
      return { status: "exact-model-unavailable" };
  } catch {
    return { status: "exact-model-unavailable" };
  }
  try {
    return {
      status: "ready",
      recipient,
      transport: createOpenAIExtractionTransport(config, {
        runtime,
        apiKey: credential.apiKey,
        fetch,
      }),
    };
  } catch {
    return { status: "credential-unavailable" };
  }
}

function cancelBody(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

export type OpenAIStreamFault = "wire-limit" | "invalid-utf8" | "incomplete-framing";

export function boundedOpenAIEventStream(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
  onFault?: (fault: OpenAIStreamFault) => void
) {
  const contentType = response.headers.get("content-type");
  const encoding = response.headers.get("content-encoding");
  const length = response.headers.get("content-length");
  if (
    signal.aborted ||
    response.status !== 200 ||
    response.redirected ||
    (response.url !== "" && response.url !== responsesUrl) ||
    !response.body ||
    contentType?.split(";", 1)[0]?.trim().toLowerCase() !== "text/event-stream" ||
    (encoding !== null && encoding.toLowerCase() !== "identity") ||
    (length !== null && (!/^\d+$/u.test(length) || Number(length) > maxBytes))
  ) {
    cancelBody(response);
    throw new Error("Invalid OpenAI extraction response");
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let tail = "";
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, sink) {
        bytes += chunk.byteLength;
        if (bytes > maxBytes) {
          onFault?.("wire-limit");
          throw new Error("OpenAI extraction stream limit exceeded");
        }
        let decoded: string;
        try {
          decoded = decoder.decode(chunk, { stream: true });
        } catch (error) {
          onFault?.("invalid-utf8");
          throw error;
        }
        tail = (tail + decoded.slice(-4)).slice(-4);
        sink.enqueue(chunk);
      },
      flush() {
        try {
          decoder.decode();
        } catch (error) {
          onFault?.("invalid-utf8");
          throw error;
        }
        // Unlike the SDK's permissive EOF flush, do not accept an unterminated SSE frame.
        if (
          !/(?:\r\n\r\n|\n\n|\r\r)$/u.test(tail) ||
          (length !== null && Number(length) !== bytes)
        ) {
          onFault?.("incomplete-framing");
          throw new Error("Incomplete OpenAI extraction stream");
        }
      },
    }),
    { signal }
  );
  // Do not hand provider diagnostics or ambient headers to the SDK's error/logging paths.
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

/** One SDK Responses POST, no session, tools, retries, redirects, or response storage.
 * The host must isolate this built-in provider (including network/proxy and SDK diagnostics).
 * This enforces the request caps under the qualified provider contract; no client can bound
 * an unqualified tariff, stop already admitted provider work, or certify invoice totals.
 */
export function createOpenAIExtractionTransport(
  config: OpenAIExtractionQualification,
  { runtime, apiKey, fetch: dispatch }: OpenAIExtractionDependencies
): ProcessorTransport {
  const { qualification, selection, usage, spend } = openAIExtractionPolicy(config);
  if (typeof apiKey !== "string" || !/^sk-[!-~]+$/u.test(apiKey))
    throw new Error("OpenAI extraction requires an explicit API key");
  if (typeof dispatch !== "function")
    throw new Error("OpenAI extraction requires explicit dispatch");
  const authorization = `Bearer ${apiKey}`;
  function isExactModel(model: Model<Api> | undefined): model is Model<"openai-responses"> {
    return (
      isResponses(model) &&
      model.provider === target.provider &&
      model.baseUrl === target.baseUrl &&
      model.id === qualification.modelId &&
      model.input.includes("text") &&
      // Catalog contextWindow is not the provider's hard billable input ceiling.
      model.maxTokens >= qualification.maxOutputTokens &&
      model.compat?.supportsExplicitPromptCacheMode === true &&
      model.compat.supportsMaxOutputTokens !== false &&
      Object.keys(model.headers ?? {}).length === 0 &&
      (qualification.reasoning === "high"
        ? model.reasoning &&
          model.compat.supportsDeveloperRole !== false &&
          clampThinkingLevel(model, "high") === "high" &&
          (model.thinkingLevelMap?.high ?? "high") === "high"
        : !model.reasoning)
    );
  }
  function builtInTransport(): boolean {
    const overlay = runtime.getRegisteredProviderConfig(target.provider);
    return (
      !runtime.getRegisteredNativeProvider(target.provider) &&
      !overlay?.streamSimple &&
      !overlay?.headers &&
      !overlay?.oauth &&
      !overlay?.authHeader
    );
  }
  return Object.freeze({
    binding: () => selection,
    async submit(
      request: ProcessorSubmission,
      controls: ProcessorControls
    ): Promise<ProcessorReceipt | undefined> {
      if (
        controls.signal.aborted ||
        Date.now() >= qualification.expiresAt ||
        !isDeepStrictEqual(request.selection, selection) ||
        request.usage.unit !== usage.unit ||
        request.spend.unit !== spend.unit ||
        !Number.isSafeInteger(request.usage.max) ||
        !Number.isSafeInteger(request.spend.max) ||
        request.usage.max < usage.max ||
        request.spend.max < spend.max ||
        !Number.isSafeInteger(request.maxResponseBytes) ||
        request.maxResponseBytes < 1 ||
        typeof request.body !== "string" ||
        Buffer.byteLength(request.body) > qualification.maxRequestBytes
      )
        return;
      const controller = new AbortController();
      const signal = controller.signal;
      const ended = Promise.withResolvers<undefined>();
      const stop = () => {
        ended.resolve(undefined);
        controller.abort();
      };
      const deadline = performance.now() + qualification.timeoutMs;
      const timer = setTimeout(stop, qualification.timeoutMs);
      const listener = addAbortListener(controls.signal, stop);
      const active = () =>
        !controls.signal.aborted && !signal.aborted && performance.now() < deadline;
      try {
        const model = runtime.getPhysicalModel(target.provider, qualification.modelId);
        if (!isExactModel(model) || !builtInTransport()) return;
        const pin = candidateInput(request.body);
        if (!pin) return;
        const options = {
          truncation: "disabled",
          text: { format: { type: "json_object" } },
          ...(qualification.reasoning === "high" ? { reasoning: { effort: "high" } } : {}),
        };
        const expectedPayload = {
          model: qualification.modelId,
          input: [
            {
              role: qualification.reasoning === "high" ? "developer" : "system",
              content: OPENAI_CANDIDATE_PROMPT_V1,
            },
            { role: "user", content: [{ type: "input_text", text: request.body }] },
          ],
          stream: true,
          prompt_cache_options: { mode: "explicit" },
          store: false,
          max_output_tokens: qualification.maxOutputTokens,
          service_tier: "default",
          tool_choice: "none",
          ...options,
        };
        let serialized: string | undefined;
        let attemptedDispatch = false;
        const blocked = () => new Error("OpenAI extraction dispatch refused");
        const fetchExact: typeof fetch = async (url, init) => {
          const headers = new Headers(init?.headers);
          if (
            attemptedDispatch ||
            !serialized ||
            url !== responsesUrl ||
            init?.method !== "POST" ||
            init.body !== serialized ||
            init.signal?.aborted ||
            headers.has("host") ||
            headers.get("authorization") !== authorization ||
            !builtInTransport() ||
            !isExactModel(runtime.getPhysicalModel(target.provider, qualification.modelId))
          )
            throw blocked();
          // Forward only what this operation needs, not SDK telemetry, project, proxy, or session headers.
          const dispatchSignal = init.signal ? AbortSignal.any([signal, init.signal]) : signal;
          const outgoing: RequestInit = {
            method: "POST",
            redirect: "error",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            signal: dispatchSignal,
            body: serialized,
            headers: {
              authorization,
              "content-type": "application/json",
              accept: "text/event-stream",
              "accept-encoding": "identity",
            },
          };
          attemptedDispatch = true;
          if (!active() || Date.now() >= qualification.expiresAt || !controls.start() || !active())
            throw blocked();
          try {
            return boundedOpenAIEventStream(
              await dispatch(responsesUrl, outgoing),
              qualification.maxStreamBytes,
              dispatchSignal
            );
          } catch {
            // Never return raw headers, error bodies, credential details, or SDK diagnostics.
            throw new Error("OpenAI extraction transfer failed");
          }
        };
        const observed = observeOpenAIResponse(
          qualification,
          request,
          (sample) => active() && controls.reportUsage(sample)
        );
        const read = async (): Promise<ProcessorReceipt | undefined> => {
          if (!active()) return;
          const stream = runtime.stream(
            model,
            {
              systemPrompt: OPENAI_CANDIDATE_PROMPT_V1,
              messages: [{ role: "user", content: request.body, timestamp: Date.now() }],
            },
            {
              apiKey,
              signal,
              transport: "sse",
              maxRetries: 0,
              timeoutMs: qualification.timeoutMs,
              cacheRetention: "none",
              maxTokens: qualification.maxOutputTokens,
              serviceTier: "default",
              toolChoice: "none",
              samplingParams: options,
              fetch: fetchExact,
              transformHeaders(headers) {
                if (Object.keys(headers).length !== 0) throw blocked();
                return {};
              },
              onPayload(payload, effective) {
                if (!active() || serialized !== undefined || !isExactModel(effective))
                  throw blocked();
                const body = JSON.stringify(payload);
                if (!body || Buffer.byteLength(body) > qualification.maxRequestBytes)
                  throw blocked();
                const decoded: unknown = JSON.parse(body);
                if (!isDeepStrictEqual(decoded, expectedPayload)) throw blocked();
                serialized = body;
              },
              onProviderStreamEvent(event, effective) {
                if (!active() || !attemptedDispatch || !isExactModel(effective)) throw blocked();
                try {
                  observed.record(event);
                } catch {
                  // Stop the transfer even if SDK iterator cleanup is waiting for the peer.
                  stop();
                  throw blocked();
                }
              },
            }
          );
          for await (const event of stream) {
            if (!active() || event.type === "error" || event.type.startsWith("toolcall_")) return;
            if (event.type !== "done") continue;
            const terminal = observed.terminal();
            const { message } = event;
            if (
              !terminal ||
              message.responseId !== terminal.id ||
              message.model !== qualification.modelId ||
              message.provider !== target.provider ||
              message.api !== target.api
            )
              return;
            if (terminal.status === "incomplete" && message.stopReason === "length")
              return { status: "partial", usage: terminal.usage };
            if (terminal.status !== "completed" || message.stopReason !== "stop") return;
            const [output, ...extras] = message.content.filter((item) => item.type !== "thinking");
            const boundText = terminal.text;
            const bytes =
              output?.type === "text" &&
              !extras.length &&
              boundText !== undefined &&
              output.text === boundText
                ? completedCandidateBytes(boundText, pin, request.maxResponseBytes)
                : undefined;
            return bytes
              ? { status: "complete", bytes, usage: terminal.usage }
              : { status: "failed", usage: terminal.usage };
          }
        };
        const receipt = await Promise.race([read(), ended.promise]);
        return active() ? receipt : undefined;
      } catch {
        // No receipt means an unresolved exchange, not a fabricated zero or an invitation to retry.
        return undefined;
      } finally {
        clearTimeout(timer);
        listener[Symbol.dispose]();
        stop();
      }
    },
  });
}
