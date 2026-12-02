/** Fresh per-invocation catalog admission; no provider calls or retained-state mutations. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCatalogPrompt, initializePennyState } from "@penny/orchestration";
import {
  BROWSER_DISPATCHER_EVENT,
  acceptBrowserDispatcherRequest,
  type BrowserDispatcher,
} from "@penny/orchestration/browser-dispatcher";
import { discoverAgents } from "../../agents.js";
import { createTestExtensionApi, createTestToolInfos } from "../../../../lib/tests/pi-test-host.js";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";

type RunSingleAgent = typeof import("../../agent-runner.js").runSingleAgent;
const { mockRunSingleAgent } = vi.hoisted(() => ({
  mockRunSingleAgent: vi.fn<RunSingleAgent>(),
}));
vi.mock("../../agent-runner.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agent-runner.js")>()),
  runSingleAgent: mockRunSingleAgent,
}));

interface RegisteredTool {
  description: string;
  parameters: { properties: Record<string, unknown> };
  execute: (...args: unknown[]) => Promise<unknown>;
}
let projectRoot: string;
let cwdSpy: ReturnType<typeof vi.spyOn>;
function writeAgent(name: string, description: string, tools = "read,grep"): void {
  fs.writeFileSync(
    path.join(projectRoot, ".pi", "agents", `${name}.md`),
    [
      "---",
      `name: ${name}`,
      `description: ${description}`,
      `tools: ${tools}`,
      "model: fixture-model",
      "thinking: high",
      "---",
      `# ${name}`,
      description,
    ].join("\n")
  );
}
function isRegisteredTool(value: unknown): value is RegisteredTool {
  return (
    isRecord(value) &&
    typeof value.description === "string" &&
    isRecord(value.parameters) &&
    isRecord(value.parameters.properties) &&
    typeof value.execute === "function"
  );
}
async function register(
  availableTools = ["read", "grep", "bash"],
  browser?: { session: object; port: BrowserDispatcher }
): Promise<RegisteredTool> {
  let tool: RegisteredTool | undefined;
  const extension = await import("../../index.js");
  const host = createTestExtensionApi({
    getAllTools: () => createTestToolInfos(availableTools),
    onRegisterTool(value) {
      if (!isRegisteredTool(value)) throw new Error("Invalid registered subagent tool");
      tool = value;
    },
  });
  if (browser !== undefined)
    host.events.on(BROWSER_DISPATCHER_EVENT, (value) =>
      acceptBrowserDispatcherRequest(value, browser.session, browser.port)
    );
  extension.default(host);
  if (tool === undefined) throw new Error("Missing subagent tool");
  return tool;
}
function invoke(
  tool: RegisteredTool,
  params: Record<string, unknown>,
  session?: object
): Promise<unknown> {
  return tool.execute("fresh-catalog", params, undefined, undefined, {
    cwd: projectRoot,
    hasUI: false,
    sessionManager: session,
  });
}
beforeEach(() => {
  vi.resetModules();
  mockRunSingleAgent.mockReset();
  // Stop exactly at the dispatch boundary: assert fresh config without claiming model/output success.
  mockRunSingleAgent.mockRejectedValue(new Error("FRESH_DISPATCH_OBSERVED"));
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), "penny-agent-catalog-"));
  fs.mkdirSync(path.join(projectRoot, ".pi", "agents"), { recursive: true });
  writeAgent("alpha", "Initial alpha specialty");
  vi.stubEnv("PENNY_STATE_ROOT", path.join(projectRoot, "test-state"));
  initializePennyState(projectRoot, { env: process.env });
  cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(projectRoot);
});
afterEach(() => {
  cwdSpy.mockRestore();
  vi.unstubAllEnvs();
  fs.rmSync(projectRoot, { recursive: true, force: true });
  vi.resetModules();
});

describe("current catalog without reload blocking", () => {
  it("discovers the actual Emma entry fresh and assembles it for direct and guided work offline", async () => {
    const source = new URL("../../../../agents/emma.md", import.meta.url);
    const catalogRoot = path.resolve(path.dirname(fileURLToPath(source)), "../..");
    const emma = discoverAgents(catalogRoot, "project").agents.find(
      (agent) => agent.name === "emma"
    );
    if (emma === undefined) throw new Error("Actual Emma catalog entry is missing");
    expect(emma).toMatchObject({
      model: "us.openai.gpt-6.1-sol",
      provider: "litellm",
      source: "project",
    });
    expect(emma.thinking).toBeUndefined();
    expect(emma.tools).toContain("browser_evaluate");
    expect(emma.tools).not.toContain("browser_run_code_unsafe");
    const tool = await register([...new Set(["read", "grep", "bash", ...emma.tools])]);
    expect(tool.description).not.toContain("emma:");
    const role = fs.readFileSync(source, "utf8");
    fs.writeFileSync(path.join(projectRoot, ".pi", "agents", "emma.md"), role);
    await expect(
      invoke(tool, { agent: "emma", task: "Answer the assigned question" })
    ).rejects.toThrow("FRESH_DISPATCH_OBSERVED");
    const dispatched = mockRunSingleAgent.mock.calls[0]?.[1].find((agent) => agent.name === "emma");
    if (dispatched === undefined) throw new Error("Emma was not dispatched");
    expect(dispatched.tools).toEqual(emma.tools);
    expect(dispatched.systemPrompt).toBe(emma.systemPrompt);
    expect(dispatched.model).toBe(emma.model);
    expect(dispatched.provider).toBe(emma.provider);
    expect(dispatched.thinking).toBe(emma.thinking);
    expect(mockRunSingleAgent.mock.calls[0]?.[2]).toBe("emma");

    // Real composer, controlled baseline; no model request, target action or provider call.
    fs.writeFileSync(
      path.join(projectRoot, ".pi", "SYSTEM.md"),
      "<system_context>\nYou are **Penny**.\n# On-Demand Protocols\nFixture parent guidance.\n</system_context>"
    );
    fs.writeFileSync(path.join(projectRoot, "AGENTS.md"), "# Fixture project\n");
    for (const domainGuidance of [undefined, "FIXTURE_PHASE_CRITERIA"]) {
      const prompt = buildCatalogPrompt({ projectRoot, agentName: "emma", role, domainGuidance });
      expect(prompt.systemPrompt).toContain("You are **Emma**");
      expect(prompt.appended).toContain(
        dispatched.systemPrompt.split("<agent_boundary>")[0].trim()
      );
      expect(prompt.systemPrompt).not.toContain("tools:");
      expect(prompt.systemPrompt.match(/<agent_boundary>/gu)).toHaveLength(1);
      expect(prompt.systemPrompt.match(/<system_boundary>/gu)).toHaveLength(1);
      if (domainGuidance !== undefined) {
        expect(prompt.systemPrompt.indexOf(domainGuidance)).toBeLessThan(
          prompt.systemPrompt.indexOf("<agent_boundary>")
        );
      }
    }
  });
  it("accepts a newly added name without re-registering a stale provider enum", async () => {
    const tool = await register();
    expect(tool.description).not.toContain("beta:");
    expect(tool.parameters.properties.agent).toMatchObject({ type: "string", minLength: 1 });
    writeAgent("beta", "New beta specialty");
    await expect(invoke(tool, { agent: "beta", task: "Use the current role" })).rejects.toThrow(
      "FRESH_DISPATCH_OBSERVED"
    );
    expect(mockRunSingleAgent.mock.calls[0]?.[1]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "beta", description: "New beta specialty" }),
      ])
    );
    expect(mockRunSingleAgent.mock.calls[0]?.[2]).toBe("beta");
  });

  it.each([
    { agent: "alpha", task: "current role" },
    { tasks: [{ agent: "alpha", task: "current role" }] },
    { chain: [{ agent: "alpha", task: "current role" }] },
  ])("uses fresh prompt/model/thinking/tools in each public mode: %j", async (params) => {
    const tool = await register();
    writeAgent("alpha", "Updated role body", "read,bash");
    const file = path.join(projectRoot, ".pi", "agents", "alpha.md");
    fs.writeFileSync(
      file,
      fs
        .readFileSync(file, "utf8")
        .replace("fixture-model", "updated-model")
        .replace("thinking: high", "thinking: low")
    );
    await expect(invoke(tool, params)).rejects.toThrow("FRESH_DISPATCH_OBSERVED");
    expect(mockRunSingleAgent.mock.calls[0]?.[1]).toEqual([
      expect.objectContaining({
        name: "alpha",
        model: "updated-model",
        thinking: "low",
        tools: ["read", "bash"],
      }),
    ]);
    expect(mockRunSingleAgent.mock.calls[0]?.[1][0]?.systemPrompt).toContain("Updated role body");
  });

  it.each([
    { agent: "alpha", task: "current role" },
    { tasks: [{ agent: "alpha", task: "current role" }] },
    { chain: [{ agent: "alpha", task: "current role" }] },
  ])(
    "passes the actual session-owned browser port into the shared runner for each public route: %j",
    async (params) => {
      const session = { getSessionId: () => "fixture-session" };
      const port = vi.fn<BrowserDispatcher>().mockResolvedValue(null);
      const tool = await register(undefined, { session, port });
      await expect(invoke(tool, params, session)).rejects.toThrow("FRESH_DISPATCH_OBSERVED");
      const delivered = mockRunSingleAgent.mock.calls[0]?.[14];
      if (delivered === undefined) throw new Error("Shared runner omitted browser port");
      const request = {
        callerId: "fixture",
        invocationId: "invocation",
        name: "alpha",
        tools: ["read", "grep"],
        catalogFile: path.join(projectRoot, ".pi", "agents", "alpha.md"),
      };
      expect(await delivered(request)).toBeNull();
      expect(port).toHaveBeenCalledWith(request, undefined);
    }
  );
  it("does not block unchanged requested agents because an unrelated agent was added", async () => {
    const tool = await register();
    writeAgent("beta", "Unrelated role");
    await expect(invoke(tool, { agent: "alpha", task: "current role" })).rejects.toThrow(
      "FRESH_DISPATCH_OBSERVED"
    );
    expect(mockRunSingleAgent).toHaveBeenCalledOnce();
  });

  it("refuses removed/unknown names before dispatch, even though strings pass the provider schema", async () => {
    const tool = await register();
    fs.unlinkSync(path.join(projectRoot, ".pi", "agents", "alpha.md"));
    const result = await invoke(tool, { agent: "alpha", task: "missing role" });
    expect(result).toMatchObject({ isError: true });
    expect(result).toHaveProperty("content.0.text", expect.stringContaining("AGENT_NOT_FOUND"));
    expect(mockRunSingleAgent).not.toHaveBeenCalled();
  });

  it("still refuses an unavailable tool in freshly edited YAML before dispatch", async () => {
    const tool = await register();
    writeAgent("alpha", "Edited tools", "read,unregistered_tool");
    const result = await invoke(tool, { agent: "alpha", task: "must not dispatch" });
    expect(result).toMatchObject({ isError: true });
    expect(result).toHaveProperty(
      "content.0.text",
      expect.stringContaining("TOOL_PROVIDER_MISSING")
    );
    expect(mockRunSingleAgent).not.toHaveBeenCalled();
  });
});
