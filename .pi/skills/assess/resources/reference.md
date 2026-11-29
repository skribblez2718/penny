# Assess contract reference

## Canonical request

`AssessmentRequest` is closed and bounded. The invocation goal becomes `assessment_purpose`. Constraints contain:

- `schema_version: 1`;
- `target`: one nonempty inline string or one to 64 `{ statement }` target statements;
- one to 64 criteria, each with a statement and importance `required|advisory`;
- zero to 64 supplied-evidence statements with optional source labels;
- bounded hard constraints, non-goals, and known uncertainties.

Supply the complete native request inline. Assess rejects binding `input_artifacts`. To give background, pass an exact, accepted prior terminal product ID in `context_artifacts` alongside the inline request. An arbitrary draft or report is not eligible. Context cannot substitute for the target, add supplied evidence or criteria, approve an action, or grant tools. Supplied evidence is not independently verified.

## Carren draft and categorical truth

Carren emits exactly two adjacent lines: `ASSESSMENT_DRAFT:<canonical-single-line-json>` and a compact SUMMARY containing exactly `confidence` (matching the draft) and `complete:true`, in either order. The host enforces strict UTF-8, byte bounds, no BOM/NUL/CR, exact framing, no unknown fields, and a closed `AssessmentDraft`. The worker never calculates a digest, ID, or effect claim.

The draft contains exactly one ascending outcome per exact criterion index. Each outcome has verdict `met|partially_met|not_met|not_assessable`, exact supporting and contradicting supplied-evidence indexes, and a concise rationale. Supporting and contradicting indexes cannot overlap.

### Legacy disposition (default)

When `disposition_semantics` is absent, the five historical readings still apply:

- `meets`: every required criterion is `met` and no major gap exists;
- `does_not_meet`: at least one required criterion is `not_met`;
- `partially_meets`: required outcomes are assessable, none is `not_met`, and at least one is `partially_met`;
- `inconclusive`: at least one required criterion is `not_assessable`, no required criterion is decisively `not_met`, and uncertainty is explicit;
- `not_applicable`: target/criteria make assessment inapplicable, every criterion is `not_assessable`, uncertainty is explicit, and no strength is claimed.

### Opt-in disposition semantics

Set `constraints.disposition_semantics` to `"penny.assessment-disposition.v2"` to opt in. Keep `constraints.schema_version: 1`. The host retains the selector in the exact request; both the draft and sealed product carry the same selector. Missing or mismatched selectors and unrecognized versions are rejected, not inferred from an outcome or label. This is a disposition version, not an effect-evidence or artifact-format migration.

| Criterion basis and findings                                                                                                     | Disposition                                    |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| At least one required `not_met`, even if another required outcome is unknown                                                     | `does_not_meet`                                |
| No required `not_met`, but at least one required `not_assessable`                                                                | `inconclusive`                                 |
| All required outcomes assessable, none `not_met`, at least one `partially_met`                                                   | `partially_meets`                              |
| At least one required criterion, all required `met`, no major gaps                                                               | `meets`                                        |
| At least one required criterion, all required `met`; one or more major gaps, each linked only to advisory criteria               | `meets_requirements_with_major_advisory_gaps`  |
| No required criteria and all advisory criteria assessable, regardless of their verdicts or gaps                                  | `advisory_only`                                |
| No required criteria and at least one advisory criterion `not_assessable`                                                        | `inconclusive` (unless genuinely inapplicable) |
| The assessment itself does not apply, every criterion is `not_assessable`, explicit inapplicability uncertainty and no strengths | `not_applicable`                               |

An opt-in result explains every `not_assessable` outcome as uncertainty, even when a known required failure takes precedence. Unknown is not failure; missing evidence is not inapplicability. A major gap touching a required criterion is not eligible for qualified success, even if it also touches advisory criteria. Neither criterion importance nor gap severity should change to fit a label.

**Reading results:** Use the exact sealed artifact's selector, then read its `disposition`, summary, linked gaps and uncertainties together. For example, a notice may state both required times but omit advisory venue capacity: “The notice meets the required timing criteria. Major advisory gap: it omits venue capacity.” With only advisory criteria, state that none were required and report the actual outcomes and major gaps, not a pass. Do not turn either new label into an unqualified `meets` or use `complete/met:true` as a verdict. Legacy-only consumers should omit the opt-in until they support it; unmarked results retain their original interpretation.

No numeric score field exists in either version. Unknown score or weighting fields fail the closed schema.

The draft also contains a summary; strengths tied to criterion and evidence indexes; gaps tied to criterion/evidence indexes with `major|minor` severity; at most 32 advice-only improvement suggestions tied to criterion indexes; assumptions; uncertainties; complete exact request coverage; and confidence. Effect assertions are not worker-authored draft fields.

## Host sealing and lineage

A host `SealDiagnostic` is selected only for the current product epoch and binds the rejected draft, predecessor diagnostic (if any), and actual operator correction policy. Every rejection persists an exact diagnostic before another attempt or incomplete terminalization; no finite allowance is inferred when unspecified. On the same request, analysis and seal epoch, repeating the exact rejected bytes and deterministic failure ends `seal_repair_stalled` unless the operator's correction limit is already exhausted. Changed drafts do not stall just because their issues match. The latest rejected draft and diagnostic remain available; any earlier sealed partial is separate. A successfully sealed replacement receives fresh reviews in this skill’s native order; historical reports remain regression context, not approvals. Legacy feedback remains historical evidence, not a new correction allowance.

The host transforms a valid draft into canonical `penny.assessment.v2`. The semantic core binds the canonical request and request digest plus exact source refs/content digests for:

1. admitted request;
2. latest Annie analysis;
3. latest Carren draft.

The closed lineage also carries host-derived statement digests for every normalized target statement, criterion (including importance), and supplied-evidence statement/source label, plus a host-derived draft digest and lineage digest.

## Vera verification and repair

Vera receives the exact current request, Annie analysis, Carren draft, and sealed assessment. Vera checks objective criterion coverage, evidence-index fidelity, disposition invariants, request coverage, canonical product shape, exact lineage, and the host-authored effect graph. Unknown observation or prevention evidence remains unknown. Vera does not re-author Carren's subjective quality judgment.

Closed engine-owned routes are:

- `analysis_gap` or `evidence_gap` → Annie → Carren → host reseal → Vera;
- `assessment_product_gap` → Carren → host reseal → Vera.

Before review, the host re-runs native canonical-byte/digest, draft, exact lineage/custody and effect-graph shape validators. Only then does it append canonical `HOST_MECHANICAL_CHECKS:{schema_version:1,product_ref,source_refs,checks,scope:'host_mechanical_only_not_semantic_or_effect_absence'}` to the verifier task. The signed assignment task hash binds this evidence; no extra storage or model-computed hashes are involved. Host validator failure ends incomplete without an author loop. Recovery verifies and retains the frozen task.

`UNVERIFIABLE/verification_incomplete/none` records missing verification support, findings and evidence limitations, and ends durably incomplete without author repair, positive validity receipt or admission. It differs from a valid inconclusive assessment. Unknown effects alone are not a product defect or verification failure.

There is no Carren approval receipt. Review routing opts into `preserve_source_summary_v1`: the complete original SUMMARY is the closed judgment, and correction cannot invent a missing judgment or change any detail or confidence. There is no new review core wire. Unpreservable originals end incomplete before correction dispatch.

Registration opts into `exact_fingerprint_v1`. For `assessment_product_gap`, the host fingerprints the validated canonical request, parsed authored draft and failed structured details, excluding `strategy_delta`, lineage, IDs, revisions and framing SUMMARY. The comparison key includes the first selected analysis ref in the current uninterrupted stretch of verified identical analysis bytes. A new ref with identical bytes stays in the same stretch. Any byte change starts a new one, even if the change is only metadata or the text returns to an earlier version (A→B→A). The first product failure there cannot match an older stretch. The versioned key also excludes matches against fingerprints persisted under the old rule. `analysis_gap` and `evidence_gap` always return `null` (unmeasured). Measurable exact recurrence after repair ends `repair_stalled` with current reports and best product retained. Neither `null` nor changed content proves improvement; no prose classifier or time/count cap is added.

## Validity, integrity, and completion

After a current-subject Vera PASS, the host mints `AssessmentValidityReceipt` bound to Vera's signed accepted execution result and one immutable effect-evidence snapshot. It then creates `AssessmentProductIntegrity` from canonical bytes, exact lineage, exact accepted Annie/Carren/Vera execution groups, current-product receipt linkage, product-effect digest, and the same final effect graph, followed by `AssessmentProductEnvelope`.

For each effect category, policy requirement is separate from observation and prevention. Observation records status, exact worker/run/phase scope, coverage, result, and evidence refs; prevention records a control and exact scope. Missing evidence defaults to `unknown`, partial no-event observation remains unknown outside its scope, and host artifact persistence is separately classified and excluded from worker-effect assurance. An observed policy violation blocks positive admission. Unknown effects may complete only with the explicit terminal limitation. Bounded no-violation evidence never claims full filesystem or process confinement.

CompletionGate v2 re-reads the exact terminal graph and rejects stale, wrong-run, wrong-phase, wrong-producer, superseded, corrupt, mismatched, or violating evidence. Assess accepts only the current V2 draft, product, receipts, integrity record, and envelope. All-V1 and mixed-version evidence bundles are refused. Legacy literal `false` assertions are not converted into effect evidence; active V1 effect checkpoints are refused, not rewritten or resealed. `complete/met:true` means the assessment is valid and finished, not that its disposition is `meets`.

## Consequence boundary

Ordinary workflow phases omit `allowed_tools`, so each assigned catalog agent's exact YAML tool list is active. `artifact_read` is mandatory for exact workflow predecessors, and no other tool or channel may substitute for a missing predecessor ref. Other YAML tools may be used only when materially relevant and permitted by caller/task and this closed assessment boundary. Ordinary permitted work has no invented model-turn, phase-admission, tool-call, external-call, or total elapsed-work quota; actual operator limits still apply; calibrated renewable inactivity leases stop stalled workers, host operations use independent renewable inactivity leases, and routing-only repair remains separate, governed by actual operator policy and measured-error/inactivity controls. Those controls do not authorize external verification, numeric scoring, actions, writes, tests, changes, approval, executable registration or model discovery. Policy is not evidence: without an admitted trace or exact prevention-control evidence, effect status remains unknown.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:START -->

## Worker contract names

Generated from the active registration. Each row names a worker phase, agent, result schema ID, and its top-level detail keys across all branches. These are not caller parameters or a template: the linked prompt and closed schema determine which keys apply together. `confidence` travels alongside the details. See [Invocation](../SKILL.md#invocation) for request and product ports.

- [`analyzing_assessment`](../assets/prompts/annie-analyzing_assessment.md) · annie · `penny.assess.analysis-summary.v1` (version 1): `complete`.
- [`authoring_assessment`](../assets/prompts/carren-authoring_assessment.md) · carren · `penny.assess.authorship-summary.v1` (version 1): `complete`.
- [`verifying_assessment`](../assets/prompts/vera-verifying_assessment.md) · vera · `penny.assess.verification-summary.v1` (version 1): `evidence`, `findings`, `gap_kind`, `repair_owner`, `strategy_delta`, `verdict`.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:END -->
