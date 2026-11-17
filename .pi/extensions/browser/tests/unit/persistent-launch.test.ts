import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertPersistentStartupState,
  launchGuardedPersistentContext,
  type PersistentLaunchSettings,
} from "../../persistent-launch.js";
import { PERSISTENT_LAUNCH_COMPATIBILITY } from "../../persistent-launch-compat.js";
import {
  composeNetworkPolicies,
  parseConfiguredNetworkPolicy,
  unrestrictedNetworkPolicy,
} from "../../network-policy.js";

vi.mock("playwright", () => ({ chromium: { launchPersistentContext: vi.fn() } }));
const roots: string[] = [];
function fixture(versioned = true) {
  const root = mkdtempSync(join(tmpdir(), "persistent-startup-unit-"));
  roots.push(root);
  mkdirSync(join(root, "Default"));
  if (versioned)
    writeFileSync(join(root, "Last Version"), PERSISTENT_LAUNCH_COMPATIBILITY.chromium);
  return root;
}
function preferences(root: string, value: unknown) {
  writeFileSync(join(root, "Default", "Preferences"), JSON.stringify(value));
}
const settings: PersistentLaunchSettings = {
  headless: true,
  timeout: 5000,
  ignoreHTTPSErrors: false,
};
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});
describe("read-only persistent startup admission", () => {
  it("accepts new protected directories and supported normal restart state without changing bytes", () => {
    const root = fixture(false);
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).not.toThrow();
    writeFileSync(join(root, "Last Version"), PERSISTENT_LAUNCH_COMPATIBILITY.chromium);
    writeFileSync(
      join(root, "Local State"),
      JSON.stringify({ profile: { last_used: "Default", info_cache: { Default: {} } } })
    );
    preferences(root, {
      profile: { exit_type: "Normal", exited_cleanly: true },
      session: { restore_on_startup: 5 },
      syntheticPreference: "retain",
    });
    const before = readFileSync(join(root, "Default", "Preferences"));
    assertPersistentStartupState(root, unrestrictedNetworkPolicy());
    expect(readFileSync(join(root, "Default", "Preferences"))).toEqual(before);
  });
  it.each([
    { session: { restore_on_startup: 1 } },
    { session: { restore_on_startup: 4, startup_urls: ["http://127.0.0.1/"] } },
    { session: { restore_on_startup: "5" } },
    { session: { startup_urls: ["http://127.0.0.1/"] } },
    { profile: { exit_type: "Crashed" } },
    { profile: { exited_cleanly: false } },
    { session: null },
  ])("preserves automatic-startup/crash preferences %j for no-page recovery", (value) => {
    const root = fixture();
    preferences(root, value);
    const path = join(root, "Default", "Preferences");
    const before = readFileSync(path);
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).not.toThrow();
    expect(readFileSync(path)).toEqual(before);
  });
  it("admits stored workers unrestricted but refuses them under restricted policy without deleting state", () => {
    const root = fixture();
    const path = join(root, "Default", "Service Worker");
    mkdirSync(path);
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).not.toThrow();
    mkdirSync(join(path, "Database"));
    writeFileSync(join(path, "Database", "fixture"), "preserve");
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).not.toThrow();
    expect(() =>
      assertPersistentStartupState(root, parseConfiguredNetworkPolicy(["127.0.0.1:1"]))
    ).toThrow("BROWSER_STORED_WORKER_UNSUPPORTED");
    expect(readFileSync(join(path, "Database", "fixture"), "utf8")).toBe("preserve");
  });
  it.each(["147.0.0.0", "149.0.0.0", "corrupt"])(
    "refuses unsupported stored browser version %s",
    (version) => {
      const root = fixture();
      writeFileSync(join(root, "Last Version"), version);
      expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).toThrow(
        "BROWSER_PROFILE_VERSION_UNSUPPORTED"
      );
    }
  );
  it.each([{ last_used: "Profile 1" }, { info_cache: { Default: {}, "Profile 1": {} } }])(
    "refuses alternate stored profile layout %j",
    (profile) => {
      const root = fixture();
      writeFileSync(join(root, "Local State"), JSON.stringify({ profile }));
      expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).toThrow(
        "BROWSER_PROFILE_LAYOUT_UNSUPPORTED"
      );
    }
  );
  it("rejects corrupt state and unprotected or symlinked data without following a link", () => {
    const root = fixture();
    const path = join(root, "Default", "Preferences");
    writeFileSync(path, "not-json");
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).toThrow(
      "BROWSER_PROFILE_STATE_INVALID"
    );
    rmSync(path);
    symlinkSync("/not-a-profile", path);
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).toThrow(
      "BROWSER_PROFILE_STATE_INVALID"
    );
    rmSync(path);
    chmodSync(root, 0o755);
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).toThrow(
      "BROWSER_PROFILE_STATE_INVALID"
    );
  });
  it("refuses symlink directories and never creates a missing profile", () => {
    const root = fixture();
    rmSync(join(root, "Default"), { recursive: true });
    symlinkSync(root, join(root, "Default"));
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).toThrow(
      "BROWSER_PROFILE_STATE_INVALID"
    );
    expect(() =>
      assertPersistentStartupState(join(root, "missing"), unrestrictedNetworkPolicy())
    ).toThrow("BROWSER_PROFILE_STATE_INVALID");
    expect(readdirSync(root)).toEqual(["Default", "Last Version"]);
  });
  it("denies configured proxies before launch for both explicit deny-all and empty effective intersections", async () => {
    const root = fixture();
    const denyAll = composeNetworkPolicies(
      parseConfiguredNetworkPolicy(["127.0.0.1:1"]),
      parseConfiguredNetworkPolicy(["127.0.0.1:2"])
    );
    expect(denyAll.mode).toBe("deny-all");
    await expect(
      launchGuardedPersistentContext({
        directory: root,
        settings: { ...settings, proxy: { server: "http://127.0.0.1:1" } },
        policy: denyAll,
      })
    ).rejects.toMatchObject({
      code: "BROWSER_RESTRICTED_PROXY_UNSUPPORTED",
      termination: "not-started",
      resources: null,
    });
    expect(readdirSync(root)).toEqual(["Default", "Last Version"]);
  });
  it("refuses populated unknown-version state but accepts exact owner-held version evidence", () => {
    const root = fixture(false);
    preferences(root, { profile: { exited_cleanly: true } });
    const path = join(root, "Default", "Preferences");
    const before = readFileSync(path);
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).toThrow(
      "BROWSER_PROFILE_VERSION_UNKNOWN"
    );
    expect(readFileSync(path)).toEqual(before);
    expect(() =>
      assertPersistentStartupState(root, unrestrictedNetworkPolicy(), "149.0.0.0")
    ).toThrow("BROWSER_PROFILE_VERSION_UNSUPPORTED");
    expect(() =>
      assertPersistentStartupState(
        root,
        unrestrictedNetworkPolicy(),
        PERSISTENT_LAUNCH_COMPATIBILITY.chromium
      )
    ).not.toThrow();
    expect(readFileSync(path)).toEqual(before);
  });
  it("does not treat non-profile root artifacts as fresh empty state", () => {
    const root = fixture(false);
    writeFileSync(join(root, "Local State"), "{}");
    expect(() => assertPersistentStartupState(root, unrestrictedNetworkPolicy())).toThrow(
      "BROWSER_PROFILE_VERSION_UNKNOWN"
    );
  });
  it.each([-1, NaN, Infinity, 0.5])(
    "refuses invalid actual-operation timeout %s",
    async (timeout) => {
      await expect(
        launchGuardedPersistentContext({
          directory: fixture(),
          settings: { ...settings, timeout },
          policy: unrestrictedNetworkPolicy(),
        })
      ).rejects.toMatchObject({
        code: "BROWSER_LAUNCH_SETTINGS_INVALID",
        termination: "not-started",
      });
    }
  );
});
