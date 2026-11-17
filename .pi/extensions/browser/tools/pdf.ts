import { registerBrowserTool, type BrowserToolRegistrationHost } from "./definition.js";
/**
 * PDF & Unsafe Code Tools
 *
 * browser_pdf, browser_run_code_unsafe
 *
 * Translated from MCP: pdf.ts, runCode.ts
 */

import { Type } from "typebox";
import { mkdirSync, existsSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { BrowserManager, type BrowserToolManager } from "../browser.js";
import type { BrowserConfig } from "../types.js";
import { PageOutputError, writeOwnedPageOutput, type PageOutputMode } from "../page-operations.js";

type UnsafeBrowserRunner = (page: unknown, browser: unknown, context: unknown) => unknown;

function isUnsafeBrowserRunner(value: unknown): value is UnsafeBrowserRunner {
  return typeof value === "function";
}

export function registerPdfTools(
  pi: BrowserToolRegistrationHost,
  config: BrowserConfig,
  browser: BrowserToolManager = BrowserManager.getBrowser(),
  outputMode: PageOutputMode = "disposable"
) {
  // ==========================================================================
  // browser_pdf
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_pdf",
    label: "Save as PDF",
    description: "Save the current page as a PDF file. Only works in Chromium headless mode.",
    promptSnippet: "Save page as PDF",
    parameters: Type.Object({
      path: Type.Optional(
        Type.String({ description: "Output file path (default: auto-generated)" })
      ),
      format: Type.Optional(
        Type.Union([
          Type.Literal("Letter"),
          Type.Literal("Legal"),
          Type.Literal("Tabloid"),
          Type.Literal("A4"),
          Type.Literal("A3"),
          Type.Literal("A5"),
        ])
      ),
      printBackground: Type.Optional(
        Type.Boolean({ description: "Print background graphics (default: false)" })
      ),
    }),
    async execute(_toolCallId, params) {
      if (outputMode === "owned" && params.path !== undefined) throw new PageOutputError();
      const page = await browser.getPage();
      let path: string | undefined;
      if (outputMode === "disposable") {
        const outputDir = params.path ? dirname(params.path) : config.outputDir;
        if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
        path = params.path || `${outputDir}/page-${Date.now()}.pdf`;
      }
      const data = await page.pdf({
        ...(path === undefined ? {} : { path }),
        format: params.format || "A4",
        printBackground: params.printBackground ?? false,
      });
      path ??= writeOwnedPageOutput(data, "page.pdf");

      const stats = statSync(path);

      return {
        content: [
          {
            type: "text",
            text: `PDF saved: ${path} (${(stats.size / 1024).toFixed(1)} KB)`,
          },
        ],
        details: { filePath: path, fileSizeBytes: stats.size },
      };
    },
  });

  // ==========================================================================
  // browser_run_code_unsafe
  // ⚠️ Executes arbitrary Playwright Node.js code — RCE-equivalent
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_run_code_unsafe",
    label: "⚠️ Run Unsafe Code",
    description:
      "⚠️ UNSAFE: Execute arbitrary Playwright Node.js code with full system access. " +
      "The code can access page, browser, context objects and any Node.js API. " +
      "Use ONLY as a last resort when standard tools are insufficient. " +
      "Requires BROWSER_ALLOW_UNSAFE=true and is always refused in restricted network-policy scopes.",
    promptSnippet: "⚠️ Run arbitrary Playwright code (unsafe)",
    parameters: Type.Object({
      code: Type.String({
        description:
          "JavaScript code to execute. Receives (page, browser, context). Example: await page.evaluate(() => document.cookie)",
      }),
    }),
    async execute(_toolCallId, params) {
      const policyDenial = browser.restrictedOperationDenial("unsafe-code");
      if (policyDenial !== null) {
        return {
          content: [{ type: "text", text: `${policyDenial.code}: ${policyDenial.message}` }],
          details: { reasonCode: policyDenial.code, operation: "unsafe-code" },
          isError: true,
        };
      }
      if (!config.allowUnsafe) {
        return {
          content: [
            {
              type: "text",
              text: "❌ UNSAFE CODE BLOCKED. Set BROWSER_ALLOW_UNSAFE=true to enable this tool.",
            },
          ],
          isError: true,
        };
      }

      const page = await browser.getPage();

      try {
        // Create a function from the explicitly authorized code string. Treat
        // both the dynamic callable and its result as unknown at this boundary.
        const candidate: unknown = new Function("page", "browser", "context", params.code);
        if (!isUnsafeBrowserRunner(candidate)) {
          throw new TypeError("Unsafe Playwright code did not compile to a callable function");
        }
        const result: unknown = await candidate(page, browser.getRawBrowser(), page.context());

        return {
          content: [
            {
              type: "text",
              text: typeof result === "string" ? result : JSON.stringify(result, null, 2),
            },
          ],
          details: { result },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Unsafe code error: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });
}
