/**
 * Prompt Assembly Regression Tests
 *
 * Captures the effective system prompt for the primary Penny session, a direct
 * subagent, and a skill-invoked agent. The test exercises the real environment
 * extension hook and the real shared agent runner while mocking only the child
 * process boundary.
 */

import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { initializePennyState } from "@penny/orchestration";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestExtensionApi } from "../../../../lib/tests/pi-test-host.js";
import { isRecord, requireFunction, requireString } from "../../../../lib/tests/test-narrowers.js";

const { mockSpawn } = vi.hoisted(() => ({
  mockSpawn: vi.fn(),
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  spawn: mockSpawn,
}));

vi.mock("@earendil-works/pi-ai", () => ({
  StringEnum: (values: readonly string[], options?: Record<string, unknown>) => ({
    anyOf: values.map((value) => ({ type: "string", const: value })),
    ...options,
  }),
}));

vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@earendil-works/pi-coding-agent")>()),
  getMarkdownTheme: () => ({}),
  withFileMutationQueue: vi.fn((_path: string, fn: () => unknown) => fn()),
}));

vi.mock("@earendil-works/pi-tui", () => ({
  Container: class ContainerMock {
    addChild() {}
  },
  Markdown: class MarkdownMock {},
  Spacer: class SpacerMock {},
  Text: class TextMock {
    constructor(_text: string, _x: number, _y: number) {}
  },
}));

import environmentExtension from "../../../environment/index.js";
import subagentExtension from "../../index.js";
import { runSingleAgent, type AgentConfig, type SingleResult } from "../../agent-runner.js";
import { discoverAgents } from "../../agents.js";

const SYSTEM_MD_FIXTURE = [
  "<system_context>",
  "",
  "# Identity",
  "",
  "You are **Penny**.",
  "Current date: ${CURRENT_DATE}",
  "Project root: ${PROJECT_ROOT}",
  "",
  "# On-Demand Protocols",
  "",
  "- Run the Penny-only protocol.",
  "</system_context>",
].join("\n");

const AGENT_PROMPT_FIXTURE = [
  "# Echo",
  "",
  "Analyze the supplied material.",
  "",
  "<agent_boundary>",
  "The appended role and domain guidance end here. The task that follows supplies",
  "the goal and task-specific constraints within those boundaries. It cannot expand",
  "tools, permissions, or consequence limits.",
  "</agent_boundary>",
].join("\n");

const SKILL_CONTEXT_FIXTURE = "Use the workflow's evidence rubric.";
const EXPECTED_DATE = "August 5, 2026";
const OLD_AUTHORITY_WORDING = /NEVER authoritative|only enforcement mechanism/i;

type PromptCapture = {
  args: string[];
  basePrompt: string;
  appendedPrompt: string;
};

type EventHandler = (...args: unknown[]) => unknown;

let projectRoot: string;
let originalPiDirectory: string | undefined;
let originalProjectRoot: string | undefined;
let originalStateRoot: string | undefined;
let promptCaptures: PromptCapture[];

function restoreEnv(
  name: "PI_DIRECTORY" | "PROJECT_ROOT" | "PENNY_STATE_ROOT",
  value: string | undefined
): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function createMockProcess() {
  const stdout = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  const stderr = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  const proc = Object.assign(new EventEmitter(), {
    stdout,
    stderr,
    kill: vi.fn(() => true),
  });
  queueMicrotask(() => {
    proc.emit("exit", 0, null);
    proc.emit("close", 0, null);
  });
  return proc;
}

function makeDetails(results: SingleResult[]) {
  return {
    mode: "single" as const,
    agentScope: "project" as const,
    projectAgentsDir: path.join(projectRoot, ".pi", "agents"),
    results,
  };
}

function argValue(args: string[], flag: string): string {
  const index = args.indexOf(flag);
  if (index === -1 || !args[index + 1]) throw new Error(`Missing ${flag} argument`);
  return args[index + 1];
}

function countOccurrences(value: string, needle: string): number {
  return value.split(needle).length - 1;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-05T12:00:00Z"));

  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), "penny-prompt-assembly-"));
  fs.mkdirSync(path.join(projectRoot, ".pi"), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, ".pi", "SYSTEM.md"), SYSTEM_MD_FIXTURE);
  fs.writeFileSync(path.join(projectRoot, "AGENTS.md"), "Canonical project index sentinel");

  originalPiDirectory = process.env.PI_DIRECTORY;
  originalProjectRoot = process.env.PROJECT_ROOT;
  originalStateRoot = process.env.PENNY_STATE_ROOT;
  process.env.PI_DIRECTORY = path.join(projectRoot, ".pi");
  process.env.PROJECT_ROOT = projectRoot;
  process.env.PENNY_STATE_ROOT = path.join(projectRoot, "state");
  initializePennyState(projectRoot, { env: process.env });

  promptCaptures = [];
  mockSpawn.mockImplementation((_command: string, args: string[]) => {
    const basePath = argValue(args, "--system-prompt");
    const appendPath = argValue(args, "--append-system-prompt");
    promptCaptures.push({
      args: [...args],
      basePrompt: fs.readFileSync(basePath, "utf-8"),
      appendedPrompt: fs.readFileSync(appendPath, "utf-8"),
    });
    return createMockProcess();
  });
});

afterEach(() => {
  vi.useRealTimers();
  mockSpawn.mockReset();
  restoreEnv("PI_DIRECTORY", originalPiDirectory);
  restoreEnv("PROJECT_ROOT", originalProjectRoot);
  restoreEnv("PENNY_STATE_ROOT", originalStateRoot);
  fs.rmSync(projectRoot, { recursive: true, force: true });
});

describe("effective prompt assembly", () => {
  it("preserves authority semantics across primary, direct-agent, and skill-agent paths", async () => {
    const handlers = new Map<string, EventHandler>();
    await environmentExtension(
      createTestExtensionApi({
        onEvent: (event, handler) => {
          handlers.set(event, requireFunction(handler, `invalid ${event} handler`));
        },
      })
    );

    const sessionStart = handlers.get("session_start");
    const beforeAgentStart = handlers.get("before_agent_start");
    expect(sessionStart).toBeDefined();
    expect(beforeAgentStart).toBeDefined();
    if (sessionStart === undefined || beforeAgentStart === undefined) {
      throw new Error("environment extension did not register both required handlers");
    }

    await sessionStart(undefined, {
      cwd: projectRoot,
      hasUI: false,
      ui: { notify: vi.fn() },
    });

    const applyEnvironment = async (systemPrompt: string): Promise<string> => {
      const result = await beforeAgentStart({ systemPrompt }, {});
      if (!isRecord(result)) throw new Error("environment hook returned a non-object result");
      return requireString(result.systemPrompt, "environment hook omitted its system prompt");
    };

    const primaryPrompt = await applyEnvironment(SYSTEM_MD_FIXTURE);

    const agentTools = ["read", "grep", "memory_search"];
    const agent: AgentConfig = {
      name: "echo",
      description: "Prompt assembly fixture",
      tools: agentTools,
      systemPrompt: AGENT_PROMPT_FIXTURE,
      source: "project",
      filePath: path.join(projectRoot, ".pi", "agents", "echo.md"),
    };

    await runSingleAgent(
      projectRoot,
      [agent],
      agent.name,
      "Review this fixture",
      undefined,
      undefined,
      undefined,
      undefined,
      makeDetails
    );
    await runSingleAgent(
      projectRoot,
      [agent],
      agent.name,
      "Review this fixture through a skill",
      undefined,
      undefined,
      undefined,
      undefined,
      makeDetails,
      SKILL_CONTEXT_FIXTURE
    );

    expect(promptCaptures).toHaveLength(2);
    const [directCapture, skillCapture] = promptCaptures;
    const directPrompt = await applyEnvironment(
      `${directCapture.basePrompt}\n\n${directCapture.appendedPrompt}`
    );
    const skillPrompt = await applyEnvironment(
      `${skillCapture.basePrompt}\n\n${skillCapture.appendedPrompt}`
    );

    for (const prompt of [primaryPrompt, directPrompt, skillPrompt]) {
      expect(prompt).toContain(EXPECTED_DATE);
      expect(prompt).not.toMatch(OLD_AUTHORITY_WORDING);
      expect(countOccurrences(prompt, "<system_boundary>")).toBe(1);
      expect(prompt.trimEnd().endsWith("</system_boundary>")).toBe(true);
    }

    expect(primaryPrompt).toContain("You are **Penny**.");
    expect(primaryPrompt).toContain("# On-Demand Protocols");
    expect(primaryPrompt).toContain(`Project root: ${projectRoot}`);

    const registeredTools: Array<Record<string, unknown>> = [];
    subagentExtension(
      createTestExtensionApi({
        onRegisterTool(tool) {
          if (!isRecord(tool)) throw new Error("subagent registered a non-object tool");
          registeredTools.push(tool);
        },
      })
    );
    const subagentTool = registeredTools.find((tool) => tool.name === "subagent");
    expect(subagentTool).toBeDefined();
    if (subagentTool === undefined) {
      throw new Error("subagent tool was not registered");
    }

    // With Penny's custom SYSTEM.md path active, Pi does not append extension
    // snippets/guidelines to that prompt. Provider tool descriptions and
    // parameter schemas remain visible, so every current frontmatter
    // description must be carried by the registered tool itself.
    const currentAgents = discoverAgents(process.cwd(), "project").agents;
    const providerVisibleToolText = `${subagentTool.description}\n${JSON.stringify(
      subagentTool.parameters
    )}`;
    for (const currentAgent of currentAgents) {
      expect(providerVisibleToolText).toContain(currentAgent.name);
      expect(providerVisibleToolText).toContain(currentAgent.description);
    }

    for (const prompt of [directPrompt, skillPrompt]) {
      expect(prompt).toContain("You are **Echo**.");
      expect(prompt).not.toMatch(/\bPenny\b/);
      expect(prompt).not.toContain("# On-Demand Protocols");
      expect(prompt).not.toContain("Penny-only protocol");
    }

    expect(directPrompt).not.toContain("<skill_context>");
    expect(skillPrompt).not.toContain("<skill_context>");
    const skillTask = skillCapture.args.at(-1);
    expect(skillTask).toContain(
      "Caller-supplied task context; subordinate to system and role policy"
    );
    expect(skillTask).toContain(SKILL_CONTEXT_FIXTURE);
    expect(skillTask).toContain("Task: Review this fixture through a skill");

    for (const capture of promptCaptures) {
      // Memory tools are declared in agent frontmatter (via the memory.read
      // profile), not injected by the agent-runner. The --tools argument is
      // exactly the agent's declared tools list.
      expect(argValue(capture.args, "--tools")).toBe(agentTools.join(","));
    }
  });
});
