import { opendirSync, unlinkSync } from "node:fs";
import path from "node:path";

import { ARTIFACT_WRITE_STAGING_DIRECTORY } from "../artifact-store.js";
import {
  assertOwnerDirectory,
  assertOwnerFile,
  assertSafeAncestorChain,
  fsyncDirectory,
  pathExistsNoFollow,
} from "./custody.js";
import { tryAcquireProjectMaintenance } from "./project-maintenance.js";
import type { ResolvedProjectState } from "./setup.js";

const STAGED_WRITE_NAME =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.tmp$/u;
const BATCH_LIMIT = 128;

export interface ArtifactWriteSweepResult {
  readonly schema_version: 1;
  readonly action: "artifact-cleanup-staged-writes";
  readonly project_id: string;
  readonly status: "busy" | "complete" | "batch_limit";
  readonly removed_temporary_files: number;
}

/** Sweep only unpublished writer scratch. Never retire a ref or touch a finalized digest. */
export function sweepStagedArtifactWrites(binding: ResolvedProjectState): ArtifactWriteSweepResult {
  const result = (
    status: ArtifactWriteSweepResult["status"],
    removed = 0
  ): ArtifactWriteSweepResult => ({
    schema_version: 1,
    action: "artifact-cleanup-staged-writes",
    project_id: binding.projectId,
    status,
    removed_temporary_files: removed,
  });
  using exclusive = tryAcquireProjectMaintenance(binding);
  if (exclusive === null) return result("busy");

  // Discover and revalidate from scratch under this lease. A report or earlier lock
  // probe is never a deletion input. Only canonical shard directories are visited.
  const shaRoot = path.join(binding.paths.artifacts.objects, "sha256");
  assertSafeAncestorChain(shaRoot, "artifact object directory");
  assertOwnerDirectory(binding.paths.artifacts.root, "artifact directory");
  assertOwnerDirectory(binding.paths.artifacts.objects, "artifact objects directory");
  assertOwnerDirectory(shaRoot, "artifact digest directory");
  let removed = 0;
  for (let prefix = 0; prefix < 256; prefix++) {
    const shard = path.join(shaRoot, prefix.toString(16).padStart(2, "0"));
    if (!pathExistsNoFollow(shard)) continue;
    assertOwnerDirectory(shard, "artifact shard directory");
    const staging = path.join(shard, ARTIFACT_WRITE_STAGING_DIRECTORY);
    if (!pathExistsNoFollow(staging)) continue;
    assertOwnerDirectory(staging, "artifact staging directory");
    const entries = opendirSync(staging);
    const names: string[] = [];
    try {
      // Finish the bounded enumeration before mutating the directory being read.
      while (removed + names.length < BATCH_LIMIT) {
        const entry = entries.readSync();
        if (entry === null) break;
        if (!STAGED_WRITE_NAME.test(entry.name)) {
          throw new Error("artifact staging directory contains an unexpected entry");
        }
        names.push(entry.name);
      }
    } finally {
      entries.closeSync();
    }
    try {
      for (const name of names) {
        const file = path.join(staging, name);
        assertOwnerFile(file, "staged artifact write");
        unlinkSync(file);
        removed++;
      }
    } finally {
      // Files in this namespace have never been published. After a crash an unlink
      // either persisted or the same scratch file can be safely retried. Even empty
      // directories are synced on retry, including after a kill between unlink and sync.
      fsyncDirectory(staging);
    }
    if (removed === BATCH_LIMIT) return result("batch_limit", removed);
  }
  return result("complete", removed);
}
