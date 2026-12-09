import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { registerPrimaryTool } from "../../lib/primary-tool-discovery.js";
import {
  createNeo4jPublisher,
  createNeo4jReader,
  Neo4jError,
  type Neo4jConfig,
} from "../../../apps/knowledge-base/src/neo4j.js";
import {
  refreshKnowledgeBase,
  type EnrichmentChanges,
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

type MaintenanceCall = ReadCall & {
  readonly signal: AbortSignal;
  readonly projectRoot: string;
  readonly action: "refresh" | "rebuild";
};

export interface MaintenanceBinding {
  readonly ports: KnowledgeBaseMaintenancePorts;
  readonly signal?: () => AbortSignal;
  readonly acquire?: () => (() => void) | undefined;
  /** Admit the exact action and call. If no review is supplied, this is the action approval. */
  readonly allow: (request: MaintenanceCall) => boolean | Promise<boolean>;
  /** Optional ongoing host authority check; never prompts or grants approval. */
  readonly isCurrent?: (request: MaintenanceCall) => boolean;
  /** One decision for the exact candidate, even if a write has no annotations to review. */
  readonly reviewChanges?: (
    request: MaintenanceCall,
    changes: EnrichmentChanges
  ) => Promise<boolean>;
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
  registerPrimaryTool(pi, {
    name: KNOWLEDGE_BASE_MAINTAIN,
    label: "Maintain documentation graph",
    description:
      "Refresh or rebuild the configured project's local derived Markdown graph and report publication and freshness separately. Use only for explicitly approved primary-session maintenance; publication requires host authorization for the exact action and review of annotation changes. A new generation rotates retained history. Neither action calls a model. Do not use for ordinary reads, Markdown edits, or an unverified retry after unknown publication.",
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
      busy = true;
      try {
        const signals = [signal, ctx.signal, binding.signal?.()].filter(
          (value) => value !== undefined
        );
        const operation = AbortSignal.any(signals);
        const request: MaintenanceCall = {
          toolCallId,
          ctx,
          signal: operation,
          projectRoot,
          action: params.action,
        };
        const permitted = () =>
          active() &&
          !operation.aborted &&
          (binding.isCurrent === undefined || binding.isCurrent(request) === true);
        if (!permitted() || (await binding.allow(request)) !== true || !permitted())
          return answer("Refused", "No active trusted authorization for this maintenance action.");

        const review = binding.reviewChanges?.bind(binding);
        let approved = false;
        const reviewChanges =
          review &&
          (async (changes: EnrichmentChanges) => {
            approved = permitted() && (await review(request, changes)) === true && permitted();
            return approved;
          });
        const ports: KnowledgeBaseMaintenancePorts = {
          reader: (worktreeId) => binding.ports.reader(worktreeId),
          publisher: (worktreeId) => ({
            async publish(expected, candidate, publishSignal) {
              const checkAuthority = () => {
                if (operation.aborted || publishSignal?.aborted) throw new Neo4jError("cancelled");
                if (!permitted()) throw new Neo4jError("refused");
              };
              checkAuthority();
              // The writer is reachable only after the core-reviewed candidate passed its fences.
              if (review && !approved) throw new Neo4jError("refused");
              return binding.ports
                .publisher(worktreeId)
                .publish(expected, candidate, publishSignal);
            },
          }),
        };
        const result = await refreshKnowledgeBase(projectRoot, ports, {
          mode: request.action,
          reviewChanges,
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
