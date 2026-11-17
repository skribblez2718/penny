import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import browserExtension from "../../index.js";
import { createTestExtensionApi } from "../../../../lib/tests/pi-test-host.js";
import { isRecord, requireFunction } from "../../../../lib/tests/test-narrowers.js";
import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import { requestBrowserDispatcher } from "../../../../../apps/orchestration/dist/browser-dispatcher.js";
import { BrowserManager } from "../../browser.js";

type SessionStartHandler = (
  event: unknown,
  context: { cwd: string; sessionManager?: { getSessionId?: () => string } }
) => Promise<void>;

class FakePi {
  readonly registeredTools: string[] = [];
  readonly callbacks = new Map<string, (...args: unknown[]) => unknown>();
  readonly handlers = new Map<string, SessionStartHandler>();
  activeTools: string[] = [];

  registerTool(definition: { name: string }): void {
    this.registeredTools.push(definition.name);
  }

  on(event: string, handler: SessionStartHandler): void {
    this.handlers.set(event, handler);
  }

  getActiveTools(): string[] {
    return this.activeTools;
  }

  setActiveTools(names: string[]): void {
    this.activeTools = names;
  }
}

function extensionApi(fake: FakePi) {
  return createTestExtensionApi({
    onRegisterTool(tool) {
      if (!isRecord(tool) || typeof tool.name !== "string") {
        throw new Error("Browser registered an invalid tool fixture");
      }
      fake.registerTool({ name: tool.name });
      fake.callbacks.set(tool.name, requireFunction(tool.execute, "missing tool callback"));
    },
    onEvent(event, handler) {
      const registered = requireFunction(handler, `Browser registered an invalid ${event} handler`);
      fake.on(event, async (eventValue, context) => {
        await registered(eventValue, context);
      });
    },
    getActiveTools: () => fake.getActiveTools(),
    onSetActiveTools: (names) => fake.setActiveTools(names),
  });
}

vi.mock("../../../../lib/logger/logger.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../lib/logger/logger.js")>();
  return { ...actual, createLogger: (name: string) => actual.createLogger(name, () => {}) };
});
const CONFIG_ENVIRONMENT_NAMES = [
  ...Object.keys(LEGACY_BROWSER_KEYS),
  ...Object.values(LEGACY_BROWSER_KEYS),
  "PENNY_RUNTIME_ROLE",
];

const originalEnvironment = new Map(
  CONFIG_ENVIRONMENT_NAMES.map((name) => [name, process.env[name]])
);
const temporaryRoots: string[] = [];
let factoryRoot = "";
beforeEach(() => {
  factoryRoot = mkdtempSync(path.join(tmpdir(), "browser-factory-test-"));
  temporaryRoots.push(factoryRoot);
  writeFileSync(path.join(factoryRoot, ".env"), "");
  vi.spyOn(process, "cwd").mockReturnValue(factoryRoot);
  vi.stubEnv("HOME", factoryRoot);
  for (const name of CONFIG_ENVIRONMENT_NAMES) delete process.env[name];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const name of CONFIG_ENVIRONMENT_NAMES) {
    const original = originalEnvironment.get(name);
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  }
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  BrowserManager.reset();
});

describe("Browser extension session startup", () => {
  it("reloads the session config without mutating a frozen config snapshot", async () => {
    delete process.env.BROWSER_ENABLE_NETWORK;
    delete process.env.PENNY_RUNTIME_ROLE;
    const sessionRoot = mkdtempSync(path.join(tmpdir(), "penny-browser-session-"));
    temporaryRoots.push(sessionRoot);
    writeFileSync(path.join(sessionRoot, ".env"), "BROWSER_ENABLE_NETWORK=1\n");

    const pi = new FakePi();
    browserExtension(extensionApi(pi));
    pi.activeTools = [...pi.registeredTools];

    const sessionStart = pi.handlers.get("session_start");
    if (sessionStart === undefined) throw new Error("session_start handler was not registered");

    await expect(
      sessionStart(
        {},
        { cwd: sessionRoot, sessionManager: { getSessionId: () => "synthetic-session" } }
      )
    ).resolves.toBeUndefined();
    expect(pi.activeTools).toContain("browser_route");
    expect(pi.activeTools).not.toContain("browser_click");
  });
});

describe("configuration admission composition", () => {
  for (const [oldKey, replacement] of Object.entries(LEGACY_BROWSER_KEYS)) {
    for (const source of ["process", "fallback"]) {
      it(`refuses ${oldKey} from ${source} before manager acquisition or registration`, () => {
        if (source === "process") process.env[oldKey] = "";
        else writeFileSync(path.join(factoryRoot, ".env"), `${oldKey}=SYNTHETIC_SECRET\n`);
        const acquisition = vi.spyOn(BrowserManager, "getBrowser");
        const pi = new FakePi();
        expect(() => browserExtension(extensionApi(pi))).toThrow(`${oldKey} -> ${replacement}`);
        expect(acquisition).not.toHaveBeenCalled();
        expect(pi.registeredTools).toEqual([]);
        expect(pi.activeTools).toEqual([]);
      });
    }
  }
  for (const unreadable of [false, true]) {
    it(`fences callbacks, loader activation and dispatch after swallowed ${unreadable ? "unreadable" : "legacy"} refresh error`, async () => {
      const pi = new FakePi();
      const api = extensionApi(pi);
      browserExtension(api);
      pi.activeTools = [...pi.registeredTools];
      const sessionStart = pi.handlers.get("session_start");
      if (sessionStart === undefined) throw new Error("missing session_start");
      const sessionManager = { getSessionId: () => "synthetic-session" };
      const context = { cwd: factoryRoot, sessionManager };
      await sessionStart({}, context);
      const active = [...pi.activeTools];
      if (unreadable) {
        rmSync(path.join(factoryRoot, ".env"));
        // A directory at the selected file path is deterministically unreadable as dotenv.
        const { mkdirSync } = await import("node:fs");
        mkdirSync(path.join(factoryRoot, ".env"));
      } else writeFileSync(path.join(factoryRoot, ".env"), "PLAYWRIGHT_HEADLESS=\n");
      let swallowed = false;
      await sessionStart({}, context).catch(() => {
        swallowed = true;
      }); // SDK composition
      expect(swallowed).toBe(true);
      const effects = vi.spyOn(BrowserManager.prototype, "runInCapturedScope");
      for (const name of ["browser_navigate", "browser_load_tools"]) {
        const callback = pi.callbacks.get(name);
        if (callback === undefined) throw new Error("missing callback");
        await expect(
          (async () =>
            callback(
              "id",
              name.endsWith("load_tools") ? { groups: ["all"] } : { url: "https://example.com" },
              undefined,
              undefined,
              context
            ))()
        ).rejects.toThrow("BROWSER_CONFIGURATION_NOT_ADMITTED");
      }
      const dispatch = requestBrowserDispatcher(api.events, sessionManager);
      if (dispatch === undefined) throw new Error("missing dispatch port");
      await expect(
        dispatch({
          callerId: "caller",
          invocationId: "invocation",
          name: "echo",
          catalogFile: "synthetic.md",
          tools: ["browser_navigate"],
        })
      ).rejects.toThrow("BROWSER_CONFIGURATION_NOT_ADMITTED");
      expect(pi.activeTools).toEqual(active);
      expect(effects).not.toHaveBeenCalled();
      // A later successful explicit session refresh restores only the normal admitted route.
      if (unreadable) rmSync(path.join(factoryRoot, ".env"), { recursive: true });
      writeFileSync(path.join(factoryRoot, ".env"), "");
      await sessionStart({}, context);
      await expect(
        dispatch({
          callerId: "caller",
          invocationId: "invocation",
          name: "echo",
          catalogFile: "synthetic.md",
          tools: ["browser_navigate"],
        })
      ).resolves.toBeNull();
    });
  }
});
