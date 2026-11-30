#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import console from "node:console";
import {
  closeSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const PROJECT_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SHORT_TIMEOUT = 30_000;
const INSTALL_TIMEOUT = 600_000;
const TEST_TIMEOUT = 1_200_000;
const CAPTURE_LIMIT = 1_048_576;
const EXACT_VERSION = /^v?((?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,2}))$/u;
const USAGE = "Usage: bun run node:update --target X.Y.Z";

// Pass the startup file and exact version as positional arguments, never as Bash source.
const NVM_SELECT_NODE = `
. "$1" --no-use || exit 1
if ! nvm which "$2" >/dev/null 2>&1; then
  if ! command -v sha256sum >/dev/null && ! command -v shasum >/dev/null; then
    printf '%s\\n' 'Node installation requires sha256sum or shasum for nvm checksum verification.' >&2
    exit 1
  fi
  nvm install -b "$2" --no-progress --skip-default-packages >&2 || exit 1
fi
nvm which "$2"
`;

function requireVersion(value, label) {
  const match = EXACT_VERSION.exec(value);
  if (!match || match[0] !== value) {
    throw new Error(`${label} must be an exact stable Node version (X.Y.Z).`);
  }
  return match[1];
}

function compareVersion(left, right) {
  const rightParts = right.split(".").map(Number);
  for (const [index, part] of left.split(".").entries()) {
    const difference = Number(part) - rightParts[index];
    if (difference !== 0) return difference;
  }
  return 0;
}

function exec(command, args, { label, cwd, env, timeout = SHORT_TIMEOUT, capture = false }) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    timeout,
    encoding: "utf8",
    maxBuffer: CAPTURE_LIMIT,
    stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
  });
  if (result.error) throw new Error(`${label} failed (${result.error.code ?? "spawn error"}).`);
  if (result.status !== 0) {
    throw new Error(`${label} failed (${result.signal ?? `exit ${result.status}`}).`);
  }
  return result.stdout?.trim() ?? "";
}

function isInside(root, entry) {
  const relative = path.relative(root, entry);
  return relative === "" || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== "..");
}

function scopePath(projectRoot) {
  const liveDependencies = path.join(projectRoot, "node_modules");
  return (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter((entry) => path.isAbsolute(entry) && !isInside(liveDependencies, entry))
    .join(path.delimiter);
}

function readPin(projectRoot) {
  const pinPath = path.join(projectRoot, ".nvmrc");
  const stat = lstatSync(pinPath);
  if (!stat.isFile() || stat.size > 64) throw new Error("Expected a small regular .nvmrc file.");
  return { file: pinPath, text: readFileSync(pinPath, "utf8"), mode: stat.mode & 0o777 };
}

function replacePin(projectRoot, original, target) {
  const stage = mkdtempSync(path.join(projectRoot, ".penny-node-pin-"));
  try {
    const proposed = path.join(stage, ".nvmrc");
    writeFileSync(proposed, `${target}\n`, { flag: "wx", mode: original.mode });
    if (readPin(projectRoot).text !== original.text) {
      throw new Error(".nvmrc changed during validation; refusing to overwrite it.");
    }
    renameSync(proposed, original.file);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function selectNode(target, { cwd, env, projectRoot }) {
  const configuredDir =
    process.env.NVM_DIR ||
    (process.env.XDG_CONFIG_HOME
      ? path.join(process.env.XDG_CONFIG_HOME, "nvm")
      : path.join(homedir(), ".nvm"));
  if (!path.isAbsolute(configuredDir) || !lstatSync(configuredDir, { throwIfNoEntry: false })) {
    throw new Error("Could not find nvm. Install nvm or set NVM_DIR to its absolute directory.");
  }
  const nvmDir = realpathSync(configuredDir);
  if (isInside(projectRoot, nvmDir))
    throw new Error("nvm must be installed outside the Penny checkout.");
  const script = path.join(nvmDir, "nvm.sh");
  if (!lstatSync(script, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Could not find nvm.sh. Install nvm or set NVM_DIR and retry.");
  }
  console.log(`\n==> Selecting Node ${target} with nvm (installing if needed)`);
  const node = exec(
    "bash",
    ["--noprofile", "--norc", "-c", NVM_SELECT_NODE, "nvm", script, `v${target}`],
    {
      cwd,
      env: { ...env, NVM_DIR: nvmDir, NVM_NODEJS_ORG_MIRROR: "https://nodejs.org/dist" },
      label: "nvm installation/selection",
      timeout: INSTALL_TIMEOUT,
      capture: true,
    }
  );
  if (
    !path.isAbsolute(node) ||
    path.basename(node) !== "node" ||
    /[\r\n\0]/u.test(node) ||
    !isInside(nvmDir, realpathSync(node))
  ) {
    throw new Error("nvm did not return an executable inside its installation directory.");
  }
  return node;
}

function validateCandidate({ cwd, env, node, target }) {
  const candidateEnv = { ...env, PATH: `${path.dirname(node)}${path.delimiter}${env.PATH}` };
  const actual = exec("node", ["--version"], {
    cwd,
    env: candidateEnv,
    label: "Node version check",
    capture: true,
  });
  if (actual !== `v${target}`) throw new Error(`nvm did not select Node ${target}.`);
  exec(node, ["scripts/setup/preflight.mjs", "node"], {
    cwd,
    env: candidateEnv,
    label: "Node and bundled SQLite preflight",
  });
  for (const [args, timeout] of [
    [["install", "--frozen-lockfile"], INSTALL_TIMEOUT],
    [["run", "test:typescript"], TEST_TIMEOUT],
    [["run", "test:pi-compat"], TEST_TIMEOUT],
  ]) {
    const label = `bun ${args.join(" ")}`;
    console.log(`\n==> ${label} with Node ${target}`);
    exec("bun", ["--no-env-file", ...args], { cwd, env: candidateEnv, label, timeout });
  }
}

function updateNode(target) {
  const projectRoot = realpathSync(PROJECT_ROOT);
  const scratch = mkdtempSync(path.join(tmpdir(), "penny-node-update-"));
  let cleanupPending = true;
  const removeValidationWorkspace = () => {
    if (!cleanupPending) return;
    cleanupPending = false;
    try {
      rmSync(scratch, { recursive: true, force: true });
    } catch (error) {
      throw new Error(
        `Could not remove the Node validation workspace (${error?.code ?? "unknown error"}): ${scratch}. The updater did not change .nvmrc.`,
        { cause: error }
      );
    }
  };
  try {
    const home = path.join(scratch, "home");
    mkdirSync(home, { mode: 0o700 });
    // Never copy the live .env, Pi settings, or inherited provider/memory credentials.
    const env = {
      HOME: home,
      PATH: scopePath(projectRoot),
      TMPDIR: scratch,
      GIT_CONFIG_NOSYSTEM: "1",
      PI_OFFLINE: "1",
      PI_CODING_AGENT_DIR: path.join(home, "pi"),
      PENNY_STATE_ROOT: path.join(home, "state"),
      PI_OBSERVABILITY_AUTO_START: "false",
      PENNY_BROWSER_TESTS: "0",
      PENNY_YOUTUBE_NETWORK_TESTS: "0",
    };
    const git = (args, cwd = projectRoot, timeout = SHORT_TIMEOUT) =>
      exec("git", ["--no-optional-locks", "-c", "core.hooksPath=/dev/null", ...args], {
        cwd,
        env,
        label: `git ${args[0]}`,
        timeout,
        capture: true,
      });
    const cleanHead = () => {
      if (git(["status", "--porcelain=v1", "--untracked-files=normal"]) !== "") {
        throw new Error(
          "Node updates require a clean checkout; commit your work or use a clean worktree."
        );
      }
      return git(["rev-parse", "--verify", "HEAD"]);
    };
    const lock = git([
      "rev-parse",
      "--path-format=absolute",
      "--git-path",
      "penny-node-update.lock",
    ]);
    try {
      closeSync(openSync(lock, "wx", 0o600));
    } catch (error) {
      if (error?.code === "EEXIST")
        throw new Error("Another Node update holds this checkout's lock.");
      throw error;
    }
    try {
      const start = cleanHead();
      const pin = readPin(projectRoot);
      const current = requireVersion(pin.text.trim(), ".nvmrc");
      if (target === current) {
        removeValidationWorkspace();
        console.log(`.nvmrc already pins Node ${target}; nothing to update.`);
        return;
      }
      if (compareVersion(target, current) < 0) {
        throw new Error(`Target must be newer than the current Node pin (${current}).`);
      }
      const checkout = path.join(scratch, "checkout");
      git(
        ["clone", "--quiet", "--shared", "--no-checkout", "--", projectRoot, checkout],
        scratch,
        INSTALL_TIMEOUT
      );
      git(["switch", "--quiet", "--detach", start], checkout, INSTALL_TIMEOUT);
      const snapshotPin = readPin(checkout);
      if (snapshotPin.text !== pin.text)
        throw new Error(".nvmrc does not match the committed pin.");
      writeFileSync(snapshotPin.file, `${target}\n`);
      const node = selectNode(target, { cwd: checkout, env, projectRoot });
      validateCandidate({ cwd: checkout, env, node, target });
      // Finish scratch cleanup before the final check and atomic pin update.
      removeValidationWorkspace();
      if (cleanHead() !== start)
        throw new Error("HEAD changed during Node validation; retry in a clean checkout.");
      replacePin(projectRoot, pin, target);
      console.log(`\nUpdated .nvmrc: ${current} → ${target}. CI reads the new pin.`);
      console.log(
        "Current shell and services were not switched. Use `nvm use` before the existing-state runtime check and restart."
      );
    } finally {
      rmSync(lock, { force: true });
    }
  } catch (error) {
    try {
      removeValidationWorkspace();
    } catch (cleanupError) {
      console.warn(cleanupError.message);
    }
    throw error;
  }
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    console.log(USAGE);
  } else {
    if (args.length !== 2 || args[0] !== "--target") throw new Error(USAGE);
    updateNode(requireVersion(args[1], "--target"));
  }
} catch (error) {
  console.error(`Node update failed: ${error.message}`);
  process.exitCode = 1;
}
