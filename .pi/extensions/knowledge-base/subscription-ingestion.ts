import { isDeepStrictEqual } from "node:util";
import type { Api, Model } from "@earendil-works/pi-ai";
import type { ModelRegistry } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { Value } from "typebox/value";
import type { ExtractionBinding } from "../../../apps/knowledge-base/src/ingestion/extraction-run-proposal.js";
import type { ExtractionTransportAccess } from "../../../apps/knowledge-base/src/ingestion/extraction-run.js";
import { COVERAGE_CANDIDATE_PROMPT_V1 } from "../../../apps/knowledge-base/src/ingestion/openai-candidate-prompt.js";
import {
  boundedOpenAIEventStream,
  type OpenAIStreamFault,
} from "../../../apps/knowledge-base/src/ingestion/openai-extraction.js";
import {
  bindCandidateEnvelope,
  candidateInput,
  completedMessage,
} from "../../../apps/knowledge-base/src/ingestion/openai-extraction-response.js";
import type { ProcessorTransport } from "../../../apps/knowledge-base/src/ingestion/processor-contract.js";
import { identity } from "../../../apps/knowledge-base/src/provenance-source.js";
import { PilotHttpError, pilotDispatch, pilotEndpoint } from "./openai-pilot-http.js";

const provider = "openai";
const api = "openai-responses";
const baseUrl = "https://api.openai.com/v1";
const modelId = "gpt-6.1-sol";
const reasoning = "high";
export const pilotRequestBytes = 64 * 1024;
// SSE may send one token fragment per event, repeating IDs and other metadata
// in each frame. Bound the wire separately from the 64 KiB candidate payload.
const streamBytes = 16 * 1024 * 1024;
// Keep the former three-minute allowance for stalls, not for the entire
// response: a high-reasoning model can stream a valid dense section for longer.
const stallTimeoutMs = 180_000;
export const pilotRequestMaxMs = 8 * 60_000;
export const pilotResponseBytes = 64 * 1024;
// The processor requires a row ceiling as well as a byte ceiling. A JSON row
// consumes at least one byte; the byte limit already bounds this workload.
// Do not make the row ceiling an extraction or sampling target.
export const pilotMaxProposals = pilotResponseBytes;
const count = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const eventHeader = Type.Object({ type: Type.String() });
const createdEvent = Type.Object({
  response: Type.Object({ id: Type.String({ minLength: 1 }), model: Type.Literal(modelId) }),
});
const terminalEvent = Type.Object({
  type: Type.Union([Type.Literal("response.completed"), Type.Literal("response.incomplete")]),
  response: Type.Object({
    id: Type.String({ minLength: 1 }),
    model: Type.Literal(modelId),
    status: Type.Union([Type.Literal("completed"), Type.Literal("incomplete")]),
    usage: Type.Object({ input_tokens: count, output_tokens: count, total_tokens: count }),
    output: Type.Unknown(),
  }),
});

function exact(model: Model<Api> | undefined): model is Model<typeof api> {
  return (
    model?.provider === provider &&
    model.api === api &&
    model.baseUrl === baseUrl &&
    model.id === modelId &&
    model.input.includes("text") &&
    model.reasoning &&
    (model.thinkingLevelMap?.high ?? reasoning) === reasoning &&
    model.thinkingLevelMap?.high !== null &&
    Object.keys(model.headers ?? {}).length === 0
  );
}

/** Resolve the physical catalog entry and auth status without requesting a credential. */
export function subscriptionPilotModel(registry: ModelRegistry) {
  const model = registry.find(provider, modelId);
  if (
    !exact(model) ||
    registry.getRegisteredNativeProvider(provider) ||
    registry.getRegisteredProviderConfig(provider)
  )
    return;
  const auth = registry.getProviderAuthStatus(provider);
  return auth.configured && auth.source === "stored" && registry.isUsingOAuth(model)
    ? model
    : undefined;
}

export function subscriptionPilotBinding(model: Model<typeof api>): ExtractionBinding {
  const recipient = {
    provider,
    api,
    endpoint: pilotEndpoint,
    modelId,
    projectRef: "pi-chatgpt-subscription",
  };
  const usage = { unit: "tokens", max: model.contextWindow + model.maxTokens };
  // The subscription route returns tokens, not money or remaining plan quota.
  const spend = { unit: "not-metered-by-subscription", max: 0 };
  return {
    recipient,
    selection: {
      adapter: "pi-openai-subscription",
      version: "1",
      config: identity(
        "pi-openai-subscription-v2",
        reasoning,
        COVERAGE_CANDIDATE_PROMPT_V1,
        pilotRequestBytes,
        streamBytes,
        stallTimeoutMs,
        pilotRequestMaxMs
      ),
      recipient: identity("pi-openai-subscription-recipient-v1", recipient),
    },
    usage,
    spend,
    // Approval still has its own short deadline. A static revision keeps identical checkpoint pins across restarts.
    expiresAt: Number.MAX_SAFE_INTEGER,
  };
}

type TerminalFault = "metadata" | "usage";

function pilotFailureMessage(
  httpStatus: number | undefined,
  deadline: "request" | "stalled" | undefined,
  providerEvents: number,
  streamFault: OpenAIStreamFault | undefined,
  terminalFault: TerminalFault | undefined,
  headersAccepted: boolean,
  attempted: boolean
): string {
  if (httpStatus !== undefined) return `OpenAI returned HTTP ${httpStatus}.`;
  if (deadline === "request")
    return `The subscription request reached its overall deadline after ${providerEvents} provider events.`;
  if (deadline === "stalled")
    return `The subscription request stalled without progress (${providerEvents} provider events received).`;
  if (streamFault === "wire-limit") return "OpenAI’s response exceeded the streaming byte limit.";
  if (streamFault === "invalid-utf8") return "OpenAI’s stream contained invalid UTF-8.";
  if (streamFault === "incomplete-framing") return "OpenAI’s stream ended in an incomplete event.";
  if (terminalFault === "metadata")
    return "OpenAI’s terminal response did not match the requested model or response identity.";
  if (terminalFault === "usage") return "OpenAI’s terminal token usage could not be verified.";
  if (headersAccepted) return "OpenAI’s stream ended without a verifiable result and usage.";
  return attempted
    ? "No usable HTTP response was received from OpenAI."
    : "Pi did not dispatch the subscription request.";
}

export function openSubscriptionPilot(
  registry: ModelRegistry,
  binding: ExtractionBinding,
  current: () => boolean,
  reportFailure?: (message: string) => void
): ExtractionTransportAccess {
  const stillSelected = () => {
    if (!current()) return;
    const model = subscriptionPilotModel(registry);
    return model && isDeepStrictEqual(subscriptionPilotBinding(model), binding) ? model : undefined;
  };
  if (!stillSelected()) return { status: "credential-unavailable" };
  const dispatch = pilotDispatch();
  const transport: ProcessorTransport = {
    binding: () => binding.selection,
    async submit(request, controls) {
      const model = stillSelected();
      if (
        !model ||
        controls.signal.aborted ||
        !isDeepStrictEqual(request.selection, binding.selection) ||
        request.usage.unit !== binding.usage.unit ||
        request.usage.max < binding.usage.max ||
        request.spend.unit !== binding.spend.unit ||
        Buffer.byteLength(request.body) > pilotRequestBytes
      )
        return;
      const pin = candidateInput(request.body);
      if (!pin) return;
      const payload = {
        model: modelId,
        store: false,
        stream: true,
        tool_choice: "none",
        reasoning: { effort: reasoning },
        input: [
          { role: "developer", content: COVERAGE_CANDIDATE_PROMPT_V1 },
          { role: "user", content: [{ type: "input_text", text: request.body }] },
        ],
      };
      const body = JSON.stringify(payload);
      if (Buffer.byteLength(body) > pilotRequestBytes) return;
      const abort = new AbortController();
      let deadline: "request" | "stalled" | undefined;
      const expire = (reason: NonNullable<typeof deadline>) => {
        deadline = reason;
        abort.abort();
      };
      const idleTimer = setTimeout(() => expire("stalled"), stallTimeoutMs);
      const requestTimer = setTimeout(() => expire("request"), pilotRequestMaxMs);
      const signal = AbortSignal.any([controls.signal, abort.signal]);
      const active = () => !signal.aborted && stillSelected() !== undefined;
      let providerEvents = 0;
      const refused = () => new Error("Pi subscription extraction refused");
      let payloadChecked = false;
      let attempted = false;
      let headersAccepted = false;
      let streamFault: OpenAIStreamFault | undefined;
      let terminalFault: TerminalFault | undefined;
      let httpStatus: number | undefined;
      let metersConfirmed = false;
      let createdId: string | undefined;
      let refusal = false;
      let terminal:
        | { id: string; status: "completed" | "incomplete"; tokens: number; text?: string }
        | undefined;
      try {
        const stream = registry.stream(
          model,
          {
            systemPrompt: COVERAGE_CANDIDATE_PROMPT_V1,
            messages: [{ role: "user", content: request.body, timestamp: Date.now() }],
          },
          {
            signal,
            timeoutMs: pilotRequestMaxMs,
            maxRetries: 0,
            cacheRetention: "none",
            toolChoice: "none",
            reasoningEffort: reasoning,
            transformHeaders(headers) {
              if (Object.keys(headers).length) throw refused();
              return {};
            },
            onPayload(_sdkPayload, effective) {
              if (!active() || payloadChecked || !exact(effective)) throw refused();
              payloadChecked = true;
              // Do not inherit extra sampling settings, tools or caching from Pi defaults.
              // Sign in with ChatGPT rejects max_output_tokens; enforce a local stream bound instead.
              return payload;
            },
            async fetch(url, init) {
              const bearer = new Headers(init?.headers).get("authorization");
              if (
                !active() ||
                !payloadChecked ||
                attempted ||
                url !== pilotEndpoint ||
                init?.method !== "POST" ||
                init.body !== body ||
                init.signal?.aborted ||
                !bearer ||
                !/^Bearer (?!sk-)[!-~]+$/u.test(bearer)
              )
                throw refused();
              attempted = true;
              if (!controls.start() || !active()) throw refused();
              idleTimer.refresh();
              const transferSignal = init.signal ? AbortSignal.any([signal, init.signal]) : signal;
              try {
                const response = await dispatch(pilotEndpoint, {
                  method: "POST",
                  redirect: "error",
                  signal: transferSignal,
                  body,
                  headers: { authorization: bearer },
                });
                const stream = boundedOpenAIEventStream(
                  response,
                  streamBytes,
                  transferSignal,
                  (fault) => {
                    streamFault = fault;
                  }
                );
                headersAccepted = true;
                idleTimer.refresh();
                return stream;
              } catch (error) {
                if (error instanceof PilotHttpError) httpStatus = error.status;
                throw refused();
              }
            },
            onProviderStreamEvent(event, effective) {
              if (
                !active() ||
                !attempted ||
                !exact(effective) ||
                terminal ||
                !Value.Check(eventHeader, event)
              )
                throw refused();
              providerEvents++;
              idleTimer.refresh();
              if (event.type === "response.created") {
                if (createdId || !Value.Check(createdEvent, event)) throw refused();
                createdId = event.response.id;
                return;
              }
              refusal ||= event.type.startsWith("response.refusal.");
              if (event.type !== "response.completed" && event.type !== "response.incomplete")
                return;
              if (!Value.Check(terminalEvent, event)) {
                terminalFault = "metadata";
                throw refused();
              }
              const { id, status, usage } = event.response;
              const { input_tokens: input, output_tokens: output, total_tokens: total } = usage;
              if (id !== createdId || event.type !== `response.${status}`) {
                terminalFault = "metadata";
                throw refused();
              }
              if (
                input === 0 ||
                input + output !== total ||
                !controls.reportUsage({ knownUnits: total, knownSpend: 0, uncertain: true })
              ) {
                terminalFault = "usage";
                throw refused();
              }
              const final =
                !refusal && status === "completed" && output > 0
                  ? completedMessage(event.response.output)
                  : undefined;
              terminal = { id, status, tokens: total, text: final?.content[0].text };
            },
          }
        );
        for await (const event of stream) {
          if (!active() || event.type === "error" || event.type.startsWith("toolcall_")) return;
          if (event.type !== "done") continue;
          const { message } = event;
          if (
            !terminal ||
            message.model !== modelId ||
            message.provider !== provider ||
            message.api !== api ||
            message.responseId !== terminal.id ||
            message.usage.totalTokens !== terminal.tokens
          )
            return;
          metersConfirmed = true;
          const usage = { knownUnits: terminal.tokens, knownSpend: 0, uncertain: false };
          if (terminal.status === "incomplete" && message.stopReason === "length")
            return { status: "partial", usage };
          const [output, ...extra] = message.content.filter((item) => item.type !== "thinking");
          const envelope =
            terminal.status === "completed" &&
            message.stopReason === "stop" &&
            output?.type === "text" &&
            output.text === terminal.text &&
            !extra.length
              ? bindCandidateEnvelope(output.text, pin, request.maxResponseBytes)
              : undefined;
          // The coordinator rechecks every row and its evidence, retaining only valid
          // pending candidates. A rejected row must not erase others in a bound reply.
          if (envelope?.status === "bound")
            return { status: "complete", bytes: envelope.bytes, usage };
          reportFailure?.(
            `OpenAI’s candidate response was rejected (${envelope?.status ?? "terminal-text-mismatch"}).`
          );
          return { status: "failed", usage };
        }
      } catch {
        // Do not echo provider errors, request text or credential diagnostics.
      } finally {
        clearTimeout(idleTimer);
        clearTimeout(requestTimer);
        abort.abort();
        if (!metersConfirmed && !controls.signal.aborted && current()) {
          // Never forward SDK errors, which may include request details or response bodies.
          reportFailure?.(
            pilotFailureMessage(
              httpStatus,
              deadline,
              providerEvents,
              streamFault,
              terminalFault,
              headersAccepted,
              attempted
            )
          );
        }
      }
    },
  };
  return { status: "ready", recipient: binding.recipient, transport };
}
