import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it, vi } from "vitest";
import type { CorpusCapture } from "../src/corpus.js";
import { readEligibleReview } from "../src/ingestion/mapping-review.js";
import { stageReviewedProjection } from "../src/ingestion/mapping.js";
import type { Qualification } from "../src/ingestion/publication-qualification.js";
import type {
  PublicationEntry,
  PublicationOperation,
  PublicationSnapshot,
} from "../src/ingestion/publication.js";
import { compareRecheckManifests } from "../src/ingestion/recheck-manifest.js";
import { assessDependencyRecheck, planDependencyRecheck } from "../src/ingestion/recheck.js";
import type { RevisionDraft } from "../src/ingestion/reviews.js";
import * as cypher from "../src/neo4j-cypher.js";
import { generation, generationId, itemId, record } from "../src/neo4j-model.js";
import {
  createNeo4jPublisher,
  createNeo4jReader,
  type Neo4jConfig,
  type Neo4jGeneration,
  type Neo4jGenerationRef,
  type Neo4jSelection,
} from "../src/neo4j.js";
import { buildProjection, projectionDocumentId, projectionMetadataId } from "../src/projection.js";
import { identity, sha256 } from "../src/provenance-source.js";
import { readProjectionManifest } from "../src/refresh.js";
import { present, syntheticHistory } from "./ingestion-mapping-fixture.js";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("node:http", () => ({ default: { Agent: class {}, request } }));

const support = "🟣 The violet tile belongs in the tray.";
const context = "Use the test tray only.";
const contrary = "The old tray stored loose tiles elsewhere.";
const namespace = "tile";
const subject = { term: "tile", sense: "component", type: "part" };
const predicate = { term: "belongs in", sense: "designated-storage", type: "relationship" };
const object = { term: "tile", sense: "tray-model", type: "container" };
const primary = "docs/agents/tile.md";
const doc = (path: string, text: string) => ({ path, text, digest: sha256(text) });
const capture: CorpusCapture = {
  worktreeId: sha256("isolated-worktree"),
  revision: sha256("isolated-corpus"),
  documents: [
    doc(primary, `# Tile\r\n${support}\r\n${context}\r\n${contrary}\r\n`),
    doc("docs/agents/bounded.md", "# Bounded example\nAn amber tile.\n"),
    doc("docs/agents/unseen.md", "# Held-out example\nA blue tray.\n"),
  ],
};
const vocabularyPin = "reviewed-fixture-v1";
const config: Neo4jConfig = {
  port: 17474,
  worktreeId: capture.worktreeId,
  auth: { username: "fixture-only", password: "inert-test-marker" },
  limits: {
    timeoutMs: 3000,
    maxRecords: 128,
    maxRequestBytes: 64 * 1024,
    maxResponseBytes: 64 * 1024,
    maxPageSize: 8,
    maxConcurrentOperations: 1,
  },
};

function baseline(input = capture) {
  const built = buildProjection(input);
  if (built.kind !== "ready") throw Error("Fixture baseline refused");
  return built.generation;
}

function qualifiedFixture(corpusCapture: CorpusCapture, head: string) {
  const base = baseline(corpusCapture);
  const originals = base.documents.map(({ id, path, revision }) => ({
    id,
    sha256: revision,
    root: "fixture",
    version: "v1",
    portions: base.chunks
      .filter((chunk) => chunk.documentId === id)
      .map((chunk) => ({ id: chunk.id, classId: "prose", sha256: sha256(chunk.text) })),
    path,
  }));
  function portionAt(path: string) {
    return present(present(originals.find((o) => o.path === path)).portions[0]).id;
  }
  const bounded = portionAt("docs/agents/bounded.md");
  const unseen = portionAt("docs/agents/unseen.md");
  const extraction = {
    version: "fixture-extractor",
    sha256: sha256("exact extractor settings"),
    maxBytesRead: 100,
  };
  const corpus = {
    revision: corpusCapture.revision,
    originals: originals.map(({ path: _, ...original }) => original),
  };
  const plan = {
    corpus,
    config: extraction,
    exposedSha256: [],
    classes: [
      { root: "fixture", version: "v1", classId: "prose", bounded: [bounded], unseen: [unseen] },
    ],
  };
  const qualification: Qualification = {
    plan,
    bounded: {
      plan,
      assessor: "fixture-a",
      results: [{ portionId: bounded, bytesRead: 10, outcome: "pass" }],
    },
    unseen: { plan, assessor: "fixture-b", results: [{ portionId: unseen, outcome: "pass" }] },
  };
  const at = { target: corpusCapture.worktreeId, head, corpus, config: extraction, vocabularyPin };
  return { at, originals, qualification };
}

function fixture(head = "synthetic-head") {
  const original = present(capture.documents.find(({ path }) => path === primary));
  function quote(text: string) {
    const start = original.text.indexOf(text);
    return { path: primary, digest: original.digest, start, end: start + text.length, quote: text };
  }
  const draft: RevisionDraft = {
    previous: null,
    subject,
    predicate,
    object,
    scope: "violet-tile/test-tray",
    evidence: { support: [quote(support)], context: [quote(context)], contrary: [quote(contrary)] },
    corpusPin: capture.revision,
    vocabularyPin,
    disposition: "add",
    reason: "Record the fixture scope.",
  };
  const reviewState = {
    corpusPin: capture.revision,
    vocabularyPin,
    sourceText: (key: string) => capture.documents.find(({ path }) => path === key)?.text,
    termApproved: (term: unknown) =>
      [subject, predicate, object].some((t) => isDeepStrictEqual(t, term)),
  };
  const journal = syntheticHistory("fixture-mapping", reviewState);
  const revision = journal.submit(draft);
  const disputed = journal.decide(revision, "dispute");
  const pending = readEligibleReview(journal.history, revision.pin, disputed.access);
  const final = journal.decide(revision, "accept", disputed.record);
  const review = present(readEligibleReview(journal.history, revision.pin, final.access));
  const { at, originals, qualification } = qualifiedFixture(capture, head);
  const {
    portions,
    id,
    sha256: originalSha256,
  } = present(originals.find(({ path }) => path === primary));
  const portion = present(portions[0]);
  const entry: PublicationEntry = {
    portionId: portion.id,
    source: { originalId: id, originalSha256, portionSha256: portion.sha256 },
    claim: {
      from: { kind: "instance", namespace, id: "tile", term: subject },
      to: { kind: "sense", namespace, id: "tile", term: object },
      relationship: { namespace, term: predicate },
      review,
    },
  };
  const basis = { ...at, qualification, entries: [] };
  const eligibility = { at, assertions: [structuredClone(entry)], withdrawals: [] };
  function proposal(after = entry): PublicationOperation {
    return {
      id: "isolated-publication",
      actor: "fixture-writer",
      expected: basis,
      diff: [{ before: null, after }],
    };
  }
  function snapshot(operation: PublicationOperation): PublicationSnapshot {
    return { basis, eligibility, approval: operation, publishAuthority: operation };
  }
  return {
    entry,
    proposal,
    snapshot,
    eligibility,
    draft,
    journal,
    pending,
    final,
    revision,
    reviewState,
  };
}

/** Inert Query API double: persist received wire fields, never a reference to the input projection. */
function isolatedStore() {
  let current: { ref: Neo4jGenerationRef; rows: Neo4jGeneration } | undefined;
  let previous: Neo4jGenerationRef | undefined;
  const publications: (string | null)[] = [];
  request.mockImplementation((_options: unknown, receive: (reply: PassThrough) => void) => {
    const stream = new EventEmitter();
    return Object.assign(stream, {
      destroy: () => stream,
      end(body: string) {
        const wire: unknown = JSON.parse(body);
        const { statement, parameters } = record(wire);
        const p = record(parameters);
        function respond(column: string, rows: unknown[]) {
          queueMicrotask(() => {
            const response = Object.assign(new PassThrough(), {
              statusCode: 202,
              complete: true,
              headers: { "content-type": "application/json" },
            });
            receive(response);
            response.end(
              JSON.stringify({ data: { fields: [column], values: rows.map((row) => [row]) } })
            );
          });
        }
        if (statement === cypher.publish) {
          expect(p.worktree).toBe(config.worktreeId);
          const expected = p.expected === null ? null : generationId(p.expected);
          publications.push(expected);
          if (expected !== (current?.ref.generationId ?? null)) return respond("published", []);
          const rows = generation(p, config.limits.maxRecords, config.limits.maxRequestBytes);
          const ref = {
            generationId: generationId(p.generationId),
            indexIdentity: rows.indexIdentity,
          };
          previous = current?.ref;
          current = { ref, rows };
          return respond("published", [ref]);
        }
        if (statement === cypher.status) {
          expect(p.worktree).toBe(config.worktreeId);
          return respond("status", [
            {
              currentId: current?.ref.generationId ?? null,
              previousId: previous?.generationId ?? null,
              current: current ? { ...current.ref, schemaVersion: 1 } : null,
              previous: previous ? { ...previous, schemaVersion: 1 } : null,
            },
          ]);
        }
        const selected = present(current);
        expect(p.generationId).toBe(selected.ref.generationId);
        expect(statement).not.toContain(support);
        const id = itemId(p.id);
        if (statement === cypher.getItem) {
          const { documents, chunks, entities } = selected.rows;
          return respond(
            "item",
            [...documents, ...chunks, ...entities].filter((row) => row.id === id)
          );
        }
        if (statement === cypher.neighbors) {
          return respond(
            "edge",
            selected.rows.edges.filter((edge) => edge.from === id || edge.to === id)
          );
        }
        throw Error("Unexpected isolated graph query");
      },
    });
  });
  return { publications, current: () => current?.ref };
}

async function publishBaseline() {
  const result = await createNeo4jPublisher(config).publish(null, baseline());
  if (result.kind !== "published") throw Error("Fixture baseline not published");
  return result.generation;
}

describe("reviewed graph staging through the existing adapter", () => {
  it("round-trips distinct namespace, sense and instance, exact directed edge, and authenticated owner decision", async () => {
    const store = isolatedStore();
    const before = await publishBaseline();
    const f = fixture(before.generationId);
    expect(f.pending).toBeNull();
    const op = f.proposal();
    const snapshot = f.snapshot(op);
    expect(
      stageReviewedProjection(
        capture,
        {
          ...snapshot,
          eligibility: {
            ...f.eligibility,
            assertions: [],
          },
        },
        op
      )
    ).toEqual({ kind: "blocked", reason: "ineligible-survivor" });
    const staged = stageReviewedProjection(capture, f.snapshot(op), op);
    if (staged.kind !== "ready") throw Error(`Fixture staging blocked: ${staged.reason}`);
    expect(staged.expectedHead).toBe(before.generationId);
    expect(staged.generation.indexIdentity).not.toBe(before.indexIdentity);
    const result = await createNeo4jPublisher(config).publish(
      staged.expectedHead,
      staged.generation
    );
    if (result.kind !== "published") throw Error("Fixture mapped graph not published");
    const reader = createNeo4jReader(config);
    const selection: Neo4jSelection = {
      mode: "current",
      headId: result.generation.generationId,
      expectedIndexIdentity: staged.generation.indexIdentity,
    };
    expect(await reader.status(staged.generation.indexIdentity)).toMatchObject({
      freshness: "current",
      current: result.generation,
      previous: before,
    });
    expect(
      await readProjectionManifest(reader, selection, result.generation, capture.worktreeId)
    ).toMatchObject({ corpusRevision: capture.revision });
    const namespaceRow = present(
      staged.generation.entities.find(({ id }) => id.startsWith("kb-reviewed-namespace:"))
    );
    const from = present(
      staged.generation.entities.find(({ id }) => id.startsWith("kb-reviewed-instance:"))
    );
    const to = present(
      staged.generation.entities.find(({ id }) => id.startsWith("kb-reviewed-sense:"))
    );
    expect(new Set([namespaceRow.id, from.id, to.id]).size).toBe(3);
    for (const [id, value] of [
      [namespaceRow.id, { kind: "namespace", id: namespace }],
      [from.id, f.entry.claim.from],
      [to.id, f.entry.claim.to],
    ] as const) {
      const item = await reader.getItem(selection, id);
      expect(item).toEqual({ kind: "entity", id, name: JSON.stringify(value) });
    }
    const edge = present((await reader.neighbors(selection, from.id, { limit: 8 })).items[0]);
    expect(edge).toEqual({
      id: identity("kb-reviewed-edge", f.revision.claimId),
      from: from.id,
      to: to.id,
      kind: identity(
        "kb-reviewed-relation",
        namespace,
        predicate.term,
        predicate.sense,
        predicate.type
      ),
      evidenceChunkId: f.entry.portionId,
    });
    expect(await reader.neighbors(selection, to.id, { limit: 8 })).toEqual({
      items: [edge],
      nextAfter: null,
    });
    const evidence = await reader.getItem(selection, edge.evidenceChunkId);
    if (evidence?.kind !== "chunk") throw Error("Missing mapped evidence chunk");
    expect(evidence.documentId).toBe(projectionDocumentId(primary));
    expect(evidence.text).toContain(support);
    const meta = await reader.getItem(selection, projectionMetadataId("edge", edge.id));
    if (meta?.kind !== "entity") throw Error("Missing mapped edge metadata");
    const readback: unknown = JSON.parse(meta.name);
    expect(readback).toEqual({
      metadata: {
        kind: "reviewed-relationship",
        id: edge.id,
        portionId: f.entry.portionId,
        source: f.entry.source,
        claim: {
          from: f.entry.claim.from,
          to: f.entry.claim.to,
          relationship: { namespace, term: predicate },
          review: { revision: f.revision, decision: f.final.record },
        },
      },
    });
    expect(f.final.record.intent.kind).toBe("resolve");
    expect(f.final.record.reviewer.capacity).toBe("owner");
    expect(meta.name).not.toContain(f.final.access.decision);
    expect(meta.name).not.toContain("fixture-issued-");
    expect(store.publications).toEqual([null, before.generationId]);
  });

  it("publishes a covered withdrawal after exact recheck and removes its directed edge from the new head", async () => {
    const store = isolatedStore();
    const before = await publishBaseline();
    const publisher = createNeo4jPublisher(config);
    const f = fixture(before.generationId);
    const addition = f.proposal();
    const stageAdd = stageReviewedProjection(capture, f.snapshot(addition), addition);
    if (stageAdd.kind !== "ready") throw Error("Fixture addition did not stage");
    const published = await publisher.publish(stageAdd.expectedHead, stageAdd.generation);
    if (published.kind !== "published") throw Error("Fixture addition did not publish");

    const updated: CorpusCapture = {
      ...capture,
      revision: sha256("edited fixture corpus"),
      documents: capture.documents.map((entry) =>
        entry.path === primary ? doc(primary, "# Tile\r\nStorage designation removed.\r\n") : entry
      ),
    };
    const manifest = (snapshot: CorpusCapture) => ({
      corpusPin: snapshot.revision,
      vocabularyPin,
      sources: snapshot.documents.map(({ path, digest }) => ({ path, digest })),
    });
    const historical = manifest(capture);
    const current = manifest(updated);
    const delta = present(compareRecheckManifests(historical, current));
    const plan = present(planDependencyRecheck(delta, f.revision, f.revision));
    const currentText = (key: string) => updated.documents.find(({ path }) => path === key)?.text;
    const scan = {
      planPin: plan.pin,
      sources: plan.sources.map((source) => ({
        ...source,
        status: "checked" as const,
        evidence: { support: [], context: [], contrary: [] },
      })),
    };
    const rechecked = assessDependencyRecheck(
      delta,
      f.revision,
      f.revision,
      scan,
      f.reviewState.sourceText,
      currentText
    );
    if (rechecked.status !== "complete" || !rechecked.lastSupportLost)
      throw Error("Fixture still has support");
    f.journal.current({
      ...f.reviewState,
      corpusPin: updated.revision,
      sourceText: currentText,
      withdrawalRecheck: (pin, recheckPin) =>
        pin === f.revision.pin && recheckPin === rechecked.pin
          ? { historical, current, scan, historicalText: f.reviewState.sourceText }
          : undefined,
    });
    const review = f.journal.accept(
      f.journal.submit({
        ...f.draft,
        previous: f.revision.pin,
        evidence: rechecked.evidence,
        corpusPin: updated.revision,
        disposition: "withdraw",
        recheckPin: rechecked.pin,
        reason: "Last fixture support was removed.",
      })
    );
    const { at, originals, qualification } = qualifiedFixture(
      updated,
      published.generation.generationId
    );
    const original = present(originals.find(({ path }) => path === primary));
    const section = present(original.portions.find(({ id }) => id === f.entry.portionId));
    const source = {
      originalId: original.id,
      originalSha256: original.sha256,
      portionSha256: section.sha256,
    };
    const basis = { ...at, qualification, entries: [f.entry] };
    const op: PublicationOperation = {
      id: "fixture-withdrawal",
      actor: addition.actor,
      expected: basis,
      diff: [{ before: f.entry, after: null, withdrawal: { source, review } }],
    };
    const status: PublicationSnapshot = {
      basis,
      approval: op,
      publishAuthority: op,
      eligibility: { at, assertions: [], withdrawals: [{ before: f.entry, source, review }] },
    };
    const stage = stageReviewedProjection(updated, status, op);
    if (stage.kind !== "ready") throw Error(`Fixture withdrawal blocked: ${stage.reason}`);
    const committed = await publisher.publish(stage.expectedHead, stage.generation);
    if (committed.kind !== "published") throw Error("Fixture withdrawal did not publish");
    const reader = createNeo4jReader(config);
    const selection: Neo4jSelection = {
      mode: "current",
      headId: committed.generation.generationId,
      expectedIndexIdentity: committed.generation.indexIdentity,
    };
    const oldEdge = present(
      stageAdd.generation.edges.find(
        ({ id }) => id === identity("kb-reviewed-edge", f.revision.claimId)
      )
    );
    expect(await reader.neighbors(selection, oldEdge.from, { limit: 8 })).toEqual({
      items: [],
      nextAfter: null,
    });
    expect(await reader.getItem(selection, projectionMetadataId("edge", oldEdge.id))).toBeNull();
    expect(await reader.getItem(selection, section.id)).toMatchObject({
      kind: "chunk",
      text: "# Tile\r\nStorage designation removed.\r\n",
    });
    expect(store.publications).toEqual([
      null,
      before.generationId,
      published.generation.generationId,
    ]);
  });

  const wrong: Record<string, (claim: PublicationEntry["claim"]) => PublicationEntry["claim"]> = {
    direction: (claim) => ({ ...claim, from: claim.to, to: claim.from }),
    "endpoint kind": (claim) => ({ ...claim, from: { ...claim.from, kind: "sense" } }),
    "endpoint identity with identical term": (claim) => ({
      ...claim,
      to: { ...claim.to, id: "other-tray" },
    }),
    "endpoint type": (claim) => ({
      ...claim,
      to: { ...claim.to, term: { ...claim.to.term, type: "part" } },
    }),
    "relationship type": (claim) => ({
      ...claim,
      relationship: {
        ...claim.relationship,
        term: { ...claim.relationship.term, type: "not-a-relationship" },
      },
    }),
    "different authentication proof": (claim) => ({
      ...claim,
      review: { ...claim.review, decision: { ...claim.review.decision, proofId: "other-proof" } },
    }),
  };
  it.each(Object.entries(wrong))(
    "blocks wrong %s before a generation can be submitted",
    async (_axis, alter) => {
      const store = isolatedStore();
      const before = await publishBaseline();
      const f = fixture(before.generationId);
      const op = f.proposal({ ...f.entry, claim: alter(f.entry.claim) });
      expect(stageReviewedProjection(capture, f.snapshot(op), op)).toEqual({
        kind: "blocked",
        reason: "ineligible-survivor",
      });
      expect(store.current()).toEqual(before);
      expect(store.publications).toEqual([null]);
    }
  );

  it("withholds a superseded or stale journal decision and a stale publication approval", () => {
    const f = fixture();
    const op = f.proposal();
    expect(readEligibleReview(f.journal.history, f.revision.pin, f.final.access)).toEqual(
      f.entry.claim.review
    );
    f.journal.current({ ...f.reviewState, vocabularyPin: "replacement-vocabulary" });
    expect(readEligibleReview(f.journal.history, f.revision.pin, f.final.access)).toBeNull();
    f.journal.submit({ ...f.draft, disposition: "keep", previous: f.revision.pin });
    f.journal.current(f.reviewState);
    expect(readEligibleReview(f.journal.history, f.revision.pin, f.final.access)).toBeNull();
    const snapshot = f.snapshot(op);
    expect(
      stageReviewedProjection(
        capture,
        { ...snapshot, eligibility: { ...f.eligibility, assertions: [] } },
        op
      )
    ).toEqual({ kind: "blocked", reason: "ineligible-survivor" });
    expect(
      stageReviewedProjection(capture, snapshot, { ...op, id: "different-operation" })
    ).toEqual({ kind: "blocked", reason: "approval" });
  });

  it("checks actual captured bytes even when the owner snapshots and operation still agree", () => {
    const f = fixture();
    const op = f.proposal();
    const drift = {
      ...capture,
      documents: capture.documents.map((entry) =>
        entry.path === primary
          ? doc(primary, entry.text.replace(context, "Changed context."))
          : entry
      ),
    };
    expect(stageReviewedProjection(drift, f.snapshot(op), op)).toEqual({
      kind: "blocked",
      reason: "source-mismatch",
    });
    expect(
      stageReviewedProjection({ ...capture, revision: sha256("new-corpus") }, f.snapshot(op), op)
    ).toEqual({ kind: "blocked", reason: "capture-mismatch" });
  });
});
