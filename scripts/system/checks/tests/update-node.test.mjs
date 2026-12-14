import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";

const CURRENT = "24.20.0";
const TARGET = process.versions.node;
const SHELL_QUOTE = (value) => `'${value.replaceAll("'", "'\\''")}'`;

function fixture(
  t,
  { failure = "", installed = false, editPinDuringValidation = false, leaveReadOnly = false } = {}
) {
  const root = mkdtempSync(path.join(tmpdir(), "penny-node-test-"));
  const repo = path.join(root, "repo");
  const nvm = path.join(root, "nvm with spaces");
  const bin = path.join(root, "bin");
  const scratch = path.join(root, "scratch");
  const leftoverPaths = () => readdirSync(scratch).map((name) => path.join(scratch, name));
  t.after(() => {
    if (leaveReadOnly && existsSync(scratch)) {
      for (const workspace of leftoverPaths()) {
        const directory = path.join(workspace, "read-only-fixture");
        if (existsSync(directory)) chmodSync(directory, 0o700);
      }
    }
    rmSync(root, { recursive: true, force: true });
  });
  const installedBin = path.join(nvm, "versions", `v${TARGET}`, "bin");
  for (const directory of ["scripts/setup", "scripts/system"]) {
    mkdirSync(path.join(repo, directory), { recursive: true });
  }
  for (const directory of [bin, scratch, installedBin]) mkdirSync(directory, { recursive: true });
  const nodeWrapper = path.join(nvm, "candidate");
  const events = path.join(root, "events");
  const defaultAlias = path.join(nvm, "alias/default");
  mkdirSync(path.dirname(defaultAlias));
  writeFileSync(defaultAlias, `v${CURRENT}\n`);
  writeFileSync(nodeWrapper, `#!/bin/bash\nexec ${SHELL_QUOTE(process.execPath)} "$@"\n`, {
    mode: 0o755,
  });
  if (installed) copyFileSync(nodeWrapper, path.join(installedBin, "node"));
  writeFileSync(
    path.join(nvm, "nvm.sh"),
    `[[ "$*" = '--no-use' ]] || return 91
[[ "\${NVM_NODEJS_ORG_MIRROR}" = 'https://nodejs.org/dist' ]] || return 92
nvm() {
  case "$1" in
    which)
      [[ "$*" = 'which v${TARGET}' ]] || return 93
      [[ -x ${SHELL_QUOTE(path.join(installedBin, "node"))} ]] || return 1
      printf '%s\\n' ${SHELL_QUOTE(path.join(installedBin, "node"))} ;;
    install)
      [[ "$*" = 'install -b v${TARGET} --no-progress --skip-default-packages' ]] || return 94
      printf '%s\\n' install >> ${SHELL_QUOTE(events)}
      [[ ${SHELL_QUOTE(failure)} != 'install' ]] || return 95
      cp ${SHELL_QUOTE(nodeWrapper)} ${SHELL_QUOTE(path.join(installedBin, "node"))} ;;
    *) return 96 ;;
  esac
}
`
  );
  writeFileSync(
    path.join(bin, "bun"),
    `#!/bin/bash
set -eu
[[ "$1" = '--no-env-file' ]]
shift
[[ "$(node --version)" = 'v${TARGET}' ]]
[[ "$(command -v node)" = ${SHELL_QUOTE(path.join(installedBin, "node"))} ]]
[[ "$PWD" != ${SHELL_QUOTE(repo)} && "$(cat .nvmrc)" = '${TARGET}' ]]
[[ "$PI_OFFLINE" = 1 && "$PENNY_STATE_ROOT" = "$HOME/state" ]]
[[ ! -e .env && -z "\${PENNY_SYNTHETIC_SECRET:-}" ]]
printf '%s\\n' "$*" >> ${SHELL_QUOTE(events)}
${editPinDuringValidation ? `if [[ "$*" = 'run test:pi-compat' ]]; then printf '25.0.0\\n' > ${SHELL_QUOTE(path.join(repo, ".nvmrc"))}; fi` : ""}
${
  leaveReadOnly
    ? `if [[ "$*" = 'run test:pi-compat' ]]; then
  mkdir "$TMPDIR/read-only-fixture"
  touch "$TMPDIR/read-only-fixture/sentinel"
  chmod 500 "$TMPDIR/read-only-fixture"
fi`
    : ""
}
[[ "$*" != ${SHELL_QUOTE(failure)} ]]
`,
    { mode: 0o755 }
  );
  const script = "scripts/system/update-node.mjs";
  copyFileSync(new URL("../../update-node.mjs", import.meta.url), path.join(repo, script));
  copyFileSync(
    new URL("../../../setup/preflight.mjs", import.meta.url),
    path.join(repo, "scripts/setup/preflight.mjs")
  );
  const pin = path.join(repo, ".nvmrc");
  writeFileSync(pin, `${CURRENT}\n`);
  writeFileSync(
    path.join(repo, "package.json"),
    JSON.stringify({
      engines: { node: `>=${CURRENT}` },
      devDependencies: { "@earendil-works/pi-coding-agent": "1.4.0" },
    })
  );
  writeFileSync(path.join(repo, "bun.lock"), "unchanged lock fixture\n");
  writeFileSync(path.join(repo, ".gitignore"), ".env\n");
  writeFileSync(path.join(repo, ".env"), "PENNY_SYNTHETIC_SECRET=not-for-validation\n");
  const git = (...args) => {
    const result = spawnSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd: repo,
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git("init", "--quiet");
  git("add", ".");
  git(
    "-c",
    "user.name=Tests",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "fixture"
  );
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: repo,
      env: {
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HOME: root,
        TMPDIR: scratch,
        NVM_DIR: nvm,
        NVM_NODEJS_ORG_MIRROR: "https://example.invalid/not-approved",
        PENNY_SYNTHETIC_SECRET: "not-for-validation",
      },
      encoding: "utf8",
      timeout: 15_000,
    });
  return {
    repo,
    nvm,
    pin,
    git,
    run,
    events: () => (existsSync(events) ? readFileSync(events, "utf8").trim().split("\n") : []),
    leftoverPaths,
    verifyLockReleased: () => {
      assert.equal(existsSync(path.join(repo, ".git/penny-node-update.lock")), false);
    },
    verifyCleanup: () => {
      assert.deepEqual(leftoverPaths(), []);
      assert.equal(existsSync(path.join(repo, ".git/penny-node-update.lock")), false);
      assert.equal(readFileSync(defaultAlias, "utf8"), `v${CURRENT}\n`);
    },
  };
}

test("the Node updater's TypeScript gate builds orchestration before checking its types", () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL("../../../../package.json", import.meta.url), "utf8")
  );
  const commands = scripts["test:typescript"].split(/\s*&&\s*/u);
  const build = commands.indexOf("bun run build:orchestration");
  const validation = commands.indexOf("bun run typescript:validate");
  assert.notEqual(build, -1, "the gate must build orchestration in a clean checkout");
  assert(validation > build, "TypeScript validation needs the built declarations");
  assert.equal(
    scripts["typescript:validate"],
    "bun run typescript:inventory && bun run typescript:architecture"
  );
});

test("installs the exact target and publishes only .nvmrc after the real SQLite preflight and both suites", (t) => {
  const f = fixture(t);
  const result = f.run("--target", TARGET);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /"component":"sqlite","status":"ready"/u);
  assert.deepEqual(f.events(), [
    "install",
    "install --frozen-lockfile",
    "run test:typescript",
    "run test:pi-compat",
  ]);
  assert.equal(readFileSync(f.pin, "utf8"), `${TARGET}\n`);
  assert.equal(f.git("diff", "--name-only"), ".nvmrc");
  f.verifyCleanup();
});

test("a failed compatibility gate leaves the pin untouched; reuses an already installed target", (t) => {
  const f = fixture(t, { failure: "run test:pi-compat", installed: true });
  const result = f.run("--target", TARGET);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /bun run test:pi-compat failed/u);
  assert.deepEqual(f.events(), [
    "install --frozen-lockfile",
    "run test:typescript",
    "run test:pi-compat",
  ]);
  assert.equal(f.git("status", "--porcelain"), "");
  f.verifyCleanup();
});

for (const failure of ["", "run test:pi-compat"]) {
  test(
    failure
      ? "a cleanup failure does not mask a failed compatibility check"
      : "a cleanup failure prevents publication even after both checks pass",
    { skip: process.getuid?.() === 0 ? "requires an unprivileged user" : false },
    (t) => {
      const f = fixture(t, { installed: true, failure, leaveReadOnly: true });
      const result = f.run("--target", TARGET);
      assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
      assert.equal(readFileSync(f.pin, "utf8"), `${CURRENT}\n`);
      assert.doesNotMatch(result.stdout, /Updated \.nvmrc/u);
      assert.deepEqual(f.events(), [
        "install --frozen-lockfile",
        "run test:typescript",
        "run test:pi-compat",
      ]);
      assert.match(result.stderr, /Could not remove the Node validation workspace \(EACCES\)/u);
      if (failure)
        assert.match(result.stderr, /Node update failed: bun run test:pi-compat failed/u);
      assert.match(result.stderr, /The updater did not change \.nvmrc/u);
      const [workspace] = f.leftoverPaths();
      assert(workspace);
      assert(result.stderr.includes(workspace));
      assert(existsSync(path.join(workspace, "read-only-fixture", "sentinel")));
      f.verifyLockReleased();
    }
  );
}

test("a failed nvm install does not proceed to validation or update the pin", (t) => {
  const f = fixture(t, { failure: "install" });
  const result = f.run("--target", TARGET);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /nvm installation\/selection failed/u);
  assert.deepEqual(f.events(), ["install"]);
  assert.equal(f.git("status", "--porcelain"), "");
  f.verifyCleanup();
});

test("does not overwrite a pin edited while the candidate is being tested", (t) => {
  const f = fixture(t, { installed: true, editPinDuringValidation: true });
  const result = f.run("--target", TARGET);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /clean checkout/u);
  assert.deepEqual(f.events(), [
    "install --frozen-lockfile",
    "run test:typescript",
    "run test:pi-compat",
  ]);
  assert.equal(readFileSync(f.pin, "utf8"), "25.0.0\n");
  f.verifyCleanup();
});

test("rejects dirty checkouts, untrusted target syntax, and downgrades before using nvm", (t) => {
  const f = fixture(t);
  for (const [target, reason] of [
    ["lts/*", /exact stable Node/u],
    [`${TARGET}\n`, /exact stable Node/u],
    ["24.19.1", /must be newer/u],
  ]) {
    const result = f.run("--target", target);
    assert.equal(result.status, 1);
    assert.match(result.stderr, reason);
  }
  writeFileSync(path.join(f.repo, "scratch.txt"), "untouched\n");
  const dirty = f.run("--target", TARGET);
  assert.equal(dirty.status, 1);
  assert.match(dirty.stderr, /clean checkout/u);
  assert.equal(readFileSync(f.pin, "utf8"), `${CURRENT}\n`);
  assert.equal(readFileSync(path.join(f.repo, "scratch.txt"), "utf8"), "untouched\n");
  assert.deepEqual(f.events(), []);
  f.verifyCleanup();
});
