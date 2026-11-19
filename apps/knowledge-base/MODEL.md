# Model assistance: analysis and candidate reranking

The Knowledge Base model-assist adapter is **off unless the host authorizes the exact request**. It works on selected public or synthetic data only. The adapter itself does not publish a graph generation or activate a route. The installed primary host uses it for semantic search and the explicit `/kb-enrich` command; only the latter can request a separate publication approval.

## Use in installed Pi

Follow the [Pi extension runbook](../../.pi/extensions/knowledge-base/README.md#installed-primary-terminal) to opt in using a protected environment. An exact model ID selects a physical entry from the primary session's configured Pi registry, not the model currently driving the conversation. Each semantic request or selected analysis batch presents the exact query (if any) and excerpts in local-only approval pages. The operator must attest that the material is public and approve the listed recipient. Cancel if any part cannot be reviewed, is private, or should not leave the host. Approval is one shot. `/kb-enrich` additionally asks before replacing the current derived graph with the checked batch.

## Use from a trusted route or command

[`src/model-assist.ts`](src/model-assist.ts) exposes:

```ts
analyzeWithModel(
  graph: ProvenanceGraph,
  sectionIds: readonly string[],
  options: ModelAssistOptions,
): Promise<ModelAnalysisResult>

rerankWithModel(
  graph: ProvenanceGraph,
  query: string,
  candidateIds: readonly string[],
  options: ModelAssistOptions,
): Promise<ModelRerankResult>
```

For analysis, build the baseline with `buildProvenanceGraph(admittedDocuments)`, then pass explicitly selected baseline section IDs. For reranking, pass the already-admitted task wording and ordered IDs of baseline sections or admitted model spans. For example, after admission and with host-created `analysisOptions` and `queryOptions` for the respective invocations:

```ts
const baseline = buildProvenanceGraph(admittedDocuments);
const analysis = await analyzeWithModel(baseline, selectedSectionIds, analysisOptions);
if (analysis.status === "checked") {
  // These are advisory candidates; keep authored references and activation unchanged.
  const { batch, graph, ignoredProposals } = analysis;
  // batch can be passed back to buildProvenanceGraph for the same snapshot.
  inspectAdvisoryCandidates(graph.model.candidates, graph.model.rejected, ignoredProposals);
}

const result = await rerankWithModel(baseline, admittedQuery, admittedCandidateIds, queryOptions);
if (result.status === "ranked") {
  displayDiscoveryOrder(result.rankedCandidateIds);
}
// no-match is an abstention over the supplied candidates, not a corpus-wide finding.
// unavailable/refused are not successful lexical retrieval; any fallback is the host's decision.
```

The host owns corpus admission, the immutable graph handed to the adapter, query/selection approval, and concurrency and spend policy. `ModelAssistOptions` carries the host's explicit limits, cancellation signal, configured Pi `ModelRuntime`, and `authorize(scope)`. The callback checks or consumes consent for the confirmed operation and classifies the **actual excerpts and query**, not just the corpus label. It returns a `ModelAssistGrant` for the supplied `requestDigest`, the exact approved `provider`/`modelId`, an expiry in epoch milliseconds, and `dataClass: "public" | "synthetic"`. Do not construct this grant from a request body, model field, or unexamined scope; otherwise the callback merely replays the request's own claim of authority. The request digest covers the operation, snapshot, ordered IDs, serialized prompt and query, limits, and fixed provider/API/endpoint. The per-request grant additionally binds the exact physical model ID. The host owns issuance, reuse/revocation policy, and signal abort on revocation. The module does not manage persistent grants.

The Pi binding resolves only a physical catalog entry and checks its exact provider, model ID, API and endpoint. The currently supported transport is configured `openai-codex` via Pi, text-only SSE to the fixed ChatGPT Codex Responses endpoint. The adapter has no endpoint parameter and no alias matching, alternate provider, redirects, model retries, or model tools. Pi owns its configured authentication and any normal credential refresh; the adapter does not expose credentials in its prompts or results. Use the injected runtime only if its account, authentication traffic, resolver/proxy and egress controls are already approved by the host. Provider-side retention, routing behind the approved service, and deployment network policy were not independently verified.

The model receives the selected bytes with opaque, request-local aliases and no extra path or digest metadata. Any literal paths or other details inside the selected text are still sent. Analysis accepts exact, unambiguous quotations within those excerpts, constructs the offsets from host data, and checks the result with the actual `ModelProposalBatch`/`ProvenanceGraph` admission logic. Failed mappings are counted separately from graph-validator rejections. The rechecked graph carries original text, and a batch contains quotations; neither should be copied into diagnostics or a public result by default. Matching bytes do not prove an inferred relationship, recognize an entity's global identity, satisfy a required read, or make any route authoritative.

Reranking is **LLM judgment over a closed candidate list**, not embeddings, vector search, recall beyond the supplied candidates, or a calibrated score. Unknown or repeated IDs and malformed results are refused; valid omitted candidates are returned as unranked. Read surrounding authoritative material before acting. No approved embedding encoder was qualified in this task. If the host already has a separately approved real encoder, use the existing `searchSemantic(graph, query, options)` injection: `options.encoder` supplies `{ id, encode(texts, signal) }` with `approvedEncoderIds` and explicit scope and bounds. Do not implement `encode` by asking a chat model for vectors or by accepting a URL from the request.

## Reproduce the bounded live example

From the repository root with the existing Pi configuration and subscription credentials (no new login or provider grant):

```bash
PENNY_KB_T04_LIVE=1 bun --no-env-file apps/knowledge-base/smoke/model-assist-live.ts
```

Without the flag, the command reports `NOT RUN`. With it, the command sends only the literal synthetic fixture and its three fixed queries to exact `openai-codex/gpt-6.1-terra` (Terra 6.1), one completion per case, no retries. It prints labels, counts, statuses and timing, not raw prompts, replies, or credentials. The live budget per completion was three sections, 12 analysis rows, 8,192 input/output bytes, 131,072 decoded response-body bytes, and 25 seconds. Codex does not expose a provider token cap on this SDK path; local abort and byte caps do not prove a cap on provider work or cost after cancellation.

Observed on November 18, 2026, with Pi SDK 1.4.0, synthetic snapshot `50ccd68d6ac48f09f7e6c9a959b63b59398cb0b3f4ed10ad72728de75e719e2a`:

| Case                                                       | Lexical first  | Observed model result on final run                                                                                                                                                                        |
| ---------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Analysis of register, intake and unrelated calendar        | —              | Five admitted candidates, zero rejected or ignored; includes a span carrying the broken-seal exception, a `Custody Register` mention, and a register/intake lead. No calendar edge; references unchanged. |
| “Which entries belong in the Custody Register?”            | Intake         | Register first; calendar omitted.                                                                                                                                                                         |
| “Which handoff paperwork is required for sample transfer?” | Calendar decoy | Register first, intake second; calendar omitted.                                                                                                                                                          |
| “Where is the cafeteria lunch menu posted?”                | Calendar       | `no-match`; all candidates unranked.                                                                                                                                                                      |

The final run took about 6.9 seconds for analysis and 1.1–1.6 seconds per rerank. Two earlier prompt-development runs had correct reranking but missed analysis controls (first the cross-document lead, then the entity and span). Two runs with the final prompt passed those controls; the literal query varied on whether it included intake second. This is a small, reused synthetic fixture, not a held-out evaluation or a promise of consistent quality.

## Verification and remaining integration work

The offline Vitest fixtures cover deny-before-model-call, request and exact-identity binding, Unicode locators, quote ambiguity and selection confinement, advisory-only graph changes, malformed output, no-match, egress checks, byte caps, cancellation and deadline. The live test exercises the configured SDK transport with a small independent fixture oracle; it does not inspect provider infrastructure or prove relevance across a real corpus. The installed offline SDK tests exercise real tool and command dispatch with a fake provider and graph transport. The live smoke above verifies the adapter in isolation, not current deployment egress, installed primary consent with a paid provider, or graph publication against a live service. Requalify those separately on synthetic data by explicit operator approval.
