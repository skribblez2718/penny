import { expect, it } from "vitest";
import { type CaptureOriginal } from "../src/ingestion/capture.js";
import type { OntologyJob, OntologyReply } from "../src/ingestion/ontology-contract.js";
import {
  compareOntologyLeads,
  ontologyEntityId,
  prepareOntologyDesign,
  prepareOntologySlice,
} from "../src/ingestion/ontology-slice.js";
import { sha256 } from "../src/provenance-source.js";

const alpha = "docs/agents/a.md";
const beta = "docs/agents/b.md";
const gamma = "docs/agents/c.md";
const workflow = { type: "workflow", key: "owner.build" };
const product = { type: "product", key: "owner.report" };
const policy = { type: "policy", key: "owner.publication" };
const flowQuote = "Build can produce Report.";
const productQuote = "Report is a document.";
const policyQuote = "Report does not confer publication permission.";
const job: OntologyJob = {
  ontology: {
    version: 1,
    id: "test-workflows",
    purpose: "Which workflows produce reports and what permission do they confer?",
    sources: [{ scope: "penny", path: "docs/agents/" }],
    entities: [
      { id: "workflow", definition: "A workflow interface." },
      { id: "product", definition: "A kind of output." },
      { id: "policy", definition: "An authorization requirement." },
    ],
    relations: [
      {
        id: "produces",
        from: "workflow",
        to: "product",
        definition: "Output interface.",
        positive: flowQuote,
        negative: "A fixture does not prove execution.",
      },
      {
        id: "confers",
        from: "product",
        to: "policy",
        definition: "Explicit grant or lack of a grant.",
        positive: "Report grants a stated permission.",
        negative: policyQuote,
      },
    ],
  },
  batches: [],
};
function source(path: string, text: string): CaptureOriginal {
  const digest = sha256(text);
  return {
    key: { namespace: "penny", path },
    digest,
    revision: digest,
    byteLength: Buffer.byteLength(text),
    bytes: Buffer.from(text),
    role: "source",
  };
}
const a = source(alpha, `# Build 🧭\r\n\r\n${flowQuote}\r\n`);
const b = source(beta, `# Report\n\n${productQuote}\n${policyQuote}\n`);
const c = source(gamma, "# New note\n\nA newer guide.");
function batch(
  sources: readonly CaptureOriginal[],
  input: OntologyJob,
  path: string,
  reply: Omit<OntologyReply, "version" | "request">
) {
  const saved = prepareOntologySlice(sources, input).inventory.find(
    ({ source }) => source === `penny:${path}`
  );
  if (!saved) throw new Error("Missing test request");
  return { source: saved.source, reply: { version: 1 as const, request: saved.request, ...reply } };
}
function withBatches() {
  const sources = [a, b];
  const first = batch(sources, job, alpha, {
    entities: [
      { ...workflow, label: "Build", description: "A workflow interface.", quote: flowQuote },
    ],
    relationships: [
      {
        from: workflow,
        to: product,
        relation: "produces",
        polarity: "positive",
        description: "Can produce a report, not an observed run.",
        quote: flowQuote,
      },
    ],
    discoveries: [],
  });
  const second = batch(sources, job, beta, {
    entities: [
      { ...product, label: "Report", description: "A product type.", quote: productQuote },
      {
        ...policy,
        label: "Publication permission",
        description: "Policy, not an event.",
        quote: policyQuote,
      },
    ],
    relationships: [
      {
        from: product,
        to: policy,
        relation: "confers",
        polarity: "negative",
        description: policyQuote,
        quote: policyQuote,
      },
    ],
    discoveries: [],
  });
  return { ...job, batches: [first, second] };
}

it("pins the ontology and the original, validates exact UTF-8 provenance, and adds cross-document evidence to the same baseline", () => {
  const empty = prepareOntologySlice([a, b], job);
  expect(empty.requests().map(({ input }) => input.ontology)).toEqual([job.ontology, job.ontology]);
  const plan = prepareOntologySlice([b, a], withBatches());
  expect(plan.inventory.map(({ status }) => status)).toEqual(["reused", "reused"]);
  expect(plan.requests()).toEqual([]);
  const graph = plan.preview();
  expect(graph.pending).toEqual([]);
  expect(graph.edges[0]?.evidence[0]).toMatchObject({
    startLine: 3,
    byteStart: Buffer.byteLength("# Build 🧭\r\n\r\n"),
    byteEnd: Buffer.byteLength(`# Build 🧭\r\n\r\n${flowQuote}`),
  });
  const { baseline, enhanced, traversed } = compareOntologyLeads(
    graph,
    [`penny:${alpha}`],
    [ontologyEntityId(job.ontology.id, workflow)]
  );
  expect(baseline).toEqual([`penny:${alpha}`]);
  expect(enhanced).toEqual([`penny:${alpha}`, `penny:${beta}`]);
  expect(traversed.map(({ relation, polarity }) => [relation, polarity])).toEqual([
    ["produces", "positive"],
    ["confers", "negative"],
  ]);
  expect(
    compareOntologyLeads(graph, [], [ontologyEntityId(job.ontology.id, policy)]).traversed
  ).toEqual([]);
});

it("reuses unaffected work, withholds changed sources even when their quotes still match, and drops removed support", () => {
  const previous = withBatches();
  const changed = source(alpha, `New context: This used to be true. ${flowQuote}`);
  const update = prepareOntologySlice([c, b, changed], previous);
  expect(update.inventory.map(({ status }) => status)).toEqual(["changed", "reused", "new"]);
  expect(update.requests().map(({ source }) => source)).toEqual([
    `penny:${alpha}`,
    `penny:${gamma}`,
  ]);
  expect(update.preview().edges.map(({ relation }) => relation)).toEqual(["confers"]);
  const removed = prepareOntologySlice([a, c], previous);
  expect(removed.withdrawn).toEqual([{ source: `penny:${beta}`, status: "removed" }]);
  expect(removed.preview()).toMatchObject({
    edges: [],
    pending: [{ reason: "missing-or-conflicting-endpoint" }],
  });
  expect(removed.preview()).toEqual(
    prepareOntologySlice([a, c], {
      ...previous,
      batches: previous.batches.filter(({ source }) => source === `penny:${alpha}`),
    }).preview()
  );
  expect(
    prepareOntologySlice([a, b], {
      ...previous,
      ontology: { ...job.ontology, purpose: "Updated purpose." },
    }).inventory.map(({ status }) => status)
  ).toEqual(["changed", "changed"]);
});

it("separates discoveries and rejects reversed signatures, ambiguous quotes, and conflicting identities", () => {
  const original = source(
    alpha,
    `# Build\n${flowQuote} ${flowQuote}\nBuild documentation. Additional description.`
  );
  const previous = withBatches();
  const draft = batch([original, b], job, alpha, {
    entities: [
      { ...workflow, label: "Build", description: "An ambiguous quote.", quote: flowQuote },
      { ...workflow, label: "Build", description: "One label.", quote: "Build documentation." },
      {
        ...workflow,
        label: "Another build",
        description: "Conflicting label.",
        quote: "Additional description.",
      },
    ],
    relationships: [
      {
        from: product,
        to: workflow,
        relation: "produces",
        polarity: "positive",
        description: "Wrong direction.",
        quote: "Build documentation.",
      },
    ],
    discoveries: [{ description: "An out-of-vocabulary idea.", quote: "Additional description." }],
  });
  const graph = prepareOntologySlice([original, b], {
    ...job,
    batches: [draft, ...previous.batches.filter(({ source }) => source === `penny:${beta}`)],
  }).preview();
  expect(graph.nodes.map(({ type }) => type)).toEqual(["product", "policy"]);
  expect(graph.edges.map(({ relation }) => relation)).toEqual(["confers"]);
  expect(graph.pending.map(({ reason }) => reason)).toEqual([
    "quote-missing-or-ambiguous",
    "conflicting-label",
    "wrong-endpoint-types-or-direction",
    "outside-vocabulary",
  ]);
  expect(() => prepareOntologySlice([original, b], { ...job, batches: [draft, draft] })).toThrow(
    /Conflicting/
  );
});

it("records only current replies, reuses identical records, and leaves a different current reply for explicit review", () => {
  const saved = withBatches().batches[0];
  if (!saved) throw new Error("Missing test reply");
  const original = prepareOntologySlice([a, b], job);
  const recorded = original.record(saved.reply);
  const reopened = prepareOntologySlice([a, b], recorded);
  expect(reopened.inventory.map(({ status }) => status)).toEqual(["reused", "new"]);
  expect(reopened.record(saved.reply)).toEqual(recorded);
  expect(() => reopened.record({ ...saved.reply, entities: [] })).toThrow(/already has/);
  expect(() => prepareOntologySlice([b], recorded).record(saved.reply)).toThrow(/current request/);
  expect(() =>
    prepareOntologySlice([source(alpha, "# Changed")], recorded).record(saved.reply)
  ).toThrow(/current request/);
});

it("keeps independently supported edges when one original is deleted", () => {
  const saved = withBatches();
  const first = saved.batches[0];
  if (!first) throw new Error("Missing test reply");
  const other = source(gamma, `# Another source\n\n${flowQuote}`);
  const independent = batch([a, b, other], saved, gamma, {
    entities: first.reply.entities,
    relationships: first.reply.relationships,
    discoveries: [],
  });
  const jobWithIndependentSupport = { ...saved, batches: [...saved.batches, independent] };
  const find = (originals: readonly CaptureOriginal[]) =>
    prepareOntologySlice(originals, jobWithIndependentSupport)
      .preview()
      .edges.find(({ relation }) => relation === "produces");
  expect(find([a, b, other])?.evidence.map(({ source }) => source)).toEqual([
    `penny:${alpha}`,
    `penny:${gamma}`,
  ]);
  expect(find([b, other])?.evidence.map(({ source }) => source)).toEqual([`penny:${gamma}`]);
});

it("does not accumulate replies for retired originals when recording the next job", () => {
  const previous = withBatches();
  const stillCurrent = previous.batches.find(({ source }) => source === `penny:${alpha}`);
  if (!stillCurrent) throw new Error("Missing test reply");
  const slice = prepareOntologySlice([a], previous);
  expect(slice.withdrawn.map(({ source }) => source)).toEqual([`penny:${beta}`]);
  expect(slice.record(stillCurrent.reply).batches.map(({ source }) => source)).toEqual([
    `penny:${alpha}`,
  ]);
  expect(previous.batches).toHaveLength(2);
});

it("builds a source-only design packet without a vocabulary or extractor reply", () => {
  const brief = { purpose: "What does Build produce?", sources: [{ scope: "penny", path: alpha }] };
  expect(prepareOntologyDesign([b, a], brief)).toEqual({
    purpose: brief.purpose,
    documents: [
      {
        source: `penny:${alpha}`,
        origin: a.key,
        digest: a.digest,
        text: `# Build 🧭\r\n\r\n${flowQuote}\r\n`,
      },
    ],
  });
  expect(() => prepareOntologyDesign([a], { ...brief, batches: [] })).toThrow(/brief/);
  expect(() =>
    prepareOntologyDesign([a], { ...brief, sources: [{ scope: "penny", path: "../secret" }] })
  ).toThrow(/brief/);
  expect(() => prepareOntologyDesign([b], brief)).toThrow(/No admitted/);
});
