import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  configuredPrimaryGroups,
  initialPrimaryToolNames,
  isUnmarkedPrimaryRuntime,
  BROWSER_CORE_TOOLS,
  BROWSER_LOADER_TOOL,
  BROWSER_TOOL_GROUPS,
  registerBrowserToolLoader,
  toolsForGroups,
  type LoadToolsParams,
} from "../../tool-loading.js";
import type { BrowserConfig } from "../../types.js";
import { createTestExtensionApi } from "../../../../lib/tests/pi-test-host.js";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";

interface RegisteredLoaderTool {
  execute(toolCallId: string, params: LoadToolsParams): Promise<{ details: { added: string[] } }>;
}

function isRegisteredLoaderTool(value: unknown): value is RegisteredLoaderTool {
  return isRecord(value) && typeof value.execute === "function";
}

function testConfig(overrides: Partial<BrowserConfig> = {}): BrowserConfig {
  return {
    headless: true,
    timeout: 30_000,
    networkAllowlist: [],
    downloadDir: "/tmp",
    outputDir: "/tmp",
    enableVision: false,
    enableDevtools: false,
    enableNetwork: false,
    enableStorage: false,
    allowUnsafe: false,
    ignoreHTTPSErrors: false,
    ...overrides,
  };
}

function sourceRegisteredTools(): string[] {
  const toolsDirectory = path.resolve(process.cwd(), "tools");
  return fs
    .readdirSync(toolsDirectory)
    .filter((name) => name.endsWith(".ts"))
    .flatMap((name) => {
      const source = fs.readFileSync(path.join(toolsDirectory, name), "utf-8");
      return [...source.matchAll(/\bname:\s*"(browser_[a-z0-9_]+)"/g)].map((match) => match[1]);
    })
    .sort();
}

describe("Browser dynamic tool loading", () => {
  it("covers every registered Browser operation exactly once", () => {
    const covered = [
      ...BROWSER_CORE_TOOLS,
      ...Object.values(BROWSER_TOOL_GROUPS).flatMap((names) => [...names]),
    ];

    expect([...new Set(covered)].sort()).toEqual(sourceRegisteredTools());
    expect(covered).toHaveLength(new Set(covered).size);
  });

  it("keeps non-Browser tools plus the browser core and loader active initially", () => {
    const active = [
      "read",
      BROWSER_LOADER_TOOL,
      "browser_navigate",
      "browser_click",
      "browser_run_code_unsafe",
    ];

    expect(initialPrimaryToolNames(active)).toEqual([
      "read",
      BROWSER_LOADER_TOOL,
      "browser_navigate",
    ]);
  });

  it("applies primary reduction only to the unmarked runtime", () => {
    expect(isUnmarkedPrimaryRuntime({})).toBe(true);
    expect(isUnmarkedPrimaryRuntime({ PENNY_RUNTIME_ROLE: "worker" })).toBe(false);
    expect(isUnmarkedPrimaryRuntime({ PENNY_RUNTIME_ROLE: "worker-read" })).toBe(false);
  });

  it("pre-enables capability groups selected by existing configuration", () => {
    const config = testConfig({
      enableNetwork: true,
      enableVision: true,
    });
    const groups = configuredPrimaryGroups(config);
    expect(groups).toEqual(["network", "vision"]);

    const active = initialPrimaryToolNames(
      ["read", BROWSER_LOADER_TOOL, "browser_route", "browser_mouse_move_xy"],
      groups
    );
    expect(active).toContain("browser_route");
    expect(active).toContain("browser_mouse_move_xy");
  });

  it("selects narrow groups without duplicates and expands all in declaration order", () => {
    const selected = toolsForGroups(["interact", "storage", "interact"]);
    expect(selected).toContain("browser_click");
    expect(selected).toContain("browser_cookies");
    expect(selected).toHaveLength(new Set(selected).size);

    const all = toolsForGroups(["all"]);
    expect(all).toEqual(Object.values(BROWSER_TOOL_GROUPS).flatMap((names) => [...names]));
    expect(all).toHaveLength(new Set(all).size);
  });

  it("loads requested groups additively", async () => {
    let active = ["read", BROWSER_LOADER_TOOL, "browser_navigate"];
    let registered: RegisteredLoaderTool | undefined;
    const pi = createTestExtensionApi({
      onRegisterTool(tool) {
        if (!isRegisteredLoaderTool(tool)) {
          throw new Error("Browser registered an invalid loader tool");
        }
        registered = tool;
      },
      getActiveTools: () => [...active],
      onSetActiveTools: (names) => {
        active = names;
      },
    });

    registerBrowserToolLoader(pi);
    if (registered === undefined) throw new Error("Browser loader tool was not registered");
    const result = await registered.execute("call-1", { groups: ["interact"] });

    expect(active).toContain("read");
    expect(active).toContain("browser_navigate");
    expect(active).toContain("browser_click");
    expect(active).not.toContain("browser_run_code_unsafe");
    expect(result.details.added).toContain("browser_click");
  });
});
