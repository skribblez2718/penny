import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

const closed = { additionalProperties: false };
const key = Type.String({ pattern: "^[a-z][a-z0-9._-]{0,127}$" });
const source = Type.String({ minLength: 1, maxLength: 4608 });
const note = Type.String({ pattern: "\\S", maxLength: 1024 });
const quote = Type.String({ pattern: "\\S", maxLength: 4096 });
const ref = Type.Object({ type: key, key }, closed);
const selector = Type.Object(
  {
    scope: Type.String({ pattern: "^(penny|@[a-z0-9._-]+/[a-z0-9._-]+)$", maxLength: 160 }),
    path: source,
  },
  closed
);
const selectors = Type.Array(selector, { minItems: 1, maxItems: 32 });
const design = Type.Object({ purpose: note, sources: selectors }, closed);
const entityType = Type.Object({ id: key, definition: note }, closed);
const relationType = Type.Object(
  { id: key, from: key, to: key, definition: note, positive: note, negative: note },
  closed
);
const ontology = Type.Object(
  {
    version: Type.Literal(1),
    id: key,
    purpose: note,
    sources: selectors,
    entities: Type.Array(entityType, { minItems: 1, maxItems: 32 }),
    relations: Type.Array(relationType, { minItems: 1, maxItems: 64 }),
  },
  closed
);
const entity = Type.Object({ ...ref.properties, label: note, description: note, quote }, closed);
const edge = Type.Object(
  {
    from: ref,
    relation: key,
    to: ref,
    polarity: Type.Union([Type.Literal("positive"), Type.Literal("negative")]),
    description: note,
    quote,
  },
  closed
);
const discovery = Type.Object({ description: note, quote }, closed);
const reply = Type.Object(
  {
    version: Type.Literal(1),
    request: Type.String({ pattern: "^ontology-request-v1:[a-f0-9]{64}$" }),
    entities: Type.Array(entity, { maxItems: 128 }),
    relationships: Type.Array(edge, { maxItems: 128 }),
    discoveries: Type.Array(discovery, { maxItems: 128 }),
  },
  closed
);
const job = Type.Object(
  {
    ontology,
    batches: Type.Array(Type.Object({ source, reply }, closed), { maxItems: 128 }),
  },
  closed
);
const comparison = Type.Object(
  {
    revision: Type.String({ pattern: "^ingestion-release-input-v1:[a-f0-9]{64}$" }),
    question: note,
    baseline: Type.Array(source, { maxItems: 128 }),
    seeds: Type.Array(ref, { minItems: 1, maxItems: 32 }),
  },
  closed
);

export function readOntologyComparison(value: unknown) {
  if (!Value.Check(comparison, value)) throw new Error("Invalid ontology comparison shape");
  return value;
}

export function readOntologyReply(value: unknown) {
  if (!Value.Check(reply, value)) throw new Error("Invalid ontology reply shape");
  return value;
}

export const ONTOLOGY_JOB_MAX_BYTES = 8 * 1024 * 1024;
export const ONTOLOGY_MAX_DOCUMENTS = 128;
export const ONTOLOGY_MAX_DOCUMENT_BYTES = 512 * 1024;
export const ONTOLOGY_MAX_SOURCE_BYTES = 4 * 1024 * 1024;

export type OntologyJob = Static<typeof job>;
export type Ontology = Static<typeof ontology>;
export type OntologyRef = Static<typeof ref>;
export type OntologyReply = Static<typeof reply>;

const unique = (values: readonly string[]) => new Set(values).size === values.length;

function validSelectors(sources: Static<typeof selectors>) {
  return (
    unique(sources.map(({ scope, path }) => JSON.stringify([scope, path]))) &&
    sources.every(({ path }) => {
      const parts = path.replace(/\/$/u, "").split("/");
      return (
        path.isWellFormed() &&
        !/[\\:%\p{Cc}]/u.test(path) &&
        parts.every((part) => part && part !== "." && part !== "..")
      );
    })
  );
}

export function readOntologyDesign(value: unknown) {
  if (
    !Value.Check(design, value) ||
    !value.purpose.isWellFormed() ||
    !validSelectors(value.sources)
  )
    throw new Error("Invalid ontology design brief");
  return value;
}

export function readOntologyJob(value: unknown): OntologyJob {
  if (!Value.Check(job, value)) throw new Error("Invalid ontology job shape");
  // JSON file decoding rejects malformed UTF-8; trusted in-process callers also
  // use this contract. Validate strings before hashing or slicing.
  const copy = structuredClone(value);
  if (!Value.Check(job, copy)) throw new Error("Invalid ontology job shape");
  function wellFormed(entry: unknown): boolean {
    if (typeof entry === "string") return entry.isWellFormed();
    if (Array.isArray(entry)) return entry.every(wellFormed);
    return !entry || typeof entry !== "object" || Object.values(entry).every(wellFormed);
  }
  if (!wellFormed(copy)) throw new Error("Invalid ontology job text");
  const { entities, relations, sources } = copy.ontology;
  const types = new Set(entities.map(({ id }) => id));
  if (
    types.size !== entities.length ||
    !unique(relations.map(({ id, from, to }) => JSON.stringify([id, from, to]))) ||
    !relations.every(({ from, to }) => types.has(from) && types.has(to)) ||
    !validSelectors(sources) ||
    !unique(copy.batches.map((batch) => batch.source))
  )
    throw new Error("Conflicting ontology identities or invalid source selectors");
  return copy;
}
