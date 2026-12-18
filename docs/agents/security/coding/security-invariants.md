# Security Invariants

## Applies when

Every code-affecting task: one that creates, modifies, reviews, diagnoses, or recommends executable code, tests, dependencies, schemas or migrations, build/deployment/infrastructure configuration, or data flows that affect executable behavior.

Read this baseline first. Use the Security routes (`docs/agents/security/coding/`) to select every specialist guide whose trigger matches an affected capability or trust boundary. In the flat catalog, look up this document’s backlinks and use the Security topic notes linking to **Applies when**. A specialist is not required merely because it appears there.

If a reader receives selected guides without repository access, include this baseline in the bundle.
The authoritative component may be a local owner, service, or server; these properties
do not require introducing a server into a local architecture.

## Security properties

1. **Authority:** protected subject, action, object, field, tenant, and administrative decisions are enforced at the authoritative execution boundary and default-deny. In client/server systems, enforcement remains server-side; client checks cannot grant authority.
2. **Interpreter separation:** untrusted bytes cannot become executable code, queries, commands, templates, paths, configuration, headers, URLs, or protocol structure without a safe boundary.
3. **Input and resource boundedness:** hostile/external input and shared-service work have finite representation, size, complexity, CPU, memory, storage, duration, concurrency, output, fan-out, and downstream-cost limits appropriate to the operation and trust boundary. Productive operator-local model work does not require invented finite step, call, phase-cycle or repair caps; honor actual operator policy and retain cancellation, progress/inactivity and measured-error controls. Input/output/schema/complexity and containment limits remain independent. Bounded, efficient design and worker safeguards do not imply a separate host-wide CPU quota; apply the [resource guidance](resource-limits.md) proportionately.
4. **Identity and state integrity:** identity and session state are verifiable by the authoritative component, scoped, revocable, and protected; sensitive mutations add origin, replay, and idempotency controls when applicable.
5. **Egress, client, and origin confinement:** caller-controlled data cannot grant arbitrary network access to an authoritative component; browser and offline state is untrusted; public and privileged surfaces have intentional reachability.
6. **Secret and supply-chain confinement:** secrets stay out of client artifacts, logs, errors, caches, untrusted workloads, and source control; dependencies and artifacts have reviewed identity, integrity, provenance, and vulnerability status appropriate to risk.
7. **Browser execution confinement:** dangerous browser sinks, framing, service-worker scope, and caching are intentionally constrained.
8. **Fail-closed recovery:** malformed, ambiguous, exceptional, partially parsed, or misconfigured behavior cannot silently gain privilege; security events support containment and recovery.
9. **Evidence-backed completion:** each affected invariant is satisfied with appropriate evidence, explicitly blocks the corresponding completion claim, or has an approved exception.

## Requirements

- Identify affected trust boundaries and capabilities before implementation: public routes, privileged surfaces, data classes, egress destinations, filesystem/compute capability, dependencies, service-worker scope, and security-header changes.
- Use task-triggered guides for the affected facets; the baseline does not replace their controls.
- Apply [proportionality](../../architecture/project-standards.md#proportionality-outcomes-before-mechanisms)
  to control selection. These properties are required outcomes, not a mandate for every
  mechanism named in a topic guide. Classify the actual data/code and capability boundary
  under [Untrusted Execution](untrusted-execution.md#classify-the-execution-surface) before
  deriving containment requirements; local or trusted labels do not waive affected invariants.
- An exception must name the invariant, rationale, residual risk, compensating control, verification gap, accountable owner, and removal condition. An agent cannot self-authorize it.
- Distinguish implementation from review/diagnosis/recommendation: implementations run suitable checks; reviews report available evidence and gaps; plans specify required controls and evidence without claiming they exist.

## Trace composed enforcement

Treat identity proof, request-to-session binding, and action/object policy as separate, connected claims. A component may enforce its local rule while consuming the wrong identity or stale state supplied by another component. For an apparent authorization failure, compare the verified actor, session association, intended policy and authoritative decision before attributing the root cause. Success at one boundary does not qualify the whole chain, and failure at one does not establish unrestricted compromise. [Threat modeling](../governance/threat-model.md) owns the composed assumptions and failure paths; [authentication](authentication.md), [session security](session-security.md), and [authorization](authorization.md) own their controls.

## Reachable native and numeric boundaries

Applicability follows the reachable implementation, not the web-facing language. When an affected request, parser, media handler or worker reaches native code or a foreign-function interface, include that boundary in the model and evidence. A native dependency merely being installed does not prove an attacker-controlled path. Establish the actual call path and input influence; examine interface signatures, numeric width/sign and units, length conversion, buffer size/termination, ownership/lifetime, and whether external data becomes a format string where relevant. Representation validity before a conversion does not prove validity after narrowing, sign changes or byte/character-count changes.

These are applications of interpreter separation, input/resource boundedness and evidence-backed completion, not a mandate for a new sandbox or a universal native-testing suite. Use maintained language/component guidance and controlled, authorized checks suited to the reachable operation. A crash is evidence of a failure, not by itself proof of memory corruption or code execution; root cause, capabilities and effective mitigations determine the supported impact. [Dependencies](dependencies.md) owns component identity; [security verification](security-verification.md) owns evidence selection. Keep unestablished reachability, root cause or exploitability explicit rather than converting them into a finding or a pass.

## Failure modes

- Treating an authenticated client, client-side role, hidden field, cache, or offline state as authority.
- Calling a change “secure”, “validated”, or “rate-limited” without test, analysis, inspection, or other evidence.
- Letting a checklist waive a violated invariant, or treating an unapproved exception as completion.
- Assuming an edge control, a framework default, or an absence of known vulnerabilities replaces defense in depth.

## Verification

- Map every affected invariant to tests, static analysis, configuration inspection, operational evidence, or a documented verification gap.
- Run negative/adversarial checks suitable for the trust boundary, not only happy-path tests.
- Report newly added public routes, administrative surfaces, dependencies, egress destinations, filesystem/compute capability, service-worker scope, security-header changes, and unverified invariants.
- Do not declare the affected scope complete while an applicable invariant is unresolved without an approved exception. Keep [stage-specific evidence claims](security-verification.md#requirements) distinct.

## Related guidance

- [Threat modeling](../governance/threat-model.md) selects task-specific assets, boundaries, and adversaries.
- [Web and PWA invariants](web-pwa-invariants.md) adds the conditional browser/application baseline.
- [Security verification](security-verification.md) selects evidence appropriate to the change.

## Current external references

- [OWASP Application Security Verification Standard (ASVS) 5.0.0](https://owasp.org/www-project-application-security-verification-standard/) is the shared external coverage spine for these guides, not a substitute for task-specific design and evidence. Record versioned ASVS identifiers only when they materially clarify a selected control.
- Reconfirm version-sensitive protocol, browser, and library guidance from primary sources before choosing concrete settings or APIs.
- [SEI CERT INT31-C](https://wiki.sei.cmu.edu/confluence/display/c/INT31-C.+Ensure+that+integer+conversions+do+not+result+in+lost+or+misinterpreted+data) supports reasoning about lost or misinterpreted integer values; inspect actual types, ranges and platform assumptions rather than inferring exploitability.
- [CWE-120](https://cwe.mitre.org/data/definitions/120.html) and [CWE-134](https://cwe.mitre.org/data/definitions/134.html) describe buffer-copy and externally controlled format-string mechanisms and possible consequences, not findings in a particular application.
