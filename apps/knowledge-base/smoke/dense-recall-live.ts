import { execFileSync } from "node:child_process";
import http from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Value } from "typebox/value";
import { Type } from "typebox";
import { captureCorpus } from "../src/corpus.js";
import { densePackOperator, packOperatorMessage } from "../src/dense-pack-operator.js";
import { createRouteDenseSeedPort } from "../src/dense-seeds.js";
import { NOMIC_RECIPE, prepareVectorPack } from "../src/prepared-vector-pack.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { sha256 } from "../src/provenance-source.js";
import { QWEN_MODEL_ID, QWEN_TARGET } from "../src/qwen-rerank.js";
import { refreshKnowledgeBase } from "../src/refresh.js";
import { createKnowledgeBaseRoute, type RouteResult } from "../src/route.js";
import { ROUTE_MAX_CANDIDATES } from "../src/route-contract.js";
import { createSmokeStore } from "./integrated-graphrag-store.js";

const NOMIC_DIGEST = "0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f";
const QWEN_DIGEST = "abb93be4d9f79b4a4e81157b28e0c92bffa8b83ff79e3fb720761664116172b4";
const QUERY = "How do I repair a leaking bicycle tire?";
const TARGET = "docs/agents/puncture.md";
const DECOYS = [
  "The bicycle silhouette represents a station on the transit map.",
  "The bicycle bell sound marks the end of the radio game.",
  "The bicycle parking sign is painted green in this story.",
  "The bicycle icon is the logo of the fictional cafe.",
  "The bicycle sticker goes on the left side of the envelope.",
  "The bicycle emblem is worth five points in the matching game.",
  "The tire sculpture is painted orange in the seasonal exhibit.",
  "The bicycle mural is on the north wall of the gallery.",
  "The bicycle illustration is the cover image on the museum calendar.",
];
const DOCUMENTS = [
  {
    path: TARGET,
    text: "# Inner tube puncture\nFor a punctured cycle wheel, remove the inner tube, roughen the area around the hole, apply a vulcanizing patch, then inflate the tube.\n",
  },
  ...DECOYS.map((text, i) => ({
    path: `docs/agents/display-${i}.md`,
    text: `# Display ${i}\n${text}\n`,
  })),
].map((doc) => ({ ...doc, digest: sha256(doc.text) }));

const LOOPBACK = "http://127.0.0.1:11434";
const RESPONSE_BYTES = 512 * 1024; // Ten 768-D vectors fit; do not accept arbitrary body sizes.
const TIMEOUT = 30_000;
const directAgent = new http.Agent({ keepAlive: false });
class SmokeFailure extends Error {}
function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new SmokeFailure(reason);
}

// Only fixed local endpoints. No global Agent, proxies, redirects, credentials or pull.
async function localJson(
  path: "/api/tags" | "/api/embed",
  signal: AbortSignal,
  body?: string
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new SmokeFailure(`local-${path.slice(5)}-unavailable-or-invalid`));
    const req = http.request(
      `${LOOPBACK}${path}`,
      {
        agent: directAgent,
        family: 4,
        method: body === undefined ? "GET" : "POST",
        signal,
        maxHeaderSize: 8192,
        headers: {
          Accept: "application/json",
          "Accept-Encoding": "identity",
          ...(body === undefined
            ? {}
            : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }),
        },
      },
      (res) => {
        if (
          res.statusCode !== 200 ||
          (res.headers["content-encoding"] ?? "identity") !== "identity" ||
          !res.headers["content-type"]?.startsWith("application/json") ||
          Number(res.headers["content-length"] ?? 0) > RESPONSE_BYTES
        ) {
          fail();
          res.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on("data", (chunk: unknown) => {
          if (!Buffer.isBuffer(chunk) || (bytes += chunk.length) > RESPONSE_BYTES) {
            fail();
            res.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", fail);
        res.on("close", () => {
          if (!res.complete) fail();
        });
        res.on("end", () => {
          try {
            if (!res.complete) return fail();
            const text = new TextDecoder("utf-8", { fatal: true }).decode(
              Buffer.concat(chunks, bytes)
            );
            const reply: unknown = JSON.parse(text);
            resolve(reply);
          } catch {
            fail();
          }
        });
      }
    );
    req.on("error", fail);
    req.end(body);
  });
}

const catalog = Type.Object({
  models: Type.Array(
    Type.Object({
      name: Type.String(),
      digest: Type.String(),
      remote_host: Type.Optional(Type.String()),
      remote_model: Type.Optional(Type.String()),
    }),
    {
      maxItems: 1024,
    }
  ),
});
async function checkModels(signal: AbortSignal) {
  const tags = await localJson("/api/tags", signal);
  check(Value.Check(catalog, tags), "local-model-catalog-unverified");
  for (const [name, digest] of [
    [NOMIC_RECIPE.model, NOMIC_DIGEST],
    [QWEN_MODEL_ID, QWEN_DIGEST],
  ]) {
    const found = tags.models.filter((row) => row.name === name);
    check(
      found.length === 1 &&
        found[0]?.digest === digest &&
        !found[0].remote_host &&
        !found[0].remote_model,
      "pinned-local-model-missing-or-changed"
    );
  }
}

async function embed(input: string[], signal: AbortSignal) {
  const { model, dimensions, truncate } = NOMIC_RECIPE;
  const body = JSON.stringify({ model, dimensions, truncate, input });
  check(Buffer.byteLength(body) <= 4096, "synthetic-input-bound-exceeded");
  const reply = await localJson("/api/embed", signal, body);
  const shape = Type.Object({
    model: Type.Literal(model),
    remote_host: Type.Optional(Type.Literal("")),
    remote_model: Type.Optional(Type.Literal("")),
    embeddings: Type.Array(
      Type.Array(Type.Number(), { minItems: dimensions, maxItems: dimensions }),
      { minItems: input.length, maxItems: input.length }
    ),
  });
  check(
    Value.Check(shape, reply) &&
      reply.embeddings.every(
        (vector) => vector.every(Number.isFinite) && vector.some((n) => n !== 0)
      ),
    "invalid-nomic-reply"
  );
  return reply.embeddings;
}

function discovery(result: RouteResult) {
  check(
    (result.status === "ok" || result.status === "partial") && "hits" in result,
    `route-${result.status}${"reason" in result ? `:${result.reason}` : ""}`
  );
  return result;
}

async function smoke(base: string) {
  const home = join(base, "home");
  const root = join(base, "worktree");
  const inbox = join(home, ".penny/kb-dense-input");
  await mkdir(inbox, { recursive: true, mode: 0o700 });
  await mkdir(join(root, "docs/agents"), { recursive: true });
  // The whole executable is disposable. Our own process uses only this isolated home.
  process.env.HOME = home;
  delete process.env.XDG_CONFIG_HOME;
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      stdio: "pipe",
      timeout: 5_000,
      env: { HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
    });
  git("init", "--quiet", "--template=");
  for (const { path, text } of DOCUMENTS) await writeFile(join(root, path), text, { flag: "wx" });
  git("add", "--", ...DOCUMENTS.map(({ path }) => path));
  git(
    "-c",
    "user.name=Synthetic fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "synthetic only"
  );
  const captured = await captureCorpus(root);
  const originals = new Map(DOCUMENTS.map((doc) => [doc.path, doc]));
  check(
    captured.documents.length === DOCUMENTS.length &&
      captured.documents.every((doc) => isDeepStrictEqual(originals.get(doc.path), doc)),
    "unexpected-fixture-input"
  );
  const graph = buildProvenanceGraph(DOCUMENTS);
  const excerpts = graph.sections.map(({ id, locator }) => {
    const doc = originals.get(locator.path);
    check(
      doc &&
        locator.start === 0 &&
        locator.end === doc.text.length &&
        locator.digest === doc.digest,
      "unexpected-fixture-section"
    );
    return { id, locator, text: doc.text };
  });
  const target = excerpts.find(({ locator }) => locator.path === TARGET);
  check(target && excerpts.length === DOCUMENTS.length, "fixture-target-not-unique");
  const ports = createSmokeStore(captured.worktreeId);
  const refresh = await refreshKnowledgeBase(root, ports);
  check(
    refresh.kind === "published" && refresh.freshness === "current",
    `fixture-refresh-${refresh.kind}`
  );
  const { corpus, generation } = refresh;
  const identity = { corpus, ...generation };
  const route = createKnowledgeBaseRoute(root, ports);
  const request = { action: "search", query: QUERY, limit: ROUTE_MAX_CANDIDATES };
  const lexical = discovery(await route.read({ ...request, mode: "lexical" }));
  const lexicalIds = lexical.hits?.map(({ id }) => id) ?? [];
  check(
    lexical.candidateLimitReached &&
      lexicalIds.length === ROUTE_MAX_CANDIDATES &&
      !lexicalIds.includes(target.id) &&
      isDeepStrictEqual(lexical.identity, identity),
    "target-not-proven-outside-lexical-top-k"
  );

  // Only exact fixed fixture originals are used for this already opted-in smoke.
  const passages = excerpts.map(({ id, locator, text }) => ({
    id,
    path: locator.path,
    documentSha256: locator.digest,
    inputSha256: sha256(NOMIC_RECIPE.documentPrefix + text),
    dataClass: "synthetic",
  }));
  const encodeSignal = AbortSignal.timeout(TIMEOUT);
  await checkModels(encodeSignal);
  const vectors = await embed(
    excerpts.map(({ text }) => NOMIC_RECIPE.documentPrefix + text),
    encodeSignal
  );
  await checkModels(encodeSignal);
  const artifact = JSON.stringify({
    schemaVersion: 1,
    model: NOMIC_RECIPE.model,
    modelDigest: NOMIC_DIGEST,
    prefix: NOMIC_RECIPE.documentPrefix,
    truncate: false,
    vectors: passages.map(({ id, inputSha256 }, i) => ({ id, inputSha256, vector: vectors[i] })),
  });
  const review = JSON.stringify({
    schemaVersion: 1,
    ...identity,
    artifactSha256: sha256(artifact),
    passages,
  });
  await writeFile(join(inbox, "vectors.json"), artifact, { mode: 0o600, flag: "wx" });
  await writeFile(join(inbox, "review.json"), review, { mode: 0o600, flag: "wx" });
  try {
    await densePackOperator(
      ["install", sha256(review), generation.generationId, generation.indexIdentity, NOMIC_DIGEST],
      { worktreeRoot: root, accountHome: home }
    );
  } catch (error) {
    throw new SmokeFailure(`Temporary-home install: ${packOperatorMessage(error)}`);
  }
  const bytes = await readFile(join(home, `.penny/kb-dense/${corpus.worktreeId}.json`));
  let embeds = 0;
  let approvals = 0;
  const seen = new Map(excerpts.map((excerpt) => [excerpt.id, excerpt]));
  const ranked = discovery(
    await route.read(
      { ...request, mode: "semantic" },
      {
        signal: AbortSignal.timeout(TIMEOUT),
        semantic: {
          kind: "qwen",
          modelAvailable: () => true, // Exact tags checked around the live run, adapter fixes recipient.
          async denseSeeds(context) {
            const { index, modelDigest } = prepareVectorPack(bytes, context);
            check(modelDigest === NOMIC_DIGEST, "pack-model-binding-mismatch");
            const encoderId = index.encoderId;
            const port = createRouteDenseSeedPort(
              index,
              {
                encoderId,
                authorizeQuery(request) {
                  if (request.query !== QUERY || request.encoderId !== encoderId) return;
                  return async () => {
                    check(++embeds === 1, "unexpected-query-embed-count");
                    await checkModels(request.signal);
                    await context.verifyBeforeDispatch();
                    const [vector] = await embed(
                      [NOMIC_RECIPE.queryPrefix + QUERY],
                      request.signal
                    );
                    await checkModels(request.signal);
                    return { encoderId, vector };
                  };
                },
              },
              TIMEOUT
            );
            return { status: "ready", port };
          },
          authorize(scope, disclosure) {
            if (
              ++approvals !== 1 ||
              disclosure.query !== QUERY ||
              !isDeepStrictEqual(disclosure.corpus, corpus) ||
              disclosure.generationId !== generation.generationId ||
              scope.snapshotDigest !== generation.indexIdentity ||
              !isDeepStrictEqual(scope.target, QWEN_TARGET) ||
              scope.operation !== "rerank" ||
              !isDeepStrictEqual(
                scope.candidateIds,
                disclosure.excerpts.map(({ id }) => id)
              ) ||
              !scope.candidateIds.includes(target.id) ||
              !disclosure.excerpts.every(({ id, text, locator }) => {
                const expected = seen.get(id);
                return expected?.text === text && isDeepStrictEqual(expected.locator, locator);
              })
            )
              return;
            return {
              requestDigest: scope.requestDigest,
              dataClass: "synthetic",
              expiresAt: Date.now() + 25_000,
              provider: QWEN_TARGET.provider,
              modelId: QWEN_MODEL_ID,
            };
          },
        },
      }
    )
  );
  await checkModels(AbortSignal.timeout(TIMEOUT));
  const p = ranked.candidateProvenance;
  const recovered = p?.ranks.find(({ id }) => id === target.id);
  const hits = ranked.hits ?? [];
  check(
    p?.basis === "hybrid-rrf-qwen" &&
      p.lexical.retrieved === ROUTE_MAX_CANDIDATES &&
      p.lexical.truncated &&
      p.dense?.retrieved === ROUTE_MAX_CANDIDATES &&
      p.dense.truncated &&
      p.dense.encoder.fingerprint === sha256(JSON.stringify([NOMIC_RECIPE, NOMIC_DIGEST])) &&
      recovered?.denseRank !== undefined &&
      recovered.lexicalRank === undefined &&
      ranked.model === `ollama/${QWEN_MODEL_ID}` &&
      isDeepStrictEqual(ranked.identity, identity) &&
      ranked.semanticCoverage?.evaluated === ROUTE_MAX_CANDIDATES &&
      hits.length === ROUTE_MAX_CANDIDATES &&
      hits[0]?.id === target.id &&
      hits.every(({ reason }) => reason === "model-ranked candidate") &&
      embeds === 1 &&
      approvals === 1,
    "hybrid-recall-or-qwen-promotion-not-verified"
  );
  console.log(
    JSON.stringify({
      status: "passed",
      fixture: "bicycle-v1",
      candidateProvenance: p,
      lexicalTopK: lexicalIds,
      target: target.id,
      hybridFirst: hits[0].id,
      semanticCoverage: ranked.semanticCoverage,
      model: ranked.model,
      nomicDigest: NOMIC_DIGEST,
      qwenDigest: QWEN_DIGEST,
    })
  );
}

if (process.argv.length !== 3 || process.argv[2] !== "--live-synthetic") {
  console.log(
    "NOT RUN: pass --live-synthetic to use only the fixed synthetic fixture and pinned local models."
  );
} else {
  const base = await mkdtemp("/tmp/penny-dense-recall-");
  try {
    await smoke(base);
  } catch (error) {
    console.error(
      error instanceof SmokeFailure
        ? error.message
        : "Synthetic smoke failed before acceptance checks."
    );
    process.exitCode = 1;
  } finally {
    await rm(base, { recursive: true, force: true });
    directAgent.destroy();
  }
}
