import { describe, expect, it, vi } from "vitest";
import {
  createProtectedIngestionPreview,
  type PreviewAuthority,
  type PreviewObservation,
  type PreviewResult,
} from "../src/ingestion/preview.js";
import { createProtectedSemanticDiff } from "../src/ingestion/recheck-diff.js";
import { compareRecheckManifests } from "../src/ingestion/recheck-manifest.js";
import { createReviewHistory } from "../src/ingestion/reviews.js";
import { parseSemanticCandidates, type SemanticProposal } from "../src/ingestion/semantics.js";
import { createWorkLedger, type WorkInputs } from "../src/ingestion/work.js";
import { buildInventory } from "../src/ingestion/work-inventory.js";
import { sha256, sourceCoordinates } from "../src/provenance-source.js";

const operator = "operator-a";
const peer = "operator-b";
const withheld = { status: "withheld" };
const checkpointRef = "checkpoint-one";
const resultRef = "example-candidate-ref";
const exactExcerpt = `  café & <sample title="draft">'quoted'</sample>\r\nsecond line`;
const escapedExcerpt =
  "  café &amp; &lt;sample title=&quot;draft&quot;&gt;&#39;quoted&#39;&lt;/sample&gt;&#13;\nsecond line";

function fixture(
  mode: "pending" | "proposed" | "current" = "pending",
  { accept = true, termApproved = true } = {}
) {
  const path = "docs/example.md";
  const prefix = "Before 🐚\r\n";
  const text = `${prefix}${exactExcerpt}\r\nUncited synthetic text`;
  const digest = sha256(text);
  const original = { path, text, digest };
  const source = sourceCoordinates(original).locate(0, text.length);
  const sectionId = "example-section";
  const revisionPins = { corpusPin: "corpus-one", vocabularyPin: "vocabulary-one" };
  const work: WorkInputs = {
    pins: {
      baseline: "baseline-one",
      config: "config-one",
      corpus: revisionPins.corpusPin,
      vocabulary: revisionPins.vocabularyPin,
    },
    documents: [{ id: "example-document", path, digest, locator: source, sectionIds: [sectionId] }],
    sections: [{ id: sectionId, documentId: "example-document", locator: source }],
  };
  const { buildId, worksetId, pins } = buildInventory(work);
  const pin = { buildId, worksetId, pins, comparisonId: "comparison-one" };
  const ledger = createWorkLedger(work);
  const admission = ledger.beginAttempt(sectionId);
  if (admission.status !== "started") throw new Error("Expected synthetic attempt");
  ledger.finishAttempt(
    admission.attempt,
    { kind: "valid", resultRefs: [resultRef] },
    { knownUnits: 13, knownSpend: 2, uncertain: false }
  );
  ledger.reviewAttempt(admission.attempt, "reviewed-attempt");

  const byteRange = {
    start: Buffer.byteLength(prefix),
    end: Buffer.byteLength(prefix + exactExcerpt),
  };
  const proposal: SemanticProposal = {
    id: "proposal-one",
    kind: "sense",
    entityType: "item",
    label: "Sample <item>",
    scope: "Example scope",
    definition: "A synthetic sample",
    evidence: [
      {
        sectionId,
        path,
        digest,
        section: byteRange,
        absolute: byteRange,
        quote: exactExcerpt,
        role: "support",
      },
    ],
  };
  const binding = { namespace: "example", inputPin: "candidate-input-one" };
  const semantic = parseSemanticCandidates(
    {
      status: "complete",
      bytes: Buffer.from(JSON.stringify({ version: 1, ...binding, proposals: [proposal] })),
    },
    {
      ...binding,
      originals: [original],
      sections: [{ sectionId, path, digest, byteStart: 0, byteEnd: source.byteEnd }],
      vocabulary: {
        entityTypes: new Set(["item"]),
        relationships: new Map(),
        reviewedSenses: new Map(),
      },
      limits: { maxResponseBytes: 8192, maxProposals: 4 },
    }
  );
  const candidate = semantic.status === "candidates" ? semantic.candidates[0] : undefined;
  if (!candidate) throw new Error("Expected parsed synthetic proposal");
  const pending: PreviewObservation = {
    pin: { ...pin, manifestDiffPin: null },
    coverage: ledger.coverage(),
    candidates: [{ sectionId, candidate: { ...candidate, ref: resultRef } }],
    originals: { historical: [original], target: [original] },
    diff: { status: "pending" },
    checkpointRef,
  };
  if (mode === "pending") return pending;

  const manifest = { ...revisionPins, sources: [{ path, digest }] };
  const sourceText = (key: string) => (key === path ? text : undefined);
  const historyId = "example-history";
  const history = createReviewHistory(historyId, {
    verify: (reference, intent) => {
      if (reference === "author" && intent.kind === "submit")
        return { principalId: "author", controlId: "author", capacity: "penny" };
      if (reference === "reviewer" && intent.kind === "review")
        return { principalId: "reviewer", controlId: "reviewer", capacity: "human" };
    },
    canRead: (reference) => reference === operator,
    current: () => ({ ...revisionPins, sourceText, termApproved: () => termApproved }),
  });
  const scope = "example-scope";
  const term = (label: string) => ({ term: label, sense: label, type: "example-type" });
  const revisionPin = history.appendRevision(
    {
      ...revisionPins,
      scope,
      subject: term("sample"),
      predicate: term("describes"),
      object: term("item"),
      previous: null,
      disposition: "add",
      reason: "Synthetic claim",
      evidence: {
        support: [
          {
            path,
            digest,
            start: prefix.length,
            end: prefix.length + exactExcerpt.length,
            quote: exactExcerpt,
          },
        ],
        context: [],
        contrary: [],
      },
    },
    "author"
  );
  if (!revisionPin) throw new Error("Expected synthetic review revision");
  const decisionPin = accept
    ? history.appendDecision(
        {
          ...revisionPins,
          kind: "review",
          historyId,
          revisionPin,
          previous: null,
          scope,
          disposition: "add",
          decision: "accept",
          reason: "Synthetic decision",
        },
        "reviewer"
      )
    : undefined;
  if (accept && !decisionPin) throw new Error("Expected synthetic review decision");
  const diff = createProtectedSemanticDiff(
    {
      canRead: (reference, access) =>
        reference === operator && access.comparisonId === pin.comparisonId,
      observe: (comparisonId) => ({
        comparisonId,
        historical: {
          manifest,
          sourceText,
          assertions: decisionPin ? [{ revisionPin, decisionPin }] : [],
        },
        target: { mode, manifest, sourceText, revisions: [revisionPin], recheck: () => undefined },
      }),
    },
    history
  ).read("preview", pin.comparisonId, operator);
  if (diff.status !== "available") throw new Error("Expected synthetic semantic diff");
  return {
    ...pending,
    pin: { ...pin, manifestDiffPin: diff.delta.pin },
    diff,
  } satisfies PreviewObservation;
}

function host(observation: PreviewObservation) {
  const canAccess = vi.fn<PreviewAuthority["canAccess"]>((reference) => reference === operator);
  const observe = vi.fn<PreviewAuthority["observe"]>(() => observation);
  const observeResume = vi.fn<PreviewAuthority["observeResume"]>(() =>
    observation.checkpointRef === null
      ? undefined
      : { pin: observation.pin, checkpointRef: observation.checkpointRef }
  );
  const endpoint = createProtectedIngestionPreview({ canAccess, observe, observeResume });
  return { canAccess, observe, observeResume, endpoint };
}

function available(result: PreviewResult) {
  expect(result.status).toBe("available");
  if (result.status === "available") return result;
  throw new Error("Expected available preview");
}

const render = (observation: PreviewObservation) =>
  available(host(observation).endpoint.preview(observation.pin, operator)).html;

describe("protected ingestion preview", () => {
  it("never loads data for a denied peer and returns no counts, reasons or refs", () => {
    const known = fixture("proposed", { accept: false });
    const work: WorkInputs = { pins: known.pin.pins, documents: [], sections: [] };
    const { buildId, worksetId } = buildInventory(work);
    const other: PreviewObservation = {
      pin: {
        ...known.pin,
        buildId,
        worksetId,
        manifestDiffPin: null,
        comparisonId: "empty-comparison",
      },
      coverage: createWorkLedger(work).coverage(),
      candidates: [],
      checkpointRef: null,
      diff: { status: "pending" },
      originals: { historical: [], target: [] },
    };
    const permitted = render(known);
    expect(permitted).toContain("<dt>Attempts</dt><dd><bdi>1</bdi></dd>");
    expect(permitted).toContain("review-required");
    expect(permitted).toContain(resultRef);
    expect(render(other)).toContain("<dt>Attempts</dt><dd><bdi>0</bdi></dd>");
    for (const observation of [known, other]) {
      const { endpoint, observe, observeResume } = host(observation);
      expect(endpoint.preview(observation.pin, peer)).toStrictEqual(withheld);
      expect(endpoint.prepareResume(observation.pin, checkpointRef, peer)).toStrictEqual(withheld);
      expect(observe).not.toHaveBeenCalled();
      expect(observeResume).not.toHaveBeenCalled();
    }
  });

  it("does not reuse an already rendered report after access is lost", () => {
    const observation = fixture();
    const { endpoint, observe, canAccess } = host(observation);
    available(endpoint.preview(observation.pin, operator));
    canAccess.mockReturnValue(false);
    expect(endpoint.preview(observation.pin, operator)).toStrictEqual(withheld);
    expect(observe).toHaveBeenCalledTimes(1);
  });

  it("checks the same action and exact pin before observation and after rendering; revocation withholds all bytes", () => {
    const observation = fixture("proposed", { accept: false });
    const events: string[] = [];
    const { endpoint, canAccess, observe } = host(observation);
    canAccess.mockImplementationOnce(() => {
      events.push("first check");
      return true;
    });
    observe.mockImplementationOnce(() => ({
      ...observation,
      get originals() {
        events.push("source projection");
        return observation.originals;
      },
    }));
    canAccess.mockImplementationOnce(() => {
      events.push("last check");
      return false;
    });
    expect(endpoint.preview(observation.pin, operator)).toStrictEqual(withheld);
    expect(events).toEqual(["first check", "source projection", "last check"]);
    const access = { action: "preview", pin: observation.pin };
    expect(canAccess.mock.calls).toEqual([
      [operator, access],
      [operator, access],
    ]);
    expect(observe.mock.calls).toEqual([[operator, observation.pin]]);
  });

  it("distinguishes a pending diff, eligible proposal, and observed current comparison", () => {
    const pending = fixture();
    const { html, resumePoint } = available(host(pending).endpoint.preview(pending.pin, operator));
    for (const pinValue of [
      pending.pin.buildId,
      pending.pin.worksetId,
      pending.pin.comparisonId,
      ...Object.values(pending.pin.pins),
    ])
      expect(html).toContain(pinValue);
    expect(html).toContain("Diff pending. No comparison or current state is established");
    expect(html).toContain("<dt>Reviewed result ref</dt><dd><bdi>example-candidate-ref</bdi></dd>");
    expect(html).toContain(
      "<dt>Candidate result ref</dt><dd><bdi>example-candidate-ref</bdi></dd>"
    );
    expect(html).toContain("<dt>Known usage (configured units)</dt><dd><bdi>13</bdi></dd>");
    expect(html).toContain("Resume outside this report");
    expect(resumePoint).toStrictEqual({ pin: pending.pin, checkpointRef });

    const proposed = render(fixture("proposed"));
    expect(proposed).toContain("<h3>Historical baseline</h3>");
    expect(proposed).toContain("<h3>Proposed target</h3>");
    expect(proposed).toContain(
      "All comparison rows eligible (advisory)</dt><dd><bdi>Yes</bdi></dd>"
    );
    expect(proposed).toContain("does not establish actual current state");
    expect(proposed).not.toContain("<h3>Current target");
    const current = render(fixture("current", { termApproved: false }));
    expect(current).toContain("<h3>Current target (as observed)</h3>");
    expect(current).toContain("Eligibility is a separate advisory check");
    expect(current).toContain("<dt>Advisory outcome</dt><dd><bdi>ineligible</bdi></dd>");
    expect(current).toContain("<dt>Eligibility reason</dt><dd><bdi>term-not-approved</bdi></dd>");
    expect(current).not.toContain("<h3>Proposed target</h3>");
  });

  it("uses only verified excerpts at exact source locators and escapes markup delimiters", () => {
    const observation = fixture("proposed");
    const html = render(observation);
    expect(html.match(/<blockquote>/gu)).toHaveLength(3);
    expect(html.split(escapedExcerpt)).toHaveLength(4);
    expect(html).toContain("Sample &lt;item&gt;");
    expect(html).not.toContain("<sample");
    expect(html).not.toContain("Uncited synthetic text");
    expect(html).toContain("<dt>Source</dt><dd><bdi>docs/example.md</bdi></dd>");
    expect(html).toContain("<dt>Source byte range [start, end)</dt><dd><bdi>13–75</bdi></dd>");
    expect(html).toContain("<dt>Source UTF-16 range [start, end)</dt><dd><bdi>11–72</bdi></dd>");
    const original = observation.originals.historical[0];
    if (!original) throw new Error("Expected historical original");
    // Same excerpt and offsets, but a different revision of the surrounding source.
    const altered = { ...original, text: `${original.text}\r\nNew text` };
    const wrongHistorical = render({
      ...observation,
      originals: { ...observation.originals, historical: [altered] },
    });
    expect(wrongHistorical).toContain("Exact source evidence unavailable for this view.");
    expect(wrongHistorical.split(escapedExcerpt)).toHaveLength(3);
  });

  it("withholds a candidate whose quote cannot be reproduced", () => {
    const observation = fixture();
    const entry = observation.candidates[0];
    if (!entry) throw new Error("Expected candidate");
    const { candidate, sectionId } = entry;
    const proposal = {
      ...candidate.proposal,
      evidence: candidate.proposal.evidence.map((span) => ({
        ...span,
        quote: "Inexact synthetic quote",
      })),
    };
    const invalid = {
      ...observation,
      candidates: [{ sectionId, candidate: { ...candidate, proposal } }],
    };
    expect(host(invalid).endpoint.preview(observation.pin, operator)).toStrictEqual(withheld);
  });

  it("gives no partial output for a withheld diff, unavailable snapshot or failing collaborator", () => {
    const observation = fixture();
    expect(
      host({ ...observation, diff: { status: "withheld" } }).endpoint.preview(
        observation.pin,
        operator
      )
    ).toStrictEqual(withheld);
    const { endpoint, observe, canAccess } = host(observation);
    observe.mockReturnValueOnce(undefined);
    expect(endpoint.preview(observation.pin, operator)).toStrictEqual(withheld);
    observe.mockImplementationOnce(() => {
      throw new Error("synthetic internal detail");
    });
    expect(endpoint.preview(observation.pin, operator)).toStrictEqual(withheld);
    canAccess.mockReturnValueOnce(true).mockImplementationOnce(() => {
      throw new Error("synthetic policy detail");
    });
    expect(endpoint.preview(observation.pin, operator)).toStrictEqual(withheld);
  });

  it("does not substitute a different baseline, comparison, work inventory or target", () => {
    const observation = fixture("proposed");
    const { pin, diff } = observation;
    if (diff.status !== "available") throw new Error("Expected comparison");
    const otherBaseline = { ...pin, pins: { ...pin.pins, baseline: "other-baseline" } };
    const otherComparison = { ...pin, comparisonId: "other-comparison" };
    const otherBuild = { ...pin, buildId: "invented-build" };
    const { endpoint } = host(observation);
    expect(endpoint.preview(otherBaseline, operator)).toStrictEqual(withheld);
    expect(endpoint.preview(otherComparison, operator)).toStrictEqual(withheld);
    expect(
      host({ ...observation, pin: otherBuild }).endpoint.preview(otherBuild, operator)
    ).toStrictEqual(withheld);
    const wrongTarget = compareRecheckManifests(diff.delta.historical, {
      ...diff.delta.target,
      corpusPin: "other-corpus",
    });
    if (!wrongTarget) throw new Error("Expected a valid but wrong target delta");
    const wrongTargetPin = { ...pin, manifestDiffPin: wrongTarget.pin };
    expect(
      host({
        ...observation,
        pin: wrongTargetPin,
        diff: { ...diff, delta: wrongTarget },
      }).endpoint.preview(wrongTargetPin, operator)
    ).toStrictEqual(withheld);
    const wrongHistory = compareRecheckManifests(
      { ...diff.delta.historical, corpusPin: "other-baseline-corpus" },
      diff.delta.target
    );
    if (!wrongHistory) throw new Error("Expected a valid but wrong historical delta");
    expect(
      host({ ...observation, diff: { ...diff, delta: wrongHistory } }).endpoint.preview(
        pin,
        operator
      )
    ).toStrictEqual(withheld);
  });

  it("rejects malformed selectors before calling the authority", () => {
    const observation = fixture();
    const { endpoint, canAccess } = host(observation);
    expect(endpoint.preview({ ...observation.pin, role: "owner" }, operator)).toStrictEqual(
      withheld
    );
    expect(endpoint.preview(observation.pin, { role: "owner" })).toStrictEqual(withheld);
    expect(endpoint.prepareResume(observation.pin, " ", operator)).toStrictEqual(withheld);
    expect(canAccess).not.toHaveBeenCalled();
  });
});

describe("read-only resume handoff", () => {
  it("binds the exact checkpoint and pin under a separate action check", () => {
    const observation = fixture();
    const { endpoint, canAccess, observe, observeResume } = host(observation);
    const { pin } = observation;
    const { resumePoint } = available(endpoint.preview(pin, operator));
    if (!resumePoint) throw new Error("Expected displayed checkpoint");
    canAccess.mockClear();
    observe.mockClear();
    expect(
      endpoint.prepareResume(resumePoint.pin, resumePoint.checkpointRef, operator)
    ).toStrictEqual({
      status: "ready",
      intent: { kind: "resume-ingestion", pin, checkpointRef },
    });
    const access = { action: "resume", pin, checkpointRef };
    expect(canAccess.mock.calls).toEqual([
      [operator, access],
      [operator, access],
    ]);
    expect(observeResume.mock.calls).toEqual([[operator, pin]]);
    expect(observe).not.toHaveBeenCalled();
  });

  it("does not turn preview permission or an old displayed ref into permission to resume", () => {
    const observation = fixture();
    const { endpoint, canAccess, observeResume } = host(observation);
    const { pin } = observation;
    canAccess.mockImplementation(
      (reference, access) => reference === operator && access.action === "preview"
    );
    available(endpoint.preview(pin, operator));
    expect(endpoint.prepareResume(pin, checkpointRef, operator)).toStrictEqual(withheld);
    expect(observeResume).not.toHaveBeenCalled();
    canAccess.mockReturnValue(true);
    observeResume.mockReturnValueOnce({ pin, checkpointRef: "new-checkpoint" });
    expect(endpoint.prepareResume(pin, checkpointRef, operator)).toStrictEqual(withheld);
    observeResume.mockReturnValueOnce({
      pin: { ...pin, pins: { ...pin.pins, baseline: "other-baseline" } },
      checkpointRef,
    });
    expect(endpoint.prepareResume(pin, checkpointRef, operator)).toStrictEqual(withheld);
  });

  it("withholds the handoff on resume-state failure or revocation during lookup", () => {
    const { pin, ...rest } = fixture();
    const { endpoint, observeResume, canAccess } = host({ pin, ...rest });
    observeResume.mockImplementationOnce(() => {
      throw new Error("synthetic resume error");
    });
    expect(endpoint.prepareResume(pin, checkpointRef, operator)).toStrictEqual(withheld);
    observeResume.mockImplementationOnce(() => {
      canAccess.mockReturnValue(false);
      return { pin, checkpointRef };
    });
    expect(endpoint.prepareResume(pin, checkpointRef, operator)).toStrictEqual(withheld);
  });

  it("explains that an absent checkpoint cannot resume", () => {
    const observation = { ...fixture(), checkpointRef: null };
    const { endpoint } = host(observation);
    const report = available(endpoint.preview(observation.pin, operator));
    expect(report.resumePoint).toBeNull();
    expect(report.html).toContain("No resume checkpoint was supplied");
    expect(endpoint.prepareResume(observation.pin, checkpointRef, operator)).toStrictEqual(
      withheld
    );
  });
});

describe("static report accessibility primitives", () => {
  it("emits a named, ordered heading and landmark structure with a skip target and native disclosures", () => {
    const html = render(fixture("proposed"));
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("<title>Protected ingestion preview</title>");
    expect(html).toMatch(
      /<header><a href="#report">Skip to the preview<\/a><\/header>\s*<main id="report" tabindex="-1">/u
    );
    expect(html.match(/<h[1-6]>/gu)).toEqual([
      "<h1>",
      "<h2>",
      "<h2>",
      "<h2>",
      "<h2>",
      "<h3>",
      "<h3>",
      "<h2>",
    ]);
    const disclosures = [
      ...html.matchAll(/<details><summary><bdi>([^<]+)<\/bdi><\/summary>/gu),
    ].map((match) => match[1]);
    expect(disclosures).toEqual([
      "Section counts by status",
      "Sections in docs/example.md",
      "Candidate 1: sense",
      "Supporting source 1",
      "Change 1: unchanged",
      "Supporting source 1",
      "Supporting source 1",
    ]);
    expect(html.match(/<details>/gu)).toHaveLength(disclosures.length);
    expect(html.match(/<\/details>/gu)).toHaveLength(disclosures.length);
    expect(html.match(/\shref=/gu)).toHaveLength(1);
    expect(html.match(/\stabindex=/gu)).toHaveLength(1);
    expect(html).not.toMatch(/<(?:form|script|iframe|img|button|input|base|link)\b|\son\w+=/iu);
    expect(html).toContain("min-block-size: 24px");
    expect(html).toContain(":focus-visible { outline: 2px solid var(--accent)");
    expect(html).toContain("overflow-wrap: anywhere");
    expect(html).toContain("white-space: pre-wrap");
    expect(html).toContain("default-src 'none'");
  });

  it("checks authored text, link and focus colors against the page in both themes", () => {
    const html = render(fixture());
    expect(html).toContain("prefers-color-scheme: dark");
    const palettes = [
      ...html.matchAll(/--page: (#[0-9a-f]+); --ink: (#[0-9a-f]+); --accent: (#[0-9a-f]+);/gu),
    ];
    expect(palettes).toHaveLength(2);
    for (const [, page, ink, accent] of palettes) {
      if (!page || !ink || !accent) throw new Error("Missing palette token");
      expect(contrast(page, ink)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(page, accent)).toBeGreaterThanOrEqual(4.5); // link text, also used for focus (3:1)
    }
  });
});

function luminance(color: string): number {
  const hex = color.slice(1).replace(/^(.)(.)(.)$/u, "$1$1$2$2$3$3");
  function channel(offset: number) {
    const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function contrast(left: string, right: string): number {
  const a = luminance(left);
  const b = luminance(right);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
