import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";
import type { ProjectToolResult } from "../../../../lib/pi-tool-registration.js";
import { registerClickTools } from "../../tools/click.js";
import type { BrowserToolSink } from "../../tools/definition.js";
import type { BrowserConfig } from "../../types.js";

// Unit-only dependency failures. Live evidence uses the separate native SDK/Chromium probe.
const fake = vi.hoisted(() => {
  const action = vi.fn<(...args: unknown[]) => Promise<void>>();
  const metadata = vi.fn<(...args: unknown[]) => Promise<unknown>>();
  const locator = { click: action, dblclick: action, hover: action, evaluateAll: metadata };
  return {
    action,
    metadata,
    browser: {
      async getPage() {
        return { locator: () => ({ first: () => locator }) };
      },
      safeErrorMessage(error: unknown) {
        return error instanceof Error ? error.message : "Unknown error";
      },
    },
  };
});
vi.mock("../../browser.js", () => ({ BrowserManager: { getBrowser: () => fake.browser } }));

interface ClickCallback {
  name: string;
  execute(id: string, params: { selector: string; timeout: number }): Promise<ProjectToolResult>;
}
function isClickCallback(value: unknown): value is ClickCallback {
  return isRecord(value) && typeof value.name === "string" && typeof value.execute === "function";
}
const config: BrowserConfig = {
  headless: true,
  timeout: 5000,
  networkAllowlist: [],
  downloadDir: "/tmp",
  outputDir: "/tmp",
  enableVision: false,
  enableDevtools: false,
  enableNetwork: false,
  enableStorage: false,
  allowUnsafe: false,
  ignoreHTTPSErrors: false,
};
const callbacks = new Map<string, ClickCallback>();
const sink: BrowserToolSink = {
  registerBrowserTool(tool) {
    if (!isClickCallback(tool)) throw new Error("Missing click callback");
    callbacks.set(tool.name, tool);
  },
};

beforeEach(() => {
  vi.resetAllMocks();
  fake.action.mockResolvedValue(undefined);
  fake.metadata.mockResolvedValue({ elementTag: "button", elementText: "Original" });
  callbacks.clear();
  registerClickTools(sink, config);
});
afterEach(() => vi.useRealTimers());

describe.each(["browser_click", "browser_double_click", "browser_hover"])("%s", (name) => {
  function execute(timeout = 150) {
    const callback = callbacks.get(name);
    if (callback === undefined) throw new Error(`Missing callback: ${name}`);
    return callback.execute("unit-click", { selector: "#target", timeout });
  }

  it("captures metadata once before one action and preserves confirmation fields", async () => {
    const result = await execute();
    expect(result.isError).not.toBe(true);
    expect(result.details).toMatchObject({ selector: "#target", elementTag: "button" });
    expect(fake.metadata).toHaveBeenCalledTimes(1);
    expect(fake.action).toHaveBeenCalledTimes(1);
    expect(fake.action).toHaveBeenCalledWith({
      timeout: 150,
      ...(name === "browser_click" ? { button: "left", modifiers: undefined } : {}),
    });
    expect(fake.metadata.mock.invocationCallOrder[0]).toBeLessThan(
      fake.action.mock.invocationCallOrder[0]
    );
  });

  it.each(["rejection", "throw"])(
    "ignores an optional description %s, not the action",
    async (failure) => {
      if (failure === "rejection") {
        fake.metadata.mockRejectedValue(new Error("Synthetic metadata failure"));
      } else {
        fake.metadata.mockImplementation(() => {
          throw new Error("Synthetic metadata failure");
        });
      }
      const result = await execute();
      expect(result.isError).not.toBe(true);
      expect(result.details).toEqual({
        selector: "#target",
        ...(name === "browser_hover" ? { hovered: true } : { clicked: true }),
      });
      expect(fake.action).toHaveBeenCalledTimes(1);
    }
  );

  it("bounds stalled metadata by the action timeout, without replaying the action", async () => {
    vi.useFakeTimers();
    let rejectMetadata: ((reason: unknown) => void) | undefined;
    fake.metadata.mockImplementation(
      () =>
        new Promise<never>((_resolve, reject) => {
          rejectMetadata = reject;
        })
    );
    const pending = execute();
    await vi.advanceTimersByTimeAsync(150);
    const result = await pending;
    expect(result.isError).not.toBe(true);
    expect(fake.metadata).toHaveBeenCalledTimes(1);
    expect(fake.action).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    if (rejectMetadata === undefined) throw new Error("Metadata lookup did not start");
    rejectMetadata(new Error("Late metadata failure"));
    await Promise.resolve();
    expect(result.isError).not.toBe(true);
    expect(fake.action).toHaveBeenCalledTimes(1);
  });

  it("preserves genuine action errors without retrying", async () => {
    fake.action.mockRejectedValue(new Error("Synthetic action failure"));
    const result = await execute();
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("Synthetic action failure");
    expect(fake.action).toHaveBeenCalledTimes(1);
    expect(fake.metadata).toHaveBeenCalledTimes(1);
  });

  it("skips optional metadata when the action timeout is unbounded", async () => {
    const result = await execute(0);
    expect(result.isError).not.toBe(true);
    expect(fake.metadata).not.toHaveBeenCalled();
    expect(fake.action).toHaveBeenCalledTimes(1);
  });
});
