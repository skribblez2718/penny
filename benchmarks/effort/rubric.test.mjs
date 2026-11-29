import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { families, materialize, grade, system, hash } from "./suite.mjs";
import { contract } from "./contracts.mjs";
import { isDeepStrictEqual as equal } from "node:util";
// Independent public-ticket solutions, not a copy generated from gold. Seed fixes
// source ID assignment. Digits in the citation column denote D1, D2, ... .
const fixtures = JSON.parse(
  readFileSync(new globalThis.URL("./fixtures/blind-review.json", import.meta.url))
);
const score = (v, g) => grade(JSON.stringify(v), g);
function product(f, w) {
  const [ids, ...worlds] = fixtures[f.id],
    [result, check] = worlds[w];
  const { prompt, gold } = materialize(f, w, "cedar-1", 1);
  let answer = result;
  if (contract(f).answerKind === "policy") {
    const fields = JSON.parse(prompt)
      .ticket.match(/over boolean fields ([^.]+)\./)[1]
      .split(", ");
    answer = { default: "hold", rules: [] };
    for (const [i, bit] of [...result].entries())
      if (bit === "1")
        answer.rules.push({
          then: "release",
          when: Object.fromEntries(fields.map((key, j) => [key, Boolean(i & (4 >> j))])),
        });
  }
  return { g: gold, v: { answer, check, evidence: [...ids].map((n) => "D" + n) } };
}
test("public packet identity: changing any reviewed ticket requires explicit re-review", () => {
  const inventory = families.flatMap((f) =>
    [0, 1].map((w) => [f.id, w, hash(system + "\0" + materialize(f, w, "cedar-1", 1).prompt)])
  );
  assert.equal(
    hash(JSON.stringify(inventory)),
    "9c62a4a06826f658c0acb3708b38bc9fedf389b300bcba7b73262045625861e8"
  );
});
test("every reviewed family and both public cases: independently solved product, check and source IDs; wrong sibling never passes", () => {
  assert.deepEqual(Object.keys(fixtures).sort(), families.map((f) => f.id).sort());
  assert.throws(() => contract({ id: "not-yet-reviewed" }));
  for (const f of families)
    for (const w of [0, 1]) {
      const { v, g } = product(f, w),
        sibling = product(f, 1 - w).v,
        id = f.id + ":" + w;
      assert.deepEqual(
        score(v, g),
        { correct: true, check: true, format: true, evidence: true, grounded: true },
        id
      );
      assert.equal(score({ ...v, answer: sibling.answer }, g).correct, false, id);
      const noise = JSON.parse(materialize(f, w, "cedar-1", 1).prompt).records.find(
        (r) => !v.evidence.includes(r.id)
      ).id;
      for (const evidence of [
        v.evidence.slice(1),
        [...v.evidence, noise],
        [v.evidence[0], ...v.evidence],
        ["fabricated"],
      ]) {
        const s = score({ ...v, evidence }, g);
        assert.equal(s.correct, true, id);
        assert.equal(s.evidence, false, id);
        assert.equal(s.grounded, false, id);
      }
      assert.equal(score({ ...v, check: {} }, g).grounded, false, id);
      assert.equal(grade(JSON.stringify(v.answer) + " is my answer", g).correct, null, id);
      const mention = score({ ...v, answer: sibling.answer, explanation: v.answer }, g);
      assert.equal(mention.correct, false, id);
      assert.equal(mention.format, false, id);
    }
});
test("order, omissions, extras, duplicates and CSV: all set fields vs ordered fields, for both answer and check", () => {
  // This classification is from the task statements, not from the production table.
  const nameSets = {
    answer: "job-readiness fan-recovery graph-impact paged-inventory orphan-cleanup archive-replay",
    check:
      "review-revision orphan-cleanup archive-replay chain-revision depot-transfer batch-source release-regression ledger-close benefit-review",
  };
  for (const f of families)
    for (const w of [0, 1]) {
      const { v, g } = product(f, w);
      for (const field of ["answer", "check"]) {
        const metric = field === "answer" ? "correct" : "check",
          xs = v[field];
        if (!Array.isArray(xs) || (f.id.endsWith("-patch") && field === "answer")) continue;
        const set = nameSets[field].split(" ").includes(f.id),
          rates = f.id === "shipping-rule" && field === "check";
        const s = (val) => score({ ...v, [field]: val }, g);
        if (set || rates) {
          assert.equal(s([...xs, "extra"]).grounded, false);
          if (xs.length) {
            assert.equal(s(xs.slice(1))[metric], false);
            assert.equal(s([...xs, xs[0]])[metric], false);
          }
          if (set && xs.length) {
            assert.equal(s(xs.join(", "))[metric], true);
            assert.equal(s(xs.join(", ")).format, false);
          }
          if (set && !xs.length) assert.notEqual(s("")[metric], true);
        }
        const rev = [...xs].reverse();
        if (!equal(rev, xs)) {
          assert.equal(s(rev)[metric], set || rates, `${f.id} ${field} semantic reversal`);
          assert.equal(s(rev).format, !(set || rates), `${f.id} ${field} format reversal`);
          assert.equal(s(rev).grounded, false);
        }
      }
    }
});
test("shape, duplicate keys, literal exactness and contradictory keyword-rich replies", () => {
  const example = (id) =>
    product(
      families.find((f) => f.id === id),
      0
    );
  for (const [id, wrong] of [
    ["dispatch-label", "Orchard Jam LOT: 070"],
    ["invoice-credit", "10600"],
    ["graph-read", "true"],
    ["chain-profile", "a1,b2,c3"],
    ["byte-range", [30, 23]],
    ["deliver-product", { rules: [], default: "hold" }],
    ["profile-patch", []],
  ]) {
    const { v, g } = example(id);
    assert.notEqual(score({ ...v, answer: wrong }, g).correct, true, id);
  }
  const { v, g } = example("profile-patch");
  for (const answer of [
    [{ op: "update", path: "/writer/effort", value: "medium" }],
    [{ op: "remove", path: "/writer/model", value: "birch" }],
  ])
    assert.equal(score({ ...v, answer }, g).format, false);
  const text = JSON.stringify(v);
  assert.equal(grade(text.replace("{", '{"\\u0061nswer":0,'), g).correct, null);
  assert.equal(grade(text.replace('"op":', '"op":"remove","op":'), g).correct, null);
  assert.equal(score({ ...v, quoted: '{"answer":0}' }, g).correct, true);
});
