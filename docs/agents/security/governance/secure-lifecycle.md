# Secure development and vulnerability-management lifecycle

## Applies when

Use this lifecycle for security requirements, assessment entry, finding handling, remediation, release, exceptions, closure, and reassessment. It composes existing control owners; it does not replace their design or implementation guidance.

## Roles and authorities

Name accountable roles for the affected scope:

- **Property owner:** approves the security requirement and intended policy.
- **Threat-model owner:** maintains assets, trust boundaries, attacker capabilities, assumptions, and change triggers.
- **Assessment sponsor:** authorizes target, action, data, destination, effects, time, and stop conditions.
- **Finding owner:** maintains evidence state, root-cause grouping, CWE/CVSS review, and disposition.
- **Remediation owner:** delivers the root correction and regressions.
- **Deployment owner:** proves the correction is active in the claimed environment.
- **Risk/exception authority:** may accept bounded residual risk for a stated period; an assessor or implementer cannot self-approve.
- **Retest owner:** performs an independent discriminating retest when independence is required.
- **Closure authority:** confirms evidence, revocation/cleanup, residual risk, and lifecycle completion.

One person may hold several roles when policy permits, but each decision and conflict of interest remains explicit.

## Lifecycle states and gates

### 1. Requirements and threat model

Define protected properties, authoritative decisions, data classes, identities, objects, states, routes, trust boundaries, abuse cases, security defaults, recovery needs, and acceptance evidence. Threat-model approval records assumptions and triggers such as new public routes, privileges, data, egress, dependencies, providers, devices, model/tool paths, or deployment modes.

### 2. Design and implementation

Route each affected invariant to its defensive owner. Review control placement, failure behavior, resource limits, dependencies, observability, revocation, compatibility, migration, and recovery before exposure. Implementation evidence is stage-specific: source review and component tests do not prove integration or deployment.

### 3. Assessment entry

The sponsor records the authorization and effect limits required by [authorized testing](authorized-testing.md). The assessor creates an operation/property inventory and selects the smallest discriminating method. Missing authorization, fixture, valid baseline, oracle, safe observer, or recovery path yields `blocked` or `inconclusive`; it does not justify a riskier test.

### 4. Evidence and finding intake

Preserve observations using [evidence capture](../testing/evidence/evidence-capture.md). Classify results using the shared evidence states. A confirmed finding receives the [report structure and ordered findings](../findings/finding-report.md), a root-cause group, affected versions/routes, technical owner, and evidence-backed CWE/CVSS review. Deduplicate by demonstrated root and correction, not matching symptoms alone.

### 5. Triage and prioritization

Separate technical severity from organizational risk and response priority. Consider deployment exposure, affected population/assets, business/safety/regulatory impact, exploit intelligence, compensating controls, recovery cost, and confidence. Assign an owner and policy/risk-based target date. Record who made the decision and the evidence date.

### 6. Remediation and exception

Apply the nine-part [defensive remediation](../remediation/defensive-remediation.md) contract. An exception must identify the invariant, rationale, bounded scope, residual risk, compensating controls, monitoring, accountable authority, approval date, expiry, review cadence, and removal condition. Expired or materially changed exceptions reopen triage; silence is not renewal.

### 7. Release and deployment qualification

Before a fix is called deployed, bind reviewed source/configuration to a build/artifact, release, environment, effective setting, route/worker, and rollout record. Verify migrations, caches, generated artifacts, feature flags, intermediaries, fallback, and rollback behavior. Keep unqualified environments and unsupported versions open.

### 8. Authority and durable-state retirement

When exposure could outlive the fix, revoke or reconcile affected credentials, sessions, tokens, keys, certificates, grants, handles, queued jobs/messages, callbacks, firmware registrations/slots, cached decisions, indexes, replicas, model memories/context, and other durable state. Record delayed/external effects that rollback cannot undo.

### 9. Retest and benign regression

Re-run the original discriminating condition in an authorized synthetic fixture, then a valid baseline and relevant benign/compatibility cases. Inspect authoritative state or effect independently and check alternate routes, representations, and delayed work selected by the root cause. Preserve blocked or inconclusive outcomes; they cannot support closure.

### 10. Residual risk and closure

The closure authority confirms deployed-route evidence, successful retest, benign regression, required retirement/cleanup, coverage limits, and authorized residual risk. A design review, merged change, passing unit test, scanner result, deployment record, or closed ticket alone is insufficient. Record closure evidence and reopen triggers.

### 11. Reassessment and learning

Reassess on the scheduled cadence and when threat intelligence, platform/provider semantics, dependencies, deployment, asset value, contradictory evidence, fixture validity, exceptions, incidents, or owning requirements change. Feed lessons into requirements, threat models, secure defaults, reusable controls, regression suites, monitoring, response plans, and guidance—not only the ticket.

## Complete transition table

The authoritative gate-by-gate table moved to [Lifecycle transition gates](secure-lifecycle-transition-gates.md). This anchor remains the stable entry point; read the companion before applying or reviewing a transition.

## Metrics without false assurance

Track decision age, unresolved/blocked coverage, time to ownership, exception age, deployment qualification, retest state, reopened findings, recurring root causes, and retirement completion when useful. Counts of scans, tests, findings, pages, or closed tickets do not establish security coverage or risk reduction without denominators and evidence states.

## Lifecycle record

For every material transition, record previous/new state, actor and authority, timestamp, reason, evidence references, affected versions/routes, unresolved work, and next trigger. Keep report revision history and supersession explicit. The [coverage and freshness ledger](../assurance/coverage/coverage-and-freshness.md) supplies the closeout view; it does not replace finding details.

## Verification

- Every gate names its decision authority, required evidence, permitted exits, and reopen trigger.
- Blocked, inconclusive, exception, remediated, deployed, retested, and closed are not conflated.
- Technical severity, business priority, target date, and residual-risk acceptance are separate.
- Closure includes deployment, authority/state retirement when applicable, retest, benign regression, and reassessment triggers.
