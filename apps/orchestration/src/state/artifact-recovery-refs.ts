import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  opendirSync,
  openSync,
  readSync,
  type Stats,
} from "node:fs";
import path from "node:path";

import { currentArtifactRef } from "../artifact-store.js";
import type {
  ArtifactRef,
  BranchDispatch,
  Directive,
  OutputArtifactMetadata,
} from "../contracts.js";
import { assertOwnerDirectory, assertOwnerFile } from "./custody.js";
import { normalizeSkillChainCheckpoint } from "./skill-chain-checkpoint.js";

function* lineage(metadata: OutputArtifactMetadata): Iterable<ArtifactRef> {
  if (metadata.parent_ref !== null) yield metadata.parent_ref;
  if (metadata.domain_revision_parent_ref) yield metadata.domain_revision_parent_ref;
  yield* metadata.upstream_refs;
}

function* dispatchRefs(
  dispatch: Pick<BranchDispatch, "input_artifacts" | "routing_repair_binding" | "output_artifact">
): Iterable<ArtifactRef> {
  for (const { ref } of dispatch.input_artifacts.artifacts) yield ref;
  if (dispatch.routing_repair_binding !== undefined)
    yield dispatch.routing_repair_binding.source_artifact_ref;
  yield* lineage(dispatch.output_artifact);
}

/** Artifact operands of validated directives, not task text, model details, or gate payloads. */
export function* directiveArtifactRefs(directive: Directive | null): Iterable<ArtifactRef> {
  switch (directive?.action) {
    case "invoke_agent":
      yield* dispatchRefs(directive);
      break;
    case "invoke_agents_parallel":
      for (const branch of directive.branches) yield* dispatchRefs(branch);
      break;
    case "invoke_host_operation":
      if (directive.effect_intent_ref !== undefined) yield directive.effect_intent_ref;
      if (directive.effect_identity !== undefined) {
        yield directive.effect_identity.scope_ref;
        yield directive.effect_identity.predecessor_ref;
      }
      yield directive.request_ref;
      for (const { ref } of directive.input_artifacts.artifacts) yield ref;
      break;
    case "invoke_child_workflow":
      yield directive.request_ref;
      for (const { ref } of directive.input_artifacts.artifacts) yield ref;
      break;
    case "complete":
    case "incomplete":
    case "error":
    case "cancelled":
      yield* directive.artifacts;
      if (
        directive.result.output_artifact_ref !== undefined &&
        directive.result.output_artifact_ref !== null
      )
        yield currentArtifactRef(directive.result.output_artifact_ref, "terminal output ref");
      break;
  }
}

/** Don't print JSON parser snippets from owner-only recovery records. */
export function parseRecoveryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("artifact recovery inventory found invalid JSON");
  }
}

function readChainRecord(file: string, snapshot: Stats): unknown {
  const descriptor = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  );
  try {
    const opened = fstatSync(descriptor);
    if (
      opened.ino !== snapshot.ino ||
      opened.dev !== snapshot.dev ||
      opened.size !== snapshot.size
    ) {
      throw new Error("skill-chain checkpoint changed during recovery inventory");
    }
    const bytes = Buffer.alloc(opened.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const read = readSync(descriptor, bytes, offset, bytes.length - offset, null);
      if (read === 0) break;
      offset += read;
    }
    if (offset !== opened.size)
      throw new Error("skill-chain checkpoint changed during recovery inventory");
    return parseRecoveryJson(bytes.subarray(0, offset).toString("utf8"));
  } finally {
    closeSync(descriptor);
  }
}

/** File snapshot for positive recovery evidence only; chain publication is not fenced by this scan. */
export function* skillChainArtifactRoots(
  root: string,
  projectId: string
): Iterable<string | ArtifactRef> {
  assertOwnerDirectory(root, "skill-chain checkpoint directory");
  const directory = opendirSync(root);
  let files = 0;
  let totalBytes = 0;
  try {
    for (let entry = directory.readSync(); entry !== null; entry = directory.readSync()) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) {
        // An in-flight atomic write is not a settled recovery snapshot either.
        throw new Error("skill-chain recovery inventory found an unexpected checkpoint entry");
      }
      const file = path.join(root, entry.name);
      assertOwnerFile(file, "skill-chain checkpoint");
      const snapshot = lstatSync(file);
      totalBytes += snapshot.size;
      if (++files > 10_000 || snapshot.size > 8 * 1024 * 1024 || totalBytes > 128 * 1024 * 1024) {
        throw new Error("skill-chain recovery inventory exceeds its inspection bounds");
      }
      const chain = normalizeSkillChainCheckpoint(readChainRecord(file, snapshot), projectId);
      if (entry.name !== `${chain.chain_session_id}.json`) {
        throw new Error("skill-chain checkpoint filename does not match its identity");
      }
      // Do not infer release from complete/failed. Resume may consume an earlier step.
      for (const step of [...chain.steps, ...chain.pending_steps]) {
        yield* step.input_artifacts ?? [];
        yield* step.context_artifacts ?? [];
      }
      for (const step of chain.steps) {
        if (step.output_artifact_ref !== undefined) yield step.output_artifact_ref;
        if (step.handoff_artifact_ref !== undefined) yield step.handoff_artifact_ref;
        if (step.input_assurance !== undefined) {
          yield step.input_assurance.assurance_ref;
          if (step.input_assurance.specification_artifact_id !== null)
            yield step.input_assurance.specification_artifact_id;
        }
      }
    }
  } finally {
    directory.closeSync();
  }
}
