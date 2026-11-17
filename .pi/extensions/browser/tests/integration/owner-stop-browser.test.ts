import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { ownedBrowserProcess } from "../../browser.js";
import type { ChildProcess } from "node:child_process";
import {
  PersistentLaunchError,
  launchGuardedPersistentContext,
  type GuardedPersistentBrowser,
} from "../../persistent-launch.js";
import { ProfileOwnerStore } from "../../owner-state.js";
import {
  ProfileOwnerStartError,
  provisionOwnerProfile,
  startOrReconnectProfileOwner,
  type PersistentProfileOwner,
} from "../../profile-owner.js";
import { persistentFixture, fixtureWithin } from "../helpers/persistent-fixture.js";
import { ownerHostFixture } from "../helpers/owner-host-fixture.js";
vi.mock("../../persistent-launch.js", async (original) => {
  const actual = await original<typeof import("../../persistent-launch.js")>();
  return { ...actual, launchGuardedPersistentContext: vi.fn() };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
const enabled = isBrowserTestEnabled(process.env);
describe.skipIf(!enabled)("owner unknown-exit reconciliation with real Chromium", () => {
  it.each(["before-stop", "final-state"] as const)(
    "explicit stop closes the retained child despite %s metadata failure; only explicit reconciliation releases the fence",
    async (failure) => {
      await persistentFixture(async (f) => {
        const host = ownerHostFixture(join(f.root, "state"), f.settings);
        provisionOwnerProfile(host.options, {
          policySignature: "unrestricted",
          settingsId: "synthetic-settings-v1",
        });
        const actual = await vi.importActual<typeof import("../../persistent-launch.js")>(
          "../../persistent-launch.js"
        );
        let live: GuardedPersistentBrowser | null = null;
        const close = vi.fn(async () => {
          if (live === null) throw new Error("Missing actual browser");
          return live.close();
        });
        vi.mocked(launchGuardedPersistentContext).mockImplementationOnce(async (input, hooks) => {
          const browser = await actual.launchGuardedPersistentContext(input, hooks);
          live = browser;
          return { ...browser, close };
        });
        const result = await startOrReconnectProfileOwner(host.options);
        if (result.kind !== "owner" || live === null) throw new Error("Missing owner");
        const owner = result.owner;
        const browser = owner.browserFor(host.options.authority);
        using store = new ProfileOwnerStore(host.options);
        const update = ProfileOwnerStore.prototype.update;
        const fault = vi.spyOn(ProfileOwnerStore.prototype, "update").mockImplementation(function (
          this: ProfileOwnerStore,
          operation
        ) {
          if (failure === "before-stop") throw new Error("Synthetic write unavailable");
          return update.call(this, (record) => {
            const next = operation(record);
            if (next.phase === "stopped") throw new Error("Synthetic final write unavailable");
            return next;
          });
        });
        try {
          await expect(owner.stop()).rejects.toThrow("BROWSER_TERMINATION_UNCONFIRMED");
          expect(close).toHaveBeenCalledTimes(1);
          expect(browser.process.exitCode !== null || browser.process.signalCode !== null).toBe(
            true
          );
          expect(browser.context.browser()?.isConnected()).toBe(false);
          expect(store.read().phase).toBe(failure === "before-stop" ? "ready" : "quarantined");
          expect(store.read().exit).toBeNull();
          expect(() => owner.browserFor(host.options.authority)).toThrow("BROWSER_OWNER_NOT_READY");
          expect(() => owner.disposeStopped()).toThrow("BROWSER_CUSTODY_RETAINED");
          fault.mockRestore();
          if (failure === "before-stop") {
            const reconnect = await startOrReconnectProfileOwner(host.options);
            expect(reconnect.kind).toBe("existing");
          } else
            await expect(startOrReconnectProfileOwner(host.options)).rejects.toThrow(
              "BROWSER_TERMINATION_UNCONFIRMED"
            );
          expect(launchGuardedPersistentContext).toHaveBeenCalledTimes(1);
          const exit = await owner.stop();
          expect(close).toHaveBeenCalledTimes(2);
          expect(exit.pid).toBe(browser.process.pid);
          expect(store.read().phase).toBe("stopped");
          expect(store.read().exit?.pid).toBe(exit.pid);
        } finally {
          fault.mockRestore();
          await owner.stop();
          owner.disposeStopped();
        }
      });
    },
    60000
  );
  it.each(["observed", "quarantine-write-failed", "observer-not-delivered"] as const)(
    "never publishes ready when actual child exit precedes a held successful launch result (%s)",
    async (mode) => {
      await persistentFixture(async (f) => {
        const host = ownerHostFixture(join(f.root, "state"), f.settings);
        provisionOwnerProfile(host.options, {
          policySignature: "unrestricted",
          settingsId: "synthetic-settings-v1",
        });
        const actual = await vi.importActual<typeof import("../../persistent-launch.js")>(
          "../../persistent-launch.js"
        );
        let release = () => {};
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        let deliver: (browser: GuardedPersistentBrowser) => void = () => {};
        const launched = new Promise<GuardedPersistentBrowser>((resolve) => {
          deliver = resolve;
        });
        const phases: string[] = [];
        const update = ProfileOwnerStore.prototype.update;
        let failQuarantine = mode === "quarantine-write-failed";
        const writes = vi.spyOn(ProfileOwnerStore.prototype, "update").mockImplementation(function (
          this: ProfileOwnerStore,
          operation
        ) {
          return update.call(this, (record) => {
            const next = operation(record);
            if (failQuarantine && next.phase === "quarantined")
              throw new Error("Synthetic quarantine write failure");
            phases.push(next.phase);
            return next;
          });
        });
        vi.mocked(launchGuardedPersistentContext).mockImplementationOnce(async (input, hooks) => {
          const browser = await actual.launchGuardedPersistentContext(
            input,
            mode === "observer-not-delivered" ? {} : hooks
          );
          deliver(browser);
          await gate; // A successful launch continuation is deterministically held in flight.
          return browser;
        });
        const starting = startOrReconnectProfileOwner(host.options).then(
          (result) => ({ result }),
          (error: unknown) => ({ error })
        );
        let owner: PersistentProfileOwner | null = null;
        let browser: GuardedPersistentBrowser | null = null;
        try {
          browser = await fixtureWithin(launched, "held successful browser launch");
          using store = new ProfileOwnerStore(host.options);
          expect(store.read().phase).toBe("starting");
          await browser.close(); // Real exit and disconnect, not just emitting a fake exit event.
          expect(browser.process.exitCode !== null || browser.process.signalCode !== null).toBe(
            true
          );
          expect(browser.context.browser()?.isConnected()).toBe(false);
          expect(store.read().phase).toBe(mode === "observed" ? "quarantined" : "starting");
          failQuarantine = false;
          release();
          const settled = await starting;
          const error = "error" in settled ? settled.error : null;
          if (error instanceof ProfileOwnerStartError) owner = error.owner;
          expect(error).toBeInstanceOf(ProfileOwnerStartError);
          if (owner === null) throw new Error("Expected retained startup custody");
          expect(phases).not.toContain("ready");
          expect(owner.status().phase).toBe("quarantined");
          expect(owner.status().browserVersion).toBeNull();
          expect(() => owner?.browserFor(host.options.authority)).toThrow(
            "BROWSER_OWNER_NOT_READY"
          );
          await expect(startOrReconnectProfileOwner(host.options)).rejects.toThrow();
          expect(launchGuardedPersistentContext).toHaveBeenCalledTimes(1);
        } finally {
          failQuarantine = false;
          release();
          const settled = await starting;
          if ("error" in settled && settled.error instanceof ProfileOwnerStartError)
            owner = settled.error.owner;
          else if ("result" in settled && settled.result.kind === "owner")
            owner = settled.result.owner;
          writes.mockRestore();
          if (owner !== null) {
            await owner.stop();
            owner.disposeStopped();
          }
          if (browser !== null) await browser.close();
        }
      });
    },
    60000
  );
  it.each(["exited", "unconfirmed"] as const)(
    "rejects a mismatching launched version despite a qualified wrapper probe (%s cleanup), invalidates prior evidence and fences restart after reconciliation",
    async (cleanup) => {
      await persistentFixture(async (f) => {
        const host = ownerHostFixture(join(f.root, "state"), f.settings);
        provisionOwnerProfile(host.options, {
          policySignature: "unrestricted",
          settingsId: "synthetic-settings-v1",
        });
        const actual = await vi.importActual<typeof import("../../persistent-launch.js")>(
          "../../persistent-launch.js"
        );
        vi.mocked(launchGuardedPersistentContext).mockImplementation(
          actual.launchGuardedPersistentContext
        );
        const first = await startOrReconnectProfileOwner(host.options);
        if (first.kind !== "owner") throw new Error("Missing baseline owner");
        const baseline = first.owner.browserFor(host.options.authority);
        expect(baseline.browserVersion).toBe(baseline.context.browser()?.version());
        await first.owner.stop();
        first.owner.disposeStopped();
        using store = new ProfileOwnerStore(host.options);
        expect(store.read().browserVersion).toBe("148.0.7778.96");
        const artifact = join(store.directory, "synthetic-retained-before-version-mismatch");
        writeFileSync(artifact, "preserve");
        const sdkLaunch = chromium.launchPersistentContext.bind(chromium);
        let child: ChildProcess | null = null;
        let observed: string | null = null;
        const cleanupFaults: Array<() => void> = [];
        const fault = vi
          .spyOn(chromium, "launchPersistentContext")
          .mockImplementationOnce(async (directory, options) => {
            const context = await sdkLaunch(directory, options);
            const browser = context.browser();
            if (browser === null) throw new Error("Missing real launched browser");
            child = ownedBrowserProcess(browser);
            observed = browser.version();
            // Fault ONLY the launched-browser report, not the separate executable --version probe.
            vi.spyOn(browser, "version").mockReturnValue("149.0.0.0");
            if (cleanup === "unconfirmed") {
              const close = vi
                .spyOn(context, "close")
                .mockRejectedValue(new Error("Synthetic missing close"));
              const signal = vi.spyOn(retainedChild(), "kill").mockReturnValue(false);
              cleanupFaults.push(
                () => close.mockRestore(),
                () => signal.mockRestore()
              );
            }
            return context;
          });
        let owner: PersistentProfileOwner | null = null;
        try {
          const error: unknown = await startOrReconnectProfileOwner(host.options).catch(
            (cause: unknown) => cause
          );
          if (error instanceof ProfileOwnerStartError) owner = error.owner;
          expect(error).toBeInstanceOf(ProfileOwnerStartError);
          if (owner === null) throw new Error("Missing retained mismatch owner");
          expect(error instanceof ProfileOwnerStartError && error.code).toBe(
            "BROWSER_LAUNCHED_VERSION_MISMATCH"
          );
          expect(observed).toBe("148.0.7778.96");
          expect(store.read().browserVersion).toBeNull();
          expect(store.read().phase).toBe("quarantined");
          expect(owner.status().browserPid).toBe(retainedChild().pid);
          expect(retainedChild().exitCode !== null || retainedChild().signalCode !== null).toBe(
            cleanup === "exited"
          );
          expect(store.read().exit === null).toBe(cleanup === "unconfirmed");
          expect(readFileSync(artifact, "utf8")).toBe("preserve");
          for (const restore of cleanupFaults.splice(0)) restore();
          await owner.stop();
          expect(retainedChild().exitCode !== null || retainedChild().signalCode !== null).toBe(
            true
          );
          expect(store.read().phase).toBe("quarantined");
          expect(store.read().reason).toBe("BROWSER_LAUNCHED_VERSION_MISMATCH");
          expect(store.read().exit?.pid).toBe(retainedChild().pid);
          expect(store.read().browserVersion).toBeNull();
          await expect(startOrReconnectProfileOwner(host.options)).rejects.toThrow(
            "BROWSER_LAUNCHED_VERSION_MISMATCH"
          );
          expect(launchGuardedPersistentContext).toHaveBeenCalledTimes(2);
        } finally {
          fault.mockRestore();
          for (const restore of cleanupFaults.splice(0)) restore();
          if (owner !== null) {
            await owner.stop();
            owner.disposeBlocked();
          }
        }
        function retainedChild(): ChildProcess {
          if (child === null) throw new Error("Missing exact real mismatch child");
          return child;
        }
      });
    },
    60000
  );

  it.each(["stop", "startup"] as const)(
    "retains live resources after unconfirmed %s and only releases on actual exit",
    async (failure) => {
      await persistentFixture(async (f) => {
        const host = ownerHostFixture(join(f.root, "state"), f.settings);
        provisionOwnerProfile(host.options, {
          policySignature: "unrestricted",
          settingsId: "synthetic-settings-v1",
        });
        const actual = await vi.importActual<typeof import("../../persistent-launch.js")>(
          "../../persistent-launch.js"
        );
        let live: GuardedPersistentBrowser | null = null;
        let owner: PersistentProfileOwner | null = null;
        let failClose = true;
        vi.mocked(launchGuardedPersistentContext).mockImplementationOnce(async (input, hooks) => {
          const browser = await actual.launchGuardedPersistentContext(input, hooks);
          live = browser;
          const resources: GuardedPersistentBrowser = {
            ...browser,
            async close() {
              if (failClose)
                throw new PersistentLaunchError("SYNTHETIC_MISSING_EXIT", "unconfirmed", resources);
              return browser.close();
            },
          };
          if (failure === "startup")
            throw new PersistentLaunchError("SYNTHETIC_MISSING_EXIT", "unconfirmed", resources);
          return resources;
        });
        try {
          try {
            const result = await startOrReconnectProfileOwner(host.options);
            if (result.kind !== "owner") throw new Error("Missing real owner");
            owner = result.owner;
          } catch (error) {
            if (!(error instanceof ProfileOwnerStartError)) throw error;
            owner = error.owner;
          }
          if (owner === null) throw new Error("Missing retained owner");
          await expect(owner.stop()).rejects.toThrow("BROWSER_TERMINATION_UNCONFIRMED");
          using store = new ProfileOwnerStore(host.options);
          expect(store.read().phase).toBe("quarantined");
          expect(store.read().exit).toBeNull();
          const browser = retainedBrowser();
          expect(browser.process.exitCode).toBeNull();
          expect(browser.process.signalCode).toBeNull();
          expect(browser.context.browser()?.isConnected()).toBe(true);
          expect(() => owner?.disposeStopped()).toThrow("BROWSER_CUSTODY_RETAINED");
          await expect(startOrReconnectProfileOwner(host.options)).rejects.toThrow(
            "BROWSER_TERMINATION_UNCONFIRMED"
          );
          expect(launchGuardedPersistentContext).toHaveBeenCalledTimes(1);
          failClose = false;
          const exit = await owner.stop();
          expect(exit.pid).toBe(browser.process.pid);
          expect(store.read().phase).toBe("stopped");
          expect(store.read().exit?.pid).toBe(exit.pid);
          expect(browser.context.browser()?.isConnected()).toBe(false);
          owner.disposeStopped();
          owner = null;
        } finally {
          failClose = false;
          if (owner !== null) {
            await owner.stop();
            owner.disposeStopped();
          }
          if (live !== null) await retainedBrowser().close();
        }
        function retainedBrowser(): GuardedPersistentBrowser {
          if (live === null) throw new Error("Missing live Chromium fixture");
          return live;
        }
      });
    },
    60000
  );
});
