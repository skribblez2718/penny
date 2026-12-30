# Security Verification

## Applies when

An authorized assessment or security claim requires evidence, experiment design, or interpretation.

## Security properties

- Verification demonstrates that assessed properties hold under the recorded conditions and observation limits.
- Evidence gaps are explicit rather than converted into ungrounded completion claims.

## Requirements

- Select adversarial tests, static/dynamic analysis, configuration inspection, dependency/supply-chain review, and operational checks from the assessed threats and properties.
- Test negative paths and boundary behavior; distinguish source review, experiment results, deployed inspection, and unverified assumption.
- Apply the [implementation completion and exception contract](../coding/security-invariants.md#requirements) when the claim qualifies a code change.
- Scope evidence to the [assigned stage and claim](evidence-principles.md#dependencies-and-composition). An observation qualifies only the recorded conditions and stage. Missing later qualification blocks that later claim, not independent earlier work.
- Challenge unsupported verification machinery and its cost under
  [proportionality](evidence-principles.md#proportionality-outcomes-before-mechanisms).
  Prior reviewer/model approval is neither independent evidence nor authority to waive a
  standard. Independent checks need not mean a new custom attestation mechanism.

## Coverage obligations

Start with the assessed assets, authority boundaries and business risks in the
[threat model](../governance/threat-model.md), then choose the evidence that could establish or
refute the affected properties. This is an adaptive investigation contract, not a
universal attack checklist or a required order of tools. Topic guides own the
controls; this guide owns the relationship between a claim, an observation and
its limits.

Maintain a task-sized invariant-to-evidence map. For each material property, name
the operation and boundary, relevant principal/object/state/route variants, expected
outcome, chosen comparison or inspection, actual evidence and remaining gap. Select
variants because they could change enforcement or interpretation, not to maximize
request counts. Explain excluded or inapplicable surfaces and unavailable accounts,
fixtures, source or environments. A gap in discovery and a gap in exercising a known
operation are different obligations.

Reprioritize when a new path, contradictory observation or state dependency changes
the threat model. Use evidence to deepen, replace or stop an uninformative method;
more repetitions of the same invalid case add no assurance. Do not invent universal
task, token, call or repair quotas. Follow actual operator limits and the
[bounded-work contract](evidence-principles.md#context-fit); return supported
partial results and the next needed input when the assignment cannot fit responsibly.
Elapsed effort and a completed scan are not measures of security coverage.

## Map operations, principals, states and routes

Detailed operation and route mapping moved to [Security verification coverage and observation](security-verification-coverage.md#map-operations-principals-states-and-routes).

## Establish observation coverage

See [Establish observation coverage](security-verification-coverage.md#establish-observation-coverage).

## Competing hypotheses and independent oracles

Detailed comparison guidance moved to [Security verification oracles and safe experiments](security-verification-oracles.md#competing-hypotheses-and-independent-oracles).

## Controlled, safe experiments

Detailed safety constraints moved to [Controlled, safe experiments](security-verification-oracles.md#controlled-safe-experiments). For executable assessment procedure fields, also apply the [assessment method](../testing/method/method.md), [manual procedure](../testing/method/manual-procedure.md), and [evidence-capture contract](../testing/evidence/evidence-capture.md); those pages do not replace this baseline.

## Complementary evidence methods

Detailed method-selection guidance moved to [Security verification methods and automation](security-verification-methods.md#complementary-evidence-methods).

## Automation preserves the experiment

Detailed automation-integrity guidance moved to [Automation preserves the experiment](security-verification-methods.md#automation-preserves-the-experiment).

## Evidence states and reporting

This section solely owns experiment-result states. Record exactly one canonical token per coverage obligation:

- `violation` — evidence demonstrates the stated property failure;
- `exercised-no-violation` — the decision was exercised and no violation was observed under the recorded conditions;
- `inconclusive` — the observation cannot discriminate material explanations;
- `blocked/not-run` — a prerequisite, authorization, fixture, observer, source, safety condition or resource was unavailable;
- `unknown-policy/reachability` — expected policy or reachability is not established;
- `not-applicable` — the obligation does not apply to the identified version, configuration or use, with a reason.

Copy tokens exactly; other pages may reference but not rename or redefine them. Keep discovery/reachability, approved exclusions or exceptions, and record lifecycle separate. Preserve baseline exception requirements. A request rejected before its prerequisite was met is not a completed negative test. A negative finding covers only the exercised identities, states, routes, representations, inputs and observation channels, with stated discovery limits. It is not a universal absence claim.

Use [classification and proof](../testing/method/classification-and-proof.md) to distinguish leads, abstract weaknesses, specific vulnerabilities and gadgets. **Needs human testing** is a separate review disposition with missing evidence, safe next check and required authority/fixture/observer; never add it to or substitute it for these result tokens. Incomplete evidence does not establish a true-positive vulnerability or automatically refute a claim.

Report findings with the property/policy, environment and source/artifact/configuration
identity, relevant versions, reproduction state and actual case evidence. Separate observed
signals, causal interpretation, independently demonstrated impact and plausible but untested
chains. Include the expected and actual outcomes, controls/oracle, confounders, failed or
unrun checks, residual risk, remediation ownership and a regression observation capable of
detecting the failure. Where behavior varies by backend or cannot be reproduced, preserve
that uncertainty rather than selecting only the successful run.

Judge disclosure by sensitivity, audience and supported downstream leverage, not trace
length or keyword count. A detailed error may add little impact; a small disclosure may
matter in a separately demonstrated chain. Research describes mechanisms; it is not proof
of target behavior. Historical prevalence, absent sampling details and companion resources
cannot establish a current application's verdict. Current primary documentation can settle
a protocol question without proving historical transcription fidelity or deployment
conformance. Make the next discriminating check and any authorization needed explicit.

## Failure modes

- Using a scanner, checklist, or unit-test count as proof of all security properties.
- Claiming an unrun production/deployment check passed.
- Treating an unapproved exception as a verification result.

## Verification

- Maintain an invariant-to-evidence map for the change and run the selected checks.
- Review failures, limitations, environment-dependent gaps, and residual risk before declaring completion.
- Verify baseline validity, oracle independence, actual operation coverage and automation integrity before interpreting results.
- Retain stage-specific blockers and distinguish documentary, source, fixture, integration and deployment evidence.

## Related guidance

- [Security invariants](../coding/security-invariants.md) defines completion states.
- [Threat modeling](../governance/threat-model.md) identifies what to test; every topic guide provides subject-specific evidence.

## References and attribution

Reference-specific attribution and applicability notes moved with the detailed method guidance to [Security verification methods and automation](security-verification-methods.md#references-and-attribution).
