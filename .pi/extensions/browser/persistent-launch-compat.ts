import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { LaunchOptions } from "playwright";
import { chromium } from "playwright";

/** Only this module knows the private argument-builder/registry layout. No dependency is patched. */
export const PERSISTENT_LAUNCH_COMPATIBILITY = Object.freeze({
  playwright: "1.60.0",
  coreBundleSha256: "f74353fcb8e406756a70a6af0dfc4a5069acd577e35ec9d923ccf36ac009c2f5",
  chromium: "148.0.7778.96",
});

export class PersistentLaunchCompatibilityError extends Error {
  readonly code = "BROWSER_PERSISTENT_LAUNCH_INCOMPATIBLE";
  constructor(readonly stage: string = "unknown") {
    super(
      `Persistent launch compatibility is not qualified at ${stage}. No fallback was selected.`
    );
  }
}
interface ArgumentBuilder {
  _validateLaunchOptions(options: LaunchOptions): unknown;
  defaultArgs(options: unknown, persistent: boolean, directory: string): Promise<unknown>;
  getExecutableName(options: unknown): unknown;
}
interface Connection {
  toImpl(value: unknown): unknown;
}
interface Registry {
  findExecutable(name: string): unknown;
}
interface Executable {
  executablePath(): unknown;
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function connection(value: unknown): value is Connection {
  return record(value) && typeof value.toImpl === "function";
}
function builder(value: unknown): value is ArgumentBuilder {
  return (
    record(value) &&
    typeof value._validateLaunchOptions === "function" &&
    typeof value.defaultArgs === "function" &&
    typeof value.getExecutableName === "function"
  );
}
function registry(value: unknown): value is Registry {
  return record(value) && typeof value.findExecutable === "function";
}
function executable(value: unknown): value is Executable {
  return record(value) && typeof value.executablePath === "function";
}
function versionRecord(value: unknown): value is { version: string } {
  return record(value) && typeof value.version === "string";
}

export interface PersistentLaunchPlan {
  readonly executablePath: string;
  /** Prelaunch gate only; not evidence of the browser that opens the profile. */
  readonly probedBrowserVersion: string;
  readonly args: string[];
}

/** Read-only preparation, then --version only: never a calibration browser or remote endpoint. */
export async function preparePersistentLaunch(
  directory: string,
  options: Pick<LaunchOptions, "headless" | "executablePath" | "proxy" | "timeout">
): Promise<PersistentLaunchPlan> {
  let stage = "package-identity";
  try {
    const require = createRequire(import.meta.url);
    const fromPlaywright = createRequire(require.resolve("playwright"));
    const pwVersion: unknown = require("playwright/package.json");
    const coreVersion: unknown = fromPlaywright("playwright-core/package.json");
    const corePath = fromPlaywright.resolve("playwright-core/lib/coreBundle");
    if (
      !versionRecord(pwVersion) ||
      !versionRecord(coreVersion) ||
      pwVersion.version !== PERSISTENT_LAUNCH_COMPATIBILITY.playwright ||
      coreVersion.version !== pwVersion.version ||
      createHash("sha256").update(readFileSync(corePath)).digest("hex") !==
        PERSISTENT_LAUNCH_COMPATIBILITY.coreBundleSha256
    )
      throw new PersistentLaunchCompatibilityError();
    stage = "connection";
    const core: unknown = fromPlaywright("playwright-core/lib/coreBundle");
    const browserType: unknown = chromium;
    if (
      !record(browserType) ||
      !connection(browserType._connection) ||
      !record(core) ||
      !record(core.registry) ||
      !registry(core.registry.registry)
    )
      throw new PersistentLaunchCompatibilityError();
    stage = "argument-builder";
    const implementation = browserType._connection.toImpl(browserType);
    if (!builder(implementation)) throw new PersistentLaunchCompatibilityError();
    // The SDK normalizes proxy authority before invoking this builder. Normalize only
    // that input here; the real public launch still validates authentication and bypass.
    // No vendor switch list or credential-handling implementation is copied.
    let proxy = options.proxy;
    if (proxy !== undefined) {
      let url: URL;
      try {
        url = new URL(proxy.server);
        if (!url.host) url = new URL(`http://${proxy.server}`);
      } catch {
        url = new URL(`http://${proxy.server}`);
      }
      proxy = { ...proxy, server: `${url.protocol}//${url.host}` };
    }
    const validated = implementation._validateLaunchOptions({ ...options, proxy });
    stage = "executable-resolution";
    const name = implementation.getExecutableName(validated);
    if (typeof name !== "string") throw new PersistentLaunchCompatibilityError();
    const entry = core.registry.registry.findExecutable(name);
    const path: unknown =
      options.executablePath ?? (executable(entry) ? entry.executablePath() : undefined);
    if (typeof path !== "string" || path.length === 0)
      throw new PersistentLaunchCompatibilityError();
    // The nonpersistent builder differs only in its final no-window operand; the public
    // persistent launch still owns the real directory, context, transport, proxy and TLS setup.
    stage = "arguments";
    const args = await implementation.defaultArgs(validated, false, directory);
    if (
      !Array.isArray(args) ||
      !args.every(
        (arg: unknown): arg is string => typeof arg === "string" && arg.startsWith("--")
      ) ||
      args.filter((arg) => arg === "--no-startup-window").length !== 1 ||
      args.filter((arg) => arg.startsWith("--user-data-dir=")).join() !==
        `--user-data-dir=${directory}` ||
      args.filter((arg) => arg === "--remote-debugging-pipe").length !== 1 ||
      args.some((arg) => arg.startsWith("--remote-debugging-port"))
    )
      throw new PersistentLaunchCompatibilityError();
    stage = "browser-version";
    const executablePath = resolve(path);
    const probedBrowserVersion = await new Promise<string>((resolve, reject) => {
      execFile(executablePath, ["--version"], { timeout: options.timeout }, (error, stdout) => {
        const match = /^(?:[^\r\n]* )?(\d{1,10}\.\d{1,10}\.\d{1,10}\.\d{1,10})\s*$/.exec(stdout);
        if (
          error !== null ||
          match === null ||
          match[1] !== PERSISTENT_LAUNCH_COMPATIBILITY.chromium
        )
          reject(new PersistentLaunchCompatibilityError());
        else resolve(match[1]);
      });
    });
    return { executablePath, probedBrowserVersion, args };
  } catch {
    throw new PersistentLaunchCompatibilityError(stage);
  }
}
