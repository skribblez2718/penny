import { createHash } from "node:crypto";
import type { CorpusCapture } from "./corpus.js";
import type {
  Neo4jChunk,
  Neo4jDocument,
  Neo4jEdge,
  Neo4jEntity,
  Neo4jGeneration,
} from "./neo4j.js";
import { compareText, identity, sha256, sourceCoordinates } from "./provenance-source.js";
import {
  prepareProvenanceGraph,
  type ModelAdmission,
  type ModelCandidate,
  type ModelProposalBatch,
  type SourceLocator,
  type SupportedClaim,
} from "./provenance.js";
import {
  projectionCompanion,
  projectionMetadataId,
  type ProjectionEdgeMetadata,
  type ProjectionManifest,
  type ProjectionSectionMetadata,
} from "./projection-metadata.js";
import {
  enrichmentBatchFits,
  projectionEnrichmentId,
  reconcileEnrichment,
  type EnrichmentBuildRefusal,
  type EnrichmentChanges,
  type RetainedEnrichment,
} from "./projection-enrichment.js";

export {
  isProjectionCompanion,
  projectionManifestId,
  projectionMetadataId,
  readProjectionMetadata,
  readRetainedMetadata,
} from "./projection-metadata.js";
export type {
  ProjectionEdgeMetadata,
  ProjectionManifest,
  ProjectionMetadata,
  ProjectionSectionMetadata,
} from "./projection-metadata.js";

export type ProjectionRefusal =
  | Exclude<ModelAdmission, { status: "checked" }>["reason"]
  | EnrichmentBuildRefusal;
export type ProjectionBuild =
  | {
      kind: "ready";
      generation: Neo4jGeneration;
      manifest: ProjectionManifest;
      counts: ProjectionCounts;
      changes: EnrichmentChanges;
    }
  | { kind: "refused"; reason: ProjectionRefusal };

export interface ProjectionCounts {
  documents: number;
  sections: number;
  unresolvedReferences: number;
  outsideAdmittedRoots: number;
  excludedTargets: number;
  brokenLinks: number;
  semantic: { status: "not-requested" } | { status: "checked"; admitted: number; rejected: number };
}

/** Content identity for the one active graph; no operator-selected index versions. */
export function projectionIndexIdentity(manifest: ProjectionManifest, rowsDigest: string): string {
  return sha256(
    JSON.stringify([
      "penny.kb.projection",
      manifest.corpusRevision,
      manifest.semantic?.fingerprint ?? null,
      rowsDigest,
      ...(manifest.enrichmentDigest ? [manifest.enrichmentDigest, manifest.semantic] : []),
    ])
  );
}

/** Stable direct lookup for an already validated corpus path; not path authorization. */
export function projectionDocumentId(path: string): string {
  return identity("document", path);
}

/** Verify a complete admitted original (or exact prior reconstruction) before slicing. No I/O. */
export function resolveProjectionSpan(
  source: { path: string; text: string },
  locator: SourceLocator
): string | null {
  if (
    source.path !== locator.path ||
    !source.text.isWellFormed() ||
    sha256(source.text) !== locator.digest ||
    !Number.isSafeInteger(locator.start) ||
    !Number.isSafeInteger(locator.end) ||
    locator.start < 0 ||
    locator.start > locator.end ||
    locator.end > source.text.length
  )
    return null;
  const span = source.text.slice(locator.start, locator.end);
  if (!span.isWellFormed()) return null;
  const actual = sourceCoordinates({ ...source, digest: locator.digest }).locate(
    locator.start,
    locator.end
  );
  return actual.byteStart === locator.byteStart &&
    actual.byteEnd === locator.byteEnd &&
    actual.startLine === locator.startLine &&
    actual.endLine === locator.endLine
    ? span
    : null;
}

export interface ProjectedSection {
  chunk: Neo4jChunk;
  metadata: ProjectionSectionMetadata;
}

/** Reconstruct historical evidence from all pages of one pinned document, not a current read. */
export function reconstructProjectionSource(
  document: Neo4jDocument,
  sections: readonly ProjectedSection[]
): { path: string; text: string } | null {
  if (sections.length === 0) return null;
  const ordered = [...sections].sort((a, b) => a.metadata.locator.start - b.metadata.locator.start);
  const parts: string[] = [];
  const seen = new Set<string>();
  let end = 0;
  for (const { chunk, metadata } of ordered) {
    const l = metadata.locator;
    if (
      metadata.id !== chunk.id ||
      seen.has(chunk.id) ||
      metadata.documentId !== document.id ||
      chunk.documentId !== document.id ||
      l.path !== document.path ||
      l.digest !== document.revision ||
      l.start !== end ||
      l.end !== end + chunk.text.length ||
      !chunk.text.isWellFormed()
    )
      return null;
    parts.push(chunk.text);
    seen.add(chunk.id);
    end = l.end;
  }
  const text = parts.join("");
  return sha256(text) === document.revision ? { path: document.path, text } : null;
}

function candidateOrder(a: ModelCandidate, b: ModelCandidate): number {
  function compareSpan(x: SourceLocator, y: SourceLocator): number {
    return compareText(x.path, y.path) || x.start - y.start || x.end - y.end;
  }
  return (
    compareSpan(
      "evidence" in a ? a.evidence.locator : a.from.locator,
      "evidence" in b ? b.evidence.locator : b.from.locator
    ) ||
    ("to" in a && "to" in b ? compareSpan(a.to.locator, b.to.locator) : 0) ||
    compareText(a.id, b.id)
  );
}

/** Re-derive all rows from current source and revalidated (never copied) annotations. */
export function buildProjection(
  corpus: CorpusCapture,
  batch?: ModelProposalBatch,
  previous: RetainedEnrichment = { annotations: [] }
): ProjectionBuild {
  if (batch && !enrichmentBatchFits(batch.proposalsJson))
    return { kind: "refused", reason: "batch-limit" };
  const prepared = prepareProvenanceGraph(corpus.documents, corpus.missingTargets);
  const { graph } = prepared;
  const model = prepared.admit(batch);
  if (batch && model.status !== "checked") return { kind: "refused", reason: model.reason };
  const reconciliation = reconcileEnrichment(
    prepared,
    previous,
    model.status === "checked" ? model : undefined
  );
  if (reconciliation.kind === "refused") return reconciliation;
  const { name, models, changes } = reconciliation;
  const candidates = [...reconciliation.candidates].sort((a, b) =>
    candidateOrder(a.candidate, b.candidate)
  );
  const enrichmentDigest = name === null ? null : sha256(name);
  const modelId = models[0];
  const manifest: ProjectionManifest = {
    kind: "manifest",
    worktreeId: corpus.worktreeId,
    corpusRevision: corpus.revision,
    semantic:
      enrichmentDigest && modelId !== undefined
        ? models.length === 1
          ? { modelId, fingerprint: enrichmentDigest }
          : { modelId: null, modelIds: [...models], fingerprint: enrichmentDigest }
        : null,
    ...(enrichmentDigest ? { enrichmentDigest } : {}),
  };

  const entities: Neo4jEntity[] =
    name === null ? [] : [{ kind: "entity", id: projectionEnrichmentId, name }];
  const edges: Neo4jEdge[] = [];
  const originals = new Map(graph.documents.map((source) => [source.path, source]));
  function sourceSpan({ path, start, end }: SourceLocator): string {
    const source = originals.get(path);
    if (!source) throw new Error("Projection source not admitted.");
    return source.text.slice(start, end);
  }
  function addEdge(
    kind: string,
    from: string,
    to: string,
    evidenceChunkId: string,
    meta: ProjectionEdgeMetadata
  ) {
    edges.push({ id: meta.id, kind, from, to, evidenceChunkId });
    entities.push(projectionCompanion(meta));
  }

  const documents = graph.documents.map(({ id, path, digest, locator, activation }) => {
    entities.push(projectionCompanion({ kind: "document", id, locator, activation }));
    return { kind: "document" as const, id, path, revision: digest };
  });
  const chunks = graph.sections.map(({ heading, ...section }) => {
    entities.push(projectionCompanion({ kind: "section", ...section }));
    const {
      id,
      documentId,
      locator: { startLine, endLine },
    } = section;
    return {
      kind: "chunk" as const,
      id,
      documentId,
      heading,
      startLine,
      endLine,
      text: sourceSpan(section.locator),
    };
  });

  const confirmations = new Map<
    string,
    { from: SupportedClaim; to: SupportedClaim; modelId: string }[]
  >();
  // A model edge identity is structural: section IDs + exact supported quotes + relation,
  // not a whole-file digest/offset. Occurrence distinguishes equal quotations in a section.
  const occurrences = new Map<string, number>();
  function modelEdgeId(kind: string, ...keys: readonly string[]): string {
    const key = identity("kb-edge", kind, ...keys);
    const ordinal = occurrences.get(key) ?? 0;
    occurrences.set(key, ordinal + 1);
    return `${key}:${ordinal}`;
  }
  const entityIds = new Set<string>();
  for (const { candidate, modelId } of candidates) {
    switch (candidate.kind) {
      case "explicit-confirmation": {
        const existing = confirmations.get(candidate.referenceId) ?? [];
        existing.push({ from: candidate.from, to: candidate.to, modelId });
        confirmations.set(candidate.referenceId, existing);
        break;
      }
      case "inferred": {
        const { from, to, relation } = candidate;
        const id = modelEdgeId(
          "inferred",
          from.sectionId,
          to.sectionId,
          sourceSpan(from.locator),
          sourceSpan(to.locator),
          relation
        );
        addEdge("inferred", from.sectionId, to.sectionId, from.sectionId, {
          kind: "inferred",
          id,
          from,
          to,
          relation,
          modelId,
        });
        break;
      }
      case "entity": {
        const { evidence } = candidate;
        const name = sourceSpan(evidence.locator).trim();
        const entityId = identity("entity", name);
        if (!entityIds.has(entityId)) {
          entities.push({ kind: "entity", id: entityId, name });
          entityIds.add(entityId);
        }
        const id = modelEdgeId(
          "entity-mention",
          evidence.sectionId,
          entityId,
          sourceSpan(evidence.locator)
        );
        addEdge("entity-mention", evidence.sectionId, entityId, evidence.sectionId, {
          kind: "entity-mention",
          id,
          evidence,
          modelId,
        });
        break;
      }
      case "span": {
        const { evidence } = candidate;
        const id = modelEdgeId("model-span", evidence.sectionId, sourceSpan(evidence.locator));
        addEdge(
          "model-span",
          evidence.sectionId,
          projectionMetadataId("edge", id),
          evidence.sectionId,
          { kind: "model-span", id, evidence, modelId }
        );
        break;
      }
    }
  }

  let unresolvedReferences = 0;
  let outsideAdmittedRoots = 0;
  let excludedTargets = 0;
  let brokenLinks = 0;
  for (const reference of graph.references) {
    const {
      from: { sectionId },
      target,
    } = reference;
    // A diagnostic is not a surviving explicit edge and cannot imply a route.
    const id =
      target.status === "resolved" ? reference.id : identity("kb-unresolved", reference.id);
    const to = target.status === "resolved" ? (target.sectionId ?? target.documentId) : sectionId;
    if (target.status === "unresolved") {
      unresolvedReferences++;
      if (target.reason === "outside-admitted-roots") outsideAdmittedRoots++;
      if (target.reason === "excluded-target") excludedTargets++;
      if (
        target.reason === "not-admitted" ||
        target.reason === "missing-anchor" ||
        target.reason === "undefined-reference"
      )
        brokenLinks++;
    }
    addEdge(
      target.status === "resolved" ? "explicit" : "unresolved-reference",
      sectionId,
      to,
      sectionId,
      { kind: "reference", id, reference, confirmations: confirmations.get(reference.id) ?? [] }
    );
  }
  const { generation, manifest: storedManifest } = sealProjection(manifest, {
    documents,
    chunks,
    entities,
    edges,
  });
  return {
    kind: "ready",
    manifest: storedManifest,
    changes,
    counts: {
      documents: documents.length,
      sections: chunks.length,
      unresolvedReferences,
      outsideAdmittedRoots,
      excludedTargets,
      brokenLinks,
      semantic:
        name !== null || model.status === "checked"
          ? {
              status: "checked",
              admitted: candidates.length,
              rejected: model.status === "checked" ? model.rejected.length : 0,
            }
          : { status: "not-requested" },
    },
    generation,
  };
}

/** Seal complete data rows, without a manifest row, for the existing graph publisher. */
export function sealProjection(
  manifest: ProjectionManifest,
  {
    documents,
    chunks,
    entities,
    edges,
  }: Pick<Neo4jGeneration, "documents" | "chunks" | "entities" | "edges">
) {
  // Hash deterministic data rows before adding the manifest (no self-reference).
  // A parser correction can change the graph with no change to the Markdown.
  const hash = createHash("sha256");
  for (const rows of [documents, chunks, entities, edges]) {
    hash.update("[");
    for (const row of rows) hash.update(JSON.stringify(row)).update("\n");
    hash.update("]");
  }
  const storedManifest = { ...manifest, rowsDigest: hash.digest("hex") };
  return {
    manifest: storedManifest,
    generation: {
      schemaVersion: 1,
      indexIdentity: projectionIndexIdentity(storedManifest, storedManifest.rowsDigest),
      documents,
      chunks,
      entities: [projectionCompanion(storedManifest), ...entities],
      edges,
    } satisfies Neo4jGeneration,
  };
}
