import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { isDeepStrictEqual } from "node:util";
import { expect, vi } from "vitest";
import type { CorpusCapture } from "../src/corpus.js";
import type {
  ReviewedGraphReadAuthority,
  ReviewedGraphReadRequest,
} from "../src/ingestion/mapping-read.js";
import { readEligibleReview, type ReviewReadAccess } from "../src/ingestion/mapping-review.js";
import type { Qualification } from "../src/ingestion/publication-qualification.js";
import type {
  PublicationEntry,
  PublicationOperation,
  PublicationSnapshot,
} from "../src/ingestion/publication.js";
import type { RevisionDraft } from "../src/ingestion/reviews.js";
import * as cypher from "../src/neo4j-cypher.js";
import { generation, generationId, itemId, record } from "../src/neo4j-model.js";
import {
  createNeo4jPublisher,
  type Neo4jConfig,
  type Neo4jEdge,
  type Neo4jGeneration,
  type Neo4jGenerationRef,
  type Neo4jItem,
} from "../src/neo4j.js";
import { buildProjection } from "../src/projection.js";
import { sha256 } from "../src/provenance-source.js";
import { present, syntheticHistory } from "./ingestion-mapping-fixture.js";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("node:http", () => ({ default: { Agent: class {}, request } }));

export function requestCount() {
  return request.mock.calls.length;
}

export const support = "🟣 The violet tile belongs in the tray.";
export const context = "Use the test tray only.";
const contrary = "The old tray stored loose tiles elsewhere.";
export const namespace = "tile";
export const subject = { term: "tile", sense: "component", type: "part" };
export const predicate = { term: "belongs in", sense: "designated-storage", type: "relationship" };
export const object = { term: "tile", sense: "tray-model", type: "container" };
export const primary = "docs/agents/tile.md";
export const doc = (path: string, text: string) => ({ path, text, digest: sha256(text) });
export const capture: CorpusCapture = {
  worktreeId: sha256("isolated-worktree"),
  revision: sha256("isolated-corpus"),
  documents: [
    doc(primary, `# Tile\r\n${support}\r\n${context}\r\n${contrary}\r\n`),
    doc("docs/agents/bounded.md", "# Bounded example\nAn amber tile.\n"),
    doc("docs/agents/unseen.md", "# Held-out example\nA blue tray.\n"),
  ],
};
export const vocabularyPin = "reviewed-fixture-v1";
export const config: Neo4jConfig = {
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

export function baseline(input = capture) {
  const built = buildProjection(input);
  if (built.kind !== "ready") throw Error("Fixture baseline refused");
  return built.generation;
}

export function qualifiedFixture(corpusCapture: CorpusCapture, head: string) {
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

export function fixture(head = "synthetic-head") {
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
export function isolatedStore(binding = config) {
  type Saved = { ref: Neo4jGenerationRef; rows: Neo4jGeneration };
  let current: Saved | undefined;
  let previous: Saved | undefined;
  let mapItem: (row: Neo4jItem) => unknown = (row) => row;
  let mapEdge: (row: Neo4jEdge) => Neo4jEdge | null = (row) => row;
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
          expect(p.worktree).toBe(binding.worktreeId);
          const expected = p.expected === null ? null : generationId(p.expected);
          publications.push(expected);
          if (expected !== (current?.ref.generationId ?? null)) return respond("published", []);
          const rows = generation(p, binding.limits.maxRecords, binding.limits.maxRequestBytes);
          const ref = {
            generationId: generationId(p.generationId),
            indexIdentity: rows.indexIdentity,
          };
          previous = current;
          current = { ref, rows };
          return respond("published", [ref]);
        }
        if (statement === cypher.status) {
          expect(p.worktree).toBe(binding.worktreeId);
          return respond("status", [
            {
              currentId: current?.ref.generationId ?? null,
              previousId: previous?.ref.generationId ?? null,
              current: current ? { ...current.ref, schemaVersion: 1 } : null,
              previous: previous ? { ...previous.ref, schemaVersion: 1 } : null,
            },
          ]);
        }
        const selected = present(
          [current, previous].find((saved) => saved?.ref.generationId === p.generationId)
        );
        expect(statement).not.toContain(support);
        const id = itemId(p.id);
        if (statement === cypher.getItem) {
          const { documents, chunks, entities } = selected.rows;
          return respond(
            "item",
            [...documents, ...chunks, ...entities].filter((row) => row.id === id).map(mapItem)
          );
        }
        if (statement === cypher.neighbors) {
          return respond(
            "edge",
            selected.rows.edges
              .map(mapEdge)
              .filter((edge) => edge !== null)
              .filter((edge) => edge.from === id || edge.to === id)
              .filter((edge) => typeof p.after === "string" && edge.id > p.after)
              .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
              .slice(0, typeof p.take === "number" ? p.take : 0)
          );
        }
        throw Error("Unexpected isolated graph query");
      },
    });
  });
  return {
    publications,
    current: () => current?.ref,
    alterItem: (transform: typeof mapItem) => {
      mapItem = transform;
    },
    alterEdge: (transform: typeof mapEdge) => {
      mapEdge = transform;
    },
  };
}

export async function publishBaseline() {
  const result = await createNeo4jPublisher(config).publish(null, baseline());
  if (result.kind !== "published") throw Error("Fixture baseline not published");
  return result.generation;
}

export function readRequest(
  generation: Neo4jGenerationRef,
  entry: PublicationEntry
): ReviewedGraphReadRequest {
  return {
    selection: {
      mode: "current",
      headId: generation.generationId,
      expectedIndexIdentity: generation.indexIdentity,
    },
    generation,
    claimId: entry.claim.review.revision.claimId,
    vocabularyPin: entry.claim.review.revision.vocabularyPin,
    neighborLimit: config.limits.maxPageSize,
  };
}

export function graphReadAuthority(
  target: string,
  generation: Neo4jGenerationRef,
  entry: PublicationEntry,
  journal: ReturnType<typeof syntheticHistory>,
  access: ReviewReadAccess
): ReviewedGraphReadAuthority {
  return {
    observeEligible(binding) {
      const { revision } = entry.claim.review;
      if (
        binding.target !== target ||
        binding.claimId !== revision.claimId ||
        binding.corpusPin !== revision.corpusPin ||
        binding.vocabularyPin !== revision.vocabularyPin ||
        !isDeepStrictEqual(binding.generation, generation) ||
        !isDeepStrictEqual(
          readEligibleReview(journal.history, revision.pin, access),
          entry.claim.review
        )
      )
        return null;
      return { generation, entry };
    },
  };
}
