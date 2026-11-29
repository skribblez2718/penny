# Produce contract reference

## Canonical request

`ProduceRequest` is closed and bounded:

- `purpose_statement` comes from the skill goal;
- `schema_version` is exactly `1`;
- `output_name` is one non-path name;
- `artifact_kind` is exactly `text|markdown|json|yaml|typescript|javascript|python|shell`;
- `specification` and `acceptance_criteria` are nonempty statement arrays;
- `source_material` is an inline statement array with optional `source_label`;
- `hard_constraints`, `non_goals`, and `known_uncertainties` are explicit arrays.

Produce accepts no binding `input_artifacts`. The caller may supply exact accepted terminal product IDs in optional `context_artifacts` for nonbinding background. They do not supply or replace the brief’s inline `source_material` or grant authority. Inline source statements are supplied task material; Produce neither retrieves nor independently verifies them.

## Ida alternatives

Ida emits exactly two lines: canonical `ARTIFACT_APPROACH:<json>` and compact SUMMARY. `ArtifactApproach` contains one to four genuinely different, unranked approaches with concrete tradeoffs and confidence. One approach is valid only when the brief and host output contract fully determine the representation; it must not be padded with cosmetic variants. The closed schema has no recommendation or final artifact content field.

## Demetri decision

Demetri emits canonical `ARTIFACT_APPROACH_DECISION:<json>` and compact SUMMARY. `ArtifactApproachDecision` assesses every exact Ida approach once on common dimensions, records feasibility, and either selects one feasible in-set approach with rationale and sensitivity or returns an honest `unresolved` disposition with no selection, concrete blocking questions, and `UNCERTAIN` confidence. Unresolved selection terminates non-positive before materialization. The host projects a bounded `blocking_questions` preview from the validated decision, never from routing metadata; the exact decision remains readable as the main partial or a separate feedback ref.

## Skribble draft

Skribble emits canonical `PRODUCED_ARTIFACT_DRAFT:<json>` and compact SUMMARY. `ProducedArtifactDraft` contains:

- disposition `produced|not_applicable`;
- exact request `output_name` and `artifact_kind` plus deterministic media type;
- exact `content`; the host derives `content_sha256` while sealing;
- rationale, assumptions, uncertainties, and confidence;
- complete ascending zero-based coverage arrays for specification, source material, acceptance criteria, hard constraints, non-goals, and known uncertainties.

Effect assertions are not worker-authored draft fields.

`produced` requires nonempty content. When `artifact_kind` is `json` and `disposition` is `produced`, `content` must parse and equal canonical JSON. Other kinds are not compiled, executed, or syntax-checked. For `not_applicable`, `content` is `""` even for `json`, and the explanation is reviewed against the exact brief. The model never supplies a digest; host sealing derives the SHA-256 for either disposition.

## Host sealing and source lineage

A host `SealDiagnostic` is selected only for the current product epoch and binds the rejected draft, predecessor diagnostic (if any), and actual operator correction policy. Every rejection persists an exact diagnostic before another attempt or incomplete terminalization; no finite allowance is inferred when unspecified. A successfully sealed replacement receives fresh reviews in this skill’s native order; historical reports remain regression context, not approvals. Legacy feedback remains historical evidence, not a new correction allowance.

The host validates the exact Ida, Demetri, and Skribble framing, decision semantics, draft semantics, output identity, media type, content digest, JSON canonicality when applicable, disposition rules, and coverage. It seals canonical `ProducedArtifact` with the exact embedded request and digest plus source lineage for:

1. host-admitted request artifact ID and SHA-256;
2. current Ida alternatives artifact ID and SHA-256;
3. current Demetri decision artifact ID and SHA-256;
4. current Skribble draft artifact ID, artifact SHA-256, and canonical draft SHA-256;
5. every inline source index, statement SHA-256, and exact optional source label.

A derived lineage digest covers the closed lineage object. Revisions form one exact host product chain.

## Review and repair

Carren reviews subjective quality first. `quality_gap` authorizes repair by Skribble only with at least one major or critical finding. Minor-only `FAIL` is retained as review evidence but ends `incomplete` without a rewrite; minor notes on `APPROVE` do not block Vera. Vera then independently reviews semantic correctness and compliance using the exact host mechanical evidence described below. Unknown effect observation or prevention remains unknown. `brief_gap` returns to Ida, then Demetri, then Skribble; `artifact_product_gap` returns directly to Skribble. Every change is resealed and repeats Carren then Vera.

Produce opts into `repair_progress_policy:exact_fingerprint_v1` for valid Carren and Vera FAIL repairs. Before measuring, the host rechecks the immutable review core and signed assignment binding, exact current operands, native draft/product lineage and current mechanical evidence. The fingerprint covers the complete parsed `ProducedArtifactDraft` (including exact content, rationale, assumptions, uncertainties, coverage and confidence), validated Ida alternatives and Demetri selection, plus every failed-check detail except `strategy_delta`. Native approach IDs are mapped to full canonical option content in assessments and selection; regenerated IDs or reordering unranked alternatives/assessments do not count as progress. Descriptions, tradeoffs, feasibility/comparisons, rationale, sensitivity and the selected option remain significant for both reviewers, even when the draft is unchanged. Other authored strings and array order remain exact; no free-text identifier rewriting or semantic-equivalence inference occurs. Host refs, revisions, receipt/time identities, effect snapshots and wire framing are not candidate meaning. An unsupported route or unmeasurable native mapping returns `null` (no recurrence inference), not a guessed cap; invalid native bytes, custody or review binding still fail closed.

The same exact candidate and failed obligation recurring in the same review phase terminates `incomplete/met:false` with `incomplete_reason:repair_stalled`, preserving the latest product and current feedback without spending another repair. Durable history also catches A/B/A across restart. A changed draft, approach/selection basis or failed-check detail permits another review repair under actual operator policy; it is not proof of improvement or approval. This is exact recurrence, not paraphrase/keyword classification, and adds no step, time or attempt cap. Routing-only repair stays separate; the stronger core projection and signed meaning binding remain authoritative, and UNVERIFIABLE still terminates verification-incomplete without an author loop.

## Receipts, integrity, and completion

Only after current-product Carren APPROVE and Vera PASS does the host mint `ProduceQualityReceipt` followed by `ProduceValidityReceipt`. Both bind exact current request/alternatives/decision/draft/product refs, signed current-run execution results, and one immutable effect-evidence snapshot; the validity receipt additionally binds the exact prior quality receipt.

`ProduceProductIntegrity` recomputes canonical product validity, full request coverage, exact lineage, JSON canonicality where applicable, current review bindings, signed worker execution groups, the product-effect digest, and final effect-evidence consistency. `ProduceProductEnvelope` binds the same final graph.

For each category, policy requirement is separate from observation and prevention. Observation records status, exact worker/run/phase scope, coverage, result, and evidence refs; prevention records a control and exact scope. Missing evidence defaults to `unknown`, partial no-event observation remains unknown outside its scope, and host artifact persistence is separately classified and excluded from worker-effect assurance. An observed policy violation blocks positive admission. Unknown effects may complete only with the explicit terminal limitation. Bounded no-violation evidence never claims full filesystem or process confinement.

CompletionGate v2 rejects stale, wrong-run, wrong-state, wrong-agent, superseded, corrupt, mismatched, or violating evidence. Produce accepts only the current V2 draft, product, receipts, integrity record, and envelope. All-V1 and mixed-version evidence bundles are refused. A host-sealed best partial in a negative terminal has not been admitted. Legacy literal `false` assertions are not converted into effect evidence; active V1 effect checkpoints are refused, not rewritten or resealed.

## Consequence boundary

All Produce worker phases, including routing-only correction, activate only the registration-owned `artifact_read` subset. Exact predecessor reads are mandatory and no other channel may substitute for a missing ref. This subset is not process or filesystem confinement; Produce returns semantic-core content for owner capture. Ordinary permitted work has no invented model-turn, phase-admission, tool-call, external-call, or total elapsed-work quota; actual operator limits still apply; calibrated renewable inactivity leases stop stalled workers, host operations use independent renewable inactivity leases, and routing-only repair remains separate, governed by actual operator policy and measured-error/inactivity controls. Those controls do not authorize external or filesystem mutation, code execution, tests, compilation, live retrieval, publication, deployment, or direct approval state. Policy is not evidence: without an admitted trace or exact prevention-control evidence, effect status remains unknown.

## Review truth and accepted versions

Before Vera, the host exposes `penny.produce-mechanical-checks.v1`, bound to the exact current request/alternatives/decision/draft/product. Existing native validators recompute canonicality, content/draft/source/lineage hashes, coverage-array and disposition invariants, JSON canonicality when applicable, and effect-graph shape. Vera independently reviews semantic compliance and source fidelity; mechanical PASS is not semantic approval, execution by Vera, or evidence of effect absence. Unknown effects remain allowable only with the existing explicit limitation.

Carren and Vera emit one immutable semantic-only `PRODUCE_REVIEW` V2 core: `schema_version:2`, `review_kind`, `confidence`, and the complete closed `review` judgment. No opaque refs, IDs, digests or metadata are model-authored; extra fields refuse. The active prompt exposes only its quality or validity branch. Registration binds `penny.produce-review-semantic-projection.v1`, the version-1 host projection for this V2 wire. After exact raw capture/readback and receipt signing, the host derives phase confidence and the COMPLETE review object without another model call. This narrow exception replaces the duplicate model-authored final SUMMARY only for these review phases. Original bytes, digest and signed source provenance remain intact; projection grants no new judgment or completion authority. The host binds the exact current product and, for Vera, mechanical evidence through the original assignment, immutable source metadata and signed invocation digest. Receipt minting, reuse, continuation and final admission reparse original bytes and recheck exact role/run/phase/attempt/output revision, native operands, context designation and custody. Host receipts retain exact report and execution-result linkage; the signed invocation transitively binds the exact mechanical-check ref. Arbitrary unbound V2 bytes or existing minted receipts are never a bypass.

Before dispatch checkpointing, the host persists `penny.produce-review-assignment.v1` after contextual-input enrichment. This immutable companion contains the exact task hash, native/context slots and refs, output metadata, run/state/agent/attempt/trust/model coordinates, and routing-repair binding when applicable. It is retained by exact ref in RunContext, never added to model operands. Historical verification uses these frozen fields rather than regenerating current prompt text, schema descriptions or slot names. An explicit ledger-driven output rebind preserves the saved assignment and freezes its new output coordinate. Missing or changed binding evidence refuses; recovery never fabricates it. Receipt minting and admission authenticate the reloaded original signature and any routed-repair signature as well as the signed invocation digest.

Review grammar: strict UTF-8, `PRODUCE_REVIEW:` at the beginning followed by exactly one closed JSON object, optionally followed by newline-separated `SUMMARY:` and one closed JSON object. Standard JSON whitespace (including multiline JSON and trailing whitespace) and object-key order are insignificant; arrays and every string/value retain their exact meaning and order. The whole wire is at most 262,144 bytes; preflight permits at most 16 JSON nesting levels and 4,096 values before the existing closed schema bounds apply. Duplicate decoded keys at any depth (including escaped aliases), invalid/unsafe/nonfinite numbers, incomplete JSON, BOM, NUL, prose, fences, multiple cores and trailing junk refuse. A present SUMMARY must independently parse and equal core confidence plus every review field. Contradictory, ambiguous or malformed present SUMMARY fails closed even if later routing correction is supplied; the previous malformed-footer salvage expectation is deliberately removed for reviews only. Author wires retain their existing canonical two-line grammar. No missing core, binding, evidence or judgment is reconstructed.

Vera `UNVERIFIABLE/verification_incomplete/none` ends `incomplete/met:false`, without an author-defect claim, product-repair loop, PASS receipt or positive admission. Evidenced FAIL still follows the existing typed repair routes and every revision repeats Carren then Vera.

Produce accepts only the V2 semantic review core. V1 reference-bearing cores and older prose wires are refused, even if their routing summary or model-copied refs match. The host still requires the frozen assignment, exact operands, and signed execution receipts. Mechanical checks and assignment companions remain V1; the quality and validity phase summary IDs also remain V1 because the judgment details are unchanged. The outer `PhaseResult` remains V2. This cutover does not rewrite retained bytes or requalify a historical terminal. Any terminal replay is governed by the engine’s separate replay contract, not by the review parser.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:START -->

## Worker contract names

Generated from the active registration. Each row names a worker phase, agent, result schema ID, and its top-level detail keys across all branches. These are not caller parameters or a template: the linked prompt and closed schema determine which keys apply together. `confidence` travels alongside the details. See [Invocation](../SKILL.md#invocation) for request and product ports.

- [`exploring_artifact_approaches`](../assets/prompts/ida-exploring_artifact_approaches.md) · ida · `penny.produce.approach-summary.v1` (version 1): `complete`.
- [`selecting_artifact_approach`](../assets/prompts/demetri-selecting_artifact_approach.md) · demetri · `penny.produce.approach-decision-summary.v1` (version 1): `complete`, `disposition`.
- [`materializing_artifact`](../assets/prompts/skribble-materializing_artifact.md) · skribble · `penny.produce.materialization-summary.v1` (version 1): `complete`.
- [`critiquing_artifact`](../assets/prompts/carren-critiquing_artifact.md) · carren · `penny.produce.quality-review-summary.v1` (version 1); host projection `penny.produce-review-semantic-projection.v1`: `evidence`, `findings`, `gap_kind`, `repair_owner`, `strategy_delta`, `verdict`.
- [`verifying_artifact`](../assets/prompts/vera-verifying_artifact.md) · vera · `penny.produce.validity-review-summary.v1` (version 1); host projection `penny.produce-review-semantic-projection.v1`: `evidence`, `findings`, `gap_kind`, `repair_owner`, `strategy_delta`, `verdict`.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:END -->
