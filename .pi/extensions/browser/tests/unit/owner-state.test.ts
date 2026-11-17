import { afterEach, describe, expect, it } from "vitest";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProfileOwnerStore, profileKey, type ProfileIdentity } from "../../owner-state.js";
import { provisionOwnerProfile, startOrReconnectProfileOwner } from "../../profile-owner.js";
import { ownerFixtureIdentity, ownerHostFixture } from "../helpers/owner-host-fixture.js";
const roots: string[] = [];
function root(): string {
  const value = mkdtempSync(join(tmpdir(), "owner-state-"));
  roots.push(value);
  return value;
}
function provision(stateRoot: string, identity: ProfileIdentity = ownerFixtureIdentity): void {
  provisionOwnerProfile(
    { stateRoot, identity },
    { policySignature: "unrestricted", settingsId: "synthetic-settings-v1" }
  );
}
afterEach(() => {
  for (const value of roots.splice(0)) rmSync(value, { recursive: true, force: true });
});
describe("protected profile owner state", () => {
  it("provisions private SQLite and separate role/purpose/namespace identities without paths", () => {
    const stateRoot = root();
    provision(stateRoot);
    using store = new ProfileOwnerStore({ stateRoot, identity: ownerFixtureIdentity });
    expect(store.read().phase).toBe("stopped");
    for (const path of [store.root, store.directory])
      expect(lstatSync(path).mode & 0o777).toBe(0o700);
    expect(lstatSync(join(store.root, "owner.db")).mode & 0o777).toBe(0o600);
    const key = profileKey(ownerFixtureIdentity);
    for (const identity of [
      { ...ownerFixtureIdentity, namespace: "other" },
      { ...ownerFixtureIdentity, purpose: "application-test" as const },
      { ...ownerFixtureIdentity, role: { kind: "primary" as const, bindingId: "other" } },
    ])
      expect(profileKey(identity)).not.toBe(key);
    expect(() => profileKey({ ...ownerFixtureIdentity, profileId: "../escape" })).toThrow(
      "BROWSER_PROFILE_IDENTITY_INVALID"
    );
  });
  it("rejects malformed provisioning binding and accessor identities before filesystem effects", () => {
    const parent = root(),
      stateRoot = join(parent, "absent");
    expect(() =>
      provisionOwnerProfile(
        { stateRoot, identity: ownerFixtureIdentity },
        { policySignature: "unrestricted", settingsId: "../bad" }
      )
    ).toThrow("BROWSER_PROFILE_BINDING_INVALID");
    expect(existsSync(stateRoot)).toBe(false);
    let accessed = false;
    const role = Object.defineProperty({}, "bindingId", {
      enumerable: true,
      get() {
        accessed = true;
        return "claimed";
      },
    });
    const identity: unknown = { ...ownerFixtureIdentity, role };
    expect(() => profileKey(identity)).toThrow("BROWSER_PROFILE_IDENTITY_INVALID");
    expect(accessed).toBe(false);
  });
  it("role renames cannot adopt the old binding's stored profile", () => {
    const stateRoot = root();
    const original: ProfileIdentity = {
      ...ownerFixtureIdentity,
      role: { kind: "catalog", name: "original", bindingId: "stable-binding" },
    };
    provision(stateRoot, original);
    const renamed: ProfileIdentity = {
      ...original,
      role: { kind: "catalog", name: "renamed", bindingId: "stable-binding" },
    };
    expect(profileKey(renamed)).toBe(profileKey(original));
    using store = new ProfileOwnerStore({ stateRoot, identity: renamed });
    expect(() => store.read()).toThrow("BROWSER_PROFILE_STATE_INVALID");
    expect(() => provision(stateRoot, renamed)).toThrow("BROWSER_PROFILE_STATE_INVALID");
    using retained = new ProfileOwnerStore({ stateRoot, identity: original });
    expect(retained.read().identity.role).toEqual(original.role);
  });
  it("refuses permissive/symlink roots before profile effects", () => {
    const stateRoot = root();
    chmodSync(stateRoot, 0o755);
    expect(() => provision(stateRoot)).toThrow("BROWSER_PRIVATE_STATE_INVALID");
    expect(existsSync(join(stateRoot, "browser-profiles"))).toBe(false);
    chmodSync(stateRoot, 0o700);
    const link = join(root(), "link");
    symlinkSync(stateRoot, link);
    expect(() => provision(link)).toThrow("BROWSER_PRIVATE_STATE_INVALID");
    expect(existsSync(join(stateRoot, "browser-profiles"))).toBe(false);
  });
  it("refuses forged authority before touching an unprovisioned state root", async () => {
    const parent = root(),
      stateRoot = join(parent, "absent");
    const fixture = ownerHostFixture(stateRoot, {
      headless: true,
      timeout: 1000,
      ignoreHTTPSErrors: false,
    });
    await expect(
      startOrReconnectProfileOwner({ ...fixture.options, authority: {} })
    ).rejects.toThrow("forged");
    expect(existsSync(stateRoot)).toBe(false);
  });
  it("refuses missing and replaced data instead of recreating or adopting", () => {
    const stateRoot = root();
    provision(stateRoot);
    using store = new ProfileOwnerStore({ stateRoot, identity: ownerFixtureIdentity });
    renameSync(store.directory, store.directory + "-retained");
    expect(() => store.read()).toThrow("BROWSER_PROFILE_STATE_INVALID");
    expect(existsSync(store.directory)).toBe(false);
    mkdirSync(store.directory, { mode: 0o700 });
    expect(() => store.read()).toThrow("BROWSER_PROFILE_STATE_INVALID");
    expect(() => provision(stateRoot)).toThrow("BROWSER_PROFILE_STATE_INVALID");
  });
  it("refuses linked/replaced/permissive database files and retains original bytes", () => {
    const stateRoot = root();
    provision(stateRoot);
    const store = new ProfileOwnerStore({ stateRoot, identity: ownerFixtureIdentity });
    const path = join(store.root, "owner.db");
    store.close();
    chmodSync(path, 0o644);
    expect(() => new ProfileOwnerStore({ stateRoot, identity: ownerFixtureIdentity })).toThrow(
      "BROWSER_PRIVATE_STATE_INVALID"
    );
    chmodSync(path, 0o600);
    renameSync(path, path + "-retained");
    symlinkSync(path + "-retained", path);
    expect(() => new ProfileOwnerStore({ stateRoot, identity: ownerFixtureIdentity })).toThrow(
      "BROWSER_PRIVATE_STATE_INVALID"
    );
    expect(existsSync(path + "-retained")).toBe(true);
  });
  it("does not silently reassign role rename or rebind settings/policy", async () => {
    const stateRoot = root();
    provision(stateRoot);
    using store = new ProfileOwnerStore({ stateRoot, identity: ownerFixtureIdentity });
    store.update((record) => ({ ...record, settingsId: "incompatible-settings" }));
    const fixture = ownerHostFixture(stateRoot, {
      headless: true,
      timeout: 1000,
      ignoreHTTPSErrors: false,
    });
    await expect(startOrReconnectProfileOwner(fixture.options)).rejects.toThrow(
      "BROWSER_POLICY_MISMATCH"
    );
    expect(store.read().phase).toBe("stopped");
  });
  it("never launches or removes native singleton artifacts even if they appear stale", async () => {
    const stateRoot = root();
    provision(stateRoot);
    using store = new ProfileOwnerStore({ stateRoot, identity: ownerFixtureIdentity });
    const lock = join(store.directory, "SingletonLock");
    symlinkSync("synthetic-host-99999999", lock);
    const fixture = ownerHostFixture(stateRoot, {
      headless: true,
      timeout: 1000,
      ignoreHTTPSErrors: false,
    });
    await expect(startOrReconnectProfileOwner(fixture.options)).rejects.toThrow(
      "BROWSER_NATIVE_LOCK_RETAINED"
    );
    expect(lstatSync(lock).isSymbolicLink()).toBe(true);
    expect(store.read().phase).toBe("stopped");
  });
  it("refuses corrupt persisted control data without exposing payloads", () => {
    const stateRoot = root();
    provision(stateRoot);
    using store = new ProfileOwnerStore({ stateRoot, identity: ownerFixtureIdentity });
    expect(() =>
      store.update((record) => ({
        ...record,
        identity: { ...record.identity, profileId: "different" },
      }))
    ).toThrow("BROWSER_PROFILE_STATE_INVALID");
    expect(store.read().identity.profileId).toBe(ownerFixtureIdentity.profileId);
    writeFileSync(join(store.directory, "retained-artifact"), "synthetic");
    expect(store.read().browserVersion).toBeNull();
  });
});
