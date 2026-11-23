import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { runCli } from "../src/cli.js";
import { captureCorpus } from "../src/corpus.js";
import { DEFAULT_KB_HTTP_PORT } from "../src/config.js";
import { generation as parseGeneration } from "../src/neo4j-model.js";
import {
  Neo4jError,
  type Neo4jGeneration,
  type Neo4jGenerationRef,
  type Neo4jPublisher,
  type Neo4jSelection,
  type Neo4jStatus,
} from "../src/neo4j.js";
import {
  isProjectionCompanion,
  projectionDocumentId,
  projectionMetadataId,
  readProjectionMetadata,
  reconstructProjectionSource,
  resolveProjectionSpan,
  type ProjectedSection,
} from "../src/projection.js";
import {
  buildProvenanceGraph,
  type ModelProposal,
  type ModelProposalBatch,
} from "../src/provenance.js";
import {
  knowledgeBaseStatus,
  readProjectionManifest,
  refreshKnowledgeBase,
  type KnowledgeBaseMaintenancePorts,
} from "../src/refresh.js";

interface Stored {
  ref: Neo4jGenerationRef;
  projection: Neo4jGeneration;
}
class FixtureStore implements KnowledgeBaseMaintenancePorts {
  private readonly data = new Map<string, { current: Stored; previous?: Stored }>();
  attempts: (string | null)[] = [];
  beforeStatus?: () => Promise<void>;
  handlePublish?: (
    write: () => ReturnType<Neo4jPublisher["publish"]>
  ) => ReturnType<Neo4jPublisher["publish"]>;
  statusFailure?: Extract<Neo4jStatus, { health: "unavailable" }>["reason"];
  omitCompanions = false;

  lookup(worktreeId: string) {
    const history = this.data.get(worktreeId);
    if (!history) throw new Error("Expected stored fixture.");
    return history;
  }

  reader(worktreeId: string): ReturnType<KnowledgeBaseMaintenancePorts["reader"]> {
    return {
      status: async (expected) => {
        await this.beforeStatus?.();
        if (this.statusFailure)
          return { health: "unavailable", freshness: "unavailable", reason: this.statusFailure };
        const history = this.data.get(worktreeId);
        const current = history?.current.ref ?? null;
        return {
          health: "available",
          current,
          previous: history?.previous?.ref ?? null,
          freshness: !current
            ? "missing"
            : !expected
              ? "unverified"
              : current.indexIdentity === expected
                ? "current"
                : "stale",
        };
      },
      getItem: async (selection, id) => {
        const history = this.data.get(worktreeId);
        if (!history || history.current.ref.generationId !== selection.headId)
          throw new Neo4jError("stale");
        const stored = selection.mode === "current" ? history.current : history.previous;
        if (
          !stored ||
          (selection.mode === "current"
            ? stored.ref.indexIdentity !== selection.expectedIndexIdentity
            : stored.ref.generationId !== selection.previousId)
        )
          throw new Neo4jError("stale");
        const { documents, chunks, entities } = stored.projection;
        return (
          [...documents, ...chunks, ...entities].find(
            (item) => item.id === id && !(this.omitCompanions && isProjectionCompanion(item))
          ) ?? null
        );
      },
    };
  }

  publisher(worktreeId: string): Neo4jPublisher {
    return {
      publish: async (expected, candidate) => {
        this.attempts.push(expected);
        const write = async (): ReturnType<Neo4jPublisher["publish"]> => {
          const before = this.data.get(worktreeId);
          if ((before?.current.ref.generationId ?? null) !== expected) return { kind: "conflict" };
          // Exercise the T08 field-stripping validator; the mock only persists wire fields.
          const projection = parseGeneration(candidate, 4096, 1024 * 1024);
          const ref = { generationId: randomUUID(), indexIdentity: projection.indexIdentity };
          this.data.set(worktreeId, { current: { ref, projection }, previous: before?.current });
          return { kind: "published", generation: ref };
        };
        return this.handlePublish ? this.handlePublish(write) : write();
      },
    };
  }
}

const roots: string[] = [];
async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "penny-kb-refresh-"));
  roots.push(root);
  execFileSync("git", ["init", "--quiet", root]);
  return root;
}
async function file(root: string, path: string, text: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const indexPath = "docs/agents/AGENTS.md";
const targetPath = "docs/agents/target.md";
const renamedPath = "docs/agents/renamed.md";
const survivorPath = "docs/agents/survivor.md";
const indexBody = "# Routes\r\n\r\n- [Policy](target.md): MUST READ FOR 🐈 — exceptions apply.\r\n";
const targetBody = "# Policy\r\nBadge ledger\r\n## Exceptions\r\nPermit sealed entries.\r\n";
const survivorBody = "# Office\nBadge ledger is required.\n";

async function batch(
  root: string,
  specs: (
    quote: (
      path: string,
      excerpt: string
    ) => { path: string; digest: string; start: number; end: number; quote: string }
  ) => ModelProposal[]
): Promise<ModelProposalBatch> {
  const { documents } = await captureCorpus(root);
  const quote = (path: string, excerpt: string) => {
    const doc = documents.find((entry) => entry.path === path);
    if (!doc || !doc.text.includes(excerpt)) throw new Error("Missing fixture quote.");
    const start = doc.text.indexOf(excerpt);
    return { path, digest: doc.digest, start, end: start + excerpt.length, quote: excerpt };
  };
  return {
    snapshotDigest: buildProvenanceGraph(documents).snapshotDigest,
    modelId: "fixture",
    approvedModelIds: ["fixture"],
    maxBytes: 8192,
    maxItems: 16,
    proposalsJson: JSON.stringify(specs(quote)),
  };
}

async function published(
  root: string,
  store: FixtureStore,
  options?: Parameters<typeof refreshKnowledgeBase>[2]
) {
  const result = await refreshKnowledgeBase(root, store, options);
  expect(result).toMatchObject({ kind: "published", freshness: "current" });
  if (result.kind !== "published" || result.freshness !== "current")
    throw new Error("Expected fixture publication.");
  return result;
}

describe("maintenance over exact admitted originals", () => {
  it("reconciles add/edit/rename/delete, retains independently supported entities and resolves pruned edges", async () => {
    const root = await fixture();
    const store = new FixtureStore();
    await file(root, indexPath, indexBody);
    await file(root, targetPath, targetBody);
    await file(root, survivorPath, survivorBody);
    await file(root, "AGENTS.md", "# Root bootstrap must stay out.\n");
    const firstBatch = await batch(root, (quote) => [
      {
        kind: "inferred",
        from: quote(targetPath, "Badge ledger"),
        to: quote(survivorPath, "Badge ledger is required."),
        relation: "possible-dependent",
      },
      { kind: "entity", evidence: quote(targetPath, "Badge ledger") },
      { kind: "entity", evidence: quote(survivorPath, "Badge ledger") },
      { kind: "entity", evidence: quote(targetPath, "Permit sealed entries") },
      { kind: "span", evidence: quote(targetPath, "Permit sealed entries.") },
      {
        kind: "explicit",
        from: quote(indexPath, "[Policy](target.md)"),
        to: quote(targetPath, "Badge ledger"),
      },
    ]);
    const first = await published(root, store, { batch: firstBatch });
    const worktreeId = first.corpus.worktreeId;
    const old = store.lookup(worktreeId).current;
    const oldTarget = old.projection.documents.find(({ path }) => path === targetPath);
    const explicit = old.projection.edges.find(({ kind }) => kind === "explicit");
    const inferred = old.projection.edges.find(({ kind }) => kind === "inferred");
    if (!oldTarget || !explicit || !inferred) throw new Error("Missing fixture edge or document.");
    expect(explicit.to).toBe(oldTarget.id);
    expect(explicit.from).toBe(explicit.evidenceChunkId);
    expect(first.counts.semantic).toEqual({ status: "checked", admitted: 6, rejected: 0 });
    const initialStatus = await knowledgeBaseStatus(root, store);
    expect(initialStatus).toMatchObject({
      kind: "current",
      corpus: first.corpus,
      current: first.generation,
    });
    expect(first.generation.indexIdentity).not.toBe(first.corpus.revision);
    expect(await refreshKnowledgeBase(root, store, { batch: firstBatch })).toMatchObject({
      kind: "unchanged",
      generation: first.generation,
    });
    expect(store.attempts).toEqual([null]);

    // Both endpoints survive the edit but support for both relationships disappears.
    await file(root, indexPath, "# Routes\r\nNow read local guidance.\r\n");
    await file(root, targetPath, "# Policy\r\nFile only sealed receipts.\r\n");
    await file(root, "docs/agents/addition.md", "# Ordinary untracked addition\n");
    expect(await knowledgeBaseStatus(root, store)).toMatchObject({
      kind: "stale",
      indexedCorpusRevision: first.corpus.revision,
    });
    const secondBatch = await batch(root, (quote) => [
      { kind: "entity", evidence: quote(survivorPath, "Badge ledger") },
    ]);
    const second = await published(root, store, { batch: secondBatch });
    const { current, previous } = store.lookup(worktreeId);
    expect(previous?.ref).toEqual(first.generation);
    expect(current.projection.edges.map((edge) => edge.kind)).toEqual(["entity-mention"]);
    expect(
      current.projection.entities
        .filter((item) => !isProjectionCompanion(item))
        .map(({ name }) => name)
    ).toEqual(["Badge ledger"]);
    expect(current.projection.documents.map(({ path }) => path)).toEqual([
      indexPath,
      "docs/agents/addition.md",
      survivorPath,
      targetPath,
    ]);
    expect(current.projection.chunks.some(({ heading }) => heading === "Exceptions")).toBe(false);
    expect(
      current.projection.chunks.find(({ documentId }) => documentId === oldTarget.id)?.id
    ).toBe(inferred.from);

    const reader = store.reader(worktreeId);
    const prior: Neo4jSelection = {
      mode: "previous",
      headId: second.generation.generationId,
      previousId: first.generation.generationId,
    };
    expect(await readProjectionManifest(reader, prior, first.generation, worktreeId)).toMatchObject(
      { corpusRevision: first.corpus.revision }
    );
    const historical = readProjectionMetadata(
      await reader.getItem(prior, projectionMetadataId("edge", inferred.id))
    );
    if (historical?.kind !== "inferred") throw new Error("Missing previous inferred support.");
    const priorSections: ProjectedSection[] = [];
    for (const chunk of old.projection.chunks.filter(
      ({ documentId }) => documentId === oldTarget.id
    )) {
      const metadata = readProjectionMetadata(
        await reader.getItem(prior, projectionMetadataId("item", chunk.id))
      );
      if (metadata?.kind !== "section") throw new Error("Missing previous section support.");
      priorSections.unshift({ chunk, metadata }); // ID/page order need not be document order.
    }
    const source = reconstructProjectionSource(oldTarget, priorSections);
    expect(source?.text).toBe(targetBody);
    if (!source) throw new Error("Could not reconstruct previous source.");
    expect(reconstructProjectionSource(oldTarget, priorSections.slice(1))).toBeNull();
    expect(resolveProjectionSpan(source, historical.from.locator)).toBe("Badge ledger");
    expect(
      resolveProjectionSpan({ path: survivorPath, text: survivorBody }, historical.to.locator)
    ).toBe("Badge ledger is required.");
    const former = readProjectionMetadata(
      await reader.getItem(prior, projectionMetadataId("edge", explicit.id))
    );
    if (former?.kind !== "reference" || !former.reference.route)
      throw new Error("Missing previous explicit route.");
    expect(former.confirmations).toHaveLength(1);
    expect(former.reference.route.modality).toBe("required");
    expect(
      resolveProjectionSpan({ path: indexPath, text: indexBody }, former.reference.route.locator)
    ).toContain("🐈");
    expect(
      resolveProjectionSpan(
        { path: indexPath, text: "# Changed\n" },
        former.reference.route.locator
      )
    ).toBeNull();
    expect(former.reference.route.locator.byteEnd).toBe(Buffer.byteLength(indexBody));
    expect(former.reference.route.locator.end).toBe(indexBody.length);

    await rename(join(root, targetPath), join(root, renamedPath));
    await rm(join(root, survivorPath));
    await file(root, indexPath, indexBody); // Points to the removed path again.
    const third = await published(root, store);
    expect(third.counts).toMatchObject({
      brokenLinks: 1,
      unresolvedReferences: 1,
      semantic: { status: "not-requested" },
    });
    const latest = store.lookup(worktreeId).current.projection;
    expect(latest.documents.map(({ path }) => path)).toEqual([
      indexPath,
      "docs/agents/addition.md",
      renamedPath,
    ]);
    expect(
      latest.documents.some(
        ({ id }) => id === oldTarget.id || id === projectionDocumentId(survivorPath)
      )
    ).toBe(false);
    const diagnostic = latest.edges.find(({ kind }) => kind === "unresolved-reference");
    if (!diagnostic) throw new Error("Missing broken-link diagnostic.");
    expect(diagnostic.id).not.toBe(explicit.id);
    expect(
      readProjectionMetadata(
        latest.entities.find(({ id }) => id === projectionMetadataId("edge", diagnostic.id)) ?? null
      )
    ).toMatchObject({
      kind: "reference",
      reference: { target: { status: "unresolved", reason: "not-admitted", path: targetPath } },
    });
    await expect(
      reader.getItem(prior, projectionMetadataId("edge", explicit.id))
    ).rejects.toMatchObject({ code: "stale" });
  });

  it("checks additions during build and changes across publish; rebuilds a complete replacement", async () => {
    const root = await fixture();
    const store = new FixtureStore();
    await file(root, indexPath, indexBody);
    await file(root, targetPath, targetBody);
    store.beforeStatus = async () => {
      store.beforeStatus = undefined;
      await file(root, survivorPath, survivorBody);
    };
    expect(await refreshKnowledgeBase(root, store)).toMatchObject({
      kind: "stale",
      stage: "recheck",
    });
    expect(store.attempts).toHaveLength(0);
    const base = await published(root, store);
    store.handlePublish = async (write) => {
      const receipt = await write();
      await file(root, survivorPath, "# Changed during commit\n");
      return receipt;
    };
    expect(await refreshKnowledgeBase(root, store, { mode: "rebuild" })).toMatchObject({
      kind: "published",
      freshness: "stale",
      verification: { stage: "recheck" },
    });
    expect(await knowledgeBaseStatus(root, store)).toMatchObject({
      kind: "stale",
      indexedCorpusRevision: base.corpus.revision,
    });
    store.handlePublish = undefined;
    const fresh = await published(root, store, { mode: "rebuild" });
    const coverage = store.lookup(fresh.corpus.worktreeId).current.projection;
    // A fresh host observation of the same store doesn't rotate the head.
    expect(await knowledgeBaseStatus(root, { reader: (id) => store.reader(id) })).toMatchObject({
      kind: "current",
      current: fresh.generation,
    });
    const rebuilt = await published(root, store, { mode: "rebuild" });
    expect(rebuilt.generation.indexIdentity).toBe(fresh.generation.indexIdentity);
    expect(rebuilt.generation.generationId).not.toBe(fresh.generation.generationId);
    expect(store.lookup(fresh.corpus.worktreeId).current.projection).toEqual(coverage);
  });

  it("does not promote refused or partial state and separates distinct worktrees", async () => {
    const root = await fixture();
    const another = await fixture();
    const store = new FixtureStore();
    await file(root, targetPath, targetBody);
    await file(another, targetPath, targetBody);
    const first = await published(root, store);
    expect(await knowledgeBaseStatus(another, store)).toMatchObject({
      kind: "missing",
      current: null,
    });
    const second = await published(another, store);
    expect(second.corpus.worktreeId).not.toBe(first.corpus.worktreeId);
    const input = await batch(root, () => []);
    expect(
      await refreshKnowledgeBase(root, store, { batch: { ...input, approvedModelIds: [] } })
    ).toEqual({ kind: "refused", stage: "build", reason: "model-not-approved" });
    expect(store.attempts).toEqual([null, null]);
    store.omitCompanions = true;
    expect(await knowledgeBaseStatus(root, store)).toMatchObject({
      kind: "incomplete",
      health: "available",
      reason: "manifest-unverified",
    });
    store.omitCompanions = false;
    store.statusFailure = "unavailable";
    expect(await knowledgeBaseStatus(root, store)).toMatchObject({
      kind: "unavailable",
      health: "unavailable",
    });
    store.statusFailure = "refused";
    expect(await refreshKnowledgeBase(root, store)).toMatchObject({
      kind: "refused",
      stage: "status",
    });
    expect(store.attempts).toEqual([null, null]);
  });
});

it("does not report current or unchanged across a same-content head rotation after manifest read", async () => {
  const root = await fixture();
  const store = new FixtureStore();
  await file(root, targetPath, targetBody);
  await published(root, store);
  const rotating: KnowledgeBaseMaintenancePorts = {
    publisher: (id) => store.publisher(id),
    reader: (id) => {
      const reader = store.reader(id);
      return {
        ...reader,
        async getItem(...args) {
          const item = await reader.getItem(...args);
          const { ref, projection } = store.lookup(id).current;
          await store.publisher(id).publish(ref.generationId, projection);
          return item;
        },
      };
    },
  };
  expect(await knowledgeBaseStatus(root, rotating)).toMatchObject({ kind: "stale" });
  expect(await refreshKnowledgeBase(root, rotating)).toMatchObject({ kind: "stale" });
  expect(await refreshKnowledgeBase(root, rotating, { mode: "rebuild" })).toMatchObject({
    kind: "published",
    freshness: "superseded",
  });
});

describe("publication outcomes", () => {
  it("reconciles a lost reply against previous without treating it as current", async () => {
    const root = await fixture();
    const store = new FixtureStore();
    await file(root, targetPath, targetBody);
    store.handlePublish = async (commit) => {
      store.handlePublish = undefined;
      const committed = await commit();
      if (committed.kind !== "published") throw new Error("Fixture publication failed.");
      await published(root, store, { mode: "rebuild" });
      return {
        kind: "unknown",
        generationId: committed.generation.generationId,
        reason: "timeout",
      };
    };
    const result = await refreshKnowledgeBase(root, store);
    const status = await knowledgeBaseStatus(root, store);
    expect(status.previous).not.toBeNull();
    expect(result).toMatchObject({
      kind: "published",
      acknowledgment: "reconciled",
      freshness: "superseded",
      generation: status.previous,
    });
    expect(store.attempts).toHaveLength(2);
    const unobserved = { kind: "unknown", generationId: randomUUID(), reason: "timeout" } as const;
    store.handlePublish = async () => unobserved;
    expect(await refreshKnowledgeBase(root, store, { mode: "rebuild" })).toEqual(unobserved);
    expect(store.attempts).toHaveLength(3);
  });

  it("uses the prebuild head as CAS and does not retry the loser", async () => {
    const root = await fixture();
    const store = new FixtureStore();
    await file(root, targetPath, targetBody);
    const first = await published(root, store);
    let winner: Awaited<ReturnType<typeof published>> | undefined;
    store.handlePublish = async (write) => {
      store.handlePublish = undefined;
      winner = await published(root, store, { mode: "rebuild" });
      return write();
    };
    expect(await refreshKnowledgeBase(root, store, { mode: "rebuild" })).toEqual({
      kind: "conflict",
    });
    expect(store.attempts).toEqual([
      null,
      first.generation.generationId,
      first.generation.generationId,
    ]);
    if (!winner) throw new Error("Competing publication did not finish.");
    expect((await knowledgeBaseStatus(root, store)).current).toEqual(winner.generation);
  });

  it("distinguishes interruption before submit, committed lost reply, and unresolved lost reply", async () => {
    const root = await fixture();
    const store = new FixtureStore();
    await file(root, targetPath, targetBody);
    const interrupted = new AbortController();
    store.beforeStatus = async () => {
      interrupted.abort();
      store.beforeStatus = undefined;
    };
    expect(await refreshKnowledgeBase(root, store, { signal: interrupted.signal })).toMatchObject({
      kind: "interrupted",
      stage: "status",
    });
    expect(store.attempts).toHaveLength(0);
    store.handlePublish = async (commit) => {
      const receipt = await commit();
      if (receipt.kind !== "published") throw new Error("Fixture publication failed.");
      return { kind: "unknown", generationId: receipt.generation.generationId, reason: "timeout" };
    };
    const first = await published(root, store);
    expect(first.acknowledgment).toBe("reconciled");
    const proposal = randomUUID();
    const duringCommit = new AbortController();
    store.handlePublish = async () => {
      duringCommit.abort();
      return { kind: "unknown", generationId: proposal, reason: "cancelled" };
    };
    expect(
      await refreshKnowledgeBase(root, store, { mode: "rebuild", signal: duringCommit.signal })
    ).toEqual({ kind: "unknown", generationId: proposal, reason: "cancelled" });
    expect(store.attempts).toHaveLength(2);
    expect((await knowledgeBaseStatus(root, store)).current).toEqual(first.generation);
    store.handlePublish = async () => {
      throw new Neo4jError("limit");
    };
    expect(await refreshKnowledgeBase(root, store, { mode: "rebuild" })).toEqual({
      kind: "incomplete",
      stage: "publish",
      reason: "limit",
    });
    expect((await knowledgeBaseStatus(root, store)).current).toEqual(first.generation);
  });
});

it("runs the operator CLI with trusted config, without printing credentials or corpus bodies", async () => {
  const root = await fixture();
  const store = new FixtureStore();
  await file(root, targetPath, targetBody);
  const password = "fixture-secret-marker";
  const context = {
    cwd: root,
    env: { PENNY_KB_NEO4J_PASSWORD: password },
    connect: (config: Parameters<NonNullable<Parameters<typeof runCli>[1]["connect"]>>[0]) => {
      expect(config).toMatchObject({
        port: DEFAULT_KB_HTTP_PORT,
        auth: { username: "neo4j", password },
        limits: { maxConcurrentOperations: 1 },
      });
      return store;
    },
  };
  expect(await runCli(["--help"], { cwd: root, env: {} })).toMatchObject({ exitCode: 0 });
  expect(await runCli(["refresh", "--project-root", "relative"], context)).toMatchObject({
    exitCode: 2,
  });
  expect(
    await runCli(["status"], {
      ...context,
      env: { ...context.env, PENNY_KB_HTTP_PORT: "https://example.invalid" },
    })
  ).toMatchObject({ exitCode: 2 });
  expect(await runCli(["status"], context)).toMatchObject({ exitCode: 1 });
  expect(
    await runCli(["refresh", "--project-root", root], { ...context, cwd: join(root, "docs") })
  ).toMatchObject({ exitCode: 0 });
  const status = await runCli(["status"], context);
  expect(status.exitCode).toBe(0);
  expect(status.output).toContain('"kind":"current"');
  expect(status.output).not.toContain(password);
  expect(status.output).not.toContain("Badge ledger");
  expect(status.output).not.toContain(root);
});
