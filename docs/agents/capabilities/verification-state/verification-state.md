# Verification — evidence-grounded TypeScript gates

## What

Verification is a playbook state plus engine-enforced result contract. A verifier reports a
closed verdict and captured evidence; the run cannot advance on missing, malformed, or empty
required evidence. Exhaustion records an honest negative/unresolved result rather than a
fabricated pass.

## Rules

1. Result schemas are state-specific and closed.
2. Evidence-required fields must be non-empty.
3. `PASS`/`FAIL` vocabularies are contractual, not inferred from prose.
4. A failure routes to the producer that can repair it.
5. Repairs follow actual operator policy and re-enter verification; an unspecified allowance is not a finite default.
6. Model diversity is supplementary; tests, tools, and sources remain the proof.
7. Human approval is separate from objective verification.

## Research example

The `validating` state requires `verdict`, `unsupported_claims`, and non-empty `evidence`;
`evidence_needed` may name researchable gaps. PASS advances to any required same-core critique and host rendering. A researchable gap returns to Echo and another grounding problem returns to Synthia; every changed core re-enters Vera. Actual policy exhaustion preserves best partials and unresolved claims as `incomplete/met:false`, never a fabricated verification pass.

## Completion admission

If a required state was never visited, the engine records `REQUIRED_STATE_NOT_VISITED`,
preserves the available artifacts and returns `incomplete` with `met: false`.
Human review cannot replace required lint, capability, preimage or revision
checks for publication or promotion. Child output cannot grant permission to
apply a change.

## Verification

- `apps/orchestration/src/contracts.ts`
- `apps/orchestration/src/engine.ts`
- `apps/orchestration/src/playbooks/research.ts`
- `apps/orchestration/tests/contracts.test.ts`
- `apps/orchestration/tests/research-parity.test.ts`
- [Completion admission](../../../../apps/orchestration/tests/completion-admission.test.ts) checks durable refusal and artifact preservation when visit evidence is missing.
