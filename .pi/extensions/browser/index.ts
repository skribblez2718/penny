import { randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createLogger } from "../../lib/logger/logger.js";
import { usesPrimaryToolSearch } from "../../lib/primary-tool-discovery.js";
import { loadConfig, parseBrowserPrimaryBinding } from "./config.js";
import { BrowserManager } from "./browser.js";
import { registerNavigationTools } from "./tools/navigate.js";
import { registerCoreTools } from "./tools/core.js";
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
import {
  configuredPrimaryGroups,
  initialPrimaryToolNames,
  isUnmarkedPrimaryRuntime,
  BROWSER_LOADER_TOOL,
  registerBrowserToolLoader,
} from "./tool-loading.js";
import {
  BrowserCaller,
  currentBrowserCaller,
} from "../../../apps/orchestration/dist/browser-caller.js";
import {
  prepareBrowserOwnerDispatch,
  type BrowserOwnerClient,
} from "../../../apps/orchestration/dist/browser-owner-client.js";
import { BrowserOwnerManagement } from "./owner-management.js";
import { ProfileOwnerError } from "./owner-state.js";
import { browserCallerToolSink } from "./caller-adapter.js";
import {
  BROWSER_DISPATCHER_EVENT,
  acceptBrowserDispatcherRequest,
  validateBrowserCatalogDispatch,
  type BrowserDispatcher,
  type BrowserDispatchLease,
} from "../../../apps/orchestration/dist/browser-dispatcher.js";
import { currentRegisteredBrowserPolicyCarrier } from "../../../apps/orchestration/dist/browser-policy-carrier.js";
import { exactBrowserTools } from "../../../apps/orchestration/dist/browser-child-handshake.js";
import { serveBrowserOwnerChild } from "../../../apps/orchestration/dist/browser-child-handshake.js";

const logger = createLogger("browser");
type Selection = "ordinary" | "persistent" | "disposable" | "check" | "test";

export default function browserExtension(pi: ExtensionAPI) {
  // No process/socket/provisioning effects in this factory. Config origin is frozen here;
  // worker/session cwd cannot choose the privileged owner's launch/security settings.
  // Session event errors are reported and swallowed by Pi. Keep a separate admission fence
  // so a failed refresh cannot leave callbacks using the earlier successful snapshot.
  let configurationAdmitted = true;
  const assertConfigurationAdmitted = () => {
    if (!configurationAdmitted) throw new Error("BROWSER_CONFIGURATION_NOT_ADMITTED");
  };
  const originCwd = process.cwd();
  const config = { ...loadConfig(originCwd) };
  const browserManager = BrowserManager.getBrowser(config);
  const scopedCaller = currentBrowserCaller();
  let browserScope = browserManager.captureCurrentScope(scopedCaller?.scopeId ?? randomUUID());
  if (!scopedCaller?.retired)
    scopedCaller?.onClose(() => browserManager.cleanupCapturedScope(browserScope)); // includes loader failures
  const markedWorker = process.env.PENNY_RUNTIME_ROLE !== undefined;
  let sessionId = "";
  let selection: Selection = "ordinary";
  let primaryId: string | undefined;
  let testId: string | undefined;
  let caller: BrowserCaller | null = null;
  let controller: BrowserOwnerClient | null = null;
  let connecting: Promise<BrowserCaller> | null = null;
  let retired = false;
  let dispatchPort: { session: object; dispatch: BrowserDispatcher } | null = null;
  const leases = new Set<BrowserDispatchLease>();
  pi.events.on(BROWSER_DISPATCHER_EVENT, (value: unknown) => {
    if (dispatchPort !== null && !retired)
      acceptBrowserDispatcherRequest(value, dispatchPort.session, dispatchPort.dispatch);
  });

  pi.registerFlag("browser-primary", {
    description:
      "Opt in to an explicitly provisioned PRIMARY browser management binding (logical ID, not a credential/path). Host must already be started.",
    type: "string",
  });
  pi.registerFlag("browser-test-profile", {
    description: "Explicit own-PRIMARY application-test management binding for /browser-use test.",
    type: "string",
  });

  const persistent = () =>
    selection === "persistent" ||
    selection === "test" ||
    (selection === "ordinary" && primaryId !== undefined);
  async function resolveCaller(): Promise<BrowserCaller | null> {
    assertConfigurationAdmitted();
    if (retired) throw new ProfileOwnerError("BROWSER_CALLER_RETIRED");
    if (scopedCaller !== undefined) {
      if (scopedCaller.retired) throw new ProfileOwnerError("BROWSER_CALLER_RETIRED");
      return scopedCaller.isDisposable ? null : scopedCaller;
    }
    if (!persistent()) return null;
    if (markedWorker || browserScope.invocationPolicyPresent)
      throw new ProfileOwnerError("BROWSER_PRIMARY_ADMISSION_DENIED");
    if (caller !== null) return caller;
    if (connecting !== null) return connecting;
    connecting = (async () => {
      const id = selection === "test" ? testId : primaryId;
      if (id === undefined) throw new ProfileOwnerError("BROWSER_PRIMARY_NOT_CONFIGURED");
      using management = new BrowserOwnerManagement();
      const admission =
        selection === "test"
          ? management.primaryTest(primaryId ?? "", id, originCwd, config)
          : management.primary(id, originCwd, config);
      if ((selection === "test") !== (admission.purpose === "application-test"))
        throw new ProfileOwnerError("BROWSER_PROFILE_PURPOSE");
      const tools = pi.getActiveTools();
      if (tools.some((tool) => !admission.maximum.includes(tool)))
        throw new ProfileOwnerError("BROWSER_OPERATION_DENIED");
      const control = await management.connect(id);
      controller = control;
      try {
        const prepared = await prepareBrowserOwnerDispatch(control, {
          caller: "primary",
          callerId: randomUUID(),
          invocationId: randomUUID(),
          role: { kind: "primary" },
          tools,
          selection:
            selection === "test"
              ? { purpose: "application-check", testProfileId: admission.profileId }
              : { purpose: "browsing", mode: "persistent" },
          browserPolicy: null,
        });
        const pending = BrowserCaller.pending(prepared, tools, admission.output, "primary");
        await pending.activate(pi.getActiveTools());
        if (retired) {
          await pending.close();
          throw new ProfileOwnerError("BROWSER_CALLER_RETIRED");
        }
        caller = pending;
        return pending;
      } catch (error) {
        control.close();
        controller = null;
        throw error;
      }
    })();
    try {
      return await connecting;
    } finally {
      connecting = null;
    }
  }
  const sink = browserCallerToolSink(
    pi,
    resolveCaller,
    () => scopedCaller === undefined,
    (operation, name, signal) => {
      assertConfigurationAdmitted();
      if (retired || scopedCaller?.retired) throw new ProfileOwnerError("BROWSER_CALLER_RETIRED");
      return browserManager.runInCapturedScope(browserScope, () =>
        browserManager.runDialogCallback(name, signal, operation)
      );
    }
  );
  for (const register of [
    registerCoreTools,
    registerNavigationTools,
    registerClickTools,
    registerTabsTools,
    registerEvaluateTools,
    registerInputTools,
    registerDialogNetworkTools,
    registerStorageTools,
    registerPdfTools,
    registerTestingTools,
    registerRouteFormFileTools,
    registerVisionDevtoolsTools,
    registerProxyTools,
  ])
    register(sink, config, browserManager);
  registerBrowserToolLoader(
    pi,
    async () => {
      if (persistent() && caller !== null) await caller.refreshPrimary(pi.getActiveTools());
    },
    assertConfigurationAdmitted,
    () => configuredPrimaryGroups(config)
  );

  pi.on("session_start", async (_event, ctx) => {
    configurationAdmitted = false;
    sessionId = ctx.sessionManager.getSessionId();
    const capturedSession = ctx.sessionManager;
    const assertCurrent = () => {
      assertConfigurationAdmitted();
      if (
        retired ||
        ctx.sessionManager !== capturedSession ||
        ctx.sessionManager.getSessionId() !== sessionId
      )
        throw new ProfileOwnerError("BROWSER_CALLER_RETIRED");
    };
    // This is a live host capability, never workflow state, a label-based proof, or a model tool.
    dispatchPort = {
      session: capturedSession,
      dispatch: async (request, signal) => {
        assertCurrent();
        validateBrowserCatalogDispatch(request);
        request = { ...request, tools: [...request.tools] };
        const selectedMode = selection;
        const registered = request.registered !== undefined;
        const browserPolicy = currentRegisteredBrowserPolicyCarrier() ?? null;
        if (signal?.aborted) throw new ProfileOwnerError("BROWSER_EXECUTION_CANCELLED");
        if (!persistent()) return null; // own subprocess disposable/clean path
        if (scopedCaller !== undefined || markedWorker || browserScope.invocationPolicyPresent)
          throw new ProfileOwnerError("BROWSER_PRIMARY_ADMISSION_DENIED");
        if (primaryId === undefined) throw new ProfileOwnerError("BROWSER_PRIMARY_NOT_CONFIGURED");
        using management = new BrowserOwnerManagement();
        const anchor = management.primary(primaryId, originCwd, config);
        if (anchor.purpose !== "browsing") throw new ProfileOwnerError("BROWSER_PROFILE_PURPOSE");
        if (selection === "test") {
          if (testId === undefined) throw new ProfileOwnerError("BROWSER_PRIMARY_NOT_CONFIGURED");
          management.primaryTest(primaryId, testId, originCwd, config);
        }
        const selected = management.catalog(
          primaryId,
          originCwd,
          config,
          request.name,
          request.tools,
          selection === "test" ? "application-test" : "browsing",
          request.catalogFile,
          registered
        );
        let control: BrowserOwnerClient | null = null;
        let prepared: Awaited<ReturnType<typeof prepareBrowserOwnerDispatch>> | null = null;
        let failure: string | null = null;
        let closed: Promise<void> | null = null;
        let acquired = () => {};
        const acquisition = new Promise<void>((resolve) => {
          acquired = resolve;
        });
        let joined: ReturnType<NonNullable<BrowserDispatchLease["join"]>> | null = null;
        const assertLease = (cancellation?: AbortSignal) => {
          assertCurrent();
          if (closed !== null) throw new ProfileOwnerError("BROWSER_DISPATCH_REVOKED");
          if (signal?.aborted || cancellation?.aborted)
            throw new ProfileOwnerError("BROWSER_EXECUTION_CANCELLED");
        };
        const abortLease = () => {
          void lease.close().catch(() => {});
        };
        const lease: BrowserDispatchLease = {
          join() {
            assertLease();
            if (!registered || joined !== null)
              throw new ProfileOwnerError("BROWSER_DISPATCH_ACTIVATION_DENIED");
            const worker =
              prepared === null
                ? BrowserCaller.failed(
                    failure ?? "BROWSER_HOST_NOT_READY",
                    request.tools,
                    selected.output
                  )
                : BrowserCaller.scopedPending(
                    prepared.workerBootstrap(),
                    request.tools,
                    selected.output
                  );
            let readiness: Promise<void> | null = null;
            joined = {
              caller: worker,
              async ready(actual, cancellation) {
                assertLease(cancellation);
                if (!exactBrowserTools(request.tools, actual))
                  throw new ProfileOwnerError("BROWSER_OPERATION_DENIED");
                if (readiness === null)
                  readiness = (async () => {
                    if (prepared !== null) {
                      const reply = await prepared.activate(actual);
                      if (reply.code !== "OK") throw new ProfileOwnerError(reply.code);
                      assertLease(cancellation);
                      await worker.activate(actual);
                    }
                    assertLease(cancellation);
                  })();
                await readiness;
                assertLease(cancellation);
              },
            };
            return joined;
          },
          channel: selected.channel,
          serve(channel, cancellation) {
            return serveBrowserOwnerChild({
              channel,
              policy: selected.channel,
              output: selected.output,
              tools: request.tools,
              prepared,
              failure,
              signal: cancellation,
              assertCurrent() {
                assertCurrent();
                if (closed !== null) throw new ProfileOwnerError("BROWSER_DISPATCH_REVOKED");
              },
            });
          },
          close() {
            if (closed !== null) return closed;
            signal?.removeEventListener("abort", abortLease);
            // Fence before acquisition/cleanup awaits, even if a ready/model promise is held.
            const callerCleanup = Promise.allSettled(
              joined === null ? [] : [joined.caller.close()]
            );
            closed = (async () => {
              await acquisition;
              const errors: unknown[] = [];
              for (const result of await callerCleanup)
                if (result.status === "rejected") errors.push(result.reason);
              try {
                if (prepared !== null) {
                  const reply = await prepared.revoke();
                  if (
                    reply.code !== "BROWSER_DISPATCH_DENIED" &&
                    (reply.code !== "OK" ||
                      typeof reply.body !== "object" ||
                      reply.body === null ||
                      !("cleanup" in reply.body) ||
                      reply.body.cleanup !== "confirmed")
                  )
                    throw new ProfileOwnerError("BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED");
                }
              } catch (error) {
                errors.push(error);
              } finally {
                control?.close();
              }
              if (errors.length === 1) throw errors[0];
              if (errors.length > 1)
                throw new AggregateError(errors, "BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED");
              // Keep closing leases enrolled through settlement. Failed cleanup stays tracked
              // so a later session shutdown observes the same rejected retirement promise.
              leases.delete(lease);
            })();
            return closed;
          },
        };
        // Enroll before asynchronous acquisition so shutdown/cancellation cannot orphan admission.
        leases.add(lease);
        signal?.addEventListener("abort", abortLease, { once: true });
        if (signal?.aborted) abortLease();
        try {
          control = await management.connect(selected.id);
          assertCurrent();
          if (signal?.aborted) throw new ProfileOwnerError("BROWSER_EXECUTION_CANCELLED");
          prepared = await prepareBrowserOwnerDispatch(control, {
            caller: registered ? "registered" : "direct",
            callerId: request.callerId,
            invocationId: request.invocationId,
            role: { kind: "catalog", name: request.name },
            tools: [...request.tools],
            browserPolicy,
            selection:
              selectedMode === "test"
                ? { purpose: "application-check", testProfileId: selected.profileId }
                : { purpose: "browsing", mode: "persistent" },
          });
          assertCurrent();
          if (signal?.aborted || closed !== null)
            throw new ProfileOwnerError("BROWSER_EXECUTION_CANCELLED");
        } catch (error) {
          acquired();
          if (retired || signal?.aborted || closed !== null || prepared !== null) {
            try {
              await lease.close();
            } catch (cleanupError) {
              // The caller has not received this lease. Keep cleanup failure distinct from
              // the abort/refusal that triggered it; the tracked lease retains its cause.
              throw Object.assign(new ProfileOwnerError("BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED"), {
                cause: cleanupError,
              });
            }
            throw new ProfileOwnerError("BROWSER_DISPATCH_REVOKED");
          }
          control?.close();
          control = null;
          failure = error instanceof ProfileOwnerError ? error.code : "BROWSER_HOST_NOT_READY";
          // Registered YAML tools remain exposed even with an unavailable backing host.
        } finally {
          acquired();
        }
        return lease;
      },
    };
    // Select the fail-closed route before validating configuration. A failed session-start
    // handler must never leave registered callbacks able to launch a fresh fallback.
    const primaryFlag = pi.getFlag("browser-primary");
    if (primaryFlag !== undefined) selection = "persistent";
    primaryId = parseBrowserPrimaryBinding(primaryFlag);
    testId = parseBrowserPrimaryBinding(pi.getFlag("browser-test-profile"));
    if (primaryId === undefined && scopedCaller === undefined) {
      const refreshed = loadConfig(ctx.cwd);
      browserManager.assertProcessCeilingUnchanged(refreshed.networkAllowlist);
      Object.assign(config, { ...refreshed, networkAllowlist: config.networkAllowlist });
    }
    configurationAdmitted = true;
    // Every runtime keeps its own captured local scope, even without a policy carrier.
    // Never mutate the singleton's fallback while sibling SDK sessions are alive.
    // Presentation only. This check never authenticates PRIMARY browser identity.
    if (
      scopedCaller === undefined &&
      isUnmarkedPrimaryRuntime(process.env) &&
      !usesPrimaryToolSearch(pi, ctx) &&
      pi.getActiveTools().includes(BROWSER_LOADER_TOOL)
    )
      pi.setActiveTools(
        initialPrimaryToolNames(pi.getActiveTools(), configuredPrimaryGroups(config))
      );
    logger.info("Browser extension initialized", {
      sessionId,
      persistentSelected: persistent(),
    });
  });

  pi.registerCommand("browser-use", {
    description:
      "Select ordinary/persistent, explicit disposable, clean application check, or explicit own-role test profile: /browser-use persistent|disposable|check|test. Never provisions/starts/logs in.",
    async handler(args, ctx) {
      assertConfigurationAdmitted();
      await ctx.waitForIdle();
      assertConfigurationAdmitted();
      if (scopedCaller !== undefined || markedWorker || browserScope.invocationPolicyPresent)
        throw new ProfileOwnerError("BROWSER_CALLER_SELECTION_IMMUTABLE");
      if (args !== "persistent" && args !== "disposable" && args !== "check" && args !== "test")
        throw new ProfileOwnerError("BROWSER_SELECTION_INVALID");
      if (connecting !== null) await connecting;
      try {
        await caller?.close();
      } finally {
        caller = null;
        controller?.close();
        controller = null;
      }
      await browserManager.cleanupCapturedScope(browserScope);
      browserScope = browserManager.captureCurrentScope(randomUUID()); // explicit clean/disposable selections never reuse ordinary disposable state
      selection = args;
      if (persistent()) await resolveCaller(); // explicit persistent failure stays selected, never falls back
      ctx.ui.notify(`Browser selection: ${selection}`, "info");
    },
  });

  pi.on("session_shutdown", async () => {
    retired = true;
    dispatchPort = null;
    const dispatchCleanup = Promise.allSettled([...leases].map((lease) => lease.close()));
    const errors: unknown[] = [];
    if (connecting !== null) {
      try {
        await connecting;
      } catch {
        /* failed admission stays refused */
      }
    }
    // Start and observe both cleanup dimensions even if PRIMARY/scoped close rejects.
    const settled = await Promise.allSettled([
      (async () => {
        await (scopedCaller ?? caller)?.close();
      })(),
      dispatchCleanup.then((results) => {
        for (const result of results) if (result.status === "rejected") errors.push(result.reason);
      }),
    ]);
    for (const result of settled) if (result.status === "rejected") errors.unshift(result.reason);
    try {
      controller?.close();
    } catch (error) {
      errors.push(error);
    }
    try {
      await browserManager.cleanupCapturedScope(browserScope);
    } catch (error) {
      errors.push(error);
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1)
      throw new AggregateError(errors, "BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED");
  });
}
