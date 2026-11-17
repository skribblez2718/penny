import { describe, it, expect } from "vitest";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserOwnerManagement } from "../../owner-management.js";
import { BrowserRoleBindings } from "../../owner-provisioning.js";
import { provisionOwnerProfile } from "../../profile-owner.js";
import {
  browserOwnerProfileBinding,
  validateBrowserOwnerHostConfig,
  type BrowserOwnerHostConfig,
} from "../../owner-host.js";
import { ProfileOwnerStore } from "../../owner-state.js";
import { parseBrowserPrimaryBinding } from "../../config.js";

function readFixtureRole(): string {
  return "---\nname: fresh\ndescription: Synthetic fresh role\ntools: browser_navigate\n---\nChanged fixture generation.\n";
}
function fixture(run: (config: BrowserOwnerHostConfig) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "penny-management-unit-"));
  const stateRoot = join(root, "state"),
    catalogCwd = join(root, "catalog");
  mkdirSync(stateRoot, { mode: 0o700 });
  mkdirSync(catalogCwd);
  return (async () => {
    try {
      using roles = new BrowserRoleBindings(
        { stateRoot, catalogCwd, namespace: "fixture", primaryTools: ["browser_navigate"] },
        "provision"
      );
      const binding = roles.provision({ kind: "primary" });
      const config: BrowserOwnerHostConfig = {
        version: 1,
        stateRoot,
        catalogCwd,
        primaryTools: ["browser_navigate"],
        identity: {
          namespace: binding.namespace,
          role: binding.role,
          purpose: "browsing",
          profileId: "browsing",
        },
        config: {
          headless: true,
          timeout: 1000,
          ignoreHTTPSErrors: false,
          networkAllowlist: ["http://127.0.0.1:1"],
          downloadDir: join(root, "download"),
          outputDir: join(root, "output"),
          enableVision: false,
          enableDevtools: false,
          enableNetwork: false,
          enableStorage: false,
          allowUnsafe: false,
        },
        // Explicit synthetic inputs; production deliberately supplies no fixture defaults.
        channel: { maxFrameBytes: 8192, maxNesting: 16, idleMs: 500, requestMs: 2000 },
        execution: { operationMs: 500, maxInputBytes: 1024, maxOutputBytes: 2048 },
        output: { maxFileBytes: 1024, maxRetainedBytes: 2048, chunkBytes: 256 },
        retirementMs: 100,
        maxConnections: 8,
        maxInFlightBytes: 8192,
        maxDispatchBytes: 8192,
        maxCorrelationBytes: 8192,
      };
      provisionOwnerProfile(
        { stateRoot, identity: config.identity },
        browserOwnerProfileBinding(config)
      );
      await run(config);
    } finally {
      rmSync(root, { recursive: true });
    }
  })();
}
describe("explicit PRIMARY management/configuration custody", () => {
  it("accepts only non-secret logical binding IDs, not empty, role/path or malformed selectors", () => {
    expect(parseBrowserPrimaryBinding(undefined)).toBeUndefined();
    expect(parseBrowserPrimaryBinding("own-primary")).toBe("own-primary");
    for (const bad of [
      "",
      "/private/profile",
      "../primary",
      true,
      null,
      { role: "primary" },
      "id with spaces",
    ])
      expect(() => parseBrowserPrimaryBinding(bad)).toThrow("BROWSER_PRIMARY_CONFIG_INVALID");
  });
  it("rediscovers private canonical SQLite settings and credentials without creating state on ordinary access", async () => {
    await fixture(async (config) => {
      expect(() => new BrowserOwnerManagement(config.stateRoot)).toThrow(
        "BROWSER_MANAGEMENT_UNAVAILABLE"
      );
      using provision = new BrowserOwnerManagement(config.stateRoot, "provision");
      provision.provision("primary", config, config.catalogCwd);
      provision.provision("primary", config, config.catalogCwd);
      using recovered = new BrowserOwnerManagement(config.stateRoot);
      expect(recovered.primary("primary", config.catalogCwd, config.config).maximum).toEqual([
        "browser_navigate",
      ]);
      expect(JSON.stringify(recovered)).toBe('{"boundary":"private-browser-management"}');
      expect(statSync(join(config.stateRoot, "browser-hosts.db")).mode & 0o777).toBe(0o600);
      expect(await recovered.status("primary")).toEqual({
        code: "BROWSER_HOST_STOPPED",
        live: false,
      });
      await recovered.stop("primary");
      expect(() => recovered.primary("missing", config.catalogCwd, config.config)).toThrow(
        "BROWSER_MANAGEMENT_UNAVAILABLE"
      );
    });
  });
  it("pins actual source origin, exact settings/policy, profile binding, and refuses rebind or relative launch paths", async () => {
    await fixture(async (config) => {
      using management = new BrowserOwnerManagement(config.stateRoot, "provision");
      management.provision("primary", config, config.catalogCwd);
      expect(() => management.primary("primary", config.stateRoot, config.config)).toThrow(
        "BROWSER_PRIMARY_ADMISSION_DENIED"
      );
      for (const patch of [
        { timeout: 2000 },
        { headless: false },
        { ignoreHTTPSErrors: true },
        { networkAllowlist: [] },
        { outputDir: config.stateRoot },
      ])
        expect(() =>
          management.primary("primary", config.catalogCwd, { ...config.config, ...patch })
        ).toThrow("BROWSER_POLICY_MISMATCH");
      expect(() =>
        management.provision(
          "primary",
          { ...config, primaryTools: [...config.primaryTools, "browser_evaluate"] },
          config.catalogCwd
        )
      ).toThrow("BROWSER_MANAGEMENT_CONFIG_CHANGED");
      expect(() =>
        validateBrowserOwnerHostConfig({
          ...config,
          config: { ...config.config, browserPath: "relative-browser" },
        })
      ).toThrow("BROWSER_HOST_CONFIG_INVALID");
      expect(() =>
        validateBrowserOwnerHostConfig({
          ...config,
          execution: { ...config.execution, operationMs: config.channel.requestMs },
        })
      ).toThrow("BROWSER_HOST_CONFIG_INVALID");
      using profile = new ProfileOwnerStore({
        stateRoot: config.stateRoot,
        identity: config.identity,
      });
      profile.update((state) => ({ ...state, phase: "ready" })); // unknown host death fixture; no process/PID exists to adopt
      await expect(management.connect("primary")).rejects.toThrow(
        "BROWSER_HOST_CUSTODY_UNRESOLVED"
      );
      await expect(
        management.start("primary", {
          bootstrapPolicy: config.channel,
          nodeExecutable: process.execPath,
          typescriptLoader: "unused",
          hostCwd: config.catalogCwd,
          hostEnvironment: {},
        })
      ).rejects.toThrow("BROWSER_HOST_CUSTODY_RETAINED");
      expect(profile.read().phase).toBe("ready");
    });
  });
  it("looks up fresh catalog roles read-only within the PRIMARY namespace/origin, refuses missing/ambiguous/foreign/purpose/tool drift and preserves generation refusal", async () => {
    await fixture(async (config) => {
      using management = new BrowserOwnerManagement(config.stateRoot, "provision");
      management.provision("primary", config, config.catalogCwd);
      const directory = join(config.catalogCwd, ".pi", "agents");
      mkdirSync(directory, { recursive: true });
      const file = join(directory, "fresh.md");
      writeFileSync(
        file,
        "---\nname: fresh\ndescription: Synthetic fresh role\ntools: browser_navigate\n---\nFixture.\n"
      );
      using bindings = new BrowserRoleBindings(
        {
          stateRoot: config.stateRoot,
          namespace: config.identity.namespace,
          catalogCwd: config.catalogCwd,
          primaryTools: config.primaryTools,
        },
        "provision"
      );
      const role = bindings.provision({ kind: "catalog", name: "fresh" }).role;
      const lookup = (
        purpose: "browsing" | "application-test" = "browsing",
        tools = ["browser_navigate"],
        selectedFile = file
      ) =>
        management.catalog(
          "primary",
          config.catalogCwd,
          config.config,
          "fresh",
          tools,
          purpose,
          selectedFile
        );
      expect(() => lookup()).toThrow("BROWSER_ROLE_PROFILE_MISSING");
      const ordinary = { ...config, identity: { ...config.identity, role } };
      provisionOwnerProfile(
        { stateRoot: config.stateRoot, identity: ordinary.identity },
        browserOwnerProfileBinding(ordinary)
      );
      management.provision("fresh", ordinary, config.catalogCwd);
      expect(lookup()).toMatchObject({ id: "fresh", profileId: "browsing" });
      expect(() => lookup("application-test")).toThrow("BROWSER_ROLE_PROFILE_MISSING");
      const test = {
        ...ordinary,
        identity: {
          ...ordinary.identity,
          purpose: "application-test" as const,
          profileId: "own-test",
        },
      };
      provisionOwnerProfile(
        { stateRoot: config.stateRoot, identity: test.identity },
        browserOwnerProfileBinding(test)
      );
      management.provision("fresh-test", test, config.catalogCwd);
      expect(lookup("application-test").id).toBe("fresh-test");
      expect(() => lookup("browsing", ["browser_evaluate"])).toThrow("BROWSER_OPERATION_DENIED");
      const foreignFile = join(config.stateRoot, "foreign.md");
      writeFileSync(foreignFile, readFixtureRole());
      expect(() => lookup("browsing", ["browser_navigate"], foreignFile)).toThrow(
        "BROWSER_PROFILE_FOREIGN"
      );
      management.provision("ambiguous", ordinary, config.catalogCwd);
      expect(() => lookup()).toThrow("BROWSER_ROLE_PROFILE_AMBIGUOUS");
      writeFileSync(file, readFixtureRole());
      expect(() => bindings.lookup({ kind: "catalog", name: "fresh" })).toThrow(
        "BROWSER_MEMBER_GENERATION_CHANGED"
      );
    });
  });
  it("requires PRIMARY ordinary/test pairing to retain the same namespace and binding", async () => {
    await fixture(async (config) => {
      using management = new BrowserOwnerManagement(config.stateRoot, "provision");
      management.provision("primary", config, config.catalogCwd);
      const test = {
        ...config,
        identity: {
          ...config.identity,
          purpose: "application-test" as const,
          profileId: "own-test",
        },
      };
      provisionOwnerProfile(
        { stateRoot: config.stateRoot, identity: test.identity },
        browserOwnerProfileBinding(test)
      );
      management.provision("test", test, config.catalogCwd);
      expect(
        management.primaryTest("primary", "test", config.catalogCwd, config.config).profileId
      ).toBe("own-test");
      expect(() =>
        management.primaryTest("test", "primary", config.catalogCwd, config.config)
      ).toThrow("BROWSER_PROFILE_FOREIGN");
      using foreignBindings = new BrowserRoleBindings(
        {
          stateRoot: config.stateRoot,
          namespace: "foreign",
          catalogCwd: config.catalogCwd,
          primaryTools: config.primaryTools,
        },
        "provision"
      );
      const foreign = {
        ...test,
        identity: {
          ...test.identity,
          namespace: "foreign",
          role: foreignBindings.provision({ kind: "primary" }).role,
        },
      };
      provisionOwnerProfile(
        { stateRoot: config.stateRoot, identity: foreign.identity },
        browserOwnerProfileBinding(foreign)
      );
      management.provision("foreign-test", foreign, config.catalogCwd);
      expect(() =>
        management.primaryTest("primary", "foreign-test", config.catalogCwd, config.config)
      ).toThrow("BROWSER_PROFILE_FOREIGN");
    });
  });
  it("refuses unsafe private-state permissions rather than repairing/adopting them", async () => {
    await fixture(async (config) => {
      using management = new BrowserOwnerManagement(config.stateRoot, "provision");
      management.provision("primary", config, config.catalogCwd);
      const file = join(config.stateRoot, "browser-hosts.db");
      chmodSync(file, 0o644);
      expect(() => new BrowserOwnerManagement(config.stateRoot)).toThrow(
        "BROWSER_MANAGEMENT_UNAVAILABLE"
      );
      expect(() => management.primary("primary", config.catalogCwd, config.config)).toThrow(
        "BROWSER_MANAGEMENT_UNAVAILABLE"
      );
      expect(statSync(file).mode & 0o777).toBe(0o644);
    });
  });
});
