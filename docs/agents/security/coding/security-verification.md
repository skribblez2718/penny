# Security Verification for Implementation Changes

## Applies when

A task changes a trust boundary or security-sensitive implementation and requires change-specific qualification.

## Security properties

- Verification demonstrates that affected invariants hold in the relevant component, integration, regression and deployment context.
- Evidence gaps are explicit rather than converted into ungrounded completion claims.

## Requirements

- Derive an invariant-to-evidence map from the changed implementation and the [threat model](../governance/threat-model.md).
- Select adversarial tests, static or dynamic analysis, configuration inspection, dependency or supply-chain review, and operational checks from the changed threats and invariants.
- Test negative paths and boundary behavior; distinguish source review, component evidence, integration evidence, deployment inspection and unverified assumption.
- Apply the [baseline completion and exception contract](security-invariants.md#requirements) to every affected invariant.
- Scope qualification to the [assigned stage and claim](../assurance/evidence-principles.md#dependencies-and-composition): component tests do not qualify application integration, nor does integration alone qualify deployment. Missing later qualification blocks that claim, not independent earlier work.
- Use the generic [security verification contract](../assurance/security-verification.md) for coverage obligations, evidence states, safe experiments, methods, oracles, automation integrity and claim limits. Do not redefine those contracts here.
- Challenge unsupported verification machinery and its cost under [proportionality](../assurance/evidence-principles.md#proportionality-outcomes-before-mechanisms). Prior reviewer or model approval is neither independent evidence nor authority to waive a standard.

## Implementation qualification

For each affected invariant, record the changed component and boundary, expected outcome, selected component and integration checks, regression observation, deployment relevance, actual evidence and remaining gap. Keep implementation exceptions and approvals with the completion state owned by [Security invariants](security-invariants.md).

A passing component check establishes only that component under the exercised conditions. Qualify cross-component behavior at the integration boundary and deployed controls in the applicable environment. Preserve blockers by stage rather than treating an earlier pass as evidence for an unrun later stage.

## Verification

- Confirm every changed security invariant has proportionate implementation and regression evidence.
- Run affected integration and deployment checks when those stages are part of the completion claim.
- Record approved exceptions and unresolved gaps without weakening the generic evidence-state definitions.
- Link completion evidence to the exact changed implementation, configuration and relevant environment.
