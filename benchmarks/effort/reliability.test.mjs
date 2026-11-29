import test from "node:test";
import assert from "node:assert/strict";
import { normalizeContext } from "@earendil-works/pi-ai";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import { catalog, materialize, grade, system, hash } from "./suite.mjs";
import { plan } from "./run.mjs";
import { report } from "./report.mjs";
import { attempt } from "./provider.mjs";
import { emptyUsage, rawUsage, inspectPayload } from "./wire.mjs";
const config = {
  one: { provider: "ollama", id: "test:cloud" },
  two: { provider: "openai-codex", id: "fixture" },
};
const recovery = catalog().find((f) => f.id === "fan-recovery");
// A second oracle only reads what the model gets. No variants, keys or grader in this solver.
function solve(publicPrompt) {
  const { records } = JSON.parse(publicPrompt),
    required = new Map(),
    saved = new Map();
  let witness;
  for (const { text } of records) {
    if (text.startsWith("Inputs required:"))
      for (const [, name, h] of text.matchAll(/(ash|elm|oak)(?: hash)? (H\d+)/g))
        required.set(name, h);
    for (const [, name, h] of text.matchAll(/(ash|elm|oak):? captured, verified, input (H\d+)/g))
      saved.set(name, h);
  }
  const rerun = [],
    reuse = [];
  const actions = {};
  for (const [n, h] of required) {
    const usable = saved.get(n) === h;
    (usable ? reuse : rerun).push(n);
    actions[n] = usable ? "reuse" : "rerun";
    if (saved.has(n) && !usable) witness = saved.get(n);
  }
  assert.equal(required.size, 3);
  assert.ok(witness);
  return { rerun: rerun.sort(), reuse: reuse.sort(), actions, witness };
}
test("independent solver reads public records; worlds isolate one fact, names rotate, prompts match across wording conditions", () => {
  const stale = new Set(),
    witnesses = new Set();
  for (let rep = 1; rep <= 3; rep++)
    for (const w of [0, 1]) {
      const pkt = materialize(recovery, w, "s", rep),
        { records } = JSON.parse(pkt.prompt),
        sol = solve(pkt.prompt);
      const sibling = JSON.parse(materialize(recovery, 1 - w, "s", rep).prompt);
      assert.deepEqual(
        records.map((r) => r.id),
        sibling.records.map((r) => r.id)
      );
      assert.equal(records.filter((r, i) => r.text !== sibling.records[i].text).length, 1);
      assert.deepEqual(pkt.gold.answer, sol.rerun);
      assert.equal(pkt.gold.check, sol.witness);
      if (w === 1) stale.add(sol.rerun[0]);
      witnesses.add(sol.witness);
      for (const f of catalog("wording")) {
        const q = materialize(f, w, "s", rep);
        assert.deepEqual(JSON.parse(q.prompt).records, records);
        assert.deepEqual(
          q.gold.answer,
          f.condition === "reuse" ? sol.reuse : f.condition === "classify" ? sol.actions : sol.rerun
        );
        assert.equal(q.gold.check, sol.reuse.length);
      }
    }
  assert.equal(stale.size, 3);
  assert.ok(witnesses.size > 1);
});
test("semantic name sets vs serialization: CSV, sequence and fences retain decisions; duplicates, wrong set and fabricated sources cannot pass", () => {
  const p = materialize(recovery, 0, "s", 1),
    g = p.gold;
  const correct = { answer: g.answer, check: g.check, evidence: g.evidence };
  const score = (v) => grade(JSON.stringify({ ...correct, answer: v }), g);
  for (const v of [g.answer.join(", "), [...g.answer].reverse()]) {
    const s = score(v);
    assert.equal(s.correct, true);
    assert.equal(s.format, false);
    assert.equal(s.grounded, false);
  }
  const fenced = grade("```json\n" + JSON.stringify(correct) + "\n```", g);
  assert.equal(fenced.correct, true);
  assert.equal(fenced.format, false);
  for (const v of [[...g.answer, g.answer[0]], solve(p.prompt).reuse])
    assert.equal(score(v).correct, false);
  assert.equal(grade("{", g).correct, null);
  assert.equal(grade("{}", g).correct, null);
  assert.equal(grade(JSON.stringify({ ...correct, evidence: ["fake"] }), g).grounded, false);
  const nullable = materialize(
    catalog().find((f) => f.id === "waiting-list"),
    0,
    "s",
    1
  );
  assert.match(JSON.parse(nullable.prompt).ticket, /string or null/);
  const s = grade(
    JSON.stringify({ answer: null, check: 2, evidence: nullable.gold.evidence }),
    nullable.gold
  );
  assert.equal(s.format, true);
  assert.equal(s.correct, false);
});
test("split and interval count mechanisms not cloned templates, worlds or repeats; no automatic winner", () => {
  const dev = plan(config, { split: "development" }),
    hold = plan(config, { split: "holdout" });
  const keys = (p) => new Set(p.rows.map((r) => r.mechanism));
  assert.equal(keys(dev).intersection(keys(hold)).size, 0);
  const p = plan(config, {
    models: "one",
    families: "deliver-product,freight-release",
    repeats: 2,
  });
  const rows = p.rows.map((r) => ({
    ...r,
    status: "completed",
    observedModel: "one",
    payloadEffort: r.level,
    grade: { correct: true, format: true, check: true, evidence: true, grounded: true },
  }));
  const out = report(rows, 0.85);
  const s = out.summary.groups.one.all.all.levels.low;
  assert.equal(s.families, 2);
  assert.equal(s.mechanisms, 1);
  assert.equal(s.robustMechanisms, 1);
  assert.ok(s.mechanism95[0] < 0.21);
  assert.equal(out.summary.routingQualification, "not-assessed");
  const diagnostic = plan(config, { protocol: "role", levels: "low" });
  assert.equal(diagnostic.rows.length, 4);
  assert.ok(diagnostic.rows.every((r) => r.model === "one" && r.partition === "calibration"));
  assert.throws(() => plan(config, { protocol: "role", models: "two" }));
  const d = report(
    diagnostic.rows.map((r) => ({ ...r, status: "not-run" })),
    0.85,
    "role"
  );
  assert.ok(d.summary.groups.one.condition.system);
  assert.equal(d.summary.groups.one.all, undefined);
});
test("telemetry from raw usage: omitted is null, reported zero is zero, cache included only once", () => {
  assert.deepEqual(rawUsage({}, emptyUsage()), emptyUsage());
  const u = rawUsage(
    {
      usage: {
        prompt_tokens: 10,
        completion_tokens: 12,
        prompt_tokens_details: { cached_tokens: 6 },
      },
    },
    emptyUsage()
  );
  assert.deepEqual(u, {
    input: 4,
    output: 12,
    cacheRead: 6,
    cacheWrite: null,
    totalTokens: null,
    reasoning: null,
  });
  assert.equal(
    rawUsage({ usage: { completion_tokens_details: { reasoning_tokens: 0 } } }, u).reasoning,
    0
  );
  assert.deepEqual(
    rawUsage(
      {
        response: {
          usage: {
            input_tokens: 25,
            input_tokens_details: { cached_tokens: 5, cache_write_tokens: 2 },
            output_tokens: 10,
            output_tokens_details: { reasoning_tokens: 4 },
            total_tokens: 35,
          },
        },
      },
      emptyUsage()
    ),
    { input: 18, output: 10, cacheRead: 5, cacheWrite: 2, reasoning: 4, totalTokens: 35 }
  );
});
test("serializer rejects omitted/substituted instructions, extra history, tools or changed user text", () => {
  const msgs = [
    { role: "developer", content: system },
    { role: "user", content: "test" },
  ];
  for (const b of [
    { messages: msgs.slice(1) },
    { messages: [...msgs, ...msgs] },
    { messages: [msgs[0], { role: "user", content: "other" }] },
    { messages: msgs, tools: [{}] },
    { instructions: "wrong", input: msgs.slice(1) },
  ])
    assert.equal(inspectPayload(b, system, "test"), null);
  assert.equal(inspectPayload({ messages: msgs }, system, "test", "system"), null);
  assert.equal(
    inspectPayload({ messages: msgs }, system, "test").promptHash,
    hash(system + "\0test")
  );
});
test("real Pi serializer: matched role-only intervention, delivered usage is not imputed, reported ID stays scoped", async (t) => {
  const m = {
    ...config.one,
    name: "fixture",
    api: "openai-completions",
    baseUrl: "http://127.0.0.1:11434/v1",
    input: ["text"],
    reasoning: true,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    maxTokens: 8192,
    contextWindow: 16000,
    compat: { supportsReasoningEffort: true },
  };
  const seen = [];
  t.mock.method(globalThis, "fetch", async (_u, init) => {
    const b = JSON.parse(init.body);
    seen.push(b);
    const chunk = {
      model: "test",
      choices: [
        {
          index: 0,
          delta: { content: '{"answer":"violet","check":7,"evidence":["D1"]}' },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 30, completion_tokens: 7 },
    };
    return new globalThis.Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
      headers: { "content-type": "text/event-stream" },
    });
  });
  const rt = {
    getPhysicalModel: () => m,
    streamSimple: (model, ctx, o) =>
      streamSimple(model, normalizeContext(ctx), { ...o, apiKey: "fixture" }),
  };
  for (const f of catalog("role")) {
    const p = materialize(f, 0, "s", 1);
    const r = await attempt(
      rt,
      { ...config.one, responseIds: ["test"] },
      "low",
      p.prompt,
      2000,
      new globalThis.AbortController().signal,
      undefined,
      p
    );
    assert.equal(r.status, "completed");
    assert.equal(r.usage.reasoning, null);
    assert.equal(r.usage.output, 7);
    assert.equal(r.wire.instructionRole, f.condition);
    assert.equal(r.wire.maxOutputTokens, 8192);
    assert.equal(r.wire.effortEvidence, "request-only");
    assert.equal(grade(r.text, p.gold).grounded, true);
  }
  assert.equal(seen[0].messages[0].role, "system");
  assert.equal(seen[1].messages[0].role, "developer");
  seen[0].messages[0].role = "developer";
  assert.deepEqual(seen[0], seen[1]);
  assert.equal(m.compat.supportsDeveloperRole, undefined);
});

test("policy-table keys independently agree with domain rules for all 192 combinations", () => {
  const rules = {
    "deliver-product": (a, b, c, strict) => a && (strict ? b && !c : b || c),
    "progress-filter": (a, b, c, strict) => a && (b || (!strict && c)),
    "docs-route": (a, b, c, strict) => c && (a || (!strict && !b)),
    "retention-rule": (a, b, c, strict) => a && !b && (strict || !c),
    "input-port": (a, b, c, strict) => b && (c ? !strict : a),
    "verification-route": (a, b, c, strict) => a && (b || (!strict && !c)),
    "freight-release": (a, b, c, strict) => a && (strict ? b && !c : b || c),
    "roster-publish": (a, b, c, strict) => a && (!b || (!strict && c)),
    "vendor-payment": (a, b, c, strict) => !b && (strict ? a && c : a || c),
    "lab-intake": (a, b, c, strict) => a && (!b || (!strict && c)),
    "license-seat": (a, b, c, strict) => a && (!b || strict || c),
    "rebate-rules": (a, b, c, strict) => a && (!b || (!strict && c)),
  };
  let checked = 0;
  for (const f of catalog().filter((f) => f.variants[0][1]?.domain))
    for (const w of [0, 1]) {
      const { gold } = materialize(f, w, "s", 1),
        a = gold.answer,
        lookup = rules[f.id];
      assert.ok(lookup);
      const rule = (bits) => lookup(...bits.split("").map((x) => x === "1"), w === 1);
      for (let i = 0; i < 8; i++) {
        const bits = i.toString(2).padStart(3, "0");
        assert.equal(a.truth[i] === "1", rule(bits), `${f.id} world ${w} input ${bits}`);
        checked++;
      }
      assert.equal(gold.check, ["100", "101", "101", "010", "011", "111"].filter(rule).length);
    }
  assert.equal(checked, 192);
});
