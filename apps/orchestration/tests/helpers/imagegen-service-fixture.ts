import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach } from "vitest";
import { SYNTHETIC_NODE_POLICIES, syntheticProfile } from "./imagegen-fixtures.js";

export const PROJECT_ROOT = path.resolve(import.meta.dirname, "../../../..");
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

export function temporaryRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "penny-imagegen-runtime-config-"));
  roots.push(root);
  return root;
}

export function manifest(
  root: string,
  activation: Record<string, unknown> = { mode: "disabled" }
): Record<string, unknown> {
  const profile = syntheticProfile({ port: 8188 });
  const exportRoot = path.join(root, "exports");
  mkdirSync(exportRoot, { mode: 0o700 });
  return {
    schema_version: 1,
    default_profile_id: profile.profile_id,
    approved_profile_sha256_by_id: { [profile.profile_id]: profile.profile_sha256 },
    profiles: [profile],
    node_class_policies: SYNTHETIC_NODE_POLICIES,
    activation,
    storage: { ceiling_bytes: 33_554_432, warning_threshold_bytes: 25_165_824 },
    export_destinations: [
      {
        destination_id: "runtime-export",
        root: exportRoot,
        max_files: 8,
        max_bytes: 8_388_608,
      },
    ],
  };
}

export function writeManifest(root: string, value: unknown): string {
  const filename = path.join(root, "runtime.json");
  writeFileSync(filename, JSON.stringify(value), { mode: 0o600 });
  chmodSync(filename, 0o600);
  return filename;
}

export function serviceEnvironment(root: string, filename: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PENNY_STATE_ROOT: path.join(root, "state"),
    PENNY_IMAGEGEN_RUNTIME_MANIFEST_FILE: filename,
    PI_OBSERVABILITY_AUTO_START: "false",
    PI_OBSERVABILITY_ENABLED: "false",
  };
}

export function startRequest(runId: string, goal: string): Record<string, unknown> {
  return {
    schema_version: 2,
    action: "start",
    identity: {
      schema_version: 2,
      run_id: runId,
      session_id: `session-${runId}`,
      playbook: "imagegen",
      engine_owner: "typescript",
    },
    goal,
    constraints: { schema_version: 1, count: 1, seed: 424242 },
    project_root: PROJECT_ROOT,
    trust_profile: "trusted-interactive",
  };
}
