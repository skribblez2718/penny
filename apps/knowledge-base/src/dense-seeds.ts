import { addAbortListener } from "node:events";
import { setImmediate } from "node:timers/promises";
import type { CorpusIdentity } from "./corpus.js";
import { compareText } from "./provenance-source.js";
import { ROUTE_MAX_CANDIDATES } from "./route-contract.js";
import type { RouteDenseSeedPort, RouteDenseSeedResult } from "./route-hybrid.js";

export const DENSE_SEED_LIMITS = Object.freeze({
  maxCandidates: ROUTE_MAX_CANDIDATES,
  maxSections: 4096, // Bounds both eligibility IDs and raw rows, including duplicates.
  maxDimensions: 4096,
  maxComponents: 4 * 1024 * 1024, // At most 32 MiB of owned Float64 vector storage.
  maxQueryCodeUnits: 1000, // Same envelope as the route's query text.
});
const ROWS_PER_TURN = 64; // Yield at most every 262,144 products for cancellation.

interface DenseSeedIdentity {
  readonly corpus: Readonly<CorpusIdentity>;
  readonly generationId: string;
  readonly indexIdentity: string;
}

export interface DenseSeedRequest extends DenseSeedIdentity {
  readonly query: string;
  readonly signal: AbortSignal;
}

/** Host-owned inputs from a verified generation; no original text and no embedding work here. */
export interface DenseSeedIndex extends DenseSeedIdentity {
  /** Lowercase SHA-256 fingerprint of the physical encoder AND its paired query/passage
   * recipe (e.g. weights, tokenizer, pooling, and role-specific templates/preprocessing).
   * A model alias or matching dimensions do not establish compatibility.
   */
  readonly encoderId: string;
  readonly dimensions: number;
  /** Independently admitted, discovery-eligible section IDs for this generation, not
   * derived from the vector artifact. The loader vouches for this scope and provenance.
   */
  readonly eligibleSectionIds: readonly string[];
  /** May cover only a subset of eligible sections. IDs outside the allowlist are rejected. */
  readonly vectors: readonly { readonly id: string; readonly vector: readonly number[] }[];
}

export interface DenseSeedCandidate {
  readonly id: string;
  readonly score: number;
}

export interface DenseSeedResult extends DenseSeedIdentity {
  readonly encoderId: string;
  readonly candidates: readonly DenseSeedCandidate[];
}

export interface DenseQueryEncoder {
  readonly encoderId: string;
  /** Host-only consent check. Do not dispatch during the check. Return no capability if
   * the exact query, binding and actual recipient lack a valid grant. A returned thunk
   * closes over those verified inputs; it must honor the signal, check the live grant
   * at dispatch, and return { encoderId, vector } for the encoder actually used.
   * Recipient resolution, wire limits, and aborting I/O belong to this trusted adapter.
   */
  authorizeQuery(
    request: Readonly<DenseSeedRequest & { readonly encoderId: string }>
  ): AuthorizedQuery | undefined | Promise<AuthorizedQuery | undefined>;
}

type AuthorizedQuery = () => Promise<unknown>;
export type DenseSeedProvider = (request: DenseSeedRequest) => Promise<DenseSeedResult>;

export class DenseSeedError extends Error {
  constructor(
    readonly code:
      | "invalid-index"
      | "invalid-query"
      | "invalid-timeout"
      | "identity-mismatch"
      | "encoder-unavailable"
      | "encoder-mismatch"
      | "not-authorized"
      | "encoder-failed"
      | "invalid-vector"
      | "aborted"
  ) {
    super(`Dense seeds: ${code}`);
    this.name = "DenseSeedError";
  }
}

const DIGEST = /^[a-f0-9]{64}$/u;
const GENERATION = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const SECTION_ID = /^section:[a-f0-9]{64}$/u;

function exact(value: unknown, length: number, format: RegExp): value is string {
  return typeof value === "string" && value.length === length && format.test(value);
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

/** Scale first so finite subnormal or very large inputs still have a usable norm. */
function unitVector(input: unknown, dimensions: number): Float64Array | undefined {
  if (!isArray(input) || input.length !== dimensions) return;
  const vector = new Float64Array(dimensions);
  let scale = 0;
  for (let i = 0; i < dimensions; i++) {
    const component = input[i];
    if (typeof component !== "number" || !Number.isFinite(component)) return;
    vector[i] = component;
    scale = Math.max(scale, Math.abs(component));
  }
  if (scale === 0) return;
  let sum = 0;
  for (let i = 0; i < dimensions; i++) {
    vector[i] /= scale;
    sum += vector[i] ** 2;
  }
  const norm = Math.sqrt(sum);
  for (let i = 0; i < dimensions; i++) vector[i] /= norm;
  return vector;
}

function prepare(index: DenseSeedIndex) {
  const invalid = () => new DenseSeedError("invalid-index");
  if (!index) throw invalid();
  const {
    corpus,
    generationId,
    indexIdentity,
    encoderId,
    dimensions,
    eligibleSectionIds,
    vectors,
  } = index;
  const { worktreeId, revision } = corpus ?? {};
  if (
    !exact(worktreeId, 64, DIGEST) ||
    !exact(revision, 64, DIGEST) ||
    !exact(generationId, 36, GENERATION) ||
    !exact(indexIdentity, 64, DIGEST) ||
    !exact(encoderId, 64, DIGEST) ||
    !Number.isInteger(dimensions) ||
    dimensions < 1 ||
    dimensions > DENSE_SEED_LIMITS.maxDimensions ||
    !isArray(eligibleSectionIds) ||
    eligibleSectionIds.length > DENSE_SEED_LIMITS.maxSections ||
    !isArray(vectors) ||
    vectors.length > DENSE_SEED_LIMITS.maxSections ||
    vectors.length * dimensions > DENSE_SEED_LIMITS.maxComponents
  )
    throw invalid();

  const eligible = new Set<string>();
  for (let i = 0, length = eligibleSectionIds.length; i < length; i++) {
    const id = eligibleSectionIds[i];
    if (!exact(id, 72, SECTION_ID)) throw invalid();
    eligible.add(id);
  }
  const rows = new Map<string, Float64Array>();
  for (let i = 0, length = vectors.length; i < length; i++) {
    const row = vectors[i];
    const id = row?.id;
    if (!eligible.has(id)) throw invalid();
    const normalized = unitVector(row.vector, dimensions);
    if (!normalized) throw invalid();
    const prior = rows.get(id);
    // Repeat rows may collapse, but an ambiguous vector for a section fails preparation.
    if (prior && !prior.every((component, i) => component === normalized[i])) throw invalid();
    if (!prior) rows.set(id, normalized);
  }
  return {
    identity: Object.freeze({
      corpus: Object.freeze({ worktreeId, revision }),
      generationId,
      indexIdentity,
      encoderId,
    }),
    dimensions,
    rows,
  };
}

function checkAbort(signal: AbortSignal): void {
  if (signal.aborted) throw new DenseSeedError("aborted");
}

async function invoke<T>(signal: AbortSignal, run: () => T | Promise<T>): Promise<T> {
  checkAbort(signal);
  const cancelled = Promise.withResolvers<never>();
  const listener = addAbortListener(signal, () => cancelled.reject(new DenseSeedError("aborted")));
  try {
    return await Promise.race([
      Promise.resolve().then(() => {
        checkAbort(signal);
        return run();
      }),
      cancelled.promise,
    ]);
  } catch {
    // Never export adapter errors or signal.reason (either could contain the query).
    throw new DenseSeedError(signal.aborted ? "aborted" : "encoder-failed");
  } finally {
    listener[Symbol.dispose]();
  }
}

function queryVector(reply: unknown, encoderId: string, dimensions: number): Float64Array {
  let actual: unknown;
  let vector: Float64Array | undefined;
  try {
    if (reply && typeof reply === "object" && "encoderId" in reply && "vector" in reply) {
      actual = reply.encoderId;
      if (actual === encoderId) vector = unitVector(reply.vector, dimensions);
    }
  } catch {
    throw new DenseSeedError("invalid-vector");
  }
  if (actual === undefined) throw new DenseSeedError("invalid-vector");
  if (actual !== encoderId) throw new DenseSeedError("encoder-mismatch");
  if (!vector) throw new DenseSeedError("invalid-vector");
  return vector;
}

function compare(a: DenseSeedCandidate, b: DenseSeedCandidate): number {
  return b.score - a.score || compareText(a.id, b.id);
}

function buildDenseSeeds(index: DenseSeedIndex, encoder: DenseQueryEncoder | undefined) {
  const { identity, dimensions, rows } = prepare(index);
  if (!encoder || typeof encoder.authorizeQuery !== "function")
    throw new DenseSeedError("encoder-unavailable");
  if (encoder.encoderId !== identity.encoderId) throw new DenseSeedError("encoder-mismatch");
  const authorize = encoder.authorizeQuery.bind(encoder);

  const search: DenseSeedProvider = async (request) => {
    const { query, signal, corpus, generationId, indexIdentity } = request;
    if (!(signal instanceof AbortSignal)) throw new DenseSeedError("invalid-query");
    checkAbort(signal);
    if (
      corpus?.worktreeId !== identity.corpus.worktreeId ||
      corpus?.revision !== identity.corpus.revision ||
      generationId !== identity.generationId ||
      indexIdentity !== identity.indexIdentity
    )
      throw new DenseSeedError("identity-mismatch");
    if (
      typeof query !== "string" ||
      query.length > DENSE_SEED_LIMITS.maxQueryCodeUnits ||
      !query.trim() ||
      !query.isWellFormed() ||
      /\p{Cc}/u.test(query)
    )
      throw new DenseSeedError("invalid-query");

    const candidates: DenseSeedCandidate[] = [];
    if (rows.size === 0) return { ...identity, candidates };
    // Only the checked query, pinned identity, and signal cross the adapter boundary.
    const grant = await invoke(signal, () =>
      authorize(Object.freeze({ ...identity, query, signal }))
    );
    checkAbort(signal);
    if (typeof grant !== "function") throw new DenseSeedError("not-authorized");
    const reply = await invoke(signal, grant);
    checkAbort(signal);
    const embedded = queryVector(reply, identity.encoderId, dimensions);

    let scanned = 0;
    for (const [id, vector] of rows) {
      if (scanned > 0 && scanned % ROWS_PER_TURN === 0) {
        await setImmediate();
        checkAbort(signal);
      }
      scanned++;
      let sum = 0;
      for (let i = 0; i < dimensions; i++) sum += embedded[i] * vector[i];
      const candidate = { id, score: Math.max(-1, Math.min(1, sum)) };
      const worst = candidates.at(-1);
      if (
        candidates.length < DENSE_SEED_LIMITS.maxCandidates ||
        (worst && compare(candidate, worst) < 0)
      ) {
        candidates.push(candidate);
        candidates.sort(compare);
        if (candidates.length > DENSE_SEED_LIMITS.maxCandidates) candidates.pop();
      }
    }
    checkAbort(signal);
    return { ...identity, candidates };
  };
  return {
    search,
    fingerprint: identity.encoderId,
    truncated: rows.size > DENSE_SEED_LIMITS.maxCandidates,
  };
}

/** Build once from independent host inputs. Exhaustive cosine (Float64, no ANN) over the
 * prepared rows only. Missing, refused or invalid work rejects; no lexical fallback.
 */
export function createDenseSeedProvider(
  index: DenseSeedIndex,
  encoder: DenseQueryEncoder | undefined
): DenseSeedProvider {
  return buildDenseSeeds(index, encoder).search;
}

/** Pure adapter for host injection into RoutePorts.denseSeeds. Does not install a binding;
 * the route still verifies the current generation and hydrates admitted source evidence.
 */
export function createRouteDenseSeedPort(
  index: DenseSeedIndex,
  encoder: DenseQueryEncoder,
  timeoutMs: number
): RouteDenseSeedPort {
  // Match the route's positive Node timer range; the host selects the actual deadline.
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647)
    throw new DenseSeedError("invalid-timeout");
  const { search, fingerprint, truncated } = buildDenseSeeds(index, encoder);
  const identity = Object.freeze({ id: fingerprint, fingerprint });
  return Object.freeze({
    encoder: identity,
    timeoutMs,
    async search(request: DenseSeedRequest): Promise<RouteDenseSeedResult> {
      try {
        const { corpus, generationId, indexIdentity, candidates } = await search(request);
        return {
          status: "ok",
          corpus,
          generationId,
          indexIdentity,
          encoder: identity,
          candidates: candidates.map(({ id, score }) => ({ id, cosine: score })),
          truncated,
        };
      } catch (error) {
        if (error instanceof DenseSeedError && error.code === "not-authorized")
          return { status: "refused" };
        throw error;
      }
    },
  });
}
