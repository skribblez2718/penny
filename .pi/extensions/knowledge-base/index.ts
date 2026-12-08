import type {
  ExtensionAPI,
  ExtensionContext,
  ExtensionFactory,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { Value } from "typebox/value";
import type { ProjectToolResult } from "../../lib/pi-tool-registration.js";
import { registerPrimaryTool } from "../../lib/primary-tool-discovery.js";
import {
  createKnowledgeBaseRoute,
  RouteRequestSchema,
  type RouteReadOptions,
  type RoutePorts,
  type RouteResult,
} from "../../../apps/knowledge-base/src/route.js";
import { installedKnowledgeBase } from "./installed-host.js";
import { registerKnowledgeBaseMaintenance, type MaintenanceBinding } from "./maintenance.js";
import { compactSearchText } from "./search-format.js";

export const KNOWLEDGE_BASE_READ = "knowledge_base_read";
export {
  createKnowledgeBaseIngestionExtension,
  KNOWLEDGE_BASE_INGEST_COMMAND,
  type KnowledgeBaseIngestionBinding,
  type KnowledgeBaseIngestionJob,
} from "./ingestion.js";
export {
  createMaintenancePorts,
  KNOWLEDGE_BASE_MAINTAIN,
  type MaintenanceBinding,
} from "./maintenance.js";

export interface ReadCall {
  readonly toolCallId: string;
  readonly ctx: ExtensionContext;
  readonly signal: AbortSignal | undefined;
}

export interface KnowledgeBaseReadBinding {
  readonly projectRoot: string;
  readonly ports: RoutePorts;
  /** Additional host policy, not a substitute for exact active-tool admission by Pi. */
  readonly allowRead?: (call: ReadCall) => boolean;
  /** Opt in to semantic for omitted-mode searches, only when semantic(call) admits the call. */
  readonly defaultSearchMode?: "semantic";
  /** Host-only presentation of verified-current search receipts. Omit for full. */
  readonly searchResultFormat?: "full" | "compact";
  readonly semantic?: (call: ReadCall) => RouteReadOptions["semantic"];
  readonly allowProtocolSource?: (
    binding: Parameters<NonNullable<RouteReadOptions["allowProtocolSource"]>>[0],
    call: ReadCall
  ) => boolean;
}
export type KnowledgeBaseHost = KnowledgeBaseReadBinding &
  (
    | { readonly audience: "catalog"; readonly maintenance?: never }
    | { readonly audience: "primary"; readonly maintenance?: MaintenanceBinding }
  );

function text(content: string, isError = false): ProjectToolResult {
  return { content: [{ type: "text", text: content }], isError };
}
function toolResult(
  result: RouteResult,
  searchResultFormat?: KnowledgeBaseReadBinding["searchResultFormat"]
): ProjectToolResult {
  if (!("freshness" in result)) {
    return text(
      `${result.status} (${result.stage}: ${result.reason}). ${result.instruction}`,
      true
    );
  }
  if (result.status === "impact") {
    const { instruction, ...receipt } = result;
    return text(`Impact review: ${result.kind}. ${instruction}\n${JSON.stringify(receipt)}`);
  }
  if (result.status !== "source" && result.status !== "working-source") {
    const { instruction, ...receipt } = result;
    const label =
      result.freshness === "working-copy"
        ? result.status
        : `Verified current; ${result.mode} discovery: ${result.status}`;
    const fullText = `${label}. ${instruction}\n${JSON.stringify(receipt)}`;
    return text(
      searchResultFormat === "compact" &&
        result.freshness === "verified-current" &&
        result.mode !== "direct"
        ? compactSearchText(fullText)
        : fullText
    );
  }
  const { instruction, text: original, ...metadata } = result;
  return {
    content: [
      { type: "text", text: `${instruction}\n${JSON.stringify(metadata)}` },
      { type: "text", text: original },
    ],
  };
}

const ReadToolParams = Type.Object(
  { request: RouteRequestSchema },
  { additionalProperties: false }
);

function registerRead(pi: ExtensionAPI, binding: () => KnowledgeBaseReadBinding | undefined) {
  let engine: ReturnType<typeof createKnowledgeBaseRoute> | undefined;
  let host: KnowledgeBaseReadBinding | undefined;
  registerPrimaryTool(pi, {
    name: KNOWLEDGE_BASE_READ,
    label: "Read documentation graph",
    description:
      "Discover current Markdown guidance by task search or exact path, section, supported entity, reference or backlinks, and read the complete admitted original by path. Use for Penny documentation navigation and impact review of exact changed paths against the retained prior generation. Impact windows are not completed reads or a drift verdict. Search and graph relationships are leads, not completed source reads, new obligations, or trusted triggers; follow continuations and read all applicable originals. Choose exact graph lookup, semantic discovery, or both in either order. In a configured trusted interactive primary, semantic search needs the protected PENNY_KB_LOCAL_SEARCH=1 opt-in. Without it, semantic search is refused without a dialog or lexical fallback. With it, fixed local Ollama dengcao/Qwen3-Reranker-4B:Q8_0 gets the ordinary task query and bounded non-protocol excerpts from the authorized current worktree; with a current reviewed vector pack, nomic-embed-text:latest gets only the query. No per-query dialog or permission for external processing or export. SDK hosts require their own authorization. Choose lexical for model-free search. When the index lags, ordinary source, path and lexical results are labeled working-copy and supply no graph relationships. Do not use for other corpora, protocol activation, graph administration or source edits.",
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    parameters: ReadToolParams,
    async execute(toolCallId, params, signal, _update, ctx) {
      const active = () => pi.getActiveTools().includes(KNOWLEDGE_BASE_READ);
      if (!active()) return text("Refused: this session does not admit knowledge_base_read.", true);
      if (!Value.Check(ReadToolParams, params)) return text("Refused: invalid read request.", true);
      let usage: ProjectToolResult["usage"];
      const withUsage = (result: ProjectToolResult): ProjectToolResult =>
        usage === undefined ? result : { ...result, usage };
      try {
        host ??= binding();
        if (!host)
          return text(
            "Unavailable: no trusted local knowledge-base read binding. Use independently authorized current-source routing, or stop before reliance.",
            true
          );
        const operation =
          signal && ctx.signal && signal !== ctx.signal
            ? AbortSignal.any([signal, ctx.signal])
            : (signal ?? ctx.signal);
        const call = { toolCallId, ctx, signal: operation };
        const allowed = () =>
          active() &&
          !operation?.aborted &&
          (host?.allowRead === undefined || host.allowRead(call) === true);
        if (!allowed())
          return text("Refused: read grant unavailable in this session or phase.", true);
        engine ??= createKnowledgeBaseRoute(host.projectRoot, host.ports);
        const request = params.request;
        const useSemanticDefault =
          request.action === "search" &&
          request.mode === undefined &&
          host.defaultSearchMode === "semantic";
        const semantic =
          request.action === "search" && (request.mode === "semantic" || useSemanticDefault)
            ? host.semantic?.(call)
            : undefined;
        const effectiveRequest =
          useSemanticDefault && semantic ? { ...request, mode: "semantic" as const } : request;
        const options: RouteReadOptions = {
          signal: operation,
          ...(host.allowProtocolSource === undefined
            ? {}
            : {
                allowProtocolSource: (scope) =>
                  allowed() && host?.allowProtocolSource?.(scope, call) === true,
              }),
        };
        // Apply active-tool and host read authority around either kind of grant.
        function guard<Args extends unknown[], Grant>(
          authorize: (...args: Args) => Grant | Promise<Grant>
        ) {
          return async (...args: Args) => {
            if (!allowed()) return undefined;
            const grant = await authorize(...args);
            return allowed() ? grant : undefined;
          };
        }
        const result = await engine.read(effectiveRequest, {
          ...options,
          semantic: !semantic
            ? undefined
            : semantic.kind === "qwen"
              ? {
                  signal: semantic.signal,
                  authorize: guard(semantic.authorize.bind(semantic)),
                  authorizeLocal:
                    semantic.authorizeLocal && guard(semantic.authorizeLocal.bind(semantic)),
                  kind: "qwen",
                  denseSeeds: semantic.denseSeeds,
                  modelAvailable: () => allowed() && semantic.modelAvailable(),
                }
              : {
                  signal: semantic.signal,
                  authorize: guard(semantic.authorize.bind(semantic)),
                  runtime: {
                    getPhysicalModel: (provider, id) =>
                      semantic.runtime.getPhysicalModel(provider, id),
                    streamSimple: (...args) => {
                      const stream = semantic.runtime.streamSimple(...args);
                      // Observe final SDK usage without consuming or waiting for the stream.
                      void stream.result().then(
                        (reply) => {
                          usage = reply.usage;
                        },
                        () => undefined
                      );
                      return stream;
                    },
                  },
                },
        });
        if (
          !allowed() ||
          (semantic?.kind === "qwen" &&
            "freshness" in result &&
            (semantic.signal?.aborted || !semantic.modelAvailable()))
        )
          return withUsage(
            text(
              "Refused or interrupted: active read authority no longer verified; no evidence delivered.",
              true
            )
          );
        return withUsage(
          toolResult(
            result,
            effectiveRequest.action === "search" ? host.searchResultFormat : undefined
          )
        );
      } catch {
        return withUsage(
          text(
            "Failed: the trusted read binding or policy could not be verified. No graph evidence delivered.",
            true
          )
        );
      }
    },
  });
}

/** Trusted composition seam; the worker binding cannot register maintenance. */
export function createKnowledgeBaseExtension(binding: KnowledgeBaseHost): ExtensionFactory {
  return (pi) => {
    registerRead(pi, () => binding);
    if (binding.audience === "primary" && binding.maintenance) {
      registerKnowledgeBaseMaintenance(pi, binding.projectRoot, binding.maintenance);
    }
  };
}

/** Conventional Pi entry; only the trusted interactive primary may add write or model capability. */
export default function knowledgeBase(pi: ExtensionAPI): void {
  registerRead(pi, installedKnowledgeBase(pi));
}
