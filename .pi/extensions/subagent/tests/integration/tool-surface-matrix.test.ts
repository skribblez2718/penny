/** Production-mode matrix for exact catalog-agent tool visibility. */

import { EventEmitter } from "node:events";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  getCurrentTools,
  InMemoryCredentialStore,
  InMemoryModelsStore,
} from "@earendil-works/pi-ai";
import { createAgentSession, ModelRuntime, SessionManager } from "@earendil-works/pi-coding-agent";
import {
  createWorkerResourceLoader,
  initializePennyState,
  parseSsotTools,
} from "@penny/orchestration";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface SpawnCapture {
  readonly mode: "single" | "parallel" | "chain";
  readonly agent: string;
  readonly tools: readonly string[];
  readonly cwd: string;
  readonly systemPrompt: string;
  readonly task: string;
}

const { mockSpawn, spawnCaptures } = vi.hoisted(() => ({
  mockSpawn: vi.fn(),
  spawnCaptures: [] as SpawnCapture[],
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  spawn: mockSpawn,
}));

import { stubCatalogModelFixture } from "../../../../../apps/orchestration/tests/helpers/model-selection-fixture.js";
import { unavailableMemoryReplacement } from "../../../../../apps/orchestration/tests/helpers/unavailable-memory-replacement.js";
import { createTestExtensionApi, createTestToolInfos } from "../../../../lib/tests/pi-test-host.js";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";
import { resolveAgentExtensionArgs } from "../../agent-runner.js";
import { createDirectAgentRuntime } from "../../direct-agent-runtime.js";
import subagentExtension from "../../index.js";

const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  ".."
);
const AGENTS_DIR = path.join(PROJECT_ROOT, ".pi", "agents");

// Resource factories load before the dispatch fixture below. Bind their actual
// project explicitly so this test never depends on inherited operator configuration.
beforeEach(() => vi.stubEnv("PROJECT_ROOT", PROJECT_ROOT));
afterEach(() => vi.unstubAllEnvs());

type ProductionMode = SpawnCapture["mode"];

interface RegisteredSubagentTool {
  readonly name: "subagent";
  readonly execute: (
    toolCallId: string,
    params: Record<string, unknown>,
    signal: AbortSignal | undefined,
    onUpdate: unknown,
    context: unknown
  ) => Promise<{ details: { mode: ProductionMode; results: unknown[] }; isError?: boolean }>;
}

function isRegisteredSubagentTool(value: unknown): value is RegisteredSubagentTool {
  return isRecord(value) && value.name === "subagent" && typeof value.execute === "function";
}

function agentNames(): string[] {
  return readdirSync(AGENTS_DIR)
    .filter((entry) => entry.endsWith(".md"))
    .map((entry) => entry.replace(/\.md$/u, ""))
    .sort();
}

function argValue(args: readonly string[], flag: string): string {
  const index = args.indexOf(flag);
  const value = index < 0 ? undefined : args[index + 1];
  if (value === undefined) throw new Error(`spawn omitted ${flag}`);
  return value;
}

function fakeProcess(agent: string) {
  const stdout = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  const stderr = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  const processDouble = Object.assign(new EventEmitter(), {
    stdout,
    stderr,
    kill: vi.fn(() => true),
  });
  queueMicrotask(() => {
    stdout.emit(
      "data",
      Buffer.from(
        `${JSON.stringify({
          type: "message_end",
          message: {
            role: "assistant",
            content: [{ type: "text", text: `deterministic ${agent} output` }],
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: { total: 0 },
            },
            stopReason: "stop",
          },
        })}\n${JSON.stringify({ type: "agent_end" })}\n`
      )
    );
    processDouble.emit("exit", 0, null);
    processDouble.emit("close", 0, null);
  });
  return processDouble;
}

function restoreEnvironment(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe("subagent production-mode exact tool surfaces", () => {
  it("executes every catalog agent through single, parallel, and chain with the real SDK-visible YAML set", async () => {
    const agents = agentNames();
    const declaredByAgent = new Map(
      agents.map((agent) => {
        const document = readFileSync(path.join(AGENTS_DIR, `${agent}.md`), "utf8");
        return [agent, [...parseSsotTools(document, agent)]] as const;
      })
    );
    for (const [agent, tools] of declaredByAgent) {
      expect(
        tools.filter((name) => name.startsWith("knowledge_base_")),
        agent
      ).toEqual(["knowledge_base_read"]);
    }
    const memoryNames = [
      ...new Set([...declaredByAgent.values()].flat().filter((name) => name.startsWith("memory_"))),
    ];
    expect(memoryNames.length).toBeGreaterThan(0);

    // Replace the exact ambient source before factories run; an additive fixture
    // duplicates real memory tools and correctly fails closed at SDK registration.
    const resourceLoader = await createWorkerResourceLoader(
      PROJECT_ROOT,
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [unavailableMemoryReplacement(PROJECT_ROOT, memoryNames)]
    );
    const activeByAgent = new Map<string, readonly string[]>();
    for (const agent of agents) {
      const declared = declaredByAgent.get(agent);
      if (declared === undefined) throw new Error(`missing YAML tools for '${agent}'`);
      const { session } = await createAgentSession({
        cwd: PROJECT_ROOT,
        sessionManager: SessionManager.inMemory(PROJECT_ROOT),
        resourceLoader,
        tools: [...declared],
      });
      try {
        activeByAgent.set(agent, [...session.getActiveToolNames()]);
      } finally {
        session.dispose();
      }
    }

    const temporaryRoot = mkdtempSync(path.join(tmpdir(), "penny-subagent-tool-matrix-"));
    const externalTarget = path.join(temporaryRoot, "untrusted-target");
    mkdirSync(externalTarget, { mode: 0o700 });
    writeFileSync(path.join(externalTarget, "AGENTS.md"), "TASK_CWD_ONLY_SENTINEL");
    const priorStateRoot = process.env.PENNY_STATE_ROOT;
    const priorPiDirectory = process.env.PI_DIRECTORY;
    const priorProjectRoot = process.env.PROJECT_ROOT;
    process.env.PENNY_STATE_ROOT = path.join(temporaryRoot, "state");
    process.env.PI_DIRECTORY = path.join(PROJECT_ROOT, ".pi");
    process.env.PROJECT_ROOT = PROJECT_ROOT;
    stubCatalogModelFixture(temporaryRoot, PROJECT_ROOT);
    initializePennyState(PROJECT_ROOT, { env: process.env });

    spawnCaptures.length = 0;
    let currentMode: ProductionMode = "single";
    mockSpawn.mockImplementation(
      (_command: string, args: string[], options: Record<string, unknown>) => {
        const sessionDirectory = argValue(args, "--session-dir");
        const agent = path.basename(sessionDirectory);
        const cwd = options.cwd;
        if (typeof cwd !== "string") throw new Error("spawn omitted its working directory");
        spawnCaptures.push({
          mode: currentMode,
          agent,
          tools: argValue(args, "--tools").split(","),
          cwd,
          systemPrompt: `${readFileSync(argValue(args, "--system-prompt"), "utf8")}

${readFileSync(argValue(args, "--append-system-prompt"), "utf8")}`,
          task: args.at(-1) ?? "",
        });
        expect(args).toContain("--no-context-files");
        return fakeProcess(agent);
      }
    );

    let registered: RegisteredSubagentTool | undefined;
    const providerNames = [...new Set([...declaredByAgent.values()].flat())];
    subagentExtension(
      createTestExtensionApi({
        getAllTools: () => createTestToolInfos(providerNames),
        onRegisterTool(tool) {
          if (isRegisteredSubagentTool(tool)) registered = tool;
        },
      })
    );
    if (registered === undefined) throw new Error("subagent tool was not registered");
    const tool: RegisteredSubagentTool = registered;
    const context = {
      cwd: PROJECT_ROOT,
      hasUI: false,
      sessionManager: { getSessionId: () => "tool-surface-parent" },
    };

    const assertMode = (mode: ProductionMode, start: number): void => {
      const captures = spawnCaptures.slice(start);
      expect(captures, mode).toHaveLength(agents.length);
      for (const agent of agents) {
        const matches = captures.filter((capture) => capture.agent === agent);
        expect(matches, `${mode}/${agent} invocation count`).toHaveLength(1);
        const capture = matches[0];
        const declared = declaredByAgent.get(agent);
        const active = activeByAgent.get(agent);
        if (capture === undefined || declared === undefined || active === undefined) {
          throw new Error(`incomplete tool-surface oracle for ${mode}/${agent}`);
        }
        expect(capture.tools, `${mode}/${agent} selected`).toEqual(declared);
        expect([...active].sort(), `${mode}/${agent} model-visible`).toEqual([...declared].sort());
        expect([...capture.tools].sort(), `${mode}/${agent} selected versus active`).toEqual(
          [...active].sort()
        );
        expect(active, `${mode}/${agent} unavailable optional service`).toEqual(
          expect.arrayContaining(declared.filter((name) => name.startsWith("memory_")))
        );
        expect(capture.cwd, `${mode}/${agent} external target`).toBe(externalTarget);
        const displayName = agent.charAt(0).toUpperCase() + agent.slice(1);
        expect(capture.systemPrompt).toContain(`You are **${displayName}**`);
        expect(capture.systemPrompt).toContain("# Penny Index");
        expect(capture.systemPrompt).toContain("## Purpose");
        expect(capture.systemPrompt).not.toContain("# On-Demand Protocols");
        expect(capture.systemPrompt).not.toContain("TASK_CWD_ONLY_SENTINEL");
        expect(capture.systemPrompt.split("<system_boundary>")).toHaveLength(2);
        expect(capture.systemPrompt.trimEnd()).toMatch(/<\/system_boundary>$/u);
        expect(capture.task).toContain("TASK_CWD_ONLY_SENTINEL");
      }
    };

    try {
      currentMode = "single";
      let start = spawnCaptures.length;
      for (const agent of agents) {
        const result = await tool.execute(
          `single-${agent}`,
          { agent, task: "verify exact tools", cwd: externalTarget },
          undefined,
          undefined,
          context
        );
        expect(result.isError, `single/${agent}`).not.toBe(true);
        expect(result.details.mode).toBe("single");
      }
      assertMode("single", start);

      currentMode = "parallel";
      start = spawnCaptures.length;
      const parallel = await tool.execute(
        "parallel-matrix",
        {
          tasks: agents.map((agent) => ({
            agent,
            task: "verify exact tools",
            cwd: externalTarget,
          })),
          maxConcurrency: agents.length,
        },
        undefined,
        undefined,
        context
      );
      expect(parallel.isError).not.toBe(true);
      expect(parallel.details.mode).toBe("parallel");
      assertMode("parallel", start);

      currentMode = "chain";
      start = spawnCaptures.length;
      const chain = await tool.execute(
        "chain-matrix",
        {
          chain: agents.map((agent, index) => ({
            agent,
            task: index === 0 ? "verify exact tools" : "verify exact tools using {previous}",
            cwd: externalTarget,
          })),
        },
        undefined,
        undefined,
        context
      );
      expect(chain.isError).not.toBe(true);
      expect(chain.details.mode).toBe("chain");
      assertMode("chain", start);

      expect(spawnCaptures).toHaveLength(agents.length * 3);
    } finally {
      mockSpawn.mockReset();
      restoreEnvironment("PENNY_STATE_ROOT", priorStateRoot);
      restoreEnvironment("PI_DIRECTORY", priorPiDirectory);
      restoreEnvironment("PROJECT_ROOT", priorProjectRoot);
      rmSync(temporaryRoot, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("direct Echo cold documentation reader", () => {
  it("declares the real source-loaded reader, fails closed when unconfigured, and refuses a mixed loader", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "penny-echo-kb-cold-"));
    const agentDir = path.join(root, "agent");
    const cwd = path.join(root, "external-target");
    const read = "knowledge_base_read";
    const entry = ".pi/extensions/knowledge-base/index.ts";
    vi.stubEnv("PROJECT_ROOT", root);
    vi.stubEnv("PI_DIRECTORY", path.join(root, ".pi"));
    vi.stubEnv("PENNY_KB_NEO4J_PASSWORD", undefined);
    const fetch = vi.fn(() => {
      throw new Error("Network is forbidden in the cold loader fixture");
    });
    vi.stubGlobal("fetch", fetch);
    try {
      mkdirSync(agentDir);
      mkdirSync(cwd);
      for (const source of [
        ".pi/extensions/knowledge-base",
        ".pi/lib/pi-tool-registration.ts",
        ".pi/lib/primary-tool-discovery.ts",
        ".pi/agents/echo.md",
        "apps/knowledge-base/src",
      ]) {
        const target = path.join(root, source);
        mkdirSync(path.dirname(target), { recursive: true });
        cpSync(path.join(PROJECT_ROOT, source), target, {
          recursive: true,
          filter: (file) => !["node_modules", "tests", "dist"].includes(path.basename(file)),
        });
      }
      symlinkSync(path.join(PROJECT_ROOT, "node_modules"), path.join(root, "node_modules"), "dir");
      // Preserve Bun's isolated workspace dependency resolution without copying build output.
      symlinkSync(
        path.join(PROJECT_ROOT, "apps/knowledge-base/node_modules"),
        path.join(root, "apps/knowledge-base/node_modules"),
        "dir"
      );
      const tools = parseSsotTools(
        readFileSync(path.join(root, ".pi/agents/echo.md"), "utf8"),
        "echo"
      );
      expect(tools).toContain(read);
      // Only non-KB providers are synthetic here; the production matrix above exercises their real loaders.
      const builtin = new Set(["read", "grep", "find", "ls", "bash"]);
      const peers = tools.filter((name) => name !== read && !builtin.has(name));
      writeFileSync(
        path.join(root, ".pi/extensions/fixture.ts"),
        `
        import { registerTool } from "../lib/pi-tool-registration.ts";
        import { Type } from "typebox";
        export default pi => {
          for (const name of ${JSON.stringify(peers)}) registerTool(pi, {
            name, label: name, description: "Unused peer tool fixture", parameters: Type.Object({}),
            execute: async () => { throw new Error("Unexpected peer tool call"); },
          });
        };
      `
      );
      const faux = fauxProvider({ tokensPerSecond: 0 });
      const declarations: string[][] = [];
      faux.setResponses([
        (context) => {
          declarations.push(
            getCurrentTools(context.messages)
              .map((tool) => tool.name)
              .sort()
          );
          return fauxAssistantMessage(
            fauxToolCall(read, { request: { action: "search", query: "fixture" } }),
            {
              stopReason: "toolUse",
            }
          );
        },
        fauxAssistantMessage("Synthetic read attempt complete."),
      ]);
      const modelRuntime = await ModelRuntime.create({
        credentials: new InMemoryCredentialStore(),
        modelsStore: new InMemoryModelsStore(),
        modelsPath: null,
        refreshOnCreate: false,
        allowModelNetwork: false,
      });
      modelRuntime.registerNativeProvider(faux.provider);
      const start = () =>
        createDirectAgentRuntime(
          [
            "--mode",
            "json",
            "-p",
            "--provider",
            "faux",
            "--tools",
            tools.join(","),
            "--session-dir",
            path.join(root, "sessions"),
            ...resolveAgentExtensionArgs(cwd),
          ],
          { cwd, agentDir, modelRuntime, reportProgress: () => {} }
        );
      expect(resolveAgentExtensionArgs(cwd)).toContain(path.join(root, entry));
      const { runtime } = await start();
      try {
        const loaded = runtime.services.resourceLoader.getExtensions();
        expect(loaded.errors).toEqual([]);
        const owner = loaded.extensions.find(
          (extension) => extension.resolvedPath === path.join(root, entry)
        );
        if (owner === undefined)
          throw new Error("Cold source extension not loaded from the installed fixture path");
        expect([...owner.tools.keys()]).toEqual([read]);
        const registered = loaded.extensions.flatMap((extension) => [...extension.tools.keys()]);
        expect(registered.filter((name) => name.startsWith("knowledge_base_"))).toEqual([read]);
        expect([...runtime.session.getActiveToolNames()].sort()).toEqual([...tools].sort());
        await runtime.session.prompt("Try a synthetic documentation graph read.");
        expect(declarations).toEqual([[...tools].sort()]);
        const result = runtime.session.messages.find((message) => message.role === "toolResult");
        if (result === undefined) throw new Error("Missing tool attempt in the SDK history");
        expect(result.toolName).toBe(read);
        expect(result.isError).toBe(true);
        const block = result.content[0];
        if (result.content.length !== 1 || block?.type !== "text")
          throw new Error("Expected only a typed unavailable result, with no evidence blocks");
        expect(block.text).toContain("no trusted local knowledge-base read binding");
        expect(faux.state.callCount).toBe(2);
      } finally {
        await runtime.dispose();
      }
      // Simulate new catalog with a stale installation, then restore the matching install and reopen.
      rmSync(path.join(root, entry));
      await expect(start().then(async ({ runtime }) => runtime.dispose())).rejects.toThrow(
        /tool surface mismatch before model invocation; missing=\[knowledge_base_read\]/u
      );
      expect(faux.state.callCount).toBe(2);
      cpSync(path.join(PROJECT_ROOT, entry), path.join(root, entry));
      const restarted = await start();
      try {
        expect([...restarted.runtime.session.getActiveToolNames()].sort()).toEqual(
          [...tools].sort()
        );
      } finally {
        await restarted.runtime.dispose();
      }
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
