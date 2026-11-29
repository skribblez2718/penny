# Diagnose contract reference

## Canonical request

`DiagnosisRequest` is closed and bounded. It contains one problem statement, one or more symptoms, supplied observations with optional source labels, environment facts, hard constraints, non-goals, known uncertainties, and the closed object `permitted_test_boundary: { mode: "proposal_only" | "none" }`.

Diagnose has no binding artifact input ports. Optional exact nonbinding context cannot supply or replace native evidence or grant authority. Workers neither acquire evidence nor execute checks.

## Draft and semantic core

Demetri emits exactly two adjacent lines: `DIAGNOSIS_CORE:<single-line-json>` and a compact SUMMARY. The host enforces strict UTF-8, byte bounds, no BOM/NUL/CR, exact framing, and a closed `DiagnosisDraft` v2 for new runs.

The draft contains:

- disposition `supported`, `inconclusive`, or `not_applicable`;
- a complete uniquely ranked hypothesis set with status `supported`, `plausible`, or `ruled_out`;
- exact zero-based request observation, environment-fact, and hard-constraint indexes;
- at most one named primary supported cause;
- reasoning, explicit uncertainty (blocking for inconclusive; potentially residual and non-blocking for supported), proposed non-executed discriminating checks, exact request coverage, and confidence;
- literal `tests_executed:false` and `remediation_started:false`.

Supported and ruled-out statuses require corresponding supplied evidence. Index lists are ascending, unique, in range, and non-overlapping per hypothesis. `permitted_test_boundary.mode === "none"` forbids checks. An inconclusive v2 assessment has no primary or supported cause and names the blocking uncertainty. It retains all real alternatives. With fewer than two plausible causes, `hypothesis_limit_reason` must explain the limit; otherwise it is `null`. If `permitted_test_boundary.mode === "proposal_only"` but no useful check can be proposed, `check_limit_reason` explains why; otherwise it is `null`. Vera checks whether those reasons are justified, not just present. Both fields are `null` for other dispositions. A supported assessment requires exactly one named supported primary cause and no uncertainty that prevents selecting it; non-blocking residual uncertainty remains explicit. A `not_applicable` assessment requires empty hypotheses and checks, no primary cause, and `null` for both `hypothesis_limit_reason` and `check_limit_reason`.

## Host sealing and lineage

A host `SealDiagnostic` is selected only for the current product epoch and binds the rejected draft, predecessor diagnostic (if any), and actual operator correction policy. Every rejection persists an exact diagnostic before another attempt or incomplete terminal. Within the same epoch, identical draft bytes plus the same verified request and analysis bytes and same rejection stop incomplete. Changed drafts or changed bases can be repaired; an actual operator limit takes precedence. No finite allowance is inferred when unspecified. A successfully sealed replacement receives fresh reviews in this skill’s native order; historical reports remain regression context, not approvals. Legacy feedback remains historical evidence, not a new correction allowance.

The host transforms a valid draft into canonical `Diagnosis`. The semantic core binds the canonical request and digest plus exact source refs and content digests for:

1. admitted request;
2. Annie causal decomposition;
3. Ida competing hypotheses;
4. Demetri draft.

A derived lineage digest covers that closed source lineage. Request and worker artifact IDs are transport lineage, not independent evidence.

## Verification and repair

Vera verifies validity against the exact current graph. A missing observation nobody was supplied is not itself a defect: a valid inconclusive result can PASS. An upstream defect must name what was missed or misread in the supplied basis, or the specific faulty inference, and a concrete correction. Closed engine-owned repair routes are:

- `analysis_gap` or `evidence_gap` → Annie → Ida → Demetri;
- `diagnosis_product_gap` → Demetri.

Every revision returns through host sealing and Vera. There is no Carren phase and no quality-approval receipt.

Before review, the host re-runs native canonical-byte/digest, draft, exact lineage and custody validators. Only then does it append canonical `HOST_MECHANICAL_CHECKS:{schema_version:1,product_ref,source_refs,checks,scope:'host_mechanical_only_not_semantic_or_effect_absence'}` to the verifier task. The host checks the authored `tests_executed:false` and `remediation_started:false` literals; they are not evidence of effect absence. The signed assignment task hash binds this evidence; no extra storage or model-computed hashes are involved. Host validator failure ends incomplete without an author loop. Recovery verifies and retains the frozen task.

`UNVERIFIABLE/verification_incomplete/none` records missing verification support, findings and evidence limitations, and ends durably incomplete without author repair, positive validity receipt or admission. It differs from a valid inconclusive diagnosis.

Review routing opts into `preserve_source_summary_v1`: the complete original SUMMARY is the closed judgment, and correction cannot invent a missing judgment or change any detail or confidence. There is no new review core wire. Unpreservable originals end incomplete before correction dispatch.

Registration opts into `exact_fingerprint_v1`. For `diagnosis_product_gap`, the host fingerprints the validated canonical request, parsed authored draft and failed structured details, excluding `strategy_delta`, lineage, revisions and framing SUMMARY. Opaque hypothesis/check IDs are normalized to hypothesis positions while preserving their references. This measurement is available only while all selected same-run Annie decompositions and Ida hypotheses are host-verified byte-identical within each phase: the unstructured prose has no safe semantic projection separating substance from embedded transport metadata. A new ref with identical bytes does not create progress. Any upstream byte change disables product-gap measurement for the run so an old fingerprint cannot falsely stall a changed basis. For `analysis_gap` and `evidence_gap`, the fingerprint includes the verified current Annie and Ida byte digests, the canonical request, normalized candidate, and all structured failure details including `strategy_delta`. A changed upstream artifact ID alone is not a change. This detects exact recurrence, not paraphrases. Measurable exact recurrence after repair ends `repair_stalled` with current reports and best product retained. Neither `null` nor changed content proves improvement; no prose classifier or time/count cap is added.

## Validity, integrity, and completion

After a current-subject Vera PASS, the host mints deterministic `DiagnosisValidityReceipt` bound to the signed execution result. It then validates canonical bytes, exact lineage, request coverage, accepted worker execution groups, and no-action flags into `DiagnosisProductIntegrity`, followed by `DiagnosisProductEnvelope`. The host persists all three before entering `admitting_diagnosis`.

CompletionGate v2 re-reads the exact terminal graph and rejects stale, wrong-run, wrong-phase, wrong-producer, superseded, corrupt, or mismatched evidence. `complete/met:true` means the assessment is valid and finished, not necessarily that a cause was supported. Valid inconclusive and not-applicable outcomes may complete.

## Version compatibility

New draft and product identities are `penny.diagnosis-draft.v2` and `penny.diagnosis.v2`. The request, review report, and host receipt formats are unchanged. Historical v1 products retain their original validation rules and can be replayed under their recorded gate; a v1 product is not admitted as current v2 context. Current v2 output has an exact semantic validator and typed composition identity. Drain older active ordinary workflows before switching builds: all generic-child parents bind the Diagnose output version in their registrations.

## Consequence boundary

All four worker phases, including routing-only repair, register the strict YAML subset `['artifact_read']`. Read only exact assigned artifacts, following `next_range` until complete; no other channel may substitute for a missing ref. Nonbinding context is not supplied evidence. This selects model-visible tools; it does not sandbox the process or turn artifact IDs into grants. Ordinary permitted work has no invented model-turn, phase-admission, tool-call, external-call, or total elapsed-work quota; actual operator limits still apply; calibrated renewable inactivity leases stop stalled workers, host operations use independent renewable inactivity leases, and routing-only repair remains separate, governed by actual operator policy and measured-error/inactivity controls. Those controls do not authorize tests or probes, remediation, external retrieval, mutation, taskification, approval, executable registration or model discovery.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:START -->

## Worker contract names

Generated from the active registration. Each row names a worker phase, agent, result schema ID, and its top-level detail keys across all branches. These are not caller parameters or a template: the linked prompt and closed schema determine which keys apply together. `confidence` travels alongside the details. See [Invocation](../SKILL.md#invocation) for request and product ports.

- [`decomposing_causes`](../assets/prompts/annie-decomposing_causes.md) · annie · `penny.diagnose.causal-decomposition-summary.v1` (version 1): `complete`.
- [`generating_hypotheses`](../assets/prompts/ida-generating_hypotheses.md) · ida · `penny.diagnose.competing-hypotheses-summary.v1` (version 1): `complete`.
- [`adjudicating_diagnosis`](../assets/prompts/demetri-adjudicating_diagnosis.md) · demetri · `penny.diagnose.adjudication-summary.v1` (version 1): `complete`.
- [`verifying_diagnosis`](../assets/prompts/vera-verifying_diagnosis.md) · vera · `penny.diagnose.verification-summary.v1` (version 1): `evidence`, `findings`, `gap_kind`, `repair_owner`, `strategy_delta`, `verdict`.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:END -->
