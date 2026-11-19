import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  analyzeWithModel,
  PI_MODEL_ASSIST_TARGET,
  rerankWithModel,
  type ModelAssistOptions,
} from "../src/model-assist.js";
import { buildProvenanceGraph, searchLexical } from "../src/provenance.js";
import { sha256 } from "../src/provenance-source.js";

const MODEL_ID = "gpt-6.1-terra";
const GATE = "PENNY_KB_T04_LIVE";
const FIXTURE = [
  {
    label: "register",
    text: "# Register\nBefore a sealed specimen crate changes keepers, enter its seal number and both custodians in the Custody Register. With a broken seal, use the exception report instead.\n",
  },
  {
    label: "intake",
    text: "# Intake\nThe Intake Desk verifies both signatures in the Custody Register before accepting the sealed crate.\n",
  },
  {
    label: "calendar",
    text: "# Calendar\nThe calendar editor uses ‘handoff paperwork is required for sample transfer’ as a placeholder label. The calendar documents no custody procedure.\n",
  },
];
const CASES = [
  {
    label: "literal",
    query: "Which entries belong in the Custody Register?",
    expected: "register",
  },
  {
    label: "paraphrase",
    query: "Which handoff paperwork is required for sample transfer?",
    expected: "register",
  },
  { label: "negative", query: "Where is the cafeteria lunch menu posted?", expected: null },
];

async function smoke(): Promise<boolean> {
  const runtime = await ModelRuntime.create({
    allowModelNetwork: false,
    signal: AbortSignal.timeout(5_000),
  });
  const { provider } = PI_MODEL_ASSIST_TARGET;
  if (!runtime.getPhysicalModel(provider, MODEL_ID) || !runtime.isUsingSubscription(provider)) {
    console.log(
      JSON.stringify({
        status: "unavailable",
        reason: "exact-physical-model-or-configured-subscription-missing",
      })
    );
    return false;
  }
  const documents = FIXTURE.map(({ label, text }) => ({
    path: `docs/agents/${label}.md`,
    text,
    digest: sha256(text),
  }));
  const graph = buildProvenanceGraph(documents);
  const labelsByPath = new Map(documents.map(({ path }, i) => [path, FIXTURE[i]?.label]));
  const sectionsByLabel = new Map(
    graph.sections.map((section) => [labelsByPath.get(section.locator.path), section.id])
  );
  const ids = FIXTURE.map(({ label }) => {
    const id = sectionsByLabel.get(label);
    if (!id) throw new Error("Fixture section missing");
    return id;
  });
  const label = (id: string | undefined) =>
    FIXTURE.find(({ label }) => sectionsByLabel.get(label) === id)?.label ?? null;
  const limits = {
    maxSections: ids.length,
    maxProposals: 12,
    maxInputBytes: 8_192,
    maxOutputBytes: 8_192,
    maxWireBytes: 131_072,
    timeoutMs: 25_000,
  };
  const options = (operation: "analysis" | "rerank"): ModelAssistOptions => {
    let used = false;
    return {
      runtime,
      limits,
      signal: new AbortController().signal,
      authorize(scope) {
        // This process has no dynamic inputs besides the explicit gate: only the fixture cohort is authorized.
        if (
          used ||
          scope.operation !== operation ||
          scope.snapshotDigest !== graph.snapshotDigest ||
          scope.candidateIds.length !== ids.length ||
          !scope.candidateIds.every((id, i) => id === ids[i])
        )
          return;
        used = true;
        return {
          requestDigest: scope.requestDigest,
          dataClass: "synthetic",
          provider,
          modelId: MODEL_ID,
          expiresAt: Date.now() + limits.timeoutMs,
        };
      },
    };
  };

  console.log(
    JSON.stringify({
      fixture: "custody-v1",
      snapshotDigest: graph.snapshotDigest,
      model: `${provider}/${MODEL_ID}`,
    })
  );
  const started = performance.now();
  const analysis = await analyzeWithModel(graph, ids, options("analysis"));
  if (analysis.status !== "checked") {
    console.log(
      JSON.stringify({
        case: "analysis",
        ...analysis,
        elapsedMs: Math.round(performance.now() - started),
      })
    );
    return false;
  }
  const { candidates, rejected } = analysis.graph.model;
  const textAt = (locator: { path: string; start: number; end: number }) =>
    documents.find((doc) => doc.path === locator.path)?.text.slice(locator.start, locator.end) ??
    "";
  const qualifiedSpan = candidates.some(
    (candidate) =>
      candidate.kind === "span" &&
      label(candidate.evidence.sectionId) === "register" &&
      textAt(candidate.evidence.locator).includes("broken seal")
  );
  const registerMention = candidates.some(
    (candidate) =>
      candidate.kind === "entity" && textAt(candidate.evidence.locator) === "Custody Register"
  );
  const supportedPair = candidates.some((candidate) => {
    if (candidate.kind !== "inferred") return false;
    const endpoints = [label(candidate.from.sectionId), label(candidate.to.sectionId)];
    return endpoints.includes("register") && endpoints.includes("intake");
  });
  const unrelatedEdge = candidates.some(
    (candidate) =>
      candidate.kind === "inferred" &&
      [label(candidate.from.sectionId), label(candidate.to.sectionId)].includes("calendar")
  );
  const unchangedReferences =
    JSON.stringify(graph.references) === JSON.stringify(analysis.graph.references);
  let passed =
    qualifiedSpan && registerMention && supportedPair && !unrelatedEdge && unchangedReferences;
  console.log(
    JSON.stringify({
      case: "analysis",
      status: analysis.status,
      qualifiedSpan,
      registerMention,
      supportedPair,
      unrelatedEdge,
      unchangedReferences,
      accepted: candidates.length,
      rejected: rejected.length,
      ignored: analysis.ignoredProposals,
      elapsedMs: Math.round(performance.now() - started),
      passed,
    })
  );

  for (const test of CASES) {
    const start = performance.now();
    const lexical = searchLexical(graph, test.query, ids.length);
    const result = await rerankWithModel(graph, test.query, ids, options("rerank"));
    if (result.status === "refused" || result.status === "unavailable") {
      console.log(
        JSON.stringify({
          case: test.label,
          ...result,
          elapsedMs: Math.round(performance.now() - start),
        })
      );
      return false;
    }
    const ranked = result.rankedCandidateIds.map(label);
    const lexicalFirst = label(lexical[0]?.id);
    const matches =
      test.expected === null
        ? result.status === "no-match"
        : ranked[0] === test.expected && !ranked.includes("calendar");
    passed &&= matches && (test.label !== "paraphrase" || lexicalFirst === "calendar");
    console.log(
      JSON.stringify({
        case: test.label,
        status: result.status,
        lexicalFirst,
        ranked,
        passed: matches,
        elapsedMs: Math.round(performance.now() - start),
      })
    );
  }
  return passed;
}

if (process.env[GATE] !== "1") {
  console.log(
    `NOT RUN: explicitly set ${GATE}=1 to send only this synthetic fixture through configured Pi credentials.`
  );
} else {
  try {
    if (!(await smoke())) process.exitCode = 1;
  } catch {
    console.log(
      JSON.stringify({ status: "refused", reason: "fixture-or-runtime-initialization-failed" })
    );
    process.exitCode = 1;
  }
}
