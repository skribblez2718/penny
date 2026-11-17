/** Penny's isolated direct child, composed entirely from Pi's public SDK. */
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { fstatSync } from "node:fs";
import { Socket } from "node:net";
import { runWithBrowserCaller } from "@penny/orchestration/browser-caller";
import {
  receiveBrowserOwnerChild,
  exactBrowserTools,
  type BrowserChildJoin,
} from "@penny/orchestration/browser-child-handshake";
import {
  artifactReadContinuationExtension,
  assertArtifactReadsComplete,
  IncompleteArtifactReadError,
} from "@penny/orchestration";
import { pathToFileURL } from "node:url";
import { getCurrentTools } from "@earendil-works/pi-ai";
import {
  createAgentSessionFromServices,
  createAgentSessionRuntime,
  createAgentSessionServices,
  createEventBus,
  getAgentDir,
  hasTrustRequiringProjectResources,
  parseArgs,
  ProjectTrustStore,
  resolveCliModel,
  runPrintMode,
  SessionManager,
  SettingsManager,
  type CreateAgentSessionRuntimeFactory,
  type ModelRuntime,
} from "@earendil-works/pi-coding-agent";
import {
  enforceNativeAutoCompaction,
  createCompactionProgressObserver,
  type CompactionProgress,
} from "../../lib/compaction-policy.mjs";

/** Testable public-SDK composition; no CLI main(), settings rewrite or custom scheduler. */
export async function createDirectAgentRuntime(
  args: string[],
  options: {
    cwd?: string;
    agentDir?: string;
    modelRuntime?: ModelRuntime;
    browserJoin?: BrowserChildJoin;
    reportProgress?: (progress: CompactionProgress) => void;
  } = {}
) {
  const parsed = parseArgs(args);
  if (parsed.mode !== "json" || !parsed.print || parsed.fileArgs.length > 0) {
    throw new Error("direct agent requires the owner's JSON print invocation");
  }
  if (
    parsed.tools === undefined ||
    parsed.tools.length === 0 ||
    new Set(parsed.tools).size !== parsed.tools.length
  ) {
    throw new Error("direct agent requires an exact non-empty duplicate-free tool list");
  }
  const requestedTools = [...parsed.tools];
  const cwd = options.cwd ?? process.cwd();
  const agentDir = options.agentDir ?? getAgentDir();
  // Resolve explicit CLI paths once, as Pi main() does, before session replacements.
  const extensionPaths = parsed.extensions?.map((entry) => path.resolve(cwd, entry));
  const createRuntime: CreateAgentSessionRuntimeFactory = async (target) => {
    const create = async () => {
      const settingsManager = enforceNativeAutoCompaction(
        SettingsManager.create(target.cwd, target.agentDir, {
          projectTrusted:
            !hasTrustRequiringProjectResources(target.cwd) ||
            new ProjectTrustStore(target.agentDir).get(target.cwd) === true,
        })
      );
      const eventBus = createEventBus();
      const compactionProgress = createCompactionProgressObserver(
        options.reportProgress ??
          ((progress) => {
            process.stdout.write(
              `${JSON.stringify({ type: "penny_compaction_progress", ...progress })}\n`
            );
          })
      );
      const progressObserver: { release?: () => void } = {};
      const services = await createAgentSessionServices({
        cwd: target.cwd,
        agentDir: target.agentDir,
        settingsManager,
        ...(options.modelRuntime === undefined ? {} : { modelRuntime: options.modelRuntime }),
        extensionFlagValues: parsed.unknownFlags,
        resourceLoaderOptions: {
          eventBus,
          extensionsOverride: compactionProgress.extensionsOverride,
          additionalExtensionPaths: extensionPaths,
          noExtensions: parsed.noExtensions,
          noSkills: true,
          noPromptTemplates: true,
          noThemes: true,
          noContextFiles: true,
          systemPrompt: parsed.systemPrompt,
          appendSystemPrompt: parsed.appendSystemPrompt,
          extensionFactories: [
            artifactReadContinuationExtension,
            (pi) => {
              pi.on("session_shutdown", async (event) => {
                // A direct invocation owns one scoped attachment, not a transferable session lease.
                // Reload/replacement retires it and later provider guards refuse rather than fallback.
                await options.browserJoin?.close();
                // Reload replaces extensions, not this session or its native stream.
                // The loader rebinds the private producer; keep its session observer.
                if (event.reason !== "reload") progressObserver.release?.();
              });
            },
          ],
        },
      });
      const failure = services.diagnostics.find((entry) => entry.type === "error");
      if (failure) throw new Error(failure.message);
      const resolved = resolveCliModel({
        cliProvider: parsed.provider,
        cliModel: parsed.model,
        cliThinking: parsed.thinking,
        modelRuntime: services.modelRuntime,
      });
      if (resolved.error) throw new Error(resolved.error);
      const created = await createAgentSessionFromServices({
        services,
        sessionManager: target.sessionManager,
        sessionStartEvent: target.sessionStartEvent,
        ...(resolved.model === undefined ? {} : { model: resolved.model }),
        thinkingLevel: parsed.thinking ?? resolved.thinkingLevel,
        tools: requestedTools,
      });
      try {
        // Pi silently drops unavailable names; passing YAML is not proof of activation.
        // This factory also admits every replacement session before it can be prompted.
        const active = [...created.session.getActiveToolNames()].sort();
        const expected = [...requestedTools].sort();
        if (
          active.length !== expected.length ||
          active.some((tool, index) => tool !== expected[index])
        ) {
          throw new Error(
            `direct agent tool surface mismatch before model invocation; missing=[${expected.filter((tool) => !active.includes(tool)).join(",")}], added=[${active.filter((tool) => !expected.includes(tool)).join(",")}]`
          );
        }
      } catch (error) {
        try {
          if (created.session.hasExtensionHandlers("session_shutdown")) {
            await created.session.extensionRunner.emit({
              type: "session_shutdown",
              reason: "quit",
            });
          }
        } finally {
          created.session.dispose();
        }
        throw error;
      }
      const session = created.session;
      const guardActive = (signal?: AbortSignal) => {
        if (!exactBrowserTools(requestedTools, session.getActiveToolNames()))
          throw new Error("direct agent tool surface mismatch before model invocation");
        if (signal?.aborted) throw new Error("direct agent aborted before model invocation");
      };
      // Bug-report summarization is also native and tool-less, but unlike compaction it
      // does not set isCompacting. Scope its public entry point so a concurrent catalog
      // request cannot inherit a process/session-wide exemption.
      const summaryScope = new AsyncLocalStorage<true>();
      const summarizeForBugReport = session.summarizeForBugReport.bind(session);
      session.summarizeForBugReport = async (summaryOptions) => {
        guardActive(summaryOptions.signal);
        return summaryScope.run(true, () => summarizeForBugReport(summaryOptions));
      };
      // Public Agent host seams, installed after SDK composition. Hook exceptions alone are
      // swallowed by Pi. Keep the early active/cancellation gate before virtual model/auth work,
      // but do NOT activate the owner until the final, transformed provider declarations pass.
      const prepareRequest = session.agent.prepareRequest;
      session.agent.prepareRequest = async (request, signal) => {
        guardActive(signal);
        return (await prepareRequest?.(request, signal)) ?? undefined;
      };
      const stream = session.agent.streamFunction;
      session.agent.streamFunction = async (model, context, streamOptions) => {
        const signal = streamOptions?.signal;
        guardActive(signal);
        const guardDeclarations = () => {
          const declared = getCurrentTools(context.messages).map((tool) => tool.name);
          // Native compaction/branch summaries bypass prepareRequest/transformContext and
          // deliberately declare no tools. isCompacting covers both SDK operations; an empty
          // conversational projection is NOT this exception. No browser activation is needed.
          if ((session.isCompacting || summaryScope.getStore() === true) && declared.length === 0)
            return false;
          if (!exactBrowserTools(requestedTools, declared))
            throw new Error("direct agent provider declaration mismatch before model invocation");
          return true;
        };
        const conversational = guardDeclarations();
        if (conversational && options.browserJoin !== undefined) {
          await options.browserJoin.ready(session.getActiveToolNames(), signal);
          guardActive(signal);
          guardDeclarations();
        }
        return stream(model, context, streamOptions);
      };
      progressObserver.release = compactionProgress.observe(session);
      return { ...created, services, diagnostics: services.diagnostics };
    };
    return options.browserJoin === undefined
      ? create()
      : runWithBrowserCaller(options.browserJoin.caller, create);
  };
  const runtime = await createAgentSessionRuntime(createRuntime, {
    cwd,
    agentDir,
    sessionManager: SessionManager.create(cwd, parsed.sessionDir),
  });
  return { runtime, messages: parsed.messages };
}

/** JSON print mode alone does not turn swallowed hook errors into a failed exit. */
export async function runDirectAgentPrintMode(
  runtime: Awaited<ReturnType<typeof createDirectAgentRuntime>>["runtime"],
  messages: string[]
): Promise<number> {
  // Pi retains native framing, prompting, retry, compaction, reload and teardown.
  const code = await runPrintMode(runtime, { mode: "json", messages });
  if (code !== 0) return code;
  try {
    // The public runtime retains the final session after dispose, including replacements.
    // The parent captures output only after the process exits successfully.
    assertArtifactReadsComplete(runtime.session.sessionManager);
    return code;
  } catch (error) {
    const failure =
      error instanceof IncompleteArtifactReadError
        ? error.code
        : "ARTIFACT_READ_OBSERVATION_INVALID";
    process.stderr.write(
      `${failure}: direct worker requested-read coverage failed; output was not accepted\n`
    );
    return 1;
  }
}

export async function runDirectAgent(args: string[]): Promise<number> {
  let join: BrowserChildJoin | undefined;
  // Descriptor 3 is reserved by the owned direct runner. Its presence, not an environment
  // role/flag, selects private bootstrap reception. Ordinary children retain the legacy path.
  let privateDescriptor = false;
  try {
    privateDescriptor = fstatSync(3).isSocket();
  } catch {
    /* no private descriptor */
  }
  try {
    if (privateDescriptor)
      join = await receiveBrowserOwnerChild(new Socket({ fd: 3, readable: true, writable: true }));
    const browserJoin = join;
    const run = async () => {
      const { runtime, messages } = await createDirectAgentRuntime(args, { browserJoin });
      return runDirectAgentPrintMode(runtime, messages);
    };
    return await (browserJoin === undefined
      ? run()
      : runWithBrowserCaller(browserJoin.caller, run));
  } finally {
    await join?.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runDirectAgent(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      process.stderr.write("Direct agent SDK setup failed\n");
      process.exitCode = 1;
    }
  );
}
