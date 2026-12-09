import assert from "node:assert/strict";
import { test } from "node:test";
import { recoveredTurn } from "./native-evidence.mjs";

const model = { provider: "fixture", id: "offline" };
const message = (role, fields) => ({ type: "message", message: { role, ...fields } });
const text = (s) => [{ type: "text", text: s }];
const error = () => message("assistant", { stopReason: "error", content: [] });
const omit = (targetId) => ({ type: "context_edit", targetId, replacement: null });
const stop = () => message("assistant", { stopReason: "stop", content: text("original") });
const lifecycle = () => ({ type: "custom", customType: "penny.observability.agent-lifecycle" });
function history() {
  return [
    { type: "model_change", modelId: model.id, provider: model.provider },
    { type: "thinking_level_change", thinkingLevel: "high" },
    message("system", { content: "system" }),
    message("user", { content: text("scheduled task") }),
    error(),
    lifecycle(),
    omit("id-4"),
    error(),
    omit("id-7"),
    stop(),
    lifecycle(),
  ].map((row, i) => ({ ...row, id: `id-${i}`, parentId: i ? `id-${i - 1}` : null }));
}

test("one linear turn can recover two explicitly omitted empty errors", () => {
  const entries = history();
  assert.deepEqual(recoveredTurn(entries, entries[3], model), {
    answer: entries[9],
    omittedErrors: 2,
  });
});

// Keep the links valid unless the links themselves are the property under test.
for (const [name, change] of [
  ["missing omission", (h) => Object.assign(h[6], lifecycle())],
  [
    "wrong edit target",
    (h) => {
      h[6].targetId = h[3].id;
    },
  ],
  [
    "retrospective omission",
    (h) => {
      h[6].targetId = h[7].id;
      h[8].targetId = h[4].id;
    },
  ],
  [
    "content replacement",
    (h) => {
      h[8].replacement = [];
    },
  ],
  [
    "missing replacement",
    (h) => {
      delete h[6].replacement;
    },
  ],
  [
    "nonempty failed reply",
    (h) => {
      h[7].message.content = text("partial");
    },
  ],
  [
    "tool call before failure",
    (h) => {
      h[4].message.content = [{ type: "toolCall" }];
    },
  ],
  ["tool result", (h) => Object.assign(h[5], message("toolResult", { content: [] }))],
  ["extra user input", (h) => Object.assign(h[5], message("user", { content: text("again") }))],
  [
    "custom task input",
    (h) => {
      h[5].type = "custom_message";
    },
  ],
  ["nested session setup", (h) => Object.assign(h[5], h[0], { id: "id-5", parentId: "id-4" })],
  [
    "unrecognized extension event",
    (h) => {
      h[10].customType = "other";
    },
  ],
  ["earlier completed reply", (h) => Object.assign(h[4], stop())],
  [
    "branch to previous error",
    (h) => {
      h[9].parentId = h[4].id;
    },
  ],
  [
    "duplicate entry id",
    (h) => {
      h[10].id = h[4].id;
    },
  ],
  [
    "missing error id",
    (h) => {
      delete h[4].id;
    },
  ],
  [
    "model setup drift",
    (h) => {
      h[0].modelId = "other";
    },
  ],
  [
    "mixed user payload",
    (h) => {
      h[3].message.content.push({ type: "image" });
    },
  ],
  [
    "cutoff",
    (h) => {
      h[9].message.stopReason = "length";
    },
  ],
  [
    "tool call in completed message",
    (h) => {
      h[9].message.content.push({ type: "toolCall" });
    },
  ],
  ["later answer", (h) => Object.assign(h[10], stop())],
  ["final answer omitted", (h) => Object.assign(h[10], omit(h[9].id))],
]) {
  test(`ambiguous retry history is not a delivery: ${name}`, () => {
    const entries = history();
    change(entries);
    assert.equal(recoveredTurn(entries, entries[3], model), undefined);
  });
}
