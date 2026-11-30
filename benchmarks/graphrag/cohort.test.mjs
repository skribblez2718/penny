import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { URL, fileURLToPath } from "node:url";
import { selectBenchmarkModels } from "../roster.mjs";

const cli = fileURLToPath(new URL("./cohort.mjs", import.meta.url));
const run = (args, cwd) =>
  spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env: { PATH: "/nonexistent" }, // Preview must not need Pi, bwrap, a worktree, or credentials.
    encoding: "utf8",
  });
const readPlan = (result) => {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  return JSON.parse(result.stdout);
};

test("default preview schedules one matched pair per model from the shared roster", () => {
  const entries = Object.entries(selectBenchmarkModels());
  const plan = readPlan(run(["--preview"], tmpdir()));
  assert.ok(entries.length > 0);
  assert.equal(plan.models, entries.length);
  assert.equal(plan.sessions, 2 * entries.length);
  assert.equal(plan.questionSha256, null);
  assert.deepEqual(
    plan.jobs,
    entries.flatMap(([alias, { provider, id }]) => [
      { alias, arm: "document", provider, id },
      { alias, arm: "graph", provider, id },
    ])
  );
});

test("a caller-relative replacement roster supplies all models or a chosen subset", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "penny-cohort-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = "cohort fixture.json";
  writeFileSync(
    join(cwd, file),
    JSON.stringify({
      usual: { provider: "fixture", id: "fixture" },
      alternate: { provider: "fixture-alt", id: "family/model:latest" },
    })
  );
  const roster = ["--roster", file];
  const all = readPlan(run(["--preview", ...roster], cwd));
  assert.equal(all.sessions, 4);
  assert.deepEqual(all.jobs.map(({ alias }) => alias).sort(), [
    "alternate",
    "alternate",
    "usual",
    "usual",
  ]);

  const question = '-- Can Pi preserve $HOME and "quotes"?';
  const subset = ["--models", "alternate", ...roster, "--graph-first"];
  const one = readPlan(run(["--preview", ...subset, "--", question], cwd));
  assert.deepEqual(one, {
    models: 1,
    sessions: 2,
    questionSha256: createHash("sha256").update(question).digest("hex"),
    jobs: [
      { alias: "alternate", arm: "graph", provider: "fixture-alt", id: "family/model:latest" },
      { alias: "alternate", arm: "document", provider: "fixture-alt", id: "family/model:latest" },
    ],
  });

  const malformed = "bad roster.json";
  writeFileSync(join(cwd, malformed), "not JSON");
  for (const args of [
    ["--preview", ...roster, "--models", "unknown"],
    ["--preview", "--roster", malformed],
    ["--preview", "--roster", "missing.json"],
  ]) {
    const result = run(args, cwd);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, "");
  }

  for (const [args, diagnostic] of [
    [[...subset, "--", question], /Expected --sessions 2/],
    [[...subset, "--sessions", "4", "--", question], /Expected --sessions 2/],
    [[...subset, "--sessions", "2", "--", question], /Use a real terminal/],
    [[...subset, "--sessions", "2"], /Supply one public question/],
    [[...subset, "--sessions", "2", "--sessions", "2", "--", question], /Do not repeat options/],
    [["--preview", ...subset, "--sessions", "2"], /Use --preview without --sessions/],
    [["--preview", ...subset, "--", "  @fixture.md"], /not an attachment or command/],
    [["--preview", ...subset, "--", "/session"], /not an attachment or command/],
    [["--preview", ...subset, "--", "!echo fixture"], /not an attachment or command/],
  ]) {
    const result = run(args, cwd);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, diagnostic);
    assert.equal(result.stdout, "");
  }
});
