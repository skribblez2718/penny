import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { PI_MODEL_ASSIST_TARGET } from "../model-assist-pi.js";
import { compareText, identity } from "../provenance-source.js";
import { OPENAI_CANDIDATE_PROMPT_V1 } from "./openai-candidate-prompt.js";
import { selectionSchema, type ProcessorSelection } from "./processor-contract.js";
import { reference } from "./work-checkpoint.js";

export const OPENAI_EXTRACTION_USAGE_UNIT = "tokens";
const adapter = "openai-responses-extraction";
const version = "semantic-candidate-v1";
const positive = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const qualificationSchema = Type.Object(
  {
    modelId: reference,
    revision: reference,
    expiresAt: positive,
    reasoning: Type.Union([Type.Literal("high"), Type.Literal("none")]),
    inputTokenCeiling: positive,
    // The pinned OpenAI adapter raises max_output_tokens values below 16.
    maxOutputTokens: Type.Integer({ minimum: 16, maximum: Number.MAX_SAFE_INTEGER }),
    maxRequestBytes: positive,
    maxStreamBytes: positive,
    // Node cannot represent a longer setTimeout without wrapping to 1 ms.
    timeoutMs: Type.Integer({ minimum: 1, maximum: 2 ** 31 - 1 }),
    spendUnit: reference,
    inputPrice: positive,
    outputPrice: positive,
    longContext: Type.Optional(
      Type.Object(
        { aboveInputTokens: positive, inputPrice: positive, outputPrice: positive },
        {
          additionalProperties: false,
        }
      )
    ),
  },
  { additionalProperties: false }
);

/** Trusted, independently qualified for this exact model, request shape and API-key project.
 * inputTokenCeiling is the provider-enforced full context ceiling, including framing; it is
 * not a tokenizer estimate or a requested input limit. Prices are exact integer spend units
 * per token at the default tier, including reasoning in output, with no cache or other charges.
 * If the tariff has a long-context threshold, its two rates apply to the entire request once
 * the reported input count exceeds that threshold. A qualified input ceiling below a threshold
 * does not need the unreachable tier. The qualification must cover requests admitted before
 * expiresAt even if the client loses contact. Catalog metadata does not establish provider
 * enforcement or billing terms. No subscription auth, other tariff variation, or unverified
 * input/output bound is supported.
 */
export type OpenAIExtractionQualification = Readonly<Static<typeof qualificationSchema>>;

export function openAIExtractionSpend(
  config: OpenAIExtractionQualification,
  input: number,
  output: number
): bigint {
  const { longContext } = config;
  const rates = longContext && input > longContext.aboveInputTokens ? longContext : config;
  return BigInt(input) * BigInt(rates.inputPrice) + BigInt(output) * BigInt(rates.outputPrice);
}

export function openAIExtractionPolicy(config: OpenAIExtractionQualification) {
  if (!Value.Check(qualificationSchema, config))
    throw new Error("Unsupported OpenAI extraction qualification");
  const { inputTokenCeiling, maxOutputTokens, modelId, spendUnit, longContext } = config;
  if (
    longContext &&
    (longContext.aboveInputTokens >= inputTokenCeiling ||
      longContext.inputPrice < config.inputPrice ||
      longContext.outputPrice < config.outputPrice)
  )
    throw new Error("Unsupported OpenAI extraction qualification");
  const qualification = Object.freeze(
    longContext
      ? {
          ...config,
          longContext: Object.freeze({
            aboveInputTokens: longContext.aboveInputTokens,
            inputPrice: longContext.inputPrice,
            outputPrice: longContext.outputPrice,
          }),
        }
      : { ...config }
  );
  const tokens = BigInt(inputTokenCeiling) + BigInt(maxOutputTokens);
  const spend = openAIExtractionSpend(qualification, inputTokenCeiling, maxOutputTokens);
  if (tokens > BigInt(Number.MAX_SAFE_INTEGER) || spend > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("OpenAI extraction reservation is not representable");
  const selection: ProcessorSelection = Object.freeze({
    adapter,
    version,
    config: identity(
      "openai-extraction-config-v1",
      PI_MODEL_ASSIST_TARGET,
      OPENAI_CANDIDATE_PROMPT_V1,
      Object.entries(qualification).sort(([a], [b]) => compareText(a, b))
    ),
    recipient: `openai:${modelId}`,
  });
  if (!Value.Check(selectionSchema, selection))
    throw new Error("Invalid OpenAI extraction binding");
  return {
    qualification,
    selection,
    usage: Object.freeze({ unit: OPENAI_EXTRACTION_USAGE_UNIT, max: Number(tokens) }),
    spend: Object.freeze({ unit: spendUnit, max: Number(spend) }),
  };
}
