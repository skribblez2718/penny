import { join } from "node:path";
import { OwnerTargetRegistry, type OwnerAttachmentLease } from "../../owner-targets.js";
import { createBrowserContextBoundary } from "../../trusted-context.js";
import { startOrReconnectProfileOwner, provisionOwnerProfile } from "../../profile-owner.js";
import { createOwnerToolExecutor, type OwnerExecutionPolicy } from "../../owner-execution.js";
import { BROWSER_CORE_TOOLS, BROWSER_TOOL_GROUPS } from "../../tool-loading.js";
import type { PersistentFixture } from "./persistent-fixture.js";
import type { BrowserConfig } from "../../types.js";
import { parseConfiguredNetworkPolicy, networkPolicySignature } from "../../network-policy.js";

export const targetFixtureTools = [
  ...BROWSER_CORE_TOOLS,
  ...Object.values(BROWSER_TOOL_GROUPS).flat(),
];
/** Controlled fixture policy, not operator defaults, admitted capacity or caller bootstrap evidence. */
export const targetFixturePolicy: OwnerExecutionPolicy = {
  operationMs: 5000,
  maxInputBytes: 65536,
  maxOutputBytes: 1048576,
};
export async function targetOwnerFixture(
  f: PersistentFixture,
  count: number,
  networkAllowlist: readonly string[] = []
) {
  const registry = new OwnerTargetRegistry(1000);
  const handles = Array.from({ length: count }, () => Object.freeze({}));
  const live = new Set(handles);
  const role = { kind: "primary", bindingId: "synthetic-target-role" } as const;
  const grants = handles.map(() => [...targetFixtureTools]);
  const signature = networkPolicySignature(
    parseConfiguredNetworkPolicy(networkAllowlist, "fixture policy")
  );
  const boundary = createBrowserContextBoundary({
    settingsId: "synthetic-target-settings",
    processNetworkAllowlist: networkAllowlist,
    resolveDispatch(handle) {
      const index = handles.indexOf(handle);
      return live.has(handle) && index >= 0
        ? {
            callerId: `target-caller-${index}`,
            invocationId: `target-invocation-${index}`,
            role,
            tools: grants[index],
            browserPolicy: null,
          }
        : null;
    },
    resolveRole: () => ({ role, tools: targetFixtureTools }),
    resolveProfile: () => ({
      id: "target-browsing",
      role,
      purpose: "browsing",
      status: "ready",
      policySignature: signature,
      settingsId: "synthetic-target-settings",
    }),
    resolveAttachment: (id) => registry.resolveAttachment(id),
    resolveTarget: (id) => registry.resolveTarget(id),
  });
  const authorities = handles.map((handle) => boundary.issue(handle, { purpose: "browsing" }));
  const authority = authorities[0];
  if (authority === undefined) throw new Error("Missing controlled host authority");
  const options = {
    stateRoot: join(f.root, "target-state"),
    identity: {
      namespace: "synthetic",
      role,
      purpose: "browsing",
      profileId: "target-browsing",
    } as const,
    boundary,
    authority,
    settings: f.settings,
    targets: registry,
  };
  provisionOwnerProfile(options, {
    policySignature: signature,
    settingsId: "synthetic-target-settings",
  });
  const result = await startOrReconnectProfileOwner(options);
  if (result.kind !== "owner") throw new Error("Controlled target fixture did not acquire owner");
  const owner = result.owner;
  const leases: OwnerAttachmentLease[] = [];
  try {
    const config: BrowserConfig = {
      ...f.settings,
      networkAllowlist,
      downloadDir: join(f.root, "downloads"),
      outputDir: join(f.root, "artifacts"),
      enableVision: true,
      enableDevtools: true,
      enableNetwork: true,
      enableStorage: true,
      allowUnsafe: true,
    };
    const executor = createOwnerToolExecutor(registry, config, targetFixturePolicy);
    for (const cap of authorities) leases.push(registry.attach(cap));
    return {
      owner,
      registry,
      boundary,
      options,
      authorities,
      leases,
      config,
      executor,
      revoke(index: number) {
        const handle = handles[index];
        if (handle === undefined) throw new Error("Missing dispatch");
        live.delete(handle);
      },
      issueWithGrants(index: number, tools: string[]) {
        const handle = handles[index];
        if (handle === undefined) throw new Error("Missing dispatch");
        grants[index] = tools;
        return boundary.issue(handle, { purpose: "browsing" });
      },
      changeGrants(index: number, tools: string[]) {
        if (grants[index] === undefined) throw new Error("Missing dispatch");
        grants[index] = tools;
      },
      async dispose() {
        await Promise.allSettled(leases.map((lease) => lease.retire("complete")));
        await owner.stop();
        owner.disposeStopped();
      },
    };
  } catch (error) {
    await owner.stop();
    owner.disposeStopped();
    throw error;
  }
}
export type TargetOwnerFixture = Awaited<ReturnType<typeof targetOwnerFixture>>;
