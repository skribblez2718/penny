import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerPrimaryTool } from "../../lib/primary-tool-discovery.js";
import type { BrowserCaller } from "../../../apps/orchestration/dist/browser-caller.js";
import type { BrowserToolSink, BrowserToolDefinition } from "./tools/definition.js";
import type { TSchema } from "typebox";
import { BrowserOwnerClientError } from "../../../apps/orchestration/dist/browser-owner-wire.js";
import { snapshotReport } from "./snapshot-result.js";
import { BROWSER_CORE_TOOLS } from "./tool-loading.js";

/** Keep every original definition/schema. Route callbacks, never impersonate Page/SDK context.
 * Persistent details are deliberately left undefined: wire data cannot assert the generic
 * local callback's detail type. Its validated model-visible content is preserved. */
export function browserCallerToolSink(
  pi: ExtensionAPI,
  resolve: () => Promise<BrowserCaller | null>,
  primary: () => boolean,
  local: <T>(
    operation: () => Promise<T>,
    name: string,
    signal: AbortSignal | undefined
  ) => Promise<T> = (operation) => operation()
): BrowserToolSink {
  return {
    registerBrowserTool<TParams extends TSchema, TDetails = unknown, TState = unknown>(
      tool: BrowserToolDefinition<TParams, TDetails, TState>
    ) {
      registerPrimaryTool<TParams, TDetails, TState>(pi, {
        ...tool,
        ...(!BROWSER_CORE_TOOLS.includes(tool.name) ? { primaryDiscovery: "loader-only" } : {}),
        async execute(id, params, signal, onUpdate) {
          const caller = await resolve();
          if (caller === null)
            return local(() => tool.execute(id, params, signal, onUpdate), tool.name, signal);
          try {
            return await caller.execute(
              tool.name,
              params,
              signal,
              primary() ? () => pi.getActiveTools() : undefined
            );
          } catch (error) {
            // The existing caller wire reduces callback errors to this fixed code.
            // Recover only snapshot status, not raw diagnostics or generic details.
            if (
              tool.name !== "browser_snapshot" ||
              !(error instanceof BrowserOwnerClientError) ||
              error.code !== "BROWSER_TOOL_REPORTED_ERROR"
            )
              throw error;
            const report = snapshotReport({ tree: null, error: "SNAPSHOT_NATIVE_CAPTURE_FAILED" });
            return {
              content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
              isError: true,
            };
          }
        },
      });
    },
  };
}
