/**
 * Browser Extension — Unit Tests
 *
 * Tests config parsing, TypeBox schema validation, and tool definitions.
 * No browser needed — pure Node.js.
 */

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { loadConfig, getConfig, isUnsafeTool } from "../../config.js";
import type { SnapshotNode } from "../../types.js";

vi.mock("../../../../lib/logger/logger.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../lib/logger/logger.js")>();
  return { ...actual, createLogger: (name: string) => actual.createLogger(name, () => {}) };
});

// ============================================================================
// Config Tests
// ============================================================================

describe("Config", () => {
  const savedEnv: Record<string, string | undefined> = {};
  let root = "";
  let cwd = "";

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "browser-config-test-"));
    cwd = join(root, "cwd");
    mkdirSync(cwd);
    writeFileSync(join(cwd, ".env"), "");
    vi.stubEnv("HOME", join(root, "home"));
    const vars = [
      ...Object.keys(LEGACY_BROWSER_KEYS),
      "BROWSER_HEADLESS",
      "BROWSER_TIMEOUT",
      "BROWSER_EXECUTABLE_PATH",
      "BROWSER_NETWORK_ALLOWLIST",
      "BROWSER_DOWNLOAD_DIR",
      "BROWSER_OUTPUT_DIR",
      "BROWSER_ENABLE_VISION",
      "BROWSER_ENABLE_DEVTOOLS",
      "BROWSER_ENABLE_NETWORK",
      "BROWSER_ENABLE_STORAGE",
      "BROWSER_ALLOW_UNSAFE",
      "BROWSER_PROXY_SERVER",
      "BROWSER_PROXY_USERNAME",
      "BROWSER_PROXY_PASSWORD",
      "BROWSER_PROXY_BYPASS",
      "BROWSER_IGNORE_HTTPS_ERRORS",
    ];
    for (const v of vars) {
      savedEnv[v] = process.env[v];
      delete process.env[v];
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  describe("loadConfig", () => {
    it("should return defaults when no env vars set", () => {
      const config = loadConfig(cwd);
      expect(config.headless).toBe(false);
      expect(config.timeout).toBe(30000);
      expect(config.enableVision).toBe(false);
      expect(config.enableDevtools).toBe(false);
      expect(config.enableNetwork).toBe(false);
      expect(config.enableStorage).toBe(false);
      expect(config.allowUnsafe).toBe(false);
    });

    it("should parse boolean env vars correctly", () => {
      process.env.BROWSER_HEADLESS = "true";
      process.env.BROWSER_ENABLE_VISION = "1";
      process.env.BROWSER_ALLOW_UNSAFE = "TRUE";
      const config = loadConfig(cwd);
      expect(config.headless).toBe(true);
      expect(config.enableVision).toBe(true);
      expect(config.allowUnsafe).toBe(true);
    });

    it("should parse numeric env vars", () => {
      process.env.BROWSER_TIMEOUT = "60000";
      const config = loadConfig(cwd);
      expect(config.timeout).toBe(60000);
    });

    it("should parse, canonicalize, and freeze a comma-separated allowlist", () => {
      process.env.BROWSER_NETWORK_ALLOWLIST = "api.example.com,HTTPS://Trusted.ORG,*.trusted.org";
      const config = loadConfig(cwd);
      expect(config.networkAllowlist).toEqual([
        "*.trusted.org",
        "api.example.com",
        "https://trusted.org:443",
      ]);
      expect(Object.isFrozen(config.networkAllowlist)).toBe(true);
    });

    it("should fail closed on malformed allowlist configuration", () => {
      process.env.BROWSER_NETWORK_ALLOWLIST = "https://example.com/private";
      expect(() => loadConfig(cwd)).toThrow(/BROWSER_NETWORK_ALLOWLIST entry 1/);
    });

    it("should resolve download and output dirs", () => {
      process.env.BROWSER_DOWNLOAD_DIR = "/custom/downloads";
      process.env.BROWSER_OUTPUT_DIR = "/custom/output";
      const config = loadConfig(cwd);
      expect(config.downloadDir).toBe("/custom/downloads");
      expect(config.outputDir).toBe("/custom/output");
    });

    it("should handle browser path", () => {
      process.env.BROWSER_EXECUTABLE_PATH = "/usr/bin/chromium";
      const config = loadConfig(cwd);
      expect(config.browserPath).toBe("/usr/bin/chromium");
    });

    it("should not set browserPath when empty", () => {
      const config = loadConfig(cwd);
      expect(config.browserPath).toBeUndefined();
    });

    it("should not set proxy when BROWSER_PROXY_SERVER is unset", () => {
      const config = loadConfig(cwd);
      expect(config.proxy).toBeUndefined();
    });

    it("should not set proxy when BROWSER_PROXY_SERVER is empty string", () => {
      process.env.BROWSER_PROXY_SERVER = "   ";
      const config = loadConfig(cwd);
      expect(config.proxy).toBeUndefined();
    });

    it("should parse proxy server alone", () => {
      process.env.BROWSER_PROXY_SERVER = "http://127.0.0.1:8080";
      const config = loadConfig(cwd);
      expect(config.proxy).toBeDefined();
      const proxy = config.proxy;
      if (proxy === undefined) throw new Error("proxy config was not created");
      expect(proxy.server).toBe("http://127.0.0.1:8080");
      expect(proxy.username).toBeUndefined();
      expect(proxy.password).toBeUndefined();
      expect(proxy.bypass).toBeUndefined();
    });

    it("should parse full proxy config with auth and bypass", () => {
      process.env.BROWSER_PROXY_SERVER = "http://proxy.corp:3128";
      process.env.BROWSER_PROXY_USERNAME = "alice";
      process.env.BROWSER_PROXY_PASSWORD = "secret";
      process.env.BROWSER_PROXY_BYPASS = "localhost,127.0.0.1,*.internal";
      const config = loadConfig(cwd);
      expect(config.proxy).toEqual({
        server: "http://proxy.corp:3128",
        username: "alice",
        password: "secret",
        bypass: "localhost,127.0.0.1,*.internal",
      });
    });

    it("should support socks5 proxies", () => {
      process.env.BROWSER_PROXY_SERVER = "socks5://tor-proxy:9050";
      const config = loadConfig(cwd);
      const proxy = config.proxy;
      if (proxy === undefined) throw new Error("SOCKS proxy config was not created");
      expect(proxy.server).toBe("socks5://tor-proxy:9050");
    });

    it("should freeze proxy config to prevent mutation", () => {
      process.env.BROWSER_PROXY_SERVER = "http://127.0.0.1:8080";
      const config = loadConfig(cwd);
      expect(Object.isFrozen(config.proxy)).toBe(true);
    });

    it("should default ignoreHTTPSErrors to false", () => {
      const config = loadConfig(cwd);
      expect(config.ignoreHTTPSErrors).toBe(false);
    });

    it("should parse BROWSER_IGNORE_HTTPS_ERRORS=1", () => {
      process.env.BROWSER_IGNORE_HTTPS_ERRORS = "1";
      const config = loadConfig(cwd);
      expect(config.ignoreHTTPSErrors).toBe(true);
    });
  });

  describe("getConfig", () => {
    it("should return the same frozen object after loadConfig", () => {
      const config1 = loadConfig(cwd);
      const config2 = getConfig();
      expect(config1).toBe(config2);
    });
  });

  describe("isUnsafeTool", () => {
    it("identifies unsafe tool", () => {
      expect(isUnsafeTool("browser_run_code_unsafe")).toBe(true);
      expect(isUnsafeTool("browser_navigate")).toBe(false);
    });
  });
});

// ============================================================================
// Snapshot Helper Tests
// ============================================================================

describe("Snapshot Helpers", () => {
  function countNodes(node: SnapshotNode | null | undefined): number {
    if (!node) return 0;
    let count = 1;
    if (node.children) {
      for (const child of node.children) count += countNodes(child);
    }
    return count;
  }

  it("counts tree nodes", () => {
    const tree = {
      role: "body",
      children: [{ role: "div", children: [{ role: "h1" }, { role: "p" }] }, { role: "footer" }],
    };
    expect(countNodes(tree)).toBe(5);
  });

  it("handles null/undefined", () => {
    expect(countNodes(null)).toBe(0);
    expect(countNodes(undefined)).toBe(0);
  });

  it("handles leaf nodes", () => {
    expect(countNodes({ role: "leaf" })).toBe(1);
  });
});

// ============================================================================
// Error Formatting Tests
// ============================================================================

describe("Tool Error Handling", () => {
  it("should detect non-serializable JS results", () => {
    const resultType = typeof (() => {});
    expect(resultType).toBe("function");
    const isSerializable = resultType !== "function" && resultType !== "undefined";
    expect(isSerializable).toBe(false);
  });

  it("should detect serializable JS results", () => {
    expect(typeof "hello").not.toBe("function");
    expect(typeof 42).not.toBe("function");
    expect(typeof { a: 1 }).not.toBe("function");
    expect(typeof [1, 2, 3]).not.toBe("function");
  });
});
