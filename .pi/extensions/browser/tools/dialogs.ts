import { registerBrowserTool, type BrowserToolRegistrationHost } from "./definition.js";
/**
 * Dialogs, Console & Network Tools
 *
 * browser_handle_dialog, browser_console_messages, browser_network_requests
 *
 * Translated from MCP: dialogs.ts, console.ts, network.ts
 */

import { Type } from "typebox";
import type { ConsoleMessage, Request, Response } from "playwright";
import { BrowserManager, type BrowserToolManager } from "../browser.js";
import { describeBrowserDestination } from "../network-policy.js";
import type { BrowserConfig } from "../types.js";

export function registerDialogNetworkTools(
  pi: BrowserToolRegistrationHost,
  _config: BrowserConfig,
  browser: BrowserToolManager = BrowserManager.getBrowser()
) {
  // ==========================================================================
  // browser_handle_dialog
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_handle_dialog",
    label: "Handle Dialog",
    description:
      "Arm one accept/dismiss policy BEFORE an anticipated JavaScript dialog (alert, confirm, prompt or beforeunload). Call serially: handle_dialog, the next browser callback on the same page (including checkbox/select interactions), then handle_dialog(action=status). Arming returns promptly with handled=false. The next other callback consumes the arm even without a dialog; navigation/reload/tab changes/close revoke it instead. Only the first dialog during that callback uses it, not proof of causality; unarmed/late dialogs dismiss. Reads also consume the arm, so trigger immediately. Already-dismissed dialogs cannot be recovered. Use cancel to disarm; another arm replaces it. Persistent policies require current original and trigger grants plus exact attachment/target custody at consumption. Actual acknowledgments settle before the trigger returns; no parallel wait or replay.",
    promptSnippet: "Arm a one-shot dialog policy before a sequential trigger",
    parameters: Type.Object({
      action: Type.Union(
        [
          Type.Literal("accept"),
          Type.Literal("dismiss"),
          Type.Literal("status"),
          Type.Literal("cancel"),
        ],
        {
          description:
            "accept/dismiss arms the next same-page non-lifecycle callback, including beforeunload; status reads the last page observation without consuming; cancel clears the arm",
        }
      ),
      promptText: Type.Optional(
        Type.String({
          description: "Text for the next prompt, only when arming accept; never replayed",
        })
      ),
    }),
    async execute(_toolCallId, params, signal) {
      try {
        const status = await browser.controlDialog(params.action, params.promptText, signal);
        return {
          content: [
            {
              type: "text",
              text: status.armed
                ? "Armed one dialog policy; no dialog handled yet. Trigger immediately with the next callback on this page. Reads consume it; navigation/reload/tab changes/close revoke it. Already-dismissed dialogs cannot be recovered."
                : `Dialog state: ${status.state}. ${status.handled ? `Completed ${status.action} (${status.source}): ${status.dialogType}.` : "No dialog handling confirmed."} Already-dismissed dialogs cannot be recovered.`,
            },
          ],
          details: status,
        };
      } catch (err) {
        return {
          content: [
            { type: "text", text: `Dialog control failed: ${browser.safeErrorMessage(err)}` },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_console_messages
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_console_messages",
    label: "Console Messages",
    description:
      "Capture console messages from the page (log, error, warn, info, debug). Use this for debugging JavaScript execution and viewing page errors.",
    promptSnippet: "View browser console messages",
    parameters: Type.Object({
      level: Type.Optional(
        Type.Union([
          Type.Literal("error"),
          Type.Literal("warning"),
          Type.Literal("info"),
          Type.Literal("log"),
          Type.Literal("debug"),
        ])
      ),
      limit: Type.Optional(
        Type.Number({
          description: "Max messages to return (default: 50)",
          minimum: 1,
          maximum: 200,
        })
      ),
    }),
    async execute(_toolCallId, params) {
      const page = await browser.getPage();
      const level = params.level;
      const limit = params.limit ?? 50;

      try {
        // Playwright doesn't expose past console messages via the API. Instead we
        // attach a listener, collect messages going forward for a short window,
        // and return what we captured.
        const collected: Array<{ type: string; text: string; timestamp: number }> = [];

        const handler = (msg: ConsoleMessage) => {
          const type = msg.type();
          if (!level || type === level) {
            collected.push({
              type,
              text: msg.text().slice(0, 500),
              timestamp: Date.now(),
            });
          }
        };

        page.on("console", handler);

        // Wait a tiny bit to collect any pending messages
        await page.waitForTimeout(100);
        page.off("console", handler);

        const result = collected.slice(0, limit);

        return {
          content: [
            {
              type: "text",
              text:
                result.length === 0
                  ? "No console messages captured."
                  : JSON.stringify(result, null, 2),
            },
          ],
          details: {
            entries: result,
            totalCaptured: result.length,
            filtered: level ? `level=${level}` : "all",
          },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Console capture failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_network_requests
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_network_requests",
    label: "Network Requests",
    description:
      "Capture a brief, forward-looking sample of page network requests with optional resource-type filtering. Start this tool before the interaction whose API calls you need to observe; use browser_network_request afterward for timing and size details of a discovered URL.",
    promptSnippet: "View page network requests",
    parameters: Type.Object({
      resourceTypes: Type.Optional(
        Type.Array(
          Type.Union([
            Type.Literal("document"),
            Type.Literal("stylesheet"),
            Type.Literal("image"),
            Type.Literal("media"),
            Type.Literal("font"),
            Type.Literal("script"),
            Type.Literal("xhr"),
            Type.Literal("fetch"),
            Type.Literal("websocket"),
            Type.Literal("other"),
          ])
        )
      ),
      limit: Type.Optional(
        Type.Number({
          description: "Max requests to return (default: 50)",
          minimum: 1,
          maximum: 200,
        })
      ),
    }),
    async execute(_toolCallId, params) {
      const page = await browser.getPage();
      const types = params.resourceTypes;
      const limit = params.limit ?? 50;
      const restricted = browser.getPolicyStatus().mode !== "unrestricted";
      const safeUrl = (url: string): string => (restricted ? describeBrowserDestination(url) : url);

      try {
        const requests: Array<{
          url: string;
          method: string;
          resourceType: string;
          status: number;
        }> = [];

        const handler = (request: Request) => {
          const resourceType = request.resourceType();
          if (!types || types.some((type) => type === resourceType)) {
            requests.push({
              url: safeUrl(request.url()),
              method: request.method(),
              resourceType,
              status: 0, // Not yet available at request time
            });
          }
        };

        const responseHandler = (response: Response) => {
          const url = safeUrl(response.url());
          const existing = requests.find((r) => r.url === url);
          if (existing) {
            existing.status = response.status();
          }
        };

        page.on("request", handler);
        page.on("response", responseHandler);

        // Collect briefly
        await page.waitForTimeout(300);
        page.off("request", handler);
        page.off("response", responseHandler);

        const result = requests.slice(0, limit);

        return {
          content: [
            {
              type: "text",
              text:
                result.length === 0
                  ? "No network requests captured."
                  : JSON.stringify(result, null, 2),
            },
          ],
          details: {
            requests: result,
            totalCaptured: result.length,
            filteredBy: types ? `types=${types.join(",")}` : "all",
          },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Network capture failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_network_request (single request details)
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_network_request",
    label: "Network Request Details",
    description:
      "Return browser performance timing and transfer-size details for the first resource URL containing a pattern. Use browser_network_requests first to discover the relevant URL; this tool does not return request headers or response bodies.",
    promptSnippet: "View details of a specific network request",
    parameters: Type.Object({
      urlPattern: Type.String({
        description: "URL or pattern to match the request (partial match)",
      }),
    }),
    async execute(_toolCallId, params) {
      const page = await browser.getPage();
      const urlPattern = params.urlPattern;
      const restricted = browser.getPolicyStatus().mode !== "unrestricted";

      try {
        const details = await page.evaluate((pattern) => {
          // Access performance API entries
          const entries = performance.getEntriesByType("resource");
          const matches = entries.filter(
            (entry): entry is PerformanceResourceTiming =>
              entry instanceof PerformanceResourceTiming && entry.name.includes(pattern)
          );

          if (matches.length === 0) return null;

          const match = matches[0];
          return {
            url: match.name,
            duration: Math.round(match.duration),
            startTime: Math.round(match.startTime),
            transferSize: match.transferSize,
            encodedBodySize: match.encodedBodySize,
            decodedBodySize: match.decodedBodySize,
            initiatorType: match.initiatorType,
            domainLookup: Math.round(match.domainLookupEnd - match.domainLookupStart),
            connect: Math.round(match.connectEnd - match.connectStart),
            response: Math.round(match.responseEnd - match.responseStart),
          };
        }, urlPattern);

        if (!details) {
          return {
            content: [
              {
                type: "text",
                text: `No request found matching "${urlPattern}". Try browser_network_requests first to discover request URLs.`,
              },
            ],
            details: { found: false },
          };
        }

        const safeDetails = restricted
          ? { ...details, url: describeBrowserDestination(details.url) }
          : details;
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(safeDetails, null, 2),
            },
          ],
          details: safeDetails,
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Network request details failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });
}
