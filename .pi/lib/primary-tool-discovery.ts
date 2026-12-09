import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { TSchema } from "typebox";
import { registerTool, type ProjectToolDefinition } from "./pi-tool-registration.js";

export function usesPrimaryToolSearch(pi: ExtensionAPI, ctx: ExtensionContext): boolean {
  return (
    process.env.PENNY_RUNTIME_ROLE === undefined &&
    pi.getActiveTools().includes("tool_search") &&
    ctx.mode === "tui" &&
    ctx.isProjectTrusted()
  );
}

interface Registration {
  installForSearch(): void;
}

interface DiscoveryState {
  readonly pending: Map<string, Registration>;
  readonly deferred: Map<string, "direct" | "model-only">;
  enabled: boolean;
}

const states = new WeakMap<ExtensionAPI, DiscoveryState>();

function discoveryState(pi: ExtensionAPI): DiscoveryState {
  const existing = states.get(pi);
  if (existing !== undefined) return existing;
  const state: DiscoveryState = { pending: new Map(), deferred: new Map(), enabled: false };
  states.set(pi, state);

  pi.on("session_start", (_event, ctx) => {
    state.enabled = usesPrimaryToolSearch(pi, ctx);
    if (!state.enabled || state.pending.size === 0) return;
    // A restored branch can already have tools explicitly loaded in its transcript.
    const fresh = !ctx.sessionManager.getBranch().some((entry) => entry.type === "message");
    for (const registration of state.pending.values()) registration.installForSearch();
    if (fresh) pi.setActiveTools(pi.getActiveTools().filter((name) => !state.pending.has(name)));
    state.pending.clear();
  });

  // Pi's deferred exposure makes an inactive tool callable from another tool.
  // Preserve the original direct/model-only permission at the same dispatch boundary.
  pi.on("tool_call", (event) => {
    if (event.parentToolCallId === undefined) return undefined;
    const original = state.deferred.get(event.toolName);
    if (
      original === "model-only" ||
      (original === "direct" && !pi.getActiveTools().includes(event.toolName))
    ) {
      return {
        block: true,
        reason: "Tool must be reached through its original model-facing route.",
      };
    }
    return undefined;
  });

  return state;
}

/** Enroll a tool in primary discovery without changing its strict worker definition. */
export function registerPrimaryTool<TParams extends TSchema, TDetails = unknown, TState = unknown>(
  pi: ExtensionAPI,
  tool: ProjectToolDefinition<TParams, TDetails, TState> & {
    /** Keep this tool out of Pi search and let its existing loader activate it. */
    primaryDiscovery?: "loader-only";
  }
): void {
  const { primaryDiscovery, ...definition } = tool;
  const original = definition.exposure ?? "direct";
  if (definition.defaultActive === false || (original !== "direct" && original !== "model-only")) {
    registerTool<TParams, TDetails, TState>(pi, definition);
    return;
  }

  const state = discoveryState(pi);
  const registration: Registration = {
    installForSearch() {
      if (primaryDiscovery === "loader-only") {
        registerTool<TParams, TDetails, TState>(pi, { ...definition, defaultActive: false });
      } else {
        registerTool<TParams, TDetails, TState>(pi, { ...definition, exposure: "deferred" });
        state.deferred.set(definition.name, original);
      }
    },
  };
  if (state.enabled) {
    registration.installForSearch();
  } else {
    registerTool<TParams, TDetails, TState>(pi, definition);
    state.pending.set(definition.name, registration);
  }
}
