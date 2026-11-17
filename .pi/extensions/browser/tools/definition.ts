import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Static, TSchema } from "typebox";
import {
  registerTool,
  type ProjectToolDefinition,
  type ProjectToolResult,
} from "../../../lib/pi-tool-registration.js";

/** Browser callbacks need no Pi session context; keep schema and update types exact. */
export type BrowserToolDefinition<
  TParams extends TSchema,
  TDetails = unknown,
  TState = unknown,
> = Omit<ProjectToolDefinition<TParams, TDetails, TState>, "execute"> & {
  execute(
    toolCallId: string,
    params: Static<TParams>,
    signal: AbortSignal | undefined,
    onUpdate: Parameters<ProjectToolDefinition<TParams, TDetails, TState>["execute"]>[3]
  ): Promise<ProjectToolResult<NoInfer<TDetails>>>;
};

/** Host-local definition consumer, not an SDK context or a transport authority. */
export interface BrowserToolSink {
  registerBrowserTool<TParams extends TSchema, TDetails = unknown, TState = unknown>(
    tool: BrowserToolDefinition<TParams, TDetails, TState>
  ): void;
}
export type BrowserToolRegistrationHost = ExtensionAPI | BrowserToolSink;

export function registerBrowserTool<TParams extends TSchema, TDetails = unknown, TState = unknown>(
  host: BrowserToolRegistrationHost,
  tool: BrowserToolDefinition<TParams, TDetails, TState>
): void {
  if ("registerBrowserTool" in host) host.registerBrowserTool(tool);
  else registerTool<TParams, TDetails, TState>(host, tool);
}
