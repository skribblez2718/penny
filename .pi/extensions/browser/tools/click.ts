import { registerBrowserTool, type BrowserToolRegistrationHost } from "./definition.js";
/**
 * Interaction Tools — Click, Double-click, Hover, Drag
 *
 * Translated from MCP: snapshot.ts (click, drag, hover)
 */

import { Type } from "typebox";
import type { Locator } from "playwright";
import { BrowserManager, type BrowserToolManager } from "../browser.js";
import type { BrowserConfig } from "../types.js";

/** Optional pre-action snapshot: evaluateAll does not wait for a missing target.
 * Never resolve the selector again after a mutation: it may be gone or a different element.
 * Also bound a stalled renderer by the supplied action timeout. An unbounded action
 * timeout does not authorize an unbounded metadata wait, so skip metadata in that case.
 */
async function describeElement(locator: Locator, timeout: number) {
  if (!Number.isFinite(timeout) || timeout <= 0) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      locator.evaluateAll((elements) => {
        const element = elements[0];
        return element
          ? {
              elementTag: element.tagName.toLowerCase(),
              elementText: element.textContent?.trim().slice(0, 100),
            }
          : undefined;
      }),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), timeout);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export function registerClickTools(
  pi: BrowserToolRegistrationHost,
  _config: BrowserConfig,
  browser: BrowserToolManager = BrowserManager.getBrowser()
) {
  // ==========================================================================
  // browser_click
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_click",
    label: "Click Element",
    description:
      "Click an element on the page by CSS selector or accessibility reference. Use browser_snapshot first to find element selectors.",
    promptSnippet: "Click an element on the page",
    parameters: Type.Object({
      selector: Type.String({
        description: "CSS selector for the element to click",
      }),
      button: Type.Optional(
        Type.Union([Type.Literal("left"), Type.Literal("right"), Type.Literal("middle")], {
          description: "Mouse button (default: left)",
        })
      ),
      modifiers: Type.Optional(
        Type.Array(
          Type.Union([
            Type.Literal("Alt"),
            Type.Literal("Control"),
            Type.Literal("Meta"),
            Type.Literal("Shift"),
          ]),
          { description: "Modifier keys to hold during click" }
        )
      ),
      timeout: Type.Optional(Type.Number({ description: "Timeout in ms (default: 5000)" })),
    }),
    async execute(_toolCallId, params) {
      const page = await browser.getPage();
      const selector = params.selector;
      const timeout = params.timeout ?? 5000;

      try {
        const locator = page.locator(selector).first();
        const info = await describeElement(locator, timeout);
        await locator.click({
          button: params.button ?? "left",
          modifiers: params.modifiers,
          timeout,
        });

        return {
          content: [
            {
              type: "text",
              text: `Clicked: ${info ? `<${info.elementTag}>` : ""}${selector}${info?.elementText ? ` "${info.elementText.slice(0, 80)}"` : ""}`,
            },
          ],
          details: {
            clicked: true,
            selector,
            ...info,
          },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Click failed: ${browser.safeErrorMessage(err)}\n\nTry browser_snapshot first to verify the element exists and is visible.`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_double_click
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_double_click",
    label: "Double-Click Element",
    description:
      "Double-click an element on the page by CSS selector. Use browser_snapshot first to locate the element; choose this instead of browser_click only when the interface requires a double-click action.",
    promptSnippet: "Double-click an element on the page",
    parameters: Type.Object({
      selector: Type.String({
        description: "CSS selector for the element to double-click",
      }),
      timeout: Type.Optional(Type.Number({ description: "Timeout in ms (default: 5000)" })),
    }),
    async execute(_toolCallId, params) {
      const page = await browser.getPage();
      const selector = params.selector;

      try {
        const locator = page.locator(selector).first();
        const info = await describeElement(locator, params.timeout ?? 5000);
        await locator.dblclick({
          timeout: params.timeout ?? 5000,
        });

        return {
          content: [
            {
              type: "text",
              text: `Double-clicked: ${info ? `<${info.elementTag}>` : ""}${selector}`,
            },
          ],
          details: { clicked: true, selector, ...(info && { elementTag: info.elementTag }) },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Double-click failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_hover
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_hover",
    label: "Hover Element",
    description:
      "Hover the mouse over an element. Use browser_snapshot first to locate it, then snapshot again when you need to inspect tooltips, dropdowns, or other hover-revealed content.",
    promptSnippet: "Hover over an element",
    parameters: Type.Object({
      selector: Type.String({
        description: "CSS selector for the element to hover over",
      }),
      timeout: Type.Optional(Type.Number({ description: "Timeout in ms (default: 5000)" })),
    }),
    async execute(_toolCallId, params) {
      const page = await browser.getPage();
      const selector = params.selector;

      try {
        const locator = page.locator(selector).first();
        const info = await describeElement(locator, params.timeout ?? 5000);
        await locator.hover({
          timeout: params.timeout ?? 5000,
        });

        return {
          content: [
            {
              type: "text",
              text: `Hovered: ${info ? `<${info.elementTag}>` : ""}${selector}`,
            },
          ],
          details: { hovered: true, selector, ...(info && { elementTag: info.elementTag }) },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Hover failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_drag
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_drag",
    label: "Drag Element",
    description:
      "Drag an element from one location to another on the page. Use browser_snapshot first to locate the source and target selectors.",
    promptSnippet: "Drag an element to another location",
    parameters: Type.Object({
      sourceSelector: Type.String({
        description: "CSS selector for the element to drag",
      }),
      targetSelector: Type.String({
        description: "CSS selector for where to drop the element",
      }),
      timeout: Type.Optional(Type.Number({ description: "Timeout in ms (default: 5000)" })),
    }),
    async execute(_toolCallId, params) {
      const page = await browser.getPage();
      const source = params.sourceSelector;
      const target = params.targetSelector;

      try {
        await page
          .locator(source)
          .first()
          .dragTo(page.locator(target).first(), {
            timeout: params.timeout ?? 5000,
          });

        return {
          content: [
            {
              type: "text",
              text: `Dragged ${source} → ${target}`,
            },
          ],
          details: { dragged: true, source, target },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Drag failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });
}
