import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { describe, it, expect, vi } from "vitest";
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fauxProvider, InMemoryCredentialStore, InMemoryModelsStore } from "@earendil-works/pi-ai";
import {
  createAgentSession,
  createEventBus,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { initializePennyState } from "../../../../../apps/orchestration/dist/index.js";
import {
  requestBrowserDispatcher,
  type BrowserDispatcher,
} from "../../../../../apps/orchestration/dist/browser-dispatcher.js";
import { BrowserCaller } from "../../../../../apps/orchestration/dist/browser-caller.js";
import {
  BrowserOwnerClient,
  PreparedBrowserOwnerDispatch,
} from "../../../../../apps/orchestration/dist/browser-owner-client.js";
import {
  runSingleAgent,
  getFinalOutput,
  type SingleResult,
} from "../../../subagent/agent-runner.js";
import { discoverAgents } from "../../../subagent/agents.js";
import browserExtension from "../../index.js";
import { BrowserManager } from "../../browser.js";
import { BrowserOwnerManagement } from "../../owner-management.js";
import { BrowserRoleBindings } from "../../owner-provisioning.js";
import { browserOwnerProfileBinding, type BrowserOwnerHostConfig } from "../../owner-host.js";
import { provisionOwnerProfile } from "../../profile-owner.js";
import {
  persistentFixture,
  fixtureWithin,
  type PersistentFixture,
} from "../helpers/persistent-fixture.js";
import {
  provisionAdmissionFixture,
  fixtureNodeLoader,
} from "../helpers/owner-admission-fixture.js";

function toolText(result: SingleResult, name: string): string {
  return result.messages
    .filter((message) => message.role === "toolResult" && message.toolName === name)
    .flatMap((message) =>
      typeof message.content === "string"
        ? [message.content]
        : (message.content ?? []).flatMap((part) =>
            part.type === "text" && typeof part.text === "string" ? [part.text] : []
          )
    )
    .join("\n");
}
const tools = ["browser_navigate", "browser_evaluate", "browser_list_tabs", "browser_screenshot"];
function observations(directory: string): Array<Record<string, unknown>> {
  return readdirSync(directory).flatMap((file) =>
    readFileSync(join(directory, file), "utf8")
      .trim()
      .split("\n")
      .map((line) => {
        const value: unknown = JSON.parse(line);
        if (typeof value !== "object" || value === null || Array.isArray(value))
          throw new Error("Invalid fixture observation");
        return Object.fromEntries(Object.entries(value));
      })
  );
}
async function fixture(
  f: PersistentFixture,
  selected: boolean,
  tests = false,
  projection?: "hidden" | "transformed" | "deferred"
) {
  const selectedTools =
    projection === "hidden" || projection === "deferred"
      ? [...tools, "synthetic_loadout", "synthetic_deferred"]
      : tools;
  const primary = provisionAdmissionFixture(f, "primary");
  const cwd = primary.catalogCwd;
  writeFileSync(
    join(cwd, ".pi", "agents", "synthetic.md"),
    `---\nname: synthetic\ndescription: Direct fixture\ntools: ${selectedTools.join(",")}\nmodel: direct-browser\nprovider: faux\n---\nYou are a synthetic direct browser worker.\n<agent_boundary>\n`
  );
  writeFileSync(
    join(cwd, ".pi", "SYSTEM.md"),
    "<system_context>\nYou are **Penny**.\n# On-Demand Protocols\nFixture only.\n</system_context>"
  );
  writeFileSync(join(cwd, "AGENTS.md"), "# Synthetic direct fixture\n");
  mkdirSync(join(cwd, ".pi", "extensions"));
  const helper = fileURLToPath(new URL("../helpers/direct-child-fixture.ts", import.meta.url));
  const browser = fileURLToPath(new URL("../../index.ts", import.meta.url));
  const observationDir = join(f.root, "observations");
  mkdirSync(observationDir);
  writeFileSync(
    join(cwd, ".pi", "extensions", "browser.ts"),
    `export { default } from ${JSON.stringify(browser)};\n`
  );
  writeFileSync(
    join(cwd, ".pi", "extensions", "fixture.ts"),
    `import { directChildFixture } from ${JSON.stringify(helper)}; export default directChildFixture(${JSON.stringify({ origin: f.origin, observations: observationDir, projection })});\n`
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
  primary.primaryTools = selectedTools;
  primary.channel = { ...primary.channel, idleMs: 40000, requestMs: 30000 };
  primary.execution = { ...primary.execution, operationMs: 20000 };
  writeFileSync(
    join(cwd, ".env"),
    Object.entries({
      BROWSER_EXECUTABLE_PATH: primary.config.browserPath,
      BROWSER_HEADLESS: primary.config.headless,
      BROWSER_TIMEOUT: primary.config.timeout,
      BROWSER_NETWORK_ALLOWLIST: primary.config.networkAllowlist.join(","),
      BROWSER_ENABLE_VISION: true,
      BROWSER_ENABLE_DEVTOOLS: true,
      BROWSER_ENABLE_NETWORK: true,
      BROWSER_ENABLE_STORAGE: true,
      BROWSER_ALLOW_UNSAFE: false,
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
      catalogCwd: cwd,
      namespace: primary.identity.namespace,
      primaryTools: selectedTools,
    },
    "provision"
  );
  const binding = roles.provision({ kind: "catalog", name: "synthetic" });
  const role: BrowserOwnerHostConfig = {
    ...primary,
    identity: { ...primary.identity, role: binding.role },
  };
  provisionOwnerProfile(
    { stateRoot: role.stateRoot, identity: role.identity },
    browserOwnerProfileBinding(role)
  );
  management.provision("role", role, cwd);
  if (tests) {
    for (const [id, config] of [
      ["primary-test", primary],
      ["role-test", role],
    ] as const) {
      const test = {
        ...config,
        identity: {
          ...config.identity,
          purpose: "application-test" as const,
          profileId: `${id}-state`,
        },
      };
      provisionOwnerProfile(
        { stateRoot: config.stateRoot, identity: test.identity },
        browserOwnerProfileBinding(test)
      );
      management.provision(id, test, cwd);
    }
  }
  const eventBus = createEventBus();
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
    eventBus,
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
    tools: selectedTools,
  });
  if (selected) session.extensionRunner.setFlagValue("browser-primary", "primary");
  if (tests) session.extensionRunner.setFlagValue("browser-test-profile", "primary-test");
  await session.bindExtensions({
    mode: "print",
    onError: (error) => {
      throw new Error(error.error);
    },
  });
  const port = requestBrowserDispatcher(eventBus, session.sessionManager);
  if (port === undefined) throw new Error("Root SDK did not supply dispatcher");
  const agents = discoverAgents(cwd, "project").agents;
  const ownedRuns = new Set<Promise<SingleResult>>();
  const cancellation = new AbortController();
  const run = (scenario: string, signal?: AbortSignal, dispatch: BrowserDispatcher = port) => {
    const work = runSingleAgent(
      cwd,
      agents,
      "synthetic",
      scenario,
      undefined,
      undefined,
      signal === undefined ? cancellation.signal : AbortSignal.any([signal, cancellation.signal]),
      undefined,
      (results) => ({
        mode: "single",
        agentScope: "project",
        projectAgentsDir: join(cwd, ".pi", "agents"),
        results,
      }),
      undefined,
      undefined,
      undefined,
      env,
      undefined,
      dispatch
    );
    ownedRuns.add(work);
    void work.finally(() => ownedRuns.delete(work));
    return work;
  };
  const started = new Set<string>();
  return {
    primary,
    role,
    management,
    session,
    run,
    port,
    observationDir,
    async start(id = "role") {
      await management.start(id, {
        bootstrapPolicy: { ...role.channel, requestMs: 15000 },
        nodeExecutable: process.execPath,
        typescriptLoader: fixtureNodeLoader(),
        hostCwd: cwd,
        hostEnvironment: {},
      });
      started.add(id);
    },
    async close() {
      try {
        cancellation.abort();
        await Promise.all(ownedRuns);
        try {
          await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
        } finally {
          for (const id of started) await management.stop(id);
          expect(faux.state.callCount).toBe(0);
        }
      } finally {
        session.dispose();
        management.close();
        cwdSpy.mockRestore();
        vi.unstubAllEnvs();
        await BrowserManager.resetForTesting();
      }
    },
  };
}
const browserDescribe = isBrowserTestEnabled(process.env) ? describe : describe.skip;
browserDescribe("DIRECT-JOIN actual native runner, private descriptor and shared Chromium", () => {
  it.each(["hidden", "transformed"] as const)(
    "refuses %s provider declarations before actual owner activation or native provider dispatch",
    async (projection) => {
      await persistentFixture(async (f) => {
        const h = await fixture(f, true, false, projection);
        const activation = vi.spyOn(PreparedBrowserOwnerDispatch.prototype, "activate");
        try {
          await h.start();
          const result = await h.run("ordinary");
          expect(result.terminalOutcome).toEqual({
            schema_version: 1,
            status: "failed",
            reason: "process_lifecycle",
          });
          expect(result.errorMessage).toBe("BROWSER_CHILD_HANDSHAKE_FAILED");
          expect(activation).not.toHaveBeenCalled();
          expect(
            observations(h.observationDir).filter((record) => record.event === "provider")
          ).toEqual([]);
          expect(f.hits).not.toContain("allowed:/page");
        } finally {
          activation.mockRestore();
          await h.close();
        }
      });
    }
  );
  it("preserves explicit deferred declarations, description loadouts and callable nested execution", async () => {
    await persistentFixture(async (f) => {
      const h = await fixture(f, true, false, "deferred");
      const activation = vi.spyOn(PreparedBrowserOwnerDispatch.prototype, "activate");
      try {
        await h.start();
        const result = await h.run("deferred");
        expect(result.exitCode, result.stderr).toBe(0);
        expect(result.terminalOutcome).toEqual({
          schema_version: 1,
          status: "completed",
          reason: "assistant_completed",
        });
        expect(toolText(result, "synthetic_loadout")).toContain("deferred-ok");
        expect(activation).toHaveBeenCalledTimes(1);
        for (const record of observations(h.observationDir).filter(
          (record) => record.event === "provider"
        ))
          expect(record.tools).toEqual([...tools, "synthetic_loadout", "synthetic_deferred"]);
      } finally {
        activation.mockRestore();
        await h.close();
      }
    });
  });
  it.each([
    "lease-return",
    "owner-prepare",
    "lease-cleanup-failure",
    "owner-cleanup-failure",
  ] as const)(
    "classifies true %s acquisition cancellation without spawning and retires before sealing",
    async (boundary) => {
      await persistentFixture(async (f) => {
        const h = await fixture(f, true);
        let entered = () => {},
          release = () => {};
        const acquired = new Promise<void>((resolve) => {
          entered = resolve;
        });
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const originalRevoke = PreparedBrowserOwnerDispatch.prototype.revoke;
        const revoke = vi.spyOn(PreparedBrowserOwnerDispatch.prototype, "revoke");
        const activation = vi.spyOn(PreparedBrowserOwnerDispatch.prototype, "activate");
        const originalRequest = BrowserOwnerClient.prototype.request;
        const requestSpy = vi.spyOn(BrowserOwnerClient.prototype, "request");
        try {
          await h.start();
          if (boundary === "owner-cleanup-failure")
            revoke.mockImplementationOnce(async function (this: PreparedBrowserOwnerDispatch) {
              await originalRevoke.call(this);
              throw new Error("synthetic owner cleanup failure");
            });
          if (boundary === "owner-prepare" || boundary === "owner-cleanup-failure")
            requestSpy.mockImplementation(async function (this: BrowserOwnerClient, request) {
              const reply = await originalRequest.call(this, request);
              if (request.command === "prepare") {
                entered();
                await gate;
              }
              return reply;
            });
          const abort = new AbortController();
          const work = h.run(
            "acquisition-abort",
            abort.signal,
            boundary === "owner-prepare" || boundary === "owner-cleanup-failure"
              ? h.port
              : async (request, signal) => {
                  const lease = await h.port(request, signal);
                  entered();
                  await gate;
                  if (boundary === "lease-cleanup-failure" && lease !== null)
                    return {
                      ...lease,
                      async close() {
                        await lease.close();
                        throw new Error("synthetic lease cleanup failure");
                      },
                    };
                  return lease;
                }
          );
          await fixtureWithin(acquired, "actual dispatch acquisition");
          abort.abort();
          release();
          const result = await work;
          expect(result.terminalOutcome).toEqual(
            boundary === "lease-cleanup-failure" || boundary === "owner-cleanup-failure"
              ? { schema_version: 1, status: "failed", reason: "process_lifecycle" }
              : { schema_version: 1, status: "cancelled", reason: "caller_cancelled" }
          );
          expect(result.browserCleanupFailed).toBe(
            boundary === "lease-cleanup-failure" || boundary === "owner-cleanup-failure"
              ? true
              : undefined
          );
          expect(result).toMatchObject({
            processState: "cancelled_before_spawn",
            processExitObserved: false,
            processCloseObserved: false,
            wasAborted: true,
          });
          expect(revoke).toHaveBeenCalledTimes(1);
          expect(activation).not.toHaveBeenCalled();
          expect(observations(h.observationDir)).toEqual([]);
          const refused = await h.run("acquisition-refusal", undefined, async () => {
            throw new Error("synthetic admission refusal");
          });
          expect(refused.terminalOutcome).toEqual({
            schema_version: 1,
            status: "failed",
            reason: "process_lifecycle",
          });
          expect(refused).toMatchObject({
            processState: "setup_failed",
            processExitObserved: false,
            processCloseObserved: false,
            wasAborted: false,
          });
          expect((await h.run("ordinary")).exitCode).toBe(0);
        } finally {
          release();
          requestSpy.mockRestore();
          revoke.mockRestore();
          activation.mockRestore();
          if (boundary === "owner-cleanup-failure")
            await expect(h.close()).rejects.toThrow("synthetic owner cleanup failure");
          else await h.close();
        }
      });
    }
  );
  it.each([false, true])(
    "session shutdown awaits already-closing revoke; primary/child failures remain observable=%s",
    async (fail) => {
      await persistentFixture(async (f) => {
        const h = await fixture(f, true);
        let entered = () => {},
          release = () => {},
          primaryClosed = () => {};
        const revoking = new Promise<void>((resolve) => {
          entered = resolve;
        });
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const primaryClosing = new Promise<void>((resolve) => {
          primaryClosed = resolve;
        });
        const originalRevoke = PreparedBrowserOwnerDispatch.prototype.revoke;
        const revoke = vi
          .spyOn(PreparedBrowserOwnerDispatch.prototype, "revoke")
          .mockImplementationOnce(async function (this: PreparedBrowserOwnerDispatch) {
            entered();
            await gate;
            const reply = await originalRevoke.call(this);
            if (fail) throw new Error("synthetic child cleanup failure");
            return reply;
          });
        const originalClose = BrowserCaller.prototype.close;
        const primaryFailure = new Error("synthetic primary cleanup failure");
        const close = vi.spyOn(BrowserCaller.prototype, "close").mockImplementation(async function (
          this: BrowserCaller
        ) {
          await originalClose.call(this);
          // Only PRIMARY's BrowserCaller lives in this parent; workers are actual processes.
          primaryClosed();
          if (fail) throw primaryFailure;
        });
        try {
          await h.start();
          await h.start("primary");
          const navigate = h.session.agent.state.tools.find(
            (tool) => tool.name === "browser_navigate"
          );
          if (navigate === undefined) throw new Error("Primary navigation missing");
          await navigate.execute("primary-fixture", { url: `${f.origin}/page` });
          const work = h.run("ordinary");
          await fixtureWithin(revoking, "runner entered revoke before shutdown");
          const sibling = h.run("block");
          await f.waitForHit("allowed:/block");
          let settled = false;
          const shutdown = h.session.extensionRunner
            .emit({ type: "session_shutdown", reason: "quit" })
            .finally(() => {
              settled = true;
            });
          const observedShutdown = fail
            ? expect(shutdown).rejects.toThrow("BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED")
            : expect(shutdown).resolves.toBeUndefined();
          await fixtureWithin(primaryClosing, "primary close settled while child revoke held");
          // Event-loop barrier, not elapsed-time evidence: all runnable shutdown continuations drain.
          await new Promise<void>((resolve) => setImmediate(resolve));
          expect(settled).toBe(false);
          release();
          f.releaseBlocked();
          await observedShutdown;
          const result = await work;
          expect(result.terminalOutcome).toEqual(
            fail
              ? { schema_version: 1, status: "failed", reason: "process_lifecycle" }
              : { schema_version: 1, status: "completed", reason: "assistant_completed" }
          );
          expect(result.browserCleanupFailed).toBe(fail ? true : undefined);
          await sibling;
          expect(revoke).toHaveBeenCalledTimes(3); // two direct leases and PRIMARY
          await expect(
            h.port({
              callerId: "late",
              invocationId: "late",
              name: "synthetic",
              tools,
              catalogFile: join(h.primary.catalogCwd, ".pi", "agents", "synthetic.md"),
            })
          ).rejects.toThrow("BROWSER_CALLER_RETIRED");
        } finally {
          release();
          f.releaseBlocked();
          close.mockRestore();
          revoke.mockRestore();
          if (fail) await expect(h.close()).rejects.toThrow("synthetic child cleanup failure");
          else await h.close();
        }
      });
    }
  );
  it("captures pending through Jiti loading; shares auth/PID with distinct targets; completion/crash retire own targets; emits exact tools and bounded real output", async () => {
    await persistentFixture(async (f) => {
      const h = await fixture(f, true);
      const activation = vi.spyOn(PreparedBrowserOwnerDispatch.prototype, "activate");
      try {
        await h.start();
        const status = JSON.stringify(await h.management.status("role"));
        const firstWork = h.run("login block output");
        await f.waitForHit("allowed:/block");
        // First owner action is still outstanding while another process finishes its browser work.
        const sibling = await h.run("ordinary");
        expect(sibling.exitCode, sibling.stderr).toBe(0);
        expect(toolText(sibling, "browser_evaluate")).toContain('"auth": 200');
        const crashed = await h.run("crash");
        expect(crashed.exitCode).not.toBe(0);
        f.releaseBlocked();
        const first = await firstWork;
        expect(first.exitCode, first.stderr).toBe(0);
        const text = getFinalOutput(first.messages);
        expect(toolText(first, "browser_evaluate")).toContain('"auth": 200');
        expect(text).toContain("filePath");
        const firstTabs = toolText(first, "browser_list_tabs");
        const siblingTabs = toolText(sibling, "browser_list_tabs");
        expect(firstTabs.match(/"pageId"/gu)).toHaveLength(1);
        expect(siblingTabs.match(/"pageId"/gu)).toHaveLength(1);
        expect(/"activePageId":\s*"([^"]+)"/u.exec(firstTabs)?.[1]).not.toBe(
          /"activePageId":\s*"([^"]+)"/u.exec(siblingTabs)?.[1]
        );
        const survivor = await h.run("ordinary");
        expect(survivor.exitCode, survivor.stderr).toBe(0);
        expect(toolText(survivor, "browser_evaluate")).toContain('"auth": 200');
        // Independent authenticated controller observation, not a worker's PID claim.
        const after = JSON.stringify(await h.management.status("role"));
        const browserPid = /"browserPid":(\d+)/u.exec(status)?.[1];
        expect(browserPid).toBeDefined();
        expect(after).toContain(`"browserPid":${browserPid}`);
        expect(activation).toHaveBeenCalledTimes(4);
        const records = observations(h.observationDir);
        expect(records.filter((record) => record.event === "loading")).toHaveLength(4);
        for (const record of records) {
          if (record.event === "loading")
            expect(record).toMatchObject({
              captured: true,
              pending: "BROWSER_CALLER_CONTEXT_NOT_ACTIVE",
            });
          if (record.event === "provider") expect(record.tools).toEqual(tools);
        }
        expect(f.hits).not.toContain("allowed:/premature");
        const serialized = JSON.stringify([first, sibling, crashed, survivor]);
        for (const field of ["controllerSecret", '"token"', '"bootstrap"', "syntheticSession="])
          expect(serialized).not.toContain(field);
      } finally {
        f.releaseBlocked();
        activation.mockRestore();
        await h.close();
      }
    });
  });
  it("startup-selected-set mismatch and pre-abort have zero activation/provider dispatch; unavailable backing host has typed calls, not disposable fallback", async () => {
    await persistentFixture(async (f) => {
      const h = await fixture(f, true);
      const activation = vi.spyOn(PreparedBrowserOwnerDispatch.prototype, "activate");
      try {
        await h.start();
        const mismatch = await h.run("startup-mismatch");
        expect(mismatch.terminalOutcome).toMatchObject({
          status: "failed",
          reason: "process_lifecycle",
        });
        expect(mismatch.errorMessage).toBe("BROWSER_CHILD_HANDSHAKE_FAILED");
        expect(activation).not.toHaveBeenCalled();
        expect(
          observations(h.observationDir).filter((record) => record.event === "provider")
        ).toEqual([]);
        const abort = new AbortController();
        abort.abort();
        const cancelled = await h.run("pre-abort", abort.signal);
        expect(cancelled.terminalOutcome).toEqual({
          schema_version: 1,
          status: "cancelled",
          reason: "caller_cancelled",
        });
        expect(cancelled).toMatchObject({
          processState: "cancelled_before_spawn",
          processExitObserved: false,
          processCloseObserved: false,
          wasAborted: true,
        });
        expect(activation).not.toHaveBeenCalled();
        await h.management.stop("role");
        const unavailable = await h.run("ordinary");
        expect(getFinalOutput(unavailable.messages)).toContain("BROWSER_HOST_NOT_READY");
        expect(f.hits).not.toContain("allowed:/page");
        expect(activation).not.toHaveBeenCalled();
      } finally {
        activation.mockRestore();
        await h.close();
      }
    });
  });
  it("selects a separately provisioned own-role application-test profile, never PRIMARY's test profile or ordinary authentication", async () => {
    await persistentFixture(async (f) => {
      const h = await fixture(f, true, true);
      try {
        await h.start();
        await h.start("primary-test");
        await h.start("role-test");
        expect((await h.run("login")).exitCode).toBe(0);
        await h.session.prompt("/browser-use test");
        const cleanTest = await h.run("ordinary");
        expect(cleanTest.exitCode, cleanTest.stderr).toBe(0);
        expect(toolText(cleanTest, "browser_evaluate")).toContain('"auth": 401');
        expect((await h.run("login")).exitCode).toBe(0);
        const signedInTest = await h.run("ordinary");
        expect(toolText(signedInTest, "browser_evaluate")).toContain('"auth": 200');
        // Ordinary selection resolves the role's ordinary host again, not the selected test ID.
        await h.start("primary");
        await h.session.prompt("/browser-use persistent");
        const ordinary = await h.run("ordinary");
        expect(toolText(ordinary, "browser_evaluate")).toContain('"auth": 200');
      } finally {
        await h.close();
      }
    });
  });
  it.each(["cancel", "death"] as const)(
    "fails closed on actual child %s while parent activation acknowledgement is held",
    async (mode) => {
      await persistentFixture(async (f) => {
        const h = await fixture(f, true);
        let entered = () => {},
          release = () => {};
        const atActivation = new Promise<void>((resolve) => {
          entered = resolve;
        });
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const original = PreparedBrowserOwnerDispatch.prototype.activate;
        const activation = vi
          .spyOn(PreparedBrowserOwnerDispatch.prototype, "activate")
          .mockImplementation(async function (this: PreparedBrowserOwnerDispatch, actual) {
            const reply = await original.call(this, actual);
            entered();
            await gate;
            return reply;
          });
        try {
          await h.start();
          const abort = new AbortController();
          const work = h.run("ordinary", abort.signal);
          await fixtureWithin(atActivation, "actual ready and owner activation");
          if (mode === "cancel") abort.abort();
          else {
            const file = readdirSync(h.observationDir)[0];
            if (file === undefined) throw new Error("Owned child loading observation missing");
            const pid = Number(file.split(".")[0]);
            if (!Number.isSafeInteger(pid) || pid < 1) throw new Error("Invalid owned fixture pid");
            process.kill(pid, "SIGKILL");
          }
          const result = await fixtureWithin(work, "acknowledgement-race retirement");
          expect(
            result.exitCode === 0 &&
              result.stopReason !== "aborted" &&
              result.stopReason !== "error"
          ).toBe(false);
          expect(
            observations(h.observationDir).filter((record) => record.event === "provider")
          ).toEqual([]);
          release();
          activation.mockRestore();
          const sibling = await h.run("ordinary");
          expect(sibling.exitCode, sibling.stderr).toBe(0);
          expect(toolText(sibling, "browser_evaluate")).toContain('"auth": 401');
        } finally {
          release();
          activation.mockRestore();
          await h.close();
        }
      });
    }
  );
  it("absent opt-in and explicit clean selection stay disposable in separate direct processes", async () => {
    await persistentFixture(async (f) => {
      const h = await fixture(f, false);
      try {
        const login = await h.run("login");
        expect(login.exitCode, login.stderr).toBe(0);
        const fresh = await h.run("ordinary");
        expect(fresh.exitCode, fresh.stderr).toBe(0);
        expect(toolText(fresh, "browser_evaluate")).toContain('"auth": 401');
        await h.session.prompt("/browser-use check");
        expect((await h.run("ordinary")).exitCode).toBe(0);
        for (const record of observations(h.observationDir).filter(
          (record) => record.event === "loading"
        ))
          expect(record).toMatchObject({ captured: false, pending: "absent" });
      } finally {
        await h.close();
      }
    });
  });
});
