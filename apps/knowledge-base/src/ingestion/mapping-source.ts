import type { CorpusCapture, CorpusDocument } from "../corpus.js";
import type {
  Neo4jChunk,
  Neo4jDocument,
  Neo4jEntity,
  Neo4jGeneration,
  Neo4jItem,
} from "../neo4j.js";
import {
  buildProjection,
  projectionManifestId,
  projectionMetadataId,
  readProjectionMetadata,
  type ProjectionManifest,
} from "../projection.js";
import { documentActivation, identity, sha256 } from "../provenance-source.js";
import type { SourceLocator } from "../provenance-types.js";
import { captureInventory, type CaptureManifest } from "./capture.js";
import type { CorpusSnapshot, PortionSource } from "./publication-qualification.js";
import type { RevisionRecord } from "./reviews.js";

/** Independent, already authorized in-memory originals. Never resolves or installs a package. */
export interface InventoryMappingCapture {
  readonly target: string;
  readonly manifest: CaptureManifest;
  readonly originals: unknown;
}

export type MappingCapture = CorpusCapture | InventoryMappingCapture;

type BaseRows = Pick<Neo4jGeneration, "documents" | "chunks" | "entities" | "edges">;
interface SourceRows {
  readonly original: CorpusDocument;
  readonly document: Neo4jDocument;
  readonly companion: Neo4jEntity;
  readonly qualification?: { readonly root: string; readonly version: string };
}
interface SectionRows {
  readonly chunk: Neo4jChunk;
  readonly companion: Neo4jEntity;
  readonly locator: SourceLocator;
}

function incumbent(capture: CorpusCapture) {
  const built = buildProjection(capture);
  if (built.kind !== "ready") return null;
  const { generation: base, manifest } = built;
  const originals = new Map(capture.documents.map((original) => [original.path, original]));
  const companions = new Map(base.entities.map((row) => [row.id, row]));
  const sources: SourceRows[] = [];
  const sections: SectionRows[] = [];
  for (const document of base.documents) {
    const original = originals.get(document.path);
    const companion = companions.get(projectionMetadataId("item", document.id));
    if (!original || !companion) return null;
    sources.push({ original, document, companion });
  }
  for (const chunk of base.chunks) {
    const companion = companions.get(projectionMetadataId("item", chunk.id));
    const meta = readProjectionMetadata(companion ?? null);
    if (!companion || meta?.kind !== "section" || meta.documentId !== chunk.documentId) return null;
    sections.push({ chunk, companion, locator: meta.locator });
  }
  return { corpusPin: capture.revision, manifest, base, sources, sections };
}

function captured({ target, manifest: admitted, originals }: InventoryMappingCapture) {
  const captured = captureInventory(admitted, originals);
  // Match the candidate processor's capture pin, including vocabulary membership; only
  // factual originals become graph rows. The legacy projection manifest requires a digest.
  const corpusPin = identity(
    "candidate-capture-v1",
    admitted.kind,
    captured.documents.map(({ id }) => id)
  );
  const manifest: ProjectionManifest = {
    kind: "manifest",
    worktreeId: target,
    corpusRevision: sha256(corpusPin),
    semantic: null,
  };
  function companion(id: string, metadata: object): Neo4jEntity {
    return {
      kind: "entity",
      id: projectionMetadataId("item", id),
      name: JSON.stringify({ metadata }),
    };
  }
  const sources: SourceRows[] = [];
  const sections: SectionRows[] = [];
  const factual = new Map<string, CorpusDocument>();
  for (const original of captured.documents) {
    const { id, path, digest, locator, pin } = original;
    if (pin.role !== "source") continue;
    if (
      pin.key.namespace === "penny" &&
      (path === "docs/agents/glossary.md" || path.startsWith("docs/agents/vocabulary/"))
    )
      return null;
    factual.set(id, original);
    // The fixed Neo4j path field rejects package: qualified keys. Store an opaque,
    // non-openable row address; the companion retains the exact original key and pin.
    const document: Neo4jDocument = {
      kind: "document",
      id,
      path: `ingestion/${id.replace(":", "/")}`,
      revision: digest,
    };
    const qualification =
      pin.key.namespace === "package"
        ? { root: pin.key.packageName, version: pin.key.packageVersion }
        : { root: pin.key.namespace, version: pin.revision };
    sources.push({
      original,
      document,
      companion: companion(id, { kind: "captured-document", id, pin, locator }),
      qualification,
    });
  }
  for (const section of captured.sections) {
    const { id, documentId, heading, locator } = section;
    const original = factual.get(documentId);
    if (!original) continue;
    const { start, end, startLine, endLine } = locator;
    sections.push({
      chunk: {
        kind: "chunk",
        id,
        documentId,
        heading,
        startLine,
        endLine,
        text: original.text.slice(start, end),
      },
      companion: companion(id, { kind: "captured-section", ...section }),
      locator,
    });
  }
  const base: BaseRows = {
    documents: sources.map(({ document }) => document),
    chunks: sections.map(({ chunk }) => chunk),
    entities: [...sources, ...sections].map(({ companion }) => companion),
    edges: [],
  };
  return { corpusPin, manifest, base, sources, sections };
}

/** Pure fixture/isolated source projection with the same pins on staging and readback. */
export function prepareMappingSources(capture: MappingCapture) {
  let prepared;
  try {
    prepared = "manifest" in capture ? captured(capture) : incumbent(capture);
  } catch {
    return null;
  }
  if (
    !prepared ||
    !/^[a-f0-9]{64}$/u.test(prepared.manifest.worktreeId) ||
    !/^[a-f0-9]{64}$/u.test(prepared.manifest.corpusRevision)
  )
    return null;
  const { corpusPin, manifest, sources, sections, base } = prepared;
  const byId = new Map(sources.map((source) => [source.document.id, source]));
  const byPath = new Map(sources.map((source) => [source.original.path, source]));
  const portions = new Map(
    sections.map((section) => [
      section.chunk.id,
      { ...section, digest: sha256(section.chunk.text) },
    ])
  );

  function covers(corpus: CorpusSnapshot): boolean {
    return (
      corpus.revision === corpusPin &&
      corpus.originals.length === sources.length &&
      corpus.originals.every((original) => {
        const source = byId.get(original.id);
        return (
          source?.document.revision === original.sha256 &&
          (!source.qualification ||
            (source.qualification.root === original.root &&
              source.qualification.version === original.version)) &&
          original.portions.every(({ id, sha256 }) => {
            const pinned = portions.get(id);
            return pinned?.chunk.documentId === original.id && pinned.digest === sha256;
          })
        );
      })
    );
  }

  function evidenceFor(portionId: string, source: PortionSource, revision: RevisionRecord) {
    const portion = portions.get(portionId);
    const anchor = byId.get(source.originalId);
    if (
      !portion ||
      !anchor ||
      portion.chunk.documentId !== anchor.document.id ||
      anchor.document.revision !== source.originalSha256 ||
      portion.digest !== source.portionSha256 ||
      documentActivation(anchor.original.path) !== "discovery-only"
    )
      return null;
    const included = new Set([anchor]);
    for (const quote of Object.values(revision.evidence).flat()) {
      const current = byPath.get(quote.path);
      if (
        !current ||
        documentActivation(quote.path) !== "discovery-only" ||
        current.original.digest !== quote.digest ||
        current.original.text.slice(quote.start, quote.end) !== quote.quote
      )
        return null;
      included.add(current);
    }
    const { locator } = portion;
    if (
      revision.disposition !== "withdraw" &&
      !revision.evidence.support.some(
        (quote) =>
          quote.path === locator.path &&
          quote.digest === locator.digest &&
          quote.start >= locator.start &&
          quote.end <= locator.end
      )
    )
      return null;
    const rows: Neo4jItem[] = [portion.chunk, portion.companion];
    for (const { document, companion } of included) rows.push(document, companion);
    return { locator, rows };
  }
  return {
    corpusPin,
    manifest,
    base: { ...base, entities: base.entities.filter(({ id }) => id !== projectionManifestId) },
    covers,
    evidenceFor,
  };
}
