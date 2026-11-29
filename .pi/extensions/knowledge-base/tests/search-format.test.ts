import { describe, expect, it } from "vitest";
import type { RouteDiscovery, RouteSearchHit } from "../../../../apps/knowledge-base/src/route.js";
import { compactSearchText } from "../search-format.js";

const docPath = "docs/agents/fixture.md";
const digest = "a".repeat(64);
const id = `section:${"b".repeat(64)}`;
const secondId = `section:${"c".repeat(64)}`;
const locator = {
  path: docPath,
  digest,
  start: 0,
  end: 10,
  byteStart: 0,
  byteEnd: 12,
  startLine: 1,
  endLine: 2,
};
const lead = {
  id,
  locator,
  scope: locator,
  heading: "Ω 🧪 “A”\nB… [preview only]",
  headingLocator: locator,
  anchor: "fixture",
  parentId: null,
  previousId: null,
  nextId: null,
  trigger: "not-a-protocol",
  reason: "lexical match",
  score: 1,
  relationships: [],
  relatedPageIncomplete: false,
} satisfies RouteSearchHit;
const gatedLead = {
  ...lead,
  id: secondId,
  heading: null,
  anchor: null,
  trigger: "not-verified-by-discovery",
  locator: { ...locator, path: "docs/penny/fixture.md" },
  scope: { ...locator, path: "docs/penny/fixture.md" },
  headingLocator: { ...locator, path: "docs/penny/fixture.md" },
} satisfies RouteSearchHit;
const instruction =
  "Discovery only. Read every applicable current original. This result does not establish closure or activate a protocol.";
const receipt = {
  freshness: "verified-current",
  identity: {
    corpus: { worktreeId: "1".repeat(64), revision: "2".repeat(64) },
    generationId: "78da7577-a5fc-4520-a1d1-7af00b224425",
    indexIdentity: "3".repeat(64),
  },
  indexEnrichment: null,
  closure: "not-evaluated",
  mode: "lexical",
  status: "ok",
  hits: [lead],
  candidateLimitReached: false,
} satisfies Omit<RouteDiscovery, "instruction">;
const full = (body: unknown = receipt, mode = "lexical", status = "ok") =>
  `Verified current; ${mode} discovery: ${status}. ${instruction}\n${JSON.stringify(body)}`;
const leadDisplay = {
  id,
  heading: lead.heading,
  reason: "lexical match",
  path: docPath,
  digest,
  trigger: "not-a-protocol",
  relatedPageIncomplete: false,
  score: 1,
};

function expectProjection(input: string, projected: unknown) {
  const compact = compactSearchText(input);
  const separator = input.indexOf("\n");
  const [header, body] = compact.split("\n");
  expect(header).toBe(
    `${input.slice(0, separator)} Compact leads; use action=lookup, by=section, value=hit.id for detail.`
  );
  expect(compact.split("\n")).toHaveLength(2);
  expect(body && JSON.parse(body)).toEqual(projected);
  expect(Buffer.byteLength(compact)).toBeLessThan(Buffer.byteLength(input));
  expect(compactSearchText(compact)).toBe(compact);
}

describe("compactSearchText", () => {
  it("keeps ordered leads and repeats the exact digest on every hit, even for a shared source", () => {
    const sameSource = { ...lead, id: secondId, heading: null };
    const input = { ...receipt, hits: [sameSource, lead] };
    expectProjection(full(input), {
      ...input,
      hits: [{ ...leadDisplay, id: secondId, heading: null }, leadDisplay],
    });
  });

  it("preserves partial bounds, an opaque next request and relationship safety flags without detail prose", () => {
    const next = {
      action: "lookup",
      by: "section",
      value: id,
      continuation: "exact.opaque-cursor",
    };
    const relationship = {
      id: "unresolved-edge",
      kind: "unresolved-reference",
      reason: "authored reference",
      from: id,
      to: id,
      referenceId: "authored-reference",
      syntax: "inline",
      source: locator,
      definition: null,
      authored: {
        modality: "required",
        applicability: "not-evaluated",
        scope: "Scope text",
        locator,
        quotation: "Quotation detail… [preview only]",
      },
      target: { status: "unresolved", reason: "missing-anchor" },
      trigger: "unresolved",
    } satisfies RouteSearchHit["relationships"][number];
    const input = {
      ...receipt,
      status: "partial",
      candidateLimitReached: true,
      next,
      hits: [{ ...lead, relationships: [relationship], relatedPageIncomplete: true }, gatedLead],
    };
    expectProjection(full(input, "lexical", "partial"), {
      ...input,
      hits: [
        {
          ...leadDisplay,
          relatedPageIncomplete: true,
          relationships: [
            {
              id: relationship.id,
              kind: relationship.kind,
              reason: relationship.reason,
              trigger: relationship.trigger,
              authored: {
                modality: "required",
                applicability: "not-evaluated",
                scope: "Scope text",
              },
              target: relationship.target,
            },
          ],
        },
        {
          ...leadDisplay,
          id: secondId,
          path: gatedLead.locator.path,
          heading: null,
          trigger: gatedLead.trigger,
        },
      ],
    });
  });

  it("keeps semantic provenance, enrichment, coverage and excerpt basis independently", () => {
    const { score: _lexicalScore, ...baseLead } = lead;
    const input = {
      ...receipt,
      mode: "semantic",
      indexEnrichment: { modelId: null, modelIds: ["fixture-a", "fixture-b"], fingerprint: digest },
      model: "ollama/fixture-reranker",
      candidateProvenance: {
        basis: "hybrid-rrf-qwen",
        lexical: { retrieved: 1, eligible: 1, truncated: false },
        dense: {
          retrieved: 2,
          eligible: 2,
          truncated: false,
          encoder: { id: "fixture:latest", fingerprint: digest },
        },
        eligibleUnion: 2,
        selectedCount: 2,
        ranks: [
          { id, lexicalRank: 1, denseRank: 2 },
          { id: secondId, denseRank: 1 },
        ],
      },
      semanticCoverage: { retrieved: 2, evaluated: 1, positivePairs: 1, excerptPairs: 1 },
      hits: [
        { ...baseLead, reason: "model-ranked candidate", scoredExcerptLocator: locator },
        { ...baseLead, id: secondId, reason: "unscored candidate" },
      ],
    } satisfies Omit<RouteDiscovery, "instruction">;
    const { score: _displayScore, ...baseDisplay } = leadDisplay;
    expectProjection(full(input, "semantic"), {
      ...input,
      hits: [
        { ...baseDisplay, reason: "model-ranked candidate", scoredExcerptLocator: locator },
        { ...baseDisplay, id: secondId, reason: "unscored candidate" },
      ],
    });
    const empty = full({ ...input, status: "no-match", hits: [] }, "semantic", "no-match");
    expect(compactSearchText(empty)).toBe(empty);
  });

  it("does not inflate an empty lexical result or turn it into closure", () => {
    for (const status of ["no-match", "partial"]) {
      const empty = full(
        { ...receipt, status, hits: [], candidateLimitReached: status === "partial" },
        "lexical",
        status
      );
      expect(compactSearchText(empty)).toBe(empty);
    }
  });

  it.each([
    ["no header", JSON.stringify(receipt)],
    ["bad JSON", `${full()}x`],
    ["split envelope", `${full()}\n{}`],
    ["duplicate property", full().replace('"hits":', '"hits":[],"hits":')],
    ["noncanonical JSON", full().replace("\n{", "\n {")],
    ["noncanonical header", full().replace("\n", "\r\n")],
    ["mismatched mode in header", full(receipt, "semantic")],
    ["mismatched status in header", full(receipt, "lexical", "partial")],
    ["non-search route", full({ ...receipt, mode: "direct" }, "direct")],
    ["unverified graph", full({ ...receipt, freshness: "working-copy" })],
    ["failure", "stale (recheck: corpus-or-graph-changed). Do not rely on this graph result."],
    ["no hits field", full({ ...receipt, hits: undefined })],
    ["no enrichment field", full({ ...receipt, indexEnrichment: undefined })],
    [
      "bad source digest",
      full({ ...receipt, hits: [{ ...lead, locator: { ...locator, digest: "" } }] }),
    ],
    ["unrecognized trigger", full({ ...receipt, hits: [{ ...lead, trigger: "approved" }] })],
    [
      "conflicting scope digest",
      full({ ...receipt, hits: [{ ...lead, scope: { ...locator, digest: "d".repeat(64) } }] }),
    ],
    [
      "reversed section coordinates",
      full({ ...receipt, hits: [{ ...lead, locator: { ...locator, end: 0, start: 1 } }] }),
    ],
    [
      "inconsistent partial flag",
      full({ ...receipt, hits: [{ ...lead, relatedPageIncomplete: true }] }),
    ],
    ["unknown receipt field", full({ ...receipt, warning: "unknown route field" })],
    ["unknown hit field", full({ ...receipt, hits: [{ ...lead, withheld: true }] })],
    [
      "unknown nested safety field",
      full({ ...receipt, hits: [{ ...lead, scope: { ...locator, withheld: true } }] }),
    ],
    ["unbounded receipt", full({ ...receipt, hits: [{ ...lead, anchor: "Ω".repeat(25_000) }] })],
    [
      "deep unsupported shape",
      `Verified current; lexical discovery: ok. ${instruction}\n${"[".repeat(10_000)}0${"]".repeat(10_000)}`,
    ],
  ])("returns the original on %s", (_name, input) => {
    expect(compactSearchText(input)).toBe(input);
  });
});
