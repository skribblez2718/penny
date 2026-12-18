import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  InMemoryCredentialStore,
  InMemoryModelsStore,
} from "@earendil-works/pi-ai";
import {
  createAgentSession,
  createToolSearchExtension,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type ExtensionContext,
  type ExtensionFactory,
  type ExtensionToolContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryExtension, primaryMemoryToolNames } from "../../extensions/memory/index.js";
import { registerTool } from "../pi-tool-registration.js";
import { registerPrimaryTool } from "../primary-tool-discovery.js";

const Params = Type.Object({ value: Type.Literal("test") });
const input = { value: "test" };
const direct = "fixture_direct_lookup";
const modelOnly = "fixture_model_only_lookup";
const groupTool = "fixture_browser_group";

function hasToolExecution(
  ctx: ExtensionContext
): ctx is ExtensionContext & Pick<ExtensionToolContext, "executeTool"> {
  return "executeTool" in ctx && typeof ctx.executeTool === "function";
}

async function fixture(tools?: string[], extraFactories: ExtensionFactory[] = []) {
  const cwd = mkdtempSync(path.join(tmpdir(), "penny-primary-search-"));
  const outcome = { directCalls: 0, modelOnlyCalls: 0 };
  const nestedErrors: boolean[][] = [];
  const setupTools: ExtensionFactory = (pi) => {
    registerPrimaryTool(pi, {
      name: direct,
      description: "Fixture direct lookup",
      label: "Direct lookup",
      parameters: Params,
      async execute() {
        outcome.directCalls++;
        return { content: [] };
      },
    });
    registerPrimaryTool(pi, {
      name: modelOnly,
      description: "Fixture model-only lookup",
      label: "Model-only lookup",
      parameters: Params,
      exposure: "model-only",
      async execute() {
        outcome.modelOnlyCalls++;
        return { content: [] };
      },
    });
    registerPrimaryTool(pi, {
      name: groupTool,
      description: "Fixture loader-only browser group",
      label: "Loader-only group",
      parameters: Params,
      primaryDiscovery: "loader-only",
      async execute() {
        return { content: [] };
      },
    });
    registerTool(pi, {
      name: "fixture_driver",
      description: "Check nested callback permissions",
      label: "Fixture driver",
      parameters: Type.Object({}),
      async execute(_id, _params, _signal, _update, ctx) {
        if (!hasToolExecution(ctx)) throw new Error("Pi did not bind tool execution");
        const results = [];
        for (const name of [direct, modelOnly]) results.push(await ctx.executeTool(name, input));
        nestedErrors.push(results.map((result) => result.isError));
        return { content: [] };
      },
    });
  };
  const settingsManager = SettingsManager.inMemory({
    defaultTools: ["read", "tool_search"],
    cacheWarming: "off",
    retry: { enabled: false },
  });
  try {
    const faux = fauxProvider({ tokensPerSecond: 0 });
    const modelRuntime = await ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      modelsStore: new InMemoryModelsStore(),
      modelsPath: null,
      refreshOnCreate: false,
      allowModelNetwork: false,
    });
    modelRuntime.registerNativeProvider(faux.provider);
    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir: cwd,
      settingsManager,
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noContextFiles: true,
      noThemes: true,
      extensionFactories: [createToolSearchExtension(), setupTools, ...extraFactories],
    });
    await resourceLoader.reload();
    const { session } = await createAgentSession({
      cwd,
      agentDir: cwd,
      settingsManager,
      resourceLoader,
      sessionManager: SessionManager.inMemory(cwd),
      modelRuntime,
      model: faux.getModel(),
      ...(tools ? { tools } : {}),
    });
    const errors: string[] = [];
    await session.bindExtensions({ mode: "tui", onError: (event) => errors.push(event.error) });
    return {
      session,
      faux,
      outcome,
      nestedErrors,
      errors,
      close() {
        session.dispose();
        rmSync(cwd, { recursive: true, force: true });
      },
    };
  } catch (error) {
    rmSync(cwd, { recursive: true, force: true });
    throw error;
  }
}

function call(name: string, args: Parameters<typeof fauxToolCall>[1]) {
  return fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });
}

afterEach(() => vi.unstubAllEnvs());

describe("primary tool discovery in the installed Pi SDK", () => {
  it("loads search matches without exposing loader-only tools or widening nested execution", async () => {
    vi.stubEnv("PENNY_RUNTIME_ROLE", undefined);
    const run = await fixture();
    try {
      const active = () => [...run.session.getActiveToolNames()].sort();
      expect(active()).toEqual(["fixture_driver", "read", "tool_search"]);
      expect(run.session.getAllTools().find((tool) => tool.name === groupTool)?.exposure).toBe(
        "direct"
      );
      run.faux.setResponses([
        call("fixture_driver", {}),
        call("tool_search", { query: direct, limit: 1 }),
        call("tool_search", { query: modelOnly, limit: 1 }),
        call("fixture_driver", {}),
        call(modelOnly, input),
        fauxAssistantMessage("done"),
      ]);
      await run.session.prompt("Verify search and nested policies");
      expect(run.session.getLastAssistantText()).toBe("done");
      expect(active()).toEqual([direct, "fixture_driver", modelOnly, "read", "tool_search"]);
      expect(run.session.getAllTools().find((tool) => tool.name === direct)?.parameters).toBe(
        Params
      );
      expect(run.outcome).toEqual({ directCalls: 1, modelOnlyCalls: 1 });
      expect(run.nestedErrors).toEqual([
        [true, true],
        [false, true],
      ]);
      expect(run.errors).toEqual([]);
    } finally {
      run.close();
    }
  });

  it("keeps worker recall strictly selected through real Pi startup without primary discovery", async () => {
    vi.stubEnv("PENNY_RUNTIME_ROLE", "worker-read");
    const reads = primaryMemoryToolNames({ writeEnabled: false });
    const selected = ["read", ...reads];
    const run = await fixture(selected, [
      createMemoryExtension({
        env: { PENNY_RUNTIME_ROLE: "worker-read", PENNY_MEMORY_MODE: "disabled" },
      }),
    ]);
    try {
      expect(run.session.getActiveToolNames()).toEqual(selected);
      const registry = run.session.getAllTools();
      expect(
        registry
          .filter((tool) => tool.name.startsWith("memory_"))
          .map((tool) => tool.name)
          .sort()
      ).toEqual([...reads].sort());
      for (const name of reads)
        expect(registry.find((tool) => tool.name === name)?.exposure).toBe("direct");
      expect(registry.some((tool) => tool.name === "tool_search")).toBe(false);
      expect(run.errors).toEqual([]);
      expect(run.faux.state.callCount).toBe(0);
    } finally {
      run.close();
    }
  });

  it("preserves exact strict worker tools and original exposure", async () => {
    vi.stubEnv("PENNY_RUNTIME_ROLE", "worker");
    const selected = ["read", direct, modelOnly, groupTool];
    const run = await fixture(selected);
    try {
      expect(run.session.getActiveToolNames()).toEqual(selected);
      const registry = run.session.getAllTools();
      expect(registry.find((tool) => tool.name === direct)?.exposure).toBe("direct");
      expect(registry.find((tool) => tool.name === modelOnly)?.exposure).toBe("model-only");
      expect(registry.some((tool) => tool.name === "tool_search")).toBe(false);
      expect(run.errors).toEqual([]);
    } finally {
      run.close();
    }
  });
});
