import { registerBrowserTool, type BrowserToolRegistrationHost } from "./definition.js";
/**
 * Proxy Tools
 *
 * Tools for inspecting and verifying Browser's proxy configuration.
 * The actual proxy is set at browser launch via env vars or config —
 * these tools help agents confirm the configuration is active.
 *
 * Agents can route traffic through an explicitly configured inspection or
 * corporate proxy, verify that proxy, and return to direct browsing.
 */

import { Type } from "typebox";
import type { BrowserConfig, ProxyConfig } from "../types.js";
import { BrowserManager, type BrowserToolManager } from "../browser.js";

export function registerProxyTools(
  pi: BrowserToolRegistrationHost,
  config: BrowserConfig,
  browser: BrowserToolManager = BrowserManager.getBrowser()
) {
  // ==========================================================================
  // browser_get_proxy_info
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_get_proxy_info",
    label: "Get Proxy Info",
    description:
      "Return the currently configured proxy settings for Browser traffic. Returns server URL, username (if any), bypass list (if any), and a sanitized summary safe to log. Does NOT include the password in the response.",
    promptSnippet: "Get current proxy configuration",
    parameters: Type.Object({}),
    async execute(_toolCallId, _params) {
      const proxy = BrowserManager.getEffectiveProxy(config);
      if (!proxy) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  proxy: null,
                  message:
                    "No proxy configured. Browser traffic is direct. Use browser_set_proxy(action='custom') with an explicit server, or set BROWSER_PROXY_SERVER.",
                },
                null,
                2
              ),
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                proxy: {
                  server: proxy.server,
                  has_auth: !!proxy.username,
                  username: proxy.username || null,
                  bypass: proxy.bypass || null,
                },
                message: `Browser traffic is routed through proxy: ${proxy.server}`,
              },
              null,
              2
            ),
          },
        ],
      };
    },
  });

  // ==========================================================================
  // browser_check_proxy_reachable
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_check_proxy_reachable",
    label: "Check Proxy Reachability",
    description:
      "Check whether the configured proxy is currently reachable. Refused in restricted network-policy scopes because it opens a raw TCP connection outside browser interception.",
    promptSnippet: "Check if proxy is reachable",
    parameters: Type.Object({}),
    async execute(_toolCallId, _params) {
      const denial = browser.restrictedOperationDenial("proxy-reachability-check");
      if (denial !== null) {
        return {
          content: [{ type: "text" as const, text: `${denial.code}: ${denial.message}` }],
          details: { reasonCode: denial.code, operation: "proxy-reachability-check" },
          isError: true,
        };
      }
      const proxy = BrowserManager.getEffectiveProxy(config);
      if (!proxy) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  reachable: false,
                  latencyMs: 0,
                  error: "No proxy configured",
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const start = Date.now();
      try {
        // Try a TCP connection to the proxy server
        const url = new URL(proxy.server);
        const host = url.hostname;
        const port = parseInt(url.port || (url.protocol === "https:" ? "443" : "80"), 10);

        const net = await import("node:net");
        const reachable = await new Promise<boolean>((resolve) => {
          const socket = new net.Socket();
          const timer = setTimeout(() => {
            socket.destroy();
            resolve(false);
          }, 3000);
          socket.once("connect", () => {
            clearTimeout(timer);
            socket.destroy();
            resolve(true);
          });
          socket.once("error", () => {
            clearTimeout(timer);
            socket.destroy();
            resolve(false);
          });
          socket.connect(port, host);
        });

        const latencyMs = Date.now() - start;

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  reachable,
                  latencyMs,
                  host,
                  port,
                  server: proxy.server,
                  error: reachable ? null : "Connection refused or timed out",
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  reachable: false,
                  latencyMs: Date.now() - start,
                  error: browser.safeErrorMessage(err),
                },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_set_proxy — runtime toggle (off | custom)
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_set_proxy",
    label: "Set Browser Proxy",
    description:
      "Route unrestricted Browser traffic through a custom proxy, or turn the proxy off. Refused in restricted network-policy scopes because proxy transport is outside request interception.",
    promptSnippet: "Toggle the browser proxy: off | custom",
    parameters: Type.Object({
      request: Type.Union([
        Type.Object({
          action: Type.Literal("off", {
            description: "Use direct browser traffic without a proxy",
          }),
        }),
        Type.Object({
          action: Type.Literal("custom", { description: "Use the supplied proxy server" }),
          server: Type.String({
            minLength: 1,
            description: "Proxy server URL, e.g. http://127.0.0.1:8080",
          }),
          username: Type.Optional(Type.String({ description: "Proxy auth username (optional)" })),
          password: Type.Optional(Type.String({ description: "Proxy auth password (optional)" })),
          bypass: Type.Optional(
            Type.String({ description: "Comma-separated hosts that bypass the proxy (optional)" })
          ),
        }),
      ]),
    }),
    async execute(_toolCallId, { request: params }) {
      const denial = browser.restrictedOperationDenial("proxy-mutation");
      if (denial !== null) {
        return {
          content: [{ type: "text" as const, text: `${denial.code}: ${denial.message}` }],
          details: { reasonCode: denial.code, operation: "proxy-mutation" },
          isError: true,
        };
      }
      let proxy: ProxyConfig | null;
      let summary: string;

      if (params.action === "off") {
        proxy = null;
        summary = "Proxy disabled — browser traffic is direct.";
      } else {
        const server = (params.server || "").trim();
        if (!server) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(
                  { error: "action='custom' requires a 'server' URL." },
                  null,
                  2
                ),
              },
            ],
          };
        }
        proxy = { server };
        if (params.username) proxy.username = params.username;
        if (params.password) proxy.password = params.password;
        if (params.bypass) proxy.bypass = params.bypass;
        summary = `Browser traffic will route through proxy: ${server}`;
      }

      BrowserManager.setProxyOverride(proxy);

      // Close the running browser so the next navigation relaunches with the new proxy.
      const manager = BrowserManager.getBrowser();
      const browserRelaunched = manager.isAnyScopeConnected();
      await manager.cleanupOrdinaryScopes();

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                proxy: proxy
                  ? {
                      server: proxy.server,
                      has_auth: !!proxy.username,
                      bypass: proxy.bypass || null,
                    }
                  : null,
                browser_relaunched: browserRelaunched,
                message: `${summary} Applies on the next navigation${browserRelaunched ? "; the previous browser session was closed" : ""}.`,
              },
              null,
              2
            ),
          },
        ],
      };
    },
  });
}
