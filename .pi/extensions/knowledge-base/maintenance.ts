import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { registerTool } from "../../lib/pi-tool-registration.js";
import {
  createNeo4jPublisher,
  createNeo4jReader,
  type Neo4jConfig,
} from "../../../apps/knowledge-base/src/neo4j.js";
import {
  refreshKnowledgeBase,
  type KnowledgeBaseMaintenancePorts,
} from "../../../apps/knowledge-base/src/refresh.js";
import type { ReadCall } from "./index.js";

export const KNOWLEDGE_BASE_MAINTAIN = "knowledge_base_maintain";
const MaintenanceRequest = Type.Object(
  {
    action: Type.Union([Type.Literal("refresh"), Type.Literal("rebuild")], {
      description:
        "Refresh only when derived identity changes; rebuild forces a new generation and rotates retained history.",
    }),
  },
  { additionalProperties: false }
);

export interface MaintenanceBinding {
  readonly ports: KnowledgeBaseMaintenancePorts;
  readonly signal?: () => AbortSignal;
  readonly acquire?: () => (() => void) | undefined;
  /** Verify explicit operator approval for this host project root, exact action and call. */
  readonly allow: (
    request: ReadCall & { readonly projectRoot: string; readonly action: "refresh" | "rebuild" }
  ) => boolean | Promise<boolean>;
}

/** Trusted binding for prepared, separately authorized publication configuration. */
export function createMaintenancePorts(
  config: Omit<Neo4jConfig, "worktreeId">
): KnowledgeBaseMaintenancePorts {
  return {
    reader: (worktreeId) => createNeo4jReader({ ...config, worktreeId }),
    publisher: (worktreeId) => createNeo4jPublisher({ ...config, worktreeId }),
  };
}

export function registerKnowledgeBaseMaintenance(
  pi: ExtensionAPI,
  projectRoot: string,
  binding: MaintenanceBinding
) {
  let busy = false;
  registerTool(pi, {
    name: KNOWLEDGE_BASE_MAINTAIN,
    label: "Maintain documentation graph",
    description:
      "Refresh or rebuild the configured project's local derived Markdown graph and report publication and freshness separately. Use only for explicitly approved primary-session maintenance; refresh or rebuild requires the host's trusted allow decision. Rebuild rotates the retained generation. Do not use for ordinary reads, Markdown edits, or an unverified retry after unknown publication.",
    exposure: "model-only",
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    parameters: MaintenanceRequest,
    async execute(toolCallId, params, signal, _update, ctx) {
      const answer = (status: string, instruction: string) => ({
        content: [{ type: "text" as const, text: `${status}: ${instruction}` }],
        isError: true,
      });
      const active = () => pi.getActiveTools().includes(KNOWLEDGE_BASE_MAINTAIN);
      if (!Value.Check(MaintenanceRequest, params) || !active())
        return answer("Refused", "Invalid or inactive maintenance request.");
      if (busy) return answer("Unavailable", "Maintenance is already in progress.");
      const release = binding.acquire?.();
      if (binding.acquire && !release)
        return answer("Unavailable", "Maintenance is already in progress.");
      const signals = [signal, ctx.signal, binding.signal?.()].filter(
        (value) => value !== undefined
      );
      const operation = signals.length ? AbortSignal.any(signals) : undefined;
      busy = true;
      try {
        if (
          operation?.aborted ||
          (await binding.allow({
            toolCallId,
            ctx,
            signal: operation,
            projectRoot,
            action: params.action,
          })) !== true ||
          !active() ||
          operation?.aborted
        )
          return answer("Refused", "No active trusted authorization for this maintenance action.");
        const result = await refreshKnowledgeBase(projectRoot, binding.ports, {
          mode: params.action,
          signal: operation,
        });
        const verified =
          result.kind === "unchanged" ||
          (result.kind === "published" && result.freshness === "current");
        const instruction = verified
          ? "Observed current at verification; later reads still recheck."
          : result.kind === "unknown"
            ? "Publication outcome unknown. Inspect the proposed generation before retrying."
            : "No verified correction. Inspect status and verify the current original before reliance.";
        return {
          content: [{ type: "text", text: JSON.stringify({ ...result, instruction }) }],
          isError: !verified,
        };
      } catch {
        return answer(
          "Failed",
          "The trusted maintenance binding or policy could not be verified; do not assume a correction."
        );
      } finally {
        release?.();
        busy = false;
      }
    },
  });
}
