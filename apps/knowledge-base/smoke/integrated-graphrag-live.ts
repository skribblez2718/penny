import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { captureCorpus } from "../src/corpus.js";
import { enrichKnowledgeBase, type EnrichmentSelection } from "../src/enrichment.js";
import type { ModelAssistGrant, ModelAssistScope, PiModelRuntime } from "../src/model-assist.js";
import { buildProvenanceGraph, type SourceLocator } from "../src/provenance.js";
import { compareText, identity, sha256 } from "../src/provenance-source.js";
import { knowledgeBaseStatus } from "../src/refresh.js";
import { createKnowledgeBaseRoute, type RouteResult } from "../src/route.js";
import type { RouteRelationship } from "../src/route-evidence.js";
import { createSmokeStore } from "./integrated-graphrag-store.js";

const TERRA = {
  modelId: "gpt-6.1-terra",
  target: {
    provider: "openai-codex",
    api: "openai-codex-responses",
    baseUrl: "https://chatgpt.com/backend-api",
  },
};
const QWEN = {
  modelId: "dengcao/Qwen3-Reranker-4B:Q8_0",
  target: {
    provider: "ollama",
    api: "ollama-generate",
    baseUrl: "http://127.0.0.1:11434/api/generate",
  },
};
const CATALOG_TIMEOUT_MS = 5_000;
const GRANT_MS = 25_000;
const QUERY = "Which handoff paperwork is required for sample transfer?";
const ENTITY = "Custody Register";
// Exact prequalified model-assist-live.ts passages. Do not load them from the checkout.
const DOCUMENTS = [
  {
    path: "docs/agents/register.md",
    text: "# Register\nBefore a sealed specimen crate changes keepers, enter its seal number and both custodians in the Custody Register. With a broken seal, use the exception report instead.\n",
  },
  {
    path: "docs/agents/intake.md",
    text: "# Intake\nThe Intake Desk verifies both signatures in the Custody Register before accepting the sealed crate.\n",
  },
  {
    path: "docs/agents/calendar.md",
    text: "# Calendar\nThe calendar editor uses ‘handoff paperwork is required for sample transfer’ as a placeholder label. The calendar documents no custody procedure.\n",
  },
].map((doc) => ({ ...doc, digest: sha256(doc.text) }));

function enabled() {
  return process.env.PENNY_KB_TERRA_LIVE === "1" && process.env.PENNY_KB_QWEN_LIVE === "1";
}

class SmokeFailure extends Error {}
function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new SmokeFailure(reason);
}

type Disclosure = EnrichmentSelection & { query?: string; generationId?: string };
function closedGrant(
  operation: ModelAssistScope["operation"],
  allowed: typeof TERRA | typeof QWEN,
  snapshotDigest: string,
  expected: Disclosure,
  signal: AbortSignal
) {
  const ids = expected.excerpts.map(({ id }) => id);
  let expiresAt: number | undefined;
  return {
    authorized: () => expiresAt !== undefined,
    active: () => enabled() && !signal.aborted && expiresAt !== undefined && Date.now() < expiresAt,
    authorize(scope: ModelAssistScope, actual: Disclosure): ModelAssistGrant | undefined {
      if (
        !enabled() ||
        signal.aborted ||
        expiresAt !== undefined ||
        scope.operation !== operation ||
        scope.snapshotDigest !== snapshotDigest ||
        !isDeepStrictEqual(scope.target, allowed.target) ||
        !isDeepStrictEqual(scope.candidateIds, ids) ||
        !isDeepStrictEqual(actual, expected)
      )
        return;
      expiresAt = Date.now() + GRANT_MS;
      return {
        requestDigest: scope.requestDigest,
        dataClass: "synthetic",
        provider: allowed.target.provider,
        modelId: allowed.modelId,
        expiresAt,
      };
    },
  };
}

async function trial() {
  let stage = "model-catalog";
  let root: string | undefined;
  try {
    // Only local Pi catalog/configuration and its existing subscription; never load a Penny .env.
    const { ModelRuntime } = await import("@earendil-works/pi-coding-agent");
    const { InMemoryCredentialStore } = await import("@earendil-works/pi-ai");
    const catalog = await ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      allowModelNetwork: false,
      refreshOnCreate: false,
      signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
    });
    const qwenAvailable = () => {
      const model = catalog.getPhysicalModel(QWEN.target.provider, QWEN.modelId);
      return (
        model?.id === QWEN.modelId &&
        model.provider === QWEN.target.provider &&
        model.api === "openai-completions" &&
        /^http:\/\/(?:localhost|127\.0\.0\.1):11434\/v1\/?$/u.test(model.baseUrl)
      );
    };
    check(qwenAvailable(), "exact-local-qwen-catalog-entry-missing");
    const runtime = await ModelRuntime.create({ allowModelNetwork: false, refreshOnCreate: false });
    await runtime.refresh({
      providers: [TERRA.target.provider],
      allowNetwork: false,
      signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
    });
    const terraAvailable = () => {
      const model = runtime.getPhysicalModel(TERRA.target.provider, TERRA.modelId);
      return (
        model?.id === TERRA.modelId &&
        model.provider === TERRA.target.provider &&
        model.api === TERRA.target.api &&
        model.baseUrl === TERRA.target.baseUrl &&
        runtime.isUsingSubscription(TERRA.target.provider)
      );
    };
    check(terraAvailable(), "exact-terra-catalog-entry-or-subscription-missing");

    stage = "fixture";
    root = await mkdtemp(join(tmpdir(), "penny-kb-integrated-smoke-"));
    execFileSync("git", ["init", "--quiet", "--template="], {
      cwd: root,
      stdio: "pipe",
      timeout: 5_000,
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
    });
    await mkdir(join(root, "docs/agents"), { recursive: true });
    for (const { path, text } of DOCUMENTS) await writeFile(join(root, path), text, { flag: "wx" });
    const captured = await captureCorpus(root);
    const corpus = { worktreeId: captured.worktreeId, revision: captured.revision };
    check(
      isDeepStrictEqual(
        captured.documents,
        [...DOCUMENTS].sort((a, b) => compareText(a.path, b.path))
      ) && captured.missingTargets?.size === 0,
      "fixture-capture-not-exact"
    );
    const baseline = buildProvenanceGraph(DOCUMENTS);
    check(
      baseline.sections.length === DOCUMENTS.length && baseline.references.length === 0,
      "fixture-shape-changed"
    );
    const excerpts = DOCUMENTS.map(({ path, text, digest }) => {
      const section = baseline.sections.find(({ locator }) => locator.path === path);
      check(
        section?.locator.start === 0 &&
          section.locator.end === text.length &&
          section.locator.digest === digest,
        "fixture-section-not-exact"
      );
      return { id: section.id, locator: section.locator, text };
    });
    const [register, intake, calendar] = excerpts;
    const ids = excerpts.map(({ id }) => id);
    // Only Calendar scores lexically for the fixed paraphrase. The two zero-score sections tie by ID.
    const qwenExcerpts = [calendar, ...[register, intake].sort((a, b) => compareText(a.id, b.id))];
    const ports = createSmokeStore(corpus.worktreeId);

    stage = "terra-enrichment";
    const terraStarted = performance.now();
    const terraSignal = AbortSignal.timeout(GRANT_MS);
    const terraGrant = closedGrant(
      "analysis",
      TERRA,
      baseline.snapshotDigest,
      { corpus, excerpts },
      terraSignal
    );
    let terraPosts = 0;
    const observedRuntime: PiModelRuntime = {
      getPhysicalModel: (provider, id) => runtime.getPhysicalModel(provider, id),
      streamSimple(model, context, options) {
        const send = options?.fetch;
        check(send && terraGrant.active() && terraAvailable(), "terra-dispatch-denied");
        // Observe the real adapter fetch, never replace it with a response or change its destination.
        return runtime.streamSimple(model, context, {
          ...options,
          fetch(url, init) {
            check(
              terraGrant.active() &&
                terraPosts === 0 &&
                url === `${TERRA.target.baseUrl}/codex/responses` &&
                init?.method === "POST",
              "terra-dispatch-denied"
            );
            terraPosts++;
            return send(url, init);
          },
        });
      },
    };
    let localPublicationApproved = false;
    const enrichment = await enrichKnowledgeBase(root, ports, ids, {
      runtime: observedRuntime,
      signal: terraSignal,
      authorize: terraGrant.authorize,
      async authorizePublication(summary) {
        if (
          !enabled() ||
          terraSignal.aborted ||
          localPublicationApproved ||
          terraPosts !== 1 ||
          !isDeepStrictEqual(summary.corpus, corpus) ||
          summary.headId !== null ||
          summary.selected !== ids.length ||
          summary.admitted < 1
        )
          return false;
        localPublicationApproved = true;
        return true; // This port can write only the empty process-local store above.
      },
    });
    check(
      enrichment.kind === "publication",
      `enrichment-${enrichment.kind}${"reason" in enrichment ? `:${enrichment.reason}` : ""}`
    );
    const { result, summary } = enrichment;
    check(
      result.kind === "published" &&
        result.freshness === "current" &&
        result.acknowledgment === "confirmed",
      `publication-${result.kind}${"freshness" in result ? `:${result.freshness}` : ""}`
    );
    const stored = await knowledgeBaseStatus(root, ports);
    const terraModel = `${TERRA.target.provider}/${TERRA.modelId}`;
    check(
      terraPosts === 1 &&
        terraGrant.authorized() &&
        localPublicationApproved &&
        stored.kind === "current" &&
        stored.manifest.semantic?.modelId === terraModel &&
        isDeepStrictEqual(stored.current, result.generation) &&
        isDeepStrictEqual(stored.corpus, corpus) &&
        result.counts.documents === DOCUMENTS.length &&
        result.counts.sections === ids.length &&
        result.counts.semantic.status === "checked" &&
        result.counts.semantic.admitted === summary.admitted &&
        result.counts.semantic.rejected === summary.rejected,
      "checked-terra-publication-unverified"
    );
    const generationIdentity = { corpus, ...stored.current };
    console.log(
      JSON.stringify({
        stage,
        status: "stored",
        storage: "in-memory",
        model: terraModel,
        posts: terraPosts,
        generationId: stored.current.generationId,
        admitted: summary.admitted,
        rejected: summary.rejected,
        ignored: summary.ignored,
        elapsedMs: Math.round(performance.now() - terraStarted),
      })
    );

    const route = createKnowledgeBaseRoute(root, ports);
    function sameGeneration(read: RouteResult) {
      return (
        "identity" in read &&
        read.freshness === "verified-current" &&
        isDeepStrictEqual(read.identity, generationIdentity)
      );
    }
    function discovery(read: RouteResult) {
      check(
        (read.status === "ok" || read.status === "partial") && sameGeneration(read),
        `route-${read.status}${"reason" in read ? `:${read.reason}` : ""}`
      );
      return read;
    }

    stage = "semantic-route";
    const lexical = discovery(
      await route.read({ action: "search", query: QUERY, mode: "lexical", limit: ids.length })
    );
    check(
      lexical.mode === "lexical" && lexical.hits?.[0]?.id === calendar.id,
      "lexical-control-not-calendar"
    );
    const qwenStarted = performance.now();
    const qwenSignal = AbortSignal.timeout(GRANT_MS);
    const qwenGrant = closedGrant(
      "rerank",
      QWEN,
      stored.current.indexIdentity,
      {
        query: QUERY,
        corpus,
        generationId: stored.current.generationId,
        excerpts: qwenExcerpts,
      },
      qwenSignal
    );
    const ranked = discovery(
      await route.read(
        { action: "search", query: QUERY, mode: "semantic", limit: ids.length },
        {
          signal: qwenSignal,
          semantic: {
            kind: "qwen",
            modelAvailable: () => enabled() && qwenAvailable(),
            authorize: qwenGrant.authorize,
          },
        }
      )
    );
    const qwenModel = `${QWEN.target.provider}/${QWEN.modelId}`;
    const coverage = ranked.semanticCoverage;
    const hits = ranked.hits ?? [];
    // Fixed scorer returns this diagnostic only after parsing a real reply for every approved pair.
    check(
      qwenGrant.authorized() &&
        ranked.mode === "semantic" &&
        ranked.model === qwenModel &&
        ranked.candidateLimitReached === false &&
        coverage?.retrieved === ids.length &&
        coverage.evaluated === ids.length &&
        Number.isInteger(coverage.positivePairs) &&
        (coverage.positivePairs ?? 0) > 0 &&
        (coverage.positivePairs ?? 0) <= ids.length &&
        hits.every(({ reason }) => reason === "model-ranked candidate") &&
        isDeepStrictEqual(hits.map(({ id }) => id).sort(compareText), [...ids].sort(compareText)) &&
        hits[0]?.id === register.id,
      "qwen-order-coverage-or-identity-unverified"
    );
    console.log(
      JSON.stringify({
        stage,
        status: ranked.status,
        model: qwenModel,
        lexicalFirst: "calendar",
        ranked: hits.map(({ locator }) => locator.path),
        ...coverage,
        elapsedMs: Math.round(performance.now() - qwenStarted),
      })
    );

    stage = "originals";
    const originals = new Map<string, Buffer>();
    for (const { path, text, digest } of DOCUMENTS) {
      const read = await route.read({ action: "source", path });
      const bytes = Buffer.from(text);
      check(
        read.status === "source" &&
          sameGeneration(read) &&
          read.path === path &&
          read.locator.path === path &&
          read.complete &&
          !read.next &&
          read.byteStart === 0 &&
          read.byteEnd === bytes.length &&
          read.locator.digest === digest &&
          Buffer.from(read.text).equals(bytes),
        "current-original-bytes-unverified"
      );
      originals.set(path, Buffer.from(read.text));
    }
    function quote(locator: SourceLocator) {
      const bytes = originals.get(locator.path);
      check(
        bytes &&
          locator.byteStart >= 0 &&
          locator.byteEnd > locator.byteStart &&
          locator.byteEnd <= bytes.length,
        "model-evidence-outside-original"
      );
      return bytes.subarray(locator.byteStart, locator.byteEnd).toString("utf8");
    }

    stage = "relationship-evidence";
    const links = new Map<string, RouteRelationship>();
    for (const hit of hits) {
      for (const rel of hit.relationships) links.set(rel.id, rel);
      if (!hit.relatedPageIncomplete) continue;
      // Search displays only two neighbors per hit. Finish the exact section read if needed.
      const detail = discovery(
        await route.read({ action: "lookup", by: "section", value: hit.id, limit: 8 })
      );
      for (const rel of detail.relationships ?? []) links.set(rel.id, rel);
      if (detail.next) {
        // Terra can supply at most 12 proposals. Two pages must exhaust every neighborhood.
        const tail = discovery(await route.read(detail.next));
        check(!tail.next, "neighborhood-incomplete");
        for (const rel of tail.relationships ?? []) links.set(rel.id, rel);
      }
    }
    const edge = [...links.values()].find(
      (link) =>
        link.kind === "inferred" &&
        link.reason === "model-inferred lead; not an authored route" &&
        link.from === intake.id &&
        link.to === register.id &&
        link.source.path === intake.locator.path &&
        "target" in link &&
        "locator" in link.target &&
        link.target.locator?.path === register.locator.path &&
        quote(link.source).includes(ENTITY) &&
        quote(link.target.locator).includes(ENTITY)
    );
    const mention = [...links.values()].find(
      (link) =>
        link.kind === "entity-mention" &&
        link.reason === "supported mention; not an authored route" &&
        (link.from === register.id || link.from === intake.id) &&
        link.to === identity("entity", ENTITY) &&
        quote(link.source) === ENTITY
    );
    check(
      edge &&
        mention &&
        ![...links.values()].some(
          (link) =>
            link.kind === "inferred" && (link.from === calendar.id || link.to === calendar.id)
        ),
      "expected-directed-link-or-mention-unverified"
    );
    console.log(
      JSON.stringify({
        stage,
        status: "passed",
        generationId: stored.current.generationId,
        inferred: "intake->register",
        entityMention: ENTITY,
        currentOriginals: originals.size,
        fixture: "custody-v1",
        snapshotDigest: baseline.snapshotDigest,
      })
    );
  } catch (error) {
    console.log(
      JSON.stringify({
        stage,
        status: "failed",
        reason: error instanceof SmokeFailure ? error.message : "unexpected-failure",
      })
    );
    process.exitCode = 1;
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
}

if (enabled()) await trial();
else
  console.log(
    "NOT RUN: set both PENNY_KB_TERRA_LIVE=1 and PENNY_KB_QWEN_LIVE=1 for the synthetic integrated trial."
  );
