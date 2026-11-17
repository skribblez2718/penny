import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { fauxProvider, InMemoryCredentialStore, InMemoryModelsStore } from "@earendil-works/pi-ai";
import { join } from "node:path";
import browserExtension from "../../index.js";

/** Real SDK callbacks, no prompting, discovery, credentials on disk or model networking.
 * Run in an isolated process with a caller-owned synthetic cwd and browser configuration.
 */
export async function createNativeBrowserSession(cwd: string, tools: string[]) {
  const settingsManager = SettingsManager.inMemory({
    retry: { enabled: false },
    cacheWarming: "off",
  });
  const runtime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsStore: new InMemoryModelsStore(),
    modelsPath: null,
    refreshOnCreate: false,
    allowModelNetwork: false,
  });
  const faux = fauxProvider({ tokensPerSecond: 0 });
  runtime.registerNativeProvider(faux.provider);
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir: join(cwd, "agent"),
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noThemes: true,
    noPromptTemplates: true,
    noContextFiles: true,
    systemPrompt: "Synthetic browser callback test. Never prompt the model.",
    extensionFactories: [browserExtension],
  });
  await resourceLoader.reload();
  if (resourceLoader.getExtensions().errors.length !== 0)
    throw new Error("Native browser extension load failed");
  const { session } = await createAgentSession({
    cwd,
    agentDir: join(cwd, "agent"),
    settingsManager,
    resourceLoader,
    modelRuntime: runtime,
    model: faux.getModel(),
    sessionManager: SessionManager.inMemory(cwd),
    tools,
  });
  let sequence = 0;
  let closed = false;
  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    try {
      await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
    } finally {
      session.dispose();
    }
    if (faux.state.callCount !== 0) throw new Error("Unexpected model call");
  }
  try {
    await session.bindExtensions({
      mode: "print",
      onError(error) {
        throw new Error(error.error);
      },
    });
    return {
      async reload(): Promise<void> {
        if (closed) throw new Error("Native browser session already closed");
        await session.reload();
      },
      async call(name: string, params: unknown = {}, signal?: AbortSignal): Promise<unknown> {
        if (closed) throw new Error("Native browser session already closed");
        const tool = session.agent.state.tools.find((candidate) => candidate.name === name);
        if (tool === undefined) throw new Error(`SDK browser callback missing: ${name}`);
        return tool.execute(`native-browser-${++sequence}`, params, signal);
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
