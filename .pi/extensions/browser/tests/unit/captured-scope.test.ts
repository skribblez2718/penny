import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserManager } from "../../browser.js";
import { loadConfig } from "../../config.js";

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "browser-captured-scope-"));
  writeFileSync(join(root, ".env"), "");
  vi.stubEnv("HOME", root);
  for (const key of [...Object.keys(LEGACY_BROWSER_KEYS), ...Object.values(LEGACY_BROWSER_KEYS)])
    vi.stubEnv(key, undefined);
});
afterEach(async () => {
  await BrowserManager.resetForTesting();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("captured ordinary browser callbacks", () => {
  it("isolates proxy overrides across awaits, retires only the exact handle, and reclaims its override", async () => {
    const config = {
      ...loadConfig(root),
      networkAllowlist: [],
      proxy: { server: "http://configured.invalid:8080" },
    };
    const manager = BrowserManager.getBrowser(config);
    const left = manager.captureCurrentScope("left");
    const right = manager.captureCurrentScope("right");
    await manager.runInCapturedScope(left, async () => {
      BrowserManager.setProxyOverride({ server: "http://left.invalid:8080" });
      await Promise.resolve();
      expect(BrowserManager.getEffectiveProxy(config)).toEqual({
        server: "http://left.invalid:8080",
      });
    });
    await manager.runInCapturedScope(right, async () => {
      expect(BrowserManager.getEffectiveProxy(config)).toEqual(config.proxy);
      BrowserManager.setProxyOverride(null);
      await Promise.resolve();
      expect(BrowserManager.getEffectiveProxy(config)).toBeUndefined();
    });
    expect(
      manager.runInCapturedScope(left, () => BrowserManager.getEffectiveProxy(config))
    ).toEqual({ server: "http://left.invalid:8080" });
    expect(BrowserManager.getEffectiveProxy(config)).toEqual(config.proxy);
    await manager.cleanupCapturedScope(left);
    expect(() =>
      manager.runInCapturedScope(left, () => BrowserManager.setProxyOverride(null))
    ).toThrow("Captured browser scope is retired");
    expect(
      manager.runInCapturedScope(right, () => BrowserManager.getEffectiveProxy(config))
    ).toBeUndefined();
    const fresh = manager.captureCurrentScope("left");
    expect(
      manager.runInCapturedScope(fresh, () => BrowserManager.getEffectiveProxy(config))
    ).toEqual(config.proxy);
    await manager.cleanupCapturedScope(right);
    await manager.cleanupCapturedScope(fresh);
  });
});
