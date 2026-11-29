# Diagnose

`diagnose` is a source-defined, registered universal orchestration workflow. It is model-visible through native discovery and Penny's model-facing catalog; explicit `skill` invocation is routed through the sole executable playbook registry and its bound contract. Model visibility grants no authority to bypass host consequence boundaries.

```text
intake → Annie causal decomposition → Ida causal hypotheses
       → Demetri adjudication + optional non-executed check proposals
       → host canonical seal → Vera validity verification
       → Vera PASS + host validity receipt, integrity, and envelope
       → CompletionGate v2 admission → complete
```

Host seal rejection creates a readable `SealDiagnostic` for the exact rejected draft, including the final rejection. Seal corrections follow actual operator policy, with no invented finite allowance when unspecified. Each rejected draft gets its own exact diagnostic before another attempt or honest negative terminal; previous-epoch diagnostics are not current instructions. Old diagnostics never enter a new epoch. Seal corrections do not spend semantic review repair budget. An identical rejection on unchanged inputs in the same epoch stops incomplete, as does operator exhaustion. A rejected draft is not an admitted diagnosis.

## Frozen boundaries

- Analysis only: no test execution, probe execution, external retrieval, remediation, taskification, mutation, or approval.
- All four worker phases, including routing-only repair, expose only `artifact_read`. Use it to read exact assigned artifacts, continuing through `next_range` until complete. No other channel may replace a missing predecessor. Nonbinding context is not supplied evidence. This is a restriction on model-visible tools, not a process sandbox. Ordinary permitted work has no invented model-turn, phase-admission, tool-call, external-call, or total elapsed-work quota; actual operator limits still apply; calibrated renewable inactivity leases stop stalled workers, host operations use independent renewable inactivity leases, and routing-only repair remains separate, governed by actual operator policy and measured-error/inactivity controls, and neither grants external-acquisition, remediation, execution, or mutation authority.
- Annie decomposes causes; Ida forms competing hypotheses; Demetri ranks and adjudicates; the host seals; Vera verifies validity; the host alone mints receipts and admits completion.
- Vera sends specific, repairable upstream defects (`analysis_gap` and `evidence_gap`) through Annie, Ida, and Demetri. Draft-only defects (`diagnosis_product_gap`) return to Demetri. An unavailable observation is not itself a defect. Every revision is resealed and reverified.
- There is no Carren phase.
- The host derives canonical `Diagnosis` with exact request/decomposition/hypotheses/draft lineage and literal `tests_executed:false` and `remediation_started:false`.
- Pre-review native host checks are bound into the signed verifier task as canonical `HOST_MECHANICAL_CHECKS`; they establish mechanical validity, not semantic approval. The host checks the authored `tests_executed:false` and `remediation_started:false` literals; they are not evidence of effect absence. Post-review receipts/envelopes are not verifier prerequisites.
- Vera `UNVERIFIABLE/verification_incomplete/none` ends durably incomplete with findings and evidence limitations, no author repair or positive receipt. A valid inconclusive product remains eligible for PASS.
- Review routing repair preserves the complete original SUMMARY judgment and confidence. A missing judgment cannot acquire PASS. Exact upstream recurrence compares verified analysis bytes and structured feedback, including the repair strategy. Product-only recurrence still requires unchanged upstream bytes throughout the run. Either measured repeat may end `repair_stalled`; neither adds a cap or detects paraphrases.
- A current-product Vera PASS is necessary but not sufficient: deterministic integrity and envelope artifacts must bind the exact accepted execution evidence before completion.
- Valid `inconclusive` and `not_applicable` outcomes may complete. Missing exact material or exhausted repair is non-positive `incomplete`.

See `resources/reference.md` for the wire contract and `resources/flow.html` for the state-machine mirror.

New runs emit `penny.diagnosis.v2`; a sparse inconclusive result may name fewer than two plausible causes or omit a check if it explains why. Completed v1 results remain readable and replayable as history, not eligible as current-version workflow context. Before activation, drain in-progress ordinary workflows on the matching generation: the v2 Diagnose child output changes their shared registration binding. Old active checkpoints can be refused rather than silently upgraded.

## Flow diagram

`resources/flow.html` is the strict-JSON visual mirror of `DIAGNOSE_FLOW`.
Validate it with `tests/diagnose-flow.test.ts`, the shared drift test, and
`bun .pi/extensions/browser/scripts/validate-flow-html.ts --skill diagnose`.
Its notes document omitted uniform negative seams and out-of-band faults without
adding Carren, test-execution, or remediation routes.
