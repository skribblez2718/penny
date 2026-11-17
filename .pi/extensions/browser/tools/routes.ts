import { registerBrowserTool, type BrowserToolRegistrationHost } from "./definition.js";
/**
 * Route, Form, and File Tools
 *
 * browser_route, browser_route_list, browser_unroute,
 * browser_fill_form, browser_file_upload, browser_drop
 */

import { Type } from "typebox";
import { constants, existsSync, statSync } from "node:fs";
import { access, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { BrowserManager, type BrowserToolManager } from "../browser.js";
import type { BrowserConfig } from "../types.js";

export function registerRouteFormFileTools(
  pi: BrowserToolRegistrationHost,
  _config: BrowserConfig,
  browser: BrowserToolManager = BrowserManager.getBrowser()
) {
  // ==========================================================================
  // browser_route
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_route",
    label: "Route Intercept",
    description:
      "Intercept and modify network requests matching a URL pattern. Can abort or fulfill with a custom response. Refused in restricted network-policy scopes because page routes take precedence over context policy routes.",
    promptSnippet: "Intercept network requests by URL pattern",
    parameters: Type.Object({
      urlPattern: Type.String({
        description: "URL glob pattern to match (e.g., '**/api/**')",
      }),
      action: Type.Union([Type.Literal("abort"), Type.Literal("fulfill")], {
        description: "Action to take for matching requests",
      }),
      body: Type.Optional(Type.String({ description: "Response body (for fulfill)" })),
      status: Type.Optional(
        Type.Number({
          description: "HTTP status code (for fulfill, default: 200)",
        })
      ),
      contentType: Type.Optional(
        Type.String({
          description: "Content-Type header (for fulfill, default: text/plain)",
        })
      ),
    }),
    async execute(_toolCallId, params) {
      const denial = browser.restrictedOperationDenial("page-request-routing");
      if (denial !== null) {
        return {
          content: [{ type: "text", text: `${denial.code}: ${denial.message}` }],
          details: { reasonCode: denial.code, operation: "page-request-routing" },
          isError: true,
        };
      }
      const pattern = params.urlPattern;
      const action = params.action;

      try {
        const page = await browser.getPage();
        if (action === "abort") {
          await page.route(pattern, (route) => route.abort());
        } else {
          await page.route(pattern, (route) =>
            route.fulfill({
              status: params.status ?? 200,
              contentType: params.contentType ?? "text/plain",
              body: params.body ?? "",
            })
          );
        }

        return {
          content: [
            {
              type: "text",
              text: `Route ${action}: "${pattern}"`,
            },
          ],
          details: { pattern, action, active: true },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Route failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_unroute
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_unroute",
    label: "Remove Routes",
    description:
      "Remove previously set page route intercepts. Refused in restricted network-policy scopes.",
    promptSnippet: "Remove network route intercepts",
    parameters: Type.Object({
      urlPattern: Type.Optional(
        Type.String({
          description: "URL pattern to unroute (omit to clear all)",
        })
      ),
    }),
    async execute(_toolCallId, params) {
      const denial = browser.restrictedOperationDenial("page-request-routing");
      if (denial !== null) {
        return {
          content: [{ type: "text", text: `${denial.code}: ${denial.message}` }],
          details: { reasonCode: denial.code, operation: "page-request-routing" },
          isError: true,
        };
      }

      try {
        const page = await browser.getPage();
        await page.unroute(params.urlPattern ?? "**/*");

        return {
          content: [
            {
              type: "text",
              text: params.urlPattern ? `Unrouted: "${params.urlPattern}"` : "All routes cleared",
            },
          ],
          details: {
            pattern: params.urlPattern ?? "**/*",
            cleared: true,
          },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Unroute failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_fill_form
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_fill_form",
    label: "Fill Form",
    description:
      "Fill multiple form fields at once. Provide an object mapping CSS selectors to values.",
    promptSnippet: "Fill multiple form fields at once",
    parameters: Type.Object({
      fields: Type.Record(Type.String(), Type.String(), {
        description:
          'Object mapping CSS selectors to values. Example: {"#name": "John", "#email": "john@test.com"}',
      }),
    }),
    async execute(_toolCallId, params) {
      const page = await browser.getPage();
      const fields = params.fields;

      try {
        const results: Record<string, string> = {};
        for (const [selector, value] of Object.entries(fields)) {
          await page.locator(selector).first().fill(value);
          results[selector] = value;
        }

        return {
          content: [
            {
              type: "text",
              text: `Filled ${Object.keys(fields).length} fields:\n${JSON.stringify(results, null, 2)}`,
            },
          ],
          details: { filled: results, count: Object.keys(fields).length },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Fill form failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_file_upload
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_file_upload",
    label: "Upload File",
    description:
      "Upload files to a file input element in disposable mode. Use browser_drop for drop zones. Persistent mode refuses with BROWSER_OWNER_FILE_GRANT_REQUIRED; a tool grant is not permission to read owner files.",
    promptSnippet: "Upload files to the page",
    parameters: Type.Object({
      selector: Type.String({
        description: "CSS selector for the file input element",
      }),
      filePaths: Type.Array(Type.String(), {
        description: "Absolute paths to files to upload",
      }),
    }),
    async execute(_toolCallId, params) {
      const page = await browser.getPage();
      const selector = params.selector;
      const filePaths = params.filePaths;

      try {
        // Validate files exist
        for (const fp of filePaths) {
          if (!existsSync(fp)) {
            return {
              content: [
                {
                  type: "text",
                  text: `File not found: ${fp}`,
                },
              ],
              isError: true,
            };
          }
        }

        await page.locator(selector).first().setInputFiles(filePaths);

        const fileInfos = filePaths.map((fp) => {
          const stats = statSync(fp);
          return { path: fp, size: stats.size };
        });

        return {
          content: [
            {
              type: "text",
              text: `Uploaded ${filePaths.length} file(s) to ${selector}`,
            },
          ],
          details: { selector, uploadedFiles: fileInfos },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Upload failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  // ==========================================================================
  // browser_drop
  // ==========================================================================
  registerBrowserTool(pi, {
    name: "browser_drop",
    label: "Drop Files",
    description:
      "Transfer local file contents in one synthetic drop event onto an element. Use for file drop zones; use browser_file_upload for ordinary file inputs. Disposable mode only: persistent mode refuses with BROWSER_OWNER_FILE_GRANT_REQUIRED. Success confirms event dispatch, not server acceptance; errors do not authorize automatic replay.",
    promptSnippet: "Drop files onto an element",
    parameters: Type.Object({
      selector: Type.String({
        description: "CSS selector for the drop target element",
      }),
      filePaths: Type.Array(Type.String(), {
        description:
          "Absolute paths to readable regular files to drop, in order (binary and zero-byte files supported; no directories)",
      }),
    }),
    async execute(_toolCallId, params) {
      const selector = params.selector;
      const filePaths = params.filePaths;

      try {
        // Persistent execution must refuse BEFORE this callback: tool grants are not file grants.
        const sizes: number[] = [];
        for (const path of filePaths) {
          if (!isAbsolute(path) || path.includes("\0"))
            throw new Error("Drop requires absolute file paths without NUL characters");
          const info = await stat(path);
          if (!info.isFile())
            throw new Error("Drop requires regular files, not directories or devices");
          await access(path, constants.R_OK);
          sizes.push(info.size);
        }
        const page = await browser.getPage();
        // Native path transfer avoids new whole-file Node/JS/base64 payloads. A detached input
        // also keeps its native input/change events and file selection out of the site's DOM.
        const handles: Array<{ dispose(): Promise<void> }> = [];
        const errors: unknown[] = [];
        let files: Array<{ name: string; size: number; type: string; lastModified: number }> = [];
        try {
          const input = await page.evaluateHandle(() => {
            const element = document.createElement("input");
            element.type = "file";
            element.multiple = true;
            return element;
          });
          handles.push(input);
          await input.setInputFiles(filePaths);
          const dt = await page.evaluateHandle(
            async ({ input, sizes }) => {
              const files = Array.from(input.files ?? []);
              if (files.length !== sizes.length)
                throw new Error("Native file transfer count mismatch");
              const transfer = new DataTransfer();
              for (const [index, file] of files.entries()) {
                if (file.size !== sizes[index])
                  throw new Error("Native file transfer size mismatch");
                // Chromium defers disk reads. Drain one bounded stream chunk at a time so an
                // unreadable/truncated file fails before ANY drop, including later files in a batch.
                const reader = file.stream().getReader();
                let bytes = 0;
                try {
                  for (;;) {
                    const chunk = await reader.read();
                    if (chunk.done) break;
                    bytes += chunk.value.byteLength;
                  }
                } finally {
                  reader.releaseLock();
                }
                if (bytes !== file.size) throw new Error("Native file transfer read mismatch");
                transfer.items.add(file);
              }
              return transfer;
            },
            { input, sizes }
          );
          handles.push(dt);
          files = await dt.evaluate((transfer) =>
            Array.from(transfer.files, (file) => ({
              name: file.name,
              size: file.size,
              type: file.type,
              lastModified: file.lastModified,
            }))
          );
          await page.locator(selector).first().dispatchEvent("drop", { dataTransfer: dt });
        } catch (error) {
          errors.push(error);
        }
        // Attempt every release, retaining the action error first if cleanup also fails.
        for (const handle of handles.reverse()) {
          try {
            await handle.dispose();
          } catch (error) {
            errors.push(error);
          }
        }
        if (errors.length === 1) throw errors[0];
        if (errors.length > 1)
          throw new AggregateError(
            errors,
            errors.map((error) => browser.safeErrorMessage(error)).join("; ")
          );
        return {
          content: [{ type: "text", text: `Dropped ${filePaths.length} file(s) onto ${selector}` }],
          details: { selector, fileCount: files.length, files },
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Drop failed: ${browser.safeErrorMessage(err)}`,
            },
          ],
          isError: true,
        };
      }
    },
  });
}
