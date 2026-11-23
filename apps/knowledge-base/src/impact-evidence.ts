import { isEligibleMarkdownPath } from "./corpus-path.js";
import type { CorpusDocument } from "./corpus.js";
import {
  Neo4jError,
  type Neo4jEdge,
  type Neo4jPage,
  type Neo4jPageRequest,
  type Neo4jSelection,
} from "./neo4j.js";
import {
  projectionDocumentId,
  projectionMetadataId,
  readProjectionMetadata,
  readRetainedMetadata,
  reconstructProjectionSource,
  type ProjectedSection,
} from "./projection.js";
import { contains, sourceCoordinates } from "./provenance-source.js";
import { fragmentLookup } from "./provenance-anchors.js";
import type { SourceLocator } from "./provenance.js";
import type {
  ImpactBrokenLink,
  ImpactPassage,
  ImpactPresentEndpoint,
  ImpactReadPorts,
  ImpactRelationEvidence,
} from "./impact-types.js";

export const isImpactPath = isEligibleMarkdownPath;

export class UnverifiedEvidence extends Error {}

function requireEvidence(value: unknown): asserts value {
  if (!value) throw new UnverifiedEvidence();
}

interface ImpactDocument {
  id: string;
  source: CorpusDocument;
  activation: ImpactPassage["activation"];
  locate: ReturnType<typeof sourceCoordinates>["locate"];
  sections: ReadonlyMap<string, ProjectedSection>;
}

export interface ObservedRelation extends ImpactRelationEvidence {
  kind: "explicit" | "inferred";
}

function sameLocator(left: SourceLocator, right: SourceLocator) {
  return (
    left.path === right.path &&
    left.digest === right.digest &&
    left.start === right.start &&
    left.end === right.end &&
    left.byteStart === right.byteStart &&
    left.byteEnd === right.byteEnd &&
    left.startLine === right.startLine &&
    left.endLine === right.endLine
  );
}

/** One invocation, one fenced selection. Never uses row paths for disk I/O. */
export class ImpactGeneration {
  private readonly documents = new Map<string, ImpactDocument | null>();
  private readonly adjacency = new Map<string, Neo4jEdge[]>();
  private readonly version: ImpactPassage["version"];
  private readonly generationId: string;

  constructor(
    private readonly reader: ReturnType<ImpactReadPorts["reader"]>,
    private readonly selection: Neo4jSelection,
    private readonly pageSize: number,
    private readonly signal: AbortSignal | undefined,
    private readonly originals?: ReadonlyMap<string, CorpusDocument>,
    private readonly missingTargets?: ReadonlySet<string>
  ) {
    this.version = selection.mode === "current" ? "current" : "historical";
    this.generationId = selection.mode === "current" ? selection.headId : selection.previousId;
  }

  private async *pages<T extends { id: string }>(
    read: (request: Neo4jPageRequest) => Promise<Neo4jPage<T>>
  ): AsyncGenerator<T> {
    let cursor: string | undefined;
    for (;;) {
      const { items, nextAfter } = await read({ limit: this.pageSize, after: cursor });
      requireEvidence(items.length <= this.pageSize);
      let last = cursor ?? "";
      for (const item of items) {
        requireEvidence(item.id > last);
        last = item.id;
        yield item;
      }
      if (nextAfter === null) return;
      requireEvidence(items.length === this.pageSize && nextAfter === last && nextAfter !== cursor);
      cursor = nextAfter;
    }
  }

  private async item(id: string) {
    const item = await this.reader.getItem(this.selection, id, this.signal);
    requireEvidence(!item || item.id === id);
    return item;
  }

  private async metadata(scope: "item" | "edge", id: string) {
    const item = await this.item(projectionMetadataId(scope, id));
    return this.selection.mode === "previous"
      ? readRetainedMetadata(item)
      : readProjectionMetadata(item);
  }

  async documentAt(path: string): Promise<ImpactDocument | null> {
    const document = await this.document(projectionDocumentId(path));
    requireEvidence(!document || document.source.path === path);
    requireEvidence(!this.originals?.has(path) || document);
    return document;
  }

  private async document(id: string): Promise<ImpactDocument | null> {
    const cached = this.documents.get(id);
    if (cached !== undefined) return cached;
    const item = await this.item(id);
    if (!item) {
      this.documents.set(id, null);
      return null;
    }
    requireEvidence(
      item.kind === "document" && isImpactPath(item.path) && projectionDocumentId(item.path) === id
    );
    const meta = await this.metadata("item", id);
    requireEvidence(meta?.kind === "document");
    const sections = new Map<string, ProjectedSection>();
    for await (const chunk of this.pages((page) =>
      this.reader.chunks(this.selection, id, page, this.signal)
    )) {
      const metadata = await this.metadata("item", chunk.id);
      requireEvidence(
        metadata?.kind === "section" && metadata.documentId === id && chunk.documentId === id
      );
      sections.set(chunk.id, { chunk, metadata });
    }
    const source = this.originals
      ? this.originals.get(item.path)
      : reconstructProjectionSource(item, [...sections.values()]);
    requireEvidence(source && (!("digest" in source) || source.digest === item.revision));
    const original = { path: source.path, text: source.text, digest: item.revision };
    const { locate } = sourceCoordinates(original);
    requireEvidence(
      sameLocator(meta.locator, locate(0, original.text.length)) && sections.size > 0
    );
    const ordered = [...sections.values()].sort(
      (a, b) => a.metadata.locator.start - b.metadata.locator.start
    );
    let end = 0;
    for (const { chunk, metadata } of ordered) {
      const l = metadata.locator;
      requireEvidence(
        l.start === end &&
          l.end === end + chunk.text.length &&
          l.end <= original.text.length &&
          (l.end > l.start || (sections.size === 1 && original.text.length === 0)) &&
          sameLocator(l, locate(l.start, l.end)) &&
          contains(metadata.scope, l) &&
          metadata.scope.end <= original.text.length &&
          sameLocator(metadata.scope, locate(metadata.scope.start, metadata.scope.end)) &&
          l.startLine === chunk.startLine &&
          l.endLine === chunk.endLine &&
          original.text.slice(l.start, l.end) === chunk.text &&
          chunk.text.isWellFormed()
      );
      end = l.end;
    }
    requireEvidence(end === original.text.length);
    const result = { id, source: original, activation: meta.activation, locate, sections };
    this.documents.set(id, result);
    return result;
  }

  private async section(id: string) {
    const chunk = await this.item(id);
    requireEvidence(chunk?.kind === "chunk");
    const doc = await this.document(chunk.documentId);
    const section = doc?.sections.get(id);
    requireEvidence(doc && section && section.chunk.text === chunk.text);
    return { doc, metadata: section.metadata };
  }

  private cite(doc: ImpactDocument, endpointId: string, locator: SourceLocator): ImpactPassage {
    requireEvidence(
      locator.start <= locator.end &&
        locator.end <= doc.source.text.length &&
        sameLocator(locator, doc.locate(locator.start, locator.end))
    );
    const text = doc.source.text.slice(locator.start, locator.end);
    requireEvidence(text.isWellFormed());
    return {
      version: this.version,
      generationId: this.generationId,
      documentId: doc.id,
      endpointId,
      locator,
      text,
      activation: doc.activation,
    };
  }

  async incident(doc: ImpactDocument): Promise<Neo4jEdge[]> {
    const edges = new Map<string, Neo4jEdge>();
    for (const id of [doc.id, ...doc.sections.keys()]) {
      let items = this.adjacency.get(id);
      if (!items) {
        items = [];
        for await (const edge of this.pages((page) =>
          this.reader.neighbors(this.selection, id, page, this.signal)
        )) {
          requireEvidence(edge.from === id || edge.to === id);
          items.push(edge);
        }
        this.adjacency.set(id, items);
      }
      for (const edge of items) edges.set(edge.id, edge);
    }
    return [...edges.values()];
  }

  async relation(edge: Neo4jEdge): Promise<ObservedRelation | null> {
    if (edge.kind !== "explicit" && edge.kind !== "inferred") return null;
    const meta = await this.metadata("edge", edge.id);
    requireEvidence(edge.evidenceChunkId === edge.from);
    const from = await this.section(edge.from);
    if (edge.kind === "inferred") {
      requireEvidence(
        meta?.kind === "inferred" &&
          meta.from.sectionId === edge.from &&
          meta.to.sectionId === edge.to
      );
      const to = await this.section(edge.to);
      requireEvidence(
        contains(from.metadata.locator, meta.from.locator) &&
          contains(to.metadata.locator, meta.to.locator)
      );
      return {
        kind: edge.kind,
        edgeId: edge.id,
        from: this.cite(from.doc, edge.from, meta.from.locator),
        to: this.cite(to.doc, edge.to, meta.to.locator),
        relation: meta.relation,
      };
    }
    requireEvidence(meta?.kind === "reference" && meta.reference.id === edge.id);
    const { reference } = meta;
    const { target } = reference;
    requireEvidence(
      reference.from.sectionId === edge.from &&
        target.status === "resolved" &&
        (target.sectionId ?? target.documentId) === edge.to &&
        contains(from.metadata.locator, reference.from.locator)
    );
    const to = await this.document(target.documentId);
    const targetScope =
      target.sectionId === null
        ? to?.locate(0, to.source.text.length)
        : to?.sections.get(target.sectionId)?.metadata.scope;
    requireEvidence(
      to &&
        targetScope &&
        sameLocator(targetScope, target.locator) &&
        to.activation === target.activation
    );
    if (reference.route)
      requireEvidence(
        contains(reference.route.locator, reference.from.locator) &&
          contains(from.metadata.locator, reference.route.locator)
      );
    return {
      kind: edge.kind,
      edgeId: edge.id,
      from: this.cite(from.doc, edge.from, reference.route?.locator ?? reference.from.locator),
      to: this.cite(to, edge.to, target.locator),
      definition: reference.definition
        ? this.cite(from.doc, from.doc.id, reference.definition)
        : undefined,
      modality: reference.route?.modality,
    };
  }

  async brokenLink(edge: Neo4jEdge): Promise<ImpactBrokenLink | null> {
    if (edge.kind !== "unresolved-reference") return null;
    const meta = await this.metadata("edge", edge.id);
    requireEvidence(
      meta?.kind === "reference" &&
        meta.reference.target.status === "unresolved" &&
        meta.reference.from.sectionId === edge.from &&
        edge.from === edge.to &&
        edge.evidenceChunkId === edge.from
    );
    const { reason, path, fragment } = meta.reference.target;
    if (
      reason !== "not-admitted" &&
      reason !== "missing-anchor" &&
      reason !== "undefined-reference"
    )
      return null;
    // A graph row cannot promote an excluded destination into a verified missing file.
    const targetPath = isImpactPath(path) ? path : null;
    if (reason === "not-admitted")
      requireEvidence(targetPath !== null && this.missingTargets?.has(targetPath));
    if (reason === "missing-anchor") {
      requireEvidence(targetPath !== null && fragment !== null && this.originals?.has(targetPath));
      const target = await this.documentAt(targetPath);
      requireEvidence(target);
      const findFragment = fragmentLookup(
        [...target.sections.values()].map(({ chunk, metadata }) => ({
          heading: chunk.heading,
          anchor: metadata.anchor,
        }))
      );
      requireEvidence(!findFragment(fragment));
    }
    const { doc, metadata } = await this.section(edge.from);
    requireEvidence(contains(metadata.locator, meta.reference.from.locator));
    return {
      kind: "broken-link",
      edgeId: edge.id,
      assessment: "confirmed-link-resolution-failure",
      reason,
      why: "The current authored reference does not resolve in the admitted projection. Check the intended destination in the originals.",
      from: this.cite(doc, edge.from, meta.reference.from.locator),
      definition: meta.reference.definition
        ? this.cite(doc, doc.id, meta.reference.definition)
        : undefined,
      targetPath,
      fragment: targetPath === null ? null : fragment,
    };
  }

  async present(old: ImpactPassage, renameTo?: string): Promise<ImpactPresentEndpoint> {
    const path = renameTo ?? old.locator.path;
    const doc = await this.documentAt(path);
    if (!doc) return { status: "not-admitted", path };
    const section = doc.sections.get(old.endpointId);
    const scope = section?.metadata.scope ?? doc.locate(0, doc.source.text.length);
    const quote = old.text;
    const start = quote.length === 0 ? -1 : doc.source.text.indexOf(quote, scope.start);
    const next = start === -1 ? -1 : doc.source.text.indexOf(quote, start + 1);
    if (
      start !== -1 &&
      start + quote.length <= scope.end &&
      (next === -1 || next + quote.length > scope.end)
    ) {
      // A quote recovered across a rename/heading change does not imply the same section ID.
      const endpoint = section?.chunk.id ?? doc.id;
      return {
        status: "quote-retained",
        passage: this.cite(doc, endpoint, doc.locate(start, start + quote.length)),
      };
    }
    if (section || old.endpointId === old.documentId) {
      return {
        status: "context-only",
        passage: this.cite(doc, section?.chunk.id ?? doc.id, scope),
      };
    }
    return { status: "no-matching-passage", path, documentId: doc.id, digest: doc.source.digest };
  }
}

export function isHistoricalEvidenceFailure(error: unknown): boolean {
  return (
    error instanceof UnverifiedEvidence ||
    (error instanceof Neo4jError &&
      ["stale", "invalid-response", "unavailable", "busy", "timeout", "query-failed"].includes(
        error.code
      ))
  );
}
