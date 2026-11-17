import { registerBrowserTool, type BrowserToolRegistrationHost } from "./definition.js";
/**
 * Tab Management Tools
 *
 * browser_new_page, browser_close_page, browser_switch_tab, browser_list_tabs
 *
 * Translated from MCP: tabs.ts
 */

import { Type } from "typebox";
import { BrowserManager, type BrowserToolManager } from "../browser.js";
import type { BrowserConfig } from "../types.js";

export function registerTabsTools(
  pi: BrowserToolRegistrationHost,
  _config: BrowserConfig,
  browser: BrowserToolManager = BrowserManager.getBrowser()
) {
  // ==========================================================================
  // browser_new_page
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_new_page",
    label: "New Page",
    description:
      "Open a new browser page (tab). Optionally navigate to a URL immediately. Returns the new page ID for switching.",
    promptSnippet: "Open a new browser page/tab",
    parameters: Type.Object({
      url: Type.Optional(Type.String({ description: "URL to navigate the new page to" })),
    }),
    async execute(_toolCallId, params) {
      const result = await browser.newPage(params.url);

      return {
        content: [
          {
            type: "text",
            text: `New page opened: pageId=${result.pageId}${result.url ? ` (${result.url})` : ""}`,
          },
        ],
        details: result,
      };
    },
  });

  // ==========================================================================
  // browser_close_page
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_close_page",
    label: "Close Page",
    description: "Close a browser page by its page ID. Cannot close the last remaining page.",
    promptSnippet: "Close a browser page/tab",
    parameters: Type.Object({
      pageId: Type.String({
        description: "Page ID to close (from browser_new_page or browser_list_tabs)",
      }),
    }),
    async execute(_toolCallId, params) {
      try {
        const result = await browser.closePage(params.pageId);
        return {
          content: [
            {
              type: "text",
              text: `Page closed. ${result.remainingPages} page(s) remaining.`,
            },
          ],
          details: result,
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: browser.safeErrorMessage(err),
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_switch_tab
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_switch_tab",
    label: "Switch Tab",
    description:
      "Switch to a different browser page/tab by its page ID. Use browser_list_tabs to see available tabs.",
    promptSnippet: "Switch to a different browser tab",
    parameters: Type.Object({
      pageId: Type.String({
        description: "Page ID to switch to (from browser_list_tabs)",
      }),
    }),
    async execute(_toolCallId, params) {
      try {
        const result = browser.switchTab(params.pageId);
        return {
          content: [
            {
              type: "text",
              text: `Switched to page ${result.pageId}: ${result.url}`,
            },
          ],
          details: result,
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: browser.safeErrorMessage(err),
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_list_tabs
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_list_tabs",
    label: "List Tabs",
    description:
      "List all open browser pages/tabs with their IDs, URLs, and titles. The active tab is highlighted.",
    promptSnippet: "List all open browser tabs",
    parameters: Type.Object({}),
    async execute(_toolCallId, _params) {
      const tabs = await browser.listTabs();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(tabs, null, 2),
          },
        ],
        details: tabs,
      };
    },
  });
}
