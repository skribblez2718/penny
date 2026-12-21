import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fauxProvider, InMemoryCredentialStore, InMemoryModelsStore } from "@earendil-works/pi-ai";
import {
  createAgentSession,
  createToolSearchExtension,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const EXTENSION_PATH = ".pi/extensions/knowledge-base/index.ts";

it("cold-loads operator commands without adding any model tools", async () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "penny-kb-cold-"));
  try {
    for (const source of [
      path.dirname(EXTENSION_PATH),
      ".pi/lib/pi-tool-registration.ts",
      ".pi/lib/primary-tool-discovery.ts",
      "apps/knowledge-base/src",
    ]) {
      const destination = path.join(cwd, source);
      mkdirSync(path.dirname(destination), { recursive: true });
      cpSync(path.join(ROOT, source), destination, {
        recursive: true,
        filter: (file) => !["node_modules", "tests", "dist"].includes(path.basename(file)),
      });
    }
    symlinkSync(path.join(ROOT, "node_modules"), path.join(cwd, "node_modules"), "dir");
    // Match Bun's isolated workspace install, not just the root dependency set.
    symlinkSync(
      path.join(ROOT, "apps/knowledge-base/node_modules"),
      path.join(cwd, "apps/knowledge-base/node_modules"),
      "dir"
    );
    const agentDir = path.join(cwd, "agent");
    mkdirSync(agentDir);
    const settingsManager = SettingsManager.inMemory();
    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir,
      settingsManager,
      noExtensions: true,
      extensionFactories: [createToolSearchExtension()],
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      additionalExtensionPaths: [path.join(cwd, EXTENSION_PATH)],
    });
    await resourceLoader.reload();
    const loaded = resourceLoader.getExtensions();
    expect(loaded.errors).toEqual([]);
    expect(loaded.extensions.flatMap((extension) => [...extension.tools.keys()])).toEqual([
      "tool_search",
    ]);

    const modelRuntime = await ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      modelsStore: new InMemoryModelsStore(),
      modelsPath: null,
      refreshOnCreate: false,
      allowModelNetwork: false,
    });
    const faux = fauxProvider({ tokensPerSecond: 0 });
    modelRuntime.registerNativeProvider(faux.provider);
    for (const tools of [["read", "tool_search"], ["read"], []]) {
      const { session } = await createAgentSession({
        cwd,
        agentDir,
        settingsManager,
        modelRuntime,
        model: faux.getModel(),
        sessionManager: SessionManager.inMemory(cwd),
        resourceLoader,
        tools,
        ...(tools.length === 0 ? { noTools: "all" as const } : {}),
      });
      try {
        expect(
          session.getAllTools().filter(({ name }) => name.startsWith("knowledge_base_"))
        ).toEqual([]);
        expect([...session.getActiveToolNames()].sort()).toEqual([...tools].sort());
      } finally {
        session.dispose();
      }
    }
    expect(faux.state.callCount).toBe(0);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
