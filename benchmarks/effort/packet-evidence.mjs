import { isRetryableAssistantError, isContextOverflow } from "@earendil-works/pi-ai";
import { lookup, maxRedirectTurns, packetProtocol, redirect } from "./packet-profile.mjs";

function requireEvidence(ok) {
  if (!ok) throw Error("Invalid or ambiguous packet session; no replay");
}
const textOnly = (blocks) =>
  Array.isArray(blocks) && blocks.every((b) => b?.type === "text" && typeof b.text === "string");
const emptyError = (m) =>
  m?.role === "assistant" &&
  m.stopReason === "error" &&
  Array.isArray(m.content) &&
  !m.content.length;
const transient = (m) =>
  emptyError(m) &&
  typeof m.errorMessage === "string" &&
  !/\b(?:401|403|unauthorized|forbidden|invalid api key)\b/i.test(m.errorMessage) &&
  !isContextOverflow(m, 0) &&
  isRetryableAssistantError(m);

// Reduce one unbranched native turn. Only an exact omission makes an empty
// error intermediate; neither a later answer nor an error-looking text is proof.
export function packetOutcome(entries, user, model, level) {
  const ids = new Set(),
    calls = new Map(),
    usedCalls = new Set();
  let parent = null,
    begun = false,
    profile = false,
    wire = false,
    pending,
    final,
    omitted = 0,
    lookupTurns = 0,
    redirects = 0;
  for (const [index, e] of entries.entries()) {
    requireEvidence(typeof e?.id === "string" && e.id && !ids.has(e.id) && e.parentId === parent);
    ids.add(e.id);
    parent = e.id;
    if (!begun) {
      if (e.type === "custom" && e.customType === packetProtocol) {
        requireEvidence(
          !profile &&
            Array.isArray(e.data?.tools) &&
            e.data.tools.length === 1 &&
            e.data.tools[0] === lookup
        );
        profile = true;
      } else if (e === user) {
        requireEvidence(
          profile && (typeof user.message.content === "string" || textOnly(user.message.content))
        );
        begun = true;
      } else
        requireEvidence(
          (e.type === "model_change" && e.provider === model.provider && e.modelId === model.id) ||
            e.type === "thinking_level_change" ||
            (e.type === "message" && e.message?.role === "system")
        );
      continue;
    }
    if (e.type === "custom" && e.customType === "packet-wire-v1") {
      requireEvidence(!wire && e.data?.level === level && !pending && !final);
      wire = true;
      continue;
    }
    requireEvidence(wire && !final);
    if (pending) {
      requireEvidence(
        e.type === "context_edit" &&
          e.targetId === pending.entry.id &&
          e.replacement === null &&
          transient(pending.entry.message)
      );
      pending = undefined;
      omitted++;
      continue;
    }
    requireEvidence(e.type === "message");
    const m = e.message;
    if (m.role === "toolResult") {
      const name = calls.get(m.toolCallId);
      requireEvidence(
        name &&
          name === m.toolName &&
          textOnly(m.content) &&
          m.content.length === 1 &&
          ((name === lookup && !m.isError && m.content[0].text === redirect) ||
            (m.isError === true &&
              [redirect, `Tool ${name} not found`].includes(m.content[0].text)))
      );
      calls.delete(m.toolCallId);
      redirects++;
      continue;
    }
    requireEvidence(m.role === "assistant" && calls.size === 0);
    if (emptyError(m)) pending = { entry: e, row: index + 2 };
    else if (m.stopReason === "toolUse") {
      requireEvidence(
        Array.isArray(m.content) &&
          m.content.every((b) => ["toolCall", "thinking", "text"].includes(b?.type))
      );
      for (const b of m.content.filter((b) => b.type === "toolCall")) {
        requireEvidence(
          typeof b.name === "string" &&
            b.name &&
            typeof b.id === "string" &&
            b.id &&
            !usedCalls.has(b.id)
        );
        calls.set(b.id, b.name);
        usedCalls.add(b.id);
      }
      requireEvidence(calls.size > 0);
      lookupTurns++;
    } else {
      requireEvidence(
        ["stop", "length"].includes(m.stopReason) &&
          Array.isArray(m.content) &&
          m.content.every((b) => ["thinking", "text"].includes(b?.type))
      );
      final = e;
    }
  }
  requireEvidence(begun && !calls.size);
  if (lookupTurns === maxRedirectTurns + 1 && !final && !pending)
    return { kind: "redirect-limit", redirects };
  requireEvidence(lookupTurns <= maxRedirectTurns);
  if (final)
    return {
      kind: final.message.stopReason === "length" ? "cutoff" : "delivered",
      final,
      omitted,
      redirects,
    };
  requireEvidence(pending);
  if (!transient(pending.entry.message))
    throw Error(
      `Non-transient or unclassified provider error at transcript row ${pending.row}; no replay`
    );
  return { kind: "transient", row: pending.row, omitted, redirects };
}
