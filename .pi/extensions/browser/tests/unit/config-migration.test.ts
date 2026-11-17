import * as fs from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig, getConfig, browserConfigOrigin } from "../../config.js";
import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import { componentLevelVariable, createLogger } from "../../../../lib/logger/logger.js";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});
vi.mock("../../../../lib/logger/logger.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../lib/logger/logger.js")>();
  return {
    ...actual,
    createLogger: (name: string, transport?: (line: string) => void) =>
      actual.createLogger(name, transport ?? (() => {})),
  };
});

// Independent specification oracle: no prefix rejection or upstream-variable stripping.
const legacyPairs = [
  ["PLAYWRIGHT_HEADLESS", "BROWSER_HEADLESS"],
  ["PLAYWRIGHT_TIMEOUT", "BROWSER_TIMEOUT"],
  ["PLAYWRIGHT_BROWSER_PATH", "BROWSER_EXECUTABLE_PATH"],
  ["PLAYWRIGHT_NETWORK_ALLOWLIST", "BROWSER_NETWORK_ALLOWLIST"],
  ["PLAYWRIGHT_DOWNLOAD_DIR", "BROWSER_DOWNLOAD_DIR"],
  ["PLAYWRIGHT_OUTPUT_DIR", "BROWSER_OUTPUT_DIR"],
  ["PLAYWRIGHT_ENABLE_VISION", "BROWSER_ENABLE_VISION"],
  ["PLAYWRIGHT_ENABLE_DEVTOOLS", "BROWSER_ENABLE_DEVTOOLS"],
  ["PLAYWRIGHT_ENABLE_NETWORK", "BROWSER_ENABLE_NETWORK"],
  ["PLAYWRIGHT_ENABLE_STORAGE", "BROWSER_ENABLE_STORAGE"],
  ["PLAYWRIGHT_ALLOW_UNSAFE", "BROWSER_ALLOW_UNSAFE"],
  ["PLAYWRIGHT_PROXY_SERVER", "BROWSER_PROXY_SERVER"],
  ["PLAYWRIGHT_PROXY_USERNAME", "BROWSER_PROXY_USERNAME"],
  ["PLAYWRIGHT_PROXY_PASSWORD", "BROWSER_PROXY_PASSWORD"],
  ["PLAYWRIGHT_PROXY_BYPASS", "BROWSER_PROXY_BYPASS"],
  ["PLAYWRIGHT_IGNORE_HTTPS_ERRORS", "BROWSER_IGNORE_HTTPS_ERRORS"],
  ["PENNY_PLAYWRIGHT_BROWSER_TESTS", "PENNY_BROWSER_TESTS"],
  ["PENNY_PLAYWRIGHT_LOCAL_EXIT_TESTS", "PENNY_BROWSER_LOCAL_EXIT_TESTS"],
  ["PI_LOG_LEVEL_PLAYWRIGHT", "PI_LOG_LEVEL_BROWSER"],
  ["PI_LOG_LEVEL_PLAYWRIGHT_CONFIG", "PI_LOG_LEVEL_BROWSER_CONFIG"],
  ["PI_LOG_LEVEL_PLAYWRIGHT_BROWSER", "PI_LOG_LEVEL_BROWSER_BROWSER"],
] as const;
let root = "";
let cwd = "";
let home = "";
beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), "browser-config-migration-"));
  cwd = join(root, "cwd");
  home = join(root, "home");
  fs.mkdirSync(cwd);
  fs.mkdirSync(join(home, ".pi"), { recursive: true });
  vi.stubEnv("HOME", home);
  // Check isolation before evaluating any fallback selection.
  expect(homedir()).toBe(home);
  vi.spyOn(process, "cwd").mockReturnValue(cwd);
  for (const [oldKey, newKey] of legacyPairs) {
    vi.stubEnv(oldKey, undefined);
    vi.stubEnv(newKey, undefined);
  }
  vi.stubEnv("PI_LOG_LEVEL", "CRITICAL");
  vi.stubEnv("PI_LOG_FORMAT", "json");
  vi.stubEnv("BROWSER_BROWSER_PATH", undefined);
  vi.clearAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});
function fallback(content: string): void {
  fs.writeFileSync(join(cwd, ".env"), content);
}
function expectRefusal(oldKey: string, replacement: string): void {
  let caught: unknown;
  try {
    loadConfig(cwd);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  if (!(caught instanceof Error)) throw new Error("Configuration did not refuse");
  expect(caught.message).toContain(`${oldKey} -> ${replacement}`);
  expect(caught.message).not.toContain("SYNTHETIC_SECRET");
  expect(caught.message).not.toContain(root);
}

describe("Browser configuration migration", () => {
  it("uses exactly the 21 specified legacy keys", () => {
    expect(Object.entries(LEGACY_BROWSER_KEYS)).toEqual(legacyPairs);
  });
  for (const [oldKey, replacement] of legacyPairs) {
    for (const value of ["", "0", "SYNTHETIC_SECRET"]) {
      it(`refuses process presence of ${oldKey} (${value === "" ? "empty" : "defined"})`, () => {
        vi.stubEnv(oldKey, value);
        expectRefusal(oldKey, replacement);
      });
      it(`refuses selected fallback presence of ${oldKey} (${value === "" ? "empty" : "defined"})`, () => {
        fallback(`  ${oldKey} = '${value}'\n`);
        expectRefusal(oldKey, replacement);
      });
    }
    for (const equal of [true, false]) {
      it(`refuses ${equal ? "equal" : "conflicting"} dual process keys ${oldKey}`, () => {
        vi.stubEnv(oldKey, "SYNTHETIC_SECRET");
        vi.stubEnv(replacement, equal ? "SYNTHETIC_SECRET" : "");
        expectRefusal(oldKey, replacement);
      });
      it(`refuses shadowed/dual/repeated fallback ${oldKey}`, () => {
        vi.stubEnv(replacement, "");
        vi.stubEnv(oldKey, "");
        fallback(
          `${oldKey}=SYNTHETIC_SECRET\n${replacement}=${equal ? "SYNTHETIC_SECRET" : ""}\n${oldKey}=\n`
        );
        expectRefusal(oldKey, replacement);
        // A process legacy key must not be needed to detect a shadowed fallback key.
        vi.stubEnv(oldKey, undefined);
        expectRefusal(oldKey, replacement);
      });
    }
  }
  it("reads the selected fallback once; never opens the alternative", () => {
    fallback("BROWSER_HEADLESS=1\n");
    fs.mkdirSync(join(home, ".pi", ".env")); // unreadable if selected
    expect(loadConfig(cwd).headless).toBe(true);
    expect(vi.mocked(fs.readFileSync).mock.calls.map(([file]) => file)).toEqual([
      join(cwd, ".env"),
    ]);
    expect(browserConfigOrigin(cwd)).toEqual({
      cwd: fs.realpathSync(cwd),
      envFile: fs.realpathSync(join(cwd, ".env")),
    });
  });
  it("refuses unreadable selected fallback without trying the home file or leaking its path", () => {
    fs.mkdirSync(join(cwd, ".env"));
    fs.writeFileSync(join(home, ".pi", ".env"), "BROWSER_HEADLESS=1\n");
    expect(() => loadConfig(cwd)).toThrow(
      "BROWSER_CONFIGURATION_UNREADABLE: Selected fallback could not be read."
    );
    expect(vi.mocked(fs.readFileSync).mock.calls.map(([file]) => file)).toEqual([
      join(cwd, ".env"),
    ]);
  });
  it("selects home only in the absence of the cwd fallback", () => {
    fs.writeFileSync(join(home, ".pi", ".env"), "BROWSER_HEADLESS=1\n");
    expect(loadConfig(cwd).headless).toBe(true);
    fallback("");
    expect(loadConfig(cwd).headless).toBe(false);
  });
  it("detects legacy keys in selected home content too", () => {
    fs.writeFileSync(join(home, ".pi", ".env"), "PLAYWRIGHT_TIMEOUT=\n");
    expectRefusal("PLAYWRIGHT_TIMEOUT", "BROWSER_TIMEOUT");
  });
  it("retains assignment grammar, quotes, first equals, duplicates, process empty and no interpolation", () => {
    fallback(
      `# PLAYWRIGHT_HEADLESS=1\n"PLAYWRIGHT_TIMEOUT=old example"\nexport PLAYWRIGHT_HEADLESS=1\nBROWSER_TIMEOUT=4\n BROWSER_TIMEOUT = '12trailing'\nBROWSER_HEADLESS=1\nBROWSER_EXECUTABLE_PATH="a=b"\nBROWSER_PROXY_SERVER=  proxy \nBROWSER_PROXY_PASSWORD='x=y'\nBROWSER_OUTPUT_DIR=\${HOME}/literal\n`
    );
    vi.stubEnv("BROWSER_HEADLESS", "");
    const config = loadConfig(cwd);
    expect(config.timeout).toBe(12);
    expect(config.headless).toBe(false);
    expect(config.browserPath).toBe("a=b");
    expect(config.proxy).toEqual({ server: "proxy", password: "x=y" });
    expect(config.outputDir).toBe(resolve("${HOME}/literal"));
  });
  it("maps all sixteen fields without adding validation", () => {
    fallback(
      `BROWSER_HEADLESS=TRUE\nBROWSER_TIMEOUT=-7tail\nBROWSER_EXECUTABLE_PATH=/synthetic/chromium\nBROWSER_NETWORK_ALLOWLIST=EXAMPLE.com\nBROWSER_DOWNLOAD_DIR=/synthetic/downloads\nBROWSER_OUTPUT_DIR=/synthetic/output\nBROWSER_ENABLE_VISION=1\nBROWSER_ENABLE_DEVTOOLS=true\nBROWSER_ENABLE_NETWORK=TrUe\nBROWSER_ENABLE_STORAGE=1\nBROWSER_ALLOW_UNSAFE=1\nBROWSER_IGNORE_HTTPS_ERRORS=1\nBROWSER_PROXY_SERVER= proxy \nBROWSER_PROXY_USERNAME= user \nBROWSER_PROXY_PASSWORD= pass \nBROWSER_PROXY_BYPASS= localhost \n`
    );
    expect(loadConfig(cwd)).toEqual({
      headless: true,
      timeout: -7,
      browserPath: "/synthetic/chromium",
      networkAllowlist: ["example.com"],
      downloadDir: "/synthetic/downloads",
      outputDir: "/synthetic/output",
      enableVision: true,
      enableDevtools: true,
      enableNetwork: true,
      enableStorage: true,
      allowUnsafe: true,
      ignoreHTTPSErrors: true,
      proxy: { server: "proxy", username: "user", password: "pass", bypass: "localhost" },
    });
  });
  for (const value of ["true", "TRUE", "1", "0", "yes", " true ", ""]) {
    it(`retains boolean parsing for ${JSON.stringify(value)}`, () => {
      vi.stubEnv("BROWSER_HEADLESS", value);
      expect(loadConfig(cwd).headless).toBe(value.toLowerCase() === "true" || value === "1");
    });
  }
  it("retains parseInt NaN/zero, optional proxy fields, explicit paths and upstream variables", () => {
    vi.stubEnv("PLAYWRIGHT_BROWSERS_PATH", "/synthetic/upstream-cache");
    vi.stubEnv("BROWSER_TIMEOUT", "invalid");
    vi.stubEnv("BROWSER_PROXY_PASSWORD", "unused");
    vi.stubEnv("BROWSER_OUTPUT_DIR", "/tmp/playwright-output");
    vi.stubEnv("BROWSER_BROWSER_PATH", "/not-an-alias");
    const config = loadConfig(cwd);
    expect(config.timeout).toBeNaN();
    expect(config.proxy).toBeUndefined();
    expect(config.browserPath).toBeUndefined();
    expect(config.outputDir).toBe("/tmp/playwright-output");
    vi.stubEnv("BROWSER_TIMEOUT", "0");
    expect(loadConfig(cwd).timeout).toBe(0);
    expect(process.env.PLAYWRIGHT_BROWSERS_PATH).toBe("/synthetic/upstream-cache");
  });
  it("retains successful frozen snapshots and explicit refresh vs cached get", () => {
    const first = loadConfig(cwd);
    expect(Object.isFrozen(first)).toBe(true);
    expect(first.outputDir).toBe("/tmp/penny-browser-output");
    expect(first.downloadDir).toBe("/tmp/penny-browser-downloads");
    fallback("BROWSER_HEADLESS=1\n");
    expect(getConfig()).toBe(first);
    const second = loadConfig(cwd);
    expect(second).not.toBe(first);
    expect(second.headless).toBe(true);
    fallback("PLAYWRIGHT_HEADLESS=\n");
    expect(() => loadConfig(cwd)).toThrow("BROWSER_LEGACY_CONFIGURATION");
    expect(getConfig()).toBe(second); // getter is a snapshot, not re-admission
  });
  it("keeps logger normalization, overrides, first-message cache and unrelated logger use", () => {
    for (const [component, key] of [
      ["browser", "PI_LOG_LEVEL_BROWSER"],
      ["browser:config", "PI_LOG_LEVEL_BROWSER_CONFIG"],
      ["browser:browser", "PI_LOG_LEVEL_BROWSER_BROWSER"],
    ]) {
      if (component === undefined || key === undefined) throw new Error("missing logger oracle");
      expect(componentLevelVariable(component)).toBe(key);
      vi.stubEnv(key, "INFO");
      const lines: string[] = [];
      const logger = createLogger(component, (line) => lines.push(line));
      logger.info("first");
      vi.stubEnv(key, "CRITICAL");
      logger.info("cached");
      expect(lines).toHaveLength(2);
    }
    vi.stubEnv("PI_LOG_LEVEL_PLAYWRIGHT", "SYNTHETIC_SECRET");
    const lines: string[] = [];
    createLogger("unrelated", (line) => lines.push(line)).critical("still usable");
    expect(lines).toHaveLength(1);
    expectRefusal("PI_LOG_LEVEL_PLAYWRIGHT", "PI_LOG_LEVEL_BROWSER");
  });
});
