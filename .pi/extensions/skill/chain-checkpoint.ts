import {
  acquireProjectStateAccess,
  canonicalChainSessionId,
  normalizeSkillChainCheckpoint,
  type ChainCheckpoint,
} from "@penny/orchestration";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { resolvePennyRuntimeState } from "@penny/orchestration";
import { randomBytes } from "node:crypto";

import { ArtifactClientError } from "./artifact-client.js";

export { SKILL_CHAIN_CHECKPOINT_SCHEMA_VERSION } from "@penny/orchestration";
export type { ChainCheckpoint, ChainCheckpointStep } from "@penny/orchestration";

function checkpointError(message: string): never {
  throw new ArtifactClientError("ARTIFACT_CONTRACT_INVALID", message);
}

function decodeCheckpoint(value: unknown, projectId: string): ChainCheckpoint {
  try {
    return normalizeSkillChainCheckpoint(value, projectId);
  } catch (error) {
    checkpointError(error instanceof Error ? error.message : "invalid skill-chain checkpoint");
  }
}

export function resolveSkillChainStateRoot(
  projectRoot: string,
  env: Readonly<Record<string, string | undefined>> = process.env
): string {
  if (env.PENNY_SKILL_CHAIN_STATE_ROOT?.trim()) {
    checkpointError(
      "PENNY_SKILL_CHAIN_STATE_ROOT is retired; chains are bound to the Penny project partition"
    );
  }
  try {
    return resolvePennyRuntimeState(projectRoot, { env }).paths.skillChains;
  } catch (error) {
    checkpointError(error instanceof Error ? error.message : "Penny project state is unavailable");
  }
}

function checkpointPath(
  chainSessionId: string,
  projectRoot: string,
  env: Readonly<Record<string, string | undefined>>
): string {
  const root = resolveSkillChainStateRoot(projectRoot, env);
  try {
    return join(root, `${canonicalChainSessionId(chainSessionId)}.json`);
  } catch (error) {
    checkpointError(error instanceof Error ? error.message : "invalid skill-chain ID");
  }
}

function assertOwnerOnly(path: string, type: "file" | "directory"): void {
  const stats = lstatSync(path);
  if (stats.isSymbolicLink()) checkpointError("skill-chain state cannot be a symbolic link");
  if ((type === "file" && !stats.isFile()) || (type === "directory" && !stats.isDirectory())) {
    checkpointError("skill-chain state has the wrong type");
  }
  if ((stats.mode & 0o077) !== 0) checkpointError("skill-chain state must be owner-only");
  if (typeof process.getuid === "function" && stats.uid !== process.getuid()) {
    checkpointError("skill-chain state has the wrong owner");
  }
}

/** Atomically persist complete owner-only restart state under XDG state. */
export function saveChainCheckpoint(
  checkpoint: ChainCheckpoint,
  projectRoot: string,
  env: Readonly<Record<string, string | undefined>> = process.env
): void {
  checkpoint.updated_at = new Date().toISOString();
  const state = resolvePennyRuntimeState(projectRoot, { env });
  using _access = acquireProjectStateAccess(state);
  const normalized = decodeCheckpoint(checkpoint, state.projectId);
  const root = resolveSkillChainStateRoot(projectRoot, env);
  assertOwnerOnly(root, "directory");
  const destination = checkpointPath(normalized.chain_session_id, projectRoot, env);
  const temporary = join(
    root,
    `.${normalized.chain_session_id}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`
  );
  try {
    writeFileSync(temporary, `${JSON.stringify(normalized, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    const fileDescriptor = openSync(temporary, "r");
    try {
      fsyncSync(fileDescriptor);
    } finally {
      closeSync(fileDescriptor);
    }
    renameSync(temporary, destination);
    const directoryDescriptor = openSync(root, "r");
    try {
      fsyncSync(directoryDescriptor);
    } finally {
      closeSync(directoryDescriptor);
    }
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** Load and validate durable exact refs; absence is distinct from corruption. */
export function readChainCheckpoint(
  chainSessionId: string,
  projectRoot: string,
  env: Readonly<Record<string, string | undefined>> = process.env
): ChainCheckpoint | null {
  const state = resolvePennyRuntimeState(projectRoot, { env });
  using _access = acquireProjectStateAccess(state);
  const filePath = checkpointPath(chainSessionId, projectRoot, env);
  if (!existsSync(filePath)) return null;
  assertOwnerOnly(resolveSkillChainStateRoot(projectRoot, env), "directory");
  assertOwnerOnly(filePath, "file");
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    checkpointError("skill-chain checkpoint is not valid JSON");
  }
  return decodeCheckpoint(value, state.projectId);
}
