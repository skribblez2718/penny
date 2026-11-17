import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { fauxProvider, InMemoryCredentialStore, InMemoryModelsStore } from "@earendil-works/pi-ai";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import browserExtension from "../../index.js";
import { BrowserOwnerManagement } from "../../owner-management.js";
import {
  PreparedBrowserOwnerDispatch,
  type BrowserOwnerClient,
} from "../../../../../apps/orchestration/dist/browser-owner-client.js";
import { BrowserOwnerClientError } from "../../../../../apps/orchestration/dist/browser-owner-wire.js";
import { fixtureNodeLoader, admissionChannelPolicy } from "./owner-admission-fixture.js";
import {
  BROWSER_CORE_TOOLS,
  BROWSER_TOOL_GROUPS,
  BROWSER_LOADER_TOOL,
} from "../../tool-loading.js";

const Command = Type.Object(
  {
    id: Type.Integer(),
    command: Type.String(),
    binding: Type.Optional(Type.String()),
    testBinding: Type.Optional(Type.String()),
    operation: Type.Optional(Type.String()),
    params: Type.Optional(Type.Unknown()),
    tools: Type.Optional(Type.Array(Type.String())),
    action: Type.Optional(Type.String()),
  },
  { additionalProperties: false }
);
async function main(): Promise<void> {
  const cwd = process.cwd(),
    agentDir = join(cwd, `agent-${process.pid}`);
  mkdirSync(agentDir);
  const settingsManager = SettingsManager.inMemory({
    retry: { enabled: false },
    cacheWarming: "off",
  });
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noThemes: true,
    noPromptTemplates: true,
    noContextFiles: true,
    systemPrompt: "Synthetic native SDK browser qualification. No model calls.",
    extensionFactories: [browserExtension],
  });
  await resourceLoader.reload();
  if (resourceLoader.getExtensions().errors.length !== 0)
    throw new Error("Native SDK extension load failed");
  const runtime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsStore: new InMemoryModelsStore(),
    modelsPath: null,
    refreshOnCreate: false,
    allowModelNetwork: false,
  });
  const faux = fauxProvider({ tokensPerSecond: 0 });
  runtime.registerNativeProvider(faux.provider);
  const maximum = [
    ...BROWSER_CORE_TOOLS,
    ...Object.values(BROWSER_TOOL_GROUPS).flat(),
    BROWSER_LOADER_TOOL,
  ];
  const { session } = await createAgentSession({
    cwd,
    agentDir,
    settingsManager,
    resourceLoader,
    modelRuntime: runtime,
    model: faux.getModel(),
    sessionManager: SessionManager.inMemory(cwd),
    tools: maximum,
  });
  const actions = new Map<string, AbortController>();
  // Hold only an actual successful IPC admission reply. The SDK, owner and Chromium
  // stay real; no production delay hook or fabricated owner success is introduced.
  const clients = new Map<string, BrowserOwnerClient>();
  const connect = PreparedBrowserOwnerDispatch.prototype.connect;
  PreparedBrowserOwnerDispatch.prototype.connect = async function () {
    const client = await connect.call(this);
    clients.set(this.dispatchId, client);
    return client;
  };
  let held: {
    entered: Promise<void>;
    enter: () => void;
    release: () => void;
    wait: Promise<void>;
    ticket: { dispatchId: string; actionId: string; operation: string } | null;
  } | null = null;
  const admit = PreparedBrowserOwnerDispatch.prototype.admitPrimaryAction;
  PreparedBrowserOwnerDispatch.prototype.admitPrimaryAction = async function (...args) {
    const gate = held;
    const reply = await admit.call(this, ...args);
    if (gate !== null && reply.code === "OK") {
      gate.ticket = { dispatchId: this.dispatchId, actionId: args[1], operation: args[2] };
      gate.enter();
      await gate.wait;
    }
    return reply;
  };
  async function shutdown(): Promise<void> {
    await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
    session.dispose();
    if (faux.state.callCount !== 0) throw new Error("Unexpected model call");
  }
  process.on("message", (value: unknown) => {
    if (!Value.Check(Command, value)) return;
    void (async () => {
      if (value.command === "start" && value.binding !== undefined) {
        using management = new BrowserOwnerManagement();
        await management.start(value.binding, {
          bootstrapPolicy: { ...admissionChannelPolicy, requestMs: 15000 },
          nodeExecutable: process.execPath,
          typescriptLoader: fixtureNodeLoader(),
          hostCwd: cwd,
          hostEnvironment: {},
        });
        return { started: true };
      }
      if (value.command === "bind") {
        if (value.binding !== undefined)
          session.extensionRunner.setFlagValue("browser-primary", value.binding);
        if (value.testBinding !== undefined)
          session.extensionRunner.setFlagValue("browser-test-profile", value.testBinding);
        await session.bindExtensions({
          mode: "print",
          onError: (error) => process.stderr.write(`${error.error}\n`),
        });
        return { active: session.getActiveToolNames() };
      }
      if (value.command === "hold-admission") {
        let enter = () => {},
          release = () => {};
        const entered = new Promise<void>((resolve) => {
          enter = resolve;
        });
        const wait = new Promise<void>((resolve) => {
          release = resolve;
        });
        held = { entered, enter, wait, release, ticket: null };
        return { holding: true };
      }
      if (value.command === "admission-held" && held !== null) {
        await held.entered;
        return { admitted: true };
      }
      if (value.command === "release-admission" && held !== null) {
        held.release();
        return { released: true };
      }
      if (value.command === "raw-ticket" && held?.ticket !== null && held?.ticket !== undefined) {
        const ticket = held.ticket;
        const client = clients.get(ticket.dispatchId);
        if (client === undefined) throw new Error("Missing actual admitted worker");
        const status = await client.request({ command: "status" });
        return client.execute(
          ticket.operation,
          status.activeTargetId,
          value.params ?? {},
          ticket.actionId
        );
      }
      if (value.command === "active") return { active: session.getActiveToolNames() };
      if (value.command === "select" && value.tools !== undefined) {
        session.setActiveToolsByName(value.tools);
        return { active: session.getActiveToolNames() };
      }
      if (value.command === "mode" && value.action !== undefined) {
        await session.prompt(`/browser-use ${value.action}`);
        return { selected: value.action };
      }
      if (value.command === "reload") {
        await session.reload();
        return { active: session.getActiveToolNames() };
      }
      if (value.command === "abort" && value.action !== undefined) {
        actions.get(value.action)?.abort();
        return { aborted: true };
      }
      if (value.command === "execute" && value.operation !== undefined) {
        const tool = session.agent.state.tools.find((tool) => tool.name === value.operation);
        if (tool === undefined) throw new Error("SDK tool is not active");
        const controller = new AbortController();
        const id = value.action ?? randomUUID();
        actions.set(id, controller);
        try {
          return await tool.execute(id, value.params ?? {}, controller.signal);
        } finally {
          actions.delete(id);
        }
      }
      if (value.command === "shutdown") {
        await shutdown();
        return { shutdown: true, modelCalls: faux.state.callCount };
      }
      throw new Error("Invalid synthetic SDK command");
    })().then(
      (result) => process.send?.({ id: value.id, result }),
      (error: unknown) =>
        process.send?.({
          id: value.id,
          result: {
            error: error instanceof Error ? error.message : "SYNTHETIC_SDK_FAILURE",
            ...(error instanceof BrowserOwnerClientError
              ? { code: error.code, outcome: error.outcome, cleanup: error.cleanup }
              : {}),
          },
        })
    );
  });
  process.once("disconnect", () => {
    void shutdown();
  });
  process.send?.({ id: 0, result: { ready: true, modelCalls: faux.state.callCount } });
}
void main().catch((error: unknown) => {
  process.stderr.write(error instanceof Error ? error.message : "SYNTHETIC_SDK_FAILURE");
  process.exitCode = 1;
  process.disconnect?.();
});
