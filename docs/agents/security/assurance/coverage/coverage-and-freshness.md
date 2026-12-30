# Security assessment coverage and freshness

## Applies when

Use this ledger contract to record assessment coverage, supporting evidence, applicability, and freshness. Link to procedures, evidence, findings, defensive owners, and relevant source or artifact revisions rather than duplicating their records.

## Orthogonal assessment fields

Record one value in each field for every material decision or variant. Never collapse discovery, result, omission approval, and record history into one state.

### Discovery and reachability

- `candidate` — a provenanced source or inventory identifies a possible surface, but reachability is not established;
- `observed` — the surface was passively seen at a named healthy observation point;
- `confirmed-reachable` — an authorized interaction can reach the named decision boundary;
- `unconfirmed` — discovery or reachability remains unresolved.

Record provenance, observation point, receiver correlation, and limits. This is not an experiment result: a surface can be `observed` while its result is `blocked/not-run`.

### Evidence result

Use exactly one canonical token from [Security verification](../security-verification.md#evidence-states-and-reporting). Copy it exactly with its required reason, scope, or gap. Do not define an alias or result enum here. A failed prerequisite is not a negative result, and a candidate is not exercised coverage.

### Exclusion or exception

- `none` — no approved omission or policy exception applies;
- `reasoned-exclusion` — the variant is outside the bounded assessment, with rationale, scope, and accountable reviewer;
- `approved-exception` — an authorized risk exception applies, with authority, rationale, compensating controls, expiry, and trigger.

This field never changes the result. Pair canonical `not-applicable` with a `reasoned-exclusion` applicability reason. If testing is omitted but still applicable, retain the actual result.

### Record lifecycle

- `active` — current account of the decision and variant;
- `reassessment-due` — a trigger fired and the conclusion awaits review;
- `superseded` — a newer identified record replaces this one without erasing history;
- `closed` — the accountable closer completed applicable finding, exception, restoration, and residual-risk decisions.

Lifecycle describes the record, not target behavior. A historical `violation` remains intact after its record becomes `superseded`.

## Assessment ledger row

Record:

- stable row ID; durable domain-owner and reviewer roles; decision/property; defensive owner; related findings;
- application/component, environment, artifact/build/configuration/provider/protocol identity, and material principal, tenant, object, state, route, representation, operation, and interaction dimensions;
- discovery/reachability value and provenance;
- canonical result token; procedure/case, fixture, observer, oracle, and evidence references; maximum claim and gap;
- exclusion/exception value and any rationale, authority, expiry, and compensating controls;
- lifecycle value, predecessor/successor, closure authority, and unresolved next step;
- assessor/date, source authority with publication/revision and access dates, and reassessment triggers;
- links to remediation, deployment, retest, residual-risk, restoration, and closure records.

Group rows only under an explicit equivalence rule covering the same decision, policy, code/configuration, state behavior, and evidence meaning. Keep variants visible when tenant, role, object, encoding, backend, workflow, platform, fixture, or version could change the result.

## Invalidation and freshness

Dates support audit but do not establish freshness. Set an affected assessment row to `reassessment-due` when a change or new evidence could undermine its conclusion. Keep the original evidence and result; reassess applicability and repeat the affected checks as needed before relying on the conclusion again.

Reassess on changes to requirements, policy, safety boundaries, ownership, procedures, interpretation, or consequential sources. Reassess when a relevant product, platform, dependency, build, configuration, route, identity, representation, observer, or fixture changes, or when fixture validation becomes stale or fails. New bypass evidence, contradictory observations, expired exceptions, reopened findings, and successor records can also change what the evidence supports.

Editorial changes that leave the claim and evidence intact do not by themselves make a result stale. If the effect is uncertain, reassess the affected row.

## Closeout and reconciliation

Summarize assessed decisions, findings, bounded negative results, unresolved or excluded areas, exceptions, remediation/deployment/retest/closure, residual risk, stale sources or fixtures, and triggers without erasing rows.

Material unresolved coverage prevents a completeness claim. Document or graph coverage, elapsed effort, scan completion, corpus/file size, line count, or date cannot establish completeness. Split a legacy combined state into the four fields. Preserve unresolved or contradictory records and provenance until an accountable reviewer records resolution.

The ledger must not contain live credentials, private inputs, sensitive captured content, operator-specific paths, or downstream-specific details in tracked generic guidance.

## Ledger checks

- Every row has all four fields and an exact canonical result token.
- Owners/reviewers are durable roles; revisions, source dates, fixture state, limits, and triggers are explicit.
- Retain prior evidence when a conclusion becomes stale or is superseded.
- Linked findings, evidence, defense, deployment, retest, exception, residual risk, and closure remain independently owned.
- No aggregate, exclusion, lifecycle value, graph record, byte count, or line count hides unresolved material.

## Related guidance

- [Security verification](../security-verification.md#evidence-states-and-reporting) solely owns experiment-result tokens and meanings.
- [Method](../../testing/method/method.md), [manual procedure](../../testing/method/manual-procedure.md), and [evidence capture](../../testing/evidence/evidence-capture.md) own experiment design, reusable execution fields, and retained evidence respectively.
- [Finding report](../../findings/finding-report.md) and [secure lifecycle](../../governance/secure-lifecycle.md) own finding records and lifecycle decisions.
