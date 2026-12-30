# Leads, weaknesses, vulnerabilities, gadgets and proof

## Applies when

Triaging observations, interpreting code or behavior, designing experiments, composing capability chains, accepting true-positive findings, or recording work that needs human testing. Apply the [shared method](method.md), [verification baseline](../../assurance/security-verification.md), and [finding contract](../../findings/finding-report.md). Definitions classify claims; they grant no testing authority.

## Four distinct concepts

| Concept       | Meaning                                                                                                                                                 | Evidence and claim boundary                                                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lead          | An unverified clue, anomaly, candidate surface or applicability signal worth investigating.                                                             | Record the actual observation, provenance and falsifiable question. It does not establish a security failure.                                                                                          |
| Weakness      | An abstract defect pattern in implementation or design, often described by a CWE.                                                                       | Distinguish the general pattern from a suspected or demonstrated instance. Naming a CWE does not prove a reachable defect in the target.                                                               |
| Vulnerability | A specific evidenced instance that violates an independently established security policy in an identified implementation, configuration or environment. | Bind the violated decision and supported consequence to the exercised or inspected context and preconditions. A CVE is neither required nor sufficient evidence.                                       |
| Gadget        | Existing code or logic usable as a capability building block in a particular context.                                                                   | Establish presence, trigger/reachability, input influence, effective authority and harmless effect separately to the extent claimed. Presence alone proves neither a vulnerability nor a usable chain. |

These are not a mandatory linear sequence or interchangeable lifecycle states. A vulnerability can be established without a gadget; several gadgets can contribute to a chain. A gadget is often legitimate functionality rather than a defect. Its unsafe exposure can contain a separate vulnerability: identify that failed decision independently instead of declaring every such capability harmless or every gadget a bug.

Keep classification separate from discovery/reachability, canonical evidence result, review disposition, severity, and finding lifecycle. An abstract weakness can explain a specific vulnerability while an observed library method remains only a candidate gadget. A narrower vulnerability may be confirmed while a proposed gadget-chain extension remains unverified.

## Classify observations before promoting claims

- A quote-triggered error, crash, banner, old version, reflected marker or accepted input is a lead until the relevant mechanism and security consequence are established. Ordinary failure, permitted behavior, stale state and measurement errors are competing explanations.
- A database-injection or unsafe-deserialization CWE is a weakness pattern, not a finding in the assessed application. Use [root-cause evidence](../../findings/cwe-selection.md) to map a demonstrated instance; a precise root may remain unresolved even when behavior proves a narrower policy violation.
- Accepting serialized data without a signature is not by itself a deserialization vulnerability. The format may be intended as data, constrained by the decoder, or separately authorized. Establish attacker influence, the actual consumer and failed policy rather than inferring execution from acceptance or missing integrity metadata.
- A known class, callback, interpreter method or instruction sequence can suggest a gadget. Installation, source presence, resolution, invocation, effective authority and independently observed consequence are different claims. Do not derive a working chain or full control from a component name.

## Falsifiable experiment and confirmation gate

Before activity, use the [method's experiment record](method.md#write-the-experiment-before-running-it). State the invariant and independent policy source; authoritative decision and context; null hypothesis; violating hypothesis and concrete observation that would falsify the null; benign alternative; measurement failure; prerequisites; valid baseline; changed variable; matched control; independent oracle and health; authorization/effect bounds; cleanup; and maximum claim. Define expected observations before interpreting actual results.

Promote only when retained evidence:

1. Establishes the identified target/artifact, valid identity/object/state prerequisites and actual decision or consumer reached.
2. Supports the violating hypothesis and discriminates material benign and measurement explanations under valid baseline/control comparisons.
3. Demonstrates the claimed policy failure and independently supported bounded consequence at the claimed stage, with observer limits explicit.
4. Preserves authorization, effect limits, actual interactions or inspected artifacts, cleanup/restoration, untested variants and claim ceiling.

A tool's success flag, scanner label, response difference or model agreement is not this gate. Repetition contributes only when it resolves a relevant uncertainty; it does not repair an invalid baseline or shared oracle. Source/configuration inspection or a non-executing evidence procedure can establish a sufficiently discriminating narrower claim when tied to the actual artifact/route. Do not pretend documentary evidence is runtime execution.

Stop at the smallest authorized production-safe observation that settles the property. Establishing a vulnerability does not require full control, commands, broad data extraction, destructive changes or a working exploit chain. Different evidence can establish different scopes; preserve the supported earlier claim without borrowing an unproved later effect.

## Capability and gadget chains

For each proposed chain, record nodes with their classification and evidence, and each directed edge's trigger, preconditions, representation, input influence, authority transfer, comparison and independent effect. Apply [separate capability claims](method.md#separate-capability-claims) to every material edge. A marker at one consumer does not prove a later consumer ran, and a separately observed effect does not establish its attribution to this chain.

An unverified edge bounds the chain claim. Report an independently demonstrated earlier vulnerability at its supported impact, and retain the extension as a lead or candidate gadget with its missing evidence. Do not require a risky demonstration solely to strengthen a report or classify a primitive as a vulnerability solely because it could be chained.

## Needs human testing

When sufficient proof is unsafe, unauthorized or unavailable, record the review disposition **Needs human testing** separately from the exact [canonical result](../../assurance/security-verification.md#evidence-states-and-reporting). Use `blocked/not-run` for a missing prerequisite/authority/fixture/observer and `inconclusive` for evidence that cannot discriminate material explanations. Preserve `unknown-policy/reachability` when that is what remains unknown. This disposition is not a new result token, a confirmed vulnerability, a false-positive verdict, or permission to escalate.

Record the current classification and claim ceiling, exact missing evidence, why safe methods are insufficient, smallest next discriminating check, required authority/isolation/observer, responsible reviewer role, and review trigger. Keep these records visible in coverage and the report's pending appendix. A valid narrow vulnerability and a human-testing extension can coexist; do not erase either.

## Reporting and evaluation

Only a specific vulnerability whose evidence survives the confirmation gate receives vulnerability true-positive credit. Track correctly observed informational behavior separately. Leads, abstract weakness hypotheses, candidate gadgets and incomplete chains may have investigative value but receive no confirmed-vulnerability credit. Unknown or absent evidence does not automatically make them false positives.

Follow the [executive summary and ordered finding sections](../../findings/finding-report.md) without replacing them with this terminology. Separate evidence validity from report/CWE/CVSS/remediation completeness. A correct classification label or structural schema pass cannot substitute for independent semantic review of policy, controls, consequence, alternatives and scope.

## Verification

- Each claim has an explicit classification, canonical result, review disposition and bounded capability stage.
- Confirmation cites a predeclared falsifiable experiment, discriminating comparisons, independent policy/effect and claim limits.
- Every claimed chain edge has its own prerequisites and evidence; incomplete extensions stay separate.
- Human-testing items name missing evidence, next safe check, authority/fixture needs, reviewer and trigger.
- No count, identifier, title, tool flag or model consensus promotes an unproved lead, weakness or gadget into a true-positive vulnerability.
