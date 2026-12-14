# Native and host assessment evidence

## Decision and evidence

Use this domain when input reaches a memory-unsafe operation, native wrapper, device interface, or identity-dependent host consumer. Establish the actual path: an installed library, service banner, product name or implementation language is not reachability evidence.

Read the [shared method](../method/method.md) and [security verification baseline](../../assurance/security-verification.md). The [native index](AGENTS.md) routes by the decision under assessment. Memory validity, execution, host authority, kernel ownership and observation validity are separate questions even when one input connects them.

## Authorization and comparisons

These are reviewed assessment contracts, not executed tests, runtime coverage, or permission. Prefer authorized code, configuration, artifact and redacted-trace inspection. An active experiment needs an exact target, principal, synthetic data, destination, permitted effects, actual operator limits, stop condition and recovery owner. Crash-prone, kernel, device and availability-affecting work requires suitable isolation and explicit risk acceptance. Do not strengthen a production crash, run source examples, install persistence, intercept real credentials or alter a shared host to improve evidence.

For each proposed experiment, write the expected secure outcome, violation, benign explanation and measurement failure before execution. Establish a valid baseline and matched benign or denied counterpart; change one consequential condition and observe the authoritative operation independently. Record input representations, object identity, process instance, chronology, build, policy and cleanup. Combinations of individually valid operations can violate a shared invariant: include relevant interaction and partial-failure states rather than testing only isolated calls.

## Capability ladder

Keep reachability, input influence, invalid operation, bounded primitive, execution, effective authority and deployment impact separate. A crash is not proof of corruption; corruption is not arbitrary read/write; a usable write is not execution; execution is not a new privilege grant. A disabled boundary cannot be claimed escaped. Stop at the lowest sufficient authorized observation. See [exploitability](exploitability.md) for continuation and runtime mitigation evidence.

## Missing evidence and interpretation limits

These pages synthesize reusable decisions, not a public catalog of every source question. Build-, chapter- and question-specific qualifications still require independent adequacy review before applying a contract to a case. Missing prerequisites, null hypotheses, measurement alternatives, controls, cleanup or maximum claims are gaps, not defaults supplied by a nearby paragraph. A shared contract does not establish experimental equivalence or accept any historical design.

The packet has only the non-executing, documentation-level `MOD-NAT-01` disposition recorded in [module acceptance records](../../assurance/acceptance/module-acceptance-records.md). That disposition does not certify current platform truth, vendor patch applicability, exact-build semantics, source fidelity, expressive independence, a fixture, or runtime behavior. Resolve conflicting source claims using exact-build primary evidence; do not prefer the more convenient assertion. Negative results cover only the exercised conditions and observation channels. No target was tested in this drafting pass.

## Assessment and remediation

State the violated decision and bounded evidence first. Then route remediation to [input validation](../../coding/input-validation.md), [file handling](../../coding/file-handling.md), [authorization](../../coding/authorization.md), [untrusted execution](../../coding/untrusted-execution.md), [dependencies](../../coding/dependencies.md), [configuration](../../coding/configuration.md), [secrets](../../coding/secrets.md) or [logging and monitoring](../../coding/logging-monitoring.md). A defensive owner or a clean structural check cannot substitute for source, hypothesis, PoC, technical or integration review.
