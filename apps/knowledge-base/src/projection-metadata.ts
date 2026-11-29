import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import type { Neo4jEntity, Neo4jItem } from "./neo4j.js";
import { identity } from "./provenance-source.js";

const closed = { additionalProperties: false };
const text = Type.String();
const nullableText = Type.Union([text, Type.Null()]);
const id = Type.String({ pattern: "^[A-Za-z0-9._:/#@+-]{1,512}$" });
const nullableId = Type.Union([id, Type.Null()]);
const digest = Type.String({ pattern: "^[a-f0-9]{64}$" });
const offset = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const line = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const locator = Type.Object(
  {
    path: text,
    digest,
    start: offset,
    end: offset,
    byteStart: offset,
    byteEnd: offset,
    startLine: line,
    endLine: line,
  },
  closed
);
const activation = Type.Union([
  Type.Literal("discovery-only"),
  Type.Literal("trusted-trigger-required"),
]);
const claim = Type.Object({ sectionId: id, locator, activation }, closed);
const route = Type.Object(
  {
    modality: Type.Union([
      Type.Literal("required"),
      Type.Literal("conditional"),
      Type.Literal("optional"),
    ]),
    scope: text,
    description: nullableText,
    locator,
  },
  closed
);
const target = Type.Union([
  Type.Object(
    {
      status: Type.Literal("resolved"),
      documentId: id,
      sectionId: nullableId,
      locator,
      activation,
    },
    closed
  ),
  Type.Object(
    {
      status: Type.Literal("unresolved"),
      reason: Type.Union([
        Type.Literal("external"),
        Type.Literal("unsafe-target"),
        Type.Literal("outside-admitted-roots"),
        Type.Literal("excluded-target"),
        Type.Literal("not-admitted"),
        Type.Literal("missing-anchor"),
        Type.Literal("undefined-reference"),
        Type.Literal("citation"),
      ]),
      path: nullableText,
      fragment: nullableText,
    },
    closed
  ),
]);

const manifest = Type.Object(
  {
    kind: Type.Literal("manifest"),
    worktreeId: digest,
    corpusRevision: digest,
    semantic: Type.Union([
      Type.Null(),
      Type.Object({ modelId: text, fingerprint: digest }, closed),
      Type.Object(
        {
          modelId: Type.Null(),
          modelIds: Type.Array(text, { minItems: 2, maxItems: 128 }),
          fingerprint: digest,
        },
        closed
      ),
    ]),
  },
  closed
);
const document = Type.Object({ kind: Type.Literal("document"), id, locator, activation }, closed);
const section = Type.Object(
  {
    kind: Type.Literal("section"),
    id,
    documentId: id,
    reason: Type.Union([
      Type.Literal("heading"),
      Type.Literal("preamble"),
      Type.Literal("unheaded"),
    ]),
    anchor: nullableText,
    locator,
    headingLocator: Type.Union([locator, Type.Null()]),
    scope: locator,
    parentId: nullableId,
    previousId: nullableId,
    nextId: nullableId,
  },
  closed
);
const reference = Type.Object(
  {
    kind: Type.Literal("explicit"),
    id,
    syntax: Type.Union([
      Type.Literal("inline"),
      Type.Literal("reference"),
      Type.Literal("citation"),
      Type.Literal("autolink"),
    ]),
    from: Type.Object({ sectionId: id, locator }, closed),
    rawTarget: text,
    label: text,
    definition: Type.Union([locator, Type.Null()]),
    route: Type.Union([route, Type.Null()]),
    target,
  },
  closed
);
const modelId = Type.Optional(text); // Former edge metadata remains readable.
const confirmation = Type.Object({ from: claim, to: claim, modelId }, closed);
const edge = Type.Union([
  Type.Object(
    { kind: Type.Literal("reference"), id, reference, confirmations: Type.Array(confirmation) },
    closed
  ),
  Type.Object(
    { kind: Type.Literal("inferred"), id, from: claim, to: claim, relation: text, modelId },
    closed
  ),
  Type.Object({ kind: Type.Literal("entity-mention"), id, evidence: claim, modelId }, closed),
  Type.Object({ kind: Type.Literal("model-span"), id, evidence: claim, modelId }, closed),
]);
const storedManifest = Type.Object(
  { ...manifest.properties, rowsDigest: digest, enrichmentDigest: Type.Optional(digest) },
  closed
);
const metadata = Type.Union([storedManifest, document, section, edge]);
const envelope = Type.Object({ metadata }, closed);
// Read-only transition for the snapshot already in production. Never write this
// form or accept it as the current head after the change.
const formerEnvelope = Type.Object(
  { version: Type.Literal(3), metadata: Type.Union([manifest, document, section, edge]) },
  closed
);

export type ProjectionMetadata = Static<typeof metadata>;
export type ProjectionManifest = Static<typeof manifest> & { enrichmentDigest?: string };
export type ProjectionSectionMetadata = Static<typeof section>;
export type ProjectionEdgeMetadata = Static<typeof edge>;

/** Companion IDs are in a separate namespace from real entities and source IDs. */
export const projectionManifestId = "kb-meta:manifest";
export function projectionMetadataId(scope: "item" | "edge", id: string): string {
  return identity("kb-meta", scope, id);
}

function companionId(value: ProjectionMetadata | ProjectionManifest): string {
  switch (value.kind) {
    case "manifest":
      return projectionManifestId;
    case "document":
    case "section":
      return projectionMetadataId("item", value.id);
    default:
      return projectionMetadataId("edge", value.id);
  }
}

// T08 copies only its declared properties. Persist closed, typed companions via
// entity.name instead of adding properties that the adapter silently drops.
export function projectionCompanion(value: ProjectionMetadata): Neo4jEntity {
  return {
    kind: "entity",
    id: companionId(value),
    name: JSON.stringify({ metadata: value }),
  };
}

export function isProjectionCompanion(item: Neo4jItem): item is Neo4jEntity {
  return item.kind === "entity" && item.id.startsWith("kb-meta:");
}

function decode(item: Neo4jItem | null): unknown {
  if (!item || !isProjectionCompanion(item)) return null;
  try {
    return JSON.parse(item.name);
  } catch {
    return null;
  }
}

/** Only the single canonical representation can be served as current. */
export function readProjectionMetadata(item: Neo4jItem | null): ProjectionMetadata | null {
  const value = decode(item);
  return Value.Check(envelope, value) && companionId(value.metadata) === item?.id
    ? value.metadata
    : null;
}

/** For an already fenced previous selection, never for current-source reads. */
export function readRetainedMetadata(
  item: Neo4jItem | null
): ProjectionMetadata | ProjectionManifest | null {
  const value = decode(item);
  if (!Value.Check(envelope, value) && !Value.Check(formerEnvelope, value)) return null;
  return companionId(value.metadata) === item?.id ? value.metadata : null;
}
