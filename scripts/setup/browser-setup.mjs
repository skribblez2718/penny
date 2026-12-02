#!/usr/bin/env node

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import console from "node:console";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { arch, platform } from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");

/** Parse only the two os-release identifiers needed here; never execute the file. */
export function parseOsRelease(text) {
  const values = {};
  for (const line of text.split("\n")) {
    const match = /^(ID|VERSION_ID)=(?:"([^"\n]*)"|'([^'\n]*)'|([^\s"']+))$/.exec(line);
    if (match) values[match[1]] = match[2] ?? match[3] ?? match[4];
  }
  return { id: values.ID ?? "", version: values.VERSION_ID ?? "" };
}

/** One tested exception to native detection, not a rolling Ubuntu compatibility rule. */
export function provisioningOverride(host, playwrightVersion, explicitOverride) {
  if (explicitOverride) return explicitOverride;
  if (
    host.platform === "linux" &&
    ["arm64", "x64"].includes(host.arch) &&
    host.id === "ubuntu" &&
    host.version === "26.04" &&
    playwrightVersion === "1.60.0"
  ) {
    return `ubuntu24.04-${host.arch}`;
  }
  return undefined;
}

function installedPlaywright() {
  const require = createRequire(path.join(PROJECT_ROOT, ".pi/extensions/browser/package.json"));
  let manifestPath;
  try {
    manifestPath = require.resolve("playwright/package.json");
  } catch {
    throw new Error(
      "Browser workspace Playwright is missing. Run the frozen JavaScript install first."
    );
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (typeof manifest.version !== "string" || manifest.bin?.playwright !== "cli.js") {
    throw new Error("Unexpected installed Playwright package metadata; provisioning refused.");
  }
  return {
    require,
    version: manifest.version,
    cli: path.join(path.dirname(manifestPath), "cli.js"),
  };
}

/** Explicit synthetic check: no retained profile, remote page, or host-package installation. */
export async function smokeCheck(chromium) {
  const browser = await chromium.launch({ headless: true, timeout: 15_000 });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(5_000);
    await page.setContent(
      "<!doctype html><title>Penny browser check</title><h1>Browser ready</h1>"
    );
    assert.equal(await page.title(), "Penny browser check");
    assert.equal(await page.locator("h1").innerText(), "Browser ready");
    return browser.version();
  } finally {
    await browser.close();
  }
}

async function main(args) {
  if (
    args.length > 1 ||
    (args.length === 1 && !["--dry-run", "--check", "--help", "-h"].includes(args[0]))
  ) {
    throw new Error("Usage: init-external-tools.sh [--dry-run|--check|--help]");
  }
  if (args[0] === "--help" || args[0] === "-h") {
    console.log("Usage: init-external-tools.sh [--dry-run|--check|--help]");
    console.log(
      "Default: install lockfile-matched Chromium. --check: launch a disposable headless smoke check."
    );
    console.log("Never installs OS libraries or dynamically fetches an npm package.");
    return;
  }
  const installed = installedPlaywright();
  if (args[0] === "--check") {
    const version = await smokeCheck(installed.require("playwright").chromium);
    console.log(
      `Disposable headless Chromium check passed (${platform()}/${arch()}, browser ${version}).`
    );
    console.log("This does not qualify the Penny extension, headed mode, or persistent profiles.");
    return;
  }
  const os = platform() === "linux" ? parseOsRelease(readFileSync("/etc/os-release", "utf8")) : {};
  const override = provisioningOverride(
    { platform: platform(), arch: arch(), ...os },
    installed.version,
    process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE
  );
  const env = { ...process.env };
  if (override) {
    env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE = override;
    console.warn(
      `Browser provisioning platform override: ${override} (Playwright ${installed.version}).`
    );
    console.warn(
      "An override is not upstream OS qualification; run make check-browser after installation."
    );
  }
  console.log(
    `Repository-local Playwright ${installed.version}: ${installed.cli} install chromium`
  );
  if (args[0] === "--dry-run") {
    console.log("Dry run: no browser download or launch performed.");
    return;
  }
  const child = spawnSync(process.execPath, [installed.cli, "install", "chromium"], {
    env,
    stdio: "inherit",
  });
  if (child.error) throw child.error;
  if (child.status !== 0) {
    console.error("Browser installation failed; no runtime verification was performed.");
    process.exitCode = child.status ?? 1;
    return;
  }
  console.log(
    "Chromium provisioning completed; runtime verification has NOT RUN. Use make check-browser."
  );
  console.log("System browser libraries are never installed automatically.");
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`ERROR: ${error instanceof Error ? error.message : "Browser setup failed"}`);
    process.exitCode = 1;
  });
}
