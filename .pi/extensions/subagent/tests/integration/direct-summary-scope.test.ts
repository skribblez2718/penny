import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  fauxAssistantMessage,
  fauxProvider,
  getCurrentTools,
  InMemoryCredentialStore,
  InMemoryModelsStore,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { BrowserCaller } from "@penny/orchestration/browser-caller";
import { createDirectAgentRuntime } from "../../direct-agent-runtime.js";

describe("direct native summary request scope", () => {
  it("admits tool-less native compaction without browser activation, then gates exact conversational declarations", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "penny-direct-summary-"));
    const agentDir = path.join(cwd, "agent");
    mkdirSync(agentDir);
    writeFileSync(
      path.join(agentDir, "settings.json"),
      JSON.stringify({
        compaction: { enabled: true, keepRecentTokens: 64 },
        retry: { enabled: false },
        cacheWarming: "off",
      })
    );
    const modelRuntime = await ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      modelsStore: new InMemoryModelsStore(),
      modelsPath: null,
      refreshOnCreate: false,
      allowModelNetwork: false,
    });
    const faux = fauxProvider({ tokensPerSecond: 0 });
    const declarations: string[][] = [];
    const router: FauxResponseStep = (context) => {
      declarations.push(getCurrentTools(context.messages).map((tool) => tool.name));
      faux.appendResponses([router]);
      return fauxAssistantMessage("Synthetic summary or final response.");
    };
    faux.appendResponses([router]);
    modelRuntime.registerNativeProvider(faux.provider);
    const ready = vi.fn(async (actual: readonly string[]) => {
      expect(actual).toEqual(["read"]);
    });
    const caller = BrowserCaller.failed("BROWSER_HOST_NOT_READY", ["read"], {
      maxFileBytes: 1024,
      maxRetainedBytes: 1024,
      chunkBytes: 256,
    });
    const { runtime } = await createDirectAgentRuntime(
      [
        "--mode",
        "json",
        "-p",
        "--no-extensions",
        "--provider",
        "faux",
        "--tools",
        "read",
        "--session-dir",
        path.join(cwd, "sessions"),
      ],
      {
        cwd,
        agentDir,
        modelRuntime,
        reportProgress: () => {},
        browserJoin: { caller, ready, close: () => caller.close() },
      }
    );
    try {
      await runtime.session.bindExtensions({
        mode: "print",
        onError: (error) => {
          throw new Error(error.error);
        },
      });
      // Seed canonical SDK history, not Agent.state, so the very first dispatch is an
      // internal summary. It must not masquerade as a zero-tool catalog conversation.
      for (let index = 0; index < 4; index++) {
        runtime.session.sessionManager.appendMessage({
          role: "user",
          content: `Prior turn ${index}: ${"synthetic history ".repeat(120)}`,
          timestamp: Date.now(),
        });
        runtime.session.sessionManager.appendMessage(
          fauxAssistantMessage(`Prior response ${index}.`)
        );
      }
      runtime.session.refreshContext();
      expect(
        await runtime.session.summarizeForBugReport({ signal: new AbortController().signal })
      ).toContain("Synthetic summary");
      expect(ready).not.toHaveBeenCalled();
      const compacted = await runtime.session.compact();
      expect(compacted.summary).toContain("Synthetic summary");
      expect(declarations.length).toBeGreaterThan(0);
      expect(declarations.every((names) => names.length === 0)).toBe(true);
      expect(ready).not.toHaveBeenCalled();
      await runtime.session.prompt("A new catalog turn");
      expect(declarations.at(-1)).toEqual(["read"]);
      expect(ready).toHaveBeenCalledTimes(1);
      expect(runtime.session.getLastAssistantText()).toContain("Synthetic summary");
      const calls = faux.state.callCount;
      // Empty conversational declarations are not granted the summary exception.
      const transform = runtime.session.agent.transformContext;
      runtime.session.agent.transformContext = async (messages, signal) =>
        ((await transform?.(messages, signal)) ?? messages).map((message) =>
          message.role === "system" ? { ...message, toolsAdded: [], toolsRemoved: [] } : message
        );
      await runtime.session.prompt("Must refuse the empty conversational projection");
      expect(
        [...runtime.session.messages].reverse().find((message) => message.role === "assistant")
      ).toMatchObject({
        stopReason: "error",
        errorMessage: "direct agent provider declaration mismatch before model invocation",
      });
      expect(faux.state.callCount).toBe(calls);
      expect(ready).toHaveBeenCalledTimes(1);
      runtime.session.agent.transformContext = transform;
      runtime.session.setActiveToolsByName([]);
      await expect(runtime.session.compact()).rejects.toThrow("tool surface mismatch");
      expect(faux.state.callCount).toBe(calls);
      runtime.session.setActiveToolsByName(["read"]);
      const unsubscribe = runtime.session.subscribe((event) => {
        if (event.type === "compaction_start") runtime.session.abortCompaction();
      });
      try {
        await expect(runtime.session.compact()).rejects.toThrow(/abort|cancel/iu);
      } finally {
        unsubscribe();
      }
      expect(faux.state.callCount).toBe(calls);
      expect(ready).toHaveBeenCalledTimes(1);
      const aborted = new AbortController();
      aborted.abort();
      await expect(
        runtime.session.summarizeForBugReport({ signal: aborted.signal })
      ).rejects.toThrow("aborted before model invocation");
      expect(faux.state.callCount).toBe(calls);
      const rootEntry = runtime.session.sessionManager.getBranch()[0];
      if (rootEntry === undefined) throw new Error("Native history root missing");
      const navigated = await runtime.session.navigateTree(rootEntry.id, { summarize: true });
      expect(navigated.cancelled).toBe(false);
      expect(faux.state.callCount).toBeGreaterThan(calls);
      expect(declarations.at(-1)).toEqual([]);
      expect(ready).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.dispose();
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
