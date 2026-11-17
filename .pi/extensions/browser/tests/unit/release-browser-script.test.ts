import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PREREQUISITE_SCRIPT = path.join(
  PACKAGE_ROOT,
  "scripts",
  "verify-release-browser-prerequisites.ts"
);

let root = "";
let environment: NodeJS.ProcessEnv = {};
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "browser-release-prerequisite-"));
  writeFileSync(path.join(root, ".env"), "");
  environment = { ...process.env, HOME: root };
  for (const name of [...Object.keys(LEGACY_BROWSER_KEYS), ...Object.values(LEGACY_BROWSER_KEYS)])
    delete environment[name];
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
describe("release browser test prerequisites", () => {
  it("fails clearly when local browser authorization is absent", () => {
    const result = spawnSync("bun", ["run", PREREQUISITE_SCRIPT], {
      cwd: root,
      encoding: "utf8",
      env: { ...environment, PENNY_BROWSER_TESTS: "0" },
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("set PENNY_BROWSER_TESTS=1");
  });

  it("fails clearly when the configured Chromium executable is missing", () => {
    const result = spawnSync("bun", ["run", PREREQUISITE_SCRIPT], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...environment,
        PENNY_BROWSER_TESTS: "1",
        BROWSER_EXECUTABLE_PATH: "/definitely/missing/penny-chromium",
      },
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Chromium executable is missing or not executable");
  });
});

describe("legacy release-entry refusal", () => {
  for (const value of ["", "0", "1"]) {
    it("fails explicitly for legacy presence even with the new release gate", () => {
      const result = spawnSync("bun", ["run", PREREQUISITE_SCRIPT], {
        cwd: root,
        encoding: "utf8",
        env: { ...environment, PENNY_PLAYWRIGHT_BROWSER_TESTS: value, PENNY_BROWSER_TESTS: "1" },
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("PENNY_PLAYWRIGHT_BROWSER_TESTS -> PENNY_BROWSER_TESTS");
    });
  }
});
