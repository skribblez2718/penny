import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { describe, it, expect, vi } from "vitest";
import { existsSync, readFileSync, writeFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { BrowserOwnerManagement } from "../../owner-management.js";
import { provisionOwnerProfile } from "../../profile-owner.js";
import { browserOwnerProfileBinding, type BrowserOwnerHostConfig } from "../../owner-host.js";
import { ProfileOwnerStore } from "../../owner-state.js";
import { prepareBrowserOwnerDispatch } from "../../../../../apps/orchestration/dist/browser-owner-client.js";
import {
  BrowserCaller,
  runWithBrowserCaller,
  currentBrowserCaller,
} from "../../../../../apps/orchestration/dist/browser-caller.js";
import {
  BROWSER_CORE_TOOLS,
  BROWSER_TOOL_GROUPS,
  BROWSER_LOADER_TOOL,
} from "../../tool-loading.js";
import {
  provisionAdmissionFixture,
  admissionFixtureTools,
} from "../helpers/owner-admission-fixture.js";
import { persistentFixture, fixtureWithin } from "../helpers/persistent-fixture.js";
import { spawnPrimarySdk } from "../helpers/primary-sdk-driver.js";

function content(value: unknown): string {
  if (
    typeof value !== "object" ||
    value === null ||
    !("content" in value) ||
    !Array.isArray(value.content)
  )
    throw new Error(`Native callback failed: ${JSON.stringify(value)}`);
  return value.content
    .map((item: unknown) => {
      if (
        typeof item !== "object" ||
        item === null ||
        !("text" in item) ||
        typeof item.text !== "string"
      )
        throw new Error("Missing native callback text");
      return item.text;
    })
    .join("\n");
}
function parsed(value: unknown): unknown {
  return JSON.parse(content(value));
}
function pid(value: unknown): number {
  if (
    typeof value !== "object" ||
    value === null ||
    !("body" in value) ||
    typeof value.body !== "object" ||
    value.body === null ||
    !("browserPid" in value.body) ||
    typeof value.body.browserPid !== "number"
  )
    throw new Error("Missing independent live browser PID");
  return value.body.browserPid;
}
function activeTarget(value: unknown): string {
  const data = parsed(value);
  if (
    typeof data !== "object" ||
    data === null ||
    !("activePageId" in data) ||
    typeof data.activePageId !== "string"
  )
    throw new Error("Missing owned initial target");
  return data.activePageId;
}
function deliveryPath(value: unknown): string {
  const data = parsed(value);
  if (
    typeof data !== "object" ||
    data === null ||
    !("filePath" in data) ||
    typeof data.filePath !== "string"
  )
    throw new Error("Missing delivered output");
  return data.filePath;
}
function latch(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {
    throw new Error("Latch was not initialized");
  };
  const promise = new Promise<void>((release) => {
    resolve = release;
  });
  return { promise, resolve };
}
function configure(config: BrowserOwnerHostConfig): void {
  writeFileSync(
    join(config.catalogCwd, ".env"),
    [
      `BROWSER_EXECUTABLE_PATH=${config.config.browserPath}`,
      `BROWSER_HEADLESS=${config.config.headless}`,
      `BROWSER_TIMEOUT=${config.config.timeout}`,
      `BROWSER_NETWORK_ALLOWLIST=${config.config.networkAllowlist.join(",")}`,
      `BROWSER_ENABLE_VISION=${config.config.enableVision}`,
      `BROWSER_ENABLE_DEVTOOLS=${config.config.enableDevtools}`,
      `BROWSER_ENABLE_NETWORK=${config.config.enableNetwork}`,
      `BROWSER_ENABLE_STORAGE=${config.config.enableStorage}`,
      `BROWSER_ALLOW_UNSAFE=${config.config.allowUnsafe}`,
      `BROWSER_IGNORE_HTTPS_ERRORS=${config.config.ignoreHTTPSErrors}`,
      `BROWSER_DOWNLOAD_DIR=${config.config.downloadDir}`,
      `BROWSER_OUTPUT_DIR=${config.config.outputDir}`,
    ].join("\n")
  );
}
const browserDescribe = isBrowserTestEnabled(process.env) ? describe : describe.skip;
browserDescribe("PRIMARY native Pi SDK vertical slice (no model network)", () => {
  it("survives complete launching caller death, reconnects durable auth at the same browser PID, stages exact grants, retires only owned targets, delivers/cleans real PNG/PDF, and recovers operator stop", async () => {
    await persistentFixture(async (f) => {
      const config = provisionAdmissionFixture(f, "primary");
      config.primaryTools = [
        ...BROWSER_CORE_TOOLS,
        ...Object.values(BROWSER_TOOL_GROUPS).flat(),
        BROWSER_LOADER_TOOL,
      ];
      configure(config);
      using management = new BrowserOwnerManagement(config.stateRoot, "provision");
      management.provision("primary", config, config.catalogCwd);
      // Same-role explicit application test is separately provisioned, never ordinary browsing.
      const testConfig = {
        ...config,
        identity: {
          ...config.identity,
          purpose: "application-test" as const,
          profileId: "explicit-test",
        },
      };
      provisionOwnerProfile(
        { stateRoot: config.stateRoot, identity: testConfig.identity },
        browserOwnerProfileBinding(testConfig)
      );
      management.provision("test", testConfig, config.catalogCwd);
      const first = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
      const sibling = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
      let replacement: ReturnType<typeof spawnPrimarySdk> | null = null;
      let started = false;
      try {
        await fixtureWithin(first.ready, "first native SDK readiness");
        expect(await first.call({ command: "start", binding: "primary" })).toEqual({
          started: true,
        });
        started = true;
        expect(await first.call({ command: "start", binding: "test" })).toEqual({ started: true });
        const browserPid = pid(await management.status("primary"));
        await first.call({ command: "bind", binding: "primary", testBinding: "test" });
        const initial = await first.call({ command: "active" });
        expect(JSON.stringify(initial)).not.toContain("browser_evaluate");
        expect(JSON.stringify(initial)).not.toContain("browser_pdf");
        // First native registered callback is navigate, NOT a model-visible new_page.
        expect(
          content(
            await first.call({
              command: "execute",
              operation: "browser_navigate",
              params: { url: `${f.origin}/login` },
            })
          )
        ).toContain("synthetic-login");
        const firstTarget = activeTarget(
          await first.call({ command: "execute", operation: "browser_list_tabs" })
        );
        await first.call({
          command: "execute",
          operation: BROWSER_LOADER_TOOL,
          params: { groups: ["diagnose"] },
        });
        expect(
          activeTarget(await first.call({ command: "execute", operation: "browser_list_tabs" }))
        ).toBe(firstTarget);
        expect(
          content(
            await first.call({
              command: "execute",
              operation: "browser_evaluate",
              params: { expression: "async () => (await fetch('/auth')).status" },
            })
          )
        ).toContain("200");
        await sibling.ready;
        await sibling.call({ command: "bind", binding: "primary" });
        await sibling.call({
          command: "execute",
          operation: "browser_navigate",
          params: { url: `${f.origin}/auth` },
        });
        const siblingTarget = activeTarget(
          await sibling.call({ command: "execute", operation: "browser_list_tabs" })
        );
        expect(siblingTarget).not.toBe(firstTarget);
        const killedCallerOutput = deliveryPath(
          await first.call({ command: "execute", operation: "browser_screenshot" })
        );
        expect(existsSync(killedCallerOutput)).toBe(true);
        await first.dispose(true); // SIGKILL exact original launching Pi SDK process; no object survives.
        await vi.waitFor(() => expect(existsSync(killedCallerOutput)).toBe(false), {
          timeout: 5000,
        });
        using recovered = new BrowserOwnerManagement(config.stateRoot);
        expect(pid(await recovered.status("primary"))).toBe(browserPid);
        expect(
          content(await sibling.call({ command: "execute", operation: "browser_get_current_url" }))
        ).toContain("/auth");
        replacement = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
        await replacement.ready;
        await replacement.call({ command: "bind", binding: "primary", testBinding: "test" });
        expect(
          content(await replacement.call({ command: "execute", operation: "browser_snapshot" }))
        ).toContain("nodeCount");
        await replacement.call({
          command: "execute",
          operation: "browser_navigate",
          params: { url: `${f.origin}/auth` },
        });
        await replacement.call({
          command: "execute",
          operation: BROWSER_LOADER_TOOL,
          params: { groups: ["diagnose", "files"] },
        });
        expect(
          content(
            await replacement.call({
              command: "execute",
              operation: "browser_evaluate",
              params: { expression: "async () => (await fetch('/auth')).status" },
            })
          )
        ).toContain("200");
        expect(
          JSON.stringify(
            await replacement.call({
              command: "execute",
              operation: "browser_switch_tab",
              params: { pageId: siblingTarget },
            })
          )
        ).toContain("BROWSER_TARGET_DENIED");
        expect(
          JSON.stringify(
            await replacement.call({
              command: "execute",
              operation: "browser_switch_tab",
              params: { pageId: firstTarget },
            })
          )
        ).toContain("BROWSER_TARGET_DENIED");
        const own = activeTarget(
          await replacement.call({ command: "execute", operation: "browser_list_tabs" })
        );
        const screenshot = deliveryPath(
          await replacement.call({ command: "execute", operation: "browser_screenshot" })
        );
        const pdf = deliveryPath(
          await replacement.call({ command: "execute", operation: "browser_pdf" })
        );
        expect(readFileSync(screenshot).subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
        expect(readFileSync(pdf).subarray(0, 5).toString()).toBe("%PDF-");
        expect(lstatSync(pdf).mode & 0o777).toBe(0o600);
        expect(readdirSync(f.root)).not.toContain("unused-output");
        const active = config.primaryTools.filter((name) => name !== "browser_evaluate");
        await replacement.call({ command: "select", tools: active });
        // SDK removes the callback; other callbacks still preserve the exact owned target.
        expect(
          JSON.stringify(
            await replacement.call({
              command: "execute",
              operation: "browser_evaluate",
              params: { expression: "fetch('/removed')" },
            })
          )
        ).toContain("not active");
        expect(
          activeTarget(
            await replacement.call({ command: "execute", operation: "browser_list_tabs" })
          )
        ).toBe(own);
        await replacement.call({ command: "reload" });
        expect(existsSync(screenshot)).toBe(false);
        expect(existsSync(pdf)).toBe(false);
        expect(pid(await recovered.status("primary"))).toBe(browserPid);
        expect(
          activeTarget(await sibling.call({ command: "execute", operation: "browser_list_tabs" }))
        ).toBe(siblingTarget);
        // Proper abort closes only the replacement attachment, not the host or sibling.
        await replacement.call({
          command: "execute",
          operation: "browser_navigate",
          params: { url: `${f.origin}/auth` },
        });
        await replacement.call({
          command: "execute",
          operation: BROWSER_LOADER_TOOL,
          params: { groups: ["diagnose"] },
        });
        const held = replacement.call({
          command: "execute",
          operation: "browser_evaluate",
          action: "abort-owned",
          params: {
            expression:
              "async () => { await fetch('/held-primary'); await new Promise(resolve => setTimeout(resolve, 10000)); }",
          },
        });
        await f.waitForHit("allowed:/held-primary");
        await replacement.call({ command: "abort", action: "abort-owned" });
        expect(JSON.stringify(await held)).toMatch(
          /BROWSER_EXECUTION_CANCELLED|BROWSER_TOOL_REPORTED_ERROR/u
        );
        expect(
          activeTarget(await sibling.call({ command: "execute", operation: "browser_list_tabs" }))
        ).toBe(siblingTarget);
        await replacement.call({ command: "reload" });
        // Explicit clean/default application checks do not share ordinary auth.
        await replacement.call({ command: "mode", action: "check" });
        await replacement.call({
          command: "execute",
          operation: "browser_navigate",
          params: { url: `${f.origin}/auth` },
        });
        await replacement.call({
          command: "execute",
          operation: BROWSER_LOADER_TOOL,
          params: { groups: ["diagnose"] },
        });
        expect(
          content(
            await replacement.call({
              command: "execute",
              operation: "browser_evaluate",
              params: { expression: "async () => (await fetch('/auth')).status" },
            })
          )
        ).toContain("401");
        await replacement.call({ command: "mode", action: "test" });
        await replacement.call({
          command: "execute",
          operation: "browser_navigate",
          params: { url: `${f.origin}/login` },
        });
        await replacement.call({ command: "mode", action: "disposable" });
        await replacement.call({
          command: "execute",
          operation: "browser_navigate",
          params: { url: `${f.origin}/auth` },
        });
        expect(
          content(
            await replacement.call({
              command: "execute",
              operation: "browser_evaluate",
              params: { expression: "async () => (await fetch('/auth')).status" },
            })
          )
        ).toContain("401");
        await replacement.call({ command: "mode", action: "test" });
        await replacement.call({
          command: "execute",
          operation: "browser_navigate",
          params: { url: `${f.origin}/auth` },
        });
        expect(
          content(
            await replacement.call({
              command: "execute",
              operation: "browser_evaluate",
              params: { expression: "async () => (await fetch('/auth')).status" },
            })
          )
        ).toContain("200");
        expect(pid(await recovered.status("primary"))).toBe(browserPid);
        expect(await replacement.call({ command: "shutdown" })).toEqual({
          shutdown: true,
          modelCalls: 0,
        });
        expect(
          activeTarget(await sibling.call({ command: "execute", operation: "browser_list_tabs" }))
        ).toBe(siblingTarget);
        await sibling.call({ command: "execute", operation: "browser_close" });
        expect(pid(await recovered.status("primary"))).toBe(browserPid);
        await recovered.stop("primary");
        started = false;
        await recovered.stop("test");
        using profile = new ProfileOwnerStore({
          stateRoot: config.stateRoot,
          identity: config.identity,
        });
        expect(profile.read().phase).toBe("stopped");
        expect(profile.read().exit).not.toBeNull();
        expect(existsSync(profile.directory)).toBe(true);
      } finally {
        await Promise.all([first.dispose(), sibling.dispose(), replacement?.dispose()]);
        if (started) {
          await management.reconcile("primary");
          await management.stop("primary");
          await management.stop("test");
        }
      }
    });
  }, 120000);

  it("bootstraps first native navigation without browser_new_page in the selected active grant", async () => {
    await persistentFixture(async (f) => {
      const config = provisionAdmissionFixture(f, "primary");
      config.primaryTools = [...BROWSER_CORE_TOOLS, BROWSER_LOADER_TOOL];
      configure(config);
      using management = new BrowserOwnerManagement(config.stateRoot, "provision");
      management.provision("primary", config, config.catalogCwd);
      const sdk = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
      let started = false;
      try {
        await sdk.ready;
        await sdk.call({ command: "start", binding: "primary" });
        started = true;
        await sdk.call({ command: "bind", binding: "primary" });
        // No callback/attachment exists yet: resolveCaller is lazy. Remove new_page
        // BEFORE the initial owned blank target is created, not merely before navigation.
        const selected = config.primaryTools.filter((name) => name !== "browser_new_page");
        expect(await sdk.call({ command: "select", tools: selected })).toEqual({
          active: selected,
        });
        expect(
          content(
            await sdk.call({
              command: "execute",
              operation: "browser_navigate",
              params: { url: `${f.origin}/first-without-new-page` },
            })
          )
        ).toContain("synthetic");
        const tabs = parsed(await sdk.call({ command: "execute", operation: "browser_list_tabs" }));
        if (
          typeof tabs !== "object" ||
          tabs === null ||
          !("tabs" in tabs) ||
          !Array.isArray(tabs.tabs)
        )
          throw new Error("Missing real tab list");
        expect(tabs.tabs).toHaveLength(1);
        expect(JSON.stringify(await sdk.call({ command: "active" }))).not.toContain(
          "browser_new_page"
        );
        expect(
          JSON.stringify(await sdk.call({ command: "execute", operation: "browser_new_page" }))
        ).toContain("not active");
      } finally {
        await sdk.dispose();
        if (started) {
          await management.reconcile("primary");
          await management.stop("primary");
        }
      }
    });
  }, 60000);

  it("discards a real held admission after the native SDK removes its tool, and refuses the raw old ticket", async () => {
    await persistentFixture(async (f) => {
      const config = provisionAdmissionFixture(f, "primary");
      config.primaryTools = [...BROWSER_CORE_TOOLS, BROWSER_LOADER_TOOL];
      configure(config);
      using management = new BrowserOwnerManagement(config.stateRoot, "provision");
      management.provision("primary", config, config.catalogCwd);
      const sdk = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
      let started = false;
      try {
        await sdk.ready;
        await sdk.call({ command: "start", binding: "primary" });
        started = true;
        await sdk.call({ command: "bind", binding: "primary" });
        await sdk.call({ command: "select", tools: config.primaryTools });
        const target = activeTarget(
          await sdk.call({ command: "execute", operation: "browser_list_tabs" })
        );
        const before = pid(await management.status("primary"));
        await sdk.call({ command: "hold-admission" });
        const params = { url: `${f.origin}/removed-during-admission` };
        const pending = sdk.call({ command: "execute", operation: "browser_navigate", params });
        try {
          expect(await sdk.call({ command: "admission-held" })).toEqual({ admitted: true });
          await sdk.call({
            command: "select",
            tools: config.primaryTools.filter((name) => name !== "browser_navigate"),
          });
        } finally {
          await sdk.call({ command: "release-admission" });
        }
        expect(await pending).toMatchObject({
          code: "BROWSER_OPERATION_DENIED",
          outcome: "known-not-applied",
          cleanup: "confirmed",
        });
        // No intervening callback/refresh: the exact old correlation must already be unusable.
        expect(await sdk.call({ command: "raw-ticket", params })).toMatchObject({
          code: "BROWSER_PRIMARY_ACTION_NOT_ADMITTED",
          outcome: "known-not-applied",
        });
        expect(f.hits.filter((hit) => hit === "allowed:/removed-during-admission")).toHaveLength(0);
        expect(
          activeTarget(await sdk.call({ command: "execute", operation: "browser_list_tabs" }))
        ).toBe(target);
        expect(pid(await management.status("primary"))).toBe(before);
      } finally {
        await sdk.dispose();
        if (started) {
          await management.reconcile("primary");
          await management.stop("primary");
        }
      }
    });
  }, 60000);

  it("keeps default disposable usable and refuses explicit persistent without configured admission, never navigating a fresh fallback", async () => {
    await persistentFixture(async (f) => {
      const config = provisionAdmissionFixture(f, "primary");
      configure(config);
      const sdk = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
      try {
        await sdk.ready;
        await sdk.call({ command: "bind" });
        expect(
          content(
            await sdk.call({
              command: "execute",
              operation: "browser_navigate",
              params: { url: `${f.origin}/legacy` },
            })
          )
        ).toContain("synthetic");
        await sdk.call({ command: "mode", action: "persistent" });
        expect(sdk.diagnostics()).toContain("BROWSER_PRIMARY_NOT_CONFIGURED");
        expect(
          JSON.stringify(
            await sdk.call({
              command: "execute",
              operation: "browser_navigate",
              params: { url: `${f.origin}/no-fallback` },
            })
          )
        ).toContain("BROWSER_PRIMARY_NOT_CONFIGURED");
        expect(f.hits).not.toContain("allowed:/no-fallback");
        expect(await sdk.call({ command: "shutdown" })).toEqual({ shutdown: true, modelCalls: 0 });
      } finally {
        await sdk.dispose();
      }
    });
  }, 60000);

  it("keeps pending caller context across awaits, rejects forged activation, unselected primary private RPC, foreign refresh and revoked credentials", async () => {
    await persistentFixture(async (f) => {
      const config = provisionAdmissionFixture(f, "primary");
      using management = new BrowserOwnerManagement(config.stateRoot, "provision");
      management.provision("primary", config, config.catalogCwd);
      const sdk = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
      let started = false;
      try {
        await sdk.ready;
        expect(await sdk.call({ command: "start", binding: "primary" })).toEqual({ started: true });
        started = true;
        const controller = await management.connect("primary");
        try {
          const prepared = await prepareBrowserOwnerDispatch(controller, {
            caller: "primary",
            callerId: "private",
            invocationId: "private-invocation",
            role: { kind: "primary" },
            tools: admissionFixtureTools,
            selection: { purpose: "browsing" },
            browserPolicy: null,
          });
          const caller = BrowserCaller.pending(
            prepared,
            admissionFixtureTools,
            config.output,
            "primary"
          );
          await runWithBrowserCaller(caller, async () => {
            await Promise.resolve();
            expect(currentBrowserCaller()).toBe(caller);
            await expect(
              caller.execute("browser_navigate", { url: `${f.origin}/pending` })
            ).rejects.toThrow("BROWSER_CALLER_CONTEXT_NOT_ACTIVE");
          });
          await expect(caller.activate(["browser_navigate"])).rejects.toThrow(
            "BROWSER_DISPATCH_ACTIVATION_DENIED"
          );
          await caller.activate(admissionFixtureTools);
          await caller.execute(
            "browser_navigate",
            { url: `${f.origin}/owned` },
            undefined,
            () => admissionFixtureTools
          );
          await caller.refreshPrimary(["browser_navigate"]);
          await expect(
            caller.execute(
              "browser_evaluate",
              { expression: "fetch('/unselected')" },
              undefined,
              () => ["browser_navigate"]
            )
          ).rejects.toThrow("BROWSER_OPERATION_DENIED");
          await prepared.revoke();
          await expect(
            caller.execute(
              "browser_navigate",
              { url: `${f.origin}/revoked` },
              undefined,
              () => admissionFixtureTools
            )
          ).rejects.toThrow("BROWSER_DISPATCH_DENIED");
          expect(f.hits).not.toContain("allowed:/pending");
          expect(f.hits).not.toContain("allowed:/unselected");
          expect(f.hits).not.toContain("allowed:/revoked");
          const raw = await prepareBrowserOwnerDispatch(controller, {
            caller: "primary",
            callerId: "raw",
            invocationId: "raw-invocation",
            role: { kind: "primary" },
            tools: admissionFixtureTools,
            selection: { purpose: "browsing" },
            browserPolicy: null,
          });
          await raw.activate(admissionFixtureTools);
          const worker = await raw.connect();
          try {
            expect((await worker.execute("browser_new_page", null, {})).code).toBe(
              "BROWSER_PRIMARY_ACTION_NOT_ADMITTED"
            );
          } finally {
            worker.close();
            await raw.revoke();
          }
          const closed = caller.close();
          expect(caller.close()).toBe(closed);
          await closed;
          expect(caller.toJSON()).toEqual({ boundary: "private-browser-caller", phase: "retired" });

          const raced = await prepareBrowserOwnerDispatch(controller, {
            caller: "primary",
            callerId: "activation-race",
            invocationId: "activation-race-invocation",
            role: { kind: "primary" },
            tools: admissionFixtureTools,
            selection: { purpose: "browsing" },
            browserPolicy: null,
          });
          const statusEntered = latch();
          const releaseStatus = latch();
          const connect = raced.connect.bind(raced);
          vi.spyOn(raced, "connect").mockImplementation(async () => {
            const client = await connect();
            const request = client.request.bind(client);
            vi.spyOn(client, "request").mockImplementation(async (operation, id) => {
              const reply = await request(operation, id);
              if (operation.command === "status") {
                statusEntered.resolve();
                await releaseStatus.promise; // delay a real reply, never synthesize success
              }
              return reply;
            });
            return client;
          });
          const retiring = BrowserCaller.pending(
            raced,
            admissionFixtureTools,
            config.output,
            "primary"
          );
          const activation = retiring.activate(admissionFixtureTools);
          const refused = expect(activation).rejects.toThrow("BROWSER_DISPATCH_REVOKED");
          try {
            await fixtureWithin(statusEntered.promise, "activation status reply");
            await retiring.close();
          } finally {
            releaseStatus.resolve();
          }
          await refused;
          expect(retiring.toJSON()).toEqual({
            boundary: "private-browser-caller",
            phase: "retired",
          });
          await expect(
            retiring.execute(
              "browser_navigate",
              { url: `${f.origin}/retired` },
              undefined,
              () => admissionFixtureTools
            )
          ).rejects.toThrow("BROWSER_CALLER_CONTEXT_NOT_ACTIVE");
          expect(f.hits).not.toContain("allowed:/retired");
        } finally {
          controller.close();
        }
      } finally {
        await sdk.dispose();
        if (started) {
          await management.reconcile("primary");
          await management.stop("primary");
        }
      }
    });
  }, 60000);
});
