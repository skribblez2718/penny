import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { createRequire, findPackageJSON } from "node:module";
import { realpathSync } from "node:fs";
import type { PersistentFixture } from "./persistent-fixture.js";
import { BrowserRoleBindings } from "../../owner-provisioning.js";
import { provisionOwnerProfile } from "../../profile-owner.js";
import { browserOwnerProfileBinding, type BrowserOwnerHostConfig } from "../../owner-host.js";
import { BrowserOwnerHostProcess, BrowserOwnerLaunchError } from "../../owner-host-launcher.js";
import type { BrowserOwnerDispatch } from "../../../../../apps/orchestration/dist/browser-owner-wire.js";

export const admissionFixtureTools = [
  "browser_new_page",
  "browser_navigate",
  "browser_evaluate",
  "browser_cookies",
  "browser_list_tabs",
  "browser_switch_tab",
  "browser_get_title",
  "browser_screenshot",
  "browser_pdf",
  "browser_close",
  "browser_wait_for",
];
/** Controlled fixture values only; the production launcher has no budget defaults. */
export const admissionChannelPolicy = {
  maxFrameBytes: 2097152,
  maxNesting: 32,
  idleMs: 12000,
  requestMs: 10000,
};
export function fixtureNodeLoader(): string {
  const manifest = findPackageJSON("@earendil-works/pi-coding-agent", import.meta.url);
  if (manifest === undefined) throw new Error("Installed Pi loader missing");
  return join(dirname(createRequire(realpathSync(manifest)).resolve("jiti")), "jiti-cli.mjs");
}
export function provisionAdmissionFixture(
  f: PersistentFixture,
  kind: "catalog" | "primary" = "catalog",
  purpose: "browsing" | "application-test" = "browsing"
): BrowserOwnerHostConfig {
  const stateRoot = join(f.root, "s");
  mkdirSync(stateRoot, { mode: 0o700 });
  const catalogCwd = join(f.root, "catalog");
  mkdirSync(join(catalogCwd, ".pi", "agents"), { recursive: true });
  writeFileSync(
    join(catalogCwd, ".pi", "agents", "synthetic.md"),
    `---\nname: synthetic\ndescription: Controlled browser fixture\ntools: ${admissionFixtureTools.join(", ")}\n---\nFixture only.\n`
  );
  const selector =
    kind === "primary"
      ? ({ kind: "primary" } as const)
      : ({ kind: "catalog", name: "synthetic" } as const);
  using bindings = new BrowserRoleBindings(
    {
      stateRoot,
      namespace: "synthetic-admission",
      catalogCwd,
      primaryTools: admissionFixtureTools,
    },
    "provision"
  );
  const binding = bindings.provision(selector);
  const config: BrowserOwnerHostConfig = {
    version: 1,
    stateRoot,
    catalogCwd,
    primaryTools: admissionFixtureTools,
    identity: {
      namespace: binding.namespace,
      role: binding.role,
      purpose,
      profileId: purpose === "browsing" ? "browsing" : "synthetic-test",
    },
    config: {
      ...f.settings,
      networkAllowlist: [f.origin],
      downloadDir: join(f.root, "downloads"),
      outputDir: join(f.root, "unused-output"),
      enableVision: true,
      enableDevtools: true,
      enableNetwork: true,
      enableStorage: true,
      allowUnsafe: false,
    },
    channel: admissionChannelPolicy,
    execution: { operationMs: 5000, maxInputBytes: 65536, maxOutputBytes: 1048576 },
    output: { maxFileBytes: 1048576, maxRetainedBytes: 4194304, chunkBytes: 65536 },
    retirementMs: 200,
    maxConnections: 32,
    maxInFlightBytes: 4194304,
    maxDispatchBytes: 1048576,
    maxCorrelationBytes: 1048576,
  };
  provisionOwnerProfile(
    { stateRoot, identity: config.identity },
    browserOwnerProfileBinding(config)
  );
  return config;
}
export function fixtureDispatch(
  index: number,
  kind: "direct" | "registered" | "primary" = "direct"
): BrowserOwnerDispatch {
  return {
    caller: kind,
    callerId: `caller-${index}`,
    invocationId: `invocation-${index}`,
    role: kind === "primary" ? { kind: "primary" } : { kind: "catalog", name: "synthetic" },
    tools: [...admissionFixtureTools],
    selection: { purpose: "browsing" },
    browserPolicy: null,
  };
}
export async function launchAdmissionFixture(
  config: BrowserOwnerHostConfig
): Promise<BrowserOwnerHostProcess> {
  try {
    return await BrowserOwnerHostProcess.launch({
      config,
      bootstrapPolicy: { ...admissionChannelPolicy, requestMs: 15000 },
      nodeExecutable: process.execPath,
      typescriptLoader: fixtureNodeLoader(),
      hostCwd: config.catalogCwd,
      hostEnvironment: {},
    });
  } catch (error) {
    if (error instanceof BrowserOwnerLaunchError) await error.host.stop();
    throw error;
  }
}
