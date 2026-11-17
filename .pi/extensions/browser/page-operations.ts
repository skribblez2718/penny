import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync, existsSync, statSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import type { Page, PageScreenshotOptions } from "playwright";
import type { SnapshotResult, ScreenshotResult } from "./types.js";
import { projectNativeAXTree, readNativeAXTree } from "./accessibility-snapshot.js";
import { screenshotMetadata } from "./screenshot-metadata.js";

export async function snapshotPage(page: Page): Promise<SnapshotResult> {
  try {
    // Bind only to the exact Page supplied by the manager/owner. Never enumerate
    // contexts or attach to caller-provided native targets. No Accessibility.enable
    // subscription is needed for this one-shot query.
    const session = await page.context().newCDPSession(page);
    try {
      const response: unknown = await readNativeAXTree(session);
      return projectNativeAXTree(response);
    } finally {
      // Actual detach is part of callback lifetime, including validation failures.
      await session.detach();
    }
  } catch {
    // Browser/protocol data and raw exceptions must not become error instructions.
    return { tree: null, error: "SNAPSHOT_NATIVE_CAPTURE_FAILED" };
  }
}

export interface ScreenshotOptions {
  selector?: string;
  fullPage?: boolean;
  type?: "png" | "jpeg";
  quality?: number;
  path?: string;
}
export type PageOutputMode = "disposable" | "owned";
export class PageOutputError extends Error {
  readonly code = "BROWSER_OWNER_OUTPUT_PATH_DENIED";
  constructor() {
    super("BROWSER_OWNER_OUTPUT_PATH_DENIED: No host-authorized output path capability exists.");
  }
}

type OwnedOutputWriter = (
  data: Uint8Array,
  filename: "screenshot.png" | "screenshot.jpeg" | "page.pdf"
) => string;
const ownedOutputWriter = new AsyncLocalStorage<OwnedOutputWriter>();
/** Host-only sink follows actual callback lifetime, including work after a response timeout. */
export function runWithOwnedPageOutput<T>(writer: OwnedOutputWriter, operation: () => T): T {
  return ownedOutputWriter.run(writer, operation);
}

/** No caller path participates. The host owns retention/delivery of these private output files. */
export function writeOwnedPageOutput(
  data: Uint8Array,
  filename: "screenshot.png" | "screenshot.jpeg" | "page.pdf"
): string {
  const writer = ownedOutputWriter.getStore();
  if (writer !== undefined) return writer(data, filename);
  const directory = mkdtempSync(join(tmpdir(), "penny-browser-output-"));
  const path = join(directory, filename);
  try {
    // Exclusive creation refuses existing files AND symlinks. The fresh parent is private 0700.
    writeFileSync(path, data, { flag: "wx", mode: 0o600 });
    return path;
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

export async function screenshotPage(
  page: Page,
  options: ScreenshotOptions,
  defaultOutputDir: string,
  outputMode: PageOutputMode = "disposable"
): Promise<ScreenshotResult> {
  if (outputMode === "owned" && options.path !== undefined) throw new PageOutputError();
  let filename: string | undefined;
  if (outputMode === "disposable") {
    const outputDir = options.path ? dirname(options.path) : defaultOutputDir;
    if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
    filename = options.path ?? `${outputDir}/screenshot-${Date.now()}.${options.type ?? "png"}`;
  }
  const screenshotOpts: PageScreenshotOptions = {
    ...(filename === undefined ? {} : { path: filename }),
    type: options.type ?? "png",
    fullPage: options.fullPage ?? false,
  };
  if (options.quality !== undefined && options.type === "jpeg") {
    screenshotOpts.quality = options.quality;
  }
  let data: Buffer;
  if (options.selector) {
    const element = await page.$(options.selector);
    if (!element) throw new Error(`Element not found: ${options.selector}`);
    data = await element.screenshot(screenshotOpts);
  } else {
    data = await page.screenshot(screenshotOpts);
  }
  const metadata = screenshotMetadata(data, options.type ?? "png");
  filename ??= writeOwnedPageOutput(data, `screenshot.${options.type ?? "png"}`);
  const stats = statSync(filename);
  return {
    filePath: filename,
    ...metadata,
    fileSizeBytes: stats.size,
  };
}
