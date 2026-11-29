# Decide contract reference

## Request and analysis

`DecisionRequest` is closed and bounded: one question; 0–24 alternatives; 0–32 hard constraints, objectives, preferences, and uncertainties; and 0–64 evidence statements. IDs are unique across the request.

Annie maps all alternatives to the request and admitted evidence. The host persists an `EvidenceAdmission` bound to Annie's exact accepted routing result. Echo may be invoked only when that admission records one closed decision-sensitive evidence gap with a specific fact and permitted acquisition lead. If that exact fact/lead pair was already attempted, the new admission records the exact prior attempt in its upstream metadata and routes to Demetri on the existing basis. This does not resolve the missing fact. Changing only strategy prose is not a new lead; use a concrete new source, changed availability, or a materially different permitted method. The host compares declared fact/lead strings, not their inferred meanings. When compatible with caller constraints, Echo may acquire narrowly targeted read-only local or web evidence for that exact gap, must preserve source locators, and must report unresolved evidence honestly rather than broadening the question.

## Decision draft and semantic basis

Demetri returns bounded nonempty decision prose followed by exactly one `DECISION_CORE:<json>` footer and one SUMMARY. The closed core contains feasibility, recommendation, comparison dimensions, semantic bases, sensitivity, blocker/questions, applicability, outcome, and confidence.

Transport artifact IDs—including request, analysis, evidence packet, draft, seal feedback, reviewer reports, and receipts—are forbidden from `basis_ids_used` and `sensitivity[].basis_ids`. Exact admitted `GroundedSynthesis` and `EvidenceContext` artifact IDs may be semantic bases when their content is actually used. `EvidenceContext` remains contextual and is not native gathered evidence.

Every outcome except `not_applicable` requires at least two supplied alternatives and exactly one `feasibility` entry per alternative. `selected` chooses one feasible ID; `ranked` orders the complete feasible set. Both require sensitivity and, when more than one alternative is feasible, nonempty `comparison_dimension_ids`. `no_feasible_option` marks all alternatives infeasible and uses recommendation kind `none` with no IDs.

`unresolved` requires `has_blocking_unresolved: true`, nonempty `blocking_questions`, and recommendation kind `none` with no IDs. For every other outcome set `has_blocking_unresolved: false` and omit `blocking_questions`; do not send `[]`. `not_applicable` uses recommendation kind `none` and leaves feasibility, recommendation IDs, and comparison dimensions empty. Valid `unresolved` and `not_applicable` decisions may complete.

## Sealing and lineage

The host validates the draft and seals canonical `Decision` bytes with the exact rationale, canonical request and digest, exact request/draft/import lineage, and `execution_started:false`. A model-correctable seal defect may return to the author under actual operator policy in the current same-run product epoch; each rejection gets a separate exact draft-addressed version-1 diagnostic operation, not a run-global feedback revision. Every reviewer-driven revision also returns through sealing.

Seal corrections follow actual operator policy, with no invented finite allowance when unspecified. Each rejected draft gets its own exact diagnostic before another attempt or honest negative terminal; previous-epoch diagnostics are not current instructions. If another correction would otherwise be allowed, a new draft with the same rejected bytes, verified inputs, and failure as the previous attempt in the same sealing epoch stops with `incomplete` / `seal_repair_stalled`. The host persists an exact `SealDiagnostic` for every rejected draft, including the final rejection on a stall or actual policy exhaustion. Only same-run feedback after the last checkpoint-selected sealed product enters the next corrective author invocation. A reviewer-driven replacement starts a new epoch; its product must again pass Vera then Carren with fresh receipts. On a seal stall or exhaustion, `seal_diagnostics` names the final diagnostic and rejected draft separately from semantic `repair_diagnostics`. On a stall, only a prior sealed decision, if present, is returned as a best partial; it is not an approved replacement. On exhaustion, the output ref identifies the **rejected draft**, not an accepted product. Historical seal-feedback artifacts remain readable but never grant new corrections.

## Review receipts

Vera reviews validity and returns PASS, one closed repair gap, or UNVERIFIABLE as described below. The host mints `ReviewReceipt(review_kind=validity)` only when Vera PASS is bound to the exact latest product and exact admitted upstream graph. Carren receives that receipt and reviews quality. Carren APPROVE is the only completion approval; minor notes may accompany APPROVE, and NEEDS_REVISION must have at least one major or critical finding. A schema-invalid critique cannot become approval through routing correction. The host then mints `ReviewReceipt(review_kind=quality)` linked to the validity receipt.

Receipts are deterministic, host-derived, product- and upstream-bound, and tied to the corresponding signed execution result. A revision makes old receipts stale.

## Product envelope

After both current receipts, the host validates canonical decision bytes, exact lineage, signed worker evidence, and no-execution truth. It persists `DecisionProductIntegrity` and then `DecisionProductEnvelope`, binding:

- request, analysis, host evidence admission, optional admitted evidence, and imported inputs;
- draft and sealed decision;
- Vera and Carren reports;
- validity and quality receipts;
- integrity evidence and signed execution receipt IDs.

The completion predicate re-reads and validates this exact graph. Exhausted or stalled work is `incomplete` with the exact typed reason; cancellation is `cancelled`. Missing exact material is typed `incomplete`, with no internal clarification state. Engine faults remain out-of-band `error` results rather than Decide states.

## Consequence boundary

Annie, Demetri, Vera, and Carren inherit their catalog YAML tools. Echo uses a fixed registered subset of its YAML tools that omits the documentation reader. Availability is not permission or OS/process sandboxing. `artifact_read` is mandatory for every needed exact workflow predecessor and no other channel may substitute for a missing ref. Other YAML tools may be used only when materially relevant, permitted by caller/task, and within the phase consequence boundary; only the host-admitted Echo gap permits targeted local/web evidence acquisition. Ordinary permitted work has no invented model-turn, phase-admission, tool-call, external-call, or total elapsed-work quota; actual operator limits still apply; calibrated renewable inactivity leases stop stalled workers, host operations use independent renewable inactivity leases, and routing-only repair remains separate, governed by actual operator policy and measured-error/inactivity controls. No component executes, taskifies, performs external mutation, changes executable registration or model discovery.

## Verification uncertainty and repair progress

Vera's closed negative verification outcome is `UNVERIFIABLE/verification_incomplete/none`, with nonempty `findings` and `evidence` describing the limitations. `strategy_delta` remains required but does not authorize author repair. The terminal exposes `verification_findings`, `evidence_limitations`, exact `feedback_report_refs`, and a best partial. It is durable incomplete, not a positive receipt/admission, and never advances to Carren. Valid unresolved products still follow ordinary validity and quality review.

Both Vera and Carren opt into `routing_repair_policy:preserve_source_summary_v1`. The complete final SUMMARY is already structured judgment: routing correction preserves every detail and confidence exactly, including ordered arrays. Absent, malformed or schema-invalid original judgment refuses rather than becoming a new review verdict. Review prose is not mined for substitute judgment; no extra core/footer is introduced.

The verifier task alone carries canonical `HOST_MECHANICAL_CHECKS` after exact-ref/digest, native request/draft/product schema, coverage, admitted-evidence binding and lineage validators succeed. It contains schema version 1, exact `product_ref`, `source_refs`, named successful `checks`, the domain-specific draft digest, and scope `host_mechanical_only_not_semantic_or_effect_absence`. The digest is SHA-256 of canonical parsed DecisionDraft JSON, not complete Demetri output bytes. The ordinary signed task hash binds this statement without a new receipt kind. Recovery recomputes it against selected exact operands and requires exactly one complete matching evidence line in the frozen task, wherever contextual enrichment places it. Missing, altered or duplicate evidence refuses without rewriting the task; validator failure is `host_mechanical_validation_failed`, never author repair. Later integrity/envelope artifacts cannot be demanded as missing pre-review author evidence.

The registration's paired `exact_fingerprint_v1` methods hash the parsed semantic draft, current analysis/orientation and gathered evidence, admission classification and evidence requirement, current Vera review for Carren, and failed structured details. The host rechecks exact refs, bytes, digests and accepted execution bindings. Upstream report prose, confidence and semantic SUMMARY details are retained; `strategy_delta`, the acquisition lead, transport identities, revisions, receipt fields and historical feedback are excluded. When a review has exactly one finding and binds an optional `blocking_check` to a supplied request ID, the measurement substitutes that exact structured check for free-form finding wording, retaining severity and evidence. Otherwise the full failed checks are compared. No semantic matching is used. Request, imported and contextual inputs are frozen. Unavailable or unparseable measurement returns `null`, not a recurrence claim. The shared engine stores phase-scoped recurrence evidence atomically with accepted results. Identical measured content after repair, even A/B/A or a replacement ref with unchanged content, returns `repair_stalled` without another author dispatch or reviewer repair charge. Changed upstream analysis/evidence may continue despite an unchanged draft and findings. Best partials and current reports survive restart. Changed measurements do not prove semantic improvement; no prose-equivalence heuristic, wall-clock cutoff or finite repair default is added.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:START -->

## Worker contract names

Generated from the active registration. Each row names a worker phase, agent, result schema ID, and its top-level detail keys across all branches. These are not caller parameters or a template: the linked prompt and closed schema determine which keys apply together. `confidence` travels alongside the details. See [Invocation](../SKILL.md#invocation) for request and product ports.

- [`analyzing_decision`](../assets/prompts/annie-analyzing_decision.md) · annie · `penny.decide.analysis-summary.v2` (version 1): `acquisition`, `analysis_complete`, `findings`, `gap_kind`, `repair_owner`, `strategy_delta`.
- [`gathering_decision_evidence`](../assets/prompts/echo-gathering_decision_evidence.md) · echo · `penny.decide.evidence-summary.v1` (version 1): `evidence_complete`, `findings`, `unresolved`.
- [`deciding`](../assets/prompts/demetri-deciding.md) · demetri · `penny.decide.decision-summary.v2` (version 1): `complete`.
- [`verifying_decision`](../assets/prompts/vera-verifying_decision.md) · vera · `penny.decide.verification-summary.v2` (version 1): `blocking_check`, `evidence`, `findings`, `gap_kind`, `repair_owner`, `strategy_delta`, `verdict`.
- [`critiquing_decision`](../assets/prompts/carren-critiquing_decision.md) · carren · `penny.decide.critique-summary.v2` (version 1): `blocking_check`, `evidence`, `findings`, `gap_kind`, `repair_owner`, `strategy_delta`, `verdict`.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:END -->
