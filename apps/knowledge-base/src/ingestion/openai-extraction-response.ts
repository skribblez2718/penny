import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { ProcessorSubmission } from "./processor-contract.js";
import {
  openAIExtractionSpend,
  type OpenAIExtractionQualification,
} from "./openai-extraction-policy.js";
import { decodeSemanticJson, isEnvelope, isProposal } from "./semantics-schema.js";

const count = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const digest = Type.String({ pattern: "^[a-f0-9]{64}$" });
const text = Type.String({ pattern: "\\S" });
const closed = { additionalProperties: false };
const candidateInputSchema = Type.Object(
  {
    version: Type.Literal(1),
    namespace: text,
    inputPin: text,
    section: Type.Object(
      { sectionId: text, path: text, digest, byteStart: count, byteEnd: count },
      closed
    ),
    text: Type.String(),
  },
  closed
);

export function candidateInput(body: string) {
  if (!body.isWellFormed()) return;
  const value = decodeSemanticJson(Buffer.from(body));
  if (!Value.Check(candidateInputSchema, value)) return;
  const {
    version,
    namespace,
    inputPin,
    section: { sectionId, path, digest, byteStart, byteEnd },
    text,
  } = value;
  // The coordinator's canonical body is the sole data disclosure. Do not normalize, project,
  // or accept extras even if an SDK/provider would silently ignore them.
  if (
    byteEnd - byteStart !== Buffer.byteLength(text) ||
    body !==
      JSON.stringify({
        version,
        namespace,
        inputPin,
        section: { sectionId, path, digest, byteStart, byteEnd },
        text,
      })
  )
    return;
  return { namespace, inputPin };
}

type CandidatePin = NonNullable<ReturnType<typeof candidateInput>>;
const responseIdentity = Type.Object({ id: text, model: text });
const providerUsage = Type.Object({
  input_tokens: count,
  output_tokens: count,
  total_tokens: count,
  input_tokens_details: Type.Object({
    cached_tokens: count,
    cache_write_tokens: Type.Optional(count),
  }),
  output_tokens_details: Type.Object({ reasoning_tokens: count }),
});
const terminalResponse = Type.Intersect([
  responseIdentity,
  Type.Object({
    status: text,
    service_tier: Type.Literal("default"),
    usage: providerUsage,
    output: Type.Unknown(),
    error: Type.Optional(Type.Unknown()),
    incomplete_details: Type.Optional(Type.Unknown()),
  }),
]);
const eventHeader = Type.Object({ type: text });
const eventResponse = Type.Object({ response: Type.Unknown() });
const itemEvent = Type.Object({
  output_index: count,
  item: Type.Object({
    id: text,
    type: Type.Union([Type.Literal("message"), Type.Literal("reasoning")]),
  }),
});
const deltaEvent = Type.Object({ output_index: count, item_id: text, delta: Type.String() });
const contentEvent = Type.Object({
  output_index: count,
  item_id: text,
  content_index: count,
  part: Type.Object({ type: Type.Union([Type.Literal("output_text"), Type.Literal("refusal")]) }),
});
const message = Type.Object({
  id: text,
  type: Type.Literal("message"),
  role: Type.Literal("assistant"),
  status: Type.Literal("completed"),
  content: Type.Tuple([Type.Object({ type: Type.Literal("output_text"), text: Type.String() })]),
});
const reasoning = Type.Object({ type: Type.Literal("reasoning") });

export function completedMessage(output: unknown) {
  if (!Array.isArray(output)) return;
  // Exactly one final assistant message. Reasoning items are never handed to the coordinator.
  const final: unknown = output.at(-1);
  if (!Value.Check(message, final)) return;
  if (!output.slice(0, -1).every((item: unknown) => Value.Check(reasoning, item))) return;
  return final;
}

type CandidateEnvelope =
  | { readonly status: "bound"; readonly bytes: Uint8Array; readonly proposals: readonly unknown[] }
  | {
      readonly status:
        | "invalid-text"
        | "byte-limit"
        | "invalid-json"
        | "invalid-envelope"
        | "pin-mismatch";
    };

/** Check the entire transport envelope. Its rows still need the coordinator's validation. */
export function bindCandidateEnvelope(
  output: string,
  pin: CandidatePin,
  maxBytes: number
): CandidateEnvelope {
  if (!output.isWellFormed()) return { status: "invalid-text" };
  if (Buffer.byteLength(output) > maxBytes) return { status: "byte-limit" };
  const bytes = Buffer.from(output);
  let value: unknown;
  try {
    value = decodeSemanticJson(bytes);
  } catch {
    return { status: "invalid-json" };
  }
  if (!isEnvelope(value)) return { status: "invalid-envelope" };
  if (value.namespace !== pin.namespace || value.inputPin !== pin.inputPin)
    return { status: "pin-mismatch" };
  return { status: "bound", bytes, proposals: value.proposals };
}

/** The qualified direct API adapter retains its all-rows wire check. */
export function completedCandidateBytes(output: string, pin: CandidatePin, maxBytes: number) {
  const result = bindCandidateEnvelope(output, pin, maxBytes);
  if (result.status === "bound" && result.proposals.every(isProposal)) return result.bytes;
}

function meterUsage(usage: Static<typeof providerUsage>, config: OpenAIExtractionQualification) {
  const { input_tokens: input, output_tokens: output, total_tokens: total } = usage;
  const { cached_tokens: cached, cache_write_tokens: written } = usage.input_tokens_details;
  if (
    input === 0 ||
    input + output !== total ||
    cached !== 0 ||
    (written !== undefined && written !== 0) ||
    usage.output_tokens_details.reasoning_tokens > output
  )
    return;
  const spend = openAIExtractionSpend(config, input, output);
  if (spend > BigInt(Number.MAX_SAFE_INTEGER)) return;
  return { knownUnits: total, knownSpend: Number(spend), uncertain: false };
}

interface OpenAITerminal {
  readonly id: string;
  readonly status: "completed" | "incomplete" | "failed";
  readonly usage: NonNullable<ReturnType<typeof meterUsage>>;
  readonly text?: string;
}

/** Meter the raw terminal event, never SDK defaults or text claiming to contain usage. */
export function observeOpenAIResponse(
  config: OpenAIExtractionQualification,
  request: ProcessorSubmission,
  report: (usage: unknown) => boolean
) {
  let responseId: string | undefined;
  let finishedMessage: Static<typeof message> | undefined;
  let refused = false;
  let terminal: OpenAITerminal | undefined;
  const refuse = () => {
    throw new Error("Invalid OpenAI extraction stream");
  };
  return {
    terminal: () => terminal,
    record(event: unknown): void {
      if (terminal || !Value.Check(eventHeader, event)) return refuse();
      switch (event.type) {
        case "response.created":
          if (
            responseId ||
            !Value.Check(eventResponse, event) ||
            !Value.Check(responseIdentity, event.response) ||
            event.response.model !== config.modelId
          )
            return refuse();
          responseId = event.response.id;
          return;
        case "response.in_progress":
          if (
            !responseId ||
            !Value.Check(eventResponse, event) ||
            !Value.Check(responseIdentity, event.response) ||
            event.response.model !== config.modelId ||
            event.response.id !== responseId
          )
            return refuse();
          return;
        case "response.completed":
        case "response.incomplete":
        case "response.failed": {
          if (
            !responseId ||
            !Value.Check(eventResponse, event) ||
            !Value.Check(terminalResponse, event.response)
          )
            return refuse();
          const payload = event.response;
          const { status, id, model } = payload;
          if (
            id !== responseId ||
            model !== config.modelId ||
            event.type !== `response.${status}` ||
            (status !== "completed" && status !== "incomplete" && status !== "failed")
          )
            return refuse();
          const usage = meterUsage(payload.usage, config);
          if (
            !usage ||
            !report({ ...usage, uncertain: true }) ||
            usage.knownUnits > request.usage.max ||
            usage.knownSpend > request.spend.max ||
            payload.usage.input_tokens > config.inputTokenCeiling ||
            payload.usage.output_tokens > config.maxOutputTokens
          )
            return refuse();
          const final =
            status === "completed" &&
            !refused &&
            payload.error == null &&
            payload.incomplete_details == null &&
            payload.usage.output_tokens > 0
              ? completedMessage(payload.output)
              : undefined;
          terminal = {
            id,
            status,
            usage,
            text:
              final &&
              finishedMessage &&
              final.id === finishedMessage.id &&
              final.content[0].text === finishedMessage.content[0].text
                ? final.content[0].text
                : undefined,
          };
          return;
        }
        case "response.output_item.added":
        case "response.output_item.done":
          if (!responseId || !Value.Check(itemEvent, event)) return refuse();
          if (event.type === "response.output_item.done" && event.item.type === "message") {
            if (finishedMessage) return refuse();
            if (Value.Check(message, event.item)) finishedMessage = event.item;
          }
          return;
        case "response.output_text.delta":
        case "response.refusal.delta":
        case "response.reasoning_text.delta":
        case "response.reasoning_summary_text.delta":
          if (!responseId || !Value.Check(deltaEvent, event)) return refuse();
          refused ||= event.type === "response.refusal.delta";
          return;
        case "response.content_part.added":
        case "response.content_part.done":
          if (!responseId || !Value.Check(contentEvent, event)) return refuse();
          refused ||= event.part.type === "refusal";
          return;
        case "response.refusal.done":
          if (!responseId) return refuse();
          refused = true;
          return;
        case "response.output_text.done":
        case "response.reasoning_text.done":
        case "response.reasoning_summary_part.added":
        case "response.reasoning_summary_part.done":
        case "response.reasoning_summary_text.done":
          if (!responseId) return refuse();
          return;
        default:
          return refuse();
      }
    },
  };
}
