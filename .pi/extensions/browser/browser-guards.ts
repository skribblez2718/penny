import type { BrowserContext, CDPSession, Page, Request, Route } from "playwright";
import { createLogger } from "../../lib/logger/logger.js";
import {
  authorizeNetworkUrl,
  describeBrowserDestination,
  type NetworkPolicy,
} from "./network-policy.js";

const logger = createLogger("browser:browser");
export const BROWSER_POLICY_SETUP_TIMEOUT_MS = 5_000;
export const MAX_RESTRICTED_REQUEST_TIMEOUT_MS = 60_000;

const RESTRICTED_RUNTIME_GUARD_SCRIPT = `(() => {
  for (const name of [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "WebTransport",
    "Worker",
    "SharedWorker",
  ]) {
    Object.defineProperty(globalThis, name, {
      value: undefined,
      writable: false,
      enumerable: false,
      configurable: false,
    });
  }
})();`;

export class BrowserPolicyViolationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BrowserPolicyViolationError";
    this.code = code;
  }
}

async function withPolicySetupTimeout<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new BrowserPolicyViolationError(
          "BROWSER_POLICY_SETUP_TIMEOUT",
          `Browser policy setup exceeded ${BROWSER_POLICY_SETUP_TIMEOUT_MS}ms`
        )
      );
    }, BROWSER_POLICY_SETUP_TIMEOUT_MS);
    timer.unref?.();
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The existing request-authority guards, shared by disposable and persistent launch paths. */
export class BrowserRequestGuards {
  private context: BrowserContext | null = null;
  private readonly pageSetups = new Map<Page, Promise<void>>();
  private readonly sessions = new Map<Page, CDPSession>();
  private readonly readyPages = new Set<Page>();

  constructor(
    private readonly policy: NetworkPolicy,
    private readonly timeout: number,
    private readonly scopeTag: string,
    private readonly beforeSetup?: () => void
  ) {}

  forget(page: Page): void {
    const session = this.sessions.get(page);
    if (session !== undefined) void session.detach().catch(() => {});
    this.sessions.delete(page);
    this.pageSetups.delete(page);
    this.readyPages.delete(page);
  }

  clear(): void {
    this.pageSetups.clear();
    this.sessions.clear();
    this.readyPages.clear();
    this.context = null;
  }

  markReady(page: Page): void {
    this.readyPages.add(page);
  }

  async verifyRuntime(page: Page): Promise<void> {
    if (this.policy.mode === "unrestricted") return;
    const status: unknown = await page.evaluate(`({
      rtc: typeof globalThis.RTCPeerConnection,
      webkitRtc: typeof globalThis.webkitRTCPeerConnection,
      webTransport: typeof globalThis.WebTransport,
      worker: typeof globalThis.Worker,
      sharedWorker: typeof globalThis.SharedWorker
    })`);
    if (
      !isUnknownRecord(status) ||
      status.rtc !== "undefined" ||
      status.webkitRtc !== "undefined" ||
      status.webTransport !== "undefined" ||
      status.worker !== "undefined" ||
      status.sharedWorker !== "undefined"
    ) {
      throw new BrowserPolicyViolationError(
        "BROWSER_RESTRICTED_RUNTIME_GUARD_FAILED",
        "Restricted browser runtime guards failed closed"
      );
    }
  }
  private async mediateUnprotectedPageRequest(route: Route, request: Request): Promise<void> {
    const configuredTimeout = Number.isFinite(this.timeout)
      ? this.timeout
      : MAX_RESTRICTED_REQUEST_TIMEOUT_MS;
    try {
      // A popup can issue its first request before a CDP session is attached.
      // Fetch exactly one hop and synthesize that response; a redirect target
      // is authorized before the browser can issue the next hop.
      const response = await route.fetch({
        maxRedirects: 0,
        maxRetries: 0,
        timeout: Math.min(Math.max(configuredTimeout, 1), MAX_RESTRICTED_REQUEST_TIMEOUT_MS),
      });
      const redirectLocation = response.headers().location;
      if (redirectLocation !== undefined && [301, 302, 303, 307, 308].includes(response.status())) {
        let redirectUrl: string;
        try {
          redirectUrl = new URL(redirectLocation, request.url()).href;
        } catch {
          logger.warn("Malformed browser redirect denied", {
            event: "browser_network_denied",
            reasonCode: "BROWSER_NETWORK_INVALID_REDIRECT",
            destination: "invalid-destination",
            resourceType: request.resourceType(),
            scopeTag: this.scopeTag,
          });
          await route.abort("blockedbyclient");
          return;
        }
        const redirectDecision = authorizeNetworkUrl(this.policy, redirectUrl);
        if (!redirectDecision.allowed) {
          logger.warn("Browser redirect denied", {
            event: "browser_network_denied",
            reasonCode: redirectDecision.reasonCode,
            destination: redirectDecision.destination,
            resourceType: request.resourceType(),
            scopeTag: this.scopeTag,
          });
          await route.abort("blockedbyclient");
          return;
        }
      }
      await route.fulfill({ response });
    } catch {
      logger.warn("Browser popup request mediation failed closed", {
        event: "browser_network_mediation_failed",
        reasonCode: "BROWSER_NETWORK_MEDIATION_FAILED",
        destination: describeBrowserDestination(request.url()),
        resourceType: request.resourceType(),
        scopeTag: this.scopeTag,
      });
      await route.abort("failed").catch(() => {});
    }
  }

  async install(context: BrowserContext): Promise<void> {
    this.context = context;
    const policy = this.policy;
    if (policy.mode === "unrestricted") return;
    try {
      this.beforeSetup?.();
    } catch {
      throw new BrowserPolicyViolationError(
        "BROWSER_POLICY_SETUP_FAILED",
        "Restricted browser policy setup failed closed"
      );
    }

    await withPolicySetupTimeout(
      (async () => {
        await context.route(
          () => true,
          async (route) => {
            const request = route.request();
            const decision = authorizeNetworkUrl(policy, request.url());
            if (decision.allowed) {
              let pageWasProtectedBeforeNavigation = true;
              if (request.isNavigationRequest()) {
                try {
                  pageWasProtectedBeforeNavigation = this.readyPages.has(request.frame().page());
                } catch {
                  pageWasProtectedBeforeNavigation = false;
                }
              }
              if (!pageWasProtectedBeforeNavigation) {
                await this.mediateUnprotectedPageRequest(route, request);
                return;
              }
              await route.continue();
              return;
            }
            logger.warn("Browser network request denied", {
              event: "browser_network_denied",
              reasonCode: decision.reasonCode,
              destination: decision.destination,
              resourceType: request.resourceType(),
              scopeTag: this.scopeTag,
            });
            await route.abort("blockedbyclient");
          }
        );

        await context.routeWebSocket(
          () => true,
          (webSocket) => {
            const decision = authorizeNetworkUrl(policy, webSocket.url());
            if (decision.allowed) {
              webSocket.connectToServer();
              return;
            }
            logger.warn("Browser WebSocket denied", {
              event: "browser_network_denied",
              reasonCode: decision.reasonCode,
              destination: decision.destination,
              resourceType: "websocket",
              scopeTag: this.scopeTag,
            });
            void webSocket.close({
              code: 1008,
              reason: "Browser network policy denied destination",
            });
          }
        );

        await context.addInitScript(RESTRICTED_RUNTIME_GUARD_SCRIPT);
      })()
    );
  }

  private async handleCdpRequestPaused(session: CDPSession, event: unknown): Promise<void> {
    if (!isUnknownRecord(event) || typeof event.requestId !== "string") {
      logger.warn("Malformed CDP request event failed closed", {
        event: "browser_network_mediation_failed",
        reasonCode: "BROWSER_CDP_REQUEST_INVALID",
        scopeTag: this.scopeTag,
      });
      return;
    }
    const requestId = event.requestId;
    const request = event.request;
    if (!isUnknownRecord(request) || typeof request.url !== "string") {
      await session
        .send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" })
        .catch(() => {});
      logger.warn("Malformed CDP request failed closed", {
        event: "browser_network_mediation_failed",
        reasonCode: "BROWSER_CDP_REQUEST_INVALID",
        scopeTag: this.scopeTag,
      });
      return;
    }

    const decision = authorizeNetworkUrl(this.policy, request.url);
    if (decision.allowed) {
      await session.send("Fetch.continueRequest", { requestId }).catch(() => {});
      return;
    }
    logger.warn("Browser request or redirect denied by CDP guard", {
      event: "browser_network_denied",
      reasonCode: decision.reasonCode,
      destination: decision.destination,
      resourceType: typeof event.resourceType === "string" ? event.resourceType : "unknown",
      scopeTag: this.scopeTag,
    });
    await session
      .send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" })
      .catch(() => {});
  }

  async guardPage(page: Page): Promise<void> {
    if (this.policy.mode === "unrestricted") return;
    const existing = this.pageSetups.get(page);
    if (existing !== undefined) return existing;
    if (this.context === null) {
      throw new BrowserPolicyViolationError(
        "BROWSER_POLICY_CONTEXT_MISSING",
        "Restricted page policy cannot attach without a browser context"
      );
    }

    const setup = withPolicySetupTimeout(
      (async () => {
        const session = await this.context?.newCDPSession(page);
        if (session === undefined) {
          throw new BrowserPolicyViolationError(
            "BROWSER_CDP_POLICY_SETUP_FAILED",
            "Restricted page CDP policy failed closed"
          );
        }
        session.on("Fetch.requestPaused", (event: unknown) => {
          void this.handleCdpRequestPaused(session, event);
        });
        await session.send("Fetch.enable", {
          patterns: [{ urlPattern: "*", requestStage: "Request" }],
        });
        this.sessions.set(page, session);
      })()
    );
    this.pageSetups.set(page, setup);
    try {
      await setup;
    } catch (error) {
      this.pageSetups.delete(page);
      throw error;
    }
  }
}
function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
