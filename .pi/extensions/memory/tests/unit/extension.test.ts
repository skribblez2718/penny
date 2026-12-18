import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import { createMemoryExtension } from "../../index.js";
import {
  asMemoryExtensionApi,
  extensionEnv,
  type MemoryExtensionApiFake,
  type RegisteredMemoryTool,
} from "../fixtures.js";

const extensionRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("production adapter source guard", () => {
  it("contains no Python process, raw storage, or legacy fallback path", () => {
    const production = readdirSync(extensionRoot)
      .filter((name) => name.endsWith(".ts"))
      .map((name) => readFileSync(join(extensionRoot, name), "utf8"))
      .join("\n");
    expect(production).not.toMatch(/child_process|\bspawn\s*\(|memory_bridge\.py/i);
    expect(production).not.toMatch(/PersistentClient|\bchromadb\b|smart_retriever\.py/i);
    expect(production).not.toMatch(/legacy\s*\|\s*shadow|direct\/prefer fallback/i);
  });

  it("fails closed without hub configuration instead of blocking Pi startup", () => {
    const registerTool = vi.fn();
    const on = vi.fn();
    const pi: MemoryExtensionApiFake = {
      registerTool,
      registerCommand: vi.fn(),
      on,
    };
    expect(() =>
      createMemoryExtension({ env: {}, fetch: vi.fn() as typeof fetch })(asMemoryExtensionApi(pi))
    ).not.toThrow();
    expect(registerTool).not.toHaveBeenCalled();
    expect(on).not.toHaveBeenCalled();
  });

  it("does not run startup recall or register universal diary guidelines", async () => {
    const tools: RegisteredMemoryTool[] = [];
    const handlers = new Map<string, ((...args: unknown[]) => unknown)[]>();
    const fetchSpy = vi.fn();
    const pi: MemoryExtensionApiFake = {
      registerTool(tool) {
        tools.push(tool);
      },
      registerCommand: vi.fn(),
      on(event, handler) {
        handlers.set(event, [...(handlers.get(event) ?? []), handler]);
      },
    };
    createMemoryExtension({ env: extensionEnv(), fetch: fetchSpy as typeof fetch })(
      asMemoryExtensionApi(pi)
    );

    const startup = handlers.get("session_start");
    if (startup === undefined) throw new Error("missing session initialization");
    // Primary tool discovery and memory each register one session_start handler.
    expect(startup).toHaveLength(2);
    expect(handlers.get("session_shutdown")).toHaveLength(1);
    for (const handler of startup) {
      await handler(
        {},
        {
          sessionManager: {
            getSessionId: () => "primary",
            getBranch: () => [],
            getLeafEntry: () => undefined,
          },
        }
      );
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(handlers.has("session_shutdown")).toBe(true);
    for (const tool of tools) {
      expect(tool.promptGuidelines).toBeUndefined();
      expect(tool.promptSnippet).toBeUndefined();
      expect(String(tool.description)).not.toMatch(/always search|at start of every session/i);
    }
  });
});
