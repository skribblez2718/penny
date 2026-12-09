// Validate what the installed adapter actually serialized, not just the TUI
// label. Never persist a payload, route, credential, or provider-specific headers.
export const lookup = "packet_lookup";
export const redirect =
  "No outside information is available. Use only the records in your ticket and return your own answer.";
export const lookupDescription =
  "Returns the packet-only access policy. It cannot search, read data or execute commands.";
function validTool(t) {
  const f = t?.function ?? t,
    p = f?.parameters;
  return (
    t?.type === "function" &&
    f.name === lookup &&
    f.description === lookupDescription &&
    p?.type === "object" &&
    p.properties &&
    Object.keys(p.properties).length === 0 &&
    p.additionalProperties === false &&
    (p.required === undefined || (Array.isArray(p.required) && !p.required.length)) &&
    Object.keys(p).every((k) =>
      ["type", "properties", "additionalProperties", "required"].includes(k)
    )
  );
}
function literal(content) {
  if (typeof content === "string") return content;
  if (
    Array.isArray(content) &&
    content.length === 1 &&
    ["text", "input_text"].includes(content[0]?.type)
  )
    return content[0].text;
}
export function matchesPacketRequest(body, { model, task, instruction, effort, initial }) {
  if (
    body?.model !== model ||
    body.previous_response_id ||
    body.conversation ||
    body.prompt ||
    body.functions ||
    body.file_ids ||
    (body.messages !== undefined && body.input !== undefined)
  )
    return false;
  const messages = body.messages ?? body.input;
  if (!Array.isArray(messages) || (body.tools !== undefined && !Array.isArray(body.tools)))
    return false;
  const tools = [...(body.tools ?? [])],
    instructions = body.instructions ? [body.instructions] : [],
    users = [];
  let observed = body.reasoning_effort ?? body.reasoning?.effort ?? body.thinking;
  const calls = new Map();
  const register = (id, name) => {
    if (typeof id !== "string" || !id || typeof name !== "string" || !name || calls.has(id))
      return false;
    calls.set(id, name);
    return true;
  };
  for (const m of messages) {
    if (m?.type === "configuration_update") observed = m.reasoning?.effort;
    else if (m?.type === "additional_tools" || m?.type === "tool_search_output") {
      if (!Array.isArray(m.tools) || (m.type === "tool_search_output" && m.execution !== "client"))
        return false;
      tools.push(...m.tools);
    } else if (m?.type === "tool_search_call") {
      if (m.execution !== "client") return false;
    } else if (m?.role === "system" || m?.role === "developer")
      instructions.push(literal(m.content));
    else if (m?.role === "user") users.push(literal(m.content));
    else if (initial || users.length !== 1) return false;
    else if (m?.role === "assistant") {
      if (
        m.tool_calls !== undefined &&
        (!Array.isArray(m.tool_calls) ||
          !m.tool_calls.every((c) => register(c?.id, c?.function?.name)))
      )
        return false;
    } else if (m?.type === "function_call") {
      if (!register(m.call_id, m.name)) return false;
    } else if (m?.role === "tool" || m?.type === "function_call_output") {
      const id = m.tool_call_id ?? m.call_id,
        name = calls.get(id),
        output = literal(m.content ?? m.output);
      if (!name || (output !== redirect && output !== `Tool ${name} not found`)) return false;
      calls.delete(id);
    } else if (m?.type !== "reasoning") return false;
  }
  return (
    instructions.length === 1 &&
    instructions[0] === instruction &&
    users.length === 1 &&
    users[0] === task &&
    tools.length === 1 &&
    validTool(tools[0]) &&
    !calls.size &&
    (effort === undefined || (typeof observed === "string" && observed === effort))
  );
}
