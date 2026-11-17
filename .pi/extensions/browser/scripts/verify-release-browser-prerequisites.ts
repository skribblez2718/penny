import { accessSync, constants } from "node:fs";

import { chromium } from "playwright";

import { browserTestsEnabled } from "../test-gates.js";
import { loadConfig } from "../config.js";

function fail(message: string): never {
  process.stderr.write(`Browser release browser prerequisite failed: ${message}\n`);
  process.exit(1);
}

function verifyReleaseBrowserPrerequisites(): void {
  if (!browserTestsEnabled(process.env)) {
    fail("set PENNY_BROWSER_TESTS=1 to authorize local Chromium execution");
  }

  const config = loadConfig(process.cwd());
  const browserPath = config.browserPath ?? chromium.executablePath();
  try {
    accessSync(browserPath, constants.R_OK | constants.X_OK);
  } catch {
    fail(`Chromium executable is missing or not executable at ${browserPath}`);
  }

  process.stdout.write(`Browser release browser prerequisites verified: ${browserPath}\n`);
}

verifyReleaseBrowserPrerequisites();
