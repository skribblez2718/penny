import { browserLocalExitTestsEnabled } from "../../test-gates.js";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  ".."
);
const runFile = promisify(execFile);
const localBrowserIt = browserLocalExitTestsEnabled(process.env) ? it : it.skip;

describe("Browser session-shutdown process exit", () => {
  localBrowserIt(
    "opens about:blank, awaits the SDK-session teardown path, and exits",
    async () => {
      const modelClientUrl = pathToFileURL(
        path.join(PROJECT_ROOT, "apps", "orchestration", "dist", "model-client.js")
      ).href;
      const extensionUrl = pathToFileURL(
        path.join(PROJECT_ROOT, ".pi", "extensions", "browser", "index.ts")
      ).href;
      const script = `
        import { mkdtempSync, rmSync } from "node:fs";
        import { tmpdir } from "node:os";
        import { join } from "node:path";
        import { createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
        import { fauxProvider, InMemoryCredentialStore, InMemoryModelsStore } from "@earendil-works/pi-ai";
        import { closeCreatedSession } from ${JSON.stringify(modelClientUrl)};
        import browserExtension from ${JSON.stringify(extensionUrl)};

        const originalCwd = process.cwd();
        const agentDir = mkdtempSync(join(tmpdir(), "penny-local-exit-"));
        // The factory and session refresh must never select the checkout's private .env.
        process.chdir(agentDir);
        const sessionManager = SessionManager.inMemory(agentDir);
        const settingsManager = SettingsManager.inMemory({ retry: { enabled: false }, cacheWarming: "off" });
        const modelRuntime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsStore: new InMemoryModelsStore(), modelsPath: null, refreshOnCreate: false, allowModelNetwork: false });
        const faux = fauxProvider({ tokensPerSecond: 0 });
        modelRuntime.registerNativeProvider(faux.provider);
        const resourceLoader = new DefaultResourceLoader({ cwd: agentDir, agentDir, settingsManager, noExtensions: true, noSkills: true, noThemes: true, noPromptTemplates: true, noContextFiles: true, extensionFactories: [browserExtension] });
        await resourceLoader.reload();
        const { session } = await createAgentSession({ cwd: agentDir, agentDir, sessionManager, resourceLoader, settingsManager, modelRuntime, model: faux.getModel(), tools: ["browser_new_page", "browser_get_current_url"] });
        try {
        await session.bindExtensions({ mode: "print", onError: (error) => { throw new Error(error.error); } });
        // navigate intentionally accepts HTTP(S) only. The supported new-page callback
        // opens about:blank without weakening that policy or touching an unscoped manager.
        const open = session.agent.state.tools.find((tool) => tool.name === "browser_new_page");
        const currentUrl = session.agent.state.tools.find((tool) => tool.name === "browser_get_current_url");
        if (open === undefined || currentUrl === undefined) throw new Error("SDK browser callbacks missing");
        await open.execute("local-blank", {});
        const result = await currentUrl.execute("local-url", {});
        if (!JSON.stringify(result).includes('about:blank') || result.isError) throw new Error("SDK blank-page callback failed");
        } finally {
          try { await closeCreatedSession(session, sessionManager); }
          finally { process.chdir(originalCwd); rmSync(agentDir, { recursive: true, force: true }); }
        }
        process.stdout.write("session-shutdown-exit-ok\\n");
      `;

      const result = await runFile("bun", ["--eval", script], {
        cwd: PROJECT_ROOT,
        encoding: "utf8",
        env: { ...process.env, BROWSER_HEADLESS: "true" },
        timeout: 20_000,
        maxBuffer: 1_048_576,
      });
      expect(String(result.stdout)).toContain("session-shutdown-exit-ok");
    },
    25_000
  );
});
