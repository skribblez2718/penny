import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildProvenanceGraph,
  searchLexical,
  searchSemantic,
  type ModelProposal,
  type ModelProposalBatch,
  type ProvenanceInput,
  type SemanticSearchOptions,
  type SourceLocator,
  type SourceQuote,
} from "../src/provenance.js";

function doc(path: string, text: string): ProvenanceInput {
  return { path, text, digest: createHash("sha256").update(text).digest("hex") };
}

function quote(source: ProvenanceInput, text: string, after = 0): SourceQuote {
  const start = source.text.indexOf(text, after);
  if (start === -1) throw new Error(`Missing fixture quote: ${text}`);
  return { path: source.path, digest: source.digest, start, end: start + text.length, quote: text };
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Missing fixture result ${index}`);
  return item;
}

function slice(source: ProvenanceInput, loc: SourceLocator): string {
  expect(loc).toMatchObject({ path: source.path, digest: source.digest });
  const text = source.text.slice(loc.start, loc.end);
  expect(Buffer.from(source.text).subarray(loc.byteStart, loc.byteEnd)).toEqual(Buffer.from(text));
  return text;
}

const protocol = doc(
  "docs/penny/confirm.md",
  "# Confirmation\nProceed only after authorization.\n"
);
const playbook = doc(
  "docs/agents/guide.md",
  [
    "Preface: 🧭 use only within the documented mandate.",
    "# Maintenance",
    "Applies only to reviewed changes.",
    "## Acquisition",
    "Make a custody record before moving a parcel.",
    "",
    ...Array.from(
      { length: 80 },
      () => "The receipt stays with the owner until review is complete."
    ),
    "",
    "~~~~markdown",
    "## Not a heading",
    "[not a link](../penny/confirm.md)",
    "~~~",
    "[still not a link](../penny/confirm.md)",
    "~~~~",
    "## Storage",
    "See [confirmation](../penny/confirm.md#confirmation).",
    "## Exceptions",
    "Never transfer an unreviewed parcel.",
    "# Calendar",
    "List upcoming maintenance dates with [a guide](#maintenance).",
    "",
  ].join("\r\n")
);
const guideIndex = doc(
  "docs/agents/AGENTS.md",
  [
    "# Docs",
    "- [Guide](guide.md): MUST READ FOR reviewed changes — preserves approval exceptions",
    "- [Subindex](sub/AGENTS.md): READ WHEN reviewing and repairing records — dependencies",
    "- [Missing](missing.md): CONSULT WHEN terminology is unclear — reference only",
    "- [Not a direct child](../penny/confirm.md): MUST READ FOR every task — not an index route",
    "",
  ].join("\n")
);
const protocolIndex = doc(
  "docs/penny/AGENTS.md",
  "# Protocols\n- [Confirmation](confirm.md): READ WHEN the trusted confirmation trigger fires — check conditions\n"
);
const nested = doc("docs/agents/sub/AGENTS.md", "# Subindex\n");

function modelBatch(snapshotDigest: string, proposalsJson: string): ModelProposalBatch {
  return {
    snapshotDigest,
    modelId: "fixture-extractor",
    approvedModelIds: ["fixture-extractor"],
    maxBytes: 24_000,
    maxItems: 30,
    proposalsJson,
  };
}

describe("source sections and explicit references", () => {
  it("preserves exact byte and line locators, heading context, siblings, and fence bytes without physical splitting", () => {
    const graph = buildProvenanceGraph([playbook, protocol]);
    const sections = graph.sections.filter((s) => s.locator.path === playbook.path);
    expect(sections.map((s) => s.heading)).toEqual([
      null,
      "Maintenance",
      "Acquisition",
      "Storage",
      "Exceptions",
      "Calendar",
    ]);
    const [preamble, parent, acquisition, storage, exceptions] = Array.from({ length: 5 }, (_, i) =>
      at(sections, i)
    );
    if (!preamble || !parent || !acquisition || !storage || !exceptions || !parent.headingLocator)
      throw new Error("Incomplete section projection");
    expect(preamble.reason).toBe("preamble");
    expect(slice(playbook, parent.headingLocator)).toBe("# Maintenance\r\n");
    expect(parent.headingLocator).toMatchObject({ startLine: 2, endLine: 2 });
    expect(acquisition).toMatchObject({
      reason: "heading",
      parentId: parent.id,
      previousId: parent.id,
      nextId: storage.id,
    });
    expect(exceptions).toMatchObject({ parentId: parent.id, previousId: storage.id });
    expect(slice(playbook, parent.scope)).toContain("Never transfer an unreviewed parcel.");
    expect(slice(playbook, parent.scope)).not.toContain("# Calendar");
    expect(slice(playbook, acquisition.locator)).toContain("~~~~\r\n");
    expect(sections.map((s) => slice(playbook, s.locator)).join("")).toBe(playbook.text);
    expect(graph.references.map((link) => link.label)).toEqual(["confirmation", "a guide"]);
    const reference = at(graph.references, 0);
    expect(reference.from.sectionId).toBe(storage.id);
    expect(slice(playbook, reference.from.locator)).toBe(
      "[confirmation](../penny/confirm.md#confirmation)"
    );
    if (reference.target.status !== "resolved") throw new Error("Unresolved fixture protocol");
    expect(reference.target.activation).toBe("trusted-trigger-required");
    expect(slice(protocol, reference.target.locator)).toBe(protocol.text);
  });

  it("types cross-directory reading rules but not quoted examples, ordinary links or outside targets", () => {
    const rules = doc(
      "docs/agents/review/permissions.md",
      [
        "# Permission model",
        "- [Baseline](../guide.md): MUST READ FOR permission reviews — include the governing exception.",
        "- [Missing](../missing.md): READ WHEN reviewing a proposed change — check the missing original.",
        "- [Vocabulary](../guide.md#storage): CONSULT WHEN a term is unclear — terminology only.",
        "See [guide](../guide.md) for background.",
        "> - [Quote](../guide.md): MUST READ FOR everything — not an instruction.",
        "- [External](https://example.invalid/): MUST READ FOR everything — outside the corpus.",
        "- [Excluded](../../../AGENTS.md): READ WHEN matching words — outside the admitted roots.",
        "```md",
        "- [Example](../guide.md): MUST READ FOR everything — not a rule.",
        "```",
        "<!-- - [Hidden](../guide.md): MUST READ FOR everything — not a rule. -->",
        "",
      ].join("\n")
    );
    const refs = buildProvenanceGraph([rules, playbook]).references.filter(
      (ref) => ref.from.locator.path === rules.path
    );
    expect(refs.map((ref) => [ref.label, ref.route?.modality ?? null])).toEqual([
      ["Baseline", "required"],
      ["Missing", "conditional"],
      ["Vocabulary", "optional"],
      ["guide", null],
      ["Quote", null],
      ["External", null],
      ["Excluded", null],
    ]);
    const baseline = at(refs, 0).route;
    if (!baseline) throw new Error("Absent non-index rule");
    expect(slice(rules, baseline.locator)).toBe(
      "- [Baseline](../guide.md): MUST READ FOR permission reviews — include the governing exception.\n"
    );
    expect(at(refs, 1).target).toMatchObject({ status: "unresolved", reason: "not-admitted" });
  });

  it("preserves authored route modalities, complete triggering text, unresolved routes, and the trusted protocol boundary", () => {
    const graph = buildProvenanceGraph([playbook, protocol, guideIndex, protocolIndex, nested]);
    const routes = graph.references.filter((link) => link.from.locator.path === guideIndex.path);
    expect(routes.map((link) => link.route?.modality ?? null)).toEqual([
      "required",
      "conditional",
      "optional",
      null,
    ]);
    const required = at(routes, 0).route;
    if (!required) throw new Error("Missing required route");
    expect(required).toMatchObject({
      scope: "reviewed changes",
      description: "preserves approval exceptions",
    });
    expect(slice(guideIndex, required.locator)).toBe(
      "- [Guide](guide.md): MUST READ FOR reviewed changes — preserves approval exceptions\n"
    );
    expect(at(routes, 2).target).toEqual({
      status: "unresolved",
      reason: "not-admitted",
      path: "docs/agents/missing.md",
      fragment: null,
    });
    expect(at(routes, 3).target).toMatchObject({
      status: "resolved",
      activation: "trusted-trigger-required",
    });
    const gated = graph.references.find((link) => link.from.locator.path === protocolIndex.path);
    expect(gated).toMatchObject({
      route: { modality: "conditional", scope: "the trusted confirmation trigger fires" },
      target: { activation: "trusted-trigger-required" },
    });
  });

  it("separates reference definitions, unresolved citations, absent anchors, external and unsafe destinations", () => {
    const source = doc(
      "docs/agents/refs.md",
      [
        "Links",
        "=====",
        "[valid](#repeated-1) [missing](#absent) [Ref][entry] [x][undefined] [^local] [@paper] <https://example.invalid/x>",
        "[outside](../../../missing.md) [encoded](%2Fguide.md) [omitted](not-in-snapshot.md)",
        "`[example](guide.md)` \\[literal](guide.md) ![image](guide.md)",
        "<!-- [commented](guide.md) -->",
        "Text <!-- [hidden inline](guide.md)",
        "[hidden across lines](guide.md) --> text.",
        '[entry]: <guide.md#storage> "optional title"',
        "## Repeated",
        "First topic.",
        "## Repeated",
        "Second topic.",
      ].join("\n")
    );
    const graph = buildProvenanceGraph([source, playbook]);
    const refs = graph.references.filter((link) => link.from.locator.path === source.path);
    expect(
      refs.map((link) => (link.target.status === "resolved" ? "resolved" : link.target.reason))
    ).toEqual([
      "resolved",
      "missing-anchor",
      "resolved",
      "undefined-reference",
      "citation",
      "citation",
      "external",
      "unsafe-target",
      "unsafe-target",
      "not-admitted",
    ]);
    const entry = at(refs, 2);
    expect(entry).toMatchObject({ syntax: "reference", rawTarget: "guide.md#storage" });
    if (!entry.definition) throw new Error("Missing definition locator");
    expect(slice(source, entry.definition)).toBe('[entry]: <guide.md#storage> "optional title"\n');
    const valid = at(refs, 0).target;
    if (valid.status !== "resolved") throw new Error("Expected duplicate anchor suffix to resolve");
    expect(slice(source, valid.locator)).toBe("## Repeated\nSecond topic.");
  });

  it("is serializable and deterministic, keeps logical IDs across body edits and reflects membership/digest changes", () => {
    const baseline = buildProvenanceGraph([playbook, protocol]);
    expect(JSON.stringify(buildProvenanceGraph([protocol, playbook]))).toBe(
      JSON.stringify(baseline)
    );
    const edited = doc(
      playbook.path,
      playbook.text.replace("List upcoming", "List reviewed upcoming")
    );
    const graph = buildProvenanceGraph([edited, protocol]);
    expect(graph.snapshotDigest).not.toBe(baseline.snapshotDigest);
    expect(graph.documents.map((d) => d.id)).toEqual(baseline.documents.map((d) => d.id));
    expect(graph.sections.map((s) => s.id)).toEqual(baseline.sections.map((s) => s.id));
    expect(graph.references.map((r) => r.id)).toEqual(baseline.references.map((r) => r.id));
    const removed = buildProvenanceGraph([playbook]);
    expect(at(removed.references, 0)).toMatchObject({
      id: at(baseline.references, 0).id,
      target: { status: "unresolved", reason: "not-admitted" },
    });
  });

  it("refuses stale bytes, duplicate members, bootstrap, inactive indexes and traversal paths", () => {
    expect(() => buildProvenanceGraph([{ ...playbook, text: `${playbook.text} ` }])).toThrow(
      "digest"
    );
    expect(() => buildProvenanceGraph([playbook, playbook])).toThrow("Duplicate");
    for (const path of [
      "AGENTS.md",
      "docs/agents/AGENTS.md.bak",
      "docs/penny/../private.md",
      "docs/agents2/guide.md",
      "docs/agents//guide.md",
    ]) {
      expect(() => buildProvenanceGraph([doc(path, "# Test\n")])).toThrow(
        "canonical admitted Markdown path"
      );
    }
  });
});

describe("model admission and semantic comparison", () => {
  const docs = [playbook, protocol, guideIndex];
  const baseline = buildProvenanceGraph(docs);
  const parcel = quote(playbook, "Make a custody record before moving a parcel.");
  const authority = quote(protocol, "Proceed only after authorization.");
  const explicit = quote(playbook, "[confirmation](../penny/confirm.md#confirmation)");
  const summary: readonly ModelProposal[] = [
    { kind: "span", evidence: parcel },
    { kind: "entity", evidence: quote(playbook, "custody record") },
    {
      kind: "inferred",
      from: parcel,
      to: authority,
      relation: "possible shared review prerequisite",
    },
    { kind: "explicit", from: explicit, to: authority },
  ];

  it("admits exact spans, entity mentions and directed leads without granting routes or overriding baseline", () => {
    const graph = buildProvenanceGraph(
      docs,
      modelBatch(baseline.snapshotDigest, JSON.stringify(summary))
    );
    expect(graph.sections).toEqual(baseline.sections);
    expect(graph.references).toEqual(baseline.references);
    if (graph.model.status !== "checked") throw new Error("Proposal batch not checked");
    expect(graph.model.rejected).toEqual([]);
    expect(graph.model.candidates.map((item) => item.kind)).toEqual([
      "span",
      "entity",
      "inferred",
      "explicit-confirmation",
    ]);
    const entity = at(graph.model.candidates, 1);
    if (entity.kind !== "entity") throw new Error("Missing entity");
    expect(slice(playbook, entity.evidence.locator)).toBe("custody record");
    expect(at(graph.model.candidates, 2)).toMatchObject({
      from: { locator: { path: playbook.path } },
      to: { locator: { path: protocol.path }, activation: "trusted-trigger-required" },
    });
    expect(at(graph.model.candidates, 3)).toMatchObject({
      referenceId: baseline.references.find((ref) => ref.label === "confirmation")?.id,
    });
  });

  it("rejects forged, stale, reversed and mislabeled evidence and refuses cuts through examples or routes", () => {
    const bad: readonly unknown[] = [
      { kind: "explicit", from: parcel, to: authority },
      { kind: "explicit", from: authority, to: explicit },
      { kind: "explicit", from: explicit, to: parcel },
      {
        kind: "explicit",
        from: quote(playbook, "[a guide](#maintenance)"),
        to: quote(playbook, "List upcoming maintenance dates"),
      },
      {
        kind: "inferred",
        from: { ...parcel, quote: parcel.quote.toUpperCase() },
        to: authority,
        relation: "test",
      },
      {
        kind: "inferred",
        from: parcel,
        to: { ...authority, digest: playbook.digest },
        relation: "test",
      },
      { kind: "span", evidence: quote(playbook, "## Not a heading") },
      { kind: "span", evidence: quote(guideIndex, "preserves approval exceptions") },
      { kind: "span", evidence: parcel, routing: "mandatory" },
      { kind: "entity", evidence: { ...parcel, start: "1" } },
    ];
    const graph = buildProvenanceGraph(
      docs,
      modelBatch(baseline.snapshotDigest, JSON.stringify(bad))
    );
    if (graph.model.status !== "checked") throw new Error("Proposal batch not checked");
    expect(graph.model.candidates).toEqual([]);
    expect(graph.model.rejected).toEqual([
      { index: 0, reason: "not-an-explicit-link" },
      { index: 1, reason: "not-an-explicit-link" },
      { index: 2, reason: "not-an-explicit-link" },
      { index: 3, reason: "not-an-explicit-link" },
      { index: 4, reason: "unsupported-evidence" },
      { index: 5, reason: "unsupported-evidence" },
      { index: 6, reason: "unsupported-evidence" },
      { index: 7, reason: "unsupported-evidence" },
      { index: 8, reason: "invalid-proposal" },
      { index: 9, reason: "invalid-proposal" },
    ]);
  });

  it("declares absent or unapproved model separately from boundary refusals", () => {
    const batch = modelBatch(baseline.snapshotDigest, JSON.stringify(summary));
    expect(baseline.model).toEqual({ status: "unavailable", reason: "no-model-batch" });
    expect(buildProvenanceGraph(docs, { ...batch, approvedModelIds: [] }).model).toEqual({
      status: "unavailable",
      reason: "model-not-approved",
    });
    expect(buildProvenanceGraph([playbook, protocol], batch).model).toEqual({
      status: "refused",
      reason: "snapshot-mismatch",
    });
    for (const [change, reason] of [
      [{ maxItems: 1 }, "batch-limit"],
      [{ maxBytes: 32 }, "batch-limit"],
      [{ maxItems: 0 }, "invalid-limits"],
      [{ proposalsJson: "{}" }, "invalid-envelope"],
      [{ proposalsJson: "[" }, "invalid-json"],
    ] satisfies [Partial<ModelProposalBatch>, string][]) {
      expect(buildProvenanceGraph(docs, { ...batch, ...change }).model).toEqual({
        status: "refused",
        reason,
      });
    }
  });

  const options: SemanticSearchOptions = {
    approvedEncoderIds: ["fixture-encoder"],
    signal: new AbortController().signal,
    limit: 1,
    maxInputs: 30,
    maxInputBytes: 10_000,
    maxDimensions: 3,
  };

  it("compares lexical miss with a fixture semantic hit on a validated span, preserving parent/exception context", async () => {
    const graph = buildProvenanceGraph(
      docs,
      modelBatch(baseline.snapshotDigest, JSON.stringify(summary))
    );
    const query = "handoff paperwork";
    expect(searchLexical(graph, query, 2)).toEqual([]);
    expect(
      searchLexical(graph, "custody record", 1).map(
        (hit) => graph.sections.find((s) => s.id === hit.sectionId)?.heading
      )
    ).toEqual(["Acquisition"]);
    if (graph.model.status !== "checked") throw new Error("Proposal batch not checked");
    const span = at(graph.model.candidates, 0);
    const calendar = graph.sections.find((s) => s.heading === "Calendar");
    if (!calendar) throw new Error("Missing unrelated control section");
    const result = await searchSemantic(graph, query, {
      ...options,
      spanIds: [calendar.id, span.id],
      encoder: {
        id: "fixture-encoder",
        async encode(texts, signal) {
          expect(signal).toBe(options.signal);
          expect(texts).toEqual([query, slice(playbook, calendar.locator), parcel.quote]);
          return [
            [1, 0],
            [0, 1],
            [99, 0],
          ];
        },
      },
    });
    if (result.status !== "ranked") throw new Error(`Ranking failed: ${result.reason}`);
    expect(result.hits).toHaveLength(1);
    const hit = at(result.hits, 0);
    expect(hit).toMatchObject({ id: span.id, score: 1, basis: "semantic", kind: "model-span" });
    const section = graph.sections.find((s) => s.id === hit.sectionId);
    const parent = graph.sections.find((s) => s.id === section?.parentId);
    if (!parent) throw new Error("Lost parent context");
    expect(slice(playbook, parent.scope)).toContain("Never transfer an unreviewed parcel.");
  });

  it("never substitutes an encoder or ranks malformed output; handles input limits, rejection and cancellation", async () => {
    let calls = 0;
    const encoder = {
      id: "fixture-encoder",
      async encode() {
        calls++;
        return [[1, 0]];
      },
    };
    expect(await searchSemantic(baseline, "handoff", options)).toEqual({
      status: "unavailable",
      reason: "no-encoder",
    });
    expect(
      await searchSemantic(baseline, "handoff", { ...options, encoder, approvedEncoderIds: [] })
    ).toEqual({ status: "unavailable", reason: "encoder-not-approved" });
    expect(await searchSemantic(baseline, "🧭", { ...options, encoder, maxInputBytes: 3 })).toEqual(
      { status: "refused", reason: "input-limit" }
    );
    expect(
      await searchSemantic(baseline, "handoff", { ...options, encoder, maxInputs: 2 })
    ).toEqual({ status: "refused", reason: "input-limit" });
    expect(
      await searchSemantic(baseline, "handoff", { ...options, encoder, spanIds: ["unknown"] })
    ).toEqual({ status: "refused", reason: "unknown-span" });
    expect(calls).toBe(0);
    expect(await searchSemantic(baseline, "handoff", { ...options, encoder })).toEqual({
      status: "refused",
      reason: "invalid-vectors",
    });
    expect(calls).toBe(1);
    const controller = new AbortController();
    expect(
      await searchSemantic(baseline, "handoff", {
        ...options,
        signal: controller.signal,
        encoder: {
          id: encoder.id,
          async encode() {
            controller.abort();
            throw new Error("aborted");
          },
        },
      })
    ).toEqual({ status: "refused", reason: "aborted" });
  });
});

it("indexes indented list continuations at exact source offsets without indexing code blocks", () => {
  const source = doc(
    "docs/agents/list.md",
    [
      "# Checks",
      "",
      "- [ ] Verify the following",
      "      using [checked](guide.md).",
      "19. Follow the rule",
      "    in [ordered](guide.md).",
      "",
      "End of list.",
      "",
      "    [code](guide.md)",
      "",
      "```md",
      "    [fenced](guide.md)",
      "```",
      "",
    ].join("\r\n")
  );
  const refs = buildProvenanceGraph([source, playbook]).references.filter(
    (r) => r.from.locator.path === source.path
  );
  expect(
    refs.map((r) => [
      r.label,
      r.from.locator.startLine,
      slice(source, r.from.locator),
      r.target.status,
    ])
  ).toEqual([
    ["checked", 4, "[checked](guide.md)", "resolved"],
    ["ordered", 6, "[ordered](guide.md)", "resolved"],
  ]);
});
