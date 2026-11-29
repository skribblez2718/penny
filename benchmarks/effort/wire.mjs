import { hash } from "./suite.mjs";

// Verify, rather than merely hash, exactly one ticket and the expected instructions
// at the serializer boundary. Never store raw headers, messages, or arbitrary options.
function content(message) {
  if (typeof message?.content === "string") return message.content;
  if (
    Array.isArray(message?.content) &&
    message.content.length === 1 &&
    ["input_text", "text"].includes(message.content[0]?.type)
  )
    return message.content[0].text;
}
export function inspectPayload(body, instruction, prompt, wireRole) {
  const list = body.messages ?? body.input;
  if (!Array.isArray(list) || body.tools?.length || body.previous_response_id) return null;
  const messages = [...list];
  let role, text;
  if (typeof body.instructions === "string") {
    role = "instructions";
    text = body.instructions;
  } else {
    const first = messages.shift();
    role = first?.role;
    text = content(first);
    if (!["system", "developer"].includes(role)) return null;
  }
  if (
    (wireRole && wireRole !== role) ||
    text !== instruction ||
    messages.length !== 1 ||
    messages[0].role !== "user" ||
    content(messages[0]) !== prompt
  )
    return null;
  return {
    instructionRole: role,
    promptHash: hash(text + "\0" + prompt),
    bodyHash: hash(JSON.stringify(body)),
    maxOutputTokens:
      body.max_completion_tokens ?? body.max_output_tokens ?? body.max_tokens ?? null,
    temperature: body.temperature ?? null,
    topP: body.top_p ?? null,
    cacheRetentionRequested: "none",
    effortEvidence: "request-only",
  };
}
const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
export function rawUsage(event, prior) {
  const raw = event?.response?.usage ?? event?.usage ?? event?.choices?.[0]?.usage;
  if (!raw) return prior;
  const read = count(
    raw.prompt_tokens_details?.cached_tokens ??
      raw.input_tokens_details?.cached_tokens ??
      raw.prompt_cache_hit_tokens ??
      raw.cached_tokens
  );
  const written = count(
    raw.prompt_tokens_details?.cache_write_tokens ??
      raw.input_tokens_details?.cache_write_tokens ??
      raw.cache_write_tokens
  );
  const input = count(raw.input_tokens ?? raw.prompt_tokens);
  const values = {
    input: input === null ? null : Math.max(0, input - (read ?? 0) - (written ?? 0)),
    output: count(raw.output_tokens ?? raw.completion_tokens),
    reasoning: count(
      raw.output_tokens_details?.reasoning_tokens ?? raw.completion_tokens_details?.reasoning_tokens
    ),
    cacheRead: read,
    cacheWrite: written,
    totalTokens: count(raw.total_tokens),
  };
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v ?? prior[k]]));
}
export const emptyUsage = () => ({
  input: null,
  output: null,
  reasoning: null,
  cacheRead: null,
  cacheWrite: null,
  totalTokens: null,
});
