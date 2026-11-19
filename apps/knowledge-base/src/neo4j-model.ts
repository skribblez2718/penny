import { Buffer } from "node:buffer";

export type Neo4jErrorCode =
  | "invalid-input"
  | "limit"
  | "busy"
  | "timeout"
  | "cancelled"
  | "unavailable"
  | "refused"
  | "query-failed"
  | "invalid-response"
  | "stale";

const messages: Record<Neo4jErrorCode, string> = {
  "invalid-input": "Invalid local graph configuration, selector, or generation.",
  limit: "Local graph operation exceeded its configured bound.",
  busy: "Local graph client is at capacity.",
  timeout: "Local graph operation timed out.",
  cancelled: "Local graph operation was cancelled.",
  unavailable: "Local Neo4j did not provide a usable connection.",
  refused: "Local Neo4j refused authentication or permission.",
  "query-failed": "Local Neo4j rejected the fixed graph operation.",
  "invalid-response": "Local Neo4j returned an unexpected response or graph state.",
  stale: "The selected graph generation or corpus identity is no longer eligible for this read.",
};

export class Neo4jError extends Error {
  constructor(readonly code: Neo4jErrorCode) {
    super(messages[code]);
    this.name = "Neo4jError";
  }
}

export interface Neo4jDocument {
  kind: "document";
  id: string;
  path: string;
  revision: string;
}

export interface Neo4jChunk {
  kind: "chunk";
  id: string;
  documentId: string;
  heading: string | null;
  startLine: number;
  endLine: number;
  text: string;
}

export interface Neo4jEntity {
  kind: "entity";
  id: string;
  name: string;
}

export type Neo4jItem = Neo4jDocument | Neo4jChunk | Neo4jEntity;

export interface Neo4jEdge {
  id: string;
  from: string;
  to: string;
  kind: string;
  evidenceChunkId: string;
}

/** A complete projection of an admitted snapshot, not proof of corpus admission or freshness. */
export interface Neo4jGeneration {
  schemaVersion: 1;
  indexIdentity: string;
  documents: readonly Neo4jDocument[];
  chunks: readonly Neo4jChunk[];
  entities: readonly Neo4jEntity[];
  edges: readonly Neo4jEdge[];
}

export interface Neo4jGenerationRef {
  generationId: string;
  indexIdentity: string;
}

export function invalid(): never {
  throw new Neo4jError("invalid-input");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) invalid();
  return value;
}

export function array(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) invalid();
  return value;
}

export function integer(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max)
    invalid();
  return value;
}

export function digest(value: unknown): string {
  if (typeof value !== "string" || value.length !== 64 || !/^[a-f0-9]{64}$/.test(value)) invalid();
  return value;
}

export function generationId(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length !== 36 ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
  )
    invalid();
  return value;
}

export function itemId(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 512 ||
    /[^A-Za-z0-9._:/#@+-]/.test(value)
  )
    invalid();
  return value;
}

function text(value: unknown): string {
  if (typeof value !== "string" || /\p{Surrogate}/u.test(value)) invalid();
  return value;
}

function path(value: unknown): string {
  const result = text(value);
  if (
    /[\\:\p{Cc}]/u.test(result) ||
    result.split("/").some((part) => part === "" || part === "." || part === "..")
  )
    invalid();
  return result;
}

export function item(value: unknown): Neo4jItem {
  const row = record(value);
  const id = itemId(row.id);
  switch (row.kind) {
    case "document":
      return { kind: "document", id, path: path(row.path), revision: digest(row.revision) };
    case "chunk": {
      const startLine = integer(row.startLine, 1);
      return {
        kind: "chunk",
        id,
        documentId: itemId(row.documentId),
        heading: row.heading === null ? null : text(row.heading),
        startLine,
        endLine: integer(row.endLine, startLine),
        text: text(row.text),
      };
    }
    case "entity": {
      const name = text(row.name);
      if (!name.trim()) invalid();
      return { kind: "entity", id, name };
    }
    default:
      return invalid();
  }
}

export function edge(value: unknown): Neo4jEdge {
  const row = record(value);
  return {
    id: itemId(row.id),
    from: itemId(row.from),
    to: itemId(row.to),
    kind: itemId(row.kind),
    evidenceChunkId: itemId(row.evidenceChunkId),
  };
}

export function generationRef(value: unknown): Neo4jGenerationRef {
  const row = record(value);
  return { generationId: generationId(row.generationId), indexIdentity: digest(row.indexIdentity) };
}

/** Copy only modeled properties and bound work before serializing the request. */
export function generation(value: unknown, maxRecords: number, maxBytes: number): Neo4jGeneration {
  const row = record(value);
  if (row.schemaVersion !== 1) invalid();
  const indexIdentity = digest(row.indexIdentity);
  const input = [array(row.documents), array(row.chunks), array(row.entities), array(row.edges)];
  if (input.reduce((count, records) => count + records.length, 0) > maxRecords)
    throw new Neo4jError("limit");

  let bytes = 0;
  function account(value: unknown): void {
    // Check strings before path splitting, Unicode validation, or JSON serialization.
    for (const field of [
      "id",
      "path",
      "revision",
      "documentId",
      "heading",
      "text",
      "name",
      "from",
      "to",
      "kind",
      "evidenceChunkId",
    ]) {
      const entry = record(value)[field];
      if (typeof entry !== "string") continue;
      if (entry.length > maxBytes - bytes) throw new Neo4jError("limit");
      bytes += Buffer.byteLength(entry);
      if (bytes > maxBytes) throw new Neo4jError("limit");
    }
  }

  const ids = new Map<string, Neo4jItem["kind"]>();
  function readItem<K extends Neo4jItem["kind"]>(value: unknown, kind: K): Neo4jItem & { kind: K } {
    account(value);
    const node = item(value);
    if (node.kind !== kind || ids.has(node.id)) invalid();
    ids.set(node.id, node.kind);
    return Object.assign(node, { kind });
  }

  const paths = new Set<string>();
  const documents = array(row.documents).map((value) => {
    const doc = readItem(value, "document");
    if (paths.has(doc.path)) invalid();
    paths.add(doc.path);
    return doc;
  });
  const chunks = array(row.chunks).map((value) => {
    const chunk = readItem(value, "chunk");
    if (ids.get(chunk.documentId) !== "document") invalid();
    return chunk;
  });
  const entities = array(row.entities).map((value) => readItem(value, "entity"));
  const edges = new Set<string>();
  const links = array(row.edges).map((value) => {
    account(value);
    const link = edge(value);
    if (
      edges.has(link.id) ||
      !ids.has(link.from) ||
      !ids.has(link.to) ||
      ids.get(link.evidenceChunkId) !== "chunk"
    )
      invalid();
    edges.add(link.id);
    return link;
  });
  return { schemaVersion: 1, indexIdentity, documents, chunks, entities, edges: links };
}
