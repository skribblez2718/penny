/**
 * Host-only persistent-launch prerequisite, NOT a cross-process profile owner or tool route.
 * Caller must establish exclusive protected-directory custody and validated trusted context.
 * The qualified vendor no-page startup retains session/crash/preferences data; no profile
 * state is rewritten or deleted here. Stored workers remain usable unrestricted, but the
 * installed registration-only block cannot contain existing workers under restricted policy.
 * Unknown launch/exit custody must be quarantined by the owner, never retried as fresh state.
 * Cleanup segments are inherited from BrowserManager, not a total launch/shutdown guarantee.
 */
import { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import {
  BROWSER_CLEANUP_TIMEOUT_MS,
  BROWSER_FORCE_KILL_TIMEOUT_MS,
  BROWSER_DISCONNECT_OBSERVATION_TIMEOUT_MS,
  ownedBrowserProcess,
  type RestrictedBrowserOperation,
} from "./browser.js";
import { BrowserPolicyViolationError, BrowserRequestGuards } from "./browser-guards.js";
import {
  PERSISTENT_LAUNCH_COMPATIBILITY,
  preparePersistentLaunch,
} from "./persistent-launch-compat.js";
import type { NetworkPolicy } from "./network-policy.js";
import type { BrowserConfig } from "./types.js";

export type PersistentLaunchSettings = Pick<
  BrowserConfig,
  "headless" | "timeout" | "browserPath" | "ignoreHTTPSErrors" | "proxy"
>;
export interface PersistentLaunchInput {
  /** Host-derived protected directory, after exclusive owner/custody and trusted-context authorization. Never a tool parameter. */
  readonly directory: string;
  /** Exact immutable effective policy from the authoritative context boundary, not an allowlist reparsed from task text. */
  readonly policy: NetworkPolicy;
  readonly settings: PersistentLaunchSettings;
  /**
   * Host-owned record of the last successfully launched browser version for this exact
   * directory. Required for existing headless-shell state (which has no Last Version).
   * Never infer from the requested binary or accept a tool/task-supplied claim. The owner
   * persists this after success and refuses recovery when that evidence is unavailable.
   */
  readonly previousBrowserVersion?: string;
}
export interface PersistentLaunchHooks {
  readonly onProcessOwned?: (child: ChildProcess) => void;
  readonly beforeRestrictedPolicySetup?: () => void;
}
export interface PersistentExitEvidence {
  readonly pid: number;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
}
export interface PersistentBrowserResources {
  readonly context: BrowserContext;
  readonly process: ChildProcess | null;
  /** Idempotent; never removes profile data or releases owner locks. Rejects if actual exit/disconnect is unconfirmed. */
  close(): Promise<PersistentExitEvidence>;
}
export interface GuardedPersistentBrowser extends PersistentBrowserResources {
  readonly process: ChildProcess;
  readonly initialPage: Page;
  readonly browserVersion: string;
  /** Host-only guard reuse for subsequent controlled targets; no worker/raw-browser endpoint. */
  readonly guards: BrowserRequestGuards;
  assertOperationAllowed(operation: RestrictedBrowserOperation): void;
}
export class PersistentLaunchError extends Error {
  constructor(
    readonly code: string,
    readonly termination: "not-started" | "sdk-unobserved" | "exited" | "unconfirmed",
    /** Retained resources on unconfirmed cleanup or a version mismatch; owner MUST quarantine, not relaunch. */
    readonly resources: PersistentBrowserResources | null = null,
    readonly exit: PersistentExitEvidence | null = null
  ) {
    super(
      `${code}: Persistent launch refused or failed; preserve the profile and resolve the reported boundary. No fallback was selected.`
    );
  }
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (record(error) && error.code === "ENOENT") return false;
    throw error;
  }
}
function privateFile(path: string): string {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    if (!fstatSync(fd).isFile()) throw new Error("Not a regular file");
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}
function dataDirectory(path: string): void {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Not a data directory");
}
/** Read-only state gate. Refusals preserve ALL bytes; no preference rewriting or lock stealing. */
export function assertPersistentStartupState(
  directory: string,
  policy: NetworkPolicy,
  previousBrowserVersion?: string
): void {
  try {
    if (!isAbsolute(directory) || realpathSync(directory) !== directory)
      throw new Error("Invalid directory");
    const stat = lstatSync(directory);
    if (
      !stat.isDirectory() ||
      (stat.mode & 0o077) !== 0 ||
      (process.getuid !== undefined && stat.uid !== process.getuid())
    )
      throw new Error("Unprotected directory");
    const lastVersion = join(directory, "Last Version");
    const hasVersion = exists(lastVersion);
    if (
      (previousBrowserVersion !== undefined &&
        previousBrowserVersion !== PERSISTENT_LAUNCH_COMPATIBILITY.chromium) ||
      (hasVersion && privateFile(lastVersion).trim() !== PERSISTENT_LAUNCH_COMPATIBILITY.chromium)
    )
      throw new PersistentLaunchError("BROWSER_PROFILE_VERSION_UNSUPPORTED", "not-started");
    if (!hasVersion && previousBrowserVersion === undefined) {
      // Full Chromium writes Last Version; the SDK's headless shell does not. Empty
      // state needs no migration evidence, but populated unknown-version state must
      // not be opened merely because the requested executable is compatible.
      const entries = readdirSync(directory);
      let empty = entries.length === 0;
      if (entries.length === 1 && entries[0] === "Default") {
        dataDirectory(join(directory, "Default"));
        empty = readdirSync(join(directory, "Default")).length === 0;
      }
      if (!empty) throw new PersistentLaunchError("BROWSER_PROFILE_VERSION_UNKNOWN", "not-started");
    }
    const localStatePath = join(directory, "Local State");
    if (exists(localStatePath)) {
      const state: unknown = JSON.parse(privateFile(localStatePath));
      if (!record(state)) throw new Error("Invalid local state");
      const profile = state.profile;
      if (profile !== undefined) {
        if (
          !record(profile) ||
          (profile.last_used !== undefined && profile.last_used !== "Default") ||
          (profile.info_cache !== undefined &&
            (!record(profile.info_cache) ||
              Object.keys(profile.info_cache).some((name) => name !== "Default")))
        )
          throw new PersistentLaunchError("BROWSER_PROFILE_LAYOUT_UNSUPPORTED", "not-started");
      }
    }
    const profilePath = join(directory, "Default");
    if (!exists(profilePath)) return;
    dataDirectory(profilePath);
    const workerPath = join(profilePath, "Service Worker");
    if (exists(workerPath)) {
      dataDirectory(workerPath);
      // Playwright 1.60 blocks new registrations only. A stored worker can intercept
      // even guarded page traffic and issue requests outside context.route (real sink test).
      // Unrestricted callers retain normal worker behavior; never delete its database.
      if (policy.mode !== "unrestricted" && readdirSync(workerPath).length > 0)
        throw new PersistentLaunchError("BROWSER_STORED_WORKER_UNSUPPORTED", "not-started");
    }
    const preferencesPath = join(profilePath, "Preferences");
    if (!exists(preferencesPath)) return;
    const preferences: unknown = JSON.parse(privateFile(preferencesPath));
    if (!record(preferences)) throw new Error("Invalid preferences");
    // No-page startup suppresses session/startup/crash documents without rewriting
    // browser preferences or session files. Their preservation is browser-tested on real
    // retained state; automatic workspace restoration is intentionally not provided.
  } catch (error) {
    if (error instanceof PersistentLaunchError) throw error;
    throw new PersistentLaunchError("BROWSER_PROFILE_STATE_INVALID", "not-started");
  }
}
function exited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}
async function within(operation: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation.then(
        () => true,
        () => false
      ),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
function retainResources(
  context: BrowserContext,
  child: ChildProcess | null
): PersistentBrowserResources {
  const browser = context.browser();
  const exit =
    child === null || exited(child)
      ? Promise.resolve()
      : new Promise<void>((resolve) => child.once("exit", () => resolve()));
  let closing: Promise<PersistentExitEvidence> | null = null;
  const resources: PersistentBrowserResources = {
    context,
    process: child,
    close() {
      if (closing !== null) return closing;
      closing = (async () => {
        await within(context.close(), BROWSER_CLEANUP_TIMEOUT_MS);
        if (child !== null && !exited(child)) {
          try {
            child.kill("SIGKILL");
          } catch {
            /* Actual exit below is the oracle. */
          }
          await within(exit, BROWSER_FORCE_KILL_TIMEOUT_MS);
        }
        if (browser?.isConnected()) {
          await within(
            new Promise<void>((resolve) => browser.once("disconnected", () => resolve())),
            BROWSER_DISCONNECT_OBSERVATION_TIMEOUT_MS
          );
        }
        if (
          child === null ||
          child.pid === undefined ||
          !exited(child) ||
          browser === null ||
          browser.isConnected()
        )
          throw new PersistentLaunchError(
            "BROWSER_PERSISTENT_TERMINATION_UNCONFIRMED",
            "unconfirmed",
            resources
          );
        return Object.freeze({
          pid: child.pid,
          exitCode: child.exitCode,
          signalCode: child.signalCode,
        });
      })().catch((error: unknown) => {
        closing = null;
        throw error;
      });
      return closing;
    },
  };
  return Object.freeze(resources);
}

/**
 * Host-only launch component, NOT an owner or authority issuer. Caller retains exclusive
 * directory custody across this call and close(), and authenticates/revalidates every later action.
 * No target activity is permitted until this promise succeeds. No retries or disposable fallback.
 */
export async function launchGuardedPersistentContext(
  input: PersistentLaunchInput,
  hooks: PersistentLaunchHooks = {}
): Promise<GuardedPersistentBrowser> {
  const { directory, settings, policy } = input;
  if (
    typeof settings.headless !== "boolean" ||
    typeof settings.ignoreHTTPSErrors !== "boolean" ||
    !Number.isSafeInteger(settings.timeout) ||
    settings.timeout < 0
  )
    throw new PersistentLaunchError("BROWSER_LAUNCH_SETTINGS_INVALID", "not-started");
  if (policy.mode !== "unrestricted" && settings.proxy !== undefined)
    throw new PersistentLaunchError("BROWSER_RESTRICTED_PROXY_UNSUPPORTED", "not-started");
  assertPersistentStartupState(directory, policy, input.previousBrowserVersion);
  let plan;
  try {
    plan = await preparePersistentLaunch(directory, {
      headless: settings.headless,
      executablePath: settings.browserPath,
      proxy: settings.proxy,
      timeout: settings.timeout,
    });
  } catch {
    throw new PersistentLaunchError("BROWSER_PERSISTENT_LAUNCH_INCOMPATIBLE", "not-started");
  }
  // Recheck after the read-only compatibility subprocess. Owner custody is still required;
  // this is not filesystem isolation against another full-host actor.
  assertPersistentStartupState(directory, policy, input.previousBrowserVersion);
  const restricted = policy.mode !== "unrestricted";
  let context: BrowserContext;
  try {
    context = await chromium.launchPersistentContext(directory, {
      headless: settings.headless,
      executablePath: settings.browserPath === undefined ? undefined : plan.executablePath,
      timeout: settings.timeout,
      proxy: settings.proxy,
      ignoreHTTPSErrors: settings.ignoreHTTPSErrors,
      ...(restricted ? { serviceWorkers: "block", acceptDownloads: false } : {}),
      ignoreDefaultArgs: true,
      args: plan.args,
    });
  } catch {
    throw new PersistentLaunchError("BROWSER_PERSISTENT_LAUNCH_FAILED", "sdk-unobserved");
  }
  const candidate = ownedBrowserProcess(context.browser());
  // Retain/signal the actual child handle only, never a discovered PID or profile lock owner.
  const child =
    candidate instanceof ChildProcess &&
    candidate.pid !== undefined &&
    candidate.spawnargs.includes(`--user-data-dir=${directory}`) &&
    candidate.spawnargs.includes("--remote-debugging-pipe")
      ? candidate
      : null;
  const resources = retainResources(context, child);
  const scopeTag = createHash("sha256").update(directory).digest("hex").slice(0, 16);
  const guards = new BrowserRequestGuards(
    policy,
    settings.timeout,
    scopeTag,
    hooks.beforeRestrictedPolicySetup
  );
  try {
    if (child === null || exited(child))
      throw new BrowserPolicyViolationError(
        "BROWSER_PROCESS_OWNERSHIP_UNAVAILABLE",
        "Owned process unavailable"
      );
    child.unref();
    hooks.onProcessOwned?.(child);
    // The configured executable/wrapper must be trusted and stable. This observation
    // detects a mismatch, but cannot undo migration by a binary that already opened state.
    const browserVersion = context.browser()?.version();
    if (browserVersion !== plan.probedBrowserVersion)
      throw new BrowserPolicyViolationError(
        "BROWSER_LAUNCHED_VERSION_MISMATCH",
        "Launched browser version differs from the qualified prelaunch gate"
      );
    context.setDefaultTimeout(settings.timeout);
    context.setDefaultNavigationTimeout(settings.timeout);
    if (context.pages().length !== 0 || (restricted && context.serviceWorkers().length !== 0))
      throw new BrowserPolicyViolationError(
        "BROWSER_PERSISTENT_STARTUP_TARGET_UNEXPECTED",
        "Unexpected startup target"
      );
    await guards.install(context);
    context.on("page", (page) => {
      page.once("close", () => guards.forget(page));
      void guards.guardPage(page).catch(async () => {
        await page.close().catch(() => {});
      });
    });
    const initialPage = await context.newPage();
    await guards.guardPage(initialPage);
    await guards.verifyRuntime(initialPage);
    guards.markReady(initialPage);
    if (initialPage.url() !== "about:blank" || context.pages().length !== 1)
      throw new BrowserPolicyViolationError(
        "BROWSER_PERSISTENT_STARTUP_TARGET_UNEXPECTED",
        "Unexpected controlled target"
      );
    if (exited(child) || !context.browser()?.isConnected())
      throw new BrowserPolicyViolationError(
        "BROWSER_UNEXPECTED_EXIT",
        "Browser exited during setup"
      );
    return Object.freeze({
      ...resources,
      process: child,
      initialPage,
      guards,
      browserVersion,
      assertOperationAllowed(operation: RestrictedBrowserOperation) {
        if (restricted)
          throw new BrowserPolicyViolationError(
            "BROWSER_RESTRICTED_OPERATION_DENIED",
            `Restricted browser policy refuses ${operation}`
          );
      },
    });
  } catch (error) {
    const code =
      error instanceof BrowserPolicyViolationError ? error.code : "BROWSER_PERSISTENT_SETUP_FAILED";
    let exit: PersistentExitEvidence;
    try {
      exit = await resources.close();
    } catch {
      // Preserve the original setup/version refusal AND exact owned resources on cleanup failure.
      throw new PersistentLaunchError(code, "unconfirmed", resources);
    }
    guards.clear();
    throw new PersistentLaunchError(
      code,
      "exited",
      code === "BROWSER_LAUNCHED_VERSION_MISMATCH" ? resources : null,
      exit
    );
  }
}
