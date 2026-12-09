import { createHash } from "node:crypto";
import type { FileHandle } from "node:fs/promises";
import {
  CorpusCaptureError,
  decodeCorpusUtf8,
  observePath,
  pinRoot,
  rootPath,
  worktreeAnchor,
} from "./corpus-fs.js";
import { ignoredAbsentPaths, listCorpusCandidates } from "./corpus-git.js";
import { absentReferencePaths } from "./reference-path.js";
import { isRouteSearchPath } from "./route-selector.js";

export { CorpusCaptureError, type CorpusCaptureCode } from "./corpus-fs.js";

export interface CorpusDocument {
  path: string;
  digest: string;
  text: string;
}

export interface CorpusCapture {
  worktreeId: string;
  revision: string;
  documents: CorpusDocument[];
  /** Working-copy absence verified without opening any destination for content. Omitted by synthetic snapshots. */
  missingTargets?: ReadonlySet<string>;
}

export type CorpusIdentity = Pick<CorpusCapture, "worktreeId" | "revision">;

// Finite local memory/traversal envelopes; exhaustion blocks the entire capture.
// These are not shared-service, indexing or model quotas.
const MAX_CANDIDATES = 4_096;
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
const MAX_CORPUS_BYTES = 32 * 1024 * 1024;

function sha256(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function changed(): CorpusCaptureError {
  return new CorpusCaptureError("stale", "Working-copy corpus changed during capture");
}

async function verifyRoot(
  path: string,
  expected: Awaited<ReturnType<typeof worktreeAnchor>>
): Promise<void> {
  let current: FileHandle | undefined;
  try {
    current = await pinRoot(path);
    const anchor = await worktreeAnchor(current);
    if (anchor.mount !== expected.mount || anchor.stamp !== expected.stamp) throw changed();
  } catch (error) {
    if (error instanceof CorpusCaptureError && error.code === "refused") throw changed();
    throw error;
  } finally {
    await current?.close();
  }
}

async function observeMissingTargets(
  root: FileHandle,
  mount: string,
  paths: readonly string[]
): Promise<Map<string, string>> {
  const absent = new Map<string, string>();
  for (const path of paths) {
    // No byte budget: check absence via pinned no-follow metadata only. A
    // symlink, nested worktree, mount or non-file is not an absent target.
    const observed = await observePath(root, mount, path);
    if (observed.missing) absent.set(path, observed.stamp);
  }
  for (const path of await ignoredAbsentPaths(root, [...absent.keys()])) absent.delete(path);
  return absent;
}

type CorpusCaptureMode = "projection" | "discovery" | "ingestion-guides";

async function capturePinned(
  path: string,
  root: FileHandle,
  mode: CorpusCaptureMode
): Promise<CorpusCapture> {
  const anchor = await worktreeAnchor(root);
  const scope = mode === "ingestion-guides" ? "guides" : "all";
  const candidates = await listCorpusCandidates(root, scope);
  const admitted = mode === "discovery" ? candidates.filter(isRouteSearchPath) : candidates;
  if (candidates.length > MAX_CANDIDATES) {
    throw new CorpusCaptureError("incomplete", "Corpus path count limit exceeded");
  }
  let remainingBytes = MAX_CORPUS_BYTES;
  const documents: CorpusDocument[] = [];
  const observations = new Map<string, { stamp: string; digest?: string }>();
  // Sequential I/O bounds open descriptors and gives deterministic traversal.
  for (const candidate of admitted) {
    const observed = await observePath(
      root,
      anchor.mount,
      candidate,
      Math.min(MAX_DOCUMENT_BYTES, remainingBytes)
    );
    if (!observed.bytes) {
      // Release input may omit a tracked file deleted from the working copy, but
      // must not silently reduce scope when a present original is unsafe to open.
      if (mode === "ingestion-guides" && !observed.missing) {
        throw new CorpusCaptureError("refused", "An ingestion guide is not a safe regular file");
      }
      observations.set(candidate, { stamp: observed.stamp });
      continue;
    }
    remainingBytes -= observed.bytes.length;
    const digest = sha256(observed.bytes);
    observations.set(candidate, { stamp: observed.stamp, digest });
    documents.push({ path: candidate, digest, text: decodeCorpusUtf8(observed.bytes) });
  }

  const targets = new Set<string>();
  // Only the structural projection needs absent-target evidence.
  for (const target of mode === "projection" ? absentReferencePaths(documents) : []) {
    targets.add(target);
    if (targets.size > MAX_CANDIDATES)
      throw new CorpusCaptureError("incomplete", "Corpus reference path limit exceeded");
  }
  const sortedTargets = [...targets].sort();
  const missing = await observeMissingTargets(root, anchor.mount, sortedTargets);

  // Re-enumerate: an addition or ignore-rule change can invalidate the snapshot
  // without changing any returned file. Recheck bytes and lineage in reverse
  // read order so early reads span the verification window. Do not rely on
  // timestamp precision alone for same-size edits.
  const confirmed = await listCorpusCandidates(root, scope);
  if (
    confirmed.length !== candidates.length ||
    confirmed.some((candidate, i) => candidate !== candidates[i])
  ) {
    throw changed();
  }
  for (const candidate of admitted.toReversed()) {
    const before = observations.get(candidate);
    if (!before) throw changed();
    const observed = await observePath(
      root,
      anchor.mount,
      candidate,
      before.digest === undefined ? undefined : MAX_DOCUMENT_BYTES
    );
    const digest = observed.bytes && sha256(observed.bytes);
    if (observed.stamp !== before.stamp || digest !== before.digest) throw changed();
  }
  const confirmedMissing = await observeMissingTargets(root, anchor.mount, sortedTargets);
  if (
    confirmedMissing.size !== missing.size ||
    [...missing].some(([target, stamp]) => confirmedMissing.get(target) !== stamp)
  )
    throw changed();
  await verifyRoot(path, anchor);

  const worktreeId = sha256(JSON.stringify(["penny.corpus.worktree.v1", path, anchor.identity]));
  const revision = sha256(
    JSON.stringify([
      mode === "projection"
        ? "penny.corpus.revision.v2"
        : mode === "discovery"
          ? "penny.corpus.discovery.v1"
          : "penny.corpus.ingestion-guides.v1",
      worktreeId,
      documents.map(({ path, digest }) => [path, digest]),
      [...missing.keys()],
    ])
  );
  return { worktreeId, revision, documents, missingTargets: new Set(missing.keys()) };
}

/**
 * Collect eligible working-copy Markdown from exactly one authorized Git worktree.
 * Assumes trusted local Git metadata/config and a local filesystem. The result
 * is an optimistic observation, not an atomic filesystem snapshot or a writer
 * lock. Never returns a partial corpus; recheck before publishing or serving it.
 */
export async function captureCorpus(projectRoot: string): Promise<CorpusCapture> {
  return capture(projectRoot, "projection");
}

/** Offline lexical projection inputs only; never opens gated protocol files for content. */
export async function captureDiscoveryCorpus(projectRoot: string): Promise<CorpusCapture> {
  return capture(projectRoot, "discovery");
}

/** Release input only. Never enumerate protocol paths or open link destinations. */
export async function captureIngestionGuideCorpus(projectRoot: string): Promise<CorpusCapture> {
  return capture(projectRoot, "ingestion-guides");
}

async function capture(projectRoot: string, mode: CorpusCaptureMode): Promise<CorpusCapture> {
  try {
    const path = rootPath(projectRoot);
    const root = await pinRoot(path);
    try {
      return await capturePinned(path, root, mode);
    } finally {
      await root.close();
    }
  } catch (error) {
    if (error instanceof CorpusCaptureError) throw error;
    // Native/Git errors can contain absolute names or private output.
    throw new CorpusCaptureError("failed", "Corpus filesystem capture failed");
  }
}

/** Compare a prior complete capture with a fresh observation. Capture errors propagate. */
export async function recheckCorpus(
  projectRoot: string,
  expected: CorpusIdentity
): Promise<boolean> {
  const { worktreeId, revision } = await captureCorpus(projectRoot);
  return expected.worktreeId === worktreeId && expected.revision === revision;
}
