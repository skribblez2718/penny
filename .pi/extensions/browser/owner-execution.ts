import { Type, type TSchema } from "typebox";
import { Value } from "typebox/value";
import type { ProjectToolResult } from "../../lib/pi-tool-registration.js";
import type { BrowserToolSink } from "./tools/definition.js";
import { ownerData, ProfileOwnerError } from "./owner-state.js";
import { parseConfiguredNetworkPolicy } from "./network-policy.js";
import { BrowserContextRefusal, type BrowserContextRequest } from "./trusted-context.js";
import { BrowserPolicyViolationError } from "./browser-guards.js";
import { PageOutputError } from "./page-operations.js";
import {
  OwnerTargetError,
  type OwnerTargetRegistry,
  type OwnerRetirement,
  type OwnerAttachmentLease,
} from "./owner-targets.js";
import type { BrowserConfig } from "./types.js";
import { registerCoreTools } from "./tools/core.js";
import { registerNavigationTools } from "./tools/navigate.js";
import { registerClickTools } from "./tools/click.js";
import { registerTabsTools } from "./tools/tabs.js";
import { registerEvaluateTools } from "./tools/evaluate.js";
import { registerInputTools } from "./tools/input.js";
import { registerDialogNetworkTools } from "./tools/dialogs.js";
import { registerStorageTools } from "./tools/storage.js";
import { registerPdfTools } from "./tools/pdf.js";
import { registerTestingTools } from "./tools/testing.js";
import { registerRouteFormFileTools } from "./tools/routes.js";
import { registerVisionDevtoolsTools } from "./tools/vision.js";
import { registerProxyTools } from "./tools/proxy.js";

const Budget = Type.Integer({ minimum: 1, maximum: 2147483647 });
const Policy = Type.Object(
  { operationMs: Budget, maxInputBytes: Budget, maxOutputBytes: Budget },
  { additionalProperties: false }
);
/** Actual host/operator operation and representation bounds; no default or browser-worker cap. */
export interface OwnerExecutionPolicy {
  readonly operationMs: number;
  readonly maxInputBytes: number;
  readonly maxOutputBytes: number;
}
export interface OwnerExecutionResult {
  readonly correlationId: string | null;
  readonly attachmentId: string | null;
  readonly targetId: string | null;
  readonly outcome: "known-not-applied" | "applied" | "ambiguous";
  readonly code: string;
  readonly result?: ProjectToolResult;
  readonly retirement?: OwnerRetirement;
}
export interface OwnerToolDefinition {
  readonly name: string;
  readonly parameters: TSchema;
  /** Even direct invocation revalidates schema, grant and live target custody. */
  execute(
    authority: object,
    request: unknown,
    params: unknown,
    signal?: AbortSignal
  ): Promise<OwnerExecutionResult>;
}
const unsupportedPersistent = new Set([
  "browser_run_code_unsafe", // Never compile caller Node code inside the privileged owner.
  "browser_get_proxy_info",
  "browser_set_proxy",
  "browser_check_proxy_reachable",
  "browser_start_tracing",
  "browser_stop_tracing", // shared-context capture crosses siblings
]);
function codeFor(error: unknown): string {
  return error instanceof ProfileOwnerError ||
    error instanceof OwnerTargetError ||
    error instanceof BrowserContextRefusal ||
    error instanceof BrowserPolicyViolationError ||
    error instanceof PageOutputError
    ? error.code
    : "BROWSER_OWNER_ACTION_FAILED";
}
/** Data-only clone before async use. Do not execute getters/toJSON or accept cyclic graphs. */
function cloneData(value: unknown, bytes: number): unknown {
  const pending: unknown[] = [value],
    seen = new Set<object>();
  let nodes = 0;
  while (pending.length !== 0) {
    if (++nodes > bytes) throw new OwnerTargetError("BROWSER_TOOL_ARGUMENTS_TOO_LARGE");
    const item = pending.pop();
    if (item === null || typeof item === "string" || typeof item === "boolean") continue;
    if (typeof item === "number" && Number.isFinite(item)) continue;
    if (typeof item !== "object" || item === null || seen.has(item))
      throw new OwnerTargetError("BROWSER_TOOL_ARGUMENTS_INVALID");
    seen.add(item);
    const prototype: unknown = Object.getPrototypeOf(item);
    if (!Array.isArray(item) && prototype !== Object.prototype && prototype !== null)
      throw new OwnerTargetError("BROWSER_TOOL_ARGUMENTS_INVALID");
    const keys = Reflect.ownKeys(item);
    if (keys.length + pending.length > bytes)
      throw new OwnerTargetError("BROWSER_TOOL_ARGUMENTS_TOO_LARGE");
    for (const key of keys) {
      if (Array.isArray(item) && key === "length") continue;
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (
        typeof key !== "string" ||
        descriptor === undefined ||
        !descriptor.enumerable ||
        !("value" in descriptor)
      )
        throw new OwnerTargetError("BROWSER_TOOL_ARGUMENTS_INVALID");
      const child: unknown = descriptor.value;
      pending.push(child);
    }
  }
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded) > bytes)
    throw new OwnerTargetError("BROWSER_TOOL_ARGUMENTS_TOO_LARGE");
  const cloned: unknown = JSON.parse(encoded);
  return cloned;
}

function freezeSchema(value: unknown): void {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) freezeSchema(child);
}

/** Host-local reusable dispatch; transport/caller bootstrap deliberately remain a later join. */
export function createOwnerToolExecutor(
  registry: OwnerTargetRegistry,
  config: BrowserConfig,
  rawPolicy: OwnerExecutionPolicy
) {
  if (!ownerData(Policy, rawPolicy)) throw new OwnerTargetError("BROWSER_EXECUTION_POLICY_INVALID");
  const policy = Object.freeze({ ...rawPolicy });
  const immutableConfig = Object.freeze({
    ...config,
    networkAllowlist: Object.freeze([...config.networkAllowlist]),
    ...(config.proxy === undefined ? {} : { proxy: Object.freeze({ ...config.proxy }) }),
  });
  const view = registry.view(
    config.outputDir,
    parseConfiguredNetworkPolicy(config.networkAllowlist, "owner tool process ceiling").mode
  );
  const definitions = new Map<string, OwnerToolDefinition>();
  const sink: BrowserToolSink = {
    registerBrowserTool(tool) {
      if (definitions.has(tool.name))
        throw new OwnerTargetError("BROWSER_TOOL_DEFINITION_DUPLICATE");
      freezeSchema(tool.parameters);
      const definition: OwnerToolDefinition = Object.freeze({
        name: tool.name,
        parameters: tool.parameters,
        async execute(
          authority: object,
          rawRequest: unknown,
          rawParams: unknown,
          signal?: AbortSignal
        ) {
          let request: Readonly<BrowserContextRequest> | null = null;
          let entered = false;
          let retirement: OwnerAttachmentLease | null = null;
          let timer: ReturnType<typeof setTimeout> | undefined;
          let abort = () => {};
          const result = (
            outcome: OwnerExecutionResult["outcome"],
            code: string,
            value?: ProjectToolResult
          ): OwnerExecutionResult => ({
            correlationId: request?.correlationId ?? null,
            attachmentId: request?.attachmentId ?? null,
            targetId: request?.targetId ?? null,
            outcome,
            code,
            ...(value === undefined ? {} : { result: value }),
          });
          try {
            const admission = registry.executionRequest(authority, rawRequest);
            request = admission.request;
            // This delivery did not enter, but its correlated ORIGINAL may already have applied.
            if (admission.pending) return result("ambiguous", "BROWSER_EXECUTION_DUPLICATE");
            if (request.operation !== tool.name)
              throw new OwnerTargetError("BROWSER_OPERATION_DENIED");
            const params = cloneData(rawParams, policy.maxInputBytes);
            if (!Value.Check(tool.parameters, params))
              throw new OwnerTargetError("BROWSER_TOOL_ARGUMENTS_INVALID");
            if (unsupportedPersistent.has(tool.name))
              throw new OwnerTargetError("BROWSER_PERSISTENT_OPERATION_UNSUPPORTED");
            // Tool grants authorize browser operations, NOT owner filesystem reads or overwrites.
            // No file-grant API exists yet. Refuse before the original callback can probe a path.
            if (tool.name === "browser_file_upload" || tool.name === "browser_drop")
              throw new OwnerTargetError("BROWSER_OWNER_FILE_GRANT_REQUIRED");
            if (
              (tool.name === "browser_screenshot" || tool.name === "browser_pdf") &&
              typeof params === "object" &&
              params !== null &&
              "path" in params
            )
              throw new PageOutputError();
            if (signal?.aborted) {
              registry.cancelDialogPolicy(authority, request);
              throw new OwnerTargetError("BROWSER_EXECUTION_CANCELLED");
            }
            const currentRequest = request;
            retirement = registry.captureRetirement(authority, currentRequest.attachmentId);
            let interrupt: (code: string) => void = () => {};
            const interrupted = new Promise<never>((_resolve, reject) => {
              interrupt = (code) => reject(new OwnerTargetError(code));
            });
            abort = () => interrupt("BROWSER_EXECUTION_CANCELLED");
            signal?.addEventListener("abort", abort, { once: true });
            timer = setTimeout(() => interrupt("BROWSER_EXECUTION_TIMEOUT"), policy.operationMs);
            // The registry owns actual callback lifetime. The race/retirement wrapper is OUTSIDE
            // that scope, so it cannot release admission early or wait on itself during cleanup.
            const work = registry.run(
              authority,
              currentRequest,
              () => {
                if (signal?.aborted) throw new OwnerTargetError("BROWSER_EXECUTION_CANCELLED");
                entered = true;
                return tool.execute(currentRequest.correlationId, params, signal, undefined);
              },
              signal
            );
            const value = await Promise.race([work, interrupted]);
            if (Buffer.byteLength(JSON.stringify(value)) > policy.maxOutputBytes)
              throw new OwnerTargetError("BROWSER_TOOL_RESULT_TOO_LARGE");
            registry.validate(authority, { ...currentRequest, targetId: null });
            // A callback error may follow partial effects. Never reinterpret it as rollback.
            return result(
              value.isError === true ? "ambiguous" : "applied",
              value.isError === true ? "BROWSER_TOOL_REPORTED_ERROR" : "OK",
              { ...value, details: value.details }
            );
          } catch (error) {
            const code = codeFor(error);
            if (
              retirement !== null &&
              (code === "BROWSER_EXECUTION_CANCELLED" || code === "BROWSER_EXECUTION_TIMEOUT")
            ) {
              let cleanup: OwnerRetirement;
              try {
                cleanup = await retirement.retire("cancel");
              } catch {
                cleanup = {
                  attachmentId: retirement.attachmentId,
                  reason: "cancel",
                  cleanup: "unresolved",
                };
              }
              return {
                ...result(entered ? "ambiguous" : "known-not-applied", code),
                retirement: cleanup,
              };
            }
            return result(
              entered || code === "BROWSER_EXECUTION_DUPLICATE" ? "ambiguous" : "known-not-applied",
              code
            );
          } finally {
            if (timer !== undefined) clearTimeout(timer);
            signal?.removeEventListener("abort", abort);
          }
        },
      });
      definitions.set(tool.name, definition);
    },
  };
  for (const register of [
    registerCoreTools,
    registerNavigationTools,
    registerClickTools,
    registerTabsTools,
    registerEvaluateTools,
    registerInputTools,
    registerDialogNetworkTools,
    registerStorageTools,
    registerTestingTools,
    registerRouteFormFileTools,
    registerVisionDevtoolsTools,
    registerProxyTools,
  ])
    register(sink, immutableConfig, view);
  registerPdfTools(sink, immutableConfig, view, "owned");
  return Object.freeze({
    definitions: Object.freeze([...definitions.values()]),
    async execute(
      authority: object,
      rawRequest: unknown,
      params: unknown,
      signal?: AbortSignal
    ): Promise<OwnerExecutionResult> {
      let request: Readonly<BrowserContextRequest>;
      try {
        request = registry.executionRequest(authority, rawRequest).request;
      } catch (error) {
        return {
          correlationId: null,
          attachmentId: null,
          targetId: null,
          outcome: "known-not-applied",
          code: codeFor(error),
        };
      }
      const definition = definitions.get(request.operation);
      if (definition === undefined)
        return {
          correlationId: null,
          attachmentId: null,
          targetId: null,
          outcome: "known-not-applied",
          code: "BROWSER_OPERATION_DENIED",
        };
      return definition.execute(authority, request, params, signal);
    },
  });
}
