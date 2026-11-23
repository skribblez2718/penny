import { addAbortListener } from "node:events";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { CorpusIdentity } from "./corpus.js";
import { ROUTE_MAX_CANDIDATES } from "./route-contract.js";
import { invalidEvidence, type RouteEvidence } from "./route-evidence.js";

const closed = { additionalProperties: false };
const digest = Type.String({ minLength: 64, maxLength: 64, pattern: "^[a-f0-9]{64}$" });
const sectionId = Type.String({
  minLength: 72,
  maxLength: 72,
  pattern: "^section:[a-f0-9]{64}$",
});
const encoderIdentity = Type.Object(
  {
    id: Type.String({ maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$" }),
    fingerprint: digest,
  },
  closed
);
const denseReply = Type.Union([
  Type.Object(
    {
      status: Type.Literal("ok"),
      corpus: Type.Object({ worktreeId: digest, revision: digest }, closed),
      generationId: Type.String({
        minLength: 36,
        maxLength: 36,
        pattern: "^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$",
      }),
      indexIdentity: digest,
      encoder: encoderIdentity,
      candidates: Type.Array(
        Type.Object({ id: sectionId, cosine: Type.Number({ minimum: -1, maximum: 1 }) }, closed),
        { maxItems: ROUTE_MAX_CANDIDATES }
      ),
      truncated: Type.Boolean(),
    },
    closed
  ),
  Type.Object({ status: Type.Literal("refused") }, closed),
  Type.Object({ status: Type.Literal("unavailable") }, closed),
]);

type DenseEncoderIdentity = Readonly<Static<typeof encoderIdentity>>;
export type RouteDenseSeedResult = Static<typeof denseReply>;
export interface RouteDenseSeedRequest {
  readonly query: string;
  readonly corpus: Readonly<CorpusIdentity>;
  readonly generationId: string;
  readonly indexIdentity: string;
  readonly signal: AbortSignal;
}
/** Trusted, host-installed binding. Search must verify host authority for the exact query before dispatch. */
export interface RouteDenseSeedPort {
  readonly encoder: DenseEncoderIdentity;
  /** Host-selected deadline for this single retrieval, in milliseconds. */
  readonly timeoutMs: number;
  search(request: RouteDenseSeedRequest): Promise<unknown>;
}

export interface RouteDensePreparation extends Omit<RouteDenseSeedRequest, "query"> {
  readonly eligibleSectionIds: () => Iterable<string>;
  readonly verifyBeforeDispatch: () => Promise<void>;
}

export type RouteDenseBinding = (
  context: RouteDensePreparation
) => Promise<
  | { status: "missing" }
  | { status: "ready"; port: RouteDenseSeedPort }
  | { status: "stale" | "incomplete" | "refused" | "unavailable"; reason: string }
>;

interface SeedPage {
  readonly ids: readonly string[];
  readonly truncated: boolean;
}
type DenseSeedPage = SeedPage & { readonly encoder: DenseEncoderIdentity };

type DenseRead =
  | { status: "ok"; page: DenseSeedPage }
  | { status: "refused"; reason: "dense-seeds-refused" }
  | { status: "unavailable"; reason: "dense-seeds-unavailable" | "dense-seeds-deadline" }
  | { status: "interrupted"; reason: "cancelled" }
  | { status: "incomplete"; reason: "dense-seeds-invalid" }
  | { status: "stale"; reason: "dense-seeds-binding-mismatch" };

export async function readDenseSeeds(
  port: RouteDenseSeedPort,
  request: RouteDenseSeedRequest
): Promise<DenseRead> {
  const invalid = { status: "incomplete", reason: "dense-seeds-invalid" } as const;
  const cancelled = { status: "interrupted", reason: "cancelled" } as const;
  const unavailable = { status: "unavailable", reason: "dense-seeds-unavailable" } as const;
  if (request.signal.aborted) return cancelled;
  if (!port || typeof port.search !== "function") return invalid;
  const { encoder, timeoutMs } = port;
  if (
    !Value.Check(encoderIdentity, encoder) ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647 // largest Node timer delay
  )
    return invalid;
  const expectedEncoder = { ...encoder };
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = AbortSignal.any([request.signal, deadline]);
  const stopped = Promise.withResolvers<never>();
  const abort = addAbortListener(signal, () =>
    stopped.reject(new Error("Dense seed read stopped"))
  );
  const cutoff = () =>
    request.signal.aborted
      ? cancelled
      : deadline.aborted
        ? ({ status: "unavailable", reason: "dense-seeds-deadline" } as const)
        : undefined;
  const invoke = async () => {
    signal.throwIfAborted();
    return port.search(
      Object.freeze({ ...request, corpus: Object.freeze({ ...request.corpus }), signal })
    );
  };
  let result: unknown;
  try {
    result = await Promise.race([stopped.promise, invoke()]);
  } catch {
    return cutoff() ?? unavailable;
  } finally {
    abort[Symbol.dispose]();
  }
  const stop = cutoff();
  if (stop) return stop;
  if (!Value.Check(denseReply, result)) return invalid;
  if (result.status === "refused") return { status: "refused", reason: "dense-seeds-refused" };
  if (result.status === "unavailable") return unavailable;
  if (
    result.generationId !== request.generationId ||
    result.indexIdentity !== request.indexIdentity ||
    result.corpus.worktreeId !== request.corpus.worktreeId ||
    result.corpus.revision !== request.corpus.revision ||
    result.encoder.id !== expectedEncoder.id ||
    result.encoder.fingerprint !== expectedEncoder.fingerprint
  )
    return { status: "stale", reason: "dense-seeds-binding-mismatch" };
  const ids = new Set<string>();
  let previous = Infinity;
  for (let i = 0; i < result.candidates.length; i++) {
    const row = result.candidates[i];
    if (
      !Object.hasOwn(result.candidates, i) ||
      !row ||
      !Number.isFinite(row.cosine) ||
      row.cosine > previous ||
      ids.has(row.id)
    )
      return invalid;
    ids.add(row.id);
    previous = row.cosine;
  }
  if (result.truncated && ids.size !== ROUTE_MAX_CANDIDATES) return invalid;
  return {
    status: "ok",
    page: { ids: [...ids], truncated: result.truncated, encoder: expectedEncoder },
  };
}

const lexicalPage = Type.Object(
  {
    items: Type.Array(Type.Object({ id: sectionId, score: Type.Integer() }, closed), {
      maxItems: ROUTE_MAX_CANDIDATES,
    }),
    nextAfter: Type.Union([Type.Null(), sectionId]),
  },
  closed
);

/** Check the bounded term-score branch used by semantic routes, including injected readers. */
export function readLexicalSeeds(raw: unknown, termCount: number, includeZero: boolean): SeedPage {
  if (!Value.Check(lexicalPage, raw)) return invalidEvidence();
  const ids = new Set<string>();
  let previous = termCount * 6; // path (2) + heading (3) + body (1), per term in RouteReader
  for (let i = 0; i < raw.items.length; i++) {
    const row = raw.items[i];
    if (
      !Object.hasOwn(raw.items, i) ||
      !row ||
      !Number.isSafeInteger(row.score) ||
      row.score < (includeZero ? 0 : 1) ||
      row.score > previous ||
      ids.has(row.id)
    )
      return invalidEvidence();
    ids.add(row.id);
    previous = row.score;
  }
  if (
    raw.nextAfter !== null &&
    (ids.size !== ROUTE_MAX_CANDIDATES || raw.nextAfter !== raw.items.at(-1)?.id)
  )
    return invalidEvidence();
  return { ids: [...ids], truncated: raw.nextAfter !== null };
}

interface BranchCounts {
  retrieved: number;
  eligible: number;
  truncated: boolean;
}
interface SeedRanks {
  id: string;
  lexicalRank?: number;
  denseRank?: number;
}
export interface RouteCandidateProvenance {
  basis: "hybrid-rrf-qwen" | "lexical-seeded-qwen" | "lexical-seeded-sdk-chat";
  lexical: BranchCounts;
  dense?: BranchCounts & { encoder: DenseEncoderIdentity };
  eligibleUnion: number;
  selectedCount: number;
  /** One-based eligible ranks, in seed order before reranking. Unmatched branches are omitted. */
  ranks: SeedRanks[];
}

// Standard RRF offset; input scores from distinct retrieval branches are not comparable.
const RRF_OFFSET = 60;
const reciprocal = (rank: number | undefined) => (rank === undefined ? 0 : 1 / (RRF_OFFSET + rank));

export async function prepareSemanticSeeds(
  lexical: SeedPage,
  dense: DenseSeedPage | undefined,
  evidence: RouteEvidence,
  qwen: boolean
) {
  const union = new Set([...lexical.ids, ...(dense?.ids ?? [])]);
  const eligible = new Map<string, NonNullable<Awaited<ReturnType<RouteEvidence["section"]>>>>();
  for (const id of union) {
    const found = await evidence.section(id, true);
    if (found.doc.activation === "discovery-only") eligible.set(id, found);
  }
  const ranks = new Map<string, SeedRanks>();
  function rank(page: SeedPage, key: "lexicalRank" | "denseRank"): BranchCounts {
    let count = 0;
    for (const id of page.ids) {
      if (!eligible.has(id)) continue;
      const entry = ranks.get(id) ?? { id };
      entry[key] = ++count;
      ranks.set(id, entry);
    }
    return { retrieved: page.ids.length, eligible: count, truncated: page.truncated };
  }
  const lexicalCounts = rank(lexical, "lexicalRank");
  const denseCounts = dense ? { ...rank(dense, "denseRank"), encoder: dense.encoder } : undefined;
  const ordered = [...ranks.values()];
  if (dense) {
    const score = (r: SeedRanks) => reciprocal(r.lexicalRank) + reciprocal(r.denseRank);
    // Stable sort: ties retain first occurrence (lexical order, then dense-only order).
    ordered.sort((a, b) => score(b) - score(a));
  }
  const selected = ordered.slice(0, ROUTE_MAX_CANDIDATES);
  const provenance: RouteCandidateProvenance = {
    basis: dense ? "hybrid-rrf-qwen" : qwen ? "lexical-seeded-qwen" : "lexical-seeded-sdk-chat",
    lexical: lexicalCounts,
    ...(denseCounts ? { dense: denseCounts } : {}),
    eligibleUnion: eligible.size,
    selectedCount: selected.length,
    ranks: selected,
  };
  const byId = new Map(selected.map(({ id }) => [id, eligible.get(id) ?? invalidEvidence()]));
  return {
    byId,
    provenance,
    retrieved: union.size,
    candidateLimitReached:
      lexical.truncated || !!dense?.truncated || ordered.length > selected.length,
  };
}
