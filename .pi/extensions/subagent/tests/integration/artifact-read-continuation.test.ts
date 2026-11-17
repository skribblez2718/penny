import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertArtifactReadsComplete } from "@penny/orchestration";
import {
  continuationInput,
  continuationProvider,
  MALFORMED_FIRST_READS,
  type MalformedFirstRead,
} from "../../../../lib/tests/artifact-read-continuation-fixture.js";
import { createDirectAgentRuntime, runDirectAgentPrintMode } from "../../direct-agent-runtime.js";

const roots: string[] = [];
const runtimes: Array<Awaited<ReturnType<typeof createDirectAgentRuntime>>["runtime"]> = [];
beforeEach(() => {
  vi.stubGlobal("fetch", () => {
    throw new Error("network forbidden");
  });
  // Native JSON print mode awaits the Writable completion callback, not just its return value.
  const write = (
    _chunk: string | Uint8Array,
    encodingOrCallback?: BufferEncoding | ((error?: Error | null) => void),
    callback?: (error?: Error | null) => void
  ) => {
    if (typeof encodingOrCallback === "function") encodingOrCallback();
    else callback?.();
    return true;
  };
  vi.spyOn(process.stdout, "write").mockImplementation(write);
  vi.spyOn(process.stderr, "write").mockImplementation(write);
});
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
async function fixture(
  premature: string,
  mode: "finish" | "stall" | "abort" = "finish",
  malformedFirst?: MalformedFirstRead
) {
  const root = mkdtempSync(path.join(tmpdir(), "penny-direct-read-settlement-"));
  roots.push(root);
  const input = continuationInput(root);
  const agentDir = path.join(root, "agent");
  mkdirSync(agentDir);
  const helper = fileURLToPath(
    new URL("../../../../lib/tests/artifact-read-continuation-fixture.ts", import.meta.url)
  );
  const extension = path.join(root, "fixture-reader.ts");
  writeFileSync(
    extension,
    `import { continuationReader } from ${JSON.stringify(helper)};\nexport default continuationReader(${JSON.stringify(input.config)}, undefined, ${JSON.stringify(malformedFirst)});\n`
  );
  const provider = await continuationProvider(input.ref, premature, mode);
  const created = await createDirectAgentRuntime(
    [
      "--mode",
      "json",
      "-p",
      "--no-extensions",
      "-e",
      extension,
      "--provider",
      "faux",
      "--model",
      "read-continuation",
      "--tools",
      "artifact_read",
      "--session-dir",
      path.join(root, "sessions"),
      "Read the exact input artifact before returning.",
    ],
    {
      cwd: input.projectRoot,
      agentDir,
      modelRuntime: provider.modelRuntime,
      reportProgress: () => {},
    }
  );
  runtimes.push(created.runtime);
  expect(created.runtime.services.resourceLoader.getExtensions().errors).toEqual([]);
  return { ...created, provider, input };
}

describe("direct public-SDK worker settlement", () => {
  it.each(["PASS: accepted", "UNVERIFIABLE: insufficient evidence"])(
    "continues %s before print-mode success without parsing verdict prose",
    async (premature) => {
      const f = await fixture(premature);
      expect(await runDirectAgentPrintMode(f.runtime, f.messages)).toBe(0);
      expect(f.provider.feedbackSeen()).toBe(true);
      expect(f.runtime.session.getLastAssistantText()).toBe("Complete exact result🙂");
      expect(() => assertArtifactReadsComplete(f.runtime.session.sessionManager)).not.toThrow();
    }
  );

  it("cannot report print-mode success for repeatedly premature finals", async () => {
    const f = await fixture("UNVERIFIABLE-looking final", "stall");
    expect(await runDirectAgentPrintMode(f.runtime, f.messages)).toBe(1);
    expect(f.provider.faux.state.callCount).toBe(3);
    expect(process.stderr.write).toHaveBeenCalledWith(
      expect.stringContaining("ARTIFACT_READ_STALLED")
    );
    expect(() => assertArtifactReadsComplete(f.runtime.session.sessionManager)).toThrow(
      "ARTIFACT_READ_STALLED"
    );
  });

  it.each(MALFORMED_FIRST_READS)(
    "refuses zero exit after a malformed first successful observation (%s), not a provider parse error",
    async (malformedFirst) => {
      const premature = "PASS-looking premature final";
      const f = await fixture(premature, "finish", malformedFirst);
      expect(await runDirectAgentPrintMode(f.runtime, f.messages)).toBe(1);
      expect(f.runtime.session.getLastAssistantText()).toBe(premature);
      expect(f.provider.faux.state.callCount).toBe(2);
      expect(f.provider.feedbackSeen()).toBe(false);
      expect(process.stderr.write).toHaveBeenCalledWith(
        expect.stringContaining("ARTIFACT_READ_OBSERVATION_INVALID")
      );
      const observations = f.runtime.session.sessionManager
        .getBranch()
        .filter((entry) => entry.type === "message" && entry.message.role === "toolResult");
      expect(observations).toHaveLength(1);
      expect(observations[0]).toMatchObject({
        message: { toolName: "artifact_read", toolCallId: "initial", isError: false },
      });
      expect(() => assertArtifactReadsComplete(f.runtime.session.sessionManager)).toThrow(
        "ARTIFACT_READ_OBSERVATION_INVALID"
      );
    }
  );

  it("performs the owner check even if SDK hook processing is swallowed", async () => {
    const f = await fixture("PASS-looking final");
    const emit = f.runtime.session.extensionRunner.emitBoundary.bind(
      f.runtime.session.extensionRunner
    );
    vi.spyOn(f.runtime.session.extensionRunner, "emitBoundary").mockImplementation(
      async (event, buildContext) => {
        if (event.type === "agent_before_settle")
          return { entries: [], continue: false, context: await buildContext([]), valid: true };
        return emit(event, buildContext);
      }
    );
    expect(await runDirectAgentPrintMode(f.runtime, f.messages)).toBe(1);
    expect(f.provider.faux.state.callCount).toBe(2);
  });

  it("does not force another request after provider abort", async () => {
    const f = await fixture("premature", "abort");
    expect(await runDirectAgentPrintMode(f.runtime, f.messages)).toBe(1);
    expect(f.provider.faux.state.callCount).toBe(3);
  });

  it("reload replays raw obligations after a synthetic retain-none compaction", async () => {
    const f = await fixture("premature");
    const manager = f.runtime.session.sessionManager;
    const emit = f.runtime.session.extensionRunner.emitBoundary.bind(
      f.runtime.session.extensionRunner
    );
    const suppress = vi
      .spyOn(f.runtime.session.extensionRunner, "emitBoundary")
      .mockImplementation(async (event, buildContext) => {
        if (event.type === "agent_before_settle")
          return { entries: [], continue: false, context: await buildContext([]), valid: true };
        return emit(event, buildContext);
      });
    await f.runtime.session.prompt("Read the supplied artifact.");
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_INCOMPLETE");
    suppress.mockRestore();
    // Injected metadata only: this case does not execute the native summarizer.
    manager.appendCompaction("Continue the original exact-read assignment.", null, 100);
    await f.runtime.session.reload();
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_INCOMPLETE");
    // Rebuilt model context omits the read results; settlement must recover from the raw branch.
    // A premature response after reload must receive fresh continuation feedback, never success.
    await f.runtime.session.prompt("Finish the original requested read.");
    expect(f.provider.feedbackSeen()).toBe(true);
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
  });

  it("continues pending reads after automatic threshold compaction", async () => {
    const f = await fixture("premature");
    const session = f.runtime.session;
    const manager = session.sessionManager;
    const emit = session.extensionRunner.emitBoundary.bind(session.extensionRunner);
    const suppress = vi
      .spyOn(session.extensionRunner, "emitBoundary")
      .mockImplementation(async (event, buildContext) =>
        event.type === "agent_before_settle"
          ? { entries: [], continue: false, context: await buildContext([]), valid: true }
          : emit(event, buildContext)
      );
    await session.prompt("Read the supplied artifact.");
    suppress.mockRestore();
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_INCOMPLETE");
    const usage = session.getContextUsage();
    if (usage === undefined || usage.tokens === null || usage.tokens < 1)
      throw new Error("fixture did not record context usage");
    // Cross the real threshold once; normal headroom resumes after that native compaction.
    const ordinary = session.settingsManager.getCompactionSettings(session.model);
    session.settingsManager.applyOverrides({
      compaction: {
        reserveTokens: usage.contextWindow - usage.tokens + 1,
        keepRecentTokens: 1,
      },
    });
    const reasons: string[] = [];
    const unsubscribe = session.subscribe((event) => {
      if (event.type === "compaction_start") reasons.push(event.reason);
      if (event.type === "compaction_end")
        session.settingsManager.applyOverrides({ compaction: ordinary });
    });
    try {
      expect(await runDirectAgentPrintMode(f.runtime, f.messages)).toBe(0);
    } finally {
      unsubscribe();
    }
    expect(reasons).toEqual(["threshold"]);
    expect(f.provider.nativeSummaryInputs()).toHaveLength(1);
    expect(f.provider.feedbackSeen()).toBe(true);
    expect(session.getLastAssistantText()).toBe("Complete exact result🙂");
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
  });

  it("continues an unfinished read after native SDK summary generation and reload", async () => {
    const f = await fixture("premature");
    const session = f.runtime.session;
    const manager = session.sessionManager;
    const emit = session.extensionRunner.emitBoundary.bind(session.extensionRunner);
    const suppress = vi
      .spyOn(session.extensionRunner, "emitBoundary")
      .mockImplementation(async (event, buildContext) => {
        if (event.type === "agent_before_settle")
          return { entries: [], continue: false, context: await buildContext([]), valid: true };
        return emit(event, buildContext);
      });
    // Pause only settlement so the native session contains a real unfinished tool read.
    await session.prompt("Read the supplied artifact.");
    suppress.mockRestore();
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_INCOMPLETE");
    session.settingsManager.applyOverrides({ compaction: { keepRecentTokens: 1 } });
    const events: string[] = [];
    const unsubscribe = session.subscribe((event) => {
      if (event.type === "compaction_start" || event.type === "compaction_end")
        events.push(event.type);
    });
    try {
      const compacted = await session.compact();
      expect(compacted.summary).toContain("Continue the original exact-read assignment");
    } finally {
      unsubscribe();
    }
    expect(events).toEqual(["compaction_start", "compaction_end"]);
    expect(f.provider.nativeSummaryInputs()).toHaveLength(1);
    expect(f.provider.nativeSummaryInputs()[0]).toContain(f.input.ref.artifact_id);
    expect(manager.getBranch().filter((entry) => entry.type === "compaction")).toEqual([
      expect.objectContaining({ fromHook: false }),
    ]);
    // Native cut selection actually removes the tool result from model context, not raw history.
    expect(session.messages.some((message) => message.role === "toolResult")).toBe(false);
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_INCOMPLETE");
    await session.reload();
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_INCOMPLETE");
    expect(await runDirectAgentPrintMode(f.runtime, f.messages)).toBe(0);
    expect(f.provider.feedbackSeen()).toBe(true);
    expect(session.getLastAssistantText()).toBe("Complete exact result🙂");
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
  });
});
