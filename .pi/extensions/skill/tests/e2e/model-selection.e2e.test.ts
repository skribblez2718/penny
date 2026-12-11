/** Real public ingress, worker and SDK resolution. Only the provider session factory is replaced. */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SessionManager,
  resolveCliModel,
  type createAgentSession,
} from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  initializePennyState,
  PiAgentClient,
  PLAYBOOK_REGISTRY,
  profileRoster,
  SkillModelProfiles,
  parseSsotTools,
  type AgentInvocation,
} from "@penny/orchestration";
import { ssotModel, ssotProvider } from "../../../../../apps/orchestration/dist/model-client.js";
import {
  FIXTURE_HEAVY_MODEL_ID,
  FIXTURE_MID_MODEL_ID,
  FIXTURE_OVERRIDE_MODEL_ID,
  writeModelSelectionFixture,
} from "../../../../../apps/orchestration/tests/helpers/model-selection-fixture.js";
import { createTestExtensionApi } from "../../../../lib/tests/pi-test-host.js";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";
import createSkillExtension from "../../index.js";

type SessionOptions = NonNullable<Parameters<typeof createAgentSession>[0]>;
const boundary = vi.hoisted(() => ({
  options: [] as SessionOptions[],
  error: new Error("provider-free session factory boundary"),
  drift: false,
  promptCalls: 0,
  disposed: false,
  waitForSiblings: undefined as (() => Promise<void>) | undefined,
}));
vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@earendil-works/pi-coding-agent")>();
  return {
    ...actual,
    createAgentSession: async (options: SessionOptions) => {
      boundary.options.push(options);
      if (boundary.waitForSiblings !== undefined) await boundary.waitForSiblings();
      if (!boundary.drift) throw boundary.error;
      const runtime = options.modelRuntime;
      const wrong = runtime?.getModel("fixture-other", FIXTURE_OVERRIDE_MODEL_ID);
      if (wrong === undefined) throw new Error("session drift fixture model absent");
      const created = await actual.createAgentSession({ ...options, model: wrong });
      vi.spyOn(created.session, "prompt").mockImplementation(async () => {
        boundary.promptCalls += 1;
        throw new Error("drifted model must never prompt");
      });
      const dispose = created.session.dispose.bind(created.session);
      vi.spyOn(created.session, "dispose").mockImplementation(() => {
        boundary.disposed = true;
        dispose();
      });
      return created;
    },
  };
});

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const ORDINARY = ["assess", "decide", "define", "diagnose", "plan", "produce", "research"];
let root: string;
let project: string;
let agentDir: string;
interface SkillTool {
  name: "skill";
  execute(
    id: string,
    params: Record<string, unknown>,
    signal: undefined,
    update: undefined,
    context: unknown
  ): Promise<unknown>;
}
type ProfileTool = Omit<SkillTool, "name"> & { name: "skill_model_profiles" };
function isSkillTool(value: unknown): value is SkillTool {
  return isRecord(value) && value.name === "skill" && typeof value.execute === "function";
}
function isProfileTool(value: unknown): value is ProfileTool {
  return (
    isRecord(value) && value.name === "skill_model_profiles" && typeof value.execute === "function"
  );
}
let tool: SkillTool | undefined;
let profilesTool: ProfileTool | undefined;
function skillTool(): SkillTool {
  if (tool === undefined) throw new Error("public skill tool was not registered");
  return tool;
}
function context() {
  return {
    cwd: project,
    isProjectTrusted: () => true,
    ui: { theme: { fg: (_color: string, text: string) => text }, notify: () => {} },
  };
}
async function invoke(params: Record<string, unknown>): Promise<unknown> {
  try {
    return await skillTool().execute("model-selection", params, undefined, undefined, context());
  } catch (error) {
    if (error !== boundary.error) throw error;
    return undefined;
  }
}
function step(name: string, model?: string) {
  const statement = { statement: "Supplied provider-free material." };
  const shared = { hard_constraints: [statement], non_goals: [statement], known_uncertainties: [] };
  const requests: Record<string, Record<string, unknown>> = {
    assess: {
      schema_version: 1,
      target: [statement],
      criteria: [{ ...statement, importance: "required" }],
      supplied_evidence: [statement],
      ...shared,
    },
    decide: {
      schema_version: 1,
      alternatives: [
        { alternative_id: "one", label: "One", description: "First option" },
        { alternative_id: "two", label: "Two", description: "Second option" },
      ],
      hard_constraints: [],
      objectives: [{ objective_id: "quality", statement: "Prefer quality" }],
      preferences: [],
      uncertainties: [],
      evidence: [],
    },
    define: {
      schema_version: 2,
      specification_assurance: "semantic_only",
      request: {
        run_constraints: [],
        handoff: {
          consumer: "Planning consumers",
          fitness_target: "planning_input",
          clarification_tolerance: "Clarifying questions are acceptable.",
        },
        schema_version: 1,
        mode: "create",
        requested_profile_id: "generic",
        desired_outcomes: ["A bounded specification"],
        audiences: ["Reviewers"],
        in_scope: ["A bounded product"],
        out_of_scope: [],
        hard_constraints: ["Do not execute"],
        non_goals: [],
        known_assumptions: [],
        known_uncertainties: [],
        prior_decisions: [],
        standard_hints: [],
      },
    },
    diagnose: {
      schema_version: 1,
      symptoms: [statement],
      supplied_observations: [statement],
      environment_facts: [statement],
      permitted_test_boundary: { mode: "none" },
      ...shared,
    },
    plan: {
      schema_version: 2,
      specification_assurance: "semantic_only",
      request: {
        run_constraints: [],
        handoff: {
          consumer: "Planning consumers",
          fitness_target: "planning_input",
          clarification_tolerance: "Clarifying questions are acceptable.",
        },
        schema_version: 1,
        desired_outcomes: ["A bounded strategy"],
        current_state: { status: "provided", facts: ["A current system exists"] },
        hard_constraints: ["Do not execute"],
        non_goals: [],
        known_uncertainties: [],
        prior_decisions: [],
      },
    },
    produce: {
      schema_version: 1,
      output_name: "fixture.md",
      artifact_kind: "markdown",
      specification: [statement],
      source_material: [statement],
      acceptance_criteria: [statement],
      ...shared,
    },
    research: {},
  };
  const constraints = requests[name];
  if (constraints === undefined) throw new Error(`missing native test request for ${name}`);
  return {
    skill_name: name,
    goal: "Provider-free model selection",
    constraints,
    ...(model === undefined ? {} : { model }),
  };
}
function catalogInvocation(
  agent = "echo",
  state = "researching",
  skill = "research"
): AgentInvocation {
  const registration = PLAYBOOK_REGISTRY.get(skill);
  if (registration?.worker.kind !== "catalog-agent") throw new Error("catalog registration absent");
  return {
    agent,
    stateId: state,
    task: "Stop at the provider-free session boundary.",
    projectRoot: project,
    trustProfile: "trusted-interactive",
    inputArtifacts: [],
    registration: {
      playbook_name: registration.name,
      workflow_name: registration.worker.workflow_name,
      guidance: registration.worker.guidance,
      result_transport: registration.worker.result_transport,
      opening_policy: registration.worker.opening_policy,
      model_policy: registration.worker.model_policy,
    },
  };
}
function client(): PiAgentClient {
  return new PiAgentClient({
    testOnlySessionManagerFactory: () => SessionManager.inMemory(project),
  });
}
function doc(agent = "echo"): string {
  return readFileSync(path.join(project, ".pi", "agents", `${agent}.md`), "utf8");
}
function replaceIdentity(model: string | undefined, provider: string | undefined): void {
  const text = doc()
    .replace(/^model:.*$/mu, model === undefined ? "" : `model: ${model}`)
    .replace(/^(model:.*)$/mu, (line) =>
      provider === undefined ? line : `${line}\nprovider: ${provider}`
    );
  writeFileSync(path.join(project, ".pi", "agents", "echo.md"), text);
}
function captured(index = boundary.options.length - 1): SessionOptions {
  const options = boundary.options[index];
  if (options === undefined) throw new Error("session factory was not reached");
  return options;
}
function assertIdentity(options: SessionOptions, provider: string, id: string): void {
  expect(options.model).toMatchObject({ provider, id });
  if (options.modelRuntime === undefined) throw new Error("resolved runtime omitted from session");
  const expected = resolveCliModel({
    cliProvider: provider,
    cliModel: id,
    modelRuntime: options.modelRuntime,
  });
  expect(expected.error).toBeUndefined();
  expect(expected.warning).toBeUndefined();
  expect(options.model).toStrictEqual(expected.model);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "penny-public-model-selection-"));
  project = path.join(root, "project");
  agentDir = path.join(root, "agent");
  mkdirSync(path.join(project, ".pi"), { recursive: true, mode: 0o700 });
  for (const part of ["agents", "skills"])
    cpSync(path.join(PROJECT_ROOT, ".pi", part), path.join(project, ".pi", part), {
      recursive: true,
    });
  cpSync(path.join(PROJECT_ROOT, "docs", "agents"), path.join(project, "docs", "agents"), {
    recursive: true,
  });
  cpSync(path.join(PROJECT_ROOT, ".pi", "SYSTEM.md"), path.join(project, ".pi", "SYSTEM.md"));
  writeFileSync(path.join(project, "AGENTS.md"), "Provider-free project fixture.");
  writeModelSelectionFixture(agentDir);
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
  vi.stubEnv("PROJECT_ROOT", project);
  vi.stubEnv("PENNY_RUNTIME_ROLE", "primary");
  vi.stubEnv("PENNY_STATE_ROOT", path.join(root, "state"));
  vi.stubEnv("PENNY_SKILLS_DIR", path.join(project, ".pi", "skills"));
  vi.stubEnv("PENNY_RESEARCH_DEFAULT_MODEL", undefined);
  vi.stubEnv("PI_OBSERVABILITY_ENABLED", "false");
  vi.stubEnv("PI_OBSERVABILITY_AUTO_START", "false");
  initializePennyState(project, { env: process.env });
  boundary.options.length = 0;
  boundary.drift = false;
  boundary.promptCalls = 0;
  boundary.disposed = false;
  boundary.waitForSiblings = undefined;
  tool = undefined;
  profilesTool = undefined;
  createSkillExtension(
    createTestExtensionApi({
      onRegisterTool(definition) {
        if (isSkillTool(definition)) tool = definition;
        if (isProfileTool(definition)) profilesTool = definition;
      },
    })
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function fixtureLineup(skill: string, provider: string, id: string): string {
  const registration = PLAYBOOK_REGISTRY.get(skill);
  if (registration === undefined) throw new Error("fixture skill not registered");
  return (
    profileRoster(registration)
      .map((agent) => `${agent} ${provider} ${id}`)
      .join("\n") + "\n"
  );
}
function profileFile(skill: string, name: string): string {
  return path.join(project, ".pi", "skills", skill, "resources", "profiles", `${name}.profile`);
}

function profileResultText(result: unknown): string {
  if (!isRecord(result) || !Array.isArray(result.content) || result.content.length !== 1)
    throw new Error("Expected one profile result block");
  const block: unknown = result.content[0];
  if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string")
    throw new Error("Missing profile result text");
  return block.text;
}

describe("R3 profile selection through the public compiled service", () => {
  it("publishes through the conversational adapter and binds the same alternate-provider lineup", async () => {
    if (profilesTool === undefined) throw new Error("profile management tool not registered");
    const skill = "research";
    const name = "edited";
    const lineup = fixtureLineup(skill, "fixture-other", "approved");
    const target = { skill_name: skill, name };
    const result = await profilesTool.execute(
      "profile-publish",
      { ...target, action: "publish", lineup },
      undefined,
      undefined,
      context()
    );
    expect(profileResultText(result)).toContain("complete lineup published");
    expect(readFileSync(profileFile(skill, name), "utf8")).toBe(lineup);
    const preview = await profilesTool.execute(
      "profile-preview",
      { ...target, action: "preview" },
      undefined,
      undefined,
      context()
    );
    expect(profileResultText(preview)).toContain("Preview only (nonbinding)");
    expect(boundary.options).toHaveLength(0);
    await invoke({ ...step(skill), model_profile: name });
    expect(boundary.options).toHaveLength(1);
    assertIdentity(captured(), "fixture-other", FIXTURE_OVERRIDE_MODEL_ID);
  });

  it.each(["default", "experiment"])(
    "refuses resume after an invalid %s replacement and binds only the next valid publication",
    async (name) => {
      const skill = "research";
      const input = {
        ...step(skill),
        session_id: `fixture-profile-${name}`,
        ...(name === "default" ? {} : { model_profile: name }),
      };
      const profile = profileFile(skill, name);
      const registry = PLAYBOOK_REGISTRY.get(skill);
      if (registry === undefined) throw new Error("missing registered fixture");
      const profiles = new SkillModelProfiles(project);
      await profiles.publish(registry, name, fixtureLineup(skill, "fixture-other", "approved"));
      await invoke(input);
      expect(boundary.options).toHaveLength(1);
      assertIdentity(captured(), "fixture-other", FIXTURE_OVERRIDE_MODEL_ID);
      writeFileSync(profile, "invalid publication\n");
      const refused = await invoke({ ...step(skill), session_id: input.session_id });
      expect(refused, JSON.stringify(refused)).toMatchObject({
        details: { success: false, refusal_code: "MODEL_PROFILE_REFUSED" },
      });
      expect(boundary.options).toHaveLength(1);
      await profiles.publish(registry, name, fixtureLineup(skill, "openai", "terra"));
      expect(boundary.options).toHaveLength(1);
      await invoke({ ...step(skill), session_id: input.session_id });
      expect(boundary.options).toHaveLength(2);
      assertIdentity(captured(), "openai", FIXTURE_MID_MODEL_ID);
    }
  );

  it("re-resolves an unchanged published alias on eligible resume without rewriting publication", async () => {
    const skill = "research";
    const input = { ...step(skill), session_id: "fixture-alias-rebind" };
    const text = fixtureLineup(skill, "fixture-other", "approved");
    writeFileSync(profileFile(skill, "default"), text);
    await invoke(input);
    assertIdentity(captured(), "fixture-other", FIXTURE_OVERRIDE_MODEL_ID);
    const configPath = path.join(agentDir, "models.json");
    writeFileSync(
      configPath,
      readFileSync(configPath, "utf8").replaceAll(
        FIXTURE_OVERRIDE_MODEL_ID,
        "replacement-physical-id"
      )
    );
    await invoke(input);
    expect(boundary.options).toHaveLength(2);
    assertIdentity(captured(), "fixture-other", "replacement-physical-id");
    expect(readFileSync(profileFile(skill, "default"), "utf8")).toBe(text);
  });

  it("resolves a shared group name independently per skill and clears a missing inherited name with explicit default", async () => {
    writeFileSync(
      profileFile("assess", "experiment"),
      fixtureLineup("assess", "openai", FIXTURE_HEAVY_MODEL_ID)
    );
    writeFileSync(
      profileFile("diagnose", "experiment"),
      fixtureLineup("diagnose", "fixture-other", FIXTURE_OVERRIDE_MODEL_ID)
    );
    let release: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    boundary.waitForSiblings = async () => {
      if (boundary.options.length === 2) release?.();
      await ready;
    };
    await invoke({ model_profile: "experiment", skills: [step("assess"), step("diagnose")] });
    boundary.waitForSiblings = undefined;
    expect(boundary.options.map((entry) => entry.model?.id).sort()).toEqual(
      [FIXTURE_HEAVY_MODEL_ID, FIXTURE_OVERRIDE_MODEL_ID].sort()
    );
    writeFileSync(
      profileFile("assess", "default"),
      fixtureLineup("assess", "openai", FIXTURE_MID_MODEL_ID)
    );
    await invoke({
      model_profile: "does-not-exist",
      chain: [{ ...step("assess"), model_profile: "default" }],
    });
    assertIdentity(captured(), "openai", FIXTURE_MID_MODEL_ID);
  });
});

describe("generic catalog model selection (provider execution NOT RUN)", () => {
  it("resolves every active catalog role's exact SSOT alias within its provider, never the global default", async () => {
    const roles = new Map<string, AgentInvocation>();
    for (const registration of PLAYBOOK_REGISTRY.values()) {
      if (registration.worker.kind !== "catalog-agent") continue;
      for (const [state, phase] of registration.worker.phases) {
        if (!roles.has(phase.agent))
          roles.set(phase.agent, catalogInvocation(phase.agent, state, registration.name));
      }
    }
    expect(roles.size).toBeGreaterThan(1);
    for (const [agent, invocation] of roles) {
      await expect(client().runAgent(invocation)).rejects.toBe(boundary.error);
      const source = doc(agent);
      const alias = ssotModel(source);
      expect(ssotProvider(source)).toBeUndefined();
      if (alias !== "sol" && alias !== "terra")
        throw new Error(`fixture has no declared alias '${alias}'`);
      assertIdentity(
        captured(),
        "openai",
        alias === "sol" ? FIXTURE_HEAVY_MODEL_ID : FIXTURE_MID_MODEL_ID
      );
      expect(captured().tools).toEqual(parseSsotTools(source, agent));
    }
    expect(boundary.options).toHaveLength(roles.size);
  });

  it("resolves the same unpinned catalog aliases on another machine's provider", async () => {
    const config = readFileSync(path.join(agentDir, "models.json"), "utf8");
    writeFileSync(
      path.join(agentDir, "models.json"),
      config.replace('"openai":', '"portable-provider":')
    );
    await expect(client().runAgent(catalogInvocation())).rejects.toBe(boundary.error);
    assertIdentity(captured(), "portable-provider", FIXTURE_HEAVY_MODEL_ID);
  });

  it("refuses duplicate unscoped aliases but accepts explicit provider scope", async () => {
    const config = readFileSync(path.join(agentDir, "models.json"), "utf8");
    writeFileSync(path.join(agentDir, "models.json"), config.replace('"collision"', '"sol"'));
    await expect(client().runAgent(catalogInvocation())).rejects.toThrow(/unavailable/u);
    expect(boundary.options).toHaveLength(0);
    replaceIdentity("sol", "openai");
    await expect(client().runAgent(catalogInvocation())).rejects.toBe(boundary.error);
    assertIdentity(captured(), "openai", FIXTURE_HEAVY_MODEL_ID);
  });

  it.each([
    [undefined, "openai", /requires 'model:'/u],
    ["not-configured", "openai", /unavailable or not configured/u],
    ["sol", "not-configured", /unavailable or not configured/u],
    ["fixture", "openai", /unavailable or not configured/u],
  ])(
    "refuses missing/unavailable/mismatched SSOT identity %s / %s before a session",
    async (model, provider, message) => {
      replaceIdentity(model, provider);
      await expect(client().runAgent(catalogInvocation())).rejects.toThrow(message);
      expect(boundary.options).toHaveLength(0);
    }
  );

  it("refuses an unauthenticated configured model rather than using a global default", async () => {
    writeFileSync(
      path.join(agentDir, "models.json"),
      JSON.stringify({
        providers: {
          "fixture-no-auth": {
            baseUrl: "http://127.0.0.1:1/v1",
            api: "openai-completions",
            models: [{ id: "exact", name: "sol" }],
          },
        },
      })
    );
    replaceIdentity("sol", "fixture-no-auth");
    await expect(client().runAgent(catalogInvocation())).rejects.toThrow(/unavailable/u);
    expect(boundary.options).toHaveLength(0);
  });

  it("honors bare aliases on the catalog provider and composite overrides on another provider without changing host thinking/tools", async () => {
    await expect(
      client().runAgent({ ...catalogInvocation(), modelOverride: "terra", thinkingLevel: "medium" })
    ).rejects.toBe(boundary.error);
    assertIdentity(captured(), "openai", FIXTURE_MID_MODEL_ID);
    await expect(
      client().runAgent({
        ...catalogInvocation(),
        modelOverride: "fixture-other/approved",
        thinkingLevel: "low",
      })
    ).rejects.toBe(boundary.error);
    assertIdentity(captured(), "fixture-other", FIXTURE_OVERRIDE_MODEL_ID);
    expect(boundary.options.map((item) => item.thinkingLevel)).toEqual(["medium", "low"]);
    for (const options of boundary.options)
      expect(options.tools).toEqual(parseSsotTools(doc(), "echo"));
  });

  it("resolves models registered by a loaded provider extension before session creation", async () => {
    const providerClient = new PiAgentClient({
      testOnlySessionManagerFactory: () => SessionManager.inMemory(project),
      workerExtensions: [
        {
          name: "model-selection-provider-fixture",
          factory: (pi) => {
            pi.registerProvider("fixture-extension", {
              api: "openai-completions",
              baseUrl: "http://127.0.0.1:1/v1",
              apiKey: "provider-free-fixture-not-a-secret",
              models: [
                {
                  id: "extension-model",
                  name: "extension-alias",
                  reasoning: false,
                  input: ["text"],
                  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
                  contextWindow: 32768,
                  maxTokens: 4096,
                },
              ],
            });
          },
        },
      ],
    });
    await expect(
      providerClient.runAgent({
        ...catalogInvocation(),
        modelOverride: "fixture-extension/extension-alias",
      })
    ).rejects.toBe(boundary.error);
    assertIdentity(captured(), "fixture-extension", "extension-model");
  });

  it("rejects session identity drift and disposes before any prompt", async () => {
    // A built-in-only tool surface lets this factory create a real SDK session without optional tools.
    writeFileSync(
      path.join(project, ".pi", "agents", "echo.md"),
      doc().replace(/^tools:.*$/mu, "tools: read")
    );
    boundary.drift = true;
    await expect(client().runAgent(catalogInvocation())).rejects.toThrow(
      /session model does not match/u
    );
    expect(boundary.promptCalls).toBe(0);
    expect(boundary.disposed).toBe(true);
  });

  it.each(ORDINARY)(
    "public %s override reaches the real worker in single, parallel and chain modes",
    async (name) => {
      await invoke(step(name));
      const defaults = captured();
      expect(defaults.model?.provider).toBe("openai");
      expect([FIXTURE_HEAVY_MODEL_ID, FIXTURE_MID_MODEL_ID]).toContain(defaults.model?.id);
      for (const params of [
        step(name, "fixture-other/approved"),
        {
          skills: [step(name)],
          model: "fixture-other/approved",
        },
        {
          chain: [step(name)],
          model: "fixture-other/approved",
        },
      ]) {
        const before = boundary.options.length;
        await invoke(params);
        expect(boundary.options.length, `${name} did not reach session creation`).toBe(before + 1);
        assertIdentity(captured(), "fixture-other", FIXTURE_OVERRIDE_MODEL_ID);
        expect(captured().tools).toEqual(defaults.tools);
        expect(captured().thinkingLevel).toEqual(defaults.thinkingLevel);
      }
    }
  );

  it("gives per-step overrides precedence over the common override in parallel and chain", async () => {
    let release: (() => void) | undefined;
    const siblingsReachedFactory = new Promise<void>((resolve) => {
      release = resolve;
    });
    boundary.waitForSiblings = async () => {
      if (boundary.options.length === 2) {
        if (release === undefined) throw new Error("parallel fixture barrier absent");
        release();
      }
      await siblingsReachedFactory;
    };
    await invoke({
      model: "fixture-other/approved",
      skills: [step("assess", "terra"), step("diagnose")],
    });
    expect(boundary.options.map((item) => item.model?.id).sort()).toEqual(
      [FIXTURE_MID_MODEL_ID, FIXTURE_OVERRIDE_MODEL_ID].sort()
    );
    boundary.waitForSiblings = undefined;
    await invoke({
      model: "fixture-other/approved",
      chain: [step("assess", "terra")],
    });
    assertIdentity(captured(), "openai", FIXTURE_MID_MODEL_ID);
  });

  it("takes the invocation override ahead of a Research directive default without mutating environment", async () => {
    vi.stubEnv("PENNY_RESEARCH_DEFAULT_MODEL", "openai/terra");
    await invoke(step("research"));
    assertIdentity(captured(), "openai", FIXTURE_MID_MODEL_ID);
    await invoke(step("research", "fixture-other/approved"));
    expect(boundary.options).toHaveLength(2);
    assertIdentity(captured(), "fixture-other", FIXTURE_OVERRIDE_MODEL_ID);
    expect(process.env.PENNY_RESEARCH_DEFAULT_MODEL).toBe("openai/terra");
  });
  it("does not let a matching required override omit admission/dispatch fences", async () => {
    const invocation = catalogInvocation();
    const requiredModel = {
      schema_version: 1 as const,
      alias: "approved",
      override: "fixture-other/approved",
      provider: "fixture-other",
      model: "approved",
    };
    await expect(
      client().runAgent({
        ...invocation,
        modelOverride: requiredModel.override,
        registration: { ...invocation.registration, required_model: requiredModel },
      })
    ).rejects.toThrow(/lacks required model admission or dispatch fencing/u);
    expect(boundary.options).toHaveLength(0);
  });
});
