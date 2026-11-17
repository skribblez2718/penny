import { OwnerTargetRegistry } from "./owner-targets.js";
import { randomBytes, randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import type { ChildProcess } from "node:child_process";
import { networkPolicySignature } from "./network-policy.js";
import {
  launchGuardedPersistentContext,
  PersistentLaunchError,
  type GuardedPersistentBrowser,
  type PersistentBrowserResources,
  type PersistentExitEvidence,
  type PersistentLaunchSettings,
} from "./persistent-launch.js";
import type { BrowserContextBoundary, TrustedBrowserContext } from "./trusted-context.js";
import {
  ProfileBindingSchema,
  ownerData,
  ProfileOwnerError,
  ProfileOwnerStore,
  type OwnerRecord,
  type ProfileIdentity,
  type ProfileStoreOptions,
} from "./owner-state.js";

export interface ProfileOwnerOptions extends ProfileStoreOptions {
  /** Same registry used by the host boundary's typed resolvers, constructed before issue(). */
  readonly targets?: OwnerTargetRegistry;
  readonly boundary: BrowserContextBoundary;
  /** Host-issued opaque object; never recovered from a message, task or environment. */
  readonly authority: object;
  readonly settings: PersistentLaunchSettings;
}
export interface OwnerDiscovery {
  readonly generation: string;
  readonly endpoint: string;
  /** Private local server credential. Never model-visible. Not dispatch/operation authority. */
  readonly serverKey: string;
}
export interface ProfileOwnerStatus {
  readonly generation: string;
  readonly phase: OwnerRecord["phase"];
  readonly browserPid: number | null;
  readonly browserVersion: string | null;
  readonly exit: OwnerRecord["exit"];
  readonly reason: string | null;
}
function matches(identity: ProfileIdentity, context: TrustedBrowserContext): boolean {
  return (
    context.profile.kind === "persistent" &&
    context.profile.id === identity.profileId &&
    context.profile.purpose === identity.purpose &&
    context.role.kind === identity.role.kind &&
    context.role.bindingId === identity.role.bindingId &&
    (context.role.kind === "primary" ||
      (identity.role.kind === "catalog" && context.role.name === identity.role.name))
  );
}
function contextFor(
  options: Pick<ProfileOwnerOptions, "boundary" | "authority" | "identity">
): TrustedBrowserContext {
  const context = options.boundary.context(options.authority);
  if (!matches(options.identity, context)) throw new ProfileOwnerError("BROWSER_PROFILE_FOREIGN");
  return context;
}
function compatible(record: OwnerRecord, context: TrustedBrowserContext): void {
  if (
    record.policySignature !== networkPolicySignature(context.policy.policy) ||
    record.settingsId !== context.settingsId
  )
    throw new ProfileOwnerError("BROWSER_POLICY_MISMATCH");
}
/** Explicit operator/host provisioning. No raw caller paths, launch, account changes, reset or deletion. */
export function provisionOwnerProfile(
  options: ProfileStoreOptions,
  binding: { readonly policySignature: string; readonly settingsId: string }
): void {
  if (!ownerData(ProfileBindingSchema, binding))
    throw new ProfileOwnerError("BROWSER_PROFILE_BINDING_INVALID");
  using store = new ProfileOwnerStore(options, "provision");
  store.provision(binding.policySignature, binding.settingsId);
}
function nativeLockPresent(directory: string): boolean {
  for (const name of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
    try {
      lstatSync(`${directory}/${name}`);
      return true;
    } catch (error) {
      if (
        typeof error !== "object" ||
        error === null ||
        !("code" in error) ||
        error.code !== "ENOENT"
      )
        throw new ProfileOwnerError("BROWSER_PROFILE_STATE_INVALID");
    }
  }
  return false;
}
export class ProfileOwnerStartError extends ProfileOwnerError {
  constructor(
    code: string,
    readonly owner: PersistentProfileOwner
  ) {
    super(code);
  }
}
export type StartProfileOwnerResult =
  | { readonly kind: "owner"; readonly owner: PersistentProfileOwner }
  | {
      readonly kind: "existing";
      readonly discovery: OwnerDiscovery;
      readonly lastKnownPhase: OwnerRecord["phase"];
    };
/**
 * One atomic durable claim before any SDK call. A stale starting/ready/stopping claim is NOT
 * permission to reclaim: reconnect to that exact endpoint or report unresolved custody.
 * Hosting is a dedicated long-lived host process, not a session/module singleton. Reloaded
 * clients reconnect; only explicit host stop releases custody after observed browser exit.
 */
export async function startOrReconnectProfileOwner(
  options: ProfileOwnerOptions
): Promise<StartProfileOwnerResult> {
  const context = contextFor(options); // Forged authority refuses before opening private state.
  const store = new ProfileOwnerStore(options);
  let owner: PersistentProfileOwner | null = null;
  try {
    let claimed = false;
    const record = store.update((current) => {
      compatible(current, context);
      if (current.phase === "quarantined")
        throw new ProfileOwnerError(current.reason ?? "BROWSER_CUSTODY_QUARANTINED");
      if (current.phase !== "stopped") return current;
      // Conservatively refuse all native singleton artifacts; never ask Chromium to replace them.
      if (nativeLockPresent(store.directory))
        throw new ProfileOwnerError("BROWSER_NATIVE_LOCK_RETAINED");
      const next: OwnerRecord = {
        ...current,
        phase: "starting",
        generation: randomUUID(),
        serverKey: randomBytes(32).toString("hex"),
        exit: null,
        reason: null,
      };
      store.endpoint(next); // Validate endpoint before claiming or launching.
      claimed = true;
      return next;
    });
    if (!claimed) {
      const discovery = discoveryFor(store, record);
      store.close();
      return { kind: "existing", discovery, lastKnownPhase: record.phase };
    }
    owner = new PersistentProfileOwner(options, store, record.generation);
    await owner.launch();
    return { kind: "owner", owner };
  } catch (error) {
    if (owner !== null) {
      let stopped = false;
      try {
        stopped = owner.status().phase === "stopped";
      } catch {
        /* Retain resources on failed state observation. */
      }
      if (!stopped)
        throw new ProfileOwnerStartError(
          error instanceof PersistentLaunchError ? error.code : "BROWSER_OWNER_START_UNCONFIRMED",
          owner
        );
    }
    store.close();
    throw error;
  }
}
function discoveryFor(store: ProfileOwnerStore, record: OwnerRecord): OwnerDiscovery {
  return Object.freeze({
    generation: record.generation,
    endpoint: store.endpoint(record),
    serverKey: record.serverKey,
  });
}

/** Host-only custody object. Do not expose its methods or Playwright handles as worker RPC. */
export class PersistentProfileOwner {
  readonly targets: OwnerTargetRegistry;
  private resources: PersistentBrowserResources | null = null;
  private browser: GuardedPersistentBrowser | null = null;
  private stopping: Promise<PersistentExitEvidence> | null = null;
  private closed = false;
  private launchStarted = false;
  private unexpectedExit = false;
  private stopRequested = false;
  private versionMismatch = false;
  private readonly settings: PersistentLaunchSettings;
  private readonly identity: ProfileIdentity;
  private readonly boundary: BrowserContextBoundary;
  private readonly authority: object;
  constructor(
    options: ProfileOwnerOptions,
    private readonly store: ProfileOwnerStore,
    readonly generation: string
  ) {
    this.targets = options.targets ?? new OwnerTargetRegistry(options.settings.timeout);
    this.targets.bind(this, options.boundary);
    this.identity = Object.freeze({
      ...options.identity,
      role: Object.freeze({ ...options.identity.role }),
    });
    this.boundary = options.boundary;
    this.authority = options.authority;
    this.settings = Object.freeze({
      ...options.settings,
      ...(options.settings.proxy === undefined
        ? {}
        : { proxy: Object.freeze({ ...options.settings.proxy }) }),
    });
  }
  private record(): OwnerRecord {
    if (this.closed) throw new ProfileOwnerError("BROWSER_OWNER_STOPPED");
    const record = this.store.read();
    if (record.generation !== this.generation)
      throw new ProfileOwnerError("BROWSER_OWNER_GENERATION_STALE");
    return record;
  }
  private change(operation: (record: OwnerRecord) => OwnerRecord): OwnerRecord {
    return this.store.update((record) => {
      if (record.generation !== this.generation)
        throw new ProfileOwnerError("BROWSER_OWNER_GENERATION_STALE");
      return operation(record);
    });
  }
  private observe(child: ChildProcess): void {
    child.once("exit", () => {
      if (this.stopRequested || this.closed) return;
      this.unexpectedExit = true; // Latch even if the metadata write fails.
      try {
        this.change((record) => ({
          ...record,
          phase: "quarantined",
          reason: "BROWSER_UNEXPECTED_EXIT",
        }));
      } catch {
        /* Durable non-stopped fence already prevents relaunch. */
      }
    });
  }
  /** Internal start seam; callers use startOrReconnectProfileOwner(). */
  async launch(): Promise<void> {
    const context = contextFor({
      identity: this.identity,
      boundary: this.boundary,
      authority: this.authority,
    });
    if (this.launchStarted || this.record().phase !== "starting")
      throw new ProfileOwnerError("BROWSER_OWNER_ALREADY_STARTED");
    this.launchStarted = true;
    try {
      const previous = this.record().browserVersion;
      const browser = await launchGuardedPersistentContext(
        {
          directory: this.store.directory,
          policy: context.policy.policy,
          settings: this.settings,
          ...(previous === null ? {} : { previousBrowserVersion: previous }),
        },
        { onProcessOwned: (child) => this.observe(child) }
      );
      this.resources = browser;
      this.browser = browser;
      // Persist the actual returned version for THIS pinned dev/inode before reporting readiness.
      this.change((record) => {
        // This transaction must not resurrect a quarantined generation, including an
        // exit observed while the successful launcher result was still in flight.
        if (
          record.phase !== "starting" ||
          this.unexpectedExit ||
          this.stopRequested ||
          browser.process.exitCode !== null ||
          browser.process.signalCode !== null ||
          !browser.context.browser()?.isConnected()
        )
          throw new ProfileOwnerError("BROWSER_OWNER_NOT_READY");
        return { ...record, phase: "ready", browserVersion: browser.browserVersion };
      });
    } catch (error) {
      if (error instanceof PersistentLaunchError) {
        this.resources = error.resources;
        this.versionMismatch = error.code === "BROWSER_LAUNCHED_VERSION_MISMATCH";
        this.change((record) => ({
          ...record,
          phase:
            !this.versionMismatch &&
            !this.unexpectedExit &&
            (error.termination === "not-started" || error.termination === "exited")
              ? "stopped"
              : "quarantined",
          // A mismatching binary has opened this directory. Earlier evidence is no
          // longer a supported/current version claim, even when cleanup succeeded.
          browserVersion: this.versionMismatch ? null : record.browserVersion,
          exit: error.exit,
          reason: error.code,
        }));
        throw error;
      }
      // A database failure AFTER launch is ambiguous: never release custody or lose the handle.
      try {
        this.change((record) => ({
          ...record,
          phase: "quarantined",
          reason: this.unexpectedExit
            ? "BROWSER_UNEXPECTED_EXIT"
            : "BROWSER_OWNER_START_UNCONFIRMED",
        }));
      } catch {
        /* Starting/ready record remains fenced. */
      }
      throw new ProfileOwnerError("BROWSER_OWNER_START_UNCONFIRMED");
    }
  }
  discovery(): OwnerDiscovery {
    return discoveryFor(this.store, this.record());
  }
  status(): ProfileOwnerStatus {
    const record = this.record();
    return Object.freeze({
      generation: record.generation,
      phase: record.phase,
      browserPid: this.resources?.process?.pid ?? null,
      browserVersion: record.browserVersion,
      exit: record.exit,
      reason: record.reason,
    });
  }
  /** Revalidate actual opaque host authority on every caller decision, including transport grants. */
  admit(authority: unknown): TrustedBrowserContext {
    const record = this.record();
    const context = this.boundary.context(authority);
    if (!matches(this.identity, context)) throw new ProfileOwnerError("BROWSER_PROFILE_FOREIGN");
    compatible(record, context);
    this.assertTargetCustody();
    return context;
  }
  /** Host cleanup/pop-up custody only. Does not grant a caller any browser operation. */
  assertTargetCustody(): void {
    const record = this.record();
    if (
      this.stopRequested ||
      this.unexpectedExit ||
      record.phase !== "ready" ||
      this.browser === null ||
      this.browser.process.exitCode !== null ||
      this.browser.process.signalCode !== null ||
      !this.browser.context.browser()?.isConnected()
    )
      throw new ProfileOwnerError("BROWSER_OWNER_NOT_READY");
  }
  /** Borrowed by trusted host composition only; target/dispatch adapters must enforce further grants. */
  browserFor(authority: unknown): GuardedPersistentBrowser {
    this.admit(authority);
    if (this.browser === null) throw new ProfileOwnerError("BROWSER_OWNER_NOT_READY");
    return this.browser;
  }
  /** Borrowed only by the host registry for already-owned popup guard setup. */
  targetBrowser(): GuardedPersistentBrowser {
    this.assertTargetCustody();
    if (this.browser === null) throw new ProfileOwnerError("BROWSER_OWNER_NOT_READY");
    return this.browser;
  }
  /** Browser-wide operator/host stop, NEVER a worker detach/shutdown hook. */
  stop(): Promise<PersistentExitEvidence> {
    if (this.stopping !== null) return this.stopping;
    if (this.resources === null)
      return Promise.reject(new ProfileOwnerError("BROWSER_TERMINATION_UNOBSERVED"));
    const resources = this.resources;
    this.stopRequested = true; // Close admission even if all metadata writes fail.
    // Defer backend entry until the in-memory stopping fence is installed, including synchronous throws.
    this.stopping = Promise.resolve().then(async () => {
      let metadataFailed = false;
      try {
        this.change((record) => ({ ...record, phase: "stopping" }));
      } catch {
        metadataFailed = true;
      }
      try {
        const exit = await resources.close(); // Explicit stop never depends on metadata availability.
        if (metadataFailed) throw new ProfileOwnerError("BROWSER_TERMINATION_UNCONFIRMED");
        this.change((record) => ({
          ...record,
          phase: this.versionMismatch ? "quarantined" : "stopped",
          browserVersion: this.versionMismatch ? null : record.browserVersion,
          exit,
          reason: this.versionMismatch ? "BROWSER_LAUNCHED_VERSION_MISMATCH" : null,
        }));
        this.browser?.guards.clear();
        if (this.versionMismatch) {
          // Explicit exit+metadata reconciliation permits disposing local handles,
          // but NEVER clears the incompatible-directory fence.
          this.resources = null;
          this.browser = null;
        }
        return exit;
      } catch {
        try {
          this.change((record) => ({
            ...record,
            phase: "quarantined",
            reason: this.versionMismatch
              ? "BROWSER_LAUNCHED_VERSION_MISMATCH"
              : "BROWSER_TERMINATION_UNCONFIRMED",
          }));
        } catch {
          /* Non-stopped record still fences launch. */
        }
        this.stopping = null;
        throw new ProfileOwnerError("BROWSER_TERMINATION_UNCONFIRMED");
      }
    });
    return this.stopping;
  }
  /** Close metadata only when no resources remain (unobserved launch or reconciled mismatch); never clear quarantine. */
  disposeBlocked(): void {
    if (this.closed) return;
    if (this.resources !== null || this.record().phase !== "quarantined")
      throw new ProfileOwnerError("BROWSER_CUSTODY_RETAINED");
    this.store.close();
    this.closed = true;
  }
  /** Only release local metadata after stop; no directory, native lock or profile deletion. */
  disposeStopped(): void {
    if (this.closed) return;
    if (this.record().phase !== "stopped") throw new ProfileOwnerError("BROWSER_CUSTODY_RETAINED");
    this.store.close();
    this.closed = true;
  }
}
