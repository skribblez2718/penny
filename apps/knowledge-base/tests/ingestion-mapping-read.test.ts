// Install the isolated HTTP double before importing the graph adapter.
import {
  baseline,
  capture,
  config,
  context,
  doc,
  fixture,
  graphReadAuthority,
  isolatedStore,
  object,
  predicate,
  primary,
  publishBaseline,
  readRequest,
  requestCount,
  subject,
  support,
  vocabularyPin,
} from "./ingestion-mapping-graph-fixture.js";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { captureInventory, type CaptureOriginal } from "../src/ingestion/capture.js";
import {
  readReviewedRelationship,
  type ReviewedGraphReadAuthority,
  type ReviewedGraphReadRequest,
} from "../src/ingestion/mapping-read.js";
import { readEligibleReview } from "../src/ingestion/mapping-review.js";
import type { InventoryMappingCapture } from "../src/ingestion/mapping-source.js";
import { stageReviewedProjection } from "../src/ingestion/mapping.js";
import type { Qualification } from "../src/ingestion/publication-qualification.js";
import type {
  PublicationEntry,
  PublicationOperation,
  PublicationSnapshot,
} from "../src/ingestion/publication.js";
import type { RevisionDraft } from "../src/ingestion/reviews.js";
import {
  createNeo4jPublisher,
  createNeo4jReader,
  type Neo4jEdge,
  type Neo4jItem,
} from "../src/neo4j.js";
import { sealProjection } from "../src/projection.js";
import { identity, sha256 } from "../src/provenance-source.js";
import { present, syntheticHistory } from "./ingestion-mapping-fixture.js";

async function mappedFixture() {
  const store = isolatedStore();
  const head = await publishBaseline();
  const f = fixture(head.generationId);
  const op = f.proposal();
  const staged = stageReviewedProjection(capture, f.snapshot(op), op);
  if (staged.kind !== "ready") throw new Error(staged.reason);
  const result = await createNeo4jPublisher(config).publish(staged.expectedHead, staged.generation);
  if (result.kind !== "published") throw new Error("Fixture not published");
  const reader = createNeo4jReader(config);
  const input = readRequest(result.generation, f.entry);
  const authority = graphReadAuthority(
    capture.worktreeId,
    result.generation,
    f.entry,
    f.journal,
    f.final.access
  );
  return {
    store,
    reader,
    input,
    authority,
    f,
    read: () => readReviewedRelationship(reader, capture, input, authority),
  };
}

describe("checked typed graph readback", () => {
  it("keeps separate claims on one portion and fences exact current and retained IDs even with equal index content", async () => {
    isolatedStore();
    const head = await publishBaseline();
    const f = fixture(head.generationId);
    const secondRevision = f.journal.submit({
      ...f.draft,
      scope: "violet-tile/second-reviewed-scope",
    });
    const disputed = f.journal.decide(secondRevision, "dispute");
    const secondDecision = f.journal.decide(secondRevision, "accept", disputed.record);
    const secondReview = present(
      readEligibleReview(f.journal.history, secondRevision.pin, secondDecision.access)
    );
    const second: PublicationEntry = {
      ...f.entry,
      claim: { ...f.entry.claim, review: secondReview },
    };
    const op: PublicationOperation = {
      ...f.proposal(),
      diff: [
        { before: null, after: f.entry },
        { before: null, after: second },
      ],
    };
    const snapshot = f.snapshot(op);
    const staged = stageReviewedProjection(
      capture,
      {
        ...snapshot,
        eligibility: {
          ...f.eligibility,
          assertions: [structuredClone(f.entry), structuredClone(second)],
        },
      },
      op
    );
    if (staged.kind !== "ready") throw new Error(staged.reason);
    const publisher = createNeo4jPublisher(config);
    const first = await publisher.publish(staged.expectedHead, staged.generation);
    if (first.kind !== "published") throw new Error("Fixture not published");
    const reader = createNeo4jReader(config);
    const fixtureEntries = [
      { entry: f.entry, access: f.final.access },
      { entry: second, access: secondDecision.access },
    ];
    const edgeIds = new Set<string>();
    for (const { entry, access } of fixtureEntries) {
      const input = readRequest(first.generation, entry);
      const authority = graphReadAuthority(
        capture.worktreeId,
        first.generation,
        entry,
        f.journal,
        access
      );
      const typed = present(await readReviewedRelationship(reader, capture, input, authority));
      expect(typed.entry).toEqual(entry);
      expect(typed.entry.claim.from.kind).toBe("instance");
      expect(typed.entry.claim.to.kind).toBe("sense");
      expect(typed.entry.claim.relationship.term).toEqual(predicate);
      expect(typed.locator).toMatchObject({
        path: primary,
        digest: f.entry.source.originalSha256,
        byteEnd: Buffer.byteLength(present(capture.documents[0]).text),
      });
      expect(typed.edge.evidenceChunkId).toBe(f.entry.portionId);
      expect(typed.edge.id).toBe(identity("kb-reviewed-edge", entry.claim.review.revision.claimId));
      edgeIds.add(typed.edge.id);
    }
    expect(edgeIds.size).toBe(2);
    const duplicate: PublicationOperation = {
      ...op,
      diff: [present(op.diff[0]), present(op.diff[0])],
    };
    expect(stageReviewedProjection(capture, f.snapshot(duplicate), duplicate)).toEqual({
      kind: "blocked",
      reason: "invalid-diff",
    });

    const twin = await publisher.publish(first.generation.generationId, staged.generation);
    if (twin.kind !== "published") throw new Error("Fixture twin not published");
    expect(twin.generation.indexIdentity).toBe(first.generation.indexIdentity);
    const input = readRequest(first.generation, f.entry);
    const authority = graphReadAuthority(
      capture.worktreeId,
      first.generation,
      f.entry,
      f.journal,
      f.final.access
    );
    await expect(readReviewedRelationship(reader, capture, input, authority)).rejects.toMatchObject(
      { code: "stale" }
    );
    const historical: ReviewedGraphReadRequest = {
      ...input,
      selection: {
        mode: "previous",
        headId: twin.generation.generationId,
        previousId: first.generation.generationId,
      },
    };
    expect(await readReviewedRelationship(reader, capture, historical, authority)).toMatchObject({
      mode: "previous",
      generation: first.generation,
      entry: f.entry,
    });
    f.journal.current({ ...f.reviewState, termApproved: () => false });
    expect(await readReviewedRelationship(reader, capture, historical, authority)).toBeNull();
    f.journal.current(f.reviewState);
    const third = await publisher.publish(twin.generation.generationId, baseline());
    if (third.kind !== "published") throw new Error("Fixture head not rotated");
    await expect(
      readReviewedRelationship(reader, capture, historical, authority)
    ).rejects.toMatchObject({ code: "stale" });
  });

  const edgeChanges: Record<string, (edge: Neo4jEdge) => Neo4jEdge | null> = {
    direction: (edge) => ({ ...edge, from: edge.to, to: edge.from }),
    "relationship kind": (edge) => ({ ...edge, kind: "explicit" }),
    "evidence chunk": (edge) => ({ ...edge, evidenceChunkId: "unrelated-portion" }),
    "missing physical edge": () => null,
  };
  it.each(Object.entries(edgeChanges))(
    "rejects %s even with an unchanged companion",
    async (_name, alter) => {
      const fixture = await mappedFixture();
      fixture.store.alterEdge(alter);
      await expect(fixture.read()).rejects.toMatchObject({ code: "invalid-response" });
    }
  );

  const itemChanges: Record<string, (item: Neo4jItem) => unknown> = {
    "wrong endpoint sense": (item) =>
      item.kind === "entity" && item.id.startsWith("kb-reviewed-sense:")
        ? { ...item, name: item.name.replace("tray-model", "different-tray-model") }
        : item,
    "wrong vocabulary pin in companion": (item) =>
      item.kind === "entity" && item.name.includes('"reviewed-relationship"')
        ? { ...item, name: item.name.replace(vocabularyPin, "other-pin") }
        : item,
    "malformed companion JSON": (item) =>
      item.kind === "entity" && item.name.includes('"reviewed-relationship"')
        ? { ...item, name: "{" }
        : item,
    "duplicate JSON key with the same last value": (item) =>
      item.kind === "entity" && item.id.startsWith("kb-reviewed-namespace:")
        ? { ...item, name: '{"kind":"other",' + item.name.slice(1) }
        : item,
    "quote still present in modified chunk": (item) =>
      item.kind === "chunk"
        ? { ...item, text: item.text.replace(context, "A different context.") }
        : item,
    "corrupt locator": (item) =>
      item.kind === "entity" && item.name.includes('"kind":"section"')
        ? { ...item, name: item.name.replace(/"byteEnd":\d+/, '"byteEnd":1') }
        : item,
  };
  it.each(Object.entries(itemChanges))(
    "rejects %s without returning partial evidence",
    async (_name, alter) => {
      const fixture = await mappedFixture();
      fixture.store.alterItem(alter);
      await expect(fixture.read()).rejects.toMatchObject({ code: "invalid-response" });
    }
  );

  it("withholds missing approval, unapproved vocabulary and changed original bytes before reading the graph", async () => {
    const { reader, input, f, authority } = await mappedFixture();
    const calls = requestCount();
    const noAuthority: ReviewedGraphReadAuthority = { observeEligible: () => null };
    expect(await readReviewedRelationship(reader, capture, input, noAuthority)).toBeNull();
    expect(
      await readReviewedRelationship(
        reader,
        capture,
        { ...input, vocabularyPin: "different-vocabulary" },
        authority
      )
    ).toBeNull();
    f.journal.current({ ...f.reviewState, termApproved: () => false });
    expect(await readReviewedRelationship(reader, capture, input, authority)).toBeNull();
    f.journal.current(f.reviewState);
    const changed = {
      ...capture,
      documents: capture.documents.map((original) =>
        original.path === primary
          ? doc(primary, original.text.replace(context, "Different context."))
          : original
      ),
    };
    expect(await readReviewedRelationship(reader, changed, input, authority)).toBeNull();
    expect(requestCount()).toBe(calls);
  });

  it("rechecks eligibility after graph I/O and refuses a superseded review", async () => {
    const { store, f, read } = await mappedFixture();
    store.alterEdge((edge) => {
      f.journal.submit({ ...f.draft, previous: f.revision.pin, disposition: "keep" });
      return edge;
    });
    expect(await read()).toBeNull();
  });
});

it("round-trips a release-manifest package original without laundering its path into the incumbent corpus", async () => {
  const packageName = "@earendil-works/synthetic-widget";
  const target = sha256("separate inventory graph fixture");
  const binding = { ...config, worktreeId: target };
  isolatedStore(binding);
  const publisher = createNeo4jPublisher(binding);
  const base = sealProjection(
    {
      kind: "manifest",
      worktreeId: target,
      corpusRevision: sha256("empty isolated baseline"),
      semantic: null,
    },
    { documents: [], chunks: [], entities: [], edges: [] }
  );
  const start = await publisher.publish(null, base.generation);
  if (start.kind !== "published") throw new Error("Fixture baseline not published");
  const head = start.generation.generationId;

  function original(
    path: string,
    text: string,
    packageVersion = "1.2.3",
    role: CaptureOriginal["role"] = "source"
  ): CaptureOriginal {
    const bytes = Buffer.from(text, "utf8");
    return {
      key: { namespace: "package", packageName, packageVersion, path },
      role,
      revision: `fixture-release-${packageVersion}`,
      bytes,
      byteLength: bytes.length,
      digest: sha256(text),
    };
  }
  const originals = [
    original("README.md", `# Widget\r\n${support}\r\n`),
    original("docs/bounded.md", "# Bounded\nCheck a brass wheel.\n"),
    original("docs/unseen.md", "# Held-out\nCheck a green lever.\n"),
    original("README.md", "# Widget\nDifferent release.\n", "2.0.0"),
    original(
      "docs/vocabulary.md",
      "# Vocabulary\nSynthetic tile vocabulary.\n",
      "1.2.3",
      "vocabulary"
    ),
  ];
  const input: InventoryMappingCapture = {
    target,
    manifest: { kind: "release", members: originals.map(({ bytes: _, ...pin }) => pin) },
    originals,
  };
  const inventory = captureInventory(input.manifest, originals);
  const packagePath = `package:${packageName}@1.2.3/README.md`;
  const source = present(inventory.documents.find(({ path }) => path === packagePath));
  const section = present(inventory.sections.find(({ documentId }) => documentId === source.id));
  const corpus = {
    revision: identity(
      "candidate-capture-v1",
      "release",
      inventory.documents.map(({ id }) => id)
    ),
    originals: inventory.documents.flatMap((document) => {
      const { id, digest, text, pin } = document;
      if (pin.role !== "source" || pin.key.namespace !== "package") return [];
      return [
        {
          id,
          sha256: digest,
          root: pin.key.packageName,
          version: pin.key.packageVersion,
          portions: inventory.sections
            .filter((s) => s.documentId === id)
            .map(({ id, locator }) => ({
              id,
              classId: "prose",
              sha256: sha256(text.slice(locator.start, locator.end)),
            })),
        },
      ];
    }),
  };
  const bounded = present(
    present(inventory.documents.find(({ path }) => path.endsWith("/docs/bounded.md"))).sectionIds[0]
  );
  const unseen = present(
    present(inventory.documents.find(({ path }) => path.endsWith("/docs/unseen.md"))).sectionIds[0]
  );
  const extractor = {
    version: "fixture-extractor",
    sha256: sha256("isolated package fixture extraction"),
    maxBytesRead: 100,
  };
  const plan = {
    corpus,
    config: extractor,
    exposedSha256: [],
    classes: [
      {
        root: packageName,
        version: "1.2.3",
        classId: "prose",
        bounded: [bounded],
        unseen: [unseen],
      },
    ],
  };
  const makeQualification = (plan: Qualification["plan"]): Qualification => ({
    plan,
    bounded: {
      plan,
      assessor: "fixture-one",
      results: [{ portionId: bounded, bytesRead: 30, outcome: "pass" }],
    },
    unseen: { plan, assessor: "fixture-two", results: [{ portionId: unseen, outcome: "pass" }] },
  });
  const journal = syntheticHistory("fixture-package-claim", {
    corpusPin: corpus.revision,
    vocabularyPin,
    sourceText: (path) => inventory.documents.find((document) => document.path === path)?.text,
    termApproved: (term) =>
      [subject, predicate, object].some((allowed) => isDeepStrictEqual(term, allowed)),
  });
  const offset = source.text.indexOf(support);
  const template = fixture();
  const draft: RevisionDraft = {
    ...template.draft,
    corpusPin: corpus.revision,
    evidence: {
      support: [
        {
          path: packagePath,
          digest: source.digest,
          start: offset,
          end: offset + support.length,
          quote: support,
        },
      ],
      context: [],
      contrary: [],
    },
  };
  const revision = journal.submit(draft);
  const decision = journal.decide(revision, "accept");
  const review = present(readEligibleReview(journal.history, revision.pin, decision.access));
  const entry: PublicationEntry = {
    ...template.entry,
    portionId: section.id,
    source: {
      originalId: source.id,
      originalSha256: source.digest,
      portionSha256: sha256(source.text),
    },
    claim: { ...template.entry.claim, review },
  };
  function propose(qualification: Qualification) {
    const at = {
      target,
      head,
      corpus: qualification.plan.corpus,
      config: extractor,
      vocabularyPin,
    };
    const basis = { ...at, qualification, entries: [] };
    const op: PublicationOperation = {
      id: "fixture-package-publication",
      actor: "fixture-writer",
      expected: basis,
      diff: [{ before: null, after: entry }],
    };
    const snapshot: PublicationSnapshot = {
      basis,
      approval: op,
      publishAuthority: op,
      eligibility: { at, assertions: [structuredClone(entry)], withdrawals: [] },
    };
    return { op, snapshot };
  }
  const { op, snapshot } = propose(makeQualification(plan));
  const staged = stageReviewedProjection(input, snapshot, op);
  if (staged.kind !== "ready") throw new Error(staged.reason);
  const published = await publisher.publish(staged.expectedHead, staged.generation);
  if (published.kind !== "published") throw new Error("Fixture package not published");
  const reader = createNeo4jReader(binding);
  const read = readRequest(published.generation, entry);
  const authority = graphReadAuthority(
    target,
    published.generation,
    entry,
    journal,
    decision.access
  );
  const typed = present(
    await readReviewedRelationship(reader, structuredClone(input), read, authority)
  );
  expect(typed.entry).toEqual(entry);
  expect(typed.locator).toEqual(section.locator);
  expect(typed.locator.path).toBe(packagePath);
  const row = await reader.getItem(read.selection, source.id);
  if (row?.kind !== "document") throw new Error("Missing package document row");
  expect(row.path).toMatch(/^ingestion\//u);
  expect(row.revision).toBe(source.digest);
  const other = present(
    inventory.documents.find(({ path }) => path === `package:${packageName}@2.0.0/README.md`)
  );
  expect(other.id).not.toBe(source.id);
  expect(await reader.getItem(read.selection, other.id)).toMatchObject({
    kind: "document",
    revision: other.digest,
  });
  const vocabulary = present(inventory.documents.find(({ pin }) => pin.role === "vocabulary"));
  expect(await reader.getItem(read.selection, vocabulary.id)).toBeNull();

  // Owner snapshots may agree with each other and still mislabel the captured release.
  const relabeled = propose(
    makeQualification({
      ...plan,
      corpus: {
        ...corpus,
        originals: corpus.originals.map((row) => ({ ...row, version: "forged-version" })),
      },
      classes: plan.classes.map((row) => ({ ...row, version: "forged-version" })),
    })
  );
  expect(stageReviewedProjection(input, relabeled.snapshot, relabeled.op)).toEqual({
    kind: "blocked",
    reason: "source-mismatch",
  });
  const changed = {
    ...input,
    originals: originals.map((row) =>
      row.digest === source.digest ? { ...row, bytes: Buffer.from(row.bytes).fill(0) } : row
    ),
  };
  expect(await readReviewedRelationship(reader, changed, read, authority)).toBeNull();
});
