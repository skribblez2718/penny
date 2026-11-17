import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PersistentLaunchError, launchGuardedPersistentContext } from "../../persistent-launch.js";
import { ProfileOwnerStore } from "../../owner-state.js";
import {
  provisionOwnerProfile,
  startOrReconnectProfileOwner,
  ProfileOwnerStartError,
} from "../../profile-owner.js";
import { ownerHostFixture } from "../helpers/owner-host-fixture.js";
vi.mock("../../persistent-launch.js", async (original) => {
  const module = await original<typeof import("../../persistent-launch.js")>();
  return { ...module, launchGuardedPersistentContext: vi.fn() };
});
const roots: string[] = [];
afterEach(() => {
  vi.resetAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "owner-failure-"));
  roots.push(root);
  const host = ownerHostFixture(root, { headless: true, timeout: 1000, ignoreHTTPSErrors: false });
  provisionOwnerProfile(host.options, {
    policySignature: "unrestricted",
    settingsId: "synthetic-settings-v1",
  });
  return host;
}
describe("profile owner launch fence failures", () => {
  it.each(["sdk-unobserved", "unconfirmed"] as const)(
    "quarantines %s launch; no retry, steal or false cleanup",
    async (termination) => {
      const host = fixture();
      vi.mocked(launchGuardedPersistentContext).mockRejectedValue(
        new PersistentLaunchError("SYNTHETIC_LAUNCH_FAILED", termination)
      );
      let retained: ProfileOwnerStartError | null = null;
      try {
        await startOrReconnectProfileOwner(host.options);
      } catch (error) {
        if (!(error instanceof ProfileOwnerStartError)) throw error;
        retained = error;
      }
      if (retained === null) throw new Error("Expected retained custody");
      expect(retained.owner.status().phase).toBe("quarantined");
      expect(() => retained?.owner.disposeStopped()).toThrow("BROWSER_CUSTODY_RETAINED");
      await expect(retained.owner.stop()).rejects.toThrow("BROWSER_TERMINATION_UNOBSERVED");
      await expect(startOrReconnectProfileOwner(host.options)).rejects.toThrow(
        "SYNTHETIC_LAUNCH_FAILED"
      );
      expect(launchGuardedPersistentContext).toHaveBeenCalledTimes(1);
      retained.owner.disposeBlocked();
      using store = new ProfileOwnerStore(host.options);
      expect(store.read().phase).toBe("quarantined");
    }
  );
  it("keeps known-not-started state restartable without guessing a browser version", async () => {
    const host = fixture();
    vi.mocked(launchGuardedPersistentContext).mockRejectedValue(
      new PersistentLaunchError("BROWSER_PROFILE_VERSION_UNKNOWN", "not-started")
    );
    await expect(startOrReconnectProfileOwner(host.options)).rejects.toThrow(
      "BROWSER_PROFILE_VERSION_UNKNOWN"
    );
    using store = new ProfileOwnerStore(host.options);
    expect(store.read().phase).toBe("stopped");
    expect(store.read().browserVersion).toBeNull();
  });
  it("never steals a claimed starting/ready/stopping record or invents exit evidence", async () => {
    const host = fixture();
    using store = new ProfileOwnerStore(host.options);
    for (const phase of ["starting", "ready", "stopping"] as const) {
      store.update((record) => ({ ...record, phase }));
      const result = await startOrReconnectProfileOwner(host.options);
      expect(result.kind).toBe("existing");
      expect(store.read().exit).toBeNull();
    }
    expect(launchGuardedPersistentContext).not.toHaveBeenCalled();
  });
});
