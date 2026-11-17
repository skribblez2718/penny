import { mkdirSync, writeFileSync, readdirSync, readFileSync, cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { vi } from "vitest";
import { parseJson } from "../../../../lib/tests/test-narrowers.js";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { fauxProvider, InMemoryCredentialStore, InMemoryModelsStore } from "@earendil-works/pi-ai";
import {
  createAgentSession,
  createEventBus,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import {
  initializePennyState,
  OrchestrationService,
} from "../../../../../apps/orchestration/dist/index.js";
import { canonicalBrowserNetworkAllowlist } from "../../../../../apps/orchestration/dist/browser-policy-carrier.js";
import {
  requestBrowserDispatcher,
  type BrowserDispatcher,
  type BrowserInProcessJoin,
} from "../../../../../apps/orchestration/dist/browser-dispatcher.js";
import {
  CORE_ONLY_REGISTRATION,
  CoreOnlyPlaybook,
} from "../../../../../apps/orchestration/tests/fixtures/core-only-playbook.js";
import type { RunContext } from "../../../../../apps/orchestration/dist/context.js";
import {
  validateDirective,
  type Directive,
  type LivenessTerminalReason,
  type LivenessSnapshotV1,
} from "../../../../../apps/orchestration/dist/contracts.js";
import browserExtension from "../../index.js";
import { BrowserManager } from "../../browser.js";
import { BrowserOwnerManagement } from "../../owner-management.js";
import { BrowserRoleBindings } from "../../owner-provisioning.js";
import { browserOwnerProfileBinding } from "../../owner-host.js";
import { provisionOwnerProfile } from "../../profile-owner.js";
import { provisionAdmissionFixture, fixtureNodeLoader } from "./owner-admission-fixture.js";
import type { PersistentFixture } from "./persistent-fixture.js";

export const registeredTools = [
  "browser_navigate",
  "browser_evaluate",
  "browser_list_tabs",
  "browser_switch_tab",
  "browser_close_page",
  "browser_close",
];
export function registeredObservations(directory: string): Record<string, unknown>[] {
  return readdirSync(directory)
    .flatMap((file) =>
      readFileSync(join(directory, file), "utf8")
        .trim()
        .split("\n")
        .map((line) => {
          const value: unknown = JSON.parse(line);
          if (typeof value !== "object" || value === null || Array.isArray(value))
            throw new Error("Invalid fixture observation");
          return Object.fromEntries(Object.entries(value));
        })
    )
    .sort((left, right) => {
      if (typeof left.at !== "number" || typeof right.at !== "number")
        throw new Error("Missing fixture chronology");
      return left.at - right.at;
    });
}
export function registeredToolResults(directory: string) {
  const schema = Type.Array(
    Type.Object(
      {
        toolName: Type.String(),
        isError: Type.Boolean(),
        content: Type.Array(
          Type.Object(
            { type: Type.Literal("text"), text: Type.String() },
            { additionalProperties: true }
          )
        ),
      },
      { additionalProperties: true }
    )
  );
  return registeredObservations(directory)
    .filter((row) => row.event === "results")
    .flatMap((row) => {
      if (!Value.Check(schema, row.results)) throw new Error("Invalid fixture tool results");
      return row.results;
    });
}
export function registeredToolBodies(directory: string, name: string): unknown[] {
  return registeredToolResults(directory)
    .filter((row) => row.toolName === name)
    .map((row) => parseJson(row.content.map((part) => part.text).join("\n")));
}
class BrowserFixturePlaybook extends CoreOnlyPlaybook {
  constructor(private readonly role: string) {
    super();
  }
  terminalizeLiveness(
    context: RunContext,
    reason: LivenessTerminalReason,
    snapshot: LivenessSnapshotV1
  ): Directive {
    const cancelled = super.cancel(context, reason);
    if (cancelled.action !== "cancelled") throw new Error("fixture cancellation missing");
    const next = validateDirective({
      ...cancelled,
      action: "incomplete",
      status: "incomplete",
      result: { ...cancelled.result, liveness: snapshot },
    });
    context.status = "incomplete";
    context.stateId = "incomplete";
    context.pendingDirective = next;
    context.terminalDirective = next;
    return next;
  }
  override dispatch(context: RunContext): Directive {
    const original = super.dispatch(context);
    if (original.action !== "invoke_agent") throw new Error("fixture dispatch missing");
    const directive = validateDirective({
      ...original,
      agent: this.role,
      task: context.goal,
      output_artifact: { ...original.output_artifact, producer: `agent:${this.role}` },
    });
    context.pendingDirective = directive;
    return directive;
  }
}
export async function registeredFixture(
  f: PersistentFixture,
  selected = true,
  projection?: "hidden" | "transformed" | "startup" | "loader" | "model" | "prompt" | "deferred",
  unrestrictedCeiling = false
) {
  const primary = provisionAdmissionFixture(f, "primary");
  const cwd = primary.catalogCwd;
  const repository = fileURLToPath(new URL("../../../../../", import.meta.url));
  cpSync(join(repository, ".pi/agents"), join(cwd, ".pi/agents"), { recursive: true });
  cpSync(join(repository, ".pi/skills/define"), join(cwd, ".pi/skills/define"), {
    recursive: true,
  });
  const selectedTools =
    projection === "deferred" || projection === "hidden"
      ? [...registeredTools, "fixture_loadout", "fixture_deferred"]
      : registeredTools;
  primary.primaryTools = selectedTools;
  if (unrestrictedCeiling) {
    primary.config.networkAllowlist = [];
    primary.identity.profileId = "unrestricted-anchor";
    provisionOwnerProfile(
      { stateRoot: primary.stateRoot, identity: primary.identity },
      browserOwnerProfileBinding(primary)
    );
  }
  primary.channel = { ...primary.channel, idleMs: 40000, requestMs: 30000 };
  primary.execution = { ...primary.execution, operationMs: 20000 };
  for (const name of ["synthetic", "other"])
    writeFileSync(
      join(cwd, ".pi/agents", `${name}.md`),
      `---\nname: ${name}\ndescription: Registered fixture\ntools: ${selectedTools.join(",")}\nmodel: registered-browser\nprovider: faux\n---\nYou are a controlled browser fixture.\n<agent_boundary>\n`
    );
  writeFileSync(
    join(cwd, ".pi/SYSTEM.md"),
    "<system_context>\nYou are **Penny**.\n# On-Demand Protocols\nFixture only.\n</system_context>"
  );
  writeFileSync(join(cwd, "AGENTS.md"), "# Controlled fixture\n");
  writeFileSync(
    join(cwd, ".pi/settings.json"),
    JSON.stringify({
      compaction: { enabled: true, keepRecentTokens: 64 },
      retry: { enabled: false },
      cacheWarming: "off",
    })
  );
  mkdirSync(join(cwd, ".pi/extensions"));
  const observations = join(f.root, "observations");
  mkdirSync(observations);
  writeFileSync(
    join(cwd, ".pi/extensions/browser.ts"),
    `export { default } from ${JSON.stringify(fileURLToPath(new URL("../../index.ts", import.meta.url)))};\n`
  );
  writeFileSync(
    join(cwd, ".pi/extensions/fixture.ts"),
    `import { registeredProviderFixture } from ${JSON.stringify(fileURLToPath(new URL("./registered-provider-fixture.ts", import.meta.url)))}; export default registeredProviderFixture(${JSON.stringify({ origin: f.origin, observations, projection })});\n`
  );
  const env = {
    PENNY_STATE_ROOT: primary.stateRoot,
    PROJECT_ROOT: cwd,
    PI_DIRECTORY: join(cwd, ".pi"),
    PI_CODING_AGENT_DIR: join(f.root, "agent"),
  };
  initializePennyState(cwd, { env });
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.stubEnv("PENNY_RUNTIME_ROLE", undefined);
  const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(cwd);
  writeFileSync(
    join(cwd, ".env"),
    Object.entries({
      BROWSER_EXECUTABLE_PATH: primary.config.browserPath,
      BROWSER_HEADLESS: true,
      BROWSER_TIMEOUT: primary.config.timeout,
      BROWSER_NETWORK_ALLOWLIST: primary.config.networkAllowlist.join(","),
      BROWSER_ENABLE_VISION: true,
      BROWSER_ENABLE_NETWORK: true,
      BROWSER_ALLOW_UNSAFE: false,
      BROWSER_ENABLE_DEVTOOLS: true,
      BROWSER_ENABLE_STORAGE: true,
      BROWSER_IGNORE_HTTPS_ERRORS: primary.config.ignoreHTTPSErrors,
      BROWSER_DOWNLOAD_DIR: primary.config.downloadDir,
      BROWSER_OUTPUT_DIR: primary.config.outputDir,
    })
      .map(([key, value]) => `${key}=${value}`)
      .join("\n")
  );
  const management = new BrowserOwnerManagement(primary.stateRoot, "provision");
  management.provision("primary", primary, cwd);
  using roles = new BrowserRoleBindings(
    {
      stateRoot: primary.stateRoot,
      namespace: primary.identity.namespace,
      catalogCwd: cwd,
      primaryTools: selectedTools,
    },
    "provision"
  );
  for (const name of ["synthetic", "other"]) {
    const binding = roles.provision({ kind: "catalog", name });
    for (const purpose of ["browsing", "application-test"] as const) {
      const role = {
        ...primary,
        config: { ...primary.config, networkAllowlist: [f.origin] },
        identity: {
          ...primary.identity,
          role: binding.role,
          purpose,
          profileId: `${name}-${purpose}`,
        },
      };
      provisionOwnerProfile(
        { stateRoot: role.stateRoot, identity: role.identity },
        browserOwnerProfileBinding(role)
      );
      management.provision(`${name}-${purpose}`, role, cwd);
    }
  }
  const primaryTest = {
    ...primary,
    identity: {
      ...primary.identity,
      purpose: "application-test" as const,
      profileId: "primary-test",
    },
  };
  provisionOwnerProfile(
    { stateRoot: primary.stateRoot, identity: primaryTest.identity },
    browserOwnerProfileBinding(primaryTest)
  );
  management.provision("primary-test", primaryTest, cwd);
  const events = createEventBus();
  const settingsManager = SettingsManager.inMemory({
    retry: { enabled: false },
    cacheWarming: "off",
  });
  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsStore: new InMemoryModelsStore(),
    modelsPath: null,
    refreshOnCreate: false,
    allowModelNetwork: false,
  });
  const faux = fauxProvider({ tokensPerSecond: 0 });
  modelRuntime.registerNativeProvider(faux.provider);
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir: env.PI_CODING_AGENT_DIR,
    eventBus: events,
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noThemes: true,
    noPromptTemplates: true,
    noContextFiles: true,
    extensionFactories: [browserExtension],
  });
  await resourceLoader.reload();
  const { session } = await createAgentSession({
    cwd,
    agentDir: env.PI_CODING_AGENT_DIR,
    settingsManager,
    resourceLoader,
    modelRuntime,
    model: faux.getModel(),
    sessionManager: SessionManager.inMemory(cwd),
    tools:
      !selected && unrestrictedCeiling
        ? [...registeredTools, "browser_set_proxy"]
        : registeredTools,
  });
  if (selected) session.extensionRunner.setFlagValue("browser-primary", "primary");
  session.extensionRunner.setFlagValue("browser-test-profile", "primary-test");
  await session.bindExtensions({
    mode: "print",
    onError: (error) => {
      throw new Error(error.error);
    },
  });
  const port = requestBrowserDispatcher(events, session.sessionManager);
  if (port === undefined) throw new Error("Native root dispatcher missing");
  const joins: BrowserInProcessJoin[] = [];
  const capturePort: BrowserDispatcher = async (request, signal) => {
    const lease = await port(request, signal);
    if (lease === null) return null;
    return {
      ...lease,
      join() {
        const joined = lease.join?.();
        if (joined === undefined) throw new Error("Fixture in-process join missing");
        joins.push(joined);
        return joined;
      },
    };
  };
  const started = new Set<string>();
  const services = new Set<OrchestrationService>();
  let sequence = 0;
  const service = (
    options: {
      role?: string;
      subset?: readonly string[];
      policy?: readonly string[];
      dispatcher?: BrowserDispatcher;
      independent?: boolean;
    } = {}
  ) => {
    const role = options.role ?? "synthetic";
    const guidance = { skill_root: ".pi/agents", resolution: "per_agent" as const };
    const baseWorker = CORE_ONLY_REGISTRATION.worker;
    if (baseWorker.kind !== "catalog-agent") throw new Error("Fixture catalog worker missing");
    const registration = {
      ...CORE_ONLY_REGISTRATION,
      contract: { ...CORE_ONLY_REGISTRATION.contract, guidance },
      worker: {
        ...baseWorker,
        kind: "catalog-agent" as const,
        guidance,
        phases: new Map([
          [
            "planning",
            {
              agent: role,
              result_schema_id: "penny.test.core-only-summary",
              result_schema_version: 1 as const,
              schema: Type.Object({ complete: Type.Boolean() }, { additionalProperties: false }),
              ...(options.subset === undefined ? {} : { allowed_tools: options.subset }),
              ...(options.policy === undefined
                ? {}
                : { browser_network_allowlist: canonicalBrowserNetworkAllowlist(options.policy) }),
            },
          ],
        ]),
      },
      construct: () => new BrowserFixturePlaybook(role),
    };
    const result = new OrchestrationService({
      projectRoot: cwd,
      env,
      playbookName: registration.name,
      playbookRegistration: registration,
      enableChildWorkflows: false,
      ...(options.independent ? {} : { browserDispatcher: options.dispatcher ?? capturePort }),
    });
    services.add(result);
    return result;
  };
  const request = (goal: string) => ({
    schema_version: 2,
    action: "start",
    identity: {
      schema_version: 2,
      run_id: `registered-${++sequence}`,
      session_id: `session-${sequence}`,
      playbook: CORE_ONLY_REGISTRATION.name,
      engine_owner: "typescript",
    },
    goal,
    constraints: {},
    project_root: cwd,
    trust_profile: "trusted-interactive",
  });
  return {
    primary,
    joins,
    management,
    session,
    port,
    observations,
    cwd,
    service,
    request,
    async run(goal: string, options: Parameters<typeof service>[0] = {}, signal?: AbortSignal) {
      const s = service(options);
      try {
        return await s.execute(request(goal), signal);
      } finally {
        s.close();
        services.delete(s);
      }
    },
    async select(mode: "disposable" | "check" | "test" | "persistent") {
      await session.prompt(`/browser-use ${mode}`);
    },
    async start(id = "synthetic-browsing") {
      await management.start(id, {
        bootstrapPolicy: { ...primary.channel, requestMs: 15000 },
        nodeExecutable: process.execPath,
        typescriptLoader: fixtureNodeLoader(),
        hostCwd: cwd,
        hostEnvironment: {},
      });
      started.add(id);
    },
    async close() {
      try {
        for (const s of services) s.close();
        await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
      } finally {
        try {
          for (const id of started) await management.stop(id);
        } finally {
          session.dispose();
          management.close();
          cwdSpy.mockRestore();
          vi.unstubAllEnvs();
          await BrowserManager.resetForTesting();
        }
      }
    },
  };
}
