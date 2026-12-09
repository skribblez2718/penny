# GraphRAG ingestion: offline preview and release gates

The offline pilot does not call a model or write to Neo4j. It stores candidate responses in an owner-local SQLite checkpoint and renders a protected preview. A candidate is not a reviewed claim. The pilot's output is not eligible for release. Graph maintenance and retrieval do not run ingestion. A separately configured `/kb-ingest` command can start or resume approved extraction, but cannot publish.

## Develop an ontology slice before bulk ingestion

Use the [ontology-first local workflow](ontology/README.md) to develop a graph vocabulary from real questions, prepare exact requests for new or changed originals, record matching replies, and inspect an isolated typed preview. It is separate from the older exhaustive coverage pilot described below. Neither path publishes facts.

## Preview a closed fixture

Use Node 24.21 or later on the supported POSIX owner account with the app dependencies already installed. From `apps/knowledge-base`, supply canonical absolute paths. Use existing owner-only directories (`0700`) and single-link input files (`0600`). Do not reuse output paths. Keep response and preview files private; they can contain exact source passages.

The [fixture contract](src/ingestion/pilot-input.ts) takes historical and target Markdown originals, each with its exact UTF-8 bytes as text, byte length, SHA-256, and revision, plus the pinned vocabulary and a bounded zero-spend policy. Independently check the expected file membership and byte pins before assembling it. Keep answer keys, evaluator annotations, and review records out of the input.

```sh
PILOT=src/ingestion/pilot-cli.ts
node "$PILOT" describe "$FIXTURE" "$REQUESTS"
node "$PILOT" start "$FIXTURE" "$STATE_ROOT" "$SECTION_ID" "$REPLY"
node "$PILOT" preview "$FIXTURE" "$STATE_ROOT" "$HTML"
node "$PILOT" inspect "$FIXTURE" "$STATE_ROOT" "$RESUME_POINT"
node "$PILOT" resume "$FIXTURE" "$STATE_ROOT" "$RESUME_POINT" "$NEXT_SECTION_ID" "$NEXT_REPLY"
```

`describe` supplies the section ID, request reference, and input pin. Each fake reply is a separate JSON file with the exact `requestRef` and a `responseText` string containing the serialized v1 candidate envelope (`version`, `namespace`, `inputPin`, and `proposals`). `start` and `resume` submit at most one new section each. `preview` shows pinned inputs, work progress, and pending candidates with source evidence. `inspect` writes the resume point without submitting work. Re-inspect after each checkpoint change; old resume points are refused. Reopening a recorded section does not load its reply again. A `null` resume point means the run requires reconciliation, not another submission.

## Capture a release input locally

[`captureReleaseInput`](src/ingestion/release-capture.ts) prepares the manifest, exact originals and ordered section IDs for a trusted host. Pass `$PROJECT_ROOT` and the canonical `$PI_PACKAGE_DIR` for the installed `pi-coding-agent`. It reads eligible tracked and non-ignored working-copy Markdown under `docs/agents/`, plus `README.md` and eligible `docs/` Markdown from each package in that installation's `@earendil-works` scope. It checks package metadata against the directory, pins the installed version, and never follows documentation links or reads `docs/penny/`, packaged examples, or package code. A package without a `docs/` directory still contributes its README.

The capture repeats the inventory observation and refuses mismatches, unsafe paths, or capacity limits rather than returning a partial release. It preserves source bytes and marks glossary and vocabulary originals separately from factual sections. Their presence does not approve a vocabulary interpretation. This is a read-only observation, not a filesystem lock, approved transfer, or publication fence. It does not save the originals: the trusted host must retain them and the exact pin before starting a resumable job. Check that the configured Pi installation is the one intended for release before approving the batch.

## Pin the benchmark, not the working tree

Select one immutable release manifest and its saved originals, including the vocabulary and each installed package's exact version. Use the same manifest and vocabulary for both arms. Edits to the working tree do not change a run on the saved snapshot. If the benchmark inputs change, pin a new snapshot; do not replace bytes under the old manifest or reuse its decisions.

Before scoring, use [`checkOriginalParity`](src/ingestion/original-parity.ts) with the reference capture, a nonempty locator sample, and two separately authorized original-read ports. Each port must return the entire inventory, not just the sampled passages. A missing or changed original fails the check even if all sampled locators match. Run this through the actual benchmark arms: a local check of archived copies establishes snapshot integrity, not access through deployed routes. Do not fall back to a newer checkout or to graph excerpts.

## Live use requires a trusted host

The trusted host selects an extraction adapter and an exact physical model for each run. There is no coordinator default or automatic fallback. For the bundled OpenAI Responses adapter, supply `modelId` in the verified model qualification and use [`describeOpenAIExtractionBinding`](src/ingestion/openai-extraction.ts) for the non-secret binding and `openOpenAIExtraction` for the local transport factory. A different provider needs a trusted adapter that implements the same [processor transport contract](src/ingestion/processor-contract.ts); a model catalog entry alone does not supply an adapter, permission, bounds or billing evidence.

[`describeExtractionRun`](src/ingestion/extraction-run.ts) prepares a pinned proposal for selected sections without contacting the provider. It binds the provider, API, endpoint, model, credential-scope reference, adapter configuration, and qualified ceilings. Change model or provider by starting a **new run** with a new proposal, approval and checkpoint, not by changing an active run. Verify the provider-enforced bounds and applicable tariff for the exact model and account, including any long-context threshold. Keep credentials inside the trusted adapter, never in the binding, fixture, report, prompt or CLI argument.

The host may call `runExtractionSession` only with independent, expiring approval for the exact proposal and recipient, an egress-confined transport, a protected store, and a revocation signal. The transport factory runs only after the approval check and must not dispatch. The coordinator verifies its returned recipient and adapter binding before opening the checkpoint. The run does not retry uncertain attempts or publish. `readExtractionReviewQueue` requires separate read authority. A finished selection means there are no further untouched sections to submit; consult the dispositions to determine what succeeded.

Use [the installed Pi pilot](../../.pi/extensions/knowledge-base/README.md#start-or-resume-approved-ingestion) for an explicitly approved two-section sample using Pi’s existing OpenAI subscription. The host limits the sample size; the extractor still aims to cover all material propositions in each selected section. Compare the saved section dispositions and usage with the pinned selection; a valid zero or partial response is not a semantic pass. A separately authorized reviewer should compare typed endpoints, direction, scope, and exact support against the originals. The command does not authenticate an independent reviewer, write to the graph, or activate reviewed discovery in `knowledge_base_read`.

Before a release, qualify the bounded real and independently selected unseen samples against rules frozen before either run. Verify full original access per benchmark arm, then check the actual release candidates against current evidence, independent decisions, and glossary approvals. Publish only with separate approval for the exact eligible diff and an atomic fence covering the expected graph head, authoritative originals, and vocabulary state. An isolated test or graph head CAS alone does not establish that fence. If a commit may have landed, reconcile that exact operation and verify current readback rather than retrying it.
