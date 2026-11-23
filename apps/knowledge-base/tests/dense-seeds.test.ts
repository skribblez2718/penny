import { setImmediate } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import {
  createDenseSeedProvider,
  createRouteDenseSeedPort,
  DENSE_SEED_LIMITS,
  type DenseQueryEncoder,
  type DenseSeedIndex,
  type DenseSeedRequest,
} from "../src/dense-seeds.js";
import { sha256 } from "../src/provenance-source.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { searchLexical } from "../src/semantic-retrieval.js";
import { readDenseSeeds } from "../src/route-hybrid.js";

const corpus = { worktreeId: "1".repeat(64), revision: "2".repeat(64) };
const generationId = "11111111-2222-4333-8444-555555555555";
const indexIdentity = "3".repeat(64);
const identity = { corpus, generationId, indexIdentity };
const encoderId = sha256("synthetic weights v1; paired query/passage recipes v1");
const wrongEncoderId = sha256("same dimensions; incompatible passage recipe v2");
const query = "damaged delivery label";

function section(n: number) {
  return `section:${n.toString(16).padStart(64, "0")}`;
}

function index(vectors = [{ id: section(1), vector: [1, 0] }]): DenseSeedIndex {
  return {
    ...identity,
    encoderId,
    dimensions: 2,
    eligibleSectionIds: vectors.map(({ id }) => id),
    vectors,
  };
}

function request(overrides: Partial<DenseSeedRequest> = {}): DenseSeedRequest {
  return { ...identity, query, signal: new AbortController().signal, ...overrides };
}

function adapter(reply: unknown = { encoderId, vector: [1, 0] }) {
  const dispatch = vi.fn(async () => reply);
  const authorizeQuery = vi.fn<DenseQueryEncoder["authorizeQuery"]>(() => dispatch);
  return { encoderId, authorizeQuery, dispatch };
}

it("retrieves a paraphrase with no lexical overlap ahead of a larger distractor vector", async () => {
  const graph = buildProvenanceGraph(
    [
      ["register", "# Logbook\nRecord torn shipping tags under exceptions.\n"],
      ["calendar", "# Delivery calendar\nSchedule incoming trucks.\n"],
    ].map(([name, text]) => ({ path: `docs/agents/${name}.md`, text, digest: sha256(text) }))
  );
  const relevant = graph.sections.find(({ heading }) => heading === "Logbook")?.id;
  const distractor = graph.sections.find(({ heading }) => heading === "Delivery calendar")?.id;
  if (!relevant || !distractor) throw new Error("Missing synthetic sections");
  expect(searchLexical(graph, query, 8).map(({ id }) => id)).toEqual([distractor]);
  const encoder = adapter({ encoderId, vector: [5, 0] });
  const seeds = createDenseSeedProvider(
    index([
      { id: distractor, vector: [100, 100] },
      { id: relevant, vector: [2, 0] },
    ]),
    encoder
  );
  const input = request();
  const result = await seeds(input);
  expect(result).toEqual({
    ...identity,
    encoderId,
    candidates: [
      { id: relevant, score: 1 },
      { id: distractor, score: 1 / Math.sqrt(2) },
    ],
  });
  expect(encoder.authorizeQuery.mock.calls).toEqual([[{ ...input, encoderId }]]);
  expect(encoder.dispatch.mock.calls).toEqual([[]]);
});

it("returns the exact top eight distinct IDs with stable ties, including a late best vector", async () => {
  const tied = Array.from({ length: 10 }, (_, i) => ({ id: section(10 - i), vector: [0, 9] }));
  const best = { id: section(100), vector: [1, 0] };
  const rows = [...tied, { id: section(1), vector: [0, 18] }, best];
  for (const ordered of [rows, [...rows].reverse()]) {
    const seeds = createDenseSeedProvider(index(ordered), adapter());
    expect((await seeds(request())).candidates).toEqual([
      { id: best.id, score: 1 },
      ...Array.from({ length: 7 }, (_, i) => ({ id: section(i + 1), score: 0 })),
    ]);
  }
});

it("keeps signed cosine scores finite at floating-point magnitude extremes", async () => {
  const seeds = createDenseSeedProvider(
    index([
      { id: section(1), vector: [Number.MAX_VALUE, Number.MAX_VALUE] },
      { id: section(2), vector: [0, Number.MIN_VALUE] },
      { id: section(3), vector: [-Number.MIN_VALUE, -Number.MIN_VALUE] },
    ]),
    adapter({ encoderId, vector: [Number.MIN_VALUE, Number.MIN_VALUE] })
  );
  const result = await seeds(request());
  expect(result.candidates.map(({ id }) => id)).toEqual([section(1), section(2), section(3)]);
  expect(result.candidates[0].score).toBeCloseTo(1, 15);
  expect(result.candidates[1].score).toBeCloseTo(Math.SQRT1_2, 15);
  expect(result.candidates[2].score).toBeCloseTo(-1, 15);
});

it("owns an immutable snapshot of the pinned identity and vectors", async () => {
  const row = { id: section(1), vector: [1, 0] };
  const artifact = { ...index([row]), corpus: { ...corpus }, eligibleSectionIds: [row.id] };
  const seeds = createDenseSeedProvider(artifact, adapter());
  artifact.corpus.revision = "9".repeat(64);
  artifact.indexIdentity = "9".repeat(64);
  artifact.eligibleSectionIds[0] = section(2);
  row.id = section(2);
  row.vector[0] = -1;
  expect(await seeds(request())).toEqual({
    ...identity,
    encoderId,
    candidates: [{ id: section(1), score: 1 }],
  });
});

it("never embeds documents or assumes complete corpus coverage; an empty index needs no query disclosure", async () => {
  const encoder = adapter();
  const prepared = { ...index(), eligibleSectionIds: [section(1), section(2)] };
  const seeds = createDenseSeedProvider(prepared, encoder);
  expect((await seeds(request())).candidates).toEqual([{ id: section(1), score: 1 }]);
  const empty = createDenseSeedProvider({ ...prepared, vectors: [] }, encoder);
  expect(await empty(request())).toEqual({ ...identity, encoderId, candidates: [] });
  expect(encoder.authorizeQuery).toHaveBeenCalledTimes(1);
  expect(encoder.dispatch).toHaveBeenCalledTimes(1);
});

it.each<Partial<DenseSeedIndex>>([
  { eligibleSectionIds: [section(2)] }, // Valid section ID, but outside the independent allowlist.
  { eligibleSectionIds: [section(1), "document:" + "0".repeat(64)] },
  { eligibleSectionIds: [section(1) + "\n"] },
  {
    vectors: [
      { id: section(1), vector: [1, 0] },
      { id: section(1), vector: [0, 1] },
    ],
  },
  { vectors: [{ id: section(1), vector: [NaN, 1] }] },
  { vectors: [{ id: section(1), vector: [1, Infinity] }] },
  { vectors: [{ id: section(1), vector: [0, 0] }] },
  { vectors: [{ id: section(1), vector: [1] }] },
  { vectors: [{ id: section(1), vector: Array<number>(2) }] },
  { dimensions: 0 },
  { dimensions: 1.5 },
  { corpus: { ...corpus, worktreeId: "unbound" } },
  { corpus: { ...corpus, revision: corpus.revision + "\n" } },
  { generationId: "latest" },
  { indexIdentity: "latest" },
  { encoderId: "mutable-model-alias" },
])("rejects invalid prepared data at construction (%#)", (override) => {
  const encoder = adapter();
  expect(() => createDenseSeedProvider({ ...index(), ...override }, encoder)).toThrow(
    "invalid-index"
  );
  expect(encoder.authorizeQuery).not.toHaveBeenCalled();
});

it.each<Partial<DenseSeedRequest>>([
  { corpus: { ...corpus, worktreeId: "8".repeat(64) } },
  { corpus: { ...corpus, revision: "8".repeat(64) } },
  { generationId: "11111111-2222-4333-8444-666666666666" },
  { indexIdentity: "8".repeat(64) },
])("fails closed on a mismatched request fence before disclosure (%#)", async (override) => {
  const encoder = adapter();
  await expect(createDenseSeedProvider(index(), encoder)(request(override))).rejects.toMatchObject({
    code: "identity-mismatch",
  });
  expect(encoder.authorizeQuery).not.toHaveBeenCalled();
});

it("requires a configured encoder with the physical compatibility ID at construction", () => {
  const encoder = adapter();
  expect(() => createDenseSeedProvider(index(), undefined)).toThrow("encoder-unavailable");
  expect(() => createDenseSeedProvider(index(), { ...encoder, encoderId: wrongEncoderId })).toThrow(
    "encoder-mismatch"
  );
  expect(encoder.authorizeQuery).not.toHaveBeenCalled();
});

it.each([
  [null],
  [{ vector: [1, 0] }],
  [{ encoderId }],
  [{ encoderId, vector: [1, NaN] }],
  [{ encoderId, vector: [1, -Infinity] }],
  [{ encoderId, vector: [0, 0] }],
  [{ encoderId, vector: [1] }],
  [{ encoderId, vector: [1, 0, 0] }],
  [{ encoderId, vector: ["1", 0] }],
])("rejects missing or invalid embeddings (%#)", async (reply) => {
  const seeds = createDenseSeedProvider(index(), adapter(reply));
  await expect(seeds(request())).rejects.toMatchObject({ code: "invalid-vector" });
});

it("rejects an embedding from a different encoder even when dimensions match", async () => {
  const seeds = createDenseSeedProvider(
    index(),
    adapter({ encoderId: wrongEncoderId, vector: [1, 0] })
  );
  await expect(seeds(request())).rejects.toMatchObject({ code: "encoder-mismatch" });
});

it("cannot take a destination, scope, vector, index or grant from the request", async () => {
  const encoder = adapter();
  const boundRecipient = "offline-recipient";
  // The injected, offline adapter is the authority; its existing grant names a different recipient.
  const fixtureGrant = { query, recipient: "other-offline-recipient" };
  encoder.authorizeQuery.mockImplementation((binding) =>
    binding.query === fixtureGrant.query && boundRecipient === fixtureGrant.recipient
      ? encoder.dispatch
      : undefined
  );
  const input = request();
  const attempt = {
    ...input,
    endpoint: fixtureGrant.recipient,
    scope: "all",
    vectors: [[1, 0]],
    index: index(),
    grant: encoder.dispatch,
  };
  await expect(createDenseSeedProvider(index(), encoder)(attempt)).rejects.toMatchObject({
    code: "not-authorized",
  });
  expect(encoder.authorizeQuery.mock.calls).toEqual([[{ ...input, encoderId }]]);
  expect(encoder.dispatch).not.toHaveBeenCalled();
});

it("redacts failures from both approval and dispatch", async () => {
  const encoder = adapter();
  const seeds = createDenseSeedProvider(index(), encoder);
  encoder.authorizeQuery.mockRejectedValueOnce(new Error(query));
  const safeError = { code: "encoder-failed", message: "Dense seeds: encoder-failed" };
  const approval = seeds(request());
  await expect(approval).rejects.toMatchObject(safeError);
  await expect(approval).rejects.not.toHaveProperty("cause");
  expect(encoder.dispatch).not.toHaveBeenCalled();
  encoder.dispatch.mockRejectedValueOnce(new Error(query));
  const dispatch = seeds(request());
  await expect(dispatch).rejects.toMatchObject(safeError);
  await expect(dispatch).rejects.not.toHaveProperty("cause");
});

it("honors pre-abort and cancellation while approval is outstanding without dispatching", async () => {
  const encoder = adapter();
  const seeds = createDenseSeedProvider(index(), encoder);
  const ctrl = new AbortController();
  ctrl.abort(query);
  await expect(seeds(request({ signal: ctrl.signal }))).rejects.toMatchObject({
    code: "aborted",
    message: "Dense seeds: aborted",
  });
  expect(encoder.authorizeQuery).not.toHaveBeenCalled();

  const approval = Promise.withResolvers<(() => Promise<unknown>) | undefined>();
  const entered = Promise.withResolvers<void>();
  encoder.authorizeQuery.mockImplementation(() => {
    entered.resolve();
    return approval.promise;
  });
  const active = new AbortController();
  const pending = seeds(request({ signal: active.signal }));
  await entered.promise;
  active.abort(query);
  await expect(pending).rejects.toMatchObject({ code: "aborted" });
  approval.resolve(encoder.dispatch);
  await setImmediate();
  expect(encoder.dispatch).not.toHaveBeenCalled();
});

it("propagates the signal to the dispatched encoder and ignores late results", async () => {
  const encoder = adapter();
  const active = new AbortController();
  const reply = Promise.withResolvers<unknown>();
  const dispatched = Promise.withResolvers<AbortSignal>();
  encoder.authorizeQuery.mockImplementation(({ signal }) => () => {
    dispatched.resolve(signal);
    return reply.promise;
  });
  const pending = createDenseSeedProvider(index(), encoder)(request({ signal: active.signal }));
  expect(await dispatched.promise).toBe(active.signal);
  active.abort(query);
  await expect(pending).rejects.toMatchObject({ code: "aborted", message: "Dense seeds: aborted" });
  reply.resolve({ encoderId, vector: [1, 0] });
});

it("yields to cancellation during an exhaustive scan and returns no partial results", async () => {
  const active = new AbortController();
  const encoder = adapter();
  encoder.dispatch.mockImplementation(async () => {
    void setImmediate().then(() => active.abort(query));
    return { encoderId, vector: [1, 0] };
  });
  const rows = Array.from({ length: 512 }, (_, i) => ({ id: section(i), vector: [1, i] }));
  const pending = createDenseSeedProvider(index(rows), encoder)(request({ signal: active.signal }));
  await expect(pending).rejects.toMatchObject({ code: "aborted" });
  expect(encoder.dispatch).toHaveBeenCalledTimes(1);
});

it("bounds raw row count, eligibility count, dimension and aggregate components", () => {
  const { maxSections, maxDimensions, maxComponents } = DENSE_SEED_LIMITS;
  const valid = index();
  const encoder = adapter();
  const row = { id: section(1), vector: [1, 0] };
  const wideRow = { ...row, vector: Array<number>(maxDimensions).fill(1) };
  for (const invalid of [
    { eligibleSectionIds: Array<string>(maxSections + 1).fill(row.id) },
    { vectors: Array<typeof row>(maxSections + 1).fill(row) },
    { dimensions: maxDimensions + 1, vectors: [] },
    {
      dimensions: maxDimensions,
      vectors: Array<typeof row>(Math.floor(maxComponents / maxDimensions) + 1).fill(wideRow),
    },
  ]) {
    expect(() => createDenseSeedProvider({ ...valid, ...invalid }, encoder)).toThrow(
      "invalid-index"
    );
  }
  expect(encoder.authorizeQuery).not.toHaveBeenCalled();
});

it("adapts to the route port without installing a binding and distinguishes truncation from dedup", async () => {
  const encoder = adapter();
  const rows = Array.from({ length: 8 }, (_, i) => ({ id: section(i), vector: [1, 0] }));
  const ids = rows.map(({ id }) => id);
  const duplicate = { id: section(0), vector: [1, 0] };
  const additional = { id: section(8), vector: [1, 0] };
  for (const [last, truncated] of [
    [duplicate, false],
    [additional, true],
  ] as const) {
    const port = createRouteDenseSeedPort(index([...rows, last]), encoder, 1_000);
    await expect(readDenseSeeds(port, request())).resolves.toEqual({
      status: "ok",
      page: { ids, truncated, encoder: { id: encoderId, fingerprint: encoderId } },
    });
  }
  const port = createRouteDenseSeedPort(index(rows), encoder, 1_000);
  encoder.authorizeQuery.mockReturnValueOnce(undefined);
  await expect(readDenseSeeds(port, request())).resolves.toEqual({
    status: "refused",
    reason: "dense-seeds-refused",
  });
  expect(encoder.dispatch).toHaveBeenCalledTimes(2);
});

it("rejects a route port without a valid host deadline", () => {
  const encoder = adapter();
  for (const timeoutMs of [0, 1.5, Infinity, 2_147_483_648]) {
    expect(() => createRouteDenseSeedPort(index(), encoder, timeoutMs)).toThrow("invalid-timeout");
  }
  expect(encoder.authorizeQuery).not.toHaveBeenCalled();
});

it("admits query text at the limit but refuses overlength, empty, malformed or control text before consent", async () => {
  const encoder = adapter();
  const seeds = createDenseSeedProvider(index(), encoder);
  const limit = "a".repeat(DENSE_SEED_LIMITS.maxQueryCodeUnits);
  await expect(seeds(request({ query: limit }))).resolves.toMatchObject({
    candidates: [{ id: section(1), score: 1 }],
  });
  for (const text of [limit + "a", "", "  ", "bad\ud800text", "bad\u0000text"]) {
    await expect(seeds(request({ query: text }))).rejects.toMatchObject({ code: "invalid-query" });
  }
  expect(encoder.authorizeQuery).toHaveBeenCalledTimes(1);
  expect(encoder.dispatch).toHaveBeenCalledTimes(1);
});
