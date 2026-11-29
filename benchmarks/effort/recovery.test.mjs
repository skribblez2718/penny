import test from "node:test";
import assert from "node:assert/strict";
import { gradeHandoff } from "./recovery/trial.mjs";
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
