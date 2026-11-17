import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { chromium } from "playwright";
import { BrowserRequestGuards } from "../../browser-guards.js";
import { ownedBrowserProcess } from "../../browser.js";
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync, unlinkSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { launchGuardedPersistentContext, PersistentLaunchError } from "../../persistent-launch.js";
import { preparePersistentLaunch } from "../../persistent-launch-compat.js";
import {
  composeNetworkPolicies,
  parseConfiguredNetworkPolicy,
  unrestrictedNetworkPolicy,
} from "../../network-policy.js";
import { persistentFixture, fixtureWithin } from "../helpers/persistent-fixture.js";

const browserDescribe = isBrowserTestEnabled(process.env) ? describe : describe.skip;
function tree(directory: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory()
        ? Object.entries(tree(path)).map(([key, hash]) => [`${entry.name}/${key}`, hash])
        : [[entry.name, createHash("sha256").update(readFileSync(path)).digest("hex")]];
    })
  );
}
browserDescribe("guarded persistent launch component (owned loopback fixtures only)", () => {
  it("starts with owned custody and a guarded blank target; retains synthetic auth/site preference across restart and respects logout", async () => {
    await persistentFixture(async (f) => {
      const owned: ChildProcess[] = [];
      const lease = await f.launch(parseConfiguredNetworkPolicy([new URL(f.origin).host]));
      owned.push(lease.process);
      expect(lease.process.pid).toBeGreaterThan(0);
      expect(lease.initialPage.url()).toBe("about:blank");
      expect(f.hits).toEqual([]);
      expect(lease.context.pages()).toEqual([lease.initialPage]);
      for (const operation of [
        "page-request-routing",
        "proxy-mutation",
        "proxy-reachability-check",
        "unsafe-code",
        "raw-browser-access",
      ] as const)
        expect(() => lease.assertOperationAllowed(operation)).toThrowError(
          `Restricted browser policy refuses ${operation}`
        );
      await lease.initialPage.goto(`${f.origin}/login`);
      await lease.initialPage.evaluate(() =>
        localStorage.setItem("sitePreference", "synthetic-dark")
      );
      expect((await lease.initialPage.goto(`${f.origin}/auth`))?.status()).toBe(200);
      const exit = await lease.close();
      expect(exit.exitCode !== null || exit.signalCode !== null).toBe(true);
      expect(await lease.close()).toEqual(exit);
      f.hits.length = 0;
      const restarted = await f.launch(parseConfiguredNetworkPolicy([new URL(f.origin).host]));
      owned.push(restarted.process);
      expect(f.hits).toEqual([]);
      expect(restarted.process.pid).not.toBe(owned[0].pid);
      expect((await restarted.initialPage.goto(`${f.origin}/auth`))?.status()).toBe(200);
      expect(
        await restarted.initialPage.evaluate(() => localStorage.getItem("sitePreference"))
      ).toBe("synthetic-dark");
      await restarted.initialPage.goto(`${f.origin}/logout`);
      await restarted.close();
      const loggedOut = await f.launch(parseConfiguredNetworkPolicy([new URL(f.origin).host]));
      expect((await loggedOut.initialPage.goto(`${f.origin}/auth`))?.status()).toBe(401);
      await loggedOut.close();
      expect(owned.every((child) => child.exitCode !== null || child.signalCode !== null)).toBe(
        true
      );
    });
  });
  it("preserves the SDK-selected default headless binary, persisted auth, and deny-all before page activity", async () => {
    await persistentFixture(async (f) => {
      const plan = await preparePersistentLaunch(f.profile, {
        headless: true,
        timeout: f.settings.timeout,
      });
      const first = await f.launch(unrestrictedNetworkPolicy(), { browserPath: undefined });
      expect(first.process.spawnfile).toBe(plan.executablePath);
      expect(first.browserVersion).toBe(first.context.browser()?.version());
      expect(first.browserVersion).toBe(plan.probedBrowserVersion);
      await first.initialPage.goto(`${f.origin}/login`);
      await first.close();
      f.hits.length = 0;
      const denied = composeNetworkPolicies(
        parseConfiguredNetworkPolicy([new URL(f.origin).host]),
        parseConfiguredNetworkPolicy([new URL(f.forbiddenOrigin).host])
      );
      expect(denied.mode).toBe("deny-all");
      const second = await f.launch(denied, { browserPath: undefined });
      expect(f.hits).toEqual([]);
      expect(second.context.pages()).toEqual([second.initialPage]);
      expect(
        (await second.context.cookies(f.origin)).some(
          (cookie) => cookie.name === "syntheticSession"
        )
      ).toBe(true);
      await expect(second.initialPage.goto(`${f.origin}/default-denied`)).rejects.toThrow();
      expect(f.hits).toEqual([]);
      await second.close();
    });
  });
  it("denies HTTP, WebSocket and worker sinks under an empty effective intersection before any covered request", async () => {
    await persistentFixture(async (f) => {
      const policy = composeNetworkPolicies(
        parseConfiguredNetworkPolicy([new URL(f.origin).host]),
        parseConfiguredNetworkPolicy([new URL(f.forbiddenOrigin).host])
      );
      expect(policy.mode).toBe("deny-all");
      const lease = await f.launch(policy);
      const status = await fixtureWithin(
        lease.initialPage.evaluate(async (origin) => {
          const constructors = [
            typeof globalThis.Worker,
            typeof globalThis.SharedWorker,
            typeof globalThis.WebTransport,
            typeof globalThis.RTCPeerConnection,
          ];
          await fetch(origin + "/denied-http").catch(() => {});
          await new Promise<void>((resolve) => {
            const ws = new WebSocket(origin.replace("http:", "ws:") + "/denied-ws");
            ws.onclose = () => resolve();
            ws.onerror = () => resolve();
          });
          return constructors;
        }, f.forbiddenOrigin),
        "deny-all HTTP/WebSocket"
      );
      expect(status).toEqual(["undefined", "undefined", "undefined", "undefined"]);
      await expect(
        lease.initialPage.goto(`${f.forbiddenOrigin}/denied-document`)
      ).rejects.toThrow();
      expect(f.hits).toEqual([]);
      await lease.close();
    });
  });
  it("characterizes real retained-session no-page startup before changing admission", async () => {
    await persistentFixture(async (f) => {
      await f.seed({ restore: true });
      const plan = await preparePersistentLaunch(f.profile, {
        headless: true,
        executablePath: f.settings.browserPath,
        timeout: 5000,
      });
      const context = await chromium.launchPersistentContext(f.profile, {
        executablePath: f.settings.browserPath,
        headless: true,
        timeout: 5000,
        ignoreDefaultArgs: true,
        args: plan.args,
        serviceWorkers: "block",
        acceptDownloads: false,
      });
      const child = ownedBrowserProcess(context.browser());
      if (child === null) throw new Error("Missing probe child custody");
      try {
        expect(context.pages()).toHaveLength(0);
        expect(f.hits).toEqual([]);
        const guards = new BrowserRequestGuards(
          parseConfiguredNetworkPolicy([new URL(f.origin).host]),
          5000,
          "recovery-probe"
        );
        await guards.install(context);
        const page = await context.newPage();
        await guards.guardPage(page);
        await guards.verifyRuntime(page);
        expect(context.pages()).toEqual([page]);
        expect(page.url()).toBe("about:blank");
        await page.goto(`${f.origin}/probe-complete`, { timeout: 5000 });
        expect(f.hits.filter((hit) => hit.startsWith("forbidden:"))).toEqual([]);
      } finally {
        try {
          await fixtureWithin(context.close(), "probe close");
        } finally {
          if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
          if (child.exitCode === null && child.signalCode === null)
            await fixtureWithin(
              new Promise<void>((resolve) => child.once("exit", () => resolve())),
              "probe child exit"
            );
        }
        expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
      }
    });
  });
  it.each([false, true])(
    "recovers real retained-page state (synthetic crash marker=%s) with guards before activity and retains artifacts",
    async (crashMarker) => {
      await persistentFixture(async (f) => {
        await f.seed({ restore: true });
        const before = tree(f.profile);
        const preferences = join(f.profile, "Default", "Preferences");
        if (crashMarker) {
          const data: unknown = JSON.parse(readFileSync(preferences, "utf8"));
          if (typeof data !== "object" || data === null || Array.isArray(data))
            throw new Error("Invalid seed preferences");
          writeFileSync(
            preferences,
            JSON.stringify({ ...data, profile: { exit_type: "Crashed", exited_cleanly: false } })
          );
        }
        const artifact = join(f.profile, "synthetic-existing-artifact");
        writeFileSync(artifact, "preserve-existing-artifact");
        const recovered = await f.launch(parseConfiguredNetworkPolicy([new URL(f.origin).host]));
        expect(f.hits).toEqual([]);
        expect(recovered.context.pages()).toEqual([recovered.initialPage]);
        await recovered.initialPage.goto(`${f.origin}/recovered-progress`);
        expect(f.hits.filter((hit) => hit.startsWith("forbidden:"))).toEqual([]);
        expect(Object.keys(before).some((key) => key.startsWith("Default/Sessions/"))).toBe(true);
        await recovered.close();
        expect(readFileSync(preferences, "utf8").includes('"restore_on_startup":1')).toBe(true);
        expect(readFileSync(artifact, "utf8")).toBe("preserve-existing-artifact");
        expect(
          Object.keys(tree(f.profile)).some((key) => key.startsWith("Default/Sessions/"))
        ).toBe(true);
      });
    }
  );
  it("recovers compatible actual owned-browser crash state and retains prior auth and preferences", async () => {
    await persistentFixture(async (f) => {
      await f.seed();
      const crashing = await f.launch();
      const exit = fixtureWithin(
        new Promise<void>((resolve) => crashing.process.once("exit", () => resolve())),
        "owned crash exit"
      );
      expect(crashing.process.kill("SIGKILL")).toBe(true);
      await exit;
      expect((await crashing.close()).signalCode).toBe("SIGKILL");
      // A real kill can precede Chromium's deferred preference flush. The child exit,
      // not a guessed on-disk crash marker, establishes this interruption.
      expect(crashing.process.signalCode).toBe("SIGKILL");
      f.hits.length = 0;
      const recovered = await f.launch(parseConfiguredNetworkPolicy([new URL(f.origin).host]));
      expect(f.hits).toEqual([]);
      expect((await recovered.initialPage.goto(`${f.origin}/auth`))?.status()).toBe(200);
      expect(
        await recovered.initialPage.evaluate(() => localStorage.getItem("sitePreference"))
      ).toBe("synthetic-dark");
      await recovered.close();
    });
  });
  it("demonstrates why the installed registration-only worker block cannot contain an already stored worker", async () => {
    await persistentFixture(async (f) => {
      await f.seed({ worker: true });
      const plan = await preparePersistentLaunch(f.profile, {
        headless: true,
        executablePath: f.settings.browserPath,
        timeout: 5000,
      });
      const context = await chromium.launchPersistentContext(f.profile, {
        executablePath: f.settings.browserPath,
        headless: true,
        timeout: 5000,
        ignoreDefaultArgs: true,
        args: plan.args,
        serviceWorkers: "block",
        acceptDownloads: false,
      });
      const child = ownedBrowserProcess(context.browser());
      if (child === null) throw new Error("Missing probe child custody");
      try {
        expect(context.pages()).toHaveLength(0);
        expect(f.hits).toEqual([]);
        const guards = new BrowserRequestGuards(
          parseConfiguredNetworkPolicy([new URL(f.origin).host]),
          5000,
          "worker-probe"
        );
        await guards.install(context);
        const page = await context.newPage();
        await guards.guardPage(page);
        await guards.verifyRuntime(page);
        guards.markReady(page);
        await page.goto(`${f.origin}/worker-probe`, { timeout: 5000 });
        await f.waitForHit("forbidden:/worker-escape");
        expect(f.hits).toContain("forbidden:/worker-escape");
      } finally {
        try {
          await fixtureWithin(context.close(), "worker probe close");
        } finally {
          if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
          if (child.exitCode === null && child.signalCode === null)
            await fixtureWithin(
              new Promise<void>((resolve) => child.once("exit", () => resolve())),
              "worker probe child exit"
            );
        }
        expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
      }
    });
  });
  it("retains functional stored workers unrestricted across restart; refuses only incompatible restricted use before launch", async () => {
    await persistentFixture(async (f) => {
      await f.seed({ worker: true });
      const before = tree(f.profile);
      expect(Object.keys(before).some((key) => key.startsWith("Default/Service Worker/"))).toBe(
        true
      );
      const versions = readFileSync(f.versionCalls, "utf8");
      await expect(
        f.launch(parseConfiguredNetworkPolicy([new URL(f.origin).host]))
      ).rejects.toMatchObject({
        code: "BROWSER_STORED_WORKER_UNSUPPORTED",
        termination: "not-started",
      });
      expect(tree(f.profile)).toEqual(before);
      expect(readFileSync(f.versionCalls, "utf8")).toBe(versions);
      expect(f.hits).toEqual([]);
      const recovered = await f.launch();
      expect(recovered.initialPage.url()).toBe("about:blank");
      expect(f.hits).toEqual([]);
      await recovered.initialPage.goto(`${f.origin}/worker-probe`);
      await fixtureWithin(
        recovered.initialPage.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          if (registration?.active === null || registration?.active === undefined)
            throw new Error("Stored worker missing");
          await navigator.serviceWorker.ready;
        }),
        "recovered worker ready"
      );
      // Observe completion of the worker's cross-origin fetch, proving the preserved worker runs.
      await f.waitForHit("forbidden:/worker-escape");
      expect((await recovered.initialPage.goto(`${f.origin}/auth`))?.status()).toBe(200);
      await recovered.close();
    });
  });
  it("genuinely forwards through the configured authenticated proxy, preserves bypass, and never falls back on proxy failure", async () => {
    await persistentFixture(async (f) => {
      const proxy = {
        server: f.proxyOrigin.replace("http://", ""),
        username: "synthetic-user",
        password: "synthetic-password",
      };
      const lease = await f.launch(unrestrictedNetworkPolicy(), { proxy });
      expect((await lease.initialPage.goto(`${f.origin}/through-proxy`))?.status()).toBe(200);
      expect(f.proxyHits).toContain(`${f.origin}/through-proxy`);
      expect(f.hits).toContain("allowed:/through-proxy");
      await lease.close();
      f.proxyHits.length = 0;
      f.hits.length = 0;
      const bypassed = await f.launch(unrestrictedNetworkPolicy(), {
        proxy: { ...proxy, bypass: "127.0.0.1" },
      });
      await bypassed.initialPage.goto(`${f.origin}/bypassed`);
      expect(f.proxyHits).not.toContain(`${f.origin}/bypassed`);
      expect(f.hits).toContain("allowed:/bypassed");
      await bypassed.close();
      f.hits.length = 0;
      const denied = await f.launch(unrestrictedNetworkPolicy(), {
        proxy: { server: f.proxyOrigin, username: "wrong-synthetic", password: "wrong-synthetic" },
      });
      await expect(denied.initialPage.goto(`${f.origin}/bad-proxy-auth`)).rejects.toThrow();
      expect(f.proxyHits).toContain(`${f.origin}/bad-proxy-auth`);
      expect(f.hits).not.toContain("allowed:/bad-proxy-auth");
      await denied.close();
    });
  });
  it.each([false, true])(
    "preserves TLS verification and explicit HTTPS-error opt-in (restricted=%s)",
    async (restricted) => {
      await persistentFixture(async (f) => {
        const policy = restricted
          ? parseConfiguredNetworkPolicy([new URL(f.httpsOrigin).host])
          : unrestrictedNetworkPolicy();
        const strict = await f.launch(policy);
        await expect(strict.initialPage.goto(`${f.httpsOrigin}/strict`)).rejects.toThrow(
          "ERR_CERT_AUTHORITY_INVALID"
        );
        expect(f.hits).not.toContain("tls:/strict");
        await strict.close();
        const opted = await f.launch(policy, { ignoreHTTPSErrors: true });
        expect((await opted.initialPage.goto(`${f.httpsOrigin}/opted`))?.status()).toBe(200);
        expect(f.hits).toContain("tls:/opted");
        await opted.close();
      });
    }
  );
  it("uses current vendor defaults for headed/headless and bundled selection; accepts the configured compatible binary", async () => {
    await persistentFixture(async (f) => {
      const headed = await preparePersistentLaunch(f.profile, {
        headless: false,
        executablePath: f.settings.browserPath,
        timeout: 5000,
      });
      const headless = await preparePersistentLaunch(f.profile, { headless: true, timeout: 5000 });
      expect(headed.args).not.toContain("--headless");
      expect(headless.args).toContain("--headless");
      expect(headless.executablePath).toContain("headless");
      for (const plan of [headed, headless]) {
        expect(plan.args).toContain("--no-startup-window");
        expect(plan.args).not.toContain("about:blank");
        expect(plan.args).toContain("--remote-debugging-pipe");
      }
      const lease = await f.launch();
      expect(lease.process.spawnargs[0]).toBe(f.settings.browserPath);
      expect(lease.browserVersion).toBe(lease.context.browser()?.version());
      expect(lease.browserVersion).toBe(headed.probedBrowserVersion);
      expect(lease.process.spawnargs.slice(1)).toEqual(
        (
          await preparePersistentLaunch(f.profile, {
            headless: true,
            executablePath: f.settings.browserPath,
            timeout: 5000,
          })
        ).args
      );
      await lease.close();
    });
  });
  it("preserves configured headed startup/recovery with the installed compatible binary", async () => {
    await persistentFixture(async (f) => {
      await f.seed({ restore: true });
      const lease = await f.launch(parseConfiguredNetworkPolicy([new URL(f.origin).host]), {
        headless: false,
        browserPath: relative(process.cwd(), f.settings.browserPath ?? ""),
      });
      expect(lease.process.spawnargs).not.toContain("--headless");
      expect(lease.initialPage.url()).toBe("about:blank");
      expect(lease.context.pages()).toEqual([lease.initialPage]);
      expect(f.hits).toEqual([]);
      expect((await lease.initialPage.goto(`${f.origin}/headed`))?.status()).toBe(200);
      expect(f.hits.filter((hit) => hit.startsWith("forbidden:"))).toEqual([]);
      await lease.close();
    });
  });
  it("refuses existing unknown-version state before any executable call and preserves bytes", async () => {
    await persistentFixture(async (f) => {
      await f.seed();
      unlinkSync(join(f.profile, "Last Version"));
      const before = tree(f.profile);
      const versions = readFileSync(f.versionCalls, "utf8");
      await expect(
        launchGuardedPersistentContext({
          directory: f.profile,
          settings: f.settings,
          policy: unrestrictedNetworkPolicy(),
        })
      ).rejects.toMatchObject({
        code: "BROWSER_PROFILE_VERSION_UNKNOWN",
        termination: "not-started",
      });
      expect(tree(f.profile)).toEqual(before);
      expect(readFileSync(f.versionCalls, "utf8")).toBe(versions);
      expect(f.hits).toEqual([]);
      // The same exact directory can recover using its host-retained successful version,
      // just as the SDK headless shell requires without a browser-written Last Version.
      const recovered = await f.launch();
      expect((await recovered.initialPage.goto(`${f.origin}/auth`))?.status()).toBe(200);
      await recovered.close();
    });
  });
  it("fails closed on incompatible executable identity without creating browser state", async () => {
    await persistentFixture(async (f) => {
      const binary = join(f.root, "incompatible-browser");
      writeFileSync(binary, "#!/bin/sh\nprintf 'Chromium 999.0.0.0\\n'\n", { mode: 0o700 });
      const before = tree(f.profile);
      await expect(
        f.launch(unrestrictedNetworkPolicy(), { browserPath: binary })
      ).rejects.toMatchObject({
        code: "BROWSER_PERSISTENT_LAUNCH_INCOMPATIBLE",
        termination: "not-started",
      });
      expect(tree(f.profile)).toEqual(before);
      expect(f.hits).toEqual([]);
    });
  });
  it("does not steal a live Chromium lock or signal its existing child on a competing launch", async () => {
    await persistentFixture(async (f) => {
      const first = await f.launch();
      const kill = vi.spyOn(first.process, "kill");
      try {
        await expect(f.launch()).rejects.toMatchObject({
          code: "BROWSER_PERSISTENT_LAUNCH_FAILED",
          termination: "sdk-unobserved",
        });
        expect(kill).not.toHaveBeenCalled();
        expect(first.process.exitCode).toBe(null);
        expect(first.process.signalCode).toBe(null);
        expect((await first.initialPage.goto(`${f.origin}/live-lock-survivor`))?.status()).toBe(
          200
        );
      } finally {
        kill.mockRestore();
      }
      await first.close();
    });
  });
  it("closes its actual child on policy setup failure, returns an exit receipt, preserves state and can restart", async () => {
    await persistentFixture(async (f) => {
      const children: ChildProcess[] = [];
      await expect(
        launchGuardedPersistentContext(
          {
            directory: f.profile,
            settings: f.settings,
            policy: parseConfiguredNetworkPolicy([new URL(f.origin).host]),
          },
          {
            onProcessOwned(child) {
              children.push(child);
            },
            beforeRestrictedPolicySetup() {
              throw new Error("synthetic-sensitive-payload");
            },
          }
        )
      ).rejects.toMatchObject({
        code: "BROWSER_POLICY_SETUP_FAILED",
        termination: "exited",
        resources: null,
        exit: { exitCode: 0 },
      });
      expect(children).toHaveLength(1);
      expect(children[0].exitCode !== null || children[0].signalCode !== null).toBe(true);
      expect(f.hits).toEqual([]);
      const restarted = await f.launch();
      await restarted.close();
    });
  });
  it("force-terminates only its stopped owned child and reports actual exit, not just an attempted signal", async () => {
    await persistentFixture(async (f) => {
      const lease = await f.launch();
      expect(lease.process.kill("SIGSTOP")).toBe(true);
      const exit = await lease.close();
      expect(exit.signalCode).toBe("SIGKILL");
      expect(lease.process.signalCode).toBe("SIGKILL");
      expect(lease.context.browser()?.isConnected()).toBe(false);
    });
  }, 20000);
  it("retains resources and refuses a cleanup claim when actual exit is missing, then closes after custody-safe recovery", async () => {
    await persistentFixture(async (f) => {
      const lease = await f.launch();
      expect(lease.process.kill("SIGSTOP")).toBe(true);
      // Deliberately fail only this fixture handle's kill method; no installed code changes.
      const signal = vi.spyOn(lease.process, "kill").mockReturnValue(false);
      try {
        const error: unknown = await lease.close().catch((cause: unknown) => cause);
        // Resource handles are identity contracts, not recursively comparable object graphs.
        // Deep matching Playwright's live connection graph can block the test event loop.
        expect(error).toBeInstanceOf(PersistentLaunchError);
        if (!(error instanceof PersistentLaunchError)) throw new Error("Missing cleanup refusal");
        expect(error.code).toBe("BROWSER_PERSISTENT_TERMINATION_UNCONFIRMED");
        expect(error.termination).toBe("unconfirmed");
        expect(error.resources?.process).toBe(lease.process);
        expect(error.resources?.context).toBe(lease.context);
        expect(lease.process.exitCode).toBe(null);
        expect(lease.process.signalCode).toBe(null);
      } finally {
        signal.mockRestore();
        lease.process.kill("SIGCONT");
      }
      const exit = await lease.close();
      expect(exit.exitCode !== null || exit.signalCode !== null).toBe(true);
    });
  }, 25000);
});
