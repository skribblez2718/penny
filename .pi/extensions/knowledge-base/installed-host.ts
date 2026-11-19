import { isAbsolute, resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { readMaintenanceConfig } from "../../../apps/knowledge-base/src/config.js";
import { createNeo4jReader } from "../../../apps/knowledge-base/src/neo4j.js";
import { createNeo4jRouteReader } from "../../../apps/knowledge-base/src/route.js";
import {
  enrichKnowledgeBase,
  ENRICHMENT_MAX_SECTIONS,
} from "../../../apps/knowledge-base/src/enrichment.js";
import { PI_MODEL_ASSIST_TARGET } from "../../../apps/knowledge-base/src/model-assist.js";
import { APPROVAL_MS, approveModel, modelRuntime, preview } from "./approval.js";
import { createMaintenancePorts, registerKnowledgeBaseMaintenance } from "./maintenance.js";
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

function configuredModel() {
  const model = process.env.PENNY_KB_MODEL_ID;
  return model && model.length <= 96 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(model)
    ? model
    : undefined;
}

export function installedKnowledgeBase(
  pi: ExtensionAPI
): () => KnowledgeBaseReadBinding | undefined {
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
        semantic: ({ ctx, signal }) => {
          const model = configuredModel();
          if (!model || !primary(ctx, projectRoot)) return undefined;
          const operation = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
          return {
            signal: operation,
            runtime: modelRuntime(ctx),
            authorize: (scope, disclosure) =>
              approveModel(
                ctx,
                projectRoot,
                model,
                scope,
                disclosure,
                () =>
                  primary(ctx, projectRoot) &&
                  configuredModel() === model &&
                  pi.getActiveTools().includes("knowledge_base_read"),
                operation
              ),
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
    registerKnowledgeBaseMaintenance(pi, root, {
      ports,
      signal: () => lifetime.signal,
      allow: async ({ ctx: callCtx, signal, action }) => {
        if (!primary(callCtx, root)) return false;
        const operation = AbortSignal.any([
          signal ?? lifetime.signal,
          lifetime.signal,
          AbortSignal.timeout(APPROVAL_MS),
        ]);
        const approved = await callCtx.ui.select(
          `KB ${action}: ${preview(root)}\nDerived graph only; publication rotates retained history and replaces any model-derived rows.`,
          ["Cancel", `Approve ${action} once`],
          { signal: operation }
        );
        return (
          !operation.aborted && primary(callCtx, root) && approved === `Approve ${action} once`
        );
      },
      acquire,
    });
    pi.registerCommand("kb-enrich", {
      description:
        "Review and analyze up to four exact current KB section IDs, then separately approve publication",
      async handler(args, commandCtx) {
        const allowed = () => primary(commandCtx, root);
        if (!allowed() || !commandCtx.isIdle() || busy) {
          commandCtx.ui.notify(
            "KB enrichment refused: requires an idle trusted primary terminal.",
            "warning"
          );
          return;
        }
        const model = configuredModel();
        const runtime = modelRuntime(commandCtx);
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
        const signal = AbortSignal.any([lifetime.signal, commandCtx.signal ?? lifetime.signal]);
        try {
          const result = await enrichKnowledgeBase(root, ports, args.trim().split(/\s+/u), {
            runtime,
            signal,
            authorize: (scope, disclosure) =>
              approveModel(
                commandCtx,
                root,
                model,
                scope,
                disclosure,
                () => allowed() && configuredModel() === model,
                signal
              ),
            authorizePublication: async (summary) => {
              if (!allowed() || configuredModel() !== model || signal.aborted) return false;
              const review = AbortSignal.any([signal, AbortSignal.timeout(APPROVAL_MS)]);
              const choice = await commandCtx.ui.select(
                `Publish KB enrichment for ${preview(root)}?\n${JSON.stringify(summary)}\nReplaces the derived graph and any existing model-derived rows if changed; does not edit Markdown.`,
                ["Cancel", "Publish checked batch once"],
                { signal: review }
              );
              return (
                !review.aborted &&
                allowed() &&
                configuredModel() === model &&
                choice === "Publish checked batch once"
              );
            },
          });
          const message =
            result.kind === "publication" && result.result.kind === "unknown"
              ? " (inspect the proposed generation before retrying)"
              : "";
          commandCtx.ui.notify(
            `KB enrichment: ${JSON.stringify(result)}${message}`,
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
