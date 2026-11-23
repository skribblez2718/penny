import type { CorpusCapture, CorpusDocument } from "./corpus.js";
import { Neo4jError, type Neo4jEdge } from "./neo4j.js";
import {
  projectionDocumentId,
  projectionMetadataId,
  readProjectionMetadata,
} from "./projection.js";
import { contains, identity, sourceCoordinates } from "./provenance-source.js";
import type { Activation, Section, SourceDocument, SourceLocator } from "./provenance-types.js";
import type { RouteReader, RouteSelection } from "./route-neo4j.js";

// One ordered adjacency page per oversized section, without chasing a continuation.
const MODEL_SPAN_EDGE_LIMIT = 8;

export function invalidEvidence(): never {
  throw new Neo4jError("invalid-response");
}

export function sourceActivation(path: string): Activation {
  return path.startsWith("docs/penny/") && path !== "docs/penny/AGENTS.md"
    ? "trusted-trigger-required"
    : "discovery-only";
}

// Discovery can point to a gated protocol, but only the trusted source-read gate
// can release its prose. The optional trigger callback is never used to rank it.
export function triggerStatus(activation: Activation) {
  return activation === "trusted-trigger-required" ? "not-verified-by-discovery" : "not-a-protocol";
}

function clip(text: string | null, limit = 500): string | null {
  if (text === null || text.length <= limit) return text;
  const preview = text.slice(0, limit).replace(/[\uD800-\uDBFF]$/u, "");
  return `${preview}… [preview only]`;
}

export function createRouteEvidence(
  corpus: CorpusCapture,
  reader: RouteReader,
  selection: RouteSelection,
  signal: AbortSignal
) {
  const sources = new Map(corpus.documents.map((doc) => [doc.path, doc]));
  const coordinates = new Map<string, ReturnType<typeof sourceCoordinates>>();
  const items = new Map<string, Awaited<ReturnType<RouteReader["getItem"]>>>();
  async function item(id: string) {
    if (!items.has(id)) items.set(id, await reader.getItem(selection, id, signal));
    const value = items.get(id) ?? null;
    if (value && value.id !== id) return invalidEvidence();
    return value;
  }
  function span(locator: SourceLocator) {
    const doc = sources.get(locator.path);
    if (
      !doc ||
      doc.digest !== locator.digest ||
      locator.start > locator.end ||
      locator.end > doc.text.length
    )
      return invalidEvidence();
    let coords = coordinates.get(doc.path);
    if (!coords) {
      coords = sourceCoordinates(doc);
      coordinates.set(doc.path, coords);
    }
    const actual = coords.locate(locator.start, locator.end);
    const text = doc.text.slice(locator.start, locator.end);
    if (
      actual.startLine !== locator.startLine ||
      actual.endLine !== locator.endLine ||
      actual.byteStart !== locator.byteStart ||
      actual.byteEnd !== locator.byteEnd ||
      !text.isWellFormed()
    )
      return invalidEvidence();
    return { doc, text };
  }
  async function document(path: string): Promise<SourceDocument | null> {
    const doc = sources.get(path);
    const id = projectionDocumentId(path);
    const row = await item(id);
    if (!row && !doc) return null;
    if (!doc || row?.kind !== "document" || row.path !== path || row.revision !== doc.digest)
      return invalidEvidence();
    const meta = readProjectionMetadata(await item(projectionMetadataId("item", id)));
    if (
      meta?.kind !== "document" ||
      meta.id !== id ||
      meta.locator.path !== path ||
      meta.locator.start !== 0 ||
      meta.locator.end !== doc.text.length ||
      meta.activation !== sourceActivation(path)
    )
      return invalidEvidence();
    span(meta.locator);
    return { ...doc, id, locator: meta.locator, activation: meta.activation, sectionIds: [] };
  }
  async function section(
    id: string,
    required: true
  ): Promise<{ section: Section; doc: SourceDocument }>;
  async function section(
    id: string,
    required?: false
  ): Promise<{ section: Section; doc: SourceDocument } | null>;
  async function section(id: string, required = false) {
    const row = await item(id);
    if (!row && !required) return null;
    if (row?.kind !== "chunk") return invalidEvidence();
    const meta = readProjectionMetadata(await item(projectionMetadataId("item", id)));
    if (
      meta?.kind !== "section" ||
      meta.id !== id ||
      meta.documentId !== row.documentId ||
      row.startLine !== meta.locator.startLine ||
      row.endLine !== meta.locator.endLine ||
      !contains(meta.scope, meta.locator) ||
      span(meta.locator).text !== row.text
    )
      return invalidEvidence();
    span(meta.scope);
    if (meta.headingLocator) {
      if (!contains(meta.locator, meta.headingLocator)) return invalidEvidence();
      span(meta.headingLocator);
    }
    const doc = await document(meta.locator.path);
    if (doc?.id !== row.documentId) return invalidEvidence();
    const { kind: _kind, ...rest } = meta;
    return { section: { ...rest, heading: row.heading }, doc };
  }
  async function claim(sectionId: string, locator: SourceLocator, activation?: Activation) {
    const evidence = await section(sectionId, true);
    if (
      !contains(evidence.section.locator, locator) ||
      (activation !== undefined && activation !== evidence.doc.activation)
    )
      return invalidEvidence();
    return { locator, ...span(locator), activation: evidence.doc.activation };
  }
  async function relationship(edge: Neo4jEdge) {
    const meta = readProjectionMetadata(await item(projectionMetadataId("edge", edge.id)));
    if (!meta || !("id" in meta) || meta.id !== edge.id) return invalidEvidence();
    const direction = { id: edge.id, kind: edge.kind, from: edge.from, to: edge.to };
    if (meta.kind === "reference") {
      const { reference: ref } = meta;
      const { from, target, route, definition } = ref;
      if (edge.from !== from.sectionId || edge.evidenceChunkId !== from.sectionId)
        return invalidEvidence();
      const source = await claim(from.sectionId, from.locator);
      let targetId = from.sectionId;
      if (target.status === "resolved") {
        const doc = await document(target.locator.path);
        if (doc?.id !== target.documentId || doc.activation !== target.activation)
          return invalidEvidence();
        const expected = target.sectionId
          ? (await section(target.sectionId, true)).section.scope
          : doc.locator;
        if (!contains(expected, target.locator) || !contains(target.locator, expected))
          return invalidEvidence();
        span(target.locator);
        targetId = target.sectionId ?? target.documentId;
      }
      if (
        edge.to !== targetId ||
        edge.kind !== (target.status === "resolved" ? "explicit" : "unresolved-reference") ||
        edge.id !== (target.status === "resolved" ? ref.id : identity("kb-unresolved", ref.id))
      )
        return invalidEvidence();
      if (definition) span(definition);
      const activation = target.status === "resolved" ? target.activation : null;
      let authored = null;
      if (route) {
        if (!contains(route.locator, from.locator)) return invalidEvidence();
        const support = span(route.locator);
        authored = {
          modality: route.modality,
          applicability: "not-evaluated",
          scope: source.activation === "discovery-only" ? clip(route.scope) : null,
          locator: route.locator,
          quotation: source.activation === "discovery-only" ? clip(support.text, 750) : null,
        };
      }
      return {
        ...direction,
        referenceId: ref.id,
        reason: "authored reference",
        syntax: ref.syntax,
        source: from.locator,
        definition,
        authored,
        target:
          target.status === "resolved"
            ? { status: target.status, locator: target.locator, sectionId: target.sectionId }
            : { status: target.status, reason: target.reason },
        trigger: activation === null ? "unresolved" : triggerStatus(activation),
      };
    }
    if (meta.kind === "inferred") {
      if (
        edge.kind !== meta.kind ||
        edge.from !== meta.from.sectionId ||
        edge.to !== meta.to.sectionId ||
        edge.evidenceChunkId !== edge.from
      )
        return invalidEvidence();
      await claim(meta.from.sectionId, meta.from.locator, meta.from.activation);
      await claim(meta.to.sectionId, meta.to.locator, meta.to.activation);
      return {
        ...direction,
        reason: "model-inferred lead; not an authored route",
        source: meta.from.locator,
        target: { locator: meta.to.locator },
        trigger: triggerStatus(meta.to.activation),
      };
    }
    if (meta.kind === "entity-mention" || meta.kind === "model-span") {
      const { evidence } = meta;
      if (
        edge.kind !== meta.kind ||
        edge.from !== evidence.sectionId ||
        edge.evidenceChunkId !== edge.from
      )
        return invalidEvidence();
      const support = await claim(evidence.sectionId, evidence.locator, evidence.activation);
      if (meta.kind === "entity-mention") {
        const entity = await item(edge.to);
        if (
          entity?.kind !== "entity" ||
          entity.id !== identity("entity", entity.name) ||
          entity.name !== support.text.trim()
        )
          return invalidEvidence();
        return {
          ...direction,
          reason: "supported mention; not an authored route",
          source: evidence.locator,
          trigger: triggerStatus(evidence.activation),
        };
      }
      if (edge.to !== projectionMetadataId("edge", edge.id)) return invalidEvidence();
      return {
        ...direction,
        reason: "supported model span; not an authored route",
        source: evidence.locator,
        trigger: triggerStatus(evidence.activation),
      };
    }
    return invalidEvidence();
  }
  async function modelExcerpt(sectionId: string, fits: (text: string) => boolean) {
    const page = await reader.neighbors(
      selection,
      sectionId,
      { limit: MODEL_SPAN_EDGE_LIMIT },
      signal
    );
    for (const edge of page.items) {
      if (edge.kind !== "model-span") continue;
      if (edge.from !== sectionId) return invalidEvidence();
      const link = await relationship(edge);
      if (link.trigger !== "not-a-protocol") return invalidEvidence();
      const { text } = span(link.source);
      // The published edge ID binds its section and exact quote, plus an occurrence ordinal.
      const key = `${identity("kb-edge", "model-span", sectionId, text)}:`;
      if (!edge.id.startsWith(key) || !/^(0|[1-9][0-9]*)$/u.test(edge.id.slice(key.length)))
        return invalidEvidence();
      if (fits(text)) return { locator: link.source, text };
    }
    return null;
  }
  return { item, document, section, relationship, modelExcerpt };
}

export type RouteEvidence = ReturnType<typeof createRouteEvidence>;
export type RouteRelationship = Awaited<ReturnType<RouteEvidence["relationship"]>>;
export type RouteSource = Pick<CorpusDocument, "path" | "digest">;

export function sectionLead(section: Section, activation: Activation) {
  return {
    id: section.id,
    locator: section.locator,
    scope: section.scope,
    heading: activation === "discovery-only" ? clip(section.heading) : null,
    headingLocator: section.headingLocator,
    anchor: activation === "discovery-only" ? clip(section.anchor) : null,
    parentId: section.parentId,
    previousId: section.previousId,
    nextId: section.nextId,
    trigger: triggerStatus(activation),
  };
}
