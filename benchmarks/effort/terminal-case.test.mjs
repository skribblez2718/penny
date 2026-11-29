import test from "node:test";
import assert from "node:assert/strict";
import { catalog, materialize } from "./suite.mjs";
import { terminalCase } from "./terminal-case.mjs";

test("all native tickets carry just the public question, records and user deliverable", () => {
  for (const f of catalog())
    for (const w of [0, 1]) {
      const { ticket, records } = JSON.parse(materialize(f, w, "cedar-1", 1).prompt);
      const lines = terminalCase(f.id, String(w)).task.split("\n\n");
      assert.equal(lines.length, 3);
      assert.equal(lines[0], ticket);
      assert.equal(lines[1], records.map((r) => `${r.id}: ${r.text}`).join("\n"));
      assert.match(lines[2], /^Return one plain JSON object/);
    }
  assert.throws(() => terminalCase("role-system", "0"));
  assert.throws(() => terminalCase("byte-range", "2"));
});
test("offline grading of terminal final text distinguishes wrong endpoint from wrong format", () => {
  const { gradeAnswer } = terminalCase("byte-range", "0");
  const result = JSON.stringify({ answer: [23, 30], check: 25, evidence: ["D1", "D3"] });
  assert.equal(gradeAnswer(result).grounded, true);
  assert.equal(gradeAnswer(result.replace("[23,30]", "[30,23]")).correct, false);
  assert.equal(gradeAnswer("```json\n" + result + "\n```").format, false);
  assert.equal(gradeAnswer("connection error").correct, null);
});
