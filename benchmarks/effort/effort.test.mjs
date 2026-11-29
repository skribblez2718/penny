import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import process from "node:process";
import { cpSync, symlinkSync } from "node:fs";
import { streamSimple as codex } from "@earendil-works/pi-ai/api/openai-codex-responses";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeContext } from "@earendil-works/pi-ai";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import { execute, plan, roster } from "./run.mjs";
import { attempt } from "./provider.mjs";
import { families, grade, materialize, levels } from "./suite.mjs";
import { report, wilson } from "./report.mjs";
const cfg = { demo: { provider: "ollama", id: "model-1" } };
const signal = () => new globalThis.AbortController().signal;
const model = {
  ...cfg.demo,
  name: "Demo",
  api: "openai-completions",
  baseUrl: "http://127.0.0.1:11434/v1",
  reasoning: true,
  thinkingLevelMap: { low: "low", medium: "medium", high: "high", xhigh: "high" },
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  maxTokens: 8192,
  contextWindow: 32768,
  compat: { supportsReasoningEffort: true },
};
function product(g) {
  if (g.answer?.probes) return g.answer.referencePatch;
  if (!g.answer?.domain) return g.answer;
  const a = g.answer;
  return {
    default: "hold",
    rules: a.domain.filter((_, i) => a.truth[i] === "1").map((when) => ({ when, then: "release" })),
  };
}
const answer = (g) => ({ evidence: g.evidence, check: g.check, answer: product(g) });

test("balanced corpus, changed outcomes, every oracle rejects a sibling and an unsupported answer", () => {
  assert.equal(families.length, 64);
  assert.equal(families.filter((f) => f.origin === "historical").length, 32);
  for (const f of families) {
    const a = materialize(f, 0, "t", 1),
      b = materialize(f, 1, "t", 1);
    assert.equal(a.prompt, materialize(f, 0, "t", 1).prompt);
    assert.notEqual(a.prompt, b.prompt);
    for (const { prompt, gold } of [a, b]) {
      assert.deepEqual(Object.keys(JSON.parse(prompt)).sort(), ["records", "ticket"]);
      const candidate = answer(gold);
      assert.equal(grade(JSON.stringify(candidate), gold).grounded, true, f.id);
      const unsupported = grade(JSON.stringify({ ...candidate, evidence: ["invented"] }), gold);
      assert.equal(unsupported.correct, true);
      assert.equal(unsupported.grounded, false);
      assert.equal(
        grade(JSON.stringify({ ...candidate, check: { unsubstantiated: true } }), gold).grounded,
        false
      );
    }
    assert.equal(grade(JSON.stringify(answer(a.gold)), b.gold).correct, false, f.id);
  }
});
test("release gate checks behavior, not a preferred implementation", () => {
  const g = materialize(
    families.find((f) => f.id === "deliver-product"),
    0,
    "r",
    1
  ).gold;
  const alt = {
    rules: [
      { when: { sealed: false }, then: "hold" },
      { when: { reviewed: true }, then: "release" },
      { when: { legacy: true }, then: "release" },
    ],
    default: "hold",
  };
  assert.equal(grade(JSON.stringify({ ...answer(g), answer: alt }), g).correct, true);
  assert.equal(
    grade(JSON.stringify({ ...answer(g), answer: { ...alt, rules: alt.rules.slice(1) } }), g)
      .correct,
    false
  );
  assert.equal(
    grade(JSON.stringify({ ...answer(g), answer: { ...alt, eval: "release" } }), g).correct,
    false
  );
});
test("ground truth cross-checks: interval union, shift boundary, settlement and routing", () => {
  for (const [id, world, result, check] of [
    ["byte-range", 0, [23, 30], 25],
    ["print-deadline", 1, "11:15", ["10:40", "10:54", "11:05"]],
    ["ledger-close", 0, 10300, ["M1", "M2", "M4"]],
    ["chain-profile", 1, ["a1", "b1", "c3"], 2],
    ["depot-transfer", 1, [61, 31, 6], ["T1"]],
  ]) {
    const g = materialize(
      families.find((f) => f.id === id),
      world,
      "s",
      1
    ).gold;
    assert.deepEqual([g.answer, g.check], [result, check]);
  }
});
test("schedule: exact ids, matched inputs across arms, reproducible order, disjoint split", () => {
  const all = plan(cfg, { repeats: 2 });
  assert.equal(all.rows.length, 128 * 4 * 2);
  assert.deepEqual(all.rows, plan(cfg, { repeats: 2 }).rows);
  for (const block of Object.values(Object.groupBy(all.rows, (r) => r.rep + ":" + r.promptHash)))
    assert.deepEqual(block.map((r) => r.level).sort(), [...levels].sort());
  const dev = new Set(plan(cfg, { split: "development" }).rows.map((r) => r.family)),
    hold = new Set(plan(cfg, { split: "holdout" }).rows.map((r) => r.family));
  assert.equal(dev.intersection(hold).size, 0);
  assert.equal(dev.size + hold.size, 64);
  assert.throws(() => plan(cfg, { levels: "low,low" }));
  assert.throws(() => plan(cfg, { models: "imaginary" }));
  assert.throws(() => roster({ demo: { id: "x", provider: "y", token: "private" } }));
  assert.throws(() => plan(cfg, { repeats: "-1" }));
});
test("real Pi OpenAI-compatible adapter, mocked fetch: mapped effort, no tools or gold, completed answer", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    seen.push(JSON.parse(init.body));
    const chunk = {
      id: "resp",
      object: "chat.completion.chunk",
      created: 1,
      model: "model-1",
      choices: [{ index: 0, delta: { role: "assistant", content: "{}" }, finish_reason: "stop" }],
    };
    return new globalThis.Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
      headers: { "content-type": "text/event-stream" },
    });
  });
  const rt = {
    getPhysicalModel: () => model,
    streamSimple: (m, c, o) => streamSimple(m, normalizeContext(c), { ...o, apiKey: "test-only" }),
  };
  const r = await attempt(rt, cfg.demo, "xhigh", "BLINDED TICKET", 10000, signal());
  assert.equal(r.status, "completed", JSON.stringify(r));
  assert.equal(r.httpStatus, 200);
  assert.equal(r.payloadEffort, "high");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].reasoning_effort, "high");
  assert.equal(seen[0].model, "model-1");
  assert.equal(seen[0].tools, undefined);
  assert.equal(r.text, "{}");
  assert.equal(r.observedModel, "model-1");
});
function fake(onCall) {
  return {
    getPhysicalModel: () => model,
    async *streamSimple(m, ctx, o) {
      onCall?.(ctx, o);
      o.onPayload(
        {
          model: m.id,
          messages: [{ role: "system", content: ctx.systemPrompt }, ...ctx.messages],
          reasoning_effort: m.thinkingLevelMap[o.reasoning],
        },
        m
      );
      yield {
        type: "done",
        message: {
          model: m.id,
          provider: m.provider,
          api: m.api,
          responseModel: m.id,
          content: [{ type: "text", text: "{}" }],
          stopReason: "stop",
          usage: { input: 12, output: 3 },
        },
      };
    },
  };
}
test("evidence failures are not accuracy measurements; no model substitution", async () => {
  assert.equal(
    (await attempt({ getPhysicalModel: () => undefined }, cfg.demo, "low", "x", 100, signal()))
      .status,
    "model-unavailable"
  );
  const rt = fake();
  rt.streamSimple = async function* (m, c, o) {
    o.onPayload({ model: m.id }, m);
    yield { type: "error" };
  };
  assert.equal(
    (await attempt(rt, cfg.demo, "low", "x", 100, signal())).status,
    "effort-unverified"
  );
  rt.streamSimple = async function* (m, c, o) {
    o.onPayload(
      {
        model: m.id,
        messages: [{ role: "system", content: c.systemPrompt }, ...c.messages],
        reasoning_effort: "low",
      },
      m
    );
    yield {
      type: "done",
      message: { model: m.id, api: m.api, provider: m.provider, responseModel: "other-model" },
    };
  };
  assert.equal(
    (await attempt(rt, cfg.demo, "low", "x", 100, signal())).status,
    "identity-mismatch"
  );
});
test("cloud alias pins the first completed response ID across levels and resume, not the request ID", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "penny-effort-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "cells"));
  const entry = { provider: "ollama", id: "demo:cloud", responseIds: ["demo"] };
  const p = plan({ demo: entry }, { families: "fan-recovery", levels: "low,high" });
  let returned = "demo";
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body).model);
    const chunk = {
      model: returned,
      choices: [{ index: 0, delta: { content: "{}" }, finish_reason: "stop" }],
    };
    return new globalThis.Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
      headers: { "content-type": "text/event-stream" },
    });
  });
  const rt = {
    getPhysicalModel: () => ({ ...model, id: entry.id }),
    streamSimple: (m, c, o) => streamSimple(m, normalizeContext(c), { ...o, apiKey: "test-only" }),
  };
  const stop = new globalThis.AbortController();
  await execute(root, p, rt, stop.signal, () => stop.abort());
  const cell = (n) => JSON.parse(readFileSync(join(root, "cells", n + ".json"), "utf8"));
  assert.equal(cell("000001").status, "completed");
  assert.equal(cell("000001").observedModel, "demo");
  returned = "demo:cloud"; // Allowed on its own, but not after this run pinned "demo".
  await execute(root, p, rt, signal(), () => {
    returned = "demo";
  });
  assert.notEqual(p.rows[0].level, p.rows[1].level);
  assert.equal(cell("000002").status, "identity-mismatch");
  assert.equal(cell("000002").observedModel, "demo:cloud");
  assert.equal(cell("000002").grade, undefined);
  assert.ok(
    [cell("000003"), cell("000004")].some(
      (c) => c.status === "completed" && c.observedModel === "demo"
    )
  );
  assert.deepEqual(sent, ["demo:cloud", "demo:cloud", "demo:cloud"]);
  returned = undefined;
  assert.equal((await attempt(rt, entry, "low", "x", 1000, signal())).status, "identity-mismatch");
});
test("run/report/resume: retain wrong answers, do not duplicate an unknown or settled charge", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "penny-effort-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "cells"));
  const p = plan(cfg, { families: "lease-race", levels: "low,high" });
  writeFileSync(join(root, "cells", "000001.started"), "");
  let n = 0;
  const rt = fake(() => n++);
  await execute(root, p, rt, signal());
  assert.equal(n, 3);
  assert.equal(readdirSync(join(root, "cells")).filter((x) => x.endsWith(".json")).length, 3);
  await execute(root, p, rt, signal());
  assert.equal(n, 3);
  const s = JSON.parse(readFileSync(join(root, "summary.json"))).groups.demo.all.all.levels;
  assert.equal(s.low.completed + s.high.completed, 3);
  assert.equal(s.low.grounded + s.high.grounded, 0);
  assert.match(readFileSync(join(root, "REPORT.md"), "utf8"), /insufficient evidence/);
});
test("report counts family reliability rather than repeats, excludes collapsed arms in comparisons", () => {
  const rows = levels.flatMap((level) =>
    [1, 2, 3].flatMap((rep) =>
      [0, 1].map((world) => ({
        model: "demo",
        family: "f",
        kind: "data",
        band: "bounded",
        origin: "historical",
        rep,
        world,
        level,
        status: "completed",
        payloadEffort: level === "xhigh" ? "high" : level,
        grade: { grounded: rep !== 2, correct: true, check: true, evidence: rep !== 2 },
      }))
    )
  );
  const { summary } = report(rows, 0.85);
  const all = summary.groups.demo.all.all;
  assert.equal(all.levels.low.correctButUnsupported, 2);
  assert.equal(all.levels.low.families, 1);
  assert.equal(all.levels.low.allWorldsAndRepeatsPass, 0);
  assert.equal(all.vsXhigh.high.ineligible, 1);
  assert.equal(summary.routingQualification, "not-assessed");
  assert.ok(wilson(5, 5)[0] < 0.6);
});

test("patches accept equivalent edits but reject an overwrite that discards a site extension", () => {
  const g = materialize(
    families.find((f) => f.id === "profile-patch"),
    0,
    "x",
    1
  ).gold;
  assert.equal(
    grade(
      JSON.stringify({
        ...g,
        answer: [{ op: "replace", path: "/writer", value: { model: "birch", effort: "medium" } }],
      }),
      g
    ).correct,
    false
  );
  assert.equal(
    grade(JSON.stringify({ ...answer(g), answer: [...g.answer.referencePatch].reverse() }), g)
      .correct,
    true
  );
  assert.equal(
    grade(
      JSON.stringify({
        ...answer(g),
        answer: [{ op: "add", path: "/constructor/x", value: true }],
      }),
      g
    ).correct,
    false
  );
});

test("real Codex serializer reaches only mocked fetch; provider refusal is not a scored answer", async (t) => {
  const c = {
    ...model,
    provider: "openai-codex",
    api: "openai-codex-responses",
    baseUrl: "https://example.invalid",
    thinkingLevelMap: { xhigh: "xhigh" },
  };
  // Inert synthetic account claim, not a credential. Fetch is intercepted before any network I/O.
  const token = [
    "fixture",
    Buffer.from(
      JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "fixture" } })
    ).toString("base64url"),
    "fixture",
  ].join(".");
  let n = 0;
  t.mock.method(globalThis, "fetch", async () => {
    n++;
    return new globalThis.Response("{}", { status: 429 });
  });
  const rt = {
    getPhysicalModel: () => c,
    streamSimple: (m, ctx, o) => codex(m, normalizeContext(ctx), { ...o, apiKey: token }),
  };
  const r = await attempt(rt, c, "xhigh", "synthetic", 5000, signal());
  assert.deepEqual(
    [n, r.status, r.httpStatus, r.payloadEffort],
    [1, "provider-error", 429, "xhigh"]
  );
});

test("CLI lifecycle: count gate, fresh isolated Pi catalog, synthetic SSE, frozen results and resume", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "effort-cli-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const home = join(tmp, "agent");
  mkdirSync(home);
  const dir = join(tmp, "benchmarks/effort");
  cpSync(import.meta.dirname, dir, {
    recursive: true,
    filter: (path) => !path.includes("/results/"),
  });
  symlinkSync(join(import.meta.dirname, "../../node_modules"), join(tmp, "node_modules"), "dir");
  writeFileSync(
    join(home, "models.json"),
    JSON.stringify({
      providers: {
        ollama: {
          api: "openai-completions",
          baseUrl: "http://127.0.0.1:11434/v1",
          apiKey: "fixture",
          models: [model],
        },
      },
    })
  );
  writeFileSync(join(tmp, "roster.json"), JSON.stringify(cfg));
  const hook = join(tmp, "mock.mjs");
  writeFileSync(
    hook,
    `globalThis.fetch=async(url,init)=>{
 if(String(url)!=='http://127.0.0.1:11434/v1/chat/completions')throw Error('unexpected mock destination');
 const body=JSON.parse(init.body);const m=body.messages.find(m=>m.role==='user');const ticket=JSON.parse(typeof m.content==='string'?m.content:m.content[0].text);const docs=ticket.records.filter(r=>!r.text.startsWith('The previous child'));const low=docs.some(r=>r.text.includes('appended --thinking low'));const text=JSON.stringify({answer:low?'low':'high',check:low?'argv':'role',evidence:docs.map(r=>r.id)});
 const chunk={id:'fixture',model:'model-1',choices:[{index:0,delta:{role:'assistant',content:text},finish_reason:'stop'}]};return new Response('data: '+JSON.stringify(chunk)+'\\n\\ndata: [DONE]\\n\\n',{headers:{'content-type':'text/event-stream'}});};`
  );
  const cli = (...args) =>
    execFileSync(process.execPath, ["--import", hook, "run.mjs", ...args], {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: tmp, PI_CODING_AGENT_DIR: home },
      stdio: "pipe",
      encoding: "utf8",
      timeout: 20000,
    });
  const args = [
    "--roster",
    join(tmp, "roster.json"),
    "--families",
    "worker-effort",
    "--levels",
    "low",
  ];
  assert.throws(() => cli("run", ...args));
  assert.equal(readdirSync(join(dir, "results")).filter((n) => !n.startsWith(".")).length, 0);
  cli("run", ...args, "--confirm", "2");
  const [name] = readdirSync(join(dir, "results")).filter((n) => !n.startsWith("."));
  const target = join(dir, "results", name);
  const data = JSON.parse(readFileSync(join(target, "summary.json")));
  assert.equal(data.groups.demo.all.all.levels.low.grounded, 2, JSON.stringify(data));
  const before = readFileSync(join(target, "cells/000001.json"), "utf8");
  assert.equal(
    Object.keys(JSON.parse(readFileSync(join(target, "packets.json"))).packets).length,
    2
  );
  cli("resume", name, "--confirm", "2");
  assert.match(cli("audit", name), /2\/2 scheduled/);
  cli("report", name);
  assert.equal(readFileSync(join(target, "cells/000001.json"), "utf8"), before);
  const poisoned = JSON.parse(before);
  poisoned.grade.correct = !poisoned.grade.correct;
  writeFileSync(join(target, "cells/000001.json"), JSON.stringify(poisoned));
  assert.throws(() => cli("audit", name));
  const frozen = JSON.parse(readFileSync(join(target, "manifest.json")));
  frozen.format = 2;
  frozen.sourceDigest = "668d18e964e44cd21d86a1e28c71e20f97466fae82de5216c46195570f1e72a0";
  writeFileSync(join(target, "manifest.json"), JSON.stringify(frozen));
  assert.throws(() => cli("resume", name, "--confirm", "2"));
  assert.throws(() => cli("report", name));
  const compared = JSON.parse(cli("compare-v2", name));
  assert.equal(compared.changedCells, 1);
  assert.equal(compared.correct, 2);
  assert.deepEqual(compared.changed[0].fields, ["correct"]);
  assert.deepEqual(JSON.parse(readFileSync(join(target, "cells/000001.json"))), poisoned);
  const damaged = { ...poisoned, observedModel: null };
  writeFileSync(join(target, "cells/000001.json"), JSON.stringify(damaged));
  assert.throws(() => cli("compare-v2", name));
  writeFileSync(join(target, "cells/000001.json"), JSON.stringify(poisoned));
  const packets = JSON.parse(readFileSync(join(target, "packets.json")));
  Object.values(packets.packets)[0].prompt += " changed";
  writeFileSync(join(target, "packets.json"), JSON.stringify(packets));
  assert.throws(() => cli("compare-v2", name));
  frozen.format = 1;
  writeFileSync(join(target, "manifest.json"), JSON.stringify(frozen));
  assert.throws(() => cli("report", name));
  const blind = cli("review", "--families", "fan-recovery")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(blind.length, 2);
  for (const row of blind)
    assert.deepEqual(Object.keys(row).sort(), ["id", "instruction", "ticket"]);
});
