/** Provider-free fixture: real artifact store/reader, native Pi tool events and faux cognition. */
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  getCurrentSystemPrompt,
  InMemoryCredentialStore,
  InMemoryModelsStore,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import { ModelRuntime, type ExtensionFactory } from "@earendil-works/pi-coding-agent";
// Jiti loads this helper outside an extension's package scope; use the current compiled owner.
import {
  ArtifactStore,
  initializePennyState,
  type ArtifactRef,
} from "../../../apps/orchestration/dist/index.js";
import {
  executeArtifactRead,
  loadArtifactRuntimeConfig,
} from "../../extensions/artifacts/artifact-runtime.js";
import {
  ArtifactReadParamsSchema,
  type ArtifactRuntimeConfig,
} from "../../extensions/artifacts/types.js";
import { registerTool } from "../pi-tool-registration.js";

export const MALFORMED_FIRST_READS = [
  "invalid-json",
  "non-object",
  "schema-version",
  "type",
  "non-success",
] as const;
export type MalformedFirstRead = (typeof MALFORMED_FIRST_READS)[number];

export function continuationReader(
  config: ArtifactRuntimeConfig,
  unavailableConfig?: ArtifactRuntimeConfig,
  malformedFirst?: MalformedFirstRead
): ExtensionFactory {
  return (pi) => {
    let firstResult = true;
    registerTool(pi, {
      name: "artifact_read",
      label: "Read fixture",
      description: "Read the exact fixture artifact.",
      parameters: ArtifactReadParamsSchema,
      async execute(_id, params) {
        const { result } = await executeArtifactRead(
          params.range === undefined ? config : (unavailableConfig ?? config),
          params
        );
        const corrupt = firstResult && malformedFirst !== undefined;
        firstResult = false;
        if (!corrupt) return result;
        const first = result.content[0];
        if (first?.type !== "text" || result.isError)
          throw new Error("expected successful fixture reader metadata before corruption");
        const body: unknown = JSON.parse(first.text);
        if (!record(body)) throw new Error("expected fixture reader envelope");
        const text =
          malformedFirst === "invalid-json"
            ? "{not JSON"
            : malformedFirst === "non-object"
              ? "[]"
              : JSON.stringify({
                  ...body,
                  ...(malformedFirst === "schema-version" ? { schema_version: 1 } : {}),
                  ...(malformedFirst === "type" ? { type: "unexpected" } : {}),
                  ...(malformedFirst === "non-success" ? { ok: false } : {}),
                });
        // Keep the native call/result pairing and non-error status; only the envelope is corrupt.
        return { content: [{ type: "text", text }], details: undefined, isError: false };
      },
    });
  };
}

export function continuationInput(root: string) {
  const projectRoot = path.join(root, "project");
  mkdirSync(projectRoot, { recursive: true, mode: 0o700 });
  const env = { PENNY_STATE_ROOT: path.join(root, "state") };
  const state = initializePennyState(projectRoot, { env });
  using store = new ArtifactStore(state.paths.artifacts.root, { projectId: state.projectId });
  const ref = store.persist({
    metadata: {
      schema_version: 2,
      run_id: "predecessor",
      phase: "input",
      branch_id: null,
      kind: "agent-output",
      operation_id: "input",
      version: 1,
      producer: "fixture",
      media_type: "text/plain; charset=utf-8",
      parent_ref: null,
      upstream_refs: [],
    },
    content: "Exact café 🙂 evidence\n".repeat(600),
  });
  const config = loadArtifactRuntimeConfig(projectRoot, env);
  return {
    projectRoot,
    ref,
    env,
    config: { ...config, budget: { ...config.budget, maxBytes: 4096, maxEstimatedTokens: 4096 } },
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export async function continuationProvider(
  ref: ArtifactRef,
  premature: string,
  mode: "finish" | "stall" | "abort" | "unavailable" = "finish",
  onFeedback?: () => void,
  completedText?: string
) {
  const faux = fauxProvider({
    tokensPerSecond: 0,
    models: [{ id: "read-continuation", contextWindow: 131072, maxTokens: 4096 }],
  });
  let prematureSent = false;
  let feedbackSeen = false;
  let pages = 0;
  const nativeSummaryInputs: string[] = [];
  const router: FauxResponseStep = (context) => {
    faux.appendResponses([router]);
    if (
      getCurrentSystemPrompt(context.messages).startsWith(
        "You are a context summarization assistant."
      )
    ) {
      nativeSummaryInputs.push(
        context.messages
          .map((message) =>
            typeof message.content === "string"
              ? message.content
              : message.content
                  .filter((part) => part.type === "text")
                  .map((part) => part.text)
                  .join("")
          )
          .join("\n")
      );
      return fauxAssistantMessage(
        "Continue the original exact-read assignment; do not accept partial evidence."
      );
    }
    const hasFeedback = context.messages.some((message) => {
      const text =
        typeof message.content === "string"
          ? message.content
          : message.content
              .filter((part) => part.type === "text")
              .map((part) => part.text)
              .join("");
      return text.includes("ARTIFACT_READ_INCOMPLETE:");
    });
    if (hasFeedback && !feedbackSeen) {
      feedbackSeen = true;
      onFeedback?.();
    }
    if (mode === "abort" && feedbackSeen)
      return fauxAssistantMessage("cancelled partial", {
        stopReason: "aborted",
        errorMessage: "fixture cancellation",
      });
    const results = context.messages
      .filter((message) => message.role === "toolResult")
      .filter((message) => message.toolName === "artifact_read");
    const last = results[results.length - 1];
    if (last === undefined) {
      if (!prematureSent)
        return fauxAssistantMessage(
          fauxToolCall("artifact_read", { artifact: ref.artifact_id }, { id: "initial" })
        );
      if (!hasFeedback) return fauxAssistantMessage(premature);
      const feedbackText = context.messages
        .map((message) =>
          typeof message.content === "string"
            ? message.content
            : message.content
                .filter((part) => part.type === "text")
                .map((part) => part.text)
                .join("")
        )
        .join("\n");
      const argumentLine = feedbackText.split("\n").find((line) => line.startsWith('{"artifact":'));
      if (argumentLine === undefined)
        throw new Error("fixture continuation arguments absent after compaction");
      const args: unknown = JSON.parse(argumentLine);
      if (
        !record(args) ||
        args.artifact !== ref.artifact_id ||
        !record(args.range) ||
        typeof args.range.start !== "number" ||
        typeof args.range.end !== "number"
      )
        throw new Error("invalid fixture continuation after compaction");
      pages++;
      return fauxAssistantMessage(
        fauxToolCall(
          "artifact_read",
          {
            artifact: ref.artifact_id,
            range: { start: args.range.start, end: args.range.end },
          },
          { id: `recovered-${pages}` }
        )
      );
    }
    // The premature final must not depend on parsing the reader result: malformed-first
    // regressions exercise the owner's observation guard, not a faux-provider parse error.
    if (!prematureSent) {
      prematureSent = true;
      return fauxAssistantMessage(premature);
    }
    if (!hasFeedback) return fauxAssistantMessage(premature);
    if (mode === "stall") return fauxAssistantMessage(premature + " (again)");
    const first = last.content[0];
    if (first?.type !== "text") throw new Error("fixture reader did not deliver metadata");
    const body: unknown = JSON.parse(first.text);
    if (!record(body)) throw new Error("fixture reader metadata malformed");
    if (mode === "unavailable" && body.ok === false)
      return fauxAssistantMessage("UNVERIFIABLE: observed artifact_read failure.");
    if (body.truncated === false)
      return fauxAssistantMessage(
        completedText ?? [
          { type: "text", text: "Complete exact " },
          { type: "text", text: "result🙂" },
        ]
      );
    if (
      !record(body.next_range) ||
      typeof body.next_range.start !== "number" ||
      typeof body.next_range.end !== "number"
    )
      throw new Error("missing fixture continuation");
    pages++;
    return fauxAssistantMessage(
      fauxToolCall(
        "artifact_read",
        {
          artifact: ref.artifact_id,
          range: { start: body.next_range.start, end: body.next_range.end },
        },
        { id: `page-${pages}` }
      )
    );
  };
  faux.setResponses([router]);
  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsStore: new InMemoryModelsStore(),
    modelsPath: null,
    refreshOnCreate: false,
    allowModelNetwork: false,
  });
  modelRuntime.registerNativeProvider(faux.provider);
  return {
    faux,
    modelRuntime,
    feedbackSeen: () => feedbackSeen,
    nativeSummaryInputs: () => [...nativeSummaryInputs],
  };
}
