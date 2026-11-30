import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { selectBenchmarkModels } from "./roster.mjs";

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "benchmark-roster-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "models.json");
  return { file, write: (text) => writeFileSync(file, text) };
}

test("a replacement roster is independent of defaults, ordered and immutable for this run", (t) => {
  const { file, write } = setup(t);
  const first = { provider: "new-provider", id: "@org/new:tag", responseIds: ["new+v1"] };
  const second = { provider: "another", id: "~new-model" };
  write(JSON.stringify({ first, second }));
  const all = selectBenchmarkModels({ roster: file });
  assert.deepEqual(all, { first, second });
  assert.deepEqual(Object.keys(selectBenchmarkModels({ roster: file, models: "second,first" })), [
    "second",
    "first",
  ]);
  for (const models of ["", "missing", "first,first", "first,", "constructor"])
    assert.throws(() => selectBenchmarkModels({ roster: file, models }));
  write(JSON.stringify({ first: second }));
  assert.deepEqual(all.first, first);
  assert.throws(() => all.first.responseIds.push("another"));
  assert.deepEqual(selectBenchmarkModels({ roster: file }), { first: second });
});

test("reject malformed, ambiguous or non-data rosters before dispatch", (t) => {
  const { file, write } = setup(t);
  const entry = '{"provider":"p","id":"m"}';
  for (const bad of [
    "[]",
    "{}",
    "broken JSON",
    " ".repeat(131073),
    `{"one":${entry},"one":${entry}}`,
    `{"one":${entry},"two":${entry}}`,
    '{"one":{"provider":"p","id":"m","\\u0069d":"m2"}}',
    '{"one":{"provider":"p/q","id":"m"}}',
    '{"one":{"provider":"p","id":"*"}}',
    '{"one":{"provider":"p","id":"m","baseUrl":"https://example.invalid"}}',
    '{"one":{"provider":"p","id":"m","responseIds":["a","a"]}}',
  ]) {
    write(bad);
    assert.throws(() => selectBenchmarkModels({ roster: file }));
  }
});
