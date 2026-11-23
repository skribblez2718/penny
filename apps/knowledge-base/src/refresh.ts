import { captureCorpus, CorpusCaptureError, recheckCorpus, type CorpusIdentity } from "./corpus.js";
import {
  Neo4jError,
  type Neo4jErrorCode,
  type Neo4jGenerationRef,
  type Neo4jPublisher,
  type Neo4jReader,
  type Neo4jSelection,
} from "./neo4j.js";
import {
  buildProjection,
  projectionIndexIdentity,
  projectionManifestId,
  readProjectionMetadata,
  readRetainedMetadata,
  type ProjectionCounts,
  type ProjectionManifest,
  type ProjectionRefusal,
} from "./projection.js";
import { sha256 } from "./provenance-source.js";
import type { ModelProposalBatch } from "./provenance.js";

/** Trusted host binding: clients must address the worktree named by the actual capture. */
export interface KnowledgeBaseReadPorts {
  reader(worktreeId: string): Pick<Neo4jReader, "status" | "getItem">;
}
export interface KnowledgeBaseMaintenancePorts extends KnowledgeBaseReadPorts {
  publisher(worktreeId: string): Neo4jPublisher;
}

export interface KnowledgeBaseFailure {
  kind: "stale" | "incomplete" | "refused" | "failed" | "unavailable" | "interrupted";
  stage: "capture" | "status" | "build" | "recheck" | "publish";
  reason:
    | Neo4jErrorCode
    | ProjectionRefusal
    | "capture-failed"
    | "corpus-changed"
    | "build-failed"
    | "manifest-unverified"
    | "cancelled"
    | "unexpected";
}

interface HeadView {
  health: "available";
  corpus: CorpusIdentity;
  current: Neo4jGenerationRef | null;
  previous: Neo4jGenerationRef | null;
}

type CurrentSelection = Extract<Neo4jSelection, { mode: "current" }>;
export type KnowledgeBaseStatus =
  | (HeadView & {
      kind: "current";
      current: Neo4jGenerationRef;
      manifest: ProjectionManifest;
      selection: CurrentSelection;
    })
  | (HeadView & { kind: "missing" })
  | (KnowledgeBaseFailure & {
      health: "available" | "unavailable" | "unverified";
      corpus: CorpusIdentity | null;
      current: Neo4jGenerationRef | null;
      previous: Neo4jGenerationRef | null;
      indexedCorpusRevision?: string;
    });

export type KnowledgeBaseRefreshResult =
  | KnowledgeBaseFailure
  | {
      kind: "unchanged";
      corpus: CorpusIdentity;
      generation: Neo4jGenerationRef;
      counts: ProjectionCounts;
    }
  | { kind: "conflict" }
  | { kind: "unknown"; generationId: string; reason: Neo4jErrorCode }
  | ({
      kind: "published";
      acknowledgment: "confirmed" | "reconciled";
      corpus: CorpusIdentity;
      generation: Neo4jGenerationRef;
      counts: ProjectionCounts;
    } & (
      | { freshness: "current" | "superseded" }
      | { freshness: "stale" | "unverified"; verification: KnowledgeBaseFailure }
    ));

function graphFailure(
  stage: KnowledgeBaseFailure["stage"],
  reason: Neo4jErrorCode
): KnowledgeBaseFailure {
  switch (reason) {
    case "stale":
      return { kind: "stale", stage, reason };
    case "cancelled":
      return { kind: "interrupted", stage, reason };
    case "refused":
      return { kind: "refused", stage, reason };
    case "limit":
    case "invalid-response":
      return { kind: "incomplete", stage, reason };
    case "timeout":
    case "busy":
    case "unavailable":
      return { kind: "unavailable", stage, reason };
    default:
      return { kind: "failed", stage, reason };
  }
}

function failure(stage: KnowledgeBaseFailure["stage"], error: unknown): KnowledgeBaseFailure {
  if (error instanceof Neo4jError) return graphFailure(stage, error.code);
  if (error instanceof CorpusCaptureError) {
    return {
      kind: error.code,
      stage,
      reason: error.code === "stale" ? "corpus-changed" : "capture-failed",
    };
  }
  return { kind: "failed", stage, reason: stage === "build" ? "build-failed" : "unexpected" };
}

function checkCancel(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Neo4jError("cancelled");
}

function currentSelection(ref: Neo4jGenerationRef): CurrentSelection {
  return { mode: "current", headId: ref.generationId, expectedIndexIdentity: ref.indexIdentity };
}

/** Read one pinned manifest. A previous selection is explicit and remains historical. */
export async function readProjectionManifest(
  reader: Pick<Neo4jReader, "getItem">,
  selection: Neo4jSelection,
  ref: Neo4jGenerationRef,
  worktreeId: string,
  signal?: AbortSignal
): Promise<ProjectionManifest | null> {
  if (
    selection.mode === "current"
      ? selection.headId !== ref.generationId ||
        selection.expectedIndexIdentity !== ref.indexIdentity
      : selection.previousId !== ref.generationId
  )
    return null;
  const item = await reader.getItem(selection, projectionManifestId, signal);
  const meta =
    selection.mode === "previous" ? readRetainedMetadata(item) : readProjectionMetadata(item);
  if (meta?.kind !== "manifest" || meta.worktreeId !== worktreeId) return null;
  if ("rowsDigest" in meta)
    return typeof meta.rowsDigest === "string" &&
      projectionIndexIdentity(meta, meta.rowsDigest) === ref.indexIdentity
      ? meta
      : null;
  // The former metadata and its original identity must agree. It cannot pass
  // the current decoder or supply current-source evidence.
  return selection.mode === "previous" &&
    sha256(
      JSON.stringify([
        "penny.kb.projection.v3",
        meta.corpusRevision,
        meta.semantic?.fingerprint ?? null,
      ])
    ) === ref.indexIdentity
    ? meta
    : null;
}

async function checkCorpus(
  root: string,
  corpus: CorpusIdentity,
  signal?: AbortSignal
): Promise<void> {
  checkCancel(signal);
  if (!(await recheckCorpus(root, corpus)))
    throw new CorpusCaptureError("stale", "Corpus changed.");
  checkCancel(signal);
}

// A corpus recheck is slow relative to an atomic head rotation. Re-read the
// exact generation (not just the index identity, which a rebuild can repeat)
// before labelling a result current. Neither store locks the other.
async function stillCurrent(
  reader: Pick<Neo4jReader, "status">,
  ref: Neo4jGenerationRef,
  signal?: AbortSignal
) {
  const view = await reader.status(ref.indexIdentity, signal);
  checkCancel(signal);
  if (view.health === "unavailable") throw new Neo4jError(view.reason);
  if (!view.current) throw new Neo4jError("stale");
  if (view.current.generationId !== ref.generationId) return false;
  if (view.freshness !== "current" || view.current.indexIdentity !== ref.indexIdentity)
    throw new Neo4jError("invalid-response");
  return true;
}

/** Source freshness is verified against this worktree, not DB health or a stored hash alone. */
export async function knowledgeBaseStatus(
  root: string,
  ports: KnowledgeBaseReadPorts,
  signal?: AbortSignal
): Promise<KnowledgeBaseStatus> {
  let stage: KnowledgeBaseFailure["stage"] = "capture";
  let corpus: CorpusIdentity | null = null;
  let current: Neo4jGenerationRef | null = null;
  let previous: Neo4jGenerationRef | null = null;
  let health: "unverified" | "available" = "unverified";
  try {
    checkCancel(signal);
    const { worktreeId, revision } = await captureCorpus(root);
    corpus = { worktreeId, revision };
    stage = "status";
    checkCancel(signal);
    const reader = ports.reader(worktreeId);
    const status = await reader.status(undefined, signal);
    checkCancel(signal);
    if (status.health === "unavailable") {
      return {
        ...graphFailure(stage, status.reason),
        health: "unavailable",
        corpus,
        current,
        previous,
      };
    }
    health = "available";
    ({ current, previous } = status);
    const view: HeadView = { health, corpus, current, previous };
    if (!current) return { ...view, kind: "missing" };
    const selection = currentSelection(current);
    const manifest = await readProjectionManifest(reader, selection, current, worktreeId, signal);
    checkCancel(signal);
    if (!manifest) return { ...view, kind: "incomplete", stage, reason: "manifest-unverified" };
    stage = "recheck";
    await checkCorpus(root, corpus, signal);
    if (manifest.corpusRevision !== revision) {
      return {
        ...view,
        kind: "stale",
        stage,
        reason: "corpus-changed",
        indexedCorpusRevision: manifest.corpusRevision,
      };
    }
    if (!(await stillCurrent(reader, current, signal))) throw new Neo4jError("stale");
    return { ...view, kind: "current", current, manifest, selection };
  } catch (error) {
    return { ...failure(stage, error), health, corpus, current, previous };
  }
}

export interface KnowledgeBaseRefreshOptions {
  mode?: "refresh" | "rebuild";
  /** Optional already-produced, host-approved T04 batch; this API never invokes a provider. */
  batch?: ModelProposalBatch;
  signal?: AbortSignal;
  /** Prevent publishing over a different corpus or head than the operator reviewed. */
  expected?: { corpus: CorpusIdentity; headId: string | null };
}

/** An authorized refresh/rebuild writes only an isolated derived generation, never Markdown. */
export async function refreshKnowledgeBase(
  root: string,
  ports: KnowledgeBaseMaintenancePorts,
  { mode = "refresh", batch, signal, expected }: KnowledgeBaseRefreshOptions = {}
): Promise<KnowledgeBaseRefreshResult> {
  let stage: KnowledgeBaseFailure["stage"] = "capture";
  try {
    checkCancel(signal);
    const captured = await captureCorpus(root);
    const { worktreeId, revision } = captured;
    const corpus = { worktreeId, revision };
    if (
      expected &&
      (expected.corpus.worktreeId !== worktreeId || expected.corpus.revision !== revision)
    )
      return { kind: "stale", stage, reason: "corpus-changed" };
    stage = "status";
    checkCancel(signal);
    const reader = ports.reader(worktreeId);
    // Fence competing writers with the head observed before starting derivation.
    const before = await reader.status(undefined, signal);
    checkCancel(signal);
    if (before.health === "unavailable") return graphFailure(stage, before.reason);
    if (expected && (before.current?.generationId ?? null) !== expected.headId)
      return { kind: "conflict" };
    stage = "build";
    const projection = buildProjection(captured, batch);
    if (projection.kind === "refused") return { kind: "refused", stage, reason: projection.reason };
    const { generation, counts } = projection;
    const head = before.current;
    if (mode === "refresh" && head?.indexIdentity === generation.indexIdentity) {
      stage = "status";
      const manifest = await readProjectionManifest(
        reader,
        currentSelection(head),
        head,
        worktreeId,
        signal
      );
      if (manifest?.corpusRevision === revision) {
        stage = "recheck";
        await checkCorpus(root, corpus, signal);
        if (!(await stillCurrent(reader, head, signal))) throw new Neo4jError("stale");
        return { kind: "unchanged", corpus, generation: head, counts };
      }
    }

    stage = "recheck";
    await checkCorpus(root, corpus, signal);
    stage = "publish";
    // There is no shared transaction with the working tree. The post-commit
    // check below prevents claiming current after an edit during publication.
    const receipt = await ports
      .publisher(worktreeId)
      .publish(head?.generationId ?? null, generation, signal);
    if (receipt.kind === "conflict") return receipt;
    const ref =
      receipt.kind === "published"
        ? receipt.generation
        : { generationId: receipt.generationId, indexIdentity: generation.indexIdentity };
    const published = {
      kind: "published" as const,
      acknowledgment:
        receipt.kind === "published" ? ("confirmed" as const) : ("reconciled" as const),
      corpus,
      generation: ref,
      counts,
    };
    let observed = receipt.kind === "published";
    try {
      stage = "status";
      checkCancel(signal);
      const after = await reader.status(undefined, signal);
      checkCancel(signal);
      if (after.health === "unavailable") throw new Neo4jError(after.reason);
      const matches = (candidate: Neo4jGenerationRef | null) =>
        candidate?.generationId === ref.generationId &&
        candidate.indexIdentity === ref.indexIdentity;
      if (!matches(after.current)) {
        if (
          matches(after.previous) ||
          (observed && after.current && after.current.generationId !== ref.generationId)
        ) {
          return { ...published, freshness: "superseded" };
        }
        if (receipt.kind === "unknown") return receipt;
        throw new Neo4jError("invalid-response");
      }
      observed = true;
      const manifest = await readProjectionManifest(
        reader,
        currentSelection(ref),
        ref,
        worktreeId,
        signal
      );
      if (manifest?.corpusRevision !== revision) {
        return {
          ...published,
          freshness: "unverified",
          verification: { kind: "incomplete", stage, reason: "manifest-unverified" },
        };
      }
      stage = "recheck";
      await checkCorpus(root, corpus, signal);
      return {
        ...published,
        freshness: (await stillCurrent(reader, ref, signal)) ? "current" : "superseded",
      };
    } catch (error) {
      if (!observed && receipt.kind === "unknown") return receipt;
      const verification = failure(stage, error);
      return {
        ...published,
        freshness: verification.kind === "stale" ? "stale" : "unverified",
        verification,
      };
    }
  } catch (error) {
    return failure(stage, error);
  }
}
