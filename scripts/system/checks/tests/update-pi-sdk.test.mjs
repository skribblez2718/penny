import assert from "node:assert/strict";
import {
  chmodSync,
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
import { fileURLToPath, URL } from "node:url";
import { isDeepStrictEqual } from "node:util";

import {
  PI_PACKAGES,
  PI_UPDATE_ERROR_CODES,
  compareVersions,
  createCommandRunner,
  formatPiUpdateFailure,
  parseArguments,
  parseExactVersion,
  pinsMatchVersion,
  readPinnedVersions,
  resolveGlobalPiExecutable,
  runCandidateConsumerPreflight,
  runPiUpdate,
  updatePinnedFiles,
} from "../../update-pi-sdk.mjs";

const OLD_VERSION = "0.84.4";
const NEW_VERSION = "0.85.0";
const OLD_TYPEBOX_VERSION = "1.2.0";
const NEW_TYPEBOX_VERSION = "1.3.0";
const KNOWLEDGE_BASE_MANIFEST = "apps/knowledge-base/package.json";
const KNOWLEDGE_BASE_PI_PACKAGES = ["@earendil-works/pi-ai", "@earendil-works/pi-coding-agent"];
const SNAPSHOT_FILES = [
  "package.json",
  "apps/orchestration/package.json",
  KNOWLEDGE_BASE_MANIFEST,
  "bun.lock",
];
const temporaryDirectories = [];

function snapshot(projectRoot) {
  return new Map(SNAPSHOT_FILES.map((file) => [file, readFileSync(path.join(projectRoot, file))]));
}

function writeJson(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function writeInstalledPackages(projectRoot, version, typeboxVersion) {
  for (const packageName of PI_PACKAGES) {
    const packageRoot = path.join(projectRoot, "node_modules", ...packageName.split("/"));
    const manifest = { name: packageName, version };
    if (packageName === "@earendil-works/pi-coding-agent") {
      manifest.bin = { pi: "dist/bundle/cli.js" };
      const cliPath = path.join(packageRoot, "dist", "bundle", "cli.js");
      mkdirSync(path.dirname(cliPath), { recursive: true });
      writeFileSync(cliPath, "#!/usr/bin/env node\n", "utf8");
    }
    writeJson(path.join(packageRoot, "package.json"), manifest);
  }
  writeJson(path.join(projectRoot, "node_modules", "typebox", "package.json"), {
    name: "typebox",
    version: typeboxVersion,
  });
}

function createFixture(version = OLD_VERSION, typeboxVersion = OLD_TYPEBOX_VERSION) {
  const projectRoot = mkdtempSync(path.join(tmpdir(), "penny-pi-update-"));
  temporaryDirectories.push(projectRoot);
  writeJson(path.join(projectRoot, "package.json"), {
    name: "penny",
    devDependencies: {
      ...Object.fromEntries(PI_PACKAGES.map((name) => [name, version])),
      typebox: typeboxVersion,
    },
  });
  writeJson(path.join(projectRoot, "apps", "orchestration", "package.json"), {
    dependencies: {
      "@earendil-works/pi-coding-agent": version,
      typebox: typeboxVersion,
    },
  });
  writeJson(path.join(projectRoot, KNOWLEDGE_BASE_MANIFEST), {
    name: "@penny/knowledge-base",
    dependencies: { typebox: typeboxVersion, "markdown-it": "14.1.0" },
    devDependencies: {
      ...Object.fromEntries(KNOWLEDGE_BASE_PI_PACKAGES.map((name) => [name, version])),
      typescript: "6.0.3",
    },
  });
  writeFileSync(path.join(projectRoot, "bun.lock"), `lock:${version}:${typeboxVersion}\n`, "utf8");
  writeInstalledPackages(projectRoot, version, typeboxVersion);
  return projectRoot;
}

function pinnedCodingAgentVersion(projectRoot) {
  return readPinnedVersions(projectRoot).root["@earendil-works/pi-coding-agent"];
}

function pinnedTypeboxVersions(projectRoot) {
  const manifests = [
    ["package.json", "devDependencies"],
    ["apps/orchestration/package.json", "dependencies"],
  ];
  return manifests.map(([relativePath, field]) => {
    const manifest = JSON.parse(readFileSync(path.join(projectRoot, relativePath), "utf8"));
    return manifest[field].typebox;
  });
}

function createChildRequest(source) {
  const cwd = mkdtempSync(path.join(tmpdir(), "penny-pi-command-"));
  temporaryDirectories.push(cwd);
  const scriptPath = path.join(cwd, "child.mjs");
  writeFileSync(scriptPath, source, "utf8");
  return { command: process.execPath, args: [scriptPath], cwd, capture: true };
}

function createFakeRunner(projectRoot, options = {}) {
  const state = {
    globalVersion: options.globalVersion ?? OLD_VERSION,
    candidateVersion: options.candidateVersion ?? NEW_VERSION,
    candidateTypeboxVersion: options.candidateTypeboxVersion ?? NEW_TYPEBOX_VERSION,
    latestVersion: options.latestVersion ?? options.candidateVersion ?? NEW_VERSION,
    latestQueries: 0,
    releaseVersion:
      options.releaseVersion ?? options.latestVersion ?? options.candidateVersion ?? NEW_VERSION,
    releaseQueries: 0,
    calls: [],
  };
  const runner = ({ command, args, cwd, extraEnvironment = {} }) => {
    state.calls.push({
      command,
      args: [...args],
      cwd,
      extraEnvironment: { ...extraEnvironment },
      graphVersion: pinnedCodingAgentVersion(projectRoot),
    });
    if (command === "pi" && args.length === 1 && args[0] === "--version") {
      if (options.failPostUpdateVersion && state.updateAttempted) {
        throw new Error("global version unreadable");
      }
      return { stdout: `${state.globalVersion}\n`, stderr: "" };
    }
    if (
      command === process.execPath &&
      args[0] === "--input-type=module" &&
      args[2]?.includes("pi.dev/api/latest-version")
    ) {
      state.releaseQueries += 1;
      const releaseVersion =
        state.releaseQueries > 1 && options.releaseVersionAfterValidation
          ? options.releaseVersionAfterValidation
          : state.releaseVersion;
      return {
        stdout: `${JSON.stringify({
          version: releaseVersion,
          packageName: options.releasePackageName ?? PI_PACKAGES[2],
        })}\n`,
        stderr: "",
      };
    }
    if (
      command === process.execPath &&
      args[0] === "--input-type=module" &&
      args[2]?.includes("await import(")
    ) {
      if (options.failCandidatePackageImport) {
        throw new Error("clean-consumer package import failed");
      }
      return { stdout: "", stderr: "" };
    }
    if (command === "bun" && args[0] === "pm" && args[1] === "view") {
      const requested = args[2];
      const property = args[3];
      if (options.unavailablePackage && requested.startsWith(`${options.unavailablePackage}@`)) {
        throw new Error("package unavailable");
      }
      if (requested === PI_PACKAGES[2]) {
        state.latestQueries += 1;
        const latestVersion =
          state.latestQueries > 1 && options.latestVersionAfterValidation
            ? options.latestVersionAfterValidation
            : state.latestVersion;
        return { stdout: `${JSON.stringify(latestVersion)}\n`, stderr: "" };
      }
      if (
        requested === `${PI_PACKAGES[2]}@${state.candidateVersion}` &&
        property === "dependencies.typebox"
      ) {
        return { stdout: `${JSON.stringify(state.candidateTypeboxVersion)}\n`, stderr: "" };
      }
      if (requested.startsWith("typebox@")) {
        return { stdout: `${JSON.stringify(state.candidateTypeboxVersion)}\n`, stderr: "" };
      }
      return { stdout: `${JSON.stringify(state.candidateVersion)}\n`, stderr: "" };
    }
    if (command === "bun" && args[0] === "install") {
      const installRoot = cwd ?? projectRoot;
      const isProjectInstall = installRoot === projectRoot;
      if (!isProjectInstall && options.failCandidateConsumerInstall) {
        throw new Error("candidate package resolution failed");
      }
      const version = isProjectInstall
        ? pinnedCodingAgentVersion(projectRoot)
        : state.candidateVersion;
      const typeboxVersion = isProjectInstall
        ? pinnedTypeboxVersions(projectRoot)[0]
        : state.candidateTypeboxVersion;
      writeInstalledPackages(installRoot, version, typeboxVersion);
      if (isProjectInstall && !args.includes("--frozen-lockfile")) {
        writeFileSync(
          path.join(projectRoot, "bun.lock"),
          `lock:${version}:${typeboxVersion}\n`,
          "utf8"
        );
      }
      return { stdout: "", stderr: "" };
    }
    if (command === "bun" && args[0] === "run" && args[1] === options.failBaselineCommand) {
      throw new Error("baseline compatibility failure");
    }
    if (
      command === "bun" &&
      args[0] === "run" &&
      args[1] === options.failCandidateCommand &&
      pinnedCodingAgentVersion(projectRoot) === state.candidateVersion
    ) {
      throw new Error("candidate compatibility failure");
    }
    if (
      options.failCandidateExtensionLoad &&
      command === process.execPath &&
      typeof args[0] === "string" &&
      args[0].startsWith(projectRoot) &&
      args[0].endsWith(path.join("dist", "bundle", "cli.js")) &&
      pinnedCodingAgentVersion(projectRoot) === state.candidateVersion
    ) {
      throw new Error("candidate extension load failed");
    }
    if (command === "pi" && args[0] === "update") {
      state.updateAttempted = true;
      if (options.failGlobalUpdate) throw new Error("global update failure");
      state.globalVersion = options.globalUpdatedVersion ?? state.latestVersion;
      if (options.failGlobalUpdateAfterMutation) throw new Error("late global update failure");
      return { stdout: "", stderr: "" };
    }
    return { stdout: "", stderr: "" };
  };
  return { runner, state };
}

test.afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("semantic version comparison rejects downgrades and orders prereleases", () => {
  assert.equal(compareVersions("0.85.0", "0.84.4"), 1);
  assert.equal(compareVersions("0.85.0-beta.2", "0.85.0-beta.1"), 1);
  assert.equal(compareVersions("0.85.0-beta.1", "0.85.0"), -1);
  assert.equal(compareVersions("0.85.0-alpha-beta", "0.85.0-alpha-alpha"), 1);
  assert.equal(compareVersions("1.0.0-Z", "1.0.0-a"), -1);
  assert.equal(
    compareVersions("1.0.0-999999999999999999999999", "1.0.0-1000000000000000000000000"),
    -1
  );
  assert.equal(compareVersions("0.85.0", "0.85.0"), 0);
  assert.throws(() => parseExactVersion("latest"), /exact semantic version/u);
  assert.throws(() => parseExactVersion("01.2.3"), /exact semantic version/u);
  assert.throws(() => parseExactVersion("1.2.3-beta.01"), /exact semantic version/u);
});

test("global Pi resolution skips Bun's project-local node_modules binary", () => {
  const projectRoot = createFixture();
  const executableName = process.platform === "win32" ? "pi.cmd" : "pi";
  const localExecutable = path.join(projectRoot, "node_modules", ".bin", executableName);
  const globalExecutable = path.join(projectRoot, "fake-global-bin", executableName);
  mkdirSync(path.dirname(localExecutable), { recursive: true });
  mkdirSync(path.dirname(globalExecutable), { recursive: true });
  writeFileSync(localExecutable, process.platform === "win32" ? "@echo off\r\n" : "#!/bin/sh\n");
  writeFileSync(globalExecutable, process.platform === "win32" ? "@echo off\r\n" : "#!/bin/sh\n");
  chmodSync(localExecutable, 0o755);
  chmodSync(globalExecutable, 0o755);

  assert.equal(
    resolveGlobalPiExecutable(projectRoot, {
      PATH: [path.dirname(localExecutable), path.dirname(globalExecutable)].join(path.delimiter),
    }),
    globalExecutable
  );
});

test("argument parsing accepts one exact target and rejects command syntax", () => {
  assert.deepEqual(parseArguments(["--target", NEW_VERSION]), {
    help: false,
    targetVersion: NEW_VERSION,
  });
  assert.throws(
    () => parseArguments(["--target", "0.85.0;touch-pwned"]),
    /exact semantic version/u
  );
  assert.throws(() => parseArguments(["--unknown"]), /unknown argument/u);
});

test("command runner preserves captured output on success", () => {
  const request = createChildRequest(
    'process.stdout.write("child stdout\\n"); process.stderr.write("child stderr\\n");'
  );

  assert.deepEqual(createCommandRunner()(request), {
    stdout: "child stdout\n",
    stderr: "child stderr\n",
  });
});

for (const scenario of [
  {
    name: "stderr preferred over stdout",
    source:
      'process.stdout.write("unused stdout\\n"); process.stderr.write("child stderr diagnostic\\n"); process.exitCode = 7;',
    detail: "child stderr diagnostic",
  },
  {
    name: "stdout fallback",
    source: 'process.stdout.write("child stdout diagnostic\\n"); process.exitCode = 7;',
    detail: "child stdout diagnostic",
  },
]) {
  test(`command runner reports a nonzero exit with ${scenario.name}`, () => {
    const request = createChildRequest(scenario.source);

    assert.throws(
      () => createCommandRunner()(request),
      (error) => {
        assert.equal(error.name, "PiUpdateError");
        assert.equal(error.code, PI_UPDATE_ERROR_CODES.PI_UPDATE_FAILED);
        assert.ok(error.message.endsWith(`exited with status 7: ${scenario.detail}`));
        assert.doesNotMatch(error.message, /unused stdout|signal|timed out|failed to run/u);
        return true;
      }
    );
  });
}

for (const [signal, capture] of [
  ["SIGTERM", true],
  ["SIGKILL", false],
]) {
  test(
    `command runner reports the actual ${signal} signal with capture=${capture}`,
    { skip: process.platform === "win32" ? "POSIX signal termination is not portable" : false },
    () => {
      const diagnostic = capture ? "child signal diagnostic" : "";
      const request = createChildRequest(
        `import { writeSync } from "node:fs";
writeSync(2, ${JSON.stringify(diagnostic)});
process.kill(process.pid, ${JSON.stringify(signal)});`
      );

      assert.throws(
        () => createCommandRunner()({ ...request, capture }),
        (error) => {
          assert.equal(error.name, "PiUpdateError");
          assert.ok(
            error.message.endsWith(
              `terminated by signal ${signal}${capture ? `: ${diagnostic}` : ""}`
            )
          );
          assert.doesNotMatch(
            error.message,
            /status null|timed out|failed to run|OOM|out of memory/iu
          );
          return true;
        }
      );
    }
  );
}

test("command runner distinguishes a timeout from a child signal or exit status", () => {
  const request = createChildRequest("setInterval(() => {}, 1000);");

  assert.throws(
    () => createCommandRunner()({ ...request, timeoutMs: 100 }),
    (error) => {
      assert.equal(error.name, "PiUpdateError");
      assert.equal(error.cause.code, "ETIMEDOUT");
      assert.match(error.message, /timed out after 100 ms/u);
      if (process.platform !== "win32") assert.match(error.message, /signal SIGTERM/u);
      assert.doesNotMatch(error.message, /status null|exited with status|failed to run/u);
      return true;
    }
  );
});

test("command runner distinguishes a spawn failure from a child exit", () => {
  const request = createChildRequest("");
  const command = path.join(request.cwd, "missing-executable");

  assert.throws(
    () => createCommandRunner()({ ...request, command, args: [] }),
    (error) => {
      assert.equal(error.name, "PiUpdateError");
      assert.equal(error.cause.code, "ENOENT");
      assert.match(error.message, /failed to run .*ENOENT/u);
      assert.doesNotMatch(error.message, /status null|exited with status|signal|timed out/u);
      return true;
    }
  );
});

test(
  "command runner reports a non-executable child as a spawn failure",
  { skip: process.platform === "win32" ? "POSIX executable permissions are not portable" : false },
  () => {
    const request = createChildRequest("");
    chmodSync(request.args[0], 0o644);

    assert.throws(
      () => createCommandRunner()({ ...request, command: request.args[0], args: [] }),
      (error) => {
        assert.equal(error.name, "PiUpdateError");
        assert.equal(error.cause.code, "EACCES");
        assert.match(error.message, /failed to run .*EACCES/u);
        assert.doesNotMatch(error.message, /status null|exited with status|signal|timed out/u);
        return true;
      }
    );
  }
);

test("clean-consumer preflight catches an undeclared runtime dependency", () => {
  const realRunner = createCommandRunner();
  let consumerRoot;
  const runner = (request) => {
    if (request.command === "bun" && request.args[0] === "install") {
      consumerRoot = request.cwd;
      const consumerManifest = JSON.parse(
        readFileSync(path.join(request.cwd, "package.json"), "utf8")
      );
      assert.deepEqual(consumerManifest.dependencies, {
        "@earendil-works/pi-coding-agent": NEW_VERSION,
      });
      const packageRoot = path.join(
        request.cwd,
        "node_modules",
        "@earendil-works",
        "pi-coding-agent"
      );
      writeJson(path.join(packageRoot, "package.json"), {
        name: "@earendil-works/pi-coding-agent",
        version: NEW_VERSION,
        type: "module",
        exports: { ".": "./dist/index.js" },
        bin: { pi: "dist/bundle/cli.js" },
      });
      mkdirSync(path.join(packageRoot, "dist", "bundle"), { recursive: true });
      writeFileSync(
        path.join(packageRoot, "dist", "index.js"),
        'import "@example/missing-runtime-dependency";\nexport const loaded = true;\n',
        "utf8"
      );
      writeFileSync(
        path.join(packageRoot, "dist", "bundle", "cli.js"),
        "#!/usr/bin/env node\n",
        "utf8"
      );
      return { stdout: "", stderr: "" };
    }
    return realRunner(request);
  };

  assert.throws(
    () => runCandidateConsumerPreflight(runner, NEW_VERSION),
    (error) => {
      assert.equal(error.code, PI_UPDATE_ERROR_CODES.CANDIDATE_PACKAGE_INVALID);
      assert.equal(error.phase, "candidate_sdk_import");
      const formatted = formatPiUpdateFailure(error);
      assert.match(formatted, /\[CANDIDATE_PACKAGE_INVALID\] \(candidate_sdk_import\)/u);
      assert.match(formatted, /missing-runtime-dependency/u);
      return true;
    }
  );

  assert.equal(typeof consumerRoot, "string");
  assert.equal(existsSync(consumerRoot), false, "clean-consumer scratch state must be removed");
});

test("pin updates coordinate Pi and TypeBox declarations without requiring a README", () => {
  const projectRoot = createFixture();

  updatePinnedFiles(projectRoot, NEW_VERSION, NEW_TYPEBOX_VERSION);

  const pins = readPinnedVersions(projectRoot);
  assert.equal(pinsMatchVersion(pins, NEW_VERSION), true);
  assert.deepEqual(pinnedTypeboxVersions(projectRoot), [NEW_TYPEBOX_VERSION, NEW_TYPEBOX_VERSION]);
  assert.deepEqual(
    pins.knowledgeBase,
    Object.fromEntries(KNOWLEDGE_BASE_PI_PACKAGES.map((name) => [name, NEW_VERSION]))
  );
  const manifest = JSON.parse(
    readFileSync(path.join(projectRoot, KNOWLEDGE_BASE_MANIFEST), "utf8")
  );
  assert.deepEqual(manifest.dependencies, {
    typebox: OLD_TYPEBOX_VERSION,
    "markdown-it": "14.1.0",
  });
  assert.equal(manifest.devDependencies.typescript, "6.0.3");
});

test("reads the actual knowledge-base devDependency pins", () => {
  const projectRoot = fileURLToPath(new URL("../../../../", import.meta.url));
  const manifest = JSON.parse(
    readFileSync(path.join(projectRoot, KNOWLEDGE_BASE_MANIFEST), "utf8")
  );
  const pins = readPinnedVersions(projectRoot);
  assert.deepEqual(
    pins.knowledgeBase,
    Object.fromEntries(
      KNOWLEDGE_BASE_PI_PACKAGES.map((name) => [name, manifest.devDependencies[name]])
    )
  );
});

test("refuses a non-exact knowledge-base Pi pin before writing any manifest", () => {
  const projectRoot = createFixture();
  const file = path.join(projectRoot, KNOWLEDGE_BASE_MANIFEST);
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  manifest.devDependencies[KNOWLEDGE_BASE_PI_PACKAGES[0]] = `^${OLD_VERSION}`;
  writeJson(file, manifest);
  const before = snapshot(projectRoot);
  assert.throws(
    () => updatePinnedFiles(projectRoot, NEW_VERSION, NEW_TYPEBOX_VERSION),
    /exact semantic version/u
  );
  assert.deepEqual(snapshot(projectRoot), before);
});

test("a non-latest explicit target fails before compatibility or mutation", () => {
  const projectRoot = createFixture();
  const originalManifest = readFileSync(path.join(projectRoot, "package.json"));
  const { runner, state } = createFakeRunner(projectRoot, { latestVersion: NEW_VERSION });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        targetVersion: OLD_VERSION,
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    /not the latest published Pi version/u
  );

  assert.deepEqual(readFileSync(path.join(projectRoot, "package.json")), originalManifest);
  assert.equal(
    state.calls.some((call) => call.command === "pi" && call.args[0] === "update"),
    false
  );
  assert.equal(
    state.calls.some((call) => call.command === "bun" && call.args[0] === "run"),
    false
  );
});

test("release-source disagreement fails before compatibility or mutation", () => {
  const projectRoot = createFixture();
  const { runner, state } = createFakeRunner(projectRoot, {
    latestVersion: NEW_VERSION,
    releaseVersion: OLD_VERSION,
  });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    /release sources disagree/u
  );

  assert.equal(
    state.calls.some((call) => call.command === "bun" && call.args[0] === "run"),
    false
  );
  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), OLD_VERSION), true);
});

test("a Pi package-name migration fails before compatibility or mutation", () => {
  const projectRoot = createFixture();
  const { runner, state } = createFakeRunner(projectRoot, {
    releasePackageName: "@example/pi-renamed",
  });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    /unsupported package/u
  );

  assert.equal(
    state.calls.some((call) => call.command === "bun" && call.args[0] === "run"),
    false
  );
  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), OLD_VERSION), true);
});

test("a broken clean-consumer package fails before Penny project mutation", () => {
  const projectRoot = createFixture();
  const originalFiles = snapshot(projectRoot);
  const { runner, state } = createFakeRunner(projectRoot, {
    failCandidatePackageImport: true,
  });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    (error) => {
      assert.equal(error.code, PI_UPDATE_ERROR_CODES.CANDIDATE_PACKAGE_INVALID);
      assert.equal(error.phase, "candidate_sdk_import");
      return true;
    }
  );

  for (const [file, content] of originalFiles) {
    assert.deepEqual(readFileSync(path.join(projectRoot, file)), content);
  }
  assert.equal(
    state.calls.some(
      (call) => call.cwd === projectRoot && call.command === "bun" && call.args[0] === "install"
    ),
    false
  );
  assert.equal(
    state.calls.some(
      (call) => call.cwd === projectRoot && call.command === "bun" && call.args[0] === "run"
    ),
    false
  );
  assert.equal(
    state.calls.some((call) => call.command === "pi" && call.args[0] === "update"),
    false
  );
});

test("a clean-consumer install failure is classified before Penny project mutation", () => {
  const projectRoot = createFixture();
  const { runner, state } = createFakeRunner(projectRoot, {
    failCandidateConsumerInstall: true,
  });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    (error) => {
      assert.equal(error.code, PI_UPDATE_ERROR_CODES.CANDIDATE_INSTALL_FAILED);
      assert.equal(error.phase, "candidate_consumer_install");
      assert.match(formatPiUpdateFailure(error), /candidate package resolution failed/u);
      return true;
    }
  );

  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), OLD_VERSION), true);
  assert.equal(
    state.calls.some(
      (call) => call.cwd === projectRoot && call.command === "bun" && call.args[0] === "install"
    ),
    false
  );
  assert.equal(
    state.calls.some(
      (call) => call.cwd === projectRoot && call.command === "bun" && call.args[0] === "run"
    ),
    false
  );
  assert.equal(
    state.calls.some((call) => call.command === "pi" && call.args[0] === "update"),
    false
  );
});

test("an already aligned installation exits without compatibility or install work", () => {
  const projectRoot = createFixture();
  const { runner, state } = createFakeRunner(projectRoot, {
    globalVersion: OLD_VERSION,
    candidateVersion: OLD_VERSION,
    candidateTypeboxVersion: OLD_TYPEBOX_VERSION,
  });

  const result = runPiUpdate({
    projectRoot,
    globalPiExecutable: "pi",
    runCommand: runner,
    log: () => {},
    acquireLock: false,
  });

  assert.deepEqual(result, { status: "already_aligned", version: OLD_VERSION });
  assert.equal(
    state.calls.some((call) => call.args[0] === "install"),
    false
  );
  assert.equal(
    state.calls.some((call) => call.args[0] === "run"),
    false
  );
});

function runFixture(projectRoot, runner) {
  return runPiUpdate({
    projectRoot,
    globalPiExecutable: "pi",
    runCommand: runner,
    log: () => {},
    acquireLock: false,
  });
}

test("global-only catch-up validates the frozen target once, then a second run does not reinstall", () => {
  const projectRoot = createFixture(NEW_VERSION, NEW_TYPEBOX_VERSION);
  const before = snapshot(projectRoot);
  const { runner, state } = createFakeRunner(projectRoot);
  assert.equal(runFixture(projectRoot, runner).status, "updated");
  assert.equal(state.globalVersion, NEW_VERSION);
  assert.deepEqual(
    state.calls.filter((c) => c.cwd === projectRoot && c.args[0] === "install").map((c) => c.args),
    [["install", "--frozen-lockfile"]]
  );
  assert.deepEqual(
    state.calls.filter((c) => c.args[0] === "run").map((c) => c.args[1]),
    ["build:orchestration", "typescript:architecture", "typecheck:all", "test:pi-compat"]
  );
  assert.deepEqual(snapshot(projectRoot), before);
  state.calls.length = 0;
  assert.equal(runFixture(projectRoot, runner).status, "already_aligned");
  assert.equal(
    state.calls.some((c) => ["install", "run", "update"].includes(c.args[0])),
    false
  );
});

test("a checkout PI_PACKAGE_DIR cannot disguise an old global executable as already current", () => {
  const projectRoot = createFixture(NEW_VERSION, NEW_TYPEBOX_VERSION);
  const globalRoot = createFixture();
  const globalPackage = path.join(globalRoot, "node_modules", PI_PACKAGES[2]);
  const inheritedPackage = path.join(projectRoot, "node_modules", PI_PACKAGES[2]);
  const child = createChildRequest(`
    import { readFileSync } from 'node:fs';
    import path from 'node:path';
    const dir = process.env.PI_PACKAGE_DIR || process.argv[2];
    process.stdout.write(JSON.parse(readFileSync(path.join(dir, 'package.json'))).version);
  `);
  const actual = createCommandRunner({ ...process.env, PI_PACKAGE_DIR: inheritedPackage });
  const probe = { ...child, args: [...child.args, globalPackage] };
  assert.equal(
    actual(probe).stdout,
    NEW_VERSION,
    "control: the inherited override lies about global Pi"
  );
  const { runner } = createFakeRunner(projectRoot);
  let updates = 0;
  const result = runFixture(projectRoot, (request) => {
    if (request.command === "pi" && request.args[0] === "--version") {
      return actual({ ...probe, extraEnvironment: request.extraEnvironment });
    }
    if (request.command === "pi" && request.args[0] === "update") {
      updates++;
      writeInstalledPackages(globalRoot, NEW_VERSION, NEW_TYPEBOX_VERSION);
    }
    return runner(request);
  });
  assert.equal(result.status, "updated");
  assert.equal(updates, 1);
});

test("a failed global-only update leaves target pins alone and does not run a rollback install", () => {
  const projectRoot = createFixture(NEW_VERSION, NEW_TYPEBOX_VERSION);
  const before = snapshot(projectRoot);
  const { runner, state } = createFakeRunner(projectRoot, { failGlobalUpdate: true });
  assert.throws(
    () => runFixture(projectRoot, runner),
    /checkout pins were already at the target and were not changed/u
  );
  assert.equal(state.globalVersion, OLD_VERSION);
  assert.deepEqual(snapshot(projectRoot), before);
  assert.equal(
    state.calls.filter((c) => c.cwd === projectRoot && c.args[0] === "install").length,
    1
  );
});

test("matching global and manifest versions cannot hide stale installed Pi packages", () => {
  const projectRoot = createFixture(NEW_VERSION, NEW_TYPEBOX_VERSION);
  writeInstalledPackages(projectRoot, OLD_VERSION, OLD_TYPEBOX_VERSION);
  const { runner, state } = createFakeRunner(projectRoot, { globalVersion: NEW_VERSION });
  assert.equal(runFixture(projectRoot, runner).status, "updated");
  assert.equal(state.updateAttempted, undefined);
  assert.equal(
    JSON.parse(readFileSync(path.join(projectRoot, "node_modules", PI_PACKAGES[2], "package.json")))
      .version,
    NEW_VERSION
  );
  assert.equal(state.calls.filter((c) => c.args.join(" ") === "run typecheck:all").length, 1);
});

test("a zero-exit global smoke with a startup error cannot report alignment, even on retry", () => {
  const projectRoot = createFixture(NEW_VERSION, NEW_TYPEBOX_VERSION);
  const { runner, state } = createFakeRunner(projectRoot);
  const brokenSmoke = (request) => {
    const result = runner(request);
    if (request.command === "pi" && request.args.includes("--list-models")) {
      assert.equal(request.capture, true);
      return {
        stdout: "models listed",
        stderr: "\u001b[31mError: Failed to load extension fixture\u001b[39m\n",
      };
    }
    return result;
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.throws(
      () => runFixture(projectRoot, brokenSmoke),
      (error) =>
        error.code === PI_UPDATE_ERROR_CODES.GLOBAL_SMOKE_FAILED &&
        /Failed to load extension fixture/u.test(formatPiUpdateFailure(error))
    );
  }
  assert.equal(state.calls.filter((c) => c.args[0] === "update").length, 1);
});

test("a stale coordinated TypeBox declaration needs local staging even when Pi versions match", () => {
  const projectRoot = createFixture(NEW_VERSION, OLD_TYPEBOX_VERSION);
  const { runner, state } = createFakeRunner(projectRoot, { globalVersion: NEW_VERSION });
  assert.equal(runFixture(projectRoot, runner).status, "updated");
  assert.deepEqual(pinnedTypeboxVersions(projectRoot), [NEW_TYPEBOX_VERSION, NEW_TYPEBOX_VERSION]);
  assert.equal(state.updateAttempted, undefined);
});

for (const stale of KNOWLEDGE_BASE_PI_PACKAGES) {
  test(`a stale knowledge-base ${stale} pin cannot skip validation`, () => {
    const projectRoot = createFixture(NEW_VERSION);
    const file = path.join(projectRoot, KNOWLEDGE_BASE_MANIFEST);
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    manifest.devDependencies[stale] = OLD_VERSION;
    writeJson(file, manifest);
    const { runner, state } = createFakeRunner(projectRoot, { globalVersion: NEW_VERSION });
    assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), NEW_VERSION), false);
    assert.deepEqual(
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
      { status: "updated", version: NEW_VERSION }
    );
    assert.equal(readPinnedVersions(projectRoot).knowledgeBase[stale], NEW_VERSION);
    assert.equal(state.updateAttempted, undefined, "a current global Pi must not self-update");
    assert.equal(
      state.calls.filter((call) => call.args.join(" ") === "run typecheck:all").length,
      2
    );
  });
}

test("an update-required clean checkout restores the frozen baseline before checks", () => {
  const projectRoot = createFixture();
  rmSync(path.join(projectRoot, "node_modules"), { recursive: true, force: true });
  const { runner, state } = createFakeRunner(projectRoot);

  const result = runPiUpdate({
    projectRoot,
    globalPiExecutable: "pi",
    runCommand: runner,
    log: () => {},
    acquireLock: false,
  });

  assert.deepEqual(result, { status: "updated", version: NEW_VERSION });
  const preflightInstallIndex = state.calls.findIndex(
    (call) =>
      call.command === "bun" &&
      call.cwd !== projectRoot &&
      call.args.join(" ") === "install --production --ignore-scripts"
  );
  const frozenInstallIndex = state.calls.findIndex(
    (call) =>
      call.command === "bun" &&
      call.cwd === projectRoot &&
      call.args.join(" ") === "install --frozen-lockfile"
  );
  const firstCheckIndex = state.calls.findIndex(
    (call) => call.command === "bun" && call.cwd === projectRoot && call.args[0] === "run"
  );
  assert.ok(
    preflightInstallIndex >= 0 && preflightInstallIndex < frozenInstallIndex,
    "clean-consumer preflight must run before touching Penny's dependency graph"
  );
  assert.ok(frozenInstallIndex < firstCheckIndex);
  assert.deepEqual(state.calls[firstCheckIndex].args, ["run", "build:orchestration"]);
});

for (const failedCommand of [
  "build:orchestration",
  "typescript:architecture",
  "typecheck:all",
  "test:pi-compat",
]) {
  test(`baseline ${failedCommand} failure stops before candidate staging or global update`, () => {
    const projectRoot = createFixture();
    const originalFiles = snapshot(projectRoot);
    const { runner, state } = createFakeRunner(projectRoot, {
      failBaselineCommand: failedCommand,
    });

    assert.throws(
      () =>
        runPiUpdate({
          projectRoot,
          globalPiExecutable: "pi",
          runCommand: runner,
          log: () => {},
          acquireLock: false,
        }),
      (error) => {
        assert.equal(error.code, PI_UPDATE_ERROR_CODES.BASELINE_FAILED);
        assert.equal(error.phase, "baseline_compatibility");
        assert.match(formatPiUpdateFailure(error), /baseline compatibility failure/u);
        return true;
      }
    );

    for (const [file, content] of originalFiles) {
      assert.deepEqual(readFileSync(path.join(projectRoot, file)), content);
    }
    assert.equal(state.globalVersion, OLD_VERSION);
    assert.ok(state.calls.every((call) => call.graphVersion === OLD_VERSION));
    assert.deepEqual(
      state.calls
        .filter(
          (call) => call.cwd === projectRoot && call.command === "bun" && call.args[0] === "install"
        )
        .map((call) => call.args),
      [["install", "--frozen-lockfile"]],
      "baseline failure must not install a staged candidate or trigger rollback"
    );
    assert.equal(
      state.calls.some((call) => call.command === "pi" && call.args[0] === "update"),
      false
    );
  });
}

test("a successful update runs compatibility checks once per graph before updating global Pi", () => {
  const environmentBefore = { ...process.env };
  const projectRoot = createFixture();
  const { runner, state } = createFakeRunner(projectRoot);

  const result = runPiUpdate({
    projectRoot,
    globalPiExecutable: "pi",
    runCommand: runner,
    log: () => {},
    acquireLock: false,
  });

  assert.deepEqual(result, { status: "updated", version: NEW_VERSION });
  assert.equal(state.globalVersion, NEW_VERSION);
  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), NEW_VERSION), true);
  assert.equal(
    readFileSync(path.join(projectRoot, "bun.lock"), "utf8"),
    `lock:${NEW_VERSION}:${NEW_TYPEBOX_VERSION}\n`
  );
  assert.deepEqual(pinnedTypeboxVersions(projectRoot), [NEW_TYPEBOX_VERSION, NEW_TYPEBOX_VERSION]);
  const localCli = path.join(
    projectRoot,
    "node_modules",
    "@earendil-works",
    "pi-coding-agent",
    "dist",
    "bundle",
    "cli.js"
  );
  const compatibilityCalls = state.calls.filter(
    (call) =>
      call.cwd === projectRoot &&
      ((call.command === "bun" && call.args[0] === "run") ||
        (call.command === process.execPath && call.args[0] === localCli))
  );
  assert.deepEqual(
    compatibilityCalls.map((call) => [call.graphVersion, call.command, ...call.args]),
    [OLD_VERSION, NEW_VERSION].flatMap((version) => [
      [version, "bun", "run", "build:orchestration"],
      [version, "bun", "run", "typescript:architecture"],
      [version, "bun", "run", "typecheck:all"],
      [version, "bun", "run", "test:pi-compat"],
      [version, process.execPath, localCli, "--approve", "--no-session", "--list-models"],
    ])
  );
  const expectedEnvironment = {
    PI_PACKAGE_DIR: path.join(projectRoot, "node_modules", PI_PACKAGES[2]),
    PI_OFFLINE: "1",
    PROJECT_ROOT: projectRoot,
    PENNY_SKILLS_DIR: path.join(projectRoot, ".pi", "skills"),
  };
  for (const call of compatibilityCalls) {
    assert.deepEqual(call.extraEnvironment, expectedEnvironment);
  }
  const globalSmokeCalls = state.calls.filter(
    (call) => call.command === "pi" && call.args[0] === "--approve"
  );
  assert.deepEqual(
    globalSmokeCalls.map((call) => [call.cwd, call.args, call.extraEnvironment]),
    [
      [
        projectRoot,
        ["--approve", "--no-session", "--list-models"],
        { ...expectedEnvironment, PI_PACKAGE_DIR: "" },
      ],
    ]
  );
  const consumerCalls = state.calls.filter((call) => call.cwd !== projectRoot);
  assert.equal(consumerCalls.length, 3);
  assert.deepEqual(
    consumerCalls.map((call) => call.extraEnvironment),
    [
      {},
      ...consumerCalls.slice(1).map(({ cwd }) => ({
        PI_OFFLINE: "1",
        PI_PACKAGE_DIR: path.join(cwd, "node_modules", PI_PACKAGES[2]),
      })),
    ],
    "clean-consumer install, import and CLI must not receive checkout roots"
  );
  for (const call of state.calls.filter(
    (call) =>
      call.cwd === projectRoot &&
      !compatibilityCalls.includes(call) &&
      !globalSmokeCalls.includes(call)
  )) {
    assert.deepEqual(
      call.extraEnvironment,
      call.command === "bun" && call.args[0] === "install"
        ? { PI_OFFLINE: "1" }
        : call.command === "pi"
          ? { PI_PACKAGE_DIR: "" }
          : {},
      "installs, registry/release discovery and global update/version checks must stay independent"
    );
  }
  assert.ok(
    isDeepStrictEqual({ ...process.env }, environmentBefore),
    "updater must not mutate process.env"
  );
  const updateIndex = state.calls.findIndex(
    (call) => call.command === "pi" && call.args[0] === "update"
  );
  const candidateSmokeIndex = state.calls.findLastIndex(
    (call) => call.command === process.execPath && call.args[0] === localCli
  );
  assert.ok(
    updateIndex > candidateSmokeIndex,
    "global update must follow candidate compatibility checks and extension loading"
  );
});

test("checkout validation overrides hostile inherited roots in a real local child", () => {
  const environmentBefore = { ...process.env };
  const projectRoot = createFixture();
  const { runner, state } = createFakeRunner(projectRoot);
  runPiUpdate({
    projectRoot,
    globalPiExecutable: "pi",
    runCommand: runner,
    log: () => {},
    acquireLock: false,
  });
  const validationCall = state.calls.find(
    (call) => call.command === "bun" && call.args.join(" ") === "run test:pi-compat"
  );
  assert.ok(validationCall);
  const request = createChildRequest(`process.stdout.write(JSON.stringify({
  cwd: process.cwd(),
  PI_OFFLINE: process.env.PI_OFFLINE,
  PROJECT_ROOT: process.env.PROJECT_ROOT,
  PENNY_SKILLS_DIR: process.env.PENNY_SKILLS_DIR,
  inherited: process.env.CHECKOUT_ROOT_PROBE,
}));`);
  const inheritedEnvironment = Object.freeze({
    ...process.env,
    PI_OFFLINE: "0",
    PROJECT_ROOT: path.join(request.cwd, "wrong-project"),
    PENNY_SKILLS_DIR: path.join(request.cwd, "wrong-skills"),
    CHECKOUT_ROOT_PROBE: "preserved",
  });
  const extraEnvironment = Object.freeze({ ...validationCall.extraEnvironment });
  const cwd = path.join(projectRoot, "apps", "orchestration");
  const result = createCommandRunner(inheritedEnvironment)({ ...request, cwd, extraEnvironment });

  assert.deepEqual(JSON.parse(result.stdout), {
    cwd,
    PI_OFFLINE: "1",
    PROJECT_ROOT: projectRoot,
    PENNY_SKILLS_DIR: path.join(projectRoot, ".pi", "skills"),
    inherited: "preserved",
  });
  assert.ok(
    isDeepStrictEqual({ ...process.env }, environmentBefore),
    "updater must not mutate process.env"
  );
});

test("candidate failure restores exact project files and does not update global Pi", () => {
  const environmentBefore = { ...process.env };
  const projectRoot = createFixture();
  const originalFiles = snapshot(projectRoot);
  const { runner, state } = createFakeRunner(projectRoot, {
    failCandidateCommand: "typecheck:all",
  });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    (error) => {
      assert.equal(error.code, PI_UPDATE_ERROR_CODES.PENNY_TYPE_COMPATIBILITY_FAILED);
      assert.equal(error.phase, "typecheck");
      assert.match(error.message, /bun run typecheck:all/u);
      assert.match(error.message, /global Pi was not updated/u);
      return true;
    }
  );

  assert.equal(state.globalVersion, OLD_VERSION);
  for (const [file, content] of originalFiles) {
    assert.deepEqual(readFileSync(path.join(projectRoot, file)), content);
  }
  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), OLD_VERSION), true);
  assert.equal(
    state.calls.some((call) => call.command === "pi" && call.args[0] === "update"),
    false
  );
  const candidateInstallIndex = state.calls.findIndex(
    (call) => call.command === "bun" && call.args.join(" ") === "install"
  );
  const rollbackInstallIndex = state.calls.findLastIndex(
    (call) => call.command === "bun" && call.args.join(" ") === "install --frozen-lockfile"
  );
  const rollbackBuildIndex = state.calls.findLastIndex(
    (call) => call.command === "bun" && call.args.join(" ") === "run build:orchestration"
  );
  assert.ok(
    candidateInstallIndex < rollbackInstallIndex && rollbackInstallIndex < rollbackBuildIndex,
    "rollback must restore the frozen graph before rebuilding orchestration"
  );
  assert.deepEqual(state.calls[rollbackBuildIndex].extraEnvironment, {
    PI_PACKAGE_DIR: path.join(projectRoot, "node_modules", PI_PACKAGES[2]),
    PI_OFFLINE: "1",
    PROJECT_ROOT: projectRoot,
    PENNY_SKILLS_DIR: path.join(projectRoot, ".pi", "skills"),
  });
  assert.ok(
    isDeepStrictEqual({ ...process.env }, environmentBefore),
    "updater must not mutate process.env"
  );
});

for (const scenario of [
  {
    name: "candidate orchestration build failure",
    options: { failCandidateCommand: "build:orchestration" },
    code: PI_UPDATE_ERROR_CODES.PENNY_BUILD_FAILED,
    phase: "build:orchestration",
  },
  {
    name: "candidate architecture failure",
    options: { failCandidateCommand: "typescript:architecture" },
    code: PI_UPDATE_ERROR_CODES.PENNY_ARCHITECTURE_FAILED,
    phase: "typescript:architecture",
  },
  {
    name: "candidate runtime-test failure",
    options: { failCandidateCommand: "test:pi-compat" },
    code: PI_UPDATE_ERROR_CODES.PENNY_RUNTIME_COMPATIBILITY_FAILED,
    phase: "test:pi-compat",
  },
  {
    name: "candidate extension-load failure",
    options: { failCandidateExtensionLoad: true },
    code: PI_UPDATE_ERROR_CODES.PENNY_EXTENSION_LOAD_FAILED,
    phase: "extension_load_smoke",
  },
]) {
  test(`${scenario.name} restores exact project files and skips global update`, () => {
    const projectRoot = createFixture();
    const originalFiles = snapshot(projectRoot);
    const { runner, state } = createFakeRunner(projectRoot, scenario.options);

    assert.throws(
      () =>
        runPiUpdate({
          projectRoot,
          globalPiExecutable: "pi",
          runCommand: runner,
          log: () => {},
          acquireLock: false,
        }),
      (error) => {
        assert.equal(error.code, scenario.code);
        assert.equal(error.phase, scenario.phase);
        return true;
      }
    );

    for (const [file, content] of originalFiles) {
      assert.deepEqual(readFileSync(path.join(projectRoot, file)), content);
    }
    assert.equal(state.globalVersion, OLD_VERSION);
    assert.equal(
      state.calls.some((call) => call.command === "pi" && call.args[0] === "update"),
      false
    );
  });
}

test("a newer release appearing during validation restores local state before global update", () => {
  const projectRoot = createFixture();
  const { runner, state } = createFakeRunner(projectRoot, {
    latestVersionAfterValidation: "0.86.0",
  });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    /confirm the validated candidate is still the latest release/u
  );

  assert.equal(state.globalVersion, OLD_VERSION);
  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), OLD_VERSION), true);
  assert.equal(
    state.calls.some((call) => call.command === "pi" && call.args[0] === "update"),
    false
  );
});

test("global update failure restores local state when global Pi remains unchanged", () => {
  const projectRoot = createFixture();
  const { runner, state } = createFakeRunner(projectRoot, { failGlobalUpdate: true });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    /restored the previous project-local SDK/u
  );

  assert.equal(state.globalVersion, OLD_VERSION);
  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), OLD_VERSION), true);
  assert.equal(
    readFileSync(path.join(projectRoot, "bun.lock"), "utf8"),
    `lock:${OLD_VERSION}:${OLD_TYPEBOX_VERSION}\n`
  );
  assert.deepEqual(pinnedTypeboxVersions(projectRoot), [OLD_TYPEBOX_VERSION, OLD_TYPEBOX_VERSION]);
});

test("a late global updater error fails closed while retaining aligned candidate pins", () => {
  const projectRoot = createFixture();
  const { runner, state } = createFakeRunner(projectRoot, {
    failGlobalUpdateAfterMutation: true,
  });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    /updater returned an error/u
  );

  assert.equal(state.globalVersion, NEW_VERSION);
  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), NEW_VERSION), true);
});

test("an unexpected global version fails closed without claiming the candidate", () => {
  const projectRoot = createFixture();
  const unexpectedVersion = "0.86.0";
  const { runner, state } = createFakeRunner(projectRoot, {
    globalUpdatedVersion: unexpectedVersion,
  });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    /not validated candidate/u
  );

  assert.equal(state.globalVersion, unexpectedVersion);
  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), NEW_VERSION), true);
});

test("an unreadable global version after update fails closed and retains recovery state", () => {
  const projectRoot = createFixture();
  const { runner } = createFakeRunner(projectRoot, { failPostUpdateVersion: true });

  assert.throws(
    () =>
      runPiUpdate({
        projectRoot,
        globalPiExecutable: "pi",
        runCommand: runner,
        log: () => {},
        acquireLock: false,
      }),
    /installed version unreadable/u
  );

  assert.equal(pinsMatchVersion(readPinnedVersions(projectRoot), NEW_VERSION), true);
});

for (const unavailablePackage of ["@earendil-works/pi-tui", "typebox"]) {
  test(`missing coordinated ${unavailablePackage} release aborts before manifest mutation`, () => {
    const projectRoot = createFixture();
    const originalManifest = readFileSync(path.join(projectRoot, "package.json"));
    const { runner, state } = createFakeRunner(projectRoot, { unavailablePackage });

    assert.throws(
      () =>
        runPiUpdate({
          projectRoot,
          globalPiExecutable: "pi",
          runCommand: runner,
          log: () => {},
          acquireLock: false,
        }),
      (error) => {
        assert.equal(error.code, PI_UPDATE_ERROR_CODES.CANDIDATE_RELEASE_UNAVAILABLE);
        assert.equal(error.phase, "candidate_release_metadata");
        assert.match(formatPiUpdateFailure(error), /package unavailable/u);
        return true;
      }
    );

    assert.equal(state.globalVersion, OLD_VERSION);
    assert.deepEqual(readFileSync(path.join(projectRoot, "package.json")), originalManifest);
  });
}
