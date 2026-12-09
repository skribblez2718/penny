import assert from "node:assert/strict";
import { test } from "node:test";
import { packetOutcome } from "./packet-evidence.mjs";
import { packetPrompt, packetProtocol, lookup } from "./packet-profile.mjs";
import { lookupDescription, redirect, matchesPacketRequest } from "./packet-wire.mjs";
const m = { provider: "fixture", id: "fixture" },
  task = "Only this ticket.";
const user = { type: "message", message: { role: "user", content: task } };
const error = (errorMessage) => ({
  type: "message",
  message: { role: "assistant", stopReason: "error", content: [], errorMessage },
});
const done = {
  type: "message",
  message: {
    role: "assistant",
    stopReason: "stop",
    content: [{ type: "text", text: "Server overloaded" }],
  },
};
function outcome(turns, mutate) {
  const rows = [
    { type: "custom", customType: packetProtocol, data: { tools: [lookup] } },
    user,
    { type: "custom", customType: "packet-wire-v1", data: { level: "medium" } },
    ...turns,
  ].map((r, i) => ({ ...r, id: `r${i}`, parentId: i ? `r${i - 1}` : null }));
  mutate?.(rows);
  return packetOutcome(rows, rows[1], m, "medium");
}
const omitted = () => [
  error("503 service unavailable"),
  { type: "context_edit", targetId: "r3", replacement: null },
];
test("transport retries require exact omissions and a terminal empty transient error, independent of answer content", () => {
  for (const msg of ["429 Too many requests", "connect ECONNRESET", "Server overloaded"])
    assert.equal(outcome([...omitted(), error(msg)]).kind, "transient");
  for (const msg of [
    "429 insufficient_quota",
    "401 Unauthorized",
    "invalid API key: server error",
    "context length exceeded",
    "not a recognized error",
  ])
    assert.throws(() => outcome([error(msg)]));
  assert.equal(outcome([...omitted(), done]).omitted, 1);
  assert.equal(outcome([done]).kind, "delivered");
  assert.throws(() => outcome([error("503"), done]));
  assert.throws(() =>
    outcome([...omitted(), done], (r) => {
      r[4].targetId = "r1";
    })
  );
  assert.throws(() =>
    outcome([done], (r) => {
      r.at(-1).parentId = null;
    })
  );
  assert.throws(() =>
    outcome([done], (r) => {
      r[0].data = { tools: [lookup, "read"] };
    })
  );
  assert.throws(() =>
    outcome([done], (r) => {
      r[2].data = { level: "low" };
    })
  );
  assert.throws(() => outcome([done, done]));
  assert.throws(() =>
    outcome([
      {
        type: "message",
        message: {
          role: "toolResult",
          content: [{ type: "text", text: "unverified file contents" }],
        },
      },
      done,
    ])
  );
});
const spec = {
  model: m.id,
  task,
  instruction: packetPrompt,
  effort: "high",
  initial: true,
};
const declaration = {
  name: lookup,
  description: lookupDescription,
  parameters: { type: "object", properties: {}, additionalProperties: false },
};
const body = () => ({
  model: m.id,
  reasoning_effort: "high",
  tools: [{ type: "function", function: declaration }],
  messages: [
    { role: "system", content: packetPrompt },
    { role: "user", content: task },
  ],
});
test("actual request is packet-only with a distinct serialized effort; unknown adapters and session references fail closed", () => {
  assert.ok(matchesPacketRequest(body(), spec));
  const responses = {
    model: m.id,
    reasoning: { effort: "medium" },
    input: [
      { type: "configuration_update", reasoning: { effort: "high" } },
      { type: "additional_tools", tools: [{ type: "function", ...declaration }] },
      { role: "developer", content: packetPrompt },
      { role: "user", content: [{ type: "input_text", text: task }] },
    ],
  };
  assert.ok(matchesPacketRequest(responses, spec));
  for (const patch of [
    { tools: [{ type: "web_search" }] },
    { tools: [{ type: "function", name: "read" }] },
    { tools: [] },
    { conversation: "other" },
    { previous_response_id: "old" },
    { reasoning_effort: "medium" },
    { messages: [...body().messages, { role: "assistant", content: "old answer" }] },
    { messages: [...body().messages, { role: "user", content: "another ticket" }] },
    { instructions: "private context" },
    { model: "fallback" },
  ])
    assert.equal(matchesPacketRequest({ ...body(), ...patch }, spec), false);
});

test("a corrective request may carry only a known tool result from this turn", () => {
  const follow = body();
  follow.messages.push(
    {
      role: "assistant",
      tool_calls: [{ id: "x", type: "function", function: { name: "read", arguments: "{}" } }],
    },
    { role: "tool", tool_call_id: "x", content: "Tool read not found" }
  );
  const next = { ...spec, initial: false };
  assert.ok(matchesPacketRequest(follow, next));
  follow.messages.at(-1).content = redirect;
  assert.ok(matchesPacketRequest(follow, next));
  follow.messages.at(-1).content = "foreign document";
  assert.equal(matchesPacketRequest(follow, next), false);
  assert.equal(
    matchesPacketRequest({ ...body(), input: [{ role: "user", content: "other" }] }, spec),
    false
  );
  assert.equal(
    matchesPacketRequest(
      {
        ...body(),
        tools: [
          { type: "function", function: { ...declaration, description: "foreign instructions" } },
        ],
      },
      spec
    ),
    false
  );
});
