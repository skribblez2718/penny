import {
  analyzeWithModel,
  PI_MODEL_ASSIST_TARGET,
  type ModelAssistGrant,
  type ModelAssistScope,
} from "../src/model-assist.js";
import { buildProvenanceGraph, searchLexical } from "../src/provenance.js";
import { sha256 } from "../src/provenance-source.js";

const TERRA_MODEL_ID = "gpt-6.1-terra";
const TERRA_GATE = "PENNY_KB_TERRA_LIVE";
const QWEN_GATE = "PENNY_KB_QWEN_LIVE";
const CATALOG_TIMEOUT_MS = 5_000;
const CASE_TIMEOUT_MS = 25_000;
const OLLAMA_CATALOG_URL = /^http:\/\/(?:localhost|127\.0\.0\.1):11434\/v1\/?$/u;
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

function buildFixture() {
  const documents = FIXTURE.map(({ label, text }) => ({
    path: `docs/agents/${label}.md`,
    text,
    digest: sha256(text),
  }));
  const graph = buildProvenanceGraph(documents);
  const candidates = FIXTURE.map(({ label, text }) => {
    const section = graph.sections.find(
      ({ locator }) => locator.path === `docs/agents/${label}.md`
    );
    if (!section) throw new Error("Fixture section missing");
    return { label, id: section.id, text: text.slice(section.locator.start, section.locator.end) };
  });
  return {
    documents,
    graph,
    candidates,
    ids: candidates.map(({ id }) => id),
    label: (id: string | undefined) =>
      candidates.find((candidate) => candidate.id === id)?.label ?? null,
  };
}

type Fixture = ReturnType<typeof buildFixture>;
type Gate = typeof TERRA_GATE | typeof QWEN_GATE;
interface ModelTarget {
  readonly provider: string;
  readonly api: string;
  readonly baseUrl: string;
}

function fixtureAuthorization(
  gate: Gate,
  fixture: Fixture,
  operation: ModelAssistScope["operation"],
  target: ModelTarget,
  modelId: string,
  modelAvailable: () => boolean
) {
  const signal = AbortSignal.timeout(CASE_TIMEOUT_MS);
  const expiresAt = Date.now() + CASE_TIMEOUT_MS;
  let used = false;
  const canDispatch = () =>
    process.env[gate] === "1" && !signal.aborted && Date.now() < expiresAt && modelAvailable();
  return {
    signal,
    authorize(scope: ModelAssistScope): ModelAssistGrant | undefined {
      // Only the closed synthetic cohort under the operation's own opt-in can be disclosed.
      if (
        used ||
        scope.operation !== operation ||
        scope.snapshotDigest !== fixture.graph.snapshotDigest ||
        scope.candidateIds.length !== fixture.ids.length ||
        !scope.candidateIds.every((id, i) => id === fixture.ids[i]) ||
        scope.target.provider !== target.provider ||
        scope.target.api !== target.api ||
        scope.target.baseUrl !== target.baseUrl ||
        !canDispatch()
      )
        return;
      used = true;
      return {
        requestDigest: scope.requestDigest,
        dataClass: "synthetic",
        provider: target.provider,
        modelId,
        expiresAt,
      };
    },
    async verifyBeforeDispatch() {
      if (!used || !canDispatch()) throw new Error("Fixture grant no longer valid");
    },
  };
}

async function smokeTerra(fixture: Fixture): Promise<boolean> {
  const { ModelRuntime } = await import("@earendil-works/pi-coding-agent");
  const runtime = await ModelRuntime.create({
    allowModelNetwork: false,
    signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
  });
  const target = PI_MODEL_ASSIST_TARGET;
  const modelAvailable = () => {
    const model = runtime.getPhysicalModel(target.provider, TERRA_MODEL_ID);
    return (
      model?.provider === target.provider &&
      model.id === TERRA_MODEL_ID &&
      model.api === target.api &&
      model.baseUrl === target.baseUrl &&
      runtime.isUsingSubscription(target.provider)
    );
  };
  if (!modelAvailable()) {
    console.log(
      JSON.stringify({
        case: "analysis",
        status: "unavailable",
        reason: "exact-physical-model-or-configured-subscription-missing",
      })
    );
    return false;
  }

  const { documents, graph, ids, label } = fixture;
  const started = performance.now();
  const analysis = await analyzeWithModel(graph, ids, {
    runtime,
    limits: {
      maxSections: ids.length,
      maxProposals: 12,
      maxInputBytes: 8_192,
      maxOutputBytes: 8_192,
      maxWireBytes: 131_072,
      timeoutMs: CASE_TIMEOUT_MS,
    },
    ...fixtureAuthorization(
      TERRA_GATE,
      fixture,
      "analysis",
      target,
      TERRA_MODEL_ID,
      modelAvailable
    ),
  });
  if (analysis.status !== "checked") {
    console.log(
      JSON.stringify({
        case: "analysis",
        status: analysis.status,
        reason: analysis.reason,
        elapsedMs: Math.round(performance.now() - started),
        passed: false,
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
  const passed =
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
  return passed;
}

async function smokeQwen(fixture: Fixture): Promise<boolean> {
  const { InMemoryCredentialStore } = await import("@earendil-works/pi-ai");
  const { ModelRuntime } = await import("@earendil-works/pi-coding-agent");
  const { rerankWithQwen, QWEN_MODEL_ID, QWEN_TARGET } = await import("../src/qwen-rerank.js");
  const runtime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    allowModelNetwork: false,
    refreshOnCreate: false,
    signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
  });
  // Pi supplies catalog identity only; its configured URL is never a dispatch override.
  const modelAvailable = () => {
    const model = runtime.getPhysicalModel(QWEN_TARGET.provider, QWEN_MODEL_ID);
    return (
      model?.provider === QWEN_TARGET.provider &&
      model.id === QWEN_MODEL_ID &&
      model.api === "openai-completions" &&
      OLLAMA_CATALOG_URL.test(model.baseUrl)
    );
  };
  if (!modelAvailable()) {
    console.log(
      JSON.stringify({
        mode: "qwen",
        status: "unavailable",
        reason: "exact-local-physical-model-missing",
      })
    );
    return false;
  }

  const { graph, candidates, ids, label } = fixture;
  const excerpts = candidates.map(({ id, text }) => Object.freeze({ id, text }));
  let passed = true;
  for (const test of CASES) {
    const start = performance.now();
    const lexicalFirst = label(searchLexical(graph, test.query, ids.length)[0]?.id);
    const result = await rerankWithQwen({
      query: test.query,
      excerpts,
      snapshotDigest: graph.snapshotDigest,
      modelAvailable,
      ...fixtureAuthorization(
        QWEN_GATE,
        fixture,
        "rerank",
        QWEN_TARGET,
        QWEN_MODEL_ID,
        modelAvailable
      ),
    });
    const elapsedMs = Math.round(performance.now() - start);
    if (result.status === "refused" || result.status === "unavailable") {
      console.log(
        JSON.stringify({
          case: test.label,
          status: result.status,
          reason: result.reason,
          elapsedMs,
          passed: false,
        })
      );
      return false;
    }
    const ranked = result.rankedCandidateIds.map(label);
    const unranked = result.unrankedCandidateIds.map(label);
    const returnedIds = result.rankedCandidateIds;
    const completePartition =
      unranked.length === 0 &&
      returnedIds.length === ids.length &&
      ids.every((id) => returnedIds.includes(id));
    const matches =
      test.expected === null
        ? result.basis === "qwen-pair-rerank" && result.positivePairs === 0
        : result.status === "ranked" &&
          ranked[0] === test.expected &&
          ranked.indexOf("calendar") > ranked.indexOf(test.expected);
    const casePassed =
      completePartition && matches && (test.label !== "paraphrase" || lexicalFirst === "calendar");
    passed = casePassed && passed;
    console.log(
      JSON.stringify({
        case: test.label,
        status: result.status,
        lexicalFirst,
        ranked,
        unranked,
        positivePairs: result.basis === "qwen-pair-rerank" ? result.positivePairs : undefined,
        elapsedMs,
        passed: casePassed,
      })
    );
  }
  return passed;
}

async function runSmoke(mode: "terra" | "qwen", smoke: (fixture: Fixture) => Promise<boolean>) {
  try {
    const fixture = buildFixture();
    console.log(
      JSON.stringify({ mode, fixture: "custody-v1", snapshotDigest: fixture.graph.snapshotDigest })
    );
    if (!(await smoke(fixture))) process.exitCode = 1;
  } catch {
    console.log(
      JSON.stringify({ mode, status: "refused", reason: "fixture-setup-or-dispatch-failed" })
    );
    process.exitCode = 1;
  }
}

const runTerra = process.env[TERRA_GATE] === "1";
const runQwen = process.env[QWEN_GATE] === "1";
if (!runTerra && !runQwen) {
  console.log(
    `NOT RUN: set ${TERRA_GATE}=1 for Terra analysis or ${QWEN_GATE}=1 for local Qwen reranking of the synthetic fixture.`
  );
}
if (runTerra) await runSmoke("terra", smokeTerra);
if (runQwen) await runSmoke("qwen", smokeQwen);
