import type { DenseSeedIndex } from "./dense-seeds.js";
import { DENSE_SEED_LIMITS } from "./dense-seeds.js";
import { sha256 } from "./provenance-source.js";
import type { RouteDensePreparation } from "./route-hybrid.js";

export const PACK_BYTES = 64 * 1024 * 1024;
export const NOMIC_MODEL = "nomic-embed-text:latest";
export const NOMIC_RECIPE = Object.freeze({
  version: "ollama-nomic-retrieval/v1",
  model: NOMIC_MODEL,
  dimensions: 768,
  queryPrefix: "search_query: ",
  documentPrefix: "search_document: ",
  truncate: false,
});

export class PackError extends Error {
  constructor(
    readonly status: "stale" | "incomplete" | "refused",
    readonly reason: string
  ) {
    super(reason);
  }
}

function invalid(): never {
  throw new PackError("incomplete", "dense-pack-invalid");
}

function digest(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/u.test(value) && value.length === 64;
}

export function jsonRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exact(value: unknown, ...keys: string[]): value is Record<string, unknown> {
  return (
    jsonRecord(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function validVector(value: unknown, dimensions: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === dimensions &&
    value.every((n: unknown) => typeof n === "number" && Number.isFinite(n)) &&
    value.some((n: unknown) => n !== 0)
  );
}

/** Bound parse complexity independently of byte size and reject duplicate decoded keys. */
export function parseBoundedJson(bytes: Uint8Array, maxDelimiters: number): unknown {
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const frames: (Set<string> | null)[] = [];
  for (const [token, key] of text.matchAll(/"(?:[^"\\]|\\.){0,512}"(\s*:)?|["{}[\],]/gu)) {
    if (--maxDelimiters < 0 || token === '"') throw new Error("JSON bound exceeded");
    if (token === "{" || token === "[") {
      if (frames.length >= 8) throw new Error("JSON depth exceeded");
      frames.push(token === "{" ? new Set() : null);
    } else if (token === "}" || token === "]") frames.pop();
    else if (key !== undefined) {
      const frame = frames.at(-1);
      const name: unknown = JSON.parse(token.slice(0, -key.length));
      if (typeof name !== "string" || !frame || frame.has(name))
        throw new Error("Ambiguous JSON key");
      frame.add(name);
    }
  }
  const value: unknown = JSON.parse(text);
  return value;
}

type PackContext = Omit<RouteDensePreparation, "verifyBeforeDispatch">;

/** The pack carries vectors and fences only. All admission and recipe data come from the host. */
export function prepareVectorPack(bytes: Uint8Array, context: PackContext) {
  const { corpus, generationId, indexIdentity, eligibleSectionIds, signal } = context;
  signal.throwIfAborted();
  if (!bytes.length || bytes.length > PACK_BYTES) invalid();
  const { dimensions } = NOMIC_RECIPE;
  let pack: unknown;
  try {
    pack = parseBoundedJson(bytes, 32 + DENSE_SEED_LIMITS.maxSections * (dimensions + 12));
  } catch {
    return invalid();
  }
  if (
    !exact(
      pack,
      "schemaVersion",
      "corpus",
      "generationId",
      "indexIdentity",
      "modelDigest",
      "vectors"
    ) ||
    pack.schemaVersion !== 1 ||
    !exact(pack.corpus, "worktreeId", "revision") ||
    !digest(pack.corpus.worktreeId) ||
    !digest(pack.corpus.revision) ||
    typeof pack.generationId !== "string" ||
    pack.generationId.length !== 36 ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(
      pack.generationId
    ) ||
    !digest(pack.indexIdentity) ||
    !digest(pack.modelDigest) ||
    !Array.isArray(pack.vectors) ||
    !pack.vectors.length ||
    pack.vectors.length > DENSE_SEED_LIMITS.maxSections
  )
    return invalid();
  if (
    pack.corpus.worktreeId !== corpus.worktreeId ||
    pack.corpus.revision !== corpus.revision ||
    pack.generationId !== generationId ||
    pack.indexIdentity !== indexIdentity
  )
    throw new PackError("stale", "dense-pack-binding-mismatch");

  const eligible = new Set<string>();
  for (const id of eligibleSectionIds()) {
    signal.throwIfAborted();
    eligible.add(id);
    if (eligible.size > DENSE_SEED_LIMITS.maxSections)
      throw new PackError("incomplete", "dense-pack-eligibility-bound");
  }
  const seen = new Set<string>();
  const vectors: DenseSeedIndex["vectors"][number][] = [];
  for (const row of pack.vectors as unknown[]) {
    if (
      !exact(row, "id", "vector") ||
      typeof row.id !== "string" ||
      !eligible.has(row.id) ||
      seen.has(row.id) ||
      !validVector(row.vector, dimensions)
    )
      return invalid();
    seen.add(row.id);
    vectors.push({ id: row.id, vector: row.vector });
  }
  const index: DenseSeedIndex = {
    corpus,
    generationId,
    indexIdentity,
    dimensions,
    vectors,
    eligibleSectionIds: [...eligible],
    encoderId: sha256(JSON.stringify([NOMIC_RECIPE, pack.modelDigest])),
  };
  return { index, modelDigest: pack.modelDigest };
}
