import { createBrowserContextBoundary } from "../../trusted-context.js";
import type { ProfileIdentity } from "../../owner-state.js";
import type { PersistentLaunchSettings } from "../../persistent-launch.js";
import type { ProfileOwnerOptions } from "../../profile-owner.js";
import type { OwnerTransportPolicy } from "../../owner-transport.js";

export const ownerFixtureIdentity: ProfileIdentity = {
  namespace: "synthetic",
  role: { kind: "primary", bindingId: "synthetic-role-binding" },
  purpose: "browsing",
  profileId: "synthetic-browsing",
};
/** Explicit policy for the controlled fixture ONLY, not production/operator defaults. */
export const ownerFixtureTransportPolicy: OwnerTransportPolicy = {
  maxFrameBytes: 4096,
  maxConnections: 16,
  idleMs: 1500,
  requestMs: 4000,
};
export function ownerHostFixture(stateRoot: string, settings: PersistentLaunchSettings) {
  const handles = [Object.freeze({}), Object.freeze({})];
  const live = new Set(handles);
  const boundary = createBrowserContextBoundary({
    settingsId: "synthetic-settings-v1",
    processNetworkAllowlist: [],
    resolveDispatch(handle) {
      const index = handles.indexOf(handle);
      if (!live.has(handle) || index < 0) return null;
      return {
        callerId: `synthetic-caller-${index}`,
        invocationId: `synthetic-invocation-${index}`,
        role: ownerFixtureIdentity.role,
        tools: ["browser_navigate"],
        browserPolicy: null,
      };
    },
    resolveRole: () => ({ role: ownerFixtureIdentity.role, tools: ["browser_navigate"] }),
    resolveProfile: () => ({
      id: ownerFixtureIdentity.profileId,
      role: ownerFixtureIdentity.role,
      purpose: "browsing",
      status: "ready",
      policySignature: "unrestricted",
      settingsId: "synthetic-settings-v1",
    }),
    resolveAttachment: () => null,
    resolveTarget: () => null,
  });
  const authorities = handles.map((handle) => boundary.issue(handle, { purpose: "browsing" }));
  const authority = authorities[0];
  if (authority === undefined) throw new Error("Fixture authority missing");
  const options: ProfileOwnerOptions = {
    stateRoot,
    identity: ownerFixtureIdentity,
    boundary,
    authority,
    settings,
  };
  return {
    options,
    authorities,
    boundary,
    revoke(index: number) {
      const handle = handles[index];
      if (handle !== undefined) live.delete(handle);
    },
  };
}
