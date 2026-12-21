import { isAbsolute, resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { readMaintenanceConfig } from "../../../apps/knowledge-base/src/config.js";
import { createNeo4jReader, Neo4jError } from "../../../apps/knowledge-base/src/neo4j.js";
import { createNeo4jRouteReader } from "../../../apps/knowledge-base/src/route.js";
import {
  enrichKnowledgeBase,
  ENRICHMENT_MAX_SECTIONS,
} from "../../../apps/knowledge-base/src/enrichment.js";
import { PI_MODEL_ASSIST_TARGET } from "../../../apps/knowledge-base/src/model-assist.js";
import { QWEN_MODEL_ID, QWEN_TARGET } from "../../../apps/knowledge-base/src/qwen-rerank.js";
import {
  authorizeEnrichment,
  modelRuntime,
  reviewPublication,
  TERRA_MODEL_ID,
} from "./approval.js";
import {
  createMaintenancePorts,
  KNOWLEDGE_BASE_MAINTAIN,
  type registerKnowledgeBaseMaintenance,
} from "./maintenance.js";
import { exactLocalQwenInstalled } from "./nomic-http.js";
import { installedDenseSeeds } from "./installed-dense.js";
import { installOpenAIPilot } from "./installed-ingestion.js";
import { installOntologyPreview } from "./ontology-preview.js";
import type { KnowledgeBaseReadBinding } from "./index.js";

function primary(ctx: ExtensionContext, root: string) {
  const role = process.env.PENNY_RUNTIME_ROLE;
  return (
    (role === undefined || role === "primary") &&
    process.env.PENNY_KB_PRIMARY === "1" &&
    process.env.PROJECT_ROOT === root &&
    ctx.mode === "tui" &&
    ctx.hasUI &&
    ctx.isProjectTrusted() &&
    resolve(ctx.cwd) === root
  );
}

function configuredEnrichmentModel() {
  const model = process.env.PENNY_KB_ENRICHMENT_MODEL_ID;
  return model && model.length <= 96 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(model)
    ? model
    : undefined;
}

const QWEN_CATALOG_URL = /^http:\/\/(?:localhost|127\.0\.0\.1):11434\/v1\/?$/u;

function hasQwenCatalogModel(ctx: ExtensionContext): boolean {
  // Pi supplies catalog identity only; never use its endpoint or runtime to dispatch.
  const model = ctx.modelRegistry.find("ollama", QWEN_MODEL_ID);
  return (
    model?.provider === "ollama" &&
    model.id === QWEN_MODEL_ID &&
    model.api === "openai-completions" &&
    typeof model.baseUrl === "string" &&
    QWEN_CATALOG_URL.test(model.baseUrl)
  );
}

export function installedKnowledgeBase(
  pi: ExtensionAPI,
  registerMaintenance?: typeof registerKnowledgeBaseMaintenance
): () => KnowledgeBaseReadBinding | undefined {
  installOpenAIPilot(pi, primary);
  installOntologyPreview(pi, primary);
  let connection:
    | { binding: KnowledgeBaseReadBinding; config: ReturnType<typeof readMaintenanceConfig> }
    | undefined;
  let lifetime = new AbortController();
  let adminRegistered = false;
  let busy = false;
  const acquire = () => {
    if (busy) return undefined;
    busy = true;
    return () => {
      busy = false;
    };
  };
  const readBinding = () => {
    const projectRoot = process.env.PROJECT_ROOT;
    if (!projectRoot || !isAbsolute(projectRoot) || resolve(projectRoot) !== projectRoot)
      return undefined;
    if (connection)
      return connection.binding.projectRoot === projectRoot ? connection.binding : undefined;
    try {
      const config = readMaintenanceConfig(process.env);
      const binding: KnowledgeBaseReadBinding = {
        projectRoot,
        allowRead: () => process.env.PROJECT_ROOT === projectRoot,
        ports: {
          reader: (worktreeId) => createNeo4jRouteReader({ ...config, worktreeId }),
          impactReader: (worktreeId) => createNeo4jReader({ ...config, worktreeId }),
        },
        defaultSearchMode: "semantic",
        semantic: ({ ctx, signal }) => {
          const operation = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
          const allowed = () =>
            !operation.aborted &&
            process.env.PENNY_KB_RERANK_MODEL_ID === QWEN_MODEL_ID &&
            primary(ctx, projectRoot) &&
            pi.getActiveTools().includes("knowledge_base_read");
          if (!allowed()) return undefined;
          // Select the route before checking the catalog. A missing exact model is a
          // semantic failure, not a reason to silently choose lexical search.
          const localAuthorized = () => allowed() && process.env.PENNY_KB_LOCAL_SEARCH === "1";
          const modelAvailable = () => localAuthorized() && hasQwenCatalogModel(ctx);
          return {
            kind: "qwen",
            modelAvailable,
            denseSeeds: installedDenseSeeds(projectRoot, localAuthorized, modelAvailable),
            signal: operation,
            authorize: () => undefined, // Never issue a public/synthetic or SDK grant here.
            async authorizeLocal(scope, disclosure) {
              // The route derives disclosure from the captured worktree, filtering out protocol
              // sources; the scorer binds its exact serialized pairs and ordered IDs to the digest.
              if (
                scope.operation !== "rerank" ||
                scope.target !== QWEN_TARGET ||
                scope.candidateIds.length !== disclosure.excerpts.length ||
                !scope.candidateIds.every((id, i) => disclosure.excerpts[i].id === id) ||
                !modelAvailable() ||
                !(await exactLocalQwenInstalled(operation)) ||
                !modelAvailable()
              )
                return undefined;
              return {
                requestDigest: scope.requestDigest,
                dataClass: "local-only",
                provider: QWEN_TARGET.provider,
                modelId: QWEN_MODEL_ID,
                expiresAt: Date.now() + 30_000,
              };
            },
          };
        },
      };
      connection = { binding, config };
      return binding;
    } catch {
      return undefined;
    }
  };
  pi.on("session_shutdown", () => lifetime.abort());
  pi.on("session_start", (_event, ctx) => {
    if (lifetime.signal.aborted) lifetime = new AbortController();
    const host = readBinding();
    if (!host || !connection || !primary(ctx, host.projectRoot) || adminRegistered) return;
    const root = host.projectRoot;
    const ports = createMaintenancePorts(connection.config);
    adminRegistered = true;
    registerMaintenance?.(pi, root, {
      ports,
      signal: () => lifetime.signal,
      allow: ({ ctx: callCtx }) => primary(callCtx, root),
      isCurrent: ({ ctx: callCtx }) => primary(callCtx, root),
      reviewChanges: ({ ctx: callCtx, signal, action }, changes) =>
        reviewPublication(
          callCtx,
          root,
          { action, changes },
          () => primary(callCtx, root) && pi.getActiveTools().includes(KNOWLEDGE_BASE_MAINTAIN),
          signal
        ),
      acquire,
    });
    pi.registerCommand("kb-enrich", {
      description:
        "Send up to four selected public KB sections for enrichment; configured Terra can skip disclosure review, not publication approval",
      async handler(args, commandCtx) {
        const allowed = () => primary(commandCtx, root);
        if (!allowed() || !commandCtx.isIdle() || busy) {
          commandCtx.ui.notify(
            "KB enrichment refused: requires an idle trusted primary terminal.",
            "warning"
          );
          return;
        }
        const model = configuredEnrichmentModel();
        const signal = AbortSignal.any([lifetime.signal, commandCtx.signal ?? lifetime.signal]);
        // Choose consent mode once; a mid-call change cannot upgrade an unreviewed request.
        const standing =
          model === TERRA_MODEL_ID && process.env.PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS === "1";
        const permitted = () =>
          !signal.aborted &&
          allowed() &&
          configuredEnrichmentModel() === model &&
          (!standing || process.env.PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS === "1");
        const runtime = modelRuntime(commandCtx, permitted);
        if (!model || !runtime.getPhysicalModel(PI_MODEL_ASSIST_TARGET.provider, model)) {
          commandCtx.ui.notify(
            "KB enrichment unavailable: exact configured model/auth is missing.",
            "warning"
          );
          return;
        }
        if (args.length > ENRICHMENT_MAX_SECTIONS * 80) {
          commandCtx.ui.notify(
            "KB enrichment refused: section selection exceeds its bound.",
            "warning"
          );
          return;
        }
        const release = acquire();
        if (!release) return;
        const ids = args.trim().split(/\s+/u);
        try {
          let approved = false;
          const result = await enrichKnowledgeBase(
            root,
            {
              reader: ports.reader,
              publisher: (worktreeId) => ({
                publish(expected, candidate, publishSignal) {
                  if (signal.aborted || publishSignal?.aborted) throw new Neo4jError("cancelled");
                  if (!approved || !permitted()) throw new Neo4jError("refused");
                  return ports.publisher(worktreeId).publish(expected, candidate, publishSignal);
                },
              }),
            },
            ids,
            {
              runtime,
              signal,
              authorize: (scope, disclosure) =>
                authorizeEnrichment(
                  commandCtx,
                  root,
                  model,
                  ids,
                  standing,
                  scope,
                  disclosure,
                  permitted,
                  signal
                ),
              authorizePublication: async (summary) => {
                approved = await reviewPublication(
                  commandCtx,
                  root,
                  { action: "enrich", summary },
                  permitted,
                  signal
                );
                return approved;
              },
            }
          );
          let receipt: unknown = result;
          if ("summary" in result) {
            const {
              summary: { selected, admitted, rejected, ignored, changes },
              ...outcome
            } = result;
            receipt = {
              ...outcome,
              summary: {
                selected,
                admitted,
                rejected,
                ignored,
                changes: {
                  added: changes.added.length,
                  retained: changes.retained.length,
                  removed: changes.removed.length,
                },
              },
            };
          }
          const message =
            result.kind === "publication" && result.result.kind === "unknown"
              ? " (inspect the proposed generation before retrying)"
              : "";
          commandCtx.ui.notify(
            `KB enrichment: ${JSON.stringify(receipt)}${message}`,
            result.kind === "publication" &&
              (result.result.kind === "unchanged" ||
                (result.result.kind === "published" && result.result.freshness === "current"))
              ? "info"
              : "warning"
          );
        } finally {
          release();
        }
      },
    });
  });
  return readBinding;
}
