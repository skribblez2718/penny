import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";

import { captureCorpus } from "../src/corpus.js";
import { reviewKnowledgeBaseImpact, type ImpactPassage, type ImpactResult } from "../src/impact.js";
import * as cypher from "../src/neo4j-cypher.js";
import { generation as parseGeneration } from "../src/neo4j-model.js";
import { createNeo4jReader, type Neo4jGeneration, type Neo4jGenerationRef } from "../src/neo4j.js";
import { buildProjection, projectionMetadataId } from "../src/projection.js";
import { buildProvenanceGraph, type ModelProposal } from "../src/provenance.js";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("node:http", () => ({ default: { Agent: class {}, request } }));

interface Snapshot {
  worktree: string;
  ref: Neo4jGenerationRef & { schemaVersion: 1 };
  data: Neo4jGeneration;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Isolated two-generation wire fixture. All report queries use the actual Neo4jReader adapter. */
class WireStore {
  previous: Snapshot | null = null;
  current: Snapshot | null = null;
  calls: { statement: string; parameters: Record<string, unknown> }[] = [];
  omitItem?: (snapshot: Snapshot, id: string) => boolean;
  omitChunk?: (snapshot: Snapshot, id: string) => boolean;
  beforeQuery?: (statement: string) => Promise<void>;

  constructor() {
    request.mockImplementation((_options: unknown, receive: (reply: PassThrough) => void) => {
      const req = new EventEmitter();
      return Object.assign(req, {
        end: (payload: string) => {
          void this.answer(payload)
            .then(([column, rows]) => {
              const reply = Object.assign(new PassThrough(), {
                complete: true,
                statusCode: 202,
                headers: { "content-type": "application/json" },
              });
              receive(reply);
              reply.end(
                Buffer.from(
                  JSON.stringify({ data: { fields: [column], values: rows.map((row) => [row]) } })
                )
              );
            })
            .catch((error: unknown) => {
              req.emit("error", error);
            });
        },
        destroy: () => req,
      });
    });
  }

  reader = (worktreeId: string) =>
    createNeo4jReader({
      worktreeId,
      port: 17474,
      auth: { username: "fixture", password: "fixture-only" },
      limits: {
        timeoutMs: 3000,
        maxRequestBytes: 16_384,
        maxResponseBytes: 48_000,
        maxRecords: 64,
        maxPageSize: 16,
        maxConcurrentOperations: 1,
      },
    });

  private async answer(payload: string): Promise<[string, unknown[]]> {
    const wire: unknown = JSON.parse(payload);
    if (!record(wire) || typeof wire.statement !== "string" || !record(wire.parameters))
      throw new Error("Malformed fixture request.");
    const { statement, parameters } = wire;
    this.calls.push({ statement, parameters });
    await this.beforeQuery?.(statement);
    const { worktree, generationId, id, after, take } = parameters;
    if (statement === cypher.status) {
      const current = this.current?.worktree === worktree ? (this.current?.ref ?? null) : null;
      const previous =
        current && this.previous?.worktree === worktree ? (this.previous?.ref ?? null) : null;
      return [
        "status",
        [
          {
            currentId: current?.generationId ?? null,
            previousId: previous?.generationId ?? null,
            current,
            previous,
          },
        ],
      ];
    }
    const snapshot = [this.current, this.previous].find(
      (snap) => snap?.ref.generationId === generationId
    );
    if (!snapshot || typeof id !== "string") throw new Error("Unknown fixture generation.");
    const { documents, chunks, entities, edges } = snapshot.data;
    if (statement === cypher.getItem)
      return [
        "item",
        [...documents, ...chunks, ...entities].filter(
          (item) => item.id === id && !this.omitItem?.(snapshot, id)
        ),
      ];
    if (typeof take !== "number" || typeof after !== "string") throw new Error("Missing page.");
    const cursor = after;
    const pageLimit = take;
    function page<T extends { id: string }>(items: readonly T[]) {
      return items
        .filter((item) => item.id > cursor)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, pageLimit);
    }
    if (statement === cypher.chunks)
      return [
        "item",
        page(
          chunks.filter((item) => item.documentId === id && !this.omitChunk?.(snapshot, item.id))
        ),
      ];
    if (statement === cypher.neighbors)
      return ["edge", page(edges.filter((item) => item.from === id || item.to === id))];
    throw new Error("Unexpected fixture statement; publication is not permitted.");
  }

  async rotate(root: string, propose?: (quote: Quoter) => ModelProposal[]) {
    const corpus = await captureCorpus(root);
    const quote: Quoter = (path, excerpt) => {
      const document = corpus.documents.find((item) => item.path === path);
      const start = document?.text.indexOf(excerpt) ?? -1;
      if (!document || start < 0) throw new Error("Expected fixture passage.");
      return { path, digest: document.digest, start, end: start + excerpt.length, quote: excerpt };
    };
    const projection = buildProjection(
      corpus,
      propose === undefined
        ? undefined
        : {
            snapshotDigest: buildProvenanceGraph(corpus.documents).snapshotDigest,
            modelId: "fixture",
            approvedModelIds: ["fixture"],
            maxBytes: 8192,
            maxItems: 16,
            proposalsJson: JSON.stringify(propose(quote)),
          }
    );
    if (projection.kind !== "ready") throw new Error("Fixture projection refused.");
    const data = parseGeneration(projection.generation, 1024, 1024 * 1024);
    const ref = {
      schemaVersion: 1 as const,
      generationId: randomUUID(),
      indexIdentity: data.indexIdentity,
    };
    this.previous = this.current;
    this.current = { ref, data, worktree: corpus.worktreeId };
    return this.current;
  }
}

type Quoter = (
  path: string,
  excerpt: string
) => { path: string; digest: string; start: number; end: number; quote: string };

const roots: string[] = [];
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "penny-kb-impact-"));
  roots.push(root);
  execFileSync("git", ["init", "--quiet", root]);
  return root;
}
async function file(root: string, path: string, text: string) {
  const full = join(root, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, text);
}
afterEach(async () => {
  request.mockReset();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const policy = "docs/agents/intake.md";
const routes = "docs/agents/AGENTS.md";
const handbook = "docs/penny/desk.md";
const hours = "docs/agents/hours.md";
const control = "docs/agents/commute.md";
const oldPolicy =
  "# Intake\r\n\r\n## Filing\r\n🧾 File a paper receipt.\r\n\r\n## Hours\r\nThe desk opens at nine. [Desk hours](hours.md#desk-hours)\r\n";
const newPolicy = oldPolicy.replace("File a paper receipt.", "Upload a receipt to the portal.");
const routeOld =
  "# Desk routing\r\n\r\n- [Filing](intake.md#filing): MUST READ FOR accepting 🧾 receipts.\r\n";
const routeNew = "# Desk routing\r\n\r\nSee the printed site map.\r\n";
const handbookOld = "# Desk handbook\n\n## Filing\nKeep the paper receipt at the desk.\n";
const hoursBody = "# Desk hours\nThe desk opens at nine.\n";

async function pair() {
  const root = await fixture();
  await file(root, policy, oldPolicy);
  await file(root, routes, routeOld);
  await file(root, handbook, handbookOld);
  await file(root, hours, hoursBody);
  await file(root, control, "# Commute\nTake the south bus.\n");
  const store = new WireStore();
  const related = (quote: Quoter): ModelProposal => ({
    kind: "inferred",
    from: quote(policy, "The desk opens at nine."),
    to: quote(hours, "The desk opens at nine."),
    relation: "same-opening-hours",
  });
  const previous = await store.rotate(root, (quote) => [
    related(quote),
    {
      kind: "inferred",
      from: quote(handbook, "Keep the paper receipt at the desk."),
      to: quote(policy, "File a paper receipt."),
      relation: "may-rely-on-filing-rule",
    },
  ]);
  await file(root, policy, newPolicy);
  await file(root, routes, routeNew);
  const current = await store.rotate(root, (quote) => [related(quote)]);
  return { root, store, previous, current };
}

function report(result: ImpactResult) {
  if (!("freshness" in result))
    throw new Error(`Expected report, received ${JSON.stringify(result)}.`);
  return result;
}

function one<T>(items: readonly T[]): T {
  expect(items).toHaveLength(1);
  const [item] = items;
  if (item === undefined) throw new Error("Expected one fixture item.");
  return item;
}

function exact(
  citation: ImpactPassage,
  identity: string,
  path: string,
  original: string,
  expected: string
) {
  const { locator } = citation;
  const bytes = Buffer.from(original);
  expect(citation.generationId).toBe(identity);
  expect(locator.path).toBe(path);
  expect(locator.digest).toBe(createHash("sha256").update(bytes).digest("hex"));
  expect(citation.text).toBe(expected);
  expect(original.slice(locator.start, locator.end)).toBe(expected);
  expect(bytes.subarray(locator.byteStart, locator.byteEnd).toString()).toBe(expected);
  expect(locator.startLine).toBe(original.slice(0, locator.start).split(/\r\n|[\r\n]/u).length);
}

describe("T06 review with pinned and inspected working originals", () => {
  it("recovers pruned linked and unlinked dependencies, keeps current relationships distinct, and makes no corrections", async () => {
    const { root, store, current, previous } = await pair();
    const selection = {
      paths: [policy, routes],
      expectedPreviousGenerationId: previous.ref.generationId,
    };
    const result = report(await reviewKnowledgeBaseImpact(root, store, selection, { pageSize: 1 }));
    expect(result).toMatchObject({
      kind: "reviewed",
      current: { generationId: current.ref.generationId, indexIdentity: current.ref.indexIdentity },
      previous: {
        generationId: previous.ref.generationId,
        indexIdentity: previous.ref.indexIdentity,
      },
      issues: [],
      brokenLinks: [],
    });
    const explicit = one(
      result.leads.filter(({ kind, status }) => kind === "explicit" && status === "former-only")
    );
    const explicitFormer = one(explicit.former);
    expect(explicit.direction).toEqual({
      from: explicitFormer.from.endpointId,
      to: explicitFormer.to.endpointId,
    });
    expect(explicit).toMatchObject({ assessment: "suspected", current: [] });
    expect(explicitFormer.modality).toBe("required");
    expect(explicitFormer.from.version).toBe("historical");
    exact(
      explicitFormer.from,
      previous.ref.generationId,
      routes,
      routeOld,
      "- [Filing](intake.md#filing): MUST READ FOR accepting 🧾 receipts.\r\n"
    );
    exact(
      explicitFormer.to,
      previous.ref.generationId,
      policy,
      oldPolicy,
      "## Filing\r\n🧾 File a paper receipt.\r\n\r\n"
    );
    expect(explicitFormer.present.from).toMatchObject({
      status: "context-only",
      passage: { version: "current", text: routeNew },
    });

    const inferred = one(
      result.leads.filter(({ kind, status }) => kind === "inferred" && status === "former-only")
    );
    const former = one(inferred.former);
    expect(inferred).toMatchObject({
      assessment: "suspected",
      reviewPaths: [handbook],
      current: [],
    });
    expect(inferred.direction).toEqual({ from: former.from.endpointId, to: former.to.endpointId });
    expect(former.relation).toBe("may-rely-on-filing-rule");
    exact(
      former.from,
      previous.ref.generationId,
      handbook,
      handbookOld,
      "Keep the paper receipt at the desk."
    );
    exact(former.to, previous.ref.generationId, policy, oldPolicy, "File a paper receipt.");
    if (!("passage" in former.present.from) || !("passage" in former.present.to))
      throw new Error("Missing present endpoints.");
    expect(former.present.from.status).toBe("quote-retained");
    exact(
      former.present.from.passage,
      current.ref.generationId,
      handbook,
      handbookOld,
      "Keep the paper receipt at the desk."
    );
    expect(former.present.from.passage.activation).toBe("trusted-trigger-required");
    expect(former.present.to.status).toBe("context-only");
    exact(
      former.present.to.passage,
      current.ref.generationId,
      policy,
      newPolicy,
      "## Filing\r\n🧾 Upload a receipt to the portal.\r\n\r\n"
    );
    expect(
      current.data.edges.some(({ id }) => id === former.edgeId || id === explicitFormer.edgeId)
    ).toBe(false);

    // Independently labeled related-but-correct controls: both originals still say nine.
    expect(result.leads).toHaveLength(4);
    const related = one(
      result.leads.filter(
        ({ kind, status }) => kind === "inferred" && status === "present-and-former"
      )
    );
    const currentPair = one(related.current);
    expect(related).toMatchObject({ assessment: "review-only", reviewPaths: [hours] });
    exact(currentPair.from, current.ref.generationId, policy, newPolicy, "The desk opens at nine.");
    exact(currentPair.to, current.ref.generationId, hours, hoursBody, "The desk opens at nine.");
    expect(result.leads.every(({ reviewPaths }) => !reviewPaths.includes(control))).toBe(true);
    expect(
      store.calls.some(
        ({ statement, parameters }) => statement === cypher.chunks && parameters.after !== ""
      )
    ).toBe(true);
    expect(
      store.calls.some(
        ({ statement }) => statement === cypher.publish || statement === cypher.pageItems
      )
    ).toBe(false);
    expect(await readFile(join(root, handbook), "utf8")).toBe(handbookOld);

    // Fixture-only human adjudication: after comparing the full originals, correct
    // only the separately authorized dependent. Review neither edits nor publishes.
    const authorizedFixtureScope = new Set([handbook]);
    expect(authorizedFixtureScope.has(policy)).toBe(false);
    expect(authorizedFixtureScope.has(handbook)).toBe(true);
    const corrected = handbookOld.replace(
      "Keep the paper receipt at the desk.",
      "Upload a receipt to the portal."
    );
    await file(root, handbook, corrected);
    expect(await readFile(join(root, handbook), "utf8")).toBe(corrected);
    expect(await readFile(join(root, policy), "utf8")).toBe(newPolicy);
    expect(store.current).toBe(current);
    expect(await reviewKnowledgeBaseImpact(root, store, selection)).toEqual({
      kind: "stale",
      reason: "corpus-changed",
    });
  });

  it("resolves a rename only as present context and finds broken backlinks to both renamed and removed paths", async () => {
    const root = await fixture();
    const store = new WireStore();
    const removed = "docs/agents/retired.md";
    const moved = "docs/agents/intake 📋.md";
    const source = "# Desk routing\n\n[Filing](intake.md#filing) and [Retired](retired.md).\n";
    await file(root, policy, oldPolicy);
    await file(root, removed, "# Retired\nNo new requests.\n");
    await file(root, routes, source);
    await file(root, hours, hoursBody);
    const previous = await store.rotate(root, () => []);
    await rename(join(root, policy), join(root, moved));
    await rm(join(root, removed));
    const current = await store.rotate(root, () => []);
    const result = report(
      await reviewKnowledgeBaseImpact(root, store, {
        paths: [policy, moved, removed],
        renames: [{ from: policy, to: moved }],
      })
    );
    expect(result.kind).toBe("reviewed");
    expect(result.leads).toHaveLength(4);
    const movedOutbound = one(result.leads.filter(({ status }) => status === "present"));
    expect(one(movedOutbound.current).from.locator.path).toBe(moved);
    const renamedLead = one(
      result.leads.filter(({ former }) => former.some(({ to }) => to.locator.path === policy))
    );
    const old = one(renamedLead.former);
    expect(renamedLead).toMatchObject({
      status: "former-only",
      reviewPaths: [routes],
      current: [],
    });
    exact(
      old.to,
      previous.ref.generationId,
      policy,
      oldPolicy,
      "## Filing\r\n🧾 File a paper receipt.\r\n\r\n"
    );
    expect(old.present.to.status).toBe("quote-retained");
    if (!("passage" in old.present.to)) throw new Error("Missing renamed passage.");
    exact(old.present.to.passage, current.ref.generationId, moved, oldPolicy, old.to.text);
    expect(old.present.to.passage.documentId).not.toBe(old.to.documentId);
    const deleted = one(
      result.leads.filter(({ former }) => former.some(({ to }) => to.locator.path === removed))
    );
    expect(one(deleted.former).present.to).toEqual({ status: "not-admitted", path: removed });
    expect(result.brokenLinks).toHaveLength(2);
    const broken = one(result.brokenLinks.filter(({ targetPath }) => targetPath === policy));
    expect(broken).toMatchObject({
      reason: "not-admitted",
      fragment: "filing",
      assessment: "confirmed-link-resolution-failure",
    });
    exact(broken.from, current.ref.generationId, routes, source, "[Filing](intake.md#filing)");
  });

  it("keeps a missing anchor separate from a comparable current subsection", async () => {
    const root = await fixture();
    const store = new WireStore();
    await file(root, policy, oldPolicy);
    await file(root, routes, routeOld);
    await file(root, hours, hoursBody);
    await store.rotate(root, () => []);
    await file(root, policy, newPolicy.replace("## Filing", "## Online"));
    await store.rotate(root, () => []);
    const result = report(await reviewKnowledgeBaseImpact(root, store, { paths: [policy] }));
    const former = one(one(result.leads.filter(({ status }) => status === "former-only")).former);
    expect(former.present.to).toMatchObject({ status: "no-matching-passage", path: policy });
    expect(one(result.brokenLinks)).toMatchObject({
      reason: "missing-anchor",
      targetPath: policy,
      fragment: "filing",
    });
  });

  it("cites changed reference definitions and both versions of their directed targets", async () => {
    const root = await fixture();
    const store = new WireStore();
    const oldSource = "# Desk\n\n[Rule][filing]\n\n[filing]: intake.md#filing\n";
    const newSource = oldSource.replace("intake.md#filing", "hours.md#desk-hours");
    await file(root, routes, oldSource);
    await file(root, policy, oldPolicy);
    await file(root, hours, hoursBody);
    const previous = await store.rotate(root, () => []);
    await file(root, routes, newSource);
    const current = await store.rotate(root, () => []);
    const result = report(await reviewKnowledgeBaseImpact(root, store, { paths: [routes] }));
    expect(result.kind).toBe("reviewed");
    expect(result.leads).toHaveLength(2);
    const past = one(one(result.leads.filter(({ status }) => status === "former-only")).former);
    const present = one(one(result.leads.filter(({ status }) => status === "present")).current);
    expect(past.edgeId).toBe(present.edgeId); // The authored occurrence stayed; its directed target did not.
    expect(past.to.locator.path).toBe(policy);
    expect(present.to.locator.path).toBe(hours);
    if (!past.definition || !present.definition) throw new Error("Missing exact link definitions.");
    exact(
      past.definition,
      previous.ref.generationId,
      routes,
      oldSource,
      "[filing]: intake.md#filing\n"
    );
    exact(
      present.definition,
      current.ref.generationId,
      routes,
      newSource,
      "[filing]: hours.md#desk-hours\n"
    );
  });

  it("reports missing, rotated, or unverifiable prior evidence without labeling the current relations new", async () => {
    const { root, store, current, previous } = await pair();
    const paths = [policy, routes];
    store.omitItem = (snapshot, id) =>
      snapshot === previous &&
      previous.data.edges.some((edge) => id === projectionMetadataId("edge", edge.id));
    const unverified = report(await reviewKnowledgeBaseImpact(root, store, { paths }));
    expect(unverified).toMatchObject({
      kind: "incomplete",
      previous: null,
      issues: [{ reason: "previous-unverified" }],
    });
    expect(unverified.leads.map(({ status }) => status)).toEqual(["present", "present"]);
    store.omitItem = undefined;
    store.omitChunk = (snapshot) => snapshot === previous;
    expect(report(await reviewKnowledgeBaseImpact(root, store, { paths })).issues).toEqual([
      { reason: "previous-unverified" },
    ]);
    expect(
      report(
        await reviewKnowledgeBaseImpact(root, store, {
          paths,
          expectedPreviousGenerationId: randomUUID(),
        })
      ).issues
    ).toEqual([{ reason: "previous-mismatch" }]);
    await store.rotate(root, () => []);
    expect(
      await reviewKnowledgeBaseImpact(root, store, {
        paths,
        expectedCurrentGenerationId: current.ref.generationId,
      })
    ).toEqual({ kind: "stale", reason: "head-moved" });
    expect(report(await reviewKnowledgeBaseImpact(root, store, { paths })).issues).toEqual(
      paths.map((path) => ({ reason: "change-not-in-retained-pair", path }))
    );
    store.previous = null;
    expect(report(await reviewKnowledgeBaseImpact(root, store, { paths })).issues).toEqual([
      { reason: "previous-missing" },
    ]);
  });

  it("detects byte edits before traversal, corpus membership changes after traversal starts, and head movement", async () => {
    const { root, store } = await pair();
    const selection = { paths: [policy] };
    store.beforeQuery = async (statement) => {
      if (statement !== cypher.status) return;
      store.beforeQuery = undefined;
      await file(root, policy, newPolicy.replace("nine", "five"));
    };
    expect(await reviewKnowledgeBaseImpact(root, store, selection)).toEqual({
      kind: "stale",
      reason: "corpus-changed",
    });
    expect(store.calls.some(({ statement }) => statement === cypher.neighbors)).toBe(false);
    await file(root, policy, newPolicy);
    store.beforeQuery = async (statement) => {
      if (statement !== cypher.neighbors) return;
      store.beforeQuery = undefined;
      await file(root, "docs/agents/untracked.md", "# Newly admitted\n");
    };
    expect(await reviewKnowledgeBaseImpact(root, store, selection)).toEqual({
      kind: "stale",
      reason: "corpus-changed",
    });
    await rm(join(root, "docs/agents/untracked.md"));
    store.beforeQuery = async (statement) => {
      if (statement !== cypher.neighbors) return;
      store.beforeQuery = undefined;
      await store.rotate(root, () => []);
    };
    expect(await reviewKnowledgeBaseImpact(root, store, selection)).toEqual({
      kind: "stale",
      reason: "head-moved",
    });
  });

  it("bounds selection, pages, read volume and evidence output; refuses unsafe or nonadmitted paths", async () => {
    const { root, store } = await pair();
    const base = { paths: [policy] };
    for (const path of [
      "/docs/agents/intake.md",
      "docs/agents/../agents/intake.md",
      "docs//agents/intake.md",
      "docs/humans/intake.md",
      "docs/agents/.git/a.md",
      "docs/agents/a\u0000.md",
      "docs/agents/a\\b.md",
    ]) {
      expect(await reviewKnowledgeBaseImpact(root, store, { paths: [path] })).toEqual({
        kind: "refused",
        reason: "invalid-selection",
      });
    }
    expect(await reviewKnowledgeBaseImpact(root, store, { paths: [policy, policy] })).toEqual({
      kind: "refused",
      reason: "invalid-selection",
    });
    expect(await reviewKnowledgeBaseImpact(root, store, base, { pageSize: 0 })).toEqual({
      kind: "refused",
      reason: "invalid-options",
    });
    expect(store.calls).toHaveLength(0);
    expect(
      await reviewKnowledgeBaseImpact(root, store, { paths: [policy, routes] }, { maxPaths: 1 })
    ).toEqual({ kind: "refused", reason: "limit" });
    for (const options of [{ maxReads: 2 }, { maxReadBytes: 1 }, { maxResultBytes: 64 }]) {
      expect(await reviewKnowledgeBaseImpact(root, store, base, options)).toEqual({
        kind: "refused",
        reason: "limit",
      });
    }
    const out = await fixture();
    await file(out, "not-public.md", "# Must never be read\n");
    await symlink(join(out, "not-public.md"), join(root, "docs/agents/symlink.md"));
    await file(root, ".gitignore", "docs/agents/ignored.md\n");
    await file(root, "docs/agents/ignored.md", "# Must never be read\n");
    for (const path of [
      "docs/agents/symlink.md",
      "docs/agents/ignored.md",
      "docs/agents/%69ntake.md",
    ]) {
      expect(await reviewKnowledgeBaseImpact(root, store, { paths: [path] })).toEqual({
        kind: "refused",
        reason: "path-not-admitted",
      });
    }
    expect(await reviewKnowledgeBaseImpact(out, store, base)).toEqual({
      kind: "blocked",
      reason: "current-missing",
    });
    const worktreeId = (await captureCorpus(root)).worktreeId;
    expect(
      await reviewKnowledgeBaseImpact(out, { reader: () => store.reader(worktreeId) }, base)
    ).toEqual({
      kind: "blocked",
      reason: "current-unverified",
    });
    const controller = new AbortController();
    controller.abort();
    expect(
      await reviewKnowledgeBaseImpact(root, store, base, { signal: controller.signal })
    ).toEqual({ kind: "interrupted", reason: "cancelled" });
  });

  it("discloses unindexed inference and blocks an incomplete current document", async () => {
    const root = await fixture();
    const store = new WireStore();
    await file(root, policy, oldPolicy);
    await store.rotate(root);
    await file(root, policy, newPolicy);
    const current = await store.rotate(root);
    const result = report(await reviewKnowledgeBaseImpact(root, store, { paths: [policy] }));
    expect(result).toMatchObject({
      kind: "incomplete",
      issues: [
        { reason: "inferred-not-indexed", version: "current" },
        { reason: "inferred-not-indexed", version: "historical" },
      ],
    });
    store.omitChunk = (snapshot) => snapshot === current;
    expect(await reviewKnowledgeBaseImpact(root, store, { paths: [policy] })).toEqual({
      kind: "blocked",
      reason: "current-unverified",
    });
  });
});
