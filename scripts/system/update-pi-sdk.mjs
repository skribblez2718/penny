#!/usr/bin/env node

import console from "node:console";
import { createHash, randomUUID } from "node:crypto";
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

export const PI_PACKAGES = Object.freeze([
  "@earendil-works/pi-agent-core",
  "@earendil-works/pi-ai",
  "@earendil-works/pi-coding-agent",
  "@earendil-works/pi-tui",
]);

const CODING_AGENT_PACKAGE = "@earendil-works/pi-coding-agent";
const TYPEBOX_PACKAGE = "typebox";
const ROOT_MANIFEST = "package.json";
const ORCHESTRATION_MANIFEST = "apps/orchestration/package.json";
const KNOWLEDGE_BASE_MANIFEST = "apps/knowledge-base/package.json";
const KNOWLEDGE_BASE_PI_PACKAGES = Object.freeze(["@earendil-works/pi-ai", CODING_AGENT_PACKAGE]);
const LOCKFILE = "bun.lock";
const SNAPSHOT_FILES = Object.freeze([
  ROOT_MANIFEST,
  ORCHESTRATION_MANIFEST,
  KNOWLEDGE_BASE_MANIFEST,
  LOCKFILE,
]);
const VERSION_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u;
const PI_LATEST_RELEASE_URL = "https://pi.dev/api/latest-version";
const REGISTRY_TIMEOUT_MS = 30_000;
const VERSION_TIMEOUT_MS = 30_000;
const INSTALL_TIMEOUT_MS = 600_000;
const CHECK_TIMEOUT_MS = 1_200_000;
const GLOBAL_UPDATE_TIMEOUT_MS = 600_000;
const MAX_CAPTURE_BYTES = 1_048_576;
const MAX_ERROR_CAUSE_DEPTH = 6;

export const PI_UPDATE_ERROR_CODES = Object.freeze({
  BASELINE_FAILED: "BASELINE_FAILED",
  CANDIDATE_RELEASE_UNAVAILABLE: "CANDIDATE_RELEASE_UNAVAILABLE",
  CANDIDATE_INSTALL_FAILED: "CANDIDATE_INSTALL_FAILED",
  CANDIDATE_PACKAGE_INVALID: "CANDIDATE_PACKAGE_INVALID",
  CANDIDATE_STAGE_FAILED: "CANDIDATE_STAGE_FAILED",
  PENNY_BUILD_FAILED: "PENNY_BUILD_FAILED",
  PENNY_ARCHITECTURE_FAILED: "PENNY_ARCHITECTURE_FAILED",
  PENNY_TYPE_COMPATIBILITY_FAILED: "PENNY_TYPE_COMPATIBILITY_FAILED",
  PENNY_RUNTIME_COMPATIBILITY_FAILED: "PENNY_RUNTIME_COMPATIBILITY_FAILED",
  PENNY_EXTENSION_LOAD_FAILED: "PENNY_EXTENSION_LOAD_FAILED",
  LOCAL_ROLLBACK_FAILED: "LOCAL_ROLLBACK_FAILED",
  GLOBAL_UPDATE_FAILED: "GLOBAL_UPDATE_FAILED",
  GLOBAL_SMOKE_FAILED: "GLOBAL_SMOKE_FAILED",
  PI_UPDATE_FAILED: "PI_UPDATE_FAILED",
});

// Build the current graph's declarations before either type-aware gate.
const COMPATIBILITY_COMMANDS = Object.freeze([
  Object.freeze({
    command: "bun",
    args: ["run", "build:orchestration"],
    phase: "build:orchestration",
    candidateErrorCode: PI_UPDATE_ERROR_CODES.PENNY_BUILD_FAILED,
  }),
  Object.freeze({
    command: "bun",
    args: ["run", "typescript:architecture"],
    phase: "typescript:architecture",
    candidateErrorCode: PI_UPDATE_ERROR_CODES.PENNY_ARCHITECTURE_FAILED,
  }),
  Object.freeze({
    command: "bun",
    args: ["run", "typecheck:all"],
    phase: "typecheck",
    candidateErrorCode: PI_UPDATE_ERROR_CODES.PENNY_TYPE_COMPATIBILITY_FAILED,
  }),
  Object.freeze({
    command: "bun",
    args: ["run", "test:pi-compat"],
    phase: "test:pi-compat",
    candidateErrorCode: PI_UPDATE_ERROR_CODES.PENNY_RUNTIME_COMPATIBILITY_FAILED,
  }),
]);

export class PiUpdateError extends Error {
  constructor(message, options = {}) {
    super(message, { cause: options.cause });
    this.name = "PiUpdateError";
    this.code = options.code ?? PI_UPDATE_ERROR_CODES.PI_UPDATE_FAILED;
    this.phase = options.phase;
  }
}

function appendCauseMessages(value, lines, depth) {
  if (depth >= MAX_ERROR_CAUSE_DEPTH) return;
  const causes =
    value instanceof AggregateError
      ? value.errors
      : value instanceof Error && value.cause !== undefined
        ? [value.cause]
        : [];
  for (const cause of causes) {
    const message = cause instanceof Error ? cause.message : String(cause);
    lines.push(`${"  ".repeat(depth + 1)}Caused by: ${message}`);
    appendCauseMessages(cause, lines, depth + 1);
  }
}

export function formatPiUpdateFailure(error) {
  const message = error instanceof Error ? error.message : String(error);
  const code = error instanceof PiUpdateError ? error.code : PI_UPDATE_ERROR_CODES.PI_UPDATE_FAILED;
  const phase = error instanceof PiUpdateError && error.phase ? ` (${error.phase})` : "";
  const lines = [`Pi update failed [${code}]${phase}: ${message}`];
  appendCauseMessages(error, lines, 0);
  return lines.join("\n");
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseExactVersion(value, label = "version") {
  const match = typeof value === "string" ? VERSION_PATTERN.exec(value) : null;
  const invalidNumericPrerelease = match?.[4]
    ?.split(".")
    .some((part) => /^\d+$/u.test(part) && part.length > 1 && part.startsWith("0"));
  if (!match || invalidNumericPrerelease) {
    throw new PiUpdateError(
      `${label} must be an exact semantic version; found ${JSON.stringify(value)}`
    );
  }
  return value;
}

function parsePrerelease(value) {
  const withoutBuild = value.split("+", 1)[0];
  const separator = withoutBuild.indexOf("-");
  const main = separator < 0 ? withoutBuild : withoutBuild.slice(0, separator);
  const prerelease = separator < 0 ? [] : withoutBuild.slice(separator + 1).split(".");
  const numbers = main.split(".").map((part) => BigInt(part));
  return { numbers, prerelease };
}

function compareBigInts(left, right) {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function compareVersions(left, right) {
  const leftVersion = parsePrerelease(parseExactVersion(left, "left version"));
  const rightVersion = parsePrerelease(parseExactVersion(right, "right version"));
  for (let index = 0; index < 3; index += 1) {
    const difference = compareBigInts(leftVersion.numbers[index], rightVersion.numbers[index]);
    if (difference !== 0) return difference;
  }
  if (leftVersion.prerelease.length === 0 && rightVersion.prerelease.length === 0) return 0;
  if (leftVersion.prerelease.length === 0) return 1;
  if (rightVersion.prerelease.length === 0) return -1;
  const length = Math.max(leftVersion.prerelease.length, rightVersion.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = leftVersion.prerelease[index];
    const rightPart = rightVersion.prerelease[index];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    if (leftPart === rightPart) continue;
    const leftNumber = /^\d+$/u.test(leftPart) ? BigInt(leftPart) : undefined;
    const rightNumber = /^\d+$/u.test(rightPart) ? BigInt(rightPart) : undefined;
    if (leftNumber !== undefined && rightNumber !== undefined)
      return compareBigInts(leftNumber, rightNumber);
    if (leftNumber !== undefined) return -1;
    if (rightNumber !== undefined) return 1;
    return leftPart < rightPart ? -1 : 1;
  }
  return 0;
}

function parseJsonFile(filePath) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new PiUpdateError(`could not parse ${filePath}`, { cause: error });
  }
  if (!isRecord(parsed)) throw new PiUpdateError(`${filePath} must contain a JSON object`);
  return parsed;
}

function stringField(record, field, label) {
  const value = record[field];
  if (typeof value !== "string") {
    throw new PiUpdateError(`${label}.${field} must be a string; found ${JSON.stringify(value)}`);
  }
  return value;
}

function readKnowledgeBasePins(dependencies) {
  const label = `${KNOWLEDGE_BASE_MANIFEST}.devDependencies`;
  if (!isRecord(dependencies)) throw new PiUpdateError(`${label} must be an object`);
  return Object.fromEntries(
    KNOWLEDGE_BASE_PI_PACKAGES.map((name) => [
      name,
      parseExactVersion(stringField(dependencies, name, label), `${label}.${name}`),
    ])
  );
}

export function readPinnedVersions(projectRoot) {
  const knowledgeBase = readKnowledgeBasePins(
    parseJsonFile(path.join(projectRoot, KNOWLEDGE_BASE_MANIFEST)).devDependencies
  );
  const rootManifest = parseJsonFile(path.join(projectRoot, ROOT_MANIFEST));
  const orchestrationManifest = parseJsonFile(path.join(projectRoot, ORCHESTRATION_MANIFEST));
  const developmentDependencies = rootManifest.devDependencies;
  const orchestrationDependencies = orchestrationManifest.dependencies;
  if (!isRecord(developmentDependencies)) {
    throw new PiUpdateError(`${ROOT_MANIFEST}.devDependencies must be an object`);
  }
  if (!isRecord(orchestrationDependencies)) {
    throw new PiUpdateError(`${ORCHESTRATION_MANIFEST}.dependencies must be an object`);
  }
  const root = {};
  for (const packageName of PI_PACKAGES) {
    root[packageName] = parseExactVersion(
      stringField(developmentDependencies, packageName, `${ROOT_MANIFEST}.devDependencies`),
      `${ROOT_MANIFEST} ${packageName}`
    );
  }
  const orchestration = parseExactVersion(
    stringField(
      orchestrationDependencies,
      CODING_AGENT_PACKAGE,
      `${ORCHESTRATION_MANIFEST}.dependencies`
    ),
    `${ORCHESTRATION_MANIFEST} ${CODING_AGENT_PACKAGE}`
  );
  const typebox = [
    [developmentDependencies, `${ROOT_MANIFEST}.devDependencies`],
    [orchestrationDependencies, `${ORCHESTRATION_MANIFEST}.dependencies`],
  ].map(([deps, label]) =>
    parseExactVersion(stringField(deps, TYPEBOX_PACKAGE, label), `${label}.typebox`)
  );
  return { root, orchestration, knowledgeBase, typebox };
}

export function pinsMatchVersion(pins, version) {
  return (
    PI_PACKAGES.every((packageName) => pins.root[packageName] === version) &&
    pins.orchestration === version &&
    KNOWLEDGE_BASE_PI_PACKAGES.every((packageName) => pins.knowledgeBase[packageName] === version)
  );
}

function atomicWrite(filePath, content) {
  const mode = statSync(filePath).mode;
  const temporaryPath = `${filePath}.pi-update.${process.pid}.${Date.now()}`;
  try {
    const descriptor = openSync(temporaryPath, "wx", mode);
    try {
      writeFileSync(descriptor, content);
    } finally {
      closeSync(descriptor);
    }
    renameSync(temporaryPath, filePath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
}

function writeJsonFile(filePath, value) {
  atomicWrite(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

export function updatePinnedFiles(projectRoot, candidateVersion, candidateTypeboxVersion) {
  const candidate = parseExactVersion(candidateVersion, "candidate version");
  const candidateTypebox = parseExactVersion(candidateTypeboxVersion, "candidate TypeBox version");
  const rootPath = path.join(projectRoot, ROOT_MANIFEST);
  const orchestrationPath = path.join(projectRoot, ORCHESTRATION_MANIFEST);
  const knowledgeBasePath = path.join(projectRoot, KNOWLEDGE_BASE_MANIFEST);
  const rootManifest = parseJsonFile(rootPath);
  const orchestrationManifest = parseJsonFile(orchestrationPath);
  const knowledgeBaseManifest = parseJsonFile(knowledgeBasePath);
  const knowledgeBaseDependencies = knowledgeBaseManifest.devDependencies;
  readKnowledgeBasePins(knowledgeBaseDependencies);
  const developmentDependencies = rootManifest.devDependencies;
  const orchestrationDependencies = orchestrationManifest.dependencies;
  if (!isRecord(developmentDependencies) || !isRecord(orchestrationDependencies)) {
    throw new PiUpdateError(
      "Pi or TypeBox dependency objects disappeared while preparing the update"
    );
  }
  for (const [dependencies, manifestPath] of [
    [developmentDependencies, `${ROOT_MANIFEST}.devDependencies`],
    [orchestrationDependencies, `${ORCHESTRATION_MANIFEST}.dependencies`],
  ]) {
    parseExactVersion(
      stringField(dependencies, TYPEBOX_PACKAGE, manifestPath),
      `${manifestPath} ${TYPEBOX_PACKAGE}`
    );
  }
  for (const packageName of PI_PACKAGES) developmentDependencies[packageName] = candidate;
  orchestrationDependencies[CODING_AGENT_PACKAGE] = candidate;
  for (const packageName of KNOWLEDGE_BASE_PI_PACKAGES)
    knowledgeBaseDependencies[packageName] = candidate;
  developmentDependencies[TYPEBOX_PACKAGE] = candidateTypebox;
  orchestrationDependencies[TYPEBOX_PACKAGE] = candidateTypebox;
  writeJsonFile(rootPath, rootManifest);
  writeJsonFile(orchestrationPath, orchestrationManifest);
  writeJsonFile(knowledgeBasePath, knowledgeBaseManifest);
}

function captureSnapshots(projectRoot) {
  return new Map(
    SNAPSHOT_FILES.map((relativePath) => {
      const absolutePath = path.join(projectRoot, relativePath);
      if (!existsSync(absolutePath))
        throw new PiUpdateError(`required file is missing: ${relativePath}`);
      return [absolutePath, readFileSync(absolutePath)];
    })
  );
}

function restoreSnapshots(snapshots) {
  for (const [filePath, content] of snapshots) atomicWrite(filePath, content);
}

function formatCommand(command, args) {
  return [command, ...args].join(" ");
}

export function createCommandRunner(environment = process.env) {
  return ({ command, args, cwd, capture = false, timeoutMs, extraEnvironment = {} }) => {
    const result = spawnSync(command, args, {
      cwd,
      encoding: "utf8",
      env: { ...environment, ...extraEnvironment },
      maxBuffer: MAX_CAPTURE_BYTES,
      stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
      timeout: timeoutMs,
      windowsHide: true,
    });
    const description = formatCommand(command, args);
    const detail = capture ? (result.stderr || result.stdout || "").trim() : "";
    const outputSuffix = detail ? `: ${detail}` : "";
    if (result.error) {
      const signalSuffix = result.signal ? ` (signal ${result.signal})` : "";
      const message =
        result.error.code === "ETIMEDOUT"
          ? `${description} timed out after ${timeoutMs} ms${signalSuffix}`
          : `failed to run ${description}${signalSuffix}: ${result.error.message}`;
      throw new PiUpdateError(`${message}${outputSuffix}`, { cause: result.error });
    }
    if (result.signal) {
      throw new PiUpdateError(
        `${description} terminated by signal ${result.signal}${outputSuffix}`
      );
    }
    if (result.status !== 0) {
      throw new PiUpdateError(
        `${description} exited with status ${String(result.status)}${outputSuffix}`
      );
    }
    return { stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
}

function isPathWithin(parentPath, candidatePath) {
  const relative = path.relative(parentPath, candidatePath);
  return (
    relative === "" ||
    (!path.isAbsolute(relative) && !relative.startsWith(`..${path.sep}`) && relative !== "..")
  );
}

function isNodeModulesBin(directory) {
  return (
    path.basename(directory).toLowerCase() === ".bin" &&
    path.basename(path.dirname(directory)).toLowerCase() === "node_modules"
  );
}

export function resolveGlobalPiExecutable(projectRoot, environment = process.env) {
  const pathValue = environment.PATH ?? environment.Path ?? environment.path;
  if (typeof pathValue !== "string" || pathValue.length === 0) {
    throw new PiUpdateError("PATH is empty; cannot locate the global Pi executable");
  }
  const localNodeModules = path.resolve(projectRoot, "node_modules");
  const executableNames =
    process.platform === "win32" ? ["pi.exe", "pi.cmd", "pi.bat", "pi"] : ["pi"];
  for (const rawDirectory of pathValue.split(path.delimiter)) {
    if (rawDirectory.length === 0) continue;
    const directory = path.resolve(projectRoot, rawDirectory);
    if (isNodeModulesBin(directory)) continue;
    for (const executableName of executableNames) {
      const candidate = path.join(directory, executableName);
      try {
        accessSync(candidate, process.platform === "win32" ? constants.F_OK : constants.X_OK);
        const canonicalCandidate = realpathSync(candidate);
        if (isPathWithin(localNodeModules, canonicalCandidate)) continue;
        return candidate;
      } catch {
        // Continue to the next PATH candidate.
      }
    }
  }
  throw new PiUpdateError(
    "could not find a global Pi executable outside project-local node_modules/.bin on PATH"
  );
}

// Pi reads VERSION and its self-update target from PI_PACKAGE_DIR if set. A Bun
// script can inherit the other installation's directory from the checkout .env.
const GLOBAL_PI_ENVIRONMENT = Object.freeze({ PI_PACKAGE_DIR: "" });

function globalPiVersion(runCommand, command, cwd, label) {
  const result = runCommand({
    command,
    args: ["--version"],
    cwd,
    capture: true,
    timeoutMs: VERSION_TIMEOUT_MS,
    extraEnvironment: GLOBAL_PI_ENVIRONMENT,
  });
  return parseExactVersion(result.stdout.trim(), label);
}

function registryProperty(runCommand, packageSpecifier, property, cwd) {
  const result = runCommand({
    command: "bun",
    args: ["pm", "view", packageSpecifier, property, "--json"],
    cwd,
    capture: true,
    timeoutMs: REGISTRY_TIMEOUT_MS,
  });
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new PiUpdateError(
      `registry returned invalid JSON for ${packageSpecifier} property ${property}`,
      { cause: error }
    );
  }
}

function registryVersion(runCommand, packageSpecifier, cwd) {
  return parseExactVersion(
    registryProperty(runCommand, packageSpecifier, "version", cwd),
    `registry version for ${packageSpecifier}`
  );
}

function registryDependencyVersion(runCommand, packageSpecifier, dependencyName, cwd) {
  return parseExactVersion(
    registryProperty(runCommand, packageSpecifier, `dependencies.${dependencyName}`, cwd),
    `${packageSpecifier} dependency ${dependencyName}`
  );
}

function piLatestRelease(runCommand, projectRoot) {
  const script = `
const response = await fetch(${JSON.stringify(PI_LATEST_RELEASE_URL)}, {
  headers: { accept: "application/json" },
  signal: AbortSignal.timeout(10_000),
});
if (!response.ok) throw new Error(\`Pi release API returned HTTP \${response.status}\`);
process.stdout.write(JSON.stringify(await response.json()));
`;
  const result = runCommand({
    command: process.execPath,
    args: ["--input-type=module", "--eval", script],
    cwd: projectRoot,
    capture: true,
    timeoutMs: REGISTRY_TIMEOUT_MS,
  });
  let value;
  try {
    value = JSON.parse(result.stdout);
  } catch (error) {
    throw new PiUpdateError("Pi release API returned invalid JSON", { cause: error });
  }
  if (!isRecord(value)) throw new PiUpdateError("Pi release API must return a JSON object");
  const version = parseExactVersion(value.version, "Pi release API version");
  const packageName = value.packageName ?? CODING_AGENT_PACKAGE;
  if (typeof packageName !== "string" || packageName.length === 0) {
    throw new PiUpdateError("Pi release API packageName must be a non-empty string");
  }
  return { version, packageName };
}

function discoverCandidateVersion(runCommand, projectRoot, requestedVersion) {
  const registryLatestVersion = registryVersion(runCommand, CODING_AGENT_PACKAGE, projectRoot);
  const release = piLatestRelease(runCommand, projectRoot);
  if (release.packageName !== CODING_AGENT_PACKAGE) {
    throw new PiUpdateError(
      `Pi's latest release uses unsupported package ${release.packageName}; expected ${CODING_AGENT_PACKAGE}`
    );
  }
  if (release.version !== registryLatestVersion) {
    throw new PiUpdateError(
      `Pi release sources disagree: registry=${registryLatestVersion}, updater=${release.version}`
    );
  }
  if (requestedVersion === undefined) return release.version;
  const requested = parseExactVersion(requestedVersion, "--target");
  if (requested !== release.version) {
    throw new PiUpdateError(
      `--target ${requested} is not the latest published Pi version (${release.version}); Pi's self-updater cannot install an older exact version`
    );
  }
  return requested;
}

function verifyCandidatePackageFamily(runCommand, projectRoot, candidateVersion) {
  for (const packageName of PI_PACKAGES) {
    const packageSpecifier = `${packageName}@${candidateVersion}`;
    const publishedVersion = registryVersion(runCommand, packageSpecifier, projectRoot);
    if (publishedVersion !== candidateVersion) {
      throw new PiUpdateError(
        `${packageSpecifier} resolved to ${publishedVersion}; refusing an incoherent Pi SDK update`
      );
    }
  }

  const codingAgentSpecifier = `${CODING_AGENT_PACKAGE}@${candidateVersion}`;
  const typeboxVersion = registryDependencyVersion(
    runCommand,
    codingAgentSpecifier,
    TYPEBOX_PACKAGE,
    projectRoot
  );
  const publishedTypeboxVersion = registryVersion(
    runCommand,
    `${TYPEBOX_PACKAGE}@${typeboxVersion}`,
    projectRoot
  );
  if (publishedTypeboxVersion !== typeboxVersion) {
    throw new PiUpdateError(
      `${TYPEBOX_PACKAGE}@${typeboxVersion} resolved to ${publishedTypeboxVersion}; refusing an incoherent Pi SDK update`
    );
  }
  return { typeboxVersion };
}

function installedPackageVersion(projectRoot, packageName) {
  const manifestPath = path.join(
    projectRoot,
    "node_modules",
    ...packageName.split("/"),
    "package.json"
  );
  const manifest = parseJsonFile(manifestPath);
  return parseExactVersion(stringField(manifest, "version", manifestPath), manifestPath);
}

function verifyInstalledVersions(projectRoot, candidateVersion, candidateTypeboxVersion) {
  for (const [packageName, expectedVersion] of [
    ...PI_PACKAGES.map((packageName) => [packageName, candidateVersion]),
    [TYPEBOX_PACKAGE, candidateTypeboxVersion],
  ]) {
    const installedVersion = installedPackageVersion(projectRoot, packageName);
    if (installedVersion !== expectedVersion) {
      throw new PiUpdateError(
        `${packageName} installed as ${installedVersion}; expected ${expectedVersion}`
      );
    }
  }
}

function localPiPackage(projectRoot) {
  return path.join(projectRoot, "node_modules", CODING_AGENT_PACKAGE);
}

function localPiCli(projectRoot) {
  const packageRoot = localPiPackage(projectRoot);
  const manifestPath = path.join(packageRoot, "package.json");
  const manifest = parseJsonFile(manifestPath);
  const bin = manifest.bin;
  const relativeCli =
    typeof bin === "string"
      ? bin
      : isRecord(bin)
        ? stringField(bin, "pi", `${manifestPath}.bin`)
        : undefined;
  if (relativeCli === undefined) throw new PiUpdateError(`${manifestPath} does not declare bin.pi`);
  const cliPath = path.resolve(packageRoot, relativeCli);
  const relative = path.relative(packageRoot, cliPath);
  if (relative.startsWith("..") || path.isAbsolute(relative) || !existsSync(cliPath)) {
    throw new PiUpdateError(`${manifestPath} declares an invalid bin.pi path`);
  }
  return cliPath;
}

export function runCandidateConsumerPreflight(runCommand, candidateVersion, log = () => {}) {
  const candidate = parseExactVersion(candidateVersion, "candidate version");
  const consumerRoot = mkdtempSync(path.join(tmpdir(), "penny-pi-consumer-"));
  try {
    writeFileSync(
      path.join(consumerRoot, "package.json"),
      `${JSON.stringify(
        {
          name: "penny-pi-candidate-consumer",
          private: true,
          type: "module",
          dependencies: { [CODING_AGENT_PACKAGE]: candidate },
        },
        null,
        2
      )}\n`,
      { encoding: "utf8", flag: "wx", mode: 0o600 }
    );

    log("--> clean-consumer candidate install");
    try {
      runCommand({
        command: "bun",
        args: ["install", "--production", "--ignore-scripts"],
        cwd: consumerRoot,
        timeoutMs: INSTALL_TIMEOUT_MS,
      });
    } catch (error) {
      throw new PiUpdateError(
        `could not install ${CODING_AGENT_PACKAGE}@${candidate} in a clean consumer`,
        {
          code: PI_UPDATE_ERROR_CODES.CANDIDATE_INSTALL_FAILED,
          phase: "candidate_consumer_install",
          cause: error,
        }
      );
    }

    log("--> clean-consumer SDK package-root import");
    try {
      runCommand({
        command: process.execPath,
        args: [
          "--input-type=module",
          "--eval",
          `await import(${JSON.stringify(CODING_AGENT_PACKAGE)});`,
        ],
        cwd: consumerRoot,
        capture: true,
        timeoutMs: CHECK_TIMEOUT_MS,
        extraEnvironment: { PI_OFFLINE: "1", PI_PACKAGE_DIR: localPiPackage(consumerRoot) },
      });
    } catch (error) {
      throw new PiUpdateError(
        `${CODING_AGENT_PACKAGE}@${candidate} cannot be imported by a clean consumer`,
        {
          code: PI_UPDATE_ERROR_CODES.CANDIDATE_PACKAGE_INVALID,
          phase: "candidate_sdk_import",
          cause: error,
        }
      );
    }

    log("--> clean-consumer bundled CLI smoke");
    try {
      runCommand({
        command: process.execPath,
        args: [localPiCli(consumerRoot), "--no-approve", "--no-session", "--list-models"],
        cwd: consumerRoot,
        capture: true,
        timeoutMs: CHECK_TIMEOUT_MS,
        extraEnvironment: { PI_OFFLINE: "1", PI_PACKAGE_DIR: localPiPackage(consumerRoot) },
      });
    } catch (error) {
      throw new PiUpdateError(
        `${CODING_AGENT_PACKAGE}@${candidate} bundled CLI failed in a clean consumer`,
        {
          code: PI_UPDATE_ERROR_CODES.CANDIDATE_PACKAGE_INVALID,
          phase: "candidate_cli_smoke",
          cause: error,
        }
      );
    }
  } finally {
    rmSync(consumerRoot, { recursive: true, force: true });
  }
}

function checkoutValidationEnvironment(projectRoot) {
  return {
    PI_OFFLINE: "1",
    PI_PACKAGE_DIR: localPiPackage(projectRoot),
    PROJECT_ROOT: projectRoot,
    PENNY_SKILLS_DIR: path.join(projectRoot, ".pi", "skills"),
  };
}

function runCheckoutSmoke(runCommand, projectRoot, command, prefix, extraEnvironment, log) {
  const { stderr } = runCommand({
    command,
    args: [...prefix, "--approve", "--no-session", "--list-models"],
    cwd: projectRoot,
    capture: true,
    timeoutMs: CHECK_TIMEOUT_MS,
    extraEnvironment,
  });
  // Pi's listing mode prints startup errors to stderr but can still exit zero.
  const diagnostic = stripVTControlCharacters(stderr)
    .split(/\r?\n/u)
    .find((line) => line.startsWith("Error: "));
  if (diagnostic) throw new PiUpdateError(diagnostic);
  if (stderr.trim()) log(stderr.trim());
}

function runCompatibilityGate(runCommand, projectRoot, label, log, classifyCandidate = false) {
  log(`\n==> ${label}`);
  const validationEnvironment = checkoutValidationEnvironment(projectRoot);
  for (const item of COMPATIBILITY_COMMANDS) {
    log(`--> ${formatCommand(item.command, item.args)}`);
    try {
      runCommand({
        command: item.command,
        args: item.args,
        cwd: projectRoot,
        timeoutMs: CHECK_TIMEOUT_MS,
        extraEnvironment: validationEnvironment,
      });
    } catch (error) {
      if (!classifyCandidate) throw error;
      throw new PiUpdateError(
        `Penny compatibility command failed: ${formatCommand(item.command, item.args)}`,
        {
          code: item.candidateErrorCode,
          phase: item.phase,
          cause: error,
        }
      );
    }
  }
  log("--> local Pi extension-load smoke");
  try {
    runCheckoutSmoke(
      runCommand,
      projectRoot,
      process.execPath,
      [localPiCli(projectRoot)],
      validationEnvironment,
      log
    );
  } catch (error) {
    if (!classifyCandidate) throw error;
    throw new PiUpdateError("candidate Pi could not load Penny's extensions", {
      code: PI_UPDATE_ERROR_CODES.PENNY_EXTENSION_LOAD_FAILED,
      phase: "extension_load_smoke",
      cause: error,
    });
  }
}

function installProject(runCommand, projectRoot, frozen) {
  runCommand({
    command: "bun",
    args: frozen ? ["install", "--frozen-lockfile"] : ["install"],
    cwd: projectRoot,
    timeoutMs: INSTALL_TIMEOUT_MS,
    extraEnvironment: { PI_OFFLINE: "1" },
  });
}

function acquireExclusiveLock(lockPath, displayPath) {
  mkdirSync(path.dirname(lockPath), { recursive: true });
  const token = randomUUID();
  let descriptor;
  try {
    descriptor = openSync(lockPath, "wx", 0o600);
  } catch (error) {
    throw new PiUpdateError(
      `another Pi update may be active; remove ${displayPath} only after confirming it is stale`,
      { cause: error }
    );
  }
  try {
    writeFileSync(
      descriptor,
      `${JSON.stringify({ pid: process.pid, started_at: new Date().toISOString(), token })}\n`
    );
  } catch (error) {
    rmSync(lockPath, { force: true });
    throw error;
  } finally {
    closeSync(descriptor);
  }
  return () => {
    try {
      const value = JSON.parse(readFileSync(lockPath, "utf8"));
      if (isRecord(value) && value.token === token) rmSync(lockPath, { force: true });
    } catch {
      // Never remove a lock that no longer proves this process owns it.
    }
  };
}

function acquireUpdateLocks(projectRoot, globalPiExecutable) {
  const globalKey = createHash("sha256")
    .update(path.resolve(globalPiExecutable))
    .digest("hex")
    .slice(0, 24);
  const globalLockPath = path.join(homedir(), ".penny", "locks", `pi-update-${globalKey}.lock`);
  const releaseGlobalLock = acquireExclusiveLock(globalLockPath, globalLockPath);
  try {
    const projectLockPath = path.join(projectRoot, ".penny", "pi-update.lock");
    const releaseProjectLock = acquireExclusiveLock(
      projectLockPath,
      path.relative(projectRoot, projectLockPath)
    );
    return () => {
      releaseProjectLock();
      releaseGlobalLock();
    };
  } catch (error) {
    releaseGlobalLock();
    throw error;
  }
}

function rollbackLocalState(runCommand, projectRoot, snapshots, log) {
  log("\n==> Restoring previous project-local Pi dependency state");
  restoreSnapshots(snapshots);
  installProject(runCommand, projectRoot, true);
  runCommand({
    command: "bun",
    args: ["run", "build:orchestration"],
    cwd: projectRoot,
    timeoutMs: CHECK_TIMEOUT_MS,
    extraEnvironment: checkoutValidationEnvironment(projectRoot),
  });
}

function stageAndValidateCandidate(
  runCommand,
  projectRoot,
  candidateVersion,
  candidateTypeboxVersion,
  log
) {
  let snapshots;
  try {
    snapshots = captureSnapshots(projectRoot);
  } catch (error) {
    throw new PiUpdateError("could not snapshot Penny before candidate staging", {
      code: PI_UPDATE_ERROR_CODES.CANDIDATE_STAGE_FAILED,
      phase: "candidate_snapshot",
      cause: error,
    });
  }
  try {
    log(`\n==> Staging Penny SDK ${candidateVersion} with TypeBox ${candidateTypeboxVersion}`);
    try {
      updatePinnedFiles(projectRoot, candidateVersion, candidateTypeboxVersion);
    } catch (error) {
      throw new PiUpdateError("could not stage Penny's candidate Pi declarations", {
        code: PI_UPDATE_ERROR_CODES.CANDIDATE_STAGE_FAILED,
        phase: "candidate_manifest_staging",
        cause: error,
      });
    }
    try {
      installProject(runCommand, projectRoot, false);
      verifyInstalledVersions(projectRoot, candidateVersion, candidateTypeboxVersion);
    } catch (error) {
      throw new PiUpdateError("Penny's candidate Pi dependency graph did not install correctly", {
        code: PI_UPDATE_ERROR_CODES.CANDIDATE_INSTALL_FAILED,
        phase: "candidate_project_install",
        cause: error,
      });
    }
    runCompatibilityGate(
      runCommand,
      projectRoot,
      `Candidate compatibility (${candidateVersion})`,
      log,
      true
    );
  } catch (error) {
    const classifiedError =
      error instanceof PiUpdateError
        ? error
        : new PiUpdateError("candidate validation failed", {
            code: PI_UPDATE_ERROR_CODES.PI_UPDATE_FAILED,
            phase: "candidate_validation",
            cause: error,
          });
    try {
      rollbackLocalState(runCommand, projectRoot, snapshots, log);
    } catch (rollbackError) {
      throw new PiUpdateError("candidate validation failed and local rollback also failed", {
        code: PI_UPDATE_ERROR_CODES.LOCAL_ROLLBACK_FAILED,
        phase: "candidate_rollback",
        cause: new AggregateError([classifiedError, rollbackError]),
      });
    }
    throw new PiUpdateError(
      `${classifiedError.message}; restored the previous local state; global Pi was not updated`,
      {
        code: classifiedError.code,
        phase: classifiedError.phase,
        cause: classifiedError,
      }
    );
  }

  return snapshots;
}

function verifyGlobalSmoke(runCommand, globalPiExecutable, projectRoot, log) {
  log("\n==> Verifying global Pi can load Penny");
  try {
    runCheckoutSmoke(
      runCommand,
      projectRoot,
      globalPiExecutable,
      [],
      { ...checkoutValidationEnvironment(projectRoot), ...GLOBAL_PI_ENVIRONMENT },
      log
    );
  } catch (error) {
    throw new PiUpdateError("global Pi could not load Penny", {
      code: PI_UPDATE_ERROR_CODES.GLOBAL_SMOKE_FAILED,
      phase: "global_extension_load_smoke",
      cause: error,
    });
  }
}

export function runPiUpdate(options = {}) {
  const projectRoot = path.resolve(
    options.projectRoot ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "../..")
  );
  const runCommand = options.runCommand ?? createCommandRunner();
  const log = options.log ?? ((message) => console.log(message));
  const globalPiExecutable =
    options.globalPiExecutable ?? resolveGlobalPiExecutable(projectRoot, process.env);
  const releaseLock =
    options.acquireLock === false ? () => {} : acquireUpdateLocks(projectRoot, globalPiExecutable);
  try {
    const pins = readPinnedVersions(projectRoot);
    const originalGlobalVersion = globalPiVersion(
      runCommand,
      globalPiExecutable,
      projectRoot,
      "installed global Pi version"
    );
    const candidateVersion = discoverCandidateVersion(
      runCommand,
      projectRoot,
      options.targetVersion
    );
    if (compareVersions(candidateVersion, originalGlobalVersion) < 0) {
      throw new PiUpdateError(
        `refusing to downgrade global Pi from ${originalGlobalVersion} to ${candidateVersion}`
      );
    }
    let candidateTypeboxVersion;
    try {
      ({ typeboxVersion: candidateTypeboxVersion } = verifyCandidatePackageFamily(
        runCommand,
        projectRoot,
        candidateVersion
      ));
    } catch (error) {
      throw new PiUpdateError(
        `the coordinated Pi ${candidateVersion} package family is unavailable or incoherent`,
        {
          code: PI_UPDATE_ERROR_CODES.CANDIDATE_RELEASE_UNAVAILABLE,
          phase: "candidate_release_metadata",
          cause: error,
        }
      );
    }

    const localPinsCurrent =
      pinsMatchVersion(pins, candidateVersion) &&
      pins.typebox.every((v) => v === candidateTypeboxVersion);
    const globalCurrent = candidateVersion === originalGlobalVersion;
    log(
      `Global Pi: ${originalGlobalVersion}; checkout SDK: ${pins.root[CODING_AGENT_PACKAGE]}; published target: ${candidateVersion}.`
    );
    if (globalCurrent && localPinsCurrent) {
      let installCurrent = true;
      try {
        verifyInstalledVersions(projectRoot, candidateVersion, candidateTypeboxVersion);
      } catch (error) {
        if (!(error instanceof PiUpdateError)) throw error;
        installCurrent = false;
        log(
          "Checkout pins are current but installed packages are missing or stale; restoring the frozen graph."
        );
      }
      if (installCurrent) {
        verifyGlobalSmoke(runCommand, globalPiExecutable, projectRoot, log);
        log(`Pi and Penny SDK pins are already aligned at ${candidateVersion}.`);
        return { status: "already_aligned", version: candidateVersion };
      }
    }

    log(`\n==> Clean-consumer candidate package preflight (${candidateVersion})`);
    runCandidateConsumerPreflight(runCommand, candidateVersion, log);

    log("\n==> Restoring the frozen baseline dependency graph");
    try {
      installProject(runCommand, projectRoot, true);
      if (localPinsCurrent)
        verifyInstalledVersions(projectRoot, candidateVersion, candidateTypeboxVersion);
      runCompatibilityGate(
        runCommand,
        projectRoot,
        localPinsCurrent
          ? `Checkout already pins the target; validating one frozen graph (${candidateVersion})`
          : `Baseline compatibility (${pins.root[CODING_AGENT_PACKAGE]})`,
        log
      );
    } catch (error) {
      throw new PiUpdateError(
        `the current checkout failed against its frozen dependencies (SDK ${pins.root[CODING_AGENT_PACKAGE]}); no candidate pins were written and global Pi was not changed. Fix the checkout error above before rerunning bun run pi:update`,
        {
          code: PI_UPDATE_ERROR_CODES.BASELINE_FAILED,
          phase: "baseline_compatibility",
          cause: error,
        }
      );
    }

    const snapshots = localPinsCurrent
      ? undefined
      : stageAndValidateCandidate(
          runCommand,
          projectRoot,
          candidateVersion,
          candidateTypeboxVersion,
          log
        );

    try {
      discoverCandidateVersion(runCommand, projectRoot, candidateVersion);
    } catch (error) {
      try {
        if (snapshots) rollbackLocalState(runCommand, projectRoot, snapshots, log);
      } catch (rollbackError) {
        throw new PiUpdateError("latest-version recheck failed and local rollback also failed", {
          code: PI_UPDATE_ERROR_CODES.LOCAL_ROLLBACK_FAILED,
          phase: "latest_version_rollback",
          cause: new AggregateError([error, rollbackError]),
        });
      }
      throw new PiUpdateError(
        "could not confirm the validated candidate is still the latest release; global Pi was not updated",
        {
          code: PI_UPDATE_ERROR_CODES.CANDIDATE_RELEASE_UNAVAILABLE,
          phase: "latest_version_recheck",
          cause: error,
        }
      );
    }
    let globalUpdateError;
    if (!globalCurrent) {
      log(`\n==> Updating global Pi ${originalGlobalVersion} -> ${candidateVersion}`);
      try {
        runCommand({
          command: globalPiExecutable,
          args: ["update", "--self"],
          cwd: projectRoot,
          timeoutMs: GLOBAL_UPDATE_TIMEOUT_MS,
          extraEnvironment: GLOBAL_PI_ENVIRONMENT,
        });
      } catch (error) {
        globalUpdateError = error;
      }
    }

    let installedGlobalVersion;
    try {
      installedGlobalVersion = globalPiVersion(
        runCommand,
        globalPiExecutable,
        projectRoot,
        "updated global Pi version"
      );
    } catch (versionError) {
      throw new PiUpdateError(
        "global Pi update left the installed version unreadable; candidate local files were retained for recovery",
        {
          code: PI_UPDATE_ERROR_CODES.GLOBAL_UPDATE_FAILED,
          phase: "global_version_verification",
          cause: new AggregateError([globalUpdateError, versionError].filter(Boolean)),
        }
      );
    }

    if (
      installedGlobalVersion === originalGlobalVersion &&
      installedGlobalVersion !== candidateVersion
    ) {
      try {
        if (snapshots) rollbackLocalState(runCommand, projectRoot, snapshots, log);
      } catch (rollbackError) {
        throw new PiUpdateError("global Pi did not update and local rollback failed", {
          code: PI_UPDATE_ERROR_CODES.LOCAL_ROLLBACK_FAILED,
          phase: "global_update_rollback",
          cause: new AggregateError([globalUpdateError, rollbackError].filter(Boolean)),
        });
      }
      throw new PiUpdateError(
        `global Pi remained at ${installedGlobalVersion}; ${snapshots ? "restored the previous project-local SDK" : "checkout pins were already at the target and were not changed"}`,
        {
          code: PI_UPDATE_ERROR_CODES.GLOBAL_UPDATE_FAILED,
          phase: "global_update",
          cause: globalUpdateError,
        }
      );
    }
    if (installedGlobalVersion !== candidateVersion) {
      throw new PiUpdateError(
        `global Pi is ${installedGlobalVersion}, not validated candidate ${candidateVersion}; candidate local files were retained because automatic rollback would not restore alignment`,
        {
          code: PI_UPDATE_ERROR_CODES.GLOBAL_UPDATE_FAILED,
          phase: "global_version_verification",
          cause: globalUpdateError,
        }
      );
    }
    if (globalUpdateError) {
      throw new PiUpdateError(
        `global Pi reports ${candidateVersion}, but its updater returned an error; local files remain aligned for inspection`,
        {
          code: PI_UPDATE_ERROR_CODES.GLOBAL_UPDATE_FAILED,
          phase: "global_update",
          cause: globalUpdateError,
        }
      );
    }

    verifyGlobalSmoke(runCommand, globalPiExecutable, projectRoot, log);
    log(
      `\nPi and Penny SDK pins are aligned and validated at ${candidateVersion}. Start a fresh Pi process; an existing session keeps its loaded version.`
    );
    return { status: "updated", version: candidateVersion };
  } finally {
    releaseLock();
  }
}

export function parseArguments(argv) {
  let targetVersion;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--target") {
      if (targetVersion !== undefined || argv[index + 1] === undefined) {
        throw new PiUpdateError("--target requires exactly one version");
      }
      targetVersion = parseExactVersion(argv[index + 1], "--target");
      index += 1;
    } else if (argument === "--help" || argument === "-h") {
      return { help: true };
    } else {
      throw new PiUpdateError(`unknown argument: ${argument}`);
    }
  }
  return { help: false, targetVersion };
}

function printHelp() {
  console.log(
    `Usage: bun run pi:update [--target VERSION]\n\nReconciles the checkout and global Pi with the latest published release. For an update, checks a clean consumer and validates each distinct local SDK graph once. Only stages new pins or updates global Pi when that installation needs it.\nThe updater classifies release/package failures separately from Penny compatibility failures and never adds missing dependencies automatically.\n--target asserts the expected latest exact version; non-latest targets are rejected.`
  );
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const argumentsResult = parseArguments(process.argv.slice(2));
    if (argumentsResult.help) printHelp();
    else runPiUpdate({ targetVersion: argumentsResult.targetVersion });
  } catch (error) {
    console.error(formatPiUpdateFailure(error));
    process.exitCode = 1;
  }
}
