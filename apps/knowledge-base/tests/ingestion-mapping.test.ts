// Install the isolated HTTP double before importing the graph adapter.
import {
  capture,
  config,
  context,
  doc,
  fixture,
  graphReadAuthority,
  isolatedStore,
  namespace,
  predicate,
  primary,
  publishBaseline,
  qualifiedFixture,
  readRequest,
  support,
  vocabularyPin,
} from "./ingestion-mapping-graph-fixture.js";
import { describe, expect, it } from "vitest";
import type { CorpusCapture } from "../src/corpus.js";
import { readReviewedRelationship } from "../src/ingestion/mapping-read.js";
import { readEligibleReview } from "../src/ingestion/mapping-review.js";
import { stageReviewedProjection } from "../src/ingestion/mapping.js";
import type {
  PublicationEntry,
  PublicationOperation,
  PublicationSnapshot,
} from "../src/ingestion/publication.js";
import { compareRecheckManifests } from "../src/ingestion/recheck-manifest.js";
import { assessDependencyRecheck, planDependencyRecheck } from "../src/ingestion/recheck.js";
import { createNeo4jPublisher, createNeo4jReader, type Neo4jSelection } from "../src/neo4j.js";
import { projectionDocumentId, projectionMetadataId } from "../src/projection.js";
import { identity, sha256 } from "../src/provenance-source.js";
import { readProjectionManifest } from "../src/refresh.js";
import { present } from "./ingestion-mapping-fixture.js";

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
    const former = readRequest(published.generation, f.entry);
    const oldAuthority = graphReadAuthority(
      capture.worktreeId,
      published.generation,
      f.entry,
      f.journal,
      f.final.access
    );
    expect(
      await readReviewedRelationship(
        reader,
        capture,
        {
          ...former,
          selection: {
            mode: "previous",
            headId: committed.generation.generationId,
            previousId: published.generation.generationId,
          },
        },
        oldAuthority
      )
    ).toBeNull();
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

  it("will not stage gated context as reviewed evidence, even with a matching owner observation", () => {
    const gatedPath = "docs/penny/synthetic-gated.md";
    const gatedText = "Synthetic gated context.";
    const gatedOriginal = doc(gatedPath, gatedText);
    const withGatedContext = { ...capture, documents: [...capture.documents, gatedOriginal] };
    const f = fixture();
    f.journal.current({
      ...f.reviewState,
      sourceText: (path) => withGatedContext.documents.find((item) => item.path === path)?.text,
    });
    const revision = f.journal.submit({
      ...f.draft,
      scope: "synthetic-gated-context",
      evidence: {
        ...f.draft.evidence,
        contrary: [],
        context: [
          {
            path: gatedPath,
            digest: gatedOriginal.digest,
            start: 0,
            end: gatedText.length,
            quote: gatedText,
          },
        ],
      },
    });
    const review = f.journal.accept(revision);
    const entry = { ...f.entry, claim: { ...f.entry.claim, review } };
    const { at, qualification } = qualifiedFixture(withGatedContext, f.eligibility.at.head);
    const basis = { ...at, qualification, entries: [] };
    const op = { ...f.proposal(entry), expected: basis };
    const snapshot = {
      basis,
      eligibility: { at, assertions: [entry], withdrawals: [] },
      approval: op,
      publishAuthority: op,
    } satisfies PublicationSnapshot;
    expect(stageReviewedProjection(withGatedContext, snapshot, op)).toEqual({
      kind: "blocked",
      reason: "source-mismatch",
    });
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
