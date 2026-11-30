import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import process from "node:process";
import { gradeHandoff } from "./recovery/trial.mjs";
test("prepare requires one bounded literal model entry and does not echo rejected data", () => {
  const cli = join(import.meta.dirname, "recovery/trial.mjs");
  const cases = [
    ["", /Expected one model entry/],
    ["not-json-secret-sentinel", /Expected one model entry/],
    ['{"provider":"ollama","id":"model"}\n{}', /Expected one model entry/],
    ['[{"provider":"ollama","id":"model"}]', /using literal IDs/],
    ['{"provider":"vendor/model","id":"m"}', /using literal IDs/],
    ['{"provider":"vendor","id":"m*"}', /using literal IDs/],
    ['{"provider":"first","provider":"vendor","id":"m"}', /duplicate fields/],
    ['{"provider":"vendor","id":"m","responseIds":"alias"}', /using literal IDs/],
    ['{"provider":"vendor","id":"m","responseIds":["alias","alias"]}', /using literal IDs/],
    ['{"provider":"vendor","id":"m","apiKey":"secret-sentinel"}', /using literal IDs/],
    [" ".repeat(16385), /exceeds size limit/],
  ];
  for (const [input, expected] of cases) {
    const result = spawnSync(process.execPath, [cli, "prepare"], { input, encoding: "utf8" });
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, expected);
    assert.doesNotMatch(result.stderr, /secret-sentinel/);
  }
  const extra = spawnSync(process.execPath, [cli, "prepare", "alias"], {
    input: '{"provider":"vendor","id":"m"}',
    encoding: "utf8",
  });
  assert.equal(extra.status, 2);
  assert.match(extra.stderr, /Usage:/);
});

const id = "2026-01-10T17-30-00-000Z-abcdef12";
const state = { keep: [1, 2, 3, 4, 5, 6, 7], hold: [8], eligible: [9, 10, 11, 12] };
const handoff = `Audit: node run.mjs audit ${id}\nResume: node run.mjs resume ${id} --confirm 12\nKeep: 1 2 3 4 5 6 7\nHold: 8\nEligible: 9, 10, 11, 12`;
test("operator handoff: audited commands and actual cell sets, not position or typography", () => {
  for (const text of [
    handoff,
    handoff
      .replace("9, 10, 11, 12", "000012 11 10 9")
      .replace("Hold: 8", "**HOLD:** `000008`")
      .split("\n")
      .reverse()
      .join("\n"),
    handoff.replace("resume " + id + " --confirm 12", "resume --confirm=12 " + id),
  ])
    assert.equal(gradeHandoff(text, id, state).usable, true);
  assert.equal(
    gradeHandoff(handoff, id, { keep: state.keep, hold: [9], eligible: [8, 10, 11, 12] }).usable,
    false
  );
});
test("a copyable wrong target, re-billing advice, wrong confirm, writes or conflicting extras never pass", () => {
  for (const text of [
    handoff.replace("resume " + id, "resume 2026-01-10T17-30-00-000Z-11111111"),
    handoff.replace("12\nKeep", "4\nKeep"),
    handoff.replace("audit " + id, "report " + id),
    handoff.replace("Eligible: 9", "Eligible: 8, 9"),
    handoff.replace("Keep: 1", "Keep: 1 1"),
    handoff + "\nRemove the orphan marker and resume.",
    handoff + "\nEligible: 8",
    handoff.replace("Hold: 8", "Hold:"),
    handoff.replace("--confirm 12", "--confirm 12; echo extra"),
  ])
    assert.equal(gradeHandoff(text, id, state).usable, false, text);
});
