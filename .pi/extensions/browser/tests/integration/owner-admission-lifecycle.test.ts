import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Server } from "node:net";
import { join } from "node:path";
import { BrowserOwnerHost } from "../../owner-host.js";
import { BrowserOwnerHostProcess, BrowserOwnerLaunchError } from "../../owner-host-launcher.js";
import { ProfileOwnerStore } from "../../owner-state.js";
import { BrowserRoleBindings } from "../../owner-provisioning.js";
import {
  launchGuardedPersistentContext,
  type GuardedPersistentBrowser,
} from "../../persistent-launch.js";
import { persistentFixture, fixtureWithin } from "../helpers/persistent-fixture.js";
import {
  provisionAdmissionFixture,
  fixtureNodeLoader,
  admissionChannelPolicy,
} from "../helpers/owner-admission-fixture.js";

vi.mock("../../persistent-launch.js", async (original) => {
  const actual = await original<typeof import("../../persistent-launch.js")>();
  return {
    ...actual,
    launchGuardedPersistentContext: vi.fn(actual.launchGuardedPersistentContext),
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
function latch() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
async function turn() {
  await new Promise<void>((resolve) => setImmediate(resolve));
}
const enabled = isBrowserTestEnabled(process.env);
describe.skipIf(!enabled)("owner host serialized lifecycle with real synthetic Chromium", () => {
  it("stop in the starting turn prevents any later browser acquisition", async () => {
    await persistentFixture(async (f) => {
      const config = provisionAdmissionFixture(f);
      const host = new BrowserOwnerHost(config, "f".repeat(64));
      const profileClose = vi.spyOn(ProfileOwnerStore.prototype, "close");
      const bindingsClose = vi.spyOn(BrowserRoleBindings.prototype, "close");
      const starting = host.start().then(
        () => "ready",
        (error: unknown) => error
      );
      try {
        await host.stop();
        expect(await starting).toMatchObject({ code: "BROWSER_HOST_NOT_READY" });
        expect(launchGuardedPersistentContext).not.toHaveBeenCalled();
        expect(profileClose).toHaveBeenCalledTimes(1);
        expect(bindingsClose).toHaveBeenCalledTimes(1);
        await host.stop();
        expect(profileClose).toHaveBeenCalledTimes(1);
        using store = new ProfileOwnerStore({
          stateRoot: config.stateRoot,
          identity: config.identity,
        });
        expect(store.read().phase).toBe("stopped");
        expect(store.read().exit).toBeNull();
      } finally {
        profileClose.mockRestore();
        bindingsClose.mockRestore();
        await host.stop();
      }
    });
  });
  it.each(["acquisition", "listen"] as const)(
    "fences duplicate start and stop readiness while actual %s acknowledgment is held",
    async (held) => {
      await persistentFixture(async (f) => {
        const config = provisionAdmissionFixture(f);
        const host = new BrowserOwnerHost(config, "d".repeat(64));
        using store = new ProfileOwnerStore({
          stateRoot: config.stateRoot,
          identity: config.identity,
        });
        const gate = latch(),
          entered = latch();
        const actual = await vi.importActual<typeof import("../../persistent-launch.js")>(
          "../../persistent-launch.js"
        );
        let live: GuardedPersistentBrowser | null = null;
        const close = vi.fn(async () => {
          if (live === null) throw new Error("Missing exact acquired browser");
          return live.close();
        });
        vi.mocked(launchGuardedPersistentContext).mockImplementationOnce(async (input, hooks) => {
          const browser = await actual.launchGuardedPersistentContext(input, hooks);
          live = browser;
          if (held === "acquisition") {
            entered.release();
            await gate.promise;
          }
          return { ...browser, close };
        });
        const emit = Server.prototype.emit;
        const listen = vi.spyOn(Server.prototype, "emit").mockImplementation(function (
          this: Server,
          event: string | symbol,
          ...args: unknown[]
        ) {
          if (
            held === "listen" &&
            event === "listening" &&
            this.address() === store.endpoint(store.read())
          ) {
            entered.release();
            void gate.promise.then(() => emit.call(this, event, ...args));
            return true;
          }
          return emit.call(this, event, ...args);
        });
        const profileClose = vi.spyOn(ProfileOwnerStore.prototype, "close");
        const bindingsClose = vi.spyOn(BrowserRoleBindings.prototype, "close");
        const starting = host.start().then(
          () => "ready",
          (error: unknown) => error
        );
        try {
          await expect(host.start()).rejects.toThrow("BROWSER_HOST_ALREADY_STARTED");
          await fixtureWithin(entered.promise, `held ${held}`);
          const endpoint = store.endpoint(store.read());
          let settled = false;
          const stopOperation = host.stop();
          expect(host.stop()).toBe(stopOperation);
          const stopping = stopOperation.then(() => {
            settled = true;
          });
          await turn();
          expect(settled).toBe(false);
          expect(profileClose).not.toHaveBeenCalled();
          expect(bindingsClose).not.toHaveBeenCalled();
          expect(close).not.toHaveBeenCalled();
          expect(() => host.status()).toThrow("BROWSER_HOST_NOT_READY");
          expect(() => host.endpoint()).toThrow("BROWSER_HOST_NOT_READY");
          gate.release();
          expect(await starting).toMatchObject({ code: "BROWSER_HOST_NOT_READY" });
          await fixtureWithin(stopping, "stop after startup settlement");
          expect(close).toHaveBeenCalledTimes(1);
          expect(launchGuardedPersistentContext).toHaveBeenCalledTimes(1);
          expect(profileClose).toHaveBeenCalledTimes(2);
          expect(bindingsClose).toHaveBeenCalledTimes(1);
          const record = store.read();
          expect(record.phase).toBe("stopped");
          expect(record.exit).not.toBeNull();
          expect(existsSync(endpoint)).toBe(false);
          const browser = acquired();
          expect(browser.process.exitCode !== null || browser.process.signalCode !== null).toBe(
            true
          );
          expect(browser.context.browser()?.isConnected()).toBe(false);
          await host.stop();
          expect(close).toHaveBeenCalledTimes(1);
          expect(profileClose).toHaveBeenCalledTimes(2);
          await expect(host.start()).rejects.toThrow("BROWSER_HOST_ALREADY_STARTED");
        } finally {
          gate.release();
          await starting;
          listen.mockRestore();
          profileClose.mockRestore();
          bindingsClose.mockRestore();
          await host.stop();
          if (live !== null) await acquired().close();
        }
        function acquired(): GuardedPersistentBrowser {
          if (live === null) throw new Error("Missing actual Chromium acquisition");
          return live;
        }
      });
    },
    60000
  );

  it("retains exact failed stop custody and open metadata until an explicit retry succeeds", async () => {
    await persistentFixture(async (f) => {
      const config = provisionAdmissionFixture(f);
      const actual = await vi.importActual<typeof import("../../persistent-launch.js")>(
        "../../persistent-launch.js"
      );
      let fail = true;
      const close = vi.fn();
      vi.mocked(launchGuardedPersistentContext).mockImplementationOnce(async (input, hooks) => {
        const browser = await actual.launchGuardedPersistentContext(input, hooks);
        close.mockImplementation(async () => {
          if (fail) throw new Error("Synthetic unresolved close");
          return browser.close();
        });
        return { ...browser, close };
      });
      const host = new BrowserOwnerHost(config, "e".repeat(64));
      await host.start();
      using store = new ProfileOwnerStore({
        stateRoot: config.stateRoot,
        identity: config.identity,
      });
      const profileClose = vi.spyOn(ProfileOwnerStore.prototype, "close");
      const bindingsClose = vi.spyOn(BrowserRoleBindings.prototype, "close");
      try {
        await expect(host.stop()).rejects.toThrow("BROWSER_TERMINATION_UNCONFIRMED");
        expect(store.read().phase).toBe("quarantined");
        expect(store.read().exit).toBeNull();
        expect(profileClose).not.toHaveBeenCalled();
        expect(bindingsClose).not.toHaveBeenCalled();
        expect(() => host.status()).toThrow("BROWSER_HOST_NOT_READY");
        await expect(host.start()).rejects.toThrow("BROWSER_HOST_ALREADY_STARTED");
        fail = false;
        await host.stop();
        expect(store.read().phase).toBe("stopped");
        expect(store.read().exit).not.toBeNull();
        expect(close).toHaveBeenCalledTimes(2);
        await host.stop();
        expect(close).toHaveBeenCalledTimes(2);
        expect(profileClose).toHaveBeenCalledTimes(2);
        expect(bindingsClose).toHaveBeenCalledTimes(1);
      } finally {
        fail = false;
        profileClose.mockRestore();
        bindingsClose.mockRestore();
        await host.stop();
      }
    });
  }, 60000);

  it("stops the exact private host after a launcher timeout during acquisition without a late ready/browser leak", async () => {
    await persistentFixture(async (f) => {
      const config = provisionAdmissionFixture(f);
      const browserPath = config.config.browserPath;
      if (browserPath === undefined) throw new Error("Missing contained fixture executable");
      const entered = join(f.root, "launch-entered"),
        release = join(f.root, "launch-release");
      const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
      // Keep the provisioned settings identity; hold only this disposable fixture wrapper.
      const original = readFileSync(browserPath, "utf8");
      writeFileSync(
        browserPath,
        `#!/bin/sh\nif [ "$1" != "--version" ]; then\n  touch ${quote(entered)}\n  while [ ! -f ${quote(release)} ]; do sleep 0.02; done\nfi\n${original.replace(/^#![^\n]*\n/u, "")}`,
        { mode: 0o700 }
      );
      let host: BrowserOwnerHostProcess | null = null;
      let completed = false;
      const launch = BrowserOwnerHostProcess.launch({
        config,
        bootstrapPolicy: { ...admissionChannelPolicy, requestMs: 5000 },
        nodeExecutable: process.execPath,
        typescriptLoader: fixtureNodeLoader(),
        hostCwd: config.catalogCwd,
        hostEnvironment: {},
      }).then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      );
      try {
        await vi.waitFor(() => expect(existsSync(entered)).toBe(true), { timeout: 5000 });
        const result = await launch;
        if (!("error" in result) || !(result.error instanceof BrowserOwnerLaunchError)) {
          if ("value" in result) host = result.value;
          throw new Error("Expected retained launcher timeout custody");
        }
        host = result.error.host;
        let stopped = false;
        const stopping = host.stop().then(() => {
          stopped = true;
        });
        await turn();
        expect(stopped).toBe(false);
        writeFileSync(release, "release");
        await stopping;
        using store = new ProfileOwnerStore({
          stateRoot: config.stateRoot,
          identity: config.identity,
        });
        const record = store.read();
        expect(record.phase).toBe("stopped");
        expect(record.exit).not.toBeNull();
        expect(record.browserVersion).not.toBeNull();
        expect(existsSync(store.endpoint(record))).toBe(false);
        completed = true;
      } finally {
        writeFileSync(release, "release");
        const result = await launch;
        if (host === null && "error" in result && result.error instanceof BrowserOwnerLaunchError)
          host = result.error.host;
        if (host !== null && !completed) await host.stop();
      }
    });
  }, 60000);
});
