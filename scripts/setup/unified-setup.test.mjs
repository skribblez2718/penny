import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

const projectRoot = path.resolve(import.meta.dirname, "../..");
const phases = [
  "install-preflight",
  "javascript-install",
  "python-install",
  "browser-install",
  "browser-check",
  "javascript-preflight",
  "config",
  "orchestration",
  "observability",
  "doctor",
];

// Execute the real Makefile in a disposable checkout. Every effectful command
// must match this closed fake driver; no package manager or browser can run.
function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), "penny unified 'setup'-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  copyFileSync(path.join(projectRoot, "Makefile"), path.join(root, "Makefile"));
  const bin = path.join(root, "node_modules/.bin");
  mkdirSync(bin, { recursive: true });
  const driver = `#!${process.execPath}
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const command = path.basename(process.argv[1]);
const args = process.argv.slice(2);
let phase;
if (command === 'node' && args[0] === 'scripts/setup/preflight.mjs') {
  assert.ok(['install-js', 'javascript'].includes(args[1]));
  phase = args[1] === 'install-js' ? 'install-preflight' : 'javascript-preflight';
} else if (command === 'node' && args[0] === 'scripts/setup/check-config.mjs') {
  phase = 'config';
} else if (command === 'node' && args[0] === 'scripts/setup/doctor.mjs') {
  phase = process.env.PENNY_SETUP_DOCTOR_COMPONENT === 'runtime' ? 'runtime' : 'doctor';
  assert.equal(process.env.PENNY_SETUP_ALLOW_FRESH_INIT, phase === 'doctor' && process.env.FULL_SETUP === '1' && process.env.PENNY_SETUP_STATE_MODE === 'fresh' ? '1' : '0');
} else if (command === 'bun' && args[0] === 'install') {
  assert.deepEqual(args, ['install', '--frozen-lockfile']);
  phase = 'javascript-install';
} else if (command === 'bun') {
  assert.deepEqual(args, ['--no-env-file', 'run', 'build:orchestration']);
  phase = 'orchestration';
} else if (command === 'uv') {
  assert.deepEqual(args, ['sync', '--locked', '--no-python-downloads', '--python', '3.12', '--all-extras']);
  assert.equal(process.env.UV_PROJECT_ENVIRONMENT, '.venv');
  phase = 'python-install';
} else if (command === 'bash' && args[0] === 'scripts/setup/init-external-tools.sh') {
  assert.ok(args.length === 1 || (args.length === 2 && args[1] === '--check'));
  phase = args.length === 1 ? 'browser-install' : 'browser-check';
} else if (command === 'bash') {
  assert.deepEqual(args, ['scripts/setup/init-observability.sh']);
  phase = 'observability';
} else {
  throw new Error('Unexpected command: ' + command + ' ' + args.join(' '));
}
if (process.env.FULL_SETUP === '1') {
  const phases = ${JSON.stringify(phases)};
  const index = phases.indexOf(phase);
  if (index > 0) assert.ok(existsSync(phases[index - 1] + '.done'), 'out-of-order ' + phase);
}
appendFileSync('calls.jsonl', JSON.stringify({phase, args, state:process.env.PENNY_SETUP_STATE_MODE, memory:process.env.PENNY_SETUP_MEMORY_MODE, hub:process.env.PENNY_SETUP_MEMORY_HUB_CONFIG}) + '\\n');
if (process.env.FAIL_PHASE === phase) process.exit(7);
// A completion marker written only at exit detects missing Make edges under -j.
await new Promise(resolve => setTimeout(resolve, 10));
writeFileSync(phase + '.done', 'done');
`;
  for (const command of ["node", "bun", "uv", "bash"]) {
    writeFileSync(path.join(bin, command), driver, { mode: 0o700 });
  }
  return {
    root,
    run: (goals = [], { fail = "", full = true, state = "existing", memory = "hub" } = {}) => {
      const result = spawnSync(
        "make",
        [
          "-j8",
          ...goals,
          `STATE_MODE=${state}`,
          `MEMORY_MODE=${memory}`,
          "MEMORY_HUB_CONFIG=/synthetic/hub.json",
        ],
        {
          cwd: root,
          encoding: "utf8",
          env: {
            PATH: "/usr/bin:/bin",
            HOME: root,
            FULL_SETUP: full ? "1" : "0",
            FAIL_PHASE: fail,
          },
        }
      );
      const log = path.join(root, "calls.jsonl");
      return {
        ...result,
        calls: existsSync(log)
          ? readFileSync(log, "utf8")
              .trim()
              .split("\n")
              .map((line) => JSON.parse(line))
          : [],
      };
    },
  };
}

for (const goals of [
  [],
  ["setup"],
  ["setup-install"],
  ["setup-dev"],
  ["setup", "setup-dev", "setup-install", "verify-runtime"],
]) {
  test(`complete ordered setup via ${goals.join(" ") || "default goal"}`, (t) => {
    const f = fixture(t);
    const result = f.run(goals);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(
      result.calls.filter((call) => call.phase !== "runtime").map((call) => call.phase),
      phases
    );
    assert.equal(result.calls.filter((call) => call.phase === "orchestration").length, 1);
    for (const call of result.calls) {
      assert.equal(call.state, "existing");
      assert.equal(call.memory, "hub");
      assert.equal(call.hub, "/synthetic/hub.json");
    }
    assert.equal(existsSync(path.join(f.root, ".env")), false);
  });
}

for (const fail of phases) {
  test(`setup fails closed at ${fail} before dependent effects`, (t) => {
    const result = fixture(t).run(["setup"], { fail });
    assert.notEqual(result.status, 0);
    assert.deepEqual(
      result.calls.map((call) => call.phase),
      phases.slice(0, phases.indexOf(fail) + 1)
    );
    assert.doesNotMatch(result.stdout, /binding readiness passed/);
  });
}

for (const state of ["fresh", "existing"]) {
  test(`${state} state and disabled memory do not reduce dependencies`, (t) => {
    const result = fixture(t).run(["setup"], { state, memory: "disabled" });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(
      result.calls.map((call) => call.phase),
      phases
    );
    assert.ok(result.calls.every((call) => call.state === state && call.memory === "disabled"));
  });
}

for (const [goal, expected] of [
  ["install-py", phases.slice(0, 3)],
  ["setup-dependencies", phases.slice(0, 4)],
  ["setup-browser", phases.slice(0, 4)],
  ["check-browser", ["browser-check"]],
  ["doctor", ["doctor"]],
  ["verify-runtime", ["javascript-preflight", "orchestration", "runtime"]],
]) {
  test(`component ${goal} retains its scoped effects and complete Python selection`, (t) => {
    const result = fixture(t).run([goal], { full: false, state: "fresh" });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(
      result.calls.map((call) => call.phase),
      expected
    );
  });
}

test("all declared Python extras are already represented in the unchanged lock", () => {
  const lock = readFileSync(path.join(projectRoot, "uv.lock"), "utf8");
  for (const extra of ["checks", "dev", "memory-ops"])
    assert.ok(lock.includes(`extra == '${extra}'`));
  const manifest = JSON.parse(readFileSync(path.join(projectRoot, "package.json"), "utf8"));
  assert.equal(manifest.scripts["py:install"], "make install-py");
});

test("missing token dependency points to canonical setup without a partial extra", () => {
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      `
import builtins, runpy
original = builtins.__import__
def blocked(name, *args, **kwargs):
    if name == 'tiktoken':
        raise ImportError('synthetic missing dependency')
    return original(name, *args, **kwargs)
builtins.__import__ = blocked
checker = runpy.run_path('scripts/system/checks/check_token_budget.py')
checker['count_tokens']('synthetic')
`,
    ],
    { cwd: projectRoot, encoding: "utf8" }
  );
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stdout, /make setup/);
  assert.doesNotMatch(result.stdout, /--extra/);
});
