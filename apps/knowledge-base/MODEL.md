# Model assistance: analysis and candidate reranking

Model assistance requires host authorization. Installed semantic search has a local-only opt-in. The separate model-assist adapter for `/kb-enrich` and injected SDK chat reranking still requires exact request authorization for selected public or synthetic data. No model call publishes a graph or activates a protocol.

## Use in installed Pi

Follow the [Pi extension runbook](../../.pi/extensions/knowledge-base/README.md#installed-primary-terminal) to configure the trusted interactive primary. Set `PENNY_KB_LOCAL_SEARCH=1` in the protected `.env` only if you grant standing permission for ordinary task queries and bounded non-protocol discovery excerpts of the authorized current worktree to the fixed local Ollama models below. Restart Pi, not Neo4j or Ollama. There is no per-query permission dialog; authorization remains scoped to the exact local requests. The setting does not label the material public or grant any external processing, export, worker, SDK, or administration permission.

Follow the [Pi selection and publication recipe](../../.pi/extensions/knowledge-base/README.md#choose-and-publish-an-enrichment-batch). Ask for candidate sections in plain Pi chat; only the operator can start `/kb-enrich` in an idle trusted primary, with one to four exact IDs of eligible non-protocol sections from the current worktree. Search does not trigger enrichment, and there is no bulk mode. By default, review the exact excerpts and approve their disclosure to the listed recipient. Cancel if any part cannot be reviewed, is private, or should not leave the host.

For this trusted worktree only, the operator can grant standing permission by setting `PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS=1` in the protected `.env` and restarting Pi. With exact `openai/gpt-6.1-terra` configured, invoking `/kb-enrich` authorizes sending the eligible, explicitly selected **public** excerpts without another disclosure prompt. Confirm they are public before invoking; the setting does not classify files. Omission, blank, `0`, or any other configured enrichment model retains per-batch disclosure review. Revoke by setting `0` and restarting Pi from a clean shell with no stale override, not by restarting Neo4j or Ollama. This does not change conversation or SDK grants.

Publication needs separate approval of the checked additions, retentions and removals with reasons. The batch does not replace earlier support: still-valid annotations remain whether or not the model proposed them again. Deterministic `refresh` revalidates retained evidence without a new model call; it is a separate action, not an enrichment fallback.

### Independent reranking and enrichment models

| Operation                                       | Protected `.env` selector                                 | What receives the data                                                                   |
| ----------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Reorder eligible search candidates              | `PENNY_KB_RERANK_MODEL_ID=dengcao/Qwen3-Reranker-4B:Q8_0` | Local Ollama, one query–excerpt pair at a time                                           |
| Find independent dense candidates               | None; current reviewed pack and exact encoder digest      | Local Ollama `nomic-embed-text:latest` at `http://127.0.0.1:11434/api/embed`, query only |
| Propose graph spans, entity mentions, and links | `PENNY_KB_ENRICHMENT_MODEL_ID=gpt-6.1-terra`              | The exact configured `openai` entry, one authorized batch                                |

An exact selector identifies an entry in the configured Pi registry, not the conversation model, and is not itself permission. In an eligible installed primary, the exact Qwen selector makes ordinary search request semantic retrieval. If `PENNY_KB_LOCAL_SEARCH` is not exactly `1`, that request and explicit installed semantic requests fail visibly without a dialog or lexical fallback. Direct lookup, source reads and explicit lexical searches do not call either retrieval model. SDK and catalog behavior is unchanged; only a separately authorized SDK host can opt into a semantic default.

An empty selector disables only that operation. Neither is needed for lexical search, original reads, or deterministic refresh. There is no cross-provider fallback. The old `PENNY_KB_MODEL_ID` no longer selects a model; remove that line when migrating the protected file.

Ollama must already have the exact Q8 tag. Add its full tag **without** the `ollama/` provider prefix under `providers.ollama.models` in the active Pi agent directory's `models.json`. Use the `openai-completions` catalog entry at `http://localhost:11434/v1` or `http://127.0.0.1:11434/v1`. The catalog establishes identity; Pi's ordinary chat interface is not a scoring transport. The [local scorer](src/qwen-rerank.ts) calls the fixed `127.0.0.1:11434/api/generate` endpoint with the [versioned instruction](src/qwen-rerank-prompt.json) inside the [Qwen model card's raw pair format](https://ollama.com/dengcao/Qwen3-Reranker-4B). No paths, IDs or credentials are sent as metadata. Before issuing the local grant, the installed host checks `/api/tags` for the exact non-remote tag and manifest digest `abb93be4d9f79b4a4e81157b28e0c92bffa8b83ff79e3fb720761664116172b4`. An absent, ambiguous or different tag does not receive a passage. The daemon is trusted: this is a metadata check, not an atomic pin from check through inference. Do not retag the model during a search.

Qwen predicts one token per pair. The host sorts by the log probability of `yes` minus that of `no`, preserving candidate order on ties. If one label is outside the reported top 20, the lowest reported log probability gives a conservative bound rather than an exact score. If neither label is available, the batch fails without a partial result. **Every evaluated candidate stays in the order**, even if all score poorly. `semanticCoverage.positivePairs` counts pairs favoring `yes`; it does not filter, establish relevance, or override the caller's display limit. Protocol-gated sections are not eligible. For an oversized section the Qwen route can score an exact, eligible published model span; otherwise the non-gated section stays unscored and behind the scored candidates, subject to the display limit. The local grant binds the exact query (at most 1,000 UTF-16 code units) and at most eight eligible excerpts (each at most 1,400 bytes as a JSON string) before dispatch. Malformed output, cancellation, revocation or a changed source stops delivery. Nothing in this path changes the graph.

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

The Pi binding resolves only a physical catalog entry and checks its exact provider, model ID, API and endpoint. For enrichment and explicitly injected SDK chat reranking, the supported transport is configured `openai` via Pi, text-only SSE to the fixed OpenAI Responses endpoint (`https://api.openai.com/v1/responses`). The adapter has no endpoint parameter and no alias matching, alternate provider, redirects, model retries, or model tools. Pi owns its configured authentication and any normal credential refresh; the adapter does not expose credentials in its prompts or results. Use the injected runtime only if its account, authentication traffic, resolver/proxy and egress controls are already approved by the host. Provider-side retention, routing behind the approved service, and deployment network policy were not independently verified.

The model receives the selected bytes with opaque, request-local aliases and no extra path or digest metadata. Any literal paths or other details inside the selected text are still sent. Analysis accepts exact, unambiguous quotations within those excerpts, constructs the offsets from host data, and checks the result with the actual `ModelProposalBatch`/`ProvenanceGraph` admission logic. Failed mappings are counted separately from graph-validator rejections. The rechecked graph carries original text, and a batch contains quotations; neither should be copied into diagnostics or a public result by default. Matching bytes do not prove an inferred relationship, recognize an entity's global identity, satisfy a required read, or make any route authoritative.

The explicitly injected `rerankWithModel` SDK path (not the installed Qwen scorer) is **LLM judgment over a closed candidate list**, not embeddings, vector search, recall beyond the supplied candidates, or a calibrated score. Unknown or repeated IDs and malformed results are refused; valid omitted candidates are returned as unranked. Read surrounding authoritative material before acting. For the installed Nomic dense query path, see the [reviewed pack contract](DENSE-PACK-OPERATOR.md); it does not use a chat model to produce vectors. For a separate SDK-only experiment with an approved encoder, use the existing `searchSemantic(graph, query, options)` injection: `options.encoder` supplies `{ id, encode(texts, signal) }` with `approvedEncoderIds` and explicit scope and bounds. Do not implement `encode` by asking a chat model for vectors or by accepting a URL from the request.

### Bind independent dense seeds in the route core

A trusted caller may pass `RoutePorts.denseSeeds = { encoder, timeoutMs, search }` to `createKnowledgeBaseRoute`. This is an in-process binding, not a tool argument or an installed-extension setting. The route uses it only for a semantic search with the exact Qwen host available. Exact lookups, original reads, lexical searches and SDK chat do not use it. Without the binding, Qwen keeps the existing lexical-seeded behavior, including zero-score fill when there are too few lexical matches.

- `encoder` pins `{ id, fingerprint }`: an ASCII identifier (1–128 characters, starts with a letter or digit, then letters, digits or `._:/@+-`) and a lowercase SHA-256 fingerprint of the encoder version and embedding configuration. Pin it independently of the search response. `timeoutMs` is the host's deadline for one retrieval, a positive integer no greater than `2_147_483_647`.
- `search({ query, corpus: { worktreeId, revision }, generationId, indexIdentity, signal })` receives only the exact query and verified identity fields, plus a signal combining cancellation, host revocation and the retrieval deadline. The binding owns authorization of that exact query **before** encoding or forwarding it and must honor the signal. The route supplies no corpus text, lexical IDs, excerpts, paths, vectors or endpoint. The Qwen host separately authorizes the exact query and selected excerpts. In installed Pi, both authorizations derive from the local opt-in; composed bindings must supply their own authorization.
- Return `{ status: "ok", corpus, generationId, indexIdentity, encoder, candidates, truncated }` for the index **actually searched**, not a copy of expected identities pasted over a stale result. Each candidate is exactly `{ id, cosine }`: a unique `section:` ID with 64 lowercase hex digits and a finite cosine in `[-1, 1]`. Return at most `ROUTE_MAX_CANDIDATES` (8) in descending cosine order, with deterministic ties; `truncated: true` means more matches exist beyond a full page. An empty successful page is valid. Search the entire eligible scope of the pinned index independently of lexical matching. Return exactly `{ status: "refused" }` for denial or `{ status: "unavailable" }` when retrieval cannot be performed. See `RouteDenseSeedRequest` and `RouteDenseSeedResult` exported by `src/route.ts`.
- The route rechecks the worktree and current head before and after the dense call. It rehydrates every distinct returned ID with the verified reader, excludes protocol-gated sections, and fuses the remaining lexical term matches and dense matches by summing `1 / (60 + rank)` for each matching branch. Ranks are one-based and compacted after protocol exclusion. Fusion ties retain first occurrence (lexical first, then dense-only order). The route selects the first eight eligible sections (or all if fewer) before checking excerpt size. Qwen scores those that can supply eligible excerpts. When at least one is scored, selected but unscorable sections follow the scored hits in their original relative order, subject to the display limit. No scoreable pair means no successful rerank. Stale or malformed receipts, unverifiable evidence, denial, cancellation and unavailability produce no ranked result and no fallback.

Successful semantic responses include `candidateProvenance`: the basis (`hybrid-rrf-qwen`, `lexical-seeded-qwen`, or `lexical-seeded-sdk-chat`), branch counts before/after protocol exclusion, the eligible deduplicated union size, and the selected count and branch ranks in seed order. This identifies the route's term-score and host-supplied dense evidence, not Neo4j native vector or fulltext execution. `semanticCoverage` separately reports actual rerank coverage. Verified-current discovery, including direct lookup and no-match, carries `indexEnrichment` from the verified manifest: `null` when no enrichment state is recorded, `{ modelId, fingerprint }` for a single attributed model, or `{ modelId: null, modelIds, fingerprint }` for mixed attribution. In the mixed form `modelIds` lists the contributing models; `modelId: null` does not mean the graph is unenriched. These are index-time indicators, not the conversation model, query encoder or reranker. A fingerprint is not a coverage statement or proof of a fresh model call; a checked-empty snapshot can also have one.

See [retrieval design and primary sources](RETRIEVAL-DESIGN.md) for the distinction between semantic candidate retrieval and reranking, the intentional differences from the Neo4j examples, and how to test them. The [integrated smoke](smoke/integrated-graphrag.md) exercises Terra enrichment through refresh and subsequent Qwen discovery on a single synthetic graph. The [dense recall smoke](DENSE-PACK-OPERATOR.md#synthetic-only-live-recall-check) exercises independent Nomic candidates and Qwen ordering. Neither authorizes a real deployment change.

## Reproduce the bounded live example

From the repository root, opt in to each **synthetic-only** smoke separately. Neither reads a project corpus nor publishes a graph. The Qwen run checks ordering, candidate preservation, and the unrelated-query control. The Terra run requires separate permission to send the three synthetic passages to the configured OpenAI provider; it checks exact evidence and a supported link.

```bash
PENNY_KB_QWEN_LIVE=1 bun --no-env-file apps/knowledge-base/smoke/model-assist-live.ts
# Only after approving one external synthetic enrichment call:
PENNY_KB_TERRA_LIVE=1 bun --no-env-file apps/knowledge-base/smoke/model-assist-live.ts
```

Without either flag, the command reports `NOT RUN`. The Terra budget is three sections, 12 analysis rows, 8,192 input/output bytes, 131,072 decoded response-body bytes and 25 seconds. Local abort and byte caps do not cap provider-side work after cancellation.

### Historical Codex-only comparison (not Qwen qualification)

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
